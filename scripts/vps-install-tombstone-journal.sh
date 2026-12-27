#!/usr/bin/env bash
set -euo pipefail
[[ "$(id -u)" -eq 0 ]] || { echo "run as root" >&2; exit 1; }
HERE="$(cd "$(dirname "$0")" && pwd)"
install -m 750 -o root -g github-runner "$HERE/deletion-tombstone-export.sh" /usr/local/sbin/vizium-deletion-tombstone-export.sh
cat >/etc/systemd/system/vizium-deletion-tombstone.service <<'EOF'
[Unit]
Description=Export encrypted Vizium deletion tombstones
After=docker.service network-online.target
Requires=docker.service
[Service]
Type=oneshot
User=root
Environment=BACKUP_ENV=/etc/vizium/backup.env
ExecStart=/usr/local/sbin/vizium-deletion-tombstone-export.sh
NoNewPrivileges=true
PrivateTmp=true
EOF
cat >/etc/systemd/system/vizium-deletion-tombstone.timer <<'EOF'
[Unit]
Description=Export deletion tombstones every 15 seconds
[Timer]
OnBootSec=30s
OnUnitActiveSec=15s
Persistent=true
Unit=vizium-deletion-tombstone.service
[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable --now vizium-deletion-tombstone.timer
systemctl start vizium-deletion-tombstone.service
test "$(systemctl show vizium-deletion-tombstone.service -p Result --value)" = success
echo TOMBSTONE_JOURNAL_INSTALLED
