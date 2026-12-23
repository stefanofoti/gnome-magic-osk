#!/bin/bash
# Screenshot of the test shell. Usage: tools/devkit/shot.sh /path/to/file.png
RUN=${XDG_RUNTIME_DIR:-/run/user/$(id -u)}/osk-devkit
export DBUS_SESSION_BUS_ADDRESS=$(cat "$RUN/bus")
gdbus call --session --dest org.gnome.Shell.Screenshot --object-path /org/gnome/Shell/Screenshot \
  --method org.gnome.Shell.Screenshot.Screenshot false false "$1"
