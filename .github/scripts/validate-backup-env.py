#!/usr/bin/env python3
"""Load backup.env the same way backup.sh does and check require_var names only."""
from __future__ import annotations

import os
import sys
from pathlib import Path

ALLOWED = {
    "BACKUP_PASSWORD",
    "BACKUP_RETENTION_DAYS",
    "S3_ENDPOINT",
    "S3_BUCKET",
    "S3_ACCESS_KEY",
    "S3_SECRET_KEY",
    "S3_PREFIX",
    "S3_REGION",
    "DATABASE_URL",
    "LOCAL_BACKUP_DIR",
    "LOCAL_BACKUP_KEEP_DAYS",
    "REPLICA_S3_ENDPOINT",
    "REPLICA_S3_BUCKET",
    "REPLICA_S3_ACCESS_KEY",
    "REPLICA_S3_SECRET_KEY",
    "REPLICA_S3_PREFIX",
    "REPLICA_S3_REGION",
}

REQUIRED = (
    "BACKUP_PASSWORD",
    "S3_ENDPOINT",
    "S3_BUCKET",
    "S3_ACCESS_KEY",
    "S3_SECRET_KEY",
)

SECRET_KEYS = {
    "BACKUP_PASSWORD",
    "S3_ACCESS_KEY",
    "S3_SECRET_KEY",
    "REPLICA_S3_ACCESS_KEY",
    "REPLICA_S3_SECRET_KEY",
    "DATABASE_URL",
}


def load_env_file(path: Path) -> dict[str, str]:
    raw = path.read_bytes()
    if raw.startswith(b"\xff\xfe") or raw.startswith(b"\xfe\xff"):
        text = raw.decode("utf-16")
    elif raw.startswith(b"\xef\xbb\xbf"):
        text = raw.decode("utf-8-sig")
    else:
        text = raw.decode("utf-8")
    values: dict[str, str] = {}
    for line in text.splitlines():
        s = line.strip()
        if not s or s.startswith("#") or "=" not in s:
            continue
        key, val = s.split("=", 1)
        key = key.strip()
        if key not in ALLOWED:
            continue
        val = val.strip()
        if len(val) >= 2 and val[0] == val[-1] and val[0] in "\"'":
            val = val[1:-1]
        values[key] = val
    return values


def main() -> int:
    path = Path(os.environ.get("BACKUP_ENV", "/etc/vizium/backup.env"))
    if not path.is_file():
        print(f"validate_fail missing_file")
        return 1
    values = load_env_file(path)
    print(f"loaded_allowed_keys={len(values)}")
    failed = 0
    for key in REQUIRED:
        val = values.get(key, "")
        if val:
            print(f"require_var {key}=PASS")
        else:
            print(f"require_var {key}=FAIL")
            failed += 1
    for key in (
        "S3_PREFIX",
        "S3_REGION",
        "LOCAL_BACKUP_DIR",
        "BACKUP_RETENTION_DAYS",
        "LOCAL_BACKUP_KEEP_DAYS",
    ):
        if key not in values:
            print(f"optional {key}=MISSING")
        elif values[key] == "":
            print(f"optional {key}=EMPTY")
        elif key in SECRET_KEYS:
            print(f"optional {key}=PRESENT")
        else:
            print(f"optional {key}=PRESENT value={values[key]}")
    if failed:
        print("configuration_validation=FAIL")
        return 1
    print("configuration_validation=PASS")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
