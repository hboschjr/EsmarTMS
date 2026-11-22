-- supabase/local/01_storage_stub.sql
--
-- LOCAL ONLY imitation of the Supabase Storage schema.  NEVER deployed to a
-- real Supabase project.
--
-- Plain PostgreSQL has no storage schema, no buckets and no objects, so the
-- rules of PR3 that concern the onboarding documents can not be proved without
-- an imitation of that part of the platform.  This file is that imitation and
-- it is applied by scripts/test.sh RIGHT AFTER the Supabase stub - never by a
-- migration: a migration that creates the storage schema would be WRONG on a
-- real Supabase project (the schema is owned by the platform there) and it
-- would fight with the platform.
--
-- What is imitated:
--   * the schema `storage` with the tables `storage.buckets` and
--     `storage.objects` (unique (bucket_id, name), owner, metadata, the
--     timestamps of the platform);
--   * the helpers `storage.foldername()` and `storage.filename()` with the
--     behaviour of the platform;
--   * RLS on `storage.objects` - WITHOUT the internal policies of the
--     platform: the policies of PR3 are the only ones here, so that the test
--     proves what the migration does and not what the platform does;
--   * the privileges of the platform in their WORST CASE: everything of the
--     schema storage is handed to anon and to authenticated, so that the
--     migration of PR3 is forced to take the access away again and to grant
--     only what the application needs (the same idea as the schema public in
--     supabase/local/00_supabase_stub.sql).
--
-- WHAT THIS STUB CAN NOT PROVE (Tommy's rule, plan of Kimi K3.1 Pro):
-- the real Supabase project keeps its own policies, its own ACLs and its own
-- helper semantics.  The behaviour of the storage rules of PR3 has to be
-- verified on the build project after the merge, with Herman's OK.

-- ---------------------------------------------------------------------------
-- the schema and the tables of the platform
-- ---------------------------------------------------------------------------
create schema if not exists storage;

create table if not exists storage.buckets (
  id                 text primary key,
  name               text not null unique,
  owner              uuid null,
  public             boolean not null default false,
  file_size_limit    bigint null,
  allowed_mime_types text[] null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create table if not exists storage.objects (
  id                 uuid primary key default gen_random_uuid(),
  bucket_id          text null,
  name               text not null,
  owner              uuid null,
  metadata           jsonb null,
  user_metadata      jsonb null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  last_accessed_at   timestamptz not null default now(),
  -- the name of an object is unique inside its bucket
  constraint storage_objects_bucket_name_key unique (bucket_id, name)
);

-- ---------------------------------------------------------------------------
-- the helpers of the platform
--
--   storage.foldername('a/b/c.txt')  ->  {a,b}
--   storage.filename('a/b/c.txt')    ->  c.txt
-- ---------------------------------------------------------------------------
create or replace function storage.foldername(name text) returns text[]
language plpgsql
immutable
as $$
declare
  v_parts text[];
begin
  select string_to_array(name, '/') into v_parts;
  if coalesce(array_length(v_parts, 1), 0) = 0 then
    return '{}'::text[];
  end if;
  return v_parts[1:array_length(v_parts, 1) - 1];
end
$$;

create or replace function storage.filename(name text) returns text
language sql
immutable
as $$
  select case
           when name is null then null
           when position('/' in name) = 0 then name
           else reverse(split_part(reverse(name), '/', 1))
         end
$$;

-- ---------------------------------------------------------------------------
-- the row level security of the platform
--
-- The internal policies of the platform are NOT imitated: on a real project
-- the platform owns them and the migration of PR3 adds its own policies on
-- top.  Here the objects are simply unreadable until PR3 says otherwise.
-- ---------------------------------------------------------------------------
alter table storage.objects enable row level security;
alter table storage.buckets enable row level security;

-- ---------------------------------------------------------------------------
-- the privileges of the platform - the WORST CASE
--
-- A stock Supabase project hands the storage tables to anon and to
-- authenticated.  The migration of PR3 has to take that access away again and
-- to grant only the SELECT and the INSERT of the onboarding objects to
-- authenticated - anon gets nothing at all.
-- ---------------------------------------------------------------------------
grant usage on schema storage to anon, authenticated;
grant all on storage.buckets to anon, authenticated;
grant all on storage.objects to anon, authenticated;

alter default privileges in schema storage grant all on tables to anon, authenticated;
alter default privileges in schema storage grant all on sequences to anon, authenticated;
