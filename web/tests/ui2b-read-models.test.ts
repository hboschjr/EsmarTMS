import { beforeEach, describe, expect, it, vi } from 'vitest';

// the client of the database is the fake of the tests - the module of the
// database is never reached and there is NO network in this test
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

import * as api from '../src/api';
import { formatZar } from '../src/format';

import { chainsOf, fake, lastChainOf, type FakeChain } from './support/fake-supabase';

// ---------------------------------------------------------------------------
// THE READ MODEL OF THE MONEY OF A LEG - UI-2B.
//
// WHAT IS PROVED HERE
//   * the money is read as TEXT (`customer_rate_share::text`) - the exact
//     decimal of the database arrives and the browser never touches the digits
//     of an amount;
//   * the read asks for ONE leg and keeps its id;
//   * a leg that has no money yet answers null - it is not an empty row and it
//     is not an error;
//   * a read that is broken is an ERROR and never a null.
//
// THE ROUNDING IS THE WORK OF THE DATABASE
//   The fixture below is the ANSWER OF THE SERVER - the decimal that the
//   database stores and the money that the screen shows.  The rounding is
//   never done in the browser: the tests of tests/30_money.sql prove the
//   function private.round_zar and the triggers of the database, and nothing
//   here computes a rounding of its own.
//
// THE CONTRACT - the read of src/api.ts:
//
//   fetchLegFinancials(legId)   the row of the money of the leg - or null
//                               when the leg has no money yet
// ---------------------------------------------------------------------------

/** The id of the leg of the tests. */
const LEG_ID = '20000000-0000-4000-8000-000000000020';

/** The row of the money of a leg - the money is TEXT. */
interface FinancialRow {
  leg_id: string;
  customer_rate_share: string | null;
  customer_currency: string | null;
  transporter_cost: string | null;
  cost_currency: string | null;
  usd_zar_rate: string | null;
  rate_date: string | null;
  rate_source: string | null;
  entered_by: string | null;
  locked_at: string | null;
  locked_by: string | null;
}

/** The contract of the read of the money of a leg. */
interface FinancialRead {
  fetchLegFinancials: (legId: string) => Promise<FinancialRow | null>;
}

/** The read of the money, read through the contract. */
const reads = api as unknown as FinancialRead;

/**
 * The read of the money of a leg - the helper does not exist yet, and the
 * test fails with a clear word when it is missing.
 *
 * @param legId the id of the leg
 * @returns the row of the money, or null
 */
function fetch(legId: string): Promise<FinancialRow | null> {
  if (typeof reads.fetchLegFinancials !== 'function') {
    throw new Error('UI-2B has to write "fetchLegFinancials" - it does not exist yet');
  }

  return reads.fetchLegFinancials(legId);
}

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

describe('fetchLegFinancials - the read of the money of a leg', () => {
  it('asks the table of the money', async () => {
    fake.rows = [];

    await fetch(LEG_ID);

    expect(chainsOf('leg_financials').length).toBe(1);
    expect(lastChainOf('leg_financials')?.operation).toBe('select');
  });

  it('asks for ONE leg and keeps its id', async () => {
    fake.rows = [];

    await fetch(LEG_ID);

    expect(lastChainOf('leg_financials')?.filters.leg_id).toBe(LEG_ID);
  });

  it('reads the amounts and the rate as TEXT', async () => {
    fake.rows = [];

    await fetch(LEG_ID);

    const columns = columnsOf(lastChainOf('leg_financials'));

    expect(columns).toContain('customer_rate_share::text');
    expect(columns).toContain('transporter_cost::text');
    expect(columns).toContain('usd_zar_rate::text');
  });

  it('asks for the row and the lock and the caller', async () => {
    fake.rows = [];

    await fetch(LEG_ID);

    const columns = columnsOf(lastChainOf('leg_financials'));

    expect(columns).toContain('leg_id');
    expect(columns).toContain('customer_currency');
    expect(columns).toContain('cost_currency');
    expect(columns).toContain('rate_date');
    expect(columns).toContain('rate_source');
    expect(columns).toContain('entered_by');
    expect(columns).toContain('locked_at');
    expect(columns).toContain('locked_by');
  });

  it('keeps the text of the database - the money is never a number', async () => {
    fake.rows = [
      {
        leg_id: LEG_ID,
        customer_rate_share: '1.01',
        customer_currency: 'ZAR',
        transporter_cost: '400000.13',
        cost_currency: 'ZAR',
        usd_zar_rate: '18.250000',
        rate_date: '2030-01-01',
        rate_source: null,
        entered_by: null,
        locked_at: null,
        locked_by: null,
      },
    ];

    const row = await fetch(LEG_ID);

    expect(row?.customer_rate_share).toBe('1.01');
    expect(row?.transporter_cost).toBe('400000.13');
    expect(row?.usd_zar_rate).toBe('18.250000');
    expect(typeof row?.customer_rate_share).toBe('string');
    expect(typeof row?.usd_zar_rate).toBe('string');
  });

  it('answers null when the leg has no money yet', async () => {
    fake.rows = [];

    expect(await fetch(LEG_ID)).toBeNull();
  });

  it('a read that is broken is an ERROR and never a null', async () => {
    fake.error = { message: 'the fake database is broken' };

    await expect(fetch(LEG_ID)).rejects.toThrow('the fake database is broken');
  });
});

describe('the money that the database sent - the fixture of the rounding', () => {
  // THE ANSWER OF THE SERVER
  //   These are the decimals that private.round_zar stores and the money that
  //   the screen shows.  The browser does NOT round: it shows the text that
  //   the database sent.  The proof of the function and of the triggers is in
  //   tests/30_money.sql.
  //
  //   The amount of -0.005 is NOT in this list: the rule of the rounding gives
  //   -0.01 of it and the rule of the no-negatives REFUSES it - the server
  //   answers with an error and NOTHING is stored.  The browser never gets
  //   that far: the money of a leg is unsigned and the rule of the amounts
  //   refuses the minus before the write (tests/ui2b-financials.test.ts).
  const STORED = [
    { typed: '1.005', stored: '1.01', shown: 'R1.01' },
    { typed: '1.00499', stored: '1.00', shown: 'R1.00' },
    { typed: '400000.125', stored: '400000.13', shown: 'R400\u00A0000.13' },
    { typed: '-0.004', stored: '0.00', shown: 'R0.00' },
  ];

  it('shows the money that the database sent and not the money of the reader', () => {
    for (const row of STORED) {
      expect(formatZar(row.stored)).toBe(row.shown);
    }
  });

  it('the amount of the screen that was never rounded by the browser', () => {
    // The rule of the display is the rule of the load - an amount with more
    // than two decimals is not a stored amount and the screen shows a dash.
    expect(formatZar('1.005')).toBe('-');
    expect(formatZar('400000.125')).toBe('-');
  });

  it('the rate is NOT money - it is shown as the text that came', () => {
    // The rate keeps six decimals in the database and it is not an amount of
    // money: the display of the money is for the amounts and not for it.
    expect(formatZar('18.250000')).toBe('-');
  });
});
