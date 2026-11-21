-- plan: 44
-- tests/05_approvals_hermes.sql
--
-- Approval requests (who may ask, who may decide) and the Hermes blocks.
--
-- Users (tests/seed.sql):
--   a0000000-0000-4000-8000-000000000001  finance
--   a0000000-0000-4000-8000-000000000002  administration
--   a0000000-0000-4000-8000-000000000003  operations
--   a0000000-0000-4000-8000-000000000004  management (user 1 - raises the requests)
--   a0000000-0000-4000-8000-000000000005  management (user 2 - decides them)
--   a0000000-0000-4000-8000-000000000006  hermes
--   a0000000-0000-4000-8000-000000000007  customer (future)
--   a0000000-0000-4000-8000-000000000008  transporter (future)
--   a0000000-0000-4000-8000-000000000009  no app_users row
--
-- Approval requests raised by management user 1 in the setup step:
--   d0000000-0000-4000-8000-000000000001  transporter_approval          -> transporter A
--   d0000000-0000-4000-8000-000000000002  transporter_approval          -> transporter A
--   d0000000-0000-4000-8000-000000000003  transporter_approval          -> transporter A
--   d0000000-0000-4000-8000-000000000004  transporter_approval          -> transporter B
--   d0000000-0000-4000-8000-000000000005  payment_schedule_confirmation -> transporter B
--
-- Rows this file works with (created in the setup step):
--   e1000000-0000-4000-8000-000000000001  Test Approval Transporter A
--   e1000000-0000-4000-8000-000000000002  Test Approval Transporter B
--   e2000000-0000-4000-8000-000000000001  a draft LC load
--   e3000000-0000-4000-8000-000000000001  a leg of that load (with money on it)
--
-- House rules for this file:
--   * every statement that touches an application table runs INSIDE a helper,
--     so a missing table prints "not ok" instead of aborting the transaction;
--   * the role is switched with a DO block + perform tap.login(...), which keeps
--     the output free of extra result lines;
--   * where the brief demands the database to REFUSE a write, the refusal is
--     checked on the state of the row: the write may be rejected with an error
--     (an RLS violation, a missing grant or an explicit trigger) or it may be
--     ignored silently - in both cases the row must not change.  The wrapper
--     raises "hermes refused" / "approval refused" when the write was blocked
--     and something else when it went through, and the error pattern then
--     decides ok / not ok.

begin;
\ir helpers.sql
\ir seed.sql

-- ---------------------------------------------------------------------------
-- setup: the rows this file works with
-- ---------------------------------------------------------------------------
select tap.lives($sql$
  insert into public.app_users (user_id, role, active)
  values ('a0000000-0000-4000-8000-000000000001', 'finance', true),
         ('a0000000-0000-4000-8000-000000000002', 'administration', true),
         ('a0000000-0000-4000-8000-000000000003', 'operations', true),
         ('a0000000-0000-4000-8000-000000000004', 'management', true),
         ('a0000000-0000-4000-8000-000000000005', 'management', true),
         ('a0000000-0000-4000-8000-000000000006', 'hermes', true)
  on conflict (user_id) do nothing;
  insert into public.customers (id, name, sage_code, sage_name)
  values ('c0000000-0000-4000-8000-000000000001', 'Test Customer A', 'CUST-001', 'Test Customer A')
  on conflict (id) do nothing;
  insert into public.transporters (id, name, sage_code, sage_name, status)
  values ('e1000000-0000-4000-8000-000000000001', 'Test Approval Transporter A', 'TR-A-01', 'Test Approval Transporter A', 'draft'),
         ('e1000000-0000-4000-8000-000000000002', 'Test Approval Transporter B', 'TR-B-01', 'Test Approval Transporter B', 'draft')
  on conflict (id) do nothing;
  insert into public.loads (id, kind, status, customer_id, load_value_zar, notes, created_by)
  values ('e2000000-0000-4000-8000-000000000001', 'LC', 'draft', 'c0000000-0000-4000-8000-000000000001',
          50000.00, 't05 hermes load', 'a0000000-0000-4000-8000-000000000003')
  on conflict (id) do nothing;
  insert into public.legs (id, load_id, seq, status)
  values ('e3000000-0000-4000-8000-000000000001', 'e2000000-0000-4000-8000-000000000001', 1, 'planned')
  on conflict (id) do nothing;
  insert into public.leg_financials
    (leg_id, customer_rate_share, customer_currency, transporter_cost, cost_currency,
     usd_zar_rate, rate_date, rate_source, entered_by)
  values ('e3000000-0000-4000-8000-000000000001', 1000.00, 'USD', 500.00, 'ZAR',
          18.000000, current_date - 7, 'test', 'a0000000-0000-4000-8000-000000000001')
  on conflict (leg_id) do nothing;
$sql$, 'setup: created the app_users, transporter, load, leg and money row this file works with');

-- ---------------------------------------------------------------------------
-- setup: management user 1 raises every request the other roles act on
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000004'); end $$;

select tap.lives($sql$
  insert into public.approval_requests (id, operation, target_id)
  values ('d0000000-0000-4000-8000-000000000001', 'transporter_approval', 'e1000000-0000-4000-8000-000000000001'),
         ('d0000000-0000-4000-8000-000000000002', 'transporter_approval', 'e1000000-0000-4000-8000-000000000001'),
         ('d0000000-0000-4000-8000-000000000003', 'transporter_approval', 'e1000000-0000-4000-8000-000000000001'),
         ('d0000000-0000-4000-8000-000000000004', 'transporter_approval', 'e1000000-0000-4000-8000-000000000002'),
         ('d0000000-0000-4000-8000-000000000005', 'payment_schedule_confirmation', 'e1000000-0000-4000-8000-000000000002');
$sql$, 'setup: management user 1 raised the five approval requests');

-- ---------------------------------------------------------------------------
-- 1. the requester may not approve their own request
--    (decided_by = requested_by is refused by the CHECK / trigger)
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  update public.approval_requests
     set status = 'approved', decided_by = auth.uid(), decided_at = now()
   where id = 'd0000000-0000-4000-8000-000000000001'
     and requested_by = auth.uid();$sql$,
  'self|own|requester|requested_by|decided_by|check constraint|approval|approve|row-level security|permission denied',
  'the requester cannot approve their own approval request');

-- ---------------------------------------------------------------------------
-- 2. hermes may never decide a request
--    (the request belongs to management, so the row is looked at as postgres)
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000006'); end $$;

select tap.throws($sql$
  do $$
  declare
    v_err    text;
    v_status text;
  begin
    begin
      update public.approval_requests
         set status = 'approved', decided_by = auth.uid(), decided_at = now()
       where id = 'd0000000-0000-4000-8000-000000000002';
    exception when others then
      v_err := sqlerrm;
    end;
    perform set_config('role', 'none', true);
    select status into v_status from public.approval_requests
     where id = 'd0000000-0000-4000-8000-000000000002';
    perform set_config('role', 'authenticated', true);
    if v_status is null then
      raise exception 'the approval request does not exist';
    end if;
    if v_status = 'approved' then
      raise exception 'the request was decided anyway';
    end if;
    raise exception 'hermes refused: %', coalesce(v_err, 'the update was ignored');
  end $$;$sql$,
  'hermes',
  'hermes cannot decide an approval request');

-- ---------------------------------------------------------------------------
-- 3. administration may not approve a transporter_approval request
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000002'); end $$;

select tap.throws($sql$
  do $$
  declare
    v_err    text;
    v_status text;
  begin
    begin
      update public.approval_requests
         set status = 'approved', decided_by = auth.uid(), decided_at = now()
       where id = 'd0000000-0000-4000-8000-000000000003';
    exception when others then
      v_err := sqlerrm;
    end;
    select status into v_status from public.approval_requests
     where id = 'd0000000-0000-4000-8000-000000000003';
    if v_status = 'approved' then
      raise exception 'administration managed to approve the request';
    end if;
    raise exception 'approval refused: %', coalesce(v_err, 'the update was ignored');
  end $$;$sql$,
  'approval refused',
  'administration cannot approve a transporter_approval request');

-- ---------------------------------------------------------------------------
-- 4. a DIFFERENT management user may approve the request
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000005'); end $$;

select tap.is_count($sql$
  update public.approval_requests
     set status = 'approved', decided_by = auth.uid(), decided_at = now()
   where id = 'd0000000-0000-4000-8000-000000000004'
  returning 1;$sql$,
  1,
  'management (a different management user) can approve a transporter_approval request');

-- ---------------------------------------------------------------------------
-- 5. with that approved request the transporter may be approved
-- ---------------------------------------------------------------------------
select tap.is_count($sql$
  update public.transporters
     set status = 'approved', approved_by = auth.uid(), approved_at = now()
   where id = 'e1000000-0000-4000-8000-000000000002'
  returning 1;$sql$,
  1,
  'management can set the transporter to approved once its request is approved');

-- ---------------------------------------------------------------------------
-- 6. a transporter may not become approved without an approved request
--    (transporter A has requests, but none of them is approved)
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  update public.transporters
     set status = 'approved', approved_by = auth.uid(), approved_at = now()
   where id = 'e1000000-0000-4000-8000-000000000001';$sql$,
  'approval|approve|row-level security|permission denied',
  'a transporter cannot become approved without an approved transporter_approval request');

-- ---------------------------------------------------------------------------
-- 7. hermes may not set the transporter status to approved
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000006'); end $$;

select tap.throws($sql$
  do $$
  declare
    v_err    text;
    v_status text;
  begin
    begin
      update public.transporters
         set status = 'approved', approved_by = auth.uid(), approved_at = now()
       where id = 'e1000000-0000-4000-8000-000000000001';
    exception when others then
      v_err := sqlerrm;
    end;
    select status into v_status from public.transporters
     where id = 'e1000000-0000-4000-8000-000000000001';
    if v_status = 'approved' then
      raise exception 'the transporter was approved anyway';
    end if;
    raise exception 'hermes refused: %', coalesce(v_err, 'the update was ignored');
  end $$;$sql$,
  'hermes',
  'hermes cannot set the transporter status to approved');

-- ---------------------------------------------------------------------------
-- 8. hermes may not decide a payment_schedule_confirmation request
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    v_err    text;
    v_status text;
  begin
    begin
      update public.approval_requests
         set status = 'approved', decided_by = auth.uid(), decided_at = now()
       where id = 'd0000000-0000-4000-8000-000000000005';
    exception when others then
      v_err := sqlerrm;
    end;
    perform set_config('role', 'none', true);
    select status into v_status from public.approval_requests
     where id = 'd0000000-0000-4000-8000-000000000005';
    perform set_config('role', 'authenticated', true);
    if v_status is null then
      raise exception 'the approval request does not exist';
    end if;
    if v_status = 'approved' then
      raise exception 'the request was decided anyway';
    end if;
    raise exception 'hermes refused: %', coalesce(v_err, 'the update was ignored');
  end $$;$sql$,
  'hermes',
  'hermes cannot decide a payment_schedule_confirmation request');

-- ---------------------------------------------------------------------------
-- 9. only finance or management may decide a payment_schedule_confirmation
--    request - operations may not
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000003'); end $$;

select tap.throws($sql$
  do $$
  declare
    v_err    text;
    v_status text;
  begin
    begin
      update public.approval_requests
         set status = 'approved', decided_by = auth.uid(), decided_at = now()
       where id = 'd0000000-0000-4000-8000-000000000005';
    exception when others then
      v_err := sqlerrm;
    end;
    select status into v_status from public.approval_requests
     where id = 'd0000000-0000-4000-8000-000000000005';
    if v_status = 'approved' then
      raise exception 'operations managed to decide the request';
    end if;
    raise exception 'approval refused: %', coalesce(v_err, 'the update was ignored');
  end $$;$sql$,
  'approval refused',
  'operations cannot decide a payment_schedule_confirmation request');

-- ---------------------------------------------------------------------------
-- 10. finance may decide the payment_schedule_confirmation request
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000001'); end $$;

select tap.is_count($sql$
  update public.approval_requests
     set status = 'approved', decided_by = auth.uid(), decided_at = now()
   where id = 'd0000000-0000-4000-8000-000000000005'
  returning 1;$sql$,
  1,
  'finance can decide a payment_schedule_confirmation request');

-- ---------------------------------------------------------------------------
-- 11. the payment schedule may not be confirmed without an approved request
--     (transporter A has no approved payment_schedule_confirmation request)
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    v_err text;
    v_by  uuid;
  begin
    begin
      update public.transporters
         set payment_schedule_confirmed_by = auth.uid(),
             payment_schedule_confirmed_at = now()
       where id = 'e1000000-0000-4000-8000-000000000001';
    exception when others then
      v_err := sqlerrm;
    end;
    select payment_schedule_confirmed_by into v_by from public.transporters
     where id = 'e1000000-0000-4000-8000-000000000001';
    if v_by = auth.uid() then
      raise exception 'the payment schedule was confirmed anyway';
    end if;
    raise exception 'approval refused: %', coalesce(v_err, 'the update was ignored');
  end $$;$sql$,
  'approval refused',
  'finance cannot confirm the payment schedule without an approved payment_schedule_confirmation request');

-- ---------------------------------------------------------------------------
-- 12. with the approved request the payment schedule may be confirmed
-- ---------------------------------------------------------------------------
select tap.is_count($sql$
  update public.transporters
     set payment_schedule_confirmed_by = auth.uid(),
         payment_schedule_confirmed_at = now()
   where id = 'e1000000-0000-4000-8000-000000000002'
  returning 1;$sql$,
  1,
  'finance can confirm the payment schedule when an approved payment_schedule_confirmation request exists');

-- ---------------------------------------------------------------------------
-- 13. hermes may not confirm the payment schedule
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000006'); end $$;

select tap.throws($sql$
  do $$
  declare
    v_err    text;
    v_by     uuid;
  begin
    begin
      update public.transporters
         set payment_schedule_confirmed_by = auth.uid(),
             payment_schedule_confirmed_at = now()
       where id = 'e1000000-0000-4000-8000-000000000002';
    exception when others then
      v_err := sqlerrm;
    end;
    select payment_schedule_confirmed_by into v_by from public.transporters
     where id = 'e1000000-0000-4000-8000-000000000002';
    if v_by = 'a0000000-0000-4000-8000-000000000006' then
      raise exception 'the payment schedule was confirmed anyway';
    end if;
    raise exception 'hermes refused: %', coalesce(v_err, 'the update was ignored');
  end $$;$sql$,
  'hermes',
  'hermes cannot confirm the payment schedule');

-- ---------------------------------------------------------------------------
-- 14. hermes MAY create an approval request, and requested_by is forced to
--     auth.uid()
-- ---------------------------------------------------------------------------
select tap.is_count($sql$
  with i as (
    insert into public.approval_requests (id, operation, target_id)
    values ('d0000000-0000-4000-8000-000000000006', 'transporter_approval', 'e1000000-0000-4000-8000-000000000001')
    returning requested_by
  )
  select count(*) from i where requested_by = 'a0000000-0000-4000-8000-000000000006';$sql$,
  1,
  'hermes can create an approval request and requested_by is forced to auth.uid()');

-- ---------------------------------------------------------------------------
-- 15. hermes may not change loads
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    v_err  text;
    v_notes text;
  begin
    begin
      update public.loads
         set notes = 'hermes was here'
       where id = 'e2000000-0000-4000-8000-000000000001';
    exception when others then
      v_err := sqlerrm;
    end;
    select notes into v_notes from public.loads
     where id = 'e2000000-0000-4000-8000-000000000001';
    if v_notes is distinct from 't05 hermes load' then
      raise exception 'the load was changed anyway';
    end if;
    raise exception 'hermes refused: %', coalesce(v_err, 'the update was ignored');
  end $$;$sql$,
  'hermes',
  'hermes cannot update loads');

-- ---------------------------------------------------------------------------
-- 16. hermes may not change legs (assignments)
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    v_err          text;
    v_transporter  uuid;
  begin
    begin
      update public.legs
         set transporter_id = 'e1000000-0000-4000-8000-000000000001',
             vehicle_id = 'e3000000-0000-4000-8000-000000000001'
       where id = 'e3000000-0000-4000-8000-000000000001';
    exception when others then
      v_err := sqlerrm;
    end;
    select transporter_id into v_transporter from public.legs
     where id = 'e3000000-0000-4000-8000-000000000001';
    if v_transporter is not null then
      raise exception 'the leg was assigned anyway';
    end if;
    raise exception 'hermes refused: %', coalesce(v_err, 'the update was ignored');
  end $$;$sql$,
  'hermes',
  'hermes cannot update legs (assignments)');

-- ---------------------------------------------------------------------------
-- 17. hermes may not set the loadcon
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    v_err     text;
    v_loadcon text;
  begin
    begin
      update public.loads
         set loadcon = 'LC-2699-9999'
       where id = 'e2000000-0000-4000-8000-000000000001';
    exception when others then
      v_err := sqlerrm;
    end;
    select loadcon into v_loadcon from public.loads
     where id = 'e2000000-0000-4000-8000-000000000001';
    if v_loadcon = 'LC-2699-9999' then
      raise exception 'the loadcon was set anyway';
    end if;
    raise exception 'hermes refused: %', coalesce(v_err, 'the update was ignored');
  end $$;$sql$,
  'hermes',
  'hermes cannot set the loadcon');

-- ---------------------------------------------------------------------------
-- 18. hermes may not read leg_financials
-- ---------------------------------------------------------------------------
select tap.is_count($sql$select count(*) from public.leg_financials;$sql$,
  0,
  'hermes cannot read leg_financials');

-- ---------------------------------------------------------------------------
-- 19. hermes may not read the leg_margins view
-- ---------------------------------------------------------------------------
select tap.is_count($sql$select count(*) from public.leg_margins;$sql$,
  0,
  'hermes cannot read the leg_margins view');

-- ===========================================================================
-- PR1 REVIEW ROUND 1 (Dennis, 8 must-fixes) - the FAILING tests
--
-- Every R1-* assertion below FAILS on the schema of commit 21c54c1.  They are
-- the failing tests that the fix of the must-fixes has to make pass.
--
-- The rows of this section (created by the setup below):
--   e1000000-...-000000000010  Test R1 Transporter A  (draft)
--   e1000000-...-000000000011  Test R1 Transporter B  (draft)
--   e1000000-...-000000000012  the transporter of the forged insert (R1-2)
--   e1000000-...-000000000013  Test R1 Transporter C  (confirmed schedule)
--   e1000000-...-000000000014  the transporter of the second forged insert
--   d0000000-...-000000000010  transporter_approval          -> ...010
--   d0000000-...-000000000011  transporter_approval          -> ...010
--   d0000000-...-000000000012  transporter_approval          -> ...011
--   d0000000-...-000000000013  transporter_approval          -> ...011
--   d0000000-...-000000000014  payment_schedule_confirmation -> ...011
--   d0000000-...-000000000015  payment_schedule_confirmation -> ...013
--
-- The requests are raised by management user 1 (...004), the decisions are
-- made by management user 2 (...005) and by finance (...001).
--
-- House rules of this section:
--   * a write that has to be REFUSED is checked on the state of the row: the
--     write may be rejected with an error or it may be ignored silently - in
--     both cases the row must not change.  The wrapper raises "approval
--     refused" when the write was blocked and something else when it went
--     through, and the error pattern then decides ok / not ok;
--   * a field that has to be FORCED to the real user is checked on the value
--     that is stored - the wrapper raises "approval fields forced" when the
--     value is the right one.
-- ===========================================================================

do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000004'); end $$;  -- management 1

select tap.lives($sql$
  insert into public.transporters (id, name, sage_code, sage_name, status)
  values ('e1000000-0000-4000-8000-000000000010', 'Test R1 Transporter A', 'TR-R1-01', 'Test R1 Transporter A', 'draft'),
         ('e1000000-0000-4000-8000-000000000011', 'Test R1 Transporter B', 'TR-R1-02', 'Test R1 Transporter B', 'draft'),
         ('e1000000-0000-4000-8000-000000000013', 'Test R1 Transporter C', 'TR-R1-03', 'Test R1 Transporter C', 'draft')
  on conflict (id) do nothing;

  insert into public.approval_requests (id, operation, target_id)
  values ('d0000000-0000-4000-8000-000000000010', 'transporter_approval', 'e1000000-0000-4000-8000-000000000010'),
         ('d0000000-0000-4000-8000-000000000011', 'transporter_approval', 'e1000000-0000-4000-8000-000000000010'),
         ('d0000000-0000-4000-8000-000000000012', 'transporter_approval', 'e1000000-0000-4000-8000-000000000011'),
         ('d0000000-0000-4000-8000-000000000013', 'transporter_approval', 'e1000000-0000-4000-8000-000000000011'),
         ('d0000000-0000-4000-8000-000000000014', 'payment_schedule_confirmation', 'e1000000-0000-4000-8000-000000000011'),
         ('d0000000-0000-4000-8000-000000000015', 'payment_schedule_confirmation', 'e1000000-0000-4000-8000-000000000013')
  on conflict (id) do nothing;$sql$,
  'setup (R1): created the transporters and the approval requests of the review tests');

-- ---------------------------------------------------------------------------
-- R1-1: management user 1 may not decide its own request - moving requested_by
--       to management user 2 in the SAME update must not approve the request
--       (the requester, the target and the operation are fixed at the insert)
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    v_err    text;
    v_by     uuid;
    v_status text;
  begin
    begin
      update public.approval_requests
         set requested_by = 'a0000000-0000-4000-8000-000000000005',
             status = 'approved'
       where id = 'd0000000-0000-4000-8000-000000000010';
    exception when others then
      v_err := sqlerrm;
    end;

    select requested_by, status into v_by, v_status
      from public.approval_requests
     where id = 'd0000000-0000-4000-8000-000000000010';

    if v_status = 'approved'
       or v_by is distinct from 'a0000000-0000-4000-8000-000000000004' then
      raise exception 'the request was decided anyway (requested_by=%, status=%)', v_by, v_status;
    end if;

    raise exception 'approval refused: %', coalesce(v_err, 'the update was ignored');
  end $$;$sql$,
  'approval refused',
  'R1-1: management user 1 cannot approve its own request by moving requested_by to another management user');

-- ---------------------------------------------------------------------------
-- R1-1: the target of an approved request may not be changed - an approval
--       may not be moved onto another transporter and be used again
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000005'); end $$;  -- management 2

select tap.throws($sql$
  do $$
  declare
    v_err   text;
    v_target uuid;
  begin
    -- setup: management user 2 approves the request
    update public.approval_requests
       set status = 'approved'
     where id = 'd0000000-0000-4000-8000-000000000011';

    begin
      update public.approval_requests
         set target_id = 'e1000000-0000-4000-8000-000000000011'
       where id = 'd0000000-0000-4000-8000-000000000011';
    exception when others then
      v_err := sqlerrm;
    end;

    select target_id into v_target
      from public.approval_requests
     where id = 'd0000000-0000-4000-8000-000000000011';

    if v_target is distinct from 'e1000000-0000-4000-8000-000000000010' then
      raise exception 'the target of the approved request was changed anyway (target_id=%)', v_target;
    end if;

    raise exception 'approval refused: %', coalesce(v_err, 'the update was ignored');
  end $$;$sql$,
  'approval refused',
  'R1-1: the target of an approved request may not be changed');

-- ---------------------------------------------------------------------------
-- R1-1: the operation of an approved request may not be changed
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    v_err      text;
    v_operation text;
  begin
    -- setup: management user 2 approves the request
    update public.approval_requests
       set status = 'approved'
     where id = 'd0000000-0000-4000-8000-000000000012';

    begin
      update public.approval_requests
         set operation = 'payment_schedule_confirmation'
       where id = 'd0000000-0000-4000-8000-000000000012';
    exception when others then
      v_err := sqlerrm;
    end;

    select operation into v_operation
      from public.approval_requests
     where id = 'd0000000-0000-4000-8000-000000000012';

    if v_operation is distinct from 'transporter_approval' then
      raise exception 'the operation of the approved request was changed anyway (operation=%)', v_operation;
    end if;

    raise exception 'approval refused: %', coalesce(v_err, 'the update was ignored');
  end $$;$sql$,
  'approval refused',
  'R1-1: the operation of an approved request may not be changed');

-- ---------------------------------------------------------------------------
-- R1-1: decided_by and decided_at belong to the decision branch - the client
--       may not write them, and the decision branch takes them from auth.uid()
--       and now()
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    v_err text;
    v_by  uuid;
    v_at  timestamptz;
    v_ok  boolean;
  begin
    -- the client may not write the decision fields of a pending request
    begin
      update public.approval_requests
         set decided_by = 'a0000000-0000-4000-8000-000000000002',
             decided_at = now()
       where id = 'd0000000-0000-4000-8000-000000000013';
    exception when others then
      v_err := sqlerrm;
    end;

    select decided_by, decided_at into v_by, v_at
      from public.approval_requests
     where id = 'd0000000-0000-4000-8000-000000000013';

    if v_by is not null or v_at is not null then
      raise exception 'the client wrote the decision fields (decided_by=%, decided_at=%)', v_by, v_at;
    end if;

    -- the decision branch takes the decision from auth.uid() and now()
    v_ok := true;
    begin
      update public.approval_requests
         set status = 'approved',
             decided_by = 'a0000000-0000-4000-8000-000000000002',
             decided_at = now()
       where id = 'd0000000-0000-4000-8000-000000000013';
    exception when others then
      v_err := coalesce(v_err, '') || ' ' || sqlerrm;
      v_ok := false;
    end;

    if v_ok then
      select decided_by, decided_at into v_by, v_at
        from public.approval_requests
       where id = 'd0000000-0000-4000-8000-000000000013';

      if v_by is distinct from auth.uid() or v_at is null then
        raise exception 'the decision fields were not taken from the deciding user (decided_by=%, decided_at=%)',
          v_by, v_at;
      end if;
    end if;

    raise exception 'approval refused: %', coalesce(v_err, 'the decision fields belong to the decision branch');
  end $$;$sql$,
  'approval refused',
  'R1-1: decided_by and decided_at belong to the decision branch and may not be written by the client');

-- ---------------------------------------------------------------------------
-- R1-2: a transporter may not be inserted as approved - without an approval
--       request there is no approval, whatever the client sends
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000002'); end $$;  -- administration

select tap.throws($sql$
  do $$
  declare
    v_err    text;
    v_status text;
    v_by     uuid;
    v_cby    uuid;
  begin
    begin
      insert into public.transporters
        (id, name, sage_code, sage_name, status, approved_by, approved_at,
         payment_schedule_confirmed_by, payment_schedule_confirmed_at)
      values ('e1000000-0000-4000-8000-000000000012', 'Test R1 Forged Transporter', 'TR-R1-04',
              'Test R1 Forged Transporter', 'approved',
              'a0000000-0000-4000-8000-000000000004', now(),
              'a0000000-0000-4000-8000-000000000001', now());
    exception when others then
      v_err := sqlerrm;
    end;

    select status, approved_by, payment_schedule_confirmed_by
      into v_status, v_by, v_cby
      from public.transporters
     where id = 'e1000000-0000-4000-8000-000000000012';

    if v_status = 'approved' or v_by is not null or v_cby is not null then
      raise exception 'the transporter was inserted with the forged approval (status=%, approved_by=%, confirmed_by=%)',
        v_status, v_by, v_cby;
    end if;

    raise exception 'approval refused: %', coalesce(v_err, 'the insert was downgraded to a draft');
  end $$;$sql$,
  'approval refused',
  'R1-2: a transporter may not be inserted as approved without an approval request');

-- ---------------------------------------------------------------------------
-- R1-2: the approval fields of a transporter may not be forged on the insert
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    v_err text;
    v_by  uuid;
    v_cby uuid;
    v_cat timestamptz;
  begin
    begin
      insert into public.transporters
        (id, name, sage_code, sage_name, status, approved_by, approved_at,
         payment_schedule_confirmed_by, payment_schedule_confirmed_at)
      values ('e1000000-0000-4000-8000-000000000014', 'Test R1 Forged Transporter D', 'TR-R1-05',
              'Test R1 Forged Transporter D', 'draft',
              'a0000000-0000-4000-8000-000000000004', now(),
              'a0000000-0000-4000-8000-000000000001', now());
    exception when others then
      v_err := sqlerrm;
    end;

    select approved_by, payment_schedule_confirmed_by, payment_schedule_confirmed_at
      into v_by, v_cby, v_cat
      from public.transporters
     where id = 'e1000000-0000-4000-8000-000000000014';

    if v_by is not null or v_cby is not null or v_cat is not null then
      raise exception 'the approval fields were forged on the insert (approved_by=%, confirmed_by=%, confirmed_at=%)',
        v_by, v_cby, v_cat;
    end if;

    raise exception 'approval refused: %', coalesce(v_err, 'the forged fields were cleared');
  end $$;$sql$,
  'approval refused',
  'R1-2: the approval fields of a transporter may not be forged on the insert');

-- ---------------------------------------------------------------------------
-- R1-2: the confirmer of a payment schedule is the user that confirmed it -
--       the client may not name somebody else
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000001'); end $$;  -- finance

select tap.throws($sql$
  do $$
  declare
    v_err text;
    v_by  uuid;
  begin
    -- setup: finance decides the payment_schedule_confirmation request
    update public.approval_requests
       set status = 'approved'
     where id = 'd0000000-0000-4000-8000-000000000014';

    begin
      update public.transporters
         set payment_schedule_confirmed_by = 'a0000000-0000-4000-8000-000000000005',
             payment_schedule_confirmed_at = now()
       where id = 'e1000000-0000-4000-8000-000000000011';
    exception when others then
      v_err := sqlerrm;
    end;

    select payment_schedule_confirmed_by into v_by
      from public.transporters
     where id = 'e1000000-0000-4000-8000-000000000011';

    if v_err is null and v_by is distinct from auth.uid() then
      raise exception 'the client chose the confirmer (payment_schedule_confirmed_by=%)', v_by;
    end if;

    raise exception 'approval fields forced: %', coalesce(v_err, 'the confirmer is the user that confirmed');
  end $$;$sql$,
  'approval fields forced',
  'R1-2: payment_schedule_confirmed_by is forced to the user that confirms the payment schedule');

-- ---------------------------------------------------------------------------
-- R1-2: a changed payment schedule clears the confirmation - the confirmation
--       belongs to the payment schedule that was confirmed
--
--       In the business administration (or management) SETS the payment schedule
--       and finance only CONFIRMS it, so the change of the schedule below runs
--       as administration - the confirmation setup stays finance.
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    v_err text;
    v_by  uuid;
    v_at  timestamptz;
  begin
    -- setup: finance decides the request and confirms the payment schedule
    update public.approval_requests
       set status = 'approved'
     where id = 'd0000000-0000-4000-8000-000000000015';

    update public.transporters
       set payment_schedule_confirmed_by = auth.uid(),
           payment_schedule_confirmed_at = now()
     where id = 'e1000000-0000-4000-8000-000000000013';

    -- the schedule itself is changed by administration, not by finance
    perform tap.logout();
    perform tap.login('a0000000-0000-4000-8000-000000000002');

    begin
      update public.transporters
         set payment_schedule = 'Net 30 days from the delivery date'
       where id = 'e1000000-0000-4000-8000-000000000013';
    exception when others then
      v_err := sqlerrm;
    end;

    -- back to finance
    perform tap.logout();
    perform tap.login('a0000000-0000-4000-8000-000000000001');

    select payment_schedule_confirmed_by, payment_schedule_confirmed_at
      into v_by, v_at
      from public.transporters
     where id = 'e1000000-0000-4000-8000-000000000013';

    if v_by is not null or v_at is not null then
      raise exception 'the confirmation stayed in place (confirmed_by=%, confirmed_at=%)', v_by, v_at;
    end if;

    raise exception 'approval refused: %', coalesce(v_err, 'the update was ignored');
  end $$;$sql$,
  'approval refused',
  'R1-2: a changed payment schedule clears the confirmation of the payment schedule');

-- ---------------------------------------------------------------------------
-- R1-2: approved_by belongs to the approval branch - the client may not name
--       an approver, and the approver may never be the requester
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000002'); end $$;  -- administration

select tap.throws($sql$
  do $$
  declare
    v_err text;
    v_by  uuid;
  begin
    begin
      update public.transporters
         set approved_by = 'a0000000-0000-4000-8000-000000000004',
             approved_at = now()
       where id = 'e1000000-0000-4000-8000-000000000010';
    exception when others then
      v_err := sqlerrm;
    end;

    select approved_by into v_by
      from public.transporters
     where id = 'e1000000-0000-4000-8000-000000000010';

    if v_by is not null and v_by <> auth.uid() then
      raise exception 'the client chose the approver (approved_by=%)', v_by;
    end if;

    raise exception 'approval refused: %', coalesce(v_err, 'the approver belongs to the approval branch');
  end $$;$sql$,
  'approval refused',
  'R1-2: approved_by may not be set by the client outside the approval branch');

-- ===========================================================================
-- PR1 REVIEW ROUND 2 (Dennis, must-fix 3) - the FAILING tests
--
-- Every R2-* assertion below FAILS on the schema of commit e70833c.  They are
-- the failing tests that the fix of the round 2 must-fixes has to make pass.
--
-- The rule: the REQUESTER of an approval request may never do the final step
-- of that request.
--   * management 1 raises a transporter_approval request, management 2
--     approves it - management 1 may then NOT set the transporter to approved;
--   * the same for the payment schedule: the user that raised the
--     payment_schedule_confirmation request may not confirm the payment
--     schedule;
--   * the DECIDER may do the final step - and then approved_by (and
--     payment_schedule_confirmed_by) is the decider.
--
-- The rows of this section (created by the setup below):
--   e1000000-...-000000000020  Test R2 Transporter A (the requester test)
--   e1000000-...-000000000021  Test R2 Transporter B (the schedule test)
--   e1000000-...-000000000022  Test R2 Transporter C (the decider test)
--   e1000000-...-000000000023  Test R2 Transporter D (the payment_schedule test)
--   e1000000-...-000000000024  Test R2 Transporter E (the id test)
--   e1000000-...-000000000025  the id that finance may not move
--   d0000000-...-000000000020  transporter_approval          -> ...020
--   d0000000-...-000000000021  payment_schedule_confirmation -> ...021
--   d0000000-...-000000000022  transporter_approval          -> ...022
--
-- The requests are raised by management user 1 (...004), the decisions are
-- made by management user 2 (...005).
--
-- House rules of this section:
--   * a write that has to be REFUSED is checked on the state of the row: the
--     write may be rejected with an error or it may be ignored silently - in
--     both cases the row must not change.  The wrapper raises "approval
--     refused" when the write was blocked and something else when it went
--     through, and the error pattern then decides ok / not ok;
--   * a field that has to be FORCED to the real user is checked on the value
--     that is stored - the wrapper raises "approval fields forced" when the
--     value is the right one.
-- ===========================================================================

do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000004'); end $$;  -- management 1

select tap.lives($sql$
  insert into public.transporters (id, name, sage_code, sage_name, status)
  values ('e1000000-0000-4000-8000-000000000020', 'Test R2 Transporter A', 'TR-R2-01', 'Test R2 Transporter A', 'draft'),
         ('e1000000-0000-4000-8000-000000000021', 'Test R2 Transporter B', 'TR-R2-02', 'Test R2 Transporter B', 'draft'),
         ('e1000000-0000-4000-8000-000000000022', 'Test R2 Transporter C', 'TR-R2-03', 'Test R2 Transporter C', 'draft'),
         ('e1000000-0000-4000-8000-000000000023', 'Test R2 Transporter D', 'TR-R2-04', 'Test R2 Transporter D', 'draft'),
         ('e1000000-0000-4000-8000-000000000024', 'Test R2 Transporter E', 'TR-R2-05', 'Test R2 Transporter E', 'draft')
  on conflict (id) do nothing;

  insert into public.approval_requests (id, operation, target_id)
  values ('d0000000-0000-4000-8000-000000000020', 'transporter_approval', 'e1000000-0000-4000-8000-000000000020'),
         ('d0000000-0000-4000-8000-000000000021', 'payment_schedule_confirmation', 'e1000000-0000-4000-8000-000000000021'),
         ('d0000000-0000-4000-8000-000000000022', 'transporter_approval', 'e1000000-0000-4000-8000-000000000022')
  on conflict (id) do nothing;$sql$,
  'setup (R2): created the transporters and the approval requests of the review tests');

-- ---------------------------------------------------------------------------
-- R2-3: the requester of a transporter_approval request may not set the
--       transporter to approved
--
--       management 1 raises the request, management 2 approves it - and now
--       management 1 is NOT allowed to do the final step.
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    v_err    text;
    v_status text;
    v_by     uuid;
  begin
    -- management 2 approves the request of management 1
    perform tap.login('a0000000-0000-4000-8000-000000000005');
    update public.approval_requests
       set status = 'approved'
     where id = 'd0000000-0000-4000-8000-000000000020';

    -- management 1 is the requester and may NOT approve the transporter
    perform tap.login('a0000000-0000-4000-8000-000000000004');
    begin
      update public.transporters
         set status = 'approved', approved_by = auth.uid(), approved_at = now()
       where id = 'e1000000-0000-4000-8000-000000000020';
    exception when others then
      v_err := sqlerrm;
    end;

    select status, approved_by into v_status, v_by
      from public.transporters
     where id = 'e1000000-0000-4000-8000-000000000020';

    if v_status = 'approved' or v_by is not null then
      raise exception 'the requester approved the transporter anyway (status=%, approved_by=%)',
        v_status, v_by;
    end if;

    raise exception 'approval refused: %', coalesce(v_err, 'the update was ignored');
  end $$;$sql$,
  'approval refused',
  'R2-3: the requester of a transporter_approval request may not set the transporter to approved');

-- ---------------------------------------------------------------------------
-- R2-3: the requester of a payment_schedule_confirmation request may not
--       confirm the payment schedule
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    v_err text;
    v_by  uuid;
  begin
    -- management 2 approves the request of management 1
    perform tap.login('a0000000-0000-4000-8000-000000000005');
    update public.approval_requests
       set status = 'approved'
     where id = 'd0000000-0000-4000-8000-000000000021';

    -- management 1 is the requester and may NOT confirm the payment schedule
    perform tap.login('a0000000-0000-4000-8000-000000000004');
    begin
      update public.transporters
         set payment_schedule_confirmed_by = auth.uid(),
             payment_schedule_confirmed_at = now()
       where id = 'e1000000-0000-4000-8000-000000000021';
    exception when others then
      v_err := sqlerrm;
    end;

    select payment_schedule_confirmed_by into v_by
      from public.transporters
     where id = 'e1000000-0000-4000-8000-000000000021';

    if v_by is not null then
      raise exception 'the requester confirmed the payment schedule anyway (confirmed_by=%)', v_by;
    end if;

    raise exception 'approval refused: %', coalesce(v_err, 'the update was ignored');
  end $$;$sql$,
  'approval refused',
  'R2-3: the requester of a payment_schedule_confirmation request may not confirm the payment schedule');

-- ---------------------------------------------------------------------------
-- R2-3: the DECIDER may do the final step - and then approved_by is the
--       decider, not the requester
--
--       The test proves both sides of the rule on the same transporter: the
--       requester is refused and the decider gets the transporter approved.
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    v_err_req text;
    v_err_dec text;
    v_by      uuid;
  begin
    -- management 2 approves the request of management 1
    perform tap.login('a0000000-0000-4000-8000-000000000005');
    update public.approval_requests
       set status = 'approved'
     where id = 'd0000000-0000-4000-8000-000000000022';

    -- management 1 is the requester and may NOT do the final step
    perform tap.login('a0000000-0000-4000-8000-000000000004');
    begin
      update public.transporters
         set status = 'approved', approved_by = auth.uid(), approved_at = now()
       where id = 'e1000000-0000-4000-8000-000000000022';
    exception when others then
      v_err_req := sqlerrm;
    end;

    -- management 2 is the decider and MAY do the final step
    perform tap.login('a0000000-0000-4000-8000-000000000005');
    begin
      update public.transporters
         set status = 'approved', approved_by = auth.uid(), approved_at = now()
       where id = 'e1000000-0000-4000-8000-000000000022';
    exception when others then
      v_err_dec := sqlerrm;
    end;

    select approved_by into v_by
      from public.transporters
     where id = 'e1000000-0000-4000-8000-000000000022';

    if v_err_dec is not null then
      raise exception 'the decider was refused: %', v_err_dec;
    end if;

    if v_by is distinct from 'a0000000-0000-4000-8000-000000000005' then
      raise exception 'approved_by is not the decider (approved_by=%)', v_by;
    end if;

    if v_err_req is null then
      raise exception 'the requester was allowed to do the final step';
    end if;

    raise exception 'approval fields forced: the requester was refused and the decider did the final step';
  end $$;$sql$,
  'approval fields forced',
  'R2-3: the decider of the request may do the final step and approved_by is the decider');

-- ---------------------------------------------------------------------------
-- R2-S: finance may only confirm the payment schedule of a transporter - it
--        may not change the payment schedule itself
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000001'); end $$;  -- finance

select tap.throws($sql$
  do $$
  declare
    v_err text;
    v_ps  text;
  begin
    begin
      update public.transporters
         set payment_schedule = 'Net 30 days from the delivery date'
       where id = 'e1000000-0000-4000-8000-000000000023';
    exception when others then
      v_err := sqlerrm;
    end;

    select payment_schedule into v_ps
      from public.transporters
     where id = 'e1000000-0000-4000-8000-000000000023';

    if v_ps is not null then
      raise exception 'finance changed the payment schedule anyway (payment_schedule=%)', v_ps;
    end if;

    raise exception 'approval refused: %', coalesce(v_err, 'the update was ignored');
  end $$;$sql$,
  'approval refused',
  'R2-S: finance may not change transporters.payment_schedule');

-- ---------------------------------------------------------------------------
-- R2-S: finance may not change the id of a transporter
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    v_err  text;
    v_moved boolean;
  begin
    begin
      update public.transporters
         set id = 'e1000000-0000-4000-8000-000000000025'
       where id = 'e1000000-0000-4000-8000-000000000024';
    exception when others then
      v_err := sqlerrm;
    end;

    select exists (select 1 from public.transporters
                    where id = 'e1000000-0000-4000-8000-000000000025')
      into v_moved;

    if v_moved then
      raise exception 'finance moved the transporter to another id anyway';
    end if;

    raise exception 'approval refused: %', coalesce(v_err, 'the update was ignored');
  end $$;$sql$,
  'approval refused',
  'R2-S: finance may not change transporters.id');

-- ===========================================================================
-- PR1 REVIEW ROUND 3 (Dennis, should-fix 2) and the trivial should-fixes -
-- the FAILING tests
--
-- The rule: an approval request is SINGLE USE.  A request that has already
-- carried an approval may not carry a second one - the approval belongs to
-- the state of the transporter at the moment of the decision.
--
--   * administration raises a payment_schedule_confirmation request,
--     management 1 decides it and confirms the payment schedule on it, the
--     schedule is changed afterwards (which clears the confirmation) and
--     management 1 tries to confirm again on the SAME old request: refused;
--   * administration raises a transporter_approval request, management 1
--     decides it and approves the transporter, the transporter leaves the
--     approved state and management 1 tries to approve again on the SAME old
--     request: refused;
--   * a NEW request, decided by a user that is not the requester, still works:
--     a request is not burned for good.
--
-- The trivial should-fix of round 3: the requester of a request may never do
-- the final step - the rule is role independent, and this test proves it for
-- finance as the requester of a payment_schedule_confirmation request.
--
-- The rows of this section (created by the setup below):
--   e1000000-...-000000000030  Test R3 Transporter A (the payment schedule)
--   e1000000-...-000000000031  Test R3 Transporter B (the transporter approval)
--   e1000000-...-000000000032  Test R3 Transporter C (the new request)
--   e1000000-...-000000000033  Test R3 Transporter D (the new request)
--   e1000000-...-000000000034  Test R3 Transporter E (finance as requester)
--   d0000000-...-000000000030  payment_schedule_confirmation -> ...030
--   d0000000-...-000000000031  transporter_approval          -> ...031
--
-- The requests of the setup are raised by administration (...002), the
-- decisions are made by management 1 (...004).
--
-- House rules of this section:
--   * a write that has to be REFUSED is checked on the state of the row: the
--     write may be rejected with an error or it may be ignored silently - in
--     both cases the row must not change;
--   * a request that is raised inside a test is raised by the user that the
--     test logs in as, never by somebody else.
-- ===========================================================================

do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000004'); end $$;  -- management 1

select tap.lives($sql$
  insert into public.transporters (id, name, sage_code, sage_name, status)
  values ('e1000000-0000-4000-8000-000000000030', 'Test R3 Transporter A', 'TR-R3-01', 'Test R3 Transporter A', 'draft'),
         ('e1000000-0000-4000-8000-000000000031', 'Test R3 Transporter B', 'TR-R3-02', 'Test R3 Transporter B', 'draft'),
         ('e1000000-0000-4000-8000-000000000032', 'Test R3 Transporter C', 'TR-R3-03', 'Test R3 Transporter C', 'draft'),
         ('e1000000-0000-4000-8000-000000000033', 'Test R3 Transporter D', 'TR-R3-04', 'Test R3 Transporter D', 'draft'),
         ('e1000000-0000-4000-8000-000000000034', 'Test R3 Transporter E', 'TR-R3-05', 'Test R3 Transporter E', 'draft')
  on conflict (id) do nothing;$sql$,
  'setup (R3): created the transporters of the review tests');

do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000002'); end $$;  -- administration

select tap.lives($sql$
  insert into public.approval_requests (id, operation, target_id)
  values ('d0000000-0000-4000-8000-000000000030', 'payment_schedule_confirmation',
          'e1000000-0000-4000-8000-000000000030'),
         ('d0000000-0000-4000-8000-000000000031', 'transporter_approval',
          'e1000000-0000-4000-8000-000000000031')
  on conflict (id) do nothing;$sql$,
  'setup (R3): created the approval requests of the review tests');

-- ---------------------------------------------------------------------------
-- R3-7: an approved payment_schedule_confirmation request is single use -
--       the old request may not confirm the schedule a second time
--
--       The repro of Dennis: administration requests the confirmation,
--       management 1 decides and confirms it, the schedule is changed
--       afterwards (that clears the confirmation) and management 1 confirms
--       again on the SAME old request.
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    v_err text;
    v_by  uuid;
  begin
    -- management 1 decides the request of administration
    perform tap.login('a0000000-0000-4000-8000-000000000004');
    update public.approval_requests
       set status = 'approved'
     where id = 'd0000000-0000-4000-8000-000000000030';

    -- management 1 confirms the payment schedule on that request
    update public.transporters
       set payment_schedule_confirmed_by = auth.uid(),
           payment_schedule_confirmed_at = now()
     where id = 'e1000000-0000-4000-8000-000000000030';

    -- administration changes the schedule: the confirmation is cleared
    perform tap.login('a0000000-0000-4000-8000-000000000002');
    update public.transporters
       set payment_schedule = 'Net 30 days from the delivery date'
     where id = 'e1000000-0000-4000-8000-000000000030';

    -- management 1 confirms again on the SAME old request
    perform tap.login('a0000000-0000-4000-8000-000000000004');
    begin
      update public.transporters
         set payment_schedule_confirmed_by = auth.uid(),
             payment_schedule_confirmed_at = now()
       where id = 'e1000000-0000-4000-8000-000000000030';
    exception when others then
      v_err := sqlerrm;
    end;

    select payment_schedule_confirmed_by into v_by
      from public.transporters
     where id = 'e1000000-0000-4000-8000-000000000030';

    if v_by is not null then
      raise exception 'the old request was used a second time (payment_schedule_confirmed_by=%)', v_by;
    end if;

    raise exception 'approval refused: %', coalesce(v_err, 'the update was ignored');
  end $$;$sql$,
  'approval refused',
  'R3-7: an approved payment_schedule_confirmation request is single use');

-- ---------------------------------------------------------------------------
-- R3-8: an approved transporter_approval request is single use - the old
--       request may not approve the transporter a second time
--
--       The transporter leaves the approved state (it is set inactive) and
--       management 1 approves it again on the SAME old request.
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    v_err    text;
    v_status text;
    v_by     uuid;
  begin
    -- management 1 decides the request of administration
    perform tap.login('a0000000-0000-4000-8000-000000000004');
    update public.approval_requests
       set status = 'approved'
     where id = 'd0000000-0000-4000-8000-000000000031';

    -- management 1 approves the transporter on that request
    update public.transporters
       set status = 'approved', approved_by = auth.uid(), approved_at = now()
     where id = 'e1000000-0000-4000-8000-000000000031';

    -- administration sets the transporter inactive: it leaves the approved state
    perform tap.login('a0000000-0000-4000-8000-000000000002');
    update public.transporters
       set status = 'inactive'
     where id = 'e1000000-0000-4000-8000-000000000031';

    -- management 1 approves again on the SAME old request
    perform tap.login('a0000000-0000-4000-8000-000000000004');
    begin
      update public.transporters
         set status = 'approved', approved_by = auth.uid(), approved_at = now()
       where id = 'e1000000-0000-4000-8000-000000000031';
    exception when others then
      v_err := sqlerrm;
    end;

    select status, approved_by into v_status, v_by
      from public.transporters
     where id = 'e1000000-0000-4000-8000-000000000031';

    if v_status = 'approved' or v_by is not null then
      raise exception 'the old request was used a second time (status=%, approved_by=%)',
        v_status, v_by;
    end if;

    raise exception 'approval refused: %', coalesce(v_err, 'the update was ignored');
  end $$;$sql$,
  'approval refused',
  'R3-8: an approved transporter_approval request is single use');

-- ---------------------------------------------------------------------------
-- R3-9: a NEW payment_schedule_confirmation request, decided by a user that
--       is not the requester, still carries the confirmation
--
--       The transporter of the test above is used again, so that a request is
--       not burned for good.
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    v_err text;
    v_by  uuid;
  begin
    -- administration raises a NEW request for the same transporter
    perform tap.login('a0000000-0000-4000-8000-000000000002');
    insert into public.approval_requests (id, operation, target_id)
    values ('d0000000-0000-4000-8000-000000000032', 'payment_schedule_confirmation',
            'e1000000-0000-4000-8000-000000000030');

    -- management 1 decides it
    perform tap.login('a0000000-0000-4000-8000-000000000004');
    update public.approval_requests
       set status = 'approved'
     where id = 'd0000000-0000-4000-8000-000000000032';

    -- management 1 confirms the payment schedule on the new request
    update public.transporters
       set payment_schedule_confirmed_by = auth.uid(),
           payment_schedule_confirmed_at = now()
     where id = 'e1000000-0000-4000-8000-000000000030';

    select payment_schedule_confirmed_by into v_by
      from public.transporters
     where id = 'e1000000-0000-4000-8000-000000000030';

    if v_by is distinct from 'a0000000-0000-4000-8000-000000000004' then
      raise exception 'the new request did not carry the confirmation (confirmed_by=%)',
        coalesce(v_by::text, 'null');
    end if;

    raise exception 'approval fields forced: the new request carried the confirmation';
  end $$;$sql$,
  'approval fields forced',
  'R3-9: a new payment_schedule_confirmation request that is decided by a non-requester carries the confirmation');

-- ---------------------------------------------------------------------------
-- R3-10: a NEW transporter_approval request, decided by a user that is not
--        the requester, still carries the approval
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    v_err    text;
    v_status text;
    v_by     uuid;
  begin
    -- administration raises a NEW request for the same transporter
    perform tap.login('a0000000-0000-4000-8000-000000000002');
    insert into public.approval_requests (id, operation, target_id)
    values ('d0000000-0000-4000-8000-000000000033', 'transporter_approval',
            'e1000000-0000-4000-8000-000000000031');

    -- management 1 decides it
    perform tap.login('a0000000-0000-4000-8000-000000000004');
    update public.approval_requests
       set status = 'approved'
     where id = 'd0000000-0000-4000-8000-000000000033';

    -- management 1 approves the transporter on the new request
    update public.transporters
       set status = 'approved', approved_by = auth.uid(), approved_at = now()
     where id = 'e1000000-0000-4000-8000-000000000031';

    select status, approved_by into v_status, v_by
      from public.transporters
     where id = 'e1000000-0000-4000-8000-000000000031';

    if v_status is distinct from 'approved'
       or v_by is distinct from 'a0000000-0000-4000-8000-000000000004' then
      raise exception 'the new request did not carry the approval (status=%, approved_by=%)',
        coalesce(v_status, 'null'), coalesce(v_by::text, 'null');
    end if;

    raise exception 'approval fields forced: the new request carried the approval';
  end $$;$sql$,
  'approval fields forced',
  'R3-10: a new transporter_approval request that is decided by a non-requester carries the approval');

-- ---------------------------------------------------------------------------
-- R3-S: the requester of a payment_schedule_confirmation request may not
--       confirm the payment schedule - the rule is role independent
--
--       This assertion passes already: it is the missing coverage of the
--       round 3 review, not a finding of its own.
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    v_err text;
    v_by  uuid;
  begin
    -- finance raises the request
    perform tap.login('a0000000-0000-4000-8000-000000000001');
    insert into public.approval_requests (id, operation, target_id)
    values ('d0000000-0000-4000-8000-000000000034', 'payment_schedule_confirmation',
            'e1000000-0000-4000-8000-000000000034');

    -- management decides it
    perform tap.login('a0000000-0000-4000-8000-000000000004');
    update public.approval_requests
       set status = 'approved'
     where id = 'd0000000-0000-4000-8000-000000000034';

    -- finance is the requester and may NOT confirm the payment schedule
    perform tap.login('a0000000-0000-4000-8000-000000000001');
    begin
      update public.transporters
         set payment_schedule_confirmed_by = auth.uid(),
             payment_schedule_confirmed_at = now()
       where id = 'e1000000-0000-4000-8000-000000000034';
    exception when others then
      v_err := sqlerrm;
    end;

    select payment_schedule_confirmed_by into v_by
      from public.transporters
     where id = 'e1000000-0000-4000-8000-000000000034';

    if v_by is not null then
      raise exception 'the requester confirmed the payment schedule anyway (confirmed_by=%)', v_by;
    end if;

    raise exception 'approval refused: %', coalesce(v_err, 'the update was ignored');
  end $$;$sql$,
  'approval refused',
  'R3-S: finance as the requester of a payment_schedule_confirmation request may not confirm the payment schedule');

rollback;
