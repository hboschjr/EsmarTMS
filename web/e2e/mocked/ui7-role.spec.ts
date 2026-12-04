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
  type MockTransporter,
} from './support/supabase-mock';
import { signIn } from './support/ui4b';
import { waitForTheQuiet } from './support/paint';
import {
  ACTION_GONE,
  NO_CHANGE,
  OPERATIONS,
  REQUEST_UI7_APPROVED_SCHEDULE,
  REQUEST_UI7_APPROVED_TRANSPORTER,
  REQUEST_UI7_PENDING_SCHEDULE,
  REQUEST_UI7_PENDING_TRANSPORTER,
  ROLE_REFUSAL,
  TRANSPORTER_UI7_ONE,
  createForm,
  decideForm,
  openTheSection,
  theAlerts,
  theDialogOfTheFinalStep,
  theFormOfTheCreate,
  theFormOfTheDecision,
  theRowOfTheRequest,
  withUi7Request,
  withUi7Rows,
} from './support/ui7';

// ---------------------------------------------------------------------------
// web/e2e/mocked/ui7-role.spec.ts - THE FORMS AND THE DIALOG OF UI-7 AFTER THE
// ROLE OR THE ACTIVE FLAG OF THE SAME READER CHANGED, AND AFTER A READ OF THE
// PROFILE THAT FAILED (D28, D31).
//
//   R1  the role of the SAME user becomes another office role: the form or the
//       dialog of the write is GONE once the profile was read again;
//   R2  the stale variant of R1 - the paint that follows the read of the new
//       role is held, the old form is still on the screen, its send sends
//       NOTHING and the app is LOUD (D18);
//   R3  the active flag of the SAME user becomes false: as R2;
//   R4  a TOKEN_REFRESHED of the SAME user with the SAME role keeps the form
//       and its draft, and the reader still sends ONE write;
//   R5  the read of the profile FAILS: every form and every dialog of UI-7 is
//       thrown away, and the reader that tries again resurrects no stale
//       write.
//
// THE LOUDNESS OF D18
//   A write that is not made is NEVER silent: the app says one of the words
//   of D18 near the action -
//     'The approval action was not saved: your role may not do it.',
//     'This approval action is no longer available. Nothing was saved.',
//     'No change was saved.'
//   The test does not say WHICH of them: the role that is gone, the action
//   that is gone and the row that changed nothing are three ways of saying
//   the same thing to the reader.
//
// WHO IS WHO IN THE FAKE
//   The user that signs in is the FIRST user of the fake (USER_ID) and his
//   role is the role of the state.  The SECOND user (USER_ID_TWO) is the
//   MANAGEMENT of the fake and he is the one that RAISED the requests of the
//   fixtures - so the reader of this file is another user than the requester
//   and he may decide and finish them.
//
// THE REFRESH AND NOTHING ELSE
//   The tests of this file are about a role that moved and NOT about a
//   sign-in: a SIGNED_IN would move the token of the open for another reason
//   (D27) and the test would be green for the wrong reason.  The session of
//   the browser is therefore written with a life INSIDE the margin of the
//   SDK, so that the start of the other tab is a TOKEN_REFRESHED.
// ---------------------------------------------------------------------------

/** The mark that tells the form of the reader that is gone from a new form. */
const STALE = 'data-ui7-stale="marked"';

/** The three words of D18 - a write that is not made is never silent. */
const THE_WORDS_OF_D18 = [ROLE_REFUSAL, ACTION_GONE, NO_CHANGE];

interface WriteType {
  /** The words of the test. */
  name: string;
  /** The role of the reader that opens the form. */
  role: string;
  /** The role that the reader of this write is downgraded to. */
  downgraded: string;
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
    downgraded: 'finance',
    selector: `form[data-form="${createForm(OPERATIONS.transporter)}"]`,
    open: async (page) => {
      await page.getByRole('button', { name: /^request transporter approval$/i }).click();

      const form = theFormOfTheCreate(page, OPERATIONS.transporter);

      await expect(form).toBeVisible();
      await form.locator('[name="note"]').fill('E2E UI7 role of the reader');

      return form;
    },
    send: /^save$/i,
    rows: () => {},
  },
  {
    name: 'the decision of a transporter approval',
    role: 'management',
    downgraded: 'operations',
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
    downgraded: 'operations',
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
    downgraded: 'operations',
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
    downgraded: 'operations',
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

/**
 * Marks the form or the dialog of the reader that is going away.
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
 * @param page     the page of the browser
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
 * Every write of UI-7 that left the browser.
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
 * Waits until the browser has nothing more to say.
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
// THE HELPERS OF THE EVENTS OF THE AUTH
// ---------------------------------------------------------------------------

/**
 * Listens on the channel of the storage of the browser - the events of the
 * auth that this tab hears.
 *
 * @param page the page of the browser
 */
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

/**
 * The events of the auth that this tab heard.
 *
 * @param page the page of the browser
 * @returns the names of the events
 */
async function heardEvents(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const win = window as unknown as { __ui7AuthEvents?: string[] };

    return win.__ui7AuthEvents ?? [];
  });
}

/**
 * Another tab of the same browser REFRESHES the token of the same user.
 *
 *   WHY THE SESSION IS WRITTEN BEFORE THE TAB STARTS
 *     A tab that starts with a session that is NOT inside the margin of the
 *     SDK tells the browser of a SIGNED_IN - the session that it found.  That
 *     is a sign-in and not a refresh, and it is not what these tests are
 *     about: the session of the browser is written first, so that the start of
 *     the other tab is a refresh and nothing else.
 *
 * @param context the browser
 * @param page    the page that waits for the event
 */
async function otherTabRefreshesTheToken(context: BrowserContext, page: Page): Promise<void> {
  // 60 SECONDS OF LIFE - inside the margin of 90 seconds of the SDK.
  await writeSession(page, 60, USER_ID, USER_EMAIL);

  // ONLY THE EVENTS FROM HERE ON COUNT.
  await page.evaluate(() => {
    const win = window as unknown as { __ui7AuthEvents?: string[] };

    win.__ui7AuthEvents = [];
  });

  const other = await context.newPage();

  await other.goto('/loads');
}

/**
 * The refresh of the token of the other tab is HEARD by this tab, and it is a
 * refresh and nothing else.
 *
 * @param page the page of the browser
 */
async function theRefreshWasHeard(page: Page): Promise<void> {
  await expect
    .poll(() => heardEvents(page), {
      timeout: 20_000,
      message: 'the refresh of the token of the other tab was never heard',
    })
    .toContain('TOKEN_REFRESHED');

  expect(await heardEvents(page)).not.toContain('SIGNED_IN');
  expect(await heardEvents(page)).not.toContain('SIGNED_OUT');
}

/**
 * The app read the profile of the caller again.
 *
 * @param state  the state of the fake
 * @param before the number of the reads of the profile before the refresh
 */
async function theProfileWasReadAgain(state: MockState, before: number): Promise<void> {
  await expect
    .poll(() => theReadsOf(state, 'app_users'), {
      timeout: 20_000,
      message: 'the profile of the caller was never read again',
    })
    .toBeGreaterThan(before);
}

/**
 * The screen of the broken read of the profile - it carries no form of UI-7 at
 * all and the button that tries again.
 *
 * @param page the page of the browser
 * @returns the button that tries again
 */
async function theScreenOfTheBrokenRead(page: Page): Promise<Locator> {
  const retry = page.getByRole('button', { name: /^try again$/i });

  await expect(retry).toBeVisible();

  return retry;
}

/**
 * The app tells the reader that the write was not made - one of the words of
 * D18 is on the screen.
 *
 * @param page the page of the browser
 */
async function theAppIsLoud(page: Page): Promise<void> {
  const alerts = (await theAlerts(page)).map((text) => text.trim());

  expect(
    alerts.some((text) => THE_WORDS_OF_D18.includes(text)),
    `the app said nothing of D18 - the alerts of the screen are: ${JSON.stringify(alerts)}`,
  ).toBe(true);
}

// ---------------------------------------------------------------------------
// R1..R4 - A ROLE OR AN ACTIVE CHANGE OF THE SAME READER
// ---------------------------------------------------------------------------

test.describe('a role or an active change of the same reader throws the UI-7 forms away (D28)', () => {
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

      // THE ROLE OF THE SAME USER CHANGES - no sign-out, no other user, no
      // walk to another route and no reload of this page.
      state.role = write.downgraded;

      await otherTabRefreshesTheToken(context, page);
      await theRefreshWasHeard(page);
      await theProfileWasReadAgain(state, profilesBefore);

      // THE FORM OF THE ROLE THAT IS GONE IS NOT ON THE SCREEN ANY MORE.
      await expect(page.locator(write.selector)).toHaveCount(0);
      await expect(theStaleForm(page, write.selector)).toHaveCount(0);

      // AND NOTHING LEFT THE BROWSER.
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

      const requestsBefore = state.approvalRequests.length;
      const transporterBefore = { ...TRANSPORTER_UI7_ONE };

      const release = holdTable(state, 'transporters');

      try {
        const readsBefore = theReadsOf(state, 'transporters');
        const profilesBefore = theReadsOf(state, 'app_users');

        state.role = write.downgraded;

        await otherTabRefreshesTheToken(context, page);
        await theRefreshWasHeard(page);
        await theProfileWasReadAgain(state, profilesBefore);

        // THE PAINT THAT FOLLOWS THE READ OF THE NEW ROLE IS ON ITS WAY AND
        // HELD - the form of the screen is still the form of the screen.
        await theHeldReadCame(state, 'transporters', readsBefore);

        const stale = theStaleForm(page, write.selector);

        await expect(stale).toBeVisible();

        await stale.getByRole('button', { name: write.send }).click();

        await nothingCame(page, state);

        // NOTHING LEFT THE BROWSER AND NOTHING CHANGED IN THE DATABASE.
        expect(theWritesOfUi7(state)).toEqual([]);
        expect(state.approvalRequests).toHaveLength(requestsBefore);
        expect(theTransporterOfTheFake(state)).toEqual(transporterBefore);

        // AND THE READER IS TOLD - a write that is not made is never silent.
        await theAppIsLoud(page);
      } finally {
        release();
      }
    });

    test(`R3: ${write.name} - the stale form sends NOTHING after the same user was made inactive`, async ({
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

      const requestsBefore = state.approvalRequests.length;
      const transporterBefore = { ...TRANSPORTER_UI7_ONE };

      const release = holdTable(state, 'transporters');

      try {
        const readsBefore = theReadsOf(state, 'transporters');
        const profilesBefore = theReadsOf(state, 'app_users');

        // THE SAME USER IS MADE INACTIVE - he has no interface any more.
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
        expect(state.approvalRequests).toHaveLength(requestsBefore);
        expect(theTransporterOfTheFake(state)).toEqual(transporterBefore);

        await theAppIsLoud(page);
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

      // THE DRAFT OF THE READER IS HIS - a refresh of the token of the same
      // role keeps it.
      if (write.selector.startsWith('form')) {
        const note = form.locator('[name="note"]');

        if ((await note.count()) > 0) {
          await note.fill('E2E UI7 the draft of the reader');
        }
      }

      const profilesBefore = theReadsOf(state, 'app_users');

      // THE ROLE DOES NOT CHANGE - only the token of the same user is
      // refreshed.
      await otherTabRefreshesTheToken(context, page);
      await theRefreshWasHeard(page);
      await theProfileWasReadAgain(state, profilesBefore);

      await nothingCame(page, state);

      // THE FORM OF THE READER IS STILL THE FORM OF THE SCREEN.
      await expect(form).toBeVisible();

      if (write.selector.startsWith('form')) {
        const note = form.locator('[name="note"]');

        if ((await note.count()) > 0) {
          await expect(note).toHaveValue('E2E UI7 the draft of the reader');
        }
      }

      await form.getByRole('button', { name: write.send }).click();

      // THE READER STILL WRITES - one write and one write only.
      await expect
        .poll(() => theWritesOfUi7(state).length, {
          timeout: 20_000,
          message: 'the write of the reader never left the browser',
        })
        .toBe(1);
    });
  }
});

// ---------------------------------------------------------------------------
// R5 - A READ OF THE PROFILE THAT FAILS
// ---------------------------------------------------------------------------

test.describe('a failed read of the profile throws the UI-7 forms away (D28)', () => {
  for (const write of WRITES) {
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

      const requestsBefore = state.approvalRequests.length;
      const transporterBefore = { ...TRANSPORTER_UI7_ONE };

      const profilesBefore = theReadsOf(state, 'app_users');

      // THE READ OF THE PROFILE FAILS - the app was told nothing about the
      // role of the reader.
      state.profileStatus = 500;

      await otherTabRefreshesTheToken(context, page);
      await theRefreshWasHeard(page);
      await theProfileWasReadAgain(state, profilesBefore);

      // THE SCREEN OF THE BROKEN READ CARRIES NO FORM OF UI-7 AT ALL.
      const retry = await theScreenOfTheBrokenRead(page);

      await expect(page.locator(write.selector)).toHaveCount(0);
      await expect(theStaleForm(page, write.selector)).toHaveCount(0);

      // THE READS THAT THE REFRESH CAUSED HAVE ALL ARRIVED - from here on the
      // answer of the profile is the answer that the test means.
      await nothingCame(page, state);

      // THE SERVER IS GOOD AGAIN AND THE READER TRIES AGAIN.
      state.profileStatus = 200;

      const profilesAfterTheFailure = theReadsOf(state, 'app_users');

      await retry.click();

      await theProfileWasReadAgain(state, profilesAfterTheFailure);
      await nothingCame(page, state);

      // A RETRY RESURRECTS NO STALE WRITE - the form of the reader that is
      // gone does not come back and it writes nothing if it is still there.
      const stale = theStaleForm(page, write.selector);

      if ((await stale.count()) > 0) {
        await stale.getByRole('button', { name: write.send }).click();

        await nothingCame(page, state);
      }

      expect(theWritesOfUi7(state)).toEqual([]);
      expect(state.approvalRequests).toHaveLength(requestsBefore);
      expect(theTransporterOfTheFake(state)).toEqual(transporterBefore);
    });
  }
});
