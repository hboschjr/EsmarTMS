-- ---------------------------------------------------------------------------
-- web/e2e/seed.sql
--
-- The synthetic data of the browser tests of UI-1.
--
-- WHAT IT IS
--   Three loads with three legs, so that the browser tests can close a leg
--   and can close a load and can meet a refusal of the database:
--
--     'E2E deliver'   an active LC load with one active leg that CAN be
--                     delivered (a valid GIT cover above the value of the load)
--     'E2E cancel'    an active LC load with one active leg that CAN be
--                     cancelled
--     'E2E git-block' an active LC load whose leg CANNOT be delivered: the
--                     cover of its truck is below the value of the load, so
--                     the GIT invariant refuses the delivery with
--                     'GIT: load value exceeds cover'
--
--   And five more loads for the closing of a leg and of a load on the page
--   of the detail (M3 of the review of Dennis):
--
--     'E2E leg-deliver'    the LEG of the load may be delivered
--     'E2E leg-cancel'     the LEG of the load may be cancelled
--     'E2E detail-deliver' the LOAD may be delivered from the detail page
--     'E2E detail-cancel'  the LOAD may be cancelled from the detail page
--     'E2E mgmt-deliver'   MANAGEMENT delivers the LOAD from the list
--
--   And the money of the legs (UI-2B):
--
--     'E2E ui2b money'     an active ML with three active legs and a row of
--                          money on every leg: the money of ZAR, the money of
--                          USD with its rate and its day, and the money of
--                          another user that finance has locked
--
-- WHAT IT IS NOT
--   * no user and no auth row: the browser tests sign in with the test users
--     of Herman/Tommy (E2E_<ROLE>_EMAIL / E2E_<ROLE>_PASSWORD);
--   * no real name: every name is 'E2E Test ...';
--   * no money of the business: the values are round synthetic numbers.
--
-- HOW IT IS APPLIED
--   psql -h /tmp -p 54329 -U postgres -d tms_test -v ON_ERROR_STOP=1 \
--         -f web/e2e/seed.sql
--
--   The port is the port of the cluster of the machine: 54329 is the default
--   of scripts/test.sh, and the cluster of the box of Tommy runs on 54333
--   (PGHOST=/tmp PGPORT=54333 PGUSER=postgres).
--
--   It runs as postgres (the owner of the tables), after every migration.
--
-- IT TOPS UP AND IT DOES NOT DOUBLE
--   The seed may be applied again and again - the browser tests apply it
--   before every run - and the rows of the tests stay one row each:
--
--     * the shared rows - the customer, the transporter and the two trucks -
--       are LOOKED UP first and are inserted only when they are missing:
--
--         - the customer by its name and by its sage_code,
--         - the transporter by its name and by its sage_code - the one with
--           the LOWEST id, so that the seed always takes the SAME one,
--         - the trucks by their registration AND BY THE TRANSPORTER OF THE
--           SEED: a truck of the transporter of the seed and of no other one.
--
--     * every scenario inserts its load and its leg only when there is no
--       ACTIVE load with those notes whose legs are all active.
--
-- THE TRUCKS BELONG TO THE TRANSPORTER OF THE SEED
--   The build database holds what the OLD (not idempotent) seed left there:
--   SEVERAL 'E2E Test Transporter' rows with the same name and the same
--   sage_code, each of them with its own E2E-GOOD-01 and its own E2E-LOW-01
--   truck.  A seed that looks the trucks up by their REGISTRATION alone takes
--   the truck of ANOTHER transporter and the guard of the leg refuses the leg
--   with 'the vehicle does not belong to the transporter of the leg'.
--   The seed therefore takes the trucks of ITS OWN transporter and it makes
--   one for that transporter when that transporter has none.
--
-- IT TOUCHES ONLY THE ROWS THAT IT MAKES ITSELF
--   The seed never UPDATES and never DELETES a row that is locked (a
--   delivered or a cancelled row): a load that a test closed stays closed,
--   and the seed adds a NEW load for the scenario instead of touching the
--   closed one.  No trigger is disabled and the GIT invariant is never
--   bypassed.  The browser tests find their rows by the notes and take the
--   open one.
--
--   The rows that the seed makes itself, it finishes itself: the leg that
--   it has just inserted is made ACTIVE (the database has no trigger that
--   activates a leg) and the load that it has just inserted is made ACTIVE
--   too.
--
--   ONE DELETE, AND IT IS THE GRANT OF THE SEED ITSELF.  The scenario 'E2E
--   git-block' needs a grant that is VOIDED, and the voiding belongs to the
--   server: the guard of the grant refuses a client that writes voided_at.
--   The seed runs as postgres, the owner of the table, so it removes THE
--   GRANT THAT IT HAS JUST INSERTED for the leg of that scenario - and
--   nothing else.  No row of a test is ever deleted.
--
-- THE DATES OF THE GIT SCENARIOS HOLD RELATIVE TO TODAY
--   The seed created the truck E2E-SOON-01 once, with the expiry
--   current_date + 5, and the top-up only REUSED it by its registration
--   afterwards.  Five days later the expiry of that truck was in the past
--   and the scenario 'E2E ui2a git-delivery' refused the activation with
--   'GIT: policy expired' - and the browser test web/e2e/ui2a.spec.ts waits
--   for 'GIT: expires before delivery'.  The day of the leg of the scenario
--   'E2E ui2a git-expired' was in the past in the same way.
--
--   The seed therefore REFRESHES the dates of the two scenarios on every
--   top-up: the expiry of E2E-SOON-01 is today + 5, the day of the leg of
--   'E2E ui2a git-delivery' is today + 30 and the day of the leg of 'E2E
--   ui2a git-expired' is today + 10 - and the truck E2E-EXPIRED-01 stays
--   expired.  The load of a scenario is only touched while it is still a
--   DRAFT, and a date that is already the one of today is not written at
--   all: a top-up that finds the fixtures true writes NOTHING.
-- ---------------------------------------------------------------------------

begin;

do $$
declare
  v_customer    uuid;
  v_transporter uuid;
  v_truck_good  uuid;
  v_truck_low   uuid;
  v_load        uuid;
  v_leg         uuid;
  v_grant       uuid;
  v_notes       text;
begin
  -- -------------------------------------------------------------------------
  -- 1 - the shared rows: they are LOOKED UP first and inserted only when
  --     they are missing.  The seed tops up: it never makes a second
  --     customer, a second transporter or a second truck.
  -- -------------------------------------------------------------------------
  select c.id into v_customer
    from public.customers c
   where c.name = 'E2E Test Customer'
      or c.sage_code = 'E2E-CUST-001'
   order by c.created_at, c.id
   limit 1;

  if v_customer is null then
    insert into public.customers (id, name, sage_code, sage_name)
    values (gen_random_uuid(), 'E2E Test Customer', 'E2E-CUST-001', 'E2E Test Customer')
    returning id into v_customer;
  end if;

  -- the transporter of the seed: the one with the LOWEST id of the rows that
  -- carry the name or the sage_code of the tests.  The build database holds
  -- several of them (the old seed made one per run) - the seed always takes
  -- the same one, and the trucks below belong to THAT one.
  select t.id into v_transporter
    from public.transporters t
   where t.name = 'E2E Test Transporter'
      or t.sage_code = 'E2E-TR-001'
   order by t.id
   limit 1;

  if v_transporter is null then
    insert into public.transporters (id, name, sage_code, sage_name, status)
    values (gen_random_uuid(), 'E2E Test Transporter', 'E2E-TR-001', 'E2E Test Transporter', 'approved')
    returning id into v_transporter;
  end if;

  -- the good truck: a valid GIT policy whose cover is ABOVE the value of the
  -- loads (500000.00 against a load of 50000.00)
  --
  -- THE TRUCK BELONGS TO THE TRANSPORTER OF THE SEED: the lookup names the
  -- transporter, so that the truck of ANOTHER 'E2E Test Transporter' (the
  -- build database holds several of them) is never taken.  A leg with a
  -- truck of another transporter is refused by private.legs_guard() with
  -- 'the vehicle does not belong to the transporter of the leg'.
  select v.id into v_truck_good
    from public.transporter_vehicles v
   where v.registration = 'E2E-GOOD-01'
     and v.transporter_id = v_transporter
   order by v.id
   limit 1;

  if v_truck_good is null then
    insert into public.transporter_vehicles
      (id, transporter_id, registration, git_policy_number, git_insurer,
       git_cover_limit_zar, git_expiry, driver_licence_expiry)
    values (gen_random_uuid(), v_transporter, 'E2E-GOOD-01', 'E2E-GIT-GOOD-001',
            'E2E Test Insurer', 500000.00, current_date + 365, current_date + 900)
    returning id into v_truck_good;
  end if;

  -- the low truck: a valid GIT policy whose cover is BELOW the value of the
  -- load (1000.00 against a load of 50000.00) - the truck of the transporter
  -- of the seed, like the good one
  select v.id into v_truck_low
    from public.transporter_vehicles v
   where v.registration = 'E2E-LOW-01'
     and v.transporter_id = v_transporter
   order by v.id
   limit 1;

  if v_truck_low is null then
    insert into public.transporter_vehicles
      (id, transporter_id, registration, git_policy_number, git_insurer,
       git_cover_limit_zar, git_expiry, driver_licence_expiry)
    values (gen_random_uuid(), v_transporter, 'E2E-LOW-01', 'E2E-GIT-LOW-001',
            'E2E Test Insurer', 1000.00, current_date + 365, current_date + 900)
    returning id into v_truck_low;
  end if;

  -- -------------------------------------------------------------------------
  -- 2 - the scenarios on the GOOD truck: an active LC load with one active
  --     leg that may be delivered or cancelled, and the five loads of the
  --     closing of a leg and of a load on the page of the detail (M3).
  --
  --     The load is activated the way the application does it: the load is
  --     born draft, the leg is added and then the load is activated (the
  --     activation checks the leg count and the GIT policy of every leg).
  --
  --     The scenario is inserted only when there is no ACTIVE load with these
  --     notes whose legs are all active.  A load that a test delivered stays
  --     delivered and a NEW load is added for the scenario.
  -- -------------------------------------------------------------------------
  foreach v_notes in array array[
    'E2E deliver',
    'E2E cancel',
    'E2E leg-deliver',
    'E2E leg-cancel',
    'E2E detail-deliver',
    'E2E detail-cancel',
    'E2E mgmt-deliver'
  ] loop
    select l.id into v_load
      from public.loads l
     where l.notes = v_notes
       and l.status = 'active'
       and exists (select 1 from public.legs g where g.load_id = l.id)
       and not exists (
             select 1 from public.legs g
              where g.load_id = l.id
                and g.status is distinct from 'active'
           )
     order by l.created_at desc
     limit 1;

    if v_load is null then
      insert into public.loads (id, kind, customer_id, load_value_zar, notes)
      values (gen_random_uuid(), 'LC', v_customer, 50000.00, v_notes)
      returning id into v_load;

      insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
      values (gen_random_uuid(), v_load, 1, v_transporter, v_truck_good, current_date + 10)
      returning id into v_leg;

      -- the leg is active (the database has no trigger that activates a leg)
      update public.legs set status = 'active' where id = v_leg;

      update public.loads set status = 'active' where id = v_load;
    end if;
  end loop;

  -- -------------------------------------------------------------------------
  -- 3 - 'E2E git-block': an active LC load whose leg CANNOT be delivered.
  --
  -- The GIT invariant is the real one of the migrations: the value of the
  -- load may not be above the cover of the truck of the leg.  The way there:
  --
  --   a) the leg starts WITHOUT a truck - a draft load may have a leg
  --      without a truck, and the check of the GIT policy does not run on it;
  --   b) MANAGEMENT grants the load over the cover of the low truck: the
  --      grant of public.git_overrides is the server's own way of saying
  --      "this load goes over the cover of this truck on this day for this
  --      amount";
  --   c) the truck is assigned to the leg and the load is activated - both
  --      steps pass because the grant covers them;
  --   d) THE GRANT IS VOIDED.  The voiding belongs to the server (the
  --      migration of 20261122101100 and the guard of the grant refuse that
  --      a client writes voided_at), so the seed - which runs as postgres,
  --      the owner of the table - removes the grant of THIS leg.  The load
  --      keeps its value of 50000.00 and its truck keeps a cover of 1000.00.
  --
  -- The delivery of the leg is therefore refused by the database with
  -- 'GIT: load value exceeds cover' and the browser test shows that refusal
  -- unchanged.
  --
  -- As every other scenario, the load is inserted only when there is no
  -- ACTIVE load with these notes whose legs are all active.
  -- -------------------------------------------------------------------------
  select l.id into v_load
    from public.loads l
   where l.notes = 'E2E git-block'
     and l.status = 'active'
     and exists (select 1 from public.legs g where g.load_id = l.id)
     and not exists (
           select 1 from public.legs g
            where g.load_id = l.id
              and g.status is distinct from 'active'
         )
   order by l.created_at desc
   limit 1;

  if v_load is null then
    insert into public.loads (id, kind, customer_id, load_value_zar, notes)
    values (gen_random_uuid(), 'LC', v_customer, 50000.00, 'E2E git-block')
    returning id into v_load;

    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
    values (gen_random_uuid(), v_load, 1, v_transporter, null, current_date + 10)
    returning id into v_leg;

    update public.legs set status = 'active' where id = v_leg;

    insert into public.git_overrides
      (leg_id, reason, granted_vehicle_id, granted_value_zar, granted_delivery_date)
    values (v_leg, 'E2E seed: a synthetic management grant for the browser tests',
            v_truck_low, 50000.00, current_date + 10)
    returning id into v_grant;

    -- the truck is assigned under the grant
    update public.legs set vehicle_id = v_truck_low where id = v_leg;

    -- the load is activated under the grant
    update public.loads set status = 'active' where id = v_load;

    -- the grant is voided (see d above)
    delete from public.git_overrides where id = v_grant;
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 4 - THE FIXTURES OF UI-2A
--
-- WHAT THEY ARE
--   The synthetic rows that the browser tests of UI-2A need:
--
--   * a SECOND transporter ('E2E Test Transporter Two') with its own truck and
--     its own drivers - the pick-lists of the trucks and of the drivers are
--     filtered on the transporter, and a test needs two transporters to prove
--     that the list of the one is not the list of the other;
--   * three drivers - two of the transporter of the seed (one with a licence
--     number and one without) and one of the second transporter;
--   * the trucks of the refusals of the GIT: a truck without a policy, a
--     truck whose policy has expired and a truck whose policy expires before
--     the delivery date;
--   * the DRAFT loads of the activation: an LC without a leg, an LC with two
--     legs, an ML with one leg, an LC with a leg that is not complete, and
--     one load for every refusal of the GIT that the schema can really
--     produce;
--   * an LC and an ML that are ready to be activated - one good leg and two
--     good legs;
--   * an ACTIVE LC - the second leg of an activated LC is refused;
--   * a CLOSED load that carries the seven fields of BE-1 - the read of a
--     closed load.
--
-- THE REFUSAL 'GIT: invalid cover limit'
--   The schema refuses a cover that is a NaN or a negative amount (the
--   constraint transporter_vehicles_cover_limit_check), so the database can
--   NEVER produce that refusal.  The seed does not switch the constraint off
--   and it does not bypass the GIT invariant: the refusal is proved by the
--   MOCKED browser tests, where the fake of the database answers it.
--
-- THE NAMES
--   Every name is 'E2E Test ...' and every note starts with 'E2E '.  There is
--   no user, no auth row and no name of a person.
--
-- IT TOPS UP AND IT DOES NOT DOUBLE
--   The shared rows are looked up first.  A DRAFT load of a scenario is
--   inserted only when there is no draft load with those notes - a load that
--   a test activated is left alone and a NEW draft load is added for the
--   next run.  The CLOSED load is inserted only when there is none with
--   those notes: a closed load stays closed and the seed never touches it.
-- ---------------------------------------------------------------------------
do $$
declare
  v_customer        uuid;
  v_transporter     uuid;
  v_transporter_two  uuid;
  v_truck_good      uuid;
  v_truck_low       uuid;
  v_truck_nopol     uuid;
  v_truck_expired   uuid;
  v_truck_soon      uuid;
  v_driver_one      uuid;
  v_driver_two      uuid;
  v_driver_three    uuid;
  v_load            uuid;
  v_leg             uuid;
  v_leg1            uuid;
  v_leg2            uuid;
  v_leg3            uuid;
  -- the SYNTHETIC owners of the money of the legs (UI-2B): the seed makes no
  -- user and no auth row, so the rows of the money belong to users that do
  -- not exist.  The reader of the browser tests never sees them as his own.
  v_fin_owner       uuid := 'e2e00000-0000-4000-8000-000000000001';
  v_fin_other       uuid := 'e2e00000-0000-4000-8000-000000000002';
  v_grant           uuid;
  v_notes           text;
  -- the REFRESH of the dates of the two GIT scenarios (the top-up)
  v_scenario_notes    text;
  v_registration      text;
  v_expiry_offset     int;
  v_delivery_offset   int;
  v_stays_expired     boolean;
  v_truck_of_scenario uuid;
  v_expiry            date;
  v_delivery          date;
  v_needs_expiry      boolean;
  v_needs_delivery    boolean;
begin
  -- -------------------------------------------------------------------------
  -- 4.1 - the rows that the block above made: they are looked up again by
  --       their own names.
  -- -------------------------------------------------------------------------
  select c.id into v_customer
    from public.customers c
   where c.name = 'E2E Test Customer'
      or c.sage_code = 'E2E-CUST-001'
   order by c.created_at, c.id
   limit 1;

  select t.id into v_transporter
    from public.transporters t
   where t.name = 'E2E Test Transporter'
      or t.sage_code = 'E2E-TR-001'
   order by t.id
   limit 1;

  select v.id into v_truck_good
    from public.transporter_vehicles v
   where v.registration = 'E2E-GOOD-01'
     and v.transporter_id = v_transporter
   order by v.id
   limit 1;

  select v.id into v_truck_low
    from public.transporter_vehicles v
   where v.registration = 'E2E-LOW-01'
     and v.transporter_id = v_transporter
   order by v.id
   limit 1;

  -- -------------------------------------------------------------------------
  -- 4.2 - the SECOND transporter of the tests and his truck.
  -- -------------------------------------------------------------------------
  select t.id into v_transporter_two
    from public.transporters t
   where t.sage_code = 'E2E-TR-002'
   order by t.id
   limit 1;

  if v_transporter_two is null then
    insert into public.transporters (id, name, sage_code, sage_name, status)
    values (gen_random_uuid(), 'E2E Test Transporter Two', 'E2E-TR-002',
            'E2E Test Transporter Two', 'approved')
    returning id into v_transporter_two;
  end if;

  -- -------------------------------------------------------------------------
  -- 4.3 - the trucks of the refusals of the GIT.  Every one of them belongs
  --       to the transporter of the seed, so that the guard of the leg never
  --       refuses the leg with 'the vehicle does not belong to the
  --       transporter of the leg'.
  -- -------------------------------------------------------------------------
  select v.id into v_truck_nopol
    from public.transporter_vehicles v
   where v.registration = 'E2E-NOPOL-01'
     and v.transporter_id = v_transporter
   order by v.id
   limit 1;

  if v_truck_nopol is null then
    insert into public.transporter_vehicles
      (id, transporter_id, registration, git_policy_number, git_insurer,
       git_cover_limit_zar, git_expiry, driver_licence_expiry)
    values (gen_random_uuid(), v_transporter, 'E2E-NOPOL-01', null,
            'E2E Test Insurer', 500000.00, current_date + 365, current_date + 900)
    returning id into v_truck_nopol;
  end if;

  select v.id into v_truck_expired
    from public.transporter_vehicles v
   where v.registration = 'E2E-EXPIRED-01'
     and v.transporter_id = v_transporter
   order by v.id
   limit 1;

  if v_truck_expired is null then
    insert into public.transporter_vehicles
      (id, transporter_id, registration, git_policy_number, git_insurer,
       git_cover_limit_zar, git_expiry, driver_licence_expiry)
    values (gen_random_uuid(), v_transporter, 'E2E-EXPIRED-01', 'E2E-GIT-EXPIRED-001',
            'E2E Test Insurer', 500000.00, current_date - 10, current_date + 900)
    returning id into v_truck_expired;
  end if;

  select v.id into v_truck_soon
    from public.transporter_vehicles v
   where v.registration = 'E2E-SOON-01'
     and v.transporter_id = v_transporter
   order by v.id
   limit 1;

  if v_truck_soon is null then
    insert into public.transporter_vehicles
      (id, transporter_id, registration, git_policy_number, git_insurer,
       git_cover_limit_zar, git_expiry, driver_licence_expiry)
    values (gen_random_uuid(), v_transporter, 'E2E-SOON-01', 'E2E-GIT-SOON-001',
            'E2E Test Insurer', 500000.00, current_date + 5, current_date + 900)
    returning id into v_truck_soon;
  end if;

  -- -------------------------------------------------------------------------
  -- 4.4 - the drivers of the tests.
  -- -------------------------------------------------------------------------
  select d.id into v_driver_one
    from public.transporter_drivers d
   where d.transporter_id = v_transporter
     and d.licence_number = 'E2E-LIC-001'
   order by d.id
   limit 1;

  if v_driver_one is null then
    insert into public.transporter_drivers
      (id, transporter_id, full_name, licence_number, licence_expiry, phone)
    values (gen_random_uuid(), v_transporter, 'E2E Test Driver One', 'E2E-LIC-001',
            current_date + 900, null)
    returning id into v_driver_one;
  end if;

  select d.id into v_driver_two
    from public.transporter_drivers d
   where d.transporter_id = v_transporter
     and d.full_name = 'E2E Test Driver Two'
   order by d.id
   limit 1;

  if v_driver_two is null then
    insert into public.transporter_drivers
      (id, transporter_id, full_name, licence_number, licence_expiry, phone)
    values (gen_random_uuid(), v_transporter, 'E2E Test Driver Two', null,
            current_date + 900, null)
    returning id into v_driver_two;
  end if;

  select d.id into v_driver_three
    from public.transporter_drivers d
   where d.transporter_id = v_transporter_two
     and d.full_name = 'E2E Test Driver Three'
   order by d.id
   limit 1;

  if v_driver_three is null then
    insert into public.transporter_drivers
      (id, transporter_id, full_name, licence_number, licence_expiry, phone)
    values (gen_random_uuid(), v_transporter_two, 'E2E Test Driver Three', 'E2E-LIC-003',
            current_date + 900, null)
    returning id into v_driver_three;
  end if;

  -- -------------------------------------------------------------------------
  -- 4.5 - the DRAFT loads of the activation.
  --
  -- Every load of this list is inserted only when there is no DRAFT load
  -- with these notes: a load that a test activated stays activated and a NEW
  -- draft load is made for the next run.
  -- -------------------------------------------------------------------------
  -- the LC without a leg: 'activation refused: an LC needs exactly 1 leg,
  -- this load has 0'
  select l.id into v_load
    from public.loads l
   where l.notes = 'E2E ui2a lc-zero'
     and l.status = 'draft'
   order by l.created_at desc
   limit 1;

  if v_load is null then
    insert into public.loads (id, kind, customer_id, load_value_zar, notes)
    values (gen_random_uuid(), 'LC', v_customer, 50000.00, 'E2E ui2a lc-zero')
    returning id into v_load;
  end if;

  -- the LC with two legs: '... this load has 2'
  select l.id into v_load
    from public.loads l
   where l.notes = 'E2E ui2a lc-two'
     and l.status = 'draft'
   order by l.created_at desc
   limit 1;

  if v_load is null then
    insert into public.loads (id, kind, customer_id, load_value_zar, notes)
    values (gen_random_uuid(), 'LC', v_customer, 50000.00, 'E2E ui2a lc-two')
    returning id into v_load;

    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
    values (gen_random_uuid(), v_load, 1, v_transporter, v_truck_good, current_date + 10)
    returning id into v_leg;

    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
    values (gen_random_uuid(), v_load, 2, v_transporter, v_truck_good, current_date + 10)
    returning id into v_leg;
  end if;

  -- the ML with one leg: 'activation refused: an ML needs at least 2 legs,
  -- this load has 1'
  select l.id into v_load
    from public.loads l
   where l.notes = 'E2E ui2a ml-one'
     and l.status = 'draft'
   order by l.created_at desc
   limit 1;

  if v_load is null then
    insert into public.loads (id, kind, customer_id, load_value_zar, notes)
    values (gen_random_uuid(), 'ML', v_customer, 50000.00, 'E2E ui2a ml-one')
    returning id into v_load;

    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
    values (gen_random_uuid(), v_load, 1, v_transporter, v_truck_good, current_date + 10)
    returning id into v_leg;
  end if;

  -- the leg that is not complete: 'activation refused: leg 1 needs a
  -- transporter, a vehicle and a delivery date'
  select l.id into v_load
    from public.loads l
   where l.notes = 'E2E ui2a incomplete'
     and l.status = 'draft'
   order by l.created_at desc
   limit 1;

  if v_load is null then
    insert into public.loads (id, kind, customer_id, load_value_zar, notes)
    values (gen_random_uuid(), 'LC', v_customer, 50000.00, 'E2E ui2a incomplete')
    returning id into v_load;

    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
    values (gen_random_uuid(), v_load, 1, null, null, null)
    returning id into v_leg;
  end if;

  -- -------------------------------------------------------------------------
  -- 4.6 - the loads of the refusals of the GIT.
  --
  -- THE WAY THERE - THE SAME AS THE SCENARIO 'E2E git-block' ABOVE:
  --   a) the leg starts WITHOUT a truck - a draft load may have a leg without
  --      a truck and the check of the GIT does not run on it;
  --   b) MANAGEMENT grants the load over the cover of the truck of the
  --      scenario - the grant of public.git_overrides is the server's own way
  --      of saying "this load goes over the cover of this truck on this day
  --      for this amount";
  --   c) the truck is assigned to the leg - the step passes because the grant
  --      covers it;
  --   d) THE GRANT IS VOIDED - the voiding belongs to the server, so the
  --      seed - which runs as postgres, the owner of the table - removes THE
  --      GRANT THAT IT HAS JUST INSERTED and nothing else.
  --
  --   The activation of the load is then refused by the database with the
  --   refusal of the scenario and the browser test shows it unchanged.
  --
  -- THE REFUSALS THAT THE SCHEMA CAN NEVER PRODUCE
  --   'GIT: missing policy' - a truck without a policy may not be given to a
  --     leg: the grant that lets the assignment through has to name the live
  --     policy of the truck, and a truck without a policy has none.
  --   'GIT: missing load value' - a load whose value is NULL may not have a
  --     leg: the check of the GIT runs on the INSERT of the leg and it refuses
  --     the leg of a load that has no value.  A load without a value and
  --     without a leg is refused by the count of the legs first.
  --   'GIT: invalid cover limit' - the constraint
  --     transporter_vehicles_cover_limit_check refuses a cover that is a NaN
  --     or a negative amount.
  --   The seed does not switch a constraint off and it does not bypass the
  --   GIT invariant: those two refusals are proved by the MOCKED browser
  --   tests, where the fake of the database answers them.
  -- -------------------------------------------------------------------------
  -- the scenario 'E2E ui2a git-expired'
  select l.id into v_load
    from public.loads l
   where l.notes = 'E2E ui2a git-expired'
     and l.status = 'draft'
   order by l.created_at desc
   limit 1;

  if v_load is null then
    insert into public.loads (id, kind, customer_id, load_value_zar, notes)
    values (gen_random_uuid(), 'LC', v_customer, 50000.0, 'E2E ui2a git-expired')
    returning id into v_load;

    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
    values (gen_random_uuid(), v_load, 1, v_transporter, null, current_date + 10)
    returning id into v_leg;

    insert into public.git_overrides
      (leg_id, reason, granted_vehicle_id, granted_value_zar, granted_delivery_date)
    values (v_leg, 'E2E seed: a synthetic management grant for the browser tests',
            v_truck_expired, 50000.0, current_date + 10)
    returning id into v_grant;

    -- the truck is assigned under the grant
    update public.legs set vehicle_id = v_truck_expired where id = v_leg;

    -- the grant is voided (see d above)
    delete from public.git_overrides where id = v_grant;
  end if;

  -- the scenario 'E2E ui2a git-delivery'
  select l.id into v_load
    from public.loads l
   where l.notes = 'E2E ui2a git-delivery'
     and l.status = 'draft'
   order by l.created_at desc
   limit 1;

  if v_load is null then
    insert into public.loads (id, kind, customer_id, load_value_zar, notes)
    values (gen_random_uuid(), 'LC', v_customer, 50000.0, 'E2E ui2a git-delivery')
    returning id into v_load;

    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
    values (gen_random_uuid(), v_load, 1, v_transporter, null, current_date + 30)
    returning id into v_leg;

    insert into public.git_overrides
      (leg_id, reason, granted_vehicle_id, granted_value_zar, granted_delivery_date)
    values (v_leg, 'E2E seed: a synthetic management grant for the browser tests',
            v_truck_soon, 50000.0, current_date + 30)
    returning id into v_grant;

    -- the truck is assigned under the grant
    update public.legs set vehicle_id = v_truck_soon where id = v_leg;

    -- the grant is voided (see d above)
    delete from public.git_overrides where id = v_grant;
  end if;

  -- the scenario 'E2E ui2a git-over'
  select l.id into v_load
    from public.loads l
   where l.notes = 'E2E ui2a git-over'
     and l.status = 'draft'
   order by l.created_at desc
   limit 1;

  if v_load is null then
    insert into public.loads (id, kind, customer_id, load_value_zar, notes)
    values (gen_random_uuid(), 'LC', v_customer, 50000.0, 'E2E ui2a git-over')
    returning id into v_load;

    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
    values (gen_random_uuid(), v_load, 1, v_transporter, null, current_date + 10)
    returning id into v_leg;

    insert into public.git_overrides
      (leg_id, reason, granted_vehicle_id, granted_value_zar, granted_delivery_date)
    values (v_leg, 'E2E seed: a synthetic management grant for the browser tests',
            v_truck_low, 50000.0, current_date + 10)
    returning id into v_grant;

    -- the truck is assigned under the grant
    update public.legs set vehicle_id = v_truck_low where id = v_leg;

    -- the grant is voided (see d above)
    delete from public.git_overrides where id = v_grant;
  end if;

  -- -------------------------------------------------------------------------
  -- 4.6b - THE DATES OF THE GIT SCENARIOS HOLD RELATIVE TO TODAY
  --
  --   THE BOMB THAT THE TOP-UP DID NOT DEFUSE
  --     The seed created the truck E2E-SOON-01 ONCE, with the expiry
  --     current_date + 5, and the top-up only REUSED it by its registration
  --     afterwards.  Five days later the expiry of that truck is in the past
  --     and the scenario 'E2E ui2a git-delivery' refuses the activation with
  --     'GIT: policy expired' - and the browser test web/e2e/ui2a.spec.ts
  --     waits for 'GIT: expires before delivery'.  The day of the leg of
  --     'E2E ui2a git-expired' is in the past in the same way.
  --
  --   THE SEED REFRESHES THE DATES
  --     On every top-up the seed writes the dates of the two scenarios, so
  --     that they hold relative to TODAY:
  --
  --       E2E-SOON-01               the expiry is today + 5
  --       'E2E ui2a git-delivery'   the day of the leg is today + 30
  --       'E2E ui2a git-expired'    the day of the leg is today + 10 and the
  --                                 truck E2E-EXPIRED-01 stays expired
  --
  --     The seed never deletes a row and it never touches a row that is not
  --     its own: the load of a scenario is only touched while it is still a
  --     DRAFT - a load that a test closed stays closed and the seed makes a
  --     new one for the scenario.
  --
  --   THE ORDER OF THE WRITES, AND WHY
  --     The two scenarios BREAK the GIT on purpose - the expiry of the truck
  --     is before the day of the leg - and the guards of the database judge
  --     every one of these writes:
  --
  --       1. the truck goes OFF the leg: the load is still a draft, so the
  --          truck may be cleared, and a truck that is on no leg is not
  --          judged by the guard of the vehicle;
  --       2. the expiry of the truck is written - the guard of the vehicle
  --          re-checks the legs of the truck and it has none;
  --       3. the day of the leg is written: a leg of a draft load without a
  --          truck carries no cover, so the check of the GIT leaves it alone;
  --       4. the truck goes BACK on the leg under a grant of the seed - the
  --          grant is the way the seed has always made these legs - and the
  --          grant is taken away again, exactly as the seed does when it
  --          creates the scenario.
  --
  --     No trigger is switched off and the GIT invariant is not bypassed.
  --     When the dates of a scenario are already the ones of today, the seed
  --     writes NOTHING: the top-up stays a top-up.
  -- -------------------------------------------------------------------------
  for v_scenario_notes, v_registration, v_expiry_offset, v_delivery_offset,
      v_stays_expired in
    select *
      from (values
              ('E2E ui2a git-delivery', 'E2E-SOON-01',     5, 30, false),
              ('E2E ui2a git-expired',  'E2E-EXPIRED-01', -1, 10, true)
            ) as t(notes, registration, expiry_offset, delivery_offset,
                   stays_expired)
  loop
    -- the load of the scenario - ONLY while it is still a draft
    select l.id into v_load
      from public.loads l
     where l.notes = v_scenario_notes
       and l.status = 'draft'
     order by l.created_at desc
     limit 1;

    if v_load is null then
      continue;
    end if;

    -- the leg of the scenario
    select g.id into v_leg
      from public.legs g
     where g.load_id = v_load
     order by g.seq
     limit 1;

    if v_leg is null then
      continue;
    end if;

    -- the truck of the scenario: the one of the transporter of the seed
    select v.id into v_truck_of_scenario
      from public.transporter_vehicles v
     where v.registration = v_registration
       and v.transporter_id = v_transporter
     order by v.id
     limit 1;

    if v_truck_of_scenario is null then
      continue;
    end if;

    select v.git_expiry into v_expiry
      from public.transporter_vehicles v
     where v.id = v_truck_of_scenario;

    select g.delivery_date into v_delivery
      from public.legs g
     where g.id = v_leg;

    -- DOES THE SCENARIO NEED A NEW DATE?
    --   the truck of 'E2E ui2a git-expired' STAYS expired: its expiry is
    --   written only when the truck is not expired yet
    if v_stays_expired then
      v_needs_expiry := not (v_expiry < current_date);
    else
      v_needs_expiry := (v_expiry is distinct from current_date + v_expiry_offset);
    end if;

    v_needs_delivery := (v_delivery is distinct from current_date + v_delivery_offset);

    if not v_needs_expiry and not v_needs_delivery then
      continue;
    end if;

    -- 1 - the truck goes off the leg
    update public.legs
       set vehicle_id = null
     where id = v_leg
       and vehicle_id is not null;

    -- 2 - the expiry of the truck
    if v_needs_expiry then
      update public.transporter_vehicles
         set git_expiry = current_date + v_expiry_offset
       where id = v_truck_of_scenario;
    end if;

    -- 3 - the day of the leg
    if v_needs_delivery then
      update public.legs
         set delivery_date = current_date + v_delivery_offset
       where id = v_leg;
    end if;

    -- 4 - the truck goes back on the leg, under a grant of the seed
    insert into public.git_overrides (leg_id, reason, granted_vehicle_id)
    values (v_leg, 'E2E seed: a synthetic management grant for the browser tests',
            v_truck_of_scenario)
    returning id into v_grant;

    update public.legs
       set vehicle_id = v_truck_of_scenario
     where id = v_leg;

    delete from public.git_overrides where id = v_grant;
  end loop;

  -- -------------------------------------------------------------------------
  -- 4.7 - the loads that MAY be activated: an LC with one good leg and an ML
  --       with two good legs.
  -- -------------------------------------------------------------------------
  select l.id into v_load
    from public.loads l
   where l.notes = 'E2E ui2a valid-lc'
     and l.status = 'draft'
   order by l.created_at desc
   limit 1;

  if v_load is null then
    insert into public.loads (id, kind, customer_id, load_value_zar, notes)
    values (gen_random_uuid(), 'LC', v_customer, 50000.00, 'E2E ui2a valid-lc')
    returning id into v_load;

    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
    values (gen_random_uuid(), v_load, 1, v_transporter, v_truck_good, current_date + 10)
    returning id into v_leg;
  end if;

  select l.id into v_load
    from public.loads l
   where l.notes = 'E2E ui2a valid-ml'
     and l.status = 'draft'
   order by l.created_at desc
   limit 1;

  if v_load is null then
    insert into public.loads (id, kind, customer_id, load_value_zar, notes)
    values (gen_random_uuid(), 'ML', v_customer, 50000.00, 'E2E ui2a valid-ml')
    returning id into v_load;

    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
    values (gen_random_uuid(), v_load, 1, v_transporter, v_truck_good, current_date + 10)
    returning id into v_leg;

    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
    values (gen_random_uuid(), v_load, 2, v_transporter, v_truck_good, current_date + 10)
    returning id into v_leg;
  end if;

  -- -------------------------------------------------------------------------
  -- 4.8 - the OPEN load that carries the seven fields of BE-1 and the
  --       milestones of the timeline.  It is ACTIVE, so that a test may edit
  --       it and so that the fields of BE-1 survive a reload.
  --
  --       A test that edited the reference or the loadcon-sent instants
  --       leaves that load active, so the seed looks for a load that STILL
  --       has the fixture values and inserts a NEW one when it does not.
  --       The load that was edited is not touched.
  --
  --       The milestones are made only when the leg has none - the seed never
  --       touches a milestone that a test has added.
  -- -------------------------------------------------------------------------
  select l.id into v_load
    from public.loads l
   where l.notes = 'E2E ui2a open'
     and l.status = 'active'
     and l.customer_reference = 'E2E-REF-001'
     and l.loadcon_sent_to_transporter_at is null
     and l.loadcon_sent_to_customer_at is null
   order by l.created_at desc
   limit 1;

  if v_load is null then
    insert into public.loads
      (id, kind, customer_id, load_value_zar, notes, customer_reference,
       customer_request_details, commercial_requirements, depot, controller)
    values (gen_random_uuid(), 'LC', v_customer, 50000.00, 'E2E ui2a open',
            'E2E-REF-001', 'E2E test request details',
            'E2E test commercial requirements', 'E2E Test Depot',
            'E2E Test Controller')
    returning id into v_load;

    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
    values (gen_random_uuid(), v_load, 1, v_transporter, v_truck_good, current_date + 10)
    returning id into v_leg;

    update public.legs
       set status = 'active',
           loading_address = 'E2E Test Depot',
           offloading_address = 'E2E Test Port'
     where id = v_leg;

    update public.loads set status = 'active' where id = v_load;

    -- the timeline of the leg: two milestones that are NOT in the order of
    -- their instants - the screen orders them for the reader
    --
    -- THE CREATOR OF A MILESTONE BELONGS TO THE SERVER: the guard of the
    -- table writes auth.uid() and the column is NOT NULL.  The seed runs
    -- without a session, so it borrows a claim of a SYNTHETIC session for
    -- the moment of the insert - there is no user row and no auth row
    -- anywhere in the seed.
    perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001"}', true);

    if not exists (select 1 from public.leg_milestones m where m.leg_id = v_leg) then
      insert into public.leg_milestones
        (id, leg_id, milestone_type, occurred_at, comment, created_by)
      values (gen_random_uuid(), v_leg, 'offloaded', current_date + 5,
              'E2E test later milestone', gen_random_uuid());

      insert into public.leg_milestones
        (id, leg_id, milestone_type, occurred_at, comment, created_by)
      values (gen_random_uuid(), v_leg, 'loading', current_date + 1,
              'E2E test earlier milestone', gen_random_uuid());
    end if;

    -- the claim of the synthetic session is given back
    perform set_config('request.jwt.claims', '', true);
  end if;

  -- -------------------------------------------------------------------------
  -- 4.9 - the ACTIVE LC: the second leg of an activated LC is refused with
  --       'activation refused: an activated LC does not get another leg'.
  -- -------------------------------------------------------------------------
  select l.id into v_load
    from public.loads l
   where l.notes = 'E2E ui2a active-lc'
     and l.status = 'active'
   order by l.created_at desc
   limit 1;

  if v_load is null then
    insert into public.loads (id, kind, customer_id, load_value_zar, notes)
    values (gen_random_uuid(), 'LC', v_customer, 50000.00, 'E2E ui2a active-lc')
    returning id into v_load;

    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
    values (gen_random_uuid(), v_load, 1, v_transporter, v_truck_good, current_date + 10)
    returning id into v_leg;

    update public.legs set status = 'active' where id = v_leg;

    update public.loads set status = 'active' where id = v_load;
  end if;

  -- -------------------------------------------------------------------------
  -- 4.10 - the CLOSED load that carries the seven fields of BE-1: the read
  --        of a closed load and the proof that it has no form of the edit.
  --
  --        It is inserted only when there is none with these notes: a closed
  --        load stays closed and the seed never touches it.
  -- -------------------------------------------------------------------------
  select l.id into v_load
    from public.loads l
   where l.notes = 'E2E ui2a closed'
   order by l.created_at desc
   limit 1;

  if v_load is null then
    insert into public.loads
      (id, kind, customer_id, load_value_zar, notes, customer_reference,
       customer_request_details, commercial_requirements, depot, controller)
    values (gen_random_uuid(), 'LC', v_customer, 50000.00, 'E2E ui2a closed',
            'E2E-REF-CLOSED', 'E2E test closed request details',
            'E2E test closed commercial requirements', 'E2E Test Closed Depot',
            'E2E Test Closed Controller')
    returning id into v_load;

    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
    values (gen_random_uuid(), v_load, 1, v_transporter, v_truck_good, current_date + 10)
    returning id into v_leg;

    update public.legs set status = 'active' where id = v_leg;

    update public.loads set status = 'cancelled' where id = v_load;
  end if;

  -- -------------------------------------------------------------------------
  -- 4.11 - the MONEY of the legs (UI-2B): the fixtures of the money of a leg.
  --
  --        The load 'E2E ui2b money' is an ACTIVE ML with THREE active legs on
  --        the good truck, and every leg carries a row of money:
  --
  --          leg 1  the money of ZAR - the amounts are round and there is NO
  --                  rate: a money of ZAR only needs no rate at all
  --
  --          leg 2  the money of USD - the rate of the dollar, the day of the
  --                  rate and the source of it
  --
  --          leg 3  the money of ANOTHER user and LOCKED by finance - the lock
  --                  is the final word of finance and the user that entered
  --                  the row may not change it
  --
  --        THE OWNERSHIP IS SYNTHETIC
  --          The seed makes no user and no auth row - so the rows of the seed
  --          are entered by SYNTHETIC users.  The reader of the browser tests
  --          never sees them as his own, and operations sees NO row of the
  --          seed at all: the policy leg_financials_select gives operations
  --          only the rows that it entered itself.  The row of the reader is
  --          made by the reader himself, through the screen.
  --
  --        THE ROUNDING IS THE WORK OF THE DATABASE
  --          The amount of the first leg is inserted with THREE decimals and
  --          the trigger private.round_zar stores it with TWO: the browser
  --          never rounds an amount and the seed does not either.
  --
  --        IT TOPS UP AND IT DOES NOT DOUBLE
  --          The load is looked up by its notes, the legs by their number and
  --          the money by the leg - so a second apply of the seed changes
  --          NOTHING.
  -- -------------------------------------------------------------------------
  select l.id into v_load
    from public.loads l
   where l.notes = 'E2E ui2b money'
     and l.status = 'active'
   order by l.created_at desc
   limit 1;

  if v_load is null then
    -- an ML and not an LC: an LC needs exactly ONE leg and the money of the
    -- tests wants a leg for every fixture
    insert into public.loads (id, kind, customer_id, load_value_zar, notes)
    values (gen_random_uuid(), 'ML', v_customer, 50000.00, 'E2E ui2b money')
    returning id into v_load;

    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
    values (gen_random_uuid(), v_load, 1, v_transporter, v_truck_good, current_date + 10)
    returning id into v_leg1;

    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
    values (gen_random_uuid(), v_load, 2, v_transporter, v_truck_good, current_date + 10)
    returning id into v_leg2;

    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
    values (gen_random_uuid(), v_load, 3, v_transporter, v_truck_good, current_date + 10)
    returning id into v_leg3;

    -- the legs are active (the database has no trigger that activates a leg)
    update public.legs set status = 'active' where id in (v_leg1, v_leg2, v_leg3);

    update public.loads set status = 'active' where id = v_load;
  end if;

  select g.id into v_leg1 from public.legs g where g.load_id = v_load and g.seq = 1;
  select g.id into v_leg2 from public.legs g where g.load_id = v_load and g.seq = 2;
  select g.id into v_leg3 from public.legs g where g.load_id = v_load and g.seq = 3;

  -- the money of ZAR: the amounts are round and there is NO rate
  if v_leg1 is not null
     and not exists (select 1 from public.leg_financials f where f.leg_id = v_leg1) then
    insert into public.leg_financials
      (leg_id, customer_rate_share, customer_currency, transporter_cost,
       cost_currency, entered_by)
    values (v_leg1, 20000.005, 'ZAR', 15000.00, 'ZAR', v_fin_owner);
  end if;

  -- the money of USD: the rate of the dollar, the day of it and its source
  if v_leg2 is not null
     and not exists (select 1 from public.leg_financials f where f.leg_id = v_leg2) then
    insert into public.leg_financials
      (leg_id, customer_rate_share, customer_currency, transporter_cost,
       cost_currency, usd_zar_rate, rate_date, rate_source, entered_by)
    values (v_leg2, 40000.00, 'USD', 15000.00, 'ZAR', 18.250000, current_date,
            'E2E seed: the rate of the morning', v_fin_owner);
  end if;

  -- the money of ANOTHER user, LOCKED by finance
  if v_leg3 is not null
     and not exists (select 1 from public.leg_financials f where f.leg_id = v_leg3) then
    insert into public.leg_financials
      (leg_id, customer_rate_share, customer_currency, transporter_cost,
       cost_currency, entered_by)
    values (v_leg3, 30000.00, 'ZAR', 25000.00, 'ZAR', v_fin_other);

    -- THE LOCK OF FINANCE - it is set AFTER the insert, because the guard of
    -- the insert always clears the lock of a new row.  The update is the
    -- FIRST one of the row: the guard refuses a change of a row that is
    -- ALREADY locked by everybody but finance and management.
    update public.leg_financials
       set locked_at = now(), locked_by = v_fin_owner
     where leg_id = v_leg3;
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 5 - THE FIXTURES OF UI-3
--
-- WHAT THEY ARE
--   * 'E2E ui3 over-cover'  an ACTIVE ML with TWO legs on a DEDICATED truck
--     ('E2E-UI3-01') whose cover (1000.00) is BELOW the value of the load
--     (50000.00).  The delivery of that load is refused by the database with
--     'GIT: load value exceeds cover' - and MANAGEMENT grants the legs:
--     the grant of ONE leg does NOT carry the load (every leg is judged on
--     its own), and the grant of the SECOND leg lets the retry through.
--
--   * 'E2E ui3 closed'  a CANCELLED LC whose leg is cancelled with it, with
--     the SNAPSHOT of the GIT of its truck and the seven fields of BE-1: the
--     row that MANAGEMENT edits with a reason and that the roles that only
--     read never change.
--
-- THE DATES HOLD RELATIVE TO TODAY
--   The day of the legs is today + 10 and the expiry of the truck is
--   today + 365.
--
-- THE GRANT OF THE SEED - THE PATTERN OF THE SEED, NOT A NEW ONE
--   The leg of the over-cover scenario needs a grant of the seed to be put
--   on the truck and to be activated: the cover of the truck (1000.00) is
--   below the value of the load (50000.00) and the invariant of the GIT
--   refuses the truck and the activation without a grant that carries the
--   leg.
--
--   The grant of the FIRST leg is RETAINED and the grant of the SECOND leg
--   is removed - the very pattern of the scenario 'E2E git-block' above (the
--   voiding of a grant belongs to the server, so the seed - which runs as
--   postgres, the owner of the table - removes THE grant that it has just
--   inserted, and nothing else).  The load keeps its value and its truck
--   keeps its cover: the second leg is over the cover and the delivery of
--   the load is refused, while the grant of the first leg is there and
--   carries NOTHING.
--
--   WHY THE RETAINED GRANT IS NOT ENOUGH
--   A grant is bound to ONE leg, ONE truck, ONE day and ONE amount
--   (private.git_override_covers): the grant of the first leg does not carry
--   the second leg of the ML, and the delivery of the load is refused until
--   MANAGEMENT grants the second leg as well.
--
--   WHY THE GRANT MAY NOT BE MADE STALE BY THE POLICY OF THE TRUCK
--   The plan of UI-3 wanted the grant of the seed to be kept and to be made
--   stale by a change of the policy of the dedicated truck.  The database
--   refuses that change: private.vehicles_guard() is an AFTER UPDATE trigger
--   and it judges the legs of the open loads with the NEW policy of the
--   truck - the grant of the seed no longer matches and the invariant of the
--   GIT refuses the change with 'GIT: load value exceeds cover'.  The seed
--   therefore uses the pattern that it has always used - the one of the
--   scenario 'E2E git-block' - and the seed never disables a trigger.
--
-- IT TOPS UP AND IT DOES NOT DOUBLE
--   The load of the over-cover scenario is looked up by its notes (an ACTIVE
--   load whose legs are all active) and the load of the closed scenario by
--   its notes (any status): a load that a test closed stays closed and a NEW
--   load is added for the scenario.  The truck of the over-cover scenario is
--   looked up by its registration AND BY THE TRANSPORTER of the seed.
-- ---------------------------------------------------------------------------
do $$
declare
  v_customer        uuid;
  v_transporter     uuid;
  v_truck_good      uuid;
  v_truck_ui3       uuid;
  v_load            uuid;
  v_leg1            uuid;
  v_leg2            uuid;
  v_grant2          uuid;
begin
  -- the shared rows: they are looked up again by their own names
  select c.id into v_customer
    from public.customers c
   where c.name = 'E2E Test Customer'
      or c.sage_code = 'E2E-CUST-001'
   order by c.created_at, c.id
   limit 1;

  select t.id into v_transporter
    from public.transporters t
   where t.name = 'E2E Test Transporter'
      or t.sage_code = 'E2E-TR-001'
   order by t.id
   limit 1;

  select v.id into v_truck_good
    from public.transporter_vehicles v
   where v.registration = 'E2E-GOOD-01'
     and v.transporter_id = v_transporter
   order by v.id
   limit 1;

  -- the DEDICATED truck of the over-cover scenario: its cover (1000.00) is
  -- below the value of the load (50000.00), so the invariant of the GIT
  -- refuses the load without a grant.  It is the truck of the transporter of
  -- the seed - like every other truck of the seed.
  select v.id into v_truck_ui3
    from public.transporter_vehicles v
   where v.registration = 'E2E-UI3-01'
     and v.transporter_id = v_transporter
   order by v.id
   limit 1;

  if v_truck_ui3 is null then
    insert into public.transporter_vehicles
      (id, transporter_id, registration, git_policy_number, git_insurer,
       git_cover_limit_zar, git_expiry, driver_licence_expiry)
    values (gen_random_uuid(), v_transporter, 'E2E-UI3-01', 'E2E-GIT-UI3-001',
            'E2E Test Insurer', 1000.00, current_date + 365, current_date + 900)
    returning id into v_truck_ui3;
  end if;

  -- -------------------------------------------------------------------------
  -- 5.1 - 'E2E ui3 over-cover': the ACTIVE ML with TWO legs on the dedicated
  --       truck.  The delivery of the load is refused with 'GIT: load value
  --       exceeds cover' until MANAGEMENT grants the second leg.
  -- -------------------------------------------------------------------------
  select l.id into v_load
    from public.loads l
   where l.notes = 'E2E ui3 over-cover'
     and l.status = 'active'
     and exists (select 1 from public.legs g where g.load_id = l.id)
     and not exists (
           select 1 from public.legs g
            where g.load_id = l.id
              and g.status is distinct from 'active'
         )
   order by l.created_at desc
   limit 1;

  if v_load is null then
    insert into public.loads (id, kind, customer_id, load_value_zar, notes)
    values (gen_random_uuid(), 'ML', v_customer, 50000.00, 'E2E ui3 over-cover')
    returning id into v_load;

    -- the legs start WITHOUT a truck: a draft load may have a leg without a
    -- truck and the check of the GIT does not run on it
    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
    values (gen_random_uuid(), v_load, 1, v_transporter, null, current_date + 10)
    returning id into v_leg1;

    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
    values (gen_random_uuid(), v_load, 2, v_transporter, null, current_date + 10)
    returning id into v_leg2;

    update public.legs set status = 'active' where id in (v_leg1, v_leg2);

    -- the grant of the FIRST leg: it is RETAINED and it carries nothing of the
    -- second leg of the ML
    insert into public.git_overrides
      (leg_id, reason, granted_vehicle_id, granted_value_zar, granted_delivery_date)
    values (v_leg1, 'E2E seed: a synthetic management grant for the browser tests',
            v_truck_ui3, 50000.00, current_date + 10);

    -- the grant of the SECOND leg: it lets the truck and the activation
    -- through - and it goes away again (the pattern of the scenario
    -- 'E2E git-block', see the note above)
    insert into public.git_overrides
      (leg_id, reason, granted_vehicle_id, granted_value_zar, granted_delivery_date)
    values (v_leg2, 'E2E seed: a synthetic management grant for the browser tests',
            v_truck_ui3, 50000.00, current_date + 10)
    returning id into v_grant2;

    -- the truck goes to the legs under the grants
    update public.legs set vehicle_id = v_truck_ui3 where id in (v_leg1, v_leg2);

    -- the load is activated under the grants
    update public.loads set status = 'active' where id = v_load;

    -- the grant of the second leg goes away: the second leg is over the cover
    -- of the truck and the delivery of the load is refused
    delete from public.git_overrides where id = v_grant2;
  end if;

  -- -------------------------------------------------------------------------
  -- 5.2 - 'E2E ui3 closed': the CANCELLED LC whose leg is cancelled with it.
  --       The server takes the snapshot of the GIT of the truck at the close,
  --       so the leg carries a REAL snapshot and MANAGEMENT may edit it with
  --       a reason.
  --
  --       It is inserted only when there is none with these notes: a closed
  --       load stays closed and the seed never touches it.
  -- -------------------------------------------------------------------------
  select l.id into v_load
    from public.loads l
   where l.notes = 'E2E ui3 closed'
   order by l.created_at desc
   limit 1;

  if v_load is null then
    insert into public.loads
      (id, kind, customer_id, load_value_zar, notes, customer_reference,
       customer_request_details, commercial_requirements, depot, controller)
    values (gen_random_uuid(), 'LC', v_customer, 50000.00, 'E2E ui3 closed',
            'E2E-REF-UI3-CLOSED', 'E2E test ui3 closed request details',
            'E2E test ui3 closed commercial requirements', 'E2E Test UI3 Closed Depot',
            'E2E Test UI3 Closed Controller')
    returning id into v_load;

    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
    values (gen_random_uuid(), v_load, 1, v_transporter, v_truck_good, current_date + 10)
    returning id into v_leg1;

    update public.legs set status = 'active' where id = v_leg1;

    update public.loads set status = 'active' where id = v_load;

    -- the load is cancelled: its leg is cancelled with it and the server takes
    -- the snapshot of the truck at the close
    update public.loads set status = 'cancelled' where id = v_load;
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 6 - THE SCENARIO OF THE CLOSED LEG - 'E2E ui4 closed-leg'
--
-- WHAT IT IS
--   A CANCELLED LC whose leg is cancelled with it, with the SNAPSHOT of the
--   GIT of its truck, with the two ADDRESSES of the leg and with a DRIVER.
--   It is the row that MANAGEMENT edits with a reason - the addresses of the
--   leg - and that the roles that only read never change.
--
-- THE TRANSPORTER, THE TRUCK AND THE DRIVER ARE ITS OWN
--   The scenario has a DEDICATED transporter, a DEDICATED truck and a
--   DEDICATED driver: the rows of the other scenarios are never touched, and
--   the guard of the leg is never refused because another scenario moved a
--   truck to another transporter.
--
-- IT TOPS UP AND IT DOES NOT DOUBLE
--   The load is looked up by its notes (any status): a load that a test
--   closed stays closed and a NEW load is added for the scenario.  The
--   transporter, the truck and the driver are looked up by their own names.
-- ---------------------------------------------------------------------------
do $$
declare
  v_customer     uuid;
  v_transporter  uuid;
  v_truck        uuid;
  v_driver       uuid;
  v_load         uuid;
  v_leg          uuid;
begin
  -- the shared row of the customer of the seed
  select c.id into v_customer
    from public.customers c
   where c.name = 'E2E Test Customer'
      or c.sage_code = 'E2E-CUST-001'
   order by c.created_at, c.id
   limit 1;

  -- the DEDICATED transporter of the scenario
  select t.id into v_transporter
    from public.transporters t
   where t.sage_code = 'E2E-TR-003'
   order by t.id
   limit 1;

  if v_transporter is null then
    insert into public.transporters (id, name, sage_code, sage_name, status)
    values (gen_random_uuid(), 'E2E Test Transporter Three', 'E2E-TR-003',
            'E2E Test Transporter Three', 'approved')
    returning id into v_transporter;
  end if;

  -- the DEDICATED truck of the scenario: its cover is above the value of the
  -- load, so the load never needs a grant of the GIT
  select v.id into v_truck
    from public.transporter_vehicles v
   where v.registration = 'E2E-UI4-01'
     and v.transporter_id = v_transporter
   order by v.id
   limit 1;

  if v_truck is null then
    insert into public.transporter_vehicles
      (id, transporter_id, registration, git_policy_number, git_insurer,
       git_cover_limit_zar, git_expiry, driver_licence_expiry)
    values (gen_random_uuid(), v_transporter, 'E2E-UI4-01', 'E2E-GIT-UI4-001',
            'E2E Test Insurer', 500000.00, current_date + 365, current_date + 900)
    returning id into v_truck;
  end if;

  -- the DEDICATED driver of the scenario
  select d.id into v_driver
    from public.transporter_drivers d
   where d.transporter_id = v_transporter
     and d.licence_number = 'E2E-LIC-002'
   order by d.id
   limit 1;

  if v_driver is null then
    insert into public.transporter_drivers
      (id, transporter_id, full_name, licence_number, licence_expiry, phone)
    values (gen_random_uuid(), v_transporter, 'E2E Test UI4 Driver', 'E2E-LIC-002',
            current_date + 900, null)
    returning id into v_driver;
  end if;

  -- the load of the scenario: it is inserted only when there is none with
  -- these notes - a closed load stays closed and the seed never touches it
  select l.id into v_load
    from public.loads l
   where l.notes = 'E2E ui4 closed-leg'
   order by l.created_at desc
   limit 1;

  if v_load is null then
    insert into public.loads
      (id, kind, customer_id, load_value_zar, notes, customer_reference,
       customer_request_details, commercial_requirements, depot, controller)
    values (gen_random_uuid(), 'LC', v_customer, 50000.00, 'E2E ui4 closed-leg',
            'E2E-REF-UI4-CLOSED-LEG', 'E2E test ui4 closed leg request details',
            'E2E test ui4 closed leg commercial requirements',
            'E2E Test UI4 Closed Leg Depot', 'E2E Test UI4 Closed Leg Controller')
    returning id into v_load;

    insert into public.legs
      (id, load_id, seq, transporter_id, vehicle_id, driver_id, delivery_date,
       loading_address, offloading_address)
    values (gen_random_uuid(), v_load, 1, v_transporter, v_truck, v_driver,
            current_date + 10, 'E2E Test UI4 Closed Leg Loading Address',
            'E2E Test UI4 Closed Leg Offloading Address')
    returning id into v_leg;

    update public.legs set status = 'active' where id = v_leg;

    update public.loads set status = 'active' where id = v_load;

    -- the load is cancelled: its leg is cancelled with it and the server takes
    -- the snapshot of the truck at the close
    update public.loads set status = 'cancelled' where id = v_load;
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 7 - THE SCENARIO OF THE CUSTOMER - 'E2E ui4 customer'
--
-- WHAT IT IS
--   A SYNTHETIC customer with ONE contact and with ONE item of the checklist
--   of its documents.  It is the row that the browser tests of UI-4b read and
--   that they change - and the rows of the other scenarios are never touched.
--
-- EVERYTHING BELONGS TO THE DOMAIN example.test
--   There is no real company, no real person and no real address in this
--   scenario: the customer, the contact and the document of the checklist are
--   invented for the tests.
--
-- IT TOPS UP AND IT DOES NOT DOUBLE
--   The customer is looked up by its Sage code, the contact by its full name
--   and the item of the checklist by its document type: a row that is already
--   there stays as it is and NOTHING is written.
--
-- IT NEVER DELETES AND IT NEVER UPDATES ANOTHER ROW
--   The block only inserts, and it only inserts the rows of its own scenario.
-- ---------------------------------------------------------------------------
do $$
declare
  v_customer uuid;
  v_contact  uuid;
begin
  -- THE CUSTOMER OF THE SCENARIO
  select c.id into v_customer
    from public.customers c
   where c.sage_code = 'E2EUI4'
   order by c.created_at, c.id
   limit 1;

  if v_customer is null then
    insert into public.customers (id, name, sage_code, sage_name, address)
    values (gen_random_uuid(), 'E2E UI4 Customer', 'E2EUI4',
            'E2E UI4 Customer', 'E2E UI4 Customer Address')
    returning id into v_customer;
  end if;

  -- THE CONTACT OF THE SCENARIO - the primary one of the customer
  select cc.id into v_contact
    from public.customer_contacts cc
   where cc.customer_id = v_customer
     and cc.full_name = 'E2E UI4 Contact'
   order by cc.created_at, cc.id
   limit 1;

  if v_contact is null then
    insert into public.customer_contacts
      (id, customer_id, full_name, email, phone, job_title, is_primary)
    values (gen_random_uuid(), v_customer, 'E2E UI4 Contact',
            'e2e-ui4-contact@example.test', '0800000004', 'E2E UI4 Job Title',
            true);
  end if;

  -- THE DOCUMENT OF THE CHECKLIST OF THE SCENARIO - the first one
  if not exists (
    select 1
      from public.pod_checklist_items p
     where p.customer_id = v_customer
       and p.document_type = 'E2E UI4 POD baseline'
  ) then
    insert into public.pod_checklist_items
      (id, customer_id, document_type, mandatory, display_order)
    values (gen_random_uuid(), v_customer, 'E2E UI4 POD baseline', true, 0);
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- THE SCENARIO 'E2E ui5 transporter' - THE TRANSPORTERS OF UI-5
--
-- WHAT IT MAKES
--   ONE transporter - 'E2E UI5 Transporter' with the Sage code 'E2EUI5' - with
--   SIX trucks of it and with ONE driver of it:
--     the truck of YESTERDAY, the truck of TODAY, the truck of the THIRTIETH
--     day, the truck of the THIRTY-FIRST day, the truck of the tenth day and
--     the truck WITHOUT an expiry - and one driver with the expiry of his
--     licence.
--
-- THE DAYS OF THE TRUCKS HOLD RELATIVE TO THE DAY OF JOHANNESBURG
--   The window of the list of the GIT of the next thirty days is the day of
--   Africa/Johannesburg and the thirtieth day after it.  The seed therefore
--   writes the days of its trucks with
--     (now() at time zone 'Africa/Johannesburg')::date
--   and it REFRESHES them on every top-up: a seed that wrote them once would
--   put the truck of today in the past tomorrow - and the browser test of
--   UI-5 waits for a truck that expires on the thirtieth day.
--
-- IT TOPS UP AND IT DOES NOT DOUBLE
--   The transporter is looked up by its Sage code, the truck by its
--   registration and the driver by his full name: a row that is already there
--   stays as it is and NOTHING is written - except the day of the five trucks
--   that hold a relative day, which is refreshed.
--
-- IT NEVER DELETES AND IT NEVER UPDATES ANOTHER ROW
--   The block only inserts the rows of its own scenario and it only updates
--   the day of its own trucks.
--
-- EVERYTHING BELONGS TO THE DOMAIN example.test
--   There is no real company, no real person and no real address in this
--   scenario: the transporter, the trucks and the driver are invented for the
--   tests.
-- ---------------------------------------------------------------------------
do $$
declare
  v_transporter uuid;
  v_truck      uuid;
  v_driver     uuid;
  v_today      date := (now() at time zone 'Africa/Johannesburg')::date;
  v_registration text;
  v_policy     text;
  v_day_offset int;
begin
  -- THE TRANSPORTER OF THE SCENARIO
  select t.id into v_transporter
    from public.transporters t
   where t.sage_code = 'E2EUI5'
   order by t.created_at, t.id
   limit 1;

  if v_transporter is null then
    insert into public.transporters (id, name, sage_code, sage_name, status)
    values (gen_random_uuid(), 'E2E UI5 Transporter', 'E2EUI5',
            'E2E UI5 Transporter', 'approved')
    returning id into v_transporter;
  end if;

  -- THE FIVE TRUCKS OF A RELATIVE DAY - yesterday, today, the tenth day, the
  -- thirtieth day and the thirty-first day.
  for v_registration, v_policy, v_day_offset in
    select *
      from (values
        ('E2E UI5 GIT YESTERDAY', 'E2E-GIT-UI5-YESTERDAY', -1),
        ('E2E UI5 GIT TODAY',     'E2E-GIT-UI5-TODAY',      0),
        ('E2E UI5 GIT PLUS10',    'E2E-GIT-UI5-PLUS10',    10),
        ('E2E UI5 GIT PLUS30',    'E2E-GIT-UI5-PLUS30',    30),
        ('E2E UI5 GIT PLUS31',    'E2E-GIT-UI5-PLUS31',    31)
      ) as rows(registration, policy, day_offset)
  loop
    select v.id into v_truck
      from public.transporter_vehicles v
     where v.transporter_id = v_transporter
       and v.registration = v_registration
     order by v.id
     limit 1;

    if v_truck is null then
      insert into public.transporter_vehicles
        (id, transporter_id, registration, git_policy_number, git_insurer,
         git_cover_limit_zar, git_expiry)
      values (gen_random_uuid(), v_transporter, v_registration, v_policy,
              'E2E UI5 Insurer', 500000.00, v_today + v_day_offset)
      returning id into v_truck;
    else
      -- THE DAY IS REFRESHED - and it is written ONLY when it is not the day
      -- that the scenario wants: a top-up that finds the fixtures true writes
      -- NOTHING.
      update public.transporter_vehicles
         set git_expiry = v_today + v_day_offset
       where id = v_truck
         and git_expiry is distinct from v_today + v_day_offset;
    end if;
  end loop;

  -- THE TRUCK WITHOUT AN EXPIRY - it is never in the window of the GIT.
  select v.id into v_truck
    from public.transporter_vehicles v
   where v.transporter_id = v_transporter
     and v.registration = 'E2E UI5 GIT WITHOUT'
   order by v.id
   limit 1;

  if v_truck is null then
    insert into public.transporter_vehicles
      (id, transporter_id, registration, git_policy_number, git_insurer,
       git_cover_limit_zar, git_expiry)
    values (gen_random_uuid(), v_transporter, 'E2E UI5 GIT WITHOUT',
            'E2E-GIT-UI5-WITHOUT', 'E2E UI5 Insurer', 500000.00, null);
  end if;

  -- THE DRIVER OF THE SCENARIO - with the expiry of his licence.
  select d.id into v_driver
    from public.transporter_drivers d
   where d.transporter_id = v_transporter
     and d.full_name = 'E2E UI5 Driver'
   order by d.created_at, d.id
   limit 1;

  if v_driver is null then
    insert into public.transporter_drivers
      (id, transporter_id, full_name, licence_number, licence_expiry, phone)
    values (gen_random_uuid(), v_transporter, 'E2E UI5 Driver',
            'E2E-LIC-UI5-001', v_today + 200, '0800000005');
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 8 - THE SCENARIO 'E2E ui6 compliance' - THE COMPLIANCE DOCUMENT OF UI-6
--
-- WHAT IT MAKES
--   ONE synthetic transporter of its own - 'E2E UI6 Transporter' with the Sage
--   code 'E2EUI6' - with ONE truck of it, ONE driver of it and ONE
--   compliance_documents row that is METADATA ONLY: there is NO object in the
--   bucket 'onboarding-documents', so the live browser test sees the state
--   'Upload needed' for it (decision E11 of ui6-decisions.md).
--
-- THE FIXED IDS OF THE SCENARIO (they are the ids that the live spec asserts)
--   transporter            e6e00000-0000-4000-8000-000000000001
--   truck                  e6e00000-0000-4000-8000-000000000002
--   driver                 e6e00000-0000-4000-8000-000000000003
--   compliance document    e6e00000-0000-4000-8000-000000000004
--   object_name            transporters/e6e00000-0000-4000-8000-000000000001
--                          /compliance/e6e00000-0000-4000-8000-000000000004
--
--   The prefix 'e6e00000-' is used by NO other scenario of the seed, by no
--   migration and by no test of tests/*.sql (the other fixed ids of the repo
--   are 'e2e00000-', '00000000-', '0a000000-', '0b000000-', '0c000000-',
--   '01000000-' ... '04000000-', 'ea000000-', 'e5000000-' and 'a0000202-').
--
-- THE OBJECT NAME IS THE PATH OF THE OBJECT
--   The check constraint compliance_documents_object_name_check demands
--   object_name = 'transporters/' || transporter_id::text
--                              || '/compliance/' || id::text
--   and the unique index compliance_documents_object_name_key demands that the
--   path is written once.  The literal below is exactly that path.
--
-- THE SEED IS SQL ONLY - IT WRITES NO OBJECT AND NO BYTE
--   This block inserts NOTHING into storage.objects and it uploads no file:
--   the seed is a .sql file and it has no Storage client.  The document of
--   this scenario therefore shows 'Upload needed' in the live project, and the
--   live spec makes its OWN rows and its OWN tiny PDF/PNG bytes.
--
-- THE STAMPS BELONG TO THE SERVER
--   The seed runs as postgres, the owner of the tables, without a session: so
--   auth.uid() is NULL and private.onboarding_stamps() (BEFORE INSERT) writes
--     created_by  := auth.uid()   -> NULL
--     created_at  := now()
--     uploaded_by := auth.uid()   -> NULL
--     uploaded_at := now()
--   That trigger OVERWRITES whatever an INSERT lists in those four columns, so
--   the seed does NOT list them: a value written there would be discarded and
--   it would only pretend that the seed owns the stamps.  The row therefore
--   carries the server's own uploaded_at/created_at and a NULL actor - the
--   same NULL actor that every other row of the seed carries.  The columns
--   uploaded_at/created_at are NOT NULL and are never left empty.
--
-- IT TOPS UP AND IT DOES NOT DOUBLE
--   Every row is inserted only when its fixed id is absent: a row that is
--   already there stays exactly as it is and NOTHING is written.
--
-- IT NEVER DELETES AND IT NEVER UPDATES ANOTHER ROW
--   The block only inserts the rows of its own scenario.  There is no delete,
--   no truncate, no update and no disabled trigger.
--
-- EVERYTHING IS SYNTHETIC
--   There is no real company, no real person, no real address and no real
--   document: the transporter, the truck, the driver, the document type and
--   the filename are invented for the tests.
-- ---------------------------------------------------------------------------
do $$
declare
  v_transporter uuid := 'e6e00000-0000-4000-8000-000000000001';
  v_truck       uuid := 'e6e00000-0000-4000-8000-000000000002';
  v_driver      uuid := 'e6e00000-0000-4000-8000-000000000003';
  v_document    uuid := 'e6e00000-0000-4000-8000-000000000004';
begin
  -- THE TRANSPORTER OF THE SCENARIO
  --
  -- The status is 'draft': private.transporters_guard() (BEFORE INSERT) makes
  -- a transporter be born as a draft or as pending an approval and it rewrites
  -- every other status to 'draft' - a transporter is never born approved.  The
  -- seed does not bypass that guard, so it writes the status that the server
  -- keeps.
  if not exists (select 1 from public.transporters t where t.id = v_transporter) then
    insert into public.transporters (id, name, sage_code, sage_name, status)
    values (v_transporter, 'E2E UI6 Transporter', 'E2EUI6',
            'E2E UI6 Transporter', 'draft');
  end if;

  -- THE TRUCK OF THE SCENARIO - the truck of the transporter above
  if not exists (select 1 from public.transporter_vehicles v where v.id = v_truck) then
    insert into public.transporter_vehicles
      (id, transporter_id, registration, git_policy_number, git_insurer,
       git_cover_limit_zar, git_expiry, driver_licence_expiry)
    values (v_truck, v_transporter, 'E2E-UI6-01', 'E2E-GIT-UI6-001',
            'E2E UI6 Insurer', 500000.00, date '2030-06-30', date '2031-06-30');
  end if;

  -- THE DRIVER OF THE SCENARIO - the driver of the transporter above
  if not exists (select 1 from public.transporter_drivers d where d.id = v_driver) then
    insert into public.transporter_drivers
      (id, transporter_id, full_name, licence_number, licence_expiry, phone)
    values (v_driver, v_transporter, 'E2E UI6 Driver', 'E2E-LIC-UI6-001',
            date '2031-06-30', '0800000006');
  end if;

  -- THE COMPLIANCE DOCUMENT OF THE SCENARIO - the transporter-level document:
  -- no vehicle, no driver, no expiry, and NO object in the bucket
  if not exists (select 1 from public.compliance_documents c where c.id = v_document) then
    insert into public.compliance_documents
      (id, transporter_id, vehicle_id, driver_id, document_type, expiry_date,
       bucket_id, object_name, original_filename)
    values (v_document, v_transporter, null, null, 'GIT policy', null,
            'onboarding-documents',
            'transporters/e6e00000-0000-4000-8000-000000000001/compliance/e6e00000-0000-4000-8000-000000000004',
            'e2e-ui6-metadata-only.pdf');
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 9 - THE SCENARIO 'E2E ui7 approvals' - THE APPROVALS OF UI-7
--
-- WHAT IT MAKES
--   THREE SYNTHETIC DRAFT transporters of their own, with FIXED ids:
--
--     e7e00000-0000-4000-8000-000000000001  'E2E UI7 Transporter Approval'
--                                          the Sage code 'E2EUI7A'
--                                          the transporter of the APPROVAL
--                                          flow: it is a draft and it carries
--                                          NO payment schedule
--     e7e00000-0000-4000-8000-000000000002  'E2E UI7 Transporter Schedule'
--                                          the Sage code 'E2EUI7S'
--                                          a payment schedule of LITERAL text
--     e7e00000-0000-4000-8000-000000000003  'E2E UI7 Transporter No Schedule'
--                                          the Sage code 'E2EUI7N'
--                                          NO payment schedule at all: a
--                                          MISSING schedule is allowed and it
--                                          may be confirmed
--
-- THE FIXED IDS OF THE SCENARIO (they are the ids that the live spec asserts)
--   transporter of the approval    e7e00000-0000-4000-8000-000000000001
--   transporter of the schedule    e7e00000-0000-4000-8000-000000000002
--   transporter of no schedule     e7e00000-0000-4000-8000-000000000003
--
--   The prefix 'e7e00000-' is used by NO other scenario of the seed, by no
--   migration and by no test of tests/*.sql (the other fixed ids of the repo
--   are 'e2e00000-', '00000000-', '0a000000-', '0b000000-', '0c000000-',
--   '01000000-' ... '04000000-', 'e6000000-', 'e6e00000-', 'e7000000-',
--   'ea000000-', 'e5000000-' and 'a0000202-').
--
-- THE PAYMENT SCHEDULE IS OPAQUE TEXT
--   'payment_schedule' is a TEXT column (20261121090100_tables.sql:33): the
--   seed writes a LITERAL sentence - '30 days after the invoice' - and it
--   never parses it, never turns it into a number and never writes it again.
--   Text that looks like a number is still text: the seed neither reads nor
--   computes with it, and the seed writes no money at all.
--
-- THERE IS NO HISTORY OF REQUESTS
--   The scenario has NO row of public.approval_requests: a request is a row
--   of the BUSINESS and the seed does not write one.  The browser tests write
--   their OWN requests through the session of a real user, and the history
--   that they make stays - the seed never resets it and never deletes it.
--
-- THE STATUS IS 'draft'
--   private.transporters_guard() (BEFORE INSERT) makes a transporter be born
--   as a draft or as pending an approval and it rewrites every other status
--   to 'draft' - a transporter is never born approved.  The seed does not
--   bypass that guard, so it writes the status that the server keeps.
--
--   The same trigger NULLS approved_by, approved_at, payment_schedule_confirmed_by
--   and payment_schedule_confirmed_at on an INSERT: the seed therefore does
--   NOT list them - a value written there would be discarded and it would
--   only pretend that the seed owns the stamps.
--
-- THE STAMPS BELONG TO THE SERVER
--   The seed runs as postgres, the owner of the tables, without a session: so
--   auth.uid() is NULL and private.onboarding_stamps() (BEFORE INSERT) writes
--     created_by := auth.uid()  -> NULL
--     created_at := now()
--   That trigger OVERWRITES whatever an INSERT lists in those two columns, so
--   the seed does NOT list them: a value written there would be discarded and
--   it would only pretend that the seed owns the stamps.  The row therefore
--   carries the server's own created_at and a NULL actor - the same NULL
--   actor that every other row of the seed carries.  The column created_at is
--   NOT NULL and it is never left empty.
--
-- IT TOPS UP AND IT DOES NOT DOUBLE
--   Every row is inserted only when its fixed id is absent: a row that is
--   already there stays exactly as it is and NOTHING is written.
--
-- IT NEVER DELETES AND IT NEVER UPDATES A ROW
--   The block only inserts the three rows of its own scenario.  There is no
--   delete, no truncate, no update, no reset of a history and no disabled
--   trigger.
--
-- EVERYTHING IS SYNTHETIC
--   There is no real company, no real person and no real address: the three
--   transporters, their Sage codes and their payment schedule are invented
--   for the tests.
-- ---------------------------------------------------------------------------
do $$
declare
  v_transporter_approval    uuid := 'e7e00000-0000-4000-8000-000000000001';
  v_transporter_schedule    uuid := 'e7e00000-0000-4000-8000-000000000002';
  v_transporter_no_schedule uuid := 'e7e00000-0000-4000-8000-000000000003';
begin
  -- THE TRANSPORTER OF THE APPROVAL FLOW - a draft without a payment schedule
  if not exists (select 1 from public.transporters t where t.id = v_transporter_approval) then
    insert into public.transporters (id, name, sage_code, sage_name, status, payment_schedule)
    values (v_transporter_approval, 'E2E UI7 Transporter Approval', 'E2EUI7A',
            'E2E UI7 Transporter Approval', 'draft', null);
  end if;

  -- THE TRANSPORTER WITH THE LITERAL PAYMENT SCHEDULE - the text is opaque
  -- and it is written ONCE
  if not exists (select 1 from public.transporters t where t.id = v_transporter_schedule) then
    insert into public.transporters (id, name, sage_code, sage_name, status, payment_schedule)
    values (v_transporter_schedule, 'E2E UI7 Transporter Schedule', 'E2EUI7S',
            'E2E UI7 Transporter Schedule', 'draft', '30 days after the invoice');
  end if;

  -- THE TRANSPORTER WITHOUT A PAYMENT SCHEDULE - a missing schedule is
  -- allowed (20261122100600_blank_schedule_null.sql)
  if not exists (select 1 from public.transporters t where t.id = v_transporter_no_schedule) then
    insert into public.transporters (id, name, sage_code, sage_name, status, payment_schedule)
    values (v_transporter_no_schedule, 'E2E UI7 Transporter No Schedule', 'E2EUI7N',
            'E2E UI7 Transporter No Schedule', 'draft', null);
  end if;
end
$$;

commit;
