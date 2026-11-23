import { beforeEach, describe, expect, it, vi } from 'vitest';

// ---------------------------------------------------------------------------
// THE READ MODELS OF UI-2A.
//
// Every question asks for the columns that the screen shows and for nothing
// else - and the amount of a load is read as TEXT (`load_value_zar::text`),
// so that the EXACT decimal of the database arrives and the browser never
// touches the digits of an amount.
//
// THE CONTRACT - the questions that the interface asks:
//
//   fetchLoad(loadId)          the load with the SEVEN fields of BE-1 and the
//                              fields of the list
//   fetchLegs(loadId)          the legs with the addresses, the driver and
//                              the transporter - the pick-lists need them
//   fetchMilestones(legId)     the timeline of a leg
//   fetchCustomers()           the customers of the form of the new load
//   fetchTransporters()        the transporters of the pick-list
//   fetchVehicles(transporter) the trucks of ONE transporter
//   fetchDrivers(transporter)  the drivers of ONE transporter
//
// There is NO network in this test: the client of the database is the fake
// of tests/support/fake-supabase.ts and it records every chain of calls.
// ---------------------------------------------------------------------------

vi.mock('../src/supabase', async () => {
  const { fakeClient } = await import('./support/fake-supabase');

  return {
    supabase: fakeClient(),
    config: {
      supabaseUrl: 'https://example.supabase.co',
      supabaseAnonKey: 'public-anon-test',
      siteUrl: 'http://localhost:4173',
    },
  };
});

import { chainsOf, fake, lastChainOf, type FakeChain } from './support/fake-supabase';

const api = await import('../src/api');

/** The id of the load of the tests. */
const LOAD_ID = '10000000-0000-4000-8000-000000000010';

/** The id of the leg of the tests. */
const LEG_ID = '20000000-0000-4000-8000-000000000020';

/** The id of the transporter of the tests. */
const TRANSPORTER_ID = '30000000-0000-4000-8000-000000000030';

/**
 * The columns of a chain - the names of the columns that were asked.
 *
 * @param chain the chain
 * @returns the columns
 */
function columnsOf(chain: FakeChain | null): string[] {
  if (!chain || chain.columns === null) return [];

  return chain.columns
    .split(',')
    .map((column) => column.trim())
    .filter((column) => column !== '');
}

beforeEach(() => {
  fake.reset();
});

describe('fetchLoad - the read of one load', () => {
  it('asks for the seven fields of BE-1', async () => {
    fake.rows = [{ id: LOAD_ID }];

    await api.fetchLoad(LOAD_ID);

    const columns = columnsOf(lastChainOf('loads'));

    expect(columns).toContain('customer_reference');
    expect(columns).toContain('customer_request_details');
    expect(columns).toContain('commercial_requirements');
    expect(columns).toContain('depot');
    expect(columns).toContain('controller');
    expect(columns).toContain('loadcon_sent_to_transporter_at');
    expect(columns).toContain('loadcon_sent_to_customer_at');
  });

  it('asks for the fields of the list as well', async () => {
    fake.rows = [{ id: LOAD_ID }];

    await api.fetchLoad(LOAD_ID);

    const columns = columnsOf(lastChainOf('loads'));

    expect(columns).toContain('id');
    expect(columns).toContain('loadcon');
    expect(columns).toContain('kind');
    expect(columns).toContain('status');
    expect(columns).toContain('notes');
  });

  it('reads the amount of the load as TEXT', async () => {
    fake.rows = [{ id: LOAD_ID }];

    await api.fetchLoad(LOAD_ID);

    expect(columnsOf(lastChainOf('loads'))).toContain('load_value_zar::text');
  });

  it('asks for one load and keeps its id', async () => {
    fake.rows = [{ id: LOAD_ID, load_value_zar: '50000.00' }];

    const load = await api.fetchLoad(LOAD_ID);

    const chain = lastChainOf('loads');

    expect(chain?.filters.id).toBe(LOAD_ID);
    expect(load?.id).toBe(LOAD_ID);
  });

  it('keeps the amount a STRING - the browser never makes a number of it', async () => {
    fake.rows = [{ id: LOAD_ID, load_value_zar: '12345678901234567.89' }];

    const load = await api.fetchLoad(LOAD_ID);

    expect(typeof load?.load_value_zar).toBe('string');
    expect(load?.load_value_zar).toBe('12345678901234567.89');
  });
});

describe('fetchLegs - the read of the legs of a load', () => {
  it('asks for the addresses, the driver and the transporter', async () => {
    fake.rows = [];

    await api.fetchLegs(LOAD_ID);

    const columns = columnsOf(lastChainOf('legs'));

    expect(columns).toContain('loading_address');
    expect(columns).toContain('offloading_address');
    expect(columns).toContain('driver_id');
    expect(columns).toContain('transporter_id');
  });

  it('asks for the columns that the legs carried before as well', async () => {
    fake.rows = [];

    await api.fetchLegs(LOAD_ID);

    const columns = columnsOf(lastChainOf('legs'));

    expect(columns).toContain('id');
    expect(columns).toContain('load_id');
    expect(columns).toContain('seq');
    expect(columns).toContain('status');
    expect(columns).toContain('delivery_date');
    expect(columns).toContain('vehicle_id');
  });

  it('keeps the id of the leg and the ids that the pick-lists need', async () => {
    fake.rows = [
      {
        id: LEG_ID,
        load_id: LOAD_ID,
        seq: 1,
        status: 'planned',
        delivery_date: null,
        vehicle_id: null,
        loading_address: 'E2E Test Depot',
        offloading_address: 'E2E Test Port',
        driver_id: null,
        transporter_id: TRANSPORTER_ID,
      },
    ];

    const legs = await api.fetchLegs(LOAD_ID);

    expect(legs.length).toBe(1);
    expect(legs[0].id).toBe(LEG_ID);
    expect(legs[0].transporter_id).toBe(TRANSPORTER_ID);
    expect(legs[0].driver_id).toBeNull();
  });
});

describe('fetchMilestones - the read of the timeline of a leg', () => {
  it('asks for the type, the instant, the comment and the creation time', async () => {
    fake.rows = [];

    await api.fetchMilestones(LEG_ID);

    const columns = columnsOf(lastChainOf('leg_milestones'));

    expect(columns).toContain('id');
    expect(columns).toContain('leg_id');
    expect(columns).toContain('milestone_type');
    expect(columns).toContain('occurred_at');
    expect(columns).toContain('comment');
    expect(columns).toContain('created_at');
  });

  it('asks for the milestones of one leg', async () => {
    fake.rows = [];

    await api.fetchMilestones(LEG_ID);

    const chain = lastChainOf('leg_milestones');

    expect(chain?.table).toBe('leg_milestones');
    expect(chain?.filters.leg_id).toBe(LEG_ID);
  });

  it('keeps the id of the milestone and the id of the leg', async () => {
    fake.rows = [
      {
        id: '40000000-0000-4000-8000-000000000040',
        leg_id: LEG_ID,
        milestone_type: 'loading',
        occurred_at: '2026-11-23T08:00:00.000Z',
        comment: 'E2E test milestone',
        created_at: '2026-11-23T08:00:01.000Z',
      },
    ];

    const milestones = await api.fetchMilestones(LEG_ID);

    expect(milestones.length).toBe(1);
    expect(milestones[0].id).toBe('40000000-0000-4000-8000-000000000040');
    expect(milestones[0].leg_id).toBe(LEG_ID);
    expect(milestones[0].milestone_type).toBe('loading');
  });
});

describe('the pick-lists of the interface', () => {
  it('asks for the customers of the form of the new load', async () => {
    fake.rows = [];

    await api.fetchCustomers();

    const chain = lastChainOf('customers');

    expect(chain?.table).toBe('customers');
    expect(columnsOf(chain)).toContain('id');
    expect(columnsOf(chain)).toContain('name');
  });

  it('asks for the transporters', async () => {
    fake.rows = [];

    await api.fetchTransporters();

    const chain = lastChainOf('transporters');

    expect(chain?.table).toBe('transporters');
    expect(columnsOf(chain)).toContain('id');
    expect(columnsOf(chain)).toContain('name');
  });

  it('asks for the trucks of ONE transporter', async () => {
    fake.rows = [];

    await api.fetchVehicles(TRANSPORTER_ID);

    const chain = lastChainOf('transporter_vehicles');

    expect(chain?.filters.transporter_id).toBe(TRANSPORTER_ID);
    expect(columnsOf(chain)).toContain('registration');
  });

  it('asks for the drivers of ONE transporter', async () => {
    fake.rows = [];

    await api.fetchDrivers(TRANSPORTER_ID);

    const chain = lastChainOf('transporter_drivers');

    expect(chain?.filters.transporter_id).toBe(TRANSPORTER_ID);
    expect(columnsOf(chain)).toContain('full_name');
    expect(columnsOf(chain)).toContain('licence_number');
  });

  it('reads the name and the licence of a driver', async () => {
    fake.rows = [
      {
        id: '50000000-0000-4000-8000-000000000050',
        transporter_id: TRANSPORTER_ID,
        full_name: 'E2E Test Driver',
        licence_number: 'E2E-LIC-001',
      },
    ];

    const drivers = await api.fetchDrivers(TRANSPORTER_ID);

    expect(drivers.length).toBe(1);
    expect(drivers[0].full_name).toBe('E2E Test Driver');
    expect(drivers[0].licence_number).toBe('E2E-LIC-001');
  });

  it('reads the registration of a truck', async () => {
    fake.rows = [
      {
        id: '60000000-0000-4000-8000-000000000060',
        transporter_id: TRANSPORTER_ID,
        registration: 'E2E-TRUCK-01',
      },
    ];

    const vehicles = await api.fetchVehicles(TRANSPORTER_ID);

    expect(vehicles.length).toBe(1);
    expect(vehicles[0].registration).toBe('E2E-TRUCK-01');
  });

  it('never reads a table of the money - the money is not in UI-2A', async () => {
    fake.rows = [];

    await api.fetchCustomers();
    await api.fetchTransporters();
    await api.fetchVehicles(TRANSPORTER_ID);
    await api.fetchDrivers(TRANSPORTER_ID);

    const tables = chainsOf('leg_financials');

    expect(tables).toEqual([]);
  });
});
