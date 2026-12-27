#!/usr/bin/env python3
"""Copy runtime overlays and recreate auth/rest/realtime — not Postgres.

github-runner cannot cd into /root/supabase/docker. All compose commands run
inside docker:cli with the compose dir and docker.sock mounted.
"""
from __future__ import annotations

import subprocess
from pathlib import Path

COMPOSE_DIR = "/root/supabase/docker"
CLI_IMAGE = "docker:27-cli"
OVERLAYS = (
    "docker-compose.auth-hardening.yml",
    "docker-compose.runtime-hardening.yml",
)


def log(msg: str) -> None:
    print(msg, flush=True)


def docker(*args: str, check: bool = True) -> subprocess.CompletedProcess:
    return subprocess.run(
        ["docker", *args],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        check=check,
    )


def copy_overlay(src: Path, name: str) -> None:
    proc = docker(
        "run",
        "--rm",
        "-v",
        f"{src}:/src.yml:ro",
        "-v",
        f"{COMPOSE_DIR}:/dest",
        "alpine:3.20",
        "cp",
        "/src.yml",
        f"/dest/{name}",
        check=False,
    )
    log(f"copy {name} rc={proc.returncode}")
    if proc.returncode != 0:
        log((proc.stdout or "")[-400:])


def compose_files() -> list[str]:
    names = [
        "docker-compose.yml",
        "docker-compose.caddy.yml",
        "docker-compose.auth-hardening.yml",
        "docker-compose.runtime-hardening.yml",
    ]
    out: list[str] = []
    for name in names:
        proc = docker(
            "run",
            "--rm",
            "-v",
            f"{COMPOSE_DIR}:/dest:ro",
            "alpine:3.20",
            "test",
            "-f",
            f"/dest/{name}",
            check=False,
        )
        if proc.returncode == 0:
            out.append(name)
    return out


def compose(*compose_args: str) -> subprocess.CompletedProcess:
    files = compose_files()
    file_args: list[str] = []
    for name in files:
        file_args.extend(["-f", name])
    return docker(
        "run",
        "--rm",
        "-v",
        "/var/run/docker.sock:/var/run/docker.sock",
        "-v",
        f"{COMPOSE_DIR}:{COMPOSE_DIR}",
        "-w",
        COMPOSE_DIR,
        CLI_IMAGE,
        "compose",
        *file_args,
        *compose_args,
        check=False,
    )


def pick_services(names: set[str]) -> list[str]:
    found: list[str] = []
    auth = next((s for s in names if s == "auth" or s.startswith("auth")), None)
    rest = next((s for s in names if s in {"rest", "postgrest"}), None)
    realtime = next((s for s in names if "realtime" in s.lower()), None)
    for item in (auth, rest, realtime):
        if item and item not in found:
            found.append(item)
    return found


def main() -> None:
    repo = Path(__file__).resolve().parent.parent
    copy_overlay(repo / "supabase" / "docker-compose.auth-hardening.yml", OVERLAYS[0])
    copy_overlay(repo / "supabase" / "docker-compose.runtime-hardening.yml", OVERLAYS[1])
    files = compose_files()
    if not files:
        log("compose_dir_missing")
        return
    log("compose_files=" + ",".join(files))
    listed = compose("config", "--services")
    log((listed.stdout or "")[:800])
    if listed.returncode != 0:
        raise SystemExit("compose_config_failed")
    wanted = pick_services({line.strip() for line in (listed.stdout or "").splitlines() if line.strip()})
    if not wanted:
        log("no_matching_services")
        return
    rec = compose("up", "-d", "--no-deps", "--force-recreate", *wanted)
    log((rec.stdout or "")[-1500:])
    if rec.returncode != 0:
        raise SystemExit("runtime_recreate_failed")
    log("runtime_hardened services=" + ",".join(wanted))


if __name__ == "__main__":
    main()
