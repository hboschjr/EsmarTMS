import { describe, expect, it } from 'vitest';

import { isValidReason, visibleReason } from '../src/reason';

// ---------------------------------------------------------------------------
// THE REASON OF UI-3 - the shared client predicate.
//
// THE RULE OF THE DATABASE
//   The reason of a grant and the reason of an edit of a closed row are the
//   SAME rule (supabase/migrations/20261122100400_pr3_review_r1.sql:73-92):
//
//     private.visible_text(p_text)  strips the whitespace of every kind and
//                                   the characters that are invisible and no
//                                   whitespace at all
//     private.visible_reason(text)  ten VISIBLE characters and a letter or a
//                                   digit
//
//   The server stays authoritative - this predicate is the EARLY feedback of
//   the screen and never a decision of the database.
//
// THE CONTRACT
//   visibleReason(reason)   the visible characters of the reason - the
//                           whitespace and the invisible characters are gone
//   isValidReason(reason)   true when the reason holds ten visible characters
//                           AND a letter or a digit
//
//   The reason is NEVER trimmed and NEVER rewritten: the reason that goes to
//   the server is the reason that was typed - that is proved by the test of
//   the bodies (ui3-payloads.test.ts).
//
// THE INVISIBLE CHARACTERS - the list of the server, exactly:
//   the whitespace of every kind (a tab, a newline, a CRLF, a no-break space,
//   an em space, U+0085, ...) and the characters that are invisible and no
//   whitespace at all (U+200B, U+FEFF, U+2060, U+180E, U+200C, U+200D,
//   U+00AD).
// ---------------------------------------------------------------------------

/** The space of the server - the whitespace of every kind. */
const SPACES = [
  ' ',
  '\t',
  '\n',
  '\r',
  '\u000b',
  '\u000c',
  '\u00a0',
  '\u0085',
  '\u1680',
  '\u2000',
  '\u2007',
  '\u2028',
  '\u2029',
  '\u202f',
  '\u205f',
  '\u3000',
];

/** The characters that are invisible and no whitespace at all. */
const INVISIBLE = ['\u200b', '\ufeff', '\u2060', '\u180e', '\u200c', '\u200d', '\u00ad'];

describe('visibleReason - the visible characters of a reason', () => {
  it('takes the text as it is when it holds nothing invisible', () => {
    expect(visibleReason('Load value confirmed')).toBe('Load value confirmed');
  });

  it('takes the whitespace away', () => {
    expect(visibleReason('  Load\tvalue\nconfirmed  ')).toBe('Loadvalueconfirmed');
  });

  it('takes the no-break space away - it is whitespace for the server', () => {
    expect(visibleReason('Load\u00a0value')).toBe('Loadvalue');
  });

  it('takes the zero-width space away', () => {
    expect(visibleReason('Load\u200bvalue')).toBe('Loadvalue');
  });

  it('takes the invisible characters away', () => {
    for (const character of INVISIBLE) {
      expect(visibleReason(`Load${character}value`)).toBe('Loadvalue');
    }
  });

  it('takes every kind of whitespace away', () => {
    for (const character of SPACES) {
      expect(visibleReason(`Load${character}value`)).toBe('Loadvalue');
    }
  });

  it('answers an empty text for nothing at all', () => {
    expect(visibleReason(null)).toBe('');
    expect(visibleReason(undefined)).toBe('');
    expect(visibleReason('')).toBe('');
    expect(visibleReason('   ')).toBe('');
  });

  it('does NOT change the reason that was given - it only reads it', () => {
    const reason = '  Load\u00a0value confirmed  ';

    visibleReason(reason);

    expect(reason).toBe('  Load\u00a0value confirmed  ');
  });
});

describe('isValidReason - the rule of the reason', () => {
  it('refuses nine visible characters', () => {
    expect(isValidReason('123456789')).toBe(false);
  });

  it('accepts ten visible characters', () => {
    expect(isValidReason('1234567890')).toBe(true);
  });

  it('counts the CHARACTERS and not the bytes', () => {
    // NINE characters of a script that is not the Latin one
    expect(isValidReason('货物保险已由管理层')).toBe(false);

    // TEN characters of the same script
    expect(isValidReason('货物保险已由管理层确')).toBe(true);
  });

  it('needs a letter or a digit', () => {
    // ten visible characters and no letter and no digit
    expect(isValidReason('..........')).toBe(false);
    expect(isValidReason('!@#$%^&*()')).toBe(false);
  });

  it('accepts a letter', () => {
    expect(isValidReason('abcdefghij')).toBe(true);
  });

  it('accepts a digit', () => {
    expect(isValidReason('a123456789')).toBe(true);
  });

  it('refuses a text of spaces', () => {
    expect(isValidReason('          ')).toBe(false);
  });

  it('refuses a text of no-break spaces', () => {
    expect(isValidReason('\u00a0'.repeat(10))).toBe(false);
  });

  it('refuses a text of zero-width spaces', () => {
    expect(isValidReason('\u200b'.repeat(10))).toBe(false);
  });

  it('refuses a text of the other invisible characters', () => {
    for (const character of INVISIBLE) {
      expect(isValidReason(character.repeat(10))).toBe(false);
    }
  });

  it('counts the invisible characters for NOTHING', () => {
    // nine letters and a zero-width space - the visible text is nine
    expect(isValidReason('abcdefghi\u200b')).toBe(false);

    // ten letters and a zero-width space - the visible text is ten
    expect(isValidReason('abcdefghij\u200b')).toBe(true);
  });

  it('counts the no-break space for NOTHING', () => {
    expect(isValidReason('abcdefghi\u00a0')).toBe(false);
    expect(isValidReason('abcdefghij\u00a0')).toBe(true);
  });

  it('refuses nothing at all', () => {
    expect(isValidReason(null)).toBe(false);
    expect(isValidReason(undefined)).toBe(false);
    expect(isValidReason('')).toBe(false);
  });

  it('accepts the reason of a management edit', () => {
    expect(isValidReason('The customer confirmed the value by phone')).toBe(true);
  });

  it('accepts a reason that carries a number', () => {
    expect(isValidReason('Approved on 2026-12-02 by the CFO')).toBe(true);
  });
});
