-- plan: 43
-- tests/24_pr3_review_r4.sql
--
-- PR3 - REVIEW ROUND 4 (Dennis, the review at head 4cab289): the must-fix T
-- (a truckless leg skips the GIT check) and the decision of Max (every
-- override that exists at the upgrade is VOIDED), with the should-fix S2 (the
-- grant-time transporter fallback).
--
-- THE ROOT CAUSE OF EVERY BLOCK:
--
--   T - private.git_check_leg() returns EARLY when the leg has no truck
--        (100700:472-475) and no rule stopped a leg from losing its truck:
--        the state "an active load with a leg without a truck" was reachable
--        and every check that reads the legs of a load SKIPPED that leg.  A
--        load was raised to R9M and delivered or cancelled with no truck and
--        an EMPTY insurance snapshot (Dennis, p3r3b and p3r3d).
--        THE FIX: (a) the truck of a leg may not be CLEARED once its load is
--        active or closed, (b) a load may not be DELIVERED while a leg of it
--        has no truck, (c) the activation needs a truck on every leg, (d) a
--        leg without a truck may not be INSERTED onto an active load, (e) the
--        GIT check FAILS CLOSED on a truckless leg of an active load and (f)
--        a CANCEL that changes the value is refused while a leg has no truck.
--        A CANCEL is never blocked.
--
--   MAX'S DECISION - the migration 101000 backfilled granted_policy_* from
--        the CURRENT policy of the truck of every grant that was already
--        there, not from the policy at the GRANT time (Dennis,
--        upgrade-backfill-m2): a legacy blanket grant could carry a cover that
--        was cut after the grant.  THE DECISION: every override that EXISTS
--        when 101100 runs is VOIDED (voided_at + voided_reason, the server's
--        columns).  A voided override counts for nothing and no client may
--        set or clear the voiding.
--
--   S2 - the grant-time transporter fallback took the FIRST leg by seq, even
--        when the transporter of THAT leg is NULL: the fallback found
--        nothing and the check of the transporter of the truck was skipped.
--        THE FIX: the fallback takes the first sibling leg with a NON-NULL
--        transporter (the first one by seq).
--
-- House rules of this file (the house rules of tests/23_pr3_review_r3.sql):
--   * every assertion decides on a STORED value, on a CATALOG fact or on a
--     REFUSAL - never on "no error" alone;
--   * a write that has to be refused may be refused with an error or it may be
--     ignored silently by the RLS - in both cases the STORED value decides;
--   * every row is made up.
--
-- The fixtures (all synthetic):
--   b4000000-...-000000000001  Test Transporter R4 (the transporter of the
--                              whole file)
--   b4000000-...-000000000002  Test Transporter R4 Other (another transporter)
--   f4000000-...-000000000001  V1 - cover 500 000, expiry +3650
--   f4000000-...-000000000002  V2 - cover 500 000, expiry +3650
--   f4000000-...-000000000003  V3 - cover 500 000, expiry +3650 (the truck of
--                              ANOTHER transporter - the should-fix S2)
--   14000000-...-000000000001  L1 - ACTIVE, value 100 000 (the clearing of the
--                              truck, as operations and as management)
--   14000000-...-000000000002  L2 - ACTIVE, value 100 000 (p3r3b: the clear
--                              and the raise to 9 000 000)
--   14000000-...-000000000003  L3 - DRAFT with a TRUCKLESS leg (p3r3d: the
--                              delivery at 9 000 000 and at a low value)
--   14000000-...-000000000004  L4 - DRAFT with a TRUCKLESS leg (the
--                              activation)
--   14000000-...-000000000005  L5 - ACTIVE ML with two legs (the insert of a
--                              truckless leg onto an active load)
--   14000000-...-000000000006  L6 - ACTIVE with a FORCED truckless leg (the
--                              guard that fails closed)
--   14000000-...-000000000007  L7 - DRAFT, no leg (the cancel of an
--                              untouched draft)
--   14000000-...-000000000008  L8 - DRAFT with a truckless leg (the cancel of
--                              a draft with truckless legs)
--   14000000-...-000000000009  L9 - ACTIVE (the cancel of an active load
--                              without a change of the value)
--   14000000-...-00000000000a  LA - ACTIVE (the positive control: a normal
--                              delivery within the cover)
--   14000000-...-00000000000b  LS - DRAFT with two legs: the first one has NO
--                              transporter, the second one has (the should-fix
--                              S2)
--   24000000-...-000000000001  the leg of L1 (on V1)
--   24000000-...-000000000002  the leg of L2 (on V1)
--   24000000-...-000000000003  the leg of L3 (NO truck)
--   24000000-...-000000000004  the leg of L4 (NO truck)
--   24000000-...-000000000005  the first leg of L5 (on V1)
--   24000000-...-000000000006  the leg of L6 (on V1 - the truck is forced off)
--   24000000-...-000000000008  the leg of L8 (NO truck)
--   24000000-...-000000000009  the leg of L9 (on V2)
--   24000000-...-00000000000a  the leg of LA (on V1)
--   24000000-...-00000000000b  the second leg of L5 (on V2)
--   24000000-...-00000000000c  the first leg of LS (NO transporter, NO truck)
--   24000000-...-00000000000d  the second leg of LS (on V1)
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
    values ('b4000000-0000-4000-8000-000000000001', 'Test Transporter R4', 'TR-R4',
            'Test Transporter R4', 'draft'),
           ('b4000000-0000-4000-8000-000000000002', 'Test Transporter R4 Other', 'TR-R4B',
            'Test Transporter R4 Other', 'draft')
    on conflict (id) do nothing;$s$);

  perform tap.p3_try($s$
    insert into public.transporter_vehicles
      (id, transporter_id, registration, git_policy_number, git_insurer,
       git_cover_limit_zar, git_expiry, driver_licence_expiry)
    values ('f4000000-0000-4000-8000-000000000001', 'b4000000-0000-4000-8000-000000000001',
            'TEST-R4-01', 'GIT-R4-A', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
           ('f4000000-0000-4000-8000-000000000002', 'b4000000-0000-4000-8000-000000000001',
            'TEST-R4-02', 'GIT-R4-B', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
           ('f4000000-0000-4000-8000-000000000003', 'b4000000-0000-4000-8000-000000000002',
            'TEST-R4-03', 'GIT-R4-C', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900)
    on conflict (id) do nothing;$s$);

  perform tap.p3_try($s$
    insert into public.loads (id, kind, customer_id, load_value_zar, notes)
    values ('14000000-0000-4000-8000-000000000001', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't24 L1 - the clearing of the truck'),
           ('14000000-0000-4000-8000-000000000002', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't24 L2 - p3r3b'),
           ('14000000-0000-4000-8000-000000000003', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't24 L3 - p3r3d'),
           ('14000000-0000-4000-8000-000000000004', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't24 L4 - the activation'),
           ('14000000-0000-4000-8000-000000000005', 'ML', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't24 L5 - the insert of a truckless leg'),
           ('14000000-0000-4000-8000-000000000006', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't24 L6 - the guard'),
           ('14000000-0000-4000-8000-000000000007', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't24 L7 - the cancel of an untouched draft'),
           ('14000000-0000-4000-8000-000000000008', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't24 L8 - the cancel of a draft with truckless legs'),
           ('14000000-0000-4000-8000-000000000009', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't24 L9 - the cancel of an active load'),
           ('14000000-0000-4000-8000-00000000000a', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't24 LA - the positive control'),
           ('14000000-0000-4000-8000-00000000000b', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't24 LS - the fallback of S2')
    on conflict (id) do nothing;$s$);

  perform tap.p3_try($s$
    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date, status)
    values ('24000000-0000-4000-8000-000000000001', '14000000-0000-4000-8000-000000000001', 1,
            'b4000000-0000-4000-8000-000000000001', 'f4000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned'),
           ('24000000-0000-4000-8000-000000000002', '14000000-0000-4000-8000-000000000002', 1,
            'b4000000-0000-4000-8000-000000000001', 'f4000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned'),
           ('24000000-0000-4000-8000-000000000003', '14000000-0000-4000-8000-000000000003', 1,
            'b4000000-0000-4000-8000-000000000001', null,
            current_date + 10, 'planned'),
           ('24000000-0000-4000-8000-000000000004', '14000000-0000-4000-8000-000000000004', 1,
            'b4000000-0000-4000-8000-000000000001', null,
            current_date + 10, 'planned'),
           ('24000000-0000-4000-8000-000000000005', '14000000-0000-4000-8000-000000000005', 1,
            'b4000000-0000-4000-8000-000000000001', 'f4000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned'),
           ('24000000-0000-4000-8000-000000000006', '14000000-0000-4000-8000-000000000006', 1,
            'b4000000-0000-4000-8000-000000000001', 'f4000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned'),
           ('24000000-0000-4000-8000-000000000008', '14000000-0000-4000-8000-000000000008', 1,
            'b4000000-0000-4000-8000-000000000001', null,
            current_date + 10, 'planned'),
           ('24000000-0000-4000-8000-000000000009', '14000000-0000-4000-8000-000000000009', 1,
            'b4000000-0000-4000-8000-000000000001', 'f4000000-0000-4000-8000-000000000002',
            current_date + 10, 'planned'),
           ('24000000-0000-4000-8000-00000000000a', '14000000-0000-4000-8000-00000000000a', 1,
            'b4000000-0000-4000-8000-000000000001', 'f4000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned'),
           ('24000000-0000-4000-8000-00000000000b', '14000000-0000-4000-8000-000000000005', 2,
            'b4000000-0000-4000-8000-000000000001', 'f4000000-0000-4000-8000-000000000002',
            current_date + 11, 'planned'),
           ('24000000-0000-4000-8000-00000000000c', '14000000-0000-4000-8000-00000000000b', 1,
            null, null,
            current_date + 10, 'planned'),
           ('24000000-0000-4000-8000-00000000000d', '14000000-0000-4000-8000-00000000000b', 2,
            'b4000000-0000-4000-8000-000000000001', 'f4000000-0000-4000-8000-000000000001',
            current_date + 11, 'planned')
    on conflict (id) do nothing;$s$);

  -- the loads that are ACTIVE
  perform tap.p3_try($s$
    update public.loads set status = 'active'
     where id in ('14000000-0000-4000-8000-000000000001',
                  '14000000-0000-4000-8000-000000000002',
                  '14000000-0000-4000-8000-000000000005',
                  '14000000-0000-4000-8000-000000000006',
                  '14000000-0000-4000-8000-000000000009',
                  '14000000-0000-4000-8000-00000000000a');$s$);
end
$$;

-- ===========================================================================
-- T-a: the truck of a leg may not be CLEARED once its load is active
-- ===========================================================================
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.legs set vehicle_id = null where id = '24000000-0000-4000-8000-000000000001'$sql$)), 'P3R4-1a: operations may not clear the truck of the leg of an active load');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '24000000-0000-4000-8000-000000000001'
     and vehicle_id = 'f4000000-0000-4000-8000-000000000001';$sql$,
  1,
  'P3R4-1b: the leg of L1 still has its truck');

-- as management (the switch is on and a reason is written)
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.legs set vehicle_id = null, edit_reason = 'A reason that holds enough letters' where id = '24000000-0000-4000-8000-000000000001'$sql$)), 'P3R4-1c: management may not clear the truck of the leg of an active load');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '24000000-0000-4000-8000-000000000001'
     and vehicle_id = 'f4000000-0000-4000-8000-000000000001';$sql$,
  1,
  'P3R4-1d: the leg of L1 still has its truck after the management statement');

-- ===========================================================================
-- T-b and T-f: p3r3b - the clear of the truck and the raise to 9 000 000
--
-- The repro of Dennis: the truck of the leg of an active load is cleared and
-- the load is delivered at 9 000 000.  The clear is refused now, so the
-- delivery with the raise is refused as well.
-- ===========================================================================
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.legs set vehicle_id = null where id = '24000000-0000-4000-8000-000000000002'$sql$)), 'P3R4-2a: operations may not clear the truck of the leg of L2');

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'delivered', load_value_zar = 9000000.00 where id = '14000000-0000-4000-8000-000000000002'$sql$)), 'P3R4-2b: the delivery of L2 with the value of 9 000 000 is refused');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '14000000-0000-4000-8000-000000000002'
     and status = 'active'
     and load_value_zar = 100000.00;$sql$,
  1,
  'P3R4-2c: L2 is still active with its old value');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '24000000-0000-4000-8000-000000000002'
     and vehicle_id = 'f4000000-0000-4000-8000-000000000001';$sql$,
  1,
  'P3R4-2d: the leg of L2 still has its truck');

-- the control of Dennis: the same raise with the truck STILL on is refused
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set load_value_zar = 9000000.00 where id = '14000000-0000-4000-8000-000000000002'$sql$)), 'P3R4-2e: the plain raise of the value of L2 to 9 000 000 is refused (the control)');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '14000000-0000-4000-8000-000000000002'
     and load_value_zar = 100000.00;$sql$,
  1,
  'P3R4-2f: the value of L2 is unchanged after the refused raise');

-- ===========================================================================
-- T-b: p3r3d - a DRAFT with a truckless leg may not be delivered
-- ===========================================================================
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'delivered', load_value_zar = 9000000.00 where id = '14000000-0000-4000-8000-000000000003'$sql$)), 'P3R4-3a: the delivery of L3 at 9 000 000 is refused (the leg of L3 has no truck)');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '14000000-0000-4000-8000-000000000003'
     and status = 'draft'
     and load_value_zar = 100000.00;$sql$,
  1,
  'P3R4-3b: L3 is still a draft with its old value');

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'delivered' where id = '14000000-0000-4000-8000-000000000003'$sql$)), 'P3R4-3c: the delivery of L3 at a low value is refused as well (the leg of L3 has no truck)');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '14000000-0000-4000-8000-000000000003'
     and status = 'draft';$sql$,
  1,
  'P3R4-3d: L3 is still a draft');

-- ===========================================================================
-- T-c: the activation of a draft needs a truck on every leg
--
-- THE FINDING OF THIS FILE: this rule is ALREADY enforced by the migration
-- 101000 (the activation refuses a leg without a vehicle), so the assertion
-- is GREEN before the fix of this round.  It is kept - it is the rule of the
-- owner - and the count of the red assertions does NOT include it.
-- ===========================================================================
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'active' where id = '14000000-0000-4000-8000-000000000004'$sql$)), 'P3R4-4a: the activation of L4 is refused (the leg of L4 has no truck)');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '14000000-0000-4000-8000-000000000004'
     and status = 'draft';$sql$,
  1,
  'P3R4-4b: L4 is still a draft');

-- ===========================================================================
-- T-d: a truckless leg may not be added to an ACTIVE load
-- ===========================================================================
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date, status) values ('24000000-0000-4000-8000-00000000000e', '14000000-0000-4000-8000-000000000005', 3, 'b4000000-0000-4000-8000-000000000001', null, current_date + 12, 'planned')$sql$)), 'P3R4-5a: operations may not add a leg without a truck to the active load L5');

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date, status) values ('24000000-0000-4000-8000-00000000000f', '14000000-0000-4000-8000-000000000005', 4, 'b4000000-0000-4000-8000-000000000001', null, current_date + 13, 'planned')$sql$)), 'P3R4-5b: management may not add a leg without a truck to the active load L5');

select tap.is_count($sql$
  select count(*) from public.legs
   where load_id = '14000000-0000-4000-8000-000000000005';$sql$,
  2,
  'P3R4-5c: L5 still has its two legs');

-- ===========================================================================
-- T-e: the guard that FAILS CLOSED on a truckless leg of an active load
--
-- The truck of the leg of L6 is FORCED off as postgres, with the triggers of
-- the legs switched off for that one statement: the rule (a) refuses the
-- clearing, and this state is the one that a LEGACY row or a direct write to
-- the table can leave behind.  The rule (e) has to fail closed on it: the
-- raise of the value of L6 is refused even then.
-- ===========================================================================
do $$ begin perform tap.p3_try($sql$
  alter table public.legs disable trigger user;
  update public.legs set vehicle_id = null where id = '24000000-0000-4000-8000-000000000006';
  alter table public.legs enable trigger user;$sql$); end $$;

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '24000000-0000-4000-8000-000000000006'
     and vehicle_id is null;$sql$,
  1,
  'P3R4-6a: the leg of L6 has NO truck (the state that was forced in)');

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set load_value_zar = 9000000.00 where id = '14000000-0000-4000-8000-000000000006'$sql$)), 'P3R4-6b: operations may not raise the value of an active load with a truckless leg');

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.loads set load_value_zar = 9000000.00, edit_reason = 'A reason that holds enough letters' where id = '14000000-0000-4000-8000-000000000006'$sql$)), 'P3R4-6c: management may not raise the value of an active load with a truckless leg');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '14000000-0000-4000-8000-000000000006'
     and load_value_zar = 100000.00;$sql$,
  1,
  'P3R4-6d: the value of L6 is unchanged');

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'cancelled', load_value_zar = 9000000.00 where id = '14000000-0000-4000-8000-000000000006'$sql$)), 'P3R4-6e: the cancel of L6 WITH a raise of the value is refused (a leg of L6 has no truck)');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '14000000-0000-4000-8000-000000000006'
     and load_value_zar = 100000.00;$sql$,
  1,
  'P3R4-6f: the value of L6 is unchanged after the refused cancel');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '14000000-0000-4000-8000-000000000006'
     and status = 'active'
     and load_value_zar = 100000.00;$sql$,
  1,
  'P3R4-6g: L6 is still active with its old value');

-- the plain cancel of that load works: a cancellation is always possible
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'cancelled' where id = '14000000-0000-4000-8000-000000000006'$sql$) is null, 'P3R4-6h: the plain cancel of L6 (without a change of the value) works');

-- ===========================================================================
-- a CANCEL is never blocked
-- ===========================================================================
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'cancelled' where id = '14000000-0000-4000-8000-000000000007'$sql$) is null, 'P3R4-7a: the cancel of an untouched draft works');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'cancelled' where id = '14000000-0000-4000-8000-000000000008'$sql$) is null, 'P3R4-7b: the cancel of a draft with truckless legs works');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '14000000-0000-4000-8000-000000000008'
     and status = 'cancelled';$sql$,
  1,
  'P3R4-7c: L8 is cancelled');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'cancelled' where id = '14000000-0000-4000-8000-000000000009'$sql$) is null, 'P3R4-7d: the cancel of an active load without a change of the value works');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '14000000-0000-4000-8000-000000000009'
     and status = 'cancelled';$sql$,
  1,
  'P3R4-7e: L9 is cancelled');

-- ===========================================================================
-- the positive control: a normal delivery with the trucks within the cover
-- ===========================================================================
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'delivered' where id = '14000000-0000-4000-8000-00000000000a'$sql$) is null, 'P3R4-8a: the delivery of LA (within the cover) passes');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '14000000-0000-4000-8000-00000000000a'
     and status = 'delivered';$sql$,
  1,
  'P3R4-8b: LA is delivered');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '24000000-0000-4000-8000-00000000000a'
     and git_snapshot_cover_limit_zar = 500000.00;$sql$,
  1,
  'P3R4-8c: the snapshot of the leg of LA is the cover of its truck');

-- ===========================================================================
-- MAX'S DECISION: the voiding of an override is the server's
--
-- The client has no UPDATE privilege on public.git_overrides at all, and the
-- guard of the grant refuses the change as well - the guard is the second
-- line of defence and it is tested here with the server's own path.
-- ===========================================================================
do $$ begin perform tap.p3_try($s$
  insert into public.git_overrides
    (leg_id, reason, granted_vehicle_id, granted_value_zar, granted_delivery_date)
  values ('24000000-0000-4000-8000-000000000009',
          'The cargo of L9 is above the cover of the truck',
          'f4000000-0000-4000-8000-000000000002', 900000.00, current_date + 10);$s$); end $$;

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.git_overrides set voided_at = now() where leg_id = '24000000-0000-4000-8000-000000000009'$sql$)), 'P3R4-9a: a client may not set voided_at');

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.git_overrides set voided_at = null where leg_id = '24000000-0000-4000-8000-000000000009'$sql$)), 'P3R4-9b: a client may not clear voided_at');

select tap.ok(tap.p3_refused(tap.p3_try($sql$update public.git_overrides set voided_at = now() where leg_id = '24000000-0000-4000-8000-000000000009'$sql$)), 'P3R4-9c: the guard of the grant refuses the voiding even on the path of the server');

select tap.is_count($sql$
  select count(*) from public.git_overrides
   where leg_id = '24000000-0000-4000-8000-000000000009'
     and voided_at is null
     and voided_reason is null;$sql$,
  1,
  'P3R4-9d: the grant is not voided');

-- ===========================================================================
-- S2: the grant-time transporter fallback
--
-- The leg of the grant (the first leg of LS) has NO transporter, so the
-- transporter of the load is the one of the FIRST SIBLING LEG WITH A
-- NON-NULL TRANSPORTER (the second leg of LS).  The truck that the grant
-- names belongs to ANOTHER transporter: the grant is refused.
-- ===========================================================================
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$insert into public.git_overrides (leg_id, reason, granted_vehicle_id, granted_value_zar, granted_delivery_date) values ('24000000-0000-4000-8000-00000000000c', 'The cargo of LS is above the cover of the truck', 'f4000000-0000-4000-8000-000000000003', 900000.00, current_date + 10)$sql$)), 'P3R4-10a: the grant of a leg without a transporter that names a truck of another transporter is refused');

select tap.is_count($sql$
  select count(*) from public.git_overrides
   where leg_id = '24000000-0000-4000-8000-00000000000c';$sql$,
  0,
  'P3R4-10b: the grant of the first leg of LS was not stored');

-- the control of S2: the grant of a leg WITH a transporter names the truck of
-- that transporter and it is stored
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$insert into public.git_overrides (leg_id, reason, granted_vehicle_id, granted_value_zar, granted_delivery_date) values ('24000000-0000-4000-8000-00000000000d', 'The cargo of LS is above the cover of the truck', 'f4000000-0000-4000-8000-000000000001', 900000.00, current_date + 11)$sql$) is null, 'P3R4-10c: the grant of the second leg of LS (the truck of its own transporter) is stored');

select tap.is_count($sql$
  select count(*) from public.git_overrides
   where leg_id = '24000000-0000-4000-8000-00000000000d'
     and granted_vehicle_id = 'f4000000-0000-4000-8000-000000000001';$sql$,
  1,
  'P3R4-10d: the grant of the second leg of LS names the truck of its transporter');

rollback;
