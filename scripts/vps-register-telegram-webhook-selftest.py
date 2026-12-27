#!/usr/bin/env python3
"""In-memory checks for the Telegram webhook registrar. No network and no secrets."""

from __future__ import annotations
import importlib.util
import io
import json
import subprocess
import time
import traceback
import urllib.error
import urllib.request
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from typing import Any


def load_registrar() -> Any:
    real_urlopen = urllib.request.urlopen
    real_check_output = subprocess.check_output

    def network_forbidden(*_args: object, **_kwargs: object) -> None:
        raise AssertionError("import attempted a network call")

    def process_forbidden(*_args: object, **_kwargs: object) -> None:
        raise AssertionError("import attempted to read a secret or start a process")

    urllib.request.urlopen = network_forbidden
    subprocess.check_output = process_forbidden
    try:
        path = Path(__file__).with_name("vps-register-telegram-webhook.py")
        spec = importlib.util.spec_from_file_location("vizium_telegram_webhook_registrar", path)
        if spec is None or spec.loader is None:
            raise AssertionError("registrar module is missing")
        module = importlib.util.module_from_spec(spec)
        output = io.StringIO()
        with redirect_stdout(output), redirect_stderr(output):
            spec.loader.exec_module(module)
        assert not output.getvalue(), "import must not run main or self-test"
    finally:
        urllib.request.urlopen = real_urlopen
        subprocess.check_output = real_check_output
    if module.__name__ == "__main__":
        raise AssertionError("registrar import ran as main")
    defaults = module.register.__defaults__
    if not defaults:
        raise AssertionError("register defaults missing")
    module.register.__defaults__ = (real_urlopen,) + tuple(defaults[1:])
    return module


class FakeResponse:
    def __init__(self, body: dict[str, Any]) -> None:
        self.body = body if isinstance(body, bytes) else json.dumps(body).encode()

    def __enter__(self) -> "FakeResponse":
        return self

    def __exit__(self, *_: object) -> None:
        return None

    def read(self) -> bytes:
        return self.body


def request_method(req: urllib.request.Request) -> str:
    return req.full_url.rstrip("/").rsplit("/", 1)[-1]


def assert_no_secrets(text: str) -> None:
    for marker in ("TEST_TOKEN_CANARY", "TEST_SECRET_CANARY", "::warning", "secret_token"):
        if marker in text:
            raise AssertionError("output contained a secret marker")


def run_tests() -> None:
    registrar = load_registrar()
    if registrar.outbound_enabled("on") is not True:
        raise AssertionError("exact on must allow webhook registration")
    for raw in ("", "off", "true", "1", "ON", "On", " on", "on ", " on "):
        if registrar.outbound_enabled(raw):
            raise AssertionError("non-exact outbound value must stay paused")

    def network_forbidden(*_args: object, **_kwargs: object) -> None:
        raise AssertionError("self-test attempted a network call")

    def secret_forbidden(*_args: object, **_kwargs: object) -> None:
        raise AssertionError("self-test attempted to read a secret")

    saved_urlopen = urllib.request.urlopen
    saved_defaults = registrar.register.__defaults__
    saved_run = registrar.run
    saved_container_env = registrar.container_env
    urllib.request.urlopen = network_forbidden
    registrar.run = secret_forbidden
    registrar.container_env = secret_forbidden
    registrar.register.__defaults__ = (network_forbidden,) + tuple(saved_defaults[1:])

    def scripted(events: list[Any]) -> tuple[Any, list[str]]:
        items = iter(events)
        methods: list[str] = []

        def open_url(req: urllib.request.Request, timeout: int = registrar.TIMEOUT) -> FakeResponse:
            assert timeout == 12
            methods.append(request_method(req))
            event = next(items)
            if isinstance(event, Exception):
                raise event
            return FakeResponse(event)

        return open_url, methods

    def healthy_info(**extra: Any) -> dict[str, Any]:
        result: dict[str, Any] = {"url": registrar.WEBHOOK_URL, "pending_update_count": 0}
        result.update(extra)
        return {"ok": True, "result": result}

    def call_register(open_url: Any, moment: float | None) -> None:
        registrar.register(
            "https://api.telegram.org",
            "TEST_TOKEN_CANARY",
            "TEST_SECRET_CANARY",
            open_url,
            lambda _delay: None,
            now=(lambda: moment) if moment is not None else time.time,
        )

    def run_case(events: list[Any], *, moment: float | None = None) -> tuple[list[str], str, str]:
        open_url, methods = scripted(events)
        stdout, stderr = io.StringIO(), io.StringIO()
        with redirect_stdout(stdout), redirect_stderr(stderr):
            call_register(open_url, moment)
        assert_no_secrets(stdout.getvalue() + stderr.getvalue())
        return methods, stdout.getvalue(), stderr.getvalue()

    def expect_failure(events: list[Any], *, moment: float | None = None, retryable: bool | None = None) -> tuple[list[str], Any]:
        open_url, methods = scripted(events)
        caught = None
        stdout, stderr = io.StringIO(), io.StringIO()
        with redirect_stdout(stdout), redirect_stderr(stderr):
            try:
                call_register(open_url, moment)
            except registrar.TelegramError as error:
                caught = error
        assert_no_secrets(stdout.getvalue() + stderr.getvalue() + ("" if caught is None else "".join(traceback.format_exception(caught))))
        if caught is None:
            raise AssertionError("expected TelegramError")
        if retryable is not None and caught.retryable != retryable:
            raise AssertionError("retryable flag did not match")
        return methods, caught

    try:
        current = 1_790_152_388.0
        historical = 1_789_457_207
        attempts = registrar.ATTEMPTS
        window = registrar.STALE_ERROR_AFTER_SECONDS

        methods, stdout, stderr = run_case([healthy_info()])
        assert methods == ["getWebhookInfo"], methods
        assert "registered and verified" in stdout
        assert "failed" not in stderr

        methods, stdout, stderr = run_case([
            healthy_info(last_error_date=historical, last_error_message="Connection timed out"),
        ], moment=current)
        assert methods == ["getWebhookInfo"], methods
        assert stdout.count("historical delivery error older than 24h") == 1
        assert "2026-09-15T07:26:47Z" in stdout
        assert "failed" not in stderr and "Retrying" not in stderr and "::warning" not in stdout

        methods, stdout, _stderr = run_case([
            {"ok": True, "result": {"url": "https://wrong.example/hook", "pending_update_count": 0}},
            {"ok": True},
            healthy_info(),
        ])
        assert methods == ["getWebhookInfo", "setWebhook", "getWebhookInfo"], methods
        assert methods.count("setWebhook") == 1
        assert "registered and verified" in stdout

        methods, stdout, _stderr = run_case([
            {"ok": True, "result": {"url": "", "pending_update_count": 0}},
            {"ok": True},
            healthy_info(last_error_date=historical, last_error_message="Connection timed out"),
        ], moment=current)
        assert methods == ["getWebhookInfo", "setWebhook", "getWebhookInfo"], methods
        assert methods.count("setWebhook") == 1
        assert stdout.count("historical delivery error older than 24h") == 1

        fresh = [healthy_info(last_error_date=int(current) - 60, last_error_message="Connection timed out") for _ in range(attempts)]
        methods, error = expect_failure(fresh, moment=current, retryable=True)
        assert methods == ["getWebhookInfo"] * attempts, methods
        assert "delivery error" in str(error) and "setWebhook" not in methods

        for age in (window - 1, window, -3600):
            event = healthy_info(last_error_date=int(current) - age, last_error_message="Connection timed out")
            methods, error = expect_failure([event] * attempts, moment=current, retryable=True)
            assert methods == ["getWebhookInfo"] * attempts and "delivery error" in str(error)

        queued = [healthy_info(pending_update_count=2, last_error_date=historical, last_error_message="Connection timed out") for _ in range(attempts)]
        methods, error = expect_failure(queued, moment=current, retryable=True)
        assert methods == ["getWebhookInfo"] * attempts, methods
        assert "pending updates" in str(error) and "setWebhook" not in methods

        just_stale, stdout, stderr = run_case([
            healthy_info(last_error_date=int(current) - window - 1, last_error_message="Connection timed out"),
        ], moment=current)
        assert just_stale == ["getWebhookInfo"]
        assert stdout.count("historical delivery error older than 24h") == 1
        assert "failed" not in stderr

        recovered = [
            healthy_info(last_error_date=int(current) - 60, last_error_message="Connection timed out"),
            healthy_info(),
        ]
        methods, stdout, stderr = run_case(recovered, moment=current)
        assert methods == ["getWebhookInfo", "getWebhookInfo"], methods
        assert "registered and verified" in stdout and "failed" in stderr

        methods, error = expect_failure([TimeoutError("simulated") for _ in range(attempts)], retryable=True)
        assert methods == ["getWebhookInfo"] * attempts and error.retryable

        methods, error = expect_failure([
            urllib.error.HTTPError("https://redacted.invalid", 503, "Unavailable", {}, None) for _ in range(attempts)
        ], retryable=True)
        assert methods == ["getWebhookInfo"] * attempts and error.retryable

        methods, error = expect_failure([
            {"ok": False, "error_code": 401, "description": "Unauthorized"},
        ], retryable=False)
        assert methods == ["getWebhookInfo"] and not error.retryable

        methods, error = expect_failure([
            {"ok": True, "result": {"url": registrar.WEBHOOK_URL}},
        ], retryable=False)
        assert methods == ["getWebhookInfo"] and not error.retryable and "setWebhook" not in methods

        methods, error = expect_failure([
            {"ok": True, "result": {"url": "https://wrong.example/hook", "pending_update_count": 0}},
            {"ok": True},
            {"ok": True, "result": {"url": "https://wrong.example/hook", "pending_update_count": 0}},
        ], retryable=False)
        assert methods == ["getWebhookInfo", "setWebhook", "getWebhookInfo"], methods
        assert methods.count("setWebhook") == 1 and "does not match" in str(error)

        calls = 0

        def transient(req: urllib.request.Request, timeout: int = registrar.TIMEOUT) -> FakeResponse:
            del req, timeout
            nonlocal calls
            calls += 1
            if calls == 1:
                raise TimeoutError("simulated")
            return FakeResponse(healthy_info())

        with redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()):
            registrar.register("https://api.telegram.org", "TEST_TOKEN_CANARY", "TEST_SECRET_CANARY", transient, lambda _delay: None)
        assert calls == 2

        methods, error = expect_failure([
            {"ok": True, "result": {"url": None, "pending_update_count": 0}},
        ], retryable=False)
        assert methods == ["getWebhookInfo"] and not error.retryable and "URL is invalid" in str(error)

        # Adversarial API text must never enter output or rendered exceptions.
        hostile = "TEST_TOKEN_CANARY TEST_SECRET_CANARY\n::warning::injected"
        for age in (60, window + 1):
            event = healthy_info(last_error_date=int(current) - age, last_error_message=hostile)
            if age <= window:
                expect_failure([event] * attempts, moment=current, retryable=True)
            else:
                run_case([event], moment=current)
        expect_failure([{"ok": False, "error_code": 401, "description": hostile}], retryable=False)
        for event in (urllib.error.URLError(hostile), TimeoutError(hostile), b"not json"):
            expect_failure([event] * attempts, retryable=True)
        for status in (400, 401, 429, 500, 503):
            retry = status == 429 or status >= 500
            event = urllib.error.HTTPError("https://invalid/TEST_TOKEN_CANARY", status, hostile, {}, None)
            expect_failure([event] * (attempts if retry else 1), retryable=retry)

        # A failed write/readback can never cause a second setWebhook.
        wrong = healthy_info(url="https://wrong.example/hook")
        for prefix in ([wrong, TimeoutError("write")], [wrong, {"ok": True}, TimeoutError("readback")]):
            methods, _error = expect_failure([*prefix, wrong], retryable=False)
            assert methods.count("setWebhook") == 1
            assert methods[-1] == "getWebhookInfo"
            methods, _out, _err = run_case([*prefix, healthy_info()])
            assert methods.count("setWebhook") == 1 and methods[-1] == "getWebhookInfo"

        # Malformed fields fail immediately, independent of historical age.
        for field, values in (
            ("url", (None, True, 1, [], {})),
            ("pending_update_count", (None, True, False, -1, 0.5, "0", [], {})),
            ("last_error_date", (None, True, False, -1, 0.5, "1", [], {})),
            ("last_error_message", (True, False, 1, [], {})),
        ):
            for value in values:
                fields = {"last_error_date": historical, "last_error_message": "error", field: value}
                methods, _error = expect_failure([healthy_info(**fields)], moment=current, retryable=False)
                assert methods == ["getWebhookInfo"]
        expect_failure([healthy_info(last_error_date=historical)], moment=current, retryable=False)
        for pending in (1, 2):
            methods, _error = expect_failure([healthy_info(pending_update_count=pending)] * attempts, retryable=True)
            assert methods == ["getWebhookInfo"] * attempts

        # Exercise main's real exit-code handling with fake Docker/config/API.
        saved_argv = registrar.sys.argv
        defaults = registrar.register.__defaults__
        try:
            registrar.sys.argv = ["registrar"]
            registrar.run = lambda *_args: "edge-functions"
            base_env = {
                "TELEGRAM_BOT_TOKEN": "TEST_TOKEN_CANARY",
                "TELEGRAM_WEBHOOK_SECRET": "TEST_SECRET_CANARY",
                "TELEGRAM_API_BASE": "https://api.telegram.org",
            }
            for flag in ("", "off", "true", "1", "ON", " on", "on ", " on "):
                opener, methods = scripted(fresh)
                delays = []
                registrar.register.__defaults__ = (opener, delays.append, lambda: current)
                registrar.container_env = lambda _container, name, flag=flag: {**base_env, "TELEGRAM_OUTBOUND": flag}.get(name, "")
                stdout, stderr = io.StringIO(), io.StringIO()
                with redirect_stdout(stdout), redirect_stderr(stderr):
                    assert registrar.main() == 0
                assert methods == [] and delays == []
                assert stdout.getvalue() == "telegram outbound paused; webhook registration skipped\n"
                assert_no_secrets(stdout.getvalue() + stderr.getvalue())
            opener, methods = scripted(fresh)
            delays = []
            registrar.register.__defaults__ = (opener, delays.append, lambda: current)
            registrar.container_env = lambda _container, name: {**base_env, "TELEGRAM_OUTBOUND": "on"}[name]
            with redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()):
                assert registrar.main() == 1
            assert methods == ["getWebhookInfo"] * attempts
            assert delays == [1, 2, 4]
            registrar.container_env = lambda _container, name: "on" if name == "TELEGRAM_OUTBOUND" else ""
            with redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()):
                assert registrar.main() == 2
        finally:
            registrar.sys.argv = saved_argv
            registrar.register.__defaults__ = defaults
        for invalid_config in (
            lambda: registrar.require_bot_token(""),
            lambda: registrar.require_webhook_secret(""),
            lambda: registrar.validate_api_base(""),
        ):
            try:
                invalid_config()
                raise AssertionError("missing config must fail")
            except registrar.ConfigError:
                pass
    finally:
        urllib.request.urlopen = saved_urlopen
        registrar.run = saved_run
        registrar.container_env = saved_container_env
        registrar.register.__defaults__ = saved_defaults
    print("Telegram webhook self-test passed")


def self_test() -> None:
    from contextlib import ExitStack
    from unittest.mock import patch

    def forbidden(*_args: object, **_kwargs: object) -> None:
        raise AssertionError("self-test attempted network, environment, process, or sleep")

    with ExitStack() as guards:
        for target in ("socket.socket", "socket.create_connection", "os.getenv",
                       "os._Environ.__getitem__", "subprocess.Popen", "time.sleep"):
            guards.enter_context(patch(target, forbidden))
        run_tests()

if __name__ == "__main__":
    self_test()
    raise SystemExit(0)
