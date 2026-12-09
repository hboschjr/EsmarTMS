import { expect, test, type Page } from '@playwright/test';
import { clearStoredDateWithKeyboard } from './support/redraw';

// ---------------------------------------------------------------------------
// THE ROUND A OF UI-4 - THE MOCKED TESTS.
//
// WHAT IS PROVED HERE
//   * the forms of UI-3 keep the work of the reader: the date that is not a
//     date, the grant that was typed and the refusal of the GIT;
//   * the answers that come late paint NOTHING on the page that the reader
//     came back to.
//
// THE FOUR RED OF THIS ROUND
//   R1  the edit of a closed load: a PARTIAL date is not a NULL.  The reader
//       types a date that is not a date, the page is painted again for the
//       SAME reader, the reader gives a reason and saves: the date that is
//       not a date goes out as NULL and the moment of the loadcon is LOST.
//       The date that is not a date must be refused in front of the reader.
//
//   R2  the grant of the GIT: the work of the reader is thrown away by the
//       paint of the SAME reader.  The reader chooses the leg, types the
//       value, the day and the reason, the page is painted again for the SAME
//       reader - and the form is EMPTY again.
//
//   R3  the refusal of the GIT: the refusal belongs to the edit of the closed
//       load AND to the grant that it opens.  The reader opens the grant and
//       the refusal is GONE - and it does not come back when the reader
//       cancels the grant.
//
//   R4  the answer that comes late: the reader leaves the load and comes back
//       to the VERY SAME load, the answer of the server lands - and the form
//       of the grant (or of the edit of the closed leg) is painted on that
//       load.  The form belongs to the page that opened it.
//
// THE GREEN OF THIS ROUND
//   G1  the catch path of the opener of the grant paints nothing;
//   G2  a write that is on its way owns the form: a second submit writes
//       NOTHING;
//   G4  the fake compares the ids of its rows without the case of their
//       letters, exactly like the column uuid of PostgreSQL does.
//
// THE FAKE IS LIKE POSTGRES
//   The column uuid of PostgreSQL compares the ids without the case of their
//   letters, and the fake of this file does the same: the deep link of the
//   test of the case of the letters finds the rows that it is the link of.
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
  DRIVER_ONE,
  TRANSPORTER_ONE,
  USER_ID,
  freshState,
  holdTable,
  holdWrites,
  insertCallsOf,
  installMock,
  patchCallsOf,
  type MockFinancial,
  type MockLeg,
  type MockLoad,
  type MockMilestone,
  type MockOverride,
  type MockVehicle,
} from './support/supabase-mock';
import {
  FORM,
  GIT_COVER,
  LEG_UI3_CLOSED,
  LEG_UI3_TWO,
  LOAD_UI3,
  LOAD_UI3_CLOSED,
  VEHICLE_UI3_TWO,
  closedLegEditButton,
  closedLoadEditButton,
  grantButton,
  openLoad,
  refuseDelivery,
  signIn,
  withUi3Rows,
} from './support/ui3';
import { switchTab } from './support/redraw';
import { waitForThePaint, waitForTheQuiet } from './support/paint';

/** The reason that the reader of the tests types. */
const REASON = 'E2E ui4a the customer confirmed it';

/** The words of the refusal of a date that is not a date. */
const DATE_REFUSAL = 'Enter the date and time in full, or clear the field.';

/**
 * The words of the error that comes late - the words that the interface gives
 * to an answer that is not an answer.
 *
 * The client of the database gives the words of a refusal of the server back
 * to the reader, but the words of a BROKEN answer are the words of the
 * interface itself: 'The database could not be reached.'
 */
const THE_LATE_ERROR = 'The database could not be reached.';

// The tests of UI-4A are quick - the fake of the database answers at once and
// the screen of the interface is small.  The timeout is short so that a test
// that waits for a thing that is not there fails fast.
test.setTimeout(60_000);

// ---------------------------------------------------------------------------
// THE HELPERS OF THIS FILE.
// ---------------------------------------------------------------------------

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
 * Opens a load of the fake from the list of the loads - WITHOUT waiting for
 * the detail of it.
 *
 *   The paint of the detail of a load reads the trucks of its legs, and that
 *   read may be held by the test: the detail of the load is then painted when
 *   the test releases the answer, and the address of the page is enough.
 *
 * @param page the page of the browser
 * @param load the load of the fake
 */
async function openTheLoad(page: Page, load: { loadcon: string | null }): Promise<void> {
  const wanted = load.loadcon ?? '';

  if (wanted === '') throw new Error('the load of the tests has no loadcon');

  await page
    .getByRole('row')
    .filter({ hasText: wanted })
    .getByRole('button', { name: /^open$/i })
    .click();

  await expect(page).toHaveURL(/\/loads\/[0-9a-f-]{36}$/);
}

/**
 * The form of the edit of the closed load that is on the screen.
 *
 * @param page the page of the browser
 */
function theFormOfTheLoad(page: Page) {
  return page.locator(FORM.lockedLoad);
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
 * The field of the date and the time of the load - the one that the reader
 * types the moment of the loadcon in.
 *
 * @param page the page of the browser
 */
function theDayOfTheLoadcon(page: Page) {
  return page.getByLabel('Loadcon sent to the transporter', { exact: true });
}

/**
 * The reason of the edit of the closed load.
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

// ---------------------------------------------------------------------------
// R1 - THE DATE THAT IS NOT A DATE.
// ---------------------------------------------------------------------------

test.describe('the edit of a closed load and the date that is not a date', () => {
  test('R1: a PARTIAL date is refused in front of the reader and NOTHING goes out', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3_CLOSED);

    // THE FORM OF THE EDIT OF THE CLOSED LOAD.
    await closedLoadEditButton(page).click();

    await expect(theFormOfTheLoad(page)).toHaveCount(1);

    // THE PARTIAL DATE - WITH THE REAL KEYBOARD.
    //   fill() never creates a bad input: it writes a whole value into the
    //   control, and a whole value is never a bad input.  The reader types
    //   with the keyboard and the control says itself that the date is not a
    //   date: the value of the control is nothing at all and the control is
    //   in the state of a bad input.
    const day = theDayOfTheLoadcon(page);

    await day.click();
    await page.keyboard.press('Control+a');

    // THE FIRST PART OF THE DATE - the reader types in the first part of the
    // control, and the first part of a date is never a zero.
    for (let part = 0; part < 5; part += 1) await page.keyboard.press('ArrowLeft');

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
    const readsBefore = state.loadReads;

    await switchTab(page);

    await expect.poll(() => state.loadReads).toBeGreaterThan(readsBefore);

    // THE REASON - a fresh reason of the edit.
    await theReasonOfTheEdit(page).fill(REASON);

    await theFormOfTheLoad(page).getByRole('button', { name: /^save$/i }).click();

    // NOTHING GOES OUT - a date that is not a date is not a NULL.
    expect(patchCallsOf(state, 'loads'), 'the date that is not a date went out').toHaveLength(0);

    // THE FORM IS STILL OPEN - with the reason that was typed.
    await expect(theFormOfTheLoad(page)).toHaveCount(1);
    await expect(theReasonOfTheEdit(page)).toHaveValue(REASON);

    // AND THE READER IS TOLD WHY - with these words and no other.
    expect(await theAlerts(page)).toEqual([DATE_REFUSAL]);
  });

  test('a DELIBERATE clear of the date sends NULL for that field', async ({ context, page }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3_CLOSED);

    await closedLoadEditButton(page).click();

    await expect(theFormOfTheLoad(page)).toHaveCount(1);

    // THE READER CLEARS THE DATE ON PURPOSE - with the KEYBOARD of the
    // reader: a date of a row may only be lost when the reader himself
    // clears it.
    await clearStoredDateWithKeyboard(page, theDayOfTheLoadcon(page));

    await theReasonOfTheEdit(page).fill(REASON);

    await theFormOfTheLoad(page).getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(1);

    const body = patchCallsOf(state, 'loads')[0].body as Record<string, unknown>;

    // A CLEARED DATE IS A NULL - and not a refusal: the reader said so.
    expect(body.loadcon_sent_to_transporter_at).toBeNull();
  });

  test('a COMPLETE date is sent as the moment that was typed', async ({ context, page }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3_CLOSED);

    await closedLoadEditButton(page).click();

    await expect(theFormOfTheLoad(page)).toHaveCount(1);

    await theDayOfTheLoadcon(page).fill('2026-12-02T10:30');

    await theReasonOfTheEdit(page).fill(REASON);

    await theFormOfTheLoad(page).getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(1);

    const body = patchCallsOf(state, 'loads')[0].body as Record<string, unknown>;

    // THE MOMENT THAT WAS TYPED - with the offset of the browser, and not
    // with the moment of the server.
    expect(body.loadcon_sent_to_transporter_at).toMatch(
      /^2026-12-02T10:30:00\.000[+-]\d{2}:\d{2}$/,
    );
  });

  test('a date that was NOT touched is not in the body after the redraw', async ({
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

    // THE READER TOUCHES ANOTHER FIELD - the depot.
    await page.getByLabel('Depot', { exact: true }).fill('E2E ui4a the depot of the day');

    // THE SAME READER PAINTS THE PAGE AGAIN.
    const readsBefore = state.loadReads;

    await switchTab(page);

    await expect.poll(() => state.loadReads).toBeGreaterThan(readsBefore);

    await theReasonOfTheEdit(page).fill(REASON);

    await theFormOfTheLoad(page).getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(1);

    const body = patchCallsOf(state, 'loads')[0].body as Record<string, unknown>;

    // THE FIELD THAT WAS TOUCHED GOES OUT.
    expect(body.depot).toBe('E2E ui4a the depot of the day');

    // AND THE DATE THAT WAS NOT TOUCHED DOES NOT - the edit of another field
    // may never revert what another session saved in the meantime.
    expect(Object.hasOwn(body, 'loadcon_sent_to_transporter_at')).toBe(false);
    expect(Object.hasOwn(body, 'loadcon_sent_to_customer_at')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// R2 - THE WORK OF THE READER IN THE FORM OF THE GRANT.
// ---------------------------------------------------------------------------

test.describe('the grant of the GIT and the work of the reader', () => {
  test('R2: the work of the reader survives the redraw of the SAME reader', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3);

    // THE REFUSAL OF THE GIT - it opens the way to the grant.
    await refuseDelivery(page, state);

    await grantButton(page).first().click();

    await expect(theFormOfTheGrant(page)).toHaveCount(1);

    const leg = theFormOfTheGrant(page).getByLabel('Leg', { exact: true });
    const truck = theFormOfTheGrant(page).getByLabel('Truck', { exact: true });
    const value = theFormOfTheGrant(page).getByLabel('Value of the grant (ZAR)');
    const day = theFormOfTheGrant(page).getByLabel('Delivery date', { exact: true });
    const reason = theFormOfTheGrant(page).getByLabel('Reason of the grant', { exact: true });

    // THE SECOND LEG - the truck, the value and the day follow it.
    await leg.selectOption(LEG_UI3_TWO.id);

    await expect(truck).toHaveValue(VEHICLE_UI3_TWO.id);

    // THE WORK OF THE READER.
    await value.fill('900000.00');
    await day.fill('2030-02-03');
    await reason.fill(REASON);

    // THE SAME READER PAINTS THE PAGE AGAIN - the tab goes away and comes
    // back.
    //
    // THE BARRIER - the test looks at the form only when the paint of the
    // answer of the server is over: a test that looks at the form that was
    // on the screen before the paint proves nothing (C6).
    const readsBefore = state.loadReads;

    await waitForThePaint(page, theFormOfTheGrant(page), async () => {
      await switchTab(page);

      await expect.poll(() => state.loadReads).toBeGreaterThan(readsBefore);
    });

    // EVERY FIELD KEEPS WHAT THE READER HAD.
    await expect
      .soft(leg, 'the leg of the grant was lost by the redraw')
      .toHaveValue(LEG_UI3_TWO.id);
    await expect
      .soft(truck, 'the truck of the grant was lost by the redraw')
      .toHaveValue(VEHICLE_UI3_TWO.id);
    await expect
      .soft(value, 'the value of the grant was lost by the redraw')
      .toHaveValue('900000.00');
    await expect
      .soft(day, 'the day of the grant was lost by the redraw')
      .toHaveValue('2030-02-03');
    await expect
      .soft(reason, 'the reason of the grant was lost by the redraw')
      .toHaveValue(REASON);
  });

  test('R2: the leg that was chosen survives the redraw of the SAME reader', async ({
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

    await expect(theFormOfTheGrant(page)).toHaveCount(1);

    // THE READER CHOOSES THE LEG AND TYPES NOTHING ELSE.
    await theFormOfTheGrant(page).getByLabel('Leg', { exact: true }).selectOption(LEG_UI3_TWO.id);

    // THE SAME READER PAINTS THE PAGE AGAIN.
    //
    // THE BARRIER - the test looks at the form only when the paint of the
    // answer of the server is over: a test that looks at the form that was
    // on the screen before the paint proves nothing (C6).
    const readsBefore = state.loadReads;

    await waitForThePaint(page, theFormOfTheGrant(page), async () => {
      await switchTab(page);

      await expect.poll(() => state.loadReads).toBeGreaterThan(readsBefore);
    });

    // THE LEG IS STILL CHOSEN.
    await expect(theFormOfTheGrant(page).getByLabel('Leg', { exact: true })).toHaveValue(
      LEG_UI3_TWO.id,
    );
  });

  test('the CANCEL of the grant throws the draft of the reader away', async ({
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

    await expect(theFormOfTheGrant(page)).toHaveCount(1);

    await theFormOfTheGrant(page).getByLabel('Leg', { exact: true }).selectOption(LEG_UI3_TWO.id);
    await theFormOfTheGrant(page).getByLabel('Value of the grant (ZAR)').fill('900000.00');
    await theFormOfTheGrant(page).getByLabel('Reason of the grant').fill(REASON);

    // THE CANCEL - NOTHING is written and the draft goes with the form.
    await theFormOfTheGrant(page).getByRole('button', { name: /^cancel$/i }).click();

    await expect(theFormOfTheGrant(page)).toHaveCount(0);

    // THE GRANT OPENS AGAIN - with the DEFAULTS of the form.
    await grantButton(page).first().click();

    await expect(theFormOfTheGrant(page)).toHaveCount(1);

    await expect(theFormOfTheGrant(page).getByLabel('Leg', { exact: true })).toHaveValue('');
    await expect(theFormOfTheGrant(page).getByLabel('Value of the grant (ZAR)')).toHaveValue('');
    await expect(theFormOfTheGrant(page).getByLabel('Reason of the grant')).toHaveValue('');

    // AND NOTHING WAS WRITTEN.
    expect(insertCallsOf(state, 'git_overrides')).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// R3 - THE REFUSAL OF THE GIT AND THE FORMS THAT CARRY IT.
// ---------------------------------------------------------------------------

test.describe('the refusal of the GIT and the forms that carry it', () => {
  test('R3: the refusal belongs to the edit of the closed load AND to the grant that it opens', async ({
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

    // THE VALUE THAT PROVOKES THE REFUSAL OF THE GIT.
    await page.getByLabel('Load value (ZAR)', { exact: true }).fill('900000.00');
    await theReasonOfTheEdit(page).fill(REASON);

    // THE SERVER REFUSES - with the words of the database.
    state.patchRefusal = GIT_COVER;

    await theFormOfTheLoad(page).getByRole('button', { name: /^save$/i }).click();

    // THE REFUSAL IS ON THE SCREEN - and the way to the grant is there.
    await expect(page.getByRole('alert')).toHaveText(GIT_COVER);
    await expect(grantButton(page)).toHaveCount(1);

    // THE READER OPENS THE GRANT.
    await grantButton(page).click();

    await expect(theFormOfTheGrant(page)).toHaveCount(1);

    // THE GRANT SHOWS THE REFUSAL THAT BROUGHT THE READER HERE.
    await expect
      .soft(theFormOfTheGrant(page).getByRole('alert'), 'the grant does NOT show the refusal')
      .toHaveText(GIT_COVER);

    // (a) THE CANCEL OF THE GRANT - the edit of the closed load is still open
    //     with its values and with its reason, and the refusal is there too.
    await theFormOfTheGrant(page).getByRole('button', { name: /^cancel$/i }).click();

    await expect(theFormOfTheLoad(page)).toHaveCount(1);
    await expect(page.getByLabel('Load value (ZAR)', { exact: true })).toHaveValue('900000.00');
    await expect(theReasonOfTheEdit(page)).toHaveValue(REASON);

    await expect
      .soft(theFormOfTheLoad(page).getByRole('alert'), 'the refusal is NOT back after the cancel')
      .toHaveText(GIT_COVER);

    // (b) THE GRANT WITHOUT A REASON - the refusal of the grant is in the
    //     grant, and the refusal of the edit is back when the reader cancels
    //     the grant.
    await expect(grantButton(page)).toHaveCount(1);

    await grantButton(page).click();

    await expect(theFormOfTheGrant(page)).toHaveCount(1);

    await theFormOfTheGrant(page).getByLabel('Leg', { exact: true }).selectOption(LEG_UI3_CLOSED.id);
    await theFormOfTheGrant(page).getByLabel('Value of the grant (ZAR)').fill('900000.00');
    await theFormOfTheGrant(page).getByLabel('Delivery date', { exact: true }).fill('2030-02-03');

    await theFormOfTheGrant(page).getByRole('button', { name: /^save$/i }).click();

    // THE REFUSAL OF THE GRANT IS IN THE GRANT.
    //   The words of the refusal of the grant - and NOT the alert of the
    //   refusal that was HELD: that one is already on the screen before the
    //   save, and a Cancel that lands while the write is on its way does
    //   NOTHING at all.
    await expect(
      theFormOfTheGrant(page).getByText('The reason needs ten visible characters and a letter or a digit.'),
    ).toBeVisible();

    await theFormOfTheGrant(page).getByRole('button', { name: /^cancel$/i }).click();

    await expect(theFormOfTheLoad(page)).toHaveCount(1);

    await expect
      .soft(theFormOfTheLoad(page).getByRole('alert'), 'the refusal is NOT back after the grant')
      .toHaveText(GIT_COVER);

    // (c) THE GRANT WITH A REASON - the grant is saved, the form of the grant
    //     closes, the edit of the closed load is open with its draft and with
    //     its refusal, and NOTHING was written twice.
    await expect(grantButton(page)).toHaveCount(1);

    await grantButton(page).click();

    await expect(theFormOfTheGrant(page)).toHaveCount(1);

    await theFormOfTheGrant(page).getByLabel('Leg', { exact: true }).selectOption(LEG_UI3_CLOSED.id);
    await theFormOfTheGrant(page).getByLabel('Value of the grant (ZAR)').fill('900000.00');
    await theFormOfTheGrant(page).getByLabel('Delivery date', { exact: true }).fill('2030-02-03');
    await theFormOfTheGrant(page).getByLabel('Reason of the grant').fill(REASON);

    await theFormOfTheGrant(page).getByRole('button', { name: /^save$/i }).click();

    // THE GRANT IS SAVED - the form of the grant is closed.
    await expect(theFormOfTheGrant(page)).toHaveCount(0);

    // THE EDIT OF THE CLOSED LOAD IS OPEN WITH ITS DRAFT.
    await expect(theFormOfTheLoad(page)).toHaveCount(1);
    await expect(page.getByLabel('Load value (ZAR)', { exact: true })).toHaveValue('900000.00');
    await expect(theReasonOfTheEdit(page)).toHaveValue(REASON);

    // AND THE REFUSAL IS STILL SHOWN.
    await expect
      .soft(theFormOfTheLoad(page).getByRole('alert'), 'the refusal is NOT there after the grant')
      .toHaveText(GIT_COVER);

    // NOTHING WAS RETRIED - the write of the closed load happened ONCE.
    expect(patchCallsOf(state, 'loads')).toHaveLength(1);
    expect(insertCallsOf(state, 'git_overrides')).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// R4 - THE ANSWER THAT COMES LATE.
// ---------------------------------------------------------------------------

test.describe('the answer that comes late and the page that the reader came back to', () => {
  test('R4: the form of the grant does NOT walk back to the load that the reader came back to', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3);

    await refuseDelivery(page, state);

    // THE ANSWER OF THE TRUCKS IS LATE - the opener of the grant waits for
    // the trucks of the legs of this load.
    const release = holdTable(state, 'vehicles');

    await grantButton(page).first().click();

    await expect.poll(() => state.heldReads).toBeGreaterThan(0);

    // THE READER LEAVES - and comes back to the VERY SAME load.
    await backToTheLoads(page);

    await openTheLoad(page, LOAD_UI3);

    const readsBefore = state.vehicleReads;

    // THE ANSWER OF THE SERVER LANDS NOW - and the page has its chance to
    // paint it.
    //
    // THE BARRIER - a paint of a late answer reads the load again: the test
    // waits until the reads of the fake stand still and proves afterwards
    // that the form of the grant was NOT painted (C6).
    await waitForTheQuiet(page, () => state.loadReads, async () => {
      release();

      await expect.poll(() => state.vehicleReads).toBeGreaterThan(readsBefore);
    });

    // THE FORM OF THE GRANT IS NOT ON THE PAGE - the form belongs to the
    // page that opened it.
    await expect(theFormOfTheGrant(page)).toHaveCount(0);
  });

  test('R4: the form of the edit of a closed leg does NOT walk back to the load that the reader came back to', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3_CLOSED);

    // THE ANSWER OF THE TRUCKS IS LATE - the opener of the edit of the closed
    // leg waits for the trucks of the leg.
    const release = holdTable(state, 'vehicles');

    await closedLegEditButton(page, 1).click();

    await expect.poll(() => state.heldReads).toBeGreaterThan(0);

    // THE READER LEAVES - and comes back to the VERY SAME load.
    await backToTheLoads(page);

    await openTheLoad(page, LOAD_UI3_CLOSED);

    const readsBefore = state.vehicleReads;

    // THE ANSWER OF THE SERVER LANDS NOW - and the page has its chance to
    // paint it.
    //
    // THE BARRIER - a paint of a late answer reads the load again: the test
    // waits until the reads of the fake stand still and proves afterwards
    // that the form of the leg was NOT painted (C6).
    await waitForTheQuiet(page, () => state.loadReads, async () => {
      release();

      await expect.poll(() => state.vehicleReads).toBeGreaterThan(readsBefore);
    });

    // THE FORM OF THE LEG IS NOT ON THE PAGE.
    await expect(page.locator(FORM.lockedLeg)).toHaveCount(0);
  });

  test('the refusal of a late save paints NOTHING on the load that the reader came back to', async ({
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

    // THE SERVER REFUSES - and the answer is late: the write waits for the
    // release of the test.
    state.patchRefusal = GIT_COVER;

    const release = holdWrites(state);

    await theFormOfTheLoad(page).getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => state.patchCalls.length).toBe(1);

    // THE READER LEAVES - and comes back to the VERY SAME load.
    await backToTheLoads(page);

    await openTheLoad(page, LOAD_UI3_CLOSED);

    // THE REFUSAL LANDS NOW - it belongs to the write that was made and to
    // NOTHING else.
    //
    // THE BARRIER - the wait is for the ANSWER of the write and not for the
    // write itself: the number of the writes is the same before the answer
    // and after it, and a test that waits for the number waits for nothing
    // (C6).
    const answered = page.waitForResponse(
      (response) =>
        response.url().includes('/rest/v1/loads') && response.request().method() === 'PATCH',
    );

    await waitForTheQuiet(page, () => state.loadReads, async () => {
      release();

      await answered;
    });

    // NOTHING OF THE REFUSAL IS ON THE PAGE - no alert of it and no form.
    expect(await theAlerts(page)).not.toContain(GIT_COVER);
    await expect(theFormOfTheLoad(page)).toHaveCount(0);
  });
});

// ---------------------------------------------------------------------------
// G1 - THE CATCH PATH OF THE OPENER OF THE GRANT.
// ---------------------------------------------------------------------------

test.describe('the catch path of the opener of the grant', () => {
  test('G1: the error that comes late paints NOTHING for the reader that came back', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3);

    await refuseDelivery(page, state);

    // THE ANSWER OF THE TRUCKS IS LATE - and it ENDS WITH AN ERROR.
    state.heldReadFailures['transporter_vehicles'] = 500;

    const release = holdTable(state, 'vehicles');

    await grantButton(page).first().click();

    await expect.poll(() => state.heldReads).toBeGreaterThan(0);

    // THE READER LEAVES - and comes back to the VERY SAME load.
    await backToTheLoads(page);

    await openTheLoad(page, LOAD_UI3);

    // THE ERROR LANDS NOW - and the detail of the load is painted again.
    release();

    await expect(page.getByRole('heading', { name: 'The load', level: 1 })).toBeVisible();

    // NOTHING IS PAINTED - no alert of the error and no form of the grant.
    expect(await theAlerts(page)).not.toContain('the fake database is broken');
    await expect(theFormOfTheGrant(page)).toHaveCount(0);
  });
});

// ---------------------------------------------------------------------------
// G2 - THE WRITE THAT IS ON ITS WAY OWNS THE FORM.
// ---------------------------------------------------------------------------

test.describe('the write that is on its way owns the form', () => {
  test('G2: the save of the closed load writes ONCE and not twice', async ({ context, page }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3_CLOSED);

    await closedLoadEditButton(page).click();

    await expect(theFormOfTheLoad(page)).toHaveCount(1);

    await page.getByLabel('Load value (ZAR)', { exact: true }).fill('900000.00');
    await theReasonOfTheEdit(page).fill(REASON);

    // THE WRITE IS ON ITS WAY - the button is disabled, but the FORM is not.
    const release = holdWrites(state);

    await theFormOfTheLoad(page).getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => state.patchCalls.length).toBe(1);

    // A SECOND SUBMIT OF THE FORM - the disabled button is no barrier for it.
    await theFormOfTheLoad(page).evaluate((form) => {
      (form as HTMLFormElement).requestSubmit();
    });

    await page.waitForTimeout(500);

    // EXACTLY ONE WRITE WENT OUT.
    expect(patchCallsOf(state, 'loads')).toHaveLength(1);

    release();

    await expect.poll(() => state.patchCalls.length).toBe(1);
  });

  test('G2: the save of the closed leg writes ONCE and not twice', async ({ context, page }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3_CLOSED);

    await closedLegEditButton(page, 1).click();

    await expect(page.locator(FORM.lockedLeg)).toHaveCount(1);

    await page.getByLabel('Loading address', { exact: true }).fill('E2E ui4a the loading address');
    await page.getByLabel('Reason of the edit', { exact: true }).fill(REASON);

    // THE WRITE IS ON ITS WAY.
    const release = holdWrites(state);

    await page.locator(FORM.lockedLeg).getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => state.patchCalls.length).toBe(1);

    // A SECOND SUBMIT OF THE FORM.
    await page.locator(FORM.lockedLeg).evaluate((form) => {
      (form as HTMLFormElement).requestSubmit();
    });

    await page.waitForTimeout(500);

    // EXACTLY ONE WRITE WENT OUT.
    expect(patchCallsOf(state, 'legs')).toHaveLength(1);

    release();

    await expect.poll(() => state.patchCalls.length).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// G4 - THE CASE OF THE LETTERS OF THE IDS (S4).
// ---------------------------------------------------------------------------

/** The load of the test of the case of the letters - its id carries letters. */
const LOAD_CASE: MockLoad = {
  id: 'aaaaaaaa-1111-4111-8111-0000000000b1',
  loadcon: 'E2E-MOCK-00B1',
  kind: 'ML',
  status: 'active',
  notes: 'E2E ui4a the case of the letters',
  load_value_zar: '750000.00',
  customer_reference: 'E2E-REF-00B1',
  customer_request_details: 'E2E ui4a the request details',
  commercial_requirements: 'E2E ui4a the commercial requirements',
  depot: 'E2E ui4a depot',
  controller: 'E2E ui4a controller',
  loadcon_sent_to_transporter_at: null,
  loadcon_sent_to_customer_at: null,
};

/** The truck of the leg of the test of the case of the letters. */
const VEHICLE_CASE: MockVehicle = {
  id: 'aaaaaaaa-1111-4111-8111-0000000000b5',
  registration: 'E2E-UI4A-01',
  transporter_id: TRANSPORTER_ONE.id,
};

/** The leg of the test of the case of the letters. */
const LEG_CASE: MockLeg = {
  id: 'aaaaaaaa-1111-4111-8111-0000000000b2',
  load_id: LOAD_CASE.id,
  seq: 1,
  status: 'active',
  delivery_date: '2030-01-01',
  vehicle_id: VEHICLE_CASE.id,
  transporter_id: TRANSPORTER_ONE.id,
  loading_address: 'E2E ui4a loading address',
  offloading_address: 'E2E ui4a offloading address',
  driver_id: DRIVER_ONE.id,
};

/**
 * The milestone of the leg - it carries the id of the leg in UPPER CASE.
 *
 * THE CASE OF THE LETTERS IS NOT A THING
 *   The column uuid of PostgreSQL compares the ids without the case of their
 *   letters, and the fake of this file does the same: the row that carries
 *   the id of its leg in upper case IS the row of that leg.
 */
const MILESTONE_CASE: MockMilestone = {
  id: 'aaaaaaaa-1111-4111-8111-0000000000b3',
  leg_id: LEG_CASE.id.toUpperCase(),
  milestone_type: 'loading',
  occurred_at: '2030-01-01T08:00:00.000Z',
  comment: 'E2E ui4a the milestone of the leg',
  created_at: '2030-01-01T08:00:01.000Z',
};

/** The money of the leg - it carries the id of the leg in UPPER CASE. */
const FINANCIAL_CASE: MockFinancial = {
  leg_id: LEG_CASE.id.toUpperCase(),
  customer_rate_share: '20000.00',
  customer_currency: 'ZAR',
  transporter_cost: '15000.00',
  cost_currency: 'ZAR',
  usd_zar_rate: null,
  rate_date: null,
  rate_source: null,
  entered_by: USER_ID,
  locked_at: null,
  locked_by: null,
};

/**
 * The grant of the leg - it carries the id of the leg as the leg carries it.
 *
 * THE HISTORY OF THE GRANTS IS KEYED BY THE ROW ITSELF
 *   The interface keys the history of the grants by the id of the leg OF THE
 *   ROW and looks it up with the id of the leg OF THE SCREEN: a grant whose
 *   leg id is in another case is a thing that the interface does not find -
 *   and that is a thing of the interface and NOT of the fake.  The fake finds
 *   the row whatever the case of the letters is.
 */
const OVERRIDE_CASE: MockOverride = {
  id: 'aaaaaaaa-1111-4111-8111-0000000000b4',
  leg_id: LEG_CASE.id,
  reason: 'E2E ui4a the grant of the leg',
  granted_vehicle_id: VEHICLE_CASE.id,
  granted_value_zar: '750000.00',
  granted_delivery_date: '2030-01-01',
  granted_policy_number: 'E2E-POL-UI4A',
  granted_cover_limit_zar: '1000000.00',
  granted_policy_expiry: '2031-01-01',
  voided_at: null,
  voided_reason: null,
  created_by: USER_ID,
  created_at: '2026-12-03T08:00:00.000Z',
};

test.describe('the case of the letters of the ids', () => {
  test('G4: a deep link in UPPER CASE sees the milestone, the money and the grant of the leg', async ({
    context,
    page,
  }) => {
    const state = freshState();

    state.role = 'management';
    state.loads = [...state.loads, { ...LOAD_CASE }];
    state.legs = [...state.legs, { ...LEG_CASE }];
    state.vehicles = [...state.vehicles, { ...VEHICLE_CASE }];
    state.milestones = [...state.milestones, { ...MILESTONE_CASE }];
    state.financials = [...state.financials, { ...FINANCIAL_CASE }];
    state.overrides = [...state.overrides, { ...OVERRIDE_CASE }];

    await installMock(context, state);
    await signIn(page);

    // THE DEEP LINK - the id of the load in UPPER CASE.
    await page.goto(`/loads/${LOAD_CASE.id.toUpperCase()}`);

    await expect(page.getByRole('heading', { name: 'The load', level: 1 })).toBeVisible();

    // THE LEG OF THE LOAD IS ON THE SCREEN.
    const leg = page.locator('section.leg-block').first();

    await expect(leg.getByRole('heading', { name: 'Leg 1', exact: true })).toBeVisible();

    // THE MILESTONE OF THE LEG - the row of the timeline.
    await expect(leg.locator('tr[data-id]')).toHaveCount(1);
    await expect(
      leg.locator('tr[data-id]').getByText('E2E ui4a the milestone of the leg'),
    ).toBeVisible();

    // THE MONEY OF THE LEG - the share of the customer and the cost of the
    // transporter, in RAND.
    await expect(leg.getByText('R20\u00A0000.00', { exact: true })).toBeVisible();
    await expect(leg.getByText('R15\u00A0000.00', { exact: true })).toBeVisible();

    // THE GRANT OF THE LEG - the history of the grants of that leg.
    await expect(leg.locator('tr[data-override-id]')).toHaveCount(1);
    await expect(
      leg.locator('tr[data-override-id]').getByText('E2E ui4a the grant of the leg'),
    ).toBeVisible();
    await expect(
      leg.locator('tr[data-override-id]').getByText('R750\u00A0000.00', { exact: true }),
    ).toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// THE MUTANTS THAT SURVIVED - THE ROUND AFTER THE ROUND.
//
// WHAT IS PROVED HERE
//   * S-M9:  the error of the FIRST opener of the grant paints NOTHING in the
//            grant of the SECOND opener - the answer that comes late belongs
//            to the page that asked for it and to NOTHING else;
//   * S-M14: the same for the opener of the edit of a closed leg;
//   * S-M15: the flag of the bad input of a moment is cleared when the reader
//            COMPLETES that moment - a moment that is a moment again is not
//            refused.
//
// THE SECOND OPENER
//   The first opener is held and it ends with an error; the reader leaves the
//   load and comes back to the VERY SAME load; the second opener is answered
//   NORMALLY and its form is open; and only THEN the error of the first
//   opener lands.  Without the second opener there is NO form on the screen
//   and the stale error has nothing to paint itself on - that is why G1
//   passes with the mutant of S-M9 alive.
//
// THE TWO GATES
//   The answer of the first opener waits for its OWN gate and the answer of
//   the second one waits for ANOTHER gate: the failure of the first opener
//   is the failure of the first opener only.
//
// THE WORDS OF THE STALE ERROR
//   The words that the interface paints for the answer that comes late are
//   'The database could not be reached.' - the words of the interface itself
//   and NOT the message of the server: the client of the database gives a
//   PLAIN OBJECT back, and a plain object is not an error with words.
// ---------------------------------------------------------------------------

/**
 * The answers of the trucks of the transporters - the answer that comes late
 * belongs to the opener that asked for it.
 *
 * @param page the page of the browser
 * @returns the promise of the answer that is broken
 */
function theBrokenTrucks(page: Page) {
  return page.waitForResponse(
    (response) =>
      response.url().includes('/rest/v1/transporter_vehicles') && response.status() === 500,
  );
}

test.describe('the catch path of the opener of the grant and the second opener', () => {
  test('S-M9: the error of the FIRST opener paints NOTHING in the grant of the SECOND opener', async ({
    context,
    page,
  }) => {
    // THE MUTANT THAT THIS TEST KILLS
    //   S-M9: the line 'if (!grantBelongsToThePage(loadId, stamp)) return;'
    //   of the catch path of handleGrantOpen (web/src/main.ts, line 2247).
    //   Without that line the error of the opener that is GONE is painted
    //   into the grant of the opener that is HERE.
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3);

    // THE REFUSAL OF THE GIT - it opens the way to the grant.
    await refuseDelivery(page, state);

    // THE ANSWER OF THE TRUCKS IS LATE - and it ENDS WITH AN ERROR.
    state.heldReadFailures['transporter_vehicles'] = 500;

    const releaseFirst = holdTable(state, 'vehicles');

    // THE FIRST OPENER - the grant is asked for and the answer of the trucks
    // waits for the release of the test.
    await grantButton(page).first().click();

    await expect.poll(() => state.heldReads).toBeGreaterThan(0);

    // THE READER LEAVES - and comes back to the VERY SAME load.
    await backToTheLoads(page);

    // THE SECOND OPENER HAS ITS OWN GATE - the answer of the first opener is
    // still on its way, and the failure of the first opener may NEVER reach
    // the answer of the second one.
    const releaseSecond = holdTable(state, 'vehicles');

    delete state.heldReadFailures['transporter_vehicles'];

    await openTheLoad(page, LOAD_UI3);

    // THE DETAIL OF THE LOAD IS PAINTED - its trucks come with the second
    // gate.
    releaseSecond();

    await expect(page.getByRole('heading', { name: 'The load', level: 1 })).toBeVisible();
    await expect(grantButton(page)).toHaveCount(1);

    // THE SECOND OPENER - the grant opens and the answer of the trucks comes
    // at once.
    await grantButton(page).first().click();

    await expect(theFormOfTheGrant(page)).toHaveCount(1);

    // THE ERROR OF THE FIRST OPENER LANDS NOW - it is the answer that comes
    // late.
    state.heldReadFailures['transporter_vehicles'] = 500;

    const broken = theBrokenTrucks(page);

    releaseFirst();

    await broken;

    // THE GRANT THAT IS OPEN SHOWS NOTHING OF THE ERROR OF THE FIRST OPENER.
    //   The poll watches the grant WHILE the answer that comes late is
    //   painted: a paint of the stale error would show up in that time, and
    //   the poll does not give up before it has looked for it again and again.
    //   The ONE alert of the grant is the refusal that opened it.
    await expect
      .poll(
        async () => {
          await page.waitForTimeout(250);

          return theFormOfTheGrant(page).getByRole('alert').allTextContents();
        },
        {
          timeout: 5000,
          message:
            'the error of the FIRST opener was painted into the grant of the SECOND opener: ' +
            THE_LATE_ERROR,
        },
      )
      .toEqual([GIT_COVER]);

    // AND THE GRANT OF THE READER THAT IS HERE IS STILL OPEN.
    await expect(theFormOfTheGrant(page)).toHaveCount(1);
  });
});

test.describe('the catch path of the opener of the closed leg and the second opener', () => {
  test('S-M14: the error of the FIRST opener paints NOTHING in the leg of the SECOND opener', async ({
    context,
    page,
  }) => {
    // THE MUTANT THAT THIS TEST KILLS
    //   S-M14: the line 'if (screenMoved(stamp)) return;' of the catch path
    //   of handleEditClosedLeg (web/src/main.ts, line 2769).  Without that
    //   line the error of the opener that is GONE is painted into the leg of
    //   the opener that is HERE.
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3_CLOSED);

    // THE ANSWER OF THE TRUCKS IS LATE - and it ENDS WITH AN ERROR.
    state.heldReadFailures['transporter_vehicles'] = 500;

    const releaseFirst = holdTable(state, 'vehicles');

    // THE FIRST OPENER - the edit of the closed leg is asked for.
    await closedLegEditButton(page, 1).click();

    await expect.poll(() => state.heldReads).toBeGreaterThan(0);

    // THE READER LEAVES - and comes back to the VERY SAME load.
    await backToTheLoads(page);

    // THE SECOND OPENER HAS ITS OWN GATE - the failure of the first opener is
    // the failure of the first opener only.
    const releaseSecond = holdTable(state, 'vehicles');

    delete state.heldReadFailures['transporter_vehicles'];

    await openTheLoad(page, LOAD_UI3_CLOSED);

    // THE DETAIL OF THE LOAD IS PAINTED - its trucks come with the second
    // gate.
    releaseSecond();

    await expect(page.getByRole('heading', { name: 'The load', level: 1 })).toBeVisible();
    await expect(closedLegEditButton(page, 1)).toHaveCount(1);

    // THE SECOND OPENER - the form of the closed leg opens and the answer of
    // the trucks comes at once.
    await closedLegEditButton(page, 1).click();

    await expect(page.locator(FORM.lockedLeg)).toHaveCount(1);

    // THE ERROR OF THE FIRST OPENER LANDS NOW - it is the answer that comes
    // late.
    state.heldReadFailures['transporter_vehicles'] = 500;

    const broken = theBrokenTrucks(page);

    releaseFirst();

    await broken;

    // THE LEG THAT IS OPEN SHOWS NOTHING OF THE ERROR OF THE FIRST OPENER.
    //   The poll watches the leg WHILE the answer that comes late is painted:
    //   a paint of the stale error would show up in that time, and the poll
    //   does not give up before it has looked for it again and again.  The
    //   leg of the reader that is here shows NO alert at all.
    await expect
      .poll(
        async () => {
          await page.waitForTimeout(250);

          return page.locator(FORM.lockedLeg).getByRole('alert').allTextContents();
        },
        {
          timeout: 5000,
          message:
            'the error of the FIRST opener was painted into the leg of the SECOND opener: ' +
            THE_LATE_ERROR,
        },
      )
      .toEqual([]);

    // AND THE LEG OF THE READER THAT IS HERE IS STILL OPEN.
    await expect(page.locator(FORM.lockedLeg)).toHaveCount(1);
  });
});

test.describe('the flag of the bad input of a moment', () => {
  test('S-M15: the moment that the reader COMPLETED goes out with the save', async ({
    context,
    page,
  }) => {
    // THE MUTANT THAT THIS TEST KILLS
    //   S-M15: the line 'else lockedLoadDraft.badInput.delete(field);' of
    //   handleLockedLoadTyped (web/src/main.ts, line 2533).  Without that
    //   line the flag of the bad input is never cleared: a moment that the
    //   reader has COMPLETED is still a moment that is not a moment, and the
    //   save is refused for a reason that is not there any more.
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3_CLOSED);

    await closedLoadEditButton(page).click();

    await expect(theFormOfTheLoad(page)).toHaveCount(1);

    const day = theDayOfTheLoadcon(page);

    // THE MOMENT OF THE CONTROL - the moment of the load, in the time of the
    // browser.
    const moment = await day.inputValue();
    const year = moment.slice(0, 4);

    // THE PARTIAL MOMENT - WITH THE REAL KEYBOARD.
    //   fill() never creates a bad input: it writes a whole value into the
    //   control, and a whole value is never a bad input.  The reader types a
    //   year that is not a year with the keyboard and the control says itself
    //   that the moment is not a moment: its value becomes '' and it is in
    //   the state of a bad input.
    //
    //   THE SEGMENTS OF THE CONTROL
    //   The control of the moment has five segments and the arrows walk over
    //   them: five arrows to the left are the first segment of all and two
    //   arrows to the right are the year of the moment.
    await day.click();
    await page.keyboard.press('Control+a');
    for (let part = 0; part < 5; part += 1) await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');

    await page.keyboard.type('0');

    expect(
      await day.evaluate((element) => (element as HTMLInputElement).validity.badInput),
      'the typing of the reader is a moment that is not a moment',
    ).toBe(true);

    // THE READER COMPLETES THE MOMENT - with the keyboard: the year of the
    // load is typed again and the moment is WHOLE again.
    await page.keyboard.type(year);

    expect(
      await day.evaluate((element) => (element as HTMLInputElement).validity.badInput),
      'the moment that the reader completed is still a bad input',
    ).toBe(false);

    await expect(day).toHaveValue(moment);

    // THE REASON - and the save.
    await theReasonOfTheEdit(page).fill(REASON);

    await theFormOfTheLoad(page).getByRole('button', { name: /^save$/i }).click();

    // THE PATCH GOES OUT ONCE - with the moment that the reader completed.
    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(1);

    const body = patchCallsOf(state, 'loads')[0].body as Record<string, unknown>;
    const sent = String(body.loadcon_sent_to_transporter_at);

    expect(
      sent.startsWith(`${moment}:00.000`),
      `the moment that went out is ${sent} and not the moment that was typed`,
    ).toBe(true);

    // AND THE READER IS NOT REFUSED - the moment that is a moment is not a
    // moment that is not a moment any more.
    expect(await theAlerts(page)).not.toContain(DATE_REFUSAL);
  });

  test('S-M15: the moment that the reader completed AFTER the redraw of the SAME reader goes out too', async ({
    context,
    page,
  }) => {
    // THE MUTANT THAT THIS TEST KILLS
    //   S-M15 again - the same line, and the same reader: the flag of the bad
    //   input comes with the paint of the SAME reader, and it goes with the
    //   moment that the reader completes after that paint.
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_UI3_CLOSED);

    await closedLoadEditButton(page).click();

    await expect(theFormOfTheLoad(page)).toHaveCount(1);

    // THE PARTIAL MOMENT - WITH THE REAL KEYBOARD.
    await theDayOfTheLoadcon(page).click();
    await page.keyboard.press('Control+a');
    for (let part = 0; part < 5; part += 1) await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');

    await page.keyboard.type('0');

    expect(
      await theDayOfTheLoadcon(page).evaluate(
        (element) => (element as HTMLInputElement).validity.badInput,
      ),
      'the typing of the reader is a moment that is not a moment',
    ).toBe(true);

    // THE SAME READER PAINTS THE PAGE AGAIN - the tab goes away and comes
    // back.  It is the paint of the SAME reader and of the SAME page: the
    // form belongs to him.
    const readsBefore = state.loadReads;

    await switchTab(page);

    await expect.poll(() => state.loadReads).toBeGreaterThan(readsBefore);

    // THE CONTROL OF THE BROWSER WAS EMPTIED BY THE PAINT - a moment that is
    // not a moment has no value - and the reader gives the whole moment to
    // the control again.  The browser does NOT take a whole moment that is
    // typed into an EMPTY control of a moment: every segment of it stays
    // empty and the control stays in the state of a bad input - so the reader
    // WRITES the whole moment into it.
    await theDayOfTheLoadcon(page).fill('2026-12-02T10:30');

    // THE REASON - and the save.
    await theReasonOfTheEdit(page).fill(REASON);

    await theFormOfTheLoad(page).getByRole('button', { name: /^save$/i }).click();

    // THE PATCH GOES OUT ONCE - with the moment that the reader completed.
    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(1);

    const body = patchCallsOf(state, 'loads')[0].body as Record<string, unknown>;

    expect(body.loadcon_sent_to_transporter_at).toMatch(
      /^2026-12-02T10:30:00\.000[+-]\d{2}:\d{2}$/,
    );

    // AND THE READER IS NOT REFUSED.
    expect(await theAlerts(page)).not.toContain(DATE_REFUSAL);
  });
});
