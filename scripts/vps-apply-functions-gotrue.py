#!/usr/bin/env python3
"""Apply the Edge Functions runtime overlay. Recreate functions only, never Postgres."""
from __future__ import annotations

import hashlib
import subprocess
import time
from pathlib import Path

COMPOSE_DIR = "/root/supabase/docker"
OVERLAY_REL = "docker-compose.functions-hardening.yml"
MAX_CA_REL = "volumes/certs/max-ca-bundle.crt"
MAX_CA_FILES = {
    "russian_trusted_root_ca_pem.crt": "0819977502d9aed2234830f6ffb91f82f401d3674c6e51dd19e16d8b3dbf0eb4",
    "russian_trusted_sub_ca_pem.crt": "a97bea1a5b8f4fc386016b3e13d9eb63544cf4fd82985ad80741bdb5a08cb5c5",
}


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


def install_max_ca_bundle(repo: Path) -> None:
    cert_dir = repo / "supabase" / "certs"
    for name, expected in MAX_CA_FILES.items():
        source = cert_dir / name
        normalized_pem = source.read_bytes().replace(b"\r\n", b"\n") if source.exists() else b""
        if not normalized_pem or hashlib.sha256(normalized_pem).hexdigest() != expected:
            raise SystemExit(f"MAX CA fingerprint mismatch: {name}")
    proc = docker(
        "run", "--rm",
        "-v", f"{COMPOSE_DIR}:/dest",
        "-v", f"{cert_dir}:/src:ro",
        "-v", "/etc/ssl/certs/ca-certificates.crt:/system-ca:ro",
        "alpine:3.20", "sh", "-c",
        f"mkdir -p /dest/volumes/certs && {{ cat /system-ca; printf '\\n'; cat /src/russian_trusted_root_ca_pem.crt; printf '\\n'; cat /src/russian_trusted_sub_ca_pem.crt; printf '\\n'; }} > /dest/{MAX_CA_REL} && chmod 0644 /dest/{MAX_CA_REL}",
        check=False,
    )
    if proc.returncode != 0:
        raise SystemExit(f"MAX CA bundle install failed {(proc.stderr or proc.stdout)[:400]}")


def functions_env() -> dict[str, str]:
    inspect = docker(
        "inspect",
        "--format",
        "{{range .Config.Env}}{{println .}}{{end}}",
        "supabase-edge-functions",
        check=False,
    )
    result: dict[str, str] = {}
    for line in (inspect.stdout or "").splitlines():
        if "=" in line:
            key, value = line.split("=", 1)
            result[key] = value.strip()
    return result


def compose_service() -> str:
    inspect = docker(
        "inspect",
        "--format",
        '{{index .Config.Labels "com.docker.compose.service"}}',
        "supabase-edge-functions",
        check=False,
    )
    name = (inspect.stdout or "").strip()
    return name or "functions"


def main() -> None:
    repo = Path(__file__).resolve().parent.parent
    overlay = repo / "supabase" / "docker-compose.functions-hardening.yml"
    if not overlay.exists():
        raise SystemExit("functions overlay missing")
    install_max_ca_bundle(repo)
    host_write(OVERLAY_REL, overlay.read_text(encoding="utf-8"))
    service = compose_service()
    log(f"recreate_functions service={service}")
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
        "-f",
        OVERLAY_REL,
        "up",
        "-d",
        "--no-deps",
        "--force-recreate",
        service,
        check=False,
    )
    log(f"functions_recreate rc={proc.returncode}")
    if proc.returncode != 0:
        raise SystemExit((proc.stderr or proc.stdout or "")[:600])
    for i in range(20):
        time.sleep(2)
        status = docker(
            "inspect",
            "-f",
            "{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}",
            "supabase-edge-functions",
            check=False,
        )
        state = (status.stdout or "").strip()
        log(f"functions_state={state}")
        if state in {"healthy", "running"}:
            break
    else:
        raise SystemExit("functions_not_ready")
    applied = functions_env()
    if "auth:9999" not in applied.get("GOTRUE_URL", ""):
        raise SystemExit("GOTRUE_URL_not_applied")
    if applied.get("MAX_BOT_USERNAME") != "se14531948_bot":
        raise SystemExit("MAX_BOT_USERNAME_not_applied")
    if applied.get("MAX_OUTBOUND") not in {"off", "on"}:
        raise SystemExit("MAX_OUTBOUND_invalid")
    if applied.get("SSL_CERT_FILE") != "/etc/ssl/certs/max-ca-bundle.crt":
        raise SystemExit("MAX_CA_bundle_not_applied")
    if applied.get("DENO_CERT") != "/etc/ssl/certs/max-ca-bundle.crt":
        raise SystemExit("MAX_DENO_CERT_not_applied")
    token_set = bool(applied.get("MAX_BOT_TOKEN"))
    secret_set = bool(applied.get("MAX_WEBHOOK_SECRET"))
    if token_set != secret_set:
        raise SystemExit("MAX_credentials_incomplete")
    log(f"functions_runtime_ok max_configured={str(token_set).lower()} max_outbound={applied.get('MAX_OUTBOUND')}")


if __name__ == "__main__":
    main()
