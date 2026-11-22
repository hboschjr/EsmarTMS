-- plan: 34
-- tests/22_pr3_review_r2.sql
--
-- PR3 - REVIEW ROUND 2 (Dennis, the review at head ebd19d8): the must-fixes
-- N1, N2 and N3 of the round.  Every assertion of this file is RED on the
-- code of today (ebd19d8) - the tests are written FIRST, the fixes come in
-- the round 2 of the migrations.
--
-- The findings of Dennis (the root cause of every block):
--   N1 - the GIT snapshot can be FORGED on the INSERT: private.legs_delivered_lock()
--         fires on the UPDATE and the DELETE only, so the INSERT path neither
--         checks the status of the leg nor owns the three `git_snapshot_*`
--         columns.  A leg can be born 'delivered' (or 'cancelled') with a
--         forged snapshot of 99 999 999 and that snapshot is used by the GIT
--         check of the management edits;
--   N2 - an override is a PRESENCE FLAG and not bound to what it was granted
--         for: private.delivered_leg_git_check() returns early when ANY row of
--         public.git_overrides exists for the leg, and the check of the load
--         skips the leg as well.  The owner design (Tommy): a row of
--         public.git_overrides records the vehicle, the value and the delivery
--         date of the leg AT THE MOMENT OF THE GRANT (granted_vehicle_id,
--         granted_value_zar, granted_delivery_date - the server sets them, the
--         client may not) and it counts ONLY while the leg is in that state;
--   N3 - the check of a closed load (private.loads_delivered_lock()) keeps its
--         OWN copy of the GIT rule and compares only the cover of the
--         snapshot - it never compares the expiry of the snapshot with the
--         delivery date of the leg.
--
-- House rules of this file (the house rules of tests/20_pr3_review_r1.sql):
--   * every assertion decides on a STORED value, on a CATALOG fact or on a
--     REFUSAL - never on "no error" alone;
--   * a write that has to be refused may be refused with an error or it may be
--     ignored silently by the RLS - in both cases the STORED value decides;
--   * every row is made up.
--
-- The fixtures (all synthetic):
--   b0000000-...-0000000000f1  Test Transporter R2 (the transporter of the
--                              whole file)
--   f0000000-...-0000000000f1  V1 - cover 500 000, expiry +3650 (the truck of
--                              the closed load of item 2)
--   f0000000-...-0000000000f2  V2 - cover 1 000 000, expiry +3650 (the truck
--                              of the positive control of item 2)
--   f0000000-...-0000000000f3  V3 - NO policy at all (the truck of the
--                              forbidden swap of item 2)
--   f0000000-...-0000000000f4  V4 - cover 500 000, expiry +3650 (the truck of
--                              the load of item 3)
--   f0000000-...-0000000000f5  V5 - cover 500 000, expiry +3650 (the truck of
--                              the positive control of item 3)
--   10000000-...-0000000000f1  L1 - the load of the chain of item 1
--   10000000-...-0000000000f2  L2 - the CLOSED load of item 2 (the override)
--   10000000-...-0000000000f3  L3 - the OPEN load of item 2
--   10000000-...-0000000000f4  L4 - the CLOSED load of item 3 (the expiry of
--                              the snapshot is BEFORE the delivery date)
--   10000000-...-0000000000f5  L5 - the CLOSED load of the positive control
--                              of item 3
--   10000000-...-0000000000f6  L6 - the DELIVERED load of item 1 (a leg
--                              without a vehicle)
--   10000000-...-0000000000f7  L7 - the CANCELLED load of item 1
--   10000000-...-0000000000f8  L8 - the load of the chain of item 1
--   20000000-...-000000000011  the leg of L1 that was born 'delivered'
--   20000000-...-000000000012  the leg of L1 that was born 'cancelled'
--   20000000-...-000000000013  the leg of L1 with the forged snapshot
--   20000000-...-000000000014  the leg of L8 (born 'delivered' in the chain)
--   20000000-...-0000000000f2  the leg of L2 (on V1)
--   20000000-...-0000000000f3  the leg of L3 (on V1)
--   20000000-...-0000000000f4  the leg of L4 (on V4)
--   20000000-...-0000000000f5  the leg of L5 (on V5)
--   20000000-...-0000000000f6  the leg of L6 (on V1)
--   20000000-...-0000000000f7  the leg of L6 WITHOUT a vehicle
--   20000000-...-0000000000f8  the leg of L7 (on V1)
--
-- The two states that are built by the POSTGRES SUPERUSER (and not by the
-- application): they are the states that the backfill of the pre-PR3 data
-- leaves behind, and they can not be reached by a client:
--   * the value of L2 is 600 000 while the cover of the snapshot is 500 000 -
--     the triggers of the loads are switched off for that one statement (the
--     same trick as the upgrade path of PR3);
--   * the expiry of the snapshot of the leg of L4 is current_date + 5 while
--     the delivery date of that leg is current_date + 30 - the triggers of the
--     legs are switched off for that one statement.
-- Both are marked with a comment in the fixture below.
-- ---------------------------------------------------------------------------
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
    insert into public.transporters (id, name, sage_code, sage_name, status)
    values ('b0000000-0000-4000-8000-0000000000f1', 'Test Transporter R2', 'TR-R2',
            'Test Transporter R2', 'draft')
    on conflict (id) do nothing;$s$);

  perform tap.p3_try($s$
    insert into public.transporter_vehicles
      (id, transporter_id, registration, git_policy_number, git_insurer,
       git_cover_limit_zar, git_expiry, driver_licence_expiry)
    values ('f0000000-0000-4000-8000-0000000000f1', 'b0000000-0000-4000-8000-0000000000f1',
            'TEST-R2-01', 'GIT-R2-A', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
           ('f0000000-0000-4000-8000-0000000000f2', 'b0000000-0000-4000-8000-0000000000f1',
            'TEST-R2-02', 'GIT-R2-B', 'Test Insurer', 1000000.00, current_date + 3650, current_date + 900),
           ('f0000000-0000-4000-8000-0000000000f3', 'b0000000-0000-4000-8000-0000000000f1',
            'TEST-R2-03', null, null, null, null, current_date + 900),
           ('f0000000-0000-4000-8000-0000000000f4', 'b0000000-0000-4000-8000-0000000000f1',
            'TEST-R2-04', 'GIT-R2-D', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
           ('f0000000-0000-4000-8000-0000000000f5', 'b0000000-0000-4000-8000-0000000000f1',
            'TEST-R2-05', 'GIT-R2-E', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900)
    on conflict (id) do nothing;$s$);

  -- the loads (the guard of the loads makes every load a draft on the INSERT)
  perform tap.p3_try($s$
    insert into public.loads (id, kind, customer_id, load_value_zar, notes)
    values ('10000000-0000-4000-8000-0000000000f1', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't22 L1'),
           ('10000000-0000-4000-8000-0000000000f2', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't22 L2'),
           ('10000000-0000-4000-8000-0000000000f3', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't22 L3'),
           ('10000000-0000-4000-8000-0000000000f4', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't22 L4'),
           ('10000000-0000-4000-8000-0000000000f5', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't22 L5'),
           ('10000000-0000-4000-8000-0000000000f6', 'ML', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't22 L6'),
           ('10000000-0000-4000-8000-0000000000f7', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't22 L7'),
           ('10000000-0000-4000-8000-0000000000f8', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't22 L8 - the load of the chain of item 1')
    on conflict (id) do nothing;$s$);

  -- the legs of the loads of the fixtures
  perform tap.p3_try($s$
    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date, status)
    values ('20000000-0000-4000-8000-0000000000f2', '10000000-0000-4000-8000-0000000000f2', 1,
            'b0000000-0000-4000-8000-0000000000f1', 'f0000000-0000-4000-8000-0000000000f1',
            current_date + 10, 'planned'),
           ('20000000-0000-4000-8000-0000000000f3', '10000000-0000-4000-8000-0000000000f3', 1,
            'b0000000-0000-4000-8000-0000000000f1', 'f0000000-0000-4000-8000-0000000000f1',
            current_date + 10, 'planned'),
           ('20000000-0000-4000-8000-0000000000f4', '10000000-0000-4000-8000-0000000000f4', 1,
            'b0000000-0000-4000-8000-0000000000f1', 'f0000000-0000-4000-8000-0000000000f4',
            current_date + 30, 'planned'),
           ('20000000-0000-4000-8000-0000000000f5', '10000000-0000-4000-8000-0000000000f5', 1,
            'b0000000-0000-4000-8000-0000000000f1', 'f0000000-0000-4000-8000-0000000000f5',
            current_date + 10, 'planned'),
           ('20000000-0000-4000-8000-0000000000f6', '10000000-0000-4000-8000-0000000000f6', 1,
            'b0000000-0000-4000-8000-0000000000f1', 'f0000000-0000-4000-8000-0000000000f1',
            current_date + 10, 'planned'),
           ('20000000-0000-4000-8000-0000000000f7', '10000000-0000-4000-8000-0000000000f6', 2,
            'b0000000-0000-4000-8000-0000000000f1', null,
            current_date + 11, 'planned'),
           ('20000000-0000-4000-8000-0000000000f8', '10000000-0000-4000-8000-0000000000f7', 1,
            'b0000000-0000-4000-8000-0000000000f1', 'f0000000-0000-4000-8000-0000000000f1',
            current_date + 10, 'planned')
    on conflict (id) do nothing;$s$);

  -- L2, L4, L5, L6 are activated and closed, L3 stays open, L7 is cancelled
  perform tap.p3_try($s$
    update public.loads set status = 'active'
     where id in ('10000000-0000-4000-8000-0000000000f2',
                  '10000000-0000-4000-8000-0000000000f3',
                  '10000000-0000-4000-8000-0000000000f4',
                  '10000000-0000-4000-8000-0000000000f5',
                  '10000000-0000-4000-8000-0000000000f6',
                  '10000000-0000-4000-8000-0000000000f7');$s$);

  perform tap.p3_try($s$
    update public.loads set status = 'delivered'
     where id in ('10000000-0000-4000-8000-0000000000f2',
                  '10000000-0000-4000-8000-0000000000f4',
                  '10000000-0000-4000-8000-0000000000f5',
                  '10000000-0000-4000-8000-0000000000f6');$s$);

  perform tap.p3_try($s$
    update public.loads set status = 'cancelled'
     where id = '10000000-0000-4000-8000-0000000000f7';$s$);
end
$$;

-- ===========================================================================
-- N1: the GIT snapshot can be forged on the INSERT
--
-- private.legs_delivered_lock() fires on the UPDATE and on the DELETE only,
-- so nothing checks the status of a leg that is INSERTED and nothing owns the
-- three `git_snapshot_*` columns on the INSERT.
-- ===========================================================================

-- the leg may not be born 'delivered' (as operations)
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date, status) values ('20000000-0000-4000-8000-000000000011', '10000000-0000-4000-8000-0000000000f1', 1, 'b0000000-0000-4000-8000-0000000000f1', 'f0000000-0000-4000-8000-0000000000f1', current_date + 10, 'delivered')$sql$)), 'P3R2-1a: a leg may not be born delivered (operations)');

select tap.is_count($sql$
  select count(*) from public.legs where id = '20000000-0000-4000-8000-000000000011';$sql$,
  0,
  'P3R2-1b: the leg that was born delivered was not stored');

-- the leg may not be born 'cancelled' (as management)
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date, status) values ('20000000-0000-4000-8000-000000000012', '10000000-0000-4000-8000-0000000000f1', 2, 'b0000000-0000-4000-8000-0000000000f1', 'f0000000-0000-4000-8000-0000000000f1', current_date + 10, 'cancelled')$sql$)), 'P3R2-1c: a leg may not be born cancelled (management)');

select tap.is_count($sql$
  select count(*) from public.legs where id = '20000000-0000-4000-8000-000000000012';$sql$,
  0,
  'P3R2-1d: the leg that was born cancelled was not stored');

-- a NORMAL leg may not carry a snapshot: the server owns the three columns
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date, status, git_snapshot_policy_number, git_snapshot_cover_limit_zar, git_snapshot_expiry) values ('20000000-0000-4000-8000-000000000013', '10000000-0000-4000-8000-0000000000f1', 3, 'b0000000-0000-4000-8000-0000000000f1', 'f0000000-0000-4000-8000-0000000000f1', current_date + 10, 'planned', 'GIT-FORGED', 99999999.00, current_date + 9999)$sql$)), 'P3R2-1e: the insert of a leg with a forged snapshot is refused');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '20000000-0000-4000-8000-000000000013'
     and (git_snapshot_policy_number is not null
          or git_snapshot_cover_limit_zar is not null
          or git_snapshot_expiry is not null);$sql$,
  0,
  'P3R2-1f: the leg with the forged snapshot carries NO snapshot (the server owns the three columns)');

-- ---------------------------------------------------------------------------
-- the chain of Dennis (p3r1a A1): a leg born 'delivered' with a forged
-- snapshot, then the close of the load, then a management raise of the load
-- to 5 000 000 with a reason and WITHOUT an override.
--
-- The raise only runs against a load that IS delivered: when the insert of
-- the born-delivered leg is refused (the fix), the load can not even be
-- activated and the chain never reaches the raise - the STORED value of the
-- load is what the assertion decides on.
-- ---------------------------------------------------------------------------
do $$ begin
  perform tap.p3_try($sql$
    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date, status, git_snapshot_policy_number, git_snapshot_cover_limit_zar, git_snapshot_expiry)
    values ('20000000-0000-4000-8000-000000000014', '10000000-0000-4000-8000-0000000000f8', 1, 'b0000000-0000-4000-8000-0000000000f1', 'f0000000-0000-4000-8000-0000000000f1', current_date + 10, 'delivered', 'GIT-FORGED', 99999999.00, current_date + 9999);$sql$);
end $$;

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '20000000-0000-4000-8000-000000000014'
     and status = 'delivered'
     and git_snapshot_cover_limit_zar = 99999999.00;$sql$,
  0,
  'P3R2-1g: no leg was born delivered with a forged snapshot of 99 999 999');

do $$ begin
  perform tap.p3_try($sql$update public.loads set status = 'active' where id = '10000000-0000-4000-8000-0000000000f8';$sql$);
  perform tap.p3_try($sql$update public.loads set status = 'delivered' where id = '10000000-0000-4000-8000-0000000000f8';$sql$);
end $$;

do $$ begin perform tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.loads set load_value_zar = 5000000.00, edit_reason = 'A reason long enough for the override rule' where id = '10000000-0000-4000-8000-0000000000f8' and status = 'delivered'$sql$); end $$;

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '10000000-0000-4000-8000-0000000000f8'
     and load_value_zar = 100000.00;$sql$,
  1,
  'P3R2-1h: the value of the load of the chain is unchanged (the forged snapshot did not raise the cover)');

-- management may not add a leg to a DELIVERED load (D2)
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$insert into public.legs (load_id, seq, transporter_id, vehicle_id, delivery_date, status) values ('10000000-0000-4000-8000-0000000000f6', 3, 'b0000000-0000-4000-8000-0000000000f1', 'f0000000-0000-4000-8000-0000000000f1', current_date + 10, 'planned')$sql$)), 'P3R2-1i: management may not add a leg to a delivered load');

-- management may not add a leg to a CANCELLED load (D2)
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$insert into public.legs (load_id, seq, transporter_id, vehicle_id, delivery_date, status) values ('10000000-0000-4000-8000-0000000000f7', 2, 'b0000000-0000-4000-8000-0000000000f1', 'f0000000-0000-4000-8000-0000000000f1', current_date + 10, 'planned')$sql$)), 'P3R2-1j: management may not add a leg to a cancelled load');

select tap.is_count($sql$
  select count(*) from public.legs
   where load_id in ('10000000-0000-4000-8000-0000000000f6',
                     '10000000-0000-4000-8000-0000000000f7')
     and seq > 2;$sql$,
  0,
  'P3R2-1k: no leg was added to the delivered load and none to the cancelled load');

-- ===========================================================================
-- N2: an override is bound to the vehicle, the value and the delivery date
-- it was granted for
--
-- The state of the closed load L2: the leg is on V1 (cover 500 000) and the
-- value of the load is 600 000 - the value is set by the POSTGRES SUPERUSER
-- with the triggers of the loads switched off, because that is the state the
-- backfill of the pre-PR3 data leaves behind (a load that is worth more than
-- the cover of the day of the delivery).
-- ===========================================================================
do $$
begin
  perform tap.p3_try($s$alter table public.loads disable trigger user;$s$);
  perform tap.p3_try($s$update public.loads set load_value_zar = 600000.00 where id = '10000000-0000-4000-8000-0000000000f2';$s$);
  perform tap.p3_try($s$alter table public.loads enable trigger user;$s$);
end
$$;

-- the grant: management, the switch on, a reason with ten visible characters
do $$ begin perform tap.p3_try($sql$
  insert into public.git_overrides (leg_id, reason)
  values ('20000000-0000-4000-8000-0000000000f2',
          'A reason long enough for the override rule');$sql$); end $$;

select tap.is_count($sql$
  select count(*) from public.git_overrides
   where leg_id = '20000000-0000-4000-8000-0000000000f2'
     and granted_vehicle_id = 'f0000000-0000-4000-8000-0000000000f1';$sql$,
  1,
  'P3R2-2a: the override records the vehicle of the leg at the moment of the grant');

select tap.is_count($sql$
  select count(*) from public.git_overrides
   where leg_id = '20000000-0000-4000-8000-0000000000f2'
     and granted_value_zar = 600000.00;$sql$,
  1,
  'P3R2-2b: the override records the value of the load at the moment of the grant');

select tap.is_count($sql$
  select count(*) from public.git_overrides
   where leg_id = '20000000-0000-4000-8000-0000000000f2'
     and granted_delivery_date = current_date + 10;$sql$,
  1,
  'P3R2-2c: the override records the delivery date of the leg at the moment of the grant');

-- the client may not name the granted values itself
do $$ begin perform tap.p3_try($sql$
  insert into public.git_overrides (leg_id, reason, granted_vehicle_id, granted_value_zar, granted_delivery_date)
  values ('20000000-0000-4000-8000-0000000000f3',
          'Another reason long enough for the rule', 'f0000000-0000-4000-8000-0000000000f2',
          123456.00, current_date + 500);$sql$); end $$;

select tap.is_count($sql$
  select count(*) from public.git_overrides
   where leg_id = '20000000-0000-4000-8000-0000000000f3'
     and granted_vehicle_id = 'f0000000-0000-4000-8000-0000000000f1'
     and granted_value_zar = 100000.00
     and granted_delivery_date = current_date + 10;$sql$,
  1,
  'P3R2-2d: the client may not name the granted values of an override (the server sets them)');

-- the client may not change the granted values afterwards
do $$ begin perform tap.p3_try($sql$
  update public.git_overrides set granted_value_zar = 123456.00
   where leg_id = '20000000-0000-4000-8000-0000000000f2';$sql$); end $$;

select tap.is_count($sql$
  select count(*) from public.git_overrides
   where leg_id = '20000000-0000-4000-8000-0000000000f2'
     and granted_value_zar = 600000.00;$sql$,
  1,
  'P3R2-2e: the granted values of an override may not be changed');

-- the swap of the leg onto a truck WITHOUT a policy: refused (the override
-- was granted for another truck)
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.legs set vehicle_id = 'f0000000-0000-4000-8000-0000000000f3', edit_reason = 'A reason long enough for the override rule' where id = '20000000-0000-4000-8000-0000000000f2'$sql$)), 'P3R2-2f: the swap of the leg onto a truck without a policy is refused (the override is bound to its truck)');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '20000000-0000-4000-8000-0000000000f2'
     and vehicle_id = 'f0000000-0000-4000-8000-0000000000f1';$sql$,
  1,
  'P3R2-2g: the leg still stands on its truck');

-- the raise of the value to 50 000 000: refused
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.loads set load_value_zar = 50000000.00, edit_reason = 'A reason long enough for the override rule' where id = '10000000-0000-4000-8000-0000000000f2'$sql$)), 'P3R2-2h: the raise of the value to 50 000 000 is refused (the override is bound to its value)');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '10000000-0000-4000-8000-0000000000f2'
     and load_value_zar = 600000.00;$sql$,
  1,
  'P3R2-2i: the value of the load is unchanged');

-- the move of the delivery date by +400 days: refused
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.legs set delivery_date = current_date + 410, edit_reason = 'A reason long enough for the override rule' where id = '20000000-0000-4000-8000-0000000000f2'$sql$)), 'P3R2-2j: the move of the delivery date by 400 days is refused (the override is bound to its date)');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '20000000-0000-4000-8000-0000000000f2'
     and delivery_date = current_date + 10;$sql$,
  1,
  'P3R2-2k: the delivery date of the leg is unchanged');

-- the raise of the value to 600 001 (one rand over the granted value): refused
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.loads set load_value_zar = 600001.00, edit_reason = 'A reason long enough for the override rule' where id = '10000000-0000-4000-8000-0000000000f2'$sql$)), 'P3R2-2l: the raise of the value to 600 001 is refused (the value is over the granted value)');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '10000000-0000-4000-8000-0000000000f2'
     and load_value_zar = 600000.00;$sql$,
  1,
  'P3R2-2m: the value of the load is unchanged');

-- the POSITIVE CONTROL: the value may be LOWERED - the truck and the date are
-- the ones of the grant and the value is under the granted value
do $$ begin perform tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.loads set load_value_zar = 550000.00, edit_reason = 'A reason long enough for the override rule' where id = '10000000-0000-4000-8000-0000000000f2'$sql$); end $$;

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '10000000-0000-4000-8000-0000000000f2'
     and load_value_zar = 550000.00;$sql$,
  1,
  'P3R2-2n: the lowering of the value to 550 000 is allowed (the override still counts)');

-- the POSITIVE CONTROL: a FRESH override for the state of the leg - and the
-- edit that follows it is allowed
do $$ begin perform tap.p3_try($sql$
  insert into public.git_overrides (leg_id, reason)
  values ('20000000-0000-4000-8000-0000000000f2',
          'A second reason long enough for the rule');$sql$); end $$;

do $$ begin perform tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.loads set load_value_zar = 500000.00, edit_reason = 'A reason long enough for the override rule' where id = '10000000-0000-4000-8000-0000000000f2'$sql$); end $$;

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '10000000-0000-4000-8000-0000000000f2'
     and load_value_zar = 500000.00;$sql$,
  1,
  'P3R2-2o: after a fresh override the edit of the value is allowed');

-- the same binding on an OPEN load: the override does not carry the swap of
-- the truck (the GIT check refuses it)
do $$ begin perform tap.p3_try($sql$
  insert into public.git_overrides (leg_id, reason)
  values ('20000000-0000-4000-8000-0000000000f3',
          'A reason long enough for the override rule');$sql$); end $$;

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.legs set vehicle_id = 'f0000000-0000-4000-8000-0000000000f3' where id = '20000000-0000-4000-8000-0000000000f3'$sql$)), 'P3R2-2p: the swap of the truck of an open leg is refused (the override is bound to its truck)');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '20000000-0000-4000-8000-0000000000f3'
     and vehicle_id = 'f0000000-0000-4000-8000-0000000000f1';$sql$,
  1,
  'P3R2-2q: the leg of the open load still stands on its truck');

-- ===========================================================================
-- N3: the check of a closed load ignores the expiry of the snapshot
--
-- The leg of L4 carries a snapshot whose expiry (current_date + 5) is BEFORE
-- the delivery date of the leg (current_date + 30).  That state is built by
-- the POSTGRES SUPERUSER with the triggers of the legs switched off: it is
-- the state that the backfill of the pre-PR3 data leaves behind (PR2 let the
-- renewal of a policy skip a delivered load).
-- ===========================================================================
do $$
begin
  perform tap.p3_try($s$alter table public.legs disable trigger user;$s$);
  perform tap.p3_try($s$update public.legs set git_snapshot_expiry = current_date + 5 where id = '20000000-0000-4000-8000-0000000000f4';$s$);
  perform tap.p3_try($s$alter table public.legs enable trigger user;$s$);
end
$$;

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '20000000-0000-4000-8000-0000000000f4'
     and git_snapshot_expiry < delivery_date;$sql$,
  1,
  'P3R2-3a: the fixture of item 3 stands (the expiry of the snapshot is before the delivery date)');

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.loads set load_value_zar = 400000.00, edit_reason = 'A reason long enough for the override rule' where id = '10000000-0000-4000-8000-0000000000f4'$sql$)), 'P3R2-3b: the management raise of a load whose snapshot expires before the delivery is refused');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '10000000-0000-4000-8000-0000000000f4'
     and load_value_zar = 100000.00;$sql$,
  1,
  'P3R2-3c: the value of the load of item 3 is unchanged');

-- the POSITIVE CONTROL: the expiry of the snapshot is AFTER the delivery date
-- and the value is under the cover: the edit is allowed
do $$ begin perform tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.loads set load_value_zar = 400000.00, edit_reason = 'A reason long enough for the override rule' where id = '10000000-0000-4000-8000-0000000000f5'$sql$); end $$;

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '10000000-0000-4000-8000-0000000000f5'
     and load_value_zar = 400000.00;$sql$,
  1,
  'P3R2-3d: the positive control of item 3 is allowed (the expiry is after the delivery date)');

-- a leg WITHOUT a snapshot on a closed load carries NO cover: the check
-- fails closed and the edit is refused
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.loads set load_value_zar = 400000.00, edit_reason = 'A reason long enough for the override rule' where id = '10000000-0000-4000-8000-0000000000f6'$sql$)), 'P3R2-3e: the raise of a load with a leg without a snapshot is refused (a NULL snapshot is no cover)');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '10000000-0000-4000-8000-0000000000f6'
     and load_value_zar = 100000.00;$sql$,
  1,
  'P3R2-3f: the value of the load with the leg without a snapshot is unchanged');

rollback;
