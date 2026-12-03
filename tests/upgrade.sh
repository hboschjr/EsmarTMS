# plan: 62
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
#     (the should-fix S4 of the review round 1);
#   * a LEGACY blank payment schedule (a row that was written BEFORE PR3
#     stored the blank as it was - the migration of the blank schedule
#     normalises the NEW writes only) is stored as MISSING after the upgrade
#     and it confirms like any other schedule: the confirmation of FINANCE and
#     the confirmation of MANAGEMENT both succeed and both consume their own
#     request (the must-fix N6);
#   * the value edit of a delivered load whose policy lapsed BEFORE the
#     delivery date is REFUSED (the must-fix N3);
#   * the NO-NEGATIVES of the two COPIED columns (the snapshot of a leg and
#     the granted cover of an override): the migration APPLIES even though the
#     forced legacy snapshot carries a negative cover, the check of that row
#     stays NOT VALID (and the NOTICE names it), the check of the granted
#     cover is VALIDATED and a CLEAN upgrade ends with BOTH checks VALIDATED.
#   * the UPGRADE OF BE-1 (the operational load fields, the leg addresses, the
#     drivers and the milestones): the legacy upgrade and the clean upgrade
#     have the same names and types of the columns of BE-1 (BE1-U1), the legs
#     that were delivered and
#     cancelled before BE-1 refuse a milestone (BE1-U2) and an open draft of
#     the upgrade uses the new columns and the timeline of the milestones like
#     a fresh database (BE1-U3).
#   * the ATOMIC ABORT of the clean-up on an out-of-range legacy override
#     (M-U3 to M-U8): a legacy override whose granted value or whose granted
#     cover carries 1e12 or an Infinity makes the migration of the clean-up
#     ABORT - it exits nonzero, the error names the check of the two decimals
#     of the column and the database is left exactly as it was;
#   * the FRESH INSTALL and the CLEAN UPGRADE end with the SAME SCHEMA
#     (BE1-U4): the two dumps of the two databases (pg_dump -s -N tap) have
#     to be the same - the diff has to be empty.
#
# The migrations of PR3 are NOT a list in this file: the script globs
# supabase/migrations/*.sql in filename order and applies every migration
# that is not one of the nine of PR1 and PR2 - the migration of the next
# round is therefore applied without a change of this file.  While the glob
# finds NO migration at all the upgrade is INCOMPLETE and every assertion of
# this file is red (never a silent pass).
#
# The script touches FIVE databases of its own and NOTHING else - never
# tms_test and never the database of the runner:
#
#   * tms_upgrade_r1     - the LEGACY upgrade: the nine migrations of PR1 and
#                          PR2, the seed and the migrations of PR3;
#   * tms_upgrade_r5     - the staged upgrade from the state of the review
#                          round 3 (the round 5, the checks P3R5-U*);
#   * tms_upgrade_c1     - the CLEAN upgrade: no legacy row that breaks the
#                          new rule of the no-negatives;
#   * tms_upgrade_abort  - the EXPECTED ABORT (M-U3 to M-U8): the state of the
#                          world BEFORE the clean-up, with the legacy override
#                          of the case; EVERY case builds it AGAIN - the case
#                          runs in a subshell and the flag of the database that
#                          was built does not leave it - so every case starts
#                          from the same state of the world;
#   * tms_upgrade_fresh  - the FRESH INSTALL (BE1-U4): the same stubs and the
#                          same migrations as the clean upgrade and no legacy
#                          row at all.
#
# The name of the first one is overridden with SCRATCH_DB, the others with
# SCRATCH_DB_R5, SCRATCH_DB_CLEAN, SCRATCH_DB_ABORT and SCRATCH_DB_FRESH.
# Every one of them is dropped at the end (also when the test fails).
#
# Usage:  bash tests/upgrade.sh
#         SCRATCH_DB=tms_upgrade_r2_work bash tests/upgrade.sh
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

# the ONLY database this script creates and drops - the name may be
# overridden, the default stays the same
SCRATCH_DB="${SCRATCH_DB:-tms_upgrade_r1}"

# the SECOND database of this script - the staged upgrade from the state of
# the review round 3 (the review round 5, the checks P3R5-U*)
SCRATCH_DB_R5="${SCRATCH_DB_R5:-tms_upgrade_r5}"

# the THIRD database of this script - the CLEAN upgrade: the nine migrations
# of PR1 and PR2, the seed, the migrations of main and then the migrations
# that come AFTER the last migration of main (the clean-up PR 1) - and NO
# legacy row that breaks the new rule of the no-negatives.  It is the proof
# that an upgrade of clean data ends with the two new checks VALIDATED - the
# same state as a fresh install.
SCRATCH_DB_CLEAN="${SCRATCH_DB_CLEAN:-tms_upgrade_c1}"

# the FOURTH database of this script - the EXPECTED ABORT (M-U3 to M-U8): the
# state of the world BEFORE the migration of the clean-up, with a legacy
# override that carries the amount of the case.  The database is built SIX
# times - once by every one of the six cases - and it is NEVER reused: every
# case runs in a subshell (the output of the case is captured), so the flag
# that says that the database is there does not survive the case, and the next
# case builds the database again from the beginning.
SCRATCH_DB_ABORT="${SCRATCH_DB_ABORT:-tms_upgrade_abort}"

# the FIFTH database of this script - the FRESH INSTALL (BE1-U4): the same
# stubs and the same migrations as the clean upgrade, and no legacy row at
# all.  Its schema is compared with the schema of the clean upgrade.
SCRATCH_DB_FRESH="${SCRATCH_DB_FRESH:-tms_upgrade_fresh}"

MIGRATIONS_DIR='supabase/migrations'

# the ELEVEN migrations of PR3 that were there at the review round 3 - the
# state that the second database of this script is upgraded FROM
R3_MIGRATIONS=(
  '20261122100000_onboarding_records.sql'
  '20261122100100_onboarding_rules.sql'
  '20261122100200_onboarding_storage.sql'
  '20261122100300_delivered_lock.sql'
  '20261122100400_pr3_review_r1.sql'
  '20261122100500_cancelled_lock.sql'
  '20261122100600_blank_schedule_null.sql'
  '20261122100700_pr3_review_r2.sql'
  '20261122100800_pr3_r2_override_binding.sql'
  '20261122100900_pr3_r2_override_named_grant.sql'
  '20261122101000_pr3_review_r3.sql'
)

# the TWO migrations that the second database of this script is upgraded WITH:
# the round 4 (the voiding of the overrides) and the round 5 (the delivery of a
# leg runs the GIT check)
R4_R5_MIGRATIONS=(
  '20261122101100_pr3_review_r4.sql'
  '20261122101200_pr3_review_r5.sql'
)

# the fixture of the STAGED upgrade (the review round 5): a transporter, a
# truck with a valid policy (cover 500 000) and TWO ACTIVE loads over the
# cover (9 000 000) that were activated under a round-3 NAMED grant - the
# grant is voided by the migration 101100, so the delivery of the first load
# has to be refused and the plain cancel of the second load has to work
R5_TRANSPORTER_ID='b0000000-0000-4000-8000-0000000000fc'
R5_VEHICLE_ID='f0000000-0000-4000-8000-0000000000fc'
R5_LOAD_ID='10000000-0000-4000-8000-0000000000fc'
R5_LEG_ID='20000000-0000-4000-8000-0000000000fc'
R5_CANCEL_LOAD_ID='10000000-0000-4000-8000-0000000000fd'
R5_CANCEL_LEG_ID='20000000-0000-4000-8000-0000000000fd'
R5_DELIVERY_DATE_SQL='current_date + 21'

# the fixed ids of the fixture
TRANSPORTER_ID='b0000000-0000-4000-8000-0000000000e1'
VEHICLE_ID='f0000000-0000-4000-8000-0000000000e1'
LOAD_ID='10000000-0000-4000-8000-0000000000e1'
LEG_WITH_VEHICLE='20000000-0000-4000-8000-0000000000e1'
LEG_WITHOUT_VEHICLE='20000000-0000-4000-8000-0000000000e2'
CUSTOMER_ID='c0000000-0000-4000-8000-000000000001'
OPERATIONS_ID='a0000000-0000-4000-8000-000000000003'

# the fixture of the REVIEW ROUND 7 (P3R7-U*): a main-era load that holds a
# DELIVERED leg WITHOUT a truck (the rows that the round 6 refused to cancel
# and to note) and a main-era truck whose policy number is BLANK
R7_LEGACY_LOAD_ID='10000000-0000-4000-8000-0000000000f1'
R7_LEGACY_LEG_ID='20000000-0000-4000-8000-0000000000f1'
R7_LEGACY_LOAD2_ID='10000000-0000-4000-8000-0000000000f2'
R7_LEGACY_LEG2_ID='20000000-0000-4000-8000-0000000000f2'
R7_BLANK_VEHICLE_ID='f0000000-0000-4000-8000-0000000000f1'

# the fixture of the REVIEW ROUND 8 (P3R8-U*): a main-era truck whose policy
# number is a HANGUL FILLER (U+3164)
R8_FILLER_VEHICLE_ID='f0000000-0000-4000-8000-0000000000f2'

# the FORCED legacy snapshots of the CLEAN-UP PR 1 (CL6-U* and CL7-U*):
# the rows that the application may never write - a DELIVERED leg whose
# SNAPSHOT holds a policy number that is not real, a snapshot that expires
# before the delivery, a delivery without a day and a NaN, a negative or a
# missing cover.  They are written as postgres with the triggers of the legs
# switched off AFTER the last migration of main and BEFORE any later
# migration - so the audit of the migration has to find them.
C1_FILLER_LEG='20000000-0000-4000-8000-0000000000a1'
C1_FULLWIDTH_LEG='20000000-0000-4000-8000-0000000000a2'
C1_PUNCT_LEG='20000000-0000-4000-8000-0000000000a3'
C1_VALID_LEG='20000000-0000-4000-8000-0000000000a4'
C1_EXPIRED_LEG='20000000-0000-4000-8000-0000000000a5'
C1_NODATE_LEG='20000000-0000-4000-8000-0000000000a6'
C1_NAN_LEG='20000000-0000-4000-8000-0000000000a7'
C1_NEG_LEG='20000000-0000-4000-8000-0000000000a8'
C1_INF_LEG='20000000-0000-4000-8000-0000000000a9'
C1_CANCELLED_LEG='20000000-0000-4000-8000-0000000000aa'

# The LEGACY MONEY of the CLEAN-UP PR 1 (M-U*): an override that was written
# BEFORE the rule of the rounding existed - its granted value carries five
# decimals (1.00499) and its granted cover carries three (2.675).  The
# columns were plain numeric, so the database kept every decimal.  The
# migration of the clean-up has to round them - and only the THIRD decimal
# decides: 1.00499 is 1.00 and 2.675 is 2.68.
C1_MONEY_LEG='20000000-0000-4000-8000-0000000000ab'
C1_MONEY_OVERRIDE='20000000-0000-4000-8000-0000000000ac'

# the fixture of the ABORT CASES (M-U3 to M-U8): the legacy override that
# carries the amount of the case - a transporter, a truck, a load, a leg and
# the override itself.  The amounts are synthetic (1e12 and the infinities).
ABORT_TRANSPORTER_ID='b0000000-0000-4000-8000-0000000000d1'
ABORT_VEHICLE_ID='f0000000-0000-4000-8000-0000000000d1'
ABORT_LOAD_ID='10000000-0000-4000-8000-0000000000d1'
ABORT_LEG_ID='20000000-0000-4000-8000-0000000000d1'
ABORT_OVERRIDE_ID='30000000-0000-4000-8000-0000000000d1'

# the LAST migration of main (the state that the forced legacy snapshots are
# forced into) - every migration that comes after it is applied with its
# OUTPUT captured: the NOTICE of the audit has to name the forced fixtures
LAST_MAIN_MIGRATION='20261122101600_pr3_review_r8.sql'

# the fixture of the CANCELLED lock (Herman, 22 Nov 12:56 SAST): a load that
# was cancelled BEFORE PR3 with an open leg that has no vehicle
CANCELLED_VEHICLE_ID='f0000000-0000-4000-8000-0000000000e2'
CANCELLED_LOAD_ID='10000000-0000-4000-8000-0000000000e3'
CANCELLED_LEG_WITH_VEHICLE='20000000-0000-4000-8000-0000000000e3'
CANCELLED_LEG_WITHOUT_VEHICLE='20000000-0000-4000-8000-0000000000e4'

# the fixture of the LEGACY payment schedules (the must-fix N6): the rows that
# were written BEFORE PR3 - a blank schedule was stored as it was, there is no
# backfill for these rows
BLANK_EMPTY_ID='b0000000-0000-4000-8000-0000000000f1'
BLANK_SPACES_ID='b0000000-0000-4000-8000-0000000000f2'
BLANK_TAB_ID='b0000000-0000-4000-8000-0000000000f3'
BLANK_NBSP_ID='b0000000-0000-4000-8000-0000000000f4'
BLANK_ZWSP_ID='b0000000-0000-4000-8000-0000000000f5'
BLANK_MIX_ID='b0000000-0000-4000-8000-0000000000f6'
REAL_SCHEDULE_ID='b0000000-0000-4000-8000-0000000000f7'

# the LEGACY row that was ALREADY CONFIRMED before the upgrade (the
# should-fix S1 of the review round 3): a blank schedule that was confirmed
# anyway.  The upgrade turns the blank into a MISSING schedule, so the
# confirmation is CLEARED and the row is confirmable again.
CONFIRMED_BLANK_ID='b0000000-0000-4000-8000-0000000000f9'

# the rows of the fixture above that hold a BLANK (or a mixed blank) schedule
BLANK_IDS="'${BLANK_EMPTY_ID}','${BLANK_SPACES_ID}','${BLANK_TAB_ID}','${BLANK_NBSP_ID}','${BLANK_ZWSP_ID}','${BLANK_MIX_ID}'"

# the approval requests of the two confirmations (the must-fix N6): they are
# raised by the administration user, so the confirmer is somebody else
FINANCE_REQUEST_ID='30000000-0000-4000-8000-0000000000f1'
MANAGEMENT_REQUEST_ID='30000000-0000-4000-8000-0000000000f2'

# the approval request of the confirmation of the legacy row that was ALREADY
# confirmed before the upgrade (the should-fix S1)
CONFIRMED_REQUEST_ID='30000000-0000-4000-8000-0000000000f3'

# the fixture of the delivered load whose policy lapses BEFORE the delivery
# date (the must-fix N3)
EXPIRED_TRANSPORTER_ID='b0000000-0000-4000-8000-0000000000f8'
EXPIRED_VEHICLE_ID='f0000000-0000-4000-8000-0000000000f8'
EXPIRED_LOAD_ID='10000000-0000-4000-8000-0000000000f8'
EXPIRED_LEG_ID='20000000-0000-4000-8000-0000000000f8'

# the fixture of the LEGACY ACTIVE load with a leg WITHOUT a truck (the
# must-fix T of the review round 4): the truck of the leg is cleared before
# PR3 (the GIT check of a leg without a truck was skipped) and the load stays
# active - after the upgrade a raise of the value of that load is refused
TRUCKLESS_TRANSPORTER_ID='b0000000-0000-4000-8000-0000000000fa'
TRUCKLESS_VEHICLE_ID='f0000000-0000-4000-8000-0000000000fa'
TRUCKLESS_LOAD_ID='10000000-0000-4000-8000-0000000000fa'
TRUCKLESS_LEG_ID='20000000-0000-4000-8000-0000000000fa'

# the fixture of the PR1-era OVERRIDE (the decision of Max): a grant that was
# made BEFORE the migrations of PR3 - it is the only thing that lets the raise
# of the value of the load go through
LEGACY_OVERRIDE_TRANSPORTER_ID='b0000000-0000-4000-8000-0000000000fb'
LEGACY_OVERRIDE_VEHICLE_ID='f0000000-0000-4000-8000-0000000000fb'
LEGACY_OVERRIDE_LOAD_ID='10000000-0000-4000-8000-0000000000fb'
LEGACY_OVERRIDE_LEG_ID='20000000-0000-4000-8000-0000000000fb'

# the users (the seed of the suite creates them)
FINANCE_ID='a0000000-0000-4000-8000-000000000001'
ADMINISTRATION_ID='a0000000-0000-4000-8000-000000000002'
MANAGEMENT_ID='a0000000-0000-4000-8000-000000000004'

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

# the seventeen assertions, in the order they are printed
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
  'the legacy blank payment schedules are stored as missing after the upgrade'
  'no legacy row keeps a blank payment schedule after the upgrade'
  'the real payment schedule of the legacy rows is unchanged'
  'finance confirms the payment schedule of a legacy blank row'
  'management confirms the payment schedule of a legacy blank row'
  'the value edit of a delivered load with an expired policy is refused'
  'the confirmation of the legacy blank row that was already confirmed is cleared'
  'the legacy blank row that was already confirmed is confirmable again'
  'the raise of a legacy ACTIVE load with a leg without a truck is refused'
  'the PR1-era override is voided and the row is still there'
  'the raise that the PR1-era override used to allow is refused'
  'a fresh grant after the upgrade is stored'
  'the raise of the load of the PR1-era override passes with the fresh grant'
  'the round-3 grant of the active load over the cover is voided by the upgrade'
  'the delivery of the active load over the cover is refused after the upgrade'
  'the load over the cover is still active after the refused delivery'
  'a fresh grant after the upgrade is stored for the load over the cover'
  'the delivery of the load over the cover passes with the fresh grant'
  'the snapshot of the leg of the load over the cover is the cover of its truck'
  'the plain cancel of the second load over the cover works after the upgrade'
  'the second load over the cover is cancelled',
  'the plain cancel of a main-era load with a delivered truckless leg works after the upgrade',
  'the notes edit of a main-era load with a delivered truckless leg works after the upgrade',
  'the raise of a main-era load with a delivered truckless leg is refused after the upgrade',
  'the blank policy number of a main-era truck is stored as missing after the upgrade',
  'the filler policy number of a main-era truck is stored as missing after the upgrade',
  'CL6-U1: the NOTICE of the migration names the delivered leg with a Hangul filler snapshot',
  'CL6-U2: the NOTICE of the migration names the delivered leg with a fullwidth snapshot',
  'CL6-U3: the NOTICE of the migration names the delivered leg with a punctuation snapshot',
  'CL7-U1: the NOTICE of the migration names the delivered leg whose snapshot expires before the delivery',
  'CL7-U2: the NOTICE of the migration names the delivered leg without a delivery date',
  'CL7-U3: the NOTICE of the migration names the delivered leg whose snapshot carries a NaN cover',
  'CL7-U4: the NOTICE of the migration names the delivered leg whose snapshot carries a negative cover',
  'CL7-U5: the NOTICE of the migration names the delivered leg whose snapshot carries no cover',
  'M-U1: the granted value of the legacy override is rounded to 1.00 after the upgrade',
  'M-U2: the granted cover of the legacy override is rounded to 2.68 after the upgrade',
  'CL8-U1: the migration of the clean-up applies to the database with the legacy negative cover',
  'CL8-U2: the check of the snapshot of the leg stays NOT VALID (the legacy leg breaks it)',
  'CL8-U3: the NOTICE of the migration names the legacy leg that breaks the check of the snapshot',
  'CL8-U4: the check of the granted cover is VALIDATED after the upgrade (no row breaks it)',
  'CL8-U5: the checks of the CLEAN upgrade are VALIDATED (the fresh path)',
  'BE1-U1: the legacy upgrade and the clean upgrade have the same names and types of the columns of BE-1',
  'BE1-U2: the legs that were delivered and cancelled before BE-1 refuse a milestone',
  'BE1-U3: an upgraded open draft uses the new columns and the timeline of the milestones like a fresh database',
  'M-U3: the clean-up ABORTS on an override whose granted value is 1e12 (the _2dp check of the column fails)',
  'M-U4: the clean-up ABORTS on an override whose granted cover is 1e12 (the _2dp check of the column fails)',
  'M-U5: the clean-up ABORTS on an override whose granted value is an Infinity (the _2dp check of the column fails)',
  'M-U6: the clean-up ABORTS on an override whose granted value is a -Infinity (the _2dp check of the column fails)',
  'M-U7: the clean-up ABORTS on an override whose granted cover is an Infinity (the _2dp check of the column fails)',
  'M-U8: the clean-up ABORTS on an override whose granted cover is a -Infinity (the _2dp check of the column fails)',
  'BE1-U4: the schema of a fresh install is the schema of the clean upgrade (the dumps of the two databases are the same)'
)

# the number of the result lines this file prints
PLAN_COUNT="${#NAMES[@]}"

PSQL=(psql -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -X -q -v ON_ERROR_STOP=1)

ok_count=0
LAST_ERROR=''
RUN_OUTPUT=''
MIGRATION_OUTPUT=''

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
  for (( i=1; i<=PLAN_COUNT; i++ )); do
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

# apply_file_captured <file> - like apply_file, but the WHOLE output of the
# file (the NOTICE of the server included) is kept in MIGRATION_OUTPUT
apply_file_captured() {
  local out=''
  out="$("${PSQL[@]}" -d "$SCRATCH_DB" -f "$1" 2>&1)"
  local status=$?
  MIGRATION_OUTPUT="${MIGRATION_OUTPUT}${MIGRATION_OUTPUT:+$'\n'}${out}"
  if [ "$status" -eq 0 ]; then
    return 0
  fi
  LAST_ERROR="$(printf '%s\n' "$out" | grep -m1 -i 'error' | tr -d '\r\n' | cut -c1-160)"
  [ -n "$LAST_ERROR" ] || LAST_ERROR="the file $1 failed"
  return 1
}

# notice_names <uuid> - 1 when the captured output of the migrations names the
# id (the NOTICE of the audit of the delivered legs lists the ids), 0 when it
# does not
notice_names() {
  case "$MIGRATION_OUTPUT" in
    *"$1"*) printf '1' ;;
    *)      printf '0' ;;
  esac
}

# notice_names_both <first> <second> - 1 when the captured output of the
# migrations names BOTH texts (the name of the check and the id of the row
# that breaks it) - in any order.  The NOTICE of the check of the no-negatives
# has to name the check AND the row: the NOTICE of the audit of the delivered
# legs names the row alone, so the id alone would prove nothing.
notice_names_both() {
  case "$MIGRATION_OUTPUT" in
    *"$1"*"$2"*|*"$2"*"$1"*) printf '1' ;;
    *)                      printf '0' ;;
  esac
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

# run_as <uid> <sql> - the sql in ONE session with the claims of the user (the
# same pattern as update_as_operations); the output of the server is in
# RUN_OUTPUT and the exit status is the status of the statement
run_as() {
  RUN_OUTPUT="$("${PSQL[@]}" -d "$SCRATCH_DB" -c "
select set_config('request.jwt.claims',
                   json_build_object('sub','$1','role','authenticated')::text, true);
select set_config('role','authenticated', true);
$2
" 2>&1)"
  return $?
}

# server_error <output> - the message of the server of the first ERROR of the
# output (empty when the output carries no error)
server_error() {
  printf '%s\n' "$1" | grep -m1 -i '^ERROR' | sed 's/^[Ee][Rr][Rr][Oo][Rr]:[[:space:]]*//' \
    | tr -d '\r' | cut -c1-200
}

# raise_request <request_id> <target_id> <requester_id> - the approval request
# of the confirmation is raised by the user of the claims of the session (the
# guard of the requests stamps the requester with the user that is logged in)
raise_request() {
  "${PSQL[@]}" -d "$SCRATCH_DB" -c "
select set_config('request.jwt.claims',
                   json_build_object('sub','$3','role','authenticated')::text, true);
select set_config('role','authenticated', true);
insert into public.approval_requests (id, operation, target_id, status)
values ('$1', 'payment_schedule_confirmation', '$2', 'pending');
" >/dev/null 2>&1
}

# confirm_schedule <uid> <request_id> <transporter_id> - the approval of the
# request and the confirmation of the schedule in ONE session with the claims
# of the user; the output of the server is in RUN_OUTPUT
confirm_schedule() {
  run_as "$1" "update public.approval_requests set status = 'approved' where id = '$2';
update public.transporters
   set payment_schedule_confirmed_by = auth.uid(),
       payment_schedule_confirmed_at = now()
 where id = '$3';"
}

# ---------------------------------------------------------------------------
# 2. the scratch databases - and ONLY these ones
#
#   tms_upgrade_r1  - the upgrade from the nine migrations of PR1 and PR2
#                     with ALL the migrations of PR3 (the first database);
#   tms_upgrade_r5  - the upgrade from the state of the REVIEW ROUND 3 (the
#                     nine migrations of PR1 and PR2 and the eleven migrations
#                     100000-101000) with a round-3 NAMED grant on an ACTIVE
#                     load over the cover, and then ONLY the migrations 101100
#                     and 101200 (the second database);
#   tms_upgrade_c1  - the CLEAN upgrade: the nine migrations of PR1 and PR2,
#                     the seed, the migrations of main and then the migrations
#                     that come after the last migration of main - and NO
#                     legacy row that breaks the new rule of the no-negatives
#                     (the third database).
#
# All of them are dropped at the end (also when the test fails) and none of
# them is ever the database of the runner.
# ---------------------------------------------------------------------------
cleanup() {
  dropdb --if-exists --force --maintenance-db postgres \
         -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" "$SCRATCH_DB" >/dev/null 2>&1
  dropdb --if-exists --force --maintenance-db postgres \
         -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" "$SCRATCH_DB_R5" >/dev/null 2>&1
  dropdb --if-exists --force --maintenance-db postgres \
         -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" "$SCRATCH_DB_CLEAN" >/dev/null 2>&1
  dropdb --if-exists --force --maintenance-db postgres \
         -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" "$SCRATCH_DB_ABORT" >/dev/null 2>&1
  dropdb --if-exists --force --maintenance-db postgres \
         -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" "$SCRATCH_DB_FRESH" >/dev/null 2>&1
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
#     PR2 the close of a load does NOT deliver its legs;
#   * a load that was CANCELLED before PR3 (an open leg without a vehicle);
#   * the LEGACY payment schedules (the must-fix N6): the rows whose schedule
#     was stored BLANK before PR3 (the empty string, the spaces, the tab, the
#     no-break space, the zero width space and a MIX of them) and one row
#     with a REAL schedule ('Net 30') that must stay exactly as it is;
#   * the delivered load whose policy lapses BEFORE the delivery date (the
#     must-fix N3): the truck is written with a valid policy, the leg is
#     written, the load is activated and DELIVERED and ONLY THEN the policy
#     of the truck lapses - the re-check of the vehicle skips the legs of a
#     delivered load, so this state is reachable in PR2.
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

-- the LEGACY payment schedules (the must-fix N6): before PR3 a blank schedule
-- was stored as it was - there is no backfill for these rows
insert into public.transporters (id, name, sage_code, sage_name, status, payment_schedule)
values ('${BLANK_EMPTY_ID}', 'Legacy Blank Empty', 'TR-B1',
        'Legacy Blank Empty', 'draft', ''),
       ('${BLANK_SPACES_ID}', 'Legacy Blank Spaces', 'TR-B2',
        'Legacy Blank Spaces', 'draft', '   '),
       ('${BLANK_TAB_ID}', 'Legacy Blank Tab', 'TR-B3',
        'Legacy Blank Tab', 'draft', E'\t'),
       ('${BLANK_NBSP_ID}', 'Legacy Blank No Break Space', 'TR-B4',
        'Legacy Blank No Break Space', 'draft', U&'\00a0'),
       ('${BLANK_ZWSP_ID}', 'Legacy Blank Zero Width Space', 'TR-B5',
        'Legacy Blank Zero Width Space', 'draft', U&'\200b'),
       ('${BLANK_MIX_ID}', 'Legacy Blank Mixed', 'TR-B6',
        'Legacy Blank Mixed', 'draft', E'\t  ' || U&'\00a0' || '  '),
       ('${REAL_SCHEDULE_ID}', 'Legacy Real Schedule', 'TR-B7',
        'Legacy Real Schedule', 'draft', 'Net 30'),
       ('${CONFIRMED_BLANK_ID}', 'Legacy Blank Confirmed', 'TR-B8',
        'Legacy Blank Confirmed', 'draft', E'\t  ')
on conflict (id) do nothing;

-- the delivered load whose policy lapses BEFORE the delivery date (the
-- must-fix N3): the truck is written with a VALID policy
insert into public.transporters (id, name, sage_code, sage_name, status)
values ('${EXPIRED_TRANSPORTER_ID}', 'Test Upgrade Expired Transporter', 'TR-UPG-08',
        'Test Upgrade Expired Transporter', 'draft')
on conflict (id) do nothing;

insert into public.transporter_vehicles
  (id, transporter_id, registration, git_policy_number, git_insurer,
   git_cover_limit_zar, git_expiry, driver_licence_expiry)
values ('${EXPIRED_VEHICLE_ID}', '${EXPIRED_TRANSPORTER_ID}', 'TEST-UPG-08', 'GIT-UPG-008',
        'Test Insurer', 500000.00, current_date + 3650, current_date + 900)
on conflict (id) do nothing;

insert into public.loads (id, kind, status, customer_id, load_value_zar, notes)
values ('${EXPIRED_LOAD_ID}', 'LC', 'draft', '${CUSTOMER_ID}', 100000.00,
        'upgrade path fixture expired policy')
on conflict (id) do nothing;

insert into public.legs (id, load_id, seq, transporter_id, vehicle_id,
                         delivery_date, status)
values ('${EXPIRED_LEG_ID}', '${EXPIRED_LOAD_ID}', 1, '${EXPIRED_TRANSPORTER_ID}',
        '${EXPIRED_VEHICLE_ID}', current_date + 30, 'planned')
on conflict (id) do nothing;

-- the load is activated (the GIT check of the activation passes: the policy
-- of the truck is valid) and then it is DELIVERED
update public.loads set status = 'active' where id = '${EXPIRED_LOAD_ID}';
update public.loads set status = 'delivered' where id = '${EXPIRED_LOAD_ID}';

-- ONLY NOW the policy of the truck lapses early: the re-check of the vehicle
-- skips the legs of a delivered load, so the update is accepted - this is how
-- the state is reachable in PR2
update public.transporter_vehicles
   set git_expiry = current_date + 5
 where id = '${EXPIRED_VEHICLE_ID}';

-- the fixture of the REVIEW ROUND 7 (P3R7-U*): two main-era loads that hold
-- a DELIVERED leg WITHOUT a truck (the application may never write them -
-- they are written as postgres with the triggers of the legs switched off) and
-- a main-era truck whose policy number is BLANK (the spaces)
insert into public.loads (id, kind, status, customer_id, load_value_zar, notes)
values ('${R7_LEGACY_LOAD_ID}', 'LC', 'draft', '${CUSTOMER_ID}', 100000.00,
        'upgrade path fixture legacy truckless leg'),
       ('${R7_LEGACY_LOAD2_ID}', 'LC', 'draft', '${CUSTOMER_ID}', 100000.00,
        'upgrade path fixture legacy truckless leg 2')
on conflict (id) do nothing;

alter table public.legs disable trigger user;

insert into public.legs (id, load_id, seq, transporter_id, vehicle_id,
                         delivery_date, status)
values ('${R7_LEGACY_LEG_ID}', '${R7_LEGACY_LOAD_ID}', 1, '${TRANSPORTER_ID}',
        null, current_date + 25, 'delivered'),
       ('${R7_LEGACY_LEG2_ID}', '${R7_LEGACY_LOAD2_ID}', 1, '${TRANSPORTER_ID}',
        null, current_date + 26, 'delivered')
on conflict (id) do nothing;

alter table public.legs enable trigger user;

insert into public.transporter_vehicles
  (id, transporter_id, registration, git_policy_number, git_insurer,
   git_cover_limit_zar, git_expiry, driver_licence_expiry)
values ('${R7_BLANK_VEHICLE_ID}', '${TRANSPORTER_ID}', 'TEST-UPG-12', '   ',
        'Test Insurer', 500000.00, current_date + 3650, current_date + 900)
on conflict (id) do nothing;

-- the fixture of the REVIEW ROUND 8 (P3R8-U*): a main-era truck whose policy
-- number is a HANGUL FILLER (U+3164) - a character that is not whitespace
-- and not invisible, so it survived the cleanup of the round 7
insert into public.transporter_vehicles
  (id, transporter_id, registration, git_policy_number, git_insurer,
   git_cover_limit_zar, git_expiry, driver_licence_expiry)
values ('${R8_FILLER_VEHICLE_ID}', '${TRANSPORTER_ID}', 'TEST-UPG-13', U&'\3164',
        'Test Insurer', 500000.00, current_date + 3650, current_date + 900)
on conflict (id) do nothing;

-- the LEGACY ACTIVE load with a leg WITHOUT a truck (the must-fix T of the
-- review round 4): before PR3 the truck of the leg could be cleared (the GIT
-- check of a leg without a truck was skipped) and the load stayed active
insert into public.transporters (id, name, sage_code, sage_name, status)
values ('${TRUCKLESS_TRANSPORTER_ID}', 'Test Upgrade Truckless Transporter', 'TR-UPG-09',
        'Test Upgrade Truckless Transporter', 'draft')
on conflict (id) do nothing;

insert into public.transporter_vehicles
  (id, transporter_id, registration, git_policy_number, git_insurer,
   git_cover_limit_zar, git_expiry, driver_licence_expiry)
values ('${TRUCKLESS_VEHICLE_ID}', '${TRUCKLESS_TRANSPORTER_ID}', 'TEST-UPG-09', 'GIT-UPG-009',
        'Test Insurer', 500000.00, current_date + 3650, current_date + 900)
on conflict (id) do nothing;

insert into public.loads (id, kind, status, customer_id, load_value_zar, notes)
values ('${TRUCKLESS_LOAD_ID}', 'LC', 'draft', '${CUSTOMER_ID}', 100000.00,
        'upgrade path fixture truckless leg')
on conflict (id) do nothing;

insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date, status)
values ('${TRUCKLESS_LEG_ID}', '${TRUCKLESS_LOAD_ID}', 1, '${TRUCKLESS_TRANSPORTER_ID}',
        '${TRUCKLESS_VEHICLE_ID}', current_date + 20, 'planned')
on conflict (id) do nothing;

update public.loads set status = 'active' where id = '${TRUCKLESS_LOAD_ID}';
update public.legs set vehicle_id = null where id = '${TRUCKLESS_LEG_ID}';

-- the PR1-era OVERRIDE (the decision of Max): a grant that was made BEFORE
-- the migrations of PR3 - it is the only thing that lets a raise of the value
-- of the load go through
insert into public.transporters (id, name, sage_code, sage_name, status)
values ('${LEGACY_OVERRIDE_TRANSPORTER_ID}', 'Test Upgrade Legacy Override', 'TR-UPG-10',
        'Test Upgrade Legacy Override', 'draft')
on conflict (id) do nothing;

insert into public.transporter_vehicles
  (id, transporter_id, registration, git_policy_number, git_insurer,
   git_cover_limit_zar, git_expiry, driver_licence_expiry)
values ('${LEGACY_OVERRIDE_VEHICLE_ID}', '${LEGACY_OVERRIDE_TRANSPORTER_ID}', 'TEST-UPG-10', 'GIT-UPG-010',
        'Test Insurer', 500000.00, current_date + 3650, current_date + 900)
on conflict (id) do nothing;

insert into public.loads (id, kind, status, customer_id, load_value_zar, notes)
values ('${LEGACY_OVERRIDE_LOAD_ID}', 'LC', 'draft', '${CUSTOMER_ID}', 100000.00,
        'upgrade path fixture legacy override')
on conflict (id) do nothing;

insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date, status)
values ('${LEGACY_OVERRIDE_LEG_ID}', '${LEGACY_OVERRIDE_LOAD_ID}', 1, '${LEGACY_OVERRIDE_TRANSPORTER_ID}',
        '${LEGACY_OVERRIDE_VEHICLE_ID}', current_date + 21, 'planned')
on conflict (id) do nothing;

insert into public.git_overrides (leg_id, reason)
values ('${LEGACY_OVERRIDE_LEG_ID}', 'A reason long enough for the override rule')
on conflict do nothing;

update public.loads set status = 'active' where id = '${LEGACY_OVERRIDE_LOAD_ID}';
"

if ! "${PSQL[@]}" -d "$SCRATCH_DB" -c "$fixture_sql" >/dev/null 2>&1; then
  fail_all "the fixture of the upgrade path could not be written"
fi

# the LEGACY row that was ALREADY CONFIRMED before the upgrade (the
# should-fix S1): the confirmation of a blank schedule is stored by the
# superuser (the triggers of the transporters are switched off for that one
# statement - the confirmation belongs to the server and no client may write
# it)
"${PSQL[@]}" -d "$SCRATCH_DB" -c "alter table public.transporters disable trigger user;
update public.transporters
   set payment_schedule_confirmed_by = '${FINANCE_ID}',
       payment_schedule_confirmed_at = now()
 where id = '${CONFIRMED_BLANK_ID}';
alter table public.transporters enable trigger user;" >/dev/null 2>&1

# the two approval requests of the confirmations (the must-fix N6) - they are
# raised by the administration user, so the confirmer is somebody else
if ! raise_request "$FINANCE_REQUEST_ID" "$BLANK_EMPTY_ID" "$ADMINISTRATION_ID"; then
  fail_all "the approval request of the confirmation of finance could not be raised"
fi

if ! raise_request "$MANAGEMENT_REQUEST_ID" "$BLANK_SPACES_ID" "$ADMINISTRATION_ID"; then
  fail_all "the approval request of the confirmation of management could not be raised"
fi

# the approval request of the confirmation of the legacy row that was ALREADY
# confirmed before the upgrade (the should-fix S1)
if ! raise_request "$CONFIRMED_REQUEST_ID" "$CONFIRMED_BLANK_ID" "$ADMINISTRATION_ID"; then
  fail_all "the approval request of the confirmation of the confirmed legacy row could not be raised"
fi

# the fixture really exists - the load and BOTH of its legs
load_rows="$(query "select count(*) from public.loads where id = '${LOAD_ID}';")"
leg_rows="$(query "select count(*) from public.legs where load_id = '${LOAD_ID}';")"
load_status="$(query "select status from public.loads where id = '${LOAD_ID}';")"
bucket_public="$(query "select storage.buckets.public from storage.buckets where id = 'onboarding-documents';")"
cancelled_rows="$(query "select count(*) from public.loads where id = '${CANCELLED_LOAD_ID}';")"
cancelled_leg_rows="$(query "select count(*) from public.legs where load_id = '${CANCELLED_LOAD_ID}';")"
cancelled_status="$(query "select status from public.loads where id = '${CANCELLED_LOAD_ID}';")"

# the legacy payment schedules are in place - the blanks are stored as they
# were (before PR3 there is no normalisation at all) and the real schedule is
# 'Net 30'
legacy_rows="$(query "select count(*) from public.transporters
                        where id in (${BLANK_IDS}, '${REAL_SCHEDULE_ID}');")"
legacy_null="$(query "select count(*) from public.transporters
                        where id in (${BLANK_IDS}, '${REAL_SCHEDULE_ID}')
                          and payment_schedule is null;")"
legacy_empty="$(query "select count(*) from public.transporters
                        where id = '${BLANK_EMPTY_ID}'
                          and payment_schedule = '';")"
legacy_real="$(query "select count(*) from public.transporters
                       where id = '${REAL_SCHEDULE_ID}'
                         and payment_schedule = 'Net 30';")"
request_rows="$(query "select count(*) from public.approval_requests
                        where id in ('${FINANCE_REQUEST_ID}', '${MANAGEMENT_REQUEST_ID}')
                          and operation = 'payment_schedule_confirmation'
                          and status = 'pending'
                          and requested_by = '${ADMINISTRATION_ID}';")"

# the delivered load with the policy that lapses early is in place
expired_load_rows="$(query "select count(*) from public.loads
                              where id = '${EXPIRED_LOAD_ID}'
                                and status = 'delivered'
                                and load_value_zar = 100000.00;")"
expired_leg_rows="$(query "select count(*) from public.legs
                             where id = '${EXPIRED_LEG_ID}'
                               and delivery_date = current_date + 30;")"
expired_vehicle_rows="$(query "select count(*) from public.transporter_vehicles
                                 where id = '${EXPIRED_VEHICLE_ID}'
                                   and git_cover_limit_zar = 500000.00
                                   and git_expiry = current_date + 5;")"

if [ "$load_rows" != "1" ] || [ "$leg_rows" != "2" ] || [ "$load_status" != "delivered" ] \
   || [ "$bucket_public" != "t" ] \
   || [ "$cancelled_rows" != "1" ] || [ "$cancelled_leg_rows" != "2" ] \
   || [ "$cancelled_status" != "cancelled" ] \
   || [ "$legacy_rows" != "7" ] || [ "$legacy_null" != "0" ] || [ "$legacy_empty" != "1" ] \
   || [ "$legacy_real" != "1" ] || [ "$request_rows" != "2" ] \
   || [ "$expired_load_rows" != "1" ] || [ "$expired_leg_rows" != "1" ] \
   || [ "$expired_vehicle_rows" != "1" ]; then
  fail_all "the fixture of the upgrade path is not in place (load=${load_rows:-0} legs=${leg_rows:-0} status=${load_status:-none} bucket_public=${bucket_public:-none} cancelled_load=${cancelled_rows:-0} cancelled_legs=${cancelled_leg_rows:-0} cancelled_status=${cancelled_status:-none} legacy=${legacy_rows:-0} legacy_null=${legacy_null:-none} legacy_empty=${legacy_empty:-0} legacy_real=${legacy_real:-0} requests=${request_rows:-0} expired_load=${expired_load_rows:-0} expired_leg=${expired_leg_rows:-0} expired_vehicle=${expired_vehicle_rows:-0})"
fi

# ---------------------------------------------------------------------------
# 7. the migrations of PR3 - EVERY migration of the directory that is not one
# of the nine of PR1 and PR2, in filename order
#
# The glob is the list: the migration of the next round is applied without a
# change of this file.  While the glob finds NO migration at all the upgrade
# is INCOMPLETE, so every assertion of this file is red (never a silent
# pass).
# ---------------------------------------------------------------------------
PR3_MIGRATIONS=()
shopt -s nullglob
for m in "$MIGRATIONS_DIR"/*.sql; do
  base="${m##*/}"
  is_pr12=0
  for old in "${PR12_MIGRATIONS[@]}"; do
    if [ "$base" = "$old" ]; then
      is_pr12=1
      break
    fi
  done
  if [ "$is_pr12" -eq 0 ]; then
    PR3_MIGRATIONS+=("$base")
  fi
done
shopt -u nullglob

if [ "${#PR3_MIGRATIONS[@]}" -eq 0 ]; then
  fail_all "no migration of PR3 was found in $MIGRATIONS_DIR - the upgrade is INCOMPLETE"
fi

# the migrations that come AFTER the last migration of main - the clean-up of
# PR 1 and the ones that come after it.  The FIRST of them is the migration of
# the clean-up: it is the migration that the abort cases (M-U3 to M-U8) run.
POST_MAIN_MIGRATIONS=()
for m in "${PR3_MIGRATIONS[@]}"; do
  if [[ "$m" > "$LAST_MAIN_MIGRATION" ]]; then
    POST_MAIN_MIGRATIONS+=("$m")
  fi
done

applied_migrations=''
for m in "${PR3_MIGRATIONS[@]}"; do
  if [ ! -f "$MIGRATIONS_DIR/$m" ]; then
    fail_all "the PR3 migration $MIGRATIONS_DIR/$m is missing (applied so far: ${applied_migrations:-none})"
  fi
  if ! apply_file "$MIGRATIONS_DIR/$m"; then
    fail_all "the PR3 migration $m failed: $LAST_ERROR (applied so far: ${applied_migrations:-none})"
  fi
  applied_migrations="${applied_migrations:+$applied_migrations, }$m"
  if [ "$m" = "$LAST_MAIN_MIGRATION" ]; then
    break
  fi
done

# ---------------------------------------------------------------------------
# 7b - THE FORCED LEGACY SNAPSHOTS (CL6-U* and CL7-U*)
#
# The rows that the application may never write: a DELIVERED leg whose
# SNAPSHOT holds a policy number that is not real (a Hangul filler, a
# fullwidth digit, a punctuation), a snapshot that expires before the
# delivery, a delivery without a day and a NaN, a negative or a missing
# cover.
#
# They are written AFTER the last migration of main and BEFORE any later
# migration - so the audit of a later migration has to find them and to name
# them in its NOTICE.
# ---------------------------------------------------------------------------
forced_legacy_sql="-- the forced legacy snapshots of the clean-up PR 1
alter table public.loads disable trigger user;
alter table public.legs disable trigger user;

insert into public.loads (id, loadcon, kind, status, customer_id, load_value_zar, notes)
values ('10000000-0000-4000-8000-0000000000a1', 'TEST-UPG-C1-A', 'LC', 'delivered',
        '${CUSTOMER_ID}', 400000.00, 'cleanup legacy fixture - the snapshots that are no policy number'),
       ('10000000-0000-4000-8000-0000000000a2', 'TEST-UPG-C1-B', 'LC', 'delivered',
        '${CUSTOMER_ID}', 400000.00, 'cleanup legacy fixture - the expired and the undated snapshot'),
       ('10000000-0000-4000-8000-0000000000a3', 'TEST-UPG-C1-C', 'LC', 'delivered',
        '${CUSTOMER_ID}', 400000.00, 'cleanup legacy fixture - the broken covers'),
       ('10000000-0000-4000-8000-0000000000a4', 'TEST-UPG-C1-D', 'LC', 'cancelled',
        '${CUSTOMER_ID}', 400000.00, 'cleanup legacy fixture - the cancelled leg'),
       ('10000000-0000-4000-8000-0000000000a5', 'TEST-UPG-C1-E', 'LC', 'delivered',
        '${CUSTOMER_ID}', 400000.00, 'cleanup legacy fixture - the valid snapshot')
on conflict (id) do nothing;

insert into public.legs
  (id, load_id, seq, transporter_id, vehicle_id, delivery_date, status,
   git_snapshot_policy_number, git_snapshot_cover_limit_zar, git_snapshot_expiry)
values
  ('${C1_FILLER_LEG}',    '10000000-0000-4000-8000-0000000000a1', 1, '${TRANSPORTER_ID}',
   '${VEHICLE_ID}', current_date + 10, 'delivered', U&'\3164', 500000.00, current_date + 3650),
  ('${C1_FULLWIDTH_LEG}', '10000000-0000-4000-8000-0000000000a1', 2, '${TRANSPORTER_ID}',
   '${VEHICLE_ID}', current_date + 10, 'delivered', U&'\FF10', 500000.00, current_date + 3650),
  ('${C1_PUNCT_LEG}',     '10000000-0000-4000-8000-0000000000a1', 3, '${TRANSPORTER_ID}',
   '${VEHICLE_ID}', current_date + 10, 'delivered', '---', 500000.00, current_date + 3650),
  ('${C1_VALID_LEG}',     '10000000-0000-4000-8000-0000000000a5', 1, '${TRANSPORTER_ID}',
   '${VEHICLE_ID}', current_date + 10, 'delivered', 'GIT-UPG-001', 500000.00, current_date + 3650),
  ('${C1_EXPIRED_LEG}',   '10000000-0000-4000-8000-0000000000a2', 1, '${TRANSPORTER_ID}',
   '${VEHICLE_ID}', current_date + 10, 'delivered', 'GIT-UPG-001', 500000.00, current_date - 10),
  ('${C1_NODATE_LEG}',    '10000000-0000-4000-8000-0000000000a2', 2, '${TRANSPORTER_ID}',
   '${VEHICLE_ID}', null, 'delivered', 'GIT-UPG-001', 500000.00, current_date + 3650),
  ('${C1_NAN_LEG}',       '10000000-0000-4000-8000-0000000000a3', 1, '${TRANSPORTER_ID}',
   '${VEHICLE_ID}', current_date + 10, 'delivered', 'GIT-UPG-001', 'NaN'::numeric, current_date + 3650),
  ('${C1_NEG_LEG}',       '10000000-0000-4000-8000-0000000000a3', 2, '${TRANSPORTER_ID}',
   '${VEHICLE_ID}', current_date + 10, 'delivered', 'GIT-UPG-001', -500000.00, current_date + 3650),
  ('${C1_INF_LEG}',       '10000000-0000-4000-8000-0000000000a3', 3, '${TRANSPORTER_ID}',
   '${VEHICLE_ID}', current_date + 10, 'delivered', 'GIT-UPG-001', null, current_date + 3650),
  ('${C1_CANCELLED_LEG}', '10000000-0000-4000-8000-0000000000a4', 1, '${TRANSPORTER_ID}',
   '${VEHICLE_ID}', current_date + 10, 'cancelled', 'GIT-UPG-001', 500000.00, current_date - 10),
  ('${C1_MONEY_LEG}',     '10000000-0000-4000-8000-0000000000a1', 4, '${TRANSPORTER_ID}',
   '${VEHICLE_ID}', current_date + 10, 'planned', 'GIT-UPG-001', 500000.00, current_date + 3650)
on conflict (id) do nothing;

alter table public.legs enable trigger user;
alter table public.loads enable trigger user;

-- the LEGACY MONEY (M-U*): an override of a leg that was written BEFORE the
-- rule of the rounding existed - the granted value carries five decimals and
-- the granted cover carries three.  The guard of the table is switched off
-- for that one statement: the granted cover belongs to the server and a
-- client may never name it.
alter table public.git_overrides disable trigger git_overrides_trg_granted;

insert into public.git_overrides
  (id, leg_id, reason, granted_value_zar, granted_cover_limit_zar)
values ('${C1_MONEY_OVERRIDE}', '${C1_MONEY_LEG}',
        'A reason long enough for the money fixture of the clean-up', 1.00499, 2.675)
on conflict (id) do nothing;

alter table public.git_overrides enable trigger git_overrides_trg_granted;
"

forced_out="$("${PSQL[@]}" -d "$SCRATCH_DB" -c "$forced_legacy_sql" 2>&1)"
if [ "$?" -ne 0 ]; then
  fail_all "the forced legacy snapshots of the clean-up PR 1 could not be written: $(printf '%s\n' "$forced_out" | tr '\n' ' ' | cut -c1-300)"
fi

# the forced legacy snapshots are really there
forced_rows="$(query "select count(*) from public.legs
                        where id in ('${C1_FILLER_LEG}', '${C1_FULLWIDTH_LEG}',
                                     '${C1_PUNCT_LEG}', '${C1_VALID_LEG}',
                                     '${C1_EXPIRED_LEG}', '${C1_NODATE_LEG}',
                                     '${C1_NAN_LEG}', '${C1_NEG_LEG}', '${C1_INF_LEG}',
                                     '${C1_CANCELLED_LEG}');")"
if [ "$forced_rows" != "10" ]; then
  fail_all "the forced legacy snapshots of the clean-up PR 1 are not in place (${forced_rows:-0}/10)"
fi

# ---------------------------------------------------------------------------
# 7c - the migrations AFTER the last migration of main
#
# Their WHOLE output is captured: the NOTICE of the audit of the delivered
# legs has to name the forced fixtures.
# ---------------------------------------------------------------------------
for m in "${PR3_MIGRATIONS[@]}"; do
  if [[ "$m" > "$LAST_MAIN_MIGRATION" ]]; then
    if [ ! -f "$MIGRATIONS_DIR/$m" ]; then
      fail_all "the migration $MIGRATIONS_DIR/$m is missing (applied so far: ${applied_migrations:-none})"
    fi
    if ! apply_file_captured "$MIGRATIONS_DIR/$m"; then
      fail_all "the migration $m failed: $LAST_ERROR (applied so far: ${applied_migrations:-none})"
    fi
    applied_migrations="${applied_migrations:+$applied_migrations, }$m"
  fi
done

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
    reason="$reason the leg without a vehicle is not locked"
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
# 12 - 16 - the LEGACY blank payment schedules (the must-fix N6)
#
# The migration of the blank schedule normalises the NEW writes only (a
# BEFORE INSERT/UPDATE trigger) and it has NO backfill: a row whose schedule
# was stored blank BEFORE the upgrade keeps its blank value.  The confirmation
# of such a row then fails - the blank is normalised to NULL by the trigger,
# so the schedule changed in the same statement (the rule of S3) and finance
# may not change the schedule at all.  A blank schedule means a MISSING one
# (Herman and Dennis, 22 Nov 13:03 SAST) and it confirms like any other.
# ---------------------------------------------------------------------------

# assertion 12 - every legacy blank (and mixed) schedule is stored as MISSING
legacy_null_after="$(query "select count(*) from public.transporters
                              where id in (${BLANK_IDS})
                                and payment_schedule is null;")"
if [ "$legacy_null_after" = "6" ]; then
  result_ok 12
else
  result_not_ok 12 "expected 6 legacy blank schedules stored as NULL, got ${legacy_null_after:-0}"
fi

# assertion 13 - no legacy row keeps a blank schedule (the blank is the
# visible characters test: nothing is left after the whitespace and the
# invisible characters are stripped)
legacy_blank_after="$(query "select count(*) from public.transporters
                               where id in (${BLANK_IDS})
                                 and payment_schedule is not null
                                 and private.visible_text(payment_schedule) = '';")"
if [ "$legacy_blank_after" = "0" ]; then
  result_ok 13
else
  result_not_ok 13 "expected 0 legacy rows that still hold a blank schedule, got ${legacy_blank_after:-0}"
fi

# assertion 14 - the REAL schedule of the legacy rows is unchanged
real_schedule_after="$(query "select count(*) from public.transporters
                                where id = '${REAL_SCHEDULE_ID}'
                                  and payment_schedule = 'Net 30';")"
if [ "$real_schedule_after" = "1" ]; then
  result_ok 14
else
  result_not_ok 14 "the real payment schedule of the fixture is not 'Net 30' any more (${real_schedule_after:-0} matching rows)"
fi

# assertion 15 - FINANCE confirms the payment schedule of a legacy blank row:
# the request of the confirmation is approved by finance, the confirmation is
# stored and the request is CONSUMED
confirm_schedule "$FINANCE_ID" "$FINANCE_REQUEST_ID" "$BLANK_EMPTY_ID"
finance_status=$?
finance_error="$(server_error "$RUN_OUTPUT")"
finance_confirmation="$(query "select count(*) from public.transporters
                                where id = '${BLANK_EMPTY_ID}'
                                  and payment_schedule_confirmed_by = '${FINANCE_ID}'
                                  and payment_schedule_confirmed_at is not null;")"
finance_consumed="$(query "select count(*) from public.approval_requests
                            where id = '${FINANCE_REQUEST_ID}'
                              and consumed_at is not null
                              and consumed_by = '${FINANCE_ID}';")"

if [ "$finance_status" -eq 0 ] && [ "$finance_confirmation" = "1" ] \
   && [ "$finance_consumed" = "1" ]; then
  result_ok 15
else
  reason="the confirmation of finance is not stored (${finance_confirmation:-0}/1) and the request is not consumed (${finance_consumed:-0}/1)"
  if [ "$finance_status" -ne 0 ]; then
    reason="$reason: the confirmation of finance was refused: ${finance_error:-no message of the server}"
  fi
  result_not_ok 15 "$reason"
fi

# assertion 16 - MANAGEMENT confirms the payment schedule of ANOTHER legacy
# blank row: its own request, its own approval, its own confirmation and the
# request is consumed
confirm_schedule "$MANAGEMENT_ID" "$MANAGEMENT_REQUEST_ID" "$BLANK_SPACES_ID"
management_status=$?
management_error="$(server_error "$RUN_OUTPUT")"
management_confirmation="$(query "select count(*) from public.transporters
                                  where id = '${BLANK_SPACES_ID}'
                                    and payment_schedule_confirmed_by = '${MANAGEMENT_ID}'
                                    and payment_schedule_confirmed_at is not null;")"
management_consumed="$(query "select count(*) from public.approval_requests
                              where id = '${MANAGEMENT_REQUEST_ID}'
                                and consumed_at is not null
                                and consumed_by = '${MANAGEMENT_ID}';")"

if [ "$management_status" -eq 0 ] && [ "$management_confirmation" = "1" ] \
   && [ "$management_consumed" = "1" ]; then
  result_ok 16
else
  reason="the confirmation of management is not stored (${management_confirmation:-0}/1) and the request is not consumed (${management_consumed:-0}/1)"
  if [ "$management_status" -ne 0 ]; then
    reason="$reason: the confirmation of management was refused: ${management_error:-no message of the server}"
  fi
  result_not_ok 16 "$reason"
fi

# ---------------------------------------------------------------------------
# 17 - the delivered load whose policy lapsed BEFORE the delivery date (the
# must-fix N3)
#
# The value edit of a delivered load is judged leg by leg: the cover of the
# delivery date (the snapshot of the leg) AND the expiry of the snapshot
# against the delivery date.  The new value (400000) is BELOW the cover of
# the snapshot (500000), so only the expiry of the policy can refuse the edit.
# ---------------------------------------------------------------------------
expired_value_before="$(query "select load_value_zar from public.loads where id = '${EXPIRED_LOAD_ID}';")"
run_as "$MANAGEMENT_ID" "update public.loads
                           set load_value_zar = 400000.00,
                               edit_reason = 'A reason long enough for the override rule'
                         where id = '${EXPIRED_LOAD_ID}';"
expired_edit_status=$?
expired_error="$(server_error "$RUN_OUTPUT")"
expired_value_after="$(query "select load_value_zar from public.loads where id = '${EXPIRED_LOAD_ID}';")"

expired_lower="$(printf '%s' "$expired_error" | tr '[:upper:]' '[:lower:]')"
expiry_rule=0
case "$expired_lower" in
  *expir*) expiry_rule=1 ;;
esac
role_problem=0
case "$expired_lower" in
  *"row-level security"*|*"row level security"*|*"permission denied"*|*"may not be changed by"*)
    role_problem=1 ;;
esac

if [ "$expired_edit_status" -ne 0 ] && [ "$expiry_rule" -eq 1 ] \
   && [ "$role_problem" -eq 0 ] && [ -n "$expired_value_before" ] \
   && [ "$expired_value_before" = "$expired_value_after" ]; then
  result_ok 17
else
  if [ "$expired_edit_status" -eq 0 ]; then
    reason="the value edit of the delivered load was NOT refused - the expiry of the policy is not checked"
  elif [ "$expiry_rule" -eq 0 ]; then
    reason="the refusal is not the expiry rule of the policy: ${expired_error:-no message of the server}"
  elif [ "$role_problem" -eq 1 ]; then
    reason="the refusal is a role or an RLS problem and not the expiry rule: ${expired_error:-no message of the server}"
  else
    reason="the value edit of the delivered load was refused: ${expired_error:-no message of the server}"
  fi
  if [ "$expired_value_before" != "$expired_value_after" ]; then
    reason="$reason and the value of the load changed (${expired_value_before:-none} -> ${expired_value_after:-none})"
  fi
  result_not_ok 17 "$reason"
fi

# ---------------------------------------------------------------------------
# 18 - 19 - the LEGACY blank row that was ALREADY CONFIRMED before the
# upgrade (the should-fix S1 of the review round 3)
#
# The upgrade turns the blank schedule of that row into a MISSING one, so the
# schedule CHANGED and the confirmation of the row is CLEARED: the
# confirmation of a blank schedule was never a confirmation of a schedule.
# The row is confirmable again: finance approves its own request, the
# confirmation is stored and the request is consumed.
# ---------------------------------------------------------------------------
confirmed_cleared="$(query "select count(*) from public.transporters
                               where id = '${CONFIRMED_BLANK_ID}'
                                 and payment_schedule_confirmed_by is null
                                 and payment_schedule_confirmed_at is null;")"
if [ "$confirmed_cleared" = "1" ]; then
  result_ok 18
else
  result_not_ok 18 "the confirmation of the legacy blank row that was already confirmed was not cleared (${confirmed_cleared:-0}/1)"
fi

confirm_schedule "$FINANCE_ID" "$CONFIRMED_REQUEST_ID" "$CONFIRMED_BLANK_ID"
confirmed_status=$?
confirmed_error="$(server_error "$RUN_OUTPUT")"
confirmed_confirmation="$(query "select count(*) from public.transporters
                                  where id = '${CONFIRMED_BLANK_ID}'
                                    and payment_schedule_confirmed_by = '${FINANCE_ID}'
                                    and payment_schedule_confirmed_at is not null;")"
confirmed_consumed="$(query "select count(*) from public.approval_requests
                              where id = '${CONFIRMED_REQUEST_ID}'
                                and consumed_at is not null
                                and consumed_by = '${FINANCE_ID}';")"

if [ "$confirmed_status" -eq 0 ] && [ "$confirmed_confirmation" = "1" ] \
   && [ "$confirmed_consumed" = "1" ]; then
  result_ok 19
else
  reason="the confirmation of the confirmed legacy row is not stored (${confirmed_confirmation:-0}/1) and the request is not consumed (${confirmed_consumed:-0}/1)"
  if [ "$confirmed_status" -ne 0 ]; then
    reason="$reason: the confirmation was refused: ${confirmed_error:-no message of the server}"
  fi
  result_not_ok 19 "$reason"
fi

# ---------------------------------------------------------------------------
# 20 - the LEGACY ACTIVE load with a leg WITHOUT a truck (the must-fix T of
# the review round 4)
#
# Before PR3 the truck of the leg could be cleared (the GIT check of a leg
# without a truck returned early) and the load stayed active.  After the
# upgrade the GIT check FAILS CLOSED on a truckless leg of an active load, so
# a raise of the value of that load is refused - and the refusal is the rule
# of the truck and not a role problem.
# ---------------------------------------------------------------------------
truckless_before="$(query "select load_value_zar from public.loads where id = '${TRUCKLESS_LOAD_ID}';")"
run_as "$OPERATIONS_ID" "update public.loads set load_value_zar = 9000000.00 where id = '${TRUCKLESS_LOAD_ID}';"
truckless_status=$?
truckless_error="$(server_error "$RUN_OUTPUT")"
truckless_after="$(query "select load_value_zar from public.loads where id = '${TRUCKLESS_LOAD_ID}';")"

truckless_lower="$(printf '%s' "$truckless_error" | tr '[:upper:]' '[:lower:]')"
truck_rule=0
case "$truckless_lower" in
  *truck*) truck_rule=1 ;;
esac
role_problem=0
case "$truckless_lower" in
  *"row-level security"*|*"row level security"*|*"permission denied"*|*"may not be changed by"*)
    role_problem=1 ;;
esac

if [ "$truckless_status" -ne 0 ] && [ "$truck_rule" -eq 1 ] \
   && [ "$role_problem" -eq 0 ] && [ -n "$truckless_before" ] \
   && [ "$truckless_before" = "$truckless_after" ]; then
  result_ok 20
else
  reason="the raise of the legacy ACTIVE load with a truckless leg was not refused by the rule of the truck: ${truckless_error:-no message of the server}"
  if [ "$truckless_status" -eq 0 ]; then
    reason="the raise of the legacy ACTIVE load with a truckless leg was NOT refused"
  elif [ "$truck_rule" -eq 0 ]; then
    reason="the refusal is not the rule of the truck: ${truckless_error:-no message of the server}"
  fi
  if [ -n "$truckless_before" ] && [ "$truckless_before" != "$truckless_after" ]; then
    reason="$reason and the value of the load changed (${truckless_before} -> ${truckless_after:-none})"
  fi
  result_not_ok 20 "$reason"
fi

# ---------------------------------------------------------------------------
# 21 - the PR1-era OVERRIDE is VOIDED by the migration (the decision of Max)
#
# The row is NOT deleted: it is still there and it carries the voiding.
# ---------------------------------------------------------------------------
legacy_override_rows="$(query "select count(*) from public.git_overrides
                                where leg_id = '${LEGACY_OVERRIDE_LEG_ID}'
                                  and voided_at is not null
                                  and voided_reason is not null;")"
if [ "$legacy_override_rows" = "1" ]; then
  result_ok 21
else
  result_not_ok 21 "the PR1-era override is not voided (${legacy_override_rows:-0} voided rows)"
fi

# ---------------------------------------------------------------------------
# 22 - the raise that the PR1-era override used to allow is REFUSED
# ---------------------------------------------------------------------------
legacy_before="$(query "select load_value_zar from public.loads where id = '${LEGACY_OVERRIDE_LOAD_ID}';")"
run_as "$OPERATIONS_ID" "update public.loads set load_value_zar = 9000000.00 where id = '${LEGACY_OVERRIDE_LOAD_ID}';"
legacy_status=$?
legacy_error="$(server_error "$RUN_OUTPUT")"
legacy_after="$(query "select load_value_zar from public.loads where id = '${LEGACY_OVERRIDE_LOAD_ID}';")"

if [ "$legacy_status" -ne 0 ] && [ -n "$legacy_before" ] && [ "$legacy_before" = "$legacy_after" ]; then
  result_ok 22
else
  if [ "$legacy_status" -eq 0 ]; then
    reason="the raise that the voided PR1-era override used to allow was NOT refused"
  else
    reason="the raise that the voided PR1-era override used to allow was refused: ${legacy_error:-no message of the server}"
  fi
  if [ -n "$legacy_before" ] && [ "$legacy_before" != "$legacy_after" ]; then
    reason="$reason and the value of the load changed (${legacy_before} -> ${legacy_after:-none})"
  fi
  result_not_ok 22 "$reason"
fi

# ---------------------------------------------------------------------------
# 23 - a FRESH grant after the upgrade is stored (the management grants a new
# override when one is still needed)
# ---------------------------------------------------------------------------
run_as "$MANAGEMENT_ID" "insert into public.git_overrides
                           (leg_id, reason, granted_vehicle_id, granted_value_zar, granted_delivery_date)
                         values ('${LEGACY_OVERRIDE_LEG_ID}',
                                 'A reason long enough for the override rule',
                                 '${LEGACY_OVERRIDE_VEHICLE_ID}', 9000000.00, current_date + 21);"
fresh_status=$?
fresh_error="$(server_error "$RUN_OUTPUT")"
fresh_rows="$(query "select count(*) from public.git_overrides
                      where leg_id = '${LEGACY_OVERRIDE_LEG_ID}'
                        and voided_at is null
                        and granted_value_zar = 9000000.00
                        and granted_vehicle_id = '${LEGACY_OVERRIDE_VEHICLE_ID}';")"

if [ "$fresh_status" -eq 0 ] && [ "$fresh_rows" = "1" ]; then
  result_ok 23
else
  reason="the fresh grant after the upgrade is not stored (${fresh_rows:-0} rows)"
  if [ "$fresh_status" -ne 0 ]; then
    reason="$reason: the grant was refused: ${fresh_error:-no message of the server}"
  fi
  result_not_ok 23 "$reason"
fi

# ---------------------------------------------------------------------------
# 24 - the raise of the load of the PR1-era override passes with the FRESH
# grant
# ---------------------------------------------------------------------------
run_as "$OPERATIONS_ID" "update public.loads set load_value_zar = 9000000.00 where id = '${LEGACY_OVERRIDE_LOAD_ID}';"
fresh_raise_status=$?
fresh_raise_error="$(server_error "$RUN_OUTPUT")"
fresh_value="$(query "select load_value_zar from public.loads where id = '${LEGACY_OVERRIDE_LOAD_ID}';")"

if [ "$fresh_raise_status" -eq 0 ] && [ "$fresh_value" = "9000000.00" ]; then
  result_ok 24
else
  reason="the raise with the fresh grant did not pass (the value is ${fresh_value:-none})"
  if [ "$fresh_raise_status" -ne 0 ]; then
    reason="$reason: the raise was refused: ${fresh_raise_error:-no message of the server}"
  fi
  result_not_ok 24 "$reason"
fi

# ---------------------------------------------------------------------------
# 25 - 32 - THE STAGED UPGRADE OF THE REVIEW ROUND 5 (P3R5-U*)
#
# The state of the REVIEW ROUND 3 (the nine migrations of PR1 and PR2 and the
# eleven migrations 100000-101000) with a round-3 NAMED grant on an ACTIVE
# load over the cover, and then ONLY the migrations 101100 (the voiding of the
# overrides) and 101200 (the delivery of a leg runs the GIT check).
#
# THE ROOT CAUSE: a close of a load with an UNCHANGED value does not re-run
# the GIT check, so a load that was activated under an override that was
# VOIDED by the upgrade could still be delivered over its cover (Dennis, S3,
# upgrade-from-r3-active).  THE FIX: the delivery of a leg runs the GIT check,
# so the delivery is refused until the management grants a FRESH override.
#
# The second database of this script is built here and it is dropped by the
# cleanup of the script - the database of the runner is never touched.
# ---------------------------------------------------------------------------
PSQL_R5=(psql -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -X -q -v ON_ERROR_STOP=1)

# query_r5 <sql> - the single value of the query on the second database
query_r5() {
  "${PSQL_R5[@]}" -d "$SCRATCH_DB_R5" -At -c "$1" 2>/dev/null | head -n 1
}

# run_as_r5 <uid> <sql> - the sql in ONE session with the claims of the user
run_as_r5() {
  RUN_OUTPUT="$("${PSQL_R5[@]}" -d "$SCRATCH_DB_R5" -c "
select set_config('request.jwt.claims',
                   json_build_object('sub','$1','role','authenticated')::text, true);
select set_config('role','authenticated', true);
$2
" 2>&1)"
  return $?
}

# fail_r5 <reason> - the eight assertions of the staged upgrade are red
fail_r5() {
  local i
  for (( i=25; i<=32; i++ )); do
    result_not_ok "$i" "$1"
  done
  exit 1
}

dropdb --if-exists --force --maintenance-db postgres \
       -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" "$SCRATCH_DB_R5" >/dev/null 2>&1

if ! createdb --maintenance-db postgres \
              -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" "$SCRATCH_DB_R5" >/dev/null 2>&1; then
  fail_r5 "the scratch database $SCRATCH_DB_R5 could not be created"
fi

for stub in 'supabase/local/00_supabase_stub.sql' 'supabase/local/01_storage_stub.sql'; do
  if ! "${PSQL_R5[@]}" -d "$SCRATCH_DB_R5" -f "$stub" >/dev/null 2>&1; then
    fail_r5 "the local stub $stub failed on $SCRATCH_DB_R5"
  fi
done

for m in "${PR12_MIGRATIONS[@]}"; do
  if ! "${PSQL_R5[@]}" -d "$SCRATCH_DB_R5" -f "$MIGRATIONS_DIR/$m" >/dev/null 2>&1; then
    fail_r5 "the migration $m failed on $SCRATCH_DB_R5"
  fi
done

if ! "${PSQL_R5[@]}" -d "$SCRATCH_DB_R5" -f 'tests/seed.sql' >/dev/null 2>&1; then
  fail_r5 "the seed tests/seed.sql failed on $SCRATCH_DB_R5"
fi

for m in "${R3_MIGRATIONS[@]}"; do
  if ! "${PSQL_R5[@]}" -d "$SCRATCH_DB_R5" -f "$MIGRATIONS_DIR/$m" >/dev/null 2>&1; then
    fail_r5 "the migration $m of the state of the round 3 failed on $SCRATCH_DB_R5"
  fi
done

# the fixture of the state of the round 3: a truck with a valid policy and TWO
# ACTIVE loads over the cover, each of them activated under a round-3 NAMED
# grant (the grant names the truck, the value and the day)
r5_fixture_sql="-- the fixture of the staged upgrade
insert into public.transporters (id, name, sage_code, sage_name, status)
values ('${R5_TRANSPORTER_ID}', 'Test Upgrade Round 3', 'TR-UPG-11',
        'Test Upgrade Round 3', 'draft')
on conflict (id) do nothing;

insert into public.transporter_vehicles
  (id, transporter_id, registration, git_policy_number, git_insurer,
   git_cover_limit_zar, git_expiry, driver_licence_expiry)
values ('${R5_VEHICLE_ID}', '${R5_TRANSPORTER_ID}', 'TEST-UPG-11', 'GIT-UPG-011',
        'Test Insurer', 500000.00, current_date + 3650, current_date + 900)
on conflict (id) do nothing;

insert into public.loads (id, kind, customer_id, load_value_zar, notes)
values ('${R5_LOAD_ID}', 'LC', '${CUSTOMER_ID}', 100000.00,
        'staged upgrade fixture - the delivery'),
       ('${R5_CANCEL_LOAD_ID}', 'LC', '${CUSTOMER_ID}', 100000.00,
        'staged upgrade fixture - the cancel')
on conflict (id) do nothing;

insert into public.legs (id, load_id, seq, transporter_id, vehicle_id,
                         delivery_date, status)
values ('${R5_LEG_ID}', '${R5_LOAD_ID}', 1, '${R5_TRANSPORTER_ID}',
        '${R5_VEHICLE_ID}', ${R5_DELIVERY_DATE_SQL}, 'planned'),
       ('${R5_CANCEL_LEG_ID}', '${R5_CANCEL_LOAD_ID}', 1, '${R5_TRANSPORTER_ID}',
        '${R5_VEHICLE_ID}', ${R5_DELIVERY_DATE_SQL}, 'planned')
on conflict (id) do nothing;

-- the round-3 NAMED grants: they name the truck, the value and the day
insert into public.git_overrides
  (leg_id, reason, granted_vehicle_id, granted_value_zar, granted_delivery_date)
values ('${R5_LEG_ID}',
        'A reason long enough for the override rule',
        '${R5_VEHICLE_ID}', 9000000.00, ${R5_DELIVERY_DATE_SQL}),
       ('${R5_CANCEL_LEG_ID}',
        'A reason long enough for the override rule',
        '${R5_VEHICLE_ID}', 9000000.00, ${R5_DELIVERY_DATE_SQL})
on conflict do nothing;

-- both loads are raised over the cover UNDER their grant and ACTIVE (the
-- value of 9 000 000 is over the cover of the truck - the grant is the only
-- way in)
update public.loads set load_value_zar = 9000000.00 where id = '${R5_LOAD_ID}';
update public.loads set load_value_zar = 9000000.00 where id = '${R5_CANCEL_LOAD_ID}';
update public.loads set status = 'active' where id = '${R5_LOAD_ID}';
update public.loads set status = 'active' where id = '${R5_CANCEL_LOAD_ID}';
"

if ! "${PSQL_R5[@]}" -d "$SCRATCH_DB_R5" -c "$r5_fixture_sql" >/dev/null 2>&1; then
  fail_r5 "the fixture of the staged upgrade could not be written"
fi

# the two loads really are active over the cover, with their grants
r5_active="$(query_r5 "select count(*) from public.loads
                        where id in ('${R5_LOAD_ID}', '${R5_CANCEL_LOAD_ID}')
                          and status = 'active'
                          and load_value_zar = 9000000.00;")"
r5_grants="$(query_r5 "select count(*) from public.git_overrides
                        where leg_id in ('${R5_LEG_ID}', '${R5_CANCEL_LEG_ID}')
                          and granted_vehicle_id = '${R5_VEHICLE_ID}'
                          and granted_value_zar = 9000000.00;")"
if [ "$r5_active" != "2" ] || [ "$r5_grants" != "2" ]; then
  fail_r5 "the state of the round 3 could not be built (${r5_active:-0}/2 active loads, ${r5_grants:-0}/2 grants)"
fi

# --- the upgrade WITH the two migrations of the rounds 4 and 5 -------------
for m in "${R4_R5_MIGRATIONS[@]}"; do
  if [ ! -f "$MIGRATIONS_DIR/$m" ]; then
    fail_r5 "the migration $MIGRATIONS_DIR/$m is missing"
  fi
  if ! "${PSQL_R5[@]}" -d "$SCRATCH_DB_R5" -f "$MIGRATIONS_DIR/$m" >/dev/null 2>&1; then
    fail_r5 "the migration $m failed on $SCRATCH_DB_R5"
  fi
done

# ---------------------------------------------------------------------------
# 25 - the round-3 grant of the active load over the cover is VOIDED
# ---------------------------------------------------------------------------
r5_voided="$(query_r5 "select count(*) from public.git_overrides
                        where leg_id = '${R5_LEG_ID}'
                          and voided_at is not null
                          and voided_reason is not null;")"
if [ "$r5_voided" = "1" ]; then
  result_ok 25
else
  result_not_ok 25 "the round-3 grant is not voided (${r5_voided:-0} voided rows)"
fi

# ---------------------------------------------------------------------------
# 26 - the delivery of the active load over the cover is REFUSED
#
# The value of the load did not change, so the check of the value does not
# run - the delivery of the leg runs it (the fix of the review round 5).
# ---------------------------------------------------------------------------
run_as_r5 "$OPERATIONS_ID" "update public.loads set status = 'delivered' where id = '${R5_LOAD_ID}';"
r5_deliver_status=$?
r5_deliver_error="$(server_error "$RUN_OUTPUT")"

if [ "$r5_deliver_status" -ne 0 ] \
   && printf '%s\n' "$r5_deliver_error" | grep -q 'GIT: load value exceeds cover'; then
  result_ok 26
else
  result_not_ok 26 "the delivery of the active load over the cover was NOT refused with the message of the cover (${r5_deliver_error:-no message of the server})"
fi

# ---------------------------------------------------------------------------
# 27 - the load over the cover is STILL ACTIVE
# ---------------------------------------------------------------------------
r5_still_active="$(query_r5 "select count(*) from public.loads
                             where id = '${R5_LOAD_ID}'
                               and status = 'active';")"
if [ "$r5_still_active" = "1" ]; then
  result_ok 27
else
  reason="the load over the cover is not active any more (${r5_still_active:-0}/1)"
  if [ "$r5_deliver_status" -eq 0 ]; then
    reason="$reason: the delivery was not refused"
  else
    reason="$reason: the delivery was refused: ${r5_deliver_error:-no message of the server}"
  fi
  result_not_ok 27 "$reason"
fi

# ---------------------------------------------------------------------------
# 28 - a FRESH grant after the upgrade is stored
# ---------------------------------------------------------------------------
run_as_r5 "$MANAGEMENT_ID" "insert into public.git_overrides
                             (leg_id, reason, granted_vehicle_id, granted_value_zar, granted_delivery_date)
                           values ('${R5_LEG_ID}',
                                   'A fresh reason long enough for the override rule',
                                   '${R5_VEHICLE_ID}', 9000000.00, ${R5_DELIVERY_DATE_SQL});"
r5_fresh_status=$?
r5_fresh_error="$(server_error "$RUN_OUTPUT")"
r5_fresh_rows="$(query_r5 "select count(*) from public.git_overrides
                            where leg_id = '${R5_LEG_ID}'
                              and voided_at is null
                              and granted_vehicle_id = '${R5_VEHICLE_ID}'
                              and granted_value_zar = 9000000.00;")"

if [ "$r5_fresh_status" -eq 0 ] && [ "$r5_fresh_rows" = "1" ]; then
  result_ok 28
else
  reason="the fresh grant after the upgrade is not stored (${r5_fresh_rows:-0} rows)"
  if [ "$r5_fresh_status" -ne 0 ]; then
    reason="$reason: the grant was refused: ${r5_fresh_error:-no message of the server}"
  fi
  result_not_ok 28 "$reason"
fi

# ---------------------------------------------------------------------------
# 29 - the delivery of the load over the cover PASSES with the fresh grant
# ---------------------------------------------------------------------------
run_as_r5 "$OPERATIONS_ID" "update public.loads set status = 'delivered' where id = '${R5_LOAD_ID}';"
r5_deliver2_status=$?
r5_deliver2_error="$(server_error "$RUN_OUTPUT")"
r5_delivered="$(query_r5 "select count(*) from public.loads
                           where id = '${R5_LOAD_ID}' and status = 'delivered';")"

if [ "$r5_deliver2_status" -eq 0 ] && [ "$r5_delivered" = "1" ]; then
  result_ok 29
else
  reason="the delivery with the fresh grant did not pass (the load is ${r5_delivered:-none})"
  if [ "$r5_deliver2_status" -ne 0 ]; then
    reason="$reason: the delivery was refused: ${r5_deliver2_error:-no message of the server}"
  fi
  result_not_ok 29 "$reason"
fi

# ---------------------------------------------------------------------------
# 30 - the snapshot of the leg of the load over the cover is the cover of its
# truck (the delivery takes the server owned snapshot)
# ---------------------------------------------------------------------------
r5_snapshot="$(query_r5 "select count(*) from public.legs
                          where id = '${R5_LEG_ID}'
                            and status = 'delivered'
                            and git_snapshot_policy_number = 'GIT-UPG-011'
                            and git_snapshot_cover_limit_zar = 500000.00;")"
if [ "$r5_snapshot" = "1" ]; then
  result_ok 30
else
  result_not_ok 30 "the snapshot of the leg of the load over the cover is not the cover of its truck (${r5_snapshot:-0}/1)"
fi

# ---------------------------------------------------------------------------
# 31 - the plain cancel of the SECOND load over the cover WORKS
#
# The grant of that load is voided as well, but a cancellation is never
# blocked.
# ---------------------------------------------------------------------------
run_as_r5 "$OPERATIONS_ID" "update public.loads set status = 'cancelled' where id = '${R5_CANCEL_LOAD_ID}';"
r5_cancel_status=$?
r5_cancel_error="$(server_error "$RUN_OUTPUT")"

if [ "$r5_cancel_status" -eq 0 ]; then
  result_ok 31
else
  reason="the plain cancel of the second load over the cover was refused: ${r5_cancel_error:-no message of the server}"
  result_not_ok 31 "$reason"
fi

# ---------------------------------------------------------------------------
# 32 - the second load over the cover IS cancelled
# ---------------------------------------------------------------------------
r5_cancelled="$(query_r5 "select count(*) from public.loads
                           where id = '${R5_CANCEL_LOAD_ID}' and status = 'cancelled';")"
if [ "$r5_cancelled" = "1" ]; then
  result_ok 32
else
  reason="the second load over the cover is not cancelled (${r5_cancelled:-0}/1)"
  if [ "$r5_cancel_status" -ne 0 ]; then
    reason="$reason: the cancel was refused: ${r5_cancel_error:-no message of the server}"
  fi
  result_not_ok 32 "$reason"
fi

# ---------------------------------------------------------------------------
# 33 - 36 - THE UPGRADE OF THE REVIEW ROUND 7 (P3R7-U*)
#
# The main-era rows that the invariant of the round 6 locked: a load that
# holds a DELIVERED leg WITHOUT a truck and a truck whose policy number is
# BLANK.  The plain cancel and the notes edit have to work after the upgrade
# and the raise has to be refused (the leg has no truck and no cover at all).
# ---------------------------------------------------------------------------

# 33 - the plain cancel of the main-era load with a delivered truckless leg
run_as "$OPERATIONS_ID" "update public.loads set status = 'cancelled' where id = '${R7_LEGACY_LOAD_ID}';"
r7_cancel_status=$?
r7_cancel_error="$(server_error "$RUN_OUTPUT")"
r7_cancelled="$(query "select count(*) from public.loads
                         where id = '${R7_LEGACY_LOAD_ID}' and status = 'cancelled';")"
if [ "$r7_cancel_status" -eq 0 ] && [ "$r7_cancelled" = "1" ]; then
  result_ok 33
else
  result_not_ok 33 "the plain cancel of the main-era load with a delivered truckless leg was refused: ${r7_cancel_error:-no message of the server}"
fi

# 34 - the notes edit of the main-era load with a delivered truckless leg
run_as "$OPERATIONS_ID" "update public.loads set notes = 'the notes edit after the upgrade' where id = '${R7_LEGACY_LOAD2_ID}';"
r7_notes_status=$?
r7_notes_error="$(server_error "$RUN_OUTPUT")"
r7_notes="$(query "select count(*) from public.loads
                      where id = '${R7_LEGACY_LOAD2_ID}'
                        and notes = 'the notes edit after the upgrade';")"
if [ "$r7_notes_status" -eq 0 ] && [ "$r7_notes" = "1" ]; then
  result_ok 34
else
  result_not_ok 34 "the notes edit of the main-era load with a delivered truckless leg was refused: ${r7_notes_error:-no message of the server}"
fi

# 35 - the raise of that load is refused (the leg has no truck and no cover)
run_as "$MANAGEMENT_ID" "update public.loads set load_value_zar = 900000.00 where id = '${R7_LEGACY_LOAD2_ID}';"
r7_raise_status=$?
r7_raise_error="$(server_error "$RUN_OUTPUT")"
r7_value="$(query "select load_value_zar from public.loads where id = '${R7_LEGACY_LOAD2_ID}';")"
if [ "$r7_raise_status" -ne 0 ] && [ "$r7_value" = "100000.00" ]; then
  result_ok 35
else
  result_not_ok 35 "the raise of the main-era load with a delivered truckless leg was NOT refused (the value is ${r7_value:-none}: ${r7_raise_error:-no message of the server})"
fi

# 36 - the blank policy number of the main-era truck is stored as MISSING
r7_blank="$(query "select count(*) from public.transporter_vehicles
                      where id = '${R7_BLANK_VEHICLE_ID}'
                        and git_policy_number is null;")"
if [ "$r7_blank" = "1" ]; then
  result_ok 36
else
  result_not_ok 36 "the blank policy number of the main-era truck is still stored as it was (${r7_blank:-0}/1 stored as NULL)"
fi

# ---------------------------------------------------------------------------
# 37 - THE UPGRADE OF THE REVIEW ROUND 8 (P3R8-U*)
#
# A main-era truck whose policy number is a HANGUL FILLER (U+3164): a
# character that is neither whitespace nor invisible, so it survived the
# cleanup of the round 7.  A policy number that holds no ASCII letter and no
# ASCII digit is no policy number at all: it is stored as MISSING.
# ---------------------------------------------------------------------------
r8_filler="$(query "select count(*) from public.transporter_vehicles
                       where id = '${R8_FILLER_VEHICLE_ID}'
                         and git_policy_number is null;")"
if [ "$r8_filler" = "1" ]; then
  result_ok 37
else
  result_not_ok 37 "the filler policy number of the main-era truck is still stored as it was (${r8_filler:-0}/1 stored as NULL)"
fi

# ---------------------------------------------------------------------------
# 38 - 45 - THE FORCED LEGACY SNAPSHOTS (CL6-U* and CL7-U*)
#
# The audit of the delivered legs of the migration that comes after the last
# migration of main has to name the forced fixtures in its NOTICE - the
# filler, the fullwidth and the punctuation snapshot (CL6) and the expired,
# the undated, the NaN, the negative and the missing cover (CL7).
#
# On main there is NO migration after the last migration of main: the NOTICE
# does not exist yet and every assertion of this block is red.
# ---------------------------------------------------------------------------
c1_check_notice() {
  local idx="$1" id="$2" what="$3"
  if [ "$(notice_names "$id")" = "1" ]; then
    result_ok "$idx"
  else
    result_not_ok "$idx" "the NOTICE of the migration does not name the leg with the $what (the captured output of the migrations is empty or does not name the id)"
  fi
}

c1_check_notice 38 "$C1_FILLER_LEG"    'Hangul filler snapshot'
c1_check_notice 39 "$C1_FULLWIDTH_LEG" 'fullwidth snapshot'
c1_check_notice 40 "$C1_PUNCT_LEG"     'punctuation snapshot'
c1_check_notice 41 "$C1_EXPIRED_LEG"   'snapshot that expires before the delivery'
c1_check_notice 42 "$C1_NODATE_LEG"    'delivery without a day'
c1_check_notice 43 "$C1_NAN_LEG"       'NaN cover'
c1_check_notice 44 "$C1_NEG_LEG"       'negative cover'
c1_check_notice 45 "$C1_INF_LEG"       'snapshot without a cover'

# ---------------------------------------------------------------------------
# 46 - 47 - THE LEGACY MONEY (M-U*)
#
# The override of the legacy fixture was written with a granted value of
# 1.00499 and a granted cover of 2.675 - the columns were plain numeric, so
# the database kept every decimal.  The migration of the clean-up has to round
# them by the rule of Herman: only the THIRD decimal decides, so 1.00499 is
# 1.00 and 2.675 is 2.68.
# ---------------------------------------------------------------------------
m_u1="$(query "select granted_value_zar::text from public.git_overrides
                 where id = '${C1_MONEY_OVERRIDE}';")"
if [ "$m_u1" = "1.00" ]; then
  result_ok 46
else
  result_not_ok 46 "the granted value of the legacy override is '${m_u1:-gone}' and not 1.00"
fi

m_u2="$(query "select granted_cover_limit_zar::text from public.git_overrides
                 where id = '${C1_MONEY_OVERRIDE}';")"
if [ "$m_u2" = "2.68" ]; then
  result_ok 47
else
  result_not_ok 47 "the granted cover of the legacy override is '${m_u2:-gone}' and not 2.68"
fi

# ---------------------------------------------------------------------------
# 48 - 52 - THE NO-NEGATIVES OF THE TWO COPIED COLUMNS (CL8-U*)
#
# The two columns that are COPIES of a checked money column (the snapshot of
# a leg and the granted cover of an override) carry a rule of the no-negatives
# NOW - and the rule has to be safe for the UPGRADE:
#
#   * the migration APPLIES even though the forced legacy snapshot of this
#     database carries a negative cover (the rule is added NOT VALID);
#   * the check stays NOT VALID there - every NEW write is checked all the
#     same, and the NOTICE names the rows that break it;
#   * the check of the granted cover has NO row that breaks it, so it is
#     VALIDATED;
#   * the CLEAN upgrade (the third database of this script: main and then the
#     migration of the clean-up, without a legacy row that breaks the rule)
#     ends with BOTH checks VALIDATED - exactly as a fresh install.
# ---------------------------------------------------------------------------

# 48 - the migration applied and the check of the snapshot is in the catalog
c1_neg_check="$(query "select count(*) from pg_constraint
                         where conrelid = 'public.legs'::regclass
                           and conname = 'legs_git_snapshot_cover_limit_zar_check'
                           and contype = 'c';")"
if [ "$c1_neg_check" = "1" ]; then
  result_ok 48
else
  result_not_ok 48 "the check of the snapshot of the leg is not in the catalog of the upgraded database (${c1_neg_check:-0}/1)"
fi

# 49 - the check of the snapshot is NOT VALID: the legacy leg with the
# negative cover breaks it and the check stays NOT VALID
c1_neg_validated="$(query "select convalidated from pg_constraint
                             where conrelid = 'public.legs'::regclass
                               and conname = 'legs_git_snapshot_cover_limit_zar_check';")"
if [ "$c1_neg_validated" = "f" ]; then
  result_ok 49
else
  result_not_ok 49 "the check of the snapshot of the leg is '${c1_neg_validated:-gone}' - it has to stay NOT VALID (the legacy leg breaks it)"
fi

# 50 - the NOTICE of the migration names the check AND the legacy leg that
# breaks it (the NOTICE of the audit of the delivered legs names the leg
# alone, so the id on its own would prove nothing)
if [ "$(notice_names_both 'legs_git_snapshot_cover_limit_zar_check' "$C1_NEG_LEG")" = "1" ]; then
  result_ok 50
else
  result_not_ok 50 "the NOTICE of the migration does not name the check and the legacy leg with the negative cover"
fi

# 51 - the check of the granted cover has NO row that breaks it, so it is
# VALIDATED
c1_over_validated="$(query "select convalidated from pg_constraint
                             where conrelid = 'public.git_overrides'::regclass
                               and conname = 'git_overrides_granted_cover_limit_zar_check';")"
if [ "$c1_over_validated" = "t" ]; then
  result_ok 51
else
  result_not_ok 51 "the check of the granted cover is '${c1_over_validated:-gone}' - it has to be VALIDATED (no row breaks it)"
fi

# ---------------------------------------------------------------------------
# 52 - THE CLEAN UPGRADE (the third database of this script)
#
# The route of the clean upgrade: the nine migrations of PR1 and PR2, the
# seed of the suite, the migrations of main and then the migrations that come
# after the last migration of main (the clean-up PR 1) - and NO legacy row
# that breaks the new rule of the no-negatives.
#
# Both new checks have to end VALIDATED - the same state as a fresh install
# (and the schema of the two databases is the same: the difference of the two
# pg_dump -s dumps is empty).
# ---------------------------------------------------------------------------
PSQL_CLEAN=(psql -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -X -q -v ON_ERROR_STOP=1)

apply_file_clean() {
  local out=''
  if out="$("${PSQL_CLEAN[@]}" -d "$SCRATCH_DB_CLEAN" -f "$1" 2>&1)"; then
    return 0
  fi
  LAST_ERROR="$(printf '%s\n' "$out" | grep -m1 -i 'error' | tr -d '\r\n' | cut -c1-160)"
  [ -n "$LAST_ERROR" ] || LAST_ERROR="the file $1 failed"
  return 1
}

query_clean() {
  "${PSQL_CLEAN[@]}" -d "$SCRATCH_DB_CLEAN" -At -c "$1" 2>/dev/null | head -n 1
}

dropdb --if-exists --force --maintenance-db postgres \
       -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" "$SCRATCH_DB_CLEAN" >/dev/null 2>&1

if ! createdb --maintenance-db postgres \
              -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" "$SCRATCH_DB_CLEAN" >/dev/null 2>&1; then
  fail_all "the scratch database $SCRATCH_DB_CLEAN could not be created"
fi

for stub in 'supabase/local/00_supabase_stub.sql' 'supabase/local/01_storage_stub.sql'; do
  if ! apply_file_clean "$stub"; then
    fail_all "the local stub $stub failed on $SCRATCH_DB_CLEAN: $LAST_ERROR"
  fi
done

# the nine migrations of PR1 and PR2 and the seed of the suite - the same
# route as the upgrade above
for m in "${PR12_MIGRATIONS[@]}"; do
  if ! apply_file_clean "$MIGRATIONS_DIR/$m"; then
    fail_all "the migration $m failed on $SCRATCH_DB_CLEAN: $LAST_ERROR"
  fi
done

if ! apply_file_clean 'tests/seed.sql'; then
  fail_all "the seed tests/seed.sql failed on $SCRATCH_DB_CLEAN: $LAST_ERROR"
fi

# the migrations of main
for m in "${PR3_MIGRATIONS[@]}"; do
  if ! apply_file_clean "$MIGRATIONS_DIR/$m"; then
    fail_all "the migration $m failed on $SCRATCH_DB_CLEAN: $LAST_ERROR"
  fi
  if [ "$m" = "$LAST_MAIN_MIGRATION" ]; then
    break
  fi
done

# and then EVERY migration that comes after the last migration of main (the
# clean-up PR 1 and the ones that come after it)
for m in "${PR3_MIGRATIONS[@]}"; do
  if [[ "$m" > "$LAST_MAIN_MIGRATION" ]]; then
    if ! apply_file_clean "$MIGRATIONS_DIR/$m"; then
      fail_all "the migration $m failed on $SCRATCH_DB_CLEAN: $LAST_ERROR"
    fi
  fi
done

c1_clean_validated="$(query_clean "select count(*) from pg_constraint
                                    where conname in ('legs_git_snapshot_cover_limit_zar_check',
                                                      'git_overrides_granted_cover_limit_zar_check')
                                      and contype = 'c'
                                      and convalidated;")"
if [ "$c1_clean_validated" = "2" ]; then
  result_ok 52
else
  result_not_ok 52 "the clean upgrade ends with ${c1_clean_validated:-0}/2 VALIDATED checks - they have to be VALIDATED (no row breaks them)"
fi

# ---------------------------------------------------------------------------
# 53 - 55 - THE UPGRADE OF BE-1 (the operational load fields, the leg
#            addresses, the drivers and the milestones)
#
# BE-1 adds the seven columns of the loads, the three columns of the legs and
# the new table of the milestones.  The upgrade has to be as safe as a fresh
# install:
#   BE1-U1 - the LEGACY upgrade and the CLEAN upgrade have the same names and
#            the same types of the columns of BE-1 (the fresh path) - the
#            same columns, with the same types, on the same tables.  (The
#            fresh install itself is the assertion BE1-U4: the two dumps of
#            the two databases have to be the same.);
#   BE1-U2 - the legs that were DELIVERED and CANCELLED before BE-1 refuse a
#            milestone: a milestone locks with its parent, and the parents of
#            the upgrade are closed history;
#   BE1-U3 - an OPEN DRAFT of the upgrade uses the new columns and the
#            timeline of the milestones exactly like a fresh database.
#
# The ids of the fixtures (the seed of the suite - the open draft of the
# upgrade):
#   10000000-0000-4000-8000-000000000001  the open draft load of the seed
#   20000000-0000-4000-8000-000000000001  its open leg
#   20000000-0000-4000-8000-0000000000e1  the leg that was delivered before PR3
#   20000000-0000-4000-8000-0000000000e3  the leg that was cancelled before PR3
#   30000000-0000-4000-8000-0000000000d1  the milestone of the delivered leg
#   30000000-0000-4000-8000-0000000000d2  the milestone of the cancelled leg
#   30000000-0000-4000-8000-0000000000d3  the milestone of the open draft
# ---------------------------------------------------------------------------

# the catalog of BE-1: the seven columns of the loads, the three columns of
# the legs and the whole table of the milestones
BE1_CATALOG_SQL="select coalesce(string_agg(table_name || '.' || column_name || ':' || data_type, ',' order by table_name, column_name), '')
                   from information_schema.columns
                  where table_schema = 'public'
                    and ((table_name = 'loads'
                          and column_name in ('customer_reference','customer_request_details','commercial_requirements','depot','controller','loadcon_sent_to_transporter_at','loadcon_sent_to_customer_at'))
                      or (table_name = 'legs'
                          and column_name in ('loading_address','offloading_address','driver_id'))
                      or (table_name = 'leg_milestones'))"

be1_upgraded_catalog="$(query "$BE1_CATALOG_SQL")"
be1_clean_catalog="$(query_clean "$BE1_CATALOG_SQL")"

if [ -n "$be1_upgraded_catalog" ] && [ "$be1_upgraded_catalog" = "$be1_clean_catalog" ]; then
  result_ok 53
else
  result_not_ok 53 "the columns of BE-1 of the legacy upgrade are [${be1_upgraded_catalog:-gone}] and the columns of BE-1 of the clean upgrade are [${be1_clean_catalog:-gone}] - they have to be the same"
fi

# a MISSING object is NOT a refusal: the statement never reached the rule
# under test
be1_refused() {
  case "$1" in
    *"does not exist"*)                                  printf '0' ;;
    *"undefined_table"*|*"undefined_column"*|*"undefined_function"*) printf '0' ;;
    *ERROR*)                                             printf '1' ;;
    *)                                                   printf '0' ;;
  esac
}

# the milestone on the leg that was delivered before PR3
run_as "${OPERATIONS_ID}" "insert into public.leg_milestones (id, leg_id, milestone_type, occurred_at)
  values ('30000000-0000-4000-8000-0000000000d1', '${LEG_WITH_VEHICLE}', 'offloaded', now());" || true
be1_u2_delivered="$(be1_refused "${RUN_OUTPUT}")"

# the milestone on the leg that was cancelled before PR3
run_as "${OPERATIONS_ID}" "insert into public.leg_milestones (id, leg_id, milestone_type, occurred_at)
  values ('30000000-0000-4000-8000-0000000000d2', '${CANCELLED_LEG_WITH_VEHICLE}', 'offloaded', now());" || true
be1_u2_cancelled="$(be1_refused "${RUN_OUTPUT}")"

be1_u2_stored="$(query "select count(*) from public.leg_milestones
                         where id in ('30000000-0000-4000-8000-0000000000d1',
                                      '30000000-0000-4000-8000-0000000000d2');")"

if [ "$be1_u2_delivered" = "1" ] && [ "$be1_u2_cancelled" = "1" ] && [ "$be1_u2_stored" = "0" ]; then
  result_ok 54
else
  result_not_ok 54 "the delivered leg refused [${be1_u2_delivered:-unknown}] and the cancelled leg refused [${be1_u2_cancelled:-unknown}] and the stored milestones are [${be1_u2_stored:-not countable}] - the two has to be refused and none may be stored"
fi

# the open draft of the upgrade: the new columns of the load and the timeline
# of the milestones
run_as "${OPERATIONS_ID}" "update public.loads
    set customer_reference = 'BE1-UPGRADED',
        depot = 'Depot Upgraded',
        controller = 'Controller Upgraded',
        loadcon_sent_to_transporter_at = '2026-11-23 09:00:00+02'
  where id = '10000000-0000-4000-8000-000000000001';" || true
be1_u3_load="$(query "select count(*) from public.loads
                       where id = '10000000-0000-4000-8000-000000000001'
                         and customer_reference = 'BE1-UPGRADED'
                         and depot = 'Depot Upgraded'
                         and controller = 'Controller Upgraded'
                         and loadcon_sent_to_transporter_at = '2026-11-23 09:00:00+02'::timestamptz;")"

run_as "${OPERATIONS_ID}" "insert into public.leg_milestones (id, leg_id, milestone_type, occurred_at, comment)
  values ('30000000-0000-4000-8000-0000000000d3', '20000000-0000-4000-8000-000000000001',
          'loading', now(), 'the timeline of the upgraded draft');" || true
be1_u3_milestone="$(query "select count(*) from public.leg_milestones
                            where id = '30000000-0000-4000-8000-0000000000d3'
                              and milestone_type = 'loading'
                              and comment = 'the timeline of the upgraded draft';")"

if [ "$be1_u3_load" = "1" ] && [ "$be1_u3_milestone" = "1" ]; then
  result_ok 55
else
  result_not_ok 55 "the new columns of the open draft are [${be1_u3_load:-not countable}] (1 is expected) and the milestone is [${be1_u3_milestone:-not countable}] (1 is expected) - both of them have to be stored"
fi

# ---------------------------------------------------------------------------
# 56 - 61 - THE ATOMIC ABORT OF THE CLEAN-UP ON AN OUT-OF-RANGE OVERRIDE
#
# THE ROOT CAUSE
#   The migration of the clean-up converts the two money columns of an
#   override with private.round_zar() and it adds the check of the two
#   decimals to them:
#
#     git_overrides_granted_value_zar_2dp
#     git_overrides_granted_cover_limit_zar_2dp
#
#   The check holds the amount to the range of the column of before
#   (abs(v) < 1e12) and it refuses an Infinity.  The migration is ONE
#   transaction, so a check violation ROLLS THE WHOLE MIGRATION BACK: the
#   database is left exactly as it was and the migration exits nonzero.
#
#   The legacy money of the clean-up is a snapshot that was written BEFORE
#   the rule of the rounding existed: the granted value and the granted
#   cover were plain numerics and they kept EVERY decimal - and every
#   amount that is out of the range of the new check.
#
# WHAT EVERY CASE PROVES
#   * the migration EXITS NONZERO;
#   * the error of the server NAMES the check of the two decimals of the
#     column (not some other error);
#   * the value of the legacy row is UNCHANGED;
#   * the SCHEMA is UNCHANGED: the check of the two decimals is not in the
#     catalog and the function of the rounding does not exist - the
#     migration rolled back, it did not half-apply.
#
# THE HARNESS
#   The abort cases need a database of their own - the pre-cleanup1 state
#   of the world, with a legacy override that carries the amount of the
#   case.  The harness builds it, runs the migration of the clean-up on it
#   and reports what happened.
#
#   THE HARNESS IS BUILT AND THE SIX CASES ARE GREEN: the harness of the
#   abort cases is below and every case of M-U3 to M-U8 runs on a database
#   of its own.
# ---------------------------------------------------------------------------

# ---------------------------------------------------------------------------
# THE HARNESS OF THE ABORT CASES
#
#   The abort cases need a database of their own: the state of the world
#   BEFORE the migration of the clean-up, with a legacy override that carries
#   the amount of the case.
#
#   EVERY CASE GETS A FRESH ABORT DATABASE
#     The case runs in a command substitution - a SUBSHELL - and the flag of
#     the database that was built does not leave that subshell.  So every one
#     of the six cases builds the database of the abort cases AGAIN and every
#     one of them starts from the same state of the world.  The database is
#     dropped and built again by the case, and it is dropped at the end of
#     the script.
#
#   THE CASE PROVES FOUR FACTS
#     * the migration EXITS NONZERO;
#     * the error of the server NAMES the check of the two decimals of the
#       column of the case (and not some other error);
#     * the VALUE of the legacy row is unchanged;
#     * the SCHEMA is unchanged: the fingerprint of the catalog before the
#       migration and behind it are the same - the check of the two decimals
#       is not in the catalog and the function of the rounding does not
#       exist, so the migration rolled back and it did not half-apply.
#
#   THE LEGACY ROW OF THE CASE
#     The rule of the no-negatives of the granted VALUE
#     (git_overrides_granted_value_check) refuses an Infinity - so a legacy
#     row that carries one is a row of a database whose check is NOT VALID
#     (the row was written before the rule).  The harness drops the check
#     for that one case and adds it again NOT VALID behind it - the schema
#     of the case is complete, and the check of the two decimals is the one
#     that refuses the row.
# ---------------------------------------------------------------------------

abort_db_built=0
ABORT_BUILD_ERROR=''

# the fingerprint of the catalog of the overrides: the constraints of the
# table, the types of its columns and the existence of the function of the
# rounding (the migration of the clean-up creates it).
abort_fingerprint() {
  "${PSQL[@]}" -d "$SCRATCH_DB_ABORT" -At -c "
    select coalesce((select string_agg(conname || ':' || convalidated::text || ':'
                                       || pg_get_constraintdef(oid), '|' order by conname)
                        from pg_constraint
                       where conrelid = 'public.git_overrides'::regclass), '')
           || '#'
           || coalesce((select string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod),
                                          ',' order by a.attname)
                          from pg_attribute a
                         where a.attrelid = 'public.git_overrides'::regclass
                           and a.attnum > 0 and not a.attisdropped), '')
           || '#'
           || coalesce(to_regprocedure('private.round_zar(numeric)')::text, 'no-round-zar');
  " 2>/dev/null | head -n 1
}

# the value of the legacy row, as text
abort_value() {
  "${PSQL[@]}" -d "$SCRATCH_DB_ABORT" -At -c "
    select coalesce(($1)::text, 'null')
      from public.git_overrides where id = '${ABORT_OVERRIDE_ID}';" 2>/dev/null | head -n 1
}

# abort_apply <file> - the file on the abort database
abort_apply() {
  local out=''
  if out="$("${PSQL[@]}" -d "$SCRATCH_DB_ABORT" -f "$1" 2>&1)"; then
    return 0
  fi
  LAST_ERROR="$(printf '%s\n' "$out" | grep -m1 -i 'error' | tr -d '\r\n' | cut -c1-160)"
  [ -n "$LAST_ERROR" ] || LAST_ERROR="the file $1 failed"
  return 1
}

# abort_build - the database of the abort cases: the stubs, the nine
# migrations of PR1 and PR2, the seed, the migrations of main and the legacy
# override of the cases.
abort_build() {
  local stub m

  abort_db_built=0
  ABORT_BUILD_ERROR=''

  dropdb --if-exists --force --maintenance-db postgres \
         -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" "$SCRATCH_DB_ABORT" >/dev/null 2>&1

  if ! createdb --maintenance-db postgres \
                -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" "$SCRATCH_DB_ABORT" >/dev/null 2>&1; then
    ABORT_BUILD_ERROR="the scratch database $SCRATCH_DB_ABORT could not be created"
    return 1
  fi

  for stub in 'supabase/local/00_supabase_stub.sql' 'supabase/local/01_storage_stub.sql'; do
    if ! abort_apply "$stub"; then
      ABORT_BUILD_ERROR="the local stub $stub failed on $SCRATCH_DB_ABORT: $LAST_ERROR"
      return 1
    fi
  done

  for m in "${PR12_MIGRATIONS[@]}"; do
    if ! abort_apply "$MIGRATIONS_DIR/$m"; then
      ABORT_BUILD_ERROR="the migration $m failed on $SCRATCH_DB_ABORT: $LAST_ERROR"
      return 1
    fi
  done

  if ! abort_apply 'tests/seed.sql'; then
    ABORT_BUILD_ERROR="the seed tests/seed.sql failed on $SCRATCH_DB_ABORT: $LAST_ERROR"
    return 1
  fi

  for m in "${PR3_MIGRATIONS[@]}"; do
    if ! abort_apply "$MIGRATIONS_DIR/$m"; then
      ABORT_BUILD_ERROR="the migration $m failed on $SCRATCH_DB_ABORT: $LAST_ERROR"
      return 1
    fi
    if [ "$m" = "$LAST_MAIN_MIGRATION" ]; then
      break
    fi
  done

  # the fixture of the cases: a transporter, a truck, a load, a leg and the
  # legacy override.  The guard of the table is switched off for the override:
  # the granted cover belongs to the server and a client may never name it.
  if ! "${PSQL[@]}" -d "$SCRATCH_DB_ABORT" -c "
insert into public.transporters (id, name, sage_code, sage_name, status)
values ('${ABORT_TRANSPORTER_ID}', 'Test Abort Transporter', 'TR-ABT',
        'Test Abort Transporter', 'draft')
on conflict (id) do nothing;

insert into public.transporter_vehicles
  (id, transporter_id, registration, git_policy_number, git_insurer,
   git_cover_limit_zar, git_expiry, driver_licence_expiry)
values ('${ABORT_VEHICLE_ID}', '${ABORT_TRANSPORTER_ID}', 'TEST-ABT-01',
        'GIT-ABT-001', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900)
on conflict (id) do nothing;

insert into public.loads (id, kind, status, customer_id, load_value_zar, notes)
values ('${ABORT_LOAD_ID}', 'LC', 'draft', '${CUSTOMER_ID}', 100000.00,
        'abort case fixture')
on conflict (id) do nothing;

insert into public.legs (id, load_id, seq, transporter_id, vehicle_id,
                         delivery_date, status)
values ('${ABORT_LEG_ID}', '${ABORT_LOAD_ID}', 1, '${ABORT_TRANSPORTER_ID}',
        '${ABORT_VEHICLE_ID}', current_date + 30, 'planned')
on conflict (id) do nothing;

alter table public.git_overrides disable trigger git_overrides_trg_granted;

insert into public.git_overrides
  (id, leg_id, reason, granted_value_zar, granted_cover_limit_zar)
values ('${ABORT_OVERRIDE_ID}', '${ABORT_LEG_ID}',
        'A reason long enough for the abort case fixture', 100.00, 100.00)
on conflict (id) do nothing;

alter table public.git_overrides enable trigger git_overrides_trg_granted;
" >/dev/null 2>&1; then
    ABORT_BUILD_ERROR="the fixture of the abort cases could not be written on $SCRATCH_DB_ABORT"
    return 1
  fi

  abort_db_built=1
  return 0
}

# abort_case <column> <amount> <constraint> - the verdict of one abort case:
# 'ok' when the migration aborted the way it has to, the reason of the
# failure otherwise.
#
# EVERY CASE BUILDS THE DATABASE OF THE ABORT CASES AGAIN
#   The case is called in a command substitution - a SUBSHELL - and the flag
#   of the database that was built does not leave that subshell.  The flag is
#   therefore never '1' here and the database of the case is built again by
#   every one of the six cases.  That is what the case needs: every case
#   starts from the same state of the world.
abort_case() {
  local column="$1" amount="$2" constraint="$3"
  local out status error_text
  local before_value after_value before_print after_print
  local relaxed=0

  if [ "$abort_db_built" -ne 1 ]; then
    if ! abort_build; then
      printf '%s' "$ABORT_BUILD_ERROR"
      return 1
    fi
  fi

  # --- 1 - the amount of the case is written into the legacy row -----------
  #
  # The guard of the table is switched off: the granted cover belongs to the
  # server and a client may never name it.
  if ! "${PSQL[@]}" -d "$SCRATCH_DB_ABORT" -c "
alter table public.git_overrides disable trigger git_overrides_trg_granted;
update public.git_overrides set ${column} = ${amount} where id = '${ABORT_OVERRIDE_ID}';
alter table public.git_overrides enable trigger git_overrides_trg_granted;
" >/dev/null 2>&1; then
    # the rule of the no-negatives of the granted VALUE refuses an Infinity:
    # the legacy row of the case is a row of a database whose check is NOT
    # VALID.  The check is dropped for the case and added again behind it.
    if ! "${PSQL[@]}" -d "$SCRATCH_DB_ABORT" -c "
alter table public.git_overrides drop constraint git_overrides_granted_value_check;
" >/dev/null 2>&1; then
      printf 'the amount %s could not be written into the column %s of the legacy row' "$amount" "$column"
      return 1
    fi
    relaxed=1

    if ! "${PSQL[@]}" -d "$SCRATCH_DB_ABORT" -c "
alter table public.git_overrides disable trigger git_overrides_trg_granted;
update public.git_overrides set ${column} = ${amount} where id = '${ABORT_OVERRIDE_ID}';
alter table public.git_overrides enable trigger git_overrides_trg_granted;
alter table public.git_overrides add constraint git_overrides_granted_value_check
  check (granted_value_zar is null
         or (granted_value_zar >= 0 and granted_value_zar < 'Infinity')) not valid;
" >/dev/null 2>&1; then
      printf 'the amount %s could not be written into the column %s of the legacy row' "$amount" "$column"
      return 1
    fi
  fi

  # --- 2 - the state BEFORE the migration ----------------------------------
  before_value="$(abort_value "$column")"
  before_print="$(abort_fingerprint)"

  # --- 3 - the migration of the clean-up -----------------------------------
  out="$("${PSQL[@]}" -d "$SCRATCH_DB_ABORT" -f "$MIGRATIONS_DIR/${POST_MAIN_MIGRATIONS[0]}" 2>&1)"
  status=$?
  error_text="$(printf '%s\n' "$out" | grep -m1 -i 'ERROR' | tr -d '\r' | cut -c1-200)"

  # --- 4 - the state AFTER the failed migration ----------------------------
  after_value="$(abort_value "$column")"
  after_print="$(abort_fingerprint)"

  # --- 5 - the restore of the case -----------------------------------------
  "${PSQL[@]}" -d "$SCRATCH_DB_ABORT" -c "
alter table public.git_overrides disable trigger git_overrides_trg_granted;
update public.git_overrides
   set granted_value_zar = 100.00, granted_cover_limit_zar = 100.00
 where id = '${ABORT_OVERRIDE_ID}';
alter table public.git_overrides enable trigger git_overrides_trg_granted;
" >/dev/null 2>&1

  if [ "$relaxed" -eq 1 ]; then
    "${PSQL[@]}" -d "$SCRATCH_DB_ABORT" -c "
alter table public.git_overrides drop constraint git_overrides_granted_value_check;
alter table public.git_overrides add constraint git_overrides_granted_value_check
  check (granted_value_zar is null
         or (granted_value_zar >= 0 and granted_value_zar < 'Infinity'));
" >/dev/null 2>&1
  fi

  # --- 6 - the verdict -----------------------------------------------------
  if [ "$status" -eq 0 ]; then
    printf 'the migration of the clean-up did NOT abort on the %s of %s' "$column" "$amount"
    return 1
  fi

  case "$error_text" in
    *"check constraint \"${constraint}\""*) ;;
    *)
      printf 'the migration aborted, but the error does not name the check %s: %s' \
             "$constraint" "${error_text:-no error of the server}"
      return 1
      ;;
  esac

  if [ "$before_value" != "$after_value" ]; then
    printf 'the legacy row changed: the %s was %s and it is %s' \
           "$column" "${before_value:-none}" "${after_value:-none}"
    return 1
  fi

  if [ "$before_print" != "$after_print" ]; then
    printf 'the schema changed: it was [%s] and it is [%s]' \
           "${before_print:-none}" "${after_print:-none}"
    return 1
  fi

  printf 'ok'
  return 0
}

# 56 - the granted value is 1e12 (the upper bound of the column of before)
m_u3="$(abort_case 'granted_value_zar' '1000000000000' 'git_overrides_granted_value_zar_2dp')"
if [ "$m_u3" = 'ok' ]; then
  result_ok 56
else
  result_not_ok 56 "$m_u3"
fi

# 57 - the granted cover is 1e12
m_u4="$(abort_case 'granted_cover_limit_zar' '1000000000000' 'git_overrides_granted_cover_limit_zar_2dp')"
if [ "$m_u4" = 'ok' ]; then
  result_ok 57
else
  result_not_ok 57 "$m_u4"
fi

# 58 - the granted value is an Infinity
m_u5="$(abort_case 'granted_value_zar' "'Infinity'::numeric" 'git_overrides_granted_value_zar_2dp')"
if [ "$m_u5" = 'ok' ]; then
  result_ok 58
else
  result_not_ok 58 "$m_u5"
fi

# 59 - the granted value is a -Infinity
m_u6="$(abort_case 'granted_value_zar' "'-Infinity'::numeric" 'git_overrides_granted_value_zar_2dp')"
if [ "$m_u6" = 'ok' ]; then
  result_ok 59
else
  result_not_ok 59 "$m_u6"
fi

# 60 - the granted cover is an Infinity
m_u7="$(abort_case 'granted_cover_limit_zar' "'Infinity'::numeric" 'git_overrides_granted_cover_limit_zar_2dp')"
if [ "$m_u7" = 'ok' ]; then
  result_ok 60
else
  result_not_ok 60 "$m_u7"
fi

# 61 - the granted cover is a -Infinity
m_u8="$(abort_case 'granted_cover_limit_zar' "'-Infinity'::numeric" 'git_overrides_granted_cover_limit_zar_2dp')"
if [ "$m_u8" = 'ok' ]; then
  result_ok 61
else
  result_not_ok 61 "$m_u8"
fi

# ---------------------------------------------------------------------------
# 62 - THE FRESH INSTALL AND THE CLEAN UPGRADE ARE THE SAME SCHEMA (BE1-U4)
#
# BE1-U1 compares the names and the types of the columns of BE-1 - it does
# NOT prove that a fresh install and a clean upgrade end with the same
# schema.  This assertion proves it: the two databases are dumped with
#   pg_dump -s -N tap
# (the schema of the test toolkit is left out) and the two dumps have to be
# the same - every line of the diff has to be zero.
#
# THE HARNESS
#   The fresh install needs a database of its own - the same stubs and the
#   same migrations as the clean upgrade, and no legacy row at all.
#
#   The harness is implemented (below): the fresh install is built, the two
#   databases are dumped and the two dumps are compared.
# ---------------------------------------------------------------------------

# ---------------------------------------------------------------------------
# THE HARNESS OF THE FRESH INSTALL (BE1-U4)
#
#   The fresh install is a database of its own: the same stubs, the same
#   seed and the same migrations as the clean upgrade, in the same order.
#   The two databases are dumped with
#
#     pg_dump -s -N tap
#
#   (-s: the schema only, -N tap: the schema of the test toolkit is left
#   out) and the two dumps have to be the same - the diff has to be EMPTY.
#
#   Nothing is normalised and nothing is filtered: the ownership, the
#   privileges and the constraints of the two schemas have to be the same.
#
#   THE KEY OF THE RESTRICT
#     pg_dump writes a \restrict line with a RANDOM key into every dump - it
#     is the safety nonce of psql and it is NOT a fact of the schema.  Two
#     dumps of two databases would therefore never be the same, so both
#     dumps are made with the SAME key (--restrict-key): the tool writes the
#     same line into the two dumps and the diff compares the schema and
#     nothing else.  No line of the dumps is changed by this file.
# ---------------------------------------------------------------------------

# the fixed key of the restrict of the two dumps - it is the SAME in both
DUMP_RESTRICT_KEY='esmarcleanup2be1u4freshversuscleanupgrade0000000000000000'

fresh_db_built=0
FRESH_BUILD_ERROR=''

# fresh_build - the fresh install database
fresh_build() {
  local stub m

  fresh_db_built=0
  FRESH_BUILD_ERROR=''

  dropdb --if-exists --force --maintenance-db postgres \
         -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" "$SCRATCH_DB_FRESH" >/dev/null 2>&1

  if ! createdb --maintenance-db postgres \
                -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" "$SCRATCH_DB_FRESH" >/dev/null 2>&1; then
    FRESH_BUILD_ERROR="the scratch database $SCRATCH_DB_FRESH could not be created"
    return 1
  fi

  for stub in 'supabase/local/00_supabase_stub.sql' 'supabase/local/01_storage_stub.sql'; do
    if ! "${PSQL[@]}" -d "$SCRATCH_DB_FRESH" -f "$stub" >/dev/null 2>&1; then
      FRESH_BUILD_ERROR="the local stub $stub failed on $SCRATCH_DB_FRESH"
      return 1
    fi
  done

  # the seed of the suite - the fresh install carries it as well, so that the
  # two databases differ in NOTHING but the route of the migrations
  if ! "${PSQL[@]}" -d "$SCRATCH_DB_FRESH" -f 'tests/seed.sql' >/dev/null 2>&1; then
    FRESH_BUILD_ERROR="the seed tests/seed.sql failed on $SCRATCH_DB_FRESH"
    return 1
  fi

  # EVERY migration of the directory, in filename order - the very same
  # order as the clean upgrade
  for m in "$MIGRATIONS_DIR"/*.sql; do
    base="${m##*/}"
    if ! "${PSQL[@]}" -d "$SCRATCH_DB_FRESH" -f "$m" >/dev/null 2>&1; then
      FRESH_BUILD_ERROR="the migration $base failed on $SCRATCH_DB_FRESH"
      return 1
    fi
  done

  fresh_db_built=1
  return 0
}

# fresh_schema_diff - the verdict of the comparison of the two dumps: 'ok'
# when the two dumps are the same and the reason of the failure otherwise.
fresh_schema_diff() {
  local work fresh_dump clean_dump diff_out

  if [ "$fresh_db_built" -ne 1 ]; then
    if ! fresh_build; then
      printf '%s' "$FRESH_BUILD_ERROR"
      return 1
    fi
  fi

  work="$(mktemp -d)"

  if ! pg_dump -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -s -N tap \
            --restrict-key="$DUMP_RESTRICT_KEY" \
            -f "$work/fresh.sql" "$SCRATCH_DB_FRESH" >"$work/fresh.err" 2>&1; then
    printf 'the dump of the fresh install failed: %s' \
           "$(cat "$work/fresh.err" | tr '\n' ' ' | cut -c1-200)"
    rm -rf "$work"
    return 1
  fi

  if ! pg_dump -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -s -N tap \
            --restrict-key="$DUMP_RESTRICT_KEY" \
            -f "$work/clean.sql" "$SCRATCH_DB_CLEAN" >"$work/clean.err" 2>&1; then
    printf 'the dump of the clean upgrade failed: %s' \
           "$(cat "$work/clean.err" | tr '\n' ' ' | cut -c1-200)"
    rm -rf "$work"
    return 1
  fi

  diff_out="$(diff -u "$work/fresh.sql" "$work/clean.sql" 2>&1)"
  if [ -n "$diff_out" ]; then
    printf 'the schema of the fresh install and the schema of the clean upgrade are not the same: %s' \
           "$(printf '%s\n' "$diff_out" | tr '\n' ' ' | cut -c1-300)"
    rm -rf "$work"
    return 1
  fi

  rm -rf "$work"
  printf 'ok'
  return 0
}

be1_u4="$(fresh_schema_diff)"
if [ "$be1_u4" = 'ok' ]; then
  result_ok 62
else
  result_not_ok 62 "$be1_u4"
fi

# ---------------------------------------------------------------------------
# the exit status: 0 only when all the assertions are ok
# ---------------------------------------------------------------------------
if [ "$ok_count" -eq "$PLAN_COUNT" ]; then
  exit 0
fi
exit 1
