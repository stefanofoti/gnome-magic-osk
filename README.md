# Gnome Magic OSK

**A better on-screen keyboard for GNOME**, for tablets and 2-in-1 laptops: big keys across the whole screen, word suggestions, and the keys that GNOME leaves out, such as arrows, Tab, Ctrl and Alt.

![Typing "Hello, nice to meet you" on the keyboard](docs/images/typing.webp)

It improves the keyboard that GNOME already has. Free, private, and easy to remove.

**[Install](#install)** · **[Tips](#tips)** · **[Settings](#settings)** · **[Problems?](#troubleshooting)**

## See it in action

### Finish words with a tap

Type a few letters, then tap the word you want.

![Typing "tomo" and tapping "tomorrow" in the suggestions](docs/images/suggestions.webp)

### Accents and symbols

Hold a letter, slide to the accent and let go. Tap `?123` for symbols: after a space, the letters come back.

![Holding e to type é and è, and typing a plus sign from the symbols](docs/images/special-characters.webp)

### Move the cursor with the space bar

Slide left or right on it to fix a typo, without aiming at the text.

![Sliding on the space bar to turn "bred" into "bread"](docs/images/move-cursor.webp)

### Before and after

| GNOME | Gnome Magic OSK |
|---|---|
| ![The default keyboard of GNOME: narrow keys in the middle of the screen](docs/images/gnome-default.png) | ![The keyboard of the extension, at full width](docs/images/keyboard.png) |

### And also

- **The same keyboard everywhere**, in English, Italian, German, Spanish, Portuguese or French, or [your own layout](docs/layouts.md).
- **Real shortcuts**, such as Ctrl+C, Alt+Tab or Shift+arrows.
- **A numeric keypad** that opens by itself where you type numbers.
- **Your size and style**: height, width, gaps, corners, text size.
- **Private**: no network, and the extension never saves what you type.

## Install

You need **GNOME 50 or 51** (see **Settings → System → About**) on Wayland, the default.

1. **Download** the file ending in `.shell-extension.zip` from the [latest release](https://github.com/stefanofoti/gnome-magic-osk/releases/latest). Do not unpack it.

2. **Open a terminal** in the folder of the download: in Files, right-click an empty area and choose **Open in Terminal**. Then paste this and press Enter:

   ```bash
   gnome-extensions install --force gnome-magic-osk*.shell-extension.zip
   ```

3. **Log out and log in again**, so that GNOME finds the extension.

4. **Turn it on**: paste this in a terminal.

   ```bash
   gnome-extensions enable gnome-magic-osk@stefanofoti.github.io
   ```

That's it: **tap a text field**, or swipe up from the bottom edge of the screen.

**No word suggestions?** They need one more package, `ibus-typing-booster`: see [how to add it](docs/settings.md#word-suggestions).

**To update**, repeat steps 1 to 3 with the new file. Your settings are kept.

<details>
<summary>Install from source</summary>

You need Git and Podman or Docker:

```bash
git clone https://github.com/stefanofoti/gnome-magic-osk.git
cd gnome-magic-osk
tools/container-build.sh
cd dist
```

Then run the command of step 2 and go on from there. To build without containers, see the [development guide](docs/development.md#build).

</details>

## Tips

| To | Do this |
|---|---|
| Type a number | Hold a letter of the top row, or tap `?123` |
| Type an accent | Hold the letter, slide to the accent, let go |
| Close the keyboard | Tap the key with a keyboard and an arrow |
| Select text | Tap Shift, then slide on the space bar or tap an arrow |
| Use a shortcut | Tap Ctrl or Alt, then the other key; double tap to lock it |
| Open the overview | Tap the key with a grid of dots (Super); hold it to use it in a shortcut |
| Find Esc | Tap `?123` |
| Find F1-F12, Home, End and Delete | Tap `?123`, then `F1-12` |

**Symbols and numeric keypad:**

![The symbols, with the numeric keypad on the right](docs/images/symbols.png)

## Settings

Open the **Extensions** app and choose the settings of Gnome Magic OSK, or run:

```bash
gnome-extensions prefs gnome-magic-osk@stefanofoti.github.io
```

<img src="docs/images/preferences.png" width="420" alt="The preferences window">

Changes apply at once. For example, turn on **Number row** to always see the digits:

![The keyboard with the number row](docs/images/number-row.png)

See [all the settings](docs/settings.md).

## Troubleshooting

**`enable` says that the extension does not exist.** Log out and log in again, then repeat step 4.

**The keyboard does not open when a physical keyboard or a mouse is in use.** This is how GNOME works. Set **Keyboard opening** to **Always**, or turn on the **Panel button**.

**The login screen shows the standard keyboard of GNOME.** Extensions start only after the login, so this happens at every restart. When you unlock the screen later, you get this keyboard.

**The keyboard does not open in Google Chrome or Chromium.** Turn on **Fix the on-screen keyboard in Chrome**. It has some [limits](docs/settings.md#chrome-and-chromium).

**The desktop does not start or the keyboard is unusable.** See [how to recover](docs/development.md#if-the-keyboard-or-the-shell-no-longer-works).

**The suggestion bar stays empty.** [Install `ibus-typing-booster`](docs/settings.md#word-suggestions), or turn off **Suggestion bar** to give its space to the keys.

**Letters appear only after a space or Enter.** In some apps, such as Sublime Text, this happens while `ibus-typing-booster` completes the words. Turn off **Suggestion bar**: see [word suggestions](docs/settings.md#word-suggestions).

**Something else?** [Open an issue](https://github.com/stefanofoti/gnome-magic-osk/issues/new/choose).

The extension changes private parts of GNOME Shell, so it works only with the versions listed above. If a part it needs is missing, only the feature that uses it turns off. GNOME 50 is tested automatically, not on a real device.

## Uninstall

```bash
gnome-extensions uninstall gnome-magic-osk@stefanofoti.github.io
```

This leaves your settings and personal layouts. To remove them too:

```bash
dconf reset -f /org/gnome/shell/extensions/gnome-magic-osk/
rm -r ~/.local/share/gnome-magic-osk ~/.cache/gnome-magic-osk
```

## Contributing

Bug reports and pull requests are welcome: start from [`CONTRIBUTING.md`](CONTRIBUTING.md). See also [how the code works](docs/architecture.md), [how to build and test](docs/development.md) and the [changelog](CHANGELOG.md).

Much of the code was written with the help of AI tools (Claude) and is reviewed and tested by the maintainer.

## License

[GPL-3.0-or-later](LICENSE). The extension builds on the on-screen keyboard of [GNOME Shell](https://gitlab.gnome.org/GNOME/gnome-shell).
