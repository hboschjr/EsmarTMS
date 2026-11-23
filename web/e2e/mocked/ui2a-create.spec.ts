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
//   * the value of the load is the string that was typed;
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
});
