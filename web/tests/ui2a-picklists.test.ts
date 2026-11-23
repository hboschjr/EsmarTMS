import { beforeEach, describe, expect, it, vi } from 'vitest';

// ---------------------------------------------------------------------------
// THE PICK-LISTS OF UI-2A - the customers, the transporters, the trucks and
// the drivers.
//
// THE RULE OF THE LISTS
//   * the trucks are the trucks of the transporter that was chosen;
//   * the drivers are the drivers of the transporter of the leg;
//   * a leg without a transporter has NO drivers at all;
//   * a list that could not be read is an ERROR and never an empty list - an
//     empty list says "there is nothing" and a broken read says "we do not
//     know";
//   * only the id of a row is ever sent - the name of a driver is for the
//     reader of the screen and never for the database.
//
// THE CONTRACT - the reads of src/api.ts:
//
//   fetchCustomers()             the customers of the form of the new load
//   fetchTransporters()          the transporters
//   fetchVehicles(transporter)   the trucks of ONE transporter - null asks
//                                for nothing at all
//   fetchDrivers(transporter)    the drivers of ONE transporter - null asks
//                                for nothing at all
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

import { chainsOf, fake, lastChainOf } from './support/fake-supabase';

const api = await import('../src/api');

/** The id of the transporter of the tests. */
const TRANSPORTER_ID = '30000000-0000-4000-8000-000000000030';

/** The id of the other transporter of the tests. */
const OTHER_TRANSPORTER_ID = '30000000-0000-4000-8000-000000000031';

beforeEach(() => {
  fake.reset();
});

describe('the trucks of a transporter', () => {
  it('asks the database for the trucks of that transporter alone', async () => {
    fake.rows = [];

    await api.fetchVehicles(TRANSPORTER_ID);

    expect(lastChainOf('transporter_vehicles')?.filters.transporter_id).toBe(TRANSPORTER_ID);
  });

  it('never asks for the trucks of another transporter', async () => {
    fake.rows = [];

    await api.fetchVehicles(TRANSPORTER_ID);

    const filters = lastChainOf('transporter_vehicles')?.filters ?? {};

    expect(Object.values(filters)).not.toContain(OTHER_TRANSPORTER_ID);
  });

  it('asks for nothing at all when there is no transporter', async () => {
    fake.rows = [];

    const vehicles = await api.fetchVehicles(null);

    expect(vehicles).toEqual([]);
    expect(chainsOf('transporter_vehicles')).toEqual([]);
  });

  it('is an ERROR when the list could not be read - never an empty list', async () => {
    fake.error = { message: 'the database could not be reached' };

    await expect(api.fetchVehicles(TRANSPORTER_ID)).rejects.toThrow(
      'the database could not be reached',
    );
  });
});

describe('the drivers of a transporter', () => {
  it('asks the database for the drivers of that transporter alone', async () => {
    fake.rows = [];

    await api.fetchDrivers(TRANSPORTER_ID);

    expect(lastChainOf('transporter_drivers')?.filters.transporter_id).toBe(TRANSPORTER_ID);
  });

  it('asks for the name and the licence of every driver', async () => {
    fake.rows = [];

    await api.fetchDrivers(TRANSPORTER_ID);

    const columns = (lastChainOf('transporter_drivers')?.columns ?? '').split(',');

    expect(columns.map((column) => column.trim())).toContain('full_name');
    expect(columns.map((column) => column.trim())).toContain('licence_number');
  });

  it('never asks for the drivers of another transporter', async () => {
    fake.rows = [];

    await api.fetchDrivers(TRANSPORTER_ID);

    const filters = lastChainOf('transporter_drivers')?.filters ?? {};

    expect(Object.values(filters)).not.toContain(OTHER_TRANSPORTER_ID);
  });

  it('offers NO driver when the leg has no transporter', async () => {
    fake.rows = [];

    const drivers = await api.fetchDrivers(null);

    expect(drivers).toEqual([]);
    expect(chainsOf('transporter_drivers')).toEqual([]);
  });

  it('is an ERROR when the list could not be read - never an empty list', async () => {
    fake.error = { message: 'the database could not be reached' };

    await expect(api.fetchDrivers(TRANSPORTER_ID)).rejects.toThrow(
      'the database could not be reached',
    );
  });
});

describe('the customers and the transporters', () => {
  it('reads the customers of the form of the new load', async () => {
    fake.rows = [{ id: '70000000-0000-4000-8000-000000000070', name: 'E2E Test Customer' }];

    const customers = await api.fetchCustomers();

    expect(customers.length).toBe(1);
    expect(customers[0].name).toBe('E2E Test Customer');
  });

  it('reads the transporters', async () => {
    fake.rows = [{ id: TRANSPORTER_ID, name: 'E2E Test Transporter' }];

    const transporters = await api.fetchTransporters();

    expect(transporters.length).toBe(1);
    expect(transporters[0].name).toBe('E2E Test Transporter');
  });

  it('is an ERROR when the customers could not be read', async () => {
    fake.error = { message: 'the database could not be reached' };

    await expect(api.fetchCustomers()).rejects.toThrow('the database could not be reached');
  });

  it('is an ERROR when the transporters could not be read', async () => {
    fake.error = { message: 'the database could not be reached' };

    await expect(api.fetchTransporters()).rejects.toThrow('the database could not be reached');
  });
});
