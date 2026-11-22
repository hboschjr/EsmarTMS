-- plan: 64
-- tests/27_pr3_review_r7.sql
--
-- PR3 - REVIEW ROUND 7 (Dennis, the review at head 97bfe9a): the two
-- must-fixes of the round 6 (M1 - the invariant locks the load after a
-- renewal and on the legacy rows; M2 - a grant bound to a BLANK policy still
-- matches), the should-fix S1 (a grant with a NULL day matches a leg with a
-- NULL day) and MAX'S DECISION of the round 6 (a CANCELLED leg carries no
-- goods and is not counted any more).
--
-- THE ROOT CAUSE OF M1:
--
--   private.loads_git_invariant() (101400:86-106) re-judges EVERY delivered
--   leg of the load on EVERY UPDATE of the load - even when neither the value
--   nor the status changes - and private.git_override_covers() (101300:103-147)
--   compares a grant with the LIVE policy of the truck.  A routine renewal
--   therefore stops the grant from matching, and the delivered leg of the load
--   is no longer covered - and EVERY later write of the load (a notes edit, a
--   plain cancel, a delivery) is refused with 'GIT: load value exceeds cover'.
--   The same happens on the LEGACY rows: a main-era delivered leg without a
--   truck ('GIT: the leg has no truck') and a legacy leg whose snapshot
--   expires before its delivery day.
--
-- THE FIX (the owner reading): the loop of the load runs ONLY when the value
--   of the cargo changes.  A status change with an unchanged value judges
--   nothing new: the stored delivered legs and the value are the same, and
--   every leg that MOVES to delivered is judged by the legs constraint
--   trigger and by the legs guard.
--
-- THE ROOT CAUSE OF M2:
--
--   private.git_override_covers() (101300:134-145) checks the granted and the
--   live policy number against NULL only - a policy number of spaces is not
--   NULL, so a grant that names a BLANK policy matches a truck whose policy
--   number is blank and the value may be raised over the cover.
--
-- THE ROOT CAUSE OF S1:
--
--   the matcher compares the day of the grant with IS NOT DISTINCT FROM
--   (101300:126): a grant with a NULL day matched a leg with a NULL day.
--
-- THE DECISION OF MAX (the round 6, Q4): a CANCELLED leg carries no goods:
--   the leg count, the activation loop, the 'at least 1 leg' and the 'no
--   truckless leg at delivery' checks count only the legs that are not
--   cancelled.
--
-- House rules of this file (the house rules of tests/26_pr3_review_r6.sql):
--   * every assertion decides on a STORED value, on a CATALOG fact or on a
--     REFUSAL - never on "no error" alone;
--   * a write that has to be refused may be refused with an error or it may
--     be ignored silently by the RLS - in both cases the STORED value
--     decides;
--   * every row is made up.
--
-- The fixtures (all synthetic):
--   b7000000-...-000000000001  Test Transporter R7
--   f7000000-...-000000000001  T1 - GIT-R7-A, cover 500 000 (the renewal)
--   f7000000-...-000000000002  T2 - GIT-R7-B, cover 900 000
--   f7000000-...-000000000003  T3 - GIT-R7-C, cover 500 000 (the blank policy)
--   f7000000-...-000000000004  T4 - GIT-R7-D, cover 500 000 (the control with
--                              a REAL policy)
--   f7000000-...-000000000005  T5 - GIT-R7-E, cover 900 000
--   f7000000-...-000000000006  T6 - GIT-R7-F, cover 900 000
--   f7000000-...-000000000007  T7 - GIT-R7-G, cover 900 000
--   f7000000-...-000000000008  T8 - GIT-R7-H, cover 900 000
--   f7000000-...-000000000009  T9 - GIT-R7-I, cover 500 000 (the NULL day)
--   17000000-...-000000000001  L1  - the notes edit after the renewal
--   17000000-...-000000000002  L2  - the delivery after the renewal
--   17000000-...-000000000003  L3  - the legacy truckless leg (the ops cancel)
--   17000000-...-000000000004  L4  - the legacy truckless leg (the mgmt cancel)
--   17000000-...-000000000005  L5  - the legacy truckless leg (the notes edit
--                                 and the refused raise)
--   17000000-...-000000000006  L6  - the blank policy (the raise over the
--                                 cover)
--   17000000-...-000000000007  L7  - the control with a REAL policy
--   17000000-...-000000000008  L8  - the grant with a NULL day
--   17000000-...-000000000009  L9  - the ML with a cancelled truckless leg
--   17000000-...-00000000000a  L10 - the LC with a cancelled truckless leg
--   17000000-...-00000000000b  L11 - the ML with one covered leg and one
--                                 cancelled leg (the minimum of the legs)
--   17000000-...-00000000000c  L12 - the load whose only leg is cancelled
--   27000000-...-000000000001  the leg 1 of L1 (on T1 - it is DELIVERED)
--   27000000-...-000000000002  the leg 2 of L1 (on T2)
--   27000000-...-000000000003  the leg 1 of L2 (on T1 - it is DELIVERED)
--   27000000-...-000000000004  the leg 2 of L2 (on T2)
--   27000000-...-000000000005  the leg of L3 (LEGACY: no truck, delivered)
--   27000000-...-000000000006  the leg of L4 (LEGACY: no truck, delivered)
--   27000000-...-000000000007  the leg of L5 (LEGACY: no truck, delivered)
--   27000000-...-000000000008  the leg of L6 (on T3 - it is DELIVERED)
--   27000000-...-000000000009  the leg of L7 (on T4 - it is DELIVERED)
--   27000000-...-00000000000a  the leg of L8 (on T9 - NO delivery day)
--   27000000-...-00000000000b  the CANCELLED truckless leg of L9
--   27000000-...-00000000000c  the leg 2 of L9 (on T5)
--   27000000-...-00000000000d  the leg 3 of L9 (on T5)
--   27000000-...-00000000000e  the CANCELLED truckless leg of L10
--   27000000-...-00000000000f  the leg 2 of L10 (on T6)
--   27000000-...-000000000010  the leg 1 of L11 (on T7)
--   27000000-...-000000000011  the CANCELLED leg of L11
--   27000000-...-000000000012  the CANCELLED leg of L12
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
    values ('b7000000-0000-4000-8000-000000000001', 'Test Transporter R7', 'TR-R7',
            'Test Transporter R7', 'draft')
    on conflict (id) do nothing;$s$);

  perform tap.p3_try($s$
    insert into public.transporter_vehicles
      (id, transporter_id, registration, git_policy_number, git_insurer,
       git_cover_limit_zar, git_expiry, driver_licence_expiry)
    values ('f7000000-0000-4000-8000-000000000001', 'b7000000-0000-4000-8000-000000000001',
            'TEST-R7-01', 'GIT-R7-A', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
           ('f7000000-0000-4000-8000-000000000002', 'b7000000-0000-4000-8000-000000000001',
            'TEST-R7-02', 'GIT-R7-B', 'Test Insurer', 900000.00, current_date + 3650, current_date + 900),
           ('f7000000-0000-4000-8000-000000000003', 'b7000000-0000-4000-8000-000000000001',
            'TEST-R7-03', 'GIT-R7-C', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
           ('f7000000-0000-4000-8000-000000000004', 'b7000000-0000-4000-8000-000000000001',
            'TEST-R7-04', 'GIT-R7-D', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
           ('f7000000-0000-4000-8000-000000000005', 'b7000000-0000-4000-8000-000000000001',
            'TEST-R7-05', 'GIT-R7-E', 'Test Insurer', 900000.00, current_date + 3650, current_date + 900),
           ('f7000000-0000-4000-8000-000000000006', 'b7000000-0000-4000-8000-000000000001',
            'TEST-R7-06', 'GIT-R7-F', 'Test Insurer', 900000.00, current_date + 3650, current_date + 900),
           ('f7000000-0000-4000-8000-000000000007', 'b7000000-0000-4000-8000-000000000001',
            'TEST-R7-07', 'GIT-R7-G', 'Test Insurer', 900000.00, current_date + 3650, current_date + 900),
           ('f7000000-0000-4000-8000-000000000008', 'b7000000-0000-4000-8000-000000000001',
            'TEST-R7-08', 'GIT-R7-H', 'Test Insurer', 900000.00, current_date + 3650, current_date + 900),
           ('f7000000-0000-4000-8000-000000000009', 'b7000000-0000-4000-8000-000000000001',
            'TEST-R7-09', 'GIT-R7-I', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900)
    on conflict (id) do nothing;$s$);

  perform tap.p3_try($s$
    insert into public.loads (id, kind, customer_id, load_value_zar, notes)
    values ('17000000-0000-4000-8000-000000000001', 'ML', 'c0000000-0000-4000-8000-000000000001',
            400000.00, 't27 L1 - the notes edit after the renewal'),
           ('17000000-0000-4000-8000-000000000002', 'ML', 'c0000000-0000-4000-8000-000000000001',
            400000.00, 't27 L2 - the delivery after the renewal'),
           ('17000000-0000-4000-8000-000000000003', 'LC', 'c0000000-0000-4000-8000-000000000001',
            400000.00, 't27 L3 - the legacy truckless leg (the ops cancel)'),
           ('17000000-0000-4000-8000-000000000004', 'LC', 'c0000000-0000-4000-8000-000000000001',
            400000.00, 't27 L4 - the legacy truckless leg (the mgmt cancel)'),
           ('17000000-0000-4000-8000-000000000005', 'LC', 'c0000000-0000-4000-8000-000000000001',
            400000.00, 't27 L5 - the legacy truckless leg (the notes edit)'),
           ('17000000-0000-4000-8000-000000000006', 'LC', 'c0000000-0000-4000-8000-000000000001',
            400000.00, 't27 L6 - the blank policy'),
           ('17000000-0000-4000-8000-000000000007', 'LC', 'c0000000-0000-4000-8000-000000000001',
            400000.00, 't27 L7 - the control with a real policy'),
           ('17000000-0000-4000-8000-000000000008', 'LC', 'c0000000-0000-4000-8000-000000000001',
            400000.00, 't27 L8 - the grant with a NULL day'),
           ('17000000-0000-4000-8000-000000000009', 'ML', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't27 L9 - the ML with a cancelled truckless leg'),
           ('17000000-0000-4000-8000-00000000000a', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't27 L10 - the LC with a cancelled truckless leg'),
           ('17000000-0000-4000-8000-00000000000b', 'ML', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't27 L11 - the ML with one covered leg and one cancelled leg'),
           ('17000000-0000-4000-8000-00000000000c', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't27 L12 - the load whose only leg is cancelled')
    on conflict (id) do nothing;$s$);

  perform tap.p3_try($s$
    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date, status)
    values ('27000000-0000-4000-8000-000000000001', '17000000-0000-4000-8000-000000000001', 1,
            'b7000000-0000-4000-8000-000000000001', 'f7000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned'),
           ('27000000-0000-4000-8000-000000000002', '17000000-0000-4000-8000-000000000001', 2,
            'b7000000-0000-4000-8000-000000000001', 'f7000000-0000-4000-8000-000000000002',
            current_date + 10, 'planned'),
           ('27000000-0000-4000-8000-000000000003', '17000000-0000-4000-8000-000000000002', 1,
            'b7000000-0000-4000-8000-000000000001', 'f7000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned'),
           ('27000000-0000-4000-8000-000000000004', '17000000-0000-4000-8000-000000000002', 2,
            'b7000000-0000-4000-8000-000000000001', 'f7000000-0000-4000-8000-000000000002',
            current_date + 10, 'planned'),
           ('27000000-0000-4000-8000-000000000008', '17000000-0000-4000-8000-000000000006', 1,
            'b7000000-0000-4000-8000-000000000001', 'f7000000-0000-4000-8000-000000000003',
            current_date + 10, 'planned'),
           ('27000000-0000-4000-8000-000000000009', '17000000-0000-4000-8000-000000000007', 1,
            'b7000000-0000-4000-8000-000000000001', 'f7000000-0000-4000-8000-000000000004',
            current_date + 10, 'planned')
    on conflict (id) do nothing;$s$);

end
$$;

-- ---------------------------------------------------------------------------
-- the LEGACY rows (the round-4 pattern): a DELIVERED leg WITHOUT a truck, on
-- a load that was already there before the invariant - the rows are written
-- as postgres with the triggers of the legs switched off, because the
-- application may never write them.
-- ---------------------------------------------------------------------------
do $$ begin perform tap.p3_try($sql$
  alter table public.legs disable trigger user;$sql$); end $$;

do $$
begin
  perform tap.p3_try($s$
    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date, status)
    values ('27000000-0000-4000-8000-000000000005', '17000000-0000-4000-8000-000000000003', 1,
            'b7000000-0000-4000-8000-000000000001', null, current_date + 10, 'delivered'),
           ('27000000-0000-4000-8000-000000000006', '17000000-0000-4000-8000-000000000004', 1,
            'b7000000-0000-4000-8000-000000000001', null, current_date + 10, 'delivered'),
           ('27000000-0000-4000-8000-000000000007', '17000000-0000-4000-8000-000000000005', 1,
            'b7000000-0000-4000-8000-000000000001', null, current_date + 10, 'delivered')
    on conflict (id) do nothing;$s$);

  -- the CANCELLED truckless legs (Max's decision of the round 6)
  perform tap.p3_try($s$
    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date, status)
    values ('27000000-0000-4000-8000-00000000000b', '17000000-0000-4000-8000-000000000009', 1,
            'b7000000-0000-4000-8000-000000000001', null, current_date + 10, 'cancelled'),
           ('27000000-0000-4000-8000-00000000000e', '17000000-0000-4000-8000-00000000000a', 1,
            'b7000000-0000-4000-8000-000000000001', null, current_date + 10, 'cancelled'),
           ('27000000-0000-4000-8000-000000000011', '17000000-0000-4000-8000-00000000000b', 2,
            'b7000000-0000-4000-8000-000000000001', null, current_date + 10, 'cancelled'),
           ('27000000-0000-4000-8000-000000000012', '17000000-0000-4000-8000-00000000000c', 1,
            'b7000000-0000-4000-8000-000000000001', null, current_date + 10, 'cancelled')
    on conflict (id) do nothing;$s$);

  -- the leg of L8 has NO delivery day and the LEGACY grant of that leg has NO
  -- day either - the application may never write them, so they are written
  -- as postgres with the triggers switched off (the should-fix S1)
  perform tap.p3_try($s$
    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date, status)
    values ('27000000-0000-4000-8000-00000000000a', '17000000-0000-4000-8000-000000000008', 1,
            'b7000000-0000-4000-8000-000000000001', 'f7000000-0000-4000-8000-000000000009',
            null, 'planned')
    on conflict (id) do nothing;$s$);

  perform tap.p3_try($s$
    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date, status)
    values ('27000000-0000-4000-8000-00000000000c', '17000000-0000-4000-8000-000000000009', 2,
            'b7000000-0000-4000-8000-000000000001', 'f7000000-0000-4000-8000-000000000005',
            current_date + 10, 'planned'),
           ('27000000-0000-4000-8000-00000000000d', '17000000-0000-4000-8000-000000000009', 3,
            'b7000000-0000-4000-8000-000000000001', 'f7000000-0000-4000-8000-000000000005',
            current_date + 10, 'planned'),
           ('27000000-0000-4000-8000-00000000000f', '17000000-0000-4000-8000-00000000000a', 2,
            'b7000000-0000-4000-8000-000000000001', 'f7000000-0000-4000-8000-000000000006',
            current_date + 10, 'planned'),
           ('27000000-0000-4000-8000-000000000010', '17000000-0000-4000-8000-00000000000b', 1,
            'b7000000-0000-4000-8000-000000000001', 'f7000000-0000-4000-8000-000000000007',
            current_date + 10, 'planned')
    on conflict (id) do nothing;$s$);
end
$$;

do $$ begin perform tap.p3_try($sql$
  alter table public.legs enable trigger user;$sql$); end $$;

-- ---------------------------------------------------------------------------
-- 0 - the fixtures are in place
-- ---------------------------------------------------------------------------
select tap.is_count($sql$
  select count(*) from public.legs
   where id in ('27000000-0000-4000-8000-000000000001', '27000000-0000-4000-8000-000000000005',
                '27000000-0000-4000-8000-00000000000b', '27000000-0000-4000-8000-000000000012');$sql$,
  4,
  'P3R7-0a: the fixtures of the round 7 are in place');

-- ===========================================================================
-- 1 - M1: THE RENEWAL (the exact sequence of Dennis, p3r6a)
--
--   a draft ML with a DELIVERED leg of a 500 000 snapshot, a grant of 600 000,
--   the raise to 600 000 (OK), the RENEWAL of the policy of the truck - and
--   then the load is LOCKED: the notes edit, the plain cancel and the delivery
--   are refused with 'GIT: load value exceeds cover'.
-- ===========================================================================

-- (a) the delivery of the leg 1 of L1 (the snapshot of the truck is taken)
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.legs set status = 'delivered' where id = '27000000-0000-4000-8000-000000000001'$sql$) is null, 'P3R7-1a: the operations deliver the leg 1 of L1');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '27000000-0000-4000-8000-000000000001'
     and status = 'delivered'
     and git_snapshot_cover_limit_zar = 500000.00;$sql$,
  1,
  'P3R7-1b: the delivered leg of L1 carries the snapshot of its truck');

-- (b) the grant of 600 000 by the management (the grant names the truck, the
--     amount and the day)
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$insert into public.git_overrides (leg_id, reason, granted_vehicle_id, granted_value_zar) values ('27000000-0000-4000-8000-000000000001', 'A reason long enough for the override rule', 'f7000000-0000-4000-8000-000000000001', 600000.00)$sql$) is null, 'P3R7-1c: the management grants 600 000 on the leg 1 of L1');

-- (c) the raise of the load to 600 000 - it passes UNDER the grant
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.loads set load_value_zar = 600000.00, edit_reason = 'A reason long enough for the override rule' where id = '17000000-0000-4000-8000-000000000001'$sql$) is null, 'P3R7-1d: the management raises L1 to 600 000 under the grant');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '17000000-0000-4000-8000-000000000001'
     and load_value_zar = 600000.00;$sql$,
  1,
  'P3R7-1e: L1 carries the value of 600 000');

-- (d) the RENEWAL of the policy of the truck (the administration) - the grant
--     does not match the LIVE policy any more
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000002', $sql$update public.transporter_vehicles set git_expiry = current_date + 4000 where id = 'f7000000-0000-4000-8000-000000000001'$sql$) is null, 'P3R7-1f: the administration renews the policy of the truck of the delivered leg');

-- (e) THE NOTES EDIT of the operations - it has to work
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set notes = 't27 - the notes edit after the renewal' where id = '17000000-0000-4000-8000-000000000001'$sql$) is null, 'P3R7-1g: the operations edit the notes of L1 after the renewal');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '17000000-0000-4000-8000-000000000001'
     and notes = 't27 - the notes edit after the renewal'
     and load_value_zar = 600000.00;$sql$,
  1,
  'P3R7-1h: the notes edit of L1 is stored and the value did not change');

-- (f) THE PLAIN CANCEL of the operations - it has to work
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'cancelled' where id = '17000000-0000-4000-8000-000000000001'$sql$) is null, 'P3R7-1i: the operations cancel L1 after the renewal');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '17000000-0000-4000-8000-000000000001'
     and status = 'cancelled';$sql$,
  1,
  'P3R7-1j: L1 is cancelled after the renewal');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '27000000-0000-4000-8000-000000000001'
     and status = 'delivered'
     and git_snapshot_cover_limit_zar = 500000.00;$sql$,
  1,
  'P3R7-1k: the delivered leg of the cancelled L1 keeps its snapshot');

-- (g) THE CONTROL: a further raise WITHOUT a fresh grant is still refused
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.loads set load_value_zar = 700000.00, edit_reason = 'A reason long enough for the override rule' where id = '17000000-0000-4000-8000-000000000001'$sql$)), 'P3R7-1l: a further raise of L1 without a fresh grant is refused');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '17000000-0000-4000-8000-000000000001'
     and load_value_zar = 600000.00;$sql$,
  1,
  'P3R7-1m: the value of L1 is still 600 000 after the refused raise');

-- (h) THE DELIVERY of a load with an unchanged value after a renewal - it has
--     to work (the leg 1 of L2 is ALREADY delivered, so the close does not
--     touch it)
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.legs set status = 'delivered' where id = '27000000-0000-4000-8000-000000000003'$sql$) is null, 'P3R7-1n: the operations deliver the leg 1 of L2');

-- the grant of 600 000 and the raise of L2 (the same state as L1)
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$insert into public.git_overrides (leg_id, reason, granted_vehicle_id, granted_value_zar) values ('27000000-0000-4000-8000-000000000003', 'A reason long enough for the override rule', 'f7000000-0000-4000-8000-000000000001', 600000.00)$sql$) is null, 'P3R7-1n2: the management grants 600 000 on the leg 1 of L2');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.loads set load_value_zar = 600000.00, edit_reason = 'A reason long enough for the override rule' where id = '17000000-0000-4000-8000-000000000002'$sql$) is null, 'P3R7-1n3: the management raises L2 to 600 000 under the grant');

-- the SECOND renewal of the policy of the truck (the grant of L2 does not
-- match the live policy any more)
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000002', $sql$update public.transporter_vehicles set git_expiry = current_date + 5000 where id = 'f7000000-0000-4000-8000-000000000001'$sql$) is null, 'P3R7-1n4: the administration renews the policy of the truck again');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'delivered' where id = '17000000-0000-4000-8000-000000000002'$sql$) is null, 'P3R7-1o: the operations deliver L2 with an unchanged value after the renewal');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '17000000-0000-4000-8000-000000000002'
     and status = 'delivered';$sql$,
  1,
  'P3R7-1p: L2 is delivered');

-- ===========================================================================
-- 2 - M1: THE LEGACY ROWS (a main-era DELIVERED leg WITHOUT a truck)
--
--   No grant can repair such a leg (the leg has no truck and no snapshot):
--   the plain cancel and the notes edit have to work and the raise has to be
--   refused.
-- ===========================================================================
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'cancelled' where id = '17000000-0000-4000-8000-000000000003'$sql$) is null, 'P3R7-2a: the operations cancel the legacy load L3 with a delivered truckless leg');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '17000000-0000-4000-8000-000000000003'
     and status = 'cancelled';$sql$,
  1,
  'P3R7-2b: the legacy load L3 is cancelled');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.loads set status = 'cancelled' where id = '17000000-0000-4000-8000-000000000004'$sql$) is null, 'P3R7-2c: the management cancels the legacy load L4 with a delivered truckless leg');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '17000000-0000-4000-8000-000000000004'
     and status = 'cancelled';$sql$,
  1,
  'P3R7-2d: the legacy load L4 is cancelled');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set notes = 't27 - the notes edit of a legacy load' where id = '17000000-0000-4000-8000-000000000005'$sql$) is null, 'P3R7-2e: the operations edit the notes of the legacy load L5');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '17000000-0000-4000-8000-000000000005'
     and notes = 't27 - the notes edit of a legacy load'
     and load_value_zar = 400000.00;$sql$,
  1,
  'P3R7-2f: the notes edit of the legacy load L5 is stored');

-- the CONTROL: the raise of a legacy load with a delivered truckless leg is
-- refused - the leg has no truck and no cover at all
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.loads set load_value_zar = 600000.00, edit_reason = 'A reason long enough for the override rule' where id = '17000000-0000-4000-8000-000000000005'$sql$)), 'P3R7-2g: the raise of the legacy load L5 is refused');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '17000000-0000-4000-8000-000000000005'
     and load_value_zar = 400000.00;$sql$,
  1,
  'P3R7-2h: the value of the legacy load L5 is still 400 000');

-- ===========================================================================
-- 3 - M2: THE BLANK POLICY (the exact sequence of Dennis, p3r6b)
-- ===========================================================================

-- (a) the delivery of the leg of L6 (the snapshot of the truck is taken)
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.legs set status = 'delivered' where id = '27000000-0000-4000-8000-000000000008'$sql$) is null, 'P3R7-3a: the operations deliver the leg of L6');

-- (b) the administration saves a BLANK policy number on the truck
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000002', $sql$update public.transporter_vehicles set git_policy_number = '   ' where id = 'f7000000-0000-4000-8000-000000000003'$sql$) is null, 'P3R7-3b: the administration saves a blank policy number on the truck of L6');

select tap.is_count($sql$
  select count(*) from public.transporter_vehicles
   where id = 'f7000000-0000-4000-8000-000000000003'
     and git_policy_number is null;$sql$,
  1,
  'P3R7-3c: the blank policy number of the truck is stored as MISSING');

-- (c) the management grants 600 000 on that leg
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$insert into public.git_overrides (leg_id, reason, granted_vehicle_id, granted_value_zar) values ('27000000-0000-4000-8000-000000000008', 'A reason long enough for the override rule', 'f7000000-0000-4000-8000-000000000003', 600000.00)$sql$) is null, 'P3R7-3d: the management grants 600 000 on the leg of L6');

-- (d) the raise of the load to 600 000 - it has to be REFUSED
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.loads set load_value_zar = 600000.00, edit_reason = 'A reason long enough for the override rule' where id = '17000000-0000-4000-8000-000000000006'$sql$)), 'P3R7-3e: the raise of L6 to 600 000 under the blank policy is refused');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '17000000-0000-4000-8000-000000000006'
     and load_value_zar = 400000.00;$sql$,
  1,
  'P3R7-3f: the value of L6 is still 400 000 after the refused raise');

-- (e) the other blanks are stored as MISSING as well
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000002', $sql$update public.transporter_vehicles set git_policy_number = E'\t' where id = 'f7000000-0000-4000-8000-000000000003'$sql$) is null, 'P3R7-3g: the administration saves a tab as the policy number');

select tap.is_count($sql$
  select count(*) from public.transporter_vehicles
   where id = 'f7000000-0000-4000-8000-000000000003'
     and git_policy_number is null;$sql$,
  1,
  'P3R7-3h: the tab is stored as MISSING');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000002', $sql$update public.transporter_vehicles set git_policy_number = E'\n' where id = 'f7000000-0000-4000-8000-000000000003'$sql$) is null, 'P3R7-3i: the administration saves a newline as the policy number');

select tap.is_count($sql$
  select count(*) from public.transporter_vehicles
   where id = 'f7000000-0000-4000-8000-000000000003'
     and git_policy_number is null;$sql$,
  1,
  'P3R7-3j: the newline is stored as MISSING');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000002', $sql$update public.transporter_vehicles set git_policy_number = U&'\00a0' where id = 'f7000000-0000-4000-8000-000000000003'$sql$) is null, 'P3R7-3k: the administration saves a no-break space as the policy number');

select tap.is_count($sql$
  select count(*) from public.transporter_vehicles
   where id = 'f7000000-0000-4000-8000-000000000003'
     and git_policy_number is null;$sql$,
  1,
  'P3R7-3l: the no-break space is stored as MISSING');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000002', $sql$update public.transporter_vehicles set git_policy_number = U&'\200b' where id = 'f7000000-0000-4000-8000-000000000003'$sql$) is null, 'P3R7-3m: the administration saves a zero width space as the policy number');

select tap.is_count($sql$
  select count(*) from public.transporter_vehicles
   where id = 'f7000000-0000-4000-8000-000000000003'
     and git_policy_number is null;$sql$,
  1,
  'P3R7-3n: the zero width space is stored as MISSING');

-- (f) THE POSITIVE CONTROL: a truck with a REAL policy still works
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.legs set status = 'delivered' where id = '27000000-0000-4000-8000-000000000009'$sql$) is null, 'P3R7-3o: the operations deliver the leg of L7');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$insert into public.git_overrides (leg_id, reason, granted_vehicle_id, granted_value_zar) values ('27000000-0000-4000-8000-000000000009', 'A reason long enough for the override rule', 'f7000000-0000-4000-8000-000000000004', 600000.00)$sql$) is null, 'P3R7-3p: the management grants 600 000 on the leg of L7');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.loads set load_value_zar = 600000.00, edit_reason = 'A reason long enough for the override rule' where id = '17000000-0000-4000-8000-000000000007'$sql$) is null, 'P3R7-3q: the raise of L7 to 600 000 under the grant with a real policy works');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '17000000-0000-4000-8000-000000000007'
     and load_value_zar = 600000.00;$sql$,
  1,
  'P3R7-3r: the value of L7 is 600 000');

-- ===========================================================================
-- 4 - S1: A GRANT WITH A NULL DAY DOES NOT MATCH A LEG WITH A NULL DAY
-- ===========================================================================
do $$ begin perform tap.p3_try($sql$
  alter table public.git_overrides disable trigger user;$sql$); end $$;

select tap.ok(tap.p3_try($s$insert into public.git_overrides (leg_id, reason, granted_vehicle_id, granted_value_zar, granted_delivery_date, granted_policy_number, granted_cover_limit_zar, granted_policy_expiry) values ('27000000-0000-4000-8000-00000000000a', 'A reason long enough for the override rule', 'f7000000-0000-4000-8000-000000000009', 600000.00, null, 'GIT-R7-I', 500000.00, current_date + 3650) on conflict do nothing$s$) is null, 'P3R7-4a: the LEGACY grant with no day is stored (the application may never write one)');

do $$ begin perform tap.p3_try($sql$
  alter table public.git_overrides enable trigger user;$sql$); end $$;

select tap.is_count($sql$
  select count(*) from public.git_overrides
   where leg_id = '27000000-0000-4000-8000-00000000000a'
     and granted_delivery_date is null;$sql$,
  1,
  'P3R7-4b: the grant of the leg without a day carries no day');

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.loads set load_value_zar = 600000.00, edit_reason = 'A reason long enough for the override rule' where id = '17000000-0000-4000-8000-000000000008'$sql$)), 'P3R7-4c: the raise of L8 under the grant with a NULL day is refused');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '17000000-0000-4000-8000-000000000008'
     and load_value_zar = 400000.00;$sql$,
  1,
  'P3R7-4d: the value of L8 is still 400 000');

-- ===========================================================================
-- 5 - MAX'S DECISION: A CANCELLED LEG IS NOT COUNTED
-- ===========================================================================

-- (a) the ML with ONE CANCELLED truckless leg and two covered legs
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'active' where id = '17000000-0000-4000-8000-000000000009'$sql$) is null, 'P3R7-5a: the operations activate the ML L9 with a cancelled truckless leg');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '17000000-0000-4000-8000-000000000009'
     and status = 'active';$sql$,
  1,
  'P3R7-5b: L9 is active');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'delivered' where id = '17000000-0000-4000-8000-000000000009'$sql$) is null, 'P3R7-5c: the operations deliver the ML L9 with a cancelled truckless leg');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '17000000-0000-4000-8000-000000000009'
     and status = 'delivered';$sql$,
  1,
  'P3R7-5d: L9 is delivered');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '27000000-0000-4000-8000-00000000000b'
     and status = 'cancelled'
     and git_snapshot_policy_number is null
     and git_snapshot_cover_limit_zar is null;$sql$,
  1,
  'P3R7-5e: the cancelled leg of L9 stays cancelled with an empty snapshot');

-- (b) the LC with ONE CANCELLED truckless leg and one covered leg
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'active' where id = '17000000-0000-4000-8000-00000000000a'$sql$) is null, 'P3R7-5f: the operations activate the LC L10 with a cancelled truckless leg');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'delivered' where id = '17000000-0000-4000-8000-00000000000a'$sql$) is null, 'P3R7-5g: the operations deliver the LC L10 with a cancelled truckless leg');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '17000000-0000-4000-8000-00000000000a'
     and status = 'delivered';$sql$,
  1,
  'P3R7-5h: L10 is delivered');

-- (c) the MINIMUM OF THE LEGS: an ML with one covered leg and one cancelled
--     leg has only ONE leg that carries goods - it may not be activated and
--     it may not be delivered
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'active' where id = '17000000-0000-4000-8000-00000000000b'$sql$)), 'P3R7-5i: the activation of the ML L11 with one covered leg and one cancelled leg is refused');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '17000000-0000-4000-8000-00000000000b'
     and status = 'draft';$sql$,
  1,
  'P3R7-5j: L11 is still a draft');

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'delivered' where id = '17000000-0000-4000-8000-00000000000b'$sql$)), 'P3R7-5k: the delivery of the ML L11 with one covered leg and one cancelled leg is refused');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '17000000-0000-4000-8000-00000000000b'
     and status = 'draft';$sql$,
  1,
  'P3R7-5l: L11 is still a draft after the refused delivery');

-- (d) a load whose ONLY leg is cancelled may not be delivered
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'delivered' where id = '17000000-0000-4000-8000-00000000000c'$sql$)), 'P3R7-5m: the delivery of the load L12 whose only leg is cancelled is refused');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '17000000-0000-4000-8000-00000000000c'
     and status = 'draft';$sql$,
  1,
  'P3R7-5n: L12 is still a draft');

rollback;
