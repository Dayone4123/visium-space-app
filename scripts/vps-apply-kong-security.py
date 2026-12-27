#!/usr/bin/env python3
"""Security headers on live Caddy without rewriting Caddyfile or POST /load.

Walk every headers handler (they sit inside subroutes) and POST only that node.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

HSTS = "Strict-Transport-Security"
HSTS_VALUE = "max-age=31536000; includeSubDomains"
PRODUCTION_CSP = (
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data: blob: https://api.vizium-space.ru; font-src 'self'; "
    "connect-src 'self' https://api.vizium-space.ru wss://api.vizium-space.ru; "
    "media-src 'self' blob: https://api.vizium-space.ru; worker-src 'self' blob:; "
    "frame-src 'self' blob: https://api.vizium-space.ru; frame-ancestors 'none'; "
    "base-uri 'self'; form-action 'self'; object-src 'none'; upgrade-insecure-requests"
)
HEADER_SET = {
    HSTS: [HSTS_VALUE],
    "X-Content-Type-Options": ["nosniff"],
    "X-Frame-Options": ["DENY"],
    "Referrer-Policy": ["strict-origin-when-cross-origin"],
    "Permissions-Policy": ["camera=(), microphone=(self), geolocation=()"],
    "Content-Security-Policy": [PRODUCTION_CSP],
}


def log(msg: str) -> None:
    print(msg, flush=True)


def docker(*args: str, input_bytes: bytes | None = None, check: bool = True) -> subprocess.CompletedProcess:
    return subprocess.run(
        ["docker", *args],
        input=input_bytes,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=check,
    )


def csp_is_enforcing(value: object) -> bool:
    items = value if isinstance(value, list) else [value]
    return any(isinstance(item, str) and "default-src 'self'" in item for item in items)


def merge_into_headers(handler: dict) -> bool:
    if handler.get("handler") != "headers":
        return False
    resp = handler.setdefault("response", {})
    if not isinstance(resp, dict):
        return False
    resp["deferred"] = True
    sets = resp.setdefault("set", {})
    if not isinstance(sets, dict):
        sets = {}
        resp["set"] = sets
    changed = False
    names = {str(key) for key in sets}
    cache_handler = "Cache-Control" in names and HSTS not in names
    if cache_handler:
        for key in list(sets):
            if key != "Cache-Control":
                del sets[key]
                changed = True
        return changed
    for key, value in HEADER_SET.items():
        current = sets.get(key)
        if key == "Content-Security-Policy" and csp_is_enforcing(current):
            continue
        if current == list(value):
            continue
        sets[key] = list(value)
        changed = True
    return changed


def walk_headers(node: object, path: str, post) -> int:
    patched = 0
    if isinstance(node, dict):
        if node.get("handler") == "headers":
            changed = merge_into_headers(node)
            sets = ((node.get("response") or {}).get("set") or {})
            csp = str(sets.get("Content-Security-Policy", ""))[:90]
            log(f"{'patch' if changed else 'keep'} {path[-80:]} csp={csp}")
            if changed:
                post(path, json.dumps(node).encode("utf-8"))
                patched += 1
        for key, val in node.items():
            if key in ("routes", "handle") and isinstance(val, list):
                for i, item in enumerate(val):
                    patched += walk_headers(item, f"{path}/{key}/{i}", post)
            elif key == "errors" and isinstance(val, dict):
                patched += walk_headers(val, f"{path}/errors", post)
    return patched


def http_json(admin: str, path: str, body: bytes | None = None, method: str | None = None) -> bytes:
    url = admin.rstrip("/") + path
    headers = {"Accept": "application/json"}
    if body is not None:
        headers["Content-Type"] = "application/json"
        method = method or "POST"
    req = urllib.request.Request(url, data=body, headers=headers, method=method or "GET")
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return resp.read() or b"{}"
    except urllib.error.HTTPError as err:
        detail = err.read().decode("utf-8", "replace")[:800]
        raise SystemExit(f"caddy_admin {err.code} {method or 'GET'} {path}: {detail}") from err


def apply_via_http(admin: str) -> None:
    raw = http_json(admin, "/config/apps/http/servers")
    servers = json.loads(raw.decode("utf-8"))
    if not isinstance(servers, dict) or not servers:
        raise SystemExit("caddy http servers missing")
    log("caddy_servers=" + ",".join(servers))

    def post(path: str, data: bytes) -> None:
        http_json(admin, path, data, method="POST")
        log("posted " + path)

    total = 0
    for name in servers:
        encoded = urllib.parse.quote(name, safe="")
        base = f"/config/apps/http/servers/{encoded}"
        srv = json.loads(http_json(admin, base).decode("utf-8"))
        n = walk_headers(srv, base, post)
        log(f"{name} patched={n}")
        total += n
    if total == 0:
        log("headers_already")


def wget_get(path: str) -> bytes:
    proc = docker("exec", "supabase-caddy", "wget", "-qO-", f"http://127.0.0.1:2019{path}", check=False)
    if proc.returncode != 0:
        log("wget_get_fail " + path + " " + proc.stderr.decode("utf-8", "replace")[:400])
        raise SystemExit("wget_get_fail")
    return proc.stdout


def wget_post(path: str, data: bytes) -> None:
    put = docker(
        "exec",
        "-i",
        "supabase-caddy",
        "sh",
        "-c",
        "cat > /tmp/vizium-put.json",
        input_bytes=data,
        check=False,
    )
    if put.returncode != 0:
        raise SystemExit("caddy_write_tmp_fail " + put.stderr.decode("utf-8", "replace")[:300])
    proc = docker(
        "exec",
        "supabase-caddy",
        "sh",
        "-c",
        "wget -O /tmp/vizium-out.json --post-file=/tmp/vizium-put.json --header=Content-Type:application/json --header=Cache-Control:must-revalidate "
        + f"'http://127.0.0.1:2019{path}'; echo EXIT:$?; cat /tmp/vizium-out.json",
        check=False,
    )
    out = (proc.stdout or b"").decode("utf-8", "replace")
    err = (proc.stderr or b"").decode("utf-8", "replace")
    log("wget_post " + path)
    log(out[:400])
    log(err[:400])
    if "EXIT:0" not in out:
        raise SystemExit("wget_post_fail")


def apply_via_wget() -> None:
    raw = wget_get("/config/apps/http/servers")
    servers = json.loads(raw.decode("utf-8"))
    if not isinstance(servers, dict) or not servers:
        raise SystemExit("caddy http servers missing")
    log("caddy_servers=" + ",".join(servers) + f" bytes={len(raw)}")
    total = 0
    for name, listed in servers.items():
        raw_srv = wget_get(f"/config/apps/http/servers/{name}")
        srv = json.loads(raw_srv.decode("utf-8"))
        if not isinstance(srv, dict):
            continue
        h0 = (((srv.get("routes") or [{}])[0].get("handle") or [{}])[0] or {}).get("handler")
        log(f"{name} listen={srv.get('listen')} bytes={len(raw_srv)} handle0={h0}")
        n = walk_headers(srv, f"/config/apps/http/servers/{name}", wget_post)
        log(f"{name} patched={n}")
        total += n
    if total == 0:
        log("headers_already")


def curl_local(url: str) -> subprocess.CompletedProcess:
    host = url.split("/")[2]
    return subprocess.run(
        [
            "curl",
            "-sI",
            "--max-time",
            "15",
            "--http1.1",
            "--connect-to",
            f"{host}:443:127.0.0.1:443",
            url,
        ],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=False,
    )


def tls_ok() -> bool:
    proc = curl_local("https://vizium-space.ru/")
    return proc.returncode == 0 and b"HTTP/" in proc.stdout


def restore_caddy_if_needed() -> None:
    if tls_ok():
        log("tls_already_ok")
        return
    log("tls_down_restarting_caddy")
    proc = docker("restart", "supabase-caddy", check=False)
    log("restart_rc=" + str(proc.returncode))
    for i in range(18):
        time.sleep(5)
        if tls_ok():
            log(f"tls_restored after {(i + 1) * 5}s")
            return
        log(f"tls_wait {(i + 1) * 5}s")
    raise SystemExit("tls_not_restored")


def verify_live() -> None:
    missing = []
    for url in ("https://vizium-space.ru/", "https://api.vizium-space.ru/auth/v1/health"):
        proc = curl_local(url)
        text = proc.stdout.decode("utf-8", "replace")
        log(f"--- {url} rc={proc.returncode} ---")
        log(text[:900] or proc.stderr.decode("utf-8", "replace")[:400])
        headers = {}
        for line in text.splitlines():
            if ":" in line:
                key, value = line.split(":", 1)
                headers[key.strip().lower()] = value.strip()
        if "strict-transport-security" not in headers:
            missing.append(url)
        csp = headers.get("content-security-policy", "")
        log(f"csp={csp[:240] or 'null'}")
        if url.startswith("https://vizium-space.ru/") and "default-src 'self'" not in csp:
            missing.append("csp:" + url)
        for name in ("strict-transport-security", "x-frame-options", "x-content-type-options"):
            log(f"{name}={headers.get(name, 'null')}")
    if missing:
        raise SystemExit("headers_missing " + " ".join(missing))


def main() -> None:
    admin = os.environ.get("CADDY_ADMIN", "").strip()
    if admin:
        apply_via_http(admin)
        return
    restore_caddy_if_needed()
    apply_via_wget()
    verify_live()


if __name__ == "__main__":
    main()
