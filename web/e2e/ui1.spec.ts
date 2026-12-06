import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';

// ---------------------------------------------------------------------------
// The end-to-end tests of UI-1.
//
// THEY RUN AGAINST THE PREVIEW, NOT IN CI: they need a real Supabase Auth
// (the build project of Supabase, synthetic data only) and the Cloudflare
// branch preview of the interface.  Tommy runs them by hand against the
// preview with the credentials of the environment.
//
// THE ENVIRONMENT - the ONLY variables that are read:
//   E2E_BASE_URL                          the address of the preview
//   E2E_<ROLE>_EMAIL / E2E_<ROLE>_PASSWORD   the test user of a role
//   with ROLE in OPERATIONS, MANAGEMENT, FINANCE, ADMINISTRATION, NOACCESS
//
// A test whose variables are missing SKIPS itself.  No credential is ever
// printed and no credential is ever written to a file.
//
// THE CONTRACT OF THE INTERFACE - the things that the tests look for:
//   * the login page is /login, with input[name="email"],
//     input[name="password"] and a button that says "Sign in";
//   * the list of the loads is /loads and it is a table: every load is a row
//     and the notes of the load are the first cell of the row;
//   * the detail of a load is /loads/<uuid> and it holds the table of the
//     legs: every leg is a row and its status is the second cell of the row;
//   * the button that closes a leg says "Deliver", the button that closes a
//     load says "Cancel";
//   * the confirm step is a dialog that shows the exact wording of Herman and
//     that has a "Yes" and a "No" button;
//   * the refusal of the database is shown in a box with the role "alert";
//   * the control that logs out says "Log out";
//   * the page that sets a new password is /reset-password;
//   * a user without a usable app_users row sees the text "No access";
//   * the landing of the reader is the landing of HIS role: administration
//     lands on /customers and the other office roles land on /loads.
//
// THE LANDING OF THE READER:
//   administration lands on the customers (UI-4b) and the other office roles
//   land on the loads.  The helpers of this file follow that landing: the
//   helper of the loads takes both landings and walks a reader that landed on
//   the customers to the loads through the nav, and the test of the roles
//   proves the landing of administration itself.
//
// THE WRITES - THE TESTS WAIT FOR THEM:
//   the answer "yes" starts the write of the interface: a PATCH to the table
//   of the record (/rest/v1/loads or /rest/v1/legs).  The test registers the
//   waiter BEFORE the answer and then waits for the answer of the server.  A
//   reload before the write is on its way ABORTS the request of the browser:
//   the record stays open and the test reads a row that the database never
//   changed.  That was the race of the first run - the test reloaded the page
//   right after the dialog closed and the PATCH never left the browser.
//
// THE ROWS - THE NEWEST OF THEM:
//   the seed of the browser tests is IDEMPOTENT: it tops up every scenario to
//   ONE active row instead of adding a fresh set of rows every time it is
//   applied.  The tests still take the NEWEST row that carries the notes: the
//   list of the loads is ordered by the newest first.
//
// THE LIST - THE TESTS WAIT FOR IT:
//   the list of the loads and the table of the legs are fetched from the
//   server, and Playwright's count(), innerText() and nth() do NOT wait: they
//   read the page as it is at that moment.  A count right after the sign in
//   therefore reads 0 while the table is still empty, and the test fails on
//   a list that is on its way.  Every read of the rows waits for the rows
//   FIRST (expect(...).toBeVisible()) and only then counts or reads.
//
// THE TEXTS - they are spelled out here on purpose: these tests check the
// DEPLOYED build and not a constant of the source.
//
// The wording of the confirm step is checked on the WORDING element (the one
// that the aria-labelledby of the dialog points at) and NOT on the dialog
// itself: the dialog holds the "Yes" and the "No" button that this very test
// clicks, and the text of a button is part of the text of the dialog - the
// text of the dialog can therefore never be exactly the wording of Herman.
// On the wording element toHaveText is exact, so the bytes of Herman are
// checked byte for byte here too (the unit test tests/confirm.test.ts checks
// the same bytes in the source).
// ---------------------------------------------------------------------------

const DELIVER_TEXT = 'Are you sure you would like to mark this as delivered? As this cannot be edited.';
const CANCEL_TEXT = 'Are you sure you would like to mark this as cancelled? As this cannot be edited.';
const GIT_COVER = 'GIT: load value exceeds cover';

const ROLES = ['OPERATIONS', 'MANAGEMENT', 'FINANCE', 'ADMINISTRATION', 'NOACCESS'] as const;
type Role = (typeof ROLES)[number];

/**
 * The name of the test of every role.
 *
 * S8 of the review of Dennis: the name of the test of the user without a
 * usable app_users row said that it lands on the loads - it lands on the
 * page of NO ACCESS.
 *
 * The landing of administration is the CUSTOMERS (UI-4b) and not the loads.
 */
const ROLE_TITLES: Record<Role, string> = {
  OPERATIONS: 'OPERATIONS signs in and lands on the loads',
  MANAGEMENT: 'MANAGEMENT signs in and lands on the loads',
  FINANCE: 'FINANCE signs in and lands on the loads',
  ADMINISTRATION: 'ADMINISTRATION signs in and lands on the customers',
  NOACCESS: 'NOACCESS signs in and lands on the no-access page',
};

/** The tables that the interface closes a record in. */
type CloseTable = 'loads' | 'legs';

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
 * Signs a test user in - and says NOTHING about the screen that follows.
 *
 * The user without a usable app_users row lands on the page of NO ACCESS and
 * the helper of the tests must not wait for a landing that will never come:
 * that is why the sign in and the wait for the landing are two helpers.
 *
 * @param page the page of the browser
 * @param role the role
 */
async function signIn(page: Page, role: Role): Promise<void> {
  const { email, password } = credentials(role);

  await page.goto('/login');
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole('button', { name: /sign in|log in/i }).click();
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
  await signIn(page, role);

  // THE LANDING IS THE ONE OF THE ROLE - the loads or the customers.
  await expect(page).toHaveURL(/\/(loads|customers)/);

  // THE CALLERS OF THIS HELPER WANT THE LIST OF THE LOADS.
  if (new URL(page.url()).pathname !== '/loads') {
    await page.getByRole('link', { name: 'Loads' }).click();

    await expect(page).toHaveURL(/\/loads$/);
    await expect(page.getByRole('heading', { name: 'Loads', exact: true })).toBeVisible();
  }
}

/** Every row of the loads list that carries the given notes. */
function rowsWith(page: Page, notes: string) {
  return page.getByRole('row', { name: new RegExp(notes) });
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
async function newestRow(page: Page, notes: string): Promise<Locator> {
  const rows = rowsWith(page, notes);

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
 * The loadcon of the row - the number that the database gives to the load.
 *
 * The loadcon is UNIQUE, so it names the same row before and after a reload:
 * the test finds the row it closed again and does not read another one.
 *
 * @param row the row of the load
 * @returns the loadcon
 */
async function loadconOf(row: Locator): Promise<string> {
  const cells = row.locator('td');

  // allInnerTexts() does not wait: the cells of the row must be on the page
  // before their text is read.
  await expect(cells.first()).toBeVisible();

  const texts = await cells.allInnerTexts();
  const loadcon = texts
    .map((cell) => cell.trim())
    .find((cell) => /^[A-Z]{2}-\d{4}-\d{4}$/.test(cell));

  if (!loadcon) throw new Error('the row of the load carries no loadcon');

  return loadcon;
}

/**
 * The row of the load with the given loadcon.
 *
 * @param page    the page of the list
 * @param loadcon the loadcon of the load
 * @returns the row
 */
function rowWithLoadcon(page: Page, loadcon: string) {
  return page.getByRole('row', { name: new RegExp(`${loadcon}(?!\\d)`) });
}

/**
 * Waits for the write of the interface - the PATCH that the answer "yes"
 * sends to the table of the record.
 *
 * THE WAITER IS REGISTERED BEFORE THE ANSWER: the write starts with the
 * answer, and a reload before the request is on its way aborts it - the
 * record stays open and the test would read a row that the database never
 * changed.
 *
 * @param page  the page
 * @param table the table that the record lives in
 * @returns the answer of the server
 */
function waitForSave(page: Page, table: CloseTable) {
  const path = table === 'loads' ? /\/rest\/v1\/loads/ : /\/rest\/v1\/legs/;

  return page.waitForResponse(
    (response) => response.request().method() === 'PATCH' && path.test(response.url()),
  );
}

/** The confirm dialog of the interface. */
function confirmDialog(page: Page) {
  return page.getByRole('dialog');
}

/** The wording element of the confirm dialog - the one the dialog is labelled by. */
function confirmWording(page: Page) {
  return page.locator('#confirm-wording');
}

/** The table of the legs of a load - the detail of a load carries one table. */
function legsTable(page: Page) {
  return page.getByRole('table', { name: 'The legs of the load' });
}

/**
 * The row of the leg - the first row of the body of the table of the legs.
 *
 * The wait is INSIDE the helper: the table of the legs is fetched from the
 * server and nth() does NOT wait, so the row was asked for before the table
 * was on the page.  The caller therefore gets a row that is really there.
 *
 * @param page the page of the detail
 * @returns the row of the leg
 */
async function legRow(page: Page): Promise<Locator> {
  const row = legsTable(page).getByRole('row').nth(1);

  await expect(row).toBeVisible();

  return row;
}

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
 * The button of the closing of the LOAD on the page of the detail.
 *
 * The page of the detail carries the buttons of the LOAD in the first card
 * and the buttons of every LEG in the table of the legs - the two are not
 * the same button.
 *
 * @param page  the page of the detail
 * @param label the label of the button
 * @returns the button
 */
function loadCloseButton(page: Page, label: 'Deliver' | 'Cancel') {
  return loadCard(page).getByRole('button', { name: new RegExp(`^${label}$`, 'i') });
}

/**
 * Opens the detail of the load that carries the given notes.
 *
 * @param page  the page of the list
 * @param notes the notes of the load
 */
async function openLoad(page: Page, notes: string): Promise<void> {
  const row = await newestRow(page, notes);

  await row.getByRole('button', { name: /^open$/i }).click();
  await expect(page).toHaveURL(/\/loads\/[0-9a-fA-F-]{36}/);
}

/**
 * Makes a load that is OPEN and ACTIVE - through the REAL interface.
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
 *   value of the load) and a delivery date in the future - and then the load
 *   is ACTIVATED.  An ACTIVE load is still open, so the list of the loads
 *   carries the button "Cancel" of it.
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
 * @param page  the page of the browser
 * @param notes the notes of the load of the run
 */
async function makeAndActivateOpenLoad(page: Page, notes: string): Promise<void> {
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

  const row = await newestRow(page, notes);

  await expect(row.getByRole('button', { name: /^cancel$/i })).toBeVisible();
}


// ---------------------------------------------------------------------------
// the screen of no access - the EXACT text of it
//
// The assertion is exact on purpose: a loose pattern would also match the
// screen of S4 ("Could not load your access - Try again"), which says
// something else altogether.  When the assertion fails, the heading of the
// page and the alerts of the page are written down - and nothing else of the
// page and no value of the environment - so that a flake of the future shows
// which of the two screens was really there.
// ---------------------------------------------------------------------------

/**
 * The screen of no access.
 *
 * @param page     the page of the browser
 * @param testInfo the information of the test
 */
async function expectNoAccess(page: Page, testInfo: TestInfo): Promise<void> {
  const screen = page.getByText('No access - contact Management.', { exact: true });

  try {
    await expect(screen).toBeVisible();
  } catch (error) {
    const heading = await page
      .locator('h1')
      .first()
      .innerText()
      .catch(() => '');
    const alerts = await page
      .locator('[role="alert"]')
      .allInnerTexts()
      .catch(() => []);

    const note = `h1="${heading}" alerts=${JSON.stringify(alerts)}`;

    testInfo.annotations.push({ type: 'no-access-screen', description: note });
    console.log(`[no-access] ${note}`);

    throw error;
  }
}

// ---------------------------------------------------------------------------
// the roles and the screens
// ---------------------------------------------------------------------------

test.describe('the roles', () => {
  test.beforeEach(() => {
    skipWithoutPreview();
  });

  for (const role of ROLES) {
    test(ROLE_TITLES[role], async ({ page }) => {
      skipWithout(role);

      if (role === 'NOACCESS') {
        // a user without a usable app_users row lands on the no-access page
        await signIn(page, role);
        await expectNoAccess(page, test.info());
        return;
      }

      if (role === 'ADMINISTRATION') {
        // ADMINISTRATION LANDS ON THE CUSTOMERS - the customers and not the
        // loads.  The sign in is NOT the helper of the loads here: the
        // landing of the reader is the thing that this test proves.
        await signIn(page, role);

        await expect(page).toHaveURL(/\/customers$/);
        await expect(page.getByRole('heading', { name: 'Customers', exact: true })).toBeVisible();

        // THE CUSTOMERS TABLE IS ON THE SCREEN - a row of it.
        await expect(page.getByRole('row', { name: /E2E/ }).first()).toBeVisible();

        // AND THE LOADS ARE REACHED THROUGH THE NAV - the administration may
        // open the loads as well, and the way there is the nav of the office.
        await page.getByRole('link', { name: 'Loads' }).click();

        await expect(page).toHaveURL(/\/loads$/);
        await expect(page.getByRole('heading', { name: 'Loads', exact: true })).toBeVisible();
        await expect(page.getByRole('row', { name: /E2E / }).first()).toBeVisible();

        return;
      }

      await login(page, role);
      await page.waitForURL(/\/loads/);

      await expect(page.getByRole('row', { name: /E2E / }).first()).toBeVisible();
    });
  }

  test('a user without a usable app_users row sees no access and no data', async ({
    page,
  }, testInfo) => {
    skipWithout('NOACCESS');

    await signIn(page, 'NOACCESS');

    await expectNoAccess(page, testInfo);
    await expect(page.getByRole('row', { name: /E2E / })).toHaveCount(0);
  });

  test('the log out returns to the login page', async ({ page }) => {
    skipWithout('OPERATIONS');

    await login(page, 'OPERATIONS');
    await page.waitForURL(/\/loads/);

    await page.getByRole('button', { name: /log ?out/i }).click();

    await expect(page).toHaveURL(/\/login/);
  });

  test('the reset-password page exists', async ({ page }) => {
    const response = await page.goto('/reset-password');

    expect(response?.status()).toBeLessThan(400);
    await expect(page.locator('input[name="password"]')).toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// the buttons that close
// ---------------------------------------------------------------------------

test.describe('the close buttons', () => {
  test.beforeEach(() => {
    skipWithoutPreview();
  });

  for (const role of ['FINANCE', 'ADMINISTRATION'] as const) {
    test(`${role} sees no close button`, async ({ page }) => {
      skipWithout(role);

      await login(page, role);
      await page.waitForURL(/\/loads/);

      // The list of the loads must be ON the page before the absence of the
      // buttons is checked: a count of 0 on a page that has not rendered its
      // list yet proves nothing.
      await expect(page.getByRole('row', { name: /E2E / }).first()).toBeVisible();

      await expect(page.getByRole('button', { name: /^deliver$/i })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^cancel$/i })).toHaveCount(0);
    });
  }
});

// ---------------------------------------------------------------------------
// the delivery of a load
// ---------------------------------------------------------------------------

test.describe('the delivery of a load', () => {
  test.beforeEach(() => {
    skipWithoutPreview();
  });

  test('the dialog shows the exact wording and No changes nothing', async ({ page }) => {
    skipWithout('OPERATIONS');

    await login(page, 'OPERATIONS');
    await page.waitForURL(/\/loads/);

    const row = await newestRow(page, 'E2E deliver');
    const loadcon = await loadconOf(row);

    await row.getByRole('button', { name: /^deliver$/i }).click();

    const dialog = confirmDialog(page);
    await expect(dialog).toBeVisible();
    await expect(confirmWording(page)).toHaveText(DELIVER_TEXT);

    await dialog.getByRole('button', { name: /^no$/i }).click();
    await expect(dialog).toBeHidden();

    await page.reload();
    const after = rowWithLoadcon(page, loadcon);
    await expect(after).toBeVisible();
    await expect(after).not.toContainText(/delivered/i);
  });

  test('Yes closes the LOAD and it stays closed after a reload', async ({ page }) => {
    skipWithout('OPERATIONS');

    await login(page, 'OPERATIONS');
    await page.waitForURL(/\/loads/);

    const row = await newestRow(page, 'E2E deliver');
    const loadcon = await loadconOf(row);

    await row.getByRole('button', { name: /^deliver$/i }).click();

    const dialog = confirmDialog(page);
    await expect(dialog).toBeVisible();
    await expect(confirmWording(page)).toHaveText(DELIVER_TEXT);

    // The waiter is registered BEFORE the answer: the write starts with the
    // answer "yes", and a reload before the request is on its way would
    // abort it - the load would stay open and the test would read a row that
    // the database never changed.
    const save = waitForSave(page, 'loads');

    await dialog.getByRole('button', { name: /^yes$/i }).click();
    await expect(dialog).toBeHidden();

    const response = await save;
    expect(response.status()).toBeGreaterThanOrEqual(200);
    expect(response.status()).toBeLessThan(300);

    // The interface reads the record again from the server: the row shows the
    // new status WITHOUT a reload.
    await expect(row).toContainText(/delivered/i);

    await page.reload();

    const after = rowWithLoadcon(page, loadcon);
    await expect(after).toBeVisible();
    await expect(after).toContainText(/delivered/i);
    await expect(after.getByRole('button', { name: /^deliver$/i })).toHaveCount(0);
    await expect(after.getByRole('button', { name: /^cancel$/i })).toHaveCount(0);
  });
});

// ---------------------------------------------------------------------------
// the closing of a load
// ---------------------------------------------------------------------------

test.describe('the cancellation of a load', () => {
  test.beforeEach(() => {
    skipWithoutPreview();
  });

  test('the dialog shows the exact wording of the cancellation', async ({ page }) => {
    skipWithout('OPERATIONS');

    await login(page, 'OPERATIONS');
    await page.waitForURL(/\/loads/);

    // THE LOAD OF THIS RUN - the test builds its own load through the app.
    // The seeded row 'E2E cancel' is single-use (the test that answers
    // "yes" closes it) and the seed is insert-only, and a load cannot be
    // inserted active - so the test makes its own load and gives it the
    // notes of the run, and the row of that load is the row it closes.
    const notes = `E2E ui1 cancel-dialog ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

    await makeAndActivateOpenLoad(page, notes);

    const row = await newestRow(page, notes);

    await row.getByRole('button', { name: /^cancel$/i }).click();

    const dialog = confirmDialog(page);
    await expect(dialog).toBeVisible();
    await expect(confirmWording(page)).toHaveText(CANCEL_TEXT);

    await dialog.getByRole('button', { name: /^no$/i }).click();
    await expect(dialog).toBeHidden();

    // THE ROW IS STILL NOT CANCELLED - the answer "no" changed nothing.
    await expect(row).not.toContainText(/cancelled/i);
  });

  test('Yes closes the load and it stays closed after a reload', async ({ page }) => {
    skipWithout('OPERATIONS');

    await login(page, 'OPERATIONS');
    await page.waitForURL(/\/loads/);

    const row = await newestRow(page, 'E2E cancel');
    const loadcon = await loadconOf(row);

    await row.getByRole('button', { name: /^cancel$/i }).click();

    const dialog = confirmDialog(page);
    await expect(dialog).toBeVisible();
    await expect(confirmWording(page)).toHaveText(CANCEL_TEXT);

    // The waiter is registered BEFORE the answer - see the delivery above.
    const save = waitForSave(page, 'loads');

    await dialog.getByRole('button', { name: /^yes$/i }).click();
    await expect(dialog).toBeHidden();

    const response = await save;
    expect(response.status()).toBeGreaterThanOrEqual(200);
    expect(response.status()).toBeLessThan(300);

    // The interface reads the record again from the server: the row shows the
    // new status WITHOUT a reload.
    await expect(row).toContainText(/cancelled/i);

    await page.reload();

    const after = rowWithLoadcon(page, loadcon);
    await expect(after).toBeVisible();
    await expect(after).toContainText(/cancelled/i);
    await expect(after.getByRole('button', { name: /^deliver$/i })).toHaveCount(0);
    await expect(after.getByRole('button', { name: /^cancel$/i })).toHaveCount(0);
  });
});

// ---------------------------------------------------------------------------
// the closing of a leg and of a load on the PAGE OF THE DETAIL
//
// M3 of the review of Dennis: no browser test drove a successful delivery of
// a LEG, the cancellation of a LEG, or the closing of a LOAD from the page
// of the detail.  These tests drive them - the exact wording of Herman, the
// answer "yes", the write of the server and the state after a reload.
// ---------------------------------------------------------------------------

test.describe('the closing of a leg', () => {
  test.beforeEach(() => {
    skipWithoutPreview();
  });

  test('the LEG is delivered and it stays delivered after a reload', async ({ page }) => {
    skipWithout('OPERATIONS');

    await login(page, 'OPERATIONS');
    await page.waitForURL(/\/loads/);

    await openLoad(page, 'E2E leg-deliver');

    const leg = await legRow(page);

    await leg.getByRole('button', { name: /^deliver$/i }).click();

    const dialog = confirmDialog(page);
    await expect(dialog).toBeVisible();
    await expect(confirmWording(page)).toHaveText(DELIVER_TEXT);

    // the waiter is registered BEFORE the answer - see the delivery of the
    // load above
    const save = waitForSave(page, 'legs');

    await dialog.getByRole('button', { name: /^yes$/i }).click();
    await expect(dialog).toBeHidden();

    const response = await save;
    expect(response.status()).toBeGreaterThanOrEqual(200);
    expect(response.status()).toBeLessThan(300);

    // the interface reads the record again from the server
    await expect(leg).toContainText(/delivered/i);

    await page.reload();

    const after = await legRow(page);
    await expect(after).toContainText(/delivered/i);
    await expect(after.getByRole('button', { name: /^deliver$/i })).toHaveCount(0);
    await expect(after.getByRole('button', { name: /^cancel$/i })).toHaveCount(0);
  });

  test('the LEG is cancelled and it stays cancelled after a reload', async ({ page }) => {
    skipWithout('OPERATIONS');

    await login(page, 'OPERATIONS');
    await page.waitForURL(/\/loads/);

    await openLoad(page, 'E2E leg-cancel');

    const leg = await legRow(page);

    await leg.getByRole('button', { name: /^cancel$/i }).click();

    const dialog = confirmDialog(page);
    await expect(dialog).toBeVisible();
    await expect(confirmWording(page)).toHaveText(CANCEL_TEXT);

    const save = waitForSave(page, 'legs');

    await dialog.getByRole('button', { name: /^yes$/i }).click();
    await expect(dialog).toBeHidden();

    const response = await save;
    expect(response.status()).toBeGreaterThanOrEqual(200);
    expect(response.status()).toBeLessThan(300);

    await expect(leg).toContainText(/cancelled/i);

    await page.reload();

    const after = await legRow(page);
    await expect(after).toContainText(/cancelled/i);
    await expect(after.getByRole('button', { name: /^deliver$/i })).toHaveCount(0);
    await expect(after.getByRole('button', { name: /^cancel$/i })).toHaveCount(0);
  });
});

test.describe('the closing of a load from the page of the detail', () => {
  test.beforeEach(() => {
    skipWithoutPreview();
  });

  test('the LOAD is delivered and it stays delivered after a reload', async ({ page }) => {
    skipWithout('OPERATIONS');

    await login(page, 'OPERATIONS');
    await page.waitForURL(/\/loads/);

    await openLoad(page, 'E2E detail-deliver');

    await loadCloseButton(page, 'Deliver').click();

    const dialog = confirmDialog(page);
    await expect(dialog).toBeVisible();
    await expect(confirmWording(page)).toHaveText(DELIVER_TEXT);

    const save = waitForSave(page, 'loads');

    await dialog.getByRole('button', { name: /^yes$/i }).click();
    await expect(dialog).toBeHidden();

    const response = await save;
    expect(response.status()).toBeGreaterThanOrEqual(200);
    expect(response.status()).toBeLessThan(300);

    await expect(loadCard(page)).toContainText(/delivered/i);

    await page.reload();

    await expect(loadCard(page)).toContainText(/delivered/i);
    await expect(loadCloseButton(page, 'Deliver')).toHaveCount(0);
    await expect(loadCloseButton(page, 'Cancel')).toHaveCount(0);
  });

  test('the LOAD is cancelled and it stays cancelled after a reload', async ({ page }) => {
    skipWithout('OPERATIONS');

    await login(page, 'OPERATIONS');
    await page.waitForURL(/\/loads/);

    await openLoad(page, 'E2E detail-cancel');

    await loadCloseButton(page, 'Cancel').click();

    const dialog = confirmDialog(page);
    await expect(dialog).toBeVisible();
    await expect(confirmWording(page)).toHaveText(CANCEL_TEXT);

    const save = waitForSave(page, 'loads');

    await dialog.getByRole('button', { name: /^yes$/i }).click();
    await expect(dialog).toBeHidden();

    const response = await save;
    expect(response.status()).toBeGreaterThanOrEqual(200);
    expect(response.status()).toBeLessThan(300);

    await expect(loadCard(page)).toContainText(/cancelled/i);

    await page.reload();

    await expect(loadCard(page)).toContainText(/cancelled/i);
    await expect(loadCloseButton(page, 'Deliver')).toHaveCount(0);
    await expect(loadCloseButton(page, 'Cancel')).toHaveCount(0);
  });
});

test.describe('the write of MANAGEMENT', () => {
  test.beforeEach(() => {
    skipWithoutPreview();
  });

  test('MANAGEMENT delivers a load from the list and it stays delivered', async ({ page }) => {
    skipWithout('MANAGEMENT');

    await login(page, 'MANAGEMENT');
    await page.waitForURL(/\/loads/);

    const row = await newestRow(page, 'E2E mgmt-deliver');
    const loadcon = await loadconOf(row);

    await row.getByRole('button', { name: /^deliver$/i }).click();

    const dialog = confirmDialog(page);
    await expect(dialog).toBeVisible();
    await expect(confirmWording(page)).toHaveText(DELIVER_TEXT);

    const save = waitForSave(page, 'loads');

    await dialog.getByRole('button', { name: /^yes$/i }).click();
    await expect(dialog).toBeHidden();

    const response = await save;
    expect(response.status()).toBeGreaterThanOrEqual(200);
    expect(response.status()).toBeLessThan(300);

    await expect(row).toContainText(/delivered/i);

    await page.reload();

    const after = rowWithLoadcon(page, loadcon);
    await expect(after).toBeVisible();
    await expect(after).toContainText(/delivered/i);
    await expect(after.getByRole('button', { name: /^deliver$/i })).toHaveCount(0);
    await expect(after.getByRole('button', { name: /^cancel$/i })).toHaveCount(0);
  });
});

// ---------------------------------------------------------------------------
// the refusal of the database
// ---------------------------------------------------------------------------

test.describe('the refusal of the GIT invariant', () => {
  test.beforeEach(() => {
    skipWithoutPreview();
  });

  test('the message of the server is shown unchanged', async ({ page }) => {
    skipWithout('OPERATIONS');

    await login(page, 'OPERATIONS');
    await page.waitForURL(/\/loads/);

    // The refusal is on the LEG: the detail of the load is opened and the
    // leg is the one that is delivered.
    const row = await newestRow(page, 'E2E git-block');
    await row.getByRole('button', { name: /^open$/i }).click();
    await expect(page).toHaveURL(/\/loads\/[0-9a-fA-F-]{36}/);

    const leg = await legRow(page);

    await leg.getByRole('button', { name: /^deliver$/i }).click();

    const dialog = confirmDialog(page);
    await expect(dialog).toBeVisible();
    await expect(confirmWording(page)).toHaveText(DELIVER_TEXT);

    // The waiter is registered BEFORE the answer - the server refuses this
    // write with a 4xx.
    const refusal = waitForSave(page, 'legs');

    await dialog.getByRole('button', { name: /^yes$/i }).click();
    await expect(dialog).toBeHidden();

    const response = await refusal;
    expect(response.status()).toBeGreaterThanOrEqual(400);
    expect(response.status()).toBeLessThan(500);

    // The refusal of the server is shown UNCHANGED, next to the leg.
    await expect(page.getByRole('alert')).toHaveText(GIT_COVER);

    // The leg was NOT closed: it is still active after a reload.
    await page.reload();

    const after = await legRow(page);
    await expect(after.locator('td').nth(1)).toContainText(/active/i);
    await expect(after.getByRole('button', { name: /^deliver$/i })).toHaveCount(1);
  });
});

// ---------------------------------------------------------------------------
// the headers of the preview - the STATIC step
// ---------------------------------------------------------------------------

test.describe('the built bundle', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');

  test('the built _headers holds the CSP and the noindex of the crawler', () => {
    const headers = readFileSync(join(root, 'dist', '_headers'), 'utf8');

    expect(headers).toContain('Content-Security-Policy:');
    expect(headers).toContain("default-src 'self'");
    expect(headers).toContain("script-src 'self'");
    expect(headers).toContain("object-src 'none'");
    expect(headers).toContain("frame-ancestors 'none'");
    expect(headers).toContain("base-uri 'self'");
    expect(headers).toContain("form-action 'self'");
    expect(headers).toContain('X-Robots-Tag: noindex, nofollow');
    expect(headers).toContain('X-Content-Type-Options: nosniff');
    expect(headers).toContain("Referrer-Policy: no-referrer");
    expect(headers).not.toContain('__SUPABASE_ORIGIN__');
    expect(headers).not.toContain('*.supabase.co');
  });

  test('the built page tells the crawler to stay away', () => {
    const html = readFileSync(join(root, 'dist', 'index.html'), 'utf8');

    expect(html).toContain('<meta name="robots" content="noindex, nofollow">');
  });
});

test.describe('the headers of the preview', () => {
  test.beforeEach(() => {
    skipWithoutPreview();
  });

  test('the answer carries the noindex of the crawler and a CSP', async ({ page }) => {
    const response = await page.goto('/loads');
    const headers = response?.headers() ?? {};

    expect(headers['x-robots-tag']).toBe('noindex, nofollow');
    expect(headers['content-security-policy']).toBeTruthy();
  });
});
