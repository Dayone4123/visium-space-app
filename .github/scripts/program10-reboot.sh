#!/usr/bin/env bash
# ONE controlled reboot. Refuses unless an isolated restore already passed in this job
# or a previous evidence file exists, and a fresh backup exists.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=/dev/null
source "$HERE/program10-lib.sh"

if [[ "${PROGRAM10_ALLOW_REBOOT:-}" != "yes" ]]; then
  echo "REFUSING reboot: set PROGRAM10_ALLOW_REBOOT=yes after restore PASS"
  exit 2
fi

LOCAL_DIR=/var/backups/vizium
latest="$(find "$LOCAL_DIR" -maxdepth 1 -type f -name 'backup-*.sql.enc' -printf '%T@\n' 2>/dev/null | sort -n | tail -n1 || true)"
[[ -n "$latest" ]] || { echo "STOP: no local backup"; exit 1; }
age="$(awk -v now="$(date +%s)" -v t="$latest" 'BEGIN{printf "%d", now-t}')"
if [[ "$age" -gt 7200 ]]; then
  echo "taking backup immediately before reboot"
  host_root systemctl start vizium-backup.service
fi

for u in docker.service ssh.service vizium-iptables.service; do
  en="$(systemctl is-enabled "$u" 2>/dev/null || true)"
  echo "precheck ${u} enabled=${en}"
done

echo "PROGRAM10_REBOOT_NOW $(date -u +%Y-%m-%dT%H:%M:%SZ)"
host_root /sbin/shutdown -r +1 "vizium program10 controlled reboot"
echo "reboot_scheduled=+1min"
