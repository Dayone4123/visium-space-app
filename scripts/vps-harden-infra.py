#!/usr/bin/env python3
"""Patch live Supabase compose: bind published ports to 127.0.0.1 and cap json-file logs.

Writes files only via a privileged bind-mount. Does not recreate Postgres.

F-EXT-003: host-publish of Supavisor (${POSTGRES_PORT}:5432 and
${POOLER_PROXY_PORT_TRANSACTION}:6543) must stay 127.0.0.1. supabase-db is not
host-published. Recreate the pooler only when live bindings are still public.
"""
from __future__ import annotations

import json
import re
import subprocess
from pathlib import Path

COMPOSE_DIR = "/root/supabase/docker"
PUBLIC_HOST_PORTS = {"80", "443"}
HOST_TOKEN = r"(?:\$\{[A-Z0-9_]+\}|\d+)"
PORT_ITEM = re.compile(
    r'^(?P<prefix>\s*-\s*)(?P<q>["\']?)'
    r'(?:(?P<bind>0\.0\.0\.0|::|127\.0\.0\.1):)?'
    r'(?P<host>' + HOST_TOKEN + r'):(?P<rest>\S+)(?P=q)\s*$'
)
LOGGING_BLOCK = (
    "    logging:\n"
    '      driver: "json-file"\n'
    "      options:\n"
    '        max-size: "50m"\n'
    '        max-file: "3"\n'
)


def log(msg: str) -> None:
    print(msg, flush=True)


def docker(*args: str, input_text: str | None = None, check: bool = True) -> subprocess.CompletedProcess:
    return subprocess.run(
        ["docker", *args],
        input=input_text,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        check=check,
    )


def host_read(rel: str) -> str | None:
    proc = docker(
        "run",
        "--rm",
        "-v",
        f"{COMPOSE_DIR}:/dest:ro",
        "alpine:3.20",
        "cat",
        f"/dest/{rel}",
        check=False,
    )
    if proc.returncode != 0:
        return None
    return proc.stdout


def host_write(rel: str, text: str) -> None:
    proc = docker(
        "run",
        "--rm",
        "-i",
        "-v",
        f"{COMPOSE_DIR}:/dest",
        "alpine:3.20",
        "sh",
        "-c",
        f"cat > /dest/{rel}",
        input_text=text,
        check=False,
    )
    if proc.returncode != 0:
        raise SystemExit(f"write_fail {rel} {(proc.stderr or proc.stdout)[:400]}")


def host_exists(rel: str) -> bool:
    proc = docker(
        "run",
        "--rm",
        "-v",
        f"{COMPOSE_DIR}:/dest:ro",
        "alpine:3.20",
        "test",
        "-f",
        f"/dest/{rel}",
        check=False,
    )
    return proc.returncode == 0


def _rest_port(rest: str) -> str:
    token = rest.split("/")[0]
    return token.split(":")[-1]


def rewrite_ports(text: str) -> tuple[str, int]:
    changed = 0
    out: list[str] = []
    for line in text.splitlines(keepends=True):
        raw = line.rstrip("\n")
        newline = "\n" if line.endswith("\n") else ""
        match = PORT_ITEM.match(raw)
        if not match:
            out.append(line)
            continue
        host = match.group("host")
        rest = match.group("rest")
        bind = match.group("bind") or ""
        container_port = _rest_port(rest)
        if host in PUBLIC_HOST_PORTS or container_port in PUBLIC_HOST_PORTS:
            out.append(line)
            continue
        if bind == "127.0.0.1":
            out.append(line)
            continue
        prefix = match.group("prefix")
        out.append(f"{prefix}127.0.0.1:{host}:{rest}{newline}")
        changed += 1
    return "".join(out), changed


def service_blocks(text: str) -> list[tuple[int, int, str]]:
    lines = text.splitlines(keepends=True)
    in_services = False
    services_indent = None
    blocks: list[tuple[int, int, str]] = []
    current_start = None
    current_name = None
    for i, line in enumerate(lines):
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        indent = len(line) - len(line.lstrip(" "))
        if not in_services:
            if stripped.rstrip(":") == "services" and indent == 0:
                in_services = True
                services_indent = indent
            continue
        if services_indent is not None and indent <= services_indent and stripped.rstrip(":") != "services":
            if current_start is not None and current_name is not None:
                blocks.append((current_start, i, current_name))
            break
        if indent == (services_indent or 0) + 2 and stripped.endswith(":") and " " not in stripped.rstrip(":"):
            if current_start is not None and current_name is not None:
                blocks.append((current_start, i, current_name))
            current_start = i
            current_name = stripped[:-1]
    if current_start is not None and current_name is not None:
        blocks.append((current_start, len(lines), current_name))
    return blocks


def inject_logging(text: str) -> tuple[str, int]:
    lines = text.splitlines(keepends=True)
    blocks = service_blocks(text)
    inserted = 0
    for start, end, name in reversed(blocks):
        chunk = "".join(lines[start:end])
        if re.search(r"^\s+logging:\s*$", chunk, re.M):
            continue
        lines.insert(start + 1, LOGGING_BLOCK)
        inserted += 1
        log(f"logging_added service={name}")
    return "".join(lines), inserted


def patch_rel(rel: str) -> None:
    original = host_read(rel)
    if original is None:
        log(f"skip {rel}")
        return
    text, ports = rewrite_ports(original)
    text, logs = inject_logging(text)
    if text == original:
        log(f"unchanged {rel}")
        return
    bak = rel + ".bak-vizium-harden"
    if not host_exists(bak):
        host_write(bak, original)
        log(f"backup {bak}")
    host_write(rel, text)
    log(f"patched {rel} ports={ports} logging={logs}")


def copy_file(src: Path, dest_rel: str) -> None:
    if not src.exists():
        return
    dest_dir = str(Path(dest_rel).parent)
    proc = docker(
        "run",
        "--rm",
        "-v",
        f"{src}:/src.yml:ro",
        "-v",
        f"{COMPOSE_DIR}:/dest",
        "alpine:3.20",
        "sh",
        "-c",
        f"mkdir -p /dest/{dest_dir} && cp /src.yml /dest/{dest_rel}",
        check=False,
    )
    log(f"copied {dest_rel} rc={proc.returncode}")


def main() -> None:
    repo = Path(__file__).resolve().parent.parent
    probe = docker(
        "run",
        "--rm",
        "-v",
        f"{COMPOSE_DIR}:/dest:ro",
        "alpine:3.20",
        "ls",
        "/dest",
        check=False,
    )
    if probe.returncode != 0:
        log(f"missing {COMPOSE_DIR}")
        return
    for name in (
        "docker-compose.yml",
        "docker-compose.caddy.yml",
        "docker-compose.override.yml",
    ):
        patch_rel(name)
    copy_file(repo / "supabase" / "docker-compose.infra-hardening.yml", "docker-compose.infra-hardening.yml")
    copy_file(repo / "deploy" / "caddy-security-headers.caddy", "volumes/caddy/vizium-security-headers.caddy")
    copy_file(repo / "deploy" / "caddy-public.Caddyfile", "volumes/proxy/caddy/caddy-public.Caddyfile")
    log("infra_hardened_on_disk")
    ensure_compose_file_includes_caddy()
    report_live_published_ports()
    maybe_recreate_supavisor()
    assert_pooler_localhost()
    assert_api_gw_unpublished()


def _inspect_json(container: str, field: str) -> object:
    inspect = docker("inspect", "-f", "{{json " + field + "}}", container, check=False)
    if inspect.returncode != 0:
        return None
    try:
        return json.loads(inspect.stdout or "null")
    except json.JSONDecodeError:
        return None


def _public_host_ports(bindings: object) -> list[str]:
    if not isinstance(bindings, dict):
        return []
    exposed: list[str] = []
    for container_port, maps in bindings.items():
        if not isinstance(maps, list):
            continue
        for item in maps:
            if not isinstance(item, dict):
                continue
            host_ip = str(item.get("HostIp") or "")
            host_port = str(item.get("HostPort") or "")
            if not host_port:
                continue
            if host_ip in ("", "0.0.0.0", "::"):
                exposed.append(f"{host_ip or '*'}:{host_port}->{container_port}")
    return exposed


def report_live_published_ports() -> None:
    """Read-only: show db vs pooler host publishes after YAML rewrite."""
    ps = docker("ps", "--format", "{{.Names}} {{.Ports}}", check=False)
    for line in (ps.stdout or "").splitlines():
        log("docker_ps " + line[:400])
    for name in ("supabase-db", "supabase-pooler"):
        bindings = _inspect_json(name, ".HostConfig.PortBindings")
        published = _inspect_json(name, ".NetworkSettings.Ports")
        log(f"{name}_bindings={json.dumps(bindings, separators=(',', ':'))[:800]}")
        log(f"{name}_published={json.dumps(published, separators=(',', ':'))[:800]}")
        public = _public_host_ports(bindings) or _public_host_ports(published)
        if name == "supabase-db" and public:
            log("WARN F-EXT-003: supabase-db unexpectedly has host PortBindings " + ",".join(public))
        if name == "supabase-pooler" and public:
            log("WARN F-EXT-003: supabase-pooler publishes without 127.0.0.1 " + ",".join(public))


def maybe_recreate_supavisor() -> None:
    bindings = _inspect_json("supabase-pooler", ".HostConfig.PortBindings")
    public = _public_host_ports(bindings)
    if not public:
        log("supavisor_recreate skipped: localhost-only or unpublished")
        return
    log("supavisor_recreate required: " + ",".join(public))
    proc = docker(
        "run",
        "--rm",
        "-v",
        "/var/run/docker.sock:/var/run/docker.sock",
        "-v",
        f"{COMPOSE_DIR}:{COMPOSE_DIR}",
        "-w",
        COMPOSE_DIR,
        "docker:27-cli",
        "compose",
        "-f",
        "docker-compose.yml",
        "-f",
        "docker-compose.caddy.yml",
        "up",
        "-d",
        "--force-recreate",
        "--no-deps",
        "supavisor",
        check=False,
    )
    log(f"supavisor_recreate rc={proc.returncode}")
    if proc.stdout:
        log(proc.stdout[:800].replace("\n", " "))
    if proc.returncode != 0:
        raise SystemExit("supavisor_recreate_failed " + (proc.stderr or "")[:400])


def assert_pooler_localhost() -> None:
    db_public = _public_host_ports(_inspect_json("supabase-db", ".HostConfig.PortBindings"))
    if db_public:
        raise SystemExit("F-EXT-003 regression: supabase-db host-published " + ",".join(db_public))
    pooler = _inspect_json("supabase-pooler", ".HostConfig.PortBindings")
    if pooler is None:
        raise SystemExit("F-EXT-003 cannot inspect supabase-pooler")
    public = _public_host_ports(pooler)
    if public:
        raise SystemExit("F-EXT-003 regression: supabase-pooler public " + ",".join(public))
    log("F-EXT-003 assert ok: pooler localhost-only, db unpublished")


def ensure_compose_file_includes_caddy() -> None:
    text = host_read(".env")
    if text is None:
        log("skip .env COMPOSE_FILE")
        return
    wanted = "COMPOSE_FILE=docker-compose.yml:docker-compose.caddy.yml"
    lines = text.splitlines(keepends=True)
    out: list[str] = []
    found = False
    changed = False
    for line in lines:
        if line.startswith("COMPOSE_FILE="):
            found = True
            current = line.split("=", 1)[1].strip()
            if "docker-compose.caddy.yml" in current:
                out.append(line)
            else:
                nl = "\n" if line.endswith("\n") else ""
                out.append(wanted + nl)
                changed = True
        else:
            out.append(line)
    if not found:
        out.append(wanted + "\n")
        changed = True
    if changed:
        host_write(".env", "".join(out))
        log("COMPOSE_FILE includes caddy overlay")
    else:
        log("COMPOSE_FILE already includes caddy overlay")


def assert_api_gw_unpublished() -> None:
    bindings = _inspect_json("supabase-envoy", ".HostConfig.PortBindings")
    public = _public_host_ports(bindings)
    if public:
        raise SystemExit("F-VPS-002 regression: api-gw/envoy host-published " + ",".join(public))
    if isinstance(bindings, dict) and bindings:
        # non-empty but localhost-only is still a host publish; Caddy overlay requires none
        raise SystemExit("F-VPS-002 regression: api-gw host PortBindings not empty")
    log("F-VPS-002 assert ok: api-gw unpublished")


if __name__ == "__main__":
    samples = [
        ("      - ${POSTGRES_PORT}:5432\n", "      - 127.0.0.1:${POSTGRES_PORT}:5432\n"),
        (
            "      - ${POOLER_PROXY_PORT_TRANSACTION}:6543\n",
            "      - 127.0.0.1:${POOLER_PROXY_PORT_TRANSACTION}:6543\n",
        ),
        ("      - 127.0.0.1:${POSTGRES_PORT}:5432\n", "      - 127.0.0.1:${POSTGRES_PORT}:5432\n"),
        ("      - 80:80\n", "      - 80:80\n"),
        ('      - "443:443"\n', '      - "443:443"\n'),
        ("      - 0.0.0.0:5432:5432\n", "      - 127.0.0.1:5432:5432\n"),
    ]
    for src, expected in samples:
        got, _ = rewrite_ports(src)
        if got != expected:
            raise SystemExit(f"rewrite_selftest_fail {src!r} -> {got!r} expected {expected!r}")
    log("rewrite_selftest_ok")
    main()
