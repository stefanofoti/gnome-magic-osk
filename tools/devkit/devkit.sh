#!/bin/bash
# Starts a test GNOME Shell in a window (mutter-devkit) inside the graphical session, on a private D-Bus bus, in
# "unsafe mode" so that org.gnome.Shell.Eval can be used.
# Its settings (dconf) are separate from those of the real session: profile "user-db:oskdevkit"
# (~/.config/dconf/oskdevkit; the name cannot contain hyphens because it ends up in a D-Bus path). Enabling an
# extension here does not enable it in the real session.
# The address of the private bus is written to $RUN/bus, for tools/devkit/eval.sh.
# Usage: tools/devkit/devkit.sh   (from ssh or from a terminal)
# With OSK_DEVKIT_MONITOR=WxH (for example 1080x1920) the shell starts without a window (--headless) on a virtual
# monitor of that size, to test other resolutions and the portrait orientation.
# At startup and on exit tools/devkit/devkit-clean.sh stops the services activated on the private bus (portals, gvfs,
# evolution…), which would otherwise stay alive and spin.
HERE=$(cd "$(dirname "$0")" && pwd)
"$HERE/devkit-clean.sh"
RUN=${XDG_RUNTIME_DIR:-/run/user/$(id -u)}/osk-devkit
mkdir -p "$RUN"
printf 'user-db:oskdevkit\n' > "$RUN/dconf-profile"
export XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR:-/run/user/$(id -u)}
export WAYLAND_DISPLAY=${WAYLAND_DISPLAY:-wayland-0}
export DCONF_PROFILE="$RUN/dconf-profile"
unset DBUS_SESSION_BUS_ADDRESS
export OSK_DEVKIT_CLEAN="$HERE/devkit-clean.sh"
if [ -n "$OSK_DEVKIT_MONITOR" ]; then
  export OSK_DEVKIT_MODE="--headless --virtual-monitor $OSK_DEVKIT_MONITOR"
else
  export OSK_DEVKIT_MODE="--devkit"
fi
exec dbus-run-session -- bash -c '
  trap "\"\$OSK_DEVKIT_CLEAN\" --except \$\$" EXIT
  trap "exit 1" INT TERM HUP
  echo "$DBUS_SESSION_BUS_ADDRESS" > "'"$RUN"'/bus"
  gsettings set org.gnome.desktop.a11y.applications screen-keyboard-enabled true
  gsettings set org.gnome.desktop.input-sources sources "[('"'"'xkb'"'"', '"'"'it'"'"')]"
  gnome-shell $OSK_DEVKIT_MODE --wayland --unsafe-mode --wayland-display=osk-devkit-0 "$@"
' -- "$@"
