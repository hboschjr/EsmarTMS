-- ---------------------------------------------------------------------------
-- 20261122100000_onboarding_records.sql
--
-- PR3 - the onboarding records: the four new tables and the new columns of
-- the tables that PR3 extends.
--
-- The items of this file:
--   * public.customer_contacts   - the contacts of a customer;
--   * public.pod_checklist_items - the checklist of the documents of a
--                                   customer (POD);
--   * public.transporter_drivers - the drivers of a transporter;
--   * public.compliance_documents- the compliance documents of a transporter
--                                   (the row is the evidence that the object
--                                   in the bucket belongs to the onboarding
--                                   set);
--   * the new columns of public.customers, public.transporters and
--     public.transporter_vehicles (the registration number, the VAT number,
--     the address, the GIT contingent expiry and the server stamp
--     created_by/created_at).
--
-- Root cause / reason: the onboarding records of PR3 DO NOT EXIST YET - there
-- is no contact, no checklist item, no driver and no compliance document, so
-- the office can not onboard a customer or a transporter and the compliance
-- documents have no evidence in the database.
--
-- The rules of these records (who may do what, the server stamps, the
-- integrity of the rows) live in 20261122100100_onboarding_rules.sql.
-- ---------------------------------------------------------------------------
begin;

-- ---------------------------------------------------------------------------
-- the contacts of a customer
-- ---------------------------------------------------------------------------
create table public.customer_contacts (
  id          uuid primary key default gen_random_uuid(),
  customer_id uuid not null,
  full_name   text not null,
  email       text null,
  phone       text null,
  job_title   text null,
  is_primary  boolean not null default false,
  created_by  uuid null,
  created_at  timestamptz not null default now(),
  -- the contact belongs to a customer
  constraint customer_contacts_customer_id_fkey
    foreign key (customer_id) references public.customers (id),
  -- a contact without a name is no contact
  constraint customer_contacts_full_name_check check (btrim(full_name) <> '')
);

-- ---------------------------------------------------------------------------
-- the checklist of the documents of a customer
-- ---------------------------------------------------------------------------
create table public.pod_checklist_items (
  id            uuid primary key default gen_random_uuid(),
  customer_id   uuid not null,
  document_type text not null,
  mandatory     boolean not null default true,
  display_order integer not null,
  created_by    uuid null,
  created_at    timestamptz not null default now(),
  -- the item belongs to a customer
  constraint pod_checklist_items_customer_id_fkey
    foreign key (customer_id) references public.customers (id),
  -- the order of a checklist starts at 0
  constraint pod_checklist_items_display_order_check check (display_order >= 0)
);

-- one checklist item per document type and one item per place in the list
create unique index pod_checklist_items_customer_document_type_key
  on public.pod_checklist_items (customer_id, document_type);

create unique index pod_checklist_items_customer_display_order_key
  on public.pod_checklist_items (customer_id, display_order);

-- ---------------------------------------------------------------------------
-- the drivers of a transporter
-- ---------------------------------------------------------------------------
create table public.transporter_drivers (
  id              uuid primary key default gen_random_uuid(),
  transporter_id  uuid not null,
  full_name       text not null,
  licence_number  text null,
  licence_expiry  date null,
  phone           text null,
  created_by      uuid null,
  created_at      timestamptz not null default now(),
  -- the driver belongs to a transporter
  constraint transporter_drivers_transporter_id_fkey
    foreign key (transporter_id) references public.transporters (id),
  -- a driver without a name is no driver
  constraint transporter_drivers_full_name_check check (btrim(full_name) <> '')
);

-- the licence of a driver is unique inside the transporter - a driver without
-- a licence may be many (the licence is what identifies the driver)
create unique index transporter_drivers_transporter_licence_key
  on public.transporter_drivers (transporter_id, licence_number)
  where licence_number is not null;

-- ---------------------------------------------------------------------------
-- the compliance documents of a transporter
--
-- The row is the EVIDENCE of the onboarding set: the read of the object in
-- the bucket requires this row, so the name of the object is the path
-- 'transporters/<transporter>/compliance/<document>' - the uuid of the
-- transporter and the uuid of this row.
-- ---------------------------------------------------------------------------
create table public.compliance_documents (
  id                uuid primary key default gen_random_uuid(),
  transporter_id    uuid not null,
  vehicle_id        uuid null,
  driver_id         uuid null,
  document_type     text not null,
  expiry_date       date null,
  bucket_id         text not null default 'onboarding-documents',
  object_name       text not null,
  original_filename text null,
  uploaded_by       uuid null,
  uploaded_at       timestamptz not null default now(),
  created_by        uuid null,
  created_at        timestamptz not null default now(),
  -- the document belongs to a transporter
  constraint compliance_documents_transporter_id_fkey
    foreign key (transporter_id) references public.transporters (id),
  -- the document may belong to a vehicle ...
  constraint compliance_documents_vehicle_id_fkey
    foreign key (vehicle_id) references public.transporter_vehicles (id),
  -- ... or to a driver, but never to both
  constraint compliance_documents_driver_id_fkey
    foreign key (driver_id) references public.transporter_drivers (id),
  constraint compliance_documents_vehicle_or_driver_check
    check (vehicle_id is null or driver_id is null),
  -- the name of the object IS the path of the object
  constraint compliance_documents_object_name_check
    check (object_name = 'transporters/' || transporter_id::text
                         || '/compliance/' || id::text)
);

-- the object of a document is written once - a correction is a NEW document
-- with a NEW object
create unique index compliance_documents_object_name_key
  on public.compliance_documents (object_name);

-- ---------------------------------------------------------------------------
-- the new columns of the tables that PR3 extends
-- ---------------------------------------------------------------------------
alter table public.customers
  add column if not exists registration_number text null,
  add column if not exists vat_number          text null,
  add column if not exists address             text null,
  add column if not exists created_by          uuid null;

alter table public.transporters
  add column if not exists registration_number text null,
  add column if not exists vat_number          text null,
  add column if not exists address             text null,
  add column if not exists created_by          uuid null,
  add column if not exists created_at          timestamptz not null default now();

alter table public.transporter_vehicles
  add column if not exists git_contingent_expiry date null,
  add column if not exists created_by             uuid null,
  add column if not exists created_at             timestamptz not null default now();

-- the registration of a vehicle is unique inside the transporter
create unique index if not exists transporter_vehicles_transporter_registration_key
  on public.transporter_vehicles (transporter_id, registration);

commit;
