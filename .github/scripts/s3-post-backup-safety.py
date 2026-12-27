#!/usr/bin/env python3
"""After a test backup: Sep 9 still current, lifecycle still 30/30, no new latest markers on restored keys."""
from __future__ import annotations

import json
import os
import subprocess
import sys

SEP9 = {
    "backup-2026-09-09-05-31.sql.enc": 492704,
    "backup-2026-09-09-05-31.storage.tar.gz.enc": 84735984,
}


def aws_json(cmd: list[str]) -> dict:
    raw = subprocess.check_output(cmd, text=True, stderr=subprocess.PIPE)
    return json.loads(raw or "{}")


def main() -> int:
    bucket = os.environ.get("S3_BUCKET") or ""
    endpoint = os.environ.get("S3_ENDPOINT") or ""
    prefix = os.environ.get("S3_PREFIX") or ""
    lc = aws_json(
        [
            "aws",
            "s3api",
            "get-bucket-lifecycle-configuration",
            "--bucket",
            bucket,
            "--endpoint-url",
            endpoint,
            "--output",
            "json",
        ]
    )
    rules = lc.get("Rules") or []
    if len(rules) != 1:
        print("STOP: lifecycle rule count changed")
        return 1
    rule = rules[0]
    exp = (rule.get("Expiration") or {}).get("Days")
    non = (rule.get("NoncurrentVersionExpiration") or {}).get("NoncurrentDays")
    abort = (rule.get("AbortIncompleteMultipartUpload") or {}).get("DaysAfterInitiation")
    print(f"lifecycle_after_backup expiration={exp} noncurrent={non} abort={abort} status={rule.get('Status')}")
    if exp != 30 or non != 30 or abort != 1 or rule.get("Status") != "Enabled":
        print("STOP: lifecycle is not 30/30/1 Enabled")
        return 1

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
    current = aws_json(cmd).get("Contents") or []
    by_name = {(obj.get("Key") or "").rsplit("/", 1)[-1]: obj for obj in current}
    backup_current = [
        name for name in by_name if name.startswith("backup-") and name.endswith(".enc")
    ]
    print(f"current_backup_count={len(backup_current)}")
    for name, size in SEP9.items():
        obj = by_name.get(name)
        if not obj:
            print(f"STOP: Sep 9 object no longer current: {name}")
            return 1
        got = int(obj.get("Size") or 0)
        if got != size:
            print(f"STOP: Sep 9 size changed {name} size={got}")
            return 1
        print(f"SEP9_STILL_CURRENT {name} size={got} last_modified={obj.get('LastModified')}")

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
    versions = aws_json(vcmd)
    latest_markers = [
        m
        for m in (versions.get("DeleteMarkers") or [])
        if m.get("IsLatest")
        and ((m.get("Key") or "").rsplit("/", 1)[-1]).startswith("backup-")
        and ((m.get("Key") or "").rsplit("/", 1)[-1]).endswith(".enc")
    ]
    print(f"latest_backup_delete_markers={len(latest_markers)}")
    if latest_markers:
        print("STOP: unexpected latest delete markers on backup-*")
        for m in latest_markers:
            print("unexpected_marker", (m.get("Key") or "").rsplit("/", 1)[-1])
        return 1
    print("PHASE8_RETENTION=PASS")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
