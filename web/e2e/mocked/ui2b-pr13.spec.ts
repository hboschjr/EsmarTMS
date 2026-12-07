import { expect, test, type Locator, type Page } from '@playwright/test';
import { clearStoredDateWithKeyboard } from './support/redraw';

// ---------------------------------------------------------------------------
// THE MONEY OF A LEG - PR13 (the tests of clean-up 3 and of the should-fixes
// of PR12).
//
// WHAT IS PROVED HERE
//   * B1 - a rate date that is PARTIAL (the control of the browser has the
//     badInput and its value is '') is refused by the Save of the money and
//     NOTHING goes out - and no write ever carries rate_date NULL;
//   * B1 - a rate date that was CLEARED ON PURPOSE is not a partial day: the
//     write of a row of ZAR only that carries no rate and no day goes out
//     with rate_date NULL and usd_zar_rate NULL;
//   * B2 - while a save is on its way, the Cancel and the opening of another
//     form are INERT: the form that was sent stays open and the refusal of
//     the server lands in THAT form;
//   * B4 - while the save of the money of leg 1 is on its way, the Edit of
//     the money of leg 3 opens NOTHING;
//   * C1 - the Edit that is opened AGAIN on the same row keeps the draft of
//     the reader: the Save sends what was typed.
//
// The Supabase of this test is a FAKE - there is no user, no password and no
// secret in this file.
// ---------------------------------------------------------------------------

import {
  freshState,
  holdWrites,
  insertCallsOf,
  installMock,
  LEG_MONEY,
  LOAD_MONEY,
  moneyFixtures,
  patchCallsOf,
  type MockState,
} from './support/supabase-mock';
import { signIn, FORM, loadEditButton } from './support/ui2a';
import { moneyForm, moneySection } from './support/ui2b';

/** The refusal of the server - the words of the server. */
const REFUSAL = 'refused: the row is locked by finance and may not be changed';

/** The refusal of the server for the load - the words of the server. */
const LOAD_REFUSAL = 'refused: the load may not be changed by anybody';

test.use({ actionTimeout: 5_000 });
expect.configure({ timeout: 5_000 });
test.setTimeout(30_000);

/**
 * The state of the tests of the money - the load of the money carries FOUR
 * legs and the closed load carries one.
 *
 * @param role the role of the reader of the test
 * @returns the state of the fake
 */
function stateWithMoney(role: string): MockState {
  const state = freshState();
  const fixtures = moneyFixtures();

  state.role = role;
  state.loads = [...state.loads, fixtures.load];
  state.legs = [...state.legs, ...fixtures.legs];
  state.financials = [...state.financials, ...fixtures.financials];

  return state;
}

/**
 * Opens the load that carries the money and waits for the screen.
 *
 * @param page the page of the browser
 * @param id   the id of the load
 */
async function openLoad(page: Page, id: string): Promise<void> {
  await page.goto(`/loads/${id}`);

  await expect(page).toHaveURL(new RegExp(`/loads/${id}$`));
  await expect(page.getByRole('heading', { level: 1, name: 'The load', exact: true })).toBeVisible();
}

/**
 * Opens the load of the money and waits for the section of the money of the
 * leg.
 *
 * @param page the page of the browser
 * @param seq  the number of the leg
 */
async function openMoney(page: Page, seq: number): Promise<void> {
  await openLoad(page, LOAD_MONEY.id);

  await expect(moneySection(page, seq)).toBeVisible({ timeout: 5_000 });
}

/**
 * Fills the money of the form of a row of money - the money of a USD needs a
 * rate and a day.
 *
 * @param page the page of the browser
 * @param form the form of the money
 */
async function fillMoney(form: ReturnType<typeof moneyForm>): Promise<void> {
  await form.locator('input[name="customer_rate_share"]').fill('20000.00');
  await form.locator('select[name="customer_currency"]').selectOption('USD');
  await form.locator('input[name="transporter_cost"]').fill('15000.00');
  await form.locator('select[name="cost_currency"]').selectOption('ZAR');
  await form.locator('input[name="usd_zar_rate"]').fill('18.25');
}

/**
 * Repaints the screen - the form of a milestone of the leg is opened and
 * closed again.  A repaint may never throw the work of the reader away, but
 * it does rebuild the control of the day of the rate.
 *
 * @param page the page of the browser
 */
async function repaint(page: Page): Promise<void> {
  await page.getByRole('button', { name: /^add milestone$/i }).first().click();

  const form = page.locator(FORM.milestoneAdd);

  await expect(form).toBeVisible();
  await form.getByRole('button', { name: /^cancel$/i }).click();
  await expect(form).toHaveCount(0);
}

/**
 * Makes the day of the rate a day that is PARTIAL - the way a READER makes
 * it: a day that is a day is typed and then ONE PART OF IT IS BACKSPACED
 * AWAY with the keyboard.
 *
 * THE MEASURED WORD OF CHROMIUM
 *   A day that is WRITTEN into the control (fill()) is never the bad input of
 *   the control: the control throws the text away, its value becomes '' and
 *   it says NOTHING - and a control that was CLEARED ON PURPOSE with the
 *   KEYBOARD of the reader is the very same empty control with NO bad input
 *   at all.  Only the keyboard makes the control say that it has the bad
 *   input - and the bad input is the only thing that tells a PARTIAL day from
 *   a day that the reader cleared on purpose.
 *
 * @param page the page of the browser
 * @param form the form of the money
 */
async function partialRateDate(page: Page, form: Locator): Promise<void> {
  const control = form.locator('input[name="rate_date"]');

  // A DAY THAT IS A DAY ...
  await control.fill('2030-01-01');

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

test.describe('PR13 - the money of a leg', () => {
  // -------------------------------------------------------------------------
  // B1 - THE DAY OF THE RATE THAT IS PARTIAL.
  //
  //   The control of the day of the rate is a control of the BROWSER: a text
  //   that is not a day makes the control "bad input" and the value of the
  //   control becomes ''.  The reader has to be told that the day is refused
  //   and NOTHING may go out - and a write that carries rate_date NULL is the
  //   worst of them: it clears the day of the row without the reader ever
  //   asking for it.
  //
  //   THE PARTIAL DAY IS MADE THE WAY A READER MAKES IT
  //     The reader types a day that is a day and then backspaces ONE PART OF
  //     IT away with the keyboard - and the control of the browser then says
  //     that it has the bad input.  A day that is WRITTEN into the control
  //     (fill()) is never the bad input of the control - and a control that
  //     was cleared on purpose with the KEYBOARD of the reader is the very
  //     same empty control with NO bad input at all.
  // -------------------------------------------------------------------------
  test('B1: a rate date that is PARTIAL is refused by the Edit of the money and NOTHING is written', async ({
    context,
    page,
  }) => {
    const state = stateWithMoney('operations');

    await installMock(context, state);
    await signIn(page);

    await openMoney(page, 1);

    await moneySection(page, 1).getByRole('button', { name: /^edit$/i }).click();

    const form = moneyForm(page, 1, 'edit');

    await fillMoney(form);

    // A DAY THAT IS A DAY ... AND THEN A DAY THAT IS PARTIAL - the control of
    // the browser refuses the day and its value becomes '' (the bad input of
    // the control).
    await partialRateDate(page, form);

    // A REPAINT OF THE SCREEN
    await repaint(page);

    // THE SAVE IS REFUSED
    await moneyForm(page, 1, 'edit').getByRole('button', { name: /^save$/i }).click();

    await expect(
      page.getByRole('alert').filter({ hasText: /day of the calendar/i }),
    ).toHaveCount(1);

    // AND NOTHING WENT OUT
    expect(patchCallsOf(state, 'leg_financials')).toHaveLength(0);
    expect(
      patchCallsOf(state, 'leg_financials').filter(
        (call) => (call.body as Record<string, unknown>).rate_date === null,
      ),
    ).toHaveLength(0);
  });

  test('B1: a rate date that is PARTIAL is refused by the Add of the money and NOTHING is written', async ({
    context,
    page,
  }) => {
    const state = stateWithMoney('operations');

    await installMock(context, state);
    await signIn(page);

    await openMoney(page, 4);

    await moneySection(page, 4).getByRole('button', { name: /^add money$/i }).click();

    const form = moneyForm(page, 4, 'add');

    await fillMoney(form);

    await partialRateDate(page, form);

    await repaint(page);

    await moneyForm(page, 4, 'add').getByRole('button', { name: /^save$/i }).click();

    await expect(
      page.getByRole('alert').filter({ hasText: /day of the calendar/i }),
    ).toHaveCount(1);

    expect(insertCallsOf(state, 'leg_financials')).toHaveLength(0);
    expect(
      insertCallsOf(state, 'leg_financials').filter(
        (call) => (call.body as Record<string, unknown>).rate_date === null,
      ),
    ).toHaveLength(0);
  });

  // -------------------------------------------------------------------------
  // B1 - THE DAY OF THE RATE THAT WAS CLEARED ON PURPOSE.
  //
  //   The day of the rate is OPTIONAL for a row that is in ZAR only: the
  //   reader may clear the rate and the day on purpose - and the write then
  //   carries usd_zar_rate NULL and rate_date NULL.  A day that is PARTIAL is
  //   not a day at all and it is refused - but a day that was CLEARED is no
  //   day either, and it is NOT refused: the reader asked for it.
  //
  //   THE CLEAR IS NOT A PARTIAL DAY
  //     The control of the browser is EMPTY after the clear and it does NOT
  //     carry the bad input - the clear is a clear and not a half-typed day.
  // -------------------------------------------------------------------------
  test('B1: the rate and the day that are cleared ON PURPOSE are saved - the write carries NULL', async ({
    context,
    page,
  }) => {
    const state = stateWithMoney('operations');

    // THE ROW OF ZAR ONLY THAT CARRIES A RATE AND A DAY
    const row = state.financials.find((financial) => financial.leg_id === LEG_MONEY);

    if (!row) throw new Error('The money of leg 1 is not in the fake.');

    row.usd_zar_rate = '18.25';
    row.rate_date = '2030-01-01';
    row.rate_source = 'E2E mocked rate source';

    await installMock(context, state);
    await signIn(page);

    await openMoney(page, 1);

    await moneySection(page, 1).getByRole('button', { name: /^edit$/i }).click();

    const form = moneyForm(page, 1, 'edit');

    // THE RATE AND THE DAY ARE THERE
    await expect(form.locator('input[name="usd_zar_rate"]')).toHaveValue('18.25');
    await expect(form.locator('input[name="rate_date"]')).toHaveValue('2030-01-01');

    // AND THE READER CLEARS THEM ON PURPOSE - the control of the day is EMPTY
    // and it carries NO bad input: a clear is not a partial day.  The DAY is
    // cleared with the KEYBOARD of the reader - the rate is a number and it
    // is cleared as a number.
    await form.locator('input[name="usd_zar_rate"]').fill('');
    await clearStoredDateWithKeyboard(page, form.locator('input[name="rate_date"]'));

    await expect(form.locator('input[name="rate_date"]')).toHaveValue('');
    expect(
      await form
        .locator('input[name="rate_date"]')
        .evaluate((node) => (node as HTMLInputElement).validity.badInput),
    ).toBe(false);

    // THE SAVE GOES OUT
    await moneyForm(page, 1, 'edit').getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'leg_financials').length).toBe(1);

    // AND THE WRITE CARRIES THE TWO NULLs
    const body = patchCallsOf(state, 'leg_financials')[0].body as Record<string, unknown>;

    expect(body.usd_zar_rate).toBeNull();
    expect(body.rate_date).toBeNull();

    // AND THE DAY OF THE CALENDAR NEVER REFUSED THE SAVE
    await expect(page.getByRole('alert').filter({ hasText: /day of the calendar/i })).toHaveCount(0);
  });

  // -------------------------------------------------------------------------
  // B2 - THE FORM THAT IS SENT IS THE FORM THAT STAYS.
  //
  //   While a save is on its way the reader may NOT close the form that was
  //   sent and may NOT open another form: the refusal of the server has to
  //   land in the form that the reader is looking at, and the answer of the
  //   server may never land in the form of another leg.
  // -------------------------------------------------------------------------
  test('B2: the form of the load is INERT while its save is on its way - the refusal lands in that form', async ({
    context,
    page,
  }) => {
    const state = stateWithMoney('operations');

    state.patchRefusal = LOAD_REFUSAL;

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_MONEY.id);

    await loadEditButton(page).click();

    const form = page.locator(FORM.loadEdit);

    await expect(form).toBeVisible();

    await form.locator('input[name="depot"]').fill('Durban');

    const release = holdWrites(state);

    await form.getByRole('button', { name: /^save$/i }).click();
    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(1);

    // THE CANCEL IS INERT - the form of the load stays open
    await form.getByRole('button', { name: /^cancel$/i }).click();
    await expect(form).toBeVisible();

    release();

    // THE REFUSAL OF THE SERVER IS SHOWN IN THAT FORM
    await expect(form.getByRole('alert')).toHaveText(LOAD_REFUSAL);
  });

  test('B2: the form of the money is INERT while its save is on its way - the refusal lands in that form', async ({
    context,
    page,
  }) => {
    const state = stateWithMoney('finance');

    state.patchRefusal = REFUSAL;

    await installMock(context, state);
    await signIn(page);

    await openMoney(page, 1);

    await moneySection(page, 1).getByRole('button', { name: /^edit$/i }).click();

    const form = moneyForm(page, 1, 'edit');

    await form.locator('input[name="transporter_cost"]').fill('16000.00');

    const release = holdWrites(state);

    await form.getByRole('button', { name: /^save$/i }).click();
    await expect.poll(() => patchCallsOf(state, 'leg_financials').length).toBe(1);

    // THE CANCEL IS INERT - the form of the money stays open
    await form.getByRole('button', { name: /^cancel$/i }).click();
    await expect(form).toBeVisible();

    // AND THE MONEY OF ANOTHER LEG MAY NOT BE OPENED
    await moneySection(page, 3).getByRole('button', { name: /^edit$/i }).click();
    await expect(moneyForm(page, 3, 'edit')).toHaveCount(0);

    release();

    // THE REFUSAL OF THE SERVER IS SHOWN IN THE FORM OF LEG 1
    await expect(form.getByRole('alert')).toHaveText(REFUSAL);
  });

  // -------------------------------------------------------------------------
  // B4 - THE FORM OF ANOTHER LEG MAY NOT BE OPENED WHILE A SAVE IS ON ITS WAY.
  //
  //   The save of the money of leg 1 is on its way and the reader opens the
  //   money of leg 3: NOTHING may open - and when the save of leg 1 ends,
  //   the form of leg 1 closes and NOTHING else is lost.
  // -------------------------------------------------------------------------
  test('B4: the money of leg 3 may NOT be opened while the save of leg 1 is on its way', async ({
    context,
    page,
  }) => {
    const state = stateWithMoney('operations');

    await installMock(context, state);
    await signIn(page);

    await openMoney(page, 1);

    await moneySection(page, 1).getByRole('button', { name: /^edit$/i }).click();

    const form = moneyForm(page, 1, 'edit');

    await form.locator('input[name="transporter_cost"]').fill('16000.00');

    const release = holdWrites(state);

    await form.getByRole('button', { name: /^save$/i }).click();
    await expect.poll(() => patchCallsOf(state, 'leg_financials').length).toBe(1);

    // THE MONEY OF LEG 3 MAY NOT OPEN
    await moneySection(page, 3).getByRole('button', { name: /^edit$/i }).click();
    await expect(moneyForm(page, 3, 'edit')).toHaveCount(0);

    release();

    // THE SAVE OF LEG 1 ENDS AND ITS FORM CLOSES
    await expect(moneyForm(page, 1, 'edit')).toHaveCount(0);
    expect(patchCallsOf(state, 'leg_financials')).toHaveLength(1);
  });

  // -------------------------------------------------------------------------
  // C1 - THE EDIT THAT IS OPENED AGAIN.
  //
  //   The reader opens the Edit of the row, types a value and opens the Edit
  //   of the SAME row again: the work of the reader may NOT be thrown away -
  //   the Save has to send what was typed and the screen may not say that
  //   nothing was saved.
  // -------------------------------------------------------------------------
  test('C1: the Edit that is opened AGAIN on the same row keeps the draft of the reader', async ({
    context,
    page,
  }) => {
    const state = stateWithMoney('operations');

    await installMock(context, state);
    await signIn(page);

    await openMoney(page, 1);

    await moneySection(page, 1).getByRole('button', { name: /^edit$/i }).click();

    const form = moneyForm(page, 1, 'edit');

    await form.locator('input[name="transporter_cost"]').fill('16000.00');

    // THE EDIT OF THE SAME ROW AGAIN - a REAL click on the button of the
    // row that is still on the screen: the button of the row is not the
    // button of the form, and the click of the reader reaches the guard of
    // the application, which keeps the work of the reader.
    await moneySection(page, 1).getByRole('button', { name: /^edit$/i }).click();

    // THE FORM IS STILL THE FORM OF THE ROW - and it still holds the value.
    await expect(moneyForm(page, 1, 'edit')).toHaveCount(1);
    await expect(moneyForm(page, 1, 'edit').locator('input[name="transporter_cost"]')).toHaveValue(
      '16000.00',
    );

    await moneyForm(page, 1, 'edit').getByRole('button', { name: /^save$/i }).click();

    // THE PATCH IS ON ITS WAY WHEN THE CLICK RETURNS - the log of the fake is
    // waited for before the log is read.
    await expect.poll(() => patchCallsOf(state, 'leg_financials').length).toBe(1);

    // THE VALUE THAT WAS TYPED WENT OUT
    const calls = patchCallsOf(state, 'leg_financials');

    expect(calls).toHaveLength(1);
    expect((calls[0].body as Record<string, unknown>).transporter_cost).toBe('16000.00');

    // AND THE SCREEN DID NOT SAY THAT NOTHING WAS SAVED
    await expect(page.getByRole('alert').filter({ hasText: 'No change was saved.' })).toHaveCount(0);
  });
});
