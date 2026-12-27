#!/usr/bin/env python3
"""Install MAX credentials on the VPS without printing or committing them."""

from __future__ import annotations

import argparse
import getpass
import os
import re
import secrets
import subprocess
import sys
from pathlib import Path

ENV_FILE = Path("/root/supabase/docker/.env")
BOT_USERNAME = "se14531948_bot"


def encode_value(value: str) -> str:
    if re.fullmatch(r"[A-Za-z0-9._:-]+", value):
        return value
    if "'" in value or any(char in value for char in "\r\n\0"):
        raise ValueError("environment value contains unsupported characters")
    return f"'{value}'"


def set_value(text: str, key: str, value: str) -> str:
    line = f"{key}={encode_value(value)}"
    pattern = re.compile(rf"^{re.escape(key)}=.*$", re.MULTILINE)
    if pattern.search(text):
        return pattern.sub(line, text)
    return text.rstrip("\n") + "\n" + line + "\n"


def current_value(text: str, key: str) -> str:
    match = re.search(rf"^{re.escape(key)}=(.*)$", text, re.MULTILINE)
    value = match.group(1).strip() if match else ""
    if len(value) >= 2 and value[0] == value[-1] == "'":
        return value[1:-1]
    return value


def apply_runtime(repo: Path) -> None:
    subprocess.run([sys.executable, str(repo / "scripts/vps-apply-functions-gotrue.py")], check=True)
    subprocess.run([sys.executable, str(repo / "scripts/vps-register-max-webhook.py")], check=True)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--enable-outbound", action="store_true", help="enable MAX delivery after a control test")
    mode.add_argument("--pause-outbound", action="store_true", help="pause MAX delivery without removing the binding")
    parser.add_argument("--token-stdin", action="store_true", help=argparse.SUPPRESS)
    args = parser.parse_args()

    repo = Path(__file__).resolve().parent.parent
    if not ENV_FILE.exists():
        raise SystemExit(f"Supabase environment file not found: {ENV_FILE}")

    text = ENV_FILE.read_text(encoding="utf-8")
    token = current_value(text, "MAX_BOT_TOKEN")
    secret = current_value(text, "MAX_WEBHOOK_SECRET")

    if not args.enable_outbound and not args.pause_outbound:
        token = (sys.stdin.readline() if args.token_stdin else getpass.getpass("MAX bot token (input is hidden): ")).strip()
        if not 10 <= len(token) <= 2048 or any(char.isspace() or ord(char) < 33 for char in token) or "'" in token:
            raise SystemExit("MAX token format is invalid")
        secret = secrets.token_urlsafe(32)
        outbound = "off"
    else:
        if not token or not secret:
            raise SystemExit("Configure MAX credentials before changing outbound mode")
        outbound = "on" if args.enable_outbound else "off"

    updated = text
    for key, value in (
        ("MAX_BOT_TOKEN", token),
        ("MAX_WEBHOOK_SECRET", secret),
        ("MAX_BOT_USERNAME", BOT_USERNAME),
        ("MAX_OUTBOUND", outbound),
    ):
        updated = set_value(updated, key, value)

    temp = ENV_FILE.with_name(".env.max.tmp")
    old_mode = ENV_FILE.stat().st_mode & 0o777
    temp.write_text(updated, encoding="utf-8")
    os.chmod(temp, old_mode or 0o600)
    temp.replace(ENV_FILE)

    apply_runtime(repo)
    print(f"MAX configured; outbound={outbound}. Credentials were not printed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
