#!/usr/bin/env python3
"""Insert or revert Vizium security headers in a Caddyfile. Idempotent."""
from pathlib import Path
import argparse
import os
import re

MARK_BEGIN = "# vizium-security-headers begin"
MARK_END = "# vizium-security-headers end"

HEADERS_INNER = """
header {
	Strict-Transport-Security "max-age=31536000; includeSubDomains"
	X-Content-Type-Options "nosniff"
	X-Frame-Options "DENY"
	Referrer-Policy "strict-origin-when-cross-origin"
	Permissions-Policy "camera=(), microphone=(self), geolocation=()"
}
@storage path /storage/v1/object*
header @storage X-Content-Type-Options "nosniff"
header @storage Content-Security-Policy "default-src 'none'; sandbox"
""".strip("\n")


def load_path() -> Path:
    env = os.environ.get("CADDYFILE")
    candidates = [Path(env)] if env else []
    candidates += [
        Path("/root/supabase/docker/volumes/proxy/caddy/Caddyfile"),
        Path("/root/supabase/docker/volumes/caddy/Caddyfile"),
        Path("/tmp/Caddyfile"),
    ]
    for path in candidates:
        if path.exists():
            return path
    raise SystemExit("Caddyfile not found")


def strip_ours(text: str) -> str:
    text = re.sub(
        r"\n[ \t]*" + re.escape(MARK_BEGIN) + r".*?" + re.escape(MARK_END) + r"[ \t]*\n?",
        "\n",
        text,
        flags=re.S,
    )
    # Previous un-marked insert
    text = re.sub(
        r"\n[ \t]*header \{\n[ \t]*Strict-Transport-Security.*?header @storage Content-Security-Policy \"default-src 'none'; sandbox\"\n",
        "\n",
        text,
        flags=re.S,
    )
    return text


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--revert", action="store_true")
    args = parser.parse_args()
    path = load_path()
    original = path.read_text(encoding="utf-8")
    stripped = strip_ours(original)
    if args.revert:
        if stripped == original:
            print("caddy_headers_absent", path)
            return
        path.write_text(stripped, encoding="utf-8")
        print("caddy_headers_reverted", path)
        return
    raise SystemExit("insert disabled: Caddy reload breaks http_basic hashes; SPA CSP is in the Vite build")


if __name__ == "__main__":
    main()
