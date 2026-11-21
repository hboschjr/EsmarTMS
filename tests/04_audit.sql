-- plan: 10
-- tests/04_audit.sql
--
-- The audit trail: who changed what, and with which app role.
--
-- Rules proved by this file (brief PR1, "Audit triggers" / "Access matrix"):
--   * every insert and every update of an audited table writes an audit_log
--     row with the actor (auth.uid()) and the actor's app role;
--   * audit_log is append only - it can neither be updated nor deleted, not
--     even by the table owner (postgres);
--   * nobody writes audit_log by hand - there is no INSERT grant;
--   * management reads the trail, operations does not.
--
-- Seeded users (tests/seed.sql):
--   a0000000-0000-4000-8000-000000000003  operations  (does the changes)
--   a0000000-0000-4000-8000-000000000004  management  (reads the trail)
--
-- House rules for this file:
--   * every statement that touches an application table runs INSIDE a helper,
--     so a missing table prints "not ok" instead of aborting the transaction;
--   * the role is switched with a DO block + perform tap.login(...), which keeps
--     the output free of extra result lines;
--   * the trail is read as postgres (tap.logout) because the app roles may
--     not read it - except management, which reads it in the last assertion.

begin;
\ir helpers.sql
\ir seed.sql

-- ---------------------------------------------------------------------------
-- 1. setup: operations inserts a load - the audited INSERT
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000003'); end $$;

select tap.lives($sql$
  insert into public.loads (kind, customer_id, notes)
  values ('LC', 'c0000000-0000-4000-8000-000000000001', 't04 audited insert');$sql$,
  'setup: operations inserted a load (the audited insert)');

-- ---------------------------------------------------------------------------
-- 2. setup: operations changes a rate on its own leg_financials row -
--    the audited UPDATE
-- ---------------------------------------------------------------------------
select tap.lives($sql$
  update public.leg_financials
     set customer_rate_share = 1100.00
   where leg_id = '20000000-0000-4000-8000-000000000001';$sql$,
  'setup: operations changed the rate on its own leg_financials row (the audited update)');

-- ---------------------------------------------------------------------------
-- 3. operations may not read the trail
-- ---------------------------------------------------------------------------
select tap.is_count($sql$select count(*) from public.audit_log;$sql$,
  0,
  'operations cannot read audit_log');

-- ---------------------------------------------------------------------------
-- 4. audit_log is written by the triggers only - a hand written insert is
--    refused (there is no INSERT grant)
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  insert into public.audit_log (actor, actor_role, table_name, record_id, action)
  values (auth.uid(), 'operations', 'loads',
          '10000000-0000-4000-8000-000000000099', 'INSERT');$sql$,
  'permission denied|row-level security|audit',
  'a direct insert into audit_log by the authenticated role is refused');

-- ---------------------------------------------------------------------------
-- 5. the insert wrote an audit row with the right actor and actor_role
-- ---------------------------------------------------------------------------
do $$ begin perform tap.logout(); end $$;

select tap.is_true($sql$
  select exists (
    select 1
      from public.audit_log
     where actor = 'a0000000-0000-4000-8000-000000000003'
       and lower(actor_role) = 'operations'
       and table_name = 'loads'
       and upper(action) like 'INSERT%');$sql$,
  'the insert wrote an audit_log row with the right actor and actor_role');

-- ---------------------------------------------------------------------------
-- 6. the update wrote an audit row with the right actor and actor_role
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select exists (
    select 1
      from public.audit_log
     where actor = 'a0000000-0000-4000-8000-000000000003'
       and lower(actor_role) = 'operations'
       and table_name = 'leg_financials'
       and upper(action) like 'UPDATE%');$sql$,
  'the update wrote an audit_log row with the right actor and actor_role');

-- ---------------------------------------------------------------------------
-- 7. the audit row of the update carries the new rate
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  select exists (
    select 1
      from public.audit_log
     where actor = 'a0000000-0000-4000-8000-000000000003'
       and lower(actor_role) = 'operations'
       and table_name = 'leg_financials'
       and upper(action) like 'UPDATE%'
       and new_data::text like '%1100%');$sql$,
  'the update audit_log row records the new rate in new_data');

-- ---------------------------------------------------------------------------
-- 8. an audit row can never be updated - not even by the table owner
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  update public.audit_log
     set actor_role = 'tampered'
   where actor = 'a0000000-0000-4000-8000-000000000003';$sql$,
  'audit|append|permission denied|row-level security',
  'audit_log rows cannot be updated (refused even as postgres)');

-- ---------------------------------------------------------------------------
-- 9. an audit row can never be deleted - not even by the table owner
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  delete from public.audit_log
   where id = (select min(id) from public.audit_log);$sql$,
  'audit|append|permission denied|row-level security',
  'audit_log rows cannot be deleted (refused even as postgres)');

-- ---------------------------------------------------------------------------
-- 10. management reads the trail
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000004'); end $$;

select tap.is_true($sql$
  select (select count(*) from public.audit_log) >= 2;$sql$,
  'management can read audit_log');

rollback;
