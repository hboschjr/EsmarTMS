-- plan: 90
-- tests/26_pr3_review_r6.sql
--
-- PR3 - REVIEW ROUND 6 (Dennis, the review at head 9001b33): the must-fix T3
-- (the Management edit of a DELIVERED leg can leave it with no truck or with
-- an empty GIT snapshot) - and the ONE FINAL INVARIANT that Max ordered
-- instead of another route-by-route patch.
--
-- THE ROOT CAUSE (four routes, one hole):
--
--   1. private.legs_delivered_lock() runs the no-truck and the empty-snapshot
--      checks of the DELIVERY only on a STATUS change (101200:99-124); the
--      branch for a VEHICLE change on an already closed leg only re-takes the
--      snapshot (101200:125-135) and checks NOTHING.
--   2. private.legs_guard() returns before its checks for a leg that is
--      already closed (101200:273-277): the Management edit of a delivered
--      leg ran NO GIT check at all.
--   3. private.git_override_covers() matched a NULL granted truck to a NULL
--      truck (101100:249) and a NULL granted policy to a NULL LIVE policy
--      (101100:261-263, the IS NOT DISTINCT FROM): an override that named
--      NOTHING matched EVERYTHING.
--   4. private.delivered_leg_git_check() therefore returned early for an
--      edit that had no cover at all, and the load that carried the leg was
--      never looked at again.
--
-- THE DESIGN (Kimi K3.1 Pro, ordered by Max):
--
--   * private.git_override_covers() is STRICT: an override with NO truck or
--     NO policy (a NULL granted truck, a NULL granted policy number, cover or
--     expiry, or a NULL LIVE policy) NEVER matches.
--   * private.git_assert_delivered_leg() is the FINAL checker of a DELIVERED
--     leg: a truck, a NON-EMPTY cover snapshot and the value of the load
--     within that cover (or within an override that MATCHES it).
--   * TWO CONSTRAINT TRIGGERS (NOT DEFERRABLE, FOR EACH ROW) judge the
--     STORED final rows at the end of the statement - on public.legs and on
--     public.loads - whatever the route was.
--   * A CANCELLED leg is EXEMPT: a plain cancel always works.
--
-- House rules of this file (the house rules of tests/25_pr3_review_r5.sql):
--   * every assertion decides on a STORED value, on a CATALOG fact or on a
--     REFUSAL - never on "no error" alone;
--   * a write that has to be refused may be refused with an error or it may
--     be ignored silently by the RLS - in both cases the STORED value
--     decides;
--   * every row is made up.
--
-- The fixtures (all synthetic):
--   b6000000-...-000000000001  Test Transporter R6
--   f6000000-...-000000000001  T1 - cover 500 000, expiry +3650 (GIT-R6-A)
--   f6000000-...-000000000002  T2 - cover 500 000, expiry +3650 (GIT-R6-B)
--   f6000000-...-000000000003  T3 - NO policy, NO cover, NO expiry (the truck
--                              that a grant may name)
--   f6000000-...-000000000004  T4 - cover 500 000, expiry +3650 (GIT-R6-D),
--                              RENEWED to 900 000 after the delivery
--   f6000000-...-000000000005  T5 - cover 500 000, expiry +3650 (GIT-R6-E)
--   f6000000-...-000000000006  T6 - cover 500 000, expiry +3650 (GIT-R6-F)
--   f6000000-...-000000000007  T7 - the policy is CLEARED after the leg is
--                              on it (the empty snapshot)
--   16000000-...-000000000001  L1 - DRAFT LC, value 100 000 (the exact
--                              repro of Dennis, p3r5b)
--   16000000-...-000000000002  L2 - DRAFT LC (T3b on a DRAFT parent)
--   16000000-...-000000000003  L3 - DELIVERED LC (T3b on a DELIVERED parent)
--   16000000-...-000000000004  L4 - DRAFT LC (the value raise after a
--                              delivery)
--   16000000-...-000000000005  L5 - DRAFT LC (the direct leg update)
--   16000000-...-000000000006  L6 - DRAFT LC (the close of the load)
--   16000000-...-000000000007  L7 - DRAFT LC (the INSERT of a delivered leg)
--   16000000-...-000000000008  L8 - DRAFT LC (the plain cancel)
--   16000000-...-000000000009  L9 - DRAFT LC with a truckless leg (the plain
--                              cancel)
--   16000000-...-00000000000a  L10 - ACTIVE LC (the plain cancel)
--   16000000-...-00000000000b  L11 - DRAFT LC with a truckless leg (the
--                              cancelled truckless leg keeps an empty
--                              snapshot)
--   16000000-...-00000000000c  L12 - DRAFT LC (the renewal of the policy of
--                              a closed-leg truck)
--   16000000-...-00000000000d  L13 - DRAFT LC (the normal covered delivery)
--   16000000-...-00000000000e  L14 - DRAFT LC (the clear WITHOUT a grant)
--   16000000-...-00000000000f  L15 - DRAFT LC (the delivery of a leg whose
--                              truck has no policy)
--   26000000-...-000000000001  the truckless leg of L1 (the repro of
--                              Dennis, p3r5b)
--   26000000-...-000000000002  the leg of L2 (on T1)
--   26000000-...-000000000003  the leg of L3 (on T1)
--   26000000-...-000000000004  the leg of L4 (on T4)
--   26000000-...-000000000005  the leg of L5 (on T1)
--   26000000-...-000000000006  the leg of L6 (on T1)
--   26000000-...-000000000007  the leg of L7 (on T1 - it is never stored)
--   26000000-...-000000000009  the truckless leg of L9
--   26000000-...-00000000000a  the leg of L10 (on T1)
--   26000000-...-00000000000b  the truckless leg of L11
--   26000000-...-00000000000c  the leg of L12 (on T6)
--   26000000-...-00000000000d  the leg of L13 (on T2)
--   26000000-...-00000000000e  the leg of L14 (on T1)
--   26000000-...-00000000000f  the leg of L15 (on T7)
--   f6000000-...-000000000008  T8 - cover 500 000, expiry +3650 (GIT-R6-H)
--   16000000-...-000000000010  L16 - DRAFT ML (the cancelled load with a
--                              DELIVERED leg - the gap of the round 6b)
--   16000000-...-000000000011  L17 - DRAFT ML (the cancel and the raise in ONE
--                              statement)
--   16000000-...-000000000012  L18 - DRAFT ML (the control: the plain cancel
--                              with a delivered leg)
--   16000000-...-000000000013  L19 - DRAFT ML (the control: the plain cancel
--                              of a draft with no delivered leg)
--   16000000-...-000000000014  L20 - DRAFT ML (the control: the plain cancel
--                              of an ACTIVE load with no delivered leg)
--   26000000-...-000000000010  the leg 1 of L16 (on T1 - it is delivered)
--   26000000-...-000000000011  the leg 2 of L16 (on T8 - it stays open)
--   26000000-...-000000000012  the leg 1 of L17 (on T1 - it is delivered)
--   26000000-...-000000000013  the leg 2 of L17 (on T8 - it stays open)
--   26000000-...-000000000014  the leg 1 of L18 (on T1 - it is delivered)
--   26000000-...-000000000015  the leg 2 of L18 (on T8 - it stays open)
--   26000000-...-000000000016  the leg 1 of L19 (on T1)
--   26000000-...-000000000017  the leg 2 of L19 (on T8)
--   26000000-...-000000000018  the leg 1 of L20 (on T1)
--   26000000-...-000000000019  the leg 2 of L20 (on T8)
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
    values ('b6000000-0000-4000-8000-000000000001', 'Test Transporter R6', 'TR-R6',
            'Test Transporter R6', 'draft')
    on conflict (id) do nothing;$s$);

  perform tap.p3_try($s$
    insert into public.transporter_vehicles
      (id, transporter_id, registration, git_policy_number, git_insurer,
       git_cover_limit_zar, git_expiry, driver_licence_expiry)
    values ('f6000000-0000-4000-8000-000000000001', 'b6000000-0000-4000-8000-000000000001',
            'TEST-R6-01', 'GIT-R6-A', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
           ('f6000000-0000-4000-8000-000000000002', 'b6000000-0000-4000-8000-000000000001',
            'TEST-R6-02', 'GIT-R6-B', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
           ('f6000000-0000-4000-8000-000000000003', 'b6000000-0000-4000-8000-000000000001',
            'TEST-R6-03', null, 'Test Insurer', null, null, current_date + 900),
           ('f6000000-0000-4000-8000-000000000004', 'b6000000-0000-4000-8000-000000000001',
            'TEST-R6-04', 'GIT-R6-D', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
           ('f6000000-0000-4000-8000-000000000005', 'b6000000-0000-4000-8000-000000000001',
            'TEST-R6-05', 'GIT-R6-E', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
           ('f6000000-0000-4000-8000-000000000006', 'b6000000-0000-4000-8000-000000000001',
            'TEST-R6-06', 'GIT-R6-F', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
           ('f6000000-0000-4000-8000-000000000007', 'b6000000-0000-4000-8000-000000000001',
            'TEST-R6-07', 'GIT-R6-G', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900)
    on conflict (id) do nothing;$s$);

  perform tap.p3_try($s$
    insert into public.loads (id, kind, customer_id, load_value_zar, notes)
    values ('16000000-0000-4000-8000-000000000001', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't26 L1 - the repro of Dennis (p3r5b)'),
           ('16000000-0000-4000-8000-000000000002', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't26 L2 - T3b on a draft parent'),
           ('16000000-0000-4000-8000-000000000003', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't26 L3 - T3b on a delivered parent'),
           ('16000000-0000-4000-8000-000000000004', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't26 L4 - the value raise after a delivery'),
           ('16000000-0000-4000-8000-000000000005', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't26 L5 - the direct leg update'),
           ('16000000-0000-4000-8000-000000000006', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't26 L6 - the close of the load'),
           ('16000000-0000-4000-8000-000000000007', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't26 L7 - the insert of a delivered leg'),
           ('16000000-0000-4000-8000-000000000008', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't26 L8 - the plain cancel'),
           ('16000000-0000-4000-8000-000000000009', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't26 L9 - the plain cancel of a truckless draft'),
           ('16000000-0000-4000-8000-00000000000a', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't26 L10 - the plain cancel of an active load'),
           ('16000000-0000-4000-8000-00000000000b', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't26 L11 - the cancelled truckless leg'),
           ('16000000-0000-4000-8000-00000000000c', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't26 L12 - the renewal of a closed-leg truck'),
           ('16000000-0000-4000-8000-00000000000d', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't26 L13 - the normal covered delivery'),
           ('16000000-0000-4000-8000-00000000000e', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't26 L14 - the clear without a grant'),
           ('16000000-0000-4000-8000-00000000000f', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't26 L15 - the delivery without a policy')
    on conflict (id) do nothing;$s$);

  perform tap.p3_try($s$
    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date, status)
    values ('26000000-0000-4000-8000-000000000001', '16000000-0000-4000-8000-000000000001', 1,
            'b6000000-0000-4000-8000-000000000001', null,
            current_date + 10, 'planned'),
           ('26000000-0000-4000-8000-000000000002', '16000000-0000-4000-8000-000000000002', 1,
            'b6000000-0000-4000-8000-000000000001', 'f6000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned'),
           ('26000000-0000-4000-8000-000000000003', '16000000-0000-4000-8000-000000000003', 1,
            'b6000000-0000-4000-8000-000000000001', 'f6000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned'),
           ('26000000-0000-4000-8000-000000000004', '16000000-0000-4000-8000-000000000004', 1,
            'b6000000-0000-4000-8000-000000000001', 'f6000000-0000-4000-8000-000000000004',
            current_date + 10, 'planned'),
           ('26000000-0000-4000-8000-000000000005', '16000000-0000-4000-8000-000000000005', 1,
            'b6000000-0000-4000-8000-000000000001', 'f6000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned'),
           ('26000000-0000-4000-8000-000000000006', '16000000-0000-4000-8000-000000000006', 1,
            'b6000000-0000-4000-8000-000000000001', 'f6000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned'),
           ('26000000-0000-4000-8000-000000000009', '16000000-0000-4000-8000-000000000009', 1,
            'b6000000-0000-4000-8000-000000000001', null,
            current_date + 10, 'planned'),
           ('26000000-0000-4000-8000-00000000000a', '16000000-0000-4000-8000-00000000000a', 1,
            'b6000000-0000-4000-8000-000000000001', 'f6000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned'),
           ('26000000-0000-4000-8000-00000000000b', '16000000-0000-4000-8000-00000000000b', 1,
            'b6000000-0000-4000-8000-000000000001', null,
            current_date + 10, 'planned'),
           ('26000000-0000-4000-8000-00000000000c', '16000000-0000-4000-8000-00000000000c', 1,
            'b6000000-0000-4000-8000-000000000001', 'f6000000-0000-4000-8000-000000000006',
            current_date + 10, 'planned'),
           ('26000000-0000-4000-8000-00000000000d', '16000000-0000-4000-8000-00000000000d', 1,
            'b6000000-0000-4000-8000-000000000001', 'f6000000-0000-4000-8000-000000000002',
            current_date + 10, 'planned'),
           ('26000000-0000-4000-8000-00000000000e', '16000000-0000-4000-8000-00000000000e', 1,
            'b6000000-0000-4000-8000-000000000001', 'f6000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned'),
           ('26000000-0000-4000-8000-00000000000f', '16000000-0000-4000-8000-00000000000f', 1,
            'b6000000-0000-4000-8000-000000000001', 'f6000000-0000-4000-8000-000000000007',
            current_date + 10, 'planned')
    on conflict (id) do nothing;$s$);

  -- L3 is DELIVERED: its leg is delivered by the cascade of the close
  perform tap.p3_try($s$
    update public.loads set status = 'delivered'
     where id = '16000000-0000-4000-8000-000000000003';$s$);

  -- L10 is ACTIVE
  perform tap.p3_try($s$
    update public.loads set status = 'active'
     where id = '16000000-0000-4000-8000-00000000000a';$s$);

  -- the policy of T7 is CLEARED after its leg is on it: the guard of the
  -- truck would refuse the change (it re-checks the open legs of the truck),
  -- so the triggers are switched off for that one statement - the state that
  -- a legacy row leaves behind.  The snapshot of a delivery of that leg
  -- would then be EMPTY.
  perform tap.p3_try($s$
    alter table public.transporter_vehicles disable trigger user;
    update public.transporter_vehicles
       set git_policy_number = null,
           git_cover_limit_zar = null,
           git_expiry = null
     where id = 'f6000000-0000-4000-8000-000000000007';
    alter table public.transporter_vehicles enable trigger user;$s$);

  -- the fixtures of the ROUND 6B (the cancelled load): T8 and the five loads
  -- L16 - L20 with their two legs each
  perform tap.p3_try($s$
    insert into public.transporter_vehicles
      (id, transporter_id, registration, git_policy_number, git_insurer,
       git_cover_limit_zar, git_expiry, driver_licence_expiry)
    values ('f6000000-0000-4000-8000-000000000008', 'b6000000-0000-4000-8000-000000000001',
            'TEST-R6-08', 'GIT-R6-H', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900)
    on conflict (id) do nothing;$s$);

  perform tap.p3_try($s$
    insert into public.loads (id, kind, customer_id, load_value_zar, notes)
    values ('16000000-0000-4000-8000-000000000010', 'ML', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't26 L16 - the cancelled load with a delivered leg'),
           ('16000000-0000-4000-8000-000000000011', 'ML', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't26 L17 - the cancel and the raise in one statement'),
           ('16000000-0000-4000-8000-000000000012', 'ML', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't26 L18 - the control: the plain cancel with a delivered leg'),
           ('16000000-0000-4000-8000-000000000013', 'ML', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't26 L19 - the control: the plain cancel of a draft'),
           ('16000000-0000-4000-8000-000000000014', 'ML', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't26 L20 - the control: the plain cancel of an active load')
    on conflict (id) do nothing;$s$);

  perform tap.p3_try($s$
    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date, status)
    values ('26000000-0000-4000-8000-000000000010', '16000000-0000-4000-8000-000000000010', 1,
            'b6000000-0000-4000-8000-000000000001', 'f6000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned'),
           ('26000000-0000-4000-8000-000000000011', '16000000-0000-4000-8000-000000000010', 2,
            'b6000000-0000-4000-8000-000000000001', 'f6000000-0000-4000-8000-000000000008',
            current_date + 12, 'planned'),
           ('26000000-0000-4000-8000-000000000012', '16000000-0000-4000-8000-000000000011', 1,
            'b6000000-0000-4000-8000-000000000001', 'f6000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned'),
           ('26000000-0000-4000-8000-000000000013', '16000000-0000-4000-8000-000000000011', 2,
            'b6000000-0000-4000-8000-000000000001', 'f6000000-0000-4000-8000-000000000008',
            current_date + 12, 'planned'),
           ('26000000-0000-4000-8000-000000000014', '16000000-0000-4000-8000-000000000012', 1,
            'b6000000-0000-4000-8000-000000000001', 'f6000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned'),
           ('26000000-0000-4000-8000-000000000015', '16000000-0000-4000-8000-000000000012', 2,
            'b6000000-0000-4000-8000-000000000001', 'f6000000-0000-4000-8000-000000000008',
            current_date + 12, 'planned'),
           ('26000000-0000-4000-8000-000000000016', '16000000-0000-4000-8000-000000000013', 1,
            'b6000000-0000-4000-8000-000000000001', 'f6000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned'),
           ('26000000-0000-4000-8000-000000000017', '16000000-0000-4000-8000-000000000013', 2,
            'b6000000-0000-4000-8000-000000000001', 'f6000000-0000-4000-8000-000000000008',
            current_date + 12, 'planned'),
           ('26000000-0000-4000-8000-000000000018', '16000000-0000-4000-8000-000000000014', 1,
            'b6000000-0000-4000-8000-000000000001', 'f6000000-0000-4000-8000-000000000001',
            current_date + 10, 'planned'),
           ('26000000-0000-4000-8000-000000000019', '16000000-0000-4000-8000-000000000014', 2,
            'b6000000-0000-4000-8000-000000000001', 'f6000000-0000-4000-8000-000000000008',
            current_date + 12, 'planned')
    on conflict (id) do nothing;$s$);
end
$$;

-- ===========================================================================
-- P3R6-1: the EXACT repro of Dennis (p3r5b) - the T3a sequence
--
--   ops:  insert loads (LC, 100 000);
--   ops:  insert legs  (..., vehicle_id NULL, current_date + 10);
--   mgmt: insert into git_overrides (leg_id, reason, granted_vehicle_id,
--                                   granted_value_zar, granted_delivery_date)
--         values (<leg>, '…', NULL, 100 000, current_date + 10);
--   ops:  update legs set vehicle_id = <T1> where id = <leg>;       -- OK
--   ops:  update legs set status = 'delivered' where id = <leg>;   -- OK
--   mgmt: update legs set vehicle_id = NULL, edit_reason = '…'
--         where id = <leg>;                                        -- MUST BE REFUSED
--
-- The grant names NO truck: under the old rule a NULL granted truck matched
-- the NULL truck of the edit (101100:249) and the edit went through, and the
-- leg was left DELIVERED with no truck and with an EMPTY snapshot.
-- ===========================================================================
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$insert into public.git_overrides (leg_id, reason, granted_vehicle_id, granted_value_zar, granted_delivery_date) values ('26000000-0000-4000-8000-000000000001', 'The cargo of L1 is above the cover of the truck', null, 100000.00, current_date + 10)$sql$) is null, 'P3R6-1a: the management grants an override that names NO truck');

select tap.is_count($sql$
  select count(*) from public.git_overrides
   where leg_id = '26000000-0000-4000-8000-000000000001'
     and granted_vehicle_id is null
     and granted_value_zar = 100000.00
     and granted_delivery_date = current_date + 10;$sql$,
  1,
  'P3R6-1a2: the grant of the truckless leg names NO truck (it is the grant of the repro)');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.legs set vehicle_id = 'f6000000-0000-4000-8000-000000000001' where id = '26000000-0000-4000-8000-000000000001'$sql$) is null, 'P3R6-1b: the operations assign the truck T1 to the leg of L1');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.legs set status = 'delivered' where id = '26000000-0000-4000-8000-000000000001'$sql$) is null, 'P3R6-1c: the operations deliver the leg of L1');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '26000000-0000-4000-8000-000000000001'
     and status = 'delivered'
     and vehicle_id = 'f6000000-0000-4000-8000-000000000001'
     and git_snapshot_policy_number = 'GIT-R6-A'
     and git_snapshot_cover_limit_zar = 500000.00
     and git_snapshot_expiry = current_date + 3650;$sql$,
  1,
  'P3R6-1d: the snapshot of the delivered leg of L1 is the cover of its truck');

-- the Management edit that clears the truck of the DELIVERED leg
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.legs set vehicle_id = null, edit_reason = 'A reason long enough for the override rule' where id = '26000000-0000-4000-8000-000000000001'$sql$)), 'P3R6-1e: the Management edit that clears the truck of the DELIVERED leg is refused');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '26000000-0000-4000-8000-000000000001'
     and status = 'delivered'
     and vehicle_id = 'f6000000-0000-4000-8000-000000000001'
     and git_snapshot_policy_number = 'GIT-R6-A'
     and git_snapshot_cover_limit_zar = 500000.00;$sql$,
  1,
  'P3R6-1f: the delivered leg of L1 still has its truck and its snapshot');

-- the raise of the load over the cover is refused (the leg is delivered and
-- its snapshot is the cover of 500 000)
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set load_value_zar = 9000000.00 where id = '16000000-0000-4000-8000-000000000001'$sql$)), 'P3R6-1g: the raise of L1 over the cover of its delivered leg is refused');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '16000000-0000-4000-8000-000000000001'
     and load_value_zar = 100000.00;$sql$,
  1,
  'P3R6-1h: the value of L1 is unchanged');

-- the plain cancel of the load always works
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'cancelled' where id = '16000000-0000-4000-8000-000000000001'$sql$) is null, 'P3R6-1i: the plain cancel of L1 works');

-- ===========================================================================
-- P3R6-2: the T3b sequence on a DRAFT parent (p3r5c)
--
-- The Management grants an override that NAMES a truck without a policy
-- (T3) and then swaps the DELIVERED leg onto that truck.  The old rule
-- matched the NULL granted policy to the NULL LIVE policy (101100:261-263)
-- and the swap went through: the leg was left DELIVERED with an EMPTY
-- snapshot.
-- ===========================================================================
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.legs set status = 'delivered' where id = '26000000-0000-4000-8000-000000000002'$sql$) is null, 'P3R6-2a: the operations deliver the leg of L2');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$insert into public.git_overrides (leg_id, reason, granted_vehicle_id, granted_value_zar, granted_delivery_date) values ('26000000-0000-4000-8000-000000000002', 'The cargo of L2 is above the cover of the truck', 'f6000000-0000-4000-8000-000000000003', 900000.00, current_date + 10)$sql$) is null, 'P3R6-2b: the management grants an override that NAMES the truck without a policy');

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.legs set vehicle_id = 'f6000000-0000-4000-8000-000000000003', edit_reason = 'The vehicle of the leg was replaced' where id = '26000000-0000-4000-8000-000000000002'$sql$)), 'P3R6-2c: the swap of the delivered leg onto the truck without a policy is refused');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '26000000-0000-4000-8000-000000000002'
     and status = 'delivered'
     and vehicle_id = 'f6000000-0000-4000-8000-000000000001'
     and git_snapshot_policy_number = 'GIT-R6-A'
     and git_snapshot_cover_limit_zar = 500000.00;$sql$,
  1,
  'P3R6-2d: the delivered leg of L2 still has its truck and its snapshot');

-- the CONTROL of Dennis (p3r5d): the same grant on an OPEN leg, followed by
-- the delivery, is refused - a delivery without a cover is no delivery
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.legs set status = 'delivered' where id = '26000000-0000-4000-8000-00000000000f'$sql$))
   and tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.legs set status = 'delivered' where id = '26000000-0000-4000-8000-00000000000f'$sql$) ilike '%cover of its truck%',
  'P3R6-2e: the delivery of the leg whose truck has no policy is refused (the snapshot would be empty)');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '26000000-0000-4000-8000-00000000000f'
     and status <> 'delivered'
     and git_snapshot_policy_number is null
     and git_snapshot_cover_limit_zar is null
     and git_snapshot_expiry is null;$sql$,
  1,
  'P3R6-2f: the leg of L15 is not delivered and its snapshot is empty');

-- ===========================================================================
-- P3R6-3: the T3b sequence on a DELIVERED parent (p3r5e)
--
-- The same grant and the same swap, but the parent load is DELIVERED: the
-- edit of the delivered leg of a delivered load is the route that the old
-- code let through.
-- ===========================================================================
select tap.is_count($sql$
  select count(*) from public.legs
   where id = '26000000-0000-4000-8000-000000000003'
     and status = 'delivered'
     and vehicle_id = 'f6000000-0000-4000-8000-000000000001'
     and git_snapshot_policy_number = 'GIT-R6-A';$sql$,
  1,
  'P3R6-3a: the leg of the delivered load L3 is delivered with the cover of its truck');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$insert into public.git_overrides (leg_id, reason, granted_vehicle_id, granted_value_zar, granted_delivery_date) values ('26000000-0000-4000-8000-000000000003', 'The cargo of L3 is above the cover of the truck', 'f6000000-0000-4000-8000-000000000003', 900000.00, current_date + 10)$sql$) is null, 'P3R6-3b: the management grants an override that NAMES the truck without a policy');

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.legs set vehicle_id = 'f6000000-0000-4000-8000-000000000003', edit_reason = 'The vehicle of the leg was replaced' where id = '26000000-0000-4000-8000-000000000003'$sql$)), 'P3R6-3c: the swap of the delivered leg of the delivered load is refused');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '26000000-0000-4000-8000-000000000003'
     and status = 'delivered'
     and vehicle_id = 'f6000000-0000-4000-8000-000000000001'
     and git_snapshot_policy_number = 'GIT-R6-A'
     and git_snapshot_cover_limit_zar = 500000.00;$sql$,
  1,
  'P3R6-3d: the delivered leg of L3 still has its truck and its snapshot');

-- ===========================================================================
-- P3R6-4: the value of the load AFTER a leg is delivered
--
-- The leg of L4 is delivered on T4 with a snapshot of 500 000; the policy of
-- T4 is RENEWED to 900 000 afterwards (the renewal of a closed-leg truck is
-- allowed).  The value of the load is then raised:
--
--   * over the cover of the SNAPSHOT (700 000) with no matching override ->
--     REFUSED - the snapshot is the cover under which the delivery happened;
--   * with a matching override (the leg, the truck, the day, the amount and
--     the unchanged policy) -> ALLOWED;
--   * with a VOIDED override -> REFUSED;
--   * with an override that is MISMATCHED (the leg, the truck, the day, the
--     amount or the granted policy) -> REFUSED.
-- ===========================================================================
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.legs set status = 'delivered' where id = '26000000-0000-4000-8000-000000000004'$sql$) is null, 'P3R6-4a: the operations deliver the leg of L4');

do $$ begin perform tap.p3_try($sql$
  update public.transporter_vehicles set git_cover_limit_zar = 900000.00
   where id = 'f6000000-0000-4000-8000-000000000004';$sql$); end $$;

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '26000000-0000-4000-8000-000000000004'
     and git_snapshot_cover_limit_zar = 500000.00;$sql$,
  1,
  'P3R6-4b: the snapshot of the delivered leg is still the cover of the day of the delivery');

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set load_value_zar = 700000.00 where id = '16000000-0000-4000-8000-000000000004'$sql$)), 'P3R6-4c: the raise of L4 above the cover of the snapshot of its delivered leg is refused');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '16000000-0000-4000-8000-000000000004'
     and load_value_zar = 100000.00;$sql$,
  1,
  'P3R6-4d: the value of L4 is unchanged');

-- the matching override: the leg, the truck, the day, the amount and the
-- policy of the truck (the renewal has already happened)
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$insert into public.git_overrides (leg_id, reason, granted_vehicle_id, granted_value_zar, granted_delivery_date) values ('26000000-0000-4000-8000-000000000004', 'The cargo of L4 is above the cover of the truck', 'f6000000-0000-4000-8000-000000000004', 700000.00, current_date + 10)$sql$) is null, 'P3R6-4e: the management grants a matching override for the leg of L4');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set load_value_zar = 700000.00 where id = '16000000-0000-4000-8000-000000000004'$sql$) is null, 'P3R6-4f: the raise of L4 passes under the matching override');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '16000000-0000-4000-8000-000000000004'
     and load_value_zar = 700000.00;$sql$,
  1,
  'P3R6-4g: the value of L4 is 700 000');

-- the VOIDED override counts for nothing
do $$ begin perform tap.p3_try($sql$
  alter table public.git_overrides disable trigger user;
  update public.git_overrides
     set voided_at = now(),
         voided_reason = 'voided by the simulation of the voiding of the review round 4'
   where leg_id = '26000000-0000-4000-8000-000000000004';
  alter table public.git_overrides enable trigger user;$sql$); end $$;

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set load_value_zar = 800000.00 where id = '16000000-0000-4000-8000-000000000004'$sql$)), 'P3R6-4h: the raise of L4 under a VOIDED override is refused');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '16000000-0000-4000-8000-000000000004'
     and load_value_zar = 700000.00;$sql$,
  1,
  'P3R6-4i: the value of L4 is unchanged under the voided override');

-- the MISMATCHED overrides: the leg, the truck, the day, the amount and the
-- granted policy
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$insert into public.git_overrides (leg_id, reason, granted_vehicle_id, granted_value_zar, granted_delivery_date) values ('26000000-0000-4000-8000-000000000004', 'A grant for another day of the same leg', 'f6000000-0000-4000-8000-000000000004', 800000.00, current_date + 11)$sql$) is null, 'P3R6-4j: the management grants an override for ANOTHER DAY');

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set load_value_zar = 800000.00 where id = '16000000-0000-4000-8000-000000000004'$sql$)), 'P3R6-4k: the raise of L4 under an override for another day is refused');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$insert into public.git_overrides (leg_id, reason, granted_vehicle_id, granted_value_zar, granted_delivery_date) values ('26000000-0000-4000-8000-000000000004', 'A grant for another truck of the same leg', 'f6000000-0000-4000-8000-000000000005', 800000.00, current_date + 10)$sql$) is null, 'P3R6-4l: the management grants an override for ANOTHER TRUCK');

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set load_value_zar = 800000.00 where id = '16000000-0000-4000-8000-000000000004'$sql$)), 'P3R6-4m: the raise of L4 under an override for another truck is refused');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$insert into public.git_overrides (leg_id, reason, granted_vehicle_id, granted_value_zar, granted_delivery_date) values ('26000000-0000-4000-8000-000000000004', 'A grant of a smaller amount', 'f6000000-0000-4000-8000-000000000004', 750000.00, current_date + 10)$sql$) is null, 'P3R6-4n: the management grants an override of a SMALLER AMOUNT');

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set load_value_zar = 800000.00 where id = '16000000-0000-4000-8000-000000000004'$sql$)), 'P3R6-4o: the raise of L4 under an override of a smaller amount is refused');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$insert into public.git_overrides (leg_id, reason, granted_vehicle_id, granted_value_zar, granted_delivery_date) values ('26000000-0000-4000-8000-000000000002', 'A grant for another leg of another load', 'f6000000-0000-4000-8000-000000000004', 800000.00, current_date + 10)$sql$) is null, 'P3R6-4p: the management grants an override for ANOTHER LEG');

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set load_value_zar = 800000.00 where id = '16000000-0000-4000-8000-000000000004'$sql$)), 'P3R6-4q: the raise of L4 under an override for another leg is refused');

-- the granted POLICY of the override must be the policy of the truck: the
-- renewal of the truck voids the old grant (the rule of the round 3)
do $$ begin perform tap.p3_try($sql$
  update public.transporter_vehicles set git_cover_limit_zar = 950000.00
   where id = 'f6000000-0000-4000-8000-000000000004';$sql$); end $$;

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set load_value_zar = 800000.00 where id = '16000000-0000-4000-8000-000000000004'$sql$)), 'P3R6-4r: the raise of L4 under an override whose granted policy is stale is refused');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '16000000-0000-4000-8000-000000000004'
     and load_value_zar = 700000.00;$sql$,
  1,
  'P3R6-4s: the value of L4 is unchanged');

-- ===========================================================================
-- P3R6-5: the ROUTES - the constraint trigger itself fires
--
-- The BEFORE guards of the older rounds refuse some of these writes already.
-- Where they do, ONLY that named BEFORE trigger is switched off (as postgres,
-- inside this transaction) - never `disable trigger user` - so that the
-- AFTER CONSTRAINT trigger of the review round 6 is the only thing that
-- stands between the write and the bad row.
-- ===========================================================================

-- (a) the DIRECT leg update: the Management clears the truck of the
--     delivered leg of L5
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.legs set status = 'delivered' where id = '26000000-0000-4000-8000-000000000005'$sql$) is null, 'P3R6-5a: the operations deliver the leg of L5');

do $$ begin perform tap.p3_try($sql$
  alter table public.legs disable trigger legs_trg_delivered_lock;$sql$); end $$;

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.legs set vehicle_id = null, edit_reason = 'A reason long enough for the override rule' where id = '26000000-0000-4000-8000-000000000005'$sql$)), 'P3R6-5b: the direct update that clears the truck of the delivered leg is refused by the constraint trigger');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '26000000-0000-4000-8000-000000000005'
     and status = 'delivered'
     and vehicle_id = 'f6000000-0000-4000-8000-000000000001';$sql$,
  1,
  'P3R6-5c: the delivered leg of L5 still has its truck');

do $$ begin perform tap.p3_try($sql$
  alter table public.legs enable trigger legs_trg_delivered_lock;$sql$); end $$;

-- (b) the CLOSE OF THE LOAD: the cascade of the close delivers the leg of L6
--     with an EMPTY snapshot
do $$ begin perform tap.p3_try($sql$
  alter table public.legs disable trigger legs_trg_delivered_lock;$sql$); end $$;

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'delivered' where id = '16000000-0000-4000-8000-000000000006'$sql$)), 'P3R6-5d: the close of the load that would deliver a leg with an empty snapshot is refused by the constraint trigger');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '26000000-0000-4000-8000-000000000006'
     and status <> 'delivered';$sql$,
  1,
  'P3R6-5e: the leg of L6 was not delivered');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '16000000-0000-4000-8000-000000000006'
     and status = 'draft';$sql$,
  1,
  'P3R6-5f: L6 is still a draft');

do $$ begin perform tap.p3_try($sql$
  alter table public.legs enable trigger legs_trg_delivered_lock;$sql$); end $$;

-- (c) the INSERT of a DELIVERED leg
do $$ begin perform tap.p3_try($sql$
  alter table public.legs disable trigger legs_trg_insert_guard;$sql$); end $$;

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date, status) values ('26000000-0000-4000-8000-000000000007', '16000000-0000-4000-8000-000000000007', 1, 'b6000000-0000-4000-8000-000000000001', 'f6000000-0000-4000-8000-000000000001', current_date + 10, 'delivered')$sql$)), 'P3R6-5g: the insert of a DELIVERED leg is refused by the constraint trigger');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '26000000-0000-4000-8000-000000000007';$sql$,
  0,
  'P3R6-5h: the delivered leg of L7 was not stored');

do $$ begin perform tap.p3_try($sql$
  alter table public.legs enable trigger legs_trg_insert_guard;$sql$); end $$;

-- (d) the MANAGEMENT EDIT of a delivered leg WITHOUT a grant - the control
--     of Dennis: the clear is refused even without any override
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.legs set status = 'delivered' where id = '26000000-0000-4000-8000-00000000000e'$sql$) is null, 'P3R6-5i: the operations deliver the leg of L14');

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.legs set vehicle_id = null, edit_reason = 'A reason long enough for the override rule' where id = '26000000-0000-4000-8000-00000000000e'$sql$)), 'P3R6-5j: the clear of the truck of a delivered leg without a grant is refused');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '26000000-0000-4000-8000-00000000000e'
     and vehicle_id = 'f6000000-0000-4000-8000-000000000001'
     and git_snapshot_policy_number = 'GIT-R6-A';$sql$,
  1,
  'P3R6-5k: the delivered leg of L14 still has its truck and its snapshot');

-- ===========================================================================
-- P3R6-6: what STILL WORKS
-- ===========================================================================

-- (a) the normal covered delivery
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.legs set status = 'delivered' where id = '26000000-0000-4000-8000-00000000000d'$sql$) is null, 'P3R6-6a: the normal covered delivery of the leg of L13 works');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '26000000-0000-4000-8000-00000000000d'
     and status = 'delivered'
     and git_snapshot_policy_number = 'GIT-R6-B'
     and git_snapshot_cover_limit_zar = 500000.00;$sql$,
  1,
  'P3R6-6b: the snapshot of the delivered leg of L13 is the cover of its truck');

-- (b) the Management swap of a DELIVERED leg onto a COVERED truck (the
--     switch is on and the reason is given)
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.legs set vehicle_id = 'f6000000-0000-4000-8000-000000000002', edit_reason = 'The vehicle of the leg was replaced' where id = '26000000-0000-4000-8000-00000000000d'$sql$) is null, 'P3R6-6c: the Management swap of a delivered leg onto a covered truck works');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '26000000-0000-4000-8000-00000000000d'
     and status = 'delivered'
     and vehicle_id = 'f6000000-0000-4000-8000-000000000002'
     and git_snapshot_policy_number = 'GIT-R6-B'
     and git_snapshot_cover_limit_zar = 500000.00;$sql$,
  1,
  'P3R6-6d: the snapshot of the swapped leg is the cover of the NEW truck');

-- (c) the plain cancels
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'cancelled' where id = '16000000-0000-4000-8000-000000000008'$sql$) is null, 'P3R6-6e: the plain cancel of an untouched draft works');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'cancelled' where id = '16000000-0000-4000-8000-000000000009'$sql$) is null, 'P3R6-6f: the plain cancel of a draft with a truckless leg works');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'cancelled' where id = '16000000-0000-4000-8000-00000000000a'$sql$) is null, 'P3R6-6g: the plain cancel of an active load works');

-- (d) the cancelled truckless leg keeps an EMPTY snapshot
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'cancelled' where id = '16000000-0000-4000-8000-00000000000b'$sql$) is null, 'P3R6-6h: the cancel of the draft with a truckless leg works');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '26000000-0000-4000-8000-00000000000b'
     and status = 'cancelled'
     and git_snapshot_policy_number is null
     and git_snapshot_cover_limit_zar is null
     and git_snapshot_expiry is null;$sql$,
  1,
  'P3R6-6i: the cancelled truckless leg keeps an empty snapshot');

-- (e) the RENEWAL of the policy of a truck whose leg is closed succeeds
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.legs set status = 'delivered' where id = '26000000-0000-4000-8000-00000000000c'$sql$) is null, 'P3R6-6j: the operations deliver the leg of L12');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.transporter_vehicles set git_cover_limit_zar = 600000.00, git_expiry = current_date + 4000 where id = 'f6000000-0000-4000-8000-000000000006'$sql$) is null, 'P3R6-6k: the renewal of the policy of the truck of a closed leg succeeds');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '26000000-0000-4000-8000-00000000000c'
     and status = 'delivered'
     and git_snapshot_cover_limit_zar = 500000.00;$sql$,
  1,
  'P3R6-6l: the snapshot of the delivered leg is unchanged by the renewal');

-- ===========================================================================
-- P3R6-7: the CATALOG - the two constraint triggers and their functions
-- ===========================================================================
select tap.is_count($sql$
  select count(*) from pg_trigger t
   where t.tgname in ('legs_git_invariant', 'loads_git_invariant')
     and t.tgconstraint <> 0
     and not t.tgdeferrable
     and t.tgenabled = 'O'
     and exists (select 1
                   from pg_class c
                   join pg_namespace n on n.oid = c.relnamespace
                  where c.oid = t.tgrelid
                    and n.nspname = 'public'
                    and c.relname in ('legs', 'loads'));$sql$,
  2,
  'P3R6-7a: both constraint triggers exist, they are NOT DEFERRABLE and they are on the tables of the application');

select tap.is_true($sql$
  select (select count(*)
            from pg_trigger t
           where t.tgname = 'legs_git_invariant'
             and (t.tgtype & 1) = 1
             and (t.tgtype & 2) = 0
             and (t.tgtype & 4) = 4
             and (t.tgtype & 16) = 16) = 1
     and (select count(*)
            from pg_trigger t
           where t.tgname = 'loads_git_invariant'
             and (t.tgtype & 1) = 1
             and (t.tgtype & 2) = 0
             and (t.tgtype & 16) = 16) = 1;$sql$,
  'P3R6-7b: the trigger of the legs is AFTER INSERT OR UPDATE FOR EACH ROW and the trigger of the loads is AFTER UPDATE FOR EACH ROW');

select tap.is_true($sql$
  select (select count(*)
            from pg_proc p
            join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'private'
             and p.proname in ('git_override_covers', 'git_assert_delivered_leg',
                               'legs_git_invariant', 'loads_git_invariant')
             and p.prosecdef
             and exists (select 1
                           from unnest(coalesce(p.proconfig, '{}'::text[])) c
                          where c = 'search_path=""')) = 4;$sql$,
  'P3R6-7c: the four functions of the round 6 are SECURITY DEFINER with the search path pinned to the empty one');

select tap.is_true($sql$
  select (select count(*)
            from pg_proc p
            join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'private'
             and p.proname in ('git_override_covers', 'git_assert_delivered_leg',
                               'legs_git_invariant', 'loads_git_invariant')
             and has_function_privilege('anon', p.oid, 'EXECUTE')) = 0
     and (select count(*)
            from pg_proc p
            join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'private'
             and p.proname in ('git_override_covers', 'git_assert_delivered_leg',
                               'legs_git_invariant', 'loads_git_invariant')
             and has_function_privilege('authenticated', p.oid, 'EXECUTE')) = 0
     and (select count(*)
            from pg_proc p
            join pg_namespace n on n.oid = p.pronamespace
            join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
              on a.privilege_type = 'EXECUTE'
           where n.nspname = 'private'
             and p.proname in ('git_override_covers', 'git_assert_delivered_leg',
                               'legs_git_invariant', 'loads_git_invariant')
             and a.grantee = 0) = 0;$sql$,
  'P3R6-7d: no function of the round 6 is executable by anon, by authenticated or by PUBLIC');

-- ===========================================================================
-- P3R6-8: the CANCELLED LOAD - the invariant judges its DELIVERED legs too
--
-- THE GAP (the owner check of Tommy of daab378):
--
--   private.loads_git_invariant() (101300:279-284) returned EARLY when
--   new.status = 'cancelled' - a cancel is never blocked.  But a cancelled
--   load may still hold a DELIVERED leg: the cancel only moves the OPEN legs
--   to `cancelled` (100500:89-99), a leg that was delivered BEFORE the cancel
--   stays delivered with its snapshot.  The invariant therefore never judged
--   the delivered legs of a cancelled load, and a load UPDATE could put a
--   delivered leg over its cover without a word:
--
--     * the Management edit of a cancelled load that raises its value, and
--     * a cancel and a raise in ONE statement.
--
--   Max's rule exempts a CANCELLED LEG, not a cancelled LOAD: the invariant
--   has to judge EVERY delivered leg of the load whatever the status of the
--   load is.  A plain cancel still works (the value of the load is within the
--   cover of the snapshot of the delivered leg).
--
-- The older BEFORE guards refuse those writes today (the lock of the closed
-- load and the re-check of the guard of the load), but the invariant is
-- meant to be the ONE final check whatever the route.  Where an older BEFORE
-- trigger refuses first, ONLY that named trigger is switched off (as postgres,
-- inside this transaction - the P3R6-5 pattern), never `disable trigger user`.
-- ===========================================================================

-- (a) L16 is a DRAFT ML with two legs: leg 1 is on the covered truck T1 (the
--     cover is 500 000 and the value of the load is 100 000) and leg 2 is
--     open.  Leg 1 is delivered and the load is then cancelled.
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.legs set status = 'delivered' where id = '26000000-0000-4000-8000-000000000010'$sql$) is null, 'P3R6-8a: the operations deliver the leg 1 of L16');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '26000000-0000-4000-8000-000000000010'
     and status = 'delivered'
     and vehicle_id = 'f6000000-0000-4000-8000-000000000001'
     and git_snapshot_policy_number = 'GIT-R6-A'
     and git_snapshot_cover_limit_zar = 500000.00
     and git_snapshot_expiry = current_date + 3650;$sql$,
  1,
  'P3R6-8b: the snapshot of the delivered leg 1 of L16 is the cover of its truck');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'cancelled' where id = '16000000-0000-4000-8000-000000000010'$sql$) is null, 'P3R6-8c: the plain cancel of L16 works');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '16000000-0000-4000-8000-000000000010'
     and status = 'cancelled';$sql$,
  1,
  'P3R6-8d: L16 is cancelled');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '26000000-0000-4000-8000-000000000010'
     and status = 'delivered'
     and git_snapshot_policy_number = 'GIT-R6-A'
     and git_snapshot_cover_limit_zar = 500000.00;$sql$,
  1,
  'P3R6-8e: the DELIVERED leg 1 of the cancelled L16 is still delivered with its snapshot');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '26000000-0000-4000-8000-000000000011'
     and status = 'cancelled';$sql$,
  1,
  'P3R6-8f: the OPEN leg 2 of the cancelled L16 is cancelled');

-- (b) the RAISE of the value of the cancelled load: the older BEFORE guard
--     that refuses first is the LOCK OF THE CLOSED LOAD
--     (private.loads_delivered_lock(), the trigger loads_trg_delivered_lock):
--     a cancelled load is locked (100500:67-72), so the edit belongs to
--     management, with a reason, and the guard runs its own copy of the GIT
--     check on every leg of the load.  ONLY that named trigger is switched
--     off here, so that the AFTER CONSTRAINT trigger of the round 6 is the
--     only thing that stands between the write and the bad row.
do $$ begin perform tap.p3_try($sql$
  alter table public.loads disable trigger loads_trg_delivered_lock;$sql$); end $$;

with e as (
  select tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.loads set load_value_zar = 9000000.00, edit_reason = 'The value of the cargo of the cancelled load was corrected' where id = '16000000-0000-4000-8000-000000000010'$sql$) as msg
)
select tap.ok(tap.p3_refused(msg) and msg ilike '%GIT: load value exceeds cover%',
              'P3R6-8g: the raise of the cancelled L16 over the cover of its delivered leg is refused by the invariant')
  from e;

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '16000000-0000-4000-8000-000000000010'
     and load_value_zar = 100000.00;$sql$,
  1,
  'P3R6-8h: the value of the cancelled L16 is unchanged');

-- the CONTROL: the SAME raise with a MATCHING override (the leg, the NAMED
-- covered truck, the value and the day) passes
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$insert into public.git_overrides (leg_id, reason, granted_vehicle_id, granted_value_zar, granted_delivery_date) values ('26000000-0000-4000-8000-000000000010', 'The cargo of the cancelled L16 is above the cover of the truck', 'f6000000-0000-4000-8000-000000000001', 9000000.00, current_date + 10)$sql$) is null, 'P3R6-8i: the management grants a matching override for the delivered leg of L16');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.loads set load_value_zar = 9000000.00, edit_reason = 'The value of the cargo of the cancelled load was corrected' where id = '16000000-0000-4000-8000-000000000010'$sql$) is null, 'P3R6-8j: the same raise of the cancelled L16 passes under the matching override');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '16000000-0000-4000-8000-000000000010'
     and load_value_zar = 9000000.00;$sql$,
  1,
  'P3R6-8k: the value of the cancelled L16 is 9 000 000 under the matching override');

do $$ begin perform tap.p3_try($sql$
  alter table public.loads enable trigger loads_trg_delivered_lock;$sql$); end $$;

-- (c) the CANCEL AND THE RAISE IN ONE STATEMENT: the older BEFORE guard that
--     refuses first here is the GUARD OF THE LOAD (private.loads_guard(), the
--     trigger loads_trg_guard): its M1 re-check runs on EVERY change of the
--     value of a load whose OLD status is open, so it refuses the raise of
--     the cancel in the same statement.  ONLY that named trigger is switched
--     off here.
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.legs set status = 'delivered' where id = '26000000-0000-4000-8000-000000000012'$sql$) is null, 'P3R6-8l: the operations deliver the leg 1 of L17');

do $$ begin perform tap.p3_try($sql$
  alter table public.loads disable trigger loads_trg_guard;$sql$); end $$;

with e as (
  select tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'cancelled', load_value_zar = 9000000.00 where id = '16000000-0000-4000-8000-000000000011'$sql$) as msg
)
select tap.ok(tap.p3_refused(msg) and msg ilike '%GIT: load value exceeds cover%',
              'P3R6-8m: the cancel and the raise of L17 in ONE statement is refused by the invariant')
  from e;

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '16000000-0000-4000-8000-000000000011'
     and status = 'draft'
     and load_value_zar = 100000.00;$sql$,
  1,
  'P3R6-8n: L17 is still a draft with its old value');

do $$ begin perform tap.p3_try($sql$
  alter table public.loads enable trigger loads_trg_guard;$sql$); end $$;

-- (d) what STILL WORKS: the plain cancels
--
--     (i)   the plain cancel of an ML with a covered DELIVERED leg,
--     (ii)  the plain cancel of a DRAFT ML with no delivered leg,
--     (iii) the plain cancel of an ACTIVE ML with no delivered leg.
select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.legs set status = 'delivered' where id = '26000000-0000-4000-8000-000000000014'$sql$) is null, 'P3R6-8o: the operations deliver the leg 1 of L18');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'cancelled' where id = '16000000-0000-4000-8000-000000000012'$sql$) is null, 'P3R6-8p: the plain cancel of the ML L18 with a delivered leg works');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '26000000-0000-4000-8000-000000000014'
     and status = 'delivered'
     and git_snapshot_cover_limit_zar = 500000.00;$sql$,
  1,
  'P3R6-8q: the delivered leg of the cancelled L18 keeps its snapshot');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '26000000-0000-4000-8000-000000000015'
     and status = 'cancelled';$sql$,
  1,
  'P3R6-8r: the open leg of the cancelled L18 is cancelled');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'cancelled' where id = '16000000-0000-4000-8000-000000000013'$sql$) is null, 'P3R6-8s: the plain cancel of the draft ML L19 works');

select tap.is_count($sql$
  select count(*) from public.legs
   where load_id = '16000000-0000-4000-8000-000000000013'
     and status = 'cancelled';$sql$,
  2,
  'P3R6-8t: both legs of the cancelled draft L19 are cancelled');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'active' where id = '16000000-0000-4000-8000-000000000014'$sql$) is null, 'P3R6-8u: the activation of the ML L20 works');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '16000000-0000-4000-8000-000000000014'
     and status = 'active';$sql$,
  1,
  'P3R6-8v: L20 is active');

select tap.ok(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'cancelled' where id = '16000000-0000-4000-8000-000000000014'$sql$) is null, 'P3R6-8w: the plain cancel of the active ML L20 works');

select tap.is_count($sql$
  select count(*) from public.legs
   where load_id = '16000000-0000-4000-8000-000000000014'
     and status = 'cancelled';$sql$,
  2,
  'P3R6-8x: both legs of the cancelled active L20 are cancelled');

rollback;
