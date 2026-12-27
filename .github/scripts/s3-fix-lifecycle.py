#!/usr/bin/env python3
"""Change only current-object Expiration 3 → 30 days. Never print credentials."""
from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

EXPECTED_ID = "rule-1788438869361-7fdbccb9-efb"


def aws_json(cmd: list[str]) -> dict:
    raw = subprocess.check_output(cmd, text=True, stderr=subprocess.PIPE)
    return json.loads(raw or "{}")


def aws_ok(cmd: list[str]) -> None:
    try:
        subprocess.check_output(cmd, stderr=subprocess.STDOUT, text=True)
    except subprocess.CalledProcessError as exc:
        print("STOP: aws put-bucket-lifecycle-configuration failed")
        print((exc.output or "")[-240:].replace("\n", " "))
        raise SystemExit(1)


def summarize(data: dict) -> dict:
    rules = data.get("Rules") or []
    if len(rules) != 1:
        return {"rule_count": len(rules)}
    rule = rules[0]
    exp = rule.get("Expiration") or {}
    non = rule.get("NoncurrentVersionExpiration") or {}
    abort = rule.get("AbortIncompleteMultipartUpload") or {}
    return {
        "rule_count": 1,
        "id": rule.get("ID"),
        "status": rule.get("Status"),
        "prefix": rule.get("Prefix", "<absent>"),
        "filter": rule.get("Filter", "<absent>"),
        "expiration_days": exp.get("Days"),
        "noncurrent_days": non.get("NoncurrentDays"),
        "abort_days": abort.get("DaysAfterInitiation"),
    }


def main() -> int:
    bucket = os.environ.get("S3_BUCKET") or ""
    endpoint = os.environ.get("S3_ENDPOINT") or ""
    if not bucket or not endpoint:
        print("STOP missing S3_BUCKET or S3_ENDPOINT", file=sys.stderr)
        return 1

    get_cmd = [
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
    before = aws_json(get_cmd)
    before_s = summarize(before)
    print("lifecycle_before", json.dumps(before_s, sort_keys=True))
    print("lifecycle_before_json", json.dumps(before, sort_keys=True, ensure_ascii=True))

    if before_s.get("rule_count") != 1:
        print("STOP: expected exactly 1 lifecycle rule")
        return 1
    if before_s.get("id") != EXPECTED_ID:
        print("STOP: lifecycle rule ID changed; refusing to edit a different rule")
        return 1
    if before_s.get("status") != "Enabled":
        print("STOP: lifecycle rule is not Enabled")
        return 1
    if before_s.get("noncurrent_days") != 30:
        print("STOP: NoncurrentVersionExpiration is not 30")
        return 1
    if before_s.get("abort_days") != 1:
        print("STOP: AbortIncompleteMultipartUpload is not 1")
        return 1
    if before_s.get("prefix") not in ("", "<absent>"):
        print("STOP: prefix/filter changed unexpectedly")
        return 1
    if before_s.get("filter") not in ("<absent>", {}, {"Prefix": ""}):
        print("STOP: filter changed unexpectedly")
        return 1
    days = before_s.get("expiration_days")
    if days not in (3, 30):
        print(f"STOP: current Expiration Days={days}, expected 3 (or already 30)")
        return 1

    if days == 30:
        print("lifecycle_put=skipped already_30")
    else:
        payload = json.loads(json.dumps(before))
        payload["Rules"][0]["Expiration"]["Days"] = 30
        fd, tmp = tempfile.mkstemp(prefix="vizium-lifecycle-", suffix=".json")
        try:
            os.write(fd, json.dumps(payload).encode("utf-8"))
            os.close(fd)
            os.chmod(tmp, 0o600)
            aws_ok(
                [
                    "aws",
                    "s3api",
                    "put-bucket-lifecycle-configuration",
                    "--bucket",
                    bucket,
                    "--endpoint-url",
                    endpoint,
                    "--lifecycle-configuration",
                    f"file://{tmp}",
                ]
            )
            print("lifecycle_put=updated_expiration_3_to_30")
        finally:
            Path(tmp).unlink(missing_ok=True)

    after = aws_json(get_cmd)
    after_s = summarize(after)
    print("lifecycle_after", json.dumps(after_s, sort_keys=True))
    print("lifecycle_after_json", json.dumps(after, sort_keys=True, ensure_ascii=True))

    ok = (
        after_s.get("expiration_days") == 30
        and after_s.get("noncurrent_days") == 30
        and after_s.get("abort_days") == 1
        and after_s.get("status") == "Enabled"
        and after_s.get("id") == EXPECTED_ID
        and after_s.get("rule_count") == 1
    )
    prefix_ok = after_s.get("prefix") in ("", "<absent>") and after_s.get("filter") in (
        "<absent>",
        {},
        {"Prefix": ""},
    )
    if not ok or not prefix_ok:
        print("STOP: lifecycle after-check failed")
        return 1
    print("PHASE1_LIFECYCLE=PASS")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
