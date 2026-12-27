#!/usr/bin/env python3
"""Two-phase repair for one attested set of unlinked user-deletion copies.

discover-dry-run writes a root-only attestation. apply deletes only that set.
The workflow log receives counts, the newest candidate age, and fixed markers.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import stat
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
from dataclasses import dataclass

SAFE_AGE_SECONDS = 6 * 60 * 60
ATTESTATION_MAX_AGE_SECONDS = 60 * 60
ATTESTATION_CLOCK_SKEW_SECONDS = 180
CONFIRM_WORDING = "ПОДТВЕРЖДАЮ УДАЛЕНИЕ {count} БЕСХОЗНЫХ ОБЪЕКТОВ"
PHASE_DISCOVER = "discover-dry-run"
PHASE_APPLY = "apply"
EXPECTED_LINKED_OBJECTS = 23
EXPECTED_OTHER_PREFIXES = 1
OTHER_PREFIX = "jobs"
FIXED_ATTESTATION_PATH = "/var/lib/vizium/user-deletion-orphan-repair.attestation"
FIXED_LEDGER_PATH = "/var/lib/vizium/user-deletion-orphan-repair.consumed"
PUBLIC_API = "https://api.vizium-space.ru"
BUCKET = "deletion-archive"
MAX_STDOUT_BYTES = 8 * 1024 * 1024
MAX_OBJECTS = 10000
USER_BUCKETS = {"project-files", "avatars", "chat-attachments"}

UUID_ANY = re.compile(
    r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"
)
CANDIDATE_NAME = re.compile(
    r"^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"
    r"/(?:project-files|avatars|chat-attachments)/[^/\x00\r\n].*$"
)
HEX64 = re.compile(r"^[0-9a-f]{64}$")
HEX40 = re.compile(r"^[0-9a-f]{40}$")
JOURNAL_LINE = re.compile(
    r"^(?:"
    r"TELEGRAM_OUTBOUND_PAUSED_OK|"
    r"ORPHAN_REPAIR_(?:DISCOVER_OK|DISCOVER_REFUSED|APPLY_OK|APPLY_REFUSED|PARTIAL|REDISCOVER|NOTHING_TO_APPLY|"
    r"REF_REJECTED|PHASE_REJECTED|ARGS_REJECTED|GATE_FAILED|FAILED|OUTPUT_REJECTED|POSTCHECK_FAILED)|"
    r"CANDIDATE_PREFIX_COUNT=[0-9]+|"
    r"CANDIDATE_OBJECT_COUNT=[0-9]+|"
    r"NEWEST_CANDIDATE_AGE_SECONDS=[0-9]+|"
    r"LINKED_OBJECT_COUNT=[0-9]+|"
    r"OTHER_PREFIX_COUNT=[0-9]+|"
    r"ORPHAN_PREFIX_COUNT=[0-9]+|"
    r"ORPHAN_OBJECT_COUNT=[0-9]+|"
    r"DELETED_COUNT=[0-9]+|"
    r"DB_WRITES=[0-9]+|"
    r"REASON=[A-Z0-9_]+"
    r")$"
)
ATTESTATION_KEYS = {
    "v",
    "set_hash",
    "guard_fingerprint",
    "candidate_prefix_count",
    "candidate_object_count",
    "orphan_prefix_count",
    "orphan_object_count",
    "linked_object_count",
    "other_prefix_count",
    "newest_candidate_age_seconds",
    "safe_age_seconds",
    "created_at",
    "max_age_seconds",
    "git_sha",
}


class RepairError(Exception):
    def __init__(self, reason: str):
        super().__init__(reason)
        self.reason = reason


CONFIRM_RE = re.compile(r"^ПОДТВЕРЖДАЮ УДАЛЕНИЕ ([1-9][0-9]{0,4}) БЕСХОЗНЫХ ОБЪЕКТОВ$")


def confirm_phrase(count: int) -> str:
    if isinstance(count, bool) or not isinstance(count, int) or count < 1 or count > MAX_OBJECTS:
        raise RepairError("CONFIRM_REJECTED")
    return CONFIRM_WORDING.format(count=count)


def confirm_count(phrase: str) -> int | None:
    if not isinstance(phrase, str):
        return None
    match = CONFIRM_RE.fullmatch(phrase)
    if not match:
        return None
    count = int(match.group(1))
    if count < 1 or count > MAX_OBJECTS:
        return None
    return count


def journal_ok(line: str) -> bool:
    if not JOURNAL_LINE.fullmatch(line):
        return False
    if UUID_ANY.search(line):
        return False
    if any(token in line for token in ("/", "@", "\\", "eyJ")):
        return False
    return True


def emit(lines: list[str]) -> None:
    for line in lines:
        if not journal_ok(line):
            raise RepairError("OUTPUT_REJECTED")
        print(line, flush=True)


def _positive_int(value: object) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or value < 0:
        raise RepairError("OBJECT_UNSAFE")
    return value


def _text(value: object, *, limit: int) -> str:
    if not isinstance(value, str) or len(value) > limit:
        raise RepairError("OBJECT_UNSAFE")
    if any(char in value for char in ("\n", "\r", "\x00")):
        raise RepairError("OBJECT_UNSAFE")
    return value


def canonical(obj: dict) -> str:
    parts = (
        obj["id"],
        obj["name"],
        str(obj["created_at"]),
        str(obj["updated_at"]),
        obj["metadata"],
        obj["version"],
        "1" if obj["referenced"] else "0",
    )
    return "".join(f"{len(part.encode())}:{part}" for part in parts)


def set_hash(objects: list[dict]) -> str:
    body = "\n".join(sorted(canonical(obj) for obj in objects))
    return hashlib.sha256(body.encode()).hexdigest()


def parse_object(raw: object) -> dict:
    if not isinstance(raw, dict):
        raise RepairError("OBJECT_UNSAFE")
    name = _text(raw.get("name"), limit=4096)
    obj = {
        "id": _text(raw.get("id"), limit=64),
        "name": name,
        "created_at": _positive_int(raw.get("created_at")),
        "updated_at": _positive_int(raw.get("updated_at")),
        "created_age": _positive_int(raw.get("created_age")),
        "updated_age": _positive_int(raw.get("updated_age")),
        "metadata": _text(raw.get("metadata"), limit=200000),
        "version": _text(raw.get("version"), limit=128),
        "referenced": raw.get("referenced"),
    }
    if not isinstance(obj["referenced"], bool):
        raise RepairError("OBJECT_UNSAFE")
    if not UUID_ANY.fullmatch(obj["id"]):
        raise RepairError("OBJECT_UNSAFE")
    return obj


def parse_world(payload: object) -> dict:
    if not isinstance(payload, dict):
        raise RepairError("SQL_FAILED")
    objects_raw = payload.get("objects")
    archive_ids_raw = payload.get("archive_ids")
    if not isinstance(objects_raw, list) or not isinstance(archive_ids_raw, list):
        raise RepairError("SQL_FAILED")
    if len(objects_raw) > MAX_OBJECTS:
        raise RepairError("TOO_MANY")
    objects = [parse_object(item) for item in objects_raw]
    archive_ids = []
    for item in archive_ids_raw:
        text = _text(item, limit=64)
        if not UUID_ANY.fullmatch(text):
            raise RepairError("OBJECT_UNSAFE")
        archive_ids.append(text)
    object_count = _positive_int(payload.get("object_count"))
    archive_count = _positive_int(payload.get("archive_count"))
    if object_count != len(objects) or archive_count != len(archive_ids):
        raise RepairError("SQL_FAILED")
    ids = [obj["id"] for obj in objects]
    names = [obj["name"] for obj in objects]
    if len(set(ids)) != len(ids) or len(set(names)) != len(names):
        raise RepairError("OBJECT_UNSAFE")
    guard = _text(payload.get("guard_fingerprint"), limit=64).lower()
    public_write = _text(payload.get("public_write_fingerprint"), limit=64).lower()
    if not HEX64.fullmatch(guard) or not HEX64.fullmatch(public_write):
        raise RepairError("SQL_FAILED")
    return {
        "objects": objects,
        "archive_ids": set(archive_ids),
        "object_count": object_count,
        "guard_fingerprint": guard,
        "public_write_fingerprint": public_write,
    }


def prefix_of(name: str) -> str:
    return name.split("/", 1)[0]


def is_candidate(obj: dict, archive_ids: set[str]) -> bool:
    name = obj["name"]
    if obj["referenced"]:
        return False
    if name.startswith("jobs/") or prefix_of(name) == OTHER_PREFIX:
        return False
    if not CANDIDATE_NAME.fullmatch(name):
        return False
    prefix, bucket, _rest = name.split("/", 2)
    if bucket not in USER_BUCKETS:
        return False
    if prefix in archive_ids:
        return False
    if obj["created_age"] <= SAFE_AGE_SECONDS or obj["updated_age"] <= SAFE_AGE_SECONDS:
        return False
    return True


def classify(world: dict) -> dict:
    archive_ids = world["archive_ids"]
    orphans = []
    candidates = []
    linked = 0
    other_prefixes: set[str] = set()
    linked_prefixes: set[str] = set()
    orphan_prefixes: set[str] = set()
    for obj in world["objects"]:
        prefix = prefix_of(obj["name"])
        if not UUID_ANY.fullmatch(prefix):
            other_prefixes.add(prefix)
            continue
        if prefix in archive_ids:
            linked += 1
            linked_prefixes.add(prefix)
            continue
        orphans.append(obj)
        orphan_prefixes.add(prefix)
        if is_candidate(obj, archive_ids):
            candidates.append(obj)
    newest = None
    if candidates:
        newest = min(min(obj["created_age"], obj["updated_age"]) for obj in candidates)
    return {
        "candidates": candidates,
        "orphans": orphans,
        "candidate_prefix_count": len({prefix_of(obj["name"]) for obj in candidates}),
        "candidate_object_count": len(candidates),
        "orphan_prefix_count": len(orphan_prefixes),
        "orphan_object_count": len(orphans),
        "linked_object_count": linked,
        "other_prefix_count": len(other_prefixes),
        "other_prefixes": other_prefixes,
        "newest_age": newest,
        "set_hash": set_hash(candidates),
        "orphan_hash": set_hash(orphans),
        "object_count": world["object_count"],
        "names": {obj["name"] for obj in world["objects"]},
        "guard_fingerprint": world["guard_fingerprint"],
        "public_write_fingerprint": world["public_write_fingerprint"],
        "archive_ids": archive_ids,
    }


def reads_match(left: dict, right: dict) -> bool:
    if left["set_hash"] != right["set_hash"] or left["orphan_hash"] != right["orphan_hash"]:
        return False
    if left["archive_ids"] != right["archive_ids"]:
        return False
    if left["guard_fingerprint"] != right["guard_fingerprint"]:
        return False
    if left["public_write_fingerprint"] != right["public_write_fingerprint"]:
        return False
    keys = (
        "candidate_prefix_count",
        "candidate_object_count",
        "orphan_prefix_count",
        "orphan_object_count",
        "linked_object_count",
        "other_prefix_count",
        "object_count",
    )
    if any(left[key] != right[key] for key in keys):
        return False
    if left["other_prefixes"] != right["other_prefixes"] or left["names"] != right["names"]:
        return False
    if left["newest_age"] is None or right["newest_age"] is None:
        return left["newest_age"] is right["newest_age"]
    return abs(left["newest_age"] - right["newest_age"]) <= 30


def expected_shape(found: dict) -> str | None:
    if found["other_prefixes"] != {OTHER_PREFIX} or found["other_prefix_count"] != EXPECTED_OTHER_PREFIXES:
        return "OTHER_PREFIX"
    if found["linked_object_count"] != EXPECTED_LINKED_OBJECTS:
        return "COUNTS"
    if found["orphan_hash"] != found["set_hash"]:
        return "SET_MISMATCH"
    if found["orphan_object_count"] != found["candidate_object_count"]:
        return "SET_MISMATCH"
    if found["orphan_prefix_count"] != found["candidate_prefix_count"]:
        return "SET_MISMATCH"
    if found["candidate_object_count"] == 0:
        if found["candidate_prefix_count"] == 0 and found["orphan_object_count"] == 0:
            return "NOTHING_TO_APPLY"
        return "SET_MISMATCH"
    if found["candidate_prefix_count"] < 1 or found["candidate_object_count"] > MAX_OBJECTS:
        return "COUNTS"
    if found["newest_age"] is None or found["newest_age"] <= SAFE_AGE_SECONDS:
        return "AGE"
    return None


def discover_decision(left_world: dict, right_world: dict) -> dict:
    left = classify(left_world)
    right = classify(right_world)
    if not reads_match(left, right):
        return {"ok": False, "reason": "READS_DIFFER", "found": right, "attest": False}
    reason = expected_shape(right)
    if reason == "NOTHING_TO_APPLY":
        return {"ok": True, "reason": "NOTHING_TO_APPLY", "found": right, "attest": False}
    if reason:
        return {"ok": False, "reason": reason, "found": right, "attest": False}
    return {"ok": True, "reason": "DISCOVER_OK", "found": right, "attest": True}


def build_attestation(found: dict, *, git_sha: str, now: int) -> dict:
    if not HEX40.fullmatch(git_sha):
        raise RepairError("SHA")
    payload = {
        "v": 1,
        "set_hash": found["set_hash"],
        "guard_fingerprint": found["guard_fingerprint"],
        "candidate_prefix_count": found["candidate_prefix_count"],
        "candidate_object_count": found["candidate_object_count"],
        "orphan_prefix_count": found["orphan_prefix_count"],
        "orphan_object_count": found["orphan_object_count"],
        "linked_object_count": found["linked_object_count"],
        "other_prefix_count": found["other_prefix_count"],
        "newest_candidate_age_seconds": found["newest_age"],
        "safe_age_seconds": SAFE_AGE_SECONDS,
        "created_at": now,
        "max_age_seconds": ATTESTATION_MAX_AGE_SECONDS,
        "git_sha": git_sha,
    }
    if attestation_problem(payload, git_sha=git_sha, now=now, file_mtime=now):
        raise RepairError("ATTESTATION_FIELDS")
    return payload


def attestation_problem(payload: object, *, git_sha: str, now: int, file_mtime: int) -> str | None:
    if not isinstance(payload, dict) or set(payload) != ATTESTATION_KEYS:
        return "ATTESTATION_FIELDS"
    if payload.get("v") != 1:
        return "ATTESTATION_FIELDS"
    if payload.get("safe_age_seconds") != SAFE_AGE_SECONDS:
        return "ATTESTATION_FIELDS"
    if payload.get("max_age_seconds") != ATTESTATION_MAX_AGE_SECONDS:
        return "ATTESTATION_FIELDS"
    if payload.get("git_sha") != git_sha or not HEX40.fullmatch(git_sha):
        return "SHA"
    if not HEX64.fullmatch(str(payload.get("set_hash"))) or not HEX64.fullmatch(str(payload.get("guard_fingerprint"))):
        return "ATTESTATION_FIELDS"
    counts = {}
    for key in (
        "candidate_prefix_count",
        "candidate_object_count",
        "orphan_prefix_count",
        "orphan_object_count",
        "linked_object_count",
        "other_prefix_count",
    ):
        value = payload.get(key)
        if isinstance(value, bool) or not isinstance(value, int):
            return "COUNTS"
        counts[key] = value
    if counts["candidate_object_count"] < 1 or counts["candidate_object_count"] > MAX_OBJECTS:
        return "COUNTS"
    if counts["candidate_prefix_count"] < 1:
        return "COUNTS"
    if counts["orphan_object_count"] != counts["candidate_object_count"]:
        return "COUNTS"
    if counts["orphan_prefix_count"] != counts["candidate_prefix_count"]:
        return "COUNTS"
    if counts["linked_object_count"] != EXPECTED_LINKED_OBJECTS or counts["other_prefix_count"] != EXPECTED_OTHER_PREFIXES:
        return "COUNTS"
    created_at = payload.get("created_at")
    newest = payload.get("newest_candidate_age_seconds")
    if isinstance(created_at, bool) or not isinstance(created_at, int):
        return "ATTESTATION_FIELDS"
    if isinstance(newest, bool) or not isinstance(newest, int) or newest <= SAFE_AGE_SECONDS:
        return "AGE"
    age = now - created_at
    if age < 0 or age > ATTESTATION_MAX_AGE_SECONDS:
        return "ATTESTATION_EXPIRED"
    if abs(file_mtime - created_at) > ATTESTATION_CLOCK_SKEW_SECONDS:
        return "ATTESTATION_EXPIRED"
    raw = json.dumps(payload, sort_keys=True, separators=(",", ":"))
    if UUID_ANY.search(raw) or "/" in raw or "@" in raw:
        return "ATTESTATION_FIELDS"
    return None


def count_lines(found: dict, *, newest_override: int | None = None) -> list[str]:
    newest = found["newest_age"] if newest_override is None else newest_override
    if newest is None:
        newest = 0
    return [
        f"CANDIDATE_PREFIX_COUNT={found['candidate_prefix_count']}",
        f"CANDIDATE_OBJECT_COUNT={found['candidate_object_count']}",
        f"NEWEST_CANDIDATE_AGE_SECONDS={newest}",
        f"LINKED_OBJECT_COUNT={found['linked_object_count']}",
        f"OTHER_PREFIX_COUNT={found['other_prefix_count']}",
        f"ORPHAN_PREFIX_COUNT={found['orphan_prefix_count']}",
        f"ORPHAN_OBJECT_COUNT={found['orphan_object_count']}",
    ]


def discover_lines(decision: dict) -> list[str]:
    if decision["reason"] == "NOTHING_TO_APPLY":
        return ["ORPHAN_REPAIR_NOTHING_TO_APPLY", *count_lines(decision["found"], newest_override=0)]
    if decision["ok"]:
        return ["ORPHAN_REPAIR_DISCOVER_OK", *count_lines(decision["found"])]
    lines = ["ORPHAN_REPAIR_DISCOVER_REFUSED", f"REASON={decision['reason']}"]
    if decision["reason"] not in {"READS_DIFFER", "OBJECT_UNSAFE", "TOO_MANY", "SQL_FAILED"}:
        lines.extend(count_lines(decision["found"]))
    return lines


def postcheck_ok(found: dict, *, deleted: int, expected_deleted: int, db_writes: int) -> bool:
    return (
        expected_deleted >= 1
        and deleted == expected_deleted
        and db_writes == 0
        and found["orphan_prefix_count"] == 0
        and found["orphan_object_count"] == 0
        and found["candidate_prefix_count"] == 0
        and found["candidate_object_count"] == 0
        and found["linked_object_count"] == EXPECTED_LINKED_OBJECTS
        and found["other_prefix_count"] == EXPECTED_OTHER_PREFIXES
        and found["other_prefixes"] == {OTHER_PREFIX}
    )


@dataclass
class ApplyResult:
    ok: bool
    reason: str
    deleted: int
    db_writes: int | None
    found: dict | None
    partial: bool


def apply_deletes(
    *,
    ordered: list[dict],
    storage,
    read_twice,
    baseline_guard: str,
    baseline_public: str,
    baseline_total: int,
    baseline_names: set[str],
) -> ApplyResult:
    deleted = 0
    ordered_names = [obj["name"] for obj in ordered]
    for index, obj in enumerate(ordered):
        name = obj["name"]
        if not CANDIDATE_NAME.fullmatch(name):
            return ApplyResult(False, "OBJECT_UNSAFE", deleted, None, None, True)
        try:
            pre_left, pre_right = read_twice()
            pre_a = classify(pre_left)
            pre_b = classify(pre_right)
        except RepairError as error:
            return ApplyResult(False, error.reason, deleted, None, None, True)
        if (
            not reads_match(pre_a, pre_b)
            or name not in {item["name"] for item in pre_b["candidates"]}
            or pre_b["set_hash"] != set_hash(ordered[index:])
            or pre_b["linked_object_count"] != EXPECTED_LINKED_OBJECTS
            or pre_b["other_prefixes"] != {OTHER_PREFIX}
            or pre_b["guard_fingerprint"] != baseline_guard
            or pre_b["public_write_fingerprint"] != baseline_public
            or (baseline_names - pre_b["names"]) != set(ordered_names[:index])
        ):
            return ApplyResult(False, "SET_CHANGED", deleted, 0, pre_b, True)
        try:
            outcome = storage.delete_exact(name)
        except Exception:
            outcome = "fail"
        try:
            left_world, right_world = read_twice()
            left = classify(left_world)
            right = classify(right_world)
            if not reads_match(left, right):
                gone_left = len(baseline_names - left["names"])
                gone_right = len(baseline_names - right["names"])
                return ApplyResult(False, "READS_DIFFER", max(gone_left, gone_right, deleted), None, None, True)
            found = right
        except RepairError as error:
            reported = deleted + (1 if outcome == "one" else 0)
            return ApplyResult(False, error.reason, reported, None, None, True)
        gone = baseline_names - found["names"]
        expected_gone = set(ordered_names[: index + 1])
        if outcome != "one" or gone != expected_gone or found["object_count"] != baseline_total - len(gone):
            db_writes = 0 if (
                found["guard_fingerprint"] == baseline_guard
                and found["public_write_fingerprint"] == baseline_public
            ) else 1
            return ApplyResult(False, "STORAGE_FAILED", len(gone), db_writes, found, True)
        if found["guard_fingerprint"] != baseline_guard or found["public_write_fingerprint"] != baseline_public:
            return ApplyResult(False, "DB_WRITES", len(gone), 1, found, True)
        if found["linked_object_count"] != EXPECTED_LINKED_OBJECTS or found["other_prefixes"] != {OTHER_PREFIX}:
            return ApplyResult(False, "COUNTS_CHANGED", len(gone), 0, found, True)
        remaining = ordered[index + 1 :]
        if found["set_hash"] != set_hash(remaining) or found["candidate_object_count"] != len(remaining):
            return ApplyResult(False, "SET_CHANGED", len(gone), 0, found, True)
        deleted = len(gone)
    return ApplyResult(True, "APPLY_OK", deleted, 0, None, False)


def execute_apply(
    *,
    confirm: str,
    gate,
    attestation: dict | None,
    file_mtime: int | None,
    git_sha: str,
    now: int,
    read_twice,
    open_storage,
    consume,
    ledger,
) -> ApplyResult:
    if attestation is None or file_mtime is None:
        return ApplyResult(False, "ATTESTATION_MISSING", 0, 0, None, False)
    problem = attestation_problem(attestation, git_sha=git_sha, now=now, file_mtime=file_mtime)
    if problem:
        return ApplyResult(False, problem, 0, 0, None, False)
    try:
        required = confirm_phrase(attestation["candidate_object_count"])
    except RepairError:
        return ApplyResult(False, "CONFIRM_REJECTED", 0, 0, None, False)
    if confirm != required:
        return ApplyResult(False, "CONFIRM_REJECTED", 0, 0, None, False)
    ident = (attestation["set_hash"], attestation["created_at"])
    try:
        if ledger.contains(ident):
            return ApplyResult(False, "ATTESTATION_USED", 0, 0, None, False)
    except RepairError as error:
        return ApplyResult(False, error.reason, 0, 0, None, False)
    if not gate():
        return ApplyResult(False, "GATE", 0, 0, None, False)
    try:
        first_world, second_world = read_twice()
        decision = discover_decision(first_world, second_world)
    except RepairError as error:
        return ApplyResult(False, error.reason, 0, 0, None, False)
    if decision["reason"] == "NOTHING_TO_APPLY":
        return ApplyResult(True, "NOTHING_TO_APPLY", 0, 0, decision["found"], False)
    if not decision["ok"]:
        return ApplyResult(False, decision["reason"], 0, 0, decision["found"], False)
    found = decision["found"]
    if (
        found["set_hash"] != attestation["set_hash"]
        or found["guard_fingerprint"] != attestation["guard_fingerprint"]
        or found["candidate_object_count"] != attestation["candidate_object_count"]
        or found["candidate_prefix_count"] != attestation["candidate_prefix_count"]
        or found["orphan_object_count"] != attestation["orphan_object_count"]
        or found["linked_object_count"] != attestation["linked_object_count"]
        or found["other_prefix_count"] != attestation["other_prefix_count"]
    ):
        return ApplyResult(False, "SET_CHANGED", 0, 0, found, False)
    if found["linked_object_count"] != EXPECTED_LINKED_OBJECTS or found["other_prefix_count"] != EXPECTED_OTHER_PREFIXES:
        return ApplyResult(False, "COUNTS", 0, 0, found, False)
    if not gate():
        return ApplyResult(False, "GATE", 0, 0, found, False)
    try:
        if not ledger.add(ident):
            return ApplyResult(False, "ATTESTATION_USED", 0, 0, found, False)
    except RepairError as error:
        return ApplyResult(False, error.reason, 0, 0, found, False)
    if not consume():
        return ApplyResult(False, "ATTESTATION_MISSING", 0, 0, found, True)
    try:
        storage = open_storage()
    except RepairError as error:
        return ApplyResult(False, error.reason, 0, 0, found, True)
    ordered = sorted(found["candidates"], key=canonical)
    result = apply_deletes(
        ordered=ordered,
        storage=storage,
        read_twice=read_twice,
        baseline_guard=found["guard_fingerprint"],
        baseline_public=found["public_write_fingerprint"],
        baseline_total=found["object_count"],
        baseline_names=set(found["names"]),
    )
    if not result.ok:
        return result
    try:
        post_left, post_right = read_twice()
        if not reads_match(classify(post_left), classify(post_right)):
            return ApplyResult(False, "READS_DIFFER", result.deleted, None, None, True)
        post = classify(post_right)
    except RepairError as error:
        return ApplyResult(False, error.reason, result.deleted, None, None, True)
    db_writes = 0 if (
        post["guard_fingerprint"] == found["guard_fingerprint"]
        and post["public_write_fingerprint"] == found["public_write_fingerprint"]
    ) else 1
    if not postcheck_ok(post, deleted=result.deleted, expected_deleted=attestation["candidate_object_count"], db_writes=db_writes):
        return ApplyResult(False, "POSTCHECK", result.deleted, db_writes, post, True)
    return ApplyResult(True, "APPLY_OK", result.deleted, 0, post, False)


def apply_lines(result: ApplyResult) -> list[str]:
    if result.reason == "NOTHING_TO_APPLY" and result.found is not None:
        return ["ORPHAN_REPAIR_NOTHING_TO_APPLY", "DELETED_COUNT=0", *count_lines(result.found, newest_override=0)]
    if result.ok and result.found is not None:
        return [
            "ORPHAN_REPAIR_APPLY_OK",
            f"DELETED_COUNT={result.deleted}",
            "DB_WRITES=0",
            *count_lines(result.found, newest_override=0),
        ]
    if result.partial:
        lines = [
            "ORPHAN_REPAIR_PARTIAL",
            "ORPHAN_REPAIR_REDISCOVER",
            f"DELETED_COUNT={result.deleted}",
            f"REASON={result.reason}",
        ]
        if result.reason == "POSTCHECK":
            lines.insert(0, "ORPHAN_REPAIR_POSTCHECK_FAILED")
        if result.db_writes is not None:
            lines.append(f"DB_WRITES={result.db_writes}")
        if result.found is not None and result.reason not in {"READS_DIFFER", "OBJECT_UNSAFE", "SQL_FAILED"}:
            lines.extend(count_lines(result.found))
        return lines
    lines = [
        "ORPHAN_REPAIR_APPLY_REFUSED",
        "DELETED_COUNT=0",
        f"REASON={result.reason}",
    ]
    if result.found is not None and result.reason not in {"READS_DIFFER", "OBJECT_UNSAFE", "TOO_MANY", "SQL_FAILED"}:
        lines.extend(count_lines(result.found))
    return lines


def resolve_attestation_path(env: dict[str, str]) -> str:
    if env.get("GITHUB_ACTIONS") == "true":
        return FIXED_ATTESTATION_PATH
    return env.get("ORPHAN_REPAIR_ATTESTATION") or FIXED_ATTESTATION_PATH


def resolve_ledger_path(env: dict[str, str]) -> str:
    if env.get("GITHUB_ACTIONS") == "true":
        return FIXED_LEDGER_PATH
    return env.get("ORPHAN_REPAIR_LEDGER") or FIXED_LEDGER_PATH


class LocalRoot:
    def __init__(self, path: str, expected_uid: int, now=time.time):
        self.path = path
        self.expected_uid = expected_uid
        self.now = now

    def publish(self, data: bytes) -> bool:
        parent = os.path.dirname(self.path)
        os.makedirs(parent, mode=0o700, exist_ok=True)
        if os.path.islink(self.path):
            return False
        fd, tmp = tempfile.mkstemp(prefix=".user-deletion-orphan-repair.", dir=parent)
        try:
            os.write(fd, data)
            os.close(fd)
            fd = -1
            os.chmod(tmp, 0o400)
            os.replace(tmp, self.path)
            tmp = ""
            os.chmod(self.path, 0o400)
        finally:
            if fd >= 0:
                os.close(fd)
            if tmp and os.path.exists(tmp):
                os.unlink(tmp)
        info = os.lstat(self.path)
        return stat.S_ISREG(info.st_mode) and stat.S_IMODE(info.st_mode) == 0o400 and info.st_uid == self.expected_uid

    def read(self, max_age: int | None = ATTESTATION_MAX_AGE_SECONDS) -> tuple[str, bytes, int]:
        if os.path.islink(self.path):
            return "ATTESTATION_TYPE", b"", 0
        if not os.path.isfile(self.path):
            return "ATTESTATION_MISSING", b"", 0
        info = os.lstat(self.path)
        if not stat.S_ISREG(info.st_mode):
            return "ATTESTATION_TYPE", b"", 0
        if stat.S_IMODE(info.st_mode) != 0o400:
            return "ATTESTATION_MODE", b"", 0
        if info.st_uid != self.expected_uid:
            return "ATTESTATION_OWNER", b"", 0
        mtime = int(info.st_mtime)
        if max_age is not None:
            age = int(self.now()) - mtime
            if age < 0 or age > max_age:
                return "ATTESTATION_EXPIRED", b"", mtime
        with open(self.path, "rb") as handle:
            return "ok", handle.read(), mtime

    def remove(self) -> bool:
        if os.path.islink(self.path):
            return False
        if not os.path.isfile(self.path):
            return False
        os.unlink(self.path)
        return True


class CommandRoot:
    """Root-only attestation file. Commands run through sudo or a host chroot."""

    def __init__(self, run, path: str, expected_uid: int = 0, now=time.time):
        self.run = run
        self.path = path
        self.expected_uid = expected_uid
        self.now = now

    def _run(self, argv: list[str], input_bytes: bytes | None = None):
        return self.run(argv, input_bytes)

    def _linked(self, path: str) -> bool:
        return self._run(["test", "-L", path]).returncode == 0

    def _file(self, path: str) -> bool:
        return self._run(["test", "-f", path]).returncode == 0

    def _dir(self, path: str) -> bool:
        return self._run(["test", "-d", path]).returncode == 0

    def publish(self, data: bytes) -> bool:
        parent = os.path.dirname(self.path)
        if self._linked(parent):
            return False
        if not self._dir(parent):
            created = self._run(["install", "-d", "-m", "700", "-o", "root", "-g", "root", parent])
            if created.returncode != 0 or self._linked(parent):
                return False
        if self._linked(self.path):
            return False
        fd, stage = tempfile.mkstemp(prefix="orphan-attestation-")
        try:
            os.write(fd, data)
            os.close(fd)
            fd = -1
            os.chmod(stage, 0o600)
            if self._linked(self.path):
                return False
            installed = self._run(["install", "-m", "400", "-o", "root", "-g", "root", stage, self.path])
            if installed.returncode != 0:
                return False
        finally:
            if fd >= 0:
                os.close(fd)
            if os.path.exists(stage):
                os.unlink(stage)
        kind, _body, _mtime = self.read()
        if kind != "ok":
            if not self._linked(self.path):
                self._run(["rm", "-f", self.path])
            return False
        return True

    def read(self, max_age: int | None = ATTESTATION_MAX_AGE_SECONDS) -> tuple[str, bytes, int]:
        if self._linked(self.path):
            return "ATTESTATION_TYPE", b"", 0
        if not self._file(self.path):
            return "ATTESTATION_MISSING", b"", 0
        stat_proc = self._run(["stat", "-c", "%a %u %Y", self.path])
        if stat_proc.returncode != 0:
            return "ATTESTATION_MISSING", b"", 0
        parts = stat_proc.stdout.decode().strip().split()
        if len(parts) != 3:
            return "ATTESTATION_MISSING", b"", 0
        if parts[0] != "400":
            return "ATTESTATION_MODE", b"", 0
        if parts[1] != str(self.expected_uid):
            return "ATTESTATION_OWNER", b"", 0
        mtime = int(parts[2])
        if max_age is not None:
            age = int(self.now()) - mtime
            if age < 0 or age > max_age:
                return "ATTESTATION_EXPIRED", b"", mtime
        body = self._run(["cat", self.path])
        if body.returncode != 0:
            return "ATTESTATION_MISSING", b"", mtime
        return "ok", body.stdout, mtime

    def remove(self) -> bool:
        if self._linked(self.path):
            return False
        if not self._file(self.path):
            return False
        removed = self._run(["rm", "-f", self.path])
        return removed.returncode == 0 and not self._file(self.path) and not self._linked(self.path)


LEDGER_LINE = re.compile(r"^[0-9a-f]{64} [1-9][0-9]{0,18}$")


class MemoryLedger:
    def __init__(self):
        self.used: set[tuple[str, int]] = set()

    def contains(self, ident: tuple[str, int]) -> bool:
        return ident in self.used

    def add(self, ident: tuple[str, int]) -> bool:
        if ident in self.used:
            return False
        self.used.add(ident)
        return True


class FileLedger:
    """Durable set of attestation identities. Missing file means nothing was used."""

    def __init__(self, root):
        self.root = root

    def _entries(self) -> set[tuple[str, int]]:
        kind, body, _mtime = self.root.read(max_age=None)
        if kind == "ATTESTATION_MISSING":
            return set()
        if kind != "ok":
            raise RepairError("LEDGER_UNREADABLE")
        text = body.decode()
        if text.endswith("\n"):
            text = text[:-1]
        if not text:
            return set()
        entries: set[tuple[str, int]] = set()
        for line in text.split("\n"):
            if not LEDGER_LINE.fullmatch(line):
                raise RepairError("LEDGER_UNREADABLE")
            digest, created = line.split(" ")
            entries.add((digest, int(created)))
        return entries

    def contains(self, ident: tuple[str, int]) -> bool:
        return ident in self._entries()

    def add(self, ident: tuple[str, int]) -> bool:
        digest, created = ident
        if not HEX64.fullmatch(digest) or isinstance(created, bool) or not isinstance(created, int) or created < 1:
            raise RepairError("LEDGER_UNREADABLE")
        entries = self._entries()
        if ident in entries:
            return False
        entries.add(ident)
        lines = [f"{item_hash} {item_created}" for item_hash, item_created in sorted(entries)]
        if not self.root.publish(("\n".join(lines) + "\n").encode()):
            raise RepairError("LEDGER_UNREADABLE")
        return True


def subprocess_as_root(argv: list[str], input_bytes: bytes | None = None):
    if os.environ.get("GITHUB_ACTIONS") == "true" or os.environ.get("ORPHAN_REPAIR_HOST_ROOT") != "local":
        probe = subprocess.run(["sudo", "-n", "true"], capture_output=True)
        if probe.returncode == 0:
            command = ["sudo", "-n", *argv]
        else:
            command = [
                "docker", "run", "--rm", "--privileged", "--pid=host", "-i",
                "-v", "/:/host", "alpine:3.20", "chroot", "/host", *argv,
            ]
    else:
        command = argv
    return subprocess.run(command, input=input_bytes, capture_output=True)


def load_sql_world(run_psql) -> dict:
    sql_path = os.path.join(os.path.dirname(__file__), "user-deletion-orphan-repair.sql")
    with open(sql_path, "rb") as handle:
        sql = handle.read()
    proc = run_psql(sql)
    if proc.returncode != 0:
        raise RepairError("SQL_FAILED")
    raw = proc.stdout
    if not isinstance(raw, (bytes, bytearray)) or len(raw) > MAX_STDOUT_BYTES:
        raise RepairError("SQL_FAILED")
    text = raw.decode().strip()
    if not text.startswith("{") or not text.endswith("}"):
        raise RepairError("SQL_FAILED")
    try:
        payload = json.loads(text, object_pairs_hook=_unique_object)
    except (json.JSONDecodeError, ValueError, UnicodeError):
        raise RepairError("SQL_FAILED")
    return parse_world(payload)


def _unique_object(pairs: list[tuple[str, object]]) -> dict:
    keys = [key for key, _value in pairs]
    if len(keys) != len(set(keys)):
        raise ValueError("duplicate")
    return dict(pairs)


def read_service_role(run) -> str:
    listed = run(["docker", "ps", "--format", "{{.Names}}"], None)
    if listed.returncode != 0:
        raise RepairError("CONFIG_UNREADABLE")
    names = [line.strip() for line in listed.stdout.decode().splitlines()]
    container = next((name for name in names if "edge-functions" in name or name in {"functions", "supabase-functions"}), "")
    if not container or not re.fullmatch(r"[A-Za-z0-9_.-]+", container):
        raise RepairError("CONFIG_UNREADABLE")
    proc = run(["docker", "exec", container, "printenv", "SUPABASE_SERVICE_ROLE_KEY"], None)
    if proc.returncode != 0:
        raise RepairError("CONFIG_UNREADABLE")
    value = proc.stdout.decode("utf-8")
    if value.endswith("\n"):
        value = value[:-1]
    if not value or any(char in value for char in "\n\r\x00"):
        raise RepairError("CONFIG_UNREADABLE")
    return value


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class StorageClient:
    def __init__(self, key: str, opener=None):
        self._key = key
        self._opener = opener or urllib.request.build_opener(NoRedirect)

    def delete_exact(self, name: str) -> str:
        if not CANDIDATE_NAME.fullmatch(name):
            return "fail"
        body = json.dumps({"prefixes": [name]}).encode()
        request = urllib.request.Request(
            f"{PUBLIC_API}/storage/v1/object/{BUCKET}",
            data=body,
            method="DELETE",
            headers={
                "Authorization": f"Bearer {self._key}",
                "apikey": self._key,
                "Content-Type": "application/json",
            },
        )
        try:
            with self._opener.open(request, timeout=30) as response:
                status = getattr(response, "status", 200)
                raw = response.read(65536)
                extra = response.read(1)
        except urllib.error.HTTPError as error:
            error.read()
            return "fail"
        except Exception:
            return "fail"
        if extra or status != 200:
            return "fail"
        try:
            parsed = json.loads(raw.decode())
        except (json.JSONDecodeError, UnicodeError):
            return "fail"
        if not isinstance(parsed, list) or len(parsed) != 1:
            return "fail"
        item = parsed[0]
        got = item.get("name") if isinstance(item, dict) else item
        if got != name:
            return "fail"
        return "one"


def gate_is_paused() -> bool:
    script = os.path.join(os.path.dirname(__file__), "..", "..", "scripts", "vps-telegram-outbound-gate.py")
    proc = subprocess.run(["python3", script], capture_output=True)
    if proc.returncode != 0:
        return False
    text = proc.stdout.decode()
    if text.endswith("\n"):
        text = text[:-1]
    return text == "TELEGRAM_OUTBOUND_PAUSED_OK"


def production_psql(sql: bytes):
    return subprocess.run(
        [
            "docker", "exec", "-i",
            "-e", "PGOPTIONS=-c statement_timeout=30s -c client_min_messages=warning",
            "supabase-db",
            "psql", "-U", "supabase_admin", "-d", "postgres",
            "-q", "-t", "-A", "-X", "-v", "ON_ERROR_STOP=1",
            "-f", "-",
        ],
        input=sql,
        capture_output=True,
    )


def git_sha(env: dict[str, str]) -> str:
    sha = env.get("GITHUB_SHA") or ""
    if not HEX40.fullmatch(sha):
        raise RepairError("SHA")
    return sha


def run(env: dict[str, str] | None = None) -> int:
    env = os.environ if env is None else env
    phase = env.get("ORPHAN_REPAIR_PHASE") or ""
    if phase not in {PHASE_DISCOVER, PHASE_APPLY}:
        emit(["ORPHAN_REPAIR_PHASE_REJECTED"])
        return 1
    if env.get("GITHUB_REF") != "refs/heads/main":
        emit(["ORPHAN_REPAIR_REF_REJECTED"])
        return 1
    if phase == PHASE_APPLY and confirm_count(env.get("ORPHAN_REPAIR_CONFIRM") or "") is None:
        emit(["ORPHAN_REPAIR_APPLY_REFUSED", "DELETED_COUNT=0", "REASON=CONFIRM_REJECTED"])
        return 1
    if not gate_is_paused():
        emit(["ORPHAN_REPAIR_GATE_FAILED"])
        return 1
    emit(["TELEGRAM_OUTBOUND_PAUSED_OK"])

    def read_twice():
        return load_sql_world(production_psql), load_sql_world(production_psql)

    sha = git_sha(env)
    now = int(time.time())
    root = CommandRoot(subprocess_as_root, resolve_attestation_path(env), expected_uid=0)
    ledger = FileLedger(CommandRoot(subprocess_as_root, resolve_ledger_path(env), expected_uid=0))
    if phase == PHASE_DISCOVER:
        try:
            decision = discover_decision(*read_twice())
        except RepairError as error:
            emit(["ORPHAN_REPAIR_DISCOVER_REFUSED", f"REASON={error.reason}"])
            return 1
        if not decision.get("attest"):
            if not decision["ok"]:
                emit(discover_lines(decision))
                return 1
            kind, _body, _mtime = root.read(max_age=None)
            if kind == "ATTESTATION_TYPE" or (kind != "ATTESTATION_MISSING" and not root.remove()):
                emit(["ORPHAN_REPAIR_DISCOVER_REFUSED", "REASON=ATTESTATION_MODE"])
                return 1
            emit(discover_lines(decision))
            return 0
        payload = build_attestation(decision["found"], git_sha=sha, now=now)
        encoded = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode() + b"\n"
        if not root.publish(encoded):
            emit(["ORPHAN_REPAIR_DISCOVER_REFUSED", "REASON=ATTESTATION_MODE"])
            return 1
        emit(discover_lines(decision))
        return 0

    kind, body, mtime = root.read()
    attestation = None
    if kind == "ok":
        try:
            attestation = json.loads(body.decode(), object_pairs_hook=_unique_object)
        except (json.JSONDecodeError, ValueError, UnicodeError):
            attestation = None
            kind = "ATTESTATION_FIELDS"
    if kind != "ok":
        emit(["ORPHAN_REPAIR_APPLY_REFUSED", "DELETED_COUNT=0", f"REASON={kind}"])
        return 1
    key_box = {"value": ""}

    def open_storage():
        key_box["value"] = read_service_role(_plain_run)
        return StorageClient(key_box["value"])

    try:
        result = execute_apply(
            confirm=env.get("ORPHAN_REPAIR_CONFIRM") or "",
            gate=gate_is_paused,
            attestation=attestation,
            file_mtime=mtime,
            git_sha=sha,
            now=now,
            read_twice=read_twice,
            open_storage=open_storage,
            consume=root.remove,
            ledger=ledger,
        )
    except RepairError as error:
        emit(["ORPHAN_REPAIR_APPLY_REFUSED", "DELETED_COUNT=0", f"REASON={error.reason}"])
        return 1
    finally:
        key_box["value"] = ""
    emit(apply_lines(result))
    return 0 if result.ok else 1


def _plain_run(argv: list[str], input_bytes: bytes | None = None):
    return subprocess.run(argv, input=input_bytes, capture_output=True)


def main() -> int:
    try:
        return run()
    except RepairError as error:
        try:
            emit(["ORPHAN_REPAIR_FAILED", f"REASON={error.reason}"])
        except RepairError:
            print("ORPHAN_REPAIR_FAILED", flush=True)
        return 1
    except Exception:
        print("ORPHAN_REPAIR_FAILED", flush=True)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
