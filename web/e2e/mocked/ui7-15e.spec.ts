import { expect, test, type BrowserContext, type Page } from '@playwright/test';

import {
  USER_EMAIL_TWO,
  USER_ID,
  USER_ID_TWO,
  freshState,
  holdTable,
  installMock,
  restCallsOf,
  writeSession,
  type MockCall,
  type MockState,
} from './support/supabase-mock';
import { signIn } from './support/ui4b';
import { switchTab } from './support/redraw';
import { listenForSessions, otherTabSignsIn, waitForTheSessionOf } from './support/sessions';
import { waitForTheQuiet } from './support/paint';
import {
  ACTION_GONE,
  OPERATIONS,
  REQUEST_UI7_APPROVED_TRANSPORTER,
  REQUEST_UI7_PENDING_TRANSPORTER,
  SECTION,
  TRANSPORTER_UI7_ONE,
  openTheSection,
  theAlerts,
  theFormOfTheCreate,
  theFormOfTheDecision,
  theRowOfTheRequest,
  withUi7Request,
  withUi7Rows,
} from './support/ui7';

// ---------------------------------------------------------------------------
// web/e2e/mocked/ui7-15e.spec.ts - THE FINDINGS OF DENNIS OF THE REVIEW OF THE
// 15e OF THE PR 19.
//
// THE SEVEN FINDINGS
//   MF1  D-CROSSDRAFT - the note that the reader that is GONE typed in the form
//        that is STILL on the screen is not the note of the reader that is
//        HERE: the note of A may never travel with the request of B.
//   SF1  D-DRAFT      - the note that was typed in a form that was CANCELLED is
//        not the note of the next preparation.
//   SF2  D-TARGET     - the preparation of a target that is ALREADY approved (or
//        of a schedule that is ALREADY confirmed) sends NOTHING.
//   SF3  D-NOACCESS   - the reader whose row of app_users says that he is not
//        active any more is taken to the page of no access - on the LIST
//        screens too (the base 9c575dc did that).
//   SF4  D-FINALREAD  - the final step whose PRE-READ failed says the words of
//        the error of the server and not the words of the storage.
//   SF5  D-DOUBLE     - the second Approve of a decision that is DONE sends NO
//        second PATCH.
//   SF6  MD1          - the Approve of a decision that was CANCELLED sends NO
//        write at all.
//
// WHY THE PAINT IS HELD
//   A test that clicks after the paint of the next screen has landed proves
//   nothing: the app has thrown the form away and there is no button left to
//   click.  The tests hold the read of the transporters that the next paint
//   needs, wait until that read is ON ITS WAY and assert that the form of the
//   reader that is gone is STILL ON THE SCREEN before they click it.
//
// THE TWO PERSONS OF THE FAKE
//   The user that signs in is the FIRST user of the fake (USER_ID) and his role
//   is the role of the state.  The SECOND user (USER_ID_TWO) is the MANAGEMENT
//   of the fake, whatever the state says.
//
// NOTHING IS A REAL TRANSPORTER
//   Every name, every code and every note of this file belongs to the domain
//   example.test and to no one at all.
// ---------------------------------------------------------------------------

/**
 * The reads of ONE table that the browser has made.
 *
 * @param state the state of the fake
 * @param table the table of the reads
 * @returns the number of the reads
 */
function theReadsOf(state: MockState, table: string): number {
  return restCallsOf(state, table).filter((call) => call.method === 'GET').length;
}

/**
 * The inserts of the rows of the requests.
 *
 * @param state the state of the fake
 * @returns the calls
 */
function theInsertsOfTheRequests(state: MockState): MockCall[] {
  return restCallsOf(state, 'approval_requests').filter((call) => call.method === 'POST');
}

/**
 * The updates of the rows of the requests.
 *
 * @param state the state of the fake
 * @returns the calls
 */
function theUpdatesOfTheRequests(state: MockState): MockCall[] {
  return restCallsOf(state, 'approval_requests').filter((call) => call.method === 'PATCH');
}

/**
 * The updates of the rows of the transporters.
 *
 * @param state the state of the fake
 * @returns the calls
 */
function theUpdatesOfTheTransporters(state: MockState): MockCall[] {
  return restCallsOf(state, 'transporters').filter((call) => call.method === 'PATCH');
}

/**
 * Waits until the fake has received a write of the requests.
 *
 * @param state   the state of the fake
 * @param method  the method of the write
 * @param wanted  how many writes
 */
async function theWriteCame(
  state: MockState,
  method: 'POST' | 'PATCH',
  wanted: number,
): Promise<void> {
  await expect
    .poll(
      () =>
        restCallsOf(state, 'approval_requests').filter((call) => call.method === method).length,
      { timeout: 20_000, message: `the ${method} of the requests never came` },
    )
    .toBeGreaterThanOrEqual(wanted);
}

/**
 * Waits until a read that the test holds is on its way.
 *
 * @param state  the state of the fake
 * @param table  the table of the read
 * @param before the number of the reads before the test held them
 */
async function theHeldReadCame(state: MockState, table: string, before: number): Promise<void> {
  await expect
    .poll(() => theReadsOf(state, table), {
      timeout: 20_000,
      message: `the read of ${table} that the paint of the next screen needs never came`,
    })
    .toBeGreaterThan(before);
}

/**
 * Another tab of the same browser signs in and the paint that follows is held.
 *
 * @param context the browser
 * @param page    the page that waits for the session
 * @param state   the state of the fake
 * @param userId  the id of the user that signs in
 * @param email   the e-mail of the user that signs in
 */
async function anotherTabSignsInAndThePaintIsHeld(
  context: BrowserContext,
  page: Page,
  state: MockState,
  userId: string,
  email: string,
): Promise<void> {
  const readsBefore = theReadsOf(state, 'transporters');

  await otherTabSignsIn(context, page, userId, email);
  await waitForTheSessionOf(page, userId);

  await theHeldReadCame(state, 'transporters', readsBefore);
}

/**
 * Waits until the browser has nothing more to say - the reads of the fake stop
 * moving.
 *
 * @param page  the page of the browser
 * @param state the state of the fake
 */
async function nothingCame(page: Page, state: MockState): Promise<void> {
  await waitForTheQuiet(page, () => restCallsOf(state).length, async () => {
    await page.waitForTimeout(500);
  });
}

/**
 * The words of the alerts that are in the SECTION of the requests - the place
 * where the action of the reader is.
 *
 * @param page the page of the browser
 * @returns the words of every alert of the section
 */
async function theWordsNearTheAction(page: Page): Promise<string> {
  const section = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: SECTION, level: 2 }) });

  return (await section.getByRole('alert').allTextContents()).join(' | ');
}

/**
 * The note of the form of the preparation of ONE operation.
 *
 * @param page      the page of the browser
 * @param operation the operation of the request
 * @returns the field of the note
 */
function theNoteOfThePreparation(page: Page, operation: string) {
  return theFormOfTheCreate(page, operation).locator('[name="note"]');
}

// ---------------------------------------------------------------------------
// MF1 - THE NOTE OF THE READER THAT IS GONE (D-CROSSDRAFT)
// ---------------------------------------------------------------------------

test.describe('the note of the reader that is gone (D-CROSSDRAFT)', () => {
  test('MF1: the screen of the reader that is gone is BLANK and the note of A is NOT the note of B', async ({
    context,
    page,
  }) => {
    const state = withUi7Rows(freshState());

    // A IS A MANAGEMENT - he may raise a request of the approval of a
    // transporter.
    state.role = 'management';

    await installMock(context, state);
    await signIn(page);
    await listenForSessions(page);
    await openTheSection(page);

    // A OPENS THE PREPARATION - the form of A is on the screen.
    await page.getByRole('button', { name: /^request transporter approval$/i }).click();

    const formOfA = theFormOfTheCreate(page, OPERATIONS.transporter);

    await expect(formOfA).toBeVisible();

    // B SIGNS IN IN ANOTHER TAB while the paint that follows is held.
    const release = holdTable(state, 'transporters');

    try {
      await anotherTabSignsInAndThePaintIsHeld(context, page, state, USER_ID_TWO, USER_EMAIL_TWO);

      // THE SCREEN OF THE READER THAT IS GONE IS BLANK - SF-E (DENNIS 15h).
      //   The form of A is NOT on the screen any more: the neutral page of the
      //   change of the reader is on the screen and the draft of A went with
      //   it.  The reader that is here may not read the words of the reader
      //   that is gone and may not type into his form.
      await expect(formOfA).toHaveCount(0);

      await expect(page.getByRole('status')).toHaveText('Loading your access...');
    } finally {
      release();
    }

    // B OPENS A PREPARATION OF HIS OWN.
    await page.getByRole('button', { name: /^request transporter approval$/i }).click();

    const formOfB = theFormOfTheCreate(page, OPERATIONS.transporter);

    await expect(formOfB).toBeVisible();

    // THE NOTE OF A IS NOT THE NOTE OF B.
    await expect(theNoteOfThePreparation(page, OPERATIONS.transporter)).toHaveValue('');

    // AND B SENDS HIS OWN REQUEST.
    await formOfB.getByRole('button', { name: /^save$/i }).click();

    await theWriteCame(state, 'POST', 1);

    const row = state.approvalRequests[state.approvalRequests.length - 1];

    expect(row.note).toBeNull();
    expect(row.requested_by).toBe(USER_ID_TWO);
  });
});

// ---------------------------------------------------------------------------
// SF1 - THE NOTE OF A FORM THAT WAS CANCELLED (D-DRAFT)
// ---------------------------------------------------------------------------

test.describe('the note of a form that was thrown away (D-DRAFT)', () => {
  test('SF1: the note that was typed in the CANCELLED form is NOT the note of the next preparation', async ({
    context,
    page,
  }) => {
    const state = withUi7Rows(freshState());

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    await page.getByRole('button', { name: /^request transporter approval$/i }).click();

    const form = theFormOfTheCreate(page, OPERATIONS.transporter);

    await expect(form).toBeVisible();

    const release = holdTable(state, 'transporters');

    try {
      const readsBefore = theReadsOf(state, 'transporters');

      // THE READER THROWS THE FORM AWAY - and the paint that follows is held,
      // so the form is STILL on the screen.
      await form.getByRole('button', { name: /^cancel$/i }).click();

      await theHeldReadCame(state, 'transporters', readsBefore);

      await expect(form).toBeVisible();

      // AND THE READER TYPES IN THE FORM HE HAS THROWN AWAY.
      await theNoteOfThePreparation(page, OPERATIONS.transporter).fill('TYPED IN CANCELLED FORM');
    } finally {
      release();
    }

    // THE NEXT PREPARATION IS A PREPARATION OF ITS OWN.
    await page.getByRole('button', { name: /^request transporter approval$/i }).click();

    await expect(theFormOfTheCreate(page, OPERATIONS.transporter)).toBeVisible();

    await expect(theNoteOfThePreparation(page, OPERATIONS.transporter)).toHaveValue('');

    // AND THE REQUEST THAT GOES OUT CARRIES NO OLD TEXT.
    await theFormOfTheCreate(page, OPERATIONS.transporter)
      .getByRole('button', { name: /^save$/i })
      .click();

    await theWriteCame(state, 'POST', 1);

    const row = state.approvalRequests[state.approvalRequests.length - 1];

    expect(row.note).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// SF2 - THE PREPARATION OF A TARGET THAT IS ALREADY DONE (D-TARGET)
// ---------------------------------------------------------------------------

test.describe('the preparation of a target that is already done (D-TARGET)', () => {
  test('SF2: the preparation of a transporter that is ALREADY approved sends NOTHING', async ({
    context,
    page,
  }) => {
    const state = withUi7Rows(freshState());

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    await page.getByRole('button', { name: /^request transporter approval$/i }).click();

    const form = theFormOfTheCreate(page, OPERATIONS.transporter);

    await expect(form).toBeVisible();

    // THE TRANSPORTER BECOMES APPROVED while the form of the preparation is
    // open - the database says so, the screen of the reader does not.
    const transporter = state.transporters.find((row) => row.id === TRANSPORTER_UI7_ONE.id);

    if (transporter === undefined) throw new Error('the transporter of the tests is not there');

    transporter.status = 'approved';

    await form.getByRole('button', { name: /^save$/i }).click();

    await nothingCame(page, state);

    // NO REQUEST WENT OUT.
    expect(theInsertsOfTheRequests(state)).toEqual([]);

    // AND THE READER IS TOLD THE WORDS OF D18 - next to the action.
    expect(await theWordsNearTheAction(page)).toContain(ACTION_GONE);
  });

  test('SF2: the preparation of a schedule that is ALREADY confirmed sends NOTHING', async ({
    context,
    page,
  }) => {
    const state = withUi7Rows(freshState());

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    await page.getByRole('button', { name: /^request payment-schedule confirmation$/i }).click();

    const form = theFormOfTheCreate(page, OPERATIONS.schedule);

    await expect(form).toBeVisible();

    // THE SCHEDULE BECOMES CONFIRMED while the form of the preparation is open.
    const transporter = state.transporters.find((row) => row.id === TRANSPORTER_UI7_ONE.id);

    if (transporter === undefined) throw new Error('the transporter of the tests is not there');

    transporter.payment_schedule_confirmed_by = USER_ID_TWO;

    await form.getByRole('button', { name: /^save$/i }).click();

    await nothingCame(page, state);

    // NO REQUEST WENT OUT.
    expect(theInsertsOfTheRequests(state)).toEqual([]);

    // AND THE READER IS TOLD THE WORDS OF D18 - next to the action.
    expect(await theWordsNearTheAction(page)).toContain(ACTION_GONE);
  });
});

/**
 * The token of the reader is refreshed - the profile of the reader is read
 * AGAIN and the row of app_users may say that he is not active any more.
 *
 * THE TRIGGER - NO SIGN OUT AND NO OTHER USER
 *   The session of the browser is written with a life of ONE tick of the SDK
 *   and the tab comes back, so that the SDK refreshes the token.  The refresh
 *   really happened (refreshCalls), no logout went out (logoutCalls) and the
 *   user of the fake is still the first one (currentUserId).  The page is NEVER
 *   reloaded.
 *
 * @param page  the page of the browser
 * @param state the state of the fake
 */
async function theTokenOfTheReaderIsRefreshed(page: Page, state: MockState): Promise<void> {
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

// ---------------------------------------------------------------------------
// SF3 - THE READER THAT LOST HIS INTERFACE (D-NOACCESS)
// ---------------------------------------------------------------------------

/** The list screens and the table that proves that they are painted. */
const LIST_SCREENS: { path: string; role: string; table: string }[] = [
  { path: '/loads', role: 'operations', table: 'loads' },
  { path: '/transporters', role: 'operations', table: 'transporters' },
  { path: '/customers', role: 'administration', table: 'customers' },
  { path: '/transporters/git-expiry', role: 'operations', table: 'transporter_vehicles' },
];

test.describe('the reader whose row says that he is not active any more (D-NOACCESS)', () => {
  for (const screen of LIST_SCREENS) {
    test(`SF3: the reader of ${screen.path} is taken to the page of no access`, async ({
      context,
      page,
    }) => {
      const state = freshState();

      state.role = screen.role;

      await installMock(context, state);
      await signIn(page);

      const readsBefore = theReadsOf(state, screen.table);

      await page.goto(screen.path);

      // THE SCREEN IS PAINTED - the read of its data came and the profile of the
      // reader was read BEFORE it.
      await expect
        .poll(() => theReadsOf(state, screen.table), { timeout: 20_000 })
        .toBeGreaterThan(readsBefore);

      // THE ROW OF THE READER SAYS THAT HE IS NOT ACTIVE ANY MORE.
      state.active = false;

      // THE PROFILE IS READ AGAIN - the token of the reader is refreshed.
      await theTokenOfTheReaderIsRefreshed(page, state);

      // THE PAGE OF NO ACCESS - the base 9c575dc took the reader there at once.
      await expect(page).toHaveURL(/\/no-access$/);
    });
  }

  test('SF3: the reader of the detail of a transporter is taken to the page of no access', async ({
    context,
    page,
  }) => {
    const state = withUi7Rows(freshState());

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    // THE ROW OF THE READER SAYS THAT HE IS NOT ACTIVE ANY MORE.
    state.active = false;

    // THE PROFILE IS READ AGAIN - the token of the reader is refreshed.
    await theTokenOfTheReaderIsRefreshed(page, state);

    await expect(page).toHaveURL(/\/no-access$/);
  });
});

// ---------------------------------------------------------------------------
// SF4 - THE PRE-READ OF THE FINAL STEP THAT FAILED (D-FINALREAD)
// ---------------------------------------------------------------------------

test.describe('the final step whose pre-read failed (D-FINALREAD)', () => {
  test('SF4: the final step says the words of the error of the server and sends NO write', async ({
    context,
    page,
  }) => {
    const state = withUi7Rows(freshState());

    state.role = 'management';

    withUi7Request(state, REQUEST_UI7_APPROVED_TRANSPORTER);

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    await theRowOfTheRequest(page, REQUEST_UI7_APPROVED_TRANSPORTER.id)
      .getByRole('button', { name: /^approve transporter$/i })
      .click();

    await expect(page.locator('dialog.confirm')).toBeVisible();

    // THE PRE-READ OF THE FINAL STEP FAILS - the answer of the server is the
    // plain object of PostgREST.
    state.readFailures['approval_requests'] = 500;

    await page.locator('dialog.confirm').getByRole('button', { name: /^yes$/i }).click();

    await nothingCame(page, state);

    const alerts = (await theAlerts(page)).join(' | ');

    // THE WORDS OF THE ERROR - and not the words of the storage.
    expect(
      alerts.includes('the fake database is broken') ||
        alerts.includes('The approval requests could not be read.'),
      `the alert does not carry the words of the error: ${alerts}`,
    ).toBe(true);

    expect(alerts).not.toContain('The storage of the documents could not be reached.');

    // AND NO PATCH LEFT THE BROWSER.
    expect(theUpdatesOfTheTransporters(state)).toEqual([]);
    expect(theUpdatesOfTheRequests(state)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// SF5 - THE SECOND CLICK ON THE FORM OF A DECISION THAT IS DONE (D-DOUBLE)
// ---------------------------------------------------------------------------

test.describe('the decision that is done (D-DOUBLE)', () => {
  test('SF5: the second Approve of a decision that is DONE sends NO second PATCH', async ({
    context,
    page,
  }) => {
    const state = withUi7Rows(freshState());

    state.role = 'management';

    withUi7Request(state, REQUEST_UI7_PENDING_TRANSPORTER);

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    await theRowOfTheRequest(page, REQUEST_UI7_PENDING_TRANSPORTER.id)
      .getByRole('button', { name: /^decide$/i })
      .click();

    const form = theFormOfTheDecision(page, REQUEST_UI7_PENDING_TRANSPORTER.id);

    await expect(form).toBeVisible();

    // THE REPAINT OF THE SCREEN IS HELD - the form of the decision is STILL on
    // the screen.
    const release = holdTable(state, 'transporters');

    try {
      await form.getByRole('button', { name: /^approve$/i }).click();

      await theWriteCame(state, 'PATCH', 1);

      await expect(form).toBeVisible();

      // AND THE READER CLICKS APPROVE A SECOND TIME.
      await form.getByRole('button', { name: /^approve$/i }).click();

      await nothingCame(page, state);
    } finally {
      release();
    }

    // ONE PATCH AND NOT TWO.
    expect(theUpdatesOfTheRequests(state)).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// SF6 - THE APPROVE OF A DECISION THAT WAS CANCELLED (MD1)
// ---------------------------------------------------------------------------

test.describe('the decision that was thrown away (MD1)', () => {
  test('SF6: the Approve of a decision that was CANCELLED sends NO write', async ({
    context,
    page,
  }) => {
    const state = withUi7Rows(freshState());

    state.role = 'management';

    withUi7Request(state, REQUEST_UI7_PENDING_TRANSPORTER);

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    await theRowOfTheRequest(page, REQUEST_UI7_PENDING_TRANSPORTER.id)
      .getByRole('button', { name: /^decide$/i })
      .click();

    const form = theFormOfTheDecision(page, REQUEST_UI7_PENDING_TRANSPORTER.id);

    await expect(form).toBeVisible();

    const release = holdTable(state, 'transporters');

    try {
      const readsBefore = theReadsOf(state, 'transporters');

      // THE READER THROWS THE DECISION AWAY - and the paint that follows is
      // held, so the form of the decision is STILL on the screen.
      await form.getByRole('button', { name: /^cancel$/i }).click();

      await theHeldReadCame(state, 'transporters', readsBefore);

      await expect(form).toBeVisible();

      // AND THE READER CLICKS APPROVE ON THE FORM HE HAS THROWN AWAY.
      await form.getByRole('button', { name: /^approve$/i }).click();

      await nothingCame(page, state);
    } finally {
      release();
    }

    // NOTHING LEFT THE BROWSER.
    expect(theUpdatesOfTheRequests(state)).toEqual([]);
    expect(state.approvalRequests[0].status).toBe('pending');
  });
});

// ---------------------------------------------------------------------------
// SF-A - THE FLAG OF THE PAGE OF NO ACCESS THAT LIVES ON (D-STALEFLAG)
// ---------------------------------------------------------------------------

/**
 * The path of the page of the browser - the path and not the whole address.
 *
 * @param page the page of the browser
 * @returns the path
 */
function thePathOfThePage(page: Page): string {
  return new URL(page.url()).pathname;
}

/**
 * The reads of the table of the transporters that the browser has made.
 *
 * @param state the state of the fake
 * @returns the number of the reads
 */
function theTransporterReads(state: MockState): number {
  return theReadsOf(state, 'transporters');
}

test.describe('the flag of the page of no access that lives on (D-STALEFLAG)', () => {
  test('D-STALEFLAG-1: the reader that lost his interface reaches /no-access and the NEXT reader is NOT bounced', async ({
    context,
    page,
  }) => {
    const state = withUi7Rows(freshState());

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);
    await listenForSessions(page);
    await openTheSection(page);

    // THE ROW OF THE READER SAYS THAT HE IS NOT ACTIVE ANY MORE.
    state.active = false;

    // AND THE READ OF THE TRANSPORTER ANSWERS WITH NO ROW AT ALL - the
    // answer of the RLS of a row that the reader may not read: 200 with an
    // empty list and NEVER a refusal.
    state.transporters = state.transporters.filter(
      (transporter) => transporter.id !== TRANSPORTER_UI7_ONE.id,
    );

    await theTokenOfTheReaderIsRefreshed(page, state);

    await nothingCame(page, state);

    // THE READER THAT LOST HIS INTERFACE IS ON THE PAGE OF NO ACCESS.
    //
    // RED on the base: the paint of the detail that ends early does not take
    // the flag with it - the reader is left on the LIST of the transporters
    // and the flag lives on for the NEXT reader.
    expect(
      thePathOfThePage(page),
      'the reader that lost his interface is not on the page of no access',
    ).toBe('/no-access');

    // THE NEXT READER IS AN ACTIVE READER AND THE ROW OF THE TRANSPORTER IS
    // THERE AGAIN.
    //
    // THE ROW COMES BACK - the row was taken away for the READER THAT LOST
    // HIS INTERFACE only: the RLS of that reader may not read the row and the
    // answer of the server is an empty list.  The NEXT reader is active and
    // may read the row, so the row goes back into the fake of the database.
    // (The row was taken away here and never put back in an earlier draft of
    // this test: the click of the row below then timed out on a row that was
    // never on the screen and the defect was never named.)
    state.activeOfTheSecondUser = true;

    state.transporters = [...state.transporters, TRANSPORTER_UI7_ONE];

    await otherTabSignsIn(context, page, USER_ID_TWO, USER_EMAIL_TWO);
    await waitForTheSessionOf(page, USER_ID_TWO);

    await nothingCame(page, state);

    // THE FIRST WALK OF THE NEXT READER - the link of the list of the
    // transporters.  THE PAGE IS NOT RELOADED: the flag of the base lives in
    // the memory of the tab and a reload would take it away.
    const link = page.getByRole('link', { name: 'Transporters' });

    await expect(link).toBeVisible();

    await link.click();

    await expect(page).toHaveURL(/\/transporters$/);

    // THE NEXT READER IS NOT BOUNCED - the flag of the reader that is gone is
    // off and the next reader stays on the list of the transporters.
    //
    // RED on the base: the flag lives on and the next reader is thrown back
    // to /no-access.  THE ASSERTION BELOW NAMES THE DEFECT - without it the
    // test would only time out on the click of a row that is never on the
    // screen, and a timeout says nothing about the defect.
    expect(
      thePathOfThePage(page),
      'the next reader was bounced to the page of no access',
    ).toBe('/transporters');

    // AND THE ROW OF THE TRANSPORTER IS ON THE SCREEN OF THE NEXT READER.
    const row = page.getByRole('row').filter({ hasText: 'E2E-UI7-0001' });

    await expect(
      row,
      'the row of the transporter is not on the screen of the next reader',
    ).toBeVisible();

    await row.getByRole('button', { name: /^open$/i }).click();

    await nothingCame(page, state);

    // THE NEXT READER STAYS ON THE DETAIL THAT HE ASKED FOR - the flag of the
    // reader that is gone does not bounce him.
    expect(
      thePathOfThePage(page),
      'the next reader was bounced away from the detail that he asked for',
    ).toBe(`/transporters/${TRANSPORTER_UI7_ONE.id}`);
  });

  test('D-STALEFLAG-2: the read that FAILED also reaches /no-access and the NEXT reader is NOT bounced', async ({
    context,
    page,
  }) => {
    const state = withUi7Rows(freshState());

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);
    await listenForSessions(page);
    await openTheSection(page);

    // THE ROW OF THE READER SAYS THAT HE IS NOT ACTIVE ANY MORE.
    state.active = false;

    // AND THE READ OF THE TRANSPORTER IS BROKEN - the answer of the server is
    // the plain object of PostgREST.
    state.readFailures['transporters'] = 500;

    await theTokenOfTheReaderIsRefreshed(page, state);

    await nothingCame(page, state);

    // THE READER THAT LOST HIS INTERFACE IS ON THE PAGE OF NO ACCESS - and
    // NOT on the error of the read that failed.
    //
    // RED on the base: the early exit of the paint of the detail does not
    // take the flag with it.
    expect(
      thePathOfThePage(page),
      'the reader that lost his interface is not on the page of no access',
    ).toBe('/no-access');

    // THE READ OF THE NEXT READER IS FINE AGAIN.
    delete state.readFailures['transporters'];

    state.activeOfTheSecondUser = true;

    await otherTabSignsIn(context, page, USER_ID_TWO, USER_EMAIL_TWO);
    await waitForTheSessionOf(page, USER_ID_TWO);

    await nothingCame(page, state);

    const link = page.getByRole('link', { name: 'Transporters' });

    await expect(link).toBeVisible();

    await link.click();

    await expect(page).toHaveURL(/\/transporters$/);

    await page
      .getByRole('row')
      .filter({ hasText: 'E2E-UI7-0001' })
      .getByRole('button', { name: /^open$/i })
      .click();

    await nothingCame(page, state);

    // THE NEXT READER OPENS THE DETAIL AND STAYS ON IT.
    expect(
      thePathOfThePage(page),
      'the next reader was bounced away from the detail that he asked for',
    ).toBe(`/transporters/${TRANSPORTER_UI7_ONE.id}`);
  });
});

// ---------------------------------------------------------------------------
// SF-B AND SF-C - THE PRE-READ OF THE PREPARATION OF A REQUEST (D-PREREAD)
// ---------------------------------------------------------------------------

/** The note of the tests of the preparation - it belongs to nobody at all. */
const NOTE_OF_A = 'A note that belongs to the first reader';

/**
 * The controls of the form of the preparation - the nodes THEMSELVES and not
 * the locators of them: a locator finds the control of the form that is on
 * the screen NOW and a form that was painted again has other controls.
 *
 * @param page the page of the browser
 */
async function rememberTheControlsOfTheForm(page: Page): Promise<void> {
  await page.evaluate(() => {
    const win = window as unknown as {
      __pr20Controls?: (HTMLInputElement | HTMLTextAreaElement | HTMLButtonElement)[];
    };

    const form = document.querySelector('form[data-form="approval-create:transporter_approval"]');

    win.__pr20Controls =
      form === null
        ? []
        : (Array.from(
            form.querySelectorAll('input, select, textarea, button'),
          ) as (HTMLInputElement | HTMLTextAreaElement | HTMLButtonElement)[]);
  });
}

/**
 * The flag of 'disabled' of the controls that were remembered - a control
 * that was disabled and that was never given back carries the flag even
 * when its form left the screen.
 *
 * @param page the page of the browser
 * @returns the flags
 */
async function theDisabledFlagsOfTheRememberedControls(page: Page): Promise<boolean[]> {
  return page.evaluate(() => {
    const win = window as unknown as {
      __pr20Controls?: (HTMLInputElement | HTMLTextAreaElement | HTMLButtonElement)[];
    };

    return (win.__pr20Controls ?? []).map((control) => control.disabled);
  });
}

test.describe('the pre-read of the preparation of a request (D-PREREAD)', () => {
  test('D-PREREAD-USER: the note of A is NEVER the request of B', async ({ context, page }) => {
    const state = withUi7Rows(freshState());

    // A IS A MANAGEMENT - he may raise a request of the approval of a
    // transporter.
    state.role = 'management';

    await installMock(context, state);
    await signIn(page);
    await listenForSessions(page);
    await openTheSection(page);

    // A OPENS THE PREPARATION AND TYPES A NOTE OF HIS OWN.
    await page.getByRole('button', { name: /^request transporter approval$/i }).click();

    const form = theFormOfTheCreate(page, OPERATIONS.transporter);

    await expect(form).toBeVisible();

    await theNoteOfThePreparation(page, OPERATIONS.transporter).fill(NOTE_OF_A);

    // THE READ OF THE TARGET IS HELD - the preparation reads the target
    // BEFORE it asks for the request.
    const readsBefore = theTransporterReads(state);

    const release = holdTable(state, 'transporters');

    try {
      await form.getByRole('button', { name: /^save$/i }).click();

      await theHeldReadCame(state, 'transporters', readsBefore);

      // B SIGNS IN IN ANOTHER TAB - the session of a browser is shared by its
      // tabs.
      await otherTabSignsIn(context, page, USER_ID_TWO, USER_EMAIL_TWO);
      await waitForTheSessionOf(page, USER_ID_TWO);

      // THE READ OF THE TARGET IS ANSWERED NOW - and the reader of the
      // preparation is B.
      release();
    } finally {
      release();
    }

    await nothingCame(page, state);

    // NO REQUEST WENT OUT - the pre-read of A belongs to A and A is gone.
    //
    // GREEN on the base: the token of the open moves with the reader and the
    // answer that comes late paints nothing.  RED on the mutant MT2 - the
    // check of the token after the pre-read is the thing that stops it.
    expect(
      theInsertsOfTheRequests(state),
      'a request went out under the session of the OTHER reader',
    ).toEqual([]);

    expect(state.approvalRequests, 'a request of the other reader was created').toEqual([]);

    // AND THE NOTE OF A IS NOWHERE - it may never become the request of B.
    expect(
      state.approvalRequests.filter((request) => request.note === NOTE_OF_A),
      'the note of A became a request',
    ).toEqual([]);
  });

  test('D-PREREAD-USER (CONTROL): without a change of the reader the request goes out ONCE, with the note of the reader', async ({
    context,
    page,
  }) => {
    const state = withUi7Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    await page.getByRole('button', { name: /^request transporter approval$/i }).click();

    const form = theFormOfTheCreate(page, OPERATIONS.transporter);

    await expect(form).toBeVisible();

    await theNoteOfThePreparation(page, OPERATIONS.transporter).fill(NOTE_OF_A);

    const readsBefore = theTransporterReads(state);

    const release = holdTable(state, 'transporters');

    try {
      await form.getByRole('button', { name: /^save$/i }).click();

      await theHeldReadCame(state, 'transporters', readsBefore);

      // THE READ IS ANSWERED AND THE READER IS STILL THE SAME READER.
      release();
    } finally {
      release();
    }

    await theWriteCame(state, 'POST', 1);
    await nothingCame(page, state);

    // EXACTLY ONE REQUEST - with the note of the reader and with HIS id.
    expect(theInsertsOfTheRequests(state)).toHaveLength(1);

    const row = state.approvalRequests[state.approvalRequests.length - 1];

    expect(row.note).toBe(NOTE_OF_A);
    expect(row.requested_by).toBe(USER_ID);
  });

  test('D-PREREAD-CONTROLS: the note, the Save and the Cancel are HELD while the pre-read is on its way', async ({
    context,
    page,
  }) => {
    const state = withUi7Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    await page.getByRole('button', { name: /^request transporter approval$/i }).click();

    const form = theFormOfTheCreate(page, OPERATIONS.transporter);

    await expect(form).toBeVisible();

    const note = theNoteOfThePreparation(page, OPERATIONS.transporter);
    const save = form.getByRole('button', { name: /^save$/i });
    const cancel = form.getByRole('button', { name: /^cancel$/i });

    await note.fill(NOTE_OF_A);

    const readsBefore = theTransporterReads(state);

    const release = holdTable(state, 'transporters');

    try {
      await save.click();

      await theHeldReadCame(state, 'transporters', readsBefore);

      // THE CONTROLS OF THE FORM ARE HELD - the reader may not type, may not
      // save a second time and may not press a Cancel that does nothing at
      // all.
      //
      // RED on the base: the form of the preparation leaves the Cancel
      // enabled and the click on it is a silent no-op.
      await expect(note).toBeDisabled();
      await expect(save).toBeDisabled();
      await expect(cancel).toBeDisabled();

      release();
    } finally {
      release();
    }

    await theWriteCame(state, 'POST', 1);
    await nothingCame(page, state);

    // THE SAVE THAT WAS STARTED IS NOT QUEUED AND NOT CANCELLED - it goes
    // through ONCE, with the note that the reader typed.
    expect(theInsertsOfTheRequests(state)).toHaveLength(1);

    const row = state.approvalRequests[state.approvalRequests.length - 1];

    expect(row.note).toBe(NOTE_OF_A);
    expect(row.requested_by).toBe(USER_ID);
  });

  test('D-PREREAD-FAILURE (CONTROL): the pre-read that FAILED says the words of the server, sends NO request and gives the controls back', async ({
    context,
    page,
  }) => {
    const state = withUi7Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    await page.getByRole('button', { name: /^request transporter approval$/i }).click();

    const form = theFormOfTheCreate(page, OPERATIONS.transporter);

    await expect(form).toBeVisible();

    const note = theNoteOfThePreparation(page, OPERATIONS.transporter);
    const save = form.getByRole('button', { name: /^save$/i });

    await note.fill(NOTE_OF_A);

    // THE CONTROLS OF THE FORM ARE REMEMBERED - they are the nodes themselves.
    await rememberTheControlsOfTheForm(page);

    // THE HELD READ OF THE TARGET FAILS - the answer of the server is the
    // plain object of PostgREST.
    state.heldReadFailures['transporters'] = 500;

    const readsBefore = theTransporterReads(state);

    const release = holdTable(state, 'transporters');

    try {
      await save.click();

      await theHeldReadCame(state, 'transporters', readsBefore);

      release();
    } finally {
      release();
    }

    await nothingCame(page, state);

    // THE WORDS OF THE SERVER - and not the words of the storage.
    const alerts = (await theAlerts(page)).join(' | ');

    expect(
      alerts,
      `the alert does not carry the words of the error of the server: ${alerts}`,
    ).toContain('the fake database is broken');

    // NO REQUEST WENT OUT.
    expect(theInsertsOfTheRequests(state)).toEqual([]);

    // THE CONTROLS OF THE FORM ARE GIVEN BACK - the reader may type, save and
    // cancel again.  A form that was disabled and that was never given back
    // keeps its flag even when it left the screen.
    const flags = await theDisabledFlagsOfTheRememberedControls(page);

    expect(flags, 'a control of the form was never given back').not.toContain(true);

    // AND THE DRAFT OF THE READER IS STILL THERE.
    await expect(theNoteOfThePreparation(page, OPERATIONS.transporter)).toHaveValue(NOTE_OF_A);
  });
});
