#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# scripts/test.sh - PR1 database test runner
#
#   1. drops and recreates the database `tms_test`
#   2. applies the LOCAL ONLY supabase stubs
#      (supabase/local/00_supabase_stub.sql and, since PR3,
#       supabase/local/01_storage_stub.sql - the storage schema of the
#       platform NEVER comes from a migration)
#   3. applies every migration in supabase/migrations/*.sql in filename order
#   4. runs every tests/[0-9]*.sql file (each file runs in its own transaction)
#   5. runs tests/concurrency.sh
#
# Every test file declares its planned number of assertions in its first line:
#   -- plan: 12
# tests/concurrency.sh declares the same thing in a "# plan: N" line.
# The runner counts the result lines that start with "ok " and "not ok ".  Any
# planned test that did not print a result counts as failed.
#
# Output ends with
#   SUMMARY: planned=X passed=Y failed=Z
# and the script exits 1 unless passed == planned and failed == 0.
#
# Usage:  scripts/test.sh        (run from anywhere; it cd's to the repo root)
# ---------------------------------------------------------------------------
set -u

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

PGHOST="${PGHOST:-/tmp}"
PGPORT="${PGPORT:-54329}"
PGUSER="${PGUSER:-postgres}"
PGDATABASE="${PGDATABASE:-tms_test}"

export PGHOST PGPORT PGUSER PGDATABASE

PSQL=(psql -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -v ON_ERROR_STOP=0 -q -X)

echo "== PR1 test runner =="
echo "repo:      $REPO_ROOT"
echo "database:  $PGDATABASE @ $PGHOST:$PGPORT (user $PGUSER)"

# --- 1. fresh database ------------------------------------------------------
echo
echo "-- recreating database $PGDATABASE"
dropdb --if-exists --force -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" "$PGDATABASE" >/dev/null 2>&1
if ! createdb -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" "$PGDATABASE"; then
  echo "RESULT: FAIL (cannot create database $PGDATABASE)"
  exit 1
fi

# --- 2. local only supabase stub -------------------------------------------
echo
echo "-- applying supabase/local/00_supabase_stub.sql"
"${PSQL[@]}" -d "$PGDATABASE" -f supabase/local/00_supabase_stub.sql

# --- 2b. local only storage stub -------------------------------------------
#
# Plain PostgreSQL has no storage schema.  The stub is LOCAL ONLY and it is
# applied here, BEFORE the migrations - a migration that creates the storage
# schema would be wrong on a real Supabase project.
echo
echo "-- applying supabase/local/01_storage_stub.sql"
"${PSQL[@]}" -d "$PGDATABASE" -f supabase/local/01_storage_stub.sql

# --- 3. migrations ----------------------------------------------------------
echo
echo "-- applying migrations from supabase/migrations/"
shopt -s nullglob
# bash expands the glob in alphabetical (filename) order
migrations=( supabase/migrations/*.sql )
if [ ${#migrations[@]} -eq 0 ]; then
  echo "   (no migrations yet)"
else
  for m in "${migrations[@]}"; do
    echo "-- migration: $m"
    "${PSQL[@]}" -d "$PGDATABASE" -f "$m"
  done
fi

# --- 4. test files ----------------------------------------------------------
total_planned=0
total_ok=0
total_failed=0

echo
echo "-- running test files"
for f in tests/[0-9]*.sql; do
  [ -e "$f" ] || continue
  plan="$(head -n 1 "$f" | sed -n 's/^--[[:space:]]*plan:[[:space:]]*\([0-9][0-9]*\).*/\1/p')"
  [ -n "$plan" ] || plan=0
  echo
  echo "-- test file: $f (plan $plan)"
  out="$("${PSQL[@]}" -At -d "$PGDATABASE" -f "$f" 2>&1)"
  printf '%s\n' "$out"
  ok="$(printf '%s\n' "$out" | grep -c '^ok ' || true)"
  nok="$(printf '%s\n' "$out" | grep -c '^not ok ' || true)"
  got=$((ok + nok))
  missing=0
  if [ "$got" -lt "$plan" ]; then
    missing=$((plan - got))
  fi
  total_planned=$((total_planned + plan))
  total_ok=$((total_ok + ok))
  total_failed=$((total_failed + nok + missing))
  echo "--   ok=$ok notok=$nok missing=$missing"
done

# --- 5. concurrency ---------------------------------------------------------
#
# The counts of the result lines are NOT the whole contract: the status the
# child ended with is part of it too.  A child that printed all of its
# results and then CRASHED did not pass - and the runner says so.
echo
# the number of expected result lines is declared in tests/concurrency.sh
cplan="$(grep -m1 -E '^#[[:space:]]*plan:[[:space:]]*[0-9]+' "$REPO_ROOT/tests/concurrency.sh" \
         | sed -n 's/^#[[:space:]]*plan:[[:space:]]*\([0-9][0-9]*\).*/\1/p')"
[ -n "$cplan" ] || cplan=1
echo "-- running tests/concurrency.sh (planned $cplan)"
cout="$(bash tests/concurrency.sh 2>&1)"
crc=$?
printf '%s\n' "$cout"
cok="$(printf '%s\n' "$cout" | grep -c '^ok ' || true)"
cnok="$(printf '%s\n' "$cout" | grep -c '^not ok ' || true)"
cgot=$((cok + cnok))
cmissing=0
if [ "$cgot" -lt "$cplan" ]; then
  cmissing=$((cplan - cgot))
fi
total_planned=$((total_planned + cplan))
total_ok=$((total_ok + cok))
total_failed=$((total_failed + cnok + cmissing))

# THE STATUS OF THE CHILD IS PART OF THE PLAN
#   The counts of the result lines are not the whole contract: the status the
#   child ended with is part of it too.  A child that CRASHED after it printed
#   all of its results did not pass - the results that were printed before the
#   crash do not prove that the race passed.  The status is NOT counted as a
#   result line: the line below does not start with "ok " nor with "not ok "
#   and the counts of the results stay exactly what they are.
if [ "$crc" -ne 0 ]; then
  echo "not counted - tests/concurrency.sh exited with status $crc after its results"
  total_failed=$((total_failed + 1))
fi

# --- 6 - the UPGRADE test ----------------------------------------------------
#
# The status of the upgrade child is part of the plan on its own and
# INDEPENDENTLY of the status of the race child.
#
# The upgrade test builds its OWN scratch databases (FIVE of them: the legacy
# upgrade, the staged upgrade of the round 5, the clean upgrade, the expected
# abort and the fresh install), applies the nine PR1/PR2 migrations, the seed
# and a load that was delivered before PR3, and only then every migration
# that is not one of the nine (the migrations of PR3, the clean-up PR 1, BE-1,
# the clean-up PR 2 and the clean-up PR 3 - the glob of the directory is the
# list).  It drops its own databases at the end and never touches the database
# of the runner.
echo
# the number of expected result lines is declared in tests/upgrade.sh
uplan="$(grep -m1 -E '^#[[:space:]]*plan:[[:space:]]*[0-9]+' "$REPO_ROOT/tests/upgrade.sh" \
         | sed -n 's/^#[[:space:]]*plan:[[:space:]]*\([0-9][0-9]*\).*/\1/p')"
[ -n "$uplan" ] || uplan=1
echo "-- running tests/upgrade.sh (planned $uplan)"
uout="$(bash tests/upgrade.sh 2>&1)"
urc=$?
printf '%s\n' "$uout"
uok="$(printf '%s\n' "$uout" | grep -c '^ok ' || true)"
unok="$(printf '%s\n' "$uout" | grep -c '^not ok ' || true)"
ugot=$((uok + unok))
umissing=0
if [ "$ugot" -lt "$uplan" ]; then
  umissing=$((uplan - ugot))
fi
total_planned=$((total_planned + uplan))
total_ok=$((total_ok + uok))
total_failed=$((total_failed + unok + umissing))

# THE STATUS OF THE CHILD IS PART OF THE PLAN
#   The same contract as the race child above and INDEPENDENTLY of it: the
#   status of the upgrade child is part of the plan on its own.  The line
#   below is not a result line - it does not start with "ok " nor with
#   "not ok " - so the counts of the results stay exactly what they are.
if [ "$urc" -ne 0 ]; then
  echo "not counted - tests/upgrade.sh exited with status $urc after its results"
  total_failed=$((total_failed + 1))
fi

# --- summary ----------------------------------------------------------------
echo
echo "SUMMARY: planned=$total_planned passed=$total_ok failed=$total_failed"
if [ "$total_ok" -eq "$total_planned" ] && [ "$total_failed" -eq 0 ]; then
  echo "RESULT: PASS"
  exit 0
fi
echo "RESULT: FAIL"
exit 1
