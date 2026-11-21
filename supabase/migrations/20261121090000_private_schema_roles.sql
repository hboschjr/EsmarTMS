-- ---------------------------------------------------------------------------
-- 20261121090000_private_schema_roles.sql
--
-- PR1 - the schema private, the application roles and the ONE place where the
-- role of a user is looked up: public.app_users.
--
-- The role is NEVER read from the user metadata, from the jwt claims or from
-- anything else - only from app_users, through a SECURITY DEFINER function in
-- the non exposed schema private.
-- ---------------------------------------------------------------------------
begin;

-- ---------------------------------------------------------------------------
-- the schema private - not exposed, no usage for anon, no usage for PUBLIC
-- ---------------------------------------------------------------------------
create schema if not exists private;

revoke all on schema private from public;
revoke all on schema private from anon;

-- ---------------------------------------------------------------------------
-- the application roles
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_type
                  where typname = 'app_role'
                    and typnamespace = 'public'::regnamespace) then
    create type public.app_role as enum
      ('finance', 'administration', 'operations', 'management', 'hermes',
       'customer', 'transporter');
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- app_users - the one and only role lookup
-- ---------------------------------------------------------------------------
create table public.app_users (
  user_id       uuid primary key references auth.users (id) on delete cascade,
  role          public.app_role not null,
  active        boolean not null default true,
  customer_id   uuid null,
  transporter_id uuid null,
  created_at    timestamptz not null default now(),
  constraint app_users_association_check check (
       (role = 'customer'    and customer_id is not null and transporter_id is null)
    or (role = 'transporter' and customer_id is null and transporter_id is not null)
    or (role not in ('customer', 'transporter')
        and customer_id is null and transporter_id is null)
  )
);

comment on table public.app_users is
  'The only place where the application role of a user is stored.';

-- ---------------------------------------------------------------------------
-- private.current_app_role() - the role of the user that is logged in
--
-- SECURITY DEFINER so that it can read app_users, STABLE so that the planner
-- may call it once per statement and `set search_path = ''` so that nothing can
-- be smuggled into the search path.
-- ---------------------------------------------------------------------------
create or replace function private.current_app_role() returns public.app_role
language sql
stable
security definer
set search_path = ''
as $$
  select a.role
    from public.app_users a
   where a.user_id = auth.uid()
     and a.active
$$;

revoke all on function private.current_app_role() from public;
revoke all on function private.current_app_role() from anon;

-- ---------------------------------------------------------------------------
-- private.loadcon_yymm() - the month of a loadcon, in Africa/Johannesburg
-- ---------------------------------------------------------------------------
create or replace function private.loadcon_yymm(ts timestamptz) returns text
language sql
immutable
set search_path = ''
as $$
  select to_char(ts at time zone 'Africa/Johannesburg', 'YYMM')
$$;

revoke all on function private.loadcon_yymm(timestamptz) from public;
revoke all on function private.loadcon_yymm(timestamptz) from anon;

commit;
