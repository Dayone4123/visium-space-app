#!/usr/bin/env python3
"""Restrict TCP 10050 to Timeweb Zabbix server IPs. Does not stop the agent."""
from __future__ import annotations

import subprocess
from pathlib import Path

CHAIN = "VIZIUM-ZABBIX10050"
ALLOWED = ("92.53.116.12", "92.53.116.111", "92.53.116.119")
RULES_FILE = Path("/etc/iptables/rules.v4")


def log(msg: str) -> None:
    print(msg, flush=True)


def iptables(*args: str, check: bool = True) -> subprocess.CompletedProcess:
    return subprocess.run(
        ["iptables", *args],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        check=check,
    )


def ensure_chain() -> None:
    exists = iptables("-L", CHAIN, "-n", check=False)
    if exists.returncode != 0:
        iptables("-N", CHAIN)
        log(f"created_chain {CHAIN}")
    flush = iptables("-F", CHAIN, check=False)
    if flush.returncode != 0:
        raise SystemExit("cannot_flush_zabbix_chain")
    for ip in ALLOWED:
        iptables("-A", CHAIN, "-s", ip, "-j", "ACCEPT")
        log(f"allow {ip}")
    iptables("-A", CHAIN, "-j", "DROP")
    jump = iptables("-C", "INPUT", "-p", "tcp", "--dport", "10050", "-j", CHAIN, check=False)
    if jump.returncode != 0:
        iptables("-I", "INPUT", "1", "-p", "tcp", "--dport", "10050", "-j", CHAIN)
        log("input_jump_installed")
    else:
        log("input_jump_already")


def persist() -> None:
    RULES_FILE.parent.mkdir(parents=True, exist_ok=True)
    save = subprocess.run(
        ["iptables-save"],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        check=False,
    )
    if save.returncode != 0:
        log("iptables-save_failed " + (save.stderr or "")[:300])
        return
    RULES_FILE.write_text(save.stdout, encoding="utf-8")
    log(f"wrote {RULES_FILE}")
    unit = Path("/etc/systemd/system/vizium-iptables.service")
    if not unit.exists():
        unit.write_text(
            "[Unit]\nDescription=Vizium host iptables restore\nAfter=network-pre.target\nBefore=network.target\n\n"
            "[Service]\nType=oneshot\nExecStart=/sbin/iptables-restore /etc/iptables/rules.v4\nRemainAfterExit=yes\n\n"
            "[Install]\nWantedBy=multi-user.target\n",
            encoding="utf-8",
        )
        subprocess.run(["systemctl", "daemon-reload"], check=False)
        subprocess.run(["systemctl", "enable", "vizium-iptables.service"], check=False)
        log("enabled vizium-iptables.service")
    else:
        log("persist_unit_already")


def main() -> None:
    ensure_chain()
    persist()
    listed = iptables("-S", CHAIN, check=False)
    log((listed.stdout or "")[:800])
    log("zabbix_10050_restricted")


if __name__ == "__main__":
    main()
