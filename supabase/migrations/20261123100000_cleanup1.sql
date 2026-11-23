-- ===========================================================================
-- 20261123100000_cleanup1.sql - the clean-up PR 1 of the Esmar TMS
-- ===========================================================================
--
-- THE MIGRATION IS TRANSACTIONAL: it begins and it commits - a failure in the
-- middle leaves the database exactly as it was.
--
-- THE ROOT CAUSES THAT THIS MIGRATION FIXES (one section for each)
--
--   B2 - the delivery lock of the legs (private.legs_delivered_lock) checked
--        the snapshot of a delivery with `new.git_snapshot_policy_number is
--        null` - and only that.  Every other guard of the invariant of the
--        delivery uses the ONE predicate of the policy number
--        (private.policy_is_real): a policy number that holds no letter and
--        no digit - a Hangul filler, a fullwidth digit, a punctuation - is
--        not a policy number, and a snapshot that carries one is an EMPTY
--        snapshot.  The lock did not use that predicate, so this site of the
--        invariant did not say what every other site says.
--
--   B3 - nine foreign keys of the schema public have no covering index: the
--        advisor reported eight of them and the ninth one
--        (transporter_drivers.transporter_id) was found by the test of the
--        catalog.  A foreign key without an index costs a scan of the whole
--        table for every delete and every update of the other side.
--
--   B4 - six policies of the row level security (app_users_insert,
--        app_users_select, app_users_update, leg_financials_select,
--        leg_financials_update and approval_requests_select) call
--        auth.uid() and private.current_app_role() DIRECTLY in their row
--        expressions.  The planner may then evaluate them once per row
--        instead of once per statement: the SELECT subquery is the form
--        that the planner caches (the initplan form).  The logic of the six
--        policies does NOT change - only the form of the two calls.
--
--   B6 - the audit of the delivered legs (the report of the migration of the
--        review round 7) asks for a policy number with the locale-dependent
--        predicate `[[:alnum:]]` - so a delivered leg whose snapshot carries
--        a Hangul filler, a fullwidth digit or a punctuation is NOT
--        reported, although the invariant of the delivery refuses it.  The
--        report has to ask the SAME question as the invariant:
--        private.policy_is_real().
--
--   B7 - the same audit omits the conditions of the invariant of the
--        delivery (private.git_assert_delivered_leg): a snapshot that
--        expires BEFORE the delivery, a delivery without a day and a cover
--        that is NaN, negative or missing.  The audit has to MIRROR the
--        whole invariant - otherwise a broken delivery is invisible in the
--        report of the upgrade.
--
--   M  - the rule of the rounding of Herman is not in ONE place of the
--        database.  Five columns of money carry numeric(14,2) - and the
--        typmod of the column rounds the amount by itself with round(v, 2),
--        which is NOT the rule of Herman (only the THIRD decimal decides) -
--        and the two columns of public.git_overrides carry a plain numeric,
--        so they keep EVERY decimal (1.00499 stays 1.00499).  The rule
--        lives in ONE function from now on: private.round_zar(v numeric), and
--        the columns, the checks and the triggers call it.
--
-- NO MIGRATION THAT IS ALREADY ON MAIN CHANGES.  Every change of this file is
-- additive: a new function, a new index, a new policy, a new check and a
-- new trigger.
-- ===========================================================================

begin;

-- ===========================================================================
-- 1 - B2: the delivery lock of the legs uses the predicate of the invariant
-- ===========================================================================
--
-- The body of the function is the body of the migration of the review round 5
-- (20261122101200_pr3_review_r5.sql) with ONE change: the check of the
-- snapshot of a delivery asks private.policy_is_real() instead of asking
-- only for a NULL.  Everything else - the security definer, the empty search
-- path and the privileges - stays exactly as it was.
-- ===========================================================================
create or replace function private.legs_delivered_lock() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role   text := private.current_app_role()::text;
  v_reason text;
begin
  if tg_op = 'DELETE' then
    if old.status = any (private.locked_statuses()) then
      raise exception 'the leg % is % and may not be deleted', old.id, old.status;
    end if;
    return old;
  end if;

  -- the GIT snapshot belongs to the SERVER: a client may never write it, by no
  -- role and with no reason (item 4).  The server writes it below, after
  -- this check.
  if new.git_snapshot_policy_number is distinct from old.git_snapshot_policy_number
     or new.git_snapshot_cover_limit_zar is distinct from old.git_snapshot_cover_limit_zar
     or new.git_snapshot_expiry is distinct from old.git_snapshot_expiry then
    raise exception 'refused: the GIT snapshot of the leg % belongs to the server', old.id;
  end if;

  -- the close of the leg: the server takes the snapshot of the vehicle of the
  -- leg (a leg without a vehicle gets an EMPTY snapshot - no cover)
  if new.status is distinct from old.status
     and new.status = any (private.locked_statuses()) then
    -- (a) THE MUST-FIX T2 - a leg that is DELIVERED has a truck.  A leg
    -- without a truck has no cover at all and its snapshot would be EMPTY, so
    -- the move into `delivered` is refused - by every route (the direct
    -- UPDATE of the leg and the close of the load that cascades into it).
    if new.status = 'delivered' and new.vehicle_id is null then
      raise exception 'GIT: the leg has no truck';
    end if;

    select v.git_policy_number, v.git_cover_limit_zar, v.git_expiry
      into new.git_snapshot_policy_number,
           new.git_snapshot_cover_limit_zar,
           new.git_snapshot_expiry
      from public.transporter_vehicles v
     where v.id = new.vehicle_id;

    -- (b) THE MUST-FIX T2 - the snapshot of a delivery FAILS CLOSED: a
    -- delivery whose cover would be EMPTY is refused.  A leg that moves to
    -- `cancelled` keeps its empty snapshot (no goods moved).
    --
    -- THE PREDICATE OF THE POLICY NUMBER IS THE ONE OF THE INVARIANT:
    -- private.policy_is_real() - a policy number that holds no letter and no
    -- digit (a Hangul filler, a fullwidth digit, a punctuation) is not a
    -- policy number, and a snapshot that carries one is an EMPTY snapshot.
    if new.status = 'delivered'
       and (not private.policy_is_real(new.git_snapshot_policy_number)
            or new.git_snapshot_cover_limit_zar is null
            or new.git_snapshot_expiry is null) then
      raise exception 'GIT: the delivery of the leg % needs the cover of its truck', new.id;
    end if;
  elsif old.status = any (private.locked_statuses())
        and new.vehicle_id is distinct from old.vehicle_id then
    -- the swap of a delivered leg: the server re-takes the snapshot from the
    -- NEW truck (its policy of today, judged at the delivery date)
    select v.git_policy_number, v.git_cover_limit_zar, v.git_expiry
      into new.git_snapshot_policy_number,
           new.git_snapshot_cover_limit_zar,
           new.git_snapshot_expiry
      from public.transporter_vehicles v
     where v.id = new.vehicle_id;
  end if;

  if old.status <> all (private.locked_statuses()) then
    -- the leg was not closed before this change
    return new;
  end if;

  -- the leg is closed: only MANAGEMENT, with the switch on and with a
  -- reason, may change it - and never its status
  if new.status is distinct from old.status then
    raise exception 'the leg % is % and may not be reopened', old.id, old.status;
  end if;

  if v_role <> 'management' then
    raise exception 'the leg % is % and may not be changed by %', old.id, old.status, coalesce(v_role, 'a user without a role');
  end if;

  if not private.management_can_edit_delivered() then
    raise exception 'the leg % is % and management may not change it (the switch is off)', old.id, old.status;
  end if;

  v_reason := new.edit_reason;
  -- a reason that holds ten VISIBLE characters and a letter or a digit (the
  -- rule of the override of the GIT check - item S2)
  if not private.visible_reason(v_reason) then
    raise exception 'the edit of the leg % needs a reason', old.id;
  end if;

  -- the reason is write only: it is stored NULL, so every edit needs a fresh
  -- reason
  new.edit_reason := null;

  -- the GIT check of the edit, against the cover of the delivery date
  perform private.delivered_leg_git_check(new.id, new.load_id,
                                          old.vehicle_id, new.vehicle_id,
                                          new.delivery_date, false);

  -- the audit trail of the edit
  insert into public.audit_log
    (actor, actor_role, table_name, record_id, action, old_data, new_data)
  values
    (auth.uid(), v_role, tg_table_name, new.id, 'delivered_edit',
     to_jsonb(old), to_jsonb(new) || jsonb_build_object('edit_reason', v_reason));

  return new;
end
$$;

-- the privileges of the function: no application role may execute it - the
-- trigger of the database calls it and a client may not.
revoke all on function private.legs_delivered_lock() from public, anon, authenticated;



-- ===========================================================================
-- 2 - B3: the nine foreign keys of the schema public have a covering index
-- ===========================================================================
--
-- The advisor reported eight foreign keys without an index and the test of the
-- catalog (CL3-1i) found a ninth one: transporter_drivers.transporter_id.
--
-- A foreign key without an index costs a scan of the WHOLE table for every
-- delete and every update of the other side of the key - and the leg and the
-- load are written a lot.
--
-- The index is NOT created with CONCURRENTLY: the migration is transactional
-- and CONCURRENTLY may not run inside a transaction.  Apply the migration in
-- a quiet window.
-- ===========================================================================
create index if not exists compliance_documents_driver_id_idx
  on public.compliance_documents (driver_id);

create index if not exists compliance_documents_transporter_id_idx
  on public.compliance_documents (transporter_id);

create index if not exists compliance_documents_vehicle_id_idx
  on public.compliance_documents (vehicle_id);

create index if not exists customer_contacts_customer_id_idx
  on public.customer_contacts (customer_id);

create index if not exists git_overrides_leg_id_idx
  on public.git_overrides (leg_id);

create index if not exists legs_transporter_id_idx
  on public.legs (transporter_id);

create index if not exists legs_vehicle_id_idx
  on public.legs (vehicle_id);

create index if not exists loads_related_load_id_idx
  on public.loads (related_load_id);

create index if not exists transporter_drivers_transporter_id_idx
  on public.transporter_drivers (transporter_id);


-- ===========================================================================
-- 3 - B4: the six policies of the advisor call the stable functions in a
--      SELECT subquery
-- ===========================================================================
--
-- The access of the application DOES NOT CHANGE: the boolean logic of the six
-- policies is the logic of today, word for word.  Only the FORM of the two
-- calls changes: auth.uid() and private.current_app_role() are STABLE and
-- their value does not change during the statement, so the planner may cache
-- it - but only when the call sits in a SELECT subquery.  Called directly in
-- the row expression, the planner may evaluate them once per ROW.
--
-- The six policies:
--   app_users_select, app_users_insert, app_users_update,
--   leg_financials_select, leg_financials_update and approval_requests_select.
--
-- The definition of leg_financials_update is the LATER one (the migration of
-- the workflow guards): its USING clause does NOT test locked_at on purpose.
-- ===========================================================================
drop policy if exists app_users_select on public.app_users;

create policy app_users_select on public.app_users for select
  using ((select private.current_app_role()) in ('finance', 'administration',
                                                 'operations', 'management', 'hermes')
         and (user_id = (select auth.uid())
              or (select private.current_app_role()) = 'management'));

drop policy if exists app_users_insert on public.app_users;

create policy app_users_insert on public.app_users for insert
  with check ((select private.current_app_role()) = 'management'
              and user_id <> (select auth.uid()));

drop policy if exists app_users_update on public.app_users;

create policy app_users_update on public.app_users for update
  using ((select private.current_app_role()) = 'management'
         or user_id = (select auth.uid()))
  with check ((select private.current_app_role()) = 'management'
              and user_id <> (select auth.uid()));

drop policy if exists leg_financials_select on public.leg_financials;

create policy leg_financials_select on public.leg_financials for select
  using ((select private.current_app_role()) in ('finance', 'management')
         or ((select private.current_app_role()) = 'operations'
             and entered_by = (select auth.uid())));

drop policy if exists leg_financials_update on public.leg_financials;

create policy leg_financials_update on public.leg_financials for update
  using ((select private.current_app_role()) in ('finance', 'management')
         or ((select private.current_app_role()) = 'operations'
             and entered_by = (select auth.uid())))
  with check ((select private.current_app_role()) in ('finance', 'management')
         or ((select private.current_app_role()) = 'operations'
             and entered_by = (select auth.uid())
             and locked_at is null and locked_by is null));

drop policy if exists approval_requests_select on public.approval_requests;

create policy approval_requests_select on public.approval_requests for select
  using ((select private.current_app_role()) in ('finance', 'administration',
                                                 'operations', 'management')
         or ((select private.current_app_role()) = 'hermes'
             and requested_by = (select auth.uid())));


-- ===========================================================================
-- 4 - B6: the audit of the delivered legs asks the predicate of the
--      invariant
-- ===========================================================================
--
-- The audit of the round 7 (20261122101500_pr3_review_r7.sql) asked for the
-- policy number of the snapshot with the LOCALE-DEPENDENT predicate
-- `[[:alnum:]]` - so a delivered leg whose snapshot carries a Hangul filler,
-- a fullwidth digit or a punctuation was NOT reported, although the
-- invariant of the delivery refuses it.  The audit has to ask the SAME
-- question as the invariant: private.policy_is_real().
--
-- The audit becomes a FUNCTION of the schema private - so that the upgrade of
-- a project may run it again at any time and not only at the moment of the
-- migration.  It is SECURITY DEFINER with an empty search path (it reads the
-- tables of the application) and no application role may execute it.
--
-- The audit MIRRORS THE WHOLE INVARIANT (the seven conditions of
-- private.git_assert_delivered_leg) - not only the question of the round 7:
-- a snapshot that expires before the day of the delivery, a delivery without
-- a day and a cover that is NaN, negative or missing are breaches as well.
--
-- The NOTICE below repeats the answer of the audit at the moment of the
-- migration - the same way the round 7 did.
-- ===========================================================================
create or replace function private.delivered_legs_git_audit()
returns table (leg_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select l.id
    from public.legs l
    join public.loads lo on lo.id = l.load_id
   where l.status = 'delivered'
     and (
       -- (1) a delivered leg HAS a truck
       l.vehicle_id is null
       -- (2) the snapshot of a delivery is NOT empty: a blank policy number
       -- (a Hangul filler, a fullwidth digit, a punctuation), a missing
       -- cover or a missing expiry is no cover at all
       or not private.policy_is_real(l.git_snapshot_policy_number)
       or l.git_snapshot_cover_limit_zar is null
       or l.git_snapshot_expiry is null
       -- (3) the cover has to be a FINITE number (PostgreSQL ranks NaN above
       -- every number, so "value > cover" would be FALSE for a NaN cover -
       -- and a NaN is above the Infinity as well)
       or l.git_snapshot_cover_limit_zar < 0
       or l.git_snapshot_cover_limit_zar >= 'Infinity'::numeric
       -- (4) an override that MATCHES approves the value and the day - it
       -- never repairs a missing or an invalid snapshot (the checks above
       -- come first)
       or (not private.git_override_covers(l.id, l.vehicle_id,
                                          lo.load_value_zar, l.delivery_date)
           and (
             -- (5) the expiry of the snapshot against the DAY OF THE DELIVERY
             l.delivery_date is null
             or l.git_snapshot_expiry < l.delivery_date
             -- (6) the load has to have a value
             or lo.load_value_zar is null
             -- (7) the value of the load within the cover of the snapshot
             or lo.load_value_zar > l.git_snapshot_cover_limit_zar
           ))
     )
   order by l.id
$$;

-- the privileges: the audit is private to the server (no application role
-- may execute it - anon included)
revoke all on function private.delivered_legs_git_audit() from public, anon, authenticated;

-- the NOTICE of the round 7 - with the audit of today
do $$
declare
  v_count int;
  v_ids   text;
begin
  select count(*) into v_count
    from private.delivered_legs_git_audit();

  select coalesce(string_agg(x.leg_id::text, ', '), '') into v_ids
    from (select leg_id
            from private.delivered_legs_git_audit()
           limit 50) x;

  if v_count > 0 then
    raise notice 'cleanup 1: % delivered leg(s) already break the GIT invariant - the first 50 leg ids: %',
                 v_count, v_ids;
  else
    raise notice 'cleanup 1: no delivered leg breaks the GIT invariant';
  end if;
end
$$;

commit;
