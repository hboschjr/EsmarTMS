import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';

import {
  STORAGE_KEY,
  USER_EMAIL,
  USER_EMAIL_TWO,
  USER_ID,
  USER_ID_TWO,
  callsOf,
  freshState,
  holdStorage,
  holdTable,
  holdWrites,
  installMock,
  restCallsOf,
  storageListCallsOf,
  storageUploadCallsOf,
  writeSession,
  type MockCall,
  type MockState,
} from './support/supabase-mock';
import { signIn } from './support/ui4b';
import { listenForSessions, otherTabSignsIn, waitForTheSessionOf } from './support/sessions';
import { waitForTheQuiet } from './support/paint';
import {
  DOCUMENT_UI6_ONE,
  DOCUMENT_UI6_TWO,
  NO_CHANGE,
  PDF_OF_UI6,
  PDF_OF_UI6_TWO,
  chooseTheFile,
  fillTheDocument,
  openTheSection,
  theFormOfTheAdd,
  theFormOfTheEdit,
  theFormOfTheReplace,
  theFormOfTheRetry,
  theRowOfTheDocument,
  withUi6Rows,
} from './support/ui6';

// ---------------------------------------------------------------------------
// web/e2e/mocked/ui6-e12.spec.ts - THE FORMS OF UI-6 THAT ARE STILL ON THE
// SCREEN AFTER THE READER CHANGED.
//
// THE DEFECT THIS FILE PROVES AWAY
//   The session of a browser belongs to its TABS.  When another tab signs in,
//   the auth callback of this tab throws the forms of UI-6 away - but the page
//   that is on the screen STAYS until the read of the next screen lands.  A
//   save of the form that is still there must send NOTHING:
//
//   * after a sign-in of ANOTHER user (the token moves at the event, the page
//     of the reader that is gone is the page that is on the screen);
//   * after a sign-in of the SAME user from another tab (E15 - the token
//     moves at the PAINT that follows, and a form that survives that paint
//     carries a number that is not the number of now);
//   * after a walk to another route (the forms belong to the page).
//
// THE PROOF - THE READ THAT THE PAINT NEEDS IS HELD
//   A test that clicks Save when the paint of the next reader has already
//   landed proves nothing: the app has thrown the form away and there is no
//   button to click.  Every test of this file HOLDS the read that the paint
//   of the next screen needs and waits for that request to be ON ITS WAY.
//
//   WHAT THE SCREEN SHOWS IN THAT MOMENT - SF-E (DENNIS 15h)
//     A change of the READER leaves the screen of the reader that is gone:
//     the neutral page is on the screen and the form of the reader that is
//     gone is NOT on the screen any more.  The tests of a change of the
//     reader (Y1, Y4, Y5, Y6) assert that the stale form is GONE and that
//     the neutral page is on the screen, and they keep the proof that
//     NOTHING was written - there is no form to write with and the "database"
//     of the fake is untouched.
//
//     A change of the SAME reader is NOT a change of the reader: the screen
//     stays and the form stays (Y2, Y3, Z1..Z5), and a walk to another route
//     keeps the form of the page (Y7).  The proof that a form that IS on the
//     screen sends nothing lives in Y8 and Y9: they put the node of the form
//     of the reader that is gone back on the screen and its Save sends
//     NOTHING.
//
// THE SCOPE IS REUSABLE - THE TOKEN IS NOT
//   'compliance-create' is the scope of EVERY add form and
//   'compliance-edit:<id>' the scope of every edit of that document: the next
//   reader opens a form of the very same scope.  A guard that compares scopes
//   is fooled by that; the guard of UI-6 is the token of the open, and the
//   tests Y8 and Y9 prove it.
//
// THE FORM THAT SURVIVES A PAINT (Y2, Y9)
//   The paint of the section replaces the node of the form, so the node the
//   reader was looking at is not in the document any more when the paint is
//   over.  The app says of E15 that a form that SURVIVES that paint carries a
//   number that is not the number of now and may write nothing - and the two
//   tests that need such a form keep the very node (its listeners and its old
//   number and all) and put it back into the holder of the section after the
//   paint.  Nothing else of the app is touched: the node is the node of the
//   form that was on the screen before the sign-in.
// ---------------------------------------------------------------------------

test.use({ timezoneId: 'America/Los_Angeles' });

// ---------------------------------------------------------------------------
// THE HELPERS OF THIS FILE
// ---------------------------------------------------------------------------

/** The mark that tells the form of the reader that is gone from a new form. */
const STALE = 'data-ui6-stale="marked"';

/** The form of the add of a document - the selector of the scope. */
const ADD = 'form[data-form="compliance-create"]';

/**
 * Marks the node of a form, so that the test can tell the form that was open
 * BEFORE the reader changed from a form that the app opened after it.
 *
 * @param form the form of the document
 */
async function markTheForm(form: Locator): Promise<void> {
  await form.evaluate((node) => {
    node.setAttribute('data-ui6-stale', 'marked');
  });
}

/**
 * The form that was open before the reader changed - the marked node.
 *
 * @param page     the page of the browser
 * @param selector the selector of the scope of the form
 * @returns the form
 */
function theStaleForm(page: Page, selector: string): Locator {
  return page.locator(`${selector}[${STALE}]`);
}

/**
 * The number of the reads of a table that have ARRIVED at the fake - a held
 * read is counted when it arrives and not when it is answered.
 *
 * @param state the state of the fake
 * @param table the table
 * @returns the number of the reads
 */
function theReadsOf(state: MockState, table: string): number {
  return restCallsOf(state, table).filter((call) => call.method === 'GET').length;
}

/**
 * The inserts of the rows of the documents.
 *
 * @param state the state of the fake
 * @returns the calls
 */
function theInsertsOfTheDocuments(state: MockState): MockCall[] {
  return restCallsOf(state, 'compliance_documents').filter((call) => call.method === 'POST');
}

/**
 * The updates of the rows of the documents.
 *
 * @param state the state of the fake
 * @returns the calls
 */
function theUpdatesOfTheDocuments(state: MockState): MockCall[] {
  return restCallsOf(state, 'compliance_documents').filter((call) => call.method === 'PATCH');
}

/**
 * Waits for the read that the paint of the next screen asks for - the test
 * holds that read, so the page that was there stays on the screen.
 *
 * THE BARRIER OF THE STALE PAGE
 *   A test that clicks Save before the read of the paint is on its way proves
 *   nothing: the paint could still land and take the form away.  The barrier
 *   waits for the REQUEST of that read - from here on the answer cannot arrive
 *   before the release of the test.
 *
 * @param state   the state of the fake
 * @param table   the table whose read is held
 * @param before  the number of the reads of that table before
 */
async function theHeldPaintCame(state: MockState, table: string, before: number): Promise<void> {
  await expect
    .poll(() => theReadsOf(state, table), {
      timeout: 20_000,
      message: `the read of ${table} that the paint of the next screen needs never came`,
    })
    .toBeGreaterThan(before);
}

/**
 * Another tab of the same browser signs in and this tab hears of it - and the
 * paint that follows is on its way and HELD.
 *
 * @param context the browser
 * @param page    the page of the reader that is gone
 * @param state   the state of the fake
 * @param table   the table whose read is held
 * @param before  the number of the reads of that table before
 * @param userId  the user of the new session
 * @param email   the e-mail of the new session
 */
async function anotherTabSignsInAndThePaintIsHeld(
  context: BrowserContext,
  page: Page,
  state: MockState,
  table: string,
  before: number,
  userId: string,
  email: string,
): Promise<void> {
  await otherTabSignsIn(context, page, userId, email);
  await waitForTheSessionOf(page, userId);

  await theHeldPaintCame(state, table, before);
}

/**
 * Keeps the node of a form in the window of the page, so that the test may
 * put it back on the screen after the paint that replaced it.
 *
 * @param form the form of the document
 */
async function keepTheNodeOfTheForm(form: Locator): Promise<void> {
  await form.evaluate((node) => {
    (window as unknown as { __ui6StaleNode?: HTMLElement }).__ui6StaleNode = node as HTMLElement;
  });
}

/**
 * Whether the node that was kept is still in the document.
 *
 * @param page the page of the browser
 * @returns true when the node is on the screen
 */
async function theKeptNodeIsOnTheScreen(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const node = (window as unknown as { __ui6StaleNode?: HTMLElement }).__ui6StaleNode;

    return node !== undefined && node.isConnected;
  });
}

/**
 * Puts the node that was kept back into the holder of the section of the
 * documents - the form that the reader was looking at, with its listeners and
 * with the number of the open it belongs to.
 *
 * @param page the page of the browser
 */
async function putTheKeptNodeBack(page: Page): Promise<void> {
  await page.evaluate(() => {
    const node = (window as unknown as { __ui6StaleNode?: HTMLElement }).__ui6StaleNode;
    const holder = document.querySelector('[data-compliance-section]');

    if (node === undefined || holder === null) return;

    holder.appendChild(node);
  });
}

/**
 * Marks the node of the section of the documents that is on the screen, so
 * that the test may prove that the section was painted AGAIN.
 *
 * @param page the page of the browser
 */
async function markTheSection(page: Page): Promise<void> {
  await page.evaluate(() => {
    const holder = document.querySelector('[data-compliance-section]');
    const section = holder?.firstElementChild ?? null;

    if (section !== null) section.setAttribute('data-ui6-section', 'marked');
  });
}

/**
 * Waits for the section of the documents to be painted AGAIN - the paint that
 * follows the change of the session.
 *
 * THE BARRIER OF THE PAINT
 *   The paint of the screen replaces the holder of the section first and the
 *   section itself when its read is answered: a test that goes on when the
 *   node of the old form is gone may still be in front of a section that was
 *   NOT painted.  This barrier waits for the section that does NOT carry the
 *   mark of the test - and that section is the section of the paint.
 *
 * @param page the page of the browser
 */
async function theSectionWasPaintedAgain(page: Page): Promise<void> {
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const holder = document.querySelector('[data-compliance-section]');
          const section = holder?.firstElementChild ?? null;

          return section !== null && !section.hasAttribute('data-ui6-section');
        }),
      {
        timeout: 20_000,
        message: 'the section of the documents was never painted again',
      },
    )
    .toBe(true);
}

/**
 * The number of the open that a form carries.
 *
 * @param form the form of the document
 * @returns the number - '' when the form carries none
 */
async function theTokenOf(form: Locator): Promise<string> {
  return (await form.getAttribute('data-open-token')) ?? '';
}

/**
 * The barrier of the NOTHING - a write that must never come.
 *
 * @param page  the page of the browser
 * @param state the state of the fake
 */
async function nothingCame(page: Page, state: MockState): Promise<void> {
  await waitForTheQuiet(page, () => callsOf(state).length, async () => {
    await page.waitForTimeout(500);
  });
}

// ---------------------------------------------------------------------------
// Y1 - THE STALE ADD FORM AFTER ANOTHER USER SIGNED IN
// ---------------------------------------------------------------------------

test.describe('the forms of UI-6 that stay on the screen (E12/E15)', () => {
  test('Y1: the screen of the reader that is gone is BLANK and the stale ADD form sends NOTHING after another user signed in', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await listenForSessions(page);

    await openTheSection(page);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);

    await expect(form).toBeVisible();

    await fillTheDocument(form, 'E2E UI6 Y1 Of The Next User', 'Transporter', '2027-06-01');
    await chooseTheFile(form, PDF_OF_UI6);
    await markTheForm(form);

    const rowsBefore = state.complianceDocuments.length;
    const objectsBefore = state.storageObjects.length;

    // THE READ OF THE TRANSPORTER IS HELD - the paint of the next user may not
    // land before the save of the stale form.
    const release = holdTable(state, 'transporters');

    try {
      const readsBefore = theReadsOf(state, 'transporters');

      await anotherTabSignsInAndThePaintIsHeld(
        context,
        page,
        state,
        'transporters',
        readsBefore,
        USER_ID_TWO,
        USER_EMAIL_TWO,
      );

      // THE SCREEN OF THE READER THAT IS GONE IS BLANK - SF-E (DENNIS 15h).
      //   The form of the reader that is gone is NOT on the screen any more:
      //   the neutral page of the change of the reader is on the screen and
      //   the form of the reader that is gone went with it.  The reader that
      //   is here may not read the words of the reader that is gone and may
      //   not type into his form - the words that were on the screen were
      //   the words of a reader that is NOT there any more.
      const stale = theStaleForm(page, ADD);

      await expect(stale).toHaveCount(0);

      await expect(page.getByRole('status')).toHaveText('Loading your access...');

      // THE BARRIER OF THE NOTHING - a write that must never come.
      await nothingCame(page, state);

      expect(theInsertsOfTheDocuments(state)).toEqual([]);
      expect(theUpdatesOfTheDocuments(state)).toEqual([]);
      expect(storageUploadCallsOf(state)).toEqual([]);

      // AND THE "DATABASE" OF THE FAKE HAS NO ROW AND NO OBJECT OF THE NEXT USER.
      expect(state.complianceDocuments).toHaveLength(rowsBefore);
      expect(state.storageObjects).toHaveLength(objectsBefore);
    } finally {
      release();
    }
  });

  // -------------------------------------------------------------------------
  // Y2 - THE SAME USER SIGNS IN AGAIN (E15)
  // -------------------------------------------------------------------------

  test('Y2: the form of the screen before a sign-in of the SAME user writes NOTHING after the paint', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await listenForSessions(page);

    await openTheSection(page);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);

    await expect(form).toBeVisible();

    await fillTheDocument(form, 'E2E UI6 Y2 Of The Same User', 'Transporter', '2027-06-01');
    await chooseTheFile(form, PDF_OF_UI6);
    await markTheForm(form);
    await keepTheNodeOfTheForm(form);
    await markTheSection(page);

    const tokenBefore = await theTokenOf(form);
    const rowsBefore = state.complianceDocuments.length;
    const objectsBefore = state.storageObjects.length;

    // THE SAME USER SIGNS IN AGAIN - a new session of the same reader, and the
    // paint that follows moves the token of the open forms.
    await otherTabSignsIn(context, page, USER_ID, USER_EMAIL);
    await waitForTheSessionOf(page, USER_ID);

    // THE PAINT LANDS - the node of the form that was on the screen is not in
    // the document any more, and the section of the documents is painted again.
    await expect
      .poll(() => theKeptNodeIsOnTheScreen(page), {
        timeout: 20_000,
        message: 'the paint of the new session of the same user never came',
      })
      .toBe(false);

    await theSectionWasPaintedAgain(page);

    // THE FORM OF THE SCREEN IS THE FORM OF THE PAINT.
    const painted = theFormOfTheAdd(page);

    await expect(painted).toBeVisible();

    // THE FORM THE READER WAS LOOKING AT IS PUT BACK ON THE SCREEN - it is the
    // very node, with its listeners and with the number of the open it belongs
    // to, and that number is not the number of now any more.
    await putTheKeptNodeBack(page);

    const stale = theStaleForm(page, ADD);

    await expect(stale).toBeVisible();
    expect(await theTokenOf(stale)).toBe(tokenBefore);

    await stale.getByRole('button', { name: /^save$/i }).click();

    await nothingCame(page, state);

    expect(theInsertsOfTheDocuments(state)).toEqual([]);
    expect(theUpdatesOfTheDocuments(state)).toEqual([]);
    expect(storageUploadCallsOf(state)).toEqual([]);
    expect(state.complianceDocuments).toHaveLength(rowsBefore);
    expect(state.storageObjects).toHaveLength(objectsBefore);
  });

  // -------------------------------------------------------------------------
  // Y3 - THE SAME USER SIGNS IN AGAIN WHILE THE ROW IS ON ITS WAY (E15)
  // -------------------------------------------------------------------------

  test('Y3: a sign-in of the SAME user that lands while the row is on its way sends NO upload', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await listenForSessions(page);

    await openTheSection(page);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);

    await expect(form).toBeVisible();

    await fillTheDocument(form, 'E2E UI6 Y3 Row On Its Way', 'Transporter', '2027-06-01');
    await chooseTheFile(form, PDF_OF_UI6);
    await markTheSection(page);

    // THE ROW IS HELD - the answer of the row has not come yet.
    const release = holdWrites(state);

    try {
      await form.getByRole('button', { name: /^save$/i }).click();

      await expect.poll(() => theInsertsOfTheDocuments(state).length).toBe(1);

      // THE SAME USER SIGNS IN AGAIN - and the paint that follows moves the
      // token of the open forms.
      await otherTabSignsIn(context, page, USER_ID, USER_EMAIL);
      await waitForTheSessionOf(page, USER_ID);

      // THE BARRIER OF THE PAINT - the section of the documents is painted
      // again, and that paint is the one that moves the token.
      await theSectionWasPaintedAgain(page);
    } finally {
      release();
    }

    await nothingCame(page, state);

    // THE ROW WAS SENT UNDER THE FIRST SESSION - AND NO OBJECT WAS UPLOADED.
    expect(theInsertsOfTheDocuments(state)).toHaveLength(1);
    expect(storageUploadCallsOf(state)).toEqual([]);
    expect(theUpdatesOfTheDocuments(state)).toEqual([]);
  });

  // -------------------------------------------------------------------------
  // Y4 - THE STALE EDIT FORM
  // -------------------------------------------------------------------------

  test('Y4: the screen of the reader that is gone is BLANK and the stale EDIT form sends NOTHING after another user signed in', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await listenForSessions(page);

    await openTheSection(page);

    const row = theRowOfTheDocument(page, PDF_OF_UI6.name);

    await row.getByRole('button', { name: /^edit metadata$/i }).click();

    const form = theFormOfTheEdit(page, DOCUMENT_UI6_ONE.id);

    await expect(form).toBeVisible();

    await markTheForm(form);

    const rowBefore = { ...state.complianceDocuments.find((one) => one.id === DOCUMENT_UI6_ONE.id) };

    const release = holdTable(state, 'transporters');

    try {
      const readsBefore = theReadsOf(state, 'transporters');

      await anotherTabSignsInAndThePaintIsHeld(
        context,
        page,
        state,
        'transporters',
        readsBefore,
        USER_ID_TWO,
        USER_EMAIL_TWO,
      );

      // THE SCREEN OF THE READER THAT IS GONE IS BLANK - SF-E (DENNIS 15h).
      //   The form of the reader that is gone is NOT on the screen any more:
      //   the neutral page of the change of the reader is on the screen and
      //   the form of the reader that is gone went with it.  The reader that
      //   is here may not read the words of the reader that is gone and may
      //   not type into his form - the words that were on the screen were
      //   the words of a reader that is NOT there any more.
      const stale = theStaleForm(page, `form[data-form="compliance-edit:${DOCUMENT_UI6_ONE.id}"]`);

      await expect(stale).toHaveCount(0);

      await expect(page.getByRole('status')).toHaveText('Loading your access...');

      // THE BARRIER OF THE NOTHING - a write that must never come.
      await nothingCame(page, state);

      expect(theUpdatesOfTheDocuments(state)).toEqual([]);
      expect(theInsertsOfTheDocuments(state)).toEqual([]);
      expect(storageUploadCallsOf(state)).toEqual([]);

      // THE ROW OF THE DOCUMENT IS THE ROW THAT IT WAS.
      const stored = state.complianceDocuments.find((one) => one.id === DOCUMENT_UI6_ONE.id);

      expect(stored).toEqual(rowBefore);
    } finally {
      release();
    }
  });

  // -------------------------------------------------------------------------
  // Y5 - THE STALE REPLACE FORM
  // -------------------------------------------------------------------------

  test('Y5: the screen of the reader that is gone is BLANK and the stale REPLACE form sends NOTHING after another user signed in', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await listenForSessions(page);

    await openTheSection(page);

    const row = theRowOfTheDocument(page, PDF_OF_UI6.name);

    await row.getByRole('button', { name: /^replace document$/i }).click();

    const form = theFormOfTheReplace(page, DOCUMENT_UI6_ONE.id);

    await expect(form).toBeVisible();

    await fillTheDocument(form, 'E2E UI6 Y5 Of The Next User', 'Transporter', '2027-06-01');
    await chooseTheFile(form, PDF_OF_UI6_TWO);
    await markTheForm(form);

    const rowsBefore = state.complianceDocuments.length;
    const objectsBefore = state.storageObjects.length;

    const release = holdTable(state, 'transporters');

    try {
      const readsBefore = theReadsOf(state, 'transporters');

      await anotherTabSignsInAndThePaintIsHeld(
        context,
        page,
        state,
        'transporters',
        readsBefore,
        USER_ID_TWO,
        USER_EMAIL_TWO,
      );

      // THE SCREEN OF THE READER THAT IS GONE IS BLANK - SF-E (DENNIS 15h).
      //   The form of the reader that is gone is NOT on the screen any more:
      //   the neutral page of the change of the reader is on the screen and
      //   the form of the reader that is gone went with it.  The reader that
      //   is here may not read the words of the reader that is gone and may
      //   not type into his form - the words that were on the screen were
      //   the words of a reader that is NOT there any more.
      const stale = theStaleForm(
        page,
        `form[data-form="compliance-replace:${DOCUMENT_UI6_ONE.id}"]`,
      );

      await expect(stale).toHaveCount(0);

      await expect(page.getByRole('status')).toHaveText('Loading your access...');

      // THE BARRIER OF THE NOTHING - a write that must never come.
      await nothingCame(page, state);

      expect(theInsertsOfTheDocuments(state)).toEqual([]);
      expect(theUpdatesOfTheDocuments(state)).toEqual([]);
      expect(storageUploadCallsOf(state)).toEqual([]);
      expect(state.complianceDocuments).toHaveLength(rowsBefore);
      expect(state.storageObjects).toHaveLength(objectsBefore);
    } finally {
      release();
    }
  });

  // -------------------------------------------------------------------------
  // Y6 - THE STALE RETRY FORM
  // -------------------------------------------------------------------------

  test('Y6: the screen of the reader that is gone is BLANK and the stale RETRY form lists NOTHING and uploads NOTHING after another user signed in', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await listenForSessions(page);

    await openTheSection(page);

    // THE ROW OF THE FIXTURE THAT HAS NO OBJECT - the retry of its upload.
    const row = theRowOfTheDocument(page, 'e2e-ui6-truck-licence.pdf');

    await row.getByRole('button', { name: /^retry upload$/i }).click();

    const form = theFormOfTheRetry(page, DOCUMENT_UI6_TWO.id);

    await expect(form).toBeVisible();

    await chooseTheFile(form, PDF_OF_UI6);
    await markTheForm(form);

    const objectsBefore = state.storageObjects.length;

    const release = holdTable(state, 'transporters');

    try {
      const readsBefore = theReadsOf(state, 'transporters');
      const listsBefore = storageListCallsOf(state).length;

      await anotherTabSignsInAndThePaintIsHeld(
        context,
        page,
        state,
        'transporters',
        readsBefore,
        USER_ID_TWO,
        USER_EMAIL_TWO,
      );

      // THE SCREEN OF THE READER THAT IS GONE IS BLANK - SF-E (DENNIS 15h).
      //   The form of the reader that is gone is NOT on the screen any more:
      //   the neutral page of the change of the reader is on the screen and
      //   the form of the reader that is gone went with it.  The reader that
      //   is here may not read the words of the reader that is gone and may
      //   not type into his form - the words that were on the screen were
      //   the words of a reader that is NOT there any more.
      const stale = theStaleForm(page, `form[data-form="compliance-retry:${DOCUMENT_UI6_TWO.id}"]`);

      await expect(stale).toHaveCount(0);

      await expect(page.getByRole('status')).toHaveText('Loading your access...');

      // THE BARRIER OF THE NOTHING - a write that must never come.
      await nothingCame(page, state);

      // THE STALE FORM IS REFUSED BEFORE ANY REQUEST AT ALL - the folder is
      // not even listed.
      expect(storageListCallsOf(state)).toHaveLength(listsBefore);
      expect(storageUploadCallsOf(state)).toEqual([]);
      expect(theInsertsOfTheDocuments(state)).toEqual([]);
      expect(theUpdatesOfTheDocuments(state)).toEqual([]);
      expect(state.storageObjects).toHaveLength(objectsBefore);
    } finally {
      release();
    }
  });

  // -------------------------------------------------------------------------
  // Y7 - THE STALE FORM AFTER A WALK TO ANOTHER ROUTE
  // -------------------------------------------------------------------------

  test('Y7: the stale ADD form sends NOTHING after the walk to another route', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await listenForSessions(page);

    await openTheSection(page);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);

    await expect(form).toBeVisible();

    await fillTheDocument(form, 'E2E UI6 Y7 Of The Next Screen', 'Transporter', '2027-06-01');
    await chooseTheFile(form, PDF_OF_UI6);
    await markTheForm(form);

    const rowsBefore = state.complianceDocuments.length;
    const objectsBefore = state.storageObjects.length;

    // THE READ OF THE LIST OF THE TRANSPORTERS IS HELD - the next screen may
    // not land before the save of the stale form.
    const release = holdTable(state, 'transporters');

    try {
      const readsBefore = theReadsOf(state, 'transporters');

      await page.getByRole('button', { name: /^back$/i }).first().click();

      await expect(page).toHaveURL(/\/transporters$/);
      await theHeldPaintCame(state, 'transporters', readsBefore);

      // THE FORM OF THE PAGE THAT WAS LEFT IS STILL THE FORM OF THE SCREEN.
      const stale = theStaleForm(page, ADD);

      await expect(stale).toBeVisible();

      await stale.getByRole('button', { name: /^save$/i }).click();

      await nothingCame(page, state);

      expect(theInsertsOfTheDocuments(state)).toEqual([]);
      expect(theUpdatesOfTheDocuments(state)).toEqual([]);
      expect(storageUploadCallsOf(state)).toEqual([]);
      expect(state.complianceDocuments).toHaveLength(rowsBefore);
      expect(state.storageObjects).toHaveLength(objectsBefore);
    } finally {
      release();
    }
  });

  // -------------------------------------------------------------------------
  // Y8 - THE REUSABLE SCOPE OF THE ADD
  // -------------------------------------------------------------------------

  test('Y8: the stale ADD form sends NOTHING after the next user opened an ADD form of the same scope', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await listenForSessions(page);

    await openTheSection(page);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);

    await expect(form).toBeVisible();

    await fillTheDocument(form, 'E2E UI6 Y8 Of The Reader That Is Gone', 'Transporter', '2027-06-01');
    await chooseTheFile(form, PDF_OF_UI6);
    await markTheForm(form);
    await keepTheNodeOfTheForm(form);

    const tokenOfTheStale = await theTokenOf(form);
    const rowsBefore = state.complianceDocuments.length;
    const objectsBefore = state.storageObjects.length;

    // ANOTHER USER - and the paint of his screen lands.
    await otherTabSignsIn(context, page, USER_ID_TWO, USER_EMAIL_TWO);
    await waitForTheSessionOf(page, USER_ID_TWO);

    await expect
      .poll(() => theKeptNodeIsOnTheScreen(page), {
        timeout: 20_000,
        message: 'the paint of the next user never came',
      })
      .toBe(false);

    // THE NEXT USER OPENS AN ADD FORM - the very same scope as the stale one.
    await page.getByRole('button', { name: /^add document$/i }).click();

    const fresh = theFormOfTheAdd(page);

    await expect(fresh).toBeVisible();
    expect(await theTokenOf(fresh)).not.toBe(tokenOfTheStale);

    // THE FORM OF THE READER THAT IS GONE IS PUT BACK ON THE SCREEN.
    await putTheKeptNodeBack(page);

    const stale = theStaleForm(page, ADD);

    await expect(stale).toBeVisible();

    await stale.getByRole('button', { name: /^save$/i }).click();

    await nothingCame(page, state);

    expect(theInsertsOfTheDocuments(state)).toEqual([]);
    expect(theUpdatesOfTheDocuments(state)).toEqual([]);
    expect(storageUploadCallsOf(state)).toEqual([]);
    expect(state.complianceDocuments).toHaveLength(rowsBefore);
    expect(state.storageObjects).toHaveLength(objectsBefore);
  });

  // -------------------------------------------------------------------------
  // Y9 - THE REUSABLE SCOPE OF THE RETRY, AND THE RECHECK BEFORE ITS UPLOAD
  // -------------------------------------------------------------------------

  test('Y9: a user change that lands while the folder of a RETRY is listed sends NO upload', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await listenForSessions(page);

    await openTheSection(page);

    // THE ROW OF THE FIXTURE THAT HAS NO OBJECT - the retry of its upload.
    const row = theRowOfTheDocument(page, 'e2e-ui6-truck-licence.pdf');

    await row.getByRole('button', { name: /^retry upload$/i }).click();

    const form = theFormOfTheRetry(page, DOCUMENT_UI6_TWO.id);

    await expect(form).toBeVisible();

    await chooseTheFile(form, PDF_OF_UI6);

    const listsBefore = storageListCallsOf(state).length;
    const objectsBefore = state.storageObjects.length;

    // THE LIST OF THE FOLDER IS HELD - the retry lists the folder FIRST.
    const release = holdStorage(state, 'list');

    try {
      await form.getByRole('button', { name: /^retry upload$/i }).click();

      await expect.poll(() => storageListCallsOf(state).length).toBe(listsBefore + 1);

      // THE USER CHANGES BETWEEN THE LIST AND THE UPLOAD.
      await otherTabSignsIn(context, page, USER_ID_TWO, USER_EMAIL_TWO);
      await waitForTheSessionOf(page, USER_ID_TWO);
    } finally {
      release();
    }

    await nothingCame(page, state);

    // THE FOLDER WAS LISTED - AND NO OBJECT WAS UPLOADED.
    expect(storageListCallsOf(state).length).toBeGreaterThan(listsBefore);
    expect(storageUploadCallsOf(state)).toEqual([]);
    expect(theInsertsOfTheDocuments(state)).toEqual([]);
    expect(theUpdatesOfTheDocuments(state)).toEqual([]);
    expect(state.storageObjects).toHaveLength(objectsBefore);
  });
});

// ---------------------------------------------------------------------------
// Z1..Z5 - THE TOKEN MOVES AT THE SIGN-IN OF THE SAME USER (E16)
//
// THE WINDOW THAT E16 CLOSES
//   At 4350f25 a new sign-in of the SAME user only sets a flag
//   (`ui6TokenMustMove`, main.ts:6516) and the flag is consumed by the next
//   STAMP of the section (`stampTheOpenToken`, main.ts:4110).  The stamp comes
//   after the three reads of the paint of the detail and after the read of the
//   documents.  A save needs no paint: while those reads are held, a same-user
//   SIGNED_IN followed by Save on the form that is still on the screen WRITES -
//   one row and one object.  A sign-in whose paint never comes (a read that
//   fails, a reader who never looks again) leaves that window open for ever.
//
//   E16 moves the token AT the event: the form that is on the screen becomes
//   stale at once and sends nothing.  These tests are RED at 4350f25 and GREEN
//   once the token moves at the event.
//
// THE PROOF
//   The read that the paint needs is HELD, the sign-in of the same user is
//   heard, the form that was open is asserted to be STILL ON THE SCREEN, and
//   its Save is clicked.  Nothing may leave the browser.
//
// Z5 IS THE CONTROL OF THE OTHER DIRECTION
//   A TOKEN_REFRESHED of the same user is NOT a sign-in: the form stays the
//   form of now and the reader may still save.  Without Z5, "move the token on
//   every event of the auth" would pass Z1..Z4 and cost the reader his work.
// ---------------------------------------------------------------------------

/**
 * The events of the auth that this tab heard - the names of the events of the
 * channel of the session, not only the users.
 *
 * @param page the page of the browser
 */
async function listenForTheEventsOfTheAuth(page: Page): Promise<void> {
  await page.evaluate((name) => {
    const win = window as unknown as { __ui6AuthEvents?: string[] };

    win.__ui6AuthEvents = [];

    const probe = new BroadcastChannel(name);

    probe.addEventListener('message', (event) => {
      const data = event.data as { event?: string } | null;

      win.__ui6AuthEvents?.push(data?.event ?? '');
    });
  }, STORAGE_KEY);
}

/**
 * The events of the auth that this tab heard.
 *
 * @param page the page of the browser
 * @returns the names of the events
 */
async function heardEvents(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const win = window as unknown as { __ui6AuthEvents?: string[] };

    return win.__ui6AuthEvents ?? [];
  });
}

/**
 * Another tab of the same browser REFRESHES the token of the same user - the
 * session of the browser is written again with a life that is INSIDE the
 * margin of the SDK, so the tab that starts with it asks the fake for a new
 * token and tells the other tabs of the browser of the TOKEN_REFRESHED.
 *
 *   WHY THE SESSION IS WRITTEN BEFORE THE TAB STARTS
 *     A tab that starts with a session that is NOT inside the margin tells the
 *     browser of a SIGNED_IN - the session that it found.  That is a sign-in
 *     and not a refresh, and it is not what this control is about: the session
 *     of the browser is written first, so that the start of the other tab is a
 *     refresh and nothing else.
 *
 *   It is NOT a sign-in: the session of the browser is written again with the
 *   SAME user and nobody signs in anywhere.
 *
 * @param context the browser
 * @param page    the page that waits for the event
 */
async function otherTabRefreshesTheToken(context: BrowserContext, page: Page): Promise<void> {
  // 60 SECONDS OF LIFE - inside the margin of 90 seconds of the SDK.
  await writeSession(page, 60, USER_ID, USER_EMAIL);

  // ONLY THE EVENTS FROM HERE ON COUNT
  await page.evaluate(() => {
    const win = window as unknown as { __ui6AuthEvents?: string[] };

    win.__ui6AuthEvents = [];
  });

  const other = await context.newPage();

  await other.goto('/loads');
}

test.describe('the token moves at the sign-in of the same user (E16)', () => {
  // -------------------------------------------------------------------------
  // Z1 - THE ADD FORM
  // -------------------------------------------------------------------------

  test('Z1: the ADD form of the screen sends NOTHING after a sign-in of the SAME user whose paint is held', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await listenForSessions(page);

    await openTheSection(page);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);

    await expect(form).toBeVisible();

    await fillTheDocument(form, 'E2E UI6 Z1 Of The Same User', 'Transporter', '2027-06-01');
    await chooseTheFile(form, PDF_OF_UI6);
    await markTheForm(form);

    const rowsBefore = state.complianceDocuments.length;
    const objectsBefore = state.storageObjects.length;

    // THE READ OF THE PAINT IS HELD - the stamp that moves the token at
    // 4350f25 may not come before the save of the form.
    const release = holdTable(state, 'transporters');

    try {
      const readsBefore = theReadsOf(state, 'transporters');

      await anotherTabSignsInAndThePaintIsHeld(
        context,
        page,
        state,
        'transporters',
        readsBefore,
        USER_ID,
        USER_EMAIL,
      );

      // THE FORM THAT WAS OPEN IS STILL THE FORM OF THE SCREEN.
      const stale = theStaleForm(page, ADD);

      await expect(stale).toBeVisible();

      await stale.getByRole('button', { name: /^save$/i }).click();

      await nothingCame(page, state);

      expect(theInsertsOfTheDocuments(state)).toEqual([]);
      expect(theUpdatesOfTheDocuments(state)).toEqual([]);
      expect(storageUploadCallsOf(state)).toEqual([]);
      expect(state.complianceDocuments).toHaveLength(rowsBefore);
      expect(state.storageObjects).toHaveLength(objectsBefore);
    } finally {
      release();
    }
  });

  // -------------------------------------------------------------------------
  // Z2 - THE EDIT FORM OF THE METADATA
  // -------------------------------------------------------------------------

  test('Z2: the EDIT form of the screen sends NOTHING after a sign-in of the SAME user whose paint is held', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await listenForSessions(page);

    await openTheSection(page);

    const row = theRowOfTheDocument(page, PDF_OF_UI6.name);

    await row.getByRole('button', { name: /^edit metadata$/i }).click();

    const form = theFormOfTheEdit(page, DOCUMENT_UI6_ONE.id);

    await expect(form).toBeVisible();

    await markTheForm(form);

    const rowBefore = {
      ...state.complianceDocuments.find((one) => one.id === DOCUMENT_UI6_ONE.id),
    };

    const release = holdTable(state, 'transporters');

    try {
      const readsBefore = theReadsOf(state, 'transporters');

      await anotherTabSignsInAndThePaintIsHeld(
        context,
        page,
        state,
        'transporters',
        readsBefore,
        USER_ID,
        USER_EMAIL,
      );

      const stale = theStaleForm(page, `form[data-form="compliance-edit:${DOCUMENT_UI6_ONE.id}"]`);

      await expect(stale).toBeVisible();

      // THE TYPING COMES AFTER THE SIGN-IN - the body of the write is not empty.
      await stale.locator('[name="document_type"]').fill('E2E UI6 Z2 Of The Same User');

      await stale.getByRole('button', { name: /^save$/i }).click();

      await nothingCame(page, state);

      expect(theUpdatesOfTheDocuments(state)).toEqual([]);
      expect(theInsertsOfTheDocuments(state)).toEqual([]);
      expect(storageUploadCallsOf(state)).toEqual([]);

      // THE ROW OF THE DOCUMENT IS THE ROW THAT IT WAS.
      const stored = state.complianceDocuments.find((one) => one.id === DOCUMENT_UI6_ONE.id);

      expect(stored).toEqual(rowBefore);
    } finally {
      release();
    }
  });

  // -------------------------------------------------------------------------
  // Z3 - THE REPLACE FORM
  // -------------------------------------------------------------------------

  test('Z3: the REPLACE form of the screen sends NOTHING after a sign-in of the SAME user whose paint is held', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await listenForSessions(page);

    await openTheSection(page);

    const row = theRowOfTheDocument(page, PDF_OF_UI6.name);

    await row.getByRole('button', { name: /^replace document$/i }).click();

    const form = theFormOfTheReplace(page, DOCUMENT_UI6_ONE.id);

    await expect(form).toBeVisible();

    await fillTheDocument(form, 'E2E UI6 Z3 Of The Same User', 'Transporter', '2027-06-01');
    await chooseTheFile(form, PDF_OF_UI6_TWO);
    await markTheForm(form);

    const rowsBefore = state.complianceDocuments.length;
    const objectsBefore = state.storageObjects.length;

    const release = holdTable(state, 'transporters');

    try {
      const readsBefore = theReadsOf(state, 'transporters');

      await anotherTabSignsInAndThePaintIsHeld(
        context,
        page,
        state,
        'transporters',
        readsBefore,
        USER_ID,
        USER_EMAIL,
      );

      const stale = theStaleForm(
        page,
        `form[data-form="compliance-replace:${DOCUMENT_UI6_ONE.id}"]`,
      );

      await expect(stale).toBeVisible();

      await stale.getByRole('button', { name: /^save$/i }).click();

      await nothingCame(page, state);

      expect(theInsertsOfTheDocuments(state)).toEqual([]);
      expect(theUpdatesOfTheDocuments(state)).toEqual([]);
      expect(storageUploadCallsOf(state)).toEqual([]);
      expect(state.complianceDocuments).toHaveLength(rowsBefore);
      expect(state.storageObjects).toHaveLength(objectsBefore);
    } finally {
      release();
    }
  });

  // -------------------------------------------------------------------------
  // Z4 - THE RETRY FORM
  // -------------------------------------------------------------------------

  test('Z4: the RETRY form of the screen uploads NOTHING and writes NO row after a sign-in of the SAME user whose paint is held', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await listenForSessions(page);

    await openTheSection(page);

    // THE ROW OF THE FIXTURE THAT HAS NO OBJECT - the retry of its upload.
    const row = theRowOfTheDocument(page, 'e2e-ui6-truck-licence.pdf');

    await row.getByRole('button', { name: /^retry upload$/i }).click();

    const form = theFormOfTheRetry(page, DOCUMENT_UI6_TWO.id);

    await expect(form).toBeVisible();

    await chooseTheFile(form, PDF_OF_UI6);
    await markTheForm(form);

    const rowsBefore = state.complianceDocuments.length;
    const objectsBefore = state.storageObjects.length;

    const release = holdTable(state, 'transporters');

    try {
      const readsBefore = theReadsOf(state, 'transporters');

      await anotherTabSignsInAndThePaintIsHeld(
        context,
        page,
        state,
        'transporters',
        readsBefore,
        USER_ID,
        USER_EMAIL,
      );

      const stale = theStaleForm(page, `form[data-form="compliance-retry:${DOCUMENT_UI6_TWO.id}"]`);

      await expect(stale).toBeVisible();

      await stale.getByRole('button', { name: /^retry upload$/i }).click();

      await nothingCame(page, state);

      // NO OBJECT AND NO ROW - the folder may be listed or not, the write of
      // the row and the upload of the object are what may never happen.
      expect(storageUploadCallsOf(state)).toEqual([]);
      expect(theInsertsOfTheDocuments(state)).toEqual([]);
      expect(theUpdatesOfTheDocuments(state)).toEqual([]);
      expect(state.complianceDocuments).toHaveLength(rowsBefore);
      expect(state.storageObjects).toHaveLength(objectsBefore);
    } finally {
      release();
    }
  });

  // -------------------------------------------------------------------------
  // Z5 - THE CONTROL: A TOKEN THAT WAS REFRESHED IS NOT A SIGN-IN
  // -------------------------------------------------------------------------

  test('Z5: a TOKEN_REFRESHED of the SAME user does NOT make the form stale - the reader still saves', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await listenForTheEventsOfTheAuth(page);

    await openTheSection(page);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);

    await expect(form).toBeVisible();

    await fillTheDocument(form, 'E2E UI6 Z5 Of The Refreshed Token', 'Transporter', '2027-06-01');
    await chooseTheFile(form, PDF_OF_UI6);
    await markTheForm(form);

    const rowsBefore = state.complianceDocuments.length;
    const objectsBefore = state.storageObjects.length;

    // THE READ OF THE PAINT IS HELD - the form of the screen stays the form
    // that the reader was looking at.
    const release = holdTable(state, 'transporters');

    try {
      const readsBefore = theReadsOf(state, 'transporters');

      await otherTabRefreshesTheToken(context, page);

      await expect
        .poll(() => heardEvents(page), {
          timeout: 20_000,
          message: 'the refresh of the token of the other tab was never heard',
        })
        .toContain('TOKEN_REFRESHED');

      // THE EVENT IS A REFRESH AND NOTHING ELSE - no sign-in was heard, so the
      // token of the open forms may not move.
      expect(await heardEvents(page)).not.toContain('SIGNED_IN');

      await theHeldPaintCame(state, 'transporters', readsBefore);

      const open = theStaleForm(page, ADD);

      await expect(open).toBeVisible();

      await open.getByRole('button', { name: /^save$/i }).click();

      // THE READER STILL SAVES - one row and one object leave the browser.
      await expect
        .poll(() => theInsertsOfTheDocuments(state).length, { timeout: 20_000 })
        .toBe(1);
      await expect.poll(() => storageUploadCallsOf(state).length, { timeout: 20_000 }).toBe(1);

      expect(state.complianceDocuments).toHaveLength(rowsBefore + 1);
      expect(state.storageObjects).toHaveLength(objectsBefore + 1);
    } finally {
      release();
    }
  });
});

// ---------------------------------------------------------------------------
// PR #18 (UI-6) - THE SHOULD-FIXES OF DENNIS FOR THE FORMS OF UI-6.
//
// 1) THE TYPING IN A FORM THAT IS OVER FILLS THE FORM THAT IS NEXT
//    The open token of UI-6 guards the SAVE of a form - and nothing else.
//    The input listener of the form of a document (views/compliance.ts, line
//    371) and its change listener (line 381) call handleComplianceTyped
//    (main.ts, line 4506), and that writes the GLOBAL draft and the GLOBAL
//    touched set without looking at the token of the form it was called from.
//    When an opener (the Edit metadata of a row) moves the token on and its
//    paint is HELD, the form that is over is still on the screen: what is
//    typed in it belongs to NO form, and the form that is next must show the
//    row of its own row - and send nothing at all.
//
// 2) THE CONTROLS OF A FORM OF UI-6 DO NOT WAIT FOR THE WRITE
//    handleComplianceSave (main.ts, line 4861) returns in SILENCE when the
//    form is not the form of the token of now, and it holds NO control of the
//    form while its write is in flight.  The saving of UI-5 holds every
//    control of the form that was submitted (main.ts, line 4155) and tells
//    the reader that nothing was saved (line 4122).
//
// THE READ THAT IS HELD - THE PAINT OF THE TRANSPORTER
//   The section of the documents is painted into the holder of the screen of
//   the transporter, and that screen is painted again when the open of a form
//   moves the token on: the click of 'Edit metadata' calls render() (main.ts,
//   line 4485), and the render reads the transporter FIRST.  The read of the
//   transporters is therefore the read that keeps the form that is over on
//   the screen while the token moves on.
//
// EVERY RED TEST OF THIS BLOCK FAILS ON AN ASSERTION ABOUT THE DEFECT - and
// never on a locator and never on a timeout.
// ---------------------------------------------------------------------------

/** The stale document type - it belongs to NO row. */
const STALE_DOCUMENT_TYPE = 'E2E UI6 SI5 STALE DOCUMENT TYPE';

test.describe('PR #18: the typing in a form that is over fills the form that is next', () => {
  test('SI-5: the EDIT form of the metadata of a document shows the type of the row and sends NOTHING after a typing in the ADD form that is over', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTheSection(page);

    // THE FORM OF THE ADD OF A DOCUMENT IS ON THE SCREEN.
    await page.getByRole('button', { name: /^add document$/i }).click();

    const addForm = theFormOfTheAdd(page);

    await expect(addForm).toBeVisible();

    // THE READ OF THE PAINT OF THE TRANSPORTER IS HELD - the paint of the
    // Edit metadata may not land before the typing of the form that is still
    // on the screen.
    const release = holdTable(state, 'transporters');

    try {
      const readsBefore = theReadsOf(state, 'transporters');

      // THE SECOND OPEN OF THE SAME PAGE - openComplianceForm moves the token
      // on and the paint of it is held: the DOM still shows the ADD form.
      const row = theRowOfTheDocument(page, DOCUMENT_UI6_ONE.document_type);

      await row.getByRole('button', { name: /^edit metadata$/i }).click();

      await theHeldPaintCame(state, 'transporters', readsBefore);

      // THE FORM THAT IS STILL ON THE SCREEN IS THE FORM OF THE OPEN THAT IS
      // OVER - the token moved on when the Edit metadata was opened.
      await expect(addForm).toBeVisible();

      // THE TYPING IN THE FORM THAT IS OVER - it belongs to NO form at all.
      await addForm.locator('[name="document_type"]').fill(STALE_DOCUMENT_TYPE);
    } finally {
      release();
    }

    // THE PAINT OF THE EDIT CAME - the form of the edit of the metadata is on
    // the screen now.
    const editForm = theFormOfTheEdit(page, DOCUMENT_UI6_ONE.id);

    await expect(editForm).toBeVisible();

    // THE FORM SHOWS THE ROW OF THE DOCUMENT.  RED today: the form shows the
    // typing of the form that is over.
    await expect
      .soft(
        editForm.locator('[name="document_type"]'),
        'the form of the edit shows the typing of the form that is over',
      )
      .toHaveValue(DOCUMENT_UI6_ONE.document_type ?? '');

    // THE BARRIER OF THE NOTHING - a write that must never come.
    await editForm.getByRole('button', { name: /^save$/i }).click();

    await nothingCame(page, state);

    // NO PATCH OF THE DOCUMENT - the touched set of the form was not touched
    // by the typing of the form that is over.
    expect.soft(
      theUpdatesOfTheDocuments(state),
      'the Save of the NEW form sent a PATCH of the document',
    ).toHaveLength(0);
    expect.soft(
      theInsertsOfTheDocuments(state),
      'the Save of the NEW form sent an INSERT of a document',
    ).toHaveLength(0);

    // THE ROW OF THE DOCUMENT IS THE ROW THAT IT WAS.
    expect.soft(
      state.complianceDocuments.find((document) => document.id === DOCUMENT_UI6_ONE.id)
        ?.document_type,
      'the row of the document carries the stale value',
    ).toBe(DOCUMENT_UI6_ONE.document_type);
  });

  test('SI-5c: the EDIT form of the metadata of a document shows the type of the row when NO read is held', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTheSection(page);

    // NO READ IS HELD - the paint of the Edit metadata lands at once and the
    // form of the edit shows the row of the document.  This is the CONTROL of
    // SI-5: it is GREEN today and it has to stay green.
    const row = theRowOfTheDocument(page, DOCUMENT_UI6_ONE.document_type);

    await row.getByRole('button', { name: /^edit metadata$/i }).click();

    const editForm = theFormOfTheEdit(page, DOCUMENT_UI6_ONE.id);

    await expect(editForm).toBeVisible();

    await expect(editForm.locator('[name="document_type"]')).toHaveValue(
      DOCUMENT_UI6_ONE.document_type ?? '',
    );
  });
});

test.describe('PR #18: the form of UI-6 that is over says that NOTHING was saved', () => {
  test('UI6-F8: the stale ADD form of a document says that NOTHING was saved', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTheSection(page);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const addForm = theFormOfTheAdd(page);

    await expect(addForm).toBeVisible();

    await fillTheDocument(addForm, 'E2E UI6 UI6 Of The Silent Save', 'Transporter', '2027-06-01');
    await chooseTheFile(addForm, PDF_OF_UI6);

    // THE READ OF THE PAINT OF THE TRANSPORTER IS HELD - the paint of the
    // Edit metadata may not land before the save of the form that is still
    // on the screen.
    const release = holdTable(state, 'transporters');

    try {
      const readsBefore = theReadsOf(state, 'transporters');

      const row = theRowOfTheDocument(page, DOCUMENT_UI6_ONE.document_type);

      await row.getByRole('button', { name: /^edit metadata$/i }).click();

      await theHeldPaintCame(state, 'transporters', readsBefore);

      // THE FORM THAT IS STILL ON THE SCREEN IS A FORM THAT IS OVER.
      await expect(addForm).toBeVisible();

      await addForm.getByRole('button', { name: /^save$/i }).click();

      await nothingCame(page, state);

      // NOTHING WAS WRITTEN - the form is over and it may never write.
      expect(theInsertsOfTheDocuments(state)).toEqual([]);
      expect(theUpdatesOfTheDocuments(state)).toEqual([]);
      expect(storageUploadCallsOf(state)).toEqual([]);

      // AND THE READER IS TOLD THAT NOTHING WAS SAVED.  RED today: the save
      // of the form that is over is a no-op and the form says nothing at all.
      //
      // THE PAINT - the fix of the defect paints the form with the message,
      // and the paint of a stale save that says nothing paints nothing at
      // all: the words are read AFTER the paint had its chance.
      await page.waitForTimeout(500);

      const words = await addForm.locator('[role="alert"]').allTextContents();

      expect(
        words.join(' | '),
        'the save of the form that is over said NOTHING to the reader',
      ).toContain(NO_CHANGE);
    } finally {
      release();
    }
  });
});

test.describe('PR #18: the controls of a form of UI-6 wait for the write', () => {
  test('UI6-F10a: the ADD of a document - the reader is not left without a word', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTheSection(page);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);
    const input = form.locator('[name="document_type"]');

    await expect(form).toBeVisible();

    await fillTheDocument(form, 'E2E UI6 Document Typed In Flight', 'Transporter', '2027-06-01');
    await chooseTheFile(form, PDF_OF_UI6);

    // THE WRITE IS HELD - the answer of the server is not there yet.
    const release = holdWrites(state);

    try {
      await form.getByRole('button', { name: /^save$/i }).click();

      // THE BARRIER OF THE WRITE - the request is in the log of the fake.
      await expect.poll(() => theInsertsOfTheDocuments(state).length).toBe(1);

      // THE INPUTS OF THE FORM THAT WAS SUBMITTED ARE DISABLED - RED today:
      // the input is enabled and the typing is lost without a word.
      await expect
        .soft(
          input,
          'the input of the submitted form stayed ENABLED while its write was in flight',
        )
        .toBeDisabled();
    } finally {
      try {
        await waitForTheQuiet(page, () => callsOf(state).length, async () => {
          release();
        });
      } finally {
        release();
      }
    }
  });

  test('UI6-F10b: the EDIT of the metadata of a document - the reader is not left without a word', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTheSection(page);

    const row = theRowOfTheDocument(page, DOCUMENT_UI6_ONE.document_type);

    await row.getByRole('button', { name: /^edit metadata$/i }).click();

    const form = theFormOfTheEdit(page, DOCUMENT_UI6_ONE.id);
    const input = form.locator('[name="document_type"]');

    await expect(form).toBeVisible();

    await input.fill('E2E UI6 Document Typed In Flight');

    // THE WRITE IS HELD - the answer of the server is not there yet.
    const release = holdWrites(state);

    try {
      await form.getByRole('button', { name: /^save$/i }).click();

      // THE BARRIER OF THE WRITE - the request is in the log of the fake.
      await expect.poll(() => theUpdatesOfTheDocuments(state).length).toBe(1);

      // THE INPUTS OF THE FORM THAT WAS SUBMITTED ARE DISABLED - RED today:
      // the input is enabled and the typing is lost without a word.
      await expect
        .soft(
          input,
          'the input of the submitted form stayed ENABLED while its write was in flight',
        )
        .toBeDisabled();
    } finally {
      try {
        await waitForTheQuiet(page, () => callsOf(state).length, async () => {
          release();
        });
      } finally {
        release();
      }
    }
  });
});

// ---------------------------------------------------------------------------
// CX-7 AND CX-8 - THE CANCEL OF A FORM OF UI-6.
//
// THE PATTERN OF UI-5, CHECKED HERE
//   The must-fix of Dennis (15j, comment 7411427389) is that the four cancel
//   handlers of UI-5 clear their form and ask for a paint WITHOUT moving the
//   token of the open: while the paint waits for its read, the cancelled form
//   is still on the screen and it still carries the token of now - so the
//   save of that form writes.
//
//   THE CANCEL OF UI-6 IS NOT LIKE THAT
//     handleComplianceCancel calls throwAwayTheFormOfCompliance(), and that
//     calls moveTheOpenToken(): the token of the open moves with the cancel.
//     And handleComplianceSave asks, BEFORE any request and before the flag
//     of the write, whether the form that was sent carries the token of now
//     (carriesTheTokenOfNow): a form that was cancelled may write NOTHING.
//
//   THESE TWO TESTS ARE THE CONTROL OF UI-6
//     They prove that the same held read and the same Cancel-then-Save that
//     break UI-5 do NOT break UI-6: nothing is written and the rows of the
//     fake do not move.  They are GREEN at the head of the branch - and that
//     is the answer to the question "does the defect of UI-5 reach UI-6?".
//     NO.
//
// THE PROOF - THE WINDOW EXISTS
//   The read of the transporters is HELD, so the paint of the Cancel cannot
//   land: the cancelled form is still on the screen.  The test waits for the
//   REQUEST of that read (theHeldPaintCame) and proves that the form is still
//   there before it presses Save in it.
// ---------------------------------------------------------------------------

test.describe('CX-7 and CX-8: the Cancel of a form of UI-6', () => {
  test('CX-7: the CANCELLED ADD form of a document writes NOTHING when Save is pressed again', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTheSection(page);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);

    await expect(form).toBeVisible();

    // THE FORM IS FILLED COMPLETELY: a save that was NOT refused would write
    // the row of the document and would upload the object.
    await fillTheDocument(form, 'E2E UI6 Cancelled Document', 'Transporter', '2027-06-01');
    await chooseTheFile(form, PDF_OF_UI6);

    const rowsBefore = state.complianceDocuments.length;
    const objectsBefore = state.storageObjects.length;

    // THE READ OF THE TRANSPORTERS IS HELD - the paint of the Cancel may not
    // land before the save of the form that is still on the screen.
    const release = holdTable(state, 'transporters');

    try {
      const readsBefore = theReadsOf(state, 'transporters');

      // THE CANCEL OF THAT FORM - and of THAT form only.
      await form.getByRole('button', { name: /^cancel$/i }).click();

      // THE PAINT THAT THE CANCEL ASKED FOR IS HELD: the cancelled form is
      // STILL on the screen and the window of the stale save exists.
      await theHeldPaintCame(state, 'transporters', readsBefore);

      await expect(
        form,
        'the cancelled form of UI-6 is NOT on the screen any more - the window of the stale save does not exist',
      ).toBeVisible();

      await form.getByRole('button', { name: /^save$/i }).click();

      await nothingCame(page, state);

      // NOTHING WAS WRITTEN - no row, no update and no object.
      expect(theInsertsOfTheDocuments(state)).toEqual([]);
      expect(theUpdatesOfTheDocuments(state)).toEqual([]);
      expect(storageUploadCallsOf(state)).toEqual([]);
      expect(state.complianceDocuments).toHaveLength(rowsBefore);
      expect(state.storageObjects).toHaveLength(objectsBefore);
    } finally {
      release();
    }

    // THE CANCELLED FORM IS GONE once the paint of the Cancel lands.
    await expect(form).toHaveCount(0);

    // THE CONTROL OF THE GREEN
    //   The very same form, the very same role and the very same page DO
    //   write when the reader did NOT cancel: the refusal above was the
    //   refusal of the CANCELLED form and not the refusal of the role, of the
    //   page or of the fake.
    await page.getByRole('button', { name: /^add document$/i }).click();

    const formOfNow = theFormOfTheAdd(page);

    await expect(formOfNow).toBeVisible();

    await fillTheDocument(formOfNow, 'E2E UI6 Document Of The Control', 'Transporter', '2027-06-01');
    await chooseTheFile(formOfNow, PDF_OF_UI6);

    await formOfNow.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => theInsertsOfTheDocuments(state).length, { timeout: 20_000 }).toBe(1);

    expect(state.complianceDocuments).toHaveLength(rowsBefore + 1);

    // THE OBJECT IS THE SECOND PHASE - it follows the row.
    await expect
      .poll(() => storageUploadCallsOf(state).length, { timeout: 20_000 })
      .toBeGreaterThan(0);
  });

  test('CX-8: the CANCELLED EDIT form of the metadata of a document writes NOTHING when Save is pressed again', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTheSection(page);

    const row = theRowOfTheDocument(page, DOCUMENT_UI6_ONE.document_type);

    await row.getByRole('button', { name: /^edit metadata$/i }).click();

    const form = theFormOfTheEdit(page, DOCUMENT_UI6_ONE.id);

    await expect(form).toBeVisible();

    // THE FORM IS FILLED: a save that was NOT refused would update the row of
    // the document.
    await fillTheDocument(form, 'E2E UI6 Cancelled Metadata', '', '');

    const rowsBefore = state.complianceDocuments.length;
    const objectsBefore = state.storageObjects.length;

    // THE READ OF THE TRANSPORTERS IS HELD - the paint of the Cancel may not
    // land before the save of the form that is still on the screen.
    const release = holdTable(state, 'transporters');

    try {
      const readsBefore = theReadsOf(state, 'transporters');

      // THE CANCEL OF THAT FORM - and of THAT form only.
      await form.getByRole('button', { name: /^cancel$/i }).click();

      // THE PAINT THAT THE CANCEL ASKED FOR IS HELD: the cancelled form is
      // STILL on the screen and the window of the stale save exists.
      await theHeldPaintCame(state, 'transporters', readsBefore);

      await expect(
        form,
        'the cancelled form of UI-6 is NOT on the screen any more - the window of the stale save does not exist',
      ).toBeVisible();

      await form.getByRole('button', { name: /^save$/i }).click();

      await nothingCame(page, state);

      // NOTHING WAS WRITTEN - no row, no update and no object.
      expect(theInsertsOfTheDocuments(state)).toEqual([]);
      expect(theUpdatesOfTheDocuments(state)).toEqual([]);
      expect(storageUploadCallsOf(state)).toEqual([]);
      expect(state.complianceDocuments).toHaveLength(rowsBefore);
      expect(state.storageObjects).toHaveLength(objectsBefore);

      // AND THE ROW OF THE DOCUMENT IS THE ROW THAT IT WAS.
      const stored = state.complianceDocuments.find(
        (document) => document.id === DOCUMENT_UI6_ONE.id,
      );

      expect(stored?.document_type).toBe(DOCUMENT_UI6_ONE.document_type);
    } finally {
      release();
    }

    // THE CANCELLED FORM IS GONE once the paint of the Cancel lands.
    await expect(form).toHaveCount(0);

    // THE CONTROL OF THE GREEN
    //   The very same form, the very same role and the very same page DO
    //   write when the reader did NOT cancel: the refusal above was the
    //   refusal of the CANCELLED form and not the refusal of the role, of the
    //   page or of the fake.
    const rowOfNow = theRowOfTheDocument(page, DOCUMENT_UI6_ONE.document_type);

    await rowOfNow.getByRole('button', { name: /^edit metadata$/i }).click();

    const formOfNow = theFormOfTheEdit(page, DOCUMENT_UI6_ONE.id);

    await expect(formOfNow).toBeVisible();

    await fillTheDocument(formOfNow, 'E2E UI6 Metadata Of The Control', '', '');

    await formOfNow.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => theUpdatesOfTheDocuments(state).length, { timeout: 20_000 }).toBe(1);

    const storedOfNow = state.complianceDocuments.find(
      (document) => document.id === DOCUMENT_UI6_ONE.id,
    );

    expect(storedOfNow?.document_type).toBe('E2E UI6 Metadata Of The Control');
  });
});
