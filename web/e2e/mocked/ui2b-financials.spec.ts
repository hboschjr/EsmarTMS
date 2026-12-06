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
//   * the money of a leg wears the currency of the money - a dollar is shown
//     with its own currency and never with the sign of the rand;
//   * a form of the money that is opened may NOT make the save of the load
//     carry a value that the reader did NOT type;
//   * a value that the server refused goes out on a retry that touches
//     NOTHING;
//   * a rate date that is not a day is refused and NOTHING is written;
//   * a save of the money that changed nothing is NOT a success;
//   * a lock and an unlock close the form of the money that was open;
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
  holdTable,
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
import { signIn, FORM, loadEditButton } from './support/ui2a';
import { moneyForm, moneySection } from './support/ui2b';

/** The refusal of the guard of the database - the words of the server. */
const LOCKED_REFUSAL = 'refused: the row is locked by finance and may not be changed';

/** The conflict of the key of the table - the words of the server. */
const CONFLICT = 'duplicate key value violates unique constraint "leg_financials_pkey"';

/** The money of the row of the reader of the test - it is in RAND. */
const MINE = 'R20\u00A0000.00';

/**
 * The money of the row of ANOTHER user - the row is in DOLLARS and a dollar
 * wears ITS OWN currency: "USD 40 000.00" and never "R40 000.00".
 */
const THEIRS = 'USD 40\u00A0000.00';

/** The cost of the transporter of the row of ANOTHER user - also in dollars. */
const THEIRS_COST = 'USD 35\u00A0000.00';

/** The money of the row that finance has locked - it is in RAND. */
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

  // THE MONEY OF A LEG WEARS THE CURRENCY OF THE MONEY - DENNIS 15e, M1.
  //
  //   The money of a leg carries TWO currencies: the currency of the share of
  //   the customer and the currency of the cost of the transporter.  An amount
  //   in a foreign currency is shown with ITS OWN currency - "USD 40 000.00" -
  //   and never with the sign of the rand: a dollar that wears the "R" of
  //   South Africa is a lie that the reader cannot see through.
  //
  //   The row of ANOTHER user is in DOLLARS - both of its amounts - and the
  //   rand keeps its own sign.
  test('the money of a leg wears the currency of the money', async ({ context, page }) => {
    const state = stateWithMoney('finance');

    await installMock(context, state);
    await signIn(page);

    await openMoney(page, 1);

    // THE ROW IN DOLLARS - the share of the customer AND the cost of the
    // transporter, each of them with its own currency.
    await expect(moneySection(page, 2)).toContainText(THEIRS);
    await expect(moneySection(page, 2)).toContainText(THEIRS_COST);

    // AND NOT THE SIGN OF THE RAND - the row of the other user is in dollars
    // and the reader may not see a rand in it.
    await expect(moneySection(page, 2)).not.toContainText('R40\u00A0000.00');
    await expect(moneySection(page, 2)).not.toContainText('R35\u00A0000.00');

    // THE ROW IN RAND - the sign of South Africa stays where it is.
    await expect(moneySection(page, 1)).toContainText(MINE);
    await expect(moneySection(page, 1)).toContainText('R15\u00A0000.00');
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

  // A CLEAR ON PURPOSE IS A NULL - AND IT IS THE ROW OF RAND.
  //
  //   The row of DOLLARS is NOT the row of this case: a USD row NEEDS a rate
  //   and the CHECK of the database refuses the clear of it.  The fake of the
  //   tests does not carry that CHECK, so a clear of the rate of a USD row
  //   would be a GREEN that says nothing - a false green.  The case of the
  //   clear is therefore the row of RAND: a rate of a row of ZAR is not
  //   needed and the clear of it is a legal clear.
  test('a field that was cleared on purpose travels as NULL', async ({ context, page }) => {
    const state = stateWithMoney('finance');

    await installMock(context, state);
    await signIn(page);

    await openMoney(page, 1);

    // THE ROW OF THE READER - IT IS IN RAND
    await moneySection(page, 1).getByRole('button', { name: /^edit$/i }).click();

    const form = moneyForm(page, 1, 'edit');

    const rate = form.locator('input[name="usd_zar_rate"]');

    // THE READER TYPES A RATE AND CLEARS IT ON PURPOSE
    await rate.fill('18.25');
    await rate.fill('');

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

  // THE FORM OF THE MONEY AND THE FLAG OF THE VALUE OF THE LOAD - DENNIS 15e,
  // M2.
  //
  //   The rule of the value of a load is the rule of UI-2A: the value goes
  //   out ONLY when the reader TYPED it.  The value that a form is PAINTED
  //   with is never a value that the reader typed - and a paint that builds
  //   the page again throws the typing of the reader away.
  //
  //   The form of the money of a leg builds the WHOLE page again - the form
  //   of the load with it.  The form of the load is then built with the value
  //   that the screen has CACHED, and the flag of the value is still the flag
  //   of the typing of the reader.  A save that changed only the reference
  //   would carry that cached value and REVERT the money of the other tab in
  //   silence - the reader never sees it happen.
  //
  //   The paint of the screen that reads the load from the server knows this
  //   and takes the flag with it.  The paint of the screen that is already on
  //   the page has to know it too.
  test('a money form that is opened may NOT make the save of the load carry a value that the reader did NOT type', async ({
    context,
    page,
  }) => {
    const state = stateWithMoney('management');

    await installMock(context, state);
    await signIn(page);

    await openMoney(page, 1);

    // THE EDIT OF THE LOAD - the reader opens it and types a value of his own.
    await loadEditButton(page).click();

    const form = page.locator(FORM.loadEdit);

    await expect(form.locator('input[name="load_value_zar"]')).toHaveValue('50000.00');

    await form.locator('input[name="load_value_zar"]').fill('45000.00');

    // ELSEWHERE - another tab saves a value of its own: the row of the fake
    // carries 60000.00 now and the screen of this tab still shows the old
    // one.
    state.loads = state.loads.map((load) =>
      load.id === LOAD_MONEY.id ? { ...load, load_value_zar: '60000.00' } : load,
    );

    // THE MONEY OF THE LEG - the reader opens the form of the money and the
    // page is built again from the screen that is cached.
    await moneySection(page, 1).getByRole('button', { name: /^edit$/i }).click();

    await expect(moneyForm(page, 1, 'edit')).toBeVisible();

    // THE READER CHANGES THE REFERENCE ALONE - and saves.
    await form.locator('input[name="customer_reference"]').fill('E2E-REF-OF-THE-MONEY-FORM');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(1);

    const body = patchCallsOf(state, 'loads')[0].body as Record<string, unknown>;

    // THE VALUE OF THE LOAD IS NOT IN THE BODY - the reader typed in the
    // field of the value BEFORE the form of the money was opened, and the
    // form of the load was built again with the value that the screen had
    // cached.  That value is NOT a value that the reader typed: it may not go
    // out, or the money of the other tab is reverted in silence.
    expect(Object.keys(body)).not.toContain('load_value_zar');

    expect(body.customer_reference).toBe('E2E-REF-OF-THE-MONEY-FORM');

    // AND THE MONEY OF THE OTHER TAB IS STILL THERE
    const row = state.loads.find((load) => load.id === LOAD_MONEY.id);

    expect(row?.load_value_zar).toBe('60000.00');
  });

  // THE SAME RULE AND THE OTHER WAYS OF THE PAINT - the form of a NEW row of
  // money and the form of the money that is closed again.  Every one of those
  // builds the page again, and every one of them may throw the typing of the
  // reader away.
  test('a money form that is opened and closed may NOT make the save of the load carry a value that the reader did NOT type', async ({
    context,
    page,
  }) => {
    const state = stateWithMoney('management');

    await installMock(context, state);
    await signIn(page);

    await openMoney(page, 4);

    // THE EDIT OF THE LOAD - the reader opens it and types a value of his own.
    await loadEditButton(page).click();

    const form = page.locator(FORM.loadEdit);

    await form.locator('input[name="load_value_zar"]').fill('45000.00');

    // ELSEWHERE - another tab saves a value of its own.
    state.loads = state.loads.map((load) =>
      load.id === LOAD_MONEY.id ? { ...load, load_value_zar: '60000.00' } : load,
    );

    // THE FORM OF A NEW ROW OF MONEY - and then it is closed again.
    await moneySection(page, 4).getByRole('button', { name: /^add money$/i }).click();

    await expect(moneyForm(page, 4, 'add')).toBeVisible();

    await moneyForm(page, 4, 'add').getByRole('button', { name: /^cancel$/i }).click();

    await expect(moneyForm(page, 4, 'add')).toHaveCount(0);

    // AND THEN THE EDIT OF THE MONEY OF ANOTHER LEG
    await moneySection(page, 1).getByRole('button', { name: /^edit$/i }).click();

    await expect(moneyForm(page, 1, 'edit')).toBeVisible();

    // THE READER CHANGES THE REFERENCE ALONE - and saves.
    await form.locator('input[name="customer_reference"]').fill('E2E-REF-OF-THE-MONEY-FORM');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(1);

    const body = patchCallsOf(state, 'loads')[0].body as Record<string, unknown>;

    expect(Object.keys(body)).not.toContain('load_value_zar');

    // AND THE MONEY OF THE OTHER TAB IS STILL THERE
    const row = state.loads.find((load) => load.id === LOAD_MONEY.id);

    expect(row?.load_value_zar).toBe('60000.00');
  });

  // THE REFUSAL OF THE SERVER AND THE RETRY OF THE MONEY - DENNIS 15e, M3.
  //
  //   A refusal of the SERVER is not a refusal of the form: the value was
  //   typed, it was a plain decimal and the write went out.  The server says
  //   no, the screen says the words of the server UNCHANGED, the form stays
  //   open and the value that was typed is still in the field.
  //
  //   The reader may then save the money AGAIN - and he may do it WITHOUT
  //   touching the field: no typing, no key and no click in the field.  The
  //   value of his draft is the value that he typed, and that value goes out
  //   as the STRING that he typed it.
  test('a value that the SERVER refused goes out on a retry of the money that touches NOTHING', async ({
    context,
    page,
  }) => {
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

    // THE SERVER DOES NOT REFUSE ANY MORE
    state.patchRefusal = null;

    // THE READER SAVES AGAIN - and he touches NOTHING: the field is not
    // filled, not typed in and not clicked.  The only thing that moves is
    // the button of the save.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'leg_financials').length).toBe(2);

    const body = patchCallsOf(state, 'leg_financials')[1].body as Record<string, unknown>;

    // THE VALUE THAT WAS TYPED GOES OUT - the STRING that was typed, byte for
    // byte, and NOT nothing at all: the paint of the refusal may not throw
    // the typing of the reader away.
    expect(typeof body.transporter_cost).toBe('string');
    expect(body.transporter_cost).toBe('16000.00');

    // AND THE MONEY OF THE LEG IS THE MONEY THAT WAS TYPED
    expect(financialOf(state, LEG_MONEY)?.transporter_cost).toBe('16000.00');
  });

  // THE DAY OF THE RATE - DENNIS 15e, S1.
  //
  //   The day of the rate is a DAY and not a text.  A day that is not a day
  //   is refused in front of the reader and NOTHING goes out: the money of a
  //   leg is never written with a day that the database did not ask for.
  test('a rate date that is not a day is refused and NOTHING is written', async ({ context, page }) => {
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
    await form.locator('input[name="usd_zar_rate"]').fill('18.25');

    // A DAY THAT IS NOT A DAY - the words are not a date and a date control
    // of the browser takes them not at all.
    await form.locator('input[name="rate_date"]').pressSequentially('not a day');

    await form.getByRole('button', { name: /^save$/i }).click();

    // THE READER IS TOLD THAT THE DAY IS REFUSED
    await expect(page.getByRole('alert').filter({ hasText: /date|day/i })).toHaveCount(1);

    // AND NOTHING WAS WRITTEN AND NOTHING WAS INVENTED
    expect(insertCallsOf(state, 'leg_financials')).toHaveLength(0);
    expect(financialOf(state, LEG_MONEY_NEW)).toBeNull();
  });

  // A SAVE THAT CHANGED NOTHING - DENNIS 15e, S2.
  //
  //   The reader opens the form of the money and he changes nothing: no
  //   typing, no key and no click in a field.  A write that changed NO row
  //   is NOT a success - the screen says exactly "No change was saved." and
  //   a write with no fields in it is not a write at all.
  test('a money Edit that is saved WITHOUT a change says exactly "No change was saved."', async ({
    context,
    page,
  }) => {
    const state = stateWithMoney('finance');

    await installMock(context, state);
    await signIn(page);

    await openMoney(page, 1);

    await moneySection(page, 1).getByRole('button', { name: /^edit$/i }).click();

    const form = moneyForm(page, 1, 'edit');

    // THE READER TOUCHES NOTHING - no fill, no key and no click in a field.
    await form.getByRole('button', { name: /^save$/i }).click();

    // THE READER IS TOLD THAT NOTHING WAS SAVED
    await expectRefusal(page, 'No change was saved.');

    // AND NO EMPTY WRITE WENT OUT - a write with no fields in it is not a
    // write, and the reader is never told that he saved something.
    const empty = patchCallsOf(state, 'leg_financials').filter(
      (call) => Object.keys(call.body as Record<string, unknown>).length === 0,
    );

    expect(empty).toHaveLength(0);
  });

  // THE LOCK OF THE MONEY AND THE TYPING OF THE READER - DENNIS 15e, S4.
  //
  //   The lock is a write of its own and it closes the form of the money.
  //   A form that stays open after a lock shows the reader a field that
  //   carries the value that is STORED instead of the value that he typed -
  //   and his untouched save would then write an empty body over the row.
  //   The reader may not be left looking at a field that was reset in silence.
  test('a LOCK closes the money form that was open - the typing of the reader is not reset in silence', async ({
    context,
    page,
  }) => {
    const state = stateWithMoney('finance');

    await installMock(context, state);
    await signIn(page);

    await openMoney(page, 1);

    await moneySection(page, 1).getByRole('button', { name: /^edit$/i }).click();

    const form = moneyForm(page, 1, 'edit');

    // THE READER TYPES A COST OF HIS OWN
    await form.locator('input[name="transporter_cost"]').fill('16000.00');

    // AND THE MONEY IS LOCKED - the lock is a write of its own.
    await moneySection(page, 1).getByRole('button', { name: /^lock$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'leg_financials').length).toBe(1);

    // THE LOCK WENT OUT
    const lock = patchCallsOf(state, 'leg_financials')[0].body as Record<string, unknown>;

    expect(Object.keys(lock)).toEqual(['locked_at']);

    // THE FORM OF THE MONEY IS CLOSED - the reader is not left looking at a
    // field that shows the stored value instead of the value that he typed.
    await expect(moneyForm(page, 1, 'edit')).toHaveCount(0);
  });

  // THE UNLOCK OF THE MONEY AND THE TYPING OF THE READER - DENNIS 15e, S4.
  //
  //   The same rule and the other side of the lock: the unlock is a write of
  //   its own and it closes the form of the money as well.
  test('an UNLOCK closes the money form that was open - the typing of the reader is not reset in silence', async ({
    context,
    page,
  }) => {
    const state = stateWithMoney('finance');

    await installMock(context, state);
    await signIn(page);

    await openMoney(page, 2);

    await moneySection(page, 2).getByRole('button', { name: /^edit$/i }).click();

    const form = moneyForm(page, 2, 'edit');

    // THE READER TYPES A COST OF HIS OWN
    await form.locator('input[name="transporter_cost"]').fill('36000.00');

    // AND THE MONEY IS UNLOCKED
    await moneySection(page, 2).getByRole('button', { name: /^unlock$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'leg_financials').length).toBe(1);

    // THE UNLOCK WENT OUT
    const unlock = patchCallsOf(state, 'leg_financials')[0].body as Record<string, unknown>;

    expect(Object.keys(unlock)).toEqual(['locked_at']);
    expect(unlock.locked_at).toBeNull();

    // THE FORM OF THE MONEY IS CLOSED
    await expect(moneyForm(page, 2, 'edit')).toHaveCount(0);
  });
});

// ---------------------------------------------------------------------------
// PR22-D4: THE FORMS OF THE MONEY OF A PAGE THAT WAS LEFT WRITE NOTHING.
//
// WHAT IS PROVED HERE
//   The form of the money belongs to the PAGE that opened it.  The route
//   watcher throws the form away when the page is left - the product says
//   it in words: "a page that is left has no form any more, and nothing is
//   written by leaving it" - and it asks the server for the page that comes
//   while it does so.
//
//   THE READ OF THAT PAGE IS HELD IN THIS TEST
//     The read of the new page does not land and the page that was left is
//     STILL on the screen: the form of the money is still there, with the
//     values that were typed and with its Save.  The window of the stale
//     save is open.
//
//   THE SAVE OF THAT FORM MUST WRITE NOTHING
//     The form was thrown away: there is no row of money to add and no row
//     of money to change.  The reader must be told exactly "No change was
//     saved." and the rows of the money must be exactly as they were.
//
//   WHY THE CANCEL OF THE FORM OF THE MONEY IS NOT THE TRIGGER HERE
//     The Cancel of the form of the money throws the form away with a paint
//     that is built from the screen that is already in the memory - it asks
//     the server for NOTHING.  The old form is therefore gone from the
//     screen at once and there is no read of a Cancel that could be held:
//     the form that a Cancel throws away may not be saved at all.
//
//   THE RED OF THESE TESTS ON THE PRODUCT CODE OF MAIN
//     The Save of the form that was thrown away POSTs the row of money and
//     the Save of the form of the edit PATCHs the row of money: the write
//     goes out and the tests fail on the assertion about the write.
//
//   THE GUARD OF THE FIX MUST CARRY THE IDENTITY
//     The guard of the fix compares the id of the leg that the Save carries
//     with the id of the form that is open: a guard that only asks whether a
//     form is open at all would let the form of ANOTHER row write.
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

test.describe('PR22-D4: the forms of the money of a page that was LEFT write NOTHING', () => {
  test('PR22-D4: the form of a new row of money of a page that was LEFT sends NO write when Save is pressed again', async ({
    context,
    page,
  }) => {
    const state = stateWithMoney('finance');

    await installMock(context, state);
    await signIn(page);

    // THE LEG WITHOUT MONEY - the row of the money of the test is added here.
    await openMoney(page, 4);

    await moneySection(page, 4).getByRole('button', { name: /^add money$/i }).click();

    const form = moneyForm(page, 4, 'add');

    await expect(form).toBeVisible();

    // THE FORM IS FILLED WITH GOOD VALUES - a refusal of an amount may never
    // hide the defect that is proved here.
    await form.locator('input[name="customer_rate_share"]').fill('12345.00');
    await form.locator('select[name="customer_currency"]').selectOption('ZAR');
    await form.locator('input[name="transporter_cost"]').fill('900.00');
    await form.locator('select[name="cost_currency"]').selectOption('ZAR');

    // THE READ OF THE PAGE THAT COMES IS HELD - the page that was left stays
    // on the screen and the window of the stale save exists.
    const releaseLoads = holdTable(state, 'loads');
    const releaseLegs = holdTable(state, 'legs');

    try {
      const readsBefore = requestsToTheTable(state, 'loads', 'GET');

      // THE PAGE IS LEFT - the form of the money goes with it.
      await page.getByRole('button', { name: /back to the loads/i }).click();

      // THE PAINT OF THE PAGE THAT COMES IS HELD: the form of the money is
      // STILL on the screen and its Save is still live.
      await expect
        .poll(() => requestsToTheTable(state, 'loads', 'GET'))
        .toBeGreaterThan(readsBefore);

      await expect(
        form,
        'the form of the money of the page that was left is NOT on the screen any more - the window of the stale save does not exist',
      ).toBeVisible();

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'leg_financials');

      await form.getByRole('button', { name: /^save$/i }).click();

      expect(
        await wrote,
        'the form of a new row of money of the page that was left sent a write of the money',
      ).toBe(false);

      // NOTHING WAS WRITTEN - no INSERT and no PATCH of the money.
      expect(
        insertCallsOf(state, 'leg_financials'),
        'the form of a new row of money of the page that was left wrote to the database',
      ).toEqual([]);
      expect(
        patchCallsOf(state, 'leg_financials'),
        'the form of a new row of money of the page that was left wrote to the database',
      ).toEqual([]);

      // THE ROWS OF THE MONEY ARE UNCHANGED.
      expect(state.financials).toHaveLength(4);
      expect(financialOf(state, LEG_MONEY)?.customer_rate_share).toBe('20000.00');
      expect(financialOf(state, LEG_MONEY)?.transporter_cost).toBe('15000.00');

      // AND THE READER IS TOLD THAT NOTHING WAS SAVED.
      await expect(form.locator('[role="alert"]')).toHaveCount(1);
      await expect(form.locator('[role="alert"]')).toHaveText('No change was saved.');
    } finally {
      releaseLegs();
      releaseLoads();
    }

    // THE FORM IS GONE once the paint of the page that comes lands.
    await expect(form).toHaveCount(0);
  });

  test('PR22-D4: the form of the edit of the money of a page that was LEFT sends NO write when Save is pressed again', async ({
    context,
    page,
  }) => {
    const state = stateWithMoney('finance');

    await installMock(context, state);
    await signIn(page);

    // THE LEG WITH MONEY - the row of the reader of the test.
    await openMoney(page, 1);

    await moneySection(page, 1).getByRole('button', { name: /^edit$/i }).click();

    const form = moneyForm(page, 1, 'edit');

    await expect(form).toBeVisible();

    // THE FORM IS FILLED WITH A GOOD VALUE - a refusal of an amount may never
    // hide the defect that is proved here.
    await form.locator('input[name="transporter_cost"]').fill('16000.00');

    // THE READ OF THE PAGE THAT COMES IS HELD - the page that was left stays
    // on the screen and the window of the stale save exists.
    const releaseLoads = holdTable(state, 'loads');
    const releaseLegs = holdTable(state, 'legs');

    try {
      const readsBefore = requestsToTheTable(state, 'loads', 'GET');

      // THE PAGE IS LEFT - the form of the money goes with it.
      await page.getByRole('button', { name: /back to the loads/i }).click();

      // THE PAINT OF THE PAGE THAT COMES IS HELD: the form of the money is
      // STILL on the screen and its Save is still live.
      await expect
        .poll(() => requestsToTheTable(state, 'loads', 'GET'))
        .toBeGreaterThan(readsBefore);

      await expect(
        form,
        'the form of the edit of the money of the page that was left is NOT on the screen any more - the window of the stale save does not exist',
      ).toBeVisible();

      // THE READER TYPES IN THE FORM THAT HE STILL SEES - the form of the
      // edit sends ONLY the fields that the reader typed in, and the typing
      // of the reader is what arms them.
      await form.locator('input[name="transporter_cost"]').fill('17000.00');

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'leg_financials');

      await form.getByRole('button', { name: /^save$/i }).click();

      expect(
        await wrote,
        'the form of the edit of the money of the page that was left sent a write of the money',
      ).toBe(false);

      // NOTHING WAS WRITTEN - no INSERT and no PATCH of the money.
      expect(
        insertCallsOf(state, 'leg_financials'),
        'the form of the edit of the money of the page that was left wrote to the database',
      ).toEqual([]);
      expect(
        patchCallsOf(state, 'leg_financials'),
        'the form of the edit of the money of the page that was left wrote to the database',
      ).toEqual([]);

      // THE ROW OF THE MONEY IS UNCHANGED.
      expect(state.financials).toHaveLength(4);
      expect(financialOf(state, LEG_MONEY)?.transporter_cost).toBe('15000.00');

      // AND THE READER IS TOLD THAT NOTHING WAS SAVED.
      await expect(form.locator('[role="alert"]')).toHaveCount(1);
      await expect(form.locator('[role="alert"]')).toHaveText('No change was saved.');
    } finally {
      releaseLegs();
      releaseLoads();
    }

    // THE FORM IS GONE once the paint of the page that comes lands.
    await expect(form).toHaveCount(0);
  });
});
