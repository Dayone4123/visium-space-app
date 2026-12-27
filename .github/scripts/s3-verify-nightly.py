#!/usr/bin/env python3
"""Read-only nightly backup object/lifecycle/local verification. Never deletes."""
from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

SEP9 = {
    "backup-2026-09-09-05-31.sql.enc": 492704,
    "backup-2026-09-09-05-31.storage.tar.gz.enc": 84735984,
}
MANUAL = {
    "backup-2026-09-14-00-51.sql.enc": 818368,
    "backup-2026-09-14-00-51.storage.tar.gz.enc": 89221952,
}


def aws_json(cmd: list[str]) -> dict:
    raw = subprocess.check_output(cmd, text=True, stderr=subprocess.PIPE)
    return json.loads(raw or "{}")


def main() -> int:
    bucket = os.environ.get("S3_BUCKET") or ""
    endpoint = os.environ.get("S3_ENDPOINT") or ""
    prefix = os.environ.get("S3_PREFIX") or ""
    failed = False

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
        print(f"VERIFY_FAIL: lifecycle rule_count={len(rules)}")
        return 1
    rule = rules[0]
    exp = (rule.get("Expiration") or {}).get("Days")
    non = (rule.get("NoncurrentVersionExpiration") or {}).get("NoncurrentDays")
    abort = (rule.get("AbortIncompleteMultipartUpload") or {}).get("DaysAfterInitiation")
    print(
        f"lifecycle expiration={exp} noncurrent={non} abort={abort} status={rule.get('Status')}"
    )
    if exp != 30 or non != 30 or abort != 1 or rule.get("Status") != "Enabled":
        print("VERIFY_FAIL: lifecycle is not 30/30/1 Enabled")
        failed = True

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
    current = {
        (obj.get("Key") or "").rsplit("/", 1)[-1]: obj
        for obj in (aws_json(cmd).get("Contents") or [])
    }
    backups = {
        name: obj
        for name, obj in current.items()
        if name.startswith("backup-") and name.endswith(".enc")
    }
    print(f"current_backup_count={len(backups)}")

    new_sql = sorted(
        n for n in backups if n.startswith("backup-2026-09-14-03-") and n.endswith(".sql.enc")
    )
    new_st = sorted(
        n
        for n in backups
        if n.startswith("backup-2026-09-14-03-") and n.endswith(".storage.tar.gz.enc")
    )
    if len(new_sql) != 1 or len(new_st) != 1:
        print(f"VERIFY_FAIL: expected one new 03:* sql and storage, got sql={new_sql} storage={new_st}")
        failed = True
    else:
        for name in (new_sql[0], new_st[0]):
            obj = backups[name]
            size = int(obj.get("Size") or 0)
            lm = obj.get("LastModified") or ""
            print(f"NEW_NIGHTLY key={name} size={size} last_modified={lm} current=yes")
            if size <= 0:
                print(f"VERIFY_FAIL: zero-byte object {name}")
                failed = True

    for name, size in {**SEP9, **MANUAL}.items():
        obj = backups.get(name)
        if not obj:
            print(f"VERIFY_FAIL: expected current object missing: {name}")
            failed = True
            continue
        got = int(obj.get("Size") or 0)
        print(f"STILL_CURRENT key={name} size={got} last_modified={obj.get('LastModified')} current=yes")
        if name in SEP9 and got != size:
            print(f"VERIFY_FAIL: size changed for {name}")
            failed = True
        if name in MANUAL and got != size:
            print(f"VERIFY_FAIL: size changed for {name}")
            failed = True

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
        (m.get("Key") or "").rsplit("/", 1)[-1]
        for m in (versions.get("DeleteMarkers") or [])
        if m.get("IsLatest")
        and ((m.get("Key") or "").rsplit("/", 1)[-1]).startswith("backup-")
        and ((m.get("Key") or "").rsplit("/", 1)[-1]).endswith(".enc")
    ]
    print(f"latest_backup_delete_markers={len(latest_markers)}")
    if latest_markers:
        print("VERIFY_FAIL: unexpected latest delete markers", ",".join(latest_markers))
        failed = True

    local_dir = Path(os.environ.get("LOCAL_BACKUP_DIR") or "/var/backups/vizium")
    print(f"local_dir={local_dir}")
    if new_sql and new_st:
        for name in (new_sql[0], new_st[0]):
            path = local_dir / name
            if not path.is_file():
                print(f"VERIFY_FAIL: local copy missing {path}")
                failed = True
                continue
            size = path.stat().st_size
            print(f"LOCAL key={name} size={size}")
            if size <= 0:
                print(f"VERIFY_FAIL: local copy zero bytes {name}")
                failed = True

    if failed:
        return 1
    print("S3_LOCAL_RETENTION=PASS")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
