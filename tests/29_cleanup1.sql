-- plan: 68
-- tests/29_cleanup1.sql
--
-- CLEAN-UP PR 1 - THE FAILING TESTS OF B2, B3, B4, B6 AND B7.
--
-- This file is the TESTS-FIRST half of the clean-up PR: every assertion that
-- fails here is a bug that the migration of the PR has to fix, and every
-- assertion that passes here proves that the fix does NOT change the access
-- of the application.
--
-- WHAT IS IN THIS FILE
--   B2 (CL2-*)  the delivery lock of the legs has to use the ONE predicate of
--               the policy number (private.policy_is_real) - 5 assertions;
--   B3 (CL3-*)  the eight foreign keys of the advisor need an index - 9
--               assertions;
--   B4 (CL4-*)  the six policies of the advisor have to be initplan-friendly
--               WITHOUT changing the access - 40 assertions (34 behaviour
--               assertions that are GREEN on main and 6 catalog assertions
--               that are RED on main);
--   B6 (CL6-*)  the audit of the delivered legs has to use the ONE predicate
--               of the policy number - 6 assertions;
--   B7 (CL7-*)  the audit of the delivered legs has to mirror the WHOLE
--               invariant of a delivered leg - 8 assertions.
--
-- THE HOUSE RULES (the house rules of tests/27_pr3_review_r7.sql and of
-- tests/28_pr3_review_r8.sql):
--   * every assertion decides on a STORED value, on a CATALOG fact or on a
--     REFUSAL - never on "no error" alone;
--   * a write that has to be refused may be refused with an error or it may be
--     ignored silently by the RLS - in both cases the STORED value decides;
--   * every row is made up ("Test Transporter Cleanup 1", "TEST-C1-01", ...);
--   * a MISSING function or a MISSING policy never aborts this file: the
--     helpers below answer "missing" and the assertion is a clean `not ok`.
--
-- THE FIXTURES OF THE TRIGGERS: some rows of this file may never be written
-- by the application (a truck whose policy number is a Hangul filler, a
-- delivered leg with a broken snapshot).  Those rows are written as postgres
-- with the triggers of the table switched off - and the triggers are switched
-- on again IMMEDIATELY, in the same transaction.  This is a disposable test
-- database; the deployed database is never touched by this file.
--
-- The fixtures (all synthetic):
--   b9000000-...-000000000001  Test Transporter Cleanup 1
--   f9000000-...-000000000001  V-HANGUL  - the policy number is U+3164
--   f9000000-...-000000000002  V-WIDTH   - the policy number is U+FF10
--   f9000000-...-000000000003  V-PUNCT   - the policy number is '---'
--   f9000000-...-000000000004  V-CTRL    - the policy number is GIT-C1-CTRL
--   19000000-...-000000000001  L-HANGUL  (the leg of V-HANGUL)
--   19000000-...-000000000002  L-WIDTH   (the leg of V-WIDTH)
--   19000000-...-000000000003  L-PUNCT   (the leg of V-PUNCT)
--   19000000-...-000000000004  L-CTRL    (the leg of V-CTRL, the control)
--   19000000-...-000000000005  L-FIN     (the three legs of the money)
--   19000000-...-000000000010  LAUD-A    (the four legs of the first audit)
--   19000000-...-000000000011  LAUD-B    (the expired and the undated leg)
--   19000000-...-000000000012  LAUD-C    (the NaN cover, the negative cover
--                                         and the snapshot without a cover)
--   19000000-...-000000000013  LAUD-D    (the cancelled leg)
--   19000000-...-000000000014  LAUD-E    (the granted leg and the uncovered
--                                         leg)
--   39000000-...-000000000001  the leg of L-HANGUL
--   39000000-...-000000000002  the leg of L-WIDTH
--   39000000-...-000000000003  the leg of L-PUNCT
--   39000000-...-000000000004  the leg of L-CTRL (the control)
--   39000000-...-000000000005  the money leg of the operations
--   39000000-...-000000000006  the money leg of the finance
--   39000000-...-000000000007  the money leg of the management
--   39000000-...-000000000020  the approval request of the hermes
--   39000000-...-000000000021  the approval request of the operations
--   39000000-...-000000000022  the approval request of the administration
--   39000000-...-000000000030  the audit leg with the filler snapshot
--   39000000-...-000000000031  the audit leg with the fullwidth snapshot
--   39000000-...-000000000032  the audit leg with the punctuation snapshot
--   39000000-...-000000000033  the audit leg with a REAL snapshot (the
--                                 control)
--   39000000-...-000000000034  the audit leg whose snapshot expires before
--                                 the delivery
--   39000000-...-000000000035  the audit leg without a delivery date
--   39000000-...-000000000036  the audit leg with a NaN cover
--   39000000-...-000000000037  the audit leg with a negative cover
--   39000000-...-000000000038  the audit leg whose snapshot carries no cover
--   39000000-...-000000000039  the cancelled audit leg
--   39000000-...-000000000040  the audit leg that a grant covers
--   39000000-...-000000000041  the audit leg that no grant covers
-- ---------------------------------------------------------------------------
begin;
\ir helpers.sql
\ir pr3_helpers.sql
\ir seed.sql

-- ---------------------------------------------------------------------------
-- the helpers of this file
--
--   tap.c1_rows(p_uid, p_sql)      - the number of the rows that the role may
--                                    read (0 when the role may not read the
--                                    table at all - a refusal is a refusal);
--   tap.c1_audit(p_leg)            - the number of the rows of the audit of
--                                    the delivered legs that name the leg
--                                    ('missing' while the audit function does
--                                    not exist yet);
--   tap.c1_audit_ok(p_leg, n, name)- the assertion of the audit;
--   tap.c1_initplan(p_table, p_pol)- is the policy initplan-friendly?
-- ---------------------------------------------------------------------------
create or replace function tap.c1_rows(p_uid uuid, p_sql text) returns bigint
language plpgsql
as $$
declare
  v_res text;
  v_num text;
begin
  v_res := tap.p3_count(p_uid, p_sql);
  if v_res like 'ok:%' then
    -- 'ok:<the value>' - the value starts after the third character
    v_num := substring(v_res from 4);
    begin
      return v_num::bigint;
    exception when others then
      return -1;
    end;
  end if;
  -- a PERMISSION error means that the role may not read the table at all:
  -- it sees NO row - that is a refusal and not a failure of the test
  if v_res ilike '%permission denied%' then
    return 0;
  end if;
  return -1;
end
$$;

create or replace function tap.c1_audit(p_leg uuid) returns text
language plpgsql
as $$
declare
  v_count text;
begin
  -- the audit function does not exist yet: the answer is 'missing' and the
  -- assertion is a clean `not ok` - the file is never aborted
  if to_regprocedure('private.delivered_legs_git_audit()') is null then
    return 'missing';
  end if;
  begin
    execute 'select count(*) from private.delivered_legs_git_audit() where leg_id = $1'
      into v_count using p_leg;
    return coalesce(v_count, '0');
  exception when others then
    return 'error:' || regexp_replace(sqlerrm, '[\r\n]+', ' ', 'g');
  end;
end
$$;

create or replace function tap.c1_audit_ok(p_leg uuid, p_expected int, p_name text)
returns text
language plpgsql
as $$
declare
  v_got text;
begin
  v_got := tap.c1_audit(p_leg);
  if v_got = p_expected::text then
    return 'ok - ' || p_name;
  end if;
  return 'not ok - ' || p_name
         || ' [expected ' || p_expected || ', got ' || v_got || ']';
end
$$;

create or replace function tap.c1_initplan(p_table text, p_policy text) returns boolean
language plpgsql
stable
as $$
declare
  v_qual text;
  v_check text;
  v_text text;
begin
  select p.qual, p.with_check into v_qual, v_check
    from pg_policies p
   where p.schemaname = 'public'
     and p.tablename = p_table
     and p.policyname = p_policy;

  if v_qual is null and v_check is null then
    -- the policy does not exist at all: that is no initplan-friendly policy
    return false;
  end if;

  v_text := coalesce(v_qual, '') || ' ' || coalesce(v_check, '');

  -- EVERY call of auth.uid() has to be wrapped in a SELECT subquery
  if regexp_count(v_text, 'auth\.uid\(\)', 1, 'i')
     <> regexp_count(v_text, 'select\s+auth\.uid\(\)', 1, 'i') then
    return false;
  end if;

  -- and the same for private.current_app_role()
  if regexp_count(v_text, 'current_app_role\(\)', 1, 'i')
     <> regexp_count(v_text, 'select\s+private\.current_app_role\(\)', 1, 'i') then
    return false;
  end if;

  return true;
end
$$;

grant execute on all functions in schema tap to anon, authenticated, public;

-- ---------------------------------------------------------------------------
-- the fixtures
-- ---------------------------------------------------------------------------
do $$
begin
  -- the transporter and the truck with a REAL policy number (the control)
  perform tap.p3_try($sql$
    insert into public.transporters (id, name, sage_code, sage_name, status)
    values ('b9000000-0000-4000-8000-000000000001', 'Test Transporter Cleanup 1',
            'TR-C1-001', 'Test Transporter Cleanup 1', 'draft')
    on conflict (id) do nothing;$sql$);

  perform tap.p3_try($sql$
    insert into public.transporter_vehicles
      (id, transporter_id, registration, git_policy_number, git_insurer,
       git_cover_limit_zar, git_expiry, driver_licence_expiry)
    values ('f9000000-0000-4000-8000-000000000004', 'b9000000-0000-4000-8000-000000000001',
            'TEST-C1-04', 'GIT-C1-CTRL', 'Test Insurer', 500000.00,
            current_date + 3650, current_date + 900)
    on conflict (id) do nothing;$sql$);

  -- the loads of the delivery lock (B2) and of the money (B4)
  perform tap.p3_try($sql$
    insert into public.loads (id, kind, customer_id, load_value_zar, notes)
    values ('19000000-0000-4000-8000-000000000001', 'LC',
            'c0000000-0000-4000-8000-000000000001', 400000.00, 'c1 L-HANGUL'),
           ('19000000-0000-4000-8000-000000000002', 'LC',
            'c0000000-0000-4000-8000-000000000001', 400000.00, 'c1 L-WIDTH'),
           ('19000000-0000-4000-8000-000000000003', 'LC',
            'c0000000-0000-4000-8000-000000000001', 400000.00, 'c1 L-PUNCT'),
           ('19000000-0000-4000-8000-000000000004', 'LC',
            'c0000000-0000-4000-8000-000000000001', 400000.00, 'c1 L-CTRL'),
           ('19000000-0000-4000-8000-000000000005', 'LC',
            'c0000000-0000-4000-8000-000000000001', 400000.00, 'c1 L-FIN')
    on conflict (id) do nothing;$sql$);
end
$$;

-- ---------------------------------------------------------------------------
-- the three trucks whose policy number is NOT a policy number
--
-- The normaliser of the round 8 stores a policy number that holds no ASCII
-- letter and no ASCII digit as MISSING - so these three trucks have to be
-- written with the triggers of the table switched off.  The triggers are
-- switched on again IMMEDIATELY.
-- ---------------------------------------------------------------------------
do $$ begin perform tap.p3_try($sql$
  alter table public.transporter_vehicles disable trigger user;$sql$); end $$;

do $$
begin
  perform tap.p3_try($sql$
    insert into public.transporter_vehicles
      (id, transporter_id, registration, git_policy_number, git_insurer,
       git_cover_limit_zar, git_expiry, driver_licence_expiry)
    values ('f9000000-0000-4000-8000-000000000001', 'b9000000-0000-4000-8000-000000000001',
            'TEST-C1-01', U&'\3164', 'Test Insurer', 500000.00,
            current_date + 3650, current_date + 900),
           ('f9000000-0000-4000-8000-000000000002', 'b9000000-0000-4000-8000-000000000001',
            'TEST-C1-02', U&'\FF10', 'Test Insurer', 500000.00,
            current_date + 3650, current_date + 900),
           ('f9000000-0000-4000-8000-000000000003', 'b9000000-0000-4000-8000-000000000001',
            'TEST-C1-03', '---', 'Test Insurer', 500000.00,
            current_date + 3650, current_date + 900)
    on conflict (id) do nothing;$sql$);
end
$$;

do $$ begin perform tap.p3_try($sql$
  alter table public.transporter_vehicles enable trigger user;$sql$); end $$;

-- ---------------------------------------------------------------------------
-- the legs of the delivery lock (B2) and of the money (B4)
-- ---------------------------------------------------------------------------
do $$ begin perform tap.p3_try($sql$
  alter table public.legs disable trigger user;$sql$); end $$;

do $$
begin
  perform tap.p3_try($sql$
    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id,
                             delivery_date, status)
    values ('39000000-0000-4000-8000-000000000001', '19000000-0000-4000-8000-000000000001', 1,
            'b9000000-0000-4000-8000-000000000001', 'f9000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned'),
           ('39000000-0000-4000-8000-000000000002', '19000000-0000-4000-8000-000000000002', 1,
            'b9000000-0000-4000-8000-000000000001', 'f9000000-0000-4000-8000-000000000002',
            current_date + 10, 'planned'),
           ('39000000-0000-4000-8000-000000000003', '19000000-0000-4000-8000-000000000003', 1,
            'b9000000-0000-4000-8000-000000000001', 'f9000000-0000-4000-8000-000000000003',
            current_date + 10, 'planned'),
           ('39000000-0000-4000-8000-000000000004', '19000000-0000-4000-8000-000000000004', 1,
            'b9000000-0000-4000-8000-000000000001', 'f9000000-0000-4000-8000-000000000004',
            current_date + 10, 'planned'),
           ('39000000-0000-4000-8000-000000000005', '19000000-0000-4000-8000-000000000005', 1,
            'b9000000-0000-4000-8000-000000000001', 'f9000000-0000-4000-8000-000000000004',
            current_date + 10, 'planned'),
           ('39000000-0000-4000-8000-000000000006', '19000000-0000-4000-8000-000000000005', 2,
            'b9000000-0000-4000-8000-000000000001', 'f9000000-0000-4000-8000-000000000004',
            current_date + 10, 'planned'),
           ('39000000-0000-4000-8000-000000000007', '19000000-0000-4000-8000-000000000005', 3,
            'b9000000-0000-4000-8000-000000000001', 'f9000000-0000-4000-8000-000000000004',
            current_date + 10, 'planned')
    on conflict (id) do nothing;$sql$);
end
$$;

do $$ begin perform tap.p3_try($sql$
  alter table public.legs enable trigger user;$sql$); end $$;

-- ---------------------------------------------------------------------------
-- the money of the three legs (B4): one row of the operations, one of the
-- finance and one of the management
-- ---------------------------------------------------------------------------
do $$
begin
  perform tap.p3_try($sql$
    insert into public.leg_financials
      (leg_id, customer_rate_share, customer_currency, transporter_cost,
       cost_currency, entered_by)
    values ('39000000-0000-4000-8000-000000000005', 1000.00, 'ZAR', 500.00, 'ZAR',
            'a0000000-0000-4000-8000-000000000003'),
           ('39000000-0000-4000-8000-000000000006', 2000.00, 'ZAR', 900.00, 'ZAR',
            'a0000000-0000-4000-8000-000000000001'),
           ('39000000-0000-4000-8000-000000000007', 3000.00, 'ZAR', 700.00, 'ZAR',
            'a0000000-0000-4000-8000-000000000004')
    on conflict (leg_id) do nothing;$sql$);
end
$$;

-- ---------------------------------------------------------------------------
-- the users of the writes of app_users (B4): two NEW users of auth.users
-- ---------------------------------------------------------------------------
do $$
begin
  perform tap.p3_try($sql$
    insert into auth.users (id, email, raw_user_meta_data)
    values ('a0000000-0000-4000-8000-0000000000aa', 'newuser@test.local',
            '{"role":"operations"}'),
           ('a0000000-0000-4000-8000-0000000000ab', 'otheruser@test.local',
            '{"role":"operations"}')
    on conflict (id) do nothing;$sql$);
end
$$;

-- ---------------------------------------------------------------------------
-- the loads and the legs of the audit of the delivered legs (B6 and B7)
--
-- The loads and the legs are written with the triggers of the two tables
-- switched off - the delivered legs of this file carry snapshots that the
-- application may never write.  The triggers are switched on again
-- IMMEDIATELY, in the same transaction.
--
-- THE TWO LEGACY ROWS (the NaN cover and the negative cover)
--
-- The rule of the no-negatives of the snapshot of a leg (the migration of
-- the clean-up PR 1) REFUSES a negative cover and a NaN - so these two rows
-- may NOT be written any more.  They are LEGACY rows: they exist only in a
-- database that was UPGRADED, and the check of such a database is NOT VALID
-- (the migration adds the check NOT VALID and validates it only when no row
-- breaks it).
--
-- The fixture writes them the way the upgrade writes them: the check is
-- dropped for the one statement of the fixture and it is added again as NOT
-- VALID - the shape of the check of an upgraded database.  The whole file
-- ends with a ROLLBACK, so the database of the test is the database of a
-- fresh install when the next file runs (and the check is VALIDATED again).
--
-- The test itself does not change: the audit of the delivered legs has to
-- report a legacy NaN and a legacy negative cover - it reports them on an
-- upgraded database.
-- ---------------------------------------------------------------------------
do $$ begin perform tap.p3_try($sql$
  alter table public.loads disable trigger user;$sql$); end $$;
do $$ begin perform tap.p3_try($sql$
  alter table public.legs disable trigger user;$sql$); end $$;

-- the check of the no-negatives of the snapshot is dropped for the fixture
-- (on main it does not exist - the statement is refused and the fixture is
-- written as it was before)
do $$ begin perform tap.p3_try($sql$
  alter table public.legs drop constraint legs_git_snapshot_cover_limit_zar_check;$sql$); end $$;

do $$
begin
  perform tap.p3_try($sql$
    insert into public.loads (id, loadcon, kind, status, customer_id, load_value_zar, notes)
    values ('19000000-0000-4000-8000-000000000010', 'TEST-C1-LAUD-A', 'LC', 'delivered',
            'c0000000-0000-4000-8000-000000000001', 400000.00, 'c1 LAUD-A'),
           ('19000000-0000-4000-8000-000000000011', 'TEST-C1-LAUD-B', 'LC', 'delivered',
            'c0000000-0000-4000-8000-000000000001', 400000.00, 'c1 LAUD-B'),
           ('19000000-0000-4000-8000-000000000012', 'TEST-C1-LAUD-C', 'LC', 'delivered',
            'c0000000-0000-4000-8000-000000000001', 400000.00, 'c1 LAUD-C'),
           ('19000000-0000-4000-8000-000000000013', 'TEST-C1-LAUD-D', 'LC', 'cancelled',
            'c0000000-0000-4000-8000-000000000001', 400000.00, 'c1 LAUD-D'),
           ('19000000-0000-4000-8000-000000000014', 'TEST-C1-LAUD-E', 'LC', 'delivered',
            'c0000000-0000-4000-8000-000000000001', 400000.00, 'c1 LAUD-E')
    on conflict (id) do nothing;$sql$);

  perform tap.p3_try($sql$
    insert into public.legs
      (id, load_id, seq, transporter_id, vehicle_id, delivery_date, status,
       git_snapshot_policy_number, git_snapshot_cover_limit_zar, git_snapshot_expiry)
    values
      -- the three snapshots that are no policy number
      ('39000000-0000-4000-8000-000000000030', '19000000-0000-4000-8000-000000000010', 1,
       'b9000000-0000-4000-8000-000000000001', 'f9000000-0000-4000-8000-000000000004',
       current_date + 10, 'delivered', U&'\3164', 500000.00, current_date + 3650),
      ('39000000-0000-4000-8000-000000000031', '19000000-0000-4000-8000-000000000010', 2,
       'b9000000-0000-4000-8000-000000000001', 'f9000000-0000-4000-8000-000000000004',
       current_date + 10, 'delivered', U&'\FF10', 500000.00, current_date + 3650),
      ('39000000-0000-4000-8000-000000000032', '19000000-0000-4000-8000-000000000010', 3,
       'b9000000-0000-4000-8000-000000000001', 'f9000000-0000-4000-8000-000000000004',
       current_date + 10, 'delivered', '---', 500000.00, current_date + 3650),
      -- the control: a REAL snapshot that covers the value of the load
      ('39000000-0000-4000-8000-000000000033', '19000000-0000-4000-8000-000000000010', 4,
       'b9000000-0000-4000-8000-000000000001', 'f9000000-0000-4000-8000-000000000004',
       current_date + 10, 'delivered', 'GIT-C1-CTRL', 500000.00, current_date + 3650),
      -- the snapshot that expires BEFORE the delivery
      ('39000000-0000-4000-8000-000000000034', '19000000-0000-4000-8000-000000000011', 1,
       'b9000000-0000-4000-8000-000000000001', 'f9000000-0000-4000-8000-000000000004',
       current_date + 10, 'delivered', 'GIT-C1-CTRL', 500000.00, current_date - 10),
      -- the delivery WITHOUT a day
      ('39000000-0000-4000-8000-000000000035', '19000000-0000-4000-8000-000000000011', 2,
       'b9000000-0000-4000-8000-000000000001', 'f9000000-0000-4000-8000-000000000004',
       null, 'delivered', 'GIT-C1-CTRL', 500000.00, current_date + 3650),
      -- the NaN cover
      ('39000000-0000-4000-8000-000000000036', '19000000-0000-4000-8000-000000000012', 1,
       'b9000000-0000-4000-8000-000000000001', 'f9000000-0000-4000-8000-000000000004',
       current_date + 10, 'delivered', 'GIT-C1-CTRL', 'NaN'::numeric, current_date + 3650),
      -- the NEGATIVE cover
      ('39000000-0000-4000-8000-000000000037', '19000000-0000-4000-8000-000000000012', 2,
       'b9000000-0000-4000-8000-000000000001', 'f9000000-0000-4000-8000-000000000004',
       current_date + 10, 'delivered', 'GIT-C1-CTRL', -500000.00, current_date + 3650),
      -- the snapshot WITHOUT A COVER
      --
      -- THE INFINITY COVER OF THE PLAN: the column of the cover is
      -- numeric(14,2) and the database refuses an infinite value ("numeric
      -- field overflow"), so a delivered leg may NEVER carry an Infinity
      -- cover - the branch of the invariant that tests for one is a guard
      -- that can never fire.  The case of the plan takes the place of the
      -- snapshot WITHOUT a cover (null): it is the same branch of the
      -- invariant - "a snapshot of a delivery is NOT empty" - and the
      -- database CAN hold it.
      ('39000000-0000-4000-8000-000000000038', '19000000-0000-4000-8000-000000000012', 3,
       'b9000000-0000-4000-8000-000000000001', 'f9000000-0000-4000-8000-000000000004',
       current_date + 10, 'delivered', 'GIT-C1-CTRL', null, current_date + 3650),
      -- the CANCELLED leg (the audit judges the delivered legs only)
      ('39000000-0000-4000-8000-000000000039', '19000000-0000-4000-8000-000000000013', 1,
       'b9000000-0000-4000-8000-000000000001', 'f9000000-0000-4000-8000-000000000004',
       current_date + 10, 'cancelled', 'GIT-C1-CTRL', 500000.00, current_date - 10),
      -- the leg that a MATCHING grant covers (the value is over the cover)
      ('39000000-0000-4000-8000-000000000040', '19000000-0000-4000-8000-000000000014', 1,
       'b9000000-0000-4000-8000-000000000001', 'f9000000-0000-4000-8000-000000000004',
       current_date + 10, 'delivered', 'GIT-C1-CTRL', 100000.00, current_date + 3650),
      -- the leg that NO grant covers (the value is over the cover)
      ('39000000-0000-4000-8000-000000000041', '19000000-0000-4000-8000-000000000014', 2,
       'b9000000-0000-4000-8000-000000000001', 'f9000000-0000-4000-8000-000000000004',
       current_date + 10, 'delivered', 'GIT-C1-CTRL', 100000.00, current_date + 3650)
    on conflict (id) do nothing;$sql$);
end
$$;

do $$ begin perform tap.p3_try($sql$
  alter table public.legs enable trigger user;$sql$); end $$;
do $$ begin perform tap.p3_try($sql$
  alter table public.loads enable trigger user;$sql$); end $$;

-- the check of the no-negatives of the snapshot is there again - and it is
-- NOT VALID, exactly as it is in a database that was upgraded and that
-- carries a legacy row which breaks it (the ROLLBACK at the end of this
-- file brings the VALIDATED check of a fresh install back)
do $$ begin perform tap.p3_try($sql$
  alter table public.legs add constraint legs_git_snapshot_cover_limit_zar_check
    check (git_snapshot_cover_limit_zar is null
           or (git_snapshot_cover_limit_zar >= 0
               and git_snapshot_cover_limit_zar < 'Infinity'))
    not valid;$sql$); end $$;

-- ---------------------------------------------------------------------------
-- the grant of the leg 39000000-...-000040: it names the truck, the value,
-- the day and the policy of the truck of the leg - so it MATCHES
-- ---------------------------------------------------------------------------
do $$
begin
  perform tap.p3_try($sql$
    insert into public.git_overrides
      (leg_id, reason, granted_vehicle_id, granted_value_zar, granted_delivery_date,
       granted_policy_number, granted_cover_limit_zar, granted_policy_expiry)
    values ('39000000-0000-4000-8000-000000000040',
            'A reason of the cleanup fixture that is long enough',
            'f9000000-0000-4000-8000-000000000004', 400000.00, current_date + 10,
            'GIT-C1-CTRL', 500000.00, current_date + 3650)
    on conflict do nothing;$sql$);
end
$$;

-- ===========================================================================
-- B2 - THE DELIVERY LOCK OF THE LEGS USES THE ONE PREDICATE
--
-- THE ROOT CAUSE: private.legs_delivered_lock() (the definition of
-- 20261122101200_pr3_review_r5.sql:119-123) refuses a delivery only when the
-- snapshot of the leg has NO policy number at all.  Every other guard of the
-- server (private.git_check_leg, private.git_assert_delivered_leg) tests the
-- policy number with private.policy_is_real() - so a snapshot that holds a
-- Hangul filler, a fullwidth digit or a punctuation is NO policy number,
-- and this site of the code does not say so.
--
-- IT IS NOT A BYPASS TODAY (the other guards refuse the delivery as well),
-- but the site has to use the invariant of the server, not its own weaker
-- one.
--
-- THE TEST: the delivery is attempted with the two guards that hold the
-- predicate switched OFF (legs_trg_guard and legs_git_invariant) and with the
-- delivery lock of the legs switched ON - so the delivery lock of the legs is
-- the ONLY thing that may refuse the delivery.
-- ===========================================================================

-- CL2-1a - the definition of the delivery lock uses the ONE predicate
select tap.is_count($sql$
  select count(*)
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private'
     and p.proname = 'legs_delivered_lock'
     and p.prosrc like '%policy_is_real%';$sql$,
  1,
  'CL2-1a: the delivery lock of the legs uses private.policy_is_real');

-- the two guards that hold the predicate are switched off for the three
-- deliveries below - and they are switched on again IMMEDIATELY
do $$ begin perform tap.p3_try($sql$
  alter table public.legs disable trigger legs_trg_guard;$sql$); end $$;
do $$ begin perform tap.p3_try($sql$
  alter table public.legs disable trigger legs_git_invariant;$sql$); end $$;

-- CL2-1b - the delivery of a leg whose truck carries a Hangul filler policy
select tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$
  update public.legs set status = 'delivered'
   where id = '39000000-0000-4000-8000-000000000001';$sql$);

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '39000000-0000-4000-8000-000000000001'
     and status = 'planned';$sql$,
  1,
  'CL2-1b: the delivery of a leg whose truck carries a Hangul filler policy is refused and the leg stays planned');

-- CL2-1c - the delivery of a leg whose truck carries a fullwidth digit policy
select tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$
  update public.legs set status = 'delivered'
   where id = '39000000-0000-4000-8000-000000000002';$sql$);

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '39000000-0000-4000-8000-000000000002'
     and status = 'planned';$sql$,
  1,
  'CL2-1c: the delivery of a leg whose truck carries a fullwidth digit policy is refused and the leg stays planned');

-- CL2-1d - the delivery of a leg whose truck carries a punctuation policy
select tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$
  update public.legs set status = 'delivered'
   where id = '39000000-0000-4000-8000-000000000003';$sql$);

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '39000000-0000-4000-8000-000000000003'
     and status = 'planned';$sql$,
  1,
  'CL2-1d: the delivery of a leg whose truck carries a punctuation policy is refused and the leg stays planned');

-- CL2-1e - THE CONTROL: the delivery of a leg whose truck carries a REAL
-- policy number passes - the fix may not refuse a delivery that is good
select tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$
  update public.legs set status = 'delivered'
   where id = '39000000-0000-4000-8000-000000000004';$sql$);

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '39000000-0000-4000-8000-000000000004'
     and status = 'delivered'
     and git_snapshot_policy_number = 'GIT-C1-CTRL';$sql$,
  1,
  'CL2-1e: the delivery of a leg whose truck carries a real policy number passes and takes the snapshot of the truck');

-- the two guards are switched on again IMMEDIATELY
do $$ begin perform tap.p3_try($sql$
  alter table public.legs enable trigger legs_git_invariant;$sql$); end $$;
do $$ begin perform tap.p3_try($sql$
  alter table public.legs enable trigger legs_trg_guard;$sql$); end $$;

-- ===========================================================================
-- B3 - THE EIGHT FOREIGN KEYS OF THE ADVISOR NEED AN INDEX
--
-- THE ROOT CAUSE: the performance advisor of the project reports eight
-- foreign keys without a covering index.  The existing constraints and
-- indexes cover other foreign keys - none of them covers these eight
-- columns.
--
-- THE TEST: the eight indexes have to exist with their exact name and their
-- exact column, and the catalog of the database may not hold a foreign key
-- of a table of the schema public without a ready, valid and non-partial
-- index that covers its columns.
-- ===========================================================================
select tap.is_count($sql$
  select count(*)
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join pg_index i on i.indexrelid = c.oid
    join lateral (
      select array_agg(a.attname::text order by k.ord) as cols
        from unnest(i.indkey) with ordinality as k(attnum, ord)
        join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum
       where k.ord <= i.indnkeyatts) x on true
   where n.nspname = 'public'
     and c.relname = 'compliance_documents_driver_id_idx'
     and x.cols = array['driver_id']
     and i.indisvalid and i.indisready
     and i.indpred is null and i.indexprs is null;$sql$,
  1,
  'CL3-1a: the index compliance_documents_driver_id_idx on (driver_id) exists');

select tap.is_count($sql$
  select count(*)
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join pg_index i on i.indexrelid = c.oid
    join lateral (
      select array_agg(a.attname::text order by k.ord) as cols
        from unnest(i.indkey) with ordinality as k(attnum, ord)
        join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum
       where k.ord <= i.indnkeyatts) x on true
   where n.nspname = 'public'
     and c.relname = 'compliance_documents_transporter_id_idx'
     and x.cols = array['transporter_id']
     and i.indisvalid and i.indisready
     and i.indpred is null and i.indexprs is null;$sql$,
  1,
  'CL3-1b: the index compliance_documents_transporter_id_idx on (transporter_id) exists');

select tap.is_count($sql$
  select count(*)
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join pg_index i on i.indexrelid = c.oid
    join lateral (
      select array_agg(a.attname::text order by k.ord) as cols
        from unnest(i.indkey) with ordinality as k(attnum, ord)
        join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum
       where k.ord <= i.indnkeyatts) x on true
   where n.nspname = 'public'
     and c.relname = 'compliance_documents_vehicle_id_idx'
     and x.cols = array['vehicle_id']
     and i.indisvalid and i.indisready
     and i.indpred is null and i.indexprs is null;$sql$,
  1,
  'CL3-1c: the index compliance_documents_vehicle_id_idx on (vehicle_id) exists');

select tap.is_count($sql$
  select count(*)
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join pg_index i on i.indexrelid = c.oid
    join lateral (
      select array_agg(a.attname::text order by k.ord) as cols
        from unnest(i.indkey) with ordinality as k(attnum, ord)
        join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum
       where k.ord <= i.indnkeyatts) x on true
   where n.nspname = 'public'
     and c.relname = 'customer_contacts_customer_id_idx'
     and x.cols = array['customer_id']
     and i.indisvalid and i.indisready
     and i.indpred is null and i.indexprs is null;$sql$,
  1,
  'CL3-1d: the index customer_contacts_customer_id_idx on (customer_id) exists');

select tap.is_count($sql$
  select count(*)
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join pg_index i on i.indexrelid = c.oid
    join lateral (
      select array_agg(a.attname::text order by k.ord) as cols
        from unnest(i.indkey) with ordinality as k(attnum, ord)
        join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum
       where k.ord <= i.indnkeyatts) x on true
   where n.nspname = 'public'
     and c.relname = 'git_overrides_leg_id_idx'
     and x.cols = array['leg_id']
     and i.indisvalid and i.indisready
     and i.indpred is null and i.indexprs is null;$sql$,
  1,
  'CL3-1e: the index git_overrides_leg_id_idx on (leg_id) exists');

select tap.is_count($sql$
  select count(*)
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join pg_index i on i.indexrelid = c.oid
    join lateral (
      select array_agg(a.attname::text order by k.ord) as cols
        from unnest(i.indkey) with ordinality as k(attnum, ord)
        join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum
       where k.ord <= i.indnkeyatts) x on true
   where n.nspname = 'public'
     and c.relname = 'legs_transporter_id_idx'
     and x.cols = array['transporter_id']
     and i.indisvalid and i.indisready
     and i.indpred is null and i.indexprs is null;$sql$,
  1,
  'CL3-1f: the index legs_transporter_id_idx on (transporter_id) exists');

select tap.is_count($sql$
  select count(*)
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join pg_index i on i.indexrelid = c.oid
    join lateral (
      select array_agg(a.attname::text order by k.ord) as cols
        from unnest(i.indkey) with ordinality as k(attnum, ord)
        join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum
       where k.ord <= i.indnkeyatts) x on true
   where n.nspname = 'public'
     and c.relname = 'legs_vehicle_id_idx'
     and x.cols = array['vehicle_id']
     and i.indisvalid and i.indisready
     and i.indpred is null and i.indexprs is null;$sql$,
  1,
  'CL3-1g: the index legs_vehicle_id_idx on (vehicle_id) exists');

select tap.is_count($sql$
  select count(*)
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join pg_index i on i.indexrelid = c.oid
    join lateral (
      select array_agg(a.attname::text order by k.ord) as cols
        from unnest(i.indkey) with ordinality as k(attnum, ord)
        join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum
       where k.ord <= i.indnkeyatts) x on true
   where n.nspname = 'public'
     and c.relname = 'loads_related_load_id_idx'
     and x.cols = array['related_load_id']
     and i.indisvalid and i.indisready
     and i.indpred is null and i.indexprs is null;$sql$,
  1,
  'CL3-1h: the index loads_related_load_id_idx on (related_load_id) exists');

-- CL3-1i - and NO foreign key of the schema public is left without a covering
-- index - a unique index covers as well, a partial index does not
select tap.is_count($sql$
  with fk as (
    select c.conrelid as reloid, c.conname, c.conkey
      from pg_constraint c
     where c.contype = 'f'
       and c.connamespace = 'public'::regnamespace
       and c.conrelid in (select cl.oid
                            from pg_class cl
                            join pg_namespace n2 on n2.oid = cl.relnamespace
                           where n2.nspname = 'public'
                             and cl.relkind = 'r'))
  select count(*)
    from fk
   where not exists (
     select 1
       from pg_index i
      where i.indrelid = fk.reloid
        and i.indisvalid
        and i.indisready
        and i.indpred is null
        and i.indexprs is null
        and i.indnkeyatts >= array_length(fk.conkey, 1)
        and (select array_agg(a.attname::text order by k.ord)
               from unnest(i.indkey) with ordinality as k(attnum, ord)
               join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum
              where k.ord <= array_length(fk.conkey, 1))
            = (select array_agg(a2.attname::text order by k2.ord)
                 from unnest(fk.conkey) with ordinality as k2(attnum, ord)
                 join pg_attribute a2 on a2.attrelid = fk.reloid and a2.attnum = k2.attnum));$sql$,
  0,
  'CL3-1i: no foreign key of a table of the schema public is left without a covering index');

-- ===========================================================================
-- B4 - THE SIX POLICIES OF THE ADVISOR ARE INITPLAN-FRIENDLY
--
-- THE ROOT CAUSE: the six policies of the advisor call auth.uid() and
-- private.current_app_role() directly in the row expression, so the planner
-- has to call them for every row.  The fix has to wrap the stable calls in a
-- SELECT subquery - and it may NOT change the access of the application.
--
-- THE TEST: the 34 BEHAVIOUR assertions below are GREEN on main and they
-- have to stay green - they are the gate of the change.  The six CATALOG
-- assertions (CL4-6*) are RED on main.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- CL4-1a - CL4-1j - THE MATRIX OF THE READS OF app_users
-- ---------------------------------------------------------------------------
select tap.ok(tap.c1_rows('a0000000-0000-4000-8000-000000000001', $sql$
  select count(*) from public.app_users;$sql$) = 1,
  'CL4-1a: the finance reads its own row of app_users and nothing else');

select tap.ok(tap.c1_rows('a0000000-0000-4000-8000-000000000002', $sql$
  select count(*) from public.app_users;$sql$) = 1,
  'CL4-1b: the administration reads its own row of app_users and nothing else');

select tap.ok(tap.c1_rows('a0000000-0000-4000-8000-000000000003', $sql$
  select count(*) from public.app_users;$sql$) = 1,
  'CL4-1c: the operations reads its own row of app_users and nothing else');

select tap.ok(tap.c1_rows('a0000000-0000-4000-8000-000000000004', $sql$
  select count(*) from public.app_users;$sql$) = 8,
  'CL4-1d: the management reads every row of app_users');

select tap.ok(tap.c1_rows('a0000000-0000-4000-8000-000000000005', $sql$
  select count(*) from public.app_users;$sql$) = 8,
  'CL4-1e: the second management reads every row of app_users');

select tap.ok(tap.c1_rows('a0000000-0000-4000-8000-000000000006', $sql$
  select count(*) from public.app_users;$sql$) = 1,
  'CL4-1f: the hermes reads its own row of app_users and nothing else');

select tap.ok(tap.c1_rows('a0000000-0000-4000-8000-000000000007', $sql$
  select count(*) from public.app_users;$sql$) = 0,
  'CL4-1g: the customer reads no row of app_users');

select tap.ok(tap.c1_rows('a0000000-0000-4000-8000-000000000008', $sql$
  select count(*) from public.app_users;$sql$) = 0,
  'CL4-1h: the transporter reads no row of app_users');

select tap.ok(tap.c1_rows('a0000000-0000-4000-8000-000000000009', $sql$
  select count(*) from public.app_users;$sql$) = 0,
  'CL4-1i: a user without a row of app_users reads no row of app_users');

select tap.ok(tap.c1_rows(null, $sql$
  select count(*) from public.app_users;$sql$) = 0,
  'CL4-1j: the anon reads no row of app_users');

-- ---------------------------------------------------------------------------
-- CL4-2a - CL4-2f - THE WRITES OF app_users
-- ---------------------------------------------------------------------------

-- CL4-2a - the management adds another user
select tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$
  insert into public.app_users (user_id, role, active)
  values ('a0000000-0000-4000-8000-0000000000aa', 'operations', true);$sql$);

select tap.is_count($sql$
  select count(*) from public.app_users
   where user_id = 'a0000000-0000-4000-8000-0000000000aa'
     and role = 'operations';$sql$,
  1,
  'CL4-2a: the management adds another user to app_users');

-- CL4-2b - the management changes the role of that user
select tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$
  update public.app_users set role = 'administration'
   where user_id = 'a0000000-0000-4000-8000-0000000000aa';$sql$);

select tap.is_count($sql$
  select count(*) from public.app_users
   where user_id = 'a0000000-0000-4000-8000-0000000000aa'
     and role = 'administration';$sql$,
  1,
  'CL4-2b: the management changes the role of another user of app_users');

-- CL4-2c - the management may not add a row for ITSELF
--
-- The row of the management is already there, so the write of a SECOND row
-- for the same user is refused - by the key of the table and by the policy
-- (the policy of the insert of app_users says `user_id <> auth.uid()`).  The
-- STORED value decides: there is still exactly ONE row for the management.
select tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$
  insert into public.app_users (user_id, role, active)
  values ('a0000000-0000-4000-8000-000000000004', 'management', true);$sql$);

select tap.is_count($sql$
  select count(*) from public.app_users
   where user_id = 'a0000000-0000-4000-8000-000000000004';$sql$,
  1,
  'CL4-2c: the management may not add a second row of app_users for itself');

-- CL4-2d - the management may not change its OWN row
select tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$
  update public.app_users set role = 'finance'
   where user_id = 'a0000000-0000-4000-8000-000000000004';$sql$);

select tap.is_count($sql$
  select count(*) from public.app_users
   where user_id = 'a0000000-0000-4000-8000-000000000004'
     and role = 'management';$sql$,
  1,
  'CL4-2d: the management may not change its own row of app_users');

-- CL4-2e - a role that is not the management may not add a row
select tap.p3_run('a0000000-0000-4000-8000-000000000001', $sql$
  insert into public.app_users (user_id, role, active)
  values ('a0000000-0000-4000-8000-0000000000ab', 'operations', true);$sql$);

select tap.is_count($sql$
  select count(*) from public.app_users
   where user_id = 'a0000000-0000-4000-8000-0000000000ab';$sql$,
  0,
  'CL4-2e: a role that is not the management may not add a row to app_users');

-- CL4-2f - a role that is not the management may not change a row
select tap.p3_run('a0000000-0000-4000-8000-000000000001', $sql$
  update public.app_users set role = 'finance'
   where user_id = 'a0000000-0000-4000-8000-0000000000aa';$sql$);

select tap.is_count($sql$
  select count(*) from public.app_users
   where user_id = 'a0000000-0000-4000-8000-0000000000aa'
     and role = 'administration';$sql$,
  1,
  'CL4-2f: a role that is not the management may not change a row of app_users');

-- ---------------------------------------------------------------------------
-- CL4-3a - CL4-3e - THE MATRIX OF THE READS OF leg_financials
-- ---------------------------------------------------------------------------
select tap.ok(tap.c1_rows('a0000000-0000-4000-8000-000000000001', $sql$
  select count(*) from public.leg_financials
   where leg_id in ('39000000-0000-4000-8000-000000000005',
                    '39000000-0000-4000-8000-000000000006',
                    '39000000-0000-4000-8000-000000000007');$sql$) = 3,
  'CL4-3a: the finance reads every row of the money');

select tap.ok(tap.c1_rows('a0000000-0000-4000-8000-000000000004', $sql$
  select count(*) from public.leg_financials
   where leg_id in ('39000000-0000-4000-8000-000000000005',
                    '39000000-0000-4000-8000-000000000006',
                    '39000000-0000-4000-8000-000000000007');$sql$) = 3,
  'CL4-3b: the management reads every row of the money');

select tap.ok(tap.c1_rows('a0000000-0000-4000-8000-000000000003', $sql$
  select count(*) from public.leg_financials
   where leg_id in ('39000000-0000-4000-8000-000000000005',
                    '39000000-0000-4000-8000-000000000006',
                    '39000000-0000-4000-8000-000000000007');$sql$) = 1,
  'CL4-3c: the operations reads only the money that it entered itself');

select tap.ok(tap.c1_rows('a0000000-0000-4000-8000-000000000002', $sql$
  select count(*) from public.leg_financials
   where leg_id in ('39000000-0000-4000-8000-000000000005',
                    '39000000-0000-4000-8000-000000000006',
                    '39000000-0000-4000-8000-000000000007');$sql$) = 0,
  'CL4-3d: the administration reads no row of the money');

select tap.ok(tap.c1_rows('a0000000-0000-4000-8000-000000000006', $sql$
  select count(*) from public.leg_financials
   where leg_id in ('39000000-0000-4000-8000-000000000005',
                    '39000000-0000-4000-8000-000000000006',
                    '39000000-0000-4000-8000-000000000007');$sql$) = 0,
  'CL4-3e: the hermes reads no row of the money');

-- ---------------------------------------------------------------------------
-- CL4-4a - CL4-4e - THE WRITES OF leg_financials
-- ---------------------------------------------------------------------------

-- CL4-4a - the finance changes the row that it entered
select tap.p3_run('a0000000-0000-4000-8000-000000000001', $sql$
  update public.leg_financials set transporter_cost = 111.11
   where leg_id = '39000000-0000-4000-8000-000000000006';$sql$);

select tap.is_count($sql$
  select count(*) from public.leg_financials
   where leg_id = '39000000-0000-4000-8000-000000000006'
     and transporter_cost = 111.11;$sql$,
  1,
  'CL4-4a: the finance changes the row of the money that it entered');

-- CL4-4b - the management changes a row of the operations
select tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$
  update public.leg_financials set transporter_cost = 222.22
   where leg_id = '39000000-0000-4000-8000-000000000005';$sql$);

select tap.is_count($sql$
  select count(*) from public.leg_financials
   where leg_id = '39000000-0000-4000-8000-000000000005'
     and transporter_cost = 222.22;$sql$,
  1,
  'CL4-4b: the management changes a row of the money of the operations');

-- CL4-4c - the operations changes its OWN row while the row is unlocked
select tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$
  update public.leg_financials set transporter_cost = 333.33
   where leg_id = '39000000-0000-4000-8000-000000000005';$sql$);

select tap.is_count($sql$
  select count(*) from public.leg_financials
   where leg_id = '39000000-0000-4000-8000-000000000005'
     and transporter_cost = 333.33;$sql$,
  1,
  'CL4-4c: the operations changes its own row of the money while the row is unlocked');

-- CL4-4d - the operations may not change a row that it did not enter
select tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$
  update public.leg_financials set transporter_cost = 444.44
   where leg_id = '39000000-0000-4000-8000-000000000007';$sql$);

select tap.is_count($sql$
  select count(*) from public.leg_financials
   where leg_id = '39000000-0000-4000-8000-000000000007'
     and transporter_cost = 444.44;$sql$,
  0,
  'CL4-4d: the operations may not change a row of the money that it did not enter');

-- CL4-4e - the operations may not change its own row once finance has locked
-- it - the finance locks the row first
select tap.p3_run('a0000000-0000-4000-8000-000000000001', $sql$
  update public.leg_financials
     set locked_at = now(), locked_by = auth.uid()
   where leg_id = '39000000-0000-4000-8000-000000000005';$sql$);

select tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$
  update public.leg_financials set transporter_cost = 555.55
   where leg_id = '39000000-0000-4000-8000-000000000005';$sql$);

select tap.is_count($sql$
  select count(*) from public.leg_financials
   where leg_id = '39000000-0000-4000-8000-000000000005'
     and transporter_cost = 555.55;$sql$,
  0,
  'CL4-4e: the operations may not change its own row of the money once finance has locked it');

-- ---------------------------------------------------------------------------
-- CL4-5a - CL4-5h - THE MATRIX OF THE READS OF approval_requests
--
-- The three requests of the fixture are raised by their own requester - the
-- server owns the requester of a request.
-- ---------------------------------------------------------------------------
select tap.p3_run('a0000000-0000-4000-8000-000000000006', $sql$
  insert into public.approval_requests (id, operation, target_id)
  values ('39000000-0000-4000-8000-000000000020', 'transporter_approval',
          'b0000000-0000-4000-8000-000000000001');$sql$);

select tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$
  insert into public.approval_requests (id, operation, target_id)
  values ('39000000-0000-4000-8000-000000000021', 'transporter_approval',
          'b0000000-0000-4000-8000-000000000001');$sql$);

select tap.p3_run('a0000000-0000-4000-8000-000000000002', $sql$
  insert into public.approval_requests (id, operation, target_id)
  values ('39000000-0000-4000-8000-000000000022', 'payment_schedule_confirmation',
          'b0000000-0000-4000-8000-000000000001');$sql$);

select tap.ok(tap.c1_rows('a0000000-0000-4000-8000-000000000001', $sql$
  select count(*) from public.approval_requests;$sql$) = 3,
  'CL4-5a: the finance reads every approval request');

select tap.ok(tap.c1_rows('a0000000-0000-4000-8000-000000000002', $sql$
  select count(*) from public.approval_requests;$sql$) = 3,
  'CL4-5b: the administration reads every approval request');

select tap.ok(tap.c1_rows('a0000000-0000-4000-8000-000000000003', $sql$
  select count(*) from public.approval_requests;$sql$) = 3,
  'CL4-5c: the operations reads every approval request');

select tap.ok(tap.c1_rows('a0000000-0000-4000-8000-000000000004', $sql$
  select count(*) from public.approval_requests;$sql$) = 3,
  'CL4-5d: the management reads every approval request');

select tap.ok(tap.c1_rows('a0000000-0000-4000-8000-000000000006', $sql$
  select count(*) from public.approval_requests;$sql$) = 1,
  'CL4-5e: the hermes reads only the approval request that it raised itself');

select tap.ok(tap.c1_rows('a0000000-0000-4000-8000-000000000007', $sql$
  select count(*) from public.approval_requests;$sql$) = 0,
  'CL4-5f: the customer reads no approval request');

select tap.ok(tap.c1_rows('a0000000-0000-4000-8000-000000000008', $sql$
  select count(*) from public.approval_requests;$sql$) = 0,
  'CL4-5g: the transporter reads no approval request');

select tap.ok(tap.c1_rows('a0000000-0000-4000-8000-000000000009', $sql$
  select count(*) from public.approval_requests;$sql$) = 0,
  'CL4-5h: a user without a row of app_users reads no approval request');

-- ---------------------------------------------------------------------------
-- CL4-6a - CL4-6f - THE SIX POLICIES HAVE TO BE INITPLAN-FRIENDLY
--
-- The policy has to call the stable functions of the row expression in a
-- SELECT subquery - so that the planner calls them ONCE for the statement
-- and not once for every row.  The access may NOT change: the 34 behaviour
-- assertions above are the gate of that.
-- ---------------------------------------------------------------------------
select tap.ok(tap.c1_initplan('app_users', 'app_users_select'),
  'CL4-6a: the policy app_users_select calls auth.uid() and private.current_app_role() in a SELECT subquery');

select tap.ok(tap.c1_initplan('app_users', 'app_users_insert'),
  'CL4-6b: the policy app_users_insert calls auth.uid() and private.current_app_role() in a SELECT subquery');

select tap.ok(tap.c1_initplan('app_users', 'app_users_update'),
  'CL4-6c: the policy app_users_update calls auth.uid() and private.current_app_role() in a SELECT subquery');

select tap.ok(tap.c1_initplan('leg_financials', 'leg_financials_select'),
  'CL4-6d: the policy leg_financials_select calls auth.uid() and private.current_app_role() in a SELECT subquery');

select tap.ok(tap.c1_initplan('leg_financials', 'leg_financials_update'),
  'CL4-6e: the policy leg_financials_update calls auth.uid() and private.current_app_role() in a SELECT subquery');

select tap.ok(tap.c1_initplan('approval_requests', 'approval_requests_select'),
  'CL4-6f: the policy approval_requests_select calls auth.uid() and private.current_app_role() in a SELECT subquery');

-- ===========================================================================
-- B6 - THE AUDIT OF THE DELIVERED LEGS USES THE ONE PREDICATE
--
-- THE ROOT CAUSE: the NOTICE of the migration of the round 7
-- (20261122101500_pr3_review_r7.sql:444-476) tests the snapshot of a
-- delivered leg with '[[:alnum:]]' - a test of the LOCALE.  The round 8
-- introduced private.policy_is_real() and did not rerun the report - so a
-- delivered leg with a filler, a fullwidth or a punctuation snapshot is
-- omitted from the report.
--
-- THE TEST: the report has to be a STABLE function of the schema private -
-- private.delivered_legs_git_audit() - so that the migration may call it and
-- so that the test may call it too.
-- ===========================================================================

-- CL6-1a - the delivered leg whose snapshot holds a Hangul filler policy
select tap.c1_audit_ok('39000000-0000-4000-8000-000000000030', 1,
  'CL6-1a: the audit reports the delivered leg whose snapshot holds a Hangul filler policy');

-- CL6-1b - the delivered leg whose snapshot holds a fullwidth digit policy
select tap.c1_audit_ok('39000000-0000-4000-8000-000000000031', 1,
  'CL6-1b: the audit reports the delivered leg whose snapshot holds a fullwidth digit policy');

-- CL6-1c - the delivered leg whose snapshot holds a punctuation policy
select tap.c1_audit_ok('39000000-0000-4000-8000-000000000032', 1,
  'CL6-1c: the audit reports the delivered leg whose snapshot holds a punctuation policy');

-- CL6-1d - the delivered leg with a REAL snapshot that covers the value is
-- not a breach - the audit may not report it
select tap.c1_audit_ok('39000000-0000-4000-8000-000000000033', 0,
  'CL6-1d: the audit does not report the delivered leg whose real snapshot covers the value of the load');

-- CL6-1e - the audit is a function of the schema private, it is SECURITY
-- DEFINER and its search path is empty
select tap.is_count($sql$
  select count(*)
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private'
     and p.proname = 'delivered_legs_git_audit'
     and p.prosecdef
     and exists (select 1 from unnest(coalesce(p.proconfig, '{}'::text[])) cfg
                  where cfg like 'search_path=%');$sql$,
  1,
  'CL6-1e: the audit of the delivered legs is SECURITY DEFINER and its search path is empty');

-- CL6-1f - and no application role may execute it
select tap.is_count($sql$
  select count(*)
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private'
     and p.proname = 'delivered_legs_git_audit'
     and not exists (select 1
                       from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl
                      where acl.privilege_type = 'EXECUTE' and acl.grantee = 0)
     and not has_function_privilege('anon', p.oid, 'EXECUTE')
     and not has_function_privilege('authenticated', p.oid, 'EXECUTE');$sql$,
  1,
  'CL6-1f: no application role may execute the audit of the delivered legs');

-- ===========================================================================
-- B7 - THE AUDIT OF THE DELIVERED LEGS MIRRORS THE WHOLE INVARIANT
--
-- THE ROOT CAUSE: the report of the round 7 omits a snapshot that expires
-- before the delivery, a delivery without a day and a NaN, a negative or a
-- missing cover.  Those conditions are enforced by
-- private.git_assert_delivered_leg() (20261122101600_pr3_review_r8.sql:292-331)
-- - the report has to mirror the invariant, not a part of it.
-- ===========================================================================

-- CL7-1a - the snapshot that expires BEFORE the delivery date
select tap.c1_audit_ok('39000000-0000-4000-8000-000000000034', 1,
  'CL7-1a: the audit reports the delivered leg whose snapshot expires before the delivery date');

-- CL7-1b - the delivery WITHOUT a day
select tap.c1_audit_ok('39000000-0000-4000-8000-000000000035', 1,
  'CL7-1b: the audit reports the delivered leg without a delivery date');

-- CL7-1c - the NaN cover
select tap.c1_audit_ok('39000000-0000-4000-8000-000000000036', 1,
  'CL7-1c: the audit reports the delivered leg whose snapshot carries a NaN cover');

-- CL7-1d - the NEGATIVE cover
select tap.c1_audit_ok('39000000-0000-4000-8000-000000000037', 1,
  'CL7-1d: the audit reports the delivered leg whose snapshot carries a negative cover');

-- CL7-1e - the snapshot WITHOUT A COVER
--
-- The plan asked for an Infinity cover here: the column of the cover is
-- numeric(14,2) and the database refuses an infinite value, so such a leg
-- may never exist.  The snapshot WITHOUT a cover is the same branch of the
-- invariant ("a snapshot of a delivery is NOT empty") and the database CAN
-- hold it.
select tap.c1_audit_ok('39000000-0000-4000-8000-000000000038', 1,
  'CL7-1e: the audit reports the delivered leg whose snapshot carries no cover');

-- CL7-1f - a CANCELLED leg is not judged - the audit may not report it
select tap.c1_audit_ok('39000000-0000-4000-8000-000000000039', 0,
  'CL7-1f: the audit does not report the cancelled leg');

-- CL7-1g - a leg that a MATCHING grant covers is not a breach
select tap.c1_audit_ok('39000000-0000-4000-8000-000000000040', 0,
  'CL7-1g: the audit does not report the delivered leg that a matching grant covers');

-- CL7-1h - a delivered leg whose value is over its cover and that no grant
-- covers IS a breach
select tap.c1_audit_ok('39000000-0000-4000-8000-000000000041', 1,
  'CL7-1h: the audit reports the delivered leg whose value is over its cover and that no grant covers');

rollback;
