#!/bin/bash
# Local PostgreSQL only. Creates and drops two empty databases. Does not touch production.
set -euo pipefail
cd "$(dirname "$0")/.."

if ! command -v psql >/dev/null; then
  echo "psql is required" >&2
  exit 1
fi

run_db() {
  local name="$1"
  local phase="$2"
  sudo -u postgres dropdb --if-exists "$name" >/dev/null
  sudo -u postgres createdb "$name" >/dev/null
  sudo -u postgres psql -v ON_ERROR_STOP=1 -q -d "$name" -f scripts/user-deletion-request-regression-setup.sql
  if [[ "$phase" == "broken" ]]; then
    sudo -u postgres psql -v ON_ERROR_STOP=1 -q -d "$name" -f scripts/user-deletion-request-regression-before.sql
  fi
  sudo -u postgres psql -v ON_ERROR_STOP=1 -q -d "$name" -f supabase/migrations/20260926190000_keep_linked_deletion_requests.sql
  sudo -u postgres psql -v ON_ERROR_STOP=1 -q -d "$name" -v phase="$phase" -f scripts/user-deletion-request-regression-after.sql
  sudo -u postgres dropdb "$name" >/dev/null
  echo "PASS $name"
}

run_db vizium_del_clean clean
run_db vizium_del_broken broken
echo "user-deletion-request-regression OK"
