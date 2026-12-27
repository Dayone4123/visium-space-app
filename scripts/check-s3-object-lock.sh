#!/usr/bin/env bash
# Check Timeweb S3 versioning / Object Lock using /etc/vizium/backup.env
set -euo pipefail
BACKUP_ENV="${BACKUP_ENV:-/etc/vizium/backup.env}"
[[ -f "$BACKUP_ENV" ]] || { echo "missing ${BACKUP_ENV}"; exit 1; }

eval "$(python3 - "$BACKUP_ENV" <<'PY'
import sys
from pathlib import Path
allowed = {
    "S3_ENDPOINT", "S3_BUCKET", "S3_ACCESS_KEY", "S3_SECRET_KEY", "S3_REGION",
}
raw = Path(sys.argv[1]).read_text(encoding="utf-8")
for line in raw.splitlines():
    s = line.strip()
    if not s or s.startswith("#") or "=" not in s:
        continue
    key, val = s.split("=", 1)
    key = key.strip()
    if key not in allowed:
        continue
    val = val.strip().strip("\"'")
    print(f"export {key}={val!r}")
PY
)"

: "${S3_ENDPOINT:?}" "${S3_BUCKET:?}" "${S3_ACCESS_KEY:?}" "${S3_SECRET_KEY:?}"
export AWS_ACCESS_KEY_ID="$S3_ACCESS_KEY"
export AWS_SECRET_ACCESS_KEY="$S3_SECRET_KEY"
export AWS_DEFAULT_REGION="${S3_REGION:-ru-1}"
export AWS_EC2_METADATA_DISABLED=true

echo "bucket=${S3_BUCKET} endpoint=${S3_ENDPOINT}"
echo "--- versioning ---"
aws s3api get-bucket-versioning --bucket "$S3_BUCKET" --endpoint-url "$S3_ENDPOINT" || true
echo "--- object lock ---"
if aws s3api get-object-lock-configuration --bucket "$S3_BUCKET" --endpoint-url "$S3_ENDPOINT"; then
  echo "Object Lock: configured"
else
  echo "Object Lock: not available or not enabled."
  echo "In Timeweb Cloud: Object Storage → bucket → Versioning = On."
  echo "If the panel has Object Lock / Legal Hold, enable GOVERNANCE for backup-*.enc."
  echo "If there is no Object Lock: create a second S3 key without DeleteObject and use it in backup.env."
fi
