#!/usr/bin/env python3
"""Print the CHANGELOG.md section for a release tag; fail if the tag does not match the sources.

Usage: python3 -I tools/release-notes.py v0.1.0[-rc.1]
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def main():
    tag = sys.argv[1]
    match = re.fullmatch(r'v(\d+\.\d+\.\d+)(-[\w.]+)?', tag)
    if not match:
        sys.exit(f'{tag}: expected vX.Y.Z or vX.Y.Z-suffix')
    version = match.group(1)
    declared = json.loads((ROOT / 'metadata.json').read_text(encoding='utf-8'))['version-name']
    if declared != version:
        sys.exit(f'{tag}: metadata.json declares version-name {declared}')
    changelog = (ROOT / 'CHANGELOG.md').read_text(encoding='utf-8')
    section = re.search(rf'^## \[?{re.escape(version)}\]?(?=\s|$)([^\n]*)\n(.*?)(?=^## |\Z)', changelog, re.S | re.M)
    if not section or not section.group(2).strip():
        sys.exit(f'{tag}: no section for {version} in CHANGELOG.md')
    if not match.group(2) and 'unreleased' in section.group(1).lower():
        sys.exit(f'{tag}: CHANGELOG.md still says that {version} is unreleased: write the date')
    print(section.group(2).strip())


if __name__ == '__main__':
    main()
