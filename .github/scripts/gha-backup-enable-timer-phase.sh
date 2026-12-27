#!/usr/bin/env bash
# Phase: enable nightly timer ONLY after a successful manual backup.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=/dev/null
source "$HERE/gha-backup-lib.sh"

echo "=== preflight ==="
RESULT="$(systemctl show vizium-backup.service -p Result --value 2>/dev/null || true)"
STATUS="$(systemctl show vizium-backup.service -p ExecMainStatus --value 2>/dev/null || true)"
echo "last_service_result=${RESULT}"
echo "last_service_exec_main_status=${STATUS}"
if [[ "$RESULT" != "success" || "$STATUS" != "0" ]]; then
  echo "STOP: last vizium-backup.service result is not success"
  exit 1
fi

if ! sudo_ok && ! command -v docker >/dev/null 2>&1; then
  echo "STOP: cannot enable timer without sudo/docker. Run as root:"
  echo "  systemctl enable --now vizium-backup.timer"
  exit 1
fi

# Reinstall timer unit so OnCalendar is 00:00 UTC / 03:00 MSK, then enable.
host_root bash "$HERE/vps-install-backup-units.sh"
host_root systemctl enable --now vizium-backup.timer

echo
echo "=== timer status ==="
systemctl status vizium-backup.timer --no-pager -l 2>&1 | gha_redact || true
echo
echo "=== list-timers ==="
systemctl list-timers --all --no-pager | grep vizium-backup || true
echo
systemctl show vizium-backup.timer \
  -p UnitFileState -p ActiveState -p SubState -p TimersCalendar \
  -p NextElapseUSecRealtime -p LastTriggerUSec --no-pager
echo "host_timezone=$(timedatectl show -p Timezone --value 2>/dev/null || echo unknown)"
NEXT_RAW="$(systemctl show vizium-backup.timer -p NextElapseUSecRealtime --value)"
echo "next_elapse_raw=${NEXT_RAW}"
echo "next_utc=$(date -u -d "$NEXT_RAW" '+%Y-%m-%d %H:%M:%S UTC')"
echo "next_msk=$(TZ=Europe/Moscow date -d "$NEXT_RAW" '+%Y-%m-%d %H:%M:%S %z %Z')"
NEXT_HOUR_MSK="$(TZ=Europe/Moscow date -d "$NEXT_RAW" '+%H')"
echo "next_hour_msk=${NEXT_HOUR_MSK}"
if [[ "$NEXT_HOUR_MSK" != "03" ]]; then
  echo "STOP: timer NEXT is not 03:00 Europe/Moscow; disabling timer"
  host_root systemctl disable --now vizium-backup.timer
  exit 1
fi
echo "timer_next_is_0300_msk=yes"
echo "ENABLE_TIMER_PHASE=PASS"
echo "github_nightly_cron_not_restored=yes"
