#!/usr/bin/env bash
# Read-only verification of the automatic nightly timer. Does not start backup,
# does not change timer/lifecycle, does not delete objects.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=/dev/null
source "$HERE/gha-backup-lib.sh"

echo "=== verify identity ==="
id
echo "date_utc=$(date -u '+%Y-%m-%d %H:%M:%S UTC')"
echo "date_msk=$(TZ=Europe/Moscow date '+%Y-%m-%d %H:%M:%S %z %Z')"
echo "host_timezone=$(timedatectl show -p Timezone --value 2>/dev/null || echo unknown)"

echo
echo "=== 1 systemctl status vizium-backup.timer ==="
systemctl status vizium-backup.timer --no-pager -l 2>&1 | gha_redact || true
echo
systemctl show vizium-backup.timer \
  -p UnitFileState -p ActiveState -p SubState -p Result \
  -p LastTriggerUSec -p LastTriggerUSecMonotonic \
  -p NextElapseUSecRealtime -p TimersCalendar --no-pager

echo
echo "=== 2 systemctl status vizium-backup.service ==="
systemctl status vizium-backup.service --no-pager -l 2>&1 | gha_redact || true
echo
systemctl show vizium-backup.service \
  -p Result -p ExecMainStatus -p ExecMainCode -p ActiveState -p SubState \
  -p ExecMainStartTimestamp -p ExecMainExitTimestamp -p InactiveExitTimestamp \
  -p InactiveEnterTimestamp --no-pager 2>&1 | gha_redact

RESULT="$(systemctl show vizium-backup.service -p Result --value 2>/dev/null || true)"
STATUS="$(systemctl show vizium-backup.service -p ExecMainStatus --value 2>/dev/null || true)"
LAST_TRIGGER="$(systemctl show vizium-backup.timer -p LastTriggerUSec --value 2>/dev/null || true)"
NEXT_RAW="$(systemctl show vizium-backup.timer -p NextElapseUSecRealtime --value 2>/dev/null || true)"
echo "service_result=${RESULT}"
echo "service_exec_main_status=${STATUS}"
echo "timer_last_trigger=${LAST_TRIGGER}"
echo "timer_next_raw=${NEXT_RAW}"
if [[ -n "$LAST_TRIGGER" && "$LAST_TRIGGER" != "n/a" ]]; then
  echo "last_trigger_utc=$(date -u -d "$LAST_TRIGGER" '+%Y-%m-%d %H:%M:%S UTC' 2>/dev/null || echo unparsed)"
  echo "last_trigger_msk=$(TZ=Europe/Moscow date -d "$LAST_TRIGGER" '+%Y-%m-%d %H:%M:%S %z %Z' 2>/dev/null || echo unparsed)"
  LAST_HOUR_MSK="$(TZ=Europe/Moscow date -d "$LAST_TRIGGER" '+%H' 2>/dev/null || echo '')"
  LAST_DAY_MSK="$(TZ=Europe/Moscow date -d "$LAST_TRIGGER" '+%Y-%m-%d' 2>/dev/null || echo '')"
  echo "last_trigger_hour_msk=${LAST_HOUR_MSK}"
  if [[ "$LAST_DAY_MSK" != "2026-09-14" || "$LAST_HOUR_MSK" != "03" ]]; then
    echo "VERIFY_FAIL: timer LastTrigger is not ~03:00 MSK on 2026-09-14 (got ${LAST_DAY_MSK} hour=${LAST_HOUR_MSK})"
    exit 1
  fi
  echo "TIMER_AUTOMATIC_TRIGGER=PASS"
else
  echo "VERIFY_FAIL: timer has no LastTriggerUSec"
  exit 1
fi

echo
echo "=== 3 journalctl since 2026-09-14 02:55 Europe/Moscow ==="
# Host clock is Etc/UTC; journalctl on this image does not parse a zone name in --since.
# 02:55:00 Europe/Moscow == 2026-09-13 23:55:00 UTC
host_root journalctl -u vizium-backup.service \
  --since "2026-09-13 23:55:00 UTC" \
  --no-pager 2>&1 | gha_redact | tee /tmp/vizium-nightly-journal.txt

echo
echo "=== automatic trigger checks ==="
python3 - <<'PY'
import os, re, subprocess, sys
from datetime import datetime, timezone, timedelta

msk = timezone(timedelta(hours=3))
last = subprocess.check_output(
    ["systemctl", "show", "vizium-backup.timer", "-p", "LastTriggerUSec", "--value"],
    text=True,
).strip()
print(f"last_trigger_raw={last}")
if not last or last in ("n/a", "0", ""):
    print("VERIFY_FAIL: timer LastTriggerUSec empty — automatic run not observed")
    sys.exit(1)

journal = open("/tmp/vizium-nightly-journal.txt", encoding="utf-8", errors="replace").read()
if "No entries" in journal and "pg_dump" not in journal:
    print("VERIFY_FAIL: journal since 02:55 MSK is empty")
    sys.exit(1)

# Manual backup was 00:51 MSK; nightly stamp uses Europe/Moscow and should be 03:xx.
if "backup-2026-09-14-00-51" in journal and "backup-2026-09-14-03-" not in journal:
    print("VERIFY_FAIL: journal in window only mentions the 00:51 manual backup")
    sys.exit(1)

needed = [
    ("pg_dump", r"1/8 pg_dump|pg_dump"),
    ("storage_archive", r"3/8 archive|storage archive|storage container"),
    ("encrypt_sql", r"2/8 encrypt SQL|verify sql ok"),
    ("encrypt_storage", r"verify gzip ok|storage archive .* bytes encrypted"),
    ("upload", r"uploaded backup-.*\.sql\.enc and backup-.*\.storage\.tar\.gz\.enc"),
]
ok = True
for name, pat in needed:
    if re.search(pat, journal):
        print(f"journal_{name}=PASS")
    else:
        print(f"journal_{name}=FAIL pattern={pat}")
        ok = False
if "ERROR:" in journal:
    print("VERIFY_FAIL: journal contains ERROR")
    ok = False
if not ok:
    sys.exit(1)
print("JOURNAL_CONTENT=PASS")
PY

if [[ "$RESULT" != "success" || "$STATUS" != "0" ]]; then
  echo "VERIFY_FAIL: service Result=${RESULT} ExecMainStatus=${STATUS}"
  exit 1
fi
echo "SERVICE_RESULT=PASS"

if [[ -n "$NEXT_RAW" ]]; then
  echo "next_utc=$(date -u -d "$NEXT_RAW" '+%Y-%m-%d %H:%M:%S UTC')"
  echo "next_msk=$(TZ=Europe/Moscow date -d "$NEXT_RAW" '+%Y-%m-%d %H:%M:%S %z %Z')"
  NEXT_HOUR_MSK="$(TZ=Europe/Moscow date -d "$NEXT_RAW" '+%H')"
  NEXT_DAY_MSK="$(TZ=Europe/Moscow date -d "$NEXT_RAW" '+%Y-%m-%d')"
  echo "next_hour_msk=${NEXT_HOUR_MSK}"
  echo "next_day_msk=${NEXT_DAY_MSK}"
  if [[ "$NEXT_HOUR_MSK" != "03" ]]; then
    echo "VERIFY_FAIL: NEXT is not 03:00 Europe/Moscow"
    exit 1
  fi
  if [[ "$NEXT_DAY_MSK" != "2026-09-15" ]]; then
    echo "VERIFY_FAIL: expected NEXT on 2026-09-15 MSK, got ${NEXT_DAY_MSK}"
    exit 1
  fi
fi

echo
echo "=== S3 + local + retention ==="
for name in S3_ENDPOINT S3_BUCKET S3_ACCESS_KEY S3_SECRET_KEY; do
  if [[ -z "${!name:-}" ]]; then
    echo "GHA_SECRET ${name}=MISSING"
    exit 1
  fi
  echo "GHA_SECRET ${name}=PRESENT"
done
export_aws_from_process
load_backup_env_into_process /etc/vizium/backup.env 2>/dev/null || true
python3 "$HERE/s3-verify-nightly.py"
echo "VERIFY_NIGHTLY=PASS"
