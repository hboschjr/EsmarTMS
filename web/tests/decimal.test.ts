import { describe, expect, it } from 'vitest';

import { isPlainDecimal, parseLoadValue } from '../src/decimal';

// ---------------------------------------------------------------------------
// THE RULE OF THE VALUE OF A LOAD - src/decimal.ts.
//
// THREE ANSWERS AND NOT TWO
//   The value of a load may be BLANK, a plain decimal, or a text that is not
//   a decimal at all.  The three of them are NOT the same thing:
//
//   * a BLANK is allowed - there is no value and NULL goes to the database;
//   * a plain decimal goes as the STRING that was typed - never as a number
//     of JavaScript and never rounded;
//   * a text that is NOT a decimal is INVALID - and an invalid value is NOT
//     a blank: the screen must say so and must write nothing.
//
// WHY THE THIRD ANSWER MATTERS
//   The helper of the two answers (decimalOrNull) sends NOTHING for a value
//   that is not a plain decimal, and a load with no value is a DEAD DRAFT:
//   the database refuses it ('GIT: missing load value') and it may not be
//   given a truck.  The page of the load carries the field of the value in
//   the form of the edit - the value may be given LATER - but a value that
//   was lost in silence is a value that is GONE.  In round 1 the typed text
//   reached the database and was refused in front of the reader; the fix of
//   22e753f turned that into a silent loss.
//
//   A blank that goes out as NULL is proved by web/tests/ui2a-payloads.test.ts
//   and it stays true: a blank is allowed and a blank is not an error.
//
// THE HELPER OF THE THREE ANSWERS
//   The rule of the value of a load has three answers and the helper of them
//   is parseLoadValue in src/decimal.ts - it is written, it is exported and
//   the form of the create of a load and the body of the INSERT use it:
//
//     parseLoadValue(text)
//       { kind: 'blank' }                 a blank - NULL is allowed
//       { kind: 'value', value: text }    a plain decimal - the typed string
//       { kind: 'invalid', text: text }   NOT a decimal - never a value
//
//   The text that comes back is the text that was typed, byte for byte: the
//   value of a load is the STRING that the user typed.  The import of it
//   below is a STATIC one - the helper exists and these tests are GREEN:
//   they call the helper of the day and they prove the three answers.
//
//   No number is parsed and nothing is rounded here: the rule is a rule
//   about the TEXT.  The test web/tests/no-js-rounding.test.ts watches every
//   file of web/src for the names of the rounding and of the reading of a
//   number.
// ---------------------------------------------------------------------------

describe('isPlainDecimal - what the database reads as a decimal', () => {
  it('reads the plain decimals', () => {
    for (const value of ['0', '50000.00', '1.005', '12345678901234567.89', '-1.5', '.5', '1.']) {
      expect(isPlainDecimal(value), value).toBe(true);
    }
  });

  it('refuses the forms of JavaScript', () => {
    for (const value of ['1e3', '1E3', '1e-3', '1e+3', '0x10', '0b101', '0o17', '+1', '1 000']) {
      expect(isPlainDecimal(value), value).toBe(false);
    }
  });

  it('refuses the words and the blanks', () => {
    for (const value of ['', '   ', 'abc', 'NaN', 'Infinity', '1,000', '1.2.3', null, undefined]) {
      expect(isPlainDecimal(value), String(value)).toBe(false);
    }
  });
});

describe('parseLoadValue - the three answers of the value of a load', () => {
  it('says BLANK for a blank - a blank is allowed and NULL goes to the database', () => {
    for (const text of ['', '   ']) {
      expect(parseLoadValue(text), text).toEqual({ kind: 'blank' });
    }

    expect(parseLoadValue(null)).toEqual({ kind: 'blank' });
    expect(parseLoadValue(undefined)).toEqual({ kind: 'blank' });
  });

  it('says VALUE for a plain decimal - the STRING that was typed', () => {
    for (const typed of ['1.005', '50000.00', '12345678901234567.89', '0', '-1.5']) {
      expect(parseLoadValue(typed), typed).toEqual({ kind: 'value', value: typed });
    }
  });

  it('says INVALID for a text that is not a plain decimal', () => {
    // '1e3' is 1000 for JavaScript - and 1000.00 for Postgres.  Neither of
    // them was typed.  'R400 000.00' and '1,000.50' are the money of a
    // reader and not a decimal of a database.
    for (const typed of ['1e3', 'R400 000.00', '1,000.50', '0x10', 'NaN', 'not a number']) {
      expect(parseLoadValue(typed), typed).toEqual({ kind: 'invalid', text: typed });
    }
  });

  it('never says INVALID for a blank - an invalid value is not the same as a blank', () => {
    for (const text of ['', '   ']) {
      const parsed = parseLoadValue(text);

      expect(parsed.kind, text).not.toBe('invalid');
    }
  });

  it('never says VALUE for a text that is not a plain decimal', () => {
    for (const typed of ['1e3', 'R400 000.00', '1,000.50', '0x10', 'NaN', 'not a number']) {
      const parsed = parseLoadValue(typed);

      expect(parsed.kind, typed).not.toBe('value');
    }
  });
});
