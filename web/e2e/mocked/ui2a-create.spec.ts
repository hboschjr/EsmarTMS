import { expect, test, type Page } from '@playwright/test';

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
//     is not a plain decimal is REFUSED with a message and never written as
//     nothing;
//   * the values that were typed STAY in the form after a refusal - a refusal
//     of the value and a refusal of the server alike (Dennis S9);
//   * the form of a new load carries the two moments of the loadcon, under
//     the labels of the form of the edit;
//   * the screen opens the load that the database made.
//
// The Supabase of this test is a FAKE - there is no user, no password and no
// secret in this file.
// ---------------------------------------------------------------------------

import {
  CUSTOMER_ONE,
  fillLogin,
  freshState,
  holdTable,
  INSERTED_LOAD_ID,
  installMock,
  insertCallsOf,
  patchCallsOf,
  type MockState,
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

  // THE VALUE OF THE LOAD - THE TEXTS THAT ARE NOT PLAIN DECIMALS.
  //
  // 'R400 000.00' is a value with the money of South Africa in it, '1,000.50'
  // is a value with the thousands of the English and '1e3' is a value with the
  // exponent of JavaScript.  NONE of them is a decimal of a database: the
  // number that JavaScript reads in '1e3' is 1000 and Postgres would store
  // 1000.00 - a value that NOBODY typed.
  //
  // WHAT THE SCREEN MUST DO WITH THE THREE OF THEM
  //   1. say that the value is not a plain decimal - the same words for the
  //      three of them;
  //   2. write NOTHING - there is no insert of a load at all;
  //   3. stay on the form of the new load - it does not open a load that has
  //      no value.
  //
  // WHY IT MATTERS
  //   A load with NO value is a dead draft: the database refuses it ('GIT:
  //   missing load value') and it may not be given a truck.  The value of a
  //   DRAFT load may be given LATER - through the form of the edit of the
  //   load, with the same rule as the create - but the value of a load that
  //   is not a draft may not change at all.  So a value that is lost is a
  //   value that is GONE.
  //
  // THE STATE OF TODAY
  //   The screen says the refusal in front of the reader and NOTHING is
  //   written - and the form of the new load is built again WITH the values
  //   that were typed, so the work of the reader is kept (Dennis S9).
  for (const typed of ['R400 000.00', '1,000.50', '1e3']) {
    test(`the value "${typed}" is refused, NOTHING is written and the form stays`, async ({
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
      await form.locator('input[name="load_value_zar"]').fill(typed);
      await form.getByRole('button', { name: /^save$/i }).click();

      // 1. THE SCREEN SAYS WHAT IS WRONG WITH THE VALUE
      const alert = page.getByRole('alert');

      await expect(alert).toBeVisible();
      await expect(alert).toHaveText('Load value: digits and one point only, e.g. 400000.00');

      // A MOMENT - a write that goes out late would still be caught here.
      await page.waitForTimeout(250);

      // 2. NOTHING WAS WRITTEN - not a load with no value and not a load at
      //    all.
      expect(insertCallsOf(state, 'loads').length).toBe(0);

      // 3. THE SCREEN DID NOT OPEN A LOAD - it is still the form of the new
      //    load.
      await expect(page).toHaveURL(/\/loads$/);
      await expect(page.locator(FORM.loadCreate)).toBeVisible();
    });
  }

  // THE VALUES THAT WERE TYPED STAY IN THE FORM - DENNIS S9.
  //
  // A refusal that throws the work of the reader away costs the reader
  // everything: the form of the new load is built again with empty fields
  // and the kind, the notes, the reference, the depot and the value that
  // were typed are GONE - and the reader has to type all of it a second
  // time.  A refusal of the value and a refusal of the server are refusals
  // of the same kind: neither of them may throw the work away.
  test('the values that were typed stay in the form after the refusal of the value', async ({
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
    await form.locator('input[name="notes"]').fill('E2E test typed load');
    await form.locator('input[name="customer_reference"]').fill('E2E-REF-778');
    await form.locator('input[name="depot"]').fill('E2E Test Depot of the reader');
    await form.locator('input[name="load_value_zar"]').fill('1e3');
    await form.getByRole('button', { name: /^save$/i }).click();

    // THE REFUSAL IS VISIBLE
    const alert = page.getByRole('alert');

    await expect(alert).toBeVisible();
    await expect(alert).toHaveText('Load value: digits and one point only, e.g. 400000.00');

    // NOTHING WAS WRITTEN
    expect(insertCallsOf(state, 'loads').length).toBe(0);

    // THE SCREEN IS STILL THE FORM OF THE NEW LOAD
    await expect(page).toHaveURL(/\/loads$/);
    await expect(page.locator(FORM.loadCreate)).toBeVisible();

    // AND THE VALUES THAT WERE TYPED ARE STILL THERE
    await expect(form.locator('select[name="kind"]')).toHaveValue('ML');
    await expect(form.locator('input[name="notes"]')).toHaveValue('E2E test typed load');
    await expect(form.locator('input[name="customer_reference"]')).toHaveValue('E2E-REF-778');
    await expect(form.locator('input[name="depot"]')).toHaveValue('E2E Test Depot of the reader');

    // THE VALUE THAT WAS REFUSED IS STILL IN THE INPUT - the reader may
    // change it and save the load again.
    await expect(form.locator('input[name="load_value_zar"]')).toHaveValue('1e3');
  });

  test('the values that were typed stay in the form after a refusal of the server', async ({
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
    await form.locator('select[name="customer_id"]').selectOption(CUSTOMER_ONE.id);
    await form.locator('input[name="notes"]').fill('E2E test refused by the server');
    await form.locator('input[name="customer_reference"]').fill('E2E-REF-779');
    await form.locator('input[name="depot"]').fill('E2E Test Depot of the server');
    await form.locator('input[name="load_value_zar"]').fill('50000.00');
    await form.getByRole('button', { name: /^save$/i }).click();

    // THE REFUSAL OF THE SERVER IS SHOWN UNCHANGED
    const alert = page.getByRole('alert');

    await expect(alert).toBeVisible();
    await expect(alert).toHaveText('refused: the value of the load is not a number');

    // THE WRITE WENT OUT AND THE SERVER REFUSED IT - no load was made and the
    // screen did not open one.
    expect(insertCallsOf(state, 'loads').length).toBe(1);

    // THE SCREEN IS STILL THE FORM OF THE NEW LOAD
    await expect(page).toHaveURL(/\/loads$/);
    await expect(page.locator(FORM.loadCreate)).toBeVisible();

    // AND THE VALUES THAT WERE TYPED ARE STILL THERE
    await expect(form.locator('select[name="kind"]')).toHaveValue('LC');
    await expect(form.locator('input[name="notes"]')).toHaveValue('E2E test refused by the server');
    await expect(form.locator('input[name="customer_reference"]')).toHaveValue('E2E-REF-779');
    await expect(form.locator('input[name="depot"]')).toHaveValue('E2E Test Depot of the server');
    await expect(form.locator('input[name="load_value_zar"]')).toHaveValue('50000.00');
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

  // THE DRAFT OF THE FORM BELONGS TO ONE USER.
  //
  //   The values that were typed are kept when the server refuses (Dennis
  //   S9) - and the draft of the form is the state of the INTERFACE: it
  //   belongs to the user that was signed in.  A draft that outlives the
  //   session of its user is the work of a reader that is not there any more,
  //   and it may not be the beginning of the form of the next one.
  //
  //   THE PAGE IS NOT RELOADED - the draft lives in the state of the
  //   interface, and a reload of the page would throw that state away and
  //   hide the leak.
  test('the values that were typed do NOT survive the Log out', async ({ context, page }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await createLoadButton(page).click();

    const form = page.locator(FORM.loadCreate);

    await form.locator('select[name="kind"]').selectOption('LC');
    await form.locator('input[name="notes"]').fill('NOTES-OF-USER-A');
    await form.locator('input[name="customer_reference"]').fill('REF-OF-USER-A');
    await form.locator('input[name="load_value_zar"]').fill('1e3');
    await form.getByRole('button', { name: /^save$/i }).click();

    // THE REFUSAL
    const alert = page.getByRole('alert');

    await expect(alert).toBeVisible();
    await expect(alert).toHaveText('Load value: digits and one point only, e.g. 400000.00');

    // A MOMENT - a write that goes out late would still be caught here.
    await page.waitForTimeout(250);

    // NOTHING WAS WRITTEN
    expect(insertCallsOf(state, 'loads').length).toBe(0);

    // THE LOG OUT - the page is NOT reloaded
    await page.getByRole('button', { name: 'Log out' }).click();

    await expect(page).toHaveURL(/\/login$/);

    // THE SIGN IN AGAIN - the page is NOT reloaded
    await fillLogin(page);

    await expect(page).toHaveURL(/\/loads/);

    // THE NEXT FORM OF A NEW LOAD IS EMPTY - the draft of the form died with
    // the session of the user that typed it
    if ((await page.locator(FORM.loadCreate).count()) === 0) {
      await createLoadButton(page).click();
    }

    const next = page.locator(FORM.loadCreate);

    await expect(next).toBeVisible();

    expect(await next.locator('input[name="notes"]').inputValue()).toBe('');
    expect(await next.locator('input[name="customer_reference"]').inputValue()).toBe('');
    expect(await next.locator('input[name="load_value_zar"]').inputValue()).toBe('');
  });
});

// ---------------------------------------------------------------------------
// PR22-D1: THE CANCEL OF THE FORM OF A NEW LOAD INVALIDATES THE FORM.
//
// WHAT IS PROVED HERE
//   The Cancel of the form of a new load throws the form away - NOTHING is
//   written.  The paint of the Cancel asks the server for the loads again and
//   THAT answer is HELD in this test: the paint cannot land and the cancelled
//   form is STILL on the screen, with its values and with its Save.
//
//   The Save of that form must write NOTHING: the form was thrown away, so
//   there is no load to make and the reader must be told exactly
//   "No change was saved.".
//
//   THE RED OF THIS TEST ON THE PRODUCT CODE OF MAIN
//     The Save of the cancelled form POSTs the loads: the write goes out and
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

test.describe('PR22-D1: the CANCELLED form of a new load writes NOTHING', () => {
  test('PR22-D1: the CANCELLED form of a new load sends NO write when Save is pressed again', async ({
    context,
    page,
  }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await createLoadButton(page).click();

    const form = page.locator(FORM.loadCreate);

    await expect(form).toBeVisible();

    // THE FORM IS FILLED WITH GOOD VALUES - a refusal of a value may never
    // hide the defect that is proved here.
    await form.locator('select[name="kind"]').selectOption('LC');
    await form.locator('select[name="customer_id"]').selectOption(CUSTOMER_ONE.id);
    await form.locator('input[name="notes"]').fill('E2E test cancelled create');
    await form.locator('input[name="customer_reference"]').fill('E2E-CANCELLED-REF');
    await form.locator('input[name="load_value_zar"]').fill('50000.00');

    // THE READ OF THE LOADS IS HELD - the paint of the Cancel cannot land and
    // the cancelled form stays on the screen.
    const release = holdTable(state, 'loads');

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
        'the cancelled form of the new load is NOT on the screen any more - the window of the stale save does not exist',
      ).toBeVisible();

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'loads');

      await form.getByRole('button', { name: /^save$/i }).click();

      expect(
        await wrote,
        'the CANCELLED form of a new load sent a write of the loads',
      ).toBe(false);

      // NOTHING WAS WRITTEN - no INSERT and no PATCH of the loads.
      expect(insertCallsOf(state, 'loads'), 'the CANCELLED form of a new load wrote to the database').toEqual([]);
      expect(patchCallsOf(state, 'loads'), 'the CANCELLED form of a new load wrote to the database').toEqual([]);

      // THE ROWS OF THE FAKE ARE UNCHANGED.
      expect(state.loads).toHaveLength(4);
      expect(state.loads.map((load) => load.loadcon)).toEqual([
        'E2E-MOCK-0001',
        'E2E-MOCK-0002',
        'E2E-MOCK-0003',
        'E2E-MOCK-0004',
      ]);

      // AND THE READER IS TOLD THAT NOTHING WAS SAVED.
      await expect(form.locator('[role="alert"]')).toHaveCount(1);
      await expect(form.locator('[role="alert"]')).toHaveText('No change was saved.');
    } finally {
      release();
    }

    // THE CANCELLED FORM IS GONE once the paint of the Cancel lands.
    await expect(form).toHaveCount(0);
  });
});
