#!/bin/bash
# Builds the zip inside the test container (tools/compat/Containerfile), with no development tools on the host.
# Runs tools/build.sh on a copy of the sources (including changes not committed) and writes the zip to dist/.
#
# Usage: tools/container-build.sh [image]   (default fedora:45)
# Engine: podman or docker (tools/compat/engine.sh).
set -euo pipefail
cd "$(dirname "$0")/.."
REPO=$PWD
source tools/compat/engine.sh
image=${1:-fedora:45}
name=${image//[:\/]/-}
full=$image; [[ $image == */* ]] || full=registry.fedoraproject.org/$image

echo "== $image: image osk-compat:$name ($ENGINE)" >&2
$ENGINE build -q -t "osk-compat:$name" --build-arg "IMAGE=$full" -f tools/compat/Containerfile tools/compat >/dev/null
mkdir -p dist
# the zip comes out on standard output: the container writes no file in the host folder
$ENGINE run --rm "${USER_ARGS[@]}" -v "$REPO:/src:ro$VOL_OPT" "osk-compat:$name" bash -c '
    set -euo pipefail
    mkdir /tmp/src
    tar -C /src --exclude=./.git --exclude=./dist --exclude=./compat -cf - . | tar -C /tmp/src -xf -
    cd /tmp/src
    bash tools/build.sh >&2
    cat dist/gnome-magic-osk@stefanofoti.github.io.shell-extension.zip' > dist/gnome-magic-osk@stefanofoti.github.io.shell-extension.zip.part
mv dist/gnome-magic-osk@stefanofoti.github.io.shell-extension.zip.part dist/gnome-magic-osk@stefanofoti.github.io.shell-extension.zip
ls -l dist/gnome-magic-osk@stefanofoti.github.io.shell-extension.zip
