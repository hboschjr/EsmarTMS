import { beforeEach, describe, expect, it, vi } from 'vitest';

// ---------------------------------------------------------------------------
// THE READ MODEL OF THE HISTORY OF THE GRANTS - UI-3.
//
// Every question asks for the columns that the screen shows and for nothing
// else - and the money of a grant and the cover that the server took are read
// as TEXT (`granted_value_zar::text`), so that the EXACT decimal of the
// database arrives and the browser never touches the digits of an amount.
//
// THE CONTRACT - the question that the interface asks:
//
//   fetchOverrides(legIds)   the grants of the legs of the load, with the
//                            reason, the truck, the value and the day that was
//                            granted, the snapshot of the policy that the
//                            server took, the maker and the moment, and the
//                            fields of the voiding
//
// There is NO network in this test: the client of the database is the fake of
// tests/support/fake-supabase.ts and it records every chain of calls.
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

/** The id of the first leg of the tests. */
const LEG_ID = '20000000-0000-4000-8000-000000000020';

/** The id of the second leg of the tests. */
const LEG_ID_TWO = '20000000-0000-4000-8000-000000000021';

/** The id of the truck of the grant. */
const VEHICLE_ID = '30000000-0000-4000-8000-000000000030';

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

/**
 * The names of the columns that were asked - the cast of a column is not a
 * part of the name.
 *
 * @param chain the chain
 * @returns the names
 */
function namesOf(chain: FakeChain | null): string[] {
  return columnsOf(chain)
    .map((column) => column.split('::')[0].trim())
    .sort();
}

beforeEach(() => {
  fake.reset();
});

describe('fetchOverrides - the read of the history of the grants', () => {
  it('asks for the columns of the history and for nothing else', async () => {
    fake.rows = [];

    await api.fetchOverrides([LEG_ID]);

    expect(namesOf(lastChainOf('git_overrides'))).toEqual(
      [
        'created_at',
        'created_by',
        'granted_cover_limit_zar',
        'granted_delivery_date',
        'granted_policy_expiry',
        'granted_policy_number',
        'granted_value_zar',
        'granted_vehicle_id',
        'id',
        'leg_id',
        'reason',
        'voided_at',
        'voided_reason',
      ].sort(),
    );
  });

  it('reads the money and the cover of the grant as TEXT', async () => {
    fake.rows = [];

    await api.fetchOverrides([LEG_ID]);

    const columns = columnsOf(lastChainOf('git_overrides'));

    expect(columns).toContain('granted_value_zar::text');
    expect(columns).toContain('granted_cover_limit_zar::text');
  });

  it('asks for the legs of the load and for nothing else', async () => {
    fake.rows = [];

    await api.fetchOverrides([LEG_ID, LEG_ID_TWO]);

    const chain = lastChainOf('git_overrides');

    expect(chain?.table).toBe('git_overrides');
    expect(chain?.filters.leg_id).toBe(`in.(${LEG_ID},${LEG_ID_TWO})`);
  });

  it('asks for NOTHING when there is no leg at all', async () => {
    fake.rows = [];

    await api.fetchOverrides([]);

    expect(chainsOf('git_overrides')).toEqual([]);
  });

  it('keeps the leg and the id of every grant - the mapping is stable', async () => {
    fake.rows = [
      {
        id: '40000000-0000-4000-8000-000000000040',
        leg_id: LEG_ID,
        reason: 'E2E the customer confirmed the value',
        granted_vehicle_id: VEHICLE_ID,
        granted_value_zar: '75000.00',
        granted_delivery_date: '2030-01-01',
        granted_policy_number: 'E2E-POL-001',
        granted_cover_limit_zar: '100000.00',
        granted_policy_expiry: '2031-01-01',
        voided_at: null,
        voided_reason: null,
        created_by: 'e2e0000-0000-4000-8000-000000000002',
        created_at: '2026-12-02T08:00:00.000Z',
      },
    ];

    const overrides = await api.fetchOverrides([LEG_ID]);

    expect(overrides.length).toBe(1);
    expect(overrides[0].id).toBe('40000000-0000-4000-8000-000000000040');
    expect(overrides[0].leg_id).toBe(LEG_ID);
    expect(overrides[0].reason).toBe('E2E the customer confirmed the value');
  });

  it('keeps the amount and the cover STRINGS - the browser never counts with them', async () => {
    fake.rows = [
      {
        id: '40000000-0000-4000-8000-000000000040',
        leg_id: LEG_ID,
        reason: 'E2E the customer confirmed the value',
        granted_vehicle_id: VEHICLE_ID,
        granted_value_zar: '12345678901234567.89',
        granted_delivery_date: '2030-01-01',
        granted_policy_number: 'E2E-POL-001',
        granted_cover_limit_zar: '987654321012345.67',
        granted_policy_expiry: '2031-01-01',
        voided_at: null,
        voided_reason: null,
        created_by: 'e2e0000-0000-4000-8000-000000000002',
        created_at: '2026-12-02T08:00:00.000Z',
      },
    ];

    const overrides = await api.fetchOverrides([LEG_ID]);

    expect(typeof overrides[0].granted_value_zar).toBe('string');
    expect(overrides[0].granted_value_zar).toBe('12345678901234567.89');
    expect(typeof overrides[0].granted_cover_limit_zar).toBe('string');
    expect(overrides[0].granted_cover_limit_zar).toBe('987654321012345.67');
  });

  it('keeps the snapshot and the voiding of the server - they are facts', async () => {
    fake.rows = [
      {
        id: '40000000-0000-4000-8000-000000000040',
        leg_id: LEG_ID,
        reason: 'E2E the customer confirmed the value',
        granted_vehicle_id: VEHICLE_ID,
        granted_value_zar: '75000.00',
        granted_delivery_date: '2030-01-01',
        granted_policy_number: 'E2E-POL-001',
        granted_cover_limit_zar: '100000.00',
        granted_policy_expiry: '2031-01-01',
        voided_at: '2026-12-03T09:00:00.000Z',
        voided_reason: 'E2E the policy of the truck changed',
        created_by: 'e2e0000-0000-4000-8000-000000000002',
        created_at: '2026-12-02T08:00:00.000Z',
      },
    ];

    const overrides = await api.fetchOverrides([LEG_ID]);

    expect(overrides[0].granted_policy_number).toBe('E2E-POL-001');
    expect(overrides[0].granted_policy_expiry).toBe('2031-01-01');
    expect(overrides[0].voided_at).toBe('2026-12-03T09:00:00.000Z');
    expect(overrides[0].voided_reason).toBe('E2E the policy of the truck changed');
    expect(overrides[0].created_by).toBe('e2e0000-0000-4000-8000-000000000002');
    expect(overrides[0].created_at).toBe('2026-12-02T08:00:00.000Z');
  });

  it('reads the load of the leg with the grants of the leg', async () => {
    fake.rows = [];

    await api.fetchOverrides([LEG_ID]);

    // THE READ OF THE GRANTS IS NOT A READ OF THE TABLE OF THE MONEY
    expect(chainsOf('leg_financials')).toEqual([]);
    expect(chainsOf('loads')).toEqual([]);
  });

  it('a read that is broken is an ERROR and never an empty list', async () => {
    fake.error = { message: 'the fake database is broken' };

    await expect(api.fetchOverrides([LEG_ID])).rejects.toThrow('the fake database is broken');
  });
});
