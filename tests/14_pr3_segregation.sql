-- plan: 259
-- tests/14_pr3_segregation.sql
--
-- P3-02 - the segregation of the onboarding records of PR3.
--
-- PR3 adds four tables to the application:
--
--   public.customer_contacts, public.pod_checklist_items,
--   public.transporter_drivers and public.compliance_documents
--
-- and it extends public.customers, public.transporters and
-- public.transporter_vehicles with a few columns.  This file proves WHO may do
-- WHAT with them - the whole matrix, role by role:
--
--   * the four new tables: READ by finance, administration, operations and
--     management - HERMES GETS NOTHING (Tommy's decision D1);
--     INSERT and UPDATE by administration and management only;
--     DELETE by nobody at all;
--   * public.customers and public.transporter_vehicles: READ by the five
--     office roles (hermes included), INSERT and UPDATE by administration and
--     management;
--   * public.transporters: READ by the five office roles, INSERT and UPDATE
--     by administration and management - finance may only CONFIRM a payment
--     schedule;
--   * the app_users roles `customer` and `transporter`: NOTHING on every one
--     of these tables;
--   * the anon role: NOTHING;
--   * a logged-in user WITHOUT an app_users row: NOTHING, even though its
--     user metadata claims the management role.
--
-- THE ASSERTIONS ARE RED TODAY ON PURPOSE: this is step A of PR3 (the test
-- first).  The four new tables do not exist yet, so every assertion about them
-- has to print "not ok" - and NOT abort the transaction.  That is why every
-- statement of this file runs inside a helper.
--
-- House rules of this file:
--   * every cell of the matrix decides on the STORED state: a read that has to
--     succeed returns the row, a read that has to fail returns no row at all,
--     a write that has to succeed stores the row and a write that has to fail
--     stores NOTHING;
--   * a write that has to be refused may be refused with an error or it may be
--     ignored silently - in both cases the STORED value decides, and the
--     refusal has to be a REAL one (tap.p3_refused): a table that does not
--     exist yet proves nothing;
--   * every row is made up ("Test Customer A", "Test Transporter B", ...).

begin;
\ir helpers.sql
\ir pr3_helpers.sql
\ir seed.sql

-- ---------------------------------------------------------------------------
-- SETUP - the row of every table that the matrix works with.
--
-- Every statement of the setup runs through tap.p3_try, which swallows the
-- error: a table that does not exist yet must not abort the file.
-- ---------------------------------------------------------------------------
do $$ begin perform tap.p3_try($q$
  insert into public.customer_contacts (id, customer_id, full_name)
  values ('cc000000-0000-4000-8000-000000000001',
          'c0000000-0000-4000-8000-000000000001',
          'Test Contact A');$q$); end $$;

do $$ begin perform tap.p3_try($q$
  insert into public.pod_checklist_items (id, customer_id, document_type, display_order)
  values ('pc000000-0000-4000-8000-000000000001',
          'c0000000-0000-4000-8000-000000000001',
          'POD', 1);$q$); end $$;

do $$ begin perform tap.p3_try($q$
  insert into public.transporter_drivers (id, transporter_id, full_name, licence_number)
  values ('td000000-0000-4000-8000-000000000001',
          'b0000000-0000-4000-8000-000000000002',
          'Test Driver B', 'TEST-LIC-1');$q$); end $$;

do $$ begin perform tap.p3_try($q$
  insert into public.compliance_documents (id, transporter_id, document_type, object_name)
  values ('cd000000-0000-4000-8000-000000000001',
          'b0000000-0000-4000-8000-000000000002',
          'GIT',
          'transporters/b0000000-0000-4000-8000-000000000002/compliance/cd000000-0000-4000-8000-000000000001');$q$); end $$;

-- ===========================================================================
-- THE MATRIX
--
-- For every table: first the nine reads (the table still holds exactly one
-- row), then the nine inserts, then the nine updates and finally the nine
-- deletes (a delete may never change a row).
-- ===========================================================================
-- -------------------------------------------------------------------------
-- customer_contacts - a table of PR3
-- -------------------------------------------------------------------------
select tap.is_true($sql$
  select to_regclass('public.customer_contacts') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000001', 'select count(*) from public.customer_contacts where id = ''cc000000-0000-4000-8000-000000000001''') = 'ok:1';$sql$,
  'P3-02: finance may read the customer contact');
select tap.is_true($sql$
  select to_regclass('public.customer_contacts') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000002', 'select count(*) from public.customer_contacts where id = ''cc000000-0000-4000-8000-000000000001''') = 'ok:1';$sql$,
  'P3-02: administration may read the customer contact');
select tap.is_true($sql$
  select to_regclass('public.customer_contacts') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000003', 'select count(*) from public.customer_contacts where id = ''cc000000-0000-4000-8000-000000000001''') = 'ok:1';$sql$,
  'P3-02: operations may read the customer contact');
select tap.is_true($sql$
  select to_regclass('public.customer_contacts') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000004', 'select count(*) from public.customer_contacts where id = ''cc000000-0000-4000-8000-000000000001''') = 'ok:1';$sql$,
  'P3-02: management may read the customer contact');
select tap.is_true($sql$
  select to_regclass('public.customer_contacts') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000006', 'select count(*) from public.customer_contacts where id = ''cc000000-0000-4000-8000-000000000001''') = 'ok:0';$sql$,
  'P3-02: hermes may not read the customer contact');
select tap.is_true($sql$
  select to_regclass('public.customer_contacts') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000007', 'select count(*) from public.customer_contacts where id = ''cc000000-0000-4000-8000-000000000001''') = 'ok:0';$sql$,
  'P3-02: the customer of app_users may not read the customer contact');
select tap.is_true($sql$
  select to_regclass('public.customer_contacts') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000008', 'select count(*) from public.customer_contacts where id = ''cc000000-0000-4000-8000-000000000001''') = 'ok:0';$sql$,
  'P3-02: the transporter of app_users may not read the customer contact');
select tap.is_true($sql$
  select to_regclass('public.customer_contacts') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000009', 'select count(*) from public.customer_contacts where id = ''cc000000-0000-4000-8000-000000000001''') = 'ok:0';$sql$,
  'P3-02: a user without an app_users row may not read the customer contact');
select tap.is_true($sql$
  select to_regclass('public.customer_contacts') is not null and tap.p3_count(null, 'select count(*) from public.customer_contacts where id = ''cc000000-0000-4000-8000-000000000001''') like 'err:%';$sql$,
  'P3-02: the anon role may not read the customer contact');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.customer_contacts;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000001',
      'insert into public.customer_contacts (customer_id, full_name) values (''c0000000-0000-4000-8000-000000000001'', ''P3-02-insert-finance'')');
    select count(*) into v_a from public.customer_contacts;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: finance may not insert a customer contact');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.customer_contacts;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'insert into public.customer_contacts (customer_id, full_name) values (''c0000000-0000-4000-8000-000000000001'', ''P3-02-insert-administration'')');
    select count(*) into v_a from public.customer_contacts;
    if v_a <> v_b + 1 then raise exception 'the row was not stored'; end if;
    if v_err is not null then raise exception 'the write failed: %', v_err; end if;
  end $$;
  select true;$sql$,
  'P3-02: administration may insert a customer contact');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.customer_contacts;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000003',
      'insert into public.customer_contacts (customer_id, full_name) values (''c0000000-0000-4000-8000-000000000001'', ''P3-02-insert-operations'')');
    select count(*) into v_a from public.customer_contacts;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: operations may not insert a customer contact');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.customer_contacts;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'insert into public.customer_contacts (customer_id, full_name) values (''c0000000-0000-4000-8000-000000000001'', ''P3-02-insert-management'')');
    select count(*) into v_a from public.customer_contacts;
    if v_a <> v_b + 1 then raise exception 'the row was not stored'; end if;
    if v_err is not null then raise exception 'the write failed: %', v_err; end if;
  end $$;
  select true;$sql$,
  'P3-02: management may insert a customer contact');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.customer_contacts;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000006',
      'insert into public.customer_contacts (customer_id, full_name) values (''c0000000-0000-4000-8000-000000000001'', ''P3-02-insert-hermes'')');
    select count(*) into v_a from public.customer_contacts;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: hermes may not insert a customer contact');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.customer_contacts;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000007',
      'insert into public.customer_contacts (customer_id, full_name) values (''c0000000-0000-4000-8000-000000000001'', ''P3-02-insert-customer'')');
    select count(*) into v_a from public.customer_contacts;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the customer of app_users may not insert a customer contact');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.customer_contacts;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000008',
      'insert into public.customer_contacts (customer_id, full_name) values (''c0000000-0000-4000-8000-000000000001'', ''P3-02-insert-transporter'')');
    select count(*) into v_a from public.customer_contacts;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the transporter of app_users may not insert a customer contact');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.customer_contacts;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000009',
      'insert into public.customer_contacts (customer_id, full_name) values (''c0000000-0000-4000-8000-000000000001'', ''P3-02-insert-no_row'')');
    select count(*) into v_a from public.customer_contacts;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: a user without an app_users row may not insert a customer contact');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.customer_contacts;
    v_err := tap.p3_run(null,
      'insert into public.customer_contacts (customer_id, full_name) values (''c0000000-0000-4000-8000-000000000001'', ''P3-02-insert-anon'')');
    select count(*) into v_a from public.customer_contacts;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the anon role may not insert a customer contact');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select full_name into v_b from public.customer_contacts where id = 'cc000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000001',
      'update public.customer_contacts set full_name = ''P3-02-update-finance'' where id = ''cc000000-0000-4000-8000-000000000001''');
    select full_name into v_a from public.customer_contacts where id = 'cc000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: finance may not update a customer contact');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select full_name into v_b from public.customer_contacts where id = 'cc000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'update public.customer_contacts set full_name = ''P3-02-update-administration'' where id = ''cc000000-0000-4000-8000-000000000001''');
    select full_name into v_a from public.customer_contacts where id = 'cc000000-0000-4000-8000-000000000001';
    if v_a is distinct from 'P3-02-update-administration' then raise exception 'the row was not changed'; end if;
    if v_err is not null then raise exception 'the write failed: %', v_err; end if;
  end $$;
  select true;$sql$,
  'P3-02: administration may update a customer contact');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select full_name into v_b from public.customer_contacts where id = 'cc000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000003',
      'update public.customer_contacts set full_name = ''P3-02-update-operations'' where id = ''cc000000-0000-4000-8000-000000000001''');
    select full_name into v_a from public.customer_contacts where id = 'cc000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: operations may not update a customer contact');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select full_name into v_b from public.customer_contacts where id = 'cc000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'update public.customer_contacts set full_name = ''P3-02-update-management'' where id = ''cc000000-0000-4000-8000-000000000001''');
    select full_name into v_a from public.customer_contacts where id = 'cc000000-0000-4000-8000-000000000001';
    if v_a is distinct from 'P3-02-update-management' then raise exception 'the row was not changed'; end if;
    if v_err is not null then raise exception 'the write failed: %', v_err; end if;
  end $$;
  select true;$sql$,
  'P3-02: management may update a customer contact');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select full_name into v_b from public.customer_contacts where id = 'cc000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000006',
      'update public.customer_contacts set full_name = ''P3-02-update-hermes'' where id = ''cc000000-0000-4000-8000-000000000001''');
    select full_name into v_a from public.customer_contacts where id = 'cc000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: hermes may not update a customer contact');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select full_name into v_b from public.customer_contacts where id = 'cc000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000007',
      'update public.customer_contacts set full_name = ''P3-02-update-customer'' where id = ''cc000000-0000-4000-8000-000000000001''');
    select full_name into v_a from public.customer_contacts where id = 'cc000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the customer of app_users may not update a customer contact');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select full_name into v_b from public.customer_contacts where id = 'cc000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000008',
      'update public.customer_contacts set full_name = ''P3-02-update-transporter'' where id = ''cc000000-0000-4000-8000-000000000001''');
    select full_name into v_a from public.customer_contacts where id = 'cc000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the transporter of app_users may not update a customer contact');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select full_name into v_b from public.customer_contacts where id = 'cc000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000009',
      'update public.customer_contacts set full_name = ''P3-02-update-no_row'' where id = ''cc000000-0000-4000-8000-000000000001''');
    select full_name into v_a from public.customer_contacts where id = 'cc000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: a user without an app_users row may not update a customer contact');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select full_name into v_b from public.customer_contacts where id = 'cc000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run(null,
      'update public.customer_contacts set full_name = ''P3-02-update-anon'' where id = ''cc000000-0000-4000-8000-000000000001''');
    select full_name into v_a from public.customer_contacts where id = 'cc000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the anon role may not update a customer contact');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000001',
      'delete from public.customer_contacts where id = ''cc000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.customer_contacts where id = 'cc000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: finance may not delete a customer contact');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'delete from public.customer_contacts where id = ''cc000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.customer_contacts where id = 'cc000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: administration may not delete a customer contact');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000003',
      'delete from public.customer_contacts where id = ''cc000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.customer_contacts where id = 'cc000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: operations may not delete a customer contact');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'delete from public.customer_contacts where id = ''cc000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.customer_contacts where id = 'cc000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: management may not delete a customer contact');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000006',
      'delete from public.customer_contacts where id = ''cc000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.customer_contacts where id = 'cc000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: hermes may not delete a customer contact');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000007',
      'delete from public.customer_contacts where id = ''cc000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.customer_contacts where id = 'cc000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the customer of app_users may not delete a customer contact');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000008',
      'delete from public.customer_contacts where id = ''cc000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.customer_contacts where id = 'cc000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the transporter of app_users may not delete a customer contact');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000009',
      'delete from public.customer_contacts where id = ''cc000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.customer_contacts where id = 'cc000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: a user without an app_users row may not delete a customer contact');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run(null,
      'delete from public.customer_contacts where id = ''cc000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.customer_contacts where id = 'cc000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the anon role may not delete a customer contact');

-- -------------------------------------------------------------------------
-- pod_checklist_items - a table of PR3
-- -------------------------------------------------------------------------
select tap.is_true($sql$
  select to_regclass('public.pod_checklist_items') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000001', 'select count(*) from public.pod_checklist_items where id = ''pc000000-0000-4000-8000-000000000001''') = 'ok:1';$sql$,
  'P3-02: finance may read the checklist item');
select tap.is_true($sql$
  select to_regclass('public.pod_checklist_items') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000002', 'select count(*) from public.pod_checklist_items where id = ''pc000000-0000-4000-8000-000000000001''') = 'ok:1';$sql$,
  'P3-02: administration may read the checklist item');
select tap.is_true($sql$
  select to_regclass('public.pod_checklist_items') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000003', 'select count(*) from public.pod_checklist_items where id = ''pc000000-0000-4000-8000-000000000001''') = 'ok:1';$sql$,
  'P3-02: operations may read the checklist item');
select tap.is_true($sql$
  select to_regclass('public.pod_checklist_items') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000004', 'select count(*) from public.pod_checklist_items where id = ''pc000000-0000-4000-8000-000000000001''') = 'ok:1';$sql$,
  'P3-02: management may read the checklist item');
select tap.is_true($sql$
  select to_regclass('public.pod_checklist_items') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000006', 'select count(*) from public.pod_checklist_items where id = ''pc000000-0000-4000-8000-000000000001''') = 'ok:0';$sql$,
  'P3-02: hermes may not read the checklist item');
select tap.is_true($sql$
  select to_regclass('public.pod_checklist_items') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000007', 'select count(*) from public.pod_checklist_items where id = ''pc000000-0000-4000-8000-000000000001''') = 'ok:0';$sql$,
  'P3-02: the customer of app_users may not read the checklist item');
select tap.is_true($sql$
  select to_regclass('public.pod_checklist_items') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000008', 'select count(*) from public.pod_checklist_items where id = ''pc000000-0000-4000-8000-000000000001''') = 'ok:0';$sql$,
  'P3-02: the transporter of app_users may not read the checklist item');
select tap.is_true($sql$
  select to_regclass('public.pod_checklist_items') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000009', 'select count(*) from public.pod_checklist_items where id = ''pc000000-0000-4000-8000-000000000001''') = 'ok:0';$sql$,
  'P3-02: a user without an app_users row may not read the checklist item');
select tap.is_true($sql$
  select to_regclass('public.pod_checklist_items') is not null and tap.p3_count(null, 'select count(*) from public.pod_checklist_items where id = ''pc000000-0000-4000-8000-000000000001''') like 'err:%';$sql$,
  'P3-02: the anon role may not read the checklist item');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.pod_checklist_items;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000001',
      'insert into public.pod_checklist_items (customer_id, document_type, display_order) values (''c0000000-0000-4000-8000-000000000001'', ''P3-02-insert-finance'', 11)');
    select count(*) into v_a from public.pod_checklist_items;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: finance may not insert a checklist item');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.pod_checklist_items;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'insert into public.pod_checklist_items (customer_id, document_type, display_order) values (''c0000000-0000-4000-8000-000000000001'', ''P3-02-insert-administration'', 12)');
    select count(*) into v_a from public.pod_checklist_items;
    if v_a <> v_b + 1 then raise exception 'the row was not stored'; end if;
    if v_err is not null then raise exception 'the write failed: %', v_err; end if;
  end $$;
  select true;$sql$,
  'P3-02: administration may insert a checklist item');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.pod_checklist_items;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000003',
      'insert into public.pod_checklist_items (customer_id, document_type, display_order) values (''c0000000-0000-4000-8000-000000000001'', ''P3-02-insert-operations'', 13)');
    select count(*) into v_a from public.pod_checklist_items;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: operations may not insert a checklist item');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.pod_checklist_items;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'insert into public.pod_checklist_items (customer_id, document_type, display_order) values (''c0000000-0000-4000-8000-000000000001'', ''P3-02-insert-management'', 14)');
    select count(*) into v_a from public.pod_checklist_items;
    if v_a <> v_b + 1 then raise exception 'the row was not stored'; end if;
    if v_err is not null then raise exception 'the write failed: %', v_err; end if;
  end $$;
  select true;$sql$,
  'P3-02: management may insert a checklist item');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.pod_checklist_items;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000006',
      'insert into public.pod_checklist_items (customer_id, document_type, display_order) values (''c0000000-0000-4000-8000-000000000001'', ''P3-02-insert-hermes'', 15)');
    select count(*) into v_a from public.pod_checklist_items;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: hermes may not insert a checklist item');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.pod_checklist_items;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000007',
      'insert into public.pod_checklist_items (customer_id, document_type, display_order) values (''c0000000-0000-4000-8000-000000000001'', ''P3-02-insert-customer'', 16)');
    select count(*) into v_a from public.pod_checklist_items;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the customer of app_users may not insert a checklist item');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.pod_checklist_items;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000008',
      'insert into public.pod_checklist_items (customer_id, document_type, display_order) values (''c0000000-0000-4000-8000-000000000001'', ''P3-02-insert-transporter'', 17)');
    select count(*) into v_a from public.pod_checklist_items;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the transporter of app_users may not insert a checklist item');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.pod_checklist_items;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000009',
      'insert into public.pod_checklist_items (customer_id, document_type, display_order) values (''c0000000-0000-4000-8000-000000000001'', ''P3-02-insert-no_row'', 18)');
    select count(*) into v_a from public.pod_checklist_items;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: a user without an app_users row may not insert a checklist item');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.pod_checklist_items;
    v_err := tap.p3_run(null,
      'insert into public.pod_checklist_items (customer_id, document_type, display_order) values (''c0000000-0000-4000-8000-000000000001'', ''P3-02-insert-anon'', 19)');
    select count(*) into v_a from public.pod_checklist_items;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the anon role may not insert a checklist item');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select document_type into v_b from public.pod_checklist_items where id = 'pc000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000001',
      'update public.pod_checklist_items set document_type = ''P3-02-update-finance'' where id = ''pc000000-0000-4000-8000-000000000001''');
    select document_type into v_a from public.pod_checklist_items where id = 'pc000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: finance may not update a checklist item');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select document_type into v_b from public.pod_checklist_items where id = 'pc000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'update public.pod_checklist_items set document_type = ''P3-02-update-administration'' where id = ''pc000000-0000-4000-8000-000000000001''');
    select document_type into v_a from public.pod_checklist_items where id = 'pc000000-0000-4000-8000-000000000001';
    if v_a is distinct from 'P3-02-update-administration' then raise exception 'the row was not changed'; end if;
    if v_err is not null then raise exception 'the write failed: %', v_err; end if;
  end $$;
  select true;$sql$,
  'P3-02: administration may update a checklist item');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select document_type into v_b from public.pod_checklist_items where id = 'pc000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000003',
      'update public.pod_checklist_items set document_type = ''P3-02-update-operations'' where id = ''pc000000-0000-4000-8000-000000000001''');
    select document_type into v_a from public.pod_checklist_items where id = 'pc000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: operations may not update a checklist item');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select document_type into v_b from public.pod_checklist_items where id = 'pc000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'update public.pod_checklist_items set document_type = ''P3-02-update-management'' where id = ''pc000000-0000-4000-8000-000000000001''');
    select document_type into v_a from public.pod_checklist_items where id = 'pc000000-0000-4000-8000-000000000001';
    if v_a is distinct from 'P3-02-update-management' then raise exception 'the row was not changed'; end if;
    if v_err is not null then raise exception 'the write failed: %', v_err; end if;
  end $$;
  select true;$sql$,
  'P3-02: management may update a checklist item');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select document_type into v_b from public.pod_checklist_items where id = 'pc000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000006',
      'update public.pod_checklist_items set document_type = ''P3-02-update-hermes'' where id = ''pc000000-0000-4000-8000-000000000001''');
    select document_type into v_a from public.pod_checklist_items where id = 'pc000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: hermes may not update a checklist item');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select document_type into v_b from public.pod_checklist_items where id = 'pc000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000007',
      'update public.pod_checklist_items set document_type = ''P3-02-update-customer'' where id = ''pc000000-0000-4000-8000-000000000001''');
    select document_type into v_a from public.pod_checklist_items where id = 'pc000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the customer of app_users may not update a checklist item');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select document_type into v_b from public.pod_checklist_items where id = 'pc000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000008',
      'update public.pod_checklist_items set document_type = ''P3-02-update-transporter'' where id = ''pc000000-0000-4000-8000-000000000001''');
    select document_type into v_a from public.pod_checklist_items where id = 'pc000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the transporter of app_users may not update a checklist item');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select document_type into v_b from public.pod_checklist_items where id = 'pc000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000009',
      'update public.pod_checklist_items set document_type = ''P3-02-update-no_row'' where id = ''pc000000-0000-4000-8000-000000000001''');
    select document_type into v_a from public.pod_checklist_items where id = 'pc000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: a user without an app_users row may not update a checklist item');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select document_type into v_b from public.pod_checklist_items where id = 'pc000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run(null,
      'update public.pod_checklist_items set document_type = ''P3-02-update-anon'' where id = ''pc000000-0000-4000-8000-000000000001''');
    select document_type into v_a from public.pod_checklist_items where id = 'pc000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the anon role may not update a checklist item');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000001',
      'delete from public.pod_checklist_items where id = ''pc000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.pod_checklist_items where id = 'pc000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: finance may not delete a checklist item');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'delete from public.pod_checklist_items where id = ''pc000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.pod_checklist_items where id = 'pc000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: administration may not delete a checklist item');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000003',
      'delete from public.pod_checklist_items where id = ''pc000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.pod_checklist_items where id = 'pc000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: operations may not delete a checklist item');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'delete from public.pod_checklist_items where id = ''pc000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.pod_checklist_items where id = 'pc000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: management may not delete a checklist item');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000006',
      'delete from public.pod_checklist_items where id = ''pc000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.pod_checklist_items where id = 'pc000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: hermes may not delete a checklist item');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000007',
      'delete from public.pod_checklist_items where id = ''pc000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.pod_checklist_items where id = 'pc000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the customer of app_users may not delete a checklist item');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000008',
      'delete from public.pod_checklist_items where id = ''pc000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.pod_checklist_items where id = 'pc000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the transporter of app_users may not delete a checklist item');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000009',
      'delete from public.pod_checklist_items where id = ''pc000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.pod_checklist_items where id = 'pc000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: a user without an app_users row may not delete a checklist item');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run(null,
      'delete from public.pod_checklist_items where id = ''pc000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.pod_checklist_items where id = 'pc000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the anon role may not delete a checklist item');

-- -------------------------------------------------------------------------
-- transporter_drivers - a table of PR3
-- -------------------------------------------------------------------------
select tap.is_true($sql$
  select to_regclass('public.transporter_drivers') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000001', 'select count(*) from public.transporter_drivers where id = ''td000000-0000-4000-8000-000000000001''') = 'ok:1';$sql$,
  'P3-02: finance may read the driver');
select tap.is_true($sql$
  select to_regclass('public.transporter_drivers') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000002', 'select count(*) from public.transporter_drivers where id = ''td000000-0000-4000-8000-000000000001''') = 'ok:1';$sql$,
  'P3-02: administration may read the driver');
select tap.is_true($sql$
  select to_regclass('public.transporter_drivers') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000003', 'select count(*) from public.transporter_drivers where id = ''td000000-0000-4000-8000-000000000001''') = 'ok:1';$sql$,
  'P3-02: operations may read the driver');
select tap.is_true($sql$
  select to_regclass('public.transporter_drivers') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000004', 'select count(*) from public.transporter_drivers where id = ''td000000-0000-4000-8000-000000000001''') = 'ok:1';$sql$,
  'P3-02: management may read the driver');
select tap.is_true($sql$
  select to_regclass('public.transporter_drivers') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000006', 'select count(*) from public.transporter_drivers where id = ''td000000-0000-4000-8000-000000000001''') = 'ok:0';$sql$,
  'P3-02: hermes may not read the driver');
select tap.is_true($sql$
  select to_regclass('public.transporter_drivers') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000007', 'select count(*) from public.transporter_drivers where id = ''td000000-0000-4000-8000-000000000001''') = 'ok:0';$sql$,
  'P3-02: the customer of app_users may not read the driver');
select tap.is_true($sql$
  select to_regclass('public.transporter_drivers') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000008', 'select count(*) from public.transporter_drivers where id = ''td000000-0000-4000-8000-000000000001''') = 'ok:0';$sql$,
  'P3-02: the transporter of app_users may not read the driver');
select tap.is_true($sql$
  select to_regclass('public.transporter_drivers') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000009', 'select count(*) from public.transporter_drivers where id = ''td000000-0000-4000-8000-000000000001''') = 'ok:0';$sql$,
  'P3-02: a user without an app_users row may not read the driver');
select tap.is_true($sql$
  select to_regclass('public.transporter_drivers') is not null and tap.p3_count(null, 'select count(*) from public.transporter_drivers where id = ''td000000-0000-4000-8000-000000000001''') like 'err:%';$sql$,
  'P3-02: the anon role may not read the driver');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.transporter_drivers;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000001',
      'insert into public.transporter_drivers (transporter_id, full_name, licence_number) values (''b0000000-0000-4000-8000-000000000002'', ''P3-02-insert-finance'', ''P3-02-insert-finance'')');
    select count(*) into v_a from public.transporter_drivers;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: finance may not insert a driver');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.transporter_drivers;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'insert into public.transporter_drivers (transporter_id, full_name, licence_number) values (''b0000000-0000-4000-8000-000000000002'', ''P3-02-insert-administration'', ''P3-02-insert-administration'')');
    select count(*) into v_a from public.transporter_drivers;
    if v_a <> v_b + 1 then raise exception 'the row was not stored'; end if;
    if v_err is not null then raise exception 'the write failed: %', v_err; end if;
  end $$;
  select true;$sql$,
  'P3-02: administration may insert a driver');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.transporter_drivers;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000003',
      'insert into public.transporter_drivers (transporter_id, full_name, licence_number) values (''b0000000-0000-4000-8000-000000000002'', ''P3-02-insert-operations'', ''P3-02-insert-operations'')');
    select count(*) into v_a from public.transporter_drivers;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: operations may not insert a driver');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.transporter_drivers;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'insert into public.transporter_drivers (transporter_id, full_name, licence_number) values (''b0000000-0000-4000-8000-000000000002'', ''P3-02-insert-management'', ''P3-02-insert-management'')');
    select count(*) into v_a from public.transporter_drivers;
    if v_a <> v_b + 1 then raise exception 'the row was not stored'; end if;
    if v_err is not null then raise exception 'the write failed: %', v_err; end if;
  end $$;
  select true;$sql$,
  'P3-02: management may insert a driver');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.transporter_drivers;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000006',
      'insert into public.transporter_drivers (transporter_id, full_name, licence_number) values (''b0000000-0000-4000-8000-000000000002'', ''P3-02-insert-hermes'', ''P3-02-insert-hermes'')');
    select count(*) into v_a from public.transporter_drivers;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: hermes may not insert a driver');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.transporter_drivers;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000007',
      'insert into public.transporter_drivers (transporter_id, full_name, licence_number) values (''b0000000-0000-4000-8000-000000000002'', ''P3-02-insert-customer'', ''P3-02-insert-customer'')');
    select count(*) into v_a from public.transporter_drivers;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the customer of app_users may not insert a driver');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.transporter_drivers;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000008',
      'insert into public.transporter_drivers (transporter_id, full_name, licence_number) values (''b0000000-0000-4000-8000-000000000002'', ''P3-02-insert-transporter'', ''P3-02-insert-transporter'')');
    select count(*) into v_a from public.transporter_drivers;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the transporter of app_users may not insert a driver');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.transporter_drivers;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000009',
      'insert into public.transporter_drivers (transporter_id, full_name, licence_number) values (''b0000000-0000-4000-8000-000000000002'', ''P3-02-insert-no_row'', ''P3-02-insert-no_row'')');
    select count(*) into v_a from public.transporter_drivers;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: a user without an app_users row may not insert a driver');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.transporter_drivers;
    v_err := tap.p3_run(null,
      'insert into public.transporter_drivers (transporter_id, full_name, licence_number) values (''b0000000-0000-4000-8000-000000000002'', ''P3-02-insert-anon'', ''P3-02-insert-anon'')');
    select count(*) into v_a from public.transporter_drivers;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the anon role may not insert a driver');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select phone into v_b from public.transporter_drivers where id = 'td000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000001',
      'update public.transporter_drivers set phone = ''P3-02-update-finance'' where id = ''td000000-0000-4000-8000-000000000001''');
    select phone into v_a from public.transporter_drivers where id = 'td000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: finance may not update a driver');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select phone into v_b from public.transporter_drivers where id = 'td000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'update public.transporter_drivers set phone = ''P3-02-update-administration'' where id = ''td000000-0000-4000-8000-000000000001''');
    select phone into v_a from public.transporter_drivers where id = 'td000000-0000-4000-8000-000000000001';
    if v_a is distinct from 'P3-02-update-administration' then raise exception 'the row was not changed'; end if;
    if v_err is not null then raise exception 'the write failed: %', v_err; end if;
  end $$;
  select true;$sql$,
  'P3-02: administration may update a driver');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select phone into v_b from public.transporter_drivers where id = 'td000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000003',
      'update public.transporter_drivers set phone = ''P3-02-update-operations'' where id = ''td000000-0000-4000-8000-000000000001''');
    select phone into v_a from public.transporter_drivers where id = 'td000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: operations may not update a driver');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select phone into v_b from public.transporter_drivers where id = 'td000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'update public.transporter_drivers set phone = ''P3-02-update-management'' where id = ''td000000-0000-4000-8000-000000000001''');
    select phone into v_a from public.transporter_drivers where id = 'td000000-0000-4000-8000-000000000001';
    if v_a is distinct from 'P3-02-update-management' then raise exception 'the row was not changed'; end if;
    if v_err is not null then raise exception 'the write failed: %', v_err; end if;
  end $$;
  select true;$sql$,
  'P3-02: management may update a driver');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select phone into v_b from public.transporter_drivers where id = 'td000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000006',
      'update public.transporter_drivers set phone = ''P3-02-update-hermes'' where id = ''td000000-0000-4000-8000-000000000001''');
    select phone into v_a from public.transporter_drivers where id = 'td000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: hermes may not update a driver');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select phone into v_b from public.transporter_drivers where id = 'td000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000007',
      'update public.transporter_drivers set phone = ''P3-02-update-customer'' where id = ''td000000-0000-4000-8000-000000000001''');
    select phone into v_a from public.transporter_drivers where id = 'td000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the customer of app_users may not update a driver');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select phone into v_b from public.transporter_drivers where id = 'td000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000008',
      'update public.transporter_drivers set phone = ''P3-02-update-transporter'' where id = ''td000000-0000-4000-8000-000000000001''');
    select phone into v_a from public.transporter_drivers where id = 'td000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the transporter of app_users may not update a driver');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select phone into v_b from public.transporter_drivers where id = 'td000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000009',
      'update public.transporter_drivers set phone = ''P3-02-update-no_row'' where id = ''td000000-0000-4000-8000-000000000001''');
    select phone into v_a from public.transporter_drivers where id = 'td000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: a user without an app_users row may not update a driver');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select phone into v_b from public.transporter_drivers where id = 'td000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run(null,
      'update public.transporter_drivers set phone = ''P3-02-update-anon'' where id = ''td000000-0000-4000-8000-000000000001''');
    select phone into v_a from public.transporter_drivers where id = 'td000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the anon role may not update a driver');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000001',
      'delete from public.transporter_drivers where id = ''td000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.transporter_drivers where id = 'td000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: finance may not delete a driver');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'delete from public.transporter_drivers where id = ''td000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.transporter_drivers where id = 'td000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: administration may not delete a driver');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000003',
      'delete from public.transporter_drivers where id = ''td000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.transporter_drivers where id = 'td000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: operations may not delete a driver');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'delete from public.transporter_drivers where id = ''td000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.transporter_drivers where id = 'td000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: management may not delete a driver');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000006',
      'delete from public.transporter_drivers where id = ''td000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.transporter_drivers where id = 'td000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: hermes may not delete a driver');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000007',
      'delete from public.transporter_drivers where id = ''td000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.transporter_drivers where id = 'td000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the customer of app_users may not delete a driver');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000008',
      'delete from public.transporter_drivers where id = ''td000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.transporter_drivers where id = 'td000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the transporter of app_users may not delete a driver');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000009',
      'delete from public.transporter_drivers where id = ''td000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.transporter_drivers where id = 'td000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: a user without an app_users row may not delete a driver');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run(null,
      'delete from public.transporter_drivers where id = ''td000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.transporter_drivers where id = 'td000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the anon role may not delete a driver');

-- -------------------------------------------------------------------------
-- compliance_documents - a table of PR3
-- -------------------------------------------------------------------------
select tap.is_true($sql$
  select to_regclass('public.compliance_documents') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000001', 'select count(*) from public.compliance_documents where id = ''cd000000-0000-4000-8000-000000000001''') = 'ok:1';$sql$,
  'P3-02: finance may read the compliance document');
select tap.is_true($sql$
  select to_regclass('public.compliance_documents') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000002', 'select count(*) from public.compliance_documents where id = ''cd000000-0000-4000-8000-000000000001''') = 'ok:1';$sql$,
  'P3-02: administration may read the compliance document');
select tap.is_true($sql$
  select to_regclass('public.compliance_documents') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000003', 'select count(*) from public.compliance_documents where id = ''cd000000-0000-4000-8000-000000000001''') = 'ok:1';$sql$,
  'P3-02: operations may read the compliance document');
select tap.is_true($sql$
  select to_regclass('public.compliance_documents') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000004', 'select count(*) from public.compliance_documents where id = ''cd000000-0000-4000-8000-000000000001''') = 'ok:1';$sql$,
  'P3-02: management may read the compliance document');
select tap.is_true($sql$
  select to_regclass('public.compliance_documents') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000006', 'select count(*) from public.compliance_documents where id = ''cd000000-0000-4000-8000-000000000001''') = 'ok:0';$sql$,
  'P3-02: hermes may not read the compliance document');
select tap.is_true($sql$
  select to_regclass('public.compliance_documents') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000007', 'select count(*) from public.compliance_documents where id = ''cd000000-0000-4000-8000-000000000001''') = 'ok:0';$sql$,
  'P3-02: the customer of app_users may not read the compliance document');
select tap.is_true($sql$
  select to_regclass('public.compliance_documents') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000008', 'select count(*) from public.compliance_documents where id = ''cd000000-0000-4000-8000-000000000001''') = 'ok:0';$sql$,
  'P3-02: the transporter of app_users may not read the compliance document');
select tap.is_true($sql$
  select to_regclass('public.compliance_documents') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000009', 'select count(*) from public.compliance_documents where id = ''cd000000-0000-4000-8000-000000000001''') = 'ok:0';$sql$,
  'P3-02: a user without an app_users row may not read the compliance document');
select tap.is_true($sql$
  select to_regclass('public.compliance_documents') is not null and tap.p3_count(null, 'select count(*) from public.compliance_documents where id = ''cd000000-0000-4000-8000-000000000001''') like 'err:%';$sql$,
  'P3-02: the anon role may not read the compliance document');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.compliance_documents;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000001',
      'insert into public.compliance_documents (id, transporter_id, document_type, object_name) values (''cd000000-0000-4000-8000-000000000001'', ''b0000000-0000-4000-8000-000000000002'', ''GIT'', ''transporters/b0000000-0000-4000-8000-000000000002/compliance/cd000000-0000-4000-8000-000000000001'')');
    select count(*) into v_a from public.compliance_documents;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: finance may not insert a compliance document');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.compliance_documents;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'insert into public.compliance_documents (id, transporter_id, document_type, object_name) values (''cd000000-0000-4000-8000-000000000002'', ''b0000000-0000-4000-8000-000000000002'', ''GIT'', ''transporters/b0000000-0000-4000-8000-000000000002/compliance/cd000000-0000-4000-8000-000000000002'')');
    select count(*) into v_a from public.compliance_documents;
    if v_a <> v_b + 1 then raise exception 'the row was not stored'; end if;
    if v_err is not null then raise exception 'the write failed: %', v_err; end if;
  end $$;
  select true;$sql$,
  'P3-02: administration may insert a compliance document');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.compliance_documents;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000003',
      'insert into public.compliance_documents (id, transporter_id, document_type, object_name) values (''cd000000-0000-4000-8000-000000000003'', ''b0000000-0000-4000-8000-000000000002'', ''GIT'', ''transporters/b0000000-0000-4000-8000-000000000002/compliance/cd000000-0000-4000-8000-000000000003'')');
    select count(*) into v_a from public.compliance_documents;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: operations may not insert a compliance document');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.compliance_documents;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'insert into public.compliance_documents (id, transporter_id, document_type, object_name) values (''cd000000-0000-4000-8000-000000000004'', ''b0000000-0000-4000-8000-000000000002'', ''GIT'', ''transporters/b0000000-0000-4000-8000-000000000002/compliance/cd000000-0000-4000-8000-000000000004'')');
    select count(*) into v_a from public.compliance_documents;
    if v_a <> v_b + 1 then raise exception 'the row was not stored'; end if;
    if v_err is not null then raise exception 'the write failed: %', v_err; end if;
  end $$;
  select true;$sql$,
  'P3-02: management may insert a compliance document');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.compliance_documents;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000006',
      'insert into public.compliance_documents (id, transporter_id, document_type, object_name) values (''cd000000-0000-4000-8000-000000000005'', ''b0000000-0000-4000-8000-000000000002'', ''GIT'', ''transporters/b0000000-0000-4000-8000-000000000002/compliance/cd000000-0000-4000-8000-000000000005'')');
    select count(*) into v_a from public.compliance_documents;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: hermes may not insert a compliance document');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.compliance_documents;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000007',
      'insert into public.compliance_documents (id, transporter_id, document_type, object_name) values (''cd000000-0000-4000-8000-000000000006'', ''b0000000-0000-4000-8000-000000000002'', ''GIT'', ''transporters/b0000000-0000-4000-8000-000000000002/compliance/cd000000-0000-4000-8000-000000000006'')');
    select count(*) into v_a from public.compliance_documents;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the customer of app_users may not insert a compliance document');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.compliance_documents;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000008',
      'insert into public.compliance_documents (id, transporter_id, document_type, object_name) values (''cd000000-0000-4000-8000-000000000007'', ''b0000000-0000-4000-8000-000000000002'', ''GIT'', ''transporters/b0000000-0000-4000-8000-000000000002/compliance/cd000000-0000-4000-8000-000000000007'')');
    select count(*) into v_a from public.compliance_documents;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the transporter of app_users may not insert a compliance document');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.compliance_documents;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000009',
      'insert into public.compliance_documents (id, transporter_id, document_type, object_name) values (''cd000000-0000-4000-8000-000000000008'', ''b0000000-0000-4000-8000-000000000002'', ''GIT'', ''transporters/b0000000-0000-4000-8000-000000000002/compliance/cd000000-0000-4000-8000-000000000008'')');
    select count(*) into v_a from public.compliance_documents;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: a user without an app_users row may not insert a compliance document');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.compliance_documents;
    v_err := tap.p3_run(null,
      'insert into public.compliance_documents (id, transporter_id, document_type, object_name) values (''cd000000-0000-4000-8000-000000000009'', ''b0000000-0000-4000-8000-000000000002'', ''GIT'', ''transporters/b0000000-0000-4000-8000-000000000002/compliance/cd000000-0000-4000-8000-000000000009'')');
    select count(*) into v_a from public.compliance_documents;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the anon role may not insert a compliance document');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select original_filename into v_b from public.compliance_documents where id = 'cd000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000001',
      'update public.compliance_documents set original_filename = ''P3-02-update-finance'' where id = ''cd000000-0000-4000-8000-000000000001''');
    select original_filename into v_a from public.compliance_documents where id = 'cd000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: finance may not update a compliance document');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select original_filename into v_b from public.compliance_documents where id = 'cd000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'update public.compliance_documents set original_filename = ''P3-02-update-administration'' where id = ''cd000000-0000-4000-8000-000000000001''');
    select original_filename into v_a from public.compliance_documents where id = 'cd000000-0000-4000-8000-000000000001';
    if v_a is distinct from 'P3-02-update-administration' then raise exception 'the row was not changed'; end if;
    if v_err is not null then raise exception 'the write failed: %', v_err; end if;
  end $$;
  select true;$sql$,
  'P3-02: administration may update a compliance document');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select original_filename into v_b from public.compliance_documents where id = 'cd000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000003',
      'update public.compliance_documents set original_filename = ''P3-02-update-operations'' where id = ''cd000000-0000-4000-8000-000000000001''');
    select original_filename into v_a from public.compliance_documents where id = 'cd000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: operations may not update a compliance document');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select original_filename into v_b from public.compliance_documents where id = 'cd000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'update public.compliance_documents set original_filename = ''P3-02-update-management'' where id = ''cd000000-0000-4000-8000-000000000001''');
    select original_filename into v_a from public.compliance_documents where id = 'cd000000-0000-4000-8000-000000000001';
    if v_a is distinct from 'P3-02-update-management' then raise exception 'the row was not changed'; end if;
    if v_err is not null then raise exception 'the write failed: %', v_err; end if;
  end $$;
  select true;$sql$,
  'P3-02: management may update a compliance document');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select original_filename into v_b from public.compliance_documents where id = 'cd000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000006',
      'update public.compliance_documents set original_filename = ''P3-02-update-hermes'' where id = ''cd000000-0000-4000-8000-000000000001''');
    select original_filename into v_a from public.compliance_documents where id = 'cd000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: hermes may not update a compliance document');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select original_filename into v_b from public.compliance_documents where id = 'cd000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000007',
      'update public.compliance_documents set original_filename = ''P3-02-update-customer'' where id = ''cd000000-0000-4000-8000-000000000001''');
    select original_filename into v_a from public.compliance_documents where id = 'cd000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the customer of app_users may not update a compliance document');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select original_filename into v_b from public.compliance_documents where id = 'cd000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000008',
      'update public.compliance_documents set original_filename = ''P3-02-update-transporter'' where id = ''cd000000-0000-4000-8000-000000000001''');
    select original_filename into v_a from public.compliance_documents where id = 'cd000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the transporter of app_users may not update a compliance document');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select original_filename into v_b from public.compliance_documents where id = 'cd000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000009',
      'update public.compliance_documents set original_filename = ''P3-02-update-no_row'' where id = ''cd000000-0000-4000-8000-000000000001''');
    select original_filename into v_a from public.compliance_documents where id = 'cd000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: a user without an app_users row may not update a compliance document');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select original_filename into v_b from public.compliance_documents where id = 'cd000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run(null,
      'update public.compliance_documents set original_filename = ''P3-02-update-anon'' where id = ''cd000000-0000-4000-8000-000000000001''');
    select original_filename into v_a from public.compliance_documents where id = 'cd000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the anon role may not update a compliance document');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000001',
      'delete from public.compliance_documents where id = ''cd000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.compliance_documents where id = 'cd000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: finance may not delete a compliance document');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'delete from public.compliance_documents where id = ''cd000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.compliance_documents where id = 'cd000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: administration may not delete a compliance document');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000003',
      'delete from public.compliance_documents where id = ''cd000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.compliance_documents where id = 'cd000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: operations may not delete a compliance document');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'delete from public.compliance_documents where id = ''cd000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.compliance_documents where id = 'cd000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: management may not delete a compliance document');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000006',
      'delete from public.compliance_documents where id = ''cd000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.compliance_documents where id = 'cd000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: hermes may not delete a compliance document');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000007',
      'delete from public.compliance_documents where id = ''cd000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.compliance_documents where id = 'cd000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the customer of app_users may not delete a compliance document');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000008',
      'delete from public.compliance_documents where id = ''cd000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.compliance_documents where id = 'cd000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the transporter of app_users may not delete a compliance document');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000009',
      'delete from public.compliance_documents where id = ''cd000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.compliance_documents where id = 'cd000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: a user without an app_users row may not delete a compliance document');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run(null,
      'delete from public.compliance_documents where id = ''cd000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.compliance_documents where id = 'cd000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the anon role may not delete a compliance document');

-- -------------------------------------------------------------------------
-- customers - a table that PR3 extends
-- -------------------------------------------------------------------------
select tap.is_true($sql$
  select to_regclass('public.customers') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000001', 'select count(*) from public.customers where id = ''c0000000-0000-4000-8000-000000000001''') = 'ok:1';$sql$,
  'P3-02: finance may read the customer');
select tap.is_true($sql$
  select to_regclass('public.customers') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000002', 'select count(*) from public.customers where id = ''c0000000-0000-4000-8000-000000000001''') = 'ok:1';$sql$,
  'P3-02: administration may read the customer');
select tap.is_true($sql$
  select to_regclass('public.customers') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000003', 'select count(*) from public.customers where id = ''c0000000-0000-4000-8000-000000000001''') = 'ok:1';$sql$,
  'P3-02: operations may read the customer');
select tap.is_true($sql$
  select to_regclass('public.customers') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000004', 'select count(*) from public.customers where id = ''c0000000-0000-4000-8000-000000000001''') = 'ok:1';$sql$,
  'P3-02: management may read the customer');
select tap.is_true($sql$
  select to_regclass('public.customers') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000006', 'select count(*) from public.customers where id = ''c0000000-0000-4000-8000-000000000001''') = 'ok:1';$sql$,
  'P3-02: hermes may read the customer');
select tap.is_true($sql$
  select to_regclass('public.customers') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000007', 'select count(*) from public.customers where id = ''c0000000-0000-4000-8000-000000000001''') = 'ok:0';$sql$,
  'P3-02: the customer of app_users may not read the customer');
select tap.is_true($sql$
  select to_regclass('public.customers') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000008', 'select count(*) from public.customers where id = ''c0000000-0000-4000-8000-000000000001''') = 'ok:0';$sql$,
  'P3-02: the transporter of app_users may not read the customer');
select tap.is_true($sql$
  select to_regclass('public.customers') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000009', 'select count(*) from public.customers where id = ''c0000000-0000-4000-8000-000000000001''') = 'ok:0';$sql$,
  'P3-02: a user without an app_users row may not read the customer');
select tap.is_true($sql$
  select to_regclass('public.customers') is not null and tap.p3_count(null, 'select count(*) from public.customers where id = ''c0000000-0000-4000-8000-000000000001''') like 'err:%';$sql$,
  'P3-02: the anon role may not read the customer');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.customers;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000001',
      'insert into public.customers (name, sage_code) values (''P3-02-insert-finance'', ''P3-02-insert-finance-CODE'')');
    select count(*) into v_a from public.customers;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: finance may not insert a customer');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.customers;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'insert into public.customers (name, sage_code) values (''P3-02-insert-administration'', ''P3-02-insert-administration-CODE'')');
    select count(*) into v_a from public.customers;
    if v_a <> v_b + 1 then raise exception 'the row was not stored'; end if;
    if v_err is not null then raise exception 'the write failed: %', v_err; end if;
  end $$;
  select true;$sql$,
  'P3-02: administration may insert a customer');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.customers;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000003',
      'insert into public.customers (name, sage_code) values (''P3-02-insert-operations'', ''P3-02-insert-operations-CODE'')');
    select count(*) into v_a from public.customers;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: operations may not insert a customer');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.customers;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'insert into public.customers (name, sage_code) values (''P3-02-insert-management'', ''P3-02-insert-management-CODE'')');
    select count(*) into v_a from public.customers;
    if v_a <> v_b + 1 then raise exception 'the row was not stored'; end if;
    if v_err is not null then raise exception 'the write failed: %', v_err; end if;
  end $$;
  select true;$sql$,
  'P3-02: management may insert a customer');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.customers;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000006',
      'insert into public.customers (name, sage_code) values (''P3-02-insert-hermes'', ''P3-02-insert-hermes-CODE'')');
    select count(*) into v_a from public.customers;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: hermes may not insert a customer');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.customers;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000007',
      'insert into public.customers (name, sage_code) values (''P3-02-insert-customer'', ''P3-02-insert-customer-CODE'')');
    select count(*) into v_a from public.customers;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the customer of app_users may not insert a customer');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.customers;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000008',
      'insert into public.customers (name, sage_code) values (''P3-02-insert-transporter'', ''P3-02-insert-transporter-CODE'')');
    select count(*) into v_a from public.customers;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the transporter of app_users may not insert a customer');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.customers;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000009',
      'insert into public.customers (name, sage_code) values (''P3-02-insert-no_row'', ''P3-02-insert-no_row-CODE'')');
    select count(*) into v_a from public.customers;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: a user without an app_users row may not insert a customer');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.customers;
    v_err := tap.p3_run(null,
      'insert into public.customers (name, sage_code) values (''P3-02-insert-anon'', ''P3-02-insert-anon-CODE'')');
    select count(*) into v_a from public.customers;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the anon role may not insert a customer');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select name into v_b from public.customers where id = 'c0000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000001',
      'update public.customers set name = ''P3-02-update-finance'' where id = ''c0000000-0000-4000-8000-000000000001''');
    select name into v_a from public.customers where id = 'c0000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: finance may not update a customer');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select name into v_b from public.customers where id = 'c0000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'update public.customers set name = ''P3-02-update-administration'' where id = ''c0000000-0000-4000-8000-000000000001''');
    select name into v_a from public.customers where id = 'c0000000-0000-4000-8000-000000000001';
    if v_a is distinct from 'P3-02-update-administration' then raise exception 'the row was not changed'; end if;
    if v_err is not null then raise exception 'the write failed: %', v_err; end if;
  end $$;
  select true;$sql$,
  'P3-02: administration may update a customer');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select name into v_b from public.customers where id = 'c0000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000003',
      'update public.customers set name = ''P3-02-update-operations'' where id = ''c0000000-0000-4000-8000-000000000001''');
    select name into v_a from public.customers where id = 'c0000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: operations may not update a customer');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select name into v_b from public.customers where id = 'c0000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'update public.customers set name = ''P3-02-update-management'' where id = ''c0000000-0000-4000-8000-000000000001''');
    select name into v_a from public.customers where id = 'c0000000-0000-4000-8000-000000000001';
    if v_a is distinct from 'P3-02-update-management' then raise exception 'the row was not changed'; end if;
    if v_err is not null then raise exception 'the write failed: %', v_err; end if;
  end $$;
  select true;$sql$,
  'P3-02: management may update a customer');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select name into v_b from public.customers where id = 'c0000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000006',
      'update public.customers set name = ''P3-02-update-hermes'' where id = ''c0000000-0000-4000-8000-000000000001''');
    select name into v_a from public.customers where id = 'c0000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: hermes may not update a customer');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select name into v_b from public.customers where id = 'c0000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000007',
      'update public.customers set name = ''P3-02-update-customer'' where id = ''c0000000-0000-4000-8000-000000000001''');
    select name into v_a from public.customers where id = 'c0000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the customer of app_users may not update a customer');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select name into v_b from public.customers where id = 'c0000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000008',
      'update public.customers set name = ''P3-02-update-transporter'' where id = ''c0000000-0000-4000-8000-000000000001''');
    select name into v_a from public.customers where id = 'c0000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the transporter of app_users may not update a customer');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select name into v_b from public.customers where id = 'c0000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000009',
      'update public.customers set name = ''P3-02-update-no_row'' where id = ''c0000000-0000-4000-8000-000000000001''');
    select name into v_a from public.customers where id = 'c0000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: a user without an app_users row may not update a customer');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select name into v_b from public.customers where id = 'c0000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run(null,
      'update public.customers set name = ''P3-02-update-anon'' where id = ''c0000000-0000-4000-8000-000000000001''');
    select name into v_a from public.customers where id = 'c0000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the anon role may not update a customer');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000001',
      'delete from public.customers where id = ''c0000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.customers where id = 'c0000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: finance may not delete a customer');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'delete from public.customers where id = ''c0000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.customers where id = 'c0000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: administration may not delete a customer');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000003',
      'delete from public.customers where id = ''c0000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.customers where id = 'c0000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: operations may not delete a customer');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'delete from public.customers where id = ''c0000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.customers where id = 'c0000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: management may not delete a customer');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000006',
      'delete from public.customers where id = ''c0000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.customers where id = 'c0000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: hermes may not delete a customer');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000007',
      'delete from public.customers where id = ''c0000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.customers where id = 'c0000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the customer of app_users may not delete a customer');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000008',
      'delete from public.customers where id = ''c0000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.customers where id = 'c0000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the transporter of app_users may not delete a customer');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000009',
      'delete from public.customers where id = ''c0000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.customers where id = 'c0000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: a user without an app_users row may not delete a customer');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run(null,
      'delete from public.customers where id = ''c0000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.customers where id = 'c0000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the anon role may not delete a customer');

-- -------------------------------------------------------------------------
-- transporter_vehicles - a table that PR3 extends
-- -------------------------------------------------------------------------
select tap.is_true($sql$
  select to_regclass('public.transporter_vehicles') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000001', 'select count(*) from public.transporter_vehicles where id = ''f0000000-0000-4000-8000-000000000001''') = 'ok:1';$sql$,
  'P3-02: finance may read the vehicle');
select tap.is_true($sql$
  select to_regclass('public.transporter_vehicles') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000002', 'select count(*) from public.transporter_vehicles where id = ''f0000000-0000-4000-8000-000000000001''') = 'ok:1';$sql$,
  'P3-02: administration may read the vehicle');
select tap.is_true($sql$
  select to_regclass('public.transporter_vehicles') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000003', 'select count(*) from public.transporter_vehicles where id = ''f0000000-0000-4000-8000-000000000001''') = 'ok:1';$sql$,
  'P3-02: operations may read the vehicle');
select tap.is_true($sql$
  select to_regclass('public.transporter_vehicles') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000004', 'select count(*) from public.transporter_vehicles where id = ''f0000000-0000-4000-8000-000000000001''') = 'ok:1';$sql$,
  'P3-02: management may read the vehicle');
select tap.is_true($sql$
  select to_regclass('public.transporter_vehicles') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000006', 'select count(*) from public.transporter_vehicles where id = ''f0000000-0000-4000-8000-000000000001''') = 'ok:1';$sql$,
  'P3-02: hermes may read the vehicle');
select tap.is_true($sql$
  select to_regclass('public.transporter_vehicles') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000007', 'select count(*) from public.transporter_vehicles where id = ''f0000000-0000-4000-8000-000000000001''') = 'ok:0';$sql$,
  'P3-02: the customer of app_users may not read the vehicle');
select tap.is_true($sql$
  select to_regclass('public.transporter_vehicles') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000008', 'select count(*) from public.transporter_vehicles where id = ''f0000000-0000-4000-8000-000000000001''') = 'ok:0';$sql$,
  'P3-02: the transporter of app_users may not read the vehicle');
select tap.is_true($sql$
  select to_regclass('public.transporter_vehicles') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000009', 'select count(*) from public.transporter_vehicles where id = ''f0000000-0000-4000-8000-000000000001''') = 'ok:0';$sql$,
  'P3-02: a user without an app_users row may not read the vehicle');
select tap.is_true($sql$
  select to_regclass('public.transporter_vehicles') is not null and tap.p3_count(null, 'select count(*) from public.transporter_vehicles where id = ''f0000000-0000-4000-8000-000000000001''') like 'err:%';$sql$,
  'P3-02: the anon role may not read the vehicle');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.transporter_vehicles;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000001',
      'insert into public.transporter_vehicles (transporter_id, registration) values (''b0000000-0000-4000-8000-000000000002'', ''P3-02-insert-finance'')');
    select count(*) into v_a from public.transporter_vehicles;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: finance may not insert a vehicle');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.transporter_vehicles;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'insert into public.transporter_vehicles (transporter_id, registration) values (''b0000000-0000-4000-8000-000000000002'', ''P3-02-insert-administration'')');
    select count(*) into v_a from public.transporter_vehicles;
    if v_a <> v_b + 1 then raise exception 'the row was not stored'; end if;
    if v_err is not null then raise exception 'the write failed: %', v_err; end if;
  end $$;
  select true;$sql$,
  'P3-02: administration may insert a vehicle');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.transporter_vehicles;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000003',
      'insert into public.transporter_vehicles (transporter_id, registration) values (''b0000000-0000-4000-8000-000000000002'', ''P3-02-insert-operations'')');
    select count(*) into v_a from public.transporter_vehicles;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: operations may not insert a vehicle');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.transporter_vehicles;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'insert into public.transporter_vehicles (transporter_id, registration) values (''b0000000-0000-4000-8000-000000000002'', ''P3-02-insert-management'')');
    select count(*) into v_a from public.transporter_vehicles;
    if v_a <> v_b + 1 then raise exception 'the row was not stored'; end if;
    if v_err is not null then raise exception 'the write failed: %', v_err; end if;
  end $$;
  select true;$sql$,
  'P3-02: management may insert a vehicle');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.transporter_vehicles;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000006',
      'insert into public.transporter_vehicles (transporter_id, registration) values (''b0000000-0000-4000-8000-000000000002'', ''P3-02-insert-hermes'')');
    select count(*) into v_a from public.transporter_vehicles;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: hermes may not insert a vehicle');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.transporter_vehicles;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000007',
      'insert into public.transporter_vehicles (transporter_id, registration) values (''b0000000-0000-4000-8000-000000000002'', ''P3-02-insert-customer'')');
    select count(*) into v_a from public.transporter_vehicles;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the customer of app_users may not insert a vehicle');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.transporter_vehicles;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000008',
      'insert into public.transporter_vehicles (transporter_id, registration) values (''b0000000-0000-4000-8000-000000000002'', ''P3-02-insert-transporter'')');
    select count(*) into v_a from public.transporter_vehicles;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the transporter of app_users may not insert a vehicle');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.transporter_vehicles;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000009',
      'insert into public.transporter_vehicles (transporter_id, registration) values (''b0000000-0000-4000-8000-000000000002'', ''P3-02-insert-no_row'')');
    select count(*) into v_a from public.transporter_vehicles;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: a user without an app_users row may not insert a vehicle');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.transporter_vehicles;
    v_err := tap.p3_run(null,
      'insert into public.transporter_vehicles (transporter_id, registration) values (''b0000000-0000-4000-8000-000000000002'', ''P3-02-insert-anon'')');
    select count(*) into v_a from public.transporter_vehicles;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the anon role may not insert a vehicle');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select registration into v_b from public.transporter_vehicles where id = 'f0000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000001',
      'update public.transporter_vehicles set registration = ''P3-02-update-finance'' where id = ''f0000000-0000-4000-8000-000000000001''');
    select registration into v_a from public.transporter_vehicles where id = 'f0000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: finance may not update a vehicle');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select registration into v_b from public.transporter_vehicles where id = 'f0000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'update public.transporter_vehicles set registration = ''P3-02-update-administration'' where id = ''f0000000-0000-4000-8000-000000000001''');
    select registration into v_a from public.transporter_vehicles where id = 'f0000000-0000-4000-8000-000000000001';
    if v_a is distinct from 'P3-02-update-administration' then raise exception 'the row was not changed'; end if;
    if v_err is not null then raise exception 'the write failed: %', v_err; end if;
  end $$;
  select true;$sql$,
  'P3-02: administration may update a vehicle');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select registration into v_b from public.transporter_vehicles where id = 'f0000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000003',
      'update public.transporter_vehicles set registration = ''P3-02-update-operations'' where id = ''f0000000-0000-4000-8000-000000000001''');
    select registration into v_a from public.transporter_vehicles where id = 'f0000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: operations may not update a vehicle');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select registration into v_b from public.transporter_vehicles where id = 'f0000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'update public.transporter_vehicles set registration = ''P3-02-update-management'' where id = ''f0000000-0000-4000-8000-000000000001''');
    select registration into v_a from public.transporter_vehicles where id = 'f0000000-0000-4000-8000-000000000001';
    if v_a is distinct from 'P3-02-update-management' then raise exception 'the row was not changed'; end if;
    if v_err is not null then raise exception 'the write failed: %', v_err; end if;
  end $$;
  select true;$sql$,
  'P3-02: management may update a vehicle');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select registration into v_b from public.transporter_vehicles where id = 'f0000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000006',
      'update public.transporter_vehicles set registration = ''P3-02-update-hermes'' where id = ''f0000000-0000-4000-8000-000000000001''');
    select registration into v_a from public.transporter_vehicles where id = 'f0000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: hermes may not update a vehicle');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select registration into v_b from public.transporter_vehicles where id = 'f0000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000007',
      'update public.transporter_vehicles set registration = ''P3-02-update-customer'' where id = ''f0000000-0000-4000-8000-000000000001''');
    select registration into v_a from public.transporter_vehicles where id = 'f0000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the customer of app_users may not update a vehicle');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select registration into v_b from public.transporter_vehicles where id = 'f0000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000008',
      'update public.transporter_vehicles set registration = ''P3-02-update-transporter'' where id = ''f0000000-0000-4000-8000-000000000001''');
    select registration into v_a from public.transporter_vehicles where id = 'f0000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the transporter of app_users may not update a vehicle');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select registration into v_b from public.transporter_vehicles where id = 'f0000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000009',
      'update public.transporter_vehicles set registration = ''P3-02-update-no_row'' where id = ''f0000000-0000-4000-8000-000000000001''');
    select registration into v_a from public.transporter_vehicles where id = 'f0000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: a user without an app_users row may not update a vehicle');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select registration into v_b from public.transporter_vehicles where id = 'f0000000-0000-4000-8000-000000000001';
    v_err := tap.p3_run(null,
      'update public.transporter_vehicles set registration = ''P3-02-update-anon'' where id = ''f0000000-0000-4000-8000-000000000001''');
    select registration into v_a from public.transporter_vehicles where id = 'f0000000-0000-4000-8000-000000000001';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the anon role may not update a vehicle');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000001',
      'delete from public.transporter_vehicles where id = ''f0000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.transporter_vehicles where id = 'f0000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: finance may not delete a vehicle');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'delete from public.transporter_vehicles where id = ''f0000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.transporter_vehicles where id = 'f0000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: administration may not delete a vehicle');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000003',
      'delete from public.transporter_vehicles where id = ''f0000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.transporter_vehicles where id = 'f0000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: operations may not delete a vehicle');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'delete from public.transporter_vehicles where id = ''f0000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.transporter_vehicles where id = 'f0000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: management may not delete a vehicle');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000006',
      'delete from public.transporter_vehicles where id = ''f0000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.transporter_vehicles where id = 'f0000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: hermes may not delete a vehicle');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000007',
      'delete from public.transporter_vehicles where id = ''f0000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.transporter_vehicles where id = 'f0000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the customer of app_users may not delete a vehicle');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000008',
      'delete from public.transporter_vehicles where id = ''f0000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.transporter_vehicles where id = 'f0000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the transporter of app_users may not delete a vehicle');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000009',
      'delete from public.transporter_vehicles where id = ''f0000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.transporter_vehicles where id = 'f0000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: a user without an app_users row may not delete a vehicle');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run(null,
      'delete from public.transporter_vehicles where id = ''f0000000-0000-4000-8000-000000000001''');
    select count(*) into v_n from public.transporter_vehicles where id = 'f0000000-0000-4000-8000-000000000001';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the anon role may not delete a vehicle');

-- -------------------------------------------------------------------------
-- transporters - a table that PR3 extends
-- -------------------------------------------------------------------------
select tap.is_true($sql$
  select to_regclass('public.transporters') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000001', 'select count(*) from public.transporters where id = ''b0000000-0000-4000-8000-000000000002''') = 'ok:1';$sql$,
  'P3-02: finance may read the transporter');
select tap.is_true($sql$
  select to_regclass('public.transporters') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000002', 'select count(*) from public.transporters where id = ''b0000000-0000-4000-8000-000000000002''') = 'ok:1';$sql$,
  'P3-02: administration may read the transporter');
select tap.is_true($sql$
  select to_regclass('public.transporters') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000003', 'select count(*) from public.transporters where id = ''b0000000-0000-4000-8000-000000000002''') = 'ok:1';$sql$,
  'P3-02: operations may read the transporter');
select tap.is_true($sql$
  select to_regclass('public.transporters') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000004', 'select count(*) from public.transporters where id = ''b0000000-0000-4000-8000-000000000002''') = 'ok:1';$sql$,
  'P3-02: management may read the transporter');
select tap.is_true($sql$
  select to_regclass('public.transporters') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000006', 'select count(*) from public.transporters where id = ''b0000000-0000-4000-8000-000000000002''') = 'ok:1';$sql$,
  'P3-02: hermes may read the transporter');
select tap.is_true($sql$
  select to_regclass('public.transporters') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000007', 'select count(*) from public.transporters where id = ''b0000000-0000-4000-8000-000000000002''') = 'ok:0';$sql$,
  'P3-02: the customer of app_users may not read the transporter');
select tap.is_true($sql$
  select to_regclass('public.transporters') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000008', 'select count(*) from public.transporters where id = ''b0000000-0000-4000-8000-000000000002''') = 'ok:0';$sql$,
  'P3-02: the transporter of app_users may not read the transporter');
select tap.is_true($sql$
  select to_regclass('public.transporters') is not null and tap.p3_count('a0000000-0000-4000-8000-000000000009', 'select count(*) from public.transporters where id = ''b0000000-0000-4000-8000-000000000002''') = 'ok:0';$sql$,
  'P3-02: a user without an app_users row may not read the transporter');
select tap.is_true($sql$
  select to_regclass('public.transporters') is not null and tap.p3_count(null, 'select count(*) from public.transporters where id = ''b0000000-0000-4000-8000-000000000002''') like 'err:%';$sql$,
  'P3-02: the anon role may not read the transporter');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.transporters;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000001',
      'insert into public.transporters (name, sage_code) values (''P3-02-insert-finance'', ''P3-02-insert-finance-CODE'')');
    select count(*) into v_a from public.transporters;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: finance may not insert a transporter');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.transporters;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'insert into public.transporters (name, sage_code) values (''P3-02-insert-administration'', ''P3-02-insert-administration-CODE'')');
    select count(*) into v_a from public.transporters;
    if v_a <> v_b + 1 then raise exception 'the row was not stored'; end if;
    if v_err is not null then raise exception 'the write failed: %', v_err; end if;
  end $$;
  select true;$sql$,
  'P3-02: administration may insert a transporter');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.transporters;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000003',
      'insert into public.transporters (name, sage_code) values (''P3-02-insert-operations'', ''P3-02-insert-operations-CODE'')');
    select count(*) into v_a from public.transporters;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: operations may not insert a transporter');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.transporters;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'insert into public.transporters (name, sage_code) values (''P3-02-insert-management'', ''P3-02-insert-management-CODE'')');
    select count(*) into v_a from public.transporters;
    if v_a <> v_b + 1 then raise exception 'the row was not stored'; end if;
    if v_err is not null then raise exception 'the write failed: %', v_err; end if;
  end $$;
  select true;$sql$,
  'P3-02: management may insert a transporter');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.transporters;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000006',
      'insert into public.transporters (name, sage_code) values (''P3-02-insert-hermes'', ''P3-02-insert-hermes-CODE'')');
    select count(*) into v_a from public.transporters;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: hermes may not insert a transporter');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.transporters;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000007',
      'insert into public.transporters (name, sage_code) values (''P3-02-insert-customer'', ''P3-02-insert-customer-CODE'')');
    select count(*) into v_a from public.transporters;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the customer of app_users may not insert a transporter');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.transporters;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000008',
      'insert into public.transporters (name, sage_code) values (''P3-02-insert-transporter'', ''P3-02-insert-transporter-CODE'')');
    select count(*) into v_a from public.transporters;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the transporter of app_users may not insert a transporter');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.transporters;
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000009',
      'insert into public.transporters (name, sage_code) values (''P3-02-insert-no_row'', ''P3-02-insert-no_row-CODE'')');
    select count(*) into v_a from public.transporters;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: a user without an app_users row may not insert a transporter');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   bigint;
    v_a   bigint;
  begin
    select count(*) into v_b from public.transporters;
    v_err := tap.p3_run(null,
      'insert into public.transporters (name, sage_code) values (''P3-02-insert-anon'', ''P3-02-insert-anon-CODE'')');
    select count(*) into v_a from public.transporters;
    if v_a <> v_b then raise exception 'the row was stored anyway'; end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the anon role may not insert a transporter');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select name into v_b from public.transporters where id = 'b0000000-0000-4000-8000-000000000002';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000001',
      'update public.transporters set name = ''P3-02-update-finance'' where id = ''b0000000-0000-4000-8000-000000000002''');
    select name into v_a from public.transporters where id = 'b0000000-0000-4000-8000-000000000002';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: finance may not update a transporter');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select name into v_b from public.transporters where id = 'b0000000-0000-4000-8000-000000000002';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'update public.transporters set name = ''P3-02-update-administration'' where id = ''b0000000-0000-4000-8000-000000000002''');
    select name into v_a from public.transporters where id = 'b0000000-0000-4000-8000-000000000002';
    if v_a is distinct from 'P3-02-update-administration' then raise exception 'the row was not changed'; end if;
    if v_err is not null then raise exception 'the write failed: %', v_err; end if;
  end $$;
  select true;$sql$,
  'P3-02: administration may update a transporter');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select name into v_b from public.transporters where id = 'b0000000-0000-4000-8000-000000000002';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000003',
      'update public.transporters set name = ''P3-02-update-operations'' where id = ''b0000000-0000-4000-8000-000000000002''');
    select name into v_a from public.transporters where id = 'b0000000-0000-4000-8000-000000000002';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: operations may not update a transporter');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select name into v_b from public.transporters where id = 'b0000000-0000-4000-8000-000000000002';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'update public.transporters set name = ''P3-02-update-management'' where id = ''b0000000-0000-4000-8000-000000000002''');
    select name into v_a from public.transporters where id = 'b0000000-0000-4000-8000-000000000002';
    if v_a is distinct from 'P3-02-update-management' then raise exception 'the row was not changed'; end if;
    if v_err is not null then raise exception 'the write failed: %', v_err; end if;
  end $$;
  select true;$sql$,
  'P3-02: management may update a transporter');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select name into v_b from public.transporters where id = 'b0000000-0000-4000-8000-000000000002';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000006',
      'update public.transporters set name = ''P3-02-update-hermes'' where id = ''b0000000-0000-4000-8000-000000000002''');
    select name into v_a from public.transporters where id = 'b0000000-0000-4000-8000-000000000002';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: hermes may not update a transporter');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select name into v_b from public.transporters where id = 'b0000000-0000-4000-8000-000000000002';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000007',
      'update public.transporters set name = ''P3-02-update-customer'' where id = ''b0000000-0000-4000-8000-000000000002''');
    select name into v_a from public.transporters where id = 'b0000000-0000-4000-8000-000000000002';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the customer of app_users may not update a transporter');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select name into v_b from public.transporters where id = 'b0000000-0000-4000-8000-000000000002';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000008',
      'update public.transporters set name = ''P3-02-update-transporter'' where id = ''b0000000-0000-4000-8000-000000000002''');
    select name into v_a from public.transporters where id = 'b0000000-0000-4000-8000-000000000002';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the transporter of app_users may not update a transporter');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select name into v_b from public.transporters where id = 'b0000000-0000-4000-8000-000000000002';
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000009',
      'update public.transporters set name = ''P3-02-update-no_row'' where id = ''b0000000-0000-4000-8000-000000000002''');
    select name into v_a from public.transporters where id = 'b0000000-0000-4000-8000-000000000002';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: a user without an app_users row may not update a transporter');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select name into v_b from public.transporters where id = 'b0000000-0000-4000-8000-000000000002';
    v_err := tap.p3_run(null,
      'update public.transporters set name = ''P3-02-update-anon'' where id = ''b0000000-0000-4000-8000-000000000002''');
    select name into v_a from public.transporters where id = 'b0000000-0000-4000-8000-000000000002';
    if v_a is distinct from v_b then raise exception 'the row was changed anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the anon role may not update a transporter');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000001',
      'delete from public.transporters where id = ''b0000000-0000-4000-8000-000000000002''');
    select count(*) into v_n from public.transporters where id = 'b0000000-0000-4000-8000-000000000002';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: finance may not delete a transporter');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'delete from public.transporters where id = ''b0000000-0000-4000-8000-000000000002''');
    select count(*) into v_n from public.transporters where id = 'b0000000-0000-4000-8000-000000000002';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: administration may not delete a transporter');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000003',
      'delete from public.transporters where id = ''b0000000-0000-4000-8000-000000000002''');
    select count(*) into v_n from public.transporters where id = 'b0000000-0000-4000-8000-000000000002';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: operations may not delete a transporter');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'delete from public.transporters where id = ''b0000000-0000-4000-8000-000000000002''');
    select count(*) into v_n from public.transporters where id = 'b0000000-0000-4000-8000-000000000002';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: management may not delete a transporter');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000006',
      'delete from public.transporters where id = ''b0000000-0000-4000-8000-000000000002''');
    select count(*) into v_n from public.transporters where id = 'b0000000-0000-4000-8000-000000000002';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: hermes may not delete a transporter');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000007',
      'delete from public.transporters where id = ''b0000000-0000-4000-8000-000000000002''');
    select count(*) into v_n from public.transporters where id = 'b0000000-0000-4000-8000-000000000002';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the customer of app_users may not delete a transporter');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000008',
      'delete from public.transporters where id = ''b0000000-0000-4000-8000-000000000002''');
    select count(*) into v_n from public.transporters where id = 'b0000000-0000-4000-8000-000000000002';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the transporter of app_users may not delete a transporter');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000009',
      'delete from public.transporters where id = ''b0000000-0000-4000-8000-000000000002''');
    select count(*) into v_n from public.transporters where id = 'b0000000-0000-4000-8000-000000000002';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: a user without an app_users row may not delete a transporter');
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_n   bigint;
  begin
    v_err := tap.p3_run(null,
      'delete from public.transporters where id = ''b0000000-0000-4000-8000-000000000002''');
    select count(*) into v_n from public.transporters where id = 'b0000000-0000-4000-8000-000000000002';
    if v_n <> 1 then raise exception 'the row was deleted anyway'; end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the write failed for the wrong reason: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-02: the anon role may not delete a transporter');

-- ===========================================================================
-- THE SUMMARY - hermes and the two app_users roles and anon get NOTHING
-- ===========================================================================

select tap.is_true($sql$
  select to_regclass('public.customer_contacts')     is not null
     and to_regclass('public.pod_checklist_items')   is not null
     and to_regclass('public.transporter_drivers')  is not null
     and to_regclass('public.compliance_documents') is not null
     and tap.p3_count('a0000000-0000-4000-8000-000000000006', 'select count(*) from public.customer_contacts')     = 'ok:0'
     and tap.p3_count('a0000000-0000-4000-8000-000000000006', 'select count(*) from public.pod_checklist_items')   = 'ok:0'
     and tap.p3_count('a0000000-0000-4000-8000-000000000006', 'select count(*) from public.transporter_drivers')  = 'ok:0'
     and tap.p3_count('a0000000-0000-4000-8000-000000000006', 'select count(*) from public.compliance_documents') = 'ok:0';$sql$,
  'P3-02: hermes sees no row atall of the four new tables (decision D1)');

select tap.is_true($sql$
  select to_regclass('public.customer_contacts')     is not null
     and to_regclass('public.pod_checklist_items')   is not null
     and to_regclass('public.transporter_drivers')  is not null
     and to_regclass('public.compliance_documents') is not null
     and tap.p3_count('a0000000-0000-4000-8000-000000000007', 'select count(*) from public.customer_contacts')     = 'ok:0'
     and tap.p3_count('a0000000-0000-4000-8000-000000000007', 'select count(*) from public.pod_checklist_items')   = 'ok:0'
     and tap.p3_count('a0000000-0000-4000-8000-000000000007', 'select count(*) from public.transporter_drivers')  = 'ok:0'
     and tap.p3_count('a0000000-0000-4000-8000-000000000007', 'select count(*) from public.compliance_documents') = 'ok:0';$sql$,
  'P3-02: the customer of app_users sees no row at all of the four new tables');

select tap.is_true($sql$
  select to_regclass('public.customer_contacts')     is not null
     and to_regclass('public.pod_checklist_items')   is not null
     and to_regclass('public.transporter_drivers')  is not null
     and to_regclass('public.compliance_documents') is not null
     and tap.p3_count('a0000000-0000-4000-8000-000000000008', 'select count(*) from public.customer_contacts')     = 'ok:0'
     and tap.p3_count('a0000000-0000-4000-8000-000000000008', 'select count(*) from public.pod_checklist_items')   = 'ok:0'
     and tap.p3_count('a0000000-0000-4000-8000-000000000008', 'select count(*) from public.transporter_drivers')  = 'ok:0'
     and tap.p3_count('a0000000-0000-4000-8000-000000000008', 'select count(*) from public.compliance_documents') = 'ok:0';$sql$,
  'P3-02: the transporter of app_users sees no row at all of the four new tables');

select tap.is_true($sql$
  select to_regclass('public.customer_contacts')     is not null
     and to_regclass('public.pod_checklist_items')   is not null
     and to_regclass('public.transporter_drivers')  is not null
     and to_regclass('public.compliance_documents') is not null
     and tap.p3_count('a0000000-0000-4000-8000-000000000009', 'select count(*) from public.customer_contacts')     = 'ok:0'
     and tap.p3_count('a0000000-0000-4000-8000-000000000009', 'select count(*) from public.pod_checklist_items')   = 'ok:0'
     and tap.p3_count('a0000000-0000-4000-8000-000000000009', 'select count(*) from public.transporter_drivers')  = 'ok:0'
     and tap.p3_count('a0000000-0000-4000-8000-000000000009', 'select count(*) from public.compliance_documents') = 'ok:0';$sql$,
  'P3-02: a user without an app_users row sees no row at all of the four new tables');

select tap.is_true($sql$
  select to_regclass('public.customer_contacts')     is not null
     and to_regclass('public.pod_checklist_items')   is not null
     and to_regclass('public.transporter_drivers')  is not null
     and to_regclass('public.compliance_documents') is not null
     and tap.p3_count(null, 'select count(*) from public.customer_contacts')     like 'err:%'
     and tap.p3_count(null, 'select count(*) from public.pod_checklist_items')   like 'err:%'
     and tap.p3_count(null, 'select count(*) from public.transporter_drivers')  like 'err:%'
     and tap.p3_count(null, 'select count(*) from public.compliance_documents') like 'err:%';$sql$,
  'P3-02: the anon role reaches none of the four new tables');

-- ===========================================================================
-- THE ONE SPECIAL CELL - finance may only CONFIRM a payment schedule
--
-- The other cells of the transporters matrix are above: finance may read a
-- transporter, but it may not insert one and it may not change anything of
-- one.  The confirmation of a payment schedule is the ONE thing that finance
-- may write - and it needs an approved payment_schedule_confirmation request
-- that somebody else raised (the requester may never decide its own request).
-- ===========================================================================

select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_b   text;
    v_a   text;
  begin
    select name into v_b from public.transporters
     where id = 'b0000000-0000-4000-8000-000000000002';

    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000001',
      'update public.transporters set name = ''P3-02-update-finance''
       where id = ''b0000000-0000-4000-8000-000000000002''');

    select name into v_a from public.transporters
     where id = 'b0000000-0000-4000-8000-000000000002';

    if v_a is distinct from v_b then
      raise exception 'finance changed the transporter anyway';
    end if;
    if not tap.p3_refused(v_err) then
      raise exception 'there was no real refusal: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: finance may not change a transporter - it may only confirm the payment schedule');

-- administration sets the payment schedule and management raises the request;
-- finance decides it and then confirms the schedule of the transporter
do $$ begin perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
  'update public.transporters set payment_schedule = ''Test Payment Schedule''
   where id = ''b0000000-0000-4000-8000-000000000002'''); end $$;

do $$ begin perform tap.p3_run('a0000000-0000-4000-8000-000000000004',
  'insert into public.approval_requests (id, operation, target_id)
   values (''ee000000-0000-4000-8000-000000000001'', ''payment_schedule_confirmation'',
           ''b0000000-0000-4000-8000-000000000002'')'); end $$;

select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_by  uuid;
  begin
    -- finance decides the request that management raised (the requester may
    -- never decide its own request)
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000001',
      'update public.approval_requests
          set status = ''approved'', decided_by = auth.uid(), decided_at = now()
        where id = ''ee000000-0000-4000-8000-000000000001''');
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the request was not decided: %', v_err;
    end if;

    -- and finance confirms the payment schedule of the transporter
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000001',
      'update public.transporters
          set payment_schedule_confirmed_by = auth.uid(),
              payment_schedule_confirmed_at = now()
        where id = ''b0000000-0000-4000-8000-000000000002''');

    select payment_schedule_confirmed_by into v_by from public.transporters
     where id = 'b0000000-0000-4000-8000-000000000002';

    if v_by is distinct from 'a0000000-0000-4000-8000-000000000001' then
      raise exception 'finance did not confirm the payment schedule: %', coalesce(v_err, '<no error>');
    end if;
  end $$;
  select true;$sql$,
  'P3-02: finance may confirm the payment schedule of a transporter');

rollback;
