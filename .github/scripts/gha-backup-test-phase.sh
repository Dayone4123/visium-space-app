#!/usr/bin/env bash
# Phase: one manual vizium-backup.service start. Does NOT start the timer.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=/dev/null
source "$HERE/gha-backup-lib.sh"

echo "=== preflight ==="
id
echo "sudo_nopasswd=$(sudo_ok && echo yes || echo no)"
echo "date_msk=$(TZ=Europe/Moscow date '+%Y-%m-%d %H:%M:%S %z %Z')"
df -h / /var /tmp || true
python3 "$HERE/validate-backup-env.py"

if ! systemctl cat vizium-backup.service >/dev/null 2>&1; then
  echo "STOP: vizium-backup.service is not installed"
  exit 1
fi
if systemctl is-enabled vizium-backup.timer >/dev/null 2>&1; then
  echo "NOTE: timer unexpectedly enabled; leaving it as-is is forbidden before PASS"
fi
if [[ "$(systemctl is-active vizium-backup.timer 2>/dev/null || true)" == "active" ]]; then
  echo "STOP: timer is already active; disable it before a one-shot test"
  exit 1
fi

load_backup_env_into_process /etc/vizium/backup.env
export_aws_from_process
python3 "$HERE/s3-list-backups.py" --require-sep9

if ! sudo_ok && ! command -v docker >/dev/null 2>&1; then
  echo "STOP: cannot systemctl start without sudo/docker. Run as root in VPS console:"
  echo "  systemctl start vizium-backup.service"
  exit 1
fi

STAMP_BEFORE="$(TZ=Europe/Moscow date +'%Y-%m-%d-%H-%M')"
echo "manual_backup_start_msk=$(TZ=Europe/Moscow date '+%Y-%m-%d %H:%M:%S %z %Z')"
echo "stamp_floor=${STAMP_BEFORE}"

host_root systemctl start vizium-backup.service
START_RC=$?
echo "systemctl_start_exit=${START_RC}"
echo "manual_backup_end_msk=$(TZ=Europe/Moscow date '+%Y-%m-%d %H:%M:%S %z %Z')"

echo
echo "=== systemctl status ==="
systemctl status vizium-backup.service --no-pager -l 2>&1 | gha_redact || true
echo
echo "=== show result ==="
systemctl show vizium-backup.service \
  -p Result -p ExecMainStatus -p ExecMainCode -p ActiveState -p SubState \
  -p ExecMainStartTimestamp -p ExecMainExitTimestamp --no-pager 2>&1 | gha_redact

RESULT="$(systemctl show vizium-backup.service -p Result --value 2>/dev/null || true)"
STATUS="$(systemctl show vizium-backup.service -p ExecMainStatus --value 2>/dev/null || true)"
echo "service_result=${RESULT}"
echo "service_exec_main_status=${STATUS}"

echo
echo "=== journal (redacted) ==="
host_root journalctl -u vizium-backup.service -n 200 --no-pager 2>&1 | gha_redact

if [[ "$RESULT" != "success" || "$STATUS" != "0" ]]; then
  echo "STOP: service did not succeed; timer stays disabled"
  exit 1
fi

echo
echo "=== remote verify ==="
python3 - "$STAMP_BEFORE" <<'PY'
import json, os, subprocess, sys
from datetime import datetime

stamp_floor = sys.argv[1]
bucket = os.environ["S3_BUCKET"]
endpoint = os.environ["S3_ENDPOINT"]
prefix = os.environ.get("S3_PREFIX") or ""
cmd = ["aws", "s3api", "list-objects-v2", "--bucket", bucket, "--endpoint-url", endpoint, "--output", "json"]
if prefix:
    cmd.extend(["--prefix", prefix])
data = json.loads(subprocess.check_output(cmd, text=True) or "{}")
want_sql = []
want_storage = []
for obj in data.get("Contents") or []:
    key = obj.get("Key") or ""
    name = key.rsplit("/", 1)[-1]
    size = int(obj.get("Size") or 0)
    lm = obj.get("LastModified") or ""
    if not (name.startswith("backup-") and name.endswith(".enc")):
        continue
    # backup-YYYY-MM-DD-HH-MM.sql.enc
    if name.endswith(".sql.enc") and name >= f"backup-{stamp_floor}.sql.enc":
        want_sql.append((name, size, lm))
    if name.endswith(".storage.tar.gz.enc") and name >= f"backup-{stamp_floor}.storage.tar.gz.enc":
        want_storage.append((name, size, lm))
want_sql.sort()
want_storage.sort()
print(f"new_sql_candidates={len(want_sql)}")
print(f"new_storage_candidates={len(want_storage)}")
ok = True
if not want_sql:
    print("NEW_SQL=MISSING")
    ok = False
else:
    name, size, lm = want_sql[-1]
    print(f"NEW_SQL name={name} size={size} last_modified={lm} remote=yes")
    if size <= 0:
        print("NEW_SQL_ZERO_BYTES")
        ok = False
if not want_storage:
    print("NEW_STORAGE=MISSING")
    ok = False
else:
    name, size, lm = want_storage[-1]
    print(f"NEW_STORAGE name={name} size={size} last_modified={lm} remote=yes")
    if size <= 0:
        print("NEW_STORAGE_ZERO_BYTES")
        ok = False
if not ok:
    raise SystemExit(1)
PY

echo
echo "=== local copies ==="
LOCAL_DIR="${LOCAL_BACKUP_DIR:-/var/backups/vizium}"
if [[ -d "$LOCAL_DIR" ]]; then
  echo "local_dir=${LOCAL_DIR}"
  ls -l --time-style=long-iso "$LOCAL_DIR" | gha_redact || true
  local_count="$(find "$LOCAL_DIR" -maxdepth 1 -type f -name 'backup-*.enc' | wc -l | tr -d ' ')"
  echo "local_enc_count=${local_count}"
  if [[ "$local_count" -gt 0 ]]; then
    echo "local_encrypted_copies=yes"
  else
    echo "local_encrypted_copies=no"
  fi
else
  echo "local_dir_missing=${LOCAL_DIR}"
  echo "local_encrypted_copies=no"
fi

echo
echo "=== purge from journal ==="
PURGE_LINE="$(host_root journalctl -u vizium-backup.service -n 200 --no-pager 2>/dev/null | grep -E 'expired objects removed:|Object Lock on primary|purge encrypted' | tail -n 5 || true)"
echo "${PURGE_LINE:-purge_line_missing}"
if echo "$PURGE_LINE" | grep -q 'deleted expired'; then
  echo "NOTE: journal contains deleted expired object names; inspect before enabling timer"
fi

echo "TEST_BACKUP_PHASE=PASS"
echo "timer_still_disabled=$(systemctl is-enabled vizium-backup.timer 2>/dev/null || echo unknown)"
