import {
  expect,
  test,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test';

// ---------------------------------------------------------------------------
// The end-to-end tests of UI-5 - the transporters, the trucks and the drivers.
//
// THEY RUN AGAINST THE PREVIEW, NOT IN CI: they need a real Supabase Auth (the
// build project of Supabase, synthetic data only) and the preview of the
// interface.  Tommy runs them by hand against the preview with the
// credentials of the environment.
//
// THE ENVIRONMENT - the ONLY variables that are read:
//   E2E_BASE_URL                            the address of the preview
//   E2E_<ROLE>_EMAIL / E2E_<ROLE>_PASSWORD   the test user of a role
//   with ROLE in OPERATIONS, MANAGEMENT, FINANCE, ADMINISTRATION
//   E2E_SUPABASE_URL                        the address of the project - PUBLIC
//   E2E_SUPABASE_ANON_KEY                   the public key of the project
//
// A test whose variables are missing SKIPS itself.  No credential is ever
// printed and no credential is ever written to a file.
//
// THE CONTRACT OF THE INTERFACE - the same contract as the mocked tests:
//   * the list of the transporters is /transporters and the detail of a
//     transporter is /transporters/<uuid>;
//   * the list of the GIT of the next thirty days is /transporters/git-expiry
//     and ONLY operations may read it - the office roles that follow the
//     address are sent to /transporters;
//   * the buttons are 'Create transporter', 'Add truck', 'Add driver', 'Edit',
//     'Save', 'Cancel' and 'Open';
//   * the forms carry data-form = transporter-create | transporter-edit |
//     truck-create | truck-edit:<id> | driver-create | driver-edit:<id>;
//   * the fields of the forms carry the names of the columns of the database;
//   * every form is sent with the button that says "Save";
//   * the refusal of the database is shown in a box with the role "alert".
//
// THE SEED
//   The rows of the tests are the rows of web/e2e/seed.sql:
//   * 'E2E UI5 Transporter' - a SYNTHETIC transporter with SIX trucks (the
//     truck of yesterday, the truck of today, the truck of the tenth day, the
//     truck of the thirtieth day, the truck of the thirty-first day and the
//     truck without an expiry) and with ONE driver.
//
// THE TESTS ARE REPEATABLE
//   Every row that a test creates carries the moment of the run in its name or
//   in its code: a second run on the same data never fights with the first
//   one.  The tests never delete anything - there is no delete.
//
// THE ROWS OF THE DATABASE ARE READ WITH THE SESSION OF THE READER
//   The proofs of the RLS and of the server-stamped fields talk to PostgREST
//   from INSIDE the browser with the session of the reader: the token never
//   leaves the browser and no credential is ever printed.
//
// THE TWO REFUSALS OF THE DATABASE - THEY ARE NOT THE SAME
//   The INSERT of a reader is refused with the WORDS of the policy: the
//   policy of the insert restricts with WITH CHECK, and the answer of
//   PostgREST is HTTP 403 with the code 42501.
//
//   The UPDATE of a reader is refused SILENTLY: the policy of the update
//   restricts with USING, so the row of a reader is NOT in the set of the rows
//   that the update may touch.  The update touches NOTHING and the answer of
//   PostgREST is HTTP 200 with an empty list - the request asks for the rows
//   that were touched.  An empty list IS the refusal of the update, and the
//   rows that the reader reads afterwards are the rows of before.
//
//   The one exception is the UPDATE of a TRANSPORTER by finance: the USING of
//   the policy of the update holds finance, so the row is touched - and the
//   guard of the database refuses every field of the business with
//   'approval refused: finance may only confirm the payment schedule of a
//   transporter'.
// ---------------------------------------------------------------------------

const ROLES = ['OPERATIONS', 'MANAGEMENT', 'FINANCE', 'ADMINISTRATION'] as const;
type Role = (typeof ROLES)[number];

/** The roles that may write the transporters, the trucks and the drivers. */
const WRITERS: Role[] = ['ADMINISTRATION', 'MANAGEMENT'];

/** The roles that only read. */
const READERS: Role[] = ['FINANCE', 'OPERATIONS'];

/** The Sage code of the transporter of the seed. */
const SEED_SAGE_CODE = 'E2EUI5';

/** The name of the transporter of the seed. */
const SEED_TRANSPORTER_NAME = 'E2E UI5 Transporter';

/**
 * THE KEY OF THE DAY OF THE SEED
 *   The seed writes the trucks of the relative days with the DAY of
 *   Johannesburg in their registration: the seed of today writes
 *   'E2E UI5 2026-12-05 GIT TODAY' and the seed of tomorrow writes
 *   'E2E UI5 2026-12-06 GIT TODAY'.  The seed NEVER updates and NEVER
 *   deletes: the rows of the days that pass stay on the build project and
 *   they are NOT the rows of the current set.
 *
 *   The key is computed in the BROWSER and with the zone of Johannesburg and
 *   NOT with toISOString(): that one is the day of UTC and the seed writes
 *   the day of Johannesburg.  The two are the same day for most of the day
 *   and they are NOT the same day in the two hours around midnight.
 *
 * @returns the key of the day - 'YYYY-MM-DD'
 */
function theKeyOfTheDay(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Johannesburg',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());

  const year = parts.find((part) => part.type === 'year')?.value ?? '';
  const month = parts.find((part) => part.type === 'month')?.value ?? '';
  const day = parts.find((part) => part.type === 'day')?.value ?? '';

  return `${year}-${month}-${day}`;
}

/** The registration of the truck of today - the row of the window of the GIT. */
const SEED_REGISTRATION_TODAY = `E2E UI5 ${theKeyOfTheDay()} GIT TODAY`;

/**
 * The name of the driver of today - the row of the licence of the current
 * set.
 *
 *   The seed writes the driver with the DAY of Johannesburg in its name and
 *   in its licence: the seed of today writes 'E2E UI5 Driver 2026-12-06' and
 *   the seed of tomorrow writes 'E2E UI5 Driver 2026-12-07'.  A test that
 *   looked for every driver whose name begins with 'E2E UI5 Driver' would
 *   read the rows of every day that ever ran.
 */
const SEED_DRIVER_NAME_TODAY = `E2E UI5 Driver ${theKeyOfTheDay()}`;

/** The registration of the truck of the thirtieth day. */
const SEED_REGISTRATION_PLUS30 = `E2E UI5 ${theKeyOfTheDay()} GIT PLUS30`;

/** The registration of the truck of yesterday - outside the window. */
const SEED_REGISTRATION_YESTERDAY = `E2E UI5 ${theKeyOfTheDay()} GIT YESTERDAY`;

/** The registration of the truck of the thirty-first day - outside the window. */
const SEED_REGISTRATION_PLUS31 = `E2E UI5 ${theKeyOfTheDay()} GIT PLUS31`;

/** The words of the refusal of the insert of a reader. */
const REFUSAL_OF_THE_INSERT = 'new row violates row-level security policy for table';

/** The refusal of a day that was typed in half - the words of the interface. */
const BAD_INPUT_DATE = 'Enter the date in full, or clear the field.';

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

/** Skips the test when the address of the project is not in the environment. */
function skipWithoutProject(): void {
  test.skip(
    !process.env.E2E_SUPABASE_URL || !process.env.E2E_SUPABASE_ANON_KEY,
    'E2E_SUPABASE_URL and E2E_SUPABASE_ANON_KEY are not set',
  );
}

/**
 * Signs a test user in.
 *
 *   The landing of the reader is the landing of HIS role: administration
 *   lands on the customers and the other office roles on the loads.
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

  await expect(page).toHaveURL(/\/(loads|customers)/);
}

/**
 * A FRESH BROWSER FOR A ROLE - and what the reader of that role does in it.
 *
 *   /login sends a reader that is ALREADY signed in to the landing of his
 *   role: a role that follows another role on the SAME page would never see
 *   the form of the sign in.  Every role of a loop gets its own context of the
 *   browser, signs in there and goes away with it - no role inherits the
 *   session of another role.
 *
 * @param context the browser of the test
 * @param role    the role of the reader
 * @param body    what the reader of that role does
 */
async function withAFreshReaderOf(
  context: BrowserContext,
  role: Role,
  body: (page: Page) => Promise<void>,
): Promise<void> {
  const fresh = await context.browser()!.newContext({ baseURL: process.env.E2E_BASE_URL });

  try {
    const page = await fresh.newPage();

    await login(page, role);

    await body(page);
  } finally {
    await fresh.close();
  }
}

/**
 * The answer of a call that goes straight to the database.
 */
interface DirectAnswer {
  /** The status of the answer - 0 when the browser had no session. */
  status: number;
  /** The body of the answer, as text. */
  text: string;
}

/**
 * A call that goes straight to the database - with the session of the reader.
 *
 *   It is the way to prove the RLS of the database and the fields that the
 *   server stamps, without the interface: the buttons of the interface are
 *   presentation and never the guard of the data.
 *
 * @param page   the page of the browser
 * @param table  the table of the call
 * @param method the method of the call - POST, PATCH, DELETE or GET
 * @param query  the query of the call - the search of the address
 * @param body   the body of the call - null for a read
 * @returns the answer of the database
 */
async function callTheDatabase(
  page: Page,
  table: string,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  query: string,
  body: unknown,
): Promise<DirectAnswer> {
  return page.evaluate(
    async ({ url, anonKey, table, method, query, body }) => {
      const key = Object.keys(window.localStorage).find(
        (name) => name.startsWith('sb-') && name.endsWith('-auth-token'),
      );

      if (!key) return { status: 0, text: 'there is no session in the browser' };

      const stored = window.localStorage.getItem(key);

      if (!stored) return { status: 0, text: 'there is no session in the browser' };

      const session = JSON.parse(stored) as { access_token?: string };

      if (!session.access_token) return { status: 0, text: 'there is no token in the session' };

      const response = await fetch(`${url}/rest/v1/${table}${query}`, {
        method,
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        body: body === null ? undefined : JSON.stringify(body),
      });

      return { status: response.status, text: await response.text() };
    },
    {
      url: process.env.E2E_SUPABASE_URL as string,
      anonKey: process.env.E2E_SUPABASE_ANON_KEY as string,
      table,
      method,
      query,
      body,
    },
  );
}

/**
 * The rows of a table - read with the session of the reader.
 *
 * @param page  the page of the browser
 * @param table the table of the read
 * @param query the query of the read - the search of the address
 * @returns the rows of the answer
 */
async function rowsOfTheDatabase(
  page: Page,
  table: string,
  query: string,
): Promise<Record<string, unknown>[]> {
  const answer = await callTheDatabase(page, table, 'GET', query, null);

  expect(answer.status, `the read of ${table} answered ${answer.status}`).toBe(200);

  return JSON.parse(answer.text) as Record<string, unknown>[];
}

/**
 * The body of an answer of the database - the rows that were touched, or the
 * words of the refusal.
 *
 * @param answer the answer of the database
 * @returns the body of the answer
 */
function bodyOfTheAnswer(answer: DirectAnswer): unknown {
  try {
    return JSON.parse(answer.text);
  } catch {
    return answer.text;
  }
}

/**
 * The row of the transporter of the seed - the row whose cell of the sage code
 * is EXACTLY the code of the seed.
 *
 *   The code of the seed is the PREFIX of the code of every transporter that a
 *   test of the run creates ('E2EUI5' and 'E2EUI51796332303079'), so a row
 *   that merely CONTAINS the code of the seed is a row of another transporter.
 *   The cell is matched exactly and the row is the row that holds it.
 *
 * @param page the page of the browser
 * @returns the row of the transporter of the seed
 */
function theRowOfTheTransporterOfTheSeed(page: Page): Locator {
  return page
    .getByRole('row')
    .filter({ has: page.getByRole('cell', { name: SEED_SAGE_CODE, exact: true }) });
}

/**
 * Opens the transporter of the seed from the list of the transporters.
 *
 * @param page the page of the browser
 */
async function openTheTransporterOfTheSeed(page: Page): Promise<void> {
  await page.goto('/transporters');

  const row = theRowOfTheTransporterOfTheSeed(page);

  await expect(row).toBeVisible();

  await row.getByRole('button', { name: /^open$/i }).click();

  await expect(page).toHaveURL(/\/transporters\/[0-9a-f-]{36}/i);
}

/**
 * The id of the transporter of the seed - read with the session of the reader.
 *
 * @param page the page of the browser
 * @returns the id of the transporter
 */
async function theIdOfTheTransporterOfTheSeed(page: Page): Promise<string> {
  const rows = await rowsOfTheDatabase(
    page,
    'transporters',
    `?sage_code=eq.${SEED_SAGE_CODE}&select=id&limit=1`,
  );

  expect(rows).toHaveLength(1);

  return String(rows[0].id);
}

// ---------------------------------------------------------------------------
// THE LOG OF THE REQUESTS - THE WRITES OF THE PROJECT
// ---------------------------------------------------------------------------

/** A request of the page that went to the project. */
interface WatchedRequest {
  /** The moment of the request - the order of the log. */
  order: number;
  /** The method of the request. */
  method: string;
  /** The path of the address, WITHOUT its query. */
  path: string;
  /** The table of a call of PostgREST - '' when the request is not one. */
  table: string;
  /** The body of a call of PostgREST - null when it carries none. */
  body: unknown;
}

/**
 * Watches the requests that the page sends to the project.
 *
 *   Only the requests of the address of the project are kept and only their
 *   method, their path without the query and the body of a call of PostgREST
 *   are kept.  No header is kept - the header of the authorization carries
 *   the token - and no query is kept.
 *
 * @param page the page of the browser
 * @param log  the log that the requests go into
 */
function watchTheRequests(page: Page, log: WatchedRequest[]): void {
  const project = new URL(process.env.E2E_SUPABASE_URL as string);

  page.on('request', (request) => {
    const address = new URL(request.url());

    if (address.origin !== project.origin) return;

    const table = /^\/rest\/v1\/([a-z_]+)/.exec(address.pathname)?.[1] ?? '';

    if (table === '') return;

    let body: unknown = null;

    const sent = request.postData();

    if (sent !== null && sent !== '') {
      try {
        body = JSON.parse(sent);
      } catch {
        body = null;
      }
    }

    log.push({
      order: log.length,
      method: request.method(),
      path: address.pathname,
      table,
      body,
    });
  });
}

/**
 * The calls of one method to one table of the log.
 *
 * @param log    the log of the requests
 * @param table  the table of the calls
 * @param method the method of the calls
 * @returns the calls
 */
function theCallsOfTheTable(
  log: WatchedRequest[],
  table: string,
  method: string,
): WatchedRequest[] {
  return log.filter((call) => call.table === table && call.method === method);
}

/**
 * Makes the day of a control a day that is PARTIAL - the way a READER makes
 * it.
 *
 * THE MEASURED WORD OF CHROMIUM
 *   A day that is WRITTEN into the control (fill()) is never the bad input of
 *   the control - and a control that was CLEARED ON PURPOSE (fill('')) is the
 *   very same empty control with NO bad input at all.  Only the keyboard makes
 *   the control say that it has the bad input - and the bad input is the only
 *   thing that tells a PARTIAL day from a day that the reader cleared on
 *   purpose.
 *
 *   THIS IS THE SAME WORD AS THE MOCKED U5-PARTIAL-DATE
 *     The refusal of the interface (web/src/main.ts) is asked of the control
 *     of the browser: the flag of the bad input of the control is the only
 *     thing that the interface asks for.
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
 * Waits until the requests of the page stand still - the barrier of the
 * NOTHING that went out.
 *
 *   A click of Save is a click and NOT the end of the write: the test waits
 *   until the log of the requests stands still for two rounds and it reads
 *   the log AFTER that.  A test that looked at the log right after the click
 *   could look at a log that the write has not reached yet - and it would
 *   prove nothing.
 *
 * @param page the page of the browser
 * @param log  the log of the requests
 */
async function waitForTheQuiet(page: Page, log: WatchedRequest[]): Promise<void> {
  let seen = log.length;
  let quiet = 0;

  await expect
    .poll(
      async () => {
        await page.waitForTimeout(100);

        const now = log.length;

        if (now === seen) {
          quiet += 1;
        } else {
          seen = now;
          quiet = 0;
        }

        return quiet;
      },
      {
        timeout: 10_000,
        message: 'the requests of the page never settled',
      },
    )
    .toBeGreaterThanOrEqual(2);
}

// ---------------------------------------------------------------------------
// THE LIST OF THE TRANSPORTERS
// ---------------------------------------------------------------------------

test.describe('the list of the transporters', () => {
  test('shows the row of the seed - matched by the EXACT cell of the sage code', async ({
    page,
  }) => {
    skipWithoutPreview();
    skipWithout('ADMINISTRATION');

    await login(page, 'ADMINISTRATION');

    await page.goto('/transporters');

    const row = theRowOfTheTransporterOfTheSeed(page);

    await expect(row).toBeVisible();
    await expect(row).toContainText(SEED_TRANSPORTER_NAME);
  });

  test('gives the button of the create to administration and to management alone', async ({
    context,
  }) => {
    skipWithoutPreview();

    for (const role of WRITERS) {
      skipWithout(role);

      await withAFreshReaderOf(context, role, async (page) => {
        await page.goto('/transporters');

        await expect(page.getByRole('button', { name: /^create transporter$/i })).toHaveCount(1);
      });
    }
  });

  test('gives NO button of a write to the roles that only read', async ({ context }) => {
    skipWithoutPreview();

    for (const role of READERS) {
      skipWithout(role);

      await withAFreshReaderOf(context, role, async (page) => {
        await page.goto('/transporters');

        await expect(page.getByRole('button', { name: /^create transporter$/i })).toHaveCount(0);

        await openTheTransporterOfTheSeed(page);

        await expect(page.getByRole('button', { name: /^add truck$/i })).toHaveCount(0);
        await expect(page.getByRole('button', { name: /^add driver$/i })).toHaveCount(0);
        await expect(page.getByRole('button', { name: /^edit$/i })).toHaveCount(0);
      });
    }
  });
});

// ---------------------------------------------------------------------------
// THE DETAIL OF A TRANSPORTER
// ---------------------------------------------------------------------------

test.describe('the detail of a transporter', () => {
  test('shows the trucks and the drivers of the transporter of the seed', async ({ page }) => {
    skipWithoutPreview();
    skipWithout('ADMINISTRATION');

    await login(page, 'ADMINISTRATION');

    await openTheTransporterOfTheSeed(page);

    await expect(page.getByRole('row').filter({ hasText: SEED_REGISTRATION_TODAY })).toHaveCount(1);
    await expect(page.getByRole('row').filter({ hasText: SEED_DRIVER_NAME_TODAY })).toHaveCount(1);
  });

  test('shows the metadata of the workflow and it does NOT move after a business edit', async ({
    page,
  }) => {
    skipWithoutPreview();
    skipWithout('ADMINISTRATION');

    await login(page, 'ADMINISTRATION');

    await openTheTransporterOfTheSeed(page);

    // THE METADATA OF THE WORKFLOW IS READ ONLY
    await expect(page.locator('input[name="status"]')).toHaveCount(0);
    await expect(page.locator('input[name="payment_schedule"]')).toHaveCount(0);

    const before = await rowsOfTheDatabase(
      page,
      'transporters',
      `?sage_code=eq.${SEED_SAGE_CODE}&select=status,approved_by,approved_at,` +
        'payment_schedule,payment_schedule_confirmed_by,payment_schedule_confirmed_at&limit=1',
    );

    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const form = page.locator('form[data-form="transporter-edit"]');

    await expect(form).toHaveCount(1);

    await form.locator('input[name="address"]').fill(`E2E UI5 Address ${Date.now()}`);
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.locator('form[data-form="transporter-edit"]')).toHaveCount(0);

    const after = await rowsOfTheDatabase(
      page,
      'transporters',
      `?sage_code=eq.${SEED_SAGE_CODE}&select=status,approved_by,approved_at,` +
        'payment_schedule,payment_schedule_confirmed_by,payment_schedule_confirmed_at&limit=1',
    );

    // THE METADATA DID NOT MOVE - the edit of the business never approves and
    // never confirms.
    expect(after[0]).toEqual(before[0]);
  });
});

// ---------------------------------------------------------------------------
// THE LIST OF THE GIT OF THE NEXT THIRTY DAYS
// ---------------------------------------------------------------------------

test.describe('the list of the GIT of the next thirty days', () => {
  test('is for operations ALONE - the office roles are sent to the list of the transporters', async ({
    context,
  }) => {
    skipWithoutPreview();

    for (const role of ['FINANCE', 'ADMINISTRATION', 'MANAGEMENT'] as Role[]) {
      skipWithout(role);

      await withAFreshReaderOf(context, role, async (page) => {
        await page.goto('/transporters/git-expiry');

        await expect(page).toHaveURL(/\/transporters$/);
      });
    }
  });

  test('shows operations EXACTLY the boundary set of the live seed', async ({ page }) => {
    skipWithoutPreview();
    skipWithout('OPERATIONS');

    await login(page, 'OPERATIONS');

    await page.goto('/transporters/git-expiry');

    await expect(page).toHaveURL(/\/transporters\/git-expiry$/);

    // THE SET OF THE WINDOW - the truck of today and the truck of the
    // thirtieth day are inside it and the others are not.
    await expect(page.getByRole('row').filter({ hasText: SEED_REGISTRATION_TODAY })).toHaveCount(1);
    await expect(
      page.getByRole('row').filter({ hasText: SEED_REGISTRATION_PLUS30 }),
    ).toHaveCount(1);
    await expect(
      page.getByRole('row').filter({ hasText: SEED_REGISTRATION_YESTERDAY }),
    ).toHaveCount(0);
    await expect(
      page.getByRole('row').filter({ hasText: SEED_REGISTRATION_PLUS31 }),
    ).toHaveCount(0);
    await expect(page.getByRole('row').filter({ hasText: 'E2E UI5 GIT WITHOUT' })).toHaveCount(0);
  });
});

// ---------------------------------------------------------------------------
// THE GUARD OF THE DATABASE
// ---------------------------------------------------------------------------

test.describe('the guard of the database', () => {
  test('refuses the INSERT of a reader with 403 and with 42501', async ({ context }) => {
    skipWithoutPreview();
    skipWithoutProject();

    for (const role of READERS) {
      skipWithout(role);

      await withAFreshReaderOf(context, role, async (page) => {
        const answer = await callTheDatabase(
          page,
          'transporters',
          'POST',
          '',
          { name: `E2E UI5 Forbidden ${Date.now()}` },
        );

        expect(answer.status, `the insert of ${role} answered ${answer.status}`).toBe(403);

        const body = bodyOfTheAnswer(answer) as { code?: string; message?: string };

        expect(body.code).toBe('42501');
        expect(body.message).toContain(REFUSAL_OF_THE_INSERT);
      });
    }
  });

  test('refuses the INSERT of a truck and of a driver of a reader with 403 and with 42501', async ({
    page,
  }) => {
    skipWithoutPreview();
    skipWithoutProject();
    skipWithout('FINANCE');

    await login(page, 'FINANCE');

    const transporterId = await theIdOfTheTransporterOfTheSeed(page);

    const truck = await callTheDatabase(page, 'transporter_vehicles', 'POST', '', {
      transporter_id: transporterId,
      registration: `E2E UI5 FORBIDDEN ${Date.now()}`,
    });

    expect(truck.status).toBe(403);
    expect((bodyOfTheAnswer(truck) as { code?: string }).code).toBe('42501');

    const driver = await callTheDatabase(page, 'transporter_drivers', 'POST', '', {
      transporter_id: transporterId,
      full_name: `E2E UI5 FORBIDDEN ${Date.now()}`,
    });

    expect(driver.status).toBe(403);
    expect((bodyOfTheAnswer(driver) as { code?: string }).code).toBe('42501');
  });

  test('answers the UPDATE of a reader with 200 and with an EMPTY list - and the row did not move', async ({
    page,
  }) => {
    skipWithoutPreview();
    skipWithoutProject();
    skipWithout('OPERATIONS');

    await login(page, 'OPERATIONS');

    const transporterId = await theIdOfTheTransporterOfTheSeed(page);

    const before = await rowsOfTheDatabase(page, 'transporters', `?id=eq.${transporterId}&select=*`);

    const answer = await callTheDatabase(page, 'transporters', 'PATCH', `?id=eq.${transporterId}`, {
      name: `E2E UI5 Forbidden ${Date.now()}`,
    });

    // THE REFUSAL OF THE UPDATE IS SILENT - 200 with an empty list.
    expect(answer.status).toBe(200);
    expect(bodyOfTheAnswer(answer)).toEqual([]);

    const after = await rowsOfTheDatabase(page, 'transporters', `?id=eq.${transporterId}&select=*`);

    // THE ROW DID NOT MOVE.
    expect(after).toEqual(before);
  });

  test('refuses the DELETE of a row of the reader', async ({ page }) => {
    skipWithoutPreview();
    skipWithoutProject();
    skipWithout('ADMINISTRATION');

    await login(page, 'ADMINISTRATION');

    const transporterId = await theIdOfTheTransporterOfTheSeed(page);

    const answer = await callTheDatabase(page, 'transporters', 'DELETE', `?id=eq.${transporterId}`, null);

    // THERE IS NO DELETE - the database refuses it.
    expect(answer.status).toBeGreaterThanOrEqual(400);

    const rows = await rowsOfTheDatabase(page, 'transporters', `?id=eq.${transporterId}&select=id`);

    // THE ROW IS STILL THERE.
    expect(rows).toHaveLength(1);
  });

  test('refuses the business fields of a transporter to finance', async ({ page }) => {
    skipWithoutPreview();
    skipWithoutProject();
    skipWithout('FINANCE');

    await login(page, 'FINANCE');

    const transporterId = await theIdOfTheTransporterOfTheSeed(page);

    const answer = await callTheDatabase(page, 'transporters', 'PATCH', `?id=eq.${transporterId}`, {
      name: `E2E UI5 Forbidden ${Date.now()}`,
    });

    expect(answer.status).toBeGreaterThanOrEqual(400);
    expect(String((bodyOfTheAnswer(answer) as { message?: string }).message)).toContain(
      'approval refused: finance may only confirm the payment schedule of a transporter',
    );
  });
});

// ---------------------------------------------------------------------------
// THE DAY THAT WAS TYPED IN HALF - THE SECOND SAVE (PR21, MF-1)
//
// WHAT IS PROVED HERE
//   * a day that was typed in half is refused with the words of the interface;
//   * the SECOND Save of the SAME form is refused with the SAME words;
//   * the same holds for a day that is typed into an EMPTY control of the
//     browser - the digit of the day fires no input event and the refusal
//     stands all the same;
//   * NO write goes out while the refusal stands - no POST and no PATCH;
//   * the row of the truck keeps the day that it held: a refusal never erases
//     a day and never writes a NULL that the reader never asked for.
//
// THE ROW OF THE TEST
//   The truck of this test is created through the interface with the moment
//   of the run in its registration: the row belongs to the run and it stays
//   there - the tests never delete anything.
// ---------------------------------------------------------------------------

test.describe('the day that was typed in half', () => {
  test.use({ locale: 'en-US' });

  test('refuses the SECOND Save of a truck that is EDITED and does not erase the day of the row', async ({
    page,
  }) => {
    skipWithoutPreview();
    skipWithoutProject();
    skipWithout('ADMINISTRATION');

    const run = Date.now();
    const log: WatchedRequest[] = [];

    watchTheRequests(page, log);

    await login(page, 'ADMINISTRATION');

    await openTheTransporterOfTheSeed(page);

    // THE TRUCK OF THE RUN - it is created through the interface with a day
    // that is a day.
    const registration = `E2E UI5 Repeated Save ${run}`;

    await page.getByRole('button', { name: /^add truck$/i }).click();

    const create = page.locator('form[data-form="truck-create"]');

    await expect(create).toBeVisible();

    await create.locator('input[name="registration"]').fill(registration);
    await create.locator('input[name="git_policy_number"]').fill(`E2E-GIT-UI5-RUN-${run}`);
    await create.locator('input[name="git_expiry"]').fill('2027-12-01');

    await create.getByRole('button', { name: /^save$/i }).click();

    await expect(create).toHaveCount(0);

    // THE ROW OF THE TRUCK - read with the session of the reader.
    const transporterId = await theIdOfTheTransporterOfTheSeed(page);

    const rows = await rowsOfTheDatabase(
      page,
      'transporter_vehicles',
      `?transporter_id=eq.${transporterId}` +
        `&registration=eq.${encodeURIComponent(registration)}&select=id,git_expiry`,
    );

    expect(rows).toHaveLength(1);

    const id = String(rows[0].id);
    const expiry = String(rows[0].git_expiry);

    expect(expiry).toBe('2027-12-01');

    // THE EDIT OF THE TRUCK - the day is typed in HALF.
    await page
      .getByRole('row')
      .filter({ hasText: registration })
      .getByRole('button', { name: /^edit$/i })
      .click();

    const form = page.locator(`form[data-form="truck-edit:${id}"]`);

    await expect(form).toBeVisible();

    await partialDay(page, form.locator('input[name="git_expiry"]'), '2027-12-01');

    // THE FIRST SAVE IS REFUSED.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);
    await expect(form).toBeVisible();

    // THE SECOND SAVE IS REFUSED AGAIN - with the SAME words.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);
    await expect(form).toBeVisible();

    // THE DAY THAT WAS TYPED INTO AN EMPTY CONTROL (PR21, MF-1)
    //   The refusal painted the form again and the control of the day came
    //   back EMPTY.  The reader clears the day on purpose and types ONE
    //   segment of a day into the empty control: the digit fires no input
    //   event at all and the refusal of the day must stand all the same.
    await partialDayFromEmpty(page, form.locator('input[name="git_expiry"]'), true);

    // THE FIRST SAVE OF THE EMPTY CONTROL IS REFUSED.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);
    await expect(form).toBeVisible();

    // THE SECOND SAVE OF THE EMPTY CONTROL IS REFUSED AGAIN - with the SAME
    // words.  A second Save that only asks the painted control - a control
    // that is empty and that has NO bad input any more - would send the EMPTY
    // day as a NULL and the row would lose the day that it holds.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: BAD_INPUT_DATE })).toHaveCount(1);
    await expect(form).toBeVisible();

    // THE BARRIER OF THE NOTHING THAT WENT OUT - the log of the requests
    // stands still and it is read AFTER that.
    await waitForTheQuiet(page, log);

    // NO NEW WRITE - the ONE POST of the create and NO PATCH at all.
    expect(theCallsOfTheTable(log, 'transporter_vehicles', 'POST')).toHaveLength(1);
    expect(theCallsOfTheTable(log, 'transporter_vehicles', 'PATCH')).toEqual([]);

    // THE ROW IS THE ROW THAT IT WAS - the same id and the same day.
    const after = await rowsOfTheDatabase(
      page,
      'transporter_vehicles',
      `?id=eq.${id}&select=id,git_expiry`,
    );

    expect(after).toHaveLength(1);
    expect(String(after[0].id)).toBe(id);
    expect(String(after[0].git_expiry)).toBe(expiry);
  });
});
