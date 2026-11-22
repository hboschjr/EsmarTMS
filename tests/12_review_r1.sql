-- plan: 15
-- tests/12_review_r1.sql
--
-- PR2 REVIEW ROUND 1 (Dennis, head 911a9c3) - the tests of the must-fix M1 and
-- of the should-fixes S1, S2, S3 and S5.
--
-- Every R1-* assertion of this file is a RED test against the schema of the
-- head 911a9c3 - except the ones that are the CONTROL of the fix (R1-M1c,
-- R1-M1d, R1-S1c, R1-S2c, R1-S3b and R1-S3c): they pass before the fix and
-- they have to pass after it as well.
--
-- The findings of Dennis (his review of the head 911a9c3):
--
--   M1    item 3 - the GIT re-check of the load value and the GIT re-check of
--                 the vehicle SKIP a load whose status is `delivered` or
--                 `cancelled` since PR1.  PR2 removed the skip and broke the
--                 renewal of a policy and the correction of a historical value.
--                 The fix puts the skip back.
--   S1    item 9 - the creator and the creation time of a load are stamped on
--                 INSERT only - the UPDATE branch of the guard of the loads
--                 still copies the value of the client.
--   S2    K-MF1 - a consumed approval request may still be changed to another
--                 status.
--   S3    K-MF2 - an UPDATE that changes the payment schedule AND the
--                 confirmation of that schedule in one statement consumes the
--                 request without a real confirmation.
--   S5    private.consume_approval_request() returns normally when it changes
--                 no row at all.
--
-- House rules of this file (the house rules of tests/11_pr2_should_fixes.sql):
--   * every assertion decides on a STORED value, on a CATALOG fact or on a
--     REFUSAL - never on "no error" alone;
--   * the role is switched with tap.r1_run(), which runs the statement as that
--     role and hands the session back to postgres, so that the RLS of the
--     caller can never hide a row from the assertion;
--   * every row of this file is made up.
--
-- The users (tests/seed.sql):
--   a0000000-0000-4000-8000-000000000001  finance
--   a0000000-0000-4000-8000-000000000002  administration
--   a0000000-0000-4000-8000-000000000003  operations
--   a0000000-0000-4000-8000-000000000004  management (user 1)
--   a0000000-0000-4000-8000-000000000005  management (user 2)
--   a0000000-0000-4000-8000-000000000006  hermes

begin;
\ir helpers.sql
\ir seed.sql

-- ---------------------------------------------------------------------------
-- tap.r1_run(p_uid uuid, p_sql text) - run one statement as one role
--
-- p_uid is the uuid of the user (NULL is `anon`).  The function logs the role
-- in, runs the statement, hands the session back to postgres and returns the
-- error message - NULL when the statement ran without an error.
-- ---------------------------------------------------------------------------
create or replace function tap.r1_run(p_uid uuid, p_sql text) returns text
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
  return v_err;
end
$$;

-- The migration of item 8 revokes the GLOBAL default EXECUTE-to-PUBLIC for the
-- functions that are created LATER by postgres, so the function above has no
-- PUBLIC EXECUTE - the toolkit grants it to itself explicitly.
grant execute on function tap.r1_run(uuid, text) to anon, authenticated, public;

-- ===========================================================================
-- R1-M1: the skip of a finished load is back
--
-- A delivered or a cancelled load is HISTORY: it is not checked against the
-- policy of today, and the policy of today may be renewed and may expire.
-- PR2 removed the skip of PR1 (item 3) and broke two everyday writes:
--   * the renewal of a policy of a vehicle that carries a finished load, and
--   * the correction of the value of a delivered load after the policy of its
--     vehicle has expired.
--
-- The rows of this section:
--   f1000000-...-000000000061  the vehicle of the renewal (cover 500000)
--   10000000-...-000000000061  the delivered load of 400000 on that vehicle
--   10000000-...-000000000062  the cancelled load of 450000 on that vehicle
--   f1000000-...-000000000062  the vehicle of the correction
--   10000000-...-000000000063  the delivered load of 400000 on that vehicle
--   f1000000-...-000000000063  the vehicle of the re-activation
--   10000000-...-000000000064  the delivered load on that vehicle
--   f1000000-...-000000000064  the vehicle of the active load
--   10000000-...-000000000065  the active load on that vehicle
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- R1-M1a: the renewal of a policy is stored
--
-- The repro of Dennis (repro/p2c.sql): the vehicle P2C-1 has a cover of 500k
-- and carries only a delivered load of 400k and a cancelled load of 450k.
-- Administration renews the policy (a new policy number, a cover of 300k and
-- a later expiry).  The renewal has to be STORED - a finished load is not
-- checked against the cover of today.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_err   text;
    v_pol   text;
    v_cover numeric;
    v_exp   date;
  begin
    insert into public.transporter_vehicles
      (id, transporter_id, registration, git_policy_number, git_insurer,
       git_cover_limit_zar, git_expiry, driver_licence_expiry)
    values ('f1000000-0000-4000-8000-000000000061', 'b0000000-0000-4000-8000-000000000001',
            'TEST-R1-061', 'GIT-R1-061', 'Test Insurer', 500000.00, current_date + 3650,
            current_date + 900);

    insert into public.loads (id, kind, customer_id, load_value_zar, notes)
    values ('10000000-0000-4000-8000-000000000061', 'LC', 'c0000000-0000-4000-8000-000000000001',
            400000.00, 't12 r1 m1a delivered'),
           ('10000000-0000-4000-8000-000000000062', 'LC', 'c0000000-0000-4000-8000-000000000001',
            450000.00, 't12 r1 m1a cancelled');

    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
    values ('20000000-0000-4000-8000-000000000061', '10000000-0000-4000-8000-000000000061', 1,
            'b0000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000061',
            current_date + 10),
           ('20000000-0000-4000-8000-000000000062', '10000000-0000-4000-8000-000000000062', 1,
            'b0000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000061',
            current_date + 10);

    update public.loads set status = 'delivered' where id = '10000000-0000-4000-8000-000000000061';
    update public.loads set status = 'cancelled' where id = '10000000-0000-4000-8000-000000000062';

    -- the renewal of the policy by administration
    v_err := tap.r1_run('a0000000-0000-4000-8000-000000000002',
      'update public.transporter_vehicles set git_policy_number = ''POL-R1-NEW'', git_cover_limit_zar = 300000.00, git_expiry = current_date + 4000 where id = ''f1000000-0000-4000-8000-000000000061''');

    select git_policy_number, git_cover_limit_zar, git_expiry
      into v_pol, v_cover, v_exp
      from public.transporter_vehicles
     where id = 'f1000000-0000-4000-8000-000000000061';

    if v_err is not null then
      raise exception 'FAILED: the renewal of the policy was refused: %', v_err;
    end if;
    if v_pol is distinct from 'POL-R1-NEW'
       or v_cover is distinct from 300000.00
       or v_exp is distinct from (current_date + 4000) then
      raise exception 'FAILED: the renewal was not stored: policy %, cover %, expiry %',
        v_pol, v_cover, v_exp;
    end if;
  end $$;

  select true;$sql$,
  'R1-M1a: the renewal of the policy of a vehicle with a delivered and a cancelled load is stored');

-- ---------------------------------------------------------------------------
-- R1-M1b: the correction of a historical value is stored
--
-- The second repro of Dennis (repro/p2c.sql): the policy of the vehicle has
-- expired, the delivered load of 400k is corrected to 390k.  The correction
-- has to be STORED - the load is history and the policy of today does not
-- speak about it.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_val numeric;
  begin
    insert into public.transporter_vehicles
      (id, transporter_id, registration, git_policy_number, git_insurer,
       git_cover_limit_zar, git_expiry, driver_licence_expiry)
    values ('f1000000-0000-4000-8000-000000000062', 'b0000000-0000-4000-8000-000000000001',
            'TEST-R1-062', 'GIT-R1-062', 'Test Insurer', 500000.00, current_date + 3650,
            current_date + 900);

    insert into public.loads (id, kind, customer_id, load_value_zar, notes)
    values ('10000000-0000-4000-8000-000000000063', 'LC', 'c0000000-0000-4000-8000-000000000001',
            400000.00, 't12 r1 m1b delivered');

    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
    values ('20000000-0000-4000-8000-000000000063', '10000000-0000-4000-8000-000000000063', 1,
            'b0000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000062',
            current_date + 10);

    update public.loads set status = 'delivered' where id = '10000000-0000-4000-8000-000000000063';

    -- the policy of the vehicle expires (the load on it is history)
    v_err := tap.r1_run('a0000000-0000-4000-8000-000000000002',
      'update public.transporter_vehicles set git_expiry = current_date - 30 where id = ''f1000000-0000-4000-8000-000000000062''');

    if v_err is not null then
      raise exception 'FAILED: the expiry of the policy was refused: %', v_err;
    end if;

    -- the correction of the value of the delivered load, by operations
    v_err := tap.r1_run('a0000000-0000-4000-8000-000000000003',
      'update public.loads set load_value_zar = 390000.00 where id = ''10000000-0000-4000-8000-000000000063''');

    select load_value_zar into v_val
      from public.loads
     where id = '10000000-0000-4000-8000-000000000063';

    if v_err is not null then
      raise exception 'FAILED: the correction of the value was refused: %', v_err;
    end if;
    if v_val is distinct from 390000.00 then
      raise exception 'FAILED: the value of the delivered load is % now', v_val;
    end if;
  end $$;

  select true;$sql$,
  'R1-M1b: the correction of the value of a delivered load is stored after the policy has expired');

-- ---------------------------------------------------------------------------
-- R1-M1c: a load that is made active again is STILL fully checked
--
-- The CONTROL of the fix: the activation of a load runs the GIT check of
-- every leg, and that check is NOT skipped.  The lifecycle of the schema
-- allows `delivered` -> `active` (the status of a load is free between
-- draft, active, delivered and cancelled), so the re-activation is tried and
-- it has to be REFUSED with a GIT error - the stored status stays `delivered`.
--
-- The leg that fails the GIT check is the one of the value that the same
-- statement carries: before the fix of M1 no leg of a finished load could
-- ever fail the GIT check, because the strict rule of item 3 kept every leg
-- of a finished load in line with the policy of the day.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_err  text;
    v_stat text;
    v_val  numeric;
  begin
    insert into public.transporter_vehicles
      (id, transporter_id, registration, git_policy_number, git_insurer,
       git_cover_limit_zar, git_expiry, driver_licence_expiry)
    values ('f1000000-0000-4000-8000-000000000063', 'b0000000-0000-4000-8000-000000000001',
            'TEST-R1-063', 'GIT-R1-063', 'Test Insurer', 100000.00, current_date + 3650,
            current_date + 900);

    insert into public.loads (id, kind, customer_id, load_value_zar, notes)
    values ('10000000-0000-4000-8000-000000000064', 'LC', 'c0000000-0000-4000-8000-000000000001',
            1000.00, 't12 r1 m1c delivered');

    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
    values ('20000000-0000-4000-8000-000000000064', '10000000-0000-4000-8000-000000000064', 1,
            'b0000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000063',
            current_date + 10);

    update public.loads set status = 'delivered' where id = '10000000-0000-4000-8000-000000000064';

    -- the re-activation: the value of the statement is above the cover, so the
    -- GIT check of the leg has to refuse it
    v_err := tap.r1_run('a0000000-0000-4000-8000-000000000003',
      'update public.loads set status = ''active'', load_value_zar = 200000.00 where id = ''10000000-0000-4000-8000-000000000064''');

    select status, load_value_zar into v_stat, v_val
      from public.loads
     where id = '10000000-0000-4000-8000-000000000064';

    if v_err is null then
      raise exception 'FAILED: the re-activation of the delivered load was accepted (status %, value %)',
        v_stat, v_val;
    end if;
    if v_err not ilike '%GIT%' then
      raise exception 'FAILED: the re-activation was refused by another rule: %', v_err;
    end if;
    if v_stat is distinct from 'delivered' or v_val is distinct from 1000.00 then
      raise exception 'FAILED: the re-activation was stored: status %, value %', v_stat, v_val;
    end if;
  end $$;

  select true;$sql$,
  'R1-M1c: the re-activation of a delivered load is still fully checked (a GIT error, the status stays delivered)');

-- ---------------------------------------------------------------------------
-- R1-M1d: an ACTIVE load is still checked when its value changes
--
-- The CONTROL of the fix: the skip of M1 is for the FINISHED loads only.  An
-- active load is on the road: raising its value above the cover of its
-- vehicle is still refused and the stored value stays.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_val numeric;
  begin
    insert into public.transporter_vehicles
      (id, transporter_id, registration, git_policy_number, git_insurer,
       git_cover_limit_zar, git_expiry, driver_licence_expiry)
    values ('f1000000-0000-4000-8000-000000000064', 'b0000000-0000-4000-8000-000000000001',
            'TEST-R1-064', 'GIT-R1-064', 'Test Insurer', 100000.00, current_date + 3650,
            current_date + 900);

    insert into public.loads (id, kind, customer_id, load_value_zar, notes)
    values ('10000000-0000-4000-8000-000000000065', 'LC', 'c0000000-0000-4000-8000-000000000001',
            50000.00, 't12 r1 m1d active');

    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
    values ('20000000-0000-4000-8000-000000000065', '10000000-0000-4000-8000-000000000065', 1,
            'b0000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000064',
            current_date + 10);

    -- the activation of the load (the GIT check of the leg passes: 50000 < 100000)
    v_err := tap.r1_run('a0000000-0000-4000-8000-000000000003',
      'update public.loads set status = ''active'' where id = ''10000000-0000-4000-8000-000000000065''');

    if v_err is not null then
      raise exception 'FAILED: the activation of the load was refused: %', v_err;
    end if;

    -- the raise of the value above the cover of the vehicle
    v_err := tap.r1_run('a0000000-0000-4000-8000-000000000003',
      'update public.loads set load_value_zar = 200000.00 where id = ''10000000-0000-4000-8000-000000000065''');

    select load_value_zar into v_val
      from public.loads
     where id = '10000000-0000-4000-8000-000000000065';

    if v_err is null then
      raise exception 'FAILED: the value of the active load was raised to % without an error', v_val;
    end if;
    if v_err not ilike '%GIT%' then
      raise exception 'FAILED: the raise was refused by another rule: %', v_err;
    end if;
    if v_val is distinct from 50000.00 then
      raise exception 'FAILED: the value of the active load is % now', v_val;
    end if;
  end $$;

  select true;$sql$,
  'R1-M1d: the raise of the value of an ACTIVE load above the cover is still refused');

-- ===========================================================================
-- R1-S1: the creator and the creation time of a load may not change (item 9)
--
-- Item 9 stamps `created_by` and `created_at` on the INSERT of a load.  The
-- UPDATE branch of the guard of the loads did not stamp them: a client that
-- names somebody else as the creator - and that dates the row in the past -
-- wrote both values straight into the row.
--
-- The fix restores the old values in the UPDATE branch of the guard, so the
-- stored values are the ones of the server.  The assertion looks at the
-- STORED values - the write itself may be refused or may be ignored.
--
-- The rows of this section:
--   10000000-...-000000000071  the load of the test of operations (R1-S1a)
--   10000000-...-000000000072  the load of the test of management (R1-S1b)
--   10000000-...-000000000073  the load of the test of the other roles (R1-S1c)
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- R1-S1a: operations may not change the creator of a load
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_err   text;
    v_cby   uuid;
    v_cat   timestamptz;
    v_cby0  uuid;
    v_cat0  timestamptz;
  begin
    -- the load is created by operations: the server stamps the creator
    v_err := tap.r1_run('a0000000-0000-4000-8000-000000000003',
      'insert into public.loads (id, kind, customer_id, load_value_zar, notes) values (''10000000-0000-4000-8000-000000000071'', ''LC'', ''c0000000-0000-4000-8000-000000000001'', 1000.00, ''t12 r1 s1'')');

    if v_err is not null then
      raise exception 'FAILED: the setup (the insert of the load) was refused: %', v_err;
    end if;

    select created_by, created_at into v_cby0, v_cat0
      from public.loads where id = '10000000-0000-4000-8000-000000000071';

    if v_cby0 is distinct from 'a0000000-0000-4000-8000-000000000003'::uuid then
      raise exception 'FAILED: the setup: the creator of the load is %', v_cby0;
    end if;

    -- the client names somebody else as the creator
    v_err := tap.r1_run('a0000000-0000-4000-8000-000000000003',
      'update public.loads set created_by = ''a0000000-0000-4000-8000-000000000001'', notes = ''t12 r1 s1 notes'' where id = ''10000000-0000-4000-8000-000000000071''');

    select created_by, created_at into v_cby, v_cat
      from public.loads where id = '10000000-0000-4000-8000-000000000071';

    if v_cby is distinct from v_cby0 or v_cat is distinct from v_cat0 then
      raise exception 'FAILED: the creator of the load was changed: created_by %, created_at %',
        v_cby, v_cat;
    end if;
  end $$;

  select true;$sql$,
  'R1-S1a: operations may not change the creator of a load after the insert');

-- ---------------------------------------------------------------------------
-- R1-S1b: management may not change the creation time of a load
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_err  text;
    v_cat  timestamptz;
    v_cat0 timestamptz;
    v_cby  uuid;
  begin
    v_err := tap.r1_run('a0000000-0000-4000-8000-000000000003',
      'insert into public.loads (id, kind, customer_id, load_value_zar, notes) values (''10000000-0000-4000-8000-000000000072'', ''LC'', ''c0000000-0000-4000-8000-000000000001'', 1000.00, ''t12 r1 s1'')');

    if v_err is not null then
      raise exception 'FAILED: the setup (the insert of the load) was refused: %', v_err;
    end if;

    select created_by, created_at into v_cby, v_cat0
      from public.loads where id = '10000000-0000-4000-8000-000000000072';

    -- management dates the row in the past
    v_err := tap.r1_run('a0000000-0000-4000-8000-000000000004',
      'update public.loads set created_at = ''2000-01-01 00:00:00+00'', notes = ''t12 r1 s1 notes'' where id = ''10000000-0000-4000-8000-000000000072''');

    select created_at into v_cat
      from public.loads where id = '10000000-0000-4000-8000-000000000072';

    if v_cat is distinct from v_cat0 then
      raise exception 'FAILED: the creation time of the load was changed: %', v_cat;
    end if;
    if v_cby is distinct from 'a0000000-0000-4000-8000-000000000003'::uuid then
      raise exception 'FAILED: the creator of the load is %', v_cby;
    end if;
  end $$;

  select true;$sql$,
  'R1-S1b: management may not change the creation time of a load after the insert');

-- ---------------------------------------------------------------------------
-- R1-S1c: finance, administration and hermes may not change them either
--
-- The CONTROL of the fix: those three roles may not update a load at all (the
-- RLS of the loads and the block of hermes), so the stored values stay.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    r      record;
    v_err  text;
    v_cby  uuid;
    v_cat  timestamptz;
    v_cby0 uuid;
    v_cat0 timestamptz;
    v_bad  text := '';
  begin
    v_err := tap.r1_run('a0000000-0000-4000-8000-000000000003',
      'insert into public.loads (id, kind, customer_id, load_value_zar, notes) values (''10000000-0000-4000-8000-000000000073'', ''LC'', ''c0000000-0000-4000-8000-000000000001'', 1000.00, ''t12 r1 s1'')');

    if v_err is not null then
      raise exception 'FAILED: the setup (the insert of the load) was refused: %', v_err;
    end if;

    select created_by, created_at into v_cby0, v_cat0
      from public.loads where id = '10000000-0000-4000-8000-000000000073';

    for r in select * from (values
        ('finance',        'a0000000-0000-4000-8000-000000000001'::uuid),
        ('administration', 'a0000000-0000-4000-8000-000000000002'::uuid),
        ('hermes',         'a0000000-0000-4000-8000-000000000006'::uuid)
      ) as v(role_name, uid)
    loop
      v_err := tap.r1_run(r.uid,
        'update public.loads set created_by = ''a0000000-0000-4000-8000-000000000001'', created_at = ''2000-01-01 00:00:00+00'' where id = ''10000000-0000-4000-8000-000000000073''');

      select created_by, created_at into v_cby, v_cat
        from public.loads where id = '10000000-0000-4000-8000-000000000073';

      if v_cby is distinct from v_cby0 or v_cat is distinct from v_cat0 then
        v_bad := v_bad || r.role_name
                 || ' (created_by ' || coalesce(v_cby::text, 'null')
                 || ', created_at ' || coalesce(v_cat::text, 'null') || ') | ';
      end if;
    end loop;

    if v_bad <> '' then
      raise exception 'FAILED: the creator or the creation time of the load was changed: %', v_bad;
    end if;
  end $$;

  select true;$sql$,
  'R1-S1c: finance, administration and hermes may not change the creator or the creation time of a load');

-- ===========================================================================
-- R1-S2: a consumed approval request may not change its status (K-MF1)
--
-- An approval request is SINGLE USE: the final step (the approval of a
-- transporter, the confirmation of a payment schedule) consumes it.  A
-- consumed request is history: it may not be set to `rejected` any more and it
-- may not be set back to `pending`.
--
-- The rows of this section:
--   d7000000-...-000000000011  the transporter of R1-S2a
--   d7000000-...-000000000012  the approval request that is consumed (R1-S2a)
--   d7000000-...-000000000013  the transporter of R1-S2b
--   d7000000-...-000000000014  the approval request of R1-S2b
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- R1-S2a: a consumed request may not be set to `rejected`
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_stat text;
    v_cat  timestamptz;
  begin
    insert into public.transporters (id, name)
    values ('d7000000-0000-4000-8000-000000000011', 'R1 Transporter S2');

    -- management user 1 raises the request
    v_err := tap.r1_run('a0000000-0000-4000-8000-000000000004',
      'insert into public.approval_requests (id, operation, target_id) values (''d7000000-0000-4000-8000-000000000012'', ''transporter_approval'', ''d7000000-0000-4000-8000-000000000011'')');

    if v_err is not null then
      raise exception 'FAILED: the setup (the raise of the request) was refused: %', v_err;
    end if;

    -- management user 2 decides it
    v_err := tap.r1_run('a0000000-0000-4000-8000-000000000005',
      'update public.approval_requests set status = ''approved'' where id = ''d7000000-0000-4000-8000-000000000012''');

    if v_err is not null then
      raise exception 'FAILED: the setup (the decision of the request) was refused: %', v_err;
    end if;

    -- the final step consumes the request
    v_err := tap.r1_run('a0000000-0000-4000-8000-000000000005',
      'update public.transporters set status = ''approved'' where id = ''d7000000-0000-4000-8000-000000000011''');

    if v_err is not null then
      raise exception 'FAILED: the setup (the approval of the transporter) was refused: %', v_err;
    end if;

    select status, consumed_at into v_stat, v_cat
      from public.approval_requests where id = 'd7000000-0000-4000-8000-000000000012';

    if v_stat is distinct from 'approved' or v_cat is null then
      raise exception 'FAILED: the setup: the request is % and consumed_at is %', v_stat, v_cat;
    end if;

    -- the attempt to change the status of the consumed request
    v_err := tap.r1_run('a0000000-0000-4000-8000-000000000005',
      'update public.approval_requests set status = ''rejected'' where id = ''d7000000-0000-4000-8000-000000000012''');

    select status, consumed_at into v_stat, v_cat
      from public.approval_requests where id = 'd7000000-0000-4000-8000-000000000012';

    if v_stat is distinct from 'approved' then
      raise exception 'FAILED: the status of the consumed request is % now', v_stat;
    end if;
    if v_cat is null then
      raise exception 'FAILED: the consumption of the request was lost';
    end if;
  end $$;

  select true;$sql$,
  'R1-S2a: a consumed approval request may not be set to rejected');

-- ---------------------------------------------------------------------------
-- R1-S2b: a consumed request may not be set back to `pending`
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_err    text;
    v_stat   text;
    v_dby    uuid;
    v_dat    timestamptz;
    v_dby0   uuid;
    v_dat0   timestamptz;
  begin
    insert into public.transporters (id, name)
    values ('d7000000-0000-4000-8000-000000000013', 'R1 Transporter S2');

    v_err := tap.r1_run('a0000000-0000-4000-8000-000000000004',
      'insert into public.approval_requests (id, operation, target_id) values (''d7000000-0000-4000-8000-000000000014'', ''transporter_approval'', ''d7000000-0000-4000-8000-000000000013'')');

    if v_err is not null then
      raise exception 'FAILED: the setup (the raise of the request) was refused: %', v_err;
    end if;

    v_err := tap.r1_run('a0000000-0000-4000-8000-000000000005',
      'update public.approval_requests set status = ''approved'' where id = ''d7000000-0000-4000-8000-000000000014''');

    if v_err is not null then
      raise exception 'FAILED: the setup (the decision of the request) was refused: %', v_err;
    end if;

    v_err := tap.r1_run('a0000000-0000-4000-8000-000000000005',
      'update public.transporters set status = ''approved'' where id = ''d7000000-0000-4000-8000-000000000013''');

    if v_err is not null then
      raise exception 'FAILED: the setup (the approval of the transporter) was refused: %', v_err;
    end if;

    select decided_by, decided_at into v_dby0, v_dat0
      from public.approval_requests where id = 'd7000000-0000-4000-8000-000000000014';

    -- the attempt to reset the consumed request
    v_err := tap.r1_run('a0000000-0000-4000-8000-000000000005',
      'update public.approval_requests set status = ''pending'' where id = ''d7000000-0000-4000-8000-000000000014''');

    select status, decided_by, decided_at into v_stat, v_dby, v_dat
      from public.approval_requests where id = 'd7000000-0000-4000-8000-000000000014';

    if v_stat is distinct from 'approved' then
      raise exception 'FAILED: the status of the consumed request is % now', v_stat;
    end if;
    if v_dby is distinct from v_dby0 or v_dat is distinct from v_dat0 then
      raise exception 'FAILED: the decision of the consumed request was changed: decided_by %, decided_at %',
        v_dby, v_dat;
    end if;
  end $$;

  select true;$sql$,
  'R1-S2b: a consumed approval request may not be set back to pending');

-- ---------------------------------------------------------------------------
-- R1-S2c: the final step looks the request up FOR UPDATE
--
-- The CONTROL of the fix: the two lookups of the guard of the transporters
-- (the approval of a transporter and the confirmation of a payment schedule)
-- take the row of the request FOR UPDATE, so that two sessions can never
-- consume the same request.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select exists (select 1
                   from pg_proc p
                   join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'private'
                    and p.proname = 'transporters_guard'
                    and pg_get_functiondef(p.oid) ilike '%for update%');$sql$,
  'R1-S2c: the final-step lookups of the guard of the transporters take the request FOR UPDATE');

-- ===========================================================================
-- R1-S5: private.consume_approval_request() raises when it changes no row
--
-- The function that consumes a request updates the row with
-- `and consumed_at is null` and returns normally - even when it changed no
-- row at all (a request that is not approved, a request that is consumed
-- already).  The fix adds `and status = 'approved'`, counts the rows and
-- raises unless exactly one row was changed.
--
-- The function is a SECURITY DEFINER function of the schema private: only
-- the owner (postgres) may call it, so the test calls it as postgres.
--
-- The rows of this section:
--   d7000000-...-000000000015  the transporter of R1-S5a
--   d7000000-...-000000000016  the request that is NOT approved (R1-S5a)
--   d7000000-...-000000000018  the transporter of R1-S5b
--   d7000000-...-000000000017  the request that is consumed already (R1-S5b)
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- R1-S5a: the consumption of a request that is not approved raises
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_cat timestamptz;
    v_n   bigint;
  begin
    insert into public.transporters (id, name)
    values ('d7000000-0000-4000-8000-000000000015', 'R1 Transporter S5');

    -- management user 1 raises the request, nobody decides it
    v_err := tap.r1_run('a0000000-0000-4000-8000-000000000004',
      'insert into public.approval_requests (id, operation, target_id) values (''d7000000-0000-4000-8000-000000000016'', ''transporter_approval'', ''d7000000-0000-4000-8000-000000000015'')');

    if v_err is not null then
      raise exception 'FAILED: the setup (the raise of the request) was refused: %', v_err;
    end if;

    -- the call as postgres: it has to raise, because there is nothing to consume
    v_err := null;
    begin
      perform private.consume_approval_request('d7000000-0000-4000-8000-000000000016');
    exception when others then
      v_err := regexp_replace(sqlerrm, '[\r\n]+', ' ', 'g');
    end;

    if v_err is null then
      raise exception 'FAILED: the consumption of a request that is not approved returned normally';
    end if;

    select consumed_at into v_cat
      from public.approval_requests where id = 'd7000000-0000-4000-8000-000000000016';

    if v_cat is not null then
      raise exception 'FAILED: the request that is not approved was consumed: %', v_cat;
    end if;

    -- the marker of the consumption may not be left behind
    select count(*) into v_n from private.approval_consumption_writes;

    if v_n <> 0 then
      raise exception 'FAILED: the marker of the consumption was left behind: % row(s)', v_n;
    end if;
  end $$;

  select true;$sql$,
  'R1-S5a: private.consume_approval_request() raises on a request that is not approved');

-- ---------------------------------------------------------------------------
-- R1-S5b: the consumption of a request that is consumed already raises
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_cat timestamptz;
    v_cat0 timestamptz;
  begin
    insert into public.transporters (id, name)
    values ('d7000000-0000-4000-8000-000000000018', 'R1 Transporter S5');

    v_err := tap.r1_run('a0000000-0000-4000-8000-000000000004',
      'insert into public.approval_requests (id, operation, target_id) values (''d7000000-0000-4000-8000-000000000017'', ''transporter_approval'', ''d7000000-0000-4000-8000-000000000018'')');

    if v_err is not null then
      raise exception 'FAILED: the setup (the raise of the request) was refused: %', v_err;
    end if;

    v_err := tap.r1_run('a0000000-0000-4000-8000-000000000005',
      'update public.approval_requests set status = ''approved'' where id = ''d7000000-0000-4000-8000-000000000017''');

    if v_err is not null then
      raise exception 'FAILED: the setup (the decision of the request) was refused: %', v_err;
    end if;

    v_err := tap.r1_run('a0000000-0000-4000-8000-000000000005',
      'update public.transporters set status = ''approved'' where id = ''d7000000-0000-4000-8000-000000000018''');

    if v_err is not null then
      raise exception 'FAILED: the setup (the approval of the transporter) was refused: %', v_err;
    end if;

    select consumed_at into v_cat0
      from public.approval_requests where id = 'd7000000-0000-4000-8000-000000000017';

    if v_cat0 is null then
      raise exception 'FAILED: the setup: the request was not consumed';
    end if;

    -- the second call has to raise: the request is consumed already
    v_err := null;
    begin
      perform private.consume_approval_request('d7000000-0000-4000-8000-000000000017');
    exception when others then
      v_err := regexp_replace(sqlerrm, '[\r\n]+', ' ', 'g');
    end;

    if v_err is null then
      raise exception 'FAILED: the consumption of a request that is consumed already returned normally';
    end if;

    select consumed_at into v_cat
      from public.approval_requests where id = 'd7000000-0000-4000-8000-000000000017';

    if v_cat is distinct from v_cat0 then
      raise exception 'FAILED: the consumption of the request was changed: %', v_cat;
    end if;
  end $$;

  select true;$sql$,
  'R1-S5b: private.consume_approval_request() raises on a request that is consumed already');

-- ===========================================================================
-- R1-S3: the payment schedule and its confirmation in one statement (K-MF2)
--
-- The guard of the transporters confirms the payment schedule when the client
-- writes `payment_schedule_confirmed_by` and it clears the confirmation when
-- the client writes the schedule.  One statement that does BOTH consumed the
-- request and cleared the confirmation: the request was gone and nothing was
-- confirmed.  The fix refuses the update that changes both.
--
-- The rows of this section:
--   d7000000-...-000000000021  the transporter of the combined update
--   d7000000-...-000000000022  the request of the combined update
--   d7000000-...-000000000023  the transporter of the schedule only
--   d7000000-...-000000000024  the request of the schedule only
--   d7000000-...-000000000025  the transporter of the confirmation only
--   d7000000-...-000000000026  the request of the confirmation only
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- R1-S3a: the schedule and the confirmation in one statement are refused
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_sch text;
    v_cby uuid;
    v_cat timestamptz;
    v_cat0 timestamptz;
  begin
    insert into public.transporters (id, name)
    values ('d7000000-0000-4000-8000-000000000021', 'R1 Transporter S3a');

    v_err := tap.r1_run('a0000000-0000-4000-8000-000000000004',
      'insert into public.approval_requests (id, operation, target_id) values (''d7000000-0000-4000-8000-000000000022'', ''payment_schedule_confirmation'', ''d7000000-0000-4000-8000-000000000021'')');

    if v_err is not null then
      raise exception 'FAILED: the setup (the raise of the request) was refused: %', v_err;
    end if;

    v_err := tap.r1_run('a0000000-0000-4000-8000-000000000005',
      'update public.approval_requests set status = ''approved'' where id = ''d7000000-0000-4000-8000-000000000022''');

    if v_err is not null then
      raise exception 'FAILED: the setup (the decision of the request) was refused: %', v_err;
    end if;

    select consumed_at into v_cat0
      from public.approval_requests where id = 'd7000000-0000-4000-8000-000000000022';

    -- the combined update: the schedule AND the confirmation in one statement
    v_err := tap.r1_run('a0000000-0000-4000-8000-000000000005',
      'update public.transporters set payment_schedule = ''Net 30'', payment_schedule_confirmed_by = ''a0000000-0000-4000-8000-000000000005'' where id = ''d7000000-0000-4000-8000-000000000021''');

    select payment_schedule, payment_schedule_confirmed_by, payment_schedule_confirmed_at
      into v_sch, v_cby, v_cat
      from public.transporters where id = 'd7000000-0000-4000-8000-000000000021';

    if v_err is null then
      raise exception 'FAILED: the combined update was accepted: schedule %, confirmed_by %, confirmed_at %',
        coalesce(v_sch, 'null'), coalesce(v_cby::text, 'null'), coalesce(v_cat::text, 'null');
    end if;
    if v_sch is not null then
      raise exception 'FAILED: the payment schedule was changed: %', v_sch;
    end if;
    if v_cby is not null or v_cat is not null then
      raise exception 'FAILED: the payment schedule was confirmed: % / %', v_cby, v_cat;
    end if;

    -- the request may not be consumed by the refused statement
    select consumed_at into v_cat
      from public.approval_requests where id = 'd7000000-0000-4000-8000-000000000022';

    if v_cat is distinct from v_cat0 then
      raise exception 'FAILED: the request was consumed by the refused statement: %', v_cat;
    end if;
  end $$;

  select true;$sql$,
  'R1-S3a: the payment schedule and its confirmation may not change in one statement (nothing changes, the request is not consumed)');

-- ---------------------------------------------------------------------------
-- R1-S3b: the schedule alone still behaves as before (the CONTROL)
--
-- The schedule changes, the confirmation stays empty and the request is not
-- consumed.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_sch text;
    v_cby uuid;
    v_cat timestamptz;
    v_cat0 timestamptz;
  begin
    insert into public.transporters (id, name)
    values ('d7000000-0000-4000-8000-000000000023', 'R1 Transporter S3b');

    v_err := tap.r1_run('a0000000-0000-4000-8000-000000000004',
      'insert into public.approval_requests (id, operation, target_id) values (''d7000000-0000-4000-8000-000000000024'', ''payment_schedule_confirmation'', ''d7000000-0000-4000-8000-000000000023'')');

    if v_err is not null then
      raise exception 'FAILED: the setup (the raise of the request) was refused: %', v_err;
    end if;

    v_err := tap.r1_run('a0000000-0000-4000-8000-000000000005',
      'update public.approval_requests set status = ''approved'' where id = ''d7000000-0000-4000-8000-000000000024''');

    if v_err is not null then
      raise exception 'FAILED: the setup (the decision of the request) was refused: %', v_err;
    end if;

    select consumed_at into v_cat0
      from public.approval_requests where id = 'd7000000-0000-4000-8000-000000000024';

    -- the schedule alone, by management user 1
    v_err := tap.r1_run('a0000000-0000-4000-8000-000000000004',
      'update public.transporters set payment_schedule = ''Net 30'' where id = ''d7000000-0000-4000-8000-000000000023''');

    select payment_schedule, payment_schedule_confirmed_by, payment_schedule_confirmed_at
      into v_sch, v_cby, v_cat
      from public.transporters where id = 'd7000000-0000-4000-8000-000000000023';

    if v_err is not null then
      raise exception 'FAILED: the change of the payment schedule was refused: %', v_err;
    end if;
    if v_sch is distinct from 'Net 30' then
      raise exception 'FAILED: the payment schedule is % now', v_sch;
    end if;
    if v_cby is not null or v_cat is not null then
      raise exception 'FAILED: the payment schedule was confirmed by accident: % / %', v_cby, v_cat;
    end if;

    select consumed_at into v_cat
      from public.approval_requests where id = 'd7000000-0000-4000-8000-000000000024';

    if v_cat is distinct from v_cat0 then
      raise exception 'FAILED: the request was consumed by the change of the schedule: %', v_cat;
    end if;
  end $$;

  select true;$sql$,
  'R1-S3b: a change of the payment schedule alone still behaves as before (stored, not confirmed, the request is not consumed)');

-- ---------------------------------------------------------------------------
-- R1-S3c: the confirmation alone still behaves as before (the CONTROL)
--
-- The confirmation is stored and the request is consumed.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_cby uuid;
    v_cat timestamptz;
    v_cat0 timestamptz;
  begin
    insert into public.transporters (id, name)
    values ('d7000000-0000-4000-8000-000000000025', 'R1 Transporter S3c');

    v_err := tap.r1_run('a0000000-0000-4000-8000-000000000004',
      'insert into public.approval_requests (id, operation, target_id) values (''d7000000-0000-4000-8000-000000000026'', ''payment_schedule_confirmation'', ''d7000000-0000-4000-8000-000000000025'')');

    if v_err is not null then
      raise exception 'FAILED: the setup (the raise of the request) was refused: %', v_err;
    end if;

    v_err := tap.r1_run('a0000000-0000-4000-8000-000000000005',
      'update public.approval_requests set status = ''approved'' where id = ''d7000000-0000-4000-8000-000000000026''');

    if v_err is not null then
      raise exception 'FAILED: the setup (the decision of the request) was refused: %', v_err;
    end if;

    select consumed_at into v_cat0
      from public.approval_requests where id = 'd7000000-0000-4000-8000-000000000026';

    -- the confirmation alone, by management user 2 (the decider of the request)
    v_err := tap.r1_run('a0000000-0000-4000-8000-000000000005',
      'update public.transporters set payment_schedule_confirmed_by = ''a0000000-0000-4000-8000-000000000005'' where id = ''d7000000-0000-4000-8000-000000000025''');

    select payment_schedule_confirmed_by, payment_schedule_confirmed_at
      into v_cby, v_cat
      from public.transporters where id = 'd7000000-0000-4000-8000-000000000025';

    if v_err is not null then
      raise exception 'FAILED: the confirmation of the payment schedule was refused: %', v_err;
    end if;
    if v_cby is distinct from 'a0000000-0000-4000-8000-000000000005'::uuid then
      raise exception 'FAILED: the confirmer is %', v_cby;
    end if;
    if v_cat is null then
      raise exception 'FAILED: the confirmation time was not stored';
    end if;

    -- the request is consumed by the confirmation
    select consumed_at into v_cat
      from public.approval_requests where id = 'd7000000-0000-4000-8000-000000000026';

    if v_cat is null then
      raise exception 'FAILED: the request was not consumed by the confirmation';
    end if;
  end $$;

  select true;$sql$,
  'R1-S3c: the confirmation of the payment schedule alone still behaves as before (stored, the request is consumed)');

rollback;
