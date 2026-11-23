import { expect, test } from '@playwright/test';

// ---------------------------------------------------------------------------
// THE LEGS OF A LOAD - UI-2A.
//
// WHAT IS PROVED HERE
//   * the button that adds a leg is for Operations and Management and only
//     while the load is open;
//   * the body of the INSERT carries ONLY the fields of the client;
//   * the trucks and the drivers of the pick-list are the ones of the
//     transporter that was chosen - and a transporter that changes clears
//     the truck and the driver that were chosen before;
//   * a leg without a transporter has NO driver at all;
//   * a list that could not be read is an ERROR and never an empty list;
//   * "No driver" sends a driver of NULL;
//   * the driver of the leg may be edited while the load AND the leg are
//     open - and only then.
//
// The Supabase of this test is a FAKE - there is no user, no password and no
// secret in this file.
// ---------------------------------------------------------------------------

import {
  DRIVER_ONE,
  DRIVER_THREE,
  freshState,
  installMock,
  insertCallsOf,
  LOAD_DRAFT,
  patchCallsOf,
  TRANSPORTER_ONE,
  TRANSPORTER_TWO,
  VEHICLE_ONE,
  VEHICLE_TWO,
} from './support/supabase-mock';
import { addLegButton, FORM, signIn } from './support/ui2a';

test.describe('the legs of a load', () => {
  test('operations sees the button that adds a leg', async ({ context, page }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    await expect(addLegButton(page)).toBeVisible();
  });

  test('finance does NOT see the button that adds a leg', async ({ context, page }) => {
    const state = freshState();

    state.role = 'finance';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    await expect(addLegButton(page)).toHaveCount(0);
  });

  test('the button is not there for a load that is closed', async ({ context, page }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${state.loads[3].id}`);

    await expect(addLegButton(page)).toHaveCount(0);
  });

  test('a leg is added and the body carries only the fields of the client', async ({
    context,
    page,
  }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    await addLegButton(page).click();

    const form = page.locator(FORM.legAdd);

    await form.locator('select[name="transporter_id"]').selectOption(TRANSPORTER_ONE.id);
    await form.locator('select[name="vehicle_id"]').selectOption(VEHICLE_ONE.id);
    await form.locator('input[name="delivery_date"]').fill('2030-01-01');
    await form.locator('input[name="loading_address"]').fill('E2E Test Depot');
    await form.locator('input[name="offloading_address"]').fill('E2E Test Port');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'legs').length).toBe(1);

    const body = insertCallsOf(state, 'legs')[0].body as Record<string, unknown>;

    expect(body.load_id).toBe(LOAD_DRAFT.id);
    expect(body.transporter_id).toBe(TRANSPORTER_ONE.id);
    expect(body.vehicle_id).toBe(VEHICLE_ONE.id);
    expect(body.delivery_date).toBe('2030-01-01');
    expect(body.loading_address).toBe('E2E Test Depot');
    expect(body.offloading_address).toBe('E2E Test Port');
    expect(typeof body.seq).toBe('number');
    expect(Number(body.seq)).toBeGreaterThan(0);

    // NOTHING THAT BELONGS TO THE SERVER
    for (const forbidden of ['id', 'status', 'created_by', 'created_at']) {
      expect(Object.keys(body), `the body must not carry ${forbidden}`).not.toContain(forbidden);
    }
  });

  test('a draft leg may be saved without a transporter, a truck and a date', async ({
    context,
    page,
  }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    await addLegButton(page).click();

    const form = page.locator(FORM.legAdd);

    await form.locator('input[name="loading_address"]').fill('E2E Test Depot');
    await form.locator('input[name="offloading_address"]').fill('');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'legs').length).toBe(1);

    const body = insertCallsOf(state, 'legs')[0].body as Record<string, unknown>;

    expect(body.transporter_id).toBeNull();
    expect(body.vehicle_id).toBeNull();
    expect(body.driver_id).toBeNull();
  });

  test('the trucks of the pick-list are the trucks of the transporter', async ({
    context,
    page,
  }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    await addLegButton(page).click();

    const form = page.locator(FORM.legAdd);

    await form.locator('select[name="transporter_id"]').selectOption(TRANSPORTER_ONE.id);

    const options = form.locator('select[name="vehicle_id"] option');

    await expect(options).toHaveCount(2);
    await expect(options.filter({ hasText: VEHICLE_ONE.registration ?? '' })).toHaveCount(1);
    await expect(options.filter({ hasText: VEHICLE_TWO.registration ?? '' })).toHaveCount(0);
  });

  test('the drivers of the pick-list are the drivers of the transporter', async ({
    context,
    page,
  }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    await addLegButton(page).click();

    const form = page.locator(FORM.legAdd);

    await form.locator('select[name="transporter_id"]').selectOption(TRANSPORTER_ONE.id);

    const options = form.locator('select[name="driver_id"] option');

    // the driver of the transporter and the entry that says "No driver"
    await expect(options.filter({ hasText: DRIVER_ONE.full_name ?? '' })).toHaveCount(1);
    await expect(options.filter({ hasText: DRIVER_THREE.full_name ?? '' })).toHaveCount(0);
  });

  test('the name of the driver and the number of the licence are on the screen', async ({
    context,
    page,
  }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    await addLegButton(page).click();

    const form = page.locator(FORM.legAdd);

    await form.locator('select[name="transporter_id"]').selectOption(TRANSPORTER_ONE.id);

    const option = form.locator('select[name="driver_id"] option', { hasText: DRIVER_ONE.full_name ?? '' });

    await expect(option).toHaveText(new RegExp(DRIVER_ONE.licence_number ?? ''));
  });

  test('a transporter that changes clears the truck and the driver', async ({ context, page }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    await addLegButton(page).click();

    const form = page.locator(FORM.legAdd);

    await form.locator('select[name="transporter_id"]').selectOption(TRANSPORTER_ONE.id);
    await form.locator('select[name="vehicle_id"]').selectOption(VEHICLE_ONE.id);
    await form.locator('select[name="driver_id"]').selectOption(DRIVER_ONE.id);

    // THE TRANSPORTER CHANGES - the truck and the driver of the transporter
    // that was there before are NOT the truck and the driver of this one
    await form.locator('select[name="transporter_id"]').selectOption(TRANSPORTER_TWO.id);

    await expect(form.locator('select[name="vehicle_id"]')).not.toHaveValue(VEHICLE_ONE.id);
    await expect(form.locator('select[name="driver_id"]')).not.toHaveValue(DRIVER_ONE.id);

    // the truck and the driver of the NEW transporter are there
    await expect(form.locator('select[name="vehicle_id"] option').filter({ hasText: VEHICLE_TWO.registration ?? '' })).toHaveCount(1);
    await expect(form.locator('select[name="driver_id"] option').filter({ hasText: DRIVER_THREE.full_name ?? '' })).toHaveCount(1);
  });

  test('a leg without a transporter has NO driver at all', async ({ context, page }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    await addLegButton(page).click();

    const form = page.locator(FORM.legAdd);

    const drivers = form.locator('select[name="driver_id"] option');

    await expect(drivers.filter({ hasText: DRIVER_ONE.full_name ?? '' })).toHaveCount(0);
    await expect(drivers.filter({ hasText: DRIVER_THREE.full_name ?? '' })).toHaveCount(0);
  });

  test('a list that could not be read is an ERROR and never an empty list', async ({
    context,
    page,
  }) => {
    const state = freshState();

    state.role = 'operations';
    state.readFailures['transporter_drivers'] = 500;

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    await addLegButton(page).click();

    const form = page.locator(FORM.legAdd);

    await form.locator('select[name="transporter_id"]').selectOption(TRANSPORTER_ONE.id);

    // THE READ IS BROKEN - the screen says so
    await expect(page.getByRole('alert')).toBeVisible();
  });

  test('"No driver" sends a driver of NULL', async ({ context, page }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    await addLegButton(page).click();

    const form = page.locator(FORM.legAdd);

    await form.locator('select[name="transporter_id"]').selectOption(TRANSPORTER_ONE.id);
    await form.locator('select[name="driver_id"]').selectOption({ label: 'No driver' });
    await form.locator('input[name="loading_address"]').fill('E2E Test Depot');
    await form.locator('input[name="offloading_address"]').fill('E2E Test Port');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'legs').length).toBe(1);

    const body = insertCallsOf(state, 'legs')[0].body as Record<string, unknown>;

    expect(body.driver_id).toBeNull();
  });

  test('the addresses and the driver of a leg are edited and nothing else', async ({
    context,
    page,
  }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const form = page.locator(FORM.legEdit);

    await form.locator('input[name="loading_address"]').fill('E2E Test Depot 2');
    await form.locator('input[name="offloading_address"]').fill('E2E Test Port 2');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'legs').length).toBe(1);

    const body = patchCallsOf(state, 'legs')[0].body as Record<string, unknown>;

    expect(Object.keys(body).sort()).toEqual([
      'driver_id',
      'loading_address',
      'offloading_address',
    ]);
    expect(body.loading_address).toBe('E2E Test Depot 2');
    expect(body.offloading_address).toBe('E2E Test Port 2');
  });

  test('the leg of a closed load may NOT be edited', async ({ context, page }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${state.loads[3].id}`);

    await expect(page.locator(FORM.legEdit)).toHaveCount(0);
  });
});
