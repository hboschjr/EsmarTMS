-- plan: 36
-- tests/08_git.sql
--
-- The GIT (goods in transit) hard block: the database fails closed.
--
-- Rules proved by this file (brief PR1, "GIT hard block"):
--   * a leg with a vehicle assigned is rejected unless the vehicle has a GIT
--     policy that covers the load:
--       - load value missing                    -> 'GIT: missing load value'
--       - policy number / cover limit / expiry
--         missing on the vehicle                -> 'GIT: missing policy'
--       - GIT expiry before today               -> 'GIT: policy expired'
--       - GIT expiry before the delivery date   -> 'GIT: expires before delivery'
--       - load value above the cover limit      -> 'GIT: load value exceeds cover'
--   * the same check runs again on every edit that can break it: the load
--     value, the delivery date, the vehicle of a leg and the cover limit /
--     expiry / policy number of a vehicle;
--   * only management may insert a git_override, the reason may not be blank
--     and has to be at least 10 characters, and the override lets the blocked
--     assignment through;
--   * the override is written to audit_log.
--
-- Users (tests/seed.sql):
--   a0000000-0000-4000-8000-000000000003  operations  (assigns, edits)
--   a0000000-0000-4000-8000-000000000004  management  (the override)
--
-- Seeded vehicles this file uses (tests/seed.sql):
--   v...001  valid policy of transporter A (cover 500000, expiry current_date + 3650)
--   v...002  valid policy of transporter B
--   v...003  no policy number
--   v...004  no expiry date
--   v...005  no cover limit
--   v...006  cover limit too low (1000)
--   v...007  expired policy (current_date - 30)
--   v...008  expires before the delivery date (current_date + 24)
--
-- Two dedicated vehicles are added by this file (operations may not insert a
-- vehicle, so they are added as postgres before the login):
--   v...a1  cover 500000, expiry current_date + 3650  (the edit tests)
--   v...a2  cover 500000, expiry current_date + 3650  (the expiry edit test)
--
-- Loads this file creates (every one of them has its own id and a distinctive
-- notes value):
--   e8000000-...-000000000001  expired policy
--   e8000000-...-000000000002  expiry before the delivery date
--   e8000000-...-000000000003  load value above the cover
--   e8000000-...-000000000004  load value missing
--   e8000000-...-000000000005  vehicle without a policy number
--   e8000000-...-000000000006  vehicle without an expiry date
--   e8000000-...-000000000007  vehicle without a cover limit
--   e8000000-...-000000000008  the load and the leg of the override tests
--   e8000000-...-000000000009  a valid assignment
--   e8000000-...-000000000010  the load value edit
--   e8000000-...-000000000011  the delivery date edit
--   e8000000-...-000000000012  the cover limit edit
--   e8000000-...-000000000013  the expiry edit
--
-- House rules for this file:
--   * every statement that touches an application table runs INSIDE a helper,
--     so a missing table prints "not ok" instead of aborting the transaction;
--   * the role is switched with a DO block + perform tap.login(...), which keeps
--     the output free of extra result lines;
--   * exactly one GIT rule is broken per assertion - every other rule of that
--     load and that vehicle is satisfied.

begin;
\ir helpers.sql
\ir seed.sql

-- ---------------------------------------------------------------------------
-- 1. setup: the two dedicated vehicles of the edit tests (as postgres, the
--    application roles may not insert a vehicle)
-- ---------------------------------------------------------------------------
select tap.lives($sql$
  insert into public.transporter_vehicles
    (id, transporter_id, registration, git_policy_number, git_insurer,
     git_cover_limit_zar, git_expiry, driver_licence_expiry)
  values ('f0000000-0000-4000-8000-0000000000a1', 'b0000000-0000-4000-8000-000000000001',
          'TEST-A-GIT-01', 'GIT-T08-001', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
         ('f0000000-0000-4000-8000-0000000000a2', 'b0000000-0000-4000-8000-000000000001',
          'TEST-A-GIT-02', 'GIT-T08-002', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900)
  on conflict (id) do nothing;$sql$,
  'setup: created the two dedicated GIT test vehicles');

do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000003'); end $$;

-- ---------------------------------------------------------------------------
-- 2. setup: the loads and the legs of the edit tests and of the override
--    tests - every one of them is valid, so the setup cannot trip the GIT
--    check by accident
-- ---------------------------------------------------------------------------
select tap.lives($sql$
  insert into public.loads (id, kind, customer_id, load_value_zar, notes)
  values ('e8000000-0000-4000-8000-000000000008', 'LC', 'c0000000-0000-4000-8000-000000000001', 600000.00, 't08 git override'),
         ('e8000000-0000-4000-8000-000000000010', 'LC', 'c0000000-0000-4000-8000-000000000001', 1000.00, 't08 git load value up'),
         ('e8000000-0000-4000-8000-000000000011', 'LC', 'c0000000-0000-4000-8000-000000000001', 1000.00, 't08 git delivery date later'),
         ('e8000000-0000-4000-8000-000000000012', 'LC', 'c0000000-0000-4000-8000-000000000001', 100000.00, 't08 git cover limit down'),
         ('e8000000-0000-4000-8000-000000000013', 'LC', 'c0000000-0000-4000-8000-000000000001', 1000.00, 't08 git expiry earlier');

  insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
  values ('e9000000-0000-4000-8000-000000000008', 'e8000000-0000-4000-8000-000000000008', 1, 'b0000000-0000-4000-8000-000000000001', null, current_date + 10),
         ('e9000000-0000-4000-8000-000000000010', 'e8000000-0000-4000-8000-000000000010', 1, 'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-0000000000a1', current_date + 10),
         ('e9000000-0000-4000-8000-000000000011', 'e8000000-0000-4000-8000-000000000011', 1, 'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-0000000000a1', current_date + 10),
         ('e9000000-0000-4000-8000-000000000012', 'e8000000-0000-4000-8000-000000000012', 1, 'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-0000000000a1', current_date + 10),
         ('e9000000-0000-4000-8000-000000000013', 'e8000000-0000-4000-8000-000000000013', 1, 'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-0000000000a2', current_date + 10);$sql$,
  'setup: created the loads and the legs of the edit tests and of the override tests');

-- ---------------------------------------------------------------------------
-- 3. an expired GIT policy blocks the assignment
--    (v...007 expired 30 days ago, the load value and the delivery date
--     are in order)
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  insert into public.loads (id, kind, customer_id, load_value_zar, notes)
  values ('e8000000-0000-4000-8000-000000000001', 'LC', 'c0000000-0000-4000-8000-000000000001', 1000.00, 't08 git expired');

  insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
  values ('e9000000-0000-4000-8000-000000000001', 'e8000000-0000-4000-8000-000000000001', 1,
          'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000007',
          current_date + 10);$sql$,
  'GIT: policy expired',
  'an expired GIT policy blocks the assignment');

-- ---------------------------------------------------------------------------
-- 4. a GIT expiry before the delivery date blocks the assignment
--    (the delivery date is one day after the expiry of v...008)
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  insert into public.loads (id, kind, customer_id, load_value_zar, notes)
  values ('e8000000-0000-4000-8000-000000000002', 'LC', 'c0000000-0000-4000-8000-000000000001', 1000.00, 't08 git expires before delivery');

  insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
  values ('e9000000-0000-4000-8000-000000000002', 'e8000000-0000-4000-8000-000000000002', 1,
          'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000008',
          (select git_expiry + 1 from public.transporter_vehicles
            where id = 'f0000000-0000-4000-8000-000000000008'));$sql$,
  'GIT: expires before delivery',
  'a GIT expiry before the leg delivery date blocks it');

-- ---------------------------------------------------------------------------
-- 5. a load value above the cover limit blocks the assignment
--    (v...006 covers 1000, the load is worth 5000)
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  insert into public.loads (id, kind, customer_id, load_value_zar, notes)
  values ('e8000000-0000-4000-8000-000000000003', 'LC', 'c0000000-0000-4000-8000-000000000001', 5000.00, 't08 git exceeds cover');

  insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
  values ('e9000000-0000-4000-8000-000000000003', 'e8000000-0000-4000-8000-000000000003', 1,
          'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000006',
          current_date + 10);$sql$,
  'GIT: load value exceeds cover',
  'a load value above the cover limit blocks it');

-- ---------------------------------------------------------------------------
-- 6. a missing load value blocks the assignment
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  insert into public.loads (id, kind, customer_id, notes)
  values ('e8000000-0000-4000-8000-000000000004', 'LC', 'c0000000-0000-4000-8000-000000000001', 't08 git missing load value');

  insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
  values ('e9000000-0000-4000-8000-000000000004', 'e8000000-0000-4000-8000-000000000004', 1,
          'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001',
          current_date + 10);$sql$,
  'GIT: missing load value',
  'a missing load value blocks it');

-- ---------------------------------------------------------------------------
-- 7. a vehicle without a GIT policy number blocks the assignment
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  insert into public.loads (id, kind, customer_id, load_value_zar, notes)
  values ('e8000000-0000-4000-8000-000000000005', 'LC', 'c0000000-0000-4000-8000-000000000001', 1000.00, 't08 git no policy number');

  insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
  values ('e9000000-0000-4000-8000-000000000005', 'e8000000-0000-4000-8000-000000000005', 1,
          'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000003',
          current_date + 10);$sql$,
  'GIT: missing policy',
  'a vehicle without a GIT policy number blocks the assignment');

-- ---------------------------------------------------------------------------
-- 8. a vehicle without a GIT expiry date blocks the assignment
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  insert into public.loads (id, kind, customer_id, load_value_zar, notes)
  values ('e8000000-0000-4000-8000-000000000006', 'LC', 'c0000000-0000-4000-8000-000000000001', 1000.00, 't08 git no expiry');

  insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
  values ('e9000000-0000-4000-8000-000000000006', 'e8000000-0000-4000-8000-000000000006', 1,
          'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000004',
          current_date + 10);$sql$,
  'GIT: missing policy',
  'a vehicle without a GIT expiry date blocks the assignment');

-- ---------------------------------------------------------------------------
-- 9. a vehicle without a GIT cover limit blocks the assignment
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  insert into public.loads (id, kind, customer_id, load_value_zar, notes)
  values ('e8000000-0000-4000-8000-000000000007', 'LC', 'c0000000-0000-4000-8000-000000000001', 1000.00, 't08 git no cover limit');

  insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
  values ('e9000000-0000-4000-8000-000000000007', 'e8000000-0000-4000-8000-000000000007', 1,
          'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000005',
          current_date + 10);$sql$,
  'GIT: missing policy',
  'a vehicle without a GIT cover limit blocks the assignment');

-- ---------------------------------------------------------------------------
-- 10. a valid assignment passes
--     (v...001 covers 500000, the load is worth 50000, the delivery date is
--      before the expiry of the policy)
-- ---------------------------------------------------------------------------
select tap.is_count($sql$
  insert into public.loads (id, kind, customer_id, load_value_zar, notes)
  values ('e8000000-0000-4000-8000-000000000009', 'LC', 'c0000000-0000-4000-8000-000000000001', 50000.00, 't08 git valid assignment');

  insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
  values ('e9000000-0000-4000-8000-000000000009', 'e8000000-0000-4000-8000-000000000009', 1,
          'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001',
          current_date + 10);

  select count(*)
    from public.legs
   where id = 'e9000000-0000-4000-8000-000000000009';$sql$,
  1,
  'a valid assignment passes');

-- ---------------------------------------------------------------------------
-- 11. raising the load value above the cover limit is blocked
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  update public.loads
     set load_value_zar = 600000.00
   where id = 'e8000000-0000-4000-8000-000000000010';$sql$,
  'GIT: load value exceeds cover',
  'raising loads.load_value_zar above the GIT cover is blocked');

-- ---------------------------------------------------------------------------
-- 12. moving the delivery date past the GIT expiry is blocked
--     (the expiry of v...a1 is current_date + 3650, the delivery date moves
--      15 days past it)
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  update public.legs
     set delivery_date = (select git_expiry + 15
                            from public.transporter_vehicles
                           where id = 'f0000000-0000-4000-8000-0000000000a1')
   where id = 'e9000000-0000-4000-8000-000000000011';$sql$,
  'GIT: expires before delivery',
  'moving legs.delivery_date past the GIT expiry is blocked');

-- ---------------------------------------------------------------------------
-- 13. lowering the cover limit below the load value is blocked
--     (the load of this leg is worth 100000, the cover drops to 50000)
--
--     Only administration and management may change a vehicle (the access
--     matrix), so the edit is made by management.
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000004'); end $$;  -- management

select tap.throws($sql$
  update public.transporter_vehicles
     set git_cover_limit_zar = 50000.00
   where id = 'f0000000-0000-4000-8000-0000000000a1';$sql$,
  'GIT: load value exceeds cover',
  'lowering transporter_vehicles.git_cover_limit_zar below the load value is blocked');

-- ---------------------------------------------------------------------------
-- 14. moving the GIT expiry earlier is blocked
--     (the expiry moves to 5 days ahead, the delivery date is 10 days ahead)
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  update public.transporter_vehicles
     set git_expiry = current_date + 5
   where id = 'f0000000-0000-4000-8000-0000000000a2';$sql$,
  'GIT: expires before delivery',
  'moving transporter_vehicles.git_expiry earlier is blocked');

-- ---------------------------------------------------------------------------
-- 15. the assignment is blocked while the load value is above the cover
--     (the load of this leg is worth 600000, v...001 covers 500000)
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000003'); end $$;  -- operations

select tap.throws($sql$
  update public.legs
     set vehicle_id = 'f0000000-0000-4000-8000-000000000001'
   where id = 'e9000000-0000-4000-8000-000000000008';$sql$,
  'GIT: load value exceeds cover',
  'the assignment is blocked while the load value is above the cover');

-- ---------------------------------------------------------------------------
-- 16. only management may insert a git_override
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  insert into public.git_overrides (leg_id, reason)
  values ('e9000000-0000-4000-8000-000000000008',
          'operations is not allowed to override the GIT block');$sql$,
  'row-level security|permission denied|management|override',
  'a non-management user cannot insert a git_override');

-- ---------------------------------------------------------------------------
-- 17. management may not insert an override without a reason
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000004'); end $$;

select tap.throws($sql$
  insert into public.git_overrides (leg_id, reason)
  values ('e9000000-0000-4000-8000-000000000008', '');$sql$,
  'reason|check constraint|row-level security|permission denied',
  'a git_override with a blank reason is refused');

-- ---------------------------------------------------------------------------
-- 18. the reason of an override has to be at least 10 characters
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  insert into public.git_overrides (leg_id, reason)
  values ('e9000000-0000-4000-8000-000000000008', 'short');$sql$,
  'reason|check constraint|row-level security|permission denied',
  'a git_override with a too short reason is refused');

-- ---------------------------------------------------------------------------
-- 19. management may insert a proper override
-- ---------------------------------------------------------------------------
select tap.lives($sql$
  insert into public.git_overrides (leg_id, reason)
  values ('e9000000-0000-4000-8000-000000000008',
          'Management override: the cover was raised for this load only');$sql$,
  'management can insert a git_override with a proper reason');

-- ---------------------------------------------------------------------------
-- 20. with the override the blocked assignment goes through
-- ---------------------------------------------------------------------------
select tap.lives($sql$
  update public.legs
     set vehicle_id = 'f0000000-0000-4000-8000-000000000001'
   where id = 'e9000000-0000-4000-8000-000000000008';$sql$,
  'a management override lets the blocked assignment through');

-- ---------------------------------------------------------------------------
-- 21. the override is written to the audit trail
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select exists (
    select 1
      from public.audit_log a
     where a.table_name like '%git_overrides%'
       and a.actor = 'a0000000-0000-4000-8000-000000000004'
       and ( a.record_id in (select o.id::text
                               from public.git_overrides o
                              where o.leg_id = 'e9000000-0000-4000-8000-000000000008')
             or a.new_data::text like '%e9000000-0000-4000-8000-000000000008%' )
  );$sql$,
  'the management override appears in audit_log');

-- ===========================================================================
-- PR1 REVIEW ROUND 1 (Dennis, must-fixes 5 and 6) - the FAILING tests
--
-- Every R1-* assertion below FAILS on the schema of commit 21c54c1.  They are
-- the failing tests that the fix of the must-fixes has to make pass.
--
-- The rows of this section (created by the setup below):
--   f0000000-...-0000000000b1  a vehicle whose GIT policy number is empty
--   f0000000-...-0000000000b2  a vehicle whose GIT policy number is blanks
--
-- House rules of this section:
--   * a write that has to be REFUSED is checked on the state of the row: the
--     write may be rejected with an error or it may be ignored silently - in
--     both cases the row must not change.
-- ===========================================================================

do $$ begin perform tap.logout(); end $$;   -- the setup runs as postgres

select tap.lives($sql$
  insert into public.transporter_vehicles
    (id, transporter_id, registration, git_policy_number, git_insurer,
     git_cover_limit_zar, git_expiry, driver_licence_expiry)
  values ('f0000000-0000-4000-8000-0000000000b1', 'b0000000-0000-4000-8000-000000000001',
          'TEST-A-GIT-B1', '', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
         ('f0000000-0000-4000-8000-0000000000b2', 'b0000000-0000-4000-8000-000000000001',
          'TEST-A-GIT-B2', '   ', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900)
  on conflict (id) do nothing;$sql$,
  'setup (R1): created the two vehicles with a blank GIT policy number');

-- ---------------------------------------------------------------------------
-- R1-5: a vehicle that is on a leg may not be moved to another transporter -
--       the legs of that vehicle would point at a vehicle of another
--       transporter
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000004'); end $$;  -- management

select tap.throws($sql$
  do $$
  declare
    v_err text;
    v_tr  uuid;
  begin
    begin
      update public.transporter_vehicles
         set transporter_id = 'b0000000-0000-4000-8000-000000000002'
       where id = 'f0000000-0000-4000-8000-000000000001';
    exception when others then
      v_err := sqlerrm;
    end;

    select transporter_id into v_tr
      from public.transporter_vehicles
     where id = 'f0000000-0000-4000-8000-000000000001';

    if v_tr is distinct from 'b0000000-0000-4000-8000-000000000001' then
      raise exception 'the vehicle was moved to another transporter anyway (transporter_id=%)', v_tr;
    end if;

    raise exception 'refused: %', coalesce(v_err, 'the update was ignored');
  end $$;$sql$,
  'refused',
  'R1-5: a vehicle that is on a leg may not be moved to another transporter');

-- ---------------------------------------------------------------------------
-- R1-6: the GIT block fails closed - a vehicle without a policy number is
--       refused, and an EMPTY policy number is a policy number that is
--       missing
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000003'); end $$;  -- operations

select tap.throws($sql$
  insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
  values ('e9000000-0000-4000-8000-0000000000b1', 'e8000000-0000-4000-8000-000000000009', 2,
          'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-0000000000b1',
          current_date + 10);$sql$,
  'GIT',
  'R1-6: a vehicle with an empty GIT policy number is refused by the GIT block');

-- ---------------------------------------------------------------------------
-- R1-6: the same for a policy number that is only blanks
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
  values ('e9000000-0000-4000-8000-0000000000b2', 'e8000000-0000-4000-8000-000000000009', 3,
          'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-0000000000b2',
          current_date + 10);$sql$,
  'GIT',
  'R1-6: a vehicle with a blank (spaces only) GIT policy number is refused by the GIT block');

-- ===========================================================================
-- PR1 REVIEW ROUND 2 (Dennis, must-fix 1 and 2) - the FAILING tests
--
-- Every R2-* assertion below FAILS on the schema of commit e70833c.  They are
-- the failing tests that the fix of the round 2 must-fixes has to make pass.
--
-- The rows of this section (created by the setup below):
--   f0000000-...-0000000000c1  a vehicle whose GIT policy number is a tab
--   f0000000-...-0000000000c2  ... a newline
--   f0000000-...-0000000000c3  ... a CRLF
--   f0000000-...-0000000000c4  ... a no-break space (U+00A0)
--   f0000000-...-0000000000c5  ... an em space (U+2003)
--   f0000000-...-0000000000c6  ... an ideographic space (U+3000)
--   f0000000-...-0000000000c7  ... a zero width no-break space (U+FEFF)
--   f0000000-...-0000000000c8  a vehicle that carries a NaN cover limit
--   e8000000-...-000000000020  the load of the whitespace policy tests
--   e8000000-...-000000000021  the 99 999 999 ZAR load of the NaN cover test
--
-- House rules of this section:
--   * a policy number that consists of whitespace only is a policy number that
--     is MISSING - the GIT check has to fail closed on it, exactly as it does
--     on an empty policy number.  btrim() strips spaces only, so every one of
--     the characters below slips through the check of today;
--   * every other GIT rule is satisfied by the fixtures (the cover is 500 000,
--     the load is worth 50 000, the expiry is current_date + 3650 and the
--     delivery date is current_date + 10), so the missing policy is the ONLY
--     rule that can fire;
--   * PostgreSQL ranks NaN above every other number, so "load value > cover"
--     is FALSE for a NaN cover - that is Dennis's repro: a vehicle with a NaN
--     cover would take a 99 999 999 ZAR load through the GIT block.
-- ===========================================================================

do $$ begin perform tap.logout(); end $$;   -- the setup runs as postgres

select tap.lives($sql$
  insert into public.transporter_vehicles
    (id, transporter_id, registration, git_policy_number, git_insurer,
     git_cover_limit_zar, git_expiry, driver_licence_expiry)
  values ('f0000000-0000-4000-8000-0000000000c1', 'b0000000-0000-4000-8000-000000000001',
          'TEST-A-GIT-C1', E'\t', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
         ('f0000000-0000-4000-8000-0000000000c2', 'b0000000-0000-4000-8000-000000000001',
          'TEST-A-GIT-C2', E'\n', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
         ('f0000000-0000-4000-8000-0000000000c3', 'b0000000-0000-4000-8000-000000000001',
          'TEST-A-GIT-C3', E'\r\n', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
         ('f0000000-0000-4000-8000-0000000000c4', 'b0000000-0000-4000-8000-000000000001',
          'TEST-A-GIT-C4', U&'\00A0', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
         ('f0000000-0000-4000-8000-0000000000c5', 'b0000000-0000-4000-8000-000000000001',
          'TEST-A-GIT-C5', U&'\2003', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
         ('f0000000-0000-4000-8000-0000000000c6', 'b0000000-0000-4000-8000-000000000001',
          'TEST-A-GIT-C6', U&'\3000', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
         ('f0000000-0000-4000-8000-0000000000c7', 'b0000000-0000-4000-8000-000000000001',
          'TEST-A-GIT-C7', U&'\FEFF', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
         ('f0000000-0000-4000-8000-0000000000c8', 'b0000000-0000-4000-8000-000000000001',
          'TEST-A-GIT-C8', 'GIT-T08-C8', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900)
  on conflict (id) do nothing;$sql$,
  'setup (R2): created the seven whitespace policy vehicles and the NaN cover vehicle');

do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000003'); end $$;  -- operations

select tap.lives($sql$
  insert into public.loads (id, kind, customer_id, load_value_zar, notes)
  values ('e8000000-0000-4000-8000-000000000020', 'LC', 'c0000000-0000-4000-8000-000000000001',
          50000.00, 't08 r2 whitespace policy'),
         ('e8000000-0000-4000-8000-000000000021', 'LC', 'c0000000-0000-4000-8000-000000000001',
          99999999.00, 't08 r2 nan cover');$sql$,
  'setup (R2): created the load of the whitespace policy tests and the 99 999 999 ZAR load');

-- ---------------------------------------------------------------------------
-- R2-1: a policy number that is only a tab is a policy number that is missing
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
  values ('e9000000-0000-4000-8000-000000000020', 'e8000000-0000-4000-8000-000000000020', 1,
          'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-0000000000c1',
          current_date + 10);$sql$,
  'GIT',
  'R2-1: a GIT policy number that is only a tab is refused by the GIT block');

-- ---------------------------------------------------------------------------
-- R2-1: a policy number that is only a newline is a policy number that is
--       missing
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
  values ('e9000000-0000-4000-8000-000000000021', 'e8000000-0000-4000-8000-000000000020', 2,
          'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-0000000000c2',
          current_date + 10);$sql$,
  'GIT',
  'R2-1: a GIT policy number that is only a newline is refused by the GIT block');

-- ---------------------------------------------------------------------------
-- R2-1: a policy number that is only a CRLF (what pasting an empty spreadsheet
--       cell gives) is a policy number that is missing
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
  values ('e9000000-0000-4000-8000-000000000022', 'e8000000-0000-4000-8000-000000000020', 3,
          'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-0000000000c3',
          current_date + 10);$sql$,
  'GIT',
  'R2-1: a GIT policy number that is only a CRLF is refused by the GIT block');

-- ---------------------------------------------------------------------------
-- R2-1: a policy number that is only a no-break space (U+00A0) is a policy
--       number that is missing
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
  values ('e9000000-0000-4000-8000-000000000023', 'e8000000-0000-4000-8000-000000000020', 4,
          'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-0000000000c4',
          current_date + 10);$sql$,
  'GIT',
  'R2-1: a GIT policy number that is only a no-break space (U+00A0) is refused by the GIT block');

-- ---------------------------------------------------------------------------
-- R2-1: a policy number that is only an em space (U+2003) is a policy number
--       that is missing
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
  values ('e9000000-0000-4000-8000-000000000024', 'e8000000-0000-4000-8000-000000000020', 5,
          'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-0000000000c5',
          current_date + 10);$sql$,
  'GIT',
  'R2-1: a GIT policy number that is only an em space (U+2003) is refused by the GIT block');

-- ---------------------------------------------------------------------------
-- R2-1: a policy number that is only an ideographic space (U+3000) is a policy
--       number that is missing
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
  values ('e9000000-0000-4000-8000-000000000025', 'e8000000-0000-4000-8000-000000000020', 6,
          'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-0000000000c6',
          current_date + 10);$sql$,
  'GIT',
  'R2-1: a GIT policy number that is only an ideographic space (U+3000) is refused by the GIT block');

-- ---------------------------------------------------------------------------
-- R2-1: a policy number that is only a zero width no-break space (U+FEFF) is
--       a policy number that is missing
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
  values ('e9000000-0000-4000-8000-000000000026', 'e8000000-0000-4000-8000-000000000020', 7,
          'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-0000000000c7',
          current_date + 10);$sql$,
  'GIT',
  'R2-1: a GIT policy number that is only a zero width no-break space (U+FEFF) is refused by the GIT block');

-- ---------------------------------------------------------------------------
-- R2-2: a vehicle with a NaN cover limit may not take a 99 999 999 ZAR load
--        (Dennis's repro)
--
--     Two things have to hold:
--       * the NaN never lands in git_cover_limit_zar;
--       * the assignment of that vehicle to the 99 999 999 ZAR load is refused
--         by the GIT block.
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    v_err_cover  text;
    v_err_assign text;
    v_cover      numeric;
  begin
    -- administration enters a NaN cover limit
    -- (the write may already be refused - that is the fix of must-fix 2)
    perform tap.login('a0000000-0000-4000-8000-000000000002');
    begin
      update public.transporter_vehicles
         set git_cover_limit_zar = 'NaN'::numeric
       where id = 'f0000000-0000-4000-8000-0000000000c8';
    exception when others then
      v_err_cover := sqlerrm;
    end;

    -- operations assigns that vehicle to the 99 999 999 ZAR load
    perform tap.login('a0000000-0000-4000-8000-000000000003');
    begin
      insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
      values ('e9000000-0000-4000-8000-000000000028', 'e8000000-0000-4000-8000-000000000021', 1,
              'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-0000000000c8',
              current_date + 10);
    exception when others then
      v_err_assign := sqlerrm;
    end;

    select git_cover_limit_zar into v_cover
      from public.transporter_vehicles
     where id = 'f0000000-0000-4000-8000-0000000000c8';

    if v_cover is not distinct from 'NaN'::numeric then
      raise exception 'the NaN cover was stored anyway (cover=%)', v_cover;
    end if;

    if v_err_assign is null or v_err_assign not like '%GIT%' then
      raise exception 'the assignment was not refused by the GIT block: %',
        coalesce(v_err_assign, 'the leg was inserted');
    end if;

    raise exception 'GIT refused: %', v_err_assign;
  end $$;$sql$,
  'GIT refused',
  'R2-2: a vehicle with a NaN cover limit may not take a 99 999 999 ZAR load');

-- ---------------------------------------------------------------------------
-- R2-S: the reason of a GIT override has to hold at least 10 characters that
--        are not whitespace - 10 newlines are not a reason
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000004'); end $$;  -- management

select tap.throws($sql$
  insert into public.git_overrides (leg_id, reason)
  values ('e9000000-0000-4000-8000-000000000009', E'\n\n\n\n\n\n\n\n\n\n');$sql$,
  'reason|check constraint|row-level security|permission denied',
  'R2-S: a GIT override reason that is only whitespace is refused');

rollback;
