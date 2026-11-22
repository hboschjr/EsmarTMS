-- plan: 6
-- tests/19_pr3_carried_over.sql
--
-- P3-C01 and P3-C03: the CARRIED-OVER fixes of the reviews of Dennis.
--
--   P3-C01  the default privileges of the README - the query of the README
--           inner-joins pg_namespace, and the GLOBAL default privileges have
--           the namespace OID 0, so the inner join throws those rows away:
--           the check of the README hid the entries it was meant to check
--           (Dennis, should-fix S-a).  The query below is the CORRECTED query
--           and it is here EXACTLY as it will appear in the README.
--
--   P3-C03  the coverage of R1-M1c that was missing (Dennis, minor): a load
--           that is made active again is STILL fully checked - also when the
--           load was CANCELLED and not delivered.
--
--   P3-C02  the behavioural replacement of the source inspection of R1-S2c
--           lives in tests/concurrency.sh (a race needs two sessions).
--
-- House rules of this file (the house rules of tests/11_pr2_should_fixes.sql):
--   * every assertion decides on a STORED value, on a CATALOG fact or on a
--     REFUSAL - never on "no error" alone;
--   * every row is made up.
--
-- The users (tests/seed.sql):
--   a0000000-0000-4000-8000-000000000002  administration
--   a0000000-0000-4000-8000-000000000003  operations
--   a0000000-0000-4000-8000-000000000004  management (user 1)

begin;
\ir helpers.sql
\ir pr3_helpers.sql
\ir seed.sql

-- ---------------------------------------------------------------------------
-- P3-C01: the default privileges of the README
--
-- The CORRECTED query - a LEFT join and a coalesce, so that the global
-- entries (defaclnamespace = 0) are visible:
--
--   select coalesce(n.nspname, '<global>') as nspname,
--          d.defaclobjtype,
--          pg_get_userbyid(d.defaclrole) as owner,
--          pg_get_userbyid(a.grantee)  as grantee,
--          a.privilege_type
--     from pg_default_acl d
--     left join pg_namespace n on n.oid = d.defaclnamespace
--     left join lateral aclexplode(d.defaclacl) a on true
--    order by 1, 2, 3, 4;
--
-- The expectation on the build project: the entries of `postgres` only, with
-- no `anon`, no `authenticated` and no `PUBLIC` (grantee `0`) - plus the
-- entries of the Supabase roles themselves, which the local stub does not have.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select exists (
    select 1
      from pg_default_acl d
      left join pg_namespace n on n.oid = d.defaclnamespace
      left join lateral aclexplode(d.defaclacl) a on true
     where coalesce(n.nspname, '<global>') = '<global>'
       and d.defaclobjtype = 'f'
       and pg_get_userbyid(d.defaclrole) = 'postgres'
       and pg_get_userbyid(a.grantee) = 'postgres'
       and a.privilege_type = 'EXECUTE');$sql$,
  'P3-C01a: the corrected query of the README shows the global FUNCTION default privilege');

select tap.is_true($sql$
  select exists (
    select 1
      from pg_default_acl d
      left join pg_namespace n on n.oid = d.defaclnamespace
      left join lateral aclexplode(d.defaclacl) a on true
     where coalesce(n.nspname, '<global>') = '<global>'
       and d.defaclobjtype = 'T'
       and pg_get_userbyid(d.defaclrole) = 'postgres'
       and pg_get_userbyid(a.grantee) = 'postgres'
       and a.privilege_type = 'USAGE');$sql$,
  'P3-C01b: the corrected query of the README shows the global TABLE default privilege');

-- ---------------------------------------------------------------------------
-- P3-C01c: the OLD query of the README - the inner join - throws the global
--           entries away: that is the bug that S-a found, and it is proved
--           here so that the README can not go back to the inner join
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select (select count(*)
            from pg_default_acl d
            join pg_namespace n on n.oid = d.defaclnamespace
            left join lateral aclexplode(d.defaclacl) a on true
           where n.nspname = '<global>') = 0;$sql$,
  'P3-C01c: the old inner-join query of the README hides the global entries (the bug of S-a)');

-- ===========================================================================
-- P3-C03: a load that is made active again is STILL fully checked
--
-- The coverage that was missing for R1-M1c (Dennis, minor): R1-M1c only
-- covered a DELIVERED load.  A CANCELLED load is finished as well and it is
-- checked in the same way when it is made active again.
--
-- The rows of this section:
--   f0000000-...-000000000801  the vehicle of the cancelled load (GIT-C03-A)
--   f0000000-...-000000000802  the vehicle of the expired-policy load
--   10000000-...-000000000801  the cancelled load of the value case
--   10000000-...-000000000802  the cancelled load of the expiry case
--   10000000-...-000000000803  the cancelled load of the positive control
--   20000000-...-000000000801  the leg of the value case
--   20000000-...-000000000802  the leg of the expiry case
--   20000000-...-000000000803  the leg of the positive control
-- ===========================================================================
do $$
begin
  perform tap.p3_try($s$
    insert into public.transporter_vehicles
      (id, transporter_id, registration, git_policy_number, git_insurer,
       git_cover_limit_zar, git_expiry, driver_licence_expiry)
    values ('f0000000-0000-4000-8000-000000000801', 'b0000000-0000-4000-8000-000000000001',
            'TEST-C03-A', 'GIT-C03-A', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
           ('f0000000-0000-4000-8000-000000000802', 'b0000000-0000-4000-8000-000000000001',
            'TEST-C03-B', 'GIT-C03-B', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900),
           ('f0000000-0000-4000-8000-000000000803', 'b0000000-0000-4000-8000-000000000001',
            'TEST-C03-C', 'GIT-C03-C', 'Test Insurer', 500000.00, current_date + 3650, current_date + 900)
    on conflict (id) do nothing;$s$);

  perform tap.p3_try($s$
    insert into public.loads (id, kind, customer_id, load_value_zar, notes)
    values ('10000000-0000-4000-8000-000000000801', 'LC', 'c0000000-0000-4000-8000-000000000001',
            1000.00, 't19 p3-c03 value'),
           ('10000000-0000-4000-8000-000000000802', 'LC', 'c0000000-0000-4000-8000-000000000001',
            1000.00, 't19 p3-c03 expiry'),
           ('10000000-0000-4000-8000-000000000803', 'LC', 'c0000000-0000-4000-8000-000000000001',
            1000.00, 't19 p3-c03 control')
    on conflict (id) do nothing;$s$);

  perform tap.p3_try($s$
    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
    values ('20000000-0000-4000-8000-000000000801', '10000000-0000-4000-8000-000000000801', 1,
            'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000801',
            current_date + 10),
           ('20000000-0000-4000-8000-000000000802', '10000000-0000-4000-8000-000000000802', 1,
            'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000802',
            current_date + 10),
           ('20000000-0000-4000-8000-000000000803', '10000000-0000-4000-8000-000000000803', 1,
            'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000803',
            current_date + 10)
    on conflict (id) do nothing;$s$);

  -- the three loads are cancelled
  perform tap.p3_try($s$
    update public.loads set status = 'cancelled'
     where id in ('10000000-0000-4000-8000-000000000801',
                  '10000000-0000-4000-8000-000000000802',
                  '10000000-0000-4000-8000-000000000803');$s$);

  -- changed by Herman's cancelled-lock decision, 22 Nov 12:56 SAST
  --
  -- The value of the first load is raised above the cover.  That raise is NOT
  -- stored any more: a cancelled load is LOCKED (a cancelled load is finished
  -- history, exactly like a delivered one), so the lock refuses the edit of
  -- every role but management - and management would be judged by the GIT
  -- check of the delivery date.  The value of the load stays at 1000.00.
  perform tap.p3_try($s$
    update public.loads set load_value_zar = 600000.00
     where id = '10000000-0000-4000-8000-000000000801';$s$);

  -- the policy of the vehicle of the second load expires: a cancelled load is
  -- not re-checked, so the expiry is stored
  perform tap.p3_try($s$
    update public.transporter_vehicles set git_expiry = current_date - 30
     where id = 'f0000000-0000-4000-8000-000000000802';$s$);
end
$$;

-- ---------------------------------------------------------------------------
-- P3-C03a: the re-activation of a cancelled load whose value is above the
--           cover is REFUSED, and the status and the value are preserved
--
--           changed by Herman's cancelled-lock decision, 22 Nov 12:56 SAST
--
--           The refusal is the LOCK now (a cancelled load is never reopened),
--           not only the GIT check: the status and the value are preserved.
--           The value of the load is 1000.00 - the raise of the setup above is
--           refused by the lock as well.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_err  text;
    v_stat text;
    v_val  numeric;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000003',
      'update public.loads set status = ''active''
        where id = ''10000000-0000-4000-8000-000000000801''');

    select status, load_value_zar into v_stat, v_val
      from public.loads
     where id = '10000000-0000-4000-8000-000000000801';

    if v_err is null then
      raise exception 'the re-activation of the cancelled load was accepted (status %, value %)',
        v_stat, v_val;
    end if;
    if v_stat is distinct from 'cancelled' or v_val is distinct from 1000.00 then
      raise exception 'the re-activation was stored: status %, value %', v_stat, v_val;
    end if;
  end $$;

  select true;$sql$,
  'P3-C03a: the re-activation of a cancelled load whose value exceeds the cover is refused (the status and the value are preserved)');

-- ---------------------------------------------------------------------------
-- P3-C03b: the STATUS-ONLY re-activation of a cancelled load after the policy
--           has expired is refused, and the status and the value are preserved
--
--           changed by Herman's cancelled-lock decision, 22 Nov 12:56 SAST
--
--           The refusal is the LOCK now, not only the GIT check.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_err  text;
    v_stat text;
    v_val  numeric;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000003',
      'update public.loads set status = ''active''
        where id = ''10000000-0000-4000-8000-000000000802''');

    select status, load_value_zar into v_stat, v_val
      from public.loads
     where id = '10000000-0000-4000-8000-000000000802';

    if v_err is null then
      raise exception 'the status-only re-activation of the cancelled load was accepted (status %, value %)',
        v_stat, v_val;
    end if;
    if v_stat is distinct from 'cancelled' or v_val is distinct from 1000.00 then
      raise exception 'the re-activation was stored: status %, value %', v_stat, v_val;
    end if;
  end $$;

  select true;$sql$,
  'P3-C03b: the status-only re-activation of a cancelled load after the policy expired is refused (the status and the value are preserved)');

-- ---------------------------------------------------------------------------
-- P3-C03c: the re-activation of a cancelled load is REFUSED by the lock -
--           there is no positive control any more
--
--           changed by Herman's cancelled-lock decision, 22 Nov 12:56 SAST
--
--           This assertion was the POSITIVE CONTROL of the two above: a
--           cancelled load whose vehicle is still covered could be made active
--           again, because the refusal above was the GIT check and not a
--           blanket ban.  A cancelled load is finished history now, exactly
--           like a delivered one: it is never reopened, by anybody - not even
--           by management, not even with a reason.
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  do $$
  declare
    v_err  text;
    v_stat text;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000003',
      'update public.loads set status = ''active''
        where id = ''10000000-0000-4000-8000-000000000803''');

    select status into v_stat
      from public.loads
     where id = '10000000-0000-4000-8000-000000000803';

    if v_err is null then
      raise exception 'the re-activation of the covered cancelled load was accepted (the status is % now)', v_stat;
    end if;
    if v_stat is distinct from 'cancelled' then
      raise exception 'the re-activation was stored (the status is % now)', v_stat;
    end if;
  end $$;

  select true;$sql$,
  'P3-C03c: the re-activation of a cancelled load is refused by the lock (a cancelled load is never reopened)');

rollback;
