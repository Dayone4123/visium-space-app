#!/usr/bin/env python3
"""Read-only Timeweb S3 deletion audit. Never prints credentials. Never deletes."""
from __future__ import annotations

import json
import os
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from urllib.parse import urlparse

BACKUP_SEP9_JOB_UTC = datetime(2026, 9, 9, 2, 31, 28, tzinfo=timezone.utc)
RETENTION_DAYS = 30

INTERESTING = {
    "backup-2026-09-09-05-31.sql.enc",
    "backup-2026-09-09-05-31.storage.tar.gz.enc",
}


def aws_json(cmd: list[str], allow_missing: bool = False) -> dict:
    try:
        raw = subprocess.check_output(cmd, text=True, stderr=subprocess.PIPE)
    except subprocess.CalledProcessError as exc:
        err = (exc.stderr or exc.output or "")[-500:]
        if allow_missing:
            print(f"aws_missing cmd={' '.join(cmd[1:3])} exit={exc.returncode}")
            if err.strip():
                print("aws_missing_tail", err.replace("\n", " ")[:240])
            return {}
        print("aws_cmd_failed", " ".join(cmd[:4]), file=sys.stderr)
        if err:
            print(err.replace("\n", " ")[:300], file=sys.stderr)
        raise
    return json.loads(raw or "{}")


def parse_ts(value: str | None) -> datetime | None:
    if not isinstance(value, str) or not value:
        return None
    ts = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if ts.tzinfo is None:
        ts = ts.replace(tzinfo=timezone.utc)
    return ts.astimezone(timezone.utc)


def fmt_ts(ts: datetime | None) -> str:
    if ts is None:
        return ""
    msk = ts.astimezone(timezone(timedelta(hours=3)))
    return f"{ts.strftime('%Y-%m-%dT%H:%M:%S.%f')[:-3]}Z / {msk.strftime('%Y-%m-%d %H:%M:%S')} MSK"


def paginate_versions(bucket: str, endpoint: str, prefix: str) -> tuple[list[dict], list[dict]]:
    versions: list[dict] = []
    markers: list[dict] = []
    key_marker = None
    version_marker = None
    while True:
        cmd = [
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
            cmd.extend(["--prefix", prefix])
        if key_marker:
            cmd.extend(["--key-marker", key_marker])
        if version_marker:
            cmd.extend(["--version-id-marker", version_marker])
        data = aws_json(cmd)
        versions.extend(data.get("Versions") or [])
        markers.extend(data.get("DeleteMarkers") or [])
        if not data.get("IsTruncated"):
            break
        key_marker = data.get("NextKeyMarker")
        version_marker = data.get("NextVersionIdMarker")
        if not key_marker:
            break
    return versions, markers


def print_json_block(title: str, payload: dict | list | None) -> None:
    print(f"=== {title} ===")
    if payload is None or payload == {}:
        print("ABSENT")
        return
    text = json.dumps(payload, indent=2, sort_keys=True, ensure_ascii=True)
    print(text)


def dry_purge_decision(last_modified: datetime, as_of: datetime, days: int) -> tuple[bool, float]:
    cutoff = as_of - timedelta(days=days)
    age_days = (as_of - last_modified).total_seconds() / 86400
    should_delete = last_modified <= cutoff
    return should_delete, age_days


def main() -> int:
    bucket = os.environ.get("S3_BUCKET") or ""
    endpoint = os.environ.get("S3_ENDPOINT") or ""
    prefix = os.environ.get("S3_PREFIX") or ""
    if not bucket or not endpoint:
        print("AUDIT_FAIL missing S3_BUCKET or S3_ENDPOINT", file=sys.stderr)
        return 1

    print("=== audit identity ===")
    print(f"endpoint_host={urlparse(endpoint).hostname or 'unparsed'}")
    print(f"bucket_chars={len(bucket)}")
    print(f"prefix_empty={'yes' if prefix == '' else 'no'}")
    print(f"as_of_utc={datetime.now(timezone.utc).isoformat()}")
    print("mutating_calls=none")

    print("=== versioning ===")
    versioning = aws_json(
        [
            "aws",
            "s3api",
            "get-bucket-versioning",
            "--bucket",
            bucket,
            "--endpoint-url",
            endpoint,
            "--output",
            "json",
        ],
        allow_missing=True,
    )
    print_json_block("get-bucket-versioning", versioning)
    print(f"versioning_status={versioning.get('Status') or 'EMPTY_OR_UNSET'}")
    print(f"mfa_delete={versioning.get('MFADelete') or 'not_reported'}")

    print("=== object lock ===")
    lock = aws_json(
        [
            "aws",
            "s3api",
            "get-object-lock-configuration",
            "--bucket",
            bucket,
            "--endpoint-url",
            endpoint,
            "--output",
            "json",
        ],
        allow_missing=True,
    )
    if lock:
        print_json_block("get-object-lock-configuration", lock)
    else:
        print("object_lock=ABSENT_OR_UNAVAILABLE")

    print("=== lifecycle ===")
    lifecycle = aws_json(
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
        ],
        allow_missing=True,
    )
    if lifecycle:
        print_json_block("get-bucket-lifecycle-configuration", lifecycle)
        rules = lifecycle.get("Rules") or []
        print(f"lifecycle_rule_count={len(rules)}")
        for i, rule in enumerate(rules):
            filt = rule.get("Filter") or rule.get("Prefix")
            print(
                f"lifecycle_rule index={i} id={rule.get('ID')} status={rule.get('Status')} "
                f"expiration={rule.get('Expiration')} noncurrent={rule.get('NoncurrentVersionExpiration')} "
                f"abort_mpu={rule.get('AbortIncompleteMultipartUpload')} "
                f"expired_delete_marker={rule.get('ExpiredObjectDeleteMarker') or (rule.get('Expiration') or {}).get('ExpiredObjectDeleteMarker')} "
                f"filter={filt}"
            )
    else:
        print("lifecycle=ABSENT")

    versions, markers = paginate_versions(bucket, endpoint, prefix)
    print(f"version_count={len(versions)}")
    print(f"delete_marker_count={len(markers)}")

    versions_by_key: dict[str, list[dict]] = {}
    for obj in versions:
        key = obj.get("Key") or ""
        versions_by_key.setdefault(key, []).append(obj)
    for items in versions_by_key.values():
        items.sort(key=lambda o: parse_ts(o.get("LastModified")) or datetime.min.replace(tzinfo=timezone.utc), reverse=True)

    markers_by_key: dict[str, list[dict]] = {}
    for obj in markers:
        key = obj.get("Key") or ""
        name = key.rsplit("/", 1)[-1]
        if not (name.startswith("backup-") and name.endswith(".enc")):
            continue
        markers_by_key.setdefault(key, []).append(obj)
    for items in markers_by_key.values():
        items.sort(key=lambda o: parse_ts(o.get("LastModified")) or datetime.min.replace(tzinfo=timezone.utc), reverse=True)

    print("=== delete markers ===")
    marker_times: list[datetime] = []
    rows = []
    for key in sorted(markers_by_key):
        current = next((m for m in markers_by_key[key] if m.get("IsLatest")), markers_by_key[key][0])
        marker_ts = parse_ts(current.get("LastModified"))
        if marker_ts:
            marker_times.append(marker_ts)
        prev_versions = versions_by_key.get(key) or []
        prev = prev_versions[0] if prev_versions else None
        prev_ts = parse_ts(prev.get("LastModified")) if prev else None
        row = {
            "key": key.rsplit("/", 1)[-1],
            "marker_vid": current.get("VersionId") or "",
            "marker_latest": bool(current.get("IsLatest")),
            "marker_ts": marker_ts,
            "prev_vid": (prev or {}).get("VersionId") or "",
            "prev_ts": prev_ts,
            "prev_size": int((prev or {}).get("Size") or 0),
        }
        rows.append(row)
        flag = " SEP9" if row["key"] in INTERESTING else ""
        print(
            f"MARKER{flag} key={row['key']} "
            f"delete_marker_version={row['marker_vid']} "
            f"delete_marker_latest={row['marker_latest']} "
            f"delete_marker_last_modified={fmt_ts(row['marker_ts'])} "
            f"prev_version={row['prev_vid']} "
            f"prev_last_modified={fmt_ts(row['prev_ts'])} "
            f"prev_size={row['prev_size']}"
        )

    if marker_times:
        first = min(marker_times)
        last = max(marker_times)
        span = (last - first).total_seconds()
        unique = sorted({t.strftime('%Y-%m-%dT%H:%M:%S') for t in marker_times})
        print(f"marker_time_min={fmt_ts(first)}")
        print(f"marker_time_max={fmt_ts(last)}")
        print(f"marker_span_seconds={span:.3f}")
        print(f"marker_distinct_second_count={len(unique)}")
        if span <= 2:
            print("marker_pattern=SIMULTANEOUS")
        elif span <= 120:
            print("marker_pattern=CLUSTERED")
        else:
            print("marker_pattern=SPREAD")
        # grouping by minute
        by_minute: dict[str, int] = {}
        for t in marker_times:
            by_minute[t.strftime('%Y-%m-%dT%H:%M')] = by_minute.get(t.strftime('%Y-%m-%dT%H:%M'), 0) + 1
        for minute, count in sorted(by_minute.items()):
            print(f"marker_group minute={minute}Z count={count}")

    print("=== dry purge simulation (no deletes) ===")
    print("purge_uses=aws s3 rm after list-objects-v2")
    print("purge_cutoff=datetime.now(timezone.utc) - timedelta(days=BACKUP_RETENTION_DAYS)")
    print("purge_compares=LastModified from list-objects-v2, ISO parsed, UTC")
    print("purge_pattern=basename startswith backup- and endswith .enc")
    print("note=list-objects-v2 sees only current objects; delete markers hide versions from purge")
    as_of_sep9 = BACKUP_SEP9_JOB_UTC
    as_of_now = datetime.now(timezone.utc)
    print(f"sim_as_of_sep9_job={as_of_sep9.isoformat()}")
    print(f"sim_cutoff_sep9={(as_of_sep9 - timedelta(days=RETENTION_DAYS)).isoformat()}")
    print(f"sim_as_of_now={as_of_now.isoformat()}")
    print(f"sim_cutoff_now={(as_of_now - timedelta(days=RETENTION_DAYS)).isoformat()}")
    print("key | last_modified | age_days_at_sep9_job | should_delete_at_sep9 | age_days_now | should_delete_now")
    known = []
    for items in versions_by_key.values():
        for obj in items:
            key = (obj.get("Key") or "").rsplit("/", 1)[-1]
            if not (key.startswith("backup-") and key.endswith(".enc")):
                continue
            ts = parse_ts(obj.get("LastModified"))
            if ts is None:
                continue
            known.append((key, ts, int(obj.get("Size") or 0)))
    known.sort(key=lambda x: x[0])
    for key, ts, size in known:
        del9, age9 = dry_purge_decision(ts, as_of_sep9, RETENTION_DAYS)
        deln, agen = dry_purge_decision(ts, as_of_now, RETENTION_DAYS)
        print(
            f"DRY {key} last_modified={fmt_ts(ts)} size={size} "
            f"age_sep9={age9:.3f}d should_delete_sep9={'yes' if del9 else 'no'} "
            f"age_now={agen:.3f}d should_delete_now={'yes' if deln else 'no'}"
        )

    # parse-failure check
    print("=== parse-failure behavior ===")
    print("if LastModified missing/non-string: skip (do not delete)")
    print("if fromisoformat raises: python aborts, backup.sh fails, remaining deletes not run")
    print("comparison is ts > cutoff keep; ts <= cutoff delete")
    print("naive local datetime is forced to UTC if tzinfo missing")
    print("AUDIT_S3=PASS")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
