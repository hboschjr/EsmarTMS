// ---------------------------------------------------------------------------
// src/format.ts - the values of the interface.
//
// THE VALUE OF A LOAD IS MONEY OF SOUTH AFRICA
//   It is shown as "R1 234 567.50" and not as the raw number 1234567.5:
//   there is NO space after the "R", the thousands are separated with a
//   NO-BREAK SPACE (U+00A0), the decimal POINT is a full stop and the cents
//   are always there.
//
// THIS MODULE IS DISPLAY ONLY - IT NEVER ROUNDS AN AMOUNT
//   The rounding of the money is the work of the DATABASE and not of the
//   browser: the rule of Herman lives in ONE place, the function
//   private.round_zar, and the triggers of the tables of money call it.  An
//   amount is ROUNDED - never refused - to two decimals, and ONLY THE THIRD
//   DECIMAL DECIDES.
//
//   So a value with MORE than two decimals is NOT a stored amount: the
//   browser never rounds it and never shows a number that the database did
//   not send - such a value is a dash.  A second rule of the money in the
//   browser would not be the same rule either: the browser counts with the
//   binary numbers of IEEE 754 and the database counts with the decimals of
//   numeric.
//
// THEREFORE: this file may not round a number and may not ask the locale of
// the browser for a number - the test web/tests/no-js-rounding.test.ts
// watches every file of web/src for the names of the rounding and of the
// parsing of a number, and there is no allow-list.  The module changes the
// TEXT of a value and nothing else: it works on the digits of the decimal
// and it does no arithmetic on an amount.
//
// THE TEXT OF A VALUE
//   A value that comes as a STRING is read as a PLAIN DECIMAL and nothing
//   else: it is trimmed and it has to be an optional minus, digits and at
//   most two digits after one point.  The forms of JavaScript - the
//   hexadecimal, the binary, the exponent, the plus, the point without
//   digits - are NOT numbers of a database, and the interface never makes up
//   a number that the database did not send.
//
//   A value that comes as a NUMBER is turned into its own text first and is
//   then read exactly like a string - so the two ways of the same amount
//   give the same money.
//
// A value that is empty - nothing at all, a blank, a word, a NaN, an
// infinity - is a dash: the cell of a table is never empty and the table
// keeps its shape.
//
// The zero of the negative zero is a zero: "-0", "-0.00" and the number -0
// are "R0.00" and never "-R0.00".
// ---------------------------------------------------------------------------

/** The dash of a value that is not there. */
export const EMPTY_VALUE = '-';

/**
 * The space between the thousands - a NO-BREAK SPACE (U+00A0), so that the
 * value never breaks into two lines.
 */
const THOUSANDS = '\u00A0';

/**
 * A plain decimal number with at most TWO decimals: an optional minus,
 * digits and at most one point with one or two digits after it.
 *
 * A value with more decimals is not a stored amount - the database stores
 * two - so it is not a value of a load.
 */
const PLAIN_DECIMAL = /^-?\d+(\.\d{1,2})?$/;

/**
 * Groups the thousands of the digits of a number.
 *
 * @param digits the digits - without a sign and without a point
 * @returns the digits with a no-break space between the thousands
 */
function group(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, THOUSANDS);
}

/**
 * The whole digits of a value without the leading zeroes of its text.
 *
 * The leading zeroes are not part of the amount: "00012" is twelve rand and
 * not twelve thousand zeroes - the amount is the number and never its text.
 * The zeroes are dropped TEXTUALLY - the digits that are left are the digits
 * of the amount: nothing is parsed, nothing is rounded and no arithmetic is
 * done on an amount anywhere.
 *
 * @param digits the digits - without a sign and without a point
 * @returns the digits without the redundant leading zeroes
 */
function withoutLeadingZeroes(digits: string): string {
  const stripped = digits.replace(/^0+/, '');

  return stripped === '' ? '0' : stripped;
}

/**
 * The value of a load as money of South Africa.
 *
 * @param value the value - a number, a number as a string or nothing
 * @returns the money, or a dash when there is no value
 */
export function formatZar(value: number | string | null | undefined): string {
  if (value === null || value === undefined) return EMPTY_VALUE;

  if (typeof value === 'number' && !Number.isFinite(value)) return EMPTY_VALUE;

  // A number is turned into its own text and is then read exactly like a
  // string - so the two ways of the same amount give the same money, and no
  // arithmetic is done on an amount anywhere.
  const text = typeof value === 'number' ? String(value) : value.trim();

  if (text === '') return EMPTY_VALUE;

  // A string is read as a PLAIN DECIMAL and nothing else: the forms of
  // JavaScript - the hexadecimal, the binary, the exponent, the plus, the
  // point without digits - are NOT numbers of a database, and a value with
  // more than two decimals is not a stored amount.
  if (!PLAIN_DECIMAL.test(text)) return EMPTY_VALUE;

  const negative = text.startsWith('-');
  const rest = negative ? text.slice(1) : text;
  const point = rest.indexOf('.');

  const whole = withoutLeadingZeroes(point === -1 ? rest : rest.slice(0, point));
  const cents = point === -1 ? '' : rest.slice(point + 1);

  // The cents are always there - two of them.
  const padded = cents.padEnd(2, '0');

  // The zero of the negative zero is a zero.
  const zero = /^0+$/.test(whole) && padded === '00';
  const sign = negative && !zero ? '-' : '';

  return `${sign}R${group(whole)}.${padded}`;
}
