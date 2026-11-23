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
 * The value of a load as money of South Africa.
 *
 * @param value the value - a number, a number as a string or nothing
 * @returns the money, or a dash when there is no value
 */
export function formatZar(value: number | string | null | undefined): string {
  if (value === null || value === undefined) return EMPTY_VALUE;

  if (typeof value === 'string') {
    // The spaces of the thousands and the sign of the thousands go away.
    const cleaned = value.replace(/[\s\u00A0\u202F]/g, '');

    if (cleaned === '') return EMPTY_VALUE;

    // A comma is the decimal sign in South Africa - unless the value carries
    // a point as well, and then the commas are the thousands.
    const normalised =
      cleaned.includes(',') && !cleaned.includes('.')
        ? cleaned.replace(',', '.')
        : cleaned.replace(/,/g, '');

    const number = Number(normalised);

    if (!Number.isFinite(number)) return EMPTY_VALUE;

    return ZAR.format(number);
  }

  if (!Number.isFinite(value)) return EMPTY_VALUE;

  return ZAR.format(value);
}
