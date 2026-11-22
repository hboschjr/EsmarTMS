-- plan: 26
-- tests/18_pr3_delivered_lock.sql
--
-- P3-06: the DELIVERED LOCK - Tommy's decision D7 (Herman, 22 Nov 10:22 SAST,
-- with the additions of Max and Dennis).  It REPLACES Max's load-only lock of
-- 10:17 SAST.
--
-- The rules that this file proves (they do NOT exist yet - every assertion
-- about them is RED today):
--
--   a) the LEG lock: a leg whose status is in private.locked_statuses() can
--      not be updated, deleted or have its status changed - not by finance,
--      not by administration, not by operations, not by hermes and not by the
--      owner of the table (the lock is a trigger, so it holds for postgres too);
--   b) CLOSING A LOAD: moving a load to `delivered` sets ALL of its legs to
--      `delivered` in the same statement and snapshots onto every leg the GIT
--      policy, the cover and the expiry of its vehicle.  From then on the load
--      row and all of its legs are locked for every role except management
--      (with a reason and with the switch on) and NO new leg may be inserted
--      into it - by ANY role, management included;
--   c) a delivered leg or load can not be DELETED and can not be REOPENED
--      (delivered -> any other status) - by any role, management included;
--   d) MANAGEMENT may update a delivered leg or load when the switch is on,
--      but only with a written reason: the edit is stored, `edit_reason` is
--      stored NULL afterwards (every edit needs a fresh reason) and an
--      audit_log row with the action `delivered_edit` carries the actor, the
--      role, the old and the new values and the reason;
--   e) an edit of management WITHOUT a reason (null, empty, whitespace or
--      invisible characters only) is refused and the row stays as it was;
--   f) a management edit that raises the cargo value of a delivered load, or
--      that changes the vehicle of a delivered leg, above the cover that
--      applied ON THE DELIVERY DATE is refused when there is no override;
--   g) the same edit with a public.git_overrides row for that leg succeeds and
--      is logged - and the override names the leg it belongs to: an override
--      of a leg of ANOTHER load of the same transporter does NOT let the edit
--      of a load through (the edit is refused and the value stays as it was);
--   h) the check uses the cover of the DELIVERY DATE and not the cover of
--      today: a downward correction after the policy has expired succeeds for
--      management with a reason (the snapshot of the delivery date is valid);
--   i) the switch: private.app_settings with the key
--      `management_can_edit_delivered` (true by default).  With the switch off
--      management is refused too - and with the switch on again it may edit
--      (the switch is restored inside the transaction of this file);
--   j) hermes reaches NO delivered load and NO delivered leg - with the switch
--      on and with the switch off.  The RLS gives hermes no UPDATE reach, so
--      hermes sees NO error and changes no row: the refusal is the row that
--      does not change;
--   k) the RENEWAL of the policy of a vehicle whose legs are closed succeeds -
--      a closed leg is not re-checked;
--   l) the leg_financials of a delivered leg stay editable by the roles that
--      may edit them today;
--   m) the CATALOG: private.locked_statuses() = '{delivered,cancelled}' (the
--      cancelled status was added by Herman's cancelled-lock decision of
--      22 Nov 12:56 SAST - see P3-06v), the switch row
--      exists and is true by default, and the app roles can neither read nor
--      change private.app_settings.
--
-- The schema that PR3 adds for these rules (it does NOT exist yet):
--
--   public.loads.edit_reason              text        (write only, stored NULL)
--   public.legs.edit_reason               text        (write only, stored NULL)
--   public.legs.git_snapshot_policy_number text       (the snapshot of the
--   public.legs.git_snapshot_cover_limit_zar numeric    delivery date - frozen)
--   public.legs.git_snapshot_expiry        date
--   private.locked_statuses()             returns text[] = '{delivered,cancelled}'
--   private.app_settings(key text PK, value boolean)  (RLS on, no policies,
--                                                     no grants)
--   private.management_can_edit_delivered() returns boolean (fails closed)
--
-- House rules of this file (the house rules of tests/11_pr2_should_fixes.sql):
--   * every assertion decides on a STORED value, on a CATALOG fact or on a
--     REFUSAL - never on "no error" alone;
--   * a write that has to be refused may be refused with an error or it may be
--     ignored silently by the RLS - in both cases the STORED value decides;
--   * every row is made up.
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
\ir pr3_helpers.sql
\ir seed.sql

-- ---------------------------------------------------------------------------
-- the fixtures
--
--   f0000000-...-000000000701  the vehicle of the ACTIVE load (GIT-LOCK-A)
--   f0000000-...-000000000702  the vehicle of the delivered ML load (GIT-LOCK-B)
--   f0000000-...-000000000703  the vehicle of the delivered load of the GIT tests
--   f0000000-...-000000000704  the vehicle of the delivered load of the expiry test
--   f0000000-...-000000000705  the vehicle of the delivered load of the override test
--
--   10000000-...-000000000701  the ACTIVE load with two delivered legs
--   10000000-...-000000000702  the delivered ML load (two legs)
--   10000000-...-000000000703  the delivered load of the GIT tests (value 400000)
--   10000000-...-000000000704  the delivered load of the expiry test (value 400000)
--   10000000-...-000000000705  the delivered load of the override test (value 400000)
--   10000000-...-000000000706  the delivered load of the leg_financials test
--   10000000-...-000000000707  the delivered load of the override of ANOTHER load
--
--   20000000-...-000000000701  a delivered leg of the ACTIVE load
--   20000000-...-000000000710  the second delivered leg of the ACTIVE load
--   20000000-...-000000000702  a leg of the delivered ML load
--   20000000-...-000000000703  the second leg of the delivered ML load
--   20000000-...-000000000704  the leg of the GIT tests
--   20000000-...-000000000705  the leg of the expiry test
--   20000000-...-000000000706  the leg of the override test
--   20000000-...-000000000707  a leg of the leg_financials test
--   20000000-...-000000000711  the leg of the load of the override of ANOTHER
--                              load (P3-06y)
-- ---------------------------------------------------------------------------
do $$
begin
  perform tap.p3_try($s$
    insert into public.transporter_vehicles
      (id, transporter_id, registration, git_policy_number, git_insurer,
       git_cover_limit_zar, git_expiry, driver_licence_expiry)
    values ('f0000000-0000-4000-8000-000000000701', 'b0000000-0000-4000-8000-000000000001',
            'TEST-LOCK-A', 'GIT-LOCK-A', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
           ('f0000000-0000-4000-8000-000000000702', 'b0000000-0000-4000-8000-000000000001',
            'TEST-LOCK-B', 'GIT-LOCK-B', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
           ('f0000000-0000-4000-8000-000000000703', 'b0000000-0000-4000-8000-000000000001',
            'TEST-LOCK-C', 'GIT-LOCK-C', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
           ('f0000000-0000-4000-8000-000000000704', 'b0000000-0000-4000-8000-000000000001',
            'TEST-LOCK-D', 'GIT-LOCK-D', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
           ('f0000000-0000-4000-8000-000000000705', 'b0000000-0000-4000-8000-000000000001',
            'TEST-LOCK-E', 'GIT-LOCK-E', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
           -- the three vehicles of the VEHICLE SWAP of a delivered leg (P3-06x):
           --   F  the policy is valid on the delivery date and the cover is
           --      enough (the swap has to be stored and audited)
           --   G  the policy EXPIRED before the delivery date (the swap has to
           --      be refused) - the cover is big enough, so only the expiry
           --      refuses the swap
           --   H  the policy is valid but the cover is BELOW the cargo value of
           --      the load (the swap has to be refused)
           ('f0000000-0000-4000-8000-000000000708', 'b0000000-0000-4000-8000-000000000001',
            'TEST-LOCK-F', 'GIT-LOCK-F', 'Test Insurer', 1000000.00, current_date + 3650, current_date + 900),
           ('f0000000-0000-4000-8000-000000000709', 'b0000000-0000-4000-8000-000000000001',
            'TEST-LOCK-G', 'GIT-LOCK-G', 'Test Insurer', 1000000.00, current_date - 10, current_date + 900),
           ('f0000000-0000-4000-8000-000000000710', 'b0000000-0000-4000-8000-000000000001',
            'TEST-LOCK-H', 'GIT-LOCK-H', 'Test Insurer', 1000.00, current_date + 3650, current_date + 900)
    on conflict (id) do nothing;$s$);

  perform tap.p3_try($s$
    insert into public.loads (id, kind, customer_id, load_value_zar, notes)
    values ('10000000-0000-4000-8000-000000000701', 'ML', 'c0000000-0000-4000-8000-000000000001',
            1000.00, 't18 p3-06 active load'),
           ('10000000-0000-4000-8000-000000000702', 'ML', 'c0000000-0000-4000-8000-000000000001',
            400000.00, 't18 p3-06 delivered ml'),
           ('10000000-0000-4000-8000-000000000703', 'LC', 'c0000000-0000-4000-8000-000000000001',
            400000.00, 't18 p3-06 git load'),
           ('10000000-0000-4000-8000-000000000704', 'LC', 'c0000000-0000-4000-8000-000000000001',
            400000.00, 't18 p3-06 expiry load'),
           ('10000000-0000-4000-8000-000000000705', 'LC', 'c0000000-0000-4000-8000-000000000001',
            400000.00, 't18 p3-06 override load'),
           ('10000000-0000-4000-8000-000000000706', 'LC', 'c0000000-0000-4000-8000-000000000001',
            1000.00, 't18 p3-06 financials load'),
           ('10000000-0000-4000-8000-000000000707', 'LC', 'c0000000-0000-4000-8000-000000000001',
            400000.00, 't18 p3-06 override of another load')
    on conflict (id) do nothing;$s$);

  perform tap.p3_try($s$
    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date, status)
    values ('20000000-0000-4000-8000-000000000701', '10000000-0000-4000-8000-000000000701', 1,
            'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000701',
            current_date + 10, 'planned'),
           ('20000000-0000-4000-8000-000000000710', '10000000-0000-4000-8000-000000000701', 2,
            'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000701',
            current_date + 11, 'planned'),
           ('20000000-0000-4000-8000-000000000702', '10000000-0000-4000-8000-000000000702', 1,
            'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000702',
            current_date + 10, 'planned'),
           ('20000000-0000-4000-8000-000000000703', '10000000-0000-4000-8000-000000000702', 2,
            'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000702',
            current_date + 11, 'planned'),
           ('20000000-0000-4000-8000-000000000704', '10000000-0000-4000-8000-000000000703', 1,
            'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000703',
            current_date + 10, 'planned'),
           ('20000000-0000-4000-8000-000000000705', '10000000-0000-4000-8000-000000000704', 1,
            'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000704',
            current_date - 10, 'planned'),
           ('20000000-0000-4000-8000-000000000706', '10000000-0000-4000-8000-000000000705', 1,
            'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000705',
            current_date + 10, 'planned'),
           ('20000000-0000-4000-8000-000000000707', '10000000-0000-4000-8000-000000000706', 1,
            'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000702',
            current_date + 10, 'planned'),
           -- the leg of the load of the override of ANOTHER load (P3-06y)
           ('20000000-0000-4000-8000-000000000711', '10000000-0000-4000-8000-000000000707', 1,
            'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000705',
            current_date + 10, 'planned')
    on conflict (id) do nothing;$s$);

  -- the ACTIVE load: two legs, both complete, then the load goes active
  perform tap.p3_try($s$
    update public.loads set status = 'active'
     where id = '10000000-0000-4000-8000-000000000701';$s$);

  -- the legs of the ACTIVE load are closed one by one (a leg may be delivered
  -- while its load is still active - the lock starts the moment the status of
  -- the leg is in private.locked_statuses())
  perform tap.p3_try($s$
    update public.legs set status = 'delivered'
     where id in ('20000000-0000-4000-8000-000000000701',
                  '20000000-0000-4000-8000-000000000710');$s$);

  -- the delivered ML load: the load is closed and the legs go with it
  perform tap.p3_try($s$
    update public.loads set status = 'delivered'
     where id = '10000000-0000-4000-8000-000000000702';$s$);

  -- the three delivered loads of the GIT tests
  perform tap.p3_try($s$
    update public.loads set status = 'delivered'
     where id in ('10000000-0000-4000-8000-000000000703',
                  '10000000-0000-4000-8000-000000000704',
                  '10000000-0000-4000-8000-000000000705',
                  '10000000-0000-4000-8000-000000000706',
                  '10000000-0000-4000-8000-000000000707');$s$);

  -- the financial row of a delivered leg
  perform tap.p3_try($s$
    insert into public.leg_financials
      (leg_id, customer_rate_share, customer_currency, transporter_cost, cost_currency,
       usd_zar_rate, rate_date, rate_source, entered_by)
    values ('20000000-0000-4000-8000-000000000707', 1000.00, 'ZAR', 500.00, 'ZAR',
            null, null, null, 'a0000000-0000-4000-8000-000000000003')
    on conflict (leg_id) do nothing;$s$);
end
$$;

-- ===========================================================================
-- P3-06a: the LEG lock - a delivered leg may not be updated, deleted or
--          reopened by finance, administration, operations or hermes
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_uids  uuid[] := array[
      'a0000000-0000-4000-8000-000000000001'::uuid,   -- finance
      'a0000000-0000-4000-8000-000000000002'::uuid,   -- administration
      'a0000000-0000-4000-8000-000000000003'::uuid,   -- operations
      'a0000000-0000-4000-8000-000000000006'::uuid];  -- hermes
    v_names text[] := array['finance','administration','operations','hermes'];
    v_date  date;
    i       int;
  begin
    for i in 1 .. 4 loop
      perform tap.p3_run(v_uids[i],
        'update public.legs set delivery_date = current_date + 21
          where id = ''20000000-0000-4000-8000-000000000701''');

      select delivery_date into v_date
        from public.legs
       where id = '20000000-0000-4000-8000-000000000701';

      if v_date is distinct from current_date + 10 then
        raise exception 'the role % changed the delivery date of a delivered leg (it is % now)',
          v_names[i], v_date;
      end if;
    end loop;
  end $$;

  select true;$sql$,
  'P3-06a: a delivered leg is not updated by finance, administration, operations or hermes');

-- ---------------------------------------------------------------------------
-- P3-06b: the status of a delivered leg may not be changed (no reopen of a leg)
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_uids  uuid[] := array[
      'a0000000-0000-4000-8000-000000000001'::uuid,
      'a0000000-0000-4000-8000-000000000002'::uuid,
      'a0000000-0000-4000-8000-000000000003'::uuid,
      'a0000000-0000-4000-8000-000000000006'::uuid];
    v_names text[] := array['finance','administration','operations','hermes'];
    v_stat  text;
    i       int;
  begin
    for i in 1 .. 4 loop
      perform tap.p3_run(v_uids[i],
        'update public.legs set status = ''active''
          where id = ''20000000-0000-4000-8000-000000000701''');

      select status into v_stat
        from public.legs
       where id = '20000000-0000-4000-8000-000000000701';

      if v_stat is distinct from 'delivered' then
        raise exception 'the role % changed the status of a delivered leg (it is % now)',
          v_names[i], v_stat;
      end if;
    end loop;
  end $$;

  select true;$sql$,
  'P3-06b: the status of a delivered leg may not be changed (the leg stays delivered)');

-- ---------------------------------------------------------------------------
-- P3-06c: a delivered leg may not be DELETED by anybody
--
-- The app roles have no DELETE privilege on the legs at all - that part holds
-- today - but the owner of the table may delete a row, and the lock is a
-- trigger: it has to hold for the owner too.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_uids  uuid[] := array[
      'a0000000-0000-4000-8000-000000000001'::uuid,
      'a0000000-0000-4000-8000-000000000002'::uuid,
      'a0000000-0000-4000-8000-000000000003'::uuid,
      'a0000000-0000-4000-8000-000000000004'::uuid,
      'a0000000-0000-4000-8000-000000000006'::uuid];
    v_names text[] := array['finance','administration','operations','management','hermes'];
    v_n     bigint;
    i       int;
  begin
    for i in 1 .. 5 loop
      perform tap.p3_run(v_uids[i],
        'delete from public.legs where id = ''20000000-0000-4000-8000-000000000701''');

      select count(*) into v_n
        from public.legs
       where id = '20000000-0000-4000-8000-000000000701';

      if v_n <> 1 then
        raise exception 'the role % deleted a delivered leg', v_names[i];
      end if;
    end loop;
  end $$;

  select true;$sql$,
  'P3-06c: a delivered leg is not deleted by any role (the leg is still there)');

-- ---------------------------------------------------------------------------
-- P3-06d: the owner of the table may not update a delivered leg either
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_date date;
  begin
    perform tap.p3_try('update public.legs set delivery_date = current_date + 22
                         where id = ''20000000-0000-4000-8000-000000000710''');

    select delivery_date into v_date
      from public.legs
     where id = '20000000-0000-4000-8000-000000000710';

    if v_date is distinct from current_date + 11 then
      raise exception 'the owner of the table changed a delivered leg (the date is % now)', v_date;
    end if;
  end $$;

  select true;$sql$,
  'P3-06d: the lock of a delivered leg holds for the owner of the table as well');

-- ===========================================================================
-- P3-06e: CLOSING A LOAD - all of its legs go to `delivered` in the same
--          statement and every leg gets the snapshot of the delivery date
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_planned bigint;
    v_delivered bigint;
  begin
    select count(*) filter (where status = 'delivered'),
           count(*) filter (where status <> 'delivered')
      into v_delivered, v_planned
      from public.legs
     where load_id = '10000000-0000-4000-8000-000000000702';

    if v_delivered <> 2 or v_planned <> 0 then
      raise exception 'closing the load did not deliver its legs (% delivered, % not delivered)',
        v_delivered, v_planned;
    end if;
  end $$;

  select true;$sql$,
  'P3-06e: closing a load delivers all of its legs in the same statement');

-- ---------------------------------------------------------------------------
-- P3-06f: every leg of the closed load carries the snapshot of the GIT
--          policy, the cover and the expiry of its vehicle
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_pol text;
    v_cov numeric;
    v_exp date;
  begin
    select git_snapshot_policy_number, git_snapshot_cover_limit_zar, git_snapshot_expiry
      into v_pol, v_cov, v_exp
      from public.legs
     where id = '20000000-0000-4000-8000-000000000702';

    if v_pol is distinct from 'GIT-LOCK-B'
       or v_cov is distinct from 500000.00
       or v_exp is distinct from current_date + 3650 then
      raise exception 'the snapshot of the leg is (%, %, %) - it has to be (GIT-LOCK-B, 500000.00, %)',
        v_pol, v_cov, v_exp, current_date + 3650;
    end if;
  end $$;

  select true;$sql$,
  'P3-06f: the leg of the closed load carries the snapshot of its vehicle (policy, cover, expiry)');

-- ---------------------------------------------------------------------------
-- P3-06g: the delivered load and its legs are locked for the office roles
--          that may not edit them
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_uids  uuid[] := array[
      'a0000000-0000-4000-8000-000000000001'::uuid,   -- finance
      'a0000000-0000-4000-8000-000000000002'::uuid,   -- administration
      'a0000000-0000-4000-8000-000000000003'::uuid];  -- operations
    v_names text[] := array['finance','administration','operations'];
    v_val   numeric;
    i       int;
  begin
    for i in 1 .. 3 loop
      perform tap.p3_run(v_uids[i],
        'update public.loads set load_value_zar = 450000.00
          where id = ''10000000-0000-4000-8000-000000000702''');

      select load_value_zar into v_val
        from public.loads
       where id = '10000000-0000-4000-8000-000000000702';

      if v_val is distinct from 400000.00 then
        raise exception 'the role % changed the value of a delivered load (it is % now)',
          v_names[i], v_val;
      end if;
    end loop;
  end $$;

  select true;$sql$,
  'P3-06g: the value of a delivered load is not changed by finance, administration or operations');

-- ---------------------------------------------------------------------------
-- P3-06h: a delivered load may not be REOPENED by anybody, management included
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_uids  uuid[] := array[
      'a0000000-0000-4000-8000-000000000001'::uuid,
      'a0000000-0000-4000-8000-000000000002'::uuid,
      'a0000000-0000-4000-8000-000000000003'::uuid,
      'a0000000-0000-4000-8000-000000000004'::uuid,
      'a0000000-0000-4000-8000-000000000006'::uuid];
    v_names text[] := array['finance','administration','operations','management','hermes'];
    v_stat  text;
    i       int;
  begin
    for i in 1 .. 5 loop
      perform tap.p3_run(v_uids[i],
        'update public.loads set status = ''active''
          where id = ''10000000-0000-4000-8000-000000000703''');

      select status into v_stat
        from public.loads
       where id = '10000000-0000-4000-8000-000000000703';

      if v_stat is distinct from 'delivered' then
        raise exception 'the role % reopened a delivered load (it is % now)', v_names[i], v_stat;
      end if;
    end loop;
  end $$;

  select true;$sql$,
  'P3-06h: a delivered load is not reopened by any role (the load stays delivered)');

-- ---------------------------------------------------------------------------
-- P3-06i: a delivered load may not be DELETED (the loads are cancelled, not
--          deleted - that rule holds today) and the row is still there
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_uids  uuid[] := array[
      'a0000000-0000-4000-8000-000000000001'::uuid,
      'a0000000-0000-4000-8000-000000000002'::uuid,
      'a0000000-0000-4000-8000-000000000003'::uuid,
      'a0000000-0000-4000-8000-000000000004'::uuid,
      'a0000000-0000-4000-8000-000000000006'::uuid];
    v_names text[] := array['finance','administration','operations','management','hermes'];
    v_n     bigint;
    i       int;
  begin
    for i in 1 .. 5 loop
      perform tap.p3_run(v_uids[i],
        'delete from public.loads where id = ''10000000-0000-4000-8000-000000000703''');

      select count(*) into v_n
        from public.loads
       where id = '10000000-0000-4000-8000-000000000703';

      if v_n <> 1 then
        raise exception 'the role % deleted a delivered load', v_names[i];
      end if;
    end loop;
  end $$;

  select true;$sql$,
  'P3-06i: a delivered load is not deleted by any role (the load is still there)');

-- ---------------------------------------------------------------------------
-- P3-06j: NO new leg may be inserted into a delivered load - by ANY role,
--          management included (Tommy's reading of "no new legs")
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_uids  uuid[] := array[
      'a0000000-0000-4000-8000-000000000001'::uuid,
      'a0000000-0000-4000-8000-000000000002'::uuid,
      'a0000000-0000-4000-8000-000000000003'::uuid,
      'a0000000-0000-4000-8000-000000000004'::uuid,
      'a0000000-0000-4000-8000-000000000006'::uuid];
    v_names text[] := array['finance','administration','operations','management','hermes'];
    v_n     bigint;
    i       int;
  begin
    for i in 1 .. 5 loop
      perform tap.p3_run(v_uids[i],
        'insert into public.legs (load_id, seq, transporter_id, vehicle_id, delivery_date)
         values (''10000000-0000-4000-8000-000000000702'', 3,
                 ''b0000000-0000-4000-8000-000000000001'',
                 ''f0000000-0000-4000-8000-000000000702'', current_date + 12)');

      select count(*) into v_n
        from public.legs
       where load_id = '10000000-0000-4000-8000-000000000702';

      if v_n <> 2 then
        raise exception 'the role % added a leg to a delivered load (% legs now)',
          v_names[i], v_n;
      end if;
    end loop;
  end $$;

  select true;$sql$,
  'P3-06j: no leg is added to a delivered load by any role (management included)');

-- ===========================================================================
-- P3-06k: MANAGEMENT may edit a delivered load WITH a reason (the switch is
--          on by default): the edit is stored, the reason is stored NULL
--          afterwards and the audit_log carries the edit
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_val numeric;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'update public.loads
          set load_value_zar = 399000.00,
              edit_reason = ''Corrected the cargo value after the delivery''
        where id = ''10000000-0000-4000-8000-000000000703''');

    select load_value_zar into v_val
      from public.loads
     where id = '10000000-0000-4000-8000-000000000703';

    if v_err is not null then
      raise exception 'the edit of management with a reason was refused: %', v_err;
    end if;
    if v_val is distinct from 399000.00 then
      raise exception 'the edit of management was not stored (the value is % now)', v_val;
    end if;
  end $$;

  select true;$sql$,
  'P3-06k: management may edit a delivered load with a reason (the edit is stored)');

-- ---------------------------------------------------------------------------
-- P3-06l: the reason is write only - it is stored NULL, so every edit needs a
--          fresh reason
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_reason text;
  begin
    select edit_reason into v_reason
      from public.loads
     where id = '10000000-0000-4000-8000-000000000703';

    if v_reason is not null then
      raise exception 'the reason was stored as % - it has to be stored NULL', v_reason;
    end if;
  end $$;

  select true;$sql$,
  'P3-06l: the reason of a management edit is stored NULL (every edit needs a fresh reason)');

-- ---------------------------------------------------------------------------
-- P3-06m: the audit_log carries the edit: the action `delivered_edit`, the
--          actor, the role, the old and the new value and the reason
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_n     bigint;
    v_actor uuid;
    v_role  text;
    v_old   text;
    v_new   text;
    v_reason text;
  begin
    select count(*) into v_n
      from public.audit_log
     where action = 'delivered_edit'
       and table_name = 'loads'
       and record_id = '10000000-0000-4000-8000-000000000703';

    if v_n <> 1 then
      raise exception 'there are % audit rows with the action delivered_edit (there has to be 1)', v_n;
    end if;

    select actor, actor_role,
           old_data ->> 'load_value_zar', new_data ->> 'load_value_zar',
           new_data ->> 'edit_reason'
      into v_actor, v_role, v_old, v_new, v_reason
      from public.audit_log
     where action = 'delivered_edit'
       and table_name = 'loads'
       and record_id = '10000000-0000-4000-8000-000000000703'
     limit 1;
    if v_actor is distinct from 'a0000000-0000-4000-8000-000000000004'::uuid then
      raise exception 'the actor of the audit row is %', v_actor;
    end if;
    if v_role is distinct from 'management' then
      raise exception 'the role of the audit row is %', v_role;
    end if;
    if v_old is distinct from '400000.00' or v_new is distinct from '399000.00' then
      raise exception 'the audit row carries the old value % and the new value %', v_old, v_new;
    end if;
    if v_reason is distinct from 'Corrected the cargo value after the delivery' then
      raise exception 'the audit row carries the reason %', v_reason;
    end if;
  end $$;

  select true;$sql$,
  'P3-06m: the audit row of a management edit carries the actor, the role, the old and the new value and the reason');

-- ===========================================================================
-- P3-06n: an edit of management WITHOUT a reason is refused and the row stays
--          as it was - null, empty, whitespace and invisible characters only
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_reasons text[] := array[
      null,
      '',
      '   ',
      E' \t\u00a0\u200b\ufeff'];
    v_names   text[] := array['null','empty','whitespace','invisible'];
    v_err     text;
    v_val     numeric;
    v_before  numeric;
    i         int;
  begin
    select load_value_zar into v_before
      from public.loads
     where id = '10000000-0000-4000-8000-000000000703';

    for i in 1 .. 4 loop
      v_val := null;
      v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
        'update public.loads
            set load_value_zar = 398000.00,
                edit_reason = ' ||
        case when v_reasons[i] is null then 'null' else quote_literal(v_reasons[i]) end ||
        ' where id = ''10000000-0000-4000-8000-000000000703''');

      select load_value_zar into v_val
        from public.loads
       where id = '10000000-0000-4000-8000-000000000703';

      if v_val is distinct from v_before then
        raise exception 'the edit with the reason "%" was stored (the value is % now)',
          v_names[i], v_val;
      end if;
      if v_err is null or not tap.p3_refused(v_err) then
        raise exception 'the edit with the reason "%" was not refused by the rule: %',
          v_names[i], coalesce(v_err, 'no error');
      end if;
    end loop;
  end $$;

  select true;$sql$,
  'P3-06n: an edit of management without a real reason is refused and the row stays as it was');

-- ===========================================================================
-- P3-06o: the GIT check of a management edit runs against the cover of the
--          DELIVERY DATE: a raise above that cover is refused
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_val numeric;
    v_before numeric;
  begin
    select load_value_zar into v_before
      from public.loads
     where id = '10000000-0000-4000-8000-000000000703';

    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'update public.loads
          set load_value_zar = 600000.00,
              edit_reason = ''Raised the cargo value after the delivery''
        where id = ''10000000-0000-4000-8000-000000000703''');

    select load_value_zar into v_val
      from public.loads
     where id = '10000000-0000-4000-8000-000000000703';

    if v_val is distinct from v_before then
      raise exception 'the raise above the cover was stored (the value is % now)', v_val;
    end if;
    if v_err is null or not tap.p3_refused(v_err) then
      raise exception 'the raise above the cover was not refused: %', coalesce(v_err, 'no error');
    end if;
  end $$;

  select true;$sql$,
  'P3-06o: a management edit above the cover of the delivery date is refused (no override)');

-- ===========================================================================
-- P3-06p: the same edit with a public.git_overrides row for that leg succeeds
--          and is logged
--
-- The override NAMES the leg it belongs to (private.git_check_leg): the load
-- of this assertion has ONE leg, the leg 20000000-...-0706, and the override
-- is created for THAT leg.
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_val numeric;
    v_n   bigint;
  begin
    -- the override of management for the leg of the load
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'insert into public.git_overrides (leg_id, reason, granted_value_zar)
       values (''20000000-0000-4000-8000-000000000706'',
               ''Management accepts the cargo value above the cover for this delivery'',
               600000.00)');

    if v_err is not null then
      raise exception 'the override of management was refused: %', v_err;
    end if;

    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'update public.loads
          set load_value_zar = 600000.00,
              edit_reason = ''Raised the cargo value after the delivery''
        where id = ''10000000-0000-4000-8000-000000000705''');

    select load_value_zar into v_val
      from public.loads
     where id = '10000000-0000-4000-8000-000000000705';

    if v_err is not null then
      raise exception 'the edit with the override was refused: %', v_err;
    end if;
    if v_val is distinct from 600000.00 then
      raise exception 'the edit with the override was not stored (the value is % now)', v_val;
    end if;

    select count(*) into v_n
      from public.audit_log
     where action = 'delivered_edit'
       and table_name = 'loads'
       and record_id = '10000000-0000-4000-8000-000000000705';

    if v_n <> 1 then
      raise exception 'there are % audit rows with the action delivered_edit (there has to be 1)', v_n;
    end if;
  end $$;

  select true;$sql$,
  'P3-06p: the same edit with a git_overrides row for the leg succeeds and is logged');

-- ===========================================================================
-- P3-06y: an override of a leg of ANOTHER load of the SAME transporter does
--          NOT let the edit of a load through
--
-- The override names the leg it belongs to, so it bypasses THAT leg only: the
-- cargo value edit of a load is judged LEG BY LEG, and the leg of the load
-- that is edited has to carry the override itself.  An override of a leg of
-- another load of the same transporter carries nothing - the edit is refused
-- and the value stays as it was.
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_val numeric;
    v_before numeric;
  begin
    select load_value_zar into v_before
      from public.loads
     where id = '10000000-0000-4000-8000-000000000707';

    -- the override of management for a leg of ANOTHER load of the SAME
    -- transporter (the leg 20000000-...-0702 of the delivered ML load)
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'insert into public.git_overrides (leg_id, reason)
       values (''20000000-0000-4000-8000-000000000702'',
               ''Management accepts the cargo value above the cover for this delivery'')');

    if v_err is not null then
      raise exception 'the override of management was refused: %', v_err;
    end if;

    -- the edit of the load of the leg 20000000-...-0711 - it carries NO
    -- override of its own
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'update public.loads
          set load_value_zar = 600000.00,
              edit_reason = ''Raised the cargo value after the delivery''
        where id = ''10000000-0000-4000-8000-000000000707''');

    select load_value_zar into v_val
      from public.loads
     where id = '10000000-0000-4000-8000-000000000707';

    if v_val is distinct from v_before then
      raise exception 'the raise above the cover was stored with the override of another load (the value is % now)', v_val;
    end if;
    if v_err is null or not tap.p3_refused(v_err) then
      raise exception 'the raise above the cover was not refused: %', coalesce(v_err, 'no error');
    end if;
  end $$;

  select true;$sql$,
  'P3-06y: an override of a leg of another load of the same transporter does not let the edit through (the value is unchanged)');

-- ===========================================================================
-- P3-06q: the check uses the cover of the DELIVERY DATE and not the cover of
--          today: a downward correction after the policy has expired succeeds
--          for management with a reason
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_val numeric;
    v_exp date;
  begin
    -- the policy of the vehicle expires - a closed leg is not re-checked, so
    -- the renewal (here: the expiry) is stored
    perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'update public.transporter_vehicles set git_expiry = current_date - 30
        where id = ''f0000000-0000-4000-8000-000000000704''');

    select git_expiry into v_exp
      from public.transporter_vehicles
     where id = 'f0000000-0000-4000-8000-000000000704';

    if v_exp is distinct from current_date - 30 then
      raise exception 'the expiry of the policy was not changed (it is % now)', v_exp;
    end if;

    -- the correction of the value, by management, with a reason: the snapshot
    -- of the delivery date is still valid, so the correction is stored
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'update public.loads
          set load_value_zar = 390000.00,
              edit_reason = ''Corrected the cargo value after the delivery''
        where id = ''10000000-0000-4000-8000-000000000704''');

    select load_value_zar into v_val
      from public.loads
     where id = '10000000-0000-4000-8000-000000000704';

    if v_err is not null then
      raise exception 'the correction of the value was refused: %', v_err;
    end if;
    if v_val is distinct from 390000.00 then
      raise exception 'the correction of the value was not stored (the value is % now)', v_val;
    end if;
  end $$;

  select true;$sql$,
  'P3-06q: a downward correction after the policy expired succeeds for management with a reason');

-- ===========================================================================
-- P3-06r: the SWITCH - with the switch off management is refused as well,
--          and with the switch on again it may edit
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_val numeric;
    v_before numeric;
  begin
    select load_value_zar into v_before
      from public.loads
     where id = '10000000-0000-4000-8000-000000000703';

    -- the switch off
    perform tap.p3_try('update private.app_settings set value = false
                         where key = ''management_can_edit_delivered''');

    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'update public.loads
          set load_value_zar = 398500.00,
              edit_reason = ''Corrected the cargo value after the delivery''
        where id = ''10000000-0000-4000-8000-000000000703''');

    select load_value_zar into v_val
      from public.loads
     where id = '10000000-0000-4000-8000-000000000703';

    if v_val is distinct from v_before then
      raise exception 'the edit of management was stored while the switch was off (the value is % now)', v_val;
    end if;
    if v_err is null or not tap.p3_refused(v_err) then
      raise exception 'the edit of management was not refused while the switch was off: %',
        coalesce(v_err, 'no error');
    end if;

    -- the switch on again - the change is inside the transaction of this file
    perform tap.p3_try('update private.app_settings set value = true
                         where key = ''management_can_edit_delivered''');

    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'update public.loads
          set load_value_zar = 398500.00,
              edit_reason = ''Corrected the cargo value after the delivery''
        where id = ''10000000-0000-4000-8000-000000000703''');

    select load_value_zar into v_val
      from public.loads
     where id = '10000000-0000-4000-8000-000000000703';

    if v_err is not null then
      raise exception 'the edit of management was refused after the switch was turned on again: %', v_err;
    end if;
    if v_val is distinct from 398500.00 then
      raise exception 'the edit of management was not stored after the switch was turned on again (the value is % now)',
        v_val;
    end if;
  end $$;

  select true;$sql$,
  'P3-06r: with the switch off management is refused and with the switch on again it may edit');

-- ===========================================================================
-- P3-06s: HERMES reaches NO delivered load and NO delivered leg - with the
--          switch on and with the switch off
--
-- WHY HERMES SEES NO ERROR: the row level security of the platform gives
-- hermes no UPDATE reach on the loads and on the legs - the policy
-- loads_update and the policy legs_update name operations and management only,
-- and PR3 adds NO policy for hermes: the reach of hermes is NOT widened, not
-- even for a refusal that a trigger could carry.  An UPDATE of hermes
-- therefore changes no row and raises no error - THE REFUSAL IS THE ROW THAT
-- DOES NOT CHANGE.
--
-- The assertion counts the rows that hermes changed: it has to be 0 - with the
-- switch on and with the switch off - and the stored rows have to be as they
-- were.
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_res    text;
    v_val    numeric;
    v_date   date;
    v_before numeric;
  begin
    select load_value_zar into v_before
      from public.loads
     where id = '10000000-0000-4000-8000-000000000703';

    -- the switch is on (P3-06r left it on)
    v_res := tap.p3_count('a0000000-0000-4000-8000-000000000006'::uuid, $q$
      with u as (
        update public.loads
           set load_value_zar = 397000.00,
               edit_reason = 'Hermes tried to edit a delivered load'
         where id = '10000000-0000-4000-8000-000000000703'
        returning 1)
      select count(*) from u$q$);

    if v_res is null or v_res not like 'ok:%' then
      raise exception 'hermes saw an error on the delivered load: %', coalesce(v_res, 'nothing');
    end if;
    if v_res <> 'ok:0' then
      raise exception 'hermes changed % rows of the delivered load (it has to be 0)', substr(v_res, 4);
    end if;

    v_res := tap.p3_count('a0000000-0000-4000-8000-000000000006'::uuid, $q$
      with u as (
        update public.legs
           set delivery_date = current_date + 21
         where id = '20000000-0000-4000-8000-000000000701'
        returning 1)
      select count(*) from u$q$);

    if v_res is null or v_res not like 'ok:%' then
      raise exception 'hermes saw an error on the delivered leg: %', coalesce(v_res, 'nothing');
    end if;
    if v_res <> 'ok:0' then
      raise exception 'hermes changed % rows of the delivered leg (it has to be 0)', substr(v_res, 4);
    end if;

    -- and with the switch off as well
    perform tap.p3_try('update private.app_settings set value = false
                         where key = ''management_can_edit_delivered''');

    v_res := tap.p3_count('a0000000-0000-4000-8000-000000000006'::uuid, $q$
      with u as (
        update public.loads
           set load_value_zar = 396000.00,
               edit_reason = 'Hermes tried to edit a delivered load'
         where id = '10000000-0000-4000-8000-000000000703'
        returning 1)
      select count(*) from u$q$);

    if v_res is null or v_res not like 'ok:%' then
      raise exception 'hermes saw an error on the delivered load with the switch off: %',
        coalesce(v_res, 'nothing');
    end if;
    if v_res <> 'ok:0' then
      raise exception 'hermes changed % rows of the delivered load with the switch off (it has to be 0)',
        substr(v_res, 4);
    end if;

    v_res := tap.p3_count('a0000000-0000-4000-8000-000000000006'::uuid, $q$
      with u as (
        update public.legs
           set delivery_date = current_date + 22
         where id = '20000000-0000-4000-8000-000000000701'
        returning 1)
      select count(*) from u$q$);

    if v_res is null or v_res not like 'ok:%' then
      raise exception 'hermes saw an error on the delivered leg with the switch off: %',
        coalesce(v_res, 'nothing');
    end if;
    if v_res <> 'ok:0' then
      raise exception 'hermes changed % rows of the delivered leg with the switch off (it has to be 0)',
        substr(v_res, 4);
    end if;

    -- the switch on again for the assertions that follow
    perform tap.p3_try('update private.app_settings set value = true
                         where key = ''management_can_edit_delivered''');

    -- the stored rows are as they were
    select load_value_zar into v_val
      from public.loads
     where id = '10000000-0000-4000-8000-000000000703';

    if v_val is distinct from v_before then
      raise exception 'hermes changed a delivered load (the value is % now)', v_val;
    end if;

    select delivery_date into v_date
      from public.legs
     where id = '20000000-0000-4000-8000-000000000701';

    if v_date is distinct from current_date + 10 then
      raise exception 'hermes changed a delivered leg (the date is % now)', v_date;
    end if;
  end $$;

  select true;$sql$,
  'P3-06s: hermes changes no row of a delivered load or of a delivered leg with the switch on and with the switch off');

-- ===========================================================================
-- P3-06t: the RENEWAL of the policy of a vehicle whose legs are closed
--          succeeds - a closed leg is not re-checked
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_pol text;
    v_cov numeric;
    v_exp date;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'update public.transporter_vehicles
          set git_policy_number = ''GIT-LOCK-D-NEW'',
              git_cover_limit_zar = 300000.00,
              git_expiry = current_date + 4000
        where id = ''f0000000-0000-4000-8000-000000000704''');

    if v_err is not null then
      raise exception 'the renewal of the policy was refused: %', v_err;
    end if;

    select git_policy_number, git_cover_limit_zar, git_expiry
      into v_pol, v_cov, v_exp
      from public.transporter_vehicles
     where id = 'f0000000-0000-4000-8000-000000000704';

    if v_pol is distinct from 'GIT-LOCK-D-NEW'
       or v_cov is distinct from 300000.00
       or v_exp is distinct from current_date + 4000 then
      raise exception 'the renewal was not stored: (%, %, %)', v_pol, v_cov, v_exp;
    end if;
  end $$;

  select true;$sql$,
  'P3-06t: the renewal of the policy of a vehicle with closed legs succeeds (the closed legs are not re-checked)');

-- ===========================================================================
-- P3-06u: the leg_financials of a delivered leg stay editable by the roles
--          that may edit them today (finance, management and the operations
--          user that entered them)
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_uids  uuid[] := array[
      'a0000000-0000-4000-8000-000000000001'::uuid,   -- finance
      'a0000000-0000-4000-8000-000000000004'::uuid,   -- management
      'a0000000-0000-4000-8000-000000000003'::uuid];  -- operations (the entered_by)
    v_names text[] := array['finance','management','operations'];
    v_cost  numeric;
    i       int;
  begin
    for i in 1 .. 3 loop
      perform tap.p3_run(v_uids[i],
        'update public.leg_financials set transporter_cost = 600.00
          where leg_id = ''20000000-0000-4000-8000-000000000707''');

      select transporter_cost into v_cost
        from public.leg_financials
       where leg_id = '20000000-0000-4000-8000-000000000707';

      if v_cost is distinct from 600.00 then
        raise exception 'the role % did not edit the leg_financials of a delivered leg (the cost is % now)',
          v_names[i], v_cost;
      end if;
    end loop;
  end $$;

  select true;$sql$,
  'P3-06u: the leg_financials of a delivered leg stay editable by finance, management and operations');

-- ===========================================================================
-- P3-06v: the CATALOG - private.locked_statuses() is '{delivered,cancelled}'
--          and the switch row exists and is true by default
--
--          changed by Herman's cancelled-lock decision, 22 Nov 12:56 SAST
--
--          The ONE list of the locked statuses carries the CANCELLED status as
--          well: a cancelled load is finished history, exactly like a
--          delivered one, so it is locked too.  The list is still ONE list and
--          every lock, close and edit path reads it.
-- ===========================================================================
select tap.is_true($sql$
  select private.locked_statuses() = '{delivered,cancelled}'::text[];$sql$,
  'P3-06v: private.locked_statuses() is {delivered,cancelled}');

select tap.is_true($sql$
  select (select count(*)
            from private.app_settings
           where key = 'management_can_edit_delivered'
             and value = true) = 1;$sql$,
  'P3-06v2:  the row management_can_edit_delivered exists and is true by default');

-- ---------------------------------------------------------------------------
-- P3-06w: the app roles can neither READ nor CHANGE private.app_settings
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_uids  uuid[] := array[
      'a0000000-0000-4000-8000-000000000001'::uuid,
      'a0000000-0000-4000-8000-000000000002'::uuid,
      'a0000000-0000-4000-8000-000000000003'::uuid,
      'a0000000-0000-4000-8000-000000000004'::uuid,
      'a0000000-0000-4000-8000-000000000006'::uuid];
    v_names text[] := array['finance','administration','operations','management','hermes'];
    v_err   text;
    i       int;
  begin
    if to_regclass('private.app_settings') is null then
      raise exception 'the table private.app_settings does not exist';
    end if;

    for i in 1 .. 5 loop
      v_err := tap.p3_run(v_uids[i], 'select count(*) from private.app_settings');
      if v_err is null then
        raise exception 'the role % could read private.app_settings', v_names[i];
      end if;

      v_err := tap.p3_run(v_uids[i],
        'update private.app_settings set value = false
          where key = ''management_can_edit_delivered''');
      if v_err is null then
        raise exception 'the role % could change private.app_settings', v_names[i];
      end if;
    end loop;
  end $$;

  select true;$sql$,
  'P3-06w: no app role can read or change private.app_settings');

-- ===========================================================================
-- P3-06x: MANAGEMENT may change the VEHICLE of a delivered leg - but only to
--          a vehicle whose CURRENT policy is valid ON THE DELIVERY DATE and
--          whose cover is enough for the cargo value of the load:
--            * a vehicle whose policy EXPIRED before the delivery date is
--              REFUSED (no override, the leg keeps its vehicle);
--            * a vehicle whose cover is BELOW the cargo value is REFUSED (no
--              override, the leg keeps its vehicle);
--            * a vehicle whose policy is valid on the delivery date and whose
--              cover is enough is STORED and AUDITED (the action
--              delivered_edit carries the actor, the role and the reason).
--
-- THE LEG OF THIS FIXTURE: the leg 20000000-...-0711 (of the load
-- 10000000-...-0707).  The leg 20000000-...-0706 can not be used here: it
-- carries the override of P3-06p, and an override bypasses the GIT check of
-- ITS OWN leg (private.git_check_leg) - the swap of a leg with an override
-- would be stored even to a vehicle without a valid policy.  The leg 0711
-- carries no override, so the rule of the swap is proved here.
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_err    text;
    v_veh    uuid;
    v_n      bigint;
    v_reason text;
  begin
    -- 1. the vehicle whose policy expired before the delivery date
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'update public.legs
          set vehicle_id = ''f0000000-0000-4000-8000-000000000709'',
              edit_reason = ''The vehicle of the leg was replaced''
        where id = ''20000000-0000-4000-8000-000000000711''');

    select vehicle_id into v_veh
      from public.legs
     where id = '20000000-0000-4000-8000-000000000711';

    if v_veh is distinct from 'f0000000-0000-4000-8000-000000000705'::uuid then
      raise exception 'the swap to the vehicle with the expired policy was stored (the vehicle is % now)', v_veh;
    end if;
    if v_err is null or not tap.p3_refused(v_err) then
      raise exception 'the swap to the vehicle with the expired policy was not refused by the rule: %',
        coalesce(v_err, 'no error');
    end if;

    -- 2. the vehicle whose cover is below the cargo value of the load
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'update public.legs
          set vehicle_id = ''f0000000-0000-4000-8000-000000000710'',
              edit_reason = ''The vehicle of the leg was replaced''
        where id = ''20000000-0000-4000-8000-000000000711''');

    select vehicle_id into v_veh
      from public.legs
     where id = '20000000-0000-4000-8000-000000000711';

    if v_veh is distinct from 'f0000000-0000-4000-8000-000000000705'::uuid then
      raise exception 'the swap to the vehicle with the too small cover was stored (the vehicle is % now)', v_veh;
    end if;
    if v_err is null or not tap.p3_refused(v_err) then
      raise exception 'the swap to the vehicle with the too small cover was not refused by the rule: %',
        coalesce(v_err, 'no error');
    end if;

    -- 3. the vehicle that fits: the swap is stored and audited
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'update public.legs
          set vehicle_id = ''f0000000-0000-4000-8000-000000000708'',
              edit_reason = ''The vehicle of the leg was replaced''
        where id = ''20000000-0000-4000-8000-000000000711''');

    select vehicle_id into v_veh
      from public.legs
     where id = '20000000-0000-4000-8000-000000000711';

    if v_veh is distinct from 'f0000000-0000-4000-8000-000000000708'::uuid then
      raise exception 'the swap to the vehicle that fits was not stored (the vehicle is % now)', v_veh;
    end if;
    if v_err is not null then
      raise exception 'the swap to the vehicle that fits was refused: %', v_err;
    end if;

    select count(*) into v_n
      from public.audit_log
     where action = 'delivered_edit'
       and table_name = 'legs'
       and record_id = '20000000-0000-4000-8000-000000000711';

    if v_n <> 1 then
      raise exception 'there are % audit rows with the action delivered_edit for the leg (there has to be 1)', v_n;
    end if;

    select new_data ->> 'edit_reason' into v_reason
      from public.audit_log
     where action = 'delivered_edit'
       and table_name = 'legs'
       and record_id = '20000000-0000-4000-8000-000000000711'
     limit 1;

    if v_reason is null or btrim(v_reason) = '' then
      raise exception 'the audit row of the swap carries no reason';
    end if;
  end $$;

  select true;$sql$,
  'P3-06x: management may change the vehicle of a delivered leg only to a vehicle whose current policy is valid on the delivery date and whose cover is enough (the swap is stored and audited)');

rollback;
