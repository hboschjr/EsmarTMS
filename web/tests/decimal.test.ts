import { describe, expect, it } from 'vitest';

import { decimalOrNull, isPlainDecimal } from '../src/decimal';

// ---------------------------------------------------------------------------
// THE RULE OF A PLAIN DECIMAL - src/decimal.ts.
//
// A value that is a plain decimal goes as it was typed and a value that is
// NOT a plain decimal is never a value at all: the number that JavaScript
// reads in '1e3' is 1000 and Postgres would store 1000.00 - a value that
// nobody typed.
//
// The rule is a rule about the TEXT: no number is parsed and nothing is
// rounded.  The test web/tests/no-js-rounding.test.ts watches every file of
// web/src for the names of the rounding and of the parsing of a number.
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

describe('decimalOrNull - the value that goes to the database', () => {
  it('keeps the plain decimal as the STRING that was typed', () => {
    expect(decimalOrNull('1.005')).toBe('1.005');
    expect(decimalOrNull('12345678901234567.89')).toBe('12345678901234567.89');
    expect(decimalOrNull('50000.00')).toBe('50000.00');
  });

  it('sends NOTHING for a value that is not a plain decimal', () => {
    // '1e3' is 1000 for JavaScript - and 1000.00 for Postgres.  Neither of
    // them was typed.
    expect(decimalOrNull('1e3')).toBeNull();
    expect(decimalOrNull('0x10')).toBeNull();
    expect(decimalOrNull('not a number')).toBeNull();
  });

  it('sends NOTHING for a blank', () => {
    expect(decimalOrNull('')).toBeNull();
    expect(decimalOrNull('   ')).toBeNull();
    expect(decimalOrNull(null)).toBeNull();
    expect(decimalOrNull(undefined)).toBeNull();
  });
});
