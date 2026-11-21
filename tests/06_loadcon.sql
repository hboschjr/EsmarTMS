-- plan: 12
-- tests/06_loadcon.sql
--
-- The loadcon (load confirmation number) is issued by the database.
--
-- Format:  LC-YYMM-NNNN / ML-YYMM-NNNN
--   * LC and ML share ONE running number per month (LC-2611-0001 then
--     ML-2611-0002), the counter resets every month and never gives a number
--     out twice;
--   * YYMM comes from Africa/Johannesburg local time;
--   * a loadcon typed by a person is refused, the loadcon and the kind can
--     never be updated and a load can never be deleted;
--   * a cancelled load keeps its number - the next load gets a higher one;
--   * after 9999 loads in a month no further loadcon is issued.
--
-- House rules for this file:
--   * every statement that touches an application table runs INSIDE a helper,
--     so a missing table prints "not ok" instead of aborting the transaction;
--   * the loads are created with an INSERT that leaves the loadcon empty - the
--     database has to issue it - and are found again through a distinctive
--     notes value;
--   * the counter table (private.loadcon_counters) and the private schema are
--     not exposed to authenticated, so those two assertions run as postgres.

begin;
\ir helpers.sql
\ir seed.sql

-- ---------------------------------------------------------------------------
-- setup: the customer and the load that the update / delete checks work on
-- ---------------------------------------------------------------------------
select tap.lives($sql$
  insert into public.customers (id, name, sage_code, sage_name)
  values ('c0000000-0000-4000-8000-000000000001', 'Test Customer A', 'CUST-001', 'Test Customer A')
  on conflict (id) do nothing;
  insert into public.loads (id, kind, status, customer_id, notes)
  values ('e4000000-0000-4000-8000-000000000001', 'LC', 'draft',
          'c0000000-0000-4000-8000-000000000001', 't06 setup load')
  on conflict (id) do nothing;
$sql$, 'setup: created the customer and the load this file works with');

-- ---------------------------------------------------------------------------
-- 1. a generated LC loadcon matches LC-YYMM-NNNN
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  with ins as (
    insert into public.loads (kind, customer_id, notes)
    values ('LC', 'c0000000-0000-4000-8000-000000000001', 't06 format lc')
    returning loadcon
  )
  select (select loadcon from ins) ~ '^LC-[0-9]{2}[0-9]{2}-[0-9]{4}$';$sql$,
  'a generated loadcon matches the format LC-YYMM-NNNN');

-- ---------------------------------------------------------------------------
-- 2. a generated ML loadcon matches ML-YYMM-NNNN
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  with ins as (
    insert into public.loads (kind, customer_id, notes)
    values ('ML', 'c0000000-0000-4000-8000-000000000001', 't06 format ml')
    returning loadcon
  )
  select (select loadcon from ins) ~ '^ML-[0-9]{2}[0-9]{2}-[0-9]{4}$';$sql$,
  'a generated loadcon matches the format ML-YYMM-NNNN');

-- ---------------------------------------------------------------------------
-- 3. LC and ML share ONE running number per month: the ML created after the
--    LC gets the next number of the same sequence, in the same month
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  insert into public.loads (kind, customer_id, notes)
  values ('LC', 'c0000000-0000-4000-8000-000000000001', 't06 shared lc');
  insert into public.loads (kind, customer_id, notes)
  values ('ML', 'c0000000-0000-4000-8000-000000000001', 't06 shared ml');
  select (select right(loadcon, 4)::int from public.loads where notes = 't06 shared ml')
       = (select right(loadcon, 4)::int from public.loads where notes = 't06 shared lc') + 1
     and (select substring(loadcon from 4 for 4) from public.loads where notes = 't06 shared ml')
       = (select substring(loadcon from 4 for 4) from public.loads where notes = 't06 shared lc');$sql$,
  'LC and ML share one running number per month');

-- ---------------------------------------------------------------------------
-- 4. a loadcon supplied by the user on insert is refused
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  insert into public.loads (loadcon, kind, customer_id, notes)
  values ('LC-2699-9999', 'LC', 'c0000000-0000-4000-8000-000000000001', 't06 supplied loadcon');$sql$,
  'loadcon|row-level security|permission denied',
  'a loadcon supplied by the user on insert is refused');

-- ---------------------------------------------------------------------------
-- 5. the loadcon can never be updated
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  update public.loads
     set loadcon = 'LC-2699-1234'
   where id = 'e4000000-0000-4000-8000-000000000001';$sql$,
  'loadcon|row-level security|permission denied',
  'the loadcon can never be updated');

-- ---------------------------------------------------------------------------
-- 6. the kind can never be updated
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  update public.loads
     set kind = 'ML'
   where id = 'e4000000-0000-4000-8000-000000000001';$sql$,
  'kind|loadcon|row-level security|permission denied',
  'the load kind can never be updated');

-- ---------------------------------------------------------------------------
-- 7. a load can never be deleted
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  delete from public.loads
   where id = 'e4000000-0000-4000-8000-000000000001';$sql$,
  'delete|row-level security|permission denied',
  'deleting a load is refused');

-- ---------------------------------------------------------------------------
-- 8. a cancelled load keeps its number: the next load gets a HIGHER number
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  insert into public.loads (kind, customer_id, notes)
  values ('LC', 'c0000000-0000-4000-8000-000000000001', 't06 cancelled lc');
  update public.loads
     set status = 'cancelled'
   where notes = 't06 cancelled lc';
  insert into public.loads (kind, customer_id, notes)
  values ('LC', 'c0000000-0000-4000-8000-000000000001', 't06 after cancelled lc');
  select (select right(loadcon, 4)::int from public.loads where notes = 't06 after cancelled lc')
       > (select right(loadcon, 4)::int from public.loads where notes = 't06 cancelled lc')
     and (select loadcon from public.loads where notes = 't06 cancelled lc') is not null;$sql$,
  'a cancelled load keeps its number and the next load gets a higher number');

-- ---------------------------------------------------------------------------
-- 9. the month is taken in Africa/Johannesburg time
--    2026-11-30 22:30 UTC is already 2026-12-01 00:30 in Johannesburg
-- ---------------------------------------------------------------------------
do $$ begin perform tap.logout(); end $$;

select tap.is_true($sql$
  select private.loadcon_yymm('2026-11-30 22:30:00+00'::timestamptz) = '2612';$sql$,
  'private.loadcon_yymm uses Africa/Johannesburg time (2026-11-30 22:30+00 is 2612)');

-- ---------------------------------------------------------------------------
-- 10. the counter of the current month is pushed to 9999 (as postgres, the
--     counter table has no grants to authenticated)
-- ---------------------------------------------------------------------------
select tap.is_count($sql$
  with u as (
    update private.loadcon_counters
       set last_no = 9999
     where yymm = to_char(now() at time zone 'Africa/Johannesburg', 'YYMM')
    returning 1
  )
  select count(*) from u;$sql$,
  1,
  'setup: the loadcon counter of the current month is set to 9999');

-- ---------------------------------------------------------------------------
-- 11. the next load must fail: no number is left in the month
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  insert into public.loads (kind, customer_id, notes)
  values ('LC', 'c0000000-0000-4000-8000-000000000001', 't06 over 9999');$sql$,
  'loadcon|9999|exhaust|row-level security|permission denied',
  'an insert fails when the monthly loadcon counter is at 9999');

rollback;
