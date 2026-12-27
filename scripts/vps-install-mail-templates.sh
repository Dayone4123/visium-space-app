#!/bin/bash
# Install the OTP template and recreate only the template server and auth.
# Rollback: copy the newest file from /root/vizium-mail-template-backup
# back to volumes/templates/otp.html. Auth reads that file by URL when a
# letter is sent. Do not recreate any other compose service.
set -euo pipefail
cd /root/supabase/docker
install -d -m 700 /root/vizium-mail-template-backup
if [[ -f volumes/templates/otp.html ]]; then
  stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  cp -a volumes/templates/otp.html "/root/vizium-mail-template-backup/otp.html.${stamp}"
  chmod 600 "/root/vizium-mail-template-backup/otp.html.${stamp}"
  echo "backup=/root/vizium-mail-template-backup/otp.html.${stamp}"
fi
mkdir -p volumes/templates
cp /tmp/vizium-otp.html volumes/templates/otp.html

python3 << 'PY'
from pathlib import Path
text = Path("/root/supabase/docker/docker-compose.caddy.yml").read_text()
if "templates-server:" not in text:
    raise SystemExit("templates-server is missing; refusing to rewrite compose")
print("caddy overlay already has templates-server")
PY

test -f docker-compose.auth-hardening.yml

# Product mark is https://vizium-space.ru/email-logo.png (site static file).
# Do not upload it into the avatars bucket.

docker compose -f docker-compose.yml -f docker-compose.caddy.yml -f docker-compose.auth-hardening.yml up -d --no-deps --force-recreate templates-server
docker compose -f docker-compose.yml -f docker-compose.caddy.yml -f docker-compose.auth-hardening.yml up -d --no-deps --force-recreate auth
sleep 8
docker exec supabase-auth sh -ceu '
  test "$GOTRUE_RATE_LIMIT_HEADER" = "X-Forwarded-For"
  test "$GOTRUE_RATE_LIMIT_EMAIL_SENT" = "15/1h"
  test "$GOTRUE_RATE_LIMIT_OTP" = "5"
  test "$GOTRUE_RATE_LIMIT_VERIFY" = "8"
  test "$GOTRUE_SMTP_MAX_FREQUENCY" = "60s"
  test "$GOTRUE_MAILER_OTP_EXP" = "300"
  test "$GOTRUE_JWT_EXP" = "900"
  test "$GOTRUE_SECURITY_REFRESH_TOKEN_ROTATION_ENABLED" = "true"
  test "$GOTRUE_SECURITY_REFRESH_TOKEN_REUSE_INTERVAL" = "10"
'
echo "auth_hardening=verified"
echo "=== TEMPLATE FETCH ==="
count="$(docker exec supabase-auth wget -qO- http://templates-server/otp.html | grep -c "ВИЗИУМ" || true)"
test "${count}" -ge 1
echo "template_mark=${count}"
echo "=== TEMPLATE URL ==="
docker exec supabase-auth printenv GOTRUE_MAILER_TEMPLATES_MAGIC_LINK
echo "=== HEALTH ==="
docker ps --filter name=supabase-auth --format "{{.Names}} {{.Status}}"
docker ps --filter name=supabase-mail-templates --format "{{.Names}} {{.Status}}"
echo "=== PUBLIC LOGO ==="
curl -sI "https://vizium-space.ru/email-logo.png" | head -5
echo "Rollback: restore the backup file printed above over volumes/templates/otp.html"
