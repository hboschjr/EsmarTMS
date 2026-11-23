-- ===========================================================================
-- 20261123110000_be1.sql - BE-1: THE OPERATIONAL LOAD FIELDS, THE LEG
-- ADDRESSES, THE DRIVERS AND THE MILESTONES
-- ===========================================================================
--
-- THE MIGRATION IS TRANSACTIONAL: it begins and it commits - a failure in the
-- middle leaves the database exactly as it was.
--
-- THE ROOT CAUSE THAT THIS MIGRATION FIXES
--
--   The tests of BE-1 (tests/31_be1.sql, 98 assertions) were RED because
--   the objects of BE-1 did NOT EXIST in the database: the loads had no
--   customer reference, no request details, no commercial requirements, no
--   depot, no controller and no sent timestamps; the legs had no loading
--   address, no offloading address and no driver; and there was no table of
--   the milestones at all.  Every other rule of the file (the access matrix,
--   the locks, the normalisation of the text, the server stamp of a
--   milestone) was therefore never reached.
--
-- WHAT THIS MIGRATION BRINGS, AND WHY
--
--   1 - SEVEN COLUMNS OF THE LOADS.  The office writes the reference of the
--       customer, the details of the request, the commercial requirements,
--       the depot and the controller of a load, and it records WHEN the
--       loadcon was sent to the transporter and WHEN it was sent to the
--       customer.  Every one of them is text or timestamptz, NULLABLE and
--       with no default other than NULL: a load that was written before BE-1
--       keeps NULL in all of them (there is NO backfill - the data of the
--       office is not invented here).
--
--   2 - THREE COLUMNS OF THE LEGS: the loading address, the offloading
--       address and the driver of the leg.  The driver is a FOREIGN KEY to
--       public.transporter_drivers(id) with NO ACTION and it has a covering
--       index, like every other foreign key of the schema public.
--
--   3 - THE TABLE OF THE MILESTONES (public.leg_milestones): the timeline of
--       a leg - loading, loaded, in_transit, border_post, offloading and
--       offloaded.  The milestones REPEAT (two border posts are two
--       milestones), they are NOT ordered and the comment is optional.
--       occurred_at, created_by and created_at are NOT NULL: the creator and
--       the creation time belong to the SERVER.
--
--   4 - THE TEXT RULES (Max, 23 Nov 2026 10:07 SAST): every new text is
--       TRIMMED on the write, a text that holds nothing visible is stored
--       as NULL (never as an empty string) and a text that is longer than
--       the cap of 200 characters is REFUSED and is not stored.  The
--       normalisation runs BEFORE the guards of the tables (the trigger is
--       named a01_be1_text, so PostgreSQL fires it before every guard of the
--       loads and of the legs) and it touches NO money.
--
--   5 - THE DRIVER OF A LEG: the driver belongs to the transporter of the
--       leg.  A leg may not name a driver of another transporter, and a
--       driver that a leg references may not move to another transporter.
--       The rule is enforced in the two guards that already exist
--       (private.legs_guard() and private.transporter_drivers_guard()) and
--       it is safe under a race: the driver row is locked FOR SHARE by the
--       leg and FOR NO KEY UPDATE by the mover, so exactly ONE of the two
--       writes commits and the invariant of the driver holds.
--
--   6 - THE LOCKS OF THE MILESTONES: a milestone locks with its parent -
--       the leg AND the load.  A delivered or a cancelled parent refuses the
--       INSERT, the UPDATE and the DELETE of a milestone, and there is NO
--       management exception with a reason in BE-1.  A milestone is never
--       deleted - not even by the owner of the table.
--
-- WHAT THIS MIGRATION DOES NOT DO
--
--   * it does NOT touch the money: no numeric column is added and no money
--     object is changed (BE1-1h);
--   * it does NOT change the access of the application: the existing
--     policies of the loads and of the legs already cover the new columns
--     (the finance and the administration may READ them and may not WRITE
--     them, and hermes keeps the reads of the loads and of the legs and
--     gets no milestone at all);
--   * it does NOT rewrite private.loads_delivered_lock() and it does NOT
--     rewrite private.legs_delivered_lock(): the new columns inherit the
--     whole-row locks that are already there;
--   * it does NOT backfill any business data.
-- ===========================================================================
begin;

-- ===========================================================================
-- 1 - THE SEVEN COLUMNS OF THE LOADS
--
-- Every one of them is NULLABLE and has no default other than NULL: a load
-- that was written before BE-1 keeps NULL in all of them.  There is no CHECK
-- and no foreign key on them - the rules of the text are the trigger of the
-- normalisation (section 4).
-- ===========================================================================
alter table public.loads
  add column customer_reference             text null,
  add column customer_request_details       text null,
  add column commercial_requirements        text null,
  add column depot                          text null,
  add column controller                     text null,
  add column loadcon_sent_to_transporter_at timestamptz null,
  add column loadcon_sent_to_customer_at    timestamptz null;

comment on column public.loads.customer_reference is
  'The reference of the customer of the load - the office writes it.';
comment on column public.loads.customer_request_details is
  'The details of the request of the customer.';
comment on column public.loads.commercial_requirements is
  'The commercial requirements of the load.';
comment on column public.loads.depot is
  'The depot of the load.';
comment on column public.loads.controller is
  'The controller of the load.';
comment on column public.loads.loadcon_sent_to_transporter_at is
  'The instant the loadcon was sent to the transporter - NULL means unsent.';
comment on column public.loads.loadcon_sent_to_customer_at is
  'The instant the loadcon was sent to the customer - NULL means unsent.';

-- ===========================================================================
-- 2 - THE THREE COLUMNS OF THE LEGS
--
-- The driver is a foreign key with NO ACTION (the default): a driver that a
-- leg references may not be deleted - and the guard of the drivers refuses
-- the MOVE of such a driver to another transporter (section 5).
-- ===========================================================================
alter table public.legs
  add column loading_address   text null,
  add column offloading_address text null,
  add column driver_id         uuid null references public.transporter_drivers (id);

comment on column public.legs.loading_address is
  'The address where the leg is loaded.';
comment on column public.legs.offloading_address is
  'The address where the leg is offloaded.';
comment on column public.legs.driver_id is
  'The driver of the leg - a driver of the transporter of the leg.';

-- the covering index of the new foreign key - like every other foreign key
-- of the schema public (B3 of the clean-up PR 1)
create index if not exists legs_driver_id_idx
  on public.legs (driver_id);

-- ===========================================================================
-- 3 - THE TABLE OF THE MILESTONES
--
-- The timeline of a leg.  The milestones REPEAT (two border posts are two
-- milestones), they are NOT ordered (the order of the timeline is the order
-- of the reader) and the comment is optional.
--
-- occurred_at, created_by and created_at are NOT NULL (Max, 23 Nov 2026):
-- the creator and the creation time belong to the SERVER - the trigger of
-- the guard writes them on the INSERT and restores them on the UPDATE.
-- ===========================================================================
create table public.leg_milestones (
  id             uuid primary key default gen_random_uuid(),
  leg_id         uuid not null references public.legs (id),
  milestone_type text not null
                   check (milestone_type in ('loading', 'loaded', 'in_transit',
                                             'border_post', 'offloading',
                                             'offloaded')),
  occurred_at    timestamptz not null default now(),
  comment        text null,
  created_by     uuid not null default auth.uid(),
  created_at     timestamptz not null default now()
);

comment on table public.leg_milestones is
  'The timeline of a leg - the milestones repeat and they are not ordered.';
comment on column public.leg_milestones.milestone_type is
  'The kind of the milestone - one of loading, loaded, in_transit, border_post, offloading and offloaded.';
comment on column public.leg_milestones.occurred_at is
  'The instant the milestone happened - the order of the timeline is the order of the reader.';
comment on column public.leg_milestones.created_by is
  'The creator of the milestone - it belongs to the server.';
comment on column public.leg_milestones.created_at is
  'The instant the milestone was written - it belongs to the server.';

-- the covering index of the foreign key of the leg
create index if not exists leg_milestones_leg_id_idx
  on public.leg_milestones (leg_id);

-- ===========================================================================
-- 4 - THE TEXT RULES: TRIMMED, A BLANK IS MISSING, A CAP OF 200 CHARACTERS
--
-- private.visible_text() (the migration of the review round 1) strips the
-- whitespace of every kind and the characters that are invisible and no
-- whitespace at all.  A text that holds nothing visible is MISSING - never
-- an empty string.
--
-- The cap is a REFUSAL and not a truncation: a text of a thousand
-- characters is refused and the row is not stored at all.
--
-- THE TRIM (Max's rule is "trimmed" - the review round of Dennis,
-- 23 Nov 2026): the text is TRIMMED on both ends with the SAME set that
-- private.visible_text() strips - the whitespace of every kind (a tab, a
-- newline, a CRLF, a no-break space, an em space, U+0085, ...) and the
-- characters that are invisible and no whitespace at all.  Only the ENDS
-- are trimmed: a space in the MIDDLE of a text stays as it is, so
-- private.visible_text() itself may NOT be used as the trim (it would
-- delete the internal spaces as well).
-- ===========================================================================
create or replace function private.be1_clean_text(p_text text) returns text
language plpgsql
immutable
security definer
set search_path = ''
as $$
declare
  v_cap     constant int := 200;
  v_trimmed text;
  -- the SET of the trim - the same set that private.visible_text() strips
  v_set     constant text :=
    U&'[[:space:]\00a0\0085\1680\2000-\200b\2028\2029\202f\205f\3000\feff\2060\180e\200c\200d\00ad]';
begin
  if p_text is null then
    return null;
  end if;

  -- the text is TRIMMED on both ends (the whitespace of every kind and the
  -- invisible characters) - the run at the start and the run at the end go
  -- away and nothing in the middle is touched
  v_trimmed := regexp_replace(p_text,
                              '^' || v_set || '+|' || v_set || '+$', '', 'g');

  -- a text that holds nothing visible is MISSING - never an empty string
  if private.visible_text(v_trimmed) = '' then
    return null;
  end if;

  -- a text that is longer than the cap is REFUSED and is not stored
  if length(v_trimmed) > v_cap then
    raise exception 'refused: the text is longer than the cap of % characters', v_cap;
  end if;

  return v_trimmed;
end
$$;

-- the trigger of the normalisation: it runs BEFORE every guard of the loads
-- and of the legs (the name of the trigger sorts before the names of the
-- guards) and it touches NO money.
create or replace function private.be1_text_normalise() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'loads' then
    new.customer_reference       := private.be1_clean_text(new.customer_reference);
    new.customer_request_details := private.be1_clean_text(new.customer_request_details);
    new.commercial_requirements  := private.be1_clean_text(new.commercial_requirements);
    new.depot                    := private.be1_clean_text(new.depot);
    new.controller               := private.be1_clean_text(new.controller);
  elsif tg_table_name = 'legs' then
    new.loading_address   := private.be1_clean_text(new.loading_address);
    new.offloading_address := private.be1_clean_text(new.offloading_address);
  elsif tg_table_name = 'leg_milestones' then
    new.comment := private.be1_clean_text(new.comment);
  end if;

  return new;
end
$$;

drop trigger if exists a01_be1_text on public.loads;
create trigger a01_be1_text
  before insert or update on public.loads
  for each row execute function private.be1_text_normalise();

drop trigger if exists a01_be1_text on public.legs;
create trigger a01_be1_text
  before insert or update on public.legs
  for each row execute function private.be1_text_normalise();

drop trigger if exists a01_be1_text on public.leg_milestones;
create trigger a01_be1_text
  before insert or update on public.leg_milestones
  for each row execute function private.be1_text_normalise();

-- ===========================================================================
-- 5 - THE DRIVER OF A LEG
--
-- The body of private.legs_guard() is the body of the migration of the
-- review round 5 (20261122101200_pr3_review_r5.sql) with ONE addition: the
-- rule of the driver.  Every current branch - the GIT re-check, the close
-- of a leg and the early return of a CLOSED leg - stays exactly as it is.
--
-- The driver row is locked FOR SHARE: the lock of the mover (FOR NO KEY
-- UPDATE) waits for the assignment and the assignment waits for the move,
-- so exactly ONE of the two writes commits and the driver of a leg always
-- belongs to the transporter of the leg.
-- ===========================================================================
create or replace function private.legs_guard() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind              text;
  v_status            text;
  v_value             numeric;
  v_load_status       text;
  v_driver_transporter uuid;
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

  -- BE-1: the driver of a leg belongs to the transporter of the leg.  The
  -- row of the driver is locked FOR SHARE, so that a driver that moves to
  -- another transporter at the same time waits for this write (and the other
  -- way round).
  if new.driver_id is not null then
    select d.transporter_id into v_driver_transporter
      from public.transporter_drivers d
     where d.id = new.driver_id
       for share;

    if v_driver_transporter is null then
      raise exception 'refused: the driver % does not exist', new.driver_id;
    end if;

    if new.transporter_id is null
       or v_driver_transporter is distinct from new.transporter_id then
      raise exception 'refused: the driver does not belong to the transporter of the leg';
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
-- 5b - THE DRIVER MAY NOT MOVE AWAY FROM A LEG THAT REFERENCES IT
--
-- The body of private.transporter_drivers_guard() is the body of the
-- migration of the review round 2 (20261122100700_pr3_review_r2.sql) with
-- ONE addition: a leg that carries the driver binds the driver to the
-- transporter of that leg.  The rule of the compliance documents and every
-- other branch stay exactly as they are.
-- ===========================================================================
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

    -- BE-1: a leg that carries the driver is bound to the transporter of
    -- that leg - the driver may not move away from it
    if exists (select 1 from public.legs l where l.driver_id = new.id) then
      raise exception 'refused: a driver that a leg references may not be moved to another transporter';
    end if;
  end if;

  return new;
end
$$;

-- ===========================================================================
-- 6 - THE MILESTONES: THE GUARD, THE ROW LEVEL SECURITY AND THE GRANTS
-- ===========================================================================
create or replace function private.leg_milestones_guard() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_load_id     uuid;
  v_leg_status  text;
  v_load_status text;
begin
  -- a milestone is never deleted - not even by the owner of the table (the
  -- rule of the loads: a load is cancelled, not deleted)
  if tg_op = 'DELETE' then
    raise exception 'delete refused: a milestone is history and is never deleted';
  end if;

  -- A MILESTONE BELONGS TO ITS LEG FOR EVER: on an UPDATE the leg, the
  -- creator and the creation time are restored from the OLD row BEFORE the
  -- parents are looked up and locked.
  --
  -- THE ROOT CAUSE OF THE BYPASS THAT THE REVIEW OF DENNIS FOUND (PR #7,
  -- 23 Nov 2026): the guard looked up and locked the parents with
  -- NEW.leg_id and only afterwards restored new.leg_id := old.leg_id.  A
  -- statement that named an OPEN leg (the decoy) with a new comment, a new
  -- type and a new instant was therefore judged against the DECOY - the
  -- guard found an open parent and let the statement through - and the new
  -- fields were then written onto the ORIGINAL milestone, which stayed
  -- under its locked parent.  The guard has to judge the parent of the
  -- milestone that is being written and NEVER the parent that the
  -- statement names.
  if tg_op = 'UPDATE' then
    new.leg_id    := old.leg_id;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;

  -- the leg of the milestone
  select l.load_id into v_load_id
    from public.legs l
   where l.id = new.leg_id;

  if v_load_id is null then
    raise exception 'refused: the leg % of the milestone does not exist', new.leg_id;
  end if;

  -- THE LOCK OF THE PARENTS: the load first and the leg after it - that
  -- order, always (the close of a load closes its legs in the same order).
  -- The FOR SHARE waits for the close of the parent and the close of the
  -- parent waits for the milestone: one of the two wins and the other one is
  -- judged against the state that won.
  --
  -- THE DEADLOCK OF THE LOCK ORDER (a known and accepted one): the path of
  -- the milestone takes the LOAD first and the LEG after it, while a direct
  -- UPDATE of a leg already holds the row lock of the leg and asks for the
  -- load afterwards (private.git_lock_leg()).  The two paths can therefore
  -- wait for each other.  The DEADLOCK fails CLOSED: the transaction that
  -- loses it changes nothing (no bad state) and the caller may retry it.
  -- The order here is DELIBERATE and it is not changed: a BEFORE trigger
  -- of an UPDATE of a leg already holds the row of the leg, so that path
  -- can never take the load first - the two orders can not be made
  -- consistent without a rewrite of the lock of the leg, and the lock of
  -- the leg is not a part of BE-1.
  perform 1 from public.loads lo where lo.id = v_load_id for share;
  perform 1 from public.legs l where l.id = new.leg_id for share;

  select l.status into v_leg_status
    from public.legs l
   where l.id = new.leg_id;

  select lo.status into v_load_status
    from public.loads lo
   where lo.id = v_load_id;

  -- a milestone locks with its parent - and there is NO management exception
  -- with a reason in BE-1
  if v_leg_status = any (private.locked_statuses()) then
    raise exception 'refused: the leg % is % and may not carry a milestone',
      new.leg_id, v_leg_status;
  end if;

  if v_load_status = any (private.locked_statuses()) then
    raise exception 'refused: the load % is % and may not carry a milestone',
      v_load_id, v_load_status;
  end if;

  if tg_op = 'INSERT' then
    -- the creator and the creation time belong to the SERVER
    new.created_by := auth.uid();
    new.created_at := now();
  end if;

  return new;
end
$$;

create trigger leg_milestones_trg_guard
  before insert or update or delete on public.leg_milestones
  for each row execute function private.leg_milestones_guard();

-- hermes is refused here as well - defence in depth beside the RLS
create trigger leg_milestones_trg_hermes
  before insert or update or delete on public.leg_milestones
  for each row execute function private.hermes_guard();

-- the audit trail of the milestones - the generic audit row of the schema
create trigger leg_milestones_trg_audit
  after insert or update or delete on public.leg_milestones
  for each row execute function private.audit_row();

-- the row level security of the milestones
alter table public.leg_milestones enable row level security;

-- the four office roles may read the timeline of the legs - hermes may NOT
create policy leg_milestones_select on public.leg_milestones for select
  using ((select private.current_app_role()) in ('finance', 'administration',
                                                  'operations', 'management'));

-- only the operations and the management may write a milestone
create policy leg_milestones_insert on public.leg_milestones for insert
  with check ((select private.current_app_role()) in ('operations', 'management'));

create policy leg_milestones_update on public.leg_milestones for update
  using ((select private.current_app_role()) in ('operations', 'management'))
  with check ((select private.current_app_role()) in ('operations', 'management'));

-- THE GRANTS: the authenticated role may read, insert and update - it may
-- NEVER delete.  anon and PUBLIC get NOTHING (the local stub hands EVERYTHING
-- to anon and to authenticated by default - the worst case of a stock
-- Supabase project - so the privileges are stated here).
revoke all on public.leg_milestones from anon, public;
revoke all on public.leg_milestones from authenticated;

grant select, insert, update on public.leg_milestones to authenticated;

-- ===========================================================================
-- 7 - THE PRIVILEGES OF THE FUNCTIONS: NO APPLICATION ROLE MAY EXECUTE THEM
--
-- The functions of the private schema are private to the server - the
-- triggers of the database call them and a client may not.  The three
-- functions that the application may call (private.current_app_role(),
-- private.locked_statuses() and private.management_can_edit_delivered())
-- stay exactly as they are.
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
       and p.proname in ('be1_clean_text', 'be1_text_normalise',
                         'leg_milestones_guard')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
  end loop;
end
$$;

commit;
