#!/bin/bash
# Automatic tests in Ubuntu chroots: alternative to tools/container-test.sh when the Fedora images and repositories
# are not reachable but the Ubuntu archive is. For each release creates a chroot with debootstrap (only once, then
# cached), installs GNOME Shell and tests the zip with the same tests as container-test.sh
# (tools/compat/run-in-container.sh: osk-test.js and perf.js), in a headless shell at 1536×864.
#
# Releases: resolute = Ubuntu 26.04, GNOME Shell 50.x; stonking = Ubuntu 26.10, GNOME Shell 51.x.
# Usage: tools/chroot-test.sh [resolute] [stonking]   (default: both)
# First: tools/build.sh.
# Needs root, debootstrap and unshare (util-linux), and access to archive.ubuntu.com (OSK_UBUNTU_MIRROR for another).
# Folder of the chroots: /srv/osk-<release> (OSK_CHROOT_ROOT to change it); ~2 GB each.
# Mounts and processes live in a namespace created by unshare: nothing is left to unmount or stop at the end.
# Results in compat/ubuntu-<release>/test/: report.md, results.tsv, timings.tsv, shell.log.
# Limits: the same as container-test.sh.
set -euo pipefail
cd "$(dirname "$0")/.."
REPO=$PWD
ZIP=$REPO/dist/gnome-magic-osk@stefanofoti.github.io.shell-extension.zip
[ "$(id -u)" = 0 ] || { echo "root is required (chroot and mounts)" >&2; exit 2; }
for c in debootstrap unshare; do command -v "$c" >/dev/null || { echo "$c is missing" >&2; exit 2; }; done
[ -f "$ZIP" ] || { echo "$ZIP is missing: run tools/build.sh" >&2; exit 2; }
ROOT=${OSK_CHROOT_ROOT:-/srv}
MIRROR=${OSK_UBUNTU_MIRROR:-http://archive.ubuntu.com/ubuntu}
SUITES=("$@")
[ ${#SUITES[@]} -eq 0 ] && SUITES=(resolute stonking)
PACKAGES="gnome-shell gnome-shell-common mutter-common dbus-daemon dbus-bin dbus-x11 libglib2.0-bin gsettings-desktop-schemas
    dconf-gsettings-backend dconf-service libgl1-mesa-dri libegl-mesa0 libglx-mesa0 xwayland procps unzip python3
    fonts-cantarell adwaita-icon-theme gnome-themes-extra ca-certificates"
PACKAGES=$(echo $PACKAGES)      # on a single line: it ends up inside a bash -c

# ns_run <root> "<source:destination …>" <command in the chroot…>
ns_run() {
    local root=$1 binds=$2
    shift 2
    BINDS=$binds ROOT_DIR=$root unshare --mount --pid --fork --kill-child --mount-proc="$root/proc" bash -c '
        set -e
        mount --rbind /dev "$ROOT_DIR/dev"
        mount -t sysfs sys "$ROOT_DIR/sys" 2>/dev/null || true
        mount -t tmpfs tmp "$ROOT_DIR/tmp"; chmod 1777 "$ROOT_DIR/tmp"    # X lock files of earlier runs would pile up
        for b in $BINDS; do
            src=${b%%:*}; dst=$ROOT_DIR${b##*:}
            if [ -d "$src" ]; then mkdir -p "$dst"; else mkdir -p "$(dirname "$dst")"; touch "$dst"; fi
            mount --bind "$src" "$dst"
        done
        exec chroot "$ROOT_DIR" "$@"' _ "$@"
}

setup() {
    local suite=$1 root=$2
    [ -x "$root/usr/bin/gnome-shell" ] && return 0
    echo "== $suite: creating the chroot in $root (a few minutes)" >&2
    [ -e "/usr/share/debootstrap/scripts/$suite" ] || ln -s gutsy "/usr/share/debootstrap/scripts/$suite"
    [ -x "$root/usr/bin/apt-get" ] || debootstrap --variant=minbase --include=ca-certificates "$suite" "$root" "$MIRROR" >&2
    printf 'deb %s %s main universe\ndeb %s %s-updates main universe\n' "$MIRROR" "$suite" "$MIRROR" "$suite" > "$root/etc/apt/sources.list"
    cp /etc/resolv.conf "$root/etc/resolv.conf"
    ns_run "$root" "" bash -c "export DEBIAN_FRONTEND=noninteractive
        apt-get update -qq && apt-get install -y -qq --no-install-recommends $PACKAGES
        id tester >/dev/null 2>&1 || useradd -m tester" >&2
}

source tools/compat/report.sh
status=0
for suite in "${SUITES[@]}"; do
    root=$ROOT/osk-$suite
    setup "$suite" "$root"
    version=$(chroot "$root" dpkg-query -W -f='${Version}' gnome-shell)
    out=$REPO/compat/ubuntu-$suite/test
    rm -rf "${out:?}"; mkdir -p "$out"; chmod a+rwx "$out"
    echo "== $suite: gnome-shell $version, testing" >&2
    # start clean (settings, extension, personal layouts)
    rm -rf "${root:?}"/home/tester/{.local,.config,.cache}
    ns_run "$root" "$REPO/tools/compat:/tests $out:/out $ZIP:/zip" \
        timeout 900 runuser -u tester -- env -u XDG_CONFIG_HOME -u XDG_DATA_HOME -u XDG_CACHE_HOME -u XDG_CONFIG_DIRS -u XDG_DATA_DIRS \
            HOME=/home/tester bash /tests/run-in-container.sh > "$out/container.log" 2>&1 || true
    write_report "$out" "Ubuntu $suite (gnome-shell $version)" || status=1
done
exit $status
