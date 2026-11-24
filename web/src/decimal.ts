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
// THE THREE ANSWERS OF THE VALUE OF A LOAD
//   A value of a load may be BLANK, a plain decimal, or a text that is not a
//   decimal at all - and the three of them are NOT the same thing:
//
//   * a BLANK is allowed - there is no value and NULL goes to the database;
//   * a plain decimal goes as the STRING that was typed - never as a number
//     of JavaScript and never rounded;
//   * a text that is NOT a decimal is INVALID - and an invalid value is NOT
//     a blank: the screen says so in front of the reader and writes NOTHING.
//
//   WHY THE THIRD ANSWER MATTERS
//   A load with NO value may not be activated: the database refuses it ('GIT:
//   missing load value') and it may not be given a truck.  The value may be
//   given LATER - the form of the edit of a DRAFT carries the field of the
//   value - but a value that was lost in silence is a value that is GONE: a
//   value that is refused in front of the reader is a value that the reader
//   may type again.
//
//   A value that IS a plain decimal goes as it was typed - the decimals of
//   the database are the business of the database, and a value with more
//   than two decimals ('1.005') is a value that the user typed.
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
 * A plain UNSIGNED decimal: the digits and at most one point with digits after
 * it - and NO minus.
 *
 * THE MONEY OF A LEG IS UNSIGNED
 *   The value of a load may be negative - a load that is credited - and the
 *   money of a leg may not: the rate share of the customer and the cost of the
 *   transporter are amounts that are PAID, and the rule of the minus belongs
 *   to the value of the load and to nothing else.
 *
 *   The shape is the shape of PLAIN_DECIMAL without its minus, so that the
 *   exponent, the hexadecimal, the binary, the plus and the thousands are NOT
 *   decimals here either.
 */
const PLAIN_UNSIGNED_DECIMAL = /^(\d+(\.\d*)?|\.\d+)$/;

/**
 * A digit that is not a zero - the only way to say that a decimal is POSITIVE
 * without reading it as a number.
 */
const NON_ZERO_DIGIT = /[1-9]/;

/**
 * Whether a text is a plain unsigned decimal - the form that the database
 * reads as an amount that is not negative.
 *
 * @param value the text
 * @returns true when the text is a plain unsigned decimal
 */
export function isPlainUnsignedDecimal(value: string | null | undefined): boolean {
  if (typeof value !== 'string') return false;

  const text = value.trim();

  if (text === '') return false;

  return PLAIN_UNSIGNED_DECIMAL.test(text);
}

/**
 * Whether a text is a plain unsigned decimal that is NOT zero.
 *
 * THE POSITIVITY IS LEXICAL
 *   The rate of the dollar is a number that the database checks, and the
 *   browser does not read it as a number of JavaScript: a rate of '0' and a
 *   rate of '0.00' are not a rate, and a rate of '18.25' is.  The question is
 *   answered by the TEXT - it carries a digit that is not a zero - and never by
 *   a conversion that would round it.
 *
 * @param value the text
 * @returns true when the text is a plain unsigned decimal above zero
 */
export function isPositiveUnsignedDecimal(value: string | null | undefined): boolean {
  if (!isPlainUnsignedDecimal(value)) return false;

  return NON_ZERO_DIGIT.test((value as string).trim());
}

/**
 * The three answers of the value of a load.
 *
 * BLANK, a VALUE or INVALID - and an invalid value is NOT a blank.
 */
export type LoadValue =
  | { kind: 'blank' }
  | { kind: 'value'; value: string }
  | { kind: 'invalid'; text: string };

/**
 * The answer of the rule of the value of a load.
 *
 * The text is READ after a trim, so that a text of spaces is a blank - but
 * the text that comes back is the text that was typed, byte for byte: the
 * value of a load is the STRING that the user typed.
 *
 * A blank is an answer of its own: NULL is allowed.  A text that is not a
 * plain decimal is INVALID and it is never a value - the caller refuses it
 * in front of the reader and writes NOTHING.
 *
 * @param text the text that was typed
 * @returns the answer of the rule
 */
export function parseLoadValue(text: string | null | undefined): LoadValue {
  if (typeof text !== 'string') return { kind: 'blank' };

  if (text.trim() === '') return { kind: 'blank' };

  if (!isPlainDecimal(text)) return { kind: 'invalid', text };

  // THE STRING THAT WAS TYPED - unchanged, and never a number of JavaScript.
  return { kind: 'value', value: text };
}
