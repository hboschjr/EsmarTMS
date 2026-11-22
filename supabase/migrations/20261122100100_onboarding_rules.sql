-- ---------------------------------------------------------------------------
-- 20261122100100_onboarding_rules.sql
--
-- PR3 - the rules of the onboarding records: the segregation (who may do
-- what), the server stamps (the creator and the creation time belong to the
-- SERVER), the integrity of the rows and the audit trail.
--
-- The items of this file:
--   * the row level security of the four new tables and their policies
--     (D1: HERMES GETS NOTHING on the four new tables);
--   * the server stamp of public.customers, public.transporters,
--     public.customer_contacts, public.pod_checklist_items and
--     public.transporter_drivers (created_by/created_at) and of
--     public.compliance_documents (uploaded_by/uploaded_at as well);
--   * the integrity of a compliance document: the vehicle and the driver
--     belong to the transporter of the document;
--   * the ownership fields of a compliance document may never be moved;
--   * the audit trigger of the four new tables;
--   * the rule of PR3 that a BLANK payment schedule can not be confirmed;
--   * the grants: explicit, nothing automatic - no role may DELETE a row of
--     the new tables.
--
-- Root cause / reason: the onboarding records exist (20261122100000) but
-- NOTHING of them is protected yet - every role may write and delete every
-- row, the client may name its own creator and its own creation time, the
-- document may name the vehicle of another transporter, a change of a
-- document is not written to the audit trail and a blank payment schedule may
-- be confirmed.
-- ---------------------------------------------------------------------------
begin;

-- ===========================================================================
-- 1 - the segregation of the four new tables
--
-- READ by finance, administration, operations and management - HERMES GETS
-- NOTHING (D1); INSERT and UPDATE by administration and management only;
-- DELETE by nobody at all.
-- ===========================================================================
alter table public.customer_contacts     enable row level security;
alter table public.pod_checklist_items   enable row level security;
alter table public.transporter_drivers  enable row level security;
alter table public.compliance_documents enable row level security;

create policy customer_contacts_select on public.customer_contacts for select
  using (private.current_app_role() in ('finance', 'administration',
                                         'operations', 'management'));

create policy customer_contacts_insert on public.customer_contacts for insert
  with check (private.current_app_role() in ('administration', 'management'));

create policy customer_contacts_update on public.customer_contacts for update
  using (private.current_app_role() in ('administration', 'management'))
  with check (private.current_app_role() in ('administration', 'management'));

create policy pod_checklist_items_select on public.pod_checklist_items for select
  using (private.current_app_role() in ('finance', 'administration',
                                         'operations', 'management'));

create policy pod_checklist_items_insert on public.pod_checklist_items for insert
  with check (private.current_app_role() in ('administration', 'management'));

create policy pod_checklist_items_update on public.pod_checklist_items for update
  using (private.current_app_role() in ('administration', 'management'))
  with check (private.current_app_role() in ('administration', 'management'));

create policy transporter_drivers_select on public.transporter_drivers for select
  using (private.current_app_role() in ('finance', 'administration',
                                         'operations', 'management'));

create policy transporter_drivers_insert on public.transporter_drivers for insert
  with check (private.current_app_role() in ('administration', 'management'));

create policy transporter_drivers_update on public.transporter_drivers for update
  using (private.current_app_role() in ('administration', 'management'))
  with check (private.current_app_role() in ('administration', 'management'));

create policy compliance_documents_select on public.compliance_documents for select
  using (private.current_app_role() in ('finance', 'administration',
                                         'operations', 'management'));

create policy compliance_documents_insert on public.compliance_documents for insert
  with check (private.current_app_role() in ('administration', 'management'));

create policy compliance_documents_update on public.compliance_documents for update
  using (private.current_app_role() in ('administration', 'management'))
  with check (private.current_app_role() in ('administration', 'management'));

-- ===========================================================================
-- 2 - the server stamps
--
-- On the INSERT the server stamps the creator and the creation time, on the
-- UPDATE it restores the values of the row of before the update: the client
-- may neither name somebody else as the creator nor date a record in the
-- past.  The rule of the loads (private.loads_guard), extended to the tables
-- of PR3.
-- ===========================================================================
create or replace function private.onboarding_stamps() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_at := now();
    if tg_table_name = 'compliance_documents' then
      new.uploaded_by := auth.uid();
      new.uploaded_at := now();
    end if;
  else
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    if tg_table_name = 'compliance_documents' then
      new.uploaded_by := old.uploaded_by;
      new.uploaded_at := old.uploaded_at;
    end if;
  end if;
  return new;
end
$$;

do $$
declare
  t text;
begin
  foreach t in array array['customers', 'transporters', 'transporter_vehicles',
                           'customer_contacts', 'pod_checklist_items',
                           'transporter_drivers', 'compliance_documents']
  loop
    execute format(
      'create trigger %I_trg_stamps
         before insert or update on public.%I
         for each row execute function private.onboarding_stamps()', t, t);
  end loop;
end
$$;

-- ===========================================================================
-- 3 - the integrity of a compliance document
--
-- The vehicle and the driver of a document belong to the transporter of the
-- document.  A CHECK constraint can not look at another table, so the rule
-- is a trigger.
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
    select v.transporter_id into v_transporter
      from public.transporter_vehicles v
     where v.id = new.vehicle_id;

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
     where d.id = new.driver_id;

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

create trigger compliance_documents_trg_guard
  before insert or update on public.compliance_documents
  for each row execute function private.compliance_document_guard();

-- ===========================================================================
-- 4 - the ownership fields of a compliance document may never be moved
--
-- The object, the transporter, the vehicle and the driver belong to the
-- document: a correction is a NEW document with a NEW object.
-- ===========================================================================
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
  return new;
end
$$;

create trigger compliance_documents_trg_ownership
  before update on public.compliance_documents
  for each row execute function private.compliance_document_ownership();

-- ===========================================================================
-- 5 - the audit trail of the four new tables
-- ===========================================================================
do $$
declare
  t text;
begin
  foreach t in array array['customer_contacts', 'pod_checklist_items',
                           'transporter_drivers', 'compliance_documents']
  loop
    execute format(
      'create trigger %I_trg_audit
         after insert or update or delete on public.%I
         for each row execute function private.audit_row()', t, t);
  end loop;
end
$$;

-- ===========================================================================
-- 6 - a BLANK payment schedule can not be confirmed (a NEW rule of PR3)
--
-- The confirmation of a payment schedule is the approval of the commercial
-- terms of a transporter: there has to be something to approve.
-- ===========================================================================
create or replace function private.transporters_payment_schedule_guard() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- a payment schedule that holds nothing but whitespace is no schedule: the
  -- confirmation of it is refused.  (A schedule that is MISSING - NULL - keeps
  -- the behaviour of PR1, see the note in the header.)
  if new.payment_schedule_confirmed_by is distinct from old.payment_schedule_confirmed_by
     and new.payment_schedule_confirmed_by is not null
     and new.payment_schedule is not null
     and btrim(new.payment_schedule) = '' then
    raise exception 'payment schedule refused: a blank payment schedule can not be confirmed';
  end if;
  return new;
end
$$;

create trigger transporters_trg_payment_schedule
  before update on public.transporters
  for each row execute function private.transporters_payment_schedule_guard();

-- ===========================================================================
-- 7 - the grants: explicit, nothing automatic
--
-- No role may DELETE a row of the new tables and no role but the office may
-- write them.  PUBLIC and anon carry nothing at all.
-- ===========================================================================
revoke all on public.customer_contacts     from public, anon;
revoke all on public.pod_checklist_items   from public, anon;
revoke all on public.transporter_drivers  from public, anon;
revoke all on public.compliance_documents from public, anon;

revoke all on public.customer_contacts     from authenticated;
revoke all on public.pod_checklist_items   from authenticated;
revoke all on public.transporter_drivers  from authenticated;
revoke all on public.compliance_documents from authenticated;

grant select, insert, update on public.customer_contacts     to authenticated;
grant select, insert, update on public.pod_checklist_items   to authenticated;
grant select, insert, update on public.transporter_drivers  to authenticated;
grant select, insert, update on public.compliance_documents to authenticated;

-- ===========================================================================
-- 8 - the new functions: no trigger function may be run by anon or by PUBLIC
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
       and p.proname in ('onboarding_stamps', 'compliance_document_guard',
                         'compliance_document_ownership',
                         'transporters_payment_schedule_guard')
  loop
    execute format('revoke all on function %s from public, anon', r.sig);
  end loop;
end
$$;

commit;
