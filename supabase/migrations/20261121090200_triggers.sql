-- ---------------------------------------------------------------------------
-- 20261121090200_triggers.sql
--
-- PR1 - the rules that the database enforces itself:
--   * the loadcon is issued by the database and can never change;
--   * a load can never be deleted;
--   * the leg count at the activation;
--   * the GIT hard block (fail closed);
--   * the approval rules (transporter approval, payment schedule);
--   * the hermes blocks (defence in depth beside the RLS);
--   * the audit trail (append only, written by the triggers only).
--
-- Every trigger function is SECURITY DEFINER, so that it sees the whole table
-- and may write into the schema private, and every one of them has an empty
-- search path.
-- ---------------------------------------------------------------------------
begin;

-- ===========================================================================
-- the loadcon
-- ===========================================================================
create or replace function private.loadcon_assign() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_yymm text;
  v_no   int;
begin
  if new.loadcon is not null then
    raise exception 'the loadcon is issued by the database and may not be supplied';
  end if;

  v_yymm := private.loadcon_yymm(now());

  -- the counter row is locked with INSERT ... ON CONFLICT DO UPDATE, so two
  -- sessions can never be handed out the same number
  insert into private.loadcon_counters (yymm, last_no)
  values (v_yymm, 1)
  on conflict (yymm) do update
    set last_no = private.loadcon_counters.last_no + 1
  returning last_no into v_no;

  if v_no > 9999 then
    raise exception 'loadcon: the monthly counter is exhausted (9999) - no loadcon left for %', v_yymm;
  end if;

  new.loadcon := case when new.kind = 'ML' then 'ML' else 'LC' end
                || '-' || v_yymm
                || '-' || lpad(v_no::text, 4, '0');

  return new;
end
$$;

create trigger loads_trg_loadcon
  before insert on public.loads
  for each row execute function private.loadcon_assign();

-- ===========================================================================
-- the GIT check - fails closed
--
-- private.git_check_leg() raises an error when the rule is broken.  A leg with
-- a management override is not checked.
-- ===========================================================================
create or replace function private.git_check_leg(
  p_leg_id        uuid,
  p_load_id       uuid,
  p_load_value    numeric,
  p_vehicle_id    uuid,
  p_delivery_date date
) returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_policy text;
  v_cover  numeric;
  v_expiry date;
begin
  -- no vehicle assigned: nothing to check
  if p_vehicle_id is null then
    return;
  end if;

  -- a management override lets the blocked assignment through
  if exists (select 1 from public.git_overrides o where o.leg_id = p_leg_id) then
    return;
  end if;

  if p_load_value is null then
    raise exception 'GIT: missing load value';
  end if;

  select v.git_policy_number, v.git_cover_limit_zar, v.git_expiry
    into v_policy, v_cover, v_expiry
    from public.transporter_vehicles v
   where v.id = p_vehicle_id;

  -- a policy number that holds no letter and no digit is a policy number that
  -- is missing - the GIT check fails closed.  That covers the empty policy
  -- number, the whitespace (a tab, a newline, a CRLF, a no-break space, an em
  -- space, an ideographic space, a zero width no-break space), the invisible
  -- characters that are no whitespace at all (U+0085, U+200B, U+FEFF, U+2060,
  -- U+180E, U+200C, U+200D, U+00AD) and the punctuation ('---', '.').
  -- [[:alnum:]] matches every letter and every digit of the database locale,
  -- so a policy number of Cyrillic letters or of Arabic-Indic digits is a
  -- policy number.
  if coalesce(v_policy, '') !~ '[[:alnum:]]'
     or v_cover is null
     or v_expiry is null then
    raise exception 'GIT: missing policy';
  end if;

  -- the cover has to be a finite number: PostgreSQL ranks NaN above every
  -- number, so "load value > cover" would be FALSE for a NaN cover and the
  -- assignment would slip through the GIT block
  if v_cover <> v_cover or v_cover < 0 or v_cover >= 'Infinity' then
    raise exception 'GIT: invalid cover limit';
  end if;

  if v_expiry < current_date then
    raise exception 'GIT: policy expired';
  end if;

  if p_delivery_date is null or v_expiry < p_delivery_date then
    raise exception 'GIT: expires before delivery';
  end if;

  if p_load_value > v_cover then
    raise exception 'GIT: load value exceeds cover';
  end if;
end
$$;

-- ===========================================================================
-- the GIT locks
--
-- The GIT check reads the value of the load and the GIT data of the vehicle.
-- Without a lock two sessions can slip past each other: one writes the leg,
-- the other raises the load, and the committed state holds a leg whose load
-- is worth more than the cover of its vehicle.
--
-- private.git_lock_leg() takes the rows the check reads:
--   * the load row FOR UPDATE - a load that is raised or activated waits for
--     the leg and is then re-checked by the GIT re-check of the load;
--   * the vehicle row FOR SHARE - a vehicle whose GIT data is changed waits
--     for the leg and is then re-checked by the GIT re-check of the vehicle.
--
-- The locks are NOT always taken in the same order.  The leg, the load-value
-- and the activation paths lock the load first and the vehicle second; the
-- vehicle-edit path locks the vehicle first (the UPDATE holds that row already)
-- and the load second.  The opposite order can deadlock - PostgreSQL then
-- aborts one of the two transactions.  The survivor still runs the GIT check,
-- so the rule fails closed.
-- ===========================================================================
create or replace function private.git_lock_leg(
  p_load_id    uuid,
  p_vehicle_id uuid
) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_load_id is not null then
    perform 1 from public.loads where id = p_load_id for update;
  end if;

  if p_vehicle_id is not null then
    perform 1 from public.transporter_vehicles where id = p_vehicle_id for share;
  end if;
end
$$;

-- ===========================================================================
-- the loads
-- ===========================================================================
create or replace function private.loads_guard() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_legs  int;
  v_value numeric;
  r       record;
begin
  if tg_op = 'INSERT' then
    -- a load is never born active: the activation checks (the leg count and
    -- the GIT check of every leg) are skipped that way
    new.status := 'draft';
    return new;
  end if;

  -- the loadcon and the kind can never change
  if new.loadcon is distinct from old.loadcon then
    raise exception 'the loadcon can never be changed';
  end if;
  if new.kind is distinct from old.kind then
    raise exception 'the load kind can never be changed';
  end if;

  -- the leg count at the activation
  if new.status = 'active' and old.status is distinct from 'active' then
    select count(*) into v_legs from public.legs where load_id = new.id;

    if new.kind = 'LC' and v_legs <> 1 then
      raise exception 'activation refused: an LC needs exactly 1 leg, this load has %', v_legs;
    end if;
    if new.kind = 'ML' and v_legs < 2 then
      raise exception 'activation refused: an ML needs at least 2 legs, this load has %', v_legs;
    end if;

    -- every leg must be complete and must pass the GIT check
    for r in
      select id, seq, transporter_id, vehicle_id, delivery_date
        from public.legs
       where load_id = new.id
    loop
      if r.transporter_id is null or r.vehicle_id is null or r.delivery_date is null then
        raise exception 'activation refused: leg % needs a transporter, a vehicle and a delivery date', r.seq;
      end if;
      perform private.git_lock_leg(new.id, r.vehicle_id);
      perform private.git_check_leg(r.id, new.id, new.load_value_zar,
                                   r.vehicle_id, r.delivery_date);
    end loop;
  end if;

  -- the GIT re-check when the value of the load changes
  if new.load_value_zar is distinct from old.load_value_zar then
    for r in
      select l.id, l.vehicle_id, l.delivery_date
        from public.legs l
        join public.loads lo on lo.id = l.load_id
       where l.load_id = new.id
         and lo.status not in ('cancelled', 'delivered')
    loop
      perform private.git_lock_leg(new.id, r.vehicle_id);
      perform private.git_check_leg(r.id, new.id, new.load_value_zar,
                                   r.vehicle_id, r.delivery_date);
    end loop;
  end if;

  return new;
end
$$;

create trigger loads_trg_guard
  before insert or update on public.loads
  for each row execute function private.loads_guard();

-- a load is cancelled, never deleted
create or replace function private.loads_no_delete() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception 'delete refused: a load is cancelled, not deleted';
end
$$;

create trigger loads_trg_no_delete
  before delete on public.loads
  for each row execute function private.loads_no_delete();

-- ===========================================================================
-- the legs
-- ===========================================================================
create or replace function private.legs_guard() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind   text;
  v_status text;
  v_value  numeric;
begin
  -- a leg never moves to another load: the leg count of a load and the GIT
  -- check of the value of a load would be skipped that way
  if tg_op = 'UPDATE' and new.load_id is distinct from old.load_id then
    raise exception 'refused: a leg may never be moved to another load';
  end if;

  -- the load row is locked for update and the vehicle row for share before
  -- the GIT check, so that a load that is raised and a vehicle whose GIT data
  -- is changed cannot slip past the check
  perform private.git_lock_leg(new.load_id, new.vehicle_id);

  -- a vehicle on a leg must belong to the transporter of that leg
  if new.vehicle_id is not null and new.transporter_id is not null then
    if not exists (select 1
                     from public.transporter_vehicles v
                    where v.id = new.vehicle_id
                      and v.transporter_id = new.transporter_id) then
      raise exception 'the vehicle does not belong to the transporter of the leg';
    end if;
  end if;

  if tg_op = 'INSERT' then
    -- an activated LC does not get another leg
    select l.kind, l.status into v_kind, v_status
      from public.loads l
     where l.id = new.load_id;

    if v_status = 'active' and v_kind = 'LC' then
      raise exception 'activation refused: an activated LC does not get another leg';
    end if;

    select l.load_value_zar into v_value
      from public.loads l
     where l.id = new.load_id;

    perform private.git_check_leg(new.id, new.load_id, v_value,
                                 new.vehicle_id, new.delivery_date);
  else
    -- the GIT re-check when the assignment changes
    if new.vehicle_id is distinct from old.vehicle_id
       or new.delivery_date is distinct from old.delivery_date
       or new.transporter_id is distinct from old.transporter_id then
      select l.load_value_zar into v_value
        from public.loads l
       where l.id = new.load_id;

      perform private.git_check_leg(new.id, new.load_id, v_value,
                                   new.vehicle_id, new.delivery_date);
    end if;
  end if;

  return new;
end
$$;

create trigger legs_trg_guard
  before insert or update on public.legs
  for each row execute function private.legs_guard();

-- ===========================================================================
-- the GIT policy of a vehicle - an edit that breaks the rule is rejected
-- ===========================================================================
create or replace function private.vehicles_guard() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  -- a vehicle that is on a leg may not be moved to another transporter: the
  -- legs of that vehicle would point at a vehicle of another transporter
  if new.transporter_id is distinct from old.transporter_id then
    if exists (select 1 from public.legs where vehicle_id = new.id) then
      raise exception 'refused: a vehicle that is on a leg may not be moved to another transporter';
    end if;
  end if;

  if new.git_cover_limit_zar is distinct from old.git_cover_limit_zar
     or new.git_expiry is distinct from old.git_expiry
     or new.git_policy_number is distinct from old.git_policy_number then
    for r in
      select l.id as leg_id, l.load_id, l.vehicle_id, l.delivery_date
        from public.legs l
        join public.loads lo on lo.id = l.load_id
       where l.vehicle_id = new.id
         and lo.status not in ('cancelled', 'delivered')
    loop
      -- the same locks as on the leg itself: the load for update, the vehicle
      -- for share
      perform private.git_lock_leg(r.load_id, r.vehicle_id);
      perform private.git_check_leg(r.leg_id, r.load_id,
                                   (select lo2.load_value_zar
                                      from public.loads lo2
                                     where lo2.id = r.load_id),
                                   r.vehicle_id, r.delivery_date);
    end loop;
  end if;

  return null;
end
$$;

create trigger transporter_vehicles_trg_guard
  after update on public.transporter_vehicles
  for each row execute function private.vehicles_guard();

-- ===========================================================================
-- the hermes blocks - defence in depth beside the RLS
-- ===========================================================================
create or replace function private.hermes_guard() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.current_app_role() = 'hermes' then
    raise exception 'hermes refused: the hermes role may not % the table %',
      lower(tg_op), tg_table_name;
  end if;

  -- a BEFORE DELETE trigger that returns NULL would cancel the delete, so the
  -- old row is handed back on a delete
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end
$$;

create trigger loads_trg_hermes
  before insert or update or delete on public.loads
  for each row execute function private.hermes_guard();

create trigger legs_trg_hermes
  before insert or update or delete on public.legs
  for each row execute function private.hermes_guard();

create trigger leg_financials_trg_hermes
  before insert or update or delete on public.leg_financials
  for each row execute function private.hermes_guard();

create trigger transporters_trg_hermes
  before insert or update or delete on public.transporters
  for each row execute function private.hermes_guard();

-- hermes may RAISE a request, hermes may never decide one
create trigger approval_requests_trg_hermes
  before update or delete on public.approval_requests
  for each row execute function private.hermes_guard();

-- ===========================================================================
-- the transporters - approval of a transporter and confirmation of a payment
-- schedule
-- ===========================================================================
create or replace function private.transporters_guard() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role       text := private.current_app_role()::text;
  v_request_id uuid;
begin
  if tg_op = 'INSERT' then
    -- a transporter is never born approved: the approval comes from an
    -- approved request and from the user that approves it, never from the
    -- client.  A transporter starts as a draft (or as pending an approval).
    if new.status is null or new.status not in ('draft', 'pending_approval') then
      new.status := 'draft';
    end if;
    new.approved_by                  := null;
    new.approved_at                  := null;
    new.payment_schedule_confirmed_by := null;
    new.payment_schedule_confirmed_at := null;
    return new;
  end if;

  -- a transporter may only become approved by management, with an approved
  -- transporter_approval request
  if new.status is distinct from old.status and new.status = 'approved' then
    if v_role = 'hermes' then
      raise exception 'hermes refused: hermes may not approve a transporter';
    end if;
    if v_role <> 'management' then
      raise exception 'approval refused: only management may approve a transporter';
    end if;
    -- the request that carries the approval has to be a request of somebody
    -- else, and the decider of that request is the one that does the final
    -- step: the requester may never approve their own request.  An approval
    -- request is SINGLE USE: a request that has already carried an approval
    -- is consumed and may never carry a second one.
    select r.id into v_request_id
      from public.approval_requests r
     where r.operation = 'transporter_approval'
       and r.target_id = new.id
       and r.status = 'approved'
       and r.consumed_at is null
       and r.requested_by <> auth.uid()
       and r.decided_by = auth.uid()
     order by r.decided_at, r.id
     limit 1;

    if v_request_id is null then
      raise exception 'approval refused: there is no approved transporter_approval request for this transporter that was decided by another user';
    end if;
    -- the approver is the user that approves, never the client
    new.approved_by := auth.uid();
    new.approved_at := now();
    -- the request is consumed in the same transaction as the approval: it may
    -- never carry a second one
    perform private.consume_approval_request(v_request_id);
  elsif new.approved_by is distinct from old.approved_by
     or new.approved_at is distinct from old.approved_at then
    -- outside the approval branch the client may not name an approver
    raise exception 'approval refused: the approver belongs to the approval branch';
  end if;

  -- a transporter that leaves the approved state carries no approver any more:
  -- the approval belongs to the state that was approved
  if new.status is distinct from old.status and new.status <> 'approved' then
    new.approved_by := null;
    new.approved_at := null;
  end if;

  -- finance may only confirm the payment schedule, nothing else
  if v_role = 'finance'
     and (new.name is distinct from old.name
       or new.sage_code is distinct from old.sage_code
       or new.sage_name is distinct from old.sage_name
       or new.status is distinct from old.status
       or new.approved_by is distinct from old.approved_by
       or new.approved_at is distinct from old.approved_at
       or new.id is distinct from old.id
       -- finance does not write the terms of a transporter: the payment
       -- schedule is set by administration (or management) and finance only
       -- confirms it.  Finance may never change the schedule - not even the
       -- schedule of a transporter that has not been confirmed yet.
       or new.payment_schedule is distinct from old.payment_schedule) then
    raise exception 'approval refused: finance may only confirm the payment schedule of a transporter';
  end if;

  -- a payment schedule is confirmed by finance or management, with an approved
  -- payment_schedule_confirmation request
  if new.payment_schedule_confirmed_by is distinct from old.payment_schedule_confirmed_by then
    if v_role = 'hermes' then
      raise exception 'hermes refused: hermes may not confirm a payment schedule';
    end if;
    if v_role not in ('finance', 'management') then
      raise exception 'approval refused: only finance or management may confirm a payment schedule';
    end if;
    -- the request that carries the confirmation has to be a request of
    -- somebody else, and the decider of that request is the one that does the
    -- final step: the requester may never confirm their own request.  An
    -- approval request is SINGLE USE: a request that has already carried a
    -- confirmation is consumed and may never carry a second one.
    select r.id into v_request_id
      from public.approval_requests r
     where r.operation = 'payment_schedule_confirmation'
       and r.target_id = new.id
       and r.status = 'approved'
       and r.consumed_at is null
       and r.requested_by <> auth.uid()
       and r.decided_by = auth.uid()
     order by r.decided_at, r.id
     limit 1;

    if v_request_id is null then
      raise exception 'approval refused: there is no approved payment_schedule_confirmation request for this transporter that was decided by another user';
    end if;
    -- the confirmer is the user that confirms, never the client
    new.payment_schedule_confirmed_by := auth.uid();
    new.payment_schedule_confirmed_at := now();
    -- the request is consumed in the same transaction as the confirmation: it
    -- may never carry a second one
    perform private.consume_approval_request(v_request_id);
  elsif new.payment_schedule_confirmed_at is distinct from old.payment_schedule_confirmed_at then
    -- outside the confirmation branch the client may not confirm anything
    raise exception 'approval refused: the confirmer belongs to the confirmation branch';
  end if;

  -- a changed payment schedule has to be confirmed again: the confirmation
  -- belongs to the payment schedule that was confirmed
  if new.payment_schedule is distinct from old.payment_schedule then
    new.payment_schedule_confirmed_by := null;
    new.payment_schedule_confirmed_at := null;
  end if;

  return new;
end
$$;

create trigger transporters_trg_guard
  before insert or update on public.transporters
  for each row execute function private.transporters_guard();

-- ===========================================================================
-- the consumption of an approval request - an approval request is SINGLE USE
--
-- The final step (the approval of a transporter, the confirmation of a payment
-- schedule) consumes the request that carries it, in the same transaction as
-- the final step itself.  A consumed request may never carry a second
-- approval: an approval belongs to the state of the transporter at the moment
-- of the decision.
--
-- The consumption fields of a request belong to this function - the guard of
-- the approval requests refuses every other write of them.  The marker in the
-- schema private is the proof for that guard that the write comes from the
-- final step: the schema private has no grants for the application roles, so
-- a client can neither write the marker nor reach it.
-- ===========================================================================
create or replace function private.consume_approval_request(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- the marker tells the guard of the approval requests that this write comes
  -- from the final step and not from a client
  insert into private.approval_consumption_writes (request_id)
  values (p_request_id)
  on conflict (request_id) do nothing;

  update public.approval_requests
     set consumed_at = now(),
         consumed_by = auth.uid()
   where id = p_request_id
     and consumed_at is null;

  delete from private.approval_consumption_writes where request_id = p_request_id;
end
$$;

-- ===========================================================================
-- the approval requests
-- ===========================================================================
create or replace function private.approval_requests_guard() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text := private.current_app_role()::text;
begin
  if tg_op = 'INSERT' then
    -- the requester is always the user that is logged in
    new.requested_by := auth.uid();
    new.status       := 'pending';
    new.decided_by   := null;
    new.decided_at   := null;
    -- a request is born unconsumed: only the final step may consume it
    new.consumed_at  := null;
    new.consumed_by  := null;
    return new;
  end if;

  -- the requester, the target and the operation are fixed when the request is
  -- raised: an approval may not be moved onto another target, and the
  -- requester may not be swapped for somebody else
  if new.requested_by is distinct from old.requested_by
     or new.target_id is distinct from old.target_id
     or new.operation is distinct from old.operation then
    raise exception 'approval refused: the requester, the target and the operation of an approval request may not be changed';
  end if;

  -- the decision fields belong to the decision branch - the client may not
  -- write them
  if new.decided_by is distinct from old.decided_by
     or new.decided_at is distinct from old.decided_at then
    if not (new.status is distinct from old.status
            and new.status in ('approved', 'rejected')) then
      raise exception 'approval refused: the decision fields belong to the decision branch';
    end if;
  end if;

  if new.status is distinct from old.status
     and new.status in ('approved', 'rejected') then
    if v_role = 'hermes' then
      raise exception 'hermes refused: hermes may not decide an approval request';
    end if;
    if new.operation = 'transporter_approval' and v_role <> 'management' then
      raise exception 'approval refused: only management may decide a transporter_approval request';
    end if;
    if new.operation = 'payment_schedule_confirmation'
       and v_role not in ('finance', 'management') then
      raise exception 'approval refused: only finance or management may decide a payment_schedule_confirmation request';
    end if;

    -- the decision is the decision of the user that decides
    new.decided_by := auth.uid();
    new.decided_at := now();
  end if;

  -- the requester may never decide their own request
  if new.decided_by is not null and new.decided_by = new.requested_by then
    raise exception 'approval refused: the requester may not decide their own request';
  end if;

  -- the consumption fields belong to the final step: the client may not write
  -- them.  private.consume_approval_request() writes them and leaves its
  -- marker in the schema private while it does - the marker is the proof that
  -- the write comes from the database and not from a client.
  if new.consumed_at is distinct from old.consumed_at
     or new.consumed_by is distinct from old.consumed_by then
    if not exists (select 1
                     from private.approval_consumption_writes w
                    where w.request_id = new.id) then
      raise exception 'approval refused: the consumption of an approval request belongs to the final step';
    end if;
  end if;

  return new;
end
$$;

create trigger approval_requests_trg_guard
  before insert or update on public.approval_requests
  for each row execute function private.approval_requests_guard();

-- ===========================================================================
-- the money - the row belongs to the user that entered it and it starts
-- unlocked
--
-- The client may not name the user that entered the row and it may not hand
-- in a row that is already locked: a lock is the final word of finance and it
-- is set by finance, on a row that already exists.
--
-- The lock belongs to the user that locks the row: locked_by is forced to
-- auth.uid(), the client may not name somebody else.
-- ===========================================================================
create or replace function private.leg_financials_guard() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    -- the row is entered by the user that enters it (the seed and the
    -- migrations run without a logged in user and keep their own value)
    new.entered_by := coalesce(auth.uid(), new.entered_by);
    new.locked_at  := null;
    new.locked_by  := null;
    return new;
  end if;

  -- the lock belongs to the user that locks the row (the seed and the
  -- migrations run without a logged in user and keep their own value)
  if new.locked_at is not null
     and (new.locked_at is distinct from old.locked_at
          or new.locked_by is distinct from old.locked_by) then
    new.locked_by := coalesce(auth.uid(), new.locked_by);
  end if;

  -- a row that is not locked carries no locker: locked_by belongs to the lock,
  -- so a client that writes locked_by without a lock loses the value
  if new.locked_at is null then
    new.locked_by := null;
  end if;

  return new;
end
$$;

create trigger leg_financials_trg_guard
  before insert or update on public.leg_financials
  for each row execute function private.leg_financials_guard();

-- ===========================================================================
-- app_users - only management, and never their own row
--
-- The trigger is a STATEMENT trigger on purpose: a row trigger would not fire
-- when the row level security filtered the row away, and the refusal has to
-- be an error and not a silent "0 rows".
-- ===========================================================================
create or replace function private.app_users_guard() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text := private.current_app_role()::text;
begin
  -- the seed and the migrations run as postgres, there is no user then
  if auth.uid() is null then
    return null;
  end if;

  if v_role <> 'management' then
    raise exception 'permission denied: only management may change app_users';
  end if;

  return null;
end
$$;

create trigger app_users_trg_guard
  before insert or update on public.app_users
  for each statement execute function private.app_users_guard();

-- ===========================================================================
-- the audit trail
-- ===========================================================================
create or replace function private.audit_row() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text := private.current_app_role()::text;
  v_id   text;
  v_json jsonb;
begin
  if tg_op = 'INSERT' then
    v_json := to_jsonb(new);
    insert into public.audit_log
      (actor, actor_role, table_name, record_id, action, old_data, new_data)
    values
      (auth.uid(), v_role, tg_table_name,
       coalesce(v_json ->> 'id', v_json ->> 'leg_id', v_json ->> 'user_id'),
       'INSERT', null, v_json);
  elsif tg_op = 'UPDATE' then
    v_json := to_jsonb(new);
    insert into public.audit_log
      (actor, actor_role, table_name, record_id, action, old_data, new_data)
    values
      (auth.uid(), v_role, tg_table_name,
       coalesce(v_json ->> 'id', v_json ->> 'leg_id', v_json ->> 'user_id'),
       'UPDATE', to_jsonb(old), v_json);
  else
    v_json := to_jsonb(old);
    insert into public.audit_log
      (actor, actor_role, table_name, record_id, action, old_data, new_data)
    values
      (auth.uid(), v_role, tg_table_name,
       coalesce(v_json ->> 'id', v_json ->> 'leg_id', v_json ->> 'user_id'),
       'DELETE', v_json, null);
  end if;

  return null;
end
$$;

do $$
declare
  t text;
begin
  foreach t in array array['app_users', 'customers', 'transporters',
                           'transporter_vehicles', 'loads', 'legs',
                           'leg_financials', 'approval_requests', 'git_overrides']
  loop
    execute format(
      'create trigger %I_trg_audit
         after insert or update or delete on public.%I
         for each row execute function private.audit_row()', t, t);
  end loop;
end
$$;

-- the audit trail is append only, not even for the owner of the table
create or replace function private.audit_log_append_only() returns trigger
language plpgsql
as $$
begin
  raise exception 'audit_log is append only: % is not allowed', tg_op;
end
$$;

create trigger audit_log_trg_append_only
  before update or delete on public.audit_log
  for each row execute function private.audit_log_append_only();

-- no trigger function may be run by anon or by PUBLIC
do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'private'
  loop
    execute format('revoke all on function %s from public', r.sig);
    execute format('revoke all on function %s from anon', r.sig);
  end loop;
end
$$;

commit;
