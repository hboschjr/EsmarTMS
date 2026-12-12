import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';

// ---------------------------------------------------------------------------
// THE MOCKED TESTS OF UI-5 - THE TRANSPORTERS, THE TRUCKS AND THE DRIVERS.
//
// WHAT IS PROVED HERE
//   * the landing of the four office roles - it does NOT move - and the nav of
//     the office screens with the link 'Transporters';
//   * the list of the transporters, the detail of a transporter, the order of
//     the trucks and of the drivers and the filter on the transporter of the
//     parent;
//   * the create and the edit of a transporter, of a truck and of a driver -
//     with the EXACT body of every write;
//   * the metadata of the workflow is READ ONLY and it does not move when the
//     business moves;
//   * the list of the GIT of the next thirty days - for operations alone -
//     with the clock of the browser fixed and with the exact bounds of the
//     window;
//   * the refusals of the server, shown UNCHANGED, with the draft of the reader
//     kept beside them;
//   * the write that changed no row, the double submit of EVERY form of UI-5,
//     the retry that never happens, the draft that survives a redraw and the
//     draft that dies with the route or with the reader;
//   * the late answer of the server that paints nothing;
//   * the four refusals of the form, the date that was typed in full and the
//     date that was left half typed;
//   * the XSS of the texts and of the message of the server.
//
// THE RED OF THIS FILE
//   The screens of the transporters do not exist at the head of the branch: the
//   routes, the views and the forms of UI-5 are not there yet and every test
//   of this file fails.
//
// THE PAGE IS NOT RELOADED
//   Every step of every test is a CLICK of the interface or a CLICK of the
//   browser - and NOT a reload of the page: the state of the interface belongs
//   to the page.  The two tests that reload the page reload it ON PURPOSE.
//
// THE BARRIER OF A WRITE
//   A click of Save is a click and NOT the end of the write: the test waits for
//   the request to arrive in the log of the fake before it reads the body of
//   it.
//
// The Supabase of this test is a FAKE - there is no user, no password and no
// secret in this file.
// ---------------------------------------------------------------------------

import {
  INSERTED_TRANSPORTER_ID,
  USER_EMAIL_TWO,
  USER_ID,
  USER_ID_TWO,
  freshState,
  holdTable,
  holdWrites,
  insertCallsOf,
  installMock,
  patchCallsOf,
  requestsOf,
  requestsWithMethod,
  restCallsOf,
  writeSession,
  type MockDriver,
  type MockState,
  type MockVehicle,
} from './support/supabase-mock';
import {
  DASH,
  DRIVER_UI5_ONE,
  DRIVER_UI5_TWO,
  FORM,
  TRUCK_UI5_ONE,
  TRUCK_UI5_TWO,
  TRANSPORTER_UI5_ONE,
  driverEditForm,
  openTransporter,
  theAlerts,
  theRows,
  truckEditForm,
  withUi5Rows,
} from './support/ui5';
import { signIn } from './support/ui4b';
import { clearStoredDateWithKeyboard, switchTab } from './support/redraw';
import { listenForSessions, otherTabSignsIn, waitForTheSessionOf } from './support/sessions';
import { waitForThePaint, waitForTheQuiet } from './support/paint';

/** The wording of a write that changed no row. */
const NO_CHANGE = 'No change was saved.';

/** The refusal of an empty name of a transporter - the words of the interface. */
const TRANSPORTER_NAME_REFUSAL = 'The name may not be empty.';

/** The refusal of an empty registration of a truck - the words of the interface. */
const TRUCK_REGISTRATION_REFUSAL = 'The registration may not be empty.';

/** The refusal of an empty full name of a driver - the words of the interface. */
const DRIVER_NAME_REFUSAL = 'The full name may not be empty.';

/** The refusal of a policy number without a letter and without a digit. */
const POLICY_NUMBER_REFUSAL = 'The GIT policy number needs a letter or a digit.';

/** The refusal of a date that was typed in full - the words of the interface. */
const BAD_INPUT_DATE = 'Enter the date in full, or clear the field.';

/** The refusal of a duplicate registration - the bytes of the database. */
const DUPLICATE_REGISTRATION =
  'duplicate key value violates unique constraint "transporter_vehicles_transporter_registration_key"';

/** The refusal of a duplicate licence number - the bytes of the database. */
const DUPLICATE_LICENCE =
  'duplicate key value violates unique constraint "transporter_drivers_transporter_licence_key"';

/**
 * The refusal of the check of the GIT of the database - the words of the
 * database, shown UNCHANGED.
 *
 *   The words are the words of a policy that EXPIRED before the day of the
 *   database: the check of the GIT is asked about the NEW policy of the truck
 *   and not about the old one.
 */
const GIT_REFUSAL = 'GIT: policy expired';

/** The day of the database of the tests of the GIT - it is fixed. */
const THE_DAY_OF_THE_DATABASE = '2026-12-04';

/** The day of the delivery of the leg of the tests of the GIT. */
const THE_DAY_OF_THE_DELIVERY = '2026-12-08';

/** The day that the check of the GIT refuses - it is before the day of the database. */
const THE_DAY_THAT_IS_REFUSED = '2026-11-30';

/** The day that the check of the GIT allows - it is after the day of the delivery. */
const THE_DAY_THAT_IS_ALLOWED = '2026-12-25';

/** The text that tries to be a script - it is never a script. */
const XSS = '<img src=x onerror=window.__xss=1>';

/** The tables that carry the business of the transporters. */
const TABLES_OF_UI5 = ['transporters', 'transporter_vehicles', 'transporter_drivers'];

/** The moment of the tests - the day of the browser is the fourth of December. */
const THE_MOMENT = '2026-12-03T22:30:00Z';

/** The first day of the window of the GIT - the day of Africa/Johannesburg. */
const THE_FIRST_DAY = '2026-12-04';

/** The last day of the window of the GIT - thirty days later. */
const THE_LAST_DAY = '2027-01-03';

/**
 * The methods that WRITE - a read is never one of them.
 */
const METHODS_OF_A_WRITE = ['POST', 'PATCH', 'PUT', 'DELETE'];

/**
 * The WRITES of the business of the transporters - every write of them.
 *
 * THE READS ARE NOT IN THIS LIST
 *   A role that only reads READS: the list and the detail of the transporters
 *   are the reads of the fake.  What such a role must never send is a WRITE -
 *   and the list of the writes is empty only when it is the list of the
 *   writes.
 *
 * @param state the state of the fake
 * @returns the writes
 */
function businessWrites(state: MockState): string[] {
  return state.requests
    .filter((request) => TABLES_OF_UI5.includes(request.table))
    .filter((request) => METHODS_OF_A_WRITE.includes(request.method))
    .map((request) => `${request.method} ${request.table}`);
}

/**
 * The READS of the business of the transporters - the list and the detail.
 *
 * @param state the state of the fake
 * @returns the reads
 */
function businessReads(state: MockState): string[] {
  return state.requests
    .filter((request) => TABLES_OF_UI5.includes(request.table))
    .filter((request) => request.method === 'GET')
    .map((request) => `${request.method} ${request.table}`);
}

/**
 * The requests of the list of the GIT - the reads of the trucks with a window.
 *
 * @param state the state of the fake
 * @returns the requests
 */
function gitListRequests(state: MockState): string[] {
  return requestsOf(state, 'transporter_vehicles')
    .filter((request) => request.query.includes('git_expiry=gte.'))
    .map((request) => `${request.method} ${request.query}`);
}

/**
 * Makes the day of a control a day that is PARTIAL - the way a READER makes it.
 *
 * THE MEASURED WORD OF CHROMIUM
 *   A day that is WRITTEN into the control (fill()) is never the bad input of
 *   the control - and a control that was CLEARED ON PURPOSE with the KEYBOARD
 *   of the reader is the very same empty control with NO bad input at all.
 *   Only the keyboard makes the control say that it has the bad input - and
 *   the bad input is the only thing that tells a PARTIAL day from a day that
 *   the reader cleared on purpose.
 *
 * @param page    the page of the browser
 * @param control the control of the day
 * @param day     the day that the reader types first
 */
async function partialDay(page: Page, control: Locator, day: string): Promise<void> {
  // THE CONTROL IS THE DAY OF THE BROWSER - and NOT a text.
  await expect(
    control,
    'the control of the day is NOT the date control of the browser',
  ).toHaveAttribute('type', 'date');

  // A DAY THAT IS A DAY ...
  await control.fill(day);

  // ... AND THEN ONE PART OF IT IS BACKSPACED AWAY WITH THE KEYBOARD.
  await control.click();
  await page.keyboard.press('Backspace');

  // THE CONTROL SAYS THAT IT HAS THE BAD INPUT ...
  await expect
    .poll(() => control.evaluate((node) => (node as HTMLInputElement).validity.badInput))
    .toBe(true);

  // ... AND ITS VALUE IS ''.
  await expect(control).toHaveValue('');
}

/**
 * Types ONE segment of a day into an EMPTY control of the browser - the way a
 * READER makes it.
 *
 * THE MEASURED WORD OF CHROMIUM
 *   A day that is typed into an EMPTY control of the browser fires NO input
 *   event at all: the value of the control stays '' and the control ALONE says
 *   that it has the bad input.  An interface that listens for the input events
 *   never hears of the day that was typed in half.
 *
 *   THIS IS NOT THE WORD OF THE partialDay
 *     The partialDay starts with a WHOLE day that was written into the
 *     control and it takes one segment of it away with the keyboard: the
 *     writing of the whole day fired an input event and the flag of the bad
 *     input was heard.  Here the control is EMPTY and the only thing that
 *     happens is the ONE digit of the day.
 *
 * THE SEGMENT OF THE DAY
 *   The control of the browser has the segments of the locale of the browser:
 *   in en-US the order is the month, the day and the year.  The focus of an
 *   empty control is the MONTH and ArrowRight moves it to the DAY.
 *
 * @param page         the page of the browser
 * @param control      the control of the day
 * @param clearedFirst whether the control was cleared before the digit
 */
async function partialDayFromEmpty(
  page: Page,
  control: Locator,
  clearedFirst: boolean,
): Promise<void> {
  // THE CONTROL IS THE DAY OF THE BROWSER - and NOT a text.
  await expect(
    control,
    'the control of the day is NOT the date control of the browser',
  ).toHaveAttribute('type', 'date');

  // THE CONTROL IS EMPTY - the control that the reader cleared on purpose is
  // the very same empty control and it says NOTHING that is wrong.
  if (clearedFirst) {
    await control.fill('');
  }

  await expect(control).toHaveValue('');

  await expect
    .poll(() => control.evaluate((node) => (node as HTMLInputElement).validity.badInput))
    .toBe(false);

  // THE COUNTER OF THE INPUT EVENTS - an ordinary listener on the control: it
  // changes NOTHING of the control and NOTHING of the interface.
  await control.evaluate((node) => {
    const counted = { events: 0 };

    (node as HTMLInputElement & { __countedEvents?: { events: number } }).__countedEvents = counted;

    node.addEventListener('input', () => {
      counted.events += 1;
    });
  });

  // THE SEGMENT OF THE DAY - the focus of the control is the month and
  // ArrowRight moves it to the day.
  await control.focus();
  await page.keyboard.press('ArrowRight');

  // AND THE READER TYPES THE DAY - one digit and NOTHING else.
  await page.keyboard.press('1');

  // THE CONTROL SAYS THAT IT HAS THE BAD INPUT ...
  await expect
    .poll(() => control.evaluate((node) => (node as HTMLInputElement).validity.badInput))
    .toBe(true);

  // ... AND ITS VALUE IS ''.
  await expect(control).toHaveValue('');

  // AND THE DIGIT FIRED NO INPUT EVENT AT ALL.
  expect(
    await control.evaluate(
      (node) =>
        (node as HTMLInputElement & { __countedEvents?: { events: number } }).__countedEvents
          ?.events ?? -1,
    ),
    'the digit of the day fired an input event',
  ).toBe(0);
}

/**
 * Saves a form a SECOND time - with nothing changed - and waits for the app
 * to settle.
 *
 * THE BARRIER OF THE SECOND SAVE
 *   The click of the Save is the trigger and the wait is over when the log of
 *   the fake stands still for two rounds: a write that went out is IN the log
 *   before the test reads it.  A test that looked at the log right after the
 *   click could look at a log that the write has not reached yet - and it
 *   would prove nothing.
 *
 *   The refusal of the second Save paints the screen again and the paint
 *   reads the fake: the wait covers that read as well.
 *
 * @param page  the page of the browser
 * @param state the state of the fake
 * @param form  the form of the reader
 */
async function saveAgainAndWait(page: Page, state: MockState, form: Locator): Promise<void> {
  await waitForTheQuiet(page, () => state.requests.length, async () => {
    await form.getByRole('button', { name: /^save$/i }).click();
  });
}

/**
 * Saves a form - with nothing changed - and waits for the app to settle.
 *
 * THE BARRIER OF THE SAVE
 *   The click of the Save is the trigger and the wait is over when the log of
 *   the fake stands still for two rounds: a write that went out is IN the log
 *   before the test reads it.  A test that looked at the log right after the
 *   click could look at a log that the write has not reached yet - and it
 *   would prove nothing.
 *
 *   The refusal of the Save paints the screen again and the paint reads the
 *   fake: the wait covers that read as well.
 *
 * @param page  the page of the browser
 * @param state the state of the fake
 * @param form  the form of the reader
 */
async function saveAndWait(page: Page, state: MockState, form: Locator): Promise<void> {
  await waitForTheQuiet(page, () => state.requests.length, async () => {
    await form.getByRole('button', { name: /^save$/i }).click();
  });
}

/**
 * The truck of the fake that a test looks for - the row with its day.
 *
 * @param state the state of the fake
 * @param id    the id of the truck
 * @returns the truck of the fake
 */
function theTruckOfTheFake(state: MockState, id: string): MockVehicle {
  const truck = state.vehicles.find((vehicle) => vehicle.id === id);

  expect(truck, `there is no truck ${id} in the fake`).toBeDefined();

  return truck as MockVehicle;
}

/**
 * The driver of the fake that a test looks for - the row with its day.
 *
 * @param state the state of the fake
 * @param id    the id of the driver
 * @returns the driver of the fake
 */
function theDriverOfTheFake(state: MockState, id: string): MockDriver {
  const driver = state.drivers.find((candidate) => candidate.id === id);

  expect(driver, `there is no driver ${id} in the fake`).toBeDefined();

  return driver as MockDriver;
}

/**
 * The words of the headers of the table of a row - the head of its table.
 *
 * @param row the row of the table
 * @returns the words of every header
 */
async function theHeadersOfTheTableOf(row: Locator): Promise<string[]> {
  const headers = await row.locator('xpath=ancestor::table').locator('thead th').allTextContents();

  return headers.map((text) => text.trim());
}

/**
 * The cell of a row that is in the column of a header.
 *
 * @param row     the row of the table
 * @param headers the headers of the table
 * @param name    the name of the column
 * @returns the cell of the column
 */
function theCellOf(row: Locator, headers: readonly string[], name: string): Locator {
  const index = headers.indexOf(name);

  if (index < 0) throw new Error(`the table has NO column of ${name}`);

  return row.locator('td').nth(index);
}

// ---------------------------------------------------------------------------
// THE LANDING OF THE ROLES
// ---------------------------------------------------------------------------

test.describe('the landing of the roles of UI-5', () => {
  test('administration lands on the customers - the landing does NOT move', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await expect(page).toHaveURL(/\/customers$/);
  });

  for (const role of ['finance', 'operations', 'management']) {
    test(`${role} lands on the loads - the landing does NOT move`, async ({ context, page }) => {
      const state = withUi5Rows(freshState());

      state.role = role;

      await installMock(context, state);
      await signIn(page);

      await expect(page).toHaveURL(/\/loads$/);
    });
  }
});

// ---------------------------------------------------------------------------
// THE NAV OF THE OFFICE SCREENS
// ---------------------------------------------------------------------------

test.describe('the nav of the office screens', () => {
  for (const role of ['finance', 'administration', 'operations', 'management']) {
    test(`${role} walks from the loads to the transporters and back`, async ({ context, page }) => {
      const state = withUi5Rows(freshState());

      state.role = role;

      await installMock(context, state);
      await signIn(page);

      await page.getByRole('link', { name: 'Transporters' }).click();

      await expect(page).toHaveURL(/\/transporters$/);

      await page.getByRole('link', { name: 'Loads' }).click();

      await expect(page).toHaveURL(/\/loads$/);
    });
  }
});

// ---------------------------------------------------------------------------
// THE LIST OF THE TRANSPORTERS
// ---------------------------------------------------------------------------

test.describe('the list of the transporters', () => {
  test('is the name and then the id', async ({ context, page }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await page.getByRole('link', { name: 'Transporters' }).click();

    await expect(page).toHaveURL(/\/transporters$/);

    // THE LIST IS PAINTED - the URL comes first and the rows come after: the
    // read of the rows before the paint of the list reads no row at all.
    await expect(page.getByRole('row').filter({ hasText: 'E2EUI5A' })).toHaveCount(1);

    // THE SAGE CODES OF THE ROWS - the order of the rows is the name and then
    // the id, and never the sage code.
    const rows = await theRows(page);
    const codes = rows
      .map((row) => /E2EUI5[A-Z]/.exec(row)?.[0] ?? '')
      .filter((code) => code !== '');

    expect(codes).toEqual(['E2EUI5B', 'E2EUI5A']);
  });

  test('shows the name, the sage code, the sage name and the status', async ({ context, page }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await page.getByRole('link', { name: 'Transporters' }).click();

    await expect(page.getByRole('row').filter({ hasText: 'E2EUI5A' })).toContainText(
      'E2E UI5 Transporter Alpha',
    );
    await expect(page.getByRole('row').filter({ hasText: 'E2EUI5A' })).toContainText('approved');
  });

  test('gives the button of the create to administration and to management alone', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await page.getByRole('link', { name: 'Transporters' }).click();

    await expect(page.getByRole('button', { name: /^create transporter$/i })).toHaveCount(1);
  });

  test('is an ALERT and never an empty list when the read fails', async ({ context, page }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';
    state.readFailures.transporters = 500;

    await installMock(context, state);
    await signIn(page);

    await page.getByRole('link', { name: 'Transporters' }).click();

    await expect(page.getByRole('alert')).not.toHaveCount(0);
  });
});

// ---------------------------------------------------------------------------
// THE DETAIL OF A TRANSPORTER
// ---------------------------------------------------------------------------

test.describe('the detail of a transporter', () => {
  test('shows the metadata of the workflow as READ ONLY', async ({ context, page }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    // THE EXACT WORDS - the section of the requests of UI-7 shows the
    // payment schedule of the transporter as the opaque text that it is, so
    // the schedule is asked for by the words of the schedule alone.
    await expect(page.getByText('E2E UI5 Schedule', { exact: true })).toBeVisible();
    await expect(page.getByText('approved')).toBeVisible();

    // THE METADATA IS NOT AN INPUT - there is no field for it at all.
    await expect(page.locator('input[name="status"]')).toHaveCount(0);
    await expect(page.locator('input[name="approved_by"]')).toHaveCount(0);
    await expect(page.locator('input[name="payment_schedule"]')).toHaveCount(0);
    await expect(page.locator('input[name="payment_schedule_confirmed_at"]')).toHaveCount(0);
  });

  test('shows the trucks of the transporter and ONLY them', async ({ context, page }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await expect(page.getByRole('row').filter({ hasText: 'E2E UI5 TRUCK 01' })).toHaveCount(1);
    await expect(page.getByRole('row').filter({ hasText: 'E2E UI5 TRUCK 02' })).toHaveCount(1);

    // THE TRUCK OF THE OTHER TRANSPORTER - it is never in the list of this one.
    await expect(page.getByRole('row').filter({ hasText: 'E2E UI5 TRUCK 03' })).toHaveCount(0);
  });

  test('shows the drivers of the transporter and ONLY them', async ({ context, page }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await expect(page.getByRole('row').filter({ hasText: 'E2E UI5 Driver Alpha' })).toHaveCount(2);

    // THE DRIVER OF THE OTHER TRANSPORTER - he is never in the list of this one.
    await expect(page.getByRole('row').filter({ hasText: 'E2E UI5 Driver Bravo' })).toHaveCount(0);
  });

  test('shows the expiry of the licence of the driver and NOT the legacy one of the truck', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await expect(page.getByText('2027-06-01').first()).toBeVisible();
  });

  test('reads the cover of the truck as TEXT', async ({ context, page }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    // THE COVER IS MONEY AND IT IS SHOWN - and it is never a field of a form.
    // The thousands of formatZar are a NO-BREAK SPACE (U+00A0): the house
    // class [\s\u00A0] reads it - and the separator is REQUIRED here.
    await expect(page.getByText(/R\s?500[\s\u00A0]000\.00/).first()).toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// THE CREATE OF A TRANSPORTER
// ---------------------------------------------------------------------------

test.describe('the create of a transporter', () => {
  for (const role of ['administration', 'management']) {
    test(`${role} creates a transporter and lands on its detail`, async ({ context, page }) => {
      const state = withUi5Rows(freshState());

      state.role = role;

      await installMock(context, state);
      await signIn(page);

      await page.getByRole('link', { name: 'Transporters' }).click();
      await page.getByRole('button', { name: /^create transporter$/i }).click();

      const form = page.locator(FORM.transporterCreate);

      await expect(form).toHaveCount(1);

      await form.locator('input[name="name"]').fill('E2E UI5 Transporter New');
      await form.locator('input[name="sage_code"]').fill('E2EUI5NEW');

      await form.getByRole('button', { name: /^save$/i }).click();

      // THE BARRIER OF THE WRITE - the request is in the log of the fake before
      // the body of it is read.
      await expect.poll(() => insertCallsOf(state, 'transporters').length).toBe(1);

      // THE EXACT BODY OF THE INSERT - the six business fields and nothing
      // else.
      const inserts = insertCallsOf(state, 'transporters');

      expect(inserts).toHaveLength(1);
      expect(inserts[0].body).toEqual({
        name: 'E2E UI5 Transporter New',
        sage_code: 'E2EUI5NEW',
        sage_name: null,
        registration_number: null,
        vat_number: null,
        address: null,
      });

      // THE NEW DETAIL - and the transporter that the server made.
      await expect(page).toHaveURL(new RegExp(`/transporters/${INSERTED_TRANSPORTER_ID}$`, 'i'));

      // A FRESH READ - the detail is read again and not taken from the answer
      // of the insert.
      expect(
        requestsOf(state, 'transporters').filter((request) => request.method === 'GET').length,
        'the detail of the new transporter was not read again',
      ).toBeGreaterThan(1);

      // NO DELETE EVER LEFT THE BROWSER - the log of the fake says so.
      expect(requestsWithMethod(state, 'DELETE')).toEqual([]);
    });
  }

  test('sends the text of the reader as it was typed', async ({ context, page }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await page.getByRole('link', { name: 'Transporters' }).click();
    await page.getByRole('button', { name: /^create transporter$/i }).click();

    const form = page.locator(FORM.transporterCreate);

    await form.locator('input[name="name"]').fill('  E2E UI5 Transporter Trimmed  ');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'transporters').length).toBe(1);

    const inserts = insertCallsOf(state, 'transporters');

    expect((inserts[0].body as { name: string }).name).toBe('  E2E UI5 Transporter Trimmed  ');
  });

  test('keeps the change after a RELOAD of the page', async ({ context, page }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await page.getByRole('link', { name: 'Transporters' }).click();
    await page.getByRole('button', { name: /^create transporter$/i }).click();

    const form = page.locator(FORM.transporterCreate);

    await form.locator('input[name="name"]').fill('E2E UI5 Transporter Reload');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'transporters').length).toBe(1);

    // THE BARRIER OF THE WRITE - the answer of the insert took the browser to
    // the detail of the NEW transporter and the form of the create is gone.
    // A reload before this barrier reloads the list of the transporters.
    await expect(form).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/transporters/${INSERTED_TRANSPORTER_ID}$`, 'i'));

    await page.reload();

    await expect(page).toHaveURL(new RegExp(`/transporters/${INSERTED_TRANSPORTER_ID}$`, 'i'));
    await expect(page.getByText('E2E UI5 Transporter Reload').first()).toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// THE EDIT OF A TRANSPORTER
// ---------------------------------------------------------------------------

test.describe('the edit of a transporter', () => {
  test('sends ONLY the fields that the reader touched', async ({ context, page }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const form = page.locator(FORM.transporterEdit);

    await expect(form).toHaveCount(1);

    await form.locator('input[name="sage_code"]').fill('E2EUI5EDITED');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'transporters').length).toBe(1);

    const patches = patchCallsOf(state, 'transporters');

    expect(patches).toHaveLength(1);
    expect(patches[0].body).toEqual({ sage_code: 'E2EUI5EDITED' });
  });

  test('sends the clear of an optional field as a NULL', async ({ context, page }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const form = page.locator(FORM.transporterEdit);

    await form.locator('input[name="address"]').fill('');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'transporters').length).toBe(1);

    const patches = patchCallsOf(state, 'transporters');

    expect(patches).toHaveLength(1);
    expect(patches[0].body).toEqual({ address: null });
  });

  test('does NOT move the metadata of the workflow', async ({ context, page }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const form = page.locator(FORM.transporterEdit);

    await form.locator('input[name="name"]').fill('E2E UI5 Transporter Edited');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'transporters').length).toBe(1);

    const patches = patchCallsOf(state, 'transporters');

    // THE BODY OF THE WRITE - the metadata of the workflow is NOT in it.
    expect(Object.keys(patches[0].body as Record<string, unknown>)).toEqual(['name']);

    // THE ROW OF THE FAKE - the metadata did not move.  The values are the
    // values of the fixture TRANSPORTER_UI5_ONE: the metadata is compared with
    // the row that the test started with and never with a typed copy of it.
    const row = state.transporters.find(
      (transporter) => transporter.id === TRANSPORTER_UI5_ONE.id,
    );

    expect(row?.status).toBe(TRANSPORTER_UI5_ONE.status);
    expect(row?.approved_by).toBe(TRANSPORTER_UI5_ONE.approved_by);
    expect(row?.payment_schedule_confirmed_at).toBe(
      TRANSPORTER_UI5_ONE.payment_schedule_confirmed_at,
    );
  });

  test('asks for NO approval request at all', async ({ context, page }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const form = page.locator(FORM.transporterEdit);

    await form.locator('input[name="name"]').fill('E2E UI5 Transporter Edited');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'transporters').length).toBe(1);

    // THE EDIT OF A TRANSPORTER ASKS FOR NO APPROVAL REQUEST - it creates
    // none and it decides none.  The READ of the requests belongs to the
    // section of UI-7 and it is a read.
    const writes = requestsOf(state, 'approval_requests').filter(
      (request) => request.method !== 'GET',
    );

    expect(writes).toEqual([]);
  });

  test('writes NOTHING when the reader cancels', async ({ context, page }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const form = page.locator(FORM.transporterEdit);

    await form.locator('input[name="name"]').fill('E2E UI5 Transporter Cancelled');
    await form.getByRole('button', { name: /^cancel$/i }).click();

    await expect(page.locator(FORM.transporterEdit)).toHaveCount(0);

    expect(patchCallsOf(state, 'transporters')).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// THE TRUCKS OF A TRANSPORTER
// ---------------------------------------------------------------------------

test.describe('the trucks of a transporter', () => {
  test('are added with the transporter and with the business fields alone', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add truck$/i }).click();

    const form = page.locator(FORM.truckCreate);

    await expect(form).toHaveCount(1);

    await form.locator('input[name="registration"]').fill('E2E UI5 TRUCK 99');
    await form.locator('input[name="git_policy_number"]').fill('E2E-GIT-UI5-099');
    await form.locator('input[name="git_insurer"]').fill('E2E UI5 Insurer');
    await form.locator('input[name="git_expiry"]').fill('2026-12-20');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'transporter_vehicles').length).toBe(1);

    const inserts = insertCallsOf(state, 'transporter_vehicles');

    // THE EXACT BODY OF THE INSERT - and NEVER the cover and NEVER the legacy
    // licence of the vehicle.
    expect(inserts[0].body).toEqual({
      transporter_id: TRANSPORTER_UI5_ONE.id,
      registration: 'E2E UI5 TRUCK 99',
      git_policy_number: 'E2E-GIT-UI5-099',
      git_insurer: 'E2E UI5 Insurer',
      git_expiry: '2026-12-20',
      git_contingent_expiry: null,
    });

    expect(Object.keys(inserts[0].body as Record<string, unknown>)).not.toContain(
      'git_cover_limit_zar',
    );
    expect(Object.keys(inserts[0].body as Record<string, unknown>)).not.toContain(
      'driver_licence_expiry',
    );

    await expect(page).toHaveURL(new RegExp(`/transporters/${TRANSPORTER_UI5_ONE.id}$`, 'i'));
  });

  test('are edited with the touched fields alone and NEVER with the transporter', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page
      .getByRole('row')
      .filter({ hasText: 'E2E UI5 TRUCK 01' })
      .getByRole('button', { name: /^edit$/i })
      .click();

    const form = page.locator(truckEditForm(TRUCK_UI5_ONE.id));

    await expect(form).toHaveCount(1);

    await form.locator('input[name="git_insurer"]').fill('E2E UI5 Insurer Edited');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'transporter_vehicles').length).toBe(1);

    const patches = patchCallsOf(state, 'transporter_vehicles');

    expect(patches[0].body).toEqual({ git_insurer: 'E2E UI5 Insurer Edited' });
    expect(Object.keys(patches[0].body as Record<string, unknown>)).not.toContain('transporter_id');
  });

  test('shows the refusal of a duplicate registration and KEEPS the draft', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add truck$/i }).click();

    const form = page.locator(FORM.truckCreate);

    await form.locator('input[name="registration"]').fill('E2E UI5 TRUCK 01');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'transporter_vehicles').length).toBe(1);

    // THE WORDS OF THE DATABASE - they are shown UNCHANGED.
    await expect(page.getByRole('alert').filter({ hasText: DUPLICATE_REGISTRATION })).toHaveCount(1);

    // THE DRAFT IS KEPT.
    await expect(form).toHaveCount(1);
    await expect(form.locator('input[name="registration"]')).toHaveValue('E2E UI5 TRUCK 01');
  });
});

// ---------------------------------------------------------------------------
// THE DRIVERS OF A TRANSPORTER
// ---------------------------------------------------------------------------

test.describe('the drivers of a transporter', () => {
  test('are added with the transporter and with the business fields alone', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add driver$/i }).click();

    const form = page.locator(FORM.driverCreate);

    await expect(form).toHaveCount(1);

    await form.locator('input[name="full_name"]').fill('E2E UI5 Driver New');
    await form.locator('input[name="licence_number"]').fill('E2E-LIC-UI5-099');
    await form.locator('input[name="licence_expiry"]').fill('2027-07-01');
    await form.locator('input[name="phone"]').fill('0800000099');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'transporter_drivers').length).toBe(1);

    const inserts = insertCallsOf(state, 'transporter_drivers');

    // THE EXACT BODY OF THE INSERT.
    expect(inserts[0].body).toEqual({
      transporter_id: TRANSPORTER_UI5_ONE.id,
      full_name: 'E2E UI5 Driver New',
      licence_number: 'E2E-LIC-UI5-099',
      licence_expiry: '2027-07-01',
      phone: '0800000099',
    });
  });

  test('are edited with the touched fields alone and NEVER with the transporter', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    // THE ROW OF THE DRIVER - the name of a driver is NOT the name of a row:
    // two drivers of the tests carry the same name and the order of the list
    // is the order of the server.  The licence number names the row.
    await page
      .getByRole('row')
      .filter({ hasText: 'E2E-LIC-UI5-001' })
      .getByRole('button', { name: /^edit$/i })
      .click();

    const form = page.locator(driverEditForm(DRIVER_UI5_ONE.id));

    await expect(form).toHaveCount(1);

    await form.locator('input[name="phone"]').fill('0800000088');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'transporter_drivers').length).toBe(1);

    const patches = patchCallsOf(state, 'transporter_drivers');

    expect(patches[0].body).toEqual({ phone: '0800000088' });
    expect(Object.keys(patches[0].body as Record<string, unknown>)).not.toContain('transporter_id');
  });

  test('shows the refusal of a duplicate licence number and KEEPS the draft', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add driver$/i }).click();

    const form = page.locator(FORM.driverCreate);

    await form.locator('input[name="full_name"]').fill('E2E UI5 Driver Duplicate');
    await form.locator('input[name="licence_number"]').fill('E2E-LIC-UI5-001');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'transporter_drivers').length).toBe(1);

    // THE WORDS OF THE DATABASE - they are shown UNCHANGED.
    await expect(page.getByRole('alert').filter({ hasText: DUPLICATE_LICENCE })).toHaveCount(1);

    // THE DRAFT IS KEPT.
    await expect(form).toHaveCount(1);
    await expect(form.locator('input[name="full_name"]')).toHaveValue('E2E UI5 Driver Duplicate');
  });
});

// ---------------------------------------------------------------------------
// THE ROLES THAT ONLY READ
// ---------------------------------------------------------------------------

test.describe('the transporters of the roles that only read', () => {
  for (const role of ['finance', 'operations']) {
    test(`${role} has NO button of a write and sends NO write`, async ({ context, page }) => {
      const state = withUi5Rows(freshState());

      state.role = role;

      await installMock(context, state);
      await signIn(page);

      await page.getByRole('link', { name: 'Transporters' }).click();

      await expect(page).toHaveURL(/\/transporters$/);
      await expect(page.getByRole('button', { name: /^create transporter$/i })).toHaveCount(0);

      await openTransporter(page, TRANSPORTER_UI5_ONE);

      await expect(page.getByRole('button', { name: /^add truck$/i })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^add driver$/i })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^edit$/i })).toHaveCount(0);

      // THE BARRIER OF THE NOTHING - a write that is on its way has the time to
      // arrive before the log of the fake is read.
      await page.waitForTimeout(500);

      // THE READER DID READ - the list of the writes is empty because the
      // reader writes nothing and not because he never came to the screens.
      expect(
        businessReads(state).length,
        'the reader read neither the list nor the detail of the transporters',
      ).toBeGreaterThan(0);

      // NO WRITE EVER LEFT THE BROWSER - the log of the fake says so.
      expect(businessWrites(state)).toEqual([]);
    });
  }
});

// ---------------------------------------------------------------------------
// THE LIST OF THE GIT OF THE NEXT THIRTY DAYS
// ---------------------------------------------------------------------------

test.describe('the list of the GIT of the next thirty days', () => {
  test('is for operations ALONE - the office roles are sent to the list of the transporters', async ({
    context,
  }) => {
    for (const role of ['finance', 'administration', 'management']) {
      // A FRESH BROWSER FOR EVERY ROLE
      //   /login sends a reader that is ALREADY signed in to the landing of
      //   his role: a role that follows another role on the same page would
      //   never see the form of the sign in.  Every role of this loop gets its
      //   own context - and its own fake - and no role inherits the session of
      //   another role.
      const fresh = await context.browser()!.newContext({
        baseURL: test.info().project.use.baseURL,
      });

      try {
        const state = withUi5Rows(freshState());

        state.role = role;

        await installMock(fresh, state);

        const reader = await fresh.newPage();

        await signIn(reader);

        await reader.goto('/transporters/git-expiry');

        // THE ROLE IS SENT TO THE LIST OF THE TRANSPORTERS - and it reads NO
        // list of the GIT.
        await expect(reader).toHaveURL(/\/transporters$/);

        await reader.waitForTimeout(500);

        expect(gitListRequests(state)).toEqual([]);
      } finally {
        await fresh.close();
      }
    }
  });

  test('shows the window of the browser with the exact bounds', async ({ context, page }) => {
    const state = withUi5Rows(freshState());

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    // THE CLOCK OF THE BROWSER IS FIXED - the window is the window of this
    // instant and not of the machine.
    await page.clock.setFixedTime(new Date(THE_MOMENT));

    await page.goto('/transporters/git-expiry');

    await expect(page).toHaveURL(/\/transporters\/git-expiry$/);

    // THE BARRIER OF THE READ - the request is in the log of the fake.
    await expect.poll(() => gitListRequests(state).length).toBe(1);

    const request = requestsOf(state, 'transporter_vehicles').find((candidate) =>
      candidate.query.includes('git_expiry=gte.'),
    );

    expect(request?.query).toContain(`git_expiry=gte.${THE_FIRST_DAY}`);
    expect(request?.query).toContain(`git_expiry=lte.${THE_LAST_DAY}`);

    // THE ZONE OF THE WINDOW - the reader is told which day the window is.
    await expect(page.getByText(/Africa\/Johannesburg/).first()).toBeVisible();
  });

  test('holds today and the thirtieth day and NOT yesterday and NOT the thirty-first', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'operations';

    // THE ROWS OF THE WINDOW - yesterday, today, the thirtieth day, the
    // thirty-first day and a truck without an expiry.
    state.vehicles = [
      {
        id: 'aaaaaaaa-0000-4000-8000-000000000001',
        transporter_id: TRANSPORTER_UI5_ONE.id,
        registration: 'E2E UI5 YESTERDAY',
        git_policy_number: 'E2E-GIT-YESTERDAY',
        git_insurer: 'E2E UI5 Insurer',
        git_cover_limit_zar: '100000.00',
        git_expiry: '2026-12-03',
        git_contingent_expiry: null,
      },
      {
        id: 'aaaaaaaa-0000-4000-8000-000000000002',
        transporter_id: TRANSPORTER_UI5_ONE.id,
        registration: 'E2E UI5 TODAY',
        git_policy_number: 'E2E-GIT-TODAY',
        git_insurer: 'E2E UI5 Insurer',
        git_cover_limit_zar: '100000.00',
        git_expiry: '2026-12-04',
        git_contingent_expiry: null,
      },
      {
        id: 'aaaaaaaa-0000-4000-8000-000000000003',
        transporter_id: TRANSPORTER_UI5_ONE.id,
        registration: 'E2E UI5 THIRTieth',
        git_policy_number: 'E2E-GIT-THIRTieth',
        git_insurer: 'E2E UI5 Insurer',
        git_cover_limit_zar: '100000.00',
        git_expiry: '2027-01-03',
        git_contingent_expiry: null,
      },
      {
        id: 'aaaaaaaa-0000-4000-8000-000000000004',
        transporter_id: TRANSPORTER_UI5_ONE.id,
        registration: 'E2E UI5 THIRTYFIRST',
        git_policy_number: 'E2E-GIT-THIRTYFIRST',
        git_insurer: 'E2E UI5 Insurer',
        git_cover_limit_zar: '100000.00',
        git_expiry: '2027-01-04',
        git_contingent_expiry: null,
      },
      {
        id: 'aaaaaaaa-0000-4000-8000-000000000005',
        transporter_id: TRANSPORTER_UI5_ONE.id,
        registration: 'E2E UI5 WITHOUT',
        git_policy_number: 'E2E-GIT-WITHOUT',
        git_insurer: 'E2E UI5 Insurer',
        git_cover_limit_zar: '100000.00',
        git_expiry: null,
        git_contingent_expiry: null,
      },
    ];

    await installMock(context, state);
    await signIn(page);

    await page.clock.setFixedTime(new Date(THE_MOMENT));

    await page.goto('/transporters/git-expiry');

    await expect.poll(() => gitListRequests(state).length).toBe(1);

    const rows = await theRows(page);
    const text = rows.join(' | ');

    expect(text).toContain('E2E UI5 TODAY');
    expect(text).toContain('E2E UI5 THIRTieth');
    expect(text).not.toContain('E2E UI5 YESTERDAY');
    expect(text).not.toContain('E2E UI5 THIRTYFIRST');
    expect(text).not.toContain('E2E UI5 WITHOUT');
  });

  test('shows the transporter of every truck', async ({ context, page }) => {
    const state = withUi5Rows(freshState());

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await page.clock.setFixedTime(new Date(THE_MOMENT));

    await page.goto('/transporters/git-expiry');

    await expect.poll(() => gitListRequests(state).length).toBe(1);

    const rows = await theRows(page);

    expect(rows.join(' | ')).toContain('E2E UI5 Transporter Alpha');
  });

  test('says that no truck has GIT cover expiring in the next 30 days', async ({ context, page }) => {
    const state = withUi5Rows(freshState());

    state.role = 'operations';

    state.vehicles = [];

    await installMock(context, state);
    await signIn(page);

    await page.clock.setFixedTime(new Date(THE_MOMENT));

    await page.goto('/transporters/git-expiry');

    await expect.poll(() => gitListRequests(state).length).toBe(1);

    await expect(
      page.getByText('No truck has GIT cover expiring in the next 30 days.'),
    ).toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// THE WRITE OF UI-5
// ---------------------------------------------------------------------------

test.describe('the write of UI-5', () => {
  test('says exactly "No change was saved." when the write changed no row', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';
    state.patchChangesNoRow = true;

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const form = page.locator(FORM.transporterEdit);

    await form.locator('input[name="sage_code"]').fill('E2EUI5NOROW');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'transporters').length).toBe(1);

    await expect(page.getByRole('alert').filter({ hasText: NO_CHANGE })).toHaveCount(1);
  });

  test('sends ONE request when the reader submits the form twice', async ({ context, page }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await page.getByRole('link', { name: 'Transporters' }).click();
    await page.getByRole('button', { name: /^create transporter$/i }).click();

    const form = page.locator(FORM.transporterCreate);

    await form.locator('input[name="name"]').fill('E2E UI5 Transporter Twice');

    // THE WRITES ARE HELD - the answer of the first write does not take the
    // form away before the second submit: the form is still on the screen.
    const release = holdWrites(state);

    await form.getByRole('button', { name: /^save$/i }).click();

    // THE WRITE IS ON ITS WAY - the button is disabled, but the FORM is not.
    await expect.poll(() => insertCallsOf(state, 'transporters').length).toBe(1);

    // A SECOND SUBMIT OF THE FORM - the disabled button is no barrier for it.
    await form.evaluate((element) => {
      (element as HTMLFormElement).requestSubmit();
    });

    await page.waitForTimeout(500);

    release();

    // EXACTLY ONE WRITE WENT OUT.
    expect(insertCallsOf(state, 'transporters')).toHaveLength(1);
  });

  test('never retries a write that was refused', async ({ context, page }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';
    state.patchRefusal = 'the refusal of the server';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const form = page.locator(FORM.transporterEdit);

    await form.locator('input[name="sage_code"]').fill('E2EUI5REFUSED');

    const save = form.getByRole('button', { name: /^save$/i });

    await save.click();
    await save.click();

    await expect.poll(() => patchCallsOf(state, 'transporters').length).toBe(1);

    expect(patchCallsOf(state, 'transporters')).toHaveLength(1);
  });

  test('does NOT send the create again when the reader saves again WITHOUT typing', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';
    state.postRefusal = 'the refusal of the server';

    await installMock(context, state);
    await signIn(page);

    await page.getByRole('link', { name: 'Transporters' }).click();
    await page.getByRole('button', { name: /^create transporter$/i }).click();

    const form = page.locator(FORM.transporterCreate);

    await form.locator('input[name="name"]').fill('E2E UI5 Transporter Refused');

    const save = form.getByRole('button', { name: /^save$/i });

    await save.click();

    // THE WRITE WENT OUT AND WAS REFUSED - the words of the server are on the
    // screen and the form keeps the draft.
    await expect.poll(() => insertCallsOf(state, 'transporters').length).toBe(1);
    await expect(page.getByRole('alert').filter({ hasText: 'the refusal of the server' })).toHaveCount(
      1,
    );

    // THE READER SAVES AGAIN AND TYPES NOTHING - the form was not armed again,
    // so the write that went out is NOT sent a second time.
    await save.click();

    await page.waitForTimeout(500);

    expect(insertCallsOf(state, 'transporters')).toHaveLength(1);

    // THE FORM IS STILL THE FORM OF THE READER - he may type and save again.
    await expect(form).toHaveCount(1);
    await expect(form.locator('input[name="name"]')).toHaveValue('E2E UI5 Transporter Refused');
  });

  test('the edit of a transporter does NOT go out while the write of a truck is on its way', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    // TWO FORMS OF THE SCREEN ARE OPEN - the edit of the transporter and the
    // new truck.
    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const editForm = page.locator(FORM.transporterEdit);

    await expect(editForm).toHaveCount(1);
    await editForm.locator('input[name="sage_code"]').fill('E2EUI5SECOND');

    await page.getByRole('button', { name: /^add truck$/i }).click();

    const truckForm = page.locator(FORM.truckCreate);

    await expect(truckForm).toHaveCount(1);
    await truckForm.locator('input[name="registration"]').fill('E2E UI5 TRUCK Second');

    // THE FIRST WRITE IS ON ITS WAY.
    const release = holdWrites(state);

    await truckForm.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'transporter_vehicles').length).toBe(1);

    // THE SECOND FORM OF THE SCREEN - a write that is on its way owns the
    // screen and no other form may write.
    await editForm.getByRole('button', { name: /^save$/i }).click();

    await page.waitForTimeout(500);

    expect(patchCallsOf(state, 'transporters')).toEqual([]);

    release();
  });

  test('the truck does NOT go out while the write of the edit of the transporter is on its way', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const editForm = page.locator(FORM.transporterEdit);

    await expect(editForm).toHaveCount(1);
    await editForm.locator('input[name="sage_code"]').fill('E2EUI5SECOND');

    await page.getByRole('button', { name: /^add truck$/i }).click();

    const truckForm = page.locator(FORM.truckCreate);

    await expect(truckForm).toHaveCount(1);
    await truckForm.locator('input[name="registration"]').fill('E2E UI5 TRUCK Second');

    // THE FIRST WRITE IS ON ITS WAY.
    const release = holdWrites(state);

    await editForm.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'transporters').length).toBe(1);

    // THE SECOND FORM OF THE SCREEN.
    await truckForm.getByRole('button', { name: /^save$/i }).click();

    await page.waitForTimeout(500);

    expect(insertCallsOf(state, 'transporter_vehicles')).toEqual([]);

    release();
  });

  test('the driver does NOT go out while the write of the edit of the transporter is on its way', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const editForm = page.locator(FORM.transporterEdit);

    await expect(editForm).toHaveCount(1);
    await editForm.locator('input[name="sage_code"]').fill('E2EUI5SECOND');

    await page.getByRole('button', { name: /^add driver$/i }).click();

    const driverForm = page.locator(FORM.driverCreate);

    await expect(driverForm).toHaveCount(1);
    await driverForm.locator('input[name="full_name"]').fill('E2E UI5 Driver Second');

    // THE FIRST WRITE IS ON ITS WAY.
    const release = holdWrites(state);

    await editForm.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'transporters').length).toBe(1);

    // THE SECOND FORM OF THE SCREEN.
    await driverForm.getByRole('button', { name: /^save$/i }).click();

    await page.waitForTimeout(500);

    expect(insertCallsOf(state, 'transporter_drivers')).toEqual([]);

    release();
  });

  test('the form of a truck does NOT open while the create of a transporter is on its way', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await page.getByRole('link', { name: 'Transporters' }).click();
    await page.getByRole('button', { name: /^create transporter$/i }).click();

    const form = page.locator(FORM.transporterCreate);

    await form.locator('input[name="name"]').fill('E2E UI5 Transporter On Its Way');

    // THE WRITE IS ON ITS WAY.
    const release = holdWrites(state);

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'transporters').length).toBe(1);

    // THE READER SUBMITS THE FORM AGAIN - the form is still on the screen.
    await form.evaluate((element) => {
      (element as HTMLFormElement).requestSubmit();
    });

    await page.waitForTimeout(500);

    // THE WRITE THAT IS ON ITS WAY STILL OWNS THE SCREEN - the reader walks to
    // a transporter and no form of a truck opens beside it.
    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add truck$/i }).click();

    await page.waitForTimeout(500);

    await expect(page.locator(FORM.truckCreate)).toHaveCount(0);
    expect(insertCallsOf(state, 'transporter_vehicles')).toEqual([]);

    release();
  });
});

// ---------------------------------------------------------------------------
// THE DRAFTS OF THE READER
// ---------------------------------------------------------------------------

test.describe('the drafts of the reader of UI-5', () => {
  test('keeps the draft when the page is painted again', async ({ context, page }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add truck$/i }).click();

    const form = page.locator(FORM.truckCreate);

    await form.locator('input[name="registration"]').fill('E2E UI5 TRUCK Draft');

    // THE SAME READER AND THE SAME PAGE - the tab goes away and comes back.
    await switchTab(page);

    await expect(form).toHaveCount(1);
    await expect(form.locator('input[name="registration"]')).toHaveValue('E2E UI5 TRUCK Draft');
  });

  test('throws the draft away when the reader goes to another screen', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add truck$/i }).click();

    const form = page.locator(FORM.truckCreate);

    await form.locator('input[name="registration"]').fill('E2E UI5 TRUCK Draft');

    await page.getByRole('link', { name: 'Loads' }).click();

    await expect(page).toHaveURL(/\/loads$/);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await expect(page.locator(FORM.truckCreate)).toHaveCount(0);
  });

  test('throws the draft away when another user signs in', async ({ context, page }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await listenForSessions(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add driver$/i }).click();

    const form = page.locator(FORM.driverCreate);

    await form.locator('input[name="full_name"]').fill('E2E UI5 Driver Draft');

    // ANOTHER USER - the session of a browser belongs to its tabs.
    await otherTabSignsIn(context, page, USER_ID_TWO, USER_EMAIL_TWO);
    await waitForTheSessionOf(page, USER_ID_TWO);

    await expect(page.locator(FORM.driverCreate)).toHaveCount(0);
  });

  test('paints NOTHING when the answer of a write comes after the reader left', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';
    state.patchRefusal = 'the late refusal of the server';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const form = page.locator(FORM.transporterEdit);

    await form.locator('input[name="sage_code"]').fill('E2EUI5LATE');

    const release = holdWrites(state);

    await form.getByRole('button', { name: /^save$/i }).click();

    // THE READER LEAVES - the answer of the write is on its way.
    await page.getByRole('link', { name: 'Loads' }).click();

    await expect(page).toHaveURL(/\/loads$/);

    await waitForTheQuiet(page, () => patchCallsOf(state, 'transporters').length, async () => {
      release();
    });

    // NOTHING IS PAINTED - the refusal of the late answer is not on the screen.
    expect(await theAlerts(page)).toEqual([]);
  });

  test('moves NOTHING when the answer of the create comes after the reader came back', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await page.getByRole('link', { name: 'Transporters' }).click();
    await page.getByRole('button', { name: /^create transporter$/i }).click();

    const form = page.locator(FORM.transporterCreate);

    await form.locator('input[name="name"]').fill('E2E UI5 Transporter Late');

    const release = holdWrites(state);

    await form.getByRole('button', { name: /^save$/i }).click();

    // THE WRITE IS ON ITS WAY - the answer of the create is the one that opens
    // the transporter that the database made.
    await expect.poll(() => insertCallsOf(state, 'transporters').length).toBe(1);

    // THE READER LEAVES AND COMES BACK TO THE LIST - the form of the create
    // died with the page that he left.
    await page.getByRole('link', { name: 'Loads' }).click();

    await expect(page).toHaveURL(/\/loads$/);

    await page.getByRole('link', { name: 'Transporters' }).click();

    await expect(page).toHaveURL(/\/transporters$/);
    await expect(form).toHaveCount(0);

    await waitForTheQuiet(
      page,
      () => requestsOf(state, 'transporters').filter((request) => request.method === 'GET').length,
      async () => {
        release();
      },
    );

    // THE READER STAYS WHERE HE IS - the answer that comes late may not take
    // him to the transporter that the database made.
    expect(new URL(page.url()).pathname).toBe('/transporters');
    await expect(page.getByRole('heading', { name: 'Transporters', level: 1 })).toHaveCount(1);
    await expect(
      page.getByRole('heading', { name: 'Transporter', level: 1, exact: true }),
    ).toHaveCount(0);
    await expect(page.getByRole('row').filter({ hasText: 'E2EUI5A' })).toHaveCount(1);
  });
});

// ---------------------------------------------------------------------------
// THE REFUSALS OF THE FORMS OF UI-5
// ---------------------------------------------------------------------------

test.describe('the refusals of the forms of UI-5', () => {
  test('the name of a transporter may not be empty and NOTHING goes out', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await page.getByRole('link', { name: 'Transporters' }).click();
    await page.getByRole('button', { name: /^create transporter$/i }).click();

    const form = page.locator(FORM.transporterCreate);

    await form.locator('input[name="name"]').fill('   ');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: TRANSPORTER_NAME_REFUSAL })).toHaveCount(
      1,
    );

    expect(insertCallsOf(state, 'transporters')).toEqual([]);
  });

  test('the registration of a truck may not be empty and NOTHING goes out', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add truck$/i }).click();

    const form = page.locator(FORM.truckCreate);

    await form.locator('input[name="registration"]').fill('');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(
      page.getByRole('alert').filter({ hasText: TRUCK_REGISTRATION_REFUSAL }),
    ).toHaveCount(1);

    expect(insertCallsOf(state, 'transporter_vehicles')).toEqual([]);
  });

  test('the full name of a driver may not be empty and NOTHING goes out', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add driver$/i }).click();

    const form = page.locator(FORM.driverCreate);

    await form.locator('input[name="full_name"]').fill('  ');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: DRIVER_NAME_REFUSAL })).toHaveCount(1);

    expect(insertCallsOf(state, 'transporter_drivers')).toEqual([]);
  });

  test('the policy number needs a letter or a digit and NOTHING goes out', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add truck$/i }).click();

    const form = page.locator(FORM.truckCreate);

    await form.locator('input[name="registration"]').fill('E2E UI5 TRUCK POLICY');
    await form.locator('input[name="git_policy_number"]').fill('---');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: POLICY_NUMBER_REFUSAL })).toHaveCount(1);

    expect(insertCallsOf(state, 'transporter_vehicles')).toEqual([]);
  });

  test('a day that was typed in HALF is refused in the CONTINGENT expiry and NOTHING goes out', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add truck$/i }).click();

    const form = page.locator(FORM.truckCreate);

    await form.locator('input[name="registration"]').fill('E2E UI5 TRUCK HALF');

    // THE CONTRACT OF THE DAY IS THE ONE OF THE BROWSER - a day that is typed
    // in HALF is the BAD INPUT of the date control and ONLY the keyboard
    // makes the control say so: a day that is written into the control
    // (fill()) is never the bad input of the control, and a control that was
    // cleared on purpose is the very same empty control with NO bad input at
    // all.  A day that was written in half is therefore a day that the
    // browser has already thrown away.
    //
    //   THIS TEST IS THE SECOND DAY OF THE FORM - the CONTINGENT expiry of
    //   the truck.  The day of the truck itself is U5-PARTIAL-DATE, and the
    //   two tests prove that EVERY day of the form refuses a day that is
    //   partial.
    await partialDay(page, form.locator('input[name="git_contingent_expiry"]'), '2026-12-20');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);

    expect(insertCallsOf(state, 'transporter_vehicles')).toEqual([]);

    // THE SECOND SAVE - THE OTHER DAY OF THE TRUCK IS TOUCHED AND THE
    // REFUSAL STAYS
    //   The reader changes the OTHER day of the truck - the day of the GIT
    //   itself - and he saves again.  The refusal of the CONTINGENT expiry
    //   must stay: the flag of a day belongs to THAT day and the edit of
    //   another day never clears it.
    await form.locator('input[name="git_expiry"]').fill('2026-12-18');

    await saveAgainAndWait(page, state, form);

    expect(
      insertCallsOf(state, 'transporter_vehicles'),
      'the SECOND Save sent the truck with the empty day',
    ).toEqual([]);

    // THE REFUSAL IS STILL THE SAME ONE AND THE FORM IS STILL OPEN.
    await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);
    await expect(form).toBeVisible();

    // THE CONTROL OF THE CONTINUATION - the reader writes the CONTINGENT day
    // IN FULL.
    await form.locator('input[name="git_contingent_expiry"]').fill('2026-12-20');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'transporter_vehicles').length).toBe(1);

    const body = insertCallsOf(state, 'transporter_vehicles')[0].body as {
      git_expiry: unknown;
      git_contingent_expiry: unknown;
    };

    // BOTH DAYS WENT OUT AS THE READER WROTE THEM.
    expect(body.git_expiry).toBe('2026-12-18');
    expect(body.git_contingent_expiry).toBe('2026-12-20');
  });

  test('a date that was CLEARED ON PURPOSE goes out as a NULL', async ({ context, page }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add truck$/i }).click();

    const form = page.locator(FORM.truckCreate);

    await form.locator('input[name="registration"]').fill('E2E UI5 TRUCK CLEARED');
    await form.locator('input[name="git_expiry"]').fill('');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'transporter_vehicles').length).toBe(1);

    const inserts = insertCallsOf(state, 'transporter_vehicles');

    expect((inserts[0].body as { git_expiry: unknown }).git_expiry).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// THE TEXTS OF UI-5
// ---------------------------------------------------------------------------

test.describe('the texts of UI-5', () => {
  test('are shown LITERALLY and they are never an element', async ({ context, page }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    state.transporters = [
      ...state.transporters,
      {
        id: 'bbbbbbbb-0000-4000-8000-000000000001',
        name: XSS,
        sage_code: XSS,
        sage_name: XSS,
        registration_number: XSS,
        vat_number: XSS,
        address: XSS,
        status: 'draft',
      },
    ];

    await installMock(context, state);
    await signIn(page);

    await page.getByRole('link', { name: 'Transporters' }).click();

    await expect(page.getByText(XSS).first()).toBeVisible();

    const escaped = await page.locator('img[onerror]').count();

    expect(escaped).toBe(0);
    expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
  });

  test('the message of the server is shown LITERALLY and it is never an element', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';
    state.patchRefusal = XSS;

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const form = page.locator(FORM.transporterEdit);

    await form.locator('input[name="sage_code"]').fill('E2EUI5XSS');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'transporters').length).toBe(1);

    await expect(page.getByRole('alert').filter({ hasText: XSS })).toHaveCount(1);

    expect(await page.locator('img[onerror]').count()).toBe(0);
    expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// THE NO-DELETE OF UI-5
// ---------------------------------------------------------------------------

test.describe('the guard of the tables of UI-5', () => {
  test('sends NO delete of the transporters, of the trucks or of the drivers', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add truck$/i }).click();

    const form = page.locator(FORM.truckCreate);

    await form.locator('input[name="registration"]').fill('E2E UI5 TRUCK 99');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'transporter_vehicles').length).toBe(1);

    expect(requestsWithMethod(state, 'DELETE')).toEqual([]);
    expect(
      state.requests.filter((request) => request.method === 'DELETE').map((request) => request.table),
    ).toEqual([]);
  });

  test('holds a read that may be late and paints NOTHING', async ({ context, page }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    const release = holdTable(state, 'transporters');

    await page.getByRole('link', { name: 'Transporters' }).click();

    // THE READER LEAVES - the answer of the read is on its way.
    await page.getByRole('link', { name: 'Loads' }).click();

    await expect(page).toHaveURL(/\/loads$/);

    await waitForTheQuiet(page, () => state.heldReads, async () => {
      release();
    });

    await expect(page).toHaveURL(/\/loads$/);
  });
});

// ---------------------------------------------------------------------------
// THE FORMS OF UI-5 THAT ARE STILL ON THE SCREEN - U5-H1 .. U5-H6, U5-R1,
// U5-R2 AND THE CONTROL U5-OK.
//
// THE DEFECT (the 15q review of Tommy)
//   The session of a browser belongs to its tabs.  When another tab signs in
//   as ANOTHER user, the auth callback of this tab throws the forms of UI-5
//   away - but the page that is on the screen stays until the read of the next
//   user lands.  A save of the form that is still there then writes with the
//   token of the NEXT user:
//
//   H1/H2  the saves of the transporter create and of the transporter edit
//          check only `writing`: the stamp of the screen is taken AT THE SAVE,
//          after the switch, so `screenMoved` cannot see it and the write goes
//          out;
//   H3-H6  `truckForm` / `driverForm` were nulled by `clearUi5Forms`, and the
//          scopes of UI-5 are REUSABLE ('truck-create', 'truck-edit:<id>'):
//          a second Add truck / Add driver / Edit on the stale page puts the
//          very same scope back into the state and the stale form matches;
//   R1/R2  the reader walked to the Loads: the form of the page that was left
//          is still on the screen and it writes - and a stale EDIT whose state
//          was cleared is sent as an INSERT (a second row of the truck).
//
// THE PROOF
//   The read of the transporters is HELD, so the page of the reader that is
//   gone is the page that is on the screen; the save of that form must send
//   NOTHING - and never a write whose `sub` is the second user.
//
// THE RED OF THIS BLOCK
//   Every test of this block but the control U5-OK is RED at the head of the
//   branch: the write of the stale form goes out.  Each of them fails on the
//   assertion about the WRITE and never on a locator or on a timeout.
// ---------------------------------------------------------------------------

/**
 * The number of the requests of one method to one table of the fake - the
 * requests are in the log BEFORE the answer is held, so a held read is
 * counted here and not in the counters of the answers.
 *
 * @param state  the state of the fake
 * @param table  the table
 * @param method the method of the request
 * @returns the number of the requests
 */
function requestsToTheTable(state: MockState, table: string, method: string): number {
  return state.requests.filter(
    (request) => request.table === table && request.method === method,
  ).length;
}

/**
 * Waits for a write of the browser to a table of the fake and tells whether it
 * came.  A red run fails fast: the write of the defect arrives at once and the
 * answer of the fake is the barrier of the log that is read afterwards.
 *
 * @param page    the page of the browser
 * @param table   the table of the write
 * @param timeout how long the barrier waits for a write that must never come
 * @returns true when a POST or a PATCH of the table came
 */
function aWriteCameTo(page: Page, table: string, timeout = 4000): Promise<boolean> {
  return page
    .waitForResponse(
      (answer) =>
        answer.url().includes(`/rest/v1/${table}`) &&
        ['POST', 'PATCH'].includes(answer.request().method()),
      { timeout },
    )
    .then(
      () => true,
      () => false,
    );
}

/**
 * The writes of a table that carried the token of the SECOND user - a write
 * that belongs to the reader that is gone may never be sent under the session
 * of the next one.
 *
 * @param state the state of the fake
 * @param table the table of the writes
 * @returns the number of the writes of the second user
 */
function writesOfTheNextUser(state: MockState, table: string): number {
  const writes = [...insertCallsOf(state, table), ...patchCallsOf(state, table)];

  return writes.filter((write) => write.sub === USER_ID_TWO).length;
}

/**
 * Waits for the read of the transporters that the paint of a change asks for -
 * the test holds that read, so the page that was there stays on the screen.
 *
 * THE BARRIER OF THE STALE PAGE
 *   A test that clicks Save before the read of the paint is on its way proves
 *   nothing: the paint could still land and take the form away.  The barrier
 *   waits for the request of that read - from here on the answer cannot arrive
 *   before the release of the test.
 *
 * @param state       the state of the fake
 * @param readsBefore the number of the reads of the transporters before
 */
async function theHeldPaintCame(state: MockState, readsBefore: number): Promise<void> {
  await expect
    .poll(() => requestsToTheTable(state, 'transporters', 'GET'))
    .toBeGreaterThan(readsBefore);
}

/**
 * Another tab of the same browser signs in as the second user and this tab
 * hears of it - and the paint of the next user is on its way and HELD.
 *
 * @param context     the browser
 * @param page        the page of the reader that is gone
 * @param state       the state of the fake
 * @param readsBefore the number of the reads of the transporters before
 */
async function anotherUserSignsIn(
  context: BrowserContext,
  page: Page,
  state: MockState,
  readsBefore: number,
): Promise<void> {
  await otherTabSignsIn(context, page, USER_ID_TWO, USER_EMAIL_TWO);
  await waitForTheSessionOf(page, USER_ID_TWO);

  await theHeldPaintCame(state, readsBefore);
}

test.describe('U5-H1-H6, U5-R1, U5-R2 and U5-OK: the forms of UI-5 that are still on the screen', () => {
  test('U5-H1: the screen of the reader that is gone is BLANK and the stale CREATE form of a transporter sends NOTHING', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await page.getByRole('link', { name: 'Transporters' }).click();

    await expect(page).toHaveURL(/\/transporters$/);

    await listenForSessions(page);

    await page.getByRole('button', { name: /^create transporter$/i }).click();

    const form = page.locator(FORM.transporterCreate);

    await expect(form).toBeVisible();

    await form.locator('input[name="name"]').fill('E2E UI5 Transporter Of The Next User');

    // THE READ OF THE TRANSPORTERS IS HELD - the paint of the next user may
    // not land before the save of the stale form.
    const release = holdTable(state, 'transporters');

    try {
      const readsBefore = requestsToTheTable(state, 'transporters', 'GET');

      // ANOTHER USER - the session of a browser belongs to its tabs.
      await anotherUserSignsIn(context, page, state, readsBefore);

      // THE SCREEN OF THE READER THAT IS GONE IS BLANK - SF-E (DENNIS 15h).
      //   The form of the reader that is gone is NOT on the screen any more:
      //   the neutral page of the change of the reader is on the screen and
      //   the form of the reader that is gone went with it.  The reader that
      //   is here may not read the words of the reader that is gone and may
      //   not type into his form - the words that were on the screen were
      //   the words of a reader that is NOT there any more.
      await expect(form).toHaveCount(0);

      await expect(page.getByRole('status')).toHaveText('Loading your access...');

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'transporters');

      expect(await wrote, 'the stale form of the new transporter sent a write').toBe(false);
      expect(insertCallsOf(state, 'transporters')).toHaveLength(0);
      expect(patchCallsOf(state, 'transporters')).toHaveLength(0);
      expect(writesOfTheNextUser(state, 'transporters')).toBe(0);

      // THE "DATABASE" OF THE FAKE HAS NO ROW OF THE NEXT USER.
      expect(
        state.transporters.filter(
          (transporter) => transporter.name === 'E2E UI5 Transporter Of The Next User',
        ),
      ).toEqual([]);
    } finally {
      release();
    }
  });

  test('U5-H2: the screen of the reader that is gone is BLANK and the stale EDIT form of a transporter sends NOTHING', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await listenForSessions(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const form = page.locator(FORM.transporterEdit);

    await expect(form).toBeVisible();

    const release = holdTable(state, 'transporters');

    try {
      const readsBefore = requestsToTheTable(state, 'transporters', 'GET');

      await anotherUserSignsIn(context, page, state, readsBefore);

      // THE SCREEN OF THE READER THAT IS GONE IS BLANK - SF-E (DENNIS 15h).
      //   The form of the reader that is gone is NOT on the screen any more:
      //   the neutral page of the change of the reader is on the screen and
      //   the form of the reader that is gone went with it.  The reader that
      //   is here may not read the words of the reader that is gone and may
      //   not type into his form - the words that were on the screen were
      //   the words of a reader that is NOT there any more.
      await expect(form).toHaveCount(0);

      await expect(page.getByRole('status')).toHaveText('Loading your access...');

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'transporters');

      expect(await wrote, 'the stale form of the transporter sent a write').toBe(false);
      expect(patchCallsOf(state, 'transporters')).toHaveLength(0);
      expect(insertCallsOf(state, 'transporters')).toHaveLength(0);
      expect(writesOfTheNextUser(state, 'transporters')).toBe(0);

      // THE ROW OF THE TRANSPORTER IS THE ROW THAT IT WAS.
      const stored = state.transporters.find(
        (transporter) => transporter.id === TRANSPORTER_UI5_ONE.id,
      );

      expect(stored?.sage_code).toBe(TRANSPORTER_UI5_ONE.sage_code);
    } finally {
      release();
    }
  });

  test('U5-H3: the screen of the reader that is gone is BLANK and the stale CREATE form of a truck sends NOTHING', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await listenForSessions(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add truck$/i }).click();

    const form = page.locator(FORM.truckCreate);

    await expect(form).toBeVisible();

    await form.locator('input[name="registration"]').fill('E2E UI5 TRUCK Of The Next User');

    const release = holdTable(state, 'transporters');

    try {
      const readsBefore = requestsToTheTable(state, 'transporters', 'GET');

      await anotherUserSignsIn(context, page, state, readsBefore);

      // THE SCREEN OF THE READER THAT IS GONE IS BLANK - SF-E (DENNIS 15h).
      //   The form of the reader that is gone is NOT on the screen any more:
      //   the neutral page of the change of the reader is on the screen and
      //   the form of the reader that is gone went with it.  The reader that
      //   is here may not read the words of the reader that is gone and may
      //   not type into his form - the words that were on the screen were
      //   the words of a reader that is NOT there any more.
      await expect(form).toHaveCount(0);

      await expect(page.getByRole('status')).toHaveText('Loading your access...');

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'transporter_vehicles');

      expect(await wrote, 'the stale form of the new truck sent a write').toBe(false);
      expect(insertCallsOf(state, 'transporter_vehicles')).toHaveLength(0);
      expect(patchCallsOf(state, 'transporter_vehicles')).toHaveLength(0);
      expect(writesOfTheNextUser(state, 'transporter_vehicles')).toBe(0);

      // THE TRANSPORTER HAS NO TRUCK THAT THE NEXT USER MADE.
      expect(
        state.vehicles.filter(
          (vehicle) => vehicle.registration === 'E2E UI5 TRUCK Of The Next User',
        ),
      ).toEqual([]);
    } finally {
      release();
    }
  });

  test('U5-H4: the screen of the reader that is gone is BLANK and the stale EDIT form of a truck sends NOTHING', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await listenForSessions(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    const row = page.locator(`tr[data-id="${TRUCK_UI5_ONE.id}"]`);

    await row.getByRole('button', { name: /^edit$/i }).click();

    const form = page.locator(truckEditForm(TRUCK_UI5_ONE.id));

    await expect(form).toBeVisible();

    const release = holdTable(state, 'transporters');

    try {
      const readsBefore = requestsToTheTable(state, 'transporters', 'GET');

      await anotherUserSignsIn(context, page, state, readsBefore);

      // THE SCREEN OF THE READER THAT IS GONE IS BLANK - SF-E (DENNIS 15h).
      //   The form of the reader that is gone is NOT on the screen any more:
      //   the neutral page of the change of the reader is on the screen and
      //   the form of the reader that is gone went with it.  The reader that
      //   is here may not read the words of the reader that is gone and may
      //   not type into his form - the words that were on the screen were
      //   the words of a reader that is NOT there any more.
      await expect(form).toHaveCount(0);

      await expect(page.getByRole('status')).toHaveText('Loading your access...');

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'transporter_vehicles');

      expect(await wrote, 'the stale form of the truck sent a write').toBe(false);
      expect(patchCallsOf(state, 'transporter_vehicles')).toHaveLength(0);
      expect(insertCallsOf(state, 'transporter_vehicles')).toHaveLength(0);
      expect(writesOfTheNextUser(state, 'transporter_vehicles')).toBe(0);

      // THE ROW OF THE TRUCK IS THE ROW THAT IT WAS - and there is no second
      // row of the very same registration.
      const stored = state.vehicles.find((vehicle) => vehicle.id === TRUCK_UI5_ONE.id);

      expect(stored?.git_insurer).toBe(TRUCK_UI5_ONE.git_insurer);
      expect(
        state.vehicles.filter(
          (vehicle) => vehicle.registration === TRUCK_UI5_ONE.registration,
        ),
      ).toHaveLength(1);
    } finally {
      release();
    }
  });

  test('U5-H5: the screen of the reader that is gone is BLANK and the stale CREATE form of a driver sends NOTHING', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await listenForSessions(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add driver$/i }).click();

    const form = page.locator(FORM.driverCreate);

    await expect(form).toBeVisible();

    await form.locator('input[name="full_name"]').fill('E2E UI5 Driver Of The Next User');

    const release = holdTable(state, 'transporters');

    try {
      const readsBefore = requestsToTheTable(state, 'transporters', 'GET');

      await anotherUserSignsIn(context, page, state, readsBefore);

      // THE SCREEN OF THE READER THAT IS GONE IS BLANK - SF-E (DENNIS 15h).
      //   The form of the reader that is gone is NOT on the screen any more:
      //   the neutral page of the change of the reader is on the screen and
      //   the form of the reader that is gone went with it.  The reader that
      //   is here may not read the words of the reader that is gone and may
      //   not type into his form - the words that were on the screen were
      //   the words of a reader that is NOT there any more.
      await expect(form).toHaveCount(0);

      await expect(page.getByRole('status')).toHaveText('Loading your access...');

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'transporter_drivers');

      expect(await wrote, 'the stale form of the new driver sent a write').toBe(false);
      expect(insertCallsOf(state, 'transporter_drivers')).toHaveLength(0);
      expect(patchCallsOf(state, 'transporter_drivers')).toHaveLength(0);
      expect(writesOfTheNextUser(state, 'transporter_drivers')).toBe(0);

      // THE TRANSPORTER HAS NO DRIVER THAT THE NEXT USER MADE.
      expect(
        state.drivers.filter((driver) => driver.full_name === 'E2E UI5 Driver Of The Next User'),
      ).toEqual([]);
    } finally {
      release();
    }
  });

  test('U5-H6: the screen of the reader that is gone is BLANK and the stale EDIT form of a driver sends NOTHING', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await listenForSessions(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    const row = page.locator(`tr[data-id="${DRIVER_UI5_ONE.id}"]`);

    await row.getByRole('button', { name: /^edit$/i }).click();

    const form = page.locator(driverEditForm(DRIVER_UI5_ONE.id));

    await expect(form).toBeVisible();

    const release = holdTable(state, 'transporters');

    try {
      const readsBefore = requestsToTheTable(state, 'transporters', 'GET');

      await anotherUserSignsIn(context, page, state, readsBefore);

      // THE SCREEN OF THE READER THAT IS GONE IS BLANK - SF-E (DENNIS 15h).
      //   The form of the reader that is gone is NOT on the screen any more:
      //   the neutral page of the change of the reader is on the screen and
      //   the form of the reader that is gone went with it.  The reader that
      //   is here may not read the words of the reader that is gone and may
      //   not type into his form - the words that were on the screen were
      //   the words of a reader that is NOT there any more.
      await expect(form).toHaveCount(0);

      await expect(page.getByRole('status')).toHaveText('Loading your access...');

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'transporter_drivers');

      expect(await wrote, 'the stale form of the driver sent a write').toBe(false);
      expect(patchCallsOf(state, 'transporter_drivers')).toHaveLength(0);
      expect(insertCallsOf(state, 'transporter_drivers')).toHaveLength(0);
      expect(writesOfTheNextUser(state, 'transporter_drivers')).toBe(0);

      // THE ROW OF THE DRIVER IS THE ROW THAT IT WAS - and there is no second
      // row of the very same licence number.
      const stored = state.drivers.find((driver) => driver.id === DRIVER_UI5_ONE.id);

      expect(stored?.phone).toBe(DRIVER_UI5_ONE.phone);
      expect(
        state.drivers.filter((driver) => driver.licence_number === DRIVER_UI5_ONE.licence_number),
      ).toHaveLength(1);
    } finally {
      release();
    }
  });

  test('U5-R1: the stale EDIT form of a truck sends NOTHING after the reader walked to the Loads', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    const row = page.locator(`tr[data-id="${TRUCK_UI5_ONE.id}"]`);

    await row.getByRole('button', { name: /^edit$/i }).click();

    const form = page.locator(truckEditForm(TRUCK_UI5_ONE.id));

    await expect(form).toBeVisible();

    // THE WALK TO THE LOADS - the read of the loads is held, so the page of
    // the transporter is still on the screen after the walk.
    const release = holdTable(state, 'loads');

    try {
      await page.getByRole('link', { name: 'Loads' }).click();

      await expect(page).toHaveURL(/\/loads$/);
      await expect(form).toBeVisible();

      // THE TYPING COMES AFTER THE WALK - the listener of the stale form puts
      // its own touched set back, so the body of the write is not empty.
      await form.locator('input[name="git_insurer"]').fill('E2E UI5 Insurer After The Walk');

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'transporter_vehicles');

      await form.getByRole('button', { name: /^save$/i }).click();

      expect(await wrote, 'the stale form of the truck sent a write').toBe(false);
      expect(insertCallsOf(state, 'transporter_vehicles')).toHaveLength(0);
      expect(patchCallsOf(state, 'transporter_vehicles')).toHaveLength(0);
      expect(writesOfTheNextUser(state, 'transporter_vehicles')).toBe(0);

      // THE STALE EDIT IS NOT AN INSERT - there is ONE row of the truck and it
      // is the row that it was.
      const stored = state.vehicles.find((vehicle) => vehicle.id === TRUCK_UI5_ONE.id);

      expect(stored?.git_insurer).toBe(TRUCK_UI5_ONE.git_insurer);
      expect(
        state.vehicles.filter(
          (vehicle) => vehicle.registration === TRUCK_UI5_ONE.registration,
        ),
      ).toHaveLength(1);
    } finally {
      release();
    }
  });

  test('U5-R2: the stale CREATE form of a transporter sends NOTHING after the reader walked to the Loads', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await page.getByRole('link', { name: 'Transporters' }).click();

    await expect(page).toHaveURL(/\/transporters$/);

    await page.getByRole('button', { name: /^create transporter$/i }).click();

    const form = page.locator(FORM.transporterCreate);

    await expect(form).toBeVisible();

    await form.locator('input[name="name"]').fill('E2E UI5 Transporter Stale');

    // THE WALK TO THE LOADS - the read of the loads is held, so the list of
    // the transporters is still on the screen after the walk.
    const release = holdTable(state, 'loads');

    try {
      await page.getByRole('link', { name: 'Loads' }).click();

      await expect(page).toHaveURL(/\/loads$/);
      await expect(form).toBeVisible();

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'transporters');

      await form.getByRole('button', { name: /^save$/i }).click();

      expect(await wrote, 'the stale form of the new transporter sent a write').toBe(false);
      expect(insertCallsOf(state, 'transporters')).toHaveLength(0);
      expect(patchCallsOf(state, 'transporters')).toHaveLength(0);
      expect(writesOfTheNextUser(state, 'transporters')).toBe(0);

      // THE "DATABASE" OF THE FAKE HAS NO ROW OF THE FORM THAT WAS LEFT.
      expect(
        state.transporters.filter(
          (transporter) => transporter.name === 'E2E UI5 Transporter Stale',
        ),
      ).toEqual([]);
    } finally {
      release();
    }
  });

  test('U5-OK: the form that the NEXT user opens himself writes exactly ONCE', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await page.getByRole('link', { name: 'Transporters' }).click();

    await expect(page).toHaveURL(/\/transporters$/);

    await listenForSessions(page);

    const release = holdTable(state, 'transporters');

    try {
      const readsBefore = requestsToTheTable(state, 'transporters', 'GET');

      await anotherUserSignsIn(context, page, state, readsBefore);

      // THE HELD READ IS RELEASED - the paint of the next user lands and the
      // screen is the screen of the NEXT user.
      //
      //   THE MARK IS ON THE PAGE AND NOT ON A BUTTON OF IT - the screen of
      //   the reader that is gone is BLANK (SF-E, Dennis 15h) and the button
      //   of the next reader is not on the screen yet: the mark is put on the
      //   page itself, and the paint of the next reader replaces it.
      await waitForThePaint(
        page,
        page.locator('main').first(),
        async () => {
          release();
        },
      );

      await expect(page).toHaveURL(/\/transporters$/);

      // THE FORM OF THE NEXT USER - he opens it himself and he saves it.
      await page.getByRole('button', { name: /^create transporter$/i }).click();

      const form = page.locator(FORM.transporterCreate);

      await expect(form).toBeVisible();

      await form.locator('input[name="name"]').fill('E2E UI5 Transporter Of The Next User');

      await form.getByRole('button', { name: /^save$/i }).click();

      await expect.poll(() => insertCallsOf(state, 'transporters').length).toBe(1);

      // EXACTLY ONE WRITE - the fix may never block the form of the next user.
      const inserts = insertCallsOf(state, 'transporters');

      expect(inserts).toHaveLength(1);
      expect(patchCallsOf(state, 'transporters')).toHaveLength(0);
      expect((inserts[0].body as { name: string }).name).toBe(
        'E2E UI5 Transporter Of The Next User',
      );
      expect(inserts[0].sub).toBe(USER_ID_TWO);
    } finally {
      release();
    }
  });
});

// ---------------------------------------------------------------------------
// THE SHOULD-FIXES OF DENNIS ON PR #16 THAT BELONG TO UI-5
// (the comments 7401744921 and 7401748599)
//
// F10 / F11 - THE TYPING THAT COMES WHILE A WRITE IS IN FLIGHT
//   The four save handlers of UI-5 do not disable the inputs of the form
//   that was submitted.  When the answer of the server comes the form closes
//   and its draft is thrown away: what the reader typed AFTER the click of
//   Save is lost and NOTHING says so.  The row of the database is the row
//   that was submitted - the data is not wrong - but the reader is left
//   without a word.
//
//   THE PRIMARY DESIGN OF THE FIX (the design these tests ask for)
//     The inputs of the submitted form are DISABLED while its write is in
//     flight: the later typing cannot happen at all.  The tests of U5-F10
//     assert that first, with `expect(input).toBeDisabled()` while the write
//     is held.
//   THE OTHER DESIGN
//     The form stays open and a message says that the later typing was not
//     saved.  The last assertion of every test of U5-F10 accepts that design
//     as well - the reader may never be left without a word.
//
// F8 - THE SILENT NO-OP OF A SAVE DURING A HELD READ
//   An opener (handleTruckAdd, handleDriverAdd, handleTruckEdit ...) moves
//   the token of the open forms BEFORE its paint lands.  While the read of
//   the repaint is held the DOM still shows the OLD form with the OLD token
//   and Save on it returns without a write AND without a message: the reader
//   is told nothing at all.  The tests of U5-F8 keep the 0 writes and ask
//   for the words.
//
// U5-S1 / U5-S2 - THE SAME-PAGE SWITCH OF A FORM (the mutant T4 of Tommy)
//   The six open bumps of the token were killed by no test: every stale test
//   of this file passes through clearUi5Forms - the bump of the reset.  The
//   two tests of U5-S prove the bump of the OPEN itself: the form that is
//   still on the screen after a second open of the SAME page sends NOTHING.
// ---------------------------------------------------------------------------

/**
 * The words of the messages that a form shows to its reader.
 *
 * THE WORDS ARE NOT FIXED
 *   A test may not ask for the wording of a message that does not exist yet:
 *   it asks for a message that is THERE and that is not empty.  An alert of
 *   the interface (`role="alert"`, the alertBox of src/views/loads.ts) and a
 *   `[data-message]` are both a message.
 *
 * @param form the form
 * @returns the words of every message of the form - empty when it says nothing
 */
async function theWordsOfTheMessagesOf(form: Locator): Promise<string[]> {
  if ((await form.count()) === 0) return [];

  const messages = form.locator('[role="alert"], [data-message]');

  return (await messages.allTextContents())
    .map((text) => text.trim())
    .filter((text) => text !== '');
}

/**
 * Whether the reader was told that the typing that came after the Save was
 * not saved.
 *
 * @param disabledWhileHeld whether the input was disabled while the write was in flight
 * @param form              the form that was submitted
 * @returns true when the reader is not left without a word
 */
async function theReaderWasToldOfTheLaterTyping(
  disabledWhileHeld: boolean,
  form: Locator,
): Promise<boolean> {
  // THE PRIMARY DESIGN - the later typing could not happen at all.
  if (disabledWhileHeld) return true;

  // THE OTHER DESIGN - the form says that the later typing was not saved.
  return (await theWordsOfTheMessagesOf(form)).length > 0;
}

test.describe('U5-F10: the typing that comes while a write of UI-5 is in flight', () => {
  test('U5-F10a: the EDIT of a transporter - the reader is not left without a word', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const form = page.locator(FORM.transporterEdit);
    const input = form.locator('input[name="name"]');

    await expect(form).toBeVisible();

    // THE VALUE A - the value of the click of Save.
    const typedInFlight = 'E2E UI5 Transporter Typed In Flight';
    const typedAfterSave = 'E2E UI5 Transporter Typed After The Save';

    await input.fill(typedInFlight);

    // THE WRITE IS HELD - the answer of the server is not there yet.
    const release = holdWrites(state);

    let disabledWhileHeld = false;

    try {
      await form.getByRole('button', { name: /^save$/i }).click();

      // THE BARRIER OF THE WRITE - the request is in the log of the fake.
      await expect.poll(() => patchCallsOf(state, 'transporters').length).toBe(1);

      // THE PRIMARY DESIGN OF THE FIX - the inputs of the form that was
      // submitted are disabled while its write is in flight, so the typing
      // that comes after Save cannot happen.  RED today: the input is
      // enabled and the typing is lost without a word.
      await expect
        .soft(
          input,
          'the input of the submitted form stayed ENABLED while its write was in flight',
        )
        .toBeDisabled();

      disabledWhileHeld = await input.isDisabled();

      // THE VALUE B - the typing that comes while the write is on its way.
      // It can only be typed when the input is not disabled.
      if (!disabledWhileHeld) await input.fill(typedAfterSave);
    } finally {
      try {
        await waitForTheQuiet(
          page,
          () => state.requests.length,
          async () => {
            release();
          },
        );
      } finally {
        release();
      }
    }

    // EXACTLY ONE WRITE - and it carries the value A, the value of the Save.
    const patches = patchCallsOf(state, 'transporters');

    expect(patches).toHaveLength(1);
    expect(patches[0].body).toEqual({ name: typedInFlight });
    expect(insertCallsOf(state, 'transporters')).toHaveLength(0);

    // THE ROW OF THE FAKE IS THE ROW OF A - the value B never reached it.
    const stored = state.transporters.find(
      (transporter) => transporter.id === TRANSPORTER_UI5_ONE.id,
    );

    expect(stored?.name).toBe(typedInFlight);
    expect(state.transporters.filter((transporter) => transporter.name === typedAfterSave)).toEqual(
      [],
    );

    // THE READER IS NOT LEFT WITHOUT A WORD.
    expect(
      await theReaderWasToldOfTheLaterTyping(disabledWhileHeld, form),
      'the reader typed after Save while the write was in flight and NOTHING told him that the typing was not saved',
    ).toBe(true);
  });

  test('U5-F10b: the CREATE of a truck - the reader is not left without a word', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add truck$/i }).click();

    const form = page.locator(FORM.truckCreate);
    const input = form.locator('input[name="registration"]');

    await expect(form).toBeVisible();

    const typedInFlight = 'E2E UI5 TRUCK Typed In Flight';
    const typedAfterSave = 'E2E UI5 TRUCK Typed After The Save';

    await input.fill(typedInFlight);

    const release = holdWrites(state);

    let disabledWhileHeld = false;

    try {
      await form.getByRole('button', { name: /^save$/i }).click();

      await expect.poll(() => insertCallsOf(state, 'transporter_vehicles').length).toBe(1);

      await expect
        .soft(
          input,
          'the input of the submitted form stayed ENABLED while its write was in flight',
        )
        .toBeDisabled();

      disabledWhileHeld = await input.isDisabled();

      if (!disabledWhileHeld) await input.fill(typedAfterSave);
    } finally {
      try {
        await waitForTheQuiet(
          page,
          () => state.requests.length,
          async () => {
            release();
          },
        );
      } finally {
        release();
      }
    }

    // EXACTLY ONE WRITE - and it carries the value A.
    const inserts = insertCallsOf(state, 'transporter_vehicles');

    expect(inserts).toHaveLength(1);
    expect((inserts[0].body as { registration: string }).registration).toBe(typedInFlight);
    expect(patchCallsOf(state, 'transporter_vehicles')).toHaveLength(0);

    // THE ROW OF THE FAKE IS THE ROW OF A - the value B never reached it.
    const stored = state.vehicles.filter((vehicle) => vehicle.registration === typedInFlight);

    expect(stored).toHaveLength(1);
    expect(stored[0].transporter_id).toBe(TRANSPORTER_UI5_ONE.id);
    expect(state.vehicles.filter((vehicle) => vehicle.registration === typedAfterSave)).toEqual([]);

    // THE READER IS NOT LEFT WITHOUT A WORD.
    expect(
      await theReaderWasToldOfTheLaterTyping(disabledWhileHeld, form),
      'the reader typed after Save while the write was in flight and NOTHING told him that the typing was not saved',
    ).toBe(true);
  });

  test('U5-F10c: the CREATE of a driver - the reader is not left without a word', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add driver$/i }).click();

    const form = page.locator(FORM.driverCreate);
    const input = form.locator('input[name="full_name"]');

    await expect(form).toBeVisible();

    const typedInFlight = 'E2E UI5 Driver Typed In Flight';
    const typedAfterSave = 'E2E UI5 Driver Typed After The Save';

    await input.fill(typedInFlight);

    const release = holdWrites(state);

    let disabledWhileHeld = false;

    try {
      await form.getByRole('button', { name: /^save$/i }).click();

      await expect.poll(() => insertCallsOf(state, 'transporter_drivers').length).toBe(1);

      await expect
        .soft(
          input,
          'the input of the submitted form stayed ENABLED while its write was in flight',
        )
        .toBeDisabled();

      disabledWhileHeld = await input.isDisabled();

      if (!disabledWhileHeld) await input.fill(typedAfterSave);
    } finally {
      try {
        await waitForTheQuiet(
          page,
          () => state.requests.length,
          async () => {
            release();
          },
        );
      } finally {
        release();
      }
    }

    // EXACTLY ONE WRITE - and it carries the value A.
    const inserts = insertCallsOf(state, 'transporter_drivers');

    expect(inserts).toHaveLength(1);
    expect((inserts[0].body as { full_name: string }).full_name).toBe(typedInFlight);
    expect(patchCallsOf(state, 'transporter_drivers')).toHaveLength(0);

    // THE ROW OF THE FAKE IS THE ROW OF A - the value B never reached it.
    const stored = state.drivers.filter((driver) => driver.full_name === typedInFlight);

    expect(stored).toHaveLength(1);
    expect(stored[0].transporter_id).toBe(TRANSPORTER_UI5_ONE.id);
    expect(state.drivers.filter((driver) => driver.full_name === typedAfterSave)).toEqual([]);

    // THE READER IS NOT LEFT WITHOUT A WORD.
    expect(
      await theReaderWasToldOfTheLaterTyping(disabledWhileHeld, form),
      'the reader typed after Save while the write was in flight and NOTHING told him that the typing was not saved',
    ).toBe(true);
  });

  test('U5-F10d: the CREATE of a transporter - the reader is not left without a word', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await page.getByRole('link', { name: 'Transporters' }).click();

    await expect(page).toHaveURL(/\/transporters$/);

    await page.getByRole('button', { name: /^create transporter$/i }).click();

    const form = page.locator(FORM.transporterCreate);
    const input = form.locator('input[name="name"]');

    await expect(form).toBeVisible();

    const typedInFlight = 'E2E UI5 Transporter Created In Flight';
    const typedAfterSave = 'E2E UI5 Transporter Created After The Save';

    await input.fill(typedInFlight);

    const release = holdWrites(state);

    let disabledWhileHeld = false;

    try {
      await form.getByRole('button', { name: /^save$/i }).click();

      await expect.poll(() => insertCallsOf(state, 'transporters').length).toBe(1);

      await expect
        .soft(
          input,
          'the input of the submitted form stayed ENABLED while its write was in flight',
        )
        .toBeDisabled();

      disabledWhileHeld = await input.isDisabled();

      if (!disabledWhileHeld) await input.fill(typedAfterSave);
    } finally {
      try {
        await waitForTheQuiet(
          page,
          () => state.requests.length,
          async () => {
            release();
          },
        );
      } finally {
        release();
      }
    }

    // EXACTLY ONE WRITE - and it carries the value A.
    const inserts = insertCallsOf(state, 'transporters');

    expect(inserts).toHaveLength(1);
    expect((inserts[0].body as { name: string }).name).toBe(typedInFlight);
    expect(patchCallsOf(state, 'transporters')).toHaveLength(0);

    // THE ROW OF THE FAKE IS THE ROW OF A - the value B never reached it.
    expect(state.transporters.filter((transporter) => transporter.name === typedInFlight)).toHaveLength(
      1,
    );
    expect(state.transporters.filter((transporter) => transporter.name === typedAfterSave)).toEqual(
      [],
    );

    // THE READER IS NOT LEFT WITHOUT A WORD.
    expect(
      await theReaderWasToldOfTheLaterTyping(disabledWhileHeld, form),
      'the reader typed after Save while the write was in flight and NOTHING told him that the typing was not saved',
    ).toBe(true);
  });
});

test.describe('U5-F8: the save of a form that a later open made stale is NOT a silent no-op', () => {
  test('U5-F8a: the EDIT of a transporter that a later Add truck made stale says that NOTHING was saved', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const form = page.locator(FORM.transporterEdit);

    await expect(form).toBeVisible();

    await form.locator('input[name="name"]').fill('E2E UI5 Transporter Of The Silent Save');

    // THE READ OF THE TRANSPORTERS IS HELD - the paint of the Add truck may
    // not land before the save of the form that is still on the screen.
    const release = holdTable(state, 'transporters');

    try {
      const readsBefore = requestsToTheTable(state, 'transporters', 'GET');

      // THE SECOND OPEN - the token of the open forms moves on and the paint
      // of it is held: the form of the screen is a form that is over.
      await page.getByRole('button', { name: /^add truck$/i }).click();

      await theHeldPaintCame(state, readsBefore);
      await expect(form).toBeVisible();

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'transporters');

      await form.getByRole('button', { name: /^save$/i }).click();

      expect(await wrote, 'the stale form of the transporter sent a write').toBe(false);
      expect(patchCallsOf(state, 'transporters')).toHaveLength(0);
      expect(insertCallsOf(state, 'transporters')).toHaveLength(0);
      expect(insertCallsOf(state, 'transporter_vehicles')).toHaveLength(0);

      // THE ROW OF THE FAKE IS THE ROW THAT IT WAS.
      expect(
        state.transporters.find((transporter) => transporter.id === TRANSPORTER_UI5_ONE.id)?.name,
      ).toBe(TRANSPORTER_UI5_ONE.name);

      // AND THE READER IS TOLD THAT NOTHING WAS SAVED.  RED today: the save
      // of the stale form is a no-op and the form says nothing at all.
      const messages = form.locator('[role="alert"], [data-message]');

      await expect
        .soft(
          messages,
          'the save of the stale form was refused in SILENCE - no alert and no [data-message] in the form',
        )
        .toHaveCount(1);

      expect(
        (await theWordsOfTheMessagesOf(form)).length,
        'the save of the stale form said NOTHING to the reader',
      ).toBeGreaterThan(0);
    } finally {
      release();
    }
  });

  test('U5-F8b: the CREATE of a truck that a later Add driver made stale says that NOTHING was saved', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add truck$/i }).click();

    const form = page.locator(FORM.truckCreate);

    await expect(form).toBeVisible();

    await form.locator('input[name="registration"]').fill('E2E UI5 TRUCK Of The Silent Save');

    const release = holdTable(state, 'transporters');

    try {
      const readsBefore = requestsToTheTable(state, 'transporters', 'GET');

      // THE SECOND OPEN - the Add driver of the SAME page.
      await page.getByRole('button', { name: /^add driver$/i }).click();

      await theHeldPaintCame(state, readsBefore);
      await expect(form).toBeVisible();

      const wrote = aWriteCameTo(page, 'transporter_vehicles');

      await form.getByRole('button', { name: /^save$/i }).click();

      expect(await wrote, 'the stale form of the truck sent a write').toBe(false);
      expect(insertCallsOf(state, 'transporter_vehicles')).toHaveLength(0);
      expect(patchCallsOf(state, 'transporter_vehicles')).toHaveLength(0);
      expect(insertCallsOf(state, 'transporter_drivers')).toHaveLength(0);

      // THE TRANSPORTER HAS NO TRUCK OF THE SILENT SAVE.
      expect(
        state.vehicles.filter(
          (vehicle) => vehicle.registration === 'E2E UI5 TRUCK Of The Silent Save',
        ),
      ).toEqual([]);

      // AND THE READER IS TOLD THAT NOTHING WAS SAVED.  RED today.
      const messages = form.locator('[role="alert"], [data-message]');

      await expect
        .soft(
          messages,
          'the save of the stale form was refused in SILENCE - no alert and no [data-message] in the form',
        )
        .toHaveCount(1);

      expect(
        (await theWordsOfTheMessagesOf(form)).length,
        'the save of the stale form said NOTHING to the reader',
      ).toBeGreaterThan(0);
    } finally {
      release();
    }
  });
});

test.describe('U5-S1 and U5-S2: the form of the SAME page that a later open of that page made stale', () => {
  test('U5-S1: the CREATE form of a truck sends NOTHING after the Edit of a truck of the same page', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    // THE FORM OF THE CREATE OF A TRUCK IS PAINTED.
    await page.getByRole('button', { name: /^add truck$/i }).click();

    const form = page.locator(FORM.truckCreate);

    await expect(form).toBeVisible();

    // THE READ OF THE TRANSPORTERS IS HELD - the paint of the Edit may not
    // land before the save of the form that is still on the screen.
    const release = holdTable(state, 'transporters');

    try {
      const readsBefore = requestsToTheTable(state, 'transporters', 'GET');

      // THE SECOND OPEN OF THE SAME PAGE - handleTruckEdit moves the token on
      // and the paint of it is held: the DOM still shows the CREATE form.
      const row = page.locator(`tr[data-id="${TRUCK_UI5_ONE.id}"]`);

      await row.getByRole('button', { name: /^edit$/i }).click();

      await theHeldPaintCame(state, readsBefore);
      await expect(form).toBeVisible();

      // THE TYPING COMES AFTER THE SECOND OPEN - the form that is still on
      // the screen belongs to the open that is over, and what is typed in it
      // now is a real change of the truck of the row that was clicked: an
      // open that did not move the token on would send it as a PATCH of that
      // truck.
      await form.locator('input[name="registration"]').fill('E2E UI5 TRUCK Of The Same Page');

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'transporter_vehicles');

      await form.getByRole('button', { name: /^save$/i }).click();

      expect(await wrote, 'the stale CREATE form of the truck sent a write').toBe(false);
      expect(insertCallsOf(state, 'transporter_vehicles')).toHaveLength(0);
      expect(patchCallsOf(state, 'transporter_vehicles')).toHaveLength(0);

      // THE TRANSPORTER HAS NO TRUCK OF THE SAME PAGE AND THE TRUCK THAT WAS
      // THERE IS THE TRUCK THAT IT WAS.
      expect(
        state.vehicles.filter((vehicle) => vehicle.registration === 'E2E UI5 TRUCK Of The Same Page'),
      ).toEqual([]);
      expect(state.vehicles.find((vehicle) => vehicle.id === TRUCK_UI5_ONE.id)?.registration).toBe(
        TRUCK_UI5_ONE.registration,
      );
    } finally {
      release();
    }
  });

  test('U5-S2: the CREATE form of a driver sends NOTHING after the Edit of a driver of the same page', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add driver$/i }).click();

    const form = page.locator(FORM.driverCreate);

    await expect(form).toBeVisible();

    const release = holdTable(state, 'transporters');

    try {
      const readsBefore = requestsToTheTable(state, 'transporters', 'GET');

      // THE SECOND OPEN OF THE SAME PAGE - handleDriverEdit moves the token on.
      const row = page.locator(`tr[data-id="${DRIVER_UI5_ONE.id}"]`);

      await row.getByRole('button', { name: /^edit$/i }).click();

      await theHeldPaintCame(state, readsBefore);
      await expect(form).toBeVisible();

      // THE TYPING COMES AFTER THE SECOND OPEN - an open that did not move
      // the token on would send it as a PATCH of the driver of the row.
      await form.locator('input[name="full_name"]').fill('E2E UI5 Driver Of The Same Page');

      const wrote = aWriteCameTo(page, 'transporter_drivers');

      await form.getByRole('button', { name: /^save$/i }).click();

      expect(await wrote, 'the stale CREATE form of the driver sent a write').toBe(false);
      expect(insertCallsOf(state, 'transporter_drivers')).toHaveLength(0);
      expect(patchCallsOf(state, 'transporter_drivers')).toHaveLength(0);

      // THE TRANSPORTER HAS NO DRIVER OF THE SAME PAGE AND THE DRIVER THAT WAS
      // THERE IS THE DRIVER THAT HE WAS.
      expect(
        state.drivers.filter((driver) => driver.full_name === 'E2E UI5 Driver Of The Same Page'),
      ).toEqual([]);
      expect(state.drivers.find((driver) => driver.id === DRIVER_UI5_ONE.id)?.full_name).toBe(
        DRIVER_UI5_ONE.full_name,
      );
    } finally {
      release();
    }
  });
});

// ---------------------------------------------------------------------------
// U5-D1 .. U5-D6 - THE ROLE OF THE SAME READER GOES DOWN WHILE A FORM OF UI-5
// IS OPEN (the should-fix of Dennis).
//
// THE DEFECT
//   The auth callback of src/main.ts clears the forms of UI-4b and of UI-5 on
//   a SIGNED_OUT, on a PASSWORD_RECOVERY and on a session of ANOTHER user -
//   and on nothing else.  A role that goes DOWN under the very same user
//   (administration becomes finance or operations while the reader is at
//   work) is not one of them:
//     * a refresh of the token of the SAME user is not a change of the reader,
//       so clearUi5Forms is not called and ui5OpenToken does not move;
//     * the row of app_users IS read again (profileLoaded = false) and the new
//       role is stored - but nothing clears the form that is open;
//     * no save handler of UI-5 asks the role whether it may write.
//   The buttons of the new role are gone from the screen and the form of the
//   old role is still there: the reader may still send a write.
//
// THE RLS STILL HOLDS
//   The fake refuses a write of finance or of operations with the refusal of
//   the RLS, so the database is not wrong: what these tests ask for is that
//   the write is not SENT at all - a should-fix and not a must-fix.
//
// THE TRIGGER - NO SIGN OUT AND NO OTHER USER
//   The row of app_users of the caller now says the other role and the token
//   of the SAME user is refreshed: the session of the browser is written with
//   a life of ONE tick of the SDK and the tab comes back, so that the SDK
//   refreshes it.  Every test proves that the refresh really happened
//   (refreshCalls), that NO logout went out (logoutCalls) and that the user of
//   the fake is still the first one (currentUserId).
//   THE PAGE IS NEVER RELOADED.
//
// THE RED OF THIS BLOCK
//   D1/D3/D5 - the form is still on the screen when the app knows the role.
//   D2/D4/D6 - the read of the paint is HELD, so the stale form is the form of
//   the screen, and the Save of it sends a POST or a PATCH.
// ---------------------------------------------------------------------------

/**
 * The role of the SAME reader goes down - the row of app_users of the caller
 * now says the other role and the token of the same user is refreshed.
 *
 * @param page  the page of the browser
 * @param state the state of the fake
 * @param role  the role that the row of app_users says now
 */
async function theRoleOfTheSameReaderGoesDown(
  page: Page,
  state: MockState,
  role: string,
): Promise<void> {
  // THE ROW OF app_users OF THE CALLER - the same user, another role.
  state.role = role;

  // THE SESSION OF THE BROWSER EXPIRES WITHIN ONE TICK OF THE SDK - the tick
  // reads the session of the storage.
  await writeSession(page, 30);

  // THE TAB COMES BACK - the SDK starts its ticker again and the first tick
  // refreshes a session that is about to expire.
  await switchTab(page);

  // THE TOKEN OF THE SAME USER WAS REALLY REFRESHED.
  await expect.poll(() => state.refreshCalls.length, { timeout: 20_000 }).toBeGreaterThan(0);

  // NO SIGN OUT AND NO OTHER USER - the reader of this tab is the reader that
  // was there.
  expect(state.logoutCalls, 'a logout went out').toEqual([]);
  expect(state.currentUserId, 'the session belongs to another user').toBe(USER_ID);
}

/**
 * Waits until the app KNOWS the new role - the buttons that write are gone
 * from the screen of the transporter, because the row of app_users was read
 * again and the paint of the new role is on the screen.
 *
 * @param page the page of the browser
 */
async function theAppKnowsTheNewRole(page: Page): Promise<void> {
  await expect(page.getByRole('button', { name: /^edit$/i })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^add truck$/i })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^add driver$/i })).toHaveCount(0);
}

test.describe('U5-D1 .. U5-D6: the role of the SAME reader goes down while a form of UI-5 is open', () => {
  test('U5-D1: the EDIT form of a transporter is GONE when the role of the same reader went down', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const form = page.locator(FORM.transporterEdit);

    await expect(form).toBeVisible();

    await theRoleOfTheSameReaderGoesDown(page, state, 'finance');

    // THE APP KNOWS THE NEW ROLE - the buttons that write are gone.
    await theAppKnowsTheNewRole(page);

    // AND THE FORM OF THE ROLE THAT IS GONE IS GONE TOO.
    await expect(form, 'the edit form of the transporter is still on the screen').toHaveCount(0);
  });

  test('U5-D2: the stale EDIT form of a transporter sends NOTHING after the role of the same reader went down', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const form = page.locator(FORM.transporterEdit);

    await expect(form).toBeVisible();

    // THE READ OF THE TRANSPORTERS IS HELD - the paint of the new role may not
    // land before the save of the form that is still on the screen.
    const release = holdTable(state, 'transporters');

    try {
      const profileReadsBefore = requestsToTheTable(state, 'app_users', 'GET');
      const readsBefore = requestsToTheTable(state, 'transporters', 'GET');

      await theRoleOfTheSameReaderGoesDown(page, state, 'finance');

      // THE ROW OF app_users WAS READ AGAIN - the app has the new role.
      await expect
        .poll(() => requestsToTheTable(state, 'app_users', 'GET'))
        .toBeGreaterThan(profileReadsBefore);

      // THE PAINT OF THE NEW ROLE IS ON ITS WAY AND HELD.
      await theHeldPaintCame(state, readsBefore);
      await expect(form).toBeVisible();

      // THE TYPING COMES AFTER THE DOWNGRADE - the body of the write is not
      // empty and the save is not a "No change was saved.".
      await form.locator('input[name="sage_code"]').fill('E2EUI5DOWNGRADED');

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'transporters');

      await form.getByRole('button', { name: /^save$/i }).click();

      expect(await wrote, 'the stale form of the transporter sent a write').toBe(false);
      expect(patchCallsOf(state, 'transporters')).toHaveLength(0);
      expect(insertCallsOf(state, 'transporters')).toHaveLength(0);

      // THE ROW OF THE FAKE IS THE ROW THAT IT WAS.
      const stored = state.transporters.find(
        (transporter) => transporter.id === TRANSPORTER_UI5_ONE.id,
      );

      expect(stored?.sage_code).toBe(TRANSPORTER_UI5_ONE.sage_code);
    } finally {
      release();
    }
  });

  test('U5-D3: the CREATE form of a truck is GONE when the role of the same reader went down', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add truck$/i }).click();

    const form = page.locator(FORM.truckCreate);

    await expect(form).toBeVisible();

    await theRoleOfTheSameReaderGoesDown(page, state, 'operations');

    await theAppKnowsTheNewRole(page);

    await expect(form, 'the form of the new truck is still on the screen').toHaveCount(0);
  });

  test('U5-D4: the stale CREATE form of a truck sends NOTHING after the role of the same reader went down', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add truck$/i }).click();

    const form = page.locator(FORM.truckCreate);

    await expect(form).toBeVisible();

    const release = holdTable(state, 'transporters');

    try {
      const profileReadsBefore = requestsToTheTable(state, 'app_users', 'GET');
      const readsBefore = requestsToTheTable(state, 'transporters', 'GET');

      await theRoleOfTheSameReaderGoesDown(page, state, 'operations');

      await expect
        .poll(() => requestsToTheTable(state, 'app_users', 'GET'))
        .toBeGreaterThan(profileReadsBefore);

      await theHeldPaintCame(state, readsBefore);
      await expect(form).toBeVisible();

      // THE TYPING COMES AFTER THE DOWNGRADE - the body of the insert is the
      // body of a real truck.
      await form.locator('input[name="registration"]').fill('E2E UI5 TRUCK Of The Downgrade');

      const wrote = aWriteCameTo(page, 'transporter_vehicles');

      await form.getByRole('button', { name: /^save$/i }).click();

      expect(await wrote, 'the stale form of the truck sent a write').toBe(false);
      expect(insertCallsOf(state, 'transporter_vehicles')).toHaveLength(0);
      expect(patchCallsOf(state, 'transporter_vehicles')).toHaveLength(0);

      // THE TRANSPORTER HAS NO TRUCK OF THE DOWNGRADE.
      expect(
        state.vehicles.filter(
          (vehicle) => vehicle.registration === 'E2E UI5 TRUCK Of The Downgrade',
        ),
      ).toEqual([]);
    } finally {
      release();
    }
  });

  test('U5-D5: the CREATE form of a driver is GONE when the role of the same reader went down', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add driver$/i }).click();

    const form = page.locator(FORM.driverCreate);

    await expect(form).toBeVisible();

    await theRoleOfTheSameReaderGoesDown(page, state, 'finance');

    await theAppKnowsTheNewRole(page);

    await expect(form, 'the form of the new driver is still on the screen').toHaveCount(0);
  });

  test('U5-D6: the stale CREATE form of a driver sends NOTHING after the role of the same reader went down', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add driver$/i }).click();

    const form = page.locator(FORM.driverCreate);

    await expect(form).toBeVisible();

    const release = holdTable(state, 'transporters');

    try {
      const profileReadsBefore = requestsToTheTable(state, 'app_users', 'GET');
      const readsBefore = requestsToTheTable(state, 'transporters', 'GET');

      await theRoleOfTheSameReaderGoesDown(page, state, 'finance');

      await expect
        .poll(() => requestsToTheTable(state, 'app_users', 'GET'))
        .toBeGreaterThan(profileReadsBefore);

      await theHeldPaintCame(state, readsBefore);
      await expect(form).toBeVisible();

      // THE TYPING COMES AFTER THE DOWNGRADE - the body of the insert is the
      // body of a real driver.
      await form.locator('input[name="full_name"]').fill('E2E UI5 Driver Of The Downgrade');

      const wrote = aWriteCameTo(page, 'transporter_drivers');

      await form.getByRole('button', { name: /^save$/i }).click();

      expect(await wrote, 'the stale form of the driver sent a write').toBe(false);
      expect(insertCallsOf(state, 'transporter_drivers')).toHaveLength(0);
      expect(patchCallsOf(state, 'transporter_drivers')).toHaveLength(0);

      // THE TRANSPORTER HAS NO DRIVER OF THE DOWNGRADE.
      expect(
        state.drivers.filter((driver) => driver.full_name === 'E2E UI5 Driver Of The Downgrade'),
      ).toEqual([]);
    } finally {
      release();
    }
  });
});

// ---------------------------------------------------------------------------
// PR #18 (UI-6) - THE SHOULD-FIXES OF DENNIS FOR THE FORMS OF UI-5.
//
// 1) THE TYPING IN A FORM THAT IS OVER FILLS THE FORM THAT IS NEXT
//    The open token guards the SAVE of a form - and nothing else.  The input
//    listener of a form (views/transporters.ts buildForm, line 207) calls
//    handleTruckTyped / handleDriverTyped (main.ts), and those write the
//    GLOBAL draft and the GLOBAL touched set without looking at the token of
//    the form they were called from.  When an opener (the Edit of another row)
//    moves the token on and its paint is HELD, the form that is over is still
//    on the screen: what is typed in it belongs to NO form, and the form that
//    is next must show the row of its own row - and send nothing at all.
//
// 2) openTheTransporter DOES NOT LOOK AT ITS STAMP
//    openTheTransporter (main.ts, line 5773) awaits the paint of the detail
//    and then moves the address of the browser - even when the answer came
//    late and the reader walked away in the meantime.  openTheCustomer
//    (main.ts, line 5985) looks at the stamp before it navigates.
//
// 3) A SECOND SAVE CLEARS THE REFUSAL OF THE SERVER
//    The four saves of UI-5 empty the message of the form on their way in
//    (main.ts, lines 5181, 5333, 5496 and 5661) - BEFORE the branch that
//    says that the write that went out is not sent again.  The second Save of
//    a form whose write was refused therefore paints the form WITHOUT the
//    words of the server.
//
// 4) THE ORDER OF THE LISTS CARRIES NO TIEBREAK
//    api.ts asks for the registration of the trucks (line 2111) and for the
//    full name of the drivers (line 2133) - and for NOTHING else.  Two rows
//    with the same name are then in the order of the server, and the order of
//    the id is the order that every other list of the interface carries.
//
// EVERY RED TEST OF THIS BLOCK FAILS ON AN ASSERTION ABOUT THE DEFECT - and
// never on a locator and never on a timeout.
// ---------------------------------------------------------------------------

/** The stale registration of a truck - it belongs to NO row. */
const STALE_REGISTRATION = 'E2E UI6 SI1 STALE REGISTRATION';

/** The stale full name of a driver - it belongs to NO row. */
const STALE_FULL_NAME = 'E2E UI6 SI2 STALE NAME';

/** The order that the read of the trucks of a transporter has to ask for. */
const ORDER_OF_THE_TRUCKS = 'registration.asc,id.asc';

/** The order that the read of the drivers of a transporter has to ask for. */
const ORDER_OF_THE_DRIVERS = 'full_name.asc,id.asc';

/**
 * The order that the LAST read of a table asked for.
 *
 * @param state the state of the fake
 * @param table the table of the read
 * @returns the value of the parameter 'order' - '' when the read asked for none
 */
function theOrderAskedOfTheReadOf(state: MockState, table: string): string {
  const reads = restCallsOf(state, table).filter((call) => call.method === 'GET');
  const last = reads[reads.length - 1];
  const query = new URLSearchParams(last?.path ?? '');

  return query.get('order') ?? '';
}

test.describe('PR #18: the typing in a form that is over fills the form that is next', () => {
  test('SI-1: the EDIT form of a truck shows the registration of the row and sends NOTHING after a typing in the CREATE form that is over', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    // THE FORM OF THE CREATE OF A TRUCK IS ON THE SCREEN.
    await page.getByRole('button', { name: /^add truck$/i }).click();

    const createForm = page.locator(FORM.truckCreate);

    await expect(createForm).toBeVisible();

    // THE READ OF THE TRANSPORTERS IS HELD - the paint of the Edit may not
    // land before the typing of the form that is still on the screen.
    const release = holdTable(state, 'transporters');

    try {
      const readsBefore = requestsToTheTable(state, 'transporters', 'GET');

      // THE SECOND OPEN OF THE SAME PAGE - handleTruckEdit moves the token on
      // and the paint of it is held: the DOM still shows the CREATE form.
      const row = page.locator(`tr[data-id="${TRUCK_UI5_ONE.id}"]`);

      await row.getByRole('button', { name: /^edit$/i }).click();

      await theHeldPaintCame(state, readsBefore);

      // THE FORM THAT IS STILL ON THE SCREEN IS THE FORM OF THE OPEN THAT IS
      // OVER - the token moved on when the Edit was opened.
      await expect(createForm).toBeVisible();

      // THE TYPING IN THE FORM THAT IS OVER - it belongs to NO form at all.
      await createForm.locator('input[name="registration"]').fill(STALE_REGISTRATION);
    } finally {
      release();
    }

    // THE PAINT OF THE EDIT CAME - the form of the edit of the truck is on
    // the screen now.
    const editForm = page.locator(truckEditForm(TRUCK_UI5_ONE.id));

    await expect(editForm).toBeVisible();

    // THE FORM SHOWS THE ROW OF THE TRUCK.  RED today: the form shows the
    // typing of the form that is over.
    await expect
      .soft(
        editForm.locator('input[name="registration"]'),
        'the form of the edit shows the typing of the form that is over',
      )
      .toHaveValue(TRUCK_UI5_ONE.registration ?? '');

    // THE BARRIER OF THE WRITE - a write that must never come.
    const wrote = aWriteCameTo(page, 'transporter_vehicles');

    await editForm.getByRole('button', { name: /^save$/i }).click();

    await wrote;

    const patches = patchCallsOf(state, 'transporter_vehicles');

    // NO PATCH OF THE TRUCK - the touched set of the form was not touched by
    // the typing of the form that is over.
    expect.soft(patches, 'the Save of the NEW form sent a PATCH of the truck').toHaveLength(0);
    expect.soft(
      patches.map((patch) => patch.body),
      'the Save of the NEW form sent the stale value',
    ).not.toContainEqual({ registration: STALE_REGISTRATION });

    // THE ROW OF THE TRUCK IS THE ROW THAT IT WAS.
    expect.soft(
      state.vehicles.find((vehicle) => vehicle.id === TRUCK_UI5_ONE.id)?.registration,
      'the row of the truck carries the stale value',
    ).toBe(TRUCK_UI5_ONE.registration);

    // AND A SECOND SAVE, WITHOUT ANY TYPING - there is nothing to save and
    // the reader is told so.  The form is gone when the write of the defect
    // went out, and the test goes on with the words that are there.
    if ((await editForm.count()) > 0) {
      await editForm.getByRole('button', { name: /^save$/i }).click();

      await page.waitForTimeout(500);

      expect.soft(
        patchCallsOf(state, 'transporter_vehicles'),
        'the second Save of the NEW form sent a PATCH of the truck',
      ).toHaveLength(0);

      const words = await editForm.locator('[role="alert"]').allTextContents();

      expect.soft(
        words.join(' | '),
        'the Save of the form that changed nothing said NOTHING to the reader',
      ).toContain(NO_CHANGE);
    }
  });

  test('SI-2: the EDIT form of a driver shows the name of the row and sends NOTHING after a typing in the CREATE form that is over', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    // THE FORM OF THE CREATE OF A DRIVER IS ON THE SCREEN.
    await page.getByRole('button', { name: /^add driver$/i }).click();

    const createForm = page.locator(FORM.driverCreate);

    await expect(createForm).toBeVisible();

    // THE READ OF THE TRANSPORTERS IS HELD - the paint of the Edit may not
    // land before the typing of the form that is still on the screen.
    const release = holdTable(state, 'transporters');

    try {
      const readsBefore = requestsToTheTable(state, 'transporters', 'GET');

      const row = page.locator(`tr[data-id="${DRIVER_UI5_ONE.id}"]`);

      await row.getByRole('button', { name: /^edit$/i }).click();

      await theHeldPaintCame(state, readsBefore);

      await expect(createForm).toBeVisible();

      await createForm.locator('input[name="full_name"]').fill(STALE_FULL_NAME);
    } finally {
      release();
    }

    const editForm = page.locator(driverEditForm(DRIVER_UI5_ONE.id));

    await expect(editForm).toBeVisible();

    // THE FORM SHOWS THE ROW OF THE DRIVER.  RED today: the form shows the
    // typing of the form that is over.
    await expect
      .soft(
        editForm.locator('input[name="full_name"]'),
        'the form of the edit shows the typing of the form that is over',
      )
      .toHaveValue(DRIVER_UI5_ONE.full_name ?? '');

    const wrote = aWriteCameTo(page, 'transporter_drivers');

    await editForm.getByRole('button', { name: /^save$/i }).click();

    await wrote;

    const patches = patchCallsOf(state, 'transporter_drivers');

    expect.soft(patches, 'the Save of the NEW form sent a PATCH of the driver').toHaveLength(0);
    expect.soft(
      patches.map((patch) => patch.body),
      'the Save of the NEW form sent the stale value',
    ).not.toContainEqual({ full_name: STALE_FULL_NAME });

    expect.soft(
      state.drivers.find((driver) => driver.id === DRIVER_UI5_ONE.id)?.full_name,
      'the row of the driver carries the stale value',
    ).toBe(DRIVER_UI5_ONE.full_name);

    if ((await editForm.count()) > 0) {
      await editForm.getByRole('button', { name: /^save$/i }).click();

      await page.waitForTimeout(500);

      expect.soft(
        patchCallsOf(state, 'transporter_drivers'),
        'the second Save of the NEW form sent a PATCH of the driver',
      ).toHaveLength(0);

      const words = await editForm.locator('[role="alert"]').allTextContents();

      expect.soft(
        words.join(' | '),
        'the Save of the form that changed nothing said NOTHING to the reader',
      ).toContain(NO_CHANGE);
    }
  });

  test('SI-1c: the EDIT form of a truck shows the registration of the row when NO read is held', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    // NO READ IS HELD - the paint of the Edit lands at once and the form of
    // the edit shows the row of the truck.  This is the CONTROL of SI-1: it
    // is GREEN today and it has to stay green.
    const row = page.locator(`tr[data-id="${TRUCK_UI5_ONE.id}"]`);

    await row.getByRole('button', { name: /^edit$/i }).click();

    const editForm = page.locator(truckEditForm(TRUCK_UI5_ONE.id));

    await expect(editForm).toBeVisible();

    await expect(editForm.locator('input[name="registration"]')).toHaveValue(
      TRUCK_UI5_ONE.registration ?? '',
    );

    // AND THE SAVE OF A FORM THAT CHANGED NOTHING SENDS NOTHING.
    await editForm.getByRole('button', { name: /^save$/i }).click();

    await page.waitForTimeout(500);

    expect(patchCallsOf(state, 'transporter_vehicles')).toHaveLength(0);
    expect(state.vehicles.find((vehicle) => vehicle.id === TRUCK_UI5_ONE.id)?.registration).toBe(
      TRUCK_UI5_ONE.registration,
    );
  });
});

test.describe('PR #18: openTheTransporter and the answer that comes late', () => {
  test('OPEN-5: the answer of the detail of a transporter that comes after the walk does NOT move the address', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await page.getByRole('link', { name: 'Transporters' }).click();

    await expect(page).toHaveURL(/\/transporters$/);

    const row = page.getByRole('row').filter({ hasText: TRANSPORTER_UI5_ONE.sage_code ?? '' });

    await expect(row).toHaveCount(1);

    // THE READ OF THE DETAIL IS HELD - the click of Open asks for the
    // transporter and the answer of the fake waits for the release.
    const release = holdTable(state, 'transporters');

    try {
      const readsBefore = requestsToTheTable(state, 'transporters', 'GET');

      await row.getByRole('button', { name: /^open$/i }).click();

      await expect
        .poll(() => requestsToTheTable(state, 'transporters', 'GET'))
        .toBeGreaterThan(readsBefore);

      // THE READER WALKS TO THE LOADS - the detail is still on its way.
      await page.getByRole('link', { name: 'Loads' }).click();

      await expect(page).toHaveURL(/\/loads$/);

      await waitForTheQuiet(page, () => requestsToTheTable(state, 'transporters', 'GET'), async () => {
        release();
      });
    } finally {
      release();
    }

    // THE ANSWER CAME - and the address of the browser is still the loads.
    // RED today: openTheTransporter moves the address of the browser even
    // when its paint is not the paint of NOW.
    await expect(page).toHaveURL(/\/loads$/);
  });
});

test.describe('PR #18: the refusal of the server and the second Save', () => {
  test('U6-REF-1: the refusal of the server is STILL on the screen when the reader saves again without typing (the create of a transporter)', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';
    state.postRefusal = 'the refusal of the server';

    await installMock(context, state);
    await signIn(page);

    await page.getByRole('link', { name: 'Transporters' }).click();

    await page.getByRole('button', { name: /^create transporter$/i }).click();

    const form = page.locator(FORM.transporterCreate);

    await form.locator('input[name="name"]').fill('E2E UI6 Transporter Refused Twice');

    const save = form.getByRole('button', { name: /^save$/i });

    await save.click();

    // THE WRITE WENT OUT AND WAS REFUSED - the words of the server are on the
    // screen and the form keeps the draft.
    await expect.poll(() => insertCallsOf(state, 'transporters').length).toBe(1);

    await expect
      .poll(async () => (await form.locator('[role="alert"]').allTextContents()).join(' | '), {
        timeout: 10_000,
        message: 'the refusal of the server never came to the screen',
      })
      .toContain('the refusal of the server');

    // THE READER SAVES AGAIN AND TYPES NOTHING - the write that went out is
    // NOT sent a second time.
    const readsBefore = requestsToTheTable(state, 'transporters', 'GET');

    await save.click();

    // THE PAINT OF THE SECOND SAVE - the screen is read again, and the
    // message of the form goes with the paint.
    await expect
      .poll(() => requestsToTheTable(state, 'transporters', 'GET'))
      .toBeGreaterThan(readsBefore);

    await waitForTheQuiet(page, () => state.requests.length, async () => {});

    expect(insertCallsOf(state, 'transporters'), 'the second Save sent the write again').toHaveLength(
      1,
    );

    // THE REFUSAL IS STILL ON THE SCREEN.  RED today: the second Save paints
    // the form without the words of the server.
    const second = await form.locator('[role="alert"]').allTextContents();

    expect(
      second.join(' | '),
      'the refusal of the server was LOST by the second Save of the reader',
    ).toContain('the refusal of the server');
  });

  test('U6-REF-2: the refusal of the server is STILL on the screen when the reader saves again without typing (the edit of a transporter)', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';
    state.patchRefusal = 'the refusal of the server';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const form = page.locator(FORM.transporterEdit);

    await expect(form).toBeVisible();

    await form.locator('input[name="name"]').fill('E2E UI6 Transporter Refused Twice');

    const save = form.getByRole('button', { name: /^save$/i });

    await save.click();

    await expect.poll(() => patchCallsOf(state, 'transporters').length).toBe(1);

    await expect
      .poll(async () => (await form.locator('[role="alert"]').allTextContents()).join(' | '), {
        timeout: 10_000,
        message: 'the refusal of the server never came to the screen',
      })
      .toContain('the refusal of the server');

    const readsBefore = requestsToTheTable(state, 'transporters', 'GET');

    await save.click();

    await expect
      .poll(() => requestsToTheTable(state, 'transporters', 'GET'))
      .toBeGreaterThan(readsBefore);

    await waitForTheQuiet(page, () => state.requests.length, async () => {});

    expect(patchCallsOf(state, 'transporters'), 'the second Save sent the write again').toHaveLength(
      1,
    );

    // THE REFUSAL IS STILL ON THE SCREEN.  RED today.
    const second = await form.locator('[role="alert"]').allTextContents();

    expect(
      second.join(' | '),
      'the refusal of the server was LOST by the second Save of the reader',
    ).toContain('the refusal of the server');
  });

  test('U6-REF-3: the refusal of the server is STILL on the screen when the reader saves again without typing (the create of a truck)', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';
    state.postRefusal = 'the refusal of the server';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add truck$/i }).click();

    const form = page.locator(FORM.truckCreate);

    await expect(form).toBeVisible();

    await form.locator('input[name="registration"]').fill('E2E UI6 TRUCK Refused Twice');

    const save = form.getByRole('button', { name: /^save$/i });

    await save.click();

    await expect.poll(() => insertCallsOf(state, 'transporter_vehicles').length).toBe(1);

    await expect
      .poll(async () => (await form.locator('[role="alert"]').allTextContents()).join(' | '), {
        timeout: 10_000,
        message: 'the refusal of the server never came to the screen',
      })
      .toContain('the refusal of the server');

    const readsBefore = requestsToTheTable(state, 'transporters', 'GET');

    await save.click();

    await expect
      .poll(() => requestsToTheTable(state, 'transporters', 'GET'))
      .toBeGreaterThan(readsBefore);

    await waitForTheQuiet(page, () => state.requests.length, async () => {});

    expect(
      insertCallsOf(state, 'transporter_vehicles'),
      'the second Save sent the write again',
    ).toHaveLength(1);

    // THE REFUSAL IS STILL ON THE SCREEN.  RED today.
    const second = await form.locator('[role="alert"]').allTextContents();

    expect(
      second.join(' | '),
      'the refusal of the server was LOST by the second Save of the reader',
    ).toContain('the refusal of the server');
  });

  test('U6-REF-4: the refusal of the server is STILL on the screen when the reader saves again without typing (the edit of a truck)', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';
    state.patchRefusal = 'the refusal of the server';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    const row = page.locator(`tr[data-id="${TRUCK_UI5_ONE.id}"]`);

    await row.getByRole('button', { name: /^edit$/i }).click();

    const form = page.locator(truckEditForm(TRUCK_UI5_ONE.id));

    await expect(form).toBeVisible();

    await form.locator('input[name="registration"]').fill('E2E UI6 TRUCK Refused Twice');

    const save = form.getByRole('button', { name: /^save$/i });

    await save.click();

    await expect.poll(() => patchCallsOf(state, 'transporter_vehicles').length).toBe(1);

    await expect
      .poll(async () => (await form.locator('[role="alert"]').allTextContents()).join(' | '), {
        timeout: 10_000,
        message: 'the refusal of the server never came to the screen',
      })
      .toContain('the refusal of the server');

    const readsBefore = requestsToTheTable(state, 'transporters', 'GET');

    await save.click();

    await expect
      .poll(() => requestsToTheTable(state, 'transporters', 'GET'))
      .toBeGreaterThan(readsBefore);

    await waitForTheQuiet(page, () => state.requests.length, async () => {});

    expect(
      patchCallsOf(state, 'transporter_vehicles'),
      'the second Save sent the write again',
    ).toHaveLength(1);

    // THE REFUSAL IS STILL ON THE SCREEN.  RED today.
    const second = await form.locator('[role="alert"]').allTextContents();

    expect(
      second.join(' | '),
      'the refusal of the server was LOST by the second Save of the reader',
    ).toContain('the refusal of the server');
  });

  test('U6-REF-5: the refusal of the server is STILL on the screen when the reader saves again without typing (the create of a driver)', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';
    state.postRefusal = 'the refusal of the server';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add driver$/i }).click();

    const form = page.locator(FORM.driverCreate);

    await expect(form).toBeVisible();

    await form.locator('input[name="full_name"]').fill('E2E UI6 Driver Refused Twice');

    const save = form.getByRole('button', { name: /^save$/i });

    await save.click();

    await expect.poll(() => insertCallsOf(state, 'transporter_drivers').length).toBe(1);

    await expect
      .poll(async () => (await form.locator('[role="alert"]').allTextContents()).join(' | '), {
        timeout: 10_000,
        message: 'the refusal of the server never came to the screen',
      })
      .toContain('the refusal of the server');

    const readsBefore = requestsToTheTable(state, 'transporters', 'GET');

    await save.click();

    await expect
      .poll(() => requestsToTheTable(state, 'transporters', 'GET'))
      .toBeGreaterThan(readsBefore);

    await waitForTheQuiet(page, () => state.requests.length, async () => {});

    expect(
      insertCallsOf(state, 'transporter_drivers'),
      'the second Save sent the write again',
    ).toHaveLength(1);

    // THE REFUSAL IS STILL ON THE SCREEN.  RED today.
    const second = await form.locator('[role="alert"]').allTextContents();

    expect(
      second.join(' | '),
      'the refusal of the server was LOST by the second Save of the reader',
    ).toContain('the refusal of the server');
  });

  test('U6-REF-6: the refusal of the server is STILL on the screen when the reader saves again without typing (the edit of a driver)', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';
    state.patchRefusal = 'the refusal of the server';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    const row = page.locator(`tr[data-id="${DRIVER_UI5_ONE.id}"]`);

    await row.getByRole('button', { name: /^edit$/i }).click();

    const form = page.locator(driverEditForm(DRIVER_UI5_ONE.id));

    await expect(form).toBeVisible();

    await form.locator('input[name="full_name"]').fill('E2E UI6 Driver Refused Twice');

    const save = form.getByRole('button', { name: /^save$/i });

    await save.click();

    await expect.poll(() => patchCallsOf(state, 'transporter_drivers').length).toBe(1);

    await expect
      .poll(async () => (await form.locator('[role="alert"]').allTextContents()).join(' | '), {
        timeout: 10_000,
        message: 'the refusal of the server never came to the screen',
      })
      .toContain('the refusal of the server');

    const readsBefore = requestsToTheTable(state, 'transporters', 'GET');

    await save.click();

    await expect
      .poll(() => requestsToTheTable(state, 'transporters', 'GET'))
      .toBeGreaterThan(readsBefore);

    await waitForTheQuiet(page, () => state.requests.length, async () => {});

    expect(
      patchCallsOf(state, 'transporter_drivers'),
      'the second Save sent the write again',
    ).toHaveLength(1);

    // THE REFUSAL IS STILL ON THE SCREEN.  RED today.
    const second = await form.locator('[role="alert"]').allTextContents();

    expect(
      second.join(' | '),
      'the refusal of the server was LOST by the second Save of the reader',
    ).toContain('the refusal of the server');
  });
});

test.describe('PR #18: the order of the lists of the trucks and of the drivers', () => {
  test('U6-ORDER-1: the read of the trucks of a transporter asks for the registration and then the id', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await expect(page.locator(`tr[data-id="${TRUCK_UI5_ONE.id}"]`)).toBeVisible();

    // THE READ ASKS FOR THE REGISTRATION AND FOR THE ID - the rows that carry
    // the same registration are in the order of their id.  RED today: the read
    // asks for the registration alone.
    expect(
      theOrderAskedOfTheReadOf(state, 'transporter_vehicles'),
      'the read of the trucks did NOT ask for the id as the tiebreak of the registration',
    ).toBe(ORDER_OF_THE_TRUCKS);
  });

  test('U6-ORDER-2: the read of the drivers of a transporter asks for the full name and then the id', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await expect(page.locator(`tr[data-id="${DRIVER_UI5_ONE.id}"]`)).toBeVisible();

    // THE READ ASKS FOR THE FULL NAME AND FOR THE ID - the two drivers of the
    // tests carry the SAME name, and the one with the smaller id comes first.
    // RED today: the read asks for the full name alone.
    expect(
      theOrderAskedOfTheReadOf(state, 'transporter_drivers'),
      'the read of the drivers did NOT ask for the id as the tiebreak of the full name',
    ).toBe(ORDER_OF_THE_DRIVERS);

    // AND THE ROWS OF THE SCREEN ARE IN THE ORDER OF THE READ.
    const order = await page.evaluate(() => {
      const body = Array.from(document.querySelectorAll('tr[data-id]'));
      const ids = body.map((row) => row.getAttribute('data-id') ?? '');

      return ids.filter((id) => id.startsWith('99999999-9999-4999-8999-'));
    });

    expect(
      order[0],
      'the driver with the SMALLER id is not the first one of the screen',
    ).toBe(DRIVER_UI5_TWO.id);
  });
});

// ---------------------------------------------------------------------------
// CX-1 .. CX-6 - THE CANCEL OF A FORM OF UI-5 DOES NOT INVALIDATE THE FORM.
//
// THE MUST-FIX (Dennis, 15j, comment 7411427389, on main ba9a1a6)
//   The four cancel handlers of UI-5 - handleTransporterCreateCancel,
//   handleTransporterEditCancel, handleTruckCancel and handleDriverCancel -
//   clear the state of their form and ask for a paint, but they do NOT move
//   the token of the open of UI-5.  While that paint waits for its read, the
//   CANCELLED form is still on the screen and it still carries the token of
//   now: the check of the token in the save PASSES and the save writes.
//
//   The saves of UI-5 do not ask whether their own form is open either: after
//   the Cancel of the edit of a truck or of a driver, `truckForm` /
//   `driverForm` is null, so `truckId = truckForm?.id ?? null` takes the
//   INSERT branch and the save creates a DUPLICATE truck or a DUPLICATE
//   driver.
//
// THE PROOF - THE WINDOW EXISTS
//   The read of the transporters is HELD, so the paint of the Cancel cannot
//   land and the cancelled form is STILL on the screen: the window of the
//   stale save exists.  The test waits for the REQUEST of that read (the
//   HeldPaintCame), proves that the cancelled form is STILL visible, presses
//   Save in it and proves that NOTHING was written:
//     * no INSERT and no PATCH of the transporters, of the trucks and of the
//       drivers;
//     * no row of the fake moved: the count of the trucks and of the drivers
//       is the count that it was, and the row that was edited still carries
//       the values that it carried.
//
// THE READER IS TOLD
//   A save that is refused in SILENCE reads as a save that worked, so the
//   stale form has to say exactly "No change was saved." - the same word that
//   the save of a form that a later open made stale uses (U5-F8a).  That
//   assertion is SOFT: the write that must never go out is the defect, and
//   the test says so first and hardest.
//
// THE CONTROL OF UI-4b
//   The saves of UI-4b ask whether their own form is open - creatingCustomer,
//   editingCustomer, contactForm and podForm - so the Cancel of UI-4b writes
//   nothing.  The tests of this block are the tests of UI-5 alone.
// ---------------------------------------------------------------------------

/**
 * Every write of the business of the transporters - the inserts and the
 * updates of the three tables of UI-5.
 *
 * @param state the state of the fake
 * @returns the writes
 */
function everyWriteOfUi5(state: MockState): string[] {
  const writes: string[] = [];

  for (const table of TABLES_OF_UI5) {
    writes.push(...insertCallsOf(state, table).map(() => `INSERT ${table}`));
    writes.push(...patchCallsOf(state, table).map(() => `PATCH ${table}`));
  }

  return writes;
}

/**
 * The Cancel of a form of UI-5 and the Save that comes after it.
 *
 * THE WINDOW OF THE STALE SAVE
 *   The read of the transporters is HELD, so the paint of the Cancel cannot
 *   land: the cancelled form is still on the screen and it still carries the
 *   token of now.  The test waits for the REQUEST of that read - from here on
 *   the answer cannot arrive before the release of the test - and proves that
 *   the form is still there before it presses Save in it.
 *
 * @param page  the page of the browser
 * @param state the state of the fake
 * @param form  the form of UI-5 that is cancelled
 */
async function cancelTheFormOfUi5AndSaveItAgain(
  page: Page,
  state: MockState,
  form: Locator,
): Promise<void> {
  const release = holdTable(state, 'transporters');

  try {
    const readsBefore = requestsToTheTable(state, 'transporters', 'GET');

    // THE CANCEL OF THAT FORM - and of THAT form only.
    await form.getByRole('button', { name: /^cancel$/i }).click();

    // THE PAINT THAT THE CANCEL ASKED FOR IS HELD: the cancelled form is
    // STILL on the screen and the window of the stale save exists.
    await theHeldPaintCame(state, readsBefore);

    await expect(
      form,
      'the cancelled form of UI-5 is NOT on the screen any more - the window of the stale save does not exist',
    ).toBeVisible();

    // THE BARRIER OF THE NOTHING - a write that must never come.
    const wrote = Promise.all(TABLES_OF_UI5.map((table) => aWriteCameTo(page, table)));

    await form.getByRole('button', { name: /^save$/i }).click();

    // AND THE READER IS TOLD THAT NOTHING WAS SAVED.  SOFT: the write that
    // must never go out is the defect, and the test says so first.
    await expect
      .soft(
        form.locator('[role="alert"], [data-message]'),
        'the save of the CANCELLED form was refused in SILENCE - no alert and no [data-message] in the form',
      )
      .toHaveCount(1);

    expect
      .soft(
        await theWordsOfTheMessagesOf(form),
        'the save of the CANCELLED form said NOTHING to the reader',
      )
      .not.toEqual([]);

    expect(
      await wrote,
      'the CANCELLED form of UI-5 sent a write of the business of the transporters',
    ).toEqual(TABLES_OF_UI5.map(() => false));

    // NOTHING WAS WRITTEN - no INSERT and no PATCH of the three tables.
    expect(everyWriteOfUi5(state), 'the CANCELLED form of UI-5 wrote to the database').toEqual([]);
  } finally {
    release();
  }

  // THE CANCELLED FORM IS GONE once the paint of the Cancel lands.
  await expect(form).toHaveCount(0);
}

test.describe('CX-1 .. CX-6: the Cancel of a form of UI-5 does not invalidate the form', () => {
  test('CX-1: the CANCELLED CREATE form of a transporter writes NOTHING when Save is pressed again', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await page.getByRole('link', { name: 'Transporters' }).click();

    await expect(page).toHaveURL(/\/transporters$/);

    await page.getByRole('button', { name: /^create transporter$/i }).click();

    const form = page.locator(FORM.transporterCreate);

    await expect(form).toBeVisible();

    await form.locator('input[name="name"]').fill('E2E UI5 Cancelled Transporter');
    await form.locator('input[name="sage_code"]').fill('E2EUI5CANCEL');

    const transportersBefore = state.transporters.length;

    await cancelTheFormOfUi5AndSaveItAgain(page, state, form);

    // THE ROW OF THE CANCELLED TRANSPORTER WAS NEVER STORED.
    expect(state.transporters).toHaveLength(transportersBefore);
    expect(
      state.transporters.filter((transporter) => transporter.name === 'E2E UI5 Cancelled Transporter'),
    ).toEqual([]);
    expect(insertCallsOf(state, 'transporters')).toHaveLength(0);
    expect(patchCallsOf(state, 'transporters')).toHaveLength(0);
  });

  test('CX-2: the CANCELLED EDIT form of a transporter writes NOTHING when Save is pressed again', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const form = page.locator(FORM.transporterEdit);

    await expect(form).toBeVisible();

    await form.locator('input[name="sage_code"]').fill('E2EUI5CANCELLED');

    await cancelTheFormOfUi5AndSaveItAgain(page, state, form);

    // THE ROW OF THE TRANSPORTER IS THE ROW THAT IT WAS.
    const stored = state.transporters.find(
      (transporter) => transporter.id === TRANSPORTER_UI5_ONE.id,
    );

    expect(stored?.sage_code).toBe(TRANSPORTER_UI5_ONE.sage_code);
    expect(
      state.transporters.filter((transporter) => transporter.sage_code === 'E2EUI5CANCELLED'),
    ).toEqual([]);
    expect(insertCallsOf(state, 'transporters')).toHaveLength(0);
    expect(patchCallsOf(state, 'transporters')).toHaveLength(0);
  });

  test('CX-3: the CANCELLED CREATE form of a truck writes NOTHING when Save is pressed again', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add truck$/i }).click();

    const form = page.locator(FORM.truckCreate);

    await expect(form).toBeVisible();

    await form.locator('input[name="registration"]').fill('E2E UI5 CANCELLED TRUCK');
    await form.locator('input[name="git_policy_number"]').fill('E2E-GIT-CANCELLED');

    const trucksBefore = state.vehicles.length;

    await cancelTheFormOfUi5AndSaveItAgain(page, state, form);

    // THE TRANSPORTER HAS NO TRUCK OF THE CANCELLED FORM.
    expect(state.vehicles).toHaveLength(trucksBefore);
    expect(
      state.vehicles.filter((vehicle) => vehicle.registration === 'E2E UI5 CANCELLED TRUCK'),
    ).toEqual([]);
    expect(insertCallsOf(state, 'transporter_vehicles')).toHaveLength(0);
    expect(patchCallsOf(state, 'transporter_vehicles')).toHaveLength(0);
  });

  test('CX-4: the CANCELLED EDIT form of a truck writes NOTHING and creates NO duplicate', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page
      .getByRole('row')
      .filter({ hasText: 'E2E UI5 TRUCK 01' })
      .getByRole('button', { name: /^edit$/i })
      .click();

    const form = page.locator(truckEditForm(TRUCK_UI5_ONE.id));

    await expect(form).toHaveCount(1);

    await form.locator('input[name="registration"]').fill('E2E UI5 CANCELLED TRUCK 01');

    const trucksBefore = state.vehicles.length;

    await cancelTheFormOfUi5AndSaveItAgain(page, state, form);

    // THE LIST OF THE TRUCKS DID NOT GROW - the edit of a truck that was
    // cancelled may NEVER create a second truck.
    expect(state.vehicles).toHaveLength(trucksBefore);
    expect(
      state.vehicles.filter((vehicle) => vehicle.registration === 'E2E UI5 CANCELLED TRUCK 01'),
    ).toEqual([]);

    // AND THE TRUCK THAT WAS EDITED IS THE TRUCK THAT IT WAS.
    const stored = state.vehicles.find((vehicle) => vehicle.id === TRUCK_UI5_ONE.id);

    expect(stored?.registration).toBe(TRUCK_UI5_ONE.registration);
    expect(insertCallsOf(state, 'transporter_vehicles')).toHaveLength(0);
    expect(patchCallsOf(state, 'transporter_vehicles')).toHaveLength(0);
  });

  test('CX-5: the CANCELLED CREATE form of a driver writes NOTHING when Save is pressed again', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add driver$/i }).click();

    const form = page.locator(FORM.driverCreate);

    await expect(form).toBeVisible();

    await form.locator('input[name="full_name"]').fill('E2E UI5 Cancelled Driver');
    await form.locator('input[name="licence_number"]').fill('E2E-LIC-CANCELLED');

    const driversBefore = state.drivers.length;

    await cancelTheFormOfUi5AndSaveItAgain(page, state, form);

    // THE TRANSPORTER HAS NO DRIVER OF THE CANCELLED FORM.
    expect(state.drivers).toHaveLength(driversBefore);
    expect(
      state.drivers.filter((driver) => driver.full_name === 'E2E UI5 Cancelled Driver'),
    ).toEqual([]);
    expect(insertCallsOf(state, 'transporter_drivers')).toHaveLength(0);
    expect(patchCallsOf(state, 'transporter_drivers')).toHaveLength(0);
  });

  test('CX-6: the CANCELLED EDIT form of a driver writes NOTHING and creates NO duplicate', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page
      .getByRole('row')
      .filter({ hasText: 'E2E-LIC-UI5-001' })
      .getByRole('button', { name: /^edit$/i })
      .click();

    const form = page.locator(driverEditForm(DRIVER_UI5_ONE.id));

    await expect(form).toHaveCount(1);

    await form.locator('input[name="full_name"]').fill('E2E UI5 Cancelled Driver Alpha');

    const driversBefore = state.drivers.length;

    await cancelTheFormOfUi5AndSaveItAgain(page, state, form);

    // THE LIST OF THE DRIVERS DID NOT GROW - the edit of a driver that was
    // cancelled may NEVER create a second driver.
    expect(state.drivers).toHaveLength(driversBefore);
    expect(
      state.drivers.filter((driver) => driver.full_name === 'E2E UI5 Cancelled Driver Alpha'),
    ).toEqual([]);

    // AND THE DRIVER THAT WAS EDITED IS THE DRIVER THAT IT WAS.
    const stored = state.drivers.find((driver) => driver.id === DRIVER_UI5_ONE.id);

    expect(stored?.full_name).toBe(DRIVER_UI5_ONE.full_name);
    expect(insertCallsOf(state, 'transporter_drivers')).toHaveLength(0);
    expect(patchCallsOf(state, 'transporter_drivers')).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// U5-DATE-CONTROLS AND U5-PARTIAL-DATE: THE DAYS OF THE TRUCKS AND OF THE
// DRIVERS ARE THE DAYS OF THE BROWSER.
//
// WHAT IS PROVED HERE
//   * the expiry of the GIT of a truck and the expiry of the licence of a
//     driver are the DATE CONTROLS OF THE BROWSER - input[type=date] - in the
//     CREATE of the form and in the EDIT of it;
//   * a day that the reader typed IN HALF - a day that the control of the
//     browser calls the bad input - is refused in front of the reader with the
//     exact words 'Enter the date in full, or clear the field.' and NOTHING
//     goes out: no POST and no PATCH of the trucks and of the drivers.
//
// WHY IT IS RED ON THE BASE
//   The controls of the base are TEXT controls: they carry the text that was
//   typed and they know NOTHING of the bad input of the browser.  A text
//   control can never carry the bad input - and a day that was typed in half
//   is a day that the base refuses with the very same words, so the refusal
//   alone proves nothing: the CONTROL has to be the day of the browser.
// ---------------------------------------------------------------------------

test.describe('U5-DATE-CONTROLS and U5-PARTIAL-DATE: the days of UI-5', () => {
  test('U5-DATE-CONTROLS: the CREATE and the EDIT of a truck and of a driver carry the date controls of the browser', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    // THE CREATE OF A TRUCK - the two days of the policy of the GIT.
    await page.getByRole('button', { name: /^add truck$/i }).click();

    const create = page.locator(FORM.truckCreate);

    await expect(create).toHaveCount(1);
    await expect(
      create.locator('input[name="git_expiry"]'),
      'the GIT expiry of the CREATE of a truck is NOT the date control of the browser',
    ).toHaveAttribute('type', 'date');
    await expect(
      create.locator('input[name="git_contingent_expiry"]'),
      'the contingent expiry of the CREATE of a truck is NOT the date control of the browser',
    ).toHaveAttribute('type', 'date');

    await create.getByRole('button', { name: /^cancel$/i }).click();
    await expect(create).toHaveCount(0);

    // THE EDIT OF A TRUCK - the two days of the policy of the GIT.
    await page
      .getByRole('row')
      .filter({ hasText: 'E2E UI5 TRUCK 01' })
      .getByRole('button', { name: /^edit$/i })
      .click();

    const edit = page.locator(truckEditForm(TRUCK_UI5_ONE.id));

    await expect(edit).toHaveCount(1);
    await expect(
      edit.locator('input[name="git_expiry"]'),
      'the GIT expiry of the EDIT of a truck is NOT the date control of the browser',
    ).toHaveAttribute('type', 'date');
    await expect(
      edit.locator('input[name="git_contingent_expiry"]'),
      'the contingent expiry of the EDIT of a truck is NOT the date control of the browser',
    ).toHaveAttribute('type', 'date');

    await edit.getByRole('button', { name: /^cancel$/i }).click();
    await expect(edit).toHaveCount(0);

    // THE CREATE OF A DRIVER - the day of the licence.
    await page.getByRole('button', { name: /^add driver$/i }).click();

    const driverCreate = page.locator(FORM.driverCreate);

    await expect(driverCreate).toHaveCount(1);
    await expect(
      driverCreate.locator('input[name="licence_expiry"]'),
      'the expiry of the licence of the CREATE of a driver is NOT the date control of the browser',
    ).toHaveAttribute('type', 'date');

    await driverCreate.getByRole('button', { name: /^cancel$/i }).click();
    await expect(driverCreate).toHaveCount(0);

    // THE EDIT OF A DRIVER - the day of the licence.
    await page
      .getByRole('row')
      .filter({ hasText: 'E2E-LIC-UI5-001' })
      .getByRole('button', { name: /^edit$/i })
      .click();

    const driverEdit = page.locator(driverEditForm(DRIVER_UI5_ONE.id));

    await expect(driverEdit).toHaveCount(1);
    await expect(
      driverEdit.locator('input[name="licence_expiry"]'),
      'the expiry of the licence of the EDIT of a driver is NOT the date control of the browser',
    ).toHaveAttribute('type', 'date');
  });

  test('U5-PARTIAL-DATE: a day that is PARTIAL is refused and NOTHING goes out (the truck)', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add truck$/i }).click();

    const form = page.locator(FORM.truckCreate);

    await expect(form).toHaveCount(1);

    await form.locator('input[name="registration"]').fill('E2E UI5 TRUCK PARTIAL');

    // A DAY THAT IS A DAY ... AND THEN A DAY THAT IS PARTIAL - the control of
    // the browser refuses the day and its value becomes '' (the bad input of
    // the control).
    await partialDay(page, form.locator('input[name="git_expiry"]'), '2026-12-20');

    // THE SAVE IS REFUSED.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);
    await expect(form).toBeVisible();

    // AND NOTHING WENT OUT - not a row and not a NULL that clears the day of
    // a row that the reader never asked to clear.
    expect(insertCallsOf(state, 'transporter_vehicles')).toEqual([]);
    expect(patchCallsOf(state, 'transporter_vehicles')).toEqual([]);
    expect(
      restCallsOf(state, 'transporter_vehicles').filter(
        (call) => call.method === 'POST' || call.method === 'PATCH',
      ),
    ).toEqual([]);

    // THE SECOND SAVE - THE SAME REFUSAL AND NOT ONE WRITE
    //   The reader did not change anything and he saves again: the refusal
    //   comes back, the form stays open and NOTHING goes out.
    //
    //   THE DAY OF THE PAINTED CONTROL
    //     The refusal paints the form again and the painted control is a
    //     control with an EMPTY value and with NO bad input - the browser has
    //     already thrown the half day away.  A second Save that only asks the
    //     painted control would send the EMPTY day as a NULL and the truck
    //     would be written with NO expiry at all.
    await saveAgainAndWait(page, state, form);

    expect(
      insertCallsOf(state, 'transporter_vehicles'),
      'the SECOND Save sent the truck with the empty day',
    ).toEqual([]);
    expect(patchCallsOf(state, 'transporter_vehicles')).toEqual([]);

    // THE REFUSAL IS STILL THE SAME ONE AND THE FORM IS STILL OPEN.
    await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);
    await expect(form).toBeVisible();

    // THE CONTROL OF THE CONTINUATION - the reader writes the day IN FULL.
    await form.locator('input[name="git_expiry"]').fill('2026-12-20');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'transporter_vehicles').length).toBe(1);

    const body = insertCallsOf(state, 'transporter_vehicles')[0].body as {
      git_expiry: unknown;
      git_contingent_expiry: unknown;
    };

    // THE DAY THAT THE READER WROTE IS THE DAY THAT WENT OUT - and the day
    // that he never touched is still a NULL.
    expect(body.git_expiry).toBe('2026-12-20');
    expect(body.git_contingent_expiry).toBeNull();
  });

  test('U5-PARTIAL-DATE: a day that is PARTIAL is refused and NOTHING goes out (the driver)', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add driver$/i }).click();

    const form = page.locator(FORM.driverCreate);

    await expect(form).toHaveCount(1);

    await form.locator('input[name="full_name"]').fill('E2E UI5 Driver Partial');
    await form.locator('input[name="licence_number"]').fill('E2E-LIC-UI5-PARTIAL');

    // A DAY THAT IS A DAY ... AND THEN A DAY THAT IS PARTIAL.
    await partialDay(page, form.locator('input[name="licence_expiry"]'), '2027-07-01');

    // THE SAVE IS REFUSED.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);
    await expect(form).toBeVisible();

    // AND NOTHING WENT OUT.
    expect(insertCallsOf(state, 'transporter_drivers')).toEqual([]);
    expect(patchCallsOf(state, 'transporter_drivers')).toEqual([]);
    expect(
      restCallsOf(state, 'transporter_drivers').filter(
        (call) => call.method === 'POST' || call.method === 'PATCH',
      ),
    ).toEqual([]);

    // THE SECOND SAVE - THE SAME REFUSAL AND NOT ONE WRITE
    //   The reader did not change anything and he saves again: the refusal
    //   comes back and NOTHING goes out.  A second Save that sent the empty
    //   day of the painted control would write a driver with NO expiry.
    await saveAgainAndWait(page, state, form);

    expect(
      insertCallsOf(state, 'transporter_drivers'),
      'the SECOND Save sent the driver with the empty day',
    ).toEqual([]);
    expect(patchCallsOf(state, 'transporter_drivers')).toEqual([]);

    // THE REFUSAL IS STILL THE SAME ONE AND THE FORM IS STILL OPEN.
    await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);
    await expect(form).toBeVisible();

    // THE CONTROL OF THE CONTINUATION - the reader writes the day IN FULL.
    await form.locator('input[name="licence_expiry"]').fill('2027-07-01');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'transporter_drivers').length).toBe(1);

    const body = insertCallsOf(state, 'transporter_drivers')[0].body as {
      licence_expiry: unknown;
    };

    // THE DAY THAT THE READER WROTE IS THE DAY THAT WENT OUT.
    expect(body.licence_expiry).toBe('2027-07-01');
  });

  test('U5-PARTIAL-DATE: the SECOND Save of a truck that is EDITED does not erase the day (the GIT expiry)', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page
      .getByRole('row')
      .filter({ hasText: 'E2E UI5 TRUCK 01' })
      .getByRole('button', { name: /^edit$/i })
      .click();

    const form = page.locator(truckEditForm(TRUCK_UI5_ONE.id));

    await expect(form).toHaveCount(1);

    // A DAY THAT IS A DAY ... AND THEN A DAY THAT IS PARTIAL.
    await partialDay(page, form.locator('input[name="git_expiry"]'), '2026-12-20');

    // THE SAVE IS REFUSED.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);
    await expect(form).toBeVisible();

    expect(patchCallsOf(state, 'transporter_vehicles')).toEqual([]);

    // THE SECOND SAVE - THE REFUSAL OF AN EDIT OF ANOTHER FIELD
    //   The reader changes the INSURER of the policy - a field that has
    //   nothing to do with the day - and he saves again.  The refusal of the
    //   day stays: an edit of another field never clears the flag of a day.
    await form.locator('input[name="git_insurer"]').fill('E2E UI5 Insurer Repeated');

    await saveAgainAndWait(page, state, form);

    expect(
      patchCallsOf(state, 'transporter_vehicles'),
      'the SECOND Save erased the day of the truck',
    ).toEqual([]);

    // THE REFUSAL IS STILL THE SAME ONE AND THE FORM IS STILL OPEN.
    await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);
    await expect(form).toBeVisible();

    // THE ROW OF THE FAKE STILL HOLDS THE DAY THAT IT HELD.
    expect(theTruckOfTheFake(state, TRUCK_UI5_ONE.id).git_expiry).toBe('2026-12-10');

    // THE CONTROL OF THE CONTINUATION - the reader writes the day IN FULL.
    await form.locator('input[name="git_expiry"]').fill('2026-12-20');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'transporter_vehicles').length).toBe(1);

    const body = patchCallsOf(state, 'transporter_vehicles')[0].body as Record<string, unknown>;

    // THE PATCH IS THE PATCH THAT THE READER ASKED FOR - the day that he
    // wrote and the insurer that he changed, and nothing else.
    expect(body).toEqual({ git_insurer: 'E2E UI5 Insurer Repeated', git_expiry: '2026-12-20' });
  });

  test('U5-PARTIAL-DATE: the SECOND Save of a truck that is EDITED does not erase the day (the CONTINGENT expiry)', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page
      .getByRole('row')
      .filter({ hasText: 'E2E UI5 TRUCK 01' })
      .getByRole('button', { name: /^edit$/i })
      .click();

    const form = page.locator(truckEditForm(TRUCK_UI5_ONE.id));

    await expect(form).toHaveCount(1);

    // A DAY THAT IS A DAY ... AND THEN A DAY THAT IS PARTIAL.
    await partialDay(page, form.locator('input[name="git_contingent_expiry"]'), '2026-12-20');

    // THE SAVE IS REFUSED.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);
    await expect(form).toBeVisible();

    expect(patchCallsOf(state, 'transporter_vehicles')).toEqual([]);

    // THE SECOND SAVE - THE SAME REFUSAL AND NOT ONE WRITE
    //   The reader did not change anything and he saves again: the refusal
    //   comes back and NOTHING goes out.  A second Save that sent the empty
    //   day would ERASE the day that the truck of the fake still holds.
    await saveAgainAndWait(page, state, form);

    expect(
      patchCallsOf(state, 'transporter_vehicles'),
      'the SECOND Save erased the day of the truck',
    ).toEqual([]);

    // THE REFUSAL IS STILL THE SAME ONE AND THE FORM IS STILL OPEN.
    await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);
    await expect(form).toBeVisible();

    // THE ROW OF THE FAKE STILL HOLDS THE DAY THAT IT HELD.
    expect(theTruckOfTheFake(state, TRUCK_UI5_ONE.id).git_contingent_expiry).toBe('2027-01-09');

    // THE CONTROL OF THE CONTINUATION - THE READER CLEARS THE DAY ON PURPOSE
    //   The day that the reader COMPLETED and that he cleared with the
    //   KEYBOARD is the deliberate clear of the reader - and a deliberate
    //   clear is a NULL that the reader ASKED for.
    //
    // THE TRUSTED CLEAR OF A READER - a half-typed day cannot be emptied by a key (Chromium fires no event, the value is already ''): the reader completes the day and clears it with the keyboard, and only that trusted clear may carry the NULL (MF-1).
    await form.locator('input[name="git_contingent_expiry"]').fill('2030-01-02');
    await clearStoredDateWithKeyboard(page, form.locator('input[name="git_contingent_expiry"]'));

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'transporter_vehicles').length).toBe(1);

    const body = patchCallsOf(state, 'transporter_vehicles')[0].body as Record<string, unknown>;

    // THE PATCH IS THE CLEAR THAT THE READER ASKED FOR - and nothing else.
    expect(body).toEqual({ git_contingent_expiry: null });
  });

  test('U5-PARTIAL-DATE: the SECOND Save of a driver that is EDITED does not erase the day', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page
      .getByRole('row')
      .filter({ hasText: 'E2E-LIC-UI5-001' })
      .getByRole('button', { name: /^edit$/i })
      .click();

    const form = page.locator(driverEditForm(DRIVER_UI5_ONE.id));

    await expect(form).toHaveCount(1);

    // A DAY THAT IS A DAY ... AND THEN A DAY THAT IS PARTIAL.
    await partialDay(page, form.locator('input[name="licence_expiry"]'), '2027-06-01');

    // THE SAVE IS REFUSED.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);
    await expect(form).toBeVisible();

    expect(patchCallsOf(state, 'transporter_drivers')).toEqual([]);

    // THE SECOND SAVE - THE SAME REFUSAL AND NOT ONE WRITE
    //   The reader did not change anything and he saves again: the refusal
    //   comes back and NOTHING goes out.  A second Save that sent the empty
    //   day would ERASE the day of the licence that the row still holds.
    await saveAgainAndWait(page, state, form);

    expect(
      patchCallsOf(state, 'transporter_drivers'),
      'the SECOND Save erased the day of the licence of the driver',
    ).toEqual([]);

    // THE REFUSAL IS STILL THE SAME ONE AND THE FORM IS STILL OPEN.
    await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);
    await expect(form).toBeVisible();

    // THE ROW OF THE FAKE STILL HOLDS THE DAY THAT IT HELD.
    expect(theDriverOfTheFake(state, DRIVER_UI5_ONE.id).licence_expiry).toBe('2027-06-01');

    // THE CONTROL OF THE CONTINUATION - THE READER CLEARS THE DAY ON PURPOSE
    //   The day that the reader COMPLETED and that he cleared with the
    //   KEYBOARD is the deliberate clear of the reader - and a deliberate
    //   clear is a NULL that the reader ASKED for.
    //
    // THE TRUSTED CLEAR OF A READER - a half-typed day cannot be emptied by a key (Chromium fires no event, the value is already ''): the reader completes the day and clears it with the keyboard, and only that trusted clear may carry the NULL (MF-1).
    await form.locator('input[name="licence_expiry"]').fill('2030-01-02');
    await clearStoredDateWithKeyboard(page, form.locator('input[name="licence_expiry"]'));

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'transporter_drivers').length).toBe(1);

    const body = patchCallsOf(state, 'transporter_drivers')[0].body as Record<string, unknown>;

    // THE PATCH IS THE CLEAR THAT THE READER ASKED FOR - and nothing else.
    expect(body).toEqual({ licence_expiry: null });
  });

  // -------------------------------------------------------------------------
  // U5-PARTIAL-DATE: A REOPENED FORM DOES NOT INHERIT THE DAY OF AN EARLIER
  // FORM.
  //
  // WHAT IS PROVED HERE
  //   The flag of the bad input belongs to the FORM that was open: a form that
  //   is closed throws it away and a form that is opened again starts with a
  //   day that nobody typed in half.  A reader who opens the form of a truck,
  //   types half of a day, is refused and closes the form must be able to
  //   open the form again and to save it - the day of the form that is gone
  //   may not refuse the form that comes.
  //
  // WHY IT IS RED WITH THE CLEANUP OMITTED
  //   The flag of the day survives the Cancel and the flag of the day
  //   survives the open of the next form: the Save of the second form is
  //   refused with the words of a day that the reader typed in half in a form
  //   that is NOT there any more.
  // -------------------------------------------------------------------------
  test('U5-PARTIAL-DATE: a REOPENED form does not inherit the day of an earlier form', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    // THE FIRST FORM - a day that is typed in half and a Save that is refused.
    await page.getByRole('button', { name: /^add truck$/i }).click();

    const form = page.locator(FORM.truckCreate);

    await form.locator('input[name="registration"]').fill('E2E UI5 TRUCK FIRST FORM');

    await partialDay(page, form.locator('input[name="git_expiry"]'), '2026-12-20');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);

    expect(insertCallsOf(state, 'transporter_vehicles')).toEqual([]);

    // THE FORM IS CLOSED - the reader cancels it and NOTHING is written.
    await form.getByRole('button', { name: /^cancel$/i }).click();

    await expect(page.locator(FORM.truckCreate)).toHaveCount(0);

    expect(insertCallsOf(state, 'transporter_vehicles')).toEqual([]);

    // THE SECOND FORM - the same form, opened again.
    await page.getByRole('button', { name: /^add truck$/i }).click();

    const reopened = page.locator(FORM.truckCreate);

    await expect(reopened).toHaveCount(1);

    // THE DAY OF THE SECOND FORM IS A DAY THAT NOBODY TYPED IN HALF - the
    // reader writes the registration and nothing else.
    await reopened.locator('input[name="registration"]').fill('E2E UI5 TRUCK SECOND FORM');

    await reopened.getByRole('button', { name: /^save$/i }).click();

    // THE SECOND FORM GOES OUT - the day of the first form did NOT refuse it.
    await expect.poll(() => insertCallsOf(state, 'transporter_vehicles').length).toBe(1);

    await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(0);

    const body = insertCallsOf(state, 'transporter_vehicles')[0].body as {
      registration: unknown;
      git_expiry: unknown;
    };

    expect(body.registration).toBe('E2E UI5 TRUCK SECOND FORM');
    expect(body.git_expiry).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// U5-CHILD-METADATA: THE TRUCKS AND THE DRIVERS CARRY THEIR ID, THEIR MAKER
// AND THEIR MOMENT AS READ ONLY.
//
// WHAT IS PROVED HERE
//   * the table of the trucks and the table of the drivers carry the columns
//     'Id', 'Created by' and 'Created at' - with the values that the API
//     already reads (id, created_by and created_at) and with the headers that
//     carry the same words;
//   * a metadata that is NULL is shown as the dash of the interface - '-';
//   * the cells are READ ONLY: there is NO control in them.
//
// WHY IT IS RED ON THE BASE
//   The columns are NOT there: the base shows the registration, the policy,
//   the cover and the expiries of the truck and the name, the licence and the
//   phone of the driver - and NOT the id, the maker and the moment of them.
// ---------------------------------------------------------------------------

test.describe('U5-CHILD-METADATA: the metadata of the trucks and of the drivers', () => {
  test('U5-CHILD-METADATA: the tables of the trucks and of the drivers carry the id, the maker and the moment as READ ONLY', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    // A ROW WITHOUT THE METADATA - the dash of the interface.
    state.vehicles = [
      ...state.vehicles,
      {
        id: '88888888-8888-4888-8888-000000000013',
        transporter_id: TRANSPORTER_UI5_ONE.id,
        registration: 'E2E UI5 TRUCK 04',
        git_policy_number: 'E2E-GIT-UI5-004',
        git_insurer: 'E2E UI5 Insurer Four',
        git_cover_limit_zar: '100000.00',
        git_expiry: '2026-12-13',
        git_contingent_expiry: null,
        created_by: null,
        created_at: null,
      },
    ];

    state.drivers = [
      ...state.drivers,
      {
        id: '99999999-9999-4999-8999-000000000013',
        transporter_id: TRANSPORTER_UI5_ONE.id,
        full_name: 'E2E UI5 Driver Delta',
        licence_number: 'E2E-LIC-UI5-004',
        licence_expiry: null,
        phone: null,
        created_by: null,
        created_at: null,
      },
    ];

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    // THE TABLE OF THE TRUCKS.
    const truck = page.locator(`tr[data-id="${TRUCK_UI5_ONE.id}"]`);

    await expect(truck).toHaveCount(1);

    const headOfTheTrucks = await theHeadersOfTheTableOf(truck);

    expect(headOfTheTrucks, 'the table of the trucks has NO column of the id').toContain('Id');
    expect(headOfTheTrucks, 'the table of the trucks has NO column of the maker').toContain(
      'Created by',
    );
    expect(headOfTheTrucks, 'the table of the trucks has NO column of the moment').toContain(
      'Created at',
    );

    await expect(theCellOf(truck, headOfTheTrucks, 'Id')).toHaveText(TRUCK_UI5_ONE.id);
    await expect(theCellOf(truck, headOfTheTrucks, 'Created by')).toHaveText(
      TRUCK_UI5_ONE.created_by as string,
    );
    await expect(theCellOf(truck, headOfTheTrucks, 'Created at')).toHaveText(
      TRUCK_UI5_ONE.created_at as string,
    );

    // THE ROW WITHOUT THE METADATA - THE DASH.
    const truckWithout = page.locator('tr[data-id="88888888-8888-4888-8888-000000000013"]');

    await expect(truckWithout).toHaveCount(1);
    await expect(theCellOf(truckWithout, headOfTheTrucks, 'Created by')).toHaveText(DASH);
    await expect(theCellOf(truckWithout, headOfTheTrucks, 'Created at')).toHaveText(DASH);

    // READ ONLY - there is NO control in the row of the truck.
    await expect(truck.locator('input')).toHaveCount(0);
    await expect(truck.locator('select')).toHaveCount(0);

    // THE TABLE OF THE DRIVERS.
    const driver = page.locator(`tr[data-id="${DRIVER_UI5_ONE.id}"]`);

    await expect(driver).toHaveCount(1);

    const headOfTheDrivers = await theHeadersOfTheTableOf(driver);

    expect(headOfTheDrivers, 'the table of the drivers has NO column of the id').toContain('Id');
    expect(headOfTheDrivers, 'the table of the drivers has NO column of the maker').toContain(
      'Created by',
    );
    expect(headOfTheDrivers, 'the table of the drivers has NO column of the moment').toContain(
      'Created at',
    );

    await expect(theCellOf(driver, headOfTheDrivers, 'Id')).toHaveText(DRIVER_UI5_ONE.id);
    await expect(theCellOf(driver, headOfTheDrivers, 'Created by')).toHaveText(
      DRIVER_UI5_ONE.created_by as string,
    );
    await expect(theCellOf(driver, headOfTheDrivers, 'Created at')).toHaveText(
      DRIVER_UI5_ONE.created_at as string,
    );

    // THE ROW WITHOUT THE METADATA - THE DASH.
    const driverWithout = page.locator('tr[data-id="99999999-9999-4999-8999-000000000013"]');

    await expect(driverWithout).toHaveCount(1);
    await expect(theCellOf(driverWithout, headOfTheDrivers, 'Created by')).toHaveText(DASH);
    await expect(theCellOf(driverWithout, headOfTheDrivers, 'Created at')).toHaveText(DASH);

    // READ ONLY - there is NO control in the row of the driver.
    await expect(driver.locator('input')).toHaveCount(0);
    await expect(driver.locator('select')).toHaveCount(0);
  });
});

// ---------------------------------------------------------------------------
// U5-GIT-ROLLBACK: A REFUSED CHANGE OF THE POLICY LEAVES THE TRUCK EXACTLY AS
// IT WAS.
//
// WHAT IS PROVED HERE
//   * the check of the database refuses the policy of a truck that carries a
//     leg - and the words of the refusal are shown to the reader UNCHANGED;
//   * a REFUSED change moves NOTHING: every field of the truck of the fake is
//     exactly the field of before - and the truck of the screen is the truck
//     of before after a fresh read of the detail;
//   * an ALLOWED change is committed: the new day is the day of the truck of
//     the fake and the day of the screen after a fresh read of the detail.
//
// WHY IT IS RED ON THE BASE
//   The fake of the database writes the fields of the reader on the row of the
//   truck BEFORE it asks the check of the GIT - so a write that the check
//   refuses leaves the truck of the fake CHANGED: the day of the policy is the
//   day that the check refused and the row of the screen shows it after the
//   next read.
// ---------------------------------------------------------------------------

/**
 * Puts a load and a leg in the state of the fake - the leg carries the truck
 * and the day of the delivery of it.
 *
 * @param state   the state of the fake
 * @param truckId the id of the truck of the leg
 * @param mark    the mark of the load and of the leg
 */
function withTheLegOfTheTruck(state: MockState, truckId: string, mark: string): MockState {
  const loadId = `dddddddd-0000-4000-8000-0000000000${mark}`;
  const legId = `eeeeeeee-0000-4000-8000-0000000000${mark}`;

  state.loads = [
    ...state.loads,
    {
      id: loadId,
      loadcon: `E2E UI5 LOAD GIT ${mark}`,
      kind: null,
      status: null,
      notes: null,
      load_value_zar: 100000,
    },
  ];

  state.legs = [
    ...state.legs,
    {
      id: legId,
      load_id: loadId,
      seq: 1,
      status: null,
      delivery_date: THE_DAY_OF_THE_DELIVERY,
      vehicle_id: truckId,
    },
  ];

  return state;
}

test.describe('U5-GIT-ROLLBACK: the check of the GIT of the database', () => {
  test('U5-GIT-ROLLBACK: a refused change of the policy leaves the truck EXACTLY as it was', async ({
    context,
    page,
  }) => {
    const state = withTheLegOfTheTruck(withUi5Rows(freshState()), TRUCK_UI5_ONE.id, '01');

    state.role = 'administration';

    // THE DAY OF THE DATABASE - it is fixed, so that the check of the GIT does
    // not depend on the day of the machine.
    state.todayOfSast = THE_DAY_OF_THE_DATABASE;

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page
      .getByRole('row')
      .filter({ hasText: 'E2E UI5 TRUCK 01' })
      .getByRole('button', { name: /^edit$/i })
      .click();

    const form = page.locator(truckEditForm(TRUCK_UI5_ONE.id));

    await expect(form).toHaveCount(1);

    // THE POLICY THAT THE CHECK OF THE DATABASE REFUSES - the day of the
    // policy is before the day of the database.
    await form.locator('input[name="git_expiry"]').fill(THE_DAY_THAT_IS_REFUSED);
    await form.getByRole('button', { name: /^save$/i }).click();

    // THE WRITE WENT OUT - and the answer of the server was a refusal.
    await expect.poll(() => patchCallsOf(state, 'transporter_vehicles').length).toBe(1);

    // THE WORDS OF THE SERVER - they are shown UNCHANGED.
    await expect(page.getByRole('alert').filter({ hasText: GIT_REFUSAL })).toHaveCount(1);

    // THE ROW OF THE FAKE IS EXACTLY THE ROW OF BEFORE - the refusal moved
    // NOTHING.
    const stored = state.vehicles.find((vehicle) => vehicle.id === TRUCK_UI5_ONE.id);

    expect(stored?.git_expiry, 'the refused write changed the day of the policy').toBe(
      TRUCK_UI5_ONE.git_expiry,
    );
    expect(stored?.git_contingent_expiry).toBe(TRUCK_UI5_ONE.git_contingent_expiry);
    expect(stored?.registration).toBe(TRUCK_UI5_ONE.registration);
    expect(stored?.git_policy_number).toBe(TRUCK_UI5_ONE.git_policy_number);
    expect(stored?.git_insurer).toBe(TRUCK_UI5_ONE.git_insurer);
    expect(stored?.git_cover_limit_zar).toBe(TRUCK_UI5_ONE.git_cover_limit_zar);
    expect(stored?.created_by).toBe(TRUCK_UI5_ONE.created_by);
    expect(stored?.created_at).toBe(TRUCK_UI5_ONE.created_at);
    expect(stored).toEqual(TRUCK_UI5_ONE);

    // A FRESH READ OF THE DETAIL - the truck of the screen is the truck of
    // before.
    await openTransporter(page, TRANSPORTER_UI5_ONE);

    const onScreen = page.locator(`tr[data-id="${TRUCK_UI5_ONE.id}"]`);

    await expect(onScreen).toHaveCount(1);
    await expect(
      onScreen,
      'the truck of the screen carries the day that the check refused',
    ).toContainText(TRUCK_UI5_ONE.git_expiry as string);
    await expect(onScreen).not.toContainText(THE_DAY_THAT_IS_REFUSED);
  });

  test('U5-GIT-ROLLBACK: a change that the check of the database ALLOWS is committed', async ({
    context,
    page,
  }) => {
    const state = withTheLegOfTheTruck(withUi5Rows(freshState()), TRUCK_UI5_TWO.id, '02');

    state.role = 'administration';

    state.todayOfSast = THE_DAY_OF_THE_DATABASE;

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page
      .getByRole('row')
      .filter({ hasText: 'E2E UI5 TRUCK 02' })
      .getByRole('button', { name: /^edit$/i })
      .click();

    const form = page.locator(truckEditForm(TRUCK_UI5_TWO.id));

    await expect(form).toHaveCount(1);

    // THE DAY THAT THE CHECK OF THE DATABASE ALLOWS - it is after the day of
    // the database and after the day of the delivery of the leg.
    await form.locator('input[name="git_expiry"]').fill(THE_DAY_THAT_IS_ALLOWED);
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'transporter_vehicles').length).toBe(1);

    // NO REFUSAL - the form is gone and the write is the day of the truck.
    await expect(page.getByRole('alert').filter({ hasText: GIT_REFUSAL })).toHaveCount(0);
    await expect(form).toHaveCount(0);

    const stored = state.vehicles.find((vehicle) => vehicle.id === TRUCK_UI5_TWO.id);

    expect(stored?.git_expiry).toBe(THE_DAY_THAT_IS_ALLOWED);

    // A FRESH READ OF THE DETAIL - the day of the screen is the day of the
    // write.
    await openTransporter(page, TRANSPORTER_UI5_ONE);

    const onScreen = page.locator(`tr[data-id="${TRUCK_UI5_TWO.id}"]`);

    await expect(onScreen).toHaveCount(1);
    await expect(onScreen).toContainText(THE_DAY_THAT_IS_ALLOWED);
  });
});

// ---------------------------------------------------------------------------
// U5-EMPTY-DAY: A DAY THAT WAS TYPED INTO AN EMPTY CONTROL (PR21, MF-1)
//
// WHAT IS PROVED HERE
//   * a day that is typed into an EMPTY control of the browser is refused with
//     the words of the interface;
//   * the SECOND Save of the SAME form is refused with the SAME words;
//   * NO write goes out while the refusal stands - no POST and no PATCH;
//   * the row of the truck and the row of the driver keep the day that they
//     held: a refusal never erases a day and never writes a NULL that the
//     reader never asked for.
//
// THE DAY OF AN EMPTY CONTROL
//   The digit of the day is typed into a control that is EMPTY: the value of
//   the control stays '' and the control alone says that it has the bad input.
//   Chromium fires NO input event for that digit - and the flag of the bad
//   input of the day is therefore never heard.
//
// THE VARIANTS
//   * the control that was EMPTY - the CREATE of a truck and of a driver;
//   * the control that was CLEARED FIRST - the EDIT of a truck and of a
//     driver: the reader cleared the day on purpose and typed one segment of
//     a day into the empty control.
//
// THE CONTROLS OF THE CONTINUATION
//   Every test of this block ends with the reader who writes the day IN FULL
//   and saves: a fix that refuses FOREVER would fail here.
// ---------------------------------------------------------------------------

test.describe('U5-EMPTY-DAY: a day that was typed into an EMPTY control of the browser', () => {
  test.use({ locale: 'en-US' });

  test('U5-EMPTY-DAY: the truck that is EDITED keeps its GIT expiry (the control was cleared first)', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page
      .getByRole('row')
      .filter({ hasText: 'E2E UI5 TRUCK 01' })
      .getByRole('button', { name: /^edit$/i })
      .click();

    const form = page.locator(truckEditForm(TRUCK_UI5_ONE.id));

    await expect(form).toHaveCount(1);

    // THE DAY IS TYPED INTO THE EMPTY CONTROL - the control is cleared first.
    await partialDayFromEmpty(page, form.locator('input[name="git_expiry"]'), true);

    // THE FIRST SAVE IS REFUSED.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);
    await expect(form).toBeVisible();

    // AND NOTHING WENT OUT.
    expect(businessWrites(state)).toEqual([]);

    // THE SECOND SAVE - THE SAME REFUSAL AND NOT ONE WRITE
    //   The reader did not change anything and he saves again: the refusal
    //   comes back and NOTHING goes out.  A second Save that only asks the
    //   painted control - a control that is empty and that has NO bad input
    //   any more - would send the EMPTY day as a NULL and the truck would be
    //   written with NO expiry at all.
    await saveAgainAndWait(page, state, form);

    expect(
      patchCallsOf(state, 'transporter_vehicles'),
      'the SECOND Save erased the day of the truck',
    ).toEqual([]);
    expect(businessWrites(state)).toEqual([]);

    await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);
    await expect(form).toBeVisible();

    // THE ROW OF THE FAKE STILL HOLDS THE DAY THAT IT HELD.
    expect(theTruckOfTheFake(state, TRUCK_UI5_ONE.id).git_expiry).toBe('2026-12-10');

    // THE CONTROL OF THE CONTINUATION - the reader writes the day IN FULL.
    await form.locator('input[name="git_expiry"]').fill('2026-12-20');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'transporter_vehicles').length).toBe(1);

    const body = patchCallsOf(state, 'transporter_vehicles')[0].body as Record<string, unknown>;

    // THE PATCH IS THE PATCH THAT THE READER ASKED FOR - the day that he
    // wrote and nothing else.
    expect(body).toEqual({ git_expiry: '2026-12-20' });
  });

  test('U5-EMPTY-DAY: the truck that is EDITED keeps its CONTINGENT expiry (the control was cleared first)', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page
      .getByRole('row')
      .filter({ hasText: 'E2E UI5 TRUCK 01' })
      .getByRole('button', { name: /^edit$/i })
      .click();

    const form = page.locator(truckEditForm(TRUCK_UI5_ONE.id));

    await expect(form).toHaveCount(1);

    // THE DAY IS TYPED INTO THE EMPTY CONTROL - the control is cleared first.
    await partialDayFromEmpty(page, form.locator('input[name="git_contingent_expiry"]'), true);

    // THE FIRST SAVE IS REFUSED.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);
    await expect(form).toBeVisible();

    // AND NOTHING WENT OUT.
    expect(businessWrites(state)).toEqual([]);

    // THE SECOND SAVE - THE SAME REFUSAL AND NOT ONE WRITE.
    await saveAgainAndWait(page, state, form);

    expect(
      patchCallsOf(state, 'transporter_vehicles'),
      'the SECOND Save erased the contingent day of the truck',
    ).toEqual([]);
    expect(businessWrites(state)).toEqual([]);

    await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);
    await expect(form).toBeVisible();

    // THE ROW OF THE FAKE STILL HOLDS THE DAY THAT IT HELD.
    expect(theTruckOfTheFake(state, TRUCK_UI5_ONE.id).git_contingent_expiry).toBe('2027-01-09');

    // THE CONTROL OF THE CONTINUATION - the reader writes the day IN FULL.
    await form.locator('input[name="git_contingent_expiry"]').fill('2026-12-20');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'transporter_vehicles').length).toBe(1);

    const body = patchCallsOf(state, 'transporter_vehicles')[0].body as Record<string, unknown>;

    // THE PATCH IS THE PATCH THAT THE READER ASKED FOR - the day that he
    // wrote and nothing else.
    expect(body).toEqual({ git_contingent_expiry: '2026-12-20' });
  });

  test('U5-EMPTY-DAY: the driver that is EDITED keeps the expiry of his licence (the control was cleared first)', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page
      .getByRole('row')
      .filter({ hasText: 'E2E-LIC-UI5-001' })
      .getByRole('button', { name: /^edit$/i })
      .click();

    const form = page.locator(driverEditForm(DRIVER_UI5_ONE.id));

    await expect(form).toHaveCount(1);

    // THE DAY IS TYPED INTO THE EMPTY CONTROL - the control is cleared first.
    await partialDayFromEmpty(page, form.locator('input[name="licence_expiry"]'), true);

    // THE FIRST SAVE IS REFUSED.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);
    await expect(form).toBeVisible();

    // AND NOTHING WENT OUT.
    expect(businessWrites(state)).toEqual([]);

    // THE SECOND SAVE - THE SAME REFUSAL AND NOT ONE WRITE.
    await saveAgainAndWait(page, state, form);

    expect(
      patchCallsOf(state, 'transporter_drivers'),
      'the SECOND Save erased the day of the licence of the driver',
    ).toEqual([]);
    expect(businessWrites(state)).toEqual([]);

    await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);
    await expect(form).toBeVisible();

    // THE ROW OF THE FAKE STILL HOLDS THE DAY THAT IT HELD.
    expect(theDriverOfTheFake(state, DRIVER_UI5_ONE.id).licence_expiry).toBe('2027-06-01');

    // THE CONTROL OF THE CONTINUATION - the reader writes the day IN FULL.
    await form.locator('input[name="licence_expiry"]').fill('2027-07-01');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'transporter_drivers').length).toBe(1);

    const body = patchCallsOf(state, 'transporter_drivers')[0].body as Record<string, unknown>;

    // THE PATCH IS THE PATCH THAT THE READER ASKED FOR - the day that he
    // wrote and nothing else.
    expect(body).toEqual({ licence_expiry: '2027-07-01' });
  });

  test('U5-EMPTY-DAY: the truck that is CREATED is not written with an empty day (the control was EMPTY)', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add truck$/i }).click();

    const form = page.locator(FORM.truckCreate);

    await expect(form).toHaveCount(1);

    await form.locator('input[name="registration"]').fill('E2E UI5 TRUCK EMPTY DAY');

    // THE DAY IS TYPED INTO THE EMPTY CONTROL - the control was empty.
    await partialDayFromEmpty(page, form.locator('input[name="git_expiry"]'), false);

    // THE FIRST SAVE IS REFUSED.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);
    await expect(form).toBeVisible();

    // AND NOTHING WENT OUT - not a row and not a NULL that clears the day of
    // a row that the reader never asked to clear.
    expect(businessWrites(state)).toEqual([]);

    // THE SECOND SAVE - THE SAME REFUSAL AND NOT ONE WRITE.
    await saveAgainAndWait(page, state, form);

    expect(
      insertCallsOf(state, 'transporter_vehicles'),
      'the SECOND Save sent the truck with the empty day',
    ).toEqual([]);
    expect(businessWrites(state)).toEqual([]);

    await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);
    await expect(form).toBeVisible();

    // THE CONTROL OF THE CONTINUATION - the reader writes the day IN FULL.
    await form.locator('input[name="git_expiry"]').fill('2026-12-20');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'transporter_vehicles').length).toBe(1);

    const body = insertCallsOf(state, 'transporter_vehicles')[0].body as Record<string, unknown>;

    // THE DAY THAT THE READER WROTE IS THE DAY THAT WENT OUT.
    expect(body.git_expiry).toBe('2026-12-20');
  });

  test('U5-EMPTY-DAY: the truck that is CREATED is not written with an empty day (the control was cleared first)', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add truck$/i }).click();

    const form = page.locator(FORM.truckCreate);

    await expect(form).toHaveCount(1);

    await form.locator('input[name="registration"]').fill('E2E UI5 TRUCK CLEARED DAY');

    // THE DAY IS TYPED INTO THE EMPTY CONTROL - the control is cleared first.
    await partialDayFromEmpty(page, form.locator('input[name="git_expiry"]'), true);

    // THE FIRST SAVE IS REFUSED.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);
    await expect(form).toBeVisible();

    // AND NOTHING WENT OUT.
    expect(businessWrites(state)).toEqual([]);

    // THE SECOND SAVE - THE SAME REFUSAL AND NOT ONE WRITE.
    await saveAgainAndWait(page, state, form);

    expect(
      insertCallsOf(state, 'transporter_vehicles'),
      'the SECOND Save sent the truck with the empty day',
    ).toEqual([]);
    expect(businessWrites(state)).toEqual([]);

    await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);
    await expect(form).toBeVisible();

    // THE CONTROL OF THE CONTINUATION - the reader writes the day IN FULL.
    await form.locator('input[name="git_expiry"]').fill('2026-12-20');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'transporter_vehicles').length).toBe(1);

    const body = insertCallsOf(state, 'transporter_vehicles')[0].body as Record<string, unknown>;

    // THE DAY THAT THE READER WROTE IS THE DAY THAT WENT OUT.
    expect(body.git_expiry).toBe('2026-12-20');
  });

  test('U5-EMPTY-DAY: the driver that is CREATED is not written with an empty day (the control was EMPTY)', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add driver$/i }).click();

    const form = page.locator(FORM.driverCreate);

    await expect(form).toHaveCount(1);

    await form.locator('input[name="full_name"]').fill('E2E UI5 Driver Empty Day');
    await form.locator('input[name="licence_number"]').fill('E2E-LIC-UI5-EMPTY-DAY');

    // THE DAY IS TYPED INTO THE EMPTY CONTROL - the control was empty.
    await partialDayFromEmpty(page, form.locator('input[name="licence_expiry"]'), false);

    // THE FIRST SAVE IS REFUSED.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);
    await expect(form).toBeVisible();

    // AND NOTHING WENT OUT.
    expect(businessWrites(state)).toEqual([]);

    // THE SECOND SAVE - THE SAME REFUSAL AND NOT ONE WRITE.
    await saveAgainAndWait(page, state, form);

    expect(
      insertCallsOf(state, 'transporter_drivers'),
      'the SECOND Save sent the driver with the empty day',
    ).toEqual([]);
    expect(businessWrites(state)).toEqual([]);

    await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);
    await expect(form).toBeVisible();

    // THE CONTROL OF THE CONTINUATION - the reader writes the day IN FULL.
    await form.locator('input[name="licence_expiry"]').fill('2027-07-01');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'transporter_drivers').length).toBe(1);

    const body = insertCallsOf(state, 'transporter_drivers')[0].body as Record<string, unknown>;

    // THE DAY THAT THE READER WROTE IS THE DAY THAT WENT OUT.
    expect(body.licence_expiry).toBe('2027-07-01');
  });

  test('U5-EMPTY-DAY: the driver that is CREATED is not written with an empty day (the control was cleared first)', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add driver$/i }).click();

    const form = page.locator(FORM.driverCreate);

    await expect(form).toHaveCount(1);

    await form.locator('input[name="full_name"]').fill('E2E UI5 Driver Cleared Day');
    await form.locator('input[name="licence_number"]').fill('E2E-LIC-UI5-CLEARED-DAY');

    // THE DAY IS TYPED INTO THE EMPTY CONTROL - the control is cleared first.
    await partialDayFromEmpty(page, form.locator('input[name="licence_expiry"]'), true);

    // THE FIRST SAVE IS REFUSED.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);
    await expect(form).toBeVisible();

    // AND NOTHING WENT OUT.
    expect(businessWrites(state)).toEqual([]);

    // THE SECOND SAVE - THE SAME REFUSAL AND NOT ONE WRITE.
    await saveAgainAndWait(page, state, form);

    expect(
      insertCallsOf(state, 'transporter_drivers'),
      'the SECOND Save sent the driver with the empty day',
    ).toEqual([]);
    expect(businessWrites(state)).toEqual([]);

    await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);
    await expect(form).toBeVisible();

    // THE CONTROL OF THE CONTINUATION - the reader writes the day IN FULL.
    await form.locator('input[name="licence_expiry"]').fill('2027-07-01');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'transporter_drivers').length).toBe(1);

    const body = insertCallsOf(state, 'transporter_drivers')[0].body as Record<string, unknown>;

    // THE DAY THAT THE READER WROTE IS THE DAY THAT WENT OUT.
    expect(body.licence_expiry).toBe('2027-07-01');
  });

  // -------------------------------------------------------------------------
  // U5-EMPTY-DAY: THE INPUT EVENT THAT DID NOTHING (SF-A)
  //
  // WHAT IS PROVED HERE
  //   A day that was typed in half keeps its refusal when the browser sends an
  //   event that says NOTHING: the event of a script is NOT the typing of the
  //   reader and it may never throw the refusal of the day away.
  //
  // WHY THE DAY IS TYPED IN HALF FROM A WHOLE DAY
  //   The flag of the bad input is heard only when the browser sends an
  //   input event - and the digit of a day in an empty control sends none.
  //   This test types the day in half from a WHOLE day, so that the flag is
  //   there at the head of the branch - and the refusal is the one that the
  //   reader earned.
  // -------------------------------------------------------------------------
  test('U5-EMPTY-DAY: an input event that did NOTHING does not clear the refusal of the day', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page
      .getByRole('row')
      .filter({ hasText: 'E2E UI5 TRUCK 01' })
      .getByRole('button', { name: /^edit$/i })
      .click();

    const form = page.locator(truckEditForm(TRUCK_UI5_ONE.id));

    await expect(form).toHaveCount(1);

    // A DAY THAT IS A DAY ... AND THEN A DAY THAT IS PARTIAL.
    await partialDay(page, form.locator('input[name="git_expiry"]'), '2026-12-20');

    // THE FIRST SAVE IS REFUSED.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);
    await expect(form).toBeVisible();

    expect(patchCallsOf(state, 'transporter_vehicles')).toEqual([]);

    // THE EVENT OF A SCRIPT - an input event that says NOTHING and that the
    // browser never sent: the control is blank and the event carries no day.
    await form.locator('input[name="git_expiry"]').evaluate((node) => {
      node.dispatchEvent(new Event('input', { bubbles: true }));
    });

    // THE SECOND SAVE - THE SAME REFUSAL AND NOT ONE WRITE.
    await saveAgainAndWait(page, state, form);

    expect(
      patchCallsOf(state, 'transporter_vehicles'),
      'the event that did NOTHING erased the day of the truck',
    ).toEqual([]);
    expect(businessWrites(state)).toEqual([]);

    await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);
    await expect(form).toBeVisible();

    // THE ROW OF THE FAKE STILL HOLDS THE DAY THAT IT HELD.
    expect(theTruckOfTheFake(state, TRUCK_UI5_ONE.id).git_expiry).toBe('2026-12-10');

    // THE CONTROL OF THE CONTINUATION - the reader writes the day IN FULL.
    await form.locator('input[name="git_expiry"]').fill('2026-12-20');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'transporter_vehicles').length).toBe(1);

    const body = patchCallsOf(state, 'transporter_vehicles')[0].body as Record<string, unknown>;

    // THE PATCH IS THE PATCH THAT THE READER ASKED FOR.
    expect(body).toEqual({ git_expiry: '2026-12-20' });
  });
});

// ---------------------------------------------------------------------------
// SF-B: THE REPAINT MAY NOT COMMIT A DAY OVER THE REFUSAL THAT IS STORED.
//
// THE WHAT IS PROVED HERE
//   The app puts a page on the screen with `clear(app)`: the page that is on
//   the screen is removed and the BROWSER commits the controls that go away -
//   it writes a whole day back into a control of the browser and the control
//   says that it has NO bad input any more.  That commit is NOT the typing of
//   the reader and it may never throw the flag of the bad input away.
//
//   The guards of the app (`if (painting) return;` in the handler of the
//   typing) are the defence against it - and they are proved HERE with an
//   event that is sent SYNCHRONOUSLY, while the page goes away: the wrapper
//   of the prototype of the DOM does exactly what the browser does.
//
// THESE TESTS ARE CHARACTERIZATION TESTS
//   They are GREEN on the head of the branch - the product is right - and
//   they are RED with the guard removed (N5 and N15 of the plan of the round
//   two).  They are NOT the proof of a failure of the product.
//
// THE WRAPPER OF THE TEST
//   The wrapper changes NOTHING of the app: there is no hook in it and there
//   will never be one.  The prototype of the DOM is put back in the `finally`
//   of the test, whatever the test does.
// ---------------------------------------------------------------------------

/**
 * Makes the browser COMMIT the control of the day that goes away - the way it
 * commits it when the page is replaced.
 *
 * THE COMMIT OF THE BROWSER
 *   The app removes the page that is on the screen with `removeChild`: the
 *   wrapper of the test sends the event of the browser SYNCHRONOUSLY, while
 *   the page goes away - the control of the day is given a WHOLE day and an
 *   input event that bubbles is sent to it.
 *
 *   THE WHOLE DAY AND NOT A BLANK ONE
 *     A blank event would already be pinned by the rule of the clear and it
 *     could not tell the guard of the paint from the rule of the clear: only
 *     a whole day clears the flag of the bad input - and only the guard of
 *     the paint keeps it when the commit of the browser comes.
 *
 * @param page the page of the browser
 * @param name the name of the control of the day
 * @param day  the whole day that the browser commits
 */
async function commitTheControlThatGoesAway(page: Page, name: string, day: string): Promise<void> {
  await page.evaluate(
    ({ name: field, day: whole }) => {
      const original = Node.prototype.removeChild;
      const counter = { commits: 0 };

      const state = window as unknown as {
        __commitOfTheBrowser?: { commits: number };
        __restoreOfTheBrowser?: () => void;
      };

      state.__commitOfTheBrowser = counter;

      Node.prototype.removeChild = function <T extends Node>(this: Node, child: T): T {
        const element = child as unknown as Element;

        const control =
          typeof element.querySelector === 'function'
            ? (element.querySelector(`input[name="${field}"]`) as HTMLInputElement | null)
            : null;

        if (control !== null) {
          counter.commits += 1;

          control.value = whole;
          control.dispatchEvent(new Event('input', { bubbles: true }));
        }

        return original.call(this, child) as T;
      };

      state.__restoreOfTheBrowser = () => {
        Node.prototype.removeChild = original;
      };
    },
    { name, day },
  );
}

/**
 * The number of the commits of the browser that the wrapper of the test did.
 *
 * @param page the page of the browser
 * @returns the number of the commits - -1 when the wrapper was never installed
 */
async function theCommitsOfTheBrowser(page: Page): Promise<number> {
  return page.evaluate(() => {
    const state = window as unknown as { __commitOfTheBrowser?: { commits: number } };

    return state.__commitOfTheBrowser?.commits ?? -1;
  });
}

/**
 * Puts the prototype of the DOM back - the wrapper of the test goes away.
 *
 * @param page the page of the browser
 */
async function restoreThePrototypes(page: Page): Promise<void> {
  await page.evaluate(() => {
    const state = window as unknown as { __restoreOfTheBrowser?: () => void };

    if (typeof state.__restoreOfTheBrowser === 'function') state.__restoreOfTheBrowser();
  });
}

test.describe('SF-B: the repaint of the page may not commit a day over the refusal', () => {
  test('SF-B: the repaint of the page may not commit a day over the refusal of a truck', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page
      .getByRole('row')
      .filter({ hasText: 'E2E UI5 TRUCK 01' })
      .getByRole('button', { name: /^edit$/i })
      .click();

    const form = page.locator(truckEditForm(TRUCK_UI5_ONE.id));

    await expect(form).toHaveCount(1);

    // A DAY THAT IS A DAY ... AND THEN A DAY THAT IS PARTIAL - the flag of the
    // bad input is in the draft of the form.
    await partialDay(page, form.locator('input[name="git_expiry"]'), '2026-12-20');

    // THE BROWSER COMMITS THE CONTROL THAT GOES AWAY - the wrapper of the
    // prototype of the DOM, in the page of the browser.
    await commitTheControlThatGoesAway(page, 'git_expiry', '2027-01-15');

    try {
      // THE SAVE IS REFUSED - and the refusal paints the page again.
      await saveAgainAndWait(page, state, form);

      await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);
      await expect(form).toBeVisible();

      // THE COMMIT REALLY RAN - the paint of the refusal committed the control
      // that went away.
      expect(
        await theCommitsOfTheBrowser(page),
        'the paint of the refusal did NOT commit the control that went away',
      ).toBeGreaterThan(0);

      // AND NOTHING WENT OUT.
      expect(patchCallsOf(state, 'transporter_vehicles')).toEqual([]);
      expect(insertCallsOf(state, 'transporter_vehicles')).toEqual([]);

      // THE SECOND SAVE - THE SAME REFUSAL AND NOT ONE WRITE.
      //   The commit of the browser may NOT have thrown the flag of the bad
      //   input away: the day that was typed in half is still refused and the
      //   day of the row is still the day that it was.
      await saveAgainAndWait(page, state, form);

      expect(
        patchCallsOf(state, 'transporter_vehicles'),
        'the SECOND Save wrote the truck over the refusal that is stored',
      ).toEqual([]);
      expect(insertCallsOf(state, 'transporter_vehicles')).toEqual([]);
      expect(businessWrites(state)).toEqual([]);

      await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);
      await expect(form).toBeVisible();

      // THE ROW OF THE FAKE STILL HOLDS THE DAY THAT IT HELD.
      expect(theTruckOfTheFake(state, TRUCK_UI5_ONE.id).git_expiry).toBe('2026-12-10');
    } finally {
      await restoreThePrototypes(page);
    }
  });

  test('SF-B: the repaint of the page may not commit a day over the refusal of a driver', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page
      .getByRole('row')
      .filter({ hasText: 'E2E-LIC-UI5-001' })
      .getByRole('button', { name: /^edit$/i })
      .click();

    const form = page.locator(driverEditForm(DRIVER_UI5_ONE.id));

    await expect(form).toHaveCount(1);

    // A DAY THAT IS A DAY ... AND THEN A DAY THAT IS PARTIAL - the flag of the
    // bad input is in the draft of the form.
    await partialDay(page, form.locator('input[name="licence_expiry"]'), '2027-07-01');

    // THE BROWSER COMMITS THE CONTROL THAT GOES AWAY - the wrapper of the
    // prototype of the DOM, in the page of the browser.
    await commitTheControlThatGoesAway(page, 'licence_expiry', '2028-03-03');

    try {
      // THE SAVE IS REFUSED - and the refusal paints the page again.
      await saveAgainAndWait(page, state, form);

      await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);
      await expect(form).toBeVisible();

      // THE COMMIT REALLY RAN - the paint of the refusal committed the control
      // that went away.
      expect(
        await theCommitsOfTheBrowser(page),
        'the paint of the refusal did NOT commit the control that went away',
      ).toBeGreaterThan(0);

      // AND NOTHING WENT OUT.
      expect(patchCallsOf(state, 'transporter_drivers')).toEqual([]);
      expect(insertCallsOf(state, 'transporter_drivers')).toEqual([]);

      // THE SECOND SAVE - THE SAME REFUSAL AND NOT ONE WRITE.
      //   The commit of the browser may NOT have thrown the flag of the bad
      //   input away: the day that was typed in half is still refused and the
      //   day of the row is still the day that it was.
      await saveAgainAndWait(page, state, form);

      expect(
        patchCallsOf(state, 'transporter_drivers'),
        'the SECOND Save wrote the driver over the refusal that is stored',
      ).toEqual([]);
      expect(insertCallsOf(state, 'transporter_drivers')).toEqual([]);
      expect(businessWrites(state)).toEqual([]);

      await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);
      await expect(form).toBeVisible();

      // THE ROW OF THE FAKE STILL HOLDS THE DAY THAT IT HELD.
      expect(theDriverOfTheFake(state, DRIVER_UI5_ONE.id).licence_expiry).toBe('2027-06-01');
    } finally {
      await restoreThePrototypes(page);
    }
  });
});

// ---------------------------------------------------------------------------
// PR22-D7 (SF-1): A DAY THAT WAS TYPED IN HALF SURVIVES THE REPAINT OF THE
// TAB - THE FORMS OF THE EDIT OF UI-5.
//
// WHAT IS PROVED HERE
//   * a day that was typed in half into an EMPTY control of the browser is
//     STILL REFUSED after the tab went away and came back;
//   * the repaint of the tab really happened and it really built the control
//     of the day again - the control that comes knows NOTHING of the day that
//     the reader typed in half;
//   * the FIRST Save after that repaint is refused and NOT ONE write goes out;
//   * the SECOND Save after that repaint is refused as well - the refusal is
//     not a moment of the screen;
//   * the row of the truck and the row of the driver keep the day that they
//     held: a repaint never writes a NULL that the reader never asked for;
//   * a day that is written IN FULL after the refusal is written - the refusal
//     is never stuck.
//
// THE DAY OF THE TAB
//   The SDK of Supabase listens for "visibilitychange" and paints the screen
//   again when the tab comes back: the reader did NOTHING and the screen was
//   painted without him.  The paint builds the control of the day again and
//   the control that comes has NO bad input any more - the evidence of the
//   day that was typed in half was in the control that went away.
//
// THE VARIANTS
//   * no other field was typed - the day is the only thing that the reader
//     touched;
//   * another field was typed - the reader typed a field of the business as
//     well and the write that must not go out would carry that field too.
//
// THE RED OF THIS BLOCK
//   The FIRST Save after the repaint is NOT refused and it writes a NULL over
//   the day of the row: the day that the reader typed in half is forgotten
//   when the screen is painted again.
// ---------------------------------------------------------------------------

/**
 * Marks the control of the day that is on the screen NOW.
 *
 * THE MARK IS THE PROOF OF THE REPAINT
 *   The mark is an attribute of the element that is on the screen: when the
 *   app paints the screen again, the element that carried the mark is gone
 *   and the control that comes is a NEW element.  A test that waits for a
 *   control WITHOUT the mark waits for a PAINT and not for a moment of time.
 *
 * @param control the control of the day
 */
async function markTheControlOfTheDay(control: Locator): Promise<void> {
  await control.evaluate((node) => {
    node.setAttribute('data-pr22-old-day', 'marked');
  });
}

/**
 * Waits for the control of the day that the paint of the screen brought - a
 * control that is NOT the control that the reader typed in half.
 *
 * @param page the page of the browser
 * @param name the name of the control of the day
 * @returns the control that the paint brought
 */
async function theControlOfTheDayAfterTheRepaint(page: Page, name: string): Promise<Locator> {
  const replacement = page.locator(`input[name="${name}"]:not([data-pr22-old-day])`);

  await expect(
    replacement,
    'the screen was NOT painted again - the control of the day is the old one',
  ).toHaveCount(1);

  return replacement;
}

/**
 * Proves that a day that was typed in half SURVIVES the repaint of the
 * screen that the tab switch caused.
 *
 * THE REPAINT IS NOT A SAVE
 *   The tab goes away and comes back and the SDK of Supabase paints the
 *   screen again - and the paint builds the control of the day again: the
 *   control that comes knows NOTHING of the day that the reader typed in
 *   half.  The evidence of that day was in the control that went away - and
 *   the first Save after the repaint is the save that may NOT write the NULL
 *   that the reader never asked for.
 *
 * @param page   the page of the browser
 * @param state  the state of the fake
 * @param form   the form of the reader
 * @param day    the name of the control of the day
 * @param writes the writes of the table of the day that went out
 */
async function theDayIsRefusedAfterTheRepaintOfTheTab(
  page: Page,
  state: MockState,
  form: Locator,
  day: string,
  writes: () => unknown[],
): Promise<void> {
  // THE MARK OF THE CONTROL THAT IS ON THE SCREEN NOW.
  await markTheControlOfTheDay(form.locator(`input[name="${day}"]`));

  // THE READS OF THE FAKE - the paint of the screen reads the screen again.
  const reads = state.requests.length;

  // THE TAB GOES AWAY AND COMES BACK - the paint is NOT a Save.
  await switchTab(page);

  // THE CONTROL THAT THE PAINT BROUGHT - it is NOT the control that the
  // reader typed in half and it says NOTHING that is wrong.
  const replacement = await theControlOfTheDayAfterTheRepaint(page, day);

  await expect(replacement).toHaveValue('');

  expect(
    await replacement.evaluate((node) => (node as HTMLInputElement).validity.badInput),
    'the control that the paint brought still says that it has the bad input',
  ).toBe(false);

  // THE PAINT WAS A REAL PAINT - the app read the screen again.
  expect(
    state.requests.length,
    'the tab switch did NOT paint the screen again',
  ).toBeGreaterThan(reads);

  // THE FIRST SAVE AFTER THE REPAINT IS REFUSED - and NOTHING goes out.
  await saveAndWait(page, state, form);

  expect(
    writes(),
    'the FIRST Save after the repaint of the tab sent a write that the reader never asked for',
  ).toEqual([]);

  await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);
  await expect(form).toBeVisible();

  // THE SECOND SAVE - THE SAME REFUSAL AND NOT ONE WRITE.
  await saveAgainAndWait(page, state, form);

  expect(
    writes(),
    'the SECOND Save after the repaint of the tab sent a write that the reader never asked for',
  ).toEqual([]);

  await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);
  await expect(form).toBeVisible();
}

test.describe('PR22-D7: a day that was typed in half survives the repaint of the tab (the forms of the EDIT)', () => {
  test.use({ locale: 'en-US' });

  test('PR22-D7: the GIT expiry of the truck that is EDITED (no other field was typed)', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page
      .getByRole('row')
      .filter({ hasText: 'E2E UI5 TRUCK 01' })
      .getByRole('button', { name: /^edit$/i })
      .click();

    const form = page.locator(truckEditForm(TRUCK_UI5_ONE.id));

    await expect(form).toHaveCount(1);

    // THE DAY IS TYPED IN HALF INTO THE EMPTY CONTROL - the control is cleared
    // first and ONE digit is typed: the browser fires NO input event for it.
    await partialDayFromEmpty(page, form.locator('input[name="git_expiry"]'), true);

    // THE TAB GOES AWAY AND COMES BACK - the screen is painted again and the
    // first Save may NOT write a NULL over the day of the truck.
    await theDayIsRefusedAfterTheRepaintOfTheTab(
      page,
      state,
      form,
      'git_expiry',
      () => patchCallsOf(state, 'transporter_vehicles'),
    );

    // NOTHING WENT OUT AT ALL.
    expect(businessWrites(state)).toEqual([]);

    // THE ROW OF THE FAKE STILL HOLDS THE DAY THAT IT HELD.
    expect(theTruckOfTheFake(state, TRUCK_UI5_ONE.id).git_expiry).toBe('2026-12-10');

    // THE CONTROL OF THE CONTINUATION - the reader writes the day IN FULL.
    await form.locator('input[name="git_expiry"]').fill('2026-12-20');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'transporter_vehicles').length).toBe(1);

    const body = patchCallsOf(state, 'transporter_vehicles')[0].body as Record<string, unknown>;

    // THE PATCH IS THE PATCH THAT THE READER ASKED FOR - the day that he
    // wrote and nothing else.
    expect(body).toEqual({ git_expiry: '2026-12-20' });
  });

  test('PR22-D7: the GIT expiry of the truck that is EDITED (another field was typed)', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page
      .getByRole('row')
      .filter({ hasText: 'E2E UI5 TRUCK 01' })
      .getByRole('button', { name: /^edit$/i })
      .click();

    const form = page.locator(truckEditForm(TRUCK_UI5_ONE.id));

    await expect(form).toHaveCount(1);

    // ANOTHER FIELD OF THE BUSINESS - the reader typed it as well.
    await form.locator('input[name="registration"]').fill('E2E UI5 TRUCK 01 PAINTED');

    // THE DAY IS TYPED IN HALF INTO THE EMPTY CONTROL - the control is cleared
    // first and ONE digit is typed: the browser fires NO input event for it.
    await partialDayFromEmpty(page, form.locator('input[name="git_expiry"]'), true);

    // THE TAB GOES AWAY AND COMES BACK - the screen is painted again and the
    // first Save may NOT write a NULL over the day of the truck.
    await theDayIsRefusedAfterTheRepaintOfTheTab(
      page,
      state,
      form,
      'git_expiry',
      () => patchCallsOf(state, 'transporter_vehicles'),
    );

    // NOTHING WENT OUT AT ALL.
    expect(businessWrites(state)).toEqual([]);

    // THE ROW OF THE FAKE STILL HOLDS THE DAY THAT IT HELD.
    expect(theTruckOfTheFake(state, TRUCK_UI5_ONE.id).git_expiry).toBe('2026-12-10');
    expect(theTruckOfTheFake(state, TRUCK_UI5_ONE.id).registration).toBe('E2E UI5 TRUCK 01');

    // THE CONTROL OF THE CONTINUATION - the reader writes the day IN FULL.
    await form.locator('input[name="git_expiry"]').fill('2026-12-20');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'transporter_vehicles').length).toBe(1);

    const body = patchCallsOf(state, 'transporter_vehicles')[0].body as Record<string, unknown>;

    // THE PATCH IS THE PATCH THAT THE READER ASKED FOR - the day that he
    // wrote and the field that he typed and nothing else.
    expect(body).toEqual({ registration: 'E2E UI5 TRUCK 01 PAINTED', git_expiry: '2026-12-20' });
  });

  test('PR22-D7: the CONTINGENT expiry of the truck that is EDITED (no other field was typed)', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page
      .getByRole('row')
      .filter({ hasText: 'E2E UI5 TRUCK 01' })
      .getByRole('button', { name: /^edit$/i })
      .click();

    const form = page.locator(truckEditForm(TRUCK_UI5_ONE.id));

    await expect(form).toHaveCount(1);

    // THE DAY IS TYPED IN HALF INTO THE EMPTY CONTROL - the control is cleared
    // first and ONE digit is typed: the browser fires NO input event for it.
    await partialDayFromEmpty(page, form.locator('input[name="git_contingent_expiry"]'), true);

    // THE TAB GOES AWAY AND COMES BACK - the screen is painted again and the
    // first Save may NOT write a NULL over the day of the truck.
    await theDayIsRefusedAfterTheRepaintOfTheTab(
      page,
      state,
      form,
      'git_contingent_expiry',
      () => patchCallsOf(state, 'transporter_vehicles'),
    );

    // NOTHING WENT OUT AT ALL.
    expect(businessWrites(state)).toEqual([]);

    // THE ROW OF THE FAKE STILL HOLDS THE DAY THAT IT HELD.
    expect(theTruckOfTheFake(state, TRUCK_UI5_ONE.id).git_contingent_expiry).toBe('2027-01-09');

    // THE CONTROL OF THE CONTINUATION - the reader writes the day IN FULL.
    await form.locator('input[name="git_contingent_expiry"]').fill('2026-12-20');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'transporter_vehicles').length).toBe(1);

    const body = patchCallsOf(state, 'transporter_vehicles')[0].body as Record<string, unknown>;

    // THE PATCH IS THE PATCH THAT THE READER ASKED FOR - the day that he
    // wrote and nothing else.
    expect(body).toEqual({ git_contingent_expiry: '2026-12-20' });
  });

  test('PR22-D7: the CONTINGENT expiry of the truck that is EDITED (another field was typed)', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page
      .getByRole('row')
      .filter({ hasText: 'E2E UI5 TRUCK 01' })
      .getByRole('button', { name: /^edit$/i })
      .click();

    const form = page.locator(truckEditForm(TRUCK_UI5_ONE.id));

    await expect(form).toHaveCount(1);

    // ANOTHER FIELD OF THE BUSINESS - the reader typed it as well.
    await form.locator('input[name="registration"]').fill('E2E UI5 TRUCK 01 PAINTED');

    // THE DAY IS TYPED IN HALF INTO THE EMPTY CONTROL - the control is cleared
    // first and ONE digit is typed: the browser fires NO input event for it.
    await partialDayFromEmpty(page, form.locator('input[name="git_contingent_expiry"]'), true);

    // THE TAB GOES AWAY AND COMES BACK - the screen is painted again and the
    // first Save may NOT write a NULL over the day of the truck.
    await theDayIsRefusedAfterTheRepaintOfTheTab(
      page,
      state,
      form,
      'git_contingent_expiry',
      () => patchCallsOf(state, 'transporter_vehicles'),
    );

    // NOTHING WENT OUT AT ALL.
    expect(businessWrites(state)).toEqual([]);

    // THE ROW OF THE FAKE STILL HOLDS THE DAY THAT IT HELD.
    expect(theTruckOfTheFake(state, TRUCK_UI5_ONE.id).git_contingent_expiry).toBe('2027-01-09');
    expect(theTruckOfTheFake(state, TRUCK_UI5_ONE.id).registration).toBe('E2E UI5 TRUCK 01');

    // THE CONTROL OF THE CONTINUATION - the reader writes the day IN FULL.
    await form.locator('input[name="git_contingent_expiry"]').fill('2026-12-20');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'transporter_vehicles').length).toBe(1);

    const body = patchCallsOf(state, 'transporter_vehicles')[0].body as Record<string, unknown>;

    // THE PATCH IS THE PATCH THAT THE READER ASKED FOR - the day that he
    // wrote and the field that he typed and nothing else.
    expect(body).toEqual({ registration: 'E2E UI5 TRUCK 01 PAINTED', git_contingent_expiry: '2026-12-20' });
  });

  test('PR22-D7: the expiry of the licence of the driver that is EDITED (no other field was typed)', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page
      .getByRole('row')
      .filter({ hasText: 'E2E-LIC-UI5-001' })
      .getByRole('button', { name: /^edit$/i })
      .click();

    const form = page.locator(driverEditForm(DRIVER_UI5_ONE.id));

    await expect(form).toHaveCount(1);

    // THE DAY IS TYPED IN HALF INTO THE EMPTY CONTROL - the control is cleared
    // first and ONE digit is typed: the browser fires NO input event for it.
    await partialDayFromEmpty(page, form.locator('input[name="licence_expiry"]'), true);

    // THE TAB GOES AWAY AND COMES BACK - the screen is painted again and the
    // first Save may NOT write a NULL over the day of the licence.
    await theDayIsRefusedAfterTheRepaintOfTheTab(
      page,
      state,
      form,
      'licence_expiry',
      () => patchCallsOf(state, 'transporter_drivers'),
    );

    // NOTHING WENT OUT AT ALL.
    expect(businessWrites(state)).toEqual([]);

    // THE ROW OF THE FAKE STILL HOLDS THE DAY THAT IT HELD.
    expect(theDriverOfTheFake(state, DRIVER_UI5_ONE.id).licence_expiry).toBe('2027-06-01');

    // THE CONTROL OF THE CONTINUATION - the reader writes the day IN FULL.
    await form.locator('input[name="licence_expiry"]').fill('2027-07-01');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'transporter_drivers').length).toBe(1);

    const body = patchCallsOf(state, 'transporter_drivers')[0].body as Record<string, unknown>;

    // THE PATCH IS THE PATCH THAT THE READER ASKED FOR - the day that he
    // wrote and nothing else.
    expect(body).toEqual({ licence_expiry: '2027-07-01' });
  });

  test('PR22-D7: the expiry of the licence of the driver that is EDITED (another field was typed)', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page
      .getByRole('row')
      .filter({ hasText: 'E2E-LIC-UI5-001' })
      .getByRole('button', { name: /^edit$/i })
      .click();

    const form = page.locator(driverEditForm(DRIVER_UI5_ONE.id));

    await expect(form).toHaveCount(1);

    // ANOTHER FIELD OF THE BUSINESS - the reader typed it as well.
    await form.locator('input[name="full_name"]').fill('E2E UI5 Driver Alpha PAINTED');

    // THE DAY IS TYPED IN HALF INTO THE EMPTY CONTROL - the control is cleared
    // first and ONE digit is typed: the browser fires NO input event for it.
    await partialDayFromEmpty(page, form.locator('input[name="licence_expiry"]'), true);

    // THE TAB GOES AWAY AND COMES BACK - the screen is painted again and the
    // first Save may NOT write a NULL over the day of the licence.
    await theDayIsRefusedAfterTheRepaintOfTheTab(
      page,
      state,
      form,
      'licence_expiry',
      () => patchCallsOf(state, 'transporter_drivers'),
    );

    // NOTHING WENT OUT AT ALL.
    expect(businessWrites(state)).toEqual([]);

    // THE ROW OF THE FAKE STILL HOLDS THE DAY THAT IT HELD.
    expect(theDriverOfTheFake(state, DRIVER_UI5_ONE.id).licence_expiry).toBe('2027-06-01');
    expect(theDriverOfTheFake(state, DRIVER_UI5_ONE.id).full_name).toBe('E2E UI5 Driver Alpha');

    // THE CONTROL OF THE CONTINUATION - the reader writes the day IN FULL.
    await form.locator('input[name="licence_expiry"]').fill('2027-07-01');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'transporter_drivers').length).toBe(1);

    const body = patchCallsOf(state, 'transporter_drivers')[0].body as Record<string, unknown>;

    // THE PATCH IS THE PATCH THAT THE READER ASKED FOR - the day that he
    // wrote and the field that he typed and nothing else.
    expect(body).toEqual({ full_name: 'E2E UI5 Driver Alpha PAINTED', licence_expiry: '2027-07-01' });
  });
});

// ---------------------------------------------------------------------------
// PR22-D8 (SF-1): A DAY THAT WAS TYPED IN HALF SURVIVES THE REPAINT OF THE
// TAB - THE FORMS OF THE CREATE OF UI-5.
//
// WHAT IS PROVED HERE
//   * a day that was typed in half into an EMPTY control of the browser is
//     STILL REFUSED after the tab went away and came back;
//   * the repaint of the tab really happened and it really built the control
//     of the day again - the control that comes knows NOTHING of the day that
//     the reader typed in half;
//   * the FIRST Save after that repaint is refused and NOT ONE row is written;
//   * the SECOND Save after that repaint is refused as well - the refusal is
//     not a moment of the screen;
//   * a day that is written IN FULL after the refusal is written - the refusal
//     is never stuck - and the row that goes out carries THAT day.
//
// THE DAY OF THE TAB
//   The SDK of Supabase listens for "visibilitychange" and paints the screen
//   again when the tab comes back: the reader did NOTHING and the screen was
//   painted without him.  The paint builds the control of the day again and
//   the control that comes has NO bad input any more - the evidence of the
//   day that was typed in half was in the control that went away.
//
// THE VARIANTS
//   * no other field was typed - the reader typed the fields that the form
//     needs and NOTHING else;
//   * another field was typed - the reader typed one field more and the row
//     that must not go out would carry that field too.
//
// THE RED OF THIS BLOCK
//   The FIRST Save after the repaint is NOT refused and it writes a row with
//   a NULL day: the day that the reader typed in half is forgotten when the
//   screen is painted again.
// ---------------------------------------------------------------------------

test.describe('PR22-D8: a day that was typed in half survives the repaint of the tab (the forms of the CREATE)', () => {
  test.use({ locale: 'en-US' });

  test('PR22-D8: the GIT expiry of the truck that is CREATED (no other field was typed)', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add truck$/i }).click();

    const form = page.locator(FORM.truckCreate);

    await expect(form).toHaveCount(1);

    // THE REGISTRATION - the field that the form needs to be good.
    await form.locator('input[name="registration"]').fill('E2E UI5 TRUCK REPAINTED');

    // THE DAY IS TYPED IN HALF INTO THE EMPTY CONTROL - the control was empty
    // and ONE digit is typed: the browser fires NO input event for it.
    await partialDayFromEmpty(page, form.locator('input[name="git_expiry"]'), false);

    // THE TAB GOES AWAY AND COMES BACK - the screen is painted again and the
    // first Save may NOT write a row with a NULL day.
    await theDayIsRefusedAfterTheRepaintOfTheTab(
      page,
      state,
      form,
      'git_expiry',
      () => insertCallsOf(state, 'transporter_vehicles'),
    );

    // NOTHING WENT OUT AT ALL.
    expect(businessWrites(state)).toEqual([]);

    // THE CONTROL OF THE CONTINUATION - the reader writes the day IN FULL.
    await form.locator('input[name="git_expiry"]').fill('2026-12-20');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'transporter_vehicles').length).toBe(1);

    const body = insertCallsOf(state, 'transporter_vehicles')[0].body as Record<string, unknown>;

    // THE ROW THAT WENT OUT - the day that the reader wrote is IN the row.
    expect(body).toEqual({
      transporter_id: TRANSPORTER_UI5_ONE.id,
      registration: 'E2E UI5 TRUCK REPAINTED',
      git_policy_number: null,
      git_insurer: null,
      git_expiry: '2026-12-20',
      git_contingent_expiry: null,
    });
  });

  test('PR22-D8: the GIT expiry of the truck that is CREATED (another field was typed)', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add truck$/i }).click();

    const form = page.locator(FORM.truckCreate);

    await expect(form).toHaveCount(1);

    // THE REGISTRATION - the field that the form needs to be good.
    await form.locator('input[name="registration"]').fill('E2E UI5 TRUCK REPAINTED');

    // ANOTHER FIELD OF THE BUSINESS - the reader typed it as well.
    await form.locator('input[name="git_insurer"]').fill('E2E UI5 Insurer PAINTED');

    // THE DAY IS TYPED IN HALF INTO THE EMPTY CONTROL - the control was empty
    // and ONE digit is typed: the browser fires NO input event for it.
    await partialDayFromEmpty(page, form.locator('input[name="git_expiry"]'), false);

    // THE TAB GOES AWAY AND COMES BACK - the screen is painted again and the
    // first Save may NOT write a row with a NULL day.
    await theDayIsRefusedAfterTheRepaintOfTheTab(
      page,
      state,
      form,
      'git_expiry',
      () => insertCallsOf(state, 'transporter_vehicles'),
    );

    // NOTHING WENT OUT AT ALL.
    expect(businessWrites(state)).toEqual([]);

    // THE CONTROL OF THE CONTINUATION - the reader writes the day IN FULL.
    await form.locator('input[name="git_expiry"]').fill('2026-12-20');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'transporter_vehicles').length).toBe(1);

    const body = insertCallsOf(state, 'transporter_vehicles')[0].body as Record<string, unknown>;

    // THE ROW THAT WENT OUT - the day that the reader wrote is IN the row.
    expect(body).toEqual({
      transporter_id: TRANSPORTER_UI5_ONE.id,
      registration: 'E2E UI5 TRUCK REPAINTED',
      git_policy_number: null,
      git_insurer: 'E2E UI5 Insurer PAINTED',
      git_expiry: '2026-12-20',
      git_contingent_expiry: null,
    });
  });

  test('PR22-D8: the CONTINGENT expiry of the truck that is CREATED (no other field was typed)', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add truck$/i }).click();

    const form = page.locator(FORM.truckCreate);

    await expect(form).toHaveCount(1);

    // THE REGISTRATION - the field that the form needs to be good.
    await form.locator('input[name="registration"]').fill('E2E UI5 TRUCK REPAINTED');

    // THE DAY IS TYPED IN HALF INTO THE EMPTY CONTROL - the control was empty
    // and ONE digit is typed: the browser fires NO input event for it.
    await partialDayFromEmpty(page, form.locator('input[name="git_contingent_expiry"]'), false);

    // THE TAB GOES AWAY AND COMES BACK - the screen is painted again and the
    // first Save may NOT write a row with a NULL day.
    await theDayIsRefusedAfterTheRepaintOfTheTab(
      page,
      state,
      form,
      'git_contingent_expiry',
      () => insertCallsOf(state, 'transporter_vehicles'),
    );

    // NOTHING WENT OUT AT ALL.
    expect(businessWrites(state)).toEqual([]);

    // THE CONTROL OF THE CONTINUATION - the reader writes the day IN FULL.
    await form.locator('input[name="git_contingent_expiry"]').fill('2026-12-20');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'transporter_vehicles').length).toBe(1);

    const body = insertCallsOf(state, 'transporter_vehicles')[0].body as Record<string, unknown>;

    // THE ROW THAT WENT OUT - the day that the reader wrote is IN the row.
    expect(body).toEqual({
      transporter_id: TRANSPORTER_UI5_ONE.id,
      registration: 'E2E UI5 TRUCK REPAINTED',
      git_policy_number: null,
      git_insurer: null,
      git_expiry: null,
      git_contingent_expiry: '2026-12-20',
    });
  });

  test('PR22-D8: the CONTINGENT expiry of the truck that is CREATED (another field was typed)', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add truck$/i }).click();

    const form = page.locator(FORM.truckCreate);

    await expect(form).toHaveCount(1);

    // THE REGISTRATION - the field that the form needs to be good.
    await form.locator('input[name="registration"]').fill('E2E UI5 TRUCK REPAINTED');

    // ANOTHER FIELD OF THE BUSINESS - the reader typed it as well.
    await form.locator('input[name="git_insurer"]').fill('E2E UI5 Insurer PAINTED');

    // THE DAY IS TYPED IN HALF INTO THE EMPTY CONTROL - the control was empty
    // and ONE digit is typed: the browser fires NO input event for it.
    await partialDayFromEmpty(page, form.locator('input[name="git_contingent_expiry"]'), false);

    // THE TAB GOES AWAY AND COMES BACK - the screen is painted again and the
    // first Save may NOT write a row with a NULL day.
    await theDayIsRefusedAfterTheRepaintOfTheTab(
      page,
      state,
      form,
      'git_contingent_expiry',
      () => insertCallsOf(state, 'transporter_vehicles'),
    );

    // NOTHING WENT OUT AT ALL.
    expect(businessWrites(state)).toEqual([]);

    // THE CONTROL OF THE CONTINUATION - the reader writes the day IN FULL.
    await form.locator('input[name="git_contingent_expiry"]').fill('2026-12-20');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'transporter_vehicles').length).toBe(1);

    const body = insertCallsOf(state, 'transporter_vehicles')[0].body as Record<string, unknown>;

    // THE ROW THAT WENT OUT - the day that the reader wrote is IN the row.
    expect(body).toEqual({
      transporter_id: TRANSPORTER_UI5_ONE.id,
      registration: 'E2E UI5 TRUCK REPAINTED',
      git_policy_number: null,
      git_insurer: 'E2E UI5 Insurer PAINTED',
      git_expiry: null,
      git_contingent_expiry: '2026-12-20',
    });
  });

  test('PR22-D8: the expiry of the licence of the driver that is CREATED (no other field was typed)', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add driver$/i }).click();

    const form = page.locator(FORM.driverCreate);

    await expect(form).toHaveCount(1);

    // THE FIELDS THAT THE FORM NEEDS TO BE GOOD.
    await form.locator('input[name="full_name"]').fill('E2E UI5 Driver REPAINTED');
    await form.locator('input[name="licence_number"]').fill('E2E-LIC-UI5-REPAINTED');

    // THE DAY IS TYPED IN HALF INTO THE EMPTY CONTROL - the control was empty
    // and ONE digit is typed: the browser fires NO input event for it.
    await partialDayFromEmpty(page, form.locator('input[name="licence_expiry"]'), false);

    // THE TAB GOES AWAY AND COMES BACK - the screen is painted again and the
    // first Save may NOT write a row with a NULL day.
    await theDayIsRefusedAfterTheRepaintOfTheTab(
      page,
      state,
      form,
      'licence_expiry',
      () => insertCallsOf(state, 'transporter_drivers'),
    );

    // NOTHING WENT OUT AT ALL.
    expect(businessWrites(state)).toEqual([]);

    // THE CONTROL OF THE CONTINUATION - the reader writes the day IN FULL.
    await form.locator('input[name="licence_expiry"]').fill('2027-07-01');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'transporter_drivers').length).toBe(1);

    const body = insertCallsOf(state, 'transporter_drivers')[0].body as Record<string, unknown>;

    // THE ROW THAT WENT OUT - the day that the reader wrote is IN the row.
    expect(body).toEqual({
      transporter_id: TRANSPORTER_UI5_ONE.id,
      full_name: 'E2E UI5 Driver REPAINTED',
      licence_number: 'E2E-LIC-UI5-REPAINTED',
      licence_expiry: '2027-07-01',
      phone: null,
    });
  });

  test('PR22-D8: the expiry of the licence of the driver that is CREATED (another field was typed)', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add driver$/i }).click();

    const form = page.locator(FORM.driverCreate);

    await expect(form).toHaveCount(1);

    // THE FIELDS THAT THE FORM NEEDS TO BE GOOD.
    await form.locator('input[name="full_name"]').fill('E2E UI5 Driver REPAINTED');
    await form.locator('input[name="licence_number"]').fill('E2E-LIC-UI5-REPAINTED');

    // ANOTHER FIELD OF THE BUSINESS - the reader typed it as well.
    await form.locator('input[name="phone"]').fill('0800000099');

    // THE DAY IS TYPED IN HALF INTO THE EMPTY CONTROL - the control was empty
    // and ONE digit is typed: the browser fires NO input event for it.
    await partialDayFromEmpty(page, form.locator('input[name="licence_expiry"]'), false);

    // THE TAB GOES AWAY AND COMES BACK - the screen is painted again and the
    // first Save may NOT write a row with a NULL day.
    await theDayIsRefusedAfterTheRepaintOfTheTab(
      page,
      state,
      form,
      'licence_expiry',
      () => insertCallsOf(state, 'transporter_drivers'),
    );

    // NOTHING WENT OUT AT ALL.
    expect(businessWrites(state)).toEqual([]);

    // THE CONTROL OF THE CONTINUATION - the reader writes the day IN FULL.
    await form.locator('input[name="licence_expiry"]').fill('2027-07-01');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'transporter_drivers').length).toBe(1);

    const body = insertCallsOf(state, 'transporter_drivers')[0].body as Record<string, unknown>;

    // THE ROW THAT WENT OUT - the day that the reader wrote is IN the row.
    expect(body).toEqual({
      transporter_id: TRANSPORTER_UI5_ONE.id,
      full_name: 'E2E UI5 Driver REPAINTED',
      licence_number: 'E2E-LIC-UI5-REPAINTED',
      licence_expiry: '2027-07-01',
      phone: '0800000099',
    });
  });
});

// ---------------------------------------------------------------------------
// PR22-D9 (SF-3): THE FLAG OF THE DAY SURVIVES THE REPAINT OF THE TAB THAT IS
// NOT A SAVE.
//
// WHAT IS PROVED HERE
//   * a day that was typed in half OUT OF A WHOLE DAY is STILL REFUSED after the
//     tab went away and came back and the screen was painted again;
//   * the repaint of the tab really happened and it really built the control of
//     the day again - the control that comes knows NOTHING of the day that the
//     reader typed in half;
//   * the FIRST Save after that repaint is refused and NOT ONE write goes out;
//   * the SECOND Save after that repaint is refused as well - the refusal is
//     not a moment of the screen;
//   * the row of the truck, of the driver and the list of the fake keep what
//     they held: a repaint never writes a day that the reader never asked for.
//
// THE DAY THAT CAME FROM A WHOLE DAY
//   The day that was typed into an EMPTY control of the browser fires NO event
//   at all: the flag of the bad input is heard only at the Save (that is the
//   block of D7 and of D8).  Here the day comes from a WHOLE day that the
//   keyboard took back: the browser fires the event of the typing and the flag
//   of the bad input is heard THERE - in the draft of the form.  The draft is
//   the state of the interface and the state survives the repaint of the tab.
//
// THE HELPER OF D7 IS USED HERE
//   The helper of the block of D7 - the day is refused after the repaint of the
//   tab - is the proof of the repaint, the proof of the two refusals and the
//   proof of the silence of the fake.  It is used AS IT IS and NOTHING of it is
//   weakened here.
//
// THESE TESTS ARE CHARACTERIZATION TESTS
//   They are GREEN on the head of the branch: the product is right and the
//   draft of the form keeps the flag of the day across the repaint of the tab.
//   They are RED with the mutant N8 - the mutant that forces the flag of the
//   browser to `false` in the two places where the form of UI-5 reads it
//   (web/src/views/transporters.ts:266 and :288): with that mutant the draft
//   NEVER holds the flag, the FIRST Save writes a day that the reader never
//   asked for and the refusal never comes.
//
//   THEY ARE NOT THE PROOF OF A FAILURE OF THE PRODUCT: they are NOT red on the
//   unchanged main and claiming that would be false.
// ---------------------------------------------------------------------------

test.describe('PR22-D9: the flag of the day survives the repaint of the tab that is not a Save', () => {
  test.use({ locale: 'en-US' });

  test('PR22-D9: the GIT expiry of the truck that is EDITED keeps its refusal across the repaint of the tab', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page
      .getByRole('row')
      .filter({ hasText: 'E2E UI5 TRUCK 01' })
      .getByRole('button', { name: /^edit$/i })
      .click();

    const form = page.locator(truckEditForm(TRUCK_UI5_ONE.id));

    await expect(form).toHaveCount(1);

    // A DAY THAT IS A DAY ... AND THEN A DAY THAT IS PARTIAL - the browser
    // fires the event of the typing and the flag of the bad input is in the
    // draft of the form.
    await partialDay(page, form.locator('input[name="git_expiry"]'), '2026-12-20');

    // THE TAB GOES AWAY AND COMES BACK - the paint is NOT a Save and the flag
    // of the day is in the draft of the form: the first Save may NOT write a
    // day that the reader never asked for.
    await theDayIsRefusedAfterTheRepaintOfTheTab(
      page,
      state,
      form,
      'git_expiry',
      () => patchCallsOf(state, 'transporter_vehicles'),
    );

    // NOTHING WENT OUT AT ALL.
    expect(businessWrites(state)).toEqual([]);

    // THE ROW OF THE FAKE STILL HOLDS THE DAY THAT IT HELD.
    expect(theTruckOfTheFake(state, TRUCK_UI5_ONE.id).git_expiry).toBe('2026-12-10');
  });

  test('PR22-D9: the CONTINGENT expiry of the truck that is EDITED keeps its refusal across the repaint of the tab', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page
      .getByRole('row')
      .filter({ hasText: 'E2E UI5 TRUCK 01' })
      .getByRole('button', { name: /^edit$/i })
      .click();

    const form = page.locator(truckEditForm(TRUCK_UI5_ONE.id));

    await expect(form).toHaveCount(1);

    // A DAY THAT IS A DAY ... AND THEN A DAY THAT IS PARTIAL - the browser
    // fires the event of the typing and the flag of the bad input is in the
    // draft of the form.
    await partialDay(page, form.locator('input[name="git_contingent_expiry"]'), '2026-12-20');

    // THE TAB GOES AWAY AND COMES BACK - the paint is NOT a Save and the flag
    // of the day is in the draft of the form: the first Save may NOT write a
    // day that the reader never asked for.
    await theDayIsRefusedAfterTheRepaintOfTheTab(
      page,
      state,
      form,
      'git_contingent_expiry',
      () => patchCallsOf(state, 'transporter_vehicles'),
    );

    // NOTHING WENT OUT AT ALL.
    expect(businessWrites(state)).toEqual([]);

    // THE ROW OF THE FAKE STILL HOLDS THE DAY THAT IT HELD.
    expect(theTruckOfTheFake(state, TRUCK_UI5_ONE.id).git_contingent_expiry).toBe('2027-01-09');
  });

  test('PR22-D9: the expiry of the licence of the driver that is EDITED keeps its refusal across the repaint of the tab', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page
      .getByRole('row')
      .filter({ hasText: 'E2E-LIC-UI5-001' })
      .getByRole('button', { name: /^edit$/i })
      .click();

    const form = page.locator(driverEditForm(DRIVER_UI5_ONE.id));

    await expect(form).toHaveCount(1);

    // A DAY THAT IS A DAY ... AND THEN A DAY THAT IS PARTIAL - the browser
    // fires the event of the typing and the flag of the bad input is in the
    // draft of the form.
    await partialDay(page, form.locator('input[name="licence_expiry"]'), '2027-07-01');

    // THE TAB GOES AWAY AND COMES BACK - the paint is NOT a Save and the flag
    // of the day is in the draft of the form: the first Save may NOT write a
    // day that the reader never asked for.
    await theDayIsRefusedAfterTheRepaintOfTheTab(
      page,
      state,
      form,
      'licence_expiry',
      () => patchCallsOf(state, 'transporter_drivers'),
    );

    // NOTHING WENT OUT AT ALL.
    expect(businessWrites(state)).toEqual([]);

    // THE ROW OF THE FAKE STILL HOLDS THE DAY THAT IT HELD.
    expect(theDriverOfTheFake(state, DRIVER_UI5_ONE.id).licence_expiry).toBe('2027-06-01');
  });

  test('PR22-D9: the GIT expiry of the truck that is CREATED is not written across the repaint of the tab', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add truck$/i }).click();

    const form = page.locator(FORM.truckCreate);

    await expect(form).toHaveCount(1);

    // THE REGISTRATION - the field that the form needs to be good.
    await form.locator('input[name="registration"]').fill('E2E UI5 TRUCK PINNED');

    // A DAY THAT IS A DAY ... AND THEN A DAY THAT IS PARTIAL - the browser
    // fires the event of the typing and the flag of the bad input is in the
    // draft of the form.
    await partialDay(page, form.locator('input[name="git_expiry"]'), '2026-12-20');

    // THE TAB GOES AWAY AND COMES BACK - the paint is NOT a Save and the flag
    // of the day is in the draft of the form: the first Save may NOT write a
    // row with a day that the reader never asked for.
    await theDayIsRefusedAfterTheRepaintOfTheTab(
      page,
      state,
      form,
      'git_expiry',
      () => insertCallsOf(state, 'transporter_vehicles'),
    );

    // NOTHING WENT OUT AT ALL.
    expect(businessWrites(state)).toEqual([]);

    // AND NO ROW OF THE FAKE WAS MADE.
    expect(insertCallsOf(state, 'transporter_vehicles')).toEqual([]);
  });

  test('PR22-D9: the CONTINGENT expiry of the truck that is CREATED is not written across the repaint of the tab', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add truck$/i }).click();

    const form = page.locator(FORM.truckCreate);

    await expect(form).toHaveCount(1);

    // THE REGISTRATION - the field that the form needs to be good.
    await form.locator('input[name="registration"]').fill('E2E UI5 TRUCK PINNED');

    // A DAY THAT IS A DAY ... AND THEN A DAY THAT IS PARTIAL - the browser
    // fires the event of the typing and the flag of the bad input is in the
    // draft of the form.
    await partialDay(page, form.locator('input[name="git_contingent_expiry"]'), '2026-12-20');

    // THE TAB GOES AWAY AND COMES BACK - the paint is NOT a Save and the flag
    // of the day is in the draft of the form: the first Save may NOT write a
    // row with a day that the reader never asked for.
    await theDayIsRefusedAfterTheRepaintOfTheTab(
      page,
      state,
      form,
      'git_contingent_expiry',
      () => insertCallsOf(state, 'transporter_vehicles'),
    );

    // NOTHING WENT OUT AT ALL.
    expect(businessWrites(state)).toEqual([]);

    // AND NO ROW OF THE FAKE WAS MADE.
    expect(insertCallsOf(state, 'transporter_vehicles')).toEqual([]);
  });

  test('PR22-D9: the expiry of the licence of the driver that is CREATED is not written across the repaint of the tab', async ({
    context,
    page,
  }) => {
    const state = withUi5Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTransporter(page, TRANSPORTER_UI5_ONE);

    await page.getByRole('button', { name: /^add driver$/i }).click();

    const form = page.locator(FORM.driverCreate);

    await expect(form).toHaveCount(1);

    // THE FIELDS THAT THE FORM NEEDS TO BE GOOD.
    await form.locator('input[name="full_name"]').fill('E2E UI5 Driver PINNED');
    await form.locator('input[name="licence_number"]').fill('E2E-LIC-UI5-PINNED');

    // A DAY THAT IS A DAY ... AND THEN A DAY THAT IS PARTIAL - the browser
    // fires the event of the typing and the flag of the bad input is in the
    // draft of the form.
    await partialDay(page, form.locator('input[name="licence_expiry"]'), '2027-07-01');

    // THE TAB GOES AWAY AND COMES BACK - the paint is NOT a Save and the flag
    // of the day is in the draft of the form: the first Save may NOT write a
    // row with a day that the reader never asked for.
    await theDayIsRefusedAfterTheRepaintOfTheTab(
      page,
      state,
      form,
      'licence_expiry',
      () => insertCallsOf(state, 'transporter_drivers'),
    );

    // NOTHING WENT OUT AT ALL.
    expect(businessWrites(state)).toEqual([]);

    // AND NO ROW OF THE FAKE WAS MADE.
    expect(insertCallsOf(state, 'transporter_drivers')).toEqual([]);
  });
});
