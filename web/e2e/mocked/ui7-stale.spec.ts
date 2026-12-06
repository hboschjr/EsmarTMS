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
  type MockTransporter,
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
  TRANSPORTER_UI7_ONE,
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
// STILL ON THE SCREEN WHEN THE READER CHANGED (D26, D27, D31).
//
// THE FIVE WRITES OF UI-7
//   * the preparation of a request - a POST of approval_requests, out of the
//     form approval-create:<operation>;
//   * the decision of a request of a transporter - a PATCH of
//     approval_requests, out of the form approval-decision:<request id>;
//   * the decision of a request of a payment schedule - a PATCH of
//     approval_requests, out of the form approval-decision:<request id>;
//   * the final step of the approval of a transporter - a PATCH of
//     transporters, out of the confirm dialog dialog.confirm;
//   * the final step of the confirmation of a payment schedule - a PATCH of
//     transporters, out of the confirm dialog dialog.confirm.
//
// THE PROOF OF EVERY ONE OF THEM
//   S1  ANOTHER user signs in in another tab and the paint that follows is
//       held -> the screen of the reader that is gone is BLANK (SF-E) and the
//       stale form/dialog sends NOTHING;
//   S2  the SAME user signs in in another tab and the paint that follows is
//       held -> NOTHING;
//   S3  the reader walks to another route and the paint that follows is held
//       -> NOTHING;
//   S4  (the two final steps) ANOTHER user signs in while the PRE-READ of the
//       final step is on its way -> the PATCH of the transporter never leaves
//       the browser.
//
// WHY THE PAINT IS HELD
//   A test that clicks after the paint of the next screen has landed proves
//   nothing: the app has thrown the form away and there is no button left to
//   click.  The tests hold the read of the transporters that the next paint
//   needs and wait until that request is ON ITS WAY.
//
//   WHAT THE SCREEN SHOWS IN THAT MOMENT - SF-E (DENNIS 15h)
//     A change of the READER leaves the screen of the reader that is gone:
//     the neutral page is on the screen and the form of the reader that is
//     gone is NOT on the screen any more.  S1 asserts that the stale form or
//     dialog is GONE and that the neutral page is on the screen, and it keeps
//     the proof that NOTHING was written - there is no form to write with and
//     the rows of the fake are untouched.
//
//     A change of the SAME reader is NOT a change of the reader: the screen
//     stays and the form stays (S2, S3, S4), and those tests keep the proof
//     that a form that IS on the screen sends nothing.
//
//   The contract of the hold is this: the SCREEN is not painted again while
//   the read is held, and the form of the screen that is still on the screen
//   is CLOSED - its token is dead and it may never write.
//
// WHO IS WHO IN THE FAKE
//   The user that signs in is the FIRST user of the fake (USER_ID) and his
//   role is the role of the state.  The SECOND user (USER_ID_TWO) is the
//   MANAGEMENT of the fake, whatever the state says, and he is the one that
//   RAISED the requests of the fixtures - so the reader of this file is
//   another user than the requester and he may decide and finish them.
// ---------------------------------------------------------------------------

/** The mark that tells the form of the reader that is gone from a new form. */
const STALE = 'data-ui7-stale="marked"';

interface WriteType {
  /** The words of the test. */
  name: string;
  /** The role of the reader that opens the form. */
  role: string;
  /** The selector of the form or of the dialog of the write. */
  selector: string;
  /** Opens the form or the dialog of the write and returns it. */
  open: (page: Page) => Promise<Locator>;
  /** The button that sends the write. */
  send: RegExp;
  /** The rows of the fake that the write needs. */
  rows: (state: MockState) => void;
}

/**
 * The state of the fake of one write - the rows of UI-7 and the role of the
 * reader.
 *
 * @param write the write of the test
 * @returns the state of the fake
 */
function stateOf(write: WriteType): MockState {
  const state = withUi7Rows(freshState());

  state.role = write.role;
  write.rows(state);

  return state;
}

/** The five writes of UI-7. */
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
    name: 'the decision of a payment-schedule confirmation',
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
    send: /^approve$/i,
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

/** The two final steps - the only writes that have a pre-read of their own. */
const FINALS = WRITES.filter((write) => write.selector === 'dialog.confirm');

// ---------------------------------------------------------------------------
// THE HELPERS OF THIS FILE
// ---------------------------------------------------------------------------

/**
 * Marks the form or the dialog of the reader that is going away - the mark
 * tells the stale form from a form that the app built after the event.
 *
 * @param form the form or the dialog of the reader
 */
async function markTheForm(form: Locator): Promise<void> {
  await form.evaluate((node) => {
    node.setAttribute('data-ui7-stale', 'marked');
  });
}

/**
 * The marked form or the marked dialog of the reader that is gone.
 *
 * @param page    the page of the browser
 * @param selector the selector of the form or of the dialog
 * @returns the stale form
 */
function theStaleForm(page: Page, selector: string): Locator {
  return page.locator(`${selector}[${STALE}]`);
}

/**
 * The reads of ONE table that the browser has made.
 *
 * @param state the state of the fake
 * @param table the table of the reads
 * @returns the number of the reads
 */
function theReadsOf(state: MockState, table: string): number {
  return restCallsOf(state, table).filter((call) => call.method === 'GET').length;
}

/**
 * Every write of UI-7 that left the browser - the POST of the requests and the
 * PATCH of the requests and of the transporters.
 *
 * @param state the state of the fake
 * @returns the writes, as 'METHOD table'
 */
function theWritesOfUi7(state: MockState): string[] {
  return restCallsOf(state)
    .filter(
      (call) =>
        (call.target === 'approval_requests' || call.target === 'transporters') &&
        (call.method === 'POST' || call.method === 'PATCH'),
    )
    .map((call) => `${call.method} ${call.target}`);
}

/**
 * The transporter of the fixtures as the database of the fake holds it.
 *
 * @param state the state of the fake
 * @returns the row of the transporter
 */
function theTransporterOfTheFake(state: MockState): MockTransporter | undefined {
  return state.transporters.find((row) => row.id === TRANSPORTER_UI7_ONE.id);
}

/**
 * Waits until a read that the test holds is on its way.
 *
 * @param state  the state of the fake
 * @param table  the table of the read
 * @param before the number of the reads before the test held them
 */
async function theHeldReadCame(state: MockState, table: string, before: number): Promise<void> {
  await expect
    .poll(() => theReadsOf(state, table), {
      timeout: 20_000,
      message: `the read of ${table} that the paint of the next screen needs never came`,
    })
    .toBeGreaterThan(before);
}

/**
 * Another tab of the same browser signs in and the paint that follows is held.
 *
 * @param context the browser
 * @param page    the page that waits for the session
 * @param state   the state of the fake
 * @param userId  the id of the user that signs in
 * @param email   the e-mail of the user that signs in
 */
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

/**
 * Waits until the browser has nothing more to say - the reads of the fake stop
 * moving.
 *
 * @param page  the page of the browser
 * @param state the state of the fake
 */
async function nothingCame(page: Page, state: MockState): Promise<void> {
  await waitForTheQuiet(page, () => callsOf(state).length, async () => {
    await page.waitForTimeout(500);
  });
}

// ---------------------------------------------------------------------------
// S1..S3 - THE STALE FORM OR THE STALE DIALOG OF EVERY WRITE OF UI-7
// ---------------------------------------------------------------------------

test.describe('the forms and the dialog of UI-7 that stay on the screen (D26/D27)', () => {
  for (const write of WRITES) {
    test(`S1: the screen of the reader that is gone is BLANK and the ${write.name} sends NOTHING after ANOTHER user signed in`, async ({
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

      const requestsBefore = state.approvalRequests.length;
      const transporterBefore = { ...TRANSPORTER_UI7_ONE };

      const release = holdTable(state, 'transporters');

      try {
        await anotherTabSignsInAndThePaintIsHeld(context, page, state, USER_ID_TWO, USER_EMAIL_TWO);

        // THE SCREEN OF THE READER THAT IS GONE IS BLANK - SF-E (DENNIS 15h).
        //   The form of the reader that is gone is NOT on the screen any more:
        //   the neutral page of the change of the reader is on the screen and
        //   the form of the reader that is gone went with it.  The reader that
        //   is here may not read the words of the reader that is gone and may
        //   not type into his form - the words that were on the screen were
        //   the words of a reader that is NOT there any more.
        const stale = theStaleForm(page, write.selector);

        await expect(stale).toHaveCount(0);

        await expect(page.getByRole('status')).toHaveText('Loading your access...');

        // THE BARRIER OF THE NOTHING - a write that must never come.
        await nothingCame(page, state);

        // NOTHING LEFT THE BROWSER AND NOTHING CHANGED IN THE DATABASE.
        expect(theWritesOfUi7(state)).toEqual([]);
        expect(state.approvalRequests).toHaveLength(requestsBefore);
        expect(theTransporterOfTheFake(state)).toEqual(transporterBefore);
      } finally {
        release();
      }
    });

    test(`S2: ${write.name} sends NOTHING after the SAME user signed in`, async ({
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

      const requestsBefore = state.approvalRequests.length;
      const transporterBefore = { ...TRANSPORTER_UI7_ONE };

      const release = holdTable(state, 'transporters');

      try {
        await anotherTabSignsInAndThePaintIsHeld(context, page, state, USER_ID, USER_EMAIL);

        const stale = theStaleForm(page, write.selector);

        await expect(stale).toBeVisible();

        await stale.getByRole('button', { name: write.send }).click();

        await nothingCame(page, state);

        expect(theWritesOfUi7(state)).toEqual([]);
        expect(state.approvalRequests).toHaveLength(requestsBefore);
        expect(theTransporterOfTheFake(state)).toEqual(transporterBefore);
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

      const requestsBefore = state.approvalRequests.length;
      const transporterBefore = { ...TRANSPORTER_UI7_ONE };

      const release = holdTable(state, 'transporters');

      try {
        const readsBefore = theReadsOf(state, 'transporters');

        // THE WALK TO ANOTHER ROUTE - the Back of the detail of the
        // transporter, and the list of the transporters is painted after it.
        await page.getByRole('button', { name: /^back$/i }).first().click();

        await theHeldReadCame(state, 'transporters', readsBefore);

        const stale = theStaleForm(page, write.selector);

        await expect(stale).toBeVisible();

        await stale.getByRole('button', { name: write.send }).click();

        await nothingCame(page, state);

        expect(theWritesOfUi7(state)).toEqual([]);
        expect(state.approvalRequests).toHaveLength(requestsBefore);
        expect(theTransporterOfTheFake(state)).toEqual(transporterBefore);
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
    test(`S4: ${write.name} sends NOTHING when ANOTHER user signs in while its pre-read is on its way`, async ({
      context,
      page,
    }) => {
      const state = stateOf(write);

      await installMock(context, state);
      await signIn(page);
      await listenForSessions(page);
      await openTheSection(page);

      const dialog = await write.open(page);

      const requestsBefore = state.approvalRequests.length;
      const transporterBefore = { ...TRANSPORTER_UI7_ONE };

      // THE PRE-READ OF THE FINAL STEP IS HELD - the reads of the request and
      // of the transporter that the final step makes before its PATCH.
      const releaseRequests = holdTable(state, 'approval_requests');
      const releaseTransporters = holdTable(state, 'transporters');

      try {
        const readsBefore = theReadsOf(state, 'approval_requests');

        await dialog.getByRole('button', { name: write.send }).click();

        await theHeldReadCame(state, 'approval_requests', readsBefore);

        // ANOTHER USER SIGNS IN while the pre-read is on its way.
        await otherTabSignsIn(context, page, USER_ID_TWO, USER_EMAIL_TWO);
        await waitForTheSessionOf(page, USER_ID_TWO);
      } finally {
        releaseRequests();
        releaseTransporters();
      }

      // THE PRE-READ COMES BACK - and the PATCH that follows it is DEAD.
      await nothingCame(page, state);

      expect(theWritesOfUi7(state)).toEqual([]);
      expect(state.approvalRequests).toHaveLength(requestsBefore);
      expect(theTransporterOfTheFake(state)).toEqual(transporterBefore);
    });
  }
});
