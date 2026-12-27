#!/usr/bin/env python3
"""Remove backup-* delete markers only. Never delete object versions. No credentials in output."""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys

CANARY = (
    {
        "key": "backup-2026-09-09-05-31.sql.enc",
        "marker": "-XukhWrESGe9dTAF9hmhHPAurPt1UBr",
        "object_version": "agxqyvMaz5V79pG9E6PaHsiDDB1bs0D",
        "size": 492704,
    },
    {
        "key": "backup-2026-09-09-05-31.storage.tar.gz.enc",
        "marker": "rBNRmBLtXMmAi4d6P-.gs58Fv8odgWp",
        "object_version": "Lym7rFsZxqJwtpyL5z8kf3Zu.I15x7-",
        "size": 84735984,
    },
)

# Extra denylist of known ciphertext version IDs from the 13 Sep audit.
FORBIDDEN_OBJECT_VERSIONS = {
    "agxqyvMaz5V79pG9E6PaHsiDDB1bs0D",
    "Lym7rFsZxqJwtpyL5z8kf3Zu.I15x7-",
    "7fefAvmhsRU2UeFwv13cROS0ALJanSJ",
    "HvmOtIjFfs5-5.JRjss4QsI6uG44JZX",
    "pI14lQsW8y8FRH3hcplwRfGT2nVV6Dz",
    "T.6AalkCoc68A1cK9S4jOiTkG31nQz8",
    ".C1u8TMXSrbE4Bo2OhJVSX5d0hHJP5y",
    "qZnL1CT53NmFzMnJEM8jiAKENrnZn44",
    "YEGVNJ300Qu8vlBs37GE2YnMgrn.LyV",
    "qToBVOLcmhotgVZDG2h85uUn3KUJcFC",
    "wasjLyeYiirxv4Cz5sBffor0qiW7wOO",
}


def aws_json(cmd: list[str]) -> dict:
    raw = subprocess.check_output(cmd, text=True, stderr=subprocess.PIPE)
    return json.loads(raw or "{}")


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


def list_current(bucket: str, endpoint: str, prefix: str) -> dict[str, dict]:
    out: dict[str, dict] = {}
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
        for obj in data.get("Contents") or []:
            key = obj.get("Key") or ""
            name = key.rsplit("/", 1)[-1]
            out[name] = obj
        if not data.get("IsTruncated"):
            break
        token = data.get("NextContinuationToken")
        if not token:
            break
    return out


def head_object(bucket: str, endpoint: str, key: str, version_id: str | None = None) -> dict:
    cmd = [
        "aws",
        "s3api",
        "head-object",
        "--bucket",
        bucket,
        "--key",
        key,
        "--endpoint-url",
        endpoint,
        "--output",
        "json",
    ]
    if version_id:
        cmd.append(f"--version-id={version_id}")
    return aws_json(cmd)


def backup_name(key: str) -> str:
    return key.rsplit("/", 1)[-1]


def is_backup_enc(key: str) -> bool:
    name = backup_name(key)
    return name.startswith("backup-") and name.endswith(".enc")


def delete_marker_only(
    bucket: str,
    endpoint: str,
    key: str,
    marker_id: str,
    object_version_ids: set[str],
) -> None:
    if marker_id in object_version_ids:
        raise SystemExit(f"STOP: refusing to delete object version {marker_id}")
    if marker_id in FORBIDDEN_OBJECT_VERSIONS:
        raise SystemExit("STOP: VersionId is a known ciphertext object version")
    print(f"undelete_delete_marker key={backup_name(key)} marker_version={marker_id}")
    try:
        subprocess.check_output(
            [
                "aws",
                "s3api",
                "delete-object",
                "--bucket",
                bucket,
                "--key",
                key,
                f"--version-id={marker_id}",
                "--endpoint-url",
                endpoint,
                "--output",
                "json",
            ],
            stderr=subprocess.STDOUT,
            text=True,
        )
    except subprocess.CalledProcessError as exc:
        print("STOP: delete-object of delete marker failed")
        print((exc.output or "")[-240:].replace("\n", " "))
        raise SystemExit(1)


def find_latest_marker(markers: list[dict], key: str) -> dict | None:
    latest = [m for m in markers if m.get("Key") == key and m.get("IsLatest")]
    return latest[0] if latest else None


def canary(bucket: str, endpoint: str, prefix: str) -> int:
    versions, markers = paginate_versions(bucket, endpoint, prefix)
    object_ids = {v.get("VersionId") for v in versions if v.get("VersionId")}
    current = list_current(bucket, endpoint, prefix)
    removed = 0
    for item in CANARY:
        key = item["key"]
        expected_marker = item["marker"]
        object_vid = item["object_version"]
        if object_vid not in object_ids:
            print(f"STOP: ciphertext version missing before undelete key={key}")
            return 1
        if expected_marker in object_ids:
            print("STOP: expected delete-marker VersionId is present as an object version")
            return 1
        cur = current.get(key)
        marker = find_latest_marker(markers, key)
        if cur and int(cur.get("Size") or 0) == item["size"] and not marker:
            print(f"canary_already_current key={key} size={cur.get('Size')}")
            continue
        if not marker:
            print(f"STOP: no latest delete marker for {key}")
            return 1
        if marker.get("VersionId") != expected_marker:
            print(
                f"STOP: live delete-marker VersionId mismatch key={key} "
                f"live={marker.get('VersionId')} expected={expected_marker}"
            )
            return 1
        delete_marker_only(bucket, endpoint, key, expected_marker, object_ids)
        removed += 1

    versions2, markers2 = paginate_versions(bucket, endpoint, prefix)
    object_ids2 = {v.get("VersionId") for v in versions2 if v.get("VersionId")}
    current2 = list_current(bucket, endpoint, prefix)
    for item in CANARY:
        key = item["key"]
        if find_latest_marker(markers2, key):
            print(f"STOP: delete marker still latest after undelete key={key}")
            return 1
        if item["object_version"] not in object_ids2:
            print(f"STOP: ciphertext version disappeared key={key}")
            return 1
        cur = current2.get(key)
        if not cur:
            print(f"STOP: key not current after undelete {key}")
            return 1
        size = int(cur.get("Size") or 0)
        if size != item["size"]:
            print(f"STOP: size mismatch key={key} size={size} expected={item['size']}")
            return 1
        head = head_object(bucket, endpoint, key)
        head_size = int(head.get("ContentLength") or 0)
        if head_size != item["size"]:
            print(f"STOP: HEAD size mismatch key={key} size={head_size}")
            return 1
        head_ver = head_object(bucket, endpoint, key, item["object_version"])
        if int(head_ver.get("ContentLength") or 0) != item["size"]:
            print(f"STOP: HEAD-by-version size mismatch key={key}")
            return 1
        print(
            f"CANARY_OK key={key} current=yes size={size} "
            f"object_version_present=yes head=yes"
        )
    print(f"canary_markers_removed={removed}")
    print("PHASE2_CANARY=PASS")
    return 0


def rest(bucket: str, endpoint: str, prefix: str) -> int:
    versions, markers = paginate_versions(bucket, endpoint, prefix)
    object_ids = {v.get("VersionId") for v in versions if v.get("VersionId")}
    canary_keys = {item["key"] for item in CANARY}
    targets = []
    for marker in markers:
        key = marker.get("Key") or ""
        if not is_backup_enc(key):
            continue
        name = backup_name(key)
        if name in canary_keys:
            continue
        if not marker.get("IsLatest"):
            continue
        vid = marker.get("VersionId") or ""
        if not vid:
            print(f"STOP: delete marker without VersionId key={name}")
            return 1
        if vid in object_ids or vid in FORBIDDEN_OBJECT_VERSIONS:
            print(f"STOP: latest VersionId is an object version key={name}")
            return 1
        targets.append((key, vid, name))

    print(f"rest_targets={len(targets)}")
    current_now = list_current(bucket, endpoint, prefix)
    backup_now = {
        name: obj
        for name, obj in current_now.items()
        if name.startswith("backup-") and name.endswith(".enc")
    }
    if len(targets) == 0 and len(backup_now) == 11:
        print("rest_already_complete current_backup_objects=11 latest_markers=0")
        print("rest_markers_removed=0")
        print("PHASE3_REST=PASS")
        return 0
    if len(targets) != 9:
        print(f"STOP: expected 9 remaining delete markers, found {len(targets)}")
        return 1

    removed = 0
    for key, vid, name in targets:
        print(f"validated_marker key={name} is_latest=true is_delete_marker=true")
        delete_marker_only(bucket, endpoint, key, vid, object_ids)
        removed += 1

    current = list_current(bucket, endpoint, prefix)
    versions2, markers2 = paginate_versions(bucket, endpoint, prefix)
    backup_current = {
        name: obj
        for name, obj in current.items()
        if name.startswith("backup-") and name.endswith(".enc")
    }
    print(f"current_backup_objects={len(backup_current)}")
    latest_backup_markers = [
        m
        for m in markers2
        if is_backup_enc(m.get("Key") or "") and m.get("IsLatest")
    ]
    if latest_backup_markers:
        print("STOP: backup-* still has latest delete markers")
        for m in latest_backup_markers:
            print("still_latest_marker", backup_name(m.get("Key") or ""))
        return 1
    if len(backup_current) != 11:
        print(f"STOP: expected 11 current backup objects, found {len(backup_current)}")
        return 1

    object_ids2 = {v.get("VersionId") for v in versions2 if v.get("VersionId")}
    print("key | size | original_last_modified | current")
    rows = []
    for obj in versions2:
        name = backup_name(obj.get("Key") or "")
        if not (name.startswith("backup-") and name.endswith(".enc")):
            continue
        rows.append(
            (
                name,
                int(obj.get("Size") or 0),
                obj.get("LastModified") or "",
                "yes" if name in backup_current else "no",
            )
        )
    rows.sort(key=lambda r: r[0])
    for name, size, lm, cur in rows:
        print(f"CURRENT_ROW {name} size={size} original_last_modified={lm} current={cur}")
        if cur != "yes":
            print(f"STOP: expected current {name}")
            return 1
        if obj_size_mismatch(backup_current[name], size):
            print(f"STOP: current size != version size for {name}")
            return 1
        if name in {item["key"] for item in CANARY}:
            expected = next(item["size"] for item in CANARY if item["key"] == name)
            if int(backup_current[name].get("Size") or 0) != expected:
                print(f"STOP: sep9 size changed {name}")
                return 1
        # ciphertext versions still present
        # (already listed in versions2)
        _ = object_ids2
    print(f"rest_markers_removed={removed}")
    print("PHASE3_REST=PASS")
    return 0


def obj_size_mismatch(current_obj: dict, version_size: int) -> bool:
    return int(current_obj.get("Size") or 0) != version_size


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--mode", choices=("canary", "rest"), required=True)
    args = parser.parse_args()
    bucket = os.environ.get("S3_BUCKET") or ""
    endpoint = os.environ.get("S3_ENDPOINT") or ""
    prefix = os.environ.get("S3_PREFIX") or ""
    if not bucket or not endpoint:
        print("STOP missing S3_BUCKET or S3_ENDPOINT", file=sys.stderr)
        return 1
    if args.mode == "canary":
        return canary(bucket, endpoint, prefix)
    return rest(bucket, endpoint, prefix)


if __name__ == "__main__":
    raise SystemExit(main())
