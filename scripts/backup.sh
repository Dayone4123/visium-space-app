#!/usr/bin/env bash
# Full Vizium backup: PostgreSQL + Supabase Storage (photos, PDF, avatars, chat).
# Encrypt AES-256-CBC / PBKDF2, keep a copy on the VPS, upload to Timeweb S3
# (and optional replica), then wipe the workdir.
#
# Restore (on a new VPS):
#   openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in backup-….sql.enc \
#     -out dump.sql -pass env:BACKUP_PASSWORD
#   psql -U supabase_admin -d postgres -f dump.sql
#   openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in backup-….storage.tar.gz.enc \
#     -out storage.tar.gz -pass env:BACKUP_PASSWORD
#   tar -C /root/supabase/docker/volumes/storage -xzf storage.tar.gz
set -euo pipefail
umask 077

log() {
  echo "[$(date -u +'%Y-%m-%dT%H:%M:%SZ')] $*"
}

die() {
  echo "[$(date -u +'%Y-%m-%dT%H:%M:%SZ')] ERROR: $*" >&2
  exit 1
}

require_cmd() {
  command -v "$1" >/dev/null 2>&1 || die "command not found: $1"
}

require_var() {
  local name="$1"
  if [[ -z "${!name:-}" ]]; then
    die "missing required environment variable: $name"
  fi
}

docker_running() {
  local name="$1"
  command -v docker >/dev/null 2>&1 || return 1
  docker inspect -f '{{.State.Running}}' "$name" 2>/dev/null | grep -qx true
}

file_size() {
  stat -c%s "$1" 2>/dev/null || stat -f%z "$1"
}

find_storage_container() {
  local name
  for name in supabase-storage storage; do
    if docker_running "$name"; then
      echo "$name"
      return 0
    fi
  done
  return 1
}

storage_inner_path() {
  local container="$1"
  local dest
  dest="$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/var/lib/storage"}}{{.Destination}}{{end}}{{end}}' "$container")"
  if [[ -n "$dest" ]]; then
    echo "$dest"
    return 0
  fi
  docker inspect -f '{{(index .Mounts 0).Destination}}' "$container"
}

require_cmd openssl
require_cmd aws
require_cmd mktemp
require_cmd date
require_cmd docker
require_cmd python3

load_backup_env_file() {
  local file="$1"
  local key value count=0
  while IFS= read -r -d '' key && IFS= read -r -d '' value; do
    printf -v "$key" '%s' "$value"
    export "$key"
    count=$((count + 1))
  done < <(python3 - "$file" <<'PY'
import sys
from pathlib import Path

allowed = {
    "BACKUP_PASSWORD",
    "BACKUP_RETENTION_DAYS",
    "S3_ENDPOINT",
    "S3_BUCKET",
    "S3_ACCESS_KEY",
    "S3_SECRET_KEY",
    "S3_PREFIX",
    "S3_REGION",
    "DATABASE_URL",
    "LOCAL_BACKUP_DIR",
    "LOCAL_BACKUP_KEEP_DAYS",
    "REPLICA_S3_ENDPOINT",
    "REPLICA_S3_BUCKET",
    "REPLICA_S3_ACCESS_KEY",
    "REPLICA_S3_SECRET_KEY",
    "REPLICA_S3_PREFIX",
    "REPLICA_S3_REGION",
}

raw = Path(sys.argv[1]).read_bytes()
if raw.startswith(b"\xff\xfe") or raw.startswith(b"\xfe\xff"):
    text = raw.decode("utf-16")
elif raw.startswith(b"\xef\xbb\xbf"):
    text = raw.decode("utf-8-sig")
else:
    text = raw.decode("utf-8")

out = sys.stdout.buffer
for line in text.splitlines():
    s = line.strip()
    if not s or s.startswith("#") or "=" not in s:
        continue
    key, val = s.split("=", 1)
    key = key.strip()
    if key not in allowed:
        continue
    val = val.strip()
    if len(val) >= 2 and val[0] == val[-1] and val[0] in "\"'":
        val = val[1:-1]
    out.write(key.encode("utf-8") + b"\0" + val.encode("utf-8") + b"\0")
PY
)
  log "loaded ${count} keys from ${file}"
}

# Decryption password lives on the VPS only. Do not put BACKUP_PASSWORD in GitHub
# Secrets, chats, or the repo. Copy scripts/backup.env.example → /etc/vizium/backup.env
# Parse KEY=VALUE (do not source as bash: passwords may contain '(' and similar).
BACKUP_ENV="${BACKUP_ENV:-/etc/vizium/backup.env}"
if [[ -f "$BACKUP_ENV" ]]; then
  load_backup_env_file "$BACKUP_ENV"
else
  log "no ${BACKUP_ENV}; using process environment"
fi

require_var BACKUP_PASSWORD
require_var S3_ENDPOINT
require_var S3_ACCESS_KEY
require_var S3_SECRET_KEY
require_var S3_BUCKET

verify_ciphertext() {
  local enc="$1"
  local kind="$2"
  VERIFY_ENC="$enc" VERIFY_KIND="$kind" python3 - <<'PY'
import os, subprocess, sys
enc = os.environ["VERIFY_ENC"]
kind = os.environ["VERIFY_KIND"]
proc = subprocess.Popen(
    [
        "openssl", "enc", "-d", "-aes-256-cbc", "-pbkdf2", "-iter", "200000",
        "-in", enc, "-pass", "env:BACKUP_PASSWORD",
    ],
    stdout=subprocess.PIPE,
    stderr=subprocess.PIPE,
)
assert proc.stdout
chunk = proc.stdout.read(800)
proc.stdout.close()
err = b""
if proc.stderr:
    err = proc.stderr.read()
proc.wait()
ok = False
if kind == "sql":
    ok = b"PostgreSQL database dump" in chunk or chunk.startswith(b"--")
elif kind == "gzip":
    ok = chunk[:2] == b"\x1f\x8b"
if not ok:
    sys.stderr.write(err.decode("utf-8", "replace")[-400:] + "\n")
    raise SystemExit(f"decrypt check failed ({kind})")
print(f"verify {kind} ok", flush=True)
PY
}

object_lock_enabled() {
  aws s3api get-object-lock-configuration \
    --bucket "$S3_BUCKET" \
    --endpoint-url "$S3_ENDPOINT" \
    --output text >/dev/null 2>&1
}

retain_local_copies() {
  local dest="${LOCAL_BACKUP_DIR:-/var/backups/vizium}"
  local keep="${LOCAL_BACKUP_KEEP_DAYS:-7}"
  if [[ ! -d "$dest" ]]; then
    mkdir -p "$dest" 2>/dev/null || {
      log "local retain skipped (cannot create ${dest})"
      return 0
    }
  fi
  if [[ ! -w "$dest" ]]; then
    log "local retain skipped (${dest} not writable)"
    return 0
  fi
  chmod 750 "$dest" 2>/dev/null || true
  cp -a "$SQL_ENC" "$STORAGE_ENC" "$dest/"
  log "kept encrypted copies in ${dest}"
  find "$dest" -maxdepth 1 -type f -name 'backup-*.enc' -mtime "+${keep}" -print -delete || true
}

upload_one() {
  local file="$1"
  local key="$2"
  aws s3 cp "$file" "s3://${S3_BUCKET}/${key}" \
    --endpoint-url "$S3_ENDPOINT" \
    --only-show-errors
}

upload_replica() {
  if [[ -z "${REPLICA_S3_ACCESS_KEY:-}" || -z "${REPLICA_S3_SECRET_KEY:-}" || -z "${REPLICA_S3_BUCKET:-}" || -z "${REPLICA_S3_ENDPOINT:-}" ]]; then
    log "replica S3 skipped (REPLICA_S3_* not set)"
    return 0
  fi
  local prefix="${REPLICA_S3_PREFIX:-}"
  log "upload replica to s3://${REPLICA_S3_BUCKET}/"
  AWS_ACCESS_KEY_ID="$REPLICA_S3_ACCESS_KEY" \
  AWS_SECRET_ACCESS_KEY="$REPLICA_S3_SECRET_KEY" \
  AWS_DEFAULT_REGION="${REPLICA_S3_REGION:-ru-central1}" \
  aws s3 cp "$SQL_ENC" "s3://${REPLICA_S3_BUCKET}/${prefix}backup-${STAMP}.sql.enc" \
    --endpoint-url "$REPLICA_S3_ENDPOINT" \
    --only-show-errors
  AWS_ACCESS_KEY_ID="$REPLICA_S3_ACCESS_KEY" \
  AWS_SECRET_ACCESS_KEY="$REPLICA_S3_SECRET_KEY" \
  AWS_DEFAULT_REGION="${REPLICA_S3_REGION:-ru-central1}" \
  aws s3 cp "$STORAGE_ENC" "s3://${REPLICA_S3_BUCKET}/${prefix}backup-${STAMP}.storage.tar.gz.enc" \
    --endpoint-url "$REPLICA_S3_ENDPOINT" \
    --only-show-errors
}

purge_expired_backups() {
  if object_lock_enabled; then
    log "Object Lock on primary bucket — skip S3 purge (retention is the lock)"
    return 0
  fi
  local days="${BACKUP_RETENTION_DAYS:-30}"
  log "purge encrypted backups older than ${days} days"
  BACKUP_RETENTION_DAYS="$days" python3 - <<'PY'
import json, os, subprocess
from datetime import datetime, timedelta, timezone

days = int(os.environ["BACKUP_RETENTION_DAYS"])
bucket = os.environ["S3_BUCKET"]
endpoint = os.environ["S3_ENDPOINT"]
prefix = os.environ.get("S3_PREFIX") or ""
cutoff = datetime.now(timezone.utc) - timedelta(days=days)

token = None
deleted = 0
while True:
    cmd = [
        "aws", "s3api", "list-objects-v2",
        "--bucket", bucket,
        "--endpoint-url", endpoint,
        "--output", "json",
    ]
    if prefix:
        cmd.extend(["--prefix", prefix])
    if token:
        cmd.extend(["--continuation-token", token])
    data = json.loads(subprocess.check_output(cmd, text=True) or "{}")
    for obj in data.get("Contents") or []:
        key = obj.get("Key") or ""
        name = key.rsplit("/", 1)[-1]
        if not (name.startswith("backup-") and name.endswith(".enc")):
            continue
        lm = obj.get("LastModified")
        if not isinstance(lm, str):
            continue
        ts = datetime.fromisoformat(lm.replace("Z", "+00:00"))
        if ts.tzinfo is None:
            ts = ts.replace(tzinfo=timezone.utc)
        if ts > cutoff:
            continue
        subprocess.check_call([
            "aws", "s3", "rm", f"s3://{bucket}/{key}",
            "--endpoint-url", endpoint,
            "--only-show-errors",
        ])
        print(f"deleted expired {key} (LastModified {lm})", flush=True)
        deleted += 1
    if not data.get("IsTruncated"):
        break
    token = data.get("NextContinuationToken")
    if not token:
        break
print(f"expired objects removed: {deleted}", flush=True)
PY
}

WORKDIR="$(mktemp -d "${TMPDIR:-/tmp}/vizium-backup.XXXXXX")"
SQL_FILE=""
SQL_ENC=""
STORAGE_ENC=""

cleanup() {
  local code=$?
  if [[ -n "$WORKDIR" && -d "$WORKDIR" ]]; then
    rm -rf "$WORKDIR"
  fi
  if [[ $code -eq 0 ]]; then
    log "workdir wiped; encrypted copies may remain in LOCAL_BACKUP_DIR"
  else
    log "failed (exit $code); workdir wiped"
  fi
  exit "$code"
}
trap cleanup EXIT

STAMP="$(TZ=Europe/Moscow date +'%Y-%m-%d-%H-%M')"
PREFIX="${S3_PREFIX:-}"
SQL_FILE="${WORKDIR}/backup-${STAMP}.sql"
SQL_ENC="${WORKDIR}/backup-${STAMP}.sql.enc"
STORAGE_ENC="${WORKDIR}/backup-${STAMP}.storage.tar.gz.enc"

export AWS_ACCESS_KEY_ID="$S3_ACCESS_KEY"
export AWS_SECRET_ACCESS_KEY="$S3_SECRET_KEY"
export AWS_DEFAULT_REGION="${S3_REGION:-ru-1}"
export AWS_EC2_METADATA_DISABLED=true
export AWS_REQUEST_CHECKSUM_CALCULATION=WHEN_REQUIRED
export AWS_RESPONSE_CHECKSUM_VALIDATION=WHEN_REQUIRED

log "1/8 pg_dump → backup-${STAMP}.sql"
if docker_running supabase-db; then
  log "dump via docker exec supabase-db (supabase_admin)"
  docker exec supabase-db pg_dump \
    -U supabase_admin \
    -d postgres \
    --format=plain \
    --no-owner \
    --no-acl \
    >"$SQL_FILE"
else
  require_cmd pg_dump
  require_var DATABASE_URL
  pg_dump \
    --dbname="$DATABASE_URL" \
    --format=plain \
    --no-owner \
    --no-acl \
    --file="$SQL_FILE"
fi
[[ -s "$SQL_FILE" ]] || die "pg_dump produced an empty file"
log "sql dump $(file_size "$SQL_FILE") bytes"

log "2/8 encrypt SQL"
openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt \
  -in "$SQL_FILE" \
  -out "$SQL_ENC" \
  -pass env:BACKUP_PASSWORD
[[ -s "$SQL_ENC" ]] || die "SQL encryption produced an empty file"
rm -f "$SQL_FILE"
SQL_FILE=""
log "plaintext SQL deleted ($(file_size "$SQL_ENC") bytes encrypted)"
verify_ciphertext "$SQL_ENC" sql

log "3/8 archive + encrypt Storage (project-files, avatars, chat, consents)"
STORAGE_CONTAINER="$(find_storage_container)" || die "Supabase Storage container not running (tried supabase-storage, storage)"
INNER_PATH="$(storage_inner_path "$STORAGE_CONTAINER")"
[[ -n "$INNER_PATH" ]] || die "could not detect Storage mount inside $STORAGE_CONTAINER"
log "storage container ${STORAGE_CONTAINER}, path ${INNER_PATH}"

docker image inspect alpine:3.20 >/dev/null 2>&1 || docker pull alpine:3.20

docker run --rm --volumes-from "$STORAGE_CONTAINER" alpine:3.20 \
  tar -C "$INNER_PATH" --exclude='lost+found' -czf - . \
| openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt \
  -out "$STORAGE_ENC" \
  -pass env:BACKUP_PASSWORD

[[ -s "$STORAGE_ENC" ]] || die "Storage archive encryption produced an empty file"
log "storage archive $(file_size "$STORAGE_ENC") bytes encrypted"
verify_ciphertext "$STORAGE_ENC" gzip

log "4/8 keep encrypted copies on this VPS"
retain_local_copies

log "5/8 upload to s3://${S3_BUCKET}/"
upload_one "$SQL_ENC" "${PREFIX}backup-${STAMP}.sql.enc"
upload_one "$STORAGE_ENC" "${PREFIX}backup-${STAMP}.storage.tar.gz.enc"

log "6/8 replica bucket"
upload_replica

log "7/8 remove workdir ciphertext"
rm -f "$SQL_ENC" "$STORAGE_ENC"
SQL_ENC=""
STORAGE_ENC=""

log "8/8 delete encrypted archives older than ${BACKUP_RETENTION_DAYS:-30} days"
purge_expired_backups

if docker_running supabase-db; then
  docker exec supabase-db psql -U supabase_admin -d postgres -Atc \
    "SELECT public.purge_ops_retention();" >/dev/null 2>&1 || log "ops retention purge skipped"
fi

status_file="/var/lib/vizium/backup-last-status"
if [[ -d /var/lib/vizium && -w /var/lib/vizium ]]; then
  umask 077
  printf 'status=ok\nts=%s\nstamp=%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$STAMP" >"$status_file"
  chmod 640 "$status_file" 2>/dev/null || true
fi

log "uploaded backup-${STAMP}.sql.enc and backup-${STAMP}.storage.tar.gz.enc"
