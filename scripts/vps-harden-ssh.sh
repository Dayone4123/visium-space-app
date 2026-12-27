#!/bin/bash
# Apply key-only root SSH from a proven authenticated session.
# Does not set PermitRootLogin no. Does not close the current session.
set -euo pipefail

KEYS=/root/.ssh/authorized_keys
if [[ ! -s "$KEYS" ]]; then
  echo "ABORT: $KEYS empty"
  exit 1
fi
if ! grep -Eq '^(ssh-(ed25519|rsa)|ecdsa-sha2-nistp256) ' "$KEYS"; then
  echo "ABORT: no public key in authorized_keys"
  exit 1
fi

STAMP=$(date -u +%Y%m%d%H%M%S)
BAK=/root/vizium-backups/ssh-$STAMP
mkdir -p "$BAK"
cp -a /etc/ssh/sshd_config /etc/ssh/sshd_config.d "$BAK/"
echo "backup $BAK"

install -d -m 700 /root/.ssh
chmod 600 "$KEYS"
chown root:root "$KEYS"

install -d /etc/ssh/sshd_config.d
cat > /etc/ssh/sshd_config.d/00-vizium-hardening.conf <<'EOF'
PermitRootLogin prohibit-password
PasswordAuthentication no
KbdInteractiveAuthentication no
ChallengeResponseAuthentication no
PubkeyAuthentication yes
MaxAuthTries 3
LoginGraceTime 30
X11Forwarding no
AllowTcpForwarding no
ClientAliveInterval 300
ClientAliveCountMax 2
EOF
chmod 644 /etc/ssh/sshd_config.d/00-vizium-hardening.conf

# Neutralize later drop-ins that previously won or could regress.
for f in /etc/ssh/sshd_config.d/50-cloud-init.conf \
         /etc/ssh/sshd_config.d/allow-root-pass.conf \
         /etc/ssh/sshd_config.d/vizium-hardening.conf; do
  if [[ -f "$f" ]]; then
    mv "$f" "$BAK/$(basename "$f").disabled"
    echo "disabled $f"
  fi
done

# Keep a single management port (22). 2222 is not additional security.
cat > /etc/ssh/sshd_config.d/99-vizium.conf <<'EOF'
Port 22
PubkeyAuthentication yes
EOF
chmod 644 /etc/ssh/sshd_config.d/99-vizium.conf

if grep -qE '^PermitRootLogin ' /etc/ssh/sshd_config; then
  sed -i 's/^PermitRootLogin .*/# PermitRootLogin managed in sshd_config.d\/00-vizium-hardening.conf/' /etc/ssh/sshd_config
fi

if ! sshd -t; then
  echo "ABORT: sshd -t failed, restoring"
  cp -a "$BAK/sshd_config" /etc/ssh/sshd_config
  rm -rf /etc/ssh/sshd_config.d
  cp -a "$BAK/sshd_config.d" /etc/ssh/sshd_config.d
  exit 1
fi

echo "=== sshd -T target ==="
sshd -T | grep -E '^(port |permitrootlogin |passwordauthentication |pubkeyauthentication |kbdinteractiveauthentication |maxauthtries )'

port=$(sshd -T | awk '/^port /{print $2}' | head -n1)
prl=$(sshd -T | awk '/^permitrootlogin /{print $2}')
pwd=$(sshd -T | awk '/^passwordauthentication /{print $2}')
pub=$(sshd -T | awk '/^pubkeyauthentication /{print $2}')
kbd=$(sshd -T | awk '/^kbdinteractiveauthentication /{print $2}')
tries=$(sshd -T | awk '/^maxauthtries /{print $2}')
if [[ "$port" != "22" || "$pwd" != "no" || "$pub" != "yes" || "$kbd" != "no" || "$tries" != "3" ]]; then
  echo "ABORT: effective sshd -T does not match target"
  cp -a "$BAK/sshd_config" /etc/ssh/sshd_config
  rm -rf /etc/ssh/sshd_config.d
  cp -a "$BAK/sshd_config.d" /etc/ssh/sshd_config.d
  exit 1
fi
if [[ "$prl" != "prohibit-password" && "$prl" != "without-password" ]]; then
  echo "ABORT: permitrootlogin=$prl"
  cp -a "$BAK/sshd_config" /etc/ssh/sshd_config
  rm -rf /etc/ssh/sshd_config.d
  cp -a "$BAK/sshd_config.d" /etc/ssh/sshd_config.d
  exit 1
fi

systemctl reload ssh || systemctl reload sshd
echo "sshd reloaded key-only port 22"

if [[ -d /etc/fail2ban/jail.d ]]; then
  cat > /etc/fail2ban/jail.d/sshd.local <<'EOF'
[sshd]
enabled = true
port = 22
filter = sshd
maxretry = 4
findtime = 10m
bantime = 1h
backend = systemd
EOF
  systemctl reload fail2ban || true
fi

rm -f /tmp/ssh-harden-ok
echo "waiting 45s for /tmp/ssh-harden-ok from a new key session"
for i in $(seq 1 15); do
  if [[ -f /tmp/ssh-harden-ok ]]; then
    echo "ssh_hardening_confirmed"
    exit 0
  fi
  sleep 3
done

echo "ABORT: new session did not confirm, restoring $BAK"
cp -a "$BAK/sshd_config" /etc/ssh/sshd_config
rm -rf /etc/ssh/sshd_config.d
cp -a "$BAK/sshd_config.d" /etc/ssh/sshd_config.d
sshd -t
systemctl reload ssh || systemctl reload sshd
echo "ssh_hardening_rolled_back"
exit 1
