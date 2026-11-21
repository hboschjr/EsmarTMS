-- tests/seed.sql
--
-- Shared seed data for the PR1 test suite.  Loaded by every test file right
-- after tests/helpers.sql and BEFORE the test switches to a logged in user.
--
-- All seed data is made up ("Test Customer A", "Test Transporter A", ...).
-- All inserts run as postgres (superuser) inside the test transaction, so they
-- are rolled back with the test file.
--
-- The inserts are guarded: while the application schema does not exist yet the
-- seed is simply skipped (with a NOTICE) instead of aborting the transaction.

-- ---------------------------------------------------------------------------
-- Fixed user ids (also used by tests/seed.sql consumers)
-- ---------------------------------------------------------------------------
--   a0000000-0000-4000-8000-000000000001  finance
--   a0000000-0000-4000-8000-000000000002  administration
--   a0000000-0000-4000-8000-000000000003  operations
--   a0000000-0000-4000-8000-000000000004  management
--   a0000000-0000-4000-8000-000000000005  management (second user)
--   a0000000-0000-4000-8000-000000000006  hermes
--   a0000000-0000-4000-8000-000000000007  customer (future)
--   a0000000-0000-4000-8000-000000000008  transporter (future)
--   a0000000-0000-4000-8000-000000000009  no app_users row (claims management
--                                           in its user metadata on purpose)

insert into auth.users (id, email, raw_user_meta_data)
values
  ('a0000000-0000-4000-8000-000000000001', 'finance@test.local',       '{"role":"finance"}'),
  ('a0000000-0000-4000-8000-000000000002', 'administration@test.local','{"role":"administration"}'),
  ('a0000000-0000-4000-8000-000000000003', 'operations@test.local',    '{"role":"operations"}'),
  ('a0000000-0000-4000-8000-000000000004', 'management@test.local',    '{"role":"management"}'),
  ('a0000000-0000-4000-8000-000000000005', 'management2@test.local',   '{"role":"management"}'),
  ('a0000000-0000-4000-8000-000000000006', 'hermes@test.local',        '{"role":"hermes"}'),
  ('a0000000-0000-4000-8000-000000000007', 'customer@test.local',      '{"role":"customer"}'),
  ('a0000000-0000-4000-8000-000000000008', 'transporter@test.local',   '{"role":"transporter"}'),
  ('a0000000-0000-4000-8000-000000000009', 'norow@test.local',        '{"role":"management"}')
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- app_users
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.app_users') is null then
    raise notice 'seed: public.app_users does not exist yet - skipped';
    return;
  end if;
  insert into public.app_users (user_id, role, active, customer_id, transporter_id)
  values
    ('a0000000-0000-4000-8000-000000000001', 'finance',        true, null, null),
    ('a0000000-0000-4000-8000-000000000002', 'administration', true, null, null),
    ('a0000000-0000-4000-8000-000000000003', 'operations',     true, null, null),
    ('a0000000-0000-4000-8000-000000000004', 'management',     true, null, null),
    ('a0000000-0000-4000-8000-000000000005', 'management',     true, null, null),
    ('a0000000-0000-4000-8000-000000000006', 'hermes',         true, null, null),
    ('a0000000-0000-4000-8000-000000000007', 'customer',       true,
     'c0000000-0000-4000-8000-000000000001', null),
    ('a0000000-0000-4000-8000-000000000008', 'transporter',    true, null,
     't0000000-0000-4000-8000-000000000001')
  on conflict (user_id) do nothing;
exception
  when others then
    raise notice 'seed: app_users failed: %', sqlerrm;
end
$$;

-- ---------------------------------------------------------------------------
-- customers / transporters / vehicles
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.customers') is not null then
    insert into public.customers (id, name, sage_code, sage_name)
    values
      ('c0000000-0000-4000-8000-000000000001', 'Test Customer A', 'CUST-001', 'Test Customer A'),
      ('c0000000-0000-4000-8000-000000000002', 'Test Customer B', 'CUST-002', 'Test Customer B'),
      ('c0000000-0000-4000-8000-0000000000ff', 'Test Concurrency Customer', 'CUST-CONC',
       'Test Concurrency Customer')
    on conflict (id) do nothing;
  else
    raise notice 'seed: public.customers does not exist yet - skipped';
  end if;
exception
  when others then
    raise notice 'seed: customers failed: %', sqlerrm;
end
$$;

do $$
begin
  if to_regclass('public.transporters') is not null then
    insert into public.transporters (id, name, sage_code, sage_name, status)
    values
      ('t0000000-0000-4000-8000-000000000001', 'Test Transporter A', 'TR-001', 'Test Transporter A', 'draft'),
      ('t0000000-0000-4000-8000-000000000002', 'Test Transporter B', 'TR-002', 'Test Transporter B', 'draft')
    on conflict (id) do nothing;
  else
    raise notice 'seed: public.transporters does not exist yet - skipped';
  end if;
exception
  when others then
    raise notice 'seed: transporters failed: %', sqlerrm;
end
$$;

-- Vehicle variants used by the GIT tests:
--   ...001  valid policy of transporter A (cover 500000, expiry 2030-12-31)
--   ...002  valid policy of transporter B (used for the "wrong transporter" test)
--   ...003  no policy number
--   ...004  no expiry date
--   ...005  no cover limit
--   ...006  cover limit too low (1000)
--   ...007  expired policy (2026-01-01)
--   ...008  expires before the delivery date (2026-12-15)
do $$
begin
  if to_regclass('public.transporter_vehicles') is not null then
    insert into public.transporter_vehicles
      (id, transporter_id, registration, git_policy_number, git_insurer,
       git_cover_limit_zar, git_expiry, driver_licence_expiry)
    values
      ('v0000000-0000-4000-8000-000000000001', 't0000000-0000-4000-8000-000000000001',
       'TEST-A-001', 'GIT-A-001', 'Test Insurer', 500000.00, '2030-12-31', '2030-06-30'),
      ('v0000000-0000-4000-8000-000000000002', 't0000000-0000-4000-8000-000000000002',
       'TEST-B-001', 'GIT-B-001', 'Test Insurer', 500000.00, '2030-12-31', '2030-06-30'),
      ('v0000000-0000-4000-8000-000000000003', 't0000000-0000-4000-8000-000000000001',
       'TEST-A-002', null, 'Test Insurer', 500000.00, '2030-12-31', '2030-06-30'),
      ('v0000000-0000-4000-8000-000000000004', 't0000000-0000-4000-8000-000000000001',
       'TEST-A-003', 'GIT-A-004', 'Test Insurer', 500000.00, null, '2030-06-30'),
      ('v0000000-0000-4000-8000-000000000005', 't0000000-0000-4000-8000-000000000001',
       'TEST-A-004', 'GIT-A-005', 'Test Insurer', null, '2030-12-31', '2030-06-30'),
      ('v0000000-0000-4000-8000-000000000006', 't0000000-0000-4000-8000-000000000001',
       'TEST-A-005', 'GIT-A-006', 'Test Insurer', 1000.00, '2030-12-31', '2030-06-30'),
      ('v0000000-0000-4000-8000-000000000007', 't0000000-0000-4000-8000-000000000001',
       'TEST-A-006', 'GIT-A-007', 'Test Insurer', 500000.00, '2026-01-01', '2026-06-30'),
      ('v0000000-0000-4000-8000-000000000008', 't0000000-0000-4000-8000-000000000001',
       'TEST-A-007', 'GIT-A-008', 'Test Insurer', 500000.00, '2026-12-15', '2030-06-30')
    on conflict (id) do nothing;
  else
    raise notice 'seed: public.transporter_vehicles does not exist yet - skipped';
  end if;
exception
  when others then
    raise notice 'seed: transporter_vehicles failed: %', sqlerrm;
end
$$;

-- ---------------------------------------------------------------------------
-- loads / legs / leg_financials
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.loads') is null then
    raise notice 'seed: public.loads does not exist yet - skipped';
    return;
  end if;
  insert into public.loads (id, kind, status, customer_id, load_value_zar, notes, created_by)
  values
    ('10000000-0000-4000-8000-000000000001', 'LC', 'draft',
     'c0000000-0000-4000-8000-000000000001', 50000.00, 'Seed load LC',
     'a0000000-0000-4000-8000-000000000003'),
    ('10000000-0000-4000-8000-000000000002', 'ML', 'draft',
     'c0000000-0000-4000-8000-000000000001', 100000.00, 'Seed load ML',
     'a0000000-0000-4000-8000-000000000003')
  on conflict (id) do nothing;

  if to_regclass('public.legs') is not null then
    insert into public.legs (id, load_id, seq, transporter_id, vehicle_id, delivery_date, status)
    values
      ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 1,
       't0000000-0000-4000-8000-000000000001', 'v0000000-0000-4000-8000-000000000001',
       '2026-12-01', 'planned'),
      ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 1,
       't0000000-0000-4000-8000-000000000001', 'v0000000-0000-4000-8000-000000000001',
       '2026-12-01', 'planned'),
      ('20000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000002', 2,
       't0000000-0000-4000-8000-000000000001', 'v0000000-0000-4000-8000-000000000001',
       '2026-12-02', 'planned')
    on conflict (id) do nothing;
  else
    raise notice 'seed: public.legs does not exist yet - skipped';
  end if;

  if to_regclass('public.leg_financials') is not null then
    -- entered by operations: 1000.00 USD at 18.000000 minus 500.00 ZAR = 17500.00 ZAR
    insert into public.leg_financials
      (leg_id, customer_rate_share, customer_currency, transporter_cost, cost_currency,
       usd_zar_rate, rate_date, rate_source, entered_by)
    values
      ('20000000-0000-4000-8000-000000000001', 1000.00, 'USD', 500.00, 'ZAR',
       18.000000, '2026-11-01', 'test', 'a0000000-0000-4000-8000-000000000003'),
      ('20000000-0000-4000-8000-000000000002', 2000.00, 'ZAR', 900.00, 'ZAR',
       null, null, null, 'a0000000-0000-4000-8000-000000000001')
    on conflict (leg_id) do nothing;
  else
    raise notice 'seed: public.leg_financials does not exist yet - skipped';
  end if;
exception
  when others then
    raise notice 'seed: loads/legs/leg_financials failed: %', sqlerrm;
end
$$;
