-- ---------------------------------------------------------------------------
-- 20261122090000_workflow_guards.sql
--
-- PR2 - the workflow guards of the PR1 review should-fixes (the plan of Kimi
-- K3.1 Pro, thinking high - rule 15o).  The five applied migrations stay
-- untouched; this file replaces the trigger functions that carry the items
-- below and adds the one new trigger function of item 9.
--
-- The items of this file and their one line root cause:
--
--   item  3  the GIT re-check of the load value and the GIT re-check of the
--            vehicle SKIP a load whose status is `delivered` or `cancelled`,
--            so a delivered or a cancelled load may carry a value above the
--            cover of its vehicle and the cover may be lowered under it.
--   item  4  there is NO pending-reset branch in the guard of the approval
--            requests, so a status-only reset to `pending` keeps the stale
--            decided_by / decided_at of the state that is gone.
--   item  5  the leg count is validated on the way to `active` only, so a
--            draft load with no leg at all may be delivered.
--   item  6  the RLS USING clause hides a locked money row before the row
--            trigger can raise, so the unlock attempt of operations updates
--            zero rows and raises NOTHING.
--   item  7  the GIT expiry is compared with `current_date`, which follows
--            the TIME ZONE of the session (UTC on Supabase) and not the date
--            of Africa/Johannesburg.
--   item  9  `created_by` / `created_at` are filled in by the DEFAULT of the
--            column only, so a client that names somebody else as the creator
--            and that dates the row in the past stores both values verbatim.
--
-- Every function of this file is SECURITY DEFINER with an empty search path
-- and every relation is named with its schema, and the privileges of every
-- function that is recreated are re-stated (a recreated function keeps its
-- grants, the ONE new function of item 9 would keep the PUBLIC EXECUTE of
-- PostgreSQL otherwise).
-- ---------------------------------------------------------------------------
begin;

-- ===========================================================================
-- item 7 - the GIT expiry is compared with the date of Johannesburg
--
-- private.git_check_leg() is replaced as a whole: the function is the same
-- function with ONE line changed, the line of the expiry.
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

  -- THE DATE OF JOHANNESBURG, not the date of the session: on Supabase the
  -- session runs in UTC, so `current_date` is a day ahead between 22:00 and
  -- 24:00 SAST and a day behind between 00:00 and 02:00 SAST.  A policy that
  -- expired yesterday in Johannesburg therefore still looked valid.
  if v_expiry < (now() at time zone 'Africa/Johannesburg')::date then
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

revoke all on function private.git_check_leg(uuid, uuid, numeric, uuid, date)
  from public, anon, authenticated;

-- ===========================================================================
-- items 3, 5 and 9 - the loads
--
-- private.loads_guard() is replaced as a whole:
--   * item 9 - the INSERT branch stamps created_by and created_at;
--   * item 5 - the delivery needs at least one leg;
--   * item 3 - the GIT re-check of the value runs for EVERY load, a delivered
--              and a cancelled load included.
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

  -- item 3 - the GIT re-check when the value of the load changes.  A
  -- delivered or a cancelled load is checked as well: the rule of the cover
  -- belongs to the load, not to the state of the load.
  if new.load_value_zar is distinct from old.load_value_zar then
    for r in
      select l.id, l.vehicle_id, l.delivery_date
        from public.legs l
       where l.load_id = new.id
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
-- item 3 - the GIT policy of a vehicle
--
-- private.vehicles_guard() is replaced as a whole: the loop over the legs of
-- the vehicle no longer skips the delivered and the cancelled loads.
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
       where l.vehicle_id = new.id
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
-- item 4 - the reset of an approval request clears the stale decision
--
-- private.approval_requests_guard() is replaced as a whole.  The ONE change
-- is the branch that clears the decision fields on the way back to `pending`:
-- the client-write refusal and the decider checks stay as they are.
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
-- item 6 - the unlock attempt of operations raises
--
-- Two parts:
--
--   * the policy leg_financials_update is replaced: the USING clause lets the
--     OWN rows of operations through, locked or not, so that the row trigger
--     below gets the chance to refuse.  The WITH CHECK clause stays
--     restrictive: a row that operations changes has to stay unlocked.
--
--   * private.leg_financials_guard() refuses to change a row that finance
--     has locked.  Before this the RLS hid the row, the UPDATE updated zero
--     rows and the client was never told that the row belongs to finance.
-- ===========================================================================
drop policy if exists leg_financials_update on public.leg_financials;

create policy leg_financials_update on public.leg_financials for update
  using (private.current_app_role() in ('finance', 'management')
         or (private.current_app_role() = 'operations'
             and entered_by = auth.uid()))
  with check (private.current_app_role() in ('finance', 'management')
         or (private.current_app_role() = 'operations'
             and entered_by = auth.uid()
             and locked_at is null and locked_by is null));

create or replace function private.leg_financials_guard() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text := private.current_app_role()::text;
begin
  if tg_op = 'INSERT' then
    -- the row is entered by the user that enters it (the seed and the
    -- migrations run without a logged in user and keep their own value)
    new.entered_by := coalesce(auth.uid(), new.entered_by);
    new.locked_at  := null;
    new.locked_by  := null;
    return new;
  end if;

  -- a row that finance has locked is the final word of finance: the user that
  -- entered the row may not change it and may not unlock it.  Only finance
  -- and management may work on a locked row.
  if old.locked_at is not null
     and coalesce(v_role, 'postgres') not in ('finance', 'management') then
    raise exception 'refused: the row is locked by finance and may not be changed';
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

revoke all on function private.leg_financials_guard() from public, anon, authenticated;

-- ===========================================================================
-- item 9 - the creator and the creation time of a GIT override
--
-- The one NEW function of this PR.  It is a BEFORE INSERT guard that stamps
-- created_by and created_at, exactly as the INSERT branch of the guard of the
-- loads does.  A recreated function keeps its grants, a new function gets the
-- PUBLIC EXECUTE of PostgreSQL - so the grants are revoked explicitly.
-- ===========================================================================
create or replace function private.git_overrides_guard() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- the creator and the creation time belong to the server: a client may not
  -- name somebody else as the creator and it may not date the row in the
  -- past.  The seed and the migrations run without a logged in user and keep
  -- their own value.
  if auth.uid() is not null then
    new.created_by := auth.uid();
    new.created_at := now();
  end if;

  return new;
end
$$;

revoke all on function private.git_overrides_guard() from public, anon, authenticated;

drop trigger if exists git_overrides_trg_guard on public.git_overrides;

create trigger git_overrides_trg_guard
  before insert on public.git_overrides
  for each row execute function private.git_overrides_guard();

commit;
