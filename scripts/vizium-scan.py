#!/usr/bin/env python3
"""Poll virus_scan_jobs, scan bytes with clamd, delete infected Storage objects."""
from __future__ import annotations

import json
import os
import socket
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

CLAMD_HOST = os.environ.get("CLAMD_HOST", "clamav")
CLAMD_PORT = int(os.environ.get("CLAMD_PORT", "3310"))
REST_URL = os.environ.get("REST_URL", "http://supabase-rest:3000").rstrip("/")
STORAGE_URL = os.environ.get("STORAGE_URL", "http://supabase-storage:5000").rstrip("/")
SERVICE_ROLE_KEY = os.environ.get("SERVICE_ROLE_KEY") or os.environ.get("SUPABASE_SERVICE_ROLE_KEY") or ""
MAX_BYTES = 80 * 1024 * 1024
EICAR = rb"X5O!P%@AP[4\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"


def log(msg: str) -> None:
    print(msg, flush=True)


def rest(method: str, path: str, body: dict | None = None, extra: dict | None = None) -> bytes:
    headers = {
        "apikey": SERVICE_ROLE_KEY,
        "Authorization": f"Bearer {SERVICE_ROLE_KEY}",
        "Accept": "application/json",
    }
    if extra:
        headers.update(extra)
    data = None
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        headers["Content-Type"] = "application/json"
        headers["Prefer"] = "return=minimal"
    req = urllib.request.Request(REST_URL + path, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            return resp.read() or b"[]"
    except urllib.error.HTTPError as err:
        detail = err.read().decode("utf-8", "replace")[:400]
        raise RuntimeError(f"rest {err.code} {path}: {detail}") from err


def storage_paths(bucket: str, name: str) -> list[str]:
    encoded = "/".join(urllib.parse.quote(part, safe="") for part in name.split("/"))
    b = urllib.parse.quote(bucket, safe="")
    return [
        f"{STORAGE_URL}/object/{b}/{encoded}",
        f"{STORAGE_URL}/object/authenticated/{b}/{encoded}",
        f"{STORAGE_URL}/storage/v1/object/{b}/{encoded}",
        f"{STORAGE_URL}/storage/v1/object/authenticated/{b}/{encoded}",
    ]


def storage_get(bucket: str, name: str) -> bytes:
    last_error: Exception | None = None
    for url in storage_paths(bucket, name):
        req = urllib.request.Request(
            url,
            headers={
                "apikey": SERVICE_ROLE_KEY,
                "Authorization": f"Bearer {SERVICE_ROLE_KEY}",
            },
            method="GET",
        )
        try:
            with urllib.request.urlopen(req, timeout=180) as resp:
                data = resp.read()
            if len(data) > MAX_BYTES:
                raise RuntimeError("file_too_large")
            return data
        except urllib.error.HTTPError as err:
            last_error = err
            if err.code not in (404, 400, 405):
                detail = err.read().decode("utf-8", "replace")[:200]
                last_error = RuntimeError(f"storage_get {err.code} {detail}")
            continue
        except Exception as err:
            last_error = err
            continue
    raise last_error or RuntimeError("storage_get_failed")


def storage_delete(bucket: str, name: str) -> None:
    last_ok = False
    for url in storage_paths(bucket, name):
        req = urllib.request.Request(
            url,
            headers={
                "apikey": SERVICE_ROLE_KEY,
                "Authorization": f"Bearer {SERVICE_ROLE_KEY}",
            },
            method="DELETE",
        )
        try:
            urllib.request.urlopen(req, timeout=60).read()
            last_ok = True
            break
        except urllib.error.HTTPError as err:
            if err.code in (404, 400, 405):
                continue
            raise
    if not last_ok:
        log(f"storage_delete_miss bucket={bucket}")


def delete_file_rows(object_name: str) -> None:
    q = urllib.parse.quote(f"eq.{object_name}", safe="=")
    rest("DELETE", f"/files?storage_path={q}")
    rest("DELETE", f"/files?storage_path={urllib.parse.quote('eq.project-files/' + object_name, safe='=')}")


def clamd_ping() -> bool:
    try:
        with socket.create_connection((CLAMD_HOST, CLAMD_PORT), timeout=5) as sock:
            sock.sendall(b"zPING\0")
            return b"PONG" in sock.recv(64)
    except OSError:
        return False


def clamd_instream(payload: bytes) -> str:
    with socket.create_connection((CLAMD_HOST, CLAMD_PORT), timeout=30) as sock:
        sock.settimeout(180)
        sock.sendall(b"zINSTREAM\0")
        offset = 0
        while offset < len(payload):
            chunk = payload[offset : offset + 65536]
            sock.sendall(len(chunk).to_bytes(4, "big") + chunk)
            offset += len(chunk)
        sock.sendall((0).to_bytes(4, "big"))
        return sock.recv(4096).decode("utf-8", "replace").strip()


def parse_result(raw: str) -> tuple[str, str | None]:
    text = raw.lower()
    if "found" in text:
        sig = raw.rsplit(":", 1)[-1].replace("FOUND", "").strip() or "malware"
        return "infected", sig[:180]
    if "ok" in text:
        return "clean", None
    return "error", raw[:180]


def finish_job(job_id: str, status: str, signature: str | None) -> None:
    body = {"status": status, "finished_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
    if signature:
        body["signature"] = signature
    rest("PATCH", f"/virus_scan_jobs?id=eq.{job_id}", body)


def process(job: dict) -> None:
    job_id = job["id"]
    bucket = job["bucket_id"]
    name = job["object_name"]
    try:
        payload = storage_get(bucket, name)
        status, signature = parse_result(clamd_instream(payload))
    except Exception as err:
        log(f"scan_error job={job_id} {err}")
        finish_job(job_id, "error", str(err)[:180])
        return
    if status == "infected":
        log(f"infected bucket={bucket} sig={signature}")
        storage_delete(bucket, name)
        try:
            delete_file_rows(name)
        except Exception as err:
            log(f"files_cleanup {err}")
    else:
        log(f"{status} bucket={bucket}")
    finish_job(job_id, status, signature)


def pending_jobs() -> list[dict]:
    raw = rest(
        "GET",
        "/virus_scan_jobs?status=eq.pending&select=id,bucket_id,object_name&order=created_at.asc&limit=8",
        extra={"Prefer": "count=none"},
    )
    data = json.loads(raw.decode("utf-8") or "[]")
    return data if isinstance(data, list) else []


def selftest() -> int:
    while not clamd_ping():
        log("waiting_clamd")
        time.sleep(3)
    status, signature = parse_result(clamd_instream(EICAR))
    log(f"eicar status={status} sig={signature}")
    return 0 if status == "infected" else 1


def main() -> None:
    if "--selftest" in sys.argv:
        raise SystemExit(selftest())
    if not SERVICE_ROLE_KEY:
        raise SystemExit("SERVICE_ROLE_KEY missing")
    log("vizium-scan start")
    while not clamd_ping():
        log("waiting_clamd")
        time.sleep(5)
    log("clamd_ready")
    while True:
        try:
            jobs = pending_jobs()
            if not jobs:
                time.sleep(0.6)
                continue
            for job in jobs:
                process(job)
        except Exception as err:
            log(f"loop_error {err}")
            time.sleep(2)


if __name__ == "__main__":
    main()
