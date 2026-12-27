#!/usr/bin/env bash
# Full authorized restore: lifecycle 3→30, canary undelete, rest undelete,
# backup-only systemd units, one manual backup, then timer. No GitHub cron.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=/dev/null
source "$HERE/gha-backup-lib.sh"

echo "=== restore identity ==="
id
echo "date_msk=$(TZ=Europe/Moscow date '+%Y-%m-%d %H:%M:%S %z %Z')"
echo "host_timezone=$(timedatectl show -p Timezone --value 2>/dev/null || echo unknown)"
for name in S3_ENDPOINT S3_BUCKET S3_ACCESS_KEY S3_SECRET_KEY; do
  if [[ -z "${!name:-}" ]]; then
    echo "GHA_SECRET ${name}=MISSING"
    exit 1
  fi
  echo "GHA_SECRET ${name}=PRESENT"
done
export_aws_from_process

echo
echo "===== PHASE 1 lifecycle 3→30 ====="
python3 "$HERE/s3-fix-lifecycle.py"

echo
echo "===== PHASE 2 canary undelete 9 Sep ====="
python3 "$HERE/s3-undelete-delete-markers.py" --mode canary

echo
echo "===== PHASE 3 undelete remaining markers ====="
python3 "$HERE/s3-undelete-delete-markers.py" --mode rest

echo
echo "===== PHASE 4 backup-only systemd units ====="
host_root bash "$HERE/vps-install-backup-units.sh"
echo "=== systemctl cat vizium-backup.service ==="
systemctl cat vizium-backup.service --no-pager | gha_redact
echo "=== systemctl cat vizium-backup.timer ==="
systemctl cat vizium-backup.timer --no-pager | gha_redact
echo "=== timer status (must stay disabled) ==="
systemctl status vizium-backup.timer --no-pager 2>&1 | gha_redact || true
enabled="$(systemctl is-enabled vizium-backup.timer 2>/dev/null || true)"
active="$(systemctl is-active vizium-backup.timer 2>/dev/null || true)"
echo "timer_is_enabled=${enabled}"
echo "timer_is_active=${active}"
if [[ "$enabled" == "enabled" || "$active" == "active" ]]; then
  echo "STOP: timer was enabled/started during install"
  exit 1
fi
if ! grep -Fq 'OnCalendar=*-*-* 00:00:00 UTC' /etc/systemd/system/vizium-backup.timer; then
  echo "STOP: OnCalendar is not 00:00:00 UTC (03:00 Europe/Moscow)"
  exit 1
fi
echo "PHASE4_UNITS=PASS"

echo
echo "===== PHASE 5 pre-flight ====="
echo "--- df -h ---"
df -h / /var /var/backups /tmp || true
echo "--- df -i ---"
df -i / /var /var/backups || true
echo "--- docker ---"
docker inspect -f 'supabase-db running={{.State.Running}} health={{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' supabase-db
docker inspect -f 'supabase-storage running={{.State.Running}} health={{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' supabase-storage
db_health="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{end}}' supabase-db)"
st_health="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{end}}' supabase-storage)"
if [[ "$db_health" != "healthy" || "$st_health" != "healthy" ]]; then
  echo "STOP: docker containers not healthy"
  exit 1
fi
echo "--- pg_dump ---"
docker exec supabase-db pg_dump --version
echo "--- aws ---"
command -v aws
aws --version
echo "--- backup.env names ---"
print_backup_env_names
python3 "$HERE/validate-backup-env.py"
echo "--- S3 LIST + Sep 9 current ---"
python3 "$HERE/s3-list-backups.py" --require-sep9
echo "PHASE5_PREFLIGHT=PASS"

echo
echo "===== PHASE 6-7 one manual backup + local copies ====="
bash "$HERE/gha-backup-test-phase.sh"
load_backup_env_into_process /etc/vizium/backup.env
local_dir="${LOCAL_BACKUP_DIR:-/var/backups/vizium}"
sql_local="$(find "$local_dir" -maxdepth 1 -type f -name 'backup-*.sql.enc' -printf '%T@ %s %p\n' 2>/dev/null | sort -n | tail -n1 || true)"
st_local="$(find "$local_dir" -maxdepth 1 -type f -name 'backup-*.storage.tar.gz.enc' -printf '%T@ %s %p\n' 2>/dev/null | sort -n | tail -n1 || true)"
echo "latest_local_sql=${sql_local:-MISSING}"
echo "latest_local_storage=${st_local:-MISSING}"
if [[ -z "$sql_local" || -z "$st_local" ]]; then
  echo "STOP: local encrypted copies missing"
  exit 1
fi
sql_sz="$(echo "$sql_local" | awk '{print $2}')"
st_sz="$(echo "$st_local" | awk '{print $2}')"
if [[ "$sql_sz" -le 0 || "$st_sz" -le 0 ]]; then
  echo "STOP: local encrypted copies are zero bytes"
  exit 1
fi
echo "PHASE7_LOCAL=PASS"

echo
echo "===== PHASE 8 retention safety ====="
export_aws_from_process
python3 "$HERE/s3-post-backup-safety.py"

echo
echo "===== PHASE 9 enable timer ====="
bash "$HERE/gha-backup-enable-timer-phase.sh"
echo "--- next run UTC vs MSK ---"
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
echo "RESTORE_FULL=PASS"
echo "github_nightly_cron_not_restored=yes"
