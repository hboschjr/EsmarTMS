-- plan: 19
-- tests/07_legs_activation.sql
--
-- The leg count at activation and the rules around the legs of a load.
--
-- Rules proved by this file (brief PR1, "Leg count at activation"):
--   * a load may only be activated when it has the right number of legs:
--     an LC needs exactly one leg, an ML needs two or more and zero legs is
--     never enough;
--   * a draft may have fewer legs - the first leg of a draft ML can be saved;
--   * after the activation an LC does not get a second leg;
--   * (load_id, seq) is unique;
--   * a vehicle on a leg must belong to the transporter of that leg;
--   * related_load_id links a load to another load.
--
-- Users (tests/seed.sql):
--   a0000000-0000-4000-8000-000000000003  operations  (does all the work)
--
-- Loads this file creates (every one of them has its own id and a distinctive
-- notes value, so it can be found again):
--   e7000000-...-000000000001  LC, no leg at all
--   e7000000-...-000000000002  LC, two legs
--   e7000000-...-000000000003  ML, one leg
--   e7000000-...-000000000004  ML, two legs
--   e7000000-...-000000000005  LC, one leg
--   e7000000-...-000000000006  ML, draft, no leg yet
--   e7000000-...-000000000007  LC, activated (the second leg test)
--   e7000000-...-000000000008  LC, the vehicle of another transporter
--   e7000000-...-000000000009  LC, the duplicate (load_id, seq) test
--   e7000000-...-000000000010  LC, the source of the related_load_id link
--   e7000000-...-000000000011  LC, the target of the related_load_id link
--
-- The legs of those loads use the seeded transporter A and the seeded vehicle
-- v...001 (a valid GIT policy, cover 500000, expiry current_date + 3650); the
-- loads carry a load value of 50000, so every leg of them passes the GIT check.
--
-- House rules for this file:
--   * every statement that touches an application table runs INSIDE a helper,
--     so a missing table prints "not ok" instead of aborting the transaction;
--   * the role is switched with a DO block + perform tap.login(...), which keeps
--     the output free of extra result lines;
--   * the loads and the legs are inserted by operations, so the tests run with
--     the same rights the application has.

begin;
\ir helpers.sql
\ir seed.sql

do $$ begin perform tap.login('a0000000-0000-4000-8000-000000000003'); end $$;

-- ---------------------------------------------------------------------------
-- 1. setup: the eleven loads and the legs of those that start with one
-- ---------------------------------------------------------------------------
select tap.lives($sql$
  insert into public.loads (id, kind, customer_id, load_value_zar, notes)
  values ('e7000000-0000-4000-8000-000000000001', 'LC', 'c0000000-0000-4000-8000-000000000001', 50000.00, 't07 lc no legs'),
         ('e7000000-0000-4000-8000-000000000002', 'LC', 'c0000000-0000-4000-8000-000000000001', 50000.00, 't07 lc two legs'),
         ('e7000000-0000-4000-8000-000000000003', 'ML', 'c0000000-0000-4000-8000-000000000001', 50000.00, 't07 ml one leg'),
         ('e7000000-0000-4000-8000-000000000004', 'ML', 'c0000000-0000-4000-8000-000000000001', 50000.00, 't07 ml two legs'),
         ('e7000000-0000-4000-8000-000000000005', 'LC', 'c0000000-0000-4000-8000-000000000001', 50000.00, 't07 lc one leg'),
         ('e7000000-0000-4000-8000-000000000006', 'ML', 'c0000000-0000-4000-8000-000000000001', 50000.00, 't07 ml draft first leg'),
         ('e7000000-0000-4000-8000-000000000007', 'LC', 'c0000000-0000-4000-8000-000000000001', 50000.00, 't07 lc active'),
         ('e7000000-0000-4000-8000-000000000008', 'LC', 'c0000000-0000-4000-8000-000000000001', 50000.00, 't07 lc wrong vehicle'),
         ('e7000000-0000-4000-8000-000000000009', 'LC', 'c0000000-0000-4000-8000-000000000001', 50000.00, 't07 lc duplicate seq'),
         ('e7000000-0000-4000-8000-000000000010', 'LC', 'c0000000-0000-4000-8000-000000000001', 50000.00, 't07 lc related source'),
         ('e7000000-0000-4000-8000-000000000011', 'LC', 'c0000000-0000-4000-8000-000000000001', 50000.00, 't07 lc related target');

  insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
  values ('e6000000-0000-4000-8000-000000000011', 'e7000000-0000-4000-8000-000000000002', 1, 'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', current_date + 10),
         ('e6000000-0000-4000-8000-000000000012', 'e7000000-0000-4000-8000-000000000002', 2, 'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', current_date + 10),
         ('e6000000-0000-4000-8000-000000000021', 'e7000000-0000-4000-8000-000000000003', 1, 'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', current_date + 10),
         ('e6000000-0000-4000-8000-000000000031', 'e7000000-0000-4000-8000-000000000004', 1, 'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', current_date + 10),
         ('e6000000-0000-4000-8000-000000000032', 'e7000000-0000-4000-8000-000000000004', 2, 'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', current_date + 10),
         ('e6000000-0000-4000-8000-000000000041', 'e7000000-0000-4000-8000-000000000005', 1, 'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', current_date + 10),
         ('e6000000-0000-4000-8000-000000000051', 'e7000000-0000-4000-8000-000000000007', 1, 'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', current_date + 10),
         ('e6000000-0000-4000-8000-000000000081', 'e7000000-0000-4000-8000-000000000009', 1, 'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', current_date + 10);
$sql$, 'setup: created the eleven loads and the legs this file works with');

-- ---------------------------------------------------------------------------
-- 2. setup: the LC of the "second leg on an active LC" test is activated
-- ---------------------------------------------------------------------------
select tap.lives($sql$
  update public.loads
     set status = 'active'
   where id = 'e7000000-0000-4000-8000-000000000007';$sql$,
  'setup: activated the LC the second leg test works on');

-- ---------------------------------------------------------------------------
-- 3. an LC with 0 legs cannot be activated
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  update public.loads
     set status = 'active'
   where id = 'e7000000-0000-4000-8000-000000000001';$sql$,
  'leg|activ|row-level security|permission denied',
  'an LC with 0 legs cannot be activated');

-- ---------------------------------------------------------------------------
-- 4. an LC with 2 legs cannot be activated
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  update public.loads
     set status = 'active'
   where id = 'e7000000-0000-4000-8000-000000000002';$sql$,
  'leg|activ|row-level security|permission denied',
  'an LC with 2 legs cannot be activated');

-- ---------------------------------------------------------------------------
-- 5. an ML with 1 leg cannot be activated
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  update public.loads
     set status = 'active'
   where id = 'e7000000-0000-4000-8000-000000000003';$sql$,
  'leg|activ|row-level security|permission denied',
  'an ML with 1 leg cannot be activated');

-- ---------------------------------------------------------------------------
-- 6. an ML with 2 legs activates
-- ---------------------------------------------------------------------------
select tap.lives($sql$
  update public.loads
     set status = 'active'
   where id = 'e7000000-0000-4000-8000-000000000004';$sql$,
  'an ML with 2 legs can be activated');

select tap.is_count($sql$
  select count(*)
    from public.loads
   where id = 'e7000000-0000-4000-8000-000000000004'
     and status = 'active';$sql$,
  1,
  'the ML with 2 legs is active after the activation');

-- ---------------------------------------------------------------------------
-- 7. an LC with 1 leg activates
-- ---------------------------------------------------------------------------
select tap.lives($sql$
  update public.loads
     set status = 'active'
   where id = 'e7000000-0000-4000-8000-000000000005';$sql$,
  'an LC with 1 leg can be activated');

select tap.is_count($sql$
  select count(*)
    from public.loads
   where id = 'e7000000-0000-4000-8000-000000000005'
     and status = 'active';$sql$,
  1,
  'the LC with 1 leg is active after the activation');

-- ---------------------------------------------------------------------------
-- 8. a draft may have fewer legs: the first leg of a draft ML can be saved
-- ---------------------------------------------------------------------------
select tap.lives($sql$
  insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
  values ('e6000000-0000-4000-8000-000000000061', 'e7000000-0000-4000-8000-000000000006', 1,
          'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001',
          current_date + 10);$sql$,
  'a draft ML may save its first leg');

-- ---------------------------------------------------------------------------
-- 9. after the activation an LC does not get a second leg
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
  values ('e6000000-0000-4000-8000-000000000052', 'e7000000-0000-4000-8000-000000000007', 2,
          'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001',
          current_date + 10);$sql$,
  'leg|activ|row-level security|permission denied',
  'inserting a 2nd leg on an ACTIVE LC is refused');

-- ---------------------------------------------------------------------------
-- 10. (load_id, seq) is unique
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
  values ('e6000000-0000-4000-8000-000000000082', 'e7000000-0000-4000-8000-000000000009', 1,
          'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001',
          current_date + 10);$sql$,
  'duplicate|unique|row-level security|permission denied',
  'a duplicate (load_id, seq) is refused');

-- ---------------------------------------------------------------------------
-- 11. a vehicle on a leg must belong to the transporter of that leg
--     (v...002 belongs to transporter B, the leg belongs to transporter A)
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
  values ('e6000000-0000-4000-8000-000000000071', 'e7000000-0000-4000-8000-000000000008', 1,
          'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000002',
          current_date + 10);$sql$,
  'vehicle|transporter|belongs|mismatch|row-level security|permission denied',
  'a vehicle of another transporter is refused on a leg');

-- ---------------------------------------------------------------------------
-- 12. related_load_id links a load to another load
-- ---------------------------------------------------------------------------
select tap.is_true($sql$
  update public.loads
     set related_load_id = 'e7000000-0000-4000-8000-000000000011'
   where id = 'e7000000-0000-4000-8000-000000000010';
  select (select related_load_id from public.loads
           where id = 'e7000000-0000-4000-8000-000000000010')
       = 'e7000000-0000-4000-8000-000000000011';$sql$,
  'related_load_id can link a load to another load');

-- ===========================================================================
-- PR1 REVIEW ROUND 1 (Dennis, must-fixes 4 and 7) - the FAILING tests
--
-- Every R1-* assertion below FAILS on the schema of commit 21c54c1.  They are
-- the failing tests that the fix of the must-fixes has to make pass.
--
-- The rows of this section (created by the setup below):
--   e7000000-...-000000000012  LC worth 500 - the load of the low cover leg
--   e7000000-...-000000000013  LC worth 900000 - the load the leg may not
--                              be moved to
--   e7000000-...-000000000014  the LC of the "inserted as active" test
--   e7000000-...-000000000015  the ML of the "inserted as active" test
--   e6000000-...-000000000091  the leg with the vehicle of a 1 000 cover
--   e6000000-...-000000000092  the leg that may not be moved into the active LC
--
-- House rules of this section:
--   * a write that has to be REFUSED is checked on the state of the row: the
--     write may be rejected with an error or it may be ignored silently - in
--     both cases the row must not change.
-- ===========================================================================

select tap.lives($sql$
  insert into public.loads (id, kind, customer_id, load_value_zar, notes)
  values ('e7000000-0000-4000-8000-000000000012', 'LC', 'c0000000-0000-4000-8000-000000000001', 500.00, 't07 r1 small load'),
         ('e7000000-0000-4000-8000-000000000013', 'LC', 'c0000000-0000-4000-8000-000000000001', 900000.00, 't07 r1 big load');

  insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
  values ('e6000000-0000-4000-8000-000000000091', 'e7000000-0000-4000-8000-000000000012', 1,
          'b0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000006', current_date + 10),
         ('e6000000-0000-4000-8000-000000000092', 'e7000000-0000-4000-8000-000000000013', 2,
          'b0000000-0000-4000-8000-000000000001', null, current_date + 10);$sql$,
  'setup (R1): created the loads and the legs of the review tests');

-- ---------------------------------------------------------------------------
-- R1-4: a leg may not be moved to another load - the leg of a vehicle with a
--       cover of 1 000 may not be moved onto a load that is worth 900 000,
--       the GIT check may not be skipped that way
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    v_err  text;
    v_load uuid;
  begin
    begin
      update public.legs
         set load_id = 'e7000000-0000-4000-8000-000000000013'
       where id = 'e6000000-0000-4000-8000-000000000091';
    exception when others then
      v_err := sqlerrm;
    end;

    select load_id into v_load
      from public.legs
     where id = 'e6000000-0000-4000-8000-000000000091';

    if v_load is distinct from 'e7000000-0000-4000-8000-000000000012' then
      raise exception 'the leg was moved to another load anyway (load_id=%)', v_load;
    end if;

    raise exception 'refused: %', coalesce(v_err, 'the update was ignored');
  end $$;$sql$,
  'refused',
  'R1-4: a leg may not be moved to another load - the GIT check may not be skipped');

-- ---------------------------------------------------------------------------
-- R1-4: a leg may not be moved into an active LC - an activated LC keeps
--       exactly one leg
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    v_err  text;
    v_load uuid;
    v_legs bigint;
  begin
    begin
      update public.legs
         set load_id = 'e7000000-0000-4000-8000-000000000007'
       where id = 'e6000000-0000-4000-8000-000000000092';
    exception when others then
      v_err := sqlerrm;
    end;

    select load_id into v_load
      from public.legs
     where id = 'e6000000-0000-4000-8000-000000000092';

    select count(*) into v_legs
      from public.legs
     where load_id = 'e7000000-0000-4000-8000-000000000007';

    if v_load is distinct from 'e7000000-0000-4000-8000-000000000013' or v_legs <> 1 then
      raise exception 'the leg was moved into the active LC anyway (load_id=%, legs=%)', v_load, v_legs;
    end if;

    raise exception 'refused: %', coalesce(v_err, 'the update was ignored');
  end $$;$sql$,
  'refused',
  'R1-4: a leg may not be moved into an active LC - an activated LC keeps one leg');

-- ---------------------------------------------------------------------------
-- R1-7: a load may not be inserted as active - the activation checks (the leg
--       count and the GIT check) are skipped that way
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    v_err    text;
    v_status text;
  begin
    begin
      insert into public.loads (id, kind, status, customer_id, load_value_zar, notes)
      values ('e7000000-0000-4000-8000-000000000014', 'LC', 'active',
              'c0000000-0000-4000-8000-000000000001', 50000.00, 't07 r1 active lc');
    exception when others then
      v_err := sqlerrm;
    end;

    select status into v_status
      from public.loads
     where id = 'e7000000-0000-4000-8000-000000000014';

    if v_status = 'active' then
      raise exception 'the load was inserted as active anyway';
    end if;

    raise exception 'the load may not be inserted as active: %',
      coalesce(v_err, 'the load is stored as ' || coalesce(v_status, 'nothing'));
  end $$;$sql$,
  'the load may not be inserted as active',
  'R1-7: a load that is inserted as active is stored as a draft');

-- ---------------------------------------------------------------------------
-- R1-7: the same for an ML
-- ---------------------------------------------------------------------------
select tap.throws($sql$
  do $$
  declare
    v_err    text;
    v_status text;
  begin
    begin
      insert into public.loads (id, kind, status, customer_id, load_value_zar, notes)
      values ('e7000000-0000-4000-8000-000000000015', 'ML', 'active',
              'c0000000-0000-4000-8000-000000000001', 50000.00, 't07 r1 active ml');
    exception when others then
      v_err := sqlerrm;
    end;

    select status into v_status
      from public.loads
     where id = 'e7000000-0000-4000-8000-000000000015';

    if v_status = 'active' then
      raise exception 'the load was inserted as active anyway';
    end if;

    raise exception 'the load may not be inserted as active: %',
      coalesce(v_err, 'the load is stored as ' || coalesce(v_status, 'nothing'));
  end $$;$sql$,
  'the load may not be inserted as active',
  'R1-7: an ML that is inserted as active is stored as a draft');

rollback;
