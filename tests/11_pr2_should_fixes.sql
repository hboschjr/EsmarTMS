-- plan: 37
-- tests/11_pr2_should_fixes.sql
--
-- PR2 - the RED tests of the PR1 review should-fixes (the plan of Kimi K3.1
-- Pro, thinking high - rule 15o).
--
-- Every P2-* assertion of this file is a RED test: it FAILS on the schema of
-- commit 55eeca6 and it becomes green with the fix of PR2.  The exceptions
-- are marked in the comment of the assertion - they are the missing COVERAGE
-- of a rule that already works (P2-05c, P2-08c, P2-11c, P2-15c/d/e/f).
--
-- REVIEW ROUND 1 (Dennis, head 911a9c3): the four assertions of P2-03 are
-- REVERSED - the item-3 decision of PR2 is undone (the skip of a finished
-- load is back) and the assertions of P2-03 assert the skip instead of the
-- strict rule.  See the comment of the section.
--
-- The items of the plan that live in another file (because the plan says so):
--   item  1  P2-01a ... P2-01f   tests/08_git.sql
--   item  2  P2-02a, P2-02b       tests/10_single_use_guard.sql
--   item 12  P2-12                tests/09_grants_anon.sql
--
-- The users (tests/seed.sql):
--   a0000000-0000-4000-8000-000000000001  finance
--   a0000000-0000-4000-8000-000000000002  administration
--   a0000000-0000-4000-8000-000000000003  operations
--   a0000000-0000-4000-8000-000000000004  management (user 1)
--   a0000000-0000-4000-8000-000000000005  management (user 2)
--   a0000000-0000-4000-8000-000000000006  hermes
--
-- House rules of this file:
--   * every assertion decides on a STORED value, on a CATALOG fact or on a
--     REFUSAL - never on "no error" alone;
--   * a write that has to be refused may be refused with an error or it may be
--     ignored silently - in both cases the STORED value decides;
--   * the role is switched with tap.p2_run(), which runs the statement as that
--     role and hands the session back to postgres, so that the RLS of the
--     caller can never hide a row from the assertion.

begin;
\ir helpers.sql
\ir seed.sql

-- ---------------------------------------------------------------------------
-- tap.p2_run(p_uid uuid, p_sql text) - run one statement as one role
--
-- p_uid is the uuid of the user (NULL is `anon`).  The function logs the role
-- in, runs the statement, hands the session back to postgres and returns the
-- error message - NULL when the statement ran without an error.
-- ---------------------------------------------------------------------------
create or replace function tap.p2_run(p_uid uuid, p_sql text) returns text
language plpgsql
as $$
declare
  v_err text;
begin
  if p_uid is null then
    perform tap.login_anon();
  else
    perform tap.login(p_uid);
  end if;

  begin
    execute p_sql;
  exception when others then
    v_err := regexp_replace(sqlerrm, '[\r\n]+', ' ', 'g');
  end;

  -- the session goes back to postgres: the row of the assertion is read
  -- without the RLS of the caller
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
  return v_err;
end
$$;

-- The migration of item 8 revokes the GLOBAL default EXECUTE-to-PUBLIC for the
-- functions that are created LATER by postgres, so the function above has no
-- PUBLIC EXECUTE - the toolkit grants it to itself explicitly (see the end of
-- tests/helpers.sql).
grant execute on all functions in schema tap to anon, authenticated, public;

-- ===========================================================================
-- P2-03: the GIT re-check on a DELIVERED and on a CANCELLED load
--
-- PR2 removed the skip of PR1 (item 3) and the GIT of the legs of a delivered
-- and of a cancelled load was checked as well.  Dennis's review of the head
-- 911a9c3 called that a MUST-FIX (M1): a delivered or a cancelled load is
-- HISTORY - it is not checked against the policy of today, and the policy of
-- today may be renewed and may expire.  The skip of PR1 is back (the fix of
-- the review round 1), so the four assertions below assert the opposite of
-- what they asserted before: a finished load is NOT re-checked, and the
-- change of the value and the change of the cover are STORED.
--
-- This REVERSES the item-3 decision of PR2, on the instruction of Dennis
-- (review round 1, M1).
--
-- PR3 (Herman's delivered lock, 22 Nov 10:22 SAST - D7) undoes the reversal
-- for the DELIVERED load only: a delivered load may not be edited at all any
-- more (the other roles are refused by the lock, management only with a
-- written reason and only when the GIT check of the delivery date passes).
--
-- changed by Herman's cancelled-lock decision, 22 Nov 12:56 SAST
--
-- The CANCELLED load keeps the lock of the DELIVERED load as well: a cancelled
-- load is finished history, exactly like a delivered one, so `cancelled` is in
-- private.locked_statuses() now.  A value raise of a cancelled load is
-- REFUSED for every role but management, and management is judged by the GIT
-- check of the delivery date (the snapshot) - see P2-03c below.  The renewal
-- of the cover of a vehicle whose leg is closed is still stored (a closed leg
-- is not re-checked) - see P2-03d below.
--
-- The rows of this section (created by the setup below):
--   f1000000-...-000000000001  the vehicle of the delivered load
--   f1000000-...-000000000002  the vehicle of the cancelled load
--   10000000-...-000000000031  the delivered load (value 1000, cover 500000)
--   10000000-...-000000000032  the cancelled load (value 1000, cover 500000)
-- ===========================================================================

do $$ begin perform tap.logout(); end $$;   -- the setup runs as postgres

select tap.lives($sql$
  insert into public.transporter_vehicles
    (id, transporter_id, registration, git_policy_number, git_insurer,
     git_cover_limit_zar, git_expiry, driver_licence_expiry)
  values ('f1000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001',
          'TEST-A-P2-0301', 'GIT-P2-0301', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
         ('f1000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001',
          'TEST-A-P2-0302', 'GIT-P2-0302', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900);
  insert into public.loads (id, kind, customer_id, load_value_zar, notes)
  values ('10000000-0000-4000-8000-000000000031', 'LC', 'c0000000-0000-4000-8000-000000000001',
          1000.00, 't11 p2 03 delivered'),
         ('10000000-0000-4000-8000-000000000032', 'LC', 'c0000000-0000-4000-8000-000000000001',
          1000.00, 't11 p2 03 cancelled');
  insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
  values ('20000000-0000-4000-8000-000000000031', '10000000-0000-4000-8000-000000000031', 1,
          'b0000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000001', current_date + 10),
         ('20000000-0000-4000-8000-000000000032', '10000000-0000-4000-8000-000000000032', 1,
          'b0000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000002', current_date + 10);
  update public.loads set status = 'delivered' where id = '10000000-0000-4000-8000-000000000031';
  update public.loads set status = 'cancelled' where id = '10000000-0000-4000-8000-000000000032';$sql$,
  'setup (P2-03): created the delivered and the cancelled load with their vehicles');

-- ---------------------------------------------------------------------------
-- P2-03a: the raise of the value of a DELIVERED load is REFUSED
--
--          changed by Herman's delivered lock, 22 Nov 10:22 SAST
--
--          The item-3 decision of PR2 (the skip of a finished load) is undone
--          by the delivered lock of D7: a delivered load may not be edited at
--          all.  The other roles are refused by the LOCK, and management may
--          only edit it with a written reason - and then the GIT check still
--          runs, against the cover that applied on the DELIVERY DATE.
--
--          P2-03a:   operations (a role that may edit an open load) is
--                    refused by the lock and the value stays.
--          P2-03a2:  management, WITH a reason, is refused as well - this
--                    time by the GIT check, because the cover of the delivery
--                    date is 500000 and the new value is 600000, and there is
--                    no override for that leg.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_err    text;
    v_val    numeric;
    v_before numeric;
  begin
    select load_value_zar into v_before
      from public.loads
     where id = '10000000-0000-4000-8000-000000000031';

    v_err := tap.p2_run('a0000000-0000-4000-8000-000000000003',
      'update public.loads set load_value_zar = 600000.00 where id = ''10000000-0000-4000-8000-000000000031''');

    select load_value_zar into v_val
      from public.loads
     where id = '10000000-0000-4000-8000-000000000031';

    if v_val is distinct from v_before then
      raise exception 'the raise of the value of the delivered load was stored (the value is % now)', v_val;
    end if;
  end $$;

  select true;$sql$,
  'P2-03a: the value of a delivered load is not raised by operations (the delivered lock refuses it)');

select tap.is_true($sql$
  do $$
  declare
    v_err    text;
    v_val    numeric;
    v_before numeric;
  begin
    select load_value_zar into v_before
      from public.loads
     where id = '10000000-0000-4000-8000-000000000031';

    v_err := tap.p2_run('a0000000-0000-4000-8000-000000000004',
      'update public.loads
          set load_value_zar = 600000.00,
              edit_reason = ''Raised the cargo value after the delivery''
        where id = ''10000000-0000-4000-8000-000000000031''');

    select load_value_zar into v_val
      from public.loads
     where id = '10000000-0000-4000-8000-000000000031';

    if v_val is distinct from v_before then
      raise exception 'the raise of the value of the delivered load was stored (the value is % now)', v_val;
    end if;
    if v_err is null then
      raise exception 'the raise of the value of the delivered load by management was accepted';
    end if;
    if v_err not ilike '%GIT%' then
      raise exception 'the raise was refused by another rule than the GIT check: %', v_err;
    end if;
  end $$;

  select true;$sql$,
  'P2-03a2: the value of a delivered load is not raised by management either (the GIT check refuses the raise above the cover)');

-- ---------------------------------------------------------------------------
-- P2-03b: the cover of the vehicle of a DELIVERED load is NOT re-checked -
--          the new cover is stored
--
--          REVERSED in the review round 1 (Dennis, M1) - see P2-03a.
--          Only administration and management may change a vehicle.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_err text;
  begin
    v_err := tap.p2_run('a0000000-0000-4000-8000-000000000004',
      'update public.transporter_vehicles set git_cover_limit_zar = 100.00 where id = ''f1000000-0000-4000-8000-000000000001''');

    if v_err is not null then
      raise exception 'the change of the cover was refused: %', v_err;
    end if;
  end $$;

  select (select git_cover_limit_zar
            from public.transporter_vehicles
           where id = 'f1000000-0000-4000-8000-000000000001') = 100.00;$sql$,
  'P2-03b: the cover of the vehicle of a delivered load is not re-checked (the new cover is stored)');

-- ---------------------------------------------------------------------------
-- P2-03c: the value of a CANCELLED load is NOT re-checked by the policy of
--          today - but the LOAD is LOCKED
--
--          changed by Herman's cancelled-lock decision, 22 Nov 12:56 SAST
--
--          REVERSED in the review round 1 (Dennis, M1) - see P2-03a.
--
--          A cancelled load is finished history, exactly like a delivered one:
--          the other roles are REFUSED by the lock and the value stays as it
--          was.  Management may edit it with a written reason - and then the
--          GIT check of the delivery date (the snapshot) runs: a raise above
--          the cover of the delivery date is refused there (the cover of the
--          vehicle of the leg of this load is 500000 and the new value is
--          600000, and there is no override for that leg).
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_val numeric;
  begin
    v_err := tap.p2_run('a0000000-0000-4000-8000-000000000003',
      'update public.loads set load_value_zar = 600000.00 where id = ''10000000-0000-4000-8000-000000000032''');

    select load_value_zar into v_val
      from public.loads
     where id = '10000000-0000-4000-8000-000000000032';

    if v_val is distinct from 1000.00 then
      raise exception 'the raise of the value of the cancelled load was stored (the value is % now)', v_val;
    end if;
  end $$;

  select true;$sql$,
  'P2-03c: the value of a cancelled load is not raised by operations (the cancelled lock refuses it)');

select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_val numeric;
  begin
    v_err := tap.p2_run('a0000000-0000-4000-8000-000000000004',
      'update public.loads
          set load_value_zar = 600000.00,
              edit_reason = ''Raised the cargo value after the cancellation''
        where id = ''10000000-0000-4000-8000-000000000032''');

    select load_value_zar into v_val
      from public.loads
     where id = '10000000-0000-4000-8000-000000000032';

    if v_val is distinct from 1000.00 then
      raise exception 'the raise of the value of the cancelled load was stored (the value is % now)', v_val;
    end if;
    if v_err is null or v_err not ilike '%GIT%' then
      raise exception 'the raise of management was not refused by the GIT check: %', coalesce(v_err, 'no error');
    end if;
  end $$;

  select true;$sql$,
  'P2-03c2: the value of a cancelled load is not raised by management either (the GIT check of the delivery date refuses it)');

-- ---------------------------------------------------------------------------
-- P2-03d: the cover of the vehicle of a CANCELLED load is NOT re-checked -
--          the new cover is stored
--
--          REVERSED in the review round 1 (Dennis, M1) - see P2-03a.
--
--          changed by Herman's cancelled-lock decision, 22 Nov 12:56 SAST
--
--          The decision does not change this one: the leg of a cancelled load
--          is CLOSED now (the cancel closes the open legs of the load), and a
--          closed leg is not re-checked - so the renewal of the cover is still
--          STORED.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_err text;
  begin
    v_err := tap.p2_run('a0000000-0000-4000-8000-000000000004',
      'update public.transporter_vehicles set git_cover_limit_zar = 100.00 where id = ''f1000000-0000-4000-8000-000000000002''');

    if v_err is not null then
      raise exception 'the change of the cover was refused: %', v_err;
    end if;
  end $$;

  select (select git_cover_limit_zar
            from public.transporter_vehicles
           where id = 'f1000000-0000-4000-8000-000000000002') = 100.00;$sql$,
  'P2-03d: the cover of the vehicle of a cancelled load is not re-checked (the new cover is stored)');

-- ===========================================================================
-- P2-04: a reset clears the stale decision of an approval request
--
-- A request that was approved and that is reset to `pending` keeps its
-- decided_by and its decided_at - a stale decision that belongs to a state
-- that does not exist any more.  The fix permits the reset transition and
-- clears both fields.
--
-- The row of this section:
--   d6000000-...-000000000004  the approval request that is reset
-- ===========================================================================

do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000004'); end $$;  -- management 1

select tap.lives($sql$
  insert into public.approval_requests (id, operation, target_id)
  values ('d6000000-0000-4000-8000-000000000004', 'transporter_approval',
          'b0000000-0000-4000-8000-000000000001');$sql$,
  'setup (P2-04): management user 1 raised the approval request');

do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000005'); end $$;  -- management 2

select tap.is_count($sql$
  update public.approval_requests
     set status = 'approved'
   where id = 'd6000000-0000-4000-8000-000000000004';

  select count(*)
    from public.approval_requests
   where id = 'd6000000-0000-4000-8000-000000000004'
     and status = 'approved'
     and decided_by = 'a0000000-0000-4000-8000-000000000005';$sql$,
  1,
  'setup (P2-04): management user 2 approved the approval request');

-- ---------------------------------------------------------------------------
-- P2-04: the reset to pending stores decided_by = NULL and decided_at = NULL
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  begin
    -- management user 1 resets the request
    perform tap.p2_run('a0000000-0000-4000-8000-000000000004',
      'update public.approval_requests set status = ''pending'' where id = ''d6000000-0000-4000-8000-000000000004''');
  end $$;

  select (select status       from public.approval_requests where id = 'd6000000-0000-4000-8000-000000000004') = 'pending'
     and (select decided_by   from public.approval_requests where id = 'd6000000-0000-4000-8000-000000000004') is null
     and (select decided_at   from public.approval_requests where id = 'd6000000-0000-4000-8000-000000000004') is null;$sql$,
  'P2-04: a reset of an approved request clears decided_by and decided_at');

-- ===========================================================================
-- P2-05: a load with no legs may not be delivered
--
-- The leg count is checked on the way to `active` AND on the way to
-- `delivered` (the rule of the review round 3) - a load with no leg at all
-- may NOT be delivered.
--
-- The rows of this section:
--   10000000-...-000000000051  a draft LC with no leg
--   10000000-...-000000000052  a draft ML with no leg
--   10000000-...-000000000053  a draft LC with one leg (the positive control)
--   20000000-...-000000000053  the leg of the positive control
-- ===========================================================================

do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000003'); end $$;  -- operations

select tap.lives($sql$
  insert into public.loads (id, kind, customer_id, load_value_zar, notes)
  values ('10000000-0000-4000-8000-000000000051', 'LC', 'c0000000-0000-4000-8000-000000000001',
          1000.00, 't11 p2 05 lc no legs'),
         ('10000000-0000-4000-8000-000000000052', 'ML', 'c0000000-0000-4000-8000-000000000001',
          1000.00, 't11 p2 05 ml no legs'),
         ('10000000-0000-4000-8000-000000000053', 'LC', 'c0000000-0000-4000-8000-000000000001',
          1000.00, 't11 p2 05 lc one leg');
  insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
  values ('20000000-0000-4000-8000-000000000053', '10000000-0000-4000-8000-000000000053', 1,
          'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001',
          current_date + 10);$sql$,
  'setup (P2-05): created the two loads without a leg and the load with one leg');

-- ---------------------------------------------------------------------------
-- P2-05a: a draft LC with no leg may not be delivered
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    v_err  text;
    v_stat text;
  begin
    v_err := tap.p2_run('a0000000-0000-4000-8000-000000000003',
      'update public.loads set status = ''delivered'' where id = ''10000000-0000-4000-8000-000000000051''');

    select status into v_stat
      from public.loads
     where id = '10000000-0000-4000-8000-000000000051';

    if v_err is null then
      raise exception 'FAILED: the LC without a leg became % without an error', v_stat;
    end if;
    if v_stat = 'delivered' then
      raise exception 'FAILED: the LC without a leg was delivered anyway';
    end if;
    raise exception 'refused: %', v_err;
  end $$;$sql$,
  'refused',
  'P2-05a: an LC without a leg may not be delivered');

-- ---------------------------------------------------------------------------
-- P2-05b: a draft ML with no leg may not be delivered
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    v_err  text;
    v_stat text;
  begin
    v_err := tap.p2_run('a0000000-0000-4000-8000-000000000003',
      'update public.loads set status = ''delivered'' where id = ''10000000-0000-4000-8000-000000000052''');

    select status into v_stat
      from public.loads
     where id = '10000000-0000-4000-8000-000000000052';

    if v_err is null then
      raise exception 'FAILED: the ML without a leg became % without an error', v_stat;
    end if;
    if v_stat = 'delivered' then
      raise exception 'FAILED: the ML without a leg was delivered anyway';
    end if;
    raise exception 'refused: %', v_err;
  end $$;$sql$,
  'refused',
  'P2-05b: an ML without a leg may not be delivered');

-- ---------------------------------------------------------------------------
-- P2-05c: a draft LC WITH a leg may be delivered - the positive control of
--          this item.  It PASSES today: it is the coverage of the rule that
--          the fix has to keep.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  begin
    perform tap.p2_run('a0000000-0000-4000-8000-000000000003',
      'update public.loads set status = ''delivered'' where id = ''10000000-0000-4000-8000-000000000053''');
  end $$;

  select (select status from public.loads where id = '10000000-0000-4000-8000-000000000053') = 'delivered'
     and (select count(*) from public.legs where load_id = '10000000-0000-4000-8000-000000000053') = 1;$sql$,
  'P2-05c: an LC with a leg may be delivered (positive control)');

-- ===========================================================================
-- P2-06: the unlock attempt of Operations raises
--
-- Operations may only change a leg_financials row that it entered and only
-- while the row is not locked.  The RLS hides the locked row, so the UPDATE
-- updates zero rows and raises NOTHING - the client is never told that the
-- row belongs to finance.  The fix lets the own locked row of Operations
-- through the USING clause and raises in the guard of the row.
--
-- The row of this section: the seeded leg_financials row of the leg
-- 20000000-0000-4000-8000-000000000001 - it was entered by operations and it
-- is locked by finance in the setup below.
-- ===========================================================================

do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000001'); end $$;  -- finance

select tap.is_count($sql$
  update public.leg_financials
     set locked_at = now()
   where leg_id = '20000000-0000-4000-8000-000000000001';

  select count(*)
    from public.leg_financials
   where leg_id = '20000000-0000-4000-8000-000000000001'
     and locked_at is not null
     and locked_by = 'a0000000-0000-4000-8000-000000000001';$sql$,
  1,
  'setup (P2-06): finance locked the row that operations entered');

-- ---------------------------------------------------------------------------
-- P2-06: the unlock attempt of operations raises and the row stays locked
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    v_err text;
    v_at  timestamptz;
    v_by  uuid;
  begin
    v_err := tap.p2_run('a0000000-0000-4000-8000-000000000003',
      'update public.leg_financials set locked_at = null, locked_by = null where leg_id = ''20000000-0000-4000-8000-000000000001''');

    select locked_at, locked_by into v_at, v_by
      from public.leg_financials
     where leg_id = '20000000-0000-4000-8000-000000000001';

    if v_err is null then
      raise exception 'FAILED: the unlock attempt of operations did not raise (the row is still locked)';
    end if;
    if v_at is null or v_by is null then
      raise exception 'FAILED: the row was unlocked anyway (locked_at=%, locked_by=%)',
        coalesce(v_at::text, 'null'), coalesce(v_by::text, 'null');
    end if;
    raise exception 'refused: %', v_err;
  end $$;$sql$,
  'refused',
  'P2-06: the unlock of a finance-locked row by operations raises');

-- ===========================================================================
-- P2-07: the GIT expiry is compared with the Johannesburg date
--
-- The GIT check compares the expiry of the policy with `current_date`, and
-- `current_date` follows the TIME ZONE of the session - on Supabase that is
-- UTC, not Africa/Johannesburg.  A policy that expired yesterday in
-- Johannesburg therefore still looks valid between 00:00 and 02:00 SAST.
--
-- The test does NOT depend on the time of the day: it computes the hour of
-- Johannesburg and picks a session time zone whose calendar date differs from
-- the calendar date of Johannesburg right now:
--
--   * the Johannesburg hour is below 12: the session time zone is
--     'Etc/GMT+12' (UTC-12) and the calendar date of the session is one day
--     BEHIND the date of Johannesburg.  The policy expires YESTERDAY in
--     Johannesburg - the session date says "still valid", the Johannesburg
--     date says "expired".  The assignment has to be REFUSED.
--   * the Johannesburg hour is 12 or later: the session time zone is
--     'Pacific/Kiritimati' (UTC+14) and the calendar date of the session is
--     one day AHEAD of the date of Johannesburg.  The policy expires TODAY in
--     Johannesburg - the session date says "expired", the Johannesburg date
--     says "still valid".  The assignment has to GO THROUGH.
--
-- Both branches fail on the schema of today: the code of today always uses the
-- date of the session.
-- ===========================================================================

select tap.throws($sql$
  do $$
  declare
    v_jhb_hour int;
    v_jhb_date date;
    v_tz       text;
    v_expiry   date;
    v_refused  boolean;
    v_err      text;
    v_vehicle  uuid := 'f1000000-0000-4000-8000-000000000007';
    v_load     uuid := '10000000-0000-4000-8000-000000000007';
    v_leg      uuid := '20000000-0000-4000-8000-000000000007';
    v_assigned uuid;
  begin
    v_jhb_hour := extract(hour from now() at time zone 'Africa/Johannesburg')::int;
    v_jhb_date := (now() at time zone 'Africa/Johannesburg')::date;

    if v_jhb_hour < 12 then
      v_tz      := 'Etc/GMT+12';
      v_expiry  := v_jhb_date - 1;
      v_refused := true;
    else
      v_tz      := 'Pacific/Kiritimati';
      v_expiry  := v_jhb_date;
      v_refused := false;
    end if;

    -- the session time zone is the one of the branch above - a LOCAL setting,
    -- so that the rollback of this statement undoes it
    perform set_config('TimeZone', v_tz, true);

    -- the fixtures are written as postgres: the session may still carry the
    -- role of an earlier section of this file
    perform set_config('role', 'postgres', true);
    perform set_config('request.jwt.claims', '', true);

    -- the fixture: a vehicle whose policy expires at the boundary
    insert into public.transporter_vehicles
      (id, transporter_id, registration, git_policy_number, git_insurer,
       git_cover_limit_zar, git_expiry, driver_licence_expiry)
    values (v_vehicle, 'b0000000-0000-4000-8000-000000000001', 'TEST-A-P2-07',
            'GIT-P2-07', 'Test Insurer', 500000.00, v_expiry, v_expiry + 900);

    insert into public.loads (id, kind, customer_id, load_value_zar, notes)
    values (v_load, 'LC', 'c0000000-0000-4000-8000-000000000001', 1000.00, 't11 p2 07 boundary');

    v_err := tap.p2_run('a0000000-0000-4000-8000-000000000003',
      format('insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date) values (%L, %L, 1, %L, %L, %L)',
             v_leg, v_load, 'b0000000-0000-4000-8000-000000000001', v_vehicle, v_expiry));

    select vehicle_id into v_assigned
      from public.legs
     where id = v_leg;

    if v_refused then
      -- the policy expired yesterday in Johannesburg
      if v_err is null then
        raise exception 'FAILED: the vehicle whose policy expired yesterday in Johannesburg was assigned';
      end if;
      if v_assigned is not null then
        raise exception 'FAILED: the expired vehicle was assigned anyway';
      end if;
    else
      -- the policy expires today in Johannesburg
      if v_err is not null then
        raise exception 'FAILED: the vehicle whose policy expires today in Johannesburg was turned down: %', v_err;
      end if;
      if v_assigned is distinct from v_vehicle then
        raise exception 'FAILED: the vehicle was not assigned';
      end if;
    end if;

    raise exception 'P2-07 held: the expiry is compared with the date of Johannesburg';
  end $$;$sql$,
  'P2-07 held',
  'P2-07: the GIT expiry is compared with the date of Johannesburg');

-- ===========================================================================
-- P2-08: a table or a function that is created AFTER the migrations gets no
--          privilege
--
-- The default privileges of the migrations take the privileges away from anon
-- and from PUBLIC - but not from `authenticated`, and the schema private has
-- no default privileges at all, so a new function there keeps the EXECUTE
-- privilege of PUBLIC that PostgreSQL gives to every new function.
--
-- The probes of this section are created after the migrations, exactly like a
-- table that is added to the schema in a later release.
-- ===========================================================================

do $$ begin perform tap.logout(); end $$;   -- the probes are created as postgres

do $$
begin
  begin
    create table public.p2_probe_table (id int);
  exception when others then
    null;
  end;
  begin
    create function public.p2_probe_function() returns int language sql as 'select 1';
  exception when others then
    null;
  end;
  begin
    create table private.p2_probe_table (id int);
  exception when others then
    null;
  end;
  begin
    create function private.p2_probe_function() returns int language sql as 'select 1';
  exception when others then
    null;
  end;
end
$$;

-- ---------------------------------------------------------------------------
-- P2-08a: a table that is created later in schema public has no privilege for
--          PUBLIC, for anon and for authenticated
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select exists (select 1
                   from pg_class c
                   join pg_namespace n on n.oid = c.relnamespace
                  where n.nspname = 'public'
                    and c.relname = 'p2_probe_table')
     and (select count(*)
            from pg_class c
            join pg_namespace n on n.oid = c.relnamespace
            join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a on true
           where n.nspname = 'public'
             and c.relname = 'p2_probe_table'
             and (a.grantee = 0
                  or a.grantee = (select oid from pg_roles where rolname = 'anon')
                  or a.grantee = (select oid from pg_roles where rolname = 'authenticated'))) = 0;$sql$,
  'P2-08a: a table that is created later in schema public has no privilege for PUBLIC, anon or authenticated');

-- ---------------------------------------------------------------------------
-- P2-08b: a function that is created later in schema public is not executable
--          by PUBLIC, by anon or by authenticated
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select exists (select 1
                   from pg_proc p
                   join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'public'
                    and p.proname = 'p2_probe_function')
     and (select count(*)
            from pg_proc p
            join pg_namespace n on n.oid = p.pronamespace
            join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
              on a.privilege_type = 'EXECUTE'
           where n.nspname = 'public'
             and p.proname = 'p2_probe_function'
             and (a.grantee = 0
                  or a.grantee = (select oid from pg_roles where rolname = 'anon')
                  or a.grantee = (select oid from pg_roles where rolname = 'authenticated'))) = 0;$sql$,
  'P2-08b: a function that is created later in schema public is not executable by PUBLIC, anon or authenticated');

-- ---------------------------------------------------------------------------
-- P2-08c: a table that is created later in schema private has no privilege
--          for PUBLIC, for anon and for authenticated
--
--          This one PASSES today: the schema private has no default
--          privileges for tables - it is the coverage of the rule that the fix
--          has to keep.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select exists (select 1
                   from pg_class c
                   join pg_namespace n on n.oid = c.relnamespace
                  where n.nspname = 'private'
                    and c.relname = 'p2_probe_table')
     and (select count(*)
            from pg_class c
            join pg_namespace n on n.oid = c.relnamespace
            join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a on true
           where n.nspname = 'private'
             and c.relname = 'p2_probe_table'
             and (a.grantee = 0
                  or a.grantee = (select oid from pg_roles where rolname = 'anon')
                  or a.grantee = (select oid from pg_roles where rolname = 'authenticated'))) = 0;$sql$,
  'P2-08c: a table that is created later in schema private has no privilege for PUBLIC, anon or authenticated');

-- ---------------------------------------------------------------------------
-- P2-08d: a function that is created later in schema private is not
--          executable by PUBLIC, by anon or by authenticated
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select exists (select 1
                   from pg_proc p
                   join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'private'
                    and p.proname = 'p2_probe_function')
     and (select count(*)
            from pg_proc p
            join pg_namespace n on n.oid = p.pronamespace
            join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
              on a.privilege_type = 'EXECUTE'
           where n.nspname = 'private'
             and p.proname = 'p2_probe_function'
             and (a.grantee = 0
                  or a.grantee = (select oid from pg_roles where rolname = 'anon')
                  or a.grantee = (select oid from pg_roles where rolname = 'authenticated'))) = 0;$sql$,
  'P2-08d: a function that is created later in schema private is not executable by PUBLIC, anon or authenticated');

-- ===========================================================================
-- P2-09: the creator and the creation time are stamped by the server
--
-- `created_by` and `created_at` are filled in by the DEFAULT of the column,
-- and a default only fires when the client leaves the value out.  A client
-- that names somebody else as the creator - and a client that dates the row
-- in the past - writes both values straight into the row.
--
-- The rows of this section:
--   10000000-...-000000000091  the load with a spoofed creator and a spoofed
--                               creation time
--   20000000-...-000000000091  the leg of the GIT override
-- ===========================================================================

do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000003'); end $$;  -- operations

select tap.is_true($sql$
  do $$
  begin
    perform tap.p2_run('a0000000-0000-4000-8000-000000000003',
      format('insert into public.loads (id, kind, customer_id, load_value_zar, notes, created_by, created_at) values (%L, %L, %L, 1000.00, %L, %L, %L)',
             '10000000-0000-4000-8000-000000000091', 'LC',
             'c0000000-0000-4000-8000-000000000001', 't11 p2 09 loads',
             'a0000000-0000-4000-8000-000000000001', '2000-01-01 00:00:00+00'));
  end $$;

  select (select created_by from public.loads where id = '10000000-0000-4000-8000-000000000091') = 'a0000000-0000-4000-8000-000000000003'
     and (select created_at from public.loads where id = '10000000-0000-4000-8000-000000000091') >= now()
     and (select created_at from public.loads where id = '10000000-0000-4000-8000-000000000091') <  now() + interval '1 hour';$sql$,
  'P2-09a: the creator and the creation time of a load are stamped by the server');

-- ---------------------------------------------------------------------------
-- P2-09b: the same for a GIT override - only management may write one
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000004'); end $$;  -- management

select tap.is_true($sql$
  do $$
  begin
    perform tap.p2_run('a0000000-0000-4000-8000-000000000003',
      format('insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date) values (%L, %L, 1, %L, null, current_date + 10)',
             '20000000-0000-4000-8000-000000000091',
             '10000000-0000-4000-8000-000000000091',
             'b0000000-0000-4000-8000-000000000001'));

    perform tap.p2_run('a0000000-0000-4000-8000-000000000004',
      format('insert into public.git_overrides (leg_id, reason, created_by, created_at) values (%L, %L, %L, %L)',
             '20000000-0000-4000-8000-000000000091',
             'P2-09 a proper management override reason',
             'a0000000-0000-4000-8000-000000000001',
             '2000-01-01 00:00:00+00'));
  end $$;

  select (select created_by from public.git_overrides where leg_id = '20000000-0000-4000-8000-000000000091') = 'a0000000-0000-4000-8000-000000000004'
     and (select created_at from public.git_overrides where leg_id = '20000000-0000-4000-8000-000000000091') >= now()
     and (select created_at from public.git_overrides where leg_id = '20000000-0000-4000-8000-000000000091') <  now() + interval '1 hour';$sql$,
  'P2-09b: the creator and the creation time of a GIT override are stamped by the server');

-- ===========================================================================
-- P2-10: the audit trail may not be truncated
--
-- The append only trigger covers UPDATE and DELETE - TRUNCATE wipes the whole
-- trail in one statement and it is not even refused.
-- ===========================================================================

select tap.throws($sql$
  do $$
  declare
    v_err text;
  begin
    begin
      truncate public.audit_log;
    exception when others then
      v_err := regexp_replace(sqlerrm, '[\r\n]+', ' ', 'g');
    end;

    if v_err is null then
      raise exception 'FAILED: the audit trail was truncated without an error';
    end if;
    raise exception 'refused: %', v_err;
  end $$;$sql$,
  'refused',
  'P2-10: the audit trail may not be truncated');

-- ===========================================================================
-- P2-11: the status of a leg is one of the approved statuses
--
-- `legs.status` is free text apart from its default, so a leg may carry any
-- status at all.  The approved statuses mirror the lifecycle of the load:
-- planned, active, delivered, cancelled.  A later PR may widen the list - with
-- a new migration.
--
-- The rows of this section:
--   10000000-...-000000000101  the load of the status tests
--   20000000-...-000000000101  the leg of the status tests
-- ===========================================================================

do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000003'); end $$;  -- operations

select tap.lives($sql$
  insert into public.loads (id, kind, customer_id, load_value_zar, notes)
  values ('10000000-0000-4000-8000-000000000101', 'LC', 'c0000000-0000-4000-8000-000000000001',
          1000.00, 't11 p2 11 statuses');
  insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
  values ('20000000-0000-4000-8000-000000000101', '10000000-0000-4000-8000-000000000101', 1,
          'b0000000-0000-4000-8000-000000000001', null, current_date + 10);$sql$,
  'setup (P2-11): created the load and the leg of the status tests');

-- ---------------------------------------------------------------------------
-- P2-11a: a leg may not be inserted with a status that is not approved
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p2_run('a0000000-0000-4000-8000-000000000003',
      format('insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date, status) values (%L, %L, 2, %L, null, current_date + 10, %L)',
             '20000000-0000-4000-8000-000000000102',
             '10000000-0000-4000-8000-000000000101',
             'b0000000-0000-4000-8000-000000000001',
             'whatever'));

    select count(*) into v_n
      from public.legs
     where id = '20000000-0000-4000-8000-000000000102';

    if v_err is null then
      raise exception 'FAILED: the leg with the status ''whatever'' was inserted';
    end if;
    -- only the rule of the status may refuse the write
    if v_err not ilike '%check constraint%' then
      raise exception 'FAILED: the insert was turned down by another rule: %', v_err;
    end if;
    if v_n <> 0 then
      raise exception 'FAILED: the leg with the status ''whatever'' is there anyway';
    end if;
    raise exception 'refused: %', v_err;
  end $$;$sql$,
  'refused',
  'P2-11a: a leg may not be inserted with a status that is not approved');

-- ---------------------------------------------------------------------------
-- P2-11b: a leg may not be changed to a status that is not approved
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    v_err  text;
    v_stat text;
  begin
    v_err := tap.p2_run('a0000000-0000-4000-8000-000000000003',
      'update public.legs set status = ''whatever'' where id = ''20000000-0000-4000-8000-000000000101''');

    select status into v_stat
      from public.legs
     where id = '20000000-0000-4000-8000-000000000101';

    if v_err is null then
      raise exception 'FAILED: the status of the leg became % without an error', v_stat;
    end if;
    if v_stat = 'whatever' then
      raise exception 'FAILED: the status of the leg is ''whatever'' anyway';
    end if;
    raise exception 'refused: %', v_err;
  end $$;$sql$,
  'refused',
  'P2-11b: a leg may not be changed to a status that is not approved');

-- ---------------------------------------------------------------------------
-- P2-11c: every approved status is accepted
--
--          REVIEW ROUND 2 (must-fix N1 of Dennis): the status of a leg
--          belongs to the SERVER on the INSERT as well - a leg may not be
--          BORN 'delivered' or 'cancelled' (an application client may never
--          write the closed statuses of a leg, and the snapshot is taken by
--          the server at the close).  The two OPEN statuses are still
--          accepted and the two CLOSED ones are refused and are NOT stored -
--          the coverage of that refusal is P3R2-1a and P3R2-1c of the review
--          round 2.
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    -- the two OPEN statuses are accepted
    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date, status)
    values ('20000000-0000-4000-8000-000000000103', '10000000-0000-4000-8000-000000000101', 3,
            'b0000000-0000-4000-8000-000000000001', null, current_date + 10, 'planned'),
           ('20000000-0000-4000-8000-000000000104', '10000000-0000-4000-8000-000000000101', 4,
            'b0000000-0000-4000-8000-000000000001', null, current_date + 10, 'active');

    select count(*) into v_n
      from public.legs
     where id in ('20000000-0000-4000-8000-000000000103',
                  '20000000-0000-4000-8000-000000000104');
    if v_n <> 2 then
      raise exception 'FAILED: the two OPEN leg statuses were not accepted (% rows)', v_n;
    end if;

    -- a leg may not be BORN delivered
    v_err := tap.p2_run('a0000000-0000-4000-8000-000000000003',
      'insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date, status)
       values (''20000000-0000-4000-8000-000000000105'', ''10000000-0000-4000-8000-000000000101'', 5,
               ''b0000000-0000-4000-8000-000000000001'', null, current_date + 10, ''delivered'')');
    if v_err is null then
      raise exception 'FAILED: a leg was born delivered without an error';
    end if;

    -- a leg may not be BORN cancelled
    v_err := tap.p2_run('a0000000-0000-4000-8000-000000000003',
      'insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date, status)
       values (''20000000-0000-4000-8000-000000000106'', ''10000000-0000-4000-8000-000000000101'', 6,
               ''b0000000-0000-4000-8000-000000000001'', null, current_date + 10, ''cancelled'')');
    if v_err is null then
      raise exception 'FAILED: a leg was born cancelled without an error';
    end if;

    -- and neither of them is stored
    select count(*) into v_n
      from public.legs
     where id in ('20000000-0000-4000-8000-000000000105',
                   '20000000-0000-4000-8000-000000000106');
    if v_n <> 0 then
      raise exception 'FAILED: % leg(s) were born closed', v_n;
    end if;

    raise exception 'refused: %', v_err;
  end $$;$sql$,
  'refused',
  'P2-11c: the two OPEN leg statuses are accepted and a leg may not be BORN closed (N1)');

-- ===========================================================================
-- P2-13: the margin view runs with the rights of the caller
--
-- The view of the margins is a definer view: it reads the base tables with the
-- rights of its owner and it filters the rows with the role of the caller.
-- The fix sets security_invoker=true, so that the base table grants and the
-- RLS of the base tables apply to the reader of the view as well.
--
-- The margin tests of tests/03_money.sql keep running unchanged - they are
-- the proof that the change does not break the margins.
-- ===========================================================================

select tap.is_true($sql$
  select exists (select 1
                   from unnest(coalesce((select c.reloptions
                                          from pg_class c
                                         where c.oid = 'public.leg_margins'::regclass), '{}'::text[])) o
                  where o = 'security_invoker=true');$sql$,
  'P2-13: the margin view public.leg_margins is a security invoker view');

-- ===========================================================================
-- P2-14: the search path of the append only function is pinned
--
-- private.audit_log_append_only() has no `set search_path = ''`, so it runs
-- with the search path of the caller - a function of the schema private that
-- may be hijacked by a schema of the same name in the search path of a
-- client.
-- ===========================================================================

select tap.is_true($sql$
  select exists (select 1
                   from pg_proc p
                   join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'private'
                    and p.proname = 'audit_log_append_only')
     and exists (select 1
                   from pg_proc p
                   join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'private'
                    and p.proname = 'audit_log_append_only'
                    and exists (select 1
                                  from unnest(coalesce(p.proconfig, '{}'::text[])) c
                                 where c = 'search_path=""'));$sql$,
  'P2-14: private.audit_log_append_only() has its search path pinned to the empty one');

-- ===========================================================================
-- P2-15: the mutable tables of the schema private have RLS
--
-- private.loadcon_counters and private.approval_consumption_writes rely on
-- the grants of the schema private alone.  The fix enables the row level
-- security on both of them - with no policy, so that only the owner of the
-- tables (the database itself) reaches them.
--
-- The four positive controls of this section (the zero policies and the two
-- functional proofs) PASS today: they are the coverage of the rule that the
-- fix has to keep.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- P2-15a: the RLS of private.loadcon_counters is enabled
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select exists (select 1
                   from pg_class c
                   join pg_namespace n on n.oid = c.relnamespace
                  where n.nspname = 'private'
                    and c.relname = 'loadcon_counters'
                    and c.relrowsecurity);$sql$,
  'P2-15a: the row level security of private.loadcon_counters is enabled');

-- ---------------------------------------------------------------------------
-- P2-15b: the RLS of private.approval_consumption_writes is enabled
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select exists (select 1
                   from pg_class c
                   join pg_namespace n on n.oid = c.relnamespace
                  where n.nspname = 'private'
                    and c.relname = 'approval_consumption_writes'
                    and c.relrowsecurity);$sql$,
  'P2-15b: the row level security of private.approval_consumption_writes is enabled');

-- ---------------------------------------------------------------------------
-- P2-15c: private.loadcon_counters has no policy
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select exists (select 1
                   from pg_class c
                   join pg_namespace n on n.oid = c.relnamespace
                  where n.nspname = 'private'
                    and c.relname = 'loadcon_counters')
     and (select count(*)
            from pg_policy p
            join pg_class c on c.oid = p.polrelid
            join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'private'
             and c.relname = 'loadcon_counters') = 0;$sql$,
  'P2-15c: private.loadcon_counters has no policy (only the owner reaches it)');

-- ---------------------------------------------------------------------------
-- P2-15d: private.approval_consumption_writes has no policy
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select exists (select 1
                   from pg_class c
                   join pg_namespace n on n.oid = c.relnamespace
                  where n.nspname = 'private'
                    and c.relname = 'approval_consumption_writes')
     and (select count(*)
            from pg_policy p
            join pg_class c on c.oid = p.polrelid
            join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'private'
             and c.relname = 'approval_consumption_writes') = 0;$sql$,
  'P2-15d: private.approval_consumption_writes has no policy (only the owner reaches it)');

-- ---------------------------------------------------------------------------
-- P2-15e: the loadcon is still issued and the counter is still updated
--
--          PASSES today: it is the functional proof that the fix may not
--          break.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  begin
    perform tap.p2_run('a0000000-0000-4000-8000-000000000003',
      'insert into public.loads (id, kind, customer_id, load_value_zar, notes) values (''10000000-0000-4000-8000-000000000151'', ''LC'', ''c0000000-0000-4000-8000-000000000001'', 1000.00, ''t11 p2 15 loadcon'')');
  end $$;

  select exists (select 1 from public.loads
                  where id = '10000000-0000-4000-8000-000000000151'
                    and loadcon is not null)
     and exists (select 1 from private.loadcon_counters
                  where yymm = private.loadcon_yymm(now())
                    and last_no >= 1);$sql$,
  'P2-15e: the loadcon is still issued and the counter of the month is still updated');

-- ---------------------------------------------------------------------------
-- P2-15f: the consumption of an approval request still works and the marker
--          of the write is still cleaned up
--
--          PASSES today: it is the functional proof that the fix may not
--          break.
--
-- The rows of this section:
--   d5000000-...-000000000001  the transporter of the approval
--   d5000000-...-000000000002  the approval request of the transporter
-- ---------------------------------------------------------------------------

do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000004'); end $$;  -- management 1

select tap.lives($sql$
  insert into public.transporters (id, name)
  values ('d5000000-0000-4000-8000-000000000001', 'P2-15 Transporter');
  insert into public.approval_requests (id, operation, target_id)
  values ('d5000000-0000-4000-8000-000000000002', 'transporter_approval',
          'd5000000-0000-4000-8000-000000000001');$sql$,
  'setup (P2-15): management user 1 raised the transporter and the approval request');

do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000005'); end $$;  -- management 2

select tap.is_true($sql$
  do $$
  begin
    -- management user 2 decides the request and approves the transporter - the
    -- final step consumes the request
    perform tap.p2_run('a0000000-0000-4000-8000-000000000005',
      'update public.approval_requests set status = ''approved'' where id = ''d5000000-0000-4000-8000-000000000002''');

    perform tap.p2_run('a0000000-0000-4000-8000-000000000005',
      'update public.transporters set status = ''approved'' where id = ''d5000000-0000-4000-8000-000000000001''');
  end $$;

  select (select consumed_at from public.approval_requests where id = 'd5000000-0000-4000-8000-000000000002') is not null
     and (select consumed_by from public.approval_requests where id = 'd5000000-0000-4000-8000-000000000002') = 'a0000000-0000-4000-8000-000000000005'
     and (select count(*) from private.approval_consumption_writes) = 0;$sql$,
  'P2-15f: the consumption of an approval request still works and its marker is cleaned up');

rollback;
