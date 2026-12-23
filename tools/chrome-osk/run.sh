#!/bin/bash
# Test of chrome-osk-fix with a single command: tools/chrome-osk/run.sh
# Builds the zip and the Fedora image (Containerfile) and runs the cases with Google Chrome ("touch" and "a11y"
# modes) and then with Chromium ("touch" only).
# Results in compat/chrome-osk/{google-chrome,chromium}/: report-*.md, screenshots/, logs, protocol trace.
# Needs only podman or docker (tools/compat/engine.sh).
# Variables: OSK_IMAGE, FEDORA_MIRROR,
# OSK_BUILD_ARGS (extra options for the image build, for example --network host behind a proxy).
set -euo pipefail
cd "$(dirname "$0")/../.."
REPO=$PWD
IMAGE=${OSK_IMAGE:-registry.fedoraproject.org/fedora:45}
OUT=$REPO/compat/chrome-osk
source tools/compat/engine.sh
ZIP=$REPO/dist/gnome-magic-osk@stefanofoti.github.io.shell-extension.zip

echo "== building the zip"
tools/container-build.sh

echo "== image osk-chrome ($ENGINE, $IMAGE)"
$ENGINE build ${OSK_BUILD_ARGS:-} --build-arg "IMAGE=$IMAGE" --build-arg "FEDORA_MIRROR=${FEDORA_MIRROR:-}" \
    -t osk-chrome -f tools/chrome-osk/Containerfile tools/chrome-osk

status=0
suite() {       # suite <name> <modes> <browser executable>
    local out=$OUT/$1
    rm -rf "${out:?}"; mkdir -p "$out"; chmod a+rwx "$out"
    echo "== testing with $1"
    timeout 1800 $ENGINE run --rm --shm-size=1g "${USER_ARGS[@]}" \
        -v "$ZIP:/zip:ro$VOL_OPT" -v "$REPO/tools/chrome-osk:/tests:ro$VOL_OPT" -v "$out:/out${VOL_OPT/,/:}" \
        -e OSK_MODES="$2" -e OSK_CHROME="$3" osk-chrome bash /tests/session.sh > "$out/container.log" 2>&1 || status=1
    cat "$out"/report-*.md || { echo "no report: see $out/container.log"; status=1; }
}
suite google-chrome "touch a11y" /usr/bin/google-chrome-stable
suite chromium touch /usr/bin/chromium-browser
exit $status
