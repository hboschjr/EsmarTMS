-- plan: 14
-- tests/09_grants_anon.sql
--
-- ADDENDUM (Dennis 18:12) - explicit grants, anon gets nothing.
--
-- The real Supabase project has "auto-grant API access to new tables" OFF and
-- "auto-enable RLS" ON, so the migrations have to grant every privilege that
-- the application needs EXPLICITLY and they have to take everything away from
-- `anon` and from PUBLIC.
--
-- Rules proved by this file:
--   * anon has NO SELECT and NO INSERT privilege on ANY table or view of the
--     schema public - proved with a catalog loop (has_table_privilege) AND
--     with a real attempt on every single table and view;
--   * anon has NO EXECUTE privilege on any function of the schema public and
--     of the schema private (Postgres gives EXECUTE on a new function to
--     PUBLIC by default - that default has to be revoked);
--   * anon has no USAGE on the schema private and no privilege on the
--     sequences of the schema public;
--   * the authenticated role has NO privilege on the internal counter table
--     private.loadcon_counters - neither in the catalog nor in practice.
--
-- House rules for this file:
--   * every statement that touches an application table runs INSIDE a helper,
--     so a missing table prints "not ok" instead of aborting the transaction;
--   * the role is switched with a DO block + perform tap.login(...), which keeps
--     the output free of extra result lines;
--   * the catalog loops are not allowed to be vacuous: every loop that proves
--     "anon has nothing" also proves that there IS something to have nothing
--     of.

begin;
\ir helpers.sql
\ir seed.sql

-- ---------------------------------------------------------------------------
-- a helper that really TRIES to read from / write to every table and view of
-- the schema public and counts the attempts that were NOT refused by the
-- permission system.
--
-- A refusal is only a refusal when it comes from the permission system:
-- "permission denied" (no grant) or "row-level security" (RLS).  Any other
-- error - a NOT NULL violation, a foreign key violation, a check violation -
-- means that the statement got PAST the permission check, so the privilege
-- was there and the attempt counts as a failure.
--
-- The function is SECURITY INVOKER on purpose: it runs with the rights of the
-- role that is logged in, so it really tries to read / write as that role.
-- ---------------------------------------------------------------------------
create or replace function tap.anon_attempts(p_kind text) returns bigint
language plpgsql
volatile
as $$
declare
  r     record;
  v_bad bigint := 0;
  v_msg text;
begin
  for r in
    select c.oid::regclass::text as rel
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relkind in ('r', 'p', 'v', 'm')
  loop
    begin
      if p_kind = 'select' then
        execute format('select count(*) from %s', r.rel);
      else
        execute format('insert into %s default values', r.rel);
      end if;
      -- the attempt went through - that is a failure
      v_bad := v_bad + 1;
    exception
      when others then
        v_msg := sqlerrm;
        if v_msg ilike '%permission denied%'
           or v_msg ilike '%row-level security%'
           or v_msg ilike '%cannot insert into view%' then
          null;                       -- refused by the permission system
        else
          v_bad := v_bad + 1;         -- refused for another reason - a failure
        end if;
    end;
  end loop;
  return v_bad;
end
$$;

-- The migration of item 8 revokes the GLOBAL default EXECUTE-to-PUBLIC for the
-- functions that are created LATER by postgres, so the function above has no
-- PUBLIC EXECUTE - the toolkit grants it to itself explicitly (see the end of
-- tests/helpers.sql).
grant execute on all functions in schema tap to anon, authenticated, public;

-- ---------------------------------------------------------------------------
-- 1. the internal counter table exists - so that the checks 12 and 13 are not
--    vacuous
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select to_regclass('private.loadcon_counters') is not null;$sql$,
  'private.loadcon_counters exists');

-- ---------------------------------------------------------------------------
-- 2. anon has no SELECT privilege on any table or view of the schema public
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select (select count(*)
            from pg_class c
            join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public'
             and c.relkind in ('r', 'p', 'v', 'm')
             and has_table_privilege('anon', c.oid, 'SELECT')) = 0
     and (select count(*)
            from pg_class c
            join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public'
             and c.relkind in ('r', 'p', 'v', 'm')) > 0;$sql$,
  'anon has no SELECT privilege on any table or view of schema public');

-- ---------------------------------------------------------------------------
-- 3. anon has no INSERT privilege on any table or view of the schema public
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select (select count(*)
            from pg_class c
            join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public'
             and c.relkind in ('r', 'p', 'v', 'm')
             and has_table_privilege('anon', c.oid, 'INSERT')) = 0
     and (select count(*)
            from pg_class c
            join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public'
             and c.relkind in ('r', 'p', 'v', 'm')) > 0;$sql$,
  'anon has no INSERT privilege on any table or view of schema public');

-- ---------------------------------------------------------------------------
-- 4. anon has no privilege at all on any table or view of the schema public
--    (no SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES or TRIGGER)
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select (select count(*)
            from pg_class c
            join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public'
             and c.relkind in ('r', 'p', 'v', 'm')
             and (has_table_privilege('anon', c.oid, 'SELECT')
               or has_table_privilege('anon', c.oid, 'INSERT')
               or has_table_privilege('anon', c.oid, 'UPDATE')
               or has_table_privilege('anon', c.oid, 'DELETE')
               or has_table_privilege('anon', c.oid, 'TRUNCATE')
               or has_table_privilege('anon', c.oid, 'REFERENCES')
               or has_table_privilege('anon', c.oid, 'TRIGGER'))) = 0
     and (select count(*)
            from pg_class c
            join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public'
             and c.relkind in ('r', 'p', 'v', 'm')) > 0;$sql$,
  'anon has no privilege at all on any table or view of schema public');

-- ---------------------------------------------------------------------------
-- 5. anon has no privilege on the sequences of the schema public
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select (select count(*)
            from pg_class c
            join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public'
             and c.relkind = 'S'
             and (has_sequence_privilege('anon', c.oid, 'USAGE')
               or has_sequence_privilege('anon', c.oid, 'SELECT')
               or has_sequence_privilege('anon', c.oid, 'UPDATE'))) = 0;$sql$,
  'anon has no privilege on any sequence of schema public');

-- ---------------------------------------------------------------------------
-- 6. the real attempt: anon cannot read a single table or view of the schema
--    public
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login_anon(); end $$;

select tap.is_count($sql$
  select tap.anon_attempts('select');$sql$,
  0,
  'anon really cannot SELECT from any table or view of schema public');

-- ---------------------------------------------------------------------------
-- 7. the real attempt: anon cannot write into a single table or view of the
--    schema public
-- ---------------------------------------------------------------------------
select tap.is_count($sql$
  select tap.anon_attempts('insert');$sql$,
  0,
  'anon really cannot INSERT into any table or view of schema public');

-- ---------------------------------------------------------------------------
-- 8. anon has no EXECUTE privilege on any function of the schema public
--
-- back to postgres first: the catalog lookups below resolve the names in the
-- schema private, and anon may not even look there.
-- ---------------------------------------------------------------------------
do $$ begin perform tap.logout(); end $$;

select tap.is_true($sql$
  select (select count(*)
            from pg_proc p
            join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public'
             and has_function_privilege('anon', p.oid, 'EXECUTE')) = 0;$sql$,
  'anon has no EXECUTE privilege on any function of schema public');

-- ---------------------------------------------------------------------------
-- 9. anon has no EXECUTE privilege on any function of the schema private
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select (select count(*)
            from pg_proc p
            join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'private'
             and has_function_privilege('anon', p.oid, 'EXECUTE')) = 0;$sql$,
  'anon has no EXECUTE privilege on any function of schema private');

-- ---------------------------------------------------------------------------
-- 10. no function of the schema public or of the schema private is executable
--     by PUBLIC - Postgres grants EXECUTE on a new function to PUBLIC by
--     default, that default has to be revoked
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select (select count(*)
            from pg_proc p
            join pg_namespace n on n.oid = p.pronamespace
            join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
              on a.privilege_type = 'EXECUTE'
           where n.nspname in ('public', 'private')
             and a.grantee = 0) = 0
     and (select count(*)
            from pg_proc p
            join pg_namespace n on n.oid = p.pronamespace
           where n.nspname in ('public', 'private')) > 0;$sql$,
  'no function of schema public or schema private is executable by PUBLIC');

-- ---------------------------------------------------------------------------
-- 11. anon has no USAGE on the schema private
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select has_schema_privilege('anon', 'private', 'USAGE') = false;$sql$,
  'anon has no USAGE privilege on schema private');

-- ---------------------------------------------------------------------------
-- 12. the authenticated role has no privilege on the internal counter table
--     private.loadcon_counters
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select (not has_table_privilege('authenticated', 'private.loadcon_counters', 'SELECT'))
     and (not has_table_privilege('authenticated', 'private.loadcon_counters', 'INSERT'))
     and (not has_table_privilege('authenticated', 'private.loadcon_counters', 'UPDATE'))
     and (not has_table_privilege('authenticated', 'private.loadcon_counters', 'DELETE'));$sql$,
  'authenticated has no privilege on private.loadcon_counters');

-- ---------------------------------------------------------------------------
-- 13. the real attempt: authenticated cannot read the counter table either
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000001'); end $$;

select tap.throws($sql$
  select count(*) from private.loadcon_counters;$sql$,
  'permission denied|row-level security',
  'authenticated really cannot read private.loadcon_counters');

-- ---------------------------------------------------------------------------
-- P2-12 (the plan of Kimi K3.1 Pro, rule 15o): authenticated is NOT a member
--         of the role anon
--
-- The LOCAL ONLY stub grants `anon` to `authenticated` - a real Supabase
-- project does not do that.  The membership makes every privilege of anon a
-- privilege of authenticated, so a test that proves "anon has nothing" says
-- nothing about the grants of authenticated: the two roles share the same
-- privileges and the proof of the one is the proof of the other.
--
-- The fix removes that one grant of the stub and revokes it when the cluster
-- roles survive between two runs.  The assertion below is RED today.
-- ---------------------------------------------------------------------------
do $$ begin perform tap.logout(); end $$;   -- the catalog of the roles is read as postgres

select tap.is_true($sql$
  select not exists (
    select 1
      from pg_auth_members m
      join pg_roles r on r.oid = m.roleid
      join pg_roles g on g.oid = m.member
     where r.rolname = 'anon'
       and g.rolname = 'authenticated');$sql$,
  'P2-12: authenticated is not a member of the role anon');

rollback;
