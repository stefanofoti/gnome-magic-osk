# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [0.1.0] - 2026-12-27

First release, for GNOME Shell 50 and 51.

### Added

**Keyboard**

- Full-width keys, all letters of the same size. The width can be set separately for landscape and portrait: as in GNOME, stretched by a factor, or full width.
- Adjustable height, and a suggestion bar of constant height, which can be hidden, so the keys do not move when suggestions appear.
- Word completion follows the suggestion bar. With `ibus-typing-booster` installed, some apps, such as Sublime Text, show the characters only after a space or Enter: turn the bar off to avoid it. The bar is on by default.
- A single layout for every language and every field, with Esc, Tab, Delete, Caps Lock, arrows, and emoji and hide keys. Italian, English (US), German, Spanish, Portuguese and French are built in, German as QWERTZ and the others (French too) as QWERTY, with the letters of the language as the first variant of the long press; chosen from the first input source or in the preferences.
- Optional number row. Without it, as by default, the digits are in `?123` and in the long press of the top row of letters, and the keyboard is lower with keys of the same height.
- Symbols (`?123`) in a grid, with a numeric keypad, the operators beside it and the brackets in pairs. F1-F12 have a page of their own (`F1-12`), with Home, End, Page Up, Page Down and Print.
- Number, phone, digit and PIN fields open the page with the numeric keypad. It can be turned off.
- In `?123`, a space after a symbol goes back to the letters, unless you are typing digits. It can be turned off.
- Sliding on the space bar moves the cursor; with Shift it selects, with Ctrl it moves by word. It can be turned off.
- Personal layouts: JSON files loaded from a folder and applied as soon as they are saved. An invalid file never removes the keyboard.
- Long press for accents and variants, with the first one preselected: release to insert it, or slide to another.
- Small hints on the keys for the first variant and the Shift character.
- Caps Lock that stays on until turned off, and symbols that stay until you go back to the letters.
- Held arrows, Delete and space repeat.
- ⌫ deletes the selected text in every app, for example after Ctrl+A, and stops when released.
- Automatic capitals only where they make sense: never in credential fields and terminals, nor at every letter in apps that do not report their text.
- Optional highlight of the digit keys in number, phone, digit and PIN fields.

**Modifiers**

- Ctrl, Alt, Super and Shift also work with arrows, Tab, Esc, Enter, Delete and the function keys. Ctrl, Alt and Super also work with ⌫, and stay on when you switch to the symbols. On the symbol pages Shift applies to the next special key, as in Shift+F5.
- A double tap on Ctrl or Alt locks it.
- A tap on Super opens or closes the overview; a long press applies it to the next key.

**Appearance**

- Adjustable space between keys, corner radius and font size.

**Opening**

- Automatic as in GNOME, always, or only manually, without changing the system setting.
- Optional panel button that opens and closes the keyboard, even with a physical keyboard attached.
- Excluded apps, where the keyboard does not open by itself.
- Optional fix that opens the keyboard when a text field is tapped in Google Chrome and Chromium.
- On the unlock screen, the keyboard opens on the password field even right after a physical keyboard is detached or after suspend.
- Workaround for a crash of GNOME Shell when the keyboard goes away right after a key was sent, for example when a physical keyboard is attached.

**Preferences**

- All the settings in one window. Changes apply at once, even with the keyboard open, and the defaults can be restored.
- Interface in English and Italian.

### Known limitations

- GNOME Shell 50 has been tested only automatically, not on a real device.
- The German, Spanish, Portuguese and French layouts have not been checked by native speakers.
- The fix for Chrome has some [limits](https://github.com/stefanofoti/gnome-magic-osk/blob/main/docs/settings.md#chrome-and-chromium).
