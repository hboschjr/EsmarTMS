-- ---------------------------------------------------------------------------
-- 20261122101200_pr3_review_r5.sql
--
-- PR3 - REVIEW ROUND 5 (Dennis, the review at head 2d087d6): the must-fix T2
-- (a truckless LEG can be closed on its own) and Max's added scope (a VOIDED
-- override counts for nothing at the delivery).
--
-- THE ROOT CAUSE OF EVERY FIX:
--
--   T2 - private.legs_guard() re-checks the GIT of an OPEN leg only when its
--        truck, its date or its transporter changes (101100:464-481), so a
--        STATUS-ONLY move of a leg to `delivered` ran NO GIT check at all.
--        The lock of the delivered leg then wrote an EMPTY snapshot for a leg
--        without a truck (100400:253-277) and the fail-closed branch of
--        private.git_check_leg() (101100:324-333) let a DRAFT through anyway.
--        A leg was therefore closed with no truck, no cover and no snapshot
--        (Dennis, p3r4b).
--        THE DESIGN OF THE OWNER (KISS):
--          (a) NO leg may move into `delivered` while it has NO truck - by
--              every route: the direct UPDATE of the leg and the close of the
--              load that cascades into its legs;
--          (b) the delivery of a leg always takes the server owned cover
--              snapshot and it FAILS CLOSED when that snapshot would be EMPTY
--              (the truck row is gone or its policy, its cover or its expiry
--              is NULL) - a delivery without a cover is not a delivery;
--          (c) a CANCEL is never blocked: an untouched draft, a draft with
--              truckless legs and an active load still cancel, and a leg that
--              moves to `cancelled` keeps its empty snapshot (no goods moved).
--
--   MAX'S SCOPE - a close of a load or of a leg with an UNCHANGED value does
--        not re-run the GIT check, so a load that was ACTIVATED under an
--        override that was later VOIDED (101100) could still be DELIVERED over
--        its cover (Dennis, S3, upgrade-from-r3-active).
--        THE FIX: the move of a leg to `delivered` (directly or through the
--        close of its load, from a draft or from an active load) runs the
--        normal GIT check private.git_check_leg(leg, load, the value of the
--        load, the truck of the leg, the date of the leg) - so a value above
--        the cover is refused unless a FRESH, valid (not voided, bound)
--        override covers it.  A CANCEL is not checked.  The edit of an
--        ALREADY DELIVERED leg keeps its own path and its own rules (the
--        guard returns before this check for a leg that is already closed).
--
-- THE CHOICE OF THE MIGRATION (Tommy): this is a NEW migration and the
-- committed files (101000, 101100) are NOT edited - the files that were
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
-- 1 - THE MUST-FIX T2: the close of a leg needs a truck and a cover
--
-- The function is the lock of the delivered leg and it owns the snapshot:
-- this is where the close of a leg is judged.
--
--   * (a) a leg that moves into `delivered` while it has NO truck is REFUSED
--     - the message is the message of the GIT check of a leg without a truck
--     ('GIT: the leg has no truck'), so that every refusal of this rule reads
--     the same;
--   * (b) the snapshot of a delivery may not be EMPTY: when the truck row is
--     gone or when its policy, its cover or its expiry is NULL, the delivery
--     is REFUSED.  A leg that moves to `cancelled` keeps its empty snapshot
--     (no goods moved, no cover needed).
-- ===========================================================================
create or replace function private.legs_delivered_lock() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role   text := private.current_app_role()::text;
  v_reason text;
begin
  if tg_op = 'DELETE' then
    if old.status = any (private.locked_statuses()) then
      raise exception 'the leg % is % and may not be deleted', old.id, old.status;
    end if;
    return old;
  end if;

  -- the GIT snapshot belongs to the SERVER: a client may never write it, by no
  -- role and with no reason (item 4).  The server writes it below, after
  -- this check.
  if new.git_snapshot_policy_number is distinct from old.git_snapshot_policy_number
     or new.git_snapshot_cover_limit_zar is distinct from old.git_snapshot_cover_limit_zar
     or new.git_snapshot_expiry is distinct from old.git_snapshot_expiry then
    raise exception 'refused: the GIT snapshot of the leg % belongs to the server', old.id;
  end if;

  -- the close of the leg: the server takes the snapshot of the vehicle of the
  -- leg (a leg without a vehicle gets an EMPTY snapshot - no cover)
  if new.status is distinct from old.status
     and new.status = any (private.locked_statuses()) then
    -- (a) THE MUST-FIX T2 - a leg that is DELIVERED has a truck.  A leg
    -- without a truck has no cover at all and its snapshot would be EMPTY, so
    -- the move into `delivered` is refused - by every route (the direct
    -- UPDATE of the leg and the close of the load that cascades into it).
    if new.status = 'delivered' and new.vehicle_id is null then
      raise exception 'GIT: the leg has no truck';
    end if;

    select v.git_policy_number, v.git_cover_limit_zar, v.git_expiry
      into new.git_snapshot_policy_number,
           new.git_snapshot_cover_limit_zar,
           new.git_snapshot_expiry
      from public.transporter_vehicles v
     where v.id = new.vehicle_id;

    -- (b) THE MUST-FIX T2 - the snapshot of a delivery FAILS CLOSED: a
    -- delivery whose cover would be EMPTY is refused.  A leg that moves to
    -- `cancelled` keeps its empty snapshot (no goods moved).
    if new.status = 'delivered'
       and (new.git_snapshot_policy_number is null
            or new.git_snapshot_cover_limit_zar is null
            or new.git_snapshot_expiry is null) then
      raise exception 'GIT: the delivery of the leg % needs the cover of its truck', new.id;
    end if;
  elsif old.status = any (private.locked_statuses())
        and new.vehicle_id is distinct from old.vehicle_id then
    -- the swap of a delivered leg: the server re-takes the snapshot from the
    -- NEW truck (its policy of today, judged at the delivery date)
    select v.git_policy_number, v.git_cover_limit_zar, v.git_expiry
      into new.git_snapshot_policy_number,
           new.git_snapshot_cover_limit_zar,
           new.git_snapshot_expiry
      from public.transporter_vehicles v
     where v.id = new.vehicle_id;
  end if;

  if old.status <> all (private.locked_statuses()) then
    -- the leg was not closed before this change
    return new;
  end if;

  -- the leg is closed: only MANAGEMENT, with the switch on and with a
  -- reason, may change it - and never its status
  if new.status is distinct from old.status then
    raise exception 'the leg % is % and may not be reopened', old.id, old.status;
  end if;

  if v_role <> 'management' then
    raise exception 'the leg % is % and may not be changed by %', old.id, old.status, coalesce(v_role, 'a user without a role');
  end if;

  if not private.management_can_edit_delivered() then
    raise exception 'the leg % is % and management may not change it (the switch is off)', old.id, old.status;
  end if;

  v_reason := new.edit_reason;
  -- a reason that holds ten VISIBLE characters and a letter or a digit (the
  -- rule of the override of the GIT check - item S2)
  if not private.visible_reason(v_reason) then
    raise exception 'the edit of the leg % needs a reason', old.id;
  end if;

  -- the reason is write only: it is stored NULL, so every edit needs a fresh
  -- reason
  new.edit_reason := null;

  -- the GIT check of the edit, against the cover of the delivery date
  perform private.delivered_leg_git_check(new.id, new.load_id,
                                          old.vehicle_id, new.vehicle_id,
                                          new.delivery_date, false);

  -- the audit trail of the edit
  insert into public.audit_log
    (actor, actor_role, table_name, record_id, action, old_data, new_data)
  values
    (auth.uid(), v_role, tg_table_name, new.id, 'delivered_edit',
     to_jsonb(old), to_jsonb(new) || jsonb_build_object('edit_reason', v_reason));

  return new;
end
$$;

-- ===========================================================================
-- 2 - MAX'S SCOPE: the delivery of a leg runs the GIT check
--
-- The check is the normal check of the leg (private.git_check_leg): the value
-- of the load has to be within the cover of the truck of the leg, or a FRESH,
-- valid (not voided, bound) override has to cover it.  A voided override
-- counts for nothing (101100), so a load that was activated under an override
-- that was voided afterwards may not be delivered over its cover.
--
-- The check runs on the move of a leg into `delivered` - directly (the
-- UPDATE of the leg) or through the close of its load (the cascade of the
-- load closes the legs in the same statement).  It does NOT run on a cancel
-- and it does NOT run on the edit of a leg that is already closed: the guard
-- returns before this check for a leg that is already closed, so the path and
-- the rules of the management edit of a delivered leg stay exactly as they
-- are.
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

    -- MAX'S SCOPE (the review round 5) - the DELIVERY of a leg runs the GIT
    -- check, whatever the status of its load was (a draft or an active load)
    -- and whatever the value of the load is (a close with an UNCHANGED value
    -- did not re-run the check, so a load that was activated under an
    -- override that was voided afterwards could still be delivered over its
    -- cover).
    if new.status = 'delivered' and old.status is distinct from 'delivered' then
      select l.load_value_zar into v_value
        from public.loads l
       where l.id = new.load_id;

      perform private.git_lock_leg(new.load_id, new.vehicle_id);
      perform private.git_check_leg(new.id, new.load_id, v_value,
                                   new.vehicle_id, new.delivery_date);
    end if;
  end if;

  return new;
end
$$;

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
       and p.proname in ('legs_delivered_lock', 'legs_guard')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
  end loop;
end
$$;

commit;
