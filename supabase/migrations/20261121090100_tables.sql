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
  driver_licence_expiry date null,
  -- a cover limit is money: no negative amount (Herman, 21 Nov 2026 20:44 SAST)
  -- and no NaN and no Infinity.  PostgreSQL ranks NaN above every number, so
  -- "x < 'Infinity'" is FALSE for a NaN - the check refuses a NaN as well.
  constraint transporter_vehicles_cover_limit_check check (
    git_cover_limit_zar is null
    or (git_cover_limit_zar >= 0 and git_cover_limit_zar < 'Infinity')
  )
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
  constraint loads_related_not_self check (related_load_id is null or related_load_id <> id),
  -- the value of a load is money: no negative amount (Herman, 21 Nov 2026
  -- 20:44 SAST) and no NaN and no Infinity.  PostgreSQL ranks NaN above every
  -- number, so "x < 'Infinity'" is FALSE for a NaN - the check refuses it too.
  constraint loads_load_value_zar_check check (
    load_value_zar is null
    or (load_value_zar >= 0 and load_value_zar < 'Infinity')
  )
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
  ),
  -- the money of a leg is money: no negative amount (Herman, 21 Nov 2026 20:44
  -- SAST) and no NaN and no Infinity.  PostgreSQL ranks NaN above every number,
  -- so "x < 'Infinity'" is FALSE for a NaN - the checks refuse it as well.
  constraint leg_financials_rate_share_check check (
    customer_rate_share is null
    or (customer_rate_share >= 0 and customer_rate_share < 'Infinity')
  ),
  constraint leg_financials_transporter_cost_check check (
    transporter_cost is null
    or (transporter_cost >= 0 and transporter_cost < 'Infinity')
  ),
  -- a rate is a factor, not an amount: it has to be greater than zero
  constraint leg_financials_usd_zar_rate_check check (
    usd_zar_rate is null
    or (usd_zar_rate > 0 and usd_zar_rate < 'Infinity')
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
  -- an approval request is SINGLE USE: the final step (the approval of the
  -- transporter or the confirmation of the payment schedule) marks the request
  -- as consumed in the same transaction, and a consumed request may never
  -- carry a second approval.  The consumption belongs to the final step: only
  -- the database writes these two fields, never the client.
  consumed_at  timestamptz null,
  consumed_by  uuid null,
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
  reason     text not null,
  created_by uuid null default auth.uid(),
  created_at timestamptz not null default now(),
  -- a reason is a reason and not a blank: at least 10 characters that are not
  -- whitespace.  btrim() strips the spaces only, so a reason of 10 newlines
  -- would pass - every whitespace character is stripped here.  U+0085 (NEXT
  -- LINE) is a whitespace character too and [[:space:]] does not match it
  -- under C and C.UTF-8, so it is on the list of its own.
  constraint git_overrides_reason_length_check check (
    length(regexp_replace(reason,
                          U&'[[:space:]\00a0\0085\1680\2000-\200b\2028\2029\202f\205f\3000\feff]',
                          '', 'g')) >= 10
  ),
  -- the reason has to hold at least one letter or one digit: ten NEXT LINEs
  -- (U+0085), ten zero width spaces or ten dashes are no reason at all - and
  -- [[:alnum:]] matches the letters and the digits of the database locale
  -- (Cyrillic and Arabic-Indic included)
  constraint git_overrides_reason_alnum_check check (
    reason ~ '[[:alnum:]]'
  )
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
-- the marker of a consumption write
--
-- An approval request is single use and only the final step (the approval of
-- a transporter, the confirmation of a payment schedule) may consume it.  The
-- marker is written by private.consume_approval_request() while it writes the
-- consumption and it is the proof for the guard of the approval requests that
-- the write of the consumption comes from the database and not from a client.
--
-- The schema private has no grants for the application roles, so a client can
-- neither read nor write this table.
-- ---------------------------------------------------------------------------
create table private.approval_consumption_writes (
  request_id uuid primary key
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
         )::numeric as margin_zar
    from public.leg_financials f
    join public.legs l on l.id = f.leg_id
   where private.current_app_role() in ('finance', 'management');

comment on view public.leg_margins is
  'The margin of a leg in ZAR - visible to finance and management only.';

commit;
