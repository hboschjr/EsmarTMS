-- ---------------------------------------------------------------------------
-- 20261122101500_pr3_review_r7.sql
--
-- PR3 - REVIEW ROUND 7 (Dennis, the review at head 97bfe9a): the two
-- must-fixes of the round 6 (M1 and M2), the should-fix S1 and the decision
-- of Max about the CANCELLED legs.
--
-- THE ROOT CAUSE OF M1 (the invariant locks the load after a renewal and on
-- the legacy rows):
--
--   private.loads_git_invariant() (101400:86-106) re-judges EVERY delivered
--   leg of the load on EVERY UPDATE of the load - even when neither the value
--   nor the status changes - and private.git_override_covers() (101300:103-147)
--   compares a grant with the LIVE policy of the truck.  A routine renewal
--   therefore stops the grant from matching, the delivered leg of the load is
--   no longer covered and EVERY later write of the load (a notes edit, a plain
--   cancel, a delivery) is refused with 'GIT: load value exceeds cover'.  The
--   same happens on the LEGACY rows: a main-era delivered leg without a truck
--   ('GIT: the leg has no truck') and a legacy leg whose snapshot expires
--   before its delivery day.
--
-- THE FIX (the reading of the owner): the loop of the load runs ONLY when the
-- value of the cargo changes (new.load_value_zar is distinct from
-- old.load_value_zar), whatever the status of the load is.  A status change
-- with an unchanged value judges NOTHING NEW: the stored delivered legs and
-- the value of the load are the same and every leg that MOVES to delivered
-- is still judged by the legs constraint trigger (private.legs_git_invariant)
-- and by the legs guard.  The loop therefore still runs on a value raise, on
-- a cancel with a value change, on a value raise of a CANCELLED load that
-- holds a delivered leg (the intent of the round 6b) and on a delivery or an
-- activation that changes the value.  It does NOT run on a plain cancel (the
-- value is unchanged), on a notes-only edit and on a status change with the
-- value unchanged - a status change with an unchanged value judges nothing
-- new, and judging it is exactly what blocked the delivery after a renewal.
--
-- THE OPEN QUESTION FOR MAX: the grant still matches the LIVE policy of the
-- truck, so a VALUE change after a renewal still needs a FRESH grant (the
-- rule fails closed).  Whether a grant of an ALREADY DELIVERED leg has to
-- match the SNAPSHOT policy of the leg ('the snapshot is the authority') is
-- NOT decided by this migration.
--
-- THE ROOT CAUSE OF M2 (a grant bound to a blank policy still matches):
--
--   private.git_override_covers() (101300:134-145) checks the granted and the
--   live policy number against NULL only - a policy number of spaces is not
--   NULL, so a grant that names a BLANK policy matches a truck whose policy
--   number is blank and the value of the load may be raised over the cover.
--   The grant copies the live policy as it is (101100:198-207) and a policy
--   number of spaces could be saved on a truck.
--
-- THE FIX (three parts):
--   1. a policy number that holds NO VISIBLE CHARACTER is stored as MISSING:
--      a BEFORE INSERT OR UPDATE trigger normalises it (the whitespace of
--      every kind, the tab, the newline, the no-break space U+00A0, the zero
--      width characters U+200B, U+200C, U+200D, U+2060, U+FEFF - the same
--      test as private.visible_text(), the house test of the blank payment
--      schedule of 100100);
--   2. the matcher requires BOTH the granted and the live policy number to
--      hold a real letter or a digit (~ '[[:alnum:]]');
--   3. the EXISTING rows are normalised by this migration - the guard of the
--      vehicle (the trigger transporter_vehicles_trg_guard) would refuse the
--      change of a truck whose policy loses its cover, so ONLY that trigger
--      is switched off for that ONE statement.
--
-- THE ROOT CAUSE OF S1 (a grant with a NULL day matched a leg with a NULL
-- day): the matcher compared the day with IS NOT DISTINCT FROM (101300:126).
-- A grant with NO day matches NOTHING now.
--
-- THE DECISION OF MAX (the round 6, Q4): a CANCELLED leg carries no goods.
-- The leg count (an LC needs exactly 1 leg, an ML at least 2), the
-- activation loop (every leg needs a transporter, a truck and a day), the
-- 'a load needs at least 1 leg' and the 'no truckless leg at delivery'
-- checks count only the legs that are NOT cancelled.  Everything else of
-- private.loads_guard() stays exactly as it was.
--
-- THE UPGRADE AUDIT (Dennis): this migration raises a NOTICE with the count
-- (and the first 50 leg ids) of the delivered legs that ALREADY break the
-- invariant - a leg without a truck, a leg with an empty snapshot, a leg
-- whose value is above the cover of its snapshot without a matching
-- override.  NO row is changed by the audit.
--
-- THE CHOICE OF THE MIGRATION (Tommy): this is a NEW migration and the
-- committed files (101000 - 101400) are NOT edited - the files that were
-- reviewed stay exactly as they were reviewed.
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
-- 1 - THE INVARIANT OF THE LOADS: the loop runs on a CHANGE OF THE VALUE
--
-- The loop of the round 6b is the same, but it is guarded by ONE condition:
-- the value of the cargo changed.  The status of the load is NOT read.
-- ===========================================================================
create or replace function private.loads_git_invariant() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  -- THE REVIEW ROUND 7 (M1): the load is judged ONLY when the value of the
  -- cargo changes.  A plain cancel (the value is unchanged), a notes-only
  -- edit and a status change with an unchanged value judge NOTHING NEW: the
  -- stored delivered legs and the value of the load are the same and every
  -- leg that MOVES to delivered is judged by the legs constraint trigger.
  if new.load_value_zar is distinct from old.load_value_zar then
    for r in
      select l.id
        from public.legs l
       where l.load_id = new.id
         and l.status = 'delivered'
       order by l.id
    loop
      perform private.git_assert_delivered_leg(r.id);
    end loop;
  end if;

  return null;
end
$$;

-- ===========================================================================
-- 2 - THE MATCHER: a BLANK policy matches NOTHING and a NULL day matches
--      NOTHING
--
-- The rules that stay (the rounds 2, 3, 4 and 6): the override belongs to
-- the leg, a voided override counts for nothing, the grant names the truck
-- of the leg, the amount of the grant covers the amount and the policy of
-- the granted truck may not have changed since the grant.
--
-- The rules that are NEW:
--   * the grant carries a policy number that holds a real letter or a digit
--     (a blank policy number is no policy number at all);
--   * the LIVE policy of that truck holds a real letter or a digit as well;
--   * the grant carries a DAY and that day is the day of the leg (a NULL
--     day matches NOTHING - the should-fix S1).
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
       and o.granted_policy_number ~ '[[:alnum:]]'
       and o.granted_cover_limit_zar is not null
       and o.granted_policy_expiry is not null
       and exists (select 1
                     from public.transporter_vehicles v
                    where v.id = o.granted_vehicle_id
                      -- THE REVIEW ROUND 7 (M2): the LIVE policy number holds
                      -- a real letter or a digit as well
                      and v.git_policy_number is not null
                      and v.git_policy_number ~ '[[:alnum:]]'
                      and v.git_cover_limit_zar is not null
                      and v.git_expiry is not null
                      and v.git_policy_number    = o.granted_policy_number
                      and v.git_cover_limit_zar = o.granted_cover_limit_zar
                      and v.git_expiry           = o.granted_policy_expiry)
  )
$$;

-- ===========================================================================
-- 3 - A BLANK POLICY NUMBER IS STORED AS MISSING
--
-- The policy number of a truck that holds NO VISIBLE CHARACTER is no policy
-- number at all: the GIT check of a truck without a policy FAILS CLOSED (the
-- check of 101100:354) and a grant that names such a policy must never
-- match.  The trigger is BEFORE INSERT OR UPDATE: the row that is stored
-- holds NULL.
--
-- The test of the blank is private.visible_text() - the house test of the
-- blank payment schedule (100100): the whitespace of every kind (the space,
-- the tab, the newline, the CRLF, the no-break space U+00A0, the em space,
-- U+0085) and the characters that are invisible and no whitespace at all
-- (U+200B, U+200C, U+200D, U+2060, U+180E, U+FEFF, U+00AD) are stripped and
-- a text that is visible needs a letter or a digit.
-- ===========================================================================
create or replace function private.vehicles_policy_normalise() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.git_policy_number is not null
     and private.visible_text(new.git_policy_number) = '' then
    new.git_policy_number := null;
  end if;

  return new;
end
$$;

create trigger transporter_vehicles_trg_policy_normalise
  before insert or update on public.transporter_vehicles
  for each row execute function private.vehicles_policy_normalise();

-- ---------------------------------------------------------------------------
-- 3b - the EXISTING rows are normalised
--
-- The guard of the vehicle (the trigger transporter_vehicles_trg_guard, which
-- is an AFTER UPDATE trigger) re-checks the legs of the vehicle when the
-- policy changes: a truck whose policy number becomes MISSING would be
-- refused by that guard ('GIT: missing policy').  ONLY that ONE trigger is
-- switched off, for that ONE statement, and it is switched on again right
-- after it.  No other trigger is touched.
-- ---------------------------------------------------------------------------
alter table public.transporter_vehicles disable trigger transporter_vehicles_trg_guard;

update public.transporter_vehicles
   set git_policy_number = null
 where git_policy_number is not null
   and private.visible_text(git_policy_number) = '';

alter table public.transporter_vehicles enable trigger transporter_vehicles_trg_guard;

-- ===========================================================================
-- 4 - MAX'S DECISION: A CANCELLED LEG CARRIES NO GOODS
--
-- The body of private.loads_guard() of 101100:497-645 - copied as it is,
-- with ONE change: the leg count, the activation loop, the 'at least 1 leg'
-- and the 'no truckless leg at delivery' checks count only the legs that are
-- NOT cancelled.  Everything else (the loadcon, the kind, the server stamps,
-- the cancel with a change of the value and the re-check of the value) stays
-- exactly as it was.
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
     or (new.status = 'delivered' and old.status = 'draft') then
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
-- 5 - THE UPGRADE AUDIT (Dennis): the delivered legs that ALREADY break the
--      invariant
--
-- The audit reads the STORED rows and it changes NOTHING.  It reports:
--   * a delivered leg without a truck;
--   * a delivered leg with an EMPTY snapshot (a blank policy number, no
--     cover or no expiry);
--   * a delivered leg whose load has no value;
--   * a delivered leg whose value is above the cover of its snapshot and
--     without a MATCHING override.
-- ===========================================================================
do $$
declare
  v_count int;
  v_ids   text;
begin
  select count(*)
    into v_count
    from public.legs l
    join public.loads lo on lo.id = l.load_id
   where l.status = 'delivered'
     and (l.vehicle_id is null
          or l.git_snapshot_policy_number is null
          or l.git_snapshot_policy_number !~ '[[:alnum:]]'
          or l.git_snapshot_cover_limit_zar is null
          or l.git_snapshot_expiry is null
          or lo.load_value_zar is null
          or (lo.load_value_zar > l.git_snapshot_cover_limit_zar
              and not private.git_override_covers(l.id, l.vehicle_id,
                                                 lo.load_value_zar,
                                                 l.delivery_date)));

  select coalesce(string_agg(x.id::text, ', '), '') into v_ids
    from (select l.id
            from public.legs l
            join public.loads lo on lo.id = l.load_id
           where l.status = 'delivered'
             and (l.vehicle_id is null
                  or l.git_snapshot_policy_number is null
                  or l.git_snapshot_policy_number !~ '[[:alnum:]]'
                  or l.git_snapshot_cover_limit_zar is null
                  or l.git_snapshot_expiry is null
                  or lo.load_value_zar is null
                  or (lo.load_value_zar > l.git_snapshot_cover_limit_zar
                      and not private.git_override_covers(l.id, l.vehicle_id,
                                                         lo.load_value_zar,
                                                         l.delivery_date)))
           order by l.id
           limit 50) x;

  if v_count > 0 then
    raise notice 'PR3 round 7: % delivered leg(s) already break the GIT invariant - the first 50 leg ids: %',
                 v_count, v_ids;
  else
    raise notice 'PR3 round 7: no delivered leg breaks the GIT invariant';
  end if;
end
$$;

-- ===========================================================================
-- 6 - the privileges: the functions of the private schema are private to the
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
       and p.proname in ('loads_git_invariant', 'git_override_covers',
                         'loads_guard', 'vehicles_policy_normalise')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
  end loop;
end
$$;

commit;
