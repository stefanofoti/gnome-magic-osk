#!/bin/bash
# Builds the zip of the extension gnome-magic-osk@stefanofoti.github.io:
# 1. validates the layouts (tools/validate-layout.py);
# 2. creates the zip in dist/ with gnome-extensions pack, or with tools/pack.py if gnome-extensions is missing.
# The settings schema is compiled by gnome-extensions install.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT"

python3 -I tools/validate-layout.py --row-width 26 layouts/*.json

mkdir -p dist
ZIP=dist/gnome-magic-osk@stefanofoti.github.io.shell-extension.zip
if command -v gnome-extensions >/dev/null 2>&1; then
    args=(--force --out-dir=dist --podir=po)
    for extra in hooks.js hook-check.js LICENSE features layouts; do
        args+=(--extra-source="$extra")
    done
    for schema in schemas/*.gschema.xml; do
        args+=(--schema="$schema")
    done
    gnome-extensions pack "${args[@]}" .
else
    python3 -I tools/pack.py "$ZIP"
fi
ls -l "$ZIP"
