// ---------------------------------------------------------------------------
// src/decimal.ts - the rule of a plain decimal.
//
// THE VALUE OF A LOAD IS THE STRING THAT WAS TYPED
//   The value of a load travels as the TEXT that the user typed and it is
//   never a number of JavaScript: no arithmetic is done on it and the
//   rounding of an amount is the work of the database.
//
// WHAT IS A PLAIN DECIMAL
//   A plain decimal is what the database reads as a decimal: an optional
//   minus, the digits and at most one point with digits after it.
//
//   The forms of JavaScript - the exponent ('1e3'), the hexadecimal ('0x10'),
//   the binary ('0b101'), the plus and the thousands - are NOT decimals of a
//   database, and the number that JavaScript reads in them is a value that
//   NOBODY typed: '1e3' is 1000 and Postgres would store 1000.00 and the
//   reader of the screen would see a value of his own making.
//
//   So a value that is not a plain decimal is NOT sent as a value: it is
//   NOTHING at all.  A value that IS a plain decimal goes as it was typed -
//   the decimals of the database are the business of the database, and a
//   value with more than two decimals ('1.005') is a value that the user
//   typed.
//
// THIS MODULE NEVER READS A NUMBER
//   There is no reading of a number and no rounding here: the rule is a rule
//   about the TEXT and the text is the whole of the work.  The test
//   web/tests/no-js-rounding.test.ts watches every file of web/src for the
//   names of the rounding and of the reading of a number.
// ---------------------------------------------------------------------------

/**
 * A plain decimal: an optional minus, the digits and at most one point with
 * digits after it.
 *
 * The exponent, the hexadecimal, the binary, the plus, the thousands and the
 * words are NOT decimals of a database.
 */
const PLAIN_DECIMAL = /^-?(\d+(\.\d*)?|\.\d+)$/;

/**
 * Whether a text is a plain decimal - the form that the database reads as a
 * decimal.
 *
 * @param value the text
 * @returns true when the text is a plain decimal
 */
export function isPlainDecimal(value: string | null | undefined): boolean {
  if (typeof value !== 'string') return false;

  const text = value.trim();

  if (text === '') return false;

  return PLAIN_DECIMAL.test(text);
}

/**
 * The value of a load as the database may read it.
 *
 * A value that is a plain decimal goes as it was typed - byte for byte.  A
 * blank, and a value that is not a plain decimal, is NOTHING at all: it
 * never goes out as a value.
 *
 * @param value the text that was typed
 * @returns the value, or null when there is no value to send
 */
export function decimalOrNull(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;

  const text = value.trim();

  if (text === '') return null;
  if (!PLAIN_DECIMAL.test(text)) return null;

  // THE STRING THAT WAS TYPED - unchanged, and never a number of JavaScript.
  return value;
}
