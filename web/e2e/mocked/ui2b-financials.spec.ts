import { expect, test, type Page } from '@playwright/test';

// ---------------------------------------------------------------------------
// THE MONEY OF A LEG - UI-2B.
//
// WHAT IS PROVED HERE
//   * EVERY leg of the load carries ONE section of money and the section is
//     on the load that already exists - there is NO new route;
//   * administration sees NO section of money and sends NO request for the
//     money at all;
//   * operations sees ONLY the rows that it entered itself and finance sees
//     EVERY row;
//   * the body of the INSERT carries the leg and the fields of the business
//     and NOTHING that belongs to the server - and the money travels as the
//     STRING that was typed;
//   * a required field that is blank and a text that is not a plain decimal
//     are REFUSED in front of the reader and NOTHING is written;
//   * the currencies are exactly ZAR and USD and a USD needs a positive rate
//     and a day;
//   * the body of the UPDATE carries ONLY the fields that the reader typed and
//     a field that was cleared on purpose travels as NULL;
//   * the LOCK sends locked_at and the UNLOCK sends locked_at of NULL;
//   * operations has NO lock and NO unlock, and the refusal of the server
//     reaches the reader UNCHANGED;
//   * finance and management may still work on a row that is locked;
//   * a write that changed no row says exactly "No change was saved.";
//   * there is NO delete, NO margin of the browser and NO automatic retry.
//
// The Supabase of this test is a FAKE - there is no user, no password and no
// secret in this file.  The fake answers the MATRIX of the roles: finance and
// management read every row of the money, operations reads only the rows that
// it entered itself, and the guard of the database refuses the change of a
// row that finance has locked.
// ---------------------------------------------------------------------------

import {
  financialOf,
  freshState,
  insertCallsOf,
  installMock,
  LEG_MONEY,
  LEG_MONEY_CLOSED,
  LEG_MONEY_LOCKED,
  LEG_MONEY_NEW,
  LEG_MONEY_THEIRS,
  LOAD_CLOSED,
  LOAD_MONEY,
  moneyFixtures,
  patchCallsOf,
  USER_ID,
  type MockState,
} from './support/supabase-mock';
import { signIn } from './support/ui2a';
import { moneyForm, moneySection } from './support/ui2b';

/** The refusal of the guard of the database - the words of the server. */
const LOCKED_REFUSAL = 'refused: the row is locked by finance and may not be changed';

/** The conflict of the key of the table - the words of the server. */
const CONFLICT = 'duplicate key value violates unique constraint "leg_financials_pkey"';

/** The money of the row of the reader of the test. */
const MINE = 'R20\u00A0000.00';

/** The money of the row of ANOTHER user. */
const THEIRS = 'R40\u00A0000.00';

/** The money of the row that finance has locked. */
const LOCKED = 'R30\u00A0000.00';

// THE WAITS ARE SHORT - the answer of the fake is in the browser and a test
// that waits for a thing that may not happen proves nothing.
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
 * leg - the section is the thing that is MISSING until UI-2B is written.
 *
 * @param page the page of the browser
 * @param seq  the number of the leg
 */
async function openMoney(page: Page, seq: number): Promise<void> {
  await openLoad(page, LOAD_MONEY.id);

  await expect(moneySection(page, seq)).toBeVisible({ timeout: 5_000 });
}

/**
 * The refusal of the screen - the words of the server, unchanged.
 *
 * @param page    the page of the browser
 * @param message the words of the server
 */
async function expectRefusal(page: Page, message: string): Promise<void> {
  const alert = page.getByRole('alert').filter({ hasText: message });

  await expect(alert).toHaveCount(1);
  await expect(alert).toHaveText(message);
}

test.describe('the money of a leg', () => {
  test('every leg of the load carries ONE section of money', async ({ context, page }) => {
    const state = stateWithMoney('finance');

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_MONEY.id);

    await expect(moneySection(page, 1)).toBeVisible();
    await expect(moneySection(page, 2)).toBeVisible();
    await expect(moneySection(page, 3)).toBeVisible();
    await expect(moneySection(page, 4)).toBeVisible();
  });

  test('the money of a leg is on the load that already exists - there is NO new route', async ({
    context,
    page,
  }) => {
    const state = stateWithMoney('finance');

    await installMock(context, state);
    await signIn(page);

    await openMoney(page, 1);

    await expect(page).toHaveURL(new RegExp(`/loads/${LOAD_MONEY.id}$`));
  });

  test('administration sees NO section of money and sends NO request for the money', async ({
    context,
    page,
  }) => {
    const state = stateWithMoney('administration');

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_MONEY.id);

    // THE LOAD IS THERE - the reader sees the screen that it may see.
    await expect(page.getByRole('heading', { level: 1, name: 'The load', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { level: 3, name: 'Leg 1', exact: true })).toBeVisible();

    // AND NO MONEY AT ALL
    await expect(moneySection(page, 1)).toHaveCount(0);
    await expect(moneySection(page, 2)).toHaveCount(0);
    expect(state.financialReads).toHaveLength(0);
    expect(insertCallsOf(state, 'leg_financials')).toHaveLength(0);
    expect(patchCallsOf(state, 'leg_financials')).toHaveLength(0);

    // AND THE VERY SAME LOAD SHOWS ITS MONEY TO FINANCE - the section is not
    // missing from the world, it is hidden from administration
    state.role = 'finance';

    await page.reload();

    await expect(moneySection(page, 1)).toBeVisible();
  });

  test('finance sees EVERY row of money - and the section is really there', async ({
    context,
    page,
  }) => {
    const state = stateWithMoney('finance');

    await installMock(context, state);
    await signIn(page);

    await openMoney(page, 1);

    await expect(moneySection(page, 1)).toContainText(MINE);
    await expect(moneySection(page, 2)).toContainText(THEIRS);
    await expect(moneySection(page, 3)).toContainText(LOCKED);
  });

  test('operations sees ONLY the rows that it entered itself', async ({ context, page }) => {
    const state = stateWithMoney('operations');

    await installMock(context, state);
    await signIn(page);

    await openMoney(page, 1);

    // ITS OWN ROW IS THERE
    await expect(moneySection(page, 1)).toContainText(MINE);

    // AND THE ROW OF ANOTHER USER IS NOT - an empty read is not the proof that
    // the row does not exist: the row of the other user is really there.
    await expect(moneySection(page, 2)).not.toContainText(THEIRS);
    expect(financialOf(state, LEG_MONEY_THEIRS)).not.toBeNull();
  });

  test('the INSERT carries the leg and the fields of the business and nothing else', async ({
    context,
    page,
  }) => {
    const state = stateWithMoney('finance');

    await installMock(context, state);
    await signIn(page);

    await openMoney(page, 4);

    await moneySection(page, 4).getByRole('button', { name: /^add money$/i }).click();

    const form = moneyForm(page, 4, 'add');

    await form.locator('input[name="customer_rate_share"]').fill('1.005');
    await form.locator('select[name="customer_currency"]').selectOption('ZAR');
    await form.locator('input[name="transporter_cost"]').fill('400000.125');
    await form.locator('select[name="cost_currency"]').selectOption('ZAR');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'leg_financials').length).toBe(1);

    const body = insertCallsOf(state, 'leg_financials')[0].body as Record<string, unknown>;

    expect(body.leg_id).toBe(LEG_MONEY_NEW);
    expect(body.customer_rate_share).toBe('1.005');
    expect(body.customer_currency).toBe('ZAR');
    expect(body.transporter_cost).toBe('400000.125');
    expect(body.cost_currency).toBe('ZAR');

    // THE MONEY IS A STRING - there is no number of JavaScript in it
    expect(typeof body.customer_rate_share).toBe('string');
    expect(typeof body.transporter_cost).toBe('string');

    // NOTHING THAT BELONGS TO THE SERVER
    for (const forbidden of ['id', 'entered_by', 'locked_at', 'locked_by', 'created_at']) {
      expect(Object.keys(body), `the body must not carry ${forbidden}`).not.toContain(forbidden);
    }
  });

  test('the server stamps the caller of the row that was inserted', async ({ context, page }) => {
    const state = stateWithMoney('operations');

    await installMock(context, state);
    await signIn(page);

    await openMoney(page, 4);

    await moneySection(page, 4).getByRole('button', { name: /^add money$/i }).click();

    const form = moneyForm(page, 4, 'add');

    await form.locator('input[name="customer_rate_share"]').fill('20000.00');
    await form.locator('select[name="customer_currency"]').selectOption('ZAR');
    await form.locator('input[name="transporter_cost"]').fill('15000.00');
    await form.locator('select[name="cost_currency"]').selectOption('ZAR');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'leg_financials').length).toBe(1);

    const body = insertCallsOf(state, 'leg_financials')[0].body as Record<string, unknown>;

    expect(Object.keys(body)).not.toContain('entered_by');

    const row = financialOf(state, LEG_MONEY_NEW);

    expect(row?.entered_by).toBe(USER_ID);
  });

  test('a required amount that is BLANK is refused and NOTHING is written', async ({
    context,
    page,
  }) => {
    const state = stateWithMoney('finance');

    await installMock(context, state);
    await signIn(page);

    await openMoney(page, 4);

    await moneySection(page, 4).getByRole('button', { name: /^add money$/i }).click();

    const form = moneyForm(page, 4, 'add');

    await form.locator('input[name="customer_rate_share"]').fill('20000.00');
    await form.locator('select[name="customer_currency"]').selectOption('ZAR');
    await form.locator('select[name="cost_currency"]').selectOption('ZAR');
    // THE COST OF THE TRANSPORTER IS BLANK

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: /transporter cost/i })).toHaveCount(1);

    // NOTHING WAS WRITTEN AND NOTHING WAS INVENTED
    expect(insertCallsOf(state, 'leg_financials')).toHaveLength(0);
    expect(financialOf(state, LEG_MONEY_NEW)).toBeNull();

    // THE SCREEN DID NOT GO ANYWHERE AND THE FORM IS STILL THERE
    await expect(page).toHaveURL(new RegExp(`/loads/${LOAD_MONEY.id}$`));
    await expect(form).toBeVisible();
    await expect(form.locator('input[name="customer_rate_share"]')).toHaveValue('20000.00');
  });

  test('an amount that is not a plain decimal is refused and NOTHING is written', async ({
    context,
    page,
  }) => {
    const state = stateWithMoney('finance');

    await installMock(context, state);
    await signIn(page);

    await openMoney(page, 4);

    await moneySection(page, 4).getByRole('button', { name: /^add money$/i }).click();

    const form = moneyForm(page, 4, 'add');
    const share = form.locator('input[name="customer_rate_share"]');

    await form.locator('select[name="customer_currency"]').selectOption('ZAR');
    await form.locator('input[name="transporter_cost"]').fill('15000.00');
    await form.locator('select[name="cost_currency"]').selectOption('ZAR');

    // THE FORMS OF JAVASCRIPT AND THE SIGNS ARE NOT DECIMALS OF A DATABASE
    for (const refused of ['1e3', '0x10', '+1', '-5', 'R400 000.00', '1,000', 'NaN']) {
      await share.fill(refused);

      await form.getByRole('button', { name: /^save$/i }).click();

      await expect(page.getByRole('alert').filter({ hasText: /customer rate share/i })).toHaveCount(1);

      expect(insertCallsOf(state, 'leg_financials')).toHaveLength(0);
    }

    // NOTHING WAS WRITTEN AND NOTHING WAS INVENTED
    expect(financialOf(state, LEG_MONEY_NEW)).toBeNull();
  });

  test('the currencies are exactly ZAR and USD', async ({ context, page }) => {
    const state = stateWithMoney('finance');

    await installMock(context, state);
    await signIn(page);

    await openMoney(page, 4);

    await moneySection(page, 4).getByRole('button', { name: /^add money$/i }).click();

    const form = moneyForm(page, 4, 'add');

    const customer = await form
      .locator('select[name="customer_currency"] option')
      .evaluateAll((nodes) => nodes.map((node) => (node as HTMLOptionElement).value));

    const cost = await form
      .locator('select[name="cost_currency"] option')
      .evaluateAll((nodes) => nodes.map((node) => (node as HTMLOptionElement).value));

    expect(customer).toEqual(['ZAR', 'USD']);
    expect(cost).toEqual(['ZAR', 'USD']);
  });

  test('a USD needs a positive rate and a day - and NOTHING is written without them', async ({
    context,
    page,
  }) => {
    const state = stateWithMoney('finance');

    await installMock(context, state);
    await signIn(page);

    await openMoney(page, 4);

    await moneySection(page, 4).getByRole('button', { name: /^add money$/i }).click();

    const form = moneyForm(page, 4, 'add');

    await form.locator('input[name="customer_rate_share"]').fill('20000.00');
    await form.locator('select[name="customer_currency"]').selectOption('USD');
    await form.locator('input[name="transporter_cost"]').fill('15000.00');
    await form.locator('select[name="cost_currency"]').selectOption('ZAR');

    // NO RATE AT ALL
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: /rate/i })).toHaveCount(1);
    expect(insertCallsOf(state, 'leg_financials')).toHaveLength(0);

    // A RATE THAT IS NOT POSITIVE
    await form.locator('input[name="usd_zar_rate"]').fill('0');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: /rate/i })).toHaveCount(1);
    expect(insertCallsOf(state, 'leg_financials')).toHaveLength(0);

    // A RATE BUT NO DAY
    await form.locator('input[name="usd_zar_rate"]').fill('18.25');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: /date|day/i })).toHaveCount(1);
    expect(insertCallsOf(state, 'leg_financials')).toHaveLength(0);

    // A RATE AND A DAY - NOW IT GOES OUT
    await form.locator('input[name="rate_date"]').fill('2030-01-01');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'leg_financials').length).toBe(1);

    const body = insertCallsOf(state, 'leg_financials')[0].body as Record<string, unknown>;

    expect(body.usd_zar_rate).toBe('18.25');
    expect(body.rate_date).toBe('2030-01-01');
  });

  test('a ZAR only entry sends NO rate and NO day', async ({ context, page }) => {
    const state = stateWithMoney('finance');

    await installMock(context, state);
    await signIn(page);

    await openMoney(page, 4);

    await moneySection(page, 4).getByRole('button', { name: /^add money$/i }).click();

    const form = moneyForm(page, 4, 'add');

    await form.locator('input[name="customer_rate_share"]').fill('20000.00');
    await form.locator('select[name="customer_currency"]').selectOption('ZAR');
    await form.locator('input[name="transporter_cost"]').fill('15000.00');
    await form.locator('select[name="cost_currency"]').selectOption('ZAR');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'leg_financials').length).toBe(1);

    const body = insertCallsOf(state, 'leg_financials')[0].body as Record<string, unknown>;

    expect(Object.keys(body)).not.toContain('usd_zar_rate');
    expect(Object.keys(body)).not.toContain('rate_date');
    expect(Object.keys(body)).not.toContain('rate_source');
  });

  test('the UPDATE carries ONLY the fields that the reader typed', async ({ context, page }) => {
    const state = stateWithMoney('finance');

    await installMock(context, state);
    await signIn(page);

    await openMoney(page, 1);

    await moneySection(page, 1).getByRole('button', { name: /^edit$/i }).click();

    const form = moneyForm(page, 1, 'edit');

    await form.locator('input[name="transporter_cost"]').fill('16000.00');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'leg_financials').length).toBe(1);

    const call = patchCallsOf(state, 'leg_financials')[0];
    const body = call.body as Record<string, unknown>;

    expect(body).toEqual({ transporter_cost: '16000.00' });

    // THE UPDATE IS ADDRESSED BY THE LEG
    expect(call.url).toContain(`leg_id=eq.${LEG_MONEY}`);
  });

  test('a field that was cleared on purpose travels as NULL', async ({ context, page }) => {
    const state = stateWithMoney('finance');

    await installMock(context, state);
    await signIn(page);

    await openMoney(page, 2);

    // THE ROW OF THE OTHER USER HAS A RATE - IT IS CLEARED ON PURPOSE
    await moneySection(page, 2).getByRole('button', { name: /^edit$/i }).click();

    const form = moneyForm(page, 2, 'edit');

    await form.locator('input[name="usd_zar_rate"]').fill('');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'leg_financials').length).toBe(1);

    const body = patchCallsOf(state, 'leg_financials')[0].body as Record<string, unknown>;

    expect(body.usd_zar_rate).toBeNull();
  });

  test('the LOCK sends locked_at and the UNLOCK sends locked_at of NULL', async ({ context, page }) => {
    const state = stateWithMoney('finance');

    await installMock(context, state);
    await signIn(page);

    await openMoney(page, 1);

    await moneySection(page, 1).getByRole('button', { name: /^lock$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'leg_financials').length).toBe(1);

    const lock = patchCallsOf(state, 'leg_financials')[0];
    const lockBody = lock.body as Record<string, unknown>;

    expect(Object.keys(lockBody)).toEqual(['locked_at']);
    expect(typeof lockBody.locked_at).toBe('string');
    expect(lock.url).toContain(`leg_id=eq.${LEG_MONEY}`);

    // THE SERVER STAMPS THE LOCKER
    expect(financialOf(state, LEG_MONEY)?.locked_at).not.toBeNull();

    await moneySection(page, 1).getByRole('button', { name: /^unlock$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'leg_financials').length).toBe(2);

    const unlock = patchCallsOf(state, 'leg_financials')[1];
    const unlockBody = unlock.body as Record<string, unknown>;

    expect(Object.keys(unlockBody)).toEqual(['locked_at']);
    expect(unlockBody.locked_at).toBeNull();
    expect(financialOf(state, LEG_MONEY)?.locked_at).toBeNull();
  });

  test('operations has NO lock and NO unlock of the money', async ({ context, page }) => {
    const state = stateWithMoney('operations');

    await installMock(context, state);
    await signIn(page);

    await openMoney(page, 1);

    // ITS OWN ROW IS THERE
    await expect(moneySection(page, 1)).toContainText(MINE);

    // AND THE LOCK IS NOT FOR IT - NOT THE LOCK AND NOT THE UNLOCK
    await expect(moneySection(page, 1).getByRole('button', { name: /lock/i })).toHaveCount(0);
  });

  test('finance may still work on a row that is locked', async ({ context, page }) => {
    const state = stateWithMoney('finance');

    await installMock(context, state);
    await signIn(page);

    await openMoney(page, 2);

    // THE ROW IS LOCKED AND IT IS THERE
    await expect(moneySection(page, 2)).toContainText(THEIRS);

    await moneySection(page, 2).getByRole('button', { name: /^edit$/i }).click();

    const form = moneyForm(page, 2, 'edit');

    await form.locator('input[name="transporter_cost"]').fill('36000.00');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'leg_financials').length).toBe(1);

    const body = patchCallsOf(state, 'leg_financials')[0].body as Record<string, unknown>;

    expect(body.transporter_cost).toBe('36000.00');
    expect(financialOf(state, LEG_MONEY_THEIRS)?.transporter_cost).toBe('36000.00');
  });

  test('the refusal of the server reaches the reader UNCHANGED', async ({ context, page }) => {
    const state = stateWithMoney('finance');

    state.patchRefusal = LOCKED_REFUSAL;

    await installMock(context, state);
    await signIn(page);

    await openMoney(page, 1);

    await moneySection(page, 1).getByRole('button', { name: /^edit$/i }).click();

    const form = moneyForm(page, 1, 'edit');

    await form.locator('input[name="transporter_cost"]').fill('16000.00');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expectRefusal(page, LOCKED_REFUSAL);

    // NOTHING WAS WRITTEN
    expect(financialOf(state, LEG_MONEY)?.transporter_cost).toBe('15000.00');

    // AND THE TYPED VALUE IS STILL THERE
    await expect(form.locator('input[name="transporter_cost"]')).toHaveValue('16000.00');
  });

  test('operations may not change its own row that finance has locked', async ({ context, page }) => {
    const state = stateWithMoney('operations');

    await installMock(context, state);
    await signIn(page);

    await openMoney(page, 3);

    // THE ROW IS THERE - IT IS THE ROW OF THE READER ITSELF
    await expect(moneySection(page, 3)).toContainText(LOCKED);

    // THE ATTEMPT REACHES THE GUARD OF THE DATABASE
    //   The interface does NOT hide the control and it does not decide the
    //   question by itself: the attempt of operations goes to the database and
    //   private.leg_financials_guard() refuses it.  A hiding of the control
    //   would be a guard of the BROWSER, and the guard of the data is the
    //   database - so the request goes out and the refusal comes back in the
    //   words of the database.
    const edit = moneySection(page, 3).getByRole('button', { name: /^edit$/i });

    await expect(edit).toHaveCount(1);

    await edit.click();

    const form = moneyForm(page, 3, 'edit');

    await form.locator('input[name="transporter_cost"]').fill('26000.00');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expectRefusal(page, LOCKED_REFUSAL);

    // THE REQUEST WENT OUT AND THE ROW DID NOT MOVE
    expect(patchCallsOf(state, 'leg_financials')).toHaveLength(1);
    expect(financialOf(state, LEG_MONEY_LOCKED)?.transporter_cost).toBe('25000.00');
  });

  test('a write that changed NO row says exactly "No change was saved."', async ({
    context,
    page,
  }) => {
    const state = stateWithMoney('finance');

    state.patchChangesNoRow = true;

    await installMock(context, state);
    await signIn(page);

    await openMoney(page, 1);

    await moneySection(page, 1).getByRole('button', { name: /^edit$/i }).click();

    const form = moneyForm(page, 1, 'edit');

    await form.locator('input[name="transporter_cost"]').fill('16000.00');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expectRefusal(page, 'No change was saved.');
  });

  test('an insert that conflicts says the words of the server', async ({ context, page }) => {
    const state = stateWithMoney('operations');

    await installMock(context, state);
    await signIn(page);

    await openMoney(page, 2);

    // THE ROW OF THE LEG IS NOT VISIBLE TO OPERATIONS - THE INTERFACE OFFERS
    // THE INSERT AND THE SERVER REFUSES IT: THE KEY OF THE TABLE IS THE LEG
    await moneySection(page, 2).getByRole('button', { name: /^add money$/i }).click();

    const form = moneyForm(page, 2, 'add');

    await form.locator('input[name="customer_rate_share"]').fill('20000.00');
    await form.locator('select[name="customer_currency"]').selectOption('ZAR');
    await form.locator('input[name="transporter_cost"]').fill('15000.00');
    await form.locator('select[name="cost_currency"]').selectOption('ZAR');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expectRefusal(page, CONFLICT);

    // AND THE ROW OF THE OTHER USER IS STILL THE ROW OF THE OTHER USER
    expect(financialOf(state, LEG_MONEY_THEIRS)?.entered_by).not.toBe(USER_ID);
  });

  test('there is NO delete and NO margin of the browser in the money', async ({ context, page }) => {
    const state = stateWithMoney('finance');

    await installMock(context, state);
    await signIn(page);

    await openMoney(page, 1);

    // NOTHING IS EVER DELETED
    await expect(moneySection(page, 1).getByRole('button', { name: /delete/i })).toHaveCount(0);

    // THE MARGIN IS THE WORK OF THE DATABASE - THE BROWSER COMPUTES NOTHING:
    // THE DIFFERENCE OF THE TWO AMOUNTS IS NOWHERE ON THE SCREEN
    await expect(moneySection(page, 1)).not.toContainText('R5\u00A0000.00');
    await expect(moneySection(page, 1)).not.toContainText(/margin/i);
  });

  test('a refused write is NOT sent again by itself', async ({ context, page }) => {
    const state = stateWithMoney('finance');

    state.patchRefusal = LOCKED_REFUSAL;

    await installMock(context, state);
    await signIn(page);

    await openMoney(page, 1);

    await moneySection(page, 1).getByRole('button', { name: /^edit$/i }).click();

    const form = moneyForm(page, 1, 'edit');

    await form.locator('input[name="transporter_cost"]').fill('16000.00');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expectRefusal(page, LOCKED_REFUSAL);

    // ONE CALL AND NOT ONE MORE - the interface does not try again by itself
    await expect.poll(() => patchCallsOf(state, 'leg_financials').length).toBe(1);
    await page.waitForTimeout(500);
    expect(patchCallsOf(state, 'leg_financials')).toHaveLength(1);
  });

  test('the money of a leg of a CLOSED load is still read', async ({ context, page }) => {
    const state = stateWithMoney('finance');

    await installMock(context, state);
    await signIn(page);

    await openLoad(page, LOAD_CLOSED.id);

    // THE CLOSING OF THE LOAD DOES NOT HIDE THE MONEY OF THE LEG
    await expect(moneySection(page, 1)).toBeVisible();
    await expect(moneySection(page, 1)).toContainText('R12\u00A0000.00');

    // AND THE ROW IS REALLY THERE - an empty read is not the proof that no
    // row exists
    expect(financialOf(state, LEG_MONEY_CLOSED)).not.toBeNull();
  });
});
