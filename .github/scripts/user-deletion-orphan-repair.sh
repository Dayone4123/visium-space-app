#!/usr/bin/env bash
# User-deletion orphan repair. No xtrace. No SQL arguments. No secret echo.
set -euo pipefail
umask 077

if [ "$#" -ne 0 ]; then
  printf '%s\n' ORPHAN_REPAIR_ARGS_REJECTED
  exit 1
fi

case "${GITHUB_REF-}" in
  refs/heads/main) ;;
  *)
    printf '%s\n' ORPHAN_REPAIR_REF_REJECTED
    exit 1
    ;;
esac

case "${ORPHAN_REPAIR_PHASE-}" in
  discover-dry-run|apply) ;;
  *)
    printf '%s\n' ORPHAN_REPAIR_PHASE_REJECTED
    exit 1
    ;;
esac

cd "$(dirname "$0")/../.."

python3 .github/scripts/user-deletion-orphan-repair-selftest.py
exec python3 .github/scripts/user-deletion-orphan-repair.py
