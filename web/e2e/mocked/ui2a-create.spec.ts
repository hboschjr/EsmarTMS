import { expect, test } from '@playwright/test';

// ---------------------------------------------------------------------------
// THE CREATE OF A LOAD - UI-2A.
//
// WHAT IS PROVED HERE
//   * the button that creates a load is for Operations and Management and
//     for nobody else;
//   * the body of the INSERT carries ONLY the fields of the client - never
//     the id, the loadcon, the status, the created_by and the created_at,
//     which all belong to the server;
//   * the value of the load is the string that was typed - and a value that
//     is not a plain decimal is never a value at all;
//   * the form of a new load carries the two moments of the loadcon, under
//     the labels of the form of the edit;
//   * the screen opens the load that the database made.
//
// The Supabase of this test is a FAKE - there is no user, no password and no
// secret in this file.
// ---------------------------------------------------------------------------

import {
  CUSTOMER_ONE,
  freshState,
  INSERTED_LOAD_ID,
  installMock,
  insertCallsOf,
} from './support/supabase-mock';
import { createLoadButton, FORM, signIn } from './support/ui2a';

test.describe('the create of a load', () => {
  test('operations sees the button that creates a load', async ({ context, page }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await expect(createLoadButton(page)).toBeVisible();
  });

  test('management sees the button that creates a load', async ({ context, page }) => {
    const state = freshState();

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await expect(createLoadButton(page)).toBeVisible();
  });

  test('finance does NOT see the button that creates a load', async ({ context, page }) => {
    const state = freshState();

    state.role = 'finance';

    await installMock(context, state);
    await signIn(page);

    await expect(createLoadButton(page)).toHaveCount(0);
  });

  test('administration does NOT see the button that creates a load', async ({ context, page }) => {
    const state = freshState();

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await expect(createLoadButton(page)).toHaveCount(0);
  });

  test('an LC is created and the body carries only the fields of the client', async ({
    context,
    page,
  }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await createLoadButton(page).click();

    const form = page.locator(FORM.loadCreate);

    await form.locator('select[name="kind"]').selectOption('LC');
    await form.locator('select[name="customer_id"]').selectOption(CUSTOMER_ONE.id);
    await form.locator('input[name="notes"]').fill('E2E test created LC');
    await form.locator('input[name="load_value_zar"]').fill('50000.00');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'loads').length).toBe(1);

    const body = insertCallsOf(state, 'loads')[0].body as Record<string, unknown>;

    expect(body.kind).toBe('LC');
    expect(body.customer_id).toBe(CUSTOMER_ONE.id);
    expect(body.notes).toBe('E2E test created LC');
    expect(body.load_value_zar).toBe('50000.00');

    // NOTHING THAT BELONGS TO THE SERVER
    for (const forbidden of ['id', 'loadcon', 'status', 'created_by', 'created_at']) {
      expect(Object.keys(body), `the body must not carry ${forbidden}`).not.toContain(forbidden);
    }
  });

  test('an ML is created and the body carries only the fields of the client', async ({
    context,
    page,
  }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await createLoadButton(page).click();

    const form = page.locator(FORM.loadCreate);

    await form.locator('select[name="kind"]').selectOption('ML');
    await form.locator('select[name="customer_id"]').selectOption(CUSTOMER_ONE.id);
    await form.locator('input[name="notes"]').fill('E2E test created ML');
    await form.locator('input[name="load_value_zar"]').fill('12345678901234567.89');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'loads').length).toBe(1);

    const body = insertCallsOf(state, 'loads')[0].body as Record<string, unknown>;

    expect(body.kind).toBe('ML');

    // the value is the STRING that was typed - a double would have lost the
    // digits that are at the end of it
    expect(body.load_value_zar).toBe('12345678901234567.89');
    expect(typeof body.load_value_zar).toBe('string');

    for (const forbidden of ['id', 'loadcon', 'status', 'created_by', 'created_at']) {
      expect(Object.keys(body), `the body must not carry ${forbidden}`).not.toContain(forbidden);
    }
  });

  test('the screen opens the load that the database made', async ({ context, page }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await createLoadButton(page).click();

    const form = page.locator(FORM.loadCreate);

    await form.locator('select[name="kind"]').selectOption('LC');
    await form.locator('select[name="customer_id"]').selectOption(CUSTOMER_ONE.id);
    await form.locator('input[name="notes"]').fill('E2E test created LC');
    await form.locator('input[name="load_value_zar"]').fill('50000.00');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'loads').length).toBe(1);

    // THE ROUTE OF THE LOAD THAT WAS CREATED
    await expect(page).toHaveURL(new RegExp(`/loads/${INSERTED_LOAD_ID}$`));

    // the row of the fake is a DRAFT and it has a loadcon - the server made
    // them and the client did not send them
    const body = insertCallsOf(state, 'loads')[0].body as Record<string, unknown>;

    expect(body.status).toBeUndefined();
    expect(body.loadcon).toBeUndefined();
  });

  test('the refusal of the server is shown unchanged and is not a success', async ({
    context,
    page,
  }) => {
    const state = freshState();

    state.role = 'operations';
    state.postRefusal = 'refused: the value of the load is not a number';

    await installMock(context, state);
    await signIn(page);

    await createLoadButton(page).click();

    const form = page.locator(FORM.loadCreate);

    await form.locator('select[name="kind"]').selectOption('LC');
    await form.locator('input[name="notes"]').fill('E2E test refused LC');
    await form.getByRole('button', { name: /^save$/i }).click();

    const alert = page.getByRole('alert');

    await expect(alert).toBeVisible();
    await expect(alert).toHaveText('refused: the value of the load is not a number');

    // THE SCREEN DID NOT OPEN A LOAD - the write was refused
    await expect(page).toHaveURL(/\/loads$/);
  });

  test('a write that changed no row says exactly "No change was saved."', async ({
    context,
    page,
  }) => {
    const state = freshState();

    state.role = 'operations';
    state.postChangesNoRow = true;

    await installMock(context, state);
    await signIn(page);

    await createLoadButton(page).click();

    const form = page.locator(FORM.loadCreate);

    await form.locator('select[name="kind"]').selectOption('LC');
    await form.locator('input[name="notes"]').fill('E2E test no row LC');
    await form.getByRole('button', { name: /^save$/i }).click();

    const alert = page.getByRole('alert');

    await expect(alert).toBeVisible();
    await expect(alert).toHaveText('No change was saved.');
  });

  test('the form of a new load carries the two moments of the loadcon', async ({
    context,
    page,
  }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await createLoadButton(page).click();

    const form = page.locator(FORM.loadCreate);

    // THE SAME LABELS AS THE FORM OF THE EDIT - the reader of the screen
    // learns ONE thing about the loadcon and not two.
    const toTransporter = form.getByLabel('Loadcon sent to the transporter', { exact: true });
    const toCustomer = form.getByLabel('Loadcon sent to the customer', { exact: true });

    await expect(toTransporter).toHaveAttribute('type', 'datetime-local');
    await expect(toCustomer).toHaveAttribute('type', 'datetime-local');

    await expect(toTransporter).toHaveAttribute('name', 'loadcon_sent_to_transporter_at');
    await expect(toCustomer).toHaveAttribute('name', 'loadcon_sent_to_customer_at');
  });

  test('the two moments of the loadcon go as the instants that were typed', async ({
    context,
    page,
  }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await createLoadButton(page).click();

    const form = page.locator(FORM.loadCreate);

    // THE FORM HAS THE TWO MOMENTS - without them there is nothing to fill.
    await expect(form.locator('input[name="loadcon_sent_to_transporter_at"]')).toHaveCount(1);
    await expect(form.locator('input[name="loadcon_sent_to_customer_at"]')).toHaveCount(1);

    await form.locator('select[name="kind"]').selectOption('LC');
    await form.locator('input[name="loadcon_sent_to_transporter_at"]').fill('2030-01-02T10:30');
    await form.locator('input[name="loadcon_sent_to_customer_at"]').fill('2030-01-03T11:45');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'loads').length).toBe(1);

    const body = insertCallsOf(state, 'loads')[0].body as Record<string, unknown>;

    // THE SAME CONVERSION AS THE EDIT - the wall clock that was typed goes
    // as an instant with the offset of the machine.
    expect(String(body.loadcon_sent_to_transporter_at)).toMatch(
      /^2030-01-02T10:30:00\.000([+-]\d{2}:\d{2}|Z)$/,
    );
    expect(String(body.loadcon_sent_to_customer_at)).toMatch(
      /^2030-01-03T11:45:00\.000([+-]\d{2}:\d{2}|Z)$/,
    );
  });

  test('a moment of the loadcon that was left empty sends nothing', async ({ context, page }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await createLoadButton(page).click();

    const form = page.locator(FORM.loadCreate);

    // THE FORM HAS THE TWO MOMENTS - and they are empty.
    await expect(form.locator('input[name="loadcon_sent_to_transporter_at"]')).toHaveCount(1);
    await expect(form.locator('input[name="loadcon_sent_to_customer_at"]')).toHaveCount(1);

    await form.locator('select[name="kind"]').selectOption('LC');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'loads').length).toBe(1);

    const body = insertCallsOf(state, 'loads')[0].body as Record<string, unknown>;

    // NOTHING THAT LOOKS LIKE A MOMENT OF THE SERVER - the moment was not
    // typed, so it is NULL or it is not there at all.
    expect(body.loadcon_sent_to_transporter_at ?? null).toBeNull();
    expect(body.loadcon_sent_to_customer_at ?? null).toBeNull();
  });

  test('a value that is not a plain decimal is never sent as a value', async ({ context, page }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await createLoadButton(page).click();

    const form = page.locator(FORM.loadCreate);

    await form.locator('select[name="kind"]').selectOption('LC');
    await form.locator('input[name="load_value_zar"]').fill('1e3');

    // THE WRITE - it may go out without a value or it may be refused, and
    // the test does not care which one of the two it is.
    const answered = page
      .waitForResponse((response) => response.url().includes('/rest/v1/loads'), { timeout: 5000 })
      .catch(() => undefined);

    await form.getByRole('button', { name: /^save$/i }).click();

    await answered;

    // "1e3" IS NOT A DECIMAL - and the number that JavaScript reads in it
    // (1000) is a value that nobody typed: Postgres would store 1000.00 and
    // the reader of the screen would see a value of his own making.
    for (const body of insertCallsOf(state, 'loads').map(
      (call) => call.body as Record<string, unknown>,
    )) {
      expect(String(body.load_value_zar)).not.toBe('1e3');
      expect(String(body.load_value_zar)).not.toBe('1000');
      expect(String(body.load_value_zar)).not.toBe('1000.00');
    }
  });

  test('a value that is a plain decimal goes as it was typed', async ({ context, page }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await createLoadButton(page).click();

    const form = page.locator(FORM.loadCreate);

    await form.locator('select[name="kind"]').selectOption('LC');
    await form.locator('input[name="load_value_zar"]').fill('1.005');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'loads').length).toBe(1);

    const body = insertCallsOf(state, 'loads')[0].body as Record<string, unknown>;

    // THE RULE MAY NOT BE STRICTER THAN "A PLAIN DECIMAL" - the decimals
    // that a double would lose are the business of the database.
    expect(body.load_value_zar).toBe('1.005');
  });
});
