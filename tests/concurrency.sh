#!/usr/bin/env bash
# plan: 5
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
# Prints exactly five result lines:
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

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# a customer for the new loads (the runner recreates the database every run)
"${PSQL[@]}" -c "insert into public.customers (id, name, sage_code, sage_name)
                  select '${CUSTOMER_ID}', 'Test Concurrency Customer', 'CUST-CONC',
                         'Test Concurrency Customer'
                  where to_regclass('public.customers') is not null
                  on conflict (id) do nothing;" >/dev/null 2>&1

# one psql session per worker, 25 separate statements (=> 25 separate transactions)
for s in $(seq 1 "$SESSIONS"); do
  : >"$work/session_$s.sql"
  for n in $(seq 1 "$LOADS_PER_SESSION"); do
    echo "insert into public.loads (kind, customer_id) select 'LC', id from public.customers where id = '${CUSTOMER_ID}';" >>"$work/session_$s.sql"
  done
  "${PSQL[@]}" -f "$work/session_$s.sql" >"$work/session_$s.out" 2>&1 &
done
wait

total="$("${PSQL[@]}" -c "select count(*) from public.loads where customer_id = '${CUSTOMER_ID}';" 2>/dev/null | head -n 1 | tr -d '[:space:]')"
distinct="$("${PSQL[@]}" -c "select count(distinct loadcon) from public.loads where customer_id = '${CUSTOMER_ID}';" 2>/dev/null | head -n 1 | tr -d '[:space:]')"

expected=$((SESSIONS * LOADS_PER_SESSION))
if [ "$total" = "$expected" ] && [ "$distinct" = "$expected" ]; then
  echo "ok - concurrent creation issues 100 unique loadcons"
else
  echo "not ok - concurrent creation issues 100 unique loadcons (created=${total:-0} distinct=${distinct:-0} expected=${expected})"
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
  echo "ok - R1-8: concurrent leg insert and load value raise cannot bypass GIT"
else
  echo "not ok - R1-8: concurrent leg insert and load value raise cannot bypass GIT (${violations:-0} legs above the cover of their vehicle)"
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
  echo "ok - R1-8: exactly one race statement is refused with a GIT error and the other one succeeds"
else
  echo "not ok - R1-8: exactly one race statement is refused with a GIT error and the other one succeeds (A: errors=${a_err} git=${a_git}, B: errors=${b_err} git=${b_git})"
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
C_TRANSPORTER_ID='d8000000-0000-4000-8000-000000000001'
C_REQUEST_ID='d8000000-0000-4000-8000-000000000002'
C_ADMIN_ID='a0000000-0000-4000-8000-000000000002'
C_MGMT1_ID='a0000000-0000-4000-8000-000000000004'
C_MGMT2_ID='a0000000-0000-4000-8000-000000000005'

# the users and the transporter of the race (the test files of the suite run
# in a transaction that is rolled back, so the users of the seed are not there)
"${PSQL[@]}" -c "
  insert into auth.users (id, email) values
    ('${C_ADMIN_ID}',  'race-admin@test.local'),
    ('${C_MGMT1_ID}', 'race-mgmt1@test.local'),
    ('${C_MGMT2_ID}', 'race-mgmt2@test.local')
  on conflict (id) do nothing;

  insert into public.app_users (user_id, role, active)
  values ('${C_ADMIN_ID}',  'administration', true),
         ('${C_MGMT1_ID}', 'management', true),
         ('${C_MGMT2_ID}', 'management', true)
  on conflict (user_id) do nothing;

  insert into public.transporters (id, name, sage_code, sage_name, status)
  values ('${C_TRANSPORTER_ID}', 'Test Race Transporter P3', 'TR-RACE-P3',
          'Test Race Transporter P3', 'draft')
  on conflict (id) do nothing;" >/dev/null 2>&1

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

case "$race_state" in
  'rejected|unconsumed|draft'|'rejected|unconsumed|pending_approval')
    echo "ok - P3-C02: the race of the reject and the final step ends with ONE consistent decision (the request is rejected and not consumed)"
    ;;
  'approved|consumed|approved')
    echo "ok - P3-C02: the race of the reject and the final step ends with ONE consistent decision (the request is approved and consumed)"
    ;;
  *)
    echo "not ok - P3-C02: the race of the reject and the final step ends with ONE consistent decision (the state is ${race_state:-unknown})"
    ;;
esac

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

if [ "${consistent:-no}" = "yes" ]; then
  echo "ok - P3-C02: the transporter is never approved on a rejected or on a pending request, and a rejected request is never consumed"
else
  echo "not ok - P3-C02: the transporter is never approved on a rejected or on a pending request, and a rejected request is never consumed (the state is ${race_state:-unknown})"
fi
