# TMS PR1 - database security framework

Database layer for PR1 of the Esmar TMS (transport management system) of a freight
broker: the schema, the row-level-security framework, the loadcon numbering, the
GIT hard block and a plain-SQL test suite that proves the rules.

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
assertions are RED against the head 911a9c3:
`SUMMARY: planned=288 passed=274 failed=14` (see
`docs/test-run-pr2-r1-before.txt`).  The fixes of the review round 1 land in
`supabase/migrations/20261122090300_review_r1.sql`.

## Layout

| path | what it is |
| --- | --- |
| `supabase/local/00_supabase_stub.sql` | LOCAL ONLY imitation of Supabase (`anon` / `authenticated` / `service_role`, schema `auth`, `auth.users`, `auth.uid()`, `auth.jwt()`). Never deployed. |
| `supabase/migrations/*.sql` | the real migrations, applied in filename order. They never touch the `auth` schema, so they stay valid on real Supabase. |
| `tests/helpers.sql` | the `tap` helper toolkit (`tap.ok`, `tap.is_count`, `tap.throws`, `tap.lives`, `tap.login`, ...). |
| `tests/seed.sql` | shared seed data (made-up users, customers, transporters, vehicles, loads, legs, leg financials). |
| `tests/NN_*.sql` | the test files, one per area, each with `-- plan: N` in the first line. |
| `tests/11_pr2_should_fixes.sql` | the RED tests of the PR1 review should-fixes (the `P2-*` assertions). |
| `tests/12_review_r1.sql` | the tests of the review round 1 of PR2 (the `R1-*` assertions): the must-fix M1 and the should-fixes S1, S2, S3 and S5. |
| `tests/concurrency.sh` | 4 parallel sessions x 25 loads -> 100 unique loadcons. |
| `scripts/test.sh` | the runner. |

## Running the tests

```bash
scripts/test.sh
```

Needs a local PostgreSQL 17 on the socket `/tmp`, port `54329`, user `postgres`,
trust authentication. Override with `PGHOST`, `PGPORT`, `PGUSER`, `PGDATABASE`
(default database `tms_test`).

The runner drops and recreates `tms_test`, applies the local Supabase stub, applies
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
