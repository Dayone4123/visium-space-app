#!/usr/bin/env python3
"""List backup-*.enc objects. Never print credentials. Optional required keys."""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
from urllib.parse import urlparse

REQUIRED_SEP9 = (
    "backup-2026-09-09-05-31.sql.enc",
    "backup-2026-09-09-05-31.storage.tar.gz.enc",
)


def aws_json(cmd: list[str]) -> dict:
    try:
        raw = subprocess.check_output(cmd, text=True, stderr=subprocess.STDOUT)
    except subprocess.CalledProcessError as exc:
        err = (exc.output or "")[-400:]
        print("aws_cmd_failed", " ".join(cmd[:3]), file=sys.stderr)
        if err:
            print(err.replace("\n", " ")[:300], file=sys.stderr)
        raise
    return json.loads(raw or "{}")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--require-sep9", action="store_true")
    parser.add_argument("--max-print", type=int, default=40)
    args = parser.parse_args()

    bucket = os.environ.get("S3_BUCKET") or ""
    endpoint = os.environ.get("S3_ENDPOINT") or ""
    prefix = os.environ.get("S3_PREFIX") or ""
    if not bucket or not endpoint:
        print("LIST_FAIL missing S3_BUCKET or S3_ENDPOINT", file=sys.stderr)
        return 1

    host = urlparse(endpoint).hostname or "unparsed"
    print(f"endpoint_host={host}")
    print(f"bucket_chars={len(bucket)}")
    print(f"prefix_empty={'yes' if prefix == '' else 'no'}")
    print(f"prefix_chars={len(prefix)}")

    objects: list[dict] = []
    token = None
    while True:
        cmd = [
            "aws",
            "s3api",
            "list-objects-v2",
            "--bucket",
            bucket,
            "--endpoint-url",
            endpoint,
            "--output",
            "json",
        ]
        if prefix:
            cmd.extend(["--prefix", prefix])
        if token:
            cmd.extend(["--continuation-token", token])
        data = aws_json(cmd)
        objects.extend(data.get("Contents") or [])
        if not data.get("IsTruncated"):
            break
        token = data.get("NextContinuationToken")
        if not token:
            break

    backups = []
    for obj in objects:
        key = obj.get("Key") or ""
        name = key.rsplit("/", 1)[-1]
        if name.startswith("backup-") and name.endswith(".enc"):
            backups.append(
                {
                    "key": key,
                    "name": name,
                    "size": int(obj.get("Size") or 0),
                    "last_modified": obj.get("LastModified") or "",
                }
            )
    backups.sort(key=lambda x: x["last_modified"], reverse=True)
    print(f"backup_object_count={len(backups)}")
    print(f"bucket_object_count={len(objects)}")
    for item in backups[: args.max_print]:
        print(
            f"object name={item['name']} size={item['size']} last_modified={item['last_modified']}"
        )

    try:
        vcmd = [
            "aws",
            "s3api",
            "list-object-versions",
            "--bucket",
            bucket,
            "--endpoint-url",
            endpoint,
            "--output",
            "json",
        ]
        if prefix:
            vcmd.extend(["--prefix", prefix])
        versions_data = aws_json(vcmd)
        versions = versions_data.get("Versions") or []
        markers = versions_data.get("DeleteMarkers") or []
        print(f"version_count={len(versions)}")
        print(f"delete_marker_count={len(markers)}")
        version_names = set()
        for obj in versions:
            key = obj.get("Key") or ""
            name = key.rsplit("/", 1)[-1]
            version_names.add(name)
            is_latest = obj.get("IsLatest")
            size = int(obj.get("Size") or 0)
            lm = obj.get("LastModified") or ""
            latest = "latest" if is_latest else "old"
            if name.startswith("backup-") and name.endswith(".enc"):
                print(
                    f"version name={name} size={size} last_modified={lm} {latest}"
                )
        for name in REQUIRED_SEP9:
            if name in version_names:
                print(f"SEP9_VERSION_FOUND name={name}")
            else:
                print(f"SEP9_VERSION_MISSING name={name}")
    except subprocess.CalledProcessError as exc:
        err = (exc.stderr or exc.stdout or b"").decode("utf-8", "replace")[-300:]
        print("list_object_versions=UNAVAILABLE")
        if err:
            print("list_object_versions_error_tail", err.replace("\n", " ")[:200])

    names = {item["name"] for item in backups}
    missing = [name for name in REQUIRED_SEP9 if name not in names]
    for name in REQUIRED_SEP9:
        found = next((item for item in backups if item["name"] == name), None)
        if found:
            print(f"SEP9_FOUND name={name} size={found['size']} last_modified={found['last_modified']}")
        else:
            print(f"SEP9_MISSING name={name}")

    if args.require_sep9 and missing:
        print("STOP: required 2026-09-09 backup objects not found")
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
