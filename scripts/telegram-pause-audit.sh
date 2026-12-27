#!/usr/bin/env bash
# Fixed Telegram pause audit for the self-hosted runner.
# Refuses every ref except refs/heads/main before Docker or psql.
set -euo pipefail

if [ "$#" -ne 0 ]; then
  printf '%s\n' TELEGRAM_PAUSE_AUDIT_ARGS_REJECTED
  exit 1
fi

case "${GITHUB_REF-}" in
  refs/heads/main) ;;
  *)
    printf '%s\n' TELEGRAM_PAUSE_AUDIT_REF_REJECTED
    exit 1
    ;;
esac

cd "$(dirname "$0")/.."

python3 scripts/telegram-pause-audit-selftest.py

gate_out="$(python3 scripts/vps-telegram-outbound-gate.py)"
if [ "$gate_out" != "TELEGRAM_OUTBOUND_PAUSED_OK" ]; then
  printf '%s\n' TELEGRAM_OUTBOUND_GATE_FAILED
  exit 1
fi
printf '%s\n' TELEGRAM_OUTBOUND_PAUSED_OK

cleanup() {
  docker exec supabase-db rm -f /tmp/telegram-pause-audit.sql >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker cp scripts/telegram-pause-audit.sql supabase-db:/tmp/telegram-pause-audit.sql
docker exec supabase-db psql \
  -U supabase_admin \
  -d postgres \
  -q \
  -t \
  -A \
  -f /tmp/telegram-pause-audit.sql
