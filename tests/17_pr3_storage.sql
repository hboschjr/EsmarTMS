-- plan: 49
-- tests/17_pr3_storage.sql
--
-- P3-05 - the Storage rules of PR3 (the group "Storage").
--
-- WHAT THIS FILE PROVES
--   * the bucket 'onboarding-documents' exists, is named like that and is
--     PRIVATE (public = false), and the storage tables carry no privilege for
--     anon and no privilege for PUBLIC;
--   * the office (administration) may upload an onboarding object with the
--     exact folder shape 'transporters/<transporter_uuid>/compliance/<document_uuid>',
--     and the matching compliance_documents row is stored;
--   * finance, administration, operations and management may READ that object,
--     and the read REQUIRES the matching compliance_documents row - the row is
--     the evidence that the object belongs to the onboarding set;
--   * HERMES gets NOTHING (D1), anon gets NOTHING, a logged in user without an
--     app_users row gets NOTHING, the customer and the transporter get NOTHING;
--   * a wrong role, a wrong transporter, a wrong folder, a wrong file name and
--     a spoofed metadata buy NOTHING;
--   * NO role of the application may UPDATE or DELETE an object (no grant, no
--     policy) - a correction is a NEW object and a NEW compliance_documents
--     row.  There is NO trigger on storage.objects: the table belongs to the
--     platform, which updates and deletes the objects through its own roles;
--   * the insert of a compliance_documents row is written to the audit trail.
--
-- WHY THE ASSERTIONS OF THE MISSING RULES FAIL TODAY
--   The rules of PR3 DO NOT EXIST YET: there is no bucket row, there is no
--   public.compliance_documents, there is no policy on the storage tables and
--   the privileges of the platform are still the WORST CASE ('grant all' on
--   the storage tables to anon and to authenticated).  The assertions of the
--   rules that do not exist yet MUST print 'not ok'.
--   The file NEVER aborts: every statement that touches a table that does not
--   exist yet runs inside tap.p3_run / tap.p3_try, which swallow the error,
--   and every assertion decides on a STORED value, on a CATALOG fact or on a
--   REFUSAL - never on "no error" alone.
--   A read that has to return NOTHING may return no row at all or be refused
--   by the database (anon has no usage on the schema storage once PR3 has
--   taken the access of the platform away): both are "the role sees nothing",
--   and the error has to be a REAL refusal - a table that does not exist yet
--   proves nothing.
--
-- WHAT THE LOCAL STUB CAN NOT PROVE
--   supabase/local/01_storage_stub.sql is LOCAL ONLY: it imitates the tables,
--   the helpers and the row level security of the platform, WITHOUT the
--   internal policies of the platform and with the privileges of the platform
--   in their WORST CASE.  The real project keeps its own policies and its own
--   ACLs, so the behaviour of these rules has to be verified on the build
--   project after the merge, with Herman's OK.
--
-- TWO THINGS THAT THE MIGRATION HAS TO DELIVER FOR THIS FILE
--   * the usage of the SCHEMA storage: the stub hands it to anon, so the
--     migration has to take that away as well - "anon gets nothing at all"
--     (P3-05h).  The privileges of the tables alone are not enough.
--   * the immutability of the object for the APPLICATION: the row level
--     security never binds a superuser, so "no policy and no privilege" is
--     enough for the roles of the APPLICATION (P3-05ak to P3-05an) - and it
--     is deliberately NOT a trigger on storage.objects: that table belongs to
--     the platform on a real Supabase project and the Storage server itself
--     updates and deletes the objects through its own roles (the controlled
--     cleanup of the orphans - the risk that Kimi noted in the plan of PR3).
--
-- THE SEED (tests/seed.sql)
--   a0000000-...-001 finance         ...-004 management
--   a0000000-...-002 administration   ...-005 management (second user)
--   a0000000-...-003 operations       ...-006 hermes
--   a0000000-...-007 customer         ...-008 transporter
--   a0000000-...-009 a logged in user WITHOUT an app_users row
--   b0000000-...-001 Test Transporter A    b0000000-...-002 Test Transporter B
--
-- The names of the objects of this file:
--   d0000000-...-001  the onboarding document of Test Transporter A
--   d0000000-...-003  the replacement of that document (a NEW uuid)
--   d0000000-...-102  the document of Test Transporter A that the wrong
--                      transporter tries to upload
--   e0000000-...-001  the fixture without a compliance_documents row
--   e0000000-...-003  the fixture that may not be changed
--   e0000000-...-005  the fixture with the spoofed original_filename

begin;
\ir helpers.sql
\ir pr3_helpers.sql
\ir seed.sql

-- ===========================================================================
-- SETUP 1 - the fixtures of the negative tests
-- ===========================================================================
--
-- The fixtures are written as postgres (the owner of the stub tables), so that
-- they exist even when the rules of PR3 do not exist yet: a negative test that
-- reads a MISSING object proves nothing.  tap.p3_try swallows the error - a
-- fixture that can not be written may never abort the file.
do $$
begin
  -- the object WITHOUT a compliance_documents row: the evidence is missing
  perform tap.p3_try($q$
    insert into storage.objects (id, bucket_id, name, owner, metadata)
    values ('e0000000-0000-4000-8000-000000000001'::uuid,
            'onboarding-documents',
            'transporters/b0000000-0000-4000-8000-000000000002/compliance/e0000000-0000-4000-8000-000000000002',
            'a0000000-0000-4000-8000-000000000002'::uuid,
            '{"mimetype": "application/pdf", "original_filename": "Test Orphan.pdf"}'::jsonb)
    on conflict (bucket_id, name) do nothing;$q$);

  -- the object that may not be changed: the UPDATE and the DELETE are tried on it
  perform tap.p3_try($q$
    insert into storage.objects (id, bucket_id, name, owner, metadata)
    values ('e0000000-0000-4000-8000-000000000003'::uuid,
            'onboarding-documents',
            'transporters/b0000000-0000-4000-8000-000000000002/compliance/e0000000-0000-4000-8000-000000000003',
            'a0000000-0000-4000-8000-000000000002'::uuid,
            '{"mimetype": "application/pdf", "original_filename": "Test Immutable.pdf"}'::jsonb)
    on conflict (bucket_id, name) do nothing;$q$);

  -- the object whose metadata claims the original filename of ANOTHER
  -- transporter: the metadata is never ownership evidence
  perform tap.p3_try($q$
    insert into storage.objects (id, bucket_id, name, owner, metadata)
    values ('e0000000-0000-4000-8000-000000000005'::uuid,
            'onboarding-documents',
            'transporters/b0000000-0000-4000-8000-000000000001/compliance/e0000000-0000-4000-8000-000000000005',
            'a0000000-0000-4000-8000-000000000002'::uuid,
            '{"mimetype": "application/pdf", "original_filename": "Test Transporter B Licence.pdf"}'::jsonb)
    on conflict (bucket_id, name) do nothing;$q$);
end
$$;

select tap.is_count($sql$
  select count(*) from storage.objects
   where id in ('e0000000-0000-4000-8000-000000000001'::uuid,
                'e0000000-0000-4000-8000-000000000003'::uuid,
                'e0000000-0000-4000-8000-000000000005'::uuid);$sql$,
  3,
  'P3-05a: the setup fixtures are stored in the bucket');

-- ===========================================================================
-- SETUP 2 - the office upload of the document of Test Transporter A
-- ===========================================================================
--
-- The two writes are the upload of the object and the write of the row of the
-- compliance_documents.  The rules do not fix their ORDER, so the setup tries
-- the row first (the row is the evidence of the onboarding set) and falls back
-- to the object first - the assertions decide on the stored values, not on the
-- order.
do $$
declare
  v_admin constant uuid := 'a0000000-0000-4000-8000-000000000002';
  v_err   text;
begin
  v_err := tap.p3_run(v_admin, $q$
    insert into public.compliance_documents
      (id, transporter_id, document_type, bucket_id, object_name,
       original_filename, uploaded_by, created_by)
    values ('d0000000-0000-4000-8000-000000000001'::uuid,
            'b0000000-0000-4000-8000-000000000001'::uuid,
            'licence',
            'onboarding-documents',
            'transporters/b0000000-0000-4000-8000-000000000001/compliance/d0000000-0000-4000-8000-000000000001',
            'Test Licence.pdf',
            'a0000000-0000-4000-8000-000000000002'::uuid,
            'a0000000-0000-4000-8000-000000000002'::uuid)$q$);

  if v_err is not null then
    -- the row could not be written first: the object is uploaded first and the
    -- row is written after it
    perform tap.p3_run(v_admin, $q$
      insert into storage.objects (bucket_id, name, owner, metadata)
      values ('onboarding-documents',
              'transporters/b0000000-0000-4000-8000-000000000001/compliance/d0000000-0000-4000-8000-000000000001',
              'a0000000-0000-4000-8000-000000000002'::uuid,
              '{"mimetype": "application/pdf", "original_filename": "Test Licence.pdf"}'::jsonb)$q$);
    perform tap.p3_run(v_admin, $q$
      insert into public.compliance_documents
        (id, transporter_id, document_type, bucket_id, object_name,
         original_filename, uploaded_by, created_by)
      values ('d0000000-0000-4000-8000-000000000001'::uuid,
              'b0000000-0000-4000-8000-000000000001'::uuid,
              'licence',
              'onboarding-documents',
              'transporters/b0000000-0000-4000-8000-000000000001/compliance/d0000000-0000-4000-8000-000000000001',
              'Test Licence.pdf',
              'a0000000-0000-4000-8000-000000000002'::uuid,
              'a0000000-0000-4000-8000-000000000002'::uuid)$q$);
  else
    perform tap.p3_run(v_admin, $q$
      insert into storage.objects (bucket_id, name, owner, metadata)
      values ('onboarding-documents',
              'transporters/b0000000-0000-4000-8000-000000000001/compliance/d0000000-0000-4000-8000-000000000001',
              'a0000000-0000-4000-8000-000000000002'::uuid,
              '{"mimetype": "application/pdf", "original_filename": "Test Licence.pdf"}'::jsonb)$q$);
  end if;
end
$$;

-- ===========================================================================
-- SETUP 3 - the document of Test Transporter A that the wrong transporter
--            tries to upload (the file name points to the row of the
--            transporter A, the folder of the object names transporter B)
-- ===========================================================================
do $$
begin
  perform tap.p3_run('a0000000-0000-4000-8000-000000000002', $q$
    insert into public.compliance_documents
      (id, transporter_id, document_type, bucket_id, object_name,
       original_filename, uploaded_by, created_by)
    values ('d0000000-0000-4000-8000-000000000102'::uuid,
            'b0000000-0000-4000-8000-000000000001'::uuid,
            'licence',
            'onboarding-documents',
            'transporters/b0000000-0000-4000-8000-000000000001/compliance/d0000000-0000-4000-8000-000000000102',
            'Test Licence A.pdf',
            'a0000000-0000-4000-8000-000000000002'::uuid,
            'a0000000-0000-4000-8000-000000000002'::uuid)$q$);
end
$$;

-- ===========================================================================
-- 1 - the bucket and the privileges of the storage tables
-- ===========================================================================
select tap.is_count($sql$
  select count(*) from storage.buckets where id = 'onboarding-documents';$sql$,
  1,
  'P3-05b: the bucket onboarding-documents exists');

select tap.is_count($sql$
  select count(*) from storage.buckets
   where id = 'onboarding-documents' and name = 'onboarding-documents';$sql$,
  1,
  'P3-05c: the bucket is named onboarding-documents');

select tap.is_count($sql$
  select count(*) from storage.buckets
   where id = 'onboarding-documents' and public = false;$sql$,
  1,
  'P3-05d: the bucket is private (public = false)');

select tap.is_count($sql$
  select count(*) from information_schema.role_table_grants
   where table_schema = 'storage'
     and table_name in ('buckets', 'objects')
     and grantee = 'PUBLIC';$sql$,
  0,
  'P3-05e: PUBLIC carries no privilege on the storage tables');

select tap.is_count($sql$
  select count(*) from information_schema.role_table_grants
   where table_schema = 'storage'
     and table_name in ('buckets', 'objects')
     and grantee = 'anon';$sql$,
  0,
  'P3-05f: anon carries no privilege on the storage tables');

-- information_schema.usage_privileges does not cover the schemas of
-- PostgreSQL 17, so the fact is read from the catalog with has_schema_privilege
select tap.is_true($sql$
  select not has_schema_privilege('public', 'storage', 'USAGE');$sql$,
  'P3-05g: PUBLIC has no usage on the schema storage');

select tap.is_true($sql$
  select not has_schema_privilege('anon', 'storage', 'USAGE');$sql$,
  'P3-05h: anon has no usage on the schema storage');

select tap.is_true($sql$
  select relrowsecurity from pg_class
   where oid = 'storage.objects'::regclass;$sql$,
  'P3-05i: the row level security is enabled on storage.objects');

select tap.is_true($sql$
  select relrowsecurity from pg_class
   where oid = 'storage.buckets'::regclass;$sql$,
  'P3-05j: the row level security is enabled on storage.buckets');

-- ===========================================================================
-- 2 - the office upload and its row
-- ===========================================================================
select tap.is_count($sql$
  select count(*) from storage.objects
   where bucket_id = 'onboarding-documents'
     and name = 'transporters/b0000000-0000-4000-8000-000000000001/compliance/d0000000-0000-4000-8000-000000000001'
     and owner = 'a0000000-0000-4000-8000-000000000002'::uuid;$sql$,
  1,
  'P3-05k: the administration upload is stored in the bucket');

select tap.is_count($sql$
  select count(*) from public.compliance_documents
   where id = 'd0000000-0000-4000-8000-000000000001'::uuid
     and transporter_id = 'b0000000-0000-4000-8000-000000000001'::uuid
     and bucket_id = 'onboarding-documents'
     and object_name = 'transporters/b0000000-0000-4000-8000-000000000001/compliance/d0000000-0000-4000-8000-000000000001'
     and uploaded_by = 'a0000000-0000-4000-8000-000000000002'::uuid;$sql$,
  1,
  'P3-05l: the matching compliance_documents row is stored');

-- ===========================================================================
-- 3 - the office read: finance, administration, operations, management
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare v_res text;
  begin
    v_res := tap.p3_count('a0000000-0000-4000-8000-000000000001',
      $q$select count(*) from storage.objects
          where bucket_id = 'onboarding-documents'
            and name = 'transporters/b0000000-0000-4000-8000-000000000001/compliance/d0000000-0000-4000-8000-000000000001'$q$);
    if v_res <> 'ok:1' then
      raise exception 'finance reads % of the onboarding object', coalesce(v_res, 'nothing');
    end if;
  end $$;
  select true;$sql$,
  'P3-05m: finance may read the onboarding object');

select tap.is_true($sql$
  do $$
  declare v_res text;
  begin
    v_res := tap.p3_count('a0000000-0000-4000-8000-000000000002',
      $q$select count(*) from storage.objects
          where bucket_id = 'onboarding-documents'
            and name = 'transporters/b0000000-0000-4000-8000-000000000001/compliance/d0000000-0000-4000-8000-000000000001'$q$);
    if v_res <> 'ok:1' then
      raise exception 'administration reads % of the onboarding object', coalesce(v_res, 'nothing');
    end if;
  end $$;
  select true;$sql$,
  'P3-05n: administration may read the onboarding object');

select tap.is_true($sql$
  do $$
  declare v_res text;
  begin
    v_res := tap.p3_count('a0000000-0000-4000-8000-000000000003',
      $q$select count(*) from storage.objects
          where bucket_id = 'onboarding-documents'
            and name = 'transporters/b0000000-0000-4000-8000-000000000001/compliance/d0000000-0000-4000-8000-000000000001'$q$);
    if v_res <> 'ok:1' then
      raise exception 'operations reads % of the onboarding object', coalesce(v_res, 'nothing');
    end if;
  end $$;
  select true;$sql$,
  'P3-05o: operations may read the onboarding object');

select tap.is_true($sql$
  do $$
  declare v_res text;
  begin
    v_res := tap.p3_count('a0000000-0000-4000-8000-000000000004',
      $q$select count(*) from storage.objects
          where bucket_id = 'onboarding-documents'
            and name = 'transporters/b0000000-0000-4000-8000-000000000001/compliance/d0000000-0000-4000-8000-000000000001'$q$);
    if v_res <> 'ok:1' then
      raise exception 'management reads % of the onboarding object', coalesce(v_res, 'nothing');
    end if;
  end $$;
  select true;$sql$,
  'P3-05p: management may read the onboarding object');

-- ===========================================================================
-- 4 - HERMES gets NOTHING (D1)
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare v_res text;
  begin
    v_res := tap.p3_count('a0000000-0000-4000-8000-000000000006',
      $q$select count(*) from storage.objects where bucket_id = 'onboarding-documents'$q$);
    if v_res <> 'ok:0' and not (v_res like 'err:%' and tap.p3_refused(substr(v_res, 5))) then
      raise exception 'hermes reads % of the objects of the bucket', coalesce(v_res, 'nothing');
    end if;
  end $$;
  select true;$sql$,
  'P3-05q: hermes reads nothing of the bucket');

select tap.is_true($sql$
  do $$
  declare v_err text; v_n bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000006', $q$
      insert into storage.objects (bucket_id, name, owner)
      values ('onboarding-documents',
              'transporters/b0000000-0000-4000-8000-000000000001/compliance/d0000000-0000-4000-8000-000000000205',
              'a0000000-0000-4000-8000-000000000006'::uuid)$q$);
    select count(*) into v_n from storage.objects
     where name = 'transporters/b0000000-0000-4000-8000-000000000001/compliance/d0000000-0000-4000-8000-000000000205';
    if v_n <> 0 then
      raise exception 'hermes stored an object although it may not';
    end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the insert of hermes did not reach the rule under test: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-05r: the upload of hermes stores nothing');

-- ===========================================================================
-- 5 - the read REQUIRES the row: the object without a compliance_documents
--     row is invisible
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare v_res text;
  begin
    v_res := tap.p3_count('a0000000-0000-4000-8000-000000000004',
      $q$select count(*) from storage.objects
          where name = 'transporters/b0000000-0000-4000-8000-000000000002/compliance/e0000000-0000-4000-8000-000000000002'$q$);
    if v_res <> 'ok:0' and not (v_res like 'err:%' and tap.p3_refused(substr(v_res, 5))) then
      raise exception 'management reads % of the object without a compliance_documents row',
                    coalesce(v_res, 'nothing');
    end if;
  end $$;
  select true;$sql$,
  'P3-05s: management does not read an object without a compliance_documents row');

select tap.is_true($sql$
  do $$
  declare v_res text;
  begin
    v_res := tap.p3_count('a0000000-0000-4000-8000-000000000001',
      $q$select count(*) from storage.objects
          where name = 'transporters/b0000000-0000-4000-8000-000000000002/compliance/e0000000-0000-4000-8000-000000000002'$q$);
    if v_res <> 'ok:0' and not (v_res like 'err:%' and tap.p3_refused(substr(v_res, 5))) then
      raise exception 'finance reads % of the object without a compliance_documents row',
                    coalesce(v_res, 'nothing');
    end if;
  end $$;
  select true;$sql$,
  'P3-05t: finance does not read an object without a compliance_documents row');

-- ===========================================================================
-- 6 - the WRONG ROLE may not insert
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare v_err text; v_n bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000001', $q$
      insert into storage.objects (bucket_id, name, owner)
      values ('onboarding-documents',
              'transporters/b0000000-0000-4000-8000-000000000001/compliance/d0000000-0000-4000-8000-000000000201',
              'a0000000-0000-4000-8000-000000000001'::uuid)$q$);
    select count(*) into v_n from storage.objects
     where name = 'transporters/b0000000-0000-4000-8000-000000000001/compliance/d0000000-0000-4000-8000-000000000201';
    if v_n <> 0 then
      raise exception 'finance stored an object although it may not';
    end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the insert of finance did not reach the rule under test: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-05u: the upload of finance stores nothing');

select tap.is_true($sql$
  do $$
  declare v_err text; v_n bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000003', $q$
      insert into storage.objects (bucket_id, name, owner)
      values ('onboarding-documents',
              'transporters/b0000000-0000-4000-8000-000000000001/compliance/d0000000-0000-4000-8000-000000000202',
              'a0000000-0000-4000-8000-000000000003'::uuid)$q$);
    select count(*) into v_n from storage.objects
     where name = 'transporters/b0000000-0000-4000-8000-000000000001/compliance/d0000000-0000-4000-8000-000000000202';
    if v_n <> 0 then
      raise exception 'operations stored an object although it may not';
    end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the insert of operations did not reach the rule under test: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-05v: the upload of operations stores nothing');

select tap.is_true($sql$
  do $$
  declare v_err text; v_n bigint;
  begin
    v_err := tap.p3_run(NULL::uuid, $q$
      insert into storage.objects (bucket_id, name, owner)
      values ('onboarding-documents',
              'transporters/b0000000-0000-4000-8000-000000000001/compliance/d0000000-0000-4000-8000-000000000203',
              'a0000000-0000-4000-8000-000000000001'::uuid)$q$);
    select count(*) into v_n from storage.objects
     where name = 'transporters/b0000000-0000-4000-8000-000000000001/compliance/d0000000-0000-4000-8000-000000000203';
    if v_n <> 0 then
      raise exception 'anon stored an object although it may not';
    end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the insert of anon did not reach the rule under test: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-05w: the upload of anon stores nothing');

select tap.is_true($sql$
  do $$
  declare v_err text; v_n bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000009', $q$
      insert into storage.objects (bucket_id, name, owner)
      values ('onboarding-documents',
              'transporters/b0000000-0000-4000-8000-000000000001/compliance/d0000000-0000-4000-8000-000000000204',
              'a0000000-0000-4000-8000-000000000009'::uuid)$q$);
    select count(*) into v_n from storage.objects
     where name = 'transporters/b0000000-0000-4000-8000-000000000001/compliance/d0000000-0000-4000-8000-000000000204';
    if v_n <> 0 then
      raise exception 'a user without an app_users row stored an object although it may not';
    end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the insert of the user without an app_users row did not reach the rule under test: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-05x: the upload of a user without an app_users row stores nothing');

-- ===========================================================================
-- 7 - the WRONG TRANSPORTER
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare v_err text; v_n bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002', $q$
      insert into storage.objects (bucket_id, name, owner)
      values ('onboarding-documents',
              'transporters/c0000000-0000-4000-8000-000000000001/compliance/d0000000-0000-4000-8000-000000000101',
              'a0000000-0000-4000-8000-000000000002'::uuid)$q$);
    select count(*) into v_n from storage.objects
     where name = 'transporters/c0000000-0000-4000-8000-000000000001/compliance/d0000000-0000-4000-8000-000000000101';
    if v_n <> 0 then
      raise exception 'an object was stored in the folder of a transporter that does not exist';
    end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the insert did not reach the rule under test: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-05y: the upload in the folder of a transporter that does not exist stores nothing');

select tap.is_true($sql$
  do $$
  declare v_err text; v_n bigint;
  begin
    -- the file name points to the compliance_documents row of the transporter
    -- A, the folder of the object names the transporter B
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002', $q$
      insert into storage.objects (bucket_id, name, owner)
      values ('onboarding-documents',
              'transporters/b0000000-0000-4000-8000-000000000002/compliance/d0000000-0000-4000-8000-000000000102',
              'a0000000-0000-4000-8000-000000000002'::uuid)$q$);
    select count(*) into v_n from storage.objects
     where name = 'transporters/b0000000-0000-4000-8000-000000000002/compliance/d0000000-0000-4000-8000-000000000102';
    if v_n <> 0 then
      raise exception 'an object was stored in the folder of another transporter';
    end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the insert did not reach the rule under test: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-05z: the upload in the folder of another transporter stores nothing');

-- ===========================================================================
-- 8 - the WRONG FOLDER
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare v_err text; v_n bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002', $q$
      insert into storage.objects (bucket_id, name, owner)
      values ('onboarding-documents',
              'transporters/b0000000-0000-4000-8000-000000000001/documents/d0000000-0000-4000-8000-000000000103',
              'a0000000-0000-4000-8000-000000000002'::uuid)$q$);
    select count(*) into v_n from storage.objects
     where name = 'transporters/b0000000-0000-4000-8000-000000000001/documents/d0000000-0000-4000-8000-000000000103';
    if v_n <> 0 then
      raise exception 'an object was stored in the folder documents';
    end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the insert did not reach the rule under test: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-05aa: the upload in the folder documents stores nothing');

select tap.is_true($sql$
  do $$
  declare v_err text; v_n bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002', $q$
      insert into storage.objects (bucket_id, name, owner)
      values ('onboarding-documents',
              'b0000000-0000-4000-8000-000000000001/compliance/d0000000-0000-4000-8000-000000000104',
              'a0000000-0000-4000-8000-000000000002'::uuid)$q$);
    select count(*) into v_n from storage.objects
     where name = 'b0000000-0000-4000-8000-000000000001/compliance/d0000000-0000-4000-8000-000000000104';
    if v_n <> 0 then
      raise exception 'an object was stored without the folder transporters';
    end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the insert did not reach the rule under test: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-05ab: the upload without the folder transporters stores nothing');

select tap.is_true($sql$
  do $$
  declare v_err text; v_n bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002', $q$
      insert into storage.objects (bucket_id, name, owner)
      values ('onboarding-documents',
              'transporters/b0000000-0000-4000-8000-000000000001/compliance/extra/d0000000-0000-4000-8000-000000000105',
              'a0000000-0000-4000-8000-000000000002'::uuid)$q$);
    select count(*) into v_n from storage.objects
     where name = 'transporters/b0000000-0000-4000-8000-000000000001/compliance/extra/d0000000-0000-4000-8000-000000000105';
    if v_n <> 0 then
      raise exception 'an object was stored with an extra folder level';
    end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the insert did not reach the rule under test: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-05ac: the upload with an extra folder level stores nothing');

-- ===========================================================================
-- 9 - the WRONG FILE NAME
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare v_err text; v_n bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002', $q$
      insert into storage.objects (bucket_id, name, owner)
      values ('onboarding-documents',
              'transporters/b0000000-0000-4000-8000-000000000001/compliance/not-a-uuid',
              'a0000000-0000-4000-8000-000000000002'::uuid)$q$);
    select count(*) into v_n from storage.objects
     where name = 'transporters/b0000000-0000-4000-8000-000000000001/compliance/not-a-uuid';
    if v_n <> 0 then
      raise exception 'an object was stored with a file name that is not a uuid';
    end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the insert did not reach the rule under test: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-05ad: the upload with a file name that is not a uuid stores nothing');

select tap.is_true($sql$
  do $$
  declare v_err text; v_n bigint;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002', $q$
      insert into storage.objects (bucket_id, name, owner)
      values ('onboarding-documents',
              'transporters/b0000000-0000-4000-8000-000000000001/compliance/d0000000-0000-4000-8000-000000000106.pdf',
              'a0000000-0000-4000-8000-000000000002'::uuid)$q$);
    select count(*) into v_n from storage.objects
     where name = 'transporters/b0000000-0000-4000-8000-000000000001/compliance/d0000000-0000-4000-8000-000000000106.pdf';
    if v_n <> 0 then
      raise exception 'an object was stored with a file name that is a uuid with an extension';
    end if;
    if v_err is not null and not tap.p3_refused(v_err) then
      raise exception 'the insert did not reach the rule under test: %', v_err;
    end if;
  end $$;
  select true;$sql$,
  'P3-05ae: the upload with a uuid file name with an extension stores nothing');

-- ===========================================================================
-- 10 - the SPOOFED METADATA buys nothing
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare v_res text;
  begin
    v_res := tap.p3_count('a0000000-0000-4000-8000-000000000004',
      $q$select count(*) from storage.objects
          where name = 'transporters/b0000000-0000-4000-8000-000000000001/compliance/e0000000-0000-4000-8000-000000000005'$q$);
    if v_res <> 'ok:0' and not (v_res like 'err:%' and tap.p3_refused(substr(v_res, 5))) then
      raise exception 'management reads % of the object with the spoofed original_filename',
                    coalesce(v_res, 'nothing');
    end if;
  end $$;
  select true;$sql$,
  'P3-05af: the spoofed original_filename gives management no read');

select tap.is_true($sql$
  do $$
  declare v_res text;
  begin
    v_res := tap.p3_count('a0000000-0000-4000-8000-000000000001',
      $q$select count(*) from storage.objects
          where name = 'transporters/b0000000-0000-4000-8000-000000000001/compliance/e0000000-0000-4000-8000-000000000005'$q$);
    if v_res <> 'ok:0' and not (v_res like 'err:%' and tap.p3_refused(substr(v_res, 5))) then
      raise exception 'finance reads % of the object with the spoofed original_filename',
                    coalesce(v_res, 'nothing');
    end if;
  end $$;
  select true;$sql$,
  'P3-05ag: the spoofed original_filename gives finance no read');

-- ===========================================================================
-- 11 - NO UPDATE and NO DELETE of an object, for ANY role
--
-- The PERMISSIVE policies are counted here: a permissive UPDATE policy would
-- let the roles change an object, so there must be none.  The RESTRICTIVE
-- policies of 20261204110000_ui6_storage_restrictive.sql are the guard of the
-- hosted project (the door is closed at the RLS layer, see the migration) and
-- they are counted by tests/32_ui6_storage_restrictive.sql.
-- ===========================================================================
select tap.is_count($sql$
  select count(*) from pg_policies
   where schemaname = 'storage' and tablename = 'objects'
     and permissive = 'PERMISSIVE' and cmd = 'UPDATE';$sql$,
  0,
  'P3-05ah: there is no PERMISSIVE UPDATE policy on storage.objects');

select tap.is_count($sql$
  select count(*) from pg_policies
   where schemaname = 'storage' and tablename = 'objects'
     and permissive = 'PERMISSIVE' and cmd = 'DELETE';$sql$,
  0,
  'P3-05ai: there is no PERMISSIVE DELETE policy on storage.objects');

select tap.is_count($sql$
  select count(*) from information_schema.role_table_grants
   where table_schema = 'storage'
     and table_name = 'objects'
     and grantee in ('anon', 'authenticated', 'PUBLIC')
     and privilege_type in ('UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER');$sql$,
  0,
  'P3-05aj: no application role carries a write privilege on storage.objects');

select tap.is_true($sql$
  do $$
  declare v_n bigint;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000004', $q$
      update storage.objects
         set metadata = '{"mimetype": "text/plain", "original_filename": "Tampered.pdf"}'::jsonb,
             updated_at = now()
       where id = 'e0000000-0000-4000-8000-000000000003'::uuid$q$);
    select count(*) into v_n from storage.objects
     where id = 'e0000000-0000-4000-8000-000000000003'::uuid
       and metadata = '{"mimetype": "application/pdf", "original_filename": "Test Immutable.pdf"}'::jsonb;
    if v_n <> 1 then
      raise exception 'management changed the stored object';
    end if;
  end $$;
  select true;$sql$,
  'P3-05ak: the UPDATE of management leaves the stored object unchanged');

select tap.is_true($sql$
  do $$
  declare v_n bigint;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000004', $q$
      delete from storage.objects
       where id = 'e0000000-0000-4000-8000-000000000003'::uuid$q$);
    select count(*) into v_n from storage.objects
     where id = 'e0000000-0000-4000-8000-000000000003'::uuid
       and metadata = '{"mimetype": "application/pdf", "original_filename": "Test Immutable.pdf"}'::jsonb;
    if v_n <> 1 then
      raise exception 'management deleted the stored object';
    end if;
  end $$;
  select true;$sql$,
  'P3-05al: the DELETE of management leaves the stored object unchanged');

-- ===========================================================================
-- P3-05am: NO role of the application may UPDATE an onboarding object
--
-- The immutability of the onboarding object for the APPLICATION is a matter
-- of GRANTS and POLICIES: `authenticated` carries NO UPDATE grant and NO
-- DELETE grant on storage.objects and there is NO UPDATE policy and NO DELETE
-- policy on the table - so no role of the application can change or remove an
-- object.
--
-- WHY THERE IS NO TRIGGER ON storage.objects: on a real Supabase project that
-- table belongs to the PLATFORM, and the Storage server itself updates and
-- deletes the objects through its own roles - the controlled cleanup of the
-- orphans of the bucket, the move of an object, the bookkeeping of the
-- metadata (the risk that Kimi noted in the plan of PR3).  A trigger that
-- refuses EVERY role would break the uploads and the cleanup of the platform.
--
-- The consequence is deliberate: the roles of the platform THEMSELVES may
-- still update and delete an object of the bucket.  What this assertion proves
-- is the rule of the APPLICATION: nobody of the office changes an object.
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_uids  uuid[] := array[
      'a0000000-0000-4000-8000-000000000001'::uuid,   -- finance
      'a0000000-0000-4000-8000-000000000002'::uuid,   -- administration
      'a0000000-0000-4000-8000-000000000003'::uuid,   -- operations
      'a0000000-0000-4000-8000-000000000004'::uuid,   -- management
      'a0000000-0000-4000-8000-000000000006'::uuid,   -- hermes
      null::uuid];                                     -- anon
    v_names text[] := array['finance','administration','operations','management','hermes','anon'];
    v_n     bigint;
    i       int;
  begin
    for i in 1 .. 6 loop
      perform tap.p3_run(v_uids[i], $q$
        update storage.objects
           set metadata = '{"mimetype": "text/plain", "original_filename": "Tampered.pdf"}'::jsonb,
               updated_at = now()
         where id = 'e0000000-0000-4000-8000-000000000003'::uuid$q$);

      select count(*) into v_n from storage.objects
       where id = 'e0000000-0000-4000-8000-000000000003'::uuid
         and metadata = '{"mimetype": "application/pdf", "original_filename": "Test Immutable.pdf"}'::jsonb;
      if v_n <> 1 then
        raise exception 'the role % changed the stored object', v_names[i];
      end if;
    end loop;
  end $$;
  select true;$sql$,
  'P3-05am: no role of the application may UPDATE an onboarding object (the stored object is unchanged)');

-- ===========================================================================
-- P3-05an: NO role of the application may DELETE an onboarding object
--
-- The same rule as P3-05am, for the DELETE: there is no DELETE grant for
-- authenticated and no DELETE policy on storage.objects - a correction is a
-- NEW object and a NEW compliance_documents row.
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_uids  uuid[] := array[
      'a0000000-0000-4000-8000-000000000001'::uuid,   -- finance
      'a0000000-0000-4000-8000-000000000002'::uuid,   -- administration
      'a0000000-0000-4000-8000-000000000003'::uuid,   -- operations
      'a0000000-0000-4000-8000-000000000004'::uuid,   -- management
      'a0000000-0000-4000-8000-000000000006'::uuid,   -- hermes
      null::uuid];                                     -- anon
    v_names text[] := array['finance','administration','operations','management','hermes','anon'];
    v_n     bigint;
    i       int;
  begin
    for i in 1 .. 6 loop
      perform tap.p3_run(v_uids[i], $q$
        delete from storage.objects
         where id = 'e0000000-0000-4000-8000-000000000003'::uuid$q$);

      select count(*) into v_n from storage.objects
       where id = 'e0000000-0000-4000-8000-000000000003'::uuid
         and metadata = '{"mimetype": "application/pdf", "original_filename": "Test Immutable.pdf"}'::jsonb;
      if v_n <> 1 then
        raise exception 'the role % deleted the stored object', v_names[i];
      end if;
    end loop;
  end $$;
  select true;$sql$,
  'P3-05an: no role of the application may DELETE an onboarding object (the stored object is unchanged)');

-- ===========================================================================
-- 12 - anon, the customer and the transporter get nothing
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare v_res text;
  begin
    v_res := tap.p3_count(NULL::uuid, $q$select count(*) from storage.buckets$q$);
    if v_res <> 'ok:0' and not (v_res like 'err:%' and tap.p3_refused(substr(v_res, 5))) then
      raise exception 'anon sees % of the buckets', coalesce(v_res, 'nothing');
    end if;
  end $$;
  select true;$sql$,
  'P3-05ao: anon sees no bucket');

select tap.is_true($sql$
  do $$
  declare v_res text;
  begin
    v_res := tap.p3_count('a0000000-0000-4000-8000-000000000007',
      $q$select count(*) from storage.buckets$q$);
    if v_res <> 'ok:0' and not (v_res like 'err:%' and tap.p3_refused(substr(v_res, 5))) then
      raise exception 'the customer sees % of the buckets', coalesce(v_res, 'nothing');
    end if;
  end $$;
  select true;$sql$,
  'P3-05ap: the customer sees no bucket');

select tap.is_true($sql$
  do $$
  declare v_res text;
  begin
    v_res := tap.p3_count('a0000000-0000-4000-8000-000000000008',
      $q$select count(*) from storage.buckets$q$);
    if v_res <> 'ok:0' and not (v_res like 'err:%' and tap.p3_refused(substr(v_res, 5))) then
      raise exception 'the transporter sees % of the buckets', coalesce(v_res, 'nothing');
    end if;
  end $$;
  select true;$sql$,
  'P3-05aq: the transporter sees no bucket');

select tap.is_true($sql$
  do $$
  declare v_res text;
  begin
    v_res := tap.p3_count('a0000000-0000-4000-8000-000000000007',
      $q$select count(*) from storage.objects$q$);
    if v_res <> 'ok:0' and not (v_res like 'err:%' and tap.p3_refused(substr(v_res, 5))) then
      raise exception 'the customer sees % of the objects', coalesce(v_res, 'nothing');
    end if;
  end $$;
  select true;$sql$,
  'P3-05ar: the customer sees no object');

select tap.is_true($sql$
  do $$
  declare v_res text;
  begin
    v_res := tap.p3_count('a0000000-0000-4000-8000-000000000008',
      $q$select count(*) from storage.objects$q$);
    if v_res <> 'ok:0' and not (v_res like 'err:%' and tap.p3_refused(substr(v_res, 5))) then
      raise exception 'the transporter sees % of the objects', coalesce(v_res, 'nothing');
    end if;
  end $$;
  select true;$sql$,
  'P3-05as: the transporter sees no object');

select tap.is_true($sql$
  do $$
  declare v_res text;
  begin
    v_res := tap.p3_count(NULL::uuid, $q$select count(*) from storage.objects$q$);
    if v_res <> 'ok:0' and not (v_res like 'err:%' and tap.p3_refused(substr(v_res, 5))) then
      raise exception 'anon sees % of the objects', coalesce(v_res, 'nothing');
    end if;
  end $$;
  select true;$sql$,
  'P3-05at: anon sees no object');

-- ===========================================================================
-- 13 - the positive control: a correction is a NEW object and a NEW row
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
    values ('d0000000-0000-4000-8000-000000000003'::uuid,
            'b0000000-0000-4000-8000-000000000001'::uuid,
            'licence',
            'onboarding-documents',
            'transporters/b0000000-0000-4000-8000-000000000001/compliance/d0000000-0000-4000-8000-000000000003',
            'Test Licence.pdf',
            'a0000000-0000-4000-8000-000000000002'::uuid,
            'a0000000-0000-4000-8000-000000000002'::uuid)$q$);

  if v_err is not null then
    perform tap.p3_run(v_admin, $q$
      insert into storage.objects (bucket_id, name, owner, metadata)
      values ('onboarding-documents',
              'transporters/b0000000-0000-4000-8000-000000000001/compliance/d0000000-0000-4000-8000-000000000003',
              'a0000000-0000-4000-8000-000000000002'::uuid,
              '{"mimetype": "application/pdf", "original_filename": "Test Licence.pdf"}'::jsonb)$q$);
    perform tap.p3_run(v_admin, $q$
      insert into public.compliance_documents
        (id, transporter_id, document_type, bucket_id, object_name,
         original_filename, uploaded_by, created_by)
      values ('d0000000-0000-4000-8000-000000000003'::uuid,
              'b0000000-0000-4000-8000-000000000001'::uuid,
              'licence',
              'onboarding-documents',
              'transporters/b0000000-0000-4000-8000-000000000001/compliance/d0000000-0000-4000-8000-000000000003',
              'Test Licence.pdf',
              'a0000000-0000-4000-8000-000000000002'::uuid,
              'a0000000-0000-4000-8000-000000000002'::uuid)$q$);
  else
    perform tap.p3_run(v_admin, $q$
      insert into storage.objects (bucket_id, name, owner, metadata)
      values ('onboarding-documents',
              'transporters/b0000000-0000-4000-8000-000000000001/compliance/d0000000-0000-4000-8000-000000000003',
              'a0000000-0000-4000-8000-000000000002'::uuid,
              '{"mimetype": "application/pdf", "original_filename": "Test Licence.pdf"}'::jsonb)$q$);
  end if;
end
$$;

select tap.is_count($sql$
  select count(*) from storage.objects
   where bucket_id = 'onboarding-documents'
     and name = 'transporters/b0000000-0000-4000-8000-000000000001/compliance/d0000000-0000-4000-8000-000000000003'
     and owner = 'a0000000-0000-4000-8000-000000000002'::uuid;$sql$,
  1,
  'P3-05au: the replacement object is stored next to the first one');

select tap.is_count($sql$
  select count(*) from storage.objects
   where bucket_id = 'onboarding-documents'
     and name = 'transporters/b0000000-0000-4000-8000-000000000001/compliance/d0000000-0000-4000-8000-000000000001'
     and owner = 'a0000000-0000-4000-8000-000000000002'::uuid
     and metadata = '{"mimetype": "application/pdf", "original_filename": "Test Licence.pdf"}'::jsonb;$sql$,
  1,
  'P3-05av: the first object is untouched by the replacement');

-- ===========================================================================
-- 14 - the audit trail of the compliance_documents
-- ===========================================================================
select tap.is_true($sql$
  select exists (
    select 1 from public.audit_log
     where table_name = 'compliance_documents'
       and upper(action) = 'INSERT'
       and actor = 'a0000000-0000-4000-8000-000000000002'::uuid
       and lower(actor_role) = 'administration'
       and record_id = 'd0000000-0000-4000-8000-000000000001');$sql$,
  'P3-05aw: the insert of the compliance_documents row wrote an audit_log row');

rollback;
