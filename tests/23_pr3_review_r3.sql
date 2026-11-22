-- plan: 53
-- tests/23_pr3_review_r3.sql
--
-- PR3 - REVIEW ROUND 3 (Dennis, the review at head 3a3736b): the two
-- must-fixes M1 and M2, the leg-count rule of the loads OUTSIDE PR3 and the
-- should-fix S2 (a grant that names a truck of another transporter).
--
-- THE ROOT CAUSE OF EVERY BLOCK:
--
--   M1 - the GIT re-check of the value of a load is SPLIT across two triggers
--        with complementary early exits: private.loads_guard() skips it when
--        the NEW status is closed (the loop of the value re-check filters
--        `new.status not in ('cancelled','delivered')` - 090300:136-146) and
--        private.loads_delivered_lock() returns early when the OLD status is
--        open (100700:385-388).  ONE UPDATE that closes or cancels a load AND
--        changes its value is therefore checked by NEITHER: the load is
--        delivered with a value that no policy covers and the snapshot of its
--        leg is the cover of the truck.
--        THE FIX: whenever the OLD status is open, the value is re-checked
--        against the cover of EVERY leg (through the shared check, so that an
--        override still lets it through) - whatever the new status is.
--
--   M2 - an override binds the truck, the value and the day, but NOT the
--        POLICY it was granted against: on the policy-change path
--        (private.vehicles_guard() -> private.git_check_leg()) the check
--        returns as soon as private.git_override_covers() matches, BEFORE the
--        new policy is read (100700:477-480).  A grant of 600k on a 500k
--        truck therefore survives the removal of the policy, the cut of the
--        cover and the move of the expiry: the load is delivered with NO
--        insurance at all.
--        THE FIX: the SERVER stores the policy of the granted truck on the
--        grant (granted_policy_number, granted_cover_limit_zar,
--        granted_policy_expiry) and private.git_override_covers() honours the
--        override only while the CURRENT policy of that truck is unchanged.
--
--   THE LEG-COUNT RULE (outside PR3) - the rule that an LC needs exactly one
--        leg and that an ML needs at least two runs ONLY on the way to
--        `active` (090300:95-104), so a 2-leg LC may go draft -> delivered
--        without the rule.  THE FIX: the SAME rule runs on every move out of
--        `draft` into `active` or `delivered` - and NOT on `cancelled`.
--
--   S2 - a grant may name a truck of ANOTHER transporter: the grant is stored
--        and only the later assignment is refused.  THE FIX: the grant is
--        refused at the grant time.
--
-- House rules of this file (the house rules of tests/22_pr3_review_r2.sql):
--   * every assertion decides on a STORED value, on a CATALOG fact or on a
--     REFUSAL - never on "no error" alone;
--   * a write that has to be refused may be refused with an error or it may be
--     ignored silently by the RLS - in both cases the STORED value decides;
--   * every row is made up.
--
-- The fixtures (all synthetic):
--   b3000000-...-000000000001  Test Transporter R3 (the transporter of the
--                              whole file)
--   b3000000-...-000000000002  Test Transporter R3 Other (another transporter)
--   f3000000-...-000000000001  V1 - cover 500 000, expiry +3650 (M1, M2, the
--                              leg-count rule)
--   f3000000-...-000000000002  V2 - cover 500 000, expiry +3650 (the truck of
--                              the policy-change refusals of M2)
--   f3000000-...-000000000003  V3 - cover 500 000, expiry +3650 (the truck of
--                              the voided override of M2)
--   f3000000-...-000000000004  V4 - cover 500 000, expiry +3650 (the truck of
--                              ANOTHER transporter - the should-fix S2)
--   13000000-...-000000000001  L1 - ACTIVE, value 400 000 (the close of M1)
--   13000000-...-000000000002  L2 - ACTIVE, value 400 000 (the cancel of M1)
--   13000000-...-000000000003  L3 - ACTIVE, value 400 000 (the control of M1)
--   13000000-...-000000000004  L4 - ACTIVE, value 590 000 (the close of M1
--                              WITH an override)
--   13000000-...-000000000005  L5 - ACTIVE, value 590 000 (the policy-change
--                              refusals of M2)
--   13000000-...-000000000006  L6 - DRAFT (the grant of S2)
--   13000000-...-000000000007  L7 - ACTIVE, value 600 000 (the closed-load
--                              path of M2)
--   13000000-...-00000000000a  LA - DRAFT, LC with 2 legs (the leg count)
--   13000000-...-00000000000b  LB - DRAFT, LC with 0 legs (the leg count)
--   13000000-...-00000000000c  LC - DRAFT, LC with 1 leg (the leg count)
--   13000000-...-00000000000d  LD - DRAFT, ML with 1 leg (the leg count)
--   13000000-...-00000000000e  LE - DRAFT, LC with 0 legs (the cancellation)
--   23000000-...-000000000001  the leg of L1 (on V1)
--   23000000-...-000000000002  the leg of L2 (on V1)
--   23000000-...-000000000003  the leg of L3 (on V1)
--   23000000-...-000000000004  the leg of L4 (on V1)
--   23000000-...-000000000005  the leg of L5 (on V2)
--   23000000-...-000000000006  the leg of L6 (NO truck - S2)
--   23000000-...-000000000007  the leg of L7 (on V3)
--   23000000-...-00000000000a  the first leg of LA (on V1)
--   23000000-...-00000000000b  the second leg of LA (on V1)
--   23000000-...-00000000000c  the leg of LC (on V1)
--   23000000-...-00000000000d  the leg of LD (on V1)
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
    values ('b3000000-0000-4000-8000-000000000001', 'Test Transporter R3', 'TR-R3',
            'Test Transporter R3', 'draft'),
           ('b3000000-0000-4000-8000-000000000002', 'Test Transporter R3 Other', 'TR-R3B',
            'Test Transporter R3 Other', 'draft')
    on conflict (id) do nothing;$s$);

  perform tap.p3_try($s$
    insert into public.transporter_vehicles
      (id, transporter_id, registration, git_policy_number, git_insurer,
       git_cover_limit_zar, git_expiry, driver_licence_expiry)
    values ('f3000000-0000-4000-8000-000000000001', 'b3000000-0000-4000-8000-000000000001',
            'TEST-R3-01', 'GIT-R3-A', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
           ('f3000000-0000-4000-8000-000000000002', 'b3000000-0000-4000-8000-000000000001',
            'TEST-R3-02', 'GIT-R3-B', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
           ('f3000000-0000-4000-8000-000000000003', 'b3000000-0000-4000-8000-000000000001',
            'TEST-R3-03', 'GIT-R3-C', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
           ('f3000000-0000-4000-8000-000000000004', 'b3000000-0000-4000-8000-000000000002',
            'TEST-R3-04', 'GIT-R3-D', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900)
    on conflict (id) do nothing;$s$);

  perform tap.p3_try($s$
    insert into public.loads (id, kind, customer_id, load_value_zar, notes)
    values ('13000000-0000-4000-8000-000000000001', 'LC', 'c0000000-0000-4000-8000-000000000001',
            400000.00, 't23 L1 - the close of M1'),
           ('13000000-0000-4000-8000-000000000002', 'LC', 'c0000000-0000-4000-8000-000000000001',
            400000.00, 't23 L2 - the cancel of M1'),
           ('13000000-0000-4000-8000-000000000003', 'LC', 'c0000000-0000-4000-8000-000000000001',
            400000.00, 't23 L3 - the control of M1'),
           ('13000000-0000-4000-8000-000000000004', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't23 L4 - the close of M1 with an override'),
           ('13000000-0000-4000-8000-000000000005', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't23 L5 - the policy changes of M2'),
           ('13000000-0000-4000-8000-000000000006', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't23 L6 - the grant of S2'),
           ('13000000-0000-4000-8000-000000000007', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't23 L7 - the closed load of M2'),
           ('13000000-0000-4000-8000-00000000000a', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't23 LA - the LC with 2 legs'),
           ('13000000-0000-4000-8000-00000000000b', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't23 LB - the LC with no leg'),
           ('13000000-0000-4000-8000-00000000000c', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't23 LC - the LC with 1 leg'),
           ('13000000-0000-4000-8000-00000000000d', 'ML', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't23 LD - the ML with 1 leg'),
           ('13000000-0000-4000-8000-00000000000e', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't23 LE - the LC with no leg to cancel')
    on conflict (id) do nothing;$s$);

  perform tap.p3_try($s$
    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date, status)
    values ('23000000-0000-4000-8000-000000000001', '13000000-0000-4000-8000-000000000001', 1,
            'b3000000-0000-4000-8000-000000000001', 'f3000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned'),
           ('23000000-0000-4000-8000-000000000002', '13000000-0000-4000-8000-000000000002', 1,
            'b3000000-0000-4000-8000-000000000001', 'f3000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned'),
           ('23000000-0000-4000-8000-000000000003', '13000000-0000-4000-8000-000000000003', 1,
            'b3000000-0000-4000-8000-000000000001', 'f3000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned'),
           ('23000000-0000-4000-8000-000000000004', '13000000-0000-4000-8000-000000000004', 1,
            'b3000000-0000-4000-8000-000000000001', 'f3000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned'),
           ('23000000-0000-4000-8000-000000000005', '13000000-0000-4000-8000-000000000005', 1,
            'b3000000-0000-4000-8000-000000000001', 'f3000000-0000-4000-8000-000000000002',
            current_date + 10, 'planned'),
           ('23000000-0000-4000-8000-000000000006', '13000000-0000-4000-8000-000000000006', 1,
            'b3000000-0000-4000-8000-000000000001', null,
            current_date + 10, 'planned'),
           ('23000000-0000-4000-8000-000000000007', '13000000-0000-4000-8000-000000000007', 1,
            'b3000000-0000-4000-8000-000000000001', 'f3000000-0000-4000-8000-000000000003',
            current_date + 10, 'planned'),
           ('23000000-0000-4000-8000-00000000000a', '13000000-0000-4000-8000-00000000000a', 1,
            'b3000000-0000-4000-8000-000000000001', 'f3000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned'),
           ('23000000-0000-4000-8000-00000000000b', '13000000-0000-4000-8000-00000000000a', 2,
            'b3000000-0000-4000-8000-000000000001', 'f3000000-0000-4000-8000-000000000001',
            current_date + 11, 'planned'),
           ('23000000-0000-4000-8000-00000000000c', '13000000-0000-4000-8000-00000000000c', 1,
            'b3000000-0000-4000-8000-000000000001', 'f3000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned'),
           ('23000000-0000-4000-8000-00000000000d', '13000000-0000-4000-8000-00000000000d', 1,
            'b3000000-0000-4000-8000-000000000001', 'f3000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned')
    on conflict (id) do nothing;$s$);

  -- the GRANTS (management writes them): the grant names the truck, the value
  -- and the day that it approves
  perform tap.p3_try($s$
    insert into public.git_overrides
      (leg_id, reason, granted_vehicle_id, granted_value_zar, granted_delivery_date)
    values ('23000000-0000-4000-8000-000000000004',
            'The cargo of L4 is above the cover of the truck',
            'f3000000-0000-4000-8000-000000000001', 600000.00, current_date + 10),
           ('23000000-0000-4000-8000-000000000005',
            'The cargo of L5 is above the cover of the truck',
            'f3000000-0000-4000-8000-000000000002', 600000.00, current_date + 10),
           ('23000000-0000-4000-8000-000000000007',
            'The cargo of L7 is above the cover of the truck',
            'f3000000-0000-4000-8000-000000000003', 600000.00, current_date + 10)
    on conflict (id) do nothing;$s$);

  -- the VALUE of L4, L5 and L7 is raised above the cover of their truck - the
  -- grant that was made above is what lets the raise through
  perform tap.p3_try($s$
    update public.loads set load_value_zar = 590000.00
     where id in ('13000000-0000-4000-8000-000000000004',
                  '13000000-0000-4000-8000-000000000005');$s$);

  perform tap.p3_try($s$
    update public.loads set load_value_zar = 600000.00
     where id = '13000000-0000-4000-8000-000000000007';$s$);

  -- L1, L2, L3, L4, L5 and L7 are ACTIVE (the activation needs the override
  -- of L4, L5 and L7 - the value of those loads is above the cover)
  perform tap.p3_try($s$
    update public.loads set status = 'active'
     where id in ('13000000-0000-4000-8000-000000000001',
                  '13000000-0000-4000-8000-000000000002',
                  '13000000-0000-4000-8000-000000000003',
                  '13000000-0000-4000-8000-000000000004',
                  '13000000-0000-4000-8000-000000000005',
                  '13000000-0000-4000-8000-000000000007');$s$);
end
$$;

-- ===========================================================================
-- M1: closing or cancelling a load AND changing its value in ONE UPDATE
--
-- The value of a load is re-checked whenever the OLD status is open - through
-- the shared check (private.git_check_leg), so that an override still lets the
-- close through.
-- ===========================================================================

-- as operations: the close of L1 with a value above the cover
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'delivered', load_value_zar = 600000.00 where id = '13000000-0000-4000-8000-000000000001'$sql$)), 'P3R3-1a: operations may not close L1 and raise the value above the cover in one statement');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '13000000-0000-4000-8000-000000000001'
     and status = 'active'
     and load_value_zar = 400000.00;$sql$,
  1,
  'P3R3-1b: L1 is still active with its old value');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '23000000-0000-4000-8000-000000000001'
     and git_snapshot_cover_limit_zar is null;$sql$,
  1,
  'P3R3-1c: the leg of L1 carries NO snapshot (the close was refused)');

-- as management (the switch is on and a reason is written)
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.loads set status = 'delivered', load_value_zar = 600000.00, edit_reason = 'A reason that holds enough letters' where id = '13000000-0000-4000-8000-000000000001'$sql$)), 'P3R3-1d: management may not close L1 and raise the value above the cover in one statement');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '13000000-0000-4000-8000-000000000001'
     and status = 'active'
     and load_value_zar = 400000.00;$sql$,
  1,
  'P3R3-1e: L1 is unchanged after the management statement');

-- as operations: the cancel of L2 with a value above the cover
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'cancelled', load_value_zar = 9000000.00 where id = '13000000-0000-4000-8000-000000000002'$sql$)), 'P3R3-1f: operations may not cancel L2 and raise the value above the cover in one statement');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '13000000-0000-4000-8000-000000000002'
     and status = 'active'
     and load_value_zar = 400000.00;$sql$,
  1,
  'P3R3-1g: L2 is still active with its old value');

-- as management: the cancel of L2
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.loads set status = 'cancelled', load_value_zar = 9000000.00, edit_reason = 'A reason that holds enough letters' where id = '13000000-0000-4000-8000-000000000002'$sql$)), 'P3R3-1h: management may not cancel L2 and raise the value above the cover in one statement');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '13000000-0000-4000-8000-000000000002'
     and status = 'active'
     and load_value_zar = 400000.00;$sql$,
  1,
  'P3R3-1i: L2 is unchanged after the management statement');

-- the control that is kept: a raise of the value ALONE is refused
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set load_value_zar = 9000000.00 where id = '13000000-0000-4000-8000-000000000002'$sql$)), 'P3R3-1j: a raise of the value alone is still refused');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '13000000-0000-4000-8000-000000000002'
     and load_value_zar = 400000.00;$sql$,
  1,
  'P3R3-1k: the value of L2 is unchanged after the raise');

-- with a MATCHING override (the truck, the value and the day) the close of
-- L4 with 600 000 goes through
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'delivered', load_value_zar = 600000.00 where id = '13000000-0000-4000-8000-000000000004'$sql$) is null, 'P3R3-1l: the close of L4 with 600 000 passes with the matching override');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '13000000-0000-4000-8000-000000000004'
     and status = 'delivered'
     and load_value_zar = 600000.00;$sql$,
  1,
  'P3R3-1m: L4 is delivered with the value of the override');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '23000000-0000-4000-8000-000000000004'
     and git_snapshot_cover_limit_zar = 500000.00;$sql$,
  1,
  'P3R3-1n: the snapshot of the leg of L4 is the cover of its truck');

-- the passing control: the close with a value WITHIN the cover
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'delivered', load_value_zar = 450000.00 where id = '13000000-0000-4000-8000-000000000003'$sql$) is null, 'P3R3-1o: the close of L3 with 450 000 passes');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '13000000-0000-4000-8000-000000000003'
     and status = 'delivered'
     and load_value_zar = 450000.00;$sql$,
  1,
  'P3R3-1p: L3 is delivered with 450 000');

-- ===========================================================================
-- M2: an override does not survive a policy change of the granted truck
--
-- The grant of L5 names V2 (cover 500 000).  The load of L5 is worth 590 000,
-- so the ordinary GIT rule refuses it - only the override covers it.
-- ===========================================================================

-- the grant carries the policy of the truck it was granted against
select tap.is_count($sql$
  select count(*) from public.git_overrides
   where leg_id = '23000000-0000-4000-8000-000000000005'
     and granted_policy_number = 'GIT-R3-B'
     and granted_cover_limit_zar = 500000.00
     and granted_policy_expiry = current_date + 3650;$sql$,
  1,
  'P3R3-2a: the grant carries the policy of the truck it was granted against');

-- (a) the removal of the policy of V2
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000002', $sql$update public.transporter_vehicles set git_policy_number = null, git_cover_limit_zar = null, git_expiry = null where id = 'f3000000-0000-4000-8000-000000000002'$sql$)), 'P3R3-2b: the removal of the policy of the granted truck is refused');

select tap.is_count($sql$
  select count(*) from public.transporter_vehicles
   where id = 'f3000000-0000-4000-8000-000000000002'
     and git_policy_number = 'GIT-R3-B'
     and git_cover_limit_zar = 500000.00
     and git_expiry = current_date + 3650;$sql$,
  1,
  'P3R3-2c: the policy of V2 is unchanged after the refused removal');

-- (b) the cut of the cover of V2
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000002', $sql$update public.transporter_vehicles set git_cover_limit_zar = 1000.00 where id = 'f3000000-0000-4000-8000-000000000002'$sql$)), 'P3R3-2d: the cut of the cover of the granted truck is refused');

select tap.is_count($sql$
  select count(*) from public.transporter_vehicles
   where id = 'f3000000-0000-4000-8000-000000000002'
     and git_cover_limit_zar = 500000.00;$sql$,
  1,
  'P3R3-2e: the cover of V2 is unchanged after the refused cut');

-- (c) the move of the expiry of V2 to yesterday
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000002', $sql$update public.transporter_vehicles set git_expiry = current_date - 1 where id = 'f3000000-0000-4000-8000-000000000002'$sql$)), 'P3R3-2f: the move of the expiry of the granted truck is refused');

select tap.is_count($sql$
  select count(*) from public.transporter_vehicles
   where id = 'f3000000-0000-4000-8000-000000000002'
     and git_expiry = current_date + 3650;$sql$,
  1,
  'P3R3-2g: the expiry of V2 is unchanged after the refused move');

-- (d) the change of the policy NUMBER of V2 only
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000002', $sql$update public.transporter_vehicles set git_policy_number = 'GIT-R3-Z' where id = 'f3000000-0000-4000-8000-000000000002'$sql$)), 'P3R3-2h: the change of the policy number of the granted truck is refused');

select tap.is_count($sql$
  select count(*) from public.transporter_vehicles
   where id = 'f3000000-0000-4000-8000-000000000002'
     and git_policy_number = 'GIT-R3-B';$sql$,
  1,
  'P3R3-2i: the policy number of V2 is unchanged after the refused change');

-- the positive control: the policy did NOT change, so the override still
-- covers the load - the close with 600 000 passes
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'delivered', load_value_zar = 600000.00 where id = '13000000-0000-4000-8000-000000000005'$sql$) is null, 'P3R3-2j: the close of L5 with 600 000 passes while the policy is unchanged');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '13000000-0000-4000-8000-000000000005'
     and status = 'delivered'
     and load_value_zar = 600000.00;$sql$,
  1,
  'P3R3-2k: L5 is delivered with 600 000');

-- the positive control of the management edit of the closed load
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.loads set load_value_zar = 595000.00, edit_reason = 'A reason that holds enough letters' where id = '13000000-0000-4000-8000-000000000005' and status = 'delivered'$sql$) is null, 'P3R3-2l: the management edit of the closed L5 passes while the policy is unchanged');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '13000000-0000-4000-8000-000000000005'
     and load_value_zar = 595000.00;$sql$,
  1,
  'P3R3-2m: the value of L5 is 595 000 after the management edit');

-- ===========================================================================
-- M2, the closed load path: an ACCEPTED policy change voids the override
--
-- The leg of L7 is closed, so the cut of the cover of V3 is stored (a closed
-- leg is not re-checked).  The override of L7 was granted against the cover of
-- 500 000 - it does NOT carry the management edit that follows.
-- ===========================================================================
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'delivered' where id = '13000000-0000-4000-8000-000000000007'$sql$) is null, 'P3R3-2n: the close of L7 passes');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000002', $sql$update public.transporter_vehicles set git_cover_limit_zar = 700000.00 where id = 'f3000000-0000-4000-8000-000000000003'$sql$) is null, 'P3R3-2o: the RAISE of the cover of V3 is stored (its leg is closed)');

select tap.is_count($sql$
  select count(*) from public.transporter_vehicles
   where id = 'f3000000-0000-4000-8000-000000000003'
     and git_cover_limit_zar = 700000.00;$sql$,
  1,
  'P3R3-2p: the cover of V3 is 700 000');

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.loads set load_value_zar = 550000.00, edit_reason = 'A reason that holds enough letters' where id = '13000000-0000-4000-8000-000000000007' and status = 'delivered'$sql$)), 'P3R3-2q: the voided override does not carry the management edit of the closed load');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '13000000-0000-4000-8000-000000000007'
     and load_value_zar = 600000.00;$sql$,
  1,
  'P3R3-2r: the value of L7 is unchanged after the refused management edit');

-- a FRESH grant after the policy change works: it carries the NEW policy
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$insert into public.git_overrides (leg_id, reason, granted_vehicle_id, granted_value_zar, granted_delivery_date) values ('23000000-0000-4000-8000-000000000007', 'A fresh grant after the policy change', 'f3000000-0000-4000-8000-000000000003', 600000.00, current_date + 10)$sql$) is null, 'P3R3-2s: a fresh grant after the policy change is stored');

select tap.is_count($sql$
  select count(*) from public.git_overrides
   where leg_id = '23000000-0000-4000-8000-000000000007'
     and granted_cover_limit_zar = 700000.00;$sql$,
  1,
  'P3R3-2t: the fresh grant carries the NEW policy of the truck');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.loads set load_value_zar = 550000.00, edit_reason = 'A reason that holds enough letters' where id = '13000000-0000-4000-8000-000000000007' and status = 'delivered'$sql$) is null, 'P3R3-2u: the fresh grant carries the management edit of the closed load');

-- ===========================================================================
-- THE LEG-COUNT RULE (outside PR3): the rule of the activation runs on every
-- move out of `draft` into `active` or `delivered` - and not on `cancelled`
-- ===========================================================================

-- a 2-leg LC may not be delivered
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'delivered' where id = '13000000-0000-4000-8000-00000000000a'$sql$)), 'P3R3-3a: a 2-leg LC may not be delivered from draft');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '13000000-0000-4000-8000-00000000000a'
     and status = 'draft';$sql$,
  1,
  'P3R3-3b: the 2-leg LC is still a draft');

-- a load with no leg at all may not be delivered
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'delivered' where id = '13000000-0000-4000-8000-00000000000b'$sql$)), 'P3R3-3c: a load with no leg may not be delivered from draft');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '13000000-0000-4000-8000-00000000000b'
     and status = 'draft';$sql$,
  1,
  'P3R3-3d: the load with no leg is still a draft');

-- an LC with exactly one leg is delivered
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'delivered' where id = '13000000-0000-4000-8000-00000000000c'$sql$) is null, 'P3R3-3e: an LC with exactly 1 leg is delivered from draft');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '13000000-0000-4000-8000-00000000000c'
     and status = 'delivered';$sql$,
  1,
  'P3R3-3f: the LC with 1 leg is delivered');

-- an ML with one leg may not be delivered (it needs at least 2)
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'delivered' where id = '13000000-0000-4000-8000-00000000000d'$sql$)), 'P3R3-3g: an ML with 1 leg may not be delivered from draft');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '13000000-0000-4000-8000-00000000000d'
     and status = 'draft';$sql$,
  1,
  'P3R3-3h: the ML with 1 leg is still a draft');

-- a draft with no leg at all may be CANCELLED
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'cancelled' where id = '13000000-0000-4000-8000-00000000000e'$sql$) is null, 'P3R3-3i: a draft with no leg at all may be cancelled');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '13000000-0000-4000-8000-00000000000e'
     and status = 'cancelled';$sql$,
  1,
  'P3R3-3j: the draft with no leg is cancelled');

-- a draft with too few legs may be CANCELLED
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'cancelled' where id = '13000000-0000-4000-8000-00000000000d'$sql$) is null, 'P3R3-3k: a draft with too few legs may be cancelled');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '13000000-0000-4000-8000-00000000000d'
     and status = 'cancelled';$sql$,
  1,
  'P3R3-3l: the draft with too few legs is cancelled');

-- ===========================================================================
-- S2 (a should-fix): a grant may not name a truck of ANOTHER transporter
-- ===========================================================================
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$insert into public.git_overrides (leg_id, reason, granted_vehicle_id, granted_value_zar, granted_delivery_date) values ('23000000-0000-4000-8000-000000000006', 'A grant of a truck of another transporter', 'f3000000-0000-4000-8000-000000000004', 600000.00, current_date + 10)$sql$)), 'P3R3-4a: a grant that names a truck of another transporter is refused');

select tap.is_count($sql$
  select count(*) from public.git_overrides
   where leg_id = '23000000-0000-4000-8000-000000000006';$sql$,
  0,
  'P3R3-4b: no grant was stored for the leg of L6');

-- the control: a grant that names a truck of the SAME transporter is stored
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$insert into public.git_overrides (leg_id, reason, granted_vehicle_id, granted_value_zar, granted_delivery_date) values ('23000000-0000-4000-8000-000000000006', 'A grant of a truck of the same transporter', 'f3000000-0000-4000-8000-000000000001', 600000.00, current_date + 10)$sql$) is null, 'P3R3-4c: a grant that names a truck of the same transporter is stored');

select tap.is_count($sql$
  select count(*) from public.git_overrides
   where leg_id = '23000000-0000-4000-8000-000000000006'
     and granted_vehicle_id = 'f3000000-0000-4000-8000-000000000001';$sql$,
  1,
  'P3R3-4d: the grant of the same transporter is stored');

rollback;
