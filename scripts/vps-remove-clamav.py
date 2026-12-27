#!/usr/bin/env python3
"""Stop ClamAV on the VPS. Cisco freshclam is blocked in RF; clamd OOMs Postgres."""
from __future__ import annotations

import subprocess
from pathlib import Path

DEST = Path("/opt/actions-runner/vizium-clamav")


def log(msg: str) -> None:
    print(msg, flush=True)


def run(args: list[str], check: bool = False) -> subprocess.CompletedProcess:
    return subprocess.run(args, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, check=check)


def main() -> None:
    compose = DEST / "docker-compose.yml"
    if compose.exists():
        down = run(
            ["docker", "compose", "-f", str(compose), "down", "-v", "--remove-orphans"],
            check=False,
        )
        log((down.stdout or "")[-800:])
    for name in ("vizium-clamav", "vizium-scan"):
        rm = run(["docker", "rm", "-f", name], check=False)
        log(f"rm_{name} rc={rm.returncode}")
    log("clamav_removed")


if __name__ == "__main__":
    main()
