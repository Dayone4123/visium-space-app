#!/usr/bin/env python3
"""ClamAV is forbidden on this VPS. This entrypoint only tears the stack down."""
from pathlib import Path
import runpy

if __name__ == "__main__":
    runpy.run_path(str(Path(__file__).with_name("vps-remove-clamav.py")), run_name="__main__")
