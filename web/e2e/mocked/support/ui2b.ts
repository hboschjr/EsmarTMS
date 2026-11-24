import type { Locator, Page } from '@playwright/test';

// ---------------------------------------------------------------------------
// support/ui2b.ts - THE CONTRACT OF THE MONEY OF A LEG.
//
// THIS FILE IS NOT THE FEATURE - it is the WORDING of the tests that come
// with UI-2B.  The tests of the money of a leg are RED until the interface
// writes what is written down here.
//
// THE SCREEN
//   The money of a leg lives on the load that already exists.  There is NO new
//   route and NO new screen: the address of the reader stays /loads/<uuid>.
//
// THE SECTION OF THE MONEY
//   EVERY leg of the load carries ONE section of money and the section is
//   INSIDE the block of the leg - the same way as the timeline of the leg:
//
//     section.leg-block
//       h3            "Leg 1"
//       section.financial-block          <- THE SECTION OF THE MONEY
//         h4          "The money of the leg"
//         dl.facts                        the row that is already there
//         form[data-form="financial-add"]   the form of a NEW row
//         form[data-form="financial-edit"]  the form of the edit of the row
//
// THE FIELDS OF THE FORM
//   customer_rate_share   the share of the customer    - money, TEXT
//   customer_currency     ZAR or USD
//   transporter_cost      the cost of the transporter  - money, TEXT
//   cost_currency         ZAR or USD
//   usd_zar_rate          the rate of the dollar       - a decimal, TEXT
//   rate_date             the day of the rate
//   rate_source           where the rate came from
//
// THE BUTTONS
//   "Add money"   opens the form of a new row of money
//   "Edit"        opens the form of the edit of the row
//   "Save"        sends what was typed
//   "Cancel"      closes the form again
//   "Lock"        locks the row      - finance and management only
//   "Unlock"      unlocks the row    - finance and management only
//
// THE MONEY IS TEXT
//   The amounts and the rate are the TEXT of the decimal of the database: the
//   read asks for them as text and the browser never reads them as numbers of
//   JavaScript.  "1.005" goes out as "1.005" and it comes back as "1.01" -
//   the rounding is the work of the database and of nothing else.
// ---------------------------------------------------------------------------

/** The names of the forms of the money of a leg. */
export const FINANCIAL_FORM = {
  /** The form of a NEW row of money. */
  add: 'form[data-form="financial-add"]',
  /** The form of the edit of the row of money. */
  edit: 'form[data-form="financial-edit"]',
} as const;

/** The section of the money of a leg. */
export const FINANCIAL_SECTION = 'section.financial-block';

/** The names of the fields of the money of a leg. */
export const FINANCIAL_FIELD = {
  rateShare: 'customer_rate_share',
  customerCurrency: 'customer_currency',
  transporterCost: 'transporter_cost',
  costCurrency: 'cost_currency',
  usdZarRate: 'usd_zar_rate',
  rateDate: 'rate_date',
  rateSource: 'rate_source',
} as const;

/**
 * The block of the leg with the given number - the section that carries the
 * heading "Leg <seq>".
 *
 * @param page the page of the browser
 * @param seq  the number of the leg
 * @returns the block
 */
export function legBlock(page: Page, seq: number): Locator {
  return page
    .locator('section.leg-block')
    .filter({ has: page.getByRole('heading', { level: 3, name: `Leg ${seq}`, exact: true }) });
}

/**
 * The section of the money of the leg with the given number.
 *
 * @param page the page of the browser
 * @param seq  the number of the leg
 * @returns the section of the money
 */
export function moneySection(page: Page, seq: number): Locator {
  return legBlock(page, seq).locator(FINANCIAL_SECTION);
}

/**
 * The form of the money of the leg with the given number - the form of a new
 * row or the form of the edit of the row that is already there.
 *
 * @param page the page of the browser
 * @param seq  the number of the leg
 * @param kind "add" or "edit"
 * @returns the form
 */
export function moneyForm(page: Page, seq: number, kind: 'add' | 'edit'): Locator {
  return legBlock(page, seq).locator(kind === 'add' ? FINANCIAL_FORM.add : FINANCIAL_FORM.edit);
}

/**
 * The refusal of the screen - the box that carries the words of the server.
 *
 * @param page the page of the browser
 * @returns the box of the refusal
 */
export function refusalBox(page: Page): Locator {
  return page.locator('[role="alert"]');
}
