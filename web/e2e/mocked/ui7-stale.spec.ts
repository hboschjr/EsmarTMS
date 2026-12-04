import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';

import {
  USER_EMAIL,
  USER_EMAIL_TWO,
  USER_ID,
  USER_ID_TWO,
  callsOf,
  freshState,
  holdTable,
  installMock,
  restCallsOf,
  type MockState,
} from './support/supabase-mock';
import { signIn } from './support/ui4b';
import { listenForSessions, otherTabSignsIn, waitForTheSessionOf } from './support/sessions';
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
// web/e2e/mocked/ui7-stale.spec.ts - THE FORMS AND THE DIALOG OF UI-7 THAT ARE
// STILL ON THE SCREEN AFTER THE READER CHANGED (D26, D27).
//
// THE WRITE TYPES OF UI-7
//   * the preparation of a request (POST approval_requests) - the create form
//     approval-create:<operation>;
//   * the decision of a pending request (PATCH approval_requests) - the
//     decision form approval-decision:<request id>;
//   * the final step of the approval of a transporter and of the confirmation
//     of a payment schedule (PATCH transporters) - the confirm dialog
//     dialog.confirm.
//
// FOR EACH WRITE TYPE
//   S1  a sign-in of ANOTHER user from another tab, the paint that follows
//       held -> the stale form/dialog sends zero POST/PATCH;
//   S2  a sign-in of the SAME user from another tab, the paint that follows
//       held -> zero POST/PATCH;
//   S3  a walk to another route, the next screen held -> zero POST/PATCH.
// FOR EACH FINAL STEP
//   S4  a sign-in of ANOTHER user that lands while the pre-read of the final
//       step is on its way (held) -> zero PATCH of the transporter.
//
// THE PROOF - THE READ THAT THE PAINT NEEDS IS HELD
//   A test that clicks when the paint of the next reader has already landed
//   proves nothing: the app has thrown the form away and there is no button to
//   click.  The tests hold the read of the transporters that the paint of the
//   detail needs, wait for that request to be ON ITS WAY and assert that the
//   form of the reader that is gone is STILL ON THE SCREEN before they click.
//
// THE HELPERS ARE THE HELPERS OF ui6-e12.spec.ts
//   They are not exported there; the same helpers are written out here.
//
// The signed-in user of the fake is the FIRST user (USER_ID); the requests
// of the fixtures were raised by the SECOND user (USER_ID_TWO).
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

const FINALS = WRITES.filter((write) => write.selector === 'dialog.confirm');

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

async function anotherTabSignsInAndThePaintIsHeld(
  context: BrowserContext,
  page: Page,
  state: MockState,
  userId: string,
  email: string,
): Promise<void> {
  const readsBefore = theReadsOf(state, 'transporters');

  await otherTabSignsIn(context, page, userId, email);
  await waitForTheSessionOf(page, userId);

  await theHeldReadCame(state, 'transporters', readsBefore);
}

async function nothingCame(page: Page, state: MockState): Promise<void> {
  await waitForTheQuiet(page, () => callsOf(state).length, async () => {
    await page.waitForTimeout(500);
  });
}

// ---------------------------------------------------------------------------
// S1..S3 - THE STALE FORM OR DIALOG OF EACH WRITE TYPE
// ---------------------------------------------------------------------------

test.describe('the forms and the dialog of UI-7 that stay on the screen (D26/D27)', () => {
  for (const write of WRITES) {
    test(`S1: ${write.name} sends NOTHING after another user signed in`, async ({
      context,
      page,
    }) => {
      const state = stateOf(write);

      await installMock(context, state);
      await signIn(page);
      await listenForSessions(page);
      await openTheSection(page);

      const form = await write.open(page);

      await markTheForm(form);

      const release = holdTable(state, 'transporters');

      try {
        await anotherTabSignsInAndThePaintIsHeld(context, page, state, USER_ID_TWO, USER_EMAIL_TWO);

        const stale = theStaleForm(page, write.selector);

        await expect(stale).toBeVisible();

        await stale.getByRole('button', { name: write.send }).click();

        await nothingCame(page, state);

        expect(theWritesOfUi7(state)).toEqual([]);
      } finally {
        release();
      }
    });

    test(`S2: ${write.name} sends NOTHING after a sign-in of the SAME user whose paint is held`, async ({
      context,
      page,
    }) => {
      const state = stateOf(write);

      await installMock(context, state);
      await signIn(page);
      await listenForSessions(page);
      await openTheSection(page);

      const form = await write.open(page);

      await markTheForm(form);

      const release = holdTable(state, 'transporters');

      try {
        await anotherTabSignsInAndThePaintIsHeld(context, page, state, USER_ID, USER_EMAIL);

        const stale = theStaleForm(page, write.selector);

        await expect(stale).toBeVisible();

        await stale.getByRole('button', { name: write.send }).click();

        await nothingCame(page, state);

        expect(theWritesOfUi7(state)).toEqual([]);
      } finally {
        release();
      }
    });

    test(`S3: ${write.name} sends NOTHING after the walk to another route`, async ({
      context,
      page,
    }) => {
      const state = stateOf(write);

      await installMock(context, state);
      await signIn(page);
      await listenForSessions(page);
      await openTheSection(page);

      const form = await write.open(page);

      await markTheForm(form);

      const release = holdTable(state, 'transporters');

      try {
        const readsBefore = theReadsOf(state, 'transporters');

        await page.getByRole('button', { name: /^back$/i }).first().click();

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
  }
});

// ---------------------------------------------------------------------------
// S4 - THE SWITCH BETWEEN THE PRE-READ OF THE FINAL STEP AND ITS PATCH
// ---------------------------------------------------------------------------

test.describe('the final step of UI-7 between its pre-read and its PATCH (D26)', () => {
  for (const write of FINALS) {
    test(`S4: ${write.name} sends NOTHING when another user signs in while its pre-read is on its way`, async ({
      context,
      page,
    }) => {
      const state = stateOf(write);

      await installMock(context, state);
      await signIn(page);
      await listenForSessions(page);
      await openTheSection(page);

      const dialog = await write.open(page);

      // THE PRE-READ OF THE FINAL STEP IS HELD - the reads of the requests and
      // of the transporter that the final step makes before its PATCH.
      const releaseRequests = holdTable(state, 'approval_requests');
      const releaseTransporters = holdTable(state, 'transporters');

      try {
        const requestsBefore = theReadsOf(state, 'approval_requests');

        await dialog.getByRole('button', { name: write.send }).click();

        await theHeldReadCame(state, 'approval_requests', requestsBefore);

        // ANOTHER USER SIGNS IN while the pre-read is on its way.
        await otherTabSignsIn(context, page, USER_ID_TWO, USER_EMAIL_TWO);
        await waitForTheSessionOf(page, USER_ID_TWO);
      } finally {
        releaseRequests();
        releaseTransporters();
      }

      await nothingCame(page, state);

      expect(theWritesOfUi7(state)).toEqual([]);
    });
  }
});
