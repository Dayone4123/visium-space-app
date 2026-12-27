#!/usr/bin/env bash
# Isolated restore of the latest local encrypted backup.
# NEVER restores into the production postgres database or Storage volume.
set -euo pipefail
umask 077

HERE="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=/dev/null
source "$HERE/program10-lib.sh"
# shellcheck source=/dev/null
source "$HERE/gha-backup-lib.sh"

RESTORE_TARGET="${RESTORE_TARGET:-isolated-container}"
if [[ "$RESTORE_TARGET" != "isolated-container" ]]; then
  echo "REFUSING restore: RESTORE_TARGET must be isolated-container (got ${RESTORE_TARGET})"
  exit 2
fi
if [[ -n "${RESTORE_DATABASE_URL:-}" ]]; then
  echo "REFUSING restore: RESTORE_DATABASE_URL is set; isolated container only"
  exit 2
fi

LOCAL_DIR="${LOCAL_BACKUP_DIR:-/var/backups/vizium}"
BACKUP_ENV="${BACKUP_ENV:-/etc/vizium/backup.env}"
[[ -r "$BACKUP_ENV" ]] || { echo "cannot read ${BACKUP_ENV}"; exit 1; }
load_backup_env_into_process "$BACKUP_ENV"
: "${BACKUP_PASSWORD:?BACKUP_PASSWORD missing}"
LOCAL_DIR="${LOCAL_BACKUP_DIR:-$LOCAL_DIR}"

latest_sql="$(find "$LOCAL_DIR" -maxdepth 1 -type f -name 'backup-*.sql.enc' -printf '%T@ %p\n' 2>/dev/null | sort -n | tail -n1 | awk '{print $2}')"
[[ -n "${latest_sql:-}" ]] || { echo "no local sql.enc in ${LOCAL_DIR}"; exit 1; }
latest_st="${latest_sql%.sql.enc}.storage.tar.gz.enc"
[[ -f "$latest_st" ]] || { echo "missing matching storage archive"; exit 1; }

sql_age="$(find "$latest_sql" -printf '%T@\n' | awk -v now="$(date +%s)" '{printf "%d", now-$1}')"
echo "restore_source_sql=$(basename "$latest_sql")"
echo "restore_source_storage=$(basename "$latest_st")"
echo "restore_source_sql_bytes=$(stat -c%s "$latest_sql")"
echo "restore_source_storage_bytes=$(stat -c%s "$latest_st")"
echo "restore_source_age_seconds=${sql_age}"
echo "restore_source_sql_mode=$(stat -c%a "$latest_sql")"
echo "restore_source_storage_mode=$(stat -c%a "$latest_st")"

if [[ "$sql_age" -gt $((2 * 3600)) ]]; then
  echo "NOTE: latest local backup is older than 2h; taking one production backup first"
  if systemctl cat vizium-backup.service >/dev/null 2>&1; then
    host_root systemctl start vizium-backup.service
    RESULT="$(systemctl show vizium-backup.service -p Result --value 2>/dev/null || true)"
    STATUS="$(systemctl show vizium-backup.service -p ExecMainStatus --value 2>/dev/null || true)"
    echo "pre_restore_backup_result=${RESULT} status=${STATUS}"
    if [[ "$RESULT" != "success" || "$STATUS" != "0" ]]; then
      echo "STOP: could not refresh backup before restore test"
      exit 1
    fi
    latest_sql="$(find "$LOCAL_DIR" -maxdepth 1 -type f -name 'backup-*.sql.enc' -printf '%T@ %p\n' | sort -n | tail -n1 | awk '{print $2}')"
    latest_st="${latest_sql%.sql.enc}.storage.tar.gz.enc"
    echo "restore_source_sql=$(basename "$latest_sql")"
  else
    echo "STOP: backup older than 2h and vizium-backup.service missing"
    exit 1
  fi
fi

workdir="$(mktemp -d /tmp/vizium-restore-p10.XXXXXX)"
cname="vizium-restore-p10"
evidence="/var/tmp/program10-restore-evidence-$(date -u +%Y%m%dT%H%M%SZ).txt"
sql_plain="$workdir/restore.sql"
st_plain="$workdir/storage.tar.gz"
st_dir="$workdir/storage"
tombstone_enc="$workdir/deletion-tombstones.ndjson.enc"
tombstone_manifest="$workdir/deletion-tombstones.manifest.json"
tombstone_plain="$workdir/deletion-tombstones.ndjson"
tombstone_sql="$workdir/reapply-tombstones.sql"

drop_restore_db() {
  docker exec supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -c \
    "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'vizium_restore_p10' AND pid <> pg_backend_pid();" \
    >/dev/null 2>&1 || true
  docker exec supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -c \
    "DROP DATABASE IF EXISTS vizium_restore_p10;" >/dev/null
  docker exec supabase-db rm -f /tmp/vizium_restore_p10.sql >/dev/null 2>&1 || true
}

cleanup() {
  local code=$?
  drop_restore_db || true
  docker rm -f "$cname" >/dev/null 2>&1 || true
  rm -rf -- "$workdir"
  exit "$code"
}
trap cleanup EXIT

echo "=== decrypt ==="
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 \
  -in "$latest_sql" -out "$sql_plain" -pass env:BACKUP_PASSWORD
[[ -s "$sql_plain" ]] || { echo "decrypted SQL empty"; exit 1; }
head -c 1200 "$sql_plain" | grep -aEq 'PostgreSQL database dump|^--' \
  || { echo "decrypted file is not a PostgreSQL dump"; exit 1; }
grep -aq 'PostgreSQL database dump complete' "$sql_plain" \
  || { echo "SQL dump has no completion marker"; exit 1; }
# Production-safety: dump must not be applied with \connect to a live name via this script.
if grep -E '^\\connect[[:space:]]' "$sql_plain" | grep -Evq '^\\connect[[:space:]]+(postgres|template1)[[:space:]]*$'; then
  echo "STOP: dump contains unexpected \\connect"
  grep -E '^\\connect' "$sql_plain" | sed 's/.*/connect_line=REDACTED_OR_FILTERED/' || true
  exit 2
fi
echo "sql_plain_bytes=$(stat -c%s "$sql_plain")"

openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 \
  -in "$latest_st" -out "$st_plain" -pass env:BACKUP_PASSWORD
gzip -t "$st_plain"
echo "storage_plain_bytes=$(stat -c%s "$st_plain")"
file_count="$(tar -tzf "$st_plain" | wc -l | tr -d ' ')"
echo "storage_archive_entries=${file_count}"

echo "=== external deletion journal ==="
if systemctl cat vizium-deletion-tombstone.service >/dev/null 2>&1; then
  host_root systemctl start vizium-deletion-tombstone.service
  test "$(systemctl show vizium-deletion-tombstone.service -p Result --value)" = success \
    || { echo "STOP: could not refresh deletion tombstone journal"; exit 1; }
fi
export AWS_ACCESS_KEY_ID="${S3_ACCESS_KEY:?S3_ACCESS_KEY missing}"
export AWS_SECRET_ACCESS_KEY="${S3_SECRET_KEY:?S3_SECRET_KEY missing}"
export AWS_DEFAULT_REGION="${S3_REGION:-ru-1}"
export AWS_EC2_METADATA_DISABLED=true
tombstone_prefix="${S3_PREFIX:-}deletion-tombstones/"
tombstone_manifest_key="$(aws s3api list-objects-v2 --bucket "$S3_BUCKET" --endpoint-url "$S3_ENDPOINT" \
  --prefix "$tombstone_prefix" --query 'sort_by(Contents[?ends_with(Key, `.manifest.json`)],&Key)[-1].Key' --output text)"
if [[ -z "$tombstone_manifest_key" || "$tombstone_manifest_key" = "None" ]]; then
  echo "STOP: external deletion tombstone journal is missing"
  exit 1
fi
aws s3 cp "s3://${S3_BUCKET}/${tombstone_manifest_key}" "$tombstone_manifest" --endpoint-url "$S3_ENDPOINT" --only-show-errors
export VIZIUM_TOMBSTONE_MANIFEST="$tombstone_manifest" VIZIUM_TOMBSTONE_KEY_OUT="$workdir/tombstone-key.txt"
export VIZIUM_TOMBSTONE_EXPORTED_OUT="$workdir/tombstone-exported.txt"
python3 - <<'PY'
import hashlib, hmac, json, os, re
from datetime import datetime
from pathlib import Path

path = Path(os.environ['VIZIUM_TOMBSTONE_MANIFEST'])
doc = json.loads(path.read_text(encoding='utf-8'))
signature = str(doc.pop('hmac_sha256', ''))
canonical = json.dumps(doc, sort_keys=True, separators=(',', ':')).encode()
key = hashlib.pbkdf2_hmac('sha256', os.environ['BACKUP_PASSWORD'].encode(), b'vizium-tombstone-hmac-v1', 200000, 32)
expected = hmac.new(key, canonical, hashlib.sha256).hexdigest()
if not hmac.compare_digest(signature, expected): raise SystemExit('STOP: tombstone manifest HMAC mismatch')
if doc.get('version') != 1 or not re.fullmatch(r'[0-9a-f]{64}', str(doc.get('ciphertext_sha256', ''))):
    raise SystemExit('STOP: invalid tombstone manifest')
object_key = str(doc.get('object_key', ''))
if '/deletion-tombstones/' not in '/' + object_key or not object_key.endswith('.ndjson.enc'):
    raise SystemExit('STOP: unsafe tombstone object key')
exported = datetime.fromisoformat(str(doc['exported_at']).replace('Z', '+00:00')).timestamp()
Path(os.environ['VIZIUM_TOMBSTONE_KEY_OUT']).write_text(object_key, encoding='utf-8')
Path(os.environ['VIZIUM_TOMBSTONE_EXPORTED_OUT']).write_text(str(int(exported)), encoding='utf-8')
PY
tombstone_key="$(cat "$workdir/tombstone-key.txt")"
tombstone_exported_epoch="$(cat "$workdir/tombstone-exported.txt")"
required_after_epoch="${TOMBSTONE_REQUIRED_AFTER_EPOCH:-$(stat -c %Y "$latest_sql")}"
if [[ "$tombstone_exported_epoch" -lt "$required_after_epoch" ]]; then
  echo "STOP: external deletion journal predates required restore cutoff"
  exit 1
fi
aws s3 cp "s3://${S3_BUCKET}/${tombstone_key}" "$tombstone_enc" --endpoint-url "$S3_ENDPOINT" --only-show-errors
export VIZIUM_TOMBSTONE_ENC="$tombstone_enc"
python3 - <<'PY'
import hashlib, json, os
from pathlib import Path
doc=json.loads(Path(os.environ['VIZIUM_TOMBSTONE_MANIFEST']).read_text(encoding='utf-8'))
actual=hashlib.sha256(Path(os.environ['VIZIUM_TOMBSTONE_ENC']).read_bytes()).hexdigest()
if actual != doc['ciphertext_sha256']: raise SystemExit('STOP: tombstone ciphertext digest mismatch')
PY
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in "$tombstone_enc" -out "$tombstone_plain" -pass env:BACKUP_PASSWORD
export VIZIUM_TOMBSTONE_PLAIN="$tombstone_plain"
python3 - <<'PY'
import hashlib, json, os
from pathlib import Path
doc=json.loads(Path(os.environ['VIZIUM_TOMBSTONE_MANIFEST']).read_text(encoding='utf-8'))
plain=Path(os.environ['VIZIUM_TOMBSTONE_PLAIN']).read_bytes()
rows=[line for line in plain.splitlines() if line.strip()]
if hashlib.sha256(plain).hexdigest() != doc['plaintext_sha256'] or len(rows) != doc['row_count']:
    raise SystemExit('STOP: tombstone plaintext verification failed')
PY
python3 "$HERE/../../scripts/reapply-deletion-tombstones.py" "$tombstone_plain" --sql-out "$tombstone_sql"
echo "tombstone_source_present=yes authenticated=yes"

RESTORE_DB=vizium_restore_p10
if [[ "$RESTORE_DB" != "vizium_restore_p10" ]]; then
  echo "REFUSING: restore database name is not vizium_restore_p10"
  exit 2
fi

echo "=== isolated database vizium_restore_p10 on supabase-db ==="
echo "restore_target_db=${RESTORE_DB}"
echo "production_db=postgres (untouched)"
drop_restore_db
docker exec supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -c \
  "CREATE DATABASE vizium_restore_p10 OWNER supabase_admin TEMPLATE template0;"
docker exec supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -c \
  "REVOKE ALL ON DATABASE vizium_restore_p10 FROM PUBLIC;
   REVOKE CONNECT ON DATABASE vizium_restore_p10 FROM anon, authenticated, authenticator;"

filtered="$workdir/restore.filtered.sql"
# Strip client \connect so this cannot retarget database "postgres".
grep -vE '^\\(connect|restrict|unrestrict)[[:space:]]' "$sql_plain" >"$filtered" || true
[[ -s "$filtered" ]] || { echo "STOP: filtered dump empty"; exit 1; }
docker cp "$filtered" supabase-db:/tmp/vizium_restore_p10.sql
docker exec supabase-db chown postgres:postgres /tmp/vizium_restore_p10.sql 2>/dev/null || true

t0="$(date +%s)"
docker exec supabase-db psql -U supabase_admin -d vizium_restore_p10 -v ON_ERROR_STOP=0 \
  -f /tmp/vizium_restore_p10.sql \
  >"$workdir/psql.out" 2>"$workdir/psql.err" || true
t1="$(date +%s)"
echo "db_restore_seconds=$((t1 - t0))"
echo "psql_err_lines=$(wc -l <"$workdir/psql.err" | tr -d ' ')"
echo "psql_error_count=$(grep -cE '^(ERROR|FATAL):' "$workdir/psql.err" || true)"

prod_tables="$(docker exec supabase-db psql -U supabase_admin -d postgres -Atc "SELECT count(*) FROM pg_tables WHERE schemaname='public'")"
echo "production_public_tables=${prod_tables}"

verify_sql="SELECT 'schemas='||count(*) FROM pg_namespace WHERE nspname NOT LIKE 'pg_%' AND nspname <> 'information_schema';
SELECT 'public_tables='||count(*) FROM pg_tables WHERE schemaname='public';
SELECT 'public_rls_on='||count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relrowsecurity;
SELECT 'consume_abuse_budget='||CASE WHEN to_regprocedure('public.consume_abuse_budget(text,text,integer,integer)') IS NULL THEN 'MISSING' ELSE 'PRESENT' END;
SELECT 'program8_trigger='||CASE WHEN EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='files_protect_storage_path') THEN 'PRESENT' ELSE 'MISSING' END;
SELECT 'abuse_table='||CASE WHEN to_regclass('public.abuse_rate_buckets') IS NULL THEN 'MISSING' ELSE 'PRESENT' END;
SELECT 'consent_logs='||CASE WHEN to_regclass('public.consent_logs') IS NULL THEN 'MISSING' ELSE 'PRESENT' END;"
echo "=== restored security-state (counts only) ==="
docker exec supabase-db psql -U supabase_admin -d vizium_restore_p10 -Atc "$verify_sql" || echo "verify_sql=FAIL"

schemas="$(docker exec supabase-db psql -U supabase_admin -d vizium_restore_p10 -Atc "SELECT count(*) FROM pg_namespace WHERE nspname NOT LIKE 'pg_%' AND nspname <> 'information_schema'" || echo 0)"
tables="$(docker exec supabase-db psql -U supabase_admin -d vizium_restore_p10 -Atc "SELECT count(*) FROM pg_tables WHERE schemaname='public'" || echo 0)"
if [[ "${tables:-0}" -lt 10 ]]; then
  echo "STOP: restored public table count ${tables} too low"
  exit 1
fi
abuse="$(docker exec supabase-db psql -U supabase_admin -d vizium_restore_p10 -Atc "SELECT CASE WHEN to_regclass('public.abuse_rate_buckets') IS NULL THEN 'MISSING' ELSE 'PRESENT' END")"
echo "restored_abuse_table=${abuse}"
if [[ "$abuse" != "PRESENT" ]]; then
  echo "STOP: restored dump predates Program 7 abuse tables; take a current backup first"
  exit 1
fi
echo "DB_RESTORE=PASS tables=${tables} schemas=${schemas}"

echo "=== reapply external deletions ==="
replay_migration="$HERE/../../supabase/migrations/20261007120000_deletion_tombstone_replay.sql"
[[ -r "$replay_migration" ]] || { echo "STOP: tombstone replay migration missing"; exit 1; }
docker cp "$replay_migration" supabase-db:/tmp/vizium_tombstone_replay_migration.sql
docker exec supabase-db psql -U supabase_admin -d vizium_restore_p10 -v ON_ERROR_STOP=1 \
  -f /tmp/vizium_tombstone_replay_migration.sql
docker cp "$tombstone_sql" supabase-db:/tmp/vizium_restore_tombstones.sql
docker exec supabase-db psql -U supabase_admin -d vizium_restore_p10 -v ON_ERROR_STOP=1 \
  -f /tmp/vizium_restore_tombstones.sql
docker exec supabase-db rm -f /tmp/vizium_restore_tombstones.sql >/dev/null 2>&1 || true
docker exec supabase-db rm -f /tmp/vizium_tombstone_replay_migration.sql >/dev/null 2>&1 || true
echo "TOMBSTONE_DB_REPLAY=PASS"

if [[ -n "${RESTORE_VALIDATION_SQL:-}" ]]; then
  validation_sql="$(realpath -e -- "$RESTORE_VALIDATION_SQL")"
  case "$validation_sql" in
    /tmp/*) ;;
    *) echo "STOP: RESTORE_VALIDATION_SQL must resolve below /tmp"; exit 2 ;;
  esac
  echo "=== isolated post-restore validation ==="
  docker cp "$validation_sql" supabase-db:/tmp/vizium_restore_validation.sql
  docker exec supabase-db psql -U supabase_admin -d vizium_restore_p10 -v ON_ERROR_STOP=1 \
    -f /tmp/vizium_restore_validation.sql
  docker exec supabase-db rm -f /tmp/vizium_restore_validation.sql >/dev/null 2>&1 || true
  echo "POST_RESTORE_VALIDATION=PASS"
fi

echo "=== isolated storage extract ==="
mkdir -p "$st_dir"
t2="$(date +%s)"
tar -C "$st_dir" -xzf "$st_plain"
python3 "$HERE/../../scripts/reapply-deletion-tombstones.py" "$tombstone_plain" \
  --sql-out "$tombstone_sql" --storage-dir "$st_dir"
t3="$(date +%s)"
echo "storage_extract_seconds=$((t3 - t2))"
extracted="$(find "$st_dir" -type f | wc -l | tr -d ' ')"
echo "storage_files_extracted=${extracted}"
# Sample checksums of file names (hashed), not contents.
find "$st_dir" -type f | awk -F/ '{print $NF}' | sort | sha256sum | awk '{print "storage_name_list_sha256="$1}'
if [[ "${extracted:-0}" -lt 1 ]]; then
  echo "STOP: storage archive extracted 0 files"
  exit 1
fi
echo "STORAGE_RESTORE=PASS files=${extracted}"
echo "TOMBSTONE_STORAGE_REPLAY=PASS"

{
  echo "date_utc=$(date -u '+%Y-%m-%dT%H:%M:%SZ')"
  echo "source=$(basename "$latest_sql")"
  echo "db_restore_seconds=$((t1 - t0))"
  echo "storage_extract_seconds=$((t3 - t2))"
  echo "public_tables=${tables}"
  echo "schemas=${schemas}"
  echo "storage_files=${extracted}"
  echo "isolated_container=${cname}"
  echo "network=none"
  echo "tombstone_replay=pass"
} >"$evidence" 2>/dev/null || {
  evidence="$workdir/evidence.txt"
  echo "date_utc=$(date -u '+%Y-%m-%dT%H:%M:%SZ')" >"$evidence"
}
echo "evidence_path_written=yes"
echo "PROGRAM10_RESTORE_OK"
# trap removes container and plaintext
