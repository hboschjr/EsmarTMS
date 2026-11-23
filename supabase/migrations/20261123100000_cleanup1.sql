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
--        The check of the two decimals that comes with the rule accepts a
--        NaN AND an Infinity - and the Infinity is WRONG: the numeric(14,2)
--        of before refused an infinite value ("numeric field overflow"), so
--        the check LOOSENED the storage of the column.  The check was
--        written to accept an Infinity so that the B7 audit could hold a
--        legacy non-finite cover - but numeric(14,2) NEVER accepted an
--        Infinity: only a NaN is parity (and the audit needs the NaN).
--
--   M2 - the two COPIED columns carry NO rule of the no-negatives:
--        public.legs.git_snapshot_cover_limit_zar and
--        public.git_overrides.granted_cover_limit_zar are COPIES of money
--        columns that carry the rule (the cover of the truck of the snapshot
--        and the cover of the truck of the grant) - and they were added
--        WITHOUT a check of their own, so a direct write could store -0.01
--        (private.round_zar(-0.005) gives -0.01) or any other negative
--        cover.  The two checks of the section 6 are written in the shape of
--        the other money checks (loads_load_value_zar_check and
--        transporter_vehicles_cover_limit_check) and they are named in the
--        same style (<table>_<column>_check).
--
--        THE NaN - the finding of the database, and it is NOT what it looks
--        like: PostgreSQL ranks a NaN ABOVE every number, so
--        'NaN'::numeric >= 0 is TRUE and 'NaN'::numeric < 'Infinity' is
--        FALSE.  A check that says ONLY ">= 0" would therefore ACCEPT a
--        NaN - but the money columns of the database do NOT accept one:
--        their check says ">= 0 AND < 'Infinity'" and the second half is
--        FALSE for a NaN, so the loads, the trucks, the financials and the
--        granted value REFUSE a NaN.  The two new checks are written in the
--        SAME shape, so a NaN is refused exactly as it is in the other money
--        columns.
--
--        THE UPGRADE: the checks are added NOT VALID and a DO block
--        validates them ONLY when no row breaks them - a legacy row that
--        carries a negative cover (or a NaN) never makes the migration fail
--        and the migration never changes a row: it raises a NOTICE that
--        names the count and the first ids of the rows that break the rule
--        (the B7 audit reports those legs as well).  A fresh install and an
--        upgrade of clean data both end VALIDATED - the schema of the
--        upgraded database is the schema of the fresh one.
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
       -- and a NaN is above the Infinity as well).  The column of the cover
       -- HOLDS a NaN - the check of the two decimals keeps the parity with
       -- the numeric(14,2) of before - and it can no longer hold an
       -- Infinity: the comparison below is the one that catches the NaN.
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


-- ===========================================================================
-- 5 - M: THE RULE OF THE ROUNDING OF HERMAN LIVES IN ONE PLACE
-- ===========================================================================
--
-- THE RULE (Herman, the 23rd of November): an amount is ROUNDED - never
-- refused - to two decimals, and ONLY THE THIRD DECIMAL DECIDES: five or
-- more rounds up, anything below five is dropped, and NOTHING AFTER THE
-- THIRD DECIMAL COUNTS.
--
--   1.005   -> 1.01        2.675  -> 2.68        1.045  -> 1.05
--   400000.125 -> 400000.13  1.00499 -> 1.00      1.00500 -> 1.01
--
-- THE ONE PLACE
--   private.round_zar(v numeric) returns numeric
--     = select round(trunc(v, 3), 2)
--
--   The trunc cuts the value at the THIRD decimal and the round takes that
--   third decimal to the second - so the third decimal decides and the
--   fourth and the fifth are dropped.  The function is IMMUTABLE (the same
--   value always gives the same amount) and its search path is empty.
--
-- THE COLUMNS
--   Every column of money becomes a PLAIN numeric.  Five of them carried
--   numeric(14,2) - and the typmod of the column rounded the amount by
--   itself with round(v, 2), which is NOT the rule of Herman (the rule was
--   in the TYPE of the column and not in one place) - and the two columns of
--   public.git_overrides carried a plain numeric, so they kept EVERY decimal
--   (1.00499 stayed 1.00499).
--
--   The rows that are already there are rounded by the same rule - Herman
--   approved the conversion of the values that are already stored.
--
--   Every column of money then carries a CHECK that holds the stored value
--   to two decimals and to the range of the old column:
--
--     <table>_<column>_2dp:  <column> = round(<column>, 2)
--                             and (abs(<column>) < 1000000000000
--                                  or <column> = 'NaN'::numeric)
--
--   A NaN is NOT an amount - and the check may not refuse it: the invariant
--   of the delivery reports a leg with such a cover as a breach (the audit
--   of the delivered legs), so the column has to be able to hold it.  A NaN
--   was storable in the numeric(14,2) of before - so this is PARITY.
--
--   An Infinity is NOT an amount either - and the check DOES refuse it: the
--   numeric(14,2) of before refused it with "numeric field overflow", so no
--   legacy row can carry one and the check may not hold it.  The check was
--   written to accept an Infinity so that the audit could hold a legacy
--   non-finite cover - but numeric(14,2) NEVER accepted an Infinity: only a
--   NaN is parity.  A -Infinity is refused as well (the absolute value of
--   it is an Infinity).
--
--   and a TRIGGER that rounds the value of NEW before every other trigger of
--   the table - so that every guard of the table sees the ROUNDED value.
--   The rule of the no-negatives keeps its meaning and gets sharper: a
--   value that rounds to zero is not negative any more, and a value that
--   rounds away from zero is refused by the check.
--
--   The trigger is named a00_round_money: PostgreSQL fires the triggers of
--   a table in the order of their names and 'a' comes first.
--
-- THE VIEW
--   public.leg_margins reads the columns of the money of leg_financials, so
--   it is dropped before the type of the columns changes and it is created
--   again with the SAME definition, the SAME grants, the SAME comment and
--   the SAME security_invoker.
--
-- WHAT IS LEFT ALONE
--   public.leg_financials.usd_zar_rate is a RATE and not an amount: it
--   keeps its numeric(12,6) and it is NOT rounded.
--   public.leg_margins.margin_zar is a VIEW and not a stored column: it is
--   not rounded either - it is the result of the arithmetic of the view.
-- ===========================================================================

-- --- 5.1 the function of the rule -----------------------------------------
create or replace function private.round_zar(v numeric)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select round(trunc(v, 3), 2)
$$;

-- the privileges: the function is private to the server - no application
-- role may execute it.  The triggers of the database call it.
revoke all on function private.round_zar(numeric) from public, anon, authenticated;

-- --- 5.2 the view of the margins is dropped (it reads the columns) --------
drop view if exists public.leg_margins;

-- --- 5.3 the columns become a plain numeric, rounded by the rule ----------
alter table public.loads
  alter column load_value_zar type numeric
  using private.round_zar(load_value_zar);

alter table public.transporter_vehicles
  alter column git_cover_limit_zar type numeric
  using private.round_zar(git_cover_limit_zar);

alter table public.legs
  alter column git_snapshot_cover_limit_zar type numeric
  using private.round_zar(git_snapshot_cover_limit_zar);

alter table public.leg_financials
  alter column customer_rate_share type numeric
  using private.round_zar(customer_rate_share);

alter table public.leg_financials
  alter column transporter_cost type numeric
  using private.round_zar(transporter_cost);

alter table public.git_overrides
  alter column granted_value_zar type numeric
  using private.round_zar(granted_value_zar);

alter table public.git_overrides
  alter column granted_cover_limit_zar type numeric
  using private.round_zar(granted_cover_limit_zar);

-- --- 5.4 the checks of the two decimals -----------------------------------
alter table public.loads
  drop constraint if exists loads_load_value_zar_2dp;

alter table public.loads
  add constraint loads_load_value_zar_2dp
  check (load_value_zar = round(load_value_zar, 2)
         and (abs(load_value_zar) < 1000000000000
              or load_value_zar = 'NaN'::numeric));

alter table public.transporter_vehicles
  drop constraint if exists transporter_vehicles_git_cover_limit_zar_2dp;

alter table public.transporter_vehicles
  add constraint transporter_vehicles_git_cover_limit_zar_2dp
  check (git_cover_limit_zar = round(git_cover_limit_zar, 2)
         and (abs(git_cover_limit_zar) < 1000000000000
              or git_cover_limit_zar = 'NaN'::numeric));

alter table public.legs
  drop constraint if exists legs_git_snapshot_cover_limit_zar_2dp;

alter table public.legs
  add constraint legs_git_snapshot_cover_limit_zar_2dp
  check (git_snapshot_cover_limit_zar = round(git_snapshot_cover_limit_zar, 2)
         and (abs(git_snapshot_cover_limit_zar) < 1000000000000
              or git_snapshot_cover_limit_zar = 'NaN'::numeric));

alter table public.leg_financials
  drop constraint if exists leg_financials_customer_rate_share_2dp;

alter table public.leg_financials
  add constraint leg_financials_customer_rate_share_2dp
  check (customer_rate_share = round(customer_rate_share, 2)
         and (abs(customer_rate_share) < 1000000000000
              or customer_rate_share = 'NaN'::numeric));

alter table public.leg_financials
  drop constraint if exists leg_financials_transporter_cost_2dp;

alter table public.leg_financials
  add constraint leg_financials_transporter_cost_2dp
  check (transporter_cost = round(transporter_cost, 2)
         and (abs(transporter_cost) < 1000000000000
              or transporter_cost = 'NaN'::numeric));

alter table public.git_overrides
  drop constraint if exists git_overrides_granted_value_zar_2dp;

alter table public.git_overrides
  add constraint git_overrides_granted_value_zar_2dp
  check (granted_value_zar = round(granted_value_zar, 2)
         and (abs(granted_value_zar) < 1000000000000
              or granted_value_zar = 'NaN'::numeric));

alter table public.git_overrides
  drop constraint if exists git_overrides_granted_cover_limit_zar_2dp;

alter table public.git_overrides
  add constraint git_overrides_granted_cover_limit_zar_2dp
  check (granted_cover_limit_zar = round(granted_cover_limit_zar, 2)
         and (abs(granted_cover_limit_zar) < 1000000000000
              or granted_cover_limit_zar = 'NaN'::numeric));

-- --- 5.5 the triggers that round, before every other trigger ---------------
--
-- The functions are SECURITY DEFINER: private.round_zar is private to the
-- server, so the trigger has to run with the rights of the database and not
-- with the rights of the client that wrote the row.
--
create or replace function private.loads_round_money() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.load_value_zar := private.round_zar(new.load_value_zar);
  return new;
end
$$;

create or replace function private.transporter_vehicles_round_money() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.git_cover_limit_zar := private.round_zar(new.git_cover_limit_zar);
  return new;
end
$$;

create or replace function private.legs_round_money() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.git_snapshot_cover_limit_zar := private.round_zar(new.git_snapshot_cover_limit_zar);
  return new;
end
$$;

create or replace function private.leg_financials_round_money() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.customer_rate_share := private.round_zar(new.customer_rate_share);
  new.transporter_cost := private.round_zar(new.transporter_cost);
  return new;
end
$$;

create or replace function private.git_overrides_round_money() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.granted_value_zar := private.round_zar(new.granted_value_zar);
  new.granted_cover_limit_zar := private.round_zar(new.granted_cover_limit_zar);
  return new;
end
$$;

drop trigger if exists a00_round_money on public.loads;
create trigger a00_round_money
  before insert or update on public.loads
  for each row execute function private.loads_round_money();

drop trigger if exists a00_round_money on public.transporter_vehicles;
create trigger a00_round_money
  before insert or update on public.transporter_vehicles
  for each row execute function private.transporter_vehicles_round_money();

drop trigger if exists a00_round_money on public.legs;
create trigger a00_round_money
  before insert or update on public.legs
  for each row execute function private.legs_round_money();

drop trigger if exists a00_round_money on public.leg_financials;
create trigger a00_round_money
  before insert or update on public.leg_financials
  for each row execute function private.leg_financials_round_money();

drop trigger if exists a00_round_money on public.git_overrides;
create trigger a00_round_money
  before insert or update on public.git_overrides
  for each row execute function private.git_overrides_round_money();

-- the privileges of the trigger functions: private to the server
revoke all on function private.loads_round_money() from public, anon, authenticated;
revoke all on function private.transporter_vehicles_round_money() from public, anon, authenticated;
revoke all on function private.legs_round_money() from public, anon, authenticated;
revoke all on function private.leg_financials_round_money() from public, anon, authenticated;
revoke all on function private.git_overrides_round_money() from public, anon, authenticated;

-- --- 5.6 the view of the margins is created again, exactly as it was ------
create view public.leg_margins as
  select f.leg_id,
         l.load_id,
         ( f.customer_rate_share
           * (case when f.customer_currency = 'USD' then f.usd_zar_rate else 1 end)
           - f.transporter_cost
           * (case when f.cost_currency = 'USD' then f.usd_zar_rate else 1 end)
         )::numeric as margin_zar
    from public.leg_financials f
    join public.legs l on l.id = f.leg_id
   where private.current_app_role() in ('finance', 'management');

alter view public.leg_margins set (security_invoker = true);

comment on view public.leg_margins is
  'The margin of a leg in ZAR - visible to finance and management only. The view runs with the rights of the reader (security_invoker), so the grants and the row level security of the base tables apply to the reader as well.';

grant select on public.leg_margins to authenticated;

-- ===========================================================================
-- 6 - M2: THE NO-NEGATIVES OF THE TWO COPIED COLUMNS
-- ===========================================================================
--
-- THE ROOT CAUSE
--   public.legs.git_snapshot_cover_limit_zar and
--   public.git_overrides.granted_cover_limit_zar are COPIES of money columns
--   that carry a rule of the no-negatives:
--
--     * the snapshot of a leg is the cover of the truck of the leg - and
--       public.transporter_vehicles.git_cover_limit_zar carries the rule
--       (transporter_vehicles_cover_limit_check);
--     * the granted cover of an override is the cover of the truck of the
--       grant - and the granted VALUE of the same row carries the rule
--       (git_overrides_granted_value_check).
--
--   The two copies were added WITHOUT a rule of their own: a direct write
--   could store -0.01 (private.round_zar(-0.005) gives -0.01) or any other
--   negative cover - and the database said nothing about it.
--
-- THE TWO CHECKS - the same shape as loads_load_value_zar_check and
-- transporter_vehicles_cover_limit_check, and the same names
-- (<table>_<column>_check):
--
--   legs_git_snapshot_cover_limit_zar_check:
--     git_snapshot_cover_limit_zar is null
--     or (git_snapshot_cover_limit_zar >= 0
--         and git_snapshot_cover_limit_zar < 'Infinity')
--
--   git_overrides_granted_cover_limit_zar_check:
--     granted_cover_limit_zar is null
--     or (granted_cover_limit_zar >= 0
--         and granted_cover_limit_zar < 'Infinity')
--
--   A NULL stays ALLOWED: a leg without a cover and an override without a
--   cover are both legal.
--
-- THE NaN - THE FINDING OF THE DATABASE (and it is NOT what it looks like)
--   PostgreSQL ranks a NaN ABOVE every number:
--
--     'NaN'::numeric >= 0            is TRUE
--     'NaN'::numeric < 'Infinity'     is FALSE
--
--   A check that says ONLY ">= 0" would therefore ACCEPT a NaN.  The money
--   columns of the database do NOT accept one: their check says
--   ">= 0 AND < 'Infinity'" and the second half is FALSE for a NaN - so the
--   loads, the trucks, the financials and the granted value REFUSE a NaN.
--   The two new checks are written in the SAME shape, so a NaN is refused
--   exactly as it is in the other money columns.
--
--   The check of the two decimals (the section 5) lets a NaN through on
--   purpose: the audit of the delivered legs has to be able to SEE the NaN
--   cover of a legacy row.  That is why the legacy NaN row of the upgrade
--   test keeps its NaN - and why the check below stays NOT VALID there.
--
-- THE UPGRADE - the rows that are already there
--   The check is added NOT VALID: the rows that are already there are NOT
--   read by the ADD, so a legacy row that carries a negative cover (or a
--   NaN) does NOT make the migration fail.  The migration NEVER changes a
--   row - it only reports the rows that break the new rule.
--
--   A DO block validates the check WHEN no row violates it: a fresh install
--   and an upgrade of clean data both end with a VALIDATED check - and the
--   schema of the upgraded database is the schema of the fresh one (the
--   difference of the two pg_dump -s dumps is empty).
--
--   When rows DO violate it, the check stays NOT VALID - every NEW write is
--   checked all the same - and the migration raises a NOTICE that names the
--   count and the first ids of the rows that break it.  The audit of the
--   delivered legs (the section 4) reports those legs as well.
-- ===========================================================================

alter table public.legs
  drop constraint if exists legs_git_snapshot_cover_limit_zar_check;

alter table public.legs
  add constraint legs_git_snapshot_cover_limit_zar_check
  check (git_snapshot_cover_limit_zar is null
         or (git_snapshot_cover_limit_zar >= 0
             and git_snapshot_cover_limit_zar < 'Infinity'))
  not valid;

comment on constraint legs_git_snapshot_cover_limit_zar_check on public.legs is
  'the cover of the snapshot of a leg: it may not be negative and it may not be infinite - a NULL is a missing cover and it is allowed';

alter table public.git_overrides
  drop constraint if exists git_overrides_granted_cover_limit_zar_check;

alter table public.git_overrides
  add constraint git_overrides_granted_cover_limit_zar_check
  check (granted_cover_limit_zar is null
         or (granted_cover_limit_zar >= 0
             and granted_cover_limit_zar < 'Infinity'))
  not valid;

comment on constraint git_overrides_granted_cover_limit_zar_check on public.git_overrides is
  'the cover that the management granted: it may not be negative and it may not be infinite - a NULL is a missing cover and it is allowed';

-- --- 6.1 the validation of the two checks ---------------------------------
--
-- The check is validated WHEN no row breaks it.  A row that breaks it leaves
-- the check NOT VALID - the migration does NOT change the row and it does NOT
-- fail - and the NOTICE names the count and the first ids of the rows that
-- break it (the audit of the delivered legs reports the legs as well).
--
-- A NaN breaks the check as well: PostgreSQL ranks it above every number, so
-- 'NaN'::numeric < 'Infinity' is FALSE - the same as in the other money
-- columns.
-- ---------------------------------------------------------------------------
do $$
declare
  v_legs_count bigint;
  v_legs_ids   text;
  v_over_count bigint;
  v_over_ids   text;
begin
  select count(*) into v_legs_count
    from public.legs
   where git_snapshot_cover_limit_zar is not null
     and not (git_snapshot_cover_limit_zar >= 0
              and git_snapshot_cover_limit_zar < 'Infinity');

  if v_legs_count = 0 then
    alter table public.legs
      validate constraint legs_git_snapshot_cover_limit_zar_check;
  else
    select coalesce(string_agg(x.id::text, ', '), '') into v_legs_ids
      from (select id
              from public.legs
             where git_snapshot_cover_limit_zar is not null
               and not (git_snapshot_cover_limit_zar >= 0
                        and git_snapshot_cover_limit_zar < 'Infinity')
             order by id
             limit 50) x;
    raise notice 'cleanup 1: the check % stays NOT VALID - % leg(s) already carry a negative or a NaN cover - the first 50 leg ids: %',
      'legs_git_snapshot_cover_limit_zar_check', v_legs_count, v_legs_ids;
  end if;

  select count(*) into v_over_count
    from public.git_overrides
   where granted_cover_limit_zar is not null
     and not (granted_cover_limit_zar >= 0
              and granted_cover_limit_zar < 'Infinity');

  if v_over_count = 0 then
    alter table public.git_overrides
      validate constraint git_overrides_granted_cover_limit_zar_check;
  else
    select coalesce(string_agg(x.id::text, ', '), '') into v_over_ids
      from (select id
              from public.git_overrides
             where granted_cover_limit_zar is not null
               and not (granted_cover_limit_zar >= 0
                        and granted_cover_limit_zar < 'Infinity')
             order by id
             limit 50) x;
    raise notice 'cleanup 1: the check % stays NOT VALID - % override(s) already carry a negative or a NaN cover - the first 50 override ids: %',
      'git_overrides_granted_cover_limit_zar_check', v_over_count, v_over_ids;
  end if;
end
$$;

commit;
