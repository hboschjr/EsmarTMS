import { describe, expect, it, vi } from 'vitest';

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
import * as decimal from '../src/decimal';

// ---------------------------------------------------------------------------
// THE MONEY OF A LEG - UI-2B.
//
// WHAT IS PROVED HERE
//   * the money is TEXT - "1.005" goes out as "1.005" and no number of
//     JavaScript is ever built of it;
//   * the amount of the money has a rule of its OWN: it is an UNSIGNED plain
//     decimal - the rule of the value of a load allows a minus and the money
//     of a leg does not;
//   * the body of the INSERT carries the leg and the fields of the business
//     and NOTHING that belongs to the server;
//   * the body of the UPDATE carries ONLY the fields that the reader typed;
//   * the LOCK sends locked_at and the UNLOCK sends locked_at of NULL, and
//     neither of them sends locked_by;
//   * a blank that is required, a text that is not a decimal and a USD without
//     a rate are REFUSED and NOTHING is written.
//
// THE CONTRACT - the helpers of the money of a leg:
//
//   isPlainUnsignedDecimal(value)     the rule of an amount of the money
//   FINANCIAL_CURRENCIES              the two currencies: ZAR and USD
//   financialInsertPayload(values)    the body of the INSERT of a row
//   financialUpdatePayload(values)    the body of the UPDATE of a row
//   financialLockPayload(lockedAt)    the body of the LOCK of a row
//   financialUnlockPayload()          the body of the UNLOCK of a row
//
// THE HELPERS DO NOT EXIST YET
//   The helpers of the money of a leg are written by the next step - these
//   tests read them through the contract below, so that a missing helper
//   fails the TEST and says what is missing.
// ---------------------------------------------------------------------------

/** The id of the leg of the tests. */
const LEG_ID = '20000000-0000-4000-8000-000000000020';

/** The rule of an amount of the money of a leg. */
interface MoneyRule {
  isPlainUnsignedDecimal: (value: string | null | undefined) => boolean;
}

/** The values that the form of the money of a leg carries. */
interface FinancialValues {
  legId?: string;
  customerRateShare?: string;
  customerCurrency?: string;
  transporterCost?: string;
  costCurrency?: string;
  usdZarRate?: string | null;
  rateDate?: string | null;
  rateSource?: string | null;
}

/** The builders of the bodies of the money of a leg. */
interface FinancialPayloads {
  financialInsertPayload: (values: FinancialValues) => Record<string, unknown>;
  financialUpdatePayload: (values: FinancialValues) => Record<string, unknown>;
  financialLockPayload: (lockedAt: string) => Record<string, unknown>;
  financialUnlockPayload: () => Record<string, unknown>;
  FINANCIAL_CURRENCIES: readonly string[];
}

/** The rule of the money, read through the contract. */
const money = decimal as unknown as MoneyRule;

/** The bodies of the money, read through the contract. */
const bodies = api as unknown as FinancialPayloads;

/**
 * The helper that does not exist yet - the test fails with a clear word
 * instead of a mystery of TypeScript.
 *
 * @param name  the name of the helper
 * @param value the helper itself
 * @returns the helper
 */
function helper<T>(name: string, value: T | undefined): T {
  if (typeof value !== 'function') {
    throw new Error(`UI-2B has to write "${name}" - it does not exist yet`);
  }

  return value as T;
}

/**
 * The rule of an amount of the money.
 *
 * @param value the text
 * @returns true when the text is a plain unsigned decimal
 */
function isUnsigned(value: string | null | undefined): boolean {
  return helper('isPlainUnsignedDecimal', money.isPlainUnsignedDecimal)(value);
}

/**
 * The body of the INSERT of a row of money.
 *
 * @param values the values of the form
 * @returns the body
 */
function insertBody(values: FinancialValues): Record<string, unknown> {
  return helper('financialInsertPayload', bodies.financialInsertPayload)(values);
}

/**
 * The body of the UPDATE of a row of money.
 *
 * @param values the values that the reader typed
 * @returns the body
 */
function updateBody(values: FinancialValues): Record<string, unknown> {
  return helper('financialUpdatePayload', bodies.financialUpdatePayload)(values);
}

/**
 * The body of the LOCK of a row of money.
 *
 * @param lockedAt the moment of the lock
 * @returns the body
 */
function lockBody(lockedAt: string): Record<string, unknown> {
  return helper('financialLockPayload', bodies.financialLockPayload)(lockedAt);
}

/**
 * The body of the UNLOCK of a row of money.
 *
 * @returns the body
 */
function unlockBody(): Record<string, unknown> {
  return helper('financialUnlockPayload', bodies.financialUnlockPayload)();
}

describe('the rule of an amount of the money', () => {
  it('takes the digits with at most one point', () => {
    expect(isUnsigned('1')).toBe(true);
    expect(isUnsigned('0')).toBe(true);
    expect(isUnsigned('12.34')).toBe(true);
    expect(isUnsigned('0.00')).toBe(true);
  });

  it('takes an amount with more than two decimals - the database rounds it', () => {
    expect(isUnsigned('1.005')).toBe(true);
    expect(isUnsigned('400000.125')).toBe(true);
  });

  it('refuses a minus - the money of a leg is not a debt', () => {
    expect(isUnsigned('-1')).toBe(false);
    expect(isUnsigned('-0.004')).toBe(false);
    expect(isUnsigned('-')).toBe(false);
  });

  it('refuses the forms of JavaScript', () => {
    expect(isUnsigned('1e3')).toBe(false);
    expect(isUnsigned('1E3')).toBe(false);
    expect(isUnsigned('0x10')).toBe(false);
    expect(isUnsigned('0b101')).toBe(false);
    expect(isUnsigned('+1')).toBe(false);
    expect(isUnsigned('Infinity')).toBe(false);
    expect(isUnsigned('-Infinity')).toBe(false);
    expect(isUnsigned('NaN')).toBe(false);
  });

  it('refuses the thousands, the symbol of the money and the words', () => {
    expect(isUnsigned('1 000')).toBe(false);
    expect(isUnsigned('1,000')).toBe(false);
    expect(isUnsigned('1_000')).toBe(false);
    expect(isUnsigned('R400 000.00')).toBe(false);
    expect(isUnsigned('$400')).toBe(false);
    expect(isUnsigned('forty thousand')).toBe(false);
  });

  it('refuses a blank and a text that is not a decimal at all', () => {
    expect(isUnsigned('')).toBe(false);
    expect(isUnsigned('   ')).toBe(false);
    expect(isUnsigned('abc')).toBe(false);
    expect(isUnsigned('1.2.3')).toBe(false);
    expect(isUnsigned(null)).toBe(false);
    expect(isUnsigned(undefined)).toBe(false);
  });

  it('is a rule of its OWN - the value of a load still allows a minus', () => {
    expect(decimal.isPlainDecimal('-1')).toBe(true);
    expect(isUnsigned('-1')).toBe(false);
  });
});

describe('the currencies of the money', () => {
  it('knows exactly two currencies', () => {
    const currencies = helper('FINANCIAL_CURRENCIES', bodies.FINANCIAL_CURRENCIES);

    expect([...currencies]).toEqual(['ZAR', 'USD']);
  });
});

// ---------------------------------------------------------------------------
// THE DAY OF THE RATE - UI-2B.
//
//   The day of the rate is a DAY and not a text: the column of the database
//   carries a date and the browser may not send it a word.  A day that is not
//   a day - "31/12/2030", "2030/01/01", "2030-13-01", "not a day" - is
//   REFUSED by the helpers of the money, in front of the reader, and NOTHING
//   goes out: the money of a leg is never written with a day that the
//   database did not ask for.
//
//   The blank of the day is NOT a bad day: a money of ZAR only may leave the
//   rate, the day and the source out of the body.
// ---------------------------------------------------------------------------

describe('the day of the rate', () => {
  it('refuses a day that is not a day - the INSERT of a row of money writes NOTHING', () => {
    for (const day of ['31/12/2030', '2030/01/01', '2030-13-01', 'not a day', 'the first of January']) {
      expect(() =>
        insertBody({
          legId: LEG_ID,
          customerRateShare: '20000.00',
          customerCurrency: 'USD',
          transporterCost: '15000.00',
          costCurrency: 'ZAR',
          usdZarRate: '18.25',
          rateDate: day,
        }),
      ).toThrow(/date|day/i);
    }
  });

  it('refuses a day that is not a day - the UPDATE of a row of money writes NOTHING', () => {
    for (const day of ['31/12/2030', '2030/01/01', '2030-13-01', 'not a day', 'the first of January']) {
      expect(() => updateBody({ rateDate: day })).toThrow(/date|day/i);
    }
  });

  it('takes a day that is a day', () => {
    const body = insertBody({
      legId: LEG_ID,
      customerRateShare: '20000.00',
      customerCurrency: 'USD',
      transporterCost: '15000.00',
      costCurrency: 'ZAR',
      usdZarRate: '18.25',
      rateDate: '2030-01-01',
    });

    expect(body.rate_date).toBe('2030-01-01');
  });

  it('leaves the day out when it is blank - a money of ZAR only needs no day', () => {
    const body = insertBody({
      legId: LEG_ID,
      customerRateShare: '20000.00',
      customerCurrency: 'ZAR',
      transporterCost: '15000.00',
      costCurrency: 'ZAR',
      rateDate: '',
    });

    expect(Object.keys(body)).not.toContain('rate_date');
  });

  // ---------------------------------------------------------------------------
  // THE BOUNDARIES OF THE CALENDAR (B3)
  //
  //   The day of the rate is a day of the CALENDAR and not a text: the day of
  //   a month that has no thirtieth, the day zero of a month and the month
  //   thirteen are refused - and the twenty-ninth of February is a day only
  //   in a LEAP year (the year of the calendar, never the year of JavaScript).
  //
  //   The cases are TABLE driven: every case is one line of the table and the
  //   INSERT and the UPDATE are checked with the same table.
  // ---------------------------------------------------------------------------
  const NOT_A_DAY = [
    '2030-02-29', // 2030 is NOT a leap year
    '1900-02-29', // 1900 is NOT a leap year (the century is not a leap year)
    '2030-04-31', // April has thirty days
    '2030-01-00', // the day zero does not exist
    '2030-13-01', // the month thirteen does not exist
  ];

  const A_DAY = [
    '2028-02-29', // 2028 IS a leap year
    '2000-02-29', // 2000 IS a leap year (the century is a leap year)
    '2030-01-31', // January has thirty-one days
    '2030-02-28', // February has twenty-eight days
    '2030-04-30', // April has thirty days
    '2030-12-31', // December has thirty-one days
  ];

  it('refuses every day that is not a day of the calendar - the INSERT writes NOTHING', () => {
    for (const day of NOT_A_DAY) {
      expect(() =>
        insertBody({
          legId: LEG_ID,
          customerRateShare: '20000.00',
          customerCurrency: 'USD',
          transporterCost: '15000.00',
          costCurrency: 'ZAR',
          usdZarRate: '18.25',
          rateDate: day,
        }),
        `the INSERT has to refuse the day ${day}`,
      ).toThrow(/date|day/i);
    }
  });

  it('refuses every day that is not a day of the calendar - the UPDATE writes NOTHING', () => {
    for (const day of NOT_A_DAY) {
      expect(
        () => updateBody({ rateDate: day }),
        `the UPDATE has to refuse the day ${day}`,
      ).toThrow(/date|day/i);
    }
  });

  it('takes every day that is a day of the calendar - the INSERT carries it', () => {
    for (const day of A_DAY) {
      const body = insertBody({
        legId: LEG_ID,
        customerRateShare: '20000.00',
        customerCurrency: 'USD',
        transporterCost: '15000.00',
        costCurrency: 'ZAR',
        usdZarRate: '18.25',
        rateDate: day,
      });

      expect(body.rate_date, `the INSERT has to carry the day ${day}`).toBe(day);
    }
  });

  it('takes every day that is a day of the calendar - the UPDATE carries it', () => {
    for (const day of A_DAY) {
      const body = updateBody({ rateDate: day });

      expect(body.rate_date, `the UPDATE has to carry the day ${day}`).toBe(day);
    }
  });

  // ---------------------------------------------------------------------------
  // THE DAY THAT WAS TYPED WITH SPACES AROUND IT (B6)
  //
  //   The day is validated as the TRIMMED text - and the day that goes out
  //   has to be the TRIMMED text as well: the spaces around the day are not
  //   part of the day of the calendar and the database would refuse them.
  // ---------------------------------------------------------------------------
  it('takes the day of the rate without the spaces around it - the INSERT carries it', () => {
    const body = insertBody({
      legId: LEG_ID,
      customerRateShare: '20000.00',
      customerCurrency: 'USD',
      transporterCost: '15000.00',
      costCurrency: 'ZAR',
      usdZarRate: '18.25',
      rateDate: ' 2030-01-01 ',
    });

    expect(body.rate_date).toBe('2030-01-01');
  });

  it('takes the day of the rate without the spaces around it - the UPDATE carries it', () => {
    const body = updateBody({ rateDate: ' 2030-01-01 ' });

    expect(body.rate_date).toBe('2030-01-01');
  });
});

describe('the body of the INSERT of a row of money', () => {
  it('carries the leg and the fields of the business and nothing else', () => {
    const body = insertBody({
      legId: LEG_ID,
      customerRateShare: '20000.00',
      customerCurrency: 'ZAR',
      transporterCost: '15000.00',
      costCurrency: 'ZAR',
    });

    expect(body).toEqual({
      leg_id: LEG_ID,
      customer_rate_share: '20000.00',
      customer_currency: 'ZAR',
      transporter_cost: '15000.00',
      cost_currency: 'ZAR',
    });
  });

  it('keeps the money as the string that was typed', () => {
    const body = insertBody({
      legId: LEG_ID,
      customerRateShare: '1.005',
      customerCurrency: 'ZAR',
      transporterCost: '400000.125',
      costCurrency: 'ZAR',
    });

    expect(body.customer_rate_share).toBe('1.005');
    expect(body.transporter_cost).toBe('400000.125');
    expect(typeof body.customer_rate_share).toBe('string');
    expect(typeof body.transporter_cost).toBe('string');
  });

  it('carries the rate, the day and the source when they are there', () => {
    const body = insertBody({
      legId: LEG_ID,
      customerRateShare: '20000.00',
      customerCurrency: 'USD',
      transporterCost: '15000.00',
      costCurrency: 'ZAR',
      usdZarRate: '18.25',
      rateDate: '2030-01-01',
      rateSource: 'the rate of the morning',
    });

    expect(body.usd_zar_rate).toBe('18.25');
    expect(body.rate_date).toBe('2030-01-01');
    expect(body.rate_source).toBe('the rate of the morning');
  });

  it('leaves out the rate and the day when they are blank', () => {
    const body = insertBody({
      legId: LEG_ID,
      customerRateShare: '20000.00',
      customerCurrency: 'ZAR',
      transporterCost: '15000.00',
      costCurrency: 'ZAR',
      usdZarRate: null,
      rateDate: null,
      rateSource: null,
    });

    expect(Object.keys(body)).not.toContain('usd_zar_rate');
    expect(Object.keys(body)).not.toContain('rate_date');
    expect(Object.keys(body)).not.toContain('rate_source');
  });

  it('never carries the caller and never carries the lock', () => {
    const body = insertBody({
      legId: LEG_ID,
      customerRateShare: '20000.00',
      customerCurrency: 'ZAR',
      transporterCost: '15000.00',
      costCurrency: 'ZAR',
    });

    for (const forbidden of ['id', 'entered_by', 'locked_at', 'locked_by', 'created_at']) {
      expect(Object.keys(body), `the body must not carry ${forbidden}`).not.toContain(forbidden);
    }
  });

  it('refuses a blank that is required', () => {
    expect(() =>
      insertBody({
        legId: LEG_ID,
        customerRateShare: '',
        customerCurrency: 'ZAR',
        transporterCost: '15000.00',
        costCurrency: 'ZAR',
      }),
    ).toThrow(/customer rate share|customer_rate_share/i);

    expect(() =>
      insertBody({
        legId: LEG_ID,
        customerRateShare: '20000.00',
        customerCurrency: 'ZAR',
        transporterCost: '   ',
        costCurrency: 'ZAR',
      }),
    ).toThrow(/transporter cost|transporter_cost/i);
  });

  it('refuses an amount that is not a plain decimal', () => {
    expect(() =>
      insertBody({
        legId: LEG_ID,
        customerRateShare: '1e3',
        customerCurrency: 'ZAR',
        transporterCost: '15000.00',
        costCurrency: 'ZAR',
      }),
    ).toThrow(/customer rate share|customer_rate_share/i);

    expect(() =>
      insertBody({
        legId: LEG_ID,
        customerRateShare: '20000.00',
        customerCurrency: 'ZAR',
        transporterCost: '-5',
        costCurrency: 'ZAR',
      }),
    ).toThrow(/transporter cost|transporter_cost/i);
  });

  it('refuses a currency that is not ZAR and not USD', () => {
    expect(() =>
      insertBody({
        legId: LEG_ID,
        customerRateShare: '20000.00',
        customerCurrency: 'EUR',
        transporterCost: '15000.00',
        costCurrency: 'ZAR',
      }),
    ).toThrow(/currency/i);

    expect(() =>
      insertBody({
        legId: LEG_ID,
        customerRateShare: '20000.00',
        customerCurrency: 'ZAR',
        transporterCost: '15000.00',
        costCurrency: 'eur',
      }),
    ).toThrow(/currency/i);
  });

  it('refuses a USD without a rate and without a day', () => {
    expect(() =>
      insertBody({
        legId: LEG_ID,
        customerRateShare: '20000.00',
        customerCurrency: 'USD',
        transporterCost: '15000.00',
        costCurrency: 'ZAR',
      }),
    ).toThrow(/rate/i);

    expect(() =>
      insertBody({
        legId: LEG_ID,
        customerRateShare: '20000.00',
        customerCurrency: 'ZAR',
        transporterCost: '15000.00',
        costCurrency: 'USD',
        usdZarRate: '18.25',
      }),
    ).toThrow(/date|day/i);
  });

  it('refuses a rate that is not positive', () => {
    expect(() =>
      insertBody({
        legId: LEG_ID,
        customerRateShare: '20000.00',
        customerCurrency: 'USD',
        transporterCost: '15000.00',
        costCurrency: 'ZAR',
        usdZarRate: '0',
        rateDate: '2030-01-01',
      }),
    ).toThrow(/rate/i);

    expect(() =>
      insertBody({
        legId: LEG_ID,
        customerRateShare: '20000.00',
        customerCurrency: 'USD',
        transporterCost: '15000.00',
        costCurrency: 'ZAR',
        usdZarRate: '-18.25',
        rateDate: '2030-01-01',
      }),
    ).toThrow(/rate/i);
  });
});

describe('the body of the UPDATE of a row of money', () => {
  it('carries ONLY the fields that the reader typed', () => {
    const body = updateBody({ transporterCost: '25000.00' });

    expect(body).toEqual({ transporter_cost: '25000.00' });
  });

  it('carries nothing at all when nothing was typed', () => {
    expect(updateBody({})).toEqual({});
  });

  it('sends NULL when a field was cleared on purpose', () => {
    const body = updateBody({ usdZarRate: null, rateDate: null });

    expect(body).toEqual({ usd_zar_rate: null, rate_date: null });
  });

  it('keeps the money as the string that was typed', () => {
    const body = updateBody({ customerRateShare: '1.005' });

    expect(body.customer_rate_share).toBe('1.005');
    expect(typeof body.customer_rate_share).toBe('string');
  });

  it('never carries the leg, the caller and the lock', () => {
    const body = updateBody({
      customerRateShare: '20000.00',
      customerCurrency: 'ZAR',
      transporterCost: '15000.00',
      costCurrency: 'ZAR',
    });

    for (const forbidden of ['leg_id', 'entered_by', 'locked_at', 'locked_by']) {
      expect(Object.keys(body), `the body must not carry ${forbidden}`).not.toContain(forbidden);
    }
  });

  it('refuses an amount that is not a plain decimal', () => {
    expect(() => updateBody({ customerRateShare: '1e3' })).toThrow(/customer rate share|customer_rate_share/i);
    expect(() => updateBody({ transporterCost: '-5' })).toThrow(/transporter cost|transporter_cost/i);
  });

  it('refuses a currency that is not ZAR and not USD', () => {
    expect(() => updateBody({ customerCurrency: 'EUR' })).toThrow(/currency/i);
  });
});

describe('the lock of a row of money', () => {
  it('sends the moment of the lock and nothing else', () => {
    const body = lockBody('2030-01-01T09:00:00.000Z');

    expect(body).toEqual({ locked_at: '2030-01-01T09:00:00.000Z' });
  });

  it('sends NULL when the row is unlocked', () => {
    const body = unlockBody();

    expect(body).toEqual({ locked_at: null });
  });

  it('never sends the locker - the server stamps it', () => {
    expect(Object.keys(lockBody('2030-01-01T09:00:00.000Z'))).not.toContain('locked_by');
    expect(Object.keys(unlockBody())).not.toContain('locked_by');
  });
});
