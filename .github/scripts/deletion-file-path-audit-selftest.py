#!/usr/bin/env python3
"""Static checks and output allow-list for the file-path audit."""

from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WORKFLOW = ROOT / ".github/workflows/deletion-file-path-audit.yml"
SQL_PATH = ROOT / ".github/scripts/deletion-file-path-audit.sql"
SHELL_PATH = ROOT / ".github/scripts/deletion-file-path-audit.sh"
ATTEMPT_SQL = ROOT / ".github/scripts/deletion-attempt-audit.sql"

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
UUID_RE = re.compile(
    r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"
)
ENCODED_RE = re.compile(r"%2e|%2f|%5c|%00|%25", re.I)
CONTROL_RE = re.compile(r"[\x00-\x1f\x7f]")
UNICODE_SLASH_RE = re.compile("[∕⁄＼／∖]")
MARKERS = (
    "/storage/v1/object/public/project-files/",
    "/storage/v1/object/sign/project-files/",
    "/storage/v1/object/authenticated/project-files/",
    "/storage/v1/object/public/chat-attachments/",
    "/storage/v1/object/sign/chat-attachments/",
    "/storage/v1/object/authenticated/chat-attachments/",
)
FIELDS = (
    "absolute_url",
    "allowed_bucket",
    "corresponding_storage_object_exists",
    "duplicated_bucket_or_prefix",
    "encoded_separators",
    "leading_slash",
    "owner_prefix_match",
    "parser_accepts_for_file_deletion",
    "parser_accepts_for_project_deletion",
    "parser_accepts_for_user_archive",
    "project_prefix_match",
    "storage_object_key",
    "value_present",
)
KEYS = tuple(
    ["file_matches_client_user", "file_matches_project_request"]
    + [f"{side}_{field}" for side in ("original", "thumb") for field in FIELDS]
)
LINE_RE = re.compile(r"^[a-z0-9_]+=[01]$")
OUTPUT_REJECTED = "FILE_PATH_AUDIT_OUTPUT_REJECTED"
NO_CANDIDATE = "FILE_PATH_AUDIT_NO_CANDIDATE"
AMBIGUOUS = "FILE_PATH_AUDIT_AMBIGUOUS"
FIXED_CODES = frozenset({
    OUTPUT_REJECTED,
    NO_CANDIDATE,
    AMBIGUOUS,
    "FILE_PATH_AUDIT_FAILED",
    "FILE_PATH_AUDIT_REF_REJECTED",
    "FILE_PATH_AUDIT_ARGS_REJECTED",
    "TELEGRAM_OUTBOUND_GATE_FAILED",
})
PROJECT = "11111111-1111-4111-8111-11111111abcd"
CLIENT = "22222222-2222-4222-8222-22222222abcd"
DESIGNER = "33333333-3333-4333-8333-33333333abcd"
UPLOADER = "44444444-4444-4444-8444-44444444abcd"
SENDER = "55555555-5555-4555-8555-55555555abcd"
GOOD = f"{CLIENT}/projects/{PROJECT}/VISUALIZATIONS/stamp_file.png"


def fail(message: str) -> None:
    raise SystemExit(message)


def split_part(value: str, index: int) -> str:
    parts = value.split("/")
    if index < 1 or index > len(parts):
        return ""
    return parts[index - 1]


def file_key_of(raw: str) -> str:
    stripped = re.sub(r"^/+", "", raw)
    prefix = "project-files/"
    if stripped.startswith(prefix):
        return stripped[len(prefix):]
    return stripped


def project_verdict(raw: str | None, allowed: set[str]) -> tuple[str, str]:
    trimmed = "" if raw is None else str(raw).strip()
    if trimmed == "":
        return "ignore", ""
    if (
        CONTROL_RE.search(trimmed)
        or UNICODE_SLASH_RE.search(trimmed)
        or ENCODED_RE.search(trimmed)
        or "\\" in trimmed
    ):
        return "reject", ""
    marker = None
    path = trimmed
    if re.match(r"(?i)^https?://", trimmed):
        for item in MARKERS:
            if item in trimmed:
                marker = item
                break
        if marker is None:
            return "ignore", ""
        rest = trimmed[trimmed.find(marker) + len(marker):]
        path = rest.split("?", 1)[0].split("#", 1)[0].strip()
    elif "/" not in trimmed:
        return "ignore", ""
    elif re.search(r"[?#]", trimmed):
        return "reject", ""
    if (
        path == ""
        or len(path) > 1024
        or CONTROL_RE.search(path)
        or UNICODE_SLASH_RE.search(path)
        or ENCODED_RE.search(path)
        or re.search(r"\.\.|\\|^/|//", path)
        or re.search(r"[?#]", path)
        or any(seg in ("", ".", "..") for seg in path.split("/"))
        or split_part(path, 2) not in ("projects", "chat")
        or split_part(path, 2) == "legal"
        or split_part(path, 3) != PROJECT
        or split_part(path, 4) == ""
        or UUID_RE.fullmatch(split_part(path, 1)) is None
        or split_part(path, 1).lower() not in allowed
    ):
        return "reject", path
    return "accept", path


def user_key_of(raw: str | None) -> str:
    if raw is None or raw == "":
        return ""
    if "/" in raw and not re.match(r"(?i)^https?:", raw):
        return re.sub(r"^project-files/", "", raw, count=1)
    marker = "/project-files/"
    if marker not in raw:
        return ""
    extracted = raw[raw.find(marker) + len(marker):].split("?", 1)[0]
    if extracted == "":
        return ""
    if re.search(r"%", re.sub(r"%[0-9A-Fa-f]{2}", "", extracted)):
        return ""
    return extracted


def classify(raw: str | None, objects: set[tuple[str, str]] | None = None, allowed: set[str] | None = None) -> dict[str, str]:
    objects = objects or set()
    allowed = allowed or {CLIENT, DESIGNER, UPLOADER, SENDER}
    text = "" if raw is None else str(raw)
    trimmed = text.strip()
    marker = None
    if re.match(r"(?i)^https?://", trimmed):
        for item in MARKERS:
            if item in trimmed:
                marker = item
                break
    if marker is not None:
        dup_source = trimmed[trimmed.find(marker) + len(marker):].split("?", 1)[0].split("#", 1)[0].strip()
    else:
        dup_source = re.sub(r"^/+", "", trimmed)
    duplicated = "1" if (
        re.match(r"(?i)^(project-files|chat-attachments)/", dup_source)
        or re.search(r"(?i)(project-files|chat-attachments)/(project-files|chat-attachments)/", dup_source)
    ) else "0"
    norm = dup_source
    if re.match(r"(?i)^project-files/", norm):
        norm = norm[len("project-files/"):]
    elif re.match(r"(?i)^chat-attachments/", norm):
        norm = norm[len("chat-attachments/"):]
    allowed_bucket = "1" if marker is not None or split_part(norm, 2) in ("projects", "chat") else "0"
    file_key = file_key_of(text)
    struct_key = dup_source if marker is not None else file_key
    owner = split_part(struct_key, 1)
    verdict, path = project_verdict(raw, allowed)
    user_key = user_key_of(text if raw is not None else "")
    file_accepts = "1"
    if file_key != "":
        if re.search(r"\.\.|\\|^/|//", file_key):
            file_accepts = "0"
        elif len(file_key.split("/")) < 4:
            file_accepts = "0"
        elif split_part(file_key, 2) != "projects" or split_part(file_key, 3) != PROJECT:
            file_accepts = "0"
        elif owner not in (CLIENT, DESIGNER):
            file_accepts = "0"
    exists = "0"
    probes = []
    if file_key:
        probes.append(("project-files", file_key))
    if verdict == "accept" and split_part(path, 2) == "projects":
        probes.append(("project-files", path))
    if verdict == "accept" and split_part(path, 2) == "chat":
        probes.append(("chat-attachments", path))
    if user_key:
        probes.append(("project-files", user_key))
    if any(probe in objects for probe in probes):
        exists = "1"
    return {
        "value_present": "1" if trimmed else "0",
        "storage_object_key": "1" if trimmed and not re.match(r"(?i)^https?://", trimmed) and "/" in trimmed else "0",
        "absolute_url": "1" if re.match(r"(?i)^https?://", trimmed) else "0",
        "allowed_bucket": allowed_bucket,
        "owner_prefix_match": "1" if struct_key and owner in (CLIENT, DESIGNER) else "0",
        "project_prefix_match": "1" if split_part(struct_key, 2) == "projects" and split_part(struct_key, 3) == PROJECT else "0",
        "leading_slash": "1" if re.match(r"^/", trimmed) else "0",
        "encoded_separators": "1" if ENCODED_RE.search(trimmed) else "0",
        "duplicated_bucket_or_prefix": duplicated,
        "parser_accepts_for_file_deletion": file_accepts,
        "parser_accepts_for_project_deletion": "0" if verdict == "reject" else "1",
        "parser_accepts_for_user_archive": "1" if user_key else "0",
        "corresponding_storage_object_exists": exists,
    }


def hand_cases() -> list[tuple[str, str | None, tuple[str, ...], set[tuple[str, str]]]]:
    encoded = f"{CLIENT}/projects/{PROJECT}/VISUALIZATIONS/stamp%2ffile.png"
    public = "https://api.example.test/storage/v1/object/public/project-files/" + GOOD
    signed = "https://api.example.test/storage/v1/object/sign/project-files/" + GOOD
    chat_url = (
        "https://api.example.test/storage/v1/object/sign/chat-attachments/"
        + f"{CLIENT}/chat/{PROJECT}/a.png"
    )
    upper_owner = f"{CLIENT.upper()}/projects/{PROJECT}/VISUALIZATIONS/a.png"
    upper_project = f"{CLIENT}/projects/{PROJECT.upper()}/VISUALIZATIONS/a.png"
    uploader = f"{UPLOADER}/projects/{PROJECT}/VISUALIZATIONS/a.png"
    chat = f"{CLIENT}/chat/{PROJECT}/a.png"
    trailed = GOOD + "/"
    queried = f"{CLIENT}/projects/{PROJECT}/a.png?token=1"
    dotted = f"{CLIENT}/projects/{PROJECT}/../a.png"
    slashed = "\\"
    nested = f"{CLIENT}/projects/{PROJECT}/a{slashed}b.png"
    long = f"{CLIENT}/projects/{PROJECT}/" + ("a" * 1100)
    doubled = "project-files/project-files/" + GOOD
    wrong_case = "Project-files/" + GOOD
    newline = f"{CLIENT}/projects/{PROJECT}/a\nb.png"
    uni = f"{CLIENT}/projects/{PROJECT}/a\u2215b.png"
    present = ("1",)
    absent = ("0",)
    return [
        ("empty", "", absent * 9 + ("1", "1", "0", "0"), set()),
        ("missing", None, absent * 9 + ("1", "1", "0", "0"), set()),
        ("good", GOOD, ("1", "1", "0", "1", "1", "1", "0", "0", "0", "1", "1", "1", "0"), set()),
        ("good_object", GOOD, ("1", "1", "0", "1", "1", "1", "0", "0", "0", "1", "1", "1", "1"), {("project-files", GOOD)}),
        ("wrong_bucket", GOOD, ("1", "1", "0", "1", "1", "1", "0", "0", "0", "1", "1", "1", "0"), {("avatars", GOOD)}),
        ("bucket_prefix", "project-files/" + GOOD, ("1", "1", "0", "1", "1", "1", "0", "0", "1", "1", "0", "1", "1"), {("project-files", GOOD)}),
        ("leading_slash", "/" + GOOD, ("1", "1", "0", "1", "1", "1", "1", "0", "0", "1", "0", "1", "1"), {("project-files", GOOD)}),
        ("encoded", encoded, ("1", "1", "0", "1", "1", "1", "0", "1", "0", "1", "0", "1", "0"), set()),
        ("public_url", public, ("1", "0", "1", "1", "1", "1", "0", "0", "0", "0", "1", "1", "1"), {("project-files", GOOD)}),
        ("signed_url", signed, ("1", "0", "1", "1", "1", "1", "0", "0", "0", "0", "1", "1", "0"), set()),
        ("external_url", "https://example.com/other", ("1", "0", "1", "0", "0", "0", "0", "0", "0", "0", "1", "0", "0"), set()),
        ("uploader_owner", uploader, ("1", "1", "0", "1", "0", "1", "0", "0", "0", "0", "1", "1", "0"), set()),
        ("owner_case", upper_owner, ("1", "1", "0", "1", "0", "1", "0", "0", "0", "0", "1", "1", "0"), set()),
        ("project_case", upper_project, ("1", "1", "0", "1", "1", "0", "0", "0", "0", "0", "0", "1", "0"), set()),
        ("chat_key", chat, ("1", "1", "0", "1", "1", "0", "0", "0", "0", "0", "1", "1", "0"), set()),
        ("trailing_slash", trailed, ("1", "1", "0", "1", "1", "1", "0", "0", "0", "1", "0", "1", "0"), set()),
        ("no_slash", "justname", ("1", "0", "0", "0", "0", "0", "0", "0", "0", "0", "1", "0", "0"), set()),
        ("whitespace", "   ", ("0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "1", "0", "0"), set()),
        ("prefix_case", wrong_case, ("1", "1", "0", "1", "0", "0", "0", "0", "1", "0", "0", "1", "0"), set()),
        ("only_slashes", "////", ("1", "1", "0", "0", "0", "0", "1", "0", "0", "1", "0", "1", "0"), set()),
        ("chat_url", chat_url, ("1", "0", "1", "1", "1", "0", "0", "0", "0", "0", "1", "0", "0"), set()),
        ("query_in_key", queried, ("1", "1", "0", "1", "1", "1", "0", "0", "0", "1", "0", "1", "0"), set()),
        ("dotdot", dotted, ("1", "1", "0", "1", "1", "1", "0", "0", "0", "0", "0", "1", "0"), set()),
        ("backslash", nested, ("1", "1", "0", "1", "1", "1", "0", "0", "0", "0", "0", "1", "0"), set()),
        ("too_long", long, ("1", "1", "0", "1", "1", "1", "0", "0", "0", "1", "0", "1", "0"), set()),
        ("doubled_prefix", doubled, ("1", "1", "0", "0", "0", "0", "0", "0", "1", "0", "0", "1", "0"), set()),
        ("control", newline, ("1", "1", "0", "1", "1", "1", "0", "0", "0", "1", "0", "1", "0"), set()),
        ("unicode_slash", uni, ("1", "1", "0", "1", "1", "1", "0", "0", "0", "1", "0", "1", "0"), set()),
        (
            "hash_url",
            "https://api.example.test/storage/v1/object/public/project-files/" + GOOD + "#frag",
            ("1", "0", "1", "1", "1", "1", "0", "0", "0", "0", "1", "1", "1"),
            {("project-files", GOOD)},
        ),
        (
            "encoded_query",
            "https://api.example.test/storage/v1/object/authenticated/project-files/" + GOOD + "?token=%2F",
            ("1", "0", "1", "1", "1", "1", "0", "1", "0", "0", "0", "1", "1"),
            {("project-files", GOOD)},
        ),
    ]


def check_classifier() -> None:
    names = (
        "absolute_url",
        "allowed_bucket",
        "corresponding_storage_object_exists",
        "duplicated_bucket_or_prefix",
        "encoded_separators",
        "leading_slash",
        "owner_prefix_match",
        "parser_accepts_for_file_deletion",
        "parser_accepts_for_project_deletion",
        "parser_accepts_for_user_archive",
        "project_prefix_match",
        "storage_object_key",
        "value_present",
    )
    # The tuple above is alphabetical and matches FIELDS. hand_cases uses a
    # different visual order, so map by the order written in hand_cases.
    visual = (
        "value_present",
        "storage_object_key",
        "absolute_url",
        "allowed_bucket",
        "owner_prefix_match",
        "project_prefix_match",
        "leading_slash",
        "encoded_separators",
        "duplicated_bucket_or_prefix",
        "parser_accepts_for_file_deletion",
        "parser_accepts_for_project_deletion",
        "parser_accepts_for_user_archive",
        "corresponding_storage_object_exists",
    )
    if set(names) != set(visual) or set(names) != set(FIELDS):
        fail("flag names drifted")
    for case, raw, expected, objects in hand_cases():
        if len(expected) != len(visual):
            fail(f"case width {case}")
        got = classify(raw, objects)
        for name, bit in zip(visual, expected):
            if got[name] != bit:
                fail(f"classifier {case} {name}")
        if any(value not in {"0", "1"} for value in got.values()):
            fail(f"classifier bit {case}")


def sql_without_literals(sql: str) -> str:
    return re.sub(r"'(?:[^']|'')*'", "''", sql)


def fact_keys(sql: str) -> list[str]:
    return re.findall(r"'((?:file_matches|original|thumb)_[a-z0-9_]+)'", sql)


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
    if text == "" or "\n\n" in text:
        return None
    lines = text.split("\n")
    if lines != sorted(lines) or len(lines) != len(KEYS) or len(set(lines)) != len(lines):
        return None
    found: dict[str, str] = {}
    for line in lines:
        if LINE_RE.fullmatch(line) is None or any(token in line for token in ("/", "@", "\\", " ", "\t", "eyJ")):
            return None
        key, value = line.split("=", 1)
        if key not in KEYS or value not in {"0", "1"}:
            return None
        found[key] = value
    if set(found) != set(KEYS):
        return None
    return found


def evaluate_report(text: str) -> tuple[str, str | None]:
    stripped = text[:-1] if text.endswith("\n") else text
    if stripped in {NO_CANDIDATE, AMBIGUOUS}:
        return stripped, stripped + "\n"
    found = parse_report(text)
    if found is None:
        return OUTPUT_REJECTED, None
    body = "".join(f"{key}={found[key]}\n" for key in KEYS)
    return "ok", body


def sample_report(**overrides: str) -> str:
    values = {key: "0" for key in KEYS}
    values.update(overrides)
    return "".join(f"{key}={values[key]}\n" for key in KEYS)


def check_reports() -> None:
    decision, body = evaluate_report(sample_report())
    if decision != "ok" or body != sample_report():
        fail("valid report was rejected")
    for key in KEYS:
        decision, body = evaluate_report(sample_report(**{key: "2"}))
        if decision != OUTPUT_REJECTED or body is not None:
            fail("non-bit value was accepted")
        decision, body = evaluate_report(sample_report(**{key: "01"}))
        if decision != OUTPUT_REJECTED or body is not None:
            fail("wide bit was accepted")
    leaked = sample_report().replace("=0", "=0/secret", 1)
    for sample in (
        leaked,
        sample_report() + "extra=0\n",
        "original_value_present=1\n",
        NO_CANDIDATE + "\noriginal_value_present=0\n",
        AMBIGUOUS + " extra",
        "FILE_PATH_AUDIT_FAILED\n",
        "error: " + PROJECT + "\n",
        "user@example.com\n",
        "eyJhbGciOiJIUzI1NiJ9\n",
        GOOD + "\n",
    ):
        decision, body = evaluate_report(sample)
        if decision != OUTPUT_REJECTED or body is not None:
            fail("sensitive or unexpected output was accepted")
    for code in (NO_CANDIDATE, AMBIGUOUS):
        decision, body = evaluate_report(code + "\n")
        if decision != code or body != code + "\n":
            fail("candidate code was rejected")
    secret = "bot-token " + PROJECT
    if classify_gate(secret, 0) != "TELEGRAM_OUTBOUND_GATE_FAILED" or secret in classify_gate(secret, 0):
        fail("gate classifier can echo its input")
    if classify_gate("TELEGRAM_OUTBOUND_ACTIVE_BLOCKED", 1) != "TELEGRAM_OUTBOUND_GATE_FAILED":
        fail("active telegram gate was accepted")
    if classify_gate("TELEGRAM_OUTBOUND_PAUSED_OK", 0) != "TELEGRAM_OUTBOUND_PAUSED_OK":
        fail("paused telegram gate was rejected")
    if gate_status_code("0\nTELEGRAM_OUTBOUND_PAUSED_OK\n") != (0, ""):
        fail("gate status did not accept the paused marker")
    if gate_status_code("1\nTELEGRAM_OUTBOUND_PAUSED_OK\n") != (1, ""):
        fail("failed gate status was accepted")


def check_static() -> None:
    workflow = WORKFLOW.read_text(encoding="utf-8")
    sql = SQL_PATH.read_text(encoding="utf-8")
    shell = SHELL_PATH.read_text(encoding="utf-8")
    attempt = ATTEMPT_SQL.read_text(encoding="utf-8")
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
    script_at = workflow.find("run: bash .github/scripts/deletion-file-path-audit.sh")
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
        fail("telegram gate must run before SQL")
    if "--gate-status >/dev/null 2>&1" not in shell or "--check-output" not in shell:
        fail("audit can print an unexpected result")
    if 'echo "$gate_raw"' in shell or "printf '%s\\n' \"$gate_raw\"" in shell:
        fail("shell can print the gate response")
    if shell.find("--gate-status") > shell.find("docker ") or shell.find("--gate-status") < 0:
        fail("gate classification must run before SQL")
    if shell.count("2>/dev/null") < 2 or "FILE_PATH_AUDIT_FAILED" not in shell:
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
    ):
        if banned.lower() in sql.lower():
            fail(f"sql contains {banned}")
    if re.search(r"(?i)(\.upload\(|\.download\(|\.remove\(|\.move\(|storage\.from\()", sql):
        fail("sql mutates storage")
    if re.search(r"\bpublic\.[a-z0-9_]+\s*\(", sql):
        fail("sql calls a database function")
    if "project_deletion_classify" in sql:
        fail("sql calls the project classifier")
    if "timestamptz '2026-09-28 05:00:00+00'" not in sql or "timestamptz '2026-09-28 06:30:00+00'" not in sql:
        fail("fixed window is missing")
    if "timestamptz '2026-09-28 12:00:00+00'" in sql or "timestamptz '2026-09-28 13:30:00+00'" in sql:
        fail("the previous window is present")
    if "timestamptz '2026-09-28 00:00:00+00'" in sql or "timestamptz '2026-09-29 00:00:00+00'" in sql:
        fail("the file audit widens into the whole day")
    if "AT TIME ZONE" in sql:
        fail("sql converts a timestamp")
    if "original_value_present" in attempt or "FILE_PATH_AUDIT" in attempt:
        fail("the attempt audit was extended")
    if "timestamptz '2026-09-28 05:00:00+00'" not in attempt or "timestamptz '2026-09-28 06:30:00+00'" not in attempt:
        fail("the attempt audit window changed")
    keys = fact_keys(sql)
    if set(keys) != set(KEYS) or len(keys) != len(set(keys)):
        fail("fact keys drifted")
    final = sql[sql.lower().rfind("select lines.line"):]
    for banned in ("storage_path", "thumbnail_storage_path", "metadata", "objects.name", "raw"):
        if banned in final:
            fail("final select can print a payload")
    if NO_CANDIDATE not in sql or AMBIGUOUS not in sql:
        fail("candidate codes are missing")
    if "counts.project_count = 1" not in sql or "counts.file_count = 1" not in sql:
        fail("flags can print for a non-unique file")
    for marker in MARKERS:
        if marker not in sql:
            fail("storage marker is missing")
    if "uploader_id" not in sql or "sender_id" not in sql or "client_id" not in sql or "designer_id" not in sql:
        fail("owner set is incomplete")
    check_classifier()
    check_reports()
    print("deletion-file-path-audit-selftest OK")


def main(argv: list[str]) -> int:
    if len(argv) == 2 and argv[1] == "--check-output":
        decision, body = evaluate_report(sys.stdin.read())
        if decision == "ok" and body is not None:
            sys.stdout.write(body)
            return 0
        if decision in {NO_CANDIDATE, AMBIGUOUS} and body is not None:
            sys.stdout.write(body)
            return 1
        print(OUTPUT_REJECTED)
        return 1
    if len(argv) == 2 and argv[1] == "--gate-status":
        code, _ignored = gate_status_code(sys.stdin.read())
        return code
    if len(argv) == 2 and argv[1] == "--sql-fixture":
        return sql_fixture()
    if len(argv) != 1:
        print("FILE_PATH_AUDIT_ARGS_REJECTED")
        return 1
    try:
        check_static()
    except SystemExit as exc:
        print(exc)
        return 1
    return 0


def sql_fixture() -> int:
    import shutil
    import tempfile

    if shutil.which("initdb") is None and not Path("/usr/lib/postgresql/16/bin/initdb").exists():
        print("FILE_PATH_AUDIT_SQL_FIXTURE_UNAVAILABLE")
        return 1
    bindir = "/usr/lib/postgresql/16/bin"
    with tempfile.TemporaryDirectory(prefix="file-path-audit-") as tmp:
        data = Path(tmp) / "data"
        log = Path(tmp) / "log"
        subprocess.run([f"{bindir}/initdb", "-D", str(data), "-A", "trust", "--username", "fixture"], check=True, capture_output=True)
        proc = subprocess.run(
            [f"{bindir}/pg_ctl", "-D", str(data), "-l", str(log), "-o", f"-p 54329 -k {tmp} -c listen_addresses=", "start"],
            check=False,
            capture_output=True,
            text=True,
        )
        if proc.returncode != 0:
            print("FILE_PATH_AUDIT_SQL_FIXTURE_UNAVAILABLE")
            return 1
        try:
            return run_sql_cases(tmp)
        finally:
            subprocess.run([f"{bindir}/pg_ctl", "-D", str(data), "stop", "-m", "immediate"], check=False, capture_output=True)


def psql(socket: str, statement: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["/usr/bin/psql", "-h", socket, "-p", "54329", "-U", "fixture", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-q", "-t", "-A", "-f", "-"],
        input=statement,
        text=True,
        capture_output=True,
        check=False,
    )


def run_sql_cases(socket: str) -> int:
    schema = """
CREATE SCHEMA storage;
CREATE TABLE storage.objects (bucket_id text, name text);
CREATE TABLE public.projects (id uuid PRIMARY KEY, client_id uuid, designer_id uuid);
CREATE TABLE public.files (
  id uuid PRIMARY KEY,
  project_id uuid,
  storage_path text,
  thumbnail_storage_path text,
  uploader_id uuid
);
CREATE TABLE public.messages (id uuid PRIMARY KEY, project_id uuid, sender_id uuid);
CREATE TABLE public.deletion_requests (id uuid PRIMARY KEY, request_kind text, user_id uuid, status text);
CREATE TABLE public.project_deletion_jobs (
  id uuid PRIMARY KEY,
  project_id uuid,
  deletion_request_id uuid,
  created_at timestamptz
);
CREATE TABLE public.admin_audit_log (
  id uuid PRIMARY KEY,
  action_type text,
  created_at timestamptz,
  target_user_id uuid,
  metadata jsonb
);
"""
    created = psql(socket, schema)
    if created.returncode != 0:
        print("FILE_PATH_AUDIT_SQL_FIXTURE_FAILED")
        return 1
    project = PROJECT
    client = CLIENT
    designer = DESIGNER
    uploader = UPLOADER
    sender = SENDER
    file_id = "66666666-6666-4666-8666-666666666666"
    other_file = "66666666-6666-4666-8666-666666666667"
    request = "77777777-7777-4777-8777-777777777777"
    client_request = "99999999-9999-4999-8999-999999999999"
    job = "88888888-8888-4888-8888-888888888888"
    outside = "88888888-8888-4888-8888-888888888889"
    audit = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    other_project = "11111111-1111-4111-8111-111111111112"
    base = f"""
INSERT INTO public.projects (id, client_id, designer_id) VALUES
  ('{project}', '{client}', '{designer}'),
  ('{other_project}', '{client}', '{designer}');
INSERT INTO public.deletion_requests (id, request_kind, user_id, status) VALUES
  ('{request}', 'designer_project', '{designer}', 'pending'),
  ('{client_request}', 'designer_client', '{client}', 'pending');
INSERT INTO public.project_deletion_jobs (id, project_id, deletion_request_id, created_at) VALUES
  ('{job}', '{project}', '{request}', timestamptz '2026-09-28 05:10:00+00'),
  ('{outside}', '{other_project}', '{request}', timestamptz '2026-09-28 04:00:00+00');
INSERT INTO public.files (id, project_id, storage_path, thumbnail_storage_path, uploader_id) VALUES
  ('{file_id}', '{project}', NULL, NULL, '{uploader}'),
  ('{other_file}', '{other_project}', 'ignored', NULL, '{uploader}');
INSERT INTO public.messages (id, project_id, sender_id) VALUES
  ('{sender}', '{project}', '{sender}');
INSERT INTO public.admin_audit_log (id, action_type, created_at, target_user_id, metadata) VALUES
  ('{audit}', 'DELETE', timestamptz '2026-09-28 05:10:00+00', '{client}',
   jsonb_build_object('source', 'deletion_request', 'kind', 'designer_client', 'requestId', '{client_request}'));
"""
    seeded = psql(socket, base)
    if seeded.returncode != 0:
        print("FILE_PATH_AUDIT_SQL_FIXTURE_FAILED")
        return 1
    audit_sql = SQL_PATH.read_text(encoding="utf-8")
    visual = (
        "value_present",
        "storage_object_key",
        "absolute_url",
        "allowed_bucket",
        "owner_prefix_match",
        "project_prefix_match",
        "leading_slash",
        "encoded_separators",
        "duplicated_bucket_or_prefix",
        "parser_accepts_for_file_deletion",
        "parser_accepts_for_project_deletion",
        "parser_accepts_for_user_archive",
        "corresponding_storage_object_exists",
    )

    def quote(value: str | None) -> str:
        if value is None:
            return "NULL"
        return "'" + value.replace("'", "''") + "'"

    def run_case(raw: str | None, objects: set[tuple[str, str]], thumb: str | None = None) -> dict[str, str] | str:
        object_sql = "TRUNCATE storage.objects; "
        if objects:
            rows = ", ".join("('" + bucket.replace("'", "''") + "', '" + name.replace("'", "''") + "')" for bucket, name in sorted(objects))
            object_sql = "TRUNCATE storage.objects; INSERT INTO storage.objects (bucket_id, name) VALUES " + rows + "; "
        statement = (
            object_sql
            + "UPDATE public.files SET storage_path = "
            + quote(raw)
            + ", thumbnail_storage_path = "
            + quote(thumb)
            + f" WHERE id = '{file_id}';"
        )
        prepared = psql(socket, statement)
        if prepared.returncode != 0:
            return "FILE_PATH_AUDIT_SQL_FIXTURE_FAILED"
        ran = psql(socket, audit_sql)
        if ran.returncode != 0:
            return "FILE_PATH_AUDIT_SQL_FIXTURE_FAILED"
        if any(token in ran.stdout for token in (project, client, designer, uploader, sender, file_id, GOOD)):
            return "FILE_PATH_AUDIT_SQL_FIXTURE_LEAK"
        decision, body = evaluate_report(ran.stdout)
        if decision != "ok" or body is None:
            return "FILE_PATH_AUDIT_SQL_FIXTURE_FAILED"
        parsed = parse_report(body)
        if parsed is None:
            return "FILE_PATH_AUDIT_SQL_FIXTURE_FAILED"
        return parsed

    for case, raw, _expected, objects in hand_cases():
        got = run_case(raw, objects)
        if isinstance(got, str):
            print(got)
            return 1
        model = classify(raw, objects)
        thumb_model = classify(None)
        if got["file_matches_project_request"] != "1" or got["file_matches_client_user"] != "1":
            print("FILE_PATH_AUDIT_SQL_FIXTURE_FAILED")
            return 1
        for field in visual:
            if got[f"original_{field}"] != model[field] or got[f"thumb_{field}"] != thumb_model[field]:
                print("FILE_PATH_AUDIT_SQL_FIXTURE_FAILED")
                return 1
        _ = case
    thumb_raw = "/" + GOOD
    got = run_case(GOOD, {("project-files", GOOD)}, thumb_raw)
    if isinstance(got, str):
        print(got)
        return 1
    original = classify(GOOD, {("project-files", GOOD)})
    thumb = classify(thumb_raw, {("project-files", GOOD)})
    for field in visual:
        if got[f"original_{field}"] != original[field] or got[f"thumb_{field}"] != thumb[field]:
            print("FILE_PATH_AUDIT_SQL_FIXTURE_FAILED")
            return 1

    def expect_code(statement: str, code: str) -> bool:
        changed = psql(socket, statement)
        if changed.returncode != 0:
            return False
        ran = psql(socket, audit_sql)
        if ran.returncode != 0:
            return False
        if any(token in ran.stdout for token in (project, client, designer, uploader, file_id)):
            return False
        decision, body = evaluate_report(ran.stdout)
        if code == "ok":
            return decision == "ok" and body is not None
        return decision == code and body == code + "\n"

    if not expect_code(f"UPDATE public.files SET project_id = '{other_project}' WHERE id = '{file_id}';", NO_CANDIDATE):
        print("FILE_PATH_AUDIT_SQL_FIXTURE_FAILED")
        return 1
    if not expect_code(
        f"UPDATE public.files SET project_id = '{project}' WHERE id = '{file_id}'; "
        f"INSERT INTO public.files (id, project_id, uploader_id) VALUES ('77777777-7777-4777-8777-777777777771', '{project}', '{uploader}');",
        AMBIGUOUS,
    ):
        print("FILE_PATH_AUDIT_SQL_FIXTURE_FAILED")
        return 1
    if not expect_code(
        "DELETE FROM public.files WHERE id = '77777777-7777-4777-8777-777777777771'; "
        f"UPDATE public.project_deletion_jobs SET created_at = timestamptz '2026-09-28 06:30:00+00' WHERE id = '{job}';",
        NO_CANDIDATE,
    ):
        print("FILE_PATH_AUDIT_SQL_FIXTURE_FAILED")
        return 1
    if not expect_code(
        f"UPDATE public.project_deletion_jobs SET created_at = timestamptz '2026-09-28 05:00:00+00' WHERE id = '{job}';",
        "ok",
    ):
        print("FILE_PATH_AUDIT_SQL_FIXTURE_FAILED")
        return 1
    if not expect_code(
        f"INSERT INTO public.project_deletion_jobs (id, project_id, deletion_request_id, created_at) "
        f"VALUES ('88888888-8888-4888-8888-888888888887', '{project}', '{request}', timestamptz '2026-09-28 05:20:00+00');",
        AMBIGUOUS,
    ):
        print("FILE_PATH_AUDIT_SQL_FIXTURE_FAILED")
        return 1
    if not expect_code(
        "DELETE FROM public.project_deletion_jobs WHERE id = '88888888-8888-4888-8888-888888888887'; "
        "UPDATE public.admin_audit_log SET target_user_id = '55555555-5555-4555-8555-555555555550'; "
        "UPDATE public.deletion_requests SET user_id = '55555555-5555-4555-8555-555555555550' "
        f"WHERE id = '{client_request}';",
        "ok",
    ):
        print("FILE_PATH_AUDIT_SQL_FIXTURE_FAILED")
        return 1
    ran = psql(socket, audit_sql)
    parsed = parse_report(ran.stdout)
    if ran.returncode != 0 or parsed is None or parsed["file_matches_client_user"] != "0" or parsed["file_matches_project_request"] != "1":
        print("FILE_PATH_AUDIT_SQL_FIXTURE_FAILED")
        return 1
    print("deletion-file-path-audit-sql-fixture OK")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
