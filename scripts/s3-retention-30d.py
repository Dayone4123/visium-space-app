#!/usr/bin/env python3
"""Audit or apply the backup lifecycle that removes every version within 30 days.

The default mode is read-only. Passing --apply writes two lifecycle rules and
rolls the original configuration back if the provider rejects or changes them.
Secret values and object keys are never printed.
"""
from __future__ import annotations

import argparse
import json
import os
import stat
import subprocess
import tempfile
from datetime import datetime, timezone
from pathlib import Path


LEGACY_RULE_ID = "rule-1788438869361-7fdbccb9-efb"
MARKER_RULE_ID = "vizium-expired-delete-markers"
CURRENT_DAYS = 25
NONCURRENT_DAYS = 1
LOCK_DAYS = 14


def read_env_file(path: Path) -> dict[str, str]:
    allowed = {
        "S3_ENDPOINT",
        "S3_BUCKET",
        "S3_ACCESS_KEY",
        "S3_SECRET_KEY",
        "S3_PREFIX",
        "S3_REGION",
    }
    values: dict[str, str] = {}
    raw = path.read_bytes()
    if raw.startswith((b"\xff\xfe", b"\xfe\xff")):
        text = raw.decode("utf-16")
    else:
        text = raw.decode("utf-8-sig")
    for line in text.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or "=" not in stripped:
            continue
        key, value = stripped.split("=", 1)
        key = key.strip()
        if key not in allowed:
            continue
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        values[key] = value
    return values


def aws_env(values: dict[str, str]) -> dict[str, str]:
    required = ("S3_ENDPOINT", "S3_BUCKET", "S3_ACCESS_KEY", "S3_SECRET_KEY")
    missing = [name for name in required if not values.get(name)]
    if missing:
        raise SystemExit("STOP missing " + ",".join(missing))
    env = os.environ.copy()
    env.update(
        {
            "AWS_ACCESS_KEY_ID": values["S3_ACCESS_KEY"],
            "AWS_SECRET_ACCESS_KEY": values["S3_SECRET_KEY"],
            "AWS_DEFAULT_REGION": values.get("S3_REGION") or "ru-1",
            "AWS_EC2_METADATA_DISABLED": "true",
            "AWS_REQUEST_CHECKSUM_CALCULATION": "WHEN_REQUIRED",
            "AWS_RESPONSE_CHECKSUM_VALIDATION": "WHEN_REQUIRED",
        }
    )
    return env


def aws_json(values: dict[str, str], operation: str, *extra: str) -> dict:
    command = [
        "aws",
        "s3api",
        operation,
        "--bucket",
        values["S3_BUCKET"],
        "--endpoint-url",
        values["S3_ENDPOINT"],
        "--output",
        "json",
        *extra,
    ]
    output = subprocess.check_output(command, text=True, stderr=subprocess.PIPE, env=aws_env(values))
    return json.loads(output or "{}")


def put_lifecycle(values: dict[str, str], payload: dict) -> None:
    fd, temp_name = tempfile.mkstemp(prefix="vizium-lifecycle-", suffix=".json")
    path = Path(temp_name)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(payload, handle, separators=(",", ":"))
        path.chmod(stat.S_IRUSR | stat.S_IWUSR)
        aws_json(values, "put-bucket-lifecycle-configuration", "--lifecycle-configuration", f"file://{path}")
    finally:
        path.unlink(missing_ok=True)


def rule_prefix(rule: dict) -> str | None:
    if isinstance(rule.get("Prefix"), str):
        return rule["Prefix"]
    filter_value = rule.get("Filter")
    if isinstance(filter_value, dict) and isinstance(filter_value.get("Prefix"), str):
        return filter_value["Prefix"]
    return None


def desired_lifecycle(prefix: str) -> dict:
    return {
        "Rules": [
            {
                "ID": LEGACY_RULE_ID,
                "Status": "Enabled",
                "Prefix": prefix,
                "Expiration": {"Days": CURRENT_DAYS},
                "NoncurrentVersionExpiration": {"NoncurrentDays": NONCURRENT_DAYS},
                "AbortIncompleteMultipartUpload": {"DaysAfterInitiation": 1},
            },
            {
                "ID": MARKER_RULE_ID,
                "Status": "Enabled",
                "Prefix": prefix,
                "Expiration": {"ExpiredObjectDeleteMarker": True},
            },
        ]
    }


def lifecycle_state(payload: dict) -> tuple[str, str]:
    rules = payload.get("Rules") or []
    by_id = {rule.get("ID"): rule for rule in rules if isinstance(rule, dict)}
    legacy = by_id.get(LEGACY_RULE_ID)
    if len(rules) == 1 and legacy:
        prefix = rule_prefix(legacy)
        if (
            prefix is not None
            and legacy.get("Status") == "Enabled"
            and (legacy.get("Expiration") or {}).get("Days") == 30
            and (legacy.get("NoncurrentVersionExpiration") or {}).get("NoncurrentDays") == 30
            and (legacy.get("AbortIncompleteMultipartUpload") or {}).get("DaysAfterInitiation") == 1
        ):
            return "legacy_30_30", prefix
    marker = by_id.get(MARKER_RULE_ID)
    if len(rules) == 2 and legacy and marker:
        prefix = rule_prefix(legacy)
        if (
            prefix is not None
            and rule_prefix(marker) == prefix
            and legacy.get("Status") == "Enabled"
            and marker.get("Status") == "Enabled"
            and (legacy.get("Expiration") or {}).get("Days") == CURRENT_DAYS
            and (legacy.get("NoncurrentVersionExpiration") or {}).get("NoncurrentDays") == NONCURRENT_DAYS
            and (legacy.get("AbortIncompleteMultipartUpload") or {}).get("DaysAfterInitiation") == 1
            and (marker.get("Expiration") or {}).get("ExpiredObjectDeleteMarker") is True
        ):
            return "retention_25_1_markers", prefix
    return "unexpected", ""


def assert_object_lock(payload: dict) -> None:
    config = payload.get("ObjectLockConfiguration") or {}
    retention = ((config.get("Rule") or {}).get("DefaultRetention") or {})
    if (
        config.get("ObjectLockEnabled") != "Enabled"
        or retention.get("Mode") != "COMPLIANCE"
        or retention.get("Days") != LOCK_DAYS
    ):
        raise SystemExit("STOP Object Lock is not COMPLIANCE 14 days")


def version_age_summary(payload: dict) -> str:
    now = datetime.now(timezone.utc)

    def ages(items: list[dict]) -> list[int]:
        result: list[int] = []
        for item in items:
            raw = item.get("LastModified")
            if not raw:
                continue
            created = datetime.fromisoformat(str(raw).replace("Z", "+00:00"))
            result.append((now - created).days)
        return result

    versions = ages(payload.get("Versions") or [])
    markers = ages(payload.get("DeleteMarkers") or [])
    return (
        f"versions={len(versions)} age_ge_25={sum(age >= 25 for age in versions)} "
        f"age_ge_30={sum(age >= 30 for age in versions)} oldest_days={max(versions) if versions else 0} "
        f"markers={len(markers)} marker_oldest_days={max(markers) if markers else 0}"
    )


def selftest() -> None:
    legacy = {
        "Rules": [{
            "ID": LEGACY_RULE_ID,
            "Status": "Enabled",
            "Prefix": "",
            "Expiration": {"Days": 30},
            "NoncurrentVersionExpiration": {"NoncurrentDays": 30},
            "AbortIncompleteMultipartUpload": {"DaysAfterInitiation": 1},
        }]
    }
    assert lifecycle_state(legacy) == ("legacy_30_30", "")
    desired = desired_lifecycle("")
    assert lifecycle_state(desired) == ("retention_25_1_markers", "")
    assert len(desired["Rules"]) == 2
    assert desired["Rules"][0]["Expiration"] == {"Days": 25}
    assert desired["Rules"][1]["Expiration"] == {"ExpiredObjectDeleteMarker": True}
    assert lifecycle_state({"Rules": []})[0] == "unexpected"
    print("S3_RETENTION_SELFTEST_OK")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--env-file", default="/etc/vizium/backup.env")
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--selftest", action="store_true")
    args = parser.parse_args()
    if args.selftest:
        selftest()
        return 0

    values = read_env_file(Path(args.env_file))
    before = aws_json(values, "get-bucket-lifecycle-configuration")
    state, prefix = lifecycle_state(before)
    print(f"lifecycle_state={state}")
    if state == "unexpected":
        print("STOP lifecycle differs from the reviewed baseline")
        return 1
    assert_object_lock(aws_json(values, "get-object-lock-configuration"))
    print("object_lock=COMPLIANCE_14")
    versions = aws_json(values, "list-object-versions")
    print(version_age_summary(versions))
    if state == "retention_25_1_markers":
        print("lifecycle_change=skipped_already_applied")
        return 0
    if not args.apply:
        print("lifecycle_change=dry_run use --apply after approval")
        return 0

    backup_dir = Path("/var/backups/vizium")
    backup_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    backup_path = backup_dir / f"lifecycle-before-25-1-{stamp}.json"
    backup_path.write_text(json.dumps(before, separators=(",", ":")), encoding="utf-8")
    backup_path.chmod(stat.S_IRUSR | stat.S_IWUSR)
    desired = desired_lifecycle(prefix)
    try:
        put_lifecycle(values, desired)
        after = aws_json(values, "get-bucket-lifecycle-configuration")
        after_state, after_prefix = lifecycle_state(after)
        if after_state != "retention_25_1_markers" or after_prefix != prefix:
            raise RuntimeError("provider returned an unexpected lifecycle")
    except Exception as exc:
        print(f"ROLLBACK lifecycle apply failed: {type(exc).__name__}")
        put_lifecycle(values, before)
        rolled_back, _ = lifecycle_state(aws_json(values, "get-bucket-lifecycle-configuration"))
        print(f"rollback_state={rolled_back}")
        return 1
    print(f"lifecycle_change=applied backup={backup_path}")
    print("lifecycle_state=retention_25_1_markers")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
