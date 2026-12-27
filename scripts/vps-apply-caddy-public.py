#!/usr/bin/env python3
"""Apply public Caddyfile: HTTPS redirect, www canonical, no public Studio.

Validates inside supabase-caddy, then graceful reload. Restores backup on failure.
Reads/writes the live file via Docker so the GitHub runner (non-root) can apply it.
"""
from __future__ import annotations

import subprocess
import time
from datetime import datetime, timezone
from pathlib import Path

COMPOSE_DIR = "/root/supabase/docker"
LIVE_REL = "volumes/proxy/caddy/Caddyfile"
STAGED_REL = "volumes/proxy/caddy/caddy-public.Caddyfile"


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


def caddy(cmd: list[str]) -> subprocess.CompletedProcess:
    return docker("exec", "supabase-caddy", "caddy", *cmd, check=False)


def tls_ok(url: str) -> bool:
    host = url.split("/")[2]
    proc = subprocess.run(
        [
            "curl",
            "-sI",
            "--max-time",
            "20",
            "--http1.1",
            "--connect-to",
            f"{host}:443:127.0.0.1:443",
            url,
        ],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=False,
    )
    return proc.returncode == 0 and b"HTTP/" in proc.stdout


def restore(backup_rel: str) -> None:
    text = host_read(backup_rel)
    if text is None:
        log(f"backup_missing {backup_rel}")
        return
    host_write(LIVE_REL, text)
    proc = caddy(["reload", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"])
    log(f"restore_reload rc={proc.returncode}")
    if proc.returncode != 0:
        log((proc.stderr or proc.stdout or "")[:400])
        docker("restart", "supabase-caddy", check=False)
        time.sleep(8)


def main() -> None:
    repo_src = Path(__file__).resolve().parent.parent / "deploy" / "caddy-public.Caddyfile"
    desired = None
    if repo_src.exists():
        desired = repo_src.read_text(encoding="utf-8")
        host_write(STAGED_REL, desired)
    if desired is None:
        desired = host_read(STAGED_REL)
    if not desired:
        raise SystemExit("caddy-public.Caddyfile missing")
    current = host_read(LIVE_REL)
    if current is None:
        raise SystemExit(f"missing {LIVE_REL}")
    if current == desired:
        log("caddyfile_already")
        return
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S")
    backup_rel = f"volumes/proxy/caddy/Caddyfile.bak-program2-{stamp}"
    host_write(backup_rel, current)
    log(f"backup {backup_rel}")
    host_write(LIVE_REL, desired)
    validate = caddy(["validate", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"])
    log(f"validate rc={validate.returncode}")
    log((validate.stdout or "")[:400])
    log((validate.stderr or "")[:400])
    if validate.returncode != 0:
        restore(backup_rel)
        raise SystemExit("caddy_validate_failed")
    reload = caddy(["reload", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"])
    log(f"reload rc={reload.returncode}")
    log((reload.stdout or "")[:400])
    log((reload.stderr or "")[:400])
    if reload.returncode != 0:
        restore(backup_rel)
        raise SystemExit("caddy_reload_failed")
    time.sleep(3)
    if not tls_ok("https://vizium-space.ru/"):
        restore(backup_rel)
        raise SystemExit("apex_https_down_after_reload")
    log("caddy_public_applied")


if __name__ == "__main__":
    main()
