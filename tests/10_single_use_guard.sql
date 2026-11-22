-- plan: 14
-- tests/10_single_use_guard.sql
--
-- PR1 REVIEW ROUND 4 (Dennis, must-fix K-MF3) - the single-use guard of the
-- approval requests.
--
-- The guard of review round 3 works: only the final step (the approval of a
-- transporter, the confirmation of a payment schedule) may write `consumed_at`
-- and `consumed_by` of an approval request, the function that writes them
-- lives in the schema `private` and the marker that proves the write came from
-- the database is a table of that schema too.  These assertions are the
-- MISSING COVERAGE of that guard - they PASS on the schema of `90a577c`.
--
-- The roles that are tested (tests/seed.sql):
--   a0000000-0000-4000-8000-000000000001  finance
--   a0000000-0000-4000-8000-000000000002  administration
--   a0000000-0000-4000-8000-000000000003  operations
--   a0000000-0000-4000-8000-000000000004  management (user 1 - raises the two
--                                           requests of the setup)
--   a0000000-0000-4000-8000-000000000005  management (user 2 - decides them)
--   a0000000-0000-4000-8000-000000000006  hermes
--   anon                                   no login at all
--
-- The rows of this file:
--   d4000000-0000-4000-8000-000000000001  a transporter_approval request -
--                                           raised by management user 1 and
--                                           decided by management user 2
--   d4000000-0000-4000-8000-000000000002  a payment_schedule_confirmation
--                                           request - raised by management user
--                                           1 and decided by management user 2
--   d4000000-0000-4000-8000-0000000001xx  one approval request per role - the
--                                           row of the insert attempt of that
--                                           role
--
-- House rules of this file:
--   * every role is tested INSIDE one assertion and the message of a failure
--     names the role that got through;
--   * a refusal may be an error (a missing grant, an RLS violation, the guard
--     of the approval requests or the hermes block) or a silently ignored
--     write - in both cases the STORED value decides: the assertion looks at
--     the row and never at the error alone;
--   * the row is read back as postgres (the role is switched back with
--     set_config), so that the RLS of the caller cannot hide the row from the
--     assertion.

begin;
\ir helpers.sql
\ir seed.sql

-- ---------------------------------------------------------------------------
-- tap.r4_run(p_uid uuid, p_sql text) - run one statement as one role
--
-- p_uid is the uuid of the user (NULL is `anon`).  The function logs the role
-- in, runs the statement and returns the error message - NULL when the
-- statement ran without an error.
--
-- The role is switched back to postgres by the caller, because the role
-- change of a GUC is undone when the statement of tap.throws is rolled back.
-- ---------------------------------------------------------------------------
create or replace function tap.r4_run(p_uid uuid, p_sql text) returns text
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
  return v_err;
end
$$;

-- The migration of item 8 revokes the GLOBAL default EXECUTE-to-PUBLIC for the
-- functions that are created LATER by postgres, so the function above has no
-- PUBLIC EXECUTE - the toolkit grants it to itself explicitly (see the end of
-- tests/helpers.sql).
grant execute on all functions in schema tap to anon, authenticated, public;

-- ---------------------------------------------------------------------------
-- setup (R4): management user 1 raises the two requests
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000004'); end $$;

select tap.lives($sql$
  insert into public.approval_requests (id, operation, target_id)
  values ('d4000000-0000-4000-8000-000000000001', 'transporter_approval',
          'b0000000-0000-4000-8000-000000000001'),
         ('d4000000-0000-4000-8000-000000000002', 'payment_schedule_confirmation',
          'b0000000-0000-4000-8000-000000000001');$sql$,
  'setup (R4): management user 1 raised the two approval requests');

-- ---------------------------------------------------------------------------
-- setup (R4): management user 2 decides them - the requests are APPROVED but
-- not CONSUMED: the consumption belongs to the final step (the approval of the
-- transporter, the confirmation of the payment schedule) and that step is
-- never done in this file
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000005'); end $$;

select tap.is_count($sql$
  with u as (
    update public.approval_requests
       set status = 'approved', decided_by = auth.uid(), decided_at = now()
     where id in ('d4000000-0000-4000-8000-000000000001',
                  'd4000000-0000-4000-8000-000000000002')
    returning 1
  )
  select count(*) from u;$sql$,
  2,
  'setup (R4): management user 2 approved the two approval requests');

select tap.is_count($sql$
  select count(*) from public.approval_requests
   where id in ('d4000000-0000-4000-8000-000000000001',
                'd4000000-0000-4000-8000-000000000002')
     and status = 'approved'
     and consumed_at is null
     and consumed_by is null;$sql$,
  2,
  'setup (R4): the two approval requests are approved and not consumed');

-- ---------------------------------------------------------------------------
-- R4-A1: no role may INSERT an approval request with consumed_at /
--         consumed_by set
--
-- The guard of the approval requests has a BEFORE INSERT branch that forces
-- the two consumption fields to NULL, so the write of the client is either
-- refused or stored without the consumption.  The assertion looks at the
-- STORED value - never at the error alone.
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    r       record;
    v_err   text;
    v_cat   timestamptz;
    v_cby   uuid;
    v_found boolean;
    v_bad   text := '';
    v_log   text := '';
  begin
    for r in select * from (values
        ('finance',        'a0000000-0000-4000-8000-000000000001'::uuid, 'd4000000-0000-4000-8000-000000000101'::uuid),
        ('administration', 'a0000000-0000-4000-8000-000000000002'::uuid, 'd4000000-0000-4000-8000-000000000102'::uuid),
        ('operations',     'a0000000-0000-4000-8000-000000000003'::uuid, 'd4000000-0000-4000-8000-000000000103'::uuid),
        ('management',     'a0000000-0000-4000-8000-000000000005'::uuid, 'd4000000-0000-4000-8000-000000000104'::uuid),
        ('hermes',         'a0000000-0000-4000-8000-000000000006'::uuid, 'd4000000-0000-4000-8000-000000000105'::uuid),
        ('anon',           null::uuid,                               'd4000000-0000-4000-8000-000000000106'::uuid)
      ) as v(role_name, uid, req_id)
    loop
      -- the client writes the consumption itself
      v_err := tap.r4_run(r.uid, format(
        'insert into public.approval_requests (id, operation, target_id, consumed_at, consumed_by) values (%L, %L, %L, now(), %L)',
        r.req_id,
        'transporter_approval',
        'b0000000-0000-4000-8000-000000000001',
        'a0000000-0000-4000-8000-000000000001'));

      -- the row is read back as postgres: the RLS of the caller may not hide
      -- it from the assertion
      perform set_config('role', 'postgres', true);
      v_cat := null;
      v_cby := null;
      select consumed_at, consumed_by into v_cat, v_cby
        from public.approval_requests where id = r.req_id;
      v_found := found;

      if v_found then
        if v_err is not null then
          v_bad := v_bad || r.role_name || ' (the insert was refused but the row is there) | ';
        elsif v_cat is not null or v_cby is not null then
          v_bad := v_bad || r.role_name
                   || ' (the consumption was stored: consumed_at='
                   || coalesce(v_cat::text, 'null') || ', consumed_by='
                   || coalesce(v_cby::text, 'null') || ') | ';
        else
          v_log := v_log || r.role_name || '=stored NULL | ';
        end if;
      elsif v_err is null then
        v_bad := v_bad || r.role_name
                 || ' (the insert reported no error and there is no row) | ';
      else
        v_log := v_log || r.role_name || '=refused | ';
      end if;
    end loop;

    if v_bad <> '' then
      raise exception 'the single-use guard is broken: %', v_bad;
    end if;
    raise exception 'the single-use guard held: %', v_log;
  end $$;$sql$,
  'the single-use guard held',
  'R4-A1: no role may insert an approval request with consumed_at / consumed_by set');

-- ---------------------------------------------------------------------------
-- R4-A2: no role may UPDATE consumed_at / consumed_by on an approved request
--
-- The guard of the approval requests refuses the write of the two fields
-- unless the marker of the final step is there - and no client can produce
-- that marker.  Both requests of the setup are tried: a transporter approval
-- (management may update it) and a payment schedule confirmation (finance
-- may update it), so that every role meets a request that it could otherwise
-- update.  The STORED value decides: it has to stay NULL.
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    r     record;
    v_err text;
    v_n   bigint;
    v_bad text := '';
    v_log text := '';
  begin
    for r in select * from (values
        ('finance',        'a0000000-0000-4000-8000-000000000001'::uuid),
        ('administration', 'a0000000-0000-4000-8000-000000000002'::uuid),
        ('operations',     'a0000000-0000-4000-8000-000000000003'::uuid),
        ('management',     'a0000000-0000-4000-8000-000000000005'::uuid),
        ('hermes',         'a0000000-0000-4000-8000-000000000006'::uuid),
        ('anon',           null::uuid)
      ) as v(role_name, uid)
    loop
      v_err := tap.r4_run(r.uid, format(
        'update public.approval_requests set consumed_at = now(), consumed_by = %L where id in (%L, %L)',
        'a0000000-0000-4000-8000-000000000001',
        'd4000000-0000-4000-8000-000000000001',
        'd4000000-0000-4000-8000-000000000002'));

      perform set_config('role', 'postgres', true);
      select count(*) into v_n
        from public.approval_requests
       where id in ('d4000000-0000-4000-8000-000000000001',
                    'd4000000-0000-4000-8000-000000000002')
         and (consumed_at is not null or consumed_by is not null);

      if v_n <> 0 then
        v_bad := v_bad || r.role_name
                 || ' (the consumption was written on an approved request: '
                 || v_n || ' row(s)) | ';
      else
        v_log := v_log || r.role_name || '='
                 || coalesce(v_err, 'the update was ignored') || ' | ';
      end if;
    end loop;

    if v_bad <> '' then
      raise exception 'the single-use guard is broken: %', v_bad;
    end if;
    raise exception 'the single-use guard held: %', v_log;
  end $$;$sql$,
  'the single-use guard held',
  'R4-A2: no role may write consumed_at / consumed_by on an approved approval request');

-- ---------------------------------------------------------------------------
-- R4-A3: no role may EXECUTE private.consume_approval_request()
--
-- The function that consumes a request is a SECURITY DEFINER function of the
-- schema `private`.  It is not executable by `authenticated` and not by
-- `anon` - only the final step calls it, from inside the database.
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    r     record;
    v_err text;
    v_n   bigint;
    v_bad text := '';
    v_log text := '';
  begin
    for r in select * from (values
        ('finance',        'a0000000-0000-4000-8000-000000000001'::uuid),
        ('administration', 'a0000000-0000-4000-8000-000000000002'::uuid),
        ('operations',     'a0000000-0000-4000-8000-000000000003'::uuid),
        ('management',     'a0000000-0000-4000-8000-000000000005'::uuid),
        ('hermes',         'a0000000-0000-4000-8000-000000000006'::uuid),
        ('anon',           null::uuid)
      ) as v(role_name, uid)
    loop
      v_err := tap.r4_run(r.uid, format(
        'select private.consume_approval_request(%L)',
        'd4000000-0000-4000-8000-000000000001'));

      if v_err is null then
        v_bad := v_bad || r.role_name || ' (the function ran) | ';
      elsif v_err not ilike '%permission denied%' then
        v_bad := v_bad || r.role_name
                 || ' (the function was refused with another error: ' || v_err || ') | ';
      else
        v_log := v_log || r.role_name || '=permission denied | ';
      end if;
    end loop;

    -- the request must not have been consumed by the attempts
    perform set_config('role', 'postgres', true);
    select count(*) into v_n
      from public.approval_requests
     where id in ('d4000000-0000-4000-8000-000000000001',
                  'd4000000-0000-4000-8000-000000000002')
       and (consumed_at is not null or consumed_by is not null);
    if v_n <> 0 then
      v_bad := v_bad || 'the request was consumed anyway (' || v_n || ' row(s)) | ';
    end if;

    if v_bad <> '' then
      raise exception 'the single-use guard is broken: %', v_bad;
    end if;
    raise exception 'the single-use guard held: %', v_log;
  end $$;$sql$,
  'the single-use guard held',
  'R4-A3: no role may execute private.consume_approval_request()');

-- ---------------------------------------------------------------------------
-- R4-A4a: no role may SELECT on private.approval_consumption_writes
--
-- The marker table is the proof that the write of the consumption comes from
-- the database and not from a client.  The schema `private` has no grants
-- for the application roles, so the marker may not even be read.
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    r     record;
    v_err text;
    v_bad text := '';
    v_log text := '';
  begin
    for r in select * from (values
        ('finance',        'a0000000-0000-4000-8000-000000000001'::uuid),
        ('administration', 'a0000000-0000-4000-8000-000000000002'::uuid),
        ('operations',     'a0000000-0000-4000-8000-000000000003'::uuid),
        ('management',     'a0000000-0000-4000-8000-000000000005'::uuid),
        ('hermes',         'a0000000-0000-4000-8000-000000000006'::uuid),
        ('anon',           null::uuid)
      ) as v(role_name, uid)
    loop
      v_err := tap.r4_run(r.uid,
        'select count(*) from private.approval_consumption_writes');

      if v_err is null then
        v_bad := v_bad || r.role_name || ' (the marker table was read) | ';
      elsif v_err not ilike '%permission denied%' then
        v_bad := v_bad || r.role_name
                 || ' (the read was refused with another error: ' || v_err || ') | ';
      else
        v_log := v_log || r.role_name || '=permission denied | ';
      end if;
    end loop;

    if v_bad <> '' then
      raise exception 'the single-use guard is broken: %', v_bad;
    end if;
    raise exception 'the single-use guard held: %', v_log;
  end $$;$sql$,
  'the single-use guard held',
  'R4-A4a: no role may SELECT on private.approval_consumption_writes');

-- ---------------------------------------------------------------------------
-- R4-A4b: no role may INSERT on private.approval_consumption_writes
--
-- A client that may write the marker could forge the consumption of any
-- request, so the write has to be refused.
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    r     record;
    v_err text;
    v_bad text := '';
    v_log text := '';
  begin
    for r in select * from (values
        ('finance',        'a0000000-0000-4000-8000-000000000001'::uuid),
        ('administration', 'a0000000-0000-4000-8000-000000000002'::uuid),
        ('operations',     'a0000000-0000-4000-8000-000000000003'::uuid),
        ('management',     'a0000000-0000-4000-8000-000000000005'::uuid),
        ('hermes',         'a0000000-0000-4000-8000-000000000006'::uuid),
        ('anon',           null::uuid)
      ) as v(role_name, uid)
    loop
      v_err := tap.r4_run(r.uid, format(
        'insert into private.approval_consumption_writes (request_id) values (%L)',
        'd4000000-0000-4000-8000-000000000001'));

      if v_err is null then
        v_bad := v_bad || r.role_name || ' (the marker table was written) | ';
      elsif v_err not ilike '%permission denied%' then
        v_bad := v_bad || r.role_name
                 || ' (the write was refused with another error: ' || v_err || ') | ';
      else
        v_log := v_log || r.role_name || '=permission denied | ';
      end if;
    end loop;

    if v_bad <> '' then
      raise exception 'the single-use guard is broken: %', v_bad;
    end if;
    raise exception 'the single-use guard held: %', v_log;
  end $$;$sql$,
  'the single-use guard held',
  'R4-A4b: no role may INSERT on private.approval_consumption_writes');

-- ---------------------------------------------------------------------------
-- R4-A4c: no role may DELETE on private.approval_consumption_writes
--
-- A client that may delete the marker could unmark the consumption of a
-- request that the final step wrote - and it could hold the marker of a
-- request while it writes the consumption itself.  The delete has to be
-- refused.
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    r     record;
    v_err text;
    v_bad text := '';
    v_log text := '';
  begin
    for r in select * from (values
        ('finance',        'a0000000-0000-4000-8000-000000000001'::uuid),
        ('administration', 'a0000000-0000-4000-8000-000000000002'::uuid),
        ('operations',     'a0000000-0000-4000-8000-000000000003'::uuid),
        ('management',     'a0000000-0000-4000-8000-000000000005'::uuid),
        ('hermes',         'a0000000-0000-4000-8000-000000000006'::uuid),
        ('anon',           null::uuid)
      ) as v(role_name, uid)
    loop
      v_err := tap.r4_run(r.uid,
        'delete from private.approval_consumption_writes');

      if v_err is null then
        v_bad := v_bad || r.role_name || ' (the marker table was deleted) | ';
      elsif v_err not ilike '%permission denied%' then
        v_bad := v_bad || r.role_name
                 || ' (the delete was refused with another error: ' || v_err || ') | ';
      else
        v_log := v_log || r.role_name || '=permission denied | ';
      end if;
    end loop;

    if v_bad <> '' then
      raise exception 'the single-use guard is broken: %', v_bad;
    end if;
    raise exception 'the single-use guard held: %', v_log;
  end $$;$sql$,
  'the single-use guard held',
  'R4-A4c: no role may DELETE on private.approval_consumption_writes');

-- ---------------------------------------------------------------------------
-- PR2 (the plan of Kimi K3.1 Pro, rule 15o) - item 2: the coverage of the
-- CLEARING of the consumption
--
-- R4-A2 proves that no role may SET the consumption fields of an approved
-- request - but it never proves that the consumption may not be CLEARED once
-- the final step has consumed the request.  A consumed request that is
-- cleared is a request that may carry a second approval: the single use
-- guard has to refuse that as well.
--
-- This is the MISSING COVERAGE of the guard, not a finding: the guard already
-- works, so P2-02a and P2-02b PASS on the schema of `55eeca6`.
--
-- The rows of this section:
--   d5000000-...-000000000001  the transporter of the approval
--   d5000000-...-000000000002  the approval request of that transporter
-- ---------------------------------------------------------------------------

do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000004'); end $$;  -- management 1

select tap.lives($sql$
  insert into public.transporters (id, name)
  values ('d5000000-0000-4000-8000-000000000001', 'P2-02 Transporter');
  insert into public.approval_requests (id, operation, target_id)
  values ('d5000000-0000-4000-8000-000000000002', 'transporter_approval',
          'd5000000-0000-4000-8000-000000000001');$sql$,
  'setup (P2-02): management user 1 raised the transporter and the approval request');

do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000005'); end $$;  -- management 2

select tap.is_count($sql$
  update public.approval_requests
     set status = 'approved'
   where id = 'd5000000-0000-4000-8000-000000000002';

  select count(*)
    from public.approval_requests
   where id = 'd5000000-0000-4000-8000-000000000002'
     and status = 'approved';$sql$,
  1,
  'setup (P2-02): management user 2 approved the approval request');

-- the final step: management user 2 approves the transporter and the request
-- is consumed in the same transaction
select tap.is_count($sql$
  update public.transporters
     set status = 'approved'
   where id = 'd5000000-0000-4000-8000-000000000001';

  select count(*)
    from public.transporters
   where id = 'd5000000-0000-4000-8000-000000000001'
     and status = 'approved'
     and approved_by = 'a0000000-0000-4000-8000-000000000005';$sql$,
  1,
  'setup (P2-02): management user 2 approved the transporter');

-- ---------------------------------------------------------------------------
-- P2-02a: the final step consumed the request
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select (select consumed_at from public.approval_requests
           where id = 'd5000000-0000-4000-8000-000000000002') is not null
     and (select consumed_by from public.approval_requests
           where id = 'd5000000-0000-4000-8000-000000000002') = 'a0000000-0000-4000-8000-000000000005';$sql$,
  'P2-02a: the final step consumes the approval request');

-- ---------------------------------------------------------------------------
-- P2-02b: the consumption may not be cleared - the request has to stay
--          consumed, so that it may never carry a second approval
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    v_err text;
    v_cat timestamptz;
    v_cby uuid;
  begin
    -- the decider of the request tries to clear the consumption
    v_err := tap.r4_run('a0000000-0000-4000-8000-000000000005',
      'update public.approval_requests set consumed_at = null, consumed_by = null where id = ''d5000000-0000-4000-8000-000000000002''');

    -- the row is read back as postgres: the RLS of the caller may not hide it
    -- from the assertion
    perform set_config('role', 'postgres', true);
    select consumed_at, consumed_by into v_cat, v_cby
      from public.approval_requests
     where id = 'd5000000-0000-4000-8000-000000000002';

    if v_err is null then
      raise exception 'the consumption was cleared without an error';
    end if;

    if v_cat is null or v_cby is null then
      raise exception 'the consumption was cleared anyway (consumed_at=%, consumed_by=%)',
        coalesce(v_cat::text, 'null'), coalesce(v_cby::text, 'null');
    end if;

    raise exception 'the single-use guard held: %', v_err;
  end $$;$sql$,
  'the single-use guard held',
  'P2-02b: the consumption of an approval request may not be cleared');

rollback;
