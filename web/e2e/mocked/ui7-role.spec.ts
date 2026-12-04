import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';

import {
  STORAGE_KEY,
  USER_EMAIL,
  USER_ID,
  callsOf,
  freshState,
  holdTable,
  installMock,
  restCallsOf,
  writeSession,
  type MockState,
} from './support/supabase-mock';
import { signIn } from './support/ui4b';
import { waitForTheQuiet } from './support/paint';
import {
  OPERATIONS,
  REQUEST_UI7_APPROVED_SCHEDULE,
  REQUEST_UI7_APPROVED_TRANSPORTER,
  REQUEST_UI7_PENDING_SCHEDULE,
  REQUEST_UI7_PENDING_TRANSPORTER,
  createForm,
  decideForm,
  openTheSection,
  theDialogOfTheFinalStep,
  theFormOfTheCreate,
  theFormOfTheDecision,
  theRowOfTheRequest,
  withUi7Request,
  withUi7Rows,
} from './support/ui7';

// ---------------------------------------------------------------------------
// web/e2e/mocked/ui7-role.spec.ts - THE FORMS AND THE DIALOG OF UI-7 AFTER THE
// ROLE OR THE ACTIVE FLAG OF THE SAME READER CHANGED, OR AFTER THE READ OF
// THE PROFILE FAILED (D28).
//
//   R1  the role of the same user becomes another office role (TOKEN_REFRESHED
//       of the same user, no sign-in): the form/dialog of each write type is
//       GONE once the profile was read again;
//   R2  the stale variant: the paint that follows the read of the new role is
//       held, the old form is still on the screen and its send sends NOTHING;
//   R3  the active flag of the same user becomes false: the same as R2;
//   R4  a TOKEN_REFRESHED of the same user with the SAME role keeps the form
//       and the reader still sends ONE write;
//   R5  the read of the profile FAILS: every UI-7 form/dialog is thrown away
//       and a retry cannot resurrect a stale write.
//
// The write types are those of ui7-stale.spec.ts.  The helpers are the helpers
// of ui6-role.spec.ts, written out here.
// ---------------------------------------------------------------------------

/** The mark that tells the form of the reader that is gone from a new form. */
const STALE = 'data-ui7-stale="marked"';

interface WriteType {
  /** The words of the test. */
  name: string;
  /** The role of the reader. */
  role: string;
  /** The selector of the form or of the dialog of the write. */
  selector: string;
  /** Opens the form or the dialog of the write. */
  open: (page: Page) => Promise<Locator>;
  /** The button that sends the write. */
  send: RegExp;
  /** The rows of the fake that the write needs. */
  rows: (state: MockState) => void;
}

function stateOf(write: WriteType): MockState {
  const state = withUi7Rows(freshState());

  state.role = write.role;
  write.rows(state);

  return state;
}

const WRITES: WriteType[] = [
  {
    name: 'the preparation of a transporter approval',
    role: 'operations',
    selector: `form[data-form="${createForm(OPERATIONS.transporter)}"]`,
    open: async (page) => {
      await page.getByRole('button', { name: /^request transporter approval$/i }).click();

      const form = theFormOfTheCreate(page, OPERATIONS.transporter);

      await expect(form).toBeVisible();
      await form.locator('[name="note"]').fill('E2E UI7 stale preparation');

      return form;
    },
    send: /^save$/i,
    rows: () => {},
  },
  {
    name: 'the decision of a transporter approval',
    role: 'management',
    selector: `form[data-form="${decideForm(REQUEST_UI7_PENDING_TRANSPORTER.id)}"]`,
    open: async (page) => {
      await theRowOfTheRequest(page, REQUEST_UI7_PENDING_TRANSPORTER.id)
        .getByRole('button', { name: /^decide$/i })
        .click();

      const form = theFormOfTheDecision(page, REQUEST_UI7_PENDING_TRANSPORTER.id);

      await expect(form).toBeVisible();

      return form;
    },
    send: /^approve$/i,
    rows: (state) => {
      withUi7Request(state, REQUEST_UI7_PENDING_TRANSPORTER);
    },
  },
  {
    name: 'the decision of a schedule confirmation',
    role: 'finance',
    selector: `form[data-form="${decideForm(REQUEST_UI7_PENDING_SCHEDULE.id)}"]`,
    open: async (page) => {
      await theRowOfTheRequest(page, REQUEST_UI7_PENDING_SCHEDULE.id)
        .getByRole('button', { name: /^decide$/i })
        .click();

      const form = theFormOfTheDecision(page, REQUEST_UI7_PENDING_SCHEDULE.id);

      await expect(form).toBeVisible();

      return form;
    },
    send: /^reject$/i,
    rows: (state) => {
      withUi7Request(state, REQUEST_UI7_PENDING_SCHEDULE);
    },
  },
  {
    name: 'the final step of the approval of a transporter',
    role: 'management',
    selector: 'dialog.confirm',
    open: async (page) => {
      await theRowOfTheRequest(page, REQUEST_UI7_APPROVED_TRANSPORTER.id)
        .getByRole('button', { name: /^approve transporter$/i })
        .click();

      const dialog = theDialogOfTheFinalStep(page);

      await expect(dialog).toBeVisible();

      return dialog;
    },
    send: /^yes$/i,
    rows: (state) => {
      withUi7Request(state, REQUEST_UI7_APPROVED_TRANSPORTER);
    },
  },
  {
    name: 'the final step of the confirmation of a payment schedule',
    role: 'finance',
    selector: 'dialog.confirm',
    open: async (page) => {
      await theRowOfTheRequest(page, REQUEST_UI7_APPROVED_SCHEDULE.id)
        .getByRole('button', { name: /^confirm payment schedule$/i })
        .click();

      const dialog = theDialogOfTheFinalStep(page);

      await expect(dialog).toBeVisible();

      return dialog;
    },
    send: /^yes$/i,
    rows: (state) => {
      withUi7Request(state, REQUEST_UI7_APPROVED_SCHEDULE);
    },
  },
];


// ---------------------------------------------------------------------------
// THE HELPERS OF THIS FILE
// ---------------------------------------------------------------------------

async function markTheForm(form: Locator): Promise<void> {
  await form.evaluate((node) => {
    node.setAttribute('data-ui7-stale', 'marked');
  });
}

function theStaleForm(page: Page, selector: string): Locator {
  return page.locator(`${selector}[${STALE}]`);
}

function theReadsOf(state: MockState, table: string): number {
  return restCallsOf(state, table).filter((call) => call.method === 'GET').length;
}

/** Every POST and PATCH of the requests and of the transporters. */
function theWritesOfUi7(state: MockState): string[] {
  return restCallsOf(state)
    .filter(
      (call) =>
        (call.target === 'approval_requests' || call.target === 'transporters') &&
        (call.method === 'POST' || call.method === 'PATCH'),
    )
    .map((call) => `${call.method} ${call.target}`);
}

async function theHeldReadCame(state: MockState, table: string, before: number): Promise<void> {
  await expect
    .poll(() => theReadsOf(state, table), {
      timeout: 20_000,
      message: `the read of ${table} that the paint of the next screen needs never came`,
    })
    .toBeGreaterThan(before);
}

async function nothingCame(page: Page, state: MockState): Promise<void> {
  await waitForTheQuiet(page, () => callsOf(state).length, async () => {
    await page.waitForTimeout(500);
  });
}


// ---------------------------------------------------------------------------
// THE HELPERS OF THE EVENTS OF THE AUTH
// ---------------------------------------------------------------------------

async function listenForTheEventsOfTheAuth(page: Page): Promise<void> {
  await page.evaluate((name) => {
    const win = window as unknown as { __ui7AuthEvents?: string[] };

    win.__ui7AuthEvents = [];

    const probe = new BroadcastChannel(name);

    probe.addEventListener('message', (event) => {
      const data = event.data as { event?: string } | null;

      win.__ui7AuthEvents?.push(data?.event ?? '');
    });
  }, STORAGE_KEY);
}

async function heardEvents(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const win = window as unknown as { __ui7AuthEvents?: string[] };

    return win.__ui7AuthEvents ?? [];
  });
}

async function otherTabRefreshesTheToken(context: BrowserContext, page: Page): Promise<void> {
  await writeSession(page, 60, USER_ID, USER_EMAIL);

  await page.evaluate(() => {
    const win = window as unknown as { __ui7AuthEvents?: string[] };

    win.__ui7AuthEvents = [];
  });

  const other = await context.newPage();

  await other.goto('/loads');
}

async function theRefreshWasHeard(page: Page): Promise<void> {
  await expect
    .poll(() => heardEvents(page), {
      timeout: 20_000,
      message: 'the refresh of the token of the other tab was never heard',
    })
    .toContain('TOKEN_REFRESHED');

  expect(await heardEvents(page)).not.toContain('SIGNED_IN');
}

async function theProfileWasReadAgain(state: MockState, before: number): Promise<void> {
  await expect
    .poll(() => theReadsOf(state, 'app_users'), {
      timeout: 20_000,
      message: 'the profile of the caller was never read again',
    })
    .toBeGreaterThan(before);
}

/** The role of the downgrade of a reader of a write type. */
function theDowngradedRole(role: string): string {
  return role === 'operations' ? 'finance' : 'operations';
}

// ---------------------------------------------------------------------------
// R1..R5
// ---------------------------------------------------------------------------

test.describe('a role or active change of the same reader throws the UI-7 forms away (D28)', () => {
  for (const write of WRITES) {
    test(`R1: ${write.name} - the form is GONE once the role of the same user was read again`, async ({
      context,
      page,
    }) => {
      const state = stateOf(write);

      await installMock(context, state);
      await signIn(page);
      await listenForTheEventsOfTheAuth(page);
      await openTheSection(page);

      const form = await write.open(page);

      await markTheForm(form);

      const profilesBefore = theReadsOf(state, 'app_users');

      state.role = theDowngradedRole(write.role);

      await otherTabRefreshesTheToken(context, page);
      await theRefreshWasHeard(page);
      await theProfileWasReadAgain(state, profilesBefore);

      await expect(page.locator(write.selector)).toHaveCount(0);
      await expect(theStaleForm(page, write.selector)).toHaveCount(0);
      expect(theWritesOfUi7(state)).toEqual([]);
    });

    test(`R2: ${write.name} - the stale form sends NOTHING after the role of the same user changed`, async ({
      context,
      page,
    }) => {
      const state = stateOf(write);

      await installMock(context, state);
      await signIn(page);
      await listenForTheEventsOfTheAuth(page);
      await openTheSection(page);

      const form = await write.open(page);

      await markTheForm(form);

      const release = holdTable(state, 'transporters');

      try {
        const readsBefore = theReadsOf(state, 'transporters');
        const profilesBefore = theReadsOf(state, 'app_users');

        state.role = theDowngradedRole(write.role);

        await otherTabRefreshesTheToken(context, page);
        await theRefreshWasHeard(page);
        await theProfileWasReadAgain(state, profilesBefore);
        await theHeldReadCame(state, 'transporters', readsBefore);

        const stale = theStaleForm(page, write.selector);

        await expect(stale).toBeVisible();

        await stale.getByRole('button', { name: write.send }).click();

        await nothingCame(page, state);

        expect(theWritesOfUi7(state)).toEqual([]);
      } finally {
        release();
      }
    });

    test(`R3: ${write.name} - the stale form sends NOTHING after the user was made inactive`, async ({
      context,
      page,
    }) => {
      const state = stateOf(write);

      await installMock(context, state);
      await signIn(page);
      await listenForTheEventsOfTheAuth(page);
      await openTheSection(page);

      const form = await write.open(page);

      await markTheForm(form);

      const release = holdTable(state, 'transporters');

      try {
        const readsBefore = theReadsOf(state, 'transporters');
        const profilesBefore = theReadsOf(state, 'app_users');

        state.active = false;

        await otherTabRefreshesTheToken(context, page);
        await theRefreshWasHeard(page);
        await theProfileWasReadAgain(state, profilesBefore);
        await theHeldReadCame(state, 'transporters', readsBefore);

        const stale = theStaleForm(page, write.selector);

        await expect(stale).toBeVisible();

        await stale.getByRole('button', { name: write.send }).click();

        await nothingCame(page, state);

        expect(theWritesOfUi7(state)).toEqual([]);
      } finally {
        release();
      }
    });

    test(`R4: ${write.name} - a TOKEN_REFRESHED of the same user with the SAME role keeps the form and the reader still writes`, async ({
      context,
      page,
    }) => {
      const state = stateOf(write);

      await installMock(context, state);
      await signIn(page);
      await listenForTheEventsOfTheAuth(page);
      await openTheSection(page);

      const form = await write.open(page);

      const profilesBefore = theReadsOf(state, 'app_users');

      await otherTabRefreshesTheToken(context, page);
      await theRefreshWasHeard(page);
      await theProfileWasReadAgain(state, profilesBefore);

      await nothingCame(page, state);

      await expect(form).toBeVisible();

      await form.getByRole('button', { name: write.send }).click();

      await expect
        .poll(() => theWritesOfUi7(state).length, { timeout: 20_000 })
        .toBe(1);
    });

    test(`R5: ${write.name} - a failed read of the profile throws the form away and a retry resurrects no stale write`, async ({
      context,
      page,
    }) => {
      const state = stateOf(write);

      await installMock(context, state);
      await signIn(page);
      await listenForTheEventsOfTheAuth(page);
      await openTheSection(page);

      const form = await write.open(page);

      await markTheForm(form);

      const profilesBefore = theReadsOf(state, 'app_users');

      state.profileStatus = 500;

      await otherTabRefreshesTheToken(context, page);
      await theRefreshWasHeard(page);
      await theProfileWasReadAgain(state, profilesBefore);

      const retry = page.getByRole('button', { name: /^try again$/i });

      await expect(retry).toBeVisible();

      const profilesAfterTheFailure = theReadsOf(state, 'app_users');

      state.profileStatus = 200;

      await retry.click();

      await theProfileWasReadAgain(state, profilesAfterTheFailure);
      await nothingCame(page, state);

      const stale = theStaleForm(page, write.selector);

      if ((await stale.count()) > 0) {
        await stale.getByRole('button', { name: write.send }).click();
        await nothingCame(page, state);
      }

      expect(theWritesOfUi7(state)).toEqual([]);
    });
  }
});
