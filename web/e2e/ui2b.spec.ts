import { expect, test, type Page } from '@playwright/test';

// ---------------------------------------------------------------------------
// THE MONEY OF A LEG - UI-2B (the live round trip).
//
// WHAT IS PROVED HERE
//   * finance edits a row of money in RAND and a row of money in DOLLARS;
//   * the amount travels as the STRING that was typed and the ROUNDING is the
//     work of the database: "1234.565" comes back as "R1 234.57" and never as
//     the number of JavaScript;
//   * the day of the rate and the source of the rate survive the round trip;
//   * the LOCK and the UNLOCK change the state of the row and the row is left
//     in the state it started in.
//
// THE DATA
//   The load 'ML-2611-0199' ("E2E ui2b money") of the seed carries THREE rows
//   of money: a row in RAND (leg 1), a row in DOLLARS with a rate, a day and
//   a source (leg 2) and a row in RAND that finance has LOCKED (leg 3).
//
// THE TEST IS REPEATABLE
//   Every value that the test writes is a CONSTANT: the test may be run again
//   on the same data and it proves the same thing.  Nothing is deleted.
//
// THE ENVIRONMENT
//   E2E_BASE_URL                          the address of the preview
//   E2E_FINANCE_EMAIL / E2E_FINANCE_PASSWORD   the test user of finance
//   Nothing is read from a file and no credential is ever printed: a test
//   whose environment variable is missing SKIPS itself.
// ---------------------------------------------------------------------------

const ROLES = ['FINANCE'] as const;
type Role = (typeof ROLES)[number];

/** The loadcon of the load of the money - the only load that this test uses. */
const LOADCON = 'ML-2611-0199';

/** The amount of the row in RAND - a constant of the test. */
const ZAR_AMOUNT = '1234.565';

/** The amount of the row in DOLLARS - a constant of the test. */
const USD_AMOUNT = '2345.675';

/**
 * The day of the rate - a constant of the test.
 *
 *   The seed writes the day of the rate of the morning, and the day of the
 *   seed is the day of the seed and NOT a day of the test: the test writes
 *   its own day and then proves that the day that was written is the day
 *   that came back.
 */
const RATE_DATE = '2030-02-03';

/**
 * The credentials of a role.
 *
 * @param role the role
 * @returns the credentials - empty when they are not in the environment
 */
function credentials(role: Role): { email: string; password: string } {
  return {
    email: process.env[`E2E_${role}_EMAIL`] ?? '',
    password: process.env[`E2E_${role}_PASSWORD`] ?? '',
  };
}

/** Skips the test when the credentials of the role are not in the environment. */
function skipWithout(role: Role): void {
  const { email, password } = credentials(role);

  test.skip(!email || !password, `E2E_${role}_EMAIL and E2E_${role}_PASSWORD are not set`);
}

/** Skips the test when the address of the preview is not in the environment. */
function skipWithoutPreview(): void {
  test.skip(!process.env.E2E_BASE_URL, 'E2E_BASE_URL is not set');
}

/**
 * Signs a test user in and leaves the reader on the LIST OF THE LOADS.
 *
 * THE LANDING OF THE READER
 *   Administration lands on the customers (UI-4b) and the other office roles
 *   land on the loads.  The helper takes both landings - and ONLY those two:
 *   the page of no access and the login page FAIL the wait - and it leaves
 *   every caller on the list of the loads: a reader that landed on the
 *   customers walks to the loads through the nav of the office screens.
 *
 * @param page the page of the browser
 * @param role the role
 */
async function login(page: Page, role: Role): Promise<void> {
  const { email, password } = credentials(role);

  await page.goto('/login');
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole('button', { name: /sign in|log in/i }).click();

  // THE LANDING IS THE ONE OF THE ROLE - the loads or the customers.
  await expect(page).toHaveURL(/\/(loads|customers)/);

  // THE CALLERS OF THIS HELPER WANT THE LIST OF THE LOADS.
  if (new URL(page.url()).pathname !== '/loads') {
    await page.getByRole('link', { name: 'Loads' }).click();

    await expect(page).toHaveURL(/\/loads$/);
    await expect(page.getByRole('heading', { name: 'Loads', exact: true })).toBeVisible();
  }
}

/**
 * The block of the leg with the given number.
 *
 * @param page the page of the browser
 * @param seq  the number of the leg
 */
function legBlock(page: Page, seq: number) {
  return page
    .locator('section.leg-block')
    .filter({ has: page.getByRole('heading', { level: 3, name: `Leg ${seq}`, exact: true }) });
}

/**
 * The section of the money of the leg with the given number.
 *
 * @param page the page of the browser
 * @param seq  the number of the leg
 */
function moneySection(page: Page, seq: number) {
  return legBlock(page, seq).locator('section.financial-block');
}

/**
 * The form of the edit of the money of the leg with the given number.
 *
 * @param page the page of the browser
 * @param seq  the number of the leg
 */
function moneyEditForm(page: Page, seq: number) {
  return legBlock(page, seq).locator('form[data-form="financial-edit"]');
}

/**
 * Opens the load of the money of the test and waits for the money of the
 * first leg.
 *
 * @param page the page of the browser
 */
async function openTheMoney(page: Page): Promise<void> {
  await page.goto('/loads');

  const row = page.getByText(LOADCON, { exact: false }).first();

  await expect(row).toBeVisible();
  await row.click();

  await expect(page).toHaveURL(/\/loads\/[0-9a-f-]+$/);
  await expect(moneySection(page, 1)).toBeVisible();
}

/**
 * Edits the amount of the row of money of the leg and saves it.
 *
 * @param page     the page of the browser
 * @param seq      the number of the leg
 * @param amount   the amount that is typed - a CONSTANT of the test
 * @param rateDate the day of the rate that is typed - a CONSTANT of the test
 *                 or nothing when the row carries no rate
 */
async function editAmount(
  page: Page,
  seq: number,
  amount: string,
  rateDate?: string,
): Promise<void> {
  await moneySection(page, seq).getByRole('button', { name: /^edit$/i }).click();

  const form = moneyEditForm(page, seq);

  await expect(form).toBeVisible();
  await form.locator('input[name="customer_rate_share"]').fill(amount);

  if (rateDate !== undefined) {
    await form.locator('input[name="rate_date"]').fill(rateDate);
  }

  await form.getByRole('button', { name: /^save$/i }).click();

  await expect(form).toHaveCount(0);
}

test.describe('the money of a leg - the live round trip', () => {
  test('finance edits the money in RAND and in DOLLARS and the row comes back as the database rounded it', async ({
    page,
  }) => {
    skipWithoutPreview();
    skipWithout('FINANCE');

    await login(page, 'FINANCE');
    await openTheMoney(page);

    // THE ROW IN RAND - the amount is a constant of the test
    await editAmount(page, 1, ZAR_AMOUNT);

    // THE ROW IN DOLLARS - the amount is a constant of the test and the day
    // of the rate is a constant of the test
    await editAmount(page, 2, USD_AMOUNT, RATE_DATE);

    // THE PAGE IS RELOADED - what is shown is what the DATABASE stored
    await page.reload();

    await expect(moneySection(page, 1)).toBeVisible();
    await expect(moneySection(page, 2)).toBeVisible();

    // THE ROUNDING IS THE WORK OF THE DATABASE: 1234.565 is "R1 234.57"
    await expect(moneySection(page, 1).locator('dl.facts')).toContainText(/R1\s234\.57/);

    // 2345.675 is "USD 2 345.68" - and a dollar wears ITS OWN currency
    await expect(moneySection(page, 2).locator('dl.facts')).toContainText(/USD\s2\s345\.68/);

    // THE DAY OF THE RATE AND ITS SOURCE SURVIVE THE ROUND TRIP
    await expect(moneySection(page, 2).locator('dl.facts')).toContainText(
      'E2E seed: the rate of the morning',
    );

    // THE DAY OF THE RATE IS THE DAY THAT THE TEST WROTE - and not any day
    // of any month of any year.
    await expect(moneySection(page, 2).locator('dl.facts')).toContainText(RATE_DATE);
  });

  test('the LOCK and the UNLOCK change the state of the row and the row is left as it started', async ({
    page,
  }) => {
    skipWithoutPreview();
    skipWithout('FINANCE');

    await login(page, 'FINANCE');
    await openTheMoney(page);

    const section = moneySection(page, 3);
    const lock = section.getByRole('button', { name: /^lock$/i });
    const unlock = section.getByRole('button', { name: /^unlock$/i });

    // THE ROW STARTS LOCKED - the seed locks the row of the third leg
    await expect(unlock).toBeVisible();

    // THE UNLOCK
    await unlock.click();
    await expect(lock).toBeVisible();

    // THE LOCK - the row is left in the state it started in
    await lock.click();
    await expect(unlock).toBeVisible();
  });
});
