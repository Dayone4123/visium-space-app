#!/usr/bin/env bash
# Root on the VPS: install ONLY vizium-backup.service + timer files.
# Does NOT enable or start the timer. Does NOT run a backup.
# Does NOT install GitFlic, firewall, fail2ban, or SSH changes.
set -euo pipefail

if [[ "$(id -u)" -ne 0 ]]; then
  echo "run as root" >&2
  exit 1
fi

HERE="$(cd "$(dirname "$0")" && pwd)"
REPO=""
if [[ -f "$HERE/../../scripts/backup.sh" ]]; then
  REPO="$(cd "$HERE/../.." && pwd)"
elif [[ -f "$HERE/../backup.sh" ]]; then
  REPO="$(cd "$HERE/.." && pwd)"
fi
if [[ -z "$REPO" || ! -f "$REPO/scripts/backup.sh" ]]; then
  ALT="/opt/actions-runner/_work/vizium-space/vizium-space"
  if [[ -f "$ALT/scripts/backup.sh" ]]; then
    REPO="$ALT"
  else
    echo "cannot find scripts/backup.sh" >&2
    exit 1
  fi
fi

id github-runner >/dev/null 2>&1 || { echo "user github-runner is missing" >&2; exit 1; }
command -v docker >/dev/null 2>&1 || { echo "docker is required" >&2; exit 1; }
command -v aws >/dev/null 2>&1 || { echo "aws cli is required" >&2; exit 1; }

install -d -m 750 -o root -g github-runner /etc/vizium
install -d -m 750 -o github-runner -g github-runner /var/backups/vizium
install -d -m 755 /usr/local/sbin

install -m 750 -o root -g github-runner "$REPO/scripts/backup.sh" /usr/local/sbin/vizium-backup.sh
sed -i 's/\r$//' /usr/local/sbin/vizium-backup.sh

if [[ -f /etc/vizium/backup.env ]]; then
  chown root:github-runner /etc/vizium /etc/vizium/backup.env
  chmod 750 /etc/vizium
  chmod 640 /etc/vizium/backup.env
fi

cat > /etc/systemd/system/vizium-backup.service <<'EOF'
[Unit]
Description=Vizium encrypted PostgreSQL+Storage backup
After=docker.service
Requires=docker.service

[Service]
Type=oneshot
User=github-runner
Group=github-runner
SupplementaryGroups=docker
Environment=BACKUP_ENV=/etc/vizium/backup.env
ExecStart=/usr/local/sbin/vizium-backup.sh
Nice=10
IOSchedulingClass=best-effort
IOSchedulingPriority=7
EOF

cat > /etc/systemd/system/vizium-backup.timer <<'EOF'
[Unit]
Description=Nightly Vizium backup (03:00 Europe/Moscow)

[Timer]
# Host timezone is Etc/UTC. systemd ignored Timezone=Europe/Moscow here, so
# pin the calendar in UTC: 00:00 UTC == 03:00 Europe/Moscow (no DST).
OnCalendar=*-*-* 00:00:00 UTC
Persistent=true
Unit=vizium-backup.service

[Install]
WantedBy=timers.target
EOF

rm -f /etc/systemd/system/vizium-backup.timer.d/timezone.conf
rmdir /etc/systemd/system/vizium-backup.timer.d 2>/dev/null || true

systemctl daemon-reload
# Timer files exist but stay disabled/inactive until a successful manual backup.
systemctl disable --now vizium-backup.timer >/dev/null 2>&1 || true
systemctl stop vizium-backup.timer >/dev/null 2>&1 || true

echo "installed vizium-backup.service and vizium-backup.timer (timer not enabled)"
echo "timer_is_enabled=$(systemctl is-enabled vizium-backup.timer 2>/dev/null || true)"
echo "timer_is_active=$(systemctl is-active vizium-backup.timer 2>/dev/null || true)"
echo "host_timezone=$(timedatectl show -p Timezone --value 2>/dev/null || echo unknown)"
echo "timer_oncalendar=*-*-* 00:00:00 UTC (03:00 Europe/Moscow)"
echo "next_elapse=$(systemctl show vizium-backup.timer -p NextElapseUSecRealtime --value 2>/dev/null || true)"
