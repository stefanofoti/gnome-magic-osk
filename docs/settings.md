# Settings

Open the preferences from the Extensions app, or with:

```bash
gnome-extensions prefs gnome-magic-osk@stefanofoti.github.io
```

Every change applies at once, even with the keyboard open. **Restore defaults** resets everything, including the excluded apps and the layout folder.

## Layout

| Preference | Key | Values | Default |
|---|---|---|---|
| Single layout | `fixed-layout` | on, off | on |
| Keyboard layout | `fixed-layout-name` | `auto`: [by the first input source](layouts.md); `gnome-magic-osk-it`, `-us`, `-de`, `-es`, `-pt`, `-fr` or the name of a [personal layout](layouts.md#personal-layouts) | `auto` |
| Number row | `number-row` | on, off. When off, the [compact variant](layouts.md#number-row) of the layout is used: digits in `?123` and in the long press of the top letters, one row less and a lower keyboard | off |
| Open ?123 in numeric fields | `numeric-symbols` | on, off. Number, phone, digit and PIN fields start from the page with the numeric keypad | on |
| Folder of personal layouts | `user-layouts-dir` | Absolute path, or starting with `~/`; empty = `~/.local/share/gnome-magic-osk/layouts` | empty |

With the single layout off, GNOME chooses the layout from the active language and the type of field.

## Size

| Preference | Key | Values | Default |
|---|---|---|---|
| Width in landscape | `width-mode-landscape` | `natural`: as in GNOME; `stretch`: natural width times the factor below; `fill`: full width | `fill` |
| Width in portrait | `width-mode-portrait` | As above | `fill` |
| Stretch factor | `stretch-factor` | 1.0 – 3.0 | 2.0 |
| Numeric layouts at natural width | `stretch-exclude-special` | on, off. Without the single layout, the GNOME layouts for numbers, phone and digits are not widened | on |
| Height in landscape | `height-landscape` | 0.20 – 0.50, fraction of the screen height | 0.40 |
| Height in portrait | `height-portrait` | 0.15 – 0.50, fraction of the screen height | 0.22 |
| Suggestion bar | `show-suggestions` | on, off. Also turns [word completion](#word-suggestions) on and off. The words need `ibus-typing-booster` | on |

The heights refer to a layout of five rows. Without the number row the keyboard is about a fifth lower, so the keys keep their height. The suggestion bar takes its space from the keys.

### Word suggestions

The words come from GNOME, which gets them from `ibus-typing-booster`. If the bar stays empty, install that package and a dictionary for your language, then log out and log in again:

```bash
sudo dnf install ibus-typing-booster hunspell-en-US      # Fedora
sudo apt install ibus-typing-booster hunspell-en-us      # Ubuntu, Debian
```

GNOME turns the suggestions on only with plain keyboard layouts, not with input methods such as Pinyin or Anthy. If you do not want them, turn off **Suggestion bar**: the keys get its space.

While `ibus-typing-booster` completes words it holds the word being typed until a space or Enter: some apps, such as Sublime Text, do not show it before then. The suggestion bar decides:

- **On**: completion as in GNOME, with that delay in those apps.
- **Off**: no completion. Every character goes to the app at once.

An IBus input method chosen as input source, ibus-typing-booster included, works as in GNOME in both cases.

## Appearance

| Preference | Key | Values | Default |
|---|---|---|---|
| Space between keys | `key-gap` | 0 – 8 pixels around each key | 2 |
| Key corners | `key-radius` | 0 – 24 pixels; 0 = sharp corners | 4 |
| Font size | `font-scale` | 0.8 – 1.5 | 1.0 |
| Hints on keys | `show-hints` | on, off. First variant on vowels, Shift character on the other keys; without the number row, the digit of the top letters | on |
| Highlight digits in numeric fields | `numeric-hint` | on, off. Applies to number, phone, digit and PIN fields | off |

## Special keys

| Preference | Key | Values | Default |
|---|---|---|---|
| Tap on Super opens the overview | `super-tap-overview` | on, off. When on, a long press latches Super for the next key | on |
| Lock with a double tap | `modifier-lock-on-double-tap` | on, off. Ctrl and Alt stay active until tapped again, or until the field changes or the keyboard closes | on |
| Repeat held keys | `key-repeat` | on, off. Arrows, Delete and space | on |
| Back to the letters after a symbol | `symbols-return` | on, off. In `?123`, a space right after a symbol goes back to the letters; not after a digit, nor in numeric fields, passwords and the unlock screen | on |
| Move the cursor with the space bar | `space-cursor` | on, off. Slide left or right on the space bar. After Shift it selects, after Ctrl it moves by word | on |

## Opening

| Preference | Key | Values | Default |
|---|---|---|---|
| Keyboard opening | `show-mode` | `auto`: as in GNOME, with a touchscreen; `always`: also with mouse and physical keyboard; `never`: only manually | `auto` |
| Panel button | `panel-button` | on, off. Opens and closes the keyboard, even with a physical keyboard attached | off |
| Fix the on-screen keyboard in Chrome | `chrome-osk-fix` | on, off | off |
| Excluded apps | `blocked-apps` | List of `.desktop` ids. The keyboard does not open by itself in these apps | empty |

The swipe from the bottom edge and the panel button work in every mode and in the excluded apps. On the unlock screen the keyboard opens as in GNOME, whatever the settings. The system setting for the on-screen keyboard (`screen-keyboard-enabled`) is never changed.

### Chrome and Chromium

Google Chrome and Chromium do not ask GNOME to open the keyboard. With the fix on, it opens when you tap a text field. Limits:

- Only a short tap with one finger counts: not a long press, a drag, the mouse or a pen.
- A field that gets the focus without a tap does not open it; tap the field.
- It may open when it is not needed: on fields that ask for no keyboard (`inputmode="none"`), and when you tap a part of the window that leaves a text field active, such as the empty area of the tab strip.
- Chrome must run natively on Wayland, not in XWayland.

## From the command line

The schema is in the folder of the extension, so `gsettings` needs its path:

```bash
SCHEMAS=~/.local/share/gnome-shell/extensions/gnome-magic-osk@stefanofoti.github.io/schemas
gsettings --schemadir $SCHEMAS list-recursively org.gnome.shell.extensions.gnome-magic-osk
gsettings --schemadir $SCHEMAS set org.gnome.shell.extensions.gnome-magic-osk height-landscape 0.35
gsettings --schemadir $SCHEMAS reset org.gnome.shell.extensions.gnome-magic-osk height-landscape
```
