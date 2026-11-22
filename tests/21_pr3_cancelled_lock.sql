-- plan: 23
-- tests/21_pr3_cancelled_lock.sql
--
-- PR3 - ROUND 1 (Herman, 22 Nov 12:56 SAST): the CANCELLED LOCK and the
-- decision about the MISSING payment schedule.
--
-- Decision 1 - a cancelled load is FINISHED HISTORY, exactly like a delivered
-- one: it is locked.  The ONE list of the locked statuses grows:
--   private.locked_statuses() = '{delivered,cancelled}'
-- and every lock, close and edit path of PR3 uses that list - nothing else
-- hard-codes 'delivered' for the lock.
--
-- The rules that this file proves (the assertions about them are RED today,
-- unless the comment of the assertion says otherwise):
--
--   a) the CANCELLED LOAD is not changed by finance, administration or
--      operations - the stored row stays as it was;
--   b) the LEGS of a cancelled load are not changed by finance, administration
--      or operations - the stored rows stay as they were;
--   c) HERMES reaches no cancelled load and no cancelled leg - with the switch
--      on and with the switch off.  The RLS gives hermes no UPDATE reach, so
--      hermes sees NO error and changes no row: the refusal is the row that
--      does not change;
--   d) MANAGEMENT may edit a cancelled load with a written reason (the switch
--      is on by default): the edit is stored, `edit_reason` is stored NULL
--      afterwards and an audit_log row with the action `delivered_edit` carries
--      the actor, the role, the old and the new value and the reason;
--   e) an edit of management WITHOUT a reason is refused and the row stays as
--      it was;
--   f) a cancelled load is never REOPENED (cancelled -> active, cancelled ->
--      draft, cancelled -> delivered) and a delivered load is never moved to
--      cancelled - by anybody, management included;
--   g) NO new leg may be inserted into a cancelled load - by ANY role;
--   h) CANCELLING a load closes ALL of its open legs in the same statement:
--      they become `cancelled` and they carry the server owned snapshot of
--      their vehicle (an EMPTY snapshot when the leg has no vehicle).  A leg
--      that was already delivered stays delivered;
--   i) the GIT check of a management edit of a cancelled load runs against
--      the cover of the delivery date (the snapshot): a raise above the cover
--      is refused and a leg WITHOUT a snapshot carries NO cover - the check
--      fails closed, unless that leg has its own override;
--   j) the CATALOG: private.locked_statuses() = '{delivered,cancelled}';
--
-- Decision 2 - a MISSING payment schedule is NOT refused at the confirmation:
-- a schedule is an estimate and it may change.  The refusal of a BLANK
-- schedule (must-fix 9 of the review round 1) stays as it is.
--
-- House rules of this file (the house rules of tests/18_pr3_delivered_lock.sql):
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
--
-- The fixtures (all synthetic):
--   f0000000-...-000000000901  the truck of the cancelled loads (GIT-CANCEL-A,
--                              cover 500000, expiry +3650)
--   10000000-...-000000000901  L1 - the cancelled load of the office roles
--   10000000-...-000000000902  L2 - the cancelled load with a leg WITHOUT a
--                              vehicle
--   10000000-...-000000000903  L3 - the cancelled load of management
--   10000000-...-000000000904  L4 - the cancelled load of the GIT check
--   10000000-...-000000000905  L5 - the cancelled load whose leg has NO
--                              snapshot (the check fails closed)
--   10000000-...-000000000906  L6 - the DELIVERED load (it may not be moved
--                              to cancelled)
--   10000000-...-000000000907  L7 - the load with a delivered leg and an open
--                              leg (the cancel closes the open one only)
--   10000000-...-000000000908  L8 - the cancelled load of the delete
--   20000000-...-000000000901  the leg of L1
--   20000000-...-000000000902  the leg of L2 WITH a vehicle
--   20000000-...-000000000903  the leg of L2 WITHOUT a vehicle
--   20000000-...-000000000904  the leg of L3
--   20000000-...-000000000905  the leg of L4
--   20000000-...-000000000906  the leg of L5 WITHOUT a vehicle
--   20000000-...-000000000907  the leg of L6
--   20000000-...-000000000908  the leg of L7 that is DELIVERED
--   20000000-...-000000000909  the open leg of L7
--   20000000-...-000000000910  the leg of L8
--   b0000000-...-0000000000f1  Test Transporter Y1 (the missing schedule)
--   d0000000-...-0000000000f1  the payment schedule confirmation of Y1
begin;
\ir helpers.sql
\ir pr3_helpers.sql
\ir seed.sql

-- ---------------------------------------------------------------------------
-- the fixtures
-- ---------------------------------------------------------------------------
do $$
begin
  perform tap.p3_try($s$
    insert into public.transporter_vehicles
      (id, transporter_id, registration, git_policy_number, git_insurer,
       git_cover_limit_zar, git_expiry, driver_licence_expiry)
    values ('f0000000-0000-4000-8000-000000000901', 'b0000000-0000-4000-8000-000000000001',
            'TEST-CANCEL-A', 'GIT-CANCEL-A', 'Test Insurer', 500000.00,
            current_date + 3650, current_date + 900)
    on conflict (id) do nothing;$s$);

  perform tap.p3_try($s$
    insert into public.loads (id, kind, customer_id, load_value_zar, notes)
    values ('10000000-0000-4000-8000-000000000901', 'LC', 'c0000000-0000-4000-8000-000000000001',
            1000.00, 't21 L1'),
           ('10000000-0000-4000-8000-000000000902', 'LC', 'c0000000-0000-4000-8000-000000000001',
            1000.00, 't21 L2'),
           ('10000000-0000-4000-8000-000000000903', 'LC', 'c0000000-0000-4000-8000-000000000001',
            1000.00, 't21 L3'),
           ('10000000-0000-4000-8000-000000000904', 'LC', 'c0000000-0000-4000-8000-000000000001',
            1000.00, 't21 L4'),
           ('10000000-0000-4000-8000-000000000905', 'LC', 'c0000000-0000-4000-8000-000000000001',
            1000.00, 't21 L5'),
           ('10000000-0000-4000-8000-000000000906', 'LC', 'c0000000-0000-4000-8000-000000000001',
            1000.00, 't21 L6'),
           ('10000000-0000-4000-8000-000000000907', 'LC', 'c0000000-0000-4000-8000-000000000001',
            1000.00, 't21 L7'),
           ('10000000-0000-4000-8000-000000000908', 'LC', 'c0000000-0000-4000-8000-000000000001',
            1000.00, 't21 L8')
    on conflict (id) do nothing;$s$);

  perform tap.p3_try($s$
    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date, status)
    values ('20000000-0000-4000-8000-000000000901', '10000000-0000-4000-8000-000000000901', 1,
            'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000901',
            current_date + 10, 'planned'),
           ('20000000-0000-4000-8000-000000000902', '10000000-0000-4000-8000-000000000902', 1,
            'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000901',
            current_date + 10, 'planned'),
           ('20000000-0000-4000-8000-000000000903', '10000000-0000-4000-8000-000000000902', 2,
            'b0000000-0000-4000-8000-000000000001', null,
            current_date + 11, 'planned'),
           ('20000000-0000-4000-8000-000000000904', '10000000-0000-4000-8000-000000000903', 1,
            'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000901',
            current_date + 10, 'planned'),
           ('20000000-0000-4000-8000-000000000905', '10000000-0000-4000-8000-000000000904', 1,
            'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000901',
            current_date + 10, 'planned'),
           ('20000000-0000-4000-8000-000000000906', '10000000-0000-4000-8000-000000000905', 1,
            'b0000000-0000-4000-8000-000000000001', null,
            current_date + 10, 'planned'),
           ('20000000-0000-4000-8000-000000000907', '10000000-0000-4000-8000-000000000906', 1,
            'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000901',
            current_date + 10, 'planned'),
           ('20000000-0000-4000-8000-000000000909', '10000000-0000-4000-8000-000000000907', 2,
            'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000901',
            current_date + 11, 'planned'),
           ('20000000-0000-4000-8000-000000000910', '10000000-0000-4000-8000-000000000908', 1,
            'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000901',
            current_date + 10, 'planned')
    on conflict (id) do nothing;$s$);

  -- the DELIVERED leg of L7
  --
  -- REVIEW ROUND 2 (must-fix N1): a leg may not be BORN closed - the status
  -- of a leg belongs to the server on the INSERT.  The fixture creates the
  -- leg OPEN and the SERVER closes it (the same path as the close of a
  -- load: the status changes and the server takes the snapshot).
  perform tap.p3_try($s$
    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date, status)
    values ('20000000-0000-4000-8000-000000000908', '10000000-0000-4000-8000-000000000907', 1,
            'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000901',
            current_date + 10, 'planned');$s$);

  perform tap.p3_try($s$
    update public.legs set status = 'delivered'
     where id = '20000000-0000-4000-8000-000000000908';$s$);

  -- the DELIVERED load (L6) and the delivered leg of L7
  perform tap.p3_try($s$
    update public.loads set status = 'delivered'
     where id = '10000000-0000-4000-8000-000000000906';$s$);

  -- the loads that are CANCELLED before the assertions: a cancelled load is
  -- finished history, so its open legs have to be closed by the cancel itself
  perform tap.p3_try($s$
    update public.loads set status = 'cancelled'
     where id in ('10000000-0000-4000-8000-000000000901',
                  '10000000-0000-4000-8000-000000000902',
                  '10000000-0000-4000-8000-000000000903',
                  '10000000-0000-4000-8000-000000000904',
                  '10000000-0000-4000-8000-000000000905',
                  '10000000-0000-4000-8000-000000000907',
                  '10000000-0000-4000-8000-000000000908');$s$);

  -- the transporter of the missing payment schedule (Y1) - it has NO schedule
  perform tap.p3_try($s$
    insert into public.transporters (id, name, sage_code, sage_name, status)
    values ('b0000000-0000-4000-8000-0000000000f1', 'Test Transporter Y1', 'TR-Y1',
            'Test Transporter Y1', 'draft')
    on conflict (id) do nothing;$s$);
end
$$;

-- ===========================================================================
-- P3R1-X1: the CANCELLED LOAD is not changed by finance, administration or
--          operations (the stored row stays as it was)
-- ===========================================================================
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
        'update public.loads set load_value_zar = 500000.00
          where id = ''10000000-0000-4000-8000-000000000901''');

      select load_value_zar into v_val
        from public.loads
       where id = '10000000-0000-4000-8000-000000000901';

      if v_val is distinct from 1000.00 then
        raise exception 'the role % changed the value of a cancelled load (it is % now)',
          v_names[i], v_val;
      end if;
    end loop;
  end $$;

  select true;$sql$,
  'P3R1-X1: a cancelled load is not changed by finance, administration or operations');

-- ---------------------------------------------------------------------------
-- P3R1-X2: the LEGS of a cancelled load are not changed by finance,
--          administration or operations
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_uids  uuid[] := array[
      'a0000000-0000-4000-8000-000000000001'::uuid,   -- finance
      'a0000000-0000-4000-8000-000000000002'::uuid,   -- administration
      'a0000000-0000-4000-8000-000000000003'::uuid];  -- operations
    v_names text[] := array['finance','administration','operations'];
    v_date  date;
    i       int;
  begin
    for i in 1 .. 3 loop
      perform tap.p3_run(v_uids[i],
        'update public.legs set delivery_date = current_date + 40
          where id = ''20000000-0000-4000-8000-000000000901''');

      select delivery_date into v_date
        from public.legs
       where id = '20000000-0000-4000-8000-000000000901';

      if v_date is distinct from current_date + 10 then
        raise exception 'the role % changed the delivery date of a cancelled leg (it is % now)',
          v_names[i], v_date;
      end if;
    end loop;
  end $$;

  select true;$sql$,
  'P3R1-X2: the legs of a cancelled load are not changed by finance, administration or operations');

-- ===========================================================================
-- P3R1-X3: HERMES reaches no cancelled load and no cancelled leg - with the
--          switch ON
--
-- The RLS gives hermes no UPDATE reach on the loads and on the legs, so
-- hermes sees no error and changes no row: the refusal is the row that does
-- not change.
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_res  text;
    v_val  numeric;
    v_date date;
  begin
    v_res := tap.p3_count('a0000000-0000-4000-8000-000000000006'::uuid, $q$
      with u as (
        update public.loads
           set load_value_zar = 400000.00
         where id = '10000000-0000-4000-8000-000000000901'
        returning 1)
      select count(*) from u$q$);

    if v_res is null or v_res not like 'ok:%' then
      raise exception 'hermes saw an error on the cancelled load: %', coalesce(v_res, 'nothing');
    end if;
    if v_res <> 'ok:0' then
      raise exception 'hermes changed % rows of the cancelled load (it has to be 0)', substr(v_res, 4);
    end if;

    v_res := tap.p3_count('a0000000-0000-4000-8000-000000000006'::uuid, $q$
      with u as (
        update public.legs
           set delivery_date = current_date + 40
         where id = '20000000-0000-4000-8000-000000000901'
        returning 1)
      select count(*) from u$q$);

    if v_res is null or v_res not like 'ok:%' then
      raise exception 'hermes saw an error on the cancelled leg: %', coalesce(v_res, 'nothing');
    end if;
    if v_res <> 'ok:0' then
      raise exception 'hermes changed % rows of the cancelled leg (it has to be 0)', substr(v_res, 4);
    end if;

    select load_value_zar into v_val
      from public.loads
     where id = '10000000-0000-4000-8000-000000000901';
    select delivery_date into v_date
      from public.legs
     where id = '20000000-0000-4000-8000-000000000901';

    if v_val is distinct from 1000.00 or v_date is distinct from current_date + 10 then
      raise exception 'the cancelled load and its leg were changed (%, %)',
        v_val, v_date;
    end if;
  end $$;

  select true;$sql$,
  'P3R1-X3: hermes reaches no cancelled load and no cancelled leg (the switch is on)');

-- ===========================================================================
-- P3R1-X4: HERMES reaches no cancelled load and no cancelled leg - with the
--          switch OFF (the switch is restored at the end of the assertion)
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_res text;
  begin
    perform tap.p3_try('update private.app_settings set value = false
                         where key = ''management_can_edit_delivered''');

    v_res := tap.p3_count('a0000000-0000-4000-8000-000000000006'::uuid, $q$
      with u as (
        update public.loads
           set load_value_zar = 400000.00
         where id = '10000000-0000-4000-8000-000000000901'
        returning 1)
      select count(*) from u$q$);

    if v_res is null or v_res not like 'ok:%' then
      raise exception 'hermes saw an error on the cancelled load: %', coalesce(v_res, 'nothing');
    end if;
    if v_res <> 'ok:0' then
      raise exception 'hermes changed % rows of the cancelled load (it has to be 0)', substr(v_res, 4);
    end if;

    v_res := tap.p3_count('a0000000-0000-4000-8000-000000000006'::uuid, $q$
      with u as (
        update public.legs
           set delivery_date = current_date + 40
         where id = '20000000-0000-4000-8000-000000000901'
        returning 1)
      select count(*) from u$q$);

    if v_res <> 'ok:0' then
      raise exception 'hermes changed % rows of the cancelled leg (it has to be 0)', substr(v_res, 4);
    end if;

    -- the switch is on again for the assertions that follow
    perform tap.p3_try('update private.app_settings set value = true
                         where key = ''management_can_edit_delivered''');
  end $$;

  select true;$sql$,
  'P3R1-X4: hermes reaches no cancelled load and no cancelled leg (the switch is off)');

-- ===========================================================================
-- P3R1-X5: MANAGEMENT may edit a cancelled load WITH a reason: the edit is
--          stored, the reason is stored NULL and the audit_log carries it
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_val numeric;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'update public.loads
          set load_value_zar = 2000.00,
              edit_reason = ''Corrected the cargo value after the cancellation''
        where id = ''10000000-0000-4000-8000-000000000903''');

    select load_value_zar into v_val
      from public.loads
     where id = '10000000-0000-4000-8000-000000000903';

    if v_err is not null then
      raise exception 'the edit of management with a reason was refused: %', v_err;
    end if;
    if v_val is distinct from 2000.00 then
      raise exception 'the edit of management was not stored (the value is % now)', v_val;
    end if;
  end $$;

  select true;$sql$,
  'P3R1-X5a: management may edit a cancelled load with a reason (the edit is stored)');

select tap.is_true($sql$
  do $$
  declare
    v_reason text;
  begin
    select edit_reason into v_reason
      from public.loads
     where id = '10000000-0000-4000-8000-000000000903';

    if v_reason is not null then
      raise exception 'the reason was stored as % - it has to be stored NULL', v_reason;
    end if;
  end $$;

  select true;$sql$,
  'P3R1-X5b: the reason of a management edit of a cancelled load is stored NULL');

select tap.is_true($sql$
  do $$
  declare
    v_n      bigint;
    v_actor  uuid;
    v_role   text;
    v_old    text;
    v_new    text;
    v_reason text;
  begin
    select count(*) into v_n
      from public.audit_log
     where action = 'delivered_edit'
       and table_name = 'loads'
       and record_id = '10000000-0000-4000-8000-000000000903';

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
       and record_id = '10000000-0000-4000-8000-000000000903'
     limit 1;

    if v_actor is distinct from 'a0000000-0000-4000-8000-000000000004'::uuid then
      raise exception 'the actor of the audit row is %', v_actor;
    end if;
    if v_role is distinct from 'management' then
      raise exception 'the role of the audit row is %', v_role;
    end if;
    if v_old is distinct from '1000.00' or v_new is distinct from '2000.00' then
      raise exception 'the audit row carries the old value % and the new value %', v_old, v_new;
    end if;
    if v_reason is distinct from 'Corrected the cargo value after the cancellation' then
      raise exception 'the audit row carries the reason %', v_reason;
    end if;
  end $$;

  select true;$sql$,
  'P3R1-X5c: the audit row of a management edit of a cancelled load carries the actor, the role, the old and the new value and the reason');

-- ===========================================================================
-- P3R1-X6: an edit of management WITHOUT a reason is refused and the row
--          stays as it was - null, empty, whitespace and invisible only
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
     where id = '10000000-0000-4000-8000-000000000903';

    for i in 1 .. 4 loop
      v_val := null;
      v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
        'update public.loads
            set load_value_zar = 3000.00,
                edit_reason = ' ||
        case when v_reasons[i] is null then 'null' else quote_literal(v_reasons[i]) end ||
        ' where id = ''10000000-0000-4000-8000-000000000903''');

      select load_value_zar into v_val
        from public.loads
       where id = '10000000-0000-4000-8000-000000000903';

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
  'P3R1-X6: management may not edit a cancelled load without a reason (the row stays as it was)');

-- ===========================================================================
-- P3R1-X7: a cancelled load is never REOPENED - cancelled -> active is
--          refused by EVERY role, management included
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_uids  uuid[] := array[
      'a0000000-0000-4000-8000-000000000001'::uuid,   -- finance
      'a0000000-0000-4000-8000-000000000002'::uuid,   -- administration
      'a0000000-0000-4000-8000-000000000003'::uuid,   -- operations
      'a0000000-0000-4000-8000-000000000004'::uuid,   -- management
      'a0000000-0000-4000-8000-000000000006'::uuid];  -- hermes
    v_names text[] := array['finance','administration','operations','management','hermes'];
    v_stat  text;
    i       int;
  begin
    for i in 1 .. 5 loop
      perform tap.p3_run(v_uids[i],
        'update public.loads
            set status = ''active'',
                edit_reason = ''The load was cancelled by mistake''
          where id = ''10000000-0000-4000-8000-000000000903''');

      select status into v_stat
        from public.loads
       where id = '10000000-0000-4000-8000-000000000903';

      if v_stat is distinct from 'cancelled' then
        raise exception 'the role % reopened a cancelled load (it is % now)', v_names[i], v_stat;
      end if;
    end loop;
  end $$;

  select true;$sql$,
  'P3R1-X7: a cancelled load is not reopened by any role (it stays cancelled)');

-- ---------------------------------------------------------------------------
-- P3R1-X8: no move BETWEEN the locked statuses - cancelled -> draft and
--          cancelled -> delivered are refused by every role
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_uids  uuid[] := array[
      'a0000000-0000-4000-8000-000000000001'::uuid,   -- finance
      'a0000000-0000-4000-8000-000000000002'::uuid,   -- administration
      'a0000000-0000-4000-8000-000000000003'::uuid,   -- operations
      'a0000000-0000-4000-8000-000000000004'::uuid,   -- management
      'a0000000-0000-4000-8000-000000000006'::uuid];  -- hermes
    v_names text[] := array['finance','administration','operations','management','hermes'];
    v_stat  text;
    i       int;
    j       int;
    v_targets text[] := array['draft','delivered'];
  begin
    for j in 1 .. 2 loop
      for i in 1 .. 5 loop
        perform tap.p3_run(v_uids[i],
          'update public.loads
              set status = ''' || v_targets[j] || ''',
                  edit_reason = ''The load was cancelled by mistake''
            where id = ''10000000-0000-4000-8000-000000000903''');

        select status into v_stat
          from public.loads
         where id = '10000000-0000-4000-8000-000000000903';

        if v_stat is distinct from 'cancelled' then
          raise exception 'the role % moved a cancelled load to % (it is % now)',
            v_names[i], v_targets[j], v_stat;
        end if;
      end loop;
    end loop;
  end $$;

  select true;$sql$,
  'P3R1-X8: a cancelled load is not moved to draft or to delivered by any role');

-- ---------------------------------------------------------------------------
-- P3R1-X9: a DELIVERED load is not moved to cancelled - by anybody
--
-- This one already holds today: the lock of the delivered load refuses every
-- change of the status of a delivered load.  It is the coverage of the other
-- side of the rule.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_uids  uuid[] := array[
      'a0000000-0000-4000-8000-000000000001'::uuid,   -- finance
      'a0000000-0000-4000-8000-000000000002'::uuid,   -- administration
      'a0000000-0000-4000-8000-000000000003'::uuid,   -- operations
      'a0000000-0000-4000-8000-000000000004'::uuid,   -- management
      'a0000000-0000-4000-8000-000000000006'::uuid];  -- hermes
    v_names text[] := array['finance','administration','operations','management','hermes'];
    v_stat  text;
    i       int;
  begin
    for i in 1 .. 5 loop
      perform tap.p3_run(v_uids[i],
        'update public.loads
            set status = ''cancelled'',
                edit_reason = ''The delivery was a mistake''
          where id = ''10000000-0000-4000-8000-000000000906''');

      select status into v_stat
        from public.loads
       where id = '10000000-0000-4000-8000-000000000906';

      if v_stat is distinct from 'delivered' then
        raise exception 'the role % moved a delivered load to cancelled (it is % now)',
          v_names[i], v_stat;
      end if;
    end loop;
  end $$;

  select true;$sql$,
  'P3R1-X9: a delivered load is not moved to cancelled by any role');

-- ===========================================================================
-- P3R1-X10: NO new leg may be inserted into a cancelled load - by ANY role
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_n bigint;
  begin
    -- the owner of the table has the full reach: only the lock may refuse it
    perform tap.p3_try($s$
      insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date, status)
      values ('20000000-0000-4000-8000-000000000911', '10000000-0000-4000-8000-000000000903', 2,
              'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000901',
              current_date + 11, 'planned');$s$);

    select count(*) into v_n
      from public.legs
     where load_id = '10000000-0000-4000-8000-000000000903';

    if v_n <> 1 then
      raise exception 'a leg was added to a cancelled load (there are % legs)', v_n;
    end if;
  end $$;

  select true;$sql$,
  'P3R1-X10: no leg is added to a cancelled load (by anybody)');

-- ===========================================================================
-- P3R1-X11: CANCELLING a load closes ALL of its open legs in the same
--           statement - they become `cancelled` and a leg that was already
--           delivered stays delivered
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_cancelled bigint;
    v_delivered bigint;
    v_open      bigint;
  begin
    select count(*) filter (where status = 'cancelled'),
           count(*) filter (where status = 'delivered'),
           count(*) filter (where status <> 'cancelled' and status <> 'delivered')
      into v_cancelled, v_delivered, v_open
      from public.legs
     where load_id = '10000000-0000-4000-8000-000000000907';

    if v_cancelled <> 1 or v_delivered <> 1 or v_open <> 0 then
      raise exception 'the cancel of the load closed its legs wrong (% cancelled, % delivered, % open)',
        v_cancelled, v_delivered, v_open;
    end if;
  end $$;

  select true;$sql$,
  'P3R1-X11: the cancel of a load closes its open legs and leaves the delivered leg alone');

-- ---------------------------------------------------------------------------
-- P3R1-X12: the closed leg carries the server owned snapshot of its vehicle
--           and a leg WITHOUT a vehicle is closed as well (an EMPTY snapshot)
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
     where id = '20000000-0000-4000-8000-000000000902';

    if v_pol is distinct from 'GIT-CANCEL-A'
       or v_cov is distinct from 500000.00
       or v_exp is distinct from current_date + 3650 then
      raise exception 'the snapshot of the cancelled leg is (%, %, %) - it has to be (GIT-CANCEL-A, 500000.00, %)',
        v_pol, v_cov, v_exp, current_date + 3650;
    end if;
  end $$;

  select true;$sql$,
  'P3R1-X12a: the leg that the cancel closed carries the snapshot of its vehicle');

select tap.is_true($sql$
  do $$
  declare
    v_stat text;
    v_pol text;
    v_cov numeric;
    v_exp date;
  begin
    select status, git_snapshot_policy_number, git_snapshot_cover_limit_zar, git_snapshot_expiry
      into v_stat, v_pol, v_cov, v_exp
      from public.legs
     where id = '20000000-0000-4000-8000-000000000903';

    if v_stat is distinct from 'cancelled' then
      raise exception 'the leg without a vehicle was not closed by the cancel (it is %)', v_stat;
    end if;
    if v_pol is not null or v_cov is not null or v_exp is not null then
      raise exception 'the leg without a vehicle carries a snapshot (%, %, %)', v_pol, v_cov, v_exp;
    end if;
  end $$;

  select true;$sql$,
  'P3R1-X12b: the leg without a vehicle is closed by the cancel and keeps an EMPTY snapshot');

-- ===========================================================================
-- P3R1-X13: the CATALOG - private.locked_statuses() = '{delivered,cancelled}'
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_list text[];
  begin
    v_list := private.locked_statuses();

    if v_list is distinct from array['delivered','cancelled']::text[] then
      raise exception 'private.locked_statuses() is % - it has to be {delivered,cancelled}', v_list;
    end if;
  end $$;

  select true;$sql$,
  'P3R1-X13: private.locked_statuses() is {delivered,cancelled}');

-- ===========================================================================
-- P3R1-X14: the GIT check of a management edit of a cancelled load runs
--           against the cover of the delivery date (the snapshot): a raise
--           above the cover is refused
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_val numeric;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'update public.loads
          set load_value_zar = 600000.00,
              edit_reason = ''Raised the cargo value after the cancellation''
        where id = ''10000000-0000-4000-8000-000000000904''');

    select load_value_zar into v_val
      from public.loads
     where id = '10000000-0000-4000-8000-000000000904';

    if v_val is distinct from 1000.00 then
      raise exception 'the raise above the cover of the delivery date was stored (the value is % now)', v_val;
    end if;
    if v_err is null or not tap.p3_refused(v_err) then
      raise exception 'the raise above the cover was not refused: %', coalesce(v_err, 'no error');
    end if;
  end $$;

  select true;$sql$,
  'P3R1-X14: management may not raise the value of a cancelled load above the cover of the delivery date');

-- ===========================================================================
-- P3R1-X15: a leg WITHOUT a snapshot carries NO cover - the check of the
--           value of a cancelled load fails closed, unless that leg has its
--           own override
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_val numeric;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'update public.loads
          set load_value_zar = 2000.00,
              edit_reason = ''Corrected the cargo value after the cancellation''
        where id = ''10000000-0000-4000-8000-000000000905''');

    select load_value_zar into v_val
      from public.loads
     where id = '10000000-0000-4000-8000-000000000905';

    if v_val is distinct from 1000.00 then
      raise exception 'the raise of a load whose leg has no snapshot was stored (the value is % now)', v_val;
    end if;
    if v_err is null or not tap.p3_refused(v_err) then
      raise exception 'the raise of a load whose leg has no snapshot was not refused: %',
        coalesce(v_err, 'no error');
    end if;
  end $$;

  select true;$sql$,
  'P3R1-X15a: the check of the value of a cancelled load fails closed when a leg has no snapshot');

select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_val numeric;
  begin
    -- ROUND 6 (Max, ONE final invariant): the override of THAT leg has NO
    -- truck (the leg has none) and NO policy, so it NEVER matches: the raise
    -- of a cancelled load is refused and the value of the load stays as it
    -- was.  (The old rule of this assertion said the opposite - it used the
    -- override of a truckless leg as the cover of a truckless leg.)
    perform tap.p3_try($s$
      insert into public.git_overrides (leg_id, reason, granted_value_zar)
      values ('20000000-0000-4000-8000-000000000906',
              'The load was cancelled after the cargo value was agreed',
              2000.00);$s$);

    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'update public.loads
          set load_value_zar = 2000.00,
              edit_reason = ''Corrected the cargo value after the cancellation''
        where id = ''10000000-0000-4000-8000-000000000905''');

    select load_value_zar into v_val
      from public.loads
     where id = '10000000-0000-4000-8000-000000000905';

    if v_val is distinct from 1000.00 then
      raise exception 'the raise with an override that has no truck was stored (the value is % now): %',
        v_val, coalesce(v_err, 'no error');
    end if;
    if v_err is null or not tap.p3_refused(v_err) then
      raise exception 'the raise with an override that has no truck was not refused: %',
        coalesce(v_err, 'no error');
    end if;
  end $$;

  select true;$sql$,
  'P3R1-X15b: an override that has NO truck never matches - the raise of a cancelled load is refused');

-- the POSITIVE CONTROL of the new rule on a COVERED leg (L1, the cancelled load
-- 901 with the leg 901 that has the truck f0000000-...-901 of the cover
-- 500 000): an override that MATCHES the leg approves the raise.
do $$ begin perform tap.p3_try($s$
  insert into public.git_overrides (leg_id, reason, granted_value_zar)
  values ('20000000-0000-4000-8000-000000000901',
          'The load was cancelled after the cargo value was agreed',
          600000.00);$s$); end $$;

do $$ begin perform tap.p3_run('a0000000-0000-4000-8000-000000000004',
  'update public.loads
      set load_value_zar = 600000.00,
          edit_reason = ''Corrected the cargo value after the cancellation''
    where id = ''10000000-0000-4000-8000-000000000901'''); end $$;

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '10000000-0000-4000-8000-000000000901'
     and load_value_zar = 600000.00;$sql$,
  1,
  'P3R1-X15c: a raise of a cancelled load with a COVERED leg passes with a MATCHING override (the positive control of the new rule)');

-- ===========================================================================
-- P3R1-X16: a cancelled LEG may not be DELETED by anybody - the owner of the
--           table included
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_n bigint;
  begin
    perform tap.p3_try('delete from public.legs
                         where id = ''20000000-0000-4000-8000-000000000910''');

    select count(*) into v_n
      from public.legs
     where id = '20000000-0000-4000-8000-000000000910';

    if v_n <> 1 then
      raise exception 'a cancelled leg was deleted (there are % rows)', v_n;
    end if;
  end $$;

  select true;$sql$,
  'P3R1-X16: a cancelled leg is not deleted by anybody (the owner of the table included)');

-- ===========================================================================
-- P3R1-Y1: a MISSING payment schedule is NOT refused at the confirmation
--
-- Herman, 22 Nov 12:56 SAST: a schedule is an estimate and it may change, so
-- a transporter whose payment_schedule is NULL may be confirmed.  The refusal
-- of a BLANK schedule (must-fix 9 of the review round 1) stays as it is.
--
-- This assertion is GREEN today - it is the coverage of the decision, not a
-- change of the behaviour.
-- ===========================================================================
do $$ begin
  perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
    'insert into public.approval_requests (id, operation, target_id)
     values (''d0000000-0000-4000-8000-0000000000f1'', ''payment_schedule_confirmation'',
             ''b0000000-0000-4000-8000-0000000000f1'')');
  perform tap.p3_run('a0000000-0000-4000-8000-000000000001',
    'update public.approval_requests set status = ''approved''
      where id = ''d0000000-0000-4000-8000-0000000000f1''');
end $$;

do $$ begin
  perform tap.p3_run('a0000000-0000-4000-8000-000000000001',
    'update public.transporters
        set payment_schedule_confirmed_by = auth.uid(),
            payment_schedule_confirmed_at = now()
      where id = ''b0000000-0000-4000-8000-0000000000f1''');
end $$;

select tap.is_count($sql$
  select count(*) from public.transporters
   where id = 'b0000000-0000-4000-8000-0000000000f1'
     and payment_schedule is null
     and payment_schedule_confirmed_by = 'a0000000-0000-4000-8000-000000000001'
     and payment_schedule_confirmed_at is not null;$sql$,
  1,
  'P3R1-Y1a: a transporter whose payment schedule is MISSING may be confirmed (the confirmation is stored)');

select tap.is_count($sql$
  select count(*) from public.approval_requests
   where id = 'd0000000-0000-4000-8000-0000000000f1'
     and status = 'approved'
     and consumed_at is not null;$sql$,
  1,
  'P3R1-Y1b: the confirmation of the missing schedule consumed the request');

rollback;
