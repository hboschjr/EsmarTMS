-- plan: 45
-- tests/25_pr3_review_r5.sql
--
-- PR3 - REVIEW ROUND 5 (Dennis, the review at head 2d087d6): the must-fix T2
-- (a truckless LEG can be closed on its own) and Max's added scope (a VOIDED
-- override counts for nothing at the delivery), with the should-fix S1 (a
-- stale comment) and S2 (a check that counts the rows of its own fixture).
--
-- THE ROOT CAUSE OF EVERY BLOCK:
--
--   T2 - private.legs_guard() re-checks the GIT of an open leg only when its
--        truck, its date or its transporter changes (101100:464-481), so a
--        STATUS-ONLY move of a leg to `delivered` ran NO GIT check at all.  The
--        lock of the delivered leg (100400:253-277) then wrote an EMPTY
--        snapshot for a leg without a truck and the fail-closed branch of
--        private.git_check_leg() (101100:324-333) let a draft through.
--        THE FIX:
--          (a) NO leg may move into `delivered` while it has NO truck - by
--              every route: the direct UPDATE of the leg and the close of the
--              load that cascades into its legs;
--          (b) the delivery of a leg always takes the server owned cover
--              snapshot and it FAILS CLOSED when the snapshot would be empty
--              (the truck row is gone or its policy, cover or expiry is
--              NULL) - an EMPTY snapshot is a delivery without a cover;
--          (c) a CANCEL is never blocked: an untouched draft, a draft with
--              truckless legs and an active load still cancel, and a leg that
--              moves to `cancelled` keeps an empty snapshot (no goods moved).
--
--   MAX'S SCOPE - a close of a load or a leg with an UNCHANGED value does not
--        re-run the GIT check, so a load that was activated under an override
--        that was later VOIDED could still be delivered over its cover
--        (Dennis, S3, upgrade-from-r3-active).
--        THE FIX: the move of a leg to `delivered` (directly or through the
--        close of its load, from a draft or from an active load) runs the
--        normal GIT check private.git_check_leg(leg, load, the value of the
--        load, the truck of the leg, the date of the leg) - so a value above
--        the cover is refused unless a FRESH, valid (not voided, bound)
--        override covers it.  A CANCEL is not checked.  The edit of an
--        already delivered leg keeps its own path and its own rules.
--
-- House rules of this file (the house rules of tests/24_pr3_review_r4.sql):
--   * every assertion decides on a STORED value, on a CATALOG fact or on a
--     REFUSAL - never on "no error" alone;
--   * a write that has to be refused may be refused with an error or it may be
--     ignored silently by the RLS - in both cases the STORED value decides;
--   * every row is made up.
--
-- The fixtures (all synthetic):
--   b5000000-...-000000000001  Test Transporter R5
--   f5000000-...-000000000001  V1 - cover 500 000, expiry +3650
--   f5000000-...-000000000002  V2 - cover 500 000, expiry +3650
--   f5000000-...-000000000003  V3 - NO policy at all (the snapshot of a
--                              delivery of this truck would be EMPTY)
--   15000000-...-000000000001  L1 - DRAFT LC, value 100 000, a TRUCKLESS leg
--                              (the exact repro of Dennis, p3r4b)
--   15000000-...-000000000002  L2 - DRAFT ML with a truckless leg
--   15000000-...-000000000003  L3 - ACTIVE with a FORCED truckless leg
--   15000000-...-000000000004  L4 - DRAFT with a truckless leg (the close of
--                              the load)
--   15000000-...-000000000005  L5 - DRAFT with a covered leg (the leg closes
--                              on its own)
--   15000000-...-000000000006  L6 - DRAFT, no leg (the cancel)
--   15000000-...-000000000007  L7 - DRAFT with a truckless leg (the cancel)
--   15000000-...-000000000008  L8 - ACTIVE (the cancel)
--   15000000-...-000000000009  L9 - DRAFT with a leg on the truck without a
--                              policy (the empty snapshot)
--   15000000-...-00000000000a  L10 - DRAFT LC, value 9 000 000, a covered leg
--                              (over the cover, no override at all)
--   15000000-...-00000000000b  L11 - DRAFT LC, value 9 000 000, a covered leg
--                              (the voided override)
--   15000000-...-00000000000c  L12 - DRAFT LC, value 9 000 000, a covered leg
--                              (the voided override and the plain cancel)
--   25000000-...-000000000001  the truckless leg of L1
--   25000000-...-000000000002  the truckless leg of L2
--   25000000-...-000000000003  the covered leg of L2 (on V2)
--   25000000-...-000000000004  the leg of L3 (on V1 - the truck is forced off)
--   25000000-...-000000000005  the truckless leg of L4
--   25000000-...-000000000006  the covered leg of L5 (on V1)
--   25000000-...-000000000007  the truckless leg of L7
--   25000000-...-000000000008  the leg of L8 (on V1)
--   25000000-...-000000000009  the leg of L9 (on V3 - the truck without a
--                              policy)
--   25000000-...-00000000000a  the leg of L10 (on V1)
--   25000000-...-00000000000b  the leg of L11 (on V1)
--   25000000-...-00000000000c  the leg of L12 (on V1)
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
    values ('b5000000-0000-4000-8000-000000000001', 'Test Transporter R5', 'TR-R5',
            'Test Transporter R5', 'draft')
    on conflict (id) do nothing;$s$);

  perform tap.p3_try($s$
    insert into public.transporter_vehicles
      (id, transporter_id, registration, git_policy_number, git_insurer,
       git_cover_limit_zar, git_expiry, driver_licence_expiry)
    values ('f5000000-0000-4000-8000-000000000001', 'b5000000-0000-4000-8000-000000000001',
            'TEST-R5-01', 'GIT-R5-A', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
           ('f5000000-0000-4000-8000-000000000002', 'b5000000-0000-4000-8000-000000000001',
            'TEST-R5-02', 'GIT-R5-B', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
           ('f5000000-0000-4000-8000-000000000003', 'b5000000-0000-4000-8000-000000000001',
            'TEST-R5-03', 'GIT-R5-C', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900)
    on conflict (id) do nothing;$s$);

  -- EVERY load starts at 100 000: a draft may be raised later, and the raise
  -- of a load that is over the cover needs an override (the rule of the
  -- value of a load)
  perform tap.p3_try($s$
    insert into public.loads (id, kind, customer_id, load_value_zar, notes)
    values ('15000000-0000-4000-8000-000000000001', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't25 L1 - the repro of Dennis (p3r4b)'),
           ('15000000-0000-4000-8000-000000000002', 'ML', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't25 L2 - the ML with a truckless leg'),
           ('15000000-0000-4000-8000-000000000003', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't25 L3 - the forced truckless leg of an active load'),
           ('15000000-0000-4000-8000-000000000004', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't25 L4 - the close of a draft with a truckless leg'),
           ('15000000-0000-4000-8000-000000000005', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't25 L5 - the covered leg that closes on its own'),
           ('15000000-0000-4000-8000-000000000006', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't25 L6 - the cancel of an untouched draft'),
           ('15000000-0000-4000-8000-000000000007', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't25 L7 - the cancel of a draft with truckless legs'),
           ('15000000-0000-4000-8000-000000000008', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't25 L8 - the cancel of an active load'),
           ('15000000-0000-4000-8000-000000000009', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't25 L9 - the truck without a policy'),
           ('15000000-0000-4000-8000-00000000000a', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't25 L10 - over the cover, no override'),
           ('15000000-0000-4000-8000-00000000000b', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't25 L11 - the voided override'),
           ('15000000-0000-4000-8000-00000000000c', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't25 L12 - the voided override and the cancel')
    on conflict (id) do nothing;$s$);

  perform tap.p3_try($s$
    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date, status)
    values ('25000000-0000-4000-8000-000000000001', '15000000-0000-4000-8000-000000000001', 1,
            'b5000000-0000-4000-8000-000000000001', null,
            current_date + 10, 'planned'),
           ('25000000-0000-4000-8000-000000000002', '15000000-0000-4000-8000-000000000002', 1,
            'b5000000-0000-4000-8000-000000000001', null,
            current_date + 10, 'planned'),
           ('25000000-0000-4000-8000-000000000003', '15000000-0000-4000-8000-000000000002', 2,
            'b5000000-0000-4000-8000-000000000001', 'f5000000-0000-4000-8000-000000000002',
            current_date + 11, 'planned'),
           ('25000000-0000-4000-8000-000000000004', '15000000-0000-4000-8000-000000000003', 1,
            'b5000000-0000-4000-8000-000000000001', 'f5000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned'),
           ('25000000-0000-4000-8000-000000000005', '15000000-0000-4000-8000-000000000004', 1,
            'b5000000-0000-4000-8000-000000000001', null,
            current_date + 10, 'planned'),
           ('25000000-0000-4000-8000-000000000006', '15000000-0000-4000-8000-000000000005', 1,
            'b5000000-0000-4000-8000-000000000001', 'f5000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned'),
           ('25000000-0000-4000-8000-000000000007', '15000000-0000-4000-8000-000000000007', 1,
            'b5000000-0000-4000-8000-000000000001', null,
            current_date + 10, 'planned'),
           ('25000000-0000-4000-8000-000000000008', '15000000-0000-4000-8000-000000000008', 1,
            'b5000000-0000-4000-8000-000000000001', 'f5000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned'),
           ('25000000-0000-4000-8000-000000000009', '15000000-0000-4000-8000-000000000009', 1,
            'b5000000-0000-4000-8000-000000000001', 'f5000000-0000-4000-8000-000000000003',
            current_date + 10, 'planned'),
           ('25000000-0000-4000-8000-00000000000a', '15000000-0000-4000-8000-00000000000a', 1,
            'b5000000-0000-4000-8000-000000000001', 'f5000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned'),
           ('25000000-0000-4000-8000-00000000000b', '15000000-0000-4000-8000-00000000000b', 1,
            'b5000000-0000-4000-8000-000000000001', 'f5000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned'),
           ('25000000-0000-4000-8000-00000000000c', '15000000-0000-4000-8000-00000000000c', 1,
            'b5000000-0000-4000-8000-000000000001', 'f5000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned')
    on conflict (id) do nothing;$s$);

  -- L3 and L8 are ACTIVE
  perform tap.p3_try($s$
    update public.loads set status = 'active'
     where id in ('15000000-0000-4000-8000-000000000003',
                  '15000000-0000-4000-8000-000000000008');$s$);

  -- L10 is OVER THE COVER with no override at all: the value of a load that
  -- is over the cover cannot be reached through the client (the raise needs
  -- an override), so the value is FORCED in as postgres, with the triggers of
  -- the loads switched off for that one statement - the state that a legacy
  -- row or a direct write to the table leaves behind.
  perform tap.p3_try($s$
    alter table public.loads disable trigger user;
    update public.loads set load_value_zar = 9000000.00
     where id = '15000000-0000-4000-8000-00000000000a';
    alter table public.loads enable trigger user;$s$);

  -- L11 and L12 are raised over the cover and activated UNDER a grant of the
  -- management - the grant, the raise and the activation are done in the
  -- body of the test (the client path), not in this fixture.

  -- the policy of V3 is cleared AFTER its leg is on it: the guard of the
  -- truck would refuse the change (the re-check of the legs of the truck),
  -- so the triggers are switched off for that one statement.  The snapshot of
  -- the delivery of that leg would then be EMPTY.
  perform tap.p3_try($s$
    alter table public.transporter_vehicles disable trigger user;
    update public.transporter_vehicles
       set git_policy_number = null,
           git_cover_limit_zar = null,
           git_expiry = null
     where id = 'f5000000-0000-4000-8000-000000000003';
    alter table public.transporter_vehicles enable trigger user;$s$);
end
$$;

-- ===========================================================================
-- T2-a: the exact repro of Dennis (p3r4b) on an LC
--
--   insert into loads (...) values ('<L>','LC','<customer>',100000);
--   insert into legs  (...) values ('<leg>','<L>',1,'<transporter>',null,current_date+5);
--   update loads set load_value_zar = 9000000 where id = '<L>';   -- OK (draft)
--   update legs  set status = 'delivered'     where id = '<leg>'; -- REFUSED
--   update loads set status = 'cancelled'     where id = '<L>';   -- OK
--
-- The raise of a DRAFT is still possible (a draft may be raised and a draft
-- may have truckless legs) - it is the CLOSE of the leg that is refused.
-- ===========================================================================
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set load_value_zar = 9000000.00 where id = '15000000-0000-4000-8000-000000000001'$sql$) is null, 'P3R5-1a: the raise of the draft L1 to 9 000 000 works (a draft may have truckless legs)');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '15000000-0000-4000-8000-000000000001'
     and status = 'draft'
     and load_value_zar = 9000000.00;$sql$,
  1,
  'P3R5-1b: L1 is a draft with the value of 9 000 000');

-- the close of the truckless leg is REFUSED
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.legs set status = 'delivered' where id = '25000000-0000-4000-8000-000000000001'$sql$)), 'P3R5-1c: the delivery of the truckless leg of L1 is refused');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '25000000-0000-4000-8000-000000000001'
     and status <> 'delivered'
     and vehicle_id is null
     and git_snapshot_policy_number is null
     and git_snapshot_cover_limit_zar is null
     and git_snapshot_expiry is null;$sql$,
  1,
  'P3R5-1d: the leg of L1 is not delivered and its snapshot is empty');

-- the plain cancel of the load WORKS (a cancellation is never blocked)
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'cancelled' where id = '15000000-0000-4000-8000-000000000001'$sql$) is null, 'P3R5-1e: the plain cancel of L1 works');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '15000000-0000-4000-8000-000000000001'
     and status = 'cancelled';$sql$,
  1,
  'P3R5-1f: L1 is cancelled');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '25000000-0000-4000-8000-000000000001'
     and status <> 'delivered';$sql$,
  1,
  'P3R5-1g: the leg of L1 was NOT delivered (the final state of the repro)');

-- the management may not close the truckless leg either
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.legs set status = 'delivered', edit_reason = 'A reason that holds enough letters' where id = '25000000-0000-4000-8000-000000000001'$sql$)), 'P3R5-1h: the management may not close the truckless leg of L1 either');

-- ===========================================================================
-- T2-a: the same on an ML - one truckless leg is refused and the load stays
-- a draft
-- ===========================================================================
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.legs set status = 'delivered' where id = '25000000-0000-4000-8000-000000000002'$sql$)), 'P3R5-1i: the delivery of the truckless leg of the ML L2 is refused');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '15000000-0000-4000-8000-000000000002'
     and status = 'draft';$sql$,
  1,
  'P3R5-1j: L2 is still a draft');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '25000000-0000-4000-8000-000000000002'
     and status <> 'delivered';$sql$,
  1,
  'P3R5-1k: the truckless leg of L2 was not delivered');

-- ===========================================================================
-- T2-a: a truckless leg of an ACTIVE load (the state that a legacy row or a
-- direct write to the table leaves behind)
--
-- The truck of the leg of L3 is FORCED off as postgres, with the triggers of
-- the legs switched off for that one statement - the rule of 101100 refuses
-- the clearing and this is the state that such a write leaves behind.
-- ===========================================================================
do $$ begin perform tap.p3_try($sql$
  alter table public.legs disable trigger user;
  update public.legs set vehicle_id = null where id = '25000000-0000-4000-8000-000000000004';
  alter table public.legs enable trigger user;$sql$); end $$;

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.legs set status = 'delivered' where id = '25000000-0000-4000-8000-000000000004'$sql$)), 'P3R5-1l: the delivery of the truckless leg of the ACTIVE load L3 is refused');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '25000000-0000-4000-8000-000000000004'
     and status <> 'delivered'
     and git_snapshot_cover_limit_zar is null;$sql$,
  1,
  'P3R5-1m: the leg of L3 is not delivered and its snapshot is empty');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '15000000-0000-4000-8000-000000000003'
     and status = 'active';$sql$,
  1,
  'P3R5-1n: L3 is still active');

-- ===========================================================================
-- T2-a: the close of a DRAFT with a truckless leg (the cascade of the load)
-- ===========================================================================
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'delivered' where id = '15000000-0000-4000-8000-000000000004'$sql$)), 'P3R5-1o: the delivery of the draft L4 with a truckless leg is refused');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '15000000-0000-4000-8000-000000000004'
     and status = 'draft';$sql$,
  1,
  'P3R5-1p: L4 is still a draft');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '25000000-0000-4000-8000-000000000005'
     and status <> 'delivered';$sql$,
  1,
  'P3R5-1q: the truckless leg of L4 was not delivered');

-- ===========================================================================
-- T2-a: a COVERED leg that closes on its own still works - and it takes the
-- cover of its truck (a NOT EMPTY snapshot)
-- ===========================================================================
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.legs set status = 'delivered' where id = '25000000-0000-4000-8000-000000000006'$sql$) is null, 'P3R5-1r: the covered leg of the draft L5 closes on its own');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '25000000-0000-4000-8000-000000000006'
     and status = 'delivered'
     and git_snapshot_policy_number = 'GIT-R5-A'
     and git_snapshot_cover_limit_zar = 500000.00
     and git_snapshot_expiry = current_date + 3650;$sql$,
  1,
  'P3R5-1s: the snapshot of the leg of L5 is the cover of its truck (not empty)');

-- ===========================================================================
-- T2-c: a CANCEL is never blocked
-- ===========================================================================
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'cancelled' where id = '15000000-0000-4000-8000-000000000006'$sql$) is null, 'P3R5-1t: the plain cancel of an untouched draft works');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'cancelled' where id = '15000000-0000-4000-8000-000000000007'$sql$) is null, 'P3R5-1u: the plain cancel of a draft with truckless legs works');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '15000000-0000-4000-8000-000000000007'
     and status = 'cancelled';$sql$,
  1,
  'P3R5-1v: the draft with truckless legs is cancelled');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'cancelled' where id = '15000000-0000-4000-8000-000000000008'$sql$) is null, 'P3R5-1w: the plain cancel of an active load works');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '15000000-0000-4000-8000-000000000008'
     and status = 'cancelled';$sql$,
  1,
  'P3R5-1x: the active load is cancelled');

-- ===========================================================================
-- T2-b: the snapshot of a delivery FAILS CLOSED when it would be empty
--
-- The truck of the leg of L9 has NO policy at all, so the snapshot of the
-- delivery would be EMPTY - a delivery without a cover.  The delivery is
-- refused and the leg keeps its empty snapshot.
-- ===========================================================================
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.legs set status = 'delivered' where id = '25000000-0000-4000-8000-000000000009'$sql$))
   and tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.legs set status = 'delivered' where id = '25000000-0000-4000-8000-000000000009'$sql$) ilike '%cover of its truck%',
  'P3R5-1y: the delivery of the leg whose truck has no policy is refused (the snapshot would be empty)');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '25000000-0000-4000-8000-000000000009'
     and status <> 'delivered'
     and git_snapshot_policy_number is null
     and git_snapshot_cover_limit_zar is null
     and git_snapshot_expiry is null;$sql$,
  1,
  'P3R5-1z: the leg of L9 is not delivered and its snapshot is empty');

-- ===========================================================================
-- ===========================================================================
-- MAX'S SCOPE: a load over the cover with NO override may not be delivered
--
-- L10 is a DRAFT of 9 000 000 with a covered leg: a draft may hold any
-- value (the value of L10 was forced in as postgres, because the raise of a
-- load over the cover needs an override), but the delivery of the leg runs
-- the GIT check of the value of the load - and no override covers it.
-- ===========================================================================
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'delivered' where id = '15000000-0000-4000-8000-00000000000a'$sql$)), 'P3R5-2a: the delivery of the load over the cover with no override is refused');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '15000000-0000-4000-8000-00000000000a'
     and status = 'draft';$sql$,
  1,
  'P3R5-2b: L10 is still a draft');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '25000000-0000-4000-8000-00000000000a'
     and status <> 'delivered';$sql$,
  1,
  'P3R5-2c: the leg of L10 was not delivered');

-- ===========================================================================
-- MAX'S SCOPE: the VOIDED override counts for nothing at the delivery
--
-- L11 is raised over the cover and ACTIVATED UNDER a grant of the
-- management (the value of 9 000 000 is over the cover of the truck, so the
-- grant is the only way in).  The grant is then VOIDED as postgres - the
-- triggers of the table are switched off for that one statement, exactly as
-- the migration 101100 does it at the upgrade.  The delivery of the load has
-- to be refused: the value of the load is over the cover and the only
-- override is voided.
-- ===========================================================================
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$insert into public.git_overrides (leg_id, reason, granted_vehicle_id, granted_value_zar, granted_delivery_date) values ('25000000-0000-4000-8000-00000000000b', 'The cargo of L11 is above the cover of the truck', 'f5000000-0000-4000-8000-000000000001', 9000000.00, current_date + 10)$sql$) is null, 'P3R5-2d: the management grants an override for the leg of L11');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set load_value_zar = 9000000.00 where id = '15000000-0000-4000-8000-00000000000b'$sql$) is null, 'P3R5-2e: the raise of L11 over the cover passes under that grant');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'active' where id = '15000000-0000-4000-8000-00000000000b'$sql$) is null, 'P3R5-2f: L11 is activated under that override');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '15000000-0000-4000-8000-00000000000b'
     and status = 'active'
     and load_value_zar = 9000000.00;$sql$,
  1,
  'P3R5-2g: L11 is active with the value of 9 000 000');

do $$ begin perform tap.p3_try($sql$
  alter table public.git_overrides disable trigger user;
  update public.git_overrides
     set voided_at = now(),
         voided_reason = 'voided by the simulation of the upgrade of the migration 101100'
   where leg_id = '25000000-0000-4000-8000-00000000000b';
  alter table public.git_overrides enable trigger user;$sql$); end $$;

select tap.is_count($sql$
  select count(*) from public.git_overrides
   where leg_id = '25000000-0000-4000-8000-00000000000b'
     and voided_at is not null;$sql$,
  1,
  'P3R5-2h: the override of L11 is voided');

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'delivered' where id = '15000000-0000-4000-8000-00000000000b'$sql$)), 'P3R5-2i: the delivery of L11 under a voided override is refused');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '15000000-0000-4000-8000-00000000000b'
     and status = 'active';$sql$,
  1,
  'P3R5-2j: L11 is still active');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '25000000-0000-4000-8000-00000000000b'
     and status <> 'delivered';$sql$,
  1,
  'P3R5-2k: the leg of L11 was not delivered');

-- a FRESH grant lets the delivery through and the snapshot is taken
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$insert into public.git_overrides (leg_id, reason, granted_vehicle_id, granted_value_zar, granted_delivery_date) values ('25000000-0000-4000-8000-00000000000b', 'A fresh grant for the cargo of L11', 'f5000000-0000-4000-8000-000000000001', 9000000.00, current_date + 10)$sql$) is null, 'P3R5-2l: the management grants a fresh override for the leg of L11');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'delivered' where id = '15000000-0000-4000-8000-00000000000b'$sql$) is null, 'P3R5-2m: the delivery of L11 with the fresh override passes');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '25000000-0000-4000-8000-00000000000b'
     and status = 'delivered'
     and git_snapshot_policy_number = 'GIT-R5-A'
     and git_snapshot_cover_limit_zar = 500000.00;$sql$,
  1,
  'P3R5-2n: the snapshot of the leg of L11 is the cover of its truck');

-- ===========================================================================
-- MAX'S SCOPE: the plain cancel of an active load under a voided override
--
-- L12 is raised over the cover and activated under a grant of the management
-- and the grant is voided as well.  A CANCEL is not checked: it always
-- works.
-- ===========================================================================
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$insert into public.git_overrides (leg_id, reason, granted_vehicle_id, granted_value_zar, granted_delivery_date) values ('25000000-0000-4000-8000-00000000000c', 'The cargo of L12 is above the cover of the truck', 'f5000000-0000-4000-8000-000000000001', 9000000.00, current_date + 10)$sql$) is null, 'P3R5-2o: the management grants an override for the leg of L12');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set load_value_zar = 9000000.00 where id = '15000000-0000-4000-8000-00000000000c'$sql$) is null, 'P3R5-2p: the raise of L12 over the cover passes under that grant');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'active' where id = '15000000-0000-4000-8000-00000000000c'$sql$) is null, 'P3R5-2q: L12 is activated under that override');

do $$ begin perform tap.p3_try($sql$
  alter table public.git_overrides disable trigger user;
  update public.git_overrides
     set voided_at = now(),
         voided_reason = 'voided by the simulation of the upgrade of the migration 101100'
   where leg_id = '25000000-0000-4000-8000-00000000000c';
  alter table public.git_overrides enable trigger user;$sql$); end $$;

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'cancelled' where id = '15000000-0000-4000-8000-00000000000c'$sql$) is null, 'P3R5-2r: the plain cancel of the active load L12 under a voided override works');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '15000000-0000-4000-8000-00000000000c'
     and status = 'cancelled';$sql$,
  1,
  'P3R5-2s: L12 is cancelled');

rollback;
