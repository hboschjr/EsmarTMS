-- ---------------------------------------------------------------------------
-- 20261122100800_pr3_r2_override_binding.sql
--
-- PR3 - REVIEW ROUND 2, THE OWNER REVIEW OF N2 (cycle 2): A GIT OVERRIDE IS
-- BOUND TO ITS OWN TRUCK, ITS OWN VALUE AND ITS OWN DAY.
--
-- THE ROOT CAUSE (the finding of the owner, Tommy, of the fix of cycle 1):
--
--   private.git_override_covers() (of 100700) was a PRESENCE FLAG with a
--   half-hearted amount rule, and the amount rule itself was the loophole:
--
--     and (p_value is null
--          or p_value <= o.granted_value_zar
--          or not exists (select 1
--                           from public.legs l
--                          where l.id = p_leg_id
--                            and l.git_snapshot_cover_limit_zar is not null
--                            and o.granted_value_zar > l.git_snapshot_cover_limit_zar))
--
--   * the third branch says: the amount of the grant only binds when the
--     cargo was ALREADY above the cover of the snapshot at the grant.  The
--     snapshot of a leg is taken at the CLOSE of the load, so every OPEN leg
--     carries no snapshot: on every open load an override covered ANY
--     higher value.  A grant of 400 000 on a truck that covers 500 000
--     covered 50 000 000;
--   * and the truck of the grant was honoured with
--     `(o.granted_vehicle_id is null or o.granted_vehicle_id = p_vehicle_id)`:
--     a grant of a leg WITHOUT a truck (granted_vehicle_id is null) covered
--     ANY truck that was assigned later.
--
--   The root cause of the root cause: granted_value_zar was SERVER-SET from
--   the value of the load at the insert, so an override could never
--   pre-approve a higher value.  To keep the tests of the PR1 and of the PR3
--   green (P3-06p, P3R1-3e, P3R1-X15b) the fix of cycle 1 WEAKENED the amount
--   rule instead of fixing the model.  The model is fixed here.
--
-- THE DESIGN OF THE OWNER:
--
--   * granted_value_zar is the cargo value that Management APPROVES: the
--     client MAY name it on the insert (a number of at least 0 and finite);
--     when the client names none, the server stores the value of the load.
--     It is FROZEN after the insert - it is the amount that was approved and
--     not the amount of the day;
--   * granted_vehicle_id and granted_delivery_date stay the SERVER's: they
--     are taken from the leg at the moment of the grant (the values of the
--     client are overwritten) and they are frozen;
--   * an override covers a leg ONLY while
--       - the leg is on the truck of the grant (a grant of a leg WITHOUT a
--         truck does NOT cover a truck that is assigned later),
--       - the leg delivers on the day of the grant,
--       - the value of the load is at most the granted value.
--     No other exception: where the override does not cover, the ordinary
--     GIT rule applies (the cover of the snapshot, the cover of the policy of
--     the day) and it refuses.
--
--   ONE shared function decides it - private.git_override_covers() - and
--   every place that honours an override uses it (private.git_check_leg of
--   the open leg, private.delivered_leg_git_check of the management edit of
--   a closed leg and private.loads_delivered_lock of the closed load).
--
-- WHAT HAPPENS TO THE ROWS THAT ARE ALREADY THERE: the backfill of 100700
-- bound every existing override to the state of its leg at the upgrade (the
-- truck of the leg, the value of its load and its delivery date).  Those
-- rows keep their binding - an override that was granted before this
-- migration covers its own truck, its own value and its own day and nothing
-- else.  No row is changed here: the granted values of an existing row are
-- what the management approved then.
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
-- 1 - the granted value of an override
--
-- A CHECK constraint is the floor of the rule: the granted value is a cargo
-- value, so it may not be negative and it may not be infinite.  (The rows
-- that are already there carry the value of their load, and a cargo value
-- is never negative - the check of the loads says so.)
-- ===========================================================================
alter table public.git_overrides
  drop constraint if exists git_overrides_granted_value_check;

alter table public.git_overrides
  add constraint git_overrides_granted_value_check check (
    granted_value_zar is null
    or (granted_value_zar >= 0 and granted_value_zar < 'Infinity')
  );

comment on constraint git_overrides_granted_value_check on public.git_overrides is
  'the cargo value that the management approved: it may not be negative and it may not be infinite';

-- ===========================================================================
-- 2 - the guard of the granted values
--
-- On the INSERT:
--   * the truck and the day are the SERVER's (the values of the client are
--     overwritten);
--   * the value is the value that the client NAMES (the cargo value that the
--     management approves) or, when the client names none, the value of the
--     load of the leg.  A named value that is negative or infinite is
--     refused and a load without a value cannot be granted at all.
-- On the UPDATE: the three granted values are FROZEN - they are what was
-- granted and not a field that anybody may move.
-- ===========================================================================
create or replace function private.git_overrides_granted_guard() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_vehicle uuid;
  v_date    date;
  v_value   numeric;
begin
  if tg_op = 'UPDATE' then
    if new.granted_vehicle_id    is distinct from old.granted_vehicle_id
       or new.granted_value_zar    is distinct from old.granted_value_zar
       or new.granted_delivery_date is distinct from old.granted_delivery_date then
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

  -- the cargo value that the management APPROVES: the client may name it
  if new.granted_value_zar is not null then
    if new.granted_value_zar < 0 or new.granted_value_zar >= 'Infinity' then
      raise exception 'refused: the granted value of an override may not be negative or infinite';
    end if;
  else
    -- the client named none: the value of the load of the leg is granted
    if v_value is null then
      raise exception 'refused: the cargo value of the load is missing - the granted value of the override may not be missing';
    end if;
    new.granted_value_zar := v_value;
  end if;

  new.granted_vehicle_id    := v_vehicle;
  new.granted_delivery_date := v_date;

  return new;
end
$$;

-- ===========================================================================
-- 3 - ONE shared function: does an override cover this leg for this truck,
--         this amount and this day?
--
-- The rule of the owner, with NO other exception:
--   * the truck of the leg IS the truck of the grant - a grant of a leg
--     WITHOUT a truck covers a leg without a truck and it does NOT cover a
--     truck that is assigned later (that was the loophole of cycle 1);
--   * the day of the leg IS the day of the grant;
--   * the value of the load is at most the granted value - and that holds
--     for EVERY leg, also for an open leg without a snapshot (that was the
--     other loophole of cycle 1).
-- Where the override does not cover, the ordinary GIT rule applies and it
-- refuses.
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
       -- cover a truck that is assigned later)
       and o.granted_vehicle_id is not distinct from p_vehicle_id
       -- the day of the grant
       and o.granted_delivery_date is not distinct from p_delivery_date
       -- the amount of the grant - no exception for a leg without a snapshot
       and p_value is not null
       and o.granted_value_zar is not null
       and p_value <= o.granted_value_zar
  )
$$;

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
       and p.proname in ('git_overrides_granted_guard', 'git_override_covers')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
  end loop;
end
$$;

commit;
