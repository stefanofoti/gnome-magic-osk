#!/bin/bash
# If a program of the test session crashed and left a core file in /tmp, writes its backtrace to /out/backtrace.txt.
# Runs inside the container, at the end of run-in-container.sh. Needs gdb, and kernel.core_pattern=/tmp/core.%p on the
# host (the CI sets it, see test.yml): distributions usually send the core files to a crash reporter instead.
# The rawhide image has the debug symbols of the shell (see Containerfile). The others are downloaded only here, after a
# crash; without them the names of the functions remain.
set -u
cores=$(find /tmp -maxdepth 1 -name 'core.*' -type f 2>/dev/null | sort | head -n 3)
[ -n "$cores" ] || exit 0
command -v gdb >/dev/null || { echo "core file found, but gdb is missing" > /out/backtrace.txt; exit 0; }
export DEBUGINFOD_URLS=${DEBUGINFOD_URLS:-https://debuginfod.fedoraproject.org/}
print() {          # core file, debuginfod on|off, seconds
    timeout "$3" gdb -q -batch -iex "set debuginfod enabled $2" -ex 'set pagination off' -ex "core-file $1" \
        -ex 'echo \n== crashed thread ==\n' -ex 'bt 40' -ex 'x/i $pc' -ex 'info registers' \
        -ex 'echo \n== all threads ==\n' -ex 'thread apply all bt 25' "$(command -v gnome-shell)" 2>&1 |
        grep -vE '^(\[New LWP|Downloading|warning: )'
    return "${PIPESTATUS[0]}"
}
# first with the installed symbols only, which is quick and always works; then with all, if they arrive in time
for core in $cores; do
    echo "=== $core"
    [ -r "$core" ] || { echo "not readable"; continue; }
    print "$core" off 60
done > /out/backtrace.txt
for core in $cores; do
    [ -r "$core" ] || continue
    with_symbols=$(print "$core" on 180) && printf '\n=== %s, with symbols\n%s\n' "$core" "$with_symbols"
    break                    # one is enough: the time of the run is limited
done >> /out/backtrace.txt
exit 0
