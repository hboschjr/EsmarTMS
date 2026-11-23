import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

// ---------------------------------------------------------------------------
// THE ROUNDING OF THE MONEY IS THE WORK OF THE DATABASE.
//
// Herman's rule: an amount is ROUNDED to two decimals and ONLY THE THIRD
// DECIMAL DECIDES.  That rounding happens in ONE place of the database - the
// function private.round_zar - and the triggers of the tables of money call
// it.
//
// THE BROWSER NEVER ROUNDS AN AMOUNT.
//
//   The interface shows what the database sent.  A rounding in the browser
//   would be a SECOND rule of the money, and the two rules would not be the
//   same: the browser counts with the binary numbers of IEEE 754 and the
//   database counts with the decimals of numeric.  1.005 is 1.00499999999
//   in a double and 1.005 in the database - and the answer of the browser
//   would be a number that the database never sent.
//
//   So no file of web/src may round a number, may count with a float and may
//   ask Intl for a number of the locale: the names below are BANNED.
//
// THE ALLOW-LIST
//   There is NONE.  A file of web/src that needs one of the names below has
//   to say so in the review - a number that is not money (a count, a
//   duration, a percentage of a layout) is a number of the interface and not
//   an amount of the database.
// ---------------------------------------------------------------------------

/**
 * The root of the sources of the interface.
 *
 * The address of this file is not a file address in the jsdom of vitest, so
 * the folder of the sources is looked for next to the working folder (the
 * folder of web) and next to the working folder of the repository.
 */
function srcRoot(): string {
  const candidates = [join(process.cwd(), 'src'), join(process.cwd(), 'web', 'src')];

  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }

  throw new Error('the sources of the interface (web/src) were not found');
}

/**
 * The names that may not appear in a file of web/src.
 *
 * Every one of them is a way of ROUNDING a number or of reading a string as
 * a number of JavaScript - and every one of them would put a second rule of
 * the money into the browser.
 */
const BANNED: readonly string[] = [
  'toFixed(',
  'toPrecision(',
  'Math.round(',
  'Math.floor(',
  'Math.ceil(',
  'Math.trunc(',
  'parseFloat(',
  'Intl.NumberFormat(',
];

/**
 * Every file under a folder - the sources of the interface.
 *
 * @param folder the folder
 * @returns the paths of the files
 */
function filesOf(folder: string): string[] {
  const found: string[] = [];

  for (const entry of readdirSync(folder)) {
    const path = join(folder, entry);

    if (statSync(path).isDirectory()) {
      found.push(...filesOf(path));
      continue;
    }

    found.push(path);
  }

  return found;
}

describe('the rounding of the money', () => {
  it('is the work of the database and never of the browser', () => {
    const offences: string[] = [];

    const root = srcRoot();

    for (const file of filesOf(root)) {
      const text = readFileSync(file, 'utf8');

      for (const banned of BANNED) {
        if (text.includes(banned)) {
          offences.push(`${relative(root, file)} carries "${banned}"`);
        }
      }
    }

    expect(offences).toEqual([]);
  });
});
