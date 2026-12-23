# Layouts

The extension uses one layout for every language and every text field. These are built in, with keys of the same size in the same places:

| Name | Layout | Chosen by `auto` for the input sources |
|---|---|---|
| `gnome-magic-osk-it` | Italian | `it` |
| `gnome-magic-osk-us` | English (US) | all the others |
| `gnome-magic-osk-de` | German | `de`, `at`, `ch` |
| `gnome-magic-osk-es` | Spanish | `es`, `latam` |
| `gnome-magic-osk-pt` | Portuguese | `pt`, `br` |
| `gnome-magic-osk-fr` | French | `fr`, `ca` (not `ca+eng`, which gets US), `ch+fr` |

Each has a variant without the number row, with `-compact` at the end of the name.

The letters of the language are the first variant of the long press; there are no extra keys for them. German is QWERTZ. The others are QWERTY, **French too**: AZERTY needs more keys in the second row of letters than the common arrangement has.

By default (`auto`) the extension looks at the first input source of the system. Choose another layout under **Keyboard layout** in the preferences. With **Single layout** off, GNOME chooses the layout from the active language and the type of field, as without the extension.

## Personal layouts

Put a JSON file in `~/.local/share/gnome-magic-osk/layouts/`, or in the folder set in the preferences. The folder is watched: a saved change applies at once, with no logout.

**To change a built-in layout**, give the file the same name; it replaces the built-in one:

```bash
EXT=~/.local/share/gnome-shell/extensions/gnome-magic-osk@stefanofoti.github.io
mkdir -p ~/.local/share/gnome-magic-osk/layouts
cp $EXT/layouts/gnome-magic-osk-us.json ~/.local/share/gnome-magic-osk/layouts/
```

**To add a layout**, use another name and select it by hand. Names may contain letters, digits and `_ + . -`; `auto` is reserved.

```bash
EXT=~/.local/share/gnome-shell/extensions/gnome-magic-osk@stefanofoti.github.io
cp $EXT/layouts/gnome-magic-osk-us.json ~/.local/share/gnome-magic-osk/layouts/my-layout.json
gsettings --schemadir $EXT/schemas \
  set org.gnome.shell.extensions.gnome-magic-osk fixed-layout-name my-layout
```

The validator is in the repository, not in the installed extension. From a clone, check the file before saving it in the folder:

```bash
python3 -I tools/validate-layout.py my-layout.json
```

Without a clone, save the file and look at the journal, as below.

A layout that cannot be loaded never removes the keyboard. The extension uses the built-in layout with the same name or, if there is none, the GNOME layouts, and writes the reason to the journal:

```bash
journalctl --user -b | grep gnome-magic-osk
```

## Number row

With **Number row** off, which is the default, the extension looks for a layout with the same name and `-compact` at the end, such as `my-layout-compact`, personal or built in. If there is none, the layout stays as it is.

So, if you change a built-in layout, change its compact variant: it is the one in use until you turn **Number row** on. In the built-in ones:

- the digits are the first long-press variant of the top letters: `["e", "3", "è", "é"]`. The digit is shown at the top right of the key, and the accent of a vowel at the top left;
- ⌫ takes the place of Delete, Esc is in `?123` and Delete in the page of `F1-12`.

## Format

It is the format of the GNOME Shell layouts (`data/osk-layouts/` in its sources), with some rules of its own.

```json
{
  "locale": "us",
  "name": "My layout",
  "levels": [
    {
      "level": "default",
      "mode": "default",
      "rows": [
        [
          {"label": "Esc", "keyval": "0xff1b", "width": 2.5},
          {"strings": ["e", "è", "é"], "width": 2},
          {"action": "delete", "iconName": "osk-delete-symbolic", "width": 3.5}
        ]
      ]
    }
  ]
}
```

### Widths

- Widths are in **doubled units**: a letter is `2`, and a row of the built-in layouts adds up to `26`. GNOME attaches keys to whole half-unit columns, so a quarter of a letter can only be written this way.
- `width` and `leftOffset` (empty space before a key) must be multiples of `0.5`. The default `width` is `1`.
- No row may be empty. Every row of every level must have the same total, and every level the same number of rows; otherwise the keys would change size with the level.

### Levels

| Level | Content | How it is reached |
|---|---|---|
| `default` | Lowercase letters; required | — |
| `shift` | Uppercase letters and the symbols of Shift; goes back to `default` after a character | Shift |
| `caps` | Uppercase letters, digits and punctuation as in `default`; stays active | Caps Lock |
| `opt` | Symbols and numeric keypad; stays active, except for a space [after a symbol](settings.md#special-keys) | `?123` |
| `opt+shift` | F1-F12, Home, End, Page Up, Page Down and more symbols; stays active | `F1-12` in `opt` |

Use these names: the extension gives them the behaviour in the table. GNOME Shell does not use the `mode` field, but the validator requires `default`, `latched` or `locked`.

### Keys

A key needs at least one of `strings`, `keyval` and `action`.

| Field | Meaning |
|---|---|
| `strings` | The character, followed by the variants of the long press. The first variant is preselected, and it is shown as a small hint on vowels or if it is a digit |
| `keyval` | Special key, as a hexadecimal keysym in a string: `"0xff09"` is Tab. It wins over `strings` |
| `action` | `levelSwitch` (with `level`), `modifier` (with the `keyval` of a modifier), `delete`, `emoji`, `hide`, `languageMenu` |
| `label` | Text on the key, for keys with no character |
| `iconName` | Icon on the key, instead of a text |
| `width`, `leftOffset` | See above |

Common keyvals:

| Key | Keyval | Key | Keyval |
|---|---|---|---|
| Esc | `0xff1b` | Ctrl | `0xffe3` |
| Tab | `0xff09` | Alt | `0xffe9` |
| Enter | `0xff0d` | Super | `0xffeb` |
| Delete | `0xffff` | F1 … F12 | `0xffbe` … `0xffc9` |
| Insert | `0xff63` | ← ↑ → ↓ | `0xff51` `0xff52` `0xff53` `0xff54` |
| Print | `0xff61` | | |
| Home, End | `0xff50`, `0xff57` | Page Up, Page Down | `0xff55`, `0xff56` |

For Shift and Caps Lock use a `levelSwitch` with the icons `osk-shift-symbolic` and `osk-caps-lock-symbolic`: the extension recognizes the keys from the icons and highlights them.

In `opt+shift`, special keys are sent with Shift only if the page has such a Shift key. The built-in layouts open that page with a text key (`F1-12`) and have Shift as a modifier instead, in both symbol pages: `{"action": "modifier", "iconName": "osk-shift-symbolic", "keyval": "0xffe1"}`. It applies to the next special key, as in Shift+F5 or Shift+arrow, and is not applied to characters.

In the symbol pages of the built-in layouts every key is as wide as one or two letters, so the columns are aligned.

## Adding a built-in layout

1. Add `layouts/gnome-magic-osk-<id>.json` and `layouts/gnome-magic-osk-<id>-compact.json`, with the same widths and special keys as the others.
2. Add it to `automaticLayout()` in `features/layout-choice.js`, if an input source should select it.
3. Add it to `layouts()` in `prefs.js`, to the description of `fixed-layout-name` in the schema, and to the tests in `tests/layout-check.test.mjs`.
4. Name the language where the built-in ones are listed: this page, `docs/settings.md`, `README.md`, the description in `metadata.json` and `CHANGELOG.md`.
5. Run `tools/update-po.sh` and complete the translations.
6. Run the [checks](development.md#checks-without-gnome).
