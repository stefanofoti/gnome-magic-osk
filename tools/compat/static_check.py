#!/usr/bin/env python3
"""Static compatibility check.

Compares the keyboard.js of another GNOME Shell version with the private symbols used by hooks.js and with the
reference keyboard.js (the version the extension is tested on). Usage:

    static_check.py <hooks.js> <reference keyboard.js> <keyboard.js to check> <folder for the diffs>

Prints a Markdown report and exits with 1 if a symbol is missing (a feature would be disabled).
"""
import difflib
import os
import re
import sys

# FEATURES: category → class of keyboard.js where the symbol is searched
CLASS_OF = {'keyboard': 'Keyboard', 'manager': 'KeyboardManager', 'controller': 'KeyboardController',
            'key': 'Key', 'fields': 'Keyboard', 'keyFields': 'Key', 'managerFields': 'KeyboardManager'}
METHOD_KINDS = {'keyboard', 'manager', 'controller', 'key'}
# upstream symbols that are needed but not listed in FEATURES (constants, classes, resources)
EXTRA_PATTERNS = {
    'const KEY_SIZE = 2': r'const KEY_SIZE = 2;',
    'export Keyboard': r'export const Keyboard\b|export class Keyboard\b',
    'export KeyboardManager': r'export class KeyboardManager\b|export const KeyboardManager\b',
    'resources /org/gnome/shell/osk-layouts': r'/org/gnome/shell/osk-layouts',
    "'long-press' signal of Key": r"'long-press'",
    'layout.shiftKeys': r'\.shiftKeys\b',
    'KeyContainer.getRatio': r'\bgetRatio\(\)\s*\{',
}


# Long-press mechanisms (hooks.longPressMode): one complete mechanism is enough. The symbols of the absent one do
# not count as missing.
LONG_PRESS_APIS = {
    'gesture (51)': {'LongPressGesture': r'new Clutter\.LongPressGesture\(', '_menu': r'this\._menu\b'},
    'timer (50)': {'_release': r'\n    _release\(button', '_pressed': r'this\._pressed\b',
                   '_pressTimeoutId': r'this\._pressTimeoutId\b', '_extendedKeyboard': r'this\._extendedKeyboard\b'},
}


def read(path):
    with open(path, encoding='utf-8') as f:
        return f.read()


def parse_features(hooks):
    block = re.search(r'export const FEATURES = \{(.*?)\n\};', hooks, re.S).group(1)
    features = {}
    for name, body in re.findall(r'\n    (\w+): \{\n(.*?)\n    \},?', block, re.S):
        features[name] = {kind: re.findall(r"'([^']+)'", items)
                          for kind, items in re.findall(r'(\w+): \[([^\]]*)\]', body)}
    for name in re.findall(r'\n    (\w+): \{\},', block):   # features without private symbols
        features[name] = {}
    return features


def priv_symbols(hooks):
    """Fields and methods read by the accessors of priv (kb._x, key._x, page.x…)."""
    block = re.search(r'export const priv = \{(.*?)\n\};', hooks, re.S).group(1)
    names = set(re.findall(r'\b(?:kb|key|page|keyboard|controller|manager)\??\.(_\w+|shiftKeys|keyButton|getRatio)', block))
    return sorted(names)


def classes(source):
    """class name → text of its body (from 'class Name' to the next class)."""
    starts = [(m.start(), m.group(1)) for m in re.finditer(r'\bclass (\w+)(?: extends [\w.]+)? \{', source)]
    out = {}
    for i, (pos, name) in enumerate(starts):
        end = starts[i + 1][0] if i + 1 < len(starts) else len(source)
        out[name] = source[pos:end]
    return out


def method_body(class_text, name):
    m = re.search(r'\n    (?:async )?(?:get |set )?' + re.escape(name) + r'\([^)]*\) \{', class_text)
    if not m:
        return None
    depth, i = 0, m.end() - 1
    while i < len(class_text):
        c = class_text[i]
        if c == '{':
            depth += 1
        elif c == '}':
            depth -= 1
            if depth == 0:
                return class_text[m.start() + 1:i + 1]
        i += 1
    return class_text[m.start() + 1:]


def has_symbol(class_text, kind, name):
    if kind in METHOD_KINDS:
        return method_body(class_text, name) is not None
    return re.search(r'this\.' + re.escape(name) + r'\b', class_text) is not None


def main():
    hooks_path, ref_path, target_path, diff_dir = sys.argv[1:5]
    hooks, ref, target = read(hooks_path), read(ref_path), read(target_path)
    features = parse_features(hooks)
    ref_classes, tgt_classes = classes(ref), classes(target)
    os.makedirs(diff_dir, exist_ok=True)

    missing = {}                         # symbol → features that need it
    wrapped = set()
    for feature, needs in features.items():
        for kind, names in needs.items():
            cls = CLASS_OF.get(kind)
            for name in names:
                if kind in METHOD_KINDS:
                    wrapped.add((cls, name))
                if not has_symbol(tgt_classes.get(cls, ''), kind, name):
                    missing.setdefault(f'{cls}.{name}', set()).add(feature)

    # the controller has a field with a similar name in every version: only the one of Keyboard counts
    if not re.search(r'this\._contentHints?\b', tgt_classes.get('Keyboard', '')):
        missing.setdefault('Keyboard._contentHint(s)', set()).add('autoCaps')

    apis = [name for name, syms in LONG_PRESS_APIS.items() if all(re.search(rx, target) for rx in syms.values())]
    api_symbols = {sym for syms in LONG_PRESS_APIS.values() for sym in syms}
    other_missing = [name for name in priv_symbols(hooks)
                     if name not in api_symbols and not re.search(r'\b' + re.escape(name) + r'\b', target)]
    other_missing += [label for label, rx in EXTRA_PATTERNS.items() if not re.search(rx, target)]
    if not apis:
        other_missing.append('long press: neither the gesture (51) nor the timer (50)')

    changed = []
    for cls, name in sorted(wrapped):
        a = method_body(ref_classes.get(cls, ''), name)
        b = method_body(tgt_classes.get(cls, ''), name)
        if a is None or b is None or a == b:
            continue
        diff = difflib.unified_diff(a.splitlines(), b.splitlines(), f'reference/{cls}.{name}', f'checked/{cls}.{name}', lineterm='')
        path = os.path.join(diff_dir, f'{cls}.{name}.diff')
        with open(path, 'w', encoding='utf-8') as f:
            f.write('\n'.join(diff) + '\n')
        changed.append((f'{cls}.{name}', path))

    disabled = sorted({f for feats in missing.values() for f in feats})
    print(f'- keyboard.js identical to the reference: **{"yes" if ref == target else "no"}**')
    print(f'- Long press: {", ".join(apis) or "**unknown**"}')
    if missing:
        print(f'- Missing FEATURES symbols: **{len(missing)}**; features that would be disabled: {", ".join(disabled)}')
        for sym, feats in sorted(missing.items()):
            print(f'  - `{sym}` (for {", ".join(sorted(feats))})')
    else:
        print('- FEATURES symbols: all present')
    if other_missing:
        print(f'- Other missing symbols: {", ".join(f"`{n}`" for n in other_missing)}')
    else:
        print('- Other symbols (priv accessors, constants, resources): all present')
    if changed:
        print(f'- Wrapped methods whose body differs from the reference: **{len(changed)}** (to be reviewed)')
        for sym, path in changed:
            print(f'  - `{sym}`: `{path}`')
    else:
        print('- Wrapped methods: same body as the reference')
    return 1 if missing or other_missing else 0


if __name__ == '__main__':
    sys.exit(main())
