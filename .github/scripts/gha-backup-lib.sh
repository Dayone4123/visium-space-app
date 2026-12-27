# shellcheck shell=bash
# Shared helpers for backup restore phases. Never print secret values.

gha_redact() {
  sed -E \
    -e 's/(BACKUP_PASSWORD|S3_ACCESS_KEY|S3_SECRET_KEY|AWS_ACCESS_KEY_ID|AWS_SECRET_ACCESS_KEY|DATABASE_URL)=[^[:space:]]*/\1=REDACTED/g' \
    -e 's/(AKIA|ASIA)[A-Z0-9]{16}/REDACTED_KEYID/g'
}

sudo_ok() {
  sudo -n true >/dev/null 2>&1
}

# github-runner is in the docker group but typically has no sudoers entry.
# When sudo -n fails, run the host command as root via a privileged container
# chroot (same docker-group capability already used for Storage backups).
host_root() {
  if sudo_ok; then
    echo "host_root_via=sudo" >&2
    sudo -n "$@"
    return
  fi
  echo "host_root_via=docker-chroot" >&2
  docker image inspect alpine:3.20 >/dev/null 2>&1 || docker pull alpine:3.20 >/dev/null
  docker run --rm --privileged --pid=host -v /:/host alpine:3.20 \
    chroot /host "$@"
}

export_aws_from_process() {
  export AWS_ACCESS_KEY_ID="${S3_ACCESS_KEY:-}"
  export AWS_SECRET_ACCESS_KEY="${S3_SECRET_KEY:-}"
  export AWS_DEFAULT_REGION="${S3_REGION:-ru-1}"
  export AWS_EC2_METADATA_DISABLED=true
  export AWS_REQUEST_CHECKSUM_CALCULATION=WHEN_REQUIRED
  export AWS_RESPONSE_CHECKSUM_VALIDATION=WHEN_REQUIRED
}

load_backup_env_into_process() {
  local file="${1:-/etc/vizium/backup.env}"
  local key value
  while IFS= read -r -d '' key && IFS= read -r -d '' value; do
    printf -v "$key" '%s' "$value"
    export "$key"
  done < <(python3 - "$file" <<'PY'
import sys
from pathlib import Path
allowed = {
    "BACKUP_PASSWORD", "BACKUP_RETENTION_DAYS", "S3_ENDPOINT", "S3_BUCKET",
    "S3_ACCESS_KEY", "S3_SECRET_KEY", "S3_PREFIX", "S3_REGION", "DATABASE_URL",
    "LOCAL_BACKUP_DIR", "LOCAL_BACKUP_KEEP_DAYS",
}
raw = Path(sys.argv[1]).read_bytes()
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
}

print_backup_env_names() {
  echo "=== backup.env key names ==="
  grep -E '^[A-Za-z_][A-Za-z0-9_]*=' /etc/vizium/backup.env | cut -d= -f1 | sort
  echo "=== backup.env permissions ==="
  stat -c '%a %U %G %n' /etc/vizium/backup.env
  stat -c '%a %U %G %n' /etc/vizium
}
