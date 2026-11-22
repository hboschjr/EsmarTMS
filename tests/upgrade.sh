# plan: 11
# ---------------------------------------------------------------------------
# tests/upgrade.sh - the UPGRADE path of PR3 (Dennis, review round 1)
#
# The test builds a database that already carries PR1 and PR2 (the nine
# migrations, the seed and REAL delivered rows), upgrades it with the
# migrations of PR3 and proves that the upgrade is safe:
#
#   * the migrations of PR3 apply to a database that carries PR1 and PR2;
#   * the backfill delivers the legs of a load that was delivered BEFORE PR3
#     and takes the snapshot of the vehicle of every backfilled leg;
#   * a backfilled leg is locked for operations;
#   * the load that was delivered before PR3 is still delivered;
#   * the backfill of the cancelled lock closes the OPEN legs of a load that
#     was CANCELLED before PR3 (they become `cancelled`, the leg without a
#     vehicle keeps an empty snapshot) and those legs are locked as well;
#   * a bucket that was public before the migration is private after it
#     (the should-fix S4 of the review round 1).
#
# The script touches ONE database of its own (tms_upgrade_r1), drops it at the
# end (also when the test fails) and never touches any other database - not
# tms_test and not the database of the runner.
#
# Usage:  bash tests/upgrade.sh
# ---------------------------------------------------------------------------
set -u

# --- 1. the repo root -------------------------------------------------------
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT" || exit 1

PGHOST="${PGHOST:-/tmp}"
PGPORT="${PGPORT:-54329}"
PGUSER="${PGUSER:-postgres}"

# the runner exports PGDATABASE (tms_test) - this script never uses it and
# never connects to it: every statement below names its own database.
unset PGDATABASE

# the ONLY database this script creates and drops
SCRATCH_DB='tms_upgrade_r1'

MIGRATIONS_DIR='supabase/migrations'

# the fixed ids of the fixture
TRANSPORTER_ID='b0000000-0000-4000-8000-0000000000e1'
VEHICLE_ID='f0000000-0000-4000-8000-0000000000e1'
LOAD_ID='10000000-0000-4000-8000-0000000000e1'
LEG_WITH_VEHICLE='20000000-0000-4000-8000-0000000000e1'
LEG_WITHOUT_VEHICLE='20000000-0000-4000-8000-0000000000e2'
CUSTOMER_ID='c0000000-0000-4000-8000-000000000001'
OPERATIONS_ID='a0000000-0000-4000-8000-000000000003'

# the fixture of the CANCELLED lock (Herman, 22 Nov 12:56 SAST): a load that
# was cancelled BEFORE PR3 with an open leg that has no vehicle
CANCELLED_VEHICLE_ID='f0000000-0000-4000-8000-0000000000e2'
CANCELLED_LOAD_ID='10000000-0000-4000-8000-0000000000e3'
CANCELLED_LEG_WITH_VEHICLE='20000000-0000-4000-8000-0000000000e3'
CANCELLED_LEG_WITHOUT_VEHICLE='20000000-0000-4000-8000-0000000000e4'

# the migration of the review round 1
REVIEW_MIGRATION='20261122100400_pr3_review_r1.sql'

# the migration of the cancelled lock (Herman, 22 Nov 12:56 SAST)
CANCELLED_LOCK_MIGRATION='20261122100500_cancelled_lock.sql'

# the nine migrations of PR1 and PR2, in filename order
PR12_MIGRATIONS=(
  '20261121090000_private_schema_roles.sql'
  '20261121090100_tables.sql'
  '20261121090200_triggers.sql'
  '20261121090300_rls.sql'
  '20261121090400_grants.sql'
  '20261122090000_workflow_guards.sql'
  '20261122090100_constraints_and_audit.sql'
  '20261122090200_security_hardening.sql'
  '20261122090300_review_r1.sql'
)

# the migrations of PR3 that exist today
PR3_MIGRATIONS=(
  '20261122100000_onboarding_records.sql'
  '20261122100100_onboarding_rules.sql'
  '20261122100200_onboarding_storage.sql'
  '20261122100300_delivered_lock.sql'
)

# the eight assertions, in the order they are printed
NAMES=(
  'the PR3 migrations apply to the upgraded database'
  'the backfill delivers the legs of the load that was delivered before PR3'
  'the backfill takes the snapshot of the vehicle of the leg'
  'the leg without a vehicle keeps an empty snapshot'
  'the backfilled leg is locked for operations'
  'the load that was delivered before PR3 is still delivered'
  'a pre-existing public bucket is private after the migration'
  'the upgrade leaves the delivered load and its legs consistent'
  'the backfill closes the open legs of the load that was cancelled before PR3'
  'the leg without a vehicle of the cancelled load keeps an empty snapshot'
  'the backfilled leg of the cancelled load is locked for operations'
)

PSQL=(psql -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -X -q -v ON_ERROR_STOP=1)

ok_count=0
LAST_ERROR=''

# ---------------------------------------------------------------------------
# the results
# ---------------------------------------------------------------------------
result_ok() {
  ok_count=$((ok_count + 1))
  printf 'ok - %s\n' "${NAMES[$(( $1 - 1 ))]}"
}

result_not_ok() {
  printf 'not ok - %s (%s)\n' "${NAMES[$(( $1 - 1 ))]}" "$2"
}

# every assertion is red: the upgrade could not be built at all
fail_all() {
  local i
  for i in 1 2 3 4 5 6 7 8 9 10 11; do
    result_not_ok "$i" "$1"
  done
  exit 1
}

# ---------------------------------------------------------------------------
# the helpers
# ---------------------------------------------------------------------------

# apply_file <file> - 0 when the file is applied without an error,
# 1 otherwise (the first line of the error is in LAST_ERROR)
apply_file() {
  local out=''
  if out="$("${PSQL[@]}" -d "$SCRATCH_DB" -f "$1" 2>&1)"; then
    return 0
  fi
  LAST_ERROR="$(printf '%s\n' "$out" | grep -m1 -i 'error' | tr -d '\r\n' | cut -c1-160)"
  [ -n "$LAST_ERROR" ] || LAST_ERROR="the file $1 failed"
  return 1
}

# query <sql> - the single value of the query (empty when the query fails)
query() {
  "${PSQL[@]}" -d "$SCRATCH_DB" -At -c "$1" 2>/dev/null | head -n 1
}

# update_as_operations <leg_id> - an UPDATE of the leg as the OPERATIONS user;
# the exit status of psql is the exit status of the statement (0 = accepted)
update_as_operations() {
  "${PSQL[@]}" -d "$SCRATCH_DB" -c "
select set_config('request.jwt.claims',
                   json_build_object('sub','${OPERATIONS_ID}','role','authenticated')::text, true);
select set_config('role','authenticated', true);
update public.legs set delivery_date = delivery_date + 7 where id = '$1';
" >/dev/null 2>&1
}

# ---------------------------------------------------------------------------
# 2. the scratch database - and ONLY this one
# ---------------------------------------------------------------------------
cleanup() {
  dropdb --if-exists --force --maintenance-db postgres \
         -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" "$SCRATCH_DB" >/dev/null 2>&1
}
trap cleanup EXIT

dropdb --if-exists --force --maintenance-db postgres \
       -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" "$SCRATCH_DB" >/dev/null 2>&1

if ! createdb --maintenance-db postgres \
              -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" "$SCRATCH_DB" >/dev/null 2>&1; then
  fail_all "the scratch database $SCRATCH_DB could not be created"
fi

# ---------------------------------------------------------------------------
# 3. the LOCAL ONLY stubs
# ---------------------------------------------------------------------------
for stub in 'supabase/local/00_supabase_stub.sql' 'supabase/local/01_storage_stub.sql'; do
  if ! apply_file "$stub"; then
    fail_all "the local stub $stub failed: $LAST_ERROR"
  fi
done

# ---------------------------------------------------------------------------
# 4. the nine migrations of PR1 and PR2, in filename order
# ---------------------------------------------------------------------------
for m in "${PR12_MIGRATIONS[@]}"; do
  if [ ! -f "$MIGRATIONS_DIR/$m" ]; then
    fail_all "the migration $MIGRATIONS_DIR/$m is missing"
  fi
  if ! apply_file "$MIGRATIONS_DIR/$m"; then
    fail_all "the migration $m failed: $LAST_ERROR"
  fi
done

# ---------------------------------------------------------------------------
# 5. the seed of the suite
# ---------------------------------------------------------------------------
if ! apply_file 'tests/seed.sql'; then
  fail_all "the seed tests/seed.sql failed: $LAST_ERROR"
fi

# ---------------------------------------------------------------------------
# 6. the state of the world BEFORE PR3
#
#   * a PUBLIC bucket 'onboarding-documents' (the should-fix S4: a bucket that
#     already exists and is public must be private after the migration);
#   * a transporter, a vehicle with a valid GIT policy, a load with two legs
#     (the second one WITHOUT a vehicle) and the load DELIVERED - in PR1 and
#     PR2 the close of a load does NOT deliver its legs.
# ---------------------------------------------------------------------------
fixture_sql="-- the fixture of the upgrade path
insert into storage.buckets (id, name, public)
values ('onboarding-documents', 'onboarding-documents', true)
on conflict (id) do update set public = true;

insert into public.transporters (id, name, sage_code, sage_name, status)
values ('${TRANSPORTER_ID}', 'Test Upgrade Transporter', 'TR-UPG',
        'Test Upgrade Transporter', 'draft')
on conflict (id) do nothing;

insert into public.transporter_vehicles
  (id, transporter_id, registration, git_policy_number, git_insurer,
   git_cover_limit_zar, git_expiry, driver_licence_expiry)
values ('${VEHICLE_ID}', '${TRANSPORTER_ID}', 'TEST-UPG-01', 'GIT-UPG-001',
        'Test Insurer', 500000.00, current_date + 3650, current_date + 900)
on conflict (id) do nothing;

insert into public.loads (id, kind, status, customer_id, load_value_zar, notes)
values ('${LOAD_ID}', 'ML', 'draft', '${CUSTOMER_ID}', 100000.00,
        'upgrade path fixture')
on conflict (id) do nothing;

insert into public.legs (id, load_id, seq, transporter_id, vehicle_id,
                         delivery_date, status)
values ('${LEG_WITH_VEHICLE}',    '${LOAD_ID}', 1, '${TRANSPORTER_ID}',
        '${VEHICLE_ID}', current_date + 30, 'planned'),
       ('${LEG_WITHOUT_VEHICLE}', '${LOAD_ID}', 2, '${TRANSPORTER_ID}',
        null, current_date + 31, 'planned')
on conflict (id) do nothing;

-- the load is delivered BEFORE PR3 - the legs stay 'planned' (in PR1 and PR2
-- the close of a load does not deliver its legs)
update public.loads set status = 'delivered' where id = '${LOAD_ID}';

-- the second vehicle of the fixture - the vehicle of the cancelled load
insert into public.transporter_vehicles
  (id, transporter_id, registration, git_policy_number, git_insurer,
   git_cover_limit_zar, git_expiry, driver_licence_expiry)
values ('${CANCELLED_VEHICLE_ID}', '${TRANSPORTER_ID}', 'TEST-UPG-02', 'GIT-UPG-002',
        'Test Insurer', 500000.00, current_date + 3650, current_date + 900)
on conflict (id) do nothing;

-- the load that was CANCELLED before PR3 - its legs stay 'planned' (in PR1 and
-- PR2 the cancel of a load does not close its legs)
insert into public.loads (id, kind, status, customer_id, load_value_zar, notes)
values ('${CANCELLED_LOAD_ID}', 'LC', 'draft', '${CUSTOMER_ID}', 100000.00,
        'upgrade path fixture cancelled')
on conflict (id) do nothing;

insert into public.legs (id, load_id, seq, transporter_id, vehicle_id,
                         delivery_date, status)
values ('${CANCELLED_LEG_WITH_VEHICLE}',    '${CANCELLED_LOAD_ID}', 1, '${TRANSPORTER_ID}',
        '${CANCELLED_VEHICLE_ID}', current_date + 40, 'planned'),
       ('${CANCELLED_LEG_WITHOUT_VEHICLE}', '${CANCELLED_LOAD_ID}', 2, '${TRANSPORTER_ID}',
        null, current_date + 41, 'planned')
on conflict (id) do nothing;

update public.loads set status = 'cancelled' where id = '${CANCELLED_LOAD_ID}';
"

if ! "${PSQL[@]}" -d "$SCRATCH_DB" -c "$fixture_sql" >/dev/null 2>&1; then
  fail_all "the fixture of the upgrade path could not be written"
fi

# the fixture really exists - the load and BOTH of its legs
load_rows="$(query "select count(*) from public.loads where id = '${LOAD_ID}';")"
leg_rows="$(query "select count(*) from public.legs where load_id = '${LOAD_ID}';")"
load_status="$(query "select status from public.loads where id = '${LOAD_ID}';")"
bucket_public="$(query "select storage.buckets.public from storage.buckets where id = 'onboarding-documents';")"
cancelled_rows="$(query "select count(*) from public.loads where id = '${CANCELLED_LOAD_ID}';")"
cancelled_leg_rows="$(query "select count(*) from public.legs where load_id = '${CANCELLED_LOAD_ID}';")"
cancelled_status="$(query "select status from public.loads where id = '${CANCELLED_LOAD_ID}';")"

if [ "$load_rows" != "1" ] || [ "$leg_rows" != "2" ] || [ "$load_status" != "delivered" ] \
   || [ "$bucket_public" != "t" ] \
   || [ "$cancelled_rows" != "1" ] || [ "$cancelled_leg_rows" != "2" ] \
   || [ "$cancelled_status" != "cancelled" ]; then
  fail_all "the fixture of the upgrade path is not in place (load=${load_rows:-0} legs=${leg_rows:-0} status=${load_status:-none} bucket_public=${bucket_public:-none} cancelled_load=${cancelled_rows:-0} cancelled_legs=${cancelled_leg_rows:-0} cancelled_status=${cancelled_status:-none})"
fi

# ---------------------------------------------------------------------------
# 7. the migrations of PR3
# ---------------------------------------------------------------------------
for m in "${PR3_MIGRATIONS[@]}"; do
  if [ ! -f "$MIGRATIONS_DIR/$m" ]; then
    fail_all "the PR3 migration $m is missing"
  fi
  if ! apply_file "$MIGRATIONS_DIR/$m"; then
    fail_all "the PR3 migration $m failed: $LAST_ERROR"
  fi
done

# the migration of the review round 1 - while it is missing the upgrade is
# INCOMPLETE, so every assertion of this file is red (never a silent pass)
if [ ! -f "$MIGRATIONS_DIR/$REVIEW_MIGRATION" ]; then
  result_not_ok 1 "the PR3 review round 1 migration $REVIEW_MIGRATION is missing"
  local_i=2
  while [ "$local_i" -le 11 ]; do
    result_not_ok "$local_i" "not evaluated: the PR3 review round 1 migration $REVIEW_MIGRATION is missing"
    local_i=$((local_i + 1))
  done
  exit 1
fi

if ! apply_file "$MIGRATIONS_DIR/$REVIEW_MIGRATION"; then
  result_not_ok 1 "the PR3 review round 1 migration $REVIEW_MIGRATION failed: $LAST_ERROR"
  local_i=2
  while [ "$local_i" -le 11 ]; do
    result_not_ok "$local_i" "not evaluated: the PR3 review round 1 migration $REVIEW_MIGRATION failed to apply"
    local_i=$((local_i + 1))
  done
  exit 1
fi

# the migration of the CANCELLED lock (Herman, 22 Nov 12:56 SAST) - while it is
# missing the upgrade is INCOMPLETE, so every assertion of this file is red
if [ ! -f "$MIGRATIONS_DIR/$CANCELLED_LOCK_MIGRATION" ]; then
  result_not_ok 1 "the cancelled lock migration $CANCELLED_LOCK_MIGRATION is missing"
  local_i=2
  while [ "$local_i" -le 11 ]; do
    result_not_ok "$local_i" "not evaluated: the cancelled lock migration $CANCELLED_LOCK_MIGRATION is missing"
    local_i=$((local_i + 1))
  done
  exit 1
fi

# the migration of the CANCELLED lock comes AFTER the migration of the review
# round 1 (that is the filename order: 20261122100400 before 20261122100500)
if ! apply_file "$MIGRATIONS_DIR/$CANCELLED_LOCK_MIGRATION"; then
  result_not_ok 1 "the cancelled lock migration $CANCELLED_LOCK_MIGRATION failed: $LAST_ERROR"
  local_i=2
  while [ "$local_i" -le 11 ]; do
    result_not_ok "$local_i" "not evaluated: the cancelled lock migration $CANCELLED_LOCK_MIGRATION failed to apply"
    local_i=$((local_i + 1))
  done
  exit 1
fi

# assertion 1 - every migration of PR3 applied without an error
result_ok 1

# ---------------------------------------------------------------------------
# 8. the assertions
# ---------------------------------------------------------------------------

# assertion 2 - the backfill delivers BOTH legs of the load that was delivered
# before PR3
delivered_legs="$(query "select count(*) from public.legs
                            where load_id = '${LOAD_ID}'
                              and status = 'delivered';")"
if [ "$delivered_legs" = "2" ]; then
  result_ok 2
else
  result_not_ok 2 "expected 2 delivered legs, got ${delivered_legs:-0}"
fi

# assertion 3 - the backfill takes the snapshot of the vehicle of the leg
snapshot_rows="$(query "select count(*)
                         from public.legs l
                         join public.transporter_vehicles v on v.id = l.vehicle_id
                        where l.id = '${LEG_WITH_VEHICLE}'
                          and l.git_snapshot_policy_number = 'GIT-UPG-001'
                          and l.git_snapshot_cover_limit_zar = 500000.00
                          and l.git_snapshot_expiry = v.git_expiry;")"
if [ "$snapshot_rows" = "1" ]; then
  result_ok 3
else
  result_not_ok 3 "the snapshot of the vehicle of the leg is missing or wrong (${snapshot_rows:-0} matching legs)"
fi

# assertion 4 - the leg WITHOUT a vehicle keeps an empty snapshot
empty_snapshot="$(query "select count(*) from public.legs
                           where id = '${LEG_WITHOUT_VEHICLE}'
                             and git_snapshot_policy_number is null
                             and git_snapshot_cover_limit_zar is null
                             and git_snapshot_expiry is null;")"
if [ "$empty_snapshot" = "1" ]; then
  result_ok 4
else
  result_not_ok 4 "the leg without a vehicle carries a snapshot or is gone (${empty_snapshot:-0} matching legs)"
fi

# assertion 5 - the backfilled leg is LOCKED for operations: an UPDATE of the
# delivery date as operations is REFUSED and the stored date stays as it was
date_before="$(query "select delivery_date from public.legs where id = '${LEG_WITH_VEHICLE}';")"
update_as_operations "$LEG_WITH_VEHICLE"
update_status=$?
date_after="$(query "select delivery_date from public.legs where id = '${LEG_WITH_VEHICLE}';")"

if [ "$update_status" -ne 0 ] && [ -n "$date_before" ] && [ "$date_before" = "$date_after" ]; then
  result_ok 5
else
  if [ "$update_status" -eq 0 ]; then
    reason="the update of the leg as operations was NOT refused"
  else
    reason="the update of the leg as operations was refused"
  fi
  if [ "$date_before" != "$date_after" ]; then
    reason="$reason and the delivery date changed (${date_before:-none} -> ${date_after:-none})"
  fi
  result_not_ok 5 "$reason"
fi

# assertion 6 - the load that was delivered before PR3 is still delivered
load_now="$(query "select status from public.loads where id = '${LOAD_ID}';")"
if [ "$load_now" = "delivered" ]; then
  result_ok 6
else
  result_not_ok 6 "the load is '${load_now:-gone}' and not delivered"
fi

# assertion 7 - a bucket that was PUBLIC before the migration is private after
# it (the should-fix S4 of the review round 1)
private_bucket="$(query "select count(*) from storage.buckets
                          where id = 'onboarding-documents'
                            and storage.buckets.public = false;")"
if [ "$private_bucket" = "1" ]; then
  result_ok 7
else
  result_not_ok 7 "the bucket 'onboarding-documents' is still public"
fi

# assertion 8 - the upgrade leaves the delivered load and its legs consistent:
# the load is delivered, BOTH legs are delivered and BOTH legs are locked for
# operations (the leg without a vehicle is refused as well)
consistent_load="$(query "select count(*) from public.loads
                            where id = '${LOAD_ID}' and status = 'delivered';")"
consistent_legs="$(query "select count(*) from public.legs
                            where load_id = '${LOAD_ID}' and status = 'delivered';")"
update_as_operations "$LEG_WITH_VEHICLE"
lock_with_vehicle=$?
update_as_operations "$LEG_WITHOUT_VEHICLE"
lock_without_vehicle=$?

if [ "$consistent_load" = "1" ] && [ "$consistent_legs" = "2" ] \
   && [ "$lock_with_vehicle" -ne 0 ] && [ "$lock_without_vehicle" -ne 0 ]; then
  result_ok 8
else
  reason="load delivered=${consistent_load:-0}/1 legs delivered=${consistent_legs:-0}/2"
  if [ "$lock_with_vehicle" -eq 0 ]; then
    reason="$reason the leg with the vehicle is not locked"
  fi
  if [ "$lock_without_vehicle" -eq 0 ]; then
    reason="$reason the leg without the vehicle is not locked"
  fi
  result_not_ok 8 "$reason"
fi

# ---------------------------------------------------------------------------
# 9 - 11 - the BACKFILL of the cancelled lock (Herman, 22 Nov 12:56 SAST)
#
# The legs of a load that was CANCELLED before PR3 were 'planned' - the
# migration of the cancelled lock closes them: they become `cancelled` and
# they carry the snapshot of their vehicle (an EMPTY snapshot when the leg has
# no vehicle).  They are locked as well.
# ---------------------------------------------------------------------------

# assertion 9 - the backfill closes BOTH legs of the load that was cancelled
# before PR3
cancelled_legs="$(query "select count(*) from public.legs
                            where load_id = '${CANCELLED_LOAD_ID}'
                              and status = 'cancelled';")"
if [ "$cancelled_legs" = "2" ]; then
  result_ok 9
else
  result_not_ok 9 "expected 2 cancelled legs, got ${cancelled_legs:-0}"
fi

# assertion 10 - the leg WITHOUT a vehicle of the cancelled load keeps an empty
# snapshot
cancelled_empty_snapshot="$(query "select count(*) from public.legs
                                    where id = '${CANCELLED_LEG_WITHOUT_VEHICLE}'
                                      and status = 'cancelled'
                                      and git_snapshot_policy_number is null
                                      and git_snapshot_cover_limit_zar is null
                                      and git_snapshot_expiry is null;")"
if [ "$cancelled_empty_snapshot" = "1" ]; then
  result_ok 10
else
  result_not_ok 10 "the leg without a vehicle of the cancelled load carries a snapshot or is not closed (${cancelled_empty_snapshot:-0} matching legs)"
fi

# assertion 11 - the backfilled leg of the cancelled load is LOCKED for
# operations: an UPDATE of the delivery date as operations is REFUSED and the
# stored date stays as it was
cancelled_date_before="$(query "select delivery_date from public.legs where id = '${CANCELLED_LEG_WITH_VEHICLE}';")"
update_as_operations "$CANCELLED_LEG_WITH_VEHICLE"
cancelled_update_status=$?
cancelled_date_after="$(query "select delivery_date from public.legs where id = '${CANCELLED_LEG_WITH_VEHICLE}';")"

if [ "$cancelled_update_status" -ne 0 ] && [ -n "$cancelled_date_before" ] \
   && [ "$cancelled_date_before" = "$cancelled_date_after" ]; then
  result_ok 11
else
  if [ "$cancelled_update_status" -eq 0 ]; then
    reason="the update of the leg of the cancelled load as operations was NOT refused"
  else
    reason="the update of the leg of the cancelled load as operations was refused"
  fi
  if [ "$cancelled_date_before" != "$cancelled_date_after" ]; then
    reason="$reason and the delivery date changed (${cancelled_date_before:-none} -> ${cancelled_date_after:-none})"
  fi
  result_not_ok 11 "$reason"
fi

# ---------------------------------------------------------------------------
# the exit status: 0 only when all the eleven assertions are ok
# ---------------------------------------------------------------------------
if [ "$ok_count" -eq 11 ]; then
  exit 0
fi
exit 1
