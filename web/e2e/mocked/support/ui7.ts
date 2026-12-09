import { expect, type Locator, type Page } from '@playwright/test';

import {
  USER_ID,
  USER_ID_TWO,
  type MockApprovalRequest,
  type MockState,
  type MockTransporter,
} from './supabase-mock';
import { openTransporter } from './ui5';

// ---------------------------------------------------------------------------
// THE HELPERS OF THE SPECS OF UI-7 - THE APPROVAL REQUESTS.
//
// THE CONTRACT OF THE INTERFACE OF UI-7
//
//   the requests live in a SECTION of the detail of a transporter,
//   /transporters/<uuid>, BELOW the compliance documents: there is no route
//   and no nav item of their own; the heading of the section is an h2 that
//   says 'Approval requests' and the requests are TABLE ROWS under it;
//
//   the buttons are exactly:
//     'Request transporter approval',
//     'Request payment-schedule confirmation',
//     'Decide',
//     'Approve transporter',
//     'Confirm payment schedule',
//     'Approve',
//     'Reject',
//     'Cancel';
//
//   the forms carry data-form:
//     approval-create:<operation>       - the preparation of a request
//     approval-decision:<request id>    - the decision of a decider
//
//   EVERY FORM CARRIES data-open-token
//   The token of the open of NOW: a form of an old open may never write.
//
//   THE FIELDS
//     the form of a creation carries ONE field, named 'note';
//     the form of a decision carries NO field at all - it has the buttons
//     'Approve', 'Reject' and 'Cancel';
//
//   THERE IS NO BUTTON OF A REOPEN, OF A DELETE AND OF A CANCEL REQUEST
//   A request is raised, decided and consumed - and that is all.
//
//   THE FINAL STEP IS A CONFIRM DIALOG
//   The wording is fixed, the buttons are 'Yes' and 'No', 'No' is focused
//   first and the Escape key means 'No'.
//
// THE MONEY
//   UI-7 shows and writes NO amount.  The payment schedule is opaque text.
//
// THE FIXTURES
//   The rows of the tests of UI-7 are their own rows - they are added to the
//   state of the fake by the test that needs them, so that the rows of the
//   tests of the other screens stay exactly as they are.
//
// NOTHING IS A REAL TRANSPORTER
//   Every name, every code and every note of these fixtures belongs to the
//   domain example.test and to no one at all.
// ---------------------------------------------------------------------------

/** The dash of a value that is not there - the dash of src/format.ts. */
export const DASH = '-';

/** The heading of the section of the requests. */
export const SECTION = 'Approval requests';

/** The state of a section that holds no request at all. */
export const EMPTY = 'No approval requests for this transporter.';

/** The words of a write that changed no row. */
export const NO_CHANGE = 'No change was saved.';

/** The words of an action that is no longer there. */
export const ACTION_GONE = 'This approval action is no longer available. Nothing was saved.';

/** The words of a refusal of the role of the reader. */
export const ROLE_REFUSAL = 'The approval action was not saved: your role may not do it.';

/** The wording of the dialog of the approval of a transporter. */
export const APPROVE_DIALOG =
  'Approve this transporter and consume this approved request? The request cannot be used again.';

/** The wording of the dialog of the confirmation of a payment schedule. */
export const CONFIRM_DIALOG =
  'Confirm this payment schedule and consume this approved request? The request cannot be used again.';

/** The two operations of UI-7 - the app knows no other one. */
export const OPERATIONS = {
  transporter: 'transporter_approval',
  schedule: 'payment_schedule_confirmation',
} as const;

/** The human label of the approval of a transporter. */
export const LABEL_TRANSPORTER = 'Transporter approval';

/** The human label of the confirmation of a payment schedule. */
export const LABEL_SCHEDULE = 'Payment-schedule confirmation';

/** The name of the form of the creation of a request. */
export function createForm(operation: string): string {
  return `approval-create:${operation}`;
}

/** The name of the form of the decision of ONE request. */
export function decideForm(id: string): string {
  return `approval-decision:${id}`;
}

/** The form of the creation of a request. */
export function theFormOfTheCreate(page: Page, operation: string): Locator {
  return page.locator(`form[data-form="${createForm(operation)}"]`);
}

/** The form of the decision of ONE request. */
export function theFormOfTheDecision(page: Page, id: string): Locator {
  return page.locator(`form[data-form="${decideForm(id)}"]`);
}

/**
 * The row of ONE request of the screen - the row that holds the words.
 *
 * @param page  the page of the browser
 * @param words the words that the row holds - the id of the request
 * @returns the row
 */
export function theRowOfTheRequest(page: Page, words: string): Locator {
  return page.getByRole('row').filter({ hasText: words });
}

/**
 * The rows of the section of the requests - in the order of the rows.
 *
 * @param page the page of the browser
 * @returns the text of every row of the section
 */
export async function theRowsOfTheSection(page: Page): Promise<string[]> {
  const section = page.getByRole('heading', { name: SECTION, level: 2 });

  await expect(section).toBeVisible();

  const rows = page.getByRole('row');

  const found: string[] = [];

  for (const row of await rows.all()) {
    const text = (await row.innerText()).trim();

    if (text === '') continue;

    found.push(text);
  }

  return found;
}

/**
 * The names of the buttons of the section - in the order of the buttons.
 *
 * @param page the page of the browser
 * @returns the names of the buttons
 */
export async function theButtonsOfTheSection(page: Page): Promise<string[]> {
  const section = page.getByRole('heading', { name: SECTION, level: 2 });

  await expect(section).toBeVisible();

  const names: string[] = [];

  for (const button of await page.getByRole('button').all()) {
    const text = (await button.innerText()).trim();

    if (text === '') continue;

    names.push(text);
  }

  return names;
}

/**
 * The words of the alerts that are on the screen.
 *
 * @param page the page of the browser
 * @returns the words of every alert
 */
export async function theAlerts(page: Page): Promise<string[]> {
  return page.getByRole('alert').allTextContents();
}

// ---------------------------------------------------------------------------
// THE FIXTURES OF UI-7
// ---------------------------------------------------------------------------

/** The transporter of the tests of UI-7 - a draft that carries a schedule. */
export const TRANSPORTER_UI7_ONE: MockTransporter = {
  id: '77777777-7777-4777-8777-000000000001',
  name: 'E2E UI7 Transporter One',
  sage_code: 'E2E-UI7-0001',
  sage_name: 'E2E UI7 Transporter One',
  registration_number: 'UI7REG001',
  vat_number: 'UI7VAT001',
  address: '1 UI7 Street, Example',
  status: 'draft',
  approved_by: null,
  approved_at: null,
  payment_schedule: 'Net 30 - opaque text, never a number',
  payment_schedule_confirmed_by: null,
  payment_schedule_confirmed_at: null,
  created_by: USER_ID,
  created_at: '2026-01-01T00:00:00.000Z',
};

/** The second transporter of the tests of UI-7 - another draft, with NO schedule. */
export const TRANSPORTER_UI7_TWO: MockTransporter = {
  ...TRANSPORTER_UI7_ONE,
  id: '77777777-7777-4777-8777-000000000002',
  name: 'E2E UI7 Transporter Two',
  sage_code: 'E2E-UI7-0002',
  registration_number: 'UI7REG002',
  vat_number: 'UI7VAT002',
  payment_schedule: null,
};

/**
 * The id of a request of the tests of UI-7 - the id is synthetic and it says
 * which request it is.
 */
export const REQUEST_ID = {
  pendingTransporter: 'a7e00000-0000-4000-8000-000000000001',
  pendingSchedule: 'a7e00000-0000-4000-8000-000000000002',
  approvedTransporter: 'a7e00000-0000-4000-8000-000000000003',
  approvedSchedule: 'a7e00000-0000-4000-8000-000000000004',
  consumedTransporter: 'a7e00000-0000-4000-8000-000000000005',
  rejectedTransporter: 'a7e00000-0000-4000-8000-000000000006',
  secondApprovedTransporter: 'a7e00000-0000-4000-8000-000000000007',
} as const;

/**
 * A request that waits for a decision - the requester is the SECOND user.
 *
 * WHY THE REQUESTER IS THE SECOND USER
 *   The user that signs in is the FIRST user of the fake and the reader of the
 *   tests.  The SECOND user is the MANAGEMENT of the fake and he raised these
 *   requests: the reader is therefore ANOTHER user than the requester, and
 *   only another user may decide a request (D4) and carry its final step
 *   (D5 - the final actor is the user that approved the request).
 */
export const REQUEST_UI7_PENDING_TRANSPORTER: MockApprovalRequest = {
  id: REQUEST_ID.pendingTransporter,
  operation: OPERATIONS.transporter,
  target_id: TRANSPORTER_UI7_ONE.id,
  requested_by: USER_ID_TWO,
  status: 'pending',
  note: 'A note of the requester',
  decided_by: null,
  decided_at: null,
  consumed_by: null,
  consumed_at: null,
};

/**
 * A schedule request that waits for a decision - the requester is the SECOND
 * user and the reader is another user than the requester.
 */
export const REQUEST_UI7_PENDING_SCHEDULE: MockApprovalRequest = {
  id: REQUEST_ID.pendingSchedule,
  operation: OPERATIONS.schedule,
  target_id: TRANSPORTER_UI7_ONE.id,
  requested_by: USER_ID_TWO,
  status: 'pending',
  note: null,
  decided_by: null,
  decided_at: null,
  consumed_by: null,
  consumed_at: null,
};

/**
 * A request that the READER has approved - it may carry the final step of the
 * reader and of nobody else.
 *
 * WHY decided_by IS THE FIRST USER
 *   The final step belongs to the user that APPROVED the request (D5) and not
 *   to anybody else that may decide one.  The reader of the tests is the
 *   FIRST user, so the row carries his id and the requester is the SECOND
 *   user: the two are not the same person and the row is eligible.
 */
export const REQUEST_UI7_APPROVED_TRANSPORTER: MockApprovalRequest = {
  id: REQUEST_ID.approvedTransporter,
  operation: OPERATIONS.transporter,
  target_id: TRANSPORTER_UI7_ONE.id,
  requested_by: USER_ID_TWO,
  status: 'approved',
  note: null,
  decided_by: USER_ID,
  decided_at: '2026-02-01T09:00:00.000Z',
  consumed_by: null,
  consumed_at: null,
};

/**
 * A schedule request that the READER has approved - it may carry the final
 * step of the reader and of nobody else.
 */
export const REQUEST_UI7_APPROVED_SCHEDULE: MockApprovalRequest = {
  id: REQUEST_ID.approvedSchedule,
  operation: OPERATIONS.schedule,
  target_id: TRANSPORTER_UI7_ONE.id,
  requested_by: USER_ID_TWO,
  status: 'approved',
  note: null,
  decided_by: USER_ID,
  decided_at: '2026-02-01T10:00:00.000Z',
  consumed_by: null,
  consumed_at: null,
};

/**
 * A request that already carried a final step - it is single use.
 *
 *   The reader raised it and the SECOND user decided it and finished it: it is
 *   history, it may never carry a final step again and its stamps are the
 *   ones of the second user.
 */
export const REQUEST_UI7_CONSUMED_TRANSPORTER: MockApprovalRequest = {
  id: REQUEST_ID.consumedTransporter,
  operation: OPERATIONS.transporter,
  target_id: TRANSPORTER_UI7_ONE.id,
  requested_by: USER_ID,
  status: 'approved',
  note: null,
  decided_by: USER_ID_TWO,
  decided_at: '2026-02-01T11:00:00.000Z',
  consumed_by: USER_ID_TWO,
  consumed_at: '2026-02-01T11:05:00.000Z',
};

/**
 * A request that was rejected - it may never carry a final step.
 *
 *   The reader raised it and the SECOND user rejected it: it is history.
 */
export const REQUEST_UI7_REJECTED_TRANSPORTER: MockApprovalRequest = {
  id: REQUEST_ID.rejectedTransporter,
  operation: OPERATIONS.transporter,
  target_id: TRANSPORTER_UI7_ONE.id,
  requested_by: USER_ID,
  status: 'rejected',
  note: null,
  decided_by: USER_ID_TWO,
  decided_at: '2026-02-01T12:00:00.000Z',
  consumed_by: null,
  consumed_at: null,
};

/**
 * A second approved request of the reader - the OLDEST one carries the final
 * step and not this one.
 */
export const REQUEST_UI7_SECOND_APPROVED_TRANSPORTER: MockApprovalRequest = {
  id: REQUEST_ID.secondApprovedTransporter,
  operation: OPERATIONS.transporter,
  target_id: TRANSPORTER_UI7_ONE.id,
  requested_by: USER_ID_TWO,
  status: 'approved',
  note: null,
  decided_by: USER_ID,
  decided_at: '2026-02-01T08:00:00.000Z',
  consumed_by: null,
  consumed_at: null,
};

/**
 * Adds the rows of UI-7 to the state of the fake - the transporter and the
 * requests that the tests need.
 *
 * @param state the state of the fake
 * @returns the state of the fake
 */
export function withUi7Rows(state: MockState): MockState {
  state.transporters = [...state.transporters, { ...TRANSPORTER_UI7_ONE }];

  return state;
}

/**
 * Adds ONE request to the state of the fake.
 *
 * @param state  the state of the fake
 * @param request the request of the test
 * @returns the state of the fake
 */
export function withUi7Request(state: MockState, request: MockApprovalRequest): MockState {
  state.approvalRequests = [...state.approvalRequests, { ...request }];

  return state;
}

/**
 * Opens the detail of the transporter of the tests and waits for the section.
 *
 * @param page the page of the browser
 */
export async function openTheSection(page: Page): Promise<void> {
  await openTransporter(page, TRANSPORTER_UI7_ONE);

  await expect(page.getByRole('heading', { name: SECTION, level: 2 })).toBeVisible();
}

/**
 * Raises a request through the interface - the create form, the note and the
 * send.
 *
 * @param page      the page of the browser
 * @param operation the operation of the request
 * @param note      the note that the reader types - '' leaves it empty
 */
export async function raiseARequest(
  page: Page,
  operation: string,
  note = '',
): Promise<void> {
  const button =
    operation === OPERATIONS.transporter
      ? page.getByRole('button', { name: /^request transporter approval$/i })
      : page.getByRole('button', { name: /^request payment-schedule confirmation$/i });

  await button.click();

  const form = theFormOfTheCreate(page, operation);

  await expect(form).toBeVisible();

  if (note !== '') await form.locator('[name="note"]').fill(note);

  await form.getByRole('button', { name: /^save$/i }).click();
}

/**
 * The buttons of ONE row of the section - the buttons of the request itself.
 *
 * THE READ OF THE NAMES IS ATOMIC
 *   The names are read in ONE call and NOT one call for every button: the app
 *   may paint the row again between two of those calls, and the button that
 *   the test is waiting for then is GONE - the read of a button that is not
 *   on the screen any more waits for the whole time of the poll of the caller.
 *
 * @param page the page of the browser
 * @param id   the id of the request
 * @returns the names of the buttons
 */
export async function theButtonsOfTheRow(page: Page, id: string): Promise<string[]> {
  const row = page.getByRole('row').filter({ hasText: id });

  await expect(row).toHaveCount(1);

  return (await row.getByRole('button').allInnerTexts()).map((name) => name.trim());
}

/**
 * Decides ONE request through the interface - the Decide button, the form and
 * the answer.
 *
 * @param page   the page of the browser
 * @param id     the id of the request
 * @param answer 'approve' or 'reject'
 */
export async function decideARequest(
  page: Page,
  id: string,
  answer: 'approve' | 'reject',
): Promise<void> {
  await theRowOfTheRequest(page, id).getByRole('button', { name: /^decide$/i }).click();

  const form = theFormOfTheDecision(page, id);

  await expect(form).toBeVisible();

  await form.getByRole('button', { name: answer === 'approve' ? /^approve$/i : /^reject$/i }).click();
}

/**
 * The confirm dialog of the final step.
 *
 * @param page the page of the browser
 * @returns the dialog
 */
export function theDialogOfTheFinalStep(page: Page): Locator {
  return page.locator('dialog.confirm');
}

/**
 * Answers the confirm dialog of the final step.
 *
 * @param page   the page of the browser
 * @param answer 'yes' or 'no'
 */
export async function answerTheFinalStep(
  page: Page,
  answer: 'yes' | 'no',
): Promise<void> {
  const dialog = theDialogOfTheFinalStep(page);

  await expect(dialog).toBeVisible();

  await dialog.getByRole('button', { name: answer === 'yes' ? /^yes$/i : /^no$/i }).click();
}

/**
 * Opens the confirm dialog of the final step - the button of the row and
 * nothing else.
 *
 * @param page the page of the browser
 * @param id   the id of the request
 * @param name the name of the button - 'Approve transporter' or
 *             'Confirm payment schedule', a text or a pattern
 */
export async function openTheFinalStep(
  page: Page,
  id: string,
  name: string | RegExp,
): Promise<void> {
  await theRowOfTheRequest(page, id).getByRole('button', { name }).click();

  await expect(theDialogOfTheFinalStep(page)).toBeVisible();
}

/**
 * The words of the confirm dialog of the final step.
 *
 * @param page the page of the browser
 * @returns the words of the dialog
 */
export async function theWordsOfTheDialog(page: Page): Promise<string> {
  return (await theDialogOfTheFinalStep(page).innerText()).trim();
}
