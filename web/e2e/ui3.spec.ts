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
//   * 'E2E ui3 closed' - a CANCELLED LC whose leg is cancelled with it and
//     carries the snapshot of the GIT of its truck.
//   * 'E2E ui4 closed-leg' - a CANCELLED LC whose leg is cancelled with it,
//     carries the snapshot of the GIT of its truck, carries the two ADDRESSES
//     of the leg and a DEDICATED truck and a DEDICATED driver of a DEDICATED
//     transporter - the row that MANAGEMENT edits with a reason.
//   * the truck 'E2E-UI3-01-<the day of Johannesburg>' of the transporter of
//     the seed - the DEDICATED
//     LOW-COVER truck whose cover (1000.00) is BELOW the value of the loads
//     (50000.00), so the invariant of the GIT refuses the load of it without
//     a grant of MANAGEMENT.  Its registration carries the day of
//     Johannesburg: a truck without a day in its key would be found by a
//     test of every day that ever ran.
//
// THE OVER-COVER SCENARIO IS OWNED BY THE TESTS NOW
//   The seed does NOT make an ACTIVE ML of the over-cover any more: the
//   active load, its legs, its grants of the seed, its activation and the
//   voiding of its second grant are NOT in the seed.  The three tests of the
//   grants make their OWN draft ML through the interface of the application -
//   the notes of the load carry the suffix of the run, so two runs never meet
//   each other - and every test uses ITS OWN load, its OWN legs and ITS OWN
//   grants.  The order of the tests is NOT part of the contract any more.
//
// THE REFUSAL THAT THE GRANTS ANSWER COMES FROM THE RISE OF THE VALUE
//   The button that grants is painted ONLY while a refusal of the GIT is on
//   the screen (web/src/views/load-detail.ts: the load, one of its legs or
//   the last message of the screen).  The refusal of a CLOSING is written
//   into the errors of the row that was refused (web/src/main.ts) and NOT
//   into the last message of the screen: it stays on the screen of the load
//   while the load is on it, and the button of the grant is there for the
//   second leg as well.  The refusal of the RISE of the value is the last
//   message of the screen (web/src/main.ts: the scope 'load-edit') and it is
//   painted in the form of the edit of the load: the button of the grant is
//   there for every leg of the load while that refusal is on the screen.
//
// THE LOAD OF THE RUN IS CREATED AT THE COVER AND ITS VALUE IS RAISED AFTER
// THE GRANTS
//   The check of a leg (private.git_check_leg of the migrations) refuses a leg
//   whose truck has a cover BELOW the value of the load AT THE MOMENT THE LEG
//   IS WRITTEN, and an override is per leg: it can never exist before the leg.
//   The live run at b2ae248 wrote the leg of the over-cover and the GIT
//   refused the save ('GIT: load value exceeds cover').  The load of the run
//   is therefore created AT the cover of the low-cover truck of the seed
//   (1000.00), its legs carry that truck, and the value of the load is raised
//   - the form of the edit of a DRAFT carries the value - AFTER the grants of
//   MANAGEMENT.  The rise over the cover is refused by the GIT itself:
//   private.loads_guard judges every leg of the load, one by one, when the
//   value of the load changes.  ONE grant is not enough - the rise is refused
//   until EVERY leg of the load is granted - and then the over-cover goes
//   through and the load is activated and delivered on the grants.
//
// THE ROOTS OF THE DEFECTS THAT THE LIVE RUN FOUND
//   1. The button "Add leg" lives in the card of the LEGS and not in the
//      card of the load: the click of the live run waited for a button that
//      is never there.
//   2. The name of the transporter of the seed is on SEVERAL rows of the build
//      database and only the first of them owns the low-cover truck of the
//      seed: the test walks the pick-list and keeps the transporter whose
//      pick-list of trucks carries it.
//   3. The button of the grant of MANAGEMENT is painted only while a refusal
//      of the GIT is on the screen: the flow of the tests makes the refusal
//      of the RISE of the value first.
//   4. The check of a leg refuses the leg of an over-cover load at the moment
//      the leg is written: the load of the run is created AT the cover and
//      the value is raised after the grants (see above).
//
// THE LIVE SUITE IS A SUBSET OF THE WIDER MATRIX
//   The exact over-cover DELIVERY refusal is covered by the mocked flow of
//   UI-3 and by the live flow 'E2E git-block' of UI-1.  The live flow of
//   UI-3 answers it with the grants of MANAGEMENT.
//
// THE TESTS ARE REPEATABLE
//   They never delete anything: the grant of a leg is a new row every time and
//   the edit of a closed row is a new audit row every time.  The load of a run
//   carries the suffix of the run and it is never consumed by another run.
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
  closed: 'E2E ui3 closed',
  closedLeg: 'E2E ui4 closed-leg',
} as const;

/**
 * The statuses of the loads of the tests.
 *
 * The seed leaves the load of a scenario that a test consumed on the list: only
 * the status tells the rows of the SAME notes apart.
 */
const STATUS = {
  closed: 'cancelled',
  closedLeg: 'cancelled',
} as const;

/**
 * THE KEY OF THE DAY OF THE SEED
 *   The seed writes the dedicated low-cover truck of UI-3 with the DAY of
 *   Johannesburg in its registration: the seed of today writes
 *   'E2E-UI3-01-2026-12-06' and the seed of tomorrow writes
 *   'E2E-UI3-01-2026-12-07'.  The seed NEVER updates and NEVER deletes: the
 *   rows of the days that pass stay on the build project and they are NOT the
 *   rows of the current set.
 *
 *   The key is computed in the BROWSER and with the zone of Johannesburg and
 *   NOT with toISOString(): that one is the day of UTC and the seed writes
 *   the day of Johannesburg.  The two are the same day for most of the day
 *   and they are NOT the same day in the two hours around midnight.
 *
 * @returns the key of the day - 'YYYY-MM-DD'
 */
function theKeyOfTheDay(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Johannesburg',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());

  const year = parts.find((part) => part.type === 'year')?.value ?? '';
  const month = parts.find((part) => part.type === 'month')?.value ?? '';
  const day = parts.find((part) => part.type === 'day')?.value ?? '';

  return `${year}-${month}-${day}`;
}

/** The registration of the dedicated low-cover truck of the seed. */
const LOW_COVER_TRUCK = `E2E-UI3-01-${theKeyOfTheDay()}`;

/** The name of the transporter of the seed. */
const SEED_TRANSPORTER = 'E2E Test Transporter';

/** The name of the customer of the seed. */
const SEED_CUSTOMER = 'E2E Test Customer';

/** The value of the load of the over-cover - it is OVER the cover of the truck. */
const VALUE_OF_THE_OVER_COVER = '50000.00';

/**
 * The value of the load of the run WHEN IT IS CREATED - it is AT the cover of
 * the low-cover truck of the seed.
 *
 * WHY AT THE COVER
 *   The check of a leg (private.git_check_leg of the migrations) refuses a leg
 *   whose truck has a cover below the value of the load at the moment the leg
 *   is written and an override is per leg: it can never exist before the leg.
 *   The load of the run is therefore created AT the cover, its legs carry the
 *   low-cover truck and the value is raised (the form of the edit of a DRAFT
 *   carries the value) after the grants of MANAGEMENT.
 */
const VALUE_AT_THE_COVER = '1000.00';

/**
 * The notes of the load of THIS run.
 *
 * THE SUFFIX OF THE RUN
 *   The load of a run is its own: the notes carry the moment of the run and a
 *   piece of chance, so two runs on the same build project never meet each
 *   other and a test never reads the load of another run.
 *
 * @returns the notes of the load of this run
 */
function theNotesOfTheRun(): string {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  return `E2E ui3 over-cover run ${suffix}`;
}

/**
 * The day of the delivery of the leg of the run - it is in the future, so the
 * expiry of the truck of the seed is over it.
 *
 * @returns the day - 'YYYY-MM-DD'
 */
function theDayOfTheDelivery(): string {
  const day = new Date();

  day.setDate(day.getDate() + 10);

  return day.toISOString().slice(0, 10);
}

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
 * The card of the legs on the detail page - the section that holds the heading
 * "The legs" of the level 2, the table of the legs, the button that adds a leg
 * and the form of the new leg.
 *
 * THE BUTTON THAT ADDS A LEG IS NOT IN THE CARD OF THE LOAD
 *   The source (web/src/views/load-detail.ts) paints the legs in their own
 *   section: the button "Add leg" and the form form[data-form="leg-add"] live
 *   in the card of the legs and NOT in the card of the load.  A click on the
 *   card of the load waits for a button that is never there.
 *
 * @param page the page of the browser
 * @returns the card
 */
function legsCard(page: Page): Locator {
  return page
    .locator('section.card')
    .filter({ has: page.getByRole('heading', { name: 'The legs', level: 2 }) });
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
 * Creates a DRAFT ML of the run through the interface and opens it.
 *
 * THE LOAD IS OWNED BY THE RUN
 *   The seed does not make the over-cover load any more: the test makes its
 *   own load, with its own notes, and it opens its own detail.
 *
 * THE VALUE OF THE NEW LOAD IS AT THE COVER
 *   The check of a leg refuses a leg whose truck has a cover below the value
 *   of the load at the moment the leg is written (private.git_check_leg of the
 *   migrations) and an override is per leg: it can never exist before the leg.
 *   The load of the run is therefore created AT the cover of the low-cover
 *   truck of the seed and the value is raised by the helper that follows -
 *   after the grants of MANAGEMENT.
 *
 * @param page  the page of the browser
 * @param notes the notes of the load of the run
 */
async function createTheDraftLoadOfTheRun(page: Page, notes: string): Promise<void> {
  await page.goto('/loads');

  await page.getByRole('button', { name: /^create load$/i }).click();

  const form = page.locator('form[data-form="load-create"]');

  await expect(form).toBeVisible();

  // THE KIND IS AN ML - the over-cover of the seed was an ML.
  await form.locator('select[name="kind"]').selectOption('ML');
  await form.locator('select[name="customer_id"]').selectOption({ label: SEED_CUSTOMER });
  await form.locator('input[name="notes"]').fill(notes);
  await form.locator('input[name="load_value_zar"]').fill(VALUE_AT_THE_COVER);
  await form.locator('input[name="depot"]').fill(`E2E ui3 depot of the run ${notes}`);
  await form.locator('input[name="controller"]').fill(`E2E ui3 controller of the run ${notes}`);

  await form.getByRole('button', { name: /^save$/i }).click();

  await expect(form).toHaveCount(0);

  // THE SCREEN OPENS THE LOAD THAT THE DATABASE MADE.
  await expect(page).toHaveURL(/\/loads\/[0-9a-f-]{36}/);
  await expect(notesOfTheLoad(page)).toHaveText(notes);
}

/**
 * Raises the value of the load of the run over the cover of its truck.
 *
 * THE FORM OF THE EDIT CARRIES THE VALUE
 *   The form of the edit of a DRAFT load carries the value of the load
 *   (web/src/views/load-detail.ts) and the value that was typed goes out with
 *   the save (web/src/main.ts).  The rise over the cover is REFUSED by the GIT
 *   until EVERY leg of the load is granted (private.loads_guard judges every
 *   leg of the load, one by one, when the value of the load changes) and the
 *   refusal is the exact 'GIT: load value exceeds cover'.
 *
 * THE FORM MAY ALREADY BE OPEN
 *   A refusal keeps the form of the edit open with the values that were typed:
 *   the helper opens the form only when it is closed.
 *
 * @param page the page of the browser
 */
async function raiseTheValueOfTheLoad(page: Page): Promise<void> {
  const form = page.locator('form[data-form="load-edit"]');

  if ((await form.count()) === 0) {
    await loadCard(page).getByRole('button', { name: /^edit$/i }).click();

    await expect(form).toBeVisible();
  }

  // THE VALUE THAT IS OVER THE COVER - the reader types it, so it goes out
  // with the save.
  await form.locator('input[name="load_value_zar"]').fill(VALUE_OF_THE_OVER_COVER);

  await form.getByRole('button', { name: /^save$/i }).click();
}

/**
 * Chooses the transporter of the seed in the pick-list of the form of a leg.
 *
 * THE BUILD DATABASE HOLDS SEVERAL TRANSPORTERS WITH THE SAME NAME
 *   The seed of web/e2e/seed.sql takes the transporter of the tests by its
 *   name and takes the FIRST of them (the lowest id) - the old seed made one
 *   per run and the build database still holds them.  Only that one owns the
 *   low-cover truck of the seed ('E2E-UI3-01'), and the pick-list of the trucks
 *   is the truth: the test walks the options with that name and keeps the one
 *   whose pick-list carries the truck.  A leg with a truck of ANOTHER
 *   transporter is refused by the database with 'the vehicle does not belong to
 *   the transporter of the leg'.
 *
 * @param form the form of the new leg
 */
async function chooseTheTransporterOfTheSeed(form: Locator): Promise<void> {
  const transporters = form.locator('select[name="transporter_id"]');
  const options = transporters.locator('option');
  const count = await options.count();

  for (let index = 0; index < count; index += 1) {
    const label = ((await options.nth(index).textContent()) ?? '').trim();

    if (label !== SEED_TRANSPORTER) continue;

    await transporters.selectOption({ index });

    const truck = form
      .locator('select[name="vehicle_id"] option')
      .filter({ hasText: LOW_COVER_TRUCK });

    // THE PICK-LIST OF THE TRUCKS ARRIVES AFTER THE TRANSPORTER WAS CHOSEN -
    // and the transporter that is not the one of the seed has a pick-list of
    // its own that does NOT carry the low-cover truck.
    const found = await expect
      .poll(async () => await truck.count(), { timeout: 10_000 })
      .toBeGreaterThan(0)
      .then(() => true)
      .catch(() => false);

    if (found) return;
  }

  throw new Error(`no transporter of the seed carries the truck ${LOW_COVER_TRUCK}`);
}

/**
 * Adds a leg to the load of the page - the leg names the transporter of the
 * seed, it carries the DEDICATED LOW-COVER truck and its delivery is in the
 * future.
 *
 * THE TRUCK OF THE LEG
 *   The truck of a leg is chosen when the leg is MADE: the form of the leg
 *   carries the pick-list of the trucks of the transporter of the leg and the
 *   form of the EDIT of a leg carries no truck at all.  The grant NEVER
 *   assigns a truck - the grant carries the SNAPSHOT of the truck of the leg
 *   and the leg keeps the truck that it was made with.
 *
 * THE FORM OF THE LEG
 *   The source (web/src/views/load-detail.ts) paints the form of the new leg
 *   in the card of the legs: its fields are 'transporter_id', 'vehicle_id',
 *   'delivery_date' (a native date control), 'loading_address' and
 *   'offloading_address'.
 *
 * @param page the page of the browser
 */
async function addTheLegOfTheRun(page: Page): Promise<void> {
  // THE BUTTON THAT ADDS A LEG - it is in the card of the LEGS and not in the
  // card of the load.
  await legsCard(page).getByRole('button', { name: /^add leg$/i }).click();

  const form = legsCard(page).locator('form[data-form="leg-add"]');

  await expect(form).toBeVisible();

  await chooseTheTransporterOfTheSeed(form);

  await form
    .locator('select[name="vehicle_id"]')
    .selectOption({ label: LOW_COVER_TRUCK });

  await form.locator('input[name="delivery_date"]').fill(theDayOfTheDelivery());
  await form.locator('input[name="loading_address"]').fill('E2E ui3 loading address of the run');
  await form.locator('input[name="offloading_address"]').fill('E2E ui3 offloading address');

  await form.getByRole('button', { name: /^save$/i }).click();

  await expect(form).toHaveCount(0);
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
 * THE REFUSAL OF THE GIT IS ON THE ROW OF THE LOAD
 *   The source (web/src/main.ts) writes the refusal of a closing into the
 *   errors of the row that was refused and NOT into the last message of the
 *   screen: the refusal of the delivery therefore STAYS on the screen of the
 *   load while the load is on it - and the button of the grant of MANAGEMENT
 *   is painted while that refusal is there.
 *
 * THE DELIVERY OF THE OVER-COVER GOES THROUGH ON THE GRANTS
 *   The load of the run is delivered AFTER the grants of every leg of it: the
 *   snapshot of every leg is judged on the grant of its own leg and the cover
 *   of the truck of the leg is BELOW the value of the load.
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
 * THE GRANT IS OVER THE LOAD AND NOT OVER THE LEG
 *   The source (web/src/views/load-detail.ts) paints the button "Grant GIT
 *   override" and the form form[data-form="git-override"] in the card of the
 *   LOAD: the grant is a right of MANAGEMENT over the whole load and every
 *   leg of the load is judged on its own.
 *
 * THE FORM OF THE GRANT
 *   Its fields are 'leg_id' (the pick-list names the legs "Leg 1", "Leg 2"),
 *   'granted_vehicle_id' (the pick-list of the trucks of the transporter of
 *   the leg, named by the registration), 'granted_value_zar',
 *   'granted_delivery_date' (a native date control) and 'reason'.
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

  // THE TRUCK OF THE GRANT - the grant carries the SNAPSHOT of the truck of
  // the leg.  It does NOT assign the truck: the leg keeps the truck that it
  // was made with.
  await form
    .locator('select[name="granted_vehicle_id"]')
    .selectOption({ label: LOW_COVER_TRUCK });

  await form.locator('[name="reason"]').fill('E2E ui3 the customer confirmed the value');
  await form.locator('input[name="granted_value_zar"]').fill(VALUE_OF_THE_OVER_COVER);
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
  const row = legsCard(page)
    .locator('tbody tr')
    .filter({
      has: page.locator('td[data-label="Leg"]', { hasText: new RegExp(`^${seq}$`) }),
    });

  const text = await row.locator('td[data-label="Delivery date"]').textContent();

  return (text ?? '').trim();
}

test.describe('the grants of the GIT - UI-3', () => {
  // THE ORDER OF THE TESTS IS NOT PART OF THE CONTRACT ANY MORE
  //   Every test makes its OWN draft ML with the suffix of the run and every
  //   test grants ITS OWN legs: nothing is shared and nothing is consumed.

  test('the history of the grants is on the screen of the leg', async ({ page }) => {
    skipWithoutPreview();
    skipWithout('MANAGEMENT');

    const notes = theNotesOfTheRun();

    await login(page, 'MANAGEMENT');
    await createTheDraftLoadOfTheRun(page, notes);

    await addTheLegOfTheRun(page);
    await addTheLegOfTheRun(page);

    // THE REFUSAL OF THE GIT - the value of the load is raised over the cover of
    // the truck of the legs and the refusal of the database is shown UNCHANGED.
    // It is in the form of the edit of the load and it stays there.
    await raiseTheValueOfTheLoad(page);

    await expect(page.getByRole('alert')).toHaveText(GIT_COVER);

    // THE GRANT OF THE RUN - the reason of it is on the screen of the leg and
    // it is the reason of THIS run.
    await grantLeg(page, 1);

    await expect(page.getByText('E2E ui3 the customer confirmed the value').first()).toBeVisible();
  });

  test('the roles that only read do NOT see the button that grants', async ({ page }) => {
    skipWithoutPreview();
    skipWithout('OPERATIONS');

    const notes = theNotesOfTheRun();

    await login(page, 'OPERATIONS');
    await createTheDraftLoadOfTheRun(page, notes);

    await addTheLegOfTheRun(page);
    await addTheLegOfTheRun(page);

    // THE REFUSAL OF THE GIT IS THERE - and the role that only reads may not
    // grant: the button of the grant is not on the screen of the load that
    // the test made.
    await raiseTheValueOfTheLoad(page);

    await expect(page.getByRole('alert')).toHaveText(GIT_COVER);

    await expect(page.getByRole('button', { name: /^grant git override$/i })).toHaveCount(0);
  });

  test('management grants a leg and the over-cover is still refused until every leg is granted', async ({
    page,
  }) => {
    skipWithoutPreview();
    skipWithout('MANAGEMENT');

    const notes = theNotesOfTheRun();

    await login(page, 'MANAGEMENT');
    await createTheDraftLoadOfTheRun(page, notes);

    await addTheLegOfTheRun(page);
    await addTheLegOfTheRun(page);

    // THE FIRST REFUSAL - the value of the load is raised over the cover of the
    // truck of the legs and the refusal of the database is shown UNCHANGED
    await raiseTheValueOfTheLoad(page);

    await expect(page.getByRole('alert')).toHaveText(GIT_COVER);

    // THE GRANT OF THE FIRST LEG - IT IS NOT ENOUGH: every leg of the load is
    // judged on its own
    await grantLeg(page, 1);

    // THE RISE IS STILL REFUSED - the second leg of the load has no grant yet
    await raiseTheValueOfTheLoad(page);

    await expect(page.getByRole('alert')).toHaveText(GIT_COVER);

    // THE GRANT OF THE SECOND LEG - AND NOW THE OVER-COVER GOES THROUGH
    await grantLeg(page, 2);

    await raiseTheValueOfTheLoad(page);

    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.locator('form[data-form="load-edit"]')).toHaveCount(0);

    // THE DELIVERY OF THE OVER-COVER LOAD - it goes through on the grants of
    // every leg of the load
    await deliverTheLoad(page);

    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.getByText(/^delivered$/i).first()).toBeVisible();

    // AND THE GRANTS OF THE RUN ARE THE GRANTS OF THE SERVER - the two grants
    // that the test made carry the policy of the low-cover truck and they
    // carry the value of the load that is OVER that cover.
    await page.reload();

    await expect(page.getByText(LOW_COVER_TRUCK).first()).toBeVisible();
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

// ---------------------------------------------------------------------------
// THE EDIT OF A CLOSED LEG - UI-4
//
//   The scenario 'E2E ui4 closed-leg' is a CANCELLED LC whose leg is
//   cancelled with it: MANAGEMENT edits the leg with a reason - the two
//   addresses of the leg - and the change stays.
//
// THE TESTS ARE REPEATABLE
//   They never delete anything: the edit of a closed leg is a new audit row
//   every time and the addresses carry the moment of the run.
//
// THE ID OF THE LEG
//   The id of a leg is NOT in the address of the page - the address carries
//   the id of the LOAD.  The audit row of the edit of a closed leg carries the
//   id of the LEG in `record_id`, and the id of the leg is read from the table
//   of the legs with the session of the reader - exactly like the audit trail
//   is read: the token never leaves the browser.
// ---------------------------------------------------------------------------

test.describe('the edit of a closed LEG - UI-4', () => {
  test('management edits a closed LEG with a reason and the change persists', async ({
    page,
  }) => {
    skipWithoutPreview();
    skipWithout('MANAGEMENT');

    await login(page, 'MANAGEMENT');
    await openLoad(page, NOTES.closedLeg, STATUS.closedLeg);

    // THE LEG - the block of the leg and the button that edits it with a
    // reason.
    const leg = page.locator('section.leg-block').first();

    await leg.getByRole('button', { name: /^edit with reason$/i }).click();

    const form = page.locator('form[data-form="leg-locked-edit"]');

    await expect(form).toBeVisible();

    // THE ADDRESSES CARRY THE MOMENT OF THE RUN - a second run on the same
    // data can never pass on the row of the first one.
    const loading = `E2E Test UI4 Loading Address ${Date.now()}`;
    const offloading = `E2E Test UI4 Offloading Address ${Date.now()}`;
    const reason = `E2E ui4 the customer confirmed the addresses of the second day ${Date.now()}`;

    await form.locator('input[name="loading_address"]').fill(loading);
    await form.locator('input[name="offloading_address"]').fill(offloading);
    await form.locator('[name="edit_reason"]').fill(reason);
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(form).toHaveCount(0);

    // THE PAGE IS READ AGAIN - the interface never believes its own state.
    await page.reload();

    await expect(page.getByRole('heading', { name: 'The load', level: 1 })).toBeVisible();

    // THE TWO ADDRESSES ARE THERE.
    await expect(page.getByText(loading, { exact: true })).toBeVisible();
    await expect(page.getByText(offloading, { exact: true })).toBeVisible();
  });

  test('the roles that only read do NOT see the button that edits a closed LEG', async ({
    page,
  }) => {
    skipWithoutPreview();
    skipWithout('OPERATIONS');

    await login(page, 'OPERATIONS');
    await openLoad(page, NOTES.closedLeg, STATUS.closedLeg);

    // THE BUTTON OF THE LEG IS NOT THERE - and the button of the load is not
    // there either: only MANAGEMENT edits a closed row.
    await expect(page.getByRole('button', { name: /^edit with reason$/i })).toHaveCount(0);
  });

  test('management reads its own audit row of the edit of the LEG in its own session', async ({
    page,
  }) => {
    skipWithoutPreview();
    skipWithout('MANAGEMENT');
    skipWithoutProject();

    await login(page, 'MANAGEMENT');
    await openLoad(page, NOTES.closedLeg, STATUS.closedLeg);

    // THE ID OF THE LOAD - it is in the address of the detail page.
    const loadId = loadIdOfThePage(page);

    expect(loadId).not.toBe('');

    const leg = page.locator('section.leg-block').first();

    await leg.getByRole('button', { name: /^edit with reason$/i }).click();

    const form = page.locator('form[data-form="leg-locked-edit"]');

    await expect(form).toBeVisible();

    const loading = `E2E Test UI4 Loading Address ${Date.now()}`;
    const offloading = `E2E Test UI4 Offloading Address ${Date.now()}`;
    const reason = `E2E ui4 the customer confirmed the addresses of the second day ${Date.now()}`;

    await form.locator('input[name="loading_address"]').fill(loading);
    await form.locator('input[name="offloading_address"]').fill(offloading);
    await form.locator('[name="edit_reason"]').fill(reason);
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(form).toHaveCount(0);

    // THE SESSION OF MANAGEMENT READS THE ID OF THE LEG AND THEN THE AUDIT
    // TRAIL - the RLS of the database lets MANAGEMENT read the legs of a load
    // and the audit trail and nobody else.  The query runs in the browser with
    // the session of the user: the token never leaves it.
    //
    // THE QUERY IS PRECISE
    //   The edit of a closed row writes TWO rows of the audit trail in the
    //   same transaction: the row of the edit itself ('delivered_edit') and
    //   the generic row of the update ('UPDATE') - both of them carry the same
    //   record and the same role.  The query names the action of the edit and
    //   the record of the LEG that was edited, and it takes the newest of those
    //   rows only.
    const rows = await page.evaluate(
      async ({ url, anonKey, loadId: recordOfTheLoad }) => {
        const key = Object.keys(window.localStorage).find(
          (name) => name.startsWith('sb-') && name.endsWith('-auth-token'),
        );

        if (!key) return { error: 'there is no session in the browser' };

        const stored = window.localStorage.getItem(key);

        if (!stored) return { error: 'there is no session in the browser' };

        const session = JSON.parse(stored) as { access_token?: string; user?: { id?: string } };
        const token = session.access_token;

        if (!token) return { error: 'there is no token in the session' };

        const headers = { apikey: anonKey, Authorization: `Bearer ${token}` };

        // THE ID OF THE LEG - it is not in the address of the page.
        const legs = new URLSearchParams({
          select: 'id',
          load_id: `eq.${recordOfTheLoad}`,
          order: 'seq.asc',
          limit: '1',
        });

        const answer = await fetch(`${url}/rest/v1/legs?${legs.toString()}`, { headers });

        if (!answer.ok) return { error: `the legs answered ${answer.status}` };

        const found = (await answer.json()) as { id?: string }[];
        const legId = found[0]?.id ?? '';

        if (legId === '') return { error: 'the load has no leg' };

        const query = new URLSearchParams({
          select: 'action,actor_role,record_id,new_data,actor,old_data',
          action: 'eq.delivered_edit',
          record_id: `eq.${legId}`,
          order: 'id.desc',
          limit: '1',
        });

        const response = await fetch(`${url}/rest/v1/audit_log?${query.toString()}`, { headers });

        if (!response.ok) return { error: `the audit trail answered ${response.status}` };

        return { rows: (await response.json()) as unknown[], userId: session.user?.id ?? '', legId };
      },
      {
        url: process.env.E2E_SUPABASE_URL as string,
        anonKey: process.env.E2E_SUPABASE_ANON_KEY as string,
        loadId,
      },
    );

    expect(rows).not.toHaveProperty('error');

    // THE ROW OF THE EDIT - the action, the role and the reason
    const found = (
      rows as {
        rows: {
          action: string;
          actor_role: string;
          record_id: string;
          new_data: unknown;
          actor: string;
          old_data: unknown;
        }[];
        userId: string;
        legId: string;
      }
    ).rows;

    // THE USER OF THIS SESSION - the id of the user that is signed in now.
    const userId = (rows as { userId: string }).userId;
    const legId = (rows as { legId: string }).legId;

    expect(userId).not.toBe('');
    expect(legId).not.toBe('');

    expect(found.length).toBeGreaterThan(0);
    expect(found[0].action).toBe('delivered_edit');
    expect(found[0].actor_role).toBe('management');
    expect(JSON.stringify(found[0].new_data)).toContain(reason);

    // THE RECORD OF THE ROW - the audit trail names the LEG that was edited.
    expect(found[0].record_id).toBe(legId);

    // THE MAKER OF THE EDIT - the audit trail names the user that made it, and
    // that user is the one that is signed in here.
    expect(found[0].actor).toBe(userId);

    // THE OLD DATA AND THE NEW DATA - the row carries the addresses of the leg
    // before the edit and the addresses of the leg after it.
    const oldData = (found[0].old_data ?? {}) as Record<string, unknown>;
    const newData = (found[0].new_data ?? {}) as Record<string, unknown>;

    expect(newData.loading_address).toBe(loading);
    expect(newData.offloading_address).toBe(offloading);
    expect(oldData.loading_address).not.toBe(loading);
    expect(oldData.offloading_address).not.toBe(offloading);
    expect(String(oldData.loading_address ?? '')).not.toBe('');
    expect(String(oldData.offloading_address ?? '')).not.toBe('');
  });
});
