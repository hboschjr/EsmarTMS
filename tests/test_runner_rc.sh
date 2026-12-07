#!/usr/bin/env bash
# plan: 26
# ---------------------------------------------------------------------------
# tests/test_runner_rc.sh - THE EXIT STATUS OF THE TWO CHILDREN OF scripts/test.sh
#
# WHAT IS BROKEN
#   scripts/test.sh runs tests/concurrency.sh and tests/upgrade.sh, it counts
#   their result lines and it NEVER reads their exit status.  A child that
#   prints its sixteen (or sixty-two) results and then CRASHES says nothing
#   about its crash - and the runner counts the results, finds nothing
#   missing, prints "RESULT: PASS" and exits 0.  A suite that crashed is
#   passed by the runner.
#
# WHAT THIS HARNESS PROVES
#   The CONTRACT of the aggregate runner, with a POSITIVE control and THREE
#   NEGATIVE cases:
#
#   * POSITIVE CONTROL - both children exit 0: the aggregate has to exit 0,
#     print "RESULT: PASS", print no "RESULT: FAIL" and end with the summary
#     "SUMMARY: planned=78 passed=78 failed=0";
#   * CONCURRENCY CRASH - the race child prints its sixteen "ok" results and
#     then exits with the status 70: the aggregate has to exit NONZERO, print
#     "RESULT: FAIL", print NO "RESULT: PASS" and count the status of the
#     child as ONE failure;
#   * UPGRADE CRASH - the upgrade child prints its sixty-two "ok" results and
#     then CRASHES on a variable that was never set (the shell stops it with
#     the status 127): the same contract, INDEPENDENTLY of the concurrency
#     case;
#   * BOTH CRASH - the two children crash together: the aggregate has to
#     count TWO status failures - the two statuses are two failures and not
#     one.
#
# THE SANDBOX AND NOTHING ELSE
#   Every case runs on a COPY of the aggregate runner in a temporary
#   directory.  The copy is the REAL scripts/test.sh - byte for byte - and the
#   sandbox repository has:
#
#   * the copy of scripts/test.sh;
#   * a TEMPORARY tests/concurrency.sh and a TEMPORARY tests/upgrade.sh - they
#     are the children of the runner and they print the results they declare
#     (16 and 62) and they crash the way the case says;
#   * NO SQL and NO migration at all;
#   * TEMPORARY dropdb, createdb and psql STUBS on the PATH - the sandbox
#     never reaches a database, a real client is never called and the
#     evidence of the stubs is written down.
#
#   The real scripts/test.sh, tests/concurrency.sh and tests/upgrade.sh are
#   NOT changed by any case: their checksums are read before and after the
#   cases and the two reads have to be the same, and none of them may carry
#   a switch that forces a failure.
#
# THE DATABASE
#   There is NO database in this harness: the stubs of the sandbox take the
#   place of dropdb, createdb and psql and they touch nothing.
#
# THE EXIT CODE OF THIS HARNESS
#   0 only when ALL of the twenty-six assertions hold.  Every other outcome
#   exits 1.
# ---------------------------------------------------------------------------
set -u

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

RUNNER="scripts/test.sh"
RACE="tests/concurrency.sh"
UPGRADE="tests/upgrade.sh"

# The plans of the two children of the runner - the fake children of the
# sandbox declare them and the runner reads them from there.
RACE_PLAN=16
UPGRADE_PLAN=62
TOTAL_PLAN=$((RACE_PLAN + UPGRADE_PLAN))

# The marker of the fake repository - it may not appear in any real script.
SANDBOX_MARKER='PR22_RUNNER_RC_SANDBOX'

plan_count=26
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

# the_count <the file> <the pattern>
#   the number of the lines that match the pattern - it is 0 when the file is
#   not there or when nothing matches
the_count() {
  local n

  n="$(grep -c "$2" "$1" 2>/dev/null || true)"
  case "$n" in
    '' | *[!0-9]*) n=0 ;;
  esac
  echo "$n"
}

# the_summary_of <the file of the output>
the_summary_of() {
  grep '^SUMMARY: ' "$1" 2>/dev/null | tail -n 1
}

# the_failed_of <the summary>
#   the number of the failures that the summary counts - it is the ONLY
#   source of the verdict of the aggregate runner
the_failed_of() {
  local n

  n="$(printf '%s\n' "$1" | sed -n 's/.*failed=\([0-9][0-9]*\).*/\1/p')"
  case "$n" in
    '' | *[!0-9]*) n=0 ;;
  esac
  echo "$n"
}

# the_tail_of <the file of the output> <the number of the lines>
the_tail_of() {
  tail -n "${2:-20}" "$1" 2>/dev/null | tr '\n' ' ' | cut -c1-600
}

# the_checksum_of <the file>
the_checksum_of() {
  cksum "$1" 2>/dev/null | awk '{print $1 "-" $2}'
}

# ---------------------------------------------------------------------------
# the sandbox
#
#   make_sandbox <the name of the case> <the status of the race child> <the
#   mode of the upgrade child>
#
#   The mode of the upgrade child is "ok" or "crash" - a crash is the
#   reference to a variable that was never set under "set -u", which is the
#   status 1.
# ---------------------------------------------------------------------------
make_sandbox() {
  local name="$1"
  local race_status="$2"
  local upgrade_mode="$3"

  local root="$work/$name"
  mkdir -p "$root/repo/scripts" "$root/repo/tests" "$root/repo/supabase/local" \
           "$root/repo/supabase/migrations" "$root/bin"

  # the copy of the aggregate runner - it is the REAL script, byte for byte
  cp "$RUNNER" "$root/repo/scripts/test.sh"

  # the fake child of the races: it prints the sixteen results it declares
  # and it exits with the status of the case
  cat >"$root/repo/tests/concurrency.sh" <<RACE_CHILD
#!/usr/bin/env bash
# plan: $RACE_PLAN
# the fake race child of the sandbox $SANDBOX_MARKER
i=1
while [ "\$i" -le $RACE_PLAN ]; do
  echo "ok - fake race result \$i"
  i=\$((i + 1))
done
exit $race_status
RACE_CHILD

  # the fake child of the upgrade: it prints the sixty-two results it
  # declares and it crashes on a variable that was never set when the case
  # says so
  if [ "$upgrade_mode" = "crash" ]; then
    cat >"$root/repo/tests/upgrade.sh" <<UPGRADE_CHILD
#!/usr/bin/env bash
set -u
# plan: $UPGRADE_PLAN
# the fake upgrade child of the sandbox $SANDBOX_MARKER
i=1
while [ "\$i" -le $UPGRADE_PLAN ]; do
  echo "ok - fake upgrade result \$i"
  i=\$((i + 1))
done
echo "the crash of the fake upgrade child: \${PR22_FAKE_UPGRADE_UNSET_VARIABLE}"
UPGRADE_CHILD
  else
    cat >"$root/repo/tests/upgrade.sh" <<UPGRADE_CHILD
#!/usr/bin/env bash
# plan: $UPGRADE_PLAN
# the fake upgrade child of the sandbox $SANDBOX_MARKER
i=1
while [ "\$i" -le $UPGRADE_PLAN ]; do
  echo "ok - fake upgrade result \$i"
  i=\$((i + 1))
done
exit 0
UPGRADE_CHILD
  fi

  # the stubs of the database - they touch NOTHING and they leave the
  # evidence that they were the ones that were called
  cat >"$root/bin/psql" <<STUB
#!/usr/bin/env bash
echo "psql \$*" >>"\$PR22_STUB_LOG"
exit 0
STUB
  cat >"$root/bin/dropdb" <<STUB
#!/usr/bin/env bash
echo "dropdb \$*" >>"\$PR22_STUB_LOG"
exit 0
STUB
  cat >"$root/bin/createdb" <<STUB
#!/usr/bin/env bash
echo "createdb \$*" >>"\$PR22_STUB_LOG"
exit 0
STUB
  chmod +x "$root/bin/psql" "$root/bin/dropdb" "$root/bin/createdb"

  echo "$root"
}

# run_sandbox <the root of the sandbox> <the file of the output>
#   it runs the COPY of the aggregate runner with the stubs of the sandbox on
#   the PATH and it writes the exit status of the aggregate into the file
#   <the root>/aggregate.rc
run_sandbox() {
  local root="$1"
  local out="$2"

  (
    cd "$root/repo" || exit 99
    PATH="$root/bin:$PATH" \
    PR22_STUB_LOG="$root/stub.log" \
    PGHOST=/tmp PGPORT=54346 PGUSER=postgres PGDATABASE=tms_test \
    bash scripts/test.sh
  ) >"$out" 2>&1
  local rc=$?

  printf '%s\n' "$rc" >"$root/aggregate.rc"
  echo "$rc"
}

echo "== the exit status of the two children of the aggregate runner =="
echo "repo:      $REPO_ROOT"
echo "runner:    $RUNNER"
echo "children:  $RACE (plan $RACE_PLAN) and $UPGRADE (plan $UPGRADE_PLAN)"

# THE CHECKSUM OF THE THREE REAL SCRIPTS - the cases may not touch them.
checksum_before_runner="$(the_checksum_of "$RUNNER")"
checksum_before_race="$(the_checksum_of "$RACE")"
checksum_before_upgrade="$(the_checksum_of "$UPGRADE")"

# ---------------------------------------------------------------------------
# THE PREPARATION
# ---------------------------------------------------------------------------
missing_real=""
for f in "$RUNNER" "$RACE" "$UPGRADE"; do
  [ -r "$f" ] || missing_real="$missing_real $f"
done

check "$( [ -z "$missing_real" ] && echo yes || echo no )" \
  "the three real scripts are there and they are readable" \
  "these scripts are missing or they are not readable:[$missing_real]"

# ---------------------------------------------------------------------------
# THE POSITIVE CONTROL - both children exit 0
# ---------------------------------------------------------------------------
root_positive="$(make_sandbox positive 0 ok)"
out_positive="$root_positive/aggregate.out"

rc_positive="$(run_sandbox "$root_positive" "$out_positive")"

summary_positive="$(the_summary_of "$out_positive")"
passed_positive="$(the_count "$out_positive" '^RESULT: PASS$')"
failed_positive="$(the_count "$out_positive" '^RESULT: FAIL$')"
race_lines_positive="$(the_count "$out_positive" '^ok - fake race result')"
upgrade_lines_positive="$(the_count "$out_positive" '^ok - fake upgrade result')"

check "$( [ "$rc_positive" = "0" ] && echo yes || echo no )" \
  "the POSITIVE CONTROL exits with 0" \
  "the aggregate exited with $rc_positive and it has to exit with 0 - the two children exited 0 - the output was: $(the_tail_of "$out_positive")"

check "$( [ "$passed_positive" = "1" ] && echo yes || echo no )" \
  "the POSITIVE CONTROL prints exactly one RESULT: PASS" \
  "the aggregate printed $passed_positive line(s) with RESULT: PASS and it has to print exactly one - the output was: $(the_tail_of "$out_positive")"

check "$( [ "$failed_positive" = "0" ] && echo yes || echo no )" \
  "the POSITIVE CONTROL prints no RESULT: FAIL" \
  "the aggregate printed $failed_positive line(s) with RESULT: FAIL and it has to print none - the output was: $(the_tail_of "$out_positive")"

check "$( [ "$summary_positive" = "SUMMARY: planned=$TOTAL_PLAN passed=$TOTAL_PLAN failed=0" ] \
        && echo yes || echo no )" \
  "the POSITIVE CONTROL ends with the summary planned=$TOTAL_PLAN passed=$TOTAL_PLAN failed=0" \
  "the summary of the aggregate is [$summary_positive] and it has to be [SUMMARY: planned=$TOTAL_PLAN passed=$TOTAL_PLAN failed=0] - the output was: $(the_tail_of "$out_positive")"

check "$( [ "$race_lines_positive" = "$RACE_PLAN" ] \
        && [ "$upgrade_lines_positive" = "$UPGRADE_PLAN" ] && echo yes || echo no )" \
  "the POSITIVE CONTROL prints the $RACE_PLAN results of the race child and the $UPGRADE_PLAN results of the upgrade child" \
  "the aggregate printed $race_lines_positive result(s) of the race child and $upgrade_lines_positive of the upgrade child and it has to print $RACE_PLAN and $UPGRADE_PLAN - the output was: $(the_tail_of "$out_positive")"

stub_log="$root_positive/stub.log"
stub_psql="$(the_count "$stub_log" '^psql ' || true)"
stub_createdb="$(the_count "$stub_log" '^createdb ' || true)"
stub_dropdb="$(the_count "$stub_log" '^dropdb ' || true)"

check "$( [ "${stub_psql:-0}" -ge 1 ] && [ "${stub_createdb:-0}" -ge 1 ] \
        && [ "${stub_dropdb:-0}" -ge 1 ] && echo yes || echo no )" \
  "the POSITIVE CONTROL used the stubs of the sandbox and it touched no database" \
  "the stubs were called psql=$stub_psql createdb=$stub_createdb dropdb=$stub_dropdb times and all of them have to be called at least once - the sandbox may not reach a database"

# ---------------------------------------------------------------------------
# THE CASE CONCURRENCY CRASH - the race child crashes with the status 70
#
#   The status 70 is NOT the status 1 on purpose: a runner that treats only
#   the status 1 as a failure has to fail this case.
# ---------------------------------------------------------------------------
root_crash_race="$(make_sandbox crash_race 70 ok)"
out_crash_race="$root_crash_race/aggregate.out"

# the status of the fake child, observed DIRECTLY - the fixture has to crash
( bash "$root_crash_race/repo/tests/concurrency.sh" >/dev/null 2>&1 )
child_status_race=$?

rc_crash_race="$(run_sandbox "$root_crash_race" "$out_crash_race")"

summary_crash_race="$(the_summary_of "$out_crash_race")"
failed_count_crash_race="$(the_failed_of "$summary_crash_race")"
passed_crash_race="$(the_count "$out_crash_race" '^RESULT: PASS$')"
failed_crash_race="$(the_count "$out_crash_race" '^RESULT: FAIL$')"
race_lines_crash_race="$(the_count "$out_crash_race" '^ok - fake race result')"

check "$( [ "$child_status_race" = "70" ] && echo yes || echo no )" \
  "the fake race child of the case CONCURRENCY CRASH exits with 70" \
  "the fake child exited with $child_status_race and it has to exit with 70 - the fixture of the case has to crash the way the case says"

check "$( [ "$rc_crash_race" != "0" ] && echo yes || echo no )" \
  "the case CONCURRENCY CRASH exits the aggregate with a NONZERO code" \
  "the aggregate exited with $rc_crash_race and it has to exit with a NONZERO code - a child that CRASHED has to FAIL the runner - the output was: $(the_tail_of "$out_crash_race")"

check "$( [ "$failed_crash_race" = "1" ] && echo yes || echo no )" \
  "the case CONCURRENCY CRASH prints exactly one RESULT: FAIL" \
  "the aggregate printed $failed_crash_race line(s) with RESULT: FAIL and it has to print exactly one - the output was: $(the_tail_of "$out_crash_race")"

check "$( [ "$passed_crash_race" = "0" ] && echo yes || echo no )" \
  "the case CONCURRENCY CRASH prints NO RESULT: PASS" \
  "the aggregate printed $passed_crash_race line(s) with RESULT: PASS and it has to print NONE - a suite that crashed may not PASS - the output was: $(the_tail_of "$out_crash_race")"

check "$( [ "${failed_count_crash_race:-0}" = "1" ] && echo yes || echo no )" \
  "the case CONCURRENCY CRASH counts the status of the child as ONE failure" \
  "the summary of the aggregate is [$summary_crash_race] and it has to count exactly ONE failure - the status of the child that crashed - the output was: $(the_tail_of "$out_crash_race")"

check "$( [ "$race_lines_crash_race" = "$RACE_PLAN" ] && echo yes || echo no )" \
  "the case CONCURRENCY CRASH still prints the $RACE_PLAN results of the child that crashed" \
  "the aggregate printed $race_lines_crash_race result(s) of the race child and it has to print $RACE_PLAN - the output of a child is printed even when the child crashes - the output was: $(the_tail_of "$out_crash_race")"

# ---------------------------------------------------------------------------
# THE CASE UPGRADE CRASH - the upgrade child crashes on a variable that was
# never set (the status 1) and the race child is healthy
#
#   The contract is the SAME and it is proved INDEPENDENTLY of the
#   concurrency case: the runner may not satisfy itself with the status of
#   the race child alone.
# ---------------------------------------------------------------------------
root_crash_upgrade="$(make_sandbox crash_upgrade 0 crash)"
out_crash_upgrade="$root_crash_upgrade/aggregate.out"

# the status of the fake child, observed DIRECTLY
( bash "$root_crash_upgrade/repo/tests/upgrade.sh" >/dev/null 2>&1 )
child_status_upgrade=$?

rc_crash_upgrade="$(run_sandbox "$root_crash_upgrade" "$out_crash_upgrade")"

summary_crash_upgrade="$(the_summary_of "$out_crash_upgrade")"
failed_count_crash_upgrade="$(the_failed_of "$summary_crash_upgrade")"
passed_crash_upgrade="$(the_count "$out_crash_upgrade" '^RESULT: PASS$')"
failed_crash_upgrade="$(the_count "$out_crash_upgrade" '^RESULT: FAIL$')"
upgrade_lines_crash_upgrade="$(the_count "$out_crash_upgrade" '^ok - fake upgrade result')"

check "$( [ "$child_status_upgrade" != "0" ] && echo yes || echo no )" \
  "the fake upgrade child of the case UPGRADE CRASH exits with a NONZERO code" \
  "the fake child exited with $child_status_upgrade and it has to exit with a NONZERO code - it crashes on a variable that was never set - the fixture of the case has to crash the way the case says"

unbound_upgrade="$(the_count "$out_crash_upgrade" 'unbound variable')"

check "$( [ "${unbound_upgrade:-0}" -ge 1 ] && echo yes || echo no )" \
  "the case UPGRADE CRASH carries the evidence of the crash of the child" \
  "the output of the aggregate has $unbound_upgrade line(s) with the words 'unbound variable' and it has to carry at least one - the child crashed and the crash has to show"

check "$( [ "$rc_crash_upgrade" != "0" ] && echo yes || echo no )" \
  "the case UPGRADE CRASH exits the aggregate with a NONZERO code" \
  "the aggregate exited with $rc_crash_upgrade and it has to exit with a NONZERO code - a child that CRASHED has to FAIL the runner - the output was: $(the_tail_of "$out_crash_upgrade")"

check "$( [ "$failed_crash_upgrade" = "1" ] && echo yes || echo no )" \
  "the case UPGRADE CRASH prints exactly one RESULT: FAIL" \
  "the aggregate printed $failed_crash_upgrade line(s) with RESULT: FAIL and it has to print exactly one - the output was: $(the_tail_of "$out_crash_upgrade")"

check "$( [ "$passed_crash_upgrade" = "0" ] && echo yes || echo no )" \
  "the case UPGRADE CRASH prints NO RESULT: PASS" \
  "the aggregate printed $passed_crash_upgrade line(s) with RESULT: PASS and it has to print NONE - a suite that crashed may not PASS - the output was: $(the_tail_of "$out_crash_upgrade")"

check "$( [ "${failed_count_crash_upgrade:-0}" = "1" ] && echo yes || echo no )" \
  "the case UPGRADE CRASH counts the status of the child as ONE failure" \
  "the summary of the aggregate is [$summary_crash_upgrade] and it has to count exactly ONE failure - the status of the child that crashed - the output was: $(the_tail_of "$out_crash_upgrade")"

check "$( [ "$upgrade_lines_crash_upgrade" = "$UPGRADE_PLAN" ] && echo yes || echo no )" \
  "the case UPGRADE CRASH still prints the $UPGRADE_PLAN results of the child that crashed" \
  "the aggregate printed $upgrade_lines_crash_upgrade result(s) of the upgrade child and it has to print $UPGRADE_PLAN - the output of a child is printed even when the child crashes - the output was: $(the_tail_of "$out_crash_upgrade")"

# ---------------------------------------------------------------------------
# THE CASE BOTH CRASH - the two children crash together
#
#   The two statuses are TWO failures and not one: the runner counts every
#   status that is not zero.
# ---------------------------------------------------------------------------
root_crash_both="$(make_sandbox crash_both 70 crash)"
out_crash_both="$root_crash_both/aggregate.out"

rc_crash_both="$(run_sandbox "$root_crash_both" "$out_crash_both")"

summary_crash_both="$(the_summary_of "$out_crash_both")"
failed_count_crash_both="$(the_failed_of "$summary_crash_both")"
passed_crash_both="$(the_count "$out_crash_both" '^RESULT: PASS$')"
failed_crash_both="$(the_count "$out_crash_both" '^RESULT: FAIL$')"

check "$( [ "$rc_crash_both" != "0" ] && echo yes || echo no )" \
  "the case BOTH CRASH exits the aggregate with a NONZERO code" \
  "the aggregate exited with $rc_crash_both and it has to exit with a NONZERO code - the output was: $(the_tail_of "$out_crash_both")"

check "$( [ "$failed_crash_both" = "1" ] && [ "$passed_crash_both" = "0" ] \
        && echo yes || echo no )" \
  "the case BOTH CRASH prints one RESULT: FAIL and NO RESULT: PASS" \
  "the aggregate printed $failed_crash_both line(s) with RESULT: FAIL and $passed_crash_both with RESULT: PASS - it has to print one FAIL and no PASS - the output was: $(the_tail_of "$out_crash_both")"

check "$( [ "${failed_count_crash_both:-0}" = "2" ] && echo yes || echo no )" \
  "the case BOTH CRASH counts the two statuses as TWO failures" \
  "the summary of the aggregate is [$summary_crash_both] and it has to count exactly TWO failures - the two statuses are two failures and not one - the output was: $(the_tail_of "$out_crash_both")"

# ---------------------------------------------------------------------------
# THE REAL SCRIPTS WERE NOT TOUCHED
# ---------------------------------------------------------------------------
checksum_after_runner="$(the_checksum_of "$RUNNER")"
checksum_after_race="$(the_checksum_of "$RACE")"
checksum_after_upgrade="$(the_checksum_of "$UPGRADE")"

if [ "$checksum_before_runner" = "$checksum_after_runner" ] \
   && [ "$checksum_before_race" = "$checksum_after_race" ] \
   && [ "$checksum_before_upgrade" = "$checksum_after_upgrade" ]; then
  check yes "the three real scripts were not changed by the cases"
else
  check no "the three real scripts were not changed by the cases" \
    "the checksums before the cases were [$checksum_before_runner] [$checksum_before_race] [$checksum_before_upgrade] and after them they are [$checksum_after_runner] [$checksum_after_race] [$checksum_after_upgrade]"
fi

# no real script may carry a switch that forces a failure
switch_hits=0
for f in "$RUNNER" "$RACE" "$UPGRADE"; do
  hits="$(the_count "$f" "$SANDBOX_MARKER")"
  hits=$((hits + $(the_count "$f" 'FORCE_FAIL')))
  switch_hits=$((switch_hits + hits))
done

check "$( [ "$switch_hits" = "0" ] && echo yes || echo no )" \
  "no real script carries a switch that forces a failure" \
  "the three real scripts hold $switch_hits occurrence(s) of a switch of the sandbox or of a forced failure - the failure has to come from the children of the sandbox and from nowhere else"

# ---------------------------------------------------------------------------
# the temporary directory of the cases is gone
# ---------------------------------------------------------------------------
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
  echo "RESULT: PASS"
  exit 0
fi
echo "SUMMARY: planned=$plan_count passed=$ok_count failed=$((plan_count - ok_count))"
echo "RESULT: FAIL"
exit 1
