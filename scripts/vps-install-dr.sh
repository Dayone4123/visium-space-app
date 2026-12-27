#!/usr/bin/env bash
# Root on the VPS: install backup timer + GitFlic mirror timer.
# Run from a checkout of vizium-space, or after GitHub Actions has checked out the repo.
#
#   bash scripts/vps-install-dr.sh
set -euo pipefail

if [[ "$(id -u)" -ne 0 ]]; then
  echo "run as root" >&2
  exit 1
fi

HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/.." && pwd)"
if [[ ! -f "$REPO/scripts/backup.sh" ]]; then
  ALT="/opt/actions-runner/_work/vizium-space/vizium-space"
  if [[ -f "$ALT/scripts/backup.sh" ]]; then
    REPO="$ALT"
  else
    echo "cannot find scripts/backup.sh" >&2
    exit 1
  fi
fi

id github-runner >/dev/null 2>&1 || { echo "user github-runner is missing"; exit 1; }
command -v docker >/dev/null 2>&1 || { echo "docker is required"; exit 1; }
command -v aws >/dev/null 2>&1 || { echo "aws cli is required (scripts/install-github-runner.sh)"; exit 1; }
command -v git >/dev/null 2>&1 || apt-get install -y -qq git

install -d -m 750 -o root -g github-runner /etc/vizium
install -d -m 750 -o github-runner -g github-runner /var/backups/vizium
install -d -m 755 /usr/local/sbin
install -d -m 700 /var/lib/vizium

install -m 750 -o root -g github-runner "$REPO/scripts/backup.sh" /usr/local/sbin/vizium-backup.sh
install -m 750 -o root -g root "$REPO/scripts/vizium-gitflic-mirror.sh" /usr/local/sbin/vizium-gitflic-mirror.sh
install -m 750 -o root -g github-runner "$REPO/scripts/restore-test.sh" /usr/local/sbin/vizium-restore-test.sh
install -m 750 -o root -g github-runner "$REPO/scripts/check-s3-object-lock.sh" /usr/local/sbin/vizium-check-s3-object-lock.sh
install -m 750 -o root -g github-runner "$REPO/scripts/deletion-tombstone-export.sh" /usr/local/sbin/vizium-deletion-tombstone-export.sh
install -m 750 -o root -g github-runner "$REPO/scripts/s3-retention-30d.py" /usr/local/sbin/vizium-s3-retention-audit.py
sed -i 's/\r$//' /usr/local/sbin/vizium-backup.sh /usr/local/sbin/vizium-gitflic-mirror.sh /usr/local/sbin/vizium-restore-test.sh /usr/local/sbin/vizium-check-s3-object-lock.sh /usr/local/sbin/vizium-s3-retention-audit.py

if [[ ! -f /etc/vizium/backup.env ]]; then
  install -m 640 -o root -g github-runner "$REPO/scripts/backup.env.example" /etc/vizium/backup.env
  echo "CREATED /etc/vizium/backup.env from example — fill S3_* and BACKUP_PASSWORD before the first run."
else
  chown root:github-runner /etc/vizium /etc/vizium/backup.env
  chmod 750 /etc/vizium
  chmod 640 /etc/vizium/backup.env
fi

if [[ ! -f /etc/vizium/gitflic_mirror ]]; then
  ssh-keygen -t ed25519 -f /etc/vizium/gitflic_mirror -N "" -C "vizium-gitflic-mirror"
  chmod 640 /etc/vizium/gitflic_mirror
  chmod 644 /etc/vizium/gitflic_mirror.pub
  chown root:root /etc/vizium/gitflic_mirror /etc/vizium/gitflic_mirror.pub
fi

if [[ ! -f /etc/vizium/gitflic.env ]]; then
  cat > /etc/vizium/gitflic.env <<'EOF'
# git@gitflic.ru:ORG/vizium-space.git  — after you create the repo and add the deploy key
GITFLIC_SSH_URL=
GITFLIC_SSH_KEY=/etc/vizium/gitflic_mirror
EOF
  chmod 640 /etc/vizium/gitflic.env
  chown root:root /etc/vizium/gitflic.env
fi

cat > /etc/systemd/system/vizium-backup.service <<'EOF'
[Unit]
Description=Vizium encrypted PostgreSQL+Storage backup
After=docker.service
Requires=docker.service

[Service]
Type=oneshot
User=github-runner
Group=github-runner
Environment=BACKUP_ENV=/etc/vizium/backup.env
ExecStart=/usr/local/sbin/vizium-backup.sh
Nice=10
IOSchedulingClass=best-effort
IOSchedulingPriority=7
EOF

cat > /etc/systemd/system/vizium-backup.timer <<'EOF'
[Unit]
Description=Nightly Vizium backup (03:00 Europe/Moscow)

[Timer]
OnCalendar=*-*-* 03:00:00
Persistent=true
Unit=vizium-backup.service

[Install]
WantedBy=timers.target
EOF

mkdir -p /etc/systemd/system/vizium-backup.timer.d
cat > /etc/systemd/system/vizium-backup.timer.d/timezone.conf <<'EOF'
[Timer]
Timezone=Europe/Moscow
EOF

cat > /etc/systemd/system/vizium-gitflic-mirror.service <<'EOF'
[Unit]
Description=Mirror vizium-space GitHub → GitFlic
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
User=root
ExecStart=/usr/local/sbin/vizium-gitflic-mirror.sh
EOF

cat > /etc/systemd/system/vizium-gitflic-mirror.timer <<'EOF'
[Unit]
Description=GitFlic mirror every 15 minutes

[Timer]
OnBootSec=2min
OnUnitActiveSec=15min
Persistent=true
Unit=vizium-gitflic-mirror.service

[Install]
WantedBy=timers.target
EOF

cat > /etc/systemd/system/vizium-s3-retention-audit.service <<'EOF'
[Unit]
Description=Read-only Vizium S3 retention audit
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
User=github-runner
Group=github-runner
ExecStart=/usr/bin/python3 /usr/local/sbin/vizium-s3-retention-audit.py --env-file /etc/vizium/backup.env
NoNewPrivileges=true
PrivateTmp=true
EOF

cat > /etc/systemd/system/vizium-s3-retention-audit.timer <<'EOF'
[Unit]
Description=Monthly read-only Vizium S3 retention audit

[Timer]
OnCalendar=*-*-02 04:00:00 Europe/Moscow
Persistent=true
Unit=vizium-s3-retention-audit.service

[Install]
WantedBy=timers.target
EOF

cat > /etc/systemd/system/vizium-deletion-tombstone.service <<'EOF'
[Unit]
Description=Export encrypted Vizium deletion tombstones
After=docker.service network-online.target
Requires=docker.service
[Service]
Type=oneshot
User=root
Environment=BACKUP_ENV=/etc/vizium/backup.env
ExecStart=/usr/local/sbin/vizium-deletion-tombstone-export.sh
NoNewPrivileges=true
PrivateTmp=true
EOF

cat > /etc/systemd/system/vizium-deletion-tombstone.timer <<'EOF'
[Unit]
Description=Export deletion tombstones every 15 seconds
[Timer]
OnBootSec=30s
OnUnitActiveSec=15s
Persistent=true
Unit=vizium-deletion-tombstone.service
[Install]
WantedBy=timers.target
EOF

systemctl daemon-reload
systemctl enable --now vizium-backup.timer
systemctl enable --now vizium-gitflic-mirror.timer
systemctl enable --now vizium-s3-retention-audit.timer
systemctl enable --now vizium-deletion-tombstone.timer

echo
echo "=== GitFlic deploy key (add to GitFlic repo → Settings → Deploy keys, write access) ==="
cat /etc/vizium/gitflic_mirror.pub
echo
echo "=== next ==="
echo "1) Fill S3_* in /etc/vizium/backup.env (leave GitHub Actions without S3 secrets)."
echo "2) Optional replica: REPLICA_S3_* in the same file (Yandex Object Storage, ru-central)."
echo "3) Create empty GitFlic repo, paste the deploy key, then:"
echo "     echo 'GITFLIC_SSH_URL=git@gitflic.ru:ORG/vizium-space.git' >> /etc/vizium/gitflic.env"
echo "     systemctl start vizium-gitflic-mirror.service"
echo "4) First backup now (optional): systemctl start vizium-backup.service"
echo "5) After backup: /usr/local/sbin/vizium-restore-test.sh"
echo "6) Object Lock / versioning: /usr/local/sbin/vizium-check-s3-object-lock.sh"
echo "7) Retention audit: systemctl start vizium-s3-retention-audit.service"
systemctl list-timers vizium-backup.timer vizium-gitflic-mirror.timer vizium-s3-retention-audit.timer --no-pager
