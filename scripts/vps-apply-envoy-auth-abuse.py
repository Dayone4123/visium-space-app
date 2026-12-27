#!/usr/bin/env python3
"""Deny public GoTrue OTP/recover/magiclink at Envoy. Idempotent.

otp-captcha must call GoTrue on the Docker network (GOTRUE_URL=http://auth:9999).
Browser verify/token/signup remain on /auth/v1/*.
"""
from __future__ import annotations

import subprocess
import time
from datetime import datetime, timezone

COMPOSE_DIR = "/root/supabase/docker"
TEMPLATE_REL = "volumes/api/envoy/lds.template.yaml"
ANCHOR = """                      - name: auth-v1-protected
                        match:
                          prefix: /auth/v1/
"""
INSERT = """                      - name: auth-v1-otp-deny
                        match:
                          prefix: /auth/v1/otp
                        direct_response:
                          status: 403
                          body:
                            inline_string: '{"code":403,"error":"otp_via_captcha"}'
                      - name: auth-v1-recover-deny
                        match:
                          prefix: /auth/v1/recover
                        direct_response:
                          status: 403
                          body:
                            inline_string: '{"code":403,"error":"recover_disabled"}'
                      - name: auth-v1-magiclink-deny
                        match:
                          prefix: /auth/v1/magiclink
                        direct_response:
                          status: 403
                          body:
                            inline_string: '{"code":403,"error":"magiclink_disabled"}'
""" + ANCHOR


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
    if "auth-v1-otp-deny" in original:
        log("envoy_otp_deny_already")
        if not docker_ok("supabase-envoy"):
            raise SystemExit("envoy_unhealthy")
        return
    if ANCHOR not in original:
        raise SystemExit("envoy_auth_anchor_not_found")
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S")
    backup_rel = f"volumes/api/envoy/lds.template.yaml.bak-program7-{stamp}"
    host_write(backup_rel, original)
    log(f"backup {backup_rel}")
    host_write(TEMPLATE_REL, original.replace(ANCHOR, INSERT, 1))
    patched = host_read(TEMPLATE_REL) or ""
    if "auth-v1-otp-deny" not in patched or patched.count("auth-v1-protected") < 1:
        restore(backup_rel)
        raise SystemExit("envoy_otp_deny_replace_incomplete")
    try:
        recreate_api_gw()
    except SystemExit:
        restore(backup_rel)
        raise
    log("envoy_otp_deny_applied")


if __name__ == "__main__":
    main()
