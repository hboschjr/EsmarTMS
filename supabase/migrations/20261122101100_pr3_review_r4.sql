-- ---------------------------------------------------------------------------
-- 20261122101100_pr3_review_r4.sql
--
-- PR3 - REVIEW ROUND 4 (Dennis, the review at head 4cab289): the must-fix T
-- (a truckless leg skips the GIT check) and the decision of Max (every
-- override that exists at the upgrade is VOIDED), together with the
-- should-fix S2 (the grant-time transporter fallback).
--
-- THE ROOT CAUSE OF EVERY FIX:
--
--   T - private.git_check_leg() returns EARLY when the leg has no truck
--        (100700:472-475): "no vehicle assigned: nothing to check".  No rule
--        stopped a leg from losing its truck, so the state "a load that is
--        active and a leg of it without a truck" was reachable - and every
--        check that reads the legs of a load (the GIT re-check of the value,
--        the close of the load) SKIPPED that leg.  The result: a load was
--        raised to R9M and delivered or cancelled with no truck at all and an
--        EMPTY insurance snapshot (Dennis, p3r3b and p3r3d).
--        THE DESIGN OF THE OWNER (Herman/Dennis/Max via Tommy):
--          (a) the truck of a leg may not be CLEARED once its load is active
--              or closed - a swap to another truck is still allowed and is
--              checked as before;
--          (b) a load may not move to `delivered` (from `draft` or from
--              `active`) while any leg of it has no truck;
--          (c) `draft` -> `active` needs a truck on every leg (the rule of
--              the activation of 101000 - it is kept and it is tested);
--          (d) a leg without a truck may not be INSERTED onto an active load;
--          (e) the GIT check FAILS CLOSED on a truckless leg of a load that
--              is active (or that is closing): the early return is gone, so
--              a raise of the value of such a load is refused even when the
--              truckless leg was forced in;
--          (f) a CANCEL that changes the value of the load is refused while
--              any leg of the load has no truck.
--        A CANCEL is never blocked: an untouched draft, a draft with truckless
--        legs and an active load without a change of the value still cancel,
--        and a draft may still have truckless legs and may still be edited.
--
--   MAX'S DECISION - the overrides of before the upgrade are VOIDED.  The
--        root cause (Dennis, upgrade-backfill-m2): the migration 101000
--        backfilled granted_policy_* from the CURRENT policy of the truck of
--        every grant that was already there - not from the policy at the
--        GRANT time - so a legacy blanket grant can carry a cover that was
--        cut after the grant.
--        THE DECISION OF THE OWNER (Max): every override that EXISTS when
--        this migration runs is VOIDED - it is not deleted, it is marked:
--        voided_at and voided_reason, the SERVER's columns.  A voided
--        override counts for nothing (private.git_override_covers ignores
--        the voided rows) and a client may neither set nor clear the two
--        columns.  The management grants a new override when one is still
--        needed.  On a fresh install the update below touches 0 rows.
--
--   S2 - the grant-time transporter fallback took the FIRST leg by seq, even
--        when the transporter of THAT leg is NULL, so the fallback found
--        nothing and the check of the transporter of the truck was skipped:
--        a grant of a leg without a transporter named a truck of ANOTHER
--        transporter.  THE FIX: the fallback takes the first sibling leg with
--        a NON-NULL transporter (the first one by seq), and the rule of the
--        grant is stated there.
--
-- THE CHOICE OF THE MIGRATION (Tommy): this is a NEW migration and the
-- committed file 101000 is NOT edited - the file that was reviewed stays
-- exactly as it was reviewed and the upgrade path stays LINEAR: 101000
-- backfills the granted policy of every override that is already there and
-- 101100 VOIDS those overrides.  The correction of the comment of 101000
-- (its lines 228-230 say that a grant of a leg WITHOUT a truck covers a
-- truck that is assigned later - the code does NOT do that since 100900)
-- is made HERE and in the description of the PR.
--
-- The rules of the house of this migration:
--   * every function is SECURITY DEFINER with `set search_path = ''` and
--     every relation is named with its schema;
--   * the privileges of every function are stated explicitly (the global
--     default-privileges revoke of 090000 takes the PUBLIC EXECUTE away from
--     the functions that are created later, and no application role may
--     execute a function of the private schema - anon included).
-- ---------------------------------------------------------------------------
begin;

-- ===========================================================================
-- 1 - MAX'S DECISION: the voiding of the overrides that are already there
--
-- The two columns are the SERVER's: the migration writes them once and no
-- client may write them afterwards.
-- ===========================================================================
alter table public.git_overrides
  add column voided_at     timestamptz null,
  add column voided_reason text    null;

comment on column public.git_overrides.voided_at is
  'the moment of the voiding of the override: the column belongs to the server (the migration that voids the overrides of before the upgrade writes it and no client may write it); a voided override counts for nothing (private.git_override_covers ignores the voided rows)';

comment on column public.git_overrides.voided_reason is
  'why the override was voided: the column belongs to the server and no client may write it';

-- ---------------------------------------------------------------------------
-- THE VOIDING of every override that exists at this moment.  The UPDATE runs
-- BEFORE the guard below is replaced, so it is not refused by the guard that
-- protects the column (the guard of 101000 knows nothing of voided_at yet).
-- No row is DELETED - the row stays and it keeps its history.
-- ---------------------------------------------------------------------------
update public.git_overrides
   set voided_at     = now(),
       voided_reason = 'voided by the migration 20261122101100: a grant of before the upgrade did not bind the policy of its truck at the moment of the grant'
 where voided_at is null;

-- ===========================================================================
-- 2 - MAX'S DECISION: the guard of the grant - the voiding is the server's
--
-- On the INSERT the two columns are the SERVER's (they are set to NULL on
-- EVERY insert - a grant is never born voided).  On the UPDATE they may not
-- be changed at all.
-- ===========================================================================
create or replace function private.git_overrides_granted_guard() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_vehicle          uuid;
  v_date             date;
  v_value            numeric;
  v_leg_transporter  uuid;
  v_truck_transporter uuid;
begin
  if tg_op = 'UPDATE' then
    if new.granted_vehicle_id      is distinct from old.granted_vehicle_id
       or new.granted_value_zar      is distinct from old.granted_value_zar
       or new.granted_delivery_date  is distinct from old.granted_delivery_date
       or new.granted_policy_number  is distinct from old.granted_policy_number
       or new.granted_cover_limit_zar is distinct from old.granted_cover_limit_zar
       or new.granted_policy_expiry  is distinct from old.granted_policy_expiry then
      raise exception 'refused: the granted values of the override % belong to the server', old.id;
    end if;

    -- MAX'S DECISION: the voiding of an override is the server's - a client
    -- may neither set it nor clear it
    if new.voided_at is distinct from old.voided_at
       or new.voided_reason is distinct from old.voided_reason then
      raise exception 'refused: the voiding of the override % belongs to the server', old.id;
    end if;

    return new;
  end if;

  -- a grant is never born voided
  new.voided_at     := null;
  new.voided_reason := null;

  select l.vehicle_id, l.delivery_date into v_vehicle, v_date
    from public.legs l
   where l.id = new.leg_id;

  select lo.load_value_zar into v_value
    from public.loads lo
   where lo.id = (select l2.load_id
                    from public.legs l2
                   where l2.id = new.leg_id);

  -- the TRUCK that the grant approves: the client may name it and it has to
  -- be a truck that exists.  The check is a CHECK in the guard and not a
  -- FOREIGN KEY of the column: a foreign key would be validated against the
  -- rows that are already there (a truck of an old grant may be gone since
  -- the upgrade) and it would forbid the deletion of a truck that a grant
  -- names - the guard states the rule where the grant is written and fails
  -- closed there.
  if new.granted_vehicle_id is null then
    -- the client named none: the truck of the leg
    new.granted_vehicle_id := v_vehicle;
  elsif not exists (select 1
                      from public.transporter_vehicles v
                     where v.id = new.granted_vehicle_id) then
    -- the message of the refusal does NOT say "does not exist": a message like
    -- that is the message of a MISSING OBJECT, and the helper of the tests
    -- (tap.p3_refused) treats such an error as a statement that never reached
    -- the rule under test
    raise exception 'refused: the truck of the grant is unknown';
  end if;

  -- the VALUE that the grant approves: the cargo value that the client names
  if new.granted_value_zar is null then
    -- the client named none: the value of the load of the leg is granted
    if v_value is null then
      raise exception 'refused: the cargo value of the load is missing - the granted value of the override may not be missing';
    end if;
    new.granted_value_zar := v_value;
  else
    if new.granted_value_zar < 0 or new.granted_value_zar >= 'Infinity' then
      raise exception 'refused: the granted value of an override may not be negative or infinite';
    end if;
  end if;

  -- the DAY that the grant approves: the day that the client names or, when
  -- the client names none, the day of the leg
  if new.granted_delivery_date is null then
    new.granted_delivery_date := v_date;
  end if;

  -- the POLICY of the granted truck at the moment of the grant.  The server
  -- stores it, the client may not name it, and it is the state of the policy
  -- that the override is bound to: any change of the policy of that truck
  -- voids the override (private.git_override_covers).
  select v.git_policy_number, v.git_cover_limit_zar, v.git_expiry
    into new.granted_policy_number,
         new.granted_cover_limit_zar,
         new.granted_policy_expiry
    from public.transporter_vehicles v
   where v.id = new.granted_vehicle_id;

  -- the truck that the grant names belongs to the transporter of the leg (or
  -- to the transporter of the load, when the leg itself has none).  A grant of
  -- another transporter is refused HERE and not later, at the assignment of
  -- the truck.
  select l.transporter_id into v_leg_transporter
    from public.legs l
   where l.id = new.leg_id;

  if v_leg_transporter is null then
    -- S2 - THE FALLBACK: the leg of the grant has no transporter, so the
    -- transporter of the LOAD is the one of the FIRST SIBLING LEG WITH A
    -- NON-NULL TRANSPORTER (the first one by seq).  The old rule took the
    -- first leg by seq even when ITS transporter was NULL: the fallback then
    -- found nothing and the check of the transporter of the truck was skipped
    -- altogether, so a grant of a leg without a transporter named a truck of
    -- another transporter.
    select l.transporter_id into v_leg_transporter
      from public.legs l
     where l.load_id = (select l2.load_id
                          from public.legs l2
                         where l2.id = new.leg_id)
       and l.transporter_id is not null
     order by l.seq
     limit 1;
  end if;

  if v_leg_transporter is not null and new.granted_vehicle_id is not null then
    select v.transporter_id into v_truck_transporter
      from public.transporter_vehicles v
     where v.id = new.granted_vehicle_id;

    if v_truck_transporter is distinct from v_leg_transporter then
      raise exception 'refused: the truck of the grant belongs to another transporter';
    end if;
  end if;

  return new;
end
$$;

-- ===========================================================================
-- 3 - MAX'S DECISION: a VOIDED override counts for nothing
--
-- The only change of the function: the voided rows are IGNORED.  A grant
-- that was made before the upgrade and that was voided by the migration
-- does not carry the load, the assignment or the edit of the value any more.
-- ===========================================================================
create or replace function private.git_override_covers(
  p_leg_id        uuid,
  p_vehicle_id    uuid,
  p_value         numeric,
  p_delivery_date date
) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.git_overrides o
     where o.leg_id = p_leg_id
       -- MAX'S DECISION: a voided override counts for nothing
       and o.voided_at is null
       -- the truck of the grant (a grant of a leg WITHOUT a truck does not
       -- cover a truck that is assigned later - the rule of 100800)
       and o.granted_vehicle_id is not distinct from p_vehicle_id
       -- the day of the grant
       and o.granted_delivery_date is not distinct from p_delivery_date
       -- the amount of the grant - no exception for a leg without a snapshot
       and p_value is not null
       and o.granted_value_zar is not null
       and p_value <= o.granted_value_zar
       -- the POLICY of the granted truck may not have changed
       and (o.granted_vehicle_id is null
            or exists (select 1
                         from public.transporter_vehicles v
                        where v.id = o.granted_vehicle_id
                          and v.git_policy_number    is not distinct from o.granted_policy_number
                          and v.git_cover_limit_zar is not distinct from o.granted_cover_limit_zar
                          and v.git_expiry           is not distinct from o.granted_policy_expiry))
  )
$$;

-- ===========================================================================
-- 4 - the must-fix T: the GIT check FAILS CLOSED on a truckless leg
--
-- The early return of 100700 ("no vehicle assigned: nothing to check") is
-- GONE.  A leg without a truck has NO cover at all, so the check of such a
-- leg may only pass on a DRAFT load - a draft may still have a leg without a
-- truck (and it may still be edited).  On a load that is ACTIVE (or that is
-- closing) the check FAILS CLOSED: the raise of the value of such a load is
-- refused even when the truckless leg was forced in.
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
  v_policy      text;
  v_cover       numeric;
  v_expiry      date;
  v_load_status text;
begin
  -- (e) THE MUST-FIX T - a leg without a truck has NO cover: the check does
  -- not skip it.  A DRAFT may still have a leg without a truck (the rule of
  -- the owner), every other state FAILS CLOSED.
  if p_vehicle_id is null then
    select l.status into v_load_status
      from public.loads l
     where l.id = p_load_id;

    if coalesce(v_load_status, '') <> 'draft' then
      raise exception 'GIT: the leg has no truck';
    end if;

    return;
  end if;

  -- a management override that is bound to this leg, this truck, this day and
  -- this amount lets the blocked assignment through (N2)
  if private.git_override_covers(p_leg_id, p_vehicle_id, p_load_value, p_delivery_date) then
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
  -- is missing - the GIT check fails closed on it, exactly as it does on an
  -- empty policy number.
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
  -- 24:00 SAST and a day behind between 00:00 and 02:00 SAST.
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

-- ===========================================================================
-- 5 - the must-fix T: the guard of the legs
--
--   (a) the truck of a leg may not be CLEARED once its load is active or
--       closed - a SWAP to another truck is still allowed and is checked as
--       before;
--   (d) a leg without a truck may not be INSERTED onto an ACTIVE load.
-- ===========================================================================
create or replace function private.legs_guard() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind        text;
  v_status      text;
  v_value       numeric;
  v_load_status text;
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

  -- (a) THE MUST-FIX T - the truck of a leg may not be CLEARED once its load
  -- is active or closed.  A load that is active carries a value that was
  -- checked against the cover of the truck of every leg: a leg without a
  -- truck has no cover at all, so the truck may not be taken away.  A SWAP
  -- to another truck is still allowed - it is checked as before.
  if tg_op = 'UPDATE'
     and new.vehicle_id is null
     and old.vehicle_id is not null then
    select l.status into v_load_status
      from public.loads l
     where l.id = new.load_id;

    if v_load_status is distinct from 'draft' then
      raise exception 'refused: the truck of the leg may not be cleared once the load is %', coalesce(v_load_status, 'gone');
    end if;
  end if;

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

    -- (d) THE MUST-FIX T - a leg without a truck may not be added to an
    -- ACTIVE load.  The load is active: its value was checked against the
    -- cover of every leg, and a leg without a truck has no cover.
    if v_status = 'active' and new.vehicle_id is null then
      raise exception 'refused: a leg without a truck may not be added to an active load';
    end if;

    select l.load_value_zar into v_value
      from public.loads l
     where l.id = new.load_id;

    perform private.git_check_leg(new.id, new.load_id, v_value,
                                 new.vehicle_id, new.delivery_date);
  else
    -- a CLOSED leg is not re-checked against the policy of today: the lock of
    -- the delivered leg judges the edit (item 6)
    if old.status = any (private.locked_statuses()) then
      return new;
    end if;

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

-- ===========================================================================
-- 6 - the must-fix T: the guard of the loads
--
--   (b) a load may not move to `delivered` while any leg of it has no truck;
--   (c) `draft` -> `active` needs a truck on every leg (the rule of 101000 -
--       it is kept and it is tested);
--   (f) a CANCEL that changes the value of the load is refused while any leg
--       of the load has no truck.
-- ===========================================================================
create or replace function private.loads_guard() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_legs     int;
  v_value    numeric;
  v_truckless int;
  r          record;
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

  -- the leg count: on the way to `active` AND on the way to `delivered` (the
  -- rule of the review round 3 - it ran on the activation only, so a 2-leg LC
  -- could go draft -> delivered without it).  A draft that is CANCELLED is
  -- not checked: a cancellation is always possible.
  if (new.status = 'active' and old.status is distinct from 'active')
     or (new.status = 'delivered' and old.status = 'draft') then
    select count(*) into v_legs from public.legs where load_id = new.id;

    if new.kind = 'LC' and v_legs <> 1 then
      if new.status = 'delivered' then
        raise exception 'delivery refused: an LC needs exactly 1 leg, this load has %', v_legs;
      end if;
      raise exception 'activation refused: an LC needs exactly 1 leg, this load has %', v_legs;
    end if;
    if new.kind = 'ML' and v_legs < 2 then
      if new.status = 'delivered' then
        raise exception 'delivery refused: an ML needs at least 2 legs, this load has %', v_legs;
      end if;
      raise exception 'activation refused: an ML needs at least 2 legs, this load has %', v_legs;
    end if;
  end if;

  -- every leg must be complete and must pass the GIT check (the activation)
  -- (c) THE MUST-FIX T - the activation needs a truck on EVERY leg: the
  -- rule of 101000 is kept and it is stated here as the rule of the owner.
  if new.status = 'active' and old.status is distinct from 'active' then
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

    -- (b) THE MUST-FIX T - a load may not be DELIVERED while any leg of it
    -- has no truck: a leg without a truck has no cover and the snapshot of
    -- the delivery would be empty.
    select count(*) into v_truckless
      from public.legs
     where load_id = new.id
       and vehicle_id is null;

    if v_truckless > 0 then
      raise exception 'delivery refused: % leg(s) of the load have no truck', v_truckless;
    end if;
  end if;

  -- (f) THE MUST-FIX T - a CANCEL that changes the value of the load is
  -- refused while any leg of the load has no truck.  A cancel WITHOUT a change
  -- of the value is always possible (a cancellation is always possible).
  if new.status = 'cancelled'
     and old.status is distinct from 'cancelled'
     and new.load_value_zar is distinct from old.load_value_zar then
    select count(*) into v_truckless
      from public.legs
     where load_id = new.id
       and vehicle_id is null;

    if v_truckless > 0 then
      raise exception 'cancellation refused: % leg(s) of the load have no truck', v_truckless;
    end if;
  end if;

  -- M1 (the review round 3) - the GIT re-check when the value of the load
  -- changes.  It runs whenever the OLD status is OPEN, whatever the new
  -- status is: the old rule skipped it when the new status was closed and
  -- the lock of the closed load skipped it when the old status was open, so
  -- ONE statement that closed (or cancelled) a load AND changed its value was
  -- checked by NEITHER.  The check is leg by leg and it goes through the
  -- shared check (private.git_check_leg), so an override that covers the leg
  -- still lets the close through.
  --
  -- (e) THE MUST-FIX T - the shared check FAILS CLOSED on a leg without a
  -- truck of a load that is active, so a raise of the value of such a load is
  -- refused even when the truckless leg was forced in.
  if new.load_value_zar is distinct from old.load_value_zar
     and old.status <> all (private.locked_statuses()) then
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

-- ===========================================================================
-- 7 - the privileges: the functions of the private schema are private to the
--      server (no application role may execute them - anon included)
-- ===========================================================================
do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'private'
       and p.proname in ('loads_guard', 'legs_guard', 'git_check_leg',
                         'git_overrides_granted_guard', 'git_override_covers')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
  end loop;
end
$$;

commit;
