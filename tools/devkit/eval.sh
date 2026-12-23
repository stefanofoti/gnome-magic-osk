#!/bin/bash
# Runs JS in the test shell (tools/devkit/devkit.sh) through org.gnome.Shell.Eval.
# Usage: tools/devkit/eval.sh 'code'   or   tools/devkit/eval.sh -f file.js
# With --main it runs in the shell of the real session (only if put in unsafe mode from Looking Glass).
RUN=${XDG_RUNTIME_DIR:-/run/user/$(id -u)}/osk-devkit
if [ "$1" = --main ]; then shift; export DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/$(id -u)/bus
else export DBUS_SESSION_BUS_ADDRESS=$(cat "$RUN/bus"); fi
if [ "$1" = -f ]; then CODE=$(cat "$2"); else CODE=$1; fi
# path of the repository, whatever the folder of the clone (scripts read it from globalThis._oskRepo)
REPO=$(cd "$(dirname "$0")/../.." && pwd)
CODE="globalThis._oskRepo = '$REPO'; $CODE"
gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell \
  --method org.gnome.Shell.Eval "$CODE"
