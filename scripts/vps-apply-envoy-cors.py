#!/usr/bin/env python3
"""Restrict Envoy virtual-host CORS to production SPA origins. Idempotent.

Reads/writes the live template via Docker so the GitHub runner (non-root) can apply it.
"""
from __future__ import annotations

import subprocess
import time
from datetime import datetime, timezone

COMPOSE_DIR = "/root/supabase/docker"
TEMPLATE_REL = "volumes/api/envoy/lds.template.yaml"
OLD = '''                    cors:
                      allow_origin_string_match:
                        - safe_regex:
                            regex: ".*"
                      allow_methods: "GET,POST,PUT,PATCH,DELETE,OPTIONS,HEAD,CONNECT,TRACE"
                      allow_headers: "*"
                      expose_headers: "*"
                      max_age: "3600"
'''
NEW = '''                    cors:
                      allow_origin_string_match:
                        - exact: "https://vizium-space.ru"
                        - exact: "https://www.vizium-space.ru"
                      allow_methods: "GET,POST,PUT,PATCH,DELETE,OPTIONS,HEAD"
                      allow_headers: "*"
                      expose_headers: "*"
                      max_age: "3600"
'''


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


def docker_ok(name: str) -> bool:
    proc = docker(
        "inspect",
        "-f",
        "{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}",
        name,
        check=False,
    )
    return proc.returncode == 0 and (proc.stdout or "").strip() in {"healthy", "running"}


def recreate_api_gw() -> None:
    """Recreate using the Caddy overlay so host port 8000 stays unpublished."""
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
        "api-gw",
        check=False,
    )
    log(f"api_gw_recreate rc={proc.returncode}")
    if proc.returncode != 0:
        raise SystemExit((proc.stderr or proc.stdout or "")[:600])
    bindings = docker(
        "inspect",
        "-f",
        "{{json .HostConfig.PortBindings}}",
        "supabase-envoy",
        check=False,
    )
    blob = (bindings.stdout or "").strip()
    if blob not in ("{}", "null", ""):
        raise SystemExit("api_gw_host_ports_not_empty " + blob[:300])
    for i in range(24):
        time.sleep(2)
        if docker_ok("supabase-envoy"):
            log(f"api_gw_healthy after {(i + 1) * 2}s")
            return
        log(f"api_gw_wait {(i + 1) * 2}s")
    raise SystemExit("api_gw_not_healthy")


def restore(backup_rel: str) -> None:
    text = host_read(backup_rel)
    if text is None:
        raise SystemExit(f"backup_missing {backup_rel}")
    host_write(TEMPLATE_REL, text)
    log(f"restored {backup_rel}")
    recreate_api_gw()


def main() -> None:
    original = host_read(TEMPLATE_REL)
    if original is None:
        raise SystemExit(f"missing {TEMPLATE_REL}")
    if OLD not in original and NEW in original:
        log("envoy_cors_already")
        if not docker_ok("supabase-envoy"):
            raise SystemExit("envoy_unhealthy")
        return
    if OLD not in original:
        raise SystemExit("envoy_cors_pattern_not_found")
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S")
    backup_rel = f"volumes/api/envoy/lds.template.yaml.bak-program2-{stamp}"
    host_write(backup_rel, original)
    log(f"backup {backup_rel}")
    host_write(TEMPLATE_REL, original.replace(OLD, NEW, 1))
    if OLD in (host_read(TEMPLATE_REL) or ""):
        restore(backup_rel)
        raise SystemExit("envoy_cors_replace_incomplete")
    try:
        recreate_api_gw()
    except SystemExit:
        restore(backup_rel)
        raise
    log("envoy_cors_applied")


if __name__ == "__main__":
    main()
