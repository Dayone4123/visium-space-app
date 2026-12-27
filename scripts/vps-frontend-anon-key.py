"""Return only the configured public anonymous JWT for frontend build injection."""
from __future__ import annotations

import base64
import json
import subprocess
import sys


def log(message: str) -> None:
    print(message, file=sys.stderr)


def docker_json(args: list[str]) -> object | None:
    proc = subprocess.run(["docker", *args], capture_output=True, text=True, check=False)
    if proc.returncode != 0:
        log(f"docker {' '.join(args[:2])} rc={proc.returncode}")
        return None
    try:
        return json.loads(proc.stdout)
    except json.JSONDecodeError:
        log("docker inspect json decode failed")
        return None


def collect_keys(container: dict, keys: set[str]) -> None:
    for entry in container.get("Config", {}).get("Env", []) or []:
        name, _, value = entry.partition("=")
        if name in ("ANON_KEY", "SUPABASE_ANON_KEY") and value:
            keys.add(value)


def fallback_kong() -> str | None:
    proc = subprocess.run(
        ["docker", "exec", "supabase-kong", "printenv", "ANON_KEY"],
        capture_output=True,
        text=True,
        check=False,
    )
    value = (proc.stdout or "").strip()
    return value or None


def decode_anon(key: str) -> dict:
    try:
        payload = key.split(".")[1]
        return json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
    except Exception as exc:
        raise SystemExit("Expected an anonymous JWT key") from exc


def main() -> None:
    ids_proc = subprocess.run(["docker", "ps", "-q"], capture_output=True, text=True, check=False)
    if ids_proc.returncode != 0:
        raise SystemExit("docker ps failed")
    ids = [line.strip() for line in ids_proc.stdout.splitlines() if line.strip()]
    log(f"anon_key_scan containers={len(ids)}")
    keys: set[str] = set()
    inspect_fail = 0
    for container_id in ids:
        inspected = docker_json(["inspect", container_id])
        if not inspected:
            inspect_fail += 1
            continue
        if isinstance(inspected, list):
            for container in inspected:
                collect_keys(container, keys)
        elif isinstance(inspected, dict):
            collect_keys(inspected, keys)
    log(f"anon_key_scan inspect_fail={inspect_fail} distinct={len(keys)}")
    if len(keys) != 1:
        fallback = fallback_kong()
        if not fallback:
            raise SystemExit("Public API key configuration is missing or inconsistent")
        keys = {fallback}
        log("anon_key_scan used kong fallback")
    key = next(iter(keys))
    claims = decode_anon(key)
    if claims.get("role") != "anon":
        raise SystemExit("Refusing to expose a non-anonymous key")
    print(key)


if __name__ == "__main__":
    main()
