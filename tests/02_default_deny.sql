-- plan: 12
-- tests/02_default_deny.sql
--
-- Default deny:
--   * RLS is enabled on every table in schema public and no policy is a blanket
--     "true" (or a bare "auth.uid() is not null");
--   * anon has no privileges on the public tables;
--   * a login without an app_users row sees nothing and inserts nothing - also
--     when its user metadata or its jwt claims claim the role management;
--   * the customer and transporter roles see nothing and insert nothing in PR1;
--   * business tables carry no DELETE grant (records are cancelled, not deleted).
--
-- House rules for this file:
--   * every statement that touches an application table runs INSIDE a helper, so a
--     missing table prints "not ok" instead of aborting the transaction;
--   * the role is switched with `do $$ begin perform tap.login(...) end $$;`.

begin;
\ir helpers.sql
\ir seed.sql

-- ---------------------------------------------------------------------------
-- a helper that counts the rows the current user sees in EVERY public table
-- and view.  It is security invoker on purpose: the counting runs under the RLS
-- of the logged in user.
-- ---------------------------------------------------------------------------
create or replace function tap.public_row_count() returns bigint
language plpgsql
stable
as $$
declare
  r record;
  n bigint := 0;
  c bigint := 0;
begin
  for r in
    select c.oid::regclass as rel
      from pg_class c
      join pg_namespace ns on ns.oid = c.relnamespace
     where ns.nspname = 'public'
       and c.relkind in ('r', 'p', 'v', 'm')
  loop
    if has_table_privilege(current_user, r.rel, 'select') then
      execute format('select count(*) from %s', r.rel) into c;
      n := n + c;
    end if;
  end loop;
  return n;
end
$$;

-- The migration of item 8 revokes the GLOBAL default EXECUTE-to-PUBLIC for the
-- functions that are created LATER by postgres, so the function above has no
-- PUBLIC EXECUTE - the toolkit grants it to itself explicitly (see the end of
-- tests/helpers.sql).
grant execute on all functions in schema tap to anon, authenticated, public;

-- ---------------------------------------------------------------------------
-- 1. RLS is enabled on every table of schema public
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select (select count(*)
            from pg_class c
            join pg_namespace ns on ns.oid = c.relnamespace
           where ns.nspname = 'public'
             and c.relkind in ('r', 'p')
             and not c.relrowsecurity) = 0
     and (select count(*)
            from pg_class c
            join pg_namespace ns on ns.oid = c.relnamespace
           where ns.nspname = 'public'
             and c.relkind in ('r', 'p')) > 0;$sql$,
  'every table in schema public has RLS enabled');

-- ---------------------------------------------------------------------------
-- 2. no policy is a blanket "true" (nor a bare "auth.uid() is not null")
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select (select count(*)
            from pg_policy p
            join pg_class c on c.oid = p.polrelid
            join pg_namespace ns on ns.oid = c.relnamespace
           where ns.nspname = 'public'
             and (lower(coalesce(pg_get_expr(p.polqual, p.polrelid), '')) in ('true', '(true)')
                  or lower(coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '')) in ('true', '(true)')
                  or lower(coalesce(pg_get_expr(p.polqual, p.polrelid), '')) like 'auth.uid() is not null%'
                  or lower(coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '')) like 'auth.uid() is not null%')) = 0
     and (select count(*) from pg_policy p
            join pg_class c on c.oid = p.polrelid
            join pg_namespace ns on ns.oid = c.relnamespace
           where ns.nspname = 'public') > 0;$sql$,
  'no policy uses "true" or only checks that auth.uid() is not null');

-- ---------------------------------------------------------------------------
-- 3. anon has no privileges on the public tables
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select (select count(*)
            from information_schema.role_table_grants
           where grantee = 'anon'
             and table_schema = 'public') = 0
     and (select count(*)
            from pg_class c
            join pg_namespace ns on ns.oid = c.relnamespace
           where ns.nspname = 'public'
             and c.relkind in ('r', 'p', 'v')) > 0;$sql$,
  'anon has no table privileges in schema public');

-- ---------------------------------------------------------------------------
-- 4. the no-row user sees zero rows in every public table and view
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000009'); end $$;  -- no app_users row

select tap.is_true($sql$
  select (select tap.public_row_count()) = 0
     and (select count(*)
            from pg_class c
            join pg_namespace ns on ns.oid = c.relnamespace
           where ns.nspname = 'public'
             and c.relkind in ('r', 'p', 'v', 'm')) > 0;$sql$,
  'the no-row user sees zero rows in every public table and view');

-- ---------------------------------------------------------------------------
-- 5. the no-row user cannot insert into loads
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  insert into public.loads (kind, customer_id, notes)
  values ('LC', 'c0000000-0000-4000-8000-000000000001', 't02 no row insert load');$sql$,
  'row-level security|permission denied',
  'the no-row user cannot insert into loads');

-- ---------------------------------------------------------------------------
-- 6. the no-row user cannot insert into customers
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  insert into public.customers (id, name, sage_code, sage_name)
  values ('c0000000-0000-4000-8000-0000000000bb', 'Test Customer D', 'CUST-004', 'Test Customer D');$sql$,
  'row-level security|permission denied',
  'the no-row user cannot insert into customers');

-- ---------------------------------------------------------------------------
-- 7. a user metadata that claims management changes nothing
--    (the seed gives the no-row user raw_user_meta_data {"role":"management"})
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login_as('a0000000-0000-4000-8000-000000000009',
                                '{"user_metadata":{"role":"management"}}'::jsonb); end $$;

select tap.is_true($sql$
  select (select tap.public_row_count()) = 0
     and (select count(*)
            from pg_class c
            join pg_namespace ns on ns.oid = c.relnamespace
           where ns.nspname = 'public'
             and c.relkind in ('r', 'p', 'v', 'm')) > 0;$sql$,
  'a no-row user whose jwt claims claim management still sees zero rows');

-- ---------------------------------------------------------------------------
-- 8. the future customer user sees zero rows everywhere
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000007'); end $$;  -- customer

select tap.is_true($sql$
  select (select tap.public_row_count()) = 0
     and (select count(*)
            from pg_class c
            join pg_namespace ns on ns.oid = c.relnamespace
           where ns.nspname = 'public'
             and c.relkind in ('r', 'p', 'v', 'm')) > 0;$sql$,
  'the customer user sees zero rows in every public table and view');

-- ---------------------------------------------------------------------------
-- 9. the future transporter user sees zero rows everywhere
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000008'); end $$;  -- transporter

select tap.is_true($sql$
  select (select tap.public_row_count()) = 0
     and (select count(*)
            from pg_class c
            join pg_namespace ns on ns.oid = c.relnamespace
           where ns.nspname = 'public'
             and c.relkind in ('r', 'p', 'v', 'm')) > 0;$sql$,
  'the transporter user sees zero rows in every public table and view');

-- ---------------------------------------------------------------------------
-- 10. the customer user may not insert
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000007'); end $$;  -- customer

select tap.throws($sql$
  insert into public.loads (kind, customer_id, notes)
  values ('LC', 'c0000000-0000-4000-8000-000000000001', 't02 customer insert');$sql$,
  'row-level security|permission denied',
  'the customer user cannot insert into loads');

-- ---------------------------------------------------------------------------
-- 11. the transporter user may not insert
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000008'); end $$;  -- transporter

select tap.throws($sql$
  insert into public.customers (id, name, sage_code, sage_name)
  values ('c0000000-0000-4000-8000-0000000000cc', 'Test Customer E', 'CUST-005', 'Test Customer E');$sql$,
  'row-level security|permission denied',
  'the transporter user cannot insert into customers');

-- ---------------------------------------------------------------------------
-- 12. no DELETE grant on the business tables
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select (select count(*)
            from information_schema.role_table_grants
           where table_schema = 'public'
             and privilege_type = 'DELETE'
             and grantee in ('anon', 'authenticated', 'service_role')) = 0
     and (select count(*)
            from pg_class c
            join pg_namespace ns on ns.oid = c.relnamespace
           where ns.nspname = 'public'
             and c.relkind in ('r', 'p')) > 0;$sql$,
  'no DELETE grant exists on the business tables');

rollback;
