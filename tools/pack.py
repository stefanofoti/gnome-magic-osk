#!/usr/bin/env python3
"""Creates the zip of the extension without gnome-extensions (tools/build.sh uses it only if that is missing).

Same content as `gnome-extensions pack` with the options of build.sh: metadata.json, extension.js, prefs.js,
stylesheet.css, hooks.js, hook-check.js, LICENSE, features/, layouts/, schemas/*.gschema.xml and the translations compiled from po/.
The schema is not compiled in the zip: `gnome-extensions install` does it.
Needs msgfmt (gettext) and glib-compile-schemas.

Usage: python3 -I tools/pack.py [zip file]   (default dist/gnome-magic-osk@stefanofoti.github.io.shell-extension.zip)
"""
import json
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TOP = ['metadata.json', 'extension.js', 'prefs.js', 'stylesheet.css', 'hooks.js', 'hook-check.js', 'LICENSE']
TREES = ['features', 'layouts']


def main():
    uuid = json.loads((ROOT / 'metadata.json').read_text())['uuid']
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'dist' / f'{uuid}.shell-extension.zip'
    files = {}                                    # path in the zip → file on disk
    for name in TOP:
        if (ROOT / name).is_file():
            files[name] = ROOT / name
    for tree in TREES:
        for f in sorted((ROOT / tree).rglob('*')):
            if f.is_file() and '__pycache__' not in f.parts:
                files[f.relative_to(ROOT).as_posix()] = f
    schemas = sorted((ROOT / 'schemas').glob('*.gschema.xml'))
    for s in schemas:
        files[f'schemas/{s.name}'] = s
    with tempfile.TemporaryDirectory() as tmp:
        # the schema is only checked: gnome-extensions install compiles it
        subprocess.run(['glib-compile-schemas', '--strict', '--dry-run', str(ROOT / 'schemas')], check=True)
        uuid = json.loads((ROOT / 'metadata.json').read_text())['uuid']
        for po in sorted((ROOT / 'po').glob('*.po')):
            mo = Path(tmp) / f'{po.stem}.mo'
            subprocess.run(['msgfmt', '-c', '-o', str(mo), str(po)], check=True)
            files[f'locale/{po.stem}/LC_MESSAGES/{uuid}.mo'] = mo
        out.parent.mkdir(parents=True, exist_ok=True)
        tmp_zip = out.with_name(out.name + '.part')
        with zipfile.ZipFile(tmp_zip, 'w', zipfile.ZIP_DEFLATED) as z:
            for arc, path in files.items():
                info = zipfile.ZipInfo(arc, date_time=(2026, 1, 1, 0, 0, 0))
                info.compress_type = zipfile.ZIP_DEFLATED
                info.external_attr = 0o644 << 16
                z.writestr(info, path.read_bytes())
        tmp_zip.replace(out)
    print(f'{out} ({len(files)} files)')


if __name__ == '__main__':
    main()
