import { expect, test, type Locator, type Page } from '@playwright/test';

// ---------------------------------------------------------------------------
// The end-to-end tests of UI-3.
//
// THEY RUN AGAINST THE PREVIEW, NOT IN CI: they need a real Supabase Auth (the
// build project of Supabase, synthetic data only) and the preview of the
// interface.  Tommy runs them by hand against the preview with the
// credentials of the environment.
//
// THE ENVIRONMENT - the ONLY variables that are read:
//   E2E_BASE_URL                            the address of the preview
//   E2E_<ROLE>_EMAIL / E2E_<ROLE>_PASSWORD   the test user of a role
//   with ROLE in OPERATIONS, MANAGEMENT, FINANCE, ADMINISTRATION
//   E2E_SUPABASE_URL                        the address of the project - PUBLIC
//   E2E_SUPABASE_ANON_KEY                   the public key of the project
//
// A test whose variables are missing SKIPS itself.  No credential is ever
// printed and no credential is ever written to a file.
//
// THE CONTRACT OF THE INTERFACE - the same contract as the mocked tests:
//   * the button that grants says "Grant GIT override" and its form is
//     form[data-form="git-override"];
//   * the button that edits a closed row says "Edit with reason" and its forms
//     are form[data-form="load-locked-edit"] and
//     form[data-form="leg-locked-edit"];
//   * every form is sent with the button that says "Save";
//   * the refusal of the database is shown in a box with the role "alert";
//   * a form of the grant carries the leg, the reason, the truck, the value
//     and the day.
//
// THE SEED
//   The rows of the tests are the rows of web/e2e/seed.sql:
//   * 'E2E ui3 over-cover' - an ACTIVE ML with TWO legs on the dedicated truck
//     'E2E-UI3-01', whose cover is below the value of the load.  The delivery
//     of the load is refused with 'GIT: load value exceeds cover' until
//     MANAGEMENT grants BOTH legs - the grant of ONE leg carries nothing.
//   * 'E2E ui3 closed' - a CANCELLED LC whose leg is cancelled with it and
//     carries the snapshot of the GIT of its truck.
//
// THE TESTS ARE REPEATABLE
//   They never delete anything: the grant of a leg is a new row every time and
//   the edit of a closed row is a new audit row every time.  The scenario of
//   the over-cover ML is consumed by its delivery - the seed makes a NEW load
//   for the scenario on the next run.
//
// THE DETAIL BEFORE THE FIRST CLICK
//   The application changes the address of the page before it paints the detail
//   of the load: a wait for the address alone would let the next click land on
//   the LIST of the loads - and the list carries a button of its own for every
//   row.  The helper that opens a load therefore waits for the DETAIL itself -
//   the heading of the page and the notes of the load - and every click of a
//   test is the button of the load that the test opened.
// ---------------------------------------------------------------------------

const ROLES = ['OPERATIONS', 'MANAGEMENT', 'FINANCE', 'ADMINISTRATION'] as const;
type Role = (typeof ROLES)[number];

/** The notes of the loads of the tests. */
const NOTES = {
  overCover: 'E2E ui3 over-cover',
  closed: 'E2E ui3 closed',
} as const;

/**
 * The statuses of the loads of the tests.
 *
 * The seed leaves the load of a scenario that a test consumed on the list: only
 * the status tells the rows of the SAME notes apart.
 */
const STATUS = {
  overCover: 'active',
  closed: 'cancelled',
} as const;

/** The refusal of the GIT that the database really produces. */
const GIT_COVER = 'GIT: load value exceeds cover';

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

/** Skips the test when the address of the project is not in the environment. */
function skipWithoutProject(): void {
  test.skip(
    !process.env.E2E_SUPABASE_URL || !process.env.E2E_SUPABASE_ANON_KEY,
    'E2E_SUPABASE_URL and E2E_SUPABASE_ANON_KEY are not set',
  );
}

/**
 * Signs a test user in.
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

  await expect(page).toHaveURL(/\/loads/);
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
 * Opens the load that carries the notes and the status - and waits for its
 * DETAIL.
 *
 * THE ROW OF THE LOAD
 *   The row is the one whose notes AND whose status are the ones of the test:
 *   the seed leaves the load of a scenario that a test consumed on the list,
 *   and only the status tells the rows of the SAME notes apart.
 *
 * THE DETAIL BEFORE THE FIRST CLICK
 *   The application changes the address of the page before it paints the detail
 *   of the load: a wait for the address alone would let the next click land on
 *   the LIST of the loads - and the list carries a button of its own for every
 *   row.  The helper waits for the detail itself: the heading of the page and
 *   the notes of the load.
 *
 * @param page   the page of the browser
 * @param notes  the notes of the load
 * @param status the status of the load
 */
async function openLoad(page: Page, notes: string, status: string): Promise<void> {
  await page.goto('/loads');

  const row = page
    .getByRole('row', { name: new RegExp(notes) })
    .filter({
      has: page.locator('td[data-label="Status"]', { hasText: new RegExp(`^${status}$`) }),
    });

  // THE NEWEST OF THE ROWS - the list is the newest first and the seed takes
  // the newest load of the scenario.
  await expect(row.first()).toBeVisible();
  await row.first().click();

  await expect(page).toHaveURL(/\/loads\/[0-9a-f-]{36}/);

  // THE DETAIL IS ON THE SCREEN - and not only the address of it
  await expect(page.getByRole('heading', { name: 'The load', level: 1 })).toBeVisible();
  await expect(notesOfTheLoad(page)).toHaveText(notes);
}

/**
 * The id of the load of the page - it is in the address of the detail.
 *
 * THE ID OF THE AUDIT ROW
 *   The audit row of the edit of a closed row carries the id of the row that
 *   was edited in `record_id` - and the id of a load is the uuid of its
 *   address.
 *
 * @param page the page of the browser
 * @returns the id of the load - empty when the address carries none
 */
function loadIdOfThePage(page: Page): string {
  const match = /\/loads\/([0-9a-f-]{36})/.exec(page.url());

  return match?.[1] ?? '';
}

/**
 * Delivers the load of the page - the button of the card of the load and NOT
 * a button of the list of the loads.
 *
 * @param page the page of the browser
 */
async function deliverTheLoad(page: Page): Promise<void> {
  await loadCard(page).getByRole('button', { name: /^deliver$/i }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^yes$/i }).click();
}

/**
 * Grants the GIT of ONE leg of the load of the page.
 *
 * @param page the page of the browser
 * @param seq  the sequence of the leg
 */
async function grantLeg(page: Page, seq: number): Promise<void> {
  // THE BUTTON THAT GRANTS - it belongs to the LOAD and not to the leg: the
  // grant is a right of management over the whole load and every leg of the
  // load is judged on its own.
  await loadCard(page).getByRole('button', { name: /^grant git override$/i }).click();

  const form = loadCard(page).locator('form[data-form="git-override"]');

  await expect(form).toBeVisible();

  // THE LEG OF THE GRANT - the pick-list names the legs "Leg 1", "Leg 2" and
  // its first option is the empty one: the grant is for ONE leg.
  await form.locator('select[name="leg_id"]').selectOption({ label: `Leg ${seq}` });
  await form.locator('[name="reason"]').fill('E2E ui3 the customer confirmed the value');
  await form.locator('input[name="granted_value_zar"]').fill('50000.00');
  await form
    .locator('input[name="granted_delivery_date"]')
    .fill(await deliveryDateOf(page, seq));

  await form.getByRole('button', { name: /^save$/i }).click();

  // THE SAVE MUST FINISH FIRST - the form must be closed before the next step
  await expect(page.locator('form[data-form="git-override"]')).toHaveCount(0);
}

/**
 * The day of a leg of the load of the page - it is in the row of the leg in
 * the table of the legs.
 *
 * @param page the page of the browser
 * @param seq  the sequence of the leg
 * @returns the day of the leg
 */
async function deliveryDateOf(page: Page, seq: number): Promise<string> {
  const row = page
    .locator('section.card')
    .filter({ has: page.getByRole('heading', { name: 'The legs', level: 2 }) })
    .locator('tbody tr')
    .filter({
      has: page.locator('td[data-label="Leg"]', { hasText: new RegExp(`^${seq}$`) }),
    });

  const text = await row.locator('td[data-label="Delivery date"]').textContent();

  return (text ?? '').trim();
}

test.describe('the grants of the GIT - UI-3', () => {
  // THE ORDER OF THE TESTS IS PART OF THE CONTRACT
  //   The scenario of the over-cover ML is CONSUMED by its delivery: the
  //   delivery closes the load and the seed makes a NEW one for the next run -
  //   inside ONE run there is only ONE active load of the notes.
  //
  //   THE TEST THAT DELIVERS STAYS LAST: the two tests that only read need
  //   that active load of the seed - with the grant of the seed on its leg 1 -
  //   and the delivery of that load leaves nothing for a test that follows.
  //   A test that only reads may never run after the one that delivers.

  test('the history of the grants is on the screen of the leg', async ({ page }) => {
    skipWithoutPreview();
    skipWithout('MANAGEMENT');

    await login(page, 'MANAGEMENT');
    await openLoad(page, NOTES.overCover, STATUS.overCover);

    // THE REASON OF THE GRANT OF THE SEED IS ON THE SCREEN
    await expect(page.getByText('E2E seed: a synthetic management grant for the browser tests')).toBeVisible();
  });

  test('the roles that only read do NOT see the button that grants', async ({ page }) => {
    skipWithoutPreview();
    skipWithout('OPERATIONS');

    await login(page, 'OPERATIONS');
    await openLoad(page, NOTES.overCover, STATUS.overCover);

    await expect(page.getByRole('button', { name: /^grant git override$/i })).toHaveCount(0);
  });

  test('management grants a leg and the delivery of the load is still refused', async ({
    page,
  }) => {
    skipWithoutPreview();
    skipWithout('MANAGEMENT');

    await login(page, 'MANAGEMENT');
    await openLoad(page, NOTES.overCover, STATUS.overCover);

    // THE DELIVERY IS REFUSED - the value of the load is over the cover of the
    // truck and the refusal of the database is shown UNCHANGED
    await deliverTheLoad(page);

    await expect(page.getByRole('alert')).toHaveText(GIT_COVER);

    // THE GRANT OF THE FIRST LEG - IT IS NOT ENOUGH: every leg of the load is
    // judged on its own
    await grantLeg(page, 1);

    await deliverTheLoad(page);

    await expect(page.getByRole('alert')).toHaveText(GIT_COVER);

    // THE GRANT OF THE SECOND LEG - AND NOW THE DELIVERY GOES THROUGH
    await grantLeg(page, 2);

    await deliverTheLoad(page);

    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.getByText(/^delivered$/i).first()).toBeVisible();
  });
});

test.describe('the edit of a closed row - UI-3', () => {
  test('management edits a closed load with a reason and the change persists', async ({
    page,
  }) => {
    skipWithoutPreview();
    skipWithout('MANAGEMENT');

    await login(page, 'MANAGEMENT');
    await openLoad(page, NOTES.closed, STATUS.closed);

    await loadCard(page).getByRole('button', { name: /^edit with reason$/i }).click();

    const form = page.locator('form[data-form="load-locked-edit"]');

    await expect(form).toBeVisible();

    const depot = `E2E Test UI3 Depot ${Date.now()}`;

    await form.locator('input[name="depot"]').fill(depot);
    await form
      .locator('[name="edit_reason"]')
      .fill('E2E ui3 the customer confirmed the depot of the second day');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(form).toHaveCount(0);

    // THE CHANGE IS THERE AFTER THE PAGE WAS READ AGAIN
    await page.reload();

    await expect(page.getByText(depot)).toBeVisible();
  });

  test('the roles that only read do NOT see the button that edits a closed row', async ({
    page,
  }) => {
    skipWithoutPreview();
    skipWithout('OPERATIONS');

    await login(page, 'OPERATIONS');
    await openLoad(page, NOTES.closed, STATUS.closed);

    await expect(page.getByRole('button', { name: /^edit with reason$/i })).toHaveCount(0);
  });

  test('management reads its own audit row of the edit in its own session', async ({ page }) => {
    skipWithoutPreview();
    skipWithout('MANAGEMENT');
    skipWithoutProject();

    await login(page, 'MANAGEMENT');
    await openLoad(page, NOTES.closed, STATUS.closed);

    // THE ID OF THE LOAD - it is in the address of the detail page and it is
    // the record of the audit row of the edit
    const loadId = loadIdOfThePage(page);

    expect(loadId).not.toBe('');

    await loadCard(page).getByRole('button', { name: /^edit with reason$/i }).click();

    const form = page.locator('form[data-form="load-locked-edit"]');

    const controller = `E2E Test UI3 Controller ${Date.now()}`;

    // THE REASON IS FRESH - it carries the moment of the run: a second run on
    // the same data can never pass on the row of the first one
    const reason = `E2E ui3 the customer confirmed the controller of the second day ${Date.now()}`;

    await form.locator('input[name="controller"]').fill(controller);
    await form.locator('[name="edit_reason"]').fill(reason);
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(form).toHaveCount(0);

    // THE SESSION OF MANAGEMENT READS THE AUDIT TRAIL - the RLS of the
    // database lets MANAGEMENT read it and nobody else.  The query runs in the
    // browser with the session of the user: the token never leaves it.
    //
    // THE QUERY IS PRECISE
    //   The edit of a closed row writes TWO rows of the audit trail in the
    //   same transaction: the row of the edit itself ('delivered_edit') and
    //   the generic row of the update ('UPDATE') - both of them carry the same
    //   record and the same role.  The newest row of the WHOLE table is
    //   therefore not the row of this edit - it may even belong to another
    //   test.  The query names the action of the edit and the record of the
    //   load that was edited, and it takes the newest of those rows only.
    const rows = await page.evaluate(
      async ({ url, anonKey, recordId }) => {
        const key = Object.keys(window.localStorage).find(
          (name) => name.startsWith('sb-') && name.endsWith('-auth-token'),
        );

        if (!key) return { error: 'there is no session in the browser' };

        const stored = window.localStorage.getItem(key);

        if (!stored) return { error: 'there is no session in the browser' };

        const session = JSON.parse(stored) as { access_token?: string; user?: { id?: string } };
        const token = session.access_token;

        if (!token) return { error: 'there is no token in the session' };

        const query = new URLSearchParams({
          select: 'action,actor_role,record_id,new_data,actor,old_data',
          action: 'eq.delivered_edit',
          record_id: `eq.${recordId}`,
          order: 'id.desc',
          limit: '1',
        });

        const response = await fetch(`${url}/rest/v1/audit_log?${query.toString()}`, {
          headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
        });

        if (!response.ok) return { error: `the audit trail answered ${response.status}` };

        return { rows: (await response.json()) as unknown[], userId: session.user?.id ?? '' };
      },
      {
        url: process.env.E2E_SUPABASE_URL as string,
        anonKey: process.env.E2E_SUPABASE_ANON_KEY as string,
        recordId: loadId,
      },
    );

    expect(rows).not.toHaveProperty('error');

    // THE ROW OF THE EDIT - the action, the role and the reason
    const found = (
      rows as {
        rows: {
          action: string;
          actor_role: string;
          new_data: unknown;
          actor: string;
          old_data: unknown;
        }[];
        userId: string;
      }
    ).rows;

    // THE USER OF THIS SESSION - the id of the user that is signed in now.
    const userId = (rows as { userId: string }).userId;

    expect(userId).not.toBe('');

    expect(found.length).toBeGreaterThan(0);
    expect(found[0].action).toBe('delivered_edit');
    expect(found[0].actor_role).toBe('management');
    expect(JSON.stringify(found[0].new_data)).toContain(reason);

    // THE MAKER OF THE EDIT - the audit trail names the user that made it, and
    // that user is the one that is signed in here.
    expect(found[0].actor).toBe(userId);

    // THE OLD DATA AND THE NEW DATA - the row carries the controller of the row
    // before the edit and the controller of the row after it.
    const oldData = (found[0].old_data ?? {}) as Record<string, unknown>;
    const newData = (found[0].new_data ?? {}) as Record<string, unknown>;

    expect(newData.controller).toBe(controller);
    expect(oldData.controller).not.toBe(controller);
    expect(String(oldData.controller ?? '')).not.toBe('');
  });
});
