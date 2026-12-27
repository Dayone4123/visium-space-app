#!/usr/bin/env python3
"""Register and verify the Telegram webhook without logging secrets."""

from __future__ import annotations
import json
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from typing import Any
from urllib.parse import urlparse

ATTEMPTS = 4
TIMEOUT = 12
BACKOFF = (1, 2, 4)
STALE_ERROR_AFTER_SECONDS = 24 * 60 * 60
WEBHOOK_URL = "https://api.vizium-space.ru/functions/v1/telegram-webhook"


class ConfigError(Exception):
    pass


class TelegramError(Exception):
    def __init__(self, message: str, retryable: bool) -> None:
        super().__init__(message)
        self.retryable = retryable


def run(*args: str) -> str:
    return subprocess.check_output(args, text=True).strip()


def container_env(container: str, name: str) -> str:
    try:
        return run("docker", "exec", container, "printenv", name)
    except subprocess.CalledProcessError:
        return ""


def outbound_enabled(raw: str) -> bool:
    return raw == "on"


def require_bot_token(value: str) -> str:
    if not value:
        raise ConfigError("TELEGRAM_BOT_TOKEN is missing in Edge Functions")
    return value


def require_webhook_secret(value: str) -> str:
    if not value:
        raise ConfigError("TELEGRAM_WEBHOOK_SECRET is missing in Edge Functions")
    return value


def validate_api_base(value: str) -> str:
    base = value.rstrip("/")
    parsed = urlparse(base)
    if (parsed.scheme != "https" or not parsed.hostname or parsed.username
            or parsed.password or parsed.query or parsed.fragment):
        raise ConfigError("TELEGRAM_API_BASE must be an HTTPS URL without credentials or query")
    return base


def request(api_base: str, token: str, method: str, payload: dict[str, Any], open_url=urllib.request.urlopen) -> dict[str, Any]:
    req = urllib.request.Request(
        f"{api_base}/bot{token}/{method}",
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with open_url(req, timeout=TIMEOUT) as response:
            result = json.loads(response.read())
    except urllib.error.HTTPError as error:
        raise TelegramError(f"{method}: HTTP {error.code}", error.code == 429 or 500 <= error.code < 600) from None
    except (TimeoutError, socket.timeout, urllib.error.URLError, ConnectionError, OSError) as error:
        raise TelegramError(f"{method}: network error ({type(error).__name__})", True) from None
    except (json.JSONDecodeError, UnicodeDecodeError) as error:
        raise TelegramError(f"{method}: invalid JSON response", True) from None
    if not isinstance(result, dict):
        raise TelegramError(f"{method}: invalid response shape", True)
    if not result.get("ok"):
        code = result.get("error_code")
        description = "Telegram API returned ok=false"
        raise TelegramError(f"{method}: {description}", code == 429 or isinstance(code, int) and 500 <= code < 600)
    return result


def is_non_negative_int(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and value >= 0


def webhook_info(api_base: str, token: str, open_url) -> dict[str, Any]:
    info = request(api_base, token, "getWebhookInfo", {}, open_url).get("result")
    if not isinstance(info, dict):
        raise TelegramError("getWebhookInfo: missing result", True)
    return info


def classify_webhook(info: dict[str, Any], now: float) -> str:
    url = info.get("url")
    if not isinstance(url, str):
        raise TelegramError("getWebhookInfo: webhook URL is invalid", False)
    pending = info.get("pending_update_count")
    if not is_non_negative_int(pending):
        raise TelegramError("getWebhookInfo: pending_update_count is invalid", False)
    raw_message = info.get("last_error_message")
    if raw_message is None:
        message = ""
    elif isinstance(raw_message, str):
        message = raw_message.strip()
    else:
        raise TelegramError("getWebhookInfo: last_error_message is invalid", False)
    raw_date = info.get("last_error_date")
    if message:
        if not is_non_negative_int(raw_date):
            raise TelegramError("getWebhookInfo: last_error_date is invalid", False)
    elif raw_date is not None:
        raise TelegramError("getWebhookInfo: last_error_date is invalid", False)
    if url != WEBHOOK_URL:
        return "register"
    if pending > 0:
        return "queue"
    if message and is_non_negative_int(raw_date):
        if now - raw_date > STALE_ERROR_AFTER_SECONDS:
            return "stale"
        return "fresh"
    return "healthy"


def stale_notice(info: dict[str, Any]) -> str:
    when = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(info["last_error_date"]))
    return f"Telegram webhook verified; historical delivery error older than 24h ({when})"


def register(api_base: str, token: str, secret: str, open_url=urllib.request.urlopen, sleep=time.sleep, now=time.time) -> None:
    last_error: TelegramError | None = None
    registration_attempted = False
    for attempt in range(1, ATTEMPTS + 1):
        print(f"Telegram webhook attempt {attempt}/{ATTEMPTS}")
        try:
            info = webhook_info(api_base, token, open_url)
            outcome = classify_webhook(info, now())
            if outcome == "register":
                if registration_attempted:
                    raise TelegramError("getWebhookInfo: webhook URL does not match production", False)
                registration_attempted = True
                request(api_base, token, "setWebhook", {
                    "url": WEBHOOK_URL,
                    "secret_token": secret,
                    "drop_pending_updates": False,
                }, open_url)
                info = webhook_info(api_base, token, open_url)
                outcome = classify_webhook(info, now())
                if outcome == "register":
                    raise TelegramError("getWebhookInfo: webhook URL does not match production", False)
            if outcome == "healthy":
                print("Telegram webhook registered and verified")
                return
            if outcome == "stale":
                print(stale_notice(info))
                return
            if outcome == "queue":
                raise TelegramError(
                    f"getWebhookInfo: pending updates remain: {info['pending_update_count']}",
                    True,
                )
            raise TelegramError("getWebhookInfo: Telegram reports delivery error", True)
        except TelegramError as error:
            last_error = error
            print(f"Telegram webhook attempt {attempt} failed: {error}", file=sys.stderr)
            if not error.retryable or attempt == ATTEMPTS:
                break
            delay = BACKOFF[attempt - 1]
            print(f"Retrying Telegram webhook in {delay}s", file=sys.stderr)
            sleep(delay)
    raise last_error or TelegramError("Telegram webhook registration failed", False)


def self_test() -> None:
    import importlib.util
    from pathlib import Path
    path = Path(__file__).with_name("vps-register-telegram-webhook-selftest.py")
    spec = importlib.util.spec_from_file_location("vizium_telegram_webhook_selftest", path)
    if spec is None or spec.loader is None:
        print("Telegram webhook self-test is missing", file=sys.stderr)
        raise SystemExit(2)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    module.self_test()


def main() -> int:
    if sys.argv[1:] == ["--self-test"]:
        self_test()
        return 0
    try:
        names = run("docker", "ps", "--format", "{{.Names}}").splitlines()
        container = next((n for n in names if "edge-functions" in n or n in {"functions", "supabase-functions"}), "")
        if not container:
            raise ConfigError("Edge Functions container not found")
        if not outbound_enabled(container_env(container, "TELEGRAM_OUTBOUND")):
            print("telegram outbound paused; webhook registration skipped")
            return 0
        token = require_bot_token(container_env(container, "TELEGRAM_BOT_TOKEN"))
        secret = require_webhook_secret(container_env(container, "TELEGRAM_WEBHOOK_SECRET"))
        api_base = validate_api_base(container_env(container, "TELEGRAM_API_BASE") or "https://api.telegram.org")
        register(api_base, token, secret)
        return 0
    except ConfigError as error:
        print(f"Telegram webhook configuration error: {error}", file=sys.stderr)
        return 2
    except TelegramError as error:
        print(f"Telegram webhook registration failed after at most {ATTEMPTS} attempts: {error}", file=sys.stderr)
        return 1
    except (subprocess.SubprocessError, OSError) as error:
        print(f"Telegram webhook local error: {type(error).__name__}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
