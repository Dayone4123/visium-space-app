#!/usr/bin/env python3
"""Static checks and stdout allow-list for the client deletion completion audit."""

from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WORKFLOW = ROOT / ".github/workflows/client-deletion-completion-audit.yml"
SQL_PATH = ROOT / ".github/scripts/client-deletion-completion-audit.sql"
SHELL_PATH = ROOT / ".github/scripts/client-deletion-completion-audit.sh"
SELF = Path(__file__)

NO_CANDIDATE = "CLIENT_COMPLETION_AUDIT_NO_CANDIDATE"
AMBIGUOUS = "CLIENT_COMPLETION_AUDIT_AMBIGUOUS"
OUTPUT_REJECTED = "CLIENT_COMPLETION_AUDIT_OUTPUT_REJECTED"
SQL_FAILED = "CLIENT_COMPLETION_AUDIT_FAILED"
REF_REJECTED = "CLIENT_COMPLETION_AUDIT_REF_REJECTED"
ARGS_REJECTED = "CLIENT_COMPLETION_AUDIT_ARGS_REJECTED"
GATE_FAILED = "TELEGRAM_OUTBOUND_GATE_FAILED"
GATE_OK = "TELEGRAM_OUTBOUND_PAUSED_OK"
SELFTEST_OK = "CLIENT_COMPLETION_AUDIT_SELFTEST_OK"

KEYS = (
    "request_rows",
    "request_status",
    "request_user_id_is_null",
    "archive_rows",
    "archive_status",
    "archive_kind",
    "archive_entity",
    "archive_expected",
    "archive_copied",
    "archive_source_missing",
    "archive_copy_objects",
    "archive_snapshot_present",
    "operation_key_unique",
    "archive_target_present",
    "profile_rows",
    "auth_rows",
    "file_rows",
    "message_rows",
    "project_rows_for_deleted_user",
    "source_prefix_objects",
    "orphan_prefix_count",
    "orphan_object_count",
    "linked_object_count",
    "other_prefix_count",
    "other_prefix_allowed",
    "telegram_pending",
    "telegram_sent",
    "telegram_failed",
    "telegram_created_since_success",
    "completion_audit_rows",
    "completion_outcome",
)

OUTCOMES = frozenset({
    "success",
    "unrecognized",
    "request_not_approved",
    "archive_count",
    "archive_not_completed",
    "operation_key_duplicate",
    "archive_user_missing",
    "profile_remains",
    "auth_remains",
    "files_remain",
    "messages_remain",
    "source_remains",
    "archive_mismatch",
    "orphan_present",
    "other_prefix",
    "telegram_created",
})
EXPECTED_THENS = (
    "unrecognized",
    "request_not_approved",
    "archive_count",
    "archive_not_completed",
    "operation_key_duplicate",
    "archive_user_missing",
    "unrecognized",
    "unrecognized",
    "profile_remains",
    "auth_remains",
    "files_remain",
    "messages_remain",
    "source_remains",
    "archive_mismatch",
    "unrecognized",
    "unrecognized",
    "unrecognized",
    "unrecognized",
    "orphan_present",
    "other_prefix",
    "telegram_created",
    "unrecognized",
    "success",
)
REQUEST_STATUSES = frozenset({"none", "unrecognized", "pending", "approved", "rejected"})
ARCHIVE_STATUSES = frozenset({"none", "unrecognized", "archived", "completed", "failed"})
KINDS = frozenset({"none", "unrecognized", "designer_client", "designer_project", "self"})
ENTITIES = frozenset({"none", "unrecognized", "client", "designer", "project"})
COUNT_KEYS = frozenset({
    "request_rows",
    "archive_rows",
    "archive_expected",
    "archive_copied",
    "archive_source_missing",
    "archive_copy_objects",
    "profile_rows",
    "auth_rows",
    "file_rows",
    "message_rows",
    "project_rows_for_deleted_user",
    "source_prefix_objects",
    "orphan_prefix_count",
    "orphan_object_count",
    "linked_object_count",
    "other_prefix_count",
    "telegram_pending",
    "telegram_sent",
    "telegram_failed",
    "telegram_created_since_success",
    "completion_audit_rows",
})
BIT_KEYS = frozenset({
    "request_user_id_is_null",
    "archive_snapshot_present",
    "operation_key_unique",
    "archive_target_present",
    "other_prefix_allowed",
})
FIELD_ENUMS = {
    "request_status": REQUEST_STATUSES,
    "archive_status": ARCHIVE_STATUSES,
    "archive_kind": KINDS,
    "archive_entity": ENTITIES,
    "completion_outcome": OUTCOMES,
}
STOP_CODES = frozenset({NO_CANDIDATE, AMBIGUOUS})
FIXED_CODES = STOP_CODES | frozenset({
    OUTPUT_REJECTED,
    SQL_FAILED,
    REF_REJECTED,
    ARGS_REJECTED,
    GATE_FAILED,
    GATE_OK,
    SELFTEST_OK,
    "PRODUCTION_CONCURRENCY_SERIALIZED_OK",
})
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
WRITE_SQL = re.compile(
    r"(?<![\w-])(INSERT|UPDATE|DELETE|TRUNCATE|DROP|ALTER|CREATE|GRANT|COPY|EXECUTE|CALL)(?![\w-])",
    re.I,
)
COUNT_RE = re.compile(r"[0-9]{1,7}")
UUID_RE = re.compile(
    r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
)
PREFIX_UUID_RE = re.compile(
    r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"
)


def fail(message: str) -> None:
    raise SystemExit(f"client-deletion-completion-audit-selftest: {message}")


def fact_keys(sql: str) -> list[str]:
    return re.findall(r"SELECT '([a-z][a-z0-9_]*)'", sql)


def sql_without_literals(sql: str) -> str:
    return re.sub(r"'(?:[^']|'')*'", "''", sql)


def outcome_thens(sql: str) -> list[str]:
    start = sql.find("/* outcome */")
    end = sql.find("/* outcome-end */")
    if start < 0 or end <= start:
        fail("outcome block is missing")
    block = sql[start:end]
    found = re.findall(r"THEN '([a-z_]+)'", block)
    if "ELSE 'success'" not in block:
        fail("outcome block has no success result")
    return found + ["success"]


def value_ok(key: str, value: str) -> bool:
    if key in FIELD_ENUMS:
        return value in FIELD_ENUMS[key]
    if key in BIT_KEYS:
        return value in {"0", "1"}
    if key in COUNT_KEYS:
        return COUNT_RE.fullmatch(value) is not None
    return False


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
    for index, line in enumerate(lines):
        if line.count("=") != 1:
            return None
        key, value = line.split("=", 1)
        if key != KEYS[index] or not value_ok(key, value):
            return None
        found[key] = value
    if set(found) != set(KEYS):
        return None
    return found


def classify_gate(text: str, returncode: int) -> str:
    if returncode != 0 or text != GATE_OK:
        return GATE_FAILED
    return GATE_OK


def gate_status_code(payload: str) -> int:
    code_text, _, raw = payload.partition("\n")
    if raw.endswith("\n"):
        raw = raw[:-1]
    try:
        code = int(code_text)
    except ValueError:
        return 1
    if classify_gate(raw, code) != GATE_OK:
        return 1
    return 0


def as_int(value: str) -> int:
    if COUNT_RE.fullmatch(value) is None:
        fail("count parser accepted a non-count")
    return int(value)


def outcome_of(values: dict[str, str]) -> str:
    request_rows = as_int(values["request_rows"])
    archive_rows = as_int(values["archive_rows"])
    copied = as_int(values["archive_copied"])
    missing = as_int(values["archive_source_missing"])
    expected = as_int(values["archive_expected"])
    copies = as_int(values["archive_copy_objects"])
    linked = as_int(values["linked_object_count"])
    other_count = as_int(values["other_prefix_count"])
    orphan_prefixes = as_int(values["orphan_prefix_count"])
    orphan_objects = as_int(values["orphan_object_count"])
    pending = as_int(values["telegram_pending"])
    sent = as_int(values["telegram_sent"])
    failed = as_int(values["telegram_failed"])
    created = as_int(values["telegram_created_since_success"])
    if request_rows != 1:
        return "unrecognized"
    if values["request_status"] != "approved":
        return "request_not_approved"
    if archive_rows != 1:
        return "archive_count"
    if values["archive_status"] != "completed":
        return "archive_not_completed"
    if values["operation_key_unique"] != "1":
        return "operation_key_duplicate"
    if values["archive_target_present"] != "1":
        return "archive_user_missing"
    if values["archive_kind"] != "designer_client":
        return "unrecognized"
    if values["archive_entity"] not in {"client", "designer", "project"}:
        return "unrecognized"
    if as_int(values["profile_rows"]) != 0:
        return "profile_remains"
    if as_int(values["auth_rows"]) != 0:
        return "auth_remains"
    if as_int(values["file_rows"]) != 0:
        return "files_remain"
    if as_int(values["message_rows"]) != 0:
        return "messages_remain"
    if as_int(values["source_prefix_objects"]) != 0:
        return "source_remains"
    if (
        values["archive_snapshot_present"] != "1"
        or expected != copied + missing
        or copied + missing > 9999999
        or copies != copied
    ):
        return "archive_mismatch"
    if linked < copies:
        return "unrecognized"
    if other_count == 0 and values["other_prefix_allowed"] != "1":
        return "unrecognized"
    if other_count > 1 and values["other_prefix_allowed"] != "0":
        return "unrecognized"
    if (orphan_prefixes == 0) != (orphan_objects == 0):
        return "unrecognized"
    if orphan_objects != 0 or orphan_prefixes != 0:
        return "orphan_present"
    if values["other_prefix_allowed"] != "1":
        return "other_prefix"
    if created != 0:
        return "telegram_created"
    if pending + sent + failed != created:
        return "unrecognized"
    return "success"


def format_report(values: dict[str, str]) -> str:
    return "\n".join(f"{key}={values[key]}" for key in KEYS)


def sample_report(**overrides: str) -> str:
    values = {
        "request_rows": "1",
        "request_status": "approved",
        "request_user_id_is_null": "1",
        "archive_rows": "1",
        "archive_status": "completed",
        "archive_kind": "designer_client",
        "archive_entity": "client",
        "archive_expected": "5",
        "archive_copied": "4",
        "archive_source_missing": "1",
        "archive_copy_objects": "4",
        "archive_snapshot_present": "1",
        "operation_key_unique": "1",
        "archive_target_present": "1",
        "profile_rows": "0",
        "auth_rows": "0",
        "file_rows": "0",
        "message_rows": "0",
        "project_rows_for_deleted_user": "0",
        "source_prefix_objects": "0",
        "orphan_prefix_count": "0",
        "orphan_object_count": "0",
        "linked_object_count": "41",
        "other_prefix_count": "1",
        "other_prefix_allowed": "1",
        "telegram_pending": "0",
        "telegram_sent": "0",
        "telegram_failed": "0",
        "telegram_created_since_success": "0",
        "completion_audit_rows": "1",
        "completion_outcome": "success",
    }
    values.update(overrides)
    values["completion_outcome"] = outcome_of(values)
    if "completion_outcome" in overrides and overrides["completion_outcome"] != values["completion_outcome"]:
        values["completion_outcome"] = overrides["completion_outcome"]
    return format_report(values)


def evaluate_report(text: str) -> tuple[str, str | None]:
    stripped = text[:-1] if text.endswith("\n") else text
    if stripped in STOP_CODES and "\n" not in stripped:
        return stripped, None
    values = parse_report(text)
    if values is None:
        return OUTPUT_REJECTED, None
    decided = outcome_of(values)
    if values["completion_outcome"] != decided:
        return OUTPUT_REJECTED, None
    return "ok", format_report(values)


def shell_plan(argc: int, ref: str, gate_ok: bool, psql_ok: bool) -> tuple[str, int]:
    if argc != 0:
        return ARGS_REJECTED, 1
    if ref != "refs/heads/main":
        return REF_REJECTED, 1
    if not gate_ok:
        return GATE_FAILED, 1
    if not psql_ok:
        return SQL_FAILED, 1
    return "QUERY", 0


def classify_names(names: list[str], archive_ids: set[str]) -> dict[str, str]:
    linked_ids = {item.lower() for item in archive_ids}
    orphan_prefixes: set[str] = set()
    other_prefixes: set[str] = set()
    orphan_objects = 0
    linked_objects = 0
    for name in names:
        prefix = name.split("/", 1)[0]
        if PREFIX_UUID_RE.fullmatch(prefix):
            if prefix.lower() in linked_ids:
                linked_objects += 1
            else:
                orphan_objects += 1
                orphan_prefixes.add(prefix.lower())
        else:
            other_prefixes.add(prefix)
    bad = [prefix for prefix in other_prefixes if prefix != "jobs"]
    return {
        "orphan_prefix_count": str(len(orphan_prefixes)),
        "orphan_object_count": str(orphan_objects),
        "linked_object_count": str(linked_objects),
        "other_prefix_count": str(len(other_prefixes)),
        "other_prefix_allowed": "0" if bad else "1",
    }


def run_self(argv: list[str], stdin: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, str(SELF), *argv],
        input=stdin,
        text=True,
        capture_output=True,
        check=False,
    )


def expect_check(stdin: str, code: int, stdout: str) -> None:
    result = run_self(["--check-output"], stdin)
    if result.returncode != code or result.stdout != stdout or result.stderr != "":
        fail("check-output result drifted")


def check_reports() -> None:
    success = sample_report()
    if outcome_of(parse_report(success) or {}) != "success":
        fail("success fixture is not success")
    if "41" not in success:
        fail("success fixture hid the actual linked count")
    expect_check(success + "\n", 0, success + "\n")
    for linked in ("0", "23", "41"):
        text = sample_report(linked_object_count=linked, archive_copy_objects="0", archive_copied="0", archive_expected="0", archive_source_missing="0")
        if outcome_of(parse_report(text) or {}) != "success":
            fail("linked count was treated as a fixed baseline")
    kept_projects = sample_report(project_rows_for_deleted_user="4")
    if outcome_of(parse_report(kept_projects) or {}) != "success":
        fail("remaining projects were treated as a completion failure")
    expect_check(NO_CANDIDATE + "\n", 1, NO_CANDIDATE + "\n")
    expect_check(AMBIGUOUS + "\n", 1, AMBIGUOUS + "\n")
    expect_check(NO_CANDIDATE + "\nrequest_rows=0\n", 1, OUTPUT_REJECTED + "\n")
    expect_check(AMBIGUOUS + "\narchive_rows=2\n", 1, OUTPUT_REJECTED + "\n")
    duplicate_archive = sample_report(archive_rows="2", archive_status="unrecognized", archive_kind="unrecognized", archive_entity="unrecognized", operation_key_unique="0", archive_target_present="0", archive_snapshot_present="0", archive_expected="0", archive_copied="0", archive_source_missing="0", archive_copy_objects="0")
    if outcome_of(parse_report(duplicate_archive) or {}) != "archive_count":
        fail("duplicate archive was accepted")
    duplicate_key = sample_report(operation_key_unique="0")
    if outcome_of(parse_report(duplicate_key) or {}) != "operation_key_duplicate":
        fail("duplicate operation key was accepted")
    if outcome_of(parse_report(sample_report(profile_rows="1")) or {}) != "profile_remains":
        fail("remaining profile was accepted")
    if outcome_of(parse_report(sample_report(profile_rows="2", auth_rows="1")) or {}) != "profile_remains":
        fail("profile no longer wins over auth")
    if outcome_of(parse_report(sample_report(auth_rows="1")) or {}) != "auth_remains":
        fail("remaining auth row was accepted")
    orphan = classify_names(
        ["11111111-1111-4111-8111-111111111111/project-files/a", "jobs/item"],
        set(),
    )
    if orphan["orphan_object_count"] != "1" or orphan["other_prefix_allowed"] != "1":
        fail("orphan classifier drifted")
    orphan_report = sample_report(
        **orphan,
        archive_copy_objects="0",
        archive_copied="0",
        archive_expected="0",
        archive_source_missing="0",
    )
    if outcome_of(parse_report(orphan_report) or {}) != "orphan_present":
        fail("orphan object was accepted")
    foreign = classify_names(["jobs/item", "tmp/item"], {"22222222-2222-4222-8222-222222222222"})
    if foreign["other_prefix_allowed"] != "0" or foreign["other_prefix_count"] != "2":
        fail("foreign prefix was treated as jobs")
    if outcome_of(parse_report(sample_report(**foreign, archive_copy_objects="0", archive_copied="0", archive_expected="0", archive_source_missing="0")) or {}) != "other_prefix":
        fail("foreign prefix did not fail the completion check")
    jobs_only = classify_names(
        ["22222222-2222-4222-8222-222222222222/project-files/a", "jobs/item"],
        {"22222222-2222-4222-8222-222222222222"},
    )
    if jobs_only["linked_object_count"] != "1" or jobs_only["other_prefix_allowed"] != "1" or jobs_only["orphan_object_count"] != "0":
        fail("jobs prefix was not allowed")
    leaked = success.replace("approved", "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee")
    expect_check(leaked + "\n", 1, OUTPUT_REJECTED + "\n")
    expect_check(success.replace("approved", "user@example.com") + "\n", 1, OUTPUT_REJECTED + "\n")
    expect_check(success.replace("client", "client/secret") + "\n", 1, OUTPUT_REJECTED + "\n")
    expect_check("ERROR: permission denied for storage/object\n", 1, OUTPUT_REJECTED + "\n")
    expect_check("", 1, OUTPUT_REJECTED + "\n")
    lying = sample_report(profile_rows="1", completion_outcome="success")
    if "completion_outcome=success" not in lying:
        fail("lying fixture was rewritten")
    expect_check(lying + "\n", 1, OUTPUT_REJECTED + "\n")


def check_static() -> None:
    workflow = WORKFLOW.read_text(encoding="utf-8")
    sql = SQL_PATH.read_text(encoding="utf-8")
    shell = SHELL_PATH.read_text(encoding="utf-8")
    combined = workflow + "\n" + shell + "\n" + sql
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
    script_at = workflow.find("run: bash .github/scripts/client-deletion-completion-audit.sh")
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
    if "\t" in workflow:
        fail("workflow contains a tab")
    for token in FORBIDDEN:
        if token in combined:
            fail(f"audit contains {token}")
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
    if 'echo "$gate_raw"' in shell or "printf '%s\\n' \"$gate_raw\"" in shell:
        fail("shell can print the gate response")
    if shell.find("--gate-status") > shell.find("docker ") or shell.find("--gate-status") < 0:
        fail("gate classification must run before SQL")
    if shell.count("2>/dev/null") < 2 or SQL_FAILED not in shell:
        fail("stderr from the gate or database can reach the log")
    if "docker exec -i supabase-db psql" not in shell or "-f -" not in shell:
        fail("psql invocation changed")
    if "-v ON_ERROR_STOP=1" not in shell:
        fail("psql can continue after an error")
    for code in (ARGS_REJECTED, REF_REJECTED, GATE_FAILED, GATE_OK, SQL_FAILED):
        if code not in shell:
            fail(f"shell is missing {code}")
    plan_order = [shell.find(code) for code in (ARGS_REJECTED, REF_REJECTED, GATE_FAILED, SQL_FAILED)]
    if plan_order != sorted(plan_order) or any(item < 0 for item in plan_order):
        fail("shell failure order drifted")
    if shell_plan(1, "refs/heads/main", True, True) != (ARGS_REJECTED, 1):
        fail("arguments are not rejected")
    if shell_plan(0, "refs/heads/feature", True, True) != (REF_REJECTED, 1):
        fail("non-main ref is not rejected")
    if shell_plan(0, "refs/heads/main", False, True) != (GATE_FAILED, 1):
        fail("gate failure can continue")
    if shell_plan(0, "refs/heads/main", True, False) != (SQL_FAILED, 1):
        fail("sql or storage failure can continue")
    if shell_plan(0, "refs/heads/main", True, True) != ("QUERY", 0):
        fail("a paused gate cannot reach the query")
    syntax = subprocess.run(["bash", "-n", str(SHELL_PATH)], capture_output=True, text=True, check=False)
    if syntax.returncode != 0:
        fail("shell syntax is invalid")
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
        "2026-09-28",
        "requests.status = 'pending'",
    ):
        if banned.lower() in sql.lower():
            fail(f"sql contains {banned}")
    if re.search(r"(?i)(\.upload\(|\.download\(|\.remove\(|\.move\(|storage\.from\()", sql):
        fail("sql mutates storage")
    if re.search(r"\bpublic\.[a-z0-9_]+\s*\(", sql):
        fail("sql calls a database function")
    candidates = sql[sql.find("candidates AS ("):sql.find("chosen AS (")]
    if "admin_audit_log" in candidates or "pending" in candidates:
        fail("candidate selection uses the attempt audit")
    for required in (
        "request_kind = 'designer_client'",
        "status = 'approved'",
        "created_at >= bounds.win_start",
        "created_at < bounds.win_end",
        "archives.request_id = requests.id",
        "timestamptz '2026-09-27 12:00:00+00'",
        "timestamptz '2026-09-27 14:00:00+00'",
    ):
        if required not in candidates and required not in sql[:sql.find("candidates AS (")]:
            if required not in sql:
                fail(f"candidate rule missing: {required}")
    if "timestamptz '2026-09-27 12:00:00+00'" not in sql or "timestamptz '2026-09-27 14:00:00+00'" not in sql:
        fail("fixed window is missing")
    if "timestamp '" in sql.lower() or re.search(r"::timestamp(?!tz)", sql):
        fail("sql uses a naive timestamp")
    if "prefix <> 'jobs'" not in sql or "other_prefix_allowed" not in sql:
        fail("service prefix check is missing")
    if "archive_user_missing" not in sql or "target_user_id FROM archive_one) IS NOT NULL" not in sql:
        fail("missing archive user can look complete")
    for bucket in ("project-files", "avatars", "chat-attachments", "deletion-archive"):
        if bucket not in sql:
            fail(f"bucket {bucket} is missing")
    if "consent-logs" in sql:
        fail("sql reads consent objects")
    if outcome_thens(sql) != list(EXPECTED_THENS):
        fail("outcome priority drifted")
    keys = fact_keys(sql)
    if keys != list(KEYS):
        fail("fact keys drifted")
    final = sql[sql.lower().rfind("select report.line"):]
    for banned in ("objects.name", "snapshot", "metadata", "operation_key", "display_name", "target_user_id"):
        if banned in final:
            fail(f"final select can print {banned}")
    if NO_CANDIDATE not in sql or AMBIGUOUS not in sql:
        fail("candidate stop codes are missing")
    check_reports()
    paused = run_self(["--gate-status"], "0\nTELEGRAM_OUTBOUND_PAUSED_OK\n")
    active = run_self(["--gate-status"], "1\nTELEGRAM_OUTBOUND_ACTIVE_BLOCKED\n")
    leaked_gate = run_self(["--gate-status"], "0\nTELEGRAM_OUTBOUND_PAUSED_OK secret\n")
    if paused.returncode != 0 or paused.stdout != "" or active.returncode == 0 or leaked_gate.returncode == 0:
        fail("gate status allow-list drifted")
    extra = run_self(["--unexpected"], "")
    if extra.returncode == 0 or extra.stdout.strip() != ARGS_REJECTED:
        fail("selftest accepts unexpected arguments")
    print(SELFTEST_OK)


def main(argv: list[str]) -> int:
    if len(argv) == 2 and argv[1] == "--check-output":
        decision, body = evaluate_report(sys.stdin.read())
        if decision == "ok" and body is not None:
            sys.stdout.write(body + "\n")
            return 0
        print(decision if decision in STOP_CODES or decision == OUTPUT_REJECTED else OUTPUT_REJECTED)
        return 1
    if len(argv) == 2 and argv[1] == "--gate-status":
        return gate_status_code(sys.stdin.read())
    if len(argv) != 1:
        print(ARGS_REJECTED)
        return 1
    check_static()
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
