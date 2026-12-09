import { expect, test, type Page } from '@playwright/test';
import { clearStoredDateWithKeyboard } from './support/redraw';

// ---------------------------------------------------------------------------
// THE CARRY-OVER OF UI-4b - THE MOCKED TESTS.
//
// WHAT IS PROVED HERE
//   * the refusal of the GIT belongs to the edit of a closed LEG and to the
//     grant that it opens (C2);
//   * the refusal that was HELD does not outlive the form that brought it -
//     not when the reader cancels it, not when the server saves it and not
//     when the edit of ANOTHER closed leg takes its place (C3);
//   * the date of a closed LEG that is not a date is not a NULL (C4);
//   * the fake of the database reads the ids of a list the way PostgreSQL
//     reads them (C5).
//
// THE RED OF THIS FILE - THEY FAIL AT THE HEAD OF THE BRANCH
//   C2  the refusal of the GIT of a closed LEG is DROPPED when the grant
//       opens: the grant shows no refusal, and the cancel of the grant gives
//       the leg form back with NO refusal and with NO way to the grant.
//
//   C3  the refusal that was HELD outlives its origin: the cancel of the
//       grant after the form that brought it was closed paints a 'Grant GIT
//       override' button with NO form, and the same happens after a closed
//       load was saved.
//
//   C4  the delivery date of a closed LEG has no flag of a bad input: a date
//       that is not a date goes out as NULL and the server answers a
//       misleading refusal of the GIT.
//
// THE GREEN OF THIS FILE - AND THE MUTANTS THAT THEY KILL
//   C7  M10: the answer of the save of a closed LOAD that comes late paints
//       NOTHING on the load that the reader came back to;
//       M12: the same for the save of a closed LEG.
//   C8  M17: the refusal that was held does not survive the reader that left
//       the load - and it does not survive another MANAGEMENT user either.
//
// THE BARRIER OF THE PAINT
//   The counters of the fake count the reads that were ANSWERED and not the
//   reads that were asked for, and the helpers of support/paint.ts wait for
//   the PAINT that the answer caused: a test that looks at the screen after
//   the barrier looks at the screen of that answer and not at the screen that
//   was there before it.
//
// THE PAGE IS NOT RELOADED
//   Every step of every test here is a CLICK of the interface or a CLICK of
//   the browser - and NOT a reload of the page: the state of the interface
//   belongs to the page, and a reload would hide the leaks that the specs are
//   about.
//
// The Supabase of this test is a FAKE - there is no user, no password and no
// secret in this file.
// ---------------------------------------------------------------------------

import {
  USER_EMAIL_TWO,
  USER_ID_TWO,
  freshState,
  holdWrites,
  insertCallsOf,
  installMock,
  patchCallsOf,
  type MockState,
} from './support/supabase-mock';
import {
  FORM,
  GIT_COVER,
  LEG_UI3_CLOSED,
  LEG_UI3_ONE,
  LEG_UI3_TWO,
  LOAD_UI3,
  LOAD_UI3_CLOSED,
  closedLegEditButton,
  closedLoadEditButton,
  grantButton,
  openLoad,
  signIn,
  withUi3Rows,
  withUi3SecondClosedLeg,
} from './support/ui3';
import { listenForSessions, otherTabSignsIn, waitForTheSessionOf } from './support/sessions';
import { switchTab } from './support/redraw';
import { waitForThePaint, waitForTheQuiet } from './support/paint';

/** The reason that the reader of the tests types. */
const REASON = 'E2E ui4b the customer confirmed it';

/** The words of the refusal of a reason that is too short. */
const REASON_REFUSAL = 'The reason needs ten visible characters and a letter or a digit.';

/**
 * The words of the refusal of a date of a closed LEG that is not a date.
 *
 *   The day of a leg is a DAY and not a moment: the words of the refusal are
 *   the words of a day.
 */
const DAY_REFUSAL = 'Enter the date in full, or clear the field.';

/** The loading address that the reader of the tests types. */
const THE_ADDRESS = 'E2E ui4b the loading address of the day';

/**
 * The wait of a SOFT assertion.
 *
 *   A soft assertion does not stop the test and it waits for the thing that
 *   it names - and a red test waits for a thing that is NOT there.  The wait
 *   of a soft assertion is short on purpose: three of them in one test would
 *   take the whole timeout of the test with them, and a red test must fail
 *   with its words and not with a timeout.
 */
const SOFT = { timeout: 3_000 };

// The tests of the carry-over are quick - the fake of the database answers at
// once and the screen of the interface is small.  The timeout is short so that
// a test that waits for a thing that is not there fails fast.
test.setTimeout(60_000);

// ---------------------------------------------------------------------------
// THE HELPERS OF THIS FILE.
// ---------------------------------------------------------------------------

/**
 * The form of the edit of the closed load that is on the screen.
 *
 * @param page the page of the browser
 */
function theFormOfTheLoad(page: Page) {
  return page.locator(FORM.lockedLoad);
}

/**
 * The form of the edit of the closed leg that is on the screen.
 *
 * @param page the page of the browser
 */
function theFormOfTheLeg(page: Page) {
  return page.locator(FORM.lockedLeg);
}

/**
 * The form of the grant that is on the screen.
 *
 * @param page the page of the browser
 */
function theFormOfTheGrant(page: Page) {
  return page.locator(FORM.override);
}

/**
 * The reason of the edit of a closed row.
 *
 * @param page the page of the browser
 */
function theReasonOfTheEdit(page: Page) {
  return page.getByLabel('Reason of the edit', { exact: true });
}

/**
 * The words of the alerts that are on the screen.
 *
 * @param page the page of the browser
 * @returns the words of every alert
 */
async function theAlerts(page: Page): Promise<string[]> {
  return page.getByRole('alert').allTextContents();
}

/**
 * Goes back to the list of the loads - a CLICK and NOT a reload.
 *
 * @param page the page of the browser
 */
async function backToTheLoads(page: Page): Promise<void> {
  await page.getByRole('button', { name: /back to the loads/i }).click();

  await expect(page).toHaveURL(/\/loads$/);
}

/**
 * Opens the edit of the closed leg of the tests and makes the server refuse
 * the save of it.
 *
 *   The refusal of the GIT is the refusal of the SERVER and it is shown with
 *   the words of the database - and the way to the grant comes with it.
 *
 * @param page  the page of the browser
 * @param state the state of the fake
 */
async function refuseTheEditOfTheClosedLeg(page: Page, state: MockState): Promise<void> {
  await closedLegEditButton(page, 1).click();

  await expect(theFormOfTheLeg(page)).toHaveCount(1);

  // THE ADDRESS THAT THE READER CHANGES - and the reason of the edit.
  await theFormOfTheLeg(page).getByLabel('Loading address', { exact: true }).fill(THE_ADDRESS);
  await theReasonOfTheEdit(page).fill(REASON);

  // THE SERVER REFUSES - with the words of the database.
  state.patchRefusal = GIT_COVER;

  await theFormOfTheLeg(page).getByRole('button', { name: /^save$/i }).click();

  // THE REFUSAL IS ON THE SCREEN - and the way to the grant is there.
  await expect(theFormOfTheLeg(page).getByRole('alert')).toHaveText(GIT_COVER);
  await expect(grantButton(page)).toHaveCount(1);
}

/**
 * Opens the edit of the closed load of the tests and makes the server refuse
 * the save of it.
 *
 * @param page  the page of the browser
 * @param state the state of the fake
 */
async function refuseTheEditOfTheClosedLoad(page: Page, state: MockState): Promise<void> {
  await closedLoadEditButton(page).click();

  await expect(theFormOfTheLoad(page)).toHaveCount(1);

  // THE VALUE THAT PROVOKES THE REFUSAL OF THE GIT.
  await page.getByLabel('Load value (ZAR)', { exact: true }).fill('900000.00');
  await theReasonOfTheEdit(page).fill(REASON);

  // THE SERVER REFUSES - with the words of the database.
  state.patchRefusal = GIT_COVER;

  await theFormOfTheLoad(page).getByRole('button', { name: /^save$/i }).click();

  // THE REFUSAL IS ON THE SCREEN - and the way to the grant is there.
  await expect(theFormOfTheLoad(page).getByRole('alert')).toHaveText(GIT_COVER);
  await expect(grantButton(page)).toHaveCount(1);
}

/**
 * Fills the grant of the GIT with the leg of the tests and with everything
 * that the grant needs - except the reason, when the test wants the refusal
 * of the reason.
 *
 * @param page  the page of the browser
 * @param reason the reason of the grant - null when the grant has none
 */
async function fillTheGrant(page: Page, reason: string | null): Promise<void> {
  await theFormOfTheGrant(page).getByLabel('Leg', { exact: true }).selectOption(LEG_UI3_CLOSED.id);
  await theFormOfTheGrant(page).getByLabel('Value of the grant (ZAR)').fill('900000.00');
  await theFormOfTheGrant(page).getByLabel('Delivery date', { exact: true }).fill('2030-02-03');

  if (reason !== null) await theFormOfTheGrant(page).getByLabel('Reason of the grant').fill(reason);
}

/**
 * The answer of a write that was held - the wait is for the ANSWER and not for
 * the write: the number of the writes is the same before the answer and after
 * it.
 *
 * @param page  the page of the browser
 * @param table the table that was written
 * @returns the answer
 */
function theAnswerOfTheWrite(page: Page, table: string) {
  return page.waitForResponse(
    (response) =>
      response.url().includes(`/rest/v1/${table}`) && response.request().method() === 'PATCH',
  );
}

// ---------------------------------------------------------------------------
// C2 - THE REFUSAL OF THE GIT BELONGS TO THE LEG AND TO THE GRANT.
// ---------------------------------------------------------------------------

test.describe('the refusal of the GIT and the edit of a closed LEG', () => {
  test('C2: the grant of a closed leg carries the refusal of that leg', async ({ context, page }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3_CLOSED);

    await refuseTheEditOfTheClosedLeg(page, state);

    // THE READER OPENS THE GRANT.
    await grantButton(page).click();

    await expect(theFormOfTheGrant(page)).toHaveCount(1);

    // THE GRANT SHOWS THE REFUSAL THAT BROUGHT THE READER HERE - the refusal
    // of the LEG and not the refusal of another row.
    await expect
      .soft(theFormOfTheGrant(page).getByRole('alert'), 'the grant does NOT show the refusal of the leg')
      .toHaveText(GIT_COVER, SOFT);

    // (a) THE CANCEL OF THE GRANT - the edit of the closed leg is still open
    //     with its values and with its reason, and the refusal is there too.
    await theFormOfTheGrant(page).getByRole('button', { name: /^cancel$/i }).click();

    await expect(theFormOfTheLeg(page)).toHaveCount(1);
    await expect(theFormOfTheLeg(page).getByLabel('Loading address', { exact: true })).toHaveValue(
      THE_ADDRESS,
    );
    await expect(theReasonOfTheEdit(page)).toHaveValue(REASON);

    await expect
      .soft(
        theFormOfTheLeg(page).getByRole('alert'),
        'the refusal of the leg is NOT back after the cancel of the grant',
      )
      .toHaveText(GIT_COVER, SOFT);

    await expect
      .soft(grantButton(page), 'the way to the grant is NOT back after the cancel of the grant')
      .toHaveCount(1, SOFT);
  });

  test('C2: the grant of a closed leg without a reason gives the refusal of the leg back', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3_CLOSED);

    await refuseTheEditOfTheClosedLeg(page, state);

    // THE READER OPENS THE GRANT.
    await grantButton(page).click();

    await expect(theFormOfTheGrant(page)).toHaveCount(1);

    // (b) THE GRANT WITHOUT A REASON - the refusal of the grant is in the
    //     grant, and the refusal of the leg is back when the reader cancels
    //     the grant.
    await fillTheGrant(page, null);

    await theFormOfTheGrant(page).getByRole('button', { name: /^save$/i }).click();

    // THE REFUSAL OF THE GRANT IS IN THE GRANT.
    //   The words of the refusal of the reason - and NOT the alert of the
    //   refusal that was HELD: that one is already on the screen before the
    //   save.
    await expect(theFormOfTheGrant(page).getByText(REASON_REFUSAL)).toBeVisible();

    await theFormOfTheGrant(page).getByRole('button', { name: /^cancel$/i }).click();

    // THE EDIT OF THE CLOSED LEG IS OPEN WITH ITS DRAFT.
    await expect(theFormOfTheLeg(page)).toHaveCount(1);
    await expect(theFormOfTheLeg(page).getByLabel('Loading address', { exact: true })).toHaveValue(
      THE_ADDRESS,
    );
    await expect(theReasonOfTheEdit(page)).toHaveValue(REASON);

    await expect
      .soft(
        theFormOfTheLeg(page).getByRole('alert'),
        'the refusal of the leg is NOT back after the grant',
      )
      .toHaveText(GIT_COVER, SOFT);

    await expect
      .soft(grantButton(page), 'the way to the grant is NOT back after the grant')
      .toHaveCount(1, SOFT);
  });

  test('C2: a valid grant of a closed leg keeps the draft and the refusal of the leg', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3_CLOSED);

    await refuseTheEditOfTheClosedLeg(page, state);

    // THE READER OPENS THE GRANT.
    await grantButton(page).click();

    await expect(theFormOfTheGrant(page)).toHaveCount(1);

    // (c) THE GRANT WITH A REASON - the grant is saved, the form of the grant
    //     closes, the edit of the closed leg is open with its draft and with
    //     its refusal, and NOTHING was written twice.
    await fillTheGrant(page, REASON);

    await theFormOfTheGrant(page).getByRole('button', { name: /^save$/i }).click();

    // THE GRANT IS SAVED - the form of the grant is closed.
    await expect(theFormOfTheGrant(page)).toHaveCount(0);

    // THE EDIT OF THE CLOSED LEG IS OPEN WITH ITS DRAFT.
    await expect(theFormOfTheLeg(page)).toHaveCount(1);
    await expect(theFormOfTheLeg(page).getByLabel('Loading address', { exact: true })).toHaveValue(
      THE_ADDRESS,
    );
    await expect(theReasonOfTheEdit(page)).toHaveValue(REASON);

    // AND THE REFUSAL IS STILL SHOWN - the refusal of the leg is still the
    // refusal of the reader.
    await expect
      .soft(
        theFormOfTheLeg(page).getByRole('alert'),
        'the refusal of the leg is NOT there after the grant',
      )
      .toHaveText(GIT_COVER, SOFT);

    // NOTHING WAS RETRIED - the write of the leg happened ONCE and the grant
    // was written ONCE.
    //
    // THE BARRIER OF THE NOTHING - a retry that is on its way has the time to
    // arrive before the log of the fake is read.
    await page.waitForTimeout(500);

    expect(patchCallsOf(state, 'legs')).toHaveLength(1);
    expect(insertCallsOf(state, 'git_overrides')).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// C3 - THE REFUSAL THAT WAS HELD DOES NOT OUTLIVE ITS ORIGIN.
// ---------------------------------------------------------------------------

test.describe('the refusal that was HELD and the form that brought it', () => {
  test('C3: the refusal of a closed load does not outlive the edit that brought it', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3_CLOSED);

    await refuseTheEditOfTheClosedLoad(page, state);

    // THE READER OPENS THE GRANT - the refusal is HELD while the grant is
    // open.
    await grantButton(page).click();

    await expect(theFormOfTheGrant(page)).toHaveCount(1);

    // THE CANCEL OF THE EDIT OF THE CLOSED LOAD - the edit is closed under
    // the grant of the reader.
    await theFormOfTheLoad(page).getByRole('button', { name: /^cancel$/i }).click();

    await expect(theFormOfTheLoad(page)).toHaveCount(0);

    // THE CANCEL OF THE GRANT - and the refusal that was held is GONE with
    // the edit that brought it.
    await theFormOfTheGrant(page).getByRole('button', { name: /^cancel$/i }).click();

    await expect
      .soft(grantButton(page), 'the way to the grant stayed after its origin was closed')
      .toHaveCount(0, SOFT);

    expect
      .soft(await theAlerts(page), 'a refusal stayed after its origin was closed')
      .not.toContain(GIT_COVER);

    await expect(theFormOfTheGrant(page)).toHaveCount(0);
  });

  test('C3: the refusal of a closed leg does not outlive the edit that brought it', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3_CLOSED);

    await refuseTheEditOfTheClosedLeg(page, state);

    // THE READER OPENS THE GRANT - the refusal is HELD while the grant is
    // open.
    await grantButton(page).click();

    await expect(theFormOfTheGrant(page)).toHaveCount(1);

    // THE CANCEL OF THE EDIT OF THE CLOSED LEG - the edit is closed under
    // the grant of the reader.
    await theFormOfTheLeg(page).getByRole('button', { name: /^cancel$/i }).click();

    await expect(theFormOfTheLeg(page)).toHaveCount(0);

    // THE CANCEL OF THE GRANT - and the refusal that was held is GONE with
    // the edit that brought it.
    await theFormOfTheGrant(page).getByRole('button', { name: /^cancel$/i }).click();

    await expect
      .soft(grantButton(page), 'the way to the grant stayed after its origin was closed')
      .toHaveCount(0, SOFT);

    expect
      .soft(await theAlerts(page), 'a refusal stayed after its origin was closed')
      .not.toContain(GIT_COVER);

    await expect(theFormOfTheGrant(page)).toHaveCount(0);
  });

  test('S3 (C3): the refusal that was held does not outlive the edit of ANOTHER closed leg', async ({
    context,
    page,
  }) => {
    const state = withUi3SecondClosedLeg(withUi3Rows(freshState()));

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3_CLOSED);

    await refuseTheEditOfTheClosedLeg(page, state);

    // THE READER OPENS THE GRANT - the refusal is HELD while the grant is
    // open.
    await grantButton(page).click();

    await expect(theFormOfTheGrant(page)).toHaveCount(1);

    // THE READER OPENS THE EDIT OF ANOTHER CLOSED LEG - the edit that brought
    // the refusal is closed and the grant still HOLDS the refusal.
    await closedLegEditButton(page, 2).click();

    await expect(theFormOfTheLeg(page)).toHaveCount(1);

    // THE BARRIER OF THE PAINT - the form of the SECOND leg is the form that
    // is open: the click of the edit reads the trucks of the leg before it
    // paints, and the form of the first leg is on the screen until then.
    const secondLeg = page
      .locator('section.leg-block')
      .filter({ has: page.getByRole('heading', { name: 'Leg 2', exact: true }) });

    await expect(secondLeg.locator(FORM.lockedLeg)).toHaveCount(1);

    // S3 - THE REFUSAL OF THE FIRST CLOSED LEG IS NOT THE REFUSAL OF THE
    // SECOND ONE: the grant that is still open shows NOTHING of it while the
    // reader edits another closed leg.
    expect(
      await theFormOfTheGrant(page).getByRole('alert').allTextContents(),
      'the open grant shows the refusal of another closed leg',
    ).not.toContain(GIT_COVER);

    // THE CANCEL OF THE GRANT - and the refusal that was held is GONE with
    // the edit that brought it.
    await theFormOfTheGrant(page).getByRole('button', { name: /^cancel$/i }).click();

    await expect(theFormOfTheGrant(page)).toHaveCount(0);

    await expect
      .soft(grantButton(page), 'the way to the grant stayed after its origin was closed')
      .toHaveCount(0, SOFT);

    expect
      .soft(await theAlerts(page), 'a refusal stayed after its origin was closed')
      .not.toContain(GIT_COVER);
  });

  test('C3: a saved closed load leaves NO way to the grant behind', async ({ context, page }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3_CLOSED);

    await refuseTheEditOfTheClosedLoad(page, state);

    // THE READER OPENS THE GRANT - the refusal is HELD while the grant is
    // open.
    await grantButton(page).click();

    await expect(theFormOfTheGrant(page)).toHaveCount(1);

    // THE SERVER DOES NOT REFUSE ANY MORE - the edit of the closed load goes
    // out and it is saved.
    state.patchRefusal = null;

    await theFormOfTheLoad(page).getByRole('button', { name: /^save$/i }).click();

    // THE EDIT WAS SAVED - the form of the edit is closed.
    await expect(theFormOfTheLoad(page)).toHaveCount(0);

    // AND NO STALE WAY TO THE GRANT IS LEFT - the refusal that was held died
    // with the edit that brought it.
    await expect
      .soft(grantButton(page), 'the way to the grant stayed after the edit was saved')
      .toHaveCount(0, SOFT);

    expect.soft(await theAlerts(page), 'a refusal stayed after the edit was saved').not.toContain(
      GIT_COVER,
    );
  });
});

// ---------------------------------------------------------------------------
// C4 - THE DATE OF A CLOSED LEG THAT IS NOT A DATE.
// ---------------------------------------------------------------------------

test.describe('the edit of a closed LEG and the date that is not a date', () => {
  test('C4: a PARTIAL date of a closed leg is refused in front of the reader and NOTHING goes out', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3_CLOSED);

    // THE FORM OF THE EDIT OF THE CLOSED LEG.
    await closedLegEditButton(page, 1).click();

    await expect(theFormOfTheLeg(page)).toHaveCount(1);

    // THE PARTIAL DATE - WITH THE REAL KEYBOARD.
    //   fill() never creates a bad input: it writes a whole value into the
    //   control, and a whole value is never a bad input.  The reader types
    //   with the keyboard and the control says itself that the date is not a
    //   date: the value of the control is nothing at all and the control is
    //   in the state of a bad input.
    const day = theFormOfTheLeg(page).getByLabel('Delivery date', { exact: true });

    await day.click();
    await page.keyboard.press('Control+a');

    // THE FIRST PART OF THE DATE - the reader types in the first part of the
    // control, and the first part of a date is never a zero.
    for (let part = 0; part < 3; part += 1) await page.keyboard.press('ArrowLeft');

    await page.keyboard.type('0');

    // THE CONTROL IS IN THE STATE OF A BAD INPUT - the reader typed a date
    // that is not a date.
    expect(
      await day.evaluate((element) => (element as HTMLInputElement).validity.badInput),
      'the typing of the reader is a date that is not a date',
    ).toBe(true);

    // THE SAME READER PAINTS THE PAGE AGAIN - the tab goes away and comes
    // back.  It is the paint of the SAME reader and of the SAME page: the
    // form belongs to him.
    //
    // THE BARRIER - the test looks at the form only when the paint of the
    // answer of the server is over.
    const readsBefore = state.loadReads;

    await waitForThePaint(page, theFormOfTheLeg(page), async () => {
      await switchTab(page);

      await expect.poll(() => state.loadReads).toBeGreaterThan(readsBefore);
    });

    // THE REASON - a fresh reason of the edit.
    await theReasonOfTheEdit(page).fill(REASON);

    await theFormOfTheLeg(page).getByRole('button', { name: /^save$/i }).click();

    // NOTHING GOES OUT - a date that is not a date is not a NULL.
    //
    // THE BARRIER OF THE NOTHING - a write that is on its way has the time to
    // arrive before the log of the fake is read.
    await page.waitForTimeout(500);

    expect(patchCallsOf(state, 'legs'), 'the date that is not a date went out').toHaveLength(0);

    // THE FORM IS STILL OPEN - with the reason that was typed.
    await expect(theFormOfTheLeg(page)).toHaveCount(1);
    await expect(theReasonOfTheEdit(page)).toHaveValue(REASON);

    // AND THE READER IS TOLD WHY - with these words and no other.
    expect(await theAlerts(page)).toEqual([DAY_REFUSAL]);
  });

  test('a DELIBERATE clear of the date of a closed leg sends NULL for that field', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3_CLOSED);

    await closedLegEditButton(page, 1).click();

    await expect(theFormOfTheLeg(page)).toHaveCount(1);

    // THE READER CLEARS THE DATE ON PURPOSE - with the KEYBOARD of the
    // reader: a date of a row may only be lost when the reader himself
    // clears it.
    await clearStoredDateWithKeyboard(
      page,
      theFormOfTheLeg(page).getByLabel('Delivery date', { exact: true }),
    );

    await theReasonOfTheEdit(page).fill(REASON);

    await theFormOfTheLeg(page).getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'legs').length).toBe(1);

    const body = patchCallsOf(state, 'legs')[0].body as Record<string, unknown>;

    // A CLEARED DATE IS A NULL - and not a refusal: the reader said so.
    expect(body.delivery_date).toBeNull();
  });

  test('a COMPLETE date of a closed leg is sent as the day that was typed', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3_CLOSED);

    await closedLegEditButton(page, 1).click();

    await expect(theFormOfTheLeg(page)).toHaveCount(1);

    await theFormOfTheLeg(page).getByLabel('Delivery date', { exact: true }).fill('2030-02-03');

    await theReasonOfTheEdit(page).fill(REASON);

    await theFormOfTheLeg(page).getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'legs').length).toBe(1);

    const body = patchCallsOf(state, 'legs')[0].body as Record<string, unknown>;

    // THE DAY THAT WAS TYPED - and not the day that was there.
    expect(body.delivery_date).toBe('2030-02-03');
  });

  test('a date of a closed leg that was NOT touched is not in the body after the redraw', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3_CLOSED);

    await closedLegEditButton(page, 1).click();

    await expect(theFormOfTheLeg(page)).toHaveCount(1);

    // THE READER TOUCHES ANOTHER FIELD - the loading address.
    await theFormOfTheLeg(page).getByLabel('Loading address', { exact: true }).fill(THE_ADDRESS);

    // THE SAME READER PAINTS THE PAGE AGAIN.
    const readsBefore = state.loadReads;

    await waitForThePaint(page, theFormOfTheLeg(page), async () => {
      await switchTab(page);

      await expect.poll(() => state.loadReads).toBeGreaterThan(readsBefore);
    });

    await theReasonOfTheEdit(page).fill(REASON);

    await theFormOfTheLeg(page).getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'legs').length).toBe(1);

    const body = patchCallsOf(state, 'legs')[0].body as Record<string, unknown>;

    // THE FIELD THAT WAS TOUCHED GOES OUT.
    expect(body.loading_address).toBe(THE_ADDRESS);

    // AND THE DATE THAT WAS NOT TOUCHED DOES NOT - the edit of another field
    // may never revert what another session saved in the meantime.
    expect(Object.hasOwn(body, 'delivery_date')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// C5 - THE FAKE READS THE IDS OF A LIST THE WAY POSTGRES READS THEM.
// ---------------------------------------------------------------------------

test.describe('the fake of the database and the list of the ids', () => {
  test('C5: the registrations of BOTH trucks of a two-leg load are read', async ({ context, page }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    // THE DEEP LINK - the id of the load in UPPER CASE.  The id carries
    // letters and the case of the letters of an id is a thing that only an id
    // with letters in it may show.
    await page.goto(`/loads/${LOAD_UI3.id.toUpperCase()}`);

    await expect(page.getByRole('heading', { name: 'The load', level: 1 })).toBeVisible();

    // THE TRUCKS OF THE LEGS - the query of the registrations is a LIST of
    // the ids of the trucks and EVERY id of that list is a truck of the list.
    const rowOfTheLeg = (legId: string) => page.locator(`tr[data-leg-id="${legId}"]`);

    await expect(rowOfTheLeg(LEG_UI3_ONE.id).getByText('E2E-UI3-01')).toBeVisible();
    await expect(rowOfTheLeg(LEG_UI3_TWO.id).getByText('E2E-UI3-02')).toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// C7 - THE ANSWER THAT COMES LATE (M10, M12).
// ---------------------------------------------------------------------------

test.describe('the answer that comes late and the load that the reader came back to', () => {
  test('C7: the refusal of a closed load that comes late paints NOTHING (M10)', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3_CLOSED);

    await closedLoadEditButton(page).click();

    await expect(theFormOfTheLoad(page)).toHaveCount(1);

    await page.getByLabel('Load value (ZAR)', { exact: true }).fill('900000.00');
    await theReasonOfTheEdit(page).fill(REASON);

    // THE SERVER REFUSES - and the answer is LATE.
    state.patchRefusal = GIT_COVER;

    const release = holdWrites(state);

    await theFormOfTheLoad(page).getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(1);

    // THE READER LEAVES - and comes back to the VERY SAME load.
    await backToTheLoads(page);
    await openLoad(page, LOAD_UI3_CLOSED);

    // THE ANSWER OF THE SERVER LANDS NOW.
    //   The wait is for the ANSWER and not for the write: the number of the
    //   writes is the same before the answer and after it.
    const answered = theAnswerOfTheWrite(page, 'loads');

    await waitForTheQuiet(page, () => state.loadReads, async () => {
      release();

      await answered;
    });

    // NOTHING OF THE REFUSAL IS ON THE PAGE - no way to the grant, no alert
    // and no form: the refusal belongs to the page that asked for it.
    await expect(grantButton(page)).toHaveCount(0);
    expect(await theAlerts(page)).not.toContain(GIT_COVER);
    await expect(theFormOfTheLoad(page)).toHaveCount(0);
  });

  test('C7: the refusal of a closed leg that comes late paints NOTHING (M12)', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3_CLOSED);

    await closedLegEditButton(page, 1).click();

    await expect(theFormOfTheLeg(page)).toHaveCount(1);

    await theFormOfTheLeg(page).getByLabel('Loading address', { exact: true }).fill(THE_ADDRESS);
    await theReasonOfTheEdit(page).fill(REASON);

    // THE SERVER REFUSES - and the answer is LATE.
    state.patchRefusal = GIT_COVER;

    const release = holdWrites(state);

    await theFormOfTheLeg(page).getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'legs').length).toBe(1);

    // THE READER LEAVES - and comes back to the VERY SAME load.
    await backToTheLoads(page);
    await openLoad(page, LOAD_UI3_CLOSED);

    // THE ANSWER OF THE SERVER LANDS NOW.
    const answered = theAnswerOfTheWrite(page, 'legs');

    await waitForTheQuiet(page, () => state.loadReads, async () => {
      release();

      await answered;
    });

    // NOTHING OF THE REFUSAL IS ON THE PAGE - no way to the grant, no alert
    // and no form: the refusal belongs to the page that asked for it.
    await expect(grantButton(page)).toHaveCount(0);
    expect(await theAlerts(page)).not.toContain(GIT_COVER);
    await expect(theFormOfTheLeg(page)).toHaveCount(0);
  });
});

// ---------------------------------------------------------------------------
// C8 - THE REFUSAL THAT WAS HELD AND THE READER THAT WENT AWAY (M17).
// ---------------------------------------------------------------------------

test.describe('the refusal that was HELD and the reader that went away', () => {
  test('C8: the refusal that was held does not survive the reader that left the load', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3_CLOSED);

    await refuseTheEditOfTheClosedLoad(page, state);

    // THE READER OPENS THE GRANT - the refusal is HELD while the grant is
    // open.
    await grantButton(page).click();

    await expect(theFormOfTheGrant(page)).toHaveCount(1);
    await expect(theFormOfTheGrant(page).getByRole('alert')).toHaveText(GIT_COVER);

    // THE READER LEAVES - and comes back to the VERY SAME load.
    await backToTheLoads(page);
    await openLoad(page, LOAD_UI3_CLOSED);

    // NOTHING OF THE REFUSAL THAT WAS HELD IS ON THE PAGE.
    await expect(grantButton(page)).toHaveCount(0);
    expect(await theAlerts(page)).not.toContain(GIT_COVER);
    await expect(theFormOfTheGrant(page)).toHaveCount(0);

    // AND THE EDIT THAT THE READER OPENS NOW SHOWS NO OLD REFUSAL.
    await closedLoadEditButton(page).click();

    await expect(theFormOfTheLoad(page)).toHaveCount(1);
    expect(await theAlerts(page)).not.toContain(GIT_COVER);
  });

  test('C8: the refusal that was held does not survive ANOTHER MANAGEMENT user', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3_CLOSED);

    await refuseTheEditOfTheClosedLoad(page, state);

    // THE READER OPENS THE GRANT - the refusal is HELD while the grant is
    // open.
    await grantButton(page).click();

    await expect(theFormOfTheGrant(page)).toHaveCount(1);
    await expect(theFormOfTheGrant(page).getByRole('alert')).toHaveText(GIT_COVER);

    // ANOTHER MANAGEMENT USER - the second tab of the same browser signs in
    // and the reader of the screen is not the reader that was here.
    await listenForSessions(page);
    await otherTabSignsIn(context, page, USER_ID_TWO, USER_EMAIL_TWO);
    await waitForTheSessionOf(page, USER_ID_TWO);

    // THE PAGE IS STILL THE DETAIL OF THE LOAD.
    await expect(page.getByRole('heading', { name: 'The load', level: 1 })).toBeVisible();

    // NOTHING OF THE REFUSAL THAT WAS HELD IS ON THE PAGE.
    await expect(grantButton(page)).toHaveCount(0);
    expect(await theAlerts(page)).not.toContain(GIT_COVER);
    await expect(theFormOfTheGrant(page)).toHaveCount(0);
  });
});
