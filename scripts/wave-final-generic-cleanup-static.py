#!/usr/bin/env python3
"""FINAL GENERIC CLEANUP source assertions. No Telegram. No service_role send."""
from pathlib import Path
import re
import sys

root = Path(__file__).resolve().parents[1]


def read(rel: str) -> str:
    return (root / rel).read_text(encoding="utf-8")


def main() -> int:
    wh = read("supabase/functions/telegram-webhook/index.ts")
    m = re.search(r"const authenticateSendNotification[\s\S]*?\n\};", wh)
    if not m:
        print("N missing authenticateSendNotification", file=sys.stderr)
        return 1
    auth_fn = m.group(0)
    if "getUser" in auth_fn:
        print("N authenticateSendNotification must NOT contain auth.getUser", file=sys.stderr)
        return 1
    if "SUPABASE_SERVICE_ROLE_KEY" not in auth_fn:
        print("N authenticateSendNotification must require SUPABASE_SERVICE_ROLE_KEY", file=sys.stderr)
        return 1
    if "token ===" not in auth_fn and "secretsEqual(token, SUPABASE_SERVICE_ROLE_KEY)" not in auth_fn:
        print("N authenticateSendNotification must compare token to service_role", file=sys.stderr)
        return 1

    gs = read("supabase/functions/guest-support/index.ts")
    if "type: 'SEND_NOTIFICATION'" in gs or 'type: "SEND_NOTIFICATION"' in gs:
        print("M guest-support must not call generic SEND_NOTIFICATION", file=sys.stderr)
        return 1
    if "GUEST_SUPPORT_MESSAGE" not in gs:
        print("G guest-support missing GUEST_SUPPORT_MESSAGE", file=sys.stderr)
        return 1
    if "claimAndSendTelegram" not in gs:
        print("G guest-support missing claimAndSendTelegram", file=sys.stderr)
        return 1
    if "ADMIN_FANOUT_RECIPIENT" not in gs:
        print("G guest-support missing admin sentinel", file=sys.stderr)
        return 1
    if "guest_notice_version: 1" not in gs and "guest_notice_version:1" not in gs:
        print("D guest-support must insert guest_notice_version=1", file=sys.stderr)
        return 1
    if "notify-chat-moderation" not in gs:
        print("H guest-support must keep Wave 4D moderation invoke", file=sys.stderr)
        return 1
    send_idx = gs.rfind("await claimAndSendTelegram")
    if send_idx < 0:
        print("G guest-support missing claimAndSendTelegram call", file=sys.stderr)
        return 1
    claim_win = gs[send_idx: send_idx + 900]
    if "escapeHtml(text)" in claim_win or "message: data.payload" in claim_win:
        print("guest Telegram notice must keep its minimized message field", file=sys.stderr)
        return 1
    if "supportBody: data.payload" not in claim_win or "contactInfo: data.contact_info" not in claim_win:
        print("guest MAX support notice must include consented support details", file=sys.stderr)
        return 1
    if "Роль: Посетитель" not in gs:
        print("guest notice body missing", file=sys.stderr)
        return 1
    if "Новое обращение с сайта" not in gs:
        print("guest notice title missing", file=sys.stderr)
        return 1

    bot = read("supabase/functions/telegram-bot/index.ts")
    if "SEND_NOTIFICATION" not in bot:
        print("O telegram-bot SEND_NOTIFICATION branch missing", file=sys.stderr)
        return 1
    if "unsupported" not in bot or "404" not in bot:
        print("O telegram-bot SEND_NOTIFICATION must reject", file=sys.stderr)
        return 1
    if "sendTelegramMessage" in bot or "from('profiles')" in bot:
        print("O telegram-bot unauth SEND_NOTIFICATION branch still sends", file=sys.stderr)
        return 1

    ns = read("supabase/functions/notify-support-message/index.ts")
    if "SUPPORT_MESSAGE" not in ns:
        print("J Wave 2 SUPPORT_MESSAGE event type missing", file=sys.stderr)
        return 1
    if "unsupported_guest_message" not in ns:
        print("J Wave 2 guest 409 missing", file=sys.stderr)
        return 1
    if "GUEST_SUPPORT_MESSAGE" in ns:
        print("J Wave 2 must not reuse GUEST_SUPPORT_MESSAGE", file=sys.stderr)
        return 1

    dead = [
        "triggerTelegramNotification",
        "notifyChatModerationAlert",
        "notifyChatMessage",
        "notifySupportToAdmin",
        "notifySupportReply",
        "notifyPeers",
        "notifyAdmins",
        "notifyTelegram",
        "notifyStudioDirector",
        "projectPeerIds",
    ]
    skip_parts = {"node_modules", "dist", ".git"}
    hits = {name: [] for name in dead}
    for path in list(root.rglob("*.ts")) + list(root.rglob("*.tsx")):
        if any(part in skip_parts for part in path.parts):
            continue
        try:
            text = path.read_text(encoding="utf-8")
        except (UnicodeDecodeError, OSError):
            continue
        for name in dead:
            if name in text:
                hits[name].append(str(path).replace("\\", "/"))
    for name, files in hits.items():
        if files:
            print(f"K/L {name} refs remain: {files}", file=sys.stderr)
            return 1
    print("FINAL_GENERIC_CLEANUP_STATIC_OK")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
