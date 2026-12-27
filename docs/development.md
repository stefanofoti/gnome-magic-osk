# Development

Read [`architecture.md`](architecture.md) for how the code works and [`CONTRIBUTING.md`](../CONTRIBUTING.md) for the rules.

The name shown to users is "Gnome Magic OSK". The repository is `gnome-magic-osk`. The UUID is `gnome-magic-osk@stefanofoti.github.io`; the schema id, the file names, the CSS classes and the journal prefix use the same name.

## Build

| Command | Needs | Notes |
|---|---|---|
| `tools/build.sh` | Python 3, `msgfmt` (gettext) and `glib-compile-schemas` (Fedora: `glib2`; Debian and Ubuntu: `libglib2.0-bin`) | Uses `gnome-extensions pack` if available, otherwise `tools/pack.py`; the content is the same |
| `tools/container-build.sh` | Podman or Docker | Nothing else on the host |

Both validate the layouts and write the zip to `dist/`. Install it with:

```bash
gnome-extensions install --force dist/gnome-magic-osk@stefanofoti.github.io.shell-extension.zip
```

Do not just unpack the zip: `gnome-extensions install` also compiles the settings schema. On Wayland the shell loads new code only at login: log out and in again, then run `gnome-extensions enable gnome-magic-osk@stefanofoti.github.io`.

## Checks without GNOME

They run on any system with Node 22 and Python 3:

```bash
node --import ./tests/register.mjs --test tests/*.test.mjs       # logic, with stubs for the GNOME imports
python3 -I tools/validate-layout.py --row-width 26 layouts/*.json
npx eslint@10 .                                                  # needs access to the npm registry the first time
```

## Tests in GNOME Shell

The zip is installed in a headless GNOME Shell on a 1536×864 virtual monitor and tested with a virtual touchscreen. No GNOME session is needed on the host.

| Command | GNOME Shell | Needs |
|---|---|---|
| `tools/container-test.sh [fedora:44 …]` | 50 (Fedora 44), 51 (Fedora 45), next (Rawhide) | Podman or Docker, access to the Fedora images and repositories |
| `sudo tools/chroot-test.sh [resolute] [stonking]` | 50.1 (Ubuntu 26.04), 51.0 (Ubuntu 26.10) | root, `debootstrap`, access to the Ubuntu archive; 2 GB per release and a few minutes the first time |

Run `tools/build.sh` first. Results go to `compat/<image>/test/`:

- `report.md`: the tests, with the times and the warnings of the shell;
- `results.tsv`: the tests, `PASS` or `FAIL`; without a final `Run completed` line the run counts as failed;
- `timings.tsv`: times, only indicative;
- `shell.log`: full log;
- `backtrace.txt`: only after a crash in a container, if the core files stay in it (`sudo sysctl -w kernel.core_pattern=/tmp/core.%p` on the host, until the next restart; the CI does it).

The tests are in `tools/compat/osk-test.js`. `tools/compat/perf.js` checks the [performance rules](architecture.md#performance).

What they do **not** cover: IBus (so the text that really reaches the apps), apps, real touch, screenshots. Try those in a real session, on a device with a touchscreen.

### Chrome and Chromium

`tools/chrome-osk/run.sh` tests `chrome-osk-fix` with real browsers in a Fedora container. It needs access to `registry.fedoraproject.org`, the Fedora mirrors and `dl.google.com`. Results go to `compat/chrome-osk/`.

Set `FEDORA_MIRROR=https://dl.fedoraproject.org/pub/fedora/linux` to use one fixed mirror.

## Test shell in a window

On a machine with GNOME and `mutter-devkit`, `tools/devkit/devkit.sh` starts a separate GNOME Shell in a window. Its settings are separate, and closing and reopening it is enough to load new code, with no logout. Scripts can tap keys, take screenshots and run code in it: see [`tools/devkit/README.md`](../tools/devkit/README.md).

The IBus engine does not start there either: test accents and symbols in a real session.

## Debugging

```bash
journalctl --user -b | grep -E 'gnome-magic-osk|keyboard.js'       # messages of the extension and errors of the keyboard
gnome-extensions info gnome-magic-osk@stefanofoti.github.io
```

In Looking Glass (Alt+F2, `lg`), the active features are:

```js
Main.extensionManager.lookup('gnome-magic-osk@stefanofoti.github.io').stateObj._active.map(([name]) => name)
```

From a remote shell, `gsettings` and `gdbus` need the bus of the session:

```bash
export DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/$(id -u)/bus
```

### If the keyboard or the shell no longer works

From a text console (Ctrl+Alt+F3 on a physical keyboard) or over ssh, move the extension away, then restart:

```bash
mv ~/.local/share/gnome-shell/extensions/gnome-magic-osk@stefanofoti.github.io ~/gnome-magic-osk.off
```

## Translations

The strings are in English in the code; translations are in `po/<language>.po`. To update one after changing the strings:

```bash
tools/update-po.sh
```

It writes the template `po/gnome-magic-osk.pot`, updates every translation and prints what is missing. To add a language, run `msginit -i po/gnome-magic-osk.pot -o po/<language>.po -l <language>`.

Messages for the journal are not translated.

## Supporting a new GNOME version

The extension depends on private code that may change at every GNOME release.

1. `tools/check-compat.sh fedora:rawhide` (or the image with the new version) downloads its `keyboard.js` and compares it with the reference, `fedora:45`. It lists the private symbols that are missing and the wrapped methods whose body has changed. Reports and diffs go to `compat/<image>/static/`. It needs Podman or Docker on the host, plus `rpm2cpio`, `cpio` and `gresource`.
2. Read the diffs of the changed methods and compare them with the features that wrap them. All the symbols may be there and still behave differently.
3. Run `tools/container-test.sh` on the same image. The tests ignore the versions declared in `metadata.json`.
4. Try it on a real device, then add the version to `shell-version` in `metadata.json`.

## Release

1. Set `version-name` in `metadata.json` and write the section of that version in `CHANGELOG.md`, with the date in place of "Unreleased" (only a pre-release may keep it).
2. Check them with `python3 -I tools/release-notes.py v0.1.0`, which prints the release notes.
3. Push the tag `v0.1.0`. The `release` workflow runs the tests on the supported versions (not on rawhide, which only runs at every push) and publishes the zip with its checksum. A suffix such as `v0.1.0-rc.1` makes a pre-release.

### extensions.gnome.org

Read the [review guidelines](https://gjs.guide/extensions/review-guidelines/review-guidelines.html) and check the zip of the release with [Shexli](https://pypi.org/project/shexli/), the static analyzer they ask to run before an upload:

```bash
python3 -m venv /tmp/shexli && /tmp/shexli/bin/pip install shexli
/tmp/shexli/bin/shexli dist/gnome-magic-osk@stefanofoti.github.io.shell-extension.zip
```

Shexli 0.2.1 is expected to report only:

- `EGO-M-004` (`shell-version`): it does not know GNOME 51 yet and takes it for a future version;
- `EGO-X-003` (`run_dispose()` in `destroy-fix.js`): the call of upstream, only delayed; the reason is in the code;
- `EGO-X-004` (synchronous read in `layout-source.js`): upstream builds the keys synchronously; the reason is in the code.

Then upload the zip of the GitHub release, not a local build, at <https://extensions.gnome.org/upload/>.
