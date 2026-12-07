import { expect, test, type Page } from '@playwright/test';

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
//   * a LATE answer of the transporter that was left behind never reaches the
//     lists of the form;
//   * a leg without a transporter has NO driver at all;
//   * a list that could not be read is an ERROR and never an empty list;
//   * "No driver" sends a driver of NULL;
//   * the driver of the leg may be edited while the load AND the leg are
//     open - and only then;
//   * a leg that was added keeps its transporter, its addresses and its
//     driver after the legs were read again.
//
// The Supabase of this test is a FAKE - there is no user, no password and no
// secret in this file.
// ---------------------------------------------------------------------------

import {
  DRIVER_ONE,
  DRIVER_THREE,
  DRIVER_TWO,
  freshState,
  holdPickList,
  holdTable,
  installMock,
  insertCallsOf,
  LEG_ONE,
  LEG_TWO,
  LOAD_DRAFT,
  patchCallsOf,
  TRANSPORTER_ONE,
  TRANSPORTER_TWO,
  type MockState,
  VEHICLE_ONE,
  VEHICLE_TWO,
} from './support/supabase-mock';
import { addLegButton, FORM, loadEditButton, signIn } from './support/ui2a';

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

  test('a late answer of the transporter that was left behind never reaches the lists', async ({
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

    // THE FORM IS OPEN - every read of the screen is done, so the answer
    // that is held below is the answer of the pick-list of the form alone.
    await expect(form).toBeVisible();

    // THE ANSWER OF THE PICK-LIST OF THE FIRST TRANSPORTER IS LATE.
    const release = holdPickList(state, TRANSPORTER_ONE.id);

    await form.locator('select[name="transporter_id"]').selectOption(TRANSPORTER_ONE.id);

    // the read of the first transporter is on its way and it waits
    await expect.poll(() => state.heldPickLists).toBeGreaterThan(0);

    // THE TRANSPORTER CHANGES - the lists are cleared and the transporter
    // that is chosen now is asked for.
    await form.locator('select[name="transporter_id"]').selectOption(TRANSPORTER_TWO.id);

    const drivers = form.locator('select[name="driver_id"] option');
    const vehicles = form.locator('select[name="vehicle_id"] option');

    await expect(drivers.filter({ hasText: DRIVER_THREE.full_name ?? '' })).toHaveCount(1);
    await expect(vehicles.filter({ hasText: VEHICLE_TWO.registration ?? '' })).toHaveCount(1);

    // THE LATE ANSWER ARRIVES - the trucks and the drivers of the
    // transporter that was left behind must NOT be appended to the lists.
    const lateDrivers = page.waitForResponse(
      (response) =>
        response.url().includes('/rest/v1/transporter_drivers') &&
        response.url().includes(TRANSPORTER_ONE.id),
    );
    const lateVehicles = page.waitForResponse(
      (response) =>
        response.url().includes('/rest/v1/transporter_vehicles') &&
        response.url().includes(TRANSPORTER_ONE.id),
    );

    release();

    await Promise.all([lateDrivers, lateVehicles]);

    // THE BROWSER HAS RUN THE HANDLER OF THE LATE ANSWER - the microtasks
    // of an answer are drained before the next task of the browser, and the
    // tasks below ARE that next task.
    await page.evaluate(async () => {
      await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    await expect(drivers.filter({ hasText: DRIVER_ONE.full_name ?? '' })).toHaveCount(0);
    await expect(drivers.filter({ hasText: DRIVER_TWO.full_name ?? '' })).toHaveCount(0);
    await expect(vehicles.filter({ hasText: VEHICLE_ONE.registration ?? '' })).toHaveCount(0);

    // THE LISTS OF THE TRANSPORTER THAT IS CHOSEN ARE STILL THE ONES
    await expect(drivers.filter({ hasText: DRIVER_THREE.full_name ?? '' })).toHaveCount(1);
    await expect(vehicles.filter({ hasText: VEHICLE_TWO.registration ?? '' })).toHaveCount(1);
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

    // THE EDIT OF THE LOAD OPENS THE FORM OF THE LEG AS WELL - the flag of
    // the screen is one - and the form that is filled below is the form of
    // the leg, NOT the form of the load.
    await loadEditButton(page).click();

    const form = page.locator(FORM.legEdit);

    // THE ROOT CAUSE (Dennis, 15e, M1): the form of the leg asks
    // context.drivers.get(leg.transporter_id) - but the map of the drivers is
    // keyed by the id of the DRIVER (main.ts), so the answer is ALWAYS
    // nothing and the list of the drivers carries only "No driver".  The
    // drivers of the transporter of the leg must be in the list.
    const drivers = form.locator('select[name="driver_id"] option');

    await expect(drivers.filter({ hasText: DRIVER_ONE.full_name ?? '' })).toHaveCount(1);
    await expect(drivers.filter({ hasText: DRIVER_TWO.full_name ?? '' })).toHaveCount(1);

    // the driver of ANOTHER transporter is never in the list
    await expect(drivers.filter({ hasText: DRIVER_THREE.full_name ?? '' })).toHaveCount(0);

    await form.locator('input[name="loading_address"]').fill('E2E Test Depot 2');
    await form.locator('input[name="offloading_address"]').fill('E2E Test Port 2');
    await form.locator('select[name="driver_id"]').selectOption({ label: 'E2E Test Driver Two' });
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
    expect(body.driver_id).toBe(DRIVER_TWO.id);
  });

  test('the leg of a closed load may NOT be edited', async ({ context, page }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${state.loads[3].id}`);

    await expect(page.locator(FORM.legEdit)).toHaveCount(0);
  });

  test('a leg that was added keeps its transporter, its addresses and its driver', async ({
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
    await form.locator('input[name="delivery_date"]').fill('2030-03-03');
    await form.locator('input[name="loading_address"]').fill('E2E Test Added Loading Address');
    await form.locator('input[name="offloading_address"]').fill('E2E Test Added Offloading Address');
    await form.locator('select[name="driver_id"]').selectOption(DRIVER_ONE.id);
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'legs').length).toBe(1);

    // THE LEGS ARE READ AGAIN - what was written must still be there.
    //
    // WHAT THIS PROVES AND WHAT IT DOES NOT
    //   The fake keeps the fields it was sent, and it is the fake that is read
    //   again here.  The fake still accepts writes that the database would
    //   refuse - the GIT invariants and the RLS of the tables are not here -
    //   so this test proves the state of the FAKE and nothing more: it does
    //   not prove the refusals of the GIT and of the RLS of the database.
    await page.reload();

    const leg = page.locator('section.leg-block').filter({
      hasText: 'E2E Test Added Loading Address',
    });

    await expect(leg.getByText('E2E Test Added Loading Address', { exact: true })).toBeVisible();
    await expect(leg.getByText('E2E Test Added Offloading Address', { exact: true })).toBeVisible();
    await expect(leg.getByText('E2E Test Driver One', { exact: false })).toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// PR22-D1: THE CANCEL OF THE FORM OF A NEW LEG INVALIDATES THE FORM.
//
// WHAT IS PROVED HERE
//   The Cancel of the form of a new leg throws the form away - NOTHING is
//   written.  The paint of the Cancel asks the server for the load and for its
//   legs again and THOSE answers are HELD in this test: the paint cannot land
//   and the cancelled form is STILL on the screen, with its values and with
//   its Save.
//
//   The Save of that form must write NOTHING: the form was thrown away, so
//   there is no leg to add and the reader must be told exactly
//   "No change was saved.".
//
//   THE RED OF THIS TEST ON THE PRODUCT CODE OF MAIN
//     The Save of the cancelled form POSTs the legs: the write goes out and
//     the test fails on the assertion about the write.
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

test.describe('PR22-D1: the CANCELLED form of a new leg writes NOTHING', () => {
  test('PR22-D1: the CANCELLED form of a new leg sends NO write when Save is pressed again', async ({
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

    await expect(form).toBeVisible();

    // THE FORM IS FILLED WITH GOOD VALUES - a refusal of a value may never hide
    // the defect that is proved here.
    await form.locator('select[name="transporter_id"]').selectOption(TRANSPORTER_ONE.id);
    await form.locator('select[name="vehicle_id"]').selectOption(VEHICLE_ONE.id);
    await form.locator('input[name="delivery_date"]').fill('2030-02-02');
    await form.locator('input[name="loading_address"]').fill('E2E Test Cancelled Depot');
    await form.locator('input[name="offloading_address"]').fill('E2E Test Cancelled Port');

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
        'the cancelled form of the new leg is NOT on the screen any more - the window of the stale save does not exist',
      ).toBeVisible();

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'legs');

      await form.getByRole('button', { name: /^save$/i }).click();

      expect(await wrote, 'the CANCELLED form of a new leg sent a write of the legs').toBe(false);

      // NOTHING WAS WRITTEN - no INSERT and no PATCH of the legs.
      expect(insertCallsOf(state, 'legs'), 'the CANCELLED form of a new leg wrote to the database').toEqual([]);
      expect(patchCallsOf(state, 'legs'), 'the CANCELLED form of a new leg wrote to the database').toEqual([]);

      // THE ROWS OF THE FAKE ARE UNCHANGED.
      expect(state.legs).toHaveLength(2);
      expect(state.legs.map((leg) => leg.id)).toEqual([LEG_ONE.id, LEG_TWO.id]);

      // AND THE READER IS TOLD THAT NOTHING WAS SAVED.
      await expect(form.locator('[role="alert"]')).toHaveCount(1);
      await expect(form.locator('[role="alert"]')).toHaveText('No change was saved.');
    } finally {
      releaseLegs();
      releaseLoads();
    }

    // THE CANCELLED FORM IS GONE once the paint of the Cancel lands.
    await expect(form).toHaveCount(0);
  });
});

// ---------------------------------------------------------------------------
// PR22-D2: THE CANCEL OF THE FORM OF THE EDIT OF A LEG INVALIDATES THE FORM.
//
// WHAT IS PROVED HERE
//   The Cancel of the form of the addresses and the driver of a leg throws the
//   form away - NOTHING is written.  The paint of the Cancel asks the server
//   for the load and for its legs again and THOSE answers are HELD in this
//   test: the paint cannot land and the cancelled form is STILL on the screen,
//   with its values and with its Save.
//
//   The Save of that form must write NOTHING: the form was thrown away, so
//   there is no leg to change and the reader must be told exactly
//   "No change was saved.".
//
//   THE RED OF THIS TEST ON THE PRODUCT CODE OF MAIN
//     The Save of the cancelled form PATCHs the legs: the write goes out and
//     the test fails on the assertion about the write.
// ---------------------------------------------------------------------------

test.describe('PR22-D2: the CANCELLED form of the edit of a leg writes NOTHING', () => {
  test('PR22-D2: the CANCELLED form of the edit of a leg sends NO write when Save is pressed again', async ({
    context,
    page,
  }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    // THE EDIT OF THE LOAD OPENS THE FORM OF THE LEG AS WELL - the flag of
    // the screen is one - and the form that is filled below is the form of the
    // leg, NOT the form of the load.
    await loadEditButton(page).click();

    const form = page.locator(FORM.legEdit);

    await expect(form).toBeVisible();

    // THE FORM IS FILLED WITH GOOD VALUES - a refusal of a value may never hide
    // the defect that is proved here.
    await form.locator('input[name="loading_address"]').fill('E2E Cancelled Loading Address');
    await form.locator('input[name="offloading_address"]').fill('E2E Cancelled Offloading Address');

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
        'the cancelled form of the edit of the leg is NOT on the screen any more - the window of the stale save does not exist',
      ).toBeVisible();

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'legs');

      await form.getByRole('button', { name: /^save$/i }).click();

      expect(
        await wrote,
        'the CANCELLED form of the edit of a leg sent a write of the legs',
      ).toBe(false);

      // NOTHING WAS WRITTEN - no INSERT and no PATCH of the legs.
      expect(insertCallsOf(state, 'legs'), 'the CANCELLED form of the edit of a leg wrote to the database').toEqual([]);
      expect(patchCallsOf(state, 'legs'), 'the CANCELLED form of the edit of a leg wrote to the database').toEqual([]);

      // THE ROW OF THE FAKE IS UNCHANGED.
      const row = state.legs.find((leg) => leg.id === LEG_TWO.id);

      expect(row?.loading_address).toBe('E2E Test Loading Address');
      expect(row?.offloading_address).toBe('E2E Test Port');

      // AND THE READER IS TOLD THAT NOTHING WAS SAVED.
      await expect(form.locator('[role="alert"]')).toHaveCount(1);
      await expect(form.locator('[role="alert"]')).toHaveText('No change was saved.');
    } finally {
      releaseLegs();
      releaseLoads();
    }

    // THE CANCELLED FORM IS GONE once the paint of the Cancel lands.
    await expect(form).toHaveCount(0);
  });
});
