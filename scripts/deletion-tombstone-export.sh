#!/usr/bin/env bash
set -euo pipefail
umask 077

BACKUP_ENV="${BACKUP_ENV:-/etc/vizium/backup.env}"
[[ -r "$BACKUP_ENV" ]] || { echo "tombstone env unavailable" >&2; exit 1; }
while IFS= read -r -d '' key && IFS= read -r -d '' value; do
  printf -v "$key" '%s' "$value"; export "$key"
done < <(python3 - "$BACKUP_ENV" <<'PY'
import sys
from pathlib import Path
allowed={"BACKUP_PASSWORD","S3_ENDPOINT","S3_BUCKET","S3_ACCESS_KEY","S3_SECRET_KEY","S3_PREFIX","S3_REGION","LOCAL_BACKUP_DIR"}
text=Path(sys.argv[1]).read_text(encoding="utf-8-sig")
out=sys.stdout.buffer
for line in text.splitlines():
    line=line.strip()
    if not line or line.startswith("#") or "=" not in line: continue
    key,value=line.split("=",1); key=key.strip(); value=value.strip()
    if key not in allowed: continue
    if len(value)>=2 and value[0]==value[-1] and value[0] in "\"'": value=value[1:-1]
    out.write(key.encode()+b"\0"+value.encode()+b"\0")
PY
)
: "${BACKUP_PASSWORD:?}" "${S3_ENDPOINT:?}" "${S3_BUCKET:?}" "${S3_ACCESS_KEY:?}" "${S3_SECRET_KEY:?}"

state_dir=/var/lib/vizium
install -d -m 700 "$state_dir"
work="$(mktemp -d /tmp/vizium-tombstones.XXXXXX)"
trap 'rm -rf -- "$work"' EXIT
plain="$work/tombstones.ndjson"
docker exec supabase-db psql -U supabase_admin -d postgres -Atc "
SELECT jsonb_build_object(
  'id', a.id, 'kind', a.kind, 'entity_type', a.entity_type, 'entity_id', a.entity_id,
  'target_user_id', a.target_user_id, 'target_project_id', a.target_project_id,
  'created_at', a.created_at, 'storage_prefix_user_id',
    CASE WHEN a.entity_type IN ('CLIENT','DESIGNER') THEN a.target_user_id END,
  'storage_objects', COALESCE((
    SELECT jsonb_agg(jsonb_build_object('bucket', i.source_bucket, 'path', i.source_object_path)
                     ORDER BY i.source_bucket, i.source_object_path)
    FROM public.project_deletion_job_items i
    WHERE i.job_id = NULLIF(a.snapshot->>'job_id','')::uuid
  ), '[]'::jsonb)
)::text
FROM public.deletion_archives a
WHERE a.status IN ('ARCHIVED','COMPLETED')
  AND a.entity_type IN ('PROJECT','CLIENT','DESIGNER')
ORDER BY a.created_at, a.id;" >"$plain"

hash="$(sha256sum "$plain" | awk '{print $1}')"
status_file="$state_dir/deletion-tombstones.status"
latest_backup_epoch=0
if [[ -d "${LOCAL_BACKUP_DIR:-/var/backups/vizium}" ]]; then
  latest_backup_epoch="$(find "${LOCAL_BACKUP_DIR:-/var/backups/vizium}" -maxdepth 1 -type f -name 'backup-*.sql.enc' -printf '%T@\n' 2>/dev/null | sort -n | tail -n1 | cut -d. -f1)"
  latest_backup_epoch="${latest_backup_epoch:-0}"
fi
if [[ -f "$state_dir/deletion-tombstones.sha256" && -f "$status_file" ]] \
   && [[ "$(cat "$state_dir/deletion-tombstones.sha256")" = "$hash" ]]; then
  status_epoch="$(stat -c %Y "$status_file")"
  age="$(( $(date -u +%s) - status_epoch ))"
  if [[ "$age" -lt 300 && "$status_epoch" -ge "$latest_backup_epoch" ]]; then
    exit 0
  fi
fi
stamp="$(date -u +'%Y%m%dT%H%M%SZ')"
enc="$work/deletion-tombstones-${stamp}.ndjson.enc"
manifest="$work/deletion-tombstones-${stamp}.manifest.json"
openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -in "$plain" -out "$enc" -pass env:BACKUP_PASSWORD
export AWS_ACCESS_KEY_ID="$S3_ACCESS_KEY" AWS_SECRET_ACCESS_KEY="$S3_SECRET_KEY"
export AWS_DEFAULT_REGION="${S3_REGION:-ru-1}" AWS_EC2_METADATA_DISABLED=true
key="${S3_PREFIX:-}deletion-tombstones/$(basename "$enc")"
manifest_key="${S3_PREFIX:-}deletion-tombstones/$(basename "$manifest")"
export VIZIUM_TOMBSTONE_PLAIN="$plain" VIZIUM_TOMBSTONE_ENC="$enc" VIZIUM_TOMBSTONE_MANIFEST="$manifest"
export VIZIUM_TOMBSTONE_KEY="$key" VIZIUM_TOMBSTONE_STAMP="$stamp"
python3 - <<'PY'
import hashlib, hmac, json, os
from datetime import datetime, timezone
from pathlib import Path

plain = Path(os.environ['VIZIUM_TOMBSTONE_PLAIN']).read_bytes()
ciphertext = Path(os.environ['VIZIUM_TOMBSTONE_ENC']).read_bytes()
rows = [json.loads(line) for line in plain.splitlines() if line.strip()]
body = {
    'version': 1,
    'sequence': os.environ['VIZIUM_TOMBSTONE_STAMP'],
    'exported_at': datetime.now(timezone.utc).isoformat().replace('+00:00', 'Z'),
    'object_key': os.environ['VIZIUM_TOMBSTONE_KEY'],
    'ciphertext_sha256': hashlib.sha256(ciphertext).hexdigest(),
    'plaintext_sha256': hashlib.sha256(plain).hexdigest(),
    'row_count': len(rows),
    'max_created_at': max((str(row.get('created_at') or '') for row in rows), default=''),
}
canonical = json.dumps(body, sort_keys=True, separators=(',', ':')).encode()
key = hashlib.pbkdf2_hmac('sha256', os.environ['BACKUP_PASSWORD'].encode(), b'vizium-tombstone-hmac-v1', 200000, 32)
body['hmac_sha256'] = hmac.new(key, canonical, hashlib.sha256).hexdigest()
Path(os.environ['VIZIUM_TOMBSTONE_MANIFEST']).write_text(json.dumps(body, sort_keys=True, separators=(',', ':')) + '\n', encoding='utf-8')
PY
aws s3 cp "$enc" "s3://${S3_BUCKET}/${key}" --endpoint-url "$S3_ENDPOINT" --only-show-errors
aws s3 cp "$manifest" "s3://${S3_BUCKET}/${manifest_key}" --endpoint-url "$S3_ENDPOINT" --only-show-errors
install -m 600 "$enc" "$state_dir/deletion-tombstones-latest.ndjson.enc"
install -m 600 "$manifest" "$state_dir/deletion-tombstones-latest.manifest.json"
printf '%s\n' "$hash" >"$state_dir/deletion-tombstones.sha256"
printf 'exported_at=%s\nobject_key=%s\nmanifest_key=%s\nplaintext_sha256=%s\n' "$stamp" "$key" "$manifest_key" "$hash" >"$status_file"
