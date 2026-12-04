import { expect, test, type Page } from '@playwright/test';

// ---------------------------------------------------------------------------
// web/e2e/mocked/ui6-submitted.spec.ts - THE FORM OF UI-6 THAT SENT ITS WRITE.
//
// THE SHOULD-FIX OF DENNIS FOR PR #18 (comment 7422242287 on PR #18)
//   UI-5 has the guard of the write that went out - submittedFormsOfUi5
//   (main.ts:4146): a form that sent its write does NOT send it again until
//   the reader changes something in it.  The form is armed again by the
//   typing (handleTransporterCreateTyped, main.ts) and the scope of the form
//   is the name of it.
//
//   UI-6 has NO such guard.  The save of the add of a document
//   (saveComplianceRow, main.ts) makes a NEW uuid for EVERY save -
//   complianceDocumentId(() => crypto.randomUUID()) - and sends the INSERT of
//   the row again, and the upload of the object with it.
//
//   THE ROW THAT WAS REFUSED
//     The INSERT of the row is refused with 403.  The reader reads the
//     refusal and presses Save again without typing anything: a SECOND INSERT
//     goes out, with a NEW uuid, and a second row may be stored.
//
//   THE ANSWER THAT IS AMBIGUOUS
//     The row IS stored and the answer NEVER comes: the reader cannot know
//     that the document is there.  A second Save of the same form stores a
//     SECOND document - a duplicate with a different id and a different path.
//
//   THE CONTROL
//     After the reader CHANGES something in the form the write goes out
//     again: the guard is about the form that did not change.  The control is
//     GREEN today and it has to stay green - a guard that blocks every write
//     would pass the two tests above and would be wrong.
//
// EVERY RED TEST OF THIS FILE FAILS ON AN ASSERTION ABOUT THE DEFECT - and
// never on a locator and never on a timeout.
//
// The Supabase of these tests is a FAKE - there is no user, no password and no
// secret in this file.  Every name, every code and every file belongs to the
// domain example.test and to no one at all.
// ---------------------------------------------------------------------------

import {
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
  chooseTheFile,
  fillTheDocument,
  openTheSection,
  theFormOfTheAdd,
  theBytesOfAPdf,
  withUi6Rows,
  type TheFile,
} from './support/ui6';

// ---------------------------------------------------------------------------
// THE HELPERS OF THIS FILE
// ---------------------------------------------------------------------------

/** The refusal of the server for the INSERT of the row of a document. */
const REFUSAL = 'new row violates row-level security policy for table "compliance_documents"';

/** The type of the document of the tests. */
const TYPE_OF_THE_TEST = 'E2E UI6 Submitted Refused';

/** The type that the reader types AFTER the refusal - the form changed. */
const TYPE_AFTER_THE_CHANGE = 'E2E UI6 Submitted Changed';

/**
 * A PDF of the test - a name of its own and a handful of bytes.
 *
 * @param mark the mark of the test
 * @returns the file
 */
function aPdfOfTheTest(mark: string): TheFile {
  return {
    name: `e2e-ui6-${mark}.pdf`,
    mimeType: 'application/pdf',
    bytes: theBytesOfAPdf(`e2e ui6 ${mark}`),
  };
}

/**
 * The INSERTs of the rows of the documents.
 *
 * @param state the state of the fake
 * @returns the calls
 */
function theInsertsOfTheDocuments(state: MockState): MockCall[] {
  return restCallsOf(state, 'compliance_documents').filter((call) => call.method === 'POST');
}

/**
 * The reads of the rows of the documents.
 *
 * @param state the state of the fake
 * @returns the calls
 */
function theReadsOfTheDocuments(state: MockState): MockCall[] {
  return restCallsOf(state, 'compliance_documents').filter((call) => call.method === 'GET');
}

/**
 * The words of the alert of the form of the add.
 *
 * @param page the page of the browser
 * @returns the words
 */
async function theWordsOfTheForm(page: Page): Promise<string> {
  const words = await page
    .locator('form[data-form="compliance-create"] [role="alert"]')
    .allTextContents();

  return words.join(' | ');
}

/**
 * The number of the rows of the documents that the fake holds.
 *
 * @param state the state of the fake
 * @returns the number of the rows
 */
function theNumberOfTheRows(state: MockState): number {
  return state.complianceDocuments.length;
}

// ---------------------------------------------------------------------------
// (a) THE FORM THAT SENT ITS WRITE DOES NOT SEND IT AGAIN
// ---------------------------------------------------------------------------

test.describe('PR #19: the form of UI-6 that sent its write does not send it again', () => {
  test('U6-SUB-1: the INSERT that was refused is NOT sent again by an unchanged Save', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    // THE SERVER REFUSES THE ROW - 403, the words of PostgreSQL.  NO row is
    // written: the reader may read the refusal and may try again.
    state.compliancePostRefusal = {
      status: 403,
      body: { code: '42501', message: REFUSAL, details: null, hint: null },
    };

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    // THE READER OPENS THE FORM OF THE ADD AND FILLS IT.
    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);

    await expect(form).toBeVisible();

    await fillTheDocument(form, TYPE_OF_THE_TEST, 'Transporter', '2027-06-01');
    await chooseTheFile(form, aPdfOfTheTest('submitted refused'));

    const save = form.getByRole('button', { name: /^save$/i });

    // THE FIRST SAVE - the INSERT goes out and the server refuses it.
    await save.click();

    await expect
      .poll(() => theInsertsOfTheDocuments(state).length, {
        message: 'the INSERT of the row never went out',
      })
      .toBe(1);

    await expect
      .poll(() => theWordsOfTheForm(page), {
        timeout: 10_000,
        message: 'the refusal of the server never came to the screen',
      })
      .toContain(REFUSAL);

    // THE ROW WAS NOT STORED - the server refused it.
    expect(theNumberOfTheRows(state), 'the row of the refused write is there').toBe(3);

    // THE READER PRESSES SAVE AGAIN AND TYPES NOTHING - the write that went
    // out is NOT sent a second time.
    const readsBefore = theReadsOfTheDocuments(state).length;

    await save.click();

    // THE PAINT OF THE SECOND SAVE - the screen is read again.
    await expect
      .poll(() => theReadsOfTheDocuments(state).length, {
        timeout: 10_000,
        message: 'the paint of the second Save never came',
      })
      .toBeGreaterThan(readsBefore);

    await waitForTheQuiet(page, () => callsOf(state).length, async () => {
      await page.waitForTimeout(200);
    });

    // THE SECOND SAVE SENT NO SECOND INSERT.
    // RED today: the second Save sent the INSERT again, with a NEW uuid.
    expect(
      theInsertsOfTheDocuments(state),
      'the second Save of the reader sent the INSERT of the row again',
    ).toHaveLength(1);

    // AND NO SECOND ROW WAS STORED.
    expect(theNumberOfTheRows(state), 'the second Save stored a second row').toBe(3);
  });

  test('U6-SUB-2: the INSERT whose answer was LOST is NOT sent again by an unchanged Save', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    // THE AMBIGUOUS ANSWER - the row IS stored and the answer NEVER comes:
    // the reader cannot know that the document is there.
    state.compliancePostLostAnswer = true;

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);

    await expect(form).toBeVisible();

    await fillTheDocument(form, TYPE_OF_THE_TEST, 'Transporter', '2027-06-01');
    await chooseTheFile(form, aPdfOfTheTest('submitted lost'));

    const save = form.getByRole('button', { name: /^save$/i });

    // THE FIRST SAVE - the INSERT goes out, the row is stored and the answer
    // is lost.
    await save.click();

    await expect
      .poll(() => theInsertsOfTheDocuments(state).length, {
        message: 'the INSERT of the row never went out',
      })
      .toBe(1);

    await expect
      .poll(() => theNumberOfTheRows(state), {
        timeout: 10_000,
        message: 'the row of the document was never stored',
      })
      .toBe(4);

    // THE FORM IS STILL OPEN - the reader was told that nothing was saved and
    // the draft is still there.
    await expect(form).toBeVisible();

    // THE READER PRESSES SAVE AGAIN AND TYPES NOTHING - the write that went
    // out is NOT sent a second time: the row may well be there.
    const readsBefore = theReadsOfTheDocuments(state).length;

    await save.click();

    await expect
      .poll(() => theReadsOfTheDocuments(state).length, {
        timeout: 10_000,
        message: 'the paint of the second Save never came',
      })
      .toBeGreaterThan(readsBefore);

    await waitForTheQuiet(page, () => callsOf(state).length, async () => {
      await page.waitForTimeout(200);
    });

    // THE SECOND SAVE SENT NO SECOND INSERT.
    // RED today: the second Save sent the INSERT again, with a NEW uuid.
    expect(
      theInsertsOfTheDocuments(state),
      'the second Save of the reader sent the INSERT of the row again',
    ).toHaveLength(1);

    // AND NO SECOND DOCUMENT WAS STORED - there is ONE document of the test.
    expect(theNumberOfTheRows(state), 'the second Save stored a second document').toBe(4);
  });

  test('U6-SUB-3 (CONTROL): after the reader changes something in the form the write goes out again', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    state.compliancePostRefusal = {
      status: 403,
      body: { code: '42501', message: REFUSAL, details: null, hint: null },
    };

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);

    await expect(form).toBeVisible();

    await fillTheDocument(form, TYPE_OF_THE_TEST, 'Transporter', '2027-06-01');
    await chooseTheFile(form, aPdfOfTheTest('submitted control'));

    const save = form.getByRole('button', { name: /^save$/i });

    await save.click();

    await expect
      .poll(() => theInsertsOfTheDocuments(state).length, {
        message: 'the INSERT of the row never went out',
      })
      .toBe(1);

    // THE READER CHANGES SOMETHING IN THE FORM - the type of the document.
    await form.locator('[name="document_type"]').fill(TYPE_AFTER_THE_CHANGE);

    // THE THIRD SAVE - the form is not the form that sent the write any more:
    // the write goes out again.
    await save.click();

    await expect
      .poll(() => theInsertsOfTheDocuments(state).length, {
        timeout: 10_000,
        message: 'the write of the changed form never went out',
      })
      .toBe(2);
  });

  // -------------------------------------------------------------------------
  // U6-SUB-REF - THE WORDS OF THE SERVER STAY
  // -------------------------------------------------------------------------

  test('U6-SUB-REF: a second unchanged Save of a refused INSERT keeps the words of the server', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    // THE SERVER REFUSES THE ROW - 403, the words of PostgreSQL.
    state.compliancePostRefusal = {
      status: 403,
      body: { code: '42501', message: REFUSAL, details: null, hint: null },
    };

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);

    await expect(form).toBeVisible();

    await fillTheDocument(form, TYPE_OF_THE_TEST, 'Transporter', '2027-06-01');
    await chooseTheFile(form, aPdfOfTheTest('submitted refused twice'));

    const save = form.getByRole('button', { name: /^save$/i });

    // THE FIRST SAVE - the INSERT goes out and the server refuses it.
    await save.click();

    await expect
      .poll(() => theInsertsOfTheDocuments(state).length, {
        message: 'the INSERT of the row never went out',
      })
      .toBe(1);

    await expect
      .poll(() => theWordsOfTheForm(page), {
        timeout: 10_000,
        message: 'the refusal of the server never came to the screen',
      })
      .toContain(REFUSAL);

    // THE READER PRESSES SAVE AGAIN AND TYPES NOTHING - the write that went
    // out is not sent again, and the words of the server are STILL there.
    //
    // THE WORDS OF THE SERVER ARE NOT CLEARED BEFORE THE GUARD
    //   The message of the form is emptied AFTER the branch of the write that
    //   went out: a second save of a form whose write was refused keeps the
    //   words of the server (the same rule as UI-5, PR17 SF4 / U6-REF).
    //
    // RED today: the message of the form is emptied BEFORE the branch, so the
    // refusal of the server goes away with the second Save and the reader
    // reads a form that says nothing.
    const readsBefore = theReadsOfTheDocuments(state).length;

    await save.click();

    // THE BARRIER - the paint of the second Save came: the screen was read
    // again, and the words of the form are the words of THAT paint.
    await expect
      .poll(() => theReadsOfTheDocuments(state).length, {
        timeout: 10_000,
        message: 'the paint of the second Save never came',
      })
      .toBeGreaterThan(readsBefore);

    await expect
      .poll(() => theInsertsOfTheDocuments(state).length, {
        timeout: 10_000,
        message: 'the second Save of the reader sent the INSERT of the row again',
      })
      .toBe(1);

    expect(
      await theWordsOfTheForm(page),
      'the words of the server are gone after the second Save of the reader',
    ).toContain(REFUSAL);
  });
});
