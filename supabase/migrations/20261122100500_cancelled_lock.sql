-- ---------------------------------------------------------------------------
-- 20261122100500_cancelled_lock.sql
--
-- PR3 - ROUND 1 (Herman, 22 Nov 12:56 SAST): the CANCELLED LOCK.
--
-- Herman's decision: a CANCELLED load is FINISHED HISTORY, exactly like a
-- DELIVERED one: it is locked.  Before this file a cancelled load could be
-- changed, reopened and deleted by every role, a cancelled load could take a
-- new leg, a cancelled load could be re-activated with a cargo value that no
-- policy covered any more, and the open legs of a cancelled load stayed open
-- for ever - the cargo of a load that was cancelled in January was still
-- "planned" in June.
--
-- The items of this file:
--   * 1 - THE LIST: private.locked_statuses() = '{delivered,cancelled}'.
--     It is still the ONE list: every lock, close and edit path of PR3 reads
--     it (the lock of the leg, the lock of the load, the rule of the new leg,
--     the close of a load, the guard of the vehicle and the backfill below).
--     Nothing else hard-codes 'delivered' for the lock.
--   * 2 - THE CLOSE OF A LOAD: cancelling a load (an active or a draft load)
--     closes ALL of its OPEN legs in the same statement - they become
--     `cancelled` and they carry the server owned snapshot of their vehicle
--     (an EMPTY snapshot when the leg has no vehicle: no cover).  A leg that
--     was already delivered stays delivered: the delivery is history and it is
--     not rewritten by a cancellation.  (The close of a DELIVERED load keeps
--     the behaviour of PR3: the legs become `delivered`.)
--   * 3 - THE LOCK ITSELF: nothing has to be rewritten for the lock - the
--     lock of the leg and the lock of the load read the list, so a cancelled
--     load and a cancelled leg are refused for every role (no update, no
--     delete, no change of the status), no new leg goes into a cancelled load
--     and no cancelled load is ever reopened.  The MANAGEMENT exception is
--     the same as the one of the delivered load: a written reason per edit
--     (the override reason rule), the reason is stored NULL afterwards, the
--     GIT check against the cover of the delivery date (the snapshot) and an
--     audit_log row with the action `delivered_edit` (the name is NOT
--     changed - the audit of a locked row keeps the action it had).
--   * 4 - THE VEHICLES: the renewal of the cover of a vehicle whose leg is
--     closed is still STORED - a closed leg is not re-checked.  The hard-coded
--     list of the finished loads is replaced by the ONE list.
--   * 5 - THE BACKFILL of the legs of the loads that were ALREADY cancelled
--     before this migration: they become `cancelled` and they carry the
--     snapshot of their vehicle (an EMPTY snapshot when the leg has no
--     vehicle).  Without it the open legs of the cancelled loads of the
--     database would stay open - and a leg of a cancelled load would still
--     be editable.
--   * 6 - THE PRIVILEGES: the functions stay private to the server and the
--     two functions that the POLICIES read keep their explicit grants.
--
-- Root cause / reason: the lock of PR3 knew ONE finished status.  A cancelled
-- load was left editable: the roles could raise its value above every cover,
-- reopen it, delete its legs and add new ones to it, and the legs of a
-- cancelled load stayed 'planned' - the history of a cancelled load was
-- never closed.
--
-- Note for the PR of the loads (plan v3): the conversion of an LC into an ML
-- CANCELS the LC and carries its legs over to the ML.  With this lock that
-- conversion may NOT be a plain UPDATE of the legs of the cancelled LC (the
-- lock refuses it - the legs of a cancelled load are closed).  The conversion
-- has to move or copy the legs in a CONTROLLED server function that the lock
-- knows about (the same way the close of a load closes its legs).
-- ---------------------------------------------------------------------------
begin;

-- ---------------------------------------------------------------------------
-- 1 - THE LIST of the locked statuses
-- ---------------------------------------------------------------------------
create or replace function private.locked_statuses() returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['delivered','cancelled']::text[];
$$;

-- ---------------------------------------------------------------------------
-- 2 - THE CLOSE OF A LOAD closes its open legs with the status of the load
--
-- The legs are closed in the AFTER trigger of the load, so that the row of
-- the load is already stored.  The snapshot is NOT written here: the lock of
-- the leg takes it (the snapshot belongs to the server), so a leg without a
-- vehicle gets an EMPTY snapshot - no cover at all.
-- ---------------------------------------------------------------------------
create or replace function private.loads_close_legs() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = any (private.locked_statuses())
     and new.status is distinct from old.status then
    -- EVERY open leg of the load is closed with the status of the load: a
    -- load that is cancelled closes its legs as `cancelled` and a load that
    -- is delivered closes its legs as `delivered`.  A leg that is ALREADY
    -- closed stays as it is: a delivered leg is history and a cancellation
    -- does not rewrite it.
    update public.legs l
       set status = new.status
     where l.load_id = new.id
       and l.status <> all (private.locked_statuses());
  end if;

  return null;
end
$$;

-- ---------------------------------------------------------------------------
-- 3 - the LOCK ITSELF needs no new code
--
-- private.legs_delivered_lock and private.loads_delivered_lock read the ONE
-- list, so a cancelled leg and a cancelled load are refused for every role,
-- no new leg goes into a cancelled load (private.legs_no_new_leg reads the
-- list as well) and no cancelled load is reopened - not even by management,
-- not even with a reason.  The MANAGEMENT exception is the one of the
-- delivered load: a written reason per edit (the override reason rule), the
-- reason is stored NULL afterwards, the GIT check against the cover of the
-- delivery date (the snapshot - a leg without a snapshot carries NO cover
-- and the check fails closed, unless that leg has its own override) and an
-- audit_log row with the action `delivered_edit`.
--
-- The action name is NOT renamed: the audit of a locked row keeps the action
-- it had, so the tests of the delivered lock and the tests of the cancelled
-- lock read the same audit rows.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- 4 - the RENEWAL of the cover of a vehicle whose leg is closed succeeds
--
-- The guard of the vehicle skips the legs of a finished load and the closed
-- legs themselves - the ONE list replaces the hard-coded list.
-- ---------------------------------------------------------------------------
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

    -- a compliance document is the EVIDENCE of one transporter: the document
    -- would end up with another transporter than its truck (item 8 of the
    -- review round 1)
    if exists (select 1 from public.compliance_documents d where d.vehicle_id = new.id) then
      raise exception 'refused: a vehicle that a compliance document references may not be moved to another transporter';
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
         and lo.status <> all (private.locked_statuses())
         and l.status <> all (private.locked_statuses())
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

-- ---------------------------------------------------------------------------
-- 5 - the BACKFILL of the legs of the loads that were ALREADY cancelled
--
-- The legs of a load that was cancelled before this migration are closed
-- here: they become `cancelled` and the lock of the leg takes the snapshot
-- of their vehicle (an EMPTY snapshot when the leg has no vehicle).  A leg
-- that is already delivered stays delivered.
-- ---------------------------------------------------------------------------
update public.legs l
   set status = 'cancelled'
  from public.loads lo
 where lo.id = l.load_id
   and lo.status = 'cancelled'
   and l.status <> all (private.locked_statuses());

-- ---------------------------------------------------------------------------
-- 6 - the PRIVILEGES: the functions are private to the server
--
-- private.locked_statuses() and private.management_can_edit_delivered() are
-- read by the POLICIES of the lock - they run as the caller, so the office
-- roles have to be able to execute them.  The grant is explicit.
-- ---------------------------------------------------------------------------
do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'private'
       and p.proname in ('locked_statuses', 'management_can_edit_delivered',
                         'loads_close_legs', 'vehicles_guard')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
  end loop;
end
$$;

grant execute on function private.locked_statuses() to authenticated;
grant execute on function private.management_can_edit_delivered() to authenticated;

commit;
