#!/usr/bin/env python3
"""Read Edge Runtime TELEGRAM_OUTBOUND without printing it or calling Telegram.

The value is the live container environment, which is what Deno.env.get sees.
Only the exact characters on are active. Absence and every other string stay paused.
"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

ENV_NAME = "TELEGRAM_OUTBOUND"
ACTIVE = "TELEGRAM_OUTBOUND_ACTIVE_OK"
ACTIVE_BLOCKED = "TELEGRAM_OUTBOUND_ACTIVE_BLOCKED"
PAUSED = "TELEGRAM_OUTBOUND_PAUSED_OK"
UNREADABLE = "TELEGRAM_OUTBOUND_UNREADABLE"


def classify(raw: str | None) -> str:
    if raw is None:
        return "unreadable"
    if raw == "on":
        return "active"
    return "paused"


def printenv_value(stdout: str, returncode: int, stderr: str) -> str | None:
    """Interpret printenv output. Drop only the trailing newline printenv adds."""
    if returncode == 0:
        if stdout.endswith("\n"):
            stdout = stdout[:-1]
        return stdout
    if returncode == 1 and stdout == "" and stderr.strip() == "":
        return ""
    return None


def edge_container(names: list[str]) -> str:
    for name in names:
        if "edge-functions" in name or name in {"functions", "supabase-functions"}:
            return name
    return ""


def status_line(kind: str, allow_active: bool = False) -> tuple[str, int]:
    if kind == "active":
        return (ACTIVE, 0) if allow_active else (ACTIVE_BLOCKED, 1)
    if kind == "unreadable":
        return UNREADABLE, 1
    return PAUSED, 0


def assert_workflow_order(text: str) -> None:
    def at(label: str) -> int:
        needle = f"- name: {label}"
        pos = text.find(needle)
        if pos < 0:
            raise AssertionError(f"missing step {label}")
        return pos

    pre = at("Telegram outbound preflight")
    post = at("Telegram outbound postcheck")
    build = at("Build frontend")
    sql = at("Apply SQL migrations")
    edge = at("Sync edge functions (CORS allow-list + shared)")
    ui = at("Publish UI after backend is ready")
    runtime = at("Apply Edge Functions runtime configuration")
    if not (pre < build and pre < sql and pre < edge and pre < ui):
        raise AssertionError("preflight is after a production change or HTTP step")
    if not (edge < runtime < post < ui):
        raise AssertionError("postcheck is not after the Edge runtime apply and before UI")
    runtime_body = text[runtime:text.find("\n      - name:", runtime + 1)]
    if "scripts/vps-apply-functions-gotrue.py" not in runtime_body:
        raise AssertionError("Edge runtime step does not recreate functions")
    pre_body = text[pre:text.find("\n      - name:", pre + 1)]
    post_body = text[post:text.find("\n      - name:", post + 1)]
    for body, label in ((pre_body, "preflight"), (post_body, "postcheck")):
        if "printenv" in body or "echo $" in body:
            raise AssertionError(f"{label} shell can print the Edge environment")
        if "scripts/vps-telegram-outbound-gate.py" not in body or "--allow-active" in body:
            raise AssertionError(f"{label} does not run the Edge environment gate")
    if "api.telegram.org" in pre_body or "api.telegram.org" in post_body:
        raise AssertionError("outbound gate step calls Telegram")
    if "Register and verify Telegram webhook" in text:
        raise AssertionError("paused deploy must not register a Telegram webhook")


def self_test() -> None:
    paused = ("", "off", "true", "1", "ON", "On", " on", "on ", " on ", "\ton", "on\n")
    for raw in paused:
        if classify(raw) != "paused":
            raise AssertionError("non-exact value must stay paused")
    if classify("on") != "active":
        raise AssertionError("exact on must block the deploy")
    if classify(None) != "unreadable":
        raise AssertionError("unreadable environment must not be treated as paused")
    if printenv_value("on\n", 0, "") != "on":
        raise AssertionError("printenv newline was not removed")
    if printenv_value("on \n", 0, "") != "on ":
        raise AssertionError("surrounding spaces were trimmed")
    if printenv_value("ON\n", 0, "") != "ON":
        raise AssertionError("case was folded")
    if printenv_value("", 1, "") != "":
        raise AssertionError("unset printenv must be absence, not a failure")
    if printenv_value("", 1, "No such container") is not None:
        raise AssertionError("docker failure must stay unreadable")

    secret = "not-the-allow-value"
    line, code = status_line(classify(secret))
    if line != PAUSED or code != 0 or secret in line:
        raise AssertionError("paused status leaked the environment value")
    line, code = status_line(classify("on"))
    if line != ACTIVE_BLOCKED or code != 1 or line.strip() != ACTIVE_BLOCKED:
        raise AssertionError("active status is not blocked by default")
    line, code = status_line(classify("on"), allow_active=True)
    if line != ACTIVE or code != 0 or line.strip() != ACTIVE:
        raise AssertionError("explicit active mode is not accepted")

    workflow = Path(__file__).resolve().parents[1].joinpath(".github/workflows/deploy-ui.yml").read_text(encoding="utf-8")
    assert_workflow_order(workflow)
    source = Path(__file__).read_text(encoding="utf-8")
    runtime = source.split("def assert_workflow_order", 1)[0]
    if "urllib" in runtime or "import requests" in runtime or "urlopen" in runtime or "api.telegram.org" in runtime:
        raise AssertionError("outbound gate can call Telegram")
    print("telegram-outbound-gate-selftest OK")


def main() -> int:
    if sys.argv[1:] == ["--self-test"]:
        self_test()
        return 0
    allow_active = sys.argv[1:] == ["--allow-active"]
    if sys.argv[1:] and not allow_active:
        print("usage: vps-telegram-outbound-gate.py [--self-test|--allow-active]", file=sys.stderr)
        return 2
    try:
        names = subprocess.check_output(["docker", "ps", "--format", "{{.Names}}"], text=True).splitlines()
    except (subprocess.CalledProcessError, OSError):
        print(UNREADABLE)
        return 1
    container = edge_container(names)
    if not container:
        print(UNREADABLE)
        return 1
    try:
        proc = subprocess.run(
            ["docker", "exec", container, "printenv", ENV_NAME],
            check=False,
            capture_output=True,
            text=True,
        )
    except OSError:
        print(UNREADABLE)
        return 1
    raw = printenv_value(proc.stdout, proc.returncode, proc.stderr)
    line, code = status_line(classify(raw), allow_active=allow_active)
    print(line)
    return code


if __name__ == "__main__":
    raise SystemExit(main())
