-- ---------------------------------------------------------------------------
-- 20261122100300_delivered_lock.sql
--
-- PR3 - the DELIVERED LOCK (Tommy's decision D7, Herman 22 Nov 10:22 SAST,
-- with the additions of Max and Dennis).
--
-- The items of this file:
--   * ONE status list in ONE place: private.locked_statuses() = '{delivered}'
--     - it is used for BOTH the legs and the loads;
--   * the CATALOG: private.app_settings with the key
--     'management_can_edit_delivered' (true by default) and
--     private.management_can_edit_delivered() (fails closed);
--   * the LEG lock: a leg whose status is in private.locked_statuses() may not
--     be updated, deleted or have its status changed - by anybody, the owner
--     of the table included;
--   * CLOSING A LOAD: moving a load to 'delivered' delivers ALL of its legs
--     in the same statement and snapshots onto every leg the GIT policy, the
--     cover and the expiry of its vehicle;
--   * the LOAD lock: a delivered load may not be changed, deleted or reopened
--     - by anybody, management included;
--   * NO new leg may be inserted into a delivered load - by ANY role;
--   * MANAGEMENT may edit a delivered leg or load when the switch is on and
--     with a written reason: the edit is stored, edit_reason is stored NULL
--     afterwards (every edit needs a fresh reason) and an audit_log row with
--     the action 'delivered_edit' carries the actor, the role, the old and the
--     new values and the reason;
--   * the GIT check of a management edit runs against the cover of the
--     DELIVERY DATE (the snapshot): a raise above that cover is refused, a
--     vehicle swap is judged by the CURRENT policy of the NEW vehicle at the
--     delivery date, and a public.git_overrides row lets it through as today.
--     The override names the leg it belongs to (private.git_check_leg): a cargo
--     value edit of a load is judged LEG BY LEG and the override of a leg
--     bypasses THAT leg only - it does not carry the other legs of the load
--     and it does not carry a leg of another load of the same transporter;
--   * HERMES reaches NO delivered load: PR3 adds NO policy for hermes - the
--     reach of hermes is not widened, not even for a refusal that a trigger
--     could carry.  An UPDATE of hermes changes no row and raises no error:
--     the refusal is the row that does not change;
--   * the RENEWAL of the policy of a vehicle whose legs are closed succeeds -
--     a closed leg is not re-checked.
--
-- Root cause / reason: there is NO lock at all - a delivered leg and a
-- delivered load may be changed, deleted and reopened by every role, the
-- cargo value of a delivered load may be raised above the cover that applied
-- on the delivery date, the vehicle of a delivered leg may be swapped for a
-- vehicle without a valid policy and a change of a delivered row is not
-- written to the audit trail.
-- ---------------------------------------------------------------------------
begin;

-- ---------------------------------------------------------------------------
-- 1 - the catalog of the lock
-- ---------------------------------------------------------------------------
create or replace function private.locked_statuses() returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['delivered']::text[];
$$;

create table if not exists private.app_settings (
  key   text primary key,
  value boolean not null default true
);

alter table private.app_settings enable row level security;

insert into private.app_settings (key, value)
values ('management_can_edit_delivered', true)
on conflict (key) do nothing;

-- the app roles may neither read nor change the settings
revoke all on private.app_settings from public, anon, authenticated;

-- the switch: it fails closed - a missing row means "management may not"
create or replace function private.management_can_edit_delivered() returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select s.value
                     from private.app_settings s
                    where s.key = 'management_can_edit_delivered'), false);
$$;

-- ---------------------------------------------------------------------------
-- 2 - the columns of the lock
-- ---------------------------------------------------------------------------
alter table public.loads
  add column if not exists edit_reason text null;

alter table public.legs
  add column if not exists edit_reason text null,
  add column if not exists git_snapshot_policy_number text null,
  add column if not exists git_snapshot_cover_limit_zar numeric(14,2) null,
  add column if not exists git_snapshot_expiry date null;

-- ---------------------------------------------------------------------------
-- 3 - the GIT check of a management edit of a DELIVERED leg
--
-- The cover of the DELIVERY DATE is the snapshot of the leg; a swap of the
-- vehicle is judged by the CURRENT policy of the NEW vehicle, at the delivery
-- date of the leg.  A public.git_overrides row lets the edit through, as
-- today.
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
    select l.git_snapshot_cover_limit_zar into v_cover
      from public.legs l
     where l.id = p_leg_id;

    if v_cover is null then
      return;
    end if;
    if v_value > v_cover then
      raise exception 'GIT: the cargo value exceeds the cover of the delivery date';
    end if;
    return;
  end if;

  -- the vehicle changed: the CURRENT policy of the NEW vehicle decides, at
  -- the delivery date of the leg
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

  if v_expiry < current_date then
    raise exception 'GIT: policy expired';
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
  -- the close of a load delivers its legs: the lock does not bind that step
  if coalesce(current_setting('tms.delivering', true), '0') = '1' then
    return new;
  end if;

  if tg_op = 'DELETE' then
    if old.status = any (private.locked_statuses()) then
      raise exception 'the leg % is % and may not be deleted', old.id, old.status;
    end if;
    return old;
  end if;

  -- the snapshot of the GIT data of the vehicle, taken the moment the leg
  -- is closed
  if new.status is distinct from old.status
     and new.status = any (private.locked_statuses()) then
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
  -- a reason that holds no letter and no digit is no reason - that covers the
  -- empty string, the whitespace (a tab, a newline, a CRLF, a no-break space,
  -- an em space), the invisible characters that are no whitespace at all
  -- (U+0085, U+200B, U+FEFF, U+2060, U+180E, U+200C, U+200D, U+00AD) and the
  -- punctuation ('---', '.')
  if v_reason is null or v_reason !~ '[[:alnum:]]' then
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

create trigger legs_trg_delivered_lock
  before update or delete on public.legs
  for each row execute function private.legs_delivered_lock();

-- no new leg may be inserted into a delivered load - by ANY role
create or replace function private.legs_no_new_leg() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  select lo.status into v_status
    from public.loads lo
   where lo.id = new.load_id;

  if v_status = any (private.locked_statuses()) then
    raise exception 'the load % is % and takes no new leg', new.load_id, v_status;
  end if;

  return new;
end
$$;

create trigger legs_trg_no_new_leg
  before insert on public.legs
  for each row execute function private.legs_no_new_leg();

-- ---------------------------------------------------------------------------
-- 5 - the LOAD lock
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
  if v_reason is null or v_reason !~ '[[:alnum:]]' then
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
        -- a leg without a snapshot carries no cover of the delivery date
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

create trigger loads_trg_delivered_lock
  before update or delete on public.loads
  for each row execute function private.loads_delivered_lock();

-- ---------------------------------------------------------------------------
-- 5a - HERMES reaches NO delivered load at all
--
-- The row level security of the platform gives hermes no UPDATE on the loads:
-- the policy loads_update names operations and management only, and PR3 adds
-- NO policy for hermes - the reach of hermes is NOT widened, not even for a
-- refusal that a trigger could carry.  An UPDATE of hermes therefore changes
-- no row and raises no error: THE REFUSAL IS THE ROW THAT DOES NOT CHANGE.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- 6 - CLOSING A LOAD delivers all of its legs in the same statement
--
-- The legs are delivered in the AFTER trigger of the load, so that the row of
-- the load is already stored: the lock of the leg must not refuse the step
-- that closes the load (the flag tms.delivering tells the lock of the leg
-- that this step is the close of a load).
-- ---------------------------------------------------------------------------
create or replace function private.loads_close_legs() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = any (private.locked_statuses())
     and new.status is distinct from old.status then
    perform set_config('tms.delivering', '1', true);

    update public.legs l
       set status = 'delivered',
           git_snapshot_policy_number = v.git_policy_number,
           git_snapshot_cover_limit_zar = v.git_cover_limit_zar,
           git_snapshot_expiry = v.git_expiry
      from public.transporter_vehicles v
     where l.load_id = new.id
       and l.vehicle_id = v.id
       and l.status is distinct from 'delivered';

    perform set_config('tms.delivering', '0', true);
  end if;

  return null;
end
$$;

create trigger loads_trg_close_legs
  after update on public.loads
  for each row execute function private.loads_close_legs();

-- ---------------------------------------------------------------------------
-- 7 - the RENEWAL of the policy of a vehicle whose legs are closed succeeds
--
-- The guard of the vehicle re-checks the legs of the vehicle - a closed leg
-- is not re-checked, exactly like a leg whose load is delivered or
-- cancelled.  (The function of PR1 is replaced here, the file of PR1 is not
-- touched.)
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
-- 8 - the new functions: no trigger function may be run by anon or by PUBLIC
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
                         'delivered_leg_git_check', 'legs_delivered_lock',
                         'legs_no_new_leg', 'loads_delivered_lock',
                         'loads_close_legs')
  loop
    execute format('revoke all on function %s from public, anon', r.sig);
  end loop;
end
$$;

-- private.locked_statuses() and private.management_can_edit_delivered() are
-- read by the POLICIES of the lock - they run as the caller, so the office
-- roles have to be able to execute them.  The grant is explicit.
grant execute on function private.locked_statuses() to authenticated;
grant execute on function private.management_can_edit_delivered() to authenticated;

commit;
