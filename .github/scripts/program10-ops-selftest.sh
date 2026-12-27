#!/usr/bin/env bash
# Read-only Program 10 live baseline. No secrets. No restore. No reboot.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=/dev/null
source "$HERE/program10-lib.sh"

echo "=== P10 identity ==="
id
echo "date_utc=$(date -u '+%Y-%m-%dT%H:%M:%SZ')"
echo "date_msk=$(TZ=Europe/Moscow date '+%Y-%m-%d %H:%M:%S %z')"
echo "hostname=$(hostname)"
echo "kernel=$(uname -r)"
echo "uptime_pretty=$(uptime -p 2>/dev/null || true)"
echo "host_timezone=$(timedatectl show -p Timezone --value 2>/dev/null || echo unknown)"

echo
echo "=== reboot-required ==="
if [[ -f /var/run/reboot-required ]]; then
  echo "reboot_required=YES"
  if [[ -f /var/run/reboot-required.pkgs ]]; then
    echo "reboot_required_pkgs=$(tr '\n' ' ' </var/run/reboot-required.pkgs | sed 's/ *$//')"
  fi
else
  echo "reboot_required=NO"
fi

echo
echo "=== disk / inode / memory ==="
df -hT / /var /var/lib /var/lib/docker /var/backups /tmp 2>/dev/null || df -hT /
df -i / /var /var/lib /var/lib/docker /var/backups 2>/dev/null || true
echo "--- free ---"
free -h || true
echo "swap=$(awk '/SwapTotal/{print $2}' /proc/meminfo)"
echo "--- docker disk ---"
docker system df 2>/dev/null || true

echo
echo "=== systemd failed ==="
systemctl --failed --no-pager --plain || true
echo "--- critical units ---"
for u in docker.service ssh.service fail2ban.service zabbix-agent.service \
  zabbix-agent-timeweb.service unattended-upgrades.service vizium-iptables.service \
  actions.runner.*.service vizium-backup.service vizium-backup.timer \
  vizium-gitflic-mirror.timer; do
  state="$(systemctl is-active "$u" 2>/dev/null || echo missing)"
  enabled="$(systemctl is-enabled "$u" 2>/dev/null || echo missing)"
  echo "unit=${u} active=${state} enabled=${enabled}"
done
echo "--- runner units ---"
systemctl list-units --type=service --all --no-pager --plain 2>/dev/null | grep -i 'actions.runner\|github-runner' || true

echo
echo "=== containers ==="
docker ps -a --format 'name={{.Names}} status={{.Status}} restart={{.Label "restart"}} image={{.Image}}' || docker ps -a
echo "--- inspect health / restarts / oom / log-opts ---"
while IFS= read -r name; do
  [[ -z "$name" ]] && continue
  docker inspect -f \
    'name={{.Name}} running={{.State.Running}} health={{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}} restarts={{.RestartCount}} oom={{.State.OOMKilled}} restart_policy={{.HostConfig.RestartPolicy.Name}} log_driver={{.HostConfig.LogConfig.Type}} log_max={{index .HostConfig.LogConfig.Config "max-size"}} log_file={{index .HostConfig.LogConfig.Config "max-file"}}' \
    "$name" 2>/dev/null || true
done < <(docker ps -a --format '{{.Names}}')

echo
echo "=== docker / journal size ==="
du -sh /var/lib/docker/containers 2>/dev/null || echo "docker_containers_du=unreadable"
journalctl --disk-usage 2>/dev/null || host_root journalctl --disk-usage 2>/dev/null || echo "journal_du=unreadable"
echo "--- journald config ---"
systemd-analyze cat-config systemd/journald.conf 2>/dev/null | grep -E '^(SystemMaxUse|SystemKeepFree|MaxRetentionSec|Storage)=' || true
grep -hE '^(SystemMaxUse|SystemKeepFree|MaxRetentionSec)=' /etc/systemd/journald.conf /etc/systemd/journald.conf.d/*.conf 2>/dev/null || echo "journald_dropins=none_or_unreadable"

echo
echo "=== backup unit ==="
systemctl cat vizium-backup.service --no-pager 2>/dev/null | gha_redact || echo "backup_service=ABSENT"
systemctl cat vizium-backup.timer --no-pager 2>/dev/null | gha_redact || echo "backup_timer=ABSENT"
systemctl show vizium-backup.service -p Result -p ExecMainStatus -p ActiveState -p SubState \
  -p ExecMainStartTimestamp -p ExecMainExitTimestamp --no-pager 2>/dev/null || true
systemctl show vizium-backup.timer -p UnitFileState -p ActiveState -p SubState \
  -p LastTriggerUSec -p NextElapseUSecRealtime -p TimersCalendar --no-pager 2>/dev/null || true

echo
echo "=== local encrypted backups (names/size/mode only) ==="
LOCAL_DIR=/var/backups/vizium
if [[ -d "$LOCAL_DIR" ]]; then
  stat -c 'dir_mode=%a owner=%U group=%G path=%n' "$LOCAL_DIR"
  find "$LOCAL_DIR" -maxdepth 1 -type f -name 'backup-*.enc' -printf '%T+ %s %m %p\n' 2>/dev/null | sort
  sql_n="$(find "$LOCAL_DIR" -maxdepth 1 -type f -name 'backup-*.sql.enc' | wc -l | tr -d ' ')"
  st_n="$(find "$LOCAL_DIR" -maxdepth 1 -type f -name 'backup-*.storage.tar.gz.enc' | wc -l | tr -d ' ')"
  echo "local_sql_enc_count=${sql_n}"
  echo "local_storage_enc_count=${st_n}"
  latest_sql="$(find "$LOCAL_DIR" -maxdepth 1 -type f -name 'backup-*.sql.enc' -printf '%T@ %s %m %p\n' 2>/dev/null | sort -n | tail -n1 || true)"
  latest_st="$(find "$LOCAL_DIR" -maxdepth 1 -type f -name 'backup-*.storage.tar.gz.enc' -printf '%T@ %s %m %p\n' 2>/dev/null | sort -n | tail -n1 || true)"
  echo "latest_sql=${latest_sql:-MISSING}"
  echo "latest_storage=${latest_st:-MISSING}"
  if [[ -n "${latest_sql:-}" ]]; then
    sql_mode="$(echo "$latest_sql" | awk '{print $3}')"
    sql_age_s="$(echo "$latest_sql" | awk -v now="$(date +%s)" '{printf "%d", now-$1}')"
    echo "latest_sql_age_seconds=${sql_age_s}"
    world_digit="${sql_mode: -1}"
    echo "latest_sql_world_readable=$([[ "$world_digit" != "0" ]] && echo YES || echo NO)"
  fi
else
  echo "local_backup_dir=MISSING"
fi
if [[ -f /etc/vizium/backup.env ]]; then
  stat -c 'backup_env_mode=%a owner=%U group=%G' /etc/vizium/backup.env
  echo "backup_env_keys=$(grep -E '^[A-Za-z_][A-Za-z0-9_]*=' /etc/vizium/backup.env | cut -d= -f1 | paste -sd, -)"
else
  echo "backup_env=MISSING"
fi

echo
echo "=== UI release pointer ==="
if [[ -L /var/www/vizium-space/current ]]; then
  echo "current_symlink=$(readlink -f /var/www/vizium-space/current 2>/dev/null || readlink /var/www/vizium-space/current)"
fi
ls -1dt /var/www/vizium-space/.releases/*/ 2>/dev/null | head -n 8 || ls -1dt /var/www/vizium-space/*/ 2>/dev/null | head -n 8 || echo "releases=unreadable"
bundle="$(grep -oE 'index-[A-Za-z0-9]+\.js' /var/www/vizium-space/current/index.html 2>/dev/null | head -n1 || true)"
echo "on_disk_bundle=${bundle:-unknown}"

echo
echo "=== backup-to-gdrive live dir ==="
if docker inspect supabase-edge-functions >/dev/null 2>&1 || docker inspect supabase-functions >/dev/null 2>&1; then
  fnc="$(docker ps --format '{{.Names}}' | grep -E 'functions|edge' | head -n1 || true)"
  echo "functions_container=${fnc:-none}"
fi
host_root sh -c 'ls -d /root/supabase/docker/volumes/functions/backup-to-gdrive 2>/dev/null || ls -d /var/lib/docker/volumes/*functions*/_data/backup-to-gdrive 2>/dev/null || echo gdrive_dir=ABSENT_OR_UNREADABLE'

echo
echo "=== zabbix / docker engine ==="
dpkg-query -W -f='docker-ce=${Version}\n' docker-ce 2>/dev/null || docker version --format 'docker_engine={{.Server.Version}}' 2>/dev/null || true
systemctl is-active zabbix-agent-timeweb.service 2>/dev/null || systemctl is-active zabbix-agent.service 2>/dev/null || echo zabbix=unknown
if [[ -f /etc/zabbix/zabbix_agentd.conf ]]; then
  grep -E '^(Server|ServerActive|Hostname|TLSConnect|AllowKey|DenyKey)=' /etc/zabbix/zabbix_agentd.conf 2>/dev/null | sed 's/=.*/=SET/' || true
  echo "zabbix_server=$(grep -E '^Server=' /etc/zabbix/zabbix_agentd.conf 2>/dev/null | cut -d= -f2- || echo unreadable)"
fi

echo
echo "=== log secret scan (counts only) ==="
scan_count() {
  local kind="$1"
  local pattern="$2"
  local n
  n="$(docker ps --format '{{.Names}}' | while read -r c; do docker logs --tail 400 "$c" 2>/dev/null || true; done | grep -Eic "$pattern" || true)"
  echo "log_hits_${kind}=${n:-0}"
}
scan_count jwt 'eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}'
scan_count service_role 'service_role'
scan_count authorization 'Authorization: Bearer'
scan_count otp '"otp"|otp_code|email_otp'
scan_count smtp_pass 'SMTP_(PASS|PASSWORD)|MAIL_PASS'

echo
echo "=== postgres settings (names only) ==="
docker exec supabase-db psql -U supabase_admin -d postgres -Atc \
  "SELECT name||'='||setting FROM pg_settings WHERE name IN ('log_min_duration_statement','log_statement','log_connections','log_disconnections','log_lock_waits','log_checkpoints')" \
  2>/dev/null || echo "pg_settings=unreadable"
docker exec supabase-db psql -U supabase_admin -d postgres -Atc \
  "SELECT 'db_size='||pg_size_pretty(pg_database_size('postgres'))" \
  2>/dev/null || true
docker exec supabase-db psql -U supabase_admin -d postgres -Atc \
  "SELECT relname||'='||pg_size_pretty(pg_total_relation_size(oid)) FROM pg_class WHERE relkind='r' AND relnamespace='public'::regnamespace ORDER BY pg_total_relation_size(oid) DESC LIMIT 12" \
  2>/dev/null || true
docker exec supabase-db psql -U supabase_admin -d postgres -Atc \
  "SELECT 'abuse_rate_buckets='||count(*) FROM public.abuse_rate_buckets" \
  2>/dev/null || echo "abuse_rate_buckets=missing_or_unreadable"

echo
echo "=== storage object classification (prefixes, no paths) ==="
docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -At <<'SQL' || echo "orphan_sql=FAIL"
SELECT 'objects_total='||count(*) FROM storage.objects;
SELECT 'files_rows='||count(*) FROM public.files;
SELECT 'objects_without_files='||count(*)
FROM storage.objects o
LEFT JOIN public.files f
  ON f.storage_path = o.name
  OR f.storage_path = (o.bucket_id || '/' || o.name)
WHERE f.id IS NULL;
SELECT 'class='||class||' n='||n
FROM (
  SELECT
    CASE
      WHEN o.bucket_id = 'consent-logs' THEN 'EXPECTED_LEGAL'
      WHEN o.bucket_id = 'avatars' THEN 'EXPECTED_AVATAR'
      WHEN o.bucket_id = 'deletion-archive' THEN 'EXPECTED_ARCHIVE'
      WHEN o.bucket_id = 'legacy-yandex-archive' THEN 'EXPECTED_LEGACY'
      WHEN o.name LIKE '%/legal/%' THEN 'EXPECTED_LEGAL'
      WHEN o.name LIKE '%/COVER/%' THEN 'EXPECTED_COVER'
      WHEN o.name LIKE '%/QUESTIONNAIRE/%' THEN 'EXPECTED_QUESTIONNAIRE'
      WHEN o.name LIKE '%/chat/%' THEN 'EXPECTED_CHAT'
      WHEN o.bucket_id = 'chat-attachments' THEN 'EXPECTED_CHAT'
      ELSE 'UNKNOWN_OR_ORPHAN'
    END AS class,
    count(*) AS n
  FROM storage.objects o
  LEFT JOIN public.files f
    ON f.storage_path = o.name
    OR f.storage_path = (o.bucket_id || '/' || o.name)
  WHERE f.id IS NULL
  GROUP BY 1
) s
ORDER BY 1;
SQL

echo
echo "=== S3 object lock (names only) ==="
if [[ -f "$HERE/../../scripts/check-s3-object-lock.sh" ]]; then
  bash "$HERE/../../scripts/check-s3-object-lock.sh" 2>&1 | gha_redact | sed -E 's/(bucket|endpoint)=.*/\1=REDACTED/' || echo "object_lock_check=FAIL"
fi

echo
echo "PROGRAM10_BASELINE_OK"
