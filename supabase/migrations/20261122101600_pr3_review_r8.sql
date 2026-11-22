-- ---------------------------------------------------------------------------
-- 20261122101600_pr3_review_r8.sql
--
-- PR3 - REVIEW ROUND 8 (Dennis, the review at head 8423588): the two
-- must-fixes of the round 7 (M1 and M2) and the scope that Max cut.
--
-- THE ROOT CAUSE OF M1 (a HANGUL FILLER policy number counts as a real
-- policy):
--
--   private.vehicles_policy_normalise() (101500:218-220) nulls a policy
--   number ONLY when private.visible_text() is empty.  U+3164, U+FFA0,
--   U+115F and U+1160 are neither whitespace nor invisible: they SURVIVE
--   visible_text and they count as letters of the locale.  Every place that
--   tested a policy number with `~ '[[:alnum:]]'` therefore accepted them:
--
--     * private.git_check_leg() (101100:351-357)      - the assignment;
--     * private.git_assert_delivered_leg() (101300:212-216) - the snapshot;
--     * private.git_override_covers() (101500:175-192) - both sides of the
--       matcher;
--     * private.git_check_leg_cover() (100700) - the snapshot of a delivered
--       leg;
--     * private.delivered_leg_git_check() (100700) - the live policy of the
--       NEW truck of a swap.
--
--   THE TEST WAS THE TEST OF THE LOCALE: `[[:alnum:]]` matches every letter
--   of the collation of the database.  The hole is open on a database whose
--   collation is en_US (the locale of a Supabase project) and it is invisible
--   on a C database - a rule that changes with the locale of the server is
--   not a rule.
--
-- THE FIX (one predicate, no locale in it):
--
--   private.policy_is_real(p_text text) returns boolean - a policy number is
--   real when it holds an ASCII letter or an ASCII digit
--   (`p_text is not null and p_text ~ '[A-Za-z0-9]'`).  The predicate is used
--   in EVERY place that used `[[:alnum:]]`:
--
--     * private.vehicles_policy_normalise() - a policy number that is not
--       real is stored as MISSING (NULL) on the INSERT and on the UPDATE;
--     * private.git_check_leg() - the assignment FAILS CLOSED on it;
--     * private.git_assert_delivered_leg() - the snapshot FAILS CLOSED on it;
--     * private.git_override_covers() - BOTH sides of the matcher (the granted
--       policy and the LIVE policy of the truck): a grant that names a policy
--       that is not real matches NOTHING;
--     * private.git_check_leg_cover() - the snapshot of a delivered leg;
--     * private.delivered_leg_git_check() - the live policy of the new truck.
--
--   The LIVE policy matching stays (the decision of the owner: a grant is
--   bound to the truck and to the policy of that truck of the day) and the
--   rule of the round 7 about the DAY of the grant stays as it is.
--
--   THE EXISTING ROWS are cleaned with the SAME predicate: a truck whose
--   policy number is not real is stored with NO policy number.  The guard of
--   the vehicle (the trigger transporter_vehicles_trg_guard) would refuse the
--   change of a truck whose policy loses its cover, so ONLY that ONE trigger
--   is switched off, for that ONE statement, and it is switched on again
--   right after it - exactly as the round 7 did it.
--
--   THE SNAPSHOTS OF THE DELIVERED LEGS ARE NOT REWRITTEN: they are the
--   server owned history of a delivery and the checker refuses a later
--   change of the value on them (the rule of the round 6).
--
--   THE GRANT-TIME COPY needs no change: the copy takes the policy of the
--   truck, and the normaliser has already stored that policy as NULL when it
--   is not real - a grant can therefore never carry a policy number that is
--   not real.  A grant of the OLD rows that carries such a policy (a grant
--   of before the upgrade) can never match any more: the matcher tests both
--   sides with the predicate.
--
-- THE ROOT CAUSE OF M2 (an ACTIVE ML can cancel legs below the minimum count
-- and still deliver):
--
--   private.loads_guard() (101500:310-329) runs the count of the legs (an LC
--   needs exactly 1 leg, an ML at least 2) ONLY on the activation and on
--   draft -> delivered.  An ACTIVE ML could therefore cancel its legs until
--   one was left and then deliver.
--
-- THE FIX (ONE condition): the count runs on EVERY move to `delivered` -
--   `(new.status = 'active' and old.status is distinct from 'active')
--    or (new.status = 'delivered' and old.status is distinct from 'delivered')`.
--   Everything else of private.loads_guard() stays exactly as it was: the
--   loadcon, the kind, the server stamps, the activation loop, the 'at least
--   1 leg' and the 'no truckless leg at delivery' checks, the cancel with a
--   change of the value and the re-check of the value.
--
-- THE SCOPE OF MAX: only M1 and M2 and the should-fix S4 (the race script)
-- are in this round.  The upgrade audit of the round 7 (S1), the legacy
-- expired-snapshot test, S2, S3, S5 and the question Q6 (the live policy or
-- the snapshot policy of a delivered leg) are NOT touched by this migration:
-- the LIVE policy matching STAYS.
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
-- 1 - THE PREDICATE: a policy number is real when it holds an ASCII letter
--      or an ASCII digit
--
-- The predicate does NOT depend on the locale of the database: a Hangul
-- filler (U+3164, U+FFA0, U+115F, U+1160), a letter of any other script and
-- every invisible character are no policy number at all.
-- ===========================================================================
create or replace function private.policy_is_real(p_text text) returns boolean
language sql
immutable
security definer
set search_path = ''
as $$
  select p_text is not null
     and p_text ~ '[A-Za-z0-9]'
$$;

-- ===========================================================================
-- 2 - THE NORMALISER: a policy number that is not real is stored as MISSING
--
-- The body of private.vehicles_policy_normalise() of 101500 - copied as it
-- is, with ONE change: the test of the blank is the predicate and not
-- private.visible_text().
-- ===========================================================================
-- the trigger of the normaliser stays exactly as it is (the BEFORE
-- INSERT OR UPDATE trigger on the vehicles) - only the body of the
-- function changes.
create or replace function private.vehicles_policy_normalise() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.git_policy_number is not null
     and not private.policy_is_real(new.git_policy_number) then
    new.git_policy_number := null;
  end if;

  return new;
end
$$;

-- ===========================================================================
-- 2b - THE EXISTING ROWS are cleaned with the SAME predicate
--
-- The guard of the vehicle (the trigger transporter_vehicles_trg_guard,
-- which is an AFTER UPDATE trigger) re-checks the legs of the vehicle when
-- the policy changes: a truck whose policy number becomes MISSING would be
-- refused by that guard ('GIT: missing policy').  ONLY that ONE trigger is
-- switched off, for that ONE statement, and it is switched on again right
-- after it.  No other trigger is touched.
-- ===========================================================================
alter table public.transporter_vehicles disable trigger transporter_vehicles_trg_guard;

update public.transporter_vehicles
   set git_policy_number = null
 where git_policy_number is not null
   and not private.policy_is_real(git_policy_number);

alter table public.transporter_vehicles enable trigger transporter_vehicles_trg_guard;

-- ===========================================================================
-- 3 - THE ASSIGNMENT: private.git_check_leg()
--
-- The body of 101100 - copied as it is, with ONE change: the policy
-- number is tested with the predicate and not with the test of the locale.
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
  if not private.policy_is_real(v_policy)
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
-- 4 - THE SNAPSHOT OF A DELIVERED LEG: private.git_assert_delivered_leg()
--
-- The body of 101300 - copied as it is, with ONE change: the policy number
-- of the snapshot is tested with the predicate.
-- ===========================================================================
create or replace function private.git_assert_delivered_leg(p_leg_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_status  text;
  v_vehicle uuid;
  v_policy  text;
  v_cover   numeric;
  v_expiry  date;
  v_date    date;
  v_value   numeric;
begin
  select l.status, l.vehicle_id, l.git_snapshot_policy_number,
         l.git_snapshot_cover_limit_zar, l.git_snapshot_expiry,
         l.delivery_date, lo.load_value_zar
    into v_status, v_vehicle, v_policy, v_cover, v_expiry, v_date, v_value
    from public.legs l
    join public.loads lo on lo.id = l.load_id
   where l.id = p_leg_id;

  -- the leg is gone (or it never existed): nothing to judge
  if not found then
    return;
  end if;

  -- ONLY a DELIVERED leg is judged: a CANCELLED leg is exempt and a plain
  -- cancel always works
  if v_status is distinct from 'delivered' then
    return;
  end if;

  -- (1) a delivered leg HAS a truck
  if v_vehicle is null then
    raise exception 'GIT: the leg has no truck';
  end if;

  -- (2) the snapshot of a delivery is NOT empty: a blank policy number, a
  -- missing cover or a missing expiry is no cover at all
  if v_policy is null
     or not private.policy_is_real(v_policy)
     or v_cover is null
     or v_expiry is null then
    raise exception 'GIT: the delivery of the leg % needs the cover of its truck', p_leg_id;
  end if;

  -- (3) the cover has to be a finite number (PostgreSQL ranks NaN above every
  -- number, so "value > cover" would be FALSE for a NaN cover)
  if v_cover <> v_cover or v_cover < 0 or v_cover >= 'Infinity' then
    raise exception 'GIT: invalid cover limit';
  end if;

  -- (4) an override that MATCHES approves the value and the day - it never
  -- repairs a missing or an invalid snapshot (the checks above come first)
  if private.git_override_covers(p_leg_id, v_vehicle, v_value, v_date) then
    return;
  end if;

  -- (5) the expiry of the snapshot against the DAY OF THE DELIVERY
  if v_date is null or v_expiry < v_date then
    raise exception 'GIT: expires before delivery';
  end if;

  -- (6) the load has to have a value
  if v_value is null then
    raise exception 'GIT: missing load value';
  end if;

  -- (7) the value of the load within the cover of the snapshot
  if v_value > v_cover then
    raise exception 'GIT: load value exceeds cover';
  end if;
end
$$;

-- ===========================================================================
-- 5 - THE MATCHER: private.git_override_covers()
--
-- The body of 101500 - copied as it is, with TWO changes: the granted
-- policy number and the LIVE policy number of the truck are tested with
-- the predicate.  The LIVE policy matching stays (the decision of the
-- owner) and the rule of the round 7 about the DAY of the grant stays as
-- it is.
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
       -- the grant NAMES the truck and it is the truck of the leg
       and o.granted_vehicle_id is not null
       and o.granted_vehicle_id = p_vehicle_id
       -- THE REVIEW ROUND 7 (S1): a grant with NO day matches NOTHING - the
       -- IS NOT DISTINCT FROM of the round 3 is GONE
       and o.granted_delivery_date is not null
       and o.granted_delivery_date = p_delivery_date
       -- the amount of the grant
       and p_value is not null
       and o.granted_value_zar is not null
       and p_value <= o.granted_value_zar
       -- THE REVIEW ROUND 7 (M2): the granted policy number holds a real
       -- letter or a digit - a BLANK policy number is no policy number
       and o.granted_policy_number is not null
       and private.policy_is_real(o.granted_policy_number)
       and o.granted_cover_limit_zar is not null
       and o.granted_policy_expiry is not null
       and exists (select 1
                     from public.transporter_vehicles v
                    where v.id = o.granted_vehicle_id
                      -- THE REVIEW ROUND 7 (M2): the LIVE policy number holds
                      -- a real letter or a digit as well
                      and v.git_policy_number is not null
                      and private.policy_is_real(v.git_policy_number)
                      and v.git_cover_limit_zar is not null
                      and v.git_expiry is not null
                      and v.git_policy_number    = o.granted_policy_number
                      and v.git_cover_limit_zar = o.granted_cover_limit_zar
                      and v.git_expiry           = o.granted_policy_expiry)
  )
$$;

-- ===========================================================================
-- 6 - THE SNAPSHOT OF A DELIVERED LEG (the edit of a closed leg):
--      private.git_check_leg_cover()
--
-- The body of 100700 - copied as it is, with ONE change: the policy number
-- of the snapshot is tested with the predicate.
-- ===========================================================================
create or replace function private.git_check_leg_cover(
  p_leg_id        uuid,
  p_delivery_date date,
  p_value         numeric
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
  select l.git_snapshot_policy_number,
         l.git_snapshot_cover_limit_zar,
         l.git_snapshot_expiry
    into v_policy, v_cover, v_expiry
    from public.legs l
   where l.id = p_leg_id;

  -- a leg without a snapshot carries NO COVER of the delivery date: the check
  -- fails closed (the override of THAT leg is the way through)
  if v_cover is null
     or v_expiry is null
     or not private.policy_is_real(v_policy) then
    raise exception 'GIT: no cover for the delivery date';
  end if;

  -- the expiry of the snapshot is judged against the DELIVERY DATE
  if p_delivery_date is null or v_expiry < p_delivery_date then
    raise exception 'GIT: expires before delivery';
  end if;

  if p_value is null or p_value > v_cover then
    raise exception 'GIT: the cargo value exceeds the cover of the delivery date';
  end if;
end
$$;

-- ===========================================================================
-- 7 - THE SWAP OF A CLOSED LEG: private.delivered_leg_git_check()
--
-- The body of 100700 - copied as it is, with ONE change: the LIVE policy
-- number of the NEW truck is tested with the predicate.
-- ===========================================================================
create or replace function private.delivered_leg_git_check(
  p_leg_id        uuid,
  p_load_id       uuid,
  p_old_vehicle   uuid,
  p_new_vehicle   uuid,
  p_delivery_date date,
  p_delivery_date_changed boolean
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
  v_value  numeric;
begin
  select lo.load_value_zar into v_value
    from public.loads lo
   where lo.id = p_load_id;

  -- a management override that is bound to this leg, this truck, this day and
  -- this amount lets the edit through (N2: it is NOT a presence flag any
  -- more)
  if private.git_override_covers(p_leg_id, p_new_vehicle, v_value, p_delivery_date) then
    return;
  end if;

  if v_value is null then
    raise exception 'GIT: missing load value';
  end if;

  -- the vehicle did not change: the snapshot of the delivery date decides
  -- (N3: the SAME function as the check of the closed load)
  if p_new_vehicle is not distinct from p_old_vehicle then
    perform private.git_check_leg_cover(p_leg_id, p_delivery_date, v_value);
    return;
  end if;

  -- the vehicle changed: the CURRENT policy of the NEW vehicle decides, at
  -- the delivery date of the leg.  There is no policy history, so the policy
  -- of today is the only one that can be judged - but it is judged at the
  -- DELIVERY DATE and NOT against today (item 6 of the round 1).
  if p_new_vehicle is null then
    raise exception 'GIT: missing policy';
  end if;

  select v.git_policy_number, v.git_cover_limit_zar, v.git_expiry
    into v_policy, v_cover, v_expiry
    from public.transporter_vehicles v
   where v.id = p_new_vehicle;

  if not private.policy_is_real(v_policy)
     or v_cover is null
     or v_expiry is null then
    raise exception 'GIT: missing policy';
  end if;

  if v_cover <> v_cover or v_cover < 0 or v_cover >= 'Infinity' then
    raise exception 'GIT: invalid cover limit';
  end if;

  if p_delivery_date is null or v_expiry < p_delivery_date then
    raise exception 'GIT: expires before delivery';
  end if;

  if v_value > v_cover then
    raise exception 'GIT: the cargo value exceeds the cover of the new vehicle';
  end if;
end
$$;

-- ===========================================================================
-- 8 - THE COUNT OF THE LEGS ON EVERY MOVE TO 'delivered':
--      private.loads_guard()
--
-- The body of 101500 - copied as it is, with ONE change: the count of the
-- legs runs on EVERY move to DELIVERED and not only on draft ->
-- delivered.  A CANCELLED leg carries no goods (the decision of Max of the
-- round 6) and is not counted here either.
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
  --
  -- THE REVIEW ROUND 7 (Max): a CANCELLED leg carries no goods - it is not
  -- counted here.
  if (new.status = 'active' and old.status is distinct from 'active')
     or (new.status = 'delivered' and old.status is distinct from 'delivered') then
    select count(*) into v_legs
      from public.legs
     where load_id = new.id
       and status is distinct from 'cancelled';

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
  --
  -- THE REVIEW ROUND 7 (Max): a CANCELLED leg is not checked here either.
  if new.status = 'active' and old.status is distinct from 'active' then
    for r in
      select id, seq, transporter_id, vehicle_id, delivery_date
        from public.legs
       where load_id = new.id
         and status is distinct from 'cancelled'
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
  --
  -- THE REVIEW ROUND 7 (Max): the legs that are cancelled are not counted.
  if new.status = 'delivered' and old.status is distinct from 'delivered' then
    select count(*) into v_legs
      from public.legs
     where load_id = new.id
       and status is distinct from 'cancelled';

    if v_legs = 0 then
      raise exception 'delivery refused: a load needs at least 1 leg, this load has none';
    end if;

    -- (b) THE MUST-FIX T - a load may not be DELIVERED while any leg of it
    -- has no truck: a leg without a truck has no cover and the snapshot of
    -- the delivery would be empty.
    --
    -- THE REVIEW ROUND 7 (Max): a cancelled leg carries no goods.
    select count(*) into v_truckless
      from public.legs
     where load_id = new.id
       and status is distinct from 'cancelled'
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
-- 9 - the privileges: the functions of the private schema are private to the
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
       and p.proname in ('policy_is_real', 'loads_git_invariant',
                         'git_override_covers', 'loads_guard',
                         'vehicles_policy_normalise', 'git_check_leg',
                         'git_assert_delivered_leg', 'git_check_leg_cover',
                         'delivered_leg_git_check')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
  end loop;
end
$$;

commit;
