#!/usr/bin/env python3
"""Static checks for the read-only orphan-prefix discover. Does not contact production."""

from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WORKFLOW = ROOT / ".github/workflows/deletion-archive-orphan-discover.yml"
SQL = ROOT / "scripts/deletion-archive-orphan-discover.sql"
SHELL = ROOT / "scripts/deletion-archive-orphan-discover.sh"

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
)


def fail(message: str) -> None:
    raise SystemExit(f"deletion-archive-orphan-discover-selftest: {message}")


def main() -> None:
    workflow = WORKFLOW.read_text(encoding="utf-8")
    sql = SQL.read_text(encoding="utf-8")
    shell = SHELL.read_text(encoding="utf-8")
    if re.search(r"(?m)^on:\n(?:[ \t]+#.+\n)*[ \t]+workflow_dispatch:\n\npermissions:", workflow) is None:
        fail("workflow must be workflow_dispatch only")
    for banned in ("inputs:", "push:", "pull_request:", "schedule:", "workflow_call:"):
        if banned in workflow:
            fail(f"workflow contains {banned}")
    if "contents: read" not in workflow or "runs-on: [self-hosted, linux]" not in workflow:
        fail("workflow permissions or runner changed")
    if "group: vizium-production-change" not in workflow or "cancel-in-progress: false" not in workflow:
        fail("workflow is outside the production concurrency group")
    if "cancel-in-progress: true" in workflow:
        fail("workflow can cancel a running production change")
    reject_at = workflow.find("- name: Reject unless main")
    checkout_at = workflow.find("- name: Checkout")
    script_at = workflow.find("run: bash scripts/deletion-archive-orphan-discover.sh")
    if not (0 <= reject_at < checkout_at < script_at):
        fail("ref check must be the first step")
    if "persist-credentials: false" not in workflow:
        fail("checkout persists credentials")
    if workflow.count("if: github.ref == 'refs/heads/main'") != 2:
        fail("checkout and discover must both require main")
    for token in FORBIDDEN:
        if token in workflow or token in shell or token in sql:
            fail(f"discover contains {token}")
    if not shell.startswith("#!/usr/bin/env bash\n") or "set -euo pipefail" not in shell:
        fail("shell mode is wrong")
    if re.search(r"(?m)^[ \t]*set[ \t]+.*-x", shell) or "eval" in shell or '"$@"' in shell:
        fail("shell can trace or evaluate extra commands")
    if '[ "$#" -ne 0 ]' not in shell:
        fail("shell accepts extra arguments")
    ref_at = shell.find('case "${GITHUB_REF-}" in')
    main_at = shell.find("refs/heads/main)")
    python_at = shell.find("python3 ")
    docker_at = shell.find("docker ")
    if not (0 <= ref_at < main_at < python_at < docker_at):
        fail("ref check must stop before Python and Docker")
    if "python3 scripts/vps-telegram-outbound-gate.py" not in shell:
        fail("discover does not check the Telegram pause")
    if '!= "TELEGRAM_OUTBOUND_PAUSED_OK"' not in shell or "ORPHAN_DISCOVER_OUTPUT_REJECTED" not in shell:
        fail("discover can print an unexpected result")
    if re.search(r"(?i)\b(delete|update|insert|truncate|drop|alter|grant|revoke)\b", sql):
        fail("sql is not read-only")
    if "storage.objects" not in sql or "public.deletion_archives" not in sql:
        fail("sql does not compare archive objects with archive rows")
    final = sql.lower().rfind("select")
    tail = sql[final:]
    if re.search(r"(?i)objects\.name", tail) or "ORPHAN_PREFIX_COUNT=" not in tail:
        fail("sql result is not a single count line")
    if "ORPHAN_PREFIX_COUNT=" not in sql or "ORPHAN_OBJECT_COUNT=" not in sql:
        fail("sql does not print counts")
    print("deletion-archive-orphan-discover-selftest OK")


if __name__ == "__main__":
    main()
