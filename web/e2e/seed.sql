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
--   It runs as postgres (the owner of the tables), after every migration.  It
--   INSERTS a fresh set of rows every time it is applied - the ids are fresh
--   - and it never DELETES and never UPDATES a row that is locked (a delivered
--   or a cancelled row).  The browser tests find their rows by the notes and
--   take the newest of them.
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
  -- 1 - the shared rows: a customer, a transporter and two trucks
  -- -------------------------------------------------------------------------
  insert into public.customers (id, name, sage_code, sage_name)
  values (gen_random_uuid(), 'E2E Test Customer', 'E2E-CUST-001', 'E2E Test Customer')
  returning id into v_customer;

  insert into public.transporters (id, name, sage_code, sage_name, status)
  values (gen_random_uuid(), 'E2E Test Transporter', 'E2E-TR-001', 'E2E Test Transporter', 'approved')
  returning id into v_transporter;

  -- the good truck: a valid GIT policy whose cover is ABOVE the value of the
  -- loads (500000.00 against a load of 50000.00)
  insert into public.transporter_vehicles
    (id, transporter_id, registration, git_policy_number, git_insurer,
     git_cover_limit_zar, git_expiry, driver_licence_expiry)
  values (gen_random_uuid(), v_transporter, 'E2E-GOOD-01', 'E2E-GIT-GOOD-001',
          'E2E Test Insurer', 500000.00, current_date + 365, current_date + 900)
  returning id into v_truck_good;

  -- the low truck: a valid GIT policy whose cover is BELOW the value of the
  -- load (1000.00 against a load of 50000.00)
  insert into public.transporter_vehicles
    (id, transporter_id, registration, git_policy_number, git_insurer,
     git_cover_limit_zar, git_expiry, driver_licence_expiry)
  values (gen_random_uuid(), v_transporter, 'E2E-LOW-01', 'E2E-GIT-LOW-001',
          'E2E Test Insurer', 1000.00, current_date + 365, current_date + 900)
  returning id into v_truck_low;

  -- -------------------------------------------------------------------------
  -- 2 - 'E2E deliver': an active LC load with one active leg that can be
  --     delivered.  The load is activated the way the application does it:
  --     the load is born draft, the leg is added and then the load is
  --     activated (the activation checks the leg count and the GIT policy of
  --     every leg).
  -- -------------------------------------------------------------------------
  insert into public.loads (id, kind, customer_id, load_value_zar, notes)
  values (gen_random_uuid(), 'LC', v_customer, 50000.00, 'E2E deliver')
  returning id into v_load;

  insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
  values (gen_random_uuid(), v_load, 1, v_transporter, v_truck_good, current_date + 10)
  returning id into v_leg;

  -- the leg is active (the database has no trigger that activates a leg)
  update public.legs set status = 'active' where id = v_leg;

  update public.loads set status = 'active' where id = v_load;

  -- -------------------------------------------------------------------------
  -- 3 - 'E2E cancel': an active LC load with one active leg that can be
  --     cancelled (a cancellation is always possible; the leg is closed with
  --     the load).
  -- -------------------------------------------------------------------------
  insert into public.loads (id, kind, customer_id, load_value_zar, notes)
  values (gen_random_uuid(), 'LC', v_customer, 50000.00, 'E2E cancel')
  returning id into v_load;

  insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
  values (gen_random_uuid(), v_load, 1, v_transporter, v_truck_good, current_date + 10)
  returning id into v_leg;

  update public.legs set status = 'active' where id = v_leg;

  update public.loads set status = 'active' where id = v_load;

  -- -------------------------------------------------------------------------
  -- 4 - 'E2E git-block': an active LC load whose leg CANNOT be delivered.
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
  -- -------------------------------------------------------------------------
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

  -- -------------------------------------------------------------------------
  -- 5 - the five loads of the closing of a leg and of a load on the page of
  --     the detail (M3 of the review of Dennis).
  --
  --   Every one of them is an active LC load with ONE active leg on the GOOD
  --   truck - the cover of the truck (500000.00) is above the value of the
  --   load (50000.00) and its policy is valid, so the GIT invariant lets
  --   the delivery of the leg and of the load through.
  --
  --   The rows are fresh every time the seed is applied: the browser tests
  --   take the NEWEST row that carries the notes and that is still open.
  -- -------------------------------------------------------------------------
  foreach v_notes in array array[
    'E2E leg-deliver',
    'E2E leg-cancel',
    'E2E detail-deliver',
    'E2E detail-cancel',
    'E2E mgmt-deliver'
  ] loop
    insert into public.loads (id, kind, customer_id, load_value_zar, notes)
    values (gen_random_uuid(), 'LC', v_customer, 50000.00, v_notes)
    returning id into v_load;

    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date)
    values (gen_random_uuid(), v_load, 1, v_transporter, v_truck_good, current_date + 10)
    returning id into v_leg;

    -- the leg is active (the database has no trigger that activates a leg)
    update public.legs set status = 'active' where id = v_leg;

    -- the load is active
    update public.loads set status = 'active' where id = v_load;
  end loop;
end
$$;

commit;
