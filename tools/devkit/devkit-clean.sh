#!/bin/bash
# Stops the services left by earlier test shells (tools/devkit/devkit.sh): portals, gvfs, evolution… activated on the
# private bus stay alive after the shell is closed and, without a bus, spin.
# They are recognized from their environment: WAYLAND_DISPLAY=osk-devkit-0, or a dbus-daemon with the dconf profile
# of the test shell. The real session (dbus-broker, wayland-0) is not touched.
# Usage: tools/devkit/devkit-clean.sh [--except PID]   (devkit.sh calls it at startup and on exit)
except=${2:-0}
pids=()
for p in $(pgrep -u "$(id -u)"); do
    [ "$p" = "$$" ] || [ "$p" = "$except" ] && continue
    env=$(tr '\0' '\n' < /proc/$p/environ 2>/dev/null) || continue
    if grep -qx 'WAYLAND_DISPLAY=osk-devkit-0' <<<"$env"; then
        pids+=("$p")
    elif [ "$(cat /proc/$p/comm 2>/dev/null)" = dbus-daemon ] && grep -q '^DCONF_PROFILE=.*/osk-devkit/' <<<"$env"; then
        pids+=("$p")
    fi
done
[ ${#pids[@]} -gt 0 ] && kill "${pids[@]}" 2>/dev/null
echo "devkit-clean: ${#pids[@]} processes stopped"
