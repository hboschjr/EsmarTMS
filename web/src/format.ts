// ---------------------------------------------------------------------------
// src/format.ts - the values of the interface.
//
// The value of a load is money in South Africa.  It is shown as
// "R 1 234 567,50" and not as the raw number 1234567.5: the thousands are
// separated, the decimal comma is used and the cents are always there.
//
// The format comes from Intl with the locale of South Africa (en-ZA) and the
// currency of South Africa (ZAR) - the browser itself says what a rand looks
// like in South Africa, and the interface does not make up its own.
//
// A value that is empty - nothing at all, a blank, a word or a number that
// is not a number - is a dash: the cell of a table is never empty and the
// table keeps its shape.
//
// A value that comes as a STRING is read as a number and nothing else: it is
// trimmed and it has to be a PLAIN DECIMAL - an optional minus, digits and
// at most one point with digits after it.  There are no rules of its own - a
// comma is not a decimal sign in JavaScript and a space is not a thousands
// sign - so "1,234" is a dash and never the number 1.234 that the interface
// made up.
//
// The forms of JavaScript are NOT numbers of a database: Number("0x10") is
// the sixteen, Number("0b11") is the three, Number("1e3") is the thousand
// and Number("+5") is the five.  A value of a database is a decimal and
// nothing else, and a value above 2^53 loses its precision - the column
// numeric(14,2) can never reach it.  So a string that is not a plain
// decimal is a dash.
//
// The zero of the negative zero is a zero: "-0", "-0.00" and the number -0
// are "R 0,00" and never "-R 0,00".
// ---------------------------------------------------------------------------

/** The dash of a value that is not there. */
export const EMPTY_VALUE = '-';

/** The money of South Africa - the format of the locale en-ZA. */
const ZAR = new Intl.NumberFormat('en-ZA', {
  style: 'currency',
  currency: 'ZAR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * A plain decimal number: an optional minus, digits and at most one point
 * with digits after it.
 */
const PLAIN_DECIMAL = /^-?\d+(\.\d+)?$/;

/**
 * The value of a load as money of South Africa.
 *
 * @param value the value - a number, a number as a string or nothing
 * @returns the money, or a dash when there is no value
 */
export function formatZar(value: number | string | null | undefined): string {
  if (value === null || value === undefined) return EMPTY_VALUE;

  if (typeof value === 'string') {
    // A string is read as a PLAIN DECIMAL and nothing else: it is trimmed
    // and it has to look like a number of a database.  The forms of
    // JavaScript - the hexadecimal, the binary, the exponent, the plus, the
    // point without digits - are NOT numbers of a database, and the
    // interface never makes up a number that the database did not send.
    const trimmed = value.trim();

    if (trimmed === '') return EMPTY_VALUE;

    if (!PLAIN_DECIMAL.test(trimmed)) return EMPTY_VALUE;

    const number = Number(trimmed);

    if (!Number.isFinite(number)) return EMPTY_VALUE;

    // The zero of the negative zero is a zero.
    return ZAR.format(number === 0 ? 0 : number);
  }

  if (!Number.isFinite(value)) return EMPTY_VALUE;

  // The zero of the negative zero is a zero.
  return ZAR.format(value === 0 ? 0 : value);
}
