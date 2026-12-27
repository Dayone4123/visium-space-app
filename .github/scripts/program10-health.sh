#!/usr/bin/env bash
# Non-destructive production health checks. No account creation.
set -euo pipefail

fail=0
ok() { echo "HEALTH_OK $*"; }
bad() { echo "HEALTH_FAIL $*"; fail=1; }

front_tmp="$(mktemp /tmp/p10-front.XXXXXX.html)"
trap 'rm -f -- "$front_tmp"' EXIT
code="$(curl -sS -o "$front_tmp" -w '%{http_code}' --max-time 20 https://vizium-space.ru/ || echo 000)"
if [[ "$code" == "200" ]]; then ok "frontend 200"; else bad "frontend ${code}"; fi
csp="$(curl -sSI --max-time 20 https://vizium-space.ru/ | tr -d '\r' | awk -F': ' 'tolower($1)=="content-security-policy"{print $2}')"
case "$csp" in
  default-src\ \'self\'*) ok "csp_default_src" ;;
  *) bad "csp_missing_default_src" ;;
esac
bundle="$(grep -oE 'index-[A-Za-z0-9]+\.js' "$front_tmp" | head -n1 || true)"
echo "live_bundle=${bundle:-unknown}"

api="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 20 https://api.vizium-space.ru/auth/v1/health || echo 000)"
echo "auth_health=${api}"
[[ "$api" == "200" || "$api" == "401" ]] && ok "auth_reachable" || bad "auth_health ${api}"

rest="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 20 \
  -H 'apikey: invalid' -H 'Authorization: Bearer invalid' \
  https://api.vizium-space.ru/rest/v1/projects?select=id || echo 000)"
echo "rest_invalid_auth=${rest}"
[[ "$rest" == "401" || "$rest" == "403" ]] && ok "rest_rejects_invalid" || bad "rest_invalid ${rest}"

edge="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 20 \
  -X POST https://api.vizium-space.ru/functions/v1/otp-captcha || echo 000)"
echo "edge_otp_captcha_noauth=${edge}"
[[ "$edge" == "400" || "$edge" == "401" ]] && ok "edge_reachable" || bad "edge ${edge}"

expiry="$(echo | openssl s_client -servername vizium-space.ru -connect vizium-space.ru:443 2>/dev/null | openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2 || true)"
echo "cert_enddate=${expiry:-unknown}"
if [[ -n "$expiry" ]]; then
  exp_epoch="$(date -d "$expiry" +%s)"
  now="$(date +%s)"
  days=$(( (exp_epoch - now) / 86400 ))
  echo "cert_days_remaining=${days}"
  if [[ "$days" -lt 14 ]]; then bad "cert_expiry ${days}d"; else ok "cert_expiry ${days}d"; fi
fi

db_up="$(docker inspect -f '{{.State.Running}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' supabase-db 2>/dev/null || echo missing)"
echo "supabase_db=${db_up}"
docker exec supabase-db pg_isready -U supabase_admin >/dev/null 2>&1 && ok "postgres_ready" || bad "postgres_ready"

pooler="$(docker inspect -f '{{.State.Running}}' supabase-pooler 2>/dev/null || docker inspect -f '{{.State.Running}}' supabase-supavisor 2>/dev/null || echo missing)"
echo "pooler_running=${pooler}"

disk_pct="$(df -P / | awk 'NR==2{gsub("%","",$5); print $5}')"
echo "root_disk_pct=${disk_pct}"
[[ "${disk_pct:-100}" -lt 85 ]] && ok "disk ${disk_pct}%" || bad "disk ${disk_pct}%"

inode_pct="$(df -Pi / | awk 'NR==2{gsub("%","",$5); print $5}')"
echo "root_inode_pct=${inode_pct}"
[[ "${inode_pct:-100}" -lt 85 ]] && ok "inodes ${inode_pct}%" || bad "inodes ${inode_pct}%"

LOCAL_DIR=/var/backups/vizium
latest="$(find "$LOCAL_DIR" -maxdepth 1 -type f -name 'backup-*.sql.enc' -printf '%T@\n' 2>/dev/null | sort -n | tail -n1 || true)"
if [[ -n "$latest" ]]; then
  age="$(awk -v now="$(date +%s)" -v t="$latest" 'BEGIN{printf "%d", now-t}')"
  echo "backup_age_seconds=${age}"
  [[ "$age" -le $((36 * 3600)) ]] && ok "backup_fresh" || bad "backup_stale ${age}s"
else
  bad "backup_missing"
fi

if docker exec supabase-edge-functions test ! -e /home/deno/functions/backup-to-gdrive; then
  ok "backup_to_gdrive_absent"
else
  bad "backup_to_gdrive_present"
fi

status_dir=/var/lib/vizium
if [[ -d "$status_dir" && -w "$status_dir" ]]; then
  umask 077
  printf '{"ts":"%s","frontend":"%s","csp_ok":%s,"disk":%s,"fail":%s}\n' \
    "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$code" \
    "$([[ "$csp" == default-src\ \'self\'* ]] && echo true || echo false)" \
    "$disk_pct" "$fail" >"$status_dir/ops-status.json" || true
  chmod 640 "$status_dir/ops-status.json" 2>/dev/null || true
fi

if [[ "$fail" -ne 0 ]]; then
  echo "PROGRAM10_HEALTH_FAIL"
  exit 1
fi
echo "PROGRAM10_HEALTH_OK"
