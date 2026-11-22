-- plan: 71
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
                  '10000000-0000-4000-8000-0000000000f5');$s$);

  -- THE REVIEW ROUND 4 (the must-fix T): a load may not be DELIVERED while
  -- any leg of it has no truck, so the close of L6 (the second leg has no
  -- truck) is refused.  The state that the rule closes - a DELIVERED load
  -- with a leg without a truck and without a snapshot - is a LEGACY state (a
  -- load that was delivered BEFORE PR3): it is built here the way the upgrade
  -- builds it (the triggers of the close are switched off for those
  -- statements).
  perform tap.p3_try($s$
    alter table public.loads disable trigger user;
    update public.loads set status = 'delivered'
     where id = '10000000-0000-4000-8000-0000000000f6';
    alter table public.loads enable trigger user;
    alter table public.legs disable trigger user;
    update public.legs set status = 'delivered',
                           git_snapshot_policy_number = 'GIT-A-001',
                           git_snapshot_cover_limit_zar = 500000.00,
                           git_snapshot_expiry = current_date + 3650
     where id = '20000000-0000-4000-8000-0000000000f6';
    update public.legs set status = 'delivered'
     where id = '20000000-0000-4000-8000-0000000000f7';
    alter table public.legs enable trigger user;$s$);

  perform tap.p3_try($s$
    update public.loads set status = 'cancelled'
     where id = '10000000-0000-4000-8000-0000000000f7';$s$);

  -- =========================================================================
  -- the fixtures of the OWNER REVIEW of N2 (cycle 2): the override is bound
  -- to its own truck, its own value and its own day
  --
  --   f0000000-...-0000000000f6  V6 - cover 50 000 (the truck with a SHORT
  --                              cover of item 4c)
  --   f0000000-...-0000000000f7  V7 - cover 100 000 (the truck of the load
  --                              whose value is above the cover - item 4b)
  --   10000000-...-0000000000f9  L9  - the OPEN load of item 4a (the truck V1
  --                              covers 500 000)
  --   10000000-...-0000000000fa  L10 - the OPEN load of item 4b (the value of
  --                              the load is ABOVE the cover of V7)
  --   10000000-...-0000000000fb  L11 - the OPEN load of item 4c (its leg has
  --                              NO truck)
  --   10000000-...-0000000000fc  L12 - the CLOSED load of item 4d (the cargo
  --                              was WITHIN the cover of the snapshot)
  --   20000000-...-0000000000f9  the leg of L9 (on V1)
  --   20000000-...-0000000000fa  the leg of L10 (on V7)
  --   20000000-...-0000000000fb  the leg of L11 (WITHOUT a truck)
  --   20000000-...-0000000000fc  the leg of L12 (on V1)
--   f0000000-...-0000000000f8  V8 - cover 50 000 (the truck that a grant
--                              NAMES on the closed load of the owner review
--                              of cycle 3)
--   f0000000-...-0000000000f9  V9 - NO policy at all (the other truck of the
--                              closed load of the owner review of cycle 3)
--   f0000000-...-0000000000fa  V10 - cover 500 000, expiry current_date + 4
--                              (the truck of the named day of the owner
--                              review of cycle 3)
--   10000000-...-0000000000fd  L13 - the CLOSED load of the owner review of
--                              cycle 3 (the cargo is worth 400 000)
--   10000000-...-0000000000fe  L14 - the OPEN load of the owner review of
--                              cycle 3 (the leg delivers on the third day)
--   10000000-...-0000000000ff  L15 - the load of the grant that names
--                              nothing (the owner review of cycle 3)
--   20000000-...-0000000000fd  the leg of L13 (on V1)
--   20000000-...-0000000000fe  the leg of L14 (on V10)
--   20000000-...-0000000000ff  the leg of L15 (on V1)
  -- =========================================================================
  perform tap.p3_try($s$
    insert into public.transporter_vehicles
      (id, transporter_id, registration, git_policy_number, git_insurer,
       git_cover_limit_zar, git_expiry, driver_licence_expiry)
    values ('f0000000-0000-4000-8000-0000000000f6', 'b0000000-0000-4000-8000-0000000000f1',
            'TEST-R2-06', 'GIT-R2-F', 'Test Insurer', 50000.00, current_date + 3650, current_date + 900),
           ('f0000000-0000-4000-8000-0000000000f7', 'b0000000-0000-4000-8000-0000000000f1',
            'TEST-R2-07', 'GIT-R2-G', 'Test Insurer', 100000.00, current_date + 3650, current_date + 900)
    on conflict (id) do nothing;$s$);

  perform tap.p3_try($s$
    insert into public.loads (id, kind, customer_id, load_value_zar, notes)
    values ('10000000-0000-4000-8000-0000000000f9', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't22 L9 - the open load of item 4a'),
           ('10000000-0000-4000-8000-0000000000fa', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't22 L10 - the open load of item 4b'),
           ('10000000-0000-4000-8000-0000000000fb', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't22 L11 - the open load with a leg without a truck (item 4c)'),
           ('10000000-0000-4000-8000-0000000000fc', 'LC', 'c0000000-0000-4000-8000-000000000001',
            400000.00, 't22 L12 - the closed load of item 4d')
    on conflict (id) do nothing;$s$);

  perform tap.p3_try($s$
    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date, status)
    values ('20000000-0000-4000-8000-0000000000f9', '10000000-0000-4000-8000-0000000000f9', 1,
            'b0000000-0000-4000-8000-0000000000f1', 'f0000000-0000-4000-8000-0000000000f1',
            current_date + 10, 'planned'),
           ('20000000-0000-4000-8000-0000000000fa', '10000000-0000-4000-8000-0000000000fa', 1,
            'b0000000-0000-4000-8000-0000000000f1', 'f0000000-0000-4000-8000-0000000000f7',
            current_date + 10, 'planned'),
           ('20000000-0000-4000-8000-0000000000fb', '10000000-0000-4000-8000-0000000000fb', 1,
            'b0000000-0000-4000-8000-0000000000f1', null,
            current_date + 10, 'planned'),
           ('20000000-0000-4000-8000-0000000000fc', '10000000-0000-4000-8000-0000000000fc', 1,
            'b0000000-0000-4000-8000-0000000000f1', 'f0000000-0000-4000-8000-0000000000f1',
            current_date + 10, 'planned')
    on conflict (id) do nothing;$s$);

  -- L9 is an OPEN (active) load with a truck and a value of 100 000 - the
  -- cover of V1 is 500 000, so the activation passes
  perform tap.p3_try($s$
    update public.loads set status = 'active'
     where id = '10000000-0000-4000-8000-0000000000f9';$s$);

  -- L12 is CLOSED: the snapshot of its leg is the cover of V1 (500 000) and
  -- the cargo of the load (400 000) is WITHIN that cover
  perform tap.p3_try($s$
    update public.loads set status = 'delivered'
     where id = '10000000-0000-4000-8000-0000000000fc';$s$);

  -- the value of L10 is ABOVE the cover of its truck (400 000 against the
  -- 100 000 of V7): that state is built by the POSTGRES SUPERUSER with the
  -- triggers of the loads switched off - it is the state that the backfill of
  -- the pre-PR3 data leaves behind (a load that is worth more than the cover
  -- of the day)
  perform tap.p3_try($s$alter table public.loads disable trigger user;$s$);
  perform tap.p3_try($s$update public.loads set load_value_zar = 400000.00 where id = '10000000-0000-4000-8000-0000000000fa';$s$);
  perform tap.p3_try($s$alter table public.loads enable trigger user;$s$);

  -- =========================================================================
  -- the fixtures of the OWNER REVIEW of N2 (cycle 3): the override NAMES the
  -- truck, the value and the day that it approves
  --
  --   f0000000-...-0000000000f8  V8  - cover 50 000 (the truck that a grant
  --                              NAMES on the closed load - the ordinary rule
  --                              refuses the cargo of 400 000 on it)
  --   f0000000-...-0000000000f9  V9  - NO policy at all (the OTHER truck of
  --                              the closed load)
  --   f0000000-...-0000000000fa  V10 - cover 500 000, expiry current_date + 4
  --                              (the truck of the named day: its policy does
  --                              NOT reach the day that the grant names)
  --   10000000-...-0000000000fd  L13 - the CLOSED load of item 5a (the cargo
  --                              is worth 400 000)
  --   10000000-...-0000000000fe  L14 - the OPEN load of item 5c (the leg
  --                              delivers on the third day)
  --   10000000-...-0000000000ff  L15 - the load of item 5b (the grant that
  --                              names nothing)
  --   20000000-...-0000000000fd  the leg of L13 (on V1)
  --   20000000-...-0000000000fe  the leg of L14 (on V10, the day is +3)
  --   20000000-...-0000000000ff  the leg of L15 (on V1)
  -- =========================================================================
  perform tap.p3_try($s$
    insert into public.transporter_vehicles
      (id, transporter_id, registration, git_policy_number, git_insurer,
       git_cover_limit_zar, git_expiry, driver_licence_expiry)
    values ('f0000000-0000-4000-8000-0000000000f8', 'b0000000-0000-4000-8000-0000000000f1',
            'TEST-R2-08', 'GIT-R2-H', 'Test Insurer', 50000.00, current_date + 3650, current_date + 900),
           ('f0000000-0000-4000-8000-0000000000f9', 'b0000000-0000-4000-8000-0000000000f1',
            'TEST-R2-09', null, null, null, null, current_date + 900),
           ('f0000000-0000-4000-8000-0000000000fa', 'b0000000-0000-4000-8000-0000000000f1',
            'TEST-R2-10', 'GIT-R2-J', 'Test Insurer', 500000.00, current_date + 4, current_date + 900)
    on conflict (id) do nothing;$s$);

  perform tap.p3_try($s$
    insert into public.loads (id, kind, customer_id, load_value_zar, notes)
    values ('10000000-0000-4000-8000-0000000000fd', 'LC', 'c0000000-0000-4000-8000-000000000001',
            400000.00, 't22 L13 - the closed load of item 5a'),
           ('10000000-0000-4000-8000-0000000000fe', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't22 L14 - the open load of item 5c'),
           ('10000000-0000-4000-8000-0000000000ff', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't22 L15 - the load of item 5b')
    on conflict (id) do nothing;$s$);

  perform tap.p3_try($s$
    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date, status)
    values ('20000000-0000-4000-8000-0000000000fd', '10000000-0000-4000-8000-0000000000fd', 1,
            'b0000000-0000-4000-8000-0000000000f1', 'f0000000-0000-4000-8000-0000000000f1',
            current_date + 10, 'planned'),
           ('20000000-0000-4000-8000-0000000000fe', '10000000-0000-4000-8000-0000000000fe', 1,
            'b0000000-0000-4000-8000-0000000000f1', 'f0000000-0000-4000-8000-0000000000fa',
            current_date + 3, 'planned'),
           ('20000000-0000-4000-8000-0000000000ff', '10000000-0000-4000-8000-0000000000ff', 1,
            'b0000000-0000-4000-8000-0000000000f1', 'f0000000-0000-4000-8000-0000000000f1',
            current_date + 10, 'planned')
    on conflict (id) do nothing;$s$);

  -- L13 is activated and CLOSED (the snapshot of its leg is the cover of V1),
  -- L14 and L15 are OPEN
  perform tap.p3_try($s$
    update public.loads set status = 'active'
     where id in ('10000000-0000-4000-8000-0000000000fd',
                  '10000000-0000-4000-8000-0000000000fe',
                  '10000000-0000-4000-8000-0000000000ff');$s$);

  perform tap.p3_try($s$
    update public.loads set status = 'delivered'
     where id = '10000000-0000-4000-8000-0000000000fd';$s$);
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

-- the client MAY name the granted values itself (the owner review of cycle 3:
-- a grant names the truck, the value and the day that it approves)
do $$ begin perform tap.p3_try($sql$
  insert into public.git_overrides (leg_id, reason, granted_vehicle_id, granted_value_zar, granted_delivery_date)
  values ('20000000-0000-4000-8000-0000000000f3',
          'Another reason long enough for the rule', 'f0000000-0000-4000-8000-0000000000f2',
          123456.00, current_date + 500);$sql$); end $$;

select tap.is_count($sql$
  select count(*) from public.git_overrides
   where leg_id = '20000000-0000-4000-8000-0000000000f3'
     and granted_vehicle_id = 'f0000000-0000-4000-8000-0000000000f2'
     and granted_value_zar = 123456.00
     and granted_delivery_date = current_date + 500;$sql$,
  1,
  'P3R2-2d: the client may name the truck, the value and the day of an override (all three are stored as named)');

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

-- ===========================================================================
-- N2 - THE OWNER REVIEW (cycle 2): the override is bound to its own truck,
--       its own value and its own day - and it is NOT a loophole
--
-- The finding of the owner (Tommy, the review of cycle 1):
--   private.git_override_covers() let ANY value through when the granted value
--   was under the cover of the snapshot OR when the leg had NO snapshot at
--   all.  An OPEN leg has no snapshot (the snapshot is taken at the close), so
--   on every open load an override covered ANY higher value.  And a grant on
--   a leg WITHOUT a truck (granted_vehicle_id is null) covered ANY truck
--   that was assigned later.  An override is granted for the EXACT truck,
--   the EXACT cargo value and the EXACT day: every change outside that (a
--   truck swap, a truck assigned, a higher value, a moved day) needs a fresh
--   override.
--
-- The design of the owner:
--   * granted_value_zar is the cargo value that Management APPROVES: the
--     client MAY name it on the insert (a number of at least 0) and when the
--     client names none the server stores the value of the load.  It is
--     FROZEN after the insert;
--   * granted_vehicle_id and granted_delivery_date are the SERVER's: they
--     are taken from the leg at the moment of the grant (the values of the
--     client are overwritten) and they are frozen;
--   * an override covers a leg ONLY while the leg is on the truck of the
--     grant (a grant of a leg without a truck does NOT cover a truck that is
--     assigned later) AND the leg delivers on the day of the grant AND the
--     value of the load is at most the granted value.  No other exception.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 4a: the OPEN load L9 - the truck V1 covers 500 000 and the management
--      grants 600 000 (the value the client names)
-- ---------------------------------------------------------------------------
do $$ begin perform tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$
  insert into public.git_overrides (leg_id, reason, granted_value_zar)
  values ('20000000-0000-4000-8000-0000000000f9',
          'Management approves a cargo value of 600 000 for this delivery',
          600000.00);$sql$); end $$;

select tap.is_count($sql$
  select count(*) from public.git_overrides
   where leg_id = '20000000-0000-4000-8000-0000000000f9'
     and granted_value_zar = 600000.00;$sql$,
  1,
  'P3R2-2r: the client may name the granted value of an override (600 000 is stored)');

-- the raise to 600 000 is allowed: the override covers that truck, that day
-- and that value
do $$ begin perform tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$
  update public.loads set load_value_zar = 600000.00,
                         edit_reason = 'A reason long enough for the override rule'
   where id = '10000000-0000-4000-8000-0000000000f9';$sql$); end $$;

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '10000000-0000-4000-8000-0000000000f9'
     and load_value_zar = 600000.00;$sql$,
  1,
  'P3R2-2s: the raise of the open load to the granted value of 600 000 is allowed');

-- the raise to 600 001 is REFUSED: the value is over the granted value (this
-- is the loophole of cycle 1 - an open leg has no snapshot, so the override
-- covered ANY value)
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$
  update public.loads set load_value_zar = 600001.00,
                         edit_reason = 'A reason long enough for the override rule'
   where id = '10000000-0000-4000-8000-0000000000f9';$sql$)),
  'P3R2-2t: the raise of the open load to 600 001 is refused (the value is over the granted value)');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '10000000-0000-4000-8000-0000000000f9'
     and load_value_zar = 600000.00;$sql$,
  1,
  'P3R2-2u: the value of the open load is unchanged (600 000)');

-- ---------------------------------------------------------------------------
-- 4b: the OPEN load L10 - the value of the load (400 000) is ABOVE the cover
--      of its truck (100 000) and the client names NO value: the server
--      stores the value of the load
-- ---------------------------------------------------------------------------
do $$ begin perform tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$
  insert into public.git_overrides (leg_id, reason)
  values ('20000000-0000-4000-8000-0000000000fa',
          'Management approves the cargo value of this delivery');$sql$); end $$;

select tap.is_count($sql$
  select count(*) from public.git_overrides
   where leg_id = '20000000-0000-4000-8000-0000000000fa'
     and granted_value_zar = 400000.00;$sql$,
  1,
  'P3R2-2v: the override of the open load stores the value of the load (400 000) when the client names none');

-- every raise above the granted value is refused
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$
  update public.loads set load_value_zar = 400001.00,
                         edit_reason = 'A reason long enough for the override rule'
   where id = '10000000-0000-4000-8000-0000000000fa';$sql$)),
  'P3R2-2w: the raise of the open load to 400 001 is refused (the value is over the granted value)');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '10000000-0000-4000-8000-0000000000fa'
     and load_value_zar = 400000.00;$sql$,
  1,
  'P3R2-2x: the value of the open load is unchanged (400 000)');

-- ---------------------------------------------------------------------------
-- 4c: the leg WITHOUT a truck - a grant of that leg does NOT cover a truck
--      that is assigned later
-- ---------------------------------------------------------------------------
do $$ begin perform tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$
  insert into public.git_overrides (leg_id, reason)
  values ('20000000-0000-4000-8000-0000000000fb',
          'Management approves the cargo value of this delivery');$sql$); end $$;

select tap.is_count($sql$
  select count(*) from public.git_overrides
   where leg_id = '20000000-0000-4000-8000-0000000000fb'
     and granted_vehicle_id is null;$sql$,
  1,
  'P3R2-2y: the override of a leg without a truck records no truck');

-- the assignment of the truck with the SHORT cover (50 000) is refused: the
-- grant of a leg without a truck does not carry the assignment of a truck
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$
  update public.legs set vehicle_id = 'f0000000-0000-4000-8000-0000000000f6'
   where id = '20000000-0000-4000-8000-0000000000fb';$sql$)),
  'P3R2-2z: the assignment of a truck to a leg with a grant of a leg without a truck is refused');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '20000000-0000-4000-8000-0000000000fb'
     and vehicle_id is null;$sql$,
  1,
  'P3R2-2aa: the leg still has no truck');

-- the value is lowered to 40 000: the normal rule allows it (there is no
-- truck on the leg, so there is nothing to check)
do $$ begin perform tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$
  update public.loads set load_value_zar = 40000.00,
                         edit_reason = 'A reason long enough for the override rule'
   where id = '10000000-0000-4000-8000-0000000000fb';$sql$); end $$;

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '10000000-0000-4000-8000-0000000000fb'
     and load_value_zar = 40000.00;$sql$,
  1,
  'P3R2-2ab: the value of the load is lowered to 40 000 (the normal rule allows it)');

-- now the truck with the short cover may be assigned (40 000 is within the
-- cover of 50 000)
do $$ begin perform tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$
  update public.legs set vehicle_id = 'f0000000-0000-4000-8000-0000000000f6'
   where id = '20000000-0000-4000-8000-0000000000fb';$sql$); end $$;

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '20000000-0000-4000-8000-0000000000fb'
     and vehicle_id = 'f0000000-0000-4000-8000-0000000000f6';$sql$,
  1,
  'P3R2-2ac: the truck is assigned (the normal rule allows it now)');

-- a FRESH override for that truck, that value and that day
do $$ begin perform tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$
  insert into public.git_overrides (leg_id, reason, granted_value_zar)
  values ('20000000-0000-4000-8000-0000000000fb',
          'Management approves 60 000 for the truck of this delivery',
          60000.00);$sql$); end $$;

select tap.is_count($sql$
  select count(*) from public.git_overrides
   where leg_id = '20000000-0000-4000-8000-0000000000fb'
     and granted_vehicle_id = 'f0000000-0000-4000-8000-0000000000f6'
     and granted_value_zar = 60000.00
     and granted_delivery_date = current_date + 10;$sql$,
  1,
  'P3R2-2ad: the fresh override records the truck of the leg, the named value and the day of the leg');

-- the raise to 60 000 is allowed: the fresh override covers the truck, the
-- value and the day
do $$ begin perform tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$
  update public.loads set load_value_zar = 60000.00,
                         edit_reason = 'A reason long enough for the override rule'
   where id = '10000000-0000-4000-8000-0000000000fb';$sql$); end $$;

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '10000000-0000-4000-8000-0000000000fb'
     and load_value_zar = 60000.00;$sql$,
  1,
  'P3R2-2ae: the raise to 60 000 is allowed (the fresh override covers the truck, the value and the day)');

-- ---------------------------------------------------------------------------
-- 4d: the CLOSED load L12 - the cargo (400 000) was WITHIN the cover of the
--      snapshot (500 000) at the moment of the grant
-- ---------------------------------------------------------------------------
do $$ begin perform tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$
  insert into public.git_overrides (leg_id, reason)
  values ('20000000-0000-4000-8000-0000000000fc',
          'Management approves the cargo value of this delivery');$sql$); end $$;

select tap.is_count($sql$
  select count(*) from public.git_overrides
   where leg_id = '20000000-0000-4000-8000-0000000000fc'
     and granted_value_zar = 400000.00;$sql$,
  1,
  'P3R2-2af: the override of the closed load stores the value of the load (400 000)');

-- the raise above the granted value AND above the cover is refused
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$
  update public.loads set load_value_zar = 600000.00,
                         edit_reason = 'A reason long enough for the override rule'
   where id = '10000000-0000-4000-8000-0000000000fc';$sql$)),
  'P3R2-2ag: the raise above the granted value and above the cover is refused');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '10000000-0000-4000-8000-0000000000fc'
     and load_value_zar = 400000.00;$sql$,
  1,
  'P3R2-2ah: the value of the closed load is unchanged (400 000)');

-- a FRESH override that names the value lets the raise through
do $$ begin perform tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$
  insert into public.git_overrides (leg_id, reason, granted_value_zar)
  values ('20000000-0000-4000-8000-0000000000fc',
          'Management approves 600 000 for this delivery after the close',
          600000.00);$sql$); end $$;

do $$ begin perform tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$
  update public.loads set load_value_zar = 600000.00,
                         edit_reason = 'A reason long enough for the override rule'
   where id = '10000000-0000-4000-8000-0000000000fc';$sql$); end $$;

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '10000000-0000-4000-8000-0000000000fc'
     and load_value_zar = 600000.00;$sql$,
  1,
  'P3R2-2ai: after a fresh override that names 600 000 the raise of the closed load is allowed');

-- ---------------------------------------------------------------------------
-- 4e: the granted values are FROZEN - the truck and the day may not be
--      changed, and the named value may not be negative
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  begin
    update public.git_overrides
       set granted_vehicle_id = 'f0000000-0000-4000-8000-0000000000f2'
     where leg_id = '20000000-0000-4000-8000-0000000000f2';
    raise exception 'the granted truck of the override was changed';
  exception when others then
    if sqlerrm = 'the granted truck of the override was changed' then
      raise exception 'the granted truck of the override was changed';
    end if;
  end $$;
  select true;$sql$,
  'P3R2-2aj: the granted truck of an override may not be changed');

select tap.is_count($sql$
  select count(*) from public.git_overrides
   where leg_id = '20000000-0000-4000-8000-0000000000f2'
     and granted_vehicle_id is distinct from 'f0000000-0000-4000-8000-0000000000f1';$sql$,
  0,
  'P3R2-2ak: the granted truck of the override is unchanged');

select tap.is_true($sql$
  do $$
  begin
    update public.git_overrides
       set granted_delivery_date = current_date + 500
     where leg_id = '20000000-0000-4000-8000-0000000000f2';
    raise exception 'the granted day of the override was changed';
  exception when others then
    if sqlerrm = 'the granted day of the override was changed' then
      raise exception 'the granted day of the override was changed';
    end if;
  end $$;
  select true;$sql$,
  'P3R2-2al: the granted day of an override may not be changed');

select tap.is_count($sql$
  select count(*) from public.git_overrides
   where leg_id = '20000000-0000-4000-8000-0000000000f2'
     and granted_delivery_date is distinct from current_date + 10;$sql$,
  0,
  'P3R2-2am: the granted day of the override is unchanged');

-- a named value may not be negative
select tap.is_true($sql$
  do $$
  begin
    insert into public.git_overrides (leg_id, reason, granted_value_zar)
    values ('20000000-0000-4000-8000-0000000000f5',
            'Management approves a cargo value for this delivery',
            -1.00);
    raise exception 'an override with a negative granted value was stored';
  exception when others then
    if sqlerrm = 'an override with a negative granted value was stored' then
      raise exception 'an override with a negative granted value was stored';
    end if;
  end $$;
  select true;$sql$,
  'P3R2-2an: a negative granted value is refused');

select tap.is_count($sql$
  select count(*) from public.git_overrides
   where leg_id = '20000000-0000-4000-8000-0000000000f5'
     and (granted_value_zar is null or granted_value_zar < 0);$sql$,
  0,
  'P3R2-2ao: no override with a negative or missing granted value is stored');

-- ===========================================================================
-- N2 - THE OWNER REVIEW (cycle 3): THE OVERRIDE NAMES THE TRUCK, THE VALUE
--       AND THE DAY THAT IT APPROVES
--
-- THE FINDING OF THE OWNER (Tommy, the review of cycle 2):
--   the fix of cycle 2 took the truck, the value and the day of the grant from
--   the leg AT THE MOMENT OF THE GRANT, so an override could never
--   PRE-APPROVE a truck (or a day) that is not on the leg yet.  The PR1
--   behaviour was gone with it: a management override may let a blocked truck
--   ASSIGNMENT through, but after cycle 2 the grant of a leg without a truck
--   covered no truck at all and the short-cover truck could not be assigned
--   without a grant that named it - a chicken-and-egg that no client could
--   get out of.
--
-- THE DESIGN OF THE OWNER:
--   * the management MAY name each of the three values of the grant on the
--     insert: granted_vehicle_id (the truck that the grant approves),
--     granted_value_zar (the cargo value that it approves) and
--     granted_delivery_date (the day that it approves);
--   * a column that the client does NOT name is filled by the SERVER from the
--     leg and the load at the moment of the grant (the truck of the leg, the
--     value of the load, the day of the leg);
--   * all three are FROZEN after the insert - a grant is not a field that
--     anybody may move (the value and the day are proved by P3R2-2e and
--     P3R2-2al below);
--   * the truck that is named has to be a truck that EXISTS;
--   * the rule of the cover is the rule of cycle 2 and it does NOT change:
--     the leg is on the truck of the grant AND the leg delivers on the day of
--     the grant AND the value of the load is at most the granted value.  A
--     grant of a leg without a truck still covers no truck at all.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 5a: the CLOSED load L13 - the grant NAMES the truck (the ordinary rule
--      refuses the cargo of 400 000 on the truck V8, which covers 50 000)
-- ---------------------------------------------------------------------------
do $$ begin perform tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$
  insert into public.git_overrides (leg_id, reason, granted_vehicle_id)
  values ('20000000-0000-4000-8000-0000000000fd',
          'Management approves the truck TEST-R2-08 for this delivery after the close',
          'f0000000-0000-4000-8000-0000000000f8');$sql$); end $$;

select tap.is_count($sql$
  select count(*) from public.git_overrides
   where leg_id = '20000000-0000-4000-8000-0000000000fd'
     and granted_vehicle_id = 'f0000000-0000-4000-8000-0000000000f8';$sql$,
  1,
  'P3R2-2ap: the grant that NAMES a truck is stored with that truck');

-- the swap of the closed leg onto the NAMED truck (the switch is on and the
-- edit carries a reason)
do $$ begin perform tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$
  update public.legs set vehicle_id = 'f0000000-0000-4000-8000-0000000000f8',
                         edit_reason = 'A reason long enough for the override rule'
   where id = '20000000-0000-4000-8000-0000000000fd';$sql$); end $$;

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '20000000-0000-4000-8000-0000000000fd'
     and vehicle_id = 'f0000000-0000-4000-8000-0000000000f8';$sql$,
  1,
  'P3R2-2aq: the swap of the closed leg onto the NAMED truck is allowed');

-- the swap onto ANOTHER truck is refused: the grant names one truck only and
-- the truck V9 has no policy at all
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$
  update public.legs set vehicle_id = 'f0000000-0000-4000-8000-0000000000f9',
                         edit_reason = 'A reason long enough for the override rule'
   where id = '20000000-0000-4000-8000-0000000000fd';$sql$)),
  'P3R2-2ar: the swap of the closed leg onto ANOTHER truck is refused');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '20000000-0000-4000-8000-0000000000fd'
     and vehicle_id = 'f0000000-0000-4000-8000-0000000000f8';$sql$,
  1,
  'P3R2-2as: the closed leg still stands on the truck of the grant');

-- the granted truck is FROZEN
select tap.is_true($sql$
  do $$
  begin
    update public.git_overrides
       set granted_vehicle_id = 'f0000000-0000-4000-8000-0000000000f9'
     where leg_id = '20000000-0000-4000-8000-0000000000fd';
    raise exception 'the granted truck of the override was changed';
  exception when others then
    if sqlerrm = 'the granted truck of the override was changed' then
      raise exception 'the granted truck of the override was changed';
    end if;
  end $$;
  select true;$sql$,
  'P3R2-2at: the granted truck of an override may not be changed');

select tap.is_count($sql$
  select count(*) from public.git_overrides
   where leg_id = '20000000-0000-4000-8000-0000000000fd'
     and granted_vehicle_id = 'f0000000-0000-4000-8000-0000000000f8';$sql$,
  1,
  'P3R2-2au: the granted truck of the override is unchanged');

-- ---------------------------------------------------------------------------
-- 5b: the grant that names NOTHING - the server fills the three values from
--      the leg and from the load at the moment of the grant
-- ---------------------------------------------------------------------------
do $$ begin perform tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$
  insert into public.git_overrides (leg_id, reason)
  values ('20000000-0000-4000-8000-0000000000ff',
          'Management approves the cargo value of this delivery');$sql$); end $$;

select tap.is_count($sql$
  select count(*) from public.git_overrides
   where leg_id = '20000000-0000-4000-8000-0000000000ff'
     and granted_vehicle_id = 'f0000000-0000-4000-8000-0000000000f1'
     and granted_value_zar = 100000.00
     and granted_delivery_date = current_date + 10;$sql$,
  1,
  'P3R2-2av: the grant that names nothing is filled by the server (the truck of the leg, the value of the load, the day of the leg)');

-- ---------------------------------------------------------------------------
-- 5c: the grant that NAMES the day - the policy of the truck V10 expires on
--      the fourth day, so only the grant carries the fifth day
-- ---------------------------------------------------------------------------
do $$ begin perform tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$
  insert into public.git_overrides (leg_id, reason, granted_delivery_date)
  values ('20000000-0000-4000-8000-0000000000fe',
          'Management approves the delivery on the fifth day for this load',
          current_date + 5);$sql$); end $$;

select tap.is_count($sql$
  select count(*) from public.git_overrides
   where leg_id = '20000000-0000-4000-8000-0000000000fe'
     and granted_delivery_date = current_date + 5;$sql$,
  1,
  'P3R2-2aw: the grant that NAMES a day is stored with that day');

-- the move of the delivery date to the NAMED day is allowed
do $$ begin perform tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$
  update public.legs set delivery_date = current_date + 5,
                         edit_reason = 'A reason long enough for the override rule'
   where id = '20000000-0000-4000-8000-0000000000fe';$sql$); end $$;

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '20000000-0000-4000-8000-0000000000fe'
     and delivery_date = current_date + 5;$sql$,
  1,
  'P3R2-2ax: the move of the delivery date to the NAMED day is allowed');

-- the move to the day after it is refused: the grant names one day only and
-- the policy of the truck expired on the fourth day
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$
  update public.legs set delivery_date = current_date + 6,
                         edit_reason = 'A reason long enough for the override rule'
   where id = '20000000-0000-4000-8000-0000000000fe';$sql$)),
  'P3R2-2ay: the move of the delivery date to the day after the named day is refused');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '20000000-0000-4000-8000-0000000000fe'
     and delivery_date = current_date + 5;$sql$,
  1,
  'P3R2-2az: the delivery date of the leg is unchanged');

-- ---------------------------------------------------------------------------
-- 5d: the grant that NAMES a truck that does not exist is refused
-- ---------------------------------------------------------------------------
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$
  insert into public.git_overrides (leg_id, reason, granted_vehicle_id)
  values ('20000000-0000-4000-8000-0000000000ff',
          'Management approves a truck that does not exist for this delivery',
          'f0000000-0000-4000-8000-0000000000ee');$sql$)),
  'P3R2-2ba: the grant that names a truck that does not exist is refused');

select tap.is_count($sql$
  select count(*) from public.git_overrides
   where leg_id = '20000000-0000-4000-8000-0000000000ff';$sql$,
  1,
  'P3R2-2bb: only the one proper grant of the leg is stored');

rollback;
