-- plan: 31
-- tests/15_pr3_metadata_audit.sql
--
-- P3-03 - the server metadata and the audit trail of the onboarding records
-- (including P3-C04).
--
-- What this file proves:
--   * the creator and the creation time of a record belong to the SERVER: a
--     client can neither name somebody else as the creator nor date a record in
--     the past (P3-C04);
--   * the same rule on every table that PR3 touches: public.customers,
--     public.transporters, public.customer_contacts, public.pod_checklist_items
--     and public.transporter_drivers;
--   * the uploader and the upload time of a compliance document are server
--     metadata as well, and they are frozen when the document is changed;
--   * every new table carries the audit trigger of the schema: an INSERT and an
--     UPDATE write an audit_log row with the actor, the app role of the actor,
--     the table and the record;
--   * the ownership fields of a compliance document (the object name, the
--     transporter, the vehicle and the driver) may never be moved.
--
-- The state of the assertions TODAY: every assertion of this file is RED,
-- because the feature under test does not exist yet - the tables
-- customer_contacts, pod_checklist_items, transporter_drivers and
-- compliance_documents do not exist, public.customers and public.transporters
-- have no created_by that belongs to the server, and a table that does not
-- exist has no audit trigger.  The ONE positive control (P3-03-31) is GREEN
-- today: the audit trigger of public.customers already writes an audit_log row.
--
-- The rule that this file mirrors is the rule that already exists on
-- public.loads (private.loads_guard): on the INSERT the server stamps
-- created_by and created_at, on the UPDATE it restores the values of the row.
--
-- House rules of this file:
--   * every write that a role makes runs inside tap.p3_run(...): the helper
--     logs the role in, runs the statement, hands the session back to postgres
--     and returns the error message (NULL when the statement ran).  The row of
--     the assertion is then read as postgres, so that the RLS of the caller can
--     never hide it - and so that the audit trail can be read at all (only
--     management may read it);
--   * a statement that failed because the table or the column does not exist
--     yet is NOT a refusal: tap.p3_refused() says NO for those errors, so an
--     assertion about a refusal fails instead of passing by accident;
--   * every assertion decides on a STORED value or on a REAL refusal - never
--     on "no error" alone.

begin;
\ir helpers.sql
\ir pr3_helpers.sql
\ir seed.sql

-- ---------------------------------------------------------------------------
-- the setup of the compliance documents: the bucket and the objects of the
-- platform.  A file is uploaded to the storage before the row of the document
-- is written, so the objects of the documents of this file exist before the
-- assertions run.  The setup may never abort the file, so it runs through
-- tap.p3_try().
-- ---------------------------------------------------------------------------
do $$ begin perform tap.p3_try(
  'insert into storage.buckets (id, name)
   values (''onboarding-documents'', ''onboarding-documents'')
   on conflict (id) do nothing'); end $$;

do $$ begin perform tap.p3_try(
  'insert into storage.objects (bucket_id, name, owner) values
     (''onboarding-documents'', ''transporters/b0000000-0000-4000-8000-000000000001/compliance/cd000000-0000-4000-8000-000000000101'', ''a0000000-0000-4000-8000-000000000002''),
     (''onboarding-documents'', ''transporters/b0000000-0000-4000-8000-000000000001/compliance/cd000000-0000-4000-8000-000000000102'', ''a0000000-0000-4000-8000-000000000002''),
     (''onboarding-documents'', ''transporters/b0000000-0000-4000-8000-000000000001/compliance/cd000000-0000-4000-8000-000000000103'', ''a0000000-0000-4000-8000-000000000002''),
     (''onboarding-documents'', ''transporters/b0000000-0000-4000-8000-000000000001/compliance/cd000000-0000-4000-8000-000000000104'', ''a0000000-0000-4000-8000-000000000002''),
     (''onboarding-documents'', ''transporters/b0000000-0000-4000-8000-000000000001/compliance/cd000000-0000-4000-8000-000000000105'', ''a0000000-0000-4000-8000-000000000002''),
     (''onboarding-documents'', ''transporters/b0000000-0000-4000-8000-000000000001/compliance/cd000000-0000-4000-8000-000000000106'', ''a0000000-0000-4000-8000-000000000002''),
     (''onboarding-documents'', ''transporters/b0000000-0000-4000-8000-000000000001/compliance/cd000000-0000-4000-8000-000000000107'', ''a0000000-0000-4000-8000-000000000002'')'); end $$;

-- ===========================================================================
-- P3-C04 - public.customers: the creator and the creation time
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. a customer that administration creates carries the creator of the
--    server, not the one that the client wrote
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_by uuid;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'insert into public.customers (id, name, sage_code, created_by, created_at)
       values (''c0000000-0000-4000-8000-000000000101'', ''Test Customer C'', ''CUST-101'',
               ''a0000000-0000-4000-8000-000000000001'', ''2001-01-01 00:00:00+00'')');

    select created_by into v_by
      from public.customers
     where id = 'c0000000-0000-4000-8000-000000000101';

    if v_by is distinct from 'a0000000-0000-4000-8000-000000000002'::uuid then
      raise exception 'the creator of the customer is %, not the administration user',
        coalesce(v_by::text, 'null');
    end if;
  end $$;
  select true;$sql$,
  'P3-03-01: the creator of a customer is the server, not the client');

-- ---------------------------------------------------------------------------
-- 2. a customer that administration creates carries the time of the server,
--    not the date in the past that the client wrote
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_at timestamptz;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'insert into public.customers (id, name, sage_code, created_by, created_at)
       values (''c0000000-0000-4000-8000-000000000102'', ''Test Customer D'', ''CUST-102'',
               ''a0000000-0000-4000-8000-000000000001'', ''2001-01-01 00:00:00+00'')');

    select created_at into v_at
      from public.customers
     where id = 'c0000000-0000-4000-8000-000000000102';

    if v_at is null
       or v_at < now() - interval '5 minutes'
       or v_at > now() + interval '5 minutes' then
      raise exception 'the creation time of the customer is %, not the time of the server', v_at;
    end if;
  end $$;
  select true;$sql$,
  'P3-03-02: the creation time of a customer is the server, not the client');

-- ---------------------------------------------------------------------------
-- 3. the same rule for management: the creator is the management user that
--    logged in
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_by uuid;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'insert into public.customers (id, name, sage_code, created_by, created_at)
       values (''c0000000-0000-4000-8000-000000000103'', ''Test Customer E'', ''CUST-103'',
               ''a0000000-0000-4000-8000-000000000001'', ''2001-01-01 00:00:00+00'')');

    select created_by into v_by
      from public.customers
     where id = 'c0000000-0000-4000-8000-000000000103';

    if v_by is distinct from 'a0000000-0000-4000-8000-000000000004'::uuid then
      raise exception 'the creator of the customer is %, not the management user',
        coalesce(v_by::text, 'null');
    end if;
  end $$;
  select true;$sql$,
  'P3-03-03: the creator of a customer that management creates is the management user');

-- ---------------------------------------------------------------------------
-- 4. the same rule for management: the creation time is the time of the server
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_at timestamptz;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'insert into public.customers (id, name, sage_code, created_by, created_at)
       values (''c0000000-0000-4000-8000-000000000104'', ''Test Customer F'', ''CUST-104'',
               ''a0000000-0000-4000-8000-000000000001'', ''2001-01-01 00:00:00+00'')');

    select created_at into v_at
      from public.customers
     where id = 'c0000000-0000-4000-8000-000000000104';

    if v_at is null
       or v_at < now() - interval '5 minutes'
       or v_at > now() + interval '5 minutes' then
      raise exception 'the creation time of the customer is %, not the time of the server', v_at;
    end if;
  end $$;
  select true;$sql$,
  'P3-03-04: the creation time of a customer that management creates is the time of the server');

-- ---------------------------------------------------------------------------
-- 5. an update may not change the creator of a customer
--
--    The update may be refused (the trigger raises) or the server may restore
--    the value of the row (the rule of the loads) - in both cases the STORED
--    creator has to be the one of before the update.  A statement that failed
--    because the column does not exist yet proves nothing: that is why the
--    error has to be a REAL refusal.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_err    text;
    v_before uuid;
    v_after  uuid;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'insert into public.customers (id, name, sage_code, created_by, created_at)
       values (''c0000000-0000-4000-8000-000000000105'', ''Test Customer G'', ''CUST-105'',
               ''a0000000-0000-4000-8000-000000000001'', ''2001-01-01 00:00:00+00'')');

    select created_by into v_before
      from public.customers
     where id = 'c0000000-0000-4000-8000-000000000105';

    if v_before is distinct from 'a0000000-0000-4000-8000-000000000002'::uuid then
      raise exception 'the creator of the customer was not the server one to begin with: %',
        coalesce(v_before::text, 'null');
    end if;

    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'update public.customers
          set name = ''Test Customer G renamed'',
              created_by = ''a0000000-0000-4000-8000-000000000003'',
              created_at = ''2001-01-01 00:00:00+00''
        where id = ''c0000000-0000-4000-8000-000000000105''');

    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the update never reached the rule: %', v_err;
    end if;

    select created_by into v_after
      from public.customers
     where id = 'c0000000-0000-4000-8000-000000000105';

    if v_after is distinct from v_before then
      raise exception 'the creator of the customer was changed from % to %', v_before, v_after;
    end if;
  end $$;
  select true;$sql$,
  'P3-03-05: an update may not change the creator of a customer');

-- ---------------------------------------------------------------------------
-- 6. an update may not change the creation time of a customer
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_err    text;
    v_before timestamptz;
    v_after  timestamptz;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'insert into public.customers (id, name, sage_code, created_by, created_at)
       values (''c0000000-0000-4000-8000-000000000106'', ''Test Customer H'', ''CUST-106'',
               ''a0000000-0000-4000-8000-000000000001'', ''2001-01-01 00:00:00+00'')');

    select created_at into v_before
      from public.customers
     where id = 'c0000000-0000-4000-8000-000000000106';

    if v_before is null
       or v_before < now() - interval '5 minutes'
       or v_before > now() + interval '5 minutes' then
      raise exception 'the creation time of the customer was not the time of the server to begin with: %',
        v_before;
    end if;

    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'update public.customers
          set name = ''Test Customer H renamed'',
              created_at = ''2001-01-01 00:00:00+00''
        where id = ''c0000000-0000-4000-8000-000000000106''');

    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the update never reached the rule: %', v_err;
    end if;

    select created_at into v_after
      from public.customers
     where id = 'c0000000-0000-4000-8000-000000000106';

    if v_after is distinct from v_before then
      raise exception 'the creation time of the customer was changed from % to %', v_before, v_after;
    end if;
  end $$;
  select true;$sql$,
  'P3-03-06: an update may not change the creation time of a customer');

-- ===========================================================================
-- P3-C04 - the same rule on the other tables of PR3
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 7. a customer contact carries the creator of the server
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_by uuid;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'insert into public.customer_contacts (id, customer_id, full_name, email, created_by, created_at)
       values (''cc000000-0000-4000-8000-000000000101'',
               ''c0000000-0000-4000-8000-000000000001'',
               ''Test Contact A'', ''contact.a@test.local'',
               ''a0000000-0000-4000-8000-000000000001'', ''2001-01-01 00:00:00+00'')');

    select created_by into v_by
      from public.customer_contacts
     where id = 'cc000000-0000-4000-8000-000000000101';

    if v_by is distinct from 'a0000000-0000-4000-8000-000000000002'::uuid then
      raise exception 'the creator of the customer contact is %, not the administration user',
        coalesce(v_by::text, 'null');
    end if;
  end $$;
  select true;$sql$,
  'P3-03-07: the creator of a customer contact is the server, not the client');

-- ---------------------------------------------------------------------------
-- 8. a pod checklist item carries the creator of the server
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_by uuid;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'insert into public.pod_checklist_items (id, customer_id, document_type, display_order, created_by, created_at)
       values (''ec000000-0000-4000-8000-000000000101'',
               ''c0000000-0000-4000-8000-000000000001'',
               ''proof_of_delivery'', 0,
               ''a0000000-0000-4000-8000-000000000001'', ''2001-01-01 00:00:00+00'')');

    select created_by into v_by
      from public.pod_checklist_items
     where id = 'ec000000-0000-4000-8000-000000000101';

    if v_by is distinct from 'a0000000-0000-4000-8000-000000000002'::uuid then
      raise exception 'the creator of the pod checklist item is %, not the administration user',
        coalesce(v_by::text, 'null');
    end if;
  end $$;
  select true;$sql$,
  'P3-03-08: the creator of a pod checklist item is the server, not the client');

-- ---------------------------------------------------------------------------
-- 9. a transporter driver carries the creator of the server
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_by uuid;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'insert into public.transporter_drivers (id, transporter_id, full_name, licence_number, created_by, created_at)
       values (''eb000000-0000-4000-8000-000000000101'',
               ''b0000000-0000-4000-8000-000000000001'',
               ''Test Driver A'', ''LIC-A-001'',
               ''a0000000-0000-4000-8000-000000000001'', ''2001-01-01 00:00:00+00'')');

    select created_by into v_by
      from public.transporter_drivers
     where id = 'eb000000-0000-4000-8000-000000000101';

    if v_by is distinct from 'a0000000-0000-4000-8000-000000000002'::uuid then
      raise exception 'the creator of the transporter driver is %, not the administration user',
        coalesce(v_by::text, 'null');
    end if;
  end $$;
  select true;$sql$,
  'P3-03-09: the creator of a transporter driver is the server, not the client');

-- ---------------------------------------------------------------------------
-- 10. a transporter carries the creator of the server
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_by uuid;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'insert into public.transporters (id, name, sage_code, created_by, created_at)
       values (''b0000000-0000-4000-8000-000000000101'', ''Test Transporter C'', ''TR-101'',
               ''a0000000-0000-4000-8000-000000000001'', ''2001-01-01 00:00:00+00'')');

    select created_by into v_by
      from public.transporters
     where id = 'b0000000-0000-4000-8000-000000000101';

    if v_by is distinct from 'a0000000-0000-4000-8000-000000000002'::uuid then
      raise exception 'the creator of the transporter is %, not the administration user',
        coalesce(v_by::text, 'null');
    end if;
  end $$;
  select true;$sql$,
  'P3-03-10: the creator of a transporter is the server, not the client');

-- ---------------------------------------------------------------------------
-- 11. an update may not change the creator of a customer contact
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_err    text;
    v_before uuid;
    v_after  uuid;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'insert into public.customer_contacts (id, customer_id, full_name, email, created_by, created_at)
       values (''cc000000-0000-4000-8000-000000000102'',
               ''c0000000-0000-4000-8000-000000000001'',
               ''Test Contact B'', ''contact.b@test.local'',
               ''a0000000-0000-4000-8000-000000000001'', ''2001-01-01 00:00:00+00'')');

    select created_by into v_before
      from public.customer_contacts
     where id = 'cc000000-0000-4000-8000-000000000102';

    if v_before is distinct from 'a0000000-0000-4000-8000-000000000002'::uuid then
      raise exception 'the creator of the customer contact was not the server one to begin with: %',
        coalesce(v_before::text, 'null');
    end if;

    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'update public.customer_contacts
          set email = ''contact.b2@test.local'',
              created_by = ''a0000000-0000-4000-8000-000000000003'',
              created_at = ''2001-01-01 00:00:00+00''
        where id = ''cc000000-0000-4000-8000-000000000102''');

    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the update never reached the rule: %', v_err;
    end if;

    select created_by into v_after
      from public.customer_contacts
     where id = 'cc000000-0000-4000-8000-000000000102';

    if v_after is distinct from v_before then
      raise exception 'the creator of the customer contact was changed from % to %', v_before, v_after;
    end if;
  end $$;
  select true;$sql$,
  'P3-03-11: an update may not change the creator of a customer contact');

-- ---------------------------------------------------------------------------
-- 12. an update may not change the creator of a pod checklist item
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_err    text;
    v_before uuid;
    v_after  uuid;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'insert into public.pod_checklist_items (id, customer_id, document_type, display_order, created_by, created_at)
       values (''ec000000-0000-4000-8000-000000000102'',
               ''c0000000-0000-4000-8000-000000000001'',
               ''pod_photo'', 1,
               ''a0000000-0000-4000-8000-000000000001'', ''2001-01-01 00:00:00+00'')');

    select created_by into v_before
      from public.pod_checklist_items
     where id = 'ec000000-0000-4000-8000-000000000102';

    if v_before is distinct from 'a0000000-0000-4000-8000-000000000002'::uuid then
      raise exception 'the creator of the pod checklist item was not the server one to begin with: %',
        coalesce(v_before::text, 'null');
    end if;

    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'update public.pod_checklist_items
          set display_order = 7,
              created_by = ''a0000000-0000-4000-8000-000000000003'',
              created_at = ''2001-01-01 00:00:00+00''
        where id = ''ec000000-0000-4000-8000-000000000102''');

    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the update never reached the rule: %', v_err;
    end if;

    select created_by into v_after
      from public.pod_checklist_items
     where id = 'ec000000-0000-4000-8000-000000000102';

    if v_after is distinct from v_before then
      raise exception 'the creator of the pod checklist item was changed from % to %', v_before, v_after;
    end if;
  end $$;
  select true;$sql$,
  'P3-03-12: an update may not change the creator of a pod checklist item');

-- ---------------------------------------------------------------------------
-- 13. an update may not change the creator of a transporter driver
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_err    text;
    v_before uuid;
    v_after  uuid;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'insert into public.transporter_drivers (id, transporter_id, full_name, licence_number, created_by, created_at)
       values (''eb000000-0000-4000-8000-000000000102'',
               ''b0000000-0000-4000-8000-000000000001'',
               ''Test Driver B'', ''LIC-B-001'',
               ''a0000000-0000-4000-8000-000000000001'', ''2001-01-01 00:00:00+00'')');

    select created_by into v_before
      from public.transporter_drivers
     where id = 'eb000000-0000-4000-8000-000000000102';

    if v_before is distinct from 'a0000000-0000-4000-8000-000000000002'::uuid then
      raise exception 'the creator of the transporter driver was not the server one to begin with: %',
        coalesce(v_before::text, 'null');
    end if;

    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'update public.transporter_drivers
          set phone = ''+27 11 000 0002'',
              created_by = ''a0000000-0000-4000-8000-000000000003'',
              created_at = ''2001-01-01 00:00:00+00''
        where id = ''eb000000-0000-4000-8000-000000000102''');

    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the update never reached the rule: %', v_err;
    end if;

    select created_by into v_after
      from public.transporter_drivers
     where id = 'eb000000-0000-4000-8000-000000000102';

    if v_after is distinct from v_before then
      raise exception 'the creator of the transporter driver was changed from % to %', v_before, v_after;
    end if;
  end $$;
  select true;$sql$,
  'P3-03-13: an update may not change the creator of a transporter driver');

-- ---------------------------------------------------------------------------
-- 14. an update may not change the creator of a transporter
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_err    text;
    v_before uuid;
    v_after  uuid;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'insert into public.transporters (id, name, sage_code, created_by, created_at)
       values (''b0000000-0000-4000-8000-000000000102'', ''Test Transporter D'', ''TR-102'',
               ''a0000000-0000-4000-8000-000000000001'', ''2001-01-01 00:00:00+00'')');

    select created_by into v_before
      from public.transporters
     where id = 'b0000000-0000-4000-8000-000000000102';

    if v_before is distinct from 'a0000000-0000-4000-8000-000000000002'::uuid then
      raise exception 'the creator of the transporter was not the server one to begin with: %',
        coalesce(v_before::text, 'null');
    end if;

    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'update public.transporters
          set name = ''Test Transporter D renamed'',
              created_by = ''a0000000-0000-4000-8000-000000000003'',
              created_at = ''2001-01-01 00:00:00+00''
        where id = ''b0000000-0000-4000-8000-000000000102''');

    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the update never reached the rule: %', v_err;
    end if;

    select created_by into v_after
      from public.transporters
     where id = 'b0000000-0000-4000-8000-000000000102';

    if v_after is distinct from v_before then
      raise exception 'the creator of the transporter was changed from % to %', v_before, v_after;
    end if;
  end $$;
  select true;$sql$,
  'P3-03-14: an update may not change the creator of a transporter');

-- ===========================================================================
-- P3-C04 - the compliance document: the uploader and the upload time
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 15. a compliance document carries the uploader of the server
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_by uuid;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'insert into public.compliance_documents
         (id, transporter_id, vehicle_id, document_type, expiry_date, object_name, uploaded_by, uploaded_at)
       values (''cd000000-0000-4000-8000-000000000101'',
               ''b0000000-0000-4000-8000-000000000001'',
               ''f0000000-0000-4000-8000-000000000001'',
               ''git_policy'', current_date + 365,
               ''transporters/b0000000-0000-4000-8000-000000000001/compliance/cd000000-0000-4000-8000-000000000101'',
               ''a0000000-0000-4000-8000-000000000001'', ''2001-01-01 00:00:00+00'')');

    select uploaded_by into v_by
      from public.compliance_documents
     where id = 'cd000000-0000-4000-8000-000000000101';

    if v_by is distinct from 'a0000000-0000-4000-8000-000000000002'::uuid then
      raise exception 'the uploader of the compliance document is %, not the administration user',
        coalesce(v_by::text, 'null');
    end if;
  end $$;
  select true;$sql$,
  'P3-03-15: the uploader of a compliance document is the server, not the client');

-- ---------------------------------------------------------------------------
-- 16. a compliance document carries the upload time of the server
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_at timestamptz;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'insert into public.compliance_documents
         (id, transporter_id, vehicle_id, document_type, expiry_date, object_name, uploaded_by, uploaded_at)
       values (''cd000000-0000-4000-8000-000000000101'',
               ''b0000000-0000-4000-8000-000000000001'',
               ''f0000000-0000-4000-8000-000000000001'',
               ''git_policy'', current_date + 365,
               ''transporters/b0000000-0000-4000-8000-000000000001/compliance/cd000000-0000-4000-8000-000000000101'',
               ''a0000000-0000-4000-8000-000000000001'', ''2001-01-01 00:00:00+00'')');

    select uploaded_at into v_at
      from public.compliance_documents
     where id = 'cd000000-0000-4000-8000-000000000101';

    if v_at is null
       or v_at < now() - interval '5 minutes'
       or v_at > now() + interval '5 minutes' then
      raise exception 'the upload time of the compliance document is %, not the time of the server', v_at;
    end if;
  end $$;
  select true;$sql$,
  'P3-03-16: the upload time of a compliance document is the server, not the client');

-- ---------------------------------------------------------------------------
-- 17. an update may not change the uploader of a compliance document
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_err    text;
    v_before uuid;
    v_after  uuid;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'insert into public.compliance_documents
         (id, transporter_id, vehicle_id, document_type, expiry_date, object_name, uploaded_by, uploaded_at)
       values (''cd000000-0000-4000-8000-000000000102'',
               ''b0000000-0000-4000-8000-000000000001'',
               ''f0000000-0000-4000-8000-000000000001'',
               ''git_policy'', current_date + 365,
               ''transporters/b0000000-0000-4000-8000-000000000001/compliance/cd000000-0000-4000-8000-000000000102'',
               ''a0000000-0000-4000-8000-000000000001'', ''2001-01-01 00:00:00+00'')');

    select uploaded_by into v_before
      from public.compliance_documents
     where id = 'cd000000-0000-4000-8000-000000000102';

    if v_before is distinct from 'a0000000-0000-4000-8000-000000000002'::uuid then
      raise exception 'the uploader of the compliance document was not the server one to begin with: %',
        coalesce(v_before::text, 'null');
    end if;

    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'update public.compliance_documents
          set expiry_date = current_date + 400,
              uploaded_by = ''a0000000-0000-4000-8000-000000000003'',
              uploaded_at = ''2001-01-01 00:00:00+00''
        where id = ''cd000000-0000-4000-8000-000000000102''');

    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the update never reached the rule: %', v_err;
    end if;

    select uploaded_by into v_after
      from public.compliance_documents
     where id = 'cd000000-0000-4000-8000-000000000102';

    if v_after is distinct from v_before then
      raise exception 'the uploader of the compliance document was changed from % to %', v_before, v_after;
    end if;
  end $$;
  select true;$sql$,
  'P3-03-17: an update may not change the uploader of a compliance document');

-- ---------------------------------------------------------------------------
-- 18. an update may not change the upload time of a compliance document
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_err    text;
    v_before timestamptz;
    v_after  timestamptz;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'insert into public.compliance_documents
         (id, transporter_id, vehicle_id, document_type, expiry_date, object_name, uploaded_by, uploaded_at)
       values (''cd000000-0000-4000-8000-000000000102'',
               ''b0000000-0000-4000-8000-000000000001'',
               ''f0000000-0000-4000-8000-000000000001'',
               ''git_policy'', current_date + 365,
               ''transporters/b0000000-0000-4000-8000-000000000001/compliance/cd000000-0000-4000-8000-000000000102'',
               ''a0000000-0000-4000-8000-000000000001'', ''2001-01-01 00:00:00+00'')');

    select uploaded_at into v_before
      from public.compliance_documents
     where id = 'cd000000-0000-4000-8000-000000000102';

    if v_before is null
       or v_before < now() - interval '5 minutes'
       or v_before > now() + interval '5 minutes' then
      raise exception 'the upload time of the compliance document was not the time of the server to begin with: %',
        v_before;
    end if;

    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'update public.compliance_documents
          set expiry_date = current_date + 400,
              uploaded_at = ''2001-01-01 00:00:00+00''
        where id = ''cd000000-0000-4000-8000-000000000102''');

    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the update never reached the rule: %', v_err;
    end if;

    select uploaded_at into v_after
      from public.compliance_documents
     where id = 'cd000000-0000-4000-8000-000000000102';

    if v_after is distinct from v_before then
      raise exception 'the upload time of the compliance document was changed from % to %', v_before, v_after;
    end if;
  end $$;
  select true;$sql$,
  'P3-03-18: an update may not change the upload time of a compliance document');

-- ===========================================================================
-- P3-C04 - the audit trigger of every new table
--
-- Every assertion reads the STORED row of the audit trail: the actor, the app
-- role of the actor, the table, the record and the action.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 19. the insert of a customer contact writes an audit row
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_ok boolean;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'insert into public.customer_contacts (id, customer_id, full_name, email)
       values (''cc000000-0000-4000-8000-000000000103'',
               ''c0000000-0000-4000-8000-000000000001'',
               ''Test Contact C'', ''contact.c@test.local'')');

    select exists (
            select 1
              from public.audit_log
             where table_name = 'customer_contacts'
               and record_id = 'cc000000-0000-4000-8000-000000000103'
               and action = 'INSERT'
               and actor = 'a0000000-0000-4000-8000-000000000002'
               and actor_role = 'administration')
      into v_ok;

    if not v_ok then
      raise exception 'the insert of the customer contact wrote no audit row';
    end if;
  end $$;
  select true;$sql$,
  'P3-03-19: the insert of a customer contact writes an audit row');

-- ---------------------------------------------------------------------------
-- 20. the update of a customer contact writes an audit row
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_ok boolean;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'insert into public.customer_contacts (id, customer_id, full_name, email)
       values (''cc000000-0000-4000-8000-000000000104'',
               ''c0000000-0000-4000-8000-000000000001'',
               ''Test Contact D'', ''contact.d@test.local'')');

    perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'update public.customer_contacts
          set phone = ''+27 11 000 0004''
        where id = ''cc000000-0000-4000-8000-000000000104''');

    select exists (
            select 1
              from public.audit_log
             where table_name = 'customer_contacts'
               and record_id = 'cc000000-0000-4000-8000-000000000104'
               and action = 'UPDATE'
               and actor = 'a0000000-0000-4000-8000-000000000002'
               and actor_role = 'administration')
      into v_ok;

    if not v_ok then
      raise exception 'the update of the customer contact wrote no audit row';
    end if;
  end $$;
  select true;$sql$,
  'P3-03-20: the update of a customer contact writes an audit row');

-- ---------------------------------------------------------------------------
-- 21. the insert of a pod checklist item writes an audit row
--
-- The FIXTURE: the checklist of a customer holds ONE item per document type
-- and one item per place in the list (the two unique indexes of the
-- migration).  The items 101 ('proof_of_delivery', place 0) and 102
-- ('pod_photo', place 1 -> 7) of this file have taken those two document
-- types, so the item of this assertion uses a document type of its own
-- ('waybill', place 2) - with 'pod_photo' the insert would be refused by the
-- uniqueness and the audit row could never be written.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_ok boolean;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'insert into public.pod_checklist_items (id, customer_id, document_type, display_order)
       values (''ec000000-0000-4000-8000-000000000103'',
               ''c0000000-0000-4000-8000-000000000001'',
               ''waybill'', 2)');

    select exists (
            select 1
              from public.audit_log
             where table_name = 'pod_checklist_items'
               and record_id = 'ec000000-0000-4000-8000-000000000103'
               and action = 'INSERT'
               and actor = 'a0000000-0000-4000-8000-000000000002'
               and actor_role = 'administration')
      into v_ok;

    if not v_ok then
      raise exception 'the insert of the pod checklist item wrote no audit row';
    end if;
  end $$;
  select true;$sql$,
  'P3-03-21: the insert of a pod checklist item writes an audit row');

-- ---------------------------------------------------------------------------
-- 22. the update of a pod checklist item writes an audit row
--
-- The FIXTURE: the item of this assertion uses a document type of its own
-- ('delivery_note', place 3) - the checklist of the customer holds one item
-- per document type, so 'pod_photo' (the item 102 of this file) and 'waybill'
-- (the item 103 of this file) can not be used again.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_ok boolean;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'insert into public.pod_checklist_items (id, customer_id, document_type, display_order)
       values (''ec000000-0000-4000-8000-000000000104'',
               ''c0000000-0000-4000-8000-000000000001'',
               ''delivery_note'', 3)');

    perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'update public.pod_checklist_items
          set display_order = 9
        where id = ''ec000000-0000-4000-8000-000000000104''');

    select exists (
            select 1
              from public.audit_log
             where table_name = 'pod_checklist_items'
               and record_id = 'ec000000-0000-4000-8000-000000000104'
               and action = 'UPDATE'
               and actor = 'a0000000-0000-4000-8000-000000000002'
               and actor_role = 'administration')
      into v_ok;

    if not v_ok then
      raise exception 'the update of the pod checklist item wrote no audit row';
    end if;
  end $$;
  select true;$sql$,
  'P3-03-22: the update of a pod checklist item writes an audit row');

-- ---------------------------------------------------------------------------
-- 23. the insert of a transporter driver writes an audit row
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_ok boolean;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'insert into public.transporter_drivers (id, transporter_id, full_name, licence_number)
       values (''eb000000-0000-4000-8000-000000000103'',
               ''b0000000-0000-4000-8000-000000000001'',
               ''Test Driver C'', ''LIC-C-001'')');

    select exists (
            select 1
              from public.audit_log
             where table_name = 'transporter_drivers'
               and record_id = 'eb000000-0000-4000-8000-000000000103'
               and action = 'INSERT'
               and actor = 'a0000000-0000-4000-8000-000000000002'
               and actor_role = 'administration')
      into v_ok;

    if not v_ok then
      raise exception 'the insert of the transporter driver wrote no audit row';
    end if;
  end $$;
  select true;$sql$,
  'P3-03-23: the insert of a transporter driver writes an audit row');

-- ---------------------------------------------------------------------------
-- 24. the update of a transporter driver writes an audit row
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_ok boolean;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'insert into public.transporter_drivers (id, transporter_id, full_name, licence_number)
       values (''eb000000-0000-4000-8000-000000000104'',
               ''b0000000-0000-4000-8000-000000000001'',
               ''Test Driver D'', ''LIC-D-001'')');

    perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'update public.transporter_drivers
          set phone = ''+27 11 000 0004''
        where id = ''eb000000-0000-4000-8000-000000000104''');

    select exists (
            select 1
              from public.audit_log
             where table_name = 'transporter_drivers'
               and record_id = 'eb000000-0000-4000-8000-000000000104'
               and action = 'UPDATE'
               and actor = 'a0000000-0000-4000-8000-000000000002'
               and actor_role = 'administration')
      into v_ok;

    if not v_ok then
      raise exception 'the update of the transporter driver wrote no audit row';
    end if;
  end $$;
  select true;$sql$,
  'P3-03-24: the update of a transporter driver writes an audit row');

-- ---------------------------------------------------------------------------
-- 25. the insert of a compliance document writes an audit row
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_ok boolean;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'insert into public.compliance_documents
         (id, transporter_id, driver_id, document_type, expiry_date, object_name)
       values (''cd000000-0000-4000-8000-000000000103'',
               ''b0000000-0000-4000-8000-000000000001'',
               ''eb000000-0000-4000-8000-000000000101'',
               ''licence'', current_date + 200,
               ''transporters/b0000000-0000-4000-8000-000000000001/compliance/cd000000-0000-4000-8000-000000000103'')');

    select exists (
            select 1
              from public.audit_log
             where table_name = 'compliance_documents'
               and record_id = 'cd000000-0000-4000-8000-000000000103'
               and action = 'INSERT'
               and actor = 'a0000000-0000-4000-8000-000000000002'
               and actor_role = 'administration')
      into v_ok;

    if not v_ok then
      raise exception 'the insert of the compliance document wrote no audit row';
    end if;
  end $$;
  select true;$sql$,
  'P3-03-25: the insert of a compliance document writes an audit row');

-- ---------------------------------------------------------------------------
-- 26. the update of a compliance document writes an audit row
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_ok boolean;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'insert into public.compliance_documents
         (id, transporter_id, driver_id, document_type, expiry_date, object_name)
       values (''cd000000-0000-4000-8000-000000000103'',
               ''b0000000-0000-4000-8000-000000000001'',
               ''eb000000-0000-4000-8000-000000000101'',
               ''licence'', current_date + 200,
               ''transporters/b0000000-0000-4000-8000-000000000001/compliance/cd000000-0000-4000-8000-000000000103'')');

    perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'update public.compliance_documents
          set expiry_date = current_date + 300
        where id = ''cd000000-0000-4000-8000-000000000103''');

    select exists (
            select 1
              from public.audit_log
             where table_name = 'compliance_documents'
               and record_id = 'cd000000-0000-4000-8000-000000000103'
               and action = 'UPDATE'
               and actor = 'a0000000-0000-4000-8000-000000000002'
               and actor_role = 'administration')
      into v_ok;

    if not v_ok then
      raise exception 'the update of the compliance document wrote no audit row';
    end if;
  end $$;
  select true;$sql$,
  'P3-03-26: the update of a compliance document writes an audit row');

-- ===========================================================================
-- P3-C04 - the ownership fields of a compliance document may never be moved
--
-- The update may be refused with an error or it may be ignored - in both cases
-- the STORED row has to be the row of before the update.  A statement that
-- failed because the table does not exist yet is NOT a refusal.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 27. the object name of a compliance document is immutable
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_err    text;
    v_before text;
    v_after  text;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'insert into public.compliance_documents
         (id, transporter_id, vehicle_id, document_type, expiry_date, object_name)
       values (''cd000000-0000-4000-8000-000000000104'',
               ''b0000000-0000-4000-8000-000000000001'',
               ''f0000000-0000-4000-8000-000000000001'',
               ''git_policy'', current_date + 365,
               ''transporters/b0000000-0000-4000-8000-000000000001/compliance/cd000000-0000-4000-8000-000000000104'')');

    select object_name into v_before
      from public.compliance_documents
     where id = 'cd000000-0000-4000-8000-000000000104';

    if v_before is distinct from
       'transporters/b0000000-0000-4000-8000-000000000001/compliance/cd000000-0000-4000-8000-000000000104' then
      raise exception 'the compliance document does not carry its own object name: %',
        coalesce(v_before, 'null');
    end if;

    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'update public.compliance_documents
          set object_name = ''transporters/b0000000-0000-4000-8000-000000000001/compliance/cd000000-0000-4000-8000-000000000999''
        where id = ''cd000000-0000-4000-8000-000000000104''');

    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the update never reached the rule: %', v_err;
    end if;

    select object_name into v_after
      from public.compliance_documents
     where id = 'cd000000-0000-4000-8000-000000000104';

    if v_after is distinct from v_before then
      raise exception 'the object name of the compliance document was changed from % to %', v_before, v_after;
    end if;
  end $$;
  select true;$sql$,
  'P3-03-27: the object name of a compliance document may never be changed');

-- ---------------------------------------------------------------------------
-- 28. the transporter of a compliance document is immutable
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_err    text;
    v_before uuid;
    v_after  uuid;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'insert into public.compliance_documents
         (id, transporter_id, vehicle_id, document_type, expiry_date, object_name)
       values (''cd000000-0000-4000-8000-000000000105'',
               ''b0000000-0000-4000-8000-000000000001'',
               ''f0000000-0000-4000-8000-000000000001'',
               ''git_policy'', current_date + 365,
               ''transporters/b0000000-0000-4000-8000-000000000001/compliance/cd000000-0000-4000-8000-000000000105'')');

    select transporter_id into v_before
      from public.compliance_documents
     where id = 'cd000000-0000-4000-8000-000000000105';

    if v_before is distinct from 'b0000000-0000-4000-8000-000000000001'::uuid then
      raise exception 'the compliance document does not carry its transporter: %',
        coalesce(v_before::text, 'null');
    end if;

    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'update public.compliance_documents
          set transporter_id = ''b0000000-0000-4000-8000-000000000002''
        where id = ''cd000000-0000-4000-8000-000000000105''');

    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the update never reached the rule: %', v_err;
    end if;

    select transporter_id into v_after
      from public.compliance_documents
     where id = 'cd000000-0000-4000-8000-000000000105';

    if v_after is distinct from v_before then
      raise exception 'the transporter of the compliance document was changed from % to %', v_before, v_after;
    end if;
  end $$;
  select true;$sql$,
  'P3-03-28: the transporter of a compliance document may never be changed');

-- ---------------------------------------------------------------------------
-- 29. the vehicle of a compliance document is immutable
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_err    text;
    v_before uuid;
    v_after  uuid;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'insert into public.compliance_documents
         (id, transporter_id, vehicle_id, document_type, expiry_date, object_name)
       values (''cd000000-0000-4000-8000-000000000106'',
               ''b0000000-0000-4000-8000-000000000001'',
               ''f0000000-0000-4000-8000-000000000001'',
               ''git_policy'', current_date + 365,
               ''transporters/b0000000-0000-4000-8000-000000000001/compliance/cd000000-0000-4000-8000-000000000106'')');

    select vehicle_id into v_before
      from public.compliance_documents
     where id = 'cd000000-0000-4000-8000-000000000106';

    if v_before is distinct from 'f0000000-0000-4000-8000-000000000001'::uuid then
      raise exception 'the compliance document does not carry its vehicle: %',
        coalesce(v_before::text, 'null');
    end if;

    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'update public.compliance_documents
          set vehicle_id = ''f0000000-0000-4000-8000-000000000008''
        where id = ''cd000000-0000-4000-8000-000000000106''');

    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the update never reached the rule: %', v_err;
    end if;

    select vehicle_id into v_after
      from public.compliance_documents
     where id = 'cd000000-0000-4000-8000-000000000106';

    if v_after is distinct from v_before then
      raise exception 'the vehicle of the compliance document was changed from % to %', v_before, v_after;
    end if;
  end $$;
  select true;$sql$,
  'P3-03-29: the vehicle of a compliance document may never be changed');

-- ---------------------------------------------------------------------------
-- 30. the driver of a compliance document is immutable
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_err    text;
    v_before uuid;
    v_after  uuid;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'insert into public.compliance_documents
         (id, transporter_id, driver_id, document_type, expiry_date, object_name)
       values (''cd000000-0000-4000-8000-000000000107'',
               ''b0000000-0000-4000-8000-000000000001'',
               ''eb000000-0000-4000-8000-000000000101'',
               ''licence'', current_date + 200,
               ''transporters/b0000000-0000-4000-8000-000000000001/compliance/cd000000-0000-4000-8000-000000000107'')');

    select driver_id into v_before
      from public.compliance_documents
     where id = 'cd000000-0000-4000-8000-000000000107';

    if v_before is distinct from 'eb000000-0000-4000-8000-000000000101'::uuid then
      raise exception 'the compliance document does not carry its driver: %',
        coalesce(v_before::text, 'null');
    end if;

    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'update public.compliance_documents
          set driver_id = ''eb000000-0000-4000-8000-000000000102''
        where id = ''cd000000-0000-4000-8000-000000000107''');

    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the update never reached the rule: %', v_err;
    end if;

    select driver_id into v_after
      from public.compliance_documents
     where id = 'cd000000-0000-4000-8000-000000000107';

    if v_after is distinct from v_before then
      raise exception 'the driver of the compliance document was changed from % to %', v_before, v_after;
    end if;
  end $$;
  select true;$sql$,
  'P3-03-30: the driver of a compliance document may never be changed');

-- ===========================================================================
-- P3-C04 - the positive control
--
-- The audit trigger of an EXISTING table is already in place: the insert of a
-- customer by administration writes an audit row today.  This assertion is the
-- GREEN one of this file - it proves that the audit trail of the schema works
-- and that the assertions above are RED because the feature is missing and not
-- because the trail is broken.
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_ok boolean;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'insert into public.customers (id, name, sage_code)
       values (''c0000000-0000-4000-8000-000000000107'', ''Test Customer I'', ''CUST-107'')');

    select exists (
            select 1
              from public.audit_log
             where table_name = 'customers'
               and record_id = 'c0000000-0000-4000-8000-000000000107'
               and action = 'INSERT'
               and actor = 'a0000000-0000-4000-8000-000000000002'
               and actor_role = 'administration')
      into v_ok;

    if not v_ok then
      raise exception 'the insert of the customer wrote no audit row';
    end if;
  end $$;
  select true;$sql$,
  'P3-03-31: the audit trigger of an existing table writes an audit row (the positive control)');

rollback;
