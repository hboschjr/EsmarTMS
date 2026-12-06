#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# scripts/test-seed.sh - the IDEMPOTENCY of the seed of the browser tests
#
# WHAT IT DOES - THREE PHASES ON A SCRATCH DATABASE
#
#   The seed carries MANY data scenarios - the loads of the closing of UI-1,
#   the loads of UI-2A, the load of the money of UI-2B, the over-cover ML and
#   the closed LC of UI-3, the closed LEG of UI-4, the customer of UI-4b, the
#   transporter of UI-5, the compliance document of UI-6 and the DRAFT
#   transporters of the approvals of UI-7 - and the script proves the
#   IDEMPOTENCY of EVERY one of them in the three phases below.
#
#   PHASE 1 - a fresh database
#     1. drops and creates the database `tms_seed_test`
#     2. applies the LOCAL ONLY supabase stubs (supabase/local/*.sql)
#     3. applies every migration in supabase/migrations/*.sql in filename order
#        - exactly like scripts/test.sh does it
#     4. applies web/e2e/seed.sql TWICE
#     5. checks that the seed TOPS UP and does not DOUBLE
#     6. marks ONE 'E2E deliver' load delivered, applies the seed a THIRD time
#        and checks that there is again exactly ONE ACTIVE 'E2E deliver' load
#
#   PHASE 2 - a database that ALREADY holds the rows of the OLD seed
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
#   PHASE 3 - the fixtures that AGE
#    11. drops and creates the database again, stubs and migrations again
#    12. chooses a zone whose day is guaranteed to be ANOTHER day than the day
#        of Johannesburg, asserts that precondition and applies
#        web/e2e/seed.sql in a session of that zone, then AGES the fixtures of
#        the two GIT scenarios the way the server leaves them when the days
#        pass
#    13. applies web/e2e/seed.sql a SECOND time in the SAME zone and checks
#        that the dates of the scenarios hold relative to TODAY, that the
#        refusals of the GIT are the ones that the scenarios promise and that
#        no row went away
#
# WHY THE SECOND PHASE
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

planned=211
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

# the truth of a question about the database - 't' or 'f'
is_of() {
  count_of "select case when ($1) then 't' else 'f' end"
}

# the refusal of an activation - the message that the database gives
#
# The activation of a load that the database refuses changes NOTHING: the
# statement is rolled back and the load stays a draft.  The message of the
# refusal is the first line of the error of PostgreSQL, without its
# 'ERROR:  ' prefix.
refusal_of() {
  local notes="$1"
  local err
  err="$(mktemp)"
  "${PSQL[@]}" -d "$PGDATABASE" \
    -c "update public.loads set status = 'active' where notes = '$notes'" \
    >/dev/null 2>"$err"
  head -1 "$err" | sed 's/^ERROR:  //'
  rm -f "$err"
}

# the refusal of a DELIVERY - the message that the database gives
#
# The delivery of a load that the database refuses changes NOTHING: the
# statement is rolled back and the load stays active.  The message of the
# refusal is the first line of the error of PostgreSQL, without its
# 'ERROR:  ' prefix.
delivery_refusal_of() {
  local notes="$1"
  local err
  err="$(mktemp)"
  "${PSQL[@]}" -d "$PGDATABASE" \
    -c "update public.loads set status = 'delivered' where notes = '$notes'" \
    >/dev/null 2>"$err"
  head -1 "$err" | sed 's/^ERROR:  //'
  rm -f "$err"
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

# apply_seed <label> [the zone of the session] - the seed of the browser
# tests; the ERROR of a seed that does not apply is printed as it is: the
# reason belongs in the report
#
# A SEED THAT DOES NOT APPLY IS A FAILURE OF THE PLAN - the exit status of the
# apply is checked here and the plan grows with the failure, so that the
# summary tells the truth about what was checked.  A scenario whose seed does
# not apply may never be reported as a success.
#
# THE ZONE OF THE SESSION
#   The seed reads current_date - the day of the SESSION of the database - and
#   a phase may apply it in a session whose zone is NOT the zone of the
#   server.  The zone is given to the psql client as a SESSION option
#   (PGOPTIONS) and it is never a parameter of the seed: the seed of the
#   browser tests stays the seed of the browser tests.
apply_seed() {
  local label="$1"
  local zone="${2:-}"
  local err
  err="$(mktemp)"
  local status=0
  if [ -n "$zone" ]; then
    PGOPTIONS="-c timezone=$zone" "${PSQL[@]}" -d "$PGDATABASE" -f web/e2e/seed.sql >/dev/null 2>"$err" || status=$?
  else
    "${PSQL[@]}" -d "$PGDATABASE" -f web/e2e/seed.sql >/dev/null 2>"$err" || status=$?
  fi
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

# THE ZONE OF THE SESSION OF THE SEED
#
# WHY A ZONE AT ALL
#   The seed writes the expiry of the low-cover truck of UI-3 with
#   current_date - the day of the SESSION of the database - while the key of
#   the truck is the day of Johannesburg.  The two days are the same for the
#   whole of the day, except for the two hours around the midnight of
#   Johannesburg, and a suite that only ever runs in the afternoon would
#   never see the difference.
#
# THE ZONE THAT IS CHOSEN
#   The zone is chosen so that the day of the session is guaranteed to be
#   ANOTHER day than the day of Johannesburg:
#
#     - before noon in Johannesburg: the zone of UTC-12 ('Etc/GMT+12'), whose
#       day is the day BEFORE the day of Johannesburg;
#     - from noon in Johannesburg: the zone of UTC+14
#       ('Pacific/Kiritimati'), whose day is the day AFTER the day of
#       Johannesburg.
#
#   The choice is made from the CURRENT timestamp of the database - the hour
#   of Johannesburg - and the precondition is ASSERTED before the seed runs:
#   a zone whose day is the day of Johannesburg would prove nothing.
SEED_TZ=""
choose_seed_zone() {
  local hour
  hour="$("${PSQL[@]}" -At -d "$PGDATABASE" \
    -c "select extract(hour from now() at time zone 'Africa/Johannesburg')::int" \
    | tr -d '[:space:]')"
  if [ "$hour" -lt 12 ]; then
    SEED_TZ="Etc/GMT+12"
  else
    SEED_TZ="Pacific/Kiritimati"
  fi
}

# --- the fixtures of UI-5 ----------------------------------------------------
#
# THE SCENARIO OF THE TRANSPORTER
#   A SYNTHETIC transporter - 'E2E UI5 Transporter' with the Sage code
#   'E2EUI5' - with SIX trucks of the CURRENT SET and with ONE driver.  The
#   days of the trucks hold relative to the day of Johannesburg: the truck of
#   today expires on the day of the window of the GIT and the truck of the
#   thirty-first day expires after it.
#
# THE KEY OF THE DAY
#   The trucks of the CURRENT SET carry the day of Johannesburg of NOW in
#   their REGISTRATION: 'E2E UI5 ' || the key || ' GIT TODAY'.  The key is
#   written in SQL and never in the shell, so that the check reads the day of
#   the database and not the day of the machine that runs the script.
#
# THE CURRENT SET
#   FIVE trucks that carry the key of today and ONE truck that carries no
#   expiry at all ('E2E UI5 GIT WITHOUT').  The trucks of the days that came
#   before are NOT part of the current set: they are the rows of the days that
#   are gone and the seed of today may not count them.
#
# THE REFRESH OF THE DAYS
#   The day of the truck of today is the day of Johannesburg of NOW: a seed
#   that wrote the day once would put it in the past tomorrow.  The check of
#   the day is therefore the proof that the top-up REFRESHED it.
#
# THE AUDIT TRAIL
#   The trigger private.audit_row() writes an 'UPDATE' row for EVERY update of
#   a row of the scenario - the transporter, its trucks and its driver - so a
#   scenario that was applied again and changed nothing leaves no 'UPDATE' row.
#   (The table public.transporter_drivers carries no trigger of the audit:
#   only the transporter and its trucks can be caught by it.)
#
# THE LABEL OF THE PHASE
#   Every phase says in its own words where it found the rows - a check of
#   the fixtures that does not say where it ran proves less.

# the day of Johannesburg of NOW - the key of the trucks of the CURRENT SET
UI5_TODAY_SQL="(now() at time zone 'Africa/Johannesburg')::date"

# the five registrations of the trucks of the CURRENT SET
UI5_REG_YESTERDAY_SQL="'E2E UI5 ' || (now() at time zone 'Africa/Johannesburg')::date::text || ' GIT YESTERDAY'"
UI5_REG_TODAY_SQL="'E2E UI5 ' || (now() at time zone 'Africa/Johannesburg')::date::text || ' GIT TODAY'"
UI5_REG_PLUS10_SQL="'E2E UI5 ' || (now() at time zone 'Africa/Johannesburg')::date::text || ' GIT PLUS10'"
UI5_REG_PLUS30_SQL="'E2E UI5 ' || (now() at time zone 'Africa/Johannesburg')::date::text || ' GIT PLUS30'"
UI5_REG_PLUS31_SQL="'E2E UI5 ' || (now() at time zone 'Africa/Johannesburg')::date::text || ' GIT PLUS31'"

# the six registrations of the CURRENT SET - the five of the key of today and
# the truck WITHOUT an expiry, which is the same on every day
UI5_CURRENT_SET_SQL="$UI5_REG_YESTERDAY_SQL, $UI5_REG_TODAY_SQL, $UI5_REG_PLUS10_SQL, $UI5_REG_PLUS30_SQL, $UI5_REG_PLUS31_SQL, 'E2E UI5 GIT WITHOUT'"

# THE KEY OF THE DRIVER OF THE CURRENT SET
#   The driver of the scenario carries the day of Johannesburg in its name
#   and in its licence: the seed of today writes the driver of today and the
#   seed of tomorrow writes the driver of tomorrow.  A driver whose key has
#   NO day in it would be found by a test of every day that ever ran.
UI5_DRIVER_NAME_SQL="'E2E UI5 Driver ' || (now() at time zone 'Africa/Johannesburg')::date::text"
UI5_DRIVER_LICENCE_SQL="'E2E-LIC-UI5-' || (now() at time zone 'Africa/Johannesburg')::date::text"

# the ids of the rows of the scenario 'E2E ui5 transporter' - the transporter,
# its trucks and its driver
UI5_IDS_SQL="select t.id::text from public.transporters t where t.sage_code = 'E2EUI5'
       union all
       select v.id::text from public.transporter_vehicles v join public.transporters t on t.id = v.transporter_id where t.sage_code = 'E2EUI5'
       union all
       select d.id::text from public.transporter_drivers d join public.transporters t on t.id = d.transporter_id where t.sage_code = 'E2EUI5'"

check_ui5_fixtures() {
  local where="$1"

  check_number "there is exactly one transporter 'E2E UI5 Transporter' $where" "1" \
    "$(count_of "select count(*) from public.transporters where sage_code = 'E2EUI5' and name = 'E2E UI5 Transporter'")"

  check_number "the transporter 'E2E UI5 Transporter' has exactly six trucks of the CURRENT SET $where" "6" \
    "$(count_of "select count(*) from public.transporter_vehicles v join public.transporters t on t.id = v.transporter_id where t.sage_code = 'E2EUI5' and v.registration in ($UI5_CURRENT_SET_SQL)")"

  check_number "the truck of YESTERDAY of 'E2E UI5 Transporter' holds the day before the day of Johannesburg $where" "1" \
    "$(count_of "select count(*) from public.transporter_vehicles v join public.transporters t on t.id = v.transporter_id where t.sage_code = 'E2EUI5' and v.registration = ($UI5_REG_YESTERDAY_SQL) and v.git_expiry = $UI5_TODAY_SQL - 1")"

  check_number "the truck of TODAY of 'E2E UI5 Transporter' holds the day of Johannesburg $where" "1" \
    "$(count_of "select count(*) from public.transporter_vehicles v join public.transporters t on t.id = v.transporter_id where t.sage_code = 'E2EUI5' and v.registration = ($UI5_REG_TODAY_SQL) and v.git_expiry = $UI5_TODAY_SQL")"

  check_number "the truck of the tenth day of 'E2E UI5 Transporter' holds the tenth day $where" "1" \
    "$(count_of "select count(*) from public.transporter_vehicles v join public.transporters t on t.id = v.transporter_id where t.sage_code = 'E2EUI5' and v.registration = ($UI5_REG_PLUS10_SQL) and v.git_expiry = $UI5_TODAY_SQL + 10")"

  check_number "the truck of the thirtieth day of 'E2E UI5 Transporter' holds the thirtieth day $where" "1" \
    "$(count_of "select count(*) from public.transporter_vehicles v join public.transporters t on t.id = v.transporter_id where t.sage_code = 'E2EUI5' and v.registration = ($UI5_REG_PLUS30_SQL) and v.git_expiry = $UI5_TODAY_SQL + 30")"

  check_number "the truck of the thirty-first day of 'E2E UI5 Transporter' holds the thirty-first day $where" "1" \
    "$(count_of "select count(*) from public.transporter_vehicles v join public.transporters t on t.id = v.transporter_id where t.sage_code = 'E2EUI5' and v.registration = ($UI5_REG_PLUS31_SQL) and v.git_expiry = $UI5_TODAY_SQL + 31")"

  check_number "the truck 'E2E UI5 GIT WITHOUT' of 'E2E UI5 Transporter' holds no expiry $where" "1" \
    "$(count_of "select count(*) from public.transporter_vehicles v join public.transporters t on t.id = v.transporter_id where t.sage_code = 'E2EUI5' and v.registration = 'E2E UI5 GIT WITHOUT' and v.git_expiry is null")"

  check_number "there is exactly one driver 'E2E UI5 Driver <today>' with the licence 'E2E-LIC-UI5-<today>' and the expiry of today plus 200 $where" "1" \
    "$(count_of "select count(*) from public.transporter_drivers d join public.transporters t on t.id = d.transporter_id where t.sage_code = 'E2EUI5' and d.full_name = ($UI5_DRIVER_NAME_SQL) and d.licence_number = ($UI5_DRIVER_LICENCE_SQL) and d.licence_expiry = $UI5_TODAY_SQL + 200")"

  check_number "the rows of 'E2E ui5 transporter' were not updated $where" "0" \
    "$(count_of "select count(*) from public.audit_log a where a.action = 'UPDATE' and a.record_id in ($UI5_IDS_SQL)")"
}

# the notes of the scenarios as a SQL list
SCENARIO_NOTES_SQL="'E2E deliver', 'E2E cancel', 'E2E git-block', 'E2E leg-deliver', 'E2E leg-cancel', 'E2E detail-deliver', 'E2E detail-cancel', 'E2E mgmt-deliver'"

# --- the fixtures of UI-6 ----------------------------------------------------
#
# THE SCENARIO 'E2E ui6 compliance' (web/e2e/seed.sql, block 8)
#   A SYNTHETIC transporter of its own - 'E2E UI6 Transporter' with the Sage
#   code 'E2EUI6' - with ONE truck of it, ONE driver of it and ONE
#   compliance_documents row that is METADATA ONLY.  The seed is SQL only: it
#   writes no object and no byte into storage.objects, so the document has no
#   object in the bucket and the live browser test sees 'Upload needed'.
#
# THE FIXED IDS
#   They are the ids of the seed and the live spec asserts the same ones.
UI6_TRANSPORTER='e6e00000-0000-4000-8000-000000000001'
UI6_TRUCK='e6e00000-0000-4000-8000-000000000002'
UI6_DRIVER='e6e00000-0000-4000-8000-000000000003'
UI6_DOCUMENT='e6e00000-0000-4000-8000-000000000004'
UI6_OBJECT='transporters/e6e00000-0000-4000-8000-000000000001/compliance/e6e00000-0000-4000-8000-000000000004'
UI6_IDS_SQL="'$UI6_TRANSPORTER', '$UI6_TRUCK', '$UI6_DRIVER', '$UI6_DOCUMENT'"

# the number of the rows of the scenario 'E2E ui6 compliance' - one
# transporter, one truck, one driver and one compliance document
ui6_row_count() {
  count_of "select
      (select count(*) from public.transporters t where t.id = '$UI6_TRANSPORTER')
    + (select count(*) from public.transporter_vehicles v where v.id = '$UI6_TRUCK')
    + (select count(*) from public.transporter_drivers d where d.id = '$UI6_DRIVER')
    + (select count(*) from public.compliance_documents c where c.id = '$UI6_DOCUMENT')"
}

# the counts of the rows of the OTHER scenarios: the fingerprint that the
# scenario 'E2E ui6 compliance' may never change.  The four rows of UI-6 are
# left out of it - and so are the three rows of UI-7, which are declared
# below: a scenario has no business in the fingerprint of another one.
#
# THE CHILD ROWS OF UI-5 ARE LEFT OUT OF IT AS WELL
#   The trucks of the scenario 'E2E ui5 transporter' carry the day of
#   Johannesburg of today in their registration, so the seed of a new day
#   writes five trucks that did not exist the day before.  That is the seed's
#   own promise and not a change of UI-6 or of UI-7, so the trucks and the
#   driver of the transporter with the Sage code 'E2EUI5' are left out of the
#   count - exactly as the rows of UI-6 and of UI-7 are left out of it.
other_scenario_counts() {
  count_of "select
      (select count(*) from public.loads) || '/' ||
      (select count(*) from public.legs) || '/' ||
      (select count(*) from public.customers) || '/' ||
      (select count(*) from public.transporters t where t.id <> '$UI6_TRANSPORTER' and t.id not in ($UI7_IDS_SQL)) || '/' ||
      (select count(*) from public.transporter_vehicles v
        where v.id <> '$UI6_TRUCK'
          and not exists (select 1 from public.transporters t where t.id = v.transporter_id and t.sage_code = 'E2EUI5')) || '/' ||
      (select count(*) from public.transporter_drivers d
        where d.id <> '$UI6_DRIVER'
          and not exists (select 1 from public.transporters t where t.id = d.transporter_id and t.sage_code = 'E2EUI5')) || '/' ||
      (select count(*) from public.customer_contacts) || '/' ||
      (select count(*) from public.pod_checklist_items) || '/' ||
      (select count(*) from public.compliance_documents c where c.id <> '$UI6_DOCUMENT')"
}

# the same fingerprint WITHOUT the loads and the legs of 'E2E deliver': a load
# that a test delivered makes the seed add a NEW load and a NEW leg for that
# scenario, and that is the seed's own promise - not a change of UI-6
other_scenario_counts_but_deliver() {
  count_of "select
      (select count(*) from public.loads l where l.notes <> 'E2E deliver') || '/' ||
      (select count(*) from public.legs g where g.load_id not in (select l.id from public.loads l where l.notes = 'E2E deliver')) || '/' ||
      (select count(*) from public.customers) || '/' ||
      (select count(*) from public.transporters t where t.id <> '$UI6_TRANSPORTER' and t.id not in ($UI7_IDS_SQL)) || '/' ||
      (select count(*) from public.transporter_vehicles v
        where v.id <> '$UI6_TRUCK'
          and not exists (select 1 from public.transporters t where t.id = v.transporter_id and t.sage_code = 'E2EUI5')) || '/' ||
      (select count(*) from public.transporter_drivers d
        where d.id <> '$UI6_DRIVER'
          and not exists (select 1 from public.transporters t where t.id = d.transporter_id and t.sage_code = 'E2EUI5')) || '/' ||
      (select count(*) from public.customer_contacts) || '/' ||
      (select count(*) from public.pod_checklist_items) || '/' ||
      (select count(*) from public.compliance_documents c where c.id <> '$UI6_DOCUMENT')"
}

# check_ui6_fixtures <where> - the rows of the scenario with the EXACT values
# that the seed writes
check_ui6_fixtures() {
  local where="$1"

  check_number "there is exactly one transporter 'E2E UI6 Transporter' $where" "1" \
    "$(count_of "select count(*) from public.transporters t where t.id = '$UI6_TRANSPORTER' and t.name = 'E2E UI6 Transporter' and t.sage_code = 'E2EUI6' and t.sage_name = 'E2E UI6 Transporter' and t.status = 'draft'")"

  check_number "the truck of 'E2E UI6 Transporter' is the fixed truck of the scenario $where" "1" \
    "$(count_of "select count(*) from public.transporter_vehicles v where v.id = '$UI6_TRUCK' and v.transporter_id = '$UI6_TRANSPORTER' and v.registration = 'E2E-UI6-01' and v.git_policy_number = 'E2E-GIT-UI6-001' and v.git_insurer = 'E2E UI6 Insurer' and v.git_cover_limit_zar = 500000.00 and v.git_expiry = date '2030-06-30' and v.driver_licence_expiry = date '2031-06-30'")"

  check_number "the driver of 'E2E UI6 Transporter' is the fixed driver of the scenario $where" "1" \
    "$(count_of "select count(*) from public.transporter_drivers d where d.id = '$UI6_DRIVER' and d.transporter_id = '$UI6_TRANSPORTER' and d.full_name = 'E2E UI6 Driver' and d.licence_number = 'E2E-LIC-UI6-001' and d.licence_expiry = date '2031-06-30' and d.phone = '0800000006'")"

  check_number "there is exactly one compliance document of 'E2E ui6 compliance' $where" "1" \
    "$(count_of "select count(*) from public.compliance_documents c where c.id = '$UI6_DOCUMENT'")"

  check_number "the document of 'E2E ui6 compliance' carries the exact expected values $where" "1" \
    "$(count_of "select count(*) from public.compliance_documents c where c.id = '$UI6_DOCUMENT' and c.transporter_id = '$UI6_TRANSPORTER' and c.vehicle_id is null and c.driver_id is null and c.document_type = 'GIT policy' and c.expiry_date is null and c.bucket_id = 'onboarding-documents' and c.object_name = '$UI6_OBJECT' and c.original_filename = 'e2e-ui6-metadata-only.pdf' and c.uploaded_at is not null and c.created_at is not null")"

  check_number "there is no object of the document of 'E2E ui6 compliance' in the bucket $where" "0" \
    "$(count_of "select count(*) from storage.objects o where o.bucket_id = 'onboarding-documents' and o.name = '$UI6_OBJECT'")"
}

# check_ui6_repeat <where> <rows before> <other counts before> - the seed
# applied again may neither double a row of the scenario, nor update one, nor
# insert one a second time, nor change the counts of the other scenarios.
#
# THE PROOF THAT NO ROW WAS UPDATED is the audit trail: the trigger
# private.audit_row() writes an 'UPDATE' row for EVERY update of a row, so a
# scenario that was applied again and changed nothing leaves no 'UPDATE' row.
check_ui6_repeat() {
  local where="$1"
  local rows_before="$2"
  local others_before="$3"

  check_number "the rows of 'E2E ui6 compliance' did not double $where" "$rows_before" \
    "$(ui6_row_count)"

  check_number "the rows of 'E2E ui6 compliance' were not updated $where" "0" \
    "$(count_of "select count(*) from public.audit_log a where a.record_id in ($UI6_IDS_SQL) and a.action = 'UPDATE'")"

  check_number "the rows of 'E2E ui6 compliance' were inserted exactly once $where" "4" \
    "$(count_of "select count(*) from public.audit_log a where a.record_id in ($UI6_IDS_SQL) and a.action = 'INSERT'")"

  check_number "the scenario 'E2E ui6 compliance' did not change the counts of the other scenarios $where" "$others_before" \
    "$(other_scenario_counts)"
}

# --- the fixtures of UI-7 ----------------------------------------------------
#
# THE SCENARIO 'E2E ui7 approvals' (web/e2e/seed.sql, block 9)
#   THREE SYNTHETIC DRAFT transporters of their own, with FIXED ids:
#     the transporter of the APPROVAL flow - it carries NO payment schedule,
#     the transporter with a LITERAL payment schedule,
#     the transporter with NO payment schedule at all (a missing schedule is
#     allowed and it may be confirmed).
#   The scenario has NO row of public.approval_requests: a request is a row of
#   the BUSINESS and the seed does not write one - the browser tests write
#   their own.
#
# THE PAYMENT SCHEDULE IS OPAQUE TEXT
#   The seed writes the LITERAL sentence '30 days after the invoice' and it
#   never parses it and never turns it into a number.
#
# THE FIXED IDS
#   They are the ids of the seed and the live spec asserts the same ones.
UI7_TRANSPORTER_APPROVAL='e7e00000-0000-4000-8000-000000000001'
UI7_TRANSPORTER_SCHEDULE='e7e00000-0000-4000-8000-000000000002'
UI7_TRANSPORTER_NO_SCHEDULE='e7e00000-0000-4000-8000-000000000003'
UI7_IDS_SQL="'$UI7_TRANSPORTER_APPROVAL', '$UI7_TRANSPORTER_SCHEDULE', '$UI7_TRANSPORTER_NO_SCHEDULE'"

# the payment schedule of the scenario - the literal text of the seed
UI7_SCHEDULE='30 days after the invoice'

# the number of the rows of the scenario 'E2E ui7 approvals' - the three
# transporters of the scenario
ui7_row_count() {
  count_of "select count(*) from public.transporters t where t.id in ($UI7_IDS_SQL)"
}

# check_ui7_fixtures <where> - the rows of the scenario with the EXACT values
# that the seed writes
check_ui7_fixtures() {
  local where="$1"

  check_number "there is exactly one transporter 'E2E UI7 Transporter Approval' $where" "1" \
    "$(count_of "select count(*) from public.transporters t where t.id = '$UI7_TRANSPORTER_APPROVAL' and t.name = 'E2E UI7 Transporter Approval' and t.sage_code = 'E2EUI7A' and t.sage_name = 'E2E UI7 Transporter Approval' and t.status = 'draft' and t.payment_schedule is null and t.approved_by is null and t.approved_at is null and t.payment_schedule_confirmed_by is null and t.payment_schedule_confirmed_at is null and t.created_at is not null")"

  check_number "the transporter 'E2E UI7 Transporter Schedule' holds the literal payment schedule $where" "1" \
    "$(count_of "select count(*) from public.transporters t where t.id = '$UI7_TRANSPORTER_SCHEDULE' and t.name = 'E2E UI7 Transporter Schedule' and t.sage_code = 'E2EUI7S' and t.sage_name = 'E2E UI7 Transporter Schedule' and t.status = 'draft' and t.payment_schedule = '$UI7_SCHEDULE' and t.approved_by is null and t.approved_at is null and t.payment_schedule_confirmed_by is null and t.payment_schedule_confirmed_at is null and t.created_at is not null")"

  check_number "the transporter 'E2E UI7 Transporter No Schedule' carries no payment schedule $where" "1" \
    "$(count_of "select count(*) from public.transporters t where t.id = '$UI7_TRANSPORTER_NO_SCHEDULE' and t.name = 'E2E UI7 Transporter No Schedule' and t.sage_code = 'E2EUI7N' and t.sage_name = 'E2E UI7 Transporter No Schedule' and t.status = 'draft' and t.payment_schedule is null and t.approved_by is null and t.approved_at is null and t.payment_schedule_confirmed_by is null and t.payment_schedule_confirmed_at is null and t.created_at is not null")"

  check_number "the scenario 'E2E ui7 approvals' has no request of approval $where" "0" \
    "$(count_of "select count(*) from public.approval_requests r where r.target_id in ($UI7_IDS_SQL)")"
}

# check_ui7_repeat <where> <rows before> <other counts before> - the seed
# applied again may neither double a row of the scenario, nor update one, nor
# insert one a second time, nor change the counts of the other scenarios.
#
# THE PROOF THAT NO ROW WAS UPDATED is the audit trail: the trigger
# private.audit_row() writes an 'UPDATE' row for EVERY update of a row, so a
# scenario that was applied again and changed nothing leaves no 'UPDATE' row.
check_ui7_repeat() {
  local where="$1"
  local rows_before="$2"
  local others_before="$3"

  check_number "the rows of 'E2E ui7 approvals' did not double $where" "$rows_before" \
    "$(ui7_row_count)"

  check_number "the rows of 'E2E ui7 approvals' were not updated $where" "0" \
    "$(count_of "select count(*) from public.audit_log a where a.record_id in ($UI7_IDS_SQL) and a.action = 'UPDATE'")"

  check_number "the rows of 'E2E ui7 approvals' were inserted exactly once $where" "3" \
    "$(count_of "select count(*) from public.audit_log a where a.record_id in ($UI7_IDS_SQL) and a.action = 'INSERT'")"

  check_number "the scenario 'E2E ui7 approvals' did not change the counts of the other scenarios $where" "$others_before" \
    "$(other_scenario_counts)"
}


# ===========================================================================
# PHASE 0 - THE KEY OF THE DAY OF THE SEED OF UI-5
# ===========================================================================
#
# THE KEY OF THE DAY IS READ OUT OF THE SEED ITSELF
#   The seed of UI-5 writes the days of its trucks with the day of
#   JOHANNESBURG - the day of the reader - and NOT with the day of UTC.  The
#   two are the very same day for twenty-two hours of the day and they are
#   NOT the same day in the two hours around midnight: at 00:30 of
#   Johannesburg the day of UTC is still the day before.  A check that runs at
#   an ordinary hour of the day cannot see that difference at all, so the
#   check below asks the seed's OWN expression at a FIXED INSTANT inside the
#   gap.
#
#   The expression is taken out of web/e2e/seed.sql as it is written there:
#   the check proves the seed of the file and not a copy of it.  A seed that
#   writes the day of UTC is caught at once, whatever the hour of the day is
#   and whatever the machine that runs the script believes the day is.
#
# THE INSTANT
#   2026-12-06 00:30 of Johannesburg - that is 2026-12-05 22:30 of UTC - so
#   the day of Johannesburg is the 6th of December and the day of UTC is the
#   5th of December.
#
# A SEED WITHOUT THE KEY
#   A seed that does not carry the assignment at all leaves the expression
#   empty and the check fails with an empty value: the key is missing and the
#   check says so.

echo
echo "-- the key of the day of the seed of UI-5"

UI5_DAY_KEY="$(sed -nE "s/.*v_today[[:space:]]+date[[:space:]]*:=[[:space:]]*(.*);[[:space:]]*$/\1/p" web/e2e/seed.sql | head -1)"

UI5_THE_GAP_INSTANT="'2026-12-06 00:30:00+02'::timestamptz"

# the day of the seed's own expression at a FIXED INSTANT
day_of_the_seed_at() {
  local instant="$1"
  local expr="${UI5_DAY_KEY//now()/$instant}"

  if [ -z "$expr" ]; then
    echo ""
    return
  fi

  "${PSQL[@]}" -At -c "select ${expr}::text;" 2>/dev/null | tr -d '[:space:]'
}

check_number "the key of the day of the seed of UI-5 is the day of Johannesburg and NOT the day of UTC" \
  "2026-12-06" "$(day_of_the_seed_at "$UI5_THE_GAP_INSTANT")"

# ===========================================================================
# PHASE 1 - a fresh database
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

# the rows of 'E2E ui6 compliance' and the counts of the other scenarios after
# the FIRST apply: the reference of the checks of the second and of the third
ui6_rows_first="$(ui6_row_count)"
ui6_others_first="$(other_scenario_counts)"
ui6_others_first_but_deliver="$(other_scenario_counts_but_deliver)"

# the rows of 'E2E ui7 approvals' and the counts of the other scenarios after
# the FIRST apply: the reference of the checks of the second and of the third
ui7_rows_first="$(ui7_row_count)"
ui7_others_first="$(other_scenario_counts)"
ui7_others_first_but_deliver="$(other_scenario_counts_but_deliver)"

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

# --- the fixtures of UI-3 ----------------------------------------------------
#
# THE SCENARIO OF THE OVER-COVER ML IS GONE
#   The seed writes NO load of the over-cover of UI-3: there is no active ML
#   on the dedicated truck 'E2E-UI3-01' any more, no delivery is refused
#   with 'GIT: load value exceeds cover' and no leg of the scenario carries a
#   grant of the seed.  The check below is the proof that the row is not there.
#
# THE SCENARIO OF THE CLOSED LC
#   A CANCELLED LC whose leg is cancelled with it and carries the snapshot of
#   the GIT of its truck - the row that MANAGEMENT edits with a reason.
echo
echo "-- the checks of the fixtures of UI-3"

check_number "the seed wrote no 'E2E ui3 over-cover' load" "0" \
  "$(count_of "select count(*) from public.loads where notes = 'E2E ui3 over-cover'")"

check_number "there is exactly one cancelled load 'E2E ui3 closed'" "1" \
  "$(count_of "select count(*) from public.loads where notes = 'E2E ui3 closed' and status = 'cancelled'")"

check_number "the leg of 'E2E ui3 closed' is cancelled and carries the snapshot of its truck" "1" \
  "$(count_of "select count(*) from public.legs g join public.loads l on l.id = g.load_id where l.notes = 'E2E ui3 closed' and g.status = 'cancelled' and g.git_snapshot_policy_number is not null and g.git_snapshot_cover_limit_zar is not null and g.git_snapshot_expiry is not null")"

check_number "the load 'E2E ui3 closed' carries the fields of BE-1" "1" \
  "$(count_of "select count(*) from public.loads where notes = 'E2E ui3 closed' and customer_reference is not null and customer_request_details is not null and commercial_requirements is not null and depot is not null and controller is not null")"

# --- the fixtures of UI-4 ----------------------------------------------------
#
# THE SCENARIO OF THE CLOSED LEG
#   A CANCELLED LC whose leg is cancelled with it, with the SNAPSHOT of the GIT
#   of its truck, with the two ADDRESSES of the leg, with a DEDICATED truck and
#   a DEDICATED driver of a DEDICATED transporter - the row that MANAGEMENT
#   edits with a reason.
echo
echo "-- the checks of the fixtures of UI-4"

check_number "there is exactly one cancelled load 'E2E ui4 closed-leg'" "1" \
  "$(count_of "select count(*) from public.loads where notes = 'E2E ui4 closed-leg' and status = 'cancelled'")"

check_number "the leg of 'E2E ui4 closed-leg' is cancelled and carries the snapshot of its truck" "1" \
  "$(count_of "select count(*) from public.legs g join public.loads l on l.id = g.load_id where l.notes = 'E2E ui4 closed-leg' and g.status = 'cancelled' and g.git_snapshot_policy_number is not null and g.git_snapshot_cover_limit_zar is not null and g.git_snapshot_expiry is not null")"

check_number "the leg of 'E2E ui4 closed-leg' carries the two addresses of BE-1" "1" \
  "$(count_of "select count(*) from public.legs g join public.loads l on l.id = g.load_id where l.notes = 'E2E ui4 closed-leg' and g.loading_address is not null and g.offloading_address is not null")"

check_number "the leg of 'E2E ui4 closed-leg' is on the dedicated truck 'E2E-UI4-01' of the dedicated transporter" "1" \
  "$(count_of "select count(*) from public.legs g join public.loads l on l.id = g.load_id join public.transporter_vehicles v on v.id = g.vehicle_id join public.transporters t on t.id = v.transporter_id where l.notes = 'E2E ui4 closed-leg' and v.registration = 'E2E-UI4-01' and t.sage_code = 'E2E-TR-003' and g.transporter_id = t.id")"

check_number "the leg of 'E2E ui4 closed-leg' has the dedicated driver of the dedicated transporter" "1" \
  "$(count_of "select count(*) from public.legs g join public.loads l on l.id = g.load_id join public.transporter_drivers d on d.id = g.driver_id where l.notes = 'E2E ui4 closed-leg' and d.licence_number = 'E2E-LIC-002' and d.transporter_id = g.transporter_id")"

check_number "the second apply did not double the load 'E2E ui4 closed-leg'" "1" \
  "$(count_of "select count(*) from public.loads where notes = 'E2E ui4 closed-leg'")"

# --- the fixtures of UI-4b ---------------------------------------------------
#
# THE SCENARIO OF THE CUSTOMER
#   A SYNTHETIC customer with ONE contact and with ONE item of the checklist
#   of its documents - the rows that the browser tests of UI-4b read and that
#   they change.
echo
echo "-- the checks of the fixtures of UI-4b"

check_number "there is exactly one customer 'E2E UI4 Customer'" "1" \
  "$(count_of "select count(*) from public.customers where sage_code = 'E2EUI4' and name = 'E2E UI4 Customer'")"

check_number "the customer 'E2E UI4 Customer' has exactly one contact" "1" \
  "$(count_of "select count(*) from public.customer_contacts cc join public.customers c on c.id = cc.customer_id where c.sage_code = 'E2EUI4' and cc.full_name = 'E2E UI4 Contact'")"

check_number "the checklist of 'E2E UI4 Customer' has exactly one document of the order 0" "1" \
  "$(count_of "select count(*) from public.pod_checklist_items p join public.customers c on c.id = p.customer_id where c.sage_code = 'E2EUI4' and p.document_type = 'E2E UI4 POD baseline' and p.display_order = 0")"

# --- the fixtures of UI-5 ----------------------------------------------------
echo
echo "-- the checks of the fixtures of UI-5"

check_ui5_fixtures "after the second apply"

# --- the fixtures of UI-6 ----------------------------------------------------
echo
echo "-- the checks of the fixtures of UI-6"

check_ui6_fixtures "after the second apply"
check_ui6_repeat "after the second apply" "$ui6_rows_first" "$ui6_others_first"

# --- the fixtures of UI-7 ----------------------------------------------------
echo
echo "-- the checks of the fixtures of UI-7"

check_ui7_fixtures "after the second apply"
check_ui7_repeat "after the second apply" "$ui7_rows_first" "$ui7_others_first"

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

check_number "there is again exactly one 'E2E ui3 closed' load" "1" \
  "$(count_of "select count(*) from public.loads where notes = 'E2E ui3 closed'")"

check_number "there is again exactly one 'E2E ui4 closed-leg' load" "1" \
  "$(count_of "select count(*) from public.loads where notes = 'E2E ui4 closed-leg'")"

check_number "there is again exactly one customer 'E2E UI4 Customer'" "1" \
  "$(count_of "select count(*) from public.customers where sage_code = 'E2EUI4'")"

check_number "the customer 'E2E UI4 Customer' still has exactly one contact" "1" \
  "$(count_of "select count(*) from public.customer_contacts cc join public.customers c on c.id = cc.customer_id where c.sage_code = 'E2EUI4' and cc.full_name = 'E2E UI4 Contact'")"

check_number "the checklist of 'E2E UI4 Customer' still has exactly one document of the order 0" "1" \
  "$(count_of "select count(*) from public.pod_checklist_items p join public.customers c on c.id = p.customer_id where c.sage_code = 'E2EUI4' and p.document_type = 'E2E UI4 POD baseline' and p.display_order = 0")"

# --- the fixtures of UI-5 ----------------------------------------------------
echo
echo "-- the checks of the fixtures of UI-5 after the third apply"

check_ui5_fixtures "after the third apply"

# --- the fixtures of UI-6 ----------------------------------------------------
#
# The third apply follows a load that a test delivered, so the seed adds a NEW
# load and a NEW leg for 'E2E deliver' - that is the promise of the seed and
# not a change of UI-6.  The counts of the other scenarios are therefore
# compared WITHOUT the loads and the legs of 'E2E deliver'.
echo
echo "-- the checks of the fixtures of UI-6 after the third apply"

check_ui6_fixtures "after the third apply"

check_number "the third apply did not double the rows of 'E2E ui6 compliance'" "$ui6_rows_first" \
  "$(ui6_row_count)"

check_number "the third apply did not update the rows of 'E2E ui6 compliance'" "0" \
  "$(count_of "select count(*) from public.audit_log a where a.record_id in ($UI6_IDS_SQL) and a.action = 'UPDATE'")"

check_number "the third apply did not insert the rows of 'E2E ui6 compliance' a second time" "4" \
  "$(count_of "select count(*) from public.audit_log a where a.record_id in ($UI6_IDS_SQL) and a.action = 'INSERT'")"

check_number "the third apply did not change the counts of the other scenarios (the new load of 'E2E deliver' aside)" "$ui6_others_first_but_deliver" \
  "$(other_scenario_counts_but_deliver)"

# --- the fixtures of UI-7 ----------------------------------------------------
#
# The third apply follows a load that a test delivered, so the seed adds a NEW
# load and a NEW leg for 'E2E deliver' - that is the promise of the seed and
# not a change of UI-7.  The counts of the other scenarios are therefore
# compared WITHOUT the loads and the legs of 'E2E deliver'.
echo
echo "-- the checks of the fixtures of UI-7 after the third apply"

check_ui7_fixtures "after the third apply"

check_number "the third apply did not double the rows of 'E2E ui7 approvals'" "$ui7_rows_first" \
  "$(ui7_row_count)"

check_number "the third apply did not update the rows of 'E2E ui7 approvals'" "0" \
  "$(count_of "select count(*) from public.audit_log a where a.record_id in ($UI7_IDS_SQL) and a.action = 'UPDATE'")"

check_number "the third apply did not insert the rows of 'E2E ui7 approvals' a second time" "3" \
  "$(count_of "select count(*) from public.audit_log a where a.record_id in ($UI7_IDS_SQL) and a.action = 'INSERT'")"

check_number "the third apply did not change the counts of the other scenarios (the new load of 'E2E deliver' aside)" "$ui7_others_first_but_deliver" \
  "$(other_scenario_counts_but_deliver)"

# ===========================================================================
# PHASE 2 - a database that ALREADY holds the rows of the OLD seed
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

check_number "there is exactly one cancelled load 'E2E ui4 closed-leg' on the database of the old seed" "1" \
  "$(count_of "select count(*) from public.loads where notes = 'E2E ui4 closed-leg' and status = 'cancelled'")"

check_number "the leg of 'E2E ui4 closed-leg' has the two addresses on the database of the old seed" "1" \
  "$(count_of "select count(*) from public.legs g join public.loads l on l.id = g.load_id where l.notes = 'E2E ui4 closed-leg' and g.loading_address is not null and g.offloading_address is not null")"

check_number "there is exactly one customer 'E2E UI4 Customer' on the database of the old seed" "1" \
  "$(count_of "select count(*) from public.customers where sage_code = 'E2EUI4' and name = 'E2E UI4 Customer'")"

check_number "the customer 'E2E UI4 Customer' has exactly one contact on the database of the old seed" "1" \
  "$(count_of "select count(*) from public.customer_contacts cc join public.customers c on c.id = cc.customer_id where c.sage_code = 'E2EUI4' and cc.full_name = 'E2E UI4 Contact'")"

# --- the fixtures of UI-3 ----------------------------------------------------
#
# THE SCENARIO OF THE OVER-COVER ML
#   The seed writes NO load of the over-cover of UI-3: the scenario is gone
#   and the browser tests of UI-3 read the scenarios that are left.
echo
echo "-- the checks of the fixtures of UI-3 on the database of the old seed"

check_number "the seed wrote no 'E2E ui3 over-cover' load" "0" \
  "$(count_of "select count(*) from public.loads where notes = 'E2E ui3 over-cover'")"

# --- the fixtures of UI-5 ----------------------------------------------------
echo
echo "-- the checks of the fixtures of UI-5 on the database of the old seed"

check_ui5_fixtures "on the database of the old seed"

# --- the fixtures of UI-6 ----------------------------------------------------
#
# The legacy path - a database that ALREADY holds the rows of the old seed -
# must neither drop nor change the rows of 'E2E ui6 compliance': they carry the
# exact values of the seed and they are complete.
echo
echo "-- the checks of the fixtures of UI-6 on the database of the old seed"

check_ui6_fixtures "on the database of the old seed"

# the reference of the checks after the second apply
ui6_rows_legacy="$(ui6_row_count)"
ui6_others_legacy="$(other_scenario_counts)"

# --- the fixtures of UI-7 ----------------------------------------------------
#
# The legacy path - a database that ALREADY holds the rows of the old seed -
# must neither drop nor change the rows of 'E2E ui7 approvals': they carry
# the exact values of the seed and they are complete.
echo
echo "-- the checks of the fixtures of UI-7 on the database of the old seed"

check_ui7_fixtures "on the database of the old seed"

# the reference of the checks after the second apply
ui7_rows_legacy="$(ui7_row_count)"
ui7_others_legacy="$(other_scenario_counts)"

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

check_number "the second apply did not double the load 'E2E ui4 closed-leg'" "1" \
  "$(count_of "select count(*) from public.loads where notes = 'E2E ui4 closed-leg'")"

check_number "the second apply did not double the customer 'E2E UI4 Customer'" "1" \
  "$(count_of "select count(*) from public.customers where sage_code = 'E2EUI4'")"

check_number "the second apply did not double the contact of 'E2E UI4 Customer'" "1" \
  "$(count_of "select count(*) from public.customer_contacts cc join public.customers c on c.id = cc.customer_id where c.sage_code = 'E2EUI4' and cc.full_name = 'E2E UI4 Contact'")"

check_number "the second apply did not double the checklist of 'E2E UI4 Customer'" "1" \
  "$(count_of "select count(*) from public.pod_checklist_items p join public.customers c on c.id = p.customer_id where c.sage_code = 'E2EUI4' and p.document_type = 'E2E UI4 POD baseline' and p.display_order = 0")"

# --- the fixtures of UI-5 ----------------------------------------------------
echo
echo "-- the checks of the fixtures of UI-5 after the second apply on the database of the old seed"

check_ui5_fixtures "after the second apply on the database of the old seed"

# --- the fixtures of UI-6 ----------------------------------------------------
echo
echo "-- the checks of the fixtures of UI-6 after the second apply on the database of the old seed"

check_ui6_fixtures "after the second apply on the database of the old seed"
check_ui6_repeat "after the second apply on the database of the old seed" "$ui6_rows_legacy" "$ui6_others_legacy"

# --- the fixtures of UI-7 ----------------------------------------------------
echo
echo "-- the checks of the fixtures of UI-7 after the second apply on the database of the old seed"

check_ui7_fixtures "after the second apply on the database of the old seed"
check_ui7_repeat "after the second apply on the database of the old seed" "$ui7_rows_legacy" "$ui7_others_legacy"

# ===========================================================================
# PHASE 3 - the fixtures that AGE
#
# THE PROBLEM
#   The seed created the truck E2E-SOON-01 ONCE, with the expiry
#   current_date + 5, and the top-up only REUSED it by its registration
#   afterwards.  Five days later the expiry of the truck is in the past and
#   the scenario 'E2E ui2a git-delivery' refuses the activation with
#   'GIT: policy expired' - and the browser test that waits for
#   'GIT: expires before delivery' fails.  The same bomb waits on the truck
#   E2E-EXPIRED-01 and on the day of its leg.
#
# WHAT THE SEED HAS TO DO
#   The dates of the scenarios of the GIT hold relative to TODAY: the seed
#   refreshes them on every top-up.  The seed never deletes a row and it
#   never touches a row that is not its own.
#
# HOW THE FIXTURES ARE AGED
#   The way the server leaves them when the days pass: the expiry of the
#   truck is in the past and the day of the leg is near.  The trucks are
#   taken off their legs for the aging, because the guard of the vehicle
#   refuses a policy that is written as EXPIRED while a leg is still on the
#   truck ('GIT: policy expired'), and they are put back under a grant of
#   the seed - the guard of the leg refuses the truck of an expired policy
#   without a grant.
# ===========================================================================

build_database

# --- the zone of the session of the seed ---------------------------------------
#
# THE DAY OF THE SESSION AND THE DAY OF JOHANNESBURG
#   The seed writes some of its dates with current_date - the day of the
#   SESSION of the database - and the keys of its scenarios with the day of
#   Johannesburg.  The two are the same day for the whole of the day, except
#   for the two hours around the midnight of Johannesburg.
#
#   The phase therefore applies the seed in a session whose zone is chosen so
#   that the day of the session is ANOTHER day than the day of Johannesburg -
#   and the precondition is asserted HERE, before the seed runs, so that the
#   checks of the phase cannot pass by accident.
echo
echo "-- choosing the zone of the session of the seed"
choose_seed_zone
echo "   zone: $SEED_TZ"

check_number "the day of the zone of the session differs from the day of Johannesburg" "t" \
  "$(is_of "(now() at time zone '$SEED_TZ')::date <> (now() at time zone 'Africa/Johannesburg')::date")"

# --- the fixtures of YESTERDAY ------------------------------------------------
#
# THE ROWS THAT ARE ALREADY THERE
#   The trucks of the scenario 'E2E ui5 transporter' carry the day of
#   Johannesburg of today in their registration.  A database that has been
#   alive for a day therefore holds the trucks of YESTERDAY as well - and the
#   seed of today may neither touch them nor count them.
#
# THE FIXTURES ARE INDEPENDENT
#   The five rows below are FIXTURES of the scratch database: they are written
#   with a plain INSERT, they carry the key of yesterday and they are NOT the
#   rows under test.  The rows under test are the ones of the key of today and
#   the seed writes them itself.
#
# THE TRANSPORTER COMES FIRST
#   The seed would write the transporter 'E2E UI5 Transporter' - the fixtures
#   need it, so it is written first and only when it is not there yet.
UI5_YESTERDAY_KEY_SQL="(now() at time zone 'Africa/Johannesburg')::date - 1"
UI5_PREV_REG_YESTERDAY_SQL="'E2E UI5 ' || ((now() at time zone 'Africa/Johannesburg')::date - 1)::text || ' GIT YESTERDAY'"
UI5_PREV_REG_TODAY_SQL="'E2E UI5 ' || ((now() at time zone 'Africa/Johannesburg')::date - 1)::text || ' GIT TODAY'"
UI5_PREV_REG_PLUS10_SQL="'E2E UI5 ' || ((now() at time zone 'Africa/Johannesburg')::date - 1)::text || ' GIT PLUS10'"
UI5_PREV_REG_PLUS30_SQL="'E2E UI5 ' || ((now() at time zone 'Africa/Johannesburg')::date - 1)::text || ' GIT PLUS30'"
UI5_PREV_REG_PLUS31_SQL="'E2E UI5 ' || ((now() at time zone 'Africa/Johannesburg')::date - 1)::text || ' GIT PLUS31'"

echo
echo "-- inserting the trucks of UI-5 of YESTERDAY (the fixtures of the day before)"
"${PSQL[@]}" -d "$PGDATABASE" <<'PRIOR_DAY_FIXTURES'
begin;

-- THE TRANSPORTER OF THE SCENARIO OF UI-5 - the seed would write it, but the
-- fixtures below need it
insert into public.transporters (id, name, sage_code, sage_name, status)
select gen_random_uuid(), 'E2E UI5 Transporter', 'E2EUI5',
       'E2E UI5 Transporter', 'approved'
 where not exists (select 1 from public.transporters where sage_code = 'E2EUI5');

-- THE FIVE TRUCKS OF YESTERDAY - each of them holds the day that it held
-- yesterday: the day before yesterday, yesterday, the ninth day, the
-- twenty-ninth day and the thirtieth day
insert into public.transporter_vehicles
  (id, transporter_id, registration, git_policy_number, git_insurer,
   git_cover_limit_zar, git_expiry)
select gen_random_uuid(), t.id,
       'E2E UI5 ' || p.key::text || ' GIT ' || p.suffix,
       'E2E-GIT-UI5-' || p.suffix, 'E2E UI5 Insurer', 500000.00,
       p.key + p.day_offset
  from (values ((now() at time zone 'Africa/Johannesburg')::date - 1, 'YESTERDAY', -1),
               ((now() at time zone 'Africa/Johannesburg')::date - 1, 'TODAY',      0),
               ((now() at time zone 'Africa/Johannesburg')::date - 1, 'PLUS10',    10),
               ((now() at time zone 'Africa/Johannesburg')::date - 1, 'PLUS30',    30),
               ((now() at time zone 'Africa/Johannesburg')::date - 1, 'PLUS31',    31)
        ) as p(key, suffix, day_offset)
  join public.transporters t on t.sage_code = 'E2EUI5';

-- THE DRIVER OF YESTERDAY - the driver of the scenario carries the day of
-- Johannesburg in its name and in its licence: a database that has been
-- alive for a day holds the driver of yesterday as well - and the seed of
-- today may neither touch it nor count it.
insert into public.transporter_drivers
  (id, transporter_id, full_name, licence_number, licence_expiry)
select gen_random_uuid(), t.id,
       'E2E UI5 Driver ' || ((now() at time zone 'Africa/Johannesburg')::date - 1)::text,
       'E2E-LIC-UI5-' || ((now() at time zone 'Africa/Johannesburg')::date - 1)::text,
       ((now() at time zone 'Africa/Johannesburg')::date - 1) + 200
  from public.transporters t
 where t.sage_code = 'E2EUI5';

commit;
PRIOR_DAY_FIXTURES

echo
echo "-- applying web/e2e/seed.sql (the first time - in the zone of the session)"
apply_seed "the first apply on a fresh database" "$SEED_TZ"

# --- the truck of UI-3 of YESTERDAY -------------------------------------------
#
# THE FIXTURE OF THE DAY BEFORE
#   The dedicated low-cover truck of UI-3 carries the day of Johannesburg in
#   its registration: a database that has been alive for a day holds the
#   truck of yesterday as well - and the seed of today may neither touch it
#   nor count it.
#
# THE TRANSPORTER IS ALREADY THERE
#   The truck of UI-3 belongs to the transporter of the seed and the first
#   apply has just written it - the fixture is written after the apply for
#   that reason.
echo
echo "-- inserting the truck of UI-3 of YESTERDAY (the fixture of the day before)"
"${PSQL[@]}" -d "$PGDATABASE" <<'PRIOR_DAY_TRUCK_OF_UI3'
begin;

insert into public.transporter_vehicles
  (id, transporter_id, registration, git_policy_number, git_insurer,
   git_cover_limit_zar, git_expiry, driver_licence_expiry)
select gen_random_uuid(), t.id,
       'E2E-UI3-01-' || ((now() at time zone 'Africa/Johannesburg')::date - 1)::text,
       'E2E-GIT-UI3-001', 'E2E Test Insurer', 1000.00,
       ((now() at time zone 'Africa/Johannesburg')::date - 1) + 365,
       ((now() at time zone 'Africa/Johannesburg')::date - 1) + 900
  from public.transporters t
 where t.sage_code = 'E2E-TR-001'
 order by t.id
 limit 1;

commit;
PRIOR_DAY_TRUCK_OF_UI3

echo
echo "-- ageing the fixtures of the GIT scenarios (the way the days pass)"

"${PSQL[@]}" -d "$PGDATABASE" <<'AGE_THE_FIXTURES'
begin;

-- THE TRUCKS OFF THEIR LEGS: the guard of the vehicle refuses a policy that
-- is written as expired while a leg is still on the truck
update public.legs
   set vehicle_id = null
 where load_id in (select id
                     from public.loads
                    where notes in ('E2E ui2a git-delivery', 'E2E ui2a git-expired')
                      and status = 'draft')
   and vehicle_id is not null;

-- THE EXPIRY OF E2E-SOON-01 IS IN THE PAST: the server wrote it five days
-- ago and never wrote it again
update public.transporter_vehicles
   set git_expiry = current_date - 4
 where registration = 'E2E-SOON-01';

-- THE DAYS OF THE LEGS ARE NEAR
update public.legs g
   set delivery_date = current_date + 1
  from public.loads l
 where l.id = g.load_id
   and l.notes = 'E2E ui2a git-delivery';

update public.legs g
   set delivery_date = current_date - 1
  from public.loads l
 where l.id = g.load_id
   and l.notes = 'E2E ui2a git-expired';

-- THE TRUCKS BACK ON THEIR LEGS, under a grant of the seed
do $$
declare
  v_load  uuid;
  v_leg   uuid;
  v_truck uuid;
  v_grant uuid;
begin
  select l.id into v_load
    from public.loads l
   where l.notes = 'E2E ui2a git-delivery'
     and l.status = 'draft'
   order by l.created_at desc
   limit 1;

  select g.id into v_leg
    from public.legs g
   where g.load_id = v_load
   order by g.seq
   limit 1;

  select v.id into v_truck
    from public.transporter_vehicles v
   where v.registration = 'E2E-SOON-01';

  insert into public.git_overrides (leg_id, reason, granted_vehicle_id)
  values (v_leg, 'E2E seed: a synthetic management grant for the browser tests',
          v_truck)
  returning id into v_grant;

  update public.legs set vehicle_id = v_truck where id = v_leg;

  delete from public.git_overrides where id = v_grant;

  select l.id into v_load
    from public.loads l
   where l.notes = 'E2E ui2a git-expired'
     and l.status = 'draft'
   order by l.created_at desc
   limit 1;

  select g.id into v_leg
    from public.legs g
   where g.load_id = v_load
   order by g.seq
   limit 1;

  select v.id into v_truck
    from public.transporter_vehicles v
   where v.registration = 'E2E-EXPIRED-01';

  insert into public.git_overrides (leg_id, reason, granted_vehicle_id)
  values (v_leg, 'E2E seed: a synthetic management grant for the browser tests',
          v_truck)
  returning id into v_grant;

  update public.legs set vehicle_id = v_truck where id = v_leg;

  delete from public.git_overrides where id = v_grant;
end
$$;

commit;
AGE_THE_FIXTURES

# the number of the rows before the second apply: the seed may ADD rows and
# it may never take one away
loads_before="$(count_of "select count(*) from public.loads")"
legs_before="$(count_of "select count(*) from public.legs")"
vehicles_before="$(count_of "select count(*) from public.transporter_vehicles")"
milestones_before="$(count_of "select count(*) from public.leg_milestones")"
customers_before="$(count_of "select count(*) from public.customers")"
contacts_before="$(count_of "select count(*) from public.customer_contacts")"
pod_items_before="$(count_of "select count(*) from public.pod_checklist_items")"

# the rows of 'E2E ui6 compliance' and the counts of the other scenarios
# before the second apply: the days do not touch them and the top-up may not
# change them
ui6_rows_before="$(ui6_row_count)"
ui6_others_before="$(other_scenario_counts)"

# the rows of 'E2E ui7 approvals' and the counts of the other scenarios
# before the second apply: the days do not touch them and the top-up may not
# change them
ui7_rows_before="$(ui7_row_count)"
ui7_others_before="$(other_scenario_counts)"

echo
echo "-- applying web/e2e/seed.sql (the second time - the seed must top up and REFRESH the dates)"
seed_status=0
apply_seed "the second apply after the days have passed" "$SEED_TZ" || seed_status=$?

echo
echo "-- the checks after the second apply"

check_number "the seed applies again after the days have passed" "0" \
  "$seed_status"

check_number "the expiry of E2E-SOON-01 is not in the past" "t" \
  "$(is_of "exists (select 1 from public.transporter_vehicles v where v.registration = 'E2E-SOON-01' and v.git_expiry >= current_date)")"

check_number "the expiry of E2E-SOON-01 is before the day of the leg of 'E2E ui2a git-delivery'" "t" \
  "$(is_of "exists (select 1 from public.transporter_vehicles v join public.legs g on g.vehicle_id = v.id join public.loads l on l.id = g.load_id where v.registration = 'E2E-SOON-01' and l.notes = 'E2E ui2a git-delivery' and v.git_expiry < g.delivery_date)")"

check_number "the expiry of E2E-EXPIRED-01 is in the past" "t" \
  "$(is_of "exists (select 1 from public.transporter_vehicles v where v.registration = 'E2E-EXPIRED-01' and v.git_expiry < current_date)")"

check_number "the day of the leg of 'E2E ui2a git-expired' is in the future" "t" \
  "$(is_of "exists (select 1 from public.legs g join public.loads l on l.id = g.load_id where l.notes = 'E2E ui2a git-expired' and g.delivery_date > current_date)")"

check_number "the seed did not take a load away" "1" \
  "$(count_of "select case when (select count(*) from public.loads) >= $loads_before then 1 else 0 end")"

check_number "the seed did not take a leg away" "1" \
  "$(count_of "select case when (select count(*) from public.legs) >= $legs_before then 1 else 0 end")"

check_number "the seed did not take a truck away" "1" \
  "$(count_of "select case when (select count(*) from public.transporter_vehicles) >= $vehicles_before then 1 else 0 end")"

check_number "the seed did not take a milestone away" "1" \
  "$(count_of "select case when (select count(*) from public.leg_milestones) >= $milestones_before then 1 else 0 end")"

check_number "the seed did not take a customer away" "1" \
  "$(count_of "select case when (select count(*) from public.customers) >= $customers_before then 1 else 0 end")"

check_number "the seed did not take a contact away" "1" \
  "$(count_of "select case when (select count(*) from public.customer_contacts) >= $contacts_before then 1 else 0 end")"

check_number "the seed did not take an item of the checklist away" "1" \
  "$(count_of "select case when (select count(*) from public.pod_checklist_items) >= $pod_items_before then 1 else 0 end")"

check_number "the customer 'E2E UI4 Customer' is still there after the days have passed" "1" \
  "$(count_of "select count(*) from public.customers where sage_code = 'E2EUI4' and name = 'E2E UI4 Customer'")"

check_number "the load 'E2E ui4 closed-leg' is still there after the days have passed" "1" \
  "$(count_of "select count(*) from public.loads where notes = 'E2E ui4 closed-leg' and status = 'cancelled'")"

# THE REFUSALS OF THE SCENARIOS: the promise of the browser tests
#   web/e2e/ui2a.spec.ts waits for these two messages, unchanged
check_number "the activation of 'E2E ui2a git-delivery' is refused with 'GIT: expires before delivery'" \
  "GIT: expires before delivery" \
  "$(refusal_of 'E2E ui2a git-delivery')"

check_number "the activation of 'E2E ui2a git-expired' is refused with 'GIT: policy expired'" \
  "GIT: policy expired" \
  "$(refusal_of 'E2E ui2a git-expired')"

# --- the fixtures of UI-3 ----------------------------------------------------
#
# THE SCENARIO OF THE OVER-COVER ML
#   The seed writes NO load of the over-cover of UI-3: the days do not bring
#   the scenario back.
echo
echo "-- the checks of the fixtures of UI-3 after the days have passed"

check_number "the seed wrote no 'E2E ui3 over-cover' load" "0" \
  "$(count_of "select count(*) from public.loads where notes = 'E2E ui3 over-cover'")"

# THE DEDICATED LOW-COVER TRUCK OF THE CURRENT SET
#   The truck carries the day of Johannesburg in its registration: the seed
#   of today writes the truck of today and the seed of tomorrow writes the
#   truck of tomorrow.  A truck whose key has NO day in it would be found by
#   a test of every day that ever ran.
#
# THE EXPIRY FOLLOWS THE KEY OF THE DAY
#   The expiry of the truck is the day of Johannesburg of the key plus 365 -
#   the SAME day that the registration carries.  A seed that writes the expiry
#   with the day of the SESSION of the database (current_date) writes another
#   day whenever the session runs in another zone - and the session of this
#   phase DOES run in another zone (see the zone of the session above).
check_number "the low-cover truck of UI-3 of TODAY carries the key of the day and holds the day plus 365" "1" \
  "$(count_of "select count(*) from public.transporter_vehicles v join public.transporters t on t.id = v.transporter_id where t.sage_code = 'E2E-TR-001' and v.registration = ('E2E-UI3-01-' || (now() at time zone 'Africa/Johannesburg')::date::text) and v.git_expiry = (now() at time zone 'Africa/Johannesburg')::date + 365")"

# THE TRUCK OF YESTERDAY IS STILL THE TRUCK OF YESTERDAY
#   The top-up of the seed refreshes the days of the CURRENT SET and it may
#   not touch the truck that carries the key of yesterday: it belongs to a
#   day that is gone and it keeps the day that it held yesterday.
check_number "the low-cover truck of UI-3 of YESTERDAY kept its own key and its own day" "1" \
  "$(count_of "select count(*) from public.transporter_vehicles v join public.transporters t on t.id = v.transporter_id where t.sage_code = 'E2E-TR-001' and v.registration = ('E2E-UI3-01-' || ((now() at time zone 'Africa/Johannesburg')::date - 1)::text) and v.git_expiry = ((now() at time zone 'Africa/Johannesburg')::date - 1) + 365")"

# --- the fixtures of UI-5 ----------------------------------------------------
echo
echo "-- the checks of the fixtures of UI-5 after the days have passed"

check_ui5_fixtures "after the days have passed"

# THE ROWS OF YESTERDAY ARE STILL THE ROWS OF YESTERDAY
#   The top-up of the seed refreshes the days of the CURRENT SET and it may
#   not touch the trucks that carry the key of yesterday: they belong to a day
#   that is gone and they keep the day that they held yesterday.
check_number "the trucks of UI-5 of YESTERDAY kept their own days" "5" \
  "$(count_of "select count(*) from public.transporter_vehicles v join public.transporters t on t.id = v.transporter_id where t.sage_code = 'E2EUI5' and ( (v.registration = ($UI5_PREV_REG_YESTERDAY_SQL) and v.git_expiry = $UI5_YESTERDAY_KEY_SQL - 1) or (v.registration = ($UI5_PREV_REG_TODAY_SQL) and v.git_expiry = $UI5_YESTERDAY_KEY_SQL) or (v.registration = ($UI5_PREV_REG_PLUS10_SQL) and v.git_expiry = $UI5_YESTERDAY_KEY_SQL + 10) or (v.registration = ($UI5_PREV_REG_PLUS30_SQL) and v.git_expiry = $UI5_YESTERDAY_KEY_SQL + 30) or (v.registration = ($UI5_PREV_REG_PLUS31_SQL) and v.git_expiry = $UI5_YESTERDAY_KEY_SQL + 31) )")"

# THE DRIVER OF YESTERDAY IS STILL THE DRIVER OF YESTERDAY
#   The driver of the scenario carries the day of Johannesburg in its name
#   and in its licence: the driver of yesterday belongs to a day that is gone
#   and it keeps the key and the day that it held yesterday.
check_number "the driver of UI-5 of YESTERDAY kept its own key and its own day" "1" \
  "$(count_of "select count(*) from public.transporter_drivers d join public.transporters t on t.id = d.transporter_id where t.sage_code = 'E2EUI5' and d.full_name = ('E2E UI5 Driver ' || ($UI5_YESTERDAY_KEY_SQL)::text) and d.licence_number = ('E2E-LIC-UI5-' || ($UI5_YESTERDAY_KEY_SQL)::text) and d.licence_expiry = $UI5_YESTERDAY_KEY_SQL + 200")"

# --- the fixtures of UI-6 ----------------------------------------------------
#
# The days pass and the seed refreshes the dates of the GIT scenarios: the
# rows of 'E2E ui6 compliance' are still there, they still carry the exact
# values of the seed and the top-up changed neither them nor the other
# scenarios.
echo
echo "-- the checks of the fixtures of UI-6 after the days have passed"

check_ui6_fixtures "after the days have passed"
check_ui6_repeat "after the days have passed" "$ui6_rows_before" "$ui6_others_before"

# --- the fixtures of UI-7 ----------------------------------------------------
#
# The days pass and the seed refreshes the dates of the GIT scenarios: the
# rows of 'E2E ui7 approvals' are still there, they still carry the exact
# values of the seed and the top-up changed neither them nor the other
# scenarios.
echo
echo "-- the checks of the fixtures of UI-7 after the days have passed"

check_ui7_fixtures "after the days have passed"
check_ui7_repeat "after the days have passed" "$ui7_rows_before" "$ui7_others_before"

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
