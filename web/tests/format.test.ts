import { describe, expect, it } from 'vitest';

// ---------------------------------------------------------------------------
// The test of S6 of the review of Dennis.
//
// The value of a load is money in South Africa.  It is shown as
// "R 1 234 567,50" and not as the raw number 1234567.5 - the thousands are
// separated, the decimal comma is used and the cents are always there.
//
// The module src/format.ts is the PLANNED module of S6: it does not exist
// yet, and this test is red until it does.  The module is loaded through a
// name that the compiler cannot follow, so that the failure is a failure of
// the TEST and not a failure of the whole file.
//
// THE SPACE - the space between the "R" and the number is a NO-BREAK SPACE
// (U+00A0) and the one between the thousands is a NO-BREAK SPACE as well.
// ---------------------------------------------------------------------------

/** The planned signature of src/format.ts. */
type FormatZar = (value: number | string | null) => string;

/**
 * The name of the planned module - the compiler may not follow it.
 *
 * The name is the one of the ROOT of the build ('/src/format'), so that the
 * loader of the test finds the module in web/src when it exists.
 */
const MODULE_PATH = '/src/format';

/** The money of South Africa - the spaces are NO-BREAK SPACES (U+00A0). */
const ZAR = 'R\u00A01\u00A0234\u00A0567,50';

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
