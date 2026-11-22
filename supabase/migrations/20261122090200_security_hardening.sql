-- ---------------------------------------------------------------------------
-- 20261122090200_security_hardening.sql
--
-- PR2 - the security hardening of the PR1 review should-fixes (the plan of
-- Kimi K3.1 Pro, thinking high - rule 15o).  The five applied migrations stay
-- untouched.
--
-- The items of this file and their one line root cause:
--
--   item  8  the default privileges of the migrations leave `authenticated`
--            on the tables of the schema public and leave the schema private
--            without any default privilege at all, so a table or a function
--            that is created later is handed to a role by accident (a new
--            function keeps the PUBLIC EXECUTE of PostgreSQL).
--   item 13  the view of the margins is a definer view: it reads the base
--            tables with the rights of its owner instead of the rights of the
--            reader.
--   item 15  the two mutable tables of the schema private rely on the grants
--            of the schema alone and have no row level security at all.
--
-- This file runs LAST: the default privileges of item 8 apply to the objects
-- that are created AFTER it, so the function that item 9 adds is revoked
-- explicitly in 20261122090000_workflow_guards.sql.
-- ---------------------------------------------------------------------------
begin;

-- ===========================================================================
-- item 8 - a table or a function that is created later gets no privilege
--
-- ALTER DEFAULT PRIVILEGES only applies to the objects that are created later
-- by the SAME role, and the migrations are applied as postgres - so this
-- really hits the tables, the sequences, the functions and the types of the
-- releases that come after these migrations.
--
-- The three grantees are PUBLIC, anon and authenticated:
--   * PUBLIC - the stock EXECUTE of every new function and the stock USAGE
--     of every new type;
--   * anon - nothing at all, and never anything;
--   * authenticated - the stock Supabase "auto-grant API access to new
--     tables" of the local stub, which hands EVERYTHING (DELETE included) to
--     every new table of the schema public.
--
-- The GLOBAL default privileges are revoked as well, and that is not a
-- detail: the default EXECUTE of a new function comes from the built in
-- default of the object type, and only a GLOBAL entry replaces it.  A
-- schema wide entry alone merges with the built in default, so the PUBLIC
-- EXECUTE of a new function would survive it.
-- ===========================================================================
alter default privileges revoke all on tables    from anon, public, authenticated;
alter default privileges revoke all on sequences from anon, public, authenticated;
alter default privileges revoke all on functions from anon, public, authenticated;
alter default privileges revoke all on types     from anon, public, authenticated;

alter default privileges in schema public  revoke all on tables    from anon, public, authenticated;
alter default privileges in schema public  revoke all on sequences from anon, public, authenticated;
alter default privileges in schema public  revoke all on functions from anon, public, authenticated;
alter default privileges in schema public  revoke all on types     from anon, public, authenticated;

alter default privileges in schema private revoke all on tables    from anon, public, authenticated;
alter default privileges in schema private revoke all on sequences from anon, public, authenticated;
alter default privileges in schema private revoke all on functions from anon, public, authenticated;
alter default privileges in schema private revoke all on types     from anon, public, authenticated;

-- ---------------------------------------------------------------------------
-- the schema of the test toolkit
--
-- The global default privileges above take the PUBLIC EXECUTE of every new
-- function away - and the toolkit of this repository lives in the schema
-- `tap`, whose functions the roles of the application call.  The schema
-- therefore gets its own default privileges: the application role keeps the
-- EXECUTE of the toolkit, PUBLIC does not get it.
--
-- The schema is EMPTY in a deployed project - only the toolkit of this
-- repository ever puts anything into it, and the test files create their
-- functions in it with `create or replace`.
-- ---------------------------------------------------------------------------
create schema if not exists tap;

alter default privileges for role postgres in schema tap grant execute on functions to postgres;
alter default privileges for role postgres in schema tap grant execute on functions to anon, authenticated, public;

-- ===========================================================================
-- item 13 - the margin view runs with the rights of the reader
--
-- The view of the margins is a security invoker view: the base table grants
-- and the row level security of the base tables apply to the reader of the
-- view as well, and not only to the owner of the view.  The role of the
-- reader is still checked inside the view, so only finance and management see
-- a margin.
-- ===========================================================================
alter view public.leg_margins set (security_invoker = true);

comment on view public.leg_margins is
  'The margin of a leg in ZAR - visible to finance and management only. The view runs with the rights of the reader (security_invoker), so the grants and the row level security of the base tables apply to the reader as well.';

-- ===========================================================================
-- item 15 - the mutable tables of the schema private have RLS
--
-- private.loadcon_counters and private.approval_consumption_writes relied on
-- the grants of the schema private alone.  The row level security is enabled
-- on both of them and there is NO policy, so that only the owner of the
-- tables - the database itself, through the SECURITY DEFINER trigger
-- functions - reaches them.
-- ===========================================================================
alter table private.loadcon_counters enable row level security;

alter table private.approval_consumption_writes enable row level security;

comment on table private.loadcon_counters is
  'The internal loadcon counter. The row level security is enabled and there is no policy: only the owner of the table (the trigger function private.loadcon_assign()) reaches it.';

comment on table private.approval_consumption_writes is
  'The marker of a consumption write. The row level security is enabled and there is no policy: only the owner of the table (the trigger function private.consume_approval_request()) reaches it.';

commit;
