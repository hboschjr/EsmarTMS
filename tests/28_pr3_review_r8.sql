-- plan: 44
-- tests/28_pr3_review_r8.sql
--
-- PR3 - REVIEW ROUND 8 (Dennis, the review at head 8423588): the two
-- must-fixes of the round 7 (M1 - a HANGUL FILLER policy number counts as a
-- real policy; M2 - an ACTIVE ML can cancel legs below the minimum count and
-- still deliver).
--
-- THE ROOT CAUSE OF M1:
--
--   private.vehicles_policy_normalise() (101500:218-220) nulls a policy
--   number ONLY when private.visible_text() is empty.  U+3164, U+FFA0,
--   U+115F and U+1160 are not whitespace and not invisible: they SURVIVE
--   visible_text and they count as letters of the locale, so the matcher
--   (101500:175-192), the assignment check private.git_check_leg()
--   (101100:351-357) and the snapshot check private.git_assert_delivered_leg()
--   (101300:212-216) all accept them.  A leg delivers on such a policy and a
--   grant on it lifts the load above the cover.
--
--   THE TEST OF THE POLICY NUMBER WAS THE TEST OF THE LOCALE:
--   `~ '[[:alnum:]]'` matches EVERY letter of the collation of the database.
--   On a C/C.UTF-8 database the Hangul fillers are not alnum and the bug is
--   invisible; on en_US (the locale of a Supabase project) they ARE alnum and
--   the hole is open.  The rule is now ONE predicate that does not depend on
--   the locale at all: private.policy_is_real() - a policy number is real
--   when it holds an ASCII letter or an ASCII digit.
--
-- THE ROOT CAUSE OF M2:
--
--   private.loads_guard() (101500:310-329) runs the count of the legs ONLY
--   on the activation and on draft -> delivered.  An ACTIVE ML may therefore
--   cancel its legs until one is left and then deliver.
--
-- House rules of this file (the house rules of tests/27_pr3_review_r7.sql):
--   * every assertion decides on a STORED value, on a CATALOG fact or on a
--     REFUSAL - never on "no error" alone;
--   * a write that has to be refused may be refused with an error or it may be
--     ignored silently by the RLS - in both cases the STORED value decides;
--   * every row is made up.
--
-- The fixtures (all synthetic):
--   b8000000-...-000000000001  Test Transporter R8
--   f8000000-...-000000000001  T1 - the INSERT test of U+3164
--   f8000000-...-000000000002  T2 - the INSERT test of U+FFA0
--   f8000000-...-000000000003  T3 - the INSERT test of U+115F
--   f8000000-...-000000000004  T4 - the INSERT test of U+1160
--   f8000000-...-000000000005  T5 - the UPDATE test (GIT-R8-UPD, no legs)
--   f8000000-...-000000000006  T6 - the filler truck of the live sequence
--   f8000000-...-000000000007  T7 - GIT-R8-BIG, cover 10 000 000
--   f8000000-...-000000000009  T9 - the truck of the LEGACY delivered leg
--   f8000000-...-00000000000a  TA - GIT-R8-CTRL, cover 500 000 (the control)
--   f8000000-...-00000000000b  TB - POL-7 (the control)
--   f8000000-...-00000000000c  TC - ' POL-7 ' (the control)
--   f8000000-...-00000000000d  TD - POL<NBSP>1 (the control)
--   f8000000-...-00000000000e  the eight trucks of 10 000 000 of the M2 legs
--   18000000-...-000000000001  L1 - the live sequence (the filler truck)
--   18000000-...-000000000002  L2 - the LEGACY delivered leg (a filler
--                                 snapshot), the grant and the raise
--   18000000-...-000000000003  L3 - the control with a REAL policy
--   18000000-...-000000000004  L4 - the ML of M2 with 2 legs
--   18000000-...-000000000005  L5 - the ML of M2 with 3 legs
--   18000000-...-000000000006  L6 - the ML of M2 with 3 legs (the control)
--   18000000-...-000000000007  L7 - the LC of M2 (the control)
--   38000000-...-000000000001  the leg of L1 (on the filler truck)
--   38000000-...-000000000002  the LEGACY delivered leg of L2 (a filler
--                                 snapshot, written with the triggers off)
--   38000000-...-000000000003  the leg of L3 (on the truck of the control)
--   38000000-...-000000000004  the legs of L4, L5, L6 and L7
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
    values ('b8000000-0000-4000-8000-000000000001', 'Test Transporter R8', 'TR-R8',
            'Test Transporter R8', 'draft')
    on conflict (id) do nothing;$s$);

  -- the four trucks of the INSERT test and the truck of the UPDATE test
  perform tap.p3_try($s$
    insert into public.transporter_vehicles
      (id, transporter_id, registration, git_policy_number, git_insurer,
       git_cover_limit_zar, git_expiry, driver_licence_expiry)
    values ('f8000000-0000-4000-8000-000000000001', 'b8000000-0000-4000-8000-000000000001',
            'TEST-R8-01', U&'\3164', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
           ('f8000000-0000-4000-8000-000000000002', 'b8000000-0000-4000-8000-000000000001',
            'TEST-R8-02', U&'\FFA0', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
           ('f8000000-0000-4000-8000-000000000003', 'b8000000-0000-4000-8000-000000000001',
            'TEST-R8-03', U&'\115F', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
           ('f8000000-0000-4000-8000-000000000004', 'b8000000-0000-4000-8000-000000000001',
            'TEST-R8-04', U&'\1160', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
           ('f8000000-0000-4000-8000-000000000005', 'b8000000-0000-4000-8000-000000000001',
            'TEST-R8-05', 'GIT-R8-UPD', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900)
    on conflict (id) do nothing;$s$);

  -- the truck of the live sequence, the big truck, the truck of the LEGACY
  -- delivered leg and the four trucks of the controls
  perform tap.p3_try($s$
    insert into public.transporter_vehicles
      (id, transporter_id, registration, git_policy_number, git_insurer,
       git_cover_limit_zar, git_expiry, driver_licence_expiry)
    values ('f8000000-0000-4000-8000-000000000006', 'b8000000-0000-4000-8000-000000000001',
            'TEST-R8-06', U&'\3164', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
           ('f8000000-0000-4000-8000-000000000007', 'b8000000-0000-4000-8000-000000000001',
            'TEST-R8-07', 'GIT-R8-BIG', 'Test Insurer', 10000000.00, current_date + 3650, current_date + 900),
           ('f8000000-0000-4000-8000-000000000009', 'b8000000-0000-4000-8000-000000000001',
            'TEST-R8-09', U&'\3164', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
           ('f8000000-0000-4000-8000-00000000000a', 'b8000000-0000-4000-8000-000000000001',
            'TEST-R8-10', 'GIT-R8-CTRL', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
           ('f8000000-0000-4000-8000-00000000000b', 'b8000000-0000-4000-8000-000000000001',
            'TEST-R8-11', 'POL-7', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
           ('f8000000-0000-4000-8000-00000000000c', 'b8000000-0000-4000-8000-000000000001',
            'TEST-R8-12', ' POL-7 ', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
           ('f8000000-0000-4000-8000-00000000000d', 'b8000000-0000-4000-8000-000000000001',
            'TEST-R8-13', 'POL' || U&'\00A0' || '1', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900)
    on conflict (id) do nothing;$s$);

  -- the eight trucks of the M2 legs (a cover of 10 000 000)
  perform tap.p3_try($s$
    insert into public.transporter_vehicles
      (id, transporter_id, registration, git_policy_number, git_insurer,
       git_cover_limit_zar, git_expiry, driver_licence_expiry)
    values ('f8000000-0000-4000-8000-00000000000e', 'b8000000-0000-4000-8000-000000000001',
            'TEST-R8-14', 'GIT-R8-M2-1', 'Test Insurer', 10000000.00, current_date + 3650, current_date + 900),
           ('f8000000-0000-4000-8000-00000000000f', 'b8000000-0000-4000-8000-000000000001',
            'TEST-R8-15', 'GIT-R8-M2-2', 'Test Insurer', 10000000.00, current_date + 3650, current_date + 900),
           ('f8000000-0000-4000-8000-000000000010', 'b8000000-0000-4000-8000-000000000001',
            'TEST-R8-16', 'GIT-R8-M2-3', 'Test Insurer', 10000000.00, current_date + 3650, current_date + 900),
           ('f8000000-0000-4000-8000-000000000011', 'b8000000-0000-4000-8000-000000000001',
            'TEST-R8-17', 'GIT-R8-M2-4', 'Test Insurer', 10000000.00, current_date + 3650, current_date + 900),
           ('f8000000-0000-4000-8000-000000000012', 'b8000000-0000-4000-8000-000000000001',
            'TEST-R8-18', 'GIT-R8-M2-5', 'Test Insurer', 10000000.00, current_date + 3650, current_date + 900),
           ('f8000000-0000-4000-8000-000000000013', 'b8000000-0000-4000-8000-000000000001',
            'TEST-R8-19', 'GIT-R8-M2-6', 'Test Insurer', 10000000.00, current_date + 3650, current_date + 900),
           ('f8000000-0000-4000-8000-000000000014', 'b8000000-0000-4000-8000-000000000001',
            'TEST-R8-20', 'GIT-R8-M2-7', 'Test Insurer', 10000000.00, current_date + 3650, current_date + 900),
           ('f8000000-0000-4000-8000-000000000015', 'b8000000-0000-4000-8000-000000000001',
            'TEST-R8-21', 'GIT-R8-M2-8', 'Test Insurer', 10000000.00, current_date + 3650, current_date + 900)
    on conflict (id) do nothing;$s$);

  -- the seven loads
  perform tap.p3_try($s$
    insert into public.loads (id, kind, customer_id, load_value_zar, notes)
    values ('18000000-0000-4000-8000-000000000001', 'ML', 'c0000000-0000-4000-8000-000000000001',
            400000.00, 't28 L1 - the live sequence on a filler policy'),
           ('18000000-0000-4000-8000-000000000002', 'ML', 'c0000000-0000-4000-8000-000000000001',
            400000.00, 't28 L2 - the legacy delivered leg with a filler snapshot'),
           ('18000000-0000-4000-8000-000000000003', 'LC', 'c0000000-0000-4000-8000-000000000001',
            400000.00, 't28 L3 - the control with a real policy'),
           ('18000000-0000-4000-8000-000000000004', 'ML', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't28 L4 - the ML of M2 with 2 legs'),
           ('18000000-0000-4000-8000-000000000005', 'ML', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't28 L5 - the ML of M2 with 3 legs'),
           ('18000000-0000-4000-8000-000000000006', 'ML', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't28 L6 - the ML of M2 with 3 legs (the control)'),
           ('18000000-0000-4000-8000-000000000007', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't28 L7 - the LC of M2 (the control)')
    on conflict (id) do nothing;$s$);

  -- the legs of the M2 loads and of the control
  perform tap.p3_try($s$
    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date, status)
    values ('38000000-0000-4000-8000-000000000003', '18000000-0000-4000-8000-000000000003', 1,
            'b8000000-0000-4000-8000-000000000001', 'f8000000-0000-4000-8000-00000000000a',
            current_date + 10, 'planned'),
           ('38000000-0000-4000-8000-000000000004', '18000000-0000-4000-8000-000000000004', 1,
            'b8000000-0000-4000-8000-000000000001', 'f8000000-0000-4000-8000-00000000000e',
            current_date + 10, 'planned'),
           ('38000000-0000-4000-8000-000000000005', '18000000-0000-4000-8000-000000000004', 2,
            'b8000000-0000-4000-8000-000000000001', 'f8000000-0000-4000-8000-00000000000f',
            current_date + 10, 'planned'),
           ('38000000-0000-4000-8000-000000000006', '18000000-0000-4000-8000-000000000005', 1,
            'b8000000-0000-4000-8000-000000000001', 'f8000000-0000-4000-8000-000000000010',
            current_date + 10, 'planned'),
           ('38000000-0000-4000-8000-000000000007', '18000000-0000-4000-8000-000000000005', 2,
            'b8000000-0000-4000-8000-000000000001', 'f8000000-0000-4000-8000-000000000011',
            current_date + 10, 'planned'),
           ('38000000-0000-4000-8000-000000000008', '18000000-0000-4000-8000-000000000005', 3,
            'b8000000-0000-4000-8000-000000000001', 'f8000000-0000-4000-8000-000000000012',
            current_date + 10, 'planned'),
           ('38000000-0000-4000-8000-000000000009', '18000000-0000-4000-8000-000000000006', 1,
            'b8000000-0000-4000-8000-000000000001', 'f8000000-0000-4000-8000-000000000013',
            current_date + 10, 'planned'),
           ('38000000-0000-4000-8000-00000000000a', '18000000-0000-4000-8000-000000000006', 2,
            'b8000000-0000-4000-8000-000000000001', 'f8000000-0000-4000-8000-000000000014',
            current_date + 10, 'planned'),
           ('38000000-0000-4000-8000-00000000000b', '18000000-0000-4000-8000-000000000006', 3,
            'b8000000-0000-4000-8000-000000000001', 'f8000000-0000-4000-8000-000000000015',
            current_date + 10, 'planned'),
           ('38000000-0000-4000-8000-00000000000c', '18000000-0000-4000-8000-000000000007', 1,
            'b8000000-0000-4000-8000-000000000001', 'f8000000-0000-4000-8000-000000000012',
            current_date + 10, 'planned')
    on conflict (id) do nothing;$s$);
end
$$;

-- ---------------------------------------------------------------------------
-- the LEG of L1 on the filler truck: the assignment is refused.  The message
-- of the server is kept, so that the assertion can read WHY it was refused.
-- ---------------------------------------------------------------------------
create temporary table r8_setup_error (what text primary key, msg text);

do $$
declare
  v_err text;
begin
  begin
    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date, status)
    values ('38000000-0000-4000-8000-000000000001', '18000000-0000-4000-8000-000000000001', 1,
            'b8000000-0000-4000-8000-000000000001', 'f8000000-0000-4000-8000-000000000006',
            current_date + 10, 'planned');
  exception when others then
    v_err := regexp_replace(sqlerrm, '[\r\n]+', ' ', 'g');
  end;
  insert into r8_setup_error values ('leg-on-the-filler-truck', coalesce(v_err, '<no error>'));
end
$$;

-- ---------------------------------------------------------------------------
-- the LEGACY delivered leg of L2 (the round-4 pattern): the rows that the
-- application may never write - a DELIVERED leg whose SNAPSHOT holds a
-- filler policy number.  They are written as postgres with the triggers of
-- the legs switched off.
-- ---------------------------------------------------------------------------
do $$ begin perform tap.p3_try($sql$
  alter table public.legs disable trigger user;$sql$); end $$;

do $$
begin
  perform tap.p3_try($s$
    insert into public.legs
      (id, load_id, seq, transporter_id, vehicle_id, delivery_date, status,
       git_snapshot_policy_number, git_snapshot_cover_limit_zar, git_snapshot_expiry)
    values ('38000000-0000-4000-8000-000000000002', '18000000-0000-4000-8000-000000000002', 1,
            'b8000000-0000-4000-8000-000000000001', 'f8000000-0000-4000-8000-000000000009',
            current_date + 10, 'delivered',
            U&'\3164', 500000.00, current_date + 3650)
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
   where id in ('38000000-0000-4000-8000-000000000003', '38000000-0000-4000-8000-000000000004',
                '38000000-0000-4000-8000-00000000000c');$sql$,
  3,
  'P3R8-0a: the fixtures of the round 8 are in place');

-- ===========================================================================
-- 1 - M1: A POLICY NUMBER THAT IS NOT REAL IS STORED AS MISSING
--
-- The four Hangul fillers (U+3164, U+FFA0, U+115F, U+1160) are not
-- whitespace and not invisible: they survive private.visible_text() and they
-- count as letters of the locale.  A policy number that holds no ASCII
-- letter and no ASCII digit is no policy number at all: it is stored as
-- MISSING.
-- ===========================================================================
select tap.is_count($sql$
  select count(*) from public.transporter_vehicles
   where id = 'f8000000-0000-4000-8000-000000000001'
     and git_policy_number is null;$sql$,
  1,
  'P3R8-1a: the truck with U+3164 is stored with NO policy number');

select tap.is_count($sql$
  select count(*) from public.transporter_vehicles
   where id = 'f8000000-0000-4000-8000-000000000002'
     and git_policy_number is null;$sql$,
  1,
  'P3R8-1b: the truck with U+FFA0 is stored with NO policy number');

select tap.is_count($sql$
  select count(*) from public.transporter_vehicles
   where id = 'f8000000-0000-4000-8000-000000000003'
     and git_policy_number is null;$sql$,
  1,
  'P3R8-1c: the truck with U+115F is stored with NO policy number');

select tap.is_count($sql$
  select count(*) from public.transporter_vehicles
   where id = 'f8000000-0000-4000-8000-000000000004'
     and git_policy_number is null;$sql$,
  1,
  'P3R8-1d: the truck with U+1160 is stored with NO policy number');

-- the UPDATE of the policy number of a truck that has no leg
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000002', $sql$update public.transporter_vehicles set git_policy_number = U&'\3164' where id = 'f8000000-0000-4000-8000-000000000005'$sql$) is null, 'P3R8-1e: the administration saves U+3164 as the policy number of a truck');

select tap.is_count($sql$
  select count(*) from public.transporter_vehicles
   where id = 'f8000000-0000-4000-8000-000000000005'
     and git_policy_number is null;$sql$,
  1,
  'P3R8-1f: the truck whose policy was changed to U+3164 is stored with NO policy number');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000002', $sql$update public.transporter_vehicles set git_policy_number = U&'\FFA0' where id = 'f8000000-0000-4000-8000-000000000005'$sql$) is null, 'P3R8-1g: the administration saves U+FFA0 as the policy number of a truck');

select tap.is_count($sql$
  select count(*) from public.transporter_vehicles
   where id = 'f8000000-0000-4000-8000-000000000005'
     and git_policy_number is null;$sql$,
  1,
  'P3R8-1h: the truck whose policy was changed to U+FFA0 is stored with NO policy number');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000002', $sql$update public.transporter_vehicles set git_policy_number = U&'\115F' where id = 'f8000000-0000-4000-8000-000000000005'$sql$) is null, 'P3R8-1i: the administration saves U+115F as the policy number of a truck');

select tap.is_count($sql$
  select count(*) from public.transporter_vehicles
   where id = 'f8000000-0000-4000-8000-000000000005'
     and git_policy_number is null;$sql$,
  1,
  'P3R8-1j: the truck whose policy was changed to U+115F is stored with NO policy number');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000002', $sql$update public.transporter_vehicles set git_policy_number = U&'\1160' where id = 'f8000000-0000-4000-8000-000000000005'$sql$) is null, 'P3R8-1k: the administration saves U+1160 as the policy number of a truck');

select tap.is_count($sql$
  select count(*) from public.transporter_vehicles
   where id = 'f8000000-0000-4000-8000-000000000005'
     and git_policy_number is null;$sql$,
  1,
  'P3R8-1l: the truck whose policy was changed to U+1160 is stored with NO policy number');

-- ===========================================================================
-- 2 - M1: THE ASSIGNMENT ON A POLICY NUMBER THAT IS NOT REAL IS REFUSED
--
-- The leg of L1 goes onto the truck whose policy number is a filler.  The
-- assignment has to be refused with 'GIT: missing policy' and the leg is not
-- stored - the load keeps no leg at all and its value does not move.
-- ===========================================================================
select tap.ok(coalesce((select msg from r8_setup_error where what = 'leg-on-the-filler-truck'), '')
             like '%GIT: missing policy%',
  'P3R8-2a: the assignment of a leg on a filler policy is refused with GIT: missing policy');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '38000000-0000-4000-8000-000000000001';$sql$,
  0,
  'P3R8-2b: the leg on the filler truck is NOT stored');

select tap.is_count($sql$
  select count(*) from public.legs
   where load_id = '18000000-0000-4000-8000-000000000001';$sql$,
  0,
  'P3R8-2c: the load L1 holds no leg at all');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '18000000-0000-4000-8000-000000000001'
     and load_value_zar = 400000.00
     and status = 'draft';$sql$,
  1,
  'P3R8-2d: the load L1 keeps its value of 400 000 and stays a draft');

-- ===========================================================================
-- 3 - M1: A GRANT ON A POLICY NUMBER THAT IS NOT REAL NEVER MATCHES
--
-- The EXISTING delivered leg of L2 carries a filler policy in its snapshot
-- (the server owned history of a row that the application may never write).
-- The management grants 600 000 on that leg and raises the load: the raise
-- has to be REFUSED and the load has to keep its value.
-- ===========================================================================
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$insert into public.git_overrides (leg_id, reason, granted_vehicle_id, granted_value_zar) values ('38000000-0000-4000-8000-000000000002', 'A reason long enough for the override rule', 'f8000000-0000-4000-8000-000000000009', 600000.00)$sql$) is null, 'P3R8-3a: the management grants 600 000 on the legacy leg');

select tap.is_count($sql$
  select count(*) from public.git_overrides
   where leg_id = '38000000-0000-4000-8000-000000000002'
     and granted_value_zar = 600000.00
     and granted_policy_number is null;$sql$,
  1,
  'P3R8-3b: the grant names NO policy number (the policy of the truck is not real)');

select tap.ok(coalesce(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.loads set load_value_zar = 600000.00, edit_reason = 'A reason long enough for the override rule' where id = '18000000-0000-4000-8000-000000000002'$sql$), '')
             like '%GIT:%',
  'P3R8-3c: the raise of L2 under the grant is refused with a GIT message');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '18000000-0000-4000-8000-000000000002'
     and load_value_zar = 400000.00;$sql$,
  1,
  'P3R8-3d: the load L2 keeps its value of 400 000');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '38000000-0000-4000-8000-000000000002'
     and status = 'delivered'
     and git_snapshot_policy_number = U&'\3164'
     and git_snapshot_cover_limit_zar = 500000.00;$sql$,
  1,
  'P3R8-3e: the delivered leg keeps its own snapshot (the history is not rewritten)');

-- ===========================================================================
-- 4 - M1: THE POSITIVE CONTROLS (a policy number with TEXT is a policy)
-- ===========================================================================
select tap.is_count($sql$
  select count(*) from public.transporter_vehicles
   where id = 'f8000000-0000-4000-8000-00000000000b'
     and git_policy_number = 'POL-7';$sql$,
  1,
  'P3R8-4a: the policy number POL-7 is stored as it was written');

select tap.is_count($sql$
  select count(*) from public.transporter_vehicles
   where id = 'f8000000-0000-4000-8000-00000000000c'
     and git_policy_number = ' POL-7 ';$sql$,
  1,
  'P3R8-4b: the policy number with spaces around it is stored as it was written');

select tap.is_count($sql$
  select count(*) from public.transporter_vehicles
   where id = 'f8000000-0000-4000-8000-00000000000d'
     and git_policy_number = 'POL' || U&'\00A0' || '1';$sql$,
  1,
  'P3R8-4c: the policy number with a no-break space is stored as it was written');

-- the control of the whole sequence: a REAL policy, a grant and a raise
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.legs set status = 'delivered' where id = '38000000-0000-4000-8000-000000000003'$sql$) is null, 'P3R8-4d: the operations deliver the leg of the control load');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$insert into public.git_overrides (leg_id, reason, granted_vehicle_id, granted_value_zar) values ('38000000-0000-4000-8000-000000000003', 'A reason long enough for the override rule', 'f8000000-0000-4000-8000-00000000000a', 600000.00)$sql$) is null, 'P3R8-4e: the management grants 600 000 on the leg of the control load');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.loads set load_value_zar = 600000.00, edit_reason = 'A reason long enough for the override rule' where id = '18000000-0000-4000-8000-000000000003'$sql$) is null, 'P3R8-4f: the raise of the control load to 600 000 under the grant with a real policy works');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '18000000-0000-4000-8000-000000000003'
     and load_value_zar = 600000.00;$sql$,
  1,
  'P3R8-4g: the control load carries the value of 600 000');

-- ===========================================================================
-- 5 - M2: THE COUNT OF THE LEGS RUNS ON EVERY MOVE TO `delivered`
--
-- An ACTIVE ML may not cancel its legs until one is left and then deliver.
-- The count of the legs (an LC needs exactly 1, an ML at least 2) runs on
-- EVERY move to `delivered`, not only on draft -> delivered.
-- ===========================================================================
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'active' where id = '18000000-0000-4000-8000-000000000004'$sql$) is null, 'P3R8-5a: the operations activate the ML L4 with 2 legs');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.legs set status = 'cancelled' where id = '38000000-0000-4000-8000-000000000004'$sql$) is null, 'P3R8-5b: the operations cancel the leg 1 of L4');

select tap.ok(coalesce(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'delivered' where id = '18000000-0000-4000-8000-000000000004'$sql$), '')
             like '%at least 2 legs%',
  'P3R8-5c: the delivery of L4 with 1 leg is refused (an ML needs at least 2 legs)');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '18000000-0000-4000-8000-000000000004'
     and status = 'active';$sql$,
  1,
  'P3R8-5d: the load L4 stays active');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'active' where id = '18000000-0000-4000-8000-000000000005'$sql$) is null, 'P3R8-5e: the operations activate the ML L5 with 3 legs');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.legs set status = 'cancelled' where id = '38000000-0000-4000-8000-000000000006'$sql$) is null, 'P3R8-5f: the operations cancel the leg 1 of L5');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.legs set status = 'cancelled' where id = '38000000-0000-4000-8000-000000000007'$sql$) is null, 'P3R8-5g: the operations cancel the leg 2 of L5');

select tap.ok(coalesce(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'delivered' where id = '18000000-0000-4000-8000-000000000005'$sql$), '')
             like '%at least 2 legs%',
  'P3R8-5h: the delivery of L5 with 1 leg is refused (an ML needs at least 2 legs)');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '18000000-0000-4000-8000-000000000005'
     and status = 'active';$sql$,
  1,
  'P3R8-5i: the load L5 stays active');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'active' where id = '18000000-0000-4000-8000-000000000006'$sql$) is null, 'P3R8-5j: the operations activate the ML L6 with 3 legs (the control)');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.legs set status = 'cancelled' where id = '38000000-0000-4000-8000-000000000009'$sql$) is null, 'P3R8-5k: the operations cancel the leg 1 of L6');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'delivered' where id = '18000000-0000-4000-8000-000000000006'$sql$) is null, 'P3R8-5l: the delivery of L6 with 2 legs works (the control)');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '18000000-0000-4000-8000-000000000006'
     and status = 'delivered';$sql$,
  1,
  'P3R8-5m: the control load L6 is delivered');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'active' where id = '18000000-0000-4000-8000-000000000007'$sql$) is null, 'P3R8-5n: the operations activate the LC L7 with 1 leg (the control)');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'delivered' where id = '18000000-0000-4000-8000-000000000007'$sql$) is null, 'P3R8-5o: the delivery of the LC L7 with 1 leg works (the control)');

rollback;
