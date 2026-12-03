import { expect, test, type BrowserContext, type Page } from '@playwright/test';

// ---------------------------------------------------------------------------
// THE ROUND 1 OF THE REVIEW OF UI-3 - THE MOCKED TESTS.
//
// WHAT IS PROVED HERE
//   * the form of UI-3 belongs to the READER and to the PAGE: it dies with the
//     session and it dies with the route - the work of a reader that is not
//     there any more may never walk to the next reader;
//   * a form that is left open writes NOTHING for the reader that comes;
//   * a write that is on its way owns the form: a Cancel and an open of
//     another form may not throw it away while it waits for the server;
//   * a second click on the button that opens a form keeps the work of the
//     reader;
//   * the grant of the GIT refuses the values that the database refuses, and
//     NOTHING is written when it refuses;
//   * a save that changed nothing says exactly "No change was saved.";
//   * the database refuses the grant of a role that may not grant.
//
//   The forms of UI-3 are the three of them: the grant of the GIT, the edit
//   of a closed load and the edit of a closed leg.
//
// THE PAGE IS NEVER RELOADED
//   The state of the interface belongs to the page: a reload of the page
//   hides the leaks that this file is about, so every step of every test
//   here is a CLICK of the interface.
//
// The Supabase of this test is a FAKE - there is no user, no password and no
// secret in this file.
// ---------------------------------------------------------------------------

import {
  fillLogin,
  freshState,
  holdWrites,
  insertCallsOf,
  installMock,
  patchCallsOf,
  STORAGE_KEY,
  SUPABASE_ORIGIN,
  USER_EMAIL,
  USER_EMAIL_TWO,
  USER_ID,
  USER_ID_TWO,
  writeSession,
  type MockState,
} from './support/supabase-mock';
import {
  FORM,
  LEG_UI3_ONE,
  LOAD_UI3,
  LOAD_UI3_CLOSED,
  LOAD_UI3_CLOSED_B,
  VEHICLE_UI3_ONE,
  closedLegEditButton,
  closedLoadEditButton,
  grantButton,
  signIn,
  withUi3ClosedLoadB,
  withUi3Rows,
} from './support/ui3';

/** The refusal of the GIT - the bytes of the database. */
const GIT_COVER = 'GIT: load value exceeds cover';

/** The wording of a write that changed no row. */
const NO_CHANGE = 'No change was saved.';

/** A reason that the rule of the server accepts. */
const REASON = 'The customer confirmed the value by phone';

/** The depot that the reader of the tests types. */
const DEPOT = 'E2E ui3 depot of the second day';

/** The depot of the FIRST closed load of the tests of the route. */
const DEPOT_A = 'E2E ui3 depot of the load A';

/** The depot of the SECOND closed load of the tests of the route. */
const DEPOT_B = 'E2E ui3 depot of the load B';

// THE TESTS OF UI-3 ARE QUICK - the fake of the database answers at once and
// the screen of the interface is small.  The timeout is short so that a test
// that waits for a thing that is not there fails fast.
test.setTimeout(40_000);

/**
 * The card of the load that is on the screen.
 *
 * @param page the page of the browser
 * @returns the card
 */
function loadCard(page: Page) {
  return page
    .locator('section.card')
    .filter({ has: page.getByRole('heading', { name: 'The load', exact: true }) });
}

/**
 * The notes of the load that is on the screen.
 *
 * @param page the page of the browser
 * @returns the notes
 */
function notesOfTheLoad(page: Page) {
  return loadCard(page)
    .locator('dl.facts > dt', { hasText: /^Notes$/ })
    .locator('xpath=following-sibling::dd[1]');
}

/**
 * Opens a load of the fake from the list of the loads.
 *
 * THE ROW OPENS THE LOAD - it is a CLICK of the interface and NOT a reload
 * of the page: the state of the interface belongs to the page, and a reload
 * of the page would hide the leaks that this file is about.
 *
 * THE DETAIL BEFORE THE FIRST CLICK
 *   The application changes the address of the page before it paints the detail
 *   of the load: a wait for the address alone would let the next click land on
 *   the LIST of the loads - and the list carries a button of its own for every
 *   row.  The helper waits for the detail itself: the heading of the page and
 *   the notes of the load.
 *
 * @param page the page of the browser
 * @param load the load of the fake - its loadcon tells the rows of the list
 *             apart and its notes tell the detail apart
 */
async function openLoad(
  page: Page,
  load: { loadcon: string | null; notes: string | null },
): Promise<void> {
  const wanted = load.loadcon ?? '';

  if (wanted === '') throw new Error('the load of the tests has no loadcon');

  await page
    .getByRole('row')
    .filter({ hasText: wanted })
    .getByRole('button', { name: /^open$/i })
    .click();

  await expect(page).toHaveURL(/\/loads\/[0-9a-f-]{36}$/);

  // THE DETAIL IS ON THE SCREEN - and not only the address of it.
  await expect(page.getByRole('heading', { name: 'The load', level: 1 })).toBeVisible();
  await expect(notesOfTheLoad(page)).toHaveText(load.notes ?? '');
}

/**
 * Goes back to the list of the loads - a CLICK and NOT a reload.
 *
 * @param page the page of the browser
 */
async function backToTheLoads(page: Page): Promise<void> {
  await page.getByRole('button', { name: /back to the loads/i }).click();

  await expect(page).toHaveURL(/\/loads$/);

  // THE LIST IS ON THE SCREEN - and not only the address of it.  The table of
  // the list is the one of the LOADS: the detail of a load carries a table of
  // the legs and a table of the timeline.
  await expect(page.getByRole('table', { name: 'The loads' })).toBeVisible();
}

/**
 * Throws the record of the writes away.
 *
 *   From here on the test wants to know that NO write goes out at all - and
 *   the write of the reader that is gone is not a write of the reader that
 *   is here now.
 *
 * @param state the state of the fake
 */
function forgetWrites(state: MockState): void {
  state.patchCalls = [];
  state.insertCalls = [];
}

/**
 * The probe of the session - what this tab heard of.
 *
 *   The SDK of Supabase tells the other tabs of a browser of a session that
 *   changed on the channel of the storage of that browser, and the app of
 *   this tab hears the very same message.  The probe listens on that channel:
 *   it is the way to prove that this tab heard of the session BEFORE the test
 *   goes on - a test that waits for a thing that may not happen proves
 *   nothing.
 *
 * @param page the page of the browser
 */
async function listenForSessions(page: Page): Promise<void> {
  await page.evaluate((name) => {
    const win = window as unknown as { __sessions?: string[] };

    win.__sessions = [];

    const probe = new BroadcastChannel(name);

    probe.addEventListener('message', (event) => {
      const data = event.data as { session?: { user?: { id?: string } } } | null;

      win.__sessions?.push(data?.session?.user?.id ?? '');
    });
  }, STORAGE_KEY);
}

/**
 * The users whose sessions this tab heard.
 *
 * @param page the page of the browser
 * @returns the ids of the users
 */
async function heardUsers(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const win = window as unknown as { __sessions?: string[] };

    return win.__sessions ?? [];
  });
}

/**
 * The other tab of the same browser signs in - the session of a browser is
 * SHARED by its tabs.
 *
 * @param context the browser
 * @param page    the page that waits for the session
 * @param userId  the id of the user of the session
 * @param email   the e-mail of the user of the session
 */
async function otherTabSignsIn(
  context: BrowserContext,
  page: Page,
  userId: string,
  email: string,
): Promise<void> {
  const other = await context.newPage();

  // THE ORIGIN OF THE APP - the storage of the session belongs to the origin
  // and to nothing else.
  await other.goto('/loads');

  // THE SESSION OF THE USER - into the storage of the browser, which every
  // tab of that browser reads.
  await writeSession(other, 3600, userId, email);

  // ONLY THE SESSIONS FROM HERE ON COUNT
  await page.evaluate(() => {
    const win = window as unknown as { __sessions?: string[] };

    win.__sessions = [];
  });

  // THE TAB READS THE SESSION AGAIN - the SDK of that tab reads the storage
  // when it starts and it tells the other tabs of the session that it found.
  await other.reload();
}

/**
 * Delivers the load of the tests and the server refuses it - the refusal of
 * the GIT is what opens the way to the grant.
 *
 * @param page  the page of the browser
 * @param state the state of the fake
 */
async function refuseDelivery(page: Page, state: MockState): Promise<void> {
  // THE SERVER REFUSES THE DELIVERY - the GIT invariant of the cover
  state.patchRefusal = GIT_COVER;

  await page.getByRole('button', { name: /^deliver$/i }).first().click();

  await expect(page.getByRole('dialog')).toBeVisible();

  await page.getByRole('dialog').getByRole('button', { name: /^yes$/i }).click();

  await expect(page.getByRole('alert')).toHaveText(GIT_COVER);
}

/**
 * Opens the form of the grant and fills it in - every field but the one that
 * the test wants to be wrong.
 *
 * @param page   the page of the browser
 * @param legId  the leg that the grant is for
 */
async function openTheGrant(page: Page, legId: string): Promise<void> {
  const form = page.locator(FORM.override);

  await expect(form).toBeVisible();

  // THE LEG - the grant is for ONE leg and management chooses it.
  await form.locator('select[name="leg_id"]').selectOption(legId);

  await form.locator('[name="reason"]').fill(REASON);

  await form.locator('select[name="granted_vehicle_id"]').selectOption(VEHICLE_UI3_ONE.id);

  await form.locator('input[name="granted_value_zar"]').fill('750000.00');

  await form.locator('input[name="granted_delivery_date"]').fill('2030-01-01');
}

// ---------------------------------------------------------------------------
// M1 - THE FORM OF UI-3 DIES WITH THE READER AND WITH THE ROUTE.
// ---------------------------------------------------------------------------

test.describe('the form of UI-3 dies with the reader', () => {
  test('the edit of a closed load does NOT survive the Log out and the sign in again', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    // THE CLOSED LOAD - the form is opened and the server refuses the write.
    await openLoad(page, LOAD_UI3_CLOSED);

    await closedLoadEditButton(page).click();

    const form = page.locator(FORM.lockedLoad);

    await expect(form).toBeVisible();

    await form.locator('input[name="load_value_zar"]').fill('60000.00');
    await form.locator('[name="edit_reason"]').fill(REASON);

    state.patchRefusal = GIT_COVER;

    await form.getByRole('button', { name: /^save$/i }).click();

    // THE REFUSAL IS IN THE FORM - the work of the reader is still there.
    await expect(form.getByRole('alert')).toHaveText(GIT_COVER);

    // THE LOG OUT - the page is NOT reloaded.
    await backToTheLoads(page);

    await page.getByRole('button', { name: 'Log out' }).click();

    await expect(page).toHaveURL(/\/login$/);

    // THE SIGN IN AGAIN - the page is NOT reloaded.
    await fillLogin(page);

    await expect(page).toHaveURL(/\/loads/);

    // THE WRITES OF THE READER THAT IS GONE do not count from here on.
    forgetWrites(state);

    // THE SAME LOAD - the form of the reader that is gone is NOT here.
    await openLoad(page, LOAD_UI3_CLOSED);

    expect.soft(
      await page.locator(FORM.lockedLoad).count(),
      'the form of the edit of the closed load survived the Log out',
    ).toBe(0);

    // AND NOTHING IS WRITTEN - the reader that is here may not write the work
    // of the reader that is gone.
    await page.waitForTimeout(500);

    expect(state.patchCalls).toHaveLength(0);
    expect(state.insertCalls).toHaveLength(0);
  });

  test('the edit of a closed load does NOT survive the sign in of ANOTHER Management user', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    // THE CLOSED LOAD - the form is opened and the server refuses the write.
    await openLoad(page, LOAD_UI3_CLOSED);

    await closedLoadEditButton(page).click();

    const form = page.locator(FORM.lockedLoad);

    await expect(form).toBeVisible();

    await form.locator('input[name="load_value_zar"]').fill('60000.00');
    await form.locator('[name="edit_reason"]').fill(REASON);

    state.patchRefusal = GIT_COVER;

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(form.getByRole('alert')).toHaveText(GIT_COVER);

    // THE LOG OUT - the page is NOT reloaded.
    await backToTheLoads(page);

    await page.getByRole('button', { name: 'Log out' }).click();

    await expect(page).toHaveURL(/\/login$/);

    // THE OTHER MANAGEMENT USER - the second tab of the same browser signs
    // in as the other one and nobody signs in here.
    await listenForSessions(page);

    await otherTabSignsIn(context, page, USER_ID_TWO, USER_EMAIL_TWO);

    // THIS TAB HEARS OF THE SESSION OF THE OTHER USER
    await expect.poll(() => heardUsers(page), { timeout: 20_000 }).toContain(USER_ID_TWO);

    // at the pace of a human
    await page.waitForTimeout(2000);

    await expect(page).toHaveURL(/\/loads/);

    // THE WRITES OF THE READER THAT IS GONE do not count from here on.
    forgetWrites(state);

    // THE SAME LOAD - the form of the reader that is gone is NOT here.
    await openLoad(page, LOAD_UI3_CLOSED);

    expect.soft(
      await page.locator(FORM.lockedLoad).count(),
      'the form of the edit of the closed load survived the change of the user',
    ).toBe(0);

    // AND NOTHING IS WRITTEN - the reader that is here may not write the work
    // of the reader that is gone.
    await page.waitForTimeout(500);

    expect(state.patchCalls).toHaveLength(0);
    expect(state.insertCalls).toHaveLength(0);
  });

  test('the edit of a closed leg does NOT survive the Log out and the sign in again', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    // THE CLOSED LEG - the form is opened and the server refuses the write.
    await openLoad(page, LOAD_UI3_CLOSED);

    await closedLegEditButton(page, 1).click();

    const form = page.locator(FORM.lockedLeg);

    await expect(form).toBeVisible();

    await form.locator('input[name="offloading_address"]').fill('E2E ui3 port of the second day');
    await form.locator('[name="edit_reason"]').fill(REASON);

    state.patchRefusal = GIT_COVER;

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(form.getByRole('alert')).toHaveText(GIT_COVER);

    // THE LOG OUT - the page is NOT reloaded.
    await backToTheLoads(page);

    await page.getByRole('button', { name: 'Log out' }).click();

    await expect(page).toHaveURL(/\/login$/);

    // THE SIGN IN AGAIN - the page is NOT reloaded.
    await fillLogin(page);

    await expect(page).toHaveURL(/\/loads/);

    // THE WRITES OF THE READER THAT IS GONE do not count from here on.
    forgetWrites(state);

    // THE SAME LOAD - the form of the reader that is gone is NOT here.
    await openLoad(page, LOAD_UI3_CLOSED);

    expect.soft(
      await page.locator(FORM.lockedLeg).count(),
      'the form of the edit of the closed leg survived the Log out',
    ).toBe(0);

    // AND NOTHING IS WRITTEN.
    await page.waitForTimeout(500);

    expect(state.patchCalls).toHaveLength(0);
    expect(state.insertCalls).toHaveLength(0);
  });

  test('the grant of the GIT does NOT survive the Log out and the sign in again', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    // THE LOAD OF THE GRANT - the delivery is refused and the refusal opens
    // the way to the grant.
    await openLoad(page, LOAD_UI3);

    await refuseDelivery(page, state);

    await grantButton(page).first().click();

    const form = page.locator(FORM.override);

    await expect(form).toBeVisible();

    await openTheGrant(page, LEG_UI3_ONE.id);

    // THE SERVER REFUSES THE GRANT - the work of the reader stays in the form.
    state.postRefusal = 'refused: the grant of the GIT is not for this leg';

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(form.getByRole('alert')).toHaveText('refused: the grant of the GIT is not for this leg');

    // THE LOG OUT - the page is NOT reloaded.
    await backToTheLoads(page);

    await page.getByRole('button', { name: 'Log out' }).click();

    await expect(page).toHaveURL(/\/login$/);

    // THE SIGN IN AGAIN - the page is NOT reloaded.
    await fillLogin(page);

    await expect(page).toHaveURL(/\/loads/);

    // THE WRITES OF THE READER THAT IS GONE do not count from here on.
    forgetWrites(state);

    // THE SAME LOAD - the form of the reader that is gone is NOT here.
    await openLoad(page, LOAD_UI3);

    expect.soft(
      await page.locator(FORM.override).count(),
      'the form of the grant survived the Log out',
    ).toBe(0);

    // AND NOTHING IS WRITTEN - the grant of the reader that is gone may not
    // go out under the reader that is here.
    await page.waitForTimeout(500);

    expect(state.patchCalls).toHaveLength(0);
    expect(state.insertCalls).toHaveLength(0);
  });

  test('a form that is left open is NOT painted for a role that may not open it', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    // THE FORM OF THE GRANT IS OPEN - management may open it.
    await openLoad(page, LOAD_UI3);

    await refuseDelivery(page, state);

    await grantButton(page).first().click();

    await expect(page.locator(FORM.override)).toBeVisible();

    // THE ROLE OF THE TAB CHANGES - the session of the SAME user comes again
    // and the profile of the caller is read again: the reader of this tab is
    // OPERATIONS now and the flag of the form may be left set.
    state.role = 'operations';

    await listenForSessions(page);

    await otherTabSignsIn(context, page, USER_ID, USER_EMAIL);

    // THIS TAB HEARS OF THE SESSION
    await expect.poll(() => heardUsers(page), { timeout: 20_000 }).toContain(USER_ID);

    // at the pace of a human
    await page.waitForTimeout(2000);

    // THE DETAIL IS ON THE SCREEN AGAIN - the paint of the new session.
    await expect(page.getByRole('heading', { name: 'The load', level: 1 })).toBeVisible();
    await expect(notesOfTheLoad(page)).toHaveText(LOAD_UI3.notes ?? '');

    // THE ROLE OF THE TAB IS OPERATIONS NOW - the button that grants is gone.
    await expect(grantButton(page)).toHaveCount(0);

    // AND THE FORM OF THE GRANT IS NOT PAINTED - a form belongs to the role
    // that may open it, and the flag alone paints nothing.
    expect.soft(
      await page.locator(FORM.override).count(),
      'the form of the grant was painted for a role that may not grant',
    ).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// M1 - THE FORM OF UI-3 DIES WITH THE ROUTE.
// ---------------------------------------------------------------------------

test.describe('the form of UI-3 dies with the route', () => {
  test('the form of the edit of a closed load does NOT walk to the next load', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    withUi3ClosedLoadB(state);

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    // THE FIRST CLOSED LOAD - the form is open here.
    await openLoad(page, LOAD_UI3_CLOSED);

    await closedLoadEditButton(page).click();

    await expect(page.locator(FORM.lockedLoad)).toBeVisible();

    // THE ROUTE - the page of the load is left and the page is NOT reloaded.
    await backToTheLoads(page);

    // THE SECOND CLOSED LOAD - the form of the first one may NOT be here.
    await openLoad(page, LOAD_UI3_CLOSED_B);

    expect.soft(
      await page.locator(FORM.lockedLoad).count(),
      'the form of the edit of the closed load walked to the next load',
    ).toBe(0);
  });

  test('the form of the edit of a closed load carries NOTHING of the other load', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    withUi3ClosedLoadB(state);

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    // THE FIRST CLOSED LOAD - the form is open and the work is typed.
    await openLoad(page, LOAD_UI3_CLOSED);

    await closedLoadEditButton(page).click();

    const formA = page.locator(FORM.lockedLoad);

    await formA.locator('input[name="depot"]').fill(DEPOT_A);
    await formA.locator('[name="edit_reason"]').fill(REASON);

    // THE ROUTE
    await backToTheLoads(page);

    // THE SECOND CLOSED LOAD - the form is opened and the work is typed.
    await openLoad(page, LOAD_UI3_CLOSED_B);

    await closedLoadEditButton(page).click();

    const formB = page.locator(FORM.lockedLoad);

    await formB.locator('input[name="depot"]').fill(DEPOT_B);
    await formB.locator('[name="edit_reason"]').fill(REASON);

    // THE ROUTE BACK
    await backToTheLoads(page);

    // THE FIRST CLOSED LOAD - there is NO form here and nothing of the second
    // one may be in it.
    await openLoad(page, LOAD_UI3_CLOSED);

    const forms = page.locator(FORM.lockedLoad);

    expect.soft(await forms.count(), 'the form of the edit survived the route').toBe(0);

    if ((await forms.count()) > 0) {
      await expect(forms.locator('input[name="depot"]')).not.toHaveValue(DEPOT_B);
      await expect(forms.locator('[name="edit_reason"]')).not.toHaveValue(REASON);
    }

    // AND NOTHING WAS WRITTEN TO THE FIRST LOAD - the work of the reader of
    // the second load never goes out under the first one.
    await page.waitForTimeout(500);

    expect(patchCallsOf(state, 'loads')).toHaveLength(0);
  });

  test('the form of the grant does NOT walk to the next load', async ({ context, page }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    // THE FORM OF THE GRANT IS OPEN
    await openLoad(page, LOAD_UI3);

    await refuseDelivery(page, state);

    await grantButton(page).first().click();

    await expect(page.locator(FORM.override)).toBeVisible();

    // THE ROUTE - the page of the load is left and the page is NOT reloaded.
    await backToTheLoads(page);

    // THE SAME LOAD AGAIN - the form is NOT open any more.
    await openLoad(page, LOAD_UI3);

    expect.soft(
      await page.locator(FORM.override).count(),
      'the form of the grant survived the route',
    ).toBe(0);
  });

  test('the form of the edit of a closed leg does NOT walk to the next load', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    withUi3ClosedLoadB(state);

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    // THE FORM OF THE CLOSED LEG IS OPEN
    await openLoad(page, LOAD_UI3_CLOSED);

    await closedLegEditButton(page, 1).click();

    await expect(page.locator(FORM.lockedLeg)).toBeVisible();

    // THE ROUTE - the page of the load is left and the page is NOT reloaded.
    await backToTheLoads(page);

    // THE SAME LOAD AGAIN - the form is NOT open any more.
    await openLoad(page, LOAD_UI3_CLOSED);

    expect.soft(
      await page.locator(FORM.lockedLeg).count(),
      'the form of the edit of the closed leg survived the route',
    ).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// S1 - THE WRITE THAT IS ON ITS WAY OWNS THE FORM.
// ---------------------------------------------------------------------------

test.describe('the write that is on its way owns the form', () => {
  test('the Cancel does NOT close the form while the save is on its way', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';
    state.patchRefusal = GIT_COVER;

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3_CLOSED);

    await closedLoadEditButton(page).click();

    const form = page.locator(FORM.lockedLoad);

    await expect(form).toBeVisible();

    await form.locator('input[name="depot"]').fill(DEPOT);
    await form.locator('[name="edit_reason"]').fill(REASON);

    // THE WRITE IS ON ITS WAY - the answer of the server waits for the test.
    const release = holdWrites(state);

    await form.getByRole('button', { name: /^save$/i }).click();

    // THE CANCEL - the form may NOT close while the write is on its way.
    await form.getByRole('button', { name: /^cancel$/i }).click();

    // THE ANSWER OF THE SERVER - the refusal shows in the form.
    release();

    await expect(form.getByRole('alert')).toHaveText(GIT_COVER);

    expect.soft(await form.count(), 'the form closed while the write was on its way').toBe(1);

    // AND THE WORK OF THE READER IS STILL THERE.
    await expect(form.locator('input[name="depot"]')).toHaveValue(DEPOT);

    // ONE WRITE AT MOST.
    await page.waitForTimeout(500);

    expect(patchCallsOf(state, 'loads')).toHaveLength(1);
  });

  test('another form does NOT open while the save is on its way', async ({ context, page }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';
    state.patchRefusal = GIT_COVER;

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3_CLOSED);

    await closedLoadEditButton(page).click();

    const form = page.locator(FORM.lockedLoad);

    await expect(form).toBeVisible();

    await form.locator('input[name="depot"]').fill(DEPOT);
    await form.locator('[name="edit_reason"]').fill(REASON);

    // THE WRITE IS ON ITS WAY - the answer of the server waits for the test.
    const release = holdWrites(state);

    await form.getByRole('button', { name: /^save$/i }).click();

    // THE OTHER FORM - the reader may NOT open the form of the leg while the
    // write of the load is on its way.
    await closedLegEditButton(page, 1).click();

    // THE ANSWER OF THE SERVER - the refusal shows in the form of the load.
    release();

    await expect(form.getByRole('alert')).toHaveText(GIT_COVER);

    expect.soft(await form.count(), 'the form of the load closed while the write was on its way').toBe(1);

    expect.soft(
      await page.locator(FORM.lockedLeg).count(),
      'the form of the leg opened while the write of the load was on its way',
    ).toBe(0);

    // ONE WRITE AT MOST.
    await page.waitForTimeout(500);

    expect(patchCallsOf(state, 'loads')).toHaveLength(1);
    expect(patchCallsOf(state, 'legs')).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// S2 - A SECOND CLICK ON THE BUTTON KEEPS THE WORK OF THE READER.
// ---------------------------------------------------------------------------

test.describe('the second click on the button that opens the form', () => {
  test('keeps the value that was typed and the state of the touch', async ({ context, page }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';
    state.patchRefusal = GIT_COVER;

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3_CLOSED);

    await closedLoadEditButton(page).click();

    const form = page.locator(FORM.lockedLoad);

    await expect(form).toBeVisible();

    // THE WORK OF THE READER
    await form.locator('input[name="depot"]').fill(DEPOT);
    await form.locator('[name="edit_reason"]').fill(REASON);

    // THE FIRST SAVE - the server refuses it.  The box of the refusal is in the
    // markup of the page and the form stays open with the work of the reader.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(form.getByRole('alert')).toHaveText(GIT_COVER);

    const writesBefore = patchCallsOf(state, 'loads').length;

    // THE SECOND CLICK - the form is open and the reader clicks the button of
    // the form again: the work of the reader is his.
    await closedLoadEditButton(page).click();

    // THE PAGE IS PAINTED AGAIN - the click takes the box of the refusal away,
    // so the page is painted with the form that is open now.
    await page.waitForLoadState('networkidle');

    await expect(form.locator('input[name="depot"]')).toHaveValue(DEPOT);
    await expect(form.locator('[name="edit_reason"]')).toHaveValue(REASON);

    // THE SECOND SAVE - the value that was typed goes out.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(writesBefore + 1);

    const body = patchCallsOf(state, 'loads')[writesBefore].body as Record<string, unknown>;

    expect(Object.keys(body).sort()).toEqual(['depot', 'edit_reason']);
    expect(body.depot).toBe(DEPOT);
    expect(body.edit_reason).toBe(REASON);
  });
});

// ---------------------------------------------------------------------------
// S4 - THE GRANT REFUSES THE VALUES THAT THE DATABASE REFUSES.
// ---------------------------------------------------------------------------

test.describe('the grant of the GIT refuses the values that the database refuses', () => {
  test('a blank truck is refused and NOTHING is written', async ({ context, page }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3);

    await refuseDelivery(page, state);

    await grantButton(page).first().click();

    await openTheGrant(page, LEG_UI3_ONE.id);

    const form = page.locator(FORM.override);

    // THE TRUCK IS BLANK
    await form.locator('select[name="granted_vehicle_id"]').selectOption('');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(form.getByRole('alert')).toBeVisible();
    await expect(form.getByRole('alert')).toContainText(/truck/i);

    // NOTHING GOES OUT.
    await page.waitForTimeout(500);

    expect(insertCallsOf(state, 'git_overrides')).toHaveLength(0);
  });

  test('a blank value is refused and NOTHING is written', async ({ context, page }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3);

    await refuseDelivery(page, state);

    await grantButton(page).first().click();

    await openTheGrant(page, LEG_UI3_ONE.id);

    const form = page.locator(FORM.override);

    // THE VALUE IS BLANK
    await form.locator('input[name="granted_value_zar"]').fill('');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(form.getByRole('alert')).toBeVisible();
    await expect(form.getByRole('alert')).toContainText(/value/i);

    // NOTHING GOES OUT.
    await page.waitForTimeout(500);

    expect(insertCallsOf(state, 'git_overrides')).toHaveLength(0);
  });

  test('a blank day is refused and NOTHING is written', async ({ context, page }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3);

    await refuseDelivery(page, state);

    await grantButton(page).first().click();

    await openTheGrant(page, LEG_UI3_ONE.id);

    const form = page.locator(FORM.override);

    // THE DAY IS BLANK
    await form.locator('input[name="granted_delivery_date"]').fill('');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(form.getByRole('alert')).toBeVisible();
    await expect(form.getByRole('alert')).toContainText(/date|day/i);

    // NOTHING GOES OUT.
    await page.waitForTimeout(500);

    expect(insertCallsOf(state, 'git_overrides')).toHaveLength(0);
  });

  test('the value "1e3" is refused and NOTHING is written', async ({ context, page }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3);

    await refuseDelivery(page, state);

    await grantButton(page).first().click();

    await openTheGrant(page, LEG_UI3_ONE.id);

    const form = page.locator(FORM.override);

    // THE VALUE IS NOT A PLAIN DECIMAL
    await form.locator('input[name="granted_value_zar"]').fill('1e3');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(form.getByRole('alert')).toBeVisible();
    await expect(form.getByRole('alert')).toContainText(/value/i);

    // NOTHING GOES OUT.
    await page.waitForTimeout(500);

    expect(insertCallsOf(state, 'git_overrides')).toHaveLength(0);
  });

  test('the value "12,5" is refused and NOTHING is written', async ({ context, page }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3);

    await refuseDelivery(page, state);

    await grantButton(page).first().click();

    await openTheGrant(page, LEG_UI3_ONE.id);

    const form = page.locator(FORM.override);

    // THE VALUE IS NOT A PLAIN DECIMAL
    await form.locator('input[name="granted_value_zar"]').fill('12,5');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(form.getByRole('alert')).toBeVisible();
    await expect(form.getByRole('alert')).toContainText(/value/i);

    // NOTHING GOES OUT.
    await page.waitForTimeout(500);

    expect(insertCallsOf(state, 'git_overrides')).toHaveLength(0);
  });

  test('a valid grant goes out with the value that was typed', async ({ context, page }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3);

    await refuseDelivery(page, state);

    await grantButton(page).first().click();

    await openTheGrant(page, LEG_UI3_ONE.id);

    const form = page.locator(FORM.override);

    // A PLAIN DECIMAL - the money is TEXT and it travels as it was typed.
    await form.locator('input[name="granted_value_zar"]').fill('812345.67');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'git_overrides').length).toBe(1);

    const body = insertCallsOf(state, 'git_overrides')[0].body as Record<string, unknown>;

    expect(body.granted_value_zar).toBe('812345.67');
    expect(typeof body.granted_value_zar).toBe('string');
  });
});

// ---------------------------------------------------------------------------
// S7 - A SAVE THAT CHANGED NOTHING SAYS SO.
// ---------------------------------------------------------------------------

test.describe('the save that changed nothing', () => {
  test('the save of a closed load that touched nothing says exactly "No change was saved."', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3_CLOSED);

    await closedLoadEditButton(page).click();

    const form = page.locator(FORM.lockedLoad);

    await expect(form).toBeVisible();

    // NOTHING IS TOUCHED AND THE REASON IS BLANK - there is nothing to save.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(form.getByRole('alert')).toHaveText(NO_CHANGE);

    // NOTHING GOES OUT.
    await page.waitForTimeout(500);

    expect(patchCallsOf(state, 'loads')).toHaveLength(0);
  });

  test('the save of a closed leg that touched nothing says exactly "No change was saved."', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3_CLOSED);

    await closedLegEditButton(page, 1).click();

    const form = page.locator(FORM.lockedLeg);

    await expect(form).toBeVisible();

    // NOTHING IS TOUCHED AND THE REASON IS BLANK - there is nothing to save.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(form.getByRole('alert')).toHaveText(NO_CHANGE);

    // NOTHING GOES OUT.
    await page.waitForTimeout(500);

    expect(patchCallsOf(state, 'legs')).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// S8 - THE DATABASE REFUSES THE GRANT OF A ROLE THAT MAY NOT GRANT.
// ---------------------------------------------------------------------------

test.describe('the refusal of the database', () => {
  test('a grant of a role that may not grant is refused like the database refuses it', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'operations';

    // THE GRANTS THAT THE FAKE CARRIES - they are the rows of the tests.
    const grantsBefore = state.overrides.length;

    await installMock(context, state);
    await signIn(page);

    // THE TOKEN OF THE CALLER - the fake reads the id of the user out of the
    // token, and the user of the fake project is OPERATIONS.
    const token = `x.${Buffer.from(JSON.stringify({ sub: USER_ID })).toString('base64url')}.x`;

    // THE REQUEST IS INJECTED - the client of the browser sends the grant of
    // the GIT as OPERATIONS, and the fake answers as the database answers.
    const answer = await page.evaluate(
      async ({ origin, bearer, legId, vehicleId }) => {
        const response = await fetch(`${origin}/rest/v1/git_overrides`, {
          method: 'POST',
          headers: {
            apikey: 'public-anon-test',
            Authorization: `Bearer ${bearer}`,
            'Content-Type': 'application/json',
            Prefer: 'return=representation',
          },
          body: JSON.stringify({
            leg_id: legId,
            reason: 'E2E r1 the customer confirmed the value by phone',
            granted_vehicle_id: vehicleId,
            granted_value_zar: '750000.00',
            granted_delivery_date: '2030-01-01',
          }),
        });

        return { status: response.status, body: await response.text() };
      },
      {
        origin: SUPABASE_ORIGIN,
        bearer: token,
        legId: LEG_UI3_ONE.id,
        vehicleId: VEHICLE_UI3_ONE.id,
      },
    );

    // THE REFUSAL OF THE DATABASE - 403 and the code of the permission of
    // PostgreSQL (42501).
    expect(answer.status).toBe(403);

    // THE WHOLE REFUSAL - the code and the words of the database, unchanged.
    const refusal = JSON.parse(answer.body) as { code?: string; message?: string };

    expect(refusal.code).toBe('42501');
    expect(refusal.message).toBe(
      'new row violates row-level security policy for table "git_overrides"',
    );

    // AND NO GRANT WAS MADE.
    expect(state.overrides).toHaveLength(grantsBefore);
  });
});
