#!/usr/bin/env bash
# plan: 25
# ---------------------------------------------------------------------------
# tests/concurrency_rc.sh - THE RETURN CODE OF tests/concurrency.sh
#
# WHAT IS BROKEN
#   The runner of the race script (scripts/test.sh) counts the result lines
#   of the script and it EXITS 0 when a result line says "not ok".  A race
#   that FAILS therefore PASSES the runner: the exit code of the script has
#   to carry the failure and it does not.
#
# WHAT THIS WRAPPER PROVES
#   The CONTRACT of the exit code of the race script, with FIVE NEGATIVE
#   cases.  A negative case is a race script that is BROKEN ON PURPOSE and
#   the wrapper demands that the broken script says so with its exit code.
#
# THE COPIES AND NOTHING ELSE
#   Every case works on a COPY of the race script in a temporary directory
#   and the copy is the ONLY thing that is changed.  The real race script has
#   NO environment switch and NO weakened assertion - the checksum of the
#   real script is read before and after the five cases and the two reads
#   have to be the same.
#
# THE FIVE NEGATIVE CASES
#   1. NOT OK - the expectation of the concurrent creation is ONE MORE than
#      the product of the sessions and the loads.  The copy prints ONE "not
#      ok" and the contract demands: 16 results, 15 ok, 1 not ok and the
#      exit code 1.
#   2. MISSING - the LAST result of the script (the "no milestone was stored
#      under the load that was locked") is not printed at all - every branch
#      of it is gone AND the marker of the normal end that follows it is gone
#      with it: the copy is truncated and it never reaches `race_completed`.
#      The contract demands: 15 results and the exit code 1
#      - a result that is MISSING is a failure too.
#   3. DUPLICATE - the LAST result of the script is printed a SECOND time,
#      after the script has finished its work normally.  Every one of the
#      seventeen results says "ok" and the contract still demands: 17
#      results, 17 ok, 0 not ok, the exit code 1 and a summary that counts
#      one failure - a result that was NOT asked for is a failure too.
#   4. CRASH AFTER THE SIXTEEN RESULTS - the script crashes on a variable
#      that was never set, after its last result.  The contract demands: 16
#      results, 16 ok, 0 not ok, the evidence of the crash, the exit code 1
#      and a verdict of FAIL - a race that CRASHED is a failure too.
#   5. SHORT - ONE result of the plan is gone and the script STILL reaches
#      the end of the file: the marker of the normal end is set, the race ran
#      to its end and yet the copy prints only fifteen "ok".  The contract
#      demands: 15 results, the exit code 1 and a summary that counts one
#      failure - a result that is MISSING is a failure too, even when the
#      script ends NORMALLY.
#
# THE DATABASE
#   The copies run against the database of the runner (tms_test by default)
#   - the one that scripts/test.sh has prepared.  This wrapper calls NO other
#   script of the repository: it never calls scripts/test.sh and it never
#   calls the race script of the repository - it calls its OWN copies.
#
# THE EXIT CODE OF THIS WRAPPER
#   0 only when ALL FIVE negative contracts hold.  Every other outcome exits 1.
# ---------------------------------------------------------------------------
set -u

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

PGHOST="${PGHOST:-/tmp}"
PGPORT="${PGPORT:-54329}"
PGUSER="${PGUSER:-postgres}"
PGDATABASE="${PGDATABASE:-tms_test}"

export PGHOST PGPORT PGUSER PGDATABASE

RACE="tests/concurrency.sh"

# The number of result lines that the race script prints - it is the plan of
# the script itself and the five cases are judged against it.
PLANNED_RESULTS="$(grep -m1 -E '^#[[:space:]]*plan:[[:space:]]*[0-9]+' "$RACE" \
  | sed -n 's/^#[[:space:]]*plan:[[:space:]]*\([0-9][0-9]*\)$/\1/p')"
[ -n "$PLANNED_RESULTS" ] || PLANNED_RESULTS=16

plan_count=25
ok_count=0

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# ---------------------------------------------------------------------------
# the helpers of the output
# ---------------------------------------------------------------------------
result_ok() {
  ok_count=$((ok_count + 1))
  echo "ok - $1"
}

result_not_ok() {
  echo "not ok - $1 ($2)"
}

# check <yes|no> <name> <the reason of a failure>
check() {
  if [ "$1" = "yes" ]; then
    result_ok "$2"
  else
    result_not_ok "$2" "$3"
  fi
}

# ---------------------------------------------------------------------------
# the helpers of the cases
# ---------------------------------------------------------------------------

# the_number_of_results <the file of the output>
#   the number of the result lines of an output - a line that starts with
#   "ok " or with "not ok ".
the_number_of_results() {
  local file="$1"
  local ok not_ok

  ok="$(grep -c '^ok ' "$file" || true)"
  not_ok="$(grep -c '^not ok ' "$file" || true)"

  echo $((ok + not_ok))
}

# the_number_of_ok <the file of the output>
the_number_of_ok() {
  grep -c '^ok ' "$1" || true
}

# the_number_of_not_ok <the file of the output>
the_number_of_not_ok() {
  grep -c '^not ok ' "$1" || true
}

# the_tail_of_the_output <the file of the output> <the number of the lines>
#   the last lines of an output - the reason of a failure has to show what
#   the broken script said.
the_tail_of_the_output() {
  local file="$1"
  local lines="${2:-20}"

  tail -n "$lines" "$file" 2>/dev/null | tr '\n' ' ' | cut -c1-600
}

# the_summary_of_the_output <the file of the output>
#   the summary that the race script prints when it ends - it counts the
#   results and the failures of the run.
the_summary_of_the_output() {
  grep '^SUMMARY: ' "$1" 2>/dev/null | tail -n 1
}

# the_verdict_of_the_output <the file of the output>
#   the verdict that the race script prints when it ends - "RESULT: PASS" or
#   "RESULT: FAIL".
the_verdict_of_the_output() {
  grep '^RESULT: ' "$1" 2>/dev/null | tail -n 1
}

# the_failed_of_the_summary <the summary of the output>
#   the number of the failures that the summary counts - the count is the
#   ONLY source of the verdict of the race script.
the_failed_of_the_summary() {
  printf '%s\n' "$1" | sed -n 's/.*failed=\([0-9][0-9]*\).*/\1/p'
}

echo "== the return code of the race script =="
echo "repo:      $REPO_ROOT"
echo "database:  $PGDATABASE @ $PGHOST:$PGPORT (user $PGUSER)"
echo "race:      $RACE (planned $PLANNED_RESULTS)"

# THE CHECKSUM OF THE REAL RACE SCRIPT - the five cases may not touch it.
checksum_before="$(cksum "$RACE" | awk '{print $1 "-" $2}')"

# ---------------------------------------------------------------------------
# the database of the runner is there
# ---------------------------------------------------------------------------
if psql -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -d "$PGDATABASE" \
  -At -c 'select 1;' >/dev/null 2>&1; then
  check yes "the database of the runner is there ($PGDATABASE)"
else
  check no "the database of the runner is there ($PGDATABASE)" \
    "the database $PGDATABASE could not be read at $PGHOST:$PGPORT - the race script needs the database that scripts/test.sh has prepared"
fi

# ---------------------------------------------------------------------------
# CASE 1 - NOT OK
#
#   The expectation of the concurrent creation is one MORE than the product
#   of the sessions and the loads: the copy finds 100 and expects 101 and it
#   prints ONE "not ok".
# ---------------------------------------------------------------------------
copy_not_ok="$work/concurrency_not_ok.sh"
cp "$RACE" "$copy_not_ok"

needle='expected=$((SESSIONS * LOADS_PER_SESSION))'
replacement='expected=$((SESSIONS * LOADS_PER_SESSION + 1))'

matched_not_ok="$(grep -Fxc "$needle" "$copy_not_ok" || true)"

if [ "$matched_not_ok" = "1" ]; then
  awk -v needle="$needle" -v replacement="$replacement" '
    $0 == needle { print replacement; next }
    { print }
  ' "$copy_not_ok" > "$copy_not_ok.new" && mv "$copy_not_ok.new" "$copy_not_ok"
fi

injected_not_ok="$(grep -Fxc "$replacement" "$copy_not_ok" || true)"

if [ "$matched_not_ok" = "1" ] && [ "$injected_not_ok" = "1" ]; then
  check yes "the case NOT OK changed the expectation of the copy and nothing else"
else
  check no "the case NOT OK changed the expectation of the copy and nothing else" \
    "the expectation [$needle] was found $matched_not_ok time(s) and the injection [$replacement] is there $injected_not_ok time(s) - the injection has to match EXACTLY one line"
fi

out_not_ok="$work/not_ok.out"
( bash "$copy_not_ok" >"$out_not_ok" 2>&1 )
rc_not_ok=$?

results_not_ok="$(the_number_of_results "$out_not_ok")"
oks_not_ok="$(the_number_of_ok "$out_not_ok")"
not_oks_not_ok="$(the_number_of_not_ok "$out_not_ok")"

check "$( [ "$results_not_ok" = "$PLANNED_RESULTS" ] && echo yes || echo no )" \
  "the case NOT OK printed $PLANNED_RESULTS results" \
  "the copy printed $results_not_ok results and it has to print $PLANNED_RESULTS - the output was: $(the_tail_of_the_output "$out_not_ok")"

check "$( [ "$oks_not_ok" = "$((PLANNED_RESULTS - 1))" ] && echo yes || echo no )" \
  "the case NOT OK printed $((PLANNED_RESULTS - 1)) ok" \
  "the copy printed $oks_not_ok ok and it has to print $((PLANNED_RESULTS - 1)) - the output was: $(the_tail_of_the_output "$out_not_ok")"

check "$( [ "$not_oks_not_ok" = "1" ] && echo yes || echo no )" \
  "the case NOT OK printed ONE not ok" \
  "the copy printed $not_oks_not_ok not ok and it has to print exactly ONE - the output was: $(the_tail_of_the_output "$out_not_ok")"

check "$( [ "$rc_not_ok" = "1" ] && echo yes || echo no )" \
  "the case NOT OK exited with 1" \
  "the copy exited with $rc_not_ok and it has to exit with 1 - a race that FAILED has to FAIL the runner - the output was: $(the_tail_of_the_output "$out_not_ok")"

# ---------------------------------------------------------------------------
# CASE 2 - MISSING
#
#   The LAST result of the script is gone: every branch that prints it is
#   gone AND the marker of the normal end that follows it is gone too - the
#   copy is truncated BEFORE the end of the file and it never reaches
#   `race_completed=true`.  The result that is MISSING is a failure too - and
#   the exit code has to say so.  Only the case SHORT below reaches the
#   marker of the normal end.
# ---------------------------------------------------------------------------
copy_missing="$work/concurrency_missing.sh"
cp "$RACE" "$copy_missing"

phrase='CL3-S1: no milestone was stored under the load that was locked'

# THE LAST BLOCK OF THE SCRIPT - the block that prints the last result is the
# last block that the script has and it is removed WHOLE: every branch of it
# is gone AND the marker of the normal end (`race_completed=true`) that
# follows it is gone with it - the copy is truncated there and it does NOT
# run to its end.  Only the case SHORT below still reaches the marker.
last_if="$(grep -n '^if ' "$copy_missing" | tail -n 1 | cut -d: -f1)"

matched_missing="$(grep -Fc "$phrase" "$copy_missing" || true)"

removed=''
if [ -n "$last_if" ]; then
  removed="$(tail -n "+$last_if" "$copy_missing")"
  head -n "$((last_if - 1))" "$copy_missing" > "$copy_missing.new" \
    && mv "$copy_missing.new" "$copy_missing"
fi

branches_removed="$(printf '%s\n' "$removed" | grep -Fc "$phrase" || true)"

if [ "$branches_removed" = "4" ] && [ "$matched_missing" = "6" ]; then
  check yes "the case MISSING removed every branch of the last result and nothing else"
else
  check no "the case MISSING removed every branch of the last result and nothing else" \
    "the last block of the script was removed with $branches_removed branch(es) of the result and the script has $matched_missing occurrence(s) of it - it has to be FOUR branches and SIX occurrences (four branches and the two words of the header)"
fi

out_missing="$work/missing.out"
( bash "$copy_missing" >"$out_missing" 2>&1 )
rc_missing=$?

results_missing="$(the_number_of_results "$out_missing")"

check "$( [ "$results_missing" = "$((PLANNED_RESULTS - 1))" ] && echo yes || echo no )" \
  "the case MISSING printed $((PLANNED_RESULTS - 1)) results" \
  "the copy printed $results_missing results and it has to print $((PLANNED_RESULTS - 1)) - the output was: $(the_tail_of_the_output "$out_missing")"

check "$( [ "$rc_missing" = "1" ] && echo yes || echo no )" \
  "the case MISSING exited with 1" \
  "the copy exited with $rc_missing and it has to exit with 1 - a result that is MISSING is a failure too - the output was: $(the_tail_of_the_output "$out_missing")"

# ---------------------------------------------------------------------------
# CASE 3 - DUPLICATE
#
#   The script finishes its work normally and it prints its LAST result a
#   SECOND time.  Every one of the seventeen results says "ok" - and the
#   contract is broken all the same: a result that was NOT asked for is a
#   failure too, exactly like a result that is MISSING.
#
#   The copy only gets ONE extra line at its end - the duplicate of the
#   last result - and the injection is proved by an EXACT match: the line
#   is there exactly once and it is the last line of the copy.
# ---------------------------------------------------------------------------
copy_duplicate="$work/concurrency_duplicate.sh"
cp "$RACE" "$copy_duplicate"

duplicate_line='result "ok - CL3-S1: no milestone was stored under the load that was locked (the duplicate of the last result - the case DUPLICATE)"'

lines_before_duplicate="$(wc -l <"$copy_duplicate" | tr -d '[:space:]')"

printf '%s\n' "$duplicate_line" >>"$copy_duplicate"

lines_after_duplicate="$(wc -l <"$copy_duplicate" | tr -d '[:space:]')"

matched_duplicate="$(grep -Fxc "$duplicate_line" "$copy_duplicate" || true)"
last_line_duplicate="$(tail -n 1 "$copy_duplicate")"

if [ "$matched_duplicate" = "1" ] && [ "$last_line_duplicate" = "$duplicate_line" ] \
   && [ "$((lines_after_duplicate - lines_before_duplicate))" = "1" ]; then
  check yes "the case DUPLICATE appended the duplicate of the last result and nothing else"
else
  check no "the case DUPLICATE appended the duplicate of the last result and nothing else" \
    "the injected line was found $matched_duplicate time(s) as a WHOLE line, it is the last line [$last_line_duplicate] and the copy grew by $((lines_after_duplicate - lines_before_duplicate)) line(s) - the injection has to match EXACTLY one line and it has to be the last line of the copy"
fi

out_duplicate="$work/duplicate.out"
( bash "$copy_duplicate" >"$out_duplicate" 2>&1 )
rc_duplicate=$?

results_duplicate="$(the_number_of_results "$out_duplicate")"
oks_duplicate="$(the_number_of_ok "$out_duplicate")"
not_oks_duplicate="$(the_number_of_not_ok "$out_duplicate")"

check "$( [ "$results_duplicate" = "$((PLANNED_RESULTS + 1))" ] \
        && [ "$oks_duplicate" = "$((PLANNED_RESULTS + 1))" ] \
        && [ "$not_oks_duplicate" = "0" ] && echo yes || echo no )" \
  "the case DUPLICATE printed $((PLANNED_RESULTS + 1)) results, $((PLANNED_RESULTS + 1)) ok and 0 not ok" \
  "the copy printed $results_duplicate results, $oks_duplicate ok and $not_oks_duplicate not ok and it has to print $((PLANNED_RESULTS + 1)) results, $((PLANNED_RESULTS + 1)) ok and 0 not ok - the output was: $(the_tail_of_the_output "$out_duplicate")"

check "$( [ "$rc_duplicate" = "1" ] && echo yes || echo no )" \
  "the case DUPLICATE exited with 1" \
  "the copy exited with $rc_duplicate and it has to exit with 1 - a result that was NOT asked for is a failure too - the output was: $(the_tail_of_the_output "$out_duplicate")"

summary_duplicate="$(the_summary_of_the_output "$out_duplicate")"
verdict_duplicate="$(the_verdict_of_the_output "$out_duplicate")"
failed_duplicate="$(the_failed_of_the_summary "$summary_duplicate")"

check "$( [ "$failed_duplicate" = "1" ] && [ "$verdict_duplicate" = "RESULT: FAIL" ] \
        && echo yes || echo no )" \
  "the case DUPLICATE counts ONE failure in its summary and ends with RESULT: FAIL" \
  "the summary of the copy is [$summary_duplicate] and its verdict is [$verdict_duplicate] and it has to count ONE failure and to end with RESULT: FAIL - the output was: $(the_tail_of_the_output "$out_duplicate")"

# ---------------------------------------------------------------------------
# CASE 4 - CRASH AFTER THE SIXTEEN RESULTS
#
#   The script prints its sixteen results and it then CRASHES: it reads a
#   variable that was never set and the shell aborts it.  The sixteen results
#   are all "ok" and yet the contract is broken: a race that CRASHED did not
#   pass - and the exit code has to say so.
#
#   The copy only gets ONE extra line at its end - the reference to the
#   variable that is never set - and the injection is proved by an EXACT
#   match: the line is there exactly once, it is the last line of the copy
#   and the variable it names is never assigned in the copy at all.
# ---------------------------------------------------------------------------
copy_crash="$work/concurrency_crash.sh"
cp "$RACE" "$copy_crash"

crash_variable='PR21_RC_CRASH_UNSET_VARIABLE'
crash_line="echo \"the crash of the case CRASH: \${$crash_variable}\""

lines_before_crash="$(wc -l <"$copy_crash" | tr -d '[:space:]')"

printf '%s\n' "$crash_line" >>"$copy_crash"

lines_after_crash="$(wc -l <"$copy_crash" | tr -d '[:space:]')"

matched_crash="$(grep -Fxc "$crash_line" "$copy_crash" || true)"
last_line_crash="$(tail -n 1 "$copy_crash")"
assigned_crash="$(grep -Ec "^[[:space:]]*${crash_variable}=" "$copy_crash" || true)"
exported_crash="${PR21_RC_CRASH_UNSET_VARIABLE+set}"

if [ "$matched_crash" = "1" ] && [ "$last_line_crash" = "$crash_line" ] \
   && [ "$assigned_crash" = "0" ] && [ -z "$exported_crash" ] \
   && [ "$((lines_after_crash - lines_before_crash))" = "1" ]; then
  check yes "the case CRASH appended the reference to the unset variable and nothing else"
else
  check no "the case CRASH appended the reference to the unset variable and nothing else" \
    "the injected line was found $matched_crash time(s) as a WHOLE line, it is the last line [$last_line_crash], the variable is assigned $assigned_crash time(s) in the copy, it is [$exported_crash] in the environment and the copy grew by $((lines_after_crash - lines_before_crash)) line(s) - the injection has to match EXACTLY one line, it has to be the last line of the copy and the variable may not be set anywhere"
fi

out_crash="$work/crash.out"
( bash "$copy_crash" >"$out_crash" 2>&1 )
rc_crash=$?

results_crash="$(the_number_of_results "$out_crash")"
oks_crash="$(the_number_of_ok "$out_crash")"
not_oks_crash="$(the_number_of_not_ok "$out_crash")"

check "$( [ "$results_crash" = "$PLANNED_RESULTS" ] \
        && [ "$oks_crash" = "$PLANNED_RESULTS" ] \
        && [ "$not_oks_crash" = "0" ] && echo yes || echo no )" \
  "the case CRASH printed $PLANNED_RESULTS results, $PLANNED_RESULTS ok and 0 not ok" \
  "the copy printed $results_crash results, $oks_crash ok and $not_oks_crash not ok and it has to print $PLANNED_RESULTS results, $PLANNED_RESULTS ok and 0 not ok - the output was: $(the_tail_of_the_output "$out_crash")"

unbound_crash="$(grep -c 'unbound variable' "$out_crash" || true)"
named_crash="$(grep -c "$crash_variable" "$out_crash" || true)"

check "$( [ "${unbound_crash:-0}" -ge 1 ] && [ "${named_crash:-0}" -ge 1 ] \
        && echo yes || echo no )" \
  "the case CRASH crashed on the unset variable after its sixteen results" \
  "the output of the copy has $unbound_crash line(s) with the words 'unbound variable' and $named_crash line(s) with the name of the variable - the crash has to be in the output - the output was: $(the_tail_of_the_output "$out_crash")"

check "$( [ "$rc_crash" != "0" ] && echo yes || echo no )" \
  "the case CRASH exited with a NONZERO code" \
  "the copy exited with $rc_crash and it has to exit with a NONZERO code - a race that CRASHED has to FAIL the runner - the output was: $(the_tail_of_the_output "$out_crash")"

summary_crash="$(the_summary_of_the_output "$out_crash")"
verdict_crash="$(the_verdict_of_the_output "$out_crash")"
failed_crash="$(the_failed_of_the_summary "$summary_crash")"
passed_crash="$(grep -c '^RESULT: PASS$' "$out_crash" || true)"

check "$( [ "${failed_crash:-0}" -ge 1 ] && [ "$verdict_crash" = "RESULT: FAIL" ] \
        && [ "${passed_crash:-0}" -eq 0 ] && echo yes || echo no )" \
  "the case CRASH counts a failure in its summary and ends with RESULT: FAIL" \
  "the summary of the copy is [$summary_crash], its verdict is [$verdict_crash] and it has $passed_crash line(s) with RESULT: PASS - the summary has to count a failure and the verdict has to be RESULT: FAIL - the output was: $(the_tail_of_the_output "$out_crash")"

# ---------------------------------------------------------------------------
# CASE 5 - SHORT
#
#   ONE result of the plan is gone and the script STILL reaches the end of the
#   file: the marker of the normal end is set, the race ran to its end and yet
#   the copy prints only fifteen "ok".  The result that is MISSING is a
#   failure too - and the count of the missing results is the only thing that
#   can say it, because the marker of the normal end is there and it says
#   nothing.
#
#   The copy is the real script with the result of the FIRST race removed and
#   nothing else: the whole file stays, the marker of the normal end stays and
#   the copy prints fifteen "ok" and nothing else.  The injection is proved by
#   an EXACT match: the line is there exactly once and the line that replaced
#   it is there exactly once.  The line that replaced it is the no-op command
#   with the comment of the case - a comment ALONE may not be the body of a
#   branch of the shell.
# ---------------------------------------------------------------------------
copy_short="$work/concurrency_short.sh"
cp "$RACE" "$copy_short"

short_needle='  result "ok - concurrent creation issues 100 unique loadcons"'
short_replacement=': # the result of this line was REMOVED by the case SHORT - the copy prints fifteen results'

matched_short="$(grep -Fxc "$short_needle" "$copy_short" || true)"

if [ "$matched_short" = "1" ]; then
  awk -v needle="$short_needle" -v replacement="$short_replacement" '
    $0 == needle { print replacement; next }
    { print }
  ' "$copy_short" > "$copy_short.new" && mv "$copy_short.new" "$copy_short"
fi

injected_short="$(grep -Fxc "$short_replacement" "$copy_short" || true)"
remaining_short="$(grep -Fxc "$short_needle" "$copy_short" || true)"

if [ "$matched_short" = "1" ] && [ "$injected_short" = "1" ] && [ "$remaining_short" = "0" ]; then
  check yes "the case SHORT removed the result of the first race and nothing else"
else
  check no "the case SHORT removed the result of the first race and nothing else" \
    "the result line was found $matched_short time(s) as a WHOLE line, it is there $remaining_short time(s) after the injection and the line that replaced it is there $injected_short time(s) - the injection has to match EXACTLY one line and it has to remove it"
fi

out_short="$work/short.out"
( bash "$copy_short" >"$out_short" 2>&1 )
rc_short=$?

results_short="$(the_number_of_results "$out_short")"
oks_short="$(the_number_of_ok "$out_short")"

check "$( [ "$results_short" = "$((PLANNED_RESULTS - 1))" ] && echo yes || echo no )" \
  "the case SHORT printed $((PLANNED_RESULTS - 1)) results" \
  "the copy printed $results_short results and it has to print $((PLANNED_RESULTS - 1)) - the output was: $(the_tail_of_the_output "$out_short")"

check "$( [ "$oks_short" = "$((PLANNED_RESULTS - 1))" ] && echo yes || echo no )" \
  "the case SHORT printed $((PLANNED_RESULTS - 1)) ok" \
  "the copy printed $oks_short ok and it has to print $((PLANNED_RESULTS - 1)) - the copy ends NORMALLY and every result that it prints is an 'ok' - the output was: $(the_tail_of_the_output "$out_short")"

check "$( [ "$rc_short" != "0" ] && echo yes || echo no )" \
  "the case SHORT exited with a NONZERO code" \
  "the copy exited with $rc_short and it has to exit with a NONZERO code - a race that LOST a result has to FAIL the runner - the output was: $(the_tail_of_the_output "$out_short")"

summary_short="$(the_summary_of_the_output "$out_short")"
verdict_short="$(the_verdict_of_the_output "$out_short")"
failed_short="$(the_failed_of_the_summary "$summary_short")"
passed_short="$(grep -c '^RESULT: PASS$' "$out_short" || true)"

check "$( [ "${failed_short:-0}" -ge 1 ] && [ "$verdict_short" = "RESULT: FAIL" ] \
        && [ "${passed_short:-0}" -eq 0 ] && echo yes || echo no )" \
  "the case SHORT counts a failure in its summary and ends with RESULT: FAIL" \
  "the summary of the copy is [$summary_short], its verdict is [$verdict_short] and it has $passed_short line(s) with RESULT: PASS - the summary has to count a failure and the verdict has to be RESULT: FAIL - the output was: $(the_tail_of_the_output "$out_short")"

# ---------------------------------------------------------------------------
# the real race script was not touched and the temporary directory is gone
# ---------------------------------------------------------------------------
checksum_after="$(cksum "$RACE" | awk '{print $1 "-" $2}')"

if [ "$checksum_before" = "$checksum_after" ]; then
  check yes "the real race script was not changed by the five cases"
else
  check no "the real race script was not changed by the five cases" \
    "the checksum of $RACE was [$checksum_before] before the cases and it is [$checksum_after] after them"
fi

rm -rf "$work"

if [ -d "$work" ]; then
  check no "the temporary directory of the cases is gone" \
    "the directory $work is still there"
else
  check yes "the temporary directory of the cases is gone"
fi

# ---------------------------------------------------------------------------
# the summary: the exit status is 0 only when every planned assertion passed
# ---------------------------------------------------------------------------
if [ "$ok_count" -eq "$plan_count" ]; then
  echo "SUMMARY: planned=$plan_count passed=$ok_count failed=0"
  exit 0
fi
echo "SUMMARY: planned=$plan_count passed=$ok_count failed=$((plan_count - ok_count))"
exit 1
