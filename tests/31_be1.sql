-- plan: 107
-- tests/31_be1.sql
--
-- BE-1 - THE FAILING TESTS OF THE OPERATIONAL LOAD FIELDS, OF THE LEG
-- ADDRESSES, OF THE DRIVERS AND OF THE MILESTONES.
--
-- This file is the TESTS-FIRST half of BE-1 (Herman's OK on the plan of
-- 23 Nov 2026, Max's decisions of 23 Nov 2026 10:07 SAST).  Every assertion
-- that fails here is a rule that the migration of BE-1 has to bring, and
-- every assertion that passes here proves that BE-1 does NOT change the
-- access of the application.
--
-- A NOTE OF THE COUNTS (the numbers in the merged files are history and
-- they stay history): the header of the migration of BE-1
-- (20261123110000_be1.sql) names the "98 assertions" of this file - that was
-- the count of the TESTS-FIRST commit of BE-1, the commit that declared the
-- rules before the migration existed.  The file carries 107 assertions today
-- (the decoy of the leg_id of the review of BE-1 added the nine of them) -
-- the count of the plan of this file is the one that counts.
--
-- WHAT IS IN THIS FILE
--   BE1-1*  the CATALOG: the seven columns of the loads, the three columns
--           of the legs, the seven columns of the new table of the
--           milestones, the two new indexes, the vocabulary of the
--           milestones, the RLS and the grants, the initplan form of the new
--           policies and the absence of money - 22 assertions;
--   BE1-2*  the BEHAVIOUR: the normalisation of the text (trimmed, blank is
--           NULL, a length cap), the two sent timestamps, the driver of a
--           leg and the milestones - 31 assertions;
--   BE1-3*  the ACCESS MATRIX: finance, administration, operations,
--           management, hermes, a user without a row and anon - 14 assertions;
--   BE1-4*  the LOCKS: the delivered and the cancelled parents, the
--           milestones that lock with their parent and the management edit
--           with a reason - 26 assertions;
--   BE1-5*  the RULES OF THE MILESTONES: the server stamp, the immovable
--           leg, the audit, the no-delete trigger, the required columns, the
--           repeats and the cap of the comment - 14 assertions.
--
-- THE HOUSE RULES (the house rules of tests/29_cleanup1.sql):
--   * every assertion decides on a STORED value, on a CATALOG fact or on a
--     REFUSAL - never on "no error" alone;
--   * a write that has to be refused may be refused with an error or it may
--     be ignored silently by the RLS - in both cases the STORED value
--     decides;
--   * a MISSING table, a MISSING column and a MISSING function never abort
--     this file: they give a clean `not ok` - and they NEVER count as a
--     valid refusal (the helpers below say 'missing' for those errors);
--   * every row is made up ("Test Driver BE1 A1", "REF-BE1-001", ...).
--
-- THE USERS (tests/seed.sql):
--   a0000000-0000-4000-8000-000000000001  finance
--   a0000000-0000-4000-8000-000000000002  administration
--   a0000000-0000-4000-8000-000000000003  operations
--   a0000000-0000-4000-8000-000000000004  management (user 1)
--   a0000000-0000-4000-8000-000000000005  management (user 2)
--   a0000000-0000-4000-8000-000000000006  hermes
--   a0000000-0000-4000-8000-000000000009  no app_users row (the claims of the
--                                           user say management)
--
-- THE FIXTURES (all synthetic):
--   d0000000-...-000000000001  Test Driver BE1 A1 (of the transporter A)
--   d0000000-...-000000000002  Test Driver BE1 A2 (of the transporter A)
--   d0000000-...-000000000003  Test Driver BE1 B1 (of the transporter B)
--   d0000000-...-000000000004  Test Driver BE1 A3 (of the transporter A - the
--                                driver of the POSITIVE CONTROL of BE1-2i: no
--                                leg references it)
--   10000000-...-0000000000b1  L-OPEN   - the open load of the office
--   10000000-...-0000000000b2  L-DEL    - the delivered load
--   10000000-...-0000000000b3  L-CANC   - the cancelled load
--   10000000-...-0000000000b4  L-DLEG   - the open load with a DELIVERED leg
--   10000000-...-0000000000b5  L-CLEG   - the cancelled load with a DELIVERED leg
--   10000000-...-0000000000b6  L-CLEG2  - the open load with a CANCELLED leg
--   10000000-...-0000000000b7  L-ROLE   - the load of the access matrix
--   10000000-...-0000000000b8  L-TEXT   - the load of the normalisation
--   10000000-...-0000000000c3  L-NBSP   - the load of the unicode whitespace
--   20000000-...-0000000000c3  G-NBSP   - the leg of L-NBSP
--   50000000-...-0000000000e1  M-NBSP   - the milestone of G-OPEN
--   20000000-...-0000000000b1  G-OPEN   - the open leg of L-OPEN (tr. A)
--   20000000-...-0000000000b2  G-DEL    - the delivered leg of L-DEL
--   20000000-...-0000000000b3  G-CANC   - the cancelled leg of L-CANC
--   20000000-...-0000000000b4  G-DLEG   - the delivered leg of L-DLEG
--   20000000-...-0000000000b5  G-CLEG   - the delivered leg of L-CLEG
--   20000000-...-0000000000b6  G-CLEG2  - the cancelled leg of L-CLEG2
--   20000000-...-0000000000b7  G-NOV    - the leg WITHOUT a truck of L-OPEN
--   20000000-...-0000000000b8  G-ROLE   - the leg of L-ROLE (tr. A)
--   20000000-...-0000000000b9  G-TB     - the leg of L-OPEN of the transporter B
--   50000000-...-0000000000b1  M-OPEN   - the milestone of G-OPEN
--   50000000-...-0000000000b2  M-DEL    - the milestone of G-DEL
--   50000000-...-0000000000b3  M-CANC   - the milestone of G-CANC
--   50000000-...-0000000000b4  M-DLEG   - the milestone of G-DLEG
--   50000000-...-0000000000b5  M-CLEG   - the milestone of G-CLEG
--   50000000-...-0000000000b6  M-CLEG2  - the milestone of G-CLEG2
--   50000000-...-0000000000b7  M-ROLE   - the milestone of G-ROLE
--
-- THE TEXT RULES OF MAX (23 Nov 2026 10:07 SAST):
--   * every new text field is TRIMMED on the write;
--   * a text that holds nothing visible (the whitespace and the invisible
--     characters only) is stored as NULL - never as an empty string;
--   * a text that is longer than the cap of about 200 characters is REFUSED
--     and is not stored;
--   * the sent timestamps are nullable timestamptz and only operations and
--     management may set them;
--   * a milestone needs its occurred_at, its created_by and its created_at;
--   * the milestones repeat (two border posts are two milestones), they are
--     not ordered and the comment is optional;
--   * a milestone locks with its parent - there is NO management exception
--     with a reason in BE-1.
begin;
\ir helpers.sql
\ir pr3_helpers.sql
\ir seed.sql

-- ---------------------------------------------------------------------------
-- the helpers of BE-1
--
--   tap.be1_write(uid, sql)  - 'ok' when the write ran, 'refused' when it
--                               was refused with a REAL error and 'missing'
--                               when the statement failed because the table,
--                               the column or the function does not exist yet
--                               (a missing object NEVER counts as a refusal);
--   tap.be1_rows(uid, sql)   - the number of the rows the role sees, 0 when
--                               the role may not read the table at all and
--                               -1 when the object does not exist;
--   tap.be1_initplan(table)  - is EVERY policy of the table initplan
--                               friendly?
-- ---------------------------------------------------------------------------
create or replace function tap.be1_write(p_uid uuid, p_sql text) returns text
language plpgsql
as $$
declare
  v_err text;
begin
  if p_uid is null then
    perform tap.login_anon();
  else
    perform tap.login(p_uid);
  end if;

  begin
    execute p_sql;
  exception when others then
    v_err := regexp_replace(sqlerrm, '[\r\n]+', ' ', 'g');
  end;

  -- the session goes back to postgres: the row of the assertion is read
  -- without the RLS of the caller
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);

  if v_err is null then
    return 'ok';
  end if;

  -- a MISSING object proves nothing: the statement never reached the rule
  -- under test
  if v_err ilike '%does not exist%' or v_err ilike 'undefined_table%'
     or v_err ilike 'undefined_column%' or v_err ilike 'undefined_function%'
     or v_err ilike 'undefined_object%' or v_err ilike 'undefined_parameter%' then
    return 'missing';
  end if;

  return 'refused';
end
$$;

create or replace function tap.be1_rows(p_uid uuid, p_sql text) returns bigint
language plpgsql
as $$
declare
  v_res text;
begin
  v_res := tap.p3_count(p_uid, p_sql);

  if v_res like 'ok:%' then
    begin
      return substring(v_res from 4)::bigint;
    exception when others then
      return -1;
    end;
  end if;

  if v_res ilike '%does not exist%' or v_res ilike 'undefined_table%'
     or v_res ilike 'undefined_column%' or v_res ilike 'undefined_function%'
     or v_res ilike 'undefined_object%' or v_res ilike 'undefined_parameter%' then
    return -1;
  end if;

  -- a PERMISSION error means that the role may not read the table at all:
  -- it sees NO row - that is a refusal and not a failure of the test
  if v_res ilike '%permission denied%' then
    return 0;
  end if;

  return -1;
end
$$;

create or replace function tap.be1_initplan(p_table text) returns boolean
language plpgsql
stable
as $$
declare
  r       record;
  v_text  text;
  v_count int := 0;
begin
  for r in
    select p.qual, p.with_check
      from pg_policies p
     where p.schemaname = 'public'
       and p.tablename = p_table
  loop
    v_count := v_count + 1;
    v_text := coalesce(r.qual, '') || ' ' || coalesce(r.with_check, '');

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
  end loop;

  -- a table without a policy is not initplan friendly
  return v_count > 0;
end
$$;

grant execute on all functions in schema tap to anon, authenticated, public;

-- ---------------------------------------------------------------------------
-- the fixtures
--
-- Every statement of the setup runs through tap.p3_try (or through
-- tap.p3_run for the milestones), which swallows the error: a table that
-- does not exist yet must not abort the file.
-- ---------------------------------------------------------------------------
do $$
begin
  -- the drivers: two of the transporter A and one of the transporter B
  perform tap.p3_try($s$
    insert into public.transporter_drivers (id, transporter_id, full_name, licence_number)
    values ('d0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001',
            'Test Driver BE1 A1', 'TEST-BE1-A1'),
           ('d0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001',
            'Test Driver BE1 A2', 'TEST-BE1-A2'),
           ('d0000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000002',
            'Test Driver BE1 B1', 'TEST-BE1-B1'),
           ('d0000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000001',
            'Test Driver BE1 A3', 'TEST-BE1-A3')
    on conflict (id) do nothing;$s$);

  -- the loads - every one of them is a DRAFT first, the ones that have to be
  -- closed are closed below
  --
  -- The loads are written with the columns of TODAY - the new columns are
  -- set by the UPDATE below, so that the fixture of a delivered or of a
  -- cancelled load is there even when the columns of BE-1 do not exist yet.
  perform tap.p3_try($s$
    insert into public.loads (id, kind, status, customer_id, load_value_zar, notes)
    values ('10000000-0000-4000-8000-0000000000b1', 'LC', 'draft',
            'c0000000-0000-4000-8000-000000000001', 1000.00, 't31 L-OPEN'),
           ('10000000-0000-4000-8000-0000000000b2', 'LC', 'draft',
            'c0000000-0000-4000-8000-000000000001', 1000.00, 't31 L-DEL'),
           ('10000000-0000-4000-8000-0000000000b3', 'LC', 'draft',
            'c0000000-0000-4000-8000-000000000001', 1000.00, 't31 L-CANC'),
           ('10000000-0000-4000-8000-0000000000b4', 'LC', 'draft',
            'c0000000-0000-4000-8000-000000000001', 1000.00, 't31 L-DLEG'),
           ('10000000-0000-4000-8000-0000000000b5', 'LC', 'draft',
            'c0000000-0000-4000-8000-000000000001', 1000.00, 't31 L-CLEG'),
           ('10000000-0000-4000-8000-0000000000b6', 'LC', 'draft',
            'c0000000-0000-4000-8000-000000000001', 1000.00, 't31 L-CLEG2'),
           ('10000000-0000-4000-8000-0000000000b7', 'LC', 'draft',
            'c0000000-0000-4000-8000-000000000001', 1000.00, 't31 L-ROLE'),
           ('10000000-0000-4000-8000-0000000000b8', 'LC', 'draft',
            'c0000000-0000-4000-8000-000000000001', 1000.00, 't31 L-TEXT')
    on conflict (id) do nothing;$s$);

  -- the new fields of the loads (the columns of BE-1 do not exist yet)
  perform tap.p3_try($s$
    update public.loads l
       set customer_reference = c.ref,
           depot = c.dep,
           controller = c.ctl
      from (values
              ('10000000-0000-4000-8000-0000000000b1'::uuid, 'REF-OPEN', 'Depot Open', 'Controller Open'),
              ('10000000-0000-4000-8000-0000000000b2'::uuid, 'REF-DEL', 'Depot Del', 'Controller Del'),
              ('10000000-0000-4000-8000-0000000000b3'::uuid, 'REF-CANC', 'Depot Canc', 'Controller Canc'),
              ('10000000-0000-4000-8000-0000000000b4'::uuid, 'REF-DLEG', 'Depot Dleg', 'Controller Dleg'),
              ('10000000-0000-4000-8000-0000000000b5'::uuid, 'REF-CLEG', 'Depot Cleg', 'Controller Cleg'),
              ('10000000-0000-4000-8000-0000000000b6'::uuid, 'REF-CLEG2', 'Depot Cleg2', 'Controller Cleg2'),
              ('10000000-0000-4000-8000-0000000000b7'::uuid, 'ORIGINAL', 'Depot Role', 'Controller Role'),
              ('10000000-0000-4000-8000-0000000000b8'::uuid, 'ORIGINAL', 'Depot Text', 'Controller Text')
            ) as c(id, ref, dep, ctl)
     where l.id = c.id;$s$);

  -- the legs of the fixtures
  perform tap.p3_try($s$
    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id,
                             delivery_date, status)
    values ('20000000-0000-4000-8000-0000000000b1', '10000000-0000-4000-8000-0000000000b1', 1,
            'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned'),
           ('20000000-0000-4000-8000-0000000000b2', '10000000-0000-4000-8000-0000000000b2', 1,
            'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned'),
           ('20000000-0000-4000-8000-0000000000b3', '10000000-0000-4000-8000-0000000000b3', 1,
            'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned'),
           ('20000000-0000-4000-8000-0000000000b4', '10000000-0000-4000-8000-0000000000b4', 1,
            'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned'),
           ('20000000-0000-4000-8000-0000000000b5', '10000000-0000-4000-8000-0000000000b5', 1,
            'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned'),
           ('20000000-0000-4000-8000-0000000000b6', '10000000-0000-4000-8000-0000000000b6', 1,
            'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned'),
           ('20000000-0000-4000-8000-0000000000b7', '10000000-0000-4000-8000-0000000000b1', 2,
            'b0000000-0000-4000-8000-000000000001', null,
            current_date + 10, 'planned'),
           ('20000000-0000-4000-8000-0000000000b9', '10000000-0000-4000-8000-0000000000b1', 3,
            'b0000000-0000-4000-8000-000000000002', null,
            current_date + 10, 'planned'),
           ('20000000-0000-4000-8000-0000000000b8', '10000000-0000-4000-8000-0000000000b7', 1,
            'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned')
    on conflict (id) do nothing;$s$);

  -- the new fields of the legs (the columns of BE-1 do not exist yet)
  perform tap.p3_try($s$
    update public.legs l
       set loading_address = c.lad,
           offloading_address = c.oad
      from (values
              ('20000000-0000-4000-8000-0000000000b1'::uuid, 'Load Address Open', 'Off Address Open'),
              ('20000000-0000-4000-8000-0000000000b2'::uuid, 'Load Address Del', 'Off Address Del'),
              ('20000000-0000-4000-8000-0000000000b3'::uuid, 'Load Address Canc', 'Off Address Canc'),
              ('20000000-0000-4000-8000-0000000000b4'::uuid, 'Load Address Dleg', 'Off Address Dleg'),
              ('20000000-0000-4000-8000-0000000000b5'::uuid, 'Load Address Cleg', 'Off Address Cleg'),
              ('20000000-0000-4000-8000-0000000000b6'::uuid, 'Load Address Cleg2', 'Off Address Cleg2'),
              ('20000000-0000-4000-8000-0000000000b7'::uuid, 'Load Address Nov', 'Off Address Nov'),
              ('20000000-0000-4000-8000-0000000000b9'::uuid, 'Load Address Tb', 'Off Address Tb'),
              ('20000000-0000-4000-8000-0000000000b8'::uuid, 'Load Address Role', 'Off Address Role')
            ) as c(id, lad, oad)
     where l.id = c.id;$s$);

  -- the milestones of the fixtures - they are written by the OPERATIONS user,
  -- because the creator of a milestone belongs to the server and a milestone
  -- of the server has no session
  perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $s$
    insert into public.leg_milestones
      (id, leg_id, milestone_type, occurred_at, comment, created_by, created_at)
    values ('50000000-0000-4000-8000-0000000000b1', '20000000-0000-4000-8000-0000000000b1',
            'loading', now() - interval '4 hours', 'first stop of the day',
            'a0000000-0000-4000-8000-000000000003', now() - interval '4 hours'),
           ('50000000-0000-4000-8000-0000000000b2', '20000000-0000-4000-8000-0000000000b2',
            'loading', now() - interval '4 hours', 'the stop of the delivered leg',
            'a0000000-0000-4000-8000-000000000003', now() - interval '4 hours'),
           ('50000000-0000-4000-8000-0000000000b3', '20000000-0000-4000-8000-0000000000b3',
            'loading', now() - interval '4 hours', 'the stop of the cancelled leg',
            'a0000000-0000-4000-8000-000000000003', now() - interval '4 hours'),
           ('50000000-0000-4000-8000-0000000000b4', '20000000-0000-4000-8000-0000000000b4',
            'loading', now() - interval '4 hours', 'the stop of the delivered leg',
            'a0000000-0000-4000-8000-000000000003', now() - interval '4 hours'),
           ('50000000-0000-4000-8000-0000000000b5', '20000000-0000-4000-8000-0000000000b5',
            'loading', now() - interval '4 hours', 'the stop of the delivered leg',
            'a0000000-0000-4000-8000-000000000003', now() - interval '4 hours'),
           ('50000000-0000-4000-8000-0000000000b6', '20000000-0000-4000-8000-0000000000b6',
            'loading', now() - interval '4 hours', 'the stop of the cancelled leg',
            'a0000000-0000-4000-8000-000000000003', now() - interval '4 hours'),
           ('50000000-0000-4000-8000-0000000000b7', '20000000-0000-4000-8000-0000000000b8',
            'loading', now() - interval '4 hours', 'the stop of the office leg',
            'a0000000-0000-4000-8000-000000000003', now() - interval '4 hours')
    on conflict (id) do nothing;$s$);

  -- the closes: the parents of the milestones are closed AFTER the
  -- milestones were written
  perform tap.p3_try($s$
    update public.loads set status = 'delivered'
     where id = '10000000-0000-4000-8000-0000000000b2';$s$);

  perform tap.p3_try($s$
    update public.loads set status = 'cancelled'
     where id = '10000000-0000-4000-8000-0000000000b3';$s$);

  perform tap.p3_try($s$
    update public.legs set status = 'delivered'
     where id = '20000000-0000-4000-8000-0000000000b4';$s$);

  perform tap.p3_try($s$
    update public.legs set status = 'delivered'
     where id = '20000000-0000-4000-8000-0000000000b5';$s$);

  perform tap.p3_try($s$
    update public.loads set status = 'cancelled'
     where id = '10000000-0000-4000-8000-0000000000b5';$s$);

  perform tap.p3_try($s$
    update public.legs set status = 'cancelled'
     where id = '20000000-0000-4000-8000-0000000000b6';$s$);
end
$$;

-- ===========================================================================
-- BE1-1: THE CATALOG
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- BE1-1a: the seven new columns of the loads
--
-- Every one of them is text or timestamptz, it is NULLABLE and it has no
-- default other than NULL - there is no CHECK and no foreign key on them.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  with expected (column_name, data_type, not_null, default_pattern) as (values
    ('customer_reference',             'text',                     false, '@null'),
    ('customer_request_details',       'text',                     false, '@null'),
    ('commercial_requirements',        'text',                     false, '@null'),
    ('depot',                          'text',                     false, '@null'),
    ('controller',                     'text',                     false, '@null'),
    ('loadcon_sent_to_transporter_at', 'timestamp with time zone', false, '@null'),
    ('loadcon_sent_to_customer_at',    'timestamp with time zone', false, '@null'))
  select to_regclass('public.loads') is not null
     and not exists (
           select 1
             from expected e
            where not exists (
                    select 1
                      from information_schema.columns c
                     where c.table_schema = 'public'
                       and c.table_name   = 'loads'
                       and c.column_name  = e.column_name
                       and c.data_type    = e.data_type
                       and ((e.not_null and c.is_nullable = 'NO')
                            or (not e.not_null and c.is_nullable = 'YES'))
                       and ((e.default_pattern = '@null'
                             and (c.column_default is null
                                  or c.column_default ilike '%null%'))
                            or (e.default_pattern <> '@null'
                                and c.column_default ilike e.default_pattern))));$sql$,
  'BE1-1a: the loads carry the seven new BE-1 columns with the expected type, nullability and default');

-- ---------------------------------------------------------------------------
-- BE1-1b: the three new columns of the legs
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  with expected (column_name, data_type, not_null, default_pattern) as (values
    ('loading_address',   'text', false, '@null'),
    ('offloading_address', 'text', false, '@null'),
    ('driver_id',         'uuid', false, '@null'))
  select to_regclass('public.legs') is not null
     and not exists (
           select 1
             from expected e
            where not exists (
                    select 1
                      from information_schema.columns c
                     where c.table_schema = 'public'
                       and c.table_name   = 'legs'
                       and c.column_name  = e.column_name
                       and c.data_type    = e.data_type
                       and ((e.not_null and c.is_nullable = 'NO')
                            or (not e.not_null and c.is_nullable = 'YES'))
                       and ((e.default_pattern = '@null'
                             and (c.column_default is null
                                  or c.column_default ilike '%null%'))
                            or (e.default_pattern <> '@null'
                                and c.column_default ilike e.default_pattern))));$sql$,
  'BE1-1b: the legs carry the three new BE-1 columns with the expected type, nullability and default');

-- ---------------------------------------------------------------------------
-- BE1-1b (the second half): the foreign key of the driver
--
-- public.legs.driver_id references public.transporter_drivers(id) with the
-- default NO ACTION.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select exists (
           select 1
             from pg_constraint con
             join pg_class rel on rel.oid = con.conrelid
             join pg_namespace n on n.oid = rel.relnamespace
             join pg_class frel on frel.oid = con.confrelid
             join pg_attribute a on a.attrelid = rel.oid
                                and a.attnum = con.conkey[1]
            where n.nspname = 'public'
              and rel.relname = 'legs'
              and con.contype = 'f'
              and frel.relname = 'transporter_drivers'
              and a.attname = 'driver_id'
              and con.confdeltype = 'a'
              and not con.condeferrable);$sql$,
  'BE1-1b: the driver of a leg is a foreign key to public.transporter_drivers with NO ACTION');

-- ---------------------------------------------------------------------------
-- BE1-1c: the seven columns of the new table of the milestones
--
-- Max (23 Nov 2026): a milestone needs its occurred_at, its created_by and
-- its created_at - the three of them are NOT NULL.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  with expected (column_name, data_type, not_null, default_pattern) as (values
    ('id',            'uuid',                    true,  '%gen_random_uuid%'),
    ('leg_id',        'uuid',                    true,  '@nodefault'),
    ('milestone_type','text',                    true,  '@nodefault'),
    ('occurred_at',   'timestamp with time zone', true,  '%now()%'),
    ('comment',       'text',                    false, '@null'),
    ('created_by',    'uuid',                    true,  '%auth.uid()%'),
    ('created_at',    'timestamp with time zone', true,  '%now()%'))
  select to_regclass('public.leg_milestones') is not null
     and not exists (
           select 1
             from expected e
            where not exists (
                    select 1
                      from information_schema.columns c
                     where c.table_schema = 'public'
                       and c.table_name   = 'leg_milestones'
                       and c.column_name  = e.column_name
                       and c.data_type    = e.data_type
                       and ((e.not_null and c.is_nullable = 'NO')
                            or (not e.not_null and c.is_nullable = 'YES'))
                       and ((e.default_pattern = '@null'
                             and (c.column_default is null
                                  or c.column_default ilike '%null%'))
                            or (e.default_pattern = '@nodefault'
                                and c.column_default is null)
                            or (e.default_pattern <> '@null'
                                and e.default_pattern <> '@nodefault'
                                and c.column_default ilike e.default_pattern))));$sql$,
  'BE1-1c: the milestones carry the seven expected columns with the expected type, nullability and default');

-- ---------------------------------------------------------------------------
-- BE1-1c (the second half): the primary key and the foreign key of the leg
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select exists (
           select 1
             from pg_constraint con
             join pg_class rel on rel.oid = con.conrelid
             join pg_namespace n on n.oid = rel.relnamespace
             left join pg_class frel on frel.oid = con.confrelid
            where n.nspname = 'public'
              and rel.relname = 'leg_milestones'
              and con.contype = 'p'
              and con.conkey = array[(select attnum from pg_attribute
                                       where attrelid = rel.oid and attname = 'id')])
     and exists (
           select 1
             from pg_constraint con
             join pg_class rel on rel.oid = con.conrelid
             join pg_namespace n on n.oid = rel.relnamespace
             join pg_class frel on frel.oid = con.confrelid
             join pg_attribute a on a.attrelid = rel.oid
                                and a.attnum = con.conkey[1]
            where n.nspname = 'public'
              and rel.relname = 'leg_milestones'
              and con.contype = 'f'
              and frel.relname = 'legs'
              and a.attname = 'leg_id'
              and con.confdeltype = 'a'
              and not con.condeferrable);$sql$,
  'BE1-1c: the milestone has the primary key of its id and the foreign key of its leg');

-- ---------------------------------------------------------------------------
-- BE1-1d: the two new indexes of the foreign keys
--
-- Both of them are valid, both of them are NOT partial and both of them
-- cover the column of their foreign key.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select (select count(*)
            from pg_index i
            join pg_class c on c.oid = i.indexrelid
            join pg_am am on am.oid = c.relam
            join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public'
             and ((c.relname = 'legs_driver_id_idx'
                   and c.relnamespace = 'public'::regnamespace)
               or (c.relname = 'leg_milestones_leg_id_idx'
                   and c.relnamespace = 'public'::regnamespace))
             and am.amname = 'btree'
             and i.indisvalid
             and i.indisready
             and i.indpred is null
             and (select array_agg(a.attname::text order by k.ord)
                    from unnest(i.indkey) with ordinality k(attnum, ord)
                    join pg_attribute a on a.attrelid = i.indrelid
                                       and a.attnum = k.attnum
                   where k.ord <= i.indnkeyatts)
                 = case c.relname
                     when 'legs_driver_id_idx' then array['driver_id']
                     else array['leg_id']
                   end) = 2;$sql$,
  'BE1-1d: the two new indexes of the foreign keys exist, are valid, are not partial and cover their column');

-- ---------------------------------------------------------------------------
-- BE1-1e: the vocabulary of the milestones
--
-- The six types of the plan: loading, loaded, in_transit, border_post,
-- offloading and offloaded.  A border post may be repeated - the vocabulary
-- is a CHECK and not a uniqueness.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    t text;
    v_id uuid;
  begin
    foreach t in array array['loading','loaded','in_transit','border_post',
                             'offloading','offloaded'] loop
      v_id := gen_random_uuid();
      perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid,
        'insert into public.leg_milestones (id, leg_id, milestone_type, occurred_at)
         values (''' || v_id::text || ''', ''20000000-0000-4000-8000-0000000000b1'',
                 ''' || t || ''', now())');
      if not exists (select 1 from public.leg_milestones
                      where id = v_id and milestone_type = t) then
        raise exception 'the milestone type % was not stored', t;
      end if;
    end loop;
  end $$;
  select true;$sql$,
  'BE1-1e: every milestone type of the plan is accepted');

-- ---------------------------------------------------------------------------
-- BE1-1e: an unknown type is refused
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_id uuid := gen_random_uuid();
    v_st text;
  begin
    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000003'::uuid,
      'insert into public.leg_milestones (id, leg_id, milestone_type, occurred_at)
       values (''' || v_id::text || ''', ''20000000-0000-4000-8000-0000000000b1'',
               ''teleported'', now())');
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;
    if exists (select 1 from public.leg_milestones where id = v_id) then
      raise exception 'the unknown milestone type was stored';
    end if;
  end $$;
  select true;$sql$,
  'BE1-1e: an unknown milestone type is refused and is not stored');

-- ---------------------------------------------------------------------------
-- BE1-1e: an empty type is refused
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_id uuid := gen_random_uuid();
    v_st text;
  begin
    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000003'::uuid,
      'insert into public.leg_milestones (id, leg_id, milestone_type, occurred_at)
       values (''' || v_id::text || ''', ''20000000-0000-4000-8000-0000000000b1'',
               '''', now())');
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;
    if exists (select 1 from public.leg_milestones where id = v_id) then
      raise exception 'the empty milestone type was stored';
    end if;
  end $$;
  select true;$sql$,
  'BE1-1e: an empty milestone type is refused and is not stored');

-- ---------------------------------------------------------------------------
-- BE1-1e: a NULL type is refused
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_id uuid := gen_random_uuid();
    v_st text;
  begin
    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000003'::uuid,
      'insert into public.leg_milestones (id, leg_id, milestone_type, occurred_at)
       values (''' || v_id::text || ''', ''20000000-0000-4000-8000-0000000000b1'',
               null, now())');
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;
    if exists (select 1 from public.leg_milestones where id = v_id) then
      raise exception 'the milestone without a type was stored';
    end if;
  end $$;
  select true;$sql$,
  'BE1-1e: a milestone without a type is refused and is not stored');

-- ---------------------------------------------------------------------------
-- BE1-1f: the row level security of the milestones
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select coalesce((select c.relrowsecurity
                      from pg_class c
                     where c.oid = to_regclass('public.leg_milestones')), false);$sql$,
  'BE1-1f: row level security is enabled on public.leg_milestones');

-- ---------------------------------------------------------------------------
-- BE1-1f: the SELECT policy of the milestones
--
-- The four office roles may read the milestones - hermes may NOT.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select exists (
           select 1
             from pg_policies p
            where p.schemaname = 'public'
              and p.tablename = 'leg_milestones'
              and p.cmd = 'SELECT'
              and p.qual ilike '%finance%'
              and p.qual ilike '%administration%'
              and p.qual ilike '%operations%'
              and p.qual ilike '%management%'
              and p.qual not ilike '%hermes%');$sql$,
  'BE1-1f: the milestones may be read by finance, administration, operations and management - and by nobody else');

-- ---------------------------------------------------------------------------
-- BE1-1f: the INSERT policy of the milestones
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select exists (
           select 1
             from pg_policies p
            where p.schemaname = 'public'
              and p.tablename = 'leg_milestones'
              and p.cmd = 'INSERT'
              and p.with_check is not null
              and p.with_check ilike '%operations%'
              and p.with_check ilike '%management%');$sql$,
  'BE1-1f: only operations and management may insert a milestone');

-- ---------------------------------------------------------------------------
-- BE1-1f: the UPDATE policy of the milestones
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select exists (
           select 1
             from pg_policies p
            where p.schemaname = 'public'
              and p.tablename = 'leg_milestones'
              and p.cmd = 'UPDATE'
              and p.qual is not null
              and p.with_check is not null
              and p.qual ilike '%operations%'
              and p.qual ilike '%management%'
              and p.with_check ilike '%operations%'
              and p.with_check ilike '%management%');$sql$,
  'BE1-1f: only operations and management may update a milestone');

-- ---------------------------------------------------------------------------
-- BE1-1f: there is NO delete policy
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select not exists (
           select 1
             from pg_policies p
            where p.schemaname = 'public'
              and p.tablename = 'leg_milestones'
              and p.cmd = 'DELETE');$sql$,
  'BE1-1f: there is no delete policy on the milestones');

-- ---------------------------------------------------------------------------
-- BE1-1f: the grants of the milestones
--
-- The authenticated role may read, insert and update - it may NEVER delete.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select has_table_privilege('authenticated', 'public.leg_milestones', 'SELECT')
     and has_table_privilege('authenticated', 'public.leg_milestones', 'INSERT')
     and has_table_privilege('authenticated', 'public.leg_milestones', 'UPDATE')
     and not has_table_privilege('authenticated', 'public.leg_milestones', 'DELETE');$sql$,
  'BE1-1f: the authenticated role may select, insert and update the milestones - and may never delete them');

-- ---------------------------------------------------------------------------
-- BE1-1f: anon and PUBLIC have NOTHING
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select to_regclass('public.leg_milestones') is not null
     and not has_table_privilege('anon', 'public.leg_milestones', 'SELECT')
     and not has_table_privilege('anon', 'public.leg_milestones', 'INSERT')
     and not has_table_privilege('anon', 'public.leg_milestones', 'UPDATE')
     and not has_table_privilege('anon', 'public.leg_milestones', 'DELETE')
     and not has_table_privilege('public', 'public.leg_milestones', 'SELECT')
     and not has_table_privilege('public', 'public.leg_milestones', 'INSERT')
     and not has_table_privilege('public', 'public.leg_milestones', 'UPDATE')
     and not has_table_privilege('public', 'public.leg_milestones', 'DELETE');$sql$,
  'BE1-1f: neither anon nor PUBLIC has any privilege on the milestones');

-- ---------------------------------------------------------------------------
-- BE1-1g: every policy of the milestones is initplan friendly
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select tap.be1_initplan('leg_milestones');$sql$,
  'BE1-1g: every policy of the milestones is initplan friendly');

-- ---------------------------------------------------------------------------
-- BE1-1g: the new functions of BE-1 are private to the server
--
-- Every function of the private schema has an empty search path, no
-- application role may execute one of them and the three functions that
-- authenticated may execute are the three that existed before BE-1.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select (select count(*)
            from pg_proc p
            join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'private'
             and (p.proconfig is null
                  or not exists (select 1 from unnest(p.proconfig) c
                                  where c like 'search_path=%'))) = 0
     and (select count(*)
            from pg_proc p
            join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'private'
             and (has_function_privilege('anon', p.oid, 'EXECUTE')
               or has_function_privilege('public', p.oid, 'EXECUTE'))) = 0
     and (select count(*)
            from pg_proc p
            join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'private'
             and has_function_privilege('authenticated', p.oid, 'EXECUTE')) = 3
     and (select string_agg(p.proname, ',' order by p.proname)
            from pg_proc p
            join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'private'
             and has_function_privilege('authenticated', p.oid, 'EXECUTE'))
         = 'current_app_role,locked_statuses,management_can_edit_delivered';$sql$,
  'BE1-1g: every function of the private schema has an empty search path and no grant for the application');

-- ---------------------------------------------------------------------------
-- BE1-1h: BE-1 adds no money
--
-- None of the new columns is numeric and the milestones hold no money
-- column at all.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select not exists (
           select 1
             from information_schema.columns c
            where c.table_schema = 'public'
              and ((c.table_name = 'loads'
                    and c.column_name in ('customer_reference','customer_request_details',
                                          'commercial_requirements','depot','controller',
                                          'loadcon_sent_to_transporter_at',
                                          'loadcon_sent_to_customer_at'))
                or (c.table_name = 'legs'
                    and c.column_name in ('loading_address','offloading_address','driver_id'))
                or (c.table_name = 'leg_milestones'))
              and c.data_type in ('numeric','decimal','real','double precision',
                                   'money','smallint','integer','bigint'));$sql$,
  'BE1-1h: no new column of BE-1 is a number');

-- ---------------------------------------------------------------------------
-- BE1-1h: the milestones hold no money column
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select to_regclass('public.leg_milestones') is not null
     and not exists (
           select 1
             from information_schema.columns c
            where c.table_schema = 'public'
              and c.table_name = 'leg_milestones'
              and c.data_type in ('numeric','decimal','real','double precision','money'));$sql$,
  'BE1-1h: the table of the milestones holds no money column');

-- ---------------------------------------------------------------------------
-- BE1-1h: the money of the application is untouched
--
-- The money lives in public.leg_financials and nowhere else - BE-1 adds no
-- money column and touches no money object.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select (select count(*)
            from information_schema.columns c
           where c.table_schema = 'public'
             and c.table_name = 'leg_financials'
             and c.data_type = 'numeric') = 3
     and to_regprocedure('private.round_zar(numeric)') is not null
     and exists (select 1 from pg_constraint
                  where conname = 'loads_load_value_zar_check')
     and exists (select 1 from pg_constraint
                  where conname = 'leg_financials_usd_rate_check');$sql$,
  'BE1-1h: the money of the application is untouched by BE-1');

-- ===========================================================================
-- BE1-2: THE BEHAVIOUR OF THE NEW FIELDS
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- BE1-2a: OPERATIONS stores every new field of a load
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      insert into public.loads (id, kind, customer_id, load_value_zar,
                                customer_reference, customer_request_details,
                                commercial_requirements, depot, controller)
      values ('10000000-0000-4000-8000-0000000000c1', 'LC',
              'c0000000-0000-4000-8000-000000000001', 1000.00,
              'REF-NEW', 'details of the new load',
              'commercial requirements of the new load',
              'Depot New', 'Controller New')$q$);

    if not exists (select 1 from public.loads
                    where id = '10000000-0000-4000-8000-0000000000c1'
                      and customer_reference = 'REF-NEW'
                      and customer_request_details = 'details of the new load'
                      and commercial_requirements = 'commercial requirements of the new load'
                      and depot = 'Depot New'
                      and controller = 'Controller New') then
      raise exception 'the operations did not store the new fields of the load';
    end if;
  end $$;
  select true;$sql$,
  'BE1-2a: operations stores and reads every new field of a load');

-- ---------------------------------------------------------------------------
-- BE1-2a: OPERATIONS stores every new field of a leg
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      insert into public.legs (id, load_id, seq, transporter_id, vehicle_id,
                               delivery_date, loading_address, offloading_address,
                               driver_id)
      values ('20000000-0000-4000-8000-0000000000c1', '10000000-0000-4000-8000-0000000000c1', 1,
              'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001',
              current_date + 10, 'Load Address New', 'Off Address New',
              'd0000000-0000-4000-8000-000000000001')$q$);

    if not exists (select 1 from public.legs
                    where id = '20000000-0000-4000-8000-0000000000c1'
                      and loading_address = 'Load Address New'
                      and offloading_address = 'Off Address New'
                      and driver_id = 'd0000000-0000-4000-8000-000000000001') then
      raise exception 'the operations did not store the new fields of the leg';
    end if;
  end $$;
  select true;$sql$,
  'BE1-2a: operations stores and reads every new field of a leg');

-- ---------------------------------------------------------------------------
-- BE1-2a: OPERATIONS stores a complete milestone
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      insert into public.leg_milestones (id, leg_id, milestone_type, occurred_at, comment)
      values ('50000000-0000-4000-8000-0000000000c1', '20000000-0000-4000-8000-0000000000c1',
              'border_post', '2026-11-23 08:00:00+02', 'the first border post')$q$);

    if not exists (select 1 from public.leg_milestones
                    where id = '50000000-0000-4000-8000-0000000000c1'
                      and leg_id = '20000000-0000-4000-8000-0000000000c1'
                      and milestone_type = 'border_post'
                      and occurred_at = '2026-11-23 08:00:00+02'::timestamptz
                      and comment = 'the first border post'
                      and created_by = 'a0000000-0000-4000-8000-000000000003'
                      and created_at is not null) then
      raise exception 'the operations did not store the milestone';
    end if;
  end $$;
  select true;$sql$,
  'BE1-2a: operations stores and reads a complete milestone');

-- ---------------------------------------------------------------------------
-- BE1-2b: a blank text is stored as NULL on the INSERT
--
-- The whitespace, the empty string and the invisible characters only are
-- MISSING - never an empty string.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      insert into public.loads (id, kind, customer_id, load_value_zar,
                                customer_reference, customer_request_details,
                                commercial_requirements)
      values ('10000000-0000-4000-8000-0000000000c2', 'LC',
              'c0000000-0000-4000-8000-000000000001', 1000.00,
              '   ', U&'\200B', '')$q$);

    if not exists (select 1 from public.loads
                    where id = '10000000-0000-4000-8000-0000000000c2'
                      and customer_reference is null
                      and customer_request_details is null
                      and commercial_requirements is null) then
      raise exception 'the blank text was not stored as NULL';
    end if;
  end $$;
  select true;$sql$,
  'BE1-2b: a blank, a whitespace and an invisible-only text are stored as NULL on the insert');

-- ---------------------------------------------------------------------------
-- BE1-2b: a blank text is stored as NULL on the UPDATE
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.loads
         set customer_reference = '   ',
             customer_request_details = U&'\200B',
             commercial_requirements = ''
       where id = '10000000-0000-4000-8000-0000000000b8'$q$);

    if not exists (select 1 from public.loads
                    where id = '10000000-0000-4000-8000-0000000000b8'
                      and customer_reference is null
                      and customer_request_details is null
                      and commercial_requirements is null) then
      raise exception 'the blank text was not stored as NULL on the update';
    end if;
  end $$;
  select true;$sql$,
  'BE1-2b: a blank, a whitespace and an invisible-only text are stored as NULL on the update');

-- ---------------------------------------------------------------------------
-- BE1-2c: the addresses
--
-- A blank address is MISSING and a meaningful address (with its
-- punctuation) stays as it is.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.legs
         set loading_address = '   ',
             offloading_address = U&'\200B'
       where id = '20000000-0000-4000-8000-0000000000c1'$q$);

    if not exists (select 1 from public.legs
                    where id = '20000000-0000-4000-8000-0000000000c1'
                      and loading_address is null
                      and offloading_address is null) then
      raise exception 'the blank address was not stored as NULL';
    end if;

    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.legs
         set offloading_address = 'C/O Test Depot, 12 Main St. (Unit 3)'
       where id = '20000000-0000-4000-8000-0000000000c1'$q$);

    if not exists (select 1 from public.legs
                    where id = '20000000-0000-4000-8000-0000000000c1'
                      and offloading_address = 'C/O Test Depot, 12 Main St. (Unit 3)') then
      raise exception 'the meaningful address was not stored as it is';
    end if;
  end $$;
  select true;$sql$,
  'BE1-2c: a blank address is NULL and a meaningful address stays as it is');

-- ---------------------------------------------------------------------------
-- BE1-2c: the comment of a milestone
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.leg_milestones set comment = 'Border post 1 - Test'
       where id = '50000000-0000-4000-8000-0000000000c1'$q$);

    if not exists (select 1 from public.leg_milestones
                    where id = '50000000-0000-4000-8000-0000000000c1'
                      and comment = 'Border post 1 - Test') then
      raise exception 'the meaningful comment was not stored as it is';
    end if;

    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.leg_milestones set comment = '   '
       where id = '50000000-0000-4000-8000-0000000000c1'$q$);

    if not exists (select 1 from public.leg_milestones
                    where id = '50000000-0000-4000-8000-0000000000c1'
                      and comment is null) then
      raise exception 'the blank comment was not stored as NULL';
    end if;
  end $$;
  select true;$sql$,
  'BE1-2c: a blank comment is NULL and a meaningful comment stays as it is');

-- ---------------------------------------------------------------------------
-- BE1-2d: a NULL sent timestamp means UNSENT
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select exists (select 1 from public.loads
                  where id = '10000000-0000-4000-8000-0000000000c1'
                    and loadcon_sent_to_transporter_at is null
                    and loadcon_sent_to_customer_at is null);$sql$,
  'BE1-2d: a load without a sent timestamp means that nothing was sent');

-- ---------------------------------------------------------------------------
-- BE1-2d: an explicit sent timestamp round-trips without a conversion
--
-- The instant of the column is the instant of the write - the session of
-- the database may not shift it.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.loads set loadcon_sent_to_transporter_at = '2026-11-23 09:00:00+02'
       where id = '10000000-0000-4000-8000-0000000000c1'$q$);

    if not exists (select 1 from public.loads
                    where id = '10000000-0000-4000-8000-0000000000c1'
                      and loadcon_sent_to_transporter_at = '2026-11-23 09:00:00+02'::timestamptz) then
      raise exception 'the sent timestamp was not stored as the same instant';
    end if;
  end $$;
  select true;$sql$,
  'BE1-2d: an explicit sent timestamp round-trips without a conversion of the session');

-- ---------------------------------------------------------------------------
-- BE1-2d: FINANCE may not set the sent timestamps
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
  begin
    if not exists (select 1 from public.loads
                    where id = '10000000-0000-4000-8000-0000000000b7'
                      and loadcon_sent_to_transporter_at is null) then
      raise exception 'the fixture is missing - the new columns do not exist yet';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000001'::uuid, $q$
      update public.loads set loadcon_sent_to_transporter_at = '2026-11-23 09:00:00+02'
       where id = '10000000-0000-4000-8000-0000000000b7'$q$);
    if v_st = 'missing' then
      raise exception 'the column does not exist yet - the write could not be tested';
    end if;

    if exists (select 1 from public.loads
                where id = '10000000-0000-4000-8000-0000000000b7'
                  and loadcon_sent_to_transporter_at is not null) then
      raise exception 'finance set the sent timestamp of the load';
    end if;
  end $$;
  select true;$sql$,
  'BE1-2d: finance may not set the sent timestamps');

-- ---------------------------------------------------------------------------
-- BE1-2d: ADMINISTRATION may not set the sent timestamps
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
  begin
    if not exists (select 1 from public.loads
                    where id = '10000000-0000-4000-8000-0000000000b7'
                      and loadcon_sent_to_transporter_at is null) then
      raise exception 'the fixture is missing - the new columns do not exist yet';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000002'::uuid, $q$
      update public.loads set loadcon_sent_to_transporter_at = '2026-11-23 09:00:00+02'
       where id = '10000000-0000-4000-8000-0000000000b7'$q$);
    if v_st = 'missing' then
      raise exception 'the column does not exist yet - the write could not be tested';
    end if;

    if exists (select 1 from public.loads
                where id = '10000000-0000-4000-8000-0000000000b7'
                  and loadcon_sent_to_transporter_at is not null) then
      raise exception 'administration set the sent timestamp of the load';
    end if;
  end $$;
  select true;$sql$,
  'BE1-2d: administration may not set the sent timestamps');

-- ---------------------------------------------------------------------------
-- BE1-2d: HERMES may not set the sent timestamps
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
  begin
    if not exists (select 1 from public.loads
                    where id = '10000000-0000-4000-8000-0000000000b7'
                      and loadcon_sent_to_transporter_at is null) then
      raise exception 'the fixture is missing - the new columns do not exist yet';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000006'::uuid, $q$
      update public.loads set loadcon_sent_to_transporter_at = '2026-11-23 09:00:00+02'
       where id = '10000000-0000-4000-8000-0000000000b7'$q$);
    if v_st = 'missing' then
      raise exception 'the column does not exist yet - the write could not be tested';
    end if;

    if exists (select 1 from public.loads
                where id = '10000000-0000-4000-8000-0000000000b7'
                  and loadcon_sent_to_transporter_at is not null) then
      raise exception 'hermes set the sent timestamp of the load';
    end if;
  end $$;
  select true;$sql$,
  'BE1-2d: hermes may not set the sent timestamps');

-- ---------------------------------------------------------------------------
-- BE1-2d: OPERATIONS may set the sent timestamps
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.loads set loadcon_sent_to_transporter_at = '2026-11-24 08:00:00+02'
       where id = '10000000-0000-4000-8000-0000000000b7'$q$);

    if not exists (select 1 from public.loads
                    where id = '10000000-0000-4000-8000-0000000000b7'
                      and loadcon_sent_to_transporter_at = '2026-11-24 08:00:00+02'::timestamptz) then
      raise exception 'the operations did not set the sent timestamp of the load';
    end if;
  end $$;
  select true;$sql$,
  'BE1-2d: operations may set the sent timestamps');

-- ---------------------------------------------------------------------------
-- BE1-2d: MANAGEMENT may set the sent timestamps
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000004'::uuid, $q$
      update public.loads set loadcon_sent_to_customer_at = '2026-11-25 08:00:00+02'
       where id = '10000000-0000-4000-8000-0000000000b8'$q$);

    if not exists (select 1 from public.loads
                    where id = '10000000-0000-4000-8000-0000000000b8'
                      and loadcon_sent_to_customer_at = '2026-11-25 08:00:00+02'::timestamptz) then
      raise exception 'the management did not set the sent timestamp of the load';
    end if;
  end $$;
  select true;$sql$,
  'BE1-2d: management may set the sent timestamps');

-- ---------------------------------------------------------------------------
-- BE1-2e: a driver of the transporter of the leg may be assigned
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.legs set driver_id = 'd0000000-0000-4000-8000-000000000001'
       where id = '20000000-0000-4000-8000-0000000000b1'$q$);

    if not exists (select 1 from public.legs
                    where id = '20000000-0000-4000-8000-0000000000b1'
                      and driver_id = 'd0000000-0000-4000-8000-000000000001') then
      raise exception 'the driver of the transporter was not assigned';
    end if;
  end $$;
  select true;$sql$,
  'BE1-2e: a driver of the transporter of the leg may be assigned');

-- ---------------------------------------------------------------------------
-- BE1-2e: the driver may be replaced with another driver of the transporter
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.legs set driver_id = 'd0000000-0000-4000-8000-000000000002'
       where id = '20000000-0000-4000-8000-0000000000b1'$q$);

    if not exists (select 1 from public.legs
                    where id = '20000000-0000-4000-8000-0000000000b1'
                      and driver_id = 'd0000000-0000-4000-8000-000000000002') then
      raise exception 'the driver was not replaced';
    end if;
  end $$;
  select true;$sql$,
  'BE1-2e: the driver of the leg may be replaced with another driver of the same transporter');

-- ---------------------------------------------------------------------------
-- BE1-2e: the driver may be cleared
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.legs set driver_id = null
       where id = '20000000-0000-4000-8000-0000000000b1'$q$);

    if not exists (select 1 from public.legs
                    where id = '20000000-0000-4000-8000-0000000000b1'
                      and driver_id is null) then
      raise exception 'the driver was not cleared';
    end if;
  end $$;
  select true;$sql$,
  'BE1-2e: the driver of the leg may be cleared');

-- ---------------------------------------------------------------------------
-- BE1-2f: a driver of ANOTHER transporter is refused on the INSERT and no leg
--          is stored
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
  begin
    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      insert into public.legs (id, load_id, seq, transporter_id, vehicle_id,
                               delivery_date, driver_id)
      values ('20000000-0000-4000-8000-0000000000c4', '10000000-0000-4000-8000-0000000000b1', 9,
              'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001',
              current_date + 10, 'd0000000-0000-4000-8000-000000000003')$q$);
    if v_st = 'missing' then
      raise exception 'the column of the driver does not exist yet - the write could not be tested';
    end if;

    if exists (select 1 from public.legs where id = '20000000-0000-4000-8000-0000000000c4') then
      raise exception 'the leg with the driver of another transporter was stored';
    end if;
  end $$;
  select true;$sql$,
  'BE1-2f: a driver of another transporter is refused on the insert and no leg is stored');

-- ---------------------------------------------------------------------------
-- BE1-2g: the transporter of the leg may not move away from its driver
--
-- The leg has NO truck, so the only rule that can refuse the change is the
-- rule of the driver.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.legs set driver_id = 'd0000000-0000-4000-8000-000000000001'
       where id = '20000000-0000-4000-8000-0000000000b7'$q$);

    if not exists (select 1 from public.legs
                    where id = '20000000-0000-4000-8000-0000000000b7'
                      and driver_id = 'd0000000-0000-4000-8000-000000000001') then
      raise exception 'the driver could not be assigned - the fixture is not ready';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.legs set transporter_id = 'b0000000-0000-4000-8000-000000000002'
       where id = '20000000-0000-4000-8000-0000000000b7'$q$);
    if v_st = 'missing' then
      raise exception 'the column of the driver does not exist yet - the write could not be tested';
    end if;

    if exists (select 1 from public.legs
                where id = '20000000-0000-4000-8000-0000000000b7'
                  and (transporter_id is distinct from 'b0000000-0000-4000-8000-000000000001'
                       or driver_id is distinct from 'd0000000-0000-4000-8000-000000000001')) then
      raise exception 'the leg was changed by a transporter that does not own the driver';
    end if;
  end $$;
  select true;$sql$,
  'BE1-2g: the transporter of the leg may not move away from its driver and the row stays as it was');

-- ---------------------------------------------------------------------------
-- BE1-2h: a driver of ANOTHER transporter is refused on the UPDATE
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
  begin
    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.legs set driver_id = 'd0000000-0000-4000-8000-000000000003'
       where id = '20000000-0000-4000-8000-0000000000b7'$q$);
    if v_st = 'missing' then
      raise exception 'the column of the driver does not exist yet - the write could not be tested';
    end if;

    if exists (select 1 from public.legs
                where id = '20000000-0000-4000-8000-0000000000b7'
                  and driver_id is distinct from 'd0000000-0000-4000-8000-000000000001') then
      raise exception 'the leg took the driver of another transporter';
    end if;
  end $$;
  select true;$sql$,
  'BE1-2h: a driver of another transporter is refused on the update and the row stays as it was');

-- ---------------------------------------------------------------------------
-- BE1-2h: a matching driver in the SAME update succeeds
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.legs
         set driver_id = 'd0000000-0000-4000-8000-000000000002',
             loading_address = 'Load Address A2'
       where id = '20000000-0000-4000-8000-0000000000b7'$q$);

    if not exists (select 1 from public.legs
                    where id = '20000000-0000-4000-8000-0000000000b7'
                      and driver_id = 'd0000000-0000-4000-8000-000000000002'
                      and loading_address = 'Load Address A2') then
      raise exception 'the matching driver was not stored';
    end if;
  end $$;
  select true;$sql$,
  'BE1-2h: a matching driver in the same update is stored');

-- ---------------------------------------------------------------------------
-- BE1-2i: a driver that a leg references may not move to another transporter
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.legs set driver_id = 'd0000000-0000-4000-8000-000000000003'
       where id = '20000000-0000-4000-8000-0000000000b9'$q$);

    if not exists (select 1 from public.legs
                    where id = '20000000-0000-4000-8000-0000000000b9'
                      and driver_id = 'd0000000-0000-4000-8000-000000000003') then
      raise exception 'the driver could not be assigned - the fixture is not ready';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000002'::uuid, $q$
      update public.transporter_drivers set transporter_id = 'b0000000-0000-4000-8000-000000000001'
       where id = 'd0000000-0000-4000-8000-000000000003'$q$);
    if v_st = 'missing' then
      raise exception 'the column of the driver does not exist yet - the write could not be tested';
    end if;

    if exists (select 1 from public.transporter_drivers
                where id = 'd0000000-0000-4000-8000-000000000003'
                  and transporter_id is distinct from 'b0000000-0000-4000-8000-000000000002') then
      raise exception 'the driver that a leg references moved to another transporter';
    end if;
  end $$;
  select true;$sql$,
  'BE1-2i: a driver that a leg references may not move to another transporter');

-- ---------------------------------------------------------------------------
-- BE1-2i: a driver that NO leg references may move (the positive control)
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  begin
    if exists (select 1 from public.legs
                where driver_id = 'd0000000-0000-4000-8000-000000000004') then
      raise exception 'the driver of the control is referenced by a leg';
    end if;

    perform tap.p3_run('a0000000-0000-4000-8000-000000000002'::uuid, $q$
      update public.transporter_drivers set transporter_id = 'b0000000-0000-4000-8000-000000000002'
       where id = 'd0000000-0000-4000-8000-000000000004'$q$);

    if not exists (select 1 from public.transporter_drivers
                    where id = 'd0000000-0000-4000-8000-000000000004'
                      and transporter_id = 'b0000000-0000-4000-8000-000000000002') then
      raise exception 'the driver that no leg references did not move';
    end if;
  end $$;
  select true;$sql$,
  'BE1-2i: a driver that no leg references may move to another transporter');

-- ---------------------------------------------------------------------------
-- BE1-2j: the length cap of a text of a load
--
-- A text of a thousand characters is refused and is not stored.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
  begin
    if not exists (select 1 from public.loads
                    where id = '10000000-0000-4000-8000-0000000000b7'
                      and customer_reference = 'ORIGINAL') then
      raise exception 'the fixture is missing - the new columns do not exist yet';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.loads set customer_reference = repeat('X', 1000)
       where id = '10000000-0000-4000-8000-0000000000b7'$q$);
    if v_st = 'missing' then
      raise exception 'the column does not exist yet - the write could not be tested';
    end if;

    if exists (select 1 from public.loads
                where id = '10000000-0000-4000-8000-0000000000b7'
                  and customer_reference is distinct from 'ORIGINAL') then
      raise exception 'the text of a thousand characters was stored';
    end if;
  end $$;
  select true;$sql$,
  'BE1-2j: a text that is longer than the cap is refused and is not stored');

-- ---------------------------------------------------------------------------
-- BE1-2k: the length cap of an address
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
  begin
    if not exists (select 1 from public.legs
                    where id = '20000000-0000-4000-8000-0000000000b1'
                      and loading_address = 'Load Address Open') then
      raise exception 'the fixture is missing - the new columns do not exist yet';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.legs set loading_address = repeat('Y', 1000)
       where id = '20000000-0000-4000-8000-0000000000b1'$q$);
    if v_st = 'missing' then
      raise exception 'the column does not exist yet - the write could not be tested';
    end if;

    if exists (select 1 from public.legs
                where id = '20000000-0000-4000-8000-0000000000b1'
                  and loading_address is distinct from 'Load Address Open') then
      raise exception 'the address of a thousand characters was stored';
    end if;
  end $$;
  select true;$sql$,
  'BE1-2k: an address that is longer than the cap is refused and is not stored');

-- ---------------------------------------------------------------------------
-- BE1-2l: the text of a load is trimmed on the write
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.loads set depot = '  Depot Trimmed  '
       where id = '10000000-0000-4000-8000-0000000000b7'$q$);

    if not exists (select 1 from public.loads
                    where id = '10000000-0000-4000-8000-0000000000b7'
                      and depot = 'Depot Trimmed') then
      raise exception 'the text of the load was not trimmed';
    end if;
  end $$;
  select true;$sql$,
  'BE1-2l: the text of a load is trimmed on the write');

-- ---------------------------------------------------------------------------
-- BE1-2l: the address and the comment are trimmed on the write
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.legs set loading_address = '  Load Address Trim  '
       where id = '20000000-0000-4000-8000-0000000000b1'$q$);

    if not exists (select 1 from public.legs
                    where id = '20000000-0000-4000-8000-0000000000b1'
                      and loading_address = 'Load Address Trim') then
      raise exception 'the address was not trimmed';
    end if;

    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.leg_milestones set comment = '  A trimmed comment  '
       where id = '50000000-0000-4000-8000-0000000000c1'$q$);

    if not exists (select 1 from public.leg_milestones
                    where id = '50000000-0000-4000-8000-0000000000c1'
                      and comment = 'A trimmed comment') then
      raise exception 'the comment was not trimmed';
    end if;
  end $$;
  select true;$sql$,
  'BE1-2l: the address and the comment of a milestone are trimmed on the write');

-- ---------------------------------------------------------------------------
-- BE1-2m: the UNICODE whitespace at both ends is trimmed on the write
--
-- Max's rule is "trimmed" - and private.be1_clean_text() trims the whitespace
-- of EVERY kind at both ends: the run of the start and the run of the end go
-- away, with the SAME set that private.visible_text() strips (the ASCII
-- whitespace, the no-break space U+00A0, the em space U+2003, the narrow
-- no-break space U+202F, the ideographic space U+3000, the medium
-- mathematical space U+205F and the other invisible characters of the set).
-- The set is NOT the ASCII whitespace of btrim() any more: the trim is a
-- regexp_replace() over the whole set.
--
-- The SPACE in the middle of the text stays as it is: only the ends are
-- trimmed.
--
-- WHAT THE ASSERTION PROVES: the text of the load, of the leg and of the
-- milestone comes back from the database without the invisible characters
-- at its ends - the rows of this test carry a no-break space (U+00A0), an em
-- space (U+2003) and a narrow no-break space (U+202F) around the text, and
-- the text of the middle survives.
--
-- The rows of this test are NEW (the load L-NBSP, the leg G-NBSP and the
-- milestone M-NBSP) and every test of this group builds its OWN rows: a
-- failing assertion may never take the fixture of the next one with it.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      insert into public.loads (id, kind, customer_id, load_value_zar,
                                customer_reference)
      values ('10000000-0000-4000-8000-0000000000c3', 'LC',
              'c0000000-0000-4000-8000-000000000001', 1000.00,
              'ORIGINAL NBSP')$q$);

    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      insert into public.legs (id, load_id, seq, transporter_id, vehicle_id,
                               delivery_date, loading_address, offloading_address,
                               driver_id)
      values ('20000000-0000-4000-8000-0000000000c3', '10000000-0000-4000-8000-0000000000c3', 1,
              'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001',
              current_date + 10, 'ORIGINAL NBSP', 'ORIGINAL NBSP',
              'd0000000-0000-4000-8000-000000000001')$q$);

    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      insert into public.leg_milestones (id, leg_id, milestone_type, occurred_at, comment)
      values ('50000000-0000-4000-8000-0000000000e1', '20000000-0000-4000-8000-0000000000b1',
              'border_post', now(), 'ORIGINAL NBSP')$q$);

    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.loads
         set customer_reference = E'\u00a0\u2003\u202f REF NBSP \u202f\u2003\u00a0'
       where id = '10000000-0000-4000-8000-0000000000c3'$q$);

    if not exists (select 1 from public.loads
                    where id = '10000000-0000-4000-8000-0000000000c3'
                      and customer_reference = 'REF NBSP') then
      raise exception 'the unicode whitespace at the ends of the text of the load was not trimmed';
    end if;

    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.legs
         set loading_address = E'\u00a0\u3000 Load Address NBSP \u3000\u00a0'
       where id = '20000000-0000-4000-8000-0000000000c3'$q$);

    if not exists (select 1 from public.legs
                    where id = '20000000-0000-4000-8000-0000000000c3'
                      and loading_address = 'Load Address NBSP') then
      raise exception 'the unicode whitespace at the ends of the address was not trimmed';
    end if;

    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.leg_milestones
         set comment = E'\u00a0\u205f the comment NBSP \u205f\u00a0'
       where id = '50000000-0000-4000-8000-0000000000e1'$q$);

    if not exists (select 1 from public.leg_milestones
                    where id = '50000000-0000-4000-8000-0000000000e1'
                      and comment = 'the comment NBSP') then
      raise exception 'the unicode whitespace at the ends of the comment was not trimmed';
    end if;
  end $$;
  select true;$sql$,
  'BE1-2m: the unicode whitespace at both ends of a text is trimmed on the write');

-- ---------------------------------------------------------------------------
-- BE1-2n: a text that holds nothing but UNICODE whitespace is MISSING
--
-- A text of no-break spaces only is stored as NULL - never as an empty
-- string and never as a string of no-break spaces.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      insert into public.loads (id, kind, customer_id, load_value_zar,
                                customer_reference)
      values ('10000000-0000-4000-8000-0000000000c4', 'LC',
              'c0000000-0000-4000-8000-000000000001', 1000.00,
              'ORIGINAL NBSP')$q$);

    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      insert into public.legs (id, load_id, seq, transporter_id, vehicle_id,
                               delivery_date, loading_address, offloading_address,
                               driver_id)
      values ('20000000-0000-4000-8000-0000000000c4', '10000000-0000-4000-8000-0000000000c4', 1,
              'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001',
              current_date + 10, 'ORIGINAL NBSP', 'ORIGINAL NBSP',
              'd0000000-0000-4000-8000-000000000001')$q$);

    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      insert into public.leg_milestones (id, leg_id, milestone_type, occurred_at, comment)
      values ('50000000-0000-4000-8000-0000000000e2', '20000000-0000-4000-8000-0000000000b1',
              'border_post', now(), 'ORIGINAL NBSP')$q$);

    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.loads set customer_reference = E'\u00a0\u2003\u202f'
       where id = '10000000-0000-4000-8000-0000000000c4'$q$);

    if not exists (select 1 from public.loads
                    where id = '10000000-0000-4000-8000-0000000000c4'
                      and customer_reference is null) then
      raise exception 'the unicode whitespace only was not stored as NULL';
    end if;

    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.legs set offloading_address = E'\u00a0\u3000'
       where id = '20000000-0000-4000-8000-0000000000c4'$q$);

    if not exists (select 1 from public.legs
                    where id = '20000000-0000-4000-8000-0000000000c4'
                      and offloading_address is null) then
      raise exception 'the unicode whitespace only was not stored as NULL';
    end if;

    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.leg_milestones set comment = E'\u00a0\u205f'
       where id = '50000000-0000-4000-8000-0000000000e2'$q$);

    if not exists (select 1 from public.leg_milestones
                    where id = '50000000-0000-4000-8000-0000000000e2'
                      and comment is null) then
      raise exception 'the unicode whitespace only was not stored as NULL';
    end if;
  end $$;
  select true;$sql$,
  'BE1-2n: a text that holds nothing but unicode whitespace is stored as NULL');

-- ---------------------------------------------------------------------------
-- BE1-2o: the CAP of 200 characters is counted AFTER the trim
--
-- A no-break space at both ends of a text of exactly 200 visible characters
-- is trimmed and the 200 characters are stored - the cap is a REFUSAL and
-- not a truncation, so a text of 201 characters is still refused.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      insert into public.loads (id, kind, customer_id, load_value_zar,
                                customer_reference)
      values ('10000000-0000-4000-8000-0000000000c5', 'LC',
              'c0000000-0000-4000-8000-000000000001', 1000.00,
              'ORIGINAL NBSP')$q$);

    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.loads
         set customer_reference = E'\u00a0' || repeat('X', 200) || E'\u00a0'
       where id = '10000000-0000-4000-8000-0000000000c5'$q$);

    if not exists (select 1 from public.loads
                    where id = '10000000-0000-4000-8000-0000000000c5'
                      and customer_reference = repeat('X', 200)
                      and length(customer_reference) = 200) then
      raise exception 'the 200 characters around the no-break space were not stored';
    end if;
  end $$;
  select true;$sql$,
  'BE1-2o: the cap of 200 characters is counted after the trim of the unicode whitespace');

-- ---------------------------------------------------------------------------
-- BE1-2p: 201 characters after the trim are REFUSED and are not stored
--
-- The no-break spaces at the ends do not make the text shorter than it is:
-- the text of 201 visible characters is still longer than the cap.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_before text;
    v_after  text;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      insert into public.loads (id, kind, customer_id, load_value_zar,
                                customer_reference)
      values ('10000000-0000-4000-8000-0000000000c6', 'LC',
              'c0000000-0000-4000-8000-000000000001', 1000.00,
              'ORIGINAL NBSP')$q$);

    select l.customer_reference into v_before
      from public.loads l
     where l.id = '10000000-0000-4000-8000-0000000000c6';

    if v_before is null then
      raise exception 'the fixture is missing - the load of the test does not exist yet';
    end if;

    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.loads
         set customer_reference = E'\u00a0' || repeat('Y', 201) || E'\u00a0'
       where id = '10000000-0000-4000-8000-0000000000c6'$q$);

    select l.customer_reference into v_after
      from public.loads l
     where l.id = '10000000-0000-4000-8000-0000000000c6';

    if v_after is distinct from v_before then
      raise exception 'the 201 characters were stored';
    end if;
  end $$;
  select true;$sql$,
  'BE1-2p: a text of 201 characters is refused after the trim and is not stored');

-- ===========================================================================
-- BE1-3: THE ACCESS MATRIX
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- BE1-3a: FINANCE reads the three objects
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select tap.be1_rows('a0000000-0000-4000-8000-000000000001'::uuid,
           'select count(*) from public.loads') > 0
     and tap.be1_rows('a0000000-0000-4000-8000-000000000001'::uuid,
           'select count(*) from public.legs') > 0
     and tap.be1_rows('a0000000-0000-4000-8000-000000000001'::uuid,
           'select count(*) from public.leg_milestones') > 0;$sql$,
  'BE1-3a: finance reads the loads, the legs and the milestones');

-- ---------------------------------------------------------------------------
-- BE1-3a: FINANCE may not write the new fields and may not write a milestone
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
    v_id uuid := gen_random_uuid();
  begin
    if not exists (select 1 from public.loads
                    where id = '10000000-0000-4000-8000-0000000000b7'
                      and customer_reference = 'ORIGINAL') then
      raise exception 'the fixture is missing - the new columns do not exist yet';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000001'::uuid, $q$
      update public.loads set customer_reference = 'FINANCE'
       where id = '10000000-0000-4000-8000-0000000000b7'$q$);
    if v_st = 'missing' then
      raise exception 'the column does not exist yet - the write could not be tested';
    end if;

    if exists (select 1 from public.loads
                where id = '10000000-0000-4000-8000-0000000000b7'
                  and customer_reference is distinct from 'ORIGINAL') then
      raise exception 'finance changed the customer_reference of the load';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000001'::uuid, format($q$
      insert into public.leg_milestones (id, leg_id, milestone_type, occurred_at)
      values (%L, '20000000-0000-4000-8000-0000000000b8',
              'loading', now())$q$, v_id::text));
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;

    if exists (select 1 from public.leg_milestones where id = v_id) then
      raise exception 'finance wrote a milestone';
    end if;
  end $$;
  select true;$sql$,
  'BE1-3a: finance may not change the new fields of a load and may not write a milestone');

-- ---------------------------------------------------------------------------
-- BE1-3a: FINANCE may not delete
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
  begin
    if not exists (select 1 from public.leg_milestones
                    where id = '50000000-0000-4000-8000-0000000000b7') then
      raise exception 'the fixture is missing - the table of the milestones does not exist yet';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000001'::uuid, $q$
      delete from public.leg_milestones where id = '50000000-0000-4000-8000-0000000000b7'$q$);
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;

    if not exists (select 1 from public.leg_milestones
                    where id = '50000000-0000-4000-8000-0000000000b7') then
      raise exception 'finance deleted a milestone';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000001'::uuid, $q$
      delete from public.loads where id = '10000000-0000-4000-8000-0000000000b1'$q$);
    if v_st = 'missing' then
      raise exception 'the table of the loads does not exist yet';
    end if;

    if not exists (select 1 from public.loads
                    where id = '10000000-0000-4000-8000-0000000000b1') then
      raise exception 'finance deleted a load';
    end if;
  end $$;
  select true;$sql$,
  'BE1-3a: finance may not delete a milestone and may not delete a load');

-- ---------------------------------------------------------------------------
-- BE1-3b: ADMINISTRATION reads the three objects
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select tap.be1_rows('a0000000-0000-4000-8000-000000000002'::uuid,
           'select count(*) from public.loads') > 0
     and tap.be1_rows('a0000000-0000-4000-8000-000000000002'::uuid,
           'select count(*) from public.legs') > 0
     and tap.be1_rows('a0000000-0000-4000-8000-000000000002'::uuid,
           'select count(*) from public.leg_milestones') > 0;$sql$,
  'BE1-3b: administration reads the loads, the legs and the milestones');

-- ---------------------------------------------------------------------------
-- BE1-3b: ADMINISTRATION may not write the new fields and the milestones
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
    v_id uuid := gen_random_uuid();
  begin
    if not exists (select 1 from public.loads
                    where id = '10000000-0000-4000-8000-0000000000b7'
                      and customer_reference = 'ORIGINAL') then
      raise exception 'the fixture is missing - the new columns do not exist yet';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000002'::uuid, $q$
      update public.loads set customer_reference = 'ADMINISTRATION'
       where id = '10000000-0000-4000-8000-0000000000b7'$q$);
    if v_st = 'missing' then
      raise exception 'the column does not exist yet - the write could not be tested';
    end if;

    if exists (select 1 from public.loads
                where id = '10000000-0000-4000-8000-0000000000b7'
                  and customer_reference is distinct from 'ORIGINAL') then
      raise exception 'administration changed the customer_reference of the load';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000002'::uuid, format($q$
      insert into public.leg_milestones (id, leg_id, milestone_type, occurred_at)
      values (%L, '20000000-0000-4000-8000-0000000000b8',
              'loading', now())$q$, v_id::text));
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;

    if exists (select 1 from public.leg_milestones where id = v_id) then
      raise exception 'administration wrote a milestone';
    end if;
  end $$;
  select true;$sql$,
  'BE1-3b: administration may not change the new fields of a load and may not write a milestone');

-- ---------------------------------------------------------------------------
-- BE1-3b: ADMINISTRATION may not delete
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
  begin
    if not exists (select 1 from public.leg_milestones
                    where id = '50000000-0000-4000-8000-0000000000b7') then
      raise exception 'the fixture is missing - the table of the milestones does not exist yet';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000002'::uuid, $q$
      delete from public.leg_milestones where id = '50000000-0000-4000-8000-0000000000b7'$q$);
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;

    if not exists (select 1 from public.leg_milestones
                    where id = '50000000-0000-4000-8000-0000000000b7') then
      raise exception 'administration deleted a milestone';
    end if;
  end $$;
  select true;$sql$,
  'BE1-3b: administration may not delete a milestone');

-- ---------------------------------------------------------------------------
-- BE1-3c: OPERATIONS has the full access on an OPEN row - and NO delete
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.loads set customer_reference = 'OPS-EDIT'
       where id = '10000000-0000-4000-8000-0000000000c1'$q$);

    if not exists (select 1 from public.loads
                    where id = '10000000-0000-4000-8000-0000000000c1'
                      and customer_reference = 'OPS-EDIT') then
      raise exception 'the operations did not change the field of the load';
    end if;

    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.legs set loading_address = 'Ops Address'
       where id = '20000000-0000-4000-8000-0000000000c1'$q$);

    if not exists (select 1 from public.legs
                    where id = '20000000-0000-4000-8000-0000000000c1'
                      and loading_address = 'Ops Address') then
      raise exception 'the operations did not change the address of the leg';
    end if;

    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.leg_milestones set comment = 'edited by the operations'
       where id = '50000000-0000-4000-8000-0000000000c1'$q$);

    if not exists (select 1 from public.leg_milestones
                    where id = '50000000-0000-4000-8000-0000000000c1'
                      and comment = 'edited by the operations') then
      raise exception 'the operations did not change the comment of the milestone';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      delete from public.leg_milestones where id = '50000000-0000-4000-8000-0000000000c1'$q$);
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;

    if not exists (select 1 from public.leg_milestones
                    where id = '50000000-0000-4000-8000-0000000000c1') then
      raise exception 'the operations deleted a milestone';
    end if;
  end $$;
  select true;$sql$,
  'BE1-3c: operations changes every new field of an open load, of an open leg and of an open milestone - and may never delete');

-- ---------------------------------------------------------------------------
-- BE1-3d: MANAGEMENT has the same access on an OPEN row
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000004'::uuid, $q$
      update public.loads set controller = 'Controller of the management'
       where id = '10000000-0000-4000-8000-0000000000c1'$q$);

    if not exists (select 1 from public.loads
                    where id = '10000000-0000-4000-8000-0000000000c1'
                      and controller = 'Controller of the management') then
      raise exception 'the management did not change the field of the load';
    end if;

    perform tap.p3_run('a0000000-0000-4000-8000-000000000004'::uuid, $q$
      update public.leg_milestones set comment = 'edited by the management'
       where id = '50000000-0000-4000-8000-0000000000c1'$q$);

    if not exists (select 1 from public.leg_milestones
                    where id = '50000000-0000-4000-8000-0000000000c1'
                      and comment = 'edited by the management') then
      raise exception 'the management did not change the comment of the milestone';
    end if;
  end $$;
  select true;$sql$,
  'BE1-3d: management changes every new field of an open load and of an open milestone');

-- ---------------------------------------------------------------------------
-- BE1-3d: the delete stays refused for the management
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
  begin
    if not exists (select 1 from public.leg_milestones
                    where id = '50000000-0000-4000-8000-0000000000c1') then
      raise exception 'the fixture is missing - the table of the milestones does not exist yet';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000004'::uuid, $q$
      delete from public.leg_milestones where id = '50000000-0000-4000-8000-0000000000c1'$q$);
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;

    if not exists (select 1 from public.leg_milestones
                    where id = '50000000-0000-4000-8000-0000000000c1') then
      raise exception 'the management deleted a milestone';
    end if;
  end $$;
  select true;$sql$,
  'BE1-3d: the management may never delete a milestone');

-- ---------------------------------------------------------------------------
-- BE1-3e: HERMES keeps the reads of the loads and of the legs
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select tap.be1_rows('a0000000-0000-4000-8000-000000000006'::uuid,
           'select count(*) from public.loads') > 0
     and tap.be1_rows('a0000000-0000-4000-8000-000000000006'::uuid,
           'select count(*) from public.legs') > 0;$sql$,
  'BE1-3e: hermes keeps the reads of the loads and of the legs');

-- ---------------------------------------------------------------------------
-- BE1-3e: HERMES may not write the loads and the legs
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
  begin
    if not exists (select 1 from public.loads
                    where id = '10000000-0000-4000-8000-0000000000c1'
                      and customer_reference = 'OPS-EDIT') then
      raise exception 'the fixture is missing - the new columns do not exist yet';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000006'::uuid, $q$
      update public.loads set customer_reference = 'HERMES'
       where id = '10000000-0000-4000-8000-0000000000c1'$q$);
    if v_st = 'missing' then
      raise exception 'the column does not exist yet - the write could not be tested';
    end if;

    if exists (select 1 from public.loads
                where id = '10000000-0000-4000-8000-0000000000c1'
                  and customer_reference is distinct from 'OPS-EDIT') then
      raise exception 'hermes changed the customer_reference of the load';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000006'::uuid, $q$
      update public.legs set loading_address = 'HERMES'
       where id = '20000000-0000-4000-8000-0000000000c1'$q$);
    if v_st = 'missing' then
      raise exception 'the column does not exist yet - the write could not be tested';
    end if;

    if exists (select 1 from public.legs
                where id = '20000000-0000-4000-8000-0000000000c1'
                  and loading_address is distinct from 'Ops Address') then
      raise exception 'hermes changed the address of the leg';
    end if;
  end $$;
  select true;$sql$,
  'BE1-3e: hermes may not write the loads and the legs');

-- ---------------------------------------------------------------------------
-- BE1-3e: HERMES gets NO milestone and may not write one
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
    v_id uuid := gen_random_uuid();
    v_rows bigint;
  begin
    if to_regclass('public.leg_milestones') is null then
      raise exception 'the table of the milestones does not exist yet';
    end if;

    v_rows := tap.be1_rows('a0000000-0000-4000-8000-000000000006'::uuid,
      'select count(*) from public.leg_milestones');
    if v_rows < 0 then
      raise exception 'the milestones could not be read by hermes';
    end if;
    if v_rows <> 0 then
      raise exception 'hermes read % milestones - it has to read none', v_rows;
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000006'::uuid, format($q$
      insert into public.leg_milestones (id, leg_id, milestone_type, occurred_at)
      values (%L, '20000000-0000-4000-8000-0000000000b8',
              'loading', now())$q$, v_id::text));
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;

    if exists (select 1 from public.leg_milestones where id = v_id) then
      raise exception 'hermes wrote a milestone';
    end if;
  end $$;
  select true;$sql$,
  'BE1-3e: hermes reads no milestone and may not write one');

-- ---------------------------------------------------------------------------
-- BE1-3f: the user without a row of app_users
--
-- The claims of the user say management - the row of app_users says
-- nothing, so the user reaches nothing.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
    v_id uuid := gen_random_uuid();
    v_rows bigint;
  begin
    v_rows := tap.be1_rows('a0000000-0000-4000-8000-000000000009'::uuid,
      'select count(*) from public.loads');
    if v_rows < 0 then
      raise exception 'the loads could not be read by the user without a row';
    end if;
    if v_rows <> 0 then
      raise exception 'the user without a row read % loads - it has to read none', v_rows;
    end if;

    v_rows := tap.be1_rows('a0000000-0000-4000-8000-000000000009'::uuid,
      'select count(*) from public.legs');
    if v_rows <> 0 then
      raise exception 'the user without a row read % legs - it has to read none', v_rows;
    end if;

    v_rows := tap.be1_rows('a0000000-0000-4000-8000-000000000009'::uuid,
      'select count(*) from public.leg_milestones');
    if v_rows <> 0 then
      raise exception 'the user without a row read % milestones - it has to read none', v_rows;
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000009'::uuid, $q$
      update public.loads set customer_reference = 'NO-ROW'
       where id = '10000000-0000-4000-8000-0000000000c1'$q$);
    if v_st = 'missing' then
      raise exception 'the column does not exist yet - the write could not be tested';
    end if;

    if exists (select 1 from public.loads
                where id = '10000000-0000-4000-8000-0000000000c1'
                  and customer_reference is distinct from 'OPS-EDIT') then
      raise exception 'the user without a row changed the load';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000009'::uuid, format($q$
      insert into public.leg_milestones (id, leg_id, milestone_type, occurred_at)
      values (%L, '20000000-0000-4000-8000-0000000000b8',
              'loading', now())$q$, v_id::text));
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;

    if exists (select 1 from public.leg_milestones where id = v_id) then
      raise exception 'the user without a row wrote a milestone';
    end if;
  end $$;
  select true;$sql$,
  'BE1-3f: the user without a row of app_users reads no row and writes nothing');

-- ---------------------------------------------------------------------------
-- BE1-3g: ANON is refused for every operation
--
-- The refusal of anon is a refusal of the PRIVILEGES - a missing table is
-- NOT a refusal (the assertion fails in that case).
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
    v_id uuid := gen_random_uuid();
  begin
    if to_regclass('public.leg_milestones') is null then
      raise exception 'the table of the milestones does not exist yet';
    end if;

    v_st := tap.be1_write(null, $q$
      select count(*) from public.leg_milestones$q$);
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;

    v_st := tap.be1_write(null, format($q$
      insert into public.leg_milestones (id, leg_id, milestone_type, occurred_at)
      values (%L, '20000000-0000-4000-8000-0000000000b8',
              'loading', now())$q$, v_id::text));
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;

    if exists (select 1 from public.leg_milestones where id = v_id) then
      raise exception 'anon wrote a milestone';
    end if;

    v_st := tap.be1_write(null, $q$
      update public.leg_milestones set comment = 'ANON'
       where id = '50000000-0000-4000-8000-0000000000c1'$q$);
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;

    if exists (select 1 from public.leg_milestones
                where id = '50000000-0000-4000-8000-0000000000c1'
                  and comment is distinct from 'edited by the management') then
      raise exception 'anon changed a milestone';
    end if;

    v_st := tap.be1_write(null, $q$
      delete from public.leg_milestones where id = '50000000-0000-4000-8000-0000000000c1'$q$);
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;

    if not exists (select 1 from public.leg_milestones
                    where id = '50000000-0000-4000-8000-0000000000c1') then
      raise exception 'anon deleted a milestone';
    end if;

    v_st := tap.be1_write(null, $q$
      update public.loads set customer_reference = 'ANON'
       where id = '10000000-0000-4000-8000-0000000000c1'$q$);
    if v_st = 'missing' then
      raise exception 'the column does not exist yet - the write could not be tested';
    end if;

    if exists (select 1 from public.loads
                where id = '10000000-0000-4000-8000-0000000000c1'
                  and customer_reference is distinct from 'OPS-EDIT') then
      raise exception 'anon changed the load';
    end if;
  end $$;
  select true;$sql$,
  'BE1-3g: anon is refused for every operation of the new fields and of the milestones');

-- ===========================================================================
-- BE1-4: THE LOCKS OF THE PARENTS
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- BE1-4a: OPERATIONS may not change the new fields of a DELIVERED load
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
  begin
    if not exists (select 1 from public.loads
                    where id = '10000000-0000-4000-8000-0000000000b2'
                      and status = 'delivered'
                      and customer_reference = 'REF-DEL') then
      raise exception 'the fixture is missing - the new columns do not exist yet';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.loads set customer_reference = 'OPS-DELIVERED'
       where id = '10000000-0000-4000-8000-0000000000b2'$q$);
    if v_st = 'missing' then
      raise exception 'the column does not exist yet - the write could not be tested';
    end if;

    if exists (select 1 from public.loads
                where id = '10000000-0000-4000-8000-0000000000b2'
                  and customer_reference is distinct from 'REF-DEL') then
      raise exception 'the operations changed a delivered load';
    end if;
  end $$;
  select true;$sql$,
  'BE1-4a: the operations may not change the new fields of a delivered load');

-- ---------------------------------------------------------------------------
-- BE1-4b: OPERATIONS may not change the new fields of a CANCELLED load
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
  begin
    if not exists (select 1 from public.loads
                    where id = '10000000-0000-4000-8000-0000000000b3'
                      and status = 'cancelled'
                      and customer_reference = 'REF-CANC') then
      raise exception 'the fixture is missing - the new columns do not exist yet';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.loads set customer_reference = 'OPS-CANCELLED'
       where id = '10000000-0000-4000-8000-0000000000b3'$q$);
    if v_st = 'missing' then
      raise exception 'the column does not exist yet - the write could not be tested';
    end if;

    if exists (select 1 from public.loads
                where id = '10000000-0000-4000-8000-0000000000b3'
                  and customer_reference is distinct from 'REF-CANC') then
      raise exception 'the operations changed a cancelled load';
    end if;
  end $$;
  select true;$sql$,
  'BE1-4b: the operations may not change the new fields of a cancelled load');

-- ---------------------------------------------------------------------------
-- BE1-4c: a DELIVERED LEG refuses the INSERT of a milestone
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
    v_id uuid := gen_random_uuid();
  begin
    if not exists (select 1 from public.legs
                    where id = '20000000-0000-4000-8000-0000000000b4'
                      and status = 'delivered') then
      raise exception 'the fixture is missing - the leg is not delivered';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000003'::uuid, format($q$
      insert into public.leg_milestones (id, leg_id, milestone_type, occurred_at)
      values (%L, '20000000-0000-4000-8000-0000000000b4',
              'offloaded', now())$q$, v_id::text));
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;

    if exists (select 1 from public.leg_milestones where id = v_id) then
      raise exception 'a milestone was written on a delivered leg';
    end if;

    if (select count(*) from public.leg_milestones
         where leg_id = '20000000-0000-4000-8000-0000000000b4') <> 1 then
      raise exception 'the timeline of the delivered leg changed';
    end if;
  end $$;
  select true;$sql$,
  'BE1-4c: a milestone may not be inserted on a delivered leg and the timeline stays as it is');

-- ---------------------------------------------------------------------------
-- BE1-4c: a DELIVERED LEG refuses the UPDATE of a milestone
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
  begin
    if not exists (select 1 from public.leg_milestones
                    where id = '50000000-0000-4000-8000-0000000000b4'
                      and comment = 'the stop of the delivered leg') then
      raise exception 'the fixture is missing - the milestone does not exist yet';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.leg_milestones set comment = 'changed on a delivered leg'
       where id = '50000000-0000-4000-8000-0000000000b4'$q$);
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;

    if exists (select 1 from public.leg_milestones
                where id = '50000000-0000-4000-8000-0000000000b4'
                  and comment is distinct from 'the stop of the delivered leg') then
      raise exception 'a milestone of a delivered leg was changed';
    end if;
  end $$;
  select true;$sql$,
  'BE1-4c: a milestone of a delivered leg may not be updated');

-- ---------------------------------------------------------------------------
-- BE1-4c: a DELIVERED LEG refuses the DELETE of a milestone
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
  begin
    if not exists (select 1 from public.leg_milestones
                    where id = '50000000-0000-4000-8000-0000000000b4') then
      raise exception 'the fixture is missing - the milestone does not exist yet';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      delete from public.leg_milestones where id = '50000000-0000-4000-8000-0000000000b4'$q$);
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;

    if not exists (select 1 from public.leg_milestones
                    where id = '50000000-0000-4000-8000-0000000000b4') then
      raise exception 'a milestone of a delivered leg was deleted';
    end if;
  end $$;
  select true;$sql$,
  'BE1-4c: a milestone of a delivered leg may not be deleted');

-- ---------------------------------------------------------------------------
-- BE1-4c: a DELIVERED LOAD refuses the INSERT of a milestone
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
    v_id uuid := gen_random_uuid();
  begin
    if not exists (select 1 from public.loads
                    where id = '10000000-0000-4000-8000-0000000000b2'
                      and status = 'delivered') then
      raise exception 'the fixture is missing - the load is not delivered';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000003'::uuid, format($q$
      insert into public.leg_milestones (id, leg_id, milestone_type, occurred_at)
      values (%L, '20000000-0000-4000-8000-0000000000b2',
              'offloaded', now())$q$, v_id::text));
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;

    if exists (select 1 from public.leg_milestones where id = v_id) then
      raise exception 'a milestone was written under a delivered load';
    end if;

    if (select count(*) from public.leg_milestones
         where leg_id = '20000000-0000-4000-8000-0000000000b2') <> 1 then
      raise exception 'the timeline of the delivered load changed';
    end if;
  end $$;
  select true;$sql$,
  'BE1-4c: a milestone may not be inserted under a delivered load and the timeline stays as it is');

-- ---------------------------------------------------------------------------
-- BE1-4d: a CANCELLED LEG refuses the INSERT, the UPDATE and the DELETE
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
    v_id uuid := gen_random_uuid();
  begin
    if not exists (select 1 from public.legs
                    where id = '20000000-0000-4000-8000-0000000000b6'
                      and status = 'cancelled') then
      raise exception 'the fixture is missing - the leg is not cancelled';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000003'::uuid, format($q$
      insert into public.leg_milestones (id, leg_id, milestone_type, occurred_at)
      values (%L, '20000000-0000-4000-8000-0000000000b6',
              'offloaded', now())$q$, v_id::text));
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;
    if exists (select 1 from public.leg_milestones where id = v_id) then
      raise exception 'a milestone was written on a cancelled leg';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.leg_milestones set comment = 'changed on a cancelled leg'
       where id = '50000000-0000-4000-8000-0000000000b6'$q$);
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;
    if exists (select 1 from public.leg_milestones
                where id = '50000000-0000-4000-8000-0000000000b6'
                  and comment is distinct from 'the stop of the cancelled leg') then
      raise exception 'a milestone of a cancelled leg was changed';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      delete from public.leg_milestones where id = '50000000-0000-4000-8000-0000000000b6'$q$);
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;
    if not exists (select 1 from public.leg_milestones
                    where id = '50000000-0000-4000-8000-0000000000b6') then
      raise exception 'a milestone of a cancelled leg was deleted';
    end if;
  end $$;
  select true;$sql$,
  'BE1-4d: a cancelled leg refuses the insert, the update and the delete of a milestone');

-- ---------------------------------------------------------------------------
-- BE1-4d: a CANCELLED LOAD refuses the INSERT, the UPDATE and the DELETE
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
    v_id uuid := gen_random_uuid();
  begin
    if not exists (select 1 from public.loads
                    where id = '10000000-0000-4000-8000-0000000000b3'
                      and status = 'cancelled') then
      raise exception 'the fixture is missing - the load is not cancelled';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000003'::uuid, format($q$
      insert into public.leg_milestones (id, leg_id, milestone_type, occurred_at)
      values (%L, '20000000-0000-4000-8000-0000000000b3',
              'offloaded', now())$q$, v_id::text));
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;
    if exists (select 1 from public.leg_milestones where id = v_id) then
      raise exception 'a milestone was written under a cancelled load';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.leg_milestones set comment = 'changed under a cancelled load'
       where id = '50000000-0000-4000-8000-0000000000b3'$q$);
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;
    if exists (select 1 from public.leg_milestones
                where id = '50000000-0000-4000-8000-0000000000b3'
                  and comment is distinct from 'the stop of the cancelled leg') then
      raise exception 'a milestone under a cancelled load was changed';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      delete from public.leg_milestones where id = '50000000-0000-4000-8000-0000000000b3'$q$);
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;
    if not exists (select 1 from public.leg_milestones
                    where id = '50000000-0000-4000-8000-0000000000b3') then
      raise exception 'a milestone under a cancelled load was deleted';
    end if;
  end $$;
  select true;$sql$,
  'BE1-4d: a cancelled load refuses the insert, the update and the delete of a milestone');

-- ---------------------------------------------------------------------------
-- BE1-4d: a DELIVERED LEG under a CANCELLED LOAD refuses a milestone
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
    v_id uuid := gen_random_uuid();
  begin
    if not exists (select 1 from public.legs l
                    join public.loads lo on lo.id = l.load_id
                   where l.id = '20000000-0000-4000-8000-0000000000b5'
                     and l.status = 'delivered'
                     and lo.status = 'cancelled') then
      raise exception 'the fixture is missing - the leg is not delivered under a cancelled load';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000003'::uuid, format($q$
      insert into public.leg_milestones (id, leg_id, milestone_type, occurred_at)
      values (%L, '20000000-0000-4000-8000-0000000000b5',
              'offloaded', now())$q$, v_id::text));
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;

    if exists (select 1 from public.leg_milestones where id = v_id) then
      raise exception 'a milestone was written on a delivered leg under a cancelled load';
    end if;

    if (select count(*) from public.leg_milestones
         where leg_id = '20000000-0000-4000-8000-0000000000b5') <> 1 then
      raise exception 'the timeline of the leg changed';
    end if;
  end $$;
  select true;$sql$,
  'BE1-4d: a milestone may not be inserted on a delivered leg under a cancelled load');

-- ---------------------------------------------------------------------------
-- BE1-4e: MANAGEMENT may not INSERT a milestone on a locked parent
--
-- There is NO management exception with a reason in BE-1: the switch is on
-- and the reason is written - the milestone is still refused.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
    v_id uuid := gen_random_uuid();
  begin
    if not exists (select 1 from public.legs
                    where id = '20000000-0000-4000-8000-0000000000b4'
                      and status = 'delivered') then
      raise exception 'the fixture is missing - the leg is not delivered';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000004'::uuid, format($q$
      insert into public.leg_milestones (id, leg_id, milestone_type, occurred_at, comment)
      values (%L, '20000000-0000-4000-8000-0000000000b4',
              'offloaded', now(), 'a long enough reason for the edit')$q$, v_id::text));
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;

    if exists (select 1 from public.leg_milestones where id = v_id) then
      raise exception 'the management wrote a milestone on a delivered leg';
    end if;
  end $$;
  select true;$sql$,
  'BE1-4e: the management may not insert a milestone on a locked parent - there is no exception with a reason');

-- ---------------------------------------------------------------------------
-- BE1-4e: MANAGEMENT may not UPDATE a milestone of a locked parent
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
  begin
    if not exists (select 1 from public.leg_milestones
                    where id = '50000000-0000-4000-8000-0000000000b4'
                      and comment = 'the stop of the delivered leg') then
      raise exception 'the fixture is missing - the milestone does not exist yet';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000004'::uuid, $q$
      update public.leg_milestones set comment = 'changed by the management'
       where id = '50000000-0000-4000-8000-0000000000b4'$q$);
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;

    if exists (select 1 from public.leg_milestones
                where id = '50000000-0000-4000-8000-0000000000b4'
                  and comment is distinct from 'the stop of the delivered leg') then
      raise exception 'the management changed a milestone of a delivered leg';
    end if;
  end $$;
  select true;$sql$,
  'BE1-4e: the management may not update a milestone of a locked parent - there is no exception with a reason');

-- ---------------------------------------------------------------------------
-- BE1-4e: MANAGEMENT may not DELETE a milestone of a locked parent
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
  begin
    if not exists (select 1 from public.leg_milestones
                    where id = '50000000-0000-4000-8000-0000000000b4') then
      raise exception 'the fixture is missing - the milestone does not exist yet';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000004'::uuid, $q$
      delete from public.leg_milestones where id = '50000000-0000-4000-8000-0000000000b4'$q$);
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;

    if not exists (select 1 from public.leg_milestones
                    where id = '50000000-0000-4000-8000-0000000000b4') then
      raise exception 'the management deleted a milestone of a delivered leg';
    end if;
  end $$;
  select true;$sql$,
  'BE1-4e: the management may not delete a milestone of a locked parent - there is no exception with a reason');

-- ---------------------------------------------------------------------------
-- BE1-4f: MANAGEMENT edits the new fields of a DELIVERED load
--
-- The switch is on, the reason is written - the edit is stored, the reason
-- is NOT stored and the audit carries the reason and the new value.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  begin
    if not exists (select 1 from public.loads
                    where id = '10000000-0000-4000-8000-0000000000b2'
                      and status = 'delivered'
                      and customer_reference = 'REF-DEL') then
      raise exception 'the fixture is missing - the new columns do not exist yet';
    end if;

    perform tap.p3_run('a0000000-0000-4000-8000-000000000004'::uuid, $q$
      update public.loads
         set customer_reference = 'MGMT-DEL',
             edit_reason = 'a long enough reason for the edit'
       where id = '10000000-0000-4000-8000-0000000000b2'$q$);

    if not exists (select 1 from public.loads
                    where id = '10000000-0000-4000-8000-0000000000b2'
                      and customer_reference = 'MGMT-DEL'
                      and edit_reason is null) then
      raise exception 'the management did not edit the delivered load';
    end if;

    if not exists (select 1 from public.audit_log
                    where table_name = 'loads'
                      and action = 'delivered_edit'
                      and record_id = '10000000-0000-4000-8000-0000000000b2'
                      and actor = 'a0000000-0000-4000-8000-000000000004'
                      and actor_role = 'management'
                      and new_data ->> 'edit_reason' = 'a long enough reason for the edit'
                      and new_data ->> 'customer_reference' = 'MGMT-DEL') then
      raise exception 'the audit of the edit of the delivered load does not carry the reason and the new value';
    end if;
  end $$;
  select true;$sql$,
  'BE1-4f: the management edits the new fields of a delivered load with the switch on and a reason');

-- ---------------------------------------------------------------------------
-- BE1-4f: MANAGEMENT edits the new fields of a CANCELLED load
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  begin
    if not exists (select 1 from public.loads
                    where id = '10000000-0000-4000-8000-0000000000b3'
                      and status = 'cancelled'
                      and customer_reference = 'REF-CANC') then
      raise exception 'the fixture is missing - the new columns do not exist yet';
    end if;

    perform tap.p3_run('a0000000-0000-4000-8000-000000000004'::uuid, $q$
      update public.loads
         set customer_reference = 'MGMT-CANC',
             edit_reason = 'a long enough reason for the edit'
       where id = '10000000-0000-4000-8000-0000000000b3'$q$);

    if not exists (select 1 from public.loads
                    where id = '10000000-0000-4000-8000-0000000000b3'
                      and customer_reference = 'MGMT-CANC'
                      and edit_reason is null) then
      raise exception 'the management did not edit the cancelled load';
    end if;

    if not exists (select 1 from public.audit_log
                    where table_name = 'loads'
                      and action = 'delivered_edit'
                      and record_id = '10000000-0000-4000-8000-0000000000b3'
                      and actor = 'a0000000-0000-4000-8000-000000000004'
                      and actor_role = 'management'
                      and new_data ->> 'edit_reason' = 'a long enough reason for the edit'
                      and new_data ->> 'customer_reference' = 'MGMT-CANC') then
      raise exception 'the audit of the edit of the cancelled load does not carry the reason and the new value';
    end if;
  end $$;
  select true;$sql$,
  'BE1-4f: the management edits the new fields of a cancelled load with the switch on and a reason');

-- ---------------------------------------------------------------------------
-- BE1-4g: MANAGEMENT edits the new fields of a DELIVERED leg
--
-- The address AND the driver of the leg are new fields of the leg.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  begin
    if not exists (select 1 from public.legs
                    where id = '20000000-0000-4000-8000-0000000000b4'
                      and status = 'delivered'
                      and loading_address = 'Load Address Dleg') then
      raise exception 'the fixture is missing - the new columns do not exist yet';
    end if;

    perform tap.p3_run('a0000000-0000-4000-8000-000000000004'::uuid, $q$
      update public.legs
         set loading_address = 'Address of the management',
             driver_id = 'd0000000-0000-4000-8000-000000000002',
             edit_reason = 'a long enough reason for the edit'
       where id = '20000000-0000-4000-8000-0000000000b4'$q$);

    if not exists (select 1 from public.legs
                    where id = '20000000-0000-4000-8000-0000000000b4'
                      and loading_address = 'Address of the management'
                      and driver_id = 'd0000000-0000-4000-8000-000000000002'
                      and edit_reason is null) then
      raise exception 'the management did not edit the delivered leg';
    end if;

    if not exists (select 1 from public.audit_log
                    where table_name = 'legs'
                      and action = 'delivered_edit'
                      and record_id = '20000000-0000-4000-8000-0000000000b4'
                      and actor = 'a0000000-0000-4000-8000-000000000004'
                      and actor_role = 'management'
                      and new_data ->> 'edit_reason' = 'a long enough reason for the edit'
                      and new_data ->> 'loading_address' = 'Address of the management') then
      raise exception 'the audit of the edit of the delivered leg does not carry the reason and the new value';
    end if;
  end $$;
  select true;$sql$,
  'BE1-4g: the management edits the new address and the new driver of a delivered leg');

-- ---------------------------------------------------------------------------
-- BE1-4h: a MISSING reason refuses the locked edits
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
  begin
    if not exists (select 1 from public.loads
                    where id = '10000000-0000-4000-8000-0000000000b2'
                      and customer_reference = 'MGMT-DEL') then
      raise exception 'the fixture is missing - the new columns do not exist yet';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000004'::uuid, $q$
      update public.loads set customer_reference = 'NO-REASON'
       where id = '10000000-0000-4000-8000-0000000000b2'$q$);
    if v_st = 'missing' then
      raise exception 'the column does not exist yet - the write could not be tested';
    end if;

    if exists (select 1 from public.loads
                where id = '10000000-0000-4000-8000-0000000000b2'
                  and customer_reference is distinct from 'MGMT-DEL') then
      raise exception 'the load was edited without a reason';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000004'::uuid, $q$
      update public.legs set loading_address = 'No reason'
       where id = '20000000-0000-4000-8000-0000000000b4'$q$);
    if v_st = 'missing' then
      raise exception 'the column does not exist yet - the write could not be tested';
    end if;

    if exists (select 1 from public.legs
                where id = '20000000-0000-4000-8000-0000000000b4'
                  and loading_address is distinct from 'Address of the management') then
      raise exception 'the leg was edited without a reason';
    end if;
  end $$;
  select true;$sql$,
  'BE1-4h: a locked edit without a reason is refused');

-- ---------------------------------------------------------------------------
-- BE1-4h: an INVISIBLE-ONLY reason refuses the locked edits
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
  begin
    if not exists (select 1 from public.loads
                    where id = '10000000-0000-4000-8000-0000000000b2'
                      and customer_reference = 'MGMT-DEL') then
      raise exception 'the fixture is missing - the new columns do not exist yet';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000004'::uuid, $q$
      update public.loads
         set customer_reference = 'INVISIBLE-REASON',
             edit_reason = U&'\200B'
       where id = '10000000-0000-4000-8000-0000000000b2'$q$);
    if v_st = 'missing' then
      raise exception 'the column does not exist yet - the write could not be tested';
    end if;

    if exists (select 1 from public.loads
                where id = '10000000-0000-4000-8000-0000000000b2'
                  and customer_reference is distinct from 'MGMT-DEL') then
      raise exception 'the load was edited with an invisible reason';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000004'::uuid, $q$
      update public.legs
         set loading_address = 'Invisible reason',
             edit_reason = U&'\200B'
       where id = '20000000-0000-4000-8000-0000000000b4'$q$);
    if v_st = 'missing' then
      raise exception 'the column does not exist yet - the write could not be tested';
    end if;

    if exists (select 1 from public.legs
                where id = '20000000-0000-4000-8000-0000000000b4'
                  and loading_address is distinct from 'Address of the management') then
      raise exception 'the leg was edited with an invisible reason';
    end if;
  end $$;
  select true;$sql$,
  'BE1-4h: a locked edit with an invisible-only reason is refused');

-- ---------------------------------------------------------------------------
-- BE1-4h: a SHORT reason refuses the locked edits
--
-- A reason of the edit of a locked row holds ten VISIBLE characters and a
-- letter or a digit.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
  begin
    if not exists (select 1 from public.loads
                    where id = '10000000-0000-4000-8000-0000000000b2'
                      and customer_reference = 'MGMT-DEL') then
      raise exception 'the fixture is missing - the new columns do not exist yet';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000004'::uuid, $q$
      update public.loads
         set customer_reference = 'SHORT-REASON',
             edit_reason = 'short'
       where id = '10000000-0000-4000-8000-0000000000b2'$q$);
    if v_st = 'missing' then
      raise exception 'the column does not exist yet - the write could not be tested';
    end if;

    if exists (select 1 from public.loads
                where id = '10000000-0000-4000-8000-0000000000b2'
                  and customer_reference is distinct from 'MGMT-DEL') then
      raise exception 'the load was edited with a short reason';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000004'::uuid, $q$
      update public.legs
         set loading_address = 'Short reason',
             edit_reason = 'short'
       where id = '20000000-0000-4000-8000-0000000000b4'$q$);
    if v_st = 'missing' then
      raise exception 'the column does not exist yet - the write could not be tested';
    end if;

    if exists (select 1 from public.legs
                where id = '20000000-0000-4000-8000-0000000000b4'
                  and loading_address is distinct from 'Address of the management') then
      raise exception 'the leg was edited with a short reason';
    end if;
  end $$;
  select true;$sql$,
  'BE1-4h: a locked edit with a short reason is refused');

-- ---------------------------------------------------------------------------
-- BE1-4h: the switch OFF refuses the locked edits (and is switched on again)
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
  begin
    if not exists (select 1 from public.loads
                    where id = '10000000-0000-4000-8000-0000000000b2'
                      and customer_reference = 'MGMT-DEL') then
      raise exception 'the fixture is missing - the new columns do not exist yet';
    end if;

    update private.app_settings set value = false
     where key = 'management_can_edit_delivered';

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000004'::uuid, $q$
      update public.loads
         set customer_reference = 'SWITCH-OFF',
             edit_reason = 'a long enough reason for the edit'
       where id = '10000000-0000-4000-8000-0000000000b2'$q$);
    if v_st = 'missing' then
      raise exception 'the column does not exist yet - the write could not be tested';
    end if;

    if exists (select 1 from public.loads
                where id = '10000000-0000-4000-8000-0000000000b2'
                  and customer_reference is distinct from 'MGMT-DEL') then
      raise exception 'the load was edited while the switch was off';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000004'::uuid, $q$
      update public.legs
         set loading_address = 'Switch off',
             edit_reason = 'a long enough reason for the edit'
       where id = '20000000-0000-4000-8000-0000000000b4'$q$);
    if v_st = 'missing' then
      raise exception 'the column does not exist yet - the write could not be tested';
    end if;

    if exists (select 1 from public.legs
                where id = '20000000-0000-4000-8000-0000000000b4'
                  and loading_address is distinct from 'Address of the management') then
      raise exception 'the leg was edited while the switch was off';
    end if;

    -- the switch is switched on again for the assertions that follow
    update private.app_settings set value = true
     where key = 'management_can_edit_delivered';
  end $$;
  select true;$sql$,
  'BE1-4h: a locked edit is refused while the switch of the management is off');

-- ---------------------------------------------------------------------------
-- BE1-4i: a delivered load is never reopened
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
  begin
    if not exists (select 1 from public.loads
                    where id = '10000000-0000-4000-8000-0000000000b2'
                      and status = 'delivered') then
      raise exception 'the fixture is missing - the load is not delivered';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000004'::uuid, $q$
      update public.loads
         set status = 'draft',
             edit_reason = 'a long enough reason for the edit'
       where id = '10000000-0000-4000-8000-0000000000b2'$q$);
    if v_st = 'missing' then
      raise exception 'the load of the fixture does not exist yet';
    end if;

    if exists (select 1 from public.loads
                where id = '10000000-0000-4000-8000-0000000000b2'
                  and status is distinct from 'delivered') then
      raise exception 'the delivered load was reopened';
    end if;
  end $$;
  select true;$sql$,
  'BE1-4i: a delivered load is never reopened - the rule of the lock is not weakened');

-- ---------------------------------------------------------------------------
-- BE1-4i: a delivered leg is never deleted
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
  begin
    if not exists (select 1 from public.legs
                    where id = '20000000-0000-4000-8000-0000000000b2'
                      and status = 'delivered') then
      raise exception 'the fixture is missing - the leg is not delivered';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000004'::uuid, $q$
      delete from public.legs where id = '20000000-0000-4000-8000-0000000000b2'$q$);
    if v_st = 'missing' then
      raise exception 'the table of the legs does not exist yet';
    end if;

    if not exists (select 1 from public.legs
                    where id = '20000000-0000-4000-8000-0000000000b2') then
      raise exception 'the delivered leg was deleted';
    end if;
  end $$;
  select true;$sql$,
  'BE1-4i: a delivered leg is never deleted - the rule of the lock is not weakened');

-- ---------------------------------------------------------------------------
-- BE1-4j: a DECOY leg_id may not edit a milestone of a DELIVERED LOAD
--
-- The guard has to judge the parent of the milestone that is being written
-- and NEVER the parent that the statement names.  A statement that names an
-- OPEN leg (the DECOY - 20000000-...-0000000000b1, G-OPEN) and that carries
-- a new comment, a new type and a new instant may not edit a milestone of a
-- locked parent: the WHOLE stored milestone has to stay as it was.
--
-- The milestone of the fixture is M-DEL (50000000-...-0000000000b2) - it
-- belongs to the leg G-DEL (20000000-...-0000000000b2) and that leg belongs
-- to the DELIVERED load L-DEL (10000000-...-0000000000b2).
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st          text;
    v_leg_id      uuid;
    v_type        text;
    v_occurred_at timestamptz;
    v_comment     text;
    v_created_by  uuid;
    v_created_at  timestamptz;
  begin
    select m.leg_id, m.milestone_type, m.occurred_at, m.comment,
           m.created_by, m.created_at
      into v_leg_id, v_type, v_occurred_at, v_comment, v_created_by, v_created_at
      from public.leg_milestones m
     where m.id = '50000000-0000-4000-8000-0000000000b2';

    if v_leg_id is null then
      raise exception 'the fixture is missing - the milestone does not exist yet';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000003'::uuid, format($q$
      update public.leg_milestones
         set comment = 'EDITED AFTER THE LOCK',
             milestone_type = 'offloaded',
             occurred_at = '2020-01-01 00:00:00+00',
             leg_id = '20000000-0000-4000-8000-0000000000b1'
       where id = %L$q$, '50000000-0000-4000-8000-0000000000b2'::text));
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;

    if not exists (select 1 from public.leg_milestones
                    where id = '50000000-0000-4000-8000-0000000000b2') then
      raise exception 'the milestone was deleted';
    end if;

    if exists (select 1
                 from public.leg_milestones m
                where m.id = '50000000-0000-4000-8000-0000000000b2'
                  and (m.leg_id         is distinct from v_leg_id
                    or m.milestone_type is distinct from v_type
                    or m.occurred_at    is distinct from v_occurred_at
                    or m.comment        is distinct from v_comment
                    or m.created_by     is distinct from v_created_by
                    or m.created_at     is distinct from v_created_at)) then
      raise exception 'the milestone of the delivered load was changed';
    end if;
  end $$;
  select true;$sql$,
  'BE1-4j: a decoy leg_id may not edit a milestone of a delivered load');

-- ---------------------------------------------------------------------------
-- BE1-4j: a DECOY leg_id may not edit a milestone of a CANCELLED LOAD
--
-- The milestone is M-CANC (50000000-...-0000000000b3) of the leg G-CANC
-- (20000000-...-0000000000b3) and that leg belongs to the CANCELLED load
-- L-CANC (10000000-...-0000000000b3).
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st          text;
    v_leg_id      uuid;
    v_type        text;
    v_occurred_at timestamptz;
    v_comment     text;
    v_created_by  uuid;
    v_created_at  timestamptz;
  begin
    select m.leg_id, m.milestone_type, m.occurred_at, m.comment,
           m.created_by, m.created_at
      into v_leg_id, v_type, v_occurred_at, v_comment, v_created_by, v_created_at
      from public.leg_milestones m
     where m.id = '50000000-0000-4000-8000-0000000000b3';

    if v_leg_id is null then
      raise exception 'the fixture is missing - the milestone does not exist yet';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000003'::uuid, format($q$
      update public.leg_milestones
         set comment = 'EDITED AFTER THE LOCK',
             milestone_type = 'offloaded',
             occurred_at = '2020-01-01 00:00:00+00',
             leg_id = '20000000-0000-4000-8000-0000000000b1'
       where id = %L$q$, '50000000-0000-4000-8000-0000000000b3'::text));
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;

    if not exists (select 1 from public.leg_milestones
                    where id = '50000000-0000-4000-8000-0000000000b3') then
      raise exception 'the milestone was deleted';
    end if;

    if exists (select 1
                 from public.leg_milestones m
                where m.id = '50000000-0000-4000-8000-0000000000b3'
                  and (m.leg_id         is distinct from v_leg_id
                    or m.milestone_type is distinct from v_type
                    or m.occurred_at    is distinct from v_occurred_at
                    or m.comment        is distinct from v_comment
                    or m.created_by     is distinct from v_created_by
                    or m.created_at     is distinct from v_created_at)) then
      raise exception 'the milestone of the cancelled load was changed';
    end if;
  end $$;
  select true;$sql$,
  'BE1-4j: a decoy leg_id may not edit a milestone of a cancelled load');

-- ---------------------------------------------------------------------------
-- BE1-4j: a DECOY leg_id may not edit a milestone of a DELIVERED LEG
--
-- The milestone is M-DLEG (50000000-...-0000000000b4) of the DELIVERED leg
-- G-DLEG (20000000-...-0000000000b4).  The load of that leg (L-DLEG) is
-- still OPEN - the leg alone locks the milestone.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st          text;
    v_leg_id      uuid;
    v_type        text;
    v_occurred_at timestamptz;
    v_comment     text;
    v_created_by  uuid;
    v_created_at  timestamptz;
  begin
    select m.leg_id, m.milestone_type, m.occurred_at, m.comment,
           m.created_by, m.created_at
      into v_leg_id, v_type, v_occurred_at, v_comment, v_created_by, v_created_at
      from public.leg_milestones m
     where m.id = '50000000-0000-4000-8000-0000000000b4';

    if v_leg_id is null then
      raise exception 'the fixture is missing - the milestone does not exist yet';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000003'::uuid, format($q$
      update public.leg_milestones
         set comment = 'EDITED AFTER THE LOCK',
             milestone_type = 'offloaded',
             occurred_at = '2020-01-01 00:00:00+00',
             leg_id = '20000000-0000-4000-8000-0000000000b1'
       where id = %L$q$, '50000000-0000-4000-8000-0000000000b4'::text));
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;

    if not exists (select 1 from public.leg_milestones
                    where id = '50000000-0000-4000-8000-0000000000b4') then
      raise exception 'the milestone was deleted';
    end if;

    if exists (select 1
                 from public.leg_milestones m
                where m.id = '50000000-0000-4000-8000-0000000000b4'
                  and (m.leg_id         is distinct from v_leg_id
                    or m.milestone_type is distinct from v_type
                    or m.occurred_at    is distinct from v_occurred_at
                    or m.comment        is distinct from v_comment
                    or m.created_by     is distinct from v_created_by
                    or m.created_at     is distinct from v_created_at)) then
      raise exception 'the milestone of the delivered leg was changed';
    end if;
  end $$;
  select true;$sql$,
  'BE1-4j: a decoy leg_id may not edit a milestone of a delivered leg');

-- ---------------------------------------------------------------------------
-- BE1-4j: a DECOY leg_id may not edit a milestone of a DELIVERED LEG under a
-- CANCELLED LOAD
--
-- The milestone is M-CLEG (50000000-...-0000000000b5) of the DELIVERED leg
-- G-CLEG (20000000-...-0000000000b5) and that leg belongs to the CANCELLED
-- load L-CLEG (10000000-...-0000000000b5).
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st          text;
    v_leg_id      uuid;
    v_type        text;
    v_occurred_at timestamptz;
    v_comment     text;
    v_created_by  uuid;
    v_created_at  timestamptz;
  begin
    select m.leg_id, m.milestone_type, m.occurred_at, m.comment,
           m.created_by, m.created_at
      into v_leg_id, v_type, v_occurred_at, v_comment, v_created_by, v_created_at
      from public.leg_milestones m
     where m.id = '50000000-0000-4000-8000-0000000000b5';

    if v_leg_id is null then
      raise exception 'the fixture is missing - the milestone does not exist yet';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000003'::uuid, format($q$
      update public.leg_milestones
         set comment = 'EDITED AFTER THE LOCK',
             milestone_type = 'offloaded',
             occurred_at = '2020-01-01 00:00:00+00',
             leg_id = '20000000-0000-4000-8000-0000000000b1'
       where id = %L$q$, '50000000-0000-4000-8000-0000000000b5'::text));
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;

    if not exists (select 1 from public.leg_milestones
                    where id = '50000000-0000-4000-8000-0000000000b5') then
      raise exception 'the milestone was deleted';
    end if;

    if exists (select 1
                 from public.leg_milestones m
                where m.id = '50000000-0000-4000-8000-0000000000b5'
                  and (m.leg_id         is distinct from v_leg_id
                    or m.milestone_type is distinct from v_type
                    or m.occurred_at    is distinct from v_occurred_at
                    or m.comment        is distinct from v_comment
                    or m.created_by     is distinct from v_created_by
                    or m.created_at     is distinct from v_created_at)) then
      raise exception 'the milestone of the delivered leg under the cancelled load was changed';
    end if;
  end $$;
  select true;$sql$,
  'BE1-4j: a decoy leg_id may not edit a milestone of a delivered leg under a cancelled load');

-- ---------------------------------------------------------------------------
-- BE1-4j: a DECOY leg_id may not edit a milestone of a CANCELLED LEG
--
-- The milestone is M-CLEG2 (50000000-...-0000000000b6) of the CANCELLED leg
-- G-CLEG2 (20000000-...-0000000000b6).  The load of that leg (L-CLEG2) is
-- still OPEN - the leg alone locks the milestone.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st          text;
    v_leg_id      uuid;
    v_type        text;
    v_occurred_at timestamptz;
    v_comment     text;
    v_created_by  uuid;
    v_created_at  timestamptz;
  begin
    select m.leg_id, m.milestone_type, m.occurred_at, m.comment,
           m.created_by, m.created_at
      into v_leg_id, v_type, v_occurred_at, v_comment, v_created_by, v_created_at
      from public.leg_milestones m
     where m.id = '50000000-0000-4000-8000-0000000000b6';

    if v_leg_id is null then
      raise exception 'the fixture is missing - the milestone does not exist yet';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000003'::uuid, format($q$
      update public.leg_milestones
         set comment = 'EDITED AFTER THE LOCK',
             milestone_type = 'offloaded',
             occurred_at = '2020-01-01 00:00:00+00',
             leg_id = '20000000-0000-4000-8000-0000000000b1'
       where id = %L$q$, '50000000-0000-4000-8000-0000000000b6'::text));
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;

    if not exists (select 1 from public.leg_milestones
                    where id = '50000000-0000-4000-8000-0000000000b6') then
      raise exception 'the milestone was deleted';
    end if;

    if exists (select 1
                 from public.leg_milestones m
                where m.id = '50000000-0000-4000-8000-0000000000b6'
                  and (m.leg_id         is distinct from v_leg_id
                    or m.milestone_type is distinct from v_type
                    or m.occurred_at    is distinct from v_occurred_at
                    or m.comment        is distinct from v_comment
                    or m.created_by     is distinct from v_created_by
                    or m.created_at     is distinct from v_created_at)) then
      raise exception 'the milestone of the cancelled leg was changed';
    end if;
  end $$;
  select true;$sql$,
  'BE1-4j: a decoy leg_id may not edit a milestone of a cancelled leg');

-- ===========================================================================
-- BE1-5: THE RULES OF THE MILESTONES
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- BE1-5a: the creator and the creation time belong to the server
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      insert into public.leg_milestones
        (id, leg_id, milestone_type, occurred_at, created_by, created_at)
      values ('50000000-0000-4000-8000-0000000000d1', '20000000-0000-4000-8000-0000000000b1',
              'loaded', now(), 'a0000000-0000-4000-8000-000000000001',
              '2020-01-01 00:00:00+00')$q$);

    if not exists (select 1 from public.leg_milestones
                    where id = '50000000-0000-4000-8000-0000000000d1'
                      and created_by = 'a0000000-0000-4000-8000-000000000003'
                      and created_at > '2021-01-01 00:00:00+00'::timestamptz) then
      raise exception 'the spoofed creator and the spoofed creation time were stored';
    end if;
  end $$;
  select true;$sql$,
  'BE1-5a: the creator and the creation time of a milestone belong to the server');

-- ---------------------------------------------------------------------------
-- BE1-5a: the creator and the creation time are restored on the UPDATE
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_by uuid;
    v_at timestamptz;
  begin
    select created_by, created_at into v_by, v_at
      from public.leg_milestones
     where id = '50000000-0000-4000-8000-0000000000d1';

    if v_by is null or v_at is null then
      raise exception 'the milestone of the fixture does not exist yet';
    end if;

    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.leg_milestones
         set comment = 'the update of the milestone',
             created_by = 'a0000000-0000-4000-8000-000000000001',
             created_at = '2020-01-01 00:00:00+00'
       where id = '50000000-0000-4000-8000-0000000000d1'$q$);

    if not exists (select 1 from public.leg_milestones
                    where id = '50000000-0000-4000-8000-0000000000d1'
                      and created_by = v_by
                      and created_at = v_at
                      and comment = 'the update of the milestone') then
      raise exception 'the creator and the creation time of the milestone were changed';
    end if;
  end $$;
  select true;$sql$,
  'BE1-5a: the creator and the creation time of a milestone are restored on the update');

-- ---------------------------------------------------------------------------
-- BE1-5b: a milestone belongs to its leg for ever
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
  begin
    if not exists (select 1 from public.leg_milestones
                    where id = '50000000-0000-4000-8000-0000000000d1'
                      and leg_id = '20000000-0000-4000-8000-0000000000b1') then
      raise exception 'the milestone of the fixture does not exist yet';
    end if;

    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.leg_milestones set leg_id = '20000000-0000-4000-8000-0000000000b8'
       where id = '50000000-0000-4000-8000-0000000000d1'$q$);
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;

    if exists (select 1 from public.leg_milestones
                where id = '50000000-0000-4000-8000-0000000000d1'
                  and leg_id is distinct from '20000000-0000-4000-8000-0000000000b1') then
      raise exception 'the milestone was moved to another leg';
    end if;
  end $$;
  select true;$sql$,
  'BE1-5b: a milestone may not be moved to another leg');

-- ---------------------------------------------------------------------------
-- BE1-5c: the INSERT of a milestone writes a generic audit row
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select exists (
           select 1
             from public.audit_log
            where table_name = 'leg_milestones'
              and action = 'INSERT'
              and record_id = '50000000-0000-4000-8000-0000000000d1'
              and actor = 'a0000000-0000-4000-8000-000000000003'
              and actor_role = 'operations'
              and old_data is null
              and new_data ->> 'milestone_type' = 'loaded'
              and new_data ->> 'leg_id' = '20000000-0000-4000-8000-0000000000b1');$sql$,
  'BE1-5c: the insert of a milestone writes a generic audit row with the actor, the role, the record and the new row');

-- ---------------------------------------------------------------------------
-- BE1-5c: the UPDATE of a milestone writes a generic audit row
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select exists (
           select 1
             from public.audit_log
            where table_name = 'leg_milestones'
              and action = 'UPDATE'
              and record_id = '50000000-0000-4000-8000-0000000000d1'
              and actor = 'a0000000-0000-4000-8000-000000000003'
              and actor_role = 'operations'
              and old_data ->> 'comment' is distinct from 'the update of the milestone'
              and new_data ->> 'comment' = 'the update of the milestone');$sql$,
  'BE1-5c: the update of a milestone writes a generic audit row with the actor, the role, the record, the old row and the new row');

-- ---------------------------------------------------------------------------
-- BE1-5d: the milestone is never deleted - not even by the owner of the table
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
  begin
    if not exists (select 1 from public.leg_milestones
                    where id = '50000000-0000-4000-8000-0000000000d1') then
      raise exception 'the milestone of the fixture does not exist yet';
    end if;

    v_st := tap.be1_write(null, $q$
      delete from public.leg_milestones where id = '50000000-0000-4000-8000-0000000000d1'$q$);
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;

    -- the OWNER of the table may not delete it either
    perform tap.p3_try($q$
      delete from public.leg_milestones where id = '50000000-0000-4000-8000-0000000000d1'$q$);

    if not exists (select 1 from public.leg_milestones
                    where id = '50000000-0000-4000-8000-0000000000d1') then
      raise exception 'the milestone was deleted';
    end if;
  end $$;
  select true;$sql$,
  'BE1-5d: a milestone is never deleted - not even by the owner of the table');

-- ---------------------------------------------------------------------------
-- BE1-5d: the update of an OPEN milestone still works (the positive control)
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, $q$
      update public.leg_milestones set comment = 'the open milestone was changed'
       where id = '50000000-0000-4000-8000-0000000000d1'$q$);

    if not exists (select 1 from public.leg_milestones
                    where id = '50000000-0000-4000-8000-0000000000d1'
                      and comment = 'the open milestone was changed') then
      raise exception 'the open milestone was not changed';
    end if;
  end $$;
  select true;$sql$,
  'BE1-5d: the update of an open milestone still works');

-- ---------------------------------------------------------------------------
-- BE1-5e: a milestone needs its occurred_at
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
    v_id uuid := gen_random_uuid();
  begin
    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000003'::uuid, format($q$
      insert into public.leg_milestones (id, leg_id, milestone_type, occurred_at)
      values (%L, '20000000-0000-4000-8000-0000000000b1',
              'loading', null)$q$, v_id::text));
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;

    if exists (select 1 from public.leg_milestones where id = v_id) then
      raise exception 'a milestone without an occurred_at was stored';
    end if;
  end $$;
  select true;$sql$,
  'BE1-5e: a milestone without an occurred_at is refused and is not stored');

-- ---------------------------------------------------------------------------
-- BE1-5e: a milestone needs its creator
--
-- The server has no session - a milestone that names no creator is refused.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
    v_id uuid := gen_random_uuid();
  begin
    v_st := tap.be1_write(null, format($q$
      insert into public.leg_milestones
        (id, leg_id, milestone_type, occurred_at, created_by)
      values (%L, '20000000-0000-4000-8000-0000000000b1',
              'loading', now(), null)$q$, v_id::text));
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;

    if exists (select 1 from public.leg_milestones where id = v_id) then
      raise exception 'a milestone without a creator was stored';
    end if;
  end $$;
  select true;$sql$,
  'BE1-5e: a milestone without a creator is refused and is not stored');

-- ---------------------------------------------------------------------------
-- BE1-5e: a milestone always carries its creation time
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select to_regclass('public.leg_milestones') is not null
     and not exists (select 1 from public.leg_milestones where created_at is null);$sql$,
  'BE1-5e: no milestone of the table ever carries a NULL creation time');

-- ---------------------------------------------------------------------------
-- BE1-5f: the milestones REPEAT - two border posts are two milestones
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_id1 uuid := gen_random_uuid();
    v_id2 uuid := gen_random_uuid();
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, format($q$
      insert into public.leg_milestones (id, leg_id, milestone_type, occurred_at, comment)
      values (%L, '20000000-0000-4000-8000-0000000000b1',
              'border_post', now() - interval '2 hours', 'the first border post'),
             (%L, '20000000-0000-4000-8000-0000000000b1',
              'border_post', now() - interval '1 hour', 'the second border post')$q$, v_id1::text, v_id2::text));

    if not exists (select 1 from public.leg_milestones
                    where id = v_id1 and milestone_type = 'border_post'
                      and comment = 'the first border post')
       or not exists (select 1 from public.leg_milestones
                       where id = v_id2 and milestone_type = 'border_post'
                         and comment = 'the second border post') then
      raise exception 'the two border posts were not stored';
    end if;
  end $$;
  select true;$sql$,
  'BE1-5f: two border posts of the same leg are two milestones - the repeats are allowed');

-- ---------------------------------------------------------------------------
-- BE1-5f: the milestones are NOT ordered
--
-- A milestone that happened BEFORE the other one may be written after it -
-- the order of the timeline is the order of the reader.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_id uuid := gen_random_uuid();
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, format($q$
      insert into public.leg_milestones (id, leg_id, milestone_type, occurred_at, comment)
      values (%L, '20000000-0000-4000-8000-0000000000b1',
              'offloaded', '2026-01-01 00:00:00+02', 'the milestone of last year')$q$, v_id::text));

    if not exists (select 1 from public.leg_milestones
                    where id = v_id
                      and occurred_at = '2026-01-01 00:00:00+02'::timestamptz) then
      raise exception 'the milestone that happened before the other ones was refused';
    end if;
  end $$;
  select true;$sql$,
  'BE1-5f: the milestones are not ordered - a milestone of an earlier day is accepted');

-- ---------------------------------------------------------------------------
-- BE1-5g: the comment of a milestone is OPTIONAL
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_id uuid := gen_random_uuid();
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000003'::uuid, format($q$
      insert into public.leg_milestones (id, leg_id, milestone_type, occurred_at)
      values (%L, '20000000-0000-4000-8000-0000000000b1',
              'offloading', now())$q$, v_id::text));

    if not exists (select 1 from public.leg_milestones
                    where id = v_id and comment is null) then
      raise exception 'the milestone without a comment was not stored';
    end if;
  end $$;
  select true;$sql$,
  'BE1-5g: the comment of a milestone is optional');

-- ---------------------------------------------------------------------------
-- BE1-5g: the comment of a milestone is capped
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_st text;
    v_id uuid := gen_random_uuid();
  begin
    v_st := tap.be1_write('a0000000-0000-4000-8000-000000000003'::uuid, format($q$
      insert into public.leg_milestones (id, leg_id, milestone_type, occurred_at, comment)
      values (%L, '20000000-0000-4000-8000-0000000000b1',
              'border_post', now(), repeat('Z', 1000))$q$, v_id::text));
    if v_st = 'missing' then
      raise exception 'the table of the milestones does not exist yet';
    end if;

    if exists (select 1 from public.leg_milestones where id = v_id) then
      raise exception 'the comment of a thousand characters was stored';
    end if;
  end $$;
  select true;$sql$,
  'BE1-5g: the comment of a milestone that is longer than the cap is refused and is not stored');

rollback;
