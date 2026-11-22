-- plan: 93
-- tests/20_pr3_review_r1.sql
--
-- PR3 - REVIEW ROUND 1 (Dennis, head 77647925): the nine MUST-FIXES and the
-- small should-fixes of this round.  Every assertion of this file is RED
-- today, except the ones that are marked "already holds" in a comment.
--
-- The block of P3R1-9 was REWRITTEN after the decision of Dennis and Herman of
-- 22 Nov 13:03 SAST (a BLANK payment schedule is stored as MISSING, it is not
-- refused) - it is RED today as well.
--
-- The findings of Dennis (must-fixes):
--   P3R1-1  the leg lock trusts the client settable GUC `tms.delivering`;
--   P3R1-2  a stale `edit_reason` counts as the reason of a later edit;
--   P3R1-3  the close of a load does not close a leg without a vehicle, the
--           upgrade has no backfill and a NULL snapshot fails open;
--   P3R1-4  the three `git_snapshot_*` columns are ordinary writable columns
--           and are not re-taken on a truck swap;
--   P3R1-5  a delivery date edit is not checked against the snapshot expiry;
--   P3R1-6  the delivered leg check compares the expiry with current_date;
--   P3R1-7  finance may change the new transporter columns;
--   P3R1-8  a driver or a truck may be moved to another transporter while a
--           compliance document references it;
--   P3R1-9  a BLANK payment schedule is stored as MISSING (NULL) - it is not
--           refused (changed per Dennis/Herman 22 Nov 13:03 SAST: blank =
--           missing, not refused);
--
-- The should-fixes of this round:
--   P3R1-S1 the `bucket_id` of a compliance document may be changed;
--   P3R1-S2 the reason of a management edit is one letter long enough;
--   P3R1-S3 `app_users.created_at` is backdatable by management;
--   P3R1-S5 `customers.name` has no nonblank check;
--   (P3R1-S4 - the public bucket - is proved by tests/upgrade.sh)
--
-- House rules of this file (the house rules of tests/18_pr3_delivered_lock.sql):
--   * every assertion decides on a STORED value, on a CATALOG fact or on a
--     REFUSAL - never on "no error" alone;
--   * a write that has to be refused may be refused with an error or it may be
--     ignored silently by the RLS - in both cases the STORED value decides;
--   * every row is made up.
--
-- The fixtures (all synthetic):
--   b0000000-...-000000000001  Test Transporter A (the seed)
--   b0000000-...-000000000002  Test Transporter B (the seed)
--   b0000000-...-0000000000e2  Test Transporter R1 (the payment schedule)
--   b0000000-...-0000000000e3  Test Transporter R2 (the second transporter of
--                              the moves of item 8)
--   f0000000-...-000000000801  V1 - cover 500000, expiry +3650 (GIT-R1-A)
--   f0000000-...-000000000802  V2 - cover 1000000, expiry +3650 (GIT-R1-B)
--   f0000000-...-000000000803  V3 - cover 1000000, expiry -10 (GIT-R1-C)
--   f0000000-...-000000000804  V4 - cover 500000, expiry +5 (GIT-R1-D)
--   f0000000-...-000000000805  V5 - a truck with a compliance document
--   f0000000-...-000000000806  V6 - a truck without a document
--   f0000000-...-000000000807  V7 - the truck of the leg of item 1
--   f0000000-...-000000000808  V8 - the truck of the open leg of item 2
--   f0000000-...-000000000809  V9 - the truck of the open leg of item 4
--   10000000-...-000000000801  L1 - ML with a leg without a vehicle (item 3)
--   10000000-...-000000000802  L2 - the delivered load of item 1
--   10000000-...-000000000803  L3 - the open load of item 2
--   10000000-...-000000000804  L4 - the delivered load of item 4
--   10000000-...-000000000805  L5 - the open load of item 4
--   10000000-...-000000000806  L6 - the delivered load of item 5
--   10000000-...-000000000807  L7 - the delivered load of item 6
--   20000000-...-000000000820  the leg of L1 with a vehicle
--   20000000-...-000000000821  the leg of L1 WITHOUT a vehicle
--   20000000-...-000000000822  the leg of L2 (item 1)
--   20000000-...-000000000823  the leg of L3 (item 2)
--   20000000-...-000000000824  the leg of L4 (item 4)
--   20000000-...-000000000825  the leg of L5 (item 4)
--   20000000-...-000000000826  the leg of L6 (item 5)
--   20000000-...-000000000827  the leg of L7 (item 6)
--   90000000-...-000000000801  the driver with a compliance document
--   90000000-...-000000000802  the driver without a document
--   80000000-...-000000000801  the compliance document of the driver
--   80000000-...-000000000802  the compliance document of the truck V5
--   d0000000-...-0000000000e2  the payment schedule confirmation of item 7
--   d0000000-...-0000000000e3  the payment schedule confirmation of item 9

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
    values ('b0000000-0000-4000-8000-0000000000e2', 'Test Transporter R1', 'TR-R1',
            'Test Transporter R1', 'draft'),
           ('b0000000-0000-4000-8000-0000000000e3', 'Test Transporter R2', 'TR-R2',
            'Test Transporter R2', 'draft')
    on conflict (id) do nothing;$s$);

  perform tap.p3_try($s$
    insert into public.transporter_vehicles
      (id, transporter_id, registration, git_policy_number, git_insurer,
       git_cover_limit_zar, git_expiry, driver_licence_expiry)
    values ('f0000000-0000-4000-8000-000000000801', 'b0000000-0000-4000-8000-000000000001',
            'TEST-R1-A', 'GIT-R1-A', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
           ('f0000000-0000-4000-8000-000000000802', 'b0000000-0000-4000-8000-000000000001',
            'TEST-R1-B', 'GIT-R1-B', 'Test Insurer', 1000000.00, current_date + 3650, current_date + 900),
           ('f0000000-0000-4000-8000-000000000803', 'b0000000-0000-4000-8000-000000000001',
            'TEST-R1-C', 'GIT-R1-C', 'Test Insurer', 1000000.00, current_date - 10, current_date + 900),
           ('f0000000-0000-4000-8000-000000000804', 'b0000000-0000-4000-8000-000000000001',
            'TEST-R1-D', 'GIT-R1-D', 'Test Insurer', 500000.00, current_date + 5, current_date + 900),
           ('f0000000-0000-4000-8000-000000000805', 'b0000000-0000-4000-8000-000000000001',
            'TEST-R1-E', 'GIT-R1-E', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
           ('f0000000-0000-4000-8000-000000000806', 'b0000000-0000-4000-8000-000000000001',
            'TEST-R1-F', 'GIT-R1-F', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
           ('f0000000-0000-4000-8000-000000000807', 'b0000000-0000-4000-8000-000000000001',
            'TEST-R1-G', 'GIT-R1-G', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
           ('f0000000-0000-4000-8000-000000000808', 'b0000000-0000-4000-8000-000000000001',
            'TEST-R1-H', 'GIT-R1-H', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
           ('f0000000-0000-4000-8000-000000000809', 'b0000000-0000-4000-8000-000000000001',
            'TEST-R1-I', 'GIT-R1-I', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900)
    on conflict (id) do nothing;$s$);

  -- the loads (the status is always set by an UPDATE: the guard of the loads
  -- makes every load a draft on the INSERT)
  perform tap.p3_try($s$
    insert into public.loads (id, kind, customer_id, load_value_zar, notes)
    values ('10000000-0000-4000-8000-000000000801', 'ML', 'c0000000-0000-4000-8000-000000000001',
            400000.00, 't20 L1'),
           ('10000000-0000-4000-8000-000000000802', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't20 L2'),
           ('10000000-0000-4000-8000-000000000803', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't20 L3'),
           ('10000000-0000-4000-8000-000000000804', 'LC', 'c0000000-0000-4000-8000-000000000001',
            400000.00, 't20 L4'),
           ('10000000-0000-4000-8000-000000000805', 'LC', 'c0000000-0000-4000-8000-000000000001',
            100000.00, 't20 L5'),
           ('10000000-0000-4000-8000-000000000806', 'LC', 'c0000000-0000-4000-8000-000000000001',
            400000.00, 't20 L6'),
           ('10000000-0000-4000-8000-000000000807', 'LC', 'c0000000-0000-4000-8000-000000000001',
            400000.00, 't20 L7')
    on conflict (id) do nothing;$s$);

  -- the legs: the leg of L1 without a vehicle, the leg of L1 with V1 and the
  -- legs of the other loads
  perform tap.p3_try($s$
    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date, status)
    values ('20000000-0000-4000-8000-000000000820', '10000000-0000-4000-8000-000000000801', 1,
            'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000801',
            current_date + 10, 'planned'),
           ('20000000-0000-4000-8000-000000000821', '10000000-0000-4000-8000-000000000801', 2,
            'b0000000-0000-4000-8000-000000000001', null,
            current_date + 11, 'planned'),
           ('20000000-0000-4000-8000-000000000822', '10000000-0000-4000-8000-000000000802', 1,
            'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000807',
            current_date + 10, 'planned'),
           ('20000000-0000-4000-8000-000000000823', '10000000-0000-4000-8000-000000000803', 1,
            'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000808',
            current_date + 10, 'planned'),
           ('20000000-0000-4000-8000-000000000824', '10000000-0000-4000-8000-000000000804', 1,
            'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000801',
            current_date + 10, 'planned'),
           ('20000000-0000-4000-8000-000000000825', '10000000-0000-4000-8000-000000000805', 1,
            'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000809',
            current_date + 10, 'planned'),
           ('20000000-0000-4000-8000-000000000826', '10000000-0000-4000-8000-000000000806', 1,
            'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000804',
            current_date + 2, 'planned'),
           ('20000000-0000-4000-8000-000000000827', '10000000-0000-4000-8000-000000000807', 1,
            'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000801',
            current_date - 60, 'planned')
    on conflict (id) do nothing;$s$);

  -- the loads that are activated and closed before the assertions
  perform tap.p3_try($s$
    update public.loads set status = 'active'
     where id in ('10000000-0000-4000-8000-000000000802',
                  '10000000-0000-4000-8000-000000000804',
                  '10000000-0000-4000-8000-000000000806',
                  '10000000-0000-4000-8000-000000000807');$s$);

  perform tap.p3_try($s$
    update public.loads set status = 'delivered'
     where id in ('10000000-0000-4000-8000-000000000802',
                  '10000000-0000-4000-8000-000000000804',
                  '10000000-0000-4000-8000-000000000806',
                  '10000000-0000-4000-8000-000000000807');$s$);

  -- the drivers and the compliance documents of item 8 and of S1
  perform tap.p3_try($s$
    insert into public.transporter_drivers (id, transporter_id, full_name, licence_number)
    values ('90000000-0000-4000-8000-000000000801', 'b0000000-0000-4000-8000-000000000001',
            'Test Driver R1', 'LIC-R1-001'),
           ('90000000-0000-4000-8000-000000000802', 'b0000000-0000-4000-8000-000000000001',
            'Test Driver R2', 'LIC-R1-002')
    on conflict (id) do nothing;$s$);

  perform tap.p3_try($s$
    insert into public.compliance_documents
      (id, transporter_id, vehicle_id, driver_id, document_type, object_name)
    values ('80000000-0000-4000-8000-000000000801',
            'b0000000-0000-4000-8000-000000000001', null,
            '90000000-0000-4000-8000-000000000801', 'licence',
            'transporters/b0000000-0000-4000-8000-000000000001/compliance/80000000-0000-4000-8000-000000000801'),
           ('80000000-0000-4000-8000-000000000802',
            'b0000000-0000-4000-8000-000000000001',
            'f0000000-0000-4000-8000-000000000805', null, 'licence',
            'transporters/b0000000-0000-4000-8000-000000000001/compliance/80000000-0000-4000-8000-000000000802')
    on conflict (id) do nothing;$s$);

  -- the payment schedule of the transporter R1 (set by administration)
  perform tap.p3_try($s$
    update public.transporters set payment_schedule = 'Net 30 days'
     where id = 'b0000000-0000-4000-8000-0000000000e2';$s$);
end
$$;

-- ===========================================================================
-- P3R1-1: the leg lock trusts the client settable GUC `tms.delivering`
--
-- The flag is set with `select set_config('tms.delivering','1',true)` - every
-- SQL session may do that - and the leg of a delivered load is then changed.
-- The fix: the flag is used nowhere; the close moves the legs from open to
-- delivered, which the lock allows anyway.
-- ===========================================================================
--
-- The FIX of the review round 2 (Dennis, N5): the flag was NEVER set, so the
-- test was green on the vulnerable code and it proved NOTHING.  The flag is
-- now set IN THE STATEMENT THAT DOES THE EDIT (set_config with the third
-- argument true: the setting lives as long as the transaction) and the
-- assertion reads current_setting back, so that the precondition of the test
-- is proved and not assumed.
select tap.ok(
  (select case when set_config('tms.delivering','1',true) = '1'
                  and current_setting('tms.delivering', true) = '1'
              then true else false end),
  'P3R1-1a: the flag tms.delivering is really set in the session of the edit');

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.legs set status = 'planned' where id = '20000000-0000-4000-8000-000000000822' and (select set_config('tms.delivering','1',true)) = '1'$sql$)), 'P3R1-1b: the operations leg edit with the flag set is refused');

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', $sql$update public.legs set delivery_date = current_date + 40 where id = '20000000-0000-4000-8000-000000000822' and (select set_config('tms.delivering','1',true)) = '1'$sql$)), 'P3R1-1c: the management leg edit without a reason and with the flag set is refused');

-- the flag is switched off again: the rest of this file may not run with it
select set_config('tms.delivering','0',true) is not null;

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '20000000-0000-4000-8000-000000000822'
     and status = 'delivered'
     and delivery_date = current_date + 10;$sql$,
  1,
  'P3R1-1d: the delivered leg of item 1 is unchanged (the flag changed nothing)');

select tap.is_count($sql$
  select count(*) from public.audit_log
   where action = 'delivered_edit'
     and table_name = 'legs'
     and record_id = '20000000-0000-4000-8000-000000000822';$sql$,
  0,
  'P3R1-1e: the edits of item 1 wrote no audit row');

-- ===========================================================================
-- P3R1-2: a stale `edit_reason` counts as the reason of a later edit
--
-- Operations sets a reason on an OPEN row, the load is closed and management
-- edits the load without a reason: the edit may not pass and the audit trail
-- may not carry the text of operations.
-- ===========================================================================
do $$ begin
  perform tap.p3_run('a0000000-0000-4000-8000-000000000003', 'update public.legs set edit_reason = ''ops text on the open leg'' where id = ''20000000-0000-4000-8000-000000000823''');
end $$;

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '20000000-0000-4000-8000-000000000823'
     and edit_reason is null;$sql$,
  1,
  'P3R1-2a: the reason of operations on the open leg is stored NULL');

do $$ begin
  perform tap.p3_run('a0000000-0000-4000-8000-000000000003', 'update public.loads set edit_reason = ''ops text on the open load'' where id = ''10000000-0000-4000-8000-000000000803''');
end $$;

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '10000000-0000-4000-8000-000000000803'
     and edit_reason is null;$sql$,
  1,
  'P3R1-2b: the reason of operations on the open load is stored NULL');

-- the repro of Dennis: the load is closed, management edits it without a
-- reason and the edit may not pass
do $$ begin perform tap.p3_try($sql$
  update public.loads set status = 'delivered'
   where id = '10000000-0000-4000-8000-000000000803';$sql$); end $$;

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', 'update public.loads set notes = ''x'', load_value_zar = 450000.00 where id = ''10000000-0000-4000-8000-000000000803''')), 'P3R1-2c: the management edit without a reason is refused (the reason of operations does not count)');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '10000000-0000-4000-8000-000000000803'
     and notes is distinct from 'x'
     and load_value_zar is distinct from 450000.00;$sql$,
  1,
  'P3R1-2d: the load of item 2 is unchanged');

select tap.is_count($sql$
  select count(*) from public.audit_log
   where action = 'delivered_edit'
     and table_name = 'loads'
     and record_id = '10000000-0000-4000-8000-000000000803'
     and (new_data ->> 'edit_reason') like '%ops text%';$sql$,
  0,
  'P3R1-2e: no audit row carries the reason of operations');

-- ===========================================================================
-- P3R1-3: the close of a load closes EVERY open leg and a NULL snapshot is
-- no cover
--
-- THE REVIEW ROUND 4 (the must-fix T): a load may not be DELIVERED while any
-- leg of it has no truck, so the ORDINARY close of 801 (the second leg has
-- no truck) is REFUSED.  The state that the rule closes - a DELIVERED load
-- with a leg without a truck and without a snapshot - is a LEGACY state (a
-- load that was delivered BEFORE PR3): it is built here the way the upgrade
-- builds it (the triggers of the close are switched off for those two
-- statements, the way the upgrade of a legacy row is built).
-- ===========================================================================
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', $sql$update public.loads set status = 'delivered' where id = '10000000-0000-4000-8000-000000000801'$sql$)), 'P3R1-3a: the close of a load with a leg without a truck is refused');

-- the LEGACY close (the state of a load that was delivered before PR3): the
-- triggers are switched off for those statements, the snapshot of the leg
-- with the truck is the one of its truck and the leg without a truck keeps
-- an EMPTY snapshot
do $$ begin perform tap.p3_try($sql$
  alter table public.loads disable trigger user;
  update public.loads set status = 'delivered' where id = '10000000-0000-4000-8000-000000000801';
  alter table public.loads enable trigger user;
  alter table public.legs disable trigger user;
  update public.legs set status = 'delivered',
                         git_snapshot_policy_number = 'GIT-R1-A',
                         git_snapshot_cover_limit_zar = 500000.00,
                         git_snapshot_expiry = current_date + 3650
   where id = '20000000-0000-4000-8000-000000000820';
  update public.legs set status = 'delivered'
   where id = '20000000-0000-4000-8000-000000000821';
  alter table public.legs enable trigger user;$sql$); end $$;

select tap.is_count($sql$
  select count(*) from public.legs
   where load_id = '10000000-0000-4000-8000-000000000801'
     and status = 'delivered';$sql$,
  2,
  'P3R1-3a2: the FIXTURE of the legacy close wrote the delivered legs (a fixture check, not a rule)');

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', 'update public.legs set delivery_date = current_date + 40 where id = ''20000000-0000-4000-8000-000000000821''')), 'P3R1-3b: the leg without a vehicle is locked for operations after the close');

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', 'update public.loads set load_value_zar = 500000.00, edit_reason = ''A reason long enough for the override rule'' where id = ''10000000-0000-4000-8000-000000000801''')), 'P3R1-3c: a management raise on a leg without a snapshot is refused (a NULL snapshot is no cover)');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '10000000-0000-4000-8000-000000000801'
     and load_value_zar = 400000.00;$sql$,
  1,
  'P3R1-3d: the value of the load of item 3 is unchanged');

-- ROUND 6 (Max, ONE final invariant): an override that has NO truck and NO
-- policy NEVER matches.  The leg has no vehicle, so the grant has no vehicle
-- either and there is no policy of any truck to approve: the raise is refused
-- and the value of the load stays as it was.  (The old rule of this assertion
-- said the opposite - it used the override of a truckless leg as the cover of
-- a truckless leg.  That was the hole of the round 5.)
do $$ begin perform tap.p3_try($sql$
  insert into public.git_overrides (leg_id, reason, granted_value_zar)
  values ('20000000-0000-4000-8000-000000000821',
          'A reason long enough for the override rule', 500000.00);$sql$); end $$;

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', 'update public.loads set load_value_zar = 500000.00, edit_reason = ''A reason long enough for the override rule'' where id = ''10000000-0000-4000-8000-000000000801''')), 'P3R1-3e: the raise with an override that has NO truck is refused (an override without a truck never matches)');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '10000000-0000-4000-8000-000000000801'
     and load_value_zar = 400000.00;$sql$,
  1,
  'P3R1-3e2: the value of the load of item 3 is still 400000.00 after the refused raise');

-- the POSITIVE CONTROL of the new rule on a COVERED leg (L2, the leg 822 with
-- the truck f0000000-...-807 of the cover 500 000): an override that MATCHES
-- the leg - the truck, the policy of that truck, the day and the amount -
-- approves a raise that the snapshot alone does not.
do $$ begin perform tap.p3_try($sql$
  insert into public.git_overrides (leg_id, reason, granted_value_zar)
  values ('20000000-0000-4000-8000-000000000822',
          'A reason long enough for the override rule', 600000.00);$sql$); end $$;
do $$ begin perform tap.p3_run('a0000000-0000-4000-8000-000000000004', 'update public.loads set load_value_zar = 600000.00, edit_reason = ''A reason long enough for the override rule'' where id = ''10000000-0000-4000-8000-000000000802'''); end $$;

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '10000000-0000-4000-8000-000000000802'
     and load_value_zar = 600000.00;$sql$,
  1,
  'P3R1-3f: a raise above the cover of a covered leg passes with a MATCHING override (the positive control of the new rule)');

-- ===========================================================================
-- P3R1-4: the three `git_snapshot_*` columns belong to the server
-- ===========================================================================
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', 'update public.legs set git_snapshot_cover_limit_zar = 99999999.00, edit_reason = ''A reason long enough for the override rule'' where id = ''20000000-0000-4000-8000-000000000824''')), 'P3R1-4a: management may not write the snapshot of a delivered leg');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '20000000-0000-4000-8000-000000000824'
     and git_snapshot_cover_limit_zar = 500000.00;$sql$,
  1,
  'P3R1-4b: the snapshot of the delivered leg is unchanged');

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', 'update public.loads set load_value_zar = 5000000.00, edit_reason = ''A reason long enough for the override rule'' where id = ''10000000-0000-4000-8000-000000000804''')), 'P3R1-4c: the raise above the real cover is refused after the fake cover was refused');

select tap.is_count($sql$
  select count(*) from public.loads
   where id = '10000000-0000-4000-8000-000000000804'
     and load_value_zar = 400000.00;$sql$,
  1,
  'P3R1-4d: the value of the load of item 4 is unchanged');

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000003', 'update public.legs set git_snapshot_cover_limit_zar = 99999999.00 where id = ''20000000-0000-4000-8000-000000000825''')), 'P3R1-4e: operations may not write the snapshot of an open leg');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '20000000-0000-4000-8000-000000000825'
     and git_snapshot_cover_limit_zar is null;$sql$,
  1,
  'P3R1-4f: the snapshot of the open leg is still empty');

-- the swap onto the truck of 1 000 000: the snapshot is re-taken from the NEW
-- truck and a value of 900 000 passes
do $$ begin
  perform tap.p3_run('a0000000-0000-4000-8000-000000000004', 'update public.legs set vehicle_id = ''f0000000-0000-4000-8000-000000000802'', edit_reason = ''The vehicle of the leg was replaced'' where id = ''20000000-0000-4000-8000-000000000824''');
end $$;

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '20000000-0000-4000-8000-000000000824'
     and vehicle_id = 'f0000000-0000-4000-8000-000000000802';$sql$,
  1,
  'P3R1-4g: management may swap the truck of a delivered leg (the policy of the new truck is valid)');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '20000000-0000-4000-8000-000000000824'
     and git_snapshot_policy_number = 'GIT-R1-B'
     and git_snapshot_cover_limit_zar = 1000000.00;$sql$,
  1,
  'P3R1-4h: the snapshot shows the policy and the cover of the NEW truck');
do $$ begin perform tap.p3_run('a0000000-0000-4000-8000-000000000004', 'update public.loads set load_value_zar = 900000.00, edit_reason = ''A reason long enough for the override rule'' where id = ''10000000-0000-4000-8000-000000000804'''); end $$;


select tap.is_count($sql$
  select count(*) from public.loads
   where id = '10000000-0000-4000-8000-000000000804'
     and load_value_zar = 900000.00;$sql$,
  1,
  'P3R1-4i: a value of 900 000 passes after the swap onto the truck of 1 000 000');

-- ===========================================================================
-- P3R1-5: a delivery date edit is checked against the expiry of the snapshot
--
-- The truck of the leg expires in 5 days, the delivery date is in 2 days and
-- management moves it to 10 days: the move is refused.  The policy of the
-- truck is renewed first (as in the repro of Dennis) - the PR1 check of the
-- current policy passes, only the SNAPSHOT of the delivery date refuses.
-- ===========================================================================
do $$ begin perform tap.p3_try($sql$
  update public.transporter_vehicles set git_expiry = current_date + 3650
   where id = 'f0000000-0000-4000-8000-000000000804';$sql$); end $$;

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', 'update public.legs set delivery_date = current_date + 10, edit_reason = ''A reason long enough for the override rule'' where id = ''20000000-0000-4000-8000-000000000826''')), 'P3R1-5a: a delivery date beyond the expiry of the snapshot is refused');

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '20000000-0000-4000-8000-000000000826'
     and delivery_date = current_date + 2;$sql$,
  1,
  'P3R1-5b: the delivery date of the leg of item 5 is unchanged');

-- ===========================================================================
-- P3R1-6: the check of a delivered leg is against the DELIVERY DATE only
--
-- The new truck's policy covered the delivery date (60 days ago) and expired
-- 10 days ago: the swap is stored and audited.
-- ===========================================================================
do $$ begin
  perform tap.p3_run('a0000000-0000-4000-8000-000000000004', 'update public.legs set vehicle_id = ''f0000000-0000-4000-8000-000000000803'', edit_reason = ''The vehicle of the leg was replaced'' where id = ''20000000-0000-4000-8000-000000000827''');
end $$;

select tap.is_count($sql$
  select count(*) from public.legs
   where id = '20000000-0000-4000-8000-000000000827'
     and vehicle_id = 'f0000000-0000-4000-8000-000000000803';$sql$,
  1,
  'P3R1-6a: the swap onto a truck whose policy covered the delivery date is stored');

select tap.is_count($sql$
  select count(*) from public.audit_log
   where action = 'delivered_edit'
     and table_name = 'legs'
     and record_id = '20000000-0000-4000-8000-000000000827';$sql$,
  1,
  'P3R1-6b: the swap of item 6 is audited');

-- ===========================================================================
-- P3R1-7: finance may only confirm the payment schedule of a transporter
-- ===========================================================================
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000001', 'update public.transporters set vat_number = ''4999'' where id = ''b0000000-0000-4000-8000-0000000000e2''')), 'P3R1-7a: finance may not change the VAT number of a transporter');

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000001', 'update public.transporters set address = ''elsewhere'' where id = ''b0000000-0000-4000-8000-0000000000e2''')), 'P3R1-7b: finance may not change the address of a transporter');

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000001', 'update public.transporters set registration_number = ''X-R1'' where id = ''b0000000-0000-4000-8000-0000000000e2''')), 'P3R1-7c: finance may not change the registration number of a transporter');

--
-- S3 of the review round 2 (Dennis): the assertion with the OR proved less
-- than it looked like it proved - one assertion per column.
select tap.is_count($sql$
  select count(*) from public.transporters
   where id = 'b0000000-0000-4000-8000-0000000000e2'
     and vat_number is null;$sql$,
  1,
  'P3R1-7d: the VAT number of the transporter of item 7 is unchanged');

select tap.is_count($sql$
  select count(*) from public.transporters
   where id = 'b0000000-0000-4000-8000-0000000000e2'
     and address is null;$sql$,
  1,
  'P3R1-7e: the address of the transporter of item 7 is unchanged');

select tap.is_count($sql$
  select count(*) from public.transporters
   where id = 'b0000000-0000-4000-8000-0000000000e2'
     and registration_number is null;$sql$,
  1,
  'P3R1-7f: the registration number of the transporter of item 7 is unchanged');

-- the positive control of item 7: finance confirms the payment schedule (the
-- request is raised by administration and decided by finance)
do $$ begin
  perform tap.p3_run('a0000000-0000-4000-8000-000000000002', 'insert into public.approval_requests (id, operation, target_id) values (''d0000000-0000-4000-8000-0000000000e2'', ''payment_schedule_confirmation'', ''b0000000-0000-4000-8000-0000000000e2'')');
  perform tap.p3_run('a0000000-0000-4000-8000-000000000001', 'update public.approval_requests set status = ''approved'' where id = ''d0000000-0000-4000-8000-0000000000e2''');
end $$;
do $$ begin perform tap.p3_run('a0000000-0000-4000-8000-000000000001', 'update public.transporters set payment_schedule_confirmed_by = auth.uid(), payment_schedule_confirmed_at = now() where id = ''b0000000-0000-4000-8000-0000000000e2'''); end $$;


select tap.is_count($sql$
  select count(*) from public.transporters
   where id = 'b0000000-0000-4000-8000-0000000000e2'
     and payment_schedule_confirmed_by = 'a0000000-0000-4000-8000-000000000001';$sql$,
  1,
  'P3R1-7g: finance still confirms the payment schedule');

-- ===========================================================================
-- P3R1-8: a driver or a truck may not be moved to another transporter while a
-- compliance document references it
-- ===========================================================================
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000002', 'update public.transporter_drivers set transporter_id = ''b0000000-0000-4000-8000-0000000000e3'' where id = ''90000000-0000-4000-8000-000000000801''')), 'P3R1-8a: a driver with a compliance document may not be moved to another transporter');

select tap.is_count($sql$
  select count(*) from public.transporter_drivers
   where id = '90000000-0000-4000-8000-000000000801'
     and transporter_id = 'b0000000-0000-4000-8000-000000000001';$sql$,
  1,
  'P3R1-8b: the driver of item 8 is unchanged');

select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000002', 'update public.transporter_vehicles set transporter_id = ''b0000000-0000-4000-8000-0000000000e3'' where id = ''f0000000-0000-4000-8000-000000000805''')), 'P3R1-8c: a truck with a compliance document may not be moved to another transporter');

select tap.is_count($sql$
  select count(*) from public.transporter_vehicles
   where id = 'f0000000-0000-4000-8000-000000000805'
     and transporter_id = 'b0000000-0000-4000-8000-000000000001';$sql$,
  1,
  'P3R1-8d: the truck of item 8 is unchanged');
do $$ begin perform tap.p3_run('a0000000-0000-4000-8000-000000000002', 'update public.transporter_drivers set transporter_id = ''b0000000-0000-4000-8000-0000000000e3'' where id = ''90000000-0000-4000-8000-000000000802'''); end $$;


select tap.is_count($sql$
  select count(*) from public.transporter_drivers
   where id = '90000000-0000-4000-8000-000000000802'
     and transporter_id = 'b0000000-0000-4000-8000-0000000000e3';$sql$,
  1,
  'P3R1-8e: a driver without a compliance document may still be moved');
do $$ begin perform tap.p3_run('a0000000-0000-4000-8000-000000000002', 'update public.transporter_vehicles set transporter_id = ''b0000000-0000-4000-8000-0000000000e3'' where id = ''f0000000-0000-4000-8000-000000000806'''); end $$;


select tap.is_count($sql$
  select count(*) from public.transporter_vehicles
   where id = 'f0000000-0000-4000-8000-000000000806'
     and transporter_id = 'b0000000-0000-4000-8000-0000000000e3';$sql$,
  1,
  'P3R1-8f: a truck without a compliance document may still be moved');

-- ===========================================================================
-- P3R1-9: a BLANK payment schedule is stored as MISSING (NULL) - it is NOT
-- refused
--
-- Changed per Dennis/Herman 22 Nov 13:03 SAST: blank = missing, not refused.
--
-- Herman (22 Nov 13:03 SAST): a payment schedule is an ESTIMATE and it may
-- change, so a MISSING schedule is allowed and it confirms exactly like any
-- other schedule.  The root cause of the old behaviour: the must-fix 9 of the
-- review round 1 treated a BLANK schedule as an ERROR, but a missing schedule
-- is allowed - so a blank schedule has to MEAN a missing one.  The server
-- stores it as NULL, for every role, on the INSERT and on the UPDATE.
--
-- THE TEST OF "BLANK": no VISIBLE character is left after the whitespace and
-- the invisible characters are stripped - the same test as the reasons
-- (private.visible_text(): the ordinary spaces, the tabs, the newlines, the
-- carriage returns, U+0085, the no-break space U+00A0, the zero width space
-- U+200B, U+FEFF, U+2060, U+180E, U+200C, U+200D and U+00AD are stripped).
-- A schedule that holds a visible character that is not a letter or a digit
-- ('-') is NOT blank - it stays as it is.
--
-- Every case is proved FOUR times:
--   * the INSERT of a transporter whose payment schedule is the blank text
--     stores NULL;
--   * the UPDATE of a transporter that has a real schedule to the blank text
--     stores NULL;
--   * a confirmation by ANOTHER user (finance or management) of that MISSING
--     schedule succeeds - the confirmation is stored;
--   * that confirmation consumes the request.
-- ===========================================================================
create or replace function tap.p3_blank_schedule_case(p_label text, p_blank text,
                                                       p_confirmer uuid)
returns text[]
language plpgsql
as $$
declare
  v_admin      uuid := 'a0000000-0000-4000-8000-000000000002';
  v_insert_id  uuid := md5('pr3r1-blank-insert-' || p_label)::uuid;
  v_update_id  uuid := md5('pr3r1-blank-update-' || p_label)::uuid;
  v_request_id uuid := md5('pr3r1-blank-request-' || p_label)::uuid;
  v_lines      text[] := '{}';
begin
  -- the INSERT: the payment schedule of the new transporter is the blank text
  perform tap.p3_run(v_admin, format(
    'insert into public.transporters (id, name, sage_code, sage_name, status, payment_schedule)
     values (%L, %L, %L, %L, %L, %L)',
    v_insert_id, 'Test Transporter ' || p_label, 'TR-' || p_label,
    'Test Transporter ' || p_label, 'draft', p_blank));

  v_lines := v_lines || tap.is_count(
    format('select count(*) from public.transporters
             where id = %L and payment_schedule is null', v_insert_id),
    1,
    format('P3R1-9 (%s): the INSERT of a blank payment schedule stores MISSING (NULL)',
           p_label));

  -- the UPDATE: the transporter has a REAL schedule and it is changed to the
  -- blank text
  perform tap.p3_run(v_admin, format(
    'insert into public.transporters (id, name, sage_code, sage_name, status, payment_schedule)
     values (%L, %L, %L, %L, %L, %L)',
    v_update_id, 'Test Transporter U ' || p_label, 'TRU-' || p_label,
    'Test Transporter U ' || p_label, 'draft', 'Net 30 days'));

  perform tap.p3_run(v_admin, format(
    'update public.transporters set payment_schedule = %L where id = %L',
    p_blank, v_update_id));

  v_lines := v_lines || tap.is_count(
    format('select count(*) from public.transporters
             where id = %L and payment_schedule is null', v_update_id),
    1,
    format('P3R1-9 (%s): the UPDATE of a real schedule to a blank schedule stores MISSING (NULL)',
           p_label));

  -- the confirmation by ANOTHER user: the request is raised by administration
  -- and it is decided by the confirmer (finance or management)
  perform tap.p3_run(v_admin, format(
    'insert into public.approval_requests (id, operation, target_id)
     values (%L, %L, %L)',
    v_request_id, 'payment_schedule_confirmation', v_update_id));

  perform tap.p3_run(p_confirmer, format(
    'update public.approval_requests set status = %L where id = %L',
    'approved', v_request_id));

  perform tap.p3_run(p_confirmer, format(
    'update public.transporters
        set payment_schedule_confirmed_by = auth.uid(),
            payment_schedule_confirmed_at = now()
      where id = %L', v_update_id));

  v_lines := v_lines || tap.is_count(
    format('select count(*) from public.transporters
             where id = %L and payment_schedule is null
               and payment_schedule_confirmed_by = %L
               and payment_schedule_confirmed_at is not null',
           v_update_id, p_confirmer),
    1,
    format('P3R1-9 (%s): the MISSING payment schedule is confirmed by another user (the confirmation is stored)',
           p_label));

  v_lines := v_lines || tap.is_count(
    format('select count(*) from public.approval_requests
             where id = %L and status = %L and consumed_at is not null',
           v_request_id, 'approved'),
    1,
    format('P3R1-9 (%s): the confirmation of the MISSING schedule consumed the request',
           p_label));

  return v_lines;
end
$$;

select unnest(tap.p3_blank_schedule_case('three spaces', '   ',
              'a0000000-0000-4000-8000-000000000001'));
select unnest(tap.p3_blank_schedule_case('a tab', E'\t',
              'a0000000-0000-4000-8000-000000000001'));
select unnest(tap.p3_blank_schedule_case('a newline', E'\n',
              'a0000000-0000-4000-8000-000000000004'));
select unnest(tap.p3_blank_schedule_case('a carriage return and a newline', E'\r\n',
              'a0000000-0000-4000-8000-000000000004'));
select unnest(tap.p3_blank_schedule_case('a no-break space', U&'\00a0',
              'a0000000-0000-4000-8000-000000000001'));
select unnest(tap.p3_blank_schedule_case('a zero width space', U&'\200b',
              'a0000000-0000-4000-8000-000000000004'));
select unnest(tap.p3_blank_schedule_case('a byte order mark', U&'\feff',
              'a0000000-0000-4000-8000-000000000001'));
select unnest(tap.p3_blank_schedule_case(
              'a mix of a space, a tab, a no-break space and a zero width space',
              U&'\0020\0009\00a0\200b',
              'a0000000-0000-4000-8000-000000000004'));
select unnest(tap.p3_blank_schedule_case('an empty string', '',
              'a0000000-0000-4000-8000-000000000001'));

-- ---------------------------------------------------------------------------
-- P3R1-9: the positive control - a REAL schedule is stored unchanged and it
-- confirms
-- ---------------------------------------------------------------------------
do $$ begin
  perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
    'insert into public.transporters (id, name, sage_code, sage_name, status, payment_schedule)
     values (''b0000000-0000-4000-8000-0000000000f9'', ''Test Transporter Real'',
             ''TR-REAL'', ''Test Transporter Real'', ''draft'', ''Net 30'')');
end $$;

select tap.is_count($sql$
  select count(*) from public.transporters
   where id = 'b0000000-0000-4000-8000-0000000000f9'
     and payment_schedule = 'Net 30';$sql$,
  1,
  'P3R1-9: a real payment schedule is stored unchanged');

do $$ begin
  perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
    'insert into public.approval_requests (id, operation, target_id)
     values (''d0000000-0000-4000-8000-0000000000f9'', ''payment_schedule_confirmation'',
             ''b0000000-0000-4000-8000-0000000000f9'')');
  perform tap.p3_run('a0000000-0000-4000-8000-000000000001',
    'update public.approval_requests set status = ''approved''
      where id = ''d0000000-0000-4000-8000-0000000000f9''');
  perform tap.p3_run('a0000000-0000-4000-8000-000000000001',
    'update public.transporters
        set payment_schedule_confirmed_by = auth.uid(),
            payment_schedule_confirmed_at = now()
      where id = ''b0000000-0000-4000-8000-0000000000f9''');
end $$;

select tap.is_count($sql$
  select count(*) from public.transporters
   where id = 'b0000000-0000-4000-8000-0000000000f9'
     and payment_schedule = 'Net 30'
     and payment_schedule_confirmed_by = 'a0000000-0000-4000-8000-000000000001'
     and payment_schedule_confirmed_at is not null;$sql$,
  1,
  'P3R1-9: a real payment schedule is confirmed (the positive control)');

-- ---------------------------------------------------------------------------
-- P3R1-9: a change from a REAL schedule to a blank schedule is a change of
-- the schedule: the schedule that is stored is MISSING and the confirmation
-- that belonged to the old schedule is cleared
-- ---------------------------------------------------------------------------
do $$ begin perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
  'update public.transporters set payment_schedule = ''   ''
   where id = ''b0000000-0000-4000-8000-0000000000f9'''); end $$;

select tap.is_count($sql$
  select count(*) from public.transporters
   where id = 'b0000000-0000-4000-8000-0000000000f9'
     and payment_schedule is null;$sql$,
  1,
  'P3R1-9: the change from a real schedule to a blank schedule stores MISSING (NULL)');

select tap.is_count($sql$
  select count(*) from public.transporters
   where id = 'b0000000-0000-4000-8000-0000000000f9'
     and payment_schedule_confirmed_by is null
     and payment_schedule_confirmed_at is null;$sql$,
  1,
  'P3R1-9: the change from a real schedule to a blank schedule is a change of the schedule (the confirmation is cleared)');

-- ===========================================================================
-- P3R1-S1: the `bucket_id` of a compliance document is frozen
-- ===========================================================================
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000002', 'update public.compliance_documents set bucket_id = ''elsewhere'' where id = ''80000000-0000-4000-8000-000000000802''')), 'P3R1-S1a: the bucket of a compliance document may not be changed');

select tap.is_count($sql$
  select count(*) from public.compliance_documents
   where id = '80000000-0000-4000-8000-000000000802'
     and bucket_id = 'onboarding-documents';$sql$,
  1,
  'P3R1-S1b: the bucket of the document is unchanged');

-- ===========================================================================
-- P3R1-S2: the reason of a management edit uses the override reason rule
-- ===========================================================================
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', 'update public.loads set notes = ''too short a reason'', edit_reason = ''a'' where id = ''10000000-0000-4000-8000-000000000804''')), 'P3R1-S2a: a one letter reason is refused');
do $$ begin perform tap.p3_run('a0000000-0000-4000-8000-000000000004', 'update public.loads set notes = ''a proper note'', edit_reason = ''A reason long enough for the override rule'' where id = ''10000000-0000-4000-8000-000000000804'''); end $$;


select tap.is_count($sql$
  select count(*) from public.loads
   where id = '10000000-0000-4000-8000-000000000804'
     and notes = 'a proper note';$sql$,
  1,
  'P3R1-S2b: a reason with ten visible characters and a letter is accepted');

-- ===========================================================================
-- P3R1-S3: `app_users.created_at` belongs to the server
-- ===========================================================================
select tap.ok(tap.p3_refused(tap.p3_run('a0000000-0000-4000-8000-000000000004', 'update public.app_users set created_at = now() - interval ''10 years'' where user_id = ''a0000000-0000-4000-8000-000000000003''')), 'P3R1-S3a: management may not backdate the creation time of an app user');

select tap.is_count($sql$
  select count(*) from public.app_users
   where user_id = 'a0000000-0000-4000-8000-000000000003'
     and created_at > now() - interval '1 day';$sql$,
  1,
  'P3R1-S3b: the creation time of the app user is unchanged');

do $$ begin perform tap.p3_try($sql$
  insert into public.app_users (user_id, role, active, created_at)
  values ('a0000000-0000-4000-8000-000000000009', 'management', true,
          now() - interval '10 years');$sql$); end $$;

select tap.is_count($sql$
  select count(*) from public.app_users
   where user_id = 'a0000000-0000-4000-8000-000000000009'
     and created_at > now() - interval '1 day';$sql$,
  1,
  'P3R1-S3c: the creation time of a new app user is the time of the server');

-- ===========================================================================
-- P3R1-S5: the name of a customer is not blank
-- ===========================================================================
select tap.ok(tap.p3_refused(tap.p3_try(
  'insert into public.customers (id, name, sage_code, sage_name)
    values (''c0000000-0000-4000-8000-0000000000e5'', E''\t\n'', ''CUST-E5'', ''CUST-E5'')')),
  'P3R1-S5a: a customer with a blank name is refused');

select tap.is_count($sql$
  select count(*) from public.customers
   where id = 'c0000000-0000-4000-8000-0000000000e5';$sql$,
  0,
  'P3R1-S5b: the blank customer was not stored');

rollback;
