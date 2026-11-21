-- plan: 21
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
          18.000000, '2026-11-01', 'test', 'a0000000-0000-4000-8000-000000000001')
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

rollback;
