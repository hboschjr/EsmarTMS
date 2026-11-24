import { describe, expect, it } from 'vitest';

import * as format from '../src/format';

// ---------------------------------------------------------------------------
// THE MONEY OF A LEG IN THE CURRENCY OF THE MONEY - UI-2B.
//
// THE SIGN OF THE MONEY BELONGS TO THE CURRENCY OF THE MONEY
//   A dollar is not a rand.  The money of a leg carries TWO currencies - the
//   currency of the share of the customer and the currency of the cost of the
//   transporter - and an amount in a foreign currency is shown with ITS OWN
//   currency:
//
//     USD 40 000.00    and never    R40 000.00
//
//   A rand is still a rand: the amount of a ZAR row keeps the "R" of South
//   Africa, the thousands are separated with a NO-BREAK SPACE (U+00A0) and the
//   cents are always there.
//
//   The rule of the value of a LOAD does not change: it is the money of South
//   Africa and it is shown with formatZar.
//
// THE HELPER DOES NOT EXIST YET
//   The helper of the money is written by the next step - this test reads it
//   through the contract below, so that a missing helper fails the TEST and
//   says what is missing.
//
// THE BROWSER NEVER ROUNDS AN AMOUNT
//   The helper is DISPLAY ONLY: it changes the TEXT of a value and it does no
//   arithmetic on an amount - no Number(), no parseFloat, no rounding of
//   JavaScript.  A value with MORE than two decimals is not a stored amount
//   (the database rounds it, with the rule of Herman) and such a value is a
//   dash: the interface never shows a number that the database did not send.
//
// THE CONTRACT - the helper of the money of a leg:
//
//   formatMoney(value, currency)   the amount in ITS OWN currency
//
//   It lives in src/format.ts - the module of the values of the interface -
//   and it takes the amount and the currency of the money.
// ---------------------------------------------------------------------------

/** The planned signature of the helper of the money of a leg. */
type FormatMoney = (
  value: number | string | null | undefined,
  currency: string | null | undefined,
) => string;

/** The planned module of the values - the compiler may not follow it. */
interface FormatContract {
  formatMoney?: FormatMoney;
}

/** The values of the interface - read through the contract. */
const display = format as unknown as FormatContract;

/**
 * The helper that does not exist yet - the test fails with a clear word
 * instead of a mystery of TypeScript.
 *
 * @param name  the name of the helper
 * @param value the helper itself
 * @returns the helper
 */
function helper(name: string, value: unknown): FormatMoney {
  if (typeof value !== 'function') {
    throw new Error(`UI-2B has to write "${name}" - it does not exist yet`);
  }

  return value as FormatMoney;
}

/**
 * The money of a leg in the currency of the money.
 *
 * @param value    the amount
 * @param currency the currency of the amount
 * @returns the money
 */
function money(value: number | string | null | undefined, currency: string | null | undefined): string {
  return helper('formatMoney', display.formatMoney)(value, currency);
}

/** The money of South Africa - the thousands are separated with U+00A0. */
const RAND = 'R20\u00A0000.00';

/** The money of the world - the space after the currency is a space. */
const DOLLAR = 'USD 40\u00A0000.00';

describe('the money of a leg in the currency of the money', () => {
  it('shows the share of the customer in rand - it keeps the R of South Africa', () => {
    expect(money('20000.00', 'ZAR')).toBe(RAND);
  });

  it('shows the cost of the transporter in rand', () => {
    expect(money('15000.00', 'ZAR')).toBe('R15\u00A0000.00');
  });

  it('shows the share of the customer in dollars - with its OWN currency', () => {
    // NOT "R40 000.00" - a dollar that wears the sign of the rand is a lie
    // that the reader cannot see through.
    expect(money('40000.00', 'USD')).toBe(DOLLAR);
  });

  it('shows the cost of the transporter in dollars', () => {
    expect(money('35000.00', 'USD')).toBe('USD 35\u00A0000.00');
  });

  it('keeps the rule of the value of a load - formatZar is the money of South Africa', () => {
    expect(format.formatZar('20000.00')).toBe(RAND);
    expect(format.formatZar('40000.00')).toBe('R40\u00A0000.00');
  });

  it('is a dash for an amount with MORE than two decimals - the rounding is the work of the database', () => {
    expect(money('1.005', 'USD')).toBe('-');
    expect(money('400000.125', 'ZAR')).toBe('-');
  });

  it('is a dash when there is no amount at all', () => {
    expect(money('', 'USD')).toBe('-');
    expect(money('   ', 'ZAR')).toBe('-');
    expect(money(null, 'USD')).toBe('-');
    expect(money(undefined, 'ZAR')).toBe('-');
  });
});
