#!/bin/bash
# Automatic tests in containers: for each image installs GNOME Shell (cached after the first time), installs the zip
# of the extension and tests it in a headless shell on a 1536×864 virtual monitor (tools/compat/run-in-container.sh,
# tools/compat/osk-test.js), then measures performance (tools/compat/perf.js: counts are checked, times are
# indicative).
#
# Usage: tools/container-test.sh [image…]   (default: fedora:44 fedora:45 fedora:rawhide)
# First: tools/build.sh or tools/container-build.sh.
# Engine: podman or docker (tools/compat/engine.sh; OSK_ENGINE to choose it).
# Without access to the Fedora images: tools/chroot-test.sh (Ubuntu chroots, same tests).
# Results in compat/<image>/test/: report.md, results.tsv, timings.tsv, shell.log and, after a crash,
# backtrace.txt (needs kernel.core_pattern=/tmp/core.%p on the host: see tools/compat/backtrace.sh).
# Limits: no IBus, no apps, no real touch, no screenshots (without a GPU the shell uses a surfaceless renderer and
# screenshots are empty).
# Version validation is disabled in the container: the tests also run where metadata.json does not declare the
# version of GNOME Shell.
set -euo pipefail
cd "$(dirname "$0")/.."
REPO=$PWD
ZIP=$REPO/dist/gnome-magic-osk@stefanofoti.github.io.shell-extension.zip
[ -f "$ZIP" ] || { echo "$ZIP is missing: run tools/build.sh or tools/container-build.sh" >&2; exit 2; }
source tools/compat/engine.sh
source tools/compat/report.sh
IMAGES=("$@")
[ ${#IMAGES[@]} -eq 0 ] && IMAGES=(fedora:44 fedora:45 fedora:rawhide)
status=0

for image in "${IMAGES[@]}"; do
    name=${image//[:\/]/-}
    full=$image; [[ $image == */* ]] || full=registry.fedoraproject.org/$image
    out=$REPO/compat/$name/test
    rm -rf "$out"; mkdir -p "$out"
    [ "$ENGINE" = docker ] && chmod a+rwx "$out"    # Docker: the container writes as tester
    echo "== $image: image osk-compat:$name ($ENGINE)" >&2
    symbols=0; [[ $image == *rawhide* ]] && symbols=1     # the development version is the one that may crash
    $ENGINE build -q -t "osk-compat:$name" --build-arg "IMAGE=$full" --build-arg "DEBUG_SYMBOLS=$symbols" -f tools/compat/Containerfile tools/compat >/dev/null
    version=$($ENGINE run --rm "osk-compat:$name" rpm -q --qf '%{VERSION}-%{RELEASE}' gnome-shell)
    echo "== $image: gnome-shell $version, testing" >&2
    timeout 900 $ENGINE run --rm --ulimit core=-1 "${USER_ARGS[@]}" \
        -v "$ZIP:/zip:ro$VOL_OPT" -v "$REPO/tools/compat:/tests:ro$VOL_OPT" -v "$out:/out${VOL_OPT/,/:}" \
        "osk-compat:$name" bash /tests/run-in-container.sh > "$out/container.log" 2>&1 || true
    write_report "$out" "$image (gnome-shell $version)" || status=1
done
exit $status
