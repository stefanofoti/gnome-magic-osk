#!/bin/bash
# gsettings on the test shell (private bus and separate dconf). Usage: tools/devkit/gsettings.sh get|set|… args
RUN=${XDG_RUNTIME_DIR:-/run/user/$(id -u)}/osk-devkit
export DBUS_SESSION_BUS_ADDRESS=$(cat "$RUN/bus") DCONF_PROFILE="$RUN/dconf-profile"
exec gsettings "$@"
