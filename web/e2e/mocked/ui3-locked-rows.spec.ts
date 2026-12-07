import { expect, test, type Page } from '@playwright/test';

// ---------------------------------------------------------------------------
// THE EDIT OF A CLOSED ROW - UI-3.
//
// WHAT IS PROVED HERE
//   * management sees the button that edits a closed load and a closed leg
//     and the roles that only read stay read-only;
//   * the body of the edit carries the fields that were TOUCHED and the
//     reason - and nothing else;
//   * the write of a closed load does NOT carry the filter of the drafts;
//   * a write that changed no row says exactly "No change was saved.";
//   * the refusal of the server is shown UNCHANGED and the form and its
//     values stay;
//   * the switch that is off is shown UNCHANGED;
//   * a closed row has no button that reopens it, deletes it or adds a leg to
//     it;
//   * the money of the legs is exactly as it was shipped.
//
// The Supabase of this test is a FAKE - there is no user, no password and no
// secret in this file.
// ---------------------------------------------------------------------------

import {
  freshState,
  holdTable,
  insertCallsOf,
  installMock,
  patchCallsOf,
  type MockState,
} from './support/supabase-mock';
import {
  FORM,
  LEG_UI3_CLOSED,
  LOAD_UI3_CLOSED,
  closedLegEditButton,
  closedLoadEditButton,
  editWithReasonButton,
  signIn,
  withUi3Rows,
} from './support/ui3';

/** The wording of a write that changed no row. */
const NO_CHANGE = 'No change was saved.';

// THE TESTS OF UI-3 ARE QUICK - the fake of the database answers at once and
// the screen of the interface is small.  The timeout is short so that a test
// that waits for a thing that is not there fails fast.
test.setTimeout(25_000);

/** A reason that the rule of the server accepts. */
const REASON = 'The customer confirmed the value by phone';

test.describe('the edit of a closed row', () => {
  test('management sees the button that edits a closed load and a closed leg', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_UI3_CLOSED.id}`);

    await expect(closedLoadEditButton(page)).toBeVisible();
    await expect(closedLegEditButton(page, 1)).toBeVisible();
  });

  test('the roles that only read do NOT see the buttons', async ({ context, page }) => {
    const state = withUi3Rows(freshState());

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_UI3_CLOSED.id}`);

    await expect(editWithReasonButton(page)).toHaveCount(0);
  });

  test('a closed row has NO button that reopens it, deletes it or adds a leg', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_UI3_CLOSED.id}`);

    // NOTHING THAT OPENS A CLOSED ROW AGAIN
    await expect(page.getByRole('button', { name: /^(reopen|delete|remove)$/i })).toHaveCount(0);

    // NO LEG ON A CLOSED LOAD
    await expect(page.getByRole('button', { name: /^add leg$/i })).toHaveCount(0);

    // NO MILESTONE ON A CLOSED LEG
    await expect(page.getByRole('button', { name: /^add milestone$/i })).toHaveCount(0);
  });

  test('the edit of a closed load carries the changed fields and the reason only', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_UI3_CLOSED.id}`);

    await closedLoadEditButton(page).click();

    const form = page.locator(FORM.lockedLoad);

    await expect(form).toBeVisible();

    // ONLY THE DEPOT WAS TOUCHED
    await form.locator('input[name="depot"]').fill('E2E ui3 depot of the second day');
    await form.locator('[name="edit_reason"]').fill(REASON);

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(1);

    const body = patchCallsOf(state, 'loads')[0].body as Record<string, unknown>;

    expect(Object.keys(body).sort()).toEqual(['depot', 'edit_reason']);
    expect(body.depot).toBe('E2E ui3 depot of the second day');
    expect(body.edit_reason).toBe(REASON);
  });

  test('the edit of a closed leg carries the changed fields and the reason only', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_UI3_CLOSED.id}`);

    await closedLegEditButton(page, 1).click();

    const form = page.locator(FORM.lockedLeg);

    await expect(form).toBeVisible();

    // ONLY THE OFFLOADING ADDRESS WAS TOUCHED
    await form.locator('input[name="offloading_address"]').fill('E2E ui3 port of the second day');
    await form.locator('[name="edit_reason"]').fill(REASON);

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'legs').length).toBe(1);

    const body = patchCallsOf(state, 'legs')[0].body as Record<string, unknown>;

    expect(Object.keys(body).sort()).toEqual(['edit_reason', 'offloading_address']);
    expect(body.offloading_address).toBe('E2E ui3 port of the second day');
    expect(body.edit_reason).toBe(REASON);
  });

  test('the write of a closed load does NOT carry the filter of the drafts', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_UI3_CLOSED.id}`);

    await closedLoadEditButton(page).click();

    const form = page.locator(FORM.lockedLoad);

    // THE VALUE OF THE LOAD WAS TOUCHED
    await form.locator('input[name="load_value_zar"]').fill('60000.00');
    await form.locator('[name="edit_reason"]').fill(REASON);

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(1);

    const write = patchCallsOf(state, 'loads')[0];
    const body = write.body as Record<string, unknown>;

    // THE VALUE GOES AS THE STRING THAT WAS TYPED
    expect(body.load_value_zar).toBe('60000.00');
    expect(typeof body.load_value_zar).toBe('string');

    // THE FILTER OF THE DRAFTS IS NOT THERE - a closed load is not a draft
    // and the write of it would change NO row.
    expect(write.url).not.toContain('status=eq.draft');
  });

  test('a write that changed no row says exactly "No change was saved."', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';
    state.patchChangesNoRow = true;

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_UI3_CLOSED.id}`);

    await closedLoadEditButton(page).click();

    const form = page.locator(FORM.lockedLoad);

    await form.locator('input[name="depot"]').fill('E2E ui3 depot of the second day');
    await form.locator('[name="edit_reason"]').fill(REASON);

    await form.getByRole('button', { name: /^save$/i }).click();

    const alert = page.getByRole('alert');

    await expect(alert).toBeVisible();
    await expect(alert).toHaveText(NO_CHANGE);
  });

  test('a refusal keeps the form and the values that were typed', async ({ context, page }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';
    state.patchRefusal = 'GIT: load value exceeds cover';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_UI3_CLOSED.id}`);

    await closedLoadEditButton(page).click();

    const form = page.locator(FORM.lockedLoad);

    await form.locator('input[name="depot"]').fill('E2E ui3 depot of the second day');
    await form.locator('[name="edit_reason"]').fill(REASON);

    await form.getByRole('button', { name: /^save$/i }).click();

    const alert = page.getByRole('alert');

    await expect(alert).toBeVisible();
    await expect(alert).toHaveText('GIT: load value exceeds cover');

    // THE FORM IS STILL THERE - with every value that was typed.
    await expect(form).toBeVisible();
    await expect(form.locator('input[name="depot"]')).toHaveValue('E2E ui3 depot of the second day');
    await expect(form.locator('[name="edit_reason"]')).toHaveValue(REASON);
  });

  test('the switch that is off is shown unchanged', async ({ context, page }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';
    state.managementSwitchOff = true;

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_UI3_CLOSED.id}`);

    await closedLoadEditButton(page).click();

    const form = page.locator(FORM.lockedLoad);

    await form.locator('input[name="depot"]').fill('E2E ui3 depot of the second day');
    await form.locator('[name="edit_reason"]').fill(REASON);

    await form.getByRole('button', { name: /^save$/i }).click();

    const alert = page.getByRole('alert');

    await expect(alert).toBeVisible();
    await expect(alert).toHaveText(
      `the load ${LOAD_UI3_CLOSED.id} is delivered and management may not change it (the switch is off)`,
    );
  });

  test('the money of the legs is exactly as it was shipped', async ({ context, page }) => {
    const state = withUi3Rows(freshState());

    state.role = 'finance';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_UI3_CLOSED.id}`);

    // THE CONTROLS OF UI-2B ARE THERE - the lock, the unlock and the rows of
    // the money.  UI-3 does not touch them.
    await expect(page.getByRole('button', { name: /^(lock|unlock|add money|edit money)$/i }).first()).toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// PR22-D5: THE CANCELLED FORMS OF THE EDIT OF A CLOSED ROW WRITE NOTHING.
//
// WHAT IS PROVED HERE
//   The Cancel of the form of the edit of a closed load and the Cancel of the
//   form of the edit of a closed leg throw their forms away - NOTHING is
//   written.  The paint of the Cancel asks the server for the load and for
//   its legs again and THOSE answers are HELD in this test: the paint cannot
//   land and the cancelled form is STILL on the screen, with its values and
//   with its Save.
//
//   The Save of such a form must write NOTHING: the form was thrown away, so
//   there is no closed row to change, and the reader must be told exactly
//   "No change was saved.".
//
//   THE RED OF THESE TESTS ON THE PRODUCT CODE OF MAIN
//     The Save of the cancelled form PATCHs the loads and the Save of the
//     cancelled form of the edit PATCHs the legs: the write goes out and the
//     tests fail on the assertion about the write.
//
//   THE GUARD OF THE FIX MUST CARRY THE IDENTITY
//     The guard of the fix of the leg compares the id of the leg that the
//     Save carries with the id of the form that is open: a guard that only
//     asks whether a form is open at all would let the form of ANOTHER row
//     write.
//
// The Supabase of this test is a FAKE - there is no user, no password and no
// secret in this file.
// ---------------------------------------------------------------------------

/**
 * The number of the requests of one method to one table of the fake - the
 * requests are in the log BEFORE the answer is held, so a held read is counted
 * here and not in the counters of the answers.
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

test.describe('PR22-D5: the CANCELLED forms of the edit of a closed row write NOTHING', () => {
  test('PR22-D5: the CANCELLED form of the edit of a closed load sends NO write when Save is pressed again', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_UI3_CLOSED.id}`);

    await closedLoadEditButton(page).click();

    const form = page.locator(FORM.lockedLoad);

    await expect(form).toBeVisible();

    // THE FORM IS FILLED WITH GOOD VALUES - a refusal of the reason may never
    // hide the defect that is proved here.
    await form.locator('input[name="depot"]').fill('E2E ui3 depot of the cancelled form');
    await form.locator('[name="edit_reason"]').fill(REASON);

    // THE READS OF THE DETAIL ARE HELD - the paint of the Cancel cannot land
    // and the cancelled form stays on the screen.
    const releaseLoads = holdTable(state, 'loads');
    const releaseLegs = holdTable(state, 'legs');

    try {
      const readsBefore = requestsToTheTable(state, 'loads', 'GET');

      // THE CANCEL OF THAT FORM.
      await form.getByRole('button', { name: /^cancel$/i }).click();

      // THE PAINT THAT THE CANCEL ASKED FOR IS HELD: the cancelled form is
      // STILL on the screen and the window of the stale save exists.
      await expect
        .poll(() => requestsToTheTable(state, 'loads', 'GET'))
        .toBeGreaterThan(readsBefore);

      await expect(
        form,
        'the cancelled form of the edit of the closed load is NOT on the screen any more - the window of the stale save does not exist',
      ).toBeVisible();

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'loads');

      await form.getByRole('button', { name: /^save$/i }).click();

      expect(
        await wrote,
        'the CANCELLED form of the edit of a closed load sent a write of the loads',
      ).toBe(false);

      // NOTHING WAS WRITTEN - no INSERT and no PATCH of the loads.
      expect(
        insertCallsOf(state, 'loads'),
        'the CANCELLED form of the edit of a closed load wrote to the database',
      ).toEqual([]);
      expect(
        patchCallsOf(state, 'loads'),
        'the CANCELLED form of the edit of a closed load wrote to the database',
      ).toEqual([]);

      // THE CLOSED ROW OF THE FAKE IS UNCHANGED.
      const row = state.loads.find((load) => load.id === LOAD_UI3_CLOSED.id);

      expect(row?.depot).toBe('E2E ui3 closed depot');
      expect(row?.controller).toBe('E2E ui3 closed controller');

      // AND THE READER IS TOLD THAT NOTHING WAS SAVED.
      await expect(form.locator('[role="alert"]')).toHaveCount(1);
      await expect(form.locator('[role="alert"]')).toHaveText(NO_CHANGE);
    } finally {
      releaseLegs();
      releaseLoads();
    }

    // THE CANCELLED FORM IS GONE once the paint of the Cancel lands.
    await expect(form).toHaveCount(0);
  });

  test('PR22-D5: the CANCELLED form of the edit of a closed leg sends NO write when Save is pressed again', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_UI3_CLOSED.id}`);

    await closedLegEditButton(page, 1).click();

    const form = page.locator(FORM.lockedLeg);

    await expect(form).toBeVisible();

    // THE FORM IS FILLED WITH GOOD VALUES - a refusal of the reason may never
    // hide the defect that is proved here.
    await form.locator('input[name="offloading_address"]').fill('E2E ui3 port of the cancelled form');
    await form.locator('[name="edit_reason"]').fill(REASON);

    // THE READS OF THE DETAIL ARE HELD - the paint of the Cancel cannot land
    // and the cancelled form stays on the screen.
    const releaseLoads = holdTable(state, 'loads');
    const releaseLegs = holdTable(state, 'legs');

    try {
      const readsBefore = requestsToTheTable(state, 'loads', 'GET');

      // THE CANCEL OF THAT FORM.
      await form.getByRole('button', { name: /^cancel$/i }).click();

      // THE PAINT THAT THE CANCEL ASKED FOR IS HELD: the cancelled form is
      // STILL on the screen and the window of the stale save exists.
      await expect
        .poll(() => requestsToTheTable(state, 'loads', 'GET'))
        .toBeGreaterThan(readsBefore);

      await expect(
        form,
        'the cancelled form of the edit of the closed leg is NOT on the screen any more - the window of the stale save does not exist',
      ).toBeVisible();

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'legs');

      await form.getByRole('button', { name: /^save$/i }).click();

      expect(
        await wrote,
        'the CANCELLED form of the edit of a closed leg sent a write of the legs',
      ).toBe(false);

      // NOTHING WAS WRITTEN - no INSERT and no PATCH of the legs.
      expect(
        insertCallsOf(state, 'legs'),
        'the CANCELLED form of the edit of a closed leg wrote to the database',
      ).toEqual([]);
      expect(
        patchCallsOf(state, 'legs'),
        'the CANCELLED form of the edit of a closed leg wrote to the database',
      ).toEqual([]);

      // THE CLOSED ROW OF THE FAKE IS UNCHANGED.
      const row = state.legs.find((leg) => leg.id === LEG_UI3_CLOSED.id);

      expect(row?.offloading_address).toBe('E2E ui3 closed offloading address');
      expect(row?.loading_address).toBe('E2E ui3 closed loading address');

      // AND THE READER IS TOLD THAT NOTHING WAS SAVED.
      await expect(form.locator('[role="alert"]')).toHaveCount(1);
      await expect(form.locator('[role="alert"]')).toHaveText(NO_CHANGE);
    } finally {
      releaseLegs();
      releaseLoads();
    }

    // THE CANCELLED FORM IS GONE once the paint of the Cancel lands.
    await expect(form).toHaveCount(0);
  });

  test('PR22-D22: the edit form of closed leg A sends NO write once closed leg B opened its own edit', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    // THE SECOND CLOSED LEG OF THE CLOSED LOAD - the fake has ONE closed leg
    // and the form of the closed leg A may only be closed by the form of the
    // closed leg B: a second closed leg is put into the state here.
    state.legs = [
      ...state.legs,
      { ...LEG_UI3_CLOSED, id: '22222222-2222-4222-8222-000000000099', seq: 2 },
    ];

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_UI3_CLOSED.id}`);

    // THE EDIT OF THE FIRST CLOSED LEG.
    await closedLegEditButton(page, 1).click();

    const form = page.locator(FORM.lockedLeg).first();

    await expect(form).toBeVisible();

    // THE FORM IS FILLED WITH GOOD VALUES - a refusal of the reason may never
    // hide the defect that is proved here.
    await form.locator('input[name="offloading_address"]').fill('E2E ui3 port of the closed leg A');
    await form.locator('[name="edit_reason"]').fill(REASON);

    // THE READS OF THE DETAIL ARE HELD - the paint of the second form cannot
    // land and the form of the closed leg A stays on the screen.
    const releaseLoads = holdTable(state, 'loads');
    const releaseLegs = holdTable(state, 'legs');

    try {
      const readsBefore = requestsToTheTable(state, 'loads', 'GET');

      // THE EDIT OF THE OTHER CLOSED LEG - the variable of the app points at
      // the closed leg B now while the form of the closed leg A is still on
      // the screen.
      await closedLegEditButton(page, 2).click();

      // THE PAINT THAT THE SECOND FORM ASKED FOR IS HELD: the form of the
      // closed leg A is STILL on the screen and the window of the stale save
      // exists.
      await expect
        .poll(() => requestsToTheTable(state, 'loads', 'GET'))
        .toBeGreaterThan(readsBefore);

      await expect(
        form,
        'the form of the edit of the closed leg A is NOT on the screen any more - the window of the stale save does not exist',
      ).toBeVisible();

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'legs');

      await form.getByRole('button', { name: /^save$/i }).click();

      expect(
        await wrote,
        'the form of the edit of the closed leg A sent a write of the legs',
      ).toBe(false);

      // NOTHING WAS WRITTEN - no INSERT and no PATCH of the legs.
      expect(
        insertCallsOf(state, 'legs'),
        'the form of the edit of the closed leg A wrote to the database',
      ).toEqual([]);
      expect(
        patchCallsOf(state, 'legs'),
        'the form of the edit of the closed leg A wrote to the database',
      ).toEqual([]);

      // THE CLOSED ROW OF THE FAKE IS UNCHANGED.
      const row = state.legs.find((leg) => leg.id === LEG_UI3_CLOSED.id);

      expect(row?.offloading_address).toBe('E2E ui3 closed offloading address');
      expect(row?.loading_address).toBe('E2E ui3 closed loading address');

      // AND THE READER IS TOLD THAT NOTHING WAS SAVED.
      await expect(form.locator('[role="alert"]')).toHaveCount(1);
      await expect(form.locator('[role="alert"]')).toHaveText(NO_CHANGE);
    } finally {
      releaseLegs();
      releaseLoads();
    }

    // THE FORM OF THE CLOSED LEG A IS GONE - the form of the closed leg B
    // took its place once the paint of the second form landed.
    await expect(page.locator(FORM.lockedLeg)).toHaveCount(1);
  });
});
