#!/usr/bin/env python3
"""Validates an on-screen keyboard layout for GNOME Shell 50 and 51.

Checks:
- valid JSON, with "levels", "locale", "name";
- levels with unique names, a known "mode" and the same number of rows;
- every width (width, leftOffset) a multiple of 0.5: KeyContainer.appendKey attaches the keys to whole
  columns (x KEY_SIZE = 2), so other values are truncated;
- every row of every level with the same sum of width + leftOffset;
- every key with a known action, a known keyval or "strings";
- levelSwitch towards existing levels, modifier with the keyval of a modifier.

Usage: tools/validate-layout.py [--row-width N] layout.json [others.json ...]
Exits with 1 if it finds errors; warnings do not change the outcome.
"""

import argparse
import json
import sys

MODES = {'default', 'latched', 'locked'}
ACTIONS = {'hide', 'languageMenu', 'emoji', 'modifier', 'delete', 'levelSwitch'}
MODIFIER_KEYVALS = {
    0xffe1: 'Shift_L', 0xffe2: 'Shift_R', 0xffe3: 'Control_L', 0xffe4: 'Control_R',
    0xffe9: 'Alt_L', 0xffea: 'Alt_R', 0xffeb: 'Super_L', 0xffec: 'Super_R',
    0xfe03: 'ISO_Level3_Shift',
}
KEYVALS = {
    0xff08: 'BackSpace', 0xff09: 'Tab', 0xff0d: 'Return', 0xff1b: 'Escape',
    0xffff: 'Delete', 0xff63: 'Insert', 0xff50: 'Home', 0xff57: 'End',
    0xff55: 'Page_Up', 0xff56: 'Page_Down',
    0xff51: 'Left', 0xff52: 'Up', 0xff53: 'Right', 0xff54: 'Down',
    0xff61: 'Print', 0xff13: 'Pause', 0xff14: 'Scroll_Lock', 0xff67: 'Menu',
    **{0xffbe + i: f'F{i + 1}' for i in range(12)},
    **MODIFIER_KEYVALS,
}
# icons in GNOME Shell 51 (gnome-shell-icons.gresource) and in the Adwaita theme
KNOWN_ICONS = {
    'osk-caps-lock-symbolic', 'osk-delete-symbolic', 'osk-emoji-picker-symbolic',
    'osk-enter-symbolic', 'osk-hide-symbolic', 'osk-layout-symbolic',
    'osk-shift-symbolic', 'osk-zwnj-symbolic',
    'go-up-symbolic', 'go-down-symbolic', 'go-previous-symbolic', 'go-next-symbolic',
    'view-app-grid-symbolic',
}


def half_units(value):
    return float(value * 2).is_integer()


def keyval_ok(value):
    if value in KEYVALS:
        return True
    # printable Latin-1 and Unicode keysyms (0x01000000 + codepoint)
    return 0x20 <= value <= 0xff or 0x01000100 <= value <= 0x0110ffff


def validate(path, row_width=None):
    errors, warnings = [], []
    err = errors.append
    warn = warnings.append

    try:
        with open(path, encoding='utf-8') as f:
            data = json.load(f)
    except (OSError, ValueError) as e:
        return [f'{path}: unreadable JSON: {e}'], [], {}

    for field in ('levels', 'locale', 'name'):
        if field not in data:
            err(f'missing field "{field}"')
    levels = data.get('levels') or []
    if not isinstance(levels, list) or not levels:
        err('"levels" is empty or not a list')
        return errors, warnings, {}

    names = [lv.get('level') for lv in levels]
    for n in {n for n in names if names.count(n) > 1}:
        err(f'duplicate level "{n}"')
    if 'default' not in names:
        err('missing level "default" (used by _updateKeys)')
    level_names = set(names)

    n_rows = {len(lv.get('rows') or []) for lv in levels}
    if len(n_rows) > 1:
        err(f'different number of rows between levels: {sorted(n_rows)} '
            '(the ratio, and so the height of the keys, would change with the level)')

    summary = {}
    for lv in levels:
        name = lv.get('level', '?')
        if lv.get('mode') not in MODES:
            err(f'[{name}] mode "{lv.get("mode")}" is not valid')
        rows = lv.get('rows') or []
        totals = []
        for ri, row in enumerate(rows, 1):
            total = 0.0
            for ki, key in enumerate(row, 1):
                where = f'[{name}] row {ri} key {ki}'
                width = key.get('width', 1)
                offset = key.get('leftOffset', 0)
                for fname, v in (('width', width), ('leftOffset', offset)):
                    if not isinstance(v, (int, float)) or v < 0:
                        err(f'{where}: invalid {fname} ({v!r})')
                        continue
                    if not half_units(v):
                        err(f'{where}: {fname} {v} is not a multiple of 0.5 '
                            '(the grid would truncate it)')
                    total += v

                action = key.get('action')
                strings = key.get('strings')
                keyval = key.get('keyval')
                kv = None
                if keyval is not None:
                    try:
                        kv = int(keyval, 16)
                    except (TypeError, ValueError):
                        err(f'{where}: keyval "{keyval}" is not hexadecimal')
                    else:
                        if not keyval_ok(kv):
                            err(f'{where}: unknown keyval {keyval}')
                if action is not None and action not in ACTIONS:
                    err(f'{where}: unknown action "{action}"')
                if action is None and kv is None and not strings:
                    err(f'{where}: key with no action, keyval or strings')
                if strings is not None:
                    if not isinstance(strings, list) or not all(isinstance(s, str) and s for s in strings):
                        err(f'{where}: strings must be a list of non-empty strings')
                    elif len(set(strings)) != len(strings):
                        warn(f'{where}: duplicate variants in {strings}')
                if action == 'levelSwitch':
                    if key.get('level') not in level_names:
                        err(f'{where}: levelSwitch to missing level "{key.get("level")}"')
                elif action == 'modifier':
                    if kv not in MODIFIER_KEYVALS:
                        err(f'{where}: modifier with keyval {keyval}, which is not a modifier')
                elif kv in MODIFIER_KEYVALS:
                    warn(f'{where}: modifier keyval without "action": "modifier"')
                if not (key.get('label') or key.get('iconName') or strings):
                    err(f'{where}: key with no label, icon or character')
                icon = key.get('iconName')
                if icon and icon not in KNOWN_ICONS:
                    warn(f'{where}: icon "{icon}" not known in GNOME Shell 51')
                if strings and kv is not None:
                    warn(f'{where}: both keyval and strings: the keyval wins')
                if action == 'languageMenu':
                    warn(f'{where}: language key (useless in the single layout)')
            totals.append(total)
        for ri, t in enumerate(totals, 1):
            if t == 0:
                err(f'[{name}] row {ri} is empty')
            target = row_width if row_width is not None else totals[0] if totals else 0
            if t != target:
                err(f'[{name}] row {ri}: sum {t:g}, expected {target:g}')
        if row_width is None and totals:
            row_width = totals[0]
        summary[name] = (len(rows), totals[0] if totals else 0)
    return errors, warnings, summary


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('--row-width', type=float, help='expected sum of every row (default: that of the first row)')
    ap.add_argument('layouts', nargs='+')
    args = ap.parse_args()
    failed = False
    for path in args.layouts:
        errors, warnings, summary = validate(path, args.row_width)
        for w in warnings:
            print(f'{path}: warning: {w}')
        for e in errors:
            print(f'{path}: error: {e}')
        if errors:
            failed = True
            print(f'{path}: INVALID ({len(errors)} errors, {len(warnings)} warnings)')
        else:
            levels = ', '.join(f'{n} {r}×{w:g}' for n, (r, w) in summary.items())
            print(f'{path}: valid ({levels}; {len(warnings)} warnings)')
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
