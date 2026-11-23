import { describe, expect, it } from 'vitest';

// ---------------------------------------------------------------------------
// The test of S6 of the review of Dennis.
//
// The value of a load is money in South Africa.  It is shown as
// "R 1 234 567,50" and not as the raw number 1234567.5 - the thousands are
// separated, the decimal comma is used and the cents are always there.
//
// The module src/format.ts is the PLANNED module of S6: it does not exist
// yet, and this test is red until it does.  The module is loaded through a
// name that the compiler cannot follow, so that the failure is a failure of
// the TEST and not a failure of the whole file.
//
// THE SPACE - the space between the "R" and the number is a NO-BREAK SPACE
// (U+00A0) and the one between the thousands is a NO-BREAK SPACE as well.
// ---------------------------------------------------------------------------

/** The planned signature of src/format.ts. */
type FormatZar = (value: number | string | null | undefined) => string;

/**
 * The name of the planned module - the compiler may not follow it.
 *
 * The name is the one of the ROOT of the build ('/src/format'), so that the
 * loader of the test finds the module in web/src when it exists.
 */
const MODULE_PATH = '/src/format';

/** The money of South Africa - the spaces are NO-BREAK SPACES (U+00A0). */
const ZAR = 'R\u00A01\u00A0234\u00A0567,50';

/**
 * Loads the planned module of the values.
 *
 * @returns the function that formats a value
 */
async function loadFormatZar(): Promise<FormatZar> {
  let loaded: { formatZar?: FormatZar };

  try {
    loaded = (await import(MODULE_PATH)) as { formatZar?: FormatZar };
  } catch {
    throw new Error('src/format.ts does not exist yet - the planned module of S6');
  }

  if (typeof loaded.formatZar !== 'function') {
    throw new Error('src/format.ts does not export formatZar yet - the planned module of S6');
  }

  return loaded.formatZar;
}

describe('the value of a load', () => {
  it('is money of South Africa and not a raw number', async () => {
    const formatZar = await loadFormatZar();

    expect(formatZar(1234567.5)).toBe(ZAR);
  });

  it('reads a value that comes as a string', async () => {
    const formatZar = await loadFormatZar();

    expect(formatZar('1234567.5')).toBe(ZAR);
  });

  it('is a dash when the value is empty', async () => {
    const formatZar = await loadFormatZar();

    expect(formatZar(null)).toBe('-');
    expect(formatZar('')).toBe('-');
    expect(formatZar('   ')).toBe('-');
  });

  it('is a dash when the value is not a number', async () => {
    const formatZar = await loadFormatZar();

    expect(formatZar(Number.NaN)).toBe('-');
    expect(formatZar(Number.POSITIVE_INFINITY)).toBe('-');
    expect(formatZar(Number.NEGATIVE_INFINITY)).toBe('-');
    expect(formatZar('not a number')).toBe('-');
  });
});

// ---------------------------------------------------------------------------
// S-d of the review of Dennis (round 2) - THE LIMITS OF THE VALUE.
//
// THE BUG
//   The value of a load comes from the database as a NUMBER or as a STRING.
//   A string that carries a comma is NOT a number: "1,234" is a thousand two
//   hundred and thirty-four in the writing of some people and it is NOT a
//   number in JavaScript.  The module of S6 cleans the string and reads it -
//   and the clean of a string with a comma turns "1,234" into the number
//   1.234, which the interface then shows as "R 1,23": a value that was
//   never in the database.
//
// WHAT THE TEST ASKS
//   * the limits of the money: a round hundred of thousands, a big value, no
//     value at all, a half cent that rounds up and a value below zero;
//   * a string with a comma is NOT a number: it is a dash, and never a
//     number that the interface made up;
//   * nothing at all is a dash: the empty string, the blank string, a word,
//     the infinities and the values that are not there.
//
// THE SPACE - the space between the "R" and the number is a NO-BREAK SPACE
// (U+00A0) and the one between the thousands is a NO-BREAK SPACE as well.
// ---------------------------------------------------------------------------

describe('the limits of the value of a load', () => {
  it('shows the round hundreds of thousands', async () => {
    const formatZar = await loadFormatZar();

    expect(formatZar(400000)).toBe('R\u00A0400\u00A0000,00');
    expect(formatZar('400000')).toBe('R\u00A0400\u00A0000,00');
  });

  it('shows a value with cents', async () => {
    const formatZar = await loadFormatZar();

    expect(formatZar('1234567.5')).toBe('R\u00A01\u00A0234\u00A0567,50');
  });

  it('shows a big value', async () => {
    const formatZar = await loadFormatZar();

    expect(formatZar('999999999999.99')).toBe('R\u00A0999\u00A0999\u00A0999\u00A0999,99');
  });

  it('shows no value at all', async () => {
    const formatZar = await loadFormatZar();

    expect(formatZar(0)).toBe('R\u00A00,00');
    expect(formatZar('0')).toBe('R\u00A00,00');
  });

  it('rounds a half cent up', async () => {
    const formatZar = await loadFormatZar();

    expect(formatZar('0.005')).toBe('R\u00A00,01');
  });

  it('shows a value below zero', async () => {
    const formatZar = await loadFormatZar();

    expect(formatZar('-1500.5')).toBe('-R\u00A01\u00A0500,50');
  });

  it('is a dash when the string carries a comma - a comma is not a number', async () => {
    const formatZar = await loadFormatZar();

    expect(formatZar('1,234')).toBe('-');
    expect(formatZar('1.234,56')).toBe('-');
  });

  it('is a dash when there is no value at all', async () => {
    const formatZar = await loadFormatZar();

    expect(formatZar('')).toBe('-');
    expect(formatZar('   ')).toBe('-');
    expect(formatZar('abc')).toBe('-');
    expect(formatZar(Number.NaN)).toBe('-');
    expect(formatZar(Number.POSITIVE_INFINITY)).toBe('-');
    expect(formatZar(Number.NEGATIVE_INFINITY)).toBe('-');
    expect(formatZar(null)).toBe('-');
    expect(formatZar(undefined)).toBe('-');
  });
});

// ---------------------------------------------------------------------------
// S-d of the review of Dennis (round 3) - ONLY THE PLAIN DECIMALS.
//
// THE BUG
//   A value that comes as a STRING was read with Number(), and Number() knows
//   the forms of JavaScript and not the forms of a decimal number: "0x10" is
//   the sixteen, "0b11" is the three, "1e3" is the thousand, "+5" is the
//   five, ".5" is the half and "5." is the five.  The interface then showed
//   money that the database never sent - and a value above 2^53 loses its
//   precision, and the column numeric(14,2) can never reach it.
//
// THE TEST
//   * only a plain decimal string is a number: the forms of JavaScript are a
//     dash;
//   * the zero of the negative zero is a zero: "-0", "-0.00" and the number
//     -0 are "R 0,00" and never "-R 0,00";
//   * the plain decimals are untouched.
//
// THE SPACE - the space between the "R" and the number is a NO-BREAK SPACE
// (U+00A0) and the one between the thousands is a NO-BREAK SPACE as well.
// ---------------------------------------------------------------------------

describe('the plain decimals only', () => {
  it('is a dash for the forms of JavaScript', async () => {
    const formatZar = await loadFormatZar();

    expect(formatZar('0x10')).toBe('-');
    expect(formatZar('0b11')).toBe('-');
    expect(formatZar('0o7')).toBe('-');
    expect(formatZar('1e3')).toBe('-');
    expect(formatZar('1E3')).toBe('-');
    expect(formatZar('Infinity')).toBe('-');
    expect(formatZar('+5')).toBe('-');
    expect(formatZar('.5')).toBe('-');
    expect(formatZar('5.')).toBe('-');
    expect(formatZar('1_000')).toBe('-');
  });

  it('is the zero of the negative zero', async () => {
    const formatZar = await loadFormatZar();

    expect(formatZar(-0)).toBe('R\u00A00,00');
    expect(formatZar('-0')).toBe('R\u00A00,00');
    expect(formatZar('-0.00')).toBe('R\u00A00,00');
  });

  it('leaves the plain decimals alone', async () => {
    const formatZar = await loadFormatZar();

    expect(formatZar('400000')).toBe('R\u00A0400\u00A0000,00');
    expect(formatZar('1234567.5')).toBe('R\u00A01\u00A0234\u00A0567,50');
    expect(formatZar('-1500.5')).toBe('-R\u00A01\u00A0500,50');
  });
});
