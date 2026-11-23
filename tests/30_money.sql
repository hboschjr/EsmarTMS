-- plan: 125
-- tests/30_money.sql
--
-- THE MONEY OF HERMAN (the scope item M of the clean-up PR 1).
--
-- Herman's rule, in one sentence:
--   an amount is ROUNDED, never refused, to two decimals, and ONLY THE THIRD
--   DECIMAL DECIDES - five or more rounds up, anything below five is dropped
--   and NOTHING AFTER THE THIRD DECIMAL COUNTS.
--
-- The rule lives in ONE function of the database: private.round_zar(v numeric).
-- Everything else - the columns, the checks and the triggers - calls it, so
-- the rule can be swapped without touching anything else.
--
-- WHAT IS IN THIS FILE
--   M-1*   the function private.round_zar itself: it exists, its body is the
--          rule, it is IMMUTABLE, its search path is empty and no application
--          role may execute it;
--   M-2*   EVERY money column of the schema public: the stored value of the
--          eight amounts of Herman's rule (seven columns), the two amounts
--          that are NOT amounts (an Infinity and a -Infinity - both are
--          refused and nothing is stored), the three catalog facts of
--          every column (the plain numeric, the check of two decimals and
--          the trigger that rounds) and the rule of the no-negatives of
--          every column - and the gap query has to SEE a column that lost
--          its rule (M-2-14a);
--   M-3*   the catalog: NO money-like numeric column of the schema public is
--          left without the check and without the trigger - and the gap
--          query has to SEE a column that lost its trigger (M-3b);
--   M-4*   the conversion of a currency in SQL numeric (18.5 * 1.0335);
--   M-5*   the two columns that are NOT money: the rate of the currency
--          (leg_financials.usd_zar_rate) and the margin of the view
--          (leg_margins.margin_zar);
--   M-6*   the view of the margins: it is dropped and recreated by the
--          migration and it has to be the SAME view (the grants, the comment
--          and the security_invoker setting included);
--   M-7*   the NO-NEGATIVES of the TWO COPIED columns (the snapshot of a leg
--          and the granted cover of an override): a negative amount is
--          refused, a zero and a NULL are accepted, a NaN behaves like the
--          NaN of the other money columns and the catalog holds the two
--          checks - VALIDATED on a fresh database.
--
-- THE MONEY COLUMNS OF THE SCHEMA public (the catalog of the application):
--   public.loads.load_value_zar                numeric(14,2)
--   public.transporter_vehicles.git_cover_limit_zar      numeric(14,2)
--   public.legs.git_snapshot_cover_limit_zar    numeric(14,2)
--   public.leg_financials.customer_rate_share  numeric(14,2)
--   public.leg_financials.transporter_cost     numeric(14,2)
--   public.git_overrides.granted_value_zar      numeric  <- THE GAP
--   public.git_overrides.granted_cover_limit_zar numeric <- THE GAP
--
-- THE TWO COLUMNS THAT ARE NOT MONEY:
--   public.leg_financials.usd_zar_rate is a RATE (numeric(12,6)) and it is
--   left alone;  public.leg_margins.margin_zar is a VIEW and not a stored
--   column at all - it is left alone as well.
--
-- THE HOUSE RULES:
--   * every assertion decides on a STORED value, on a CATALOG fact or on a
--     REFUSAL - never on "no error" alone;
--   * a write that has to be refused may be refused with an error - the check
--     of the no-negatives or the guard of the table - and NOTHING may be
--     stored;
--   * every row is made up ("money fixture");
--   * the fixtures of the columns that the application may never write (the
--     snapshot of a leg, the granted cover of an override) are written with
--     the guard of the table switched off - and the guard is switched on again
--     IMMEDIATELY, in the same transaction.  This is a disposable test
--     database; the deployed database is never touched by this file.
--   * the guard that is switched off for a fixture is NEVER the trigger of
--     the rounding: the rounding has to happen.
-- ---------------------------------------------------------------------------
begin;
\ir helpers.sql
\ir pr3_helpers.sql
\ir seed.sql

-- ---------------------------------------------------------------------------
-- the helpers of this file
--
--   tap.m_run(p_sql)        - runs the statements of the text; 'ok' when every
--                              statement ran, 'refused: <the message>' when one
--                              of them was refused;
--   tap.m_read(p_sql)        - the single value of the query as text ('none'
--                              when the query has no row);
--   tap.m_case(p_write, p_read, p_expected, p_nothing, p_name)
--                            - the assertion of one amount: the write has to
--                              run and the STORED value has to be the
--                              expected one.  When the expected value is the
--                              word 'refused' the write has to be REFUSED and
--                              nothing may be stored;
--   tap.m_refused(p_write, p_restore, p_read, p_nothing, p_name)
--                            - the assertion of a REFUSAL: the write has to
--                              be refused and nothing may be stored;
--   tap.m_outcome(p_write, p_restore, p_read, p_nothing)
--                            - 'refused' when the write was refused and
--                              nothing was stored, 'stored: ...' when the
--                              write ran - the comparison of the BEHAVIOUR
--                              of two columns;
--   tap.m_id(p_prefix, p_ord, p_n)
--                            - the id of a fixture of this file ('3a' is the
--                              row itself, '3b' is the load of the row);
--   tap.m_column_ok(p_ord)   - the three catalog facts of a money column: the
--                              plain numeric, the check of two decimals and
--                              the trigger that rounds and fires FIRST.
-- ---------------------------------------------------------------------------
create or replace function tap.m_run(p_sql text) returns text
language plpgsql
as $$
declare
  v_parts text[];
  v_i     int;
begin
  v_parts := tap.statements(p_sql);
  for v_i in 1 .. coalesce(array_length(v_parts, 1), 0) loop
    execute v_parts[v_i];
  end loop;
  return 'ok';
exception
  when others then
    return 'refused: ' || regexp_replace(sqlerrm, '[\r\n]+', ' ', 'g');
end
$$;

create or replace function tap.m_read(p_sql text) returns text
language plpgsql
as $$
declare
  v_value text;
  v_rows  bigint;
begin
  execute 'select count(*) from (' || rtrim(p_sql, '; ') || ') as t' into v_rows;
  if v_rows = 0 then
    return 'none';
  end if;
  execute rtrim(p_sql, '; ') into v_value;
  return coalesce(v_value, 'null');
exception
  when others then
    return 'error: ' || regexp_replace(sqlerrm, '[\r\n]+', ' ', 'g');
end
$$;

create or replace function tap.m_case(p_write text, p_read text,
                                     p_expected text, p_nothing text,
                                     p_name text) returns text
language plpgsql
as $$
declare
  v_run  text;
  v_got  text;
begin
  v_run := tap.m_run(p_write);
  v_got := tap.m_read(p_read);

  if p_expected = 'refused' then
    if v_run like 'refused:%' and v_got = p_nothing then
      return 'ok - ' || p_name;
    end if;
    return 'not ok - ' || p_name
           || ' [expected a refusal and nothing stored, got ' || v_run
           || ' and ' || v_got || ']';
  end if;

  if v_run like 'refused:%' then
    return 'not ok - ' || p_name || ' [' || v_run || ']';
  end if;
  if v_got <> p_expected then
    return 'not ok - ' || p_name
           || ' [expected ' || p_expected || ', got ' || v_got || ']';
  end if;
  return 'ok - ' || p_name;
end
$$;

grant execute on all functions in schema tap to anon, authenticated, public;

-- ---------------------------------------------------------------------------
-- tap.m_refused(p_write, p_restore, p_read, p_nothing, p_name)
--                            - the assertion of a REFUSAL: the write has to
--                              be REFUSED and NOTHING may be stored.
--
-- Every statement of the write runs in its OWN subtransaction: a statement
-- that is refused is rolled back by itself - the fixtures that the write
-- made BEFORE it stay - and the guard that the fixture switched off is
-- switched on again by the restore (p_restore), whatever the write did.
--
-- The read decides on the STORED value: a write that RAN and stored a value
-- is not a refusal and the assertion says what was stored.
--
-- A missing object proves nothing: the statement never reached the rule
-- under test, so the assertion has to FAIL (the same rule as tap.throws).
-- ---------------------------------------------------------------------------
create or replace function tap.m_refused(p_write text, p_restore text,
                                         p_read text, p_nothing text,
                                         p_name text) returns text
language plpgsql
as $$
declare
  v_parts   text[];
  v_restore text[];
  v_i       int;
  v_run     text := 'ok';
  v_got     text;
begin
  v_parts := tap.statements(p_write);
  for v_i in 1 .. coalesce(array_length(v_parts, 1), 0) loop
    begin
      execute v_parts[v_i];
    exception
      when others then
        v_run := 'refused: ' || regexp_replace(sqlerrm, '[\r\n]+', ' ', 'g');
    end;
    exit when v_run like 'refused:%';
  end loop;

  -- the guard of the table is switched on again - ALWAYS and IMMEDIATELY
  v_restore := tap.statements(p_restore);
  for v_i in 1 .. coalesce(array_length(v_restore, 1), 0) loop
    execute v_restore[v_i];
  end loop;

  -- a missing object proves nothing: the statement never reached the rule
  -- under test, so the assertion has to fail
  if v_run ilike '%does not exist%' or v_run ilike 'undefined_table%'
     or v_run ilike 'undefined_column%' or v_run ilike 'undefined_function%'
     or v_run ilike 'undefined_object%' or v_run ilike 'undefined_parameter%' then
    return 'not ok - ' || p_name
           || ' [the statement failed because the object does not exist yet: '
           || v_run || ']';
  end if;

  v_got := tap.m_read(p_read);

  if v_run like 'refused:%' and v_got = p_nothing then
    return 'ok - ' || p_name;
  end if;
  return 'not ok - ' || p_name
         || ' [expected a refusal and nothing stored, got ' || v_run
         || ' and ' || v_got || ']';
end
$$;

grant execute on all functions in schema tap to anon, authenticated, public;

-- ---------------------------------------------------------------------------
-- tap.m_outcome(p_write, p_restore, p_read, p_nothing)
--                            - the OUTCOME of a write: 'refused' when the
--                              write was refused and nothing was stored,
--                              'stored: ...' when the write ran.
--
-- It is the comparison of the BEHAVIOUR of two columns: the outcome of the
-- column under test and the outcome of the reference column have to be the
-- same word - so the assertion does not say what the behaviour IS, it says
-- that the two columns behave alike.
--
-- Every statement of the write runs in its OWN subtransaction (the same
-- pattern as tap.m_refused) and the guard that the fixture switched off is
-- switched on again by the restore - whatever the write did.
-- ---------------------------------------------------------------------------
create or replace function tap.m_outcome(p_write text, p_restore text,
                                         p_read text, p_nothing text) returns text
language plpgsql
as $$
declare
  v_parts   text[];
  v_restore text[];
  v_i       int;
  v_run     text := 'ok';
  v_got     text;
begin
  v_parts := tap.statements(p_write);
  for v_i in 1 .. coalesce(array_length(v_parts, 1), 0) loop
    begin
      execute v_parts[v_i];
    exception
      when others then
        v_run := 'refused: ' || regexp_replace(sqlerrm, '[\r\n]+', ' ', 'g');
    end;
    exit when v_run like 'refused:%';
  end loop;

  -- the guard of the table is switched on again - ALWAYS and IMMEDIATELY
  v_restore := tap.statements(p_restore);
  for v_i in 1 .. coalesce(array_length(v_restore, 1), 0) loop
    execute v_restore[v_i];
  end loop;

  v_got := tap.m_read(p_read);

  if v_run like 'refused:%' and v_got = p_nothing then
    return 'refused';
  end if;
  return 'stored: ' || v_run || ' and ' || v_got;
end
$$;

grant execute on all functions in schema tap to anon, authenticated, public;

-- ---------------------------------------------------------------------------
-- tap.m_id(p_prefix, p_ord, p_n) - the id of a fixture of this file
--
--   '3a' is the row itself, '3b' is the load that carries the row and the
--   number is the number of the column (p_ord) and the number of the write
--   (p_n) - so every write of this file has its own ids.
-- ---------------------------------------------------------------------------
create or replace function tap.m_id(p_prefix text, p_ord int, p_n int) returns text
language sql
immutable
as $$
  select p_prefix || '000000-0000-4000-8000-'
         || lpad((p_ord * 100 + p_n)::text, 12, '0')
$$;

grant execute on all functions in schema tap to anon, authenticated, public;

-- ---------------------------------------------------------------------------
-- tap.m_round(p_value) - the value that private.round_zar gives, as text.
-- The function does not exist yet on the main branch: the answer is then
-- 'missing' and the assertion is a clean `not ok` - the file is never
-- aborted.
-- ---------------------------------------------------------------------------
create or replace function tap.m_round(p_value numeric) returns text
language plpgsql
as $$
declare
  v_result text;
begin
  if to_regprocedure('private.round_zar(numeric)') is null then
    return 'missing';
  end if;
  execute 'select private.round_zar($1)::text' using p_value into v_result;
  return v_result;
exception
  when others then
    return 'error: ' || regexp_replace(sqlerrm, '[\r\n]+', ' ', 'g');
end
$$;

grant execute on all functions in schema tap to anon, authenticated, public;


-- ---------------------------------------------------------------------------
-- THE DESCRIPTORS OF THE MONEY COLUMNS
--

--   ord      - the number of the column (the name of the assertions);
--   tbl      - the table of the column;
--   col      - the column itself;
--   write    - the statements that write the amount into a FRESH row (the
--              placeholders: %1$L the id of the row, %2$s the amount, %3$L
--              the id of the load of the fixture, %4$s the OTHER amount of
--              the same row);
--   read     - the query that reads the stored value back;
--   nothing  - what the read returns when NOTHING was stored ('none' when the
--              row is not there, 'null' when the row is there and the column
--              is empty);
--   neg5     - what happens when a NEGATIVE half cent is written: 'refused'
--              where a rule of the no-negatives exists, and the stored value
--              where no rule exists;
--   restore  - the statements that switch the guard of the table on again
--              (the guard that the fixture switched off has to be switched on
--              again IMMEDIATELY - also when the write was refused).
--
-- THE TWO COLUMNS THAT WERE COPIES OF A CHECKED MONEY COLUMN (and this was a
-- FACT of the catalog of today, not a rule that this file invents):
--   public.legs.git_snapshot_cover_limit_zar  - the snapshot of a leg is a COPY
--     of the cover of the truck of the leg (public.transporter_vehicles has a
--     rule of the no-negatives) and the column had NO check of its own: a
--     direct write could store -0.01 (the rule of the rounding gives -0.01 of
--     -0.005) or any other negative cover;
--   public.git_overrides.granted_cover_limit_zar - the granted cover is a COPY
--     of the cover of the truck of the grant and the column had NO check of
--     its own either.
-- Both columns carry their own rule of the no-negatives NOW (the section
-- M-7 of this file is the proof) - and the rule is the rule of the other
-- money columns: the check says ">= 0 AND < 'Infinity'".
--
-- The granted VALUE of an override has carried a check of the no-negatives
-- all along (git_overrides_granted_value_check) - and the guard of the table
-- refuses a negative one as well.
-- ---------------------------------------------------------------------------
create table if not exists tap.m_columns (
  ord     int primary key,
  tbl     text not null,
  col     text not null,
  write   text not null,
  read    text not null,
  nothing text not null,
  neg5    text not null,
  restore text not null
);

-- the table is created by THIS file and this file rolls its own transaction
-- back at the end - the table is therefore never left behind - the column is
-- added when it is missing, so that the file may be run on a database of an
-- older round as well
alter table tap.m_columns
  add column if not exists restore text not null default '';

insert into tap.m_columns (ord, tbl, col, write, read, nothing, neg5, restore) values
(1, 'loads',
    'load_value_zar',
    $w$insert into public.loads (id, kind, customer_id, load_value_zar, notes)
      values (%1$L, 'LC', 'c0000000-0000-4000-8000-000000000001', %2$s::numeric, 'money fixture')
      on conflict (id) do nothing;$w$,
    $w$select load_value_zar::text from public.loads where id = %1$L$w$,
    'none', 'refused', ''),

(2, 'transporter_vehicles',
    'git_cover_limit_zar',
    $w$insert into public.transporter_vehicles
       (id, transporter_id, registration, git_policy_number, git_insurer,
        git_cover_limit_zar, git_expiry, driver_licence_expiry)
     values (%1$L, 'b0000000-0000-4000-8000-000000000001', 'TEST-MONEY-%1$s',
             'GIT-MONEY-01', 'Test Insurer', %2$s::numeric,
             current_date + 3650, current_date + 900)
     on conflict (id) do nothing;$w$,
    $w$select git_cover_limit_zar::text from public.transporter_vehicles where id = %1$L$w$,
    'none', 'refused', ''),

(3, 'legs',
    'git_snapshot_cover_limit_zar',
    $w$alter table public.legs disable trigger legs_trg_delivered_lock;
      insert into public.loads (id, kind, customer_id, load_value_zar, notes)
        values (%3$L, 'LC', 'c0000000-0000-4000-8000-000000000001', 100.00, 'money fixture')
        on conflict (id) do nothing;
      insert into public.legs (id, load_id, seq, transporter_id, delivery_date, status)
        values (%1$L, %3$L, 1, 'b0000000-0000-4000-8000-000000000001',
                current_date + 10, 'planned')
        on conflict (id) do nothing;
      update public.legs set git_snapshot_cover_limit_zar = %2$s::numeric where id = %1$L;
      alter table public.legs enable trigger legs_trg_delivered_lock;$w$,
    $w$select git_snapshot_cover_limit_zar::text from public.legs where id = %1$L$w$,
    'null', 'refused',
    $w$alter table public.legs enable trigger legs_trg_delivered_lock;$w$),

(4, 'leg_financials',
    'customer_rate_share',
    $w$insert into public.loads (id, kind, customer_id, load_value_zar, notes)
        values (%3$L, 'LC', 'c0000000-0000-4000-8000-000000000001', 100.00, 'money fixture')
        on conflict (id) do nothing;
      insert into public.legs (id, load_id, seq, transporter_id, delivery_date, status)
        values (%1$L, %3$L, 1, 'b0000000-0000-4000-8000-000000000001',
                current_date + 10, 'planned')
        on conflict (id) do nothing;
      insert into public.leg_financials
        (leg_id, customer_rate_share, customer_currency, transporter_cost,
         cost_currency, entered_by)
      values (%1$L, %2$s::numeric, 'ZAR', %4$s::numeric, 'ZAR',
              'a0000000-0000-4000-8000-000000000003')
      on conflict (leg_id) do nothing;$w$,
    $w$select customer_rate_share::text from public.leg_financials where leg_id = %1$L$w$,
    'none', 'refused', ''),

(5, 'leg_financials',
    'transporter_cost',
    $w$insert into public.loads (id, kind, customer_id, load_value_zar, notes)
        values (%3$L, 'LC', 'c0000000-0000-4000-8000-000000000001', 100.00, 'money fixture')
        on conflict (id) do nothing;
      insert into public.legs (id, load_id, seq, transporter_id, delivery_date, status)
        values (%1$L, %3$L, 1, 'b0000000-0000-4000-8000-000000000001',
                current_date + 10, 'planned')
        on conflict (id) do nothing;
      insert into public.leg_financials
        (leg_id, customer_rate_share, customer_currency, transporter_cost,
         cost_currency, entered_by)
      values (%1$L, %4$s::numeric, 'ZAR', %2$s::numeric, 'ZAR',
              'a0000000-0000-4000-8000-000000000003')
      on conflict (leg_id) do nothing;$w$,
    $w$select transporter_cost::text from public.leg_financials where leg_id = %1$L$w$,
    'none', 'refused', ''),

(6, 'git_overrides',
    'granted_value_zar',
    $w$insert into public.loads (id, kind, customer_id, load_value_zar, notes)
        values (%3$L, 'LC', 'c0000000-0000-4000-8000-000000000001', 100.00, 'money fixture')
        on conflict (id) do nothing;
      insert into public.legs (id, load_id, seq, transporter_id, vehicle_id,
                              delivery_date, status)
        values (%1$L, %3$L, 1, 'b0000000-0000-4000-8000-000000000001',
                'f0000000-0000-4000-8000-000000000001', current_date + 10, 'planned')
        on conflict (id) do nothing;
      insert into public.git_overrides (id, leg_id, reason, granted_value_zar)
      values (%1$L, %1$L, 'A reason long enough for the money fixture', %2$s::numeric)
      on conflict (id) do nothing;$w$,
    $w$select granted_value_zar::text from public.git_overrides where id = %1$L$w$,
    'none', 'refused', ''),

(7, 'git_overrides',
    'granted_cover_limit_zar',
    $w$alter table public.git_overrides disable trigger git_overrides_trg_granted;
      insert into public.loads (id, kind, customer_id, load_value_zar, notes)
        values (%3$L, 'LC', 'c0000000-0000-4000-8000-000000000001', 100.00, 'money fixture')
        on conflict (id) do nothing;
      insert into public.legs (id, load_id, seq, transporter_id, vehicle_id,
                              delivery_date, status)
        values (%1$L, %3$L, 1, 'b0000000-0000-4000-8000-000000000001',
                'f0000000-0000-4000-8000-000000000001', current_date + 10, 'planned')
        on conflict (id) do nothing;
      insert into public.git_overrides
        (id, leg_id, reason, granted_value_zar, granted_cover_limit_zar)
      values (%1$L, %1$L, 'A reason long enough for the money fixture',
              100.00, %2$s::numeric)
      on conflict (id) do nothing;
      alter table public.git_overrides enable trigger git_overrides_trg_granted;$w$,
    $w$select granted_cover_limit_zar::text from public.git_overrides where id = %1$L$w$,
    'none', 'refused',
    $w$alter table public.git_overrides enable trigger git_overrides_trg_granted;$w$)
on conflict (ord) do update
   set tbl = excluded.tbl, col = excluded.col, write = excluded.write,
       read = excluded.read, nothing = excluded.nothing, neg5 = excluded.neg5,
       restore = excluded.restore;

grant select, insert, update, delete on tap.m_columns to anon, authenticated, public;

-- ---------------------------------------------------------------------------
-- THE TWO GAP QUERIES
--
--   tap.m_gap()          - the money-like numeric columns of the schema
--                          public that have NO check of the two decimals OR
--                          NO trigger of the rounding THAT RUNS - the gap of
--                          M-3a, as a list of "table.column" (empty when
--                          there is no gap);
--   tap.m_no_negatives()  - the money columns of the descriptors (the table
--                          tap.m_columns) that carry NO rule of the
--                          no-negatives OF THEIR OWN - the gap of M-2-14, as
--                          a list of "table.column" (empty when there is no
--                          gap).
--
--   The assertions and their DECOYS ask the SAME question through the SAME
--   function: the decoy drops a trigger or a check of the schema and the
--   gap query has to report the column that lost it.  A query that only
--   looks at the table of the column would not report it - and the decoy
--   would pass.
--
--   THE TWO PREDICATES ARE TIGHT (the root cause of the decoys):
--     * a column is a gap when it has NO check of the two decimals OR NO
--       trigger of the rounding - the two rules are two rules: a column
--       whose trigger was switched off does NOT round any more, even when
--       its check is still there (and a DISABLED trigger is a trigger that
--       does not run);
--     * the rule of the no-negatives is the rule of THAT column: the
--       constraint has to DEPEND on the column (pg_attribute.attnum in
--       pg_constraint.conkey) and it has to compare THAT column with a
--       ">=".  The rule of another column of the same table is not the rule
--       of this one.
-- ---------------------------------------------------------------------------
create or replace function tap.m_gap() returns text
language sql
stable
as $$
  select coalesce(string_agg(c.relname || '.' || a.attname, ',' order by c.relname, a.attname), '')
     from pg_attribute a
     join pg_class c on c.oid = a.attrelid
     join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind in ('r', 'p')
      and a.attnum > 0
      and not a.attisdropped
      and format_type(a.atttypid, a.atttypmod) like 'numeric%'
      and a.attname ~ '(_zar|_cost|_share|amount|price|value)$'
      and a.attname <> 'usd_zar_rate'
      and (
            not exists (
                  select 1 from pg_constraint con
                   where con.conrelid = c.oid
                     and con.conname = c.relname || '_' || a.attname || '_2dp'
                     and con.contype = 'c')
         or not exists (
                  select 1 from pg_trigger t
                    join pg_proc p on p.oid = t.tgfoid
                   where t.tgrelid = c.oid
                     and not t.tgisinternal
                     and t.tgenabled <> 'D'
                     and (t.tgtype & 2) = 2
                     and (t.tgtype & 1) = 1
                     and (t.tgtype & 4) = 4
                     and (t.tgtype & 16) = 16
                     and pg_get_functiondef(p.oid) ilike '%round_zar%')
      )
$$;

grant execute on all functions in schema tap to anon, authenticated, public;

create or replace function tap.m_no_negatives() returns text
language sql
stable
as $$
  select coalesce(string_agg(m.tbl || '.' || m.col, ',' order by m.ord), '')
     from tap.m_columns m
    where not exists (
            select 1
              from pg_attribute a
              join pg_class c on c.oid = a.attrelid
              join pg_namespace n on n.oid = c.relnamespace
             where n.nspname = 'public'
               and c.relname = m.tbl
               and a.attname = m.col
               and exists (
                     select 1
                       from pg_constraint con
                      where con.conrelid = c.oid
                        and con.contype = 'c'
                        and con.conkey @> array[a.attnum]
                        and strpos(pg_get_constraintdef(con.oid), m.col || ' >= ') > 0))
$$;

grant execute on all functions in schema tap to anon, authenticated, public;

-- ---------------------------------------------------------------------------
-- M-1 - THE FUNCTION private.round_zar
-- ---------------------------------------------------------------------------

-- M-1a - the function exists
select tap.ok(to_regprocedure('private.round_zar(numeric)') is not null,
  'M-1a: the function private.round_zar(numeric) exists');

-- M-1b - the body of the function IS the rule of Herman: the third decimal
-- decides and nothing after the third decimal counts
select tap.ok(
  (select regexp_replace(pg_get_functiondef(p.oid), '\s+', ' ', 'g')
     ilike '%select round(trunc(v, 3), 2)%'
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.proname = 'round_zar'),
  'M-1b: the body of private.round_zar is "select round(trunc(v, 3), 2)"');

-- M-1c - the function is IMMUTABLE
select tap.ok(
  (select p.provolatile = 'i'
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.proname = 'round_zar'),
  'M-1c: private.round_zar is IMMUTABLE');

-- M-1d - the search path of the function is empty
select tap.ok(
  (select p.proconfig @> array['search_path=""']
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.proname = 'round_zar'),
  'M-1d: the search path of private.round_zar is empty');

-- M-1e - NO application role may execute the function (the triggers of the
-- database call it - a client may not)
select tap.ok(
  (select not exists (
            select 1
              from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl
             where acl.privilege_type = 'EXECUTE'
               and acl.grantee in (0, 'anon'::regrole, 'authenticated'::regrole))
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.proname = 'round_zar'),
  'M-1e: no application role may execute private.round_zar');

-- M-1f - THE RULE ITSELF: eight amounts and the rate of a currency
select tap.ok(
  (select bool_and(tap.m_round(v) = e::text)
     from (values (1.005::numeric, 1.01::numeric),
                  (2.675, 2.68),
                  (1.045, 1.05),
                  (400000.125, 400000.13),
                  (1.00499, 1.00),
                  (1.00500, 1.01),
                  (1.0054999, 1.01),
                  (0.004999, 0.00),
                  (-0.004, 0.00),
                  (-0.005, -0.01),
                  (0.125, 0.13),
                  (0, 0.00)) as t(v, e)),
  'M-1f: private.round_zar rounds by the third decimal and drops the rest');

-- ---------------------------------------------------------------------------
-- M-2 - EVERY MONEY COLUMN: the eight amounts of Herman's rule
--
-- The name of an assertion is the number of the column, the number of the
-- amount and the column itself.
-- ---------------------------------------------------------------------------
select tap.m_case(
         format(c.write,
                '3a000000-0000-4000-8000-' || lpad((c.ord * 100 + v.n)::text, 12, '0'),
                v.value,
                '3b000000-0000-4000-8000-' || lpad((c.ord * 100 + v.n)::text, 12, '0'),
                '100.00'),
         format(c.read,
                '3a000000-0000-4000-8000-' || lpad((c.ord * 100 + v.n)::text, 12, '0')),
         v.expected,
         c.nothing,
         'M-2-' || lpad(c.ord::text, 2, '0') || '-' || lpad(v.n::text, 2, '0')
           || ': ' || c.tbl || '.' || c.col || ' stores ' || v.value
           || ' as ' || v.expected)
  from tap.m_columns c
  cross join (values (1, '1.005', '1.01'),
                     (2, '2.675', '2.68'),
                     (3, '1.045', '1.05'),
                     (4, '400000.125', '400000.13'),
                     (5, '1.00499', '1.00'),
                     (6, '1.00500', '1.01'),
                     (7, '-0.004', '0.00')) as v(n, value, expected);

-- the negative half cent: EVERY money column refuses it and nothing is
-- stored - the two columns that carry no rule of their own (the snapshot of
-- a leg and the granted cover of an override) carry one now (M-7)
select tap.m_refused(
         format(c.write,
                '3a000000-0000-4000-8000-' || lpad((c.ord * 100 + 8)::text, 12, '0'),
                '-0.005',
                '3b000000-0000-4000-8000-' || lpad((c.ord * 100 + 8)::text, 12, '0'),
                '100.00'),
         c.restore,
         format(c.read,
                '3a000000-0000-4000-8000-' || lpad((c.ord * 100 + 8)::text, 12, '0')),
         c.nothing,
         'M-2-' || lpad(c.ord::text, 2, '0')
           || '-08: ' || c.tbl || '.' || c.col
           || ' refuses the negative half cent')
  from tap.m_columns c;

-- ---------------------------------------------------------------------------
-- M-2-14 - EVERY money column carries a rule of the no-negatives
--
-- The rule is a CHECK constraint of the catalog that says ">= 0" - and EVERY
-- money column of the table of the descriptors carries one.  The two columns
-- that were COPIES of a checked money column (the snapshot of a leg and the
-- granted cover of an override) had NO rule of their own: that is the root
-- cause of the section M-7.
--
-- THE RULE IS THE RULE OF THE COLUMN
--   The constraint has to DEPEND on the column (pg_attribute.attnum is in
--   pg_constraint.conkey) and it has to compare THAT column with a ">=".
--   The rule of another column of the same table is not the rule of this
--   one - a table-wide question would say that every column of a table is
--   covered as soon as ONE of them carries a rule.
-- ---------------------------------------------------------------------------
select tap.ok(
  tap.m_no_negatives() = '',
  'M-2-14: every money column of the schema public carries a rule of the no-negatives');

-- ---------------------------------------------------------------------------
-- M-2-14a - THE GAP QUERY HAS TO SEE A COLUMN THAT LOST ITS RULE
--
-- THE DECOY
--   The rule of the no-negatives of the granted value
--   (git_overrides_granted_value_check) is dropped.  The constraint is a
--   part of the schema, so the drop is undone by the ROLLBACK TO the
--   savepoint below - the decoy never outlives its assertion.
--
--   The table still carries OTHER rules of the no-negatives - the check of
--   the reason (length(...) >= 10) and the check of the granted cover
--   (granted_cover_limit_zar >= 0) - so a query that asks only "does the
--   TABLE carry a rule of the no-negatives" still says yes and the damage
--   is invisible.
--
-- THE RULE
--   The rule of the no-negatives of a column is the rule of THAT column and
--   not the rule of any other column of the table: the gap query has to
--   report the column that lost its rule.
-- ---------------------------------------------------------------------------
savepoint m_2_14a_decoy;
alter table public.git_overrides drop constraint git_overrides_granted_value_check;
select tap.ok(
  tap.m_no_negatives() like '%git_overrides.granted_value_zar%',
  'M-2-14a: the gap query reports the money column that lost its rule of the no-negatives');
rollback to savepoint m_2_14a_decoy;

-- ---------------------------------------------------------------------------
-- M-2 - THE TWO VALUES THAT ARE NOT AMOUNTS: an Infinity and a -Infinity
--
-- BEFORE THIS MIGRATION the money columns were numeric(14,2) - and the TYPE
-- of the column refused an infinite value ("numeric field overflow"): an
-- Infinity was NOT storable and a -Infinity was not either.  A NaN WAS
-- storable - and it has to stay storable, because the audit of the delivered
-- legs has to be able to SEE a NaN cover (a NaN cover is a breach of the
-- invariant of the delivery and the report of the upgrade names it).
--
-- So the check of the two decimals may NOT accept an Infinity: it would
-- LOOSEN the storage of the column - and there is no legacy Infinity cover
-- that the check would have to hold (numeric(14,2) never accepted one).
--
-- EVERY money column of the schema public refuses an Infinity and a
-- -Infinity - and NOTHING is stored.
--
-- THE NUMBERS of a column: 01 to 07 are the seven amounts of the rule, 08 is
-- the negative half cent, 09 is the Infinity, 10 is the -Infinity and 11 to
-- 13 are the three facts of the CATALOG.  The number 14 is the rule of the
-- no-negatives of EVERY money column (one fact of the CATALOG of them all).
-- ---------------------------------------------------------------------------
select tap.m_refused(
         format(c.write,
                '3a000000-0000-4000-8000-' || lpad((c.ord * 100 + 9)::text, 12, '0'),
                '''Infinity''::numeric',
                '3b000000-0000-4000-8000-' || lpad((c.ord * 100 + 9)::text, 12, '0'),
                '100.00'),
         c.restore,
         format(c.read,
                '3a000000-0000-4000-8000-' || lpad((c.ord * 100 + 9)::text, 12, '0')),
         c.nothing,
         'M-2-' || lpad(c.ord::text, 2, '0')
           || '-09: ' || c.tbl || '.' || c.col
           || ' refuses an Infinity')
  from tap.m_columns c;

select tap.m_refused(
         format(c.write,
                '3a000000-0000-4000-8000-' || lpad((c.ord * 100 + 10)::text, 12, '0'),
                '''-Infinity''::numeric',
                '3b000000-0000-4000-8000-' || lpad((c.ord * 100 + 10)::text, 12, '0'),
                '100.00'),
         c.restore,
         format(c.read,
                '3a000000-0000-4000-8000-' || lpad((c.ord * 100 + 10)::text, 12, '0')),
         c.nothing,
         'M-2-' || lpad(c.ord::text, 2, '0')
           || '-10: ' || c.tbl || '.' || c.col
           || ' refuses a -Infinity')
  from tap.m_columns c;

-- ---------------------------------------------------------------------------
-- M-2 - THE THREE CATALOG FACTS OF EVERY MONEY COLUMN
--
--   a) the column is a PLAIN numeric (not numeric(14,2) any more) - the
--      typmod of the column rounded the amount by itself and the rule was
--      therefore in more than one place;
--   b) the check of the two decimals: the stored value has at most two
--      decimals and it fits the range of the old numeric(14,2);
--   c) the trigger that rounds and fires FIRST: the guards of the table have
--      to see the ROUNDED value.
-- ---------------------------------------------------------------------------
select tap.ok(
  (select format_type(a.atttypid, a.atttypmod) = 'numeric'
     from pg_attribute a join pg_class c on c.oid = a.attrelid
     join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = m.tbl and a.attname = m.col),
  'M-2-' || lpad(m.ord::text, 2, '0')
    || '-11: the column ' || m.tbl || '.' || m.col || ' is a plain numeric')
  from tap.m_columns m;

select tap.ok(
  (select count(*) = 1
     from pg_constraint con
     join pg_class c on c.oid = con.conrelid
     join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = m.tbl
      and con.conname = m.tbl || '_' || m.col || '_2dp'
      and con.contype = 'c'
      and con.convalidated
      and pg_get_constraintdef(con.oid) ilike '%' || m.col || '%'
      and pg_get_constraintdef(con.oid) ilike '%round(%'),
  'M-2-' || lpad(m.ord::text, 2, '0')
    || '-12: the check ' || m.tbl || '_' || m.col
    || '_2dp holds the stored value to two decimals')
  from tap.m_columns m;

select tap.ok(
  (select count(*) = 1
     from pg_trigger t
     join pg_class c on c.oid = t.tgrelid
     join pg_namespace n on n.oid = c.relnamespace
     join pg_proc p on p.oid = t.tgfoid
    where n.nspname = 'public'
      and c.relname = m.tbl
      and not t.tgisinternal
      and (t.tgtype & 2) = 2          -- BEFORE
      and (t.tgtype & 1) = 1          -- FOR EACH ROW
      and (t.tgtype & 4) = 4          -- INSERT
      and (t.tgtype & 16) = 16        -- UPDATE (the bits of pg_trigger.tgtype:
                                      -- 1 = ROW, 2 = BEFORE, 4 = INSERT,
                                      -- 8 = DELETE and 16 = UPDATE - see
                                      -- src/include/catalog/pg_trigger.h)
      and pg_get_functiondef(p.oid) ilike '%round_zar%'
      and not exists (
            select 1 from pg_trigger other
             where other.tgrelid = t.tgrelid
               and other.tgname <> t.tgname
               and not other.tgisinternal
               and (other.tgtype & 2) = 2
               and (other.tgtype & 1) = 1
               and other.tgname < t.tgname)),
  'M-2-' || lpad(m.ord::text, 2, '0')
    || '-13: the trigger that rounds ' || m.tbl || '.' || m.col
    || ' fires before every other trigger of the table')
  from tap.m_columns m;

-- ---------------------------------------------------------------------------
-- M-7 - THE NO-NEGATIVES OF THE TWO COPIED COLUMNS
--
-- THE ROOT CAUSE
--   public.legs.git_snapshot_cover_limit_zar and
--   public.git_overrides.granted_cover_limit_zar are COPIES of money columns
--   that carry a rule of the no-negatives:
--     * the snapshot of a leg is the cover of the truck of the leg, and
--       public.transporter_vehicles.git_cover_limit_zar carries the rule
--       (transporter_vehicles_cover_limit_check);
--     * the granted cover of an override is the cover of the truck of the
--       grant, and the granted VALUE of the same row carries the rule
--       (git_overrides_granted_value_check).
--   The two copies were added WITHOUT a rule of their own: a direct write
--   could store -0.01 (the rule of the rounding gives -0.01 of -0.005) or
--   any other negative cover.
--
-- WHAT THE TWO COLUMNS HAVE TO DO NOW
--   -0.005 and -1 are REFUSED and NOTHING is stored (M-7-XX-01 and -02);
--   0 and -0.004 (which rounds to 0.00) are accepted (M-7-XX-03 and -04);
--   NULL is accepted - a leg without a cover and an override without a cover
--   are both legal (M-7-XX-05);
--   a NaN behaves EXACTLY like the NaN of the other money columns
--   (M-7-XX-06);
--   the CATALOG holds the two checks and they are VALIDATED on a fresh
--   database (M-7-XX-07).  An upgrade of a database that carries a legacy
--   row which breaks them leaves them NOT VALID - the upgrade test
--   (tests/upgrade.sh) is the proof of that.
--
-- THE NaN - THE FINDING OF THE LOCAL DATABASE
--   PostgreSQL ranks a NaN ABOVE every number:
--     'NaN'::numeric >= 0         is TRUE
--     'NaN'::numeric < 'Infinity'  is FALSE
--   A check that says ONLY ">= 0" would therefore ACCEPT a NaN.  The money
--   columns of the database do NOT accept one: their check says
--   ">= 0 AND < 'Infinity'" and the second half is FALSE for a NaN - so a
--   NaN is REFUSED by the loads, the trucks, the financials and the granted
--   value.  The two new checks are written in the SAME shape, so a NaN is
--   refused exactly as it is in the other money columns.
--
-- THE NUMBERS of a column of this section: 01 is the negative half cent, 02
-- is the whole rander, 03 is the zero, 04 is the negative that rounds to
-- zero, 05 is the NULL, 06 is the NaN and 07 is the fact of the CATALOG.
-- ---------------------------------------------------------------------------

-- M-7-XX-01 - the negative half cent is REFUSED and nothing is stored
select tap.m_refused(
         format(c.write,
                tap.m_id('3a', c.ord, 21), '-0.005',
                tap.m_id('3b', c.ord, 22), '100.00'),
         c.restore,
         format(c.read, tap.m_id('3a', c.ord, 21)),
         c.nothing,
         'M-7-' || lpad(c.ord::text, 2, '0')
           || '-01: ' || c.tbl || '.' || c.col
           || ' refuses the negative half cent')
  from tap.m_columns c
 where c.ord in (3, 7)
 order by c.ord;

-- M-7-XX-02 - a WHOLE RANDER is refused as well and nothing is stored
select tap.m_refused(
         format(c.write,
                tap.m_id('3a', c.ord, 23), '-1',
                tap.m_id('3b', c.ord, 24), '100.00'),
         c.restore,
         format(c.read, tap.m_id('3a', c.ord, 23)),
         c.nothing,
         'M-7-' || lpad(c.ord::text, 2, '0')
           || '-02: ' || c.tbl || '.' || c.col
           || ' refuses a negative rander')
  from tap.m_columns c
 where c.ord in (3, 7)
 order by c.ord;

-- M-7-XX-03 - the ZERO is accepted and stored as 0.00
select tap.m_case(
         format(c.write,
                tap.m_id('3a', c.ord, 25), '0',
                tap.m_id('3b', c.ord, 26), '100.00'),
         format(c.read, tap.m_id('3a', c.ord, 25)),
         '0.00',
         c.nothing,
         'M-7-' || lpad(c.ord::text, 2, '0')
           || '-03: ' || c.tbl || '.' || c.col
           || ' accepts the zero')
  from tap.m_columns c
 where c.ord in (3, 7)
 order by c.ord;

-- M-7-XX-04 - the negative that rounds to ZERO is accepted and stored as
-- 0.00 (the rule of the rounding decides first, the check sees the 0.00)
select tap.m_case(
         format(c.write,
                tap.m_id('3a', c.ord, 27), '-0.004',
                tap.m_id('3b', c.ord, 28), '100.00'),
         format(c.read, tap.m_id('3a', c.ord, 27)),
         '0.00',
         c.nothing,
         'M-7-' || lpad(c.ord::text, 2, '0')
           || '-04: ' || c.tbl || '.' || c.col
           || ' accepts the negative that rounds to zero')
  from tap.m_columns c
 where c.ord in (3, 7)
 order by c.ord;

-- M-7-XX-05 - the NULL is accepted (a leg without a cover and an override
-- without a cover are both legal)
select tap.m_case(
         format(c.write,
                tap.m_id('3a', c.ord, 29), 'null',
                tap.m_id('3b', c.ord, 30), '100.00'),
         format(c.read, tap.m_id('3a', c.ord, 29)),
         'null',
         c.nothing,
         'M-7-' || lpad(c.ord::text, 2, '0')
           || '-05: ' || c.tbl || '.' || c.col
           || ' accepts the missing cover')
  from tap.m_columns c
 where c.ord in (3, 7)
 order by c.ord;

-- M-7-XX-06 - the NaN behaves like the NaN of the OTHER money columns
--
-- The reference is the first money column of the table (the value of a
-- load): the outcome of the write has to be the SAME word as the outcome of
-- the reference - so the assertion does not guess the behaviour, it proves
-- that the two columns behave alike.
select tap.ok(
  (select tap.m_outcome(
            format(c.write,
                   tap.m_id('3a', c.ord, 31), '''NaN''::numeric',
                   tap.m_id('3b', c.ord, 32), '100.00'),
            c.restore,
            format(c.read, tap.m_id('3a', c.ord, 31)),
            c.nothing)
        = tap.m_outcome(
            format(r.write,
                   tap.m_id('3a', r.ord, 31), '''NaN''::numeric',
                   tap.m_id('3b', r.ord, 32), '100.00'),
            r.restore,
            format(r.read, tap.m_id('3a', r.ord, 31)),
            r.nothing)),
  'M-7-' || lpad(c.ord::text, 2, '0')
    || '-06: the NaN of ' || c.tbl || '.' || c.col
    || ' behaves like the NaN of the other money columns')
  from tap.m_columns c
  join tap.m_columns r on r.ord = 1
 where c.ord in (3, 7)
 order by c.ord;

-- M-7-XX-07 - the CATALOG holds the check and it is VALIDATED
--
-- The name of the check is the name of the other money checks:
-- <table>_<column>_check - and the check is VALIDATED on a fresh database
-- (a database that carries a legacy row which breaks it keeps the check NOT
-- VALID - the upgrade test is the proof of that).
select tap.ok(
  (select count(*) = 1
     from pg_constraint con
     join pg_class c on c.oid = con.conrelid
     join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = m.tbl
      and con.conname = m.tbl || '_' || m.col || '_check'
      and con.contype = 'c'
      and con.convalidated
      and pg_get_constraintdef(con.oid) ilike '%' || m.col || '%'
      and pg_get_constraintdef(con.oid) ilike '%>= %'
      and pg_get_constraintdef(con.oid) ilike '%Infinity%'),
  'M-7-' || lpad(m.ord::text, 2, '0')
    || '-07: the check ' || m.tbl || '_' || m.col
    || '_check holds the column to no negatives and it is VALIDATED')
  from tap.m_columns m
 where m.ord in (3, 7)
 order by m.ord;

-- ---------------------------------------------------------------------------
-- M-3 - THE CATALOG: NO money-like numeric column is left without the check
-- or without the trigger
--
-- The money-like columns are the ones whose name ends with _zar, _cost,
-- _share, amount, price or value - the rate of the currency (usd_zar_rate)
-- is not money and is left out on purpose.
--
-- The two rules are TWO rules: the check of the two decimals and the trigger
-- of the rounding.  A column that has lost ONE of them is a gap - the query
-- asks for the columns with NO check OR NO trigger of the rounding.
-- ---------------------------------------------------------------------------
select tap.ok(
  tap.m_gap() = '',
  'M-3a: every money-like numeric column of the schema public has its check and its trigger');

-- ---------------------------------------------------------------------------
-- M-3b - THE GAP QUERY HAS TO SEE A COLUMN THAT LOST ITS TRIGGER
--
-- THE DECOY
--   The trigger of the rounding of the legs (a00_round_money) is switched
--   off.  The trigger is a part of the schema, so the switch-off is undone
--   by the ROLLBACK TO the savepoint below - the decoy never outlives its
--   assertion.
--
--   The column of the snapshot of the leg still carries its check of the
--   two decimals - so a query that asks for "the column has NO check AND NO
--   trigger" says nothing and the damage is invisible.  A query that counts
--   a trigger that was switched off as a trigger says nothing either.
--
-- THE RULE
--   A column whose trigger of the rounding is gone IS a gap, even when its
--   check is still there: the gap query has to report it.  A trigger that is
--   DISABLED does not round any more - so it is not a trigger of the
--   rounding.
-- ---------------------------------------------------------------------------
savepoint m_3b_decoy;
alter table public.legs disable trigger a00_round_money;
select tap.ok(
  tap.m_gap() like '%legs.git_snapshot_cover_limit_zar%',
  'M-3b: the gap query reports the money-like column that lost its trigger of the rounding');
rollback to savepoint m_3b_decoy;

-- ---------------------------------------------------------------------------
-- M-4 - THE CONVERSION OF A CURRENCY HAPPENS IN SQL NUMERIC
--
-- 18.5 * 1.0335 = 19.11975 - and the amount that is stored is 19.12.
-- ---------------------------------------------------------------------------
select tap.ok(
  (select tap.m_round(18.5::numeric * 1.0335::numeric) = '19.12'),
  'M-4a: the conversion of a currency in SQL numeric stores 19.12');

select tap.m_case(
         format(c.write,
                '3a000000-0000-4000-8000-000000000001',
                '18.5::numeric * 1.0335::numeric',
                '3b000000-0000-4000-8000-000000000001',
                '100.00'),
         'select customer_rate_share::text from public.leg_financials where leg_id = ''3a000000-0000-4000-8000-000000000001''',
         '19.12',
         'none',
         'M-4b: the amount of a conversion is stored as 19.12')
  from tap.m_columns c where c.ord = 4;

-- ---------------------------------------------------------------------------
-- M-5 - THE TWO COLUMNS THAT ARE NOT MONEY
--
--   a) the rate of the currency stays a rate: numeric(12,6) and NOT rounded;
--   b) the margin of the view is not stored at all.
-- ---------------------------------------------------------------------------
select tap.ok(
  (select format_type(a.atttypid, a.atttypmod) = 'numeric(12,6)'
     from pg_attribute a join pg_class c on c.oid = a.attrelid
     join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'leg_financials'
      and a.attname = 'usd_zar_rate'),
  'M-5a: the rate leg_financials.usd_zar_rate is left alone (numeric(12,6))');

select tap.m_case(
         $w$insert into public.loads (id, kind, customer_id, load_value_zar, notes)
             values ('3b000000-0000-4000-8000-000000000002', 'LC',
                     'c0000000-0000-4000-8000-000000000001', 100.00, 'money fixture')
             on conflict (id) do nothing;
           insert into public.legs (id, load_id, seq, transporter_id, delivery_date, status)
             values ('3a000000-0000-4000-8000-000000000002',
                     '3b000000-0000-4000-8000-000000000002', 1,
                     'b0000000-0000-4000-8000-000000000001', current_date + 10, 'planned')
             on conflict (id) do nothing;
           insert into public.leg_financials
             (leg_id, customer_rate_share, customer_currency, transporter_cost,
              cost_currency, usd_zar_rate, rate_date, entered_by)
           values ('3a000000-0000-4000-8000-000000000002', 100.00, 'ZAR', 100.00, 'ZAR',
                   18.033500, current_date, 'a0000000-0000-4000-8000-000000000003')
           on conflict (leg_id) do nothing;$w$,
         $w$select usd_zar_rate::text from public.leg_financials
              where leg_id = '3a000000-0000-4000-8000-000000000002'$w$,
         '18.033500',
         'none',
         'M-5b: the rate of the currency is not rounded by the rule of the money');

select tap.ok(
  (select count(*) = 0
     from pg_attribute a join pg_class c on c.oid = a.attrelid
     join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p')
      and a.attnum > 0 and not a.attisdropped and a.attname = 'margin_zar'),
  'M-5c: the margin of a leg is a view and not a stored column');

select tap.ok(
  (select c.relkind = 'v'
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'leg_margins'),
  'M-5d: the margins of the legs are the view public.leg_margins');

-- ---------------------------------------------------------------------------
-- M-6 - THE VIEW OF THE MARGINS IS THE SAME VIEW AFTER THE MIGRATION
--
-- The migration drops the view (the columns of the financials change) and
-- recreates it: the grants, the comment and the security_invoker setting
-- have to be there again.
--
-- The margin of the seeded leg is the margin of the FINANCE role - the view
-- itself checks the role of the reader, so the reader of this assertion is
-- the finance of the seed.
-- ---------------------------------------------------------------------------
do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000001'); end $$;

select tap.ok(
  (select count(*) = 1
     from public.leg_margins
    where leg_id = '20000000-0000-4000-8000-000000000001'
      and margin_zar = 17500.00),
  'M-6a: the view of the margins still shows the margin of the seeded leg');

do $$ begin perform tap.logout(); end $$;

select tap.ok(
  (select coalesce((select reloptions from pg_class c
                      join pg_namespace n on n.oid = c.relnamespace
                     where n.nspname = 'public' and c.relname = 'leg_margins')
                  @> array['security_invoker=true'], false)),
  'M-6b: the view of the margins still runs with the rights of the reader');

select tap.ok(
  (select has_table_privilege('authenticated', 'public.leg_margins', 'SELECT')),
  'M-6c: the authenticated role may still read the view of the margins');

select tap.ok(
  (select obj_description('public.leg_margins'::regclass, 'pg_class') is not null
     and obj_description('public.leg_margins'::regclass, 'pg_class')
         ilike '%margin%'),
  'M-6d: the view of the margins still carries its comment');

-- this file ROLLS ITS TRANSACTION BACK, like every other file of the suite:
-- nothing of the fixtures of this file is left behind - the next file and the
-- next run find the database as they found it
rollback;
