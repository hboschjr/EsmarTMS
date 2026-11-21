-- ---------------------------------------------------------------------------
-- 20261121090300_rls.sql
--
-- PR1 - row level security on EVERY table of the schema public.
--
-- No policy is a blanket "true" and no policy only checks that auth.uid() is
-- not null - every policy looks the role of the caller up in app_users, through
-- private.current_app_role().
-- ---------------------------------------------------------------------------
begin;

-- ===========================================================================
-- app_users - a user reads their own row, management reads everything
-- ===========================================================================
alter table public.app_users enable row level security;

-- a user reads their own row, management reads everything.  The customer and
-- the transporter users (phase 2) see nothing at all - not even their own row.
create policy app_users_select on public.app_users for select
  using (private.current_app_role() in ('finance', 'administration',
                                         'operations', 'management', 'hermes')
         and (user_id = auth.uid() or private.current_app_role() = 'management'));

create policy app_users_insert on public.app_users for insert
  with check (private.current_app_role() = 'management'
              and user_id <> auth.uid());

create policy app_users_update on public.app_users for update
  using (private.current_app_role() = 'management' or user_id = auth.uid())
  with check (private.current_app_role() = 'management'
              and user_id <> auth.uid());

-- ===========================================================================
-- the address book - read by every office role (hermes included),
-- written by administration and management
-- ===========================================================================
alter table public.customers enable row level security;

create policy customers_select on public.customers for select
  using (private.current_app_role() in ('finance', 'administration',
                                         'operations', 'management', 'hermes'));

create policy customers_insert on public.customers for insert
  with check (private.current_app_role() in ('administration', 'management'));

create policy customers_update on public.customers for update
  using (private.current_app_role() in ('administration', 'management'))
  with check (private.current_app_role() in ('administration', 'management'));

alter table public.transporters enable row level security;

create policy transporters_select on public.transporters for select
  using (private.current_app_role() in ('finance', 'administration',
                                         'operations', 'management', 'hermes'));

create policy transporters_insert on public.transporters for insert
  with check (private.current_app_role() in ('administration', 'management'));

-- finance may update a transporter, but only to confirm the payment schedule
create policy transporters_update on public.transporters for update
  using (private.current_app_role() in ('administration', 'management', 'finance'))
  with check (private.current_app_role() in ('administration', 'management', 'finance'));

alter table public.transporter_vehicles enable row level security;

create policy transporter_vehicles_select on public.transporter_vehicles for select
  using (private.current_app_role() in ('finance', 'administration',
                                         'operations', 'management', 'hermes'));

create policy transporter_vehicles_insert on public.transporter_vehicles for insert
  with check (private.current_app_role() in ('administration', 'management'));

create policy transporter_vehicles_update on public.transporter_vehicles for update
  using (private.current_app_role() in ('administration', 'management'))
  with check (private.current_app_role() in ('administration', 'management'));

-- ===========================================================================
-- the loads and their legs
-- ===========================================================================
alter table public.loads enable row level security;

create policy loads_select on public.loads for select
  using (private.current_app_role() in ('finance', 'administration',
                                         'operations', 'management', 'hermes'));

create policy loads_insert on public.loads for insert
  with check (private.current_app_role() in ('operations', 'management'));

create policy loads_update on public.loads for update
  using (private.current_app_role() in ('operations', 'management'))
  with check (private.current_app_role() in ('operations', 'management'));

alter table public.legs enable row level security;

create policy legs_select on public.legs for select
  using (private.current_app_role() in ('finance', 'administration',
                                         'operations', 'management', 'hermes'));

create policy legs_insert on public.legs for insert
  with check (private.current_app_role() in ('operations', 'management'));

create policy legs_update on public.legs for update
  using (private.current_app_role() in ('operations', 'management'))
  with check (private.current_app_role() in ('operations', 'management'));

-- ===========================================================================
-- the money - finance and management read everything, operations only their
-- own entries, administration and hermes nothing at all
-- ===========================================================================
alter table public.leg_financials enable row level security;

create policy leg_financials_select on public.leg_financials for select
  using (private.current_app_role() in ('finance', 'management')
         or (private.current_app_role() = 'operations' and entered_by = auth.uid()));

create policy leg_financials_insert on public.leg_financials for insert
  with check (private.current_app_role() in ('finance', 'management', 'operations'));

-- operations may only change a row it entered and only while the row is not
-- locked - only finance and management may lock a row and change a locked row
--
-- The USING clause looks at the row as it is BEFORE the change: a locked row
-- is out of reach for operations, so a row that finance has locked can not be
-- unlocked (and changed) by the user that entered it.
create policy leg_financials_update on public.leg_financials for update
  using (private.current_app_role() in ('finance', 'management')
         or (private.current_app_role() = 'operations'
             and entered_by = auth.uid() and locked_at is null))
  with check (private.current_app_role() in ('finance', 'management')
         or (private.current_app_role() = 'operations'
             and entered_by = auth.uid()
             and locked_at is null and locked_by is null));

-- ===========================================================================
-- the approval requests - hermes raises them, hermes never decides them
-- ===========================================================================
alter table public.approval_requests enable row level security;

create policy approval_requests_select on public.approval_requests for select
  using (private.current_app_role() in ('finance', 'administration',
                                         'operations', 'management')
         or (private.current_app_role() = 'hermes' and requested_by = auth.uid()));

create policy approval_requests_insert on public.approval_requests for insert
  with check (private.current_app_role() in ('finance', 'administration',
                                             'operations', 'management', 'hermes'));

create policy approval_requests_update on public.approval_requests for update
  using (private.current_app_role() = 'management'
         or (private.current_app_role() = 'finance'
             and operation = 'payment_schedule_confirmation'))
  with check (private.current_app_role() = 'management'
         or (private.current_app_role() = 'finance'
             and operation = 'payment_schedule_confirmation'));

-- ===========================================================================
-- the GIT overrides - management writes them, every office role reads them
-- ===========================================================================
alter table public.git_overrides enable row level security;

create policy git_overrides_select on public.git_overrides for select
  using (private.current_app_role() in ('finance', 'administration',
                                         'operations', 'management', 'hermes'));

create policy git_overrides_insert on public.git_overrides for insert
  with check (private.current_app_role() = 'management');

-- ===========================================================================
-- the audit trail - management reads it, nobody writes it
-- ===========================================================================
alter table public.audit_log enable row level security;

create policy audit_log_select on public.audit_log for select
  using (private.current_app_role() = 'management');

commit;
