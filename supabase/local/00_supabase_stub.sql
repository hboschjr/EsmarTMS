-- supabase/local/00_supabase_stub.sql
--
-- LOCAL ONLY imitation of Supabase. NEVER deployed to a real Supabase project.
--
-- There is no Docker and no Supabase CLI in this environment, so we imitate the
-- small part of Supabase that the PR1 rules depend on:
--
--   * the cluster wide roles  anon / authenticated / service_role
--   * the schema `auth` with the table `auth.users`
--   * the functions `auth.uid()` and `auth.jwt()`
--
-- The real migrations (supabase/migrations/*.sql) must also be valid on a real
-- Supabase project, so they must NEVER create anything inside `auth` and must
-- never rely on this stub. They only use `auth.uid()` / `auth.users`.

-- ---------------------------------------------------------------------------
-- Roles (cluster wide - create only when missing)
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'create role anon nologin';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'create role authenticated nologin';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'create role service_role nologin bypassrls';
  end if;
end
$$;

do $$
begin
  -- `authenticated` is NOT a member of `anon`: a real Supabase project does
  -- not do that, and the membership makes every privilege of anon a privilege
  -- of authenticated - a test that proves "anon has nothing" would prove
  -- nothing about the grants of authenticated.  The membership is revoked
  -- when it is there, because the cluster roles survive between two runs.
  if exists (select 1 from pg_auth_members m
               join pg_roles r on r.oid = m.roleid
               join pg_roles g on g.oid = m.member
              where r.rolname = 'anon' and g.rolname = 'authenticated') then
    execute 'revoke anon from authenticated';
  end if;
  if not exists (select 1 from pg_auth_members m
                   join pg_roles r on r.oid = m.roleid
                   join pg_roles g on g.oid = m.member
                  where r.rolname = 'authenticated' and g.rolname = 'service_role') then
    execute 'grant authenticated to service_role';
  end if;
  if not exists (select 1 from pg_auth_members m
                   join pg_roles r on r.oid = m.roleid
                   join pg_roles g on g.oid = m.member
                  where r.rolname = 'postgres' and g.rolname = 'service_role') then
    execute 'grant postgres to service_role';
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- auth schema
-- ---------------------------------------------------------------------------
create schema if not exists auth;

create table if not exists auth.users (
  id                 uuid primary key,
  email              text,
  raw_user_meta_data jsonb default '{}'::jsonb
);

-- ---------------------------------------------------------------------------
-- auth.uid() / auth.jwt()  (same behaviour as on real Supabase)
-- ---------------------------------------------------------------------------
create or replace function auth.uid() returns uuid
language sql
stable
as $$
  select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid;
$$;

create or replace function auth.jwt() returns jsonb
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claims', true), '')::jsonb;
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
grant execute on function auth.jwt() to anon, authenticated;
grant usage on schema public to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Default privileges - the WORST CASE, like stock Supabase
--
-- A stock Supabase project grants ALL on every new table, sequence and
-- function of the schema public to anon and to authenticated ("auto-grant API
-- access to new tables").  The local stub imitates exactly that, so the
-- migrations are forced to REVOKE those privileges again and to grant only
-- what the application really needs - see the addendum (Dennis 18:12).
--
-- ALTER DEFAULT PRIVILEGES only applies to the objects that are created
-- LATER by the same role, and the migrations are applied as postgres, so this
-- really hits the tables, sequences and functions of the migrations.
-- ---------------------------------------------------------------------------
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on sequences to anon, authenticated;
alter default privileges in schema public grant all on functions to anon, authenticated;
