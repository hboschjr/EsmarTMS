-- ---------------------------------------------------------------------------
-- 20261121090100_tables.sql
--
-- PR1 - the minimal tables of the brief, the internal loadcon counter and the
-- margin view.
--
-- Money lives in ONE place: leg_financials.  loads and legs carry no rate,
-- cost, margin, price or amount column at all.
-- ---------------------------------------------------------------------------
begin;

-- ---------------------------------------------------------------------------
-- the address book
-- ---------------------------------------------------------------------------
create table public.customers (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  sage_code  text null,
  sage_name  text null,
  created_at timestamptz not null default now()
);

create table public.transporters (
  id                           uuid primary key default gen_random_uuid(),
  name                         text not null,
  sage_code                    text null,
  sage_name                    text null,
  status                       text not null default 'draft'
                                 check (status in ('draft', 'pending_approval',
                                                   'approved', 'inactive')),
  approved_by                  uuid null,
  approved_at                  timestamptz null,
  payment_schedule             text null,
  payment_schedule_confirmed_by uuid null,
  payment_schedule_confirmed_at timestamptz null
);

create table public.transporter_vehicles (
  id                   uuid primary key default gen_random_uuid(),
  transporter_id       uuid not null references public.transporters (id),
  registration         text not null,
  git_policy_number    text null,
  git_insurer          text null,
  git_cover_limit_zar  numeric(14,2) null,
  git_expiry           date null,
  driver_licence_expiry date null
);

-- ---------------------------------------------------------------------------
-- the loads and their legs
-- ---------------------------------------------------------------------------
create table public.loads (
  id              uuid primary key default gen_random_uuid(),
  loadcon         text not null unique,
  kind            text not null check (kind in ('LC', 'ML')),
  status          text not null default 'draft'
                    check (status in ('draft', 'active', 'delivered', 'cancelled')),
  customer_id     uuid null,
  load_value_zar  numeric(14,2) null,
  related_load_id uuid null references public.loads (id),
  notes           text null,
  created_by      uuid null default auth.uid(),
  created_at      timestamptz not null default now(),
  constraint loads_related_not_self check (related_load_id is null or related_load_id <> id)
);

create table public.legs (
  id             uuid primary key default gen_random_uuid(),
  load_id        uuid not null references public.loads (id),
  seq            int  not null,
  transporter_id uuid null references public.transporters (id),
  vehicle_id     uuid null references public.transporter_vehicles (id),
  delivery_date  date null,
  status         text not null default 'planned',
  constraint legs_load_seq_key unique (load_id, seq)
);

-- ---------------------------------------------------------------------------
-- the money - and nowhere else
-- ---------------------------------------------------------------------------
create table public.leg_financials (
  leg_id             uuid primary key references public.legs (id),
  customer_rate_share numeric(14,2) not null,
  customer_currency   text not null check (customer_currency in ('ZAR', 'USD')),
  transporter_cost    numeric(14,2) not null,
  cost_currency       text not null check (cost_currency in ('ZAR', 'USD')),
  usd_zar_rate        numeric(12,6) null,
  rate_date           date null,
  rate_source         text null,
  entered_by          uuid null default auth.uid(),
  locked_at           timestamptz null,
  locked_by           uuid null,
  -- a USD amount always needs a rate and the date of that rate
  constraint leg_financials_usd_rate_check check (
    customer_currency <> 'USD' and cost_currency <> 'USD'
    or (usd_zar_rate is not null and usd_zar_rate > 0 and rate_date is not null)
  )
);

-- ---------------------------------------------------------------------------
-- the approvals
-- ---------------------------------------------------------------------------
create table public.approval_requests (
  id           uuid primary key default gen_random_uuid(),
  operation    text not null check (operation in ('transporter_approval',
                                                  'payment_schedule_confirmation')),
  target_id    uuid not null,
  requested_by uuid not null default auth.uid(),
  status       text not null default 'pending'
                 check (status in ('pending', 'approved', 'rejected')),
  decided_by   uuid null,
  decided_at   timestamptz null,
  note         text null,
  -- the requester may never decide their own request
  constraint approval_requests_not_self_decided
    check (decided_by is null or decided_by <> requested_by)
);

-- ---------------------------------------------------------------------------
-- the GIT overrides
-- ---------------------------------------------------------------------------
create table public.git_overrides (
  id         uuid primary key default gen_random_uuid(),
  leg_id     uuid not null references public.legs (id),
  reason     text not null check (length(btrim(reason)) >= 10),
  created_by uuid null default auth.uid(),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- the audit trail - append only, written by the triggers only
-- ---------------------------------------------------------------------------
create table public.audit_log (
  id         bigserial primary key,
  at         timestamptz not null default now(),
  actor      uuid null,
  actor_role text null,
  table_name text not null,
  record_id  text null,
  action     text not null,
  old_data   jsonb null,
  new_data   jsonb null
);

-- ---------------------------------------------------------------------------
-- the internal loadcon counter - in the schema private, so that no application
-- role can reach it
-- ---------------------------------------------------------------------------
create table private.loadcon_counters (
  yymm    text primary key,
  last_no int not null default 0
);

-- ---------------------------------------------------------------------------
-- the margin view - the view itself checks the role of the caller, so that
-- only finance and management ever see a margin
-- ---------------------------------------------------------------------------
create view public.leg_margins as
  select f.leg_id,
         l.load_id,
         ( f.customer_rate_share
           * (case when f.customer_currency = 'USD' then f.usd_zar_rate else 1 end)
           - f.transporter_cost
           * (case when f.cost_currency = 'USD' then f.usd_zar_rate else 1 end)
         )::numeric(18,2) as margin_zar
    from public.leg_financials f
    join public.legs l on l.id = f.leg_id
   where private.current_app_role() in ('finance', 'management');

comment on view public.leg_margins is
  'The margin of a leg in ZAR - visible to finance and management only.';

commit;
