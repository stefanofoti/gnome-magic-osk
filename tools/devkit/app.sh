#!/bin/bash
# Runs an app inside the test shell. Usage: tools/devkit/app.sh command...
RUN=${XDG_RUNTIME_DIR:-/run/user/$(id -u)}/osk-devkit
export DBUS_SESSION_BUS_ADDRESS=$(cat "$RUN/bus") WAYLAND_DISPLAY=osk-devkit-0 GDK_BACKEND=wayland DCONF_PROFILE="$RUN/dconf-profile"
unset DISPLAY
exec "$@"
