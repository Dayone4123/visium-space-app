#!/usr/bin/env python3
"""Register the production MAX webhook without logging bot credentials."""

from __future__ import annotations

import json
import re
import ssl
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

API_URL = "https://platform-api2.max.ru/subscriptions"
COMMANDS_URL = "https://platform-api2.max.ru/me/commands"
WEBHOOK_URL = "https://api.vizium-space.ru/functions/v1/max-webhook"
UPDATE_TYPES = ["bot_started", "bot_stopped", "message_created", "message_callback"]
REPO_ROOT = Path(__file__).resolve().parents[1]
MAX_CA_FILES = (
    REPO_ROOT / "supabase/certs/russian_trusted_root_ca_pem.crt",
    REPO_ROOT / "supabase/certs/russian_trusted_sub_ca_pem.crt",
)


def run(*args: str) -> str:
    return subprocess.check_output(args, text=True).strip()


def container_env(container: str, name: str) -> str:
    try:
        return run("docker", "exec", container, "printenv", name)
    except subprocess.CalledProcessError:
        return ""


def request(method: str, token: str, payload: dict | None = None, url: str = API_URL):
    data = json.dumps(payload).encode() if payload is not None else None
    req = urllib.request.Request(
        url,
        data=data,
        headers={"Authorization": token, "Content-Type": "application/json"},
        method=method,
    )
    try:
        context = ssl.create_default_context()
        for certificate in MAX_CA_FILES:
            context.load_verify_locations(cafile=certificate)
        with urllib.request.urlopen(req, timeout=15, context=context) as response:
            return json.loads(response.read())
    except urllib.error.HTTPError as error:
        raise RuntimeError(f"MAX API HTTP {error.code}") from None
    except (OSError, ValueError, json.JSONDecodeError) as error:
        raise RuntimeError(f"MAX API unavailable ({type(error).__name__})") from None


def subscription_matches(item: object) -> bool:
    if not isinstance(item, dict) or item.get("url") != WEBHOOK_URL:
        return False
    kinds = item.get("update_types")
    return isinstance(kinds, list) and set(kinds) == set(UPDATE_TYPES)


def main() -> int:
    try:
        names = run("docker", "ps", "--format", "{{.Names}}").splitlines()
        container = next((name for name in names if "edge-functions" in name or name in {"functions", "supabase-functions"}), "")
        if not container:
            raise RuntimeError("Edge Functions container not found")
        token = container_env(container, "MAX_BOT_TOKEN")
        secret = container_env(container, "MAX_WEBHOOK_SECRET")
        if not token and not secret:
            print("MAX webhook configuration absent; registration skipped")
            return 0
        if not token:
            raise RuntimeError("MAX_BOT_TOKEN is missing")
        if not re.fullmatch(r"[A-Za-z0-9_-]{5,256}", secret):
            raise RuntimeError("MAX_WEBHOOK_SECRET is missing or invalid")

        current = request("GET", token)
        subscriptions = current if isinstance(current, list) else current.get("subscriptions", []) if isinstance(current, dict) else []
        if not any(subscription_matches(item) for item in subscriptions):
            result = request("POST", token, {
                "url": WEBHOOK_URL,
                "update_types": UPDATE_TYPES,
                "secret": secret,
            })
            if not isinstance(result, dict) or result.get("success") is not True:
                raise RuntimeError("MAX API did not confirm webhook registration")
        request("PATCH", token, {
            "commands": [
                {"name": "instruction", "description": "Как пользоваться ботом ВИЗИУМ"},
                {"name": "notifications", "description": "Настроить категории уведомлений"},
                {"name": "support", "description": "Написать в поддержку ВИЗИУМ"},
                {"name": "help", "description": "Как работают уведомления и поддержка"},
            ],
        }, COMMANDS_URL)
        print("MAX webhook registered and verified")
        return 0
    except (RuntimeError, subprocess.SubprocessError, OSError) as error:
        print(f"MAX webhook registration failed: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
