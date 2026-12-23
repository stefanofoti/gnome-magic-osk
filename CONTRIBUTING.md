# Contributing

This project follows a [code of conduct](CODE_OF_CONDUCT.md). Report security problems [privately](SECURITY.md).

## Reporting a problem

Open an issue with:

- the GNOME Shell version (`gnome-shell --version`) and the distribution;
- the app and the type of field where it happens;
- whether it also happens with the extension disabled;
- the messages in the journal: `journalctl --user -b | grep -E 'gnome-magic-osk|keyboard.js'`.

Read the messages before posting them, and remove anything personal.

## Changing the code

[`docs/development.md`](docs/development.md) explains how to build and test, [`docs/architecture.md`](docs/architecture.md) how the code works and why.

### Rules

1. **Wrap, never replace.** Change GNOME Shell only with `this.wrap()` of a feature, and call the original method. Other extensions may wrap the same methods.
2. **`disable()` restores everything**: methods, signals, timeouts, styles, resources, pressed keys. Nothing may be left after repeated enabling and disabling.
3. **Private symbols only in `hooks.js`.** List what a feature needs in `FEATURES`, so that it turns itself off if a symbol is missing.
4. **No code at module level** other than imports and constants.
5. **Exceptions must not reach the shell.** Use `this.safe()` or `try/catch`, and log with the `gnome-magic-osk:` prefix.
6. **No key may stay pressed.** Every modifier or key pressed on the virtual device is released when the keyboard closes, the layout changes or the extension is disabled.
7. **No work without a reason.** Nothing runs per frame; do as little as possible per key. See the [performance rules](docs/architecture.md#performance).
8. **Privacy.** No network, no clipboard. Never log or store what the user types, and keep nothing at all from passwords, PINs and the unlock screen.
9. **No changes to the system.** Nothing outside the folders of the user, and no change to the settings of GNOME.
10. **No runtime dependencies** beyond GNOME Shell.

### Style

- ES modules, in the style of the GNOME Shell sources: 4 spaces, single quotes, semicolons, lines up to about 120 characters.
- `npx eslint@10 .` must report nothing. The rules are in `eslint.config.js`.
- One feature per file in `features/`, with a header comment that explains the upstream behaviour and what changes.
- Comments, messages and documentation in English. Comments explain why, not what. Strings for the user go through gettext.
- The first line of every JavaScript source of the extension is `// SPDX-License-Identifier: GPL-3.0-or-later`.

### Before a pull request

1. Run the [checks without GNOME](docs/development.md#checks-without-gnome).
2. Run the [shell tests](docs/development.md#tests-in-gnome-shell) on GNOME 50 and 51: `tools/build.sh`, then `tools/container-test.sh fedora:44 fedora:45` or `tools/chroot-test.sh`.
3. Add a test for a new behaviour or a fixed bug: `tests/` for the logic, `tools/compat/osk-test.js` for what needs a shell.
4. Update `docs/`, the translations and `CHANGELOG.md` if they are affected.
5. Say in the description what you tested and what you could not, for example on a real touchscreen.

You may use AI tools, but say so, and submit only code that you have read, tested and can explain: [extensions.gnome.org](https://gjs.guide/extensions/review-guidelines/review-guidelines.html#extensions-must-not-be-ai-generated) rejects code its author cannot justify.

Contributions are released under the license of the project, GPL-3.0-or-later.
