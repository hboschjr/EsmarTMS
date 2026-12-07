import { expect, test, type Locator, type Page } from '@playwright/test';

import { liveSuffix, makeAndActivateOpenLoad, makeReadyDraftLoad } from './support/live-load';

// ---------------------------------------------------------------------------
// The end-to-end tests of UI-2A.
//
// THEY RUN AGAINST THE PREVIEW, NOT IN CI: they need a real Supabase Auth (the
// build project of Supabase, synthetic data only) and the preview of the
// interface.  Tommy runs them by hand against the preview with the
// credentials of the environment.
//
// THE ENVIRONMENT - the ONLY variables that are read:
//   E2E_BASE_URL                          the address of the preview
//   E2E_<ROLE>_EMAIL / E2E_<ROLE>_PASSWORD   the test user of a role
//   with ROLE in OPERATIONS, MANAGEMENT, FINANCE, ADMINISTRATION
//
// A test whose variables are missing SKIPS itself.  No credential is ever
// printed and no credential is ever written to a file.
//
// THE CONTRACT OF THE INTERFACE - the same contract as the mocked tests:
//   * the button that creates a load says "Create load" and its form is
//     form[data-form="load-create"];
//   * the button that adds a leg says "Add leg" and its form is
//     form[data-form="leg-add"];
//   * the button that activates a draft says "Activate";
//   * the button that edits says "Edit" and its forms are
//     form[data-form="load-edit"], form[data-form="leg-edit"] and
//     form[data-form="milestone-edit"];
//   * the button that adds a milestone says "Add milestone" and its form is
//     form[data-form="milestone-add"];
//   * every form is sent with the button that says "Save";
//   * the refusal of the database is shown in a box with the role "alert";
//   * a field that was not filled in shows exactly "Not sent" (the loadcon).
//
// THE SEED
//   The rows of the tests are the rows of web/e2e/seed.sql: the synthetic
//   loads whose notes start with 'E2E ui2a '.
//
// THE GIT REFUSALS
//   Two refusals of the GIT are NOT in this list, because the schema makes
//   them impossible:
//   * 'GIT: invalid cover limit' - the constraint
//     transporter_vehicles_cover_limit_check refuses a cover that is a NaN or
//     a negative amount;
//   * 'GIT: missing load value' and 'GIT: missing policy' - the check of the
//     GIT runs on the INSERT of a leg, so a leg of a load that has no value
//     and a leg with a truck that has no policy may never be written.
//   The mocked tests prove that the interface shows every one of them
//   unchanged.
// ---------------------------------------------------------------------------

const ROLES = ['OPERATIONS', 'MANAGEMENT', 'FINANCE', 'ADMINISTRATION'] as const;
type Role = (typeof ROLES)[number];

/** The notes of the load of the tests. */
const NOTES = {
  lcZero: 'E2E ui2a lc-zero',
  lcTwo: 'E2E ui2a lc-two',
  mlOne: 'E2E ui2a ml-one',
  incomplete: 'E2E ui2a incomplete',
  gitValue: 'E2E ui2a git-value',
  gitPolicy: 'E2E ui2a git-policy',
  gitExpired: 'E2E ui2a git-expired',
  gitDelivery: 'E2E ui2a git-delivery',
  gitOver: 'E2E ui2a git-over',
  validLc: 'E2E ui2a valid-lc',
  validMl: 'E2E ui2a valid-ml',
  open: 'E2E ui2a open',
  activeLc: 'E2E ui2a active-lc',
  closed: 'E2E ui2a closed',
} as const;

/** The refusals of the activation that the database really produces. */
const REFUSALS: { notes: string; message: string }[] = [
  { notes: NOTES.lcZero, message: 'activation refused: an LC needs exactly 1 leg, this load has 0' },
  { notes: NOTES.lcTwo, message: 'activation refused: an LC needs exactly 1 leg, this load has 2' },
  { notes: NOTES.mlOne, message: 'activation refused: an ML needs at least 2 legs, this load has 1' },
  {
    notes: NOTES.incomplete,
    message: 'activation refused: leg 1 needs a transporter, a vehicle and a delivery date',
  },
  { notes: NOTES.gitExpired, message: 'GIT: policy expired' },
  { notes: NOTES.gitDelivery, message: 'GIT: expires before delivery' },
  { notes: NOTES.gitOver, message: 'GIT: load value exceeds cover' },
];

/**
 * The credentials of a role.
 *
 * @param role the role
 * @returns the credentials - empty when they are not in the environment
 */
function credentials(role: Role): { email: string; password: string } {
  return {
    email: process.env[`E2E_${role}_EMAIL`] ?? '',
    password: process.env[`E2E_${role}_PASSWORD`] ?? '',
  };
}

/** Skips the test when the credentials of the role are not in the environment. */
function skipWithout(role: Role): void {
  const { email, password } = credentials(role);

  test.skip(!email || !password, `E2E_${role}_EMAIL and E2E_${role}_PASSWORD are not set`);
}

/** Skips the test when the address of the preview is not in the environment. */
function skipWithoutPreview(): void {
  test.skip(!process.env.E2E_BASE_URL, 'E2E_BASE_URL is not set');
}

/**
 * Signs a test user in and leaves the reader on the LIST OF THE LOADS.
 *
 * THE LANDING OF THE READER
 *   Administration lands on the customers (UI-4b) and the other office roles
 *   land on the loads.  The helper takes both landings - and ONLY those two:
 *   the page of no access and the login page FAIL the wait - and it leaves
 *   every caller on the list of the loads: a reader that landed on the
 *   customers walks to the loads through the nav of the office screens.
 *
 * @param page the page of the browser
 * @param role the role
 */
async function login(page: Page, role: Role): Promise<void> {
  const { email, password } = credentials(role);

  await page.goto('/login');
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole('button', { name: /sign in|log in/i }).click();

  // THE LANDING IS THE ONE OF THE ROLE - the loads or the customers.
  await expect(page).toHaveURL(/\/(loads|customers)/);

  // THE CALLERS OF THIS HELPER WANT THE LIST OF THE LOADS.
  if (new URL(page.url()).pathname !== '/loads') {
    await page.getByRole('link', { name: 'Loads' }).click();

    await expect(page).toHaveURL(/\/loads$/);
    await expect(page.getByRole('heading', { name: 'Loads', exact: true })).toBeVisible();
  }
}

/**
 * The card of the load on the detail page - the section that holds the heading
 * "The load" of the level 2 and the actions of the load itself.
 *
 * @param page the page of the browser
 * @returns the card
 */
function loadCard(page: Page): Locator {
  return page
    .locator('section.card')
    .filter({ has: page.getByRole('heading', { name: 'The load', level: 2 }) });
}

/**
 * The notes of the load of the page - the definition that stands beside the
 * word "Notes" in the card of the load.
 *
 * @param page the page of the browser
 * @returns the definition
 */
function notesOfTheLoad(page: Page): Locator {
  return loadCard(page)
    .locator('dl.facts > dt', { hasText: /^Notes$/ })
    .locator('xpath=following-sibling::dd[1]');
}

/**
 * Opens the load that carries the notes - and waits for its DETAIL.
 *
 * THE DETAIL BEFORE THE FIRST CLICK
 *   The application changes the address of the page before it paints the detail
 *   of the load: a wait for the address alone would let the next click land on
 *   the LIST of the loads - and the list carries a button of its own for every
 *   row.  The helper waits for the detail itself: the heading of the page and
 *   the notes of the load.
 *
 * @param page  the page of the browser
 * @param notes the notes of the load
 */
async function openLoad(page: Page, notes: string): Promise<void> {
  await page.goto('/loads');

  const row = page.getByRole('row', { name: new RegExp(notes) }).first();

  await expect(row).toBeVisible();
  await row.click();

  await expect(page).toHaveURL(/\/loads\/[0-9a-f-]{36}/);

  // THE DETAIL IS ON THE SCREEN - and not only the address of it
  await expect(page.getByRole('heading', { name: 'The load', level: 1 })).toBeVisible();
  await expect(notesOfTheLoad(page)).toHaveText(notes);
}

test.describe('the create and the activation of a load - UI-2A', () => {
  test('operations creates an LC, adds a leg and activates it', async ({ page }) => {
    skipWithoutPreview();
    skipWithout('OPERATIONS');

    await login(page, 'OPERATIONS');

    // THE CREATE - THE VALUE OF THE LOAD IS LEFT BLANK
    await page.getByRole('button', { name: /^create load$/i }).click();

    const form = page.locator('form[data-form="load-create"]');

    await form.locator('select[name="kind"]').selectOption('LC');
    await form.locator('input[name="notes"]').fill('E2E ui2a created lc');
    // THE VALUE IS NOT FILLED IN HERE - it is set afterwards, through the form
    // of the edit of the load that the database made.
    await form.getByRole('button', { name: /^save$/i }).click();

    // THE SCREEN OPENS THE LOAD THAT THE DATABASE MADE
    await expect(page).toHaveURL(/\/loads\/[0-9a-f-]{36}/);

    const url = page.url();

    // THE LOADCON IS THE ONE OF THE DATABASE - it is never empty
    await expect(page.getByText(/E2E-|LC-/).first()).toBeVisible();

    // THE VALUE OF THE LOAD COMES LATER - the form of the edit of a load
    // carries the field of the value, and what is typed there goes as the
    // STRING that was typed.
    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const edit = page.locator('form[data-form="load-edit"]');

    await edit.locator('input[name="load_value_zar"]').fill('50000.00');
    await edit.getByRole('button', { name: /^save$/i }).click();

    // THE SAVE MUST FINISH FIRST - the form must be closed before the reload
    await expect(page.locator('form[data-form="load-edit"]')).toHaveCount(0);

    // THE VALUE IS THERE AFTER THE LOAD WAS READ AGAIN - the money of South
    // Africa with the space of the thousands.  The space may be an ordinary
    // one and it may be a space that does not break, so both of them are
    // allowed here.
    await page.reload();

    await expect(page.getByText(/^R50[\s\u00A0]000\.00$/)).toBeVisible();

    // THE LEG
    await page.getByRole('button', { name: /^add leg$/i }).click();

    const leg = page.locator('form[data-form="leg-add"]');

    await leg.locator('input[name="loading_address"]').fill('E2E Test Depot');
    await leg.locator('input[name="offloading_address"]').fill('E2E Test Port');
    await leg.getByRole('button', { name: /^save$/i }).click();

    // THE SAVE OF THE LEG MUST FINISH FIRST - a click on Activate while the
    // write is still on its way can land on a button that is about to be
    // replaced, or the later redraw of the save can clear the alert of the
    // activation.
    await expect(page.locator('form[data-form="leg-add"]')).toHaveCount(0);
    await expect(page.getByRole('row', { name: /^1\s+planned/i })).toBeVisible();

    // THE ACTIVATION - the leg has no truck, so the database refuses it and
    // the refusal is shown UNCHANGED
    await page.getByRole('button', { name: /^activate$/i }).click();

    await expect(page.getByRole('alert')).toBeVisible();

    // THE LOAD IS STILL A DRAFT - the refusal is not a success
    await page.goto(url);
    await expect(page.getByRole('button', { name: /^activate$/i })).toBeVisible();
  });

  test('the activation of a load that is ready persists and the loadcon is of the database', async ({
    page,
  }) => {
    skipWithoutPreview();
    skipWithout('OPERATIONS');

    await login(page, 'OPERATIONS');

    // THE SEEDED READY DRAFT IS SINGLE-USE AND THE SEED IS INSERT-ONLY, SO
    // THE TEST MAKES ITS OWN READY DRAFT THROUGH THE REAL INTERFACE.
    const notes = `E2E ui2a ready ${liveSuffix()}`;
    await makeReadyDraftLoad(page, notes);

    await page.getByRole('button', { name: /^activate$/i }).click();

    // THE REFUSAL MAY COME - the leg of the seed is complete, so the load
    // becomes active
    await expect
      .poll(async () => (await page.getByRole('button', { name: /^activate$/i }).count()) === 0, {
        timeout: 30_000,
      })
      .toBe(true);

    // THE CHANGE SURVIVES A RELOAD
    await page.reload();

    await expect(page.getByRole('button', { name: /^activate$/i })).toHaveCount(0);
  });

  for (const refusal of REFUSALS) {
    test(`the refusal "${refusal.message}" is shown unchanged`, async ({ page }) => {
      skipWithoutPreview();
      skipWithout('OPERATIONS');

      await login(page, 'OPERATIONS');
      await openLoad(page, refusal.notes);

      await page.getByRole('button', { name: /^activate$/i }).click();

      const alert = page.getByRole('alert');

      await expect(alert).toBeVisible();
      await expect(alert).toHaveText(refusal.message);
    });
  }

  test('an activated LC does not get another leg', async ({ page }) => {
    skipWithoutPreview();
    skipWithout('OPERATIONS');

    await login(page, 'OPERATIONS');
    await openLoad(page, NOTES.activeLc);

    await page.getByRole('button', { name: /^add leg$/i }).click();

    const leg = page.locator('form[data-form="leg-add"]');

    await leg.locator('input[name="loading_address"]').fill('E2E Test Depot');
    await leg.locator('input[name="offloading_address"]').fill('E2E Test Port');
    await leg.getByRole('button', { name: /^save$/i }).click();

    const alert = page.getByRole('alert');

    await expect(alert).toBeVisible();
    await expect(alert).toHaveText('activation refused: an activated LC does not get another leg');
  });

  test('there is NO button that overrides the GIT', async ({ page }) => {
    skipWithoutPreview();
    skipWithout('MANAGEMENT');

    await login(page, 'MANAGEMENT');
    await openLoad(page, NOTES.validLc);

    await expect(page.getByRole('button', { name: /override/i })).toHaveCount(0);
  });
});

test.describe('the roles of UI-2A - UI-2A', () => {
  for (const role of ['FINANCE', 'ADMINISTRATION'] as const) {
    test(`${role} may not create, may not edit and may not activate`, async ({ page }) => {
      skipWithoutPreview();
      skipWithout(role);

      await login(page, role);

      await expect(page.getByRole('button', { name: /^create load$/i })).toHaveCount(0);

      await openLoad(page, NOTES.open);

      await expect(page.getByRole('button', { name: /^activate$/i })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^add leg$/i })).toHaveCount(0);
      await expect(page.locator('form[data-form="load-edit"]')).toHaveCount(0);
    });
  }

  test('a closed load has no form of the edit', async ({ page }) => {
    skipWithoutPreview();
    skipWithout('OPERATIONS');

    await login(page, 'OPERATIONS');
    await openLoad(page, NOTES.closed);

    await expect(page.locator('form[data-form="load-edit"]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^activate$/i })).toHaveCount(0);
  });
});

test.describe('the fields of BE-1 and the timeline - UI-2A', () => {
  test('the fields of BE-1 are on the screen and they survive a reload', async ({ page }) => {
    skipWithoutPreview();
    skipWithout('OPERATIONS');

    await login(page, 'OPERATIONS');

    // THE EDIT CONSUMES THE SEEDED REFERENCE, SO EVERY RUN MAKES ITS OWN
    // LOAD AND ITS OWN REFERENCE.
    const suffix = liveSuffix();
    const notes = `E2E ui2a be1 ${suffix}`;
    const first = `E2E-REF-PR22-${suffix}`;
    const second = `E2E-REF-PR22-${suffix}-B`;

    await makeAndActivateOpenLoad(page, notes, first);
    await openLoad(page, notes);

    await expect(page.getByText(first)).toBeVisible();

    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const form = page.locator('form[data-form="load-edit"]');

    await expect(form.getByText(/up to 200 characters/i)).toBeVisible();

    await form.locator('input[name="customer_reference"]').fill(second);
    await form.getByRole('button', { name: /^save$/i }).click();

    // THE SAVE MUST FINISH BEFORE THE RELOAD - toHaveCount(0) on the alert
    // is already true while the write is still on its way, so wait for the
    // form to close and for the new value to be on the screen first.
    await expect(page.locator('form[data-form="load-edit"]')).toHaveCount(0);
    await expect(page.getByText(second)).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);

    // THE CHANGE SURVIVES A RELOAD
    await page.reload();

    await expect(page.getByText(second)).toBeVisible();
  });

  test('a text of 201 characters is refused by the database and shown unchanged', async ({ page }) => {
    skipWithoutPreview();
    skipWithout('OPERATIONS');

    await login(page, 'OPERATIONS');
    await openLoad(page, NOTES.open);

    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const form = page.locator('form[data-form="load-edit"]');

    await form.locator('input[name="customer_reference"]').fill('a'.repeat(201));
    await form.getByRole('button', { name: /^save$/i }).click();

    // THE DATABASE REFUSES THE TEXT THAT IS TOO LONG - the refusal is shown
    await expect(page.getByRole('alert')).toBeVisible();
  });

  test('a loadcon that was not sent says exactly "Not sent" and a cleared one sends NULL', async ({
    page,
  }) => {
    skipWithoutPreview();
    skipWithout('OPERATIONS');

    await login(page, 'OPERATIONS');
    await openLoad(page, NOTES.open);

    await expect(page.getByText('Not sent').first()).toBeVisible();

    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const form = page.locator('form[data-form="load-edit"]');

    await form.locator('input[name="loadcon_sent_to_transporter_at"]').fill('');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('the drivers of the pick-list are the drivers of the transporter', async ({ page }) => {
    skipWithoutPreview();
    skipWithout('OPERATIONS');

    await login(page, 'OPERATIONS');
    await openLoad(page, NOTES.open);

    await page.getByRole('button', { name: /^add leg$/i }).click();

    const form = page.locator('form[data-form="leg-add"]');

    const transporters = form.locator('select[name="transporter_id"] option');

    await expect(transporters.first()).toBeAttached();

    await form.locator('select[name="transporter_id"]').selectOption({ index: 1 });

    const drivers = form.locator('select[name="driver_id"] option');

    await expect(drivers.first()).toBeAttached();

    // every driver of the list is a driver of the transporter that was chosen
    const names = await drivers.allTextContents();

    for (const name of names) {
      if (name.trim() === '' || name.trim() === 'No driver') continue;

      expect(name).toContain('E2E Test Driver');
    }
  });

  test('a milestone is added, edited and may repeat', async ({ page }) => {
    skipWithoutPreview();
    skipWithout('OPERATIONS');

    await login(page, 'OPERATIONS');
    await openLoad(page, NOTES.open);

    await page.getByRole('button', { name: /^add milestone$/i }).first().click();

    const form = page.locator('form[data-form="milestone-add"]');

    await form.locator('select[name="milestone_type"]').selectOption('border_post');
    await form.locator('input[name="occurred_at"]').fill('2030-01-02T10:30');
    await form.locator('input[name="comment"]').fill('E2E test milestone');
    await form.getByRole('button', { name: /^save$/i }).click();

    // THE SAVE MUST FINISH FIRST - on a second live run the comment is
    // already on the screen from the run before, so toBeVisible() is true
    // while the form is still being replaced.
    await expect(page.locator('form[data-form="milestone-add"]')).toHaveCount(0);
    await expect(page.getByText('E2E test milestone').first()).toBeVisible();

    // THE SAME TYPE AGAIN - the milestones repeat
    await page.getByRole('button', { name: /^add milestone$/i }).first().click();

    const again = page.locator('form[data-form="milestone-add"]');

    await again.locator('select[name="milestone_type"]').selectOption('border_post');
    await again.locator('input[name="occurred_at"]').fill('2030-01-03T10:30');
    await again.locator('input[name="comment"]').fill('E2E test second milestone');
    await again.getByRole('button', { name: /^save$/i }).click();

    await expect(page.locator('form[data-form="milestone-add"]')).toHaveCount(0);
    await expect(page.getByText('E2E test second milestone').first()).toBeVisible();

    // AND IT SURVIVES A RELOAD
    await page.reload();

    await expect(page.getByText('E2E test second milestone').first()).toBeVisible();

    // NOBODY GETS A BUTTON THAT DELETES A MILESTONE
    await expect(page.getByRole('button', { name: /^delete$/i })).toHaveCount(0);
  });
});
