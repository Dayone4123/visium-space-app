#!/usr/bin/env bash
# Read-only counts of deletion-archive prefixes that have no archive row.
# Refuses every ref except refs/heads/main before Docker or psql.
set -euo pipefail

if [ "$#" -ne 0 ]; then
  printf '%s\n' ORPHAN_DISCOVER_ARGS_REJECTED
  exit 1
fi

case "${GITHUB_REF-}" in
  refs/heads/main) ;;
  *)
    printf '%s\n' ORPHAN_DISCOVER_REF_REJECTED
    exit 1
    ;;
esac

cd "$(dirname "$0")/.."

python3 scripts/deletion-archive-orphan-discover-selftest.py

gate_out="$(python3 scripts/vps-telegram-outbound-gate.py)"
if [ "$gate_out" != "TELEGRAM_OUTBOUND_PAUSED_OK" ]; then
  printf '%s\n' TELEGRAM_OUTBOUND_GATE_FAILED
  exit 1
fi
printf '%s\n' TELEGRAM_OUTBOUND_PAUSED_OK

cleanup() {
  docker exec supabase-db rm -f /tmp/deletion-archive-orphan-discover.sql >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker cp scripts/deletion-archive-orphan-discover.sql supabase-db:/tmp/deletion-archive-orphan-discover.sql
result="$(
  docker exec supabase-db psql \
    -U supabase_admin \
    -d postgres \
    -q \
    -t \
    -A \
    -f /tmp/deletion-archive-orphan-discover.sql
)"

printf '%s' "$result" | python3 -c '
import re, sys
text = sys.stdin.read()
pattern = re.compile(r"ORPHAN_PREFIX_COUNT=[0-9]+ ORPHAN_OBJECT_COUNT=[0-9]+ LINKED_OBJECT_COUNT=[0-9]+ OTHER_PREFIX_COUNT=[0-9]+")
if not re.fullmatch(pattern, text):
    print("ORPHAN_DISCOVER_OUTPUT_REJECTED")
    raise SystemExit(1)
print(text)
'
