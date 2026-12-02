#!/usr/bin/env bash
# plan: 33
# ---------------------------------------------------------------------------
# tests/race_r7.sh - the races of the review round 7 (Dennis, the should-fix S4
# of the round: the race script has to test WHAT IT CLAIMS).
#
# THE RACES (two psql sessions with a FORCED interleaving, every race in BOTH
# orders - the first session first and the second session first):
#   1. the RAISE of the value of a load vs the CUT of the cover of the truck
#      of its leg (the administration lowers the cover of the truck);
#   2. the RAISE of the value of a load vs the SWAP of the truck of a CLOSED
#      (delivered) leg (the management moves the leg onto another truck).
#
# THE OUTCOME DEPENDS ON THE ORDER - that is the whole point of a race:
#   race 1, the raise first: the raise WINS (the value of the load goes up)
#                and the cut is REFUSED (the cover may not go below the value
#                of the load that stands on the truck);
#   race 1, the cut first:   the cut WINS (the cover goes down)
#                and the raise is REFUSED (the value would stand above the
#                cover);
#   race 2, the raise first: the raise WINS and the swap is REFUSED (the
#                truck of the destination covers less than the new value);
#   race 2, the swap first:  the swap WINS and the raise is REFUSED.
#
# THE INTERLEAVING: the first session takes an ADVISORY lock of the script
# and HOLDS it (a pg_sleep), the second session waits for that lock.  When
# the first session commits (or rolls back), the second one is judged on the
# COMMITTED state (READ COMMITTED takes a fresh snapshot for every statement)
# - the interleaving is therefore FORCED and not a coincidence.  The
# advisory lock is used because the two sessions do not write the same row:
# the raise writes the load and the cut writes the truck.
#
# THE SESSIONS: every session runs as an APPLICATION role - never as the
# superuser:
#     select set_config('request.jwt.claims', '{"sub":"<uid>","role":"authenticated"}', true);
#     set local role authenticated;
# the same pattern as tests/helpers.sql's tap.login.  The management user
# (a0000000-...-0004) raises the value and swaps the truck, the administration
# user (a0000000-...-0002) cuts the cover of the truck, the operations user
# (a0000000-...-0003) is not used by this script.  Only the FIXTURE and the
# CLEANUP run as postgres.
#
# THE USERS ARE THE USERS OF THIS SCRIPT: the fixture creates them (see the
# ROOT CAUSE in the fixture below) - the script does not need another file to
# have run before it.
#
# THE FIXTURES: every id is FRESH on every run (gen_random_uuid()) and every
# id carries the prefix of THIS script (3a000000 / 3b000000 / f9000000 /
# b9000000) - the script never touches a row of another test.  Every race
# and every serial control has a truck, a load and a leg of its OWN, so that
# one round never changes the ground of the next one.
#
# THE DATABASE: the script uses the database of the runner (tms_test) and it
# creates no database of its own.  It is NOT part of the fixed plan harness:
# scripts/test.sh does NOT run this file.
#
# THE STATE OF THIS FILE: the truck of a race carries a cover of 700 000 and
# the truck that receives a swapped leg a cover of 500 000.  The raise of the
# value to 600 000 therefore PASSES on its own - the cover is above the value
# - and the outcome of a race is the outcome of the RACE and not the outcome
# of the setup.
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
ADMIN_UID='a0000000-0000-4000-8000-000000000002'
OPS_UID='a0000000-0000-4000-8000-000000000003'
MGMT_UID='a0000000-0000-4000-8000-000000000004'

# the advisory lock of the script: the two sessions of a race wait for it, so
# that the order of the race is FORCED and not a coincidence
RACE_LOCK_KEY=712007

plan_count=33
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

read -r LOAD_1A LOAD_1B LOAD_2A LOAD_2B \
         LOAD_SA LOAD_SB LOAD_SC LOAD_SS <<<"$(new_ids '3a000000-0000-4000-8000-' 8)"
read -r LEG_1A LEG_1B LEG_2A LEG_2B \
         LEG_SA LEG_SB LEG_SC LEG_SS <<<"$(new_ids '3b000000-0000-4000-8000-' 8)"
read -r VEH_1 VEH_1B VEH_2 VEH_2D VEH_2B VEH_2BD \
         VEH_SA VEH_SB VEH_SC VEH_SS VEH_SSD \
  <<<"$(new_ids 'f9000000-0000-4000-8000-' 11)"
read -r TRANSPORTER <<<"$(new_ids 'b9000000-0000-4000-8000-' 1)"

for id in "$LOAD_1A" "$LOAD_1B" "$LOAD_2A" "$LOAD_2B" \
          "$LOAD_SA" "$LOAD_SB" "$LOAD_SC" "$LOAD_SS" \
          "$LEG_1A" "$LEG_1B" "$LEG_2A" "$LEG_2B" \
          "$LEG_SA" "$LEG_SB" "$LEG_SC" "$LEG_SS" \
          "$VEH_1" "$VEH_1B" "$VEH_2" "$VEH_2D" "$VEH_2B" "$VEH_2BD" \
          "$VEH_SA" "$VEH_SB" "$VEH_SC" "$VEH_SS" "$VEH_SSD" \
          "$TRANSPORTER"; do
  if [ -z "$id" ]; then
    echo "not ok - the ids of the fixtures are fresh (the database did not answer)"
    echo "SUMMARY: planned=$plan_count passed=0 failed=$plan_count"
    exit 1
  fi
done

# ---------------------------------------------------------------------------
# THE FIXTURE (as postgres - the only other thing that runs as postgres is
# the cleanup at the end): THE THREE USERS OF THE RACES, a transporter, EIGHT
# trucks with a real GIT policy (GIT-RACE-1 and GIT-RACE-2 - the policy number
# holds letters and digits, so it stays a policy number) and EIGHT loads of
# 400 000 with one leg each.
#
#   the truck of race 1 (VEH_1)      - its cover is cut by the administration
#   the truck of race 2 (VEH_2)      - the raise stands on it
#   the destination truck (VEH_2D)   - the swap moves the leg onto it
#   the trucks of the serial controls - one for every control
#
# The legs of the SECOND race and of the serial controls are CLOSED
# (delivered) before the race: the swap of a closed leg is a write of the
# management.
#
# THE COVER: the truck of a race carries a cover of 700 000 and the truck
# that receives a swapped leg a cover of 500 000.  The raise of the value to
# 600 000 stands on the 700 000 - so a LONE raise passes, and only a race
# against the cut of the cover or against the swap of the truck can refuse
# it.
#
# THE USERS OF THE RACES (THE ROOT CAUSE OF THE PR13 FAILURE): the script
# uses the FIXED ids ADMIN_UID (0002), OPS_UID (0003) and MGMT_UID (0004),
# but it never created them - it relied on the rows that tests/concurrency.sh
# had LEFT BEHIND in the database.  Since the S3 change (df195ab) the users of
# concurrency.sh are FRESH on every run, so those three users were GONE: every
# session of a race ran as a user WITHOUT an app_users row, the RLS filtered
# every write of a race away (0 rows) and the write was "accepted" and
# changed NOTHING (planned=33 passed=17 failed=16).  The script therefore
# creates its OWN users - it may be run on a database that never saw
# concurrency.sh.  The users are created idempotently and the rows are left
# behind: they are the users of this script and not a row of another test.
# ---------------------------------------------------------------------------
"${PSQL[@]}" -c "
  -- THE USERS OF THE RACES (the ROOT CAUSE is in the comment above)
  insert into auth.users (id, email) values
    ('${ADMIN_UID}', 'race-r7-admin@test.local'),
    ('${OPS_UID}',   'race-r7-ops@test.local'),
    ('${MGMT_UID}',  'race-r7-mgmt@test.local')
  on conflict (id) do nothing;

  insert into public.app_users (user_id, role, active)
  values ('${ADMIN_UID}', 'administration', true),
         ('${OPS_UID}',   'operations',     true),
         ('${MGMT_UID}',  'management',     true)
  on conflict (user_id) do update set role = excluded.role, active = true;

  insert into public.customers (id, name, sage_code, sage_name)
  values ('${CUSTOMER_ID}', 'Test Customer A', 'CUST-001', 'Test Customer A')
  on conflict (id) do nothing;

  insert into public.transporters (id, name, sage_code, sage_name, status)
  values ('${TRANSPORTER}', 'Test Transporter Race R7', 'TR-R7-RACE',
          'Test Transporter Race R7', 'draft');

  -- THE COVER: the truck of a race carries a cover of 700 000 and the truck
  -- that receives a swapped leg a cover of 500 000.
  insert into public.transporter_vehicles
    (id, transporter_id, registration, git_policy_number, git_insurer,
     git_cover_limit_zar, git_expiry, driver_licence_expiry)
  values ('${VEH_1}', '${TRANSPORTER}', 'RACE-R7-A1', 'GIT-RACE-1', 'Test Insurer',
          700000.00, current_date + 3650, current_date + 900),
         ('${VEH_1B}', '${TRANSPORTER}', 'RACE-R7-A2', 'GIT-RACE-2', 'Test Insurer',
          700000.00, current_date + 3650, current_date + 900),
         ('${VEH_2}', '${TRANSPORTER}', 'RACE-R7-A3', 'GIT-RACE-3', 'Test Insurer',
          700000.00, current_date + 3650, current_date + 900),
         ('${VEH_2B}', '${TRANSPORTER}', 'RACE-R7-A4', 'GIT-RACE-4', 'Test Insurer',
          700000.00, current_date + 3650, current_date + 900),
         ('${VEH_2D}', '${TRANSPORTER}', 'RACE-R7-A5', 'GIT-RACE-5', 'Test Insurer',
          500000.00, current_date + 3650, current_date + 900),   -- the destination truck
         ('${VEH_2BD}', '${TRANSPORTER}', 'RACE-R7-A6', 'GIT-RACE-6', 'Test Insurer',
          500000.00, current_date + 3650, current_date + 900),   -- the destination truck
         ('${VEH_SA}', '${TRANSPORTER}', 'RACE-R7-B1', 'GIT-RACE-7', 'Test Insurer',
          700000.00, current_date + 3650, current_date + 900),
         ('${VEH_SB}', '${TRANSPORTER}', 'RACE-R7-B2', 'GIT-RACE-8', 'Test Insurer',
          700000.00, current_date + 3650, current_date + 900),
         ('${VEH_SC}', '${TRANSPORTER}', 'RACE-R7-B3', 'GIT-RACE-9', 'Test Insurer',
          700000.00, current_date + 3650, current_date + 900),
         ('${VEH_SS}', '${TRANSPORTER}', 'RACE-R7-B4', 'GIT-RACE-10', 'Test Insurer',
          700000.00, current_date + 3650, current_date + 900),
         ('${VEH_SSD}', '${TRANSPORTER}', 'RACE-R7-B5', 'GIT-RACE-11', 'Test Insurer',
          500000.00, current_date + 3650, current_date + 900);   -- the destination truck

  insert into public.loads (id, kind, customer_id, load_value_zar, notes) values
    ('${LOAD_1A}', 'LC', '${CUSTOMER_ID}', 400000.00, 'race 1 - the raise first'),
    ('${LOAD_1B}', 'LC', '${CUSTOMER_ID}', 400000.00, 'race 1 - the cut first'),
    ('${LOAD_2A}', 'LC', '${CUSTOMER_ID}', 400000.00, 'race 2 - the raise first'),
    ('${LOAD_2B}', 'LC', '${CUSTOMER_ID}', 400000.00, 'race 2 - the swap first'),
    ('${LOAD_SA}', 'LC', '${CUSTOMER_ID}', 400000.00, 'serial - the raise of an open leg'),
    ('${LOAD_SB}', 'LC', '${CUSTOMER_ID}', 400000.00, 'serial - the raise of a delivered leg'),
    ('${LOAD_SC}', 'LC', '${CUSTOMER_ID}', 400000.00, 'serial - the cut of the cover'),
    ('${LOAD_SS}', 'LC', '${CUSTOMER_ID}', 400000.00, 'serial - the swap of the truck');

  insert into public.legs (id, load_id, seq, transporter_id, vehicle_id,
                           delivery_date, status) values
    ('${LEG_1A}', '${LOAD_1A}', 1, '${TRANSPORTER}', '${VEH_1}', current_date + 10, 'planned'),
    ('${LEG_1B}', '${LOAD_1B}', 1, '${TRANSPORTER}', '${VEH_1B}', current_date + 10, 'planned'),
    ('${LEG_2A}', '${LOAD_2A}', 1, '${TRANSPORTER}', '${VEH_2}', current_date + 10, 'planned'),
    ('${LEG_2B}', '${LOAD_2B}', 1, '${TRANSPORTER}', '${VEH_2B}', current_date + 10, 'planned'),
    ('${LEG_SA}', '${LOAD_SA}', 1, '${TRANSPORTER}', '${VEH_SA}', current_date + 10, 'planned'),
    ('${LEG_SB}', '${LOAD_SB}', 1, '${TRANSPORTER}', '${VEH_SB}', current_date + 10, 'planned'),
    ('${LEG_SC}', '${LOAD_SC}', 1, '${TRANSPORTER}', '${VEH_SC}', current_date + 10, 'planned'),
    ('${LEG_SS}', '${LOAD_SS}', 1, '${TRANSPORTER}', '${VEH_SS}', current_date + 10, 'planned');

  update public.legs set status = 'delivered'
   where id in ('${LEG_2A}', '${LEG_2B}', '${LEG_SB}', '${LEG_SS}');" \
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
            where id in ('${VEH_1}', '${VEH_1B}', '${VEH_2}', '${VEH_2D}', '${VEH_2B}',
                         '${VEH_2BD}', '${VEH_SA}', '${VEH_SB}', '${VEH_SC}', '${VEH_SS}',
                         '${VEH_SSD}'))
       + (select count(*) from public.loads
            where id in ('${LOAD_1A}', '${LOAD_1B}', '${LOAD_2A}', '${LOAD_2B}',
                         '${LOAD_SA}', '${LOAD_SB}', '${LOAD_SC}', '${LOAD_SS}'))
       + (select count(*) from public.legs
            where id in ('${LEG_1A}', '${LEG_1B}', '${LEG_2A}', '${LEG_2B}',
                         '${LEG_SA}', '${LEG_SB}', '${LEG_SC}', '${LEG_SS}'))
       + (select count(*) from public.app_users
            where user_id in ('${ADMIN_UID}', '${OPS_UID}', '${MGMT_UID}'));")"
if [ "$fixture_rows" = "31" ]; then
  result_ok "the fixture of the races is in place (1 transporter, 11 trucks, 8 loads, 8 legs, 3 users)"
else
  result_not_ok "the fixture of the races is in place (1 transporter, 11 trucks, 8 loads, 8 legs, 3 users)" \
    "only ${fixture_rows:-0} of the 31 rows are there"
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
select 'role=' || current_user;
${body}
commit;
SQL
  "${PSQL_STRICT[@]}" -f "$work/$name.sql" >"$work/$name.out" 2>"$work/$name.err"
}

# ---------------------------------------------------------------------------
# THE COVER OF A DELIVERED LEG: the snapshot of the leg has to carry the value
# of its load - unless a MATCHING grant covers it.  The matcher is the
# server's own one (private.git_override_covers), so the script asks the same
# question as the database: the script itself runs as postgres and may call
# it.
#
# THE PREDICATE OF THE POLICY NUMBER is the ONE of the invariant of the
# delivery as well - private.policy_is_real() - and NOT the locale-dependent
# `[[:alnum:]]`: a policy number that holds no ASCII letter and no ASCII
# digit (a Hangul filler, a fullwidth digit, a punctuation) is no policy
# number, and a snapshot that carries one is an EMPTY snapshot.  A missing
# policy number is covered by the same predicate (a NULL is not a real policy
# number).  The script runs as postgres, so it may call the private function.
# ---------------------------------------------------------------------------
uncovered_legs() {
  "${PSQL[@]}" -c "
    select count(*) from public.legs l join public.loads lo on lo.id = l.load_id
     where l.id = '$1' and l.status = 'delivered'
       and (not private.policy_is_real(l.git_snapshot_policy_number)
            or l.git_snapshot_cover_limit_zar is null
            or l.git_snapshot_expiry is null
            or lo.load_value_zar is null
            or (lo.load_value_zar > l.git_snapshot_cover_limit_zar
                and not private.git_override_covers(l.id, l.vehicle_id,
                                                   lo.load_value_zar,
                                                   l.delivery_date)));" 2>/dev/null \
    | head -n 1 | tr -d '[:space:]'
}

# ---------------------------------------------------------------------------
# THE ROUND OF A RACE
#
#   race_round <label> <the winner: raise|other> <the kind: cut|swap>
#               <the load> <the leg> <the truck> <the destination truck>
#
# The winner of a round is the session that takes the advisory lock FIRST:
# it sleeps, does its write and commits - and the loser waits for the lock
# and is judged on the committed state.  The order of the round is therefore
# the order of the two sessions, and the outcome of the race DEPENDS on it.
#
# THE EXPECTED STATE of a round:
#   the winner is 'raise': the value of the load is 600 000 and the other
#                          session was refused (the cut or the swap);
#   the winner is 'other': the value of the load is still 400 000 and the
#                          cover of the truck is 500 000 (the cut) or the leg
#                          stands on the destination truck (the swap).
# ---------------------------------------------------------------------------
race_round() {
  local label="$1" winner="$2" kind="$3" load="$4" leg="$5" truck="$6" dest="$7"
  local raise_body other_body other_uid h_body w_body h_uid w_uid
  local h_pid w_pid h_status w_status winner_name winner_status loser_name loser_status
  local h_role w_role value cover uncovered r

  raise_body="update public.loads
                set load_value_zar = 600000.00,
                    edit_reason = '${label}: the raise of the value over the cover'
              where id = '${load}';"

  case "$kind" in
    cut)
      other_body="update public.transporter_vehicles
                    set git_cover_limit_zar = 500000.00
                  where id = '${truck}';"
      other_uid="$ADMIN_UID" ;;
    swap)
      other_body="update public.legs
                    set vehicle_id = '${dest}',
                        edit_reason = '${label}: the swap of the truck of the closed leg'
                  where id = '${leg}';"
      other_uid="$MGMT_UID" ;;
    *)
      result_not_ok "$label: the kind of the race is known" "the kind is '${kind}'"
      return ;;
  esac

  # both sessions take the advisory lock of the script and hold it for two
  # seconds - the second one waits for the lock and is judged on the state
  # that the first one commits
  local lock="select pg_advisory_xact_lock(${RACE_LOCK_KEY});
select pg_sleep(2);"

  if [ "$winner" = "raise" ]; then
    h_body="${lock}
${raise_body}"
    h_uid="$MGMT_UID"
    w_body="${lock}
${other_body}"
    w_uid="$other_uid"
  else
    h_body="${lock}
${other_body}"
    h_uid="$other_uid"
    w_body="${lock}
${raise_body}"
    w_uid="$MGMT_UID"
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

  # THE HOLDER IS ALWAYS THE WINNER: it takes the advisory lock first (it
  # starts half a second earlier), it sleeps, it writes and it commits - the
  # waiter waits for the lock and is judged on the committed state.
  winner_name="${label}-holder"; winner_status="$h_status"
  loser_name="${label}-waiter"; loser_status="$w_status"

  # (1) both sessions ran as an APPLICATION role
  h_role="$(grep -m1 '^role=' "$work/${label}-holder.out" 2>/dev/null | sed 's/^role=//')"
  w_role="$(grep -m1 '^role=' "$work/${label}-waiter.out" 2>/dev/null | sed 's/^role=//')"
  if [ "$h_role" = "authenticated" ] && [ "$w_role" = "authenticated" ]; then r=yes; else r=no; fi
  check "$r" "$label: both sessions ran as the application role" \
    "the holder was '${h_role:-none}' and the waiter was '${w_role:-none}'"

  # (2) the WINNER of the race SUCCEEDED - no error at all
  if [ "$winner_status" -eq 0 ] && [ ! -s "$work/$winner_name.err" ]; then r=yes; else r=no; fi
  check "$r" "$label: the winner of the race succeeded" \
    "the exit status was $winner_status and the message was: $(tr '\n' ' ' <"$work/$winner_name.err" 2>/dev/null | cut -c1-160)"

  # (3) the LOSER of the race was REFUSED
  if [ "$loser_status" -ne 0 ]; then r=yes; else r=no; fi
  check "$r" "$label: the loser of the race was refused" \
    "the session exited with 0 - the write was accepted"

  # (4) the refusal of the loser carries the message of the server
  if grep -qE 'GIT:|refused' "$work/$loser_name.err" 2>/dev/null; then r=yes; else r=no; fi
  check "$r" "$label: the refusal of the loser is a refusal of the server" \
    "the message was: $(tr '\n' ' ' <"$work/$loser_name.err" 2>/dev/null | cut -c1-160)"

  # (5) the final state of the race is the expected one: the value of the
  #     load AND the ground of the race (the cover of the truck or the truck
  #     of the leg)
  value="$(query "select load_value_zar from public.loads where id = '${load}';")"
  if [ "$winner" = "raise" ]; then
    want_value="600000.00"
  else
    want_value="400000.00"
  fi
  if [ "$kind" = "cut" ]; then
    ground="$(query "select git_cover_limit_zar from public.transporter_vehicles where id = '${truck}';")"
    what="the cover of the truck"
    if [ "$winner" = "raise" ]; then
      want_ground="700000.00"
    else
      want_ground="500000.00"
    fi
  else
    ground="$(query "select vehicle_id from public.legs where id = '${leg}';")"
    if [ "$winner" = "raise" ]; then
      want_ground="$truck"; what="the truck of the leg"
    else
      want_ground="$dest"; what="the truck of the leg"
    fi
  fi
  if [ "$value" = "$want_value" ] && [ "$ground" = "$want_ground" ]; then r=yes; else r=no; fi
  check "$r" "$label: the final state of the race is the expected one" \
    "the value is ${value:-none} (expected ${want_value}) and ${what} is ${ground:-none} (expected ${want_ground})"

  # (6) no delivered leg of the race is left uncovered
  uncovered="$(uncovered_legs "$leg")"
  if [ "$uncovered" = "0" ]; then r=yes; else r=no; fi
  check "$r" "$label: no delivered leg of the race is left uncovered" \
    "the count of the uncovered delivered legs is ${uncovered:-none}"
}

# ---------------------------------------------------------------------------
# THE RACES - every race in BOTH orders
# ---------------------------------------------------------------------------

# RACE 1 - the raise of the value vs the CUT of the cover of the truck
race_round "race 1 - the raise first" raise cut "$LOAD_1A" "$LEG_1A" "$VEH_1" ""
race_round "race 1 - the cut first"   other cut "$LOAD_1B" "$LEG_1B" "$VEH_1B" ""

# RACE 2 - the raise of the value vs the SWAP of the truck of a CLOSED leg
race_round "race 2 - the raise first" raise swap "$LOAD_2A" "$LEG_2A" "$VEH_2" "$VEH_2D"
race_round "race 2 - the swap first"  other swap "$LOAD_2B" "$LEG_2B" "$VEH_2B" "$VEH_2BD"

# ---------------------------------------------------------------------------
# THE SERIAL CONTROLS (P3R7-RACE-S1*): every write of a race has to SUCCEED
# on its own - there is no race when there is one session.
#
# They are the proof that the outcome of a race is the outcome of the RACE
# and not the outcome of the setup: a lone raise of the value to 600 000 has
# to pass when the truck of the leg carries a cover of 700 000, a lone cut of
# the cover to 500 000 has to pass and a lone swap of the truck of a closed
# leg has to pass.
# ---------------------------------------------------------------------------

# S1a - the lone raise of the value of an OPEN leg
app_session "serial-raise-open" "$MGMT_UID" "update public.loads
                set load_value_zar = 600000.00,
                    edit_reason = 'serial: the raise of the value of an open leg'
              where id = '${LOAD_SA}';"
serial_raise_open_status=$?
print_session "serial-raise-open" "$serial_raise_open_status"

if [ "$serial_raise_open_status" -eq 0 ]; then r=yes; else r=no; fi
check "$r" "P3R7-RACE-S1a: the lone raise of the value of an open leg succeeds" \
  "the session exited with $serial_raise_open_status: $(tr '\n' ' ' <"$work/serial-raise-open.err" 2>/dev/null | cut -c1-160)"

serial_raise_open_value="$(query "select load_value_zar from public.loads where id = '${LOAD_SA}';")"
if [ "$serial_raise_open_value" = "600000.00" ]; then r=yes; else r=no; fi
check "$r" "P3R7-RACE-S1b: the lone raise of the value of an open leg leaves 600000.00" \
  "the value is ${serial_raise_open_value:-none}"

# S1c - the lone raise of the value of a DELIVERED leg
app_session "serial-raise-delivered" "$MGMT_UID" "update public.loads
                set load_value_zar = 600000.00,
                    edit_reason = 'serial: the raise of the value of a delivered leg'
              where id = '${LOAD_SB}';"
serial_raise_delivered_status=$?
print_session "serial-raise-delivered" "$serial_raise_delivered_status"

if [ "$serial_raise_delivered_status" -eq 0 ]; then r=yes; else r=no; fi
check "$r" "P3R7-RACE-S1c: the lone raise of the value of a delivered leg succeeds" \
  "the session exited with $serial_raise_delivered_status: $(tr '\n' ' ' <"$work/serial-raise-delivered.err" 2>/dev/null | cut -c1-160)"

serial_raise_delivered_value="$(query "select load_value_zar from public.loads where id = '${LOAD_SB}';")"
if [ "$serial_raise_delivered_value" = "600000.00" ]; then r=yes; else r=no; fi
check "$r" "P3R7-RACE-S1d: the lone raise of the value of a delivered leg leaves 600000.00" \
  "the value is ${serial_raise_delivered_value:-none}"

# S1e - the lone CUT of the cover of the truck
app_session "serial-cut" "$ADMIN_UID" "update public.transporter_vehicles
                set git_cover_limit_zar = 500000.00
              where id = '${VEH_SC}';"
serial_cut_status=$?
print_session "serial-cut" "$serial_cut_status"

serial_cut_cover="$(query "select git_cover_limit_zar from public.transporter_vehicles where id = '${VEH_SC}';")"
if [ "$serial_cut_status" -eq 0 ] && [ "$serial_cut_cover" = "500000.00" ]; then r=yes; else r=no; fi
check "$r" "P3R7-RACE-S1e: the lone cut of the cover of the truck succeeds and leaves 500000.00" \
  "the session exited with $serial_cut_status and the cover is ${serial_cut_cover:-none}: $(tr '\n' ' ' <"$work/serial-cut.err" 2>/dev/null | cut -c1-160)"

# S1f - the lone SWAP of the truck of a closed leg
app_session "serial-swap" "$MGMT_UID" "update public.legs
                set vehicle_id = '${VEH_SSD}',
                    edit_reason = 'serial: the swap of the truck of a closed leg'
              where id = '${LEG_SS}';"
serial_swap_status=$?
print_session "serial-swap" "$serial_swap_status"

serial_swap_truck="$(query "select vehicle_id from public.legs where id = '${LEG_SS}';")"
if [ "$serial_swap_status" -eq 0 ] && [ "$serial_swap_truck" = "$VEH_SSD" ]; then r=yes; else r=no; fi
check "$r" "P3R7-RACE-S1f: the lone swap of the truck of a closed leg succeeds and leaves the leg on the destination truck" \
  "the session exited with $serial_swap_status and the leg stands on ${serial_swap_truck:-none}: $(tr '\n' ' ' <"$work/serial-swap.err" 2>/dev/null | cut -c1-160)"

# ---------------------------------------------------------------------------
# THE CLEANUP (as postgres, in ONE transaction): the rows of the run are
# removed - only the triggers that BLOCK the delete are switched off, and
# they are switched on again in the same transaction:
#   * the legs: the lock of a closed leg refuses the delete of a delivered leg;
#   * the loads: a load is cancelled, never deleted.
# The customer of the seed is NOT removed: it is the row of the seed and not a
# row of this run.
# ---------------------------------------------------------------------------
"${PSQL[@]}" -c "
  begin;
  alter table public.legs disable trigger user;
  alter table public.loads disable trigger loads_trg_no_delete;
  delete from public.legs
   where id in ('${LEG_1A}', '${LEG_1B}', '${LEG_2A}', '${LEG_2B}',
                '${LEG_SA}', '${LEG_SB}', '${LEG_SC}', '${LEG_SS}');
  alter table public.legs enable trigger user;
  delete from public.loads
   where id in ('${LOAD_1A}', '${LOAD_1B}', '${LOAD_2A}', '${LOAD_2B}',
                '${LOAD_SA}', '${LOAD_SB}', '${LOAD_SC}', '${LOAD_SS}');
  alter table public.loads enable trigger loads_trg_no_delete;
  delete from public.transporter_vehicles
   where id in ('${VEH_1}', '${VEH_1B}', '${VEH_2}', '${VEH_2D}', '${VEH_2B}',
                '${VEH_2BD}', '${VEH_SA}', '${VEH_SB}', '${VEH_SC}', '${VEH_SS}',
                '${VEH_SSD}');
  delete from public.transporters where id = '${TRANSPORTER}';
  alter table public.audit_log disable trigger audit_log_trg_append_only;
  delete from public.audit_log where record_id in
    ('${LEG_1A}', '${LEG_1B}', '${LEG_2A}', '${LEG_2B}',
     '${LEG_SA}', '${LEG_SB}', '${LEG_SC}', '${LEG_SS}',
     '${LOAD_1A}', '${LOAD_1B}', '${LOAD_2A}', '${LOAD_2B}',
     '${LOAD_SA}', '${LOAD_SB}', '${LOAD_SC}', '${LOAD_SS}',
     '${VEH_1}', '${VEH_1B}', '${VEH_2}', '${VEH_2D}', '${VEH_2B}',
     '${VEH_2BD}', '${VEH_SA}', '${VEH_SB}', '${VEH_SC}', '${VEH_SS}',
     '${VEH_SSD}', '${TRANSPORTER}');
  alter table public.audit_log enable trigger audit_log_trg_append_only;
  commit;" >"$work/cleanup.out" 2>&1
cleanup_status=$?

leftovers="$("${PSQL[@]}" -c "
  select coalesce(string_agg(t, ', '), '') from (
      select 'leg ' || id::text as t from public.legs where id in
        ('${LEG_1A}', '${LEG_1B}', '${LEG_2A}', '${LEG_2B}',
         '${LEG_SA}', '${LEG_SB}', '${LEG_SC}', '${LEG_SS}')
      union all
      select 'load ' || id::text from public.loads where id in
        ('${LOAD_1A}', '${LOAD_1B}', '${LOAD_2A}', '${LOAD_2B}',
         '${LOAD_SA}', '${LOAD_SB}', '${LOAD_SC}', '${LOAD_SS}')
      union all
      select 'truck ' || id::text from public.transporter_vehicles where id in
        ('${VEH_1}', '${VEH_1B}', '${VEH_2}', '${VEH_2D}', '${VEH_2B}',
         '${VEH_2BD}', '${VEH_SA}', '${VEH_SB}', '${VEH_SC}', '${VEH_SS}',
         '${VEH_SSD}')
      union all
      select 'transporter ' || id::text from public.transporters where id = '${TRANSPORTER}'
  ) s;" 2>/dev/null | head -n 1)"

if [ "$cleanup_status" -eq 0 ] && [ -z "$leftovers" ]; then
  result_ok "the cleanup removed every row of the run"
else
  result_not_ok "the cleanup removed every row of the run" \
    "the cleanup exited with $cleanup_status and these rows are left: ${leftovers:-none}; the server said: $(tr '\n' ' ' <"$work/cleanup.out" 2>/dev/null | cut -c1-300)"
fi

audit_rows="$(query "
  select count(*) from public.audit_log where record_id in
    ('${LEG_1A}', '${LEG_1B}', '${LEG_2A}', '${LEG_2B}',
     '${LEG_SA}', '${LEG_SB}', '${LEG_SC}', '${LEG_SS}',
     '${LOAD_1A}', '${LOAD_1B}', '${LOAD_2A}', '${LOAD_2B}',
     '${LOAD_SA}', '${LOAD_SB}', '${LOAD_SC}', '${LOAD_SS}',
     '${VEH_1}', '${VEH_1B}', '${VEH_2}', '${VEH_2D}', '${VEH_2B}',
     '${VEH_2BD}', '${VEH_SA}', '${VEH_SB}', '${VEH_SC}', '${VEH_SS}',
     '${VEH_SSD}', '${TRANSPORTER}');")"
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
