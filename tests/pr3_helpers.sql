-- tests/pr3_helpers.sql
--
-- The helpers of PR3 (the onboarding records of Kimi K3.1 Pro's plan and
-- Tommy's decisions D1-D7).  They are loaded by every test file of PR3 right
-- after tests/helpers.sql.
--
-- The helpers of PR1 (tap.p2_run, tap.r1_run) run a statement as a role and
-- hand the session back to postgres, so that the RLS of the caller can never
-- hide a row from the assertion.  The helpers below do the same thing and add
-- three things that PR3 needs:
--
--   tap.p3_run(p_uid uuid, p_sql text)   - run a statement as a role
--                                          (NULL is `anon`) and return the
--                                          error message, NULL when the
--                                          statement ran without an error;
--   tap.p3_try(p_sql text)               - run a statement as postgres and
--                                          swallow the error (the SETUP of a
--                                          test file may never abort the
--                                          file: a table that does not exist
--                                          yet has to give `not ok`, not the
--                                          end of the transaction);
--   tap.p3_count(p_uid uuid, p_sql text) - run a query as a role and return
--                                          'ok:<the value>' or
--                                          'err:<the error message>'.
--
-- House rules of the tests of PR3:
--   * every assertion decides on a STORED value, on a CATALOG fact or on a
--     REFUSAL - never on "no error" alone;
--   * a write that has to be refused may be refused with an error or it may be
--     ignored silently by the RLS - in both cases the STORED value decides;
--   * every row is made up ("Test Customer A", "Test Transporter B", ...).

-- ---------------------------------------------------------------------------
-- tap.p3_run(p_uid uuid, p_sql text) - run one statement as one role
-- ---------------------------------------------------------------------------
create or replace function tap.p3_run(p_uid uuid, p_sql text) returns text
language plpgsql
as $$
declare
  v_err text;
begin
  if p_uid is null then
    perform tap.login_anon();
  else
    perform tap.login(p_uid);
  end if;

  begin
    execute p_sql;
  exception when others then
    v_err := regexp_replace(sqlerrm, '[\r\n]+', ' ', 'g');
  end;

  -- the session goes back to postgres: the row of the assertion is read
  -- without the RLS of the caller
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
  return v_err;
end
$$;

-- ---------------------------------------------------------------------------
-- tap.p3_try(p_sql text) - run one statement as postgres, swallow the error
-- ---------------------------------------------------------------------------
create or replace function tap.p3_try(p_sql text) returns text
language plpgsql
as $$
declare
  v_err text;
begin
  begin
    execute p_sql;
  exception when others then
    v_err := regexp_replace(sqlerrm, '[\r\n]+', ' ', 'g');
  end;
  return v_err;
end
$$;

-- ---------------------------------------------------------------------------
-- tap.p3_count(p_uid uuid, p_sql text) - run one query as one role
--
-- Returns 'ok:<the value of the first column>' or 'err:<the message>'.
-- ---------------------------------------------------------------------------
create or replace function tap.p3_count(p_uid uuid, p_sql text) returns text
language plpgsql
as $$
declare
  v_res text;
  v_err text;
begin
  if p_uid is null then
    perform tap.login_anon();
  else
    perform tap.login(p_uid);
  end if;

  begin
    execute p_sql into v_res;
  exception when others then
    v_err := regexp_replace(sqlerrm, '[\r\n]+', ' ', 'g');
  end;

  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);

  if v_err is not null then
    return 'err:' || v_err;
  end if;
  return 'ok:' || coalesce(v_res, '');
end
$$;

-- ---------------------------------------------------------------------------
-- tap.p3_refused(p_err text) - is this error a REAL refusal?
--
-- A missing object proves nothing: a statement that failed because the table
-- or the column does not exist yet never reached the rule under test.  The
-- assertion has to fail in that case, so the helper says NO for those errors.
-- ---------------------------------------------------------------------------
create or replace function tap.p3_refused(p_err text) returns boolean
language sql
immutable
as $$
  select p_err is not null
     and p_err not ilike '%does not exist%'
     and p_err not ilike '%undefined_table%'
     and p_err not ilike '%undefined_column%'
     and p_err not ilike '%undefined_function%'
     and p_err not ilike '%undefined_object%'
     and p_err not ilike '%undefined_parameter%';
$$;

-- ---------------------------------------------------------------------------
-- item 8 of PR2: the migration of the security hardening took the GLOBAL
-- default EXECUTE-to-PUBLIC away for the functions that are created LATER by
-- postgres, so the functions of this toolkit have no PUBLIC EXECUTE - the
-- toolkit grants the EXECUTE to itself explicitly (see the end of
-- tests/helpers.sql).
-- ---------------------------------------------------------------------------
grant execute on all functions in schema tap to anon, authenticated, public;
