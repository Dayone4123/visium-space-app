#!/usr/bin/env bash
# Read-only S3 deletion audit. No env writes, no systemd, no backup, no deletes.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=/dev/null
source "$HERE/gha-backup-lib.sh"

echo "=== read-only S3 audit ==="
id
echo "date_msk=$(TZ=Europe/Moscow date '+%Y-%m-%d %H:%M:%S %z %Z')"
echo "host_timezone=$(timedatectl show -p Timezone --value 2>/dev/null || echo unknown)"

for name in S3_ENDPOINT S3_BUCKET S3_ACCESS_KEY S3_SECRET_KEY; do
  if [[ -z "${!name:-}" ]]; then
    echo "GHA_SECRET ${name}=MISSING"
    exit 1
  fi
  echo "GHA_SECRET ${name}=PRESENT"
done

export_aws_from_process
python3 "$HERE/s3-audit-delete-markers.py"
echo "AUDIT_PHASE=PASS"
