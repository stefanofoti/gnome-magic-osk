#!/bin/bash
# Inside dbus-run-session: installs the zip, starts the shell and runs one phase of driver.py.
# Variables from session.sh: ZIP, SHELL_LOG, OSK_MODE, HOME (empty, new at every run).
set -u
# the shell connects to the system bus: an empty one is enough
export DBUS_SYSTEM_BUS_ADDRESS=$(dbus-daemon --session --fork --print-address --nopidfile)

gsettings set org.gnome.desktop.a11y.applications screen-keyboard-enabled "$([ "$OSK_MODE" = a11y ] && echo true || echo false)"
gsettings set org.gnome.desktop.input-sources sources "[('xkb', 'it')]"
gsettings set org.gnome.desktop.interface toolkit-accessibility true
gsettings set org.gnome.desktop.interface enable-hot-corners false    # the virtual pointer starts from the corner
gsettings set org.gnome.shell disable-extension-version-validation false
gsettings set org.gnome.shell welcome-dialog-last-shown-version 999
# excluded app: without a .desktop file of Chrome (development builds do not install it) the app has no id in the shell
if ! ls /usr/share/applications/{google-chrome,chromium-browser}.desktop >/dev/null 2>&1; then
    mkdir -p "$HOME/.local/share/applications"
    printf '[Desktop Entry]\nType=Application\nName=Chromium\nExec=true\nStartupWMClass=chromium-browser\n' \
        > "$HOME/.local/share/applications/chromium-browser.desktop"
fi
gnome-extensions install --force "$ZIP" || exit 1
gsettings set org.gnome.shell enabled-extensions "['gnome-magic-osk@stefanofoti.github.io']"
gnome-shell --headless --virtual-monitor 1920x1080 --wayland --unsafe-mode --wayland-display=osk-0 > "$SHELL_LOG" 2>&1 &
shell=$!
ready() { gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell --method org.gnome.Shell.Eval 1 >/dev/null 2>&1; }
for i in $(seq 90); do ready && break; sleep 1; done
export WAYLAND_DISPLAY=osk-0 GDK_BACKEND=wayland
sleep 6

python3 /tests/driver.py "$@"
status=$?
kill $shell; wait $shell 2>/dev/null
exit $status
