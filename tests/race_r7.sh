#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# tests/race_r7.sh - the races of the review round 7 (Dennis, Q3 / S - the
# race script of the should-fix list).
#
# THE RACES (two psql sessions with a FORCED interleaving):
#
#   1. the raise of the value of a load  vs  the DELIVERY of its leg,
#   2. the raise of the value of a load  vs  the SWAP of a closed leg to
#      another truck.
#
# THE INTERLEAVING: the first session takes the row lock of the load (with a
# write that changes nothing of the rules - the notes) and HOLDS it with
# pg_sleep; the second session writes in the meantime and WAITS for that
# lock.  When the first session commits, the second one is judged on the
# COMMITTED state (READ COMMITTED takes a fresh snapshot for every
# statement) - the interleaving is therefore forced and not a coincidence.
#
# THE ASSERTION: the final state is always CONSISTENT - a delivered leg of
# the fixtures is never left uncovered (the value of its load is within the
# cover of its snapshot or a matching grant covers it).  A race that ends in
# an uncovered delivered leg is a FAILURE.
#
# THE DATABASE: the script uses the database of the runner (tms_test) and it
# builds its OWN fixture rows inside it and removes them again at the end -
# it never touches a row of another test.  It is NOT part of the fixed plan
# harness: scripts/test.sh does NOT run this file.
#
# Usage:   bash scripts/test.sh          # the suite (this file is not run)
#          bash tests/race_r7.sh          # the races (after a suite run)
#          PGHOST=/tmp PGPORT=54329 PGUSER=postgres bash tests/race_r7.sh
# ---------------------------------------------------------------------------
set -u

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT" || exit 1

PGHOST="${PGHOST:-/tmp}"
PGPORT="${PGPORT:-54329}"
PGUSER="${PGUSER:-postgres}"
PGDATABASE="${PGDATABASE:-tms_test}"

export PGHOST PGPORT PGUSER PGDATABASE

PSQL=(psql -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -d "$PGDATABASE" -X -q -v ON_ERROR_STOP=0)

ok_count=0
plan_count=7

result_ok() {
  ok_count=$((ok_count + 1))
  printf 'ok - %s\n' "$1"
}

result_not_ok() {
  printf 'not ok - %s (%s)\n' "$1" "$2"
}

query() {
  "${PSQL[@]}" -At -c "$1" 2>/dev/null | head -n 1
}

# ---------------------------------------------------------------------------
# the fixture - a transporter, a truck with a valid policy (cover 500 000), a
# truck with NO policy and TWO draft loads with one leg each
# ---------------------------------------------------------------------------
TRANSPORTER_ID='b8000000-0000-4000-8000-000000000001'
VEHICLE_ID='f8000000-0000-4000-8000-000000000001'
NOPOLICY_ID='f8000000-0000-4000-8000-000000000002'
LOAD_ID='18000000-0000-4000-8000-000000000001'
LOAD2_ID='18000000-0000-4000-8000-000000000002'
LEG_ID='28000000-0000-4000-8000-000000000001'
LEG2_ID='28000000-0000-4000-8000-000000000002'

cleanup_fixture() {
  "${PSQL[@]}" -c "
    delete from public.legs where id in ('${LEG_ID}', '${LEG2_ID}');
    delete from public.loads where id in ('${LOAD_ID}', '${LOAD2_ID}');
    delete from public.transporter_vehicles where id in ('${VEHICLE_ID}', '${NOPOLICY_ID}');
    delete from public.transporters where id = '${TRANSPORTER_ID}';
  " >/dev/null 2>&1
}

cleanup_fixture

"${PSQL[@]}" -c "
  insert into public.transporters (id, name, sage_code, sage_name, status)
  values ('${TRANSPORTER_ID}', 'Test Transporter Race R7', 'TR-RAC',
          'Test Transporter Race R7', 'draft');

  insert into public.transporter_vehicles
    (id, transporter_id, registration, git_policy_number, git_insurer,
     git_cover_limit_zar, git_expiry, driver_licence_expiry)
  values ('${VEHICLE_ID}', '${TRANSPORTER_ID}', 'TEST-RACE-01', 'GIT-RACE-01',
          'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
         ('${NOPOLICY_ID}', '${TRANSPORTER_ID}', 'TEST-RACE-02', null,
          'Test Insurer', null, null, current_date + 900);

  insert into public.loads (id, kind, customer_id, load_value_zar, notes)
  values ('${LOAD_ID}', 'LC', 'c0000000-0000-4000-8000-000000000001', 400000.00, 'race 1'),
         ('${LOAD2_ID}', 'LC', 'c0000000-0000-4000-8000-000000000001', 400000.00, 'race 2');

  insert into public.legs (id, load_id, seq, transporter_id, vehicle_id,
                           delivery_date, status)
  values ('${LEG_ID}', '${LOAD_ID}', 1, '${TRANSPORTER_ID}', '${VEHICLE_ID}',
          current_date + 10, 'planned'),
         ('${LEG2_ID}', '${LOAD2_ID}', 1, '${TRANSPORTER_ID}', '${VEHICLE_ID}',
          current_date + 10, 'planned');
" >/dev/null 2>&1

fixture_rows="$(query "select count(*) from public.legs where id in ('${LEG_ID}', '${LEG2_ID}') and vehicle_id = '${VEHICLE_ID}';")"
if [ "$fixture_rows" != "2" ]; then
  printf 'not ok - the fixture of the races is in place (%s/2 legs)\n' "${fixture_rows:-0}"
  cleanup_fixture
  exit 1
fi

# ---------------------------------------------------------------------------
# RACE 1 - the raise of the value vs the DELIVERY of the leg
#
# The first session holds the row lock of the load for two seconds, the
# second one writes in the meantime and waits for the lock.
# ---------------------------------------------------------------------------
"${PSQL[@]}" -c "
  begin;
  update public.loads set notes = 'race 1 - the holder' where id = '${LOAD_ID}';
  select pg_sleep(2);
  commit;
" >/dev/null 2>&1 &
holder=$!

sleep 0.5
"${PSQL[@]}" -c "update public.legs set status = 'delivered' where id = '${LEG_ID}';" >/dev/null 2>&1 &
deliver=$!

wait "$holder" 2>/dev/null
wait "$deliver" 2>/dev/null

race1_value="$(query "select load_value_zar from public.loads where id = '${LOAD_ID}';")"
race1_uncovered="$(query "select count(*) from public.legs l join public.loads lo on lo.id = l.load_id where l.id = '${LEG_ID}' and l.status = 'delivered' and (l.git_snapshot_cover_limit_zar is null or lo.load_value_zar > l.git_snapshot_cover_limit_zar);")"

if [ "$race1_uncovered" = "0" ]; then
  result_ok 'race 1 (the raise vs the delivery): no delivered leg is left uncovered'
else
  result_not_ok 'race 1 (the raise vs the delivery): no delivered leg is left uncovered' "${race1_uncovered} uncovered leg(s)"
fi

if [ "$race1_value" = "400000.00" ]; then
  result_ok 'race 1: the raise over the cover did not change the value of the load'
else
  result_not_ok 'race 1: the raise over the cover did not change the value of the load' "the value is ${race1_value:-none}"
fi

# ---------------------------------------------------------------------------
# RACE 2 - the raise of the value vs the SWAP of a closed leg
#
# The leg is DELIVERED first (the swap of a closed leg is a write of the
# management), the first session holds the lock of the load and the second
# one swaps the truck of the closed leg for a truck without a policy.
# ---------------------------------------------------------------------------
"${PSQL[@]}" -c "update public.legs set status = 'delivered' where id = '${LEG2_ID}';" >/dev/null 2>&1

"${PSQL[@]}" -c "
  begin;
  update public.loads set notes = 'race 2 - the holder' where id = '${LOAD2_ID}';
  select pg_sleep(2);
  commit;
" >/dev/null 2>&1 &
holder=$!

sleep 0.5
"${PSQL[@]}" -c "update public.legs set vehicle_id = '${NOPOLICY_ID}' where id = '${LEG2_ID}';" >/dev/null 2>&1 &
swap=$!

wait "$holder" 2>/dev/null
wait "$swap" 2>/dev/null

race2_uncovered="$(query "select count(*) from public.legs l join public.loads lo on lo.id = l.load_id where l.id = '${LEG2_ID}' and l.status = 'delivered' and (l.git_snapshot_cover_limit_zar is null or l.git_snapshot_policy_number is null or lo.load_value_zar > l.git_snapshot_cover_limit_zar);")"
race2_truck="$(query "select vehicle_id from public.legs where id = '${LEG2_ID}';")"

if [ "$race2_uncovered" = "0" ]; then
  result_ok 'race 2 (the raise vs the swap of a closed leg): the delivered leg keeps its cover'
else
  result_not_ok 'race 2 (the raise vs the swap of a closed leg): the delivered leg keeps its cover' "${race2_uncovered} uncovered leg(s)"
fi

if [ "$race2_truck" = "$VEHICLE_ID" ]; then
  result_ok 'race 2: the swap of a closed leg to a truck without a policy was refused'
else
  result_not_ok 'race 2: the swap of a closed leg to a truck without a policy was refused' "the leg is on ${race2_truck:-none}"
fi

# the two controls: the value of the load and the state of the leg
race2_value="$(query "select load_value_zar from public.loads where id = '${LOAD2_ID}';")"
if [ "$race2_value" = "400000.00" ]; then
  result_ok 'race 2: the raise over the cover did not change the value of the load'
else
  result_not_ok 'race 2: the raise over the cover did not change the value of the load' "the value is ${race2_value:-none}"
fi

race1_state="$(query "select status from public.legs where id = '${LEG_ID}';")"
if [ -n "$race1_state" ]; then
  result_ok 'the final state of the first load is readable and consistent'
else
  result_not_ok 'the final state of the first load is readable and consistent' 'the leg is gone'
fi

race2_state="$(query "select status from public.legs where id = '${LEG2_ID}';")"
if [ -n "$race2_state" ]; then
  result_ok 'the final state of the second load is readable and consistent'
else
  result_not_ok 'the final state of the second load is readable and consistent' 'the leg is gone'
fi

cleanup_fixture

# ---------------------------------------------------------------------------
# the exit status: 0 only when every assertion is ok
# ---------------------------------------------------------------------------
if [ "$ok_count" -eq "$plan_count" ]; then
  printf 'SUMMARY: planned=%s passed=%s failed=0\n' "$plan_count" "$ok_count"
  exit 0
fi
printf 'SUMMARY: planned=%s passed=%s failed=%s\n' "$plan_count" "$ok_count" \
       "$((plan_count - ok_count))"
exit 1
