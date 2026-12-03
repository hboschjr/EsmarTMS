import { expect, test, type BrowserContext, type Page } from '@playwright/test';

// ---------------------------------------------------------------------------
// THE ROUND 2 OF THE REVIEW OF UI-3 - THE MOCKED TESTS.
//
// WHAT IS PROVED HERE
//   * the forms of UI-3 die with the READER: another user signs in in another
//     tab of the same browser and the form of the closed load, the form of the
//     closed leg and the form of the grant are gone - and the page stays on
//     the detail of the load all the time;
//   * the FLAG of a form paints NOTHING: the role and the status are read
//     again before a form of a closed row is painted - a reader whose role
//     changed and a row that is not closed any more paint no form at all;
//   * the BUTTON that opens the form belongs to the role that may open it: a
//     role that may not edit a closed row sees no "Edit with reason" at all;
//   * a WRITE that is on its way owns the form: the Cancel of the grant, the
//     open of the form of the load, the Cancel of the form of the leg and the
//     second click on the button of the leg may not throw the form away;
//   * a grant without a reason is refused in front of the reader and NOTHING
//     goes out;
//   * an answer of the server that is LATE may not paint the form of the grant
//     on the load that the reader opened in the meantime.
//
// THE ONE RED OF THIS ROUND
//   The last test of this file is RED against the code of 9b6b16a: the opener
//   of the grant paints the form when the answer of the trucks is late and the
//   reader has left the load in the meantime.  The fix belongs to the code
//   (the route and the owner are read again after the await) and NOT to this
//   file - a test that is green is a test that proves nothing.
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
  freshState,
  holdTable,
  holdWrites,
  insertCallsOf,
  installMock,
  patchCallsOf,
  STORAGE_KEY,
  USER_EMAIL,
  USER_EMAIL_TWO,
  USER_ID,
  USER_ID_TWO,
  writeSession,
  type MockState,
} from './support/supabase-mock';
import {
  FORM,
  LEG_UI3_CLOSED,
  LEG_UI3_ONE,
  LOAD_UI3,
  LOAD_UI3_CLOSED,
  VEHICLE_UI3_ONE,
  closedLegEditButton,
  closedLoadEditButton,
  grantButton,
  signIn,
  withUi3Rows,
} from './support/ui3';

/** The refusal of the GIT - the bytes of the database. */
const GIT_COVER = 'GIT: load value exceeds cover';

/** A reason that the rule of the server accepts. */
const REASON = 'The customer confirmed the value by phone';

/** The depot that the reader of the tests types. */
const DEPOT = 'E2E ui3 depot of the second day';

/** The address that the reader of the tests types in the form of a leg. */
const ADDRESS = 'E2E ui3 port of the second day';

/** The words of the client that refuses a reason that the server refuses. */
const REASON_REFUSAL = 'The reason needs ten visible characters and a letter or a digit.';

/** The roles that may NOT edit a closed row - management alone may. */
const READERS = ['operations', 'finance', 'administration'];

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

  // THE LIST IS ON THE SCREEN - and not only the address of it.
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
 * Waits until this tab heard of a session of a user.
 *
 * @param page   the page of the browser
 * @param userId the id of the user of the session
 */
async function waitForTheSessionOf(page: Page, userId: string): Promise<void> {
  await expect.poll(() => heardUsers(page), { timeout: 20_000 }).toContain(userId);

  // at the pace of a human
  await page.waitForTimeout(2000);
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
// A - THE FORM DIES WITH THE READER THAT SIGNS IN IN ANOTHER TAB.
// ---------------------------------------------------------------------------

test.describe('the form of UI-3 dies with the reader of another tab', () => {
  test('the edit of a closed load does NOT survive the sign in of ANOTHER user in another tab', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    // THE CLOSED LOAD - the form is opened and the work is typed.
    await openLoad(page, LOAD_UI3_CLOSED);

    await closedLoadEditButton(page).click();

    const form = page.locator(FORM.lockedLoad);

    await expect(form).toBeVisible();

    await form.locator('input[name="depot"]').fill(DEPOT);
    await form.locator('[name="edit_reason"]').fill(REASON);

    // THE WRITES OF THE READER THAT IS GOING do not count from here on.
    forgetWrites(state);

    // THE OTHER USER - the second tab of the same browser signs in as the
    // other one, nobody signs in here and the page is NOT left.
    await listenForSessions(page);

    await otherTabSignsIn(context, page, USER_ID_TWO, USER_EMAIL_TWO);

    await waitForTheSessionOf(page, USER_ID_TWO);

    // THE PAGE IS STILL THE DETAIL OF THE LOAD - the reader did not go back.
    await expect(page).toHaveURL(/\/loads\/[0-9a-f-]{36}$/);
    await expect(page.getByRole('heading', { name: 'The load', level: 1 })).toBeVisible();
    await expect(notesOfTheLoad(page)).toHaveText(LOAD_UI3_CLOSED.notes ?? '');

    // THE FORM IS GONE - the work of the reader that is gone may not stay.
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

  test('the edit of a closed leg does NOT survive the sign in of ANOTHER user in another tab', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    // THE CLOSED LEG - the form is opened and the work is typed.
    await openLoad(page, LOAD_UI3_CLOSED);

    await closedLegEditButton(page, 1).click();

    const form = page.locator(FORM.lockedLeg);

    await expect(form).toBeVisible();

    await form.locator('input[name="offloading_address"]').fill(ADDRESS);
    await form.locator('[name="edit_reason"]').fill(REASON);

    // THE WRITES OF THE READER THAT IS GOING do not count from here on.
    forgetWrites(state);

    // THE OTHER USER - the second tab of the same browser signs in as the
    // other one, nobody signs in here and the page is NOT left.
    await listenForSessions(page);

    await otherTabSignsIn(context, page, USER_ID_TWO, USER_EMAIL_TWO);

    await waitForTheSessionOf(page, USER_ID_TWO);

    // THE PAGE IS STILL THE DETAIL OF THE LOAD - the reader did not go back.
    await expect(page).toHaveURL(/\/loads\/[0-9a-f-]{36}$/);
    await expect(page.getByRole('heading', { name: 'The load', level: 1 })).toBeVisible();
    await expect(notesOfTheLoad(page)).toHaveText(LOAD_UI3_CLOSED.notes ?? '');

    // THE FORM IS GONE.
    expect.soft(
      await page.locator(FORM.lockedLeg).count(),
      'the form of the edit of the closed leg survived the change of the user',
    ).toBe(0);

    // AND NOTHING IS WRITTEN.
    await page.waitForTimeout(500);

    expect(state.patchCalls).toHaveLength(0);
    expect(state.insertCalls).toHaveLength(0);
  });

  test('the grant of the GIT does NOT survive the sign in of ANOTHER user in another tab', async ({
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

    // THE WRITES OF THE READER THAT IS GOING do not count from here on.
    forgetWrites(state);

    // THE OTHER USER - the second tab of the same browser signs in as the
    // other one, nobody signs in here and the page is NOT left.
    await listenForSessions(page);

    await otherTabSignsIn(context, page, USER_ID_TWO, USER_EMAIL_TWO);

    await waitForTheSessionOf(page, USER_ID_TWO);

    // THE PAGE IS STILL THE DETAIL OF THE LOAD - the reader did not go back.
    await expect(page).toHaveURL(/\/loads\/[0-9a-f-]{36}$/);
    await expect(page.getByRole('heading', { name: 'The load', level: 1 })).toBeVisible();
    await expect(notesOfTheLoad(page)).toHaveText(LOAD_UI3.notes ?? '');

    // THE FORM IS GONE.
    expect.soft(
      await page.locator(FORM.override).count(),
      'the form of the grant survived the change of the user',
    ).toBe(0);

    // AND NOTHING IS WRITTEN.
    await page.waitForTimeout(500);

    expect(state.patchCalls).toHaveLength(0);
    expect(state.insertCalls).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// B - THE FLAG OF A FORM PAINTS NOTHING.
// ---------------------------------------------------------------------------

test.describe('the flag of a form paints nothing', () => {
  test('the edit of a closed load is NOT painted after the role of the reader changed', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    // THE FORM OF THE CLOSED LOAD IS OPEN - management may open it.
    await openLoad(page, LOAD_UI3_CLOSED);

    await closedLoadEditButton(page).click();

    await expect(page.locator(FORM.lockedLoad)).toBeVisible();

    // THE ROLE OF THE TAB CHANGES - the session of the SAME user comes again
    // and the profile of the caller is read again: the reader of this tab is
    // OPERATIONS now and the flag of the form may be left set.
    state.role = 'operations';

    await listenForSessions(page);

    await otherTabSignsIn(context, page, USER_ID, USER_EMAIL);

    await waitForTheSessionOf(page, USER_ID);

    // THE DETAIL IS ON THE SCREEN AGAIN - the paint of the new session.
    await expect(page.getByRole('heading', { name: 'The load', level: 1 })).toBeVisible();
    await expect(notesOfTheLoad(page)).toHaveText(LOAD_UI3_CLOSED.notes ?? '');

    // THE ROLE OF THE TAB IS OPERATIONS NOW - the button that edits is gone.
    await expect(closedLoadEditButton(page)).toHaveCount(0);

    // AND THE FORM IS NOT PAINTED - a form belongs to the role that may open
    // it, and the flag alone paints nothing.
    expect.soft(
      await page.locator(FORM.lockedLoad).count(),
      'the form of the edit of the closed load was painted for a role that may not edit it',
    ).toBe(0);
  });

  test('the edit of a closed leg is NOT painted after the role of the reader changed', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    // THE FORM OF THE CLOSED LEG IS OPEN - management may open it.
    await openLoad(page, LOAD_UI3_CLOSED);

    await closedLegEditButton(page, 1).click();

    await expect(page.locator(FORM.lockedLeg)).toBeVisible();

    // THE ROLE OF THE TAB CHANGES - the reader of this tab is OPERATIONS now
    // and the flag of the form may be left set.
    state.role = 'operations';

    await listenForSessions(page);

    await otherTabSignsIn(context, page, USER_ID, USER_EMAIL);

    await waitForTheSessionOf(page, USER_ID);

    // THE DETAIL IS ON THE SCREEN AGAIN - the paint of the new session.
    await expect(page.getByRole('heading', { name: 'The load', level: 1 })).toBeVisible();
    await expect(notesOfTheLoad(page)).toHaveText(LOAD_UI3_CLOSED.notes ?? '');

    // THE ROLE OF THE TAB IS OPERATIONS NOW - the button that edits is gone.
    await expect(closedLegEditButton(page, 1)).toHaveCount(0);

    // AND THE FORM IS NOT PAINTED.
    expect.soft(
      await page.locator(FORM.lockedLeg).count(),
      'the form of the edit of the closed leg was painted for a role that may not edit it',
    ).toBe(0);
  });

  test('the edit of a closed load is NOT painted after the status of the load changed', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    // THE FORM OF THE CLOSED LOAD IS OPEN - management may open it.
    await openLoad(page, LOAD_UI3_CLOSED);

    await closedLoadEditButton(page).click();

    await expect(page.locator(FORM.lockedLoad)).toBeVisible();

    // THE STATUS OF THE LOAD CHANGES - the row of the fake is active now and
    // a load that is not closed may not be edited with a reason.
    const load = state.loads.find((row) => row.id === LOAD_UI3_CLOSED.id);

    if (!load) throw new Error('the closed load of the tests is not in the fake');

    load.status = 'active';

    // THE SCREEN IS PAINTED AGAIN - the session of the SAME user comes again
    // and the row of the load is read again.
    await listenForSessions(page);

    await otherTabSignsIn(context, page, USER_ID, USER_EMAIL);

    await waitForTheSessionOf(page, USER_ID);

    // THE DETAIL IS ON THE SCREEN AGAIN - with the status that changed.
    await expect(page.getByRole('heading', { name: 'The load', level: 1 })).toBeVisible();
    await expect(notesOfTheLoad(page)).toHaveText(LOAD_UI3_CLOSED.notes ?? '');

    // THE LOAD IS NOT CLOSED ANY MORE - the button that edits is gone.
    await expect(closedLoadEditButton(page)).toHaveCount(0);

    // AND THE FORM IS NOT PAINTED - the status is read again before the form
    // is painted, and the flag alone paints nothing.
    expect.soft(
      await page.locator(FORM.lockedLoad).count(),
      'the form of the edit of the closed load was painted for a load that is not closed',
    ).toBe(0);
  });

  test('the edit of a closed leg is NOT painted after the status of the leg changed', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    // THE FORM OF THE CLOSED LEG IS OPEN - management may open it.
    await openLoad(page, LOAD_UI3_CLOSED);

    await closedLegEditButton(page, 1).click();

    await expect(page.locator(FORM.lockedLeg)).toBeVisible();

    // THE STATUS OF THE LEG CHANGES - the row of the fake is active now and a
    // leg that is not closed may not be edited with a reason.
    const leg = state.legs.find((row) => row.id === LEG_UI3_CLOSED.id);

    if (!leg) throw new Error('the closed leg of the tests is not in the fake');

    leg.status = 'active';

    // THE SCREEN IS PAINTED AGAIN - the session of the SAME user comes again
    // and the row of the leg is read again.
    await listenForSessions(page);

    await otherTabSignsIn(context, page, USER_ID, USER_EMAIL);

    await waitForTheSessionOf(page, USER_ID);

    // THE DETAIL IS ON THE SCREEN AGAIN - with the status that changed.
    await expect(page.getByRole('heading', { name: 'The load', level: 1 })).toBeVisible();
    await expect(notesOfTheLoad(page)).toHaveText(LOAD_UI3_CLOSED.notes ?? '');

    // THE LEG IS NOT CLOSED ANY MORE - the button that edits is gone.
    await expect(closedLegEditButton(page, 1)).toHaveCount(0);

    // AND THE FORM IS NOT PAINTED.
    expect.soft(
      await page.locator(FORM.lockedLeg).count(),
      'the form of the edit of the closed leg was painted for a leg that is not closed',
    ).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// C - THE BUTTON BELONGS TO THE ROLE THAT MAY OPEN THE FORM.
// ---------------------------------------------------------------------------

test.describe('the button that opens the form belongs to the role', () => {
  for (const role of READERS) {
    test(`${role} sees NO "Edit with reason" on a closed load and on a closed leg`, async ({
      context,
      page,
    }) => {
      const state = withUi3Rows(freshState());

      state.role = role;

      await installMock(context, state);
      await signIn(page);

      // THE CLOSED LOAD - the reader may read it and nothing more.
      await openLoad(page, LOAD_UI3_CLOSED);

      // NO BUTTON FOR THE LOAD - a role that may not edit it may not be told
      // that it may.
      await expect(closedLoadEditButton(page)).toHaveCount(0);

      // NO BUTTON FOR THE LEG.
      await expect(closedLegEditButton(page, 1)).toHaveCount(0);
    });
  }

  test('management sees the "Edit with reason" of the closed load and of the closed leg', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    // THE CLOSED LOAD - management edits it with a reason.
    await openLoad(page, LOAD_UI3_CLOSED);

    await expect(closedLoadEditButton(page)).toHaveCount(1);

    // AND THE CLOSED LEG.
    await expect(closedLegEditButton(page, 1)).toHaveCount(1);
  });
});

// ---------------------------------------------------------------------------
// D - THE WRITE THAT IS ON ITS WAY OWNS THE FORM.
// ---------------------------------------------------------------------------

test.describe('the write that is on its way owns the form', () => {
  test('the Cancel of the grant does NOT close the form while the write is on its way', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';
    state.postRefusal = 'refused: the grant of the GIT is not for this leg';

    await installMock(context, state);
    await signIn(page);

    // THE GRANT IS OPEN - and it is filled in.
    await openLoad(page, LOAD_UI3);

    await refuseDelivery(page, state);

    await grantButton(page).first().click();

    const form = page.locator(FORM.override);

    await expect(form).toBeVisible();

    await openTheGrant(page, LEG_UI3_ONE.id);

    // THE WRITE IS ON ITS WAY - the answer of the server waits for the test.
    const release = holdWrites(state);

    await form.getByRole('button', { name: /^save$/i }).click();

    // THE CANCEL - the form may NOT close while the write is on its way.
    await form.getByRole('button', { name: /^cancel$/i }).click();

    // THE ANSWER OF THE SERVER - the refusal shows in the form.
    release();

    await expect(form.getByRole('alert')).toHaveText('refused: the grant of the GIT is not for this leg');

    expect.soft(await form.count(), 'the form of the grant closed while the write was on its way').toBe(1);

    // ONE WRITE AT MOST.
    await page.waitForTimeout(500);

    expect(insertCallsOf(state, 'git_overrides')).toHaveLength(1);
  });

  test('the form of the closed load does NOT open while the write of the leg is on its way', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';
    state.patchRefusal = GIT_COVER;

    await installMock(context, state);
    await signIn(page);

    // THE FORM OF THE LEG IS OPEN - and it is filled in.
    await openLoad(page, LOAD_UI3_CLOSED);

    await closedLegEditButton(page, 1).click();

    const legForm = page.locator(FORM.lockedLeg);

    await expect(legForm).toBeVisible();

    await legForm.locator('input[name="offloading_address"]').fill(ADDRESS);
    await legForm.locator('[name="edit_reason"]').fill(REASON);

    // THE WRITE IS ON ITS WAY - the answer of the server waits for the test.
    const release = holdWrites(state);

    await legForm.getByRole('button', { name: /^save$/i }).click();

    // THE OTHER FORM - the reader may NOT open the form of the load while the
    // write of the leg is on its way.
    await closedLoadEditButton(page).click();

    // THE ANSWER OF THE SERVER - the refusal shows in the form of the leg.
    release();

    await expect(legForm.getByRole('alert')).toHaveText(GIT_COVER);

    expect.soft(await legForm.count(), 'the form of the leg closed while the write was on its way').toBe(1);

    expect.soft(
      await page.locator(FORM.lockedLoad).count(),
      'the form of the load opened while the write of the leg was on its way',
    ).toBe(0);

    // ONE WRITE AT MOST.
    await page.waitForTimeout(500);

    expect(patchCallsOf(state, 'legs')).toHaveLength(1);
    expect(patchCallsOf(state, 'loads')).toHaveLength(0);
  });

  test('the Cancel of the closed leg does NOT close the form while the write is on its way', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';
    state.patchRefusal = GIT_COVER;

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3_CLOSED);

    await closedLegEditButton(page, 1).click();

    const form = page.locator(FORM.lockedLeg);

    await expect(form).toBeVisible();

    await form.locator('input[name="offloading_address"]').fill(ADDRESS);
    await form.locator('[name="edit_reason"]').fill(REASON);

    // THE WRITE IS ON ITS WAY - the answer of the server waits for the test.
    const release = holdWrites(state);

    await form.getByRole('button', { name: /^save$/i }).click();

    // THE CANCEL - the form may NOT close while the write is on its way.
    await form.getByRole('button', { name: /^cancel$/i }).click();

    // THE ANSWER OF THE SERVER - the refusal shows in the form.
    release();

    await expect(form.getByRole('alert')).toHaveText(GIT_COVER);

    expect.soft(await form.count(), 'the form of the leg closed while the write was on its way').toBe(1);

    // AND THE WORK OF THE READER IS STILL THERE.
    await expect(form.locator('input[name="offloading_address"]')).toHaveValue(ADDRESS);

    // ONE WRITE AT MOST.
    await page.waitForTimeout(500);

    expect(patchCallsOf(state, 'legs')).toHaveLength(1);
  });

  test('the second click on the leg keeps the work of the reader', async ({ context, page }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';
    state.patchRefusal = GIT_COVER;

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3_CLOSED);

    await closedLegEditButton(page, 1).click();

    const form = page.locator(FORM.lockedLeg);

    await expect(form).toBeVisible();

    // THE WORK OF THE READER
    await form.locator('input[name="offloading_address"]').fill(ADDRESS);
    await form.locator('[name="edit_reason"]').fill(REASON);

    // THE FIRST SAVE - the server refuses it.  The box of the refusal is in
    // the markup of the page and the form stays open with the work of the
    // reader.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(form.getByRole('alert')).toHaveText(GIT_COVER);

    const writesBefore = patchCallsOf(state, 'legs').length;

    // THE SECOND CLICK - the form is open and the reader clicks the button of
    // the leg again: the work of the reader is his.
    await closedLegEditButton(page, 1).click();

    // THE PAGE IS PAINTED AGAIN - the click takes the box of the refusal away,
    // so the page is painted with the form that is open now.
    await page.waitForLoadState('networkidle');

    // THE REFUSAL IS STILL THERE - the click of the reader changed NOTHING.
    await expect(form.getByRole('alert')).toHaveText(GIT_COVER);

    // AND THE WORK OF THE READER IS STILL THERE - the values and the touch.
    await expect(form.locator('input[name="offloading_address"]')).toHaveValue(ADDRESS);
    await expect(form.locator('[name="edit_reason"]')).toHaveValue(REASON);

    // THE SECOND SAVE - the value that was typed goes out.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'legs').length).toBe(writesBefore + 1);

    const body = patchCallsOf(state, 'legs')[writesBefore].body as Record<string, unknown>;

    expect(Object.keys(body).sort()).toEqual(['edit_reason', 'offloading_address']);
    expect(body.offloading_address).toBe(ADDRESS);
    expect(body.edit_reason).toBe(REASON);
  });

  test('a grant without a reason is refused in front of the reader and NOTHING goes out', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3);

    await refuseDelivery(page, state);

    await grantButton(page).first().click();

    const form = page.locator(FORM.override);

    await expect(form).toBeVisible();

    // EVERY FIELD BUT THE REASON - the grant is complete and the reason is
    // the one thing that is missing.
    await form.locator('select[name="leg_id"]').selectOption(LEG_UI3_ONE.id);
    await form.locator('select[name="granted_vehicle_id"]').selectOption(VEHICLE_UI3_ONE.id);
    await form.locator('input[name="granted_value_zar"]').fill('750000.00');
    await form.locator('input[name="granted_delivery_date"]').fill('2030-01-01');

    // THE REASON IS BLANK
    await form.locator('[name="reason"]').fill('');

    await form.getByRole('button', { name: /^save$/i }).click();

    // THE WORDS OF THE CLIENT - the rule of the server is refused here, in
    // front of the reader, and NOT by the server.
    await expect(form.getByRole('alert')).toHaveText(REASON_REFUSAL);

    // NOTHING GOES OUT.
    await page.waitForTimeout(500);

    expect(insertCallsOf(state, 'git_overrides')).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// S4 - A LATE ANSWER MAY NOT PAINT THE FORM ON ANOTHER LOAD.
// ---------------------------------------------------------------------------

test.describe('the answer that is late', () => {
  test('the form of the grant does NOT walk to the load that was opened in the meantime', async ({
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

    // THE ANSWER OF THE TRUCKS IS LATE - the opener of the grant waits for
    // the trucks of the legs of this load.
    const release = holdTable(state, 'vehicles');

    await grantButton(page).first().click();

    // THE READ IS ON ITS WAY - it waits for the release of the test.
    await expect.poll(() => state.heldReads).toBeGreaterThan(0);

    // THE ROUTE - the page of the load is left and the page is NOT reloaded.
    await backToTheLoads(page);

    // THE OTHER LOAD - the reader opens another load in the meantime.  The
    // paint of it waits for the answer of the trucks as well, and that is the
    // point: the answer that is late belongs to the load that asked for it.
    await page
      .getByRole('row')
      .filter({ hasText: LOAD_UI3_CLOSED.loadcon ?? '' })
      .getByRole('button', { name: /^open$/i })
      .click();

    await expect(page).toHaveURL(/\/loads\/[0-9a-f-]{36}$/);

    // THE ANSWER OF THE SERVER LANDS NOW - it belongs to the load that asked
    // for it and to nothing else.
    release();

    await expect.poll(() => state.vehicleReads).toBeGreaterThan(0);

    // THE OTHER LOAD IS ON THE SCREEN - the paint of it happened.
    await expect(page.getByRole('heading', { name: 'The load', level: 1 })).toBeVisible();

    // THE FORM OF THE GRANT IS NOT PAINTED ON THE OTHER LOAD - and it is not
    // painted later either, so the wait for it is the proof.
    const painted = await page
      .waitForSelector(FORM.override, { timeout: 5_000, state: 'attached' })
      .then(() => true)
      .catch(() => false);

    expect.soft(painted, 'the form of the grant was painted on the other load').toBe(false);

    // AND NOTHING WAS WRITTEN - a form that is not painted is a form that is
    // not there.
    await page.waitForTimeout(500);

    expect(insertCallsOf(state, 'git_overrides')).toHaveLength(0);
  });
});
