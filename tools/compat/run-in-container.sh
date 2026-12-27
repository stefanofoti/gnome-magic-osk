#!/bin/bash
# Runs inside the container or chroot: installs the extension from the zip, starts headless GNOME Shell on private
# buses, runs the tests of osk-test.js and the measurements of perf.js and writes to /out: results.tsv (tests and
# checks of the measurements), timings.tsv (indicative times), shell.log, warnings.txt and, after a crash, backtrace.txt
# (backtrace.sh).
# Mounts: /zip (the zip of the extension), /tests (tools/compat), /out (results).
set -u
export XDG_RUNTIME_DIR=/tmp/xdg; mkdir -p -m 700 "$XDG_RUNTIME_DIR"
# the shell connects to the system bus: an empty one is enough
dbus-daemon --session --address=unix:path=/tmp/sysbus --fork --nopidfile >/dev/null
export DBUS_SYSTEM_BUS_ADDRESS=unix:path=/tmp/sysbus

gnome-extensions install --force /zip

exec dbus-run-session -- bash -c '
set -u
OUT=/out
gsettings set org.gnome.desktop.a11y.applications screen-keyboard-enabled true
gsettings set org.gnome.desktop.input-sources sources "[(\"xkb\", \"it\")]"
gsettings set org.gnome.shell disable-extension-version-validation true
gsettings set org.gnome.shell enabled-extensions "[\"gnome-magic-osk@stefanofoti.github.io\"]"

gnome-shell --headless --virtual-monitor 1536x864 --wayland --unsafe-mode --wayland-display=osk-test-0 > $OUT/shell.log 2>&1 &
for i in $(seq 60); do
    gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell --method org.gnome.Shell.Eval "1" >/dev/null 2>&1 && break
    sleep 1
done
sleep 5

ev() { gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell --method org.gnome.Shell.Eval "$1" 2>&1; }
# Eval returns the result as JSON: (true, '"PASS\\tdetails"') → PASS<tab>details
val() { ev "$1" | sed -E "s/^\(true, '\''\"(.*)\"'\''\)$/\1/; s/\\\\+t/\t/g"; }
logcount() { grep -cE "gnome-magic-osk|JS ERROR|already disposed" $OUT/shell.log; }
: > $OUT/results.tsv
record() { printf "%s\t%s\n" "$1" "$2" | tee -a $OUT/results.tsv; }
check() { record "$1" "$(val "oskTry(() => oskTest.$2())")"; }
async() {      # test that waits: start it, then read globalThis.oskResult
    ev "oskTest.$2()" >/dev/null
    local r=""
    for i in $(seq 60); do sleep 0.5; r=$(val "oskResult ? oskFmt(oskResult) : \"\""); [ -n "$r" ] && break; done
    record "$1" "${r:-FAIL	no result within 30 s}"
}

ev "$(cat /tests/osk-test.js)" >/dev/null
sleep 1
check "Extension enabled with all its features" state
ev "oskTest.open()" >/dev/null; sleep 2
check "Default settings" defaults
row() { ev "Main.extensionManager.lookup(\"gnome-magic-osk@stefanofoti.github.io\").stateObj.getSettings().set_boolean(\"number-row\", $1)" >/dev/null; sleep 1; }
row true      # the next tests need the digits and Delete in the base level
check "Single layout loaded" layout
check "Full-width geometry" geometry
check "Hints and labels" hints
async "Shift and back to default" shift
async "Symbols: grid, F1-F12 and Shift" symbols
async "Back to the letters after a symbol" lettersReturn
async "Caps Lock" capsLock
async "Ctrl locked with a double tap" lock
async "Repetition of ← held" repeat
async "Cursor moved with the space bar" spaceCursor
async "Variants: long press on e, drag to é" variants
async "Tap on Super: overview" superTap
async "Long press on Super: latched" superLong
async "Lock removed when the field changes" lockFieldChange
async "Password not kept" privateText
async "⌫ does not bring the capital back" backspaceCaps
async "No Shift added to characters" shiftCommit
async "Automatic capital: no Shift with Enter" autoShift
async "⌫ held stops when released" deleteHold
async "⌫ deletes the selection" deleteSelection
async "Suggestion bar of constant height" suggestions
async "Suggestion bar follows the text size" suggestionsStyle
async "Completion only with the suggestion bar" completion
before=$(logcount)
async "Keyboard destroyed while Ctrl+⌫ is held" destroyHeld
after=$(logcount)
[ "$before" = "$after" ] && r=PASS || r=FAIL
record "No errors after the destruction" "$r	new lines in the log $((after - before))"
before=$(logcount)
async "Keys rebuilt while the variants are open" variantsRebuild
after=$(logcount)
[ "$before" = "$after" ] && r=PASS || r=FAIL
record "No errors after the rebuild" "$r	new lines in the log $((after - before))"
async "US layout and back to the Italian one" usLayout
async "Automatic layout from the first input source" autoLayout
async "Number row hidden and shown again" numberRow
async "Numeric fields open the symbols" numericField
row false
async "Without the number row: symbols" symbols
async "Without the number row: space bar" spaceCursor
async "Without the number row: numeric fields" numericField
row true
async "Nothing follows the input on the unlock screen" lockScreen
async "User layout: valid, invalid, keyboard recreated" userLayout
async "Enabled without a keyboard" lateKeyboard
ev "oskTest.open()" >/dev/null; sleep 1
before=$(logcount)
ev "Main.keyboard._keyboard._toggleModifier(\"0xffe3\"); Main.keyboard._keyboard._toggleModifier(\"0xffe3\")" >/dev/null    # Ctrl locked
for i in $(seq 10); do
    ev "Main.extensionManager.disableExtension(\"gnome-magic-osk@stefanofoti.github.io\")" >/dev/null; sleep 0.5
    ev "Main.extensionManager.enableExtension(\"gnome-magic-osk@stefanofoti.github.io\")" >/dev/null; sleep 0.5
done
ev "Main.extensionManager.disableExtension(\"gnome-magic-osk@stefanofoti.github.io\")" >/dev/null; sleep 1
w=$(val "String(oskTest.wrapped().info)")
ev "Main.extensionManager.enableExtension(\"gnome-magic-osk@stefanofoti.github.io\")" >/dev/null; sleep 1
after=$(logcount)
[ "$w" = "0" ] && [ "$before" = "$after" ] && r=PASS || r=FAIL
record "10 enable/disable cycles" "$r	methods still wrapped after disabling $w, new lines in the log $((after - before))"

# performance: each oskPerf.row(i) is "check, name, result, details" or "time, name, value"
ev "$(cat /tests/perf.js)" >/dev/null
ev "oskPerf.start()" >/dev/null
finished=""
for i in $(seq 120); do sleep 0.5; finished=$(val "oskPerf.done ? \"1\" : \"\""); [ "$finished" = 1 ] && break; done
[ "$finished" = 1 ] || record "Performance measurements" "FAIL	no result within 60 s"
: > $OUT/timings.tsv
i=0
while row=$(val "oskPerf.row($i)"); [ -n "$row" ]; do
    kind=$(printf "%s" "$row" | cut -f1)
    if [ "$kind" = check ]; then
        record "$(printf "%s" "$row" | cut -f2)" "$(printf "%s" "$row" | cut -f3-)"
    elif [ "$kind" = time ]; then
        printf "%s\n" "$row" | cut -f2- >> $OUT/timings.tsv
    else
        record "Performance measurements" "FAIL	unexpected reply: $row"
        break
    fi
    i=$((i + 1))
done
grep -E "gnome-magic-osk|JS ERROR" $OUT/shell.log | head -20 > $OUT/warnings.txt
bash /tests/backtrace.sh
record "Run completed" "PASS	all the tests ran"      # report.sh requires it as the last line
'
