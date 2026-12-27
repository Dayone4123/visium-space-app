#!/usr/bin/env python3
"""Static checks and output allow-list for the deletion-attempt audit."""

from __future__ import annotations

import re
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WORKFLOW = ROOT / ".github/workflows/deletion-attempt-audit.yml"
SQL_PATH = ROOT / ".github/scripts/deletion-attempt-audit.sql"
SHELL_PATH = ROOT / ".github/scripts/deletion-attempt-audit.sh"
DISCOVER_SQL = ROOT / "scripts/deletion-archive-orphan-discover.sql"

WIN_START = datetime(2026, 9, 28, 5, 0, tzinfo=timezone.utc)
WIN_END = datetime(2026, 9, 28, 6, 30, tzinfo=timezone.utc)

FORBIDDEN = (
    "api.telegram.org",
    "setWebhook",
    "getWebhookInfo",
    "sendMessage",
    "smtp",
    "curl ",
    "wget ",
    "${{",
    "eval ",
    "github.event",
    "secrets.",
    "id-token:",
    "actions: write",
    "upload-artifact",
    "delete_user_securely",
    "claim_telegram_dispatch",
    "mark_telegram_dispatch",
)
KEY_PREFIXES = (
    "request_",
    "project_",
    "client_",
    "telegram_",
    "orphan_",
    "linked_",
    "other_",
    "jobs_",
    "baseline_",
    "requests_",
)
WRITE_SQL = re.compile(
    r"(?<![\w-])(INSERT|UPDATE|DELETE|TRUNCATE|DROP|ALTER|CREATE|GRANT|COPY|EXECUTE|CALL)(?![\w-])",
    re.I,
)
INT_RE = re.compile(r"-?[0-9]{1,7}")
HOUR_RE = re.compile(r"(?:[0-9]|1[0-9]|2[0-3])")
UUID_RE = re.compile(
    r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
)
JOB_ERRORS = frozenset({
    "none",
    "unrecognized",
    "path_rejected",
    "bounds_exceeded",
    "storage_unavailable",
    "archive_copy_failed",
    "project_missing",
    "retry_exhausted",
    "archive_source_missing",
    "archive_conflict",
    "bucket_rejected",
    "job_manual_review",
})
JOB_STATUSES = frozenset({
    "none",
    "unrecognized",
    "archive_preparing",
    "archive_failed_retryable",
    "ready_for_database_delete",
    "storage_cleanup_pending",
    "storage_cleanup_failed_retryable",
    "failed_manual_review",
    "completed",
})
ARCHIVE_STATUSES = frozenset({"none", "unrecognized", "archived", "completed", "failed"})
KINDS = frozenset({
    "none",
    "unrecognized",
    "designer_project",
    "designer_client",
    "admin_project",
    "self",
})
ENTITIES = frozenset({"none", "unrecognized", "project", "client", "designer"})
REQUEST_STATUSES = frozenset({"none", "unrecognized", "pending", "approved", "rejected"})
OUTCOMES = frozenset({"none", "unrecognized", "present", "absent", "split", "not_reached"})
PHASES = frozenset({
    "none",
    "unrecognized",
    "source_read",
    "copying",
    "archive_verify",
    "before_database_delete",
    "archive_write",
    "source_cleanup",
    "request_complete",
    "before_archive_write",
    "archive_written_before_delete_user",
    "archived_user_absent",
    "delete_user_completed",
    "delete_user_user_present",
})
FIELD_ENUMS = {
    "project_job_error": JOB_ERRORS,
    "project_job_status": JOB_STATUSES,
    "project_archive_status": ARCHIVE_STATUSES,
    "project_archive_kind": KINDS,
    "project_archive_entity": ENTITIES,
    "project_request_status": REQUEST_STATUSES,
    "project_delete_user_outcome": OUTCOMES,
    "project_phase": PHASES,
    "client_request_status": REQUEST_STATUSES,
    "client_archive_status": ARCHIVE_STATUSES,
    "client_archive_kind": KINDS,
    "client_archive_entity": ENTITIES,
    "client_delete_user_outcome": OUTCOMES,
    "client_phase": PHASES,
}
INT_ONLY = frozenset({
    "project_candidate_count",
    "client_candidate_count",
    "request_designer_project_pending",
    "request_designer_project_approved",
    "request_designer_project_rejected",
    "request_designer_client_pending",
    "request_designer_client_approved",
    "request_designer_client_rejected",
    "request_other_pending",
    "telegram_before_pending",
    "telegram_before_sent",
    "telegram_before_failed",
    "telegram_window_created",
    "telegram_window_updated",
    "telegram_window_pending",
    "telegram_window_sent",
    "telegram_window_failed",
    "orphan_prefix_count",
    "orphan_object_count",
    "linked_object_count",
    "other_prefix_count",
    "jobs_object_count",
    "orphan_object_created_in_window",
    "linked_object_created_in_window",
    "jobs_object_created_in_window",
    "other_non_jobs_created_in_window",
    "project_day_candidates",
    "client_day_candidates",
})
BIT = frozenset({
    "client_audit_matches_pending",
    "orphan_matches_baseline",
})
BIT_OR_NONE = frozenset({
    "requests_share_target_user",
    "project_database_deleted",
    "project_request_user_profile",
    "project_request_user_auth",
    "project_owner_profile",
    "project_owner_auth",
    "client_profile",
    "client_auth",
    "client_requester_profile",
    "client_requester_auth",
})
EXACT = {
    "baseline_orphan_objects": frozenset({"0"}),
    "baseline_linked_objects": frozenset({"23"}),
    "baseline_other_prefixes": frozenset({"1"}),
}
HOUR = frozenset({
    "project_day_hour",
    "client_day_hour",
})
KEYS = frozenset(FIELD_ENUMS) | INT_ONLY | BIT | BIT_OR_NONE | HOUR | frozenset(EXACT) | frozenset({
    "requests_share_target_user",
    "project_created_minute",
    "project_updated_minute",
    "project_database_deleted",
    "project_expected",
    "project_copied",
    "project_cleaned",
    "project_source_missing",
    "project_item_pending",
    "project_item_copied",
    "project_item_copy_failed",
    "project_item_cleaned",
    "project_item_cleanup_failed",
    "project_item_error_archive_source_missing",
    "project_item_error_archive_conflict",
    "project_item_error_archive_copy_failed",
    "project_item_error_bucket_rejected",
    "project_item_error_path_rejected",
    "project_item_error_storage_unavailable",
    "project_item_error_other",
    "project_item_error_none",
    "project_archive_rows",
    "project_archive_copies",
    "project_files",
    "project_messages",
    "project_source_objects_present",
    "project_source_objects_absent",
    "project_request_user_profile",
    "project_request_user_auth",
    "project_owner_profile",
    "project_owner_auth",
    "client_click_minute",
    "client_archive_rows",
    "client_archive_minute",
    "client_expected",
    "client_copied",
    "client_source_missing",
    "client_archive_copies",
    "client_profile",
    "client_auth",
    "client_requester_profile",
    "client_requester_auth",
    "client_file_rows",
    "client_message_rows",
    "client_prefix_objects",
    "client_referenced_objects",
})
NONE_OR_INT = KEYS - frozenset(FIELD_ENUMS) - INT_ONLY - BIT - BIT_OR_NONE - HOUR - frozenset(EXACT)
OUTPUT_REJECTED = "ATTEMPT_AUDIT_OUTPUT_REJECTED"
NO_PROJECT = "ATTEMPT_AUDIT_NO_PROJECT_CANDIDATE"
NO_CLIENT = "ATTEMPT_AUDIT_NO_CLIENT_CANDIDATE"
NO_BOTH = "ATTEMPT_AUDIT_NO_BOTH_CANDIDATES"
AMBIGUOUS_PROJECT = "ATTEMPT_AUDIT_AMBIGUOUS_PROJECT"
AMBIGUOUS_CLIENT = "ATTEMPT_AUDIT_AMBIGUOUS_CLIENT"
AMBIGUOUS_BOTH = "ATTEMPT_AUDIT_AMBIGUOUS_BOTH"
AMBIGUOUS_PROJECT_NO_CLIENT = "ATTEMPT_AUDIT_AMBIGUOUS_PROJECT_NO_CLIENT"
NO_PROJECT_AMBIGUOUS_CLIENT = "ATTEMPT_AUDIT_NO_PROJECT_AMBIGUOUS_CLIENT"
AMBIGUOUS_PROJECT_ARCHIVE = "ATTEMPT_AUDIT_AMBIGUOUS_PROJECT_ARCHIVE"
AMBIGUOUS_CLIENT_ARCHIVE = "ATTEMPT_AUDIT_AMBIGUOUS_CLIENT_ARCHIVE"
AMBIGUOUS_BOTH_ARCHIVES = "ATTEMPT_AUDIT_AMBIGUOUS_BOTH_ARCHIVES"
ABSENCE_CODES = frozenset({NO_PROJECT, NO_CLIENT, NO_BOTH})
CANDIDATE_AMBIGUOUS_CODES = frozenset({
    AMBIGUOUS_PROJECT,
    AMBIGUOUS_CLIENT,
    AMBIGUOUS_BOTH,
    AMBIGUOUS_PROJECT_NO_CLIENT,
    NO_PROJECT_AMBIGUOUS_CLIENT,
})
ARCHIVE_AMBIGUOUS_CODES = frozenset({
    AMBIGUOUS_PROJECT_ARCHIVE,
    AMBIGUOUS_CLIENT_ARCHIVE,
    AMBIGUOUS_BOTH_ARCHIVES,
})
DIAGNOSTIC_CODES = ABSENCE_CODES | CANDIDATE_AMBIGUOUS_CODES
FIXED_CODES = DIAGNOSTIC_CODES | ARCHIVE_AMBIGUOUS_CODES | frozenset({OUTPUT_REJECTED})
SQL_FAILED = "ATTEMPT_AUDIT_FAILED"
DISCOVER_SNIPPETS = (
    "split_part(objects.name, '/', 1)",
    "prefixes.prefix ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'",
    "archives.id::text = prefixes.prefix",
    "classified.is_uuid AND NOT classified.linked",
    "WHERE classified.linked",
    "WHERE NOT classified.is_uuid",
)


def fail(message: str) -> None:
    raise SystemExit(f"deletion-attempt-audit-selftest: {message}")


def fact_keys(sql: str) -> list[str]:
    return re.findall(r"SELECT '([a-z][a-z0-9_]*)'", sql)


def sql_without_literals(sql: str) -> str:
    return re.sub(r"'(?:[^']|'')*'", "''", sql)


def in_window(moment: datetime) -> bool:
    return WIN_START <= moment < WIN_END


def timestamptz_in_window(moment: datetime) -> bool:
    if moment.tzinfo is None:
        raise ValueError("timestamptz requires an absolute instant")
    return in_window(moment.astimezone(timezone.utc))


def timestamp_utc_in_window(wall: datetime) -> bool:
    if wall.tzinfo is not None:
        raise ValueError("timestamp without time zone is a UTC wall clock")
    return in_window(wall.replace(tzinfo=timezone.utc))


def implicit_session_in_window(wall: datetime, session_offset_hours: int) -> bool:
    if wall.tzinfo is not None:
        raise ValueError("implicit conversion starts from a naive wall clock")
    session = timezone(timedelta(hours=session_offset_hours))
    return in_window(wall.replace(tzinfo=session).astimezone(timezone.utc))


def utc_hour(moment: datetime) -> int:
    return moment.astimezone(timezone.utc).hour


def allow_error(raw: str | None) -> str:
    if raw is None:
        return "none"
    if raw in JOB_ERRORS and raw not in {"none", "unrecognized"}:
        return raw
    return "unrecognized"


def value_ok(key: str, value: str) -> bool:
    if key in FIELD_ENUMS:
        return value in FIELD_ENUMS[key]
    if key in EXACT:
        return value in EXACT[key]
    if key in BIT:
        return value in {"0", "1"}
    if key in BIT_OR_NONE:
        return value in {"0", "1", "none"}
    if key in HOUR:
        return value == "none" or HOUR_RE.fullmatch(value) is not None
    if key in INT_ONLY:
        return INT_RE.fullmatch(value) is not None
    if key in NONE_OR_INT:
        return value == "none" or INT_RE.fullmatch(value) is not None
    return False


def classify_gate(text: str, returncode: int) -> str:
    if returncode != 0 or text != "TELEGRAM_OUTBOUND_PAUSED_OK":
        return "TELEGRAM_OUTBOUND_GATE_FAILED"
    return "TELEGRAM_OUTBOUND_PAUSED_OK"


def gate_status_code(payload: str) -> tuple[int, str]:
    code_text, _, raw = payload.partition("\n")
    if raw.endswith("\n"):
        raw = raw[:-1]
    try:
        code = int(code_text)
    except ValueError:
        return 1, ""
    if classify_gate(raw, code) != "TELEGRAM_OUTBOUND_PAUSED_OK":
        return 1, ""
    return 0, ""


def parse_report(text: str) -> dict[str, str] | None:
    if text.endswith("\n"):
        text = text[:-1]
    if text == "" or UUID_RE.search(text):
        return None
    for token in ("/", "@", "\\", "eyJ", " ", "\t"):
        if token in text:
            return None
    lines = text.split("\n")
    if len(lines) != len(KEYS) or len(set(lines)) != len(lines):
        return None
    found: dict[str, str] = {}
    for line in lines:
        if line.count("=") != 1:
            return None
        key, value = line.split("=", 1)
        if key not in KEYS or not value_ok(key, value):
            return None
        found[key] = value
    if set(found) != KEYS:
        return None
    return found


def count_value(raw: str) -> int | None:
    if INT_RE.fullmatch(raw) is None:
        return None
    value = int(raw)
    if value < 0:
        return None
    return value


def hour_matches_count(count: int, hour: str) -> bool:
    if count == 1:
        return HOUR_RE.fullmatch(hour) is not None
    return hour == "none"


def candidate_code(project: int, client: int) -> str:
    if project == 1 and client == 1:
        return "ok"
    if project == 0 and client == 0:
        return NO_BOTH
    if project == 0 and client == 1:
        return NO_PROJECT
    if project == 1 and client == 0:
        return NO_CLIENT
    if project > 1 and client > 1:
        return AMBIGUOUS_BOTH
    if project > 1 and client == 1:
        return AMBIGUOUS_PROJECT
    if project == 1 and client > 1:
        return AMBIGUOUS_CLIENT
    if project > 1 and client == 0:
        return AMBIGUOUS_PROJECT_NO_CLIENT
    if project == 0 and client > 1:
        return NO_PROJECT_AMBIGUOUS_CLIENT
    return OUTPUT_REJECTED


def diagnostic_body(code: str, values: dict[str, str]) -> str | None:
    project_day = count_value(values.get("project_day_candidates", ""))
    client_day = count_value(values.get("client_day_candidates", ""))
    project_window = count_value(values.get("project_candidate_count", ""))
    client_window = count_value(values.get("client_candidate_count", ""))
    project_pending = count_value(values.get("request_designer_project_pending", ""))
    client_pending = count_value(values.get("request_designer_client_pending", ""))
    project_hour = values.get("project_day_hour", "")
    client_hour = values.get("client_day_hour", "")
    if None in {project_day, client_day, project_window, client_window, project_pending, client_pending}:
        return None
    if project_day < project_window or client_day < client_window:
        return None
    if not hour_matches_count(project_day, project_hour) or not hour_matches_count(client_day, client_hour):
        return None
    lines = [
        code,
        f"project_window_candidates={project_window}",
        f"client_window_candidates={client_window}",
        f"project_day_candidates={project_day}",
        f"client_day_candidates={client_day}",
        f"project_pending_requests={project_pending}",
        f"client_pending_requests={client_pending}",
        f"project_day_hour={project_hour}",
        f"client_day_hour={client_hour}",
    ]
    body = "\n".join(lines) + "\n"
    if UUID_RE.search(body) or any(token in body for token in ("/", "@", "\\", "eyJ", " ", "\t")):
        return None
    return body


def decide(values: dict[str, str]) -> str:
    project = count_value(values.get("project_candidate_count", ""))
    client = count_value(values.get("client_candidate_count", ""))
    project_day = count_value(values.get("project_day_candidates", ""))
    client_day = count_value(values.get("client_day_candidates", ""))
    if None in {project, client, project_day, client_day}:
        return OUTPUT_REJECTED
    if project_day < project or client_day < client:
        return OUTPUT_REJECTED
    if not hour_matches_count(project_day, values.get("project_day_hour", "")):
        return OUTPUT_REJECTED
    if not hour_matches_count(client_day, values.get("client_day_hour", "")):
        return OUTPUT_REJECTED
    code = candidate_code(project, client)
    if code != "ok":
        return code
    if project_day == 1 and values.get("project_day_hour") not in {"5", "6"}:
        return OUTPUT_REJECTED
    if client_day == 1 and values.get("client_day_hour") not in {"5", "6"}:
        return OUTPUT_REJECTED
    project_archives = values.get("project_archive_rows")
    client_archives = values.get("client_archive_rows")
    if project_archives not in {"0", "1"} and client_archives not in {"0", "1"}:
        return AMBIGUOUS_BOTH_ARCHIVES
    if project_archives not in {"0", "1"}:
        return AMBIGUOUS_PROJECT_ARCHIVE
    if client_archives not in {"0", "1"}:
        return AMBIGUOUS_CLIENT_ARCHIVE
    if values.get("client_audit_matches_pending") not in {"0", "1"}:
        return OUTPUT_REJECTED
    if values.get("requests_share_target_user") not in {"0", "1"}:
        return OUTPUT_REJECTED
    return "ok"


def evaluate_report(text: str) -> tuple[str, str | None]:
    values = parse_report(text)
    if values is None:
        return OUTPUT_REJECTED, None
    decision = decide(values)
    if decision == "ok":
        body = text if text.endswith("\n") else text + "\n"
        return "ok", body
    if decision in DIAGNOSTIC_CODES:
        return decision, diagnostic_body(decision, values)
    if decision in ARCHIVE_AMBIGUOUS_CODES:
        return decision, None
    return OUTPUT_REJECTED, None


def sample_report(**overrides: str) -> str:
    values = {key: "0" for key in KEYS}
    for key in FIELD_ENUMS:
        values[key] = "none"
    for key in NONE_OR_INT:
        values[key] = "0"
    values.update({
        "project_candidate_count": "1",
        "client_candidate_count": "1",
        "client_audit_matches_pending": "1",
        "requests_share_target_user": "0",
        "project_archive_rows": "0",
        "client_archive_rows": "0",
        "project_job_status": "failed_manual_review",
        "project_job_error": "path_rejected",
        "project_phase": "source_read",
        "client_phase": "before_archive_write",
        "project_created_minute": "10",
        "client_click_minute": "11",
        "baseline_orphan_objects": "0",
        "baseline_linked_objects": "23",
        "baseline_other_prefixes": "1",
        "project_day_candidates": "1",
        "client_day_candidates": "1",
        "project_day_hour": "5",
        "client_day_hour": "5",
    })
    values.update(overrides)
    return "".join(f"{key}={values[key]}\n" for key in sorted(values))


def check_reports() -> None:
    ok, body = evaluate_report(sample_report())
    if ok != "ok" or body is None or "path_rejected" not in body:
        fail("valid report was rejected")
    if evaluate_report(sample_report(project_candidate_count="0"))[0] != NO_PROJECT:
        fail("zero project candidates were not fail-closed")
    if evaluate_report(sample_report(client_candidate_count="0"))[0] != NO_CLIENT:
        fail("zero client candidates were not fail-closed")
    both_missing = sample_report(
        project_candidate_count="0",
        client_candidate_count="0",
        project_day_candidates="0",
        client_day_candidates="0",
        project_day_hour="none",
        client_day_hour="none",
    )
    if evaluate_report(both_missing)[0] != NO_BOTH:
        fail("two missing candidates were not distinguished")
    several_project = sample_report(
        project_candidate_count="2",
        project_day_candidates="2",
        project_day_hour="none",
    )
    if evaluate_report(several_project)[0] != AMBIGUOUS_PROJECT:
        fail("several project candidates were not fail-closed")
    several_client = sample_report(
        client_candidate_count="3",
        client_day_candidates="3",
        client_day_hour="none",
    )
    if evaluate_report(several_client)[0] != AMBIGUOUS_CLIENT:
        fail("several client candidates were not fail-closed")
    several_both = sample_report(
        project_candidate_count="2",
        client_candidate_count="4",
        project_day_candidates="2",
        client_day_candidates="4",
        project_day_hour="none",
        client_day_hour="none",
    )
    if evaluate_report(several_both)[0] != AMBIGUOUS_BOTH:
        fail("two ambiguous candidate sets were not distinguished")
    if evaluate_report(sample_report(project_archive_rows="2"))[0] != AMBIGUOUS_PROJECT_ARCHIVE:
        fail("several project archives were not fail-closed")
    if evaluate_report(sample_report(client_audit_matches_pending="0"))[0] != "ok":
        fail("a unique non-pending client attempt was rejected")
    if evaluate_report(sample_report(client_audit_matches_pending="none"))[0] != OUTPUT_REJECTED:
        fail("unlinked client attempt was accepted")
    if allow_error(None) != "none" or allow_error("path_rejected") != "path_rejected":
        fail("known reason mapping changed")
    if allow_error("DROP TABLE") != "unrecognized" or allow_error("secret_text") != "unrecognized":
        fail("unknown reason was not replaced")
    leaked = sample_report(project_job_error="secret_text")
    if evaluate_report(leaked)[0] != OUTPUT_REJECTED or "secret_text" in evaluate_report(leaked)[0]:
        fail("unknown reason text can reach stdout")
    if evaluate_report(sample_report(project_job_error="unrecognized"))[0] != "ok":
        fail("unrecognized reason was rejected")
    if evaluate_report(sample_report(project_request_user_profile="5"))[0] != OUTPUT_REJECTED:
        fail("existence flag accepted a non-bit value")
    if evaluate_report(sample_report(orphan_matches_baseline="23"))[0] != OUTPUT_REJECTED:
        fail("baseline marker accepted a count")
    if evaluate_report(sample_report(baseline_linked_objects="24"))[0] != OUTPUT_REJECTED:
        fail("linked baseline was not fixed")
    if evaluate_report(sample_report(client_archive_rows="2"))[0] != AMBIGUOUS_CLIENT_ARCHIVE:
        fail("several client archives were not fail-closed")
    day_only = sample_report(project_candidate_count="0")
    day_code, day_body = evaluate_report(day_only)
    if day_code != NO_PROJECT or day_body is None:
        fail("a day-only project row was not diagnostic")
    if "path_rejected" in day_body or "source_read" in day_body or "project_day_hour=5" not in day_body:
        fail("diagnostic output selected the day row or hid its hour")
    if "project_window_candidates=0" not in day_body or "client_window_candidates=1" not in day_body:
        fail("window counts were omitted")
    outside_hour = sample_report(
        project_candidate_count="0",
        project_day_candidates="1",
        project_day_hour="15",
    )
    outside_code, outside_body = evaluate_report(outside_hour)
    if outside_code != NO_PROJECT or outside_body is None or "project_day_hour=15" not in outside_body:
        fail("an hour outside the original window was dropped")
    if evaluate_report(outside_hour)[0] == "ok":
        fail("a day row replaced the window candidate")
    if evaluate_report(sample_report(project_day_candidates="2", project_day_hour="12"))[0] != OUTPUT_REJECTED:
        fail("an hour was accepted for several day rows")
    if evaluate_report(sample_report(project_day_hour="24"))[0] != OUTPUT_REJECTED:
        fail("hour 24 was accepted")
    khabarovsk_wall = datetime(2026, 9, 28, 15, 10)
    utc_click = datetime(2026, 9, 28, 5, 10, tzinfo=timezone.utc)
    window_open = datetime(2026, 9, 28, 5, 0, tzinfo=timezone.utc)
    window_end = datetime(2026, 9, 28, 6, 30, tzinfo=timezone.utc)
    if not timestamptz_in_window(window_open) or not timestamp_utc_in_window(datetime(2026, 9, 28, 5, 0)):
        fail("05:00 UTC was outside the window")
    if timestamptz_in_window(window_end) or timestamp_utc_in_window(datetime(2026, 9, 28, 6, 30)):
        fail("06:30 UTC was inside the window")
    if not timestamptz_in_window(utc_click) or not timestamp_utc_in_window(datetime(2026, 9, 28, 5, 10)):
        fail("05:10 UTC was outside the window")
    if timestamptz_in_window(datetime(2026, 9, 28, 4, 59, tzinfo=timezone.utc)):
        fail("04:59 UTC was inside the window")
    if timestamp_utc_in_window(datetime(2026, 9, 28, 4, 59)):
        fail("naive 04:59 UTC was inside the window")
    if timestamp_utc_in_window(khabarovsk_wall):
        fail("Khabarovsk wall clock was treated as UTC and kept inside the window")
    if implicit_session_in_window(datetime(2026, 9, 28, 5, 10), 10):
        fail("the rejected Khabarovsk conversion placed 05:10 wall inside the window")
    if not implicit_session_in_window(khabarovsk_wall, 10):
        fail("the rejected conversion of 15:10 Khabarovsk was not 05:10 UTC")
    if utc_hour(utc_click) != 5 or utc_hour(datetime(2026, 9, 28, 6, 29, tzinfo=timezone.utc)) != 6:
        fail("UTC hour extraction changed")
    if int((window_open - WIN_START).total_seconds() // 60) != 0:
        fail("minute offset is not measured from 05:00 UTC")
    if int((utc_click - WIN_START).total_seconds() // 60) != 10:
        fail("05:10 UTC is not minute 10")
    if int((datetime(2026, 9, 28, 6, 29, tzinfo=timezone.utc) - WIN_START).total_seconds() // 60) != 89:
        fail("06:29 UTC is not minute 89")
    if evaluate_report(sample_report(project_day_hour="12", client_day_hour="12"))[0] != OUTPUT_REJECTED:
        fail("the old 12:00 UTC hour was accepted inside the new window")
    secret = "ERROR: /bucket/secret-token"
    if classify_gate(secret, 0) != "TELEGRAM_OUTBOUND_GATE_FAILED" or secret in classify_gate(secret, 0):
        fail("gate failure leaked stdout")
    if classify_gate("TELEGRAM_OUTBOUND_ACTIVE_BLOCKED", 1) != "TELEGRAM_OUTBOUND_GATE_FAILED":
        fail("active gate was accepted")
    if classify_gate("TELEGRAM_OUTBOUND_PAUSED_OK", 0) != "TELEGRAM_OUTBOUND_PAUSED_OK":
        fail("paused gate was rejected")
    status, echoed = gate_status_code(f"1\n{secret}\n")
    if status == 0 or secret in echoed:
        fail("gate status entrypoint leaked the failure")
    paused_status, paused_echo = gate_status_code("0\nTELEGRAM_OUTBOUND_PAUSED_OK\n")
    if paused_status != 0 or paused_echo:
        fail("paused gate status was rejected")
    if secret in SQL_FAILED or "/" in SQL_FAILED:
        fail("sql failure marker is not fixed")
    script = str(Path(__file__).resolve())
    leaked_gate = subprocess.run(
        [sys.executable, script, "--gate-status"],
        input=f"1\n{secret}\n",
        text=True,
        capture_output=True,
        check=False,
    )
    if leaked_gate.returncode == 0 or leaked_gate.stdout or leaked_gate.stderr or secret in leaked_gate.stdout + leaked_gate.stderr:
        fail("gate status process leaked the failure")
    paused_gate = subprocess.run(
        [sys.executable, script, "--gate-status"],
        input="0\nTELEGRAM_OUTBOUND_PAUSED_OK\n",
        text=True,
        capture_output=True,
        check=False,
    )
    if paused_gate.returncode != 0 or paused_gate.stdout or paused_gate.stderr:
        fail("paused gate status process was not silent")
    storage_leak = subprocess.run(
        [sys.executable, script, "--check-output"],
        input="storage error /bucket/object\n",
        text=True,
        capture_output=True,
        check=False,
    )
    if storage_leak.returncode == 0 or storage_leak.stdout.strip() != OUTPUT_REJECTED or "/" in storage_leak.stdout or secret in storage_leak.stdout:
        fail("storage error reached stdout")
    sql_leak = subprocess.run(
        [sys.executable, script, "--check-output"],
        input="ERROR: permission denied\n",
        text=True,
        capture_output=True,
        check=False,
    )
    if sql_leak.returncode == 0 or sql_leak.stdout.strip() != OUTPUT_REJECTED or "permission" in sql_leak.stdout:
        fail("sql error reached stdout")
    mixed_project = sample_report(
        project_candidate_count="2",
        client_candidate_count="0",
        project_day_candidates="2",
        client_day_candidates="0",
        project_day_hour="none",
        client_day_hour="none",
    )
    mixed_client = sample_report(
        project_candidate_count="0",
        client_candidate_count="2",
        project_day_candidates="0",
        client_day_candidates="2",
        project_day_hour="none",
        client_day_hour="none",
    )
    if evaluate_report(mixed_project)[0] != AMBIGUOUS_PROJECT_NO_CLIENT:
        fail("project ambiguity with no client candidate was merged")
    if evaluate_report(mixed_client)[0] != NO_PROJECT_AMBIGUOUS_CLIENT:
        fail("client ambiguity with no project candidate was merged")
    diagnostic_run = subprocess.run(
        [sys.executable, script, "--check-output"],
        input=sample_report(project_candidate_count="0"),
        text=True,
        capture_output=True,
        check=False,
    )
    diagnostic_text = diagnostic_run.stdout
    if diagnostic_run.returncode == 0 or diagnostic_run.stderr:
        fail("missing candidate was treated as a full report")
    if "path_rejected" in diagnostic_text or "source_read" in diagnostic_text or "/" in diagnostic_text:
        fail("diagnostic stdout contained a report field")
    if not diagnostic_text.startswith(NO_PROJECT + "\n") or "project_day_hour=5" not in diagnostic_text:
        fail("diagnostic stdout omitted the safe counts")
    inside = datetime(2026, 9, 28, 5, 10, tzinfo=timezone.utc)
    outside = (
        datetime(2026, 9, 28, 4, 59, tzinfo=timezone.utc),
        datetime(2026, 9, 28, 6, 30, tzinfo=timezone.utc),
        datetime(2026, 9, 27, 5, 10, tzinfo=timezone.utc),
        datetime(2026, 9, 29, 5, 10, tzinfo=timezone.utc),
    )
    if not in_window(datetime(2026, 9, 28, 5, 0, tzinfo=timezone.utc)):
        fail("05:00 UTC was outside the window")
    if not in_window(inside) or any(in_window(moment) for moment in outside):
        fail("window boundaries are wrong")
    leaks = [
        sample_report().replace("=0", "=00000000-0000-4000-8000-000000000001", 1),
        sample_report().replace("project_phase=source_read", "project_phase=user@example.com", 1),
        sample_report().replace("project_phase=source_read", "project_phase=jobs/object", 1),
        sample_report().replace("project_phase=source_read", "project_phase=eyJabc", 1),
        sample_report().replace("project_phase=source_read", "project_phase=file name", 1),
        "ERROR: permission denied\n",
        "storage error /bucket/object\n",
    ]
    for sample in leaks:
        decision, body = evaluate_report(sample)
        if decision != OUTPUT_REJECTED or body is not None:
            fail("sensitive or unexpected output was accepted")


def check_static() -> None:
    workflow = WORKFLOW.read_text(encoding="utf-8")
    sql = SQL_PATH.read_text(encoding="utf-8")
    shell = SHELL_PATH.read_text(encoding="utf-8")
    discover = DISCOVER_SQL.read_text(encoding="utf-8")
    if re.search(r"(?m)^on:\n(?:[ \t]+#.+\n)*[ \t]+workflow_dispatch:\n\npermissions:", workflow) is None:
        fail("workflow must be workflow_dispatch only")
    for banned in ("inputs:", "push:", "pull_request:", "schedule:", "workflow_call:"):
        if banned in workflow:
            fail(f"workflow contains {banned}")
    if not re.search(r"(?m)^permissions:\n  contents: read\n$", workflow):
        fail("workflow permissions are not contents read only")
    if "runs-on: [self-hosted, linux]" not in workflow:
        fail("workflow runner changed")
    if "group: vizium-production-change" not in workflow or "cancel-in-progress: false" not in workflow:
        fail("workflow is outside the production concurrency group")
    if "cancel-in-progress: true" in workflow:
        fail("workflow can cancel a running production change")
    reject_at = workflow.find("- name: Reject unless main")
    marker_at = workflow.find("- name: Confirm production concurrency")
    checkout_at = workflow.find("- name: Checkout")
    script_at = workflow.find("run: bash .github/scripts/deletion-attempt-audit.sh")
    if not (0 <= reject_at < marker_at < checkout_at < script_at):
        fail("main rejection must be the first step")
    if "PRODUCTION_CONCURRENCY_SERIALIZED_OK" not in workflow:
        fail("workflow does not record the production concurrency lock")
    if "persist-credentials: false" not in workflow:
        fail("checkout persists credentials")
    if workflow.count("if: github.ref == 'refs/heads/main'") != 3:
        fail("later steps must require main")
    if "actions/checkout@fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09" not in workflow:
        fail("checkout pin changed")
    for token in FORBIDDEN:
        if token in workflow or token in shell or token in sql:
            fail(f"audit contains {token}")
    if "\t" in workflow:
        fail("workflow contains a tab")
    if not shell.startswith("#!/usr/bin/env bash\n") or "set -euo pipefail" not in shell:
        fail("shell mode is wrong")
    if re.search(r"(?m)^[ \t]*set[ \t]+.*-x", shell) or "eval" in shell or '"$@"' in shell:
        fail("shell can trace or evaluate extra commands")
    if '[ "$#" -ne 0 ]' not in shell or "docker cp " in shell or " rm " in shell:
        fail("shell accepts arguments or writes a container file")
    ref_at = shell.find('case "${GITHUB_REF-}" in')
    main_at = shell.find("refs/heads/main)")
    gate_at = shell.find("python3 scripts/vps-telegram-outbound-gate.py")
    docker_at = shell.find("docker ")
    if not (0 <= ref_at < main_at < gate_at < docker_at):
        fail("telegram gate must run before SQL, auth, and storage")
    if "--gate-status >/dev/null 2>&1" not in shell or "--check-output" not in shell:
        fail("audit can print an unexpected result")
    if 'echo "$gate_raw"' in shell or 'echo "$gate_out"' in shell or "printf '%s\\n' \"$gate_raw\"" in shell:
        fail("shell can print the gate response")
    if shell.find("--gate-status") > shell.find("docker ") or shell.find("--gate-status") < 0:
        fail("gate classification must run before SQL")
    classes = (
        frozenset(FIELD_ENUMS),
        INT_ONLY,
        BIT,
        BIT_OR_NONE,
        frozenset(EXACT),
        HOUR,
        NONE_OR_INT,
    )
    covered: set[str] = set()
    for group in classes:
        if covered & group:
            fail("report key belongs to two types")
        covered |= group
    if covered != KEYS:
        fail("report key has no type")
    if shell.count("2>/dev/null") < 2 or SQL_FAILED not in shell:
        fail("stderr from the gate or database can reach the log")
    if "docker exec -i supabase-db psql" not in shell or "-f -" not in shell:
        fail("psql invocation changed")
    if "-v ON_ERROR_STOP=1" not in shell:
        fail("psql can continue after an error")
    stripped = sql_without_literals(sql)
    if WRITE_SQL.search(stripped):
        fail("sql is not read-only")
    if "BEGIN TRANSACTION READ ONLY;" not in sql or not sql.rstrip().endswith("COMMIT;"):
        fail("sql is not one read-only transaction")
    if re.search(r"(?i)(?<![\w-])SET(?![\w-])", stripped):
        fail("sql changes session configuration")
    for banned in (
        "FOR UPDATE",
        "FOR SHARE",
        "pg_notify",
        "dblink",
        "lo_import",
        "lo_export",
        "pg_read_file",
        "nextval",
        "setval",
        "pg_advisory",
        "LISTEN",
        "NOTIFY",
        "CREATE TEMP",
        "SELECT INTO",
        "Europe/Moscow",
        "email",
        "display_name",
    ):
        if banned.lower() in sql.lower():
            fail(f"sql contains {banned}")
    if re.search(r"(?i)(\.upload\(|\.download\(|\.remove\(|\.move\(|storage\.from\()", sql):
        fail("sql mutates storage")
    if re.search(r"\bpublic\.[a-z0-9_]+\s*\(", sql):
        fail("sql calls a database function")
    if re.search(r"THEN\s+(?:project_one|client_one|archives|jobs|requests)\.[a-z_]+", sql):
        fail("sql echoes a column into the report")
    if "unrecognized" not in sql or "WHEN project_one.error_code = 'path_rejected' THEN 'path_rejected'" not in sql:
        fail("unknown job error is not forced to unrecognized")
    if sql.count("timestamptz '2026-09-28 05:00:00+00'") < 1 or sql.count("timestamptz '2026-09-28 06:30:00+00'") < 1:
        fail("fixed window is missing")
    if "timestamptz '2026-09-28 12:00:00+00'" in sql or "timestamptz '2026-09-28 13:30:00+00'" in sql:
        fail("the previous Moscow-based window is still present")
    if "timestamptz '2026-09-28 00:00:00+00'" not in sql or "timestamptz '2026-09-29 00:00:00+00'" not in sql:
        fail("diagnostic day bounds are missing")
    if "timestamp '" in sql.lower() or re.search(r"::timestamp(?!tz)", sql):
        fail("sql uses a naive timestamp")
    if re.search(r"AT TIME ZONE '(?!UTC')", sql):
        fail("sql applies a non-UTC time zone")
    hour_extracts = re.findall(r"extract\(hour FROM \([^)]+ AT TIME ZONE 'UTC'\)\)", sql)
    if len(hour_extracts) != 2 or sql.lower().count("extract(hour") != 2:
        fail("UTC hour extraction is not explicit")
    project_one_sql = sql[sql.find("project_one AS ("):sql.find("project_request AS (")]
    client_one_sql = sql[sql.find("client_one AS ("):sql.find("client_day_clicks AS (")]
    if "project_window" not in project_one_sql or "project_day" in project_one_sql:
        fail("day row can replace the project window candidate")
    if "client_clicks" not in client_one_sql or "client_day" in client_one_sql:
        fail("day row can replace the client window candidate")
    for snippet in DISCOVER_SNIPPETS:
        if snippet not in sql or snippet not in discover:
            fail("orphan classification differs from discover")
    if "baseline_orphan_objects" not in sql or "THEN '1'" not in sql or "ELSE '0'" not in sql:
        fail("baseline comparison is missing")
    keys = fact_keys(sql)
    if keys != sorted(KEYS) and set(keys) != KEYS:
        missing = sorted(KEYS - set(keys))
        extra = sorted(set(keys) - KEYS)
        fail(f"fact keys drifted missing={missing} extra={extra}")
    if len(keys) != len(set(keys)):
        fail("duplicate fact key")
    for key in keys:
        if not key.startswith(KEY_PREFIXES):
            fail(f"unexpected fact {key}")
    final = sql[sql.lower().rfind("select facts.key"):]
    if "objects.name" in final or "metadata" in final or "snapshot" in final:
        fail("final select can print a payload")
    check_reports()
    print("deletion-attempt-audit-selftest OK")


def main(argv: list[str]) -> int:
    if len(argv) == 2 and argv[1] == "--check-output":
        decision, body = evaluate_report(sys.stdin.read())
        if decision == "ok" and body is not None:
            sys.stdout.write(body)
            return 0
        if decision in DIAGNOSTIC_CODES and body is not None:
            sys.stdout.write(body)
            return 1
        print(decision if decision in FIXED_CODES else OUTPUT_REJECTED)
        return 1
    if len(argv) == 2 and argv[1] == "--gate-status":
        code, _ignored = gate_status_code(sys.stdin.read())
        return code
    if len(argv) != 1:
        print("ATTEMPT_AUDIT_ARGS_REJECTED")
        return 1
    check_static()
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
