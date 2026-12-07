import { expect, type Locator, type Page } from '@playwright/test';

// ---------------------------------------------------------------------------
// The helpers of the LIVE loads - the loads that the tests make through the
// REAL interface of the preview.
//
// THIS FILE IS NOT A SPEC: the tests of the repository are the files that
// end in .spec.ts, so this file is never collected by Playwright.
//
// The helpers are shared by the specs that need a load of their own - the
// tests of the cancellation of a load and the tests of the reference of the
// customer - and they make the load the way a READER makes it: the create
// form, the form of the edit of the load, the form of the leg and the button
// that activates.  There is no direct write of the database anywhere in it.
// ---------------------------------------------------------------------------

/**
 * The card of the load - the first card of the page of the detail.
 *
 * @param page the page of the detail
 * @returns the card of the load
 */
function loadCard(page: Page) {
  return page.locator('section.card').first();
}

/**
 * The row of the load that the test closes: the NEWEST row that carries the
 * notes.
 *
 * The list of the loads is ordered by the newest first, so the FIRST row that
 * carries the notes is the newest of them - and the seed of the browser tests
 * tops up every scenario to ONE active row, so the newest row is the open
 * one that the test may close.  When the newest row is already closed (an
 * earlier run closed it and the seed has not run again), the newest row that
 * is still open is taken: the test always closes a row that the database may
 * change.
 *
 * @param page  the page of the list
 * @param notes the notes of the load
 * @returns the row
 */
async function newestOpenRow(page: Page, notes: string): Promise<Locator> {
  const rows = page.getByRole('row', { name: new RegExp(notes) });

  // The list of the loads is fetched from the server, and count() does NOT
  // wait: it reads the page as it is at that moment.  The count right after
  // the sign in was therefore 0 while the table was still empty, and the
  // test threw "no open row" on a list that was on its way.  The wait for
  // the FIRST row that carries the notes comes first, and only then the
  // rows are counted and read.
  await expect(rows.first()).toBeVisible();

  const count = await rows.count();

  for (let index = 0; index < count; index += 1) {
    const row = rows.nth(index);

    // innerText() does not wait either: the row must be on the page before
    // its text is read.
    await expect(row).toBeVisible();

    const text = (await row.innerText()).toLowerCase();

    if (!text.includes('delivered') && !text.includes('cancelled')) {
      return row;
    }
  }

  throw new Error(`no open row with the notes "${notes}" - the seed of the browser tests is old`);
}

/**
 * The suffix of the notes of a load of a run - a new one for every run.
 *
 * The notes of a load of a run must be unique: the list of the loads carries
 * every load that ever ran, so a load that carries the notes of an earlier
 * run would be found instead of the load of this run.
 *
 * @returns the suffix
 */
export function liveSuffix(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Makes a load that is a READY DRAFT - through the REAL interface.
 *
 * THE HELPER OF A RUN
 *   The helper makes the load that the test that calls it needs, and it does
 *   it the way a READER does it - the create form, the form of the edit of
 *   the load, the form of the leg and the button that activates.  There is
 *   no direct write of the database anywhere in it.
 *
 * WHAT IT MAKES
 *   An LC with the notes of the caller, ONE leg with the GOOD truck of the
 *   seed ('E2E-GOOD-01' - the truck whose cover of 500000.00 is above the
 *   value of the load) and a delivery date in the future.  The load is left
 *   as a DRAFT: it carries the button "Activate" and the leg is "planned".
 *
 * THE ORDER OF THE STEPS
 *   The value of the load is given BEFORE the leg is added: a load that has
 *   no value may not be given a truck (the database refuses it with 'GIT:
 *   missing load value'), so the leg of a load without a value is refused
 *   before the activation is even tried.
 *
 * THE TRUCK OF THE LEG
 *   The truck of a leg is chosen when the leg is MADE - the form of the leg
 *   carries the pick-list of the trucks of the transporter of the leg, and it
 *   is empty until the transporter is chosen.  The build database holds
 *   SEVERAL transporters with the same name and each of them has its own
 *   E2E-GOOD-01, so the helper walks the pick-list of the transporters and
 *   keeps the one whose trucks carry E2E-GOOD-01 - the truth is the pick-list
 *   of the trucks, not the name of the transporter.
 *
 * THE READER
 *   The page must be signed in as OPERATIONS and stand on the list of the
 *   loads: the helper does not sign in and it does not walk to the loads.
 *
 * @param page              the page of the browser
 * @param notes             the notes of the load of the run
 * @param customerReference the reference of the customer - it is left alone
 *                          when it is not given
 */
export async function makeReadyDraftLoad(
  page: Page,
  notes: string,
  customerReference?: string,
): Promise<void> {
  // THE GOOD TRUCK OF THE SEED and the transporter of the seed.
  const truck = 'E2E-GOOD-01';
  const seedTransporter = 'E2E Test Transporter';

  // THE VALUE OF THE LOAD - it is under the cover of the good truck.
  const value = '50000.00';

  // THE READER STANDS ON THE LIST OF THE LOADS - and may create a load.
  await expect(page).toHaveURL(/\/loads$/);
  await expect(page.getByRole('button', { name: /^create load$/i })).toBeVisible();

  // THE CREATE - an LC with the notes of the caller and no value yet.
  await page.getByRole('button', { name: /^create load$/i }).click();

  const create = page.locator('form[data-form="load-create"]');

  await expect(create).toBeVisible();

  await create.locator('select[name="kind"]').selectOption('LC');
  await create.locator('input[name="notes"]').fill(notes);
  await create.getByRole('button', { name: /^save$/i }).click();

  // THE SCREEN OPENS THE LOAD THAT THE DATABASE MADE.
  await expect(page).toHaveURL(/\/loads\/[0-9a-fA-F-]{36}/);

  // THE VALUE OF THE LOAD - the form of the edit of a DRAFT carries it.
  await loadCard(page).getByRole('button', { name: /^edit$/i }).click();

  const edit = page.locator('form[data-form="load-edit"]');

  await expect(edit).toBeVisible();

  await edit.locator('input[name="load_value_zar"]').fill(value);

  // THE REFERENCE OF THE CUSTOMER - it is given when the caller needs it.
  if (customerReference !== undefined) {
    await edit.locator('input[name="customer_reference"]').fill(customerReference);
  }

  await edit.getByRole('button', { name: /^save$/i }).click();

  // THE SAVE MUST FINISH FIRST - the form must be closed before the next step.
  await expect(page.locator('form[data-form="load-edit"]')).toHaveCount(0);

  // THE LEG - the good truck of the seed and a day in the future.
  await page.getByRole('button', { name: /^add leg$/i }).click();

  const leg = page.locator('form[data-form="leg-add"]');

  await expect(leg).toBeVisible();

  // THE TRANSPORTER OF THE LEG - the one whose trucks carry the good truck.
  const transporters = leg.locator('select[name="transporter_id"] option');

  await expect(transporters.first()).toBeAttached();

  const count = await transporters.count();

  // THE TRANSPORTERS OF THE SEED FIRST - they are the ones that carry the
  // truck of the seed - and the others after them.
  const indexes: number[] = [];

  for (let index = 0; index < count; index += 1) {
    const label = ((await transporters.nth(index).textContent()) ?? '').trim();

    if (label === seedTransporter) indexes.push(index);
  }

  for (let index = 0; index < count; index += 1) {
    if (!indexes.includes(index)) indexes.push(index);
  }

  let chosen = false;

  for (const index of indexes) {
    await leg.locator('select[name="transporter_id"]').selectOption({ index });

    // THE PICK-LIST OF THE TRUCKS ARRIVES AFTER THE TRANSPORTER WAS CHOSEN.
    const option = leg.locator('select[name="vehicle_id"] option').filter({ hasText: truck });

    const found = await expect
      .poll(async () => await option.count(), { timeout: 10_000 })
      .toBeGreaterThan(0)
      .then(() => true)
      .catch(() => false);

    if (found) {
      chosen = true;
      break;
    }
  }

  if (!chosen) throw new Error(`no transporter carries the truck ${truck}`);

  await leg.locator('select[name="vehicle_id"]').selectOption({ label: truck });

  // THE DAY OF THE DELIVERY - it is in the future, so the expiry of the truck
  // of the seed is over it.
  const day = new Date();

  day.setDate(day.getDate() + 10);

  const deliveryDate = [
    day.getFullYear(),
    String(day.getMonth() + 1).padStart(2, '0'),
    String(day.getDate()).padStart(2, '0'),
  ].join('-');

  await leg.locator('input[name="delivery_date"]').fill(deliveryDate);
  await leg.locator('input[name="loading_address"]').fill('E2E Test Depot');
  await leg.locator('input[name="offloading_address"]').fill('E2E Test Port');
  await leg.getByRole('button', { name: /^save$/i }).click();

  // THE SAVE OF THE LEG MUST FINISH FIRST - a click on Activate while the
  // write is still on its way can land on a button that is about to be
  // replaced, and a refusal keeps the form open.
  await expect(leg).toHaveCount(0);
  await expect(page.getByRole('row', { name: /^1\s+planned/i })).toBeVisible();

  // THE DRAFT IS READY - the page of the detail carries the button that
  // activates it.
  await expect(loadCard(page).getByRole('button', { name: /^activate$/i })).toBeVisible();
}

/**
 * Makes a load that is OPEN and ACTIVE - through the REAL interface.
 *
 * WHAT IT MAKES
 *   The load of the ready draft of the helper above, and then it is
 *   ACTIVATED.  An ACTIVE load is still open, so the list of the loads
 *   carries the button "Cancel" of it.
 *
 * THE READER
 *   The page must be signed in as OPERATIONS and stand on the list of the
 *   loads: the helper does not sign in and it does not walk to the loads.
 *
 * @param page              the page of the browser
 * @param notes             the notes of the load of the run
 * @param customerReference the reference of the customer - it is left alone
 *                          when it is not given
 */
export async function makeAndActivateOpenLoad(
  page: Page,
  notes: string,
  customerReference?: string,
): Promise<void> {
  await makeReadyDraftLoad(page, notes, customerReference);

  // THE ACTIVATION - the load has its value, its leg and its truck.
  await loadCard(page).getByRole('button', { name: /^activate$/i }).click();

  // THE WRITE OF THE ACTIVATION MUST FINISH FIRST - the button is gone when
  // the load is no longer a draft.
  await expect
    .poll(
      async () =>
        (await loadCard(page).getByRole('button', { name: /^activate$/i }).count()) === 0,
      { timeout: 30_000 },
    )
    .toBe(true);

  // THE LOAD IS ACTIVE - the status of the card of the load says it.
  const status = loadCard(page)
    .locator('dl.facts > dt', { hasText: /^Status$/ })
    .locator('xpath=following-sibling::dd[1]');

  await expect(status).toHaveText('active');

  // THE LIST - the load is open, so its row carries the button "Cancel".
  await page.goto('/loads');

  const row = await newestOpenRow(page, notes);

  await expect(row.getByRole('button', { name: /^cancel$/i })).toBeVisible();
}
