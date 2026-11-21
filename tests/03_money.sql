-- plan: 44
-- tests/03_money.sql
--
-- Money lives in ONE place: leg_financials.  loads and legs carry no
-- rate / cost / margin / price / amount column at all.
--
-- Access rules proved by this file (brief PR1, "Access matrix"):
--   * finance and management read EVERY leg_financials row;
--   * operations reads only the rows it entered (entered_by = auth.uid());
--   * administration and hermes see ZERO rows and may not write;
--   * operations may update its own row UNTIL the row is locked, may never
--     set locked_at itself and may not touch a locked row at all;
--   * finance may lock a row (locked_at / locked_by) and may still change the
--     row after the lock - that change is written to audit_log;
--   * the leg_margins view shows the ZAR margin to finance and management only;
--   * only ZAR and USD are allowed and a USD amount needs a rate and a date.
--
-- Seeded users (tests/seed.sql):
--   a0000000-0000-4000-8000-000000000001  finance
--   a0000000-0000-4000-8000-000000000002  administration
--   a0000000-0000-4000-8000-000000000003  operations
--   a0000000-0000-4000-8000-000000000004  management
--   a0000000-0000-4000-8000-000000000006  hermes
--
-- Seeded leg_financials rows:
--   20000000-0000-4000-8000-000000000001  entered by operations
--     1000.00 USD x 18.000000 - 500.00 ZAR = 17500.00 ZAR margin
--   20000000-0000-4000-8000-000000000002  entered by finance, 2000.00 / 900.00 ZAR
--
-- House rules for this file:
--   * every statement that touches an application table runs INSIDE a helper,
--     so a missing table prints "not ok" instead of aborting the transaction;
--   * the role is switched with a DO block + perform tap.login(...), which keeps
--     the output free of extra result lines;
--   * the margin is checked BEFORE the operations rate change, because that
--     change moves the seeded margin away from 17500.00;
--   * a refusal that only says "the row must not change" (12 and 17) is
--     checked on the number of written rows, so the assertion passes whether
--     the database raises an error or the row level security silently ignores
--     the statement - and it fails when the row was written after all.

begin;
\ir helpers.sql
\ir seed.sql

-- ---------------------------------------------------------------------------
-- 1. finance reads every leg_financials row
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000001'); end $$;

select tap.is_count($sql$select count(*) from public.leg_financials;$sql$,
  2,
  'finance reads all leg_financials rows');

-- ---------------------------------------------------------------------------
-- 2. finance sees the ZAR margin of the mixed USD/ZAR leg
--    1000.00 USD x 18.000000 - 500.00 ZAR = 17500.00 ZAR
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select round(margin_zar::numeric, 2) = 17500.00
    from public.leg_margins
   where leg_id = '20000000-0000-4000-8000-000000000001';$sql$,
  'finance sees the correct ZAR margin (17500.00) for the mixed USD/ZAR leg in leg_margins');

-- ---------------------------------------------------------------------------
-- 3. management reads every leg_financials row
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000004'); end $$;

select tap.is_count($sql$select count(*) from public.leg_financials;$sql$,
  2,
  'management reads all leg_financials rows');

-- ---------------------------------------------------------------------------
-- 4. management sees the ZAR margin of the mixed USD/ZAR leg
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select round(margin_zar::numeric, 2) = 17500.00
    from public.leg_margins
   where leg_id = '20000000-0000-4000-8000-000000000001';$sql$,
  'management sees the correct ZAR margin (17500.00) for the mixed USD/ZAR leg in leg_margins');

-- ---------------------------------------------------------------------------
-- 5. operations reads only the rows it entered
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000003'); end $$;

select tap.is_true($sql$
  select (select count(*) from public.leg_financials) = 1
     and (select count(*) from public.leg_financials
           where entered_by = auth.uid()) = 1;$sql$,
  'operations reads only the leg_financials rows it entered');

-- ---------------------------------------------------------------------------
-- 6. operations gets no margin rows
-- ---------------------------------------------------------------------------
select tap.is_count($sql$select count(*) from public.leg_margins;$sql$,
  0,
  'operations gets zero rows from the leg_margins view');

-- ---------------------------------------------------------------------------
-- 7. administration sees no leg_financials row
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000002'); end $$;

select tap.is_count($sql$select count(*) from public.leg_financials;$sql$,
  0,
  'administration sees zero rows in leg_financials');

-- ---------------------------------------------------------------------------
-- 8. administration gets no margin rows
-- ---------------------------------------------------------------------------
select tap.is_count($sql$select count(*) from public.leg_margins;$sql$,
  0,
  'administration gets zero rows from the leg_margins view');

-- ---------------------------------------------------------------------------
-- 9. hermes sees no leg_financials row
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000006'); end $$;

select tap.is_count($sql$select count(*) from public.leg_financials;$sql$,
  0,
  'hermes sees zero rows in leg_financials');

-- ---------------------------------------------------------------------------
-- 10. hermes gets no margin rows
-- ---------------------------------------------------------------------------
select tap.is_count($sql$select count(*) from public.leg_margins;$sql$,
  0,
  'hermes gets zero rows from the leg_margins view');

-- ---------------------------------------------------------------------------
-- 11. hermes may not write into leg_financials
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  insert into public.leg_financials
    (leg_id, customer_rate_share, customer_currency, transporter_cost, cost_currency)
  values
    ('20000000-0000-4000-8000-000000000003', 100.00, 'ZAR', 50.00, 'ZAR');$sql$,
  'hermes|row-level security|permission denied',
  'hermes cannot insert into leg_financials');

-- ---------------------------------------------------------------------------
-- 12. operations may not update a row it did not enter
--     (the seeded leg 20000000-0000-4000-8000-000000000002 is finance's)
--
--     The refusal may reach us as an error (a trigger, a missing grant) or
--     as an update that the row level security silently ignores, so the
--     assertion looks at whether the row was written at all: a write of zero
--     rows means "refused", a write of one row means "operations was allowed
--     to write" and the assertion has to fail.
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000003'); end $$;

select tap.throws($sql$
  do $$
  declare
    v_err text;
    v_cnt bigint;
  begin
    if to_regclass('public.leg_financials') is null then
      raise exception 'public.leg_financials does not exist';
    end if;
    begin
      with u as (
        update public.leg_financials
           set customer_rate_share = 2100.00
         where leg_id = '20000000-0000-4000-8000-000000000002'
        returning 1
      )
      select count(*) into v_cnt from u;
    exception when others then
      v_err := sqlerrm;
    end;
    if v_err is not null then
      raise exception 'refused: %', v_err;
    end if;
    if v_cnt > 0 then
      raise exception 'operations updated a leg_financials row it did not enter';
    end if;
    raise exception 'refused: the update was ignored';
  end $$;$sql$,
  'row-level security|permission denied|refused',
  'operations cannot update a leg_financials row it did not enter');

-- ---------------------------------------------------------------------------
-- 13. operations MAY update its own row while the row is not locked
-- ---------------------------------------------------------------------------
select tap.is_count($sql$
  with u as (
    update public.leg_financials
       set customer_rate_share = 1100.00
     where leg_id = '20000000-0000-4000-8000-000000000001'
    returning customer_rate_share
  )
  select count(*) from u where customer_rate_share = 1100.00;$sql$,
  1,
  'operations can update a leg_financials row it entered before the row is locked');

-- ---------------------------------------------------------------------------
-- 14. operations may not lock the row itself
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  update public.leg_financials
     set locked_at = now(), locked_by = auth.uid()
   where leg_id = '20000000-0000-4000-8000-000000000001';$sql$,
  'row-level security|permission denied|lock',
  'operations cannot set locked_at on a leg_financials row');

-- ---------------------------------------------------------------------------
-- 15. finance may lock the row (locked_at + locked_by)
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000001'); end $$;

select tap.is_count($sql$
  with u as (
    update public.leg_financials
       set locked_at = now(), locked_by = auth.uid()
     where leg_id = '20000000-0000-4000-8000-000000000001'
    returning locked_at, locked_by
  )
  select count(*) from u
   where locked_at is not null and locked_by = auth.uid();$sql$,
  1,
  'finance can lock a leg_financials row (locked_at and locked_by are set)');

-- ---------------------------------------------------------------------------
-- 16. finance MAY still change the row after the lock
-- ---------------------------------------------------------------------------
select tap.is_count($sql$
  with u as (
    update public.leg_financials
       set customer_rate_share = 1234.56,
           rate_source = 'post-lock-finance'
     where leg_id = '20000000-0000-4000-8000-000000000001'
    returning customer_rate_share, rate_source
  )
  select count(*) from u
   where customer_rate_share = 1234.56
     and rate_source = 'post-lock-finance';$sql$,
  1,
  'finance can update the locked leg_financials row');

-- ---------------------------------------------------------------------------
-- 17. operations may not touch the row any more once it is locked
--
--     As in 12 above: an error is a refusal and a write of zero rows is a
--     refusal, a write of one row is not.
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000003'); end $$;

select tap.throws($sql$
  do $$
  declare
    v_err text;
    v_cnt bigint;
  begin
    if to_regclass('public.leg_financials') is null then
      raise exception 'public.leg_financials does not exist';
    end if;
    begin
      with u as (
        update public.leg_financials
           set customer_rate_share = 1300.00
         where leg_id = '20000000-0000-4000-8000-000000000001'
        returning 1
      )
      select count(*) into v_cnt from u;
    exception when others then
      v_err := sqlerrm;
    end;
    if v_err is not null then
      raise exception 'refused: %', v_err;
    end if;
    if v_cnt > 0 then
      raise exception 'operations updated a leg_financials row it may not change';
    end if;
    raise exception 'refused: the update was ignored';
  end $$;$sql$,
  'row-level security|permission denied|refused',
  'operations cannot update a leg_financials row after it is locked');

-- ---------------------------------------------------------------------------
-- 18. the finance update after the lock is written to audit_log
--     (the audit trail is read as postgres, the app roles may not read it)
-- ---------------------------------------------------------------------------
do $$ begin perform tap.logout(); end $$;

select tap.is_true($sql$
  select exists (
    select 1
      from public.audit_log
     where actor = 'a0000000-0000-4000-8000-000000000001'
       and lower(actor_role) = 'finance'
       and table_name = 'leg_financials'
       and upper(action) like 'UPDATE%'
       and (new_data::text like '%1234.56%'
            or new_data::text like '%post-lock-finance%'));$sql$,
  'the finance update after the lock is written to audit_log');

-- ---------------------------------------------------------------------------
-- 19. customer_currency 'BWP' is refused
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000001'); end $$;

select tap.throws($sql$
  insert into public.leg_financials
    (leg_id, customer_rate_share, customer_currency, transporter_cost, cost_currency)
  values
    ('20000000-0000-4000-8000-000000000003', 100.00, 'BWP', 50.00, 'ZAR');$sql$,
  'check constraint|constraint|currency',
  'a customer_currency of BWP is refused');

-- ---------------------------------------------------------------------------
-- 20. cost_currency 'BWP' is refused
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  insert into public.leg_financials
    (leg_id, customer_rate_share, customer_currency, transporter_cost, cost_currency)
  values
    ('20000000-0000-4000-8000-000000000003', 100.00, 'ZAR', 50.00, 'BWP');$sql$,
  'check constraint|constraint|currency',
  'a cost_currency of BWP is refused');

-- ---------------------------------------------------------------------------
-- 21. a USD amount without usd_zar_rate and rate_date is refused
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  insert into public.leg_financials
    (leg_id, customer_rate_share, customer_currency, transporter_cost, cost_currency,
     usd_zar_rate, rate_date)
  values
    ('20000000-0000-4000-8000-000000000003', 100.00, 'USD', 50.00, 'ZAR', null, null);$sql$,
  'check constraint|constraint|rate|usd',
  'a USD amount without usd_zar_rate and rate_date is refused');

-- ---------------------------------------------------------------------------
-- 22. loads and legs carry no money column
-- ---------------------------------------------------------------------------
do $$ begin perform tap.logout(); end $$;

select tap.is_count($sql$
  select count(*)
    from pg_attribute
   where attrelid in ('public.loads'::regclass, 'public.legs'::regclass)
     and attnum > 0
     and not attisdropped
     and attname ~* '(rate|cost|margin|price|amount)';$sql$,
  0,
  'loads and legs have no rate/cost/margin/price/amount column');

-- ---------------------------------------------------------------------------
-- 23. no column of the money tables is a float/real/double precision
--     (float4 = 700, float8 = 701)
-- ---------------------------------------------------------------------------
select tap.is_count($sql$
  select count(*)
    from pg_attribute
   where attrelid in ('public.leg_financials'::regclass,
                       'public.loads'::regclass,
                       'public.legs'::regclass,
                       'public.transporter_vehicles'::regclass)
     and attnum > 0
     and not attisdropped
     and atttypid in (700, 701);$sql$,
  0,
  'no column of the money tables is a float/real/double precision');

-- ---------------------------------------------------------------------------
-- 24. and the same for every other public table and view
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select (select count(*)
            from pg_attribute a
            join pg_class c on c.oid = a.attrelid
            join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public'
             and c.relkind in ('r', 'p', 'v', 'm')
             and a.attnum > 0
             and not a.attisdropped
             and a.atttypid in (700, 701)) = 0
     and (select count(*)
            from pg_class c
            join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public'
             and c.relkind in ('r', 'p')) > 0;$sql$,
  'no column of the public tables and views is a float/real/double precision');

-- ---------------------------------------------------------------------------
-- 25. the leg_financials money columns are of the numeric type (numeric = 1700)
-- ---------------------------------------------------------------------------
select tap.is_count($sql$
  select count(*)
    from pg_attribute
   where attrelid = 'public.leg_financials'::regclass
     and attnum > 0
     and not attisdropped
     and attname in ('customer_rate_share', 'transporter_cost', 'usd_zar_rate')
     and atttypid = 1700;$sql$,
  3,
  'the leg_financials money columns are of the numeric type');

-- ===========================================================================
-- PR1 REVIEW ROUND 1 (Dennis, must-fix 3) - the FAILING tests
--
-- Every R1-* assertion below FAILS on the schema of commit 21c54c1.  They are
-- the failing tests that the fix of the must-fixes has to make pass.
--
-- The rows of this section (created by the setup below):
--   e3a000000-...-000000000001  the load of the review tests
--   e3b000000-...-000000000001  the leg with the unlocked money row
--   e3b000000-...-000000000002  the leg with the money row that finance locks
--   e3b000000-...-000000000003  the leg of the locked insert test
--   e3b000000-...-000000000004  the leg of the entered_by test
--
-- House rules of this section:
--   * a write that has to be REFUSED is checked on the state of the row: the
--     write may be rejected with an error or it may be ignored silently - in
--     both cases the row must not change;
--   * a field that has to be FORCED to the real user is checked on the value
--     that is stored.
-- ===========================================================================

do $$ begin perform tap.logout(); end $$;   -- the setup runs as postgres

select tap.lives($sql$
  insert into public.loads (id, kind, status, customer_id, load_value_zar, notes)
  values ('3a000000-0000-4000-8000-000000000001', 'LC', 'draft',
          'c0000000-0000-4000-8000-000000000001', 50000.00, 't03 r1 load');

  insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
  values ('3b000000-0000-4000-8000-000000000001', '3a000000-0000-4000-8000-000000000001', 1,
          'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', current_date + 10),
         ('3b000000-0000-4000-8000-000000000002', '3a000000-0000-4000-8000-000000000001', 2,
          'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', current_date + 10),
         ('3b000000-0000-4000-8000-000000000003', '3a000000-0000-4000-8000-000000000001', 3,
          'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', current_date + 10),
         ('3b000000-0000-4000-8000-000000000004', '3a000000-0000-4000-8000-000000000001', 4,
          'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', current_date + 10);

  insert into public.leg_financials
    (leg_id, customer_rate_share, customer_currency, transporter_cost, cost_currency,
     usd_zar_rate, rate_date, rate_source, entered_by)
  values ('3b000000-0000-4000-8000-000000000001', 1000.00, 'ZAR', 500.00, 'ZAR',
          null, null, null, 'a0000000-0000-4000-8000-000000000003'),
         ('3b000000-0000-4000-8000-000000000002', 1000.00, 'ZAR', 500.00, 'ZAR',
          null, null, null, 'a0000000-0000-4000-8000-000000000003');$sql$,
  'setup (R1): created the load, the legs and the two money rows of the review tests');

-- ---------------------------------------------------------------------------
-- R1-3: operations may not unlock a money row that finance has locked and
--       change it - a locked row is the final word of finance
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    v_err    text;
    v_locked timestamptz;
    v_cost   numeric;
  begin
    -- setup: finance locks the second money row
    perform tap.logout();
    update public.leg_financials
       set locked_at = now(), locked_by = 'a0000000-0000-4000-8000-000000000001'
     where leg_id = '3b000000-0000-4000-8000-000000000002';

    -- operations tries to unlock the row and to change the cost
    perform tap.login('a0000000-0000-4000-8000-000000000003');
    begin
      update public.leg_financials
         set locked_at = null, locked_by = null, transporter_cost = 1.00
       where leg_id = '3b000000-0000-4000-8000-000000000002';
    exception when others then
      v_err := sqlerrm;
    end;

    select locked_at, transporter_cost into v_locked, v_cost
      from public.leg_financials
     where leg_id = '3b000000-0000-4000-8000-000000000002';

    if v_locked is null or v_cost is distinct from 500.00 then
      raise exception 'the locked money row was changed anyway (locked_at=%, transporter_cost=%)',
        v_locked, v_cost;
    end if;

    raise exception 'refused: %', coalesce(v_err, 'the update was ignored');
  end $$;$sql$,
  'refused',
  'R1-3: operations cannot unlock a finance-locked money row and change it');

-- ---------------------------------------------------------------------------
-- R1-3: operations may not insert a money row that is already locked
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000003'); end $$;  -- operations

select tap.throws($sql$
  do $$
  declare
    v_err    text;
    v_locked timestamptz;
    v_by     uuid;
  begin
    begin
      insert into public.leg_financials
        (leg_id, customer_rate_share, customer_currency, transporter_cost, cost_currency,
         locked_at, locked_by)
      values ('3b000000-0000-4000-8000-000000000003', 100.00, 'ZAR', 50.00, 'ZAR',
              now(), 'a0000000-0000-4000-8000-000000000001');
    exception when others then
      v_err := sqlerrm;
    end;

    -- the row is read as postgres: operations may not read a row that carries
    -- somebody else's lock
    perform tap.logout();
    select locked_at, locked_by into v_locked, v_by
      from public.leg_financials
     where leg_id = '3b000000-0000-4000-8000-000000000003';

    if v_locked is not null or v_by is not null then
      raise exception 'the money row was inserted locked anyway (locked_at=%, locked_by=%)',
        v_locked, v_by;
    end if;

    raise exception 'refused: %', coalesce(v_err, 'the lock was cleared');
  end $$;$sql$,
  'refused',
  'R1-3: operations cannot insert a money row that is already locked');

-- ---------------------------------------------------------------------------
-- R1-3: entered_by is the user that entered the row - the client may not
--       write it
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    v_err text;
    v_by  uuid;
    v_uid uuid := auth.uid();
  begin
    begin
      insert into public.leg_financials
        (leg_id, customer_rate_share, customer_currency, transporter_cost, cost_currency,
         entered_by)
      values ('3b000000-0000-4000-8000-000000000004', 100.00, 'ZAR', 50.00, 'ZAR',
              'a0000000-0000-4000-8000-000000000001');
    exception when others then
      v_err := sqlerrm;
    end;

    -- the row is read as postgres: operations may not read a row that carries
    -- somebody else's entered_by, and a row it may not read would prove nothing
    perform tap.logout();
    select entered_by into v_by
      from public.leg_financials
     where leg_id = '3b000000-0000-4000-8000-000000000004';

    if v_by is not null and v_by <> v_uid then
      raise exception 'the client chose entered_by (entered_by=%, the user is=%)', v_by, v_uid;
    end if;

    raise exception 'entered_by forced: %', coalesce(v_err, 'the row belongs to the user that entered it');
  end $$;$sql$,
  'entered_by forced',
  'R1-3: entered_by of a money row is forced to the user that enters it');

-- ===========================================================================
-- PR1 REVIEW ROUND 2 (Dennis, must-fix 2) and Herman's decision of the
-- 21 Nov 2026 20:44 SAST - the FAILING tests
--
-- Every R2-* and H-1-* assertion below FAILS on the schema of commit e70833c.
-- They are the failing tests that the fix of the round 2 must-fixes has to
-- make pass.
--
-- The numeric money and cover columns of the schema (PR1, the brief):
--   loads.load_value_zar                numeric(14,2) null
--   transporter_vehicles.git_cover_limit_zar numeric(14,2) null
--   leg_financials.customer_rate_share  numeric(14,2) not null
--   leg_financials.transporter_cost     numeric(14,2) not null
--   leg_financials.usd_zar_rate         numeric(12,6) null
--
-- The rules that this section proves:
--   * a NaN, an Infinity and a -Infinity are not money: they are refused on
--     every one of the five columns above.  PostgreSQL ranks NaN above every
--     other number, so "load value > cover" is FALSE for a NaN cover - the
--     NaN would slip past the GIT block and the margin of a leg would be NaN;
--   * Herman's decision of the 21 Nov 2026 20:44 SAST: no negative money
--     amounts for now.  A negative amount is refused on every one of the five
--     columns above, zero is allowed - except on usd_zar_rate, where a rate
--     has to be greater than zero;
--   * when finance or management locks a money row, locked_by is the user
--     that locks it - the client may not name somebody else.
--
-- The rows of this section (created by the setup below):
--   3a000000-...-000000000002  the load of the load_value_zar tests
--   3f000000-...-000000000001  a vehicle that is on no leg at all
--   3b000000-...-000000000005  the customer_rate_share row
--   3b000000-...-000000000006  the transporter_cost row
--   3b000000-...-000000000007  the usd_zar_rate row of a ZAR/ZAR leg
--   3b000000-...-000000000008  the usd_zar_rate row of a USD leg
--   3b000000-...-000000000009  the row that finance locks
--   3b000000-...-000000000010  the row that management locks
--
-- House rules of this section:
--   * every write that has to be REFUSED is checked on the state of the row:
--     the write may be rejected with an error or it may be ignored silently -
--     in both cases the row must not change;
--   * the vehicle of the cover tests is on NO leg, so that the GIT re-check of
--     a vehicle can never be the reason why a write is refused - only the
--     rule under test may refuse the write;
--   * the wrapper raises "value refused" when every value was refused and
--     something else when a value was stored anyway.
-- ===========================================================================

do $$ begin perform tap.logout(); end $$;   -- the setup runs as postgres

select tap.lives($sql$
  insert into public.loads (id, kind, status, customer_id, load_value_zar, notes)
  values ('3a000000-0000-4000-8000-000000000002', 'LC', 'draft',
          'c0000000-0000-4000-8000-000000000001', 50000.00, 't03 r2 load');

  insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
  values ('3b000000-0000-4000-8000-000000000005', '3a000000-0000-4000-8000-000000000002', 1,
          'b0000000-0000-4000-8000-000000000001', null, current_date + 10),
         ('3b000000-0000-4000-8000-000000000006', '3a000000-0000-4000-8000-000000000002', 2,
          'b0000000-0000-4000-8000-000000000001', null, current_date + 10),
         ('3b000000-0000-4000-8000-000000000007', '3a000000-0000-4000-8000-000000000002', 3,
          'b0000000-0000-4000-8000-000000000001', null, current_date + 10),
         ('3b000000-0000-4000-8000-000000000008', '3a000000-0000-4000-8000-000000000002', 4,
          'b0000000-0000-4000-8000-000000000001', null, current_date + 10),
         ('3b000000-0000-4000-8000-000000000009', '3a000000-0000-4000-8000-000000000002', 5,
          'b0000000-0000-4000-8000-000000000001', null, current_date + 10),
         ('3b000000-0000-4000-8000-000000000010', '3a000000-0000-4000-8000-000000000002', 6,
          'b0000000-0000-4000-8000-000000000001', null, current_date + 10);

  -- a vehicle that is on no leg: the GIT re-check of a vehicle may never be
  -- the reason why a write on the cover limit is refused
  insert into public.transporter_vehicles
    (id, transporter_id, registration, git_policy_number, git_insurer,
     git_cover_limit_zar, git_expiry, driver_licence_expiry)
  values ('3f000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001',
          'TEST-T03-R2-01', 'GIT-T03-R2-01', 'Test Insurer', 500000.00, current_date + 3650,
          current_date + 900);

  insert into public.leg_financials
    (leg_id, customer_rate_share, customer_currency, transporter_cost, cost_currency,
     usd_zar_rate, rate_date, rate_source, entered_by)
  values ('3b000000-0000-4000-8000-000000000005', 1000.00, 'ZAR', 500.00, 'ZAR',
          null, null, null, 'a0000000-0000-4000-8000-000000000003'),
         ('3b000000-0000-4000-8000-000000000006', 1000.00, 'ZAR', 500.00, 'ZAR',
          null, null, null, 'a0000000-0000-4000-8000-000000000003'),
         ('3b000000-0000-4000-8000-000000000007', 1000.00, 'ZAR', 500.00, 'ZAR',
          null, null, null, 'a0000000-0000-4000-8000-000000000003'),
         ('3b000000-0000-4000-8000-000000000008', 1000.00, 'USD', 500.00, 'ZAR',
          18.000000, current_date - 7, 'test', 'a0000000-0000-4000-8000-000000000003'),
         ('3b000000-0000-4000-8000-000000000009', 1000.00, 'ZAR', 500.00, 'ZAR',
          null, null, null, 'a0000000-0000-4000-8000-000000000003'),
         ('3b000000-0000-4000-8000-000000000010', 1000.00, 'ZAR', 500.00, 'ZAR',
          null, null, null, 'a0000000-0000-4000-8000-000000000003');$sql$,
  'setup (R2): created the load, the legs, the money rows and the free vehicle of the review tests');

-- ---------------------------------------------------------------------------
-- R2-2: loads.load_value_zar refuses NaN, Infinity and -Infinity
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000004'); end $$;  -- management

select tap.throws($sql$
  do $$
  declare
    v_bad  text;
    v_err  text;
    v_now  numeric;
    v_kept text := '';
  begin
    foreach v_bad in array array['NaN', 'Infinity', '-Infinity'] loop
      begin
        update public.loads
           set load_value_zar = v_bad::numeric
         where id = '3a000000-0000-4000-8000-000000000002';
        -- the stored value decides: a write that is ignored silently counts
        -- as "not refused" as well
        select load_value_zar into v_now
          from public.loads
         where id = '3a000000-0000-4000-8000-000000000002';
        if v_now is not distinct from v_bad::numeric then
          v_kept := v_kept || v_bad || ' ';
        end if;
        -- the row is put back, so that every value starts from the same state
        update public.loads
           set load_value_zar = 50000.00
         where id = '3a000000-0000-4000-8000-000000000002';
      exception when others then
        v_err := coalesce(v_err, '') || v_bad || ': ' || sqlerrm || ' | ';
      end;
    end loop;

    if v_kept <> '' then
      raise exception 'these values were accepted: %', v_kept;
    end if;

    raise exception 'value refused: %', coalesce(v_err, 'no error');
  end $$;$sql$,
  'value refused',
  'R2-2: loads.load_value_zar refuses NaN, Infinity and -Infinity');

-- ---------------------------------------------------------------------------
-- R2-2: transporter_vehicles.git_cover_limit_zar refuses NaN, Infinity and
--        -Infinity
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000004'); end $$;  -- management

select tap.throws($sql$
  do $$
  declare
    v_bad  text;
    v_err  text;
    v_now  numeric;
    v_kept text := '';
  begin
    foreach v_bad in array array['NaN', 'Infinity', '-Infinity'] loop
      begin
        update public.transporter_vehicles
           set git_cover_limit_zar = v_bad::numeric
         where id = '3f000000-0000-4000-8000-000000000001';
        -- the stored value decides: a write that is ignored silently counts
        -- as "not refused" as well
        select git_cover_limit_zar into v_now
          from public.transporter_vehicles
         where id = '3f000000-0000-4000-8000-000000000001';
        if v_now is not distinct from v_bad::numeric then
          v_kept := v_kept || v_bad || ' ';
        end if;
        update public.transporter_vehicles
           set git_cover_limit_zar = 500000.00
         where id = '3f000000-0000-4000-8000-000000000001';
      exception when others then
        v_err := coalesce(v_err, '') || v_bad || ': ' || sqlerrm || ' | ';
      end;
    end loop;

    if v_kept <> '' then
      raise exception 'these values were accepted: %', v_kept;
    end if;

    raise exception 'value refused: %', coalesce(v_err, 'no error');
  end $$;$sql$,
  'value refused',
  'R2-2: transporter_vehicles.git_cover_limit_zar refuses NaN, Infinity and -Infinity');

-- ---------------------------------------------------------------------------
-- R2-2: leg_financials.customer_rate_share refuses NaN, Infinity and
--        -Infinity
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000001'); end $$;  -- finance

select tap.throws($sql$
  do $$
  declare
    v_bad  text;
    v_err  text;
    v_now  numeric;
    v_kept text := '';
  begin
    foreach v_bad in array array['NaN', 'Infinity', '-Infinity'] loop
      begin
        update public.leg_financials
           set customer_rate_share = v_bad::numeric
         where leg_id = '3b000000-0000-4000-8000-000000000005';
        -- the stored value decides: a write that is ignored silently counts
        -- as "not refused" as well
        select customer_rate_share into v_now
          from public.leg_financials
         where leg_id = '3b000000-0000-4000-8000-000000000005';
        if v_now is not distinct from v_bad::numeric then
          v_kept := v_kept || v_bad || ' ';
        end if;
        update public.leg_financials
           set customer_rate_share = 1000.00
         where leg_id = '3b000000-0000-4000-8000-000000000005';
      exception when others then
        v_err := coalesce(v_err, '') || v_bad || ': ' || sqlerrm || ' | ';
      end;
    end loop;

    if v_kept <> '' then
      raise exception 'these values were accepted: %', v_kept;
    end if;

    raise exception 'value refused: %', coalesce(v_err, 'no error');
  end $$;$sql$,
  'value refused',
  'R2-2: leg_financials.customer_rate_share refuses NaN, Infinity and -Infinity');

-- ---------------------------------------------------------------------------
-- R2-2: leg_financials.transporter_cost refuses NaN, Infinity and -Infinity
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    v_bad  text;
    v_err  text;
    v_now  numeric;
    v_kept text := '';
  begin
    foreach v_bad in array array['NaN', 'Infinity', '-Infinity'] loop
      begin
        update public.leg_financials
           set transporter_cost = v_bad::numeric
         where leg_id = '3b000000-0000-4000-8000-000000000006';
        -- the stored value decides: a write that is ignored silently counts
        -- as "not refused" as well
        select transporter_cost into v_now
          from public.leg_financials
         where leg_id = '3b000000-0000-4000-8000-000000000006';
        if v_now is not distinct from v_bad::numeric then
          v_kept := v_kept || v_bad || ' ';
        end if;
        update public.leg_financials
           set transporter_cost = 500.00
         where leg_id = '3b000000-0000-4000-8000-000000000006';
      exception when others then
        v_err := coalesce(v_err, '') || v_bad || ': ' || sqlerrm || ' | ';
      end;
    end loop;

    if v_kept <> '' then
      raise exception 'these values were accepted: %', v_kept;
    end if;

    raise exception 'value refused: %', coalesce(v_err, 'no error');
  end $$;$sql$,
  'value refused',
  'R2-2: leg_financials.transporter_cost refuses NaN, Infinity and -Infinity');

-- ---------------------------------------------------------------------------
-- R2-2: leg_financials.usd_zar_rate refuses NaN, Infinity and -Infinity
--
--     The row of this test is a USD leg: the check of the schema refuses a
--     rate that is not greater than zero, and PostgreSQL ranks NaN above
--     every number ("NaN > 0" is TRUE) - so NaN and Infinity slip through.
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    v_bad  text;
    v_err  text;
    v_now  numeric;
    v_kept text := '';
  begin
    foreach v_bad in array array['NaN', 'Infinity', '-Infinity'] loop
      begin
        update public.leg_financials
           set usd_zar_rate = v_bad::numeric
         where leg_id = '3b000000-0000-4000-8000-000000000008';
        -- the stored value decides: a write that is ignored silently counts
        -- as "not refused" as well
        select usd_zar_rate into v_now
          from public.leg_financials
         where leg_id = '3b000000-0000-4000-8000-000000000008';
        if v_now is not distinct from v_bad::numeric then
          v_kept := v_kept || v_bad || ' ';
        end if;
        update public.leg_financials
           set usd_zar_rate = 18.000000
         where leg_id = '3b000000-0000-4000-8000-000000000008';
      exception when others then
        v_err := coalesce(v_err, '') || v_bad || ': ' || sqlerrm || ' | ';
      end;
    end loop;

    if v_kept <> '' then
      raise exception 'these values were accepted: %', v_kept;
    end if;

    raise exception 'value refused: %', coalesce(v_err, 'no error');
  end $$;$sql$,
  'value refused',
  'R2-2: leg_financials.usd_zar_rate refuses NaN, Infinity and -Infinity');

-- ---------------------------------------------------------------------------
-- H-1: loads.load_value_zar refuses a negative amount and still accepts zero
--        (Herman, 21 Nov 2026 20:44 SAST: no negative money amounts)
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000004'); end $$;  -- management

select tap.throws($sql$
  do $$
  declare
    v_err    text;
    v_zero   text;
    v_now    numeric;
    v_problem text;
  begin
    -- (a) the negative amount has to be refused
    begin
      update public.loads
         set load_value_zar = -0.01
       where id = '3a000000-0000-4000-8000-000000000002';
    exception when others then
      v_err := sqlerrm;
    end;

    if exists (select 1 from public.loads
                where id = '3a000000-0000-4000-8000-000000000002'
                  and load_value_zar < 0) then
      v_problem := 'the negative amount was stored anyway';
    end if;

    -- (b) zero is allowed
    begin
      update public.loads
         set load_value_zar = 0
       where id = '3a000000-0000-4000-8000-000000000002';
    exception when others then
      v_zero := sqlerrm;
    end;

    select load_value_zar into v_now
      from public.loads
     where id = '3a000000-0000-4000-8000-000000000002';

    if v_now is distinct from 0::numeric and v_problem is null then
      v_problem := coalesce('zero was refused as well: ' || v_zero,
                            'the zero was not stored');
    end if;

    -- the row is put back
    update public.loads
       set load_value_zar = 50000.00
     where id = '3a000000-0000-4000-8000-000000000002';

    if v_problem is not null then
      raise exception '%', v_problem;
    end if;

    raise exception 'value refused: %', coalesce(v_err, 'no error');
  end $$;$sql$,
  'value refused',
  'H-1: loads.load_value_zar refuses a negative amount and still accepts zero');

-- ---------------------------------------------------------------------------
-- H-1: transporter_vehicles.git_cover_limit_zar refuses a negative amount
--        and still accepts zero
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000004'); end $$;  -- management

select tap.throws($sql$
  do $$
  declare
    v_err    text;
    v_zero   text;
    v_now    numeric;
    v_problem text;
  begin
    -- (a) the negative amount has to be refused
    begin
      update public.transporter_vehicles
         set git_cover_limit_zar = -0.01
       where id = '3f000000-0000-4000-8000-000000000001';
    exception when others then
      v_err := sqlerrm;
    end;

    if exists (select 1 from public.transporter_vehicles
                where id = '3f000000-0000-4000-8000-000000000001'
                  and git_cover_limit_zar < 0) then
      v_problem := 'the negative cover was stored anyway';
    end if;

    -- (b) zero is allowed
    begin
      update public.transporter_vehicles
         set git_cover_limit_zar = 0
       where id = '3f000000-0000-4000-8000-000000000001';
    exception when others then
      v_zero := sqlerrm;
    end;

    select git_cover_limit_zar into v_now
      from public.transporter_vehicles
     where id = '3f000000-0000-4000-8000-000000000001';

    if v_now is distinct from 0::numeric and v_problem is null then
      v_problem := coalesce('zero was refused as well: ' || v_zero,
                            'the zero was not stored');
    end if;

    -- the row is put back
    update public.transporter_vehicles
       set git_cover_limit_zar = 500000.00
     where id = '3f000000-0000-4000-8000-000000000001';

    if v_problem is not null then
      raise exception '%', v_problem;
    end if;

    raise exception 'value refused: %', coalesce(v_err, 'no error');
  end $$;$sql$,
  'value refused',
  'H-1: transporter_vehicles.git_cover_limit_zar refuses a negative amount and still accepts zero');

-- ---------------------------------------------------------------------------
-- H-1: leg_financials.customer_rate_share refuses a negative amount and
--        still accepts zero
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000001'); end $$;  -- finance

select tap.throws($sql$
  do $$
  declare
    v_err    text;
    v_zero   text;
    v_now    numeric;
    v_problem text;
  begin
    -- (a) the negative amount has to be refused
    begin
      update public.leg_financials
         set customer_rate_share = -0.01
       where leg_id = '3b000000-0000-4000-8000-000000000005';
    exception when others then
      v_err := sqlerrm;
    end;

    if exists (select 1 from public.leg_financials
                where leg_id = '3b000000-0000-4000-8000-000000000005'
                  and customer_rate_share < 0) then
      v_problem := 'the negative rate share was stored anyway';
    end if;

    -- (b) zero is allowed
    begin
      update public.leg_financials
         set customer_rate_share = 0
       where leg_id = '3b000000-0000-4000-8000-000000000005';
    exception when others then
      v_zero := sqlerrm;
    end;

    select customer_rate_share into v_now
      from public.leg_financials
     where leg_id = '3b000000-0000-4000-8000-000000000005';

    if v_now is distinct from 0::numeric and v_problem is null then
      v_problem := coalesce('zero was refused as well: ' || v_zero,
                            'the zero was not stored');
    end if;

    -- the row is put back
    update public.leg_financials
       set customer_rate_share = 1000.00
     where leg_id = '3b000000-0000-4000-8000-000000000005';

    if v_problem is not null then
      raise exception '%', v_problem;
    end if;

    raise exception 'value refused: %', coalesce(v_err, 'no error');
  end $$;$sql$,
  'value refused',
  'H-1: leg_financials.customer_rate_share refuses a negative amount and still accepts zero');

-- ---------------------------------------------------------------------------
-- H-1: leg_financials.transporter_cost refuses a negative amount and still
--        accepts zero
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    v_err    text;
    v_zero   text;
    v_now    numeric;
    v_problem text;
  begin
    -- (a) the negative amount has to be refused
    begin
      update public.leg_financials
         set transporter_cost = -0.01
       where leg_id = '3b000000-0000-4000-8000-000000000006';
    exception when others then
      v_err := sqlerrm;
    end;

    if exists (select 1 from public.leg_financials
                where leg_id = '3b000000-0000-4000-8000-000000000006'
                  and transporter_cost < 0) then
      v_problem := 'the negative cost was stored anyway';
    end if;

    -- (b) zero is allowed
    begin
      update public.leg_financials
         set transporter_cost = 0
       where leg_id = '3b000000-0000-4000-8000-000000000006';
    exception when others then
      v_zero := sqlerrm;
    end;

    select transporter_cost into v_now
      from public.leg_financials
     where leg_id = '3b000000-0000-4000-8000-000000000006';

    if v_now is distinct from 0::numeric and v_problem is null then
      v_problem := coalesce('zero was refused as well: ' || v_zero,
                            'the zero was not stored');
    end if;

    -- the row is put back
    update public.leg_financials
       set transporter_cost = 500.00
     where leg_id = '3b000000-0000-4000-8000-000000000006';

    if v_problem is not null then
      raise exception '%', v_problem;
    end if;

    raise exception 'value refused: %', coalesce(v_err, 'no error');
  end $$;$sql$,
  'value refused',
  'H-1: leg_financials.transporter_cost refuses a negative amount and still accepts zero');

-- ---------------------------------------------------------------------------
-- H-1: leg_financials.usd_zar_rate refuses a negative rate and a rate of
--        zero - a rate has to be greater than zero
--
--     The rule is on the column: a rate that is stored is always greater than
--     zero, whatever the currency mix of the row is.  The row of this test is
--     a ZAR/ZAR leg, so the check of the schema (which only looks at a rate
--     when a USD amount is on the leg) does not see the rate at all.
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    v_err    text;
    v_zero   text;
    v_now    numeric;
    v_problem text;
  begin
    -- (a) the negative rate has to be refused
    begin
      update public.leg_financials
         set usd_zar_rate = -0.01
       where leg_id = '3b000000-0000-4000-8000-000000000007';
    exception when others then
      v_err := sqlerrm;
    end;

    if exists (select 1 from public.leg_financials
                where leg_id = '3b000000-0000-4000-8000-000000000007'
                  and usd_zar_rate < 0) then
      v_problem := 'the negative rate was stored anyway';
    end if;

    -- (b) a rate of zero has to be refused as well
    begin
      update public.leg_financials
         set usd_zar_rate = 0
       where leg_id = '3b000000-0000-4000-8000-000000000007';
    exception when others then
      v_zero := sqlerrm;
    end;

    if (select usd_zar_rate from public.leg_financials
         where leg_id = '3b000000-0000-4000-8000-000000000007') = 0
       and v_problem is null then
      v_problem := 'a rate of zero was stored anyway';
    end if;

    -- the row is put back
    update public.leg_financials
       set usd_zar_rate = null
     where leg_id = '3b000000-0000-4000-8000-000000000007';

    if v_problem is not null then
      raise exception '%', v_problem;
    end if;

    raise exception 'value refused: %', coalesce(v_err, 'no error');
  end $$;$sql$,
  'value refused',
  'H-1: leg_financials.usd_zar_rate refuses a negative rate and a rate of zero');

-- ---------------------------------------------------------------------------
-- R2-S: when finance locks a money row, locked_by is the user that locks it
--        - the client may not name somebody else
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000001'); end $$;  -- finance

select tap.throws($sql$
  do $$
  declare
    v_err text;
    v_by  uuid;
  begin
    begin
      update public.leg_financials
         set locked_at = now(),
             locked_by = 'a0000000-0000-4000-8000-000000000005'
       where leg_id = '3b000000-0000-4000-8000-000000000009';
    exception when others then
      v_err := sqlerrm;
    end;

    select locked_by into v_by
      from public.leg_financials
     where leg_id = '3b000000-0000-4000-8000-000000000009';

    -- a refused write is a refusal, too
    if v_err is not null then
      raise exception 'locked_by forced: the write was refused: %', v_err;
    end if;

    if v_by is distinct from auth.uid() then
      raise exception 'the client chose locked_by (locked_by=%)', v_by;
    end if;

    raise exception 'locked_by forced: the locker is the user that locked the row';
  end $$;$sql$,
  'locked_by forced',
  'R2-S: locked_by is forced to the user that locks a money row (finance)');

-- ---------------------------------------------------------------------------
-- R2-S: when management locks a money row, locked_by is the user that locks
--        it - the client may not name somebody else
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000005'); end $$;  -- management 2

select tap.throws($sql$
  do $$
  declare
    v_err text;
    v_by  uuid;
  begin
    begin
      update public.leg_financials
         set locked_at = now(),
             locked_by = 'a0000000-0000-4000-8000-000000000001'
       where leg_id = '3b000000-0000-4000-8000-000000000010';
    exception when others then
      v_err := sqlerrm;
    end;

    select locked_by into v_by
      from public.leg_financials
     where leg_id = '3b000000-0000-4000-8000-000000000010';

    -- a refused write is a refusal, too
    if v_err is not null then
      raise exception 'locked_by forced: the write was refused: %', v_err;
    end if;

    if v_by is distinct from auth.uid() then
      raise exception 'the client chose locked_by (locked_by=%)', v_by;
    end if;

    raise exception 'locked_by forced: the locker is the user that locked the row';
  end $$;$sql$,
  'locked_by forced',
  'R2-S: locked_by is forced to the user that locks a money row (management)');

-- ===========================================================================
-- PR1 REVIEW ROUND 3 (Dennis, the trivial should-fix "locked_by") - the
-- FAILING test
--
-- The rule: locked_by belongs to a lock.  A row that is not locked
-- (locked_at IS NULL) carries no locked_by either: a client that writes
-- locked_by without a lock is refused, or the value is overwritten with NULL.
--
-- The rows of this section (created by the setup below):
--   3b000000-...-000000000011  the money row of the locked_by test
--
-- House rules of this section:
--   * the stored value decides: a write that is ignored silently counts as
--     "not refused" as well;
--   * the row of this test is not locked, so the rule of the lock itself is
--     never the reason why the write may be refused.
-- ===========================================================================

do $$ begin perform tap.logout(); end $$;   -- the setup runs as postgres

select tap.lives($sql$
  insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
  values ('3b000000-0000-4000-8000-000000000011', '3a000000-0000-4000-8000-000000000002', 7,
          'b0000000-0000-4000-8000-000000000001', null, current_date + 10);

  insert into public.leg_financials
    (leg_id, customer_rate_share, customer_currency, transporter_cost, cost_currency,
     usd_zar_rate, rate_date, rate_source, entered_by)
  values ('3b000000-0000-4000-8000-000000000011', 1000.00, 'ZAR', 500.00, 'ZAR',
          null, null, null, 'a0000000-0000-4000-8000-000000000001');$sql$,
  'setup (R3): created the leg and the money row of the locked_by test');

-- ---------------------------------------------------------------------------
-- R3-S: locked_by is NULL while locked_at is NULL - a client may not name
--        the locker of a row that is not locked
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000001'); end $$;  -- finance

select tap.throws($sql$
  do $$
  declare
    v_err text;
    v_by  uuid;
  begin
    begin
      update public.leg_financials
         set locked_by = 'a0000000-0000-4000-8000-000000000004'
       where leg_id = '3b000000-0000-4000-8000-000000000011';
    exception when others then
      v_err := sqlerrm;
    end;

    select locked_by into v_by
      from public.leg_financials
     where leg_id = '3b000000-0000-4000-8000-000000000011';

    -- the stored value decides: a refused write and a value that was
    -- overwritten with NULL are both a refusal
    if v_by is not null then
      raise exception 'locked_by was stored without a lock (locked_by=%)', v_by;
    end if;

    raise exception 'locked_by refused: %',
      coalesce(v_err, 'the value was overwritten with NULL');
  end $$;$sql$,
  'locked_by refused',
  'R3-S: locked_by is NULL while locked_at is NULL');

rollback;
