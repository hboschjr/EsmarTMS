#!/usr/bin/env bash
# plan: 2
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
# Prints exactly two result lines:
#   ok - concurrent creation issues 100 unique loadcons
#   not ok - concurrent creation issues 100 unique loadcons (...)
#   ok - R1-8: concurrent leg insert and load value raise cannot bypass GIT
#   not ok - R1-8: concurrent leg insert and load value raise cannot bypass GIT (...)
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
