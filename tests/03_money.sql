-- plan: 29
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

rollback;
