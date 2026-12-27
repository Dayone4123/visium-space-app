#!/usr/bin/env python3
"""Merge selected KEY=VALUE from the environment into backup.env without printing secrets."""
from __future__ import annotations

import argparse
import os
import stat
import sys
import tempfile
from pathlib import Path
from urllib.parse import urlparse

MERGE_KEYS = (
    "S3_ENDPOINT",
    "S3_BUCKET",
    "S3_ACCESS_KEY",
    "S3_SECRET_KEY",
    "S3_PREFIX",
    "S3_REGION",
    "LOCAL_BACKUP_DIR",
    "LOCAL_BACKUP_KEEP_DAYS",
)

SECRET_KEYS = {
    "BACKUP_PASSWORD",
    "S3_ACCESS_KEY",
    "S3_SECRET_KEY",
    "REPLICA_S3_ACCESS_KEY",
    "REPLICA_S3_SECRET_KEY",
    "DATABASE_URL",
}


def parse_env_file(text: str) -> tuple[list[str], dict[str, str]]:
    values: dict[str, str] = {}
    other_lines: list[str] = []
    for line in text.splitlines():
        raw = line.rstrip("\r")
        stripped = raw.strip()
        if not stripped or stripped.startswith("#") or "=" not in stripped:
            other_lines.append(raw)
            continue
        key, val = stripped.split("=", 1)
        key = key.strip()
        val = val.strip()
        if len(val) >= 2 and val[0] == val[-1] and val[0] in "\"'":
            val = val[1:-1]
        values[key] = val
        other_lines.append(f"__KEY__{key}")
    return other_lines, values


def render(other_lines: list[str], values: dict[str, str], order: list[str]) -> str:
    used: set[str] = set()
    out: list[str] = []
    for line in other_lines:
        if line.startswith("__KEY__"):
            key = line[len("__KEY__") :]
            if key in used:
                continue
            used.add(key)
            out.append(f"{key}={values.get(key, '')}")
        else:
            out.append(line)
    for key in order:
        if key not in used:
            out.append(f"{key}={values[key]}")
            used.add(key)
    text = "\n".join(out)
    if not text.endswith("\n"):
        text += "\n"
    return text


def status_line(key: str, values: dict[str, str]) -> str:
    if key not in values:
        return f"{key}=MISSING"
    val = values[key]
    if val == "":
        return f"{key}=EMPTY"
    if key in SECRET_KEYS:
        return f"{key}=PRESENT"
    if key == "S3_ENDPOINT":
        host = urlparse(val).hostname or "unparsed"
        return f"{key}=PRESENT host={host}"
    if key == "S3_BUCKET":
        return f"{key}=PRESENT chars={len(val)}"
    return f"{key}=PRESENT value={val}"


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--src", default="/etc/vizium/backup.env")
    parser.add_argument("--dst", required=True)
    args = parser.parse_args()

    src = Path(args.src)
    if not src.is_file():
        print("missing_src", src, file=sys.stderr)
        return 1

    other, values = parse_env_file(src.read_text(encoding="utf-8", errors="replace"))
    order = list(values)
    updated: list[str] = []
    for key in MERGE_KEYS:
        if key not in os.environ:
            continue
        values[key] = os.environ[key]
        if key not in order:
            order.append(key)
        updated.append(key)

    if "LOCAL_BACKUP_DIR" not in values or not values["LOCAL_BACKUP_DIR"]:
        values["LOCAL_BACKUP_DIR"] = "/var/backups/vizium"
        if "LOCAL_BACKUP_DIR" not in order:
            order.append("LOCAL_BACKUP_DIR")
        if "LOCAL_BACKUP_DIR" not in updated:
            updated.append("LOCAL_BACKUP_DIR")
    if "S3_REGION" not in values or not values["S3_REGION"]:
        values["S3_REGION"] = os.environ.get("S3_REGION") or "ru-1"
        if "S3_REGION" not in order:
            order.append("S3_REGION")
        if "S3_REGION" not in updated:
            updated.append("S3_REGION")
    if "S3_PREFIX" not in values:
        values["S3_PREFIX"] = os.environ.get("S3_PREFIX", "")
        order.append("S3_PREFIX")
        updated.append("S3_PREFIX")

    text = render(other, values, order)
    dst = Path(args.dst)
    dst.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix="backup-env-", dir=str(dst.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as fh:
            fh.write(text)
        os.chmod(tmp, stat.S_IRUSR | stat.S_IWUSR)
        os.replace(tmp, dst)
        os.chmod(dst, stat.S_IRUSR | stat.S_IWUSR)
    except Exception:
        if os.path.exists(tmp):
            os.unlink(tmp)
        raise

    print("merged_keys", ",".join(updated) if updated else "none")
    for key in (
        "BACKUP_PASSWORD",
        "S3_ENDPOINT",
        "S3_BUCKET",
        "S3_ACCESS_KEY",
        "S3_SECRET_KEY",
        "S3_PREFIX",
        "S3_REGION",
        "LOCAL_BACKUP_DIR",
        "BACKUP_RETENTION_DAYS",
        "LOCAL_BACKUP_KEEP_DAYS",
    ):
        print(status_line(key, values))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
