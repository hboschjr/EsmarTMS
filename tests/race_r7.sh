#!/usr/bin/env bash
# plan: 27
# ---------------------------------------------------------------------------
# tests/race_r7.sh - the races of the review round 7 (Dennis, the should-fix
# S4 of the round: the race script has to test WHAT IT CLAIMS).
#
# THE RACES (two psql sessions with a FORCED interleaving, every race in BOTH
# orders - the first session first and the second session first):
#
#   1. the RAISE of the value of a load vs the DELIVERY of its leg;
#   2. the RAISE of the value of a load vs the SWAP of the truck of a CLOSED
#      (delivered) leg.
#
# THE INTERLEAVING: the first session takes the row lock of the load and HOLDS
# it (a write that changes nothing of the rules - the notes - and a pg_sleep),
# the second session writes in the meantime and WAITS for that lock.  When the
# first session commits (or rolls back), the second one is judged on the
# COMMITTED state (READ COMMITTED takes a fresh snapshot for every statement)
# - the interleaving is therefore forced and not a coincidence.
#
# THE SESSIONS: every session runs as an APPLICATION role - never as the
# superuser:
#     select set_config('request.jwt.claims', '{"sub":"<uid>","role":"authenticated"}', true);
#     set local role authenticated;
# the same pattern as tests/helpers.sql's tap.login.  The operations user
# (a0000000-...-0003) delivers the leg, the management user
# (a0000000-...-0004) raises the value and swaps the truck.  Only the FIXTURE
# and the CLEANUP run as postgres.
#
# THE EXPECTED OUTCOME of every race: the RAISE is REFUSED - there is no
# matching grant in public.git_overrides - with a 'GIT: ...' message of the
# server, and the OTHER session WINS (exit status 0 and no error at all).  The
# final state has to be CONSISTENT as well: no delivered leg of the fixtures
# may be left uncovered (the value of its load is within the cover of its
# snapshot, unless a matching grant covers it) and the value of the load may
# never stand above the cover without a matching grant.
#
# THE FIXTURES: every id is FRESH on every run (gen_random_uuid()) and every
# id carries the prefix of THIS script (3a000000 / 3b000000 / f9000000 /
# b9000000) - the script never touches a row of another test.
#
# THE DATABASE: the script uses the database of the runner (tms_test) and it
# creates no database of its own.  It is NOT part of the fixed plan harness:
# scripts/test.sh does NOT run this file.
#
# Usage:   bash scripts/test.sh          # the suite (this file is not run)
#          bash tests/race_r7.sh          # the races (after a suite run)
#          PGHOST=/tmp PGPORT=54329 PGUSER=postgres bash tests/race_r7.sh
# ---------------------------------------------------------------------------
set -u

PGHOST="${PGHOST:-/tmp}"
PGPORT="${PGPORT:-54329}"
PGUSER="${PGUSER:-postgres}"
PGDATABASE="${PGDATABASE:-tms_test}"

PSQL=(psql -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -d "$PGDATABASE" -Atq -v ON_ERROR_STOP=0)
# the sessions need their EXIT STATUS: a refused statement has to be told
# apart from a session that ran to the end
PSQL_STRICT=(psql -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -d "$PGDATABASE" -Atq -v ON_ERROR_STOP=1)

CUSTOMER_ID='c0000000-0000-4000-8000-000000000001'
OPS_UID='a0000000-0000-4000-8000-000000000003'
MGMT_UID='a0000000-0000-4000-8000-000000000004'

plan_count=27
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

# a single value of the script itself - it runs as postgres, so it sees every
# row of the database (the RLS of the caller may never hide a row)
query() {
  "${PSQL[@]}" -c "$1" 2>/dev/null | head -n 1 | tr -d '[:space:]'
}

# the outcome of a session is NEVER swallowed: the exit status and the message
# of the server are printed
print_session() {
  local name="$1" status="$2" msg
  msg="$(tr '\n' ' ' <"$work/$name.err" 2>/dev/null | sed 's/[[:space:]][[:space:]]*/ /g' | cut -c1-240)"
  echo "# session $name - exit status $status"
  echo "#   server message: ${msg:-(none)}"
}

# ---------------------------------------------------------------------------
# THE IDS OF THE FIXTURES: fresh on every run, with the prefix of this script
# ---------------------------------------------------------------------------
new_ids() {
  "${PSQL[@]}" -c "select string_agg('${1}' || substr(md5(gen_random_uuid()::text), 1, 12), ' ' order by n)
                        from generate_series(1, ${2}) n;" 2>/dev/null | head -n 1
}

read -r LOAD_1A LOAD_1B LOAD_2A LOAD_2B <<<"$(new_ids '3a000000-0000-4000-8000-' 4)"
read -r LEG_1A LEG_1B LEG_2A LEG_2B <<<"$(new_ids '3b000000-0000-4000-8000-' 4)"
read -r VEH_A VEH_B <<<"$(new_ids 'f9000000-0000-4000-8000-' 2)"
read -r TRANSPORTER <<<"$(new_ids 'b9000000-0000-4000-8000-' 1)"

for id in "$LOAD_1A" "$LOAD_1B" "$LOAD_2A" "$LOAD_2B" \
          "$LEG_1A" "$LEG_1B" "$LEG_2A" "$LEG_2B" \
          "$VEH_A" "$VEH_B" "$TRANSPORTER"; do
  if [ -z "$id" ]; then
    echo "not ok - the ids of the fixtures are fresh (the database did not answer)"
    echo "SUMMARY: planned=$plan_count passed=0 failed=$plan_count"
    exit 1
  fi
done

# ---------------------------------------------------------------------------
# THE FIXTURE (as postgres - the only other thing that runs as postgres is
# the cleanup at the end)
#
# A transporter, TWO trucks with a real GIT policy and a cover of 500 000
# (GIT-RACE-1 and GIT-RACE-2 - the policy number holds letters and digits, so
# it stays a policy number) and FOUR loads of 400 000 with one leg each.
#
# The legs of the SECOND race are CLOSED (delivered) before the race: the
# swap of a closed leg is a write of the management.
# ---------------------------------------------------------------------------
"${PSQL[@]}" -c "
  insert into public.customers (id, name, sage_code, sage_name)
  values ('${CUSTOMER_ID}', 'Test Customer A', 'CUST-001', 'Test Customer A')
  on conflict (id) do nothing;

  insert into public.transporters (id, name, sage_code, sage_name, status)
  values ('${TRANSPORTER}', 'Test Transporter Race R7', 'TR-R7-RACE',
          'Test Transporter Race R7', 'draft');

  insert into public.transporter_vehicles
    (id, transporter_id, registration, git_policy_number, git_insurer,
     git_cover_limit_zar, git_expiry, driver_licence_expiry)
  values ('${VEH_A}', '${TRANSPORTER}', 'RACE-R7-A', 'GIT-RACE-1', 'Test Insurer',
          500000.00, current_date + 3650, current_date + 900),
         ('${VEH_B}', '${TRANSPORTER}', 'RACE-R7-B', 'GIT-RACE-2', 'Test Insurer',
          500000.00, current_date + 3650, current_date + 900);

  insert into public.loads (id, kind, customer_id, load_value_zar, notes)
  values ('${LOAD_1A}', 'LC', '${CUSTOMER_ID}', 400000.00, 'race 1 - the raise first'),
         ('${LOAD_1B}', 'LC', '${CUSTOMER_ID}', 400000.00, 'race 1 - the delivery first'),
         ('${LOAD_2A}', 'LC', '${CUSTOMER_ID}', 400000.00, 'race 2 - the raise first'),
         ('${LOAD_2B}', 'LC', '${CUSTOMER_ID}', 400000.00, 'race 2 - the swap first');

  insert into public.legs (id, load_id, seq, transporter_id, vehicle_id,
                           delivery_date, status)
  values ('${LEG_1A}', '${LOAD_1A}', 1, '${TRANSPORTER}', '${VEH_A}', current_date + 10, 'planned'),
         ('${LEG_1B}', '${LOAD_1B}', 1, '${TRANSPORTER}', '${VEH_A}', current_date + 10, 'planned'),
         ('${LEG_2A}', '${LOAD_2A}', 1, '${TRANSPORTER}', '${VEH_A}', current_date + 10, 'planned'),
         ('${LEG_2B}', '${LOAD_2B}', 1, '${TRANSPORTER}', '${VEH_A}', current_date + 10, 'planned');

  update public.legs set status = 'delivered' where id in ('${LEG_2A}', '${LEG_2B}');" \
  >"$work/fixture.out" 2>&1
fixture_status=$?

if [ "$fixture_status" -ne 0 ]; then
  result_not_ok "the fixture of the races is in place" \
    "the setup failed: $(tr '\n' ' ' <"$work/fixture.out" | cut -c1-200)"
  echo "SUMMARY: planned=$plan_count passed=$ok_count failed=$((plan_count - ok_count))"
  exit 1
fi

fixture_rows="$(query "
  select (select count(*) from public.transporters where id = '${TRANSPORTER}')
       + (select count(*) from public.transporter_vehicles
            where id in ('${VEH_A}', '${VEH_B}'))
       + (select count(*) from public.loads
            where id in ('${LOAD_1A}', '${LOAD_1B}', '${LOAD_2A}', '${LOAD_2B}'))
       + (select count(*) from public.legs
            where id in ('${LEG_1A}', '${LEG_1B}', '${LEG_2A}', '${LEG_2B}'));")"
if [ "$fixture_rows" = "11" ]; then
  result_ok "the fixture of the races is in place (1 transporter, 2 trucks, 4 loads, 4 legs)"
else
  result_not_ok "the fixture of the races is in place (1 transporter, 2 trucks, 4 loads, 4 legs)" \
    "only ${fixture_rows:-0} of the 11 rows are there"
fi

# ---------------------------------------------------------------------------
# A SESSION: an application role, a transaction and the statements of the race
# ---------------------------------------------------------------------------
# app_session <name> <uid> <body>
app_session() {
  local name="$1" uid="$2" body="$3"
  cat >"$work/$name.sql" <<SQL
begin;
select set_config('request.jwt.claims', '{"sub":"${uid}","role":"authenticated"}', true);
set local role authenticated;
select current_user;
${body}
commit;
SQL
  "${PSQL_STRICT[@]}" -f "$work/$name.sql" >"$work/$name.out" 2>"$work/$name.err"
}

# ---------------------------------------------------------------------------
# THE COVER OF A DELIVERED LEG: the snapshot of the leg has to carry the value
# of its load - unless a MATCHING grant covers it (the same matcher as
# private.git_override_covers)
# ---------------------------------------------------------------------------
uncovered_legs() {
  "${PSQL[@]}" -c "
    select count(*)
      from public.legs l
      join public.loads lo on lo.id = l.load_id
     where l.id = '$1'
       and l.status = 'delivered'
       and (l.git_snapshot_policy_number is null
            or l.git_snapshot_policy_number !~ '[[:alnum:]]'
            or l.git_snapshot_cover_limit_zar is null
            or l.git_snapshot_expiry is null
            or lo.load_value_zar is null
            or (lo.load_value_zar > l.git_snapshot_cover_limit_zar
                and not exists (
                      select 1
                        from public.git_overrides o
                        join public.transporter_vehicles v
                          on v.id = o.granted_vehicle_id
                       where o.leg_id = l.id
                         and o.voided_at is null
                         and o.granted_vehicle_id = l.vehicle_id
                         and o.granted_delivery_date = l.delivery_date
                         and o.granted_value_zar is not null
                         and lo.load_value_zar <= o.granted_value_zar
                         and o.granted_policy_number is not null
                         and o.granted_policy_number ~ '[[:alnum:]]'
                         and o.granted_cover_limit_zar is not null
                         and o.granted_policy_expiry is not null
                         and v.git_policy_number is not null
                         and v.git_policy_number ~ '[[:alnum:]]'
                         and v.git_cover_limit_zar is not null
                         and v.git_expiry is not null
                         and v.git_policy_number = o.granted_policy_number
                         and v.git_cover_limit_zar = o.granted_cover_limit_zar
                         and v.git_expiry = o.granted_policy_expiry)));" 2>/dev/null \
    | head -n 1 | tr -d '[:space:]'
}

# ---------------------------------------------------------------------------
# THE ROUND: the first session holds the row lock of the load, the second one
# writes while it waits for that lock
#
#   race_round <label> <the loser: holder|waiter> <the kind: delivery|swap>
#               <the load> <the leg>
#
# The RAISE is the loser of every race: the value of the load goes above the
# cover of the truck of its leg and there is no matching grant, so the GIT
# check of the server refuses it.
# ---------------------------------------------------------------------------
race_round() {
  local label="$1" loser="$2" kind="$3" load="$4" leg="$5"
  local raise_body raise_holder other_body other_holder h_body w_body h_uid w_uid
  local h_pid w_pid h_status w_status

  raise_body="update public.loads
                set load_value_zar = 600000.00,
                    edit_reason = '${label}: the raise of the value over the cover'
              where id = '${load}';"

  case "$kind" in
    delivery)
      other_body="update public.legs set status = 'delivered' where id = '${leg}';"
      other_uid="$OPS_UID" ;;
    swap)
      other_body="update public.legs
                    set vehicle_id = '${VEH_B}',
                        edit_reason = '${label}: the swap of the truck of the closed leg'
                  where id = '${leg}';"
      other_uid="$MGMT_UID" ;;
    *)
      echo "not ok - $label: the kind of the race is known (${kind})"
      return ;;
  esac

  # the holder of the lock: the write that takes the row lock of the load and
  # the sleep that holds it
  raise_holder="update public.loads set notes = '${label}: the holder of the lock' where id = '${load}';
select pg_sleep(2);
${raise_body}"
  other_holder="${other_body}
select pg_sleep(2);"

  if [ "$loser" = "holder" ]; then
    h_body="$raise_holder"; h_uid="$MGMT_UID"
    w_body="$other_body";    w_uid="$other_uid"
  else
    h_body="$other_holder";  h_uid="$other_uid"
    w_body="$raise_body";    w_uid="$MGMT_UID"
  fi

  app_session "${label}-holder" "$h_uid" "$h_body" &
  h_pid=$!
  sleep 0.5
  app_session "${label}-waiter" "$w_uid" "$w_body" &
  w_pid=$!

  wait "$h_pid"; h_status=$?
  wait "$w_pid"; w_status=$?

  print_session "${label}-holder" "$h_status"
  print_session "${label}-waiter" "$w_status"

  local loser_name loser_status winner_name winner_status
  if [ "$loser" = "holder" ]; then
    loser_name="${label}-holder"; loser_status="$h_status"
    winner_name="${label}-waiter"; winner_status="$w_status"
  else
    loser_name="${label}-waiter"; loser_status="$w_status"
    winner_name="${label}-holder"; winner_status="$h_status"
  fi

  # (1) both sessions ran as an APPLICATION role
  local h_role w_role
  h_role="$(head -n 1 "$work/${label}-holder.out" 2>/dev/null)"
  w_role="$(head -n 1 "$work/${label}-waiter.out" 2>/dev/null)"
  if [ "$h_role" = "authenticated" ] && [ "$w_role" = "authenticated" ]; then
    result_ok "$label: both sessions ran as the application role"
  else
    result_not_ok "$label: both sessions ran as the application role" \
      "the holder was '${h_role:-none}' and the waiter was '${w_role:-none}'"
  fi

  # (2) the loser was REFUSED
  if [ "$loser_status" -ne 0 ]; then
    result_ok "$label: the raise of the value was refused"
  else
    result_not_ok "$label: the raise of the value was refused" \
      "the session exited with 0 - the value was raised"
  fi

  # (3) the refusal carries the message of the GIT check
  if grep -q 'GIT:' "$work/$loser_name.err" 2>/dev/null; then
    result_ok "$label: the refusal of the raise is a GIT refusal"
  else
    result_not_ok "$label: the refusal of the raise is a GIT refusal" \
      "the message was: $(tr '\n' ' ' <"$work/$loser_name.err" 2>/dev/null | cut -c1-160)"
  fi

  # (4) the winner of the race SUCCEEDED - no error at all
  if [ "$winner_status" -eq 0 ] && [ ! -s "$work/$winner_name.err" ]; then
    result_ok "$label: the other session of the race succeeded"
  else
    result_not_ok "$label: the other session of the race succeeded" \
      "the exit status was $winner_status and the message was: $(tr '\n' ' ' <"$work/$winner_name.err" 2>/dev/null | cut -c1-160)"
  fi

  # (5) the value of the load never stood above the cover
  local value
  value="$(query "select load_value_zar from public.loads where id = '${load}';")"
  if [ "$value" = "400000.00" ]; then
    result_ok "$label: the value of the load is still 400000.00"
  else
    result_not_ok "$label: the value of the load is still 400000.00" \
      "the value is ${value:-none}"
  fi

  # (6) no delivered leg of the race is left uncovered
  local uncovered
  uncovered="$(uncovered_legs "$leg")"
  if [ "$uncovered" = "0" ]; then
    result_ok "$label: no delivered leg of the race is left uncovered"
  else
    result_not_ok "$label: no delivered leg of the race is left uncovered" \
      "${uncovered:-?} delivered leg(s) carry no cover"
  fi
}

# ---------------------------------------------------------------------------
# THE RACES - every race in BOTH orders
# ---------------------------------------------------------------------------

# RACE 1 - the raise of the value vs the DELIVERY of the leg
race_round "race 1 - the raise first"  holder delivery "$LOAD_1A" "$LEG_1A"
race_round "race 1 - the delivery first" waiter delivery "$LOAD_1B" "$LEG_1B"

# RACE 2 - the raise of the value vs the SWAP of the truck of a CLOSED leg
race_round "race 2 - the raise first"  holder swap "$LOAD_2A" "$LEG_2A"
race_round "race 2 - the swap first"   waiter swap "$LOAD_2B" "$LEG_2B"

# ---------------------------------------------------------------------------
# THE CLEANUP (as postgres, in ONE transaction): the rows of the run are
# removed - only the triggers that BLOCK the delete are switched off, and
# they are switched on again in the same transaction
#
#   * the legs: the lock of a closed leg refuses the delete of a delivered leg;
#   * the loads: a load is cancelled, never deleted.
#
# The customer of the seed is NOT removed: it is the row of the seed and not
# a row of this run.
# ---------------------------------------------------------------------------
"${PSQL[@]}" -c "
  begin;
  alter table public.legs disable trigger user;
  alter table public.loads disable trigger loads_trg_no_delete;
  delete from public.legs
   where id in ('${LEG_1A}', '${LEG_1B}', '${LEG_2A}', '${LEG_2B}');
  alter table public.legs enable trigger user;
  alter table public.loads enable trigger loads_trg_no_delete;
  delete from public.loads
   where id in ('${LOAD_1A}', '${LOAD_1B}', '${LOAD_2A}', '${LOAD_2B}');
  delete from public.transporter_vehicles
   where id in ('${VEH_A}', '${VEH_B}');
  delete from public.transporters where id = '${TRANSPORTER}';
  delete from public.audit_log
   where record_id in ('${LEG_1A}', '${LEG_1B}', '${LEG_2A}', '${LEG_2B}',
                       '${LOAD_1A}', '${LOAD_1B}', '${LOAD_2A}', '${LOAD_2B}',
                       '${VEH_A}', '${VEH_B}', '${TRANSPORTER}');
  commit;" >"$work/cleanup.out" 2>&1
cleanup_status=$?

leftovers="$("${PSQL[@]}" -c "
  select coalesce(string_agg(t, ', '), '') from (
      select 'leg ' || id::text as t from public.legs
       where id in ('${LEG_1A}', '${LEG_1B}', '${LEG_2A}', '${LEG_2B}')
      union all
      select 'load ' || id::text from public.loads
       where id in ('${LOAD_1A}', '${LOAD_1B}', '${LOAD_2A}', '${LOAD_2B}')
      union all
      select 'truck ' || id::text from public.transporter_vehicles
       where id in ('${VEH_A}', '${VEH_B}')
      union all
      select 'transporter ' || id::text from public.transporters
       where id = '${TRANSPORTER}') s;" 2>/dev/null | head -n 1)"

if [ "$cleanup_status" -eq 0 ] && [ -z "$leftovers" ]; then
  result_ok "the cleanup removed every row of the run"
else
  result_not_ok "the cleanup removed every row of the run" \
    "the cleanup exited with $cleanup_status and these rows are left: ${leftovers:-none}"
fi

audit_rows="$(query "
  select count(*) from public.audit_log
   where record_id in ('${LEG_1A}', '${LEG_1B}', '${LEG_2A}', '${LEG_2B}',
                       '${LOAD_1A}', '${LOAD_1B}', '${LOAD_2A}', '${LOAD_2B}',
                       '${VEH_A}', '${VEH_B}', '${TRANSPORTER}');")"
if [ "$audit_rows" = "0" ]; then
  result_ok "the cleanup removed the audit rows of the run"
else
  result_not_ok "the cleanup removed the audit rows of the run" \
    "${audit_rows:-?} audit row(s) are left"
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
