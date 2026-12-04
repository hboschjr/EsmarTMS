import { expect, test, type Locator, type Page } from '@playwright/test';

// ---------------------------------------------------------------------------
// web/e2e/mocked/ui6-gap.spec.ts - THE GAPS OF THE MUTANTS OF PR #17.
//
// THE FIVE MUTANTS THAT SURVIVED THE RUN OF 9c575dc
//   M04-si-customers-input  - the guard of the typing of the form of a
//                             customer is gone (views/customers.ts, the input
//                             listener of customerForm);
//   M06-si-compliance-change - the guard of the CHOICE of a file in the form
//                             of a document is gone (views/compliance.ts, the
//                             change listener of complianceForm);
//   M20-f8-customer-create  - the save of a stale CREATE form of a customer
//                             says NOTHING to the reader (main.ts,
//                             handleCustomerCreateSave);
//   M25-f10-customer-create - the controls of the CREATE form of a customer do
//                             NOT wait for its write (main.ts,
//                             handleCustomerCreateSave);
//   M31-f10-compliance-retry- the controls of the RETRY form of a document do
//                             NOT wait for its upload (main.ts,
//                             saveComplianceRetry).
//
// THE WINDOW OF EVERY TEST
//   A test that clicks Save when the paint of the next screen has already
//   landed proves nothing: the app has thrown the form away and there is no
//   button to click.  Every test of this file HOLDS the read that the paint
//   of the next screen needs, waits for the REQUEST of that read to be on its
//   way, and proves that the form that is over is STILL ON THE SCREEN before
//   it types in it or presses Save in it.
//
// EVERY RED TEST OF THIS FILE FAILS ON AN ASSERTION ABOUT THE DEFECT - and
// never on a locator and never on a timeout.
//
// The Supabase of these tests is a FAKE - there is no user, no password and no
// secret in this file.
// ---------------------------------------------------------------------------

import {
  freshState,
  holdStorage,
  holdTable,
  holdWrites,
  insertCallsOf,
  installMock,
  patchCallsOf,
  restCallsOf,
  storageUploadCallsOf,
  type MockCall,
  type MockState,
} from './support/supabase-mock';
import { FORM, signIn, withUi4bRows } from './support/ui4b';
import {
  DOCUMENT_UI6_TWO,
  PDF_OF_UI6,
  PDF_OF_UI6_TWO,
  chooseTheFile,
  fillTheDocument,
  openTheSection,
  theFormOfTheAdd,
  theFormOfTheRetry,
  theRowOfTheDocument,
  withUi6Rows,
} from './support/ui6';
import { waitForTheQuiet } from './support/paint';

// ---------------------------------------------------------------------------
// THE HELPERS OF THIS FILE
// ---------------------------------------------------------------------------

/** The wording of a write that changed no row. */
const NO_CHANGE = 'No change was saved.';

/** The name of a customer that belongs to NO form. */
const STALE_CUSTOMER_NAME = 'E2E UI6 SI6 STALE CUSTOMER';

/** The name of a file that belongs to NO form. */
const STALE_FILE_NAME = PDF_OF_UI6_TWO.name;

/** The form of the ADD of a document - the selector of the scope. */
const ADD = 'form[data-form="compliance-create"]';

/**
 * Marks the node of a form, so that the test may tell the form that was open
 * BEFORE the reader changed from a form that the app opened after it.
 *
 * @param form the form
 */
async function markTheForm(form: Locator): Promise<void> {
  await form.evaluate((node) => {
    node.setAttribute('data-ui6-gap', 'marked');
  });
}

/**
 * The form that was open before the reader changed - the marked node.
 *
 * @param page     the page of the browser
 * @param selector the selector of the scope of the form
 * @returns the form
 */
function theMarkedForm(page: Page, selector: string): Locator {
  return page.locator(`${selector}[data-ui6-gap="marked"]`);
}

/**
 * The form that the app opened after the reader changed - the unmarked node.
 *
 * @param page     the page of the browser
 * @param selector the selector of the scope of the form
 * @returns the form
 */
function theFreshForm(page: Page, selector: string): Locator {
  return page.locator(`${selector}:not([data-ui6-gap="marked"])`);
}

/**
 * The number of the reads of a table that have ARRIVED at the fake - a held
 * read is counted when it arrives and not when it is answered.
 *
 * @param state the state of the fake
 * @param table the table
 * @returns the number of the reads
 */
function theReadsOf(state: MockState, table: string): number {
  return restCallsOf(state, table).filter((call) => call.method === 'GET').length;
}

/**
 * Waits for the read that the paint of the next screen asks for - the test
 * holds that read, so the page that was there stays on the screen.
 *
 * @param state  the state of the fake
 * @param table  the table whose read is held
 * @param before the number of the reads of that table before
 */
async function theHeldPaintCame(state: MockState, table: string, before: number): Promise<void> {
  await expect
    .poll(() => theReadsOf(state, table), {
      timeout: 20_000,
      message: `the read of ${table} that the paint of the next screen needs never came`,
    })
    .toBeGreaterThan(before);
}

/**
 * The barrier of the NOTHING - a write that must never come.
 *
 * @param page  the page of the browser
 * @param table the table of the write
 * @returns true when a POST or a PATCH of the table came
 */
function aWriteCameTo(page: Page, table: string, timeout = 4000): Promise<boolean> {
  return page
    .waitForResponse(
      (answer) =>
        answer.url().includes(`/rest/v1/${table}`) &&
        ['POST', 'PATCH'].includes(answer.request().method()),
      { timeout },
    )
    .then(
      () => true,
      () => false,
    );
}

/**
 * The inserts of the rows of the documents of UI-6.
 *
 * @param state the state of the fake
 * @returns the calls
 */
function theInsertsOfTheDocuments(state: MockState): MockCall[] {
  return restCallsOf(state, 'compliance_documents').filter((call) => call.method === 'POST');
}

// ---------------------------------------------------------------------------
// SI-6 - THE TYPING IN THE CREATE FORM OF A CUSTOMER THAT IS OVER (M04)
//
// THE WINDOW
//   The CREATE form of a customer is on the screen of /customers and the
//   button "Create customer" is ALWAYS there.  A second press of that button
//   moves the token of the open on (handleCustomerCreateOpen, main.ts) and
//   throws the draft of the reader away - and the paint of that second open
//   waits for the read of the list of the customers.  While that read is HELD
//   the form of the first open is still on the screen and it is a form that is
//   OVER: what is typed in it belongs to NO form.
//
//   The second open is a form of the SAME scope ('customer-create') and of the
//   SAME draft (customerCreateValues): the typing of the form that is over
//   would fill the form that comes.
//
// NO WALK, NO OTHER ROUTE
//   A walk to another route calls clearUi4bForms(): the drafts of the create
//   and of the edit are two different drafts and the walk throws BOTH of them
//   away - there is no window there.
// ---------------------------------------------------------------------------

test.describe('PR #18: the typing in a form that is over fills the form that is next', () => {
  test('SI-6: the CREATE form of a customer shows NOTHING of the typing of the form that is over', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await expect(page).toHaveURL(/\/customers$/);

    // THE FORM OF THE CREATE OF A CUSTOMER IS ON THE SCREEN.
    await page.getByRole('button', { name: /^create customer$/i }).click();

    const createForm = page.locator(FORM.customerCreate);

    await expect(createForm).toBeVisible();

    await markTheForm(createForm);

    // THE READ OF THE LIST OF THE CUSTOMERS IS HELD - the paint of the second
    // open may not land before the typing of the form that is still on the
    // screen.
    const release = holdTable(state, 'customers');

    try {
      const readsBefore = theReadsOf(state, 'customers');

      // THE SECOND OPEN OF THE SAME SCOPE - the token of the open moves on and
      // the paint of it is held: the DOM still shows the FIRST form.
      await page.getByRole('button', { name: /^create customer$/i }).click();

      await theHeldPaintCame(state, 'customers', readsBefore);

      // THE FORM THAT IS STILL ON THE SCREEN IS THE FORM OF THE OPEN THAT IS
      // OVER - the token moved on when the form was opened the second time.
      const stale = theMarkedForm(page, FORM.customerCreate);

      await expect(stale).toBeVisible();

      // THE TYPING IN THE FORM THAT IS OVER - it belongs to NO form at all.
      await stale.locator('input[name="name"]').fill(STALE_CUSTOMER_NAME);
    } finally {
      release();
    }

    // THE PAINT OF THE SECOND OPEN CAME - the form of the create is on the
    // screen now.
    const fresh = theFreshForm(page, FORM.customerCreate);

    await expect(fresh).toBeVisible();

    // THE FORM SHOWS NOTHING OF THE TYPING OF THE FORM THAT IS OVER.  RED with
    // the mutant: the form shows the typing of the form that is over.
    await expect
      .soft(
        fresh.locator('input[name="name"]'),
        'the form of the create shows the typing of the form that is over',
      )
      .toHaveValue('');

    // AND THE SAVE OF THE FORM SENDS NOTHING OF IT - the form is empty and the
    // name of a customer needs a letter: NOTHING goes out.
    await fresh.getByRole('button', { name: /^save$/i }).click();

    await page.waitForTimeout(500);

    expect.soft(
      insertCallsOf(state, 'customers'),
      'the Save of the NEW form sent an INSERT of a customer',
    ).toHaveLength(0);
    expect.soft(
      patchCallsOf(state, 'customers'),
      'the Save of the NEW form sent a PATCH of a customer',
    ).toHaveLength(0);
    expect.soft(
      state.customers.filter((customer) => customer.name === STALE_CUSTOMER_NAME),
      'the row of the fake carries the stale name',
    ).toEqual([]);
  });

  test('SI-6c: the CREATE form of a customer is EMPTY when NO read is held', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await expect(page).toHaveURL(/\/customers$/);

    await page.getByRole('button', { name: /^create customer$/i }).click();

    const createForm = page.locator(FORM.customerCreate);

    await expect(createForm).toBeVisible();

    // THE TYPING OF THE READER - it belongs to the form that is open.
    await createForm.locator('input[name="name"]').fill('E2E UI6 SI6 Customer Of The Reader');

    // NO READ IS HELD - the paint of the second open lands at once.  This is
    // the CONTROL of SI-6: it is GREEN today and it has to stay green.
    await page.getByRole('button', { name: /^create customer$/i }).click();

    const fresh = theFreshForm(page, FORM.customerCreate);

    await expect(fresh).toBeVisible();

    // THE SECOND OPEN THROWS THE DRAFT OF THE READER AWAY.
    await expect(fresh.locator('input[name="name"]')).toHaveValue('');
  });
});

// ---------------------------------------------------------------------------
// SI-7 - THE CHOICE OF A FILE IN THE ADD FORM OF A DOCUMENT THAT IS OVER (M06)
//
// THE WINDOW
//   The ADD form of a document is on the screen of the section of the
//   documents and the button "Add document" is ALWAYS there.  A second press
//   of that button moves the token of the open on (openComplianceForm,
//   main.ts), throws the file that was chosen away and asks for a paint.  The
//   paint of the screen of the transporter waits for the read of the
//   transporters - and while that read is HELD the section of the documents is
//   still the one that was painted before: the ADD form that is on the screen
//   is a form that is OVER.
//
//   The file that is chosen in it belongs to NO form: it may never be the file
//   of the form that comes, and the form that comes may never show it and may
//   never upload it.
// ---------------------------------------------------------------------------

test.describe('PR #18: the choice of a file in a form that is over fills the form that is next', () => {
  test('SI-7: the ADD form of a document shows NO file of the form that is over and uploads NOTHING', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTheSection(page);

    // THE FORM OF THE ADD OF A DOCUMENT IS ON THE SCREEN.
    await page.getByRole('button', { name: /^add document$/i }).click();

    const addForm = theFormOfTheAdd(page);

    await expect(addForm).toBeVisible();

    await markTheForm(addForm);

    // THE READ OF THE PAINT OF THE TRANSPORTER IS HELD - the paint of the
    // second open may not land before the choice of the file of the form that
    // is still on the screen.
    const release = holdTable(state, 'transporters');

    try {
      const readsBefore = theReadsOf(state, 'transporters');

      // THE SECOND OPEN OF THE SAME SCOPE - openComplianceForm moves the token
      // on and the paint of it is held: the DOM still shows the FIRST form.
      await page.getByRole('button', { name: /^add document$/i }).click();

      await theHeldPaintCame(state, 'transporters', readsBefore);

      // THE FORM THAT IS STILL ON THE SCREEN IS THE FORM OF THE OPEN THAT IS
      // OVER.
      const stale = theMarkedForm(page, ADD);

      await expect(stale).toBeVisible();

      // THE CHOICE OF THE FILE IN THE FORM THAT IS OVER - it belongs to NO
      // form at all.
      await chooseTheFile(stale, PDF_OF_UI6_TWO);
    } finally {
      release();
    }

    // THE PAINT OF THE SECOND OPEN CAME - the form of the add is on the screen
    // now.
    const fresh = theFreshForm(page, ADD);

    await expect(fresh).toBeVisible();

    // THE FORM SHOWS NO FILE OF THE FORM THAT IS OVER.  RED with the mutant:
    // the form shows the file of the form that is over.
    await expect
      .soft(
        fresh.locator('[name="original_filename"]'),
        'the form of the add shows the file of the form that is over',
      )
      .toHaveValue('');

    expect.soft(
      await fresh.innerText(),
      'the form of the add shows the file of the form that is over',
    ).not.toContain(`Chosen file: ${STALE_FILE_NAME}`);

    // THE SAVE OF THE FORM SENDS NOTHING OF THE STALE FILE - the form has no
    // file and a document needs one: NOTHING goes out.
    await fillTheDocument(fresh, 'E2E UI6 SI7 Document Of The Next Form', 'Transporter', '2027-06-01');

    await fresh.getByRole('button', { name: /^save$/i }).click();

    await page.waitForTimeout(500);

    expect.soft(
      storageUploadCallsOf(state),
      'the Save of the NEW form uploaded the file of the form that is over',
    ).toEqual([]);
    expect.soft(
      theInsertsOfTheDocuments(state),
      'the Save of the NEW form sent an INSERT of a document',
    ).toEqual([]);
  });

  test('SI-7c: the ADD form of a document shows the file of ITS OWN choice and NO file of another one', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTheSection(page);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const addForm = theFormOfTheAdd(page);

    await expect(addForm).toBeVisible();

    // THE CHOICE OF THE FILE IN THE FORM THAT IS OPEN - the file belongs to
    // the form that is open and the name of it is in the form.
    await chooseTheFile(addForm, PDF_OF_UI6);

    await expect(addForm.locator('[name="original_filename"]')).toHaveValue(PDF_OF_UI6.name);

    // NO READ IS HELD - the paint of the second open lands at once.  This is
    // the CONTROL of SI-7: it is GREEN today and it has to stay green.
    await page.getByRole('button', { name: /^add document$/i }).click();

    const fresh = theFreshForm(page, ADD);

    await expect(fresh).toBeVisible();

    // THE SECOND OPEN THROWS THE FILE AWAY - the file of the form that was
    // open before belongs to NO form.
    await expect(fresh.locator('[name="original_filename"]')).toHaveValue('');
    await expect(fresh).not.toContainText('Chosen file:');  });
});

// ---------------------------------------------------------------------------
// 4b-F8d - THE STALE CREATE FORM OF A CUSTOMER SAYS THAT NOTHING WAS SAVED (M20)
//
// THE WINDOW
//   The reader walks to the loads while the read of the loads is HELD: the
//   list of the customers stays on the screen and the CREATE form of a
//   customer is still there.  The walk is a route change and a route change
//   calls clearUi4bForms(): the token of the open moves on and the form that
//   is on the screen is a form that is OVER.
//
//   The save of that form writes NOTHING - and the reader is TOLD that nothing
//   was saved: a save that returns without a word reads as a save that worked.
// ---------------------------------------------------------------------------

test.describe('PR #18: the form of UI-4b that is over says that NOTHING was saved', () => {
  test('4b-F8d: the stale CREATE form of a customer says that NOTHING was saved', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await expect(page).toHaveURL(/\/customers$/);

    await page.getByRole('button', { name: /^create customer$/i }).click();

    const form = page.locator(FORM.customerCreate);

    await expect(form).toBeVisible();

    await form.locator('input[name="name"]').fill('E2E UI6 Customer Of The Silent Save');

    // THE READ OF THE LOADS IS HELD - the list of the customers is still on
    // the screen after the walk.
    const release = holdTable(state, 'loads');

    try {
      await page.getByRole('link', { name: 'Loads' }).click();

      await expect(page).toHaveURL(/\/loads$/);
      await expect(form).toBeVisible();

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'customers');

      await form.getByRole('button', { name: /^save$/i }).click();

      expect(await wrote, 'the stale form of the new customer sent a write').toBe(false);
      expect(insertCallsOf(state, 'customers')).toHaveLength(0);
      expect(patchCallsOf(state, 'customers')).toHaveLength(0);

      // AND THE READER IS TOLD THAT NOTHING WAS SAVED.  RED with the mutant:
      // the save of the form that is over is a no-op and the form says nothing
      // at all.
      //
      // THE PAINT - the words are read AFTER the paint had its chance.
      await page.waitForTimeout(500);

      const words = await form.locator('[role="alert"]').allTextContents();

      expect(
        words.join(' | '),
        'the save of the stale form said NOTHING to the reader',
      ).toContain(NO_CHANGE);
    } finally {
      release();
    }
  });
});

// ---------------------------------------------------------------------------
// 4b-F10f - THE CONTROLS OF THE CREATE FORM OF A CUSTOMER WAIT FOR THE WRITE
// (M25)
// ---------------------------------------------------------------------------

test.describe('PR #18: the controls of a form of UI-4b wait for the write', () => {
  test('4b-F10f: the CREATE of a customer - the reader is not left without a word', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await expect(page).toHaveURL(/\/customers$/);

    await page.getByRole('button', { name: /^create customer$/i }).click();

    const form = page.locator(FORM.customerCreate);
    const input = form.locator('input[name="name"]');

    await expect(form).toBeVisible();

    await input.fill('E2E UI6 Customer Typed In Flight');

    // THE WRITE IS HELD - the answer of the server is not there yet.
    const release = holdWrites(state);

    try {
      await form.getByRole('button', { name: /^save$/i }).click();

      // THE BARRIER OF THE WRITE - the request is in the log of the fake.
      await expect.poll(() => insertCallsOf(state, 'customers').length).toBe(1);

      // THE INPUTS OF THE FORM THAT WAS SUBMITTED ARE DISABLED - RED with the
      // mutant: the input is enabled and the typing is lost without a word.
      await expect
        .soft(
          input,
          'the input of the submitted form stayed ENABLED while its write was in flight',
        )
        .toBeDisabled();
    } finally {
      try {
        await waitForTheQuiet(page, () => state.requests.length, async () => {
          release();
        });
      } finally {
        release();
      }
    }

    expect(insertCallsOf(state, 'customers')).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// UI6-F10c - THE CONTROLS OF THE RETRY FORM OF AN UPLOAD WAIT FOR THE UPLOAD
// (M31)
// ---------------------------------------------------------------------------

test.describe('PR #18: the controls of a form of UI-6 wait for the write', () => {
  test('UI6-F10c: the RETRY of an upload - the reader is not left without a word', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTheSection(page);

    // THE ROW OF THE FIXTURE THAT HAS NO OBJECT - the retry of its upload.
    const row = theRowOfTheDocument(page, 'e2e-ui6-truck-licence.pdf');

    await row.getByRole('button', { name: /^retry upload$/i }).click();

    const form = theFormOfTheRetry(page, DOCUMENT_UI6_TWO.id);
    const input = form.locator('input[type="file"]');

    await expect(form).toBeVisible();

    await chooseTheFile(form, PDF_OF_UI6);

    // THE UPLOAD IS HELD - the answer of Storage is not there yet.
    const release = holdStorage(state, 'upload');

    try {
      await form.getByRole('button', { name: /^retry upload$/i }).click();

      // THE BARRIER OF THE UPLOAD - the request is in the log of the fake.
      await expect.poll(() => storageUploadCallsOf(state).length).toBe(1);

      // THE CONTROLS OF THE FORM THAT WAS SUBMITTED ARE DISABLED - RED with
      // the mutant: the file of the form is enabled and the choice of the
      // reader is lost without a word.
      await expect
        .soft(
          input,
          'the file of the submitted form stayed ENABLED while its upload was in flight',
        )
        .toBeDisabled();
    } finally {
      try {
        await waitForTheQuiet(page, () => state.requests.length, async () => {
          release();
        });
      } finally {
        release();
      }
    }

    expect(storageUploadCallsOf(state)).toHaveLength(1);
  });
});
