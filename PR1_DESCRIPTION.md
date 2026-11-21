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
| `tests/concurrency.sh` | 4 parallel sessions x 25 loads end up with 100 distinct loadcons |

## The test results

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
