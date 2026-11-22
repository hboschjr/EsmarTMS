-- ---------------------------------------------------------------------------
-- 20261122101000_pr3_review_r3.sql
--
-- PR3 - REVIEW ROUND 3 (Dennis, the review at head 3a3736b): the two
-- must-fixes M1 and M2, the leg-count rule of the loads (outside PR3) and the
-- should-fix S2 (a grant that names a truck of another transporter).
--
-- THE ROOT CAUSE OF EVERY FIX:
--
--   M1 - the GIT re-check of the value of a load is SPLIT across two triggers
--        with complementary early exits:
--          * private.loads_guard() skips the re-check when the NEW status is
--            closed - the loop of the value re-check filters
--            `new.status not in ('cancelled','delivered')` (090300:136-146);
--          * private.loads_delivered_lock() returns early when the OLD status
--            is open (100700:385-388).
--        ONE UPDATE that closes or cancels a load AND changes its value is
--        therefore checked by NEITHER: the load is delivered with a value that
--        no policy covers and the snapshot of its leg is the cover of the
--        truck (a shortfall of 4 000 000 for a cover of 500 000).
--        FIX: the re-check runs whenever the OLD status is OPEN (not in
--        private.locked_statuses()), whatever the new status is - through the
--        shared check private.git_check_leg(), so that an override still lets
--        the close through and the snapshot that is taken at the close is the
--        snapshot of a value that passed.
--
--   M2 - an override binds the truck, the value and the day, but NOT the
--        POLICY it was granted against, and on the policy-change path
--        (private.vehicles_guard() -> private.git_check_leg()) the check
--        returns as soon as private.git_override_covers() matches, BEFORE the
--        new policy is read (100700:477-480).  A grant of 600k on a 500k
--        truck therefore survives the removal of the policy, the cut of the
--        cover and the move of the expiry: the load is delivered with NO
--        insurance at all and the management may raise the value afterwards.
--        FIX (the choice of the owner, KISS): the SERVER stores the policy of
--        the granted truck on the grant - granted_policy_number,
--        granted_cover_limit_zar and granted_policy_expiry - at the moment of
--        the grant (the values of the client are overwritten, the three are
--        frozen afterwards, and the rows that are already there are backfilled
--        from the current policy of their truck).  private.git_override_covers()
--        honours an override ONLY while the CURRENT policy of that truck is
--        IS NOT DISTINCT FROM the stored one: any policy change voids the
--        override and a fresh grant is needed.
--
--   THE LEG-COUNT RULE (outside PR3) - the rule that an LC needs exactly one
--        leg and that an ML needs at least two runs ONLY on the way to
--        `active` (090300:95-104), so a 2-leg LC may go draft -> delivered
--        without the rule.  FIX: the SAME rule runs on every move out of
--        `draft` into `active` or `delivered` - and NOT on `cancelled`.
--
--   S2 - a grant may name a truck of ANOTHER transporter: the grant is stored
--        and only the later assignment is refused by the transporter rule.
--        FIX: the grant is refused at the grant time.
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
-- 1 - M2: the policy of the granted truck on the grant
-- ===========================================================================
alter table public.git_overrides
  add column granted_policy_number    text    null,
  add column granted_cover_limit_zar numeric null,
  add column granted_policy_expiry    date    null;

comment on column public.git_overrides.granted_policy_number is
  'the policy number of the granted truck at the moment of the grant: the server stores it, the client may not name it and it is frozen after the insert; an override is honoured only while the CURRENT policy of the truck is unchanged (M2 of the review round 3)';

comment on column public.git_overrides.granted_cover_limit_zar is
  'the cover of the granted truck at the moment of the grant: the server stores it, the client may not name it and it is frozen after the insert (M2 of the review round 3)';

comment on column public.git_overrides.granted_policy_expiry is
  'the expiry of the policy of the granted truck at the moment of the grant: the server stores it, the client may not name it and it is frozen after the insert (M2 of the review round 3)';

-- ---------------------------------------------------------------------------
-- the BACKFILL of the rows that are already there: the grant of an existing
-- override is bound to the policy of its truck AT THE UPGRADE.
-- ---------------------------------------------------------------------------
update public.git_overrides o
   set granted_policy_number    = v.git_policy_number,
       granted_cover_limit_zar = v.git_cover_limit_zar,
       granted_policy_expiry    = v.git_expiry
  from public.transporter_vehicles v
 where v.id = o.granted_vehicle_id;

-- ===========================================================================
-- 2 - M2 and S2: the guard of the grant
--
-- On the INSERT the server owns six values: the truck, the value, the day
-- (the rules of 100900) and the policy of the granted truck (M2).  On the
-- UPDATE all six are FROZEN.
-- S2: a grant that names a truck of ANOTHER transporter than the leg (or than
-- the load) is refused at the grant time.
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
    return new;
  end if;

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

  -- M2: the POLICY of the granted truck at the moment of the grant.  The
  -- server stores it, the client may not name it, and it is the state of the
  -- policy that the override is bound to: any change of the policy of that
  -- truck voids the override (private.git_override_covers).
  select v.git_policy_number, v.git_cover_limit_zar, v.git_expiry
    into new.granted_policy_number,
         new.granted_cover_limit_zar,
         new.granted_policy_expiry
    from public.transporter_vehicles v
   where v.id = new.granted_vehicle_id;

  -- S2: the truck that the grant names belongs to the transporter of the leg
  -- (or to the transporter of the load, when the leg itself has none).  A
  -- grant of another transporter is refused HERE and not later, at the
  -- assignment of the truck.
  select l.transporter_id into v_leg_transporter
    from public.legs l
   where l.id = new.leg_id;

  if v_leg_transporter is null then
    select l.transporter_id into v_leg_transporter
      from public.legs l
     where l.load_id = (select l2.load_id
                          from public.legs l2
                         where l2.id = new.leg_id)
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
-- 3 - M2: ONE shared function - does an override cover this leg for this
--         truck, this amount and this day?
--
-- THE RULE OF THE REVIEW ROUND 3: an override is honoured ONLY while the
-- policy of the granted truck is UNCHANGED.  The grant carries the policy of
-- that truck (granted_policy_number, granted_cover_limit_zar,
-- granted_policy_expiry) and the current policy of the truck has to be IS NOT
-- DISTINCT FROM the stored one - the number, the cover AND the expiry.
--
-- A grant that names NO truck (a grant of a leg without a truck) carries no
-- policy and keeps the rule of the round 2: it covers the assignment of a
-- truck.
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
       -- the truck of the grant (a grant of a leg WITHOUT a truck does not
       -- cover a truck that is assigned later - the rule of 100800)
       and o.granted_vehicle_id is not distinct from p_vehicle_id
       -- the day of the grant
       and o.granted_delivery_date is not distinct from p_delivery_date
       -- the amount of the grant - no exception for a leg without a snapshot
       and p_value is not null
       and o.granted_value_zar is not null
       and p_value <= o.granted_value_zar
       -- M2: the POLICY of the granted truck may not have changed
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
-- 4 - M1 and the leg-count rule: the guard of the loads
--
-- private.loads_guard() is replaced as a whole:
--   * the leg count runs on EVERY move out of `draft` into `active` or
--     `delivered` - and not on `cancelled`;
--   * the GIT re-check of the value runs whenever the OLD status is open,
--     whatever the new status is.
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
  end if;

  -- M1 (the review round 3) - the GIT re-check when the value of the load
  -- changes.  It runs whenever the OLD status is OPEN, whatever the new
  -- status is: the old rule skipped it when the new status was closed and
  -- the lock of the closed load skipped it when the old status was open, so
  -- ONE statement that closed (or cancelled) a load AND changed its value was
  -- checked by NEITHER.  The check is leg by leg and it goes through the
  -- shared check (private.git_check_leg), so an override that covers the leg
  -- still lets the close through.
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
-- 5 - the privileges: the functions of the private schema are private to the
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
       and p.proname in ('loads_guard', 'git_overrides_granted_guard',
                         'git_override_covers')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
  end loop;
end
$$;

commit;
