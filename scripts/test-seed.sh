#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# scripts/test-seed.sh - the IDEMPOTENCY of the seed of the browser tests
#
# WHAT IT DOES
#   1. drops and creates the database `tms_seed_test`
#   2. applies the LOCAL ONLY supabase stubs (supabase/local/*.sql)
#   3. applies every migration in supabase/migrations/*.sql in filename order
#      - exactly like scripts/test.sh does it
#   4. applies web/e2e/seed.sql TWICE
#   5. checks that the seed TOPS UP and does not DOUBLE
#   6. marks ONE 'E2E deliver' load delivered, applies the seed a THIRD time
#      and checks that there is again exactly ONE ACTIVE 'E2E deliver' load
#   7. drops the database and leaves nothing behind
#
# THE SEED MUST BE IDEMPOTENT
#   The seed of the browser tests may be applied again and again: it has to
#   bring the database into the state that the browser tests need, and it
#   must not make a second customer, a second truck or a second load of every
#   scenario.  A load that was delivered by a test stays delivered.
#
# THE OUTPUT
#   A line "ok N - ..." or "not ok N - ..." for every check, and at the end
#   "SUMMARY: planned=X passed=Y failed=Z".  The script exits 1 unless every
#   check passed.
#
# IT IS NOT PART OF scripts/test.sh - the runner of the database tests keeps
# its own plan.
#
# Usage:  scripts/test-seed.sh        (run from anywhere; it cd's to the repo root)
# ---------------------------------------------------------------------------
set -u

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

PGHOST="${PGHOST:-/tmp}"
PGPORT="${PGPORT:-54329}"
PGUSER="${PGUSER:-postgres}"
PGDATABASE="tms_seed_test"

export PGHOST PGPORT PGUSER

PSQL=(psql -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -v ON_ERROR_STOP=1 -q -X)

planned=12
passed=0
failed=0
number=0

echo "== the idempotency of the seed of the browser tests =="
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

# --- 2. the local only stubs ------------------------------------------------
echo
echo "-- applying supabase/local/*.sql"
shopt -s nullglob
stubs=( supabase/local/*.sql )
for s in "${stubs[@]}"; do
  echo "-- stub: $s"
  "${PSQL[@]}" -d "$PGDATABASE" -f "$s"
done

# --- 3. the migrations ------------------------------------------------------
echo
echo "-- applying migrations from supabase/migrations/"
migrations=( supabase/migrations/*.sql )
for m in "${migrations[@]}"; do
  echo "-- migration: $m"
  "${PSQL[@]}" -d "$PGDATABASE" -f "$m"
done

# --- 4. the seed, twice -----------------------------------------------------
echo
echo "-- applying web/e2e/seed.sql (the first time)"
"${PSQL[@]}" -d "$PGDATABASE" -f web/e2e/seed.sql

echo
echo "-- applying web/e2e/seed.sql (the second time - the seed must top up)"
"${PSQL[@]}" -d "$PGDATABASE" -f web/e2e/seed.sql

# --- the checks -------------------------------------------------------------

# check_number <what> <expected> <actual>
check_number() {
  number=$((number + 1))
  if [ "$2" = "$3" ]; then
    passed=$((passed + 1))
    echo "ok $number - $1"
  else
    failed=$((failed + 1))
    echo "not ok $number - $1 (expected $2, got $3)"
  fi
}

# the number of the rows of a query
count_of() {
  "${PSQL[@]}" -At -d "$PGDATABASE" -c "$1" | tr -d '[:space:]'
}

echo
echo "-- the checks after the second apply"

check_number "there is exactly one customer 'E2E Test Customer'" "1" \
  "$(count_of "select count(*) from public.customers where name = 'E2E Test Customer'")"

check_number "there is exactly one transporter 'E2E Test Transporter'" "1" \
  "$(count_of "select count(*) from public.transporters where name = 'E2E Test Transporter'")"

check_number "there are exactly two trucks (E2E-GOOD-01 and E2E-LOW-01)" "2" \
  "$(count_of "select count(*) from public.transporter_vehicles where registration in ('E2E-GOOD-01', 'E2E-LOW-01')")"

for notes in 'E2E deliver' 'E2E cancel' 'E2E git-block' 'E2E leg-deliver' \
             'E2E leg-cancel' 'E2E detail-deliver' 'E2E detail-cancel' \
             'E2E mgmt-deliver'; do
  check_number "there is exactly one active load '$notes' and all of its legs are active" "1" \
    "$(count_of "select count(*) from public.loads l where l.notes = '$notes' and l.status = 'active' and exists (select 1 from public.legs g where g.load_id = l.id) and not exists (select 1 from public.legs g where g.load_id = l.id and g.status <> 'active')")"
done

# --- 5. a delivered load and the third apply --------------------------------
echo
echo "-- marking one 'E2E deliver' load delivered"
"${PSQL[@]}" -d "$PGDATABASE" -c \
  "update public.loads set status = 'delivered' where id = (select id from public.loads where notes = 'E2E deliver' and status = 'active' order by created_at desc limit 1)"

echo
echo "-- applying web/e2e/seed.sql (the third time - the seed must top up)"
"${PSQL[@]}" -d "$PGDATABASE" -f web/e2e/seed.sql

echo
echo "-- the checks after the third apply"

check_number "there is again exactly one ACTIVE 'E2E deliver' load" "1" \
  "$(count_of "select count(*) from public.loads where notes = 'E2E deliver' and status = 'active'")"

# --- 6. the database goes away ----------------------------------------------
echo
echo "-- dropping database $PGDATABASE"
dropdb --if-exists --force -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" "$PGDATABASE" >/dev/null 2>&1

# --- the summary ------------------------------------------------------------
echo
echo "SUMMARY: planned=$planned passed=$passed failed=$failed"
if [ "$passed" -eq "$planned" ] && [ "$failed" -eq 0 ]; then
  echo "RESULT: PASS"
  exit 0
fi
echo "RESULT: FAIL"
exit 1
