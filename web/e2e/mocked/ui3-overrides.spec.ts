import { expect, test, type Page } from '@playwright/test';

// ---------------------------------------------------------------------------
// THE GRANTS OF THE GIT - UI-3.
//
// WHAT IS PROVED HERE
//   * the four office roles read the history of the grants and only
//     management sees the button that grants;
//   * the body of the grant carries EXACTLY the five fields of the client;
//   * the value of the grant travels as the STRING that was typed;
//   * the refusal of the server is shown UNCHANGED and the inputs of the form
//     stay;
//   * a grant that changed no row says exactly "No change was saved.";
//   * a second click does NOT grant a second time;
//   * the grant writes NOTHING else - the load and the leg are not written by
//     the grant and the retry of the refused action is the work of the reader;
//   * the history shows the grant that the SERVER stamped;
//   * the grant of an ML names the leg that was chosen - the grant of one leg
//     never carries the other.
//
// The Supabase of this test is a FAKE - there is no user, no password and no
// secret in this file.
// ---------------------------------------------------------------------------

import {
  freshState,
  holdTable,
  holdWrites,
  installMock,
  insertCallsOf,
  patchCallsOf,
  type MockState,
} from './support/supabase-mock';
import {
  FORM,
  LEG_UI3_ONE,
  LEG_UI3_TWO,
  LOAD_UI3,
  OVERRIDE_UI3,
  VEHICLE_UI3_ONE,
  grantButton,
  signIn,
  withUi3Rows,
} from './support/ui3';

/** The refusal of the GIT - the bytes of the database. */
const GIT_COVER = 'GIT: load value exceeds cover';

// THE TESTS OF UI-3 ARE QUICK - the fake of the database answers at once and
// the screen of the interface is small.  The timeout is short so that a test
// that waits for a thing that is not there fails fast.
test.setTimeout(25_000);

/** The wording of a write that changed no row. */
const NO_CHANGE = 'No change was saved.';

/** A reason that the rule of the server accepts. */
const REASON = 'The customer confirmed the value by phone';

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
 * Opens the form of the grant and fills it in.
 *
 * @param page   the page of the browser
 * @param legId  the leg that the grant is for
 */
async function fillGrant(page: Page, legId: string): Promise<void> {
  const form = page.locator(FORM.override);

  await expect(form).toBeVisible();

  // THE LEG - the grant is for ONE leg and management chooses it.
  await form.locator('select[name="leg_id"]').selectOption(legId);

  await form.locator('[name="reason"]').fill(REASON);
  await form.locator('select[name="granted_vehicle_id"]').selectOption(VEHICLE_UI3_ONE.id);
  await form.locator('input[name="granted_value_zar"]').fill('750000.00');
  await form.locator('input[name="granted_delivery_date"]').fill('2030-01-01');

  await form.getByRole('button', { name: /^save$/i }).click();
}

test.describe('the history of the grants', () => {
  test('the four office roles read the history', async ({ context, page }) => {
    const state = withUi3Rows(freshState());

    await installMock(context, state);
    await signIn(page);

    for (const role of ['finance', 'administration', 'operations', 'management']) {
      state.role = role;

      await page.goto(`/loads/${LOAD_UI3.id}`);

      // THE REASON OF THE GRANT IS ON THE SCREEN - for every office role.
      await expect(page.getByText(OVERRIDE_UI3.reason)).toBeVisible();
    }
  });

  test('a leg WITHOUT a grant shows no word of an override', async ({ context, page }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_UI3.id}`);

    // THE SECOND LEG HAS NO GRANT - nothing of an override is in its block.
    // (the test of UI-2 - "there is NO button that overrides the GIT" - needs
    // the same: the word may not be on the screen of a leg without a grant)
    const legTwo = page
      .locator('section.leg-block')
      .filter({ has: page.getByRole('heading', { name: 'Leg 2', exact: true }) });

    await expect(legTwo.getByText(/override/i)).toHaveCount(0);
  });

  test('the roles that only read do NOT see the button that grants', async ({ context, page }) => {
    const state = withUi3Rows(freshState());

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_UI3.id}`);

    await refuseDelivery(page, state);

    await expect(grantButton(page)).toHaveCount(0);
  });

  test('management sees the button that grants after a refusal', async ({ context, page }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_UI3.id}`);

    await refuseDelivery(page, state);

    await expect(grantButton(page).first()).toBeVisible();
  });
});

test.describe('the grant of the GIT', () => {
  test('the body carries EXACTLY the five fields of the client', async ({ context, page }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_UI3.id}`);

    await refuseDelivery(page, state);
    await grantButton(page).first().click();
    await fillGrant(page, LEG_UI3_ONE.id);

    await expect.poll(() => insertCallsOf(state, 'git_overrides').length).toBe(1);

    const body = insertCallsOf(state, 'git_overrides')[0].body as Record<string, unknown>;

    expect(Object.keys(body).sort()).toEqual([
      'granted_delivery_date',
      'granted_value_zar',
      'granted_vehicle_id',
      'leg_id',
      'reason',
    ]);

    expect(body.reason).toBe(REASON);
    expect(body.leg_id).toBe(LEG_UI3_ONE.id);
    expect(body.granted_vehicle_id).toBe(VEHICLE_UI3_ONE.id);
    expect(body.granted_delivery_date).toBe('2030-01-01');
  });

  test('the value of the grant travels as the STRING that was typed', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_UI3.id}`);

    await refuseDelivery(page, state);
    await grantButton(page).first().click();

    const form = page.locator(FORM.override);

    await form.locator('select[name="leg_id"]').selectOption(LEG_UI3_ONE.id);
    await form.locator('[name="reason"]').fill(REASON);
    await form.locator('select[name="granted_vehicle_id"]').selectOption(VEHICLE_UI3_ONE.id);
    await form.locator('input[name="granted_value_zar"]').fill('750000.005');
    await form.locator('input[name="granted_delivery_date"]').fill('2030-01-01');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'git_overrides').length).toBe(1);

    const body = insertCallsOf(state, 'git_overrides')[0].body as Record<string, unknown>;

    expect(typeof body.granted_value_zar).toBe('string');
    expect(body.granted_value_zar).toBe('750000.005');
  });

  test('the grant of an ML names the leg that was chosen', async ({ context, page }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_UI3.id}`);

    await refuseDelivery(page, state);
    await grantButton(page).first().click();
    await fillGrant(page, LEG_UI3_TWO.id);

    await expect.poll(() => insertCallsOf(state, 'git_overrides').length).toBe(1);

    const body = insertCallsOf(state, 'git_overrides')[0].body as Record<string, unknown>;

    // THE GRANT IS FOR THE LEG THAT WAS CHOSEN - the grant of the first leg
    // never carries the second one.
    expect(body.leg_id).toBe(LEG_UI3_TWO.id);
  });

  test('the refusal of the server is shown unchanged and the inputs stay', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';
    state.postRefusal = 'refused: the truck of the grant belongs to another transporter';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_UI3.id}`);

    await refuseDelivery(page, state);
    await grantButton(page).first().click();

    const form = page.locator(FORM.override);

    await form.locator('select[name="leg_id"]').selectOption(LEG_UI3_ONE.id);
    await form.locator('[name="reason"]').fill(REASON);
    await form.locator('select[name="granted_vehicle_id"]').selectOption(VEHICLE_UI3_ONE.id);
    await form.locator('input[name="granted_value_zar"]').fill('750000.00');
    await form.locator('input[name="granted_delivery_date"]').fill('2030-01-01');

    await form.getByRole('button', { name: /^save$/i }).click();

    const alert = page.getByRole('alert');

    await expect(alert).toBeVisible();
    await expect(alert).toHaveText('refused: the truck of the grant belongs to another transporter');

    // THE FORM IS STILL THERE - with every input that was typed.
    await expect(form).toBeVisible();
    await expect(form.locator('[name="reason"]')).toHaveValue(REASON);
    await expect(form.locator('input[name="granted_value_zar"]')).toHaveValue('750000.00');
  });

  test('a grant that changed no row says exactly "No change was saved."', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';
    state.postChangesNoRow = true;

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_UI3.id}`);

    await refuseDelivery(page, state);
    await grantButton(page).first().click();
    await fillGrant(page, LEG_UI3_ONE.id);

    const alert = page.getByRole('alert');

    await expect(alert).toBeVisible();
    await expect(alert).toHaveText(NO_CHANGE);
  });

  test('a second click does NOT grant a second time', async ({ context, page }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_UI3.id}`);

    await refuseDelivery(page, state);
    await grantButton(page).first().click();

    const form = page.locator(FORM.override);

    await form.locator('select[name="leg_id"]').selectOption(LEG_UI3_ONE.id);
    await form.locator('[name="reason"]').fill(REASON);
    await form.locator('select[name="granted_vehicle_id"]').selectOption(VEHICLE_UI3_ONE.id);
    await form.locator('input[name="granted_value_zar"]').fill('750000.00');
    await form.locator('input[name="granted_delivery_date"]').fill('2030-01-01');

    // THE ANSWER OF THE WRITE WAITS - the button is dead while it waits.
    const release = holdWrites(state);

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'git_overrides').length).toBe(1);

    // A SECOND CLICK
    await form
      .getByRole('button', { name: /^save$/i })
      .click({ force: true, timeout: 5_000 })
      .catch(() => undefined);

    release();

    await expect.poll(() => state.heldReads).toBeGreaterThan(0);

    expect(insertCallsOf(state, 'git_overrides').length).toBe(1);
  });

  test('the grant writes NOTHING else - the retry is the work of the reader', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_UI3.id}`);

    await refuseDelivery(page, state);
    await grantButton(page).first().click();
    await fillGrant(page, LEG_UI3_ONE.id);

    await expect.poll(() => insertCallsOf(state, 'git_overrides').length).toBe(1);

    // NO PATCH AT ALL - the grant does NOT activate, does NOT deliver and
    // does NOT edit the load or the leg.  The reader clicks again.
    await page.waitForTimeout(500);

    expect(patchCallsOf(state, 'loads').length).toBe(1);
    expect(patchCallsOf(state, 'legs').length).toBe(0);
  });

  test('the history shows the grant that the SERVER stamped', async ({ context, page }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_UI3.id}`);

    await refuseDelivery(page, state);
    await grantButton(page).first().click();
    await fillGrant(page, LEG_UI3_TWO.id);

    await expect.poll(() => insertCallsOf(state, 'git_overrides').length).toBe(1);

    // THE SCREEN BELIEVES THE ROW OF THE SERVER - the grant that was made is
    // on the screen with its reason.
    await expect(page.getByText(REASON)).toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// PR22-D6: THE CANCELLED FORM OF THE GRANT OF THE GIT WRITES NOTHING.
//
// WHAT IS PROVED HERE
//   The Cancel of the form of the grant of the GIT throws the form away -
//   NOTHING is written.  The paint of the Cancel asks the server for the load
//   and for its legs again and THOSE answers are HELD in this test: the paint
//   cannot land and the cancelled form is STILL on the screen, with its
//   values and with its Save.
//
//   The Save of that form must write NOTHING: the form was thrown away, so
//   there is no grant to give, and the reader must be told exactly "No change
//   was saved.".
//
//   THE RED OF THIS TEST ON THE PRODUCT CODE OF MAIN
//     The Save of the cancelled form POSTs the grant: a grant of the GIT is
//     stored even though the reader threw the form away, and the test fails
//     on the assertion about the write.
//
//   THE GUARD OF THE FIX
//     The guard of the fix asks whether the form of the grant is still open
//     before the write goes out.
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

test.describe('PR22-D6: the CANCELLED form of the grant of the GIT writes NOTHING', () => {
  test('PR22-D6: the CANCELLED form of the grant sends NO write when Save is pressed again', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_UI3.id}`);

    // THE REFUSAL OF THE GIT IS WHAT OPENS THE WAY TO THE GRANT.
    await refuseDelivery(page, state);

    await grantButton(page).first().click();

    const form = page.locator(FORM.override);

    await expect(form).toBeVisible();

    // THE FORM IS FILLED WITH GOOD VALUES - a refusal of the leg, of the
    // truck, of the value, of the day or of the reason may never hide the
    // defect that is proved here.
    await form.locator('select[name="leg_id"]').selectOption(LEG_UI3_ONE.id);
    await form.locator('[name="reason"]').fill(REASON);
    await form.locator('select[name="granted_vehicle_id"]').selectOption(VEHICLE_UI3_ONE.id);
    await form.locator('input[name="granted_value_zar"]').fill('750000.00');
    await form.locator('input[name="granted_delivery_date"]').fill('2030-01-01');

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
        'the cancelled form of the grant is NOT on the screen any more - the window of the stale save does not exist',
      ).toBeVisible();

      // THE FORM CARRIES THE REFUSAL THAT BROUGHT THE READER HERE - the
      // refusal of the GIT is shown in the form of the grant and it is not a
      // message of the grant itself.
      await expect(form.locator('[role="alert"]')).toHaveCount(1);
      await expect(form.locator('[role="alert"]')).toHaveText(GIT_COVER);

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'git_overrides');

      await form.getByRole('button', { name: /^save$/i }).click();

      expect(
        await wrote,
        'the CANCELLED form of the grant sent a write of the grants',
      ).toBe(false);

      // NOTHING WAS WRITTEN - no INSERT and no PATCH of the grants.
      expect(
        insertCallsOf(state, 'git_overrides'),
        'the CANCELLED form of the grant wrote to the database',
      ).toEqual([]);
      expect(
        patchCallsOf(state, 'git_overrides'),
        'the CANCELLED form of the grant wrote to the database',
      ).toEqual([]);

      // NO GRANT IS STORED - the history of the fake carries the grant of the
      // fixture and nothing else.
      expect(state.overrides).toHaveLength(1);
      expect(state.overrides[0].id).toBe(OVERRIDE_UI3.id);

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
});
