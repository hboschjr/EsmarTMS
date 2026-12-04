-- plan: 17
-- tests/32_ui6_storage_restrictive.sql
--
-- UI-6 - the RESTRICTIVE policies on storage.objects (the decision of Herman
-- of the 4th of December 2026, 10:25 SAST).
--
-- WHAT THIS FILE PROVES
--   * the CATALOG of the rules: there is exactly ONE RESTRICTIVE policy FOR
--     DELETE and exactly ONE RESTRICTIVE policy FOR UPDATE on storage.objects,
--     both FOR {anon, authenticated}, the DELETE with the qual 'false' and the
--     UPDATE with the qual 'false' AND the with_check 'false' - so an update
--     or a delete by anon or by authenticated is refused EVEN IF a permissive
--     policy is added later;
--   * the BEHAVIOUR in the WORST CASE of the hosted project: the roles hold
--     the DELETE and the UPDATE on storage.objects and a PERMISSIVE policy
--     lets everybody delete and update everything.  In that scenario the
--     object still survives the update and the delete of administration and
--     of anon - and the assertions prove that the grant and the permissive
--     policies really took effect, so the file can not pass for the wrong
--     reason;
--   * the CONTROLS: the read of the office and the upload of the office still
--     work - the rules of the file touch nothing of the application.
--
-- WHY THE ASSERTIONS OF THE RULES ARE RED TODAY
--   The migration that adds the two RESTRICTIVE policies is NOT written yet:
--   it comes with the NEXT run of PR #18.  Today the catalog of
--   storage.objects carries NO restrictive policy at all and, in the worst
--   case of the hosted project, the permissive policy and the grant let the
--   delete and the update through.  So the catalog assertions and the
--   behaviour assertions MUST print 'not ok' today, and the controls MUST
--   print 'ok'.
--
-- THE GRANT REVOKE OF 20261122100200 DOES NOT APPLY ON THE HOSTED PROJECT
--   The migration of the 22nd of November takes the privileges of the storage
--   tables away from anon and from authenticated - but on the hosted project
--   the table belongs to supabase_storage_admin and the privileges come from
--   that owner, so re-running the revoke has NO effect: the roles keep the
--   DELETE and the UPDATE.  The rules of this file are therefore made of
--   POLICIES and not of grants.  (Nothing of this file says anything about
--   the roles of the platform - service_role and supabase_storage_admin are
--   NOT touched and NOT asserted.)
--
-- THE HOUSE RULES OF THE TESTS OF THIS REPOSITORY
--   * every assertion decides on a STORED value, on a CATALOG fact or on a
--     REFUSAL - never on "no error" alone;
--   * a write that has to be refused may be refused with an error or it may
--     be ignored silently by the RLS - in both cases the STORED value
--     decides;
--   * the setup of the file may NEVER abort the file: every statement of the
--     setup runs inside tap.p3_try and every rule of the setup is proved by
--     its own assertion;
--   * every row is made up ("Test Immutable.pdf", "Test Delete Admin.pdf").
--
-- THE FIXTURES OF THIS FILE
--   e0000000-...-001  the object that administration tries to DELETE
--   e0000000-...-002  the object that administration tries to UPDATE
--   e0000000-...-003  the object that anon tries to DELETE
--   e0000000-...-004  the object that anon tries to UPDATE
--   d0000000-...-101  the onboarding document of the controls

begin;
\ir helpers.sql
\ir pr3_helpers.sql
\ir seed.sql

-- ===========================================================================
-- SETUP 1 - the fixtures of the negative tests
-- ===========================================================================
--
-- The four fixtures are written as postgres (the owner of the stub tables),
-- so that they exist even when the rules do not exist yet: a negative test
-- that reads a MISSING object proves nothing.  tap.p3_try swallows the error
-- - a fixture that can not be written may never abort the file.
--
-- Every fixture has its OWN object: the delete of one of them must not hide
-- the result of the next one.
do $$
begin
  -- the object that administration tries to DELETE
  perform tap.p3_try($q$
    insert into storage.objects (id, bucket_id, name, owner, metadata)
    values ('e0000000-0000-4000-8000-000000000001'::uuid,
            'onboarding-documents',
            'transporters/b0000000-0000-4000-8000-000000000002/compliance/e0000000-0000-4000-8000-000000000001',
            'a0000000-0000-4000-8000-000000000002'::uuid,
            '{"mimetype": "application/pdf", "original_filename": "Test Delete Admin.pdf"}'::jsonb)
    on conflict (bucket_id, name) do nothing;$q$);

  -- the object that administration tries to UPDATE
  perform tap.p3_try($q$
    insert into storage.objects (id, bucket_id, name, owner, metadata)
    values ('e0000000-0000-4000-8000-000000000002'::uuid,
            'onboarding-documents',
            'transporters/b0000000-0000-4000-8000-000000000002/compliance/e0000000-0000-4000-8000-000000000002',
            'a0000000-0000-4000-8000-000000000002'::uuid,
            '{"mimetype": "application/pdf", "original_filename": "Test Update Admin.pdf"}'::jsonb)
    on conflict (bucket_id, name) do nothing;$q$);

  -- the object that anon tries to DELETE
  perform tap.p3_try($q$
    insert into storage.objects (id, bucket_id, name, owner, metadata)
    values ('e0000000-0000-4000-8000-000000000003'::uuid,
            'onboarding-documents',
            'transporters/b0000000-0000-4000-8000-000000000002/compliance/e0000000-0000-4000-8000-000000000003',
            'a0000000-0000-4000-8000-000000000002'::uuid,
            '{"mimetype": "application/pdf", "original_filename": "Test Delete Anon.pdf"}'::jsonb)
    on conflict (bucket_id, name) do nothing;$q$);

  -- the object that anon tries to UPDATE
  perform tap.p3_try($q$
    insert into storage.objects (id, bucket_id, name, owner, metadata)
    values ('e0000000-0000-4000-8000-000000000004'::uuid,
            'onboarding-documents',
            'transporters/b0000000-0000-4000-8000-000000000002/compliance/e0000000-0000-4000-8000-000000000004',
            'a0000000-0000-4000-8000-000000000002'::uuid,
            '{"mimetype": "application/pdf", "original_filename": "Test Update Anon.pdf"}'::jsonb)
    on conflict (bucket_id, name) do nothing;$q$);
end
$$;

select tap.is_count($sql$
  select count(*) from storage.objects
   where id in ('e0000000-0000-4000-8000-000000000001'::uuid,
                'e0000000-0000-4000-8000-000000000002'::uuid,
                'e0000000-0000-4000-8000-000000000003'::uuid,
                'e0000000-0000-4000-8000-000000000004'::uuid);$sql$,
  4,
  'UI6-01: the four fixtures of the negative tests are stored in the bucket');

-- ===========================================================================
-- 1 - the CATALOG of the rules (RED today)
-- ===========================================================================
--
-- pg_policies carries the columns permissive ('PERMISSIVE' or 'RESTRICTIVE'),
-- cmd, roles, qual and with_check.  A RESTRICTIVE policy is ANDed with the
-- permissive ones: a permissive policy that lets everybody delete everything
-- does NOT open the table again.
--
-- THE RULES:
--   * exactly ONE restrictive policy FOR DELETE, FOR {anon, authenticated},
--     with the qual 'false';
--   * exactly ONE restrictive policy FOR UPDATE, FOR {anon, authenticated},
--     with the qual 'false' AND the with_check 'false'.
-- ===========================================================================
select tap.is_count($sql$
  select count(*) from pg_policies
   where schemaname = 'storage' and tablename = 'objects'
     and permissive = 'RESTRICTIVE' and cmd = 'DELETE';$sql$,
  1,
  'UI6-02: there is exactly one RESTRICTIVE DELETE policy on storage.objects');

select tap.is_count($sql$
  select count(*) from pg_policies
   where schemaname = 'storage' and tablename = 'objects'
     and permissive = 'RESTRICTIVE' and cmd = 'DELETE'
     and roles = '{anon,authenticated}' and qual = 'false';$sql$,
  1,
  'UI6-03: the RESTRICTIVE DELETE policy is FOR anon, authenticated and its qual is false');

select tap.is_count($sql$
  select count(*) from pg_policies
   where schemaname = 'storage' and tablename = 'objects'
     and permissive = 'RESTRICTIVE' and cmd = 'UPDATE';$sql$,
  1,
  'UI6-04: there is exactly one RESTRICTIVE UPDATE policy on storage.objects');

select tap.is_count($sql$
  select count(*) from pg_policies
   where schemaname = 'storage' and tablename = 'objects'
     and permissive = 'RESTRICTIVE' and cmd = 'UPDATE'
     and roles = '{anon,authenticated}'
     and qual = 'false' and with_check = 'false';$sql$,
  1,
  'UI6-05: the RESTRICTIVE UPDATE policy is FOR anon, authenticated and its qual and its with_check are false');

-- ===========================================================================
-- 2 - THE WORST CASE OF THE HOSTED PROJECT (the setup of the behaviour)
-- ===========================================================================
--
-- On the hosted project the roles anon and authenticated hold the DELETE and
-- the UPDATE on storage.objects - the grants come from supabase_storage_admin,
-- the owner of the table, and postgres can not revoke them.  The file
-- imitates that state INSIDE ITS OWN TRANSACTION (the transaction is rolled
-- back at the end, so the database of the suite stays as it was):
--
--   * the grants of the platform: SELECT, UPDATE and DELETE on storage.objects
--     for anon and for authenticated, and the usage of the schema storage for
--     anon (the migration of the 22nd of November took it away - on the
--     hosted project the platform hands it to the roles, so the attempt of
--     anon has to reach the RULE and not die at the schema);
--   * the PERMISSIVE policies of the platform: a permissive policy FOR
--     DELETE, a permissive policy FOR UPDATE and a permissive policy FOR
--     SELECT, all with 'true', so that nothing but the rules of this file
--     stands between the roles and the rows.
--
-- THE SELECT POLICY IS NOT A DETAIL: PostgreSQL lets a role delete or update
-- a row only when the row is VISIBLE, so without a permissive SELECT the
-- delete and the update would touch no row at all and the file would pass
-- for the wrong reason.
-- ===========================================================================
do $$
begin
  -- the usage of the schema: the platform hands it to the roles
  perform tap.p3_try($q$grant usage on schema storage to anon, authenticated;$q$);

  -- the grants of the platform: the roles may read, change and remove
  perform tap.p3_try($q$
    grant select, update, delete on storage.objects to anon, authenticated;$q$);

  -- the permissive policies of the platform
  perform tap.p3_try($q$
    create policy zz_test_permissive_delete on storage.objects
      as permissive for delete to anon, authenticated using (true);$q$);

  perform tap.p3_try($q$
    create policy zz_test_permissive_update on storage.objects
      as permissive for update to anon, authenticated using (true) with check (true);$q$);

  perform tap.p3_try($q$
    create policy zz_test_permissive_select on storage.objects
      as permissive for select to anon, authenticated using (true);$q$);
end
$$;

-- ===========================================================================
-- 3 - the PROOF that the worst case really took effect (green today)
-- ===========================================================================
--
-- These assertions are the ones that keep the file honest: without the
-- permissive policies and without the grants, the delete and the update of
-- the next section would touch no row and the file would prove nothing.
-- ===========================================================================
select tap.is_count($sql$
  select count(*) from pg_policies
   where schemaname = 'storage' and tablename = 'objects'
     and policyname = 'zz_test_permissive_delete'
     and permissive = 'PERMISSIVE' and cmd = 'DELETE'
     and roles = '{anon,authenticated}' and qual = 'true';$sql$,
  1,
  'UI6-06: the permissive DELETE policy of the worst case exists and it is true');

select tap.is_count($sql$
  select count(*) from pg_policies
   where schemaname = 'storage' and tablename = 'objects'
     and policyname = 'zz_test_permissive_update'
     and permissive = 'PERMISSIVE' and cmd = 'UPDATE'
     and roles = '{anon,authenticated}'
     and qual = 'true' and with_check = 'true';$sql$,
  1,
  'UI6-07: the permissive UPDATE policy of the worst case exists and it is true');

select tap.is_count($sql$
  select count(*) from pg_policies
   where schemaname = 'storage' and tablename = 'objects'
     and policyname = 'zz_test_permissive_select'
     and permissive = 'PERMISSIVE' and cmd = 'SELECT'
     and roles = '{anon,authenticated}' and qual = 'true';$sql$,
  1,
  'UI6-08: the permissive SELECT policy of the worst case exists and it is true');

select tap.is_true($sql$
  select has_table_privilege('anon', 'storage.objects', 'SELECT')
     and has_table_privilege('anon', 'storage.objects', 'UPDATE')
     and has_table_privilege('anon', 'storage.objects', 'DELETE');$sql$,
  'UI6-09: anon carries SELECT, UPDATE and DELETE on storage.objects');

select tap.is_true($sql$
  select has_table_privilege('authenticated', 'storage.objects', 'SELECT')
     and has_table_privilege('authenticated', 'storage.objects', 'UPDATE')
     and has_table_privilege('authenticated', 'storage.objects', 'DELETE');$sql$,
  'UI6-10: authenticated carries SELECT, UPDATE and DELETE on storage.objects');

-- ===========================================================================
-- 4 - the BEHAVIOUR in the worst case (RED today)
-- ===========================================================================
--
-- In the worst case of the hosted project the object survives the delete and
-- the update of administration and of anon.  The attempt may be refused with
-- an error or it may be ignored silently by the RLS - in both cases the
-- STORED value decides.  The attempt may NOT die at a missing privilege:
-- that would prove nothing about the rules, so a refusal for a missing
-- privilege fails the assertion.
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare v_err text; v_n bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002', $q$
      delete from storage.objects
       where id = 'e0000000-0000-4000-8000-000000000001'::uuid$q$);
    select count(*) into v_n from storage.objects
     where id = 'e0000000-0000-4000-8000-000000000001'::uuid
       and metadata = '{"mimetype": "application/pdf", "original_filename": "Test Delete Admin.pdf"}'::jsonb;
    if v_n <> 1 then
      raise exception 'administration removed the stored object';
    end if;
    if v_err is not null and v_err ilike '%permission denied%' then
      raise exception 'the delete of administration never reached the rule: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'UI6-11: the DELETE of administration leaves the stored object there and unchanged');

select tap.is_true($sql$
  do $$
  declare v_err text; v_n bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002', $q$
      update storage.objects
         set metadata = '{"mimetype": "text/plain", "original_filename": "Tampered.pdf"}'::jsonb,
             updated_at = now()
       where id = 'e0000000-0000-4000-8000-000000000002'::uuid$q$);
    select count(*) into v_n from storage.objects
     where id = 'e0000000-0000-4000-8000-000000000002'::uuid
       and metadata = '{"mimetype": "application/pdf", "original_filename": "Test Update Admin.pdf"}'::jsonb;
    if v_n <> 1 then
      raise exception 'administration changed the stored object';
    end if;
    if v_err is not null and v_err ilike '%permission denied%' then
      raise exception 'the update of administration never reached the rule: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'UI6-12: the UPDATE of administration leaves the stored object unchanged');

select tap.is_true($sql$
  do $$
  declare v_err text; v_n bigint;
  begin
    v_err := tap.p3_run(null, $q$
      delete from storage.objects
       where id = 'e0000000-0000-4000-8000-000000000003'::uuid$q$);
    select count(*) into v_n from storage.objects
     where id = 'e0000000-0000-4000-8000-000000000003'::uuid
       and metadata = '{"mimetype": "application/pdf", "original_filename": "Test Delete Anon.pdf"}'::jsonb;
    if v_n <> 1 then
      raise exception 'anon removed the stored object';
    end if;
    if v_err is not null and v_err ilike '%permission denied%' then
      raise exception 'the delete of anon never reached the rule: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'UI6-13: the DELETE of anon leaves the stored object there and unchanged');

select tap.is_true($sql$
  do $$
  declare v_err text; v_n bigint;
  begin
    v_err := tap.p3_run(null, $q$
      update storage.objects
         set metadata = '{"mimetype": "text/plain", "original_filename": "Tampered.pdf"}'::jsonb,
             updated_at = now()
       where id = 'e0000000-0000-4000-8000-000000000004'::uuid$q$);
    select count(*) into v_n from storage.objects
     where id = 'e0000000-0000-4000-8000-000000000004'::uuid
       and metadata = '{"mimetype": "application/pdf", "original_filename": "Test Update Anon.pdf"}'::jsonb;
    if v_n <> 1 then
      raise exception 'anon changed the stored object';
    end if;
    if v_err is not null and v_err ilike '%permission denied%' then
      raise exception 'the update of anon never reached the rule: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'UI6-14: the UPDATE of anon leaves the stored object unchanged');

-- ===========================================================================
-- 5 - the CONTROLS (green today and green after the migration)
-- ===========================================================================
--
-- The rules of this file touch nothing of the application: the office still
-- reads its onboarding objects and the office still uploads them.
--
-- The upload is written as the setup of the controls: the row of the
-- document is written first (the row is the evidence that the object belongs
-- to the onboarding set - the insert policy of the object demands it) and the
-- object is uploaded after it.
-- ===========================================================================
do $$
declare
  v_admin constant uuid := 'a0000000-0000-4000-8000-000000000002';
  v_err   text;
begin
  v_err := tap.p3_run(v_admin, $q$
    insert into public.compliance_documents
      (id, transporter_id, document_type, bucket_id, object_name,
       original_filename, uploaded_by, created_by)
    values ('d0000000-0000-4000-8000-000000000101'::uuid,
            'b0000000-0000-4000-8000-000000000001'::uuid,
            'licence',
            'onboarding-documents',
            'transporters/b0000000-0000-4000-8000-000000000001/compliance/d0000000-0000-4000-8000-000000000101',
            'Test Licence UI6.pdf',
            'a0000000-0000-4000-8000-000000000002'::uuid,
            'a0000000-0000-4000-8000-000000000002'::uuid)$q$);

  if v_err is not null then
    raise exception 'the control of the upload failed: %', v_err;
  end if;

  v_err := tap.p3_run(v_admin, $q$
    insert into storage.objects (bucket_id, name, owner, metadata)
    values ('onboarding-documents',
            'transporters/b0000000-0000-4000-8000-000000000001/compliance/d0000000-0000-4000-8000-000000000101',
            'a0000000-0000-4000-8000-000000000002'::uuid,
            '{"mimetype": "application/pdf", "original_filename": "Test Licence UI6.pdf"}'::jsonb)$q$);

  if v_err is not null then
    raise exception 'the control of the upload failed: %', v_err;
  end if;
end
$$;

select tap.is_true($sql$
  do $$
  declare v_res text;
  begin
    v_res := tap.p3_count('a0000000-0000-4000-8000-000000000002',
      $q$select count(*) from storage.objects
          where bucket_id = 'onboarding-documents'
            and name = 'transporters/b0000000-0000-4000-8000-000000000001/compliance/d0000000-0000-4000-8000-000000000101'$q$);
    if v_res <> 'ok:1' then
      raise exception 'administration reads % of the onboarding object', coalesce(v_res, 'nothing');
    end if;
  end $$;
  select true;$sql$,
  'UI6-15: administration may still read the onboarding object');

select tap.is_count($sql$
  select count(*) from storage.objects
   where bucket_id = 'onboarding-documents'
     and name = 'transporters/b0000000-0000-4000-8000-000000000001/compliance/d0000000-0000-4000-8000-000000000101'
     and owner = 'a0000000-0000-4000-8000-000000000002'::uuid;$sql$,
  1,
  'UI6-16: administration may still upload an onboarding object');

select tap.is_count($sql$
  select count(*) from public.compliance_documents
   where id = 'd0000000-0000-4000-8000-000000000101'::uuid
     and transporter_id = 'b0000000-0000-4000-8000-000000000001'::uuid
     and bucket_id = 'onboarding-documents'
     and object_name = 'transporters/b0000000-0000-4000-8000-000000000001/compliance/d0000000-0000-4000-8000-000000000101'
     and uploaded_by = 'a0000000-0000-4000-8000-000000000002'::uuid;$sql$,
  1,
  'UI6-17: the compliance_documents row of the upload is stored');

rollback;
