import { describe, expect, it } from 'vitest';

// ---------------------------------------------------------------------------
// THE VALUE OF A LOAD - the money of Herman.
//
// The value of a load is money in South Africa.  It is shown as
// "R1 234 567.50" and not as the raw number 1234567.5: the thousands are
// separated with a NO-BREAK SPACE, the decimal POINT is a full stop and the
// cents are always there.
//
// THERE IS NO SPACE AFTER THE "R" - "R400 000.00" and never "R 400 000.00".
//
// THE RULE OF THE AMOUNTS (Herman)
//   An amount is ROUNDED - never refused - to two decimals, and ONLY THE
//   THIRD DECIMAL DECIDES.  That rounding happens in the DATABASE and not in
//   the browser: the column of the amount carries two decimals and the
//   trigger of the table rounds it.
//
//   So a value with MORE than two decimals is NOT a stored amount: the
//   browser never rounds it and never shows a number that the database did
//   not send - such a value is a dash.
//
// THE MODULE IS DISPLAY ONLY
//   src/format.ts changes the TEXT of a value and nothing else.  It never
//   does arithmetic on an amount: no toFixed, no Math.round, no
//   Intl.NumberFormat - the rule of the rounding lives in one place, the
//   database (private.round_zar), and the browser only shows what it gets.
//
// THE SPACE - the space between the thousands is a NO-BREAK SPACE (U+00A0).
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

/** The money of South Africa - the space between the thousands is U+00A0. */
const ZAR = 'R1\u00A0234\u00A0567.50';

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
// THE LIMITS OF THE VALUE.
//
//   * the round hundreds of thousands, a big value, no value at all;
//   * a string with a comma is NOT a number: it is a dash, and never a
//     number that the interface made up;
//   * nothing at all is a dash: the empty string, the blank string, a word,
//     the infinities and the values that are not there.
// ---------------------------------------------------------------------------

describe('the limits of the value of a load', () => {
  it('shows the round hundreds of thousands', async () => {
    const formatZar = await loadFormatZar();

    expect(formatZar('400000.00')).toBe('R400\u00A0000.00');
    expect(formatZar(400000)).toBe('R400\u00A0000.00');
    expect(formatZar('400000')).toBe('R400\u00A0000.00');
  });

  it('shows a value with cents', async () => {
    const formatZar = await loadFormatZar();

    expect(formatZar('1234567.5')).toBe('R1\u00A0234\u00A0567.50');
  });

  it('shows a big value', async () => {
    const formatZar = await loadFormatZar();

    expect(formatZar('999999999999.99')).toBe('R999\u00A0999\u00A0999\u00A0999.99');
  });

  it('shows no value at all', async () => {
    const formatZar = await loadFormatZar();

    expect(formatZar(0)).toBe('R0.00');
    expect(formatZar('0')).toBe('R0.00');
  });

  it('shows the amount of a value whose text carries leading zeroes', async () => {
    const formatZar = await loadFormatZar();

    // THE LEADING ZEROES ARE NOT PART OF THE AMOUNT: the amount is the
    // number and not its text - "00012" is twelve rand and never twelve
    // hundred and twelve.
    expect(formatZar('00012')).toBe('R12.00');

    // and the zero of the zeros is still the zero
    expect(formatZar('000')).toBe('R0.00');
    expect(formatZar('000.00')).toBe('R0.00');
  });

  it('shows a value below zero', async () => {
    const formatZar = await loadFormatZar();

    expect(formatZar('-1500.5')).toBe('-R1\u00A0500.50');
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

  // ---------------------------------------------------------------------------
  // THE EDGES OF THE TEXT OF A VALUE (S4)
  //
  //   The leading zeroes, the minus in front of the zeroes and the decimals
  //   that are not decimals are the edges of the TEXT that the reader typed:
  //
  //   * "0000" is the zero and the zero of the zeroes is still the zero;
  //   * "-00012" is the minus of the twelve and the minus of the zeroes is
  //     the zero - never "-R0.00";
  //   * "000.50" is the fifty cents and the leading zeroes are not part of
  //     the amount;
  //   * "00012.345" is NOT a plain decimal (three decimals) and it is
  //     therefore a dash - never an amount that the interface made up.
  // ---------------------------------------------------------------------------
  it('shows the edges of the text of a value', async () => {
    const formatZar = await loadFormatZar();

    expect(formatZar('0000')).toBe('R0.00');
    expect(formatZar('-00012')).toBe('-R12.00');
    expect(formatZar('000.50')).toBe('R0.50');
    expect(formatZar('-0000')).toBe('R0.00');
    expect(formatZar('00012.345')).toBe('-');
  });
});

// ---------------------------------------------------------------------------
// ONLY THE PLAIN DECIMALS.
//
//   A value that comes as a STRING was read with Number(), and Number() knows
//   the forms of JavaScript and not the forms of a decimal number: "0x10" is
//   the sixteen, "0b11" is the three, "1e3" is the thousand, "+5" is the
//   five, ".5" is the half and "5." is the five.  The interface then showed
//   money that the database never sent.
//
//   * only a plain decimal string is a number: the forms of JavaScript are a
//     dash;
//   * the zero of the negative zero is a zero: "-0", "-0.00" and the number
//     -0 are "R0.00" and never "-R0.00";
//   * the plain decimals are untouched.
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

    expect(formatZar(-0)).toBe('R0.00');
    expect(formatZar('-0')).toBe('R0.00');
    expect(formatZar('-0.00')).toBe('R0.00');
  });

  it('leaves the plain decimals alone', async () => {
    const formatZar = await loadFormatZar();

    expect(formatZar('400000')).toBe('R400\u00A0000.00');
    expect(formatZar('1234567.5')).toBe('R1\u00A0234\u00A0567.50');
    expect(formatZar('-1500.5')).toBe('-R1\u00A0500.50');
  });
});

// ---------------------------------------------------------------------------
// THE ROUNDING IS THE WORK OF THE DATABASE - never of the browser.
//
// Herman's rule: an amount is ROUNDED to two decimals and ONLY THE THIRD
// DECIMAL DECIDES.  The rounding happens in the database (the function
// private.round_zar and the trigger of every table of money) and the column
// of the amount carries two decimals.
//
// So a value with MORE than two decimals is NOT a stored amount.  The
// browser NEVER rounds it - it shows a dash, because a number that the
// browser made up is worse than no number at all.
// ---------------------------------------------------------------------------

describe('the rounding is the work of the database', () => {
  it('never rounds a value with more than two decimals', async () => {
    const formatZar = await loadFormatZar();

    expect(formatZar('0.005')).toBe('-');
    expect(formatZar(1.005)).toBe('-');
    expect(formatZar('2.675')).toBe('-');
    expect(formatZar('1.00499')).toBe('-');
    expect(formatZar('400000.125')).toBe('-');
  });

  it('shows a stored amount with two decimals', async () => {
    const formatZar = await loadFormatZar();

    expect(formatZar('0.01')).toBe('R0.01');
    expect(formatZar('0.10')).toBe('R0.10');
    expect(formatZar('1.05')).toBe('R1.05');
    expect(formatZar('400000.13')).toBe('R400\u00A0000.13');
    expect(formatZar('-0.01')).toBe('-R0.01');
  });
});
