# tools/devkit/ — scriptable test shell

Needs a machine with GNOME and `mutter-devkit`. Without one, run the tests with `tools/container-test.sh` or `tools/chroot-test.sh`.

## Test shell

| Script | Use |
|---|---|
| `devkit.sh` | Starts `gnome-shell --devkit --wayland --unsafe-mode` in a window of the graphical session, on a private D-Bus bus (`dbus-run-session`, package `dbus-daemon`), with dconf settings separate from the real session (profile `user-db:oskdevkit`). The bus address goes to `$XDG_RUNTIME_DIR/osk-devkit/bus`. It can be started over ssh too. |
| `eval.sh 'js'` / `eval.sh -f file.js` | Runs JS in the test shell with `org.gnome.Shell.Eval` (available only in unsafe mode). Sets `globalThis._oskRepo` to the folder of the clone. `--main` targets the real session (it must have been put in unsafe mode from Looking Glass). |
| `shot.sh file.png` | Screenshot of the test shell (`org.gnome.Shell.Screenshot`). |
| `gsettings.sh …` | `gsettings` on the isolated settings of the test shell (for the keys of the extension: `--schemadir ~/.local/share/gnome-shell/extensions/gnome-magic-osk@stefanofoti.github.io/schemas`). |
| `devkit-clean.sh` | Stops the services left by earlier test shells (portals, gvfs, evolution… activated on the private bus, which spin without it). `devkit.sh` calls it at startup and on exit; the real session is not touched. |
| `app.sh cmd…` | Runs an app inside the test shell (`WAYLAND_DISPLAY=osk-devkit-0`). |
| `keylog.js` | GTK4 test app: logs every key event (keyval and modifiers), the text and the cursor to stdout. `tools/devkit/app.sh gjs -m tools/devkit/keylog.js > log`; `OSK_PURPOSE=url` (email, number, terminal…) sets the purpose of the field. |

`--unsafe-mode` is not listed in `gnome-shell --help` but it is accepted. **Limit**: the IBus engine does not start in the test shell, so the characters typed with the on-screen keyboard go through key events translated with the system keymap. To test the inserted text (accents, symbols) use a real session.

With `OSK_DEVKIT_MONITOR=WxH tools/devkit/devkit.sh` the shell starts without a window (`--headless --virtual-monitor WxH`, scale 1), for other resolutions and the portrait orientation (for example `864x1536`); rotation can be simulated with `ApplyMonitorsConfig` (transform 1 = 90°) on the private bus. Without the variable the monitor is as large as the devkit window: fine for testing logic, not for measuring heights.

## Scripts

| File | Use |
|---|---|
| `measure.js` | Allocation of every key of the current page (column, width in grid columns and in pixels) |
| `touch.js` | `oskTouch([[ms, 'down'\|'move'\|'up', x, y], …])`: real taps from a virtual touchscreen (gestures, long press); `oskCenter(name)` gives the centre of a key (after `tap.js`) |
| `tap.js` | `oskTap('Ctrl','←')`: taps the keys by label, emitting `clicked` on the button (same path as a tap); `oskState()` |
| `seq.js` | `oskSeq([name, ['long', name], ['wait', ms], ['js', fn]…], ms = 150)`: taps in sequence (after `tap.js`), with the level and modifiers logged after each step in `oskSeqLog` |

Example:

```bash
tools/devkit/devkit.sh &            # wait ~10 s
tools/devkit/eval.sh -f tools/devkit/tap.js
tools/devkit/eval.sh -f tools/devkit/measure.js
tools/devkit/shot.sh /tmp/osk.png
```
