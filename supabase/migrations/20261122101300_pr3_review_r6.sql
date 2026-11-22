-- ---------------------------------------------------------------------------
-- 20261122101300_pr3_review_r6.sql
--
-- PR3 - REVIEW ROUND 6 (Dennis, the review at head 9001b33): the must-fix T3
-- (the Management edit of a DELIVERED leg can leave it with no truck or with
-- an empty GIT snapshot) and the should-fix U2 (the text of the refusal of
-- the upgrade test).
--
-- THE ROOT CAUSE OF THE MUST-FIX (T3) - FOUR ROUTES, ONE HOLE:
--
--   1. private.legs_delivered_lock() runs the no-truck and the empty-snapshot
--      checks of the DELIVERY only on a STATUS change (101200:99-124); the
--      branch for a VEHICLE change on an already closed leg only re-takes the
--      snapshot (101200:125-135) and checks NOTHING.
--   2. private.legs_guard() returns before its checks for a leg that is
--      already closed (101200:273-277): the Management edit of a delivered
--      leg runs NO GIT check at all.
--   3. private.git_override_covers() matched a NULL granted truck to a NULL
--      truck (101100:249) and a NULL granted policy to a NULL LIVE policy
--      (101100:261-263, the IS NOT DISTINCT FROM): an override that names
--      NOTHING matched everything.
--   4. private.delivered_leg_git_check() therefore returned early for an
--      edit that has no cover at all, and the load that carried the leg was
--      never looked at again.
--
-- Each round patched ONE route.  MAX ordered ONE FINAL INVARIANT instead of
-- another route: a DELIVERED leg has a truck, a NON-EMPTY cover snapshot and
-- the value of its load within that cover (or within an override that
-- MATCHES it) - on EVERY save, whatever the route.
--
-- THE INVARIANT (the design of Kimi K3.1 Pro, ordered by Max):
--
--   * private.git_assert_delivered_leg(leg) is a READ-ONLY checker: it reads
--     the FINAL row of the leg and the value of its load and it refuses:
--       - a leg without a truck          -> 'GIT: the leg has no truck';
--       - a leg without a cover snapshot  -> 'GIT: the delivery of the leg %
--                                           needs the cover of its truck';
--       - an invalid (NaN, negative, infinite) cover -> 'GIT: invalid cover
--                                           limit';
--       - a snapshot whose expiry is before the day of the delivery
--                                        -> 'GIT: expires before delivery';
--       - a load without a value         -> 'GIT: missing load value';
--       - a value above the cover of the snapshot
--                                        -> 'GIT: load value exceeds cover'.
--     An override may APPROVE the value and the day - never a missing or an
--     invalid snapshot.
--   * private.git_override_covers() is STRICT: an override with NO truck or
--     NO policy (a NULL granted truck, a NULL granted policy number, cover
--     or expiry, or a NULL LIVE policy) NEVER matches.  The voiding and the
--     binding rules of the rounds 2, 3 and 4 (leg, day, amount, the policy
--     of the granted truck) stay exactly as they are.
--   * TWO CONSTRAINT TRIGGERS (NOT DEFERRABLE, FOR EACH ROW) judge the
--     STORED final rows at the end of the statement - after the ordinary
--     cascade of the close of a load and after every other trigger:
--       - legs_git_invariant : AFTER INSERT OR UPDATE ON public.legs, it
--         checks the final row of the leg;
--       - loads_git_invariant: AFTER UPDATE ON public.loads, it checks EVERY
--         delivered leg of the load - a value raise after a leg is delivered
--         has to be refused unless the cover or a MATCHING override allows
--         it.
--   * A CANCELLED leg is EXEMPT: a plain cancel always works.
--
-- THE SNAPSHOT IS THE AUTHORITY: the final check of a delivered leg is made
-- against the server owned snapshot of the leg (the cover under which the
-- delivery happened), NOT against the live policy of its truck: a renewal, a
-- cut of the cover or a new policy number of a closed leg's truck does not
-- rewrite the history of the delivery.
--
-- THE CHOICE OF THE MIGRATION (Tommy): this is a NEW migration and the
-- committed files (101000, 101100, 101200) are NOT edited - the files that
-- were reviewed stay exactly as they were reviewed.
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
-- 1 - THE STRICT MATCHER: an override that names NOTHING matches NOTHING
--
-- The rules that stay (the rounds 2, 3 and 4):
--   * the override belongs to the leg (o.leg_id = p_leg_id);
--   * a VOIDED override counts for nothing (o.voided_at is null);
--   * the day of the grant is the day of the leg (IS NOT DISTINCT FROM);
--   * the amount of the grant covers the amount (p_value <= granted_value);
--   * the policy of the granted truck may not have changed since the grant.
--
-- The rules that are NEW (the review round 6):
--   * the grant NAMES a truck (o.granted_vehicle_id is not null) and it is
--     the truck of the leg (o.granted_vehicle_id = p_vehicle_id).  The NULL
--     = NULL match of the round 3 is GONE: a grant of a leg without a truck
--     covers NOTHING.
--   * the grant carries the POLICY of its truck (the three granted policy
--     columns) and the live policy of that truck is NOT NULL and UNCHANGED.
--     The IS NOT DISTINCT FROM of the round 3 is GONE: a grant of a truck
--     without a policy covers NOTHING.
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
       -- THE REVIEW ROUND 6: the grant NAMES a truck and it is the truck of
       -- the leg.  A grant without a truck covers NOTHING (the NULL = NULL
       -- match of the round 3 is GONE).
       and o.granted_vehicle_id is not null
       and o.granted_vehicle_id = p_vehicle_id
       -- the day of the grant
       and o.granted_delivery_date is not distinct from p_delivery_date
       -- the amount of the grant - no exception for a leg without a snapshot
       and p_value is not null
       and o.granted_value_zar is not null
       and p_value <= o.granted_value_zar
       -- THE REVIEW ROUND 6: the grant carries the POLICY of its truck, the
       -- live policy of that truck is not missing and it has not changed (the
       -- IS NOT DISTINCT FROM of the round 3 is GONE).
       and o.granted_policy_number is not null
       and o.granted_cover_limit_zar is not null
       and o.granted_policy_expiry is not null
       and exists (select 1
                     from public.transporter_vehicles v
                    where v.id = o.granted_vehicle_id
                      and v.git_policy_number    is not null
                      and v.git_cover_limit_zar is not null
                      and v.git_expiry           is not null
                      and v.git_policy_number    = o.granted_policy_number
                      and v.git_cover_limit_zar = o.granted_cover_limit_zar
                      and v.git_expiry           = o.granted_policy_expiry)
  )
$$;

-- ===========================================================================
-- 2 - THE CHECKER: the final rule of a DELIVERED leg
--
-- The function reads the STORED row (the row of the table, not the NEW of a
-- trigger): it judges what the database HOLDS after the statement.
--
-- The order of the refusals:
--   1. the leg has no truck;
--   2. the leg has no cover snapshot (a blank policy number, no cover or no
--      expiry) - the message of the delivery of the leg (101200:123);
--   3. the cover is not a finite number;
--   4. an override that MATCHES (leg, truck, day, amount, unchanged policy)
--      approves the value and the day - it never repairs a missing snapshot;
--   5. the expiry of the snapshot is before the day of the delivery;
--   6. the load has no value;
--   7. the value of the load is above the cover of the snapshot.
--
-- The date of the comparison is the DAY OF THE DELIVERY of the leg - never
-- the date of Johannesburg: the snapshot is the cover of the day of the
-- delivery.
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
     or v_policy !~ '[[:alnum:]]'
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
-- 3 - the TWO CONSTRAINT TRIGGERS
--
-- A constraint trigger that is NOT DEFERRABLE runs at the END of the
-- statement: it judges the STORED final rows, after the cascade of the
-- close of a load and after every other trigger - whatever the route was.
--
-- The trigger of the legs judges the final row of the leg; the trigger of
-- the loads judges EVERY delivered leg of the load (a value raise after a
-- leg is delivered is refused unless the cover or a MATCHING override
-- allows it).
-- ===========================================================================
create or replace function private.legs_git_invariant() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.git_assert_delivered_leg(new.id);
  return null;
end
$$;

create or replace function private.loads_git_invariant() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  -- a CANCEL is never blocked: a load that is cancelled has no delivered leg
  -- to judge (its open legs become `cancelled`) and a plain cancel always
  -- works
  if new.status = 'cancelled' then
    return null;
  end if;

  for r in
    select l.id
      from public.legs l
     where l.load_id = new.id
       and l.status = 'delivered'
     order by l.id
  loop
    perform private.git_assert_delivered_leg(r.id);
  end loop;

  return null;
end
$$;

create constraint trigger legs_git_invariant
  after insert or update on public.legs
  not deferrable
  for each row execute function private.legs_git_invariant();

create constraint trigger loads_git_invariant
  after update on public.loads
  not deferrable
  for each row execute function private.loads_git_invariant();

-- ===========================================================================
-- 4 - the privileges: the functions of the private schema are private to the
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
       and p.proname in ('git_override_covers', 'git_assert_delivered_leg',
                         'legs_git_invariant', 'loads_git_invariant')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
  end loop;
end
$$;

commit;
