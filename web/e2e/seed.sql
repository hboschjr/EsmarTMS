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

commit;
