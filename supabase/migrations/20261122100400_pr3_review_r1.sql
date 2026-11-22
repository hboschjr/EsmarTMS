-- ---------------------------------------------------------------------------
-- 20261122100400_pr3_review_r1.sql
--
-- PR3 - REVIEW ROUND 1 (Dennis, the review at head 77647925): the nine
-- must-fixes and the small should-fixes.
--
-- The items of this file, each with its ONE line root cause:
--
--   1 - the leg lock trusts the client settable GUC `tms.delivering`, so any
--       SQL session can reopen a delivered leg: the flag is used NOWHERE
--       (the close moves the legs from open to delivered, which the lock
--       allows anyway) and the lock refuses the change on its own;
--   2 - `edit_reason` is a stored column, so a value left by an earlier write
--       counts as the reason of a later edit: the column is stored NULL on
--       EVERY insert and EVERY update of the loads and the legs;
--   3 - `loads_close_legs` inner joins the transporter vehicles (a leg
--       without a vehicle stays open), the upgrade has no backfill and a NULL
--       snapshot fails open: the close delivers EVERY open leg, the migration
--       backfills the legs of the loads that were delivered before PR3 and a
--       NULL snapshot is NO COVER (the edit is refused unless that leg has its
--       own override);
--   4 - the three `git_snapshot_*` columns are ordinary writable columns and
--       are not re-taken on a truck swap: the columns belong to the SERVER
--       (a client may never write them) and the server re-takes them on a
--       management swap from the NEW truck;
--   5 - `p_delivery_date_changed` is unused, so a delivery date edit is not
--       checked against the expiry of the snapshot: the expiry of the
--       snapshot is judged against the DELIVERY DATE;
--   6 - the check of a delivered leg compares the expiry of the policy with
--       `current_date`: the cover of a delivery is the cover of the DELIVERY
--       DATE (the expiry >= the delivery date), never a test against today;
--   7 - `transporters_guard` lists only the old columns, so finance can
--       change the new columns: finance may change NOTHING but the two
--       payment schedule confirmation fields (a whitelist of the whole row,
--       so a column of the future is refused as well);
--   8 - moving a driver or a truck to another transporter is not checked
--       against the compliance documents, so a document may end up with
--       another transporter than its driver or its truck: the move is
--       REFUSED while a document references the driver or the truck;
--   9 - the blank payment schedule rule only trims the spaces: the rule uses
--       the same VISIBLE characters test as the reasons (the whitespace and
--       the invisible characters are stripped and a letter or a digit has to
--       be left);
--
--   S1 - the `bucket_id` of a compliance document may be changed: the bucket
--        is frozen (the object of a document is written once);
--   S2 - a one letter reason is a reason: the reason of a management edit
--        uses the override reason rule (ten visible characters and a letter
--        or a digit);
--   S3 - `app_users.created_at` is backdatable: the creation time belongs to
--        the server and it is frozen after the insert;
--   S4 - the bucket insert left a pre-existing public bucket public: the
--        insert sets `public = false` on a bucket that is already there;
--   S5 - `customers.name` has no nonblank check: the name has to hold a
--        letter or a digit.
--
-- Root cause / reason: the rules of the delivered lock of PR3 (D7) were
-- written for the happy path: the flag `tms.delivering` let the close of a
-- load through the lock of the leg, the columns of the lock were ordinary
-- columns, the checks compared the policy of today and the whitelist of
-- finance listed the columns that existed when it was written.
-- ---------------------------------------------------------------------------
begin;

-- ---------------------------------------------------------------------------
-- 1 - the VISIBLE characters, one test for the reasons and the schedules
--
-- The whitespace of every kind (a tab, a newline, a CRLF, a no-break space,
-- an em space, U+0085, ...) and the characters that are invisible and no
-- whitespace at all (U+200B, U+FEFF, U+2060, U+180E, U+200C, U+200D, U+00AD)
-- are stripped.  A text that is visible needs a letter or a digit.
-- ---------------------------------------------------------------------------
create or replace function private.visible_text(p_text text) returns text
language sql
immutable
set search_path = ''
as $$
  select regexp_replace(coalesce(p_text, ''),
    U&'[[:space:]\00a0\0085\1680\2000-\200b\2028\2029\202f\205f\3000\feff\2060\180e\200c\200d\00ad]',
    '', 'g');
$$;

-- a reason: ten visible characters and a letter or a digit (the rule of the
-- override of the GIT check, applied to the reason of a management edit)
create or replace function private.visible_reason(p_text text) returns boolean
language sql
immutable
set search_path = ''
as $$
  select length(private.visible_text(p_text)) >= 10
     and private.visible_text(p_text) ~ '[[:alnum:]]';
$$;

-- ---------------------------------------------------------------------------
-- 2 - the reason is write only: it is stored NULL on EVERY write
--
-- The trigger fires AFTER the lock of the delivered row (the name of the
-- trigger sorts after the name of the lock), so the audit trail of a
-- management edit still carries the reason that the edit was given.
-- ---------------------------------------------------------------------------
create or replace function private.edit_reason_reset() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.edit_reason := null;
  return new;
end
$$;

create trigger loads_trg_edit_reason_reset
  before insert or update on public.loads
  for each row execute function private.edit_reason_reset();

create trigger legs_trg_edit_reason_reset
  before insert or update on public.legs
  for each row execute function private.edit_reason_reset();

-- ---------------------------------------------------------------------------
-- 3 - the GIT check of a management edit of a DELIVERED leg
--
-- The cover of the DELIVERY DATE is the snapshot of the leg; a swap of the
-- vehicle is judged by the CURRENT policy of the NEW vehicle at the delivery
-- date of the leg.  A public.git_overrides row lets the edit through.
-- ---------------------------------------------------------------------------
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
  -- a management override lets the edit through
  if exists (select 1 from public.git_overrides o where o.leg_id = p_leg_id) then
    return;
  end if;

  select lo.load_value_zar into v_value
    from public.loads lo
   where lo.id = p_load_id;

  if v_value is null then
    raise exception 'GIT: missing load value';
  end if;

  -- the vehicle did not change: the snapshot of the delivery date decides
  if p_new_vehicle is not distinct from p_old_vehicle then
    select l.git_snapshot_policy_number,
           l.git_snapshot_cover_limit_zar,
           l.git_snapshot_expiry
      into v_policy, v_cover, v_expiry
      from public.legs l
     where l.id = p_leg_id;

    -- a leg without a snapshot carries NO COVER of the delivery date: the
    -- check fails closed (the override of THAT leg is the way through)
    if v_cover is null
       or v_expiry is null
       or coalesce(v_policy, '') !~ '[[:alnum:]]' then
      raise exception 'GIT: no cover for the delivery date';
    end if;

    -- the expiry of the snapshot is judged against the DELIVERY DATE (item 5:
    -- a delivery date edit is a GIT edit as well)
    if p_delivery_date is null or v_expiry < p_delivery_date then
      raise exception 'GIT: expires before delivery';
    end if;

    if v_value > v_cover then
      raise exception 'GIT: the cargo value exceeds the cover of the delivery date';
    end if;
    return;
  end if;

  -- the vehicle changed: the CURRENT policy of the NEW vehicle decides, at
  -- the delivery date of the leg.  There is no policy history, so the policy
  -- of today is the only one that can be judged - but it is judged at the
  -- DELIVERY DATE and NOT against today (item 6).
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

-- ---------------------------------------------------------------------------
-- 4 - the LEG lock
--
-- The snapshot belongs to the server: a client may never write it.  The server
-- takes it when the leg is closed and it re-takes it when the vehicle of a
-- delivered leg is swapped.
-- ---------------------------------------------------------------------------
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

  -- the GIT snapshot belongs to the SERVER: no client may write it, by no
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
    select v.git_policy_number, v.git_cover_limit_zar, v.git_expiry
      into new.git_snapshot_policy_number,
           new.git_snapshot_cover_limit_zar,
           new.git_snapshot_expiry
      from public.transporter_vehicles v
     where v.id = new.vehicle_id;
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

-- ---------------------------------------------------------------------------
-- 5 - the LOAD lock
--
-- The value of the load is judged LEG BY LEG: the cover of the delivery date
-- of THAT leg (the snapshot) and the override of THAT leg.  A leg without a
-- snapshot carries NO COVER and the edit is refused (item 3).
-- ---------------------------------------------------------------------------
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
    -- belongs to (private.git_check_leg), and the edit of a load is judged leg
    -- by leg.
    for r in
      select l.id as leg_id, l.git_snapshot_cover_limit_zar as cover
        from public.legs l
       where l.load_id = new.id
    loop
      if r.cover is null then
        -- a leg WITHOUT a snapshot carries no cover of the delivery date: the
        -- check fails closed (the override of THIS leg is the way through)
        if not exists (select 1
                         from public.git_overrides o
                        where o.leg_id = r.leg_id) then
          raise exception 'GIT: no cover for the delivery date';
        end if;
        continue;
      end if;

      if v_value is null or v_value > r.cover then
        -- the override of THIS leg lets the edit through
        if not exists (select 1
                         from public.git_overrides o
                        where o.leg_id = r.leg_id) then
          raise exception 'GIT: the cargo value exceeds the cover of the delivery date';
        end if;
      end if;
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

-- ---------------------------------------------------------------------------
-- 6 - CLOSING A LOAD delivers EVERY open leg of the load
--
-- The legs are delivered in the AFTER trigger of the load.  The lock of the
-- leg allows the step that closes the load (a leg that is open may become
-- delivered) - no flag and no session variable is needed (item 1).  The
-- snapshot of the leg is taken by the lock of the leg: the server owns it.
-- ---------------------------------------------------------------------------
create or replace function private.loads_close_legs() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = any (private.locked_statuses())
     and new.status is distinct from old.status then
    -- EVERY open leg of the load is closed - the leg without a vehicle too
    update public.legs l
       set status = 'delivered'
     where l.load_id = new.id
       and l.status is distinct from 'delivered';
  end if;

  return null;
end
$$;

-- ---------------------------------------------------------------------------
-- 7 - the legs of a CLOSED leg are not re-checked against the policy of today
--
-- The lock of the delivered leg judges the edit against the cover of the
-- DELIVERY DATE (the snapshot) and, on a swap, against the current policy of
-- the new truck at the delivery date.  The rule of PR1 (the policy of today)
-- would refuse a swap onto a truck whose policy covered the delivery date and
-- has expired since - item 6.
-- ---------------------------------------------------------------------------
create or replace function private.legs_guard() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind   text;
  v_status text;
  v_value  numeric;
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

-- ---------------------------------------------------------------------------
-- 8 - a truck that a compliance document references may not be moved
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

-- ---------------------------------------------------------------------------
-- 9 - a driver that a compliance document references may not be moved
-- ---------------------------------------------------------------------------
create or replace function private.transporter_drivers_guard() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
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

create trigger transporter_drivers_trg_guard
  before update on public.transporter_drivers
  for each row execute function private.transporter_drivers_guard();

-- ---------------------------------------------------------------------------
-- 10 - finance may confirm the payment schedule and NOTHING else
--
-- The whitelist is the WHOLE row: a column of the future is refused as well
-- (item 7).  The two fields of the confirmation are the only ones that finance
-- may change - and the guard of the transporters sets them to the user that
-- confirms anyway.
-- ---------------------------------------------------------------------------
create or replace function private.transporters_finance_guard() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text := private.current_app_role()::text;
begin
  if v_role = 'finance'
     and (to_jsonb(new) - 'payment_schedule_confirmed_by'
                        - 'payment_schedule_confirmed_at')
         is distinct from
         (to_jsonb(old) - 'payment_schedule_confirmed_by'
                        - 'payment_schedule_confirmed_at') then
    raise exception 'approval refused: finance may only confirm the payment schedule of a transporter';
  end if;

  return new;
end
$$;

create trigger transporters_trg_finance_guard
  before update on public.transporters
  for each row execute function private.transporters_finance_guard();

-- ---------------------------------------------------------------------------
-- 11 - a BLANK payment schedule can not be confirmed (item 9)
--
-- The same visible characters test as the reasons: the whitespace and the
-- invisible characters do not count and a letter or a digit has to be left.
-- A schedule that is MISSING - NULL - keeps the behaviour of PR1.
-- ---------------------------------------------------------------------------
create or replace function private.transporters_payment_schedule_guard() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.payment_schedule_confirmed_by is distinct from old.payment_schedule_confirmed_by
     and new.payment_schedule_confirmed_by is not null
     and new.payment_schedule is not null
     and private.visible_text(new.payment_schedule) !~ '[[:alnum:]]' then
    raise exception 'payment schedule refused: a blank payment schedule can not be confirmed';
  end if;
  return new;
end
$$;

-- ---------------------------------------------------------------------------
-- 12 - the bucket of a compliance document is frozen (item S1)
-- ---------------------------------------------------------------------------
create or replace function private.compliance_document_ownership() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.object_name    is distinct from old.object_name    then
    raise exception 'compliance document refused: the object of a document may never be changed';
  end if;
  if new.transporter_id is distinct from old.transporter_id then
    raise exception 'compliance document refused: the transporter of a document may never be changed';
  end if;
  if new.vehicle_id     is distinct from old.vehicle_id     then
    raise exception 'compliance document refused: the vehicle of a document may never be changed';
  end if;
  if new.driver_id      is distinct from old.driver_id      then
    raise exception 'compliance document refused: the driver of a document may never be changed';
  end if;
  if new.bucket_id      is distinct from old.bucket_id      then
    raise exception 'compliance document refused: the bucket of a document may never be changed';
  end if;
  return new;
end
$$;

-- ---------------------------------------------------------------------------
-- 13 - the creation time of an app user belongs to the server (item S3)
-- ---------------------------------------------------------------------------
create or replace function private.app_users_stamps() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
  elsif new.created_at is distinct from old.created_at then
    raise exception 'the creation time of an app user belongs to the server';
  end if;
  return new;
end
$$;

create trigger app_users_trg_stamps
  before insert or update on public.app_users
  for each row execute function private.app_users_stamps();

-- ---------------------------------------------------------------------------
-- 14 - the name of a customer is not blank (item S5)
-- ---------------------------------------------------------------------------
alter table public.customers
  add constraint customers_name_visible_check
    check (name ~ '[[:alnum:]]');

-- ---------------------------------------------------------------------------
-- 15 - the bucket of the onboarding may not stay public (item S4)
--
-- A bucket with the same name that is already there may not stay public.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('onboarding-documents', 'onboarding-documents', false)
on conflict (id) do update set public = false;

-- ---------------------------------------------------------------------------
-- 16 - the BACKFILL of the legs of the loads that were delivered before PR3
--
-- Every leg of a load that is already delivered becomes delivered, and the
-- server takes the snapshot of its vehicle (an EMPTY snapshot when the leg
-- has no vehicle).  No session flag is used: the move from open to delivered
-- is the step that the lock allows.
-- ---------------------------------------------------------------------------
update public.legs l
   set status = 'delivered'
  from public.loads lo
 where lo.id = l.load_id
   and lo.status = any (private.locked_statuses())
   and l.status is distinct from 'delivered';

-- ---------------------------------------------------------------------------
-- 17 - the privileges: the new functions are private to the server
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
       and p.proname in ('visible_text', 'visible_reason', 'edit_reason_reset',
                         'delivered_leg_git_check', 'legs_delivered_lock',
                         'loads_delivered_lock', 'loads_close_legs',
                         'legs_guard', 'vehicles_guard',
                         'transporter_drivers_guard', 'transporters_finance_guard',
                         'transporters_payment_schedule_guard',
                         'compliance_document_ownership', 'app_users_stamps')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
  end loop;
end
$$;

commit;
