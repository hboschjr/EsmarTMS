#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# scripts/test-seed.sh - the IDEMPOTENCY of the seed of the browser tests
#
# WHAT IT DOES - TWO SCENARIOS
#
#   SCENARIO 1 - a fresh database
#     1. drops and creates the database `tms_seed_test`
#     2. applies the LOCAL ONLY supabase stubs (supabase/local/*.sql)
#     3. applies every migration in supabase/migrations/*.sql in filename order
#        - exactly like scripts/test.sh does it
#     4. applies web/e2e/seed.sql TWICE
#     5. checks that the seed TOPS UP and does not DOUBLE
#     6. marks ONE 'E2E deliver' load delivered, applies the seed a THIRD time
#        and checks that there is again exactly ONE ACTIVE 'E2E deliver' load
#
#   SCENARIO 2 - a database that ALREADY holds the rows of the OLD seed
#     7. drops and creates the database again, stubs and migrations again
#     8. inserts the rows that the OLD (non idempotent) seed had left on the
#        build database: TWO 'E2E Test Transporter' rows with the SAME name and
#        the SAME sage_code, each of them with its OWN 'E2E-GOOD-01' and its
#        OWN 'E2E-LOW-01' truck
#     9. applies web/e2e/seed.sql and checks that it SUCCEEDS, that every
#        active leg of a scenario has a truck of the transporter of that leg
#        and that every scenario has exactly ONE active load whose legs are
#        all active
#    10. applies web/e2e/seed.sql a SECOND time and checks that NOTHING
#        doubled
#
# WHY THE SECOND SCENARIO
#   The seed of the browser tests runs on the build database, and that
#   database already holds the rows of the OLD seed: the old seed was not
#   idempotent and it left SEVERAL 'E2E Test Transporter' rows behind, each
#   of them with its own E2E-GOOD-01 and E2E-LOW-01 truck.  The seed looks
#   the trucks up by their REGISTRATION only, so it may take the truck of
#   ANOTHER transporter and the guard of the leg refuses the leg:
#
#     ERROR:  P0001: the vehicle does not belong to the transporter of the leg
#     CONTEXT:  PL/pgSQL function private.legs_guard() line 42 at RAISE
#
#   The ids of the rows of the second scenario are FIXED and they are chosen
#   so that the transporter with the LOWEST id and the trucks with the
#   LOWEST ids belong to DIFFERENT transporters - the case that broke.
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
#   check passed.  The ERROR of a seed that does not apply is printed as it
#   is: the reason of the failure belongs in the report.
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

planned=29
passed=0
failed=0
number=0

# the scenarios of the browser tests: the notes of the loads of the seed
SCENARIOS=('E2E deliver' 'E2E cancel' 'E2E git-block' 'E2E leg-deliver'
           'E2E leg-cancel' 'E2E detail-deliver' 'E2E detail-cancel'
           'E2E mgmt-deliver')

echo "== the idempotency of the seed of the browser tests =="
echo "repo:      $REPO_ROOT"
echo "database:  $PGDATABASE @ $PGHOST:$PGPORT (user $PGUSER)"

# --- the helpers ------------------------------------------------------------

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

# build_database - a fresh database with the stubs and with the migrations
build_database() {
  echo
  echo "-- recreating database $PGDATABASE"
  dropdb --if-exists --force -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" "$PGDATABASE" >/dev/null 2>&1
  if ! createdb -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" "$PGDATABASE"; then
    echo "RESULT: FAIL (cannot create database $PGDATABASE)"
    exit 1
  fi

  echo
  echo "-- applying supabase/local/*.sql"
  shopt -s nullglob
  local stubs=( supabase/local/*.sql )
  local s
  for s in "${stubs[@]}"; do
    echo "-- stub: $s"
    "${PSQL[@]}" -d "$PGDATABASE" -f "$s"
  done

  echo
  echo "-- applying migrations from supabase/migrations/"
  local migrations=( supabase/migrations/*.sql )
  local m
  for m in "${migrations[@]}"; do
    echo "-- migration: $m"
    "${PSQL[@]}" -d "$PGDATABASE" -f "$m"
  done
}

# apply_seed <label> - the seed of the browser tests; the ERROR of a seed that
# does not apply is printed as it is: the reason belongs in the report
#
# A SEED THAT DOES NOT APPLY IS A FAILURE OF THE PLAN - the exit status of the
# apply is checked here and the plan grows with the failure, so that the
# summary tells the truth about what was checked.  A scenario whose seed does
# not apply may never be reported as a success.
apply_seed() {
  local label="$1"
  local err
  err="$(mktemp)"
  local status=0
  "${PSQL[@]}" -d "$PGDATABASE" -f web/e2e/seed.sql >/dev/null 2>"$err" || status=$?
  if [ "$status" -ne 0 ]; then
    echo
    echo "!! the seed did NOT apply ($label):"
    sed 's/^/   /' "$err"

    number=$((number + 1))
    planned=$((planned + 1))
    failed=$((failed + 1))
    echo "not ok $number - the seed applies ($label)"
  fi
  rm -f "$err"
  return $status
}

# the notes of the scenarios as a SQL list
SCENARIO_NOTES_SQL="'E2E deliver', 'E2E cancel', 'E2E git-block', 'E2E leg-deliver', 'E2E leg-cancel', 'E2E detail-deliver', 'E2E detail-cancel', 'E2E mgmt-deliver'"

# ===========================================================================
# SCENARIO 1 - a fresh database
# ===========================================================================

build_database

# --- the seed, twice -----------------------------------------------------
#
# The exit status of every apply is checked by apply_seed itself: a seed that
# does not apply is a FAILURE of the plan, the plan grows with it and the
# summary says so.  The scenario may never be reported as a success when one
# of its applies failed - not even when the checks below happen to pass.

echo
echo "-- applying web/e2e/seed.sql (the first time)"
apply_seed "the first apply on a fresh database"

echo
echo "-- applying web/e2e/seed.sql (the second time - the seed must top up)"
apply_seed "the second apply on a fresh database"

# --- the checks ----------------------------------------------------------

echo
echo "-- the checks after the second apply"

check_number "there is exactly one customer 'E2E Test Customer'" "1" \
  "$(count_of "select count(*) from public.customers where name = 'E2E Test Customer'")"

check_number "there is exactly one transporter 'E2E Test Transporter'" "1" \
  "$(count_of "select count(*) from public.transporters where name = 'E2E Test Transporter'")"

check_number "there are exactly two trucks (E2E-GOOD-01 and E2E-LOW-01)" "2" \
  "$(count_of "select count(*) from public.transporter_vehicles where registration in ('E2E-GOOD-01', 'E2E-LOW-01')")"

for notes in "${SCENARIOS[@]}"; do
  check_number "there is exactly one active load '$notes' and all of its legs are active" "1" \
    "$(count_of "select count(*) from public.loads l where l.notes = '$notes' and l.status = 'active' and exists (select 1 from public.legs g where g.load_id = l.id) and not exists (select 1 from public.legs g where g.load_id = l.id and g.status <> 'active')")"
done

# --- a delivered load and the third apply --------------------------------
echo
echo "-- marking one 'E2E deliver' load delivered"
"${PSQL[@]}" -d "$PGDATABASE" -c \
  "update public.loads set status = 'delivered' where id = (select id from public.loads where notes = 'E2E deliver' and status = 'active' order by created_at desc limit 1)"

echo
echo "-- applying web/e2e/seed.sql (the third time - the seed must top up)"
apply_seed "the third apply on a fresh database"

echo
echo "-- the checks after the third apply"

check_number "there is again exactly one ACTIVE 'E2E deliver' load" "1" \
  "$(count_of "select count(*) from public.loads where notes = 'E2E deliver' and status = 'active'")"

# ===========================================================================
# SCENARIO 2 - a database that ALREADY holds the rows of the OLD seed
#
# The build database holds what the OLD (non idempotent) seed left behind:
# SEVERAL 'E2E Test Transporter' rows with the SAME name and the SAME
# sage_code, each of them with its OWN E2E-GOOD-01 and its OWN E2E-LOW-01
# truck.
#
# The ids below are FIXED and they are chosen so that the transporter with
# the LOWEST id and the trucks with the LOWEST ids belong to DIFFERENT
# transporters:
#
#   transporter 0a000000-...-0001   the LOWEST transporter id
#   transporter 0b000000-...-0001
#   truck      01000000-...-0001   E2E-GOOD-01 of the transporter 0b000000
#   truck      02000000-...-0001   E2E-LOW-01  of the transporter 0b000000
#   truck      03000000-...-0001   E2E-GOOD-01 of the transporter 0a000000
#   truck      04000000-...-0001   E2E-LOW-01  of the transporter 0a000000
#
# A seed that looks the trucks up by their registration ALONE takes the
# truck 01000000 - the truck of the OTHER transporter - and the guard of the
# leg refuses the leg with
# 'the vehicle does not belong to the transporter of the leg'.
# ===========================================================================

build_database

echo
echo "-- inserting the rows that the OLD seed left on the build database"
"${PSQL[@]}" -d "$PGDATABASE" <<'OLD_SEED_ROWS'
begin;

insert into public.customers (id, name, sage_code, sage_name)
values ('0c000000-0000-4000-8000-000000000001',
        'E2E Test Customer', 'E2E-CUST-001', 'E2E Test Customer');

insert into public.transporters (id, name, sage_code, sage_name, status)
values ('0a000000-0000-4000-8000-000000000001',
        'E2E Test Transporter', 'E2E-TR-001', 'E2E Test Transporter', 'approved'),
       ('0b000000-0000-4000-8000-000000000001',
        'E2E Test Transporter', 'E2E-TR-001', 'E2E Test Transporter', 'approved');

insert into public.transporter_vehicles
  (id, transporter_id, registration, git_policy_number, git_insurer,
   git_cover_limit_zar, git_expiry, driver_licence_expiry)
values ('01000000-0000-4000-8000-000000000001',
        '0b000000-0000-4000-8000-000000000001',
        'E2E-GOOD-01', 'E2E-GIT-GOOD-001', 'E2E Test Insurer',
        500000.00, current_date + 365, current_date + 900),
       ('02000000-0000-4000-8000-000000000001',
        '0b000000-0000-4000-8000-000000000001',
        'E2E-LOW-01', 'E2E-GIT-LOW-001', 'E2E Test Insurer',
        1000.00, current_date + 365, current_date + 900),
       ('03000000-0000-4000-8000-000000000001',
        '0a000000-0000-4000-8000-000000000001',
        'E2E-GOOD-01', 'E2E-GIT-GOOD-001', 'E2E Test Insurer',
        500000.00, current_date + 365, current_date + 900),
       ('04000000-0000-4000-8000-000000000001',
        '0a000000-0000-4000-8000-000000000001',
        'E2E-LOW-01', 'E2E-GIT-LOW-001', 'E2E Test Insurer',
        1000.00, current_date + 365, current_date + 900);

commit;
OLD_SEED_ROWS

echo
echo "-- applying web/e2e/seed.sql on the database of the OLD seed"
seed_status=0
apply_seed "the first apply on the database of the old seed" || seed_status=$?

echo
echo "-- the checks after the first apply on the database of the old seed"

check_number "the seed applies on a database that holds the rows of the old seed" "0" \
  "$seed_status"

check_number "no active leg of a scenario has a truck of another transporter" "0" \
  "$(count_of "select count(*) from public.legs g join public.loads l on l.id = g.load_id where l.notes in ($SCENARIO_NOTES_SQL) and g.status = 'active' and g.vehicle_id is not null and not exists (select 1 from public.transporter_vehicles v where v.id = g.vehicle_id and v.transporter_id = g.transporter_id)")"

for notes in "${SCENARIOS[@]}"; do
  check_number "there is exactly one active load '$notes' and all of its legs are active" "1" \
    "$(count_of "select count(*) from public.loads l where l.notes = '$notes' and l.status = 'active' and exists (select 1 from public.legs g where g.load_id = l.id) and not exists (select 1 from public.legs g where g.load_id = l.id and g.status <> 'active')")"
done

check_number "the seed did not make a third 'E2E Test Transporter'" "2" \
  "$(count_of "select count(*) from public.transporters where name = 'E2E Test Transporter'")"

check_number "every 'E2E Test Transporter' has its own E2E-GOOD-01 and E2E-LOW-01 truck" "2" \
  "$(count_of "select count(*) from public.transporters t where t.name = 'E2E Test Transporter' and exists (select 1 from public.transporter_vehicles v where v.transporter_id = t.id and v.registration = 'E2E-GOOD-01') and exists (select 1 from public.transporter_vehicles v where v.transporter_id = t.id and v.registration = 'E2E-LOW-01')")"

check_number "the seed did not make a second customer 'E2E Test Customer'" "1" \
  "$(count_of "select count(*) from public.customers where name = 'E2E Test Customer'")"

# --- the seed, a second time ---------------------------------------------
echo
echo "-- applying web/e2e/seed.sql (the second time on the database of the old seed - the seed must top up)"
seed_status=0
apply_seed "the second apply on the database of the old seed" || seed_status=$?

echo
echo "-- the checks after the second apply on the database of the old seed"

check_number "the seed applies a second time on the database of the old seed" "0" \
  "$seed_status"

check_number "the second apply did not double the loads of the scenarios" "8" \
  "$(count_of "select count(*) from public.loads l where l.notes in ($SCENARIO_NOTES_SQL) and l.status = 'active'")"

check_number "the second apply did not double the trucks" "4" \
  "$(count_of "select count(*) from public.transporter_vehicles where registration in ('E2E-GOOD-01', 'E2E-LOW-01')")"

check_number "the second apply did not double the customer" "1" \
  "$(count_of "select count(*) from public.customers where name = 'E2E Test Customer'")"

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
