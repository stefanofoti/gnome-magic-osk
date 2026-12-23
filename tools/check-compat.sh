#!/bin/bash
# Static compatibility check: for each container image (for example fedora:44, fedora:rawhide) downloads the
# gnome-shell package without installing it, extracts keyboard.js and compares it with the private symbols of
# hooks.js and with the keyboard.js of the reference image (OSK_REF_IMAGE, default fedora:45), using
# tools/compat/static_check.py.
#
# Usage: tools/check-compat.sh [image…]   (default: fedora:44 fedora:45 fedora:rawhide)
# Engine: podman or docker (tools/compat/engine.sh); the host needs rpm2cpio, cpio and gresource.
# Results in compat/<image>/static/: keyboard.js, diffs of the wrapped methods that changed, report.md.
# Exits with 1 if a symbol is missing in a version.
set -euo pipefail
shopt -s inherit_errexit      # a failed download stops the script instead of reporting every symbol as missing
cd "$(dirname "$0")/.."
REPO=$PWD
REF_IMAGE=${OSK_REF_IMAGE:-fedora:45}
IMAGES=("$@")
[ ${#IMAGES[@]} -eq 0 ] && IMAGES=(fedora:44 fedora:45 fedora:rawhide)
source tools/compat/engine.sh
status=0

# fetch <image> <folder>: writes keyboard.js into the folder and prints the package version
fetch() {
    local image=$1 out=$2 full rpm lib
    rm -rf "$out"; mkdir -p "$out/rpm"
    full=$image; [[ $image == */* ]] || full=registry.fedoraproject.org/$image
    echo "== $image: downloading gnome-shell" >&2
    $ENGINE run --rm -v "$out/rpm:/out${VOL_OPT/,/:}" "$full" \
        dnf -q download --destdir=/out gnome-shell >/dev/null
    rpm=$(ls "$out"/rpm/gnome-shell-*.rpm | head -1)
    (cd "$out/rpm" && rpm2cpio "$rpm" | cpio -idm --quiet './usr/lib64/gnome-shell/libshell-*.so')
    lib=$(ls "$out"/rpm/usr/lib64/gnome-shell/libshell-*.so | head -1)
    gresource extract "$lib" /org/gnome/shell/ui/keyboard.js > "$out/keyboard.js"
    basename "$rpm" .rpm
    rm -rf "$out/rpm"
}

ref_out=$REPO/compat/reference
ref_version=$(fetch "$REF_IMAGE" "$ref_out")

for image in "${IMAGES[@]}"; do
    out=$REPO/compat/${image//[:\/]/-}/static
    version=$(fetch "$image" "$out")
    printf '# Static compatibility: %s (%s; reference %s)\n\n' "$image" "$version" "$ref_version" > "$out/report.md"
    python3 -I tools/compat/static_check.py hooks.js "$ref_out/keyboard.js" "$out/keyboard.js" "$out/diff" >> "$out/report.md" || status=1
    cat "$out/report.md"
    echo
done
exit $status
