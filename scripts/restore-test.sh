#!/usr/bin/env bash
# Fully decrypt the latest SQL and Storage ciphertexts and validate both files.
# If RESTORE_DATABASE_URL is set, also restore SQL into that disposable database.
set -euo pipefail
umask 077

BACKUP_ENV="${BACKUP_ENV:-/etc/vizium/backup.env}"
DIR="${LOCAL_BACKUP_DIR:-/var/backups/vizium}"
[[ -f "$BACKUP_ENV" ]] || { echo "missing ${BACKUP_ENV}"; exit 1; }

eval "$(python3 - "$BACKUP_ENV" <<'PY'
import sys
from pathlib import Path
allowed = {"BACKUP_PASSWORD", "LOCAL_BACKUP_DIR"}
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
DIR="${LOCAL_BACKUP_DIR:-$DIR}"
: "${BACKUP_PASSWORD:?BACKUP_PASSWORD missing}"

latest="$(ls -1t "$DIR"/backup-*.sql.enc 2>/dev/null | head -n1 || true)"
[[ -n "$latest" ]] || { echo "no local sql.enc in ${DIR}"; exit 1; }
echo "checking ${latest}"

workdir="$(mktemp -d)"
trap 'rm -rf -- "$workdir"' EXIT
sql_plain="$workdir/restore.sql"
storage_enc="${latest%.sql.enc}.storage.tar.gz.enc"
storage_plain="$workdir/storage.tar.gz"

openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 \
  -in "$latest" -out "$sql_plain" -pass env:BACKUP_PASSWORD
[[ -s "$sql_plain" ]] || { echo "decrypted SQL is empty"; exit 1; }
head -c 800 "$sql_plain" | grep -aEq 'PostgreSQL database dump|^--' \
  || { echo "decrypted file is not a PostgreSQL dump"; exit 1; }
grep -aq 'PostgreSQL database dump complete' "$sql_plain" \
  || { echo "SQL dump has no completion marker"; exit 1; }

[[ -f "$storage_enc" ]] || { echo "missing matching Storage archive: ${storage_enc}"; exit 1; }
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 \
  -in "$storage_enc" -out "$storage_plain" -pass env:BACKUP_PASSWORD
gzip -t "$storage_plain"
tar -tzf "$storage_plain" >/dev/null

if [[ -n "${RESTORE_DATABASE_URL:-}" ]]; then
  command -v psql >/dev/null || { echo "psql is required for RESTORE_DATABASE_URL"; exit 1; }
  psql "$RESTORE_DATABASE_URL" -v ON_ERROR_STOP=1 -f "$sql_plain" >/dev/null
  echo "ok: SQL restored into disposable database"
fi

echo "ok: full SQL ciphertext and Storage archive are intact"
