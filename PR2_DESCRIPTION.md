PR2: PR1 review should-fixes

## Plan (Kimi K3.1 Pro, thinking high - rule 15o)

Implement only the 15 listed PR1 review fixes, preserving the five applied
migrations.  Add P2-* tests before each fix and place schema changes in three
new migrations; item 2 is coverage-only because its guard already works.

1. **Exclude invisible characters from override-reason length**
   - Cause: `supabase/migrations/20261121090100_tables.sql:170-173`.
   - Root cause: the length constraint strips whitespace but counts U+00AD,
     U+180E, U+200C, U+200D and U+2060.
   - Test: P2-01 in `tests/08_git.sql`: ten of each character plus one letter
     must be rejected; each passes today because it counts as 11 characters.
     Retain a ten-real-character positive control.
   - Fix: `20261122090100_constraints_and_audit.sql`: drop/recreate
     `git_overrides_reason_length_check` with those five characters added;
     retain the letter-or-digit rule.

2. **Cover clearing of approval consumption**
   - Cause: coverage gap at `tests/10_single_use_guard.sql:197-254`;
     enforcement exists at `20261121090200_triggers.sql:687-693`.
   - Root cause: R4-A2 tests setting non-NULL values on unconsumed requests,
     but never clearing an actually consumed request.
   - Test: P2-02: complete a final approval, then attempt
     `consumed_at = NULL`, `consumed_by = NULL`; require an error and unchanged
     values.  This should pass today - the documented red-first exception -
     and needs no schema fix.

3. **Re-check GIT on delivered and cancelled loads - fix, not document**
   - Cause: `supabase/migrations/20261121090200_triggers.sql:233-245,362-370`.
   - Root cause: both load-value and vehicle-edit loops explicitly exclude
     delivered/cancelled loads.
   - Test: P2-03a/b: for both statuses, raising value above cover and lowering
     vehicle cover must raise GIT errors; both writes pass today.
   - Fix: `20261122090000_workflow_guards.sql`: replace both functions without
     the status filters, retaining existing locks.  Risk: historical-state edits
     become stricter, as requested.

4. **Clear stale approval decisions on reset**
   - Cause: `supabase/migrations/20261121090200_triggers.sql:650-676`.
   - Root cause: there is no pending-reset branch; status-only resets retain
     decisions, while explicitly clearing them hits the generic decision-field
     refusal.
   - Test: P2-04: approved -> pending must store `decided_by`/`decided_at` =
     NULL; status-only reset currently leaves both populated.
   - Fix: `20261122090000_workflow_guards.sql`: permit the reset transition and
     clear both fields, while preserving client-write and decider checks.

5. **Prevent delivery with zero legs**
   - Cause: `supabase/migrations/20261121090200_triggers.sql:207-231`.
   - Root cause: leg-count validation runs only on entry to active.
   - Test: P2-05: draft LC and ML loads with no legs cannot become delivered;
     both transitions succeed today.  Keep delivery with legs as a positive
     control.
   - Fix: `20261122090000_workflow_guards.sql`: on entry to delivered, require
     at least one leg; do not introduce broader transition rules.

6. **Make Operations' unlock attempt raise**
   - Cause: `supabase/migrations/20261121090300_rls.sql:125-132` and
     `20261121090200_triggers.sql:715-745`.
   - Root cause: RLS USING hides locked rows before a row trigger can raise.
   - Test: P2-06: a direct Operations unlock of its own finance-locked row must
     raise a lock error; today it updates zero rows silently.
   - Fix: `20261122090000_workflow_guards.sql`: let Operations' own locked rows
     through USING, then raise in `leg_financials_guard` when `OLD.locked_at`
     is non-NULL; retain restrictive WITH CHECK.
     Risk: deliberate USING relaxation requires all existing locked-row tests to
     remain green.

7. **Use Johannesburg's date for GIT expiry**
   - Cause: `supabase/migrations/20261121090200_triggers.sql:125`.
   - Root cause: `current_date` follows the session timezone - UTC on Supabase -
     not Africa/Johannesburg.
   - Test: P2-07: exercise an expiry-date boundary under a session timezone
     chosen dynamically to differ from Johannesburg, avoiding a
     time-of-day-dependent test; current code uses the wrong date.
   - Fix: `20261122090000_workflow_guards.sql`: compare with
     `(now() AT TIME ZONE 'Africa/Johannesburg')::date`.

8. **Deny future default table/function grants**
   - Cause: `supabase/migrations/20261121090400_grants.sql:93-100`.
   - Root cause: defaults omit authenticated on public tables and omit
     functions/tables in private; future functions also retain PostgreSQL's
     PUBLIC EXECUTE default.
   - Test: P2-08: create post-migration probe tables/functions in both schemas
     and assert no PUBLIC/anon/authenticated privileges; public-table and
     private-function probes fail today.
   - Fix: `20261122090200_security_hardening.sql`: migration-owner
     ALTER DEFAULT PRIVILEGES revokes for tables and functions in both schemas
     from all three grantees.

9. **Server-stamp creator and creation time**
   - Cause: `supabase/migrations/20261121090100_tables.sql:69-70,163-164`.
   - Root cause: defaults apply only when input is omitted; no GIT-override
     insert guard and the loads insert branch do not override supplied values.
   - Test: P2-09: spoofed `created_by` and old `created_at` on loads and GIT
     overrides must return the caller and server time; both are stored
     verbatim today.
   - Fix: `20261122090000_workflow_guards.sql`: extend `loads_guard` and add a
     GIT-override BEFORE INSERT guard; use `auth.uid()`/`now()`, preserving
     fixture creators only when no user is logged in.

10. **Block audit-log truncation**
    - Cause: `supabase/migrations/20261121090200_triggers.sql:843-854`.
    - Root cause: the append-only trigger covers only UPDATE and DELETE.
    - Test: P2-10: `TRUNCATE public.audit_log` as postgres must raise; it
      succeeds today.
    - Fix: `20261122090100_constraints_and_audit.sql`: add a BEFORE TRUNCATE
      statement trigger using the same append-only function.

11. **Constrain leg statuses**
    - Cause: `supabase/migrations/20261121090100_tables.sql:88-89`.
    - Root cause: `legs.status` is unrestricted text apart from its default.
    - Test: P2-11: reject an invalid status on INSERT and UPDATE while
      accepting every approved status; arbitrary text passes today.
    - Fix: `20261122090100_constraints_and_audit.sql`: add the approved-status
      CHECK.  Dependency: this snapshot names only `planned`; confirm the
      already-approved full status list rather than inventing values.

12. **Remove unrealistic anon membership from tests**
    - Cause: `supabase/local/00_supabase_stub.sql:35-40`.
    - Root cause: the local stub grants anon to authenticated, unlike Supabase,
      masking inherited anon privileges.
    - Test: P2-12 in `tests/09_grants_anon.sql`: assert authenticated is not an
      anon member; it fails today.
    - Fix: remove only that local grant, leaving service-role membership
      unchanged; no migration.  Existing anon/grant tests should remain green
      and become meaningful.

13. **Make the margin view security-invoker**
    - Cause: `supabase/migrations/20261121090100_tables.sql:228-238`.
    - Root cause: the view uses PostgreSQL's default owner-security behavior.
    - Test: P2-13: assert `security_invoker=true`, then rerun all
      `tests/03_money.sql` margin/base-table assertions; the catalog assertion
      fails today.
    - Fix: `20261122090200_security_hardening.sql`:
      `ALTER VIEW ... SET (security_invoker=true)`.  This should work because
      callers have base-table grants and finance/management RLS reads all
      rows; if disproved, retain the definer view with the requested
      explanatory comment.

14. **Pin the append-only function's search path**
    - Cause: `supabase/migrations/20261121090200_triggers.sql:844-850`.
    - Root cause: `private.audit_log_append_only()` lacks
      `SET search_path = ''`.
    - Test: P2-14: assert its `pg_proc.proconfig` contains the empty search
      path and rerun append-only tests; the catalog assertion fails today.
    - Fix: `20261122090100_constraints_and_audit.sql`: recreate it with the
      setting; it has no relation names requiring qualification.

15. **Enable RLS on private mutable tables**
    - Cause: `supabase/migrations/20261121090100_tables.sql:203-222`.
    - Root cause: the two private tables rely only on schema/grant isolation
      and have no RLS.
    - Test: P2-15: assert RLS enabled and zero policies on both, then prove
      loadcon generation/counter updates and approval consumption/marker
      writes still work; RLS assertions fail today.

### Tommy's decisions on the open points of the plan

- **Item 3**: FIX - remove the delivered/cancelled skip, exactly as the plan
  says.  It is not documented as an accepted risk.
- **Item 11**: the allowed leg statuses are `planned`, `active`, `delivered`,
  `cancelled` - they mirror the lifecycle of the load, and plan v3 names no
  other leg status.  A later PR (PR3 milestones) may widen the list, with a
  new migration.
- **Item 7**: the test must not depend on the time of the day.  It computes the
  Johannesburg hour and picks a session TimeZone whose calendar date differs
  from Johannesburg's right now (`Etc/GMT+12` when the Johannesburg hour is
  below 12, `Pacific/Kiritimati` otherwise), and it uses an expiry date at the
  boundary, so the UTC/session-date code gives the wrong answer and the
  Johannesburg-date code the right one.
- **Item 12**: the test asserts that authenticated is NOT a member of anon.  It
  fails today because the local stub grants it.  The fix (step B) removes the
  grant in `supabase/local/00_supabase_stub.sql` AND revokes it when it is
  present (the cluster roles survive between runs).
- **Item 2** (and any other item that the plan says already works): the test is
  expected to PASS today - it is missing coverage, not a bug - and the test
  comment says so.

## Root causes and fixes

| # | Item | Root cause (one line) | Fix (file) | Test(s) | Result |
| --- | --- | --- | --- | --- | --- |
| 1 | Exclude invisible characters from override-reason length | the length constraint stripped the whitespace but COUNTED U+00AD, U+180E, U+200C, U+200D and U+2060 | `20261122090100_constraints_and_audit.sql` | `P2-01a`..`P2-01e` | fixed - the five characters are stripped as well, `P2-01f` (positive control) stayed green |
| 2 | Cover clearing of approval consumption | NO BUG - a coverage gap: the guard of the approval requests already refuses the write | none - coverage only | `P2-02a`, `P2-02b` | passes as it did before (the documented red-first exception) |
| 3 | Re-check GIT on delivered and cancelled loads | BOTH GIT re-check loops explicitly skipped a load whose status is `delivered` or `cancelled` | `20261122090000_workflow_guards.sql` (`private.loads_guard`, `private.vehicles_guard`) | `P2-03a`..`P2-03d` | fixed - the loops run for every load, the locks are unchanged |
| 4 | Clear stale approval decisions on reset | there was NO pending-reset branch, so a status-only reset kept the `decided_by` / `decided_at` of the state that is gone | `20261122090000_workflow_guards.sql` (`private.approval_requests_guard`) | `P2-04` | fixed - the reset clears both fields, the client-write refusal and the decider checks stay |
| 5 | Prevent delivery with zero legs | the leg count was validated on the way to `active` only | `20261122090000_workflow_guards.sql` (`private.loads_guard`) | `P2-05a`, `P2-05b` | fixed - `P2-05c` (delivery WITH a leg) stayed green |
| 6 | Make Operations' unlock attempt raise | the RLS `USING` clause hid the locked row before the row trigger could raise, so the UPDATE changed zero rows and raised NOTHING | `20261122090000_workflow_guards.sql` (the policy `leg_financials_update` is replaced, `private.leg_financials_guard` refuses a locked row) | `P2-06` | fixed - the own rows of Operations pass the `USING` clause, the `WITH CHECK` clause stays restrictive |
| 7 | Use Johannesburg's date for GIT expiry | the expiry was compared with `current_date`, which follows the TIME ZONE of the session (UTC on Supabase) | `20261122090000_workflow_guards.sql` (`private.git_check_leg`) | `P2-07` | fixed - `(now() at time zone 'Africa/Johannesburg')::date` |
| 8 | Deny future default table/function grants | the default privileges left `authenticated` on the tables of the schema public and the schema private had NO default privilege at all, so a new function kept the PUBLIC EXECUTE | `20261122090200_security_hardening.sql` | `P2-08a`..`P2-08d` | fixed - see the note on the global default privileges below; the GLOBAL default EXECUTE-to-PUBLIC is revoked by the migration and the test toolkit grants its own EXECUTE in the LOCAL helpers, so NO test plumbing lives in a migration |
| 9 | Server-stamp creator and creation time | `created_by` / `created_at` were filled in by the DEFAULT of the column, and a default fires only when the client leaves the value out | `20261122090000_workflow_guards.sql` (`private.loads_guard`, the new `private.git_overrides_guard`) | `P2-09a`, `P2-09b` | fixed - `auth.uid()` / `now()`, the fixture creators stay when no user is logged in |
| 10 | Block audit-log truncation | the append-only trigger covered UPDATE and DELETE only | `20261122090100_constraints_and_audit.sql` | `P2-10` | fixed - a BEFORE TRUNCATE statement trigger uses the same function |
| 11 | Constrain leg statuses | `legs.status` was unrestricted text apart from its default | `20261122090100_constraints_and_audit.sql` | `P2-11a`, `P2-11b` | fixed - `P2-11c` (the four approved statuses) stayed green |
| 12 | Remove unrealistic anon membership from tests | the LOCAL stub granted `anon` to `authenticated`, so every privilege of anon was a privilege of authenticated | `supabase/local/00_supabase_stub.sql` (no migration) | `P2-12` | fixed - the membership is revoked (guarded and idempotent, the cluster roles survive between two runs) |
| 13 | Make the margin view security-invoker | the view used the default owner-security behaviour of PostgreSQL | `20261122090200_security_hardening.sql` | `P2-13` | fixed - `security_invoker = true` HELD, no fallback needed (see below) |
| 14 | Pin the append-only function's search path | `private.audit_log_append_only()` had no `set search_path = ''` | `20261122090100_constraints_and_audit.sql` | `P2-14` | fixed - the function names no relation, so the empty search path costs it nothing |
| 15 | Enable RLS on private mutable tables | the two mutable tables of the schema private relied on the grants of the schema alone | `20261122090200_security_hardening.sql` | `P2-15a`..`P2-15f` | fixed - see below |

### Item 13 - the margin view

`security_invoker = true` **held**: `alter view public.leg_margins set (security_invoker = true)`
took, and every margin assertion of `tests/03_money.sql` passes unchanged after the
change - finance and management still see the margin of the rows they may see
(`17500.00` for the mixed USD/ZAR leg), and operations, administration and hermes
still get **0 rows** out of `public.leg_margins`.  The definer view with the
explanatory `comment on view` was therefore **not** needed.

### Item 15 - the RLS of the private tables

The row level security is enabled on `private.loadcon_counters` and
`private.approval_consumption_writes` and there is **no policy** on either of
them (`P2-15c` / `P2-15d`).  The definer functions still work: `P2-15e` (the
loadcon is still issued and the counter of the month is still updated) and
`P2-15f` (the consumption of an approval request still works and its marker is
still cleaned up) are green.  The reason is that the RLS is enabled **without
FORCE** and both tables stay owned by the migration owner (postgres), and the
owner bypasses the row level security - `private.loadcon_assign()` and
`private.consume_approval_request()` are SECURITY DEFINER functions owned by
postgres, so they reach the tables.  An application role reaches nothing: there
is no policy at all, and the schema private has no grants for the application
roles.

### Item 8 - the default privileges of PostgreSQL

The plan says "revokes for tables and functions in both schemas from all three
grantees".  That alone does **not** remove the PUBLIC EXECUTE of a new function
in PostgreSQL 17: a schema wide default privilege MERGES with the built in
default of the object type, and only a **global** entry replaces it.  The
migration therefore revokes the global default privileges as well as the ones of
both schemas.  The global entry takes the PUBLIC EXECUTE away from every new
function.

The global revoke also hits the functions of the test toolkit of this
repository, which live in the schema `tap` and which the roles of the
application call.  The toolkit therefore grants the EXECUTE to itself EXPLICITLY,
in the LOCAL test helpers (`tests/helpers.sql`, plus the test files that add a
function to the schema `tap` after the helpers ran).  The migration does **not**
create the schema `tap` and does **not** make any function of it executable by
anon: a migration that runs on the build project and later in production has no
business carrying the plumbing of the test toolkit, and an API-adjacent schema
whose every future function is executable by anon is exactly what the item 8
fix is about.

## Test runs

**The suite of the PR2 round had 273 tests** (the 226 of the review rounds 1 to 4
plus the 47 new `P2-*` assertions).  The review round 1 of Dennis added 15 more
(the `R1-*` assertions of `tests/12_review_r1.sql`): **the suite has 288 tests
today** - see the section "Review round 1" at the end of this description.

Before the fixes of the PR2 round (`docs/test-run-pr2-before.txt`):

```
SUMMARY: planned=273 passed=246 failed=27
RESULT: FAIL
```

After the fixes (`docs/test-run-pr2-after.txt`):

```
SUMMARY: planned=273 passed=273 failed=0
RESULT: PASS
```

Stability: the suite was run three times after the review point of item 8 was
fixed (the output of the two extra runs was not saved).  Every run ended with
`SUMMARY: planned=273 passed=273 failed=0` / `RESULT: PASS`.

Time zone of the psql client: the suite was run with `PGTZ` unset, with
`PGTZ=UTC` and with `PGTZ=Africa/Johannesburg`.  Every run ended with
`SUMMARY: planned=273 passed=273 failed=0` / `RESULT: PASS`.

The review round 1 was run the same way on the 288 tests of the day: three times
with `PGTZ` unset and once with `PGTZ=UTC`, every run
`SUMMARY: planned=288 passed=288 failed=0` / `RESULT: PASS`.

Proof of rule 15r, at the head of the last code commit
(`d1afae64c606d7b34e0541ddba55c34a3bf99a6c`) - the command and its real output:

```
$ git rev-parse HEAD && bash scripts/test.sh | tail -3
d1afae64c606d7b34e0541ddba55c34a3bf99a6c
psql:supabase/migrations/20261122090000_workflow_guards.sql:475: NOTICE:  trigger "git_overrides_trg_guard" for relation "public.git_overrides" does not exist, skipping
psql:supabase/migrations/20261122090100_constraints_and_audit.sql:54: NOTICE:  constraint "legs_status_check" of relation "legs" does not exist, skipping
psql:supabase/migrations/20261122090100_constraints_and_audit.sql:89: NOTICE:  trigger "audit_log_trg_append_only_truncate" for relation "public.audit_log" does not exist, skipping

SUMMARY: planned=273 passed=273 failed=0
RESULT: PASS
```

(The three NOTICEs are the `drop ... if exists` of the idempotent migrations -
the runner applies the migrations to a fresh database, so there is nothing to
drop.)

## Deployment note

The new migrations are applied to the Supabase build project **only after the
merge** - this PR does NOT deploy anything.  The five applied migrations are
untouched; the four new files sort after `20261121090400_grants.sql`:

| file | items |
| --- | --- |
| `supabase/migrations/20261122090000_workflow_guards.sql` | 3, 4, 5, 6, 7, 9 |
| `supabase/migrations/20261122090100_constraints_and_audit.sql` | 1, 10, 11, 14 |
| `supabase/migrations/20261122090200_security_hardening.sql` | 8, 13, 15 |
| `supabase/migrations/20261122090300_review_r1.sql` | the review round 1: M1 (item 3 - the skip is back), S1 (item 9 - the UPDATE branch), S2 (K-MF1), S3 (K-MF2), S5 |

Item 12 is the LOCAL stub only (`supabase/local/00_supabase_stub.sql`) - it is
never deployed.

Two things to know before the migrations run on the build project:

1. `20261122090100_constraints_and_audit.sql` adds the CHECK of the leg
   statuses - the rows that carry another status have to be fixed first.
2. The item 8 migration (`20261122090200_security_hardening.sql`) revokes the
   GLOBAL default EXECUTE-to-PUBLIC for the functions that are created LATER by
   the migration role (postgres).  **Any function that is created later by
   postgres - including by a future `create extension` that runs as postgres -
   gets NO PUBLIC execute and needs an explicit grant.**  Please flag this for
   Dennis's review.

## Out of scope

- **Hermes base-table reads -> PR6.**  Nothing of the hermes access matrix
  changes in this PR.
- **The PR1 migration row-security gap.**  PR1's migrations create the tables
  before `20261121090300_rls.sql` enables the row level security, so between
  two files a table briefly has no RLS.  This PR does NOT change that: it is
  text only, nothing changed.  It is noted here so that nobody reads the
  green PR1 suite as a proof that the migrations are safe to run one by one.

## Status

**The fixes of the PR2 round and the fixes of the review round 1 are in and the
suite is green**: `SUMMARY: planned=288 passed=288 failed=0`
(`docs/test-run-pr2-r1-after.txt`; the run of the PR2 round itself is in
`docs/test-run-pr2-after.txt` with its 273 tests).

The review point of Tommy on item 8 (rule 15s) is fixed as well: the migration
no longer creates the schema `tap` of the test toolkit and no longer grants
anything in it - the GLOBAL default revoke of the item 8 migration stays exactly
as it was - and the test toolkit grants its own EXECUTE in the LOCAL helpers.
`rg -n "tap" supabase/migrations/` prints nothing.

This PR carries the 47 new `P2-*` assertions of the tests commit, the 15 new
`R1-*` assertions of the review round 1 **and** the fixes of the 15 items: four
new migrations (the five applied migrations stay untouched) plus the one line of
the local stub for item 12.  All 27 assertions that failed on purpose before are
green; the 10 assertions that were the missing coverage of the rules that already
work (`P2-01f`, `P2-02a`, `P2-02b`, `P2-05c`, `P2-08c`, `P2-11c`, `P2-15c`,
`P2-15d`, `P2-15e`, `P2-15f`) stayed green.  Of the 15 assertions of the review
round 1, 14 were RED against the head 911a9c3 and are green now; the four
assertions of `P2-03` were reversed (the item-3 decision of PR2 is undone).

Before run of the PR2 round (`docs/test-run-pr2-before.txt`):

```
SUMMARY: planned=273 passed=246 failed=27
RESULT: FAIL
```

After run of the PR2 round (`docs/test-run-pr2-after.txt`):

```
SUMMARY: planned=273 passed=273 failed=0
RESULT: PASS
```

Proof of rule 15r at the head of the last code commit of the PR2 round
(`d1afae64c606d7b34e0541ddba55c34a3bf99a6c`) - the command and its real
output:

```
$ git rev-parse HEAD && bash scripts/test.sh | tail -3
d1afae64c606d7b34e0541ddba55c34a3bf99a6c
psql:supabase/migrations/20261122090000_workflow_guards.sql:475: NOTICE:  trigger "git_overrides_trg_guard" for relation "public.git_overrides" does not exist, skipping
psql:supabase/migrations/20261122090100_constraints_and_audit.sql:54: NOTICE:  constraint "legs_status_check" of relation "legs" does not exist, skipping
psql:supabase/migrations/20261122090100_constraints_and_audit.sql:89: NOTICE:  trigger "audit_log_trg_append_only_truncate" for relation "public.audit_log" does not exist, skipping

SUMMARY: planned=273 passed=273 failed=0
RESULT: PASS
```


## Review round 1 (Dennis, head 911a9c3)

Dennis reviewed the head `911a9c34daec38275cb8f779a3481538b6be99e4` (rule 15e and
15h): **one must-fix (item 3) and four should-fixes**.  The round is closed in
this branch - the tests first, then the fixes in ONE new migration, then this
description.

### The commits of the round

| commit | what it is |
| --- | --- |
| `aa38ba0` | the failing tests: the 15 `R1-*` assertions of `tests/12_review_r1.sql` and the reversal of the four `P2-03` assertions |
| `3aac52a` | the fixes: the new migration `supabase/migrations/20261122090300_review_r1.sql` and the README |
| (this commit) | this description |

### The findings, the root causes and the fixes

| # | Finding | Root cause | Fix | Test(s) | Result |
| --- | --- | --- | --- | --- | --- |
| M1 | item 3 breaks the renewal of a policy and the correction of a historical value | the strict item-3 rule had no way to tell a renewal or a downward correction apart from an increase, so the rule of the cover was applied to a delivered or a cancelled load as if it were still on the road | `20261122090300_review_r1.sql`: the skip of PR1 is back in BOTH GIT re-check loops - `and new.status not in ('cancelled','delivered')` in `private.loads_guard` and `join public.loads lo ... and lo.status not in ('cancelled','delivered')` in `private.vehicles_guard` | `R1-M1a` (the renewal of Dennis's repro `p2c` is stored), `R1-M1b` (the correction after the expiry is stored), `R1-M1c` (the re-activation is still fully checked), `R1-M1d` (an ACTIVE load is still checked), `P2-03a`..`P2-03d` (reversed) | fixed - the renewal and the correction are stored again, the activation and the active load are still checked |
| S1 (a) | item 9 is only half done - `operations` can still change `created_by` and `created_at` of a load after the insert | item 9 stamped the two values on the INSERT only - the UPDATE branch of the guard of the loads still copied the value of the client | `20261122090300_review_r1.sql`: the UPDATE branch of `private.loads_guard` restores `new.created_by := old.created_by;` and `new.created_at := old.created_at;` | `R1-S1a` (operations), `R1-S1b` (management), `R1-S1c` (finance, administration, hermes - the control) | fixed - the stored creator and the stored creation time are the ones of the server |
| S2 (b) | K-MF1 is still open - a consumed request can be set to `rejected` and back to `pending` | the guard of the approval requests had NO rule for a CONSUMED request, and the final-step lookups did not lock the row of the request | `20261122090300_review_r1.sql`: `private.approval_requests_guard` raises on any status change when `old.consumed_at is not null`, and the two final-step lookups of `private.transporters_guard` take the request `for update` | `R1-S2a` (consumed -> rejected), `R1-S2b` (consumed -> pending), `R1-S2c` (the `for update` of the lookups - the control) | fixed - a consumed request keeps its status and its decision, and two sessions can never take the same request |
| S5 (c) | `private.consume_approval_request()` returns normally when it changes 0 rows | the update of the request carried only `and consumed_at is null` and the function did not count the changed rows | `20261122090300_review_r1.sql`: the update carries `and status = 'approved'`, `get diagnostics v_rows = row_count` and the function raises unless exactly one row was changed - the marker of the consumption is deleted BEFORE the raise | `R1-S5a` (a request that is not approved), `R1-S5b` (a request that is consumed already) | fixed - both calls raise and nothing is consumed |
| S3 (e) | K-MF2 is still open - one UPDATE that changes the schedule AND the confirmation consumes the request without a confirmation | the confirmation branch consumed the request and the branch that clears the confirmation cleared it again, so the request was gone and nothing was confirmed | `20261122090300_review_r1.sql`: `private.transporters_guard` refuses an update that changes `payment_schedule` AND a confirmation field in the same statement | `R1-S3a` (the combined update is refused, nothing changes, the request is not consumed), `R1-S3b` (the schedule alone - the control), `R1-S3c` (the confirmation alone - the control) | fixed - the request survives a refused statement, the two single updates behave as before |
| S4 (d) | item 8 has a follow-up: every new object needs explicit grants | item 8 took the default privileges of `postgres` away, so a new function, table, sequence or extension has NO access at all - there is nothing to revoke, the grant has to be written down | `README.md`: the section "The grants of a new object (item 8)" - the RPCs, the RLS helpers, the pgTAP helpers, the auth hook (`grant execute ... to supabase_auth_admin`), the objects of the other roles and the READ-ONLY check of `pg_default_acl` on the build project | (documentation - no assertion) | done - the README carries the table of the grants and the read-only check; the check itself still needs Herman's OK |

### The test runs of the round

Before the fixes (`docs/test-run-pr2-r1-before.txt`) - the 14 RED assertions are
the new ones and the reversal of `P2-03`:

```
SUMMARY: planned=288 passed=274 failed=14
RESULT: FAIL
```

After the fixes (`docs/test-run-pr2-r1-after.txt`):

```
SUMMARY: planned=288 passed=288 failed=0
RESULT: PASS
```

The suite was run three times after the fixes (twice with `PGTZ` unset and once
with `PGTZ=UTC`) and every run ended with
`SUMMARY: planned=288 passed=288 failed=0` / `RESULT: PASS`.

Proof of rule 15r at the head of the last code commit of the round
(`3aac52ab5b919ca06786004197faabf64f43a695`) - the command and its real output:

```
$ git rev-parse HEAD && bash scripts/test.sh | tail -3
3aac52ab5b919ca06786004197faabf64f43a695
psql:supabase/migrations/20261122090000_workflow_guards.sql:475: NOTICE:  trigger "git_overrides_trg_guard" for relation "public.git_overrides" does not exist, skipping
psql:supabase/migrations/20261122090100_constraints_and_audit.sql:54: NOTICE:  constraint "legs_status_check" of relation "legs" does not exist, skipping
psql:supabase/migrations/20261122090100_constraints_and_audit.sql:89: NOTICE:  trigger "audit_log_trg_append_only_truncate" for relation "public.audit_log" does not exist, skipping

SUMMARY: planned=288 passed=288 failed=0
RESULT: PASS
```

### Item 3 is superseded

**The row of item 3 in the table "Root causes and fixes" above is superseded**:
the decision of PR2 ("FIX - remove the skip") is undone by Herman's decision in
the review round 1 - the skip of PR1 is back.  A delivered or a cancelled load
is HISTORY: it is not checked against the policy of today, so that the renewal
of a policy and the correction of a historical value are not blocked.  The four
assertions of `P2-03` keep their ids and now assert the skip instead of the
strict rule.  The rest of item 3 is unchanged: the locks of the GIT check, the
activation check and the positive controls.

### Carried over

- **`customers.created_at` is still client-settable (a note, not in scope).**
  Item 9 stamps the creator and the creation time of a LOAD and of a GIT
  override; the `customers.created_at` of the address book is still the value of
  the client.  It is a note for the next round - not a finding of Dennis and not
  a change of this round.
- **The read-only check of `pg_default_acl` on the build project still needs
  Herman's OK.**  The check is written down in the README (section "The grants
  of a new object (item 8)") and it changes NOTHING - it only reads the default
  privileges.  The local stub has no service_role and no supabase_admin, so the
  check has to run on the build project.
- **Hermes base-table reads -> PR6.**  Unchanged from PR1 - nothing of the
  hermes access matrix changes in this PR.
- **The migration-time RLS note.**  PR1's migrations create the tables before
  `20261121090300_rls.sql` enables the row level security, so between two files
  a table briefly has no RLS.  Unchanged - it is text only, nothing changed.
