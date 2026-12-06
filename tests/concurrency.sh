#!/usr/bin/env bash
# plan: 16
# ---------------------------------------------------------------------------
# tests/concurrency.sh
#
# 4 parallel psql sessions, 25 loads each, must end up with 100 DISTINCT
# loadcons.  The loadcon number is handed out by the database in a
# BEFORE INSERT trigger using a monthly counter row that is locked with
# INSERT ... ON CONFLICT DO UPDATE ... RETURNING, so no number may be handed
# out twice.
#
# The sessions run as postgres (superuser) - the point of the test is the
# counter, not the RLS.  The runner has already applied the migrations and
# dropped/recreated the database, so a customer row is created here if needed.
#
# The second test is the concurrent GIT race of the PR1 review (Dennis, must-fix
# 8) - see the R1-8 section at the bottom of this file.
#
# Prints exactly sixteen result lines:
#   ok - concurrent creation issues 100 unique loadcons
#   not ok - concurrent creation issues 100 unique loadcons (...)
#   ok - R1-8: concurrent leg insert and load value raise cannot bypass GIT
#   not ok - R1-8: concurrent leg insert and load value raise cannot bypass GIT (...)
#   ok - R1-8: exactly one race statement is refused with a GIT error and the other one succeeds
#   not ok - R1-8: exactly one race statement is refused with a GIT error and the other one succeeds (...)
#   ok - P3-C02: the race of the reject and the final step ends with ONE consistent decision (...)
#   not ok - P3-C02: the race of the reject and the final step ends with ONE consistent decision (...)
#   ok - P3-C02: the transporter is never approved on a rejected or on a pending request (...)
#   not ok - P3-C02: the transporter is never approved on a rejected or on a pending request (...)
#   ok - P3R1-C1: the close of a load and an operations leg edit end in one consistent state (outcome 1: ...)
#   not ok - P3R1-C1: the close of a load and an operations leg edit end in one consistent state (...)
#   ok - P3R1-C2: the close of a load and a cargo value change end in one consistent state
#   not ok - P3R1-C2: the close of a load and a cargo value change end in one consistent state (...)
#   ok - P3R1-C3: a cover cut on the truck and the close of the load end in one consistent state
#   not ok - P3R1-C3: a cover cut on the truck and the close of the load end in one consistent state (...)
#   ok - P3R2-C4: a compliance document and the move of its truck to another transporter end in one consistent state
#   not ok - P3R2-C4: a compliance document and the move of its truck to another transporter end in one consistent state (...)
#   ok - P3R2-C5: a compliance document and the move of its driver to another transporter end in one consistent state
#   not ok - P3R2-C5: a compliance document and the move of its driver to another transporter end in one consistent state (...)
#   ok - BE1-C1: the race of the assignment of the driver and of the move of the driver ends in one consistent state
#   not ok - BE1-C1: the race of the assignment of the driver and of the move of the driver ends in one consistent state (...)
#   ok - BE1-C2: the race of the move of the driver and of the assignment of the driver ends in one consistent state
#   not ok - BE1-C2: the race of the move of the driver and of the assignment of the driver ends in one consistent state (...)
#   ok - BE1-C3: the race of a milestone and of the close of its parent ends in one consistent state
#   not ok - BE1-C3: the race of a milestone and of the close of its parent ends in one consistent state (...)
#   ok - CL3-S1: the milestone session gets the SQLSTATE 55P03 of the lock and NOT the refusal of a close
#   not ok - CL3-S1: the milestone session gets the SQLSTATE 55P03 of the lock and NOT the refusal of a close (...)
#   ok - CL3-S1: the load that an ordinary edit locked stays draft
#   not ok - CL3-S1: the load that an ordinary edit locked stays draft (...)
#   ok - CL3-S1: no milestone was stored under the load that was locked
#   not ok - CL3-S1: no milestone was stored under the load that was locked (...)
# ---------------------------------------------------------------------------
set -u

PGHOST="${PGHOST:-/tmp}"
PGPORT="${PGPORT:-54329}"
PGUSER="${PGUSER:-postgres}"
PGDATABASE="${PGDATABASE:-tms_test}"

PSQL=(psql -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -d "$PGDATABASE" -Atq -v ON_ERROR_STOP=0)

CUSTOMER_ID='c0000000-0000-4000-8000-0000000000ff'
SESSIONS=4
LOADS_PER_SESSION=25

# THE INSTANT OF THE RUN
#
#   Every fixture of this file that may not be put back (a delivered load,
#   a closed parent, a milestone) carries the instant of the run in its id -
#   the file may therefore be run again on the same database and every run is
#   a REAL race on a fresh ground.
RUN_TAG="$(date +%s%N | cut -c1-12)"

# THE CUSTOMER OF THE LOADCON TEST IS FRESH ON EVERY RUN
#
#   The assertion counts the loads of the run: 100 of them, with 100
#   different loadcons.  The customer of the test therefore carries the
#   instant of the run - the loads of an earlier run of this file (the file
#   may be run again on the same database) are never counted, so the count
#   is the count of THIS run and not the sum of two runs.
LOADCON_CUSTOMER_ID="c0000000-0000-4000-8000-${RUN_TAG}"

work="$(mktemp -d)"

# ---------------------------------------------------------------------------
# THE RESULTS OF THE RACE ARE COUNTED
#
# THE RETURN CODE CARRIES THE FAILURE
#   The script of the race prints its sixteen results and it ends with the
#   status of its last command - and the last command said nothing about the
#   results: a race that FAILED and a race that PASSED ended the same way and
#   the runner could not tell them apart.  The count of the results is what
#   the exit code of this script is made of.
#
# THE PLAN OF THE SCRIPT IS THE CONTRACT
#   The number of the results is the '# plan: 16' of the head of this file -
#   the plan of the script itself and not a number that is written twice.
# ---------------------------------------------------------------------------
PLANNED_RESULTS="$(sed -n 's/^#[[:space:]]*plan:[[:space:]]*\([0-9][0-9]*\)$/\1/p' "${BASH_SOURCE[0]}" | head -n 1)"
[ -n "$PLANNED_RESULTS" ] || PLANNED_RESULTS=16

# the results that were reported - 'ok', 'not ok' and the total
results_reported=0
results_ok=0
results_not_ok=0

# THE MARKER OF THE NORMAL END
#   The marker says that the script reached its end NORMALLY - the end of the
#   file, after its LAST result.  It is FALSE from the beginning and it is set
#   to true at that one place only.  A script that stopped before that point
#   - a crash in the middle of the race - leaves the marker FALSE: a race that
#   did not finish is not a race that passed.
race_completed=false

# result <the line of the result>
#
#   THE ONE HELPER OF EVERY RESULT
#     Every result of this script goes through this helper: it prints the
#     line EXACTLY as it was printed before and it COUNTS it.  The count is
#     what the summary and the exit code are made of.
result() {
  results_reported=$((results_reported + 1))

  case "$1" in
    'ok - '*) results_ok=$((results_ok + 1)) ;;
    *) results_not_ok=$((results_not_ok + 1)) ;;
  esac

  echo "$1"
}

# ---------------------------------------------------------------------------
# THE END OF THE SCRIPT - the summary and the exit code
#
# THE TRAP, NOT THE LAST LINE
#   The summary is computed when the script ENDS and not at the end of the
#   file: a script whose LAST result is missing ends before its summary would
#   have been written and the missing result is a failure too.  The trap runs
#   in every case - when the script ends with its last result and when it
#   ends without it.
#
# HOW THE SCRIPT ENDED IS PART OF THE VERDICT
#   The counts of the results are not the whole contract: the status the
#   script ended with and the marker of its normal end are part of it too.  A
#   script that CRASHED after its last result printed sixteen 'ok' results and
#   it did NOT pass - the exit code of such a script is 1.
# ---------------------------------------------------------------------------
finish_the_race() {
  # THE STATUS OF THE SCRIPT IS READ FIRST
  #   The handler is the end of the script and it has to know HOW the script
  #   ended.  The status that the script was about to exit with is read here,
  #   in the FIRST statement of the handler and before any other command -
  #   every command would change it and the status of the crash would be lost.
  local incoming_status=$?
  local missing unexpected failed

  # THE TRAP DISABLES ITSELF
  #   The handler ends the script with its own exit code and the trap of the
  #   EXIT may not run a second time on that exit.
  trap - EXIT

  rm -rf "$work"

  missing=0
  unexpected=0

  if [ "$results_reported" -lt "$PLANNED_RESULTS" ]; then
    missing=$((PLANNED_RESULTS - results_reported))
  fi

  if [ "$results_reported" -gt "$PLANNED_RESULTS" ]; then
    unexpected=$((results_reported - PLANNED_RESULTS))
  fi

  failed=$((results_not_ok + missing + unexpected))

  # A SCRIPT THAT CRASHED DID NOT PASS
  #   A nonzero status means that the script did not end normally: it CRASHED
  #   on an unbound variable, on a failed command or on a signal.  The sixteen
  #   results may all say 'ok' and the race is still a failure - the results
  #   that were printed before the crash do not prove that the race passed.
  if [ "$incoming_status" -ne 0 ]; then
    failed=$((failed + 1))
    echo "NOTE: the script ended with the status ${incoming_status} - it did not end normally"
  fi

  # A RACE THAT DID NOT FINISH DID NOT PASS
  #   The marker of the normal end is set at the end of the file, after the
  #   LAST result.  A script that stopped before that point leaves the marker
  #   FALSE and that is a failure too: the plan of the results may have been
  #   met and the race still did not run to its end.
  if [ "$race_completed" != "true" ]; then
    failed=$((failed + 1))
    echo "NOTE: the race did not reach the end of the file - it did not end normally"
  fi

  echo "SUMMARY: planned=$PLANNED_RESULTS passed=$results_ok failed=$failed"

  # THE VERDICT IS THE COUNT OF THE FAILURES
  #   The count of the failures is the ONLY source of the verdict: a result
  #   that says 'not ok', a result that is MISSING and a result that is
  #   UNEXPECTED are failures of the same kind, and the summary and the
  #   verdict can therefore never disagree with each other.
  #
  #   The plan was met when there is no failure at all: the sixteen results
  #   were reported, every one of them says 'ok' and nothing was missing and
  #   nothing was unexpected.
  if [ "$failed" -eq 0 ]; then
    echo "RESULT: PASS"
    exit 0
  fi

  echo "RESULT: FAIL"
  exit 1
}

trap finish_the_race EXIT

# ---------------------------------------------------------------------------
# fixture_clash <label> <sql> - THE PRECONDITION OF A RACE
#
#   The fixture of a race carries the instant of the run, so it is always
#   fresh.  This helper PROVES it: the rows of the fixture may NOT exist
#   before the race runs.  A fixture that is already there would make the
#   race a VACUOUS race - the setup of the case would silently keep the row
#   of an earlier run and the assertion would be about the state of that run.
#
#   The output is EMPTY when the fixture is fresh and a description of the
#   clash when it is not (or when the count could not be read at all).
# ---------------------------------------------------------------------------
fixture_clash() {
  local label="$1"
  local sql="$2"
  local n
  n="$("${PSQL[@]}" -c "$sql" 2>/dev/null | head -n 1 | tr -d '[:space:]')"
  case "${n:-}" in
    '')
      printf 'the fixture of %s could not be read' "$label"
      ;;
    *[!0-9]*)
      printf 'the fixture of %s could not be read (%s)' "$label" "$n"
      ;;
    0)
      : # the fixture is fresh
      ;;
    *)
      printf 'the fixture of %s is NOT fresh (%s rows are already there) - the race would be VACUOUS' \
        "$label" "$n"
      ;;
  esac
}

# a customer for the new loads (the runner recreates the database every run)
"${PSQL[@]}" -c "insert into public.customers (id, name, sage_code, sage_name)
                  select '${CUSTOMER_ID}', 'Test Concurrency Customer', 'CUST-CONC',
                         'Test Concurrency Customer'
                  where to_regclass('public.customers') is not null
                  on conflict (id) do nothing;" >/dev/null 2>&1

# the customer of the loadcon test of THIS run
"${PSQL[@]}" -c "insert into public.customers (id, name, sage_code, sage_name)
                  select '${LOADCON_CUSTOMER_ID}', 'Test Loadcon Customer',
                         'CUST-LOADCON', 'Test Loadcon Customer'
                  where to_regclass('public.customers') is not null
                  on conflict (id) do nothing;" >/dev/null 2>&1

# one psql session per worker, 25 separate statements (=> 25 separate transactions)
for s in $(seq 1 "$SESSIONS"); do
  : >"$work/session_$s.sql"
  for n in $(seq 1 "$LOADS_PER_SESSION"); do
    echo "insert into public.loads (kind, customer_id) select 'LC', id from public.customers where id = '${LOADCON_CUSTOMER_ID}';" >>"$work/session_$s.sql"
  done
  "${PSQL[@]}" -f "$work/session_$s.sql" >"$work/session_$s.out" 2>&1 &
done
wait

total="$("${PSQL[@]}" -c "select count(*) from public.loads where customer_id = '${LOADCON_CUSTOMER_ID}';" 2>/dev/null | head -n 1 | tr -d '[:space:]')"
distinct="$("${PSQL[@]}" -c "select count(distinct loadcon) from public.loads where customer_id = '${LOADCON_CUSTOMER_ID}';" 2>/dev/null | head -n 1 | tr -d '[:space:]')"

expected=$((SESSIONS * LOADS_PER_SESSION))
if [ "$total" = "$expected" ] && [ "$distinct" = "$expected" ]; then
  result "ok - concurrent creation issues 100 unique loadcons"
else
  result "not ok - concurrent creation issues 100 unique loadcons (created=${total:-0} distinct=${distinct:-0} expected=${expected})"
fi

# ---------------------------------------------------------------------------
# R1-8: the concurrent GIT race (Dennis, must-fix 8)
#
# Session A inserts a leg on a 1 000 ZAR load whose vehicle covers 500 000 and
# keeps the transaction open, session B raises the value of that load to
# 600 000 while A is still open.
#
# The committed state may NEVER hold a leg whose load is worth more than the
# cover of its vehicle: either B is blocked until A commits and B's update is
# then refused by the GIT re-check, or A fails.
#
# The setup is self contained - it does not use the rows of the loadcon test.
# ---------------------------------------------------------------------------
RACE_LOAD_ID='10000000-0000-4000-8000-0000000000f1'
RACE_LEG_ID='20000000-0000-4000-8000-0000000000f1'
RACE_VEHICLE_ID='f0000000-0000-4000-8000-0000000000f1'
RACE_TRANSPORTER_ID='b0000000-0000-4000-8000-0000000000f1'

# the setup of the race: the transporter, the vehicle with a 500 000 cover and
# the load that is worth 1 000.  The setup is self contained - it does not use
# the rows of the loadcon test and it can be run again on the same database.
"${PSQL[@]}" -c "
  insert into public.transporters (id, name, sage_code, sage_name, status)
  values ('${RACE_TRANSPORTER_ID}', 'Test Race Transporter', 'TR-RACE',
          'Test Race Transporter', 'draft')
  on conflict (id) do nothing;

  insert into public.transporter_vehicles
    (id, transporter_id, registration, git_policy_number, git_insurer,
     git_cover_limit_zar, git_expiry, driver_licence_expiry)
  values ('${RACE_VEHICLE_ID}', '${RACE_TRANSPORTER_ID}', 'TEST-RACE-01',
          'GIT-RACE-001', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900)
  on conflict (id) do nothing;" >/dev/null 2>&1

# the leg of a previous run is removed and the load is put back to 1 000, so
# that every run of this script races from the same starting point
"${PSQL[@]}" -c "
  delete from public.legs where id = '${RACE_LEG_ID}';

  insert into public.loads (id, kind, status, customer_id, load_value_zar, notes)
  values ('${RACE_LOAD_ID}', 'LC', 'draft', '${CUSTOMER_ID}', 1000.00, 't race load')
  on conflict (id) do update
    set load_value_zar = excluded.load_value_zar, status = 'draft';" >/dev/null 2>&1

# session A: the leg goes onto the load and the transaction stays open
cat >"$work/race_a.sql" <<SQL
begin;
insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
values ('${RACE_LEG_ID}', '${RACE_LOAD_ID}', 1, '${RACE_TRANSPORTER_ID}',
        '${RACE_VEHICLE_ID}', current_date + 10);
select pg_sleep(2);
commit;
SQL
"${PSQL[@]}" -f "$work/race_a.sql" >"$work/race_a.out" 2>&1 &

# session B: the load goes up while the transaction of A is still open
sleep 0.5
"${PSQL[@]}" -c "update public.loads
                   set load_value_zar = 600000.00
                 where id = '${RACE_LOAD_ID}';" >"$work/race_b.out" 2>&1

wait

# the committed state may never hold a leg above the cover of its vehicle
violations="$("${PSQL[@]}" -c "
  select count(*)
    from public.legs l
    join public.loads lo on lo.id = l.load_id
    join public.transporter_vehicles v on v.id = l.vehicle_id
   where l.load_id = '${RACE_LOAD_ID}'
     and v.git_cover_limit_zar is not null
     and lo.load_value_zar is not null
     and lo.load_value_zar > v.git_cover_limit_zar
     and lo.status not in ('cancelled', 'delivered');" 2>/dev/null | head -n 1 | tr -d '[:space:]')"

if [ "${violations:-1}" = "0" ]; then
  result "ok - R1-8: concurrent leg insert and load value raise cannot bypass GIT"
else
  result "not ok - R1-8: concurrent leg insert and load value raise cannot bypass GIT (${violations:-0} legs above the cover of their vehicle)"
fi

# ---------------------------------------------------------------------------
# R1-8 (strengthened, round 2): the outcome of EVERY session
#
# The final state alone does not prove that the race was refused for the right
# reason: both race statements could have failed for another reason and the
# state would still be clean.  Exactly one of the two statements has to be
# refused with a GIT error and the other one has to succeed - no error at all.
#
# psql is run with -q, so a successful statement prints nothing and a refused
# statement prints "ERROR:  GIT: ...".
# ---------------------------------------------------------------------------
a_err="$(grep -c 'ERROR' "$work/race_a.out" 2>/dev/null || true)"
b_err="$(grep -c 'ERROR' "$work/race_b.out" 2>/dev/null || true)"
a_git="$(grep -c 'GIT:' "$work/race_a.out" 2>/dev/null || true)"
b_git="$(grep -c 'GIT:' "$work/race_b.out" 2>/dev/null || true)"
a_err="${a_err:-0}"; b_err="${b_err:-0}"; a_git="${a_git:-0}"; b_git="${b_git:-0}"

if { [ "$a_git" -ge 1 ] && [ "$b_git" -eq 0 ] && [ "$b_err" -eq 0 ]; } ||
   { [ "$b_git" -ge 1 ] && [ "$a_git" -eq 0 ] && [ "$a_err" -eq 0 ]; }; then
  result "ok - R1-8: exactly one race statement is refused with a GIT error and the other one succeeds"
else
  result "not ok - R1-8: exactly one race statement is refused with a GIT error and the other one succeeds (A: errors=${a_err} git=${a_git}, B: errors=${b_err} git=${b_git})"
fi

# ---------------------------------------------------------------------------
# P3-C02: the BEHAVIOURAL replacement of the source inspection of R1-S2c
#
# Two sessions race over ONE approval request: session A rejects the request
# while it holds the transaction open, session B performs the final step (the
# approval of the transporter) at the same time.
#
# The race has to end with ONE consistent decision:
#   * the request is REJECTED and NOT consumed, and the transporter is not
#     approved, or
#   * the request is APPROVED and CONSUMED, and the transporter is approved.
# The transporter may NEVER be approved on a request that is rejected or that
# is still pending, and a rejected request may never be consumed.
#
# The source inspection of the guard (the old R1-S2c) proved nothing about
# the behaviour - this race is the proof.
# ---------------------------------------------------------------------------
# THE FIXTURE OF THE RACE IS FRESH ON EVERY RUN (S3)
#
#   The request of the race is DECIDED by the race and it may never be
#   decided twice, so the fixture of the race may NOT be re-armed with the
#   same ids: the ids of the fixture carry the instant of the run (RUN_TAG)
#   and so do the mail and the SAGE code of the fixture.  The file may
#   therefore be run again on the same database and the race is a REAL race
#   on a fresh ground every time.
C_TRANSPORTER_ID="d8000000-0000-4000-8000-${RUN_TAG}"
C_REQUEST_ID="d8000001-0000-4000-8000-${RUN_TAG}"
C_ADMIN_ID="a0000100-0000-4000-8000-${RUN_TAG}"
C_MGMT1_ID="a0000101-0000-4000-8000-${RUN_TAG}"
C_MGMT2_ID="a0000102-0000-4000-8000-${RUN_TAG}"

# THE PRECONDITION OF THE RACE: the rows of the fixture may NOT exist yet
C_P3C02_CLASH="$(fixture_clash 'P3-C02' "
  select (select count(*) from public.approval_requests where id = '${C_REQUEST_ID}')
       + (select count(*) from public.transporters    where id = '${C_TRANSPORTER_ID}')
       + (select count(*) from auth.users where id in ('${C_ADMIN_ID}','${C_MGMT1_ID}','${C_MGMT2_ID}'))
       + (select count(*) from public.app_users where user_id in ('${C_ADMIN_ID}','${C_MGMT1_ID}','${C_MGMT2_ID}'));")"

# the users and the transporter of the race (the test files of the suite run
# in a transaction that is rolled back, so the users of the seed are not there)
"${PSQL[@]}" -c "
  insert into auth.users (id, email) values
    ('${C_ADMIN_ID}',  'race-admin-${RUN_TAG}@test.local'),
    ('${C_MGMT1_ID}', 'race-mgmt1-${RUN_TAG}@test.local'),
    ('${C_MGMT2_ID}', 'race-mgmt2-${RUN_TAG}@test.local');

  insert into public.app_users (user_id, role, active)
  values ('${C_ADMIN_ID}',  'administration', true),
         ('${C_MGMT1_ID}', 'management', true),
         ('${C_MGMT2_ID}', 'management', true);

  insert into public.transporters (id, name, sage_code, sage_name, status)
  values ('${C_TRANSPORTER_ID}', 'Test Race Transporter P3', 'TR-RACE-P3-${RUN_TAG}',
          'Test Race Transporter P3', 'draft');" >"$work/race_c_setup_users.out" 2>&1

# the request: administration raises it, management user 1 approves it (so the
# request is approved, unconsumed and decided by somebody else than the
# requester - the final step may be performed by management user 1)
cat >"$work/race_c_setup.sql" <<SQL
begin;
select set_config('request.jwt.claims', '{"sub":"${C_ADMIN_ID}","role":"authenticated"}', true);
set local role authenticated;
insert into public.approval_requests (id, operation, target_id)
values ('${C_REQUEST_ID}', 'transporter_approval', '${C_TRANSPORTER_ID}');
commit;

begin;
select set_config('request.jwt.claims', '{"sub":"${C_MGMT1_ID}","role":"authenticated"}', true);
set local role authenticated;
update public.approval_requests set status = 'approved' where id = '${C_REQUEST_ID}';
commit;
SQL
"${PSQL[@]}" -f "$work/race_c_setup.sql" >"$work/race_c_setup.out" 2>&1

# session A: the reject, the transaction stays open
cat >"$work/race_c_a.sql" <<SQL
begin;
select set_config('request.jwt.claims', '{"sub":"${C_MGMT2_ID}","role":"authenticated"}', true);
set local role authenticated;
update public.approval_requests set status = 'rejected' where id = '${C_REQUEST_ID}';
select pg_sleep(2);
commit;
SQL
"${PSQL[@]}" -f "$work/race_c_a.sql" >"$work/race_c_a.out" 2>&1 &

# session B: the final step, while the transaction of A is still open
sleep 0.5
cat >"$work/race_c_b.sql" <<SQL
begin;
select set_config('request.jwt.claims', '{"sub":"${C_MGMT1_ID}","role":"authenticated"}', true);
set local role authenticated;
update public.transporters set status = 'approved' where id = '${C_TRANSPORTER_ID}';
commit;
SQL
"${PSQL[@]}" -f "$work/race_c_b.sql" >"$work/race_c_b.out" 2>&1 &

wait

# the state of the race: the request and the transporter
race_state="$("${PSQL[@]}" -c "
  select coalesce((select status from public.approval_requests
                    where id = '${C_REQUEST_ID}'), 'missing') || '|' ||
         case when (select consumed_at from public.approval_requests
                     where id = '${C_REQUEST_ID}') is null
              then 'unconsumed' else 'consumed' end || '|' ||
         coalesce((select status from public.transporters
                    where id = '${C_TRANSPORTER_ID}'), 'missing');
" 2>/dev/null | head -n 1 | tr -d '[:space:]')"

# the transporter may never be approved on a request that is rejected or that
# is still pending, and a rejected request may never be consumed
consistent="$("${PSQL[@]}" -c "
  select case
           when (select status from public.transporters where id = '${C_TRANSPORTER_ID}') = 'approved'
             and (select status from public.approval_requests where id = '${C_REQUEST_ID}') <> 'approved'
             then 'no'
           when (select consumed_at from public.approval_requests where id = '${C_REQUEST_ID}') is not null
             and (select status from public.approval_requests where id = '${C_REQUEST_ID}') <> 'approved'
             then 'no'
           else 'yes'
         end;
" 2>/dev/null | head -n 1 | tr -d '[:space:]')"

# THE PRECONDITION OF THE CASE (S3): the fixture of the race has to be FRESH.
# A fixture that is already there would make the race a VACUOUS race - the
# state that is read would be the state of an EARLIER run and the assertion
# would prove nothing.  The case FAILS LOUDLY and the clash is named.
if [ -n "${C_P3C02_CLASH:-}" ]; then
  result "not ok - P3-C02: the race of the reject and the final step ends with ONE consistent decision (${C_P3C02_CLASH})"
  result "not ok - P3-C02: the transporter is never approved on a rejected or on a pending request, and a rejected request is never consumed (${C_P3C02_CLASH})"
else
  case "$race_state" in
    'rejected|unconsumed|draft'|'rejected|unconsumed|pending_approval')
      result "ok - P3-C02: the race of the reject and the final step ends with ONE consistent decision (the request is rejected and not consumed)"
      ;;
    'approved|consumed|approved')
      result "ok - P3-C02: the race of the reject and the final step ends with ONE consistent decision (the request is approved and consumed)"
      ;;
    *)
      result "not ok - P3-C02: the race of the reject and the final step ends with ONE consistent decision (the state is ${race_state:-unknown})"
      ;;
  esac

  if [ "${consistent:-no}" = "yes" ]; then
    result "ok - P3-C02: the transporter is never approved on a rejected or on a pending request, and a rejected request is never consumed"
  else
    result "not ok - P3-C02: the transporter is never approved on a rejected or on a pending request, and a rejected request is never consumed (the state is ${race_state:-unknown})"
  fi
fi

# ---------------------------------------------------------------------------
# P3R1-C1, P3R1-C2 and P3R1-C3: the CLOSURE RACES (Dennis, review round 1)
#
# The three races have the same shape: the setup puts a load worth 100 000
# with ONE leg on a truck with a valid GIT policy and a cover of 500 000, and
# two sessions race over the close of the load:
#   * P3R1-C1 - the close of the load against an operations edit of the leg
#     of that load;
#   * P3R1-C2 - the close of the load against a raise of the cargo value of
#     that load;
#   * P3R1-C3 - the close of the load against a cut of the cover of the
#     truck of that load.
#
# Every race ends in ONE consistent stored state: the assertion is on the
# state that is STORED, never on "no error".
#
# Every race of this section needs a ground of its own: the close of a load
# delivers the load AND its legs, and a delivered load may never be reopened
# and never be deleted - the setup of a second run in the same database can
# therefore not put the load back.  The ids of the races therefore carry the
# instant of the run (RUN_TAG), so that the file may be run again on the same
# database and every run is a REAL race.  The runner of the suite recreates
# the database before it runs this script all the same.
#
# The setup of the three races needs the operations user - the seed of the
# test files runs in a transaction that is rolled back, so the user of the
# seed is not there.
# ---------------------------------------------------------------------------
# THE USERS OF THE RACES ARE FRESH ON EVERY RUN (S3)
#
#   The users of the races are part of the fixture: their ids carry the
#   instant of the run and so do their mails, so that the file may be run
#   again on the same database and the users of an earlier run are never
#   reused.
RACE_OPS_ID="a0000200-0000-4000-8000-${RUN_TAG}"
RACE_ADMIN1_ID="a0000201-0000-4000-8000-${RUN_TAG}"
RACE_ADMIN2_ID="a0000202-0000-4000-8000-${RUN_TAG}"

"${PSQL[@]}" -c "
  insert into auth.users (id, email) values
    ('${RACE_OPS_ID}', 'race-operations-${RUN_TAG}@test.local'),
    ('${RACE_ADMIN1_ID}', 'race-admin1-${RUN_TAG}@test.local'),
    ('${RACE_ADMIN2_ID}', 'race-admin2-${RUN_TAG}@test.local');

  insert into public.app_users (user_id, role, active)
  values ('${RACE_OPS_ID}', 'operations', true);

  insert into public.app_users (user_id, role, active)
  values ('${RACE_ADMIN1_ID}', 'administration', true),
         ('${RACE_ADMIN2_ID}', 'administration', true);" >"$work/race_r1_users.out" 2>&1

# ---------------------------------------------------------------------------
# closure_race_setup - the setup of a closure race
#
#   $1 the transporter, $2 the truck, $3 the load, $4 the leg,
#   $5 the name of the transporter, $6 the registration of the truck,
#   $7 the GIT policy number of the truck
#
# The setup is self contained - it does not use the rows of the loadcon test
# and it does not use the rows of the R1-8 race.
#
# THE FIXTURE OF A CLOSURE RACE IS FRESH ON EVERY RUN (S3)
#
#   The close of the race DELIVERS the load and its leg, and a delivered load
#   may never be reopened and may never be deleted - so the setup may NOT put
#   the fixture back: the ids of the fixture carry the instant of the run and
#   so do the registration and the GIT policy number of the truck (they are
#   unique keys of their tables).  The setup therefore NEVER deletes and
#   NEVER relies on `on conflict`: the precondition of the case proves that
#   the fixture is fresh.
#
# The load is born draft (the guard of the loads) and is activated after the
# leg is there: an LC is activated only when it has exactly one leg and that
# leg passes the GIT check.
# ---------------------------------------------------------------------------
closure_race_setup() {
  "${PSQL[@]}" -c "
    insert into public.transporters (id, name, sage_code, sage_name, status)
    values ('$1', '$5', 'TR-$7', '$5', 'draft');

    insert into public.transporter_vehicles
      (id, transporter_id, registration, git_policy_number, git_insurer,
       git_cover_limit_zar, git_expiry, driver_licence_expiry)
    values ('$2', '$1', '$6', '$7', 'Test Insurer', 500000.00,
            current_date + 3650, current_date + 900);" >/dev/null 2>&1

  "${PSQL[@]}" -c "
    insert into public.loads (id, kind, status, customer_id, load_value_zar, notes)
    values ('$3', 'LC', 'draft', '${CUSTOMER_ID}', 100000.00, 'closure race load');" >/dev/null 2>&1

  # the one leg of the load: the truck of the race and a delivery date that
  # the policy of the truck covers
  "${PSQL[@]}" -c "
    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id,
                             delivery_date, status)
    values ('$4', '$3', 1, '$1', '$2', current_date + 30, 'planned');" >/dev/null 2>&1

  "${PSQL[@]}" -c "
    update public.loads set status = 'active' where id = '$3';" >/dev/null 2>&1
}

# ---------------------------------------------------------------------------
# P3R1-C1: the close of a load and an operations leg edit end in one
# consistent state
#
# Session A closes the load (status 'delivered'), session B (operations)
# moves the delivery date of the leg of that load.
#
# THE ROOT CAUSE (unchanged in this round): the two statements of this race
# DEADLOCK against each other in the schema of today.  The close of a load
# takes the load FOR UPDATE and then the leg (the trigger that delivers the
# legs), while the edit of a leg takes the leg FIRST (the row lock of the
# UPDATE is taken before the BEFORE trigger runs) and then the load (the GIT
# lock of the leg, private.git_lock_leg inside private.legs_guard).  The two
# paths lock in the OPPOSITE order, so PostgreSQL aborts ONE of the two
# transactions with "deadlock detected".  The lock order of PR1 is NOT
# changed in this round - that is a change of its own and it is flagged for
# the round 2.
#
# THE DECISION OF THE OWNER (review round 1): the race has TWO consistent
# outcomes and the assertion accepts BOTH of them - it fails on every
# outcome that is NOT consistent.  The assertion is on the state that is
# STORED and on the OUTPUT of the two sessions:
#
#   outcome 1 - the close won the race: A committed, the load is
#     'delivered', the leg is 'delivered' as well (the close delivers ALL
#     the legs of a load) and the leg still carries its ORIGINAL delivery
#     date.  B was either refused by the delivered lock (a delivered leg
#     may not be changed - "may not be changed by") or aborted by the
#     deadlock ("deadlock detected").
#   outcome 2 - the edit won the race: A was aborted with "deadlock
#     detected", the load is still 'active', the leg is still 'planned' and
#     it carries the NEW delivery date of B.
#   outcome 3 - the edit of B was committed BEFORE the close of A even
#     started: both sessions committed, the load is 'delivered', the leg is
#     'delivered' and it carries the NEW delivery date of B.  That is a
#     legitimate SERIAL order (B first, A second) and not a bug - the two
#     sessions start in the background, so the edit of B sometimes runs to
#     its commit before the close of A takes its first lock.  The order is
#     PROVED by the output of the two sessions: A reads the leg without a
#     lock before its close (A_PRE is 'new' only when the commit of B has
#     already happened).  The CLOCKS of the sessions are NOT part of the proof
#     (S2 of the review round 2 - the owner accepts the deadlock).
#
# ALL THREE outcomes leave a CONSISTENT database: the transaction that lost
# the deadlock changed NOTHING (it was rolled back in full) and it is
# RETRYABLE - the loser may simply run its statement again.  This is the
# same class as the race d of PR1/PR2 and the R4 deadlock that the owner
# accepted as clean ("deadlock, one aborted, consistent").
#
# EVERY other outcome is NOT ok and prints the state and the error lines of
# both sessions: a delivered load with an open leg, a delivered leg with a
# changed date that was NOT committed first, both sessions committed without
# that order, or an error that is neither the refusal of the lock nor the
# deadlock.
# ---------------------------------------------------------------------------
# THE FIXTURE OF THE RACE OF THE CLOSE (P3R1-C1) IS FRESH ON EVERY RUN
#
#   The close of the race DELIVERS the load and its leg, and a delivered load
#   may never be reopened and never be deleted - the setup of a second run in
#   the same database can therefore not put the load back.  The ids of this
#   race therefore carry the instant of the run: every run of this file gets
#   its own load, its own leg, its own truck and its own transporter, and the
#   race is a REAL race every time.
C1_TRANSPORTER_ID="b0000000-0000-4000-8000-${RUN_TAG}"
C1_VEHICLE_ID="f0000000-0000-4000-8000-${RUN_TAG}"
C1_LOAD_ID="10000000-0000-4000-8000-${RUN_TAG}"
C1_LEG_ID="20000000-0000-4000-8000-${RUN_TAG}"

closure_race_setup "${C1_TRANSPORTER_ID}" "${C1_VEHICLE_ID}" "${C1_LOAD_ID}" \
                   "${C1_LEG_ID}" 'Test Race Transporter R1' "TEST-RACE-R1-01-${RUN_TAG}" \
                   "GIT-RACE-R1-${RUN_TAG}"

# session A: the close of the load, the transaction stays open
#
# The session RECORDS the order of the two sessions: the state of the leg
# before the close of A starts (A_PRE) and the clock at the start of the close
# (A_TS).  The leg is read without a lock, so A sees the NEW delivery date
# only when the commit of B has already happened - that is the marker of the
# third outcome (B first, A second).  The CLOCKS are NOT part of the decision
# any more (S2 of the review round 2) - they are printed in the message of a
# failure only.
cat >"$work/race_c1_a.sql" <<SQL
begin;
select 'A_PRE=' || coalesce((select case when delivery_date = current_date + 40 then 'new' else 'orig' end
                                 from public.legs where id = '${C1_LEG_ID}'), 'missing');
select 'A_TS=' || clock_timestamp();
update public.loads set status = 'delivered' where id = '${C1_LOAD_ID}';
select pg_sleep(2);
commit;
SQL
"${PSQL[@]}" -f "$work/race_c1_a.sql" >"$work/race_c1_a.out" 2>&1 &

# session B: the edit of the leg, as the operations user, while the
# transaction of A is still open
#
# The session records the clock at the end of its edit (B_TS): the commit of B
# follows immediately.  The clock is NOT part of the decision any more (S2 of
# the review round 2) - it is printed in the message of a failure only.
cat >"$work/race_c1_b.sql" <<SQL
begin;
select set_config('request.jwt.claims', json_build_object('sub','${RACE_OPS_ID}','role','authenticated')::text, true);
select set_config('role','authenticated', true);
update public.legs set delivery_date = current_date + 40 where id = '${C1_LEG_ID}';
select 'B_TS=' || clock_timestamp();
commit;
SQL
"${PSQL[@]}" -f "$work/race_c1_b.sql" >"$work/race_c1_b.out" 2>&1 &

wait

# the state of the race: the status of the load, the status of its leg and
# the delivery date of the leg - 'orig' is the date of the setup, 'new' is
# the date that session B wanted
race_state="$("${PSQL[@]}" -c "
  select coalesce((select status from public.loads
                    where id = '${C1_LOAD_ID}'), 'missing') || '|' ||
         coalesce((select status from public.legs
                    where id = '${C1_LEG_ID}'), 'missing') || '|' ||
         coalesce((select case
                            when delivery_date = current_date + 30 then 'orig'
                            when delivery_date = current_date + 40 then 'new'
                            else 'other'
                          end
                     from public.legs where id = '${C1_LEG_ID}'), 'missing');
" 2>/dev/null | head -n 1 | tr -d '[:space:]')"

load_status="${race_state%%|*}"
race_rest="${race_state#*|}"
leg_status="${race_rest%%|*}"
leg_date="${race_rest##*|}"

# the error lines of the two sessions
a_errors="$(grep -i 'error' "$work/race_c1_a.out" | head -n 3 | tr '\n' ' ' | sed 's/[[:space:]]*$//')"
b_errors="$(grep -i 'error' "$work/race_c1_b.out" | head -n 3 | tr '\n' ' ' | sed 's/[[:space:]]*$//')"

# the kind of the error of each session: none, the deadlock, the refusal of
# the delivered lock or ANY other error
a_kind='none'
if [ -n "$a_errors" ]; then
  case "$a_errors" in
    *"deadlock detected"*) a_kind='deadlock' ;;
    *)                    a_kind='other' ;;
  esac
fi

b_kind='none'
if [ -n "$b_errors" ]; then
  case "$b_errors" in
    *"deadlock detected"*)   b_kind='deadlock' ;;
    *"may not be changed by"*) b_kind='refused' ;;
    *)                      b_kind='other' ;;
  esac
fi

# the ORDER of the two sessions
#
# Both sessions start in the background, so sometimes the edit of B runs and
# COMMITS before the close of A starts.  That is a legitimate serial order
# (B first, A second) and not a bug: the close of A then closes the leg that
# already carries the new delivery date of B.
#
# S2 of the review round 2 (Dennis): the CLOCKS (B_TS and A_TS) are NOT part
# of the decision any more.  The outcome 3 ("the leg is delivered and it
# carries the new delivery date of operations") is a consistent serial
# outcome BY CONSTRUCTION - the two sessions are serialised by the locks of
# the database, so the leg can only carry the new date when the commit of B
# was the first one - and the owner accepts the deadlock of this race.
#
# The markers of the two sessions (A_PRE, B_TS and A_TS) are still read: they
# are printed in the message of a failure, for the reader.
a_pre="$(sed -n 's/^A_PRE=//p' "$work/race_c1_a.out" | head -n 1)"
b_ts="$(sed -n 's/^B_TS=//p' "$work/race_c1_b.out" | head -n 1)"
a_ts="$(sed -n 's/^A_TS=//p' "$work/race_c1_a.out" | head -n 1)"

if [ "$load_status" = "delivered" ] && [ "$leg_status" = "delivered" ] \
   && [ "$leg_date" = "orig" ] && [ "$a_kind" = "none" ] \
   && { [ "$b_kind" = "deadlock" ] || [ "$b_kind" = "refused" ]; }; then
  # outcome 1: the close of the load won the race
  if [ "$b_kind" = "deadlock" ]; then
    result "ok - P3R1-C1: the close of a load and an operations leg edit end in one consistent state (outcome 1: the close won, the leg is delivered with its original delivery date and the edit of operations was aborted by the deadlock - it is retryable)"
  else
    result "ok - P3R1-C1: the close of a load and an operations leg edit end in one consistent state (outcome 1: the close won, the leg is delivered with its original delivery date and the edit of operations was refused by the delivered lock)"
  fi
elif [ "$load_status" = "active" ] && [ "$leg_status" = "planned" ] \
     && [ "$leg_date" = "new" ] && [ "$a_kind" = "deadlock" ]; then
  # outcome 2: the edit of the leg won the race and the close was aborted
  result "ok - P3R1-C1: the close of a load and an operations leg edit end in one consistent state (outcome 2: the close was aborted by the deadlock and is retryable, the load is still active and the leg is still open with the new delivery date of operations)"
elif [ "$load_status" = "delivered" ] && [ "$leg_status" = "delivered" ] \
     && [ "$leg_date" = "new" ] && [ "$a_kind" = "none" ] \
     && [ "$b_kind" = "none" ]; then
  # outcome 3: the edit of operations was committed FIRST and the close of the
  # load ran after it - a legitimate serial order and not a bug
  result "ok - P3R1-C1: the close of a load and an operations leg edit end in one consistent state (outcome 3: the edit of operations was committed BEFORE the close of the load started - the load is delivered, the leg is delivered with the new delivery date of operations and both sessions committed)"
else
  result "not ok - P3R1-C1: the close of a load and an operations leg edit end in one consistent state (state=${race_state:-unknown} A=[${a_errors:-no error}] B=[${b_errors:-no error}] order=[A_PRE=${a_pre:-none} B_TS=${b_ts:-none} A_TS=${a_ts:-none}])"
fi

# ---------------------------------------------------------------------------
# P3R1-C2: the close of a load and a cargo value change end in one
# consistent state
#
# Session A closes the load (status 'delivered'), session B (operations)
# raises the cargo value of that load to 900 000 - above the cover of the
# truck (500 000).
#
# The end state has to be consistent: the load is delivered and the value
# that is stored is still covered by the cover of the truck.  Both orders
# end there: when the close wins, the lock of the delivered load refuses the
# edit of operations, and when the raise is tried first, the GIT re-check of
# a load that is not finished refuses it.
# ---------------------------------------------------------------------------
# THE FIXTURE OF THE RACE IS FRESH ON EVERY RUN (S3)
#
#   The close of the race DELIVERS the load and its leg and a delivered load
#   may never be reopened and may never be deleted - the fixture of the race
#   may therefore NOT be re-armed: its ids carry the instant of the run (and
#   so do the registration and the GIT policy number of the truck).  The
#   precondition of the case PROVES that the fixture is fresh - a fixture
#   that is already there would make the race a VACUOUS race.
C2_TRANSPORTER_ID="b0000200-0000-4000-8000-${RUN_TAG}"
C2_VEHICLE_ID="f0000200-0000-4000-8000-${RUN_TAG}"
C2_LOAD_ID="10000200-0000-4000-8000-${RUN_TAG}"
C2_LEG_ID="20000200-0000-4000-8000-${RUN_TAG}"

# THE PRECONDITION OF THE RACE: the rows of the fixture may NOT exist yet
C_P3R1C2_CLASH="$(fixture_clash 'P3R1-C2' "
  select (select count(*) from public.transporters       where id = '${C2_TRANSPORTER_ID}')
       + (select count(*) from public.transporter_vehicles where id = '${C2_VEHICLE_ID}')
       + (select count(*) from public.loads               where id = '${C2_LOAD_ID}')
       + (select count(*) from public.legs                where id = '${C2_LEG_ID}');")"

closure_race_setup "${C2_TRANSPORTER_ID}" "${C2_VEHICLE_ID}" "${C2_LOAD_ID}" \
                   "${C2_LEG_ID}" 'Test Race Transporter R2' "TEST-RACE-R2-01-${RUN_TAG}" \
                   "GIT-RACE-R2-${RUN_TAG}"

# session A: the close of the load, the transaction stays open
cat >"$work/race_c2_a.sql" <<SQL
begin;
update public.loads set status = 'delivered' where id = '${C2_LOAD_ID}';
select pg_sleep(2);
commit;
SQL
"${PSQL[@]}" -f "$work/race_c2_a.sql" >"$work/race_c2_a.out" 2>&1 &

# session B: the raise of the cargo value, as the operations user, while the
# transaction of A is still open
cat >"$work/race_c2_b.sql" <<SQL
begin;
select set_config('request.jwt.claims', json_build_object('sub','${RACE_OPS_ID}','role','authenticated')::text, true);
select set_config('role','authenticated', true);
update public.loads set load_value_zar = 900000.00 where id = '${C2_LOAD_ID}';
commit;
SQL
"${PSQL[@]}" -f "$work/race_c2_b.sql" >"$work/race_c2_b.out" 2>&1 &

wait

# the state of the race: the status of the load and the value that is stored
race_state="$("${PSQL[@]}" -c "
  select coalesce((select status from public.loads
                    where id = '${C2_LOAD_ID}'), 'missing') || '|' ||
         coalesce((select load_value_zar from public.loads
                    where id = '${C2_LOAD_ID}')::text, 'missing');
" 2>/dev/null | head -n 1 | tr -d '[:space:]')"

load_status="${race_state%%|*}"
load_value="${race_state##*|}"

# the stored value may never be above the cover of the truck (500 000) and
# the load has to be delivered
consistent="$("${PSQL[@]}" -c "
  select case
           when (select status from public.loads where id = '${C2_LOAD_ID}') = 'delivered'
             and coalesce((select load_value_zar from public.loads
                            where id = '${C2_LOAD_ID}') <= 500000, false)
           then 'yes'
           else 'no'
         end;
" 2>/dev/null | head -n 1 | tr -d '[:space:]')"

# THE PRECONDITION OF THE CASE (S3): the fixture of the race has to be FRESH.
# A fixture that is already there would make the race a VACUOUS race - the
# state that is read would be the state of an EARLIER run and the assertion
# would prove nothing.  The case FAILS LOUDLY and the clash is named.
if [ -n "${C_P3R1C2_CLASH:-}" ]; then
  result "not ok - P3R1-C2: the close of a load and a cargo value change end in one consistent state (${C_P3R1C2_CLASH})"
else
  if [ "${consistent:-no}" = "yes" ]; then
    result "ok - P3R1-C2: the close of a load and a cargo value change end in one consistent state"
  else
    result "not ok - P3R1-C2: the close of a load and a cargo value change end in one consistent state (status=${load_status:-unknown} value=${load_value:-unknown})"
  fi
fi

# ---------------------------------------------------------------------------
# P3R1-C3: a cover cut on the truck and the close of the load end in one
# consistent state
#
# Session A closes the load (status 'delivered'), session B (administration)
# cuts the cover of the truck of that load to 1 000 - far below the value of
# the load (100 000).
#
# THE END STATE has to be consistent:
#   * the load is 'delivered' - the leg of that load carries the GIT snapshot
#     of the truck: the cover of the snapshot is NOT NULL and it covers the
#     value of the load (100 000).  A NULL snapshot is a FAILURE: the close of
#     a load has to take the snapshot of the truck of its leg;
#   * the load is NOT delivered - the cut was refused (the GIT re-check of the
#     vehicle re-checks the leg of the open load) and the cover of the truck
#     is still the cover of the setup (500 000).
#
# N5 OF THE REVIEW ROUND 2 (Dennis): the cover cut ran as the OPERATIONS user
# and the RLS of public.transporter_vehicles names administration and
# management only - so the cut changed NO row and raised NO error: the race
# never ran and the assertion was VACUOUS.  Session B runs as an
# ADMINISTRATION user now and it REPORTS the number of the rows it changed:
#   B_ROWS=1 - the cut went through;
#   B_ROWS=0 without an error - the vacuous case (the RLS no-op) and a
#              FAILURE;
#   an error that mentions GIT (or the cover or the expiry) - the cut was
#              refused by the GIT or by the lock of the rows and that is a
#              consistent outcome.
# ---------------------------------------------------------------------------
# THE FIXTURE OF THE RACE IS FRESH ON EVERY RUN (S3)
#
#   The close of the race DELIVERS the load and its leg and a delivered load
#   may never be reopened and may never be deleted - the fixture of the race
#   may therefore NOT be re-armed: its ids carry the instant of the run (and
#   so do the registration and the GIT policy number of the truck).  The
#   precondition of the case PROVES that the fixture is fresh - a fixture
#   that is already there would make the race a VACUOUS race.
C3_TRANSPORTER_ID="b0000300-0000-4000-8000-${RUN_TAG}"
C3_VEHICLE_ID="f0000300-0000-4000-8000-${RUN_TAG}"
C3_LOAD_ID="10000300-0000-4000-8000-${RUN_TAG}"
C3_LEG_ID="20000300-0000-4000-8000-${RUN_TAG}"

# THE PRECONDITION OF THE RACE: the rows of the fixture may NOT exist yet
C_P3R1C3_CLASH="$(fixture_clash 'P3R1-C3' "
  select (select count(*) from public.transporters       where id = '${C3_TRANSPORTER_ID}')
       + (select count(*) from public.transporter_vehicles where id = '${C3_VEHICLE_ID}')
       + (select count(*) from public.loads               where id = '${C3_LOAD_ID}')
       + (select count(*) from public.legs                where id = '${C3_LEG_ID}');")"

closure_race_setup "${C3_TRANSPORTER_ID}" "${C3_VEHICLE_ID}" "${C3_LOAD_ID}" \
                   "${C3_LEG_ID}" 'Test Race Transporter R3' "TEST-RACE-R3-01-${RUN_TAG}" \
                   "GIT-RACE-R3-${RUN_TAG}"

# session A: the close of the load, the transaction stays open
cat >"$work/race_c3_a.sql" <<SQL
begin;
update public.loads set status = 'delivered' where id = '${C3_LOAD_ID}';
select pg_sleep(2);
commit;
SQL
"${PSQL[@]}" -f "$work/race_c3_a.sql" >"$work/race_c3_a.out" 2>&1 &

# session B: the cut of the cover, as the ADMINISTRATION user, while the
# transaction of A is still open
#
# The number of the rows that the UPDATE really changed is written out: a cut
# that changed NOTHING (and that raised no error) is the RLS no-op of the
# review round 1 and it is NOT ok.
cat >"$work/race_c3_b.sql" <<SQL
begin;
select set_config('request.jwt.claims', json_build_object('sub','${RACE_ADMIN1_ID}','role','authenticated')::text, true);
select set_config('role','authenticated', true);
with u as (
  update public.transporter_vehicles set git_cover_limit_zar = 1000.00
   where id = '${C3_VEHICLE_ID}'
  returning 1)
select 'B_ROWS=' || count(*) from u;
commit;
SQL
"${PSQL[@]}" -f "$work/race_c3_b.sql" >"$work/race_c3_b.out" 2>&1 &

wait

# the state of the race: the status of the load, the cover that is stored and
# the cover of the snapshot of the leg
race_state="$("${PSQL[@]}" -c "
  select coalesce((select status from public.loads
                    where id = '${C3_LOAD_ID}'), 'missing') || '|' ||
         coalesce((select git_cover_limit_zar from public.transporter_vehicles
                    where id = '${C3_VEHICLE_ID}')::text, 'missing') || '|' ||
         coalesce((select git_snapshot_cover_limit_zar from public.legs
                    where id = '${C3_LEG_ID}')::text, 'NULL');
" 2>/dev/null | head -n 1 | tr -d '[:space:]')"

load_status="${race_state%%|*}"
race_rest="${race_state#*|}"
cover="${race_rest%%|*}"
snapshot="${race_rest##*|}"

# the statement of session B has to have DONE something: it changed exactly
# one row, or it was refused by the GIT or by the lock of the rows.  A change
# of NO row without an error is the vacuous case of the review round 1 (the
# RLS of the operations user) and it is a FAILURE.
b_rows="$(sed -n 's/^B_ROWS=//p' "$work/race_c3_b.out" | head -n 1 | tr -d '[:space:]')"
b3_errors="$(grep -i 'error' "$work/race_c3_b.out" | head -n 3 | tr '\n' ' ' | sed 's/[[:space:]]*$//')"

b_effect='none'
if [ "${b_rows:-0}" = "1" ]; then
  b_effect='changed'
elif [ -n "${b3_errors:-}" ]; then
  case "$b3_errors" in
    *GIT*|*cover*|*expir*) b_effect='refused' ;;
    # the DEADLOCK of this race is the same class as the one of P3R1-C1: the
    # close of the load takes the load and then the leg, the cut of the cover
    # takes the vehicle and then the load - the transaction that loses the
    # deadlock changed NOTHING and it is RETRYABLE, so it is a consistent
    # outcome and not a failure (the owner accepts the deadlock)
    *"deadlock detected"*) b_effect='deadlock' ;;
    *)                     b_effect='other' ;;
  esac
fi

# the state that is STORED: a delivered load keeps the snapshot of the truck
# of its leg (and that snapshot covers the value of the load), an open load
# keeps a cover that still covers its value (the cut was refused)
consistent="$("${PSQL[@]}" -c "
  select case
           when (select status from public.loads where id = '${C3_LOAD_ID}') = 'delivered'
             then case
                    when (select git_snapshot_cover_limit_zar from public.legs
                           where id = '${C3_LEG_ID}') is not null
                     and (select git_snapshot_cover_limit_zar from public.legs
                           where id = '${C3_LEG_ID}') >= 100000
                    then 'yes' else 'no' end
           when (select git_cover_limit_zar from public.transporter_vehicles
                  where id = '${C3_VEHICLE_ID}') = 500000
             then 'yes'
           else 'no'
         end;
" 2>/dev/null | head -n 1 | tr -d '[:space:]')"

# THE PRECONDITION OF THE CASE (S3): the fixture of the race has to be FRESH.
# A fixture that is already there would make the race a VACUOUS race - the
# state that is read would be the state of an EARLIER run and the assertion
# would prove nothing.  The case FAILS LOUDLY and the clash is named.
if [ -n "${C_P3R1C3_CLASH:-}" ]; then
  result "not ok - P3R1-C3: a cover cut on the truck and the close of the load end in one consistent state (${C_P3R1C3_CLASH})"
elif [ "${b_effect:-none}" != "changed" ] && [ "${b_effect:-none}" != "refused" ] \
   && [ "${b_effect:-none}" != "deadlock" ]; then
  result "not ok - P3R1-C3: a cover cut on the truck and the close of the load end in one consistent state (the cut of session B changed NO row and raised NO error - the RLS no-op of the review round 1: rows=[${b_rows:-none}] errors=[${b3_errors:-no error}])"
elif [ "${consistent:-no}" = "yes" ]; then
  case "${b_effect:-none}" in
    changed)
      result "ok - P3R1-C3: a cover cut on the truck and the close of the load end in one consistent state (the cut of session B changed a row - administration may update a truck)" ;;
    refused)
      result "ok - P3R1-C3: a cover cut on the truck and the close of the load end in one consistent state (the cut of session B was refused by the GIT or by the lock - and not by the RLS)" ;;
    deadlock)
      result "ok - P3R1-C3: a cover cut on the truck and the close of the load end in one consistent state (the cut of session B lost the deadlock of the race - it changed nothing and it is retryable)" ;;
    *)
      result "ok - P3R1-C3: a cover cut on the truck and the close of the load end in one consistent state" ;;
  esac
else
  result "not ok - P3R1-C3: a cover cut on the truck and the close of the load end in one consistent state (status=${load_status:-unknown} cover=${cover:-unknown} snapshot=${snapshot:-unknown} B=[${b3_errors:-no error}])"
fi

# ---------------------------------------------------------------------------
# P3R2-C4 and P3R2-C5: the race of a compliance document against the move of
# its truck (C4) or of its driver (C5) to another transporter
#
# THE BUG (must-fix N4 of the review round 2): the guard of a compliance
# document (private.compliance_document_guard) reads the transporter of the
# vehicle (or of the driver) WITHOUT a row lock, and the guard of the vehicle
# (or of the driver) refuses a move only when a document is ALREADY
# COMMITTED.  Under READ COMMITTED a concurrent move and a concurrent insert
# of a document therefore BOTH commit: the document ends up on the FIRST
# transporter while the truck (or the driver) is already on the SECOND one.
# A document is the EVIDENCE of one transporter - that state is NOT consistent.
#
# Every test races BOTH orders of the two sessions:
#   race 1 - the move comes first: session A moves the truck (or the driver)
#     and holds its transaction open, session B inserts the document;
#   race 2 - the document comes first: session B inserts the document and
#     holds its transaction open, session A moves the truck (or the driver).
#
# THE START ORDER IS PROVEN AND NEVER SLEPT ON: every session has an
# application name of its own and the script polls the catalogue until the
# row lock of the moved row is held by session A (the xid of the row is the
# xid of the open transaction of A) or until session B has written its row
# and has not committed.  When the order can not be proven the test FAILS
# LOUDLY and the second session is NOT started on a guess.
#
# THE ASSERTION is on the state that is STORED: it may NEVER be true that a
# compliance document of the first transporter exists AND the truck (or the
# driver) is on the second transporter.  A refusal of one of the two sessions
# (the document was refused, or the move was refused) leaves a consistent
# database and it is accepted.
# ---------------------------------------------------------------------------
C4_T1_ID='ea000000-0000-4000-8000-000000000001'
C4_T2_ID='ea000000-0000-4000-8000-000000000002'
C4_VEHICLE_ID='ea000000-0000-4000-8000-000000000003'
C4_DOCUMENT_ID='ea000000-0000-4000-8000-000000000004'
C5_T1_ID='e5000000-0000-4000-8000-000000000001'
C5_T2_ID='e5000000-0000-4000-8000-000000000002'
C5_DRIVER_ID='e5000000-0000-4000-8000-000000000003'
C5_DOCUMENT_ID='e5000000-0000-4000-8000-000000000004'

# the setup of the two races: two transporters for every test, a truck on the
# first one and a driver on the first one.  The setup runs as postgres (the
# rules under test are the rules of the concurrency, not the RLS of the setup).
"${PSQL[@]}" -c "
  insert into public.transporters (id, name, sage_code, sage_name, status)
  values ('${C4_T1_ID}', 'Test Race Transporter C4', 'TR-RACE-C4-1',
          'Test Race Transporter C4', 'draft'),
         ('${C4_T2_ID}', 'Test Race Transporter C4 B', 'TR-RACE-C4-2',
          'Test Race Transporter C4 B', 'draft'),
         ('${C5_T1_ID}', 'Test Race Transporter C5', 'TR-RACE-C5-1',
          'Test Race Transporter C5', 'draft'),
         ('${C5_T2_ID}', 'Test Race Transporter C5 B', 'TR-RACE-C5-2',
          'Test Race Transporter C5 B', 'draft')
  on conflict (id) do nothing;

  insert into public.transporter_vehicles
    (id, transporter_id, registration, git_policy_number, git_insurer,
     git_cover_limit_zar, git_expiry, driver_licence_expiry)
  values ('${C4_VEHICLE_ID}', '${C4_T1_ID}', 'TEST-RACE-C4-01', 'GIT-RACE-C4-01',
          'Test Insurer', 500000.00, current_date + 3650, current_date + 900)
  on conflict (id) do nothing;

  insert into public.transporter_drivers
    (id, transporter_id, full_name, licence_number, licence_expiry)
  values ('${C5_DRIVER_ID}', '${C5_T1_ID}', 'Test Race Driver C5',
          'LIC-RACE-C5-01', current_date + 900)
  on conflict (id) do nothing;" >/dev/null 2>&1

# ---------------------------------------------------------------------------
# compliance_move_race - the two races of one compliance document against the
# move of its row to another transporter
#
# The globals of the caller (the function reads them):
#   RACE_TAG     - the suffix of the application names and of the files
#   RACE_TABLE   - the table of the moved row
#   RACE_ROW_ID  - the moved row
#   RACE_DOC_ID  - the document of the race
#   RACE_T1_ID   - the transporter of the row and of the document
#   RACE_T2_ID   - the transporter the row is moved to
#   RACE_DOC_COL - the column of the document that names the row
#   RACE_USER_A  - the administration user of session A
#   RACE_USER_B  - the administration user of session B
#
# The function sets:
#   RACE_FAILURE - the reason of the failure (empty when the two races are
#                  consistent)
#   RACE_DETAIL  - the state and the errors of the sessions
# ---------------------------------------------------------------------------
compliance_move_race() {
  RACE_FAILURE=''
  RACE_DETAIL=''

  # THE FIXTURE OF THE RACE IS PUT BACK BEFORE THE RACE: the document of an
  # earlier run of this file (the file may be run again on the same
  # database) is removed and the row is moved back to the first transporter.
  # Without this the move of race 1 would be refused by the document of the
  # earlier run and the race would never happen.
  "${PSQL[@]}" -c "
    delete from public.compliance_documents where id = '${RACE_DOC_ID}';
    update public.${RACE_TABLE}
       set transporter_id = '${RACE_T1_ID}'
     where id = '${RACE_ROW_ID}';" >/dev/null 2>&1

  # ---- race 1: the move of the row comes first ----------------------------
  cat >"$work/race_${RACE_TAG}_a1.sql" <<SQL
begin;
select set_config('request.jwt.claims', json_build_object('sub','${RACE_USER_A}','role','authenticated')::text, true);
select set_config('role','authenticated', true);
update public.${RACE_TABLE} set transporter_id = '${RACE_T2_ID}' where id = '${RACE_ROW_ID}';
select pg_sleep(5);
commit;
SQL
  PGAPPNAME="race_${RACE_TAG}_a" "${PSQL[@]}" -f "$work/race_${RACE_TAG}_a1.sql" \
    >"$work/race_${RACE_TAG}_a1.out" 2>&1 &
  a1_pid=$!

  # the ORDER is PROVEN: the xid of the moved row is the xid of the OPEN
  # transaction of session A - A holds the row lock of the row
  proven='no'
  for _ in $(seq 1 100); do
    held="$("${PSQL[@]}" -c "
      select count(*)
        from public.${RACE_TABLE} r, pg_stat_activity a
       where r.id = '${RACE_ROW_ID}'
         and a.application_name = 'race_${RACE_TAG}_a'
         and a.backend_xid is not null
         and r.xmax::text::bigint = a.backend_xid::text::bigint;" 2>/dev/null \
      | head -n 1 | tr -d '[:space:]')"
    if [ "${held:-0}" = "1" ]; then
      proven='yes'
      break
    fi
    sleep 0.2
  done

  if [ "$proven" = "yes" ]; then
    # session B inserts the document while A holds the lock of the row
    cat >"$work/race_${RACE_TAG}_b1.sql" <<SQL
begin;
select set_config('request.jwt.claims', json_build_object('sub','${RACE_USER_B}','role','authenticated')::text, true);
select set_config('role','authenticated', true);
insert into public.compliance_documents
  (id, transporter_id, ${RACE_DOC_COL}, document_type, object_name)
values ('${RACE_DOC_ID}', '${RACE_T1_ID}', '${RACE_ROW_ID}', 'git_policy',
        'transporters/${RACE_T1_ID}/compliance/${RACE_DOC_ID}');
commit;
SQL
    PGAPPNAME="race_${RACE_TAG}_b" "${PSQL[@]}" -f "$work/race_${RACE_TAG}_b1.sql" \
      >"$work/race_${RACE_TAG}_b1.out" 2>&1 &
    b1_pid=$!
    wait "$b1_pid"
    wait "$a1_pid"
  else
    # the order was NOT proven: the second session is NOT started on a guess
    wait "$a1_pid" 2>/dev/null
    RACE_FAILURE="race 1 (the move first): the row lock of session A was never taken - the order of the race was NOT proven"
    RACE_DETAIL="race 1: A=[$(grep -i 'error' "$work/race_${RACE_TAG}_a1.out" | head -n 2 | tr '\n' ' ')]"
    return
  fi

  # the state of race 1: the transporter of the row, the number of the
  # documents that name it and the transporters of those documents
  state1="$("${PSQL[@]}" -c "
    select coalesce((select transporter_id from public.${RACE_TABLE}
                      where id = '${RACE_ROW_ID}')::text, 'missing') || '|' ||
           coalesce((select count(*) from public.compliance_documents
                      where ${RACE_DOC_COL} = '${RACE_ROW_ID}')::text, '0') || '|' ||
           coalesce((select string_agg(distinct transporter_id::text, ',')
                       from public.compliance_documents
                      where ${RACE_DOC_COL} = '${RACE_ROW_ID}'), 'none');
" 2>/dev/null | head -n 1 | tr -d '[:space:]')"

  # the INCONSISTENT state: a document of the FIRST transporter while the row
  # is already on the SECOND one
  consistent1="$("${PSQL[@]}" -c "
    select case
             when (select transporter_id from public.${RACE_TABLE}
                    where id = '${RACE_ROW_ID}') = '${RACE_T2_ID}'
              and exists (select 1 from public.compliance_documents
                           where ${RACE_DOC_COL} = '${RACE_ROW_ID}'
                             and transporter_id = '${RACE_T1_ID}')
             then 'no' else 'yes' end;
" 2>/dev/null | head -n 1 | tr -d '[:space:]')"

  if [ "${consistent1:-no}" != "yes" ]; then
    RACE_FAILURE="race 1 (the move first): a compliance document of the first transporter exists while the row is already on the second transporter (row=[${state1%%|*}] documents=[${state1#*|}])"
  fi
  RACE_DETAIL="race 1: row=[${state1%%|*}] documents=[${state1#*|}] A=[$(grep -i 'error' "$work/race_${RACE_TAG}_a1.out" | head -n 2 | tr '\n' ' ')] B=[$(grep -i 'error' "$work/race_${RACE_TAG}_b1.out" | head -n 2 | tr '\n' ' ')]"

  # ---- race 2: the document comes first -----------------------------------
  # the fixture of race 2 is put back: the document of race 1 is removed and
  # the row is moved back to the first transporter
  "${PSQL[@]}" -c "
    delete from public.compliance_documents where id = '${RACE_DOC_ID}';
    update public.${RACE_TABLE}
       set transporter_id = '${RACE_T1_ID}'
     where id = '${RACE_ROW_ID}';" >/dev/null 2>&1

  cat >"$work/race_${RACE_TAG}_b2.sql" <<SQL
begin;
select set_config('request.jwt.claims', json_build_object('sub','${RACE_USER_B}','role','authenticated')::text, true);
select set_config('role','authenticated', true);
insert into public.compliance_documents
  (id, transporter_id, ${RACE_DOC_COL}, document_type, object_name)
values ('${RACE_DOC_ID}', '${RACE_T1_ID}', '${RACE_ROW_ID}', 'git_policy',
        'transporters/${RACE_T1_ID}/compliance/${RACE_DOC_ID}');
select pg_sleep(5);
commit;
SQL
  PGAPPNAME="race_${RACE_TAG}_b" "${PSQL[@]}" -f "$work/race_${RACE_TAG}_b2.sql" \
    >"$work/race_${RACE_TAG}_b2.out" 2>&1 &
  b2_pid=''
  a2_pid=''
  b2_pid=$!

  # the ORDER is PROVEN: session B has written its row and has not committed
  proven='no'
  for _ in $(seq 1 100); do
    written="$("${PSQL[@]}" -c "
      select count(*) from pg_stat_activity
       where application_name = 'race_${RACE_TAG}_b'
         and backend_xid is not null;" 2>/dev/null | head -n 1 | tr -d '[:space:]')"
    if [ "${written:-0}" = "1" ]; then
      proven='yes'
      break
    fi
    sleep 0.2
  done

  if [ "$proven" = "yes" ]; then
    # session A moves the row while B holds the document
    cat >"$work/race_${RACE_TAG}_a2.sql" <<SQL
begin;
select set_config('request.jwt.claims', json_build_object('sub','${RACE_USER_A}','role','authenticated')::text, true);
select set_config('role','authenticated', true);
update public.${RACE_TABLE} set transporter_id = '${RACE_T2_ID}' where id = '${RACE_ROW_ID}';
commit;
SQL
    PGAPPNAME="race_${RACE_TAG}_a" "${PSQL[@]}" -f "$work/race_${RACE_TAG}_a2.sql" \
      >"$work/race_${RACE_TAG}_a2.out" 2>&1 &
    a2_pid=$!
    if [ -n "$a2_pid" ]; then wait "$a2_pid"; fi
    if [ -n "$b2_pid" ]; then wait "$b2_pid"; fi
  else
    # the order was NOT proven: the second session is NOT started on a guess
    if [ -n "$b2_pid" ]; then wait "$b2_pid" 2>/dev/null; fi
    RACE_FAILURE="${RACE_FAILURE:+$RACE_FAILURE }race 2 (the document first): session B never wrote its row - the order of the race was NOT proven"
    RACE_DETAIL="${RACE_DETAIL:+$RACE_DETAIL }race 2: B=[$(grep -i 'error' "$work/race_${RACE_TAG}_b2.out" | head -n 2 | tr '\n' ' ')]"
    return
  fi

  # the state of race 2: the transporter of the row, the number of the
  # documents that name it and the transporters of those documents
  state2="$("${PSQL[@]}" -c "
    select coalesce((select transporter_id from public.${RACE_TABLE}
                      where id = '${RACE_ROW_ID}')::text, 'missing') || '|' ||
           coalesce((select count(*) from public.compliance_documents
                      where ${RACE_DOC_COL} = '${RACE_ROW_ID}')::text, '0') || '|' ||
           coalesce((select string_agg(distinct transporter_id::text, ',')
                       from public.compliance_documents
                      where ${RACE_DOC_COL} = '${RACE_ROW_ID}'), 'none');
" 2>/dev/null | head -n 1 | tr -d '[:space:]')"

  consistent2="$("${PSQL[@]}" -c "
    select case
             when (select transporter_id from public.${RACE_TABLE}
                    where id = '${RACE_ROW_ID}') = '${RACE_T2_ID}'
              and exists (select 1 from public.compliance_documents
                           where ${RACE_DOC_COL} = '${RACE_ROW_ID}'
                             and transporter_id = '${RACE_T1_ID}')
             then 'no' else 'yes' end;
" 2>/dev/null | head -n 1 | tr -d '[:space:]')"

  if [ "${consistent2:-no}" != "yes" ]; then
    RACE_FAILURE="${RACE_FAILURE:+$RACE_FAILURE }race 2 (the document first): a compliance document of the first transporter exists while the row is already on the second transporter (row=[${state2%%|*}] documents=[${state2#*|}])"
  fi
  RACE_DETAIL="${RACE_DETAIL:+$RACE_DETAIL }race 2: row=[${state2%%|*}] documents=[${state2#*|}] A=[$(grep -i 'error' "$work/race_${RACE_TAG}_a2.out" | head -n 2 | tr '\n' ' ')] B=[$(grep -i 'error' "$work/race_${RACE_TAG}_b2.out" | head -n 2 | tr '\n' ' ')]"
}

# ---------------------------------------------------------------------------
# P3R2-C4: the race of a compliance document and the move of its truck
# ---------------------------------------------------------------------------
RACE_TAG='c4'
RACE_TABLE='transporter_vehicles'
RACE_ROW_ID="${C4_VEHICLE_ID}"
RACE_DOC_ID="${C4_DOCUMENT_ID}"
RACE_T1_ID="${C4_T1_ID}"
RACE_T2_ID="${C4_T2_ID}"
RACE_DOC_COL='vehicle_id'
RACE_USER_A="${RACE_ADMIN1_ID}"
RACE_USER_B="${RACE_ADMIN2_ID}"

compliance_move_race

if [ -z "${RACE_FAILURE:-}" ]; then
  result "ok - P3R2-C4: a compliance document and the move of its truck to another transporter end in one consistent state"
else
  result "not ok - P3R2-C4: a compliance document and the move of its truck to another transporter end in one consistent state (${RACE_FAILURE} ${RACE_DETAIL})"
fi

# ---------------------------------------------------------------------------
# P3R2-C5: the race of a compliance document and the move of its driver
# ---------------------------------------------------------------------------
RACE_TAG='c5'
RACE_TABLE='transporter_drivers'
RACE_ROW_ID="${C5_DRIVER_ID}"
RACE_DOC_ID="${C5_DOCUMENT_ID}"
RACE_T1_ID="${C5_T1_ID}"
RACE_T2_ID="${C5_T2_ID}"
RACE_DOC_COL='driver_id'
RACE_USER_A="${RACE_ADMIN1_ID}"
RACE_USER_B="${RACE_ADMIN2_ID}"

compliance_move_race

if [ -z "${RACE_FAILURE:-}" ]; then
  result "ok - P3R2-C5: a compliance document and the move of its driver to another transporter end in one consistent state"
else
  result "not ok - P3R2-C5: a compliance document and the move of its driver to another transporter end in one consistent state (${RACE_FAILURE} ${RACE_DETAIL})"
fi

# ---------------------------------------------------------------------------
# BE1-C1 and BE1-C2: the race of the DRIVER OF A LEG against the MOVE of the
# driver to another transporter
#
# THE RULE of BE-1: the driver of a leg belongs to the transporter of the leg.
# Two writes may not break that rule:
#   session A assigns a driver to a leg (the operations user);
#   session B moves the driver to another transporter (the administration).
#
# BOTH orders are raced:
#   BE1-C1 - the assignment comes first: session A assigns the driver to the
#     leg and holds its transaction open, session B moves the driver;
#   BE1-C2 - the move comes first: session A moves the driver and holds its
#     transaction open, session B assigns the driver to the leg.
#
# THE START ORDER IS PROVEN AND NEVER SLEPT ON: the script polls the
# catalogue until the row lock of the row of session A is held by session A
# (the xid of the row is the xid of the open transaction of A).  When the
# order can not be proven the test FAILS LOUDLY and the second session is NOT
# started on a guess.
#
# THE LOCKS are the point of the race: the guard of the leg locks the driver
# FOR SHARE and the guard of the driver locks the row FOR NO KEY UPDATE, so
# the two writes are serialised.  The assignment of a matching driver and the
# move of a driver that a leg references are BOTH refused by the rules of
# BE-1 - so EXACTLY ONE of the two writes may commit.
#
# THE ASSERTION is on the state that is STORED:
#   * the driver of a leg always belongs to the transporter of the leg (the
#     invariant is never broken - not in ONE of the two orders);
#   * exactly one of the two writes committed.
#
# The rule of the driver of a leg is a rule of BE-1: on main the column
# public.legs.driver_id does not exist, so the assignment fails and BOTH
# tests are RED until the migration of BE-1 is applied.
# ---------------------------------------------------------------------------
BE1_T1_ID='b0000000-0000-4000-8000-0000000000d1'
BE1_T2_ID='b0000000-0000-4000-8000-0000000000d2'
BE1_DRV_ID='d0000000-0000-4000-8000-0000000000d1'
BE1_LOAD_ID='10000000-0000-4000-8000-0000000000d1'
BE1_LEG_ID='20000000-0000-4000-8000-0000000000d1'
BE1_OPS_ID='a0000000-0000-4000-8000-0000000000d1'
BE1_ADMIN_ID='a0000000-0000-4000-8000-0000000000d2'

# the setup of the races: two transporters, a driver of the first one, a load
# and a leg of the first one.  The setup runs as postgres (the rules under
# test are the rules of the concurrency, not the RLS of the setup).
"${PSQL[@]}" -c "
  insert into auth.users (id, email) values
    ('${BE1_OPS_ID}',   'race-ops-be1@test.local'),
    ('${BE1_ADMIN_ID}', 'race-admin-be1@test.local')
  on conflict (id) do nothing;

  insert into public.app_users (user_id, role, active)
  values ('${BE1_OPS_ID}',   'operations',     true),
         ('${BE1_ADMIN_ID}', 'administration', true)
  on conflict (user_id) do nothing;

  insert into public.transporters (id, name, sage_code, sage_name, status)
  values ('${BE1_T1_ID}', 'Test Race Transporter BE1 A', 'TR-RACE-BE1-1',
          'Test Race Transporter BE1 A', 'draft'),
         ('${BE1_T2_ID}', 'Test Race Transporter BE1 B', 'TR-RACE-BE1-2',
          'Test Race Transporter BE1 B', 'draft')
  on conflict (id) do nothing;

  insert into public.transporter_drivers
    (id, transporter_id, full_name, licence_number, licence_expiry)
  values ('${BE1_DRV_ID}', '${BE1_T1_ID}', 'Test Race Driver BE1',
          'LIC-RACE-BE1-01', current_date + 900)
  on conflict (id) do nothing;

  insert into public.loads (id, kind, customer_id, load_value_zar)
  values ('${BE1_LOAD_ID}', 'LC', '${CUSTOMER_ID}', 1000.00)
  on conflict (id) do nothing;

  insert into public.legs (id, load_id, seq, transporter_id, delivery_date)
  values ('${BE1_LEG_ID}', '${BE1_LOAD_ID}', 1, '${BE1_T1_ID}', current_date + 10)
  on conflict (id) do nothing;" >/dev/null 2>&1

# ---------------------------------------------------------------------------
# be1_driver_race <order> - ONE race of BE-1
#
# The argument is the order of the two sessions:
#   'assign' - session A assigns the driver to the leg, session B moves the
#              driver;
#   'move'   - session A moves the driver, session B assigns the driver.
#
# The globals of the caller that the function reads:
#   BE1_T1_ID, BE1_T2_ID, BE1_DRV_ID, BE1_LEG_ID, BE1_OPS_ID, BE1_ADMIN_ID
#
# The function sets:
#   BE1_FAILURE - the reason of the failure (empty when the race is
#                 consistent);
#   BE1_DETAIL  - the state and the errors of the sessions.
# ---------------------------------------------------------------------------
be1_driver_race() {
  local order="$1"
  local tag="be1_${order}"
  local held proven a_out b_out a_pid b_pid
  local leg_driver drv_trans broken

  BE1_FAILURE=''
  BE1_DETAIL=''

  # the fixture is put back: the leg has NO driver and the driver is on the
  # FIRST transporter
  "${PSQL[@]}" -c "
    update public.legs set driver_id = null where id = '${BE1_LEG_ID}';
    update public.transporter_drivers set transporter_id = '${BE1_T1_ID}'
     where id = '${BE1_DRV_ID}';" >/dev/null 2>&1

  if [ "$order" = "assign" ]; then
    # session A: the ASSIGNMENT of the driver (it holds its transaction open)
    cat >"$work/${tag}_a.sql" <<SQL
begin;
select set_config('request.jwt.claims', json_build_object('sub','${BE1_OPS_ID}','role','authenticated')::text, true);
select set_config('role','authenticated', true);
update public.legs set driver_id = '${BE1_DRV_ID}' where id = '${BE1_LEG_ID}';
select pg_sleep(5);
commit;
SQL
    # session B: the MOVE of the driver
    cat >"$work/${tag}_b.sql" <<SQL
begin;
select set_config('request.jwt.claims', json_build_object('sub','${BE1_ADMIN_ID}','role','authenticated')::text, true);
select set_config('role','authenticated', true);
update public.transporter_drivers set transporter_id = '${BE1_T2_ID}'
 where id = '${BE1_DRV_ID}';
commit;
SQL
    BE1_ROW_TABLE='legs'
    BE1_ROW_ID="${BE1_LEG_ID}"
  else
    # session A: the MOVE of the driver (it holds its transaction open)
    cat >"$work/${tag}_a.sql" <<SQL
begin;
select set_config('request.jwt.claims', json_build_object('sub','${BE1_ADMIN_ID}','role','authenticated')::text, true);
select set_config('role','authenticated', true);
update public.transporter_drivers set transporter_id = '${BE1_T2_ID}'
 where id = '${BE1_DRV_ID}';
select pg_sleep(5);
commit;
SQL
    # session B: the ASSIGNMENT of the driver
    cat >"$work/${tag}_b.sql" <<SQL
begin;
select set_config('request.jwt.claims', json_build_object('sub','${BE1_OPS_ID}','role','authenticated')::text, true);
select set_config('role','authenticated', true);
update public.legs set driver_id = '${BE1_DRV_ID}' where id = '${BE1_LEG_ID}';
commit;
SQL
    BE1_ROW_TABLE='transporter_drivers'
    BE1_ROW_ID="${BE1_DRV_ID}"
  fi

  PGAPPNAME="race_${tag}_a" "${PSQL[@]}" -f "$work/${tag}_a.sql" \
    >"$work/${tag}_a.out" 2>&1 &
  a_pid=$!

  # the ORDER is PROVEN: the xid of the row of session A is the xid of the
  # OPEN transaction of session A - A holds the row lock of the row
  proven='no'
  for _ in $(seq 1 100); do
    held="$("${PSQL[@]}" -c "
      select count(*)
        from public.${BE1_ROW_TABLE} r, pg_stat_activity a
       where r.id = '${BE1_ROW_ID}'
         and a.application_name = 'race_${tag}_a'
         and a.backend_xid is not null
         and r.xmax::text::bigint = a.backend_xid::text::bigint;" 2>/dev/null \
      | head -n 1 | tr -d '[:space:]')"
    if [ "${held:-0}" = "1" ]; then
      proven='yes'
      break
    fi
    sleep 0.2
  done

  if [ "$proven" = "yes" ]; then
    PGAPPNAME="race_${tag}_b" "${PSQL[@]}" -f "$work/${tag}_b.sql" \
      >"$work/${tag}_b.out" 2>&1 &
    b_pid=$!
    wait "$b_pid" 2>/dev/null
    wait "$a_pid" 2>/dev/null
  else
    wait "$a_pid" 2>/dev/null
    BE1_FAILURE="the row lock of session A was never taken - the order of the race was NOT proven"
    BE1_DETAIL="A=[$(grep -i 'error' "$work/${tag}_a.out" | head -n 2 | tr '\n' ' ')]"
    return
  fi

  a_out="$(grep -i 'error' "$work/${tag}_a.out" | head -n 2 | tr '\n' ' ')"
  b_out="$(grep -i 'error' "$work/${tag}_b.out" | head -n 2 | tr '\n' ' ')"

  # the state of the race: the driver of the leg, the transporter of the
  # driver and the legs whose driver belongs to another transporter
  leg_driver="$("${PSQL[@]}" -c "
    select coalesce((select driver_id::text from public.legs
                      where id = '${BE1_LEG_ID}'), 'none');" 2>/dev/null \
    | head -n 1 | tr -d '[:space:]')"
  drv_trans="$("${PSQL[@]}" -c "
    select coalesce((select transporter_id::text from public.transporter_drivers
                      where id = '${BE1_DRV_ID}'), 'none');" 2>/dev/null \
    | head -n 1 | tr -d '[:space:]')"
  broken="$("${PSQL[@]}" -c "
    select count(*)
      from public.legs l
      join public.transporter_drivers d on d.id = l.driver_id
     where l.driver_id is not null
       and d.transporter_id is distinct from l.transporter_id;" 2>/dev/null \
    | head -n 1 | tr -d '[:space:]')"

  BE1_DETAIL="the driver of the leg=[${leg_driver:-unknown}] the transporter of the driver=[${drv_trans:-unknown}] broken legs=[${broken:-unknown}] A=[${a_out:-no error}] B=[${b_out:-no error}]"

  # the state has to be readable at all: the column of the driver of a leg is
  # a column of BE-1 and it is RED until the migration of BE-1 is applied
  if [ -z "${leg_driver:-}" ] || [ -z "${broken:-}" ]; then
    BE1_FAILURE="the state of the race could not be read - public.legs.driver_id does not exist yet"
    return
  fi

  # the INVARIANT: the driver of a leg belongs to the transporter of the leg
  if [ "${broken:-1}" != "0" ]; then
    BE1_FAILURE="${broken} legs carry a driver of another transporter"
    return
  fi

  # exactly ONE of the two writes may commit
  if [ "$order" = "assign" ]; then
    if [ "${leg_driver}" != "${BE1_DRV_ID}" ]; then
      BE1_FAILURE="the assignment of the driver did not commit (the leg has the driver [${leg_driver}])"
      return
    fi
    if [ "${drv_trans}" != "${BE1_T1_ID}" ]; then
      BE1_FAILURE="the move of the driver committed as well - the driver is on the transporter [${drv_trans}] and the leg still has it"
      return
    fi
  else
    if [ "${drv_trans}" != "${BE1_T2_ID}" ]; then
      BE1_FAILURE="the move of the driver did not commit (the driver is on the transporter [${drv_trans}])"
      return
    fi
    if [ "${leg_driver}" = "${BE1_DRV_ID}" ]; then
      BE1_FAILURE="the assignment of the driver committed as well - the leg has the driver of another transporter"
      return
    fi
  fi
}

# ---------------------------------------------------------------------------
# BE1-C1: the assignment of the driver comes first
# ---------------------------------------------------------------------------
be1_driver_race 'assign'

if [ -z "${BE1_FAILURE:-}" ]; then
  result "ok - BE1-C1: the race of the assignment of the driver and of the move of the driver ends in one consistent state"
else
  result "not ok - BE1-C1: the race of the assignment of the driver and of the move of the driver ends in one consistent state (${BE1_FAILURE} ${BE1_DETAIL})"
fi

# ---------------------------------------------------------------------------
# BE1-C2: the move of the driver comes first
# ---------------------------------------------------------------------------
be1_driver_race 'move'

if [ -z "${BE1_FAILURE:-}" ]; then
  result "ok - BE1-C2: the race of the move of the driver and of the assignment of the driver ends in one consistent state"
else
  result "not ok - BE1-C2: the race of the move of the driver and of the assignment of the driver ends in one consistent state (${BE1_FAILURE} ${BE1_DETAIL})"
fi

# ---------------------------------------------------------------------------
# BE1-C3: the race of a MILESTONE against the CLOSE of its parent
#
# THE ROOT CAUSE
#   private.leg_milestones_guard() locks the LOAD first and the LEG after it
#   (the guard of the milestones of the migration of BE-1), while a direct
#   UPDATE of a leg already holds the row lock of the leg and asks for the
#   load afterwards (private.git_lock_leg()).  The two paths wait for each
#   other and PostgreSQL ends the wait with a DEADLOCK.
#
# THE TWO SESSIONS (the roles are the roles of the application)
#   session M (the MILESTONE, the role of the operations): it takes the row
#     lock of the leg and then it writes a milestone - the guard of the
#     milestone asks for the load first and for the leg after it;
#   session C (the CLOSE, the role of the operations): it cancels the load -
#     it holds the row lock of the load and the trigger that closes the legs
#     asks for the row lock of the leg.
#
#   M waits for the load of C and C waits for the leg of M: the two sessions
#   wait for each other.  PostgreSQL ends the wait with a deadlock and the
#   transaction that loses it changes NOTHING - but the caller of the
#   milestone sees the raw error of the server.
#
# THE ORDER IS PROVEN AND NEVER SLEPT ON: the script polls the catalogue
# until the row lock of the leg is held by M, and M polls the catalogue until
# the row lock of the load is held by C AND the close is waiting for the leg.
# When the order can not be proven the test FAILS LOUDLY - it may never pass
# through the deadline of the poll.
#
# THE ASSERTION (S2 - the EXACT outcome of the race)
#   * a REAL deadlock happened: the counter of the deadlocks of the database
#     went up by EXACTLY one - an accidentally serial run can NOT pass;
#   * the MILESTONE side does not ESCAPE the deadlock: the write of the
#     milestone ends with the ORDINARY refusal of the locked parent
#     ('refused: the load <id> is locked and may not carry a milestone') and
#     never with the raw error of the server; the refusal is judged on ONE
#     error line and that line IS the refusal - nothing around it that is not
#     the refusal;
#   * the CLOSE committed: the session C has no error and the load is
#     'cancelled';
#   * NO milestone is stored: the two sides of the race are never both and
#     never neither.
# ---------------------------------------------------------------------------
# THE FIXTURE IS FRESH ON EVERY RUN
#
#   The close of the race CLOSES the load and the leg of the fixture, and a
#   closed load may not be reopened and may not be deleted (the rule of the
#   delivered lock) - so the fixture of the race may NOT be re-armed with the
#   same ids.  The ids of the fixture therefore carry the instant of the run:
#   every run of this file gets its own load, its own leg, its own user and
#   its own milestone - and the race of the race is a REAL race on every run
#   (the counter of the deadlocks of the database has to go up every time).
# ---------------------------------------------------------------------------
BE1_C3_TAG="c3$(date +%s)"
BE1_C3_LOAD_ID="10000000-0000-4000-8000-${BE1_C3_TAG}"
BE1_C3_LEG_ID="20000000-0000-4000-8000-${BE1_C3_TAG}"
BE1_C3_USER_ID="a0000000-0000-4000-8000-${BE1_C3_TAG}"
BE1_C3_TRANSPORTER_ID="b0000000-0000-4000-8000-${BE1_C3_TAG}"
BE1_C3_MILE_ID="30000000-0000-4000-8000-${BE1_C3_TAG}"

# the fixture: an operations user, a transporter, a load and its leg.  The
# setup runs as postgres (the rules under test are the rules of the
# concurrency, not the RLS of the setup).
"${PSQL[@]}" -c "
  insert into auth.users (id, email) values
    ('${BE1_C3_USER_ID}', 'race-ops-be1-c3-${BE1_C3_TAG}@test.local')
  on conflict (id) do nothing;

  insert into public.app_users (user_id, role, active)
  values ('${BE1_C3_USER_ID}', 'operations', true)
  on conflict (user_id) do nothing;

  insert into public.transporters (id, name, sage_code, sage_name, status)
  values ('${BE1_C3_TRANSPORTER_ID}', 'Test Race Transporter BE1 C3', 'TR-RACE-BE1-C3',
          'Test Race Transporter BE1 C3', 'draft')
  on conflict (id) do nothing;

  insert into public.loads (id, kind, customer_id, load_value_zar)
  values ('${BE1_C3_LOAD_ID}', 'LC', '${CUSTOMER_ID}', 1000.00)
  on conflict (id) do nothing;

  insert into public.legs (id, load_id, seq, transporter_id, delivery_date)
  values ('${BE1_C3_LEG_ID}', '${BE1_C3_LOAD_ID}', 1, '${BE1_C3_TRANSPORTER_ID}',
          current_date + 10)
  on conflict (id) do nothing;" >/dev/null 2>&1

# the counter of the deadlocks of the database - a race that did NOT deadlock
# has to be refused by the assertion and it may never pass
be1_c3_deadlocks_before="$("${PSQL[@]}" -c "
  select deadlocks from pg_stat_database where datname = current_database();" \
  2>/dev/null | head -n 1 | tr -d '[:space:]')"

# session M: the MILESTONE (it holds the row lock of the leg)
#
# THE SNAPSHOT OF THE STATISTICS IS CLEARED ON EVERY ITERATION OF THE POLL
# (S2): the snapshot of the statistics is taken ONCE per transaction, so a
# poll that does not clear it would NEVER see the session C - the session C
# starts AFTER the transaction of M began.  The proof of the order would then
# be a LIE and the race would only happen after the deadline of the poll.
#
# THE PROOF OF THE ORDER RUNS AS THE SERVER (the role is put back before the
# write of the milestone): the catalogue of the statistics is only readable in
# full by the server - the details of the session C (its xid and the lock it
# waits for) are NOT readable by the role of the application, so a poll that
# runs as the application could NEVER prove anything.
#
# THE DEADLOCK TIMEOUT OF THE TWO SESSIONS (S2): the wait that ends with the
# deadlock is the wait of the milestone session - it is the wait that the
# guard may turn into the ordinary refusal of the locked parent.  The
# milestone session therefore looks for the deadlock OFTEN (every 100
# milliseconds) and the close session looks for it RARELY (every 30 seconds,
# through PGOPTIONS), so that the deadlock is always the one that the
# milestone session finds.
cat >"$work/be1_c3_m.sql" <<SQL
begin;
set deadlock_timeout = '100ms';
select set_config('request.jwt.claims', json_build_object('sub','${BE1_C3_USER_ID}','role','authenticated')::text, true);
set local role authenticated;
select 1 from public.legs where id = '${BE1_C3_LEG_ID}' for update;
reset role;
do \$do\$
declare
  v_xid text;
  i     int;
begin
  for i in 1 .. 600 loop
    perform pg_stat_clear_snapshot();
    -- THE CLOSE IS WAITING: the session C has to be BLOCKED on the lock of
    -- the leg of the milestone before the milestone session waits for the
    -- load.  The wait that comes LAST is the wait that ends with the
    -- deadlock, so the milestone session has to wait LAST - and the wait of
    -- the milestone is then the one that the guard turns into the ordinary
    -- refusal of the locked parent.
    select a.backend_xid::text into v_xid
      from pg_stat_activity a
     where a.application_name = 'race_be1_c3_close'
       and a.backend_xid is not null
       and a.wait_event_type = 'Lock';
    if v_xid is not null
       and exists (select 1 from public.loads
                    where id = '${BE1_C3_LOAD_ID}'
                      and xmax::text::bigint = v_xid::bigint) then
      return;
    end if;
    perform pg_sleep(0.1);
  end loop;
  -- THE ORDER WAS NOT PROVEN: the race did NOT happen.  The case fails
  -- LOUDLY here - it may never fall through into the insert and pretend
  -- that the race was a race.
  raise exception 'the order of the race of BE1-C3 was not proven - the close of the load was not seen in 60 seconds';
end
\$do\$;
set local role authenticated;
insert into public.leg_milestones (id, leg_id, milestone_type, occurred_at, comment)
values ('${BE1_C3_MILE_ID}', '${BE1_C3_LEG_ID}', 'loading', now(),
        'the milestone of the race of BE1-C3');
commit;
SQL

# session C: the CLOSE (it holds the row lock of the load)
cat >"$work/be1_c3_c.sql" <<SQL
begin;
select set_config('request.jwt.claims', json_build_object('sub','${BE1_C3_USER_ID}','role','authenticated')::text, true);
select set_config('role','authenticated', true);
update public.loads set status = 'cancelled' where id = '${BE1_C3_LOAD_ID}';
commit;
SQL

PGAPPNAME="race_be1_c3_milestone" "${PSQL[@]}" -f "$work/be1_c3_m.sql" \
  >"$work/be1_c3_m.out" 2>&1 &
be1_c3_m_pid=$!

# the ORDER is PROVEN: the xid of the row is the xid of the OPEN transaction
# of M - M holds the row lock of the leg
#
# The snapshot of the statistics is cleared on every iteration of the poll
# (S2): the snapshot of the statistics is taken once per transaction.
be1_c3_proven='no'
for _ in $(seq 1 100); do
  be1_c3_held="$("${PSQL[@]}" -c "
    select pg_stat_clear_snapshot();
    select count(*)
      from public.legs r, pg_stat_activity a
     where r.id = '${BE1_C3_LEG_ID}'
       and a.application_name = 'race_be1_c3_milestone'
       and a.backend_xid is not null
       and r.xmax::text::bigint = a.backend_xid::text::bigint;" 2>/dev/null \
    | tail -n 1 | tr -d '[:space:]')"
  if [ "${be1_c3_held:-0}" = "1" ]; then
    be1_c3_proven='yes'
    break
  fi
  sleep 0.2
done

if [ "$be1_c3_proven" = 'yes' ]; then
  PGAPPNAME="race_be1_c3_close" PGOPTIONS='-c deadlock_timeout=30s' "${PSQL[@]}" \
    -f "$work/be1_c3_c.sql" >"$work/be1_c3_c.out" 2>&1 &
  be1_c3_c_pid=$!
  wait "$be1_c3_c_pid" 2>/dev/null
  wait "$be1_c3_m_pid" 2>/dev/null
else
  # THE ORDER WAS NOT PROVEN (S2): the case FAILS LOUDLY and at once.  The
  # session M is stopped - it may never wait for the deadline of its own poll
  # and it may never turn a race that did not happen into a PASS.
  kill "$be1_c3_m_pid" 2>/dev/null
  wait "$be1_c3_m_pid" 2>/dev/null
  BE1_C3_ORDER_FAILED='yes'
fi

be1_c3_deadlocks_after="$("${PSQL[@]}" -c "
  select deadlocks from pg_stat_database where datname = current_database();" \
  2>/dev/null | head -n 1 | tr -d '[:space:]')"

# THE OUTPUT OF THE TWO SESSIONS
#
#   The milestone side is judged on the WHOLE of its error line and on the
#   NUMBER of its error lines: the refusal of the locked parent is ONE line
#   and that line IS the refusal - nothing around it that is not the refusal
#   (the detail of a deadlock, a second error, a hint) may be in the line.
#
#   THE MARKER OF PSQL IS NOT PART OF THE REFUSAL
#     psql writes the place of the error in front of it ("psql:<file>:<line>:
#     ERROR:  ..."), and that place changes with the scratch directory of the
#     run.  The marker and the place are taken away and what is left has to be
#     the refusal - the WHOLE of it and nothing else.
be1_c3_m_error_lines="$(grep -c -i 'error' "$work/be1_c3_m.out" || true)"
be1_c3_m_error="$(grep -i 'error' "$work/be1_c3_m.out" | head -n 1 | awk '{
  line = $0
  at = index(line, "ERROR:")
  if (at > 0) line = substr(line, at + 6)
  sub(/^[ \t]+/, "", line)
  print line
}' | tr -d '\r')"
be1_c3_m_out="$(grep -i 'error' "$work/be1_c3_m.out" | head -n 2 | tr '\n' ' ')"
be1_c3_c_out="$(grep -i 'error' "$work/be1_c3_c.out" | head -n 2 | tr '\n' ' ')"
be1_c3_mile="$("${PSQL[@]}" -c "
  select count(*) from public.leg_milestones where id = '${BE1_C3_MILE_ID}';" 2>/dev/null \
  | head -n 1 | tr -d '[:space:]')"
be1_c3_load="$("${PSQL[@]}" -c "
  select coalesce((select status from public.loads where id = '${BE1_C3_LOAD_ID}'), 'none');" 2>/dev/null \
  | head -n 1 | tr -d '[:space:]')"

BE1_C3_FAILURE=''
BE1_C3_DETAIL="the deadlocks of the database went from [${be1_c3_deadlocks_before:-unknown}] to [${be1_c3_deadlocks_after:-unknown}] the milestone=[${be1_c3_mile:-unknown}] the load=[${be1_c3_load:-unknown}] M=[${be1_c3_m_out:-no error}] C=[${be1_c3_c_out:-no error}]"

# THE ORDER OF THE RACE WAS NOT PROVEN (S2): the case fails loudly and at
# once - it may never pass through the deadline of the poll.
if [ "${BE1_C3_ORDER_FAILED:-}" = 'yes' ]; then
  BE1_C3_FAILURE="the order of the race was NOT proven - the milestone session never proved that it holds the row lock of the leg, so the race never happened"
fi

# the race has to be a REAL deadlock: the counter of the deadlocks of the
# database has to go up by EXACTLY ONE
if [ -z "${BE1_C3_FAILURE:-}" ]; then
  if [ -z "${be1_c3_deadlocks_before:-}" ] || [ -z "${be1_c3_deadlocks_after:-}" ]; then
    BE1_C3_FAILURE="the counter of the deadlocks of the database could not be read"
  elif [ "$be1_c3_deadlocks_after" -ne "$((be1_c3_deadlocks_before + 1))" ]; then
    BE1_C3_FAILURE="the race was not ONE deadlock - the counter of the deadlocks went from [${be1_c3_deadlocks_before}] to [${be1_c3_deadlocks_after}] and it has to go up by exactly one"
  fi
fi

# THE MILESTONE SIDE DOES NOT ESCAPE THE DEADLOCK (S2)
#
#   The exact outcome of the race is required: the milestone session gets the
#   refusal of the parent that is locked - the wording is NEUTRAL, because the
#   parent is not necessarily being closed (the close is the OTHER session of
#   the race and it may be the ordinary edit of the load):
#
#     refused: the load <id> is locked and may not carry a milestone
#
#   The deadlock may never escape to the caller and the milestone may never be
#   stored.
if [ -z "${BE1_C3_FAILURE:-}" ]; then
  case "$be1_c3_m_error" in
    *"deadlock detected"*)
      BE1_C3_FAILURE="the deadlock escaped on the milestone side - the write of the milestone ended with the error of the server"
      ;;
    *)
      # ONE error line and that line IS the refusal - not a part of it and
      # not a part of something else.
      if [ "${be1_c3_m_error_lines:-0}" != "1" ]; then
        BE1_C3_FAILURE="the milestone session had ${be1_c3_m_error_lines:-0} error lines - it had to have exactly ONE"
      elif [ "$be1_c3_m_error" != "refused: the load ${BE1_C3_LOAD_ID} is locked and may not carry a milestone" ]; then
        BE1_C3_FAILURE="the milestone session did not get the refusal of the locked parent - it had to get exactly [refused: the load ${BE1_C3_LOAD_ID} is locked and may not carry a milestone] and it got [${be1_c3_m_error:-no error}]"
      fi
      ;;
  esac
fi

# THE CLOSE COMMITTED: the session C has no error and the load is cancelled
if [ -z "${BE1_C3_FAILURE:-}" ]; then
  if [ -n "${be1_c3_c_out:-}" ]; then
    BE1_C3_FAILURE="the close of the load did not commit - the session of the close ended with an error"
  elif [ "$be1_c3_load" != "cancelled" ]; then
    BE1_C3_FAILURE="the close of the load did not commit - the load is [${be1_c3_load:-unknown}] and it has to be cancelled"
  fi
fi

# NO MILESTONE IS STORED: the two sides of the race are exclusive
if [ -z "${BE1_C3_FAILURE:-}" ]; then
  if [ "${be1_c3_mile:-0}" != "0" ]; then
    BE1_C3_FAILURE="the close committed and the milestone was stored as well - the two sides of the race are not exclusive"
  fi
fi

if [ -z "${BE1_C3_FAILURE:-}" ]; then
  result "ok - BE1-C3: the race of a milestone and of the close of its parent ends in one consistent state"
else
  result "not ok - BE1-C3: the race of a milestone and of the close of its parent ends in one consistent state (${BE1_C3_FAILURE} ${BE1_C3_DETAIL})"
fi

# ---------------------------------------------------------------------------
# CL3-S1: the FIRST attempt of the guard may NOT translate the lock into a
#          refusal of a close
#
# THE ROOT CAUSE
#   The guard of the milestones (private.leg_milestones_guard) locks the load
#   of the milestone.  On the FIRST attempt it WAITS for the lock (FOR SHARE)
#   and on the second attempt it does NOT wait (FOR SHARE NOWAIT).  The
#   translation of the error of the lock (lock_not_available, the SQLSTATE
#   55P03) into the refusal of a close ('refused: the load % is being closed
#   and may not carry a milestone') is only TRUE for the SECOND attempt: the
#   parent is then known to be closed by another transaction.  On the FIRST
#   attempt the wait may end with the lock_timeout of the caller - and that is
#   NOT a close: the parent is only LOCKED by another transaction (an ordinary
#   edit of a draft load, for example).
#
#   The caller of the milestone therefore has to receive the RAW error of the
#   lock (the SQLSTATE 55P03) and never the refusal of a close.
#
# THE RACE
#   session A: an ordinary edit of a DRAFT load - the row lock of the load is
#              held by A and the transaction stays open;
#   session B: the insert of a milestone on a leg of that load, with
#              lock_timeout = '500ms'.
#
# THE ASSERTION
#   * session B gets the SQLSTATE 55P03 (lock_not_available) and NOT the
#     refusal of a close (P0001);
#   * the load stays draft - an ordinary edit closed nothing;
#   * no milestone is stored.
#
# THE FIXTURE IS FRESH ON EVERY RUN: the ids of the fixture carry the instant
# of the run, so the file may be run again on the same database and the race
# is a REAL race on a fresh ground every time.
# ---------------------------------------------------------------------------
CL3_S1_LOAD_ID="10000400-0000-4000-8000-${RUN_TAG}"
CL3_S1_LEG_ID="20000400-0000-4000-8000-${RUN_TAG}"
CL3_S1_USER_ID="a0000400-0000-4000-8000-${RUN_TAG}"
CL3_S1_TRANSPORTER_ID="b0000400-0000-4000-8000-${RUN_TAG}"
CL3_S1_MILE_ID="30000400-0000-4000-8000-${RUN_TAG}"

# THE PRECONDITION OF THE RACE: the rows of the fixture may NOT exist yet
C_CL3S1_CLASH="$(fixture_clash 'CL3-S1' "
  select (select count(*) from public.leg_milestones  where id = '${CL3_S1_MILE_ID}')
       + (select count(*) from public.legs             where id = '${CL3_S1_LEG_ID}')
       + (select count(*) from public.loads            where id = '${CL3_S1_LOAD_ID}')
       + (select count(*) from public.transporters      where id = '${CL3_S1_TRANSPORTER_ID}')
       + (select count(*) from auth.users              where id = '${CL3_S1_USER_ID}');")"

# the fixture: an operations user, a transporter, a DRAFT load and its leg
"${PSQL[@]}" -c "
  insert into auth.users (id, email) values
    ('${CL3_S1_USER_ID}', 'race-ops-cl3-s1-${RUN_TAG}@test.local');

  insert into public.app_users (user_id, role, active)
  values ('${CL3_S1_USER_ID}', 'operations', true);

  insert into public.transporters (id, name, sage_code, sage_name, status)
  values ('${CL3_S1_TRANSPORTER_ID}', 'Test Race Transporter CL3 S1',
          'TR-RACE-CL3-S1-${RUN_TAG}', 'Test Race Transporter CL3 S1', 'draft');

  insert into public.loads (id, kind, customer_id, load_value_zar)
  values ('${CL3_S1_LOAD_ID}', 'LC', '${CUSTOMER_ID}', 1000.00);

  insert into public.legs (id, load_id, seq, transporter_id, delivery_date)
  values ('${CL3_S1_LEG_ID}', '${CL3_S1_LOAD_ID}', 1, '${CL3_S1_TRANSPORTER_ID}',
          current_date + 10);" >"$work/cl3_s1_setup.out" 2>&1

# session A: the ordinary edit of the draft load - the transaction stays open
# and the row lock of the load is held by A
cat >"$work/cl3_s1_a.sql" <<SQL
begin;
select set_config('request.jwt.claims', json_build_object('sub','${CL3_S1_USER_ID}','role','authenticated')::text, true);
select set_config('role','authenticated', true);
update public.loads set load_value_zar = load_value_zar where id = '${CL3_S1_LOAD_ID}';
select pg_sleep(5);
commit;
SQL

PGAPPNAME="race_cl3_s1_edit" "${PSQL[@]}" -f "$work/cl3_s1_a.sql" \
  >"$work/cl3_s1_a.out" 2>&1 &
cl3_s1_a_pid=$!

# THE ORDER IS PROVEN: the xid of the load is the xid of the OPEN transaction
# of A - A holds the row lock of the load
cl3_s1_proven='no'
for _ in $(seq 1 100); do
  cl3_s1_held="$("${PSQL[@]}" -c "
    select pg_stat_clear_snapshot();
    select count(*)
      from public.loads r, pg_stat_activity a
     where r.id = '${CL3_S1_LOAD_ID}'
       and a.application_name = 'race_cl3_s1_edit'
       and a.backend_xid is not null
       and r.xmax::text::bigint = a.backend_xid::text::bigint;" 2>/dev/null \
    | tail -n 1 | tr -d '[:space:]')"
  if [ "${cl3_s1_held:-0}" = "1" ]; then
    cl3_s1_proven='yes'
    break
  fi
  sleep 0.2
done

# session B: the milestone on the leg of that load, with a lock_timeout of
# half a second - the wait of the FIRST attempt of the guard ends with the
# error of the lock and the caller has to receive it UNCHANGED
cat >"$work/cl3_s1_b.sql" <<SQL
\set VERBOSITY verbose
set lock_timeout = '500ms';
begin;
select set_config('request.jwt.claims', json_build_object('sub','${CL3_S1_USER_ID}','role','authenticated')::text, true);
select set_config('role','authenticated', true);
insert into public.leg_milestones (id, leg_id, milestone_type, occurred_at, comment)
values ('${CL3_S1_MILE_ID}', '${CL3_S1_LEG_ID}', 'loading', now(),
        'the milestone of the race of CL3-S1');
commit;
SQL

if [ "$cl3_s1_proven" = 'yes' ]; then
  "${PSQL[@]}" -f "$work/cl3_s1_b.sql" >"$work/cl3_s1_b.out" 2>&1
else
  : >"$work/cl3_s1_b.out"
fi

wait "$cl3_s1_a_pid" 2>/dev/null

cl3_s1_b_out="$(grep -i 'error' "$work/cl3_s1_b.out" | head -n 3 | tr '\n' ' ' | sed 's/[[:space:]]*$//')"
cl3_s1_a_out="$(grep -i 'error' "$work/cl3_s1_a.out" | head -n 3 | tr '\n' ' ' | sed 's/[[:space:]]*$//')"

cl3_s1_mile="$("${PSQL[@]}" -c "
  select count(*) from public.leg_milestones where id = '${CL3_S1_MILE_ID}';" 2>/dev/null \
  | head -n 1 | tr -d '[:space:]')"
cl3_s1_load="$("${PSQL[@]}" -c "
  select coalesce((select status from public.loads where id = '${CL3_S1_LOAD_ID}'), 'none');" 2>/dev/null \
  | head -n 1 | tr -d '[:space:]')"

# 1 - the milestone session gets the RAW error of the lock (the SQLSTATE 55P03)
#     and NOT the refusal of a close (the SQLSTATE P0001)
if [ -n "${C_CL3S1_CLASH:-}" ]; then
  result "not ok - CL3-S1: the milestone session gets the SQLSTATE 55P03 of the lock and NOT the refusal of a close (${C_CL3S1_CLASH})"
elif [ "$cl3_s1_proven" != 'yes' ]; then
  result "not ok - CL3-S1: the milestone session gets the SQLSTATE 55P03 of the lock and NOT the refusal of a close (the order of the race was NOT proven - the edit of the load never held the row lock of the load)"
elif [ -z "${cl3_s1_b_out:-}" ]; then
  result "not ok - CL3-S1: the milestone session gets the SQLSTATE 55P03 of the lock and NOT the refusal of a close (the milestone was written - the lock of the load did NOT stop it)"
else
  case "$cl3_s1_b_out" in
    *55P03*)
      case "$cl3_s1_b_out" in
        *refused*)
          result "not ok - CL3-S1: the milestone session gets the SQLSTATE 55P03 of the lock and NOT the refusal of a close (the error of the lock was TRANSLATED into a refusal: ${cl3_s1_b_out})"
          ;;
        *)
          result "ok - CL3-S1: the milestone session gets the SQLSTATE 55P03 of the lock and NOT the refusal of a close (${cl3_s1_b_out})"
          ;;
      esac
      ;;
    *)
      result "not ok - CL3-S1: the milestone session gets the SQLSTATE 55P03 of the lock and NOT the refusal of a close (the expected SQLSTATE is 55P03 (lock_not_available) and the received error is: ${cl3_s1_b_out})"
      ;;
  esac
fi

# 2 - the load stays draft: an ordinary edit closed nothing
if [ -n "${C_CL3S1_CLASH:-}" ]; then
  result "not ok - CL3-S1: the load that an ordinary edit locked stays draft (${C_CL3S1_CLASH})"
elif [ "$cl3_s1_proven" != 'yes' ]; then
  result "not ok - CL3-S1: the load that an ordinary edit locked stays draft (the order of the race was NOT proven - the race never happened, so the state of the load proves nothing)"
elif [ "$cl3_s1_load" = "draft" ]; then
  result "ok - CL3-S1: the load that an ordinary edit locked stays draft"
else
  result "not ok - CL3-S1: the load that an ordinary edit locked stays draft (the load is [${cl3_s1_load:-unknown}] and it has to be [draft])"
fi

# 3 - no milestone is stored under the load that was locked
if [ -n "${C_CL3S1_CLASH:-}" ]; then
  result "not ok - CL3-S1: no milestone was stored under the load that was locked (${C_CL3S1_CLASH})"
elif [ "$cl3_s1_proven" != 'yes' ]; then
  result "not ok - CL3-S1: no milestone was stored under the load that was locked (the order of the race was NOT proven - the race never happened, so the state of the milestones proves nothing)"
elif [ "${cl3_s1_mile:-1}" = "0" ]; then
  result "ok - CL3-S1: no milestone was stored under the load that was locked"
else
  result "not ok - CL3-S1: no milestone was stored under the load that was locked (there are ${cl3_s1_mile:-unknown} milestones and there has to be none)"
fi

# ---------------------------------------------------------------------------
# THE NORMAL END OF THE RACE
#
#   The marker of the normal end is set HERE and nowhere else: after the LAST
#   result of the script and at the end of the file.  A script that reaches
#   this line ended normally and its sixteen results are the whole truth; a
#   script that stops before this line - a crash, a missing result, a signal -
#   leaves the marker FALSE and the summary of the race counts that as a
#   failure.
# ---------------------------------------------------------------------------
race_completed=true
