# TMS PR1 - database security framework

Database layer for PR1 of the Esmar TMS (transport management system) of a freight
broker: the schema, the row-level-security framework, the loadcon numbering, the
GIT hard block and a plain-SQL test suite that proves the rules.

**PR3 (the onboarding records) is built**, the **clean-up PR 1** (the
advisor of the database, the money of Herman and the words of the interface)
is built with it, **BE-1** (the operational load fields, the leg addresses,
the drivers and the milestones) is built with that, the **clean-up PR 2**
(the retry of the deadlock of the milestone) is built with that and the
**clean-up PR 3** (the lock of the first attempt of the guard is not a close)
is built with that: the suite
has **1665 tests** - the **297** tests of the files 01 to 12 (PR1 and PR2), the **1166**
tests of the files 13 to 30 (the onboarding records, the Storage objects, the
delivered lock, the carried-over fixes, the review rounds 1 to 8 of Dennis -
the must-fixes, the small should-fixes, the closure races, the decisions of
Herman and the owner review of N2 - and the clean-up PR 1: the delivery lock,
the indexes, the policies, the audit of the delivered legs and the money), the
**107** tests of the file 31 (BE-1: the seven new columns of the loads, the
three new columns of the legs, the table of the milestones, the normalisation
of the text, the access matrix, the locks of the milestones and the rules of
the milestones), the **17** tests of the file 32 (UI-6: the two RESTRICTIVE
policies of storage.objects refuse the UPDATE and the DELETE of an onboarding
object for anon and for authenticated), the **16** tests of the concurrency
test and the **62** tests of the upgrade test.  (A number of a MERGED file is
history: the header of the migration of BE-1 names the "98 assertions" of the
file 31 - that was the count of the TESTS-FIRST commit of BE-1, the commit
that declared the rules before the migration existed; the file carries 107
assertions today.)  The migrations are **31** in all: the **nine** of PR1
and PR2, the **17** of PR3 (the records, the rules, the Storage objects, the
delivered lock, the review round 1, the cancelled lock, the blank payment
schedule, the review round 2 and the review rounds 3 to 8), the **one** of the
clean-up PR 1 (`20261123100000_cleanup1.sql`), the **one** of BE-1
(`20261123110000_be1.sql`), the **one** of the clean-up PR 2
(`20261123120000_cleanup2.sql`), the **one** of the clean-up PR 3
(`20261202090000_cleanup3.sql`) and the **one** of UI-6
(`20261204110000_ui6_storage_restrictive.sql`).
`SUMMARY: planned=823 passed=805 failed=18` before the migration of the
cancelled lock (see `docs/test-run-pr3-r1-cancelled-before.txt`) - the 18 red
assertions are the cancelled lock and the tests that its decision changed.
The migrations of PR3 apply in filename order and the suite is green after
the migration of the blank payment schedule (`docs/test-run-pr3-r1-after.txt`:
`SUMMARY: planned=862 passed=862 failed=0`).
**THE MONEY** has its own page: [`docs/money.md`](docs/money.md) - the
rounding of Herman (only the third decimal decides), the rule of the
no-negatives (no money column may carry a negative amount), the NaN of a
money column, the conversion of a currency in SQL numeric, the display
(`R400 000.00`) and the note of the export of Sage (`400000.00`,
`dd/mm/yyyy`).
The `P3R1-C1` closure race (the close of a load against an operations edit of its
leg) finds a DEADLOCK - the lock order is inverted (the close takes the load
and then the leg, the edit takes the leg and then the load) - but the
transaction that loses the deadlock changes nothing and is retryable, so the
assertion accepts ALL of its consistent outcomes (the two of the deadlock and
the third one: the edit of operations was committed BEFORE the close of the
load started - a legitimate serial order and not a bug).  The write-up is in
the review round 1 section of `PR3_DESCRIPTION.md`.

**The lock order of the milestones (BE-1)** is the same shape: the guard of
the milestones takes the LOAD first and the LEG after it, while a direct
`UPDATE` of a leg already holds the row of the leg and asks for the load
afterwards (`private.git_lock_leg()`).  The two paths can therefore wait for
each other.  The DEADLOCK fails CLOSED - the transaction that loses it
changes nothing (there is no bad state) - but the caller of the milestone
must not see the raw error of the server either, so the clean-up PR 2
(`20261123120000_cleanup2.sql`) gives the guard of the milestones **one
bounded retry**: the block of the lock and of the status of the parents runs
in a subtransaction, and when the wait ends with a deadlock the subtransaction
is rolled back, the failed lock attempt is released and the block runs ONE
more time.  The retry may not wait again - the close of the parent waits for
the transaction of the milestone, so a second wait would be a second deadlock
and the milestone side would lose it again - so the retry asks for the lock
of the parent without waiting: if the parent is free it is judged by its
status (the ordinary rules of the guard), and if it is not free another
transaction holds it, the milestone is not written under it and the caller
gets the ORDINARY refusal of the locked parent.  A second deadlock
propagates.  The order of the milestone path stays DELIBERATE: a BEFORE
trigger of an UPDATE of a leg already holds the row of the leg, so that path
can never take the load first.  Making the two orders the same would mean a
rewrite of the lock of the leg, and the lock of the leg is not a part of BE-1.

**THE LOCK OF THE FIRST ATTEMPT IS NOT A CLOSE (the clean-up PR 3)**: the
clean-up PR 2 translated the error of the lock (the SQLSTATE `55P03`) into
the refusal of a close on BOTH attempts - and that translation is true for the
SECOND attempt only: the parent is then known to be held by another
transaction.  On the FIRST attempt the wait may end with the `lock_timeout`
of the caller, and that is NOT a close: the parent is only LOCKED (an
ordinary edit of a draft load, for example).  The office saw a refusal that
named a close that was never happening, and the raw error of the lock was
swallowed.  The clean-up PR 3 (`20261202090000_cleanup3.sql`) replaces the
guard with ONE change: on the first attempt the error of the lock is
re-raised UNCHANGED (the caller of the milestone sees the SQLSTATE `55P03`)
and on the second attempt the milestone gets the NEUTRAL refusal of the
locked parent - `refused: the load % is locked and may not carry a
milestone`.  The wording is neutral on purpose: the parent is locked, and the
transaction that holds it is not necessarily closing it.  Nothing else of the
guard changes - the retry, the order of the locks, the rules of the parents,
`SECURITY DEFINER`, the empty search path and the privilege of the function
stay as they are.

**The decisions of Herman of 22 Nov 12:56 SAST (the round 1 of PR3)**:
* a CANCELLED load is finished history, exactly like a delivered one: it is
  LOCKED.  The ONE list of the locked statuses grows to
  `private.locked_statuses() = '{delivered,cancelled}'` and every lock, close
  and edit path reads it.  Cancelling a load closes ALL of its open legs in
  the same statement (they become `cancelled` and they carry the server owned
  snapshot of their vehicle), no new leg goes into a cancelled load, no
  cancelled load is ever reopened and management may edit it only with a
  written reason and only when the GIT check of the delivery date passes
  (`P3R1-X1` to `P3R1-X16`);
* a MISSING payment schedule is NOT refused at the confirmation: a schedule
  is an estimate and it may change (`P3R1-Y1` - it passes on the current code,
  it is the coverage of the decision).

**The decision of Dennis and Herman of 22 Nov 13:03 SAST (the round 1 of PR3)**:
* a BLANK payment schedule is stored as MISSING (NULL) - it is NOT refused at
  the confirmation.  A schedule that holds nothing but whitespace or invisible
  characters MEANS a missing schedule (the same visible characters test as
  the reasons: no visible character is left after the whitespace and the
  invisible characters are stripped), so the SERVER stores it as NULL - on the
  INSERT and on the UPDATE, for every role.  A missing schedule confirms
  exactly like it did before and the change of a real schedule to a blank one
  IS a change of the schedule (the confirmation that belonged to the old
  schedule is cleared).  The 36 assertions of `P3R1-9` were RED until the
  migration `20261122100600_blank_schedule_null.sql` was applied
  (`docs/test-run-pr3-r1-blank-before.txt`: `SUMMARY: planned=862 passed=825
  failed=37`) - the suite is GREEN with it (`docs/test-run-pr3-r1-after.txt`:
  `SUMMARY: planned=862 passed=862 failed=0`).

**The owner review of Tommy (rule 15s, 22 Nov 2026) has been applied** - the
four red assertions of the first run were three FIXTURES and one WRONG
assertion, and the owner ruled:
* `P3-01: public.loads carries no new column (decision D2)` - the assertion
  was wrong: D2 bars the CUSTOMER-REFERENCE fields of the loads (no
  customer_reference, no request details, no commercial requirements) and D7
  needs `public.loads.edit_reason` (the reason of a management edit of a
  delivered load, `P3-06k`).  The list of the columns of the loads allows
  exactly that one column and nothing else.
* `P3-03-21` and `P3-03-22` (the audit row of a checklist item) - the fixture
  of the file wrote the new checklist items with the document type
  'pod_photo', which the item 102 of the same file already took (the
  uniqueness of (customer_id, document_type)): the items of the two
  assertions now use the document types 'waybill' and 'delivery_note'.
* `P3-04p` (the upload of a document confirms nothing) - the fixture used the
  transporter `e1000000-...-004`, whose payment schedule the positive control
  `P3-04l` had already confirmed: the upload now happens on the transporter
  `e1000000-...-005`, whose schedule was never confirmed.
* the GIT override of a delivered load counts ONLY for the leg it names (the
  existing rule of `private.git_check_leg`): the "leg of the same
  transporter" lookup is gone from the migration, the override of `P3-06p` is
  created for the leg of the load that is edited, and the new `P3-06y` proves
  that an override of a leg of ANOTHER load of the same transporter does NOT
  let the edit through (the edit is refused and the value stays as it was).
* hermes reaches NO delivered load: the policy
  `loads_update_delivered_hermes` is gone - the reach of hermes is not
  widened, not even for a refusal that a trigger could carry.  An UPDATE of
  hermes changes no row and raises no error: the refusal is the row that does
  not change (`P3-06s`).
* there is NO trigger on `storage.objects` any more: the table belongs to the
  platform on a real Supabase project and the Storage server itself updates
  and deletes the objects through its own roles (the controlled cleanup of the
  orphans - the risk that Kimi noted in the plan of PR3).  The immutability of
  the object for the APPLICATION comes from the GRANTS and the POLICIES: no
  UPDATE grant, no DELETE grant, no UPDATE policy, no DELETE policy
  (`P3-05ak` to `P3-05an`).

**The schema is in place and the suite of the review rounds 1, 2, 3 and 4 is green**:
the suite has 288 tests.  The 226 tests of the rounds 1 to 4 all pass; the 47 new
tests of PR2 come on top of them and the 15 new tests of the review round 1 of
PR2 come on top of those.  10 of the new assertions PASS on the current
code - they are the missing COVERAGE of the rules that already work (`P2-02a`,
`P2-02b`, `P2-05c`, `P2-08c`, `P2-11c`, `P2-15c`, `P2-15d`, `P2-15e`, `P2-15f`
and the positive control `P2-01f`).  The other 27 were the RED tests of the PR1
review should-fixes (the plan of Kimi K3.1 Pro, rule 15o) and the fixes of PR2
have made them green: `SUMMARY: planned=273 passed=273 failed=0` (see
`docs/test-run-pr2-after.txt`; the run before the fixes is in
`docs/test-run-pr2-before.txt`).  The `R1-*` and `R2-*` tests of
the review rounds are ordinary tests of that suite - they are not failing tests
any more - and the negative amount tests of Herman's rule carry the prefix `H-1:`.
The migrations in `supabase/migrations/` are applied in filename order and they
never touch the schema `auth`, so they stay valid on a real Supabase project.

**THE HISTORY OF THE MIGRATIONS OF THE BUILD PROJECT (a known fact, not a
defect)**: the repository holds **31** migration files and the build project
holds **31** history entries, and they match **by name and by order** - the
entry of every migration is the file of the same name.  The *versions* that
the history records are **not** the timestamps of the filenames: they are the
times at which the connector applied the migration on the build project, and
they therefore read differently from the dates of the filenames.  Re-applying
the migration of UI-6 (`20261204110000_ui6_storage_restrictive.sql`) fails
with **42710** - the policy it creates is already there - and that is the
expected answer of a migration that is not idempotent.  PR20 does **not**
reapply, rename or repair anything in the history of the build project: the
migrations stay **append-only** from here on.

**The review round 1 of PR2 (Dennis, head 911a9c3)** added the 15 assertions of
`tests/12_review_r1.sql` (the `R1-*` assertions of the review round 1 of PR1 live
in the files of PR1) and reversed the four assertions of `P2-03`: the item-3
decision of PR2 is undone - a finished load (delivered or cancelled) is history
and is not checked against the policy of today any more.  14 of the new
assertions were RED against the head 911a9c3:
`SUMMARY: planned=288 passed=274 failed=14` (see
`docs/test-run-pr2-r1-before.txt`).  The fixes of the review round 1 land in
`supabase/migrations/20261122090300_review_r1.sql` and the suite is green again:
`SUMMARY: planned=288 passed=288 failed=0` (see
`docs/test-run-pr2-r1-after.txt`).

## Layout

| path | what it is |
| --- | --- |
| `supabase/local/00_supabase_stub.sql` | LOCAL ONLY imitation of Supabase (`anon` / `authenticated` / `service_role`, schema `auth`, `auth.users`, `auth.uid()`, `auth.jwt()`). Never deployed. |
| `supabase/local/01_storage_stub.sql` | LOCAL ONLY imitation of the Supabase Storage (schema `storage`, `storage.buckets`, `storage.objects`, `storage.foldername()`, `storage.filename()`). Never deployed, and NEVER a migration - the storage schema belongs to the platform. |
| `supabase/migrations/*.sql` | the real migrations, applied in filename order. They never touch the `auth` schema, so they stay valid on real Supabase.  The last one is `20261204110000_ui6_storage_restrictive.sql` (UI-6, PR #18: two RESTRICTIVE policies on storage.objects refuse the UPDATE and the DELETE of an onboarding object for anon and for authenticated - a permissive policy that is added later may not open the door again).  The one before it is `20261202090000_cleanup3.sql` (the clean-up PR 3: the lock of the FIRST attempt of the guard of the milestones is not a close - the error of the lock is re-raised on the first attempt and the second attempt refuses in the neutral words of the LOCKED parent).  The one before that one is `20261123120000_cleanup2.sql` (the clean-up PR 2: the tables and the columns that nothing used are gone, and the columns of the money of the legs carry their own rules). |
| `tests/helpers.sql` | the `tap` helper toolkit (`tap.ok`, `tap.is_count`, `tap.throws`, `tap.lives`, `tap.login`, ...). |
| `tests/seed.sql` | shared seed data (made-up users, customers, transporters, vehicles, loads, legs, leg financials). |
| `tests/NN_*.sql` | the test files, one per area, each with `-- plan: N` in the first line. |
| `tests/11_pr2_should_fixes.sql` | the RED tests of the PR1 review should-fixes (the `P2-*` assertions). |
| `tests/12_review_r1.sql` | the tests of the review round 1 of PR2 (the `R1-*` assertions): the must-fix M1 and the should-fixes S1, S2, S3 and S5. |
| `tests/pr3_helpers.sql` | the PR3 helpers (`tap.p3_run`, `tap.p3_try`, `tap.p3_count`, `tap.p3_refused`): a statement as a role, a statement that swallows its error, a query as a role and the test of a REAL refusal. |
| `tests/13_pr3_schema.sql` | the P3-01 assertions: the schema and the integrity of the onboarding records. |
| `tests/14_pr3_segregation.sql` | the P3-02 assertions: the segregation of the onboarding records per role. |
| `tests/15_pr3_metadata_audit.sql` | the P3-03 and P3-C04 assertions: the server metadata and the audit trail. |
| `tests/16_pr3_approvals.sql` | the P3-04 assertions: the two approval flows that PR3 reuses. |
| `tests/17_pr3_storage.sql` | the P3-05 assertions: the onboarding Storage objects. |
| `tests/18_pr3_delivered_lock.sql` | the P3-06 assertions: the delivered lock (D7). |
| `tests/19_pr3_carried_over.sql` | the P3-C01 and P3-C03 assertions: the carried-over fixes of the reviews of Dennis. |
| `tests/20_pr3_review_r1.sql` | the P3R1 assertions: the review round 1 of Dennis (the nine must-fixes and the should-fixes S1, S2, S3 and S5). |
| `tests/upgrade.sh` | the UPGRADE test: the nine PR1/PR2 migrations, the seed and a load that was delivered before PR3, and only then every migration that is not one of the nine - in its own FIVE scratch databases (the legacy upgrade, the staged upgrade of the round 5, the clean upgrade, the expected-abort database - which EVERY abort case builds again, because the case runs in a subshell - and the fresh install). |
| `tests/26_pr3_review_r6.sql` | the P3R6 assertions: the review round 6 of Dennis (the one final GIT invariant of the delivered legs). |
| `tests/27_pr3_review_r7.sql` | the P3R7 assertions: the review round 7 of Dennis (M1 - the load after a renewal and on the legacy rows, M2 - the blank policy of a grant, S1 - the grant with no day) and the decision of Max about the CANCELLED legs. |
| `tests/29_cleanup1.sql` | the RED tests of the clean-up PR 1 (the `CL2-*`, `CL3-*`, `CL4-*`, `CL6-*` and `CL7-*` assertions). |
| `tests/30_money.sql` | the tests of the money of Herman (the `M-1*` to `M-7*` assertions): the function private.round_zar, every money column, the no-negatives of the two copied columns and the catalog of the money. |
| `tests/31_be1.sql` | the tests of BE-1 (the `BE1-*` assertions): the catalog of the seven new columns of the loads, of the three new columns of the legs and of the table of the milestones, the normalisation of the text (trimmed, a blank is NULL, a cap of 200 characters), the sent timestamps, the driver of a leg, the access matrix, the locks of the milestones and the rules of the milestones (the server stamp, the immovable leg, the audit, the no-delete). |
| `docs/money.md` | the rules of the money of Herman: the rounding by the third decimal, the conversion in SQL, the display and the note of the export of Sage. |
| `tests/race_r7.sh` | the RACES of the review round 7 (the raise of the value vs the CUT of the cover of the truck and vs the SWAP of the truck of a closed leg) with a forced interleaving of two psql sessions that run as APPLICATION roles, with fresh fixtures and a checked outcome of every session.  Every race runs in BOTH orders and the outcome DEPENDS on the order.  Rewritten in the round 8 (the should-fix S4) and in the clean-up PR 1.  It is OUTSIDE the fixed plan harness: `scripts/test.sh` does NOT run it. |
| `tests/concurrency.sh` | 4 parallel sessions x 25 loads -> 100 unique loadcons, the PR1 and PR2 races and the three closure races of the review round 1. |
| `tests/test_runner_rc.sh` | the RETURN CODE of the two CHILDREN of the aggregate runner (`scripts/test.sh`): a child that CRASHES after its results has to fail the runner.  A POSITIVE control and THREE NEGATIVE cases (the race child crashes with the status 70, the upgrade child crashes on a variable that was never set, and both of them crash together), on a COPY of the runner in a temporary directory with FAKE children and PATH stubs of the database - it touches no database and it changes no real script.  OUTSIDE the fixed plan harness: `scripts/test.sh` does NOT run it. |
| `scripts/test.sh` | the runner. |
| `.github/workflows/db.yml` | the CI of the DATABASE: the plain-SQL suite (`scripts/test.sh`) against a PostgreSQL 17 of the runner itself - a service container with the trust authentication - on every pull request that touches `supabase/`, `tests/`, `scripts/`, `web/e2e/seed.sql` or `.github/workflows/db.yml`.  It runs the FIVE suites: `scripts/test.sh`, `tests/race_r7.sh` (the races of the review round 7), `tests/concurrency_rc.sh` (the return code of the race script), `scripts/test-seed.sh` (the seed of the suite) and `tests/test_runner_rc.sh` (the return code of the two children of the aggregate runner).  There is NO secret in it and it never touches a Supabase project. |

## Running the tests

```bash
scripts/test.sh
```

Needs a local PostgreSQL 17 on the socket `/tmp`, port `54329`, user `postgres`,
trust authentication. Override with `PGHOST`, `PGPORT`, `PGUSER`, `PGDATABASE`
(default database `tms_test`).

**THE CI OF THE DATABASE**: `.github/workflows/db.yml` runs the very same
`scripts/test.sh` on a pull request that touches `supabase/`, `tests/`,
`scripts/`, `web/e2e/seed.sql` or `.github/workflows/db.yml`.  It runs against a `postgres:17` service container of the runner
with `POSTGRES_HOST_AUTH_METHOD: trust` and it passes `PGHOST`, `PGPORT` and
`PGUSER` to the runner, so that the script does not fall back to its default
of `/tmp:54329`.  There is no secret in it: the database of the test is a
throwaway container of the runner and it holds nothing but the fixtures of the
tests.

**THE FIVE SUITES OF THE CI**: the workflow runs `scripts/test.sh` (the
plain-SQL suite), then the four suites that `scripts/test.sh` does NOT run:
`tests/race_r7.sh` (the races of the review round 7),
`tests/concurrency_rc.sh` (the return code of the race script),
`scripts/test-seed.sh` (the seed of the suite - 211 assertions) and
`tests/test_runner_rc.sh` (the return code of the two children of the
aggregate runner - 26 assertions).  All of them use the
database of the runner and the env of the job, and none of them joins the
total of the suite: the runner counts its own assertions only.

**THE STATUS CONTRACT OF THE AGGREGATE RUNNER**: the runner counts the result
lines of its children, and it ALSO reads the exit status of each of them.
`tests/concurrency.sh` and `tests/upgrade.sh` are children of the runner, so
a child that CRASHES after it has printed its results is a failure of the
runner: every non-zero status of a child counts as ONE failure of the
summary, and the runner ends with `RESULT: FAIL` and a non-zero exit code.
The contract is proved by `tests/test_runner_rc.sh` (see below).

The runner drops and recreates `tms_test`, applies the local Supabase stubs
(`supabase/local/00_supabase_stub.sql` and, since PR3,
`supabase/local/01_storage_stub.sql`), applies
every migration in `supabase/migrations/` in filename order, runs each
`tests/NN_*.sql` file (each in its own `begin ... rollback` transaction) and finally
`tests/concurrency.sh`. It counts the lines starting with `ok ` / `not ok `, prints

```
SUMMARY: planned=X passed=Y failed=Z
```

and exits non-zero unless `passed == planned` and `failed == 0`.

There is no Docker and no Supabase CLI in this environment, so `supabase/local`
imitates the part of Supabase that the rules depend on. The migrations must stay
valid on a real Supabase project.

### The race script of the review round 7 (rewritten in the round 8)

`tests/race_r7.sh` is NOT part of the fixed plan harness - `scripts/test.sh` does
not run it.  It runs the two races of the round 7 with a FORCED interleaving of
two psql sessions and it asserts that the final state is always consistent - a
delivered leg is never left uncovered.  It uses the database of the runner
(`tms_test`) and it builds and removes its own fixture rows:

```bash
scripts/test.sh          # the suite (the database tms_test has to exist)
bash tests/race_r7.sh    # the races
```

It prints the same `ok - ` / `not ok - ` lines (33 of them) and exits non-zero
unless every assertion passed.

### The return code of the race script

`tests/concurrency_rc.sh` is NOT part of the fixed plan harness either -
`scripts/test.sh` does not run it.  It proves the CONTRACT of the exit code
of `tests/concurrency.sh` with five NEGATIVE cases: a race that FAILS, a
result that is MISSING, a result that was NOT asked for, a race that
CRASHED and a race that LOST one result all have to fail the runner.

Every case works on a COPY of the race script in a temporary directory: the
copy of the "not ok" case expects one loadcon more than the product of the
sessions and the loads, the copy of the "missing" case has no last result at
all, the copy of the "duplicate" case prints its last result a second time,
the copy of the "crash" case dies on a variable that was never set after
its sixteen results and the copy of the "short" case prints only fifteen
results and still reaches the end of the file.  The real race script has NO
environment switch and NO weakened assertion - the checksum of the real script
is read before and after the five cases and the two reads have to be the same.

```bash
scripts/test.sh          # the suite (the database tms_test has to exist)
bash tests/concurrency_rc.sh
```

It prints 25 `ok - ` / `not ok - ` lines and exits non-zero unless every
assertion passed.  On the unfixed script it is RED: the copy that CRASHED
after its sixteen results exits with 0 and the runner passes a race that
crashed, and the copy that LOST one result and still ended normally exits
with 0 and the runner passes a race that did not say everything.

### The return code of the two children of the aggregate runner

`tests/test_runner_rc.sh` is NOT part of the fixed plan harness either -
`scripts/test.sh` does not run it.  It proves the CONTRACT of the exit status
of the TWO CHILDREN of the aggregate runner (`tests/concurrency.sh` and
`tests/upgrade.sh`) with a POSITIVE control and THREE NEGATIVE cases:

* **POSITIVE CONTROL** - both children exit 0: the aggregate exits 0, prints
  `RESULT: PASS` and ends with `SUMMARY: planned=78 passed=78 failed=0`;
* **CONCURRENCY CRASH** - the race child prints its sixteen results and then
  exits with the status **70**: the aggregate has to exit non-zero, print
  `RESULT: FAIL`, print NO `RESULT: PASS` and count the status as ONE
  failure.  The status 70 is not the status 1 on purpose - a runner that
  treats only the status 1 as a failure has to fail this case;
* **UPGRADE CRASH** - the upgrade child prints its sixty-two results and then
  crashes on a variable that was never set: the same contract, INDEPENDENTLY
  of the concurrency case;
* **BOTH CRASH** - the two children crash together: the aggregate has to count
  TWO status failures - the two statuses are two failures and not one.

Every case runs on a COPY of `scripts/test.sh` in a temporary directory, with
TEMPORARY `tests/concurrency.sh` and `tests/upgrade.sh` children, with NO SQL
and NO migration at all, and with TEMPORARY `dropdb`, `createdb` and `psql`
STUBS on the `PATH` - the sandbox never reaches a database.  The real
`scripts/test.sh`, `tests/concurrency.sh` and `tests/upgrade.sh` have NO
environment switch and NO weakened assertion: their checksums are read before
and after the cases and the two reads have to be the same.

```bash
bash tests/test_runner_rc.sh
```

It prints 26 `ok - ` / `not ok - ` lines and exits non-zero unless every
assertion passed.  On the unfixed script it is RED: the aggregate prints
`RESULT: PASS` and exits 0 although a child CRASHED after its results.

**THE TWO RACES (the script of today, not the note of before):**

* the **RAISE** of the value of a load against the **CUT** of the cover of the
  truck of its leg (the administration lowers the cover of the truck);
* the **RAISE** of the value of a load against the **SWAP** of the truck of a
  CLOSED (delivered) leg (the management moves the leg onto another truck).

Every race runs in BOTH orders (the first session first and the second
session first) - the outcome depends on the order, and that is the whole
point of a race: the raise first wins and the cut (or the swap) is refused
with the expected `GIT: ...` text, and the cut (or the swap) first wins and
the raise is refused.

**THE INTERLEAVING** is forced with an **ADVISORY lock** of the script: the
first session takes it and holds it (a `pg_sleep`), the second one waits for
it, and the second one is judged on the COMMITTED state when the first one
commits (READ COMMITTED takes a fresh snapshot for every statement).  The
advisory lock is used because the two sessions do not write the same row:
the raise writes the load and the cut writes the truck.

**THE ROLES** are the roles of the application - never the superuser: every
session runs as `authenticated` with the claims of the seeded user (the
management user raises the value and swaps the truck, the administration
user cuts the cover, the operations user is not used by this script).  Only
the fixture and the cleanup run as `postgres`.

**THE FIXTURES** are FRESH on every run (new uuids with a prefix of the
script alone: `3a000000` / `3b000000` / `f9000000` / `b9000000`) and every
race has a truck, a load and a leg of its OWN, so that one round never
changes the ground of the next one.

**THE STATE OF THE FILE:** the truck of a race carries a cover of **700 000**
and the truck that receives a swapped leg a cover of **500 000**; the raise
of the value to **600 000** therefore PASSES on its own - the cover is above
the value - and the outcome of a race is the outcome of the RACE and not the
outcome of the setup.

**THE CLEANUP** is LOUD: it removes the rows of the run as `postgres` inside
one transaction (only the triggers that block it are switched off) and it
prints the leftover ids when it cannot.

## The CHECK constraints of a new migration

A new CHECK constraint **validates the rows that already exist** - PostgreSQL
checks the existing rows when the constraint is added, unless it is declared
`NOT VALID`.  **There IS a `NOT VALID` in this schema**: the clean-up PR 1
adds the two checks of the no-negatives of the two COPIED columns
(`legs_git_snapshot_cover_limit_zar_check` and
`git_overrides_granted_cover_limit_zar_check`) `NOT VALID` and validates them
only when no row breaks them.  So:

* a **fresh install** and a **clean upgrade** end with both checks
  **VALIDATED** - the schema of the clean upgrade is the schema of the fresh
  install (the upgrade test compares the two dumps);
* a **legacy upgrade** with a row that breaks the rule leaves the checks
  `NOT VALID` - the migration does not fail and does not change the row;
* `NOT VALID` skips the check of the LEGACY ROWS ONLY: every row that is
  written AFTER the constraint was added is checked all the same.

A migration that adds a CHECK constraint can therefore still BLOCK an
upgrade: the deployment has to reconcile the incompatible existing values
first (or the migration has to fix them itself).  The test suite proves the
rule on an empty database and on a seeded one; the upgrade path of a live
project has to be checked on the build project with Herman's OK.

## The grants of a new object (item 8)

Item 8 of PR2 (`supabase/migrations/20261122090200_security_hardening.sql`) took the
default privileges of `postgres` away for `PUBLIC`, `anon` and `authenticated`, and it
took the GLOBAL default privileges away as well (a schema wide entry alone merges with
the built in default of the object type, so only the global entry can take the PUBLIC
EXECUTE of a new function away).

**The consequence: every new object that `postgres` creates gets NO access at all.**
There is no grant that somebody else has to revoke - the object simply has none:

| new object | what it gets | what it needs |
| --- | --- | --- |
| function (RPC) | nothing - not even PUBLIC EXECUTE | `grant execute on function ... to authenticated;` (and to `anon` only if the endpoint really is public) |
| function of the schema `private` (a trigger function, an RLS helper) | nothing | `grant execute on function ... to authenticated;` - and only if the application really has to call it. A trigger function needs no grant at all: an ordinary trigger function runs as the INVOKER, and it is only a `SECURITY DEFINER` function that runs with the rights of its owner. |
| table / view | nothing | `grant select, insert, update, delete on ... to authenticated;` - the RLS of the table then decides which rows a role may see |
| sequence | nothing | `grant usage, select on sequence ... to authenticated;` |
| extension | the default privileges of the extension | `grant execute on function <the function of the extension> to authenticated;` for every function the application calls (`digest()` of `pgcrypto`, for example) |
| pgTAP / test helper | nothing | the test toolkit grants the EXECUTE to itself - see the end of `tests/helpers.sql` and of every test file that adds a helper |

An auth hook (a function of the schema `auth` that Supabase calls when a user signs
in or signs up) needs the EXECUTE of the role that runs the hook:

```sql
grant execute on function public.my_auth_hook() to supabase_auth_admin;
```

Objects that are created by ANOTHER role are not affected: the default privileges of
item 8 are the default privileges of `postgres` only. An object that `supabase_admin`
creates keeps the PUBLIC EXECUTE of PostgreSQL - that is the scope of the change and
it fits Supabase, where the migrations run as `postgres`.

**After the deploy, with Herman's OK**, do a READ-ONLY check of the default privileges
on the build project (nothing is changed by the check):

```sql
select coalesce(n.nspname, '<global>') as nspname,
       d.defaclobjtype,
       pg_get_userbyid(d.defaclrole) as owner,
       pg_get_userbyid(a.grantee)  as grantee,
       a.privilege_type
  from pg_default_acl d
  left join pg_namespace n on n.oid = d.defaclnamespace
  left join lateral aclexplode(d.defaclacl) a on true
 order by 1, 2, 3, 4;
```

**The join has to be a LEFT join and the name has to be coalesced** (Dennis,
should-fix S-a): the GLOBAL default privileges have `defaclnamespace = 0`, so
the inner join of the old query threw exactly those rows away - the check of
the README hid the entries it was meant to check and it returned `0 rows`.
The `coalesce(n.nspname, '<global>')` names them.  The same query is in the
test suite as `P3-C01` (`tests/19_pr3_carried_over.sql`).

The expectation on the build project: the entries of `postgres` only, with no
`anon`, no `authenticated` and no `PUBLIC` (grantee `0`) - plus the entries of the
Supabase roles themselves, which the local stub does not have.
