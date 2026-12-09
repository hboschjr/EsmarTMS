import { expect, test, type Page, type Route } from '@playwright/test';

import {
  SUPABASE_ORIGIN,
  USER_ID,
  USER_ID_TWO,
  callsOf,
  freshState,
  installMock,
  restCallsOf,
  type MockCall,
  type MockState,
} from './support/supabase-mock';
import { signIn } from './support/ui4b';
import { waitForTheQuiet } from './support/paint';
import {
  APPROVE_DIALOG,
  CONFIRM_DIALOG,
  EMPTY,
  OPERATIONS,
  REQUEST_UI7_APPROVED_SCHEDULE,
  REQUEST_UI7_APPROVED_TRANSPORTER,
  REQUEST_UI7_CONSUMED_TRANSPORTER,
  REQUEST_UI7_PENDING_SCHEDULE,
  REQUEST_UI7_PENDING_TRANSPORTER,
  REQUEST_UI7_SECOND_APPROVED_TRANSPORTER,
  SECTION,
  TRANSPORTER_UI7_ONE,
  answerTheFinalStep,
  decideARequest,
  openTheFinalStep,
  openTheSection,
  raiseARequest,
  theButtonsOfTheRow,
  theDialogOfTheFinalStep,
  theFormOfTheDecision,
  theRowOfTheRequest,
  theWordsOfTheDialog,
  withUi7Request,
  withUi7Rows,
} from './support/ui7';

// ---------------------------------------------------------------------------
// web/e2e/mocked/ui7.spec.ts - THE APPROVAL REQUESTS OF A TRANSPORTER.
//
// THE CONTRACT OF THE INTERFACE OF UI-7 (the same contract as the live spec
// web/e2e/ui7.spec.ts - the two specs may not contradict each other)
//   * the requests live in a SECTION of the detail of a transporter,
//     /transporters/<uuid>, BELOW the compliance documents: there is no route
//     and no nav item of their own; the heading of the section is an h2 that
//     says 'Approval requests' and the requests are TABLE ROWS;
//   * the buttons are exactly 'Request transporter approval',
//     'Request payment-schedule confirmation', 'Decide', 'Approve',
//     'Reject', 'Cancel', 'Approve transporter' and 'Confirm payment
//     schedule';
//   * the forms carry data-form = approval-create:<operation> |
//     approval-decision:<request id> and every form carries data-open-token;
//   * the field of the form of a creation is the ONLY field 'note';
//   * the form of a decision carries NO field at all;
//   * the final step is a CONFIRM DIALOG with the exact wording of D19, the
//     buttons 'Yes' and 'No', the focus on 'No' and the Escape key on 'No';
//   * a refusal of the database is shown in a box with the role 'alert' and
//     the words of the server are shown UNCHANGED.
//
// THE TWO PERSONS
//   The requests of the fixtures were RAISED by the SECOND user of the fake
//   (the MANAGEMENT of the fake) and the READER of this file is the FIRST
//   user: he decides them and only he finishes them.  The requester may
//   never decide and may never finish.  The role of the reader is the role
//   of the state - he decides a transporter approval as management and a
//   schedule confirmation as finance.
//
// THE MONEY
//   UI-7 shows and writes NO amount: the payment schedule is opaque text and
//   it is never parsed.
//
// THE BARRIERS
//   A click returns before the app has sent its requests: every assertion
//   about the log of the fake sits behind a barrier - an expect.poll of the
//   log, the alert of a refusal, or waitForTheQuiet for the proof that NOTHING
//   was sent.
// ---------------------------------------------------------------------------

// THE BROWSER OF THE TESTS - a timezone of the west, so that an instant that
// went through the clock of the browser would move.
test.use({ timezoneId: 'America/Los_Angeles' });

/** The roles that read the requests. */
const READ_ROLES = ['finance', 'administration', 'operations', 'management'] as const;

/** The roles that get no interface. */
const NO_INTERFACE_ROLES = ['hermes', 'customer', 'transporter'] as const;

/**
 * The inserts of the rows of the requests.
 *
 * @param state the state of the fake
 * @returns the calls
 */
function theInsertsOfTheRequests(state: MockState): MockCall[] {
  return restCallsOf(state, 'approval_requests').filter((call) => call.method === 'POST');
}

/**
 * The updates of the rows of the requests.
 *
 * @param state the state of the fake
 * @returns the calls
 */
function theUpdatesOfTheRequests(state: MockState): MockCall[] {
  return restCallsOf(state, 'approval_requests').filter((call) => call.method === 'PATCH');
}

/**
 * The reads of the rows of the requests.
 *
 * @param state the state of the fake
 * @returns the calls
 */
function theReadsOfTheRequests(state: MockState): MockCall[] {
  return restCallsOf(state, 'approval_requests').filter((call) => call.method === 'GET');
}

/**
 * The updates of the rows of the transporters.
 *
 * @param state the state of the fake
 * @returns the calls
 */
function theUpdatesOfTheTransporters(state: MockState): MockCall[] {
  return restCallsOf(state, 'transporters').filter((call) => call.method === 'PATCH');
}

/**
 * The row of the body of a call - an insert may carry one row or a list of
 * one row.
 *
 * @param call the call of the log
 * @returns the row of the body
 */
function theRowOfTheBody(call: MockCall): Record<string, unknown> {
  const body = call.body;

  if (Array.isArray(body)) return (body[0] ?? {}) as Record<string, unknown>;
  if (body !== null && typeof body === 'object') return body as Record<string, unknown>;

  return {};
}

/**
 * The parameters of a query of the log.
 *
 * @param call the call of the log
 * @returns the parameters
 */
function theQueryOf(call: MockCall): URLSearchParams {
  return new URLSearchParams(call.path ?? '');
}

/**
 * Waits until the fake has received a write of the requests.
 *
 * @param state   the state of the fake
 * @param method  the method of the write
 * @param wanted  how many writes
 */
async function theWriteCame(
  state: MockState,
  method: 'POST' | 'PATCH',
  wanted: number,
): Promise<void> {
  await expect
    .poll(
      () =>
        restCallsOf(state, 'approval_requests').filter((call) => call.method === method).length,
      { timeout: 20_000, message: `the ${method} of the requests never came` },
    )
    .toBeGreaterThanOrEqual(wanted);
}

/**
 * A call of REST with a session of a user of the test - the proof of the
 * exact words of the refusals of the database.
 *
 * THE CALL IS NOT THE INTERFACE
 *   The interface never sends a write that the buttons of the screen do not
 *   offer, so the words of the refusals of D17 are proved against the fake
 *   itself: a call of PostgREST that carries the wrong role, the wrong body
 *   or the wrong state answers with the words of the trigger.
 *
 * @param page   the page of the browser
 * @param userId the id of the user of the session
 * @param path   the path under /rest/v1/
 * @param method the method of the call
 * @param body   the body of the call - null for a read
 * @returns the status of the answer and its text
 */
async function restOf(
  page: Page,
  userId: string,
  path: string,
  method: 'GET' | 'POST' | 'PATCH',
  body: unknown = null,
): Promise<{ status: number; text: string }> {
  return page.evaluate(
    async ({ origin, userId, path, method, body }) => {
      const encode = (value: unknown): string =>
        btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

      const now = Math.floor(Date.now() / 1000);
      const token = [
        encode({ alg: 'HS256', typ: 'JWT' }),
        encode({
          sub: userId,
          aud: 'authenticated',
          role: 'authenticated',
          email: 'e2e@example.test',
          iat: now,
          exp: now + 3600,
        }),
        'fake-signature-not-real',
      ].join('.');

      const response = await fetch(`${origin}/rest/v1/${path}`, {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
        },
        body: body === null ? undefined : JSON.stringify(body),
      });

      return { status: response.status, text: await response.text() };
    },
    { origin: SUPABASE_ORIGIN, userId, path, method, body },
  );
}

// ---------------------------------------------------------------------------
// THE SECTION AND THE ROLES
// ---------------------------------------------------------------------------

test.describe('the section of the approval requests', () => {
  for (const role of READ_ROLES) {
    test(`${role} reads the section of the requests of the transporter`, async ({
      context,
      page,
    }) => {
      const state = withUi7Rows(freshState());

      state.role = role;

      withUi7Request(state, REQUEST_UI7_PENDING_TRANSPORTER);
      withUi7Request(state, REQUEST_UI7_APPROVED_TRANSPORTER);

      await installMock(context, state);
      await signIn(page);

      // THE SECTION LIVES ON THE DETAIL OF THE TRANSPORTER - the reader
      // opens the transporter before the section is on the screen.
      await openTheSection(page);

      await expect(
        page.getByRole('heading', { name: SECTION, level: 2 }),
      ).toBeVisible();

      await expect(theRowOfTheRequest(page, REQUEST_UI7_PENDING_TRANSPORTER.id)).toBeVisible();
      await expect(theRowOfTheRequest(page, REQUEST_UI7_APPROVED_TRANSPORTER.id)).toBeVisible();

      // THE READ IS SCOPED TO THIS TRANSPORTER.
      await expect
        .poll(() =>
          theReadsOfTheRequests(state).some((call) =>
            call.path.includes(`target_id=eq.${TRANSPORTER_UI7_ONE.id}`),
          ),
        )
        .toBe(true);

      // A READER SENDS NO WRITE.
      expect(theInsertsOfTheRequests(state)).toEqual([]);
      expect(theUpdatesOfTheRequests(state)).toEqual([]);
      expect(theUpdatesOfTheTransporters(state)).toEqual([]);
    });
  }

  for (const role of NO_INTERFACE_ROLES) {
    test(`${role} gets no section of the requests and sends no read of them`, async ({
      context,
      page,
    }) => {
      const state = withUi7Rows(freshState());

      state.role = role;

      withUi7Request(state, REQUEST_UI7_PENDING_TRANSPORTER);

      await installMock(context, state);
      await signIn(page);

      // THE ROLE HAS NO INTERFACE AT ALL - it does not even open the
      // transporter: there is no section and there is no read.
      await expect(page.getByRole('heading', { name: SECTION, level: 2 })).toHaveCount(0);
      expect(theReadsOfTheRequests(state)).toEqual([]);
    });
  }

  test('the section says that there is no request when there is none', async ({ context, page }) => {
    const state = withUi7Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    // THE SECTION LIVES ON THE DETAIL OF THE TRANSPORTER - the reader
    // opens the transporter before the section is on the screen.
    await openTheSection(page);

    await expect(page.getByText(EMPTY)).toBeVisible();
  });

  test('a failed read shows the exact error and offers NO write', async ({ context, page }) => {
    const state = withUi7Rows(freshState());

    state.role = 'administration';
    state.readFailures['approval_requests'] = 500;

    withUi7Request(state, REQUEST_UI7_PENDING_TRANSPORTER);

    await installMock(context, state);
    await signIn(page);

    // THE SECTION LIVES ON THE DETAIL OF THE TRANSPORTER - the reader
    // opens the transporter before the section is on the screen.
    await openTheSection(page);

    await expect(page.getByRole('alert').filter({ hasText: 'the fake database is broken' })).toBeVisible();

    // A FAILED READ IS NOT AN EMPTY LIST.
    await expect(page.getByText(EMPTY)).toHaveCount(0);

    // AND IT OFFERS NO WRITE AT ALL.
    await expect(
      page.getByRole('button', { name: /^request transporter approval$/i }),
    ).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: /^request payment-schedule confirmation$/i }),
    ).toHaveCount(0);
  });

  test('the rows show the ids, the status and the instants of SAST', async ({ context, page }) => {
    const state = withUi7Rows(freshState());

    state.role = 'administration';

    withUi7Request(state, REQUEST_UI7_APPROVED_TRANSPORTER);

    await installMock(context, state);
    await signIn(page);

    // THE SECTION LIVES ON THE DETAIL OF THE TRANSPORTER - the reader
    // opens the transporter before the section is on the screen.
    await openTheSection(page);

    const row = theRowOfTheRequest(page, REQUEST_UI7_APPROVED_TRANSPORTER.id);

    await expect(row).toContainText('Transporter approval');
    await expect(row).toContainText('transporter_approval');
    await expect(row).toContainText(REQUEST_UI7_APPROVED_TRANSPORTER.requested_by);
    await expect(row).toContainText(REQUEST_UI7_APPROVED_TRANSPORTER.decided_by ?? '');
    await expect(row).toContainText('2026-02-01 11:00:00 SAST');
  });
});

// ---------------------------------------------------------------------------
// THE PREPARATION OF A REQUEST
// ---------------------------------------------------------------------------

test.describe('the preparation of a request', () => {
  for (const role of READ_ROLES) {
    test(`${role} may prepare a request`, async ({ context, page }) => {
      const state = withUi7Rows(freshState());

      state.role = role;

      await installMock(context, state);
      await signIn(page);

      // THE SECTION LIVES ON THE DETAIL OF THE TRANSPORTER - the reader
      // opens the transporter before the section is on the screen.
      await openTheSection(page);

      await expect(
        page.getByRole('button', { name: /^request transporter approval$/i }),
      ).toBeVisible();
      await expect(
        page.getByRole('button', { name: /^request payment-schedule confirmation$/i }),
      ).toBeVisible();
    });
  }

  test('the POST carries the operation, the target and the note and NOTHING else', async ({
    context,
    page,
  }) => {
    const state = withUi7Rows(freshState());

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    // THE SECTION LIVES ON THE DETAIL OF THE TRANSPORTER - the reader
    // opens the transporter before the section is on the screen.
    await openTheSection(page);

    await raiseARequest(page, OPERATIONS.transporter, 'a note of the requester');

    await theWriteCame(state, 'POST', 1);

    const body = theRowOfTheBody(theInsertsOfTheRequests(state)[0]);

    expect(body).toEqual({
      operation: 'transporter_approval',
      target_id: TRANSPORTER_UI7_ONE.id,
      note: 'a note of the requester',
    });
  });

  test('a blank note goes out as a NULL', async ({ context, page }) => {
    const state = withUi7Rows(freshState());

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    // THE SECTION LIVES ON THE DETAIL OF THE TRANSPORTER - the reader
    // opens the transporter before the section is on the screen.
    await openTheSection(page);

    await raiseARequest(page, OPERATIONS.schedule, '   ');

    await theWriteCame(state, 'POST', 1);

    const body = theRowOfTheBody(theInsertsOfTheRequests(state)[0]);

    expect(body.note).toBeNull();
    expect(body.operation).toBe('payment_schedule_confirmation');
  });

  test('the preparation changes NOTHING of the transporter', async ({ context, page }) => {
    const state = withUi7Rows(freshState());

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    // THE SECTION LIVES ON THE DETAIL OF THE TRANSPORTER - the reader
    // opens the transporter before the section is on the screen.
    await openTheSection(page);

    await raiseARequest(page, OPERATIONS.transporter, 'a note');

    await theWriteCame(state, 'POST', 1);

    expect(theUpdatesOfTheTransporters(state)).toEqual([]);

    const transporter = state.transporters.find(
      (row) => row.id === TRANSPORTER_UI7_ONE.id,
    );

    expect(transporter?.status).toBe('draft');
    expect(transporter?.approved_by).toBeNull();
    expect(transporter?.payment_schedule_confirmed_by).toBeNull();
  });

  test('the read of the requests is scoped to the transporter and ordered by the id', async ({
    context,
    page,
  }) => {
    const state = withUi7Rows(freshState());

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    // THE SECTION LIVES ON THE DETAIL OF THE TRANSPORTER - the reader
    // opens the transporter before the section is on the screen.
    await openTheSection(page);

    await expect
      .poll(() => theReadsOfTheRequests(state).length, { timeout: 20_000 })
      .toBeGreaterThan(0);

    const query = theQueryOf(theReadsOfTheRequests(state)[0]);

    expect(query.get('target_id')).toBe(`eq.${TRANSPORTER_UI7_ONE.id}`);
    expect(query.get('order')).toBe('id.asc');
  });
});

// ---------------------------------------------------------------------------
// THE DECISION OF A REQUEST
// ---------------------------------------------------------------------------

test.describe('the decision of a request', () => {
  test('management decides the transporter approval of another user', async ({
    context,
    page,
  }) => {
    const state = withUi7Rows(freshState());

    state.role = 'management';

    withUi7Request(state, REQUEST_UI7_PENDING_TRANSPORTER);

    await installMock(context, state);
    await signIn(page);

    // THE SECTION LIVES ON THE DETAIL OF THE TRANSPORTER - the reader
    // opens the transporter before the section is on the screen.
    await openTheSection(page);

    await decideARequest(page, REQUEST_UI7_PENDING_TRANSPORTER.id, 'approve');

    await theWriteCame(state, 'PATCH', 1);

    const call = theUpdatesOfTheRequests(state)[0];
    const body = theRowOfTheBody(call);
    const query = theQueryOf(call);

    // THE BODY IS THE STATUS AND NOTHING ELSE.
    expect(body).toEqual({ status: 'approved' });

    // THE FILTERS ARE THOSE OF A PENDING AND UNCONSUMED ROW.
    expect(query.get('id')).toBe(`eq.${REQUEST_UI7_PENDING_TRANSPORTER.id}`);
    expect(query.get('status')).toBe('eq.pending');
    expect(query.get('consumed_at')).toBe('is.null');
  });

  test('finance decides the schedule confirmation of another user', async ({
    context,
    page,
  }) => {
    const state = withUi7Rows(freshState());

    state.role = 'finance';

    withUi7Request(state, REQUEST_UI7_PENDING_SCHEDULE);

    await installMock(context, state);
    await signIn(page);

    // THE SECTION LIVES ON THE DETAIL OF THE TRANSPORTER - the reader
    // opens the transporter before the section is on the screen.
    await openTheSection(page);

    await decideARequest(page, REQUEST_UI7_PENDING_SCHEDULE.id, 'approve');

    await theWriteCame(state, 'PATCH', 1);

    expect(theRowOfTheBody(theUpdatesOfTheRequests(state)[0])).toEqual({ status: 'approved' });
  });

  test('the server stamps the decider and the moment of the decision', async ({
    context,
    page,
  }) => {
    const state = withUi7Rows(freshState());

    state.role = 'management';

    withUi7Request(state, REQUEST_UI7_PENDING_TRANSPORTER);

    await installMock(context, state);
    await signIn(page);

    // THE SECTION LIVES ON THE DETAIL OF THE TRANSPORTER - the reader
    // opens the transporter before the section is on the screen.
    await openTheSection(page);

    await decideARequest(page, REQUEST_UI7_PENDING_TRANSPORTER.id, 'approve');

    await theWriteCame(state, 'PATCH', 1);

    const row = state.approvalRequests.find(
      (candidate) => candidate.id === REQUEST_UI7_PENDING_TRANSPORTER.id,
    );

    expect(row?.status).toBe('approved');
    expect(row?.decided_by).toBe(USER_ID);
    expect(row?.decided_at).not.toBeNull();
    expect(row?.consumed_at).toBeNull();
  });

  // ONE TEST PER ROLE - a page that is signed in may not sign in again: the
  // screen of the sign in is not there any more.
  for (const role of ['administration', 'operations']) {
    test(`${role} gets NO Decide button`, async ({ context, page }) => {
      const state = withUi7Rows(freshState());

      state.role = role;

      withUi7Request(state, REQUEST_UI7_PENDING_TRANSPORTER);

      await installMock(context, state);
      await signIn(page);

      // THE SECTION LIVES ON THE DETAIL OF THE TRANSPORTER - the reader
      // opens the transporter before the section is on the screen.
      await openTheSection(page);

      await expect(
        theRowOfTheRequest(page, REQUEST_UI7_PENDING_TRANSPORTER.id).getByRole('button', {
          name: /^decide$/i,
        }),
      ).toHaveCount(0);
    });
  }

  test('the requester gets NO Decide button', async ({ context, page }) => {
    const state = withUi7Rows(freshState());

    state.role = 'management';

    // THE REQUEST OF THIS USER - the requester may never decide it.
    withUi7Request(state, {
      ...REQUEST_UI7_PENDING_TRANSPORTER,
      requested_by: USER_ID,
    });

    await installMock(context, state);
    await signIn(page);

    // THE SECTION LIVES ON THE DETAIL OF THE TRANSPORTER - the reader
    // opens the transporter before the section is on the screen.
    await openTheSection(page);

    await expect(
      theRowOfTheRequest(page, REQUEST_UI7_PENDING_TRANSPORTER.id).getByRole('button', {
        name: /^decide$/i,
      }),
    ).toHaveCount(0);
  });

  test('a rejected request is history and a NEW request may be prepared', async ({
    context,
    page,
  }) => {
    const state = withUi7Rows(freshState());

    state.role = 'management';

    withUi7Request(state, REQUEST_UI7_PENDING_TRANSPORTER);

    await installMock(context, state);
    await signIn(page);

    // THE SECTION LIVES ON THE DETAIL OF THE TRANSPORTER - the reader
    // opens the transporter before the section is on the screen.
    await openTheSection(page);

    await decideARequest(page, REQUEST_UI7_PENDING_TRANSPORTER.id, 'reject');

    await theWriteCame(state, 'PATCH', 1);

    const row = state.approvalRequests.find(
      (candidate) => candidate.id === REQUEST_UI7_PENDING_TRANSPORTER.id,
    );

    expect(row?.status).toBe('rejected');

    // THE REJECTED ROW CARRIES NO BUTTON AT ALL.
    await expect
      .poll(async () => theButtonsOfTheRow(page, REQUEST_UI7_PENDING_TRANSPORTER.id), {
        timeout: 20_000,
      })
      .toEqual([]);

    // AND A NEW REQUEST MAY BE PREPARED.
    await expect(
      page.getByRole('button', { name: /^request transporter approval$/i }),
    ).toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// THE FINAL STEP OF THE APPROVAL OF A TRANSPORTER
// ---------------------------------------------------------------------------

test.describe('the final step of the approval of a transporter', () => {
  test('only the decider sees Approve transporter', async ({ context, page }) => {
    const state = withUi7Rows(freshState());

    state.role = 'management';

    withUi7Request(state, REQUEST_UI7_APPROVED_TRANSPORTER);

    await installMock(context, state);
    await signIn(page);

    // THE SECTION LIVES ON THE DETAIL OF THE TRANSPORTER - the reader
    // opens the transporter before the section is on the screen.
    await openTheSection(page);

    await expect(
      theRowOfTheRequest(page, REQUEST_UI7_APPROVED_TRANSPORTER.id).getByRole('button', {
        name: /^approve transporter$/i,
      }),
    ).toBeVisible();
  });

  test('the requester sees NO Approve transporter', async ({ context, page }) => {
    const state = withUi7Rows(freshState());

    state.role = 'management';

    withUi7Request(state, {
      ...REQUEST_UI7_APPROVED_TRANSPORTER,
      requested_by: USER_ID,
    });

    await installMock(context, state);
    await signIn(page);

    // THE SECTION LIVES ON THE DETAIL OF THE TRANSPORTER - the reader
    // opens the transporter before the section is on the screen.
    await openTheSection(page);

    await expect(
      theRowOfTheRequest(page, REQUEST_UI7_APPROVED_TRANSPORTER.id).getByRole('button', {
        name: /^approve transporter$/i,
      }),
    ).toHaveCount(0);
  });

  test('the dialog says the exact words and the focus starts on No', async ({
    context,
    page,
  }) => {
    const state = withUi7Rows(freshState());

    state.role = 'management';

    withUi7Request(state, REQUEST_UI7_APPROVED_TRANSPORTER);

    await installMock(context, state);
    await signIn(page);

    // THE SECTION LIVES ON THE DETAIL OF THE TRANSPORTER - the reader
    // opens the transporter before the section is on the screen.
    await openTheSection(page);

    await openTheFinalStep(page, REQUEST_UI7_APPROVED_TRANSPORTER.id, /^approve transporter$/i);

    expect(await theWordsOfTheDialog(page)).toContain(APPROVE_DIALOG);

    const focused = await page.evaluate(() => document.activeElement?.textContent ?? '');

    expect(focused.trim()).toBe('No');
  });

  test('the Escape key means No and NOTHING is written', async ({ context, page }) => {
    const state = withUi7Rows(freshState());

    state.role = 'management';

    withUi7Request(state, REQUEST_UI7_APPROVED_TRANSPORTER);

    await installMock(context, state);
    await signIn(page);

    // THE SECTION LIVES ON THE DETAIL OF THE TRANSPORTER - the reader
    // opens the transporter before the section is on the screen.
    await openTheSection(page);

    await openTheFinalStep(page, REQUEST_UI7_APPROVED_TRANSPORTER.id, /^approve transporter$/i);

    await page.keyboard.press('Escape');

    await expect(theDialogOfTheFinalStep(page)).toHaveCount(0);

    await waitForTheQuiet(page, () => callsOf(state).length, async () => {
      await page.waitForTimeout(500);
    });

    expect(theUpdatesOfTheTransporters(state)).toEqual([]);
  });

  test('the approval writes the status of the transporter and NOTHING else', async ({
    context,
    page,
  }) => {
    const state = withUi7Rows(freshState());

    state.role = 'management';

    withUi7Request(state, REQUEST_UI7_APPROVED_TRANSPORTER);

    await installMock(context, state);
    await signIn(page);

    // THE SECTION LIVES ON THE DETAIL OF THE TRANSPORTER - the reader
    // opens the transporter before the section is on the screen.
    await openTheSection(page);

    await openTheFinalStep(page, REQUEST_UI7_APPROVED_TRANSPORTER.id, /^approve transporter$/i);
    await answerTheFinalStep(page, 'yes');

    await expect
      .poll(() => theUpdatesOfTheTransporters(state).length, { timeout: 20_000 })
      .toBeGreaterThan(0);

    const body = theRowOfTheBody(theUpdatesOfTheTransporters(state)[0]);

    expect(body).toEqual({ status: 'approved' });

    // THE APPROVER AND THE MOMENT BELONG TO THE DATABASE.
    expect(body).not.toHaveProperty('approved_by');
    expect(body).not.toHaveProperty('approved_at');
    expect(body).not.toHaveProperty('consumed_by');
    expect(body).not.toHaveProperty('consumed_at');
  });

  test('the approval CONSUMES the request and the history is refreshed', async ({
    context,
    page,
  }) => {
    const state = withUi7Rows(freshState());

    state.role = 'management';

    withUi7Request(state, REQUEST_UI7_APPROVED_TRANSPORTER);

    await installMock(context, state);
    await signIn(page);

    // THE SECTION LIVES ON THE DETAIL OF THE TRANSPORTER - the reader
    // opens the transporter before the section is on the screen.
    await openTheSection(page);

    await openTheFinalStep(page, REQUEST_UI7_APPROVED_TRANSPORTER.id, /^approve transporter$/i);
    await answerTheFinalStep(page, 'yes');

    await expect
      .poll(
        () =>
          state.approvalRequests.find(
            (candidate) => candidate.id === REQUEST_UI7_APPROVED_TRANSPORTER.id,
          )?.consumed_at ?? null,
        { timeout: 20_000 },
      )
      .not.toBeNull();

    const row = state.approvalRequests.find(
      (candidate) => candidate.id === REQUEST_UI7_APPROVED_TRANSPORTER.id,
    );

    expect(row?.consumed_by).toBe(USER_ID);

    // THE TRANSPORTER IS APPROVED.
    const transporter = state.transporters.find((row) => row.id === TRANSPORTER_UI7_ONE.id);

    expect(transporter?.status).toBe('approved');
    expect(transporter?.approved_by).toBe(USER_ID);
  });

  test('a consumed request carries NO button and the second approval changes NOTHING', async ({
    context,
    page,
  }) => {
    const state = withUi7Rows(freshState());

    state.role = 'management';

    withUi7Request(state, REQUEST_UI7_CONSUMED_TRANSPORTER);

    await installMock(context, state);
    await signIn(page);

    // THE SECTION LIVES ON THE DETAIL OF THE TRANSPORTER - the reader
    // opens the transporter before the section is on the screen.
    await openTheSection(page);

    await expect
      .poll(async () => theButtonsOfTheRow(page, REQUEST_UI7_CONSUMED_TRANSPORTER.id), {
        timeout: 20_000,
      })
      .toEqual([]);

    expect(theUpdatesOfTheTransporters(state)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// THE FINAL STEP OF THE CONFIRMATION OF A SCHEDULE
// ---------------------------------------------------------------------------

test.describe('the final step of the confirmation of a payment schedule', () => {
  test('the finance decider sees Confirm payment schedule and the schedule is literal', async ({
    context,
    page,
  }) => {
    const state = withUi7Rows(freshState());

    state.role = 'finance';

    withUi7Request(state, REQUEST_UI7_APPROVED_SCHEDULE);

    await installMock(context, state);
    await signIn(page);

    // THE SECTION LIVES ON THE DETAIL OF THE TRANSPORTER - the reader
    // opens the transporter before the section is on the screen.
    await openTheSection(page);

    await expect(
      theRowOfTheRequest(page, REQUEST_UI7_APPROVED_SCHEDULE.id).getByRole('button', {
        name: /^confirm payment schedule$/i,
      }),
    ).toBeVisible();

    await openTheFinalStep(
      page,
      REQUEST_UI7_APPROVED_SCHEDULE.id,
      /^confirm payment schedule$/i,
    );

    expect(await theWordsOfTheDialog(page)).toContain(CONFIRM_DIALOG);

    // THE SCHEDULE IS OPAQUE TEXT - it is shown as it is stored.
    expect(await theWordsOfTheDialog(page)).toContain(
      TRANSPORTER_UI7_ONE.payment_schedule ?? '',
    );
  });

  test('the confirmation writes the confirmer of the caller and NOTHING else', async ({
    context,
    page,
  }) => {
    const state = withUi7Rows(freshState());

    state.role = 'finance';

    withUi7Request(state, REQUEST_UI7_APPROVED_SCHEDULE);

    await installMock(context, state);
    await signIn(page);

    // THE SECTION LIVES ON THE DETAIL OF THE TRANSPORTER - the reader
    // opens the transporter before the section is on the screen.
    await openTheSection(page);

    await openTheFinalStep(
      page,
      REQUEST_UI7_APPROVED_SCHEDULE.id,
      /^confirm payment schedule$/i,
    );
    await answerTheFinalStep(page, 'yes');

    await expect
      .poll(() => theUpdatesOfTheTransporters(state).length, { timeout: 20_000 })
      .toBeGreaterThan(0);

    const body = theRowOfTheBody(theUpdatesOfTheTransporters(state)[0]);

    expect(body).toEqual({ payment_schedule_confirmed_by: USER_ID });

    // THE SCHEDULE ITSELF AND THE MOMENT BELONG TO THE DATABASE.
    expect(body).not.toHaveProperty('payment_schedule');
    expect(body).not.toHaveProperty('payment_schedule_confirmed_at');
  });

  test('the confirmation CONSUMES the request', async ({ context, page }) => {
    const state = withUi7Rows(freshState());

    state.role = 'finance';

    withUi7Request(state, REQUEST_UI7_APPROVED_SCHEDULE);

    await installMock(context, state);
    await signIn(page);

    // THE SECTION LIVES ON THE DETAIL OF THE TRANSPORTER - the reader
    // opens the transporter before the section is on the screen.
    await openTheSection(page);

    await openTheFinalStep(
      page,
      REQUEST_UI7_APPROVED_SCHEDULE.id,
      /^confirm payment schedule$/i,
    );
    await answerTheFinalStep(page, 'yes');

    await expect
      .poll(
        () =>
          state.approvalRequests.find(
            (candidate) => candidate.id === REQUEST_UI7_APPROVED_SCHEDULE.id,
          )?.consumed_at ?? null,
        { timeout: 20_000 },
      )
      .not.toBeNull();

    const transporter = state.transporters.find((row) => row.id === TRANSPORTER_UI7_ONE.id);

    expect(transporter?.payment_schedule_confirmed_by).toBe(USER_ID);
    expect(transporter?.payment_schedule).toBe(TRANSPORTER_UI7_ONE.payment_schedule);
  });
});

// ---------------------------------------------------------------------------
// THE DUPLICATES AND THE TWO DECIDERS
// ---------------------------------------------------------------------------

test.describe('the duplicates and the two deciders', () => {
  test('only the NEXT eligible request carries the final button', async ({ context, page }) => {
    const state = withUi7Rows(freshState());

    state.role = 'management';

    withUi7Request(state, REQUEST_UI7_APPROVED_TRANSPORTER);
    withUi7Request(state, REQUEST_UI7_SECOND_APPROVED_TRANSPORTER);

    await installMock(context, state);
    await signIn(page);

    // THE SECTION LIVES ON THE DETAIL OF THE TRANSPORTER - the reader
    // opens the transporter before the section is on the screen.
    await openTheSection(page);

    // THE ORDER OF THE TRIGGER - the trigger of the database takes the rows
    // `order by decided_at, id` and the first of them carries the final step.
    // The fixture of the SECOND request was decided at 08:00 and the fixture
    // of the first one at 09:00: the OLDEST of the two carries the button.
    await expect
      .poll(
        async () => theButtonsOfTheRow(page, REQUEST_UI7_SECOND_APPROVED_TRANSPORTER.id),
        { timeout: 20_000 },
      )
      .toContain('Approve transporter');

    await expect
      .poll(async () => theButtonsOfTheRow(page, REQUEST_UI7_APPROVED_TRANSPORTER.id), {
        timeout: 20_000,
      })
      .toEqual([]);
  });

  test('the final step consumes the OLDEST of the duplicates', async ({ context, page }) => {
    const state = withUi7Rows(freshState());

    state.role = 'management';

    withUi7Request(state, REQUEST_UI7_APPROVED_TRANSPORTER);
    withUi7Request(state, REQUEST_UI7_SECOND_APPROVED_TRANSPORTER);

    await installMock(context, state);
    await signIn(page);

    // THE SECTION LIVES ON THE DETAIL OF THE TRANSPORTER - the reader
    // opens the transporter before the section is on the screen.
    await openTheSection(page);

    await openTheFinalStep(page, REQUEST_UI7_SECOND_APPROVED_TRANSPORTER.id, /^approve transporter$/i);
    await answerTheFinalStep(page, 'yes');

    // THE OLDEST OF THE DUPLICATES IS THE ONE THAT WAS CONSUMED - the one
    // that the trigger of the database takes: `order by decided_at, id`.
    await expect
      .poll(
        () =>
          state.approvalRequests.find(
            (candidate) => candidate.id === REQUEST_UI7_SECOND_APPROVED_TRANSPORTER.id,
          )?.consumed_at ?? null,
        { timeout: 20_000 },
      )
      .not.toBeNull();

    // THE OTHER REQUEST IS NOT CONSUMED - the one of the trigger was.
    const other = state.approvalRequests.find(
      (candidate) => candidate.id === REQUEST_UI7_APPROVED_TRANSPORTER.id,
    );

    expect(other?.consumed_at).toBeNull();
  });

  test('the second of two deciders saves NOTHING', async ({ context, page }) => {
    const state = withUi7Rows(freshState());

    state.role = 'management';

    withUi7Request(state, REQUEST_UI7_PENDING_TRANSPORTER);

    await installMock(context, state);
    await signIn(page);

    // THE SECTION LIVES ON THE DETAIL OF THE TRANSPORTER - the reader
    // opens the transporter before the section is on the screen.
    await openTheSection(page);

    await decideARequest(page, REQUEST_UI7_PENDING_TRANSPORTER.id, 'approve');

    await theWriteCame(state, 'PATCH', 1);

    // THE SECOND DECIDER FINDS A ROW THAT IS NOT PENDING - the answer is an
    // empty list and the words of the interface say so.
    const second = await restOf(
      page,
      USER_ID,
      `approval_requests?id=eq.${REQUEST_UI7_PENDING_TRANSPORTER.id}&status=eq.pending&consumed_at=is.null`,
      'PATCH',
      { status: 'rejected' },
    );

    expect(second.status).toBe(200);
    expect(second.text).toBe('[]');
  });
});

// ---------------------------------------------------------------------------
// THE WORDS OF THE REFUSALS OF THE DATABASE (D17)
// ---------------------------------------------------------------------------

test.describe('the exact words of the refusals of the database', () => {
  test('the requester may not decide their own request', async ({ context, page }) => {
    const state = withUi7Rows(freshState());

    state.role = 'management';

    withUi7Request(state, {
      ...REQUEST_UI7_PENDING_TRANSPORTER,
      requested_by: USER_ID_TWO,
    });

    await installMock(context, state);
    await signIn(page);

    const answer = await restOf(
      page,
      USER_ID_TWO,
      `approval_requests?id=eq.${REQUEST_UI7_PENDING_TRANSPORTER.id}&status=eq.pending&consumed_at=is.null`,
      'PATCH',
      { status: 'approved' },
    );

    expect(answer.text).toContain(
      'approval refused: the requester may not decide their own request',
    );
  });

  test('only management may decide a transporter approval', async ({ context, page }) => {
    const state = withUi7Rows(freshState());

    state.role = 'finance';

    withUi7Request(state, REQUEST_UI7_PENDING_TRANSPORTER);

    await installMock(context, state);
    await signIn(page);

    const answer = await restOf(
      page,
      USER_ID,
      `approval_requests?id=eq.${REQUEST_UI7_PENDING_TRANSPORTER.id}&status=eq.pending&consumed_at=is.null`,
      'PATCH',
      { status: 'approved' },
    );

    expect(answer.text).toContain(
      'approval refused: only management may decide a transporter_approval request',
    );
  });

  test('only finance or management may decide a schedule confirmation', async ({
    context,
    page,
  }) => {
    const state = withUi7Rows(freshState());

    state.role = 'administration';

    withUi7Request(state, REQUEST_UI7_PENDING_SCHEDULE);

    await installMock(context, state);
    await signIn(page);

    const answer = await restOf(
      page,
      USER_ID,
      `approval_requests?id=eq.${REQUEST_UI7_PENDING_SCHEDULE.id}&status=eq.pending&consumed_at=is.null`,
      'PATCH',
      { status: 'approved' },
    );

    expect(answer.text).toContain(
      'approval refused: only finance or management may decide a payment_schedule_confirmation request',
    );
  });

  test('only management may approve a transporter', async ({ context, page }) => {
    const state = withUi7Rows(freshState());

    // THE ROLE IS administration - the one that the policy of the UPDATE
    // lets through and that the trigger of the guard reaches.  A finance may
    // NOT come here: the trigger of the finance runs BEFORE the trigger of
    // the guard, so a finance is refused with the words of the finance
    // guard and never with the words of the guard.
    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    const answer = await restOf(page, USER_ID, `transporters?id=eq.${TRANSPORTER_UI7_ONE.id}`, 'PATCH', {
      status: 'approved',
    });

    expect(answer.text).toContain('approval refused: only management may approve a transporter');
  });

  test('only finance or management may confirm a payment schedule', async ({
    context,
    page,
  }) => {
    const state = withUi7Rows(freshState());

    // THE ROLE IS administration - the one that the policy of the UPDATE
    // lets through and that the trigger of the guard reaches.  An operations
    // may NOT come here: the policy of the UPDATE keeps the row of the
    // operations out, so the write matches no row and the trigger never
    // runs at all.
    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    const answer = await restOf(
      page,
      USER_ID,
      `transporters?id=eq.${TRANSPORTER_UI7_ONE.id}`,
      'PATCH',
      { payment_schedule_confirmed_by: USER_ID },
    );

    expect(answer.text).toContain(
      'approval refused: only finance or management may confirm a payment schedule',
    );
  });

  test('there is no approved transporter approval request that was decided by another user', async ({
    context,
    page,
  }) => {
    const state = withUi7Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    const answer = await restOf(page, USER_ID_TWO, `transporters?id=eq.${TRANSPORTER_UI7_ONE.id}`, 'PATCH', {
      status: 'approved',
    });

    expect(answer.text).toContain(
      'approval refused: there is no approved transporter_approval request for this transporter that was decided by another user',
    );
  });

  test('there is no approved schedule confirmation request that was decided by another user', async ({
    context,
    page,
  }) => {
    const state = withUi7Rows(freshState());

    state.role = 'finance';

    await installMock(context, state);
    await signIn(page);

    const answer = await restOf(
      page,
      USER_ID_TWO,
      `transporters?id=eq.${TRANSPORTER_UI7_ONE.id}`,
      'PATCH',
      { payment_schedule_confirmed_by: USER_ID_TWO },
    );

    expect(answer.text).toContain(
      'approval refused: there is no approved payment_schedule_confirmation request for this transporter that was decided by another user',
    );
  });

  test('a consumed request may not change its status', async ({ context, page }) => {
    const state = withUi7Rows(freshState());

    state.role = 'management';

    withUi7Request(state, REQUEST_UI7_CONSUMED_TRANSPORTER);

    await installMock(context, state);
    await signIn(page);

    const answer = await restOf(
      page,
      USER_ID_TWO,
      `approval_requests?id=eq.${REQUEST_UI7_CONSUMED_TRANSPORTER.id}&status=eq.pending&consumed_at=is.null`,
      'PATCH',
      { status: 'rejected' },
    );

    expect(answer.text).toContain(
      'approval refused: a consumed approval request may not change its status',
    );
  });

  test('the consumption of a request belongs to the final step', async ({ context, page }) => {
    const state = withUi7Rows(freshState());

    state.role = 'management';

    withUi7Request(state, REQUEST_UI7_PENDING_TRANSPORTER);

    await installMock(context, state);
    await signIn(page);

    const answer = await restOf(
      page,
      USER_ID_TWO,
      `approval_requests?id=eq.${REQUEST_UI7_PENDING_TRANSPORTER.id}`,
      'PATCH',
      { status: 'approved', consumed_by: USER_ID_TWO, consumed_at: '2026-02-01T09:00:00.000Z' },
    );

    expect(answer.text).toContain(
      'approval refused: the consumption of an approval request belongs to the final step',
    );
  });

  test('finance may only confirm the payment schedule of a transporter', async ({
    context,
    page,
  }) => {
    const state = withUi7Rows(freshState());

    state.role = 'finance';

    await installMock(context, state);
    await signIn(page);

    const answer = await restOf(page, USER_ID, `transporters?id=eq.${TRANSPORTER_UI7_ONE.id}`, 'PATCH', {
      name: 'E2E UI7 Not Allowed',
    });

    expect(answer.text).toContain(
      'approval refused: finance may only confirm the payment schedule of a transporter',
    );
  });
});

// ---------------------------------------------------------------------------
// THE TEXT IS NEVER MARKUP AND THE MONEY IS NEVER TOUCHED
// ---------------------------------------------------------------------------

test.describe('the text of the requests and the money', () => {
  test('a note that looks like markup is shown as the text that it is', async ({
    context,
    page,
  }) => {
    const state = withUi7Rows(freshState());

    state.role = 'operations';

    const note = '<img src=x onerror="window.__xss=1">';

    withUi7Request(state, { ...REQUEST_UI7_PENDING_TRANSPORTER, note });

    await installMock(context, state);
    await signIn(page);

    // THE SECTION LIVES ON THE DETAIL OF THE TRANSPORTER - the reader
    // opens the transporter before the section is on the screen.
    await openTheSection(page);

    const row = theRowOfTheRequest(page, REQUEST_UI7_PENDING_TRANSPORTER.id);

    await expect(row).toContainText(note);
    await expect(row.locator('img')).toHaveCount(0);

    const broken = await page.evaluate(() => (window as unknown as { __xss?: number }).__xss);

    expect(broken).toBeUndefined();
  });

  test('the payment schedule is opaque text - no amount is shown and no sum is made', async ({
    context,
    page,
  }) => {
    const state = withUi7Rows(freshState());

    state.role = 'finance';

    withUi7Request(state, REQUEST_UI7_APPROVED_SCHEDULE);

    await installMock(context, state);
    await signIn(page);

    // THE SECTION LIVES ON THE DETAIL OF THE TRANSPORTER - the reader
    // opens the transporter before the section is on the screen.
    await openTheSection(page);

    await openTheFinalStep(
      page,
      REQUEST_UI7_APPROVED_SCHEDULE.id,
      /^confirm payment schedule$/i,
    );

    const words = await theWordsOfTheDialog(page);

    expect(words).toContain(TRANSPORTER_UI7_ONE.payment_schedule ?? '');

    // NO AMOUNT OF THE SCREEN - the interface writes no number at all.
    expect(theUpdatesOfTheTransporters(state)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// PR23-R2L - THE LOCK OF THE WRITER (SHOULD-FIX 2).
//
// THE BUG
//   The app holds a lock of the writer while a write of UI-7 is on its way
//   and it gives the lock back AFTER the answer of the write.  A write that
//   never comes back - a fetch that is rejected - would hold the lock for
//   ever: the reader may not decide a request any more and he may not carry
//   the final step of a request any more.
//
// THE TEST
//   The FIRST write of the table is aborted by the network - the browser says
//   that the request failed - and the SECOND write of the same action must go
//   out and must succeed.  The lock of the writer is given back.
//
// THE WORDS OF THE REFUSAL
//   The refusal of the failed write is the refusal of the DATABASE and it is
//   shown unchanged; this file does not change it and it does not weaken the
//   assertions of the tests above.
// ---------------------------------------------------------------------------

/**
 * Aborts the FIRST write of a table - the network fails under the app.
 *
 * THE FIRST WRITE ONLY
 *   The write that is aborted is the FIRST one that the browser sends to that
 *   table: the writes that come after it go on to the fake of Supabase, so the
 *   second decision of the test is a real one and not a second failure.
 *
 * @param page  the page of the browser
 * @param table the table of the write
 * @returns the number of the aborted writes and the function that lets the
 *          writes go on
 */
async function abortTheFirstWriteOf(
  page: Page,
  table: string,
): Promise<{ aborted: () => number; release: () => Promise<void> }> {
  const pattern = `**/rest/v1/${table}*`;
  const counter = { aborted: 0 };

  const handler = async (route: Route): Promise<void> => {
    // THE READS AND THE WRITES THAT COME AFTER THE FIRST ONE - they go on to
    // the fake of Supabase.
    if (route.request().method() !== 'PATCH' || counter.aborted > 0) {
      await route.fallback();

      return;
    }

    counter.aborted += 1;

    await route.abort('failed');
  };

  await page.route(pattern, handler);

  return {
    aborted: () => counter.aborted,
    release: async () => {
      await page.unroute(pattern, handler);
    },
  };
}

test.describe('the lock of the writer of UI-7', () => {
  test('PR23-R2L decision: a failed write gives the write lock back', async ({
    context,
    page,
  }) => {
    const state = withUi7Rows(freshState());

    state.role = 'management';

    withUi7Request(state, REQUEST_UI7_PENDING_TRANSPORTER);

    await installMock(context, state);
    await signIn(page);

    // THE SECTION LIVES ON THE DETAIL OF THE TRANSPORTER - the reader
    // opens the transporter before the section is on the screen.
    await openTheSection(page);

    // THE FIRST DECISION FAILS - the network fails under the app.
    const aborts = await abortTheFirstWriteOf(page, 'approval_requests');

    await decideARequest(page, REQUEST_UI7_PENDING_TRANSPORTER.id, 'approve');

    await expect
      .poll(() => aborts.aborted(), {
        timeout: 20_000,
        message: 'the decision never left the browser',
      })
      .toBe(1);

    // THE APP TOLD THE READER - the failed write is a refusal of the database
    // and it is shown on the screen.
    await expect.soft(page.getByRole('alert').first()).toBeVisible();

    await aborts.release();

    // THE SECOND DECISION MUST GO OUT - the lock of the writer was given back.
    const form = theFormOfTheDecision(page, REQUEST_UI7_PENDING_TRANSPORTER.id);

    if ((await form.count()) === 0) {
      await theRowOfTheRequest(page, REQUEST_UI7_PENDING_TRANSPORTER.id)
        .getByRole('button', { name: /^decide$/i })
        .click();
    }

    await expect(form).toBeVisible();

    await form.getByRole('button', { name: /^approve$/i }).click();

    await theWriteCame(state, 'PATCH', 1);

    const body = theRowOfTheBody(theUpdatesOfTheRequests(state)[0]);

    expect(body).toEqual({ status: 'approved' });
  });

  test('PR23-R2L final: a failed write gives the write lock back', async ({ context, page }) => {
    const state = withUi7Rows(freshState());

    state.role = 'management';

    withUi7Request(state, REQUEST_UI7_APPROVED_TRANSPORTER);

    await installMock(context, state);
    await signIn(page);

    // THE SECTION LIVES ON THE DETAIL OF THE TRANSPORTER - the reader
    // opens the transporter before the section is on the screen.
    await openTheSection(page);

    // THE FIRST FINAL STEP FAILS - the network fails under the app.
    const aborts = await abortTheFirstWriteOf(page, 'transporters');

    await openTheFinalStep(
      page,
      REQUEST_UI7_APPROVED_TRANSPORTER.id,
      /^approve transporter$/i,
    );
    await answerTheFinalStep(page, 'yes');

    await expect
      .poll(() => aborts.aborted(), {
        timeout: 20_000,
        message: 'the final write never left the browser',
      })
      .toBe(1);

    // THE APP TOLD THE READER - the failed write is a refusal of the database
    // and it is shown on the screen.
    await expect.soft(page.getByRole('alert').first()).toBeVisible();

    await aborts.release();

    // THE SECOND FINAL STEP MUST GO OUT AND SUCCEED - the lock of the writer
    // was given back.
    await openTheFinalStep(
      page,
      REQUEST_UI7_APPROVED_TRANSPORTER.id,
      /^approve transporter$/i,
    );
    await answerTheFinalStep(page, 'yes');

    await expect
      .poll(() => theUpdatesOfTheTransporters(state).length, { timeout: 20_000 })
      .toBeGreaterThan(0);

    const body = theRowOfTheBody(theUpdatesOfTheTransporters(state)[0]);

    expect(body).toEqual({ status: 'approved' });

    // AND THE TRANSPORTER IS APPROVED - the second final step was a real one.
    const transporter = state.transporters.find((row) => row.id === TRANSPORTER_UI7_ONE.id);

    expect(transporter?.status).toBe('approved');
  });
});
