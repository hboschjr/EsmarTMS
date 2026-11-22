-- ---------------------------------------------------------------------------
-- 20261122090300_review_r1.sql
--
-- PR2 - the review round 1 of Dennis (his review of the head 911a9c3).  The
-- three migrations of PR2 stay untouched; this file replaces the trigger
-- functions that carry the items below.
--
-- The items of this file and their one line root cause:
--
--   M1 (item 3)
--            the GIT re-check of the load value and the GIT re-check of the
--            vehicle had NO way to tell a renewal or a downward correction
--            apart from an increase, so the rule of the cover was applied to
--            finished loads as if they were still on the road and the renewal
--            of a policy and the correction of a historical value were
--            blocked.
--   S1 (item 9)
--            item 9 stamped `created_by` and `created_at` on the INSERT of a
--            load only - the UPDATE branch of the guard of the loads still
--            copied the value of the client.
--   S2 (K-MF1)
--            the guard of the approval requests had no rule for a CONSUMED
--            request, so a consumed request could still be set to `rejected`
--            and back to `pending`.
--   S3 (K-MF2)
--            the guard of the transporters confirmed the payment schedule when
--            the client wrote the confirmation and cleared the confirmation
--            when the client wrote the schedule, so ONE statement that did
--            both consumed the request and cleared the confirmation.
--   S5
--            private.consume_approval_request() updated the request with
--            `and consumed_at is null` and returned normally when it changed
--            no row at all.
--
-- Every function of this file is SECURITY DEFINER with an empty search path
-- and every relation is named with its schema.  The privileges of every
-- function that is recreated are re-stated: a recreated function keeps its
-- grants, and the functions of the schema private are not executable by
-- PUBLIC, by anon and by authenticated (the grants of PR1).
-- ---------------------------------------------------------------------------
begin;

-- ===========================================================================
-- M1 and S1 - the loads
--
-- private.loads_guard() is replaced as a whole:
--   * M1  - the GIT re-check of the value runs for a load that is NOT
--           finished: a delivered or a cancelled load is history and is not
--           checked against the policy of today;
--   * S1  - the creator and the creation time of the load are restored in the
--           UPDATE branch: they belong to the server.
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

    -- item 9 - the creator and the creation time belong to the server: a
    -- client may not name somebody else as the creator and it may not date
    -- the row in the past.  The seed and the migrations run without a logged
    -- in user and keep their own value.
    if auth.uid() is not null then
      new.created_by := auth.uid();
      new.created_at := now();
    end if;

    return new;
  end if;

  -- the loadcon and the kind can never change
  if new.loadcon is distinct from old.loadcon then
    raise exception 'the loadcon can never be changed';
  end if;
  if new.kind is distinct from old.kind then
    raise exception 'the load kind can never be changed';
  end if;

  -- item 9 (S1) - the creator and the creation time belong to the server.
  -- The INSERT branch stamps them and the UPDATE branch restores the values
  -- of the row: a client that names somebody else as the creator - or that
  -- dates the row in the past - loses the value it wrote.
  new.created_by := old.created_by;
  new.created_at := old.created_at;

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

  -- item 5 - a load with no leg at all may not be delivered.  The check runs
  -- on the way to `delivered` only - no other transition is touched.
  if new.status = 'delivered' and old.status is distinct from 'delivered' then
    select count(*) into v_legs from public.legs where load_id = new.id;

    if v_legs = 0 then
      raise exception 'delivery refused: a load needs at least 1 leg, this load has none';
    end if;
  end if;

  -- M1 (item 3) - the GIT re-check when the value of the load changes.  A
  -- delivered or a cancelled load is HISTORY: it is not checked against the
  -- policy of today, so that the renewal of a policy and the correction of a
  -- historical value are not blocked.  A load that is not finished is still
  -- checked, and the activation above is checked as well.
  if new.load_value_zar is distinct from old.load_value_zar then
    for r in
      select l.id, l.vehicle_id, l.delivery_date
        from public.legs l
       where l.load_id = new.id
         and new.status not in ('cancelled', 'delivered')
    loop
      perform private.git_lock_leg(new.id, r.vehicle_id);
      perform private.git_check_leg(r.id, new.id, new.load_value_zar,
                                   r.vehicle_id, r.delivery_date);
    end loop;
  end if;

  return new;
end
$$;

revoke all on function private.loads_guard() from public, anon, authenticated;

-- ===========================================================================
-- M1 - the GIT policy of a vehicle
--
-- private.vehicles_guard() is replaced as a whole: the loop over the legs of
-- the vehicle skips the delivered and the cancelled loads again, so that the
-- renewal of a policy is not blocked by the loads that the vehicle carried in
-- the past.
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

revoke all on function private.vehicles_guard() from public, anon, authenticated;

-- ===========================================================================
-- S2 (K-MF1) - a consumed approval request may not change its status
--
-- private.approval_requests_guard() is replaced as a whole.  The ONE change
-- is the rule for a consumed request: a consumed request is history, it may
-- not be set to `rejected` and it may not be set back to `pending`.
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

  -- S2 (K-MF1) - a CONSUMED request is history: the decision that it carried
  -- is the decision of that state and may not be changed.  A consumed request
  -- may not be set to `rejected` and it may not be set back to `pending`.
  if old.consumed_at is not null
     and new.status is distinct from old.status then
    raise exception 'approval refused: a consumed approval request may not change its status';
  end if;

  -- item 4 - a reset to `pending` clears the decision of the state that does
  -- not exist any more.  The database clears the two fields - the client may
  -- not write them, not even to NULL.
  if new.status is distinct from old.status
     and new.status = 'pending'
     and old.status in ('approved', 'rejected') then
    new.decided_by := null;
    new.decided_at := null;
  end if;

  -- the decision fields belong to the decision branch - the client may not
  -- write them
  if new.decided_by is distinct from old.decided_by
     or new.decided_at is distinct from old.decided_at then
    if new.status is distinct from old.status
       and new.status in ('approved', 'rejected') then
      -- the decision branch below stamps the decider
      null;
    elsif new.status = 'pending'
       and old.status in ('approved', 'rejected') then
      -- the reset branch above cleared the decision
      null;
    else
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

revoke all on function private.approval_requests_guard() from public, anon, authenticated;

-- ===========================================================================
-- S2 (the FOR UPDATE) and S3 (K-MF2) - the transporters
--
-- private.transporters_guard() is replaced as a whole:
--   * S2 - the two lookups of the request that carries the final step take the
--          row FOR UPDATE, so that two sessions can never consume the same
--          request;
--   * S3 - an update that changes the payment schedule AND a confirmation
--          field in the same statement is refused.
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
    --
    -- S2 - the row of the request is taken FOR UPDATE: two sessions that
    -- approve the same transporter at the same time may not both find the
    -- same request.
    select r.id into v_request_id
      from public.approval_requests r
     where r.operation = 'transporter_approval'
       and r.target_id = new.id
       and r.status = 'approved'
       and r.consumed_at is null
       and r.requested_by <> auth.uid()
       and r.decided_by = auth.uid()
     order by r.decided_at, r.id
     limit 1
       for update;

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

  -- S3 (K-MF2) - the payment schedule and its confirmation may never change
  -- in the SAME statement: the confirmation branch below would consume the
  -- request and the branch that clears the confirmation would clear it again,
  -- so the request would be gone and nothing would be confirmed.
  if new.payment_schedule is distinct from old.payment_schedule
     and (new.payment_schedule_confirmed_by is distinct from old.payment_schedule_confirmed_by
       or new.payment_schedule_confirmed_at is distinct from old.payment_schedule_confirmed_at) then
    raise exception 'approval refused: the payment schedule and its confirmation may not be changed in the same statement';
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
    --
    -- S2 - the row of the request is taken FOR UPDATE (see above).
    select r.id into v_request_id
      from public.approval_requests r
     where r.operation = 'payment_schedule_confirmation'
       and r.target_id = new.id
       and r.status = 'approved'
       and r.consumed_at is null
       and r.requested_by <> auth.uid()
       and r.decided_by = auth.uid()
     order by r.decided_at, r.id
     limit 1
       for update;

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

revoke all on function private.transporters_guard() from public, anon, authenticated;

-- ===========================================================================
-- S5 - the consumption of an approval request raises when it changes no row
--
-- private.consume_approval_request() is replaced as a whole.  The update of
-- the request carries `and status = 'approved'` as well, the number of the
-- changed rows is counted, and the function raises unless exactly one row was
-- changed - a request that is not approved and a request that is consumed
-- already are not consumed twice.
--
-- The marker of the consumption is deleted BEFORE the raise: a marker that
-- was left behind would prove to the guard of the approval requests that a
-- CLIENT wrote the consumption of that request.
-- ===========================================================================
create or replace function private.consume_approval_request(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rows bigint;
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
     and status = 'approved'
     and consumed_at is null;

  get diagnostics v_rows = row_count;

  -- the marker goes before the raise (see the note above)
  delete from private.approval_consumption_writes where request_id = p_request_id;

  if v_rows <> 1 then
    raise exception 'approval refused: the request % was not consumed (% row(s) changed)', p_request_id, v_rows;
  end if;
end
$$;

revoke all on function private.consume_approval_request(uuid)
  from public, anon, authenticated;

commit;
