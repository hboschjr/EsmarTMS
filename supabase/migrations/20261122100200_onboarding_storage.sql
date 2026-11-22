-- ---------------------------------------------------------------------------
-- 20261122100200_onboarding_storage.sql
--
-- PR3 - the Storage rules of the onboarding documents.
--
-- The items of this file:
--   * the bucket 'onboarding-documents' - PRIVATE (public = false);
--   * the policies on storage.objects: the READ of the four office roles
--     (finance, administration, operations, management - hermes gets NOTHING,
--     D1) and the READ REQUIRES the matching compliance_documents row, the
--     row is the evidence that the object belongs to the onboarding set;
--   * the UPLOAD of administration and management only, with the exact
--     folder shape 'transporters/<transporter_uuid>/compliance/<document_uuid>'
--     and with a transporter that exists;
--   * NOBODY of the application may UPDATE or DELETE an object - a correction
--     is a NEW object and a NEW compliance_documents row.  The rule is made
--     of the GRANTS and of the POLICIES (no UPDATE grant, no DELETE grant, no
--     UPDATE policy, no DELETE policy) and NOT of a trigger: storage.objects
--     belongs to the platform, which updates and deletes the objects through
--     its own roles (the controlled cleanup of the orphans - the risk that
--     Kimi noted in the plan of PR3);
--   * the privileges of the platform in their WORST CASE are taken away
--     again: anon and PUBLIC carry nothing at all on the storage tables and
--     no usage on the schema storage, and no application role carries a
--     write privilege on storage.objects.
--
-- Root cause / reason: the storage of the onboarding documents is NOT
-- controlled at all - there is no bucket, there is no policy on
-- storage.objects and the platform hands the storage tables to anon and to
-- authenticated with EVERY privilege, so every role may read and change
-- every object of every bucket.
--
-- THIS MIGRATION DOES NOT TOUCH THE PLATFORM:
--   * it does NOT create the schema storage and it does NOT create the
--     helpers of the platform (storage.foldername, storage.filename) - the
--     platform owns them;
--   * it writes the bucket row and the policies and it takes the privileges
--     away again.
-- ---------------------------------------------------------------------------
begin;

-- ---------------------------------------------------------------------------
-- 1 - the bucket of the onboarding documents (PRIVATE)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('onboarding-documents', 'onboarding-documents', false)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- 2 - the privileges of the platform in their WORST CASE are taken away
--
-- A stock Supabase project hands the storage tables to anon and to
-- authenticated with EVERY privilege: the migration has to take that access
-- away again and to grant only what the application needs.
-- ---------------------------------------------------------------------------
revoke all on storage.buckets from anon;
revoke all on storage.buckets from PUBLIC;
revoke all on storage.objects from anon;
revoke all on storage.objects from PUBLIC;

revoke all on storage.buckets from authenticated;
revoke all on storage.objects from authenticated;

revoke usage on schema storage from anon;
revoke usage on schema storage from PUBLIC;
grant usage on schema storage to authenticated;

-- the office reads the objects and the office uploads them - nothing else
grant select, insert on storage.objects to authenticated;
grant select on storage.buckets to authenticated;

-- ---------------------------------------------------------------------------
-- 3 - the policies
--
-- the READ: the four office roles, and the read REQUIRES the matching
-- compliance_documents row - the row is the evidence that the object belongs
-- to the onboarding set.
-- ---------------------------------------------------------------------------
create policy onboarding_objects_select on storage.objects for select
  using (
    bucket_id = 'onboarding-documents'
    and private.current_app_role() in ('finance', 'administration',
                                       'operations', 'management')
    and exists (
          select 1
            from public.compliance_documents d
           where d.bucket_id   = storage.objects.bucket_id
             and d.object_name = storage.objects.name
        )
  );

-- the buckets: the four office roles read the bucket of the onboarding set
create policy onboarding_buckets_select on storage.buckets for select
  using (id = 'onboarding-documents'
         and private.current_app_role() in ('finance', 'administration',
                                            'operations', 'management'));

-- the UPLOAD: administration and management, with the exact folder shape and
-- with a transporter that exists
create policy onboarding_objects_insert on storage.objects for insert
  with check (
    bucket_id = 'onboarding-documents'
    and private.current_app_role() in ('administration', 'management')
    and name ~ '^transporters/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/compliance/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and exists (
          select 1
            from public.transporters t
           where t.id::text = split_part(split_part(storage.objects.name, '/', 2), '/', 1)
        )
    -- the row of the document is the evidence of the object: the object may
    -- only be uploaded for the transporter of the folder AND for a document
    -- of that transporter
    and exists (
          select 1
            from public.compliance_documents d
           where d.bucket_id   = storage.objects.bucket_id
             and d.object_name = storage.objects.name
             and d.transporter_id::text
                 = split_part(split_part(storage.objects.name, '/', 2), '/', 1)
        )
  );

-- there is NO update policy and NO delete policy on storage.objects: nobody
-- changes an object - a correction is a NEW object and a NEW row.

-- ---------------------------------------------------------------------------
-- 4 - the object is immutable FOR THE APPLICATION
--
-- The immutability of the onboarding objects is a matter of GRANTS and
-- POLICIES, not of a trigger:
--   * `authenticated` carries NO UPDATE grant and NO DELETE grant on
--     storage.objects (see section 2), and there is NO UPDATE policy and NO
--     DELETE policy on the table (see section 3) - so no role of the
--     application can change or remove an object;
--   * a correction is a NEW object and a NEW compliance_documents row.
--
-- WHY THERE IS NO TRIGGER on storage.objects:
--   storage.objects belongs to the PLATFORM on a real Supabase project, and
--   the Storage server itself updates and deletes objects through its own
--   roles (the controlled cleanup of the orphans of the bucket, the move of an
--   object, the bookkeeping of the metadata).  A trigger that refuses EVERY
--   role would break the uploads and the controlled cleanup of the platform -
--   the risk that Kimi noted in the plan of PR3.
--
--   The consequence is deliberate and it is the price of not touching the
--   platform: the roles of the platform THEMSELVES may still update and delete
--   an object of the bucket.  The rule of the application - nobody of the
--   office may change an object - is proved by P3-05ak to P3-05an.
-- ---------------------------------------------------------------------------

commit;
