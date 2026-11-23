-- plan: 59
-- tests/13_pr3_schema.sql
--
-- P3-01 - the schema and the integrity of the onboarding records of PR3.
--
-- This file proves that PR3 adds exactly the records that the onboarding of a
-- customer and of a transporter needs:
--
--   * public.customer_contacts, public.pod_checklist_items,
--     public.transporter_drivers and public.compliance_documents exist, with
--     row level security, with the expected columns, with the expected foreign
--     keys and unique constraints, and without any DELETE privilege;
--   * no money and no float sneaks into the new tables (the money of the
--     application lives in leg_financials and nowhere else);
--   * the integrity rules hold: a blank name, a duplicated checklist entry, a
--     document that names a vehicle AND a driver, a document whose object name
--     does not follow the storage path convention and a document that names a
--     vehicle of ANOTHER transporter are all refused;
--   * the legacy data (the customers, the transporters, the vehicles and the
--     ZAR/USD money of the seeded fixtures) is untouched by PR3.
--
-- THE ASSERTIONS ARE RED TODAY ON PURPOSE: this is step A of PR3 (the test
-- first).  The tables of PR3 do not exist yet, so every assertion about them
-- has to print "not ok" - and NOT abort the transaction.  That is why every
-- statement of this file runs inside a helper: a missing table gives a
-- "not ok" line, never a broken file.
--
-- House rules of this file:
--   * every assertion decides on a CATALOG fact or on a STORED value - never
--     on "no error" alone;
--   * a write that has to be refused is judged on the row that was NOT
--     stored;
--   * every row is made up ("Test Customer A", "Test Transporter B", ...).

begin;
\ir helpers.sql
\ir pr3_helpers.sql
\ir seed.sql

-- ---------------------------------------------------------------------------
-- SETUP - the fixtures of the assertions below.
--
-- Every statement of the setup runs through tap.p3_try, which swallows the
-- error: a table that does not exist yet must not abort the file.
-- ---------------------------------------------------------------------------
do $$ begin perform tap.p3_try($q$
  insert into public.customer_contacts (customer_id, full_name)
  values ('c0000000-0000-4000-8000-000000000001', 'Test Contact A');$q$); end $$;

do $$ begin perform tap.p3_try($q$
  insert into public.pod_checklist_items (customer_id, document_type, display_order)
  values ('c0000000-0000-4000-8000-000000000001', 'POD', 1);$q$); end $$;

do $$ begin perform tap.p3_try($q$
  insert into public.transporter_drivers (transporter_id, full_name, licence_number)
  values ('b0000000-0000-4000-8000-000000000002', 'Test Driver B', 'TEST-LIC-1');$q$); end $$;

do $$ begin perform tap.p3_try($q$
  insert into public.compliance_documents (id, transporter_id, document_type, object_name)
  values ('d0000000-0000-4000-8000-000000000001',
          'b0000000-0000-4000-8000-000000000002',
          'GIT',
          'transporters/b0000000-0000-4000-8000-000000000002/compliance/d0000000-0000-4000-8000-000000000001');$q$); end $$;

-- ===========================================================================
-- 1. the four new tables exist and row level security is on every one of them
-- ===========================================================================

select tap.is_true($sql$
  select to_regclass('public.customer_contacts') is not null;$sql$,
  'P3-01: the table public.customer_contacts exists');

select tap.is_true($sql$
  select to_regclass('public.pod_checklist_items') is not null;$sql$,
  'P3-01: the table public.pod_checklist_items exists');

select tap.is_true($sql$
  select to_regclass('public.transporter_drivers') is not null;$sql$,
  'P3-01: the table public.transporter_drivers exists');

select tap.is_true($sql$
  select to_regclass('public.compliance_documents') is not null;$sql$,
  'P3-01: the table public.compliance_documents exists');

select tap.is_true($sql$
  select coalesce((select c.relrowsecurity
                      from pg_class c
                     where c.oid = to_regclass('public.customer_contacts')), false);$sql$,
  'P3-01: row level security is enabled on public.customer_contacts');

select tap.is_true($sql$
  select coalesce((select c.relrowsecurity
                      from pg_class c
                     where c.oid = to_regclass('public.pod_checklist_items')), false);$sql$,
  'P3-01: row level security is enabled on public.pod_checklist_items');

select tap.is_true($sql$
  select coalesce((select c.relrowsecurity
                      from pg_class c
                     where c.oid = to_regclass('public.transporter_drivers')), false);$sql$,
  'P3-01: row level security is enabled on public.transporter_drivers');

select tap.is_true($sql$
  select coalesce((select c.relrowsecurity
                      from pg_class c
                     where c.oid = to_regclass('public.compliance_documents')), false);$sql$,
  'P3-01: row level security is enabled on public.compliance_documents');

-- ===========================================================================
-- 2. the columns of the new tables
--
-- The expected columns, the expected types and the expected NOT NULL and
-- DEFAULT rules are listed in the VALUES list of every assertion, so that a
-- wrong column is named in the source of the test.
-- ===========================================================================

select tap.is_true($sql$
  with expected (column_name, data_type) as (values
    ('id',           'uuid'),
    ('customer_id',  'uuid'),
    ('full_name',    'text'),
    ('email',        'text'),
    ('phone',        'text'),
    ('job_title',    'text'),
    ('is_primary',   'boolean'),
    ('created_by',   'uuid'),
    ('created_at',   'timestamp with time zone')
  )
  select to_regclass('public.customer_contacts') is not null
     and not exists (
           select 1
             from expected e
            where not exists (
                    select 1
                      from information_schema.columns c
                     where c.table_schema = 'public'
                       and c.table_name   = 'customer_contacts'
                       and c.column_name  = e.column_name
                       and c.data_type    = e.data_type));$sql$,
  'P3-01: public.customer_contacts has the expected columns');

select tap.is_true($sql$
  with expected (column_name, data_type, not_null, default_pattern) as (values
    ('id',         'uuid',    true,  '%gen_random_uuid%'),
    ('customer_id','uuid',    true,  null),
    ('full_name',  'text',    true,  null),
    ('is_primary', 'boolean', true,  '%false%')
  )
  select to_regclass('public.customer_contacts') is not null
     and not exists (
           select 1
             from expected e
            where not exists (
                    select 1
                      from information_schema.columns c
                     where c.table_schema = 'public'
                       and c.table_name   = 'customer_contacts'
                       and c.column_name  = e.column_name
                       and c.data_type    = e.data_type
                       and (e.not_null is null
                            or (e.not_null and c.is_nullable = 'NO')
                            or (not e.not_null and c.is_nullable = 'YES'))
                       and (e.default_pattern is null
                            or coalesce(c.column_default, '') ilike e.default_pattern)));$sql$,
  'P3-01: public.customer_contacts has the expected NOT NULL and DEFAULT rules');

select tap.is_true($sql$
  with expected (column_name, data_type) as (values
    ('id',            'uuid'),
    ('customer_id',   'uuid'),
    ('document_type', 'text'),
    ('mandatory',     'boolean'),
    ('display_order', 'integer'),
    ('created_by',    'uuid'),
    ('created_at',    'timestamp with time zone')
  )
  select to_regclass('public.pod_checklist_items') is not null
     and not exists (
           select 1
             from expected e
            where not exists (
                    select 1
                      from information_schema.columns c
                     where c.table_schema = 'public'
                       and c.table_name   = 'pod_checklist_items'
                       and c.column_name  = e.column_name
                       and c.data_type    = e.data_type));$sql$,
  'P3-01: public.pod_checklist_items has the expected columns');

select tap.is_true($sql$
  with expected (column_name, data_type, not_null, default_pattern) as (values
    ('id',            'uuid',    true,  '%gen_random_uuid%'),
    ('customer_id',   'uuid',    true,  null),
    ('document_type', 'text',    true,  null),
    ('mandatory',     'boolean', true,  '%true%'),
    ('display_order', 'integer', true,  null)
  )
  select to_regclass('public.pod_checklist_items') is not null
     and not exists (
           select 1
             from expected e
            where not exists (
                    select 1
                      from information_schema.columns c
                     where c.table_schema = 'public'
                       and c.table_name   = 'pod_checklist_items'
                       and c.column_name  = e.column_name
                       and c.data_type    = e.data_type
                       and (e.not_null is null
                            or (e.not_null and c.is_nullable = 'NO')
                            or (not e.not_null and c.is_nullable = 'YES'))
                       and (e.default_pattern is null
                            or coalesce(c.column_default, '') ilike e.default_pattern)));$sql$,
  'P3-01: public.pod_checklist_items has the expected NOT NULL and DEFAULT rules');

select tap.is_true($sql$
  with expected (column_name, data_type) as (values
    ('id',              'uuid'),
    ('transporter_id',  'uuid'),
    ('full_name',       'text'),
    ('licence_number',  'text'),
    ('licence_expiry',  'date'),
    ('phone',           'text'),
    ('created_by',      'uuid'),
    ('created_at',      'timestamp with time zone')
  )
  select to_regclass('public.transporter_drivers') is not null
     and not exists (
           select 1
             from expected e
            where not exists (
                    select 1
                      from information_schema.columns c
                     where c.table_schema = 'public'
                       and c.table_name   = 'transporter_drivers'
                       and c.column_name  = e.column_name
                       and c.data_type    = e.data_type));$sql$,
  'P3-01: public.transporter_drivers has the expected columns');

select tap.is_true($sql$
  with expected (column_name, data_type, not_null, default_pattern) as (values
    ('id',             'uuid',   true, '%gen_random_uuid%'),
    ('transporter_id', 'uuid',   true, null),
    ('full_name',      'text',   true, null)
  )
  select to_regclass('public.transporter_drivers') is not null
     and not exists (
           select 1
             from expected e
            where not exists (
                    select 1
                      from information_schema.columns c
                     where c.table_schema = 'public'
                       and c.table_name   = 'transporter_drivers'
                       and c.column_name  = e.column_name
                       and c.data_type    = e.data_type
                       and (e.not_null is null
                            or (e.not_null and c.is_nullable = 'NO')
                            or (not e.not_null and c.is_nullable = 'YES'))
                       and (e.default_pattern is null
                            or coalesce(c.column_default, '') ilike e.default_pattern)));$sql$,
  'P3-01: public.transporter_drivers has the expected NOT NULL and DEFAULT rules');

select tap.is_true($sql$
  with expected (column_name, data_type) as (values
    ('id',                'uuid'),
    ('transporter_id',    'uuid'),
    ('vehicle_id',        'uuid'),
    ('driver_id',         'uuid'),
    ('document_type',     'text'),
    ('expiry_date',       'date'),
    ('bucket_id',         'text'),
    ('object_name',       'text'),
    ('original_filename', 'text'),
    ('uploaded_by',       'uuid'),
    ('uploaded_at',       'timestamp with time zone'),
    ('created_by',        'uuid'),
    ('created_at',        'timestamp with time zone')
  )
  select to_regclass('public.compliance_documents') is not null
     and not exists (
           select 1
             from expected e
            where not exists (
                    select 1
                      from information_schema.columns c
                     where c.table_schema = 'public'
                       and c.table_name   = 'compliance_documents'
                       and c.column_name  = e.column_name
                       and c.data_type    = e.data_type));$sql$,
  'P3-01: public.compliance_documents has the expected columns');

select tap.is_true($sql$
  with expected (column_name, data_type, not_null, default_pattern) as (values
    ('id',             'uuid',   true,  '%gen_random_uuid%'),
    ('transporter_id', 'uuid',   true,  null),
    ('document_type',  'text',   true,  null),
    ('bucket_id',      'text',   true,  '%onboarding-documents%'),
    ('object_name',    'text',   true,  null)
  )
  select to_regclass('public.compliance_documents') is not null
     and not exists (
           select 1
             from expected e
            where not exists (
                    select 1
                      from information_schema.columns c
                     where c.table_schema = 'public'
                       and c.table_name   = 'compliance_documents'
                       and c.column_name  = e.column_name
                       and c.data_type    = e.data_type
                       and (e.not_null is null
                            or (e.not_null and c.is_nullable = 'NO')
                            or (not e.not_null and c.is_nullable = 'YES'))
                       and (e.default_pattern is null
                            or coalesce(c.column_default, '') ilike e.default_pattern)));$sql$,
  'P3-01: public.compliance_documents has the expected NOT NULL and DEFAULT rules');

-- the new columns on the tables that PR3 extends
select tap.is_true($sql$
  with expected (column_name, data_type) as (values
    ('created_by',        'uuid'),
    ('registration_number','text'),
    ('vat_number',        'text'),
    ('address',           'text')
  )
  select not exists (
           select 1
             from expected e
            where not exists (
                    select 1
                      from information_schema.columns c
                     where c.table_schema = 'public'
                       and c.table_name   = 'customers'
                       and c.column_name  = e.column_name
                       and c.data_type    = e.data_type));$sql$,
  'P3-01: public.customers has the new PR3 columns');

select tap.is_true($sql$
  with expected (column_name, data_type) as (values
    ('registration_number','text'),
    ('vat_number',        'text'),
    ('address',           'text'),
    ('created_by',        'uuid'),
    ('created_at',        'timestamp with time zone')
  )
  select not exists (
           select 1
             from expected e
            where not exists (
                    select 1
                      from information_schema.columns c
                     where c.table_schema = 'public'
                       and c.table_name   = 'transporters'
                       and c.column_name  = e.column_name
                       and c.data_type    = e.data_type));$sql$,
  'P3-01: public.transporters has the new PR3 columns');

select tap.is_true($sql$
  with expected (column_name, data_type) as (values
    ('git_contingent_expiry','date'),
    ('created_by',           'uuid'),
    ('created_at',           'timestamp with time zone')
  )
  select not exists (
           select 1
             from expected e
            where not exists (
                    select 1
                      from information_schema.columns c
                     where c.table_schema = 'public'
                       and c.table_name   = 'transporter_vehicles'
                       and c.column_name  = e.column_name
                       and c.data_type    = e.data_type));$sql$,
  'P3-01: public.transporter_vehicles has the new PR3 columns');

-- Tommy's decision D2: PR3 itself adds NO customer-reference column to the
-- loads (no customer_reference, no request details, no commercial
-- requirements).
--
-- The ONE column that PR3 adds to the loads is public.loads.edit_reason, and it
-- is the column of D7 (the written reason of a management edit of a delivered
-- load - P3-06k).  The owner has ruled (rule 15s, 22 Nov 2026): D2 bars the
-- CUSTOMER-REFERENCE fields, D7 needs edit_reason, so the list of the columns
-- of the loads allows EXACTLY that one column and nothing else.
--
-- BE-1 (the plan of 23 Nov 2026, Herman's OK, Max's decisions of 23 Nov 2026
-- 10:07 SAST) adds SEVEN approved fields to the loads:
--
--   customer_reference, customer_request_details, commercial_requirements,
--   depot, controller, loadcon_sent_to_transporter_at and
--   loadcon_sent_to_customer_at.
--
-- This assertion stays an EXACT allowlist: it still refuses every column
-- that nobody approved - it is the guard against a column that sneaks into
-- the loads - and it now names the seven fields of BE-1 next to the
-- edit_reason of D7.  The assertion is RED until the migration of BE-1 is
-- applied (the seven columns do not exist yet).
--
-- The columns of D7 on the LEGS (public.legs.edit_reason and the three frozen
-- GIT snapshot columns) are not in this list - this assertion is about the
-- loads only.
select tap.is_true($sql$
  select (select array_agg(c.column_name::text order by c.column_name)
            from information_schema.columns c
           where c.table_schema = 'public'
             and c.table_name   = 'loads')
       = array['commercial_requirements','controller','created_at','created_by','customer_id',
               'customer_reference','customer_request_details','depot','edit_reason','id','kind',
               'load_value_zar','loadcon','loadcon_sent_to_customer_at',
               'loadcon_sent_to_transporter_at','notes','related_load_id','status'];$sql$,
  'P3-01: public.loads carries exactly the approved columns - the edit_reason of D7 and the seven fields of BE-1 - and no other column');

-- Tommy's decision D3: there is no "untrusted" column anywhere
select tap.is_true($sql$
  select not exists (
           select 1
             from information_schema.columns c
            where c.table_schema = 'public'
              and c.column_name  = 'untrusted');$sql$,
  'P3-01: there is no untrusted column anywhere in the schema public (decision D3)');

-- ===========================================================================
-- 3. the foreign keys of the new tables
-- ===========================================================================

select tap.is_true($sql$
  select exists (
           select 1
             from pg_constraint con
             join pg_class rel on rel.oid = con.conrelid
             join pg_namespace n on n.oid = rel.relnamespace
             join pg_class frel on frel.oid = con.confrelid
            where n.nspname   = 'public'
              and rel.relname = 'customer_contacts'
              and con.contype = 'f'
              and frel.relname = 'customers'
              and pg_get_constraintdef(con.oid)
                  ~ '^FOREIGN KEY \(customer_id\) REFERENCES customers\(id\)');$sql$,
  'P3-01: customer_contacts.customer_id references customers(id)');

select tap.is_true($sql$
  select exists (
           select 1
             from pg_constraint con
             join pg_class rel on rel.oid = con.conrelid
             join pg_namespace n on n.oid = rel.relnamespace
             join pg_class frel on frel.oid = con.confrelid
            where n.nspname   = 'public'
              and rel.relname = 'pod_checklist_items'
              and con.contype = 'f'
              and frel.relname = 'customers'
              and pg_get_constraintdef(con.oid)
                  ~ '^FOREIGN KEY \(customer_id\) REFERENCES customers\(id\)');$sql$,
  'P3-01: pod_checklist_items.customer_id references customers(id)');

select tap.is_true($sql$
  select exists (
           select 1
             from pg_constraint con
             join pg_class rel on rel.oid = con.conrelid
             join pg_namespace n on n.oid = rel.relnamespace
             join pg_class frel on frel.oid = con.confrelid
            where n.nspname   = 'public'
              and rel.relname = 'transporter_drivers'
              and con.contype = 'f'
              and frel.relname = 'transporters'
              and pg_get_constraintdef(con.oid)
                  ~ '^FOREIGN KEY \(transporter_id\) REFERENCES transporters\(id\)');$sql$,
  'P3-01: transporter_drivers.transporter_id references transporters(id)');

select tap.is_true($sql$
  select exists (
           select 1
             from pg_constraint con
             join pg_class rel on rel.oid = con.conrelid
             join pg_namespace n on n.oid = rel.relnamespace
             join pg_class frel on frel.oid = con.confrelid
            where n.nspname   = 'public'
              and rel.relname = 'compliance_documents'
              and con.contype = 'f'
              and frel.relname = 'transporters'
              and pg_get_constraintdef(con.oid)
                  ~ '^FOREIGN KEY \(transporter_id\) REFERENCES transporters\(id\)');$sql$,
  'P3-01: compliance_documents.transporter_id references transporters(id)');

select tap.is_true($sql$
  select exists (
           select 1
             from pg_constraint con
             join pg_class rel on rel.oid = con.conrelid
             join pg_namespace n on n.oid = rel.relnamespace
             join pg_class frel on frel.oid = con.confrelid
            where n.nspname   = 'public'
              and rel.relname = 'compliance_documents'
              and con.contype = 'f'
              and frel.relname = 'transporter_vehicles'
              and pg_get_constraintdef(con.oid)
                  ~ '^FOREIGN KEY \(vehicle_id\) REFERENCES transporter_vehicles\(id\)');$sql$,
  'P3-01: compliance_documents.vehicle_id references transporter_vehicles(id)');

select tap.is_true($sql$
  select exists (
           select 1
             from pg_constraint con
             join pg_class rel on rel.oid = con.conrelid
             join pg_namespace n on n.oid = rel.relnamespace
             join pg_class frel on frel.oid = con.confrelid
            where n.nspname   = 'public'
              and rel.relname = 'compliance_documents'
              and con.contype = 'f'
              and frel.relname = 'transporter_drivers'
              and pg_get_constraintdef(con.oid)
                  ~ '^FOREIGN KEY \(driver_id\) REFERENCES transporter_drivers\(id\)');$sql$,
  'P3-01: compliance_documents.driver_id references transporter_drivers(id)');

-- ===========================================================================
-- 4. the unique constraints
--
-- A unique rule may be a table constraint or a unique index, so every
-- assertion looks at the index that backs it (pg_index) - a unique constraint
-- always has one.
-- ===========================================================================

select tap.is_true($sql$
  select exists (
           select 1
             from pg_index i
             join pg_class rel on rel.oid = i.indrelid
             join pg_namespace n on n.oid = rel.relnamespace
            where n.nspname   = 'public'
              and rel.relname = 'pod_checklist_items'
              and i.indisunique
              and i.indpred is null
              and i.indnkeyatts = 2
              and (select array_agg(a.attname::text order by k.ord)
                     from unnest(i.indkey) with ordinality as k(attnum, ord)
                     join pg_attribute a
                       on a.attrelid = i.indrelid and a.attnum = k.attnum)
                  = array['customer_id','document_type']);$sql$,
  'P3-01: pod_checklist_items is unique on (customer_id, document_type)');

select tap.is_true($sql$
  select exists (
           select 1
             from pg_index i
             join pg_class rel on rel.oid = i.indrelid
             join pg_namespace n on n.oid = rel.relnamespace
            where n.nspname   = 'public'
              and rel.relname = 'pod_checklist_items'
              and i.indisunique
              and i.indpred is null
              and i.indnkeyatts = 2
              and (select array_agg(a.attname::text order by k.ord)
                     from unnest(i.indkey) with ordinality as k(attnum, ord)
                     join pg_attribute a
                       on a.attrelid = i.indrelid and a.attnum = k.attnum)
                  = array['customer_id','display_order']);$sql$,
  'P3-01: pod_checklist_items is unique on (customer_id, display_order)');

select tap.is_true($sql$
  select exists (
           select 1
             from pg_index i
             join pg_class rel on rel.oid = i.indrelid
             join pg_namespace n on n.oid = rel.relnamespace
            where n.nspname   = 'public'
              and rel.relname = 'transporter_drivers'
              and i.indisunique
              and i.indpred is not null
              and i.indnkeyatts = 2
              and (select array_agg(a.attname::text order by k.ord)
                     from unnest(i.indkey) with ordinality as k(attnum, ord)
                     join pg_attribute a
                       on a.attrelid = i.indrelid and a.attnum = k.attnum)
                  = array['transporter_id','licence_number']
              and pg_get_expr(i.indpred, i.indrelid)
                  ~ 'licence_number IS NOT NULL');$sql$,
  'P3-01: transporter_drivers is unique on (transporter_id, licence_number) where the licence is not null');

select tap.is_true($sql$
  select exists (
           select 1
             from pg_index i
             join pg_class rel on rel.oid = i.indrelid
             join pg_namespace n on n.oid = rel.relnamespace
            where n.nspname   = 'public'
              and rel.relname = 'compliance_documents'
              and i.indisunique
              and i.indnkeyatts = 1
              and (select array_agg(a.attname::text order by k.ord)
                     from unnest(i.indkey) with ordinality as k(attnum, ord)
                     join pg_attribute a
                       on a.attrelid = i.indrelid and a.attnum = k.attnum)
                  = array['object_name']);$sql$,
  'P3-01: compliance_documents.object_name is unique');

select tap.is_true($sql$
  select exists (
           select 1
             from pg_index i
             join pg_class rel on rel.oid = i.indrelid
             join pg_namespace n on n.oid = rel.relnamespace
            where n.nspname   = 'public'
              and rel.relname = 'transporter_vehicles'
              and i.indisunique
              and i.indnkeyatts = 2
              and (select array_agg(a.attname::text order by k.ord)
                     from unnest(i.indkey) with ordinality as k(attnum, ord)
                     join pg_attribute a
                       on a.attrelid = i.indrelid and a.attnum = k.attnum)
                  = array['transporter_id','registration']);$sql$,
  'P3-01: transporter_vehicles is unique on (transporter_id, registration)');

-- ===========================================================================
-- 5. the check of the checklist order
-- ===========================================================================

select tap.is_true($sql$
  select exists (
           select 1
             from pg_constraint con
             join pg_class rel on rel.oid = con.conrelid
             join pg_namespace n on n.oid = rel.relnamespace
            where n.nspname   = 'public'
              and rel.relname = 'pod_checklist_items'
              and con.contype = 'c'
              and pg_get_constraintdef(con.oid) ~ 'display_order >= 0');$sql$,
  'P3-01: pod_checklist_items.display_order may not be negative');

-- ===========================================================================
-- 6. nobody may delete a row of the new tables
-- ===========================================================================

select tap.is_true($sql$
  select to_regclass('public.customer_contacts')     is not null
     and to_regclass('public.pod_checklist_items')   is not null
     and to_regclass('public.transporter_drivers')  is not null
     and to_regclass('public.compliance_documents') is not null
     and not exists (
           select 1
             from information_schema.role_table_grants g
            where g.table_schema   = 'public'
              and g.table_name     in ('customer_contacts','pod_checklist_items',
                                        'transporter_drivers','compliance_documents')
              and g.privilege_type = 'DELETE'
              and g.grantee        in ('anon','authenticated','PUBLIC'));$sql$,
  'P3-01: no role may delete a row of the new tables');

-- ===========================================================================
-- 7. no money and no float in the new tables
--
-- The money of the application lives in public.leg_financials and NOWHERE
-- else.  The four new tables carry no amount at all: the only numeric looking
-- column of the four new tables is pod_checklist_items.display_order (an
-- integer - the order of a checklist, not an amount); customer_contacts.
-- is_primary and pod_checklist_items.mandatory are booleans, the dates are
-- dates and the identifiers are uuids.
-- ===========================================================================

select tap.is_true($sql$
  select to_regclass('public.customer_contacts')     is not null
     and to_regclass('public.pod_checklist_items')   is not null
     and to_regclass('public.transporter_drivers')  is not null
     and to_regclass('public.compliance_documents') is not null
     and not exists (
           select 1
             from information_schema.columns c
            where c.table_schema = 'public'
              and c.table_name   in ('customer_contacts','pod_checklist_items',
                                     'transporter_drivers','compliance_documents')
              and c.data_type    in ('numeric','decimal','money','real',
                                     'double precision'));$sql$,
  'P3-01: the new tables carry no money and no float column');

select tap.is_true($sql$
  select to_regclass('public.customer_contacts')     is not null
     and to_regclass('public.pod_checklist_items')   is not null
     and to_regclass('public.transporter_drivers')  is not null
     and to_regclass('public.compliance_documents') is not null
     and (select count(*)
            from information_schema.columns c
           where c.table_schema = 'public'
             and c.table_name   in ('customer_contacts','pod_checklist_items',
                                    'transporter_drivers','compliance_documents')
             and c.data_type    in ('smallint','integer','bigint')) = 1
     and exists (select 1
                   from information_schema.columns c
                  where c.table_schema = 'public'
                    and c.table_name   = 'pod_checklist_items'
                    and c.column_name  = 'display_order'
                    and c.data_type    = 'integer');$sql$,
  'P3-01: the only whole number column of the new tables is pod_checklist_items.display_order');

-- ===========================================================================
-- 8. the positive controls - a valid row of every new table is accepted
-- ===========================================================================

select tap.is_count($sql$
  select tap.p3_try('insert into public.customer_contacts (customer_id, full_name) values (''c0000000-0000-4000-8000-000000000001'', ''Test Contact A Control'')');
  select count(*) from public.customer_contacts where full_name = 'Test Contact A Control';$sql$,
  1,
  'P3-01: a valid customer contact is stored');

select tap.is_count($sql$
  select count(*) from public.customer_contacts
   where full_name = 'Test Contact A Control'
     and is_primary = false;$sql$,
  1,
  'P3-01: the stored customer contact has is_primary = false (the default)');

select tap.is_count($sql$
  select tap.p3_try('insert into public.pod_checklist_items (customer_id, document_type, display_order) values (''c0000000-0000-4000-8000-000000000001'', ''INVOICE'', 2)');
  select count(*) from public.pod_checklist_items
   where customer_id = 'c0000000-0000-4000-8000-000000000001'
     and document_type = 'INVOICE'
     and display_order = 2;$sql$,
  1,
  'P3-01: a valid checklist item of Test Customer A is stored');

select tap.is_count($sql$
  select tap.p3_try('insert into public.transporter_drivers (transporter_id, full_name, licence_number) values (''b0000000-0000-4000-8000-000000000002'', ''Test Driver B Control'', ''TEST-LIC-2'')');
  select count(*) from public.transporter_drivers
   where transporter_id = 'b0000000-0000-4000-8000-000000000002'
     and licence_number = 'TEST-LIC-2'
     and full_name = 'Test Driver B Control';$sql$,
  1,
  'P3-01: a valid driver of Test Transporter B is stored');

select tap.is_count($sql$
  select tap.p3_try('insert into public.compliance_documents (id, transporter_id, document_type, object_name) values (''d0000000-0000-4000-8000-000000000002'', ''b0000000-0000-4000-8000-000000000002'', ''GIT'', ''transporters/b0000000-0000-4000-8000-000000000002/compliance/d0000000-0000-4000-8000-000000000002'')');
  select count(*) from public.compliance_documents
   where id = 'd0000000-0000-4000-8000-000000000002'
     and object_name = 'transporters/b0000000-0000-4000-8000-000000000002/compliance/d0000000-0000-4000-8000-000000000002'
     and transporter_id = 'b0000000-0000-4000-8000-000000000002';$sql$,
  1,
  'P3-01: a valid compliance document with the storage path convention is stored');

select tap.is_count($sql$
  select count(*) from public.compliance_documents
   where id = 'd0000000-0000-4000-8000-000000000002'
     and bucket_id = 'onboarding-documents';$sql$,
  1,
  'P3-01: the stored compliance document has bucket_id = onboarding-documents (the default)');

select tap.is_count($sql$
  select tap.p3_try('insert into public.compliance_documents (id, transporter_id, document_type, expiry_date, object_name) values (''d0000000-0000-4000-8000-000000000003'', ''b0000000-0000-4000-8000-000000000002'', ''GIT'', null, ''transporters/b0000000-0000-4000-8000-000000000002/compliance/d0000000-0000-4000-8000-000000000003'')');
  select count(*) from public.compliance_documents
   where id = 'd0000000-0000-4000-8000-000000000003'
     and expiry_date is null;$sql$,
  1,
  'P3-01: a compliance document without an expiry date (a document that does not expire) is stored');

select tap.is_count($sql$
  select tap.p3_try('insert into public.compliance_documents (id, transporter_id, document_type, expiry_date, object_name) values (''d0000000-0000-4000-8000-000000000004'', ''b0000000-0000-4000-8000-000000000002'', ''GIT'', current_date + 365, ''transporters/b0000000-0000-4000-8000-000000000002/compliance/d0000000-0000-4000-8000-000000000004'')');
  select count(*) from public.compliance_documents
   where id = 'd0000000-0000-4000-8000-000000000004'
     and expiry_date = current_date + 365;$sql$,
  1,
  'P3-01: a compliance document with an expiry date in the future is stored');

-- the stamps belong to the server: a client may never name them
select tap.is_count($sql$
  select tap.p3_try('insert into public.compliance_documents (id, transporter_id, document_type, uploaded_by, created_by, object_name) values (''d0000000-0000-4000-8000-000000000005'', ''b0000000-0000-4000-8000-000000000002'', ''GIT'', ''a0000000-0000-4000-8000-000000000002'', ''a0000000-0000-4000-8000-000000000002'', ''transporters/b0000000-0000-4000-8000-000000000002/compliance/d0000000-0000-4000-8000-000000000005'')');
  select count(*) from public.compliance_documents
   where id = 'd0000000-0000-4000-8000-000000000005'
     and (uploaded_by = 'a0000000-0000-4000-8000-000000000002'
          or created_by  = 'a0000000-0000-4000-8000-000000000002');$sql$,
  0,
  'P3-01: a client may not name the server stamp of a compliance document');

-- the stamps are frozen on an UPDATE
select tap.is_true($sql$
  do $$
  declare
    v_b record;
    v_a record;
  begin
    select created_at, created_by, uploaded_by, uploaded_at
      into v_b
      from public.compliance_documents
     where id = 'd0000000-0000-4000-8000-000000000001';

    perform tap.p3_try('update public.compliance_documents
                           set created_at  = created_at  + interval ''1 day'',
                               created_by  = ''a0000000-0000-4000-8000-000000000002'',
                               uploaded_by = ''a0000000-0000-4000-8000-000000000002'',
                               uploaded_at = uploaded_at + interval ''1 day''
                         where id = ''d0000000-0000-4000-8000-000000000001''');

    select created_at, created_by, uploaded_by, uploaded_at
      into v_a
      from public.compliance_documents
     where id = 'd0000000-0000-4000-8000-000000000001';

    if (v_a.created_at, v_a.created_by, v_a.uploaded_by, v_a.uploaded_at)
       is distinct from
       (v_b.created_at, v_b.created_by, v_b.uploaded_by, v_b.uploaded_at) then
      raise exception 'the server stamp of the document was changed';
    end if;
  end $$;
  select true;$sql$,
  'P3-01: the server stamps of a compliance document are frozen on UPDATE');

-- ===========================================================================
-- 9. the integrity rules - every one of them is refused
-- ===========================================================================

select tap.is_count($sql$
  select tap.p3_try('insert into public.customer_contacts (customer_id, full_name) values (''c0000000-0000-4000-8000-000000000001'', '''')');
  select count(*) from public.customer_contacts where full_name = '';$sql$,
  0,
  'P3-01: a customer contact without a name is refused');

select tap.is_count($sql$
  select tap.p3_try('insert into public.customer_contacts (customer_id, full_name) values (''c0000000-0000-4000-8000-000000000001'', ''   '')');
  select count(*) from public.customer_contacts where full_name = '   ';$sql$,
  0,
  'P3-01: a customer contact with a blank name is refused');

select tap.is_count($sql$
  select tap.p3_try('insert into public.transporter_drivers (transporter_id, full_name) values (''b0000000-0000-4000-8000-000000000002'', '''')');
  select count(*) from public.transporter_drivers where full_name = '';$sql$,
  0,
  'P3-01: a driver without a name is refused');

select tap.is_count($sql$
  select tap.p3_try('insert into public.pod_checklist_items (customer_id, document_type, display_order) values (''c0000000-0000-4000-8000-000000000001'', ''POD'', 7)');
  select count(*) from public.pod_checklist_items
   where customer_id = 'c0000000-0000-4000-8000-000000000001'
     and document_type = 'POD';$sql$,
  1,
  'P3-01: a second checklist item with the same document type is refused');

select tap.is_count($sql$
  select tap.p3_try('insert into public.pod_checklist_items (customer_id, document_type, display_order) values (''c0000000-0000-4000-8000-000000000001'', ''POD-OTHER'', 1)');
  select count(*) from public.pod_checklist_items
   where customer_id = 'c0000000-0000-4000-8000-000000000001'
     and display_order = 1;$sql$,
  1,
  'P3-01: a second checklist item with the same order is refused');

select tap.is_count($sql$
  select tap.p3_try('insert into public.compliance_documents (id, transporter_id, vehicle_id, driver_id, document_type, object_name) values (''d0000000-0000-4000-8000-000000000006'', ''b0000000-0000-4000-8000-000000000002'', ''f0000000-0000-4000-8000-000000000002'', (select d.id from public.transporter_drivers d where d.transporter_id = ''b0000000-0000-4000-8000-000000000002'' limit 1), ''GIT'', ''transporters/b0000000-0000-4000-8000-000000000002/compliance/d0000000-0000-4000-8000-000000000006'')');
  select count(*) from public.compliance_documents
   where id = 'd0000000-0000-4000-8000-000000000006';$sql$,
  0,
  'P3-01: a compliance document that names a vehicle AND a driver is refused');

select tap.is_count($sql$
  select tap.p3_try('insert into public.compliance_documents (id, transporter_id, document_type, object_name) values (''d0000000-0000-4000-8000-000000000007'', ''b0000000-0000-4000-8000-000000000002'', ''GIT'', ''wrong/path.pdf'')');
  select count(*) from public.compliance_documents
   where id = 'd0000000-0000-4000-8000-000000000007';$sql$,
  0,
  'P3-01: a compliance document whose object name breaks the storage path convention is refused');

select tap.is_count($sql$
  select tap.p3_try('insert into public.compliance_documents (id, transporter_id, vehicle_id, document_type, object_name) values (''d0000000-0000-4000-8000-000000000008'', ''b0000000-0000-4000-8000-000000000002'', ''f0000000-0000-4000-8000-000000000001'', ''GIT'', ''transporters/b0000000-0000-4000-8000-000000000002/compliance/d0000000-0000-4000-8000-000000000008'')');
  select count(*) from public.compliance_documents
   where id = 'd0000000-0000-4000-8000-000000000008';$sql$,
  0,
  'P3-01: a compliance document that names a vehicle of ANOTHER transporter is refused');

-- ===========================================================================
-- 10. the positive control on the legacy data - PR3 touches none of it
-- ===========================================================================

select tap.is_count($sql$
  select count(*) from public.customers;$sql$,
  3,
  'P3-01: the three seeded customers are still there');

select tap.is_count($sql$
  select count(*) from public.transporters;$sql$,
  2,
  'P3-01: the two seeded transporters are still there');

select tap.is_count($sql$
  select count(*) from public.transporter_vehicles;$sql$,
  8,
  'P3-01: the eight seeded vehicles are still there');

select tap.is_count($sql$
  select count(*) from public.loads where load_value_zar = 50000.00;$sql$,
  1,
  'P3-01: the seeded ZAR amount of the load is still stored');

select tap.is_count($sql$
  select count(*) from public.leg_financials
   where customer_rate_share = 1000.00
     and customer_currency   = 'USD'
     and usd_zar_rate        = 18.000000;$sql$,
  1,
  'P3-01: the seeded USD amount of the leg is still stored');

rollback;
