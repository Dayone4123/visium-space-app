#!/usr/bin/env bash
# Mirror GitHub → GitFlic over SSH. Skip quietly until GITFLIC_SSH_URL is set.
set -euo pipefail

ENVF="${GITFLIC_ENV:-/etc/vizium/gitflic.env}"
GITHUB_URL="${GITHUB_MIRROR_URL:-https://github.com/nikitakozlovskiy49-cmd/vizium-space.git}"
MIRROR_DIR="${GITFLIC_MIRROR_DIR:-/var/lib/vizium/github-mirror}"
KEY="${GITFLIC_SSH_KEY:-/etc/vizium/gitflic_mirror}"
URL="${GITFLIC_SSH_URL:-}"

if [[ -f "$ENVF" ]]; then
  # KEY=VALUE only, no source
  while IFS= read -r line; do
    [[ -z "$line" || "$line" =~ ^[[:space:]]*# ]] && continue
    if [[ "$line" =~ ^GITFLIC_SSH_URL= ]]; then
      URL="${line#GITFLIC_SSH_URL=}"
      URL="${URL%\"}"
      URL="${URL#\"}"
    elif [[ "$line" =~ ^GITFLIC_SSH_KEY= ]]; then
      KEY="${line#GITFLIC_SSH_KEY=}"
    fi
  done < "$ENVF"
fi

if [[ -z "$URL" ]]; then
  echo "skip: GITFLIC_SSH_URL is empty (create GitFlic repo, add deploy key, write URL to ${ENVF})"
  exit 0
fi

command -v git >/dev/null 2>&1 || { echo "git is required"; exit 1; }
[[ -f "$KEY" ]] || { echo "missing SSH key ${KEY}"; exit 1; }

umask 077
install -d -m 700 "$(dirname "$MIRROR_DIR")"
export GIT_SSH_COMMAND="ssh -i ${KEY} -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile=/etc/vizium/gitflic_known_hosts"

if [[ ! -d "$MIRROR_DIR/objects" ]]; then
  rm -rf "$MIRROR_DIR"
  git clone --mirror "$GITHUB_URL" "$MIRROR_DIR"
fi

git -C "$MIRROR_DIR" remote set-url origin "$GITHUB_URL"
git -C "$MIRROR_DIR" fetch --prune origin
git -C "$MIRROR_DIR" push --mirror "$URL"
echo "gitflic mirror ok $(date -u +%Y-%m-%dT%H:%M:%SZ)"
