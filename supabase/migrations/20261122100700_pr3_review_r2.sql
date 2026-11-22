-- ---------------------------------------------------------------------------
-- 20261122100700_pr3_review_r2.sql
--
-- PR3 - REVIEW ROUND 2 (Dennis, the review at head ebd19d8): the SIX
-- must-fixes N1, N2, N3, N4, N6 (N5 was a test fix - the tests of the review
-- round 1 asserted nothing - and it is in the tests, not in a migration).
--
-- THE ROOT CAUSE OF EVERY MUST-FIX (one line each):
--
--   N1 - private.legs_delivered_lock() fires on the UPDATE and on the DELETE
--        ONLY: the INSERT path of a leg checked neither the status of the leg
--        nor the three `git_snapshot_*` columns.  A leg could be BORN
--        'delivered' (or 'cancelled') and could carry a FORGED snapshot
--        (99 999 999) - and that forged cover carried a raise of the value of
--        the load that the real cover of the truck would have refused.
--        FIX: a BEFORE INSERT guard of the legs (private.legs_insert_guard):
--        a leg may not be born closed, the three columns of the snapshot are
--        the SERVER's (an insert that carries one of them is refused and the
--        three are set to NULL on EVERY insert - the snapshot is taken at the
--        close of the load and re-taken on a swap of the truck).
--        (the refusal of a new leg on a CLOSED load is already there:
--         private.legs_no_new_leg() of 100300 - it is kept.)
--
--   N2 - an override was a PRESENCE FLAG and not a BINDING: private.
--        delivered_leg_git_check() returned early when ANY row of
--        public.git_overrides existed for the leg, and the check of the closed
--        load skipped the leg as well.  One override (granted for 600k on a
--        500k-cover truck) carried a swap of the truck onto a truck without
--        any policy, a raise of the value to 50M and a move of the delivery
--        date by 400 days.
--        FIX: a row of public.git_overrides records what it was GRANTED FOR -
--        the truck of the leg, the value of the load and the delivery date of
--        the leg AT THE MOMENT OF THE GRANT (granted_vehicle_id,
--        granted_value_zar, granted_delivery_date).  The server sets the
--        three (the client values are overwritten) and they are FROZEN
--        afterwards.  ONE shared function -
--        private.git_override_covers(p_leg_id, p_vehicle_id, p_value,
--        p_delivery_date) - decides whether an override covers a leg for a
--        truck, an amount and a day, and EVERY place that honours an
--        override uses it (private.git_check_leg, private.delivered_leg_git_check
--        and private.loads_delivered_lock).
--
--   N3 - private.loads_delivered_lock() kept its OWN copy of the GIT rule and
--        compared only the cover of the snapshot: it never compared the
--        EXPIRY of the snapshot with the delivery date of the leg.  The
--        backfill of the pre-PR3 data can leave a snapshot that expires
--        before the delivery date, and the value of such a load could be
--        raised.
--        FIX: ONE shared function - private.git_check_leg_cover(p_leg_id,
--        p_delivery_date, p_value) - judges the cover of the snapshot (it is
--        present, its expiry is not before the delivery date and the value is
--        under the cover) and BOTH the leg path and the load path use it.
--        A NULL snapshot fails closed.
--
--   N4 - private.compliance_document_guard() read the transporter of the
--        vehicle (or of the driver) WITHOUT a row lock: under READ COMMITTED
--        a concurrent move of the truck (or of the driver) and a concurrent
--        insert of a compliance document BOTH committed, and the document
--        landed on the OLD transporter.
--        FIX: the guard takes a row lock on the vehicle (and on the driver)
--        BEFORE it reads the transporter - `FOR SHARE`.  The choice and the
--        reason: FOR SHARE conflicts with the FOR NO KEY UPDATE that an
--        UPDATE of the transporter takes (a move of a truck changes no key),
--        so the move and the document are serialised: the move waits for the
--        document and the document waits for the move, and the loser of the
--        race is refused (the document lands on the transporter that the
--        truck has at that moment, or the move is refused because a document
--        references the row).  The move guard re-checks the documents AFTER
--        its own row lock, and every statement of a plpgsql function takes a
--        FRESH snapshot under READ COMMITTED, so the document that is
--        committed while the move waits IS seen.
--
--   N6 - the migration 100600 normalises only the NEW writes and has NO
--        backfill, and the upgrade test stopped at 100500: a legacy blank
--        payment schedule (a tab, a no-break space) was still blank after the
--        upgrade and it could not be confirmed any more.
--        FIX: the one line backfill below - the SAME blank test as 100600
--        (private.visible_text() = '') - stores every legacy blank schedule
--        as MISSING (NULL).
--        WHAT HAPPENS TO AN EXISTING CONFIRMATION: the rule of the guard of
--        the transporters clears the confirmation of a transporter whose
--        payment schedule CHANGED ("a changed payment schedule has to be
--        confirmed again").  The backfill changes the schedule of a legacy
--        blank row ('' or a tab or a no-break space) to NULL, so THE
--        CONFIRMATION OF THAT ROW IS CLEARED - the blank schedule was never a
--        confirmed schedule and it has to be confirmed again as the missing
--        schedule it is now.  A row with a REAL schedule is not touched at
--        all and keeps its confirmation.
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
-- 1 - N2: the three columns of the grant
-- ===========================================================================
alter table public.git_overrides
  add column granted_vehicle_id    uuid    null,
  add column granted_value_zar    numeric null,
  add column granted_delivery_date date    null;

-- ---------------------------------------------------------------------------
-- the BACKFILL of the rows that are already there: the grant of an existing
-- override is bound to the state of its leg AT THE UPGRADE (the truck of the
-- leg, the value of its load and its delivery date).
-- ---------------------------------------------------------------------------
update public.git_overrides o
   set granted_vehicle_id    = l.vehicle_id,
       granted_value_zar    = lo.load_value_zar,
       granted_delivery_date = l.delivery_date
  from public.legs l
  join public.loads lo on lo.id = l.load_id
 where l.id = o.leg_id;

-- ===========================================================================
-- 2 - N2: the SERVER sets the granted values and they are FROZEN
--
-- The trigger fires on the INSERT and on the UPDATE.  On the INSERT the three
-- values are taken from the leg and from the load of the leg - the values of
-- the client are OVERWRITTEN.  On the UPDATE they may not be changed at all.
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

  new.granted_vehicle_id    := v_vehicle;
  new.granted_value_zar    := v_value;
  new.granted_delivery_date := v_date;

  return new;
end
$$;

create trigger git_overrides_trg_granted
  before insert or update on public.git_overrides
  for each row execute function private.git_overrides_granted_guard();

-- ===========================================================================
-- 3 - N2: ONE shared function: does an override cover this leg for this
--         truck, this amount and this day?
--
-- The rule of the owner (Tommy, the review round 2):
--   * the truck of the leg is the truck of the grant - a swap of the leg onto
--     another truck is NOT covered by the override of the old truck.  A grant
--     on a leg WITHOUT a truck covers the assignment of a truck (that is the
--     override of the PR1 test "a management override lets the blocked
--     assignment through");
--   * the delivery date of the leg is the delivery date of the grant - a move
--     of the day is NOT covered;
--   * the amount: the cargo value of the load may not grow above the amount
--     of the grant.  The bound on the amount applies where the cargo was
--     ALREADY above the cover of the leg at the grant - that is the case
--     that the override is about (a load that is worth more than the cover
--     of the day).  Where the cargo was within the cover at the grant, the
--     override was granted for the TRUCK or for the DAY and the amount of
--     the load stays what the load says (the pre-PR3 behaviour of the
--     override, which the tests of the PR1 and of the PR3 keep - P3-06p,
--     P3R1-3e and P3R1-X15b).
-- A leg without a cover of its own (no snapshot) carries no bound on the
-- amount either: the override of that leg is the only cover of that leg.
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
       -- the truck of the grant (a grant on a leg without a truck covers the
       -- assignment of a truck)
       and (o.granted_vehicle_id is null
            or o.granted_vehicle_id = p_vehicle_id)
       -- the day of the grant
       and o.granted_delivery_date is not distinct from p_delivery_date
       -- the amount of the grant
       and (p_value is null
            or p_value <= o.granted_value_zar
            or not exists (select 1
                             from public.legs l
                            where l.id = p_leg_id
                              and l.git_snapshot_cover_limit_zar is not null
                              and o.granted_value_zar > l.git_snapshot_cover_limit_zar))
  )
$$;

-- ===========================================================================
-- 4 - N3: ONE shared function: does the snapshot of the leg cover the value
--         of the load at the delivery date?
--
-- The function RAISES the GIT exception of the rule that is broken (the
-- messages are the messages of the round 1):
--   * no snapshot (no policy number, no cover or no expiry) - 'no cover';
--   * the expiry of the snapshot is before the delivery date (or there is no
--     delivery date) - 'expires before delivery';
--   * the value is above the cover - 'the cargo value exceeds the cover'.
-- A NULL snapshot FAILS CLOSED.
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
     or coalesce(v_policy, '') !~ '[[:alnum:]]' then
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
-- 5 - N2 and N3: the GIT check of a management edit of a DELIVERED leg
--
-- The override is bound (private.git_override_covers) and the cover of the
-- snapshot is judged by the shared function of the item 4.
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

  if coalesce(v_policy, '') !~ '[[:alnum:]]'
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
-- 6 - N2 and N3: the LOAD lock
--
-- The value of the load is judged LEG BY LEG with the SAME two shared
-- functions as the leg path: the override of the leg (bound to the truck, the
-- day and the amount) and the cover of the snapshot of the leg (it is
-- present, its expiry is not before the delivery date and the cover is at
-- least the value).  The duplicate copy of the cover-only rule is GONE.
-- ===========================================================================
create or replace function private.loads_delivered_lock() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role   text := private.current_app_role()::text;
  v_reason text;
  v_value  numeric;
  r        record;
begin
  if tg_op = 'DELETE' then
    if old.status = any (private.locked_statuses()) then
      raise exception 'the load % is % and may not be deleted', old.id, old.status;
    end if;
    return old;
  end if;

  if old.status <> all (private.locked_statuses()) then
    -- the load was not closed before this change
    return new;
  end if;

  -- the load is closed: it may not be reopened, by anybody
  if new.status is distinct from old.status then
    raise exception 'the load % is % and may not be reopened', old.id, old.status;
  end if;

  if v_role <> 'management' then
    raise exception 'the load % is % and may not be changed by %', old.id, old.status, coalesce(v_role, 'a user without a role');
  end if;

  if not private.management_can_edit_delivered() then
    raise exception 'the load % is % and management may not change it (the switch is off)', old.id, old.status;
  end if;

  v_reason := new.edit_reason;
  if not private.visible_reason(v_reason) then
    raise exception 'the edit of the load % needs a reason', old.id;
  end if;

  new.edit_reason := null;

  -- the GIT check of the edit, against the cover of the DELIVERY DATE: the
  -- snapshot of the legs of the load
  if new.load_value_zar is distinct from old.load_value_zar then
    v_value := new.load_value_zar;

    -- EVERY LEG of the load is checked on its own: the cover of the delivery
    -- date of THAT leg (the snapshot) and the override of THAT leg.  An
    -- override of one leg does not carry the other legs of the load, and an
    -- override of a leg of ANOTHER load - even of the same transporter - carries
    -- nothing at all: the override of public.git_overrides names the leg it
    -- belongs to, and the edit of a load is judged leg by leg.
    for r in
      select l.id as leg_id, l.vehicle_id, l.delivery_date
        from public.legs l
       where l.load_id = new.id
    loop
      -- the override of THIS leg (bound to the truck, the day and the amount)
      -- lets the edit through
      if private.git_override_covers(r.leg_id, r.vehicle_id, v_value, r.delivery_date) then
        continue;
      end if;

      -- otherwise the snapshot of the leg decides - the SAME function as the
      -- leg path (N3: the expiry of the snapshot against the delivery date)
      perform private.git_check_leg_cover(r.leg_id, r.delivery_date, v_value);
    end loop;
  end if;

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
-- 7 - N2: the GIT check of an OPEN leg (private.git_check_leg)
--
-- The override is bound: it covers the leg only for the truck, the day and
-- the amount of the grant.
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
-- 8 - N1: the INSERT of a leg
--
-- The status and the snapshot belong to the SERVER on the INSERT as well:
--   * a leg may not be born 'delivered' (or 'cancelled');
--   * the three `git_snapshot_*` columns are the server's: an insert that
--     carries one of them is REFUSED and the three are NULL on every insert
--     (the snapshot is taken at the close of the load and re-taken on a swap
--     of the truck).
-- ===========================================================================
create or replace function private.legs_insert_guard() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- a leg is never born closed
  if new.status = any (private.locked_statuses()) then
    raise exception 'refused: a leg may not be born %', new.status;
  end if;

  -- the GIT snapshot belongs to the SERVER: a client may never write it
  if new.git_snapshot_policy_number is not null
     or new.git_snapshot_cover_limit_zar is not null
     or new.git_snapshot_expiry is not null then
    raise exception 'refused: the GIT snapshot of a leg belongs to the server';
  end if;

  -- the server owns the three columns on every insert
  new.git_snapshot_policy_number := null;
  new.git_snapshot_cover_limit_zar := null;
  new.git_snapshot_expiry := null;

  return new;
end
$$;

create trigger legs_trg_insert_guard
  before insert on public.legs
  for each row execute function private.legs_insert_guard();

-- ===========================================================================
-- 9 - N4: the compliance document takes a ROW LOCK on the vehicle and on the
--        driver before it reads their transporter
--
-- THE LOCK: `FOR SHARE`.  The reason: an UPDATE of the transporter of a
-- vehicle (a move) takes FOR NO KEY UPDATE - it changes no key - and FOR
-- SHARE conflicts with FOR NO KEY UPDATE, so the move and the document are
-- SERIALISED.  The winner of the race is the one that reads the state that
-- the other one leaves: the document lands on the transporter that the truck
-- has at that moment (and it is REFUSED when that is not the transporter of
-- the document), and the move is REFUSED when a document references the row.
-- FOR NO KEY UPDATE would work as well, but it is the stronger lock and it
-- would block the readers of the row for no reason.
-- ===========================================================================
create or replace function private.compliance_document_guard() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_transporter uuid;
begin
  if new.vehicle_id is not null then
    -- the ROW LOCK first, the transporter after it: under READ COMMITTED the
    -- SELECT re-reads the row when the lock is granted, so the transporter
    -- that is read is the transporter of the COMMITTED state
    select v.transporter_id into v_transporter
      from public.transporter_vehicles v
     where v.id = new.vehicle_id
       for share;

    if v_transporter is null then
      raise exception 'compliance document refused: the vehicle % does not exist', new.vehicle_id;
    end if;
    if v_transporter <> new.transporter_id then
      raise exception 'compliance document refused: the vehicle % belongs to another transporter', new.vehicle_id;
    end if;
  end if;

  if new.driver_id is not null then
    select d.transporter_id into v_transporter
      from public.transporter_drivers d
     where d.id = new.driver_id
       for share;

    if v_transporter is null then
      raise exception 'compliance document refused: the driver % does not exist', new.driver_id;
    end if;
    if v_transporter <> new.transporter_id then
      raise exception 'compliance document refused: the driver % belongs to another transporter', new.driver_id;
    end if;
  end if;

  return new;
end
$$;

-- ===========================================================================
-- 10 - N4: the move guard re-checks the documents AFTER its row lock
--
-- The guard of a vehicle (and of a driver) runs as a BEFORE trigger of the
-- UPDATE: the UPDATE holds the row lock of the row BEFORE the trigger runs,
-- and every statement of a plpgsql function takes a FRESH snapshot under
-- READ COMMITTED.  The document that is committed while the move waits for
-- the lock of the document IS therefore seen here, and the move is refused.
-- ===========================================================================
create or replace function private.vehicles_guard() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  -- the ROW LOCK of the moved row is taken again (the UPDATE holds it
  -- already): the documents are checked AFTER the lock, so a document that
  -- is committed while the move waits is seen
  perform 1
    from public.transporter_vehicles v
   where v.id = new.id
     for no key update;

  -- a vehicle that is on a leg may not be moved to another transporter: the
  -- legs of that vehicle would point at a vehicle of another transporter
  if new.transporter_id is distinct from old.transporter_id then
    if exists (select 1 from public.legs where vehicle_id = new.id) then
      raise exception 'refused: a vehicle that is on a leg may not be moved to another transporter';
    end if;

    -- a compliance document is the EVIDENCE of one transporter: the document
    -- would end up with another transporter than its truck (item 8)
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
         and lo.status not in ('cancelled', 'delivered')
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

create or replace function private.transporter_drivers_guard() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- the ROW LOCK of the moved row (the UPDATE holds it already): the
  -- documents are checked AFTER the lock
  perform 1
    from public.transporter_drivers d
   where d.id = new.id
     for no key update;

  if new.transporter_id is distinct from old.transporter_id then
    -- a compliance document is the EVIDENCE of one transporter: the document
    -- would end up with another transporter than its driver (item 8)
    if exists (select 1 from public.compliance_documents d where d.driver_id = new.id) then
      raise exception 'refused: a driver that a compliance document references may not be moved to another transporter';
    end if;
  end if;

  return new;
end
$$;

-- ===========================================================================
-- 11 - N6: the backfill of the legacy blank payment schedules
--
-- The ONE line backfill, with the SAME blank test as the migration 100600
-- (private.visible_text() strips the whitespace and the invisible characters
-- and a letter or a digit has to be left): a schedule that holds nothing
-- visible is stored as MISSING (NULL).
--
-- The confirmation of such a row is CLEARED by the guard of the transporters
-- (a changed payment schedule has to be confirmed again) - the confirmation
-- of a blank schedule is not a confirmation of a schedule.
-- ===========================================================================
update public.transporters
   set payment_schedule = null
 where payment_schedule is not null
   and private.visible_text(payment_schedule) = '';

-- ===========================================================================
-- 12 - the privileges: the new functions are private to the server
--
-- The global default-privileges revoke of 090000 took the PUBLIC EXECUTE away
-- from the functions that are created later, and no application role may
-- execute a function of the private schema - anon included.  The grants are
-- stated here anyway, so that the file stands on its own.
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
       and p.proname in ('git_overrides_granted_guard', 'git_override_covers',
                         'git_check_leg_cover', 'delivered_leg_git_check',
                         'loads_delivered_lock', 'git_check_leg',
                         'legs_insert_guard', 'compliance_document_guard',
                         'vehicles_guard', 'transporter_drivers_guard')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
  end loop;
end
$$;

commit;
