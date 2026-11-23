import { describe, expect, it } from 'vitest';

import { isPlainDecimal } from '../src/decimal';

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
//   given a truck.  There is no field of the value on the page of the load
//   afterwards - the detail only shows it - so a value that is lost is a
//   value that is GONE.  In round 1 the typed text reached the database and
//   was refused in front of the reader; the fix of 22e753f turned that into
//   a silent loss.
//
//   A blank that goes out as NULL is proved by web/tests/ui2a-payloads.test.ts
//   and it stays true: a blank is allowed and a blank is not an error.
//
// THE HELPER OF THE THREE ANSWERS
//   The rule of today has only two answers (a string or nothing), so the
//   three answers need a helper of their own: parseLoadValue in
//   src/decimal.ts.
//
//     parseLoadValue(text)
//       { kind: 'blank' }                 a blank - NULL is allowed
//       { kind: 'value', value: text }    a plain decimal - the typed string
//       { kind: 'invalid', text: text }   NOT a decimal - never a value
//
//   It is NOT written yet: these tests are RED until the fix writes it.  The
//   import of it below is a DYNAMIC one, so that the rest of this file still
//   runs today: the tests of the three answers fail with the message of the
//   helper that is missing, and the tests of isPlainDecimal stay green.
//
//   No number is parsed and nothing is rounded here: the rule is a rule
//   about the TEXT.  The test web/tests/no-js-rounding.test.ts watches every
//   file of web/src for the names of the rounding and of the reading of a
//   number.
// ---------------------------------------------------------------------------

/**
 * The three answers of the value of a load.
 */
type LoadValue =
  | { kind: 'blank' }
  | { kind: 'value'; value: string }
  | { kind: 'invalid'; text: string };

/**
 * The helper of the three answers - src/decimal.ts.
 *
 * The helper is read through a dynamic import on purpose: the file must
 * compile and must run while the helper is not written yet, so that the
 * failure of the rule is a failure of the RULE and not a failure of the
 * file.
 *
 * @param text the text that was typed
 * @returns the answer of the rule
 */
async function parseLoadValue(text: string | null | undefined): Promise<LoadValue> {
  const module = (await import('../src/decimal')) as unknown as {
    parseLoadValue?: (value: string | null | undefined) => LoadValue;
  };

  const parse = module.parseLoadValue;

  if (typeof parse !== 'function') {
    throw new Error(
      'src/decimal.ts does not export parseLoadValue yet - the answer INVALID is not written',
    );
  }

  return parse(text);
}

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
  it('says BLANK for a blank - a blank is allowed and NULL goes to the database', async () => {
    for (const text of ['', '   ']) {
      expect(await parseLoadValue(text), text).toEqual({ kind: 'blank' });
    }

    expect(await parseLoadValue(null)).toEqual({ kind: 'blank' });
    expect(await parseLoadValue(undefined)).toEqual({ kind: 'blank' });
  });

  it('says VALUE for a plain decimal - the STRING that was typed', async () => {
    for (const typed of ['1.005', '50000.00', '12345678901234567.89', '0', '-1.5']) {
      expect(await parseLoadValue(typed), typed).toEqual({ kind: 'value', value: typed });
    }
  });

  it('says INVALID for a text that is not a plain decimal', async () => {
    // '1e3' is 1000 for JavaScript - and 1000.00 for Postgres.  Neither of
    // them was typed.  'R400 000.00' and '1,000.50' are the money of a
    // reader and not a decimal of a database.
    for (const typed of ['1e3', 'R400 000.00', '1,000.50', '0x10', 'NaN', 'not a number']) {
      expect(await parseLoadValue(typed), typed).toEqual({ kind: 'invalid', text: typed });
    }
  });

  it('never says INVALID for a blank - an invalid value is not the same as a blank', async () => {
    for (const text of ['', '   ']) {
      const parsed = await parseLoadValue(text);

      expect(parsed.kind, text).not.toBe('invalid');
    }
  });

  it('never says VALUE for a text that is not a plain decimal', async () => {
    for (const typed of ['1e3', 'R400 000.00', '1,000.50', '0x10', 'NaN', 'not a number']) {
      const parsed = await parseLoadValue(typed);

      expect(parsed.kind, typed).not.toBe('value');
    }
  });
});
