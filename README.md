# TMS PR1 - database security framework

Database layer for PR1 of the Esmar TMS (transport management system) of a freight
broker: the schema, the row-level-security framework, the loadcon numbering, the
GIT hard block and a plain-SQL test suite that proves the rules.

**PR3 (the onboarding records) is built**: the suite has 737 tests - the 288
tests of PR1 and PR2 and 449 new ones (the onboarding records, the Storage
objects, the delivered lock and the carried-over fixes).  The migrations of
PR3 are the four new files of `supabase/migrations/` (the records, the rules,
the Storage objects and the delivered lock) and the run against them is green
except for four assertions that contradict themselves or another rule:
`SUMMARY: planned=737 passed=733 failed=4` (see
`docs/test-run-pr3-after.txt`).

The four red assertions:
* `P3-01: public.loads carries no new column (decision D2)` - D2 says "no new
  columns on loads (customer_reference / request details / commercial
  requirements)", but the assertion compares the columns of `public.loads`
  with an EXACT list, and D7 needs `public.loads.edit_reason` (the reason of
  a management edit of a delivered load, `P3-06k`).  The two rules contradict
  each other; the lock of D7 (Herman, 22 Nov 10:22 SAST) is implemented and
  the assertion of D2 stays red.
* `P3-03-21` and `P3-03-22` (the audit row of a checklist item) - the fixture
  of the file writes a SECOND checklist item with the document type
  'pod_photo' for the same customer, and `P3-01` requires the uniqueness of
  (customer_id, document_type): the insert is refused by the uniqueness, so
  the audit row can not be written.
* `P3-04p` (the upload of a document confirms nothing) - the positive control
  `P3-04l` of the same file confirms the payment schedule of the transporter
  `e1000000-...-004` BEFORE, so the assertion finds a confirmed schedule that
  the upload of the document did not cause.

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
| `supabase/migrations/*.sql` | the real migrations, applied in filename order. They never touch the `auth` schema, so they stay valid on real Supabase. |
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
| `tests/concurrency.sh` | 4 parallel sessions x 25 loads -> 100 unique loadcons. |
| `scripts/test.sh` | the runner. |

## Running the tests

```bash
scripts/test.sh
```

Needs a local PostgreSQL 17 on the socket `/tmp`, port `54329`, user `postgres`,
trust authentication. Override with `PGHOST`, `PGPORT`, `PGUSER`, `PGDATABASE`
(default database `tms_test`).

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

## The CHECK constraints of a new migration

A new CHECK constraint **validates the rows that already exist** - PostgreSQL
checks the existing rows when the constraint is added, unless it is declared
`NOT VALID`.  There is no `NOT VALID` in this schema, so a migration that adds
a CHECK constraint can BLOCK an upgrade: the deployment has to reconcile the
incompatible existing values first (or the migration has to fix them itself).
The test suite proves the rule on an empty database and on a seeded one; the
upgrade path of a live project has to be checked on the build project with
Herman's OK.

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
