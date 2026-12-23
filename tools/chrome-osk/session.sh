#!/bin/bash
# Inside the container, as a normal user: for each mode starts headless GNOME Shell on private D-Bus buses and runs
# the tests (driver.py): with the option off, then all the cases.
# Mounts: /tests (this folder), /zip (the zip of the extension), /out (results).
# Variables: OSK_MODES (default "touch a11y"), OSK_CHROME, OSK_FIREFOX, OSK_CHROME_ARGS.
set -u
export LANG=C.UTF-8
export OSK_CHROME=${OSK_CHROME:-$(command -v google-chrome-stable || command -v chromium-browser || command -v chromium)}
export OSK_FIREFOX=${OSK_FIREFOX:-$(command -v firefox || true)}
export OSK_OUT=/out

{
    . /etc/os-release; echo "System: $PRETTY_NAME"
    gnome-shell --version
    mutter --version 2>/dev/null || { rpm -q mutter 2>/dev/null || dpkg-query -W -f='libmutter ${Version}\n' 'libmutter-*' 2>/dev/null | head -1; }
    ibus version 2>/dev/null | head -1
    [ -n "$OSK_CHROME" ] && "$OSK_CHROME" --version 2>/dev/null
    [ -n "$OSK_FIREFOX" ] && "$OSK_FIREFOX" --version 2>/dev/null
    gjs --version
    python3 -c 'import gi; gi.require_version("Gtk", "4.0"); from gi.repository import Gtk; print("GTK", Gtk.get_major_version(), Gtk.get_minor_version(), Gtk.get_micro_version(), sep=" ")' 2>/dev/null
} > /out/versions.txt

# session <shell log> <command…>
session() {
    local log=$1
    shift
    # new HOME and XDG_RUNTIME_DIR, set before the bus: dconf-service inherits them too, otherwise the changes
    # to the settings do not reach the shell
    local home
    home=$(mktemp -d /tmp/home.XXXXXX)
    mkdir -m 700 "$home/run"
    env -u DISPLAY HOME="$home" XDG_RUNTIME_DIR="$home/run" SHELL_LOG="$log" ZIP=/zip \
        dbus-run-session -- bash /tests/in-session.sh "$@"
}

status=0
for mode in ${OSK_MODES:-touch a11y}; do
    export OSK_MODE=$mode
    echo "== mode $mode: option off"
    session "/out/shell-off-$mode.log" matrix
    echo "== mode $mode: cases with the option on"
    session "/out/shell-on-$mode.log" full
    python3 /tests/driver.py report || status=1
done
exit $status
