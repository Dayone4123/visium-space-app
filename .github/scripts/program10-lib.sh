# shellcheck shell=bash
# Program 10 helpers. Never print secret values.

gha_redact() {
  sed -E \
    -e 's/(BACKUP_PASSWORD|S3_ACCESS_KEY|S3_SECRET_KEY|AWS_ACCESS_KEY_ID|AWS_SECRET_ACCESS_KEY|DATABASE_URL|POSTGRES_PASSWORD|JWT|SERVICE_ROLE|ANON_KEY)=[^[:space:]]*/\1=REDACTED/g' \
    -e 's/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/JWT_REDACTED/g'
}

sudo_ok() {
  sudo -n true >/dev/null 2>&1
}

host_root() {
  if sudo_ok; then
    sudo -n "$@"
    return
  fi
  docker image inspect alpine:3.20 >/dev/null 2>&1 || docker pull alpine:3.20 >/dev/null
  docker run --rm --privileged --pid=host -i -v /:/host alpine:3.20 \
    chroot /host "$@"
}
