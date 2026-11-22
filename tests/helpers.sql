-- tests/helpers.sql
--
-- Tiny TAP style helper toolkit for the PR1 test suite.
--
-- This file is loaded at the start of every test file (inside the test
-- transaction), so the `tap` schema is created by the TEST FILE, never by a
-- migration.
--
-- Every assertion goes through one of these helpers and the SQL is passed as
-- TEXT.  That way, while the schema does not exist yet, each assertion prints
-- "not ok ..." instead of aborting the whole transaction.
--
-- Helper contract
--   tap.ok(cond boolean, name text)            -> 'ok - name' / 'not ok - name'
--   tap.is_count(sql text, expected bigint, name text)
--                                                  -> runs sql, compares the single
--                                                     returned count with expected
--   tap.is_true(sql text, name text)            -> runs sql (one boolean), expects true
--   tap.throws(sql text, errpattern text, name text)
--                                                  -> ok only when sql raises and the
--                                                     message matches errpattern
--                                                     (ILIKE, '|' separates alternatives)
--   tap.lives(sql text, name text)              -> ok when sql runs without error
--   tap.login(uid uuid)                         -> become `uid` (role authenticated)
--   tap.login_as(uid uuid, claims jsonb)        -> become `uid` with extra jwt claims
--   tap.login_anon()                            -> become the `anon` role
--   tap.logout()                                -> back to postgres, claims cleared
--
-- NOTE: the state changing helpers deliberately do NOT print a line starting
-- with "ok " / "not ok " - only assertions do, so the runner can count them.

create schema if not exists tap;

grant usage on schema tap to anon, authenticated, public;

-- ---------------------------------------------------------------------------
-- tap.statements(sql) - split a SQL text into its single statements
--
-- EXECUTE only accepts one statement, but a test often needs a setup
-- statement (insert ...) followed by the statement under test (select ...).
-- The splitter understands single quoted strings, dollar quoted strings,
-- line comments and block comments, so a ';' inside them is not a separator.
-- ---------------------------------------------------------------------------
create or replace function tap.statements(sql text) returns text[]
language plpgsql
immutable
as $$
declare
  parts text[] := '{}';
  buf   text := '';
  i     int := 1;
  n     int := length(sql);
  c     text;
  nxt   text;
  tag   text;
  m     text[];
  state text := 'normal';
begin
  while i <= n loop
    c := substr(sql, i, 1);
    nxt := case when i < n then substr(sql, i + 1, 1) else '' end;

    if state = 'normal' then
      if c = '''' then
        state := 'string';
        buf := buf || c;
      elsif c = '$' then
        m := regexp_match(substr(sql, i), '^\$([A-Za-z_][A-Za-z_0-9]*)?\$');
        if m is not null then
          tag := '$' || coalesce(m[1], '') || '$';
          state := 'dollar';
          buf := buf || tag;
          i := i + length(tag) - 1;
        else
          buf := buf || c;
        end if;
      elsif c = '-' and nxt = '-' then
        state := 'line_comment';
        i := i + 1;
      elsif c = '/' and nxt = '*' then
        state := 'block_comment';
        i := i + 1;
      elsif c = ';' then
        if btrim(buf) <> '' then
          parts := parts || btrim(buf);
        end if;
        buf := '';
      else
        buf := buf || c;
      end if;
    elsif state = 'string' then
      buf := buf || c;
      if c = '''' then
        if nxt = '''' then
          buf := buf || nxt;
          i := i + 1;
        else
          state := 'normal';
        end if;
      end if;
    elsif state = 'dollar' then
      if substr(sql, i, length(tag)) = tag then
        buf := buf || tag;
        i := i + length(tag) - 1;
        state := 'normal';
      else
        buf := buf || c;
      end if;
    elsif state = 'line_comment' then
      if c = E'\n' then
        state := 'normal';
        buf := buf || c;
      end if;
    elsif state = 'block_comment' then
      if c = '*' and nxt = '/' then
        state := 'normal';
        i := i + 1;
      end if;
    end if;
    i := i + 1;
  end loop;

  if btrim(buf) <> '' then
    parts := parts || btrim(buf);
  end if;
  return parts;
end
$$;

-- ---------------------------------------------------------------------------
-- assertions
-- ---------------------------------------------------------------------------
create or replace function tap.ok(cond boolean, name text) returns text
language sql
immutable
as $$
  select case when cond then 'ok - ' else 'not ok - ' end || name;
$$;

create or replace function tap.is_count(sql text, expected bigint, name text) returns text
language plpgsql
as $$
declare
  v_count bigint;
  v_msg   text;
  v_parts text[];
  i       int;
begin
  begin
    v_parts := tap.statements(sql);
    for i in 1 .. greatest(array_length(v_parts, 1) - 1, 0) loop
      execute v_parts[i];
    end loop;
    if coalesce(array_length(v_parts, 1), 0) = 0 then
      v_count := null;
    else
      execute v_parts[array_length(v_parts, 1)] into v_count;
    end if;
  exception
    when others then
      v_msg := regexp_replace(sqlerrm, '[\r\n]+', ' ', 'g');
      return 'not ok - ' || name || ' [error: ' || v_msg || ']';
  end;
  if v_count is null then
    return 'not ok - ' || name || ' [query returned no value]';
  elsif v_count = expected then
    return 'ok - ' || name;
  else
    return 'not ok - ' || name || ' [expected ' || expected || ', got ' || v_count || ']';
  end if;
end
$$;

create or replace function tap.is_true(sql text, name text) returns text
language plpgsql
as $$
declare
  v_value boolean;
  v_msg   text;
  v_parts text[];
  i       int;
begin
  begin
    v_parts := tap.statements(sql);
    for i in 1 .. greatest(array_length(v_parts, 1) - 1, 0) loop
      execute v_parts[i];
    end loop;
    if coalesce(array_length(v_parts, 1), 0) = 0 then
      v_value := null;
    else
      execute v_parts[array_length(v_parts, 1)] into v_value;
    end if;
  exception
    when others then
      v_msg := regexp_replace(sqlerrm, '[\r\n]+', ' ', 'g');
      return 'not ok - ' || name || ' [error: ' || v_msg || ']';
  end;
  if v_value is true then
    return 'ok - ' || name;
  else
    return 'not ok - ' || name || ' [expected true, got ' || coalesce(v_value::text, 'null') || ']';
  end if;
end
$$;

create or replace function tap.throws(sql text, errpattern text, name text) returns text
language plpgsql
as $$
declare
  v_msg   text;
  v_pat   text;
  v_match boolean := false;
  v_parts text[];
  i       int;
begin
  begin
    v_parts := tap.statements(sql);
    for i in 1 .. coalesce(array_length(v_parts, 1), 0) loop
      execute v_parts[i];
    end loop;
  exception
    when others then
      v_msg := regexp_replace(sqlerrm, '[\r\n]+', ' ', 'g');
      -- a missing object proves nothing: the statement never reached the rule
      -- under test, so the assertion has to fail.
      if v_msg ilike '%does not exist%' or v_msg ilike 'undefined_table%'
         or v_msg ilike 'undefined_column%' or v_msg ilike 'undefined_function%'
         or v_msg ilike 'undefined_object%' or v_msg ilike 'undefined_parameter%' then
        return 'not ok - ' || name
               || ' [the statement failed because the object does not exist yet: ' || v_msg || ']';
      end if;
      foreach v_pat in array string_to_array(errpattern, '|') loop
        if v_msg ilike v_pat or v_msg ilike ('%' || v_pat || '%') then
          v_match := true;
          exit;
        end if;
      end loop;
      if v_match then
        return 'ok - ' || name;
      else
        return 'not ok - ' || name
               || ' [error did not match ' || errpattern || ': ' || v_msg || ']';
      end if;
  end;
  return 'not ok - ' || name
         || ' [expected an error matching ' || errpattern || ' but the statement succeeded]';
end
$$;

create or replace function tap.lives(sql text, name text) returns text
language plpgsql
as $$
declare
  v_msg   text;
  v_parts text[];
  i       int;
begin
  begin
    v_parts := tap.statements(sql);
    for i in 1 .. coalesce(array_length(v_parts, 1), 0) loop
      execute v_parts[i];
    end loop;
  exception
    when others then
      v_msg := regexp_replace(sqlerrm, '[\r\n]+', ' ', 'g');
      -- a missing object is not a successful run
      if v_msg ilike '%does not exist%' or v_msg ilike 'undefined_table%'
         or v_msg ilike 'undefined_column%' or v_msg ilike 'undefined_function%'
         or v_msg ilike 'undefined_object%' or v_msg ilike 'undefined_parameter%' then
        return 'not ok - ' || name
               || ' [the statement failed because the object does not exist yet: ' || v_msg || ']';
      end if;
      return 'not ok - ' || name || ' [error: ' || v_msg || ']';
  end;
  return 'ok - ' || name;
end
$$;

-- ---------------------------------------------------------------------------
-- session helpers (these never print a test result)
-- ---------------------------------------------------------------------------
create or replace function tap.login(uid uuid) returns text
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims',
                     json_build_object('sub', uid::text, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  return 'logged in as ' || uid::text;
end
$$;

create or replace function tap.login_as(uid uuid, claims jsonb) returns text
language plpgsql
as $$
declare
  v_claims jsonb := json_build_object('sub', uid::text, 'role', 'authenticated');
begin
  perform set_config('request.jwt.claims',
                     (v_claims || coalesce(claims, '{}'::jsonb))::text, true);
  perform set_config('role', 'authenticated', true);
  return 'logged in as ' || uid::text;
end
$$;

create or replace function tap.login_anon() returns text
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims', '', true);
  perform set_config('role', 'anon', true);
  return 'logged in as anon';
end
$$;

create or replace function tap.logout() returns text
language plpgsql
as $$
begin
  perform set_config('role', 'none', true);
  perform set_config('request.jwt.claims', '', true);
  return 'logged out';
end
$$;

-- ---------------------------------------------------------------------------
-- the EXECUTE of the toolkit
--
-- The migration of item 8 (`supabase/migrations/20261122090200_security_hardening.sql`)
-- revokes the GLOBAL default EXECUTE-to-PUBLIC for the functions that are
-- created LATER by the migration role (postgres): a schema wide default
-- privilege MERGES with the built in default of the object type, so only the
-- global entry can take the PUBLIC EXECUTE of a new function away.
--
-- The functions of this toolkit are created later than that migration, so they
-- get NO PUBLIC EXECUTE - and the roles of the application call them.  The
-- toolkit therefore grants the EXECUTE to itself explicitly, HERE, in the LOCAL
-- test helpers - a migration has no business creating the schema of the test
-- toolkit or making its functions executable by anon.
--
-- This grant covers the functions that exist at this moment.  A test file that
-- creates a function in the schema tap AFTER this file has to repeat the
-- grant right after the creation.
-- ---------------------------------------------------------------------------
grant execute on all functions in schema tap to anon, authenticated, public;
