# Report of a test run, shared by container-test.sh and chroot-test.sh (to be sourced).

# write_report <results folder> <title>: writes and prints report.md; returns 1 if a test failed or the run did not
# reach its end (run-in-container.sh writes "Run completed" as the last result)
write_report() {
    local out=$1 title=$2
    if [ -s "$out/results.tsv" ] && [ "$(tail -n 1 "$out/results.tsv" | cut -f1)" != "Run completed" ]; then
        printf 'Run completed\tFAIL\tstopped before the end (time limit or crash): see container.log and shell.log\n' >> "$out/results.tsv"
    fi
    {
        echo "# Automatic test: $title"
        echo
        echo "| Test | Result | Details |"
        echo "|---|---|---|"
        if [ -s "$out/results.tsv" ]; then
            awk -F'\t' '{printf "| %s | %s | %s |\n", $1, ($2 == "PASS" ? "pass" : "**FAIL**"), $3}' "$out/results.tsv"
        else
            echo "| Shell startup | **FAIL** | see container.log and shell.log |"
        fi
        if [ -s "$out/timings.tsv" ]; then
            echo; echo "Timings (indicative: they depend on the CPU):"; echo
            echo "| Measurement | Value |"; echo "|---|---|"
            awk -F'\t' '{printf "| %s | %s |\n", $1, $2}' "$out/timings.tsv"
        fi
        if [ -s "$out/warnings.txt" ]; then
            echo; echo "Warnings in the shell log:"; echo; sed 's/^/    /' "$out/warnings.txt"
        fi
        if [ -s "$out/backtrace.txt" ]; then
            echo; echo "Crash (all the threads are in backtrace.txt):"; echo
            sed '/^== all threads ==/,$d; s/^/    /' "$out/backtrace.txt" | head -n 80
        fi
    } > "$out/report.md"
    cat "$out/report.md"; echo
    [ -s "$out/results.tsv" ] && ! awk -F'\t' '$2 != "PASS" {bad = 1} END {exit !bad}' "$out/results.tsv"
}
