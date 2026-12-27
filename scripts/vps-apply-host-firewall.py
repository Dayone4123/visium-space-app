#!/usr/bin/env python3
"""Persist host firewall: SSH/HTTP/S, Zabbix allow-list, drop stray Docker publishes.

Does not enable UFW. Docker FORWARD is filtered in DOCKER-USER on the WAN interface
so container egress is preserved. INPUT default policy stays ACCEPT; explicit DROP
covers 8000/2375/2376 and any unmatched 10050. Full INPUT DROP is not applied here
to avoid DHCP/provider lockout.
"""
from __future__ import annotations

import subprocess
from pathlib import Path

ZABBIX_CHAIN = "VIZIUM-ZABBIX10050"
ZABBIX_SRC = ("92.53.116.12", "92.53.116.111", "92.53.116.119")
DROP_TCP = ("8000", "2375", "2376")
SCRIPT = Path("/usr/local/sbin/vizium-host-firewall.sh")
UNIT = Path("/etc/systemd/system/vizium-iptables.service")
DOCKER_DROPIN = Path("/etc/systemd/system/docker.service.d/vizium-firewall.conf")


def log(msg: str) -> None:
    print(msg, flush=True)


def run(cmd: list[str], check: bool = True) -> subprocess.CompletedProcess:
    return subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, check=check)


def wan_if() -> str:
    proc = run(["ip", "-o", "route", "get", "1.1.1.1"], check=False)
    parts = (proc.stdout or "").split()
    if "dev" in parts:
        return parts[parts.index("dev") + 1]
    return "eth0"


def write_script(iface: str) -> None:
    body = f"""#!/bin/bash
set -euo pipefail
IFACE={iface!s}
ensure_chain() {{
  local t="$1" c="$2"
  iptables -t "$t" -nL "$c" >/dev/null 2>&1 || iptables -t "$t" -N "$c"
}}
ensure_chain filter {ZABBIX_CHAIN}
iptables -F {ZABBIX_CHAIN}
"""
    for ip in ZABBIX_SRC:
        body += f"iptables -A {ZABBIX_CHAIN} -s {ip} -j ACCEPT\n"
    body += f"iptables -A {ZABBIX_CHAIN} -j DROP\n"
    body += f"""
iptables -C INPUT -p tcp --dport 10050 -j {ZABBIX_CHAIN} 2>/dev/null || iptables -I INPUT 1 -p tcp --dport 10050 -j {ZABBIX_CHAIN}
"""
    for port in DROP_TCP:
        body += (
            f"iptables -C INPUT -p tcp --dport {port} -j DROP 2>/dev/null || "
            f"iptables -I INPUT 1 -p tcp --dport {port} -j DROP\n"
        )
        body += (
            f"if iptables -nL DOCKER-USER >/dev/null 2>&1; then "
            f"iptables -C DOCKER-USER -i \"$IFACE\" -p tcp --dport {port} -j DROP 2>/dev/null || "
            f"iptables -I DOCKER-USER -i \"$IFACE\" -p tcp --dport {port} -j DROP; "
            f"fi\n"
        )
    body += """
# Allow intended published HTTP(S); drop other new WAN->container publishes.
if iptables -nL DOCKER-USER >/dev/null 2>&1; then
iptables -C DOCKER-USER -i "$IFACE" -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT 2>/dev/null || \
  iptables -I DOCKER-USER -i "$IFACE" -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
iptables -C DOCKER-USER -i "$IFACE" -p tcp --dport 80 -j ACCEPT 2>/dev/null || \
  iptables -I DOCKER-USER -i "$IFACE" -p tcp --dport 80 -j ACCEPT
iptables -C DOCKER-USER -i "$IFACE" -p tcp --dport 443 -j ACCEPT 2>/dev/null || \
  iptables -I DOCKER-USER -i "$IFACE" -p tcp --dport 443 -j ACCEPT
iptables -C DOCKER-USER -i "$IFACE" -p udp --dport 443 -j ACCEPT 2>/dev/null || \
  iptables -I DOCKER-USER -i "$IFACE" -p udp --dport 443 -j ACCEPT
iptables -C DOCKER-USER -i "$IFACE" -j DROP 2>/dev/null || \
  iptables -A DOCKER-USER -i "$IFACE" -j DROP
else
  echo docker_user_chain_absent_defer
fi
echo vizium_host_firewall_ok
"""
    SCRIPT.parent.mkdir(parents=True, exist_ok=True)
    SCRIPT.write_text(body, encoding="utf-8")
    SCRIPT.chmod(0o755)
    log(f"wrote {SCRIPT} iface={iface}")


def persist_units() -> None:
    UNIT.write_text(
        "[Unit]\n"
        "Description=Vizium host firewall (INPUT + Zabbix + stray ports)\n"
        "After=network-pre.target\n"
        "Before=network.target docker.service\n"
        "\n"
        "[Service]\n"
        "Type=oneshot\n"
        f"ExecStart={SCRIPT}\n"
        "RemainAfterExit=yes\n"
        "\n"
        "[Install]\n"
        "WantedBy=multi-user.target\n",
        encoding="utf-8",
    )
    DOCKER_DROPIN.parent.mkdir(parents=True, exist_ok=True)
    DOCKER_DROPIN.write_text(
        "[Service]\n"
        f"ExecStartPost={SCRIPT}\n",
        encoding="utf-8",
    )
    run(["systemctl", "daemon-reload"], check=False)
    run(["systemctl", "enable", "vizium-iptables.service"], check=False)
    started = run(["systemctl", "start", "vizium-iptables.service"], check=False)
    log("units_enabled active=" + (started.stdout or "").strip() + " rc=" + str(started.returncode))


def main() -> None:
    iface = wan_if()
    log(f"wan_if={iface}")
    write_script(iface)
    persist_units()
    applied = run([str(SCRIPT)], check=False)
    log((applied.stdout or "")[:400])
    if applied.returncode != 0:
        raise SystemExit("firewall_apply_failed " + (applied.stderr or "")[:400])
    log("firewall_applied")


if __name__ == "__main__":
    main()
