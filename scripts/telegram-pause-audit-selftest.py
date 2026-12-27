#!/usr/bin/env python3
"""Static checks for the fixed Telegram pause audit. Does not contact production."""

from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WORKFLOW = ROOT / ".github/workflows/telegram-pause-audit.yml"
SQL = ROOT / "scripts/telegram-pause-audit.sql"
SHELL = ROOT / "scripts/telegram-pause-audit.sh"
MUTATING = (
    ROOT / ".github/workflows/deploy-ui.yml",
    ROOT / ".github/workflows/program10-ops.yml",
    ROOT / ".github/workflows/db-backup.yml",
    ROOT / ".github/workflows/apply-clamav.yml",
    ROOT / ".github/workflows/apply-rls-lock.yml",
    ROOT / ".github/workflows/backup-systemd-setup.yml",
)

SYNTHETIC_UUIDS = {
    "00000000-0000-4000-8000-0000000000a1",
    "00000000-0000-4000-8000-0000000000a2",
    "00000000-0000-4000-8000-0000000000a3",
}

FORBIDDEN = (
    "api.telegram.org",
    "setWebhook",
    "getWebhookInfo",
    "sendMessage",
    "smtp",
    "curl ",
    "wget ",
    "net.http",
    "dblink",
    "vps-register-telegram-webhook",
    "notify-",
    "printenv",
    "set_config",
    "request.jwt",
    "secrets.",
    "github.event",
    "${{",
    "eval ",
    "upload-artifact",
    "id-token:",
    "actions: write",
    "contents: write",
)


def fail(message: str) -> None:
    raise SystemExit(f"telegram-pause-audit-selftest: {message}")


def assert_shared_concurrency(text: str, label: str) -> None:
    if "group: vizium-production-change" not in text:
        fail(f"{label} is outside the production concurrency group")
    if "cancel-in-progress: false" not in text or "cancel-in-progress: true" in text:
        fail(f"{label} can cancel a running production workflow")


def assert_workflow(text: str) -> None:
    if re.search(r"(?m)^on:\n(?:[ \t]+#.+\n)*[ \t]+workflow_dispatch:\n\npermissions:", text) is None:
        fail("workflow must be workflow_dispatch only")
    for banned in ("inputs:", "push:", "pull_request:", "schedule:", "workflow_call:", "workflow_run:", "always()"):
        if banned in text:
            fail(f"workflow contains {banned}")
    if "contents: read" not in text:
        fail("workflow permissions are not contents: read")
    if "runs-on: [self-hosted, linux]" not in text:
        fail("workflow must use the self-hosted runner")
    if "persist-credentials: false" not in text:
        fail("checkout must not persist credentials")
    assert_shared_concurrency(text, "audit workflow")
    reject_at = text.find("- name: Reject unless main")
    checkout_at = text.find("- name: Checkout")
    script_at = text.find("run: bash scripts/telegram-pause-audit.sh")
    if reject_at < 0 or not (0 <= reject_at < checkout_at < script_at):
        fail("ref check must be the first step")
    reject = text[reject_at:checkout_at]
    if "if: github.ref != 'refs/heads/main'" not in reject:
        fail("non-main ref is not rejected")
    if any(token in reject for token in ("docker", "psql", "python", "$", "eval")):
        fail("ref rejection contacts the server or interpolates input")
    if text.count("if: github.ref == 'refs/heads/main'") != 2:
        fail("checkout and audit must both require main")
    if text.count("run: bash scripts/telegram-pause-audit.sh") != 1:
        fail("workflow must call only the fixed audit script")
    if "psql" in text or "python3" in text or "docker" in text:
        fail("workflow must not embed SQL, the gate, or docker")
    for token in FORBIDDEN:
        if token in text:
            fail(f"workflow contains {token}")
    for path in MUTATING:
        assert_shared_concurrency(path.read_text(encoding="utf-8"), path.name)


def assert_shell(text: str) -> None:
    if not text.startswith("#!/usr/bin/env bash\n"):
        fail("shell must be bash")
    if "set -euo pipefail" not in text or re.search(r"(?m)^[ \t]*set[ \t]+.*-x", text):
        fail("shell tracing or error mode is wrong")
    if "eval" in text or '"$@"' in text or "$*" in text:
        fail("shell can evaluate extra commands")
    if '[ "$#" -ne 0 ]' not in text:
        fail("shell accepts extra arguments")
    ref_at = text.find('case "${GITHUB_REF-}" in')
    main_at = text.find("refs/heads/main)")
    python_at = text.find("python3 ")
    docker_at = text.find("docker ")
    if not (0 <= ref_at < main_at < python_at < docker_at):
        fail("ref check must stop before Python, Docker, and psql")
    if "python3 scripts/vps-telegram-outbound-gate.py" not in text:
        fail("shell must run the Edge pause gate")
    if '!= "TELEGRAM_OUTBOUND_PAUSED_OK"' not in text or "TELEGRAM_OUTBOUND_GATE_FAILED" not in text:
        fail("shell must stop unless the pause marker matches")
    if 'printf \'%s\\n\' "$gate_out"' in text or 'echo "$gate_out"' in text:
        fail("shell can print the gate output")
    if "docker cp scripts/telegram-pause-audit.sql supabase-db:/tmp/telegram-pause-audit.sql" not in text:
        fail("shell must copy the fixed SQL file")
    if "-f /tmp/telegram-pause-audit.sql" not in text or "-U supabase_admin" not in text:
        fail("shell must run the fixed SQL as the database admin")
    if "ON_ERROR_STOP" in text:
        fail("shell must not stop psql before the SQL file reaches ROLLBACK")
    for marker in (
        "TELEGRAM_QUEUE_AGGREGATES_OK",
        "TELEGRAM_CLAIM_PAUSED_OK",
        "TELEGRAM_ROLLBACK_OK",
        "TELEGRAM_NO_SIDE_EFFECTS_OK",
    ):
        if marker in text:
            fail(f"shell prints a result marker before SQL finishes: {marker}")
    for token in FORBIDDEN:
        if token in text:
            fail(f"shell contains {token}")


def assert_sql(text: str) -> None:
    if "COMMIT" in text.upper():
        fail("SQL must not commit")
    if text.count("BEGIN;") != 1 or text.count("ROLLBACK;") != 1:
        fail("SQL must use one explicit transaction")
    begin_at = text.find("BEGIN;")
    rollback_at = text.find("ROLLBACK;")
    off_at = text.rfind("\\set ON_ERROR_STOP off", 0, begin_at)
    if off_at < 0 or not (off_at < begin_at < rollback_at):
        fail("error path can exit before ROLLBACK")
    if text.find("claim_telegram_dispatch(") > rollback_at:
        fail("claim calls must stay inside the transaction")
    if text.find("telegram_pause_audit_failed") < rollback_at:
        fail("failure exit must follow ROLLBACK")
    if "\\i " in text or "\\gexec" in text or "\\copy" in text.lower():
        fail("SQL must not include other files or copy rows")
    for name in (
        "claim_telegram_dispatch(",
        "claim_telegram_dispatch_batch(",
        "claim_telegram_dispatch_enabled(",
        "claim_telegram_dispatch_batch_enabled(",
    ):
        if name not in text:
            fail(f"SQL must call {name}")
    if "telegram_claim_stub" not in text or "enforce_telegram_outbound_pause" not in text:
        fail("SQL must check the pause version")
    if "INSERT INTO public.telegram_dispatch_log" in text or "UPDATE public.telegram_dispatch_log" in text:
        fail("SQL must not write the live queue")
    if "DELETE FROM public.telegram_dispatch_log" in text:
        fail("SQL must not delete queue rows")
    printable = text.split("ROLLBACK;", 1)[1]
    printed = "\n".join(line for line in printable.splitlines() if "TELEGRAM_" in line)
    for banned in (
        "last_error",
        "recipient_user_id",
        "entity_id",
        "prosrc",
        "payload",
        "created_at",
        "updated_at",
        "pause_audit",
    ):
        if banned in printed:
            fail(f"printable SQL contains {banned}")
    for marker in (
        "TELEGRAM_QUEUE_TOTAL=",
        "TELEGRAM_QUEUE_STATUS ",
        "TELEGRAM_QUEUE_AGGREGATES_OK",
        "TELEGRAM_CLAIM_PAUSED_OK",
        "TELEGRAM_ROLLBACK_OK",
        "TELEGRAM_NO_SIDE_EFFECTS_OK",
    ):
        if marker not in printed:
            fail(f"SQL result marker missing: {marker}")
    if printed.find("TELEGRAM_QUEUE_AGGREGATES_OK") < printed.find("TELEGRAM_QUEUE_TOTAL="):
        fail("markers must follow the aggregate lines")
    found = set(re.findall(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", text))
    if found != SYNTHETIC_UUIDS:
        fail("SQL UUIDs are not the fixed synthetic set")
    for token in (
        "api.telegram.org",
        "setWebhook",
        "sendMessage",
        "net.http",
        "dblink",
        "set_config",
        "request.jwt",
        "smtp",
    ):
        if token in text:
            fail(f"SQL contains {token}")


def main() -> None:
    for path in (WORKFLOW, SQL, SHELL, *MUTATING):
        if not path.is_file():
            fail(f"missing {path}")
    assert_workflow(WORKFLOW.read_text(encoding="utf-8"))
    assert_shell(SHELL.read_text(encoding="utf-8"))
    assert_sql(SQL.read_text(encoding="utf-8"))
    print("telegram-pause-audit-selftest OK")


if __name__ == "__main__":
    main()
