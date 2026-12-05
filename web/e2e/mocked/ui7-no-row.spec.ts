import { expect, test, type Page } from '@playwright/test';

import { freshState, installMock } from './support/supabase-mock';
import { signIn } from './support/ui4b';
import {
  NO_CHANGE,
  OPERATIONS,
  REQUEST_UI7_APPROVED_TRANSPORTER,
  REQUEST_UI7_PENDING_TRANSPORTER,
  SECTION,
  TRANSPORTER_UI7_ONE,
  answerTheFinalStep,
  decideARequest,
  openTheFinalStep,
  openTheSection,
  raiseARequest,
  theFormOfTheCreate,
  theFormOfTheDecision,
  withUi7Request,
  withUi7Rows,
} from './support/ui7';

// ---------------------------------------------------------------------------
// web/e2e/mocked/ui7-no-row.spec.ts - A WRITE OF UI-7 THAT CHANGED NO ROW.
//
// THE CONTRACT
//   The database answers 200 with an EMPTY LIST when a write matched no row.
//   That answer is NOT a success: the interface tells the reader that nothing
//   was saved ("No change was saved.") and the form stays open, so that the
//   reader may try again.
//
// THE FAKE
//   The switch approvalChangesNoRow makes the writes of the requests (the
//   preparation and the decision) answer 200 with an empty list.  The switch
//   patchChangesNoRow does the same for the other tables - the final step of
//   the approval of a transporter writes into the table of the transporters.
//
// WHY THIS FILE EXISTS - THE MUTANT M13 OF THE CHECK OF THE MUTANTS
//   The mutant took the row out of the answer of the write:
//     ok: error === null && row !== null   ->   ok: error === null
//   The interface then closed the form, painted the section again and told
//   the reader NOTHING.  No test of UI-7 reached that answer and the mutant
//   SURVIVED.
//
// NOTHING IS REAL
//   Every row of this file belongs to the domain example.test and to no one
//   at all.
// ---------------------------------------------------------------------------

/**
 * The alerts that carry the words of a write that changed no row.
 *
 * @param page the page of the browser
 * @returns the alerts
 */
function theAlertsOfNoChange(page: Page) {
  return page.getByRole('alert').filter({ hasText: NO_CHANGE });
}

test.describe('a write of UI-7 that changed no row', () => {
  test('the decision that changed no row is a refusal and the form stays open', async ({
    context,
    page,
  }) => {
    const state = withUi7Rows(freshState());

    state.role = 'management';

    // THE SWITCH - the PATCH of the decision answers 200 with [].
    state.approvalChangesNoRow = true;

    withUi7Request(state, REQUEST_UI7_PENDING_TRANSPORTER);

    await installMock(context, state);
    await signIn(page);

    await openTheSection(page);

    await decideARequest(page, REQUEST_UI7_PENDING_TRANSPORTER.id, 'approve');

    // THE READER IS TOLD THAT NOTHING WAS SAVED.
    await expect(theAlertsOfNoChange(page).first()).toHaveText(NO_CHANGE);

    // THE FORM OF THE DECISION STAYS OPEN - the reader may decide again.
    await expect(theFormOfTheDecision(page, REQUEST_UI7_PENDING_TRANSPORTER.id)).toBeVisible();

    // THE REQUEST IS STILL PENDING - the database changed nothing.
    const row = state.approvalRequests.find(
      (candidate) => candidate.id === REQUEST_UI7_PENDING_TRANSPORTER.id,
    );

    expect(row?.status).toBe('pending');
    expect(row?.decided_by).toBeNull();
    expect(row?.decided_at).toBeNull();
  });

  test('the preparation that changed no row is a refusal and the form stays open', async ({
    context,
    page,
  }) => {
    const state = withUi7Rows(freshState());

    state.role = 'administration';

    // THE SWITCH - the POST of the preparation answers 200 with [].
    state.approvalChangesNoRow = true;

    await installMock(context, state);
    await signIn(page);

    await openTheSection(page);

    await raiseARequest(page, OPERATIONS.transporter, 'A note of the requester');

    // THE READER IS TOLD THAT NOTHING WAS SAVED.
    await expect(theAlertsOfNoChange(page).first()).toHaveText(NO_CHANGE);

    // THE FORM OF THE PREPARATION STAYS OPEN - the reader may try again.
    await expect(theFormOfTheCreate(page, OPERATIONS.transporter)).toBeVisible();

    // NO REQUEST WAS RAISED - the database changed nothing.
    expect(state.approvalRequests).toEqual([]);
  });

  test('the final step that changed no row is a refusal and nothing is approved', async ({
    context,
    page,
  }) => {
    const state = withUi7Rows(freshState());

    state.role = 'management';

    // THE SWITCH - the PATCH of the transporter answers 200 with [].
    state.patchChangesNoRow = true;

    withUi7Request(state, REQUEST_UI7_APPROVED_TRANSPORTER);

    await installMock(context, state);
    await signIn(page);

    await openTheSection(page);

    await openTheFinalStep(page, REQUEST_UI7_APPROVED_TRANSPORTER.id, 'Approve transporter');

    await answerTheFinalStep(page, 'yes');

    // THE READER IS TOLD THAT NOTHING WAS SAVED.
    await expect(theAlertsOfNoChange(page).first()).toHaveText(NO_CHANGE);

    // THE SECTION IS STILL ON THE SCREEN - the reader is not lost.
    await expect(page.getByRole('heading', { name: SECTION, level: 2 })).toBeVisible();

    // THE TRANSPORTER IS NOT APPROVED - the database changed nothing.
    const transporter = state.transporters.find(
      (candidate) => candidate.id === TRANSPORTER_UI7_ONE.id,
    );

    expect(transporter?.status).toBe('draft');
    expect(transporter?.approved_by).toBeNull();
    expect(transporter?.approved_at).toBeNull();
  });
});
