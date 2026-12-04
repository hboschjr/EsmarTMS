-- ===========================================================================
-- 20261204110000_ui6_storage_restrictive.sql - THE RESTRICTIVE POLICIES THAT
-- REFUSE THE UPDATE AND THE DELETE OF AN ONBOARDING OBJECT
-- ===========================================================================
--
-- THE MIGRATION IS TRANSACTIONAL: it begins and it commits - a failure in
-- the middle leaves the database exactly as it was.
--
-- THE ROOT CAUSE THAT THIS MIGRATION FIXES
--
--   The rule of PR3 is that NOBODY of the application may UPDATE or DELETE
--   an onboarding object - a correction is a NEW object and a NEW
--   compliance_documents row.  That rule was made of TWO halves: the GRANTS
--   (no UPDATE grant, no DELETE grant on storage.objects for anon and for
--   authenticated) and the POLICIES (no UPDATE policy, no DELETE policy).
--
--   On the HOSTED Supabase project the second half of the rule does not
--   hold, and the first half does not hold either:
--
--   * the table storage.objects belongs to supabase_storage_admin, the owner
--     of the table, and that owner hands the DELETE and the UPDATE to anon
--     and to authenticated - so the roles carry the write privileges on the
--     table of the platform, and postgres can NOT revoke them: a revoke of
--     the owner can not take the privileges of the owner away;
--   * the revoke block of 20261122100200_onboarding_storage.sql therefore
--     has NO effect on the hosted project: re-running it leaves the roles
--     with the DELETE and the UPDATE;
--   * and RLS alone can not close the door either: a PERMISSIVE policy that
--     is added later (by the platform, by a dashboard click, by the next
--     migration of this repository) lets everybody delete and update
--     everything of the bucket again.
--
-- WHAT THIS MIGRATION BRINGS
--
--   TWO RESTRICTIVE policies on storage.objects:
--
--     onboarding_objects_no_delete  FOR DELETE TO anon, authenticated
--                                    USING (false)
--     onboarding_objects_no_update  FOR UPDATE TO anon, authenticated
--                                    USING (false) WITH CHECK (false)
--
--   A RESTRICTIVE policy is ANDed with the permissive ones: the permissive
--   policies have to let the row through AND the restrictive policies have to
--   let it through as well.  So an update or a delete by anon or by
--   authenticated is refused even if a permissive policy is added later.
--   The door is closed at the RLS layer, which is the layer that the hosted
--   project can not take away from the roles.
--
-- WHY THE ROLES OF THE PLATFORM ARE NOT BLOCKED
--
--   The two policies NAME only anon and authenticated.  The roles of the
--   platform - service_role and supabase_storage_admin - are NOT named by
--   them, so a restrictive policy never stands in their way.  And the owner
--   of the table bypasses the RLS of the table unless the RLS is FORCED
--   (it is not), so the bookkeeping of the Storage server itself - the
--   cleanup of the orphans, the move of an object, the update of the
--   metadata - still works.  There is NO trigger in this migration on
--   purpose: a trigger that refuses every role would break the uploads and
--   the controlled cleanup of the platform.
--
-- WHAT THIS MIGRATION DOES NOT BRING
--
--   * no GRANT change and no REVOKE: the privileges of the roles are not
--     touched here (the revoke of 20261122100200 stays as it is);
--   * no change of the policies that are already there: the SELECT and the
--     INSERT of the onboarding objects keep their names and their bodies;
--   * no trigger and no bucket change;
--   * no claim about the roles of the platform - they are not named by the
--     policies and they are not asserted by the tests.
--
-- Decision: Herman, the 4th of December 2026, 10:25 SAST.
-- ===========================================================================
begin;

-- ===========================================================================
-- 1 - NOBODY OF THE APPLICATION DELETES AN ONBOARDING OBJECT
--
-- The qual is 'false': the DELETE of anon and of authenticated touches no
-- row at all, whatever the permissive policies say.
-- ===========================================================================
create policy onboarding_objects_no_delete on storage.objects
  as restrictive for delete to anon, authenticated
  using (false);

-- ===========================================================================
-- 2 - NOBODY OF THE APPLICATION UPDATES AN ONBOARDING OBJECT
--
-- The qual is 'false' (the row that is updated has to be visible) AND the
-- with_check is 'false' (the row that is written has to pass the check).
-- ===========================================================================
create policy onboarding_objects_no_update on storage.objects
  as restrictive for update to anon, authenticated
  using (false) with check (false);

commit;
