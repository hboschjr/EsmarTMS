import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';

import {
  STORAGE_KEY,
  USER_EMAIL,
  USER_ID,
  callsOf,
  freshState,
  holdTable,
  installMock,
  restCallsOf,
  storageUploadCallsOf,
  writeSession,
  type MockCall,
  type MockState,
} from './support/supabase-mock';
import { signIn } from './support/ui4b';
import { waitForTheQuiet } from './support/paint';
import {
  DOCUMENT_UI6_ONE,
  DOCUMENT_UI6_TWO,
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
// web/e2e/mocked/ui6-role.spec.ts - THE FORMS OF UI-6 THAT ARE STILL ON THE
// SCREEN AFTER THE ROLE OF THE SAME READER CHANGED (E17).
//
// THE DEFECT THIS FILE PROVES AWAY
//   The role of a reader is not his for ever: an administrator becomes a
//   finance reader while he is looking at the screen, with NO sign-out, NO
//   other user and NO walk to another route.  The tab learns of it the way it
//   learns of every change of his account - another tab refreshes the token,
//   this tab hears TOKEN_REFRESHED, the app reads the row of app_users again
//   and stores the new role.
//
//   At d122d34 that read changes NOTHING of the screen: the profile is stored
//   without a comparison to the role that was there, the auth callback clears
//   the forms of UI-6 only for SIGNED_OUT / PASSWORD_RECOVERY / another user
//   id, handleComplianceSave and the write phases check the token of the open
//   and the user - never the role - and views/compliance.ts paints
//   context.openForm whether the reader may write or not.  The ADD form stays
//   on the screen with the SAME data-open-token and its Save sends a POST to
//   compliance_documents.
//
// WHAT E17 ASKS FOR
//   * when the profile is read again and the role (or active) of the caller
//     differs from the stored one, the forms of UI-6 are thrown away and the
//     token of the open moves - at once, before any await;
//   * every write phase of UI-6 is gated on canWriteComplianceDocuments;
//   * a refresh that keeps the SAME role changes nothing (R6 - the reader
//     keeps his form and still saves);
//   * a save that is refused for the role is not silent for the reader.
//
// THE PROOF - THE APP LEARNS OF THE ROLE THROUGH ITS OWN READ
//   No reload of the page, no sign-out and no second user: the fake changes
//   state.role and another tab refreshes the token, and every test asserts
//   that the event this tab heard is TOKEN_REFRESHED and NOT SIGNED_IN.  The
//   barrier of the read of app_users waits for the profile to be read AGAIN,
//   and the barrier of the paint waits for the paint that follows it.
//
// THE STALE VARIANT (R2..R5, R7)
//   A test that clicks Save when the paint of the new role has already landed
//   proves nothing: the app has thrown the form away and there is no button to
//   click.  Those tests HOLD the read that the paint needs
//   (holdTable(state, 'transporters')), wait for that request to be ON ITS
//   WAY, and assert that the form of the old role is STILL ON THE SCREEN
//   before they click Save.  Nothing may leave the browser.
//
// THE HELPERS ARE THE HELPERS OF ui6-e12.spec.ts
//   This file is additive and the helpers of ui6-e12.spec.ts are not exported:
//   the same helpers are written out here, so that the tests of E12 and the
//   tests of E17 are two files that no change of one can break in the other.
//
// E18 - THE READ OF THE PROFILE THAT FAILS (F1..F3)
//   The role of the reader arrives with the read of app_users, and that read
//   may FAIL: the interface is told nothing about the role, it shows the screen
//   of the broken read ("Try again") and the reader tries again under a role
//   that the interface does not know.  That screen carries no form at all - so
//   the forms of UI-6 are thrown away by the failed read itself, whatever the
//   role of the reader is (F2 pins that: the role did not change and the form
//   goes all the same).
//   F1 is the downgrade behind the failed read; F3 is the stale variant of it.
// ---------------------------------------------------------------------------

test.use({ timezoneId: 'America/Los_Angeles' });

// ---------------------------------------------------------------------------
// THE HELPERS OF THIS FILE
// ---------------------------------------------------------------------------

/** The mark that tells the form of the role that is gone from a new form. */
const STALE = 'data-ui6-stale="marked"';

/** The form of the add of a document - the selector of the scope. */
const ADD = 'form[data-form="compliance-create"]';

/**
 * Marks the node of a form, so that the test can tell the form that was open
 * BEFORE the role changed from a form that the app opened after it.
 *
 * @param form the form of the document
 */
async function markTheForm(form: Locator): Promise<void> {
  await form.evaluate((node) => {
    node.setAttribute('data-ui6-stale', 'marked');
  });
}

/**
 * The form that was open before the role changed - the marked node.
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
 * Waits for the profile of the caller to be READ AGAIN by the app itself.
 *
 *   THE BARRIER OF THE ROLE
 *     The role of the reader lives in the row of app_users, and the app reads
 *     that row again after the event of the auth.  A test that clicks Save
 *     before that read arrived proves nothing: the app has not been told of
 *     the new role yet, and a form that writes would be no defect of the app.
 *     This barrier waits for the REQUEST of the read of app_users.
 *
 * @param state  the state of the fake
 * @param before the number of the reads of app_users before
 */
async function theProfileWasReadAgain(state: MockState, before: number): Promise<void> {
  await expect
    .poll(() => theReadsOf(state, 'app_users'), {
      timeout: 20_000,
      message: 'the profile of the caller was never read again',
    })
    .toBeGreaterThan(before);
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
 * follows the read of the new role.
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
 *     and not a refresh, and it is not what these tests are about: the session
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

/**
 * The refresh of the token of the other tab is HEARD by this tab, and it is a
 * refresh and nothing else.
 *
 *   The tests of this file are about a role that changed and NOT about a
 *   sign-in: a SIGNED_IN would move the token of the open forms for another
 *   reason (E16) and the test would be red or green for the wrong reason.
 *
 * @param page the page of the browser
 */
async function theRefreshWasHeard(page: Page): Promise<void> {
  await expect
    .poll(() => heardEvents(page), {
      timeout: 20_000,
      message: 'the refresh of the token of the other tab was never heard',
    })
    .toContain('TOKEN_REFRESHED');

  expect(await heardEvents(page)).not.toContain('SIGNED_IN');
}

/**
 * The screen of the broken read of the profile - the screen that carries no
 * form at all and the button that tries again.
 *
 * @param page the page of the browser
 * @returns the button that tries again
 */
async function theScreenOfTheBrokenRead(page: Page): Promise<Locator> {
  const retry = page.getByRole('button', { name: /^try again$/i });

  await expect(retry).toBeVisible();

  return retry;
}

/**
 * Waits until the reads that the refresh caused have all arrived - the fake
 * answers at once and a test that changes the answer of the profile while a
 * read of the profile is still on its way would change the answer of a read
 * that it did not mean to change.
 *
 * @param page  the page of the browser
 * @param state the state of the fake
 */
async function theReadsSettled(page: Page, state: MockState): Promise<void> {
  await waitForTheQuiet(page, () => callsOf(state).length, async () => {
    await page.waitForTimeout(300);
  });
}

/**
 * The events that this tab heard during the WHOLE test - a refresh and nothing
 * else.  A sign-in or a sign-out would throw the forms away for another reason
 * (E16, and the change of the reader) and the test would be green for a reason
 * that is not the reason of the test.
 *
 * @param page the page of the browser
 */
async function onlyTheRefreshWasHeard(page: Page): Promise<void> {
  const events = await heardEvents(page);

  expect(events).toContain('TOKEN_REFRESHED');
  expect(events).not.toContain('SIGNED_IN');
  expect(events).not.toContain('SIGNED_OUT');
}

// ---------------------------------------------------------------------------
// R1 - THE ADD FORM IS GONE ONCE THE NEW ROLE WAS READ
// ---------------------------------------------------------------------------

test.describe('a role change of the same reader throws the UI-6 forms away (E17)', () => {
  test('R1: the ADD form is GONE once the role of the same user was read again as finance', async ({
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

    await fillTheDocument(form, 'E2E UI6 R1 Of The Downgraded Role', 'Transporter', '2027-06-01');
    await chooseTheFile(form, PDF_OF_UI6);
    await markTheForm(form);
    await markTheSection(page);

    const profilesBefore = theReadsOf(state, 'app_users');

    // THE ROLE OF THE SAME USER CHANGES - no sign-out, no other user, no walk
    // to another route and no reload of this page.
    state.role = 'finance';

    await otherTabRefreshesTheToken(context, page);
    await theRefreshWasHeard(page);

    // THE APP LEARNS OF THE ROLE THROUGH ITS OWN READ OF THE PROFILE...
    await theProfileWasReadAgain(state, profilesBefore);

    // ...AND THE PAINT THAT FOLLOWS THAT READ LANDS - it is NOT held here.
    await theSectionWasPaintedAgain(page);

    // THE FORM OF THE ROLE THAT IS GONE IS NOT ON THE SCREEN ANY MORE.
    await expect(theFormOfTheAdd(page)).toHaveCount(0);
    await expect(theStaleForm(page, ADD)).toHaveCount(0);
  });

  // -------------------------------------------------------------------------
  // R2 - THE STALE ADD FORM
  // -------------------------------------------------------------------------

  test('R2: the stale ADD form sends NOTHING after the role of the same user became finance', async ({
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

    await fillTheDocument(form, 'E2E UI6 R2 Of The Downgraded Role', 'Transporter', '2027-06-01');
    await chooseTheFile(form, PDF_OF_UI6);
    await markTheForm(form);

    const tokenBefore = await theTokenOf(form);
    const rowsBefore = state.complianceDocuments.length;
    const objectsBefore = state.storageObjects.length;

    // THE READ OF THE PAINT IS HELD - the form of the screen stays the form
    // that the reader was looking at.
    const release = holdTable(state, 'transporters');

    try {
      const readsBefore = theReadsOf(state, 'transporters');
      const profilesBefore = theReadsOf(state, 'app_users');

      // THE ROLE OF THE SAME USER CHANGES.
      state.role = 'finance';

      await otherTabRefreshesTheToken(context, page);
      await theRefreshWasHeard(page);

      // THE PROFILE WAS READ AGAIN - the app knows the new role.
      await theProfileWasReadAgain(state, profilesBefore);

      // AND THE PAINT THAT FOLLOWS IS ON ITS WAY AND HELD.
      await theHeldPaintCame(state, 'transporters', readsBefore);

      // THE FORM OF THE ROLE THAT IS GONE IS STILL THE FORM OF THE SCREEN.
      const stale = theStaleForm(page, ADD);

      await expect(stale).toBeVisible();
      expect(await theTokenOf(stale)).toBe(tokenBefore);

      await stale.getByRole('button', { name: /^save$/i }).click();

      await nothingCame(page, state);

      expect(theInsertsOfTheDocuments(state)).toEqual([]);
      expect(theUpdatesOfTheDocuments(state)).toEqual([]);
      expect(storageUploadCallsOf(state)).toEqual([]);

      // AND THE "DATABASE" OF THE FAKE HAS NO ROW AND NO OBJECT OF THE NEW ROLE.
      expect(state.complianceDocuments).toHaveLength(rowsBefore);
      expect(state.storageObjects).toHaveLength(objectsBefore);
    } finally {
      release();
    }
  });

  // -------------------------------------------------------------------------
  // R3 - THE STALE EDIT FORM OF THE METADATA
  // -------------------------------------------------------------------------

  test('R3: the stale EDIT form sends NOTHING after the role of the same user became finance', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await listenForTheEventsOfTheAuth(page);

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
      const profilesBefore = theReadsOf(state, 'app_users');

      state.role = 'finance';

      await otherTabRefreshesTheToken(context, page);
      await theRefreshWasHeard(page);

      await theProfileWasReadAgain(state, profilesBefore);
      await theHeldPaintCame(state, 'transporters', readsBefore);

      const stale = theStaleForm(page, `form[data-form="compliance-edit:${DOCUMENT_UI6_ONE.id}"]`);

      await expect(stale).toBeVisible();

      // THE TYPING COMES AFTER THE ROLE CHANGED - the body of the write is not
      // empty.
      await stale.locator('[name="document_type"]').fill('E2E UI6 R3 Of The Downgraded Role');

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
  // R4 - THE STALE REPLACE FORM
  // -------------------------------------------------------------------------

  test('R4: the stale REPLACE form sends NOTHING after the role of the same user became finance', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await listenForTheEventsOfTheAuth(page);

    await openTheSection(page);

    const row = theRowOfTheDocument(page, PDF_OF_UI6.name);

    await row.getByRole('button', { name: /^replace document$/i }).click();

    const form = theFormOfTheReplace(page, DOCUMENT_UI6_ONE.id);

    await expect(form).toBeVisible();

    await fillTheDocument(form, 'E2E UI6 R4 Of The Downgraded Role', 'Transporter', '2027-06-01');
    await chooseTheFile(form, PDF_OF_UI6_TWO);
    await markTheForm(form);

    const rowsBefore = state.complianceDocuments.length;
    const objectsBefore = state.storageObjects.length;

    const release = holdTable(state, 'transporters');

    try {
      const readsBefore = theReadsOf(state, 'transporters');
      const profilesBefore = theReadsOf(state, 'app_users');

      state.role = 'finance';

      await otherTabRefreshesTheToken(context, page);
      await theRefreshWasHeard(page);

      await theProfileWasReadAgain(state, profilesBefore);
      await theHeldPaintCame(state, 'transporters', readsBefore);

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
  // R5 - THE STALE RETRY FORM
  // -------------------------------------------------------------------------

  test('R5: the stale RETRY form uploads NOTHING and writes NO row after the role of the same user became finance', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await listenForTheEventsOfTheAuth(page);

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
      const profilesBefore = theReadsOf(state, 'app_users');

      state.role = 'finance';

      await otherTabRefreshesTheToken(context, page);
      await theRefreshWasHeard(page);

      await theProfileWasReadAgain(state, profilesBefore);
      await theHeldPaintCame(state, 'transporters', readsBefore);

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
  // R6 - THE CONTROL: THE SAME ROLE CHANGES NOTHING
  // -------------------------------------------------------------------------

  test('R6: a TOKEN_REFRESHED of the same user with the SAME role keeps the form and the reader still saves', async ({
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

    await fillTheDocument(form, 'E2E UI6 R6 Of The Same Role', 'Transporter', '2027-06-01');
    await chooseTheFile(form, PDF_OF_UI6);
    await markTheSection(page);

    const rowsBefore = state.complianceDocuments.length;
    const objectsBefore = state.storageObjects.length;
    const profilesBefore = theReadsOf(state, 'app_users');

    // THE ROLE DOES NOT CHANGE - only the token of the same user is refreshed.
    await otherTabRefreshesTheToken(context, page);
    await theRefreshWasHeard(page);

    // THE PROFILE IS READ AGAIN AND THE ROLE IS THE ROLE THAT IT WAS.
    await theProfileWasReadAgain(state, profilesBefore);

    // THE PAINT THAT FOLLOWS LANDS - it is not held here.
    await theSectionWasPaintedAgain(page);

    // THE FORM OF THE READER IS STILL THE FORM OF THE SCREEN.
    const open = theFormOfTheAdd(page);

    await expect(open).toBeVisible();

    await open.getByRole('button', { name: /^save$/i }).click();

    // THE READER STILL SAVES - one row and one object leave the browser.
    await expect
      .poll(() => theInsertsOfTheDocuments(state).length, { timeout: 20_000 })
      .toBe(1);
    await expect.poll(() => storageUploadCallsOf(state).length, { timeout: 20_000 }).toBe(1);

    expect(state.complianceDocuments).toHaveLength(rowsBefore + 1);
    expect(state.storageObjects).toHaveLength(objectsBefore + 1);
  });

  // -------------------------------------------------------------------------
  // R7 - THE CONTROL OF THE OTHER READ ROLE: OPERATIONS
  // -------------------------------------------------------------------------

  test('R7: the stale ADD form sends NOTHING after the role of the same user became operations', async ({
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

    await fillTheDocument(form, 'E2E UI6 R7 Of The Downgraded Role', 'Transporter', '2027-06-01');
    await chooseTheFile(form, PDF_OF_UI6);
    await markTheForm(form);

    const rowsBefore = state.complianceDocuments.length;
    const objectsBefore = state.storageObjects.length;

    const release = holdTable(state, 'transporters');

    try {
      const readsBefore = theReadsOf(state, 'transporters');
      const profilesBefore = theReadsOf(state, 'app_users');

      // OPERATIONS MAY NOT WRITE THE COMPLIANCE DOCUMENTS EITHER.
      state.role = 'operations';

      await otherTabRefreshesTheToken(context, page);
      await theRefreshWasHeard(page);

      await theProfileWasReadAgain(state, profilesBefore);
      await theHeldPaintCame(state, 'transporters', readsBefore);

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
});

// ---------------------------------------------------------------------------
// F1..F3 - A READ OF THE PROFILE THAT FAILS THROWS THE FORMS AWAY (E18)
// ---------------------------------------------------------------------------

test.describe('a failed read of the profile throws the UI-6 forms away (E18)', () => {
  test('F1: the ADD form is GONE after a failed read of the profile and Try again, the role having become finance', async ({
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

    await fillTheDocument(form, 'E2E UI6 F1 Of The Broken Read', 'Transporter', '2027-06-01');
    await chooseTheFile(form, PDF_OF_UI6);
    await markTheForm(form);
    await markTheSection(page);

    const profilesBefore = theReadsOf(state, 'app_users');

    // THE ROLE OF THE SAME USER CHANGES AND THE READ THAT CARRIES IT FAILS -
    // no sign-out, no other user, no walk to another route and no reload.
    state.role = 'finance';
    state.profileStatus = 500;

    await otherTabRefreshesTheToken(context, page);
    await theRefreshWasHeard(page);

    // THE APP READS THE PROFILE AGAIN - AND THE READ IS BROKEN.
    await theProfileWasReadAgain(state, profilesBefore);

    // THE SCREEN OF THE BROKEN READ: it carries no form of UI-6 at all.
    const retry = await theScreenOfTheBrokenRead(page);

    await expect(theFormOfTheAdd(page)).toHaveCount(0);

    // THE READS THAT THE REFRESH CAUSED HAVE ALL ARRIVED - from here on the
    // answer of the profile is the answer that the test means.
    await theReadsSettled(page, state);

    // THE SERVER IS GOOD AGAIN AND THE READER TRIES AGAIN.
    state.profileStatus = 200;

    await retry.click();

    // THE SECTION OF THE DOCUMENTS IS PAINTED AGAIN...
    await theSectionWasPaintedAgain(page);

    // ...AND THE FORM OF THE ROLE THAT THE INTERFACE NEVER KNEW IS NOT ON THE
    // SCREEN ANY MORE.
    await expect(theFormOfTheAdd(page)).toHaveCount(0);
    await expect(theStaleForm(page, ADD)).toHaveCount(0);

    // AND THE TEST IS ABOUT A REFRESH AND NOTHING ELSE.
    await onlyTheRefreshWasHeard(page);
  });

  // -------------------------------------------------------------------------
  // F2 - THE ROLE DID NOT CHANGE: THE FAILED READ THROWS THE FORM AWAY ALL THE
  //      SAME
  // -------------------------------------------------------------------------

  test('F2: the ADD form is GONE after a failed read of the profile and Try again, the role having stayed administration', async ({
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

    await fillTheDocument(form, 'E2E UI6 F2 Of The Broken Read', 'Transporter', '2027-06-01');
    await chooseTheFile(form, PDF_OF_UI6);
    await markTheForm(form);
    await markTheSection(page);

    const profilesBefore = theReadsOf(state, 'app_users');

    // THE ROLE DOES NOT CHANGE - only the read that the refresh carries is
    // broken, and the reader tries again under a role that the interface did
    // not read.
    state.profileStatus = 500;

    await otherTabRefreshesTheToken(context, page);
    await theRefreshWasHeard(page);

    await theProfileWasReadAgain(state, profilesBefore);

    const retry = await theScreenOfTheBrokenRead(page);

    await expect(theFormOfTheAdd(page)).toHaveCount(0);

    await theReadsSettled(page, state);

    state.profileStatus = 200;

    await retry.click();

    await theSectionWasPaintedAgain(page);

    // THE FORM IS GONE ALL THE SAME: a read that failed is not a role that
    // stayed, it is a role that the interface does not know.
    await expect(theFormOfTheAdd(page)).toHaveCount(0);
    await expect(theStaleForm(page, ADD)).toHaveCount(0);

    await onlyTheRefreshWasHeard(page);
  });

  // -------------------------------------------------------------------------
  // F3 - THE STALE VARIANT: THE PAINT AFTER TRY AGAIN IS HELD
  // -------------------------------------------------------------------------

  test('F3: after a failed read of the profile and Try again, the form that is still on the screen sends NOTHING', async ({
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

    await fillTheDocument(form, 'E2E UI6 F3 Of The Broken Read', 'Transporter', '2027-06-01');
    await chooseTheFile(form, PDF_OF_UI6);
    await markTheForm(form);
    await markTheSection(page);

    const rowsBefore = state.complianceDocuments.length;
    const objectsBefore = state.storageObjects.length;
    const profilesBefore = theReadsOf(state, 'app_users');

    // THE READ OF THE PAINT THAT FOLLOWS TRY AGAIN IS HELD - whatever the
    // screen is, it is the screen that the reader is looking at.
    const release = holdTable(state, 'transporters');

    try {
      state.role = 'finance';
      state.profileStatus = 500;

      await otherTabRefreshesTheToken(context, page);
      await theRefreshWasHeard(page);

      await theProfileWasReadAgain(state, profilesBefore);

      const retry = await theScreenOfTheBrokenRead(page);

      await theReadsSettled(page, state);

      const readsBefore = theReadsOf(state, 'transporters');
      const profilesAfterTheFailure = theReadsOf(state, 'app_users');

      state.profileStatus = 200;

      await retry.click();

      // THE PROFILE WAS READ AGAIN AND THE PAINT THAT FOLLOWS IS ON ITS WAY
      // AND HELD.
      await theProfileWasReadAgain(state, profilesAfterTheFailure);
      await theHeldPaintCame(state, 'transporters', readsBefore);

      const stale = theStaleForm(page, ADD);

      if ((await stale.count()) > 0) {
        // THE FORM OF THE READ THAT FAILED IS STILL THE FORM OF THE SCREEN -
        // and its Save may send nothing at all.
        await expect(stale).toBeVisible();

        await stale.getByRole('button', { name: /^save$/i }).click();

        await nothingCame(page, state);

        expect(theInsertsOfTheDocuments(state)).toEqual([]);
        expect(theUpdatesOfTheDocuments(state)).toEqual([]);
        expect(storageUploadCallsOf(state)).toEqual([]);
        expect(state.complianceDocuments).toHaveLength(rowsBefore);
        expect(state.storageObjects).toHaveLength(objectsBefore);
      } else {
        // THE FORM IS NOT ON THE SCREEN AT ALL - the screen of the held paint
        // carries no form of UI-6.
        await expect(theFormOfTheAdd(page)).toHaveCount(0);
      }

      await onlyTheRefreshWasHeard(page);
    } finally {
      release();
    }
  });
});
