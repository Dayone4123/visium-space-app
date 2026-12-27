#!/usr/bin/env bash
# Apply bounded journald + backup-failure flag + health unit.
# Does not recreate Postgres. Does not reboot.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=/dev/null
source "$HERE/program10-lib.sh"

echo "=== journald bound ==="
host_root mkdir -p /etc/systemd/journald.conf.d
host_root tee /etc/systemd/journald.conf.d/vizium.conf >/dev/null <<'EOF'
[Journal]
SystemMaxUse=500M
SystemKeepFree=1G
MaxRetentionSec=14day
EOF
host_root systemctl restart systemd-journald.service
echo "journald_dropin=installed"

echo "=== backup failure flag unit ==="
host_root mkdir -p /var/lib/vizium
host_root chown github-runner:github-runner /var/lib/vizium 2>/dev/null || true
host_root chmod 750 /var/lib/vizium
host_root tee /usr/local/sbin/vizium-backup-failed.sh >/dev/null <<'EOF'
#!/bin/sh
umask 077
ts=$(date -u +%Y-%m-%dT%H:%M:%SZ)
printf 'status=fail\nts=%s\n' "$ts" >/var/lib/vizium/backup-last-status
chmod 640 /var/lib/vizium/backup-last-status
EOF
host_root chmod 750 /usr/local/sbin/vizium-backup-failed.sh
host_root tee /etc/systemd/system/vizium-backup-failed.service >/dev/null <<'EOF'
[Unit]
Description=Record Vizium backup failure
[Service]
Type=oneshot
ExecStart=/usr/local/sbin/vizium-backup-failed.sh
EOF

if systemctl cat vizium-backup.service >/dev/null 2>&1; then
  host_root mkdir -p /etc/systemd/system/vizium-backup.service.d
  host_root tee /etc/systemd/system/vizium-backup.service.d/onfailure.conf >/dev/null <<'EOF'
[Service]
OnFailure=vizium-backup-failed.service
EOF
  host_root systemctl daemon-reload
  echo "backup_onfailure=installed"
else
  echo "backup_onfailure=skipped_no_service"
fi

echo "=== ops health timer ==="
host_root systemctl unmask vizium-ops-health.timer vizium-ops-health.service >/dev/null 2>&1 || true
install -m 750 "$HERE/program10-health.sh" /tmp/program10-health.sh
host_root cp /tmp/program10-health.sh /usr/local/sbin/vizium-ops-health.sh
# root owns the script (no write for the runner). Group github-runner must
# match User= below: root:root 0750 is not executable by github-runner (203/EXEC).
host_root chown root:github-runner /usr/local/sbin/vizium-ops-health.sh
host_root chmod 750 /usr/local/sbin/vizium-ops-health.sh
host_root tee /etc/systemd/system/vizium-ops-health.service >/dev/null <<'EOF'
[Unit]
Description=Vizium non-destructive ops health
After=docker.service
[Service]
Type=oneshot
User=github-runner
Group=github-runner
SupplementaryGroups=docker
ExecStart=/usr/local/sbin/vizium-ops-health.sh
EOF
host_root tee /etc/systemd/system/vizium-ops-health.timer >/dev/null <<'EOF'
[Unit]
Description=Vizium ops health every 15 minutes
[Timer]
OnBootSec=3min
OnUnitActiveSec=15min
Persistent=true
[Install]
WantedBy=timers.target
EOF
host_root systemctl daemon-reload
host_root systemctl enable --now vizium-ops-health.timer
echo "ops_health_timer=$(systemctl is-active vizium-ops-health.timer 2>/dev/null || true)"

echo "=== container log-opts (non-db, non-caddy) ==="
# Recreate only containers that lack max-size and are not Postgres or the TLS terminator.
while IFS= read -r name; do
  [[ -z "$name" ]] && continue
  case "$name" in
    supabase-db|db|caddy|supabase-caddy|supabase-kong|kong) echo "skip_recreate=${name}"; continue ;;
  esac
  max="$(docker inspect -f '{{index .HostConfig.LogConfig.Config "max-size"}}' "$name" 2>/dev/null || true)"
  if [[ "$max" == "50m" || "$max" == 50m ]]; then
    echo "log_ok=${name}"
    continue
  fi
  echo "log_missing=${name} max=${max:-none}"
done < <(docker ps --format '{{.Names}}')

echo "=== docker json logrotate (bounds db/caddy without recreate) ==="
host_root tee /etc/logrotate.d/vizium-docker >/dev/null <<'EOF'
/var/lib/docker/containers/*/*-json.log {
    daily
    rotate 3
    size 50M
    copytruncate
    missingok
    notifempty
    compress
    delaycompress
    su root root
}
EOF
host_root chmod 644 /etc/logrotate.d/vizium-docker
echo "docker_logrotate=installed"

echo "=== reinstall backup.sh from checkout ==="
if [[ -f "${GITHUB_WORKSPACE:-}/scripts/backup.sh" ]]; then
  host_root cp "${GITHUB_WORKSPACE}/scripts/backup.sh" /usr/local/sbin/vizium-backup.sh
  host_root chmod 750 /usr/local/sbin/vizium-backup.sh
  host_root chown root:github-runner /usr/local/sbin/vizium-backup.sh
  echo "backup_script=updated"
fi

echo "=== repair firewall after docker is up ==="
if [[ -f "${GITHUB_WORKSPACE:-}/scripts/vps-apply-host-firewall.py" ]]; then
  host_root python3 "${GITHUB_WORKSPACE}/scripts/vps-apply-host-firewall.py" || echo "firewall_python=FAIL"
fi
host_root systemctl reset-failed vizium-iptables.service vizium-ops-health.service >/dev/null 2>&1 || true
host_root systemctl start vizium-iptables.service || true
echo "iptables_unit=$(systemctl is-active vizium-iptables.service 2>/dev/null || true)"
echo "PROGRAM10_HARDEN_OK"
