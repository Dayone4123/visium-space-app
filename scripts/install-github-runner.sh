#!/usr/bin/env bash
# Install GitHub Actions runner + awscli on the Timeweb VPS.
# Usage (as root):
#   RUNNER_TOKEN=XXXX bash scripts/install-github-runner.sh
set -euo pipefail

REPO_URL="${REPO_URL:-https://github.com/nikitakozlovskiy49-cmd/vizium-space}"
RUNNER_VERSION="${RUNNER_VERSION:-2.337.0}"
RUNNER_DIR="${RUNNER_DIR:-/opt/actions-runner}"

if [[ -z "${RUNNER_TOKEN:-}" ]]; then
  echo "Set RUNNER_TOKEN from GitHub → Settings → Actions → Runners → New self-hosted runner" >&2
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y ca-certificates curl unzip openssl python3
command -v docker >/dev/null 2>&1 || { echo "docker is required (Supabase). Do not install a second Docker." >&2; exit 1; }
if ! command -v aws >/dev/null 2>&1; then
  curl -fsSL "https://awscli.amazonaws.com/awscli-exe-linux-x86_64.zip" -o /tmp/awscliv2.zip
  unzip -qo /tmp/awscliv2.zip -d /tmp
  /tmp/aws/install
  rm -rf /tmp/aws /tmp/awscliv2.zip
fi

id github-runner >/dev/null 2>&1 || useradd --system --create-home --shell /bin/bash github-runner
usermod -aG docker github-runner

install -d -m 750 -o root -g github-runner /etc/vizium
if [[ ! -f /etc/vizium/backup.env ]]; then
  echo "Create /etc/vizium/backup.env from scripts/backup.env.example (BACKUP_PASSWORD, chmod 640, root:github-runner)."
fi

mkdir -p "$RUNNER_DIR"
cd "$RUNNER_DIR"
if [[ ! -f ./config.sh ]]; then
  curl -fsSL -o actions-runner.tar.gz \
    "https://github.com/actions/runner/releases/download/v${RUNNER_VERSION}/actions-runner-linux-x64-${RUNNER_VERSION}.tar.gz"
  tar xzf actions-runner.tar.gz
  rm -f actions-runner.tar.gz
fi

chown -R github-runner:github-runner "$RUNNER_DIR"

if [[ ! -f "$RUNNER_DIR/.runner" ]]; then
  sudo -u github-runner ./config.sh --unattended \
    --url "$REPO_URL" \
    --token "$RUNNER_TOKEN" \
    --name vizium-vps \
    --labels self-hosted,linux \
    --work _work
fi

./svc.sh install github-runner
./svc.sh start
./svc.sh status
echo "runner ready"
