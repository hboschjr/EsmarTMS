-- ---------------------------------------------------------------------------
-- 20261122100900_pr3_r2_override_named_grant.sql
--
-- PR3 - REVIEW ROUND 2, THE OWNER REVIEW OF N2 (cycle 3): AN OVERRIDE NAMES
-- THE TRUCK, THE VALUE AND THE DAY THAT IT APPROVES.
--
-- THE ROOT CAUSE (the finding of the owner, Tommy, of the fix of cycle 2):
--
--   the guard of the grant (private.git_overrides_granted_guard of 100800)
--   took EVERY one of the three values of the grant from the leg and from the
--   load AT THE MOMENT OF THE GRANT:
--
--     new.granted_vehicle_id    := v_vehicle;      -- the truck of the leg
--     new.granted_value_zar    := v_value;        -- the value of the load
--     new.granted_delivery_date := v_date;         -- the day of the leg
--
--   so an override could never PRE-APPROVE a truck (or a day) that is not on
--   the leg yet.  Two things broke with it:
--
--   * the PR1 behaviour was gone: "a management override lets the blocked
--     assignment through" (the test 20 of tests/08_git.sql) - a grant on a leg
--     WITHOUT a truck stores granted_vehicle_id = null and it covers no truck
--     at all, and the short-cover truck can not be assigned without a grant
--     that names it - a chicken-and-egg that no client could get out of;
--   * a grant could not name the day that it approves either, so the move of
--     a delivery date was only possible while the ordinary GIT rule allowed
--     it.
--
--   The root cause of the root cause: the SERVER owned the three values
--   completely, so the client could not say WHAT it was approving - and an
--   approval is a statement about a state that is not there yet.
--
-- THE DESIGN OF THE OWNER:
--
--   * the management MAY name each of the three values of the grant on the
--     insert:
--       - granted_vehicle_id    - the truck that the grant approves.  It has
--         to be a truck that EXISTS (the check is in the guard below);
--       - granted_value_zar    - the cargo value that the grant approves (a
--         number of at least 0 and finite - the CHECK constraint of 100800);
--       - granted_delivery_date - the day that the grant approves;
--   * a column that the client does NOT name is filled by the SERVER from the
--     leg and from the load at the moment of the grant: the truck of the leg,
--     the value of the load and the day of the leg.  A grant of a leg WITHOUT
--     a truck therefore still covers no truck at all;
--   * all three are FROZEN after the insert - they are what was granted, not a
--     field that anybody may move (the UPDATE branch of the guard);
--   * THE RULE OF THE COVER DOES NOT CHANGE (it is the rule of cycle 2 and it
--     is the rule of 100800, private.git_override_covers): an override covers a
--     leg ONLY while the leg is on the truck of the grant AND the leg
--     delivers on the day of the grant AND the value of the load is at most
--     the granted value.  No other exception: where the override does not
--     cover, the ordinary GIT rule applies and it refuses.
--
--   ONE shared function decides it - private.git_override_covers() - and every
--   place that honours an override uses it (private.git_check_leg of the open
--   leg, private.delivered_leg_git_check of the management edit of a closed
--   leg and private.loads_delivered_lock of the closed load).  That function
--   is NOT touched here: the binding of the grant is the same before and after
--   this migration.
--
-- WHAT HAPPENS TO THE ROWS THAT ARE ALREADY THERE: nothing changes.  The
-- rows that exist carry the truck, the value and the day of their leg at the
-- upgrade - they keep that binding.  They were granted for THAT state and
-- they cover THAT state.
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
-- 1 - the guard of the grant: the client MAY name the truck, the value and
--     the day, and every column that it does not name is filled by the server
--
-- On the INSERT:
--   * the truck: the truck that the client NAMES (it has to exist) or, when
--     the client names none, the truck of the leg;
--   * the value: the cargo value that the client NAMES (it may not be
--     negative and it may not be infinite) or, when the client names none,
--     the value of the load of the leg (a load without a value cannot be
--     granted at all);
--   * the day: the day that the client NAMES or, when the client names none,
--     the day of the leg.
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

  return new;
end
$$;

-- ===========================================================================
-- 2 - the comment of the columns says what they are
-- ===========================================================================
comment on column public.git_overrides.granted_vehicle_id is
  'the truck that the grant approves: the client may name it on the insert (it has to exist), otherwise the server stores the truck of the leg at the moment of the grant; it is frozen after the insert';

comment on column public.git_overrides.granted_value_zar is
  'the cargo value that the grant approves: the client may name it on the insert, otherwise the server stores the value of the load at the moment of the grant; it is frozen after the insert';

comment on column public.git_overrides.granted_delivery_date is
  'the day that the grant approves: the client may name it on the insert, otherwise the server stores the delivery date of the leg at the moment of the grant; it is frozen after the insert';

-- ===========================================================================
-- 3 - the privileges: the functions of the private schema are private to the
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
