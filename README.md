# TMS PR1 - database security framework

Database layer for PR1 of the Esmar TMS (transport management system) of a freight
broker: the schema, the row-level-security framework, the loadcon numbering, the
GIT hard block and a plain-SQL test suite that proves the rules.

**The schema is in place and the suite of the review rounds 1, 2 and 3 is green**: the
suite has 226 tests.  The 215 tests of the rounds 1, 2 and 3 all pass; the 11 new
tests of review round 4 come on top of them: the 6 `R4-A*` assertions of the
single-use guard of the approval requests PASS on the current code (the guard already
works - they are the missing coverage, not a finding) and the 2 `R4-B*` assertions
of the override reason refuse a reason of ten NEXT LINEs.  `R4-B1` (ten NEXT LINEs
plus one letter) fails on purpose and becomes green with the round 4 fix
(`SUMMARY: planned=226 passed=225 failed=1`, see `docs/test-run-r4-before.txt`).
The `R1-*` and `R2-*` tests of the review rounds are ordinary tests of that suite -
they are not failing tests any more - and the negative amount tests of Herman's
rule carry the prefix `H-1:`.  The migrations in `supabase/migrations/` are applied
in filename order and they never touch the schema `auth`, so they stay valid on a
real Supabase project.

## Layout

| path | what it is |
| --- | --- |
| `supabase/local/00_supabase_stub.sql` | LOCAL ONLY imitation of Supabase (`anon` / `authenticated` / `service_role`, schema `auth`, `auth.users`, `auth.uid()`, `auth.jwt()`). Never deployed. |
| `supabase/migrations/*.sql` | the real migrations, applied in filename order. They never touch the `auth` schema, so they stay valid on real Supabase. |
| `tests/helpers.sql` | the `tap` helper toolkit (`tap.ok`, `tap.is_count`, `tap.throws`, `tap.lives`, `tap.login`, ...). |
| `tests/seed.sql` | shared seed data (made-up users, customers, transporters, vehicles, loads, legs, leg financials). |
| `tests/NN_*.sql` | the test files, one per area, each with `-- plan: N` in the first line. |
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
