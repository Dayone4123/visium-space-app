#!/usr/bin/env bash
# Read-only source counts for one file and two requests in the 2026-09-28 window.
# Refuses every ref except refs/heads/main before Docker or psql.
set -euo pipefail

if [ "$#" -ne 0 ]; then
  printf '%s\n' FILE_SOURCE_AUDIT_ARGS_REJECTED
  exit 1
fi

case "${GITHUB_REF-}" in
  refs/heads/main) ;;
  *)
    printf '%s\n' FILE_SOURCE_AUDIT_REF_REJECTED
    exit 1
    ;;
esac

cd "$(dirname "$0")/../.."

python3 .github/scripts/deletion-file-source-audit-selftest.py

gate_code=0
gate_raw="$(python3 scripts/vps-telegram-outbound-gate.py 2>/dev/null)" || gate_code=$?
if ! printf '%s\n%s\n' "$gate_code" "$gate_raw" | python3 .github/scripts/deletion-file-source-audit-selftest.py --gate-status >/dev/null 2>&1; then
  printf '%s\n' TELEGRAM_OUTBOUND_GATE_FAILED
  exit 1
fi
printf '%s\n' TELEGRAM_OUTBOUND_PAUSED_OK

if ! result="$(
  docker exec -i supabase-db psql \
    -U supabase_admin \
    -d postgres \
    -q \
    -t \
    -A \
    -v ON_ERROR_STOP=1 \
    -f - \
    < .github/scripts/deletion-file-source-audit.sql \
    2>/dev/null
)"; then
  printf '%s\n' FILE_SOURCE_AUDIT_FAILED
  exit 1
fi

printf '%s' "$result" | python3 .github/scripts/deletion-file-source-audit-selftest.py --check-output
