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

## Out of scope

- **Hermes base-table reads -> PR6.**  Nothing of the hermes access matrix
  changes in this PR.
- **The PR1 migration row-security gap.**  PR1's migrations create the tables
  before `20261121090300_rls.sql` enables the row level security, so between
  two files a table briefly has no RLS.  This PR does NOT change that: it is
  text only, nothing changed.  It is noted here so that nobody reads the
  green PR1 suite as a proof that the migrations are safe to run one by one.

## Status

Tests first committed, fixes next.

This PR contains **only the tests** - no change under `supabase/` at all.  The
suite grew from 226 to 273 tests: the 226 old tests all pass and 27 of the 47
new `P2-*` assertions fail on purpose - they are the RED tests of the 15 items
above.  The other 10 new assertions pass today; they are the missing coverage
of the rules that already work (`P2-01f`, `P2-02a`, `P2-02b`, `P2-05c`,
`P2-08c`, `P2-11c`, `P2-15c`, `P2-15d`, `P2-15e`, `P2-15f`).

The fixes come next, in three new migrations
(`20261122090000_workflow_guards.sql`, `20261122090100_constraints_and_audit.sql`,
`20261122090200_security_hardening.sql`) plus the one-line change of the local
stub for item 12.  The five applied migrations stay untouched.

Before run (`docs/test-run-pr2-before.txt`):

```
SUMMARY: planned=273 passed=246 failed=27
RESULT: FAIL
```
