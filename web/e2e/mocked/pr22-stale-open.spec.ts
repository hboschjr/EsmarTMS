import { expect, test, type Page } from '@playwright/test';
import {
  CUSTOMER_ONE,
  freshState,
  holdTable,
  insertCallsOf,
  installMock,
  LOAD_DRAFT,
  patchCallsOf,
  TRANSPORTER_ONE,
  VEHICLE_ONE,
  type MockState,
} from './support/supabase-mock';
import { addLegButton, createLoadButton, FORM, signIn } from './support/ui2a';
import {
  FORM as FORM3,
  LEG_UI3_CLOSED,
  LEG_UI3_ONE,
  LOAD_UI3,
  LOAD_UI3_CLOSED,
  VEHICLE_UI3_ONE,
  closedLegEditButton,
  grantButton,
  withUi3Rows,
  signIn as signIn3,
} from './support/ui3';

// ---------------------------------------------------------------------------
// PR22-D23: A STALE OPEN MAY NOT REVIVE A CANCELLED FORM.
//
// THE DEFECT THAT IS PROVED HERE
//   The reader opens a form and the read of the Open is STILL PENDING.  The
//   reader cancels the form: the form is thrown away and the paint of the
//   Cancel asks the server again.  That paint is HELD in these tests, so the
//   cancelled form is STILL on the screen.
//
//   The read of the SECOND Open answers LATE - it is STALE: it belongs to a
//   form that was cancelled long ago.  The answer of a stale read must NOT
//   bring the cancelled form back to life: the Save of a cancelled form must
//   write NOTHING and the reader must be told exactly "No change was saved.".
//
// THE RED OF THESE TESTS ON THE PRODUCT CODE OF be903a1
//   The answer of the stale Open revives the cancelled form and the Save of
//   the revived form writes: the write goes out and the tests fail on the
//   assertion about the write.
//
// THE TWO OPENS AND THE TWO GATES
//   The first Open is released (gate A) and its form is on the screen.  The
//   second Open is still pending (gate B) - the poll for the second read is a
//   HARD expectation, so a test that cannot make two Opens pending FAILS and
//   never hides the defect behind a boolean.
// ---------------------------------------------------------------------------

test.setTimeout(60_000);

/**
 * The number of the reads of one table of the fake - the requests are in the
 * log BEFORE the answer is held, so a held read is counted here.
 *
 * @param state the state of the fake
 * @param table the table
 * @returns the number of the reads
 */
function gets(state: MockState, table: string): number {
  return state.requests.filter((request) => request.table === table && request.method === 'GET').length;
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

test.describe('PR22-D23: a stale Open may NOT revive a cancelled form', () => {
  test('PR22-D23: the cancelled form of a new load is not revived by an Open whose read was still pending', async ({
    context,
    page,
  }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    // THE TWO OPENS - the first one is held and the second one is held too.
    const base = gets(state, 'customers');

    const releaseFirst = holdTable(state, 'customers');

    await createLoadButton(page).click();

    await expect.poll(() => gets(state, 'customers')).toBe(base + 1);

    const releaseSecond = holdTable(state, 'customers');

    await createLoadButton(page).click();

    // THE SECOND OPEN IS REALLY PENDING - this is a HARD expectation.
    await expect.poll(() => gets(state, 'customers')).toBe(base + 2);

    // THE FIRST OPEN ANSWERS - its form is on the screen.
    releaseFirst();

    const form = page.locator(FORM.loadCreate);

    await expect(form).toBeVisible();

    // THE FORM IS FILLED WITH GOOD VALUES - a refusal of a value may never
    // hide the defect that is proved here.
    await form.locator('select[name="kind"]').selectOption('LC');
    await form.locator('select[name="customer_id"]').selectOption(CUSTOMER_ONE.id);
    await form.locator('input[name="notes"]').fill('PR22-D23 cancelled load');
    await form.locator('input[name="load_value_zar"]').fill('1000.00');

    const loadsBefore = state.loads.length;

    // THE PAINT OF THE CANCEL IS HELD - the cancelled form stays on the screen.
    const releaseLoads = holdTable(state, 'loads');
    const releaseLegs = holdTable(state, 'legs');

    try {
      const readsBefore = gets(state, 'loads');

      await form.getByRole('button', { name: /^cancel$/i }).click();

      await expect.poll(() => gets(state, 'loads')).toBeGreaterThan(readsBefore);

      // THE CANCELLED FORM IS STILL ON THE SCREEN.
      await expect(
        form,
        'the cancelled form of a new load is NOT on the screen - the window of the stale save does not exist',
      ).toBeVisible();

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'loads');

      // THE STALE READ ANSWERS - it must NOT revive the cancelled form.
      releaseSecond();

      await page.waitForTimeout(800);

      // THE SAVE OF THE CANCELLED FORM - the form is the one of the locator
      // that was captured before the Cancel.
      await form.getByRole('button', { name: /^save$/i }).click();

      expect(
        await wrote,
        'the CANCELLED form of a new load sent a write of the loads',
      ).toBe(false);

      // NOTHING WAS WRITTEN - no INSERT and no PATCH of the loads.
      expect(insertCallsOf(state, 'loads'), 'the CANCELLED form of a new load wrote to the database').toEqual([]);
      expect(patchCallsOf(state, 'loads'), 'the CANCELLED form of a new load wrote to the database').toEqual([]);

      // THE ROWS OF THE FAKE ARE UNCHANGED.
      expect(state.loads.length, 'the CANCELLED form of a new load added a row').toBe(loadsBefore);
      expect(
        state.loads.filter((load) => load.notes === 'PR22-D23 cancelled load'),
        'the CANCELLED form of a new load added a row',
      ).toEqual([]);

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

  test('PR22-D23: the cancelled form of a new leg is not revived by an Open whose read was still pending', async ({
    context,
    page,
  }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    const form = page.locator(FORM.legAdd);

    // THE TWO OPENS - the first one is held and the second one is held too.
    const base = gets(state, 'transporters');

    const releaseFirst = holdTable(state, 'transporters');

    await addLegButton(page).click();

    await expect.poll(() => gets(state, 'transporters')).toBe(base + 1);

    const releaseSecond = holdTable(state, 'transporters');

    await addLegButton(page).click();

    // THE SECOND OPEN IS REALLY PENDING - this is a HARD expectation.
    await expect.poll(() => gets(state, 'transporters')).toBe(base + 2);

    // THE FIRST OPEN ANSWERS - its form is on the screen.
    releaseFirst();

    await expect(form).toBeVisible();

    // THE FORM IS FILLED WITH GOOD VALUES - a refusal of a value may never
    // hide the defect that is proved here.
    await form.locator('select[name="transporter_id"]').selectOption(TRANSPORTER_ONE.id);
    await form.locator('select[name="vehicle_id"]').selectOption(VEHICLE_ONE.id);
    await form.locator('input[name="delivery_date"]').fill('2030-02-02');
    await form.locator('input[name="loading_address"]').fill('PR22-D23 depot');
    await form.locator('input[name="offloading_address"]').fill('PR22-D23 port');

    const legsBefore = state.legs.length;

    // THE PAINT OF THE CANCEL IS HELD - the cancelled form stays on the screen.
    const releaseLoads = holdTable(state, 'loads');
    const releaseLegs = holdTable(state, 'legs');

    try {
      const readsBefore = gets(state, 'loads');

      await form.getByRole('button', { name: /^cancel$/i }).click();

      await expect.poll(() => gets(state, 'loads')).toBeGreaterThan(readsBefore);

      // THE CANCELLED FORM IS STILL ON THE SCREEN.
      await expect(
        form,
        'the cancelled form of a new leg is NOT on the screen - the window of the stale save does not exist',
      ).toBeVisible();

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'legs');

      // THE STALE READ ANSWERS - it must NOT revive the cancelled form.
      releaseSecond();

      await page.waitForTimeout(800);

      // THE SAVE OF THE CANCELLED FORM - the form is the one of the locator
      // that was captured before the Cancel.
      await form.getByRole('button', { name: /^save$/i }).click();

      expect(
        await wrote,
        'the CANCELLED form of a new leg sent a write of the legs',
      ).toBe(false);

      // NOTHING WAS WRITTEN - no INSERT and no PATCH of the legs.
      expect(insertCallsOf(state, 'legs'), 'the CANCELLED form of a new leg wrote to the database').toEqual([]);
      expect(patchCallsOf(state, 'legs'), 'the CANCELLED form of a new leg wrote to the database').toEqual([]);

      // THE ROWS OF THE FAKE ARE UNCHANGED.
      expect(state.legs.length, 'the CANCELLED form of a new leg added a row').toBe(legsBefore);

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

  test('PR22-D23: the cancelled form of a GIT grant is not revived by an Open whose read was still pending', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn3(page);

    await page.goto(`/loads/${LOAD_UI3.id}`);

    // THE REFUSAL OF THE GIT - it is what opens the way to the grant.
    state.patchRefusal = 'GIT: load value exceeds cover';

    await page.getByRole('button', { name: /^deliver$/i }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: /^yes$/i }).click();

    await expect(page.getByRole('alert')).toHaveText('GIT: load value exceeds cover');

    state.patchRefusal = null;

    const form = page.locator(FORM3.override);

    // THE TWO OPENS - the first one is held and the second one is held too.
    const base = gets(state, 'transporter_vehicles') + gets(state, 'vehicles');

    const releaseFirst = holdTable(state, 'vehicles');

    await grantButton(page).first().click();

    await expect
      .poll(() => gets(state, 'transporter_vehicles') + gets(state, 'vehicles'))
      .toBe(base + 1);

    const releaseSecond = holdTable(state, 'vehicles');

    await grantButton(page).first().click();

    // THE SECOND OPEN IS REALLY PENDING - this is a HARD expectation.
    await expect
      .poll(() => gets(state, 'transporter_vehicles') + gets(state, 'vehicles'))
      .toBe(base + 2);

    // THE FIRST OPEN ANSWERS - its form is on the screen.
    releaseFirst();

    await expect(form).toBeVisible();

    // THE FORM IS FILLED WITH GOOD VALUES - a refusal of a value may never
    // hide the defect that is proved here.
    await form.locator('select[name="leg_id"]').selectOption(LEG_UI3_ONE.id);
    await form.locator('[name="reason"]').fill('The customer confirmed the value by phone');
    await form.locator('select[name="granted_vehicle_id"]').selectOption(VEHICLE_UI3_ONE.id);
    await form.locator('input[name="granted_value_zar"]').fill('750000.00');
    await form.locator('input[name="granted_delivery_date"]').fill('2030-01-01');

    const overridesBefore = state.overrides.length;

    // THE PAINT OF THE CANCEL IS HELD - the cancelled form stays on the screen.
    const releaseLoads = holdTable(state, 'loads');
    const releaseLegs = holdTable(state, 'legs');

    try {
      const readsBefore = gets(state, 'loads');

      await form.getByRole('button', { name: /^cancel$/i }).click();

      await expect.poll(() => gets(state, 'loads')).toBeGreaterThan(readsBefore);

      // THE CANCELLED FORM IS STILL ON THE SCREEN.
      await expect(
        form,
        'the cancelled form of a GIT grant is NOT on the screen - the window of the stale save does not exist',
      ).toBeVisible();

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'git_overrides');

      // THE STALE READ ANSWERS - it must NOT revive the cancelled form.
      releaseSecond();

      await page.waitForTimeout(800);

      // THE SAVE OF THE CANCELLED FORM - the form is the one of the locator
      // that was captured before the Cancel.
      await form.getByRole('button', { name: /^save$/i }).click();

      expect(
        await wrote,
        'the CANCELLED form of a GIT grant sent a write of the git_overrides',
      ).toBe(false);

      // NOTHING WAS WRITTEN - no INSERT and no PATCH of the grants.
      expect(
        insertCallsOf(state, 'git_overrides'),
        'the CANCELLED form of a GIT grant wrote to the database',
      ).toEqual([]);
      expect(
        patchCallsOf(state, 'git_overrides'),
        'the CANCELLED form of a GIT grant wrote to the database',
      ).toEqual([]);

      // THE ROWS OF THE FAKE ARE UNCHANGED.
      expect(state.overrides.length, 'the CANCELLED form of a GIT grant added a row').toBe(overridesBefore);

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

  test('PR22-D23: the cancelled form of the edit of a closed leg is not revived by an Open whose read was still pending', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn3(page);

    await page.goto(`/loads/${LOAD_UI3_CLOSED.id}`);

    await expect(closedLegEditButton(page, 1)).toBeVisible();

    const form = page.locator(FORM3.lockedLeg).first();

    // THE TWO OPENS - the first one is held and the second one is held too.
    const base = gets(state, 'transporter_vehicles');

    const releaseFirst = holdTable(state, 'vehicles');

    await closedLegEditButton(page, 1).click();

    await expect.poll(() => gets(state, 'transporter_vehicles')).toBe(base + 1);

    const releaseSecond = holdTable(state, 'vehicles');

    await closedLegEditButton(page, 1).click();

    // THE SECOND OPEN IS REALLY PENDING - this is a HARD expectation.
    await expect.poll(() => gets(state, 'transporter_vehicles')).toBe(base + 2);

    // THE FIRST OPEN ANSWERS - its form is on the screen.
    releaseFirst();

    await expect(form).toBeVisible();

    // THE FORM IS FILLED WITH GOOD VALUES - a refusal of a value may never
    // hide the defect that is proved here.
    await form.locator('input[name="offloading_address"]').fill('PR22-D23 closed port');
    await form.locator('[name="edit_reason"]').fill('The customer confirmed the value by phone');

    const leg = state.legs.find((row) => row.id === LEG_UI3_CLOSED.id);

    // THE PAINT OF THE CANCEL IS HELD - the cancelled form stays on the screen.
    const releaseLoads = holdTable(state, 'loads');
    const releaseLegs = holdTable(state, 'legs');

    try {
      const readsBefore = gets(state, 'loads');

      await form.getByRole('button', { name: /^cancel$/i }).click();

      await expect.poll(() => gets(state, 'loads')).toBeGreaterThan(readsBefore);

      // THE CANCELLED FORM IS STILL ON THE SCREEN.
      await expect(
        form,
        'the cancelled form of the edit of a closed leg is NOT on the screen - the window of the stale save does not exist',
      ).toBeVisible();

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'legs');

      // THE STALE READ ANSWERS - it must NOT revive the cancelled form.
      releaseSecond();

      await page.waitForTimeout(800);

      // THE SAVE OF THE CANCELLED FORM - the form is the one of the locator
      // that was captured before the Cancel.
      await form.getByRole('button', { name: /^save$/i }).click();

      expect(
        await wrote,
        'the CANCELLED form of the edit of a closed leg sent a write of the legs',
      ).toBe(false);

      // NOTHING WAS WRITTEN - no INSERT and no PATCH of the legs.
      expect(
        insertCallsOf(state, 'legs'),
        'the CANCELLED form of the edit of a closed leg wrote to the database',
      ).toEqual([]);
      expect(
        patchCallsOf(state, 'legs'),
        'the CANCELLED form of the edit of a closed leg wrote to the database',
      ).toEqual([]);

      // THE ROW OF THE FAKE IS UNCHANGED.
      expect(leg?.offloading_address).toBe('E2E ui3 closed offloading address');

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
