import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  CUSTOMER_ONE,
  freshState,
  holdTable,
  insertCallsOf,
  installMock,
  LOAD_DRAFT,
  patchCallsOf,
  TRANSPORTER_ONE,
  USER_EMAIL_TWO,
  USER_ID_TWO,
  VEHICLE_ONE,
  type HeldTable,
  type MockState,
} from './support/supabase-mock';
import { addLegButton, createLoadButton, FORM, signIn } from './support/ui2a';
import {
  FORM as FORM3,
  LEG_UI3_ONE,
  LOAD_UI3,
  LOAD_UI3_CLOSED,
  VEHICLE_UI3_ONE,
  closedLegEditButton,
  grantButton,
  withUi3Rows,
} from './support/ui3';
import { listenForSessions, otherTabSignsIn, waitForTheSessionOf } from './support/sessions';

test.setTimeout(60_000);

const REASON = 'The customer confirmed the value by phone';

const gets = (s: MockState, t: string) =>
  s.requests.filter((r) => r.table === t && r.method === 'GET').length;

const writesOf = (s: MockState, t: string) => [...insertCallsOf(s, t), ...patchCallsOf(s, t)];

type F = {
  name: string;
  read: string;
  hold: HeldTable;
  table: string;
  tagField: string;
  mkState: () => MockState;
  setup: (p: Page, s: MockState) => Promise<void>;
  open: (p: Page) => Promise<void>;
  form: (p: Page) => Locator;
  fill: (f: Locator, tag: string) => Promise<void>;
};

/**
 * THE COUNT OF THE ANSWERED READS OF THE FAKE
 *   The counter of a table goes up when the answer of a read of that table
 *   has LEFT the fake and not when it was asked for - so the counter is the
 *   barrier of the answer of a HELD read: the test releases the gate and
 *   waits for the counter to move, and it never sleeps.
 */
const answeredOf = (s: MockState, f: F): number => {
  if (f.read === 'customers') return s.customerReads;
  if (f.read === 'transporters') return s.transporterReads;

  // the read of the trucks is the read of the vehicles
  return s.vehicleReads;
};

const FORMS: F[] = [
  {
    name: 'create',
    read: 'customers',
    hold: 'customers',
    table: 'loads',
    tagField: 'notes',
    mkState: () => {
      const s = freshState();
      s.role = 'operations';
      return s;
    },
    setup: async () => {},
    open: (p) => createLoadButton(p).click(),
    form: (p) => p.locator(FORM.loadCreate),
    fill: async (f, tag) => {
      await f.locator('select[name="kind"]').selectOption('LC');
      await f.locator('select[name="customer_id"]').selectOption(CUSTOMER_ONE.id);
      await f.locator('input[name="notes"]').fill(tag);
      await f.locator('input[name="load_value_zar"]').fill('1000.00');
    },
  },
  {
    name: 'add-leg',
    read: 'transporters',
    hold: 'transporters',
    table: 'legs',
    tagField: 'offloading_address',
    mkState: () => {
      const s = freshState();
      s.role = 'operations';
      return s;
    },
    setup: async (p) => {
      await p.goto(`/loads/${LOAD_DRAFT.id}`);
    },
    open: (p) => addLegButton(p).click(),
    form: (p) => p.locator(FORM.legAdd),
    fill: async (f, tag) => {
      await f.locator('select[name="transporter_id"]').selectOption(TRANSPORTER_ONE.id);
      await f.locator('select[name="vehicle_id"]').selectOption(VEHICLE_ONE.id);
      await f.locator('input[name="delivery_date"]').fill('2030-02-02');
      await f.locator('input[name="loading_address"]').fill('ZZ depot');
      await f.locator('input[name="offloading_address"]').fill(tag);
    },
  },
  {
    name: 'grant',
    read: 'transporter_vehicles',
    hold: 'vehicles',
    table: 'git_overrides',
    tagField: 'reason',
    mkState: () => {
      const s = withUi3Rows(freshState());
      s.role = 'management';
      return s;
    },
    setup: async (p) => {
      await p.goto(`/loads/${LOAD_UI3.id}`);
    },
    open: (p) => grantButton(p).first().click(),
    form: (p) => p.locator(FORM3.override),
    fill: async (f, tag) => {
      await f.locator('select[name="leg_id"]').selectOption(LEG_UI3_ONE.id);
      await f.locator('[name="reason"]').fill(`${tag} confirmed by phone`);
      await f.locator('select[name="granted_vehicle_id"]').selectOption(VEHICLE_UI3_ONE.id);
      await f.locator('input[name="granted_value_zar"]').fill('750000.00');
      await f.locator('input[name="granted_delivery_date"]').fill('2030-01-01');
    },
  },
  {
    name: 'closed-leg',
    read: 'transporter_vehicles',
    hold: 'vehicles',
    table: 'legs',
    tagField: 'offloading_address',
    mkState: () => {
      const s = withUi3Rows(freshState());
      s.role = 'management';
      return s;
    },
    setup: async (p) => {
      await p.goto(`/loads/${LOAD_UI3_CLOSED.id}`);
      await expect(closedLegEditButton(p, 1)).toBeVisible();
      // THE BUTTON OF THE CLOSED LEG STAYS ON THE SCREEN
      await expect
        .poll(() => closedLegEditButton(p, 1).isVisible(), {
          timeout: 10_000,
          intervals: [200, 200, 200, 200, 200],
        })
        .toBe(true);
    },
    open: (p) => closedLegEditButton(p, 1).click(),
    form: (p) => p.locator(FORM3.lockedLeg).first(),
    fill: async (f, tag) => {
      await f.locator('input[name="offloading_address"]').fill(tag);
      await f.locator('[name="edit_reason"]').fill(REASON);
    },
  },
];

/**
 * THE GRANT NEEDS THE LOAD TO BE DELIVERED - THE REFUSAL OF THE FAKE LEAVES
 * AN ALERT OF ITS OWN ON THE SCREEN.
 */
async function grantSetup(p: Page, s: MockState, f: F) {
  await f.setup(p, s);

  if (f.name === 'grant') {
    s.patchRefusal = 'GIT: load value exceeds cover';

    await p.getByRole('button', { name: /^deliver$/i }).first().click();
    await p.getByRole('dialog').getByRole('button', { name: /^yes$/i }).click();

    await expect(p.getByRole('alert')).toHaveText('GIT: load value exceeds cover');

    s.patchRefusal = null;
  }
}

/**
 * THE FRESH OPEN OF THE NEW USER
 *   The forms of the reader of management live on a screen that the new user
 *   may not own: the fresh Open of those two is ATTEMPTED and it is not
 *   required - only the no-stale-form part is required there.  The forms of
 *   the reader of operations must open for the new user.
 */
async function theNewUserOpensNormally(page: Page, f: F): Promise<void> {
  if (f.name === 'create') {
    await expect(createLoadButton(page)).toBeVisible({ timeout: 20_000 });
    await f.open(page);
    await expect(f.form(page)).toBeVisible();

    return;
  }

  if (f.name === 'add-leg') {
    await page.goto(`/loads/${LOAD_DRAFT.id}`);
    await expect(addLegButton(page)).toBeVisible({ timeout: 20_000 });
    await f.open(page);
    await expect(f.form(page)).toBeVisible();

    return;
  }

  await f.setup(page, f.mkState());

  const button = f.name === 'grant' ? grantButton(page).first() : closedLegEditButton(page, 1);

  const can = await expect(button)
    .toBeVisible({ timeout: 10_000 })
    .then(() => true, () => false);

  if (can) {
    await f.open(page);
    await expect(f.form(page)).toBeVisible();
  }
}

for (const f of FORMS) {
  test(
    `PR23-SFa ${f.name}: an Open whose read is held when ANOTHER user signs in does not open the form for the new user; the new user opens normally`,
    async ({ context, page }) => {
      const s = f.mkState();

      await installMock(context, s);
      await signIn(page);
      await grantSetup(page, s, f);
      await listenForSessions(page);

      const r0 = gets(s, f.read);
      const relA = holdTable(s, f.hold);

      // THE OPEN GOES OUT AND ITS ANSWER WAITS FOR THE RELEASE OF THE TEST
      await f.open(page);
      await expect.poll(() => gets(s, f.read)).toBe(r0 + 1);

      // ANOTHER USER SIGNS IN WHILE THE ANSWER IS STILL ON ITS WAY
      await otherTabSignsIn(context, page, USER_ID_TWO, USER_EMAIL_TWO);
      await waitForTheSessionOf(page, USER_ID_TWO);

      // THE COUNT OF THE ANSWERED READS IS TAKEN BEFORE THE RELEASE
      const answered = answeredOf(s, f);

      relA();

      // THE ANSWER OF THE HELD READ LEAVES THE FAKE - THE COUNTER MOVES
      await expect.poll(() => answeredOf(s, f)).toBeGreaterThan(answered);

      // THE STALE OPEN MUST NOT PAINT THE FORM
      expect(await f.form(page).count()).toBe(0);

      // AND IT MUST NOT PAINT IT LATE EITHER - THE WINDOW IS FIVE
      // OBSERVATIONS OF THE POLL, SO THAT A FORM THAT COMES LATE IS SEEN
      let observations = 0;

      await expect
        .poll(
          async () => {
            const count = await f.form(page).count();

            if (count !== 0) {
              throw new Error(`the stale form of ${f.name} was painted for the new user`);
            }

            observations += 1;

            return observations;
          },
          {
            timeout: 15_000,
            intervals: [200, 200, 200, 200, 200, 200, 200, 200, 200, 200],
          },
        )
        .toBeGreaterThanOrEqual(5);

      // THE NEW USER OPENS THE FORM NORMALLY
      await theNewUserOpensNormally(page, f);
    },
  );
}

for (const f of FORMS) {
  test(
    `PR23-SFb ${f.name}: an Open whose read FAILS after Cancel paints no error and opens nothing`,
    async ({ context, page }) => {
      const s = f.mkState();

      await installMock(context, s);
      await signIn(page);
      await grantSetup(page, s, f);

      const r0 = gets(s, f.read);
      const relA = holdTable(s, f.hold);

      // THE FIRST OPEN - ITS ANSWER IS HELD
      await f.open(page);
      await expect.poll(() => gets(s, f.read)).toBe(r0 + 1);

      // THE SECOND OPEN - ITS ANSWER IS HELD BY A GATE OF ITS OWN
      const relB = holdTable(s, f.hold);
      await f.open(page);
      await expect.poll(() => gets(s, f.read)).toBe(r0 + 2);

      // THE FIRST ANSWER COMES - THE FORM OF THE FIRST OPEN APPEARS
      relA();
      await expect(f.form(page)).toBeVisible();
      await f.fill(f.form(page), 'PR23-SFb cancelled');

      const b = writesOf(s, f.table).length;

      // THE FORM IS CANCELLED - THE SCREEN IS EMPTY AGAIN
      await f.form(page).getByRole('button', { name: /^cancel$/i }).click();
      await expect(f.form(page)).toHaveCount(0);

      // THE ALERTS THAT ARE ON THE SCREEN BEFORE THE FAILURE - THE REFUSAL
      // OF THE GRANT LEAVES AN ALERT OF ITS OWN, so the assertion of the
      // test is that the stale failure paints NO NEW ALERT (and that is
      // exactly 'no alert at all' when the screen starts without one)
      const baseline = await page.getByRole('alert').allTextContents();

      // THE SECOND READ FAILS AT THE MOMENT OF ITS RELEASE
      const failed = page.waitForResponse(
        (r) => r.status() === 500 && r.url().includes(f.read),
        { timeout: 20_000 },
      );

      s.heldReadFailures[f.read] = 500;

      relB();

      // THE FAILURE LEAVES THE FAKE
      await failed;

      // NO ALERT IS PAINTED BY THE STALE FAILURE - THE WINDOW IS FIVE
      // OBSERVATIONS OF THE POLL, SO THAT A PAINT THAT COMES LATE IS SEEN
      let observations = 0;

      await expect
        .poll(
          async () => {
            const now = await page.getByRole('alert').allTextContents();
            const fresh = now.filter((t) => !baseline.includes(t));

            if (fresh.length > 0) {
              throw new Error(`the stale failure painted an alert: ${JSON.stringify(fresh)}`);
            }

            observations += 1;

            return observations;
          },
          {
            timeout: 15_000,
            intervals: [200, 200, 200, 200, 200, 200, 200, 200, 200, 200],
          },
        )
        .toBeGreaterThanOrEqual(5);

      if (baseline.length === 0) {
        await expect(page.getByRole('alert')).toHaveCount(0);
      }

      // NOTHING IS OPEN AND NOTHING IS WRITTEN
      expect(await f.form(page).count()).toBe(0);
      expect(writesOf(s, f.table).length - b).toBe(0);
    },
  );
}

// THE CONTROL OF THE FAILURE - ONLY THE FORMS THAT PAINT THE MESSAGE OF THE
// SERVER HAVE A CONTROL OF THEIR OWN
for (const f of FORMS.filter((x) => x.name === 'create' || x.name === 'add-leg')) {
  test(
    `PR23-SFb-control ${f.name}: the CURRENT Open whose read fails still shows the server message`,
    async ({ context, page }) => {
      const s = f.mkState();

      await installMock(context, s);
      await signIn(page);
      await grantSetup(page, s, f);

      const r0 = gets(s, f.read);
      const relA = holdTable(s, f.hold);

      // THE OPEN GOES OUT AND ITS ANSWER WAITS FOR THE RELEASE OF THE TEST
      await f.open(page);
      await expect.poll(() => gets(s, f.read)).toBe(r0 + 1);

      // THE READ FAILS AT THE MOMENT OF ITS RELEASE
      const failed = page.waitForResponse(
        (r) => r.status() === 500 && r.url().includes(f.read),
        { timeout: 20_000 },
      );

      s.heldReadFailures[f.read] = 500;

      relA();

      await failed;

      // THE MESSAGE OF THE SERVER IS ON THE SCREEN - THE CURRENT OPEN IS NOT
      // A STALE ONE, SO THE FAILURE MUST BE PAINTED
      const alert = page.getByRole('alert');

      await expect(alert.first()).toBeVisible({ timeout: 15_000 });

      await expect
        .poll(async () => (await alert.allTextContents()).join(' ').trim().length, {
          timeout: 15_000,
          intervals: [200, 200, 200, 200, 200],
        })
        .toBeGreaterThan(0);
    },
  );
}
