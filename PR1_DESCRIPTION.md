# PR1 - database security framework (Esmar TMS)

Branch: `tommy/pr1-framework` - the database layer of PR1 of the
transport management system of a freight broker. All data in this repository is
made up.

## Summary

PR1 puts the rules of the business into the database, so that the application
cannot get them wrong:

* the role of a user lives in ONE table (`app_users`) and nowhere else - never
  in the user metadata, never in the jwt claims;
* every table of the schema `public` has row level security enabled, and every
  policy looks the role of the caller up through `private.current_app_role()`;
* `anon` gets nothing at all, `authenticated` gets exactly the privileges of
  the access matrix - granted explicitly, never by default;
* the loadcon (the load confirmation number) is issued by the database and can
  never be typed in, changed or reused;
* the GIT (goods in transit) block fails closed in the database;
* every change is written to an append only `audit_log`.

The whole rule set is proved by a plain SQL test suite (no pgTAP) that runs
against a local PostgreSQL and a local only imitation of Supabase.

## Plan on record

* Plan v3 was approved by Herman on 21 Nov 2026 at 18:06 SAST.
* Max's phase split is the split that this PR follows: phase 1 is the office
  operations, the onboarding records, the loads and the legs, the POD
  completion, the margin, the exports and the controlled Hermes connection;
  phase 2 is the external customer and transporter logins and dashboards, the
  invoicing, the banking details, the compliance alerts and blocking (except
  the GIT, which is phase 1), the matching of the invoice and the Sage One CSV
  export.
* Dennis said that plan v3 is fine to build from (21 Nov 2026).
* Currency: ZAR and USD only.

## Phase 1 as Max locked it

* The address book: the customers and the transporters, with their Sage One
  code and name.
* The cargo details of a load.
* The depot and the Ops controller are two fields on a load: the depot and the
  Operations person (the controller) responsible - it is not a screen.
* When the load confirmation was sent is a date/time field on the load that
  records when the loadcon document was sent to the transporter - it is not the
  loadcon number itself.
* A basic status per leg.
* The GIT and the licence fields.
* The incident log is the notes field only - there is no incident table in
  phase 1.
* The matching of the invoice moves to phase 2.
* The Sage One customer and supplier code and name are stored ONCE, on
  `customers` and on `transporters`. The Sage CSV export moves to phase 2.
* Those business fields arrive in PR2 and PR3 - PR1 only has the minimal tables
  that the security rules need.

## PR1 scope

* **Roles.** The app roles are `finance`, `administration`, `operations`,
  `management`, `hermes`, `customer`, `transporter`. Hermes is the AI
  assistant's own login: an ordinary `authenticated` login with the app role
  `hermes` - it is NOT administration.
* **The role lookup.** `app_users(user_id, role, active, customer_id,
  transporter_id, created_at)`. The role of the caller is read through
  `private.current_app_role()` - a SECURITY DEFINER, STABLE function in the non
  exposed schema `private` with an empty search path. The user metadata and the
  jwt claims are never used for a decision.
* **Who may change a role.** Only management. Nobody - management included -
  may change their OWN role, their own active flag or their own association.
  A user may read their own `app_users` row, management reads all of them.
* **Default deny.** RLS on every table of the schema `public`. No policy is a
  blanket `true` and no policy only checks that `auth.uid()` is not null.
  `anon` gets no privileges on any table, view, sequence or function. A login
  without an `app_users` row sees zero rows everywhere and inserts nowhere. The
  customer and the transporter users (phase 2) see zero rows everywhere and
  insert nowhere. No DELETE grants on the business tables - a record is
  cancelled, not deleted.
* **The money.** The money lives in ONE place: `leg_financials`. `loads` and
  `legs` carry no rate, cost, margin, price or amount column at all. The
  amounts are `numeric`, never a float.
* **The access matrix.** `customers`, `transporters`, `transporter_vehicles`:
  read for every office role (hermes included), written by administration and
  management. `loads`, `legs`: read for every office role, written by
  operations and management. `leg_financials`: finance and management read
  everything and write everything, operations reads and writes only the rows it
  entered and may not touch a row once it is locked - only finance and
  management may set `locked_at` and change a locked row. Administration and
  hermes get nothing. `leg_margins` (the view): finance and management only.
  `approval_requests`: every office role and hermes may raise one, only
  management decides a transporter approval, only finance or management decides
  a payment schedule confirmation, hermes never decides. `git_overrides`:
  management writes them, every office role reads them. `audit_log`: management
  reads it, nobody writes it.
* **Currency.** ZAR and USD only - no BWP. A USD amount needs a rate and the
  date of that rate.
* **The audit trail.** One generic trigger on `app_users`, `customers`,
  `transporters`, `transporter_vehicles`, `loads`, `legs`, `leg_financials`,
  `approval_requests` and `git_overrides`. It records `auth.uid()` as the actor
  and the app role of the actor. `audit_log` is append only, not even for the
  owner of the table, and there is no INSERT grant for anybody.
* **The approvals.** A transporter only becomes `approved` with an approved
  `transporter_approval` request and management. A payment schedule is only
  confirmed by finance or management with an approved
  `payment_schedule_confirmation` request. The requester may never decide their
  own request (a CHECK and a trigger).
* **The hermes blocks.** Hermes may not approve a transporter, may not confirm a
  payment schedule, may not touch `leg_financials` (read or write), may not
  lock a row, may not change `loads` or `legs` (including the loadcon and the
  assignments) and may not read the margin. The errors say `hermes`.
* **The loadcon.** `LC-YYMM-NNNN` / `ML-YYMM-NNNN`, LC and ML share ONE
  running number per month, the counter resets every month, four digits, the
  counter only goes up (a cancelled load keeps its number), the number is never
  typed in by a person, the loadcon and the kind can never be changed, a load
  can never be deleted and after 9999 loads in a month no further loadcon is
  issued. The month comes from Africa/Johannesburg local time.
* **The leg count at the activation.** An LC needs exactly one leg, an ML needs
  two or more, zero legs is never enough, a draft may have fewer legs and an
  activated LC does not get a second leg.
* **The GIT block.** A leg with a vehicle assigned is refused unless the
  vehicle has a GIT policy that covers the load: missing load value, missing
  policy (number, cover limit or expiry), expired policy, expiry before the
  delivery date, or a load value above the cover limit. The same check runs
  again on every edit that can break it - the load value, the delivery date,
  the vehicle of a leg and the cover limit, the expiry and the policy number
  of a vehicle. Only management may insert an override, the reason may not be
  blank and has to be at least 10 characters, and the override is written to the
  audit trail.

## Supabase project settings assumed

* **"Auto-grant API access to new tables": OFF.** The migrations therefore
  grant every table, view, sequence and function privilege to `authenticated`
  EXPLICITLY. Hermes is an `authenticated` login with the app role `hermes` -
  the RLS and the triggers restrict it, not a separate role.
* **"Auto-enable RLS": ON.** Every table that the migrations create has
  `ALTER TABLE ... ENABLE ROW LEVEL SECURITY` in the migration itself, so the
  table is never unprotected, not even for the moment between the CREATE and
  the ALTER.
* **Open sign-ups: OFF.** A login without an `app_users` row sees zero rows
  everywhere and inserts nowhere.
* **`anon` gets NOTHING.** Every table, view, sequence and function of the
  schema `public` is revoked from `anon` AND from `PUBLIC` (Postgres grants
  EXECUTE on a new function to PUBLIC by default - that default is revoked),
  and `ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ... FROM anon,
  public` makes sure that a table created later is not handed over by accident.
  The functions of the schema `private` and the trigger functions are not
  executable by `anon` and not by PUBLIC.
* The local stub imitates the WORST case of stock Supabase
  (`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES/SEQUENCES/
  FUNCTIONS TO anon, authenticated`), so the migrations are proved to REVOKE
  those privileges again.

## Not in PR1

* Storage bucket policies - they need the real Supabase project (plan step 8),
  they are not in this repository.
* The Hermes allowlisted functions - PR6.
* The POD gating ("no paperwork, no payment") - PR4.
* The GIT 30-day expiry list for Ops - a later PR.
* The concurrency test uses 4 local sessions only.
* The full business fields of the loads, the legs and the address book -
  PR2 and PR3.

## The PR step list

| PR | what it is |
| --- | --- |
| PR1 | the database security framework: the schema, the roles, the RLS, the loadcon, the GIT block, the audit trail (this PR) |
| PR2 | the full business fields of the loads and the legs (the cargo details) |
| PR3 | the address book, the depot and the Ops controller |
| PR4 | the POD gating: no paperwork, no payment |
| PR5 | the Sage One CSV export of the customers and the suppliers |
| PR6 | the Hermes allowlisted functions |
| PR7 | the invoicing and the matching of the invoice (phase 2) |

## How to test

```bash
scripts/test.sh
```

The runner drops and recreates the database `tms_test`, applies the local only
Supabase stub (`supabase/local/00_supabase_stub.sql`), applies every migration
in `supabase/migrations/` in filename order, runs every `tests/NN_*.sql` file
(each in its own `begin ... rollback` transaction) and finally
`tests/concurrency.sh`.

Environment: a local PostgreSQL 17 on the socket `/tmp`, port `54329`, user
`postgres`, trust authentication. Override with `PGHOST`, `PGPORT`, `PGUSER`,
`PGDATABASE`. There is no Docker and no Supabase CLI here, so
`supabase/local/` imitates the part of Supabase that the rules depend on. The
migrations themselves never create anything inside the `auth` schema, so they
stay valid on a real Supabase project.

The runner counts the lines that start with `ok ` / `not ok `, prints

```
SUMMARY: planned=X passed=Y failed=Z
```

and exits non-zero unless `passed == planned` and `failed == 0`.

## The test list

| file | what it proves |
| --- | --- |
| `tests/01_roles.sql` | the roles work: every office role reads what the matrix allows, administration may not insert a load, operations may not insert a customer, nobody may change their own role and only management may change `app_users` |
| `tests/02_default_deny.sql` | RLS on every public table, no blanket policy, `anon` has no table privileges, a login without an `app_users` row sees nothing and inserts nothing (also with a user metadata that claims management), the customer and the transporter users see nothing, no DELETE grant |
| `tests/03_money.sql` | the money lives in `leg_financials` only, finance and management read everything, operations only its own rows and only before the lock, hermes and administration see nothing, the margin view is exact and only for finance and management, no float columns, only ZAR and USD |
| `tests/04_audit.sql` | every insert and update writes an audit row with the right actor and actor role, `audit_log` is append only (not even for postgres), nobody writes it by hand, management reads it and operations does not |
| `tests/05_approvals_hermes.sql` | the requester may not decide their own request, hermes may not decide anything, administration may not approve a transporter, management may, a transporter may not become approved without an approved request, the payment schedule rules, hermes may raise a request but may not touch loads, legs or the money |
| `tests/06_loadcon.sql` | the format, the shared monthly number, a typed loadcon is refused, the loadcon and the kind can never change, a load can never be deleted, a cancelled load keeps its number, the Africa/Johannesburg month, the 9999 limit |
| `tests/07_legs_activation.sql` | the leg count at the activation (LC 1, ML 2 or more, never 0), a draft may have fewer legs, an activated LC gets no second leg, (load_id, seq) is unique, a vehicle must belong to the transporter of the leg, `related_load_id` links two loads |
| `tests/08_git.sql` | the GIT block on every rule (expired, expires before the delivery date, value above the cover, missing value, missing policy), the re-check on every edit that can break it, only management may override, the reason is required and has to be long enough, the override lets the assignment through and lands in the audit trail |
| `tests/09_grants_anon.sql` | the addendum (Dennis 18:12): `anon` has no SELECT, no INSERT and no privilege at all on any public table or view - in the catalog and in a real attempt - no EXECUTE on any function of `public` or `private`, no function executable by PUBLIC, no USAGE on `private`, and `authenticated` has no privilege on `private.loadcon_counters` |
| `tests/10_single_use_guard.sql` | the single-use guard of the approval requests (review round 4): no role may insert an approval request with `consumed_at` / `consumed_by` set, no role may write the two fields on an approved request, no role may execute `private.consume_approval_request()` and no role may select, insert or delete on `private.approval_consumption_writes` |
| `tests/concurrency.sh` | 4 parallel sessions x 25 loads end up with 100 distinct loadcons |

## The test results

The suite has **226** tests today (after the review round 4). The two runs
below are the historical records of the round-1 suite (144 tests) and they are
kept exactly as they were written - the round-1, round-2, round-3 and round-4
runs are in "Review round 1 fixes", "Review round 2 fixes", "Review round 3
fixes" and "Review round 4 fixes" below.

Before the migrations (`docs/test-run-before.txt`): planned 144, passed 5,
failed 139.

```
SUMMARY: planned=144 passed=5 failed=139
```

The 5 that passed were the `anon` and grant assertions - they pass vacuously
when no tables or functions exist yet.

After the migrations (`docs/test-run-after.txt`): planned 144, passed 144,
failed 0.

```
SUMMARY: planned=144 passed=144 failed=0
```

## Rollback

There is no data to keep and no data to lose - PR1 only creates the schema
objects. A rollback drops the new objects:

```sql
drop view if exists public.leg_margins;
drop table if exists public.audit_log, public.git_overrides,
                    public.approval_requests, public.leg_financials,
                    public.legs, public.loads, public.transporter_vehicles,
                    public.transporters, public.customers, public.app_users;
drop table if exists private.loadcon_counters;
drop schema if exists private cascade;
drop type if exists public.app_role;
```

The grants of the `auth` schema and the roles `anon` / `authenticated` /
`service_role` are left alone - they belong to the platform, not to this PR.

## Review notes for Dennis

* **The Supabase auth is a local stub.** `supabase/local/00_supabase_stub.sql`
  creates the roles `anon`, `authenticated` and `service_role`, the schema
  `auth`, the table `auth.users` and the functions `auth.uid()` and
  `auth.jwt()` exactly as Supabase behaves. It is LOCAL ONLY and is never
  deployed. The migrations never touch the schema `auth`, so they run on a real
  project unchanged.
* **The stub imitates the worst case.** It grants ALL on new tables, sequences
  and functions of the schema `public` to `anon` and `authenticated`, like
  stock Supabase, so that the migrations are proved to REVOKE those
  privileges instead of relying on a project setting that may change.
* **Open point 1 - the `private` schema.** The counter `loadcon_counters` and
  all the functions live there. `authenticated` gets `USAGE` on the schema (it
  has to call `private.current_app_role()` from the policies) but no privilege
  on any table of it. If you would rather have the whole schema closed, the
  policies would have to be moved into a SECURITY DEFINER function in the
  schema `public` - that is a bigger change and was not made here.
* **Open point 2 - the margin view.** `leg_margins` checks the role of the
  caller inside the view (a view cannot have a policy). It runs as the owner of
  the view, so the margin of a leg is computed over all the rows and then
  filtered by the role. The alternative - a SECURITY DEFINER function behind
  the view - is more code and was not needed.
* **Open point 3 - the customer and the transporter users.** They see zero rows
  everywhere, including their own `app_users` row, because the brief says
  "zero rows everywhere" for phase 2 users. Their own row becomes readable in
  phase 2, when they get their own screens.
* **Open point 4 - the transport policy of a vehicle.** The access matrix gives
  `transporter_vehicles` to administration and management, so the GIT re-check
  on a vehicle is exercised by management. Operations may not write a vehicle
  at all.
* **Currency:** ZAR and USD only.

## Review round 1 fixes (Dennis, 21 Nov 2026)

Dennis reviewed the PR on 21 Nov 2026 (his 15e/15h pass of `21c54c1`) and found
8 must-fixes and a list of should-fixes. All 8 must-fixes are fixed here.

Two commits, in this order:

* `0b2056f` - the failing tests first. 20 new `R1-*` assertions were added and
  the suite was run and recorded as a FAIL. The test dates were made relative
  to `current_date` and the runner now reads the planned number of the
  concurrency test from its `# plan: N` line.
* `50fba9f` - the fixes. Only `supabase/migrations/` and the after-run record
  changed. No test was changed.

Before the fix (`docs/test-run-mustfix-before.txt`):

```
SUMMARY: planned=168 passed=148 failed=20
RESULT: FAIL
```

All 144 old tests and the 4 R1 setup lines passed; the 20 new R1 assertions
failed. After the fix (`docs/test-run-mustfix-after.txt`):

```
SUMMARY: planned=168 passed=168 failed=0
RESULT: PASS
```

The after-run was repeated 3 times and was green every time.

### The 8 must-fixes

| # | Must-fix | Root cause (15q) | Fix | Test(s) |
| --- | --- | --- | --- | --- |
| 1 | An approval request could be re-pointed at another target, a requester could approve their own request by moving `requested_by`, and the client could write `decided_by` / `decided_at` itself. | The `approval_requests` guard did not protect `requested_by`, `target_id` and `operation`, and it accepted a client written `decided_by` / `decided_at`. | `private.approval_requests_guard` refuses an UPDATE that changes `requested_by`, `target_id` or `operation`, and refuses a client written `decided_by` / `decided_at` outside the decision branch. The decision branch takes `decided_by` from `auth.uid()` and `decided_at` from `now()`. | `R1-1` x4 |
| 2 | A transporter could be inserted as already approved, its approval fields could be forged on the insert, and a changed payment schedule kept its confirmation. | The `transporters` guard ran on UPDATE only and trusted the client for `approved_by` and `payment_schedule_confirmed_by`. | `private.transporters_guard` gets a BEFORE INSERT branch that forces the status to `draft` (or `pending_approval`) and NULLs `approved_by`, `approved_at`, `payment_schedule_confirmed_by` and `payment_schedule_confirmed_at`. On UPDATE the approver and the confirmer come from `auth.uid()`, never from the client, and a changed `payment_schedule` clears the confirmation. | `R1-2` x5 |
| 3 | Operations could unlock a finance-locked money row and change it, could insert a money row that was already locked, and could name the user that entered the row. | The `leg_financials` UPDATE policy checked `locked_at` only in the WITH CHECK clause (on the new row) and not in the USING clause, and the INSERT took the client's `locked_at`, `locked_by` and `entered_by`. | `private.leg_financials_guard` (BEFORE INSERT) forces `entered_by` to `auth.uid()` and NULLs the lock fields. The UPDATE policy of `leg_financials` now also requires `locked_at is null` in the USING clause. | `R1-3` x3 |
| 4 | A leg could be moved to another load and skip the GIT check and the leg count rule. | `legs_guard` never looked at `load_id` on an UPDATE. | `private.legs_guard`: a leg may never be moved to another load. | `R1-4` x2 |
| 5 | A vehicle that was on a leg could be moved to another transporter. | The vehicle guard never looked at `transporter_id`. | `private.vehicles_guard`: a vehicle that is on a leg may not be moved to another transporter. | `R1-5` x1 |
| 6 | A vehicle with an empty or a blank (spaces only) GIT policy number passed the missing policy check. | The GIT check tested "v_policy is null" only. | `private.git_check_leg`: a policy number that is empty or only blanks is a missing policy number (`nullif(btrim(policy), '') is null`). | `R1-6` x2 |
| 7 | A load could be inserted as `active` and skip the activation checks (the leg count and the GIT check). | `loads_guard` ran on UPDATE only. | `private.loads_guard`: a BEFORE INSERT branch forces the status to `draft`. | `R1-7` x2 |
| 8 | Two sessions could interleave and commit a leg whose load is worth more than the cover of its vehicle. | The GIT checks took no row locks. | `private.git_lock_leg`: the load row is locked FOR UPDATE and the vehicle row FOR SHARE before the GIT check. The load value, the delivery date and the policy re-check paths take the same locks, so the race fails closed. | `R1-8` x1 |

### Should-fix

Done in this round:

* the test dates are relative to `current_date` instead of fixed dates that
  went stale;
* `leg_margins` casts to a plain `numeric` instead of `numeric(18,2)`.

Still open (next round, nothing was changed for them here):

* the GIT "expired" test uses `current_date` (UTC) and not the SAST date;
* the default privileges for future tables of `public` and for future functions
  of `private`;
* `git_overrides.created_by` / `created_at` and `loads.created_by` are still
  trusted from the client;
* an approved request can be reused;
* the money columns accept negatives (this needs Herman: credit notes?);
* the owner of `audit_log` can still TRUNCATE it;
* the migration gap: the PR text says "no unprotected moment", but the RLS is
  enabled in a later migration than the CREATE TABLE;
* Hermes reads the base tables until PR6;
* `legs.status` has no check constraint;
* the stub makes `authenticated` a member of `anon`.

### A note for the 15h pass

The new cross-locking (the load FOR UPDATE, then the vehicle FOR SHARE) can
deadlock with a concurrent change of the vehicle cover. PostgreSQL aborts one
of the two transactions, so it fails closed.

## Review round 2 fixes (Dennis, 21 Nov 2026)

Dennis reviewed the PR head `e70833c` on 21 Nov 2026 (his 15e/15h pass of the
round-1 result) and found 3 new must-fixes and a list of should-fixes. All 3
must-fixes are fixed here, and 6 of the should-fixes came with them.

Four commits, in this order:

* `b5e1f3e` - the failing tests first. 31 new assertions: the 26 `R2-*`
  assertions (all of them red on the schema of `e70833c`), 4 `setup (R2)`
  lines and the strengthened `R1-8` assertion (that one is green before and
  after - it only proves that the race really failed closed).
* `abe3f6d` - the fixes. Only `supabase/migrations/` and the after-run record
  changed. No test was changed.
* `d1fe30e` - a test fix: the actor of the R1-2 test was wrong (see below).
  The assertion itself is unchanged.
* `5b2313a` - a follow-up fix: finance may never change the payment schedule
  and the state dependent condition is gone.

Before the fix (`docs/test-run-r2-before.txt`):

```
SUMMARY: planned=199 passed=173 failed=26
RESULT: FAIL
```

After the fix (`docs/test-run-r2-after.txt`):

```
SUMMARY: planned=199 passed=199 failed=0
RESULT: PASS
```

The after-run was repeated 3 times and was green every time.

### The 3 must-fixes and Herman's rule

| # | Must-fix | Root cause (15q) | Fix | Test(s) |
| --- | --- | --- | --- | --- |
| 1 | A policy number that holds nothing but a tab, a newline, a CRLF or a no-break space still passed the "missing policy" check, so the vehicle was accepted and the assignment to the leg went through. | `private.git_check_leg` decided that a policy number was missing with `btrim()`, and `btrim()` strips the spaces only - every other whitespace character survived it. | `private.git_check_leg` strips the whole Unicode whitespace class (`[[:space:]]` plus U+00A0, U+1680, U+2000-200B, U+2028, U+2029, U+202F, U+205F, U+3000 and U+FEFF). A policy number that is empty after that strip is a missing policy number and the GIT block fails closed. | `R2-1` x7 (tab, newline, CRLF, no-break space, em space, ideographic space, zero width no-break space) |
| 2 | `NaN` was accepted as a number and PostgreSQL ranks `NaN` above every number, so "load value > cover" was FALSE for it: a vehicle with a NaN cover took a 99 999 999 ZAR load, and a NaN money row made the margin of a leg NaN. `Infinity` was accepted as well. | The money and cover columns carried no CHECK constraint at all. | CHECK constraints on `loads.load_value_zar`, `transporter_vehicles.git_cover_limit_zar`, `leg_financials.customer_rate_share` and `leg_financials.transporter_cost` (not null, not negative, not NaN, not Infinity) and on `leg_financials.usd_zar_rate` (greater than zero, not NaN, not Infinity) - `x < 'Infinity'` is FALSE for a NaN, so the check refuses a NaN too. `private.git_check_leg` fails closed on a cover that is not a finite number. | `R2-2` x6 (5 columns + Dennis's repro: a vehicle with a NaN cover may not take a 99 999 999 ZAR load) |
| 3 | The requester of an approval request could do the final step of their own request: the requester of a `transporter_approval` request could set the transporter to `approved` and `approved_by` was stamped with the requester. The same gap was in the confirmation of the payment schedule. | The approval branch of `private.transporters_guard` accepted ANY approved request for the transporter and stamped `approved_by = auth.uid()` - it never compared the requester with the caller. | Both `exists` checks now require `r.requested_by <> auth.uid()` and `r.decided_by = auth.uid()`: the requester may never do the final step, the decider of the request does it and is the approver. | `R2-3` x3 (the requester may not approve, the requester may not confirm, the decider may and is the approver) |
| H | The money columns accepted a negative amount. This was a round-1 should-fix that waited for Herman. | Herman ruled on 21 Nov 2026 at 20:44 SAST: no negative money amounts for now (credit notes are not in scope yet), so the columns carried no lower bound. | The CHECK constraints of row 2 now hold `>= 0` on the four amount/cover columns and `> 0` on `usd_zar_rate`; zero is still allowed. **This should-fix is CLOSED.** | `R2-3` x5 (one per column: the negative is refused and zero is still accepted) |

A note on the names: the negative amount tests in `tests/03_money.sql` carry the
prefix `R2-3:` as well, but they are Herman's rule, not Dennis's must-fix 3.
Dennis's must-fix 3 (the requester rule) is the `R2-3:` block in
`tests/05_approvals_hermes.sql`. The two blocks have the same prefix and sit
in different files.

### The R1-2 test actor (d1fe30e)

Dennis's should-fix "finance may not change the payment schedule" collided with
the R1-2 test: that test changed the payment schedule while logged in as
finance, so it proved the state dependent rule (finance may not change an
UNconfirmed schedule but may change a confirmed one). In the business
administration (or management) SETS the payment schedule and finance only
CONFIRMS it, so the actor of the test was wrong - the rule that the test
checks (a change clears the confirmation) is right.

In `d1fe30e` the change of the payment schedule in
`tests/05_approvals_hermes.sql` runs as administration (a `tap.logout()` /
`tap.login()` around the change, back to finance afterwards) and the
confirmation setup stays finance. The assertion is unchanged. The RLS and the
guards let administration update `transporters.payment_schedule`, so the
management fallback was not needed.

The state dependent condition itself was then removed in `5b2313a`: finance may
never change `transporters.payment_schedule` and never change
`transporters.id` - not even on a transporter whose schedule has not been
confirmed yet. A changed schedule still clears the confirmation, whoever
changes it (administration or management).

### Should-fix

Done in this round:

* finance may never change `transporters.payment_schedule` and never change
  `transporters.id` (`R2-S` x2);
* `locked_by` is forced to `auth.uid()` when a money row is locked - the client
  may not name somebody else (`R2-S` x2, finance and management);
* the reason of a GIT override holds at least 10 characters that are not
  whitespace - a reason of 10 newlines is refused (`R2-S` x1);
* the lock-order comment above `private.git_lock_leg` is corrected: the locks
  are NOT always taken in the same order (the vehicle-edit path locks the
  vehicle first and the load second), the opposite order can deadlock and it
  fails closed;
* the README test count (144 -> 199);
* `tests/concurrency.sh` R1-8 asserts the outcome of every session too -
  exactly one of the two race statements is refused with a GIT error and the
  other one succeeds.

Still open (next round, nothing was changed for them here):

* the GIT re-check skips delivered and cancelled loads;
* an approval request can be reset approved -> pending and keeps its old
  `decided_by`;
* a load can go draft -> delivered with 0 legs (the status transitions are not
  checked);
* the operations unlock attempt fails as a silent 0-row update - the front end
  must check the affected row count;
* the GIT "expired" test uses `current_date` (UTC) and not the SAST date;
* the default privileges for future tables of `public` and for future
  functions of `private`;
* `git_overrides.created_by` / `created_at` and `loads.created_by` are still
  trusted from the client;
* an approved request can be reused;
* the owner of `audit_log` can still TRUNCATE it;
* the migration gap: the PR text says "no unprotected moment", but the RLS is
  enabled in a later migration than the CREATE TABLE;
* Hermes reads the base tables until PR6;
* `legs.status` has no check constraint;
* the stub makes `authenticated` a member of `anon`.

### Herman's decision - the negative money rule is closed

Herman decided on 21 Nov 2026 at 20:44 SAST: no negative money amounts for
now. The round-1 should-fix "the money columns accept negatives (this needs
Herman: credit notes?)" is therefore **closed** - the four amount/cover columns
now have `>= 0` and `usd_zar_rate` has `> 0` (see the table above). Credit
notes, if they come, will be a separate decision.

## Review round 3 fixes (Dennis, 21 Nov 2026)

Dennis reviewed the PR head `28f817e` on 21 Nov 2026 (his 15e/15h pass of the
round-2 result) and found 1 must-fix and a list of should-fixes. The must-fix
is fixed here and 5 of the should-fixes came with it.

Two commits, in this order:

* `38d5b15` - the failing tests first. 16 new assertions were added: the 12
  `R3-*` assertions (6 of them red on the schema of `28f817e`) and the 4
  `setup (R3)` lines. The 5 negative-amount assertions of `tests/03_money.sql`
  were renamed from `R2-3:` to `H-1:` (a name only - the assertion and the
  count are unchanged). The suite was run and recorded as a FAIL.
* `2acd646` - the fixes. Only `supabase/migrations/` and the after-run record
  changed. No test was changed.

Before the fix (`docs/test-run-r3-before.txt`):

```
SUMMARY: planned=215 passed=209 failed=6
RESULT: FAIL
```

All 199 old tests pass. The 6 new assertions that carry a bug fail: `R3-1`,
`R3-2`, `R3-5`, `R3-7`, `R3-8` and `R3-S` (`locked_by is NULL while locked_at
is NULL`). The 6 positive `R3-*` assertions (`R3-3`, `R3-4`, `R3-6`, `R3-9`,
`R3-10` and `R3-S` finance as the requester) and the 4 setup lines pass before
the fix as well - they prove that the fix does not close the door on the valid
cases.

After the fix (`docs/test-run-r3-after.txt`):

```
SUMMARY: planned=215 passed=215 failed=0
RESULT: PASS
```

### The must-fix and the should-fixes that came with it

| # | Finding | Root cause (15q) | Fix | Test(s) |
| --- | --- | --- | --- | --- |
| 1 | A GIT policy number that holds no letter and no digit was accepted: U+0085 (NEXT LINE), U+200B, U+FEFF, U+2060, U+180E, U+200C, U+200D, U+00AD, `---` and `.` all went past the "missing policy" block and the vehicle was assigned to the leg. | `private.git_check_leg` decided that a policy number was missing with the Unicode whitespace strip of round 2 (`[[:space:]]` plus the zero width characters). A policy number of three dashes or of a full stop holds no whitespace at all, so the strip left it alone and the leg was accepted. | `private.git_check_leg` decides that a policy number is missing with `coalesce(v_policy,'') !~ '[[:alnum:]]'` - a policy number that holds no letter and no digit is a missing policy number and the GIT block fails closed. The check sits in the GIT check itself, so it fires again on the vehicle edit of a vehicle on an active leg. | `R3-1` (leg insert) and `R3-2` (vehicle edit) |
| 2 | A GIT override reason of ten NEXT LINEs (U+0085), of ten zero width spaces or of ten dashes was accepted as a reason. | The reason was checked for a length of 10 characters that are not whitespace. Ten NEXT LINEs are not whitespace for that check, so the reason passed. | The reason has to hold at least one letter or one digit (`reason ~ '[[:alnum:]]'`), a CHECK constraint on `git_overrides`. The minimum length of 10 stays in force. | `R3-5` |
| 3 | An approved `approval_requests` row could carry a second approval: the same request approved a transporter a second time, or confirmed a payment schedule a second time. | Nothing recorded that a request had been used. The request carried no consumption state, so it was as good as new after the first approval. | `approval_requests` carries `consumed_at` / `consumed_by`. The final step (the approval of a transporter, the confirmation of a payment schedule) needs an approved request with `consumed_at is null` and consumes it in the same transaction (`private.consume_approval_request()`). The guard of the approval requests refuses every client write of the two fields. | `R3-7` (payment schedule) and `R3-8` (transporter) |
| 4 | A client could name the locker of a money row that was not locked (`locked_by` without `locked_at`). | `private.leg_financials_guard` forced `locked_by` only while `locked_at` was set, so the field was free on an unlocked row. | `private.leg_financials_guard` forces `locked_by` to NULL while `locked_at` is NULL. | `R3-S` |
| 5 | The rule "the requester of a `payment_schedule_confirmation` request may not confirm the payment schedule" was not covered by a test of its own - it was proved for a transporter approval only. | The coverage of the round-2 rule was incomplete. | No code change - a test only. Finance raises the request, management decides it, and finance as the requester may not carry the confirmation. The assertion passes before the fix as well - it is missing coverage, not a finding of its own. | `R3-S` (finance as the requester) |
| 6 | The 5 negative-amount assertions of `tests/03_money.sql` carried the name of Dennis's must-fix 3 of round 2 (`R2-3:`) although they are Herman's rule. | The name was never changed when Herman ruled on the negative money amounts. | The 5 assertions are renamed `H-1:` - a name only, the assertion and the count are unchanged. | `H-1` x5 (renamed) |

### The design note - how a single-use approval request is proved

* **The state of the request.** `approval_requests` carries `consumed_at` and
  `consumed_by`. A request that has carried an approval is consumed and may
  never carry a second one. A new request is needed for a new approval.
* **Who writes the consumption.** Only `private.consume_approval_request()` -
  a SECURITY DEFINER function in the schema `private`. It is called inside the
  transaction of the final step (the approval of a transporter, the confirmation
  of a payment schedule), so the consumption and the approval commit or roll
  back together. The client never writes the two fields.
* **How the guard tells the internal write from a client write.** The
  consumption write leaves a marker row for that request in
  `private.approval_consumption_writes` while it runs, and the marker is
  deleted again right after. The guard of the approval requests refuses a
  write of `consumed_at` / `consumed_by` unless the marker of that request is
  there. The schema `private` has no grants for the application roles - neither
  `authenticated` nor `anon` can read or write the marker - so only the
  database itself can produce it. A client can therefore neither forge a
  consumption nor consume a request by hand.
* **The transporter that leaves `approved`.** It carries no approver any more:
  `approved_by` and `approved_at` are cleared. The approval belongs to the
  state that was approved, so a transporter that is sent back to `draft` (or to
  `inactive`) must be approved again - and with a new request. This is what
  `R3-8` needs: the transporter leaves `approved`, and the same old request may
  not approve it a second time.
* **The locale of `[[:alnum:]]`.** The check matches the letters and the digits
  of the locale of the database. The local test database runs on `C.UTF-8`
  (`lc_collate = C.UTF-8`, `lc_ctype = C.UTF-8`), so `ПОЛИС-7` (Cyrillic) and
  `١٢٣٤` (Arabic-Indic digits) match, and `---`, `.` and U+0085 do not.
  Supabase uses a UTF-8 locale too - **Dennis may want to confirm that on the
  build project**, because the letters and the digits of the locale decide what
  `[[:alnum:]]` accepts.

### Should-fix

Done in this round:

* a GIT override reason has to hold a letter or a digit (`R3-5`);
* an approval request is single use - it may carry one approval only
  (`R3-7`, `R3-8`);
* the rule "the requester may not confirm the payment schedule" has a test of
  its own (`R3-S`);
* `locked_by` is NULL while `locked_at` is NULL (`R3-S`);
* the negative-amount assertions are renamed `H-1:` (`R2-3:` -> `H-1:`).

Still open (next round, nothing was changed for them here):

* the GIT re-check skips delivered and cancelled loads;
* an approval request can be reset approved -> pending and keeps its old
  `decided_by`;
* a load can go draft -> delivered with 0 legs (the status transitions are not
  checked);
* the operations unlock attempt fails as a silent 0-row update - the front end
  must check the affected row count;
* the GIT "expired" test uses `current_date` (UTC) and not the SAST date;
* the default privileges for future tables of `public` and for future
  functions of `private`;
* `git_overrides.created_by` / `created_at` and `loads.created_by` are still
  trusted from the client;
* the owner of `audit_log` can still TRUNCATE it;
* the migration gap: the PR text says "no unprotected moment", but the RLS is
  enabled in a later migration than the CREATE TABLE;
* Hermes reads the base tables until PR6;
* `legs.status` has no check constraint;
* the stub makes `authenticated` a member of `anon`.

The round-2 should-fix "an approved request can be reused" is therefore
**closed** - the request is consumed by the final step that uses it.

## Review round 4 fixes (Dennis, 21 Nov 2026)

Dennis reviewed the PR head `90a577c` on 21 Nov 2026 (his 15e/15h pass of the
round-3 result) and upgraded his K-MF3 finding to a **must-fix**: the single-use
guard of the approval requests works, but no test covered it.  Rule 15p makes a
test mandatory for a bug fix and for anything that touches security or data -
and the guard is both.  His should-fix of the round (the whitespace class of the
override reason) came with it.

Two commits, in this order:

* `87c4547` - the tests first. 11 new assertions were added: the 6 `R4-A*`
  assertions of the single-use guard, the 2 `R4-B*` assertions of the override
  reason and the 3 `setup (R4)` lines.  The 6 `R4-A*` assertions PASS on the
  schema of `90a577c` - the guard already works, they are the missing coverage
  and not a finding of their own - and `R4-B1` is the one assertion that is red
  on purpose.
* `36a8c6a` - the fix. Only `supabase/migrations/` and the after-run record
  changed. No test was changed.

Before the fix (`docs/test-run-r4-before.txt`):

```
SUMMARY: planned=226 passed=225 failed=1
RESULT: FAIL
```

All 215 old tests pass and all 6 `R4-A*` assertions of the single-use guard
pass on the current code.  The 1 failure is `R4-B1`: a reason of ten NEXT LINEs
(U+0085) plus one letter is accepted today.

After the fix (`docs/test-run-r4-after.txt`):

```
SUMMARY: planned=226 passed=226 failed=0
RESULT: PASS
```

The after-run was repeated twice more and was green every time.

### The must-fix and the should-fix

| # | Finding | Root cause (15q) | Fix | Test(s) |
| --- | --- | --- | --- | --- |
| 1 | K-MF3: the single-use guard of the approval requests was not covered by a test - a client that writes `consumed_at` / `consumed_by`, that calls `private.consume_approval_request()` or that writes the marker table `private.approval_consumption_writes` was never tried. | **No bug - the guard works.** The trigger `private.approval_requests_guard` refuses every client write of the two consumption fields unless the marker of the final step is there, the function that consumes a request is not executable by the application roles and the schema `private` has no grants for them. The gap was the COVERAGE. | No code change - a test only. `tests/10_single_use_guard.sql` tests every role (finance, administration, operations, management, hermes and anon) INSIDE one assertion, and the message of a failure names the role that got through. The assertion looks at the STORED value and never at the error alone. | `R4-A1`, `R4-A2`, `R4-A3`, `R4-A4a`, `R4-A4b`, `R4-A4c` - all green before the fix as well |
| 2 | A reason of ten NEXT LINEs (U+0085) plus one letter passed the 10-character check of the reason of a GIT override, although only ONE character of it is a reason. | The whitespace class of `git_overrides_reason_length_check` strips `[[:space:]]` plus an explicit list of the Unicode spaces - and U+0085 was not on that list. `[[:space:]]` does not match it under C and C.UTF-8 either, so the ten NEXT LINEs counted as ten real characters and the reason passed the check. | `\0085` is added to the character class of the check - the only copy of that class in the migrations (the policy number check uses the alnum rule of round 3, not a whitespace class). | `R4-B1` (red before the fix) and `R4-B2` (ten NEXT LINES alone - already refused by the alnum rule of round 3, and it stays refused) |

### What the new tests prove

* **Every role is inside one assertion.** The refusals are looped over finance,
  administration, operations, management, hermes and `anon` inside a single
  assertion, so the six `R4-A*` assertions are six statements about the guard
  and not thirty-six statements about the roles. The message of a failure names
  the role that got through.
* **The stored value decides, never the error alone.** A refusal may be an error
  (a missing grant, an RLS violation, the guard of the approval requests or the
  hermes block) or a silently ignored write. In both cases the assertion looks
  at the row: a request that is inserted with a consumption is stored with
  `consumed_at` / `consumed_by` NULL, an update of the consumption leaves the
  approved request NULL, and the request is not consumed by the attempts.
* **The two requests of the setup.** A `transporter_approval` request (which
  management may update) and a `payment_schedule_confirmation` request (which
  finance may update) are both tried, so that every role meets a request that it
  could otherwise update - the refusal is then the single-use guard and not the
  access matrix.
* **The tests are not vacuous.** They were proved against a deliberately broken
  schema: with the trigger of the guard dropped, with the function executable
  and with the marker table readable and writable, all six assertions fail and
  name the roles that got through. The schema of the repository was not changed
  for that proof - the breakage was made in the test database only.
* **The role of `anon` in the guard.** `anon` has no USAGE on the schema
  `public` and none on the schema `private`, so every attempt of `anon` is
  refused with "permission denied" before a rule of the guard is even reached.
  It is in the loop because "no role may do this" includes the role that has
  nothing at all.

### Should-fix

Done in this round:

* the single-use guard of the approval requests has a test of its own
  (`R4-A1` to `R4-A4c`);
* U+0085 (NEXT LINE) does not count toward the 10-character minimum of the
  reason of a GIT override (`R4-B1`).

Still open (next round, nothing was changed for them here):

* the GIT re-check skips delivered and cancelled loads;
* an approval request can be reset approved -> pending and keeps its old
  `decided_by`;
* a load can go draft -> delivered with 0 legs (the status transitions are not
  checked);
* the operations unlock attempt fails as a silent 0-row update - the front end
  must check the affected row count;
* the GIT "expired" test uses `current_date` (UTC) and not the SAST date;
* the default privileges for future tables of `public` and for future
  functions of `private`;
* `git_overrides.created_by` / `created_at` and `loads.created_by` are still
  trusted from the client;
* the owner of `audit_log` can still TRUNCATE it;
* the migration gap: the PR text says "no unprotected moment", but the RLS is
  enabled in a later migration than the CREATE TABLE;
* Hermes reads the base tables until PR6;
* `legs.status` has no check constraint;
* the stub makes `authenticated` a member of `anon`.
