#!/usr/bin/env bash
# Phase: write S3 keys into backup.env, validate, LIST bucket, install units.
# Does NOT run pg_dump/upload. Does NOT enable the timer.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=/dev/null
source "$HERE/gha-backup-lib.sh"

echo "=== 0 identity ==="
id
echo "host_timezone=$(timedatectl show -p Timezone --value 2>/dev/null || echo unknown)"
echo "date_msk=$(TZ=Europe/Moscow date '+%Y-%m-%d %H:%M:%S %z %Z')"
echo "sudo_nopasswd=$(sudo_ok && echo yes || echo no)"
echo "aws_bin=$(command -v aws || echo MISSING)"
aws --version
echo "disk:"
df -h / /var /tmp | gha_redact || true

for name in S3_ENDPOINT S3_BUCKET S3_ACCESS_KEY S3_SECRET_KEY; do
  if [[ -z "${!name:-}" ]]; then
    echo "GHA_SECRET ${name}=MISSING"
    echo "STOP: GitHub Secret ${name} is empty"
    exit 1
  fi
  echo "GHA_SECRET ${name}=PRESENT"
done
echo "GHA_SECRET S3_PREFIX=${S3_PREFIX+PRESENT_OR_EMPTY}"
echo "GHA_SECRET S3_REGION=${S3_REGION+PRESENT_OR_EMPTY}"

test -r /etc/vizium/backup.env || {
  echo "STOP: github-runner cannot read /etc/vizium/backup.env"
  ls -ld /etc/vizium /etc/vizium/backup.env 2>/dev/null || true
  exit 1
}

MERGED="$(mktemp /tmp/vizium-backup.env.merged.XXXXXX)"
chmod 600 "$MERGED"
python3 "$HERE/merge-backup-env-from-environ.py" --src /etc/vizium/backup.env --dst "$MERGED"

ENV_INSTALLED=no
if host_root install -o root -g github-runner -m 640 "$MERGED" /etc/vizium/backup.env; then
  shred -u "$MERGED" 2>/dev/null || rm -f "$MERGED"
  ENV_INSTALLED=yes
  echo "backup.env updated (values not printed)"
else
  echo "ROOT_ACTION_REQUIRED: install -o root -g github-runner -m 640 $MERGED /etc/vizium/backup.env && shred -u $MERGED"
fi

echo
print_backup_env_names

echo
echo "=== configuration validation (no dump/upload) ==="
python3 "$HERE/validate-backup-env.py"

echo
echo "=== S3 LIST (no upload/delete) ==="
if [[ "$ENV_INSTALLED" == yes ]]; then
  load_backup_env_into_process /etc/vizium/backup.env
fi
export_aws_from_process
python3 "$HERE/s3-list-backups.py" --require-sep9

if [[ "$ENV_INSTALLED" != yes ]]; then
  echo "STOP: backup.env not writable without root. Units not installed."
  exit 1
fi

echo
echo "=== install backup units (timer stays disabled) ==="
host_root bash "$HERE/vps-install-backup-units.sh"

echo
echo "=== systemctl cat vizium-backup.service ==="
systemctl cat vizium-backup.service --no-pager | gha_redact
echo "=== systemctl cat vizium-backup.timer ==="
systemctl cat vizium-backup.timer --no-pager | gha_redact
echo "=== timer state ==="
systemctl is-enabled vizium-backup.timer 2>&1 || true
systemctl is-active vizium-backup.timer 2>&1 || true
systemctl show vizium-backup.timer -p UnitFileState -p ActiveState -p SubState -p TimersCalendar --no-pager 2>&1 || true
ls -l /etc/systemd/system/vizium-backup.timer.d/timezone.conf
echo "timer_not_started=yes"
echo "SETUP_PHASE=PASS"
