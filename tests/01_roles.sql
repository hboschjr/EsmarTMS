-- plan: 15
-- tests/01_roles.sql
--
-- The app roles live in app_users and nowhere else:
--   * only management may change app_users;
--   * nobody - management included - may change their OWN role, active flag or
--     association;
--   * every office role may read what the access matrix allows and nothing more.
--
-- House rules for this file:
--   * every statement that touches an application table runs INSIDE a helper, so a
--     missing table prints "not ok" instead of aborting the transaction;
--   * the role is switched with `do $$ begin perform tap.login(...) end $$;`, which
--     keeps the output free of extra result lines.

begin;
\ir helpers.sql
\ir seed.sql

-- ---------------------------------------------------------------------------
-- 1. finance may read the address book
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000001'); end $$;  -- finance

select tap.is_true($sql$
  select (select count(*) from public.customers) > 0;$sql$,
  'finance can read customers');

select tap.is_true($sql$
  select (select count(*) from public.transporters) > 0;$sql$,
  'finance can read transporters');

select tap.is_true($sql$
  select (select count(*) from public.transporter_vehicles) > 0;$sql$,
  'finance can read transporter_vehicles');

-- ---------------------------------------------------------------------------
-- 2. administration may read the address book and the loads
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000002'); end $$;  -- administration

select tap.is_true($sql$
  select (select count(*) from public.customers) > 0;$sql$,
  'administration can read customers');

select tap.is_true($sql$
  select (select count(*) from public.loads) > 0;$sql$,
  'administration can read loads');

-- ---------------------------------------------------------------------------
-- 3. operations may read the loads
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000003'); end $$;  -- operations

select tap.is_true($sql$
  select (select count(*) from public.loads) > 0;$sql$,
  'operations can read loads');

select tap.is_true($sql$
  select (select count(*) from public.legs) > 0;$sql$,
  'operations can read legs');

-- ---------------------------------------------------------------------------
-- 4. management may read the loads
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000004'); end $$;  -- management

select tap.is_true($sql$
  select (select count(*) from public.loads) > 0;$sql$,
  'management can read loads');

-- ---------------------------------------------------------------------------
-- 5. hermes may read the loads (read only in PR1)
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000006'); end $$;  -- hermes

select tap.is_true($sql$
  select (select count(*) from public.loads) > 0;$sql$,
  'hermes can read loads');

-- ---------------------------------------------------------------------------
-- 6. administration may not insert loads (only operations and management may)
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000002'); end $$;  -- administration

select tap.throws($sql$
  insert into public.loads (kind, customer_id, notes)
  values ('LC', 'c0000000-0000-4000-8000-000000000001', 't01 administration insert');$sql$,
  'row-level security|permission denied',
  'administration cannot insert loads');

-- ---------------------------------------------------------------------------
-- 7. operations may not insert customers (only administration and management may)
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000003'); end $$;  -- operations

select tap.throws($sql$
  insert into public.customers (id, name, sage_code, sage_name)
  values ('c0000000-0000-4000-8000-0000000000aa', 'Test Customer C', 'CUST-003', 'Test Customer C');$sql$,
  'row-level security|permission denied',
  'operations cannot insert customers');

-- ---------------------------------------------------------------------------
-- 8. nobody may change their OWN role
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000003'); end $$;  -- operations

select tap.throws($sql$
  update public.app_users
     set role = 'management'
   where user_id = auth.uid();$sql$,
  'row-level security|permission denied',
  'a user cannot change their own role in app_users');

-- ---------------------------------------------------------------------------
-- 9. only management may change app_users
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000003'); end $$;  -- operations

select tap.throws($sql$
  update public.app_users
     set role = 'finance'
   where user_id = 'a0000000-0000-4000-8000-000000000001';$sql$,
  'row-level security|permission denied',
  'a non-management user cannot change app_users');

-- ---------------------------------------------------------------------------
-- 10. management may change somebody else's role
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000004'); end $$;  -- management

select tap.is_count($sql$
  update public.app_users
     set role = 'operations'
   where user_id = 'a0000000-0000-4000-8000-000000000001'
  returning 1;$sql$,
  1,
  'management can change the role of another user in app_users');

-- ---------------------------------------------------------------------------
-- 11. a user may read their own app_users row
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000005'); end $$;  -- management 2

select tap.is_count($sql$
  select count(*) from public.app_users where user_id = auth.uid();$sql$,
  1,
  'a user can read their own app_users row');

rollback;
