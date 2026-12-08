import { expect, test, type Locator, type Page } from '@playwright/test';
import { clearStoredDateWithKeyboard } from './support/redraw';

import {
  SUPABASE_ORIGIN,
  USER_EMAIL,
  USER_EMAIL_TWO,
  USER_ID,
  USER_ID_TWO,
  callsOf,
  freshState,
  holdStorage,
  holdTable,
  holdWrites,
  insertCallsOf,
  installMock,
  orderOf,
  patchCallsOf,
  restCallsOf,
  storageCallsOf,
  storageListCallsOf,
  storageSignCallsOf,
  storageUploadCallsOf,
  type MockCall,
  type MockComplianceDocument,
  type MockState,
} from './support/supabase-mock';
import { signIn, theAlerts } from './support/ui4b';
import { listenForSessions, otherTabSignsIn, waitForTheSessionOf } from './support/sessions';
import { waitForTheQuiet } from './support/paint';
import { switchTab } from './support/redraw';
import { openTransporter, truckEditForm } from './support/ui5';
import {
  BUCKET,
  DOCUMENT_TYPE_REFUSAL,
  DOCUMENT_UI6_ONE,
  DOCUMENT_UI6_THREE,
  DOCUMENT_UI6_TWO,
  DRIVER_UI6_ONE,
  EMPTY_OF_UI6,
  EXPIRY_REFUSAL,
  FILE_AVAILABLE,
  FILE_EMPTY_REFUSAL,
  FILE_SIZE_REFUSAL,
  FILE_TYPE_REFUSAL,
  MARKUP_NAME_OF_UI6,
  MANY_DOCUMENTS_OF_UI6,
  NO_CHANGE,
  PDF_OF_UI6,
  PDF_OF_UI6_TWO,
  PNG_OF_UI6,
  SECTION,
  STATE_UNKNOWN,
  TEXT_OF_UI6,
  TOO_BIG_OF_UI6,
  TRANSPORTER_UI6_ONE,
  TRUCK_UI6_ONE,
  UPLOAD_NEEDED,
  addADocument,
  anObjectOf,
  chooseTheFile,
  fillTheDocument,
  openTheSection,
  theFormOfTheAdd,
  theFormOfTheEdit,
  theFormOfTheReplace,
  theFormOfTheRetry,
  theRowOfTheDocument,
  theBytesOfAPdf,
  theBytesOfAPng,
  theTypesOfTheRows,
  THE_TYPE_OF_THE_PAGES,
  withManyDocumentsOfUi6,
  withUi6Rows,
  type TheFile,
} from './support/ui6';

// ---------------------------------------------------------------------------
// web/e2e/mocked/ui6.spec.ts - the compliance documents of a transporter.
//
// THE CONTRACT OF THE INTERFACE OF UI-6 (the same contract as the live spec
// web/e2e/ui6.spec.ts - the two specs may not contradict each other)
//   * the documents live in a SECTION of the detail of a transporter,
//     /transporters/<uuid>, below the trucks and the drivers: there is no
//     route and no nav item of their own; the heading of the section is an h2
//     that says 'Compliance documents' and the documents are TABLE ROWS;
//   * the buttons are exactly 'Add document', 'Edit metadata',
//     'Replace document', 'Retry upload', 'Open', 'Save' and 'Cancel';
//   * the forms carry data-form = compliance-create |
//     compliance-edit:<document id> | compliance-replace:<document id> |
//     compliance-retry:<document id>;
//   * the fields of the forms carry the names of the columns of the database:
//     document_type, expiry_date and original_filename - and the association
//     is ONE pick-list of the name 'association' whose options are the literal
//     'Transporter', the registrations of the trucks of this transporter and
//     the full names of the drivers of this transporter;
//   * the file is chosen in the ONLY input of the type file of the form;
//   * the state of a document is the literal text 'File available',
//     'Upload needed' or 'File state unknown';
//   * every form is sent with the button that says 'Save' - the retry is sent
//     with the button that says 'Retry upload';
//   * a refusal of the database and a refusal of Storage are shown in a box
//     with the role 'alert';
//   * the expiry control is the DATE CONTROL OF THE BROWSER - input[type=date]
//     - and a day that the reader typed in half is the bad input of the
//     control of the browser (the value of the control is '' and the control
//     says that it has the bad input); the stored day is shown as the literal
//     YYYY-MM-DD;
//   * 'Open' is a link with target="_blank" and rel="noopener noreferrer"
//     whose href is the validated signed URL.
//
// THE ROLES
//   The roles of this app are the values of the enum app_role: the four office
//   roles 'finance', 'administration', 'operations' and 'management' read the
//   documents; 'administration' and 'management' write them.  There is no role
//   that is called 'admin'.
//
// THE ORDER OF THE ROWS
//   The rows are the newest created_at first and then the id ASCENDING - the
//   natural tiebreak of a read that asks for created_at.desc.  The read of the
//   documents has to ASK for that total order:
//     order=created_at.desc,id.asc
//   and the screen has to show the rows in the order that the read asked for.
//   The direction of the id is NOT fixed by E1-E11 and the live spec does not
//   fix it either; this spec pins ASCENDING so that the two specs and the
//   interface agree on one order.
//
// THE TIMEZONE OF THE BROWSER
//   Every test of this file runs in America/Los_Angeles: a day that went
//   through a timezone of the browser would move (2027-01-01 becomes
//   2026-12-31 there) and the literal YYYY-MM-DD of the screen proves that it
//   did NOT.
//
// NOTHING IS A REAL DOCUMENT
//   The files of these tests are a handful of bytes with the magic number of
//   their type; the names belong to example.test and to nobody.
//
// THE BARRIERS
//   A click returns before the app has sent its requests: every assertion
//   about the log of the fake sits behind a barrier - an expect.poll of the
//   log, the alert of a refusal, or waitForTheQuiet for the proof that NOTHING
//   was sent.
// ---------------------------------------------------------------------------

/** The roles that read the documents. */
const READ_ROLES = ['finance', 'administration', 'operations', 'management'] as const;

/** The roles that write the documents. */
const WRITE_ROLES = ['administration', 'management'] as const;

/** The roles that only read the documents. */
const ONLY_READ_ROLES = ['finance', 'operations'] as const;

/** The words of the refusal of the row of a document - the words of PostgreSQL. */
const ROW_REFUSAL = 'new row violates row-level security policy for table "compliance_documents"';

/** The words of the refusal of the upload of the fake. */
const STORAGE_UPLOAD_ERROR = 'The storage of the fake refused the upload.';

/** The words of the refusal of the list of the fake. */
const STORAGE_LIST_ERROR = 'The storage of the fake refused the list.';

/** The words of the refusal of the sign of the fake. */
const STORAGE_SIGN_ERROR = 'The storage of the fake refused the sign.';

/** The words of the duplicate of Storage - the object of the path is there. */
const STORAGE_DUPLICATE = 'The resource already exists';

/** The tables of the workflow of a load - no write of UI-6 may touch them. */
const WORKFLOW_TABLES = ['transporters', 'loads', 'legs', 'approval_requests'];

/** The columns of the workflow - no write of UI-6 may carry one of them. */
const WORKFLOW_COLUMNS = [
  'status',
  'approved_by',
  'approved_at',
  'payment_schedule',
  'payment_schedule_confirmed_by',
  'payment_schedule_confirmed_at',
];

/** The nine keys of the body of the row of a document - and nothing else. */
const NINE_KEYS_OF_A_ROW = [
  'bucket_id',
  'document_type',
  'driver_id',
  'expiry_date',
  'id',
  'object_name',
  'original_filename',
  'transporter_id',
  'vehicle_id',
];

// THE BROWSER OF THE TESTS - a timezone of the west, so that a day that went
// through the clock of the browser would move.
test.use({ timezoneId: 'America/Los_Angeles' });

// ---------------------------------------------------------------------------
// THE HELPERS OF THIS FILE
// ---------------------------------------------------------------------------

/**
 * The PDF of a test - a name of its own, so that the row of the document that
 * the test adds is told apart from the rows of the fixtures.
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
 * The PNG of a test - a name of its own.
 *
 * @param mark the mark of the test
 * @returns the file
 */
function aPngOfTheTest(mark: string): TheFile {
  return {
    name: `e2e-ui6-${mark}.png`,
    mimeType: 'image/png',
    bytes: theBytesOfAPng(`e2e ui6 ${mark}`),
  };
}

/**
 * The row of the body of a call of REST - an insert may carry one row or a
 * list of one row.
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
 * The inserts of the rows of the documents.
 *
 * @param state the state of the fake
 * @returns the calls
 */
function theInsertsOfTheDocuments(state: MockState): MockCall[] {
  return restCallsOf(state, 'compliance_documents').filter((call) => call.method === 'POST');
}

/**
 * The updates of the rows of the documents.
 *
 * @param state the state of the fake
 * @returns the calls
 */
function theUpdatesOfTheDocuments(state: MockState): MockCall[] {
  return restCallsOf(state, 'compliance_documents').filter((call) => call.method === 'PATCH');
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
 * The order that the LAST read of the documents asked for.
 *
 * @param state the state of the fake
 * @returns the value of the parameter 'order' - '' when the read asked for none
 */
function theOrderAskedOfTheRead(state: MockState): string {
  const reads = theReadsOfTheDocuments(state);
  const last = reads[reads.length - 1];
  const query = new URLSearchParams(last?.path ?? '');

  return query.get('order') ?? '';
}

/**
 * The types of the rows in the order that the read of the screen asked for.
 *
 * @param state the state of the fake
 * @param rows  the rows of the documents
 * @returns the types, in the order of the read
 */
function theTypesInTheOrderOfTheRead(
  state: MockState,
  rows: readonly MockComplianceDocument[],
): string[] {
  const keys = theOrderAskedOfTheRead(state)
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '');

  const sorted = rows.slice().sort((left, right) => {
    for (const key of keys) {
      const [column, direction] = key.split('.');
      const first = String((left as unknown as Record<string, unknown>)[column] ?? '');
      const second = String((right as unknown as Record<string, unknown>)[column] ?? '');
      const result = first.localeCompare(second);

      if (result !== 0) return direction === 'desc' ? -result : result;
    }

    return 0;
  });

  return sorted.map((row) => row.document_type);
}

/**
 * The writes that touched the workflow - a table of the workflow or a column
 * of the workflow.
 *
 * @param state the state of the fake
 * @returns one word per write
 */
function theWritesOfTheWorkflow(state: MockState): string[] {
  return callsOf(state)
    .filter((call) => call.kind === 'rest')
    .filter((call) => call.method === 'POST' || call.method === 'PATCH')
    .filter(
      (call) =>
        WORKFLOW_TABLES.includes(call.target) ||
        Object.keys(theRowOfTheBody(call)).some((key) => WORKFLOW_COLUMNS.includes(key)),
    )
    .map((call) => `${call.method} ${call.target}`);
}

/**
 * The row of a document in the state of the fake.
 *
 * @param state the state of the fake
 * @param id    the id of the document
 * @returns the row
 */
function theRowOfTheState(state: MockState, id: string): MockComplianceDocument {
  const row = state.complianceDocuments.find((candidate) => candidate.id === id);

  expect(row, `there is no row of the document ${id} in the fake`).toBeDefined();

  return row as MockComplianceDocument;
}

/**
 * The bytes of an object of the fake, as the hexadecimal text of them.
 *
 * @param state      the state of the fake
 * @param objectName the path of the object in the bucket
 * @returns the text of the bytes - '' when the object is not there
 */
function theHexOfTheObject(state: MockState, objectName: string): string {
  const object = state.storageObjects.find(
    (candidate) => candidate.bucket === BUCKET && candidate.name === objectName,
  );

  if (!object) return '';

  return Buffer.from(object.bytes).toString('hex');
}

/**
 * Marks the node of a form, so that the test can tell the form that was open
 * BEFORE a user changed from a form that the app opened after it.
 *
 * @param form the form of the document
 */
async function markTheForm(form: Locator): Promise<void> {
  await form.evaluate((node) => {
    node.setAttribute('data-ui6-stale', 'marked');
  });
}

/**
 * The form that was open before the user changed - the marked node.
 *
 * @param page the page of the browser
 * @returns the form - a locator that matches nothing when the app threw it away
 */
function theStaleForm(page: Page): Locator {
  return page.locator('form[data-form="compliance-create"][data-ui6-stale="marked"]');
}

/**
 * Submits the form that was open before the user changed, when the app kept
 * it on the screen.
 *
 *   The interface may throw a stale form away - the guard of E12 has to hold
 *   in both cases: a stale form that is still there may send nothing at all.
 *
 * @param page the page of the browser
 */
async function submitTheStaleForm(page: Page): Promise<void> {
  const stale = theStaleForm(page);

  if ((await stale.count()) === 1) {
    await stale.evaluate((element) => {
      (element as HTMLFormElement).requestSubmit();
    });
  }
}

/**
 * The number of files that the input of a form holds.
 *
 * @param form the form of the document
 * @returns the number of files
 */
async function theNumberOfFilesOf(form: Locator): Promise<number> {
  return form.locator('input[type="file"]').evaluate((element) => {
    return (element as HTMLInputElement).files?.length ?? 0;
  });
}

/**
 * A call of the database that the interface does NOT make - the direct call of
 * a test, with the session of the reader.
 *
 * @param page   the page of the browser
 * @param method the method of the call
 * @param query  the query of the call - '' when there is none
 * @param body   the body of the call
 * @returns the status of the answer
 */
async function callTheDatabase(
  page: Page,
  method: string,
  query: string,
  body: unknown,
): Promise<number> {
  return page.evaluate(
    async ({ origin, method, query, body }) => {
      const key = Object.keys(window.localStorage).find(
        (name) => name.startsWith('sb-') && name.endsWith('-auth-token'),
      );

      if (!key) return 0;

      const stored = window.localStorage.getItem(key);

      if (!stored) return 0;

      const session = JSON.parse(stored) as { access_token?: string };

      if (!session.access_token) return 0;

      const answer = await fetch(`${origin}/rest/v1/compliance_documents${query}`, {
        method,
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        body: JSON.stringify(body),
      });

      return answer.status;
    },
    { origin: SUPABASE_ORIGIN, method, query, body },
  );
}

/**
 * The count of the elements of the page whose HTML carries the token of a
 * signed URL.
 *
 *   THE ADDRESS IS NEVER PRINTED
 *     Only the NUMBER comes back: a test never writes a signed URL into a
 *     message of an assertion.
 *
 * @param page the page of the browser
 * @returns the number of the elements
 */
async function theElementsThatCarryAToken(page: Page): Promise<number> {
  return page.evaluate(() => {
    const all = Array.from(document.querySelectorAll('*'));

    // ONLY THE ATTRIBUTES OF THE ELEMENT ITSELF - the HTML of an ancestor
    // carries the href of the link of its child.
    return all.filter((element) =>
      Array.from(element.attributes).some((attribute) => attribute.value.includes('token=')),
    ).length;
  });
}

/**
 * Whether the TEXT of the screen carries the token of a signed URL.
 *
 * @param page the page of the browser
 * @returns true when the token is written as text
 */
async function theTextCarriesAToken(page: Page): Promise<boolean> {
  return page.evaluate(() => document.body.innerText.includes('token='));
}

/**
 * Whether the storage of the browser carries the token of a signed URL.
 *
 * @param page the page of the browser
 * @returns true when a token is in the local or in the session storage
 */
async function theStorageCarriesAToken(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const stores = [window.localStorage, window.sessionStorage];

    for (const store of stores) {
      for (let index = 0; index < store.length; index += 1) {
        const name = store.key(index) ?? '';

        if (name.includes('token=')) return true;
        if ((store.getItem(name) ?? '').includes('token=')) return true;
      }
    }

    return false;
  });
}

/**
 * The association of a test - the option of the pick-list and the two columns
 * of the row that it means.
 */
interface TheAssociation {
  /** The mark of the association - it names the files of the test. */
  mark: string;
  /** The option of the pick-list of the form. */
  label: string;
  /** The id of the truck - null when the document is not of a truck. */
  vehicleId: string | null;
  /** The id of the driver - null when the document is not of a driver. */
  driverId: string | null;
}

/** The registration of the truck of the fixtures - the option of the pick-list. */
const REGISTRATION = TRUCK_UI6_ONE.registration ?? '';

/** The full name of the driver of the fixtures - the option of the pick-list. */
const FULL_NAME = DRIVER_UI6_ONE.full_name ?? '';

/** The three associations of a document of a transporter. */
const ASSOCIATIONS: readonly TheAssociation[] = [
  { mark: 'transporter', label: 'Transporter', vehicleId: null, driverId: null },
  {
    mark: 'truck',
    label: REGISTRATION,
    vehicleId: TRUCK_UI6_ONE.id,
    driverId: null,
  },
  {
    mark: 'driver',
    label: FULL_NAME,
    vehicleId: null,
    driverId: DRIVER_UI6_ONE.id,
  },
];

/** The three rows of the fixtures of this file. */
const THE_ROWS_OF_UI6: readonly MockComplianceDocument[] = [
  DOCUMENT_UI6_ONE,
  DOCUMENT_UI6_TWO,
  DOCUMENT_UI6_THREE,
];

/** The types of the three rows of the fixtures. */
const THE_TYPES_OF_UI6 = THE_ROWS_OF_UI6.map((row) => row.document_type);

// ---------------------------------------------------------------------------
// THE DOCUMENTS OF THE ROLES
// ---------------------------------------------------------------------------

test.describe('the compliance documents of the roles', () => {
  for (const role of READ_ROLES) {
    test(`${role} reads the section of the documents of the transporter`, async ({
      context,
      page,
    }) => {
      const state = withUi6Rows(freshState());

      state.role = role;

      await installMock(context, state);
      await signIn(page);
      await openTheSection(page);

      // THE SECTION - the heading and the rows of the three documents.
      await expect(page.getByRole('heading', { name: SECTION, level: 2 })).toBeVisible();

      for (const row of THE_ROWS_OF_UI6) {
        await expect(theRowOfTheDocument(page, row.original_filename ?? '')).toBeVisible();
      }

      // THE READ IS SCOPED TO THIS TRANSPORTER - no row of another transporter
      // is asked for.
      await expect
        .poll(() =>
          theReadsOfTheDocuments(state).some((call) =>
            call.path.includes(`transporter_id=eq.${TRANSPORTER_UI6_ONE.id}`),
          ),
        )
        .toBe(true);

      // THE STATE OF THE FILE - the object that is there, the object that is
      // not there.
      await expect(theRowOfTheDocument(page, PDF_OF_UI6.name)).toContainText(FILE_AVAILABLE);
      await expect(theRowOfTheDocument(page, PNG_OF_UI6.name)).toContainText(FILE_AVAILABLE);
      await expect(theRowOfTheDocument(page, 'e2e-ui6-truck-licence.pdf')).toContainText(
        UPLOAD_NEEDED,
      );

      // THE OPEN OF A FILE THAT IS THERE - every role that reads may open it.
      await expect(
        theRowOfTheDocument(page, PDF_OF_UI6.name).getByRole('button', { name: /^open$/i }),
      ).toBeVisible();

      // A READER SENDS NO WRITE.
      expect(theInsertsOfTheDocuments(state)).toEqual([]);
      expect(theUpdatesOfTheDocuments(state)).toEqual([]);
      expect(storageUploadCallsOf(state)).toEqual([]);
    });
  }

  for (const role of WRITE_ROLES) {
    test(`${role} sees the controls of a write of the documents`, async ({ context, page }) => {
      const state = withUi6Rows(freshState());

      state.role = role;

      await installMock(context, state);
      await signIn(page);
      await openTheSection(page);

      await expect(page.getByRole('button', { name: /^add document$/i })).toBeVisible();

      // EVERY ROW MAY BE EDITED AND REPLACED.
      for (const row of THE_ROWS_OF_UI6) {
        const onScreen = theRowOfTheDocument(page, row.original_filename ?? '');

        await expect(onScreen.getByRole('button', { name: /^edit metadata$/i })).toBeVisible();
        await expect(onScreen.getByRole('button', { name: /^replace document$/i })).toBeVisible();
      }

      // THE ROW WITHOUT AN OBJECT - the retry of the upload.
      await expect(
        theRowOfTheDocument(page, 'e2e-ui6-truck-licence.pdf').getByRole('button', {
          name: /^retry upload$/i,
        }),
      ).toBeVisible();

      // THE ROW WITH AN OBJECT - no retry.
      await expect(
        theRowOfTheDocument(page, PDF_OF_UI6.name).getByRole('button', { name: /^retry upload$/i }),
      ).toHaveCount(0);
    });
  }

  for (const role of ONLY_READ_ROLES) {
    test(`${role} sees NO control of a write and sends NO write`, async ({ context, page }) => {
      const state = withUi6Rows(freshState());

      state.role = role;

      await installMock(context, state);
      await signIn(page);
      await openTheSection(page);

      // THE ROWS ARE READ - and nothing that writes is on the screen.
      await expect(theRowOfTheDocument(page, PDF_OF_UI6.name)).toBeVisible();

      await expect(page.getByRole('button', { name: /^add document$/i })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^edit metadata$/i })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^replace document$/i })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^retry upload$/i })).toHaveCount(0);
      await expect(page.locator('form[data-form^="compliance-"]')).toHaveCount(0);

      // THE BUTTONS ARE NOT THE GUARD - nothing was sent.
      expect(theInsertsOfTheDocuments(state)).toEqual([]);
      expect(theUpdatesOfTheDocuments(state)).toEqual([]);
      expect(storageUploadCallsOf(state)).toEqual([]);
      expect(theWritesOfTheWorkflow(state)).toEqual([]);
    });
  }
});

// ---------------------------------------------------------------------------
// THE ROLES THAT GET NO INTERFACE
// ---------------------------------------------------------------------------

test.describe('the roles that get no interface', () => {
  for (const role of ['hermes', 'customer', 'transporter']) {
    test(`${role} gets no section, no read of the documents and no call of Storage`, async ({
      context,
      page,
    }) => {
      // THE CONTROL - the section of the documents exists for an office role.
      //   Without it the "nothing" below would be the nothing of an interface
      //   that is not there yet, and this test would prove nothing at all.
      const control = await context.browser()!.newContext({
        baseURL: test.info().project.use.baseURL,
      });

      try {
        const controlState = withUi6Rows(freshState());

        controlState.role = 'administration';

        await installMock(control, controlState);

        const controlPage = await control.newPage();

        await signIn(controlPage);
        await openTheSection(controlPage);
      } finally {
        await control.close();
      }

      // THE ROLE THAT GETS NO INTERFACE.
      const state = withUi6Rows(freshState());

      state.role = role;

      await installMock(context, state);
      await signIn(page);

      await expect(page).toHaveURL(/\/no-access$/);

      // THE TRANSPORTER IS ASKED FOR BY HAND - the reader of this role never
      // reaches the detail.
      await page.goto(`/transporters/${TRANSPORTER_UI6_ONE.id}`);
      await expect(page).toHaveURL(/\/no-access$/);

      // THE BARRIER OF THE NOTHING - a request that is on its way has the time
      // to arrive before the log of the fake is read.
      await page.waitForTimeout(500);

      expect(restCallsOf(state, 'compliance_documents')).toEqual([]);
      expect(storageCallsOf(state)).toEqual([]);
      await expect(page.getByRole('heading', { name: SECTION, level: 2 })).toHaveCount(0);
      await expect(page.locator('form[data-form^="compliance-"]')).toHaveCount(0);
    });
  }
});

// ---------------------------------------------------------------------------
// THE READS OF THE SECTION
// ---------------------------------------------------------------------------

test.describe('the documents of the detail of a transporter', () => {
  test('orders the rows by the newest created_at and then by the id', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    // THE READ ASKS FOR THE TOTAL ORDER - the newest first and the id
    // ascending after it, so that two rows of one moment never move.
    const order = theOrderAskedOfTheRead(state);

    expect(order, 'the read of the documents asked for no order').not.toBe('');
    expect(order).toContain('created_at.desc');
    expect(order).toContain('id.asc');
    expect(order.indexOf('created_at.desc')).toBeLessThan(order.indexOf('id.asc'));

    // THE SCREEN SHOWS THE ROWS IN THE ORDER THAT THE READ ASKED FOR - the
    // app does not sort them again.
    expect(await theTypesOfTheRows(page, THE_TYPES_OF_UI6)).toEqual(
      theTypesInTheOrderOfTheRead(state, THE_ROWS_OF_UI6),
    );

    // THE NEWEST FIRST - whatever the direction of the id is: the two rows of
    // 2026-12-03 come before the row of 2026-12-01.
    const types = await theTypesOfTheRows(page, THE_TYPES_OF_UI6);

    expect(types).toHaveLength(3);
    expect(types.indexOf(DOCUMENT_UI6_THREE.document_type)).toBe(2);
    expect(types.slice(0, 2).sort()).toEqual(
      [DOCUMENT_UI6_ONE.document_type, DOCUMENT_UI6_TWO.document_type].sort(),
    );
  });

  test('shows the association, the literal day, the dash of a NULL and the literal filename', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    // THE ASSOCIATION - the transporter, the registration of the truck and the
    // full name of the driver.
    expect(REGISTRATION, 'the truck of the fixtures has no registration').not.toBe('');
    expect(FULL_NAME, 'the driver of the fixtures has no name').not.toBe('');

    const ofTransporter = theRowOfTheDocument(page, PDF_OF_UI6.name);
    const ofTruck = theRowOfTheDocument(page, 'e2e-ui6-truck-licence.pdf');
    const ofDriver = theRowOfTheDocument(page, PNG_OF_UI6.name);

    await expect(ofTransporter).toContainText('Transporter');
    await expect(ofTruck).toContainText(REGISTRATION);
    await expect(ofDriver).toContainText(FULL_NAME);

    // THE DAY AS IT IS STORED - the browser of this test is in
    // America/Los_Angeles: a day that went through the clock of the browser
    // would be 2026-12-31 here.
    await expect(ofTransporter).toContainText('2027-01-01');
    await expect(ofTransporter).not.toContainText('2026-12-31');
    await expect(ofDriver).toContainText('2026-12-31');

    // THE DAY THAT IS NOT THERE - the dash of src/format.ts is the ONLY node
    // of the row whose text is exactly the dash (the filename of the row is a
    // longer text and can not be mistaken for it), and no word of a missing
    // value is anywhere in the row.
    await expect(ofTruck.getByText('-', { exact: true })).toHaveCount(1);
    await expect(ofTruck).not.toContainText('null');
    await expect(ofTruck).not.toContainText('Invalid Date');
    await expect(ofTruck).not.toContainText('undefined');
    await expect(ofTruck).not.toContainText('NaN');

    // THE FILENAME - a text node and nothing else.
    await expect(ofTransporter.getByText(PDF_OF_UI6.name, { exact: true })).toBeVisible();
    await expect(ofDriver.getByText(PNG_OF_UI6.name, { exact: true })).toBeVisible();
  });

  test('shows the stamps and the read-only details of a row', async ({ context, page }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    const onScreen = theRowOfTheDocument(page, PDF_OF_UI6.name);

    // THE READ-ONLY DETAILS - the id of the row, the bucket and the path of the
    // object.
    await expect(onScreen).toContainText(DOCUMENT_UI6_ONE.id);
    await expect(onScreen).toContainText(BUCKET);
    await expect(onScreen).toContainText(DOCUMENT_UI6_ONE.object_name);

    // THE MOMENT OF THE STAMP - the day of the stamp is on the screen (the
    // exact shape of the moment is the shape of src/format.ts and is not fixed
    // by E1-E11).
    await expect(onScreen).toContainText('2026-12-03');
  });

  test('asks for the folder of the transporter and shows the objects that are there', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    await expect.poll(() => storageListCallsOf(state).length).toBeGreaterThan(0);

    // THE LIST IS THE FOLDER OF THIS TRANSPORTER - the prefix is the folder of
    // the documents and it asks for a page of it.
    const lists = storageListCallsOf(state);
    const last = lists[lists.length - 1];

    expect(last.path).toBe(`${BUCKET}/transporters/${TRANSPORTER_UI6_ONE.id}/compliance`);
    expect((last.body as { limit?: unknown }).limit).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// THE ADD OF A DOCUMENT - THE ROW FIRST AND THE OBJECT AFTER IT
// ---------------------------------------------------------------------------

test.describe('the add of a document', () => {
  for (const role of WRITE_ROLES) {
    for (const association of ASSOCIATIONS) {
      test(`${role} adds a PDF and a PNG of the ${association.label} - the row comes before the object`, async ({
        context,
        page,
      }) => {
        const state = withUi6Rows(freshState());

        state.role = role;

        await installMock(context, state);
        await signIn(page);
        await openTheSection(page);

        const wanted: { documentType: string; expiry: string; file: TheFile }[] = [
          {
            documentType: `E2E UI6 ${association.mark} PDF`,
            expiry: '2027-06-01',
            file: aPdfOfTheTest(`add-${association.mark}`),
          },
          {
            documentType: `E2E UI6 ${association.mark} PNG`,
            expiry: '',
            file: aPngOfTheTest(`add-${association.mark}`),
          },
        ];

        for (const document of wanted) {
          await addADocument(page, {
            documentType: document.documentType,
            association: association.label,
            expiry: document.expiry,
            file: document.file,
          });
        }

        // THE BARRIER - both uploads are in the log.
        await expect.poll(() => storageUploadCallsOf(state).length).toBe(2);

        for (const document of wanted) {
          const insert = theInsertsOfTheDocuments(state).find(
            (call) => theRowOfTheBody(call).document_type === document.documentType,
          );

          expect(insert, `there is no insert of ${document.documentType}`).toBeDefined();

          const body = theRowOfTheBody(insert as MockCall);
          const id = String(body.id);
          const objectName = String(body.object_name);

          // THE NINE KEYS OF THE BODY - and no stamp of the server, no status,
          // no approval and no payment.
          expect(Object.keys(body).sort()).toEqual(NINE_KEYS_OF_A_ROW);

          // THE ID IS A UUID OF THE CLIENT AND THE PATH IS THE PATH OF THE ID.
          expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
          expect(objectName).toBe(`transporters/${TRANSPORTER_UI6_ONE.id}/compliance/${id}`);
          expect(body.transporter_id).toBe(TRANSPORTER_UI6_ONE.id);
          expect(body.vehicle_id).toBe(association.vehicleId);
          expect(body.driver_id).toBe(association.driverId);
          expect(body.bucket_id).toBe(BUCKET);
          expect(body.original_filename).toBe(document.file.name);
          expect(body.expiry_date).toBe(document.expiry === '' ? null : document.expiry);

          // THE UPLOAD - the path of the object, the type of the part, no
          // overwrite and the bytes of the file.
          const upload = storageUploadCallsOf(state).find(
            (call) => call.path === `${BUCKET}/${objectName}`,
          );

          expect(upload, `there is no upload of ${document.documentType}`).toBeDefined();
          expect((upload as MockCall).contentType).toBe(document.file.mimeType);
          expect((upload as MockCall).upsert).toBe('false');
          expect((upload as MockCall).bytes).toBe(document.file.bytes.length);
          expect((upload as MockCall).filename).toBe(document.file.name);
          expect((upload as MockCall).overwrote).toBe(false);

          // THE ORDER - the row was written BEFORE the object was uploaded.
          expect((insert as MockCall).seq).toBeLessThan((upload as MockCall).seq);

          const words = orderOf(state);

          expect(words.indexOf('POST rest compliance_documents')).toBeGreaterThanOrEqual(0);
          expect(words.indexOf(`POST storage upload ${BUCKET}/${objectName}`)).toBeGreaterThan(
            words.indexOf('POST rest compliance_documents'),
          );

          // THE BYTES OF THE OBJECT - the bytes of the file of the test.
          expect(theHexOfTheObject(state, objectName)).toBe(document.file.bytes.toString('hex'));

          // THE STAMPS ARE THE STAMPS OF THE SERVER.
          const row = theRowOfTheState(state, id);

          expect(row.uploaded_by).toBe(USER_ID);
          expect(row.created_by).toBe(USER_ID);
          expect(row.uploaded_at).not.toBe('');
          expect(row.created_at).not.toBe('');
        }

        // THE FRESH READ AFTER THE ADD - the app read the rows again after the
        // last upload.
        const lastUpload = storageUploadCallsOf(state).slice(-1)[0];
        const readsAfter = theReadsOfTheDocuments(state).filter(
          (call) => call.seq > lastUpload.seq,
        );

        expect(readsAfter.length, 'the app did not read the documents again').toBeGreaterThan(0);

        // THE ROWS ARE THERE AFTER A RELOAD OF THE PAGE.
        await page.reload();

        await expect(page.getByRole('heading', { name: SECTION, level: 2 })).toBeVisible();

        for (const document of wanted) {
          const onScreen = theRowOfTheDocument(page, document.file.name);

          await expect(onScreen).toBeVisible();
          await expect(onScreen).toContainText(document.documentType);
          await expect(onScreen).toContainText(association.label);
          await expect(onScreen).toContainText(FILE_AVAILABLE);

          if (document.expiry !== '') await expect(onScreen).toContainText(document.expiry);
        }
      });
    }
  }
});

// ---------------------------------------------------------------------------
// THE PAGINATION OF THE FOLDER OF THE DOCUMENTS
// ---------------------------------------------------------------------------

test.describe('the pagination of the folder of a document', () => {
  test('reads a SECOND page of the folder and every row of the folder ends "File available"', async ({
    context,
    page,
  }) => {
    const state = withManyDocumentsOfUi6(withUi6Rows(freshState()));

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    // THE BARRIER - the app asked for a second page of the folder.
    await expect
      .poll(() =>
        storageListCallsOf(state).some((call) => {
          const body = call.body as { offset?: unknown } | null;

          return typeof body?.offset === 'number' && body.offset > 0;
        }),
      )
      .toBe(true);

    // THE SECOND PAGE - the same folder and an offset that is not the first
    // page.
    const lists = storageListCallsOf(state);
    const second = lists.find((call) => {
      const body = call.body as { offset?: unknown } | null;

      return typeof body?.offset === 'number' && body.offset > 0;
    }) as MockCall;

    expect(second.path).toBe(`${BUCKET}/transporters/${TRANSPORTER_UI6_ONE.id}/compliance`);
    expect((second.body as { prefix?: unknown }).prefix).toBe(
      `transporters/${TRANSPORTER_UI6_ONE.id}/compliance`,
    );

    // EVERY ROW OF THE FOLDER IS ON THE SCREEN AND ITS OBJECT IS THERE - the
    // rows of the pages that were not read would say that the upload is
    // needed.
    const rows = page.getByRole('row').filter({ hasText: THE_TYPE_OF_THE_PAGES });

    await expect(rows).toHaveCount(MANY_DOCUMENTS_OF_UI6);
    await expect(rows.filter({ hasText: FILE_AVAILABLE })).toHaveCount(MANY_DOCUMENTS_OF_UI6);
    await expect(rows.filter({ hasText: UPLOAD_NEEDED })).toHaveCount(0);
    await expect(rows.filter({ hasText: STATE_UNKNOWN })).toHaveCount(0);
  });
});

// ---------------------------------------------------------------------------
// THE DOUBLE SUBMIT AND THE CONTENTION OF THE FORMS OF A DOCUMENT
// ---------------------------------------------------------------------------

test.describe('the double submit and the contention of the forms', () => {
  test('sends ONE row and ONE upload when the reader submits the add form twice', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);

    await expect(form).toBeVisible();

    await fillTheDocument(form, 'E2E UI6 Twice', 'Transporter', '2027-06-01');
    await chooseTheFile(form, aPdfOfTheTest('twice'));

    // THE UPLOAD IS HELD - the row is answered and the object is on its way,
    // so the form is still on the screen when the reader submits it again.
    const release = holdStorage(state, 'upload');

    await form.getByRole('button', { name: /^save$/i }).click();

    // THE BARRIER - the row and the object of the FIRST submit are in the log.
    await expect.poll(() => theInsertsOfTheDocuments(state).length).toBe(1);
    await expect.poll(() => storageUploadCallsOf(state).length).toBe(1);

    // THE READER SUBMITS THE FORM AGAIN.
    await form.evaluate((element) => {
      (element as HTMLFormElement).requestSubmit();
    });

    await page.waitForTimeout(500);

    // THE SECOND SUBMIT SENT NOTHING AT ALL.
    expect(theInsertsOfTheDocuments(state)).toHaveLength(1);
    expect(storageUploadCallsOf(state)).toHaveLength(1);

    release();

    // THE SEQUENCE OF THE FIRST SUBMIT ENDS - and it is still ONE sequence.
    await expect(form).toHaveCount(0);

    await waitForTheQuiet(page, () => callsOf(state).length, async () => {
      await page.waitForTimeout(300);
    });

    expect(theInsertsOfTheDocuments(state)).toHaveLength(1);
    expect(storageUploadCallsOf(state)).toHaveLength(1);
    expect(theUpdatesOfTheDocuments(state)).toEqual([]);
  });

  test('a second form sends NOTHING while the write of the first form is on its way', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const add = theFormOfTheAdd(page);

    await expect(add).toBeVisible();

    await fillTheDocument(add, 'E2E UI6 Contention', 'Transporter', '2027-06-01');
    await chooseTheFile(add, aPdfOfTheTest('contention'));

    // THE UPLOAD IS HELD - the write of the add is on its way and it owns the
    // screen.
    const release = holdStorage(state, 'upload');

    await add.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => theInsertsOfTheDocuments(state).length).toBe(1);
    await expect.poll(() => storageUploadCallsOf(state).length).toBe(1);

    // THE SECOND FORM - the reader asks for the edit of the metadata of another
    // document while the first write is on its way.  The interface may refuse
    // to open it at all (that is the guard of UI-5) or it may keep it and
    // refuse its write; in both cases it may send nothing.
    await theRowOfTheDocument(page, PNG_OF_UI6.name)
      .getByRole('button', { name: /^edit metadata$/i })
      .click();

    const edit = theFormOfTheEdit(page, DOCUMENT_UI6_THREE.id);
    const opened = (await edit.count()) === 1;

    if (opened) {
      await edit.locator('[name="document_type"]').fill('E2E UI6 Contention Edit');

      await edit.evaluate((element) => {
        (element as HTMLFormElement).requestSubmit();
      });
    }

    await page.waitForTimeout(500);

    // ONLY ONE SEQUENCE WENT OUT - the row and the object of the add.
    expect(theInsertsOfTheDocuments(state)).toHaveLength(1);
    expect(storageUploadCallsOf(state)).toHaveLength(1);
    expect(theUpdatesOfTheDocuments(state)).toEqual([]);

    release();

    // THE SEQUENCE OF THE ADD ENDS - and the second form wrote nothing.
    await expect(add).toHaveCount(0);

    await waitForTheQuiet(page, () => callsOf(state).length, async () => {
      await page.waitForTimeout(300);
    });

    expect(theInsertsOfTheDocuments(state)).toHaveLength(1);
    expect(storageUploadCallsOf(state)).toHaveLength(1);
    expect(theUpdatesOfTheDocuments(state)).toEqual([]);

    // THE ROW OF THE OTHER DOCUMENT DID NOT MOVE.
    expect(theRowOfTheState(state, DOCUMENT_UI6_THREE.id)).toEqual(DOCUMENT_UI6_THREE);
  });
});

// ---------------------------------------------------------------------------
// THE REFUSALS OF THE ROW - NO OBJECT IS UPLOADED FOR A ROW THAT IS NOT THERE
// ---------------------------------------------------------------------------

test.describe('the refusals of the row of a document', () => {
  test('the refusal of the database shows its words and uploads NOTHING', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';
    state.compliancePostRefusal = {
      status: 403,
      body: { code: '42501', message: ROW_REFUSAL, details: null, hint: null },
    };

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    const before = state.storageObjects.length;

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);

    await expect(form).toBeVisible();

    await fillTheDocument(form, 'E2E UI6 Refused', 'Transporter', '2027-06-01');
    await chooseTheFile(form, PDF_OF_UI6);
    await form.getByRole('button', { name: /^save$/i }).click();

    // THE BARRIER - the refusal is on the screen and the form is still the
    // form of the reader.
    await expect(page.getByRole('alert').filter({ hasText: ROW_REFUSAL })).toHaveCount(1);
    await expect(form).toBeVisible();

    // NO OBJECT WAS UPLOADED.
    expect(storageUploadCallsOf(state)).toEqual([]);
    expect(state.storageObjects.length).toBe(before);
  });

  test('the answer of no row shows "No change was saved." and uploads NOTHING', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';
    state.compliancePostNoRow = true;

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    const before = state.storageObjects.length;
    const rowsBefore = state.complianceDocuments.length;

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);

    await expect(form).toBeVisible();

    await fillTheDocument(form, 'E2E UI6 No Row', 'Transporter', '2027-06-01');
    await chooseTheFile(form, PDF_OF_UI6);
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: NO_CHANGE })).toHaveCount(1);
    await expect(form).toBeVisible();

    // THE ROW WAS NOT WRITTEN AND NO OBJECT WAS UPLOADED.
    expect(state.complianceDocuments.length).toBe(rowsBefore);
    expect(storageUploadCallsOf(state)).toEqual([]);
    expect(state.storageObjects.length).toBe(before);
  });

  test('the malformed answer of the row shows "No change was saved." and uploads NOTHING', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';
    state.compliancePostMalformedRow = true;

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    const before = state.storageObjects.length;

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);

    await expect(form).toBeVisible();

    await fillTheDocument(form, 'E2E UI6 Malformed', 'Transporter', '2027-06-01');
    await chooseTheFile(form, PDF_OF_UI6);
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: NO_CHANGE })).toHaveCount(1);
    await expect(form).toBeVisible();

    // THE REPRESENTATION THAT CAME BACK IS NOT THE ROW OF THE REQUEST - the
    // interface may not upload for it.
    expect(storageUploadCallsOf(state)).toEqual([]);
    expect(state.storageObjects.length).toBe(before);
  });
});

// ---------------------------------------------------------------------------
// THE UPLOAD THAT FAILED
// ---------------------------------------------------------------------------

test.describe('the upload of a document that failed', () => {
  test('shows the words of Storage, keeps the row and says "Upload needed" after a reload', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';
    state.storageFailures.upload = {
      status: 500,
      body: {
        statusCode: '500',
        error: 'InternalError',
        message: STORAGE_UPLOAD_ERROR,
      },
    };

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    const rowsBefore = state.complianceDocuments.length;
    const file = aPdfOfTheTest('upload-failed');

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);

    await expect(form).toBeVisible();

    await fillTheDocument(form, 'E2E UI6 Upload Failed', 'Transporter', '2027-06-01');
    await chooseTheFile(form, file);
    await form.getByRole('button', { name: /^save$/i }).click();

    // THE BARRIER - the words of Storage are on the screen.
    await expect(page.getByRole('alert').filter({ hasText: STORAGE_UPLOAD_ERROR })).toHaveCount(1);

    // THE ROW IS THERE - the row came before the object.
    expect(state.complianceDocuments.length).toBe(rowsBefore + 1);

    // NO AUTOMATIC RETRY - one upload and no more.
    await waitForTheQuiet(page, () => callsOf(state).length, async () => {
      await page.waitForTimeout(300);
    });

    expect(storageUploadCallsOf(state)).toHaveLength(1);

    // AFTER A RELOAD THE ROW SAYS THAT THE UPLOAD IS NEEDED.
    await page.reload();

    const onScreen = theRowOfTheDocument(page, file.name);

    await expect(onScreen).toBeVisible();
    await expect(onScreen).toContainText(UPLOAD_NEEDED);
    await expect(onScreen).not.toContainText(FILE_AVAILABLE);
    await expect(onScreen.getByRole('button', { name: /^retry upload$/i })).toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// THE RETRY OF THE UPLOAD
// ---------------------------------------------------------------------------

test.describe('the retry of the upload of a document', () => {
  test('lists the folder FIRST and sends NO second upload when the object is already there', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    const pending = theRowOfTheDocument(page, 'e2e-ui6-truck-licence.pdf');

    await expect(pending).toContainText(UPLOAD_NEEDED);

    // THE OBJECT ARRIVES BEHIND THE BACK OF THE SCREEN - the reader still sees
    // the row without an object.
    state.storageObjects = [
      ...state.storageObjects,
      anObjectOf(DOCUMENT_UI6_TWO, PDF_OF_UI6.bytes, PDF_OF_UI6.mimeType),
    ];

    const listsBefore = storageListCallsOf(state).length;

    await pending.getByRole('button', { name: /^retry upload$/i }).click();

    const form = theFormOfTheRetry(page, DOCUMENT_UI6_TWO.id);

    await expect(form).toBeVisible();

    await chooseTheFile(form, PDF_OF_UI6);
    await form.getByRole('button', { name: /^retry upload$/i }).click();

    // THE BARRIER - the folder was listed again.
    await expect.poll(() => storageListCallsOf(state).length).toBeGreaterThan(listsBefore);

    // THE OBJECT IS THERE - no second upload was sent and the row is resolved.
    await expect(pending).toContainText(FILE_AVAILABLE);

    await waitForTheQuiet(page, () => callsOf(state).length, async () => {
      await page.waitForTimeout(300);
    });

    expect(storageUploadCallsOf(state)).toEqual([]);
    expect(theInsertsOfTheDocuments(state)).toEqual([]);
  });

  test('uploads to the SAME path with x-upsert false when the object is missing', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    const pending = theRowOfTheDocument(page, 'e2e-ui6-truck-licence.pdf');

    await expect(pending).toContainText(UPLOAD_NEEDED);

    const listsBefore = storageListCallsOf(state).length;

    await pending.getByRole('button', { name: /^retry upload$/i }).click();

    const form = theFormOfTheRetry(page, DOCUMENT_UI6_TWO.id);

    await expect(form).toBeVisible();

    await chooseTheFile(form, PDF_OF_UI6);
    await form.getByRole('button', { name: /^retry upload$/i }).click();

    // THE BARRIER - the upload is in the log.
    await expect.poll(() => storageUploadCallsOf(state).length).toBe(1);

    const upload = storageUploadCallsOf(state)[0];

    // THE SAME PATH, THE SAME TYPE, NO OVERWRITE.
    expect(upload.path).toBe(`${BUCKET}/${DOCUMENT_UI6_TWO.object_name}`);
    expect(upload.upsert).toBe('false');
    expect(upload.contentType).toBe(PDF_OF_UI6.mimeType);
    expect(upload.bytes).toBe(PDF_OF_UI6.bytes.length);
    expect(upload.overwrote).toBe(false);

    // THE LIST CAME FIRST - the folder was read before the upload was sent.
    const listsAfter = storageListCallsOf(state).filter((call) => call.seq > listsBefore);

    expect(listsAfter.length, 'the retry did not list the folder').toBeGreaterThan(0);
    expect(listsAfter[0].seq).toBeLessThan(upload.seq);

    // NO NEW ROW - the retry writes no row.
    expect(theInsertsOfTheDocuments(state)).toEqual([]);

    // THE ROW IS RESOLVED.
    await expect(pending).toContainText(FILE_AVAILABLE);
    expect(theHexOfTheObject(state, DOCUMENT_UI6_TWO.object_name)).toBe(
      PDF_OF_UI6.bytes.toString('hex'),
    );
  });

  test('a conflict of the path reads the folder again and NEVER overwrites the object', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    const pending = theRowOfTheDocument(page, 'e2e-ui6-truck-licence.pdf');

    await expect(pending).toContainText(UPLOAD_NEEDED);

    await pending.getByRole('button', { name: /^retry upload$/i }).click();

    const form = theFormOfTheRetry(page, DOCUMENT_UI6_TWO.id);

    await expect(form).toBeVisible();

    await chooseTheFile(form, PDF_OF_UI6);

    // THE UPLOAD IS HELD - the object of the path arrives while the upload is
    // on its way, so the upload is a duplicate.
    const release = holdStorage(state, 'upload');

    await form.getByRole('button', { name: /^retry upload$/i }).click();

    await expect.poll(() => storageUploadCallsOf(state).length).toBe(1);

    const other = Buffer.from('%PDF-1.4\n% the object that was there first\n%%EOF\n', 'utf8');

    state.storageObjects = [
      ...state.storageObjects,
      anObjectOf(DOCUMENT_UI6_TWO, other, PDF_OF_UI6.mimeType),
    ];

    const listsBefore = storageListCallsOf(state).length;

    release();

    // THE BARRIER - the words of the conflict are on the screen.
    await expect(page.getByRole('alert').filter({ hasText: STORAGE_DUPLICATE })).toHaveCount(1);

    // THE FOLDER IS READ AGAIN - and no second upload is sent.
    await expect.poll(() => storageListCallsOf(state).length).toBeGreaterThan(listsBefore);

    await waitForTheQuiet(page, () => callsOf(state).length, async () => {
      await page.waitForTimeout(300);
    });

    expect(storageUploadCallsOf(state)).toHaveLength(1);
    expect(storageUploadCallsOf(state)[0].overwrote).toBe(false);

    // THE OBJECT WAS NEVER OVERWRITTEN - the bytes are the bytes of the object
    // that was there first.
    expect(theHexOfTheObject(state, DOCUMENT_UI6_TWO.object_name)).toBe(other.toString('hex'));

    // THE CONFIRMED OBJECT RESOLVES THE ROW.
    await expect(pending).toContainText(FILE_AVAILABLE);
  });
});

// ---------------------------------------------------------------------------
// THE LIST THAT FAILED
// ---------------------------------------------------------------------------

test.describe('the list of the folder that failed', () => {
  test('says "File state unknown" with the words of Storage and offers NO Open and NO Retry', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';
    state.storageFailures.list = {
      status: 500,
      body: { statusCode: '500', error: 'InternalError', message: STORAGE_LIST_ERROR },
    };

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    // THE WORDS OF STORAGE ARE ON THE SCREEN.
    await expect(page.getByRole('alert').filter({ hasText: STORAGE_LIST_ERROR })).toHaveCount(1);

    // EVERY ROW SAYS THAT THE STATE OF ITS FILE IS NOT KNOWN.
    for (const row of THE_ROWS_OF_UI6) {
      const onScreen = theRowOfTheDocument(page, row.original_filename ?? '');

      await expect(onScreen).toBeVisible();
      await expect(onScreen).toContainText(STATE_UNKNOWN);
      await expect(onScreen).not.toContainText(FILE_AVAILABLE);
      await expect(onScreen).not.toContainText(UPLOAD_NEEDED);

      // NO CONTROL THAT WOULD ACT ON A STATE THAT IS NOT KNOWN.
      await expect(onScreen.getByRole('button', { name: /^open$/i })).toHaveCount(0);
      await expect(onScreen.getByRole('button', { name: /^retry upload$/i })).toHaveCount(0);
      await expect(onScreen.getByRole('link')).toHaveCount(0);
    }

    // NOTHING WAS SIGNED AND NOTHING WAS UPLOADED.
    expect(storageSignCallsOf(state)).toEqual([]);
    expect(storageUploadCallsOf(state)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// THE OPEN OF A FILE
// ---------------------------------------------------------------------------

test.describe('the open of the file of a document', () => {
  test('signs for 60 seconds and shows a safe link - no frame, no public URL, no window.open', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    // THE SPY - the test counts the calls of window.open and the words of the
    // console; a signed URL is never written into a message of an assertion.
    await page.evaluate(() => {
      const win = window as unknown as { __opened?: number; open?: unknown };

      win.__opened = 0;
      win.open = () => {
        win.__opened = (win.__opened ?? 0) + 1;

        return null;
      };
    });

    const messages: string[] = [];

    page.on('console', (message) => {
      messages.push(message.text());
    });

    const onScreen = theRowOfTheDocument(page, PDF_OF_UI6.name);

    await onScreen.getByRole('button', { name: /^open$/i }).click();

    // THE BARRIER - the sign is in the log.
    await expect.poll(() => storageSignCallsOf(state).length).toBe(1);

    const sign = storageSignCallsOf(state)[0];

    expect(sign.path).toBe(`${BUCKET}/${DOCUMENT_UI6_ONE.object_name}`);
    expect((sign.body as { expiresIn?: unknown }).expiresIn).toBe(60);

    // THE LINK - one normal anchor for a separate activation.
    const link = onScreen.getByRole('link');

    await expect(link).toHaveCount(1);
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', /noopener/);
    await expect(link).toHaveAttribute('rel', /noreferrer/);

    // THE ADDRESS - https, the origin of the project and the path of THIS
    // object.  Only the parts that are not the token are compared.
    const href = (await link.getAttribute('href')) ?? '';

    let protocol = '';
    let origin = '';
    let pathname = '';

    try {
      const address = new URL(href);

      protocol = address.protocol;
      origin = address.origin;
      pathname = address.pathname;
    } catch {
      // the href is not an address at all - the assertions below say so
    }

    expect(href.includes('token='), 'the link carries no signed token').toBe(true);
    expect(protocol).toBe('https:');
    expect(origin).toBe(SUPABASE_ORIGIN);
    expect(pathname).toBe(`/storage/v1/object/sign/${BUCKET}/${DOCUMENT_UI6_ONE.object_name}`);

    // NO FRAME, NO EMBED, NO INLINE VIEWER - neither in the row of the
    // document nor anywhere on the screen.
    await expect(onScreen.locator('iframe, object, embed, video, img')).toHaveCount(0);
    await expect(page.locator('iframe, object, embed')).toHaveCount(0);

    // NO PUBLIC URL - neither on the screen nor in the log.
    const publicOnScreen = await page.evaluate(() =>
      document.documentElement.outerHTML.includes('/object/public/'),
    );

    expect(publicOnScreen).toBe(false);
    expect(orderOf(state).some((word) => word.includes('public'))).toBe(false);

    // NO WINDOW.OPEN.
    const opened = await page.evaluate(
      () => (window as unknown as { __opened?: number }).__opened ?? -1,
    );

    expect(opened).toBe(0);

    // THE ADDRESS IS NOT WRITTEN INTO THE DOM BEYOND THE LINK, NOT INTO THE
    // STORAGE OF THE BROWSER AND NOT INTO THE CONSOLE.
    expect(await theElementsThatCarryAToken(page)).toBe(1);
    expect(await theTextCarriesAToken(page)).toBe(false);
    expect(await theStorageCarriesAToken(page)).toBe(false);
    expect(messages.some((text) => text.includes('token='))).toBe(false);
  });

  test('the link of an open does NOT survive a paint of the section and a second Open mints a NEW address', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    const onScreen = theRowOfTheDocument(page, PDF_OF_UI6.name);

    await onScreen.getByRole('button', { name: /^open$/i }).click();

    // THE BARRIER - the first sign is in the log and the link is on the screen.
    await expect.poll(() => storageSignCallsOf(state).length).toBe(1);
    await expect(onScreen.getByRole('link')).toHaveCount(1);

    const firstHref = (await onScreen.getByRole('link').getAttribute('href')) ?? '';

    expect(firstHref.includes('token=')).toBe(true);

    // THE SECTION IS PAINTED AGAIN - the address lived in the memory of the
    // screen that is gone.
    await switchTab(page);

    await expect(onScreen).toBeVisible();
    await expect(onScreen.getByRole('link')).toHaveCount(0);
    expect(await theElementsThatCarryAToken(page)).toBe(0);

    // THE SECOND OPEN - Storage mints a NEW address for 60 seconds.
    await onScreen.getByRole('button', { name: /^open$/i }).click();

    await expect.poll(() => storageSignCallsOf(state).length).toBe(2);
    await expect(onScreen.getByRole('link')).toHaveCount(1);

    for (const sign of storageSignCallsOf(state)) {
      expect((sign.body as { expiresIn?: unknown }).expiresIn).toBe(60);
      expect(sign.path).toBe(`${BUCKET}/${DOCUMENT_UI6_ONE.object_name}`);
    }

    // TWO TOKENS WERE MINTED - the second address is not the first one.
    expect(state.signedTokens).toHaveLength(2);

    const secondHref = (await onScreen.getByRole('link').getAttribute('href')) ?? '';

    expect(secondHref.includes('token=')).toBe(true);
    expect(secondHref === firstHref, 'the second open reused the first address').toBe(false);

    // NO STALE ADDRESS IS LEFT IN THE DOM - only the link of the second open
    // carries a token.
    expect(await theElementsThatCarryAToken(page)).toBe(1);
    expect(await theTextCarriesAToken(page)).toBe(false);
    expect(await theStorageCarriesAToken(page)).toBe(false);
  });

  test('the refusal of the sign shows the words of Storage and NO link and NO public URL', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';
    state.storageFailures.sign = {
      status: 500,
      body: { statusCode: '500', error: 'InternalError', message: STORAGE_SIGN_ERROR },
    };

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    const onScreen = theRowOfTheDocument(page, PDF_OF_UI6.name);

    await onScreen.getByRole('button', { name: /^open$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: STORAGE_SIGN_ERROR })).toHaveCount(1);

    await expect(onScreen.getByRole('link')).toHaveCount(0);
    await expect(page.locator('iframe, object, embed')).toHaveCount(0);

    const publicOnScreen = await page.evaluate(() =>
      document.documentElement.outerHTML.includes('/object/public/'),
    );

    expect(publicOnScreen).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// THE EDIT OF THE METADATA
// ---------------------------------------------------------------------------

test.describe('the edit of the metadata of a document', () => {
  test('sends ONLY the fields that the reader touched and moves no stamp and no object', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    const onScreen = theRowOfTheDocument(page, PDF_OF_UI6.name);

    await onScreen.getByRole('button', { name: /^edit metadata$/i }).click();

    const form = theFormOfTheEdit(page, DOCUMENT_UI6_ONE.id);

    await expect(form).toBeVisible();

    await form.locator('[name="document_type"]').fill('E2E UI6 Roadworthy certificate B');
    await form.getByRole('button', { name: /^save$/i }).click();

    // THE BARRIER - the update is in the log and the form is gone.
    await expect.poll(() => theUpdatesOfTheDocuments(state).length).toBe(1);
    await expect(form).toHaveCount(0);

    const update = theUpdatesOfTheDocuments(state)[0];
    const body = theRowOfTheBody(update);

    expect(Object.keys(body)).toEqual(['document_type']);
    expect(body.document_type).toBe('E2E UI6 Roadworthy certificate B');
    expect(update.path).toContain(`id=eq.${DOCUMENT_UI6_ONE.id}`);

    // THE ROW MOVED AND NOTHING ELSE DID.
    const row = theRowOfTheState(state, DOCUMENT_UI6_ONE.id);

    expect(row.document_type).toBe('E2E UI6 Roadworthy certificate B');
    expect(row.expiry_date).toBe(DOCUMENT_UI6_ONE.expiry_date);
    expect(row.original_filename).toBe(DOCUMENT_UI6_ONE.original_filename);
    expect(row.uploaded_by).toBe(DOCUMENT_UI6_ONE.uploaded_by);
    expect(row.uploaded_at).toBe(DOCUMENT_UI6_ONE.uploaded_at);
    expect(row.created_by).toBe(DOCUMENT_UI6_ONE.created_by);
    expect(row.created_at).toBe(DOCUMENT_UI6_ONE.created_at);
    expect(row.object_name).toBe(DOCUMENT_UI6_ONE.object_name);

    // NO OBJECT WAS TOUCHED AND NO ROW WAS MADE.
    expect(storageUploadCallsOf(state)).toEqual([]);
    expect(theInsertsOfTheDocuments(state)).toEqual([]);
  });

  test('sends NOTHING when the reader touches nothing and says "No change was saved."', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    const onScreen = theRowOfTheDocument(page, PDF_OF_UI6.name);

    await onScreen.getByRole('button', { name: /^edit metadata$/i }).click();

    const form = theFormOfTheEdit(page, DOCUMENT_UI6_ONE.id);

    await expect(form).toBeVisible();

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: NO_CHANGE })).toHaveCount(1);

    // NOTHING WAS SENT.
    await waitForTheQuiet(page, () => callsOf(state).length, async () => {
      await page.waitForTimeout(300);
    });

    expect(theUpdatesOfTheDocuments(state)).toEqual([]);
    expect(storageUploadCallsOf(state)).toEqual([]);
  });

  test('the answer of no row shows "No change was saved." and the row did not move', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';
    state.compliancePatchNoRow = true;

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    const onScreen = theRowOfTheDocument(page, PDF_OF_UI6.name);

    await onScreen.getByRole('button', { name: /^edit metadata$/i }).click();

    const form = theFormOfTheEdit(page, DOCUMENT_UI6_ONE.id);

    await expect(form).toBeVisible();

    await form.locator('[name="document_type"]').fill('E2E UI6 Never Written');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: NO_CHANGE })).toHaveCount(1);

    // THE UPDATE WAS SENT AND THE ROW IS EXACTLY THE ROW OF BEFORE.
    expect(theUpdatesOfTheDocuments(state)).toHaveLength(1);
    expect(theRowOfTheState(state, DOCUMENT_UI6_ONE.id)).toEqual(DOCUMENT_UI6_ONE);
  });

  test('the interface never sends an ownership column and the database refuses one that moves the object', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    // THE EDIT OF THE INTERFACE - only the three fields of the metadata.
    const onScreen = theRowOfTheDocument(page, PDF_OF_UI6.name);

    await onScreen.getByRole('button', { name: /^edit metadata$/i }).click();

    const form = theFormOfTheEdit(page, DOCUMENT_UI6_ONE.id);

    await expect(form).toBeVisible();

    await form.locator('[name="expiry_date"]').fill('2028-02-02');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => theUpdatesOfTheDocuments(state).length).toBe(1);

    const keys = Object.keys(theRowOfTheBody(theUpdatesOfTheDocuments(state)[0]));

    for (const column of ['object_name', 'transporter_id', 'vehicle_id', 'driver_id', 'bucket_id']) {
      expect(keys, `the edit sent the column ${column}`).not.toContain(column);
    }

    const before = { ...theRowOfTheState(state, DOCUMENT_UI6_ONE.id) };

    // THE DIRECT CALL THAT MOVES THE OBJECT - the database refuses it and the
    // row stays exactly as it was.
    const status = await callTheDatabase(page, 'PATCH', `?id=eq.${DOCUMENT_UI6_ONE.id}`, {
      object_name: `transporters/${TRANSPORTER_UI6_ONE.id}/compliance/00000000-0000-4000-8000-0000000000ff`,
    });

    expect(status, 'the direct update that moves the object was not refused').toBeGreaterThanOrEqual(
      400,
    );

    // THE CALL REACHED THE FAKE - it is in the log.
    await expect
      .poll(() =>
        theUpdatesOfTheDocuments(state).some((call) =>
          theRowOfTheBody(call).object_name !== undefined,
        ),
      )
      .toBe(true);

    expect(theRowOfTheState(state, DOCUMENT_UI6_ONE.id)).toEqual(before);
  });
});

// ---------------------------------------------------------------------------
// THE REPLACE OF A DOCUMENT
// ---------------------------------------------------------------------------

test.describe('the replace of a document', () => {
  test('makes a NEW row and a NEW object and leaves the old row and the old object alone', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    const rowsBefore = state.complianceDocuments.length;
    const oldHex = theHexOfTheObject(state, DOCUMENT_UI6_ONE.object_name);

    expect(oldHex).toBe(PDF_OF_UI6.bytes.toString('hex'));

    const old = theRowOfTheDocument(page, PDF_OF_UI6.name);

    await old.getByRole('button', { name: /^replace document$/i }).click();

    const form = theFormOfTheReplace(page, DOCUMENT_UI6_ONE.id);

    await expect(form).toBeVisible();

    await fillTheDocument(form, 'E2E UI6 Roadworthy certificate Replaced', 'Transporter', '');
    await chooseTheFile(form, PDF_OF_UI6_TWO);
    await form.getByRole('button', { name: /^save$/i }).click();

    // THE BARRIER - the new row and the new object are there.
    await expect.poll(() => storageUploadCallsOf(state).length).toBe(1);
    await expect.poll(() => theInsertsOfTheDocuments(state).length).toBe(1);

    const body = theRowOfTheBody(theInsertsOfTheDocuments(state)[0]);
    const newId = String(body.id);
    const newObjectName = String(body.object_name);

    // A NEW ROW AND A NEW OBJECT - the id is a fresh one.
    expect(newId).not.toBe(DOCUMENT_UI6_ONE.id);
    expect(state.complianceDocuments.length).toBe(rowsBefore + 1);
    expect(newObjectName).toBe(`transporters/${TRANSPORTER_UI6_ONE.id}/compliance/${newId}`);
    expect(theHexOfTheObject(state, newObjectName)).toBe(PDF_OF_UI6_TWO.bytes.toString('hex'));

    // THE OLD ROW IS STILL THERE - the same id, the same path and the same
    // bytes.
    const oldRow = theRowOfTheState(state, DOCUMENT_UI6_ONE.id);

    expect(oldRow).toEqual(DOCUMENT_UI6_ONE);
    expect(theHexOfTheObject(state, DOCUMENT_UI6_ONE.object_name)).toBe(oldHex);

    // AND THE SCREEN SHOWS BOTH.
    await expect(theRowOfTheDocument(page, PDF_OF_UI6.name)).toBeVisible();
    await expect(theRowOfTheDocument(page, PDF_OF_UI6.name)).toContainText(FILE_AVAILABLE);
    await expect(theRowOfTheDocument(page, PDF_OF_UI6_TWO.name)).toBeVisible();
    await expect(theRowOfTheDocument(page, PDF_OF_UI6_TWO.name)).toContainText(FILE_AVAILABLE);
  });
});

// ---------------------------------------------------------------------------
// THE DRAFTS AND THE FILE OF THE READER
// ---------------------------------------------------------------------------

test.describe('the draft and the chosen file of a document', () => {
  test('keeps the draft and the chosen file when the page is painted again', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);

    await expect(form).toBeVisible();

    await fillTheDocument(form, 'E2E UI6 Draft Kept', 'Transporter', '2027-06-01');
    await chooseTheFile(form, PDF_OF_UI6);

    // THE SAME READER AND THE SAME PAGE - the tab goes away and comes back.
    await switchTab(page);

    await expect(form).toHaveCount(1);
    await expect(form.locator('[name="document_type"]')).toHaveValue('E2E UI6 Draft Kept');
    await expect(form).toContainText(PDF_OF_UI6.name);

    // THE FILE IS STILL IN MEMORY - the save after the paint uploads the bytes
    // of the file that was chosen before it.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => storageUploadCallsOf(state).length).toBe(1);

    const upload = storageUploadCallsOf(state)[0];

    expect(upload.bytes).toBe(PDF_OF_UI6.bytes.length);
    expect(upload.filename).toBe(PDF_OF_UI6.name);
    expect(theHexOfTheObject(state, upload.path.slice(`${BUCKET}/`.length))).toBe(
      PDF_OF_UI6.bytes.toString('hex'),
    );
  });

  test('throws the draft and the file away when the reader cancels', async ({ context, page }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);

    await expect(form).toBeVisible();

    await fillTheDocument(form, 'E2E UI6 Draft Cancelled', 'Transporter', '2027-06-01');
    await chooseTheFile(form, PDF_OF_UI6);
    await form.getByRole('button', { name: /^cancel$/i }).click();

    await expect(form).toHaveCount(0);

    // NOTHING WAS SENT.
    expect(theInsertsOfTheDocuments(state)).toEqual([]);
    expect(storageUploadCallsOf(state)).toEqual([]);

    // THE NEXT FORM IS EMPTY - no draft and no file.
    await page.getByRole('button', { name: /^add document$/i }).click();

    const next = theFormOfTheAdd(page);

    await expect(next).toBeVisible();
    await expect(next.locator('[name="document_type"]')).toHaveValue('');
    await expect(next).not.toContainText(PDF_OF_UI6.name);
    expect(await theNumberOfFilesOf(next)).toBe(0);
  });

  test('throws the file away after the document was saved', async ({ context, page }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    await addADocument(page, {
      documentType: 'E2E UI6 Saved Then Opened Again',
      association: 'Transporter',
      expiry: '2027-06-01',
      file: aPdfOfTheTest('saved-again'),
    });

    await expect.poll(() => storageUploadCallsOf(state).length).toBe(1);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const next = theFormOfTheAdd(page);

    await expect(next).toBeVisible();
    await expect(next.locator('[name="document_type"]')).toHaveValue('');
    await expect(next).not.toContainText('e2e-ui6-saved-again.pdf');
    expect(await theNumberOfFilesOf(next)).toBe(0);
  });

  test('throws the draft and the file away when the reader goes to another screen', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);

    await expect(form).toBeVisible();

    await fillTheDocument(form, 'E2E UI6 Draft Of Another Screen', 'Transporter', '2027-06-01');
    await chooseTheFile(form, PDF_OF_UI6);

    await page.getByRole('link', { name: 'Loads' }).click();

    await expect(page).toHaveURL(/\/loads$/);

    await openTheSection(page);

    await expect(page.locator('form[data-form="compliance-create"]')).toHaveCount(0);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const next = theFormOfTheAdd(page);

    await expect(next).toBeVisible();
    await expect(next.locator('[name="document_type"]')).toHaveValue('');
    await expect(next).not.toContainText(PDF_OF_UI6.name);
    expect(await theNumberOfFilesOf(next)).toBe(0);
  });

  test('throws the draft and the file away when another user signs in', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await listenForSessions(page);

    await openTheSection(page);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);

    await expect(form).toBeVisible();

    await fillTheDocument(form, 'E2E UI6 Draft Of Another User', 'Transporter', '2027-06-01');
    await chooseTheFile(form, PDF_OF_UI6);

    // ANOTHER USER - the session of a browser belongs to its tabs.
    await otherTabSignsIn(context, page, USER_ID_TWO, USER_EMAIL_TWO);
    await waitForTheSessionOf(page, USER_ID_TWO);

    await expect(page.locator('form[data-form="compliance-create"]')).toHaveCount(0);

    // NOTHING WAS SENT.
    expect(theInsertsOfTheDocuments(state)).toEqual([]);
    expect(storageUploadCallsOf(state)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// THE LATE ANSWERS
// ---------------------------------------------------------------------------

test.describe('the answers that come late', () => {
  test('paints NOTHING when the answer of the sign comes after the reader left and came back', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    const onScreen = theRowOfTheDocument(page, PDF_OF_UI6.name);

    // THE SIGN IS HELD - the reader leaves before the answer comes.
    const release = holdStorage(state, 'sign');

    await onScreen.getByRole('button', { name: /^open$/i }).click();

    await expect.poll(() => storageSignCallsOf(state).length).toBe(1);

    // THE ROUTE CHANGES - the reader goes to the loads and comes back to the
    // transporter.
    await page.getByRole('link', { name: 'Loads' }).click();
    await expect(page).toHaveURL(/\/loads$/);

    await openTheSection(page);

    release();

    await waitForTheQuiet(page, () => callsOf(state).length, async () => {
      await page.waitForTimeout(300);
    });

    // THE ANSWER OF THE SCREEN THAT WAS LEFT PAINTS NOTHING ON THE NEW SCREEN.
    const row = theRowOfTheDocument(page, PDF_OF_UI6.name);

    await expect(row).toBeVisible();
    await expect(row.getByRole('link')).toHaveCount(0);
    expect(await theAlerts(page)).toEqual([]);
  });

  test('paints NOTHING when the answer of the rows comes after the reader left', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    // THE READ OF THE DOCUMENTS IS HELD - the reader leaves before the answer
    // comes.
    const release = holdTable(state, 'compliance_documents');

    await openTransporter(page, TRANSPORTER_UI6_ONE);

    // THE BARRIER - the held read really is on its way to the fake.
    await expect.poll(() => theReadsOfTheDocuments(state).length).toBeGreaterThan(0);

    await page.getByRole('link', { name: 'Loads' }).click();
    await expect(page).toHaveURL(/\/loads$/);

    release();

    await waitForTheQuiet(page, () => callsOf(state).length, async () => {
      await page.waitForTimeout(300);
    });

    // THE ANSWER OF THE SCREEN THAT WAS LEFT PAINTS NOTHING ON THE LOADS.
    await expect(theRowOfTheDocument(page, PDF_OF_UI6.name)).toHaveCount(0);
    expect(await theAlerts(page)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// THE REFUSALS OF THE FORM OF A DOCUMENT - THE WORDS OF E8
// ---------------------------------------------------------------------------

test.describe('the refusals of the form of a document', () => {
  test('refuses a file that is neither a PDF nor a PNG', async ({ context, page }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);

    await expect(form).toBeVisible();

    await fillTheDocument(form, 'E2E UI6 Wrong Type', 'Transporter', '2027-06-01');
    await chooseTheFile(form, TEXT_OF_UI6);
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: FILE_TYPE_REFUSAL })).toHaveCount(1);
    await expect(form).toBeVisible();

    expect(theInsertsOfTheDocuments(state)).toEqual([]);
    expect(storageUploadCallsOf(state)).toEqual([]);
  });

  test('refuses a file without a byte', async ({ context, page }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);

    await expect(form).toBeVisible();

    await fillTheDocument(form, 'E2E UI6 Empty File', 'Transporter', '2027-06-01');
    await chooseTheFile(form, EMPTY_OF_UI6);
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: FILE_EMPTY_REFUSAL })).toHaveCount(1);
    await expect(form).toBeVisible();

    expect(theInsertsOfTheDocuments(state)).toEqual([]);
    expect(storageUploadCallsOf(state)).toEqual([]);
  });

  test('refuses a file of 5 MiB and one byte', async ({ context, page }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);

    await expect(form).toBeVisible();

    await fillTheDocument(form, 'E2E UI6 Too Big', 'Transporter', '2027-06-01');
    await chooseTheFile(form, TOO_BIG_OF_UI6);
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: FILE_SIZE_REFUSAL })).toHaveCount(1);
    await expect(form).toBeVisible();

    expect(theInsertsOfTheDocuments(state)).toEqual([]);
    expect(storageUploadCallsOf(state)).toEqual([]);
  });

  test('refuses a document type that is blank', async ({ context, page }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);

    await expect(form).toBeVisible();

    await form.locator('[name="document_type"]').fill('   ');
    await chooseTheFile(form, PDF_OF_UI6);
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: DOCUMENT_TYPE_REFUSAL })).toHaveCount(
      1,
    );
    await expect(form).toBeVisible();

    expect(theInsertsOfTheDocuments(state)).toEqual([]);
    expect(storageUploadCallsOf(state)).toEqual([]);
  });

  test('refuses a day that was typed in half in the REPLACE form', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    // THE FORM OF THE REPLACE - the third form of a document.  The day of the
    // CREATE is U6-PARTIAL-DATE and the day of the EDIT of the metadata is
    // U6-PARTIAL-DATE as well, and this test proves that the THIRD form
    // refuses a day that is partial in the very same words.
    const row = theRowOfTheDocument(page, PDF_OF_UI6.name);

    await row.getByRole('button', { name: /^replace document$/i }).click();

    const form = theFormOfTheReplace(page, DOCUMENT_UI6_ONE.id);

    await expect(form).toBeVisible();

    await form.locator('[name="document_type"]').fill('E2E UI6 Half A Day');
    await chooseTheFile(form, PDF_OF_UI6);

    // THE CONTRACT OF THE DAY IS THE ONE OF THE BROWSER - a day that is typed
    // in HALF is the BAD INPUT of the date control and ONLY the keyboard
    // makes the control say so: a day that is written into the control
    // (fill()) is never the bad input of the control, and a control that was
    // cleared on purpose is the very same empty control with NO bad input at
    // all.  A day that was written in half is therefore a day that the
    // browser has already thrown away.
    await partialDay(page, form.locator('input[name="expiry_date"]'), '2028-02-02');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: EXPIRY_REFUSAL })).toHaveCount(1);
    await expect(form).toBeVisible();

    expect(theInsertsOfTheDocuments(state)).toEqual([]);
    expect(storageUploadCallsOf(state)).toEqual([]);
  });

  test('shows a filename that carries markup as TEXT and never as HTML', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    await addADocument(page, {
      documentType: 'E2E UI6 Markup Filename',
      association: 'Transporter',
      expiry: '',
      file: MARKUP_NAME_OF_UI6,
    });

    await expect.poll(() => storageUploadCallsOf(state).length).toBe(1);

    const onScreen = theRowOfTheDocument(page, MARKUP_NAME_OF_UI6.name);

    await expect(onScreen).toBeVisible();
    await expect(onScreen.getByText(MARKUP_NAME_OF_UI6.name, { exact: true })).toBeVisible();

    // NOTHING WAS INTERPRETED AS AN ELEMENT.
    await expect(page.locator('img[src="x"]')).toHaveCount(0);

    const injected = await page.evaluate(
      () => (window as unknown as { __xss?: number }).__xss ?? 0,
    );

    expect(injected).toBe(0);

    // AND THE NAME WAS STORED LITERALLY.
    const body = theRowOfTheBody(theInsertsOfTheDocuments(state)[0]);

    expect(body.original_filename).toBe(MARKUP_NAME_OF_UI6.name);
  });
});

// ---------------------------------------------------------------------------
// THE GUARD OF THE WORKFLOW - AN UPLOAD NEVER APPROVES AND NEVER CONFIRMS
// ---------------------------------------------------------------------------

test.describe('the guard of the workflow', () => {
  test('an add, an edit, a replace and a retry write NO workflow column and NO workflow table', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    const transporterBefore = { ...TRANSPORTER_UI6_ONE };
    const fileOfTheAdd = aPdfOfTheTest('workflow-add');
    const fileOfTheReplace = aPdfOfTheTest('workflow-replace');

    // THE ADD.
    await addADocument(page, {
      documentType: 'E2E UI6 Workflow Add',
      association: 'Transporter',
      expiry: '2027-06-01',
      file: fileOfTheAdd,
    });

    await expect.poll(() => storageUploadCallsOf(state).length).toBe(1);

    const addedId = String(theRowOfTheBody(theInsertsOfTheDocuments(state)[0]).id);

    // THE EDIT.
    const added = theRowOfTheDocument(page, fileOfTheAdd.name);

    await added.getByRole('button', { name: /^edit metadata$/i }).click();

    const edit = theFormOfTheEdit(page, addedId);

    await expect(edit).toBeVisible();
    await edit.locator('[name="document_type"]').fill('E2E UI6 Workflow Edit');
    await edit.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => theUpdatesOfTheDocuments(state).length).toBe(1);

    // THE REPLACE.
    const replaced = theRowOfTheDocument(page, fileOfTheAdd.name);

    await replaced.getByRole('button', { name: /^replace document$/i }).click();

    const replace = theFormOfTheReplace(page, addedId);

    await expect(replace).toBeVisible();
    await fillTheDocument(replace, 'E2E UI6 Workflow Replace', 'Transporter', '');
    await chooseTheFile(replace, fileOfTheReplace);
    await replace.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => storageUploadCallsOf(state).length).toBe(2);

    // THE RETRY - of the row of the fixture that has no object.
    const pending = theRowOfTheDocument(page, 'e2e-ui6-truck-licence.pdf');

    await pending.getByRole('button', { name: /^retry upload$/i }).click();

    const retry = theFormOfTheRetry(page, DOCUMENT_UI6_TWO.id);

    await expect(retry).toBeVisible();
    await chooseTheFile(retry, PDF_OF_UI6);
    await retry.getByRole('button', { name: /^retry upload$/i }).click();

    await expect.poll(() => storageUploadCallsOf(state).length).toBe(3);

    // NOTHING OF THE WORKFLOW WAS WRITTEN.
    expect(theWritesOfTheWorkflow(state)).toEqual([]);

    const transporterAfter = state.transporters.find(
      (candidate) => candidate.id === TRANSPORTER_UI6_ONE.id,
    );

    expect(transporterAfter).toEqual(transporterBefore);
  });
});

// ---------------------------------------------------------------------------
// DECISION E12 - THE TOKEN OF AN OPEN FORM GUARDS EVERY PHASE OF A WRITE
// ---------------------------------------------------------------------------

test.describe('the token of an open form (E12)', () => {
  test('the same user signs in again and the stale form writes NOTHING', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await listenForSessions(page);

    await openTheSection(page);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);

    await expect(form).toBeVisible();

    await fillTheDocument(form, 'E2E UI6 Stale Same User', 'Transporter', '2027-06-01');
    await chooseTheFile(form, PDF_OF_UI6);
    await markTheForm(form);

    // THE SAME USER SIGNS IN AGAIN - a new session of the same reader.
    await otherTabSignsIn(context, page, USER_ID, USER_EMAIL);
    await waitForTheSessionOf(page, USER_ID);

    // THE STALE FORM IS SUBMITTED - it may send nothing at all.
    await submitTheStaleForm(page);

    await waitForTheQuiet(page, () => callsOf(state).length, async () => {
      await page.waitForTimeout(500);
    });

    expect(theInsertsOfTheDocuments(state)).toEqual([]);
    expect(theUpdatesOfTheDocuments(state)).toEqual([]);
    expect(storageUploadCallsOf(state)).toEqual([]);
  });

  test('another user signs in and the stale form writes NOTHING under the new user', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await listenForSessions(page);

    await openTheSection(page);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);

    await expect(form).toBeVisible();

    await fillTheDocument(form, 'E2E UI6 Stale Other User', 'Transporter', '2027-06-01');
    await chooseTheFile(form, PDF_OF_UI6);
    await markTheForm(form);

    // ANOTHER USER.
    await otherTabSignsIn(context, page, USER_ID_TWO, USER_EMAIL_TWO);
    await waitForTheSessionOf(page, USER_ID_TWO);

    await submitTheStaleForm(page);

    await waitForTheQuiet(page, () => callsOf(state).length, async () => {
      await page.waitForTimeout(500);
    });

    expect(theInsertsOfTheDocuments(state)).toEqual([]);
    expect(theUpdatesOfTheDocuments(state)).toEqual([]);
    expect(storageUploadCallsOf(state)).toEqual([]);
  });

  test('a user change that lands while the row is on its way sends NO upload under the new user', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await listenForSessions(page);

    await openTheSection(page);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);

    await expect(form).toBeVisible();

    await fillTheDocument(form, 'E2E UI6 Row On Its Way', 'Transporter', '2027-06-01');
    await chooseTheFile(form, PDF_OF_UI6);

    // THE ROW IS HELD - the answer of the row has not come yet.
    const release = holdWrites(state);

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => theInsertsOfTheDocuments(state).length).toBe(1);

    // THE USER CHANGES BETWEEN THE ROW AND THE OBJECT.
    await otherTabSignsIn(context, page, USER_ID_TWO, USER_EMAIL_TWO);
    await waitForTheSessionOf(page, USER_ID_TWO);

    release();

    await waitForTheQuiet(page, () => callsOf(state).length, async () => {
      await page.waitForTimeout(500);
    });

    // THE ROW WAS SENT UNDER THE FIRST USER - AND NO OBJECT WAS UPLOADED.
    expect(theInsertsOfTheDocuments(state)).toHaveLength(1);
    expect(storageUploadCallsOf(state)).toEqual([]);
    expect(theUpdatesOfTheDocuments(state)).toEqual([]);
  });

  test('a user change that lands while the upload is on its way sends no second upload and no retry', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await listenForSessions(page);

    await openTheSection(page);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);

    await expect(form).toBeVisible();

    await fillTheDocument(form, 'E2E UI6 Upload On Its Way', 'Transporter', '2027-06-01');
    await chooseTheFile(form, PDF_OF_UI6);

    // THE UPLOAD IS HELD - the row is answered and the object is on its way.
    const release = holdStorage(state, 'upload');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => storageUploadCallsOf(state).length).toBe(1);

    const uploadsBefore = storageUploadCallsOf(state).length;
    const insertsBefore = theInsertsOfTheDocuments(state).length;

    // THE USER CHANGES WHILE THE OBJECT IS ON ITS WAY.
    await otherTabSignsIn(context, page, USER_ID_TWO, USER_EMAIL_TWO);
    await waitForTheSessionOf(page, USER_ID_TWO);

    release();

    await waitForTheQuiet(page, () => callsOf(state).length, async () => {
      await page.waitForTimeout(500);
    });

    // THE WORK THAT WAS SENT IS NOT RETRIED AND NOTHING NEW IS SENT.
    expect(storageUploadCallsOf(state)).toHaveLength(uploadsBefore);
    expect(theInsertsOfTheDocuments(state)).toHaveLength(insertsBefore);
    expect(theUpdatesOfTheDocuments(state)).toEqual([]);

    // AND THE ANSWER THAT CAME LATE PAINTS NOTHING.
    expect(await theAlerts(page)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// U6-DATE-CONTROL AND U6-PARTIAL-DATE: THE DAY OF THE EXPIRY IS THE DAY OF
// THE BROWSER.
//
// WHAT IS PROVED HERE
//   * the expiry of a document is the DATE CONTROL OF THE BROWSER -
//     input[type=date] - in the CREATE of the form and in the EDIT of the
//     metadata;
//   * a day that the reader typed IN HALF - a day that the control of the
//     browser calls the bad input - is refused in front of the reader with the
//     exact words 'Enter the date in full, or clear the field.' and NOTHING
//     goes out: no POST of a row, no PATCH of a row and no upload of an
//     object.
//
// WHY IT IS RED ON THE BASE
//   The control of the base is a TEXT control and the base asks the question
//   of the day with the badInput of the control HARDCODED to false: a text
//   control can never carry the bad input, and a day that was typed in half
//   is a day that the base refuses with the very same words - so the refusal
//   alone proves nothing: the CONTROL has to be the day of the browser and
//   the app has to ASK the browser about its bad input.
// ---------------------------------------------------------------------------

/**
 * Makes the day of a control a day that is PARTIAL - the way a READER makes it.
 *
 * THE MEASURED WORD OF CHROMIUM
 *   A day that is WRITTEN into the control (fill()) is never the bad input of
 *   the control - and a control that was CLEARED ON PURPOSE with the KEYBOARD
 *   of the reader is the very same empty control with NO bad input at all.
 *   Only the keyboard makes the control say that it has the bad input - and
 *   the bad input is the only thing that tells a PARTIAL day from a day that
 *   the reader cleared on purpose.
 *
 * @param page    the page of the browser
 * @param control the control of the day
 * @param day     the day that the reader types first
 */
async function partialDay(page: Page, control: Locator, day: string): Promise<void> {
  // THE CONTROL IS THE DAY OF THE BROWSER - and NOT a text.
  await expect(
    control,
    'the control of the day is NOT the date control of the browser',
  ).toHaveAttribute('type', 'date');

  // A DAY THAT IS A DAY ...
  await control.fill(day);

  // ... AND THEN ONE PART OF IT IS BACKSPACED AWAY WITH THE KEYBOARD.
  await control.click();
  await page.keyboard.press('Backspace');

  // THE CONTROL SAYS THAT IT HAS THE BAD INPUT ...
  await expect
    .poll(() => control.evaluate((node) => (node as HTMLInputElement).validity.badInput))
    .toBe(true);

  // ... AND ITS VALUE IS ''.
  await expect(control).toHaveValue('');
}

/**
 * Types ONE segment of a day into an EMPTY control of the browser - the way a
 * READER makes it.
 *
 * THE MEASURED WORD OF CHROMIUM
 *   A day that is typed into an EMPTY control of the browser fires NO input
 *   event at all: the value of the control stays '' and the control ALONE says
 *   that it has the bad input.  An interface that listens for the input events
 *   never hears of the day that was typed in half.
 *
 *   THIS IS NOT THE WORD OF THE partialDay
 *     The partialDay starts with a WHOLE day that was written into the
 *     control and it takes one segment of it away with the keyboard: the
 *     writing of the whole day fired an input event and the flag of the bad
 *     input was heard.  Here the control is EMPTY and the only thing that
 *     happens is the ONE digit of the day.
 *
 * THE SEGMENT OF THE DAY
 *   The control of the browser has the segments of the locale of the browser:
 *   in en-US the order is the month, the day and the year.  The focus of an
 *   empty control is the MONTH and ArrowRight moves it to the DAY.
 *
 * @param page         the page of the browser
 * @param control      the control of the day
 * @param clearedFirst whether the control was cleared before the digit
 */
async function partialDayFromEmpty(
  page: Page,
  control: Locator,
  clearedFirst: boolean,
): Promise<void> {
  // THE CONTROL IS THE DAY OF THE BROWSER - and NOT a text.
  await expect(
    control,
    'the control of the day is NOT the date control of the browser',
  ).toHaveAttribute('type', 'date');

  // THE CONTROL IS EMPTY - the control that the reader cleared on purpose is
  // the very same empty control and it says NOTHING that is wrong.
  if (clearedFirst) {
    await control.fill('');
  }

  await expect(control).toHaveValue('');

  await expect
    .poll(() => control.evaluate((node) => (node as HTMLInputElement).validity.badInput))
    .toBe(false);

  // THE COUNTER OF THE INPUT EVENTS - an ordinary listener on the control: it
  // changes NOTHING of the control and NOTHING of the interface.
  await control.evaluate((node) => {
    const counted = { events: 0 };

    (node as HTMLInputElement & { __countedEvents?: { events: number } }).__countedEvents = counted;

    node.addEventListener('input', () => {
      counted.events += 1;
    });
  });

  // THE SEGMENT OF THE DAY - the focus of the control is the month and
  // ArrowRight moves it to the day.
  await control.focus();
  await page.keyboard.press('ArrowRight');

  // AND THE READER TYPES THE DAY - one digit and NOTHING else.
  await page.keyboard.press('1');

  // THE CONTROL SAYS THAT IT HAS THE BAD INPUT ...
  await expect
    .poll(() => control.evaluate((node) => (node as HTMLInputElement).validity.badInput))
    .toBe(true);

  // ... AND ITS VALUE IS ''.
  await expect(control).toHaveValue('');

  // AND THE DIGIT FIRED NO INPUT EVENT AT ALL.
  expect(
    await control.evaluate(
      (node) =>
        (node as HTMLInputElement & { __countedEvents?: { events: number } }).__countedEvents
          ?.events ?? -1,
    ),
    'the digit of the day fired an input event',
  ).toBe(0);
}

/**
 * Saves a form a SECOND time - with nothing changed - and waits for the app
 * to settle.
 *
 * THE BARRIER OF THE SECOND SAVE
 *   The click of the Save is the trigger and the wait is over when the log of
 *   the fake stands still for two rounds: a write that went out is IN the log
 *   before the test reads it.  A test that looked at the log right after the
 *   click could look at a log that the write has not reached yet - and it
 *   would prove nothing.
 *
 *   The refusal of the second Save paints the screen again and the paint
 *   reads the fake: the wait covers that read as well.
 *
 * @param page  the page of the browser
 * @param state the state of the fake
 * @param form  the form of the reader
 */
async function saveAgainAndWait(page: Page, state: MockState, form: Locator): Promise<void> {
  await waitForTheQuiet(page, () => state.requests.length, async () => {
    await form.getByRole('button', { name: /^save$/i }).click();
  });
}

test.describe('U6-DATE-CONTROL and U6-PARTIAL-DATE: the day of the expiry of a document', () => {
  test('U6-DATE-CONTROL: the CREATE and the EDIT of the metadata carry the date control of the browser', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTheSection(page);

    // THE CREATE OF A DOCUMENT.
    await page.getByRole('button', { name: /^add document$/i }).click();

    const add = theFormOfTheAdd(page);

    await expect(add).toBeVisible();
    await expect(
      add.locator('input[name="expiry_date"]'),
      'the expiry of the CREATE of a document is NOT the date control of the browser',
    ).toHaveAttribute('type', 'date');

    await add.getByRole('button', { name: /^cancel$/i }).click();
    await expect(add).toHaveCount(0);

    // THE EDIT OF THE METADATA OF A DOCUMENT.
    const onScreen = theRowOfTheDocument(page, PDF_OF_UI6.name);

    await onScreen.getByRole('button', { name: /^edit metadata$/i }).click();

    const edit = theFormOfTheEdit(page, DOCUMENT_UI6_ONE.id);

    await expect(edit).toBeVisible();
    await expect(
      edit.locator('input[name="expiry_date"]'),
      'the expiry of the EDIT of the metadata is NOT the date control of the browser',
    ).toHaveAttribute('type', 'date');
  });

  test('U6-PARTIAL-DATE: a day that is PARTIAL is refused and NOTHING is written (the create)', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTheSection(page);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);

    await expect(form).toBeVisible();

    await form.locator('[name="document_type"]').fill('E2E UI6 Partial Expiry');
    await form.locator('[name="association"]').selectOption({ label: 'Transporter' });
    await chooseTheFile(form, PDF_OF_UI6);

    // A DAY THAT IS A DAY ... AND THEN A DAY THAT IS PARTIAL - the control of
    // the browser refuses the day and its value becomes '' (the bad input of
    // the control).
    await partialDay(page, form.locator('input[name="expiry_date"]'), '2028-02-02');

    // THE SAVE IS REFUSED.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: EXPIRY_REFUSAL })).toHaveCount(1);
    await expect(form).toBeVisible();

    // AND NOTHING WENT OUT - not a row and not an object.
    expect(theInsertsOfTheDocuments(state)).toEqual([]);
    expect(theUpdatesOfTheDocuments(state)).toEqual([]);
    expect(storageUploadCallsOf(state)).toEqual([]);

    // THE SECOND SAVE - THE REFUSAL OF AN EDIT OF ANOTHER FIELD
    //   The reader changes the TYPE of the document - a field that has
    //   nothing to do with the day - and he saves again.  The refusal of the
    //   day stays: an edit of another field never clears the flag of a day.
    await form.locator('[name="document_type"]').fill('E2E UI6 Partial Expiry Typed Again');

    await saveAgainAndWait(page, state, form);

    expect(
      theInsertsOfTheDocuments(state),
      'the SECOND Save inserted the document with the empty day',
    ).toEqual([]);
    expect(theUpdatesOfTheDocuments(state)).toEqual([]);
    expect(storageUploadCallsOf(state)).toEqual([]);

    // THE REFUSAL IS STILL THE SAME ONE AND THE FORM IS STILL OPEN.
    await expect(page.getByRole('alert').filter({ hasText: EXPIRY_REFUSAL })).toHaveCount(1);
    await expect(form).toBeVisible();

    // THE CONTROL OF THE CONTINUATION - the reader writes the day IN FULL.
    await form.locator('input[name="expiry_date"]').fill('2028-02-02');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => theInsertsOfTheDocuments(state).length).toBe(1);
    await expect.poll(() => storageUploadCallsOf(state).length).toBe(1);

    const body = theRowOfTheBody(theInsertsOfTheDocuments(state)[0]);

    // THE DAY THAT THE READER WROTE IS THE DAY THAT WENT OUT - and the row
    // that is written is a NEW row with a NEW id.
    expect(body.expiry_date).toBe('2028-02-02');
    expect(String(body.id)).not.toBe(DOCUMENT_UI6_ONE.id);
  });

  test('U6-PARTIAL-DATE: a day that is PARTIAL is refused and NOTHING is written (the edit)', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTheSection(page);

    const onScreen = theRowOfTheDocument(page, PDF_OF_UI6.name);

    await onScreen.getByRole('button', { name: /^edit metadata$/i }).click();

    const form = theFormOfTheEdit(page, DOCUMENT_UI6_ONE.id);

    await expect(form).toBeVisible();

    // A DAY THAT IS A DAY ... AND THEN A DAY THAT IS PARTIAL.
    await partialDay(page, form.locator('input[name="expiry_date"]'), '2028-02-02');

    // THE SAVE IS REFUSED.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: EXPIRY_REFUSAL })).toHaveCount(1);
    await expect(form).toBeVisible();

    // AND NOTHING WENT OUT - not a row and not an object.
    expect(theInsertsOfTheDocuments(state)).toEqual([]);
    expect(theUpdatesOfTheDocuments(state)).toEqual([]);
    expect(storageUploadCallsOf(state)).toEqual([]);

    // THE SECOND SAVE - THE SAME REFUSAL AND NOT ONE WRITE
    //   The reader did not change anything and he saves again: the refusal
    //   comes back and NOTHING goes out.  A second Save that sent the empty
    //   day of the painted control would ERASE the day of the row that is
    //   already there.
    await saveAgainAndWait(page, state, form);

    expect(
      theUpdatesOfTheDocuments(state),
      'the SECOND Save erased the day of the document',
    ).toEqual([]);
    expect(theInsertsOfTheDocuments(state)).toEqual([]);
    expect(storageUploadCallsOf(state)).toEqual([]);

    // THE REFUSAL IS STILL THE SAME ONE AND THE FORM IS STILL OPEN.
    await expect(page.getByRole('alert').filter({ hasText: EXPIRY_REFUSAL })).toHaveCount(1);
    await expect(form).toBeVisible();

    // THE ROW OF THE FAKE STILL HOLDS THE DAY THAT IT HELD.
    expect(theRowOfTheState(state, DOCUMENT_UI6_ONE.id).expiry_date).toBe('2027-01-01');

    // THE CONTROL OF THE CONTINUATION - THE READER CLEARS THE DAY ON PURPOSE
    //   The day that the reader COMPLETED and that he cleared with the
    //   KEYBOARD is the deliberate clear of the reader - and a deliberate
    //   clear is a NULL that the reader ASKED for.
    //
    // THE TRUSTED CLEAR OF A READER - a half-typed day cannot be emptied by a key (Chromium fires no event, the value is already ''): the reader completes the day and clears it with the keyboard, and only that trusted clear may carry the NULL (MF-1).
    await form.locator('input[name="expiry_date"]').fill('2030-01-02');
    await clearStoredDateWithKeyboard(page, form.locator('input[name="expiry_date"]'));

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => theUpdatesOfTheDocuments(state).length).toBe(1);

    const body = theRowOfTheBody(theUpdatesOfTheDocuments(state)[0]);

    // THE UPDATE IS THE CLEAR THAT THE READER ASKED FOR.
    expect(body.expiry_date).toBeNull();
    expect(theRowOfTheState(state, DOCUMENT_UI6_ONE.id).expiry_date).toBeNull();
  });

  test('U6-PARTIAL-DATE: the SECOND Save of a REPLACEMENT does not insert a row with the empty day', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTheSection(page);

    const rowsBefore = state.complianceDocuments.length;

    const onScreen = theRowOfTheDocument(page, PDF_OF_UI6.name);

    await onScreen.getByRole('button', { name: /^replace document$/i }).click();

    const form = theFormOfTheReplace(page, DOCUMENT_UI6_ONE.id);

    await expect(form).toBeVisible();

    await fillTheDocument(form, 'E2E UI6 Roadworthy certificate Replaced', 'Transporter', '');
    await chooseTheFile(form, PDF_OF_UI6_TWO);

    // A DAY THAT IS A DAY ... AND THEN A DAY THAT IS PARTIAL - the control of
    // the browser refuses the day and its value becomes '' (the bad input of
    // the control).
    await partialDay(page, form.locator('input[name="expiry_date"]'), '2028-02-02');

    // THE SAVE IS REFUSED.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: EXPIRY_REFUSAL })).toHaveCount(1);
    await expect(form).toBeVisible();

    // AND NOTHING WENT OUT - not a row and not an object.
    expect(theInsertsOfTheDocuments(state)).toEqual([]);
    expect(theUpdatesOfTheDocuments(state)).toEqual([]);
    expect(storageUploadCallsOf(state)).toEqual([]);

    // THE SECOND SAVE - THE SAME REFUSAL AND NOT ONE WRITE
    //   The reader did not change anything and he saves again: the refusal
    //   comes back and NOTHING goes out.  A second Save that sent the empty
    //   day of the painted control would write a NEW row with NO expiry and
    //   it would upload the object of that row.
    await saveAgainAndWait(page, state, form);

    expect(
      theInsertsOfTheDocuments(state),
      'the SECOND Save inserted the replacement with the empty day',
    ).toEqual([]);
    expect(theUpdatesOfTheDocuments(state)).toEqual([]);
    expect(storageUploadCallsOf(state)).toEqual([]);

    // THE REFUSAL IS STILL THE SAME ONE AND THE FORM IS STILL OPEN.
    await expect(page.getByRole('alert').filter({ hasText: EXPIRY_REFUSAL })).toHaveCount(1);
    await expect(form).toBeVisible();

    // THE OLD ROW IS STILL THE ROW THAT IT WAS - with its own day.
    expect(state.complianceDocuments.length).toBe(rowsBefore);
    expect(theRowOfTheState(state, DOCUMENT_UI6_ONE.id).expiry_date).toBe('2027-01-01');

    // THE CONTROL OF THE CONTINUATION - the reader writes the day IN FULL.
    await form.locator('input[name="expiry_date"]').fill('2028-02-02');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => theInsertsOfTheDocuments(state).length).toBe(1);
    await expect.poll(() => storageUploadCallsOf(state).length).toBe(1);

    const body = theRowOfTheBody(theInsertsOfTheDocuments(state)[0]);

    // THE DAY THAT THE READER WROTE IS THE DAY THAT WENT OUT - and the row
    // that is written is a NEW row with a NEW id.
    expect(body.expiry_date).toBe('2028-02-02');
    expect(String(body.id)).not.toBe(DOCUMENT_UI6_ONE.id);
  });
});

// ---------------------------------------------------------------------------
// U6-EMPTY-DAY: A DAY THAT WAS TYPED INTO AN EMPTY CONTROL (PR21, MF-1)
//
// WHAT IS PROVED HERE
//   * a day that is typed into an EMPTY control of the browser is refused with
//     the words of the interface;
//   * the SECOND Save of the SAME form is refused with the SAME words;
//   * NO write goes out while the refusal stands - no INSERT, no PATCH and no
//     object in the bucket;
//   * the row of the document keeps the day that it held: a refusal never
//     erases a day and never writes a NULL that the reader never asked for.
//
// THE DAY OF AN EMPTY CONTROL
//   The digit of the day is typed into a control that is EMPTY: the value of
//   the control stays '' and the control alone says that it has the bad input.
//   Chromium fires NO input event for that digit - and the flag of the bad
//   input of the day is therefore never heard.
//
// THE VARIANTS
//   * the control that was EMPTY - the ADD of a document;
//   * the control that was CLEARED FIRST - the EDIT of the metadata and the
//     REPLACEMENT of a document: the reader cleared the day on purpose and
//     typed one segment of a day into the empty control.
//
// THE CONTROLS OF THE CONTINUATION
//   Every test of this block ends with the reader who writes the day IN FULL
//   and saves: a fix that refuses FOREVER would fail here.
// ---------------------------------------------------------------------------

test.describe('U6-EMPTY-DAY: a day that was typed into an EMPTY control of the browser', () => {
  test.use({ locale: 'en-US' });

  test('U6-EMPTY-DAY: the metadata of the document keeps its day (the control was cleared first)', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTheSection(page);

    const onScreen = theRowOfTheDocument(page, PDF_OF_UI6.name);

    await onScreen.getByRole('button', { name: /^edit metadata$/i }).click();

    const form = theFormOfTheEdit(page, DOCUMENT_UI6_ONE.id);

    await expect(form).toBeVisible();

    // THE DAY IS TYPED INTO THE EMPTY CONTROL - the control is cleared first.
    await partialDayFromEmpty(page, form.locator('input[name="expiry_date"]'), true);

    // THE FIRST SAVE IS REFUSED.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: EXPIRY_REFUSAL })).toHaveCount(1);
    await expect(form).toBeVisible();

    // AND NOTHING WENT OUT - not a row and not an object.
    expect(theInsertsOfTheDocuments(state)).toEqual([]);
    expect(theUpdatesOfTheDocuments(state)).toEqual([]);
    expect(storageUploadCallsOf(state)).toEqual([]);

    // THE SECOND SAVE - THE SAME REFUSAL AND NOT ONE WRITE
    //   The reader did not change anything and he saves again: the refusal
    //   comes back and NOTHING goes out.  A second Save that only asks the
    //   painted control - a control that is empty and that has NO bad input
    //   any more - would send the EMPTY day as a NULL and the row would lose
    //   the day that it holds.
    await saveAgainAndWait(page, state, form);

    expect(
      theUpdatesOfTheDocuments(state),
      'the SECOND Save erased the day of the document',
    ).toEqual([]);
    expect(theInsertsOfTheDocuments(state)).toEqual([]);
    expect(storageUploadCallsOf(state)).toEqual([]);

    await expect(page.getByRole('alert').filter({ hasText: EXPIRY_REFUSAL })).toHaveCount(1);
    await expect(form).toBeVisible();

    // THE ROW OF THE FAKE STILL HOLDS THE DAY THAT IT HELD.
    expect(theRowOfTheState(state, DOCUMENT_UI6_ONE.id).expiry_date).toBe('2027-01-01');

    // THE CONTROL OF THE CONTINUATION - the reader writes the day IN FULL.
    await form.locator('input[name="expiry_date"]').fill('2028-02-02');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => theUpdatesOfTheDocuments(state).length).toBe(1);

    const body = theRowOfTheBody(theUpdatesOfTheDocuments(state)[0]);

    // THE UPDATE IS THE DAY THAT THE READER WROTE.
    expect(body.expiry_date).toBe('2028-02-02');
  });

  test('U6-EMPTY-DAY: the document that is ADDED is not written with an empty day (the control was EMPTY)', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTheSection(page);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);

    await expect(form).toBeVisible();

    await form.locator('[name="document_type"]').fill('E2E UI6 Empty Expiry');
    await form.locator('[name="association"]').selectOption({ label: 'Transporter' });
    await chooseTheFile(form, PDF_OF_UI6);

    // THE DAY IS TYPED INTO THE EMPTY CONTROL - the control was empty.
    await partialDayFromEmpty(page, form.locator('input[name="expiry_date"]'), false);

    // THE FIRST SAVE IS REFUSED.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: EXPIRY_REFUSAL })).toHaveCount(1);
    await expect(form).toBeVisible();

    // AND NOTHING WENT OUT - not a row and not an object.
    expect(theInsertsOfTheDocuments(state)).toEqual([]);
    expect(theUpdatesOfTheDocuments(state)).toEqual([]);
    expect(storageUploadCallsOf(state)).toEqual([]);

    // THE SECOND SAVE - THE SAME REFUSAL AND NOT ONE WRITE.
    await saveAgainAndWait(page, state, form);

    expect(
      theInsertsOfTheDocuments(state),
      'the SECOND Save inserted the document with the empty day',
    ).toEqual([]);
    expect(theUpdatesOfTheDocuments(state)).toEqual([]);
    expect(storageUploadCallsOf(state)).toEqual([]);

    await expect(page.getByRole('alert').filter({ hasText: EXPIRY_REFUSAL })).toHaveCount(1);
    await expect(form).toBeVisible();

    // THE CONTROL OF THE CONTINUATION - the reader writes the day IN FULL.
    await form.locator('input[name="expiry_date"]').fill('2028-02-02');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => theInsertsOfTheDocuments(state).length).toBe(1);
    await expect.poll(() => storageUploadCallsOf(state).length).toBe(1);

    const body = theRowOfTheBody(theInsertsOfTheDocuments(state)[0]);

    // THE DAY THAT THE READER WROTE IS THE DAY THAT WENT OUT - and the row
    // that is written is a NEW row with a NEW id.
    expect(body.expiry_date).toBe('2028-02-02');
    expect(String(body.id)).not.toBe(DOCUMENT_UI6_ONE.id);
  });

  test('U6-EMPTY-DAY: the document that is ADDED is not written with an empty day (the control was cleared first)', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTheSection(page);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);

    await expect(form).toBeVisible();

    await form.locator('[name="document_type"]').fill('E2E UI6 Cleared Expiry');
    await form.locator('[name="association"]').selectOption({ label: 'Transporter' });
    await chooseTheFile(form, PDF_OF_UI6);

    // THE DAY IS TYPED INTO THE EMPTY CONTROL - the control is cleared first.
    await partialDayFromEmpty(page, form.locator('input[name="expiry_date"]'), true);

    // THE FIRST SAVE IS REFUSED.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: EXPIRY_REFUSAL })).toHaveCount(1);
    await expect(form).toBeVisible();

    // AND NOTHING WENT OUT - not a row and not an object.
    expect(theInsertsOfTheDocuments(state)).toEqual([]);
    expect(theUpdatesOfTheDocuments(state)).toEqual([]);
    expect(storageUploadCallsOf(state)).toEqual([]);

    // THE SECOND SAVE - THE SAME REFUSAL AND NOT ONE WRITE.
    await saveAgainAndWait(page, state, form);

    expect(
      theInsertsOfTheDocuments(state),
      'the SECOND Save inserted the document with the empty day',
    ).toEqual([]);
    expect(theUpdatesOfTheDocuments(state)).toEqual([]);
    expect(storageUploadCallsOf(state)).toEqual([]);

    await expect(page.getByRole('alert').filter({ hasText: EXPIRY_REFUSAL })).toHaveCount(1);
    await expect(form).toBeVisible();

    // THE CONTROL OF THE CONTINUATION - the reader writes the day IN FULL.
    await form.locator('input[name="expiry_date"]').fill('2028-02-02');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => theInsertsOfTheDocuments(state).length).toBe(1);
    await expect.poll(() => storageUploadCallsOf(state).length).toBe(1);

    const body = theRowOfTheBody(theInsertsOfTheDocuments(state)[0]);

    // THE DAY THAT THE READER WROTE IS THE DAY THAT WENT OUT.
    expect(body.expiry_date).toBe('2028-02-02');
    expect(String(body.id)).not.toBe(DOCUMENT_UI6_ONE.id);
  });

  test('U6-EMPTY-DAY: the REPLACEMENT of a document is not written with an empty day (the control was cleared first)', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTheSection(page);

    const rowsBefore = state.complianceDocuments.length;

    const onScreen = theRowOfTheDocument(page, PDF_OF_UI6.name);

    await onScreen.getByRole('button', { name: /^replace document$/i }).click();

    const form = theFormOfTheReplace(page, DOCUMENT_UI6_ONE.id);

    await expect(form).toBeVisible();

    await fillTheDocument(form, 'E2E UI6 Roadworthy certificate Replaced', 'Transporter', '');
    await chooseTheFile(form, PDF_OF_UI6_TWO);

    // THE DAY IS TYPED INTO THE EMPTY CONTROL - the control is cleared first.
    await partialDayFromEmpty(page, form.locator('input[name="expiry_date"]'), true);

    // THE FIRST SAVE IS REFUSED.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: EXPIRY_REFUSAL })).toHaveCount(1);
    await expect(form).toBeVisible();

    // AND NOTHING WENT OUT - not a row and not an object.
    expect(theInsertsOfTheDocuments(state)).toEqual([]);
    expect(theUpdatesOfTheDocuments(state)).toEqual([]);
    expect(storageUploadCallsOf(state)).toEqual([]);

    // THE SECOND SAVE - THE SAME REFUSAL AND NOT ONE WRITE.
    await saveAgainAndWait(page, state, form);

    expect(
      theInsertsOfTheDocuments(state),
      'the SECOND Save inserted the replacement with the empty day',
    ).toEqual([]);
    expect(theUpdatesOfTheDocuments(state)).toEqual([]);
    expect(storageUploadCallsOf(state)).toEqual([]);

    await expect(page.getByRole('alert').filter({ hasText: EXPIRY_REFUSAL })).toHaveCount(1);
    await expect(form).toBeVisible();

    // THE OLD ROW IS STILL THE ROW THAT IT WAS - with its own day.
    expect(state.complianceDocuments.length).toBe(rowsBefore);
    expect(theRowOfTheState(state, DOCUMENT_UI6_ONE.id).expiry_date).toBe('2027-01-01');

    // THE CONTROL OF THE CONTINUATION - the reader writes the day IN FULL.
    await form.locator('input[name="expiry_date"]').fill('2028-02-02');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => theInsertsOfTheDocuments(state).length).toBe(1);
    await expect.poll(() => storageUploadCallsOf(state).length).toBe(1);

    const body = theRowOfTheBody(theInsertsOfTheDocuments(state)[0]);

    // THE DAY THAT THE READER WROTE IS THE DAY THAT WENT OUT - and the row
    // that is written is a NEW row with a NEW id.
    expect(body.expiry_date).toBe('2028-02-02');
    expect(String(body.id)).not.toBe(DOCUMENT_UI6_ONE.id);
  });

  // -------------------------------------------------------------------------
  // U6-EMPTY-DAY: THE INPUT EVENT THAT DID NOTHING (SF-A)
  //
  // WHAT IS PROVED HERE
  //   A day that was typed in half keeps its refusal when the browser sends an
  //   event that says NOTHING: the event of a script is NOT the typing of the
  //   reader and it may never throw the refusal of the day away.
  //
  // WHY THE DAY IS TYPED IN HALF FROM A WHOLE DAY
  //   The flag of the bad input is heard only when the browser sends an
  //   input event - and the digit of a day in an empty control sends none.
  //   This test types the day in half from a WHOLE day, so that the flag is
  //   there at the head of the branch - and the refusal is the one that the
  //   reader earned.
  // -------------------------------------------------------------------------
  test('U6-EMPTY-DAY: an input event that did NOTHING does not clear the refusal of the day', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTheSection(page);

    const onScreen = theRowOfTheDocument(page, PDF_OF_UI6.name);

    await onScreen.getByRole('button', { name: /^edit metadata$/i }).click();

    const form = theFormOfTheEdit(page, DOCUMENT_UI6_ONE.id);

    await expect(form).toBeVisible();

    // A DAY THAT IS A DAY ... AND THEN A DAY THAT IS PARTIAL.
    await partialDay(page, form.locator('input[name="expiry_date"]'), '2028-02-02');

    // THE FIRST SAVE IS REFUSED.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: EXPIRY_REFUSAL })).toHaveCount(1);
    await expect(form).toBeVisible();

    expect(theUpdatesOfTheDocuments(state)).toEqual([]);

    // THE EVENT OF A SCRIPT - an input event that says NOTHING and that the
    // browser never sent: the control is blank and the event carries no day.
    await form.locator('input[name="expiry_date"]').evaluate((node) => {
      node.dispatchEvent(new Event('input', { bubbles: true }));
    });

    // THE SECOND SAVE - THE SAME REFUSAL AND NOT ONE WRITE.
    await saveAgainAndWait(page, state, form);

    expect(
      theUpdatesOfTheDocuments(state),
      'the event that did NOTHING erased the day of the document',
    ).toEqual([]);
    expect(theInsertsOfTheDocuments(state)).toEqual([]);
    expect(storageUploadCallsOf(state)).toEqual([]);

    await expect(page.getByRole('alert').filter({ hasText: EXPIRY_REFUSAL })).toHaveCount(1);
    await expect(form).toBeVisible();

    // THE ROW OF THE FAKE STILL HOLDS THE DAY THAT IT HELD.
    expect(theRowOfTheState(state, DOCUMENT_UI6_ONE.id).expiry_date).toBe('2027-01-01');

    // THE CONTROL OF THE CONTINUATION - the reader writes the day IN FULL.
    await form.locator('input[name="expiry_date"]').fill('2028-02-02');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => theUpdatesOfTheDocuments(state).length).toBe(1);

    const body = theRowOfTheBody(theUpdatesOfTheDocuments(state)[0]);

    // THE UPDATE IS THE DAY THAT THE READER WROTE.
    expect(body.expiry_date).toBe('2028-02-02');
  });

  // -------------------------------------------------------------------------
  // U6-EMPTY-DAY: THE METADATA OF A DOCUMENT WITHOUT A DAY (R2-CAP4)
  //
  // WHAT IS PROVED HERE
  //   A document whose expiry is NULL has an EMPTY control of the day.  The
  //   reader types ONE segment of a day into it: Chromium fires NO input event
  //   at all, the form stays UNTOUCHED and the body of the update is EMPTY.
  //
  //   The day that was typed in half is STILL a day that nobody may read: the
  //   branch of the NO CHANGE may never hide the refusal of the day.  Only a
  //   form that is clean and untouched says that nothing changed - and a form
  //   with a half-typed day is NOT clean.
  //
  // THE TWO DOCUMENTS WITHOUT A DAY
  //   * the second document of the fixtures was born without an expiry (its
  //     row holds NULL);
  //   * the first document is made without an expiry THE WAY A READER MAKES
  //     ONE: with a deliberate clear that was saved (the row then holds NULL).
  //
  // WHY THE SECOND ONE IS A TEST OF ITS OWN
  //   The first document proves that the metadata of a document without a day
  //   is refused - and the second one proves that the reader who CLEARS a day
  //   on purpose and comes back later is refused as well: the clear wrote a
  //   NULL and the empty control of that NULL is the same empty control.
  // -------------------------------------------------------------------------
  test('U6-EMPTY-DAY: the metadata of a document WITHOUT a day refuses a day that was typed in half', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTheSection(page);

    // THE ROW OF THE DOCUMENT WITHOUT A DAY - its expiry is NULL.
    const onScreen = theRowOfTheDocument(page, 'e2e-ui6-truck-licence.pdf');

    await onScreen.getByRole('button', { name: /^edit metadata$/i }).click();

    const form = theFormOfTheEdit(page, DOCUMENT_UI6_TWO.id);

    await expect(form).toBeVisible();

    // THE CONTROL OF THE DAY IS EMPTY - the row holds NO day at all.
    const control = form.locator('input[name="expiry_date"]');

    await expect(control).toHaveValue('');

    // THE DAY IS TYPED INTO THE EMPTY CONTROL - ONE segment and NO event.
    await partialDayFromEmpty(page, control, false);

    // THE FIRST SAVE IS REFUSED.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: EXPIRY_REFUSAL })).toHaveCount(1);
    await expect(form).toBeVisible();

    // AND NOTHING WENT OUT - not a row and not an object.
    expect(theUpdatesOfTheDocuments(state)).toEqual([]);
    expect(theInsertsOfTheDocuments(state)).toEqual([]);
    expect(storageUploadCallsOf(state)).toEqual([]);

    // THE SECOND SAVE - THE SAME REFUSAL AND NOT ONE WRITE.
    await saveAgainAndWait(page, state, form);

    expect(
      theUpdatesOfTheDocuments(state),
      'the SECOND Save wrote the day of the document',
    ).toEqual([]);
    expect(theInsertsOfTheDocuments(state)).toEqual([]);
    expect(storageUploadCallsOf(state)).toEqual([]);

    // THE REFUSAL IS STILL THE SAME ONE AND THE FORM IS STILL OPEN.
    await expect(page.getByRole('alert').filter({ hasText: EXPIRY_REFUSAL })).toHaveCount(1);
    await expect(form).toBeVisible();

    // THE ROW OF THE FAKE STILL HOLDS NO DAY AT ALL.
    expect(theRowOfTheState(state, DOCUMENT_UI6_TWO.id).expiry_date).toBeNull();

    // THE CONTROL OF THE CONTINUATION - the reader writes the day IN FULL.
    await control.fill('2028-02-02');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => theUpdatesOfTheDocuments(state).length).toBe(1);

    const body = theRowOfTheBody(theUpdatesOfTheDocuments(state)[0]);

    // THE UPDATE IS THE DAY THAT THE READER WROTE.
    expect(body.expiry_date).toBe('2028-02-02');
  });

  test('U6-EMPTY-DAY: the metadata of a document whose day was CLEARED refuses a day that was typed in half', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTheSection(page);

    // THE DAY IS CLEARED ON PURPOSE - the reader empties the control of the day
    // with the KEYBOARD of the reader and he saves: the row holds NO day at
    // all.
    const onScreen = theRowOfTheDocument(page, PDF_OF_UI6.name);

    await onScreen.getByRole('button', { name: /^edit metadata$/i }).click();

    const form = theFormOfTheEdit(page, DOCUMENT_UI6_ONE.id);

    await expect(form).toBeVisible();

    await clearStoredDateWithKeyboard(page, form.locator('input[name="expiry_date"]'));

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => theUpdatesOfTheDocuments(state).length).toBe(1);

    const clear = theRowOfTheBody(theUpdatesOfTheDocuments(state)[0]);

    // THE UPDATE IS THE CLEAR THAT THE READER ASKED FOR.
    expect(clear.expiry_date).toBeNull();
    expect(theRowOfTheState(state, DOCUMENT_UI6_ONE.id).expiry_date).toBeNull();

    // THE METADATA IS OPENED AGAIN - the control of the day is EMPTY, because
    // the row holds no day.
    const again = theRowOfTheDocument(page, PDF_OF_UI6.name);

    await again.getByRole('button', { name: /^edit metadata$/i }).click();

    const reopened = theFormOfTheEdit(page, DOCUMENT_UI6_ONE.id);

    await expect(reopened).toBeVisible();

    const control = reopened.locator('input[name="expiry_date"]');

    await expect(control).toHaveValue('');

    // THE DAY IS TYPED INTO THE EMPTY CONTROL - ONE segment and NO event.
    await partialDayFromEmpty(page, control, false);

    // THE FIRST SAVE IS REFUSED.
    await reopened.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: EXPIRY_REFUSAL })).toHaveCount(1);
    await expect(reopened).toBeVisible();

    // AND NOTHING WENT OUT - the clear of the reader is the ONLY write.
    expect(theUpdatesOfTheDocuments(state).length).toBe(1);
    expect(theInsertsOfTheDocuments(state)).toEqual([]);
    expect(storageUploadCallsOf(state)).toEqual([]);

    // THE SECOND SAVE - THE SAME REFUSAL AND NOT ONE WRITE.
    await saveAgainAndWait(page, state, reopened);

    expect(
      theUpdatesOfTheDocuments(state).length,
      'the SECOND Save wrote the day of the document',
    ).toBe(1);
    expect(theInsertsOfTheDocuments(state)).toEqual([]);
    expect(storageUploadCallsOf(state)).toEqual([]);

    // THE REFUSAL IS STILL THE SAME ONE AND THE FORM IS STILL OPEN.
    await expect(page.getByRole('alert').filter({ hasText: EXPIRY_REFUSAL })).toHaveCount(1);
    await expect(reopened).toBeVisible();

    // THE ROW OF THE FAKE STILL HOLDS NO DAY AT ALL.
    expect(theRowOfTheState(state, DOCUMENT_UI6_ONE.id).expiry_date).toBeNull();

    // THE CONTROL OF THE CONTINUATION - the reader writes the day IN FULL.
    await control.fill('2028-02-02');

    await reopened.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => theUpdatesOfTheDocuments(state).length).toBe(2);

    const body = theRowOfTheBody(theUpdatesOfTheDocuments(state)[1]);

    // THE UPDATE IS THE DAY THAT THE READER WROTE.
    expect(body.expiry_date).toBe('2028-02-02');
  });
});

// ---------------------------------------------------------------------------
// SF-B: THE REPAINT MAY NOT COMMIT A DAY OVER THE REFUSAL THAT IS STORED.
//
// THE WHAT IS PROVED HERE
//   The app puts a page on the screen with `clear(app)` and it puts the
//   section of the documents into its holder with `replaceChildren`: the page
//   that is on the screen is removed and the BROWSER commits the controls that
//   go away - it writes a whole day back into a control of the browser and the
//   control says that it has NO bad input any more.  That commit is NOT the
//   typing of the reader and it may never throw the flag of the bad input
//   away.
//
//   The guards of the app (`if (painting) return;` in the handler of the
//   typing and the `painting = true` around the paint of the section) are the
//   defence against it - and they are proved HERE with an event that is sent
//   SYNCHRONOUSLY, while the page or the section goes away: the wrapper of
//   the prototype of the DOM does exactly what the browser does.
//
// THESE TESTS ARE CHARACTERIZATION TESTS
//   They are GREEN on the head of the branch - the product is right - and
//   they are RED with the guard removed (N6 and N7 of the plan of the round
//   two).  They are NOT the proof of a failure of the product.
//
// THE WRAPPER OF THE TEST
//   The wrapper changes NOTHING of the app: there is no hook in it and there
//   will never be one.  The prototype of the DOM is put back in the `finally`
//   of the test, whatever the test does.
// ---------------------------------------------------------------------------

/** The refusal of a day that was typed in half - the words of the interface. */
const DAY_REFUSAL = 'Enter the date in full, or clear the field.';

/**
 * Makes the browser COMMIT the control of the day that goes away - the way it
 * commits it when the page is replaced.
 *
 * THE COMMIT OF THE BROWSER
 *   The app removes the page that is on the screen with `removeChild`: the
 *   wrapper of the test sends the event of the browser SYNCHRONOUSLY, while
 *   the page goes away - the control of the day is given a WHOLE day and an
 *   input event that bubbles is sent to it.
 *
 *   THE WHOLE DAY AND NOT A BLANK ONE
 *     A blank event would already be pinned by the rule of the clear and it
 *     could not tell the guard of the paint from the rule of the clear: only
 *     a whole day clears the flag of the bad input - and only the guard of
 *     the paint keeps it when the commit of the browser comes.
 *
 * @param page the page of the browser
 * @param name the name of the control of the day
 * @param day  the whole day that the browser commits
 */
async function commitTheControlThatGoesAway(page: Page, name: string, day: string): Promise<void> {
  await page.evaluate(
    ({ name: field, day: whole }) => {
      const original = Node.prototype.removeChild;
      const counter = { commits: 0 };

      const state = window as unknown as {
        __commitOfTheBrowser?: { commits: number };
        __restoreOfTheBrowser?: () => void;
      };

      state.__commitOfTheBrowser = counter;

      Node.prototype.removeChild = function <T extends Node>(this: Node, child: T): T {
        const element = child as unknown as Element;

        const control =
          typeof element.querySelector === 'function'
            ? (element.querySelector(`input[name="${field}"]`) as HTMLInputElement | null)
            : null;

        if (control !== null) {
          counter.commits += 1;

          control.value = whole;
          control.dispatchEvent(new Event('input', { bubbles: true }));
        }

        return original.call(this, child) as T;
      };

      state.__restoreOfTheBrowser = () => {
        Node.prototype.removeChild = original;
      };
    },
    { name, day },
  );
}

/**
 * Makes the browser COMMIT the control of the day while the SECTION of the
 * documents is painted - the way it commits it when the section is replaced.
 *
 * THE PAINT OF THE SECTION
 *   The app puts the section of the documents into its holder with
 *   `replaceChildren` - and the paint of the section is a paint of the app:
 *   the commit of the browser that comes with it is NOT the typing of the
 *   reader.  The wrapper of the test sends the event of the browser
 *   SYNCHRONOUSLY, before the section is put into its holder.
 *
 * @param page the page of the browser
 * @param name the name of the control of the day
 * @param day  the whole day that the browser commits
 */
async function commitTheControlWhenTheSectionIsPainted(
  page: Page,
  name: string,
  day: string,
): Promise<void> {
  await page.evaluate(
    ({ name: field, day: whole }) => {
      const original = Element.prototype.replaceChildren;
      const counter = { commits: 0 };

      const state = window as unknown as {
        __commitOfTheBrowser?: { commits: number };
        __restoreOfTheBrowser?: () => void;
      };

      state.__commitOfTheBrowser = counter;

      Element.prototype.replaceChildren = function (this: Element, ...nodes: (Node | string)[]): void {
        // THE HOLDER OF THE SECTION OF THE DOCUMENTS - the paint of the section
        // is the one that fills it.
        if (this.hasAttribute('data-compliance-section')) {
          const control = document.querySelector(`input[name="${field}"]`) as HTMLInputElement | null;

          if (control !== null) {
            counter.commits += 1;

            control.value = whole;
            control.dispatchEvent(new Event('input', { bubbles: true }));
          }
        }

        original.call(this, ...nodes);
      };

      state.__restoreOfTheBrowser = () => {
        Element.prototype.replaceChildren = original;
      };
    },
    { name, day },
  );
}

/**
 * The number of the commits of the browser that the wrapper of the test did.
 *
 * @param page the page of the browser
 * @returns the number of the commits - -1 when the wrapper was never installed
 */
async function theCommitsOfTheBrowser(page: Page): Promise<number> {
  return page.evaluate(() => {
    const state = window as unknown as { __commitOfTheBrowser?: { commits: number } };

    return state.__commitOfTheBrowser?.commits ?? -1;
  });
}

/**
 * Puts the prototype of the DOM back - the wrapper of the test goes away.
 *
 * @param page the page of the browser
 */
async function restoreThePrototypes(page: Page): Promise<void> {
  await page.evaluate(() => {
    const state = window as unknown as { __restoreOfTheBrowser?: () => void };

    if (typeof state.__restoreOfTheBrowser === 'function') state.__restoreOfTheBrowser();
  });
}

test.describe('SF-B: the repaint may not commit a day over the refusal', () => {
  test('SF-B: the repaint of the page may not commit a day over the refusal of a document', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTheSection(page);

    const onScreen = theRowOfTheDocument(page, PDF_OF_UI6.name);

    await onScreen.getByRole('button', { name: /^edit metadata$/i }).click();

    const form = theFormOfTheEdit(page, DOCUMENT_UI6_ONE.id);

    await expect(form).toBeVisible();

    // A DAY THAT IS A DAY ... AND THEN A DAY THAT IS PARTIAL - the flag of the
    // bad input is in the draft of the form.
    await partialDay(page, form.locator('input[name="expiry_date"]'), '2028-02-02');

    // THE BROWSER COMMITS THE CONTROL THAT GOES AWAY - the wrapper of the
    // prototype of the DOM, in the page of the browser.
    await commitTheControlThatGoesAway(page, 'expiry_date', '2028-05-05');

    try {
      // THE SAVE IS REFUSED - and the refusal paints the page again.
      await saveAgainAndWait(page, state, form);

      await expect(page.getByRole('alert').filter({ hasText: EXPIRY_REFUSAL })).toHaveCount(1);
      await expect(form).toBeVisible();

      // THE COMMIT REALLY RAN - the paint of the refusal committed the control
      // that went away.
      expect(
        await theCommitsOfTheBrowser(page),
        'the paint of the refusal did NOT commit the control that went away',
      ).toBeGreaterThan(0);

      // AND NOTHING WENT OUT - not a row and not an object.
      expect(theInsertsOfTheDocuments(state)).toEqual([]);
      expect(theUpdatesOfTheDocuments(state)).toEqual([]);
      expect(storageUploadCallsOf(state)).toEqual([]);

      // THE SECOND SAVE - THE SAME REFUSAL AND NOT ONE WRITE.
      //   The commit of the browser may NOT have thrown the flag of the bad
      //   input away: the day that was typed in half is still refused and the
      //   day of the row is still the day that it was.
      await saveAgainAndWait(page, state, form);

      expect(
        theUpdatesOfTheDocuments(state),
        'the SECOND Save erased the day of the document over the refusal that is stored',
      ).toEqual([]);
      expect(theInsertsOfTheDocuments(state)).toEqual([]);
      expect(storageUploadCallsOf(state)).toEqual([]);

      await expect(page.getByRole('alert').filter({ hasText: EXPIRY_REFUSAL })).toHaveCount(1);
      await expect(form).toBeVisible();

      // THE ROW OF THE FAKE STILL HOLDS THE DAY THAT IT HELD.
      expect(theRowOfTheState(state, DOCUMENT_UI6_ONE.id).expiry_date).toBe('2027-01-01');
    } finally {
      await restoreThePrototypes(page);
    }
  });

  test('SF-B: the repaint of the section may not commit a day over the refusal of a truck', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTheSection(page);

    // THE TRUCK OF THE SCREEN OF UI-6 - the form of it lives in the PAGE and
    // not in the holder of the section of the documents: the paint of the
    // section is a paint of the whole screen.
    await page
      .getByRole('row')
      .filter({ hasText: 'E2E UI6 TRUCK 01' })
      .getByRole('button', { name: /^edit$/i })
      .click();

    const form = page.locator(truckEditForm(TRUCK_UI6_ONE.id));

    await expect(form).toHaveCount(1);

    // A DAY THAT IS A DAY ... AND THEN A DAY THAT IS PARTIAL - the flag of the
    // bad input is in the draft of the form.
    await partialDay(page, form.locator('input[name="git_expiry"]'), '2026-12-20');

    // THE SECTION OF THE DOCUMENTS IS PAINTED - the wrapper of the prototype of
    // the DOM, in the page of the browser.
    await commitTheControlWhenTheSectionIsPainted(page, 'git_expiry', '2027-01-15');

    try {
      // THE SAVE IS REFUSED - and the refusal paints the screen again.
      await saveAgainAndWait(page, state, form);

      await expect(page.getByRole('alert').filter({ hasText: DAY_REFUSAL })).toHaveCount(1);
      await expect(form).toBeVisible();

      // THE COMMIT REALLY RAN - the paint of the section committed the control
      // of the day.
      expect(
        await theCommitsOfTheBrowser(page),
        'the paint of the section did NOT commit the control of the day',
      ).toBeGreaterThan(0);

      // AND NOTHING WENT OUT.
      expect(patchCallsOf(state, 'transporter_vehicles')).toEqual([]);
      expect(insertCallsOf(state, 'transporter_vehicles')).toEqual([]);

      // THE SECOND SAVE - THE SAME REFUSAL AND NOT ONE WRITE.
      //   The commit of the browser may NOT have thrown the flag of the bad
      //   input away: the day that was typed in half is still refused and the
      //   day of the row is still the day that it was.
      await saveAgainAndWait(page, state, form);

      expect(
        patchCallsOf(state, 'transporter_vehicles'),
        'the SECOND Save wrote the truck over the refusal that is stored',
      ).toEqual([]);
      expect(insertCallsOf(state, 'transporter_vehicles')).toEqual([]);

      await expect(page.getByRole('alert').filter({ hasText: DAY_REFUSAL })).toHaveCount(1);
      await expect(form).toBeVisible();

      // THE ROW OF THE FAKE STILL HOLDS THE DAY THAT IT HELD.
      expect(state.vehicles.find((vehicle) => vehicle.id === TRUCK_UI6_ONE.id)?.git_expiry).toBe(
        '2027-03-01',
      );
    } finally {
      await restoreThePrototypes(page);
    }
  });
});

// ---------------------------------------------------------------------------
// PR22-D10 (SF-1): A DAY THAT WAS TYPED IN HALF SURVIVES THE REPAINT OF THE
// TAB - THE FORMS OF UI-6.
//
// WHAT IS PROVED HERE
//   * a day that was typed in half into an EMPTY control of the browser is
//     STILL REFUSED after the tab went away and came back;
//   * the repaint of the tab really happened and it really built the control of
//     the day again - the control that comes knows NOTHING of the day that the
//     reader typed in half;
//   * the FIRST Save after that repaint is refused and NOT ONE write goes out;
//   * the SECOND Save after that repaint is refused as well - the refusal is
//     not a moment of the screen;
//   * the row of the document keeps the day that it held: a repaint never
//     writes a NULL that the reader never asked for;
//   * a day that is written IN FULL after the refusal is written - the refusal
//     is never stuck.
//
// THE DAY OF THE TAB
//   The SDK of Supabase listens for "visibilitychange" and paints the screen
//   again when the tab comes back: the reader did NOTHING and the screen was
//   painted without him.  The paint builds the section of the documents again
//   and the control of the day that comes with it has NO bad input any more -
//   the evidence of the day that was typed in half was in the control that
//   went away.
//
// THE FORMS OF UI-6
//   * the EDIT of the metadata of a document - the row is there and the day of
//     the row is a day;
//   * the ADD of a document - the row is NEW and the object is uploaded;
//   * the REPLACEMENT of a document - the row is NEW and the object is
//     uploaded.
//
// THE VARIANTS
//   * no other field was typed - the day is the only thing that the reader
//     touched;
//   * another field was typed - the reader typed a field of the document as
//     well and the write that must not go out would carry that field too.
//
// THE RED OF THIS BLOCK
//   The FIRST Save after the repaint is NOT refused: the EDIT writes a NULL
//   over the day of the row and the ADD and the REPLACEMENT write a NEW row
//   with NO day and upload its object.  The day that the reader typed in half
//   is forgotten when the screen is painted again.
// ---------------------------------------------------------------------------

/**
 * Saves a form and waits for the app to settle.
 *
 * THE BARRIER OF THE SAVE
 *   The click of the Save is the trigger and the wait is over when the log of
 *   the fake stands still for two rounds: a write that went out is IN the log
 *   before the test reads it.  A test that looked at the log right after the
 *   click could look at a log that the write has not reached yet - and it
 *   would prove nothing.
 *
 *   The refusal of the Save paints the screen again and the paint reads the
 *   fake: the wait covers that read as well.
 *
 * @param page  the page of the browser
 * @param state the state of the fake
 * @param form  the form of the reader
 */
async function saveAndWait(page: Page, state: MockState, form: Locator): Promise<void> {
  await waitForTheQuiet(page, () => state.requests.length, async () => {
    await form.getByRole('button', { name: /^save$/i }).click();
  });
}

/**
 * Marks the control of the day that is on the screen NOW.
 *
 * THE MARK IS THE PROOF OF THE REPAINT
 *   The mark is an attribute of the element that is on the screen: when the
 *   app paints the screen again, the element that carried the mark is gone and
 *   the control that comes is a NEW element.  A test that waits for a control
 *   WITHOUT the mark waits for a PAINT and not for a moment of time.
 *
 * @param control the control of the day
 */
async function markTheControlOfTheDay(control: Locator): Promise<void> {
  await control.evaluate((node) => {
    node.setAttribute('data-pr22-old-day', 'marked');
  });
}

/**
 * Waits for the control of the day that the paint of the screen brought - a
 * control that is NOT the control that the reader typed in half.
 *
 * @param form the form of the reader
 * @param name the name of the control of the day
 * @returns the control that the paint brought
 */
async function theControlOfTheDayAfterTheRepaint(form: Locator, name: string): Promise<Locator> {
  const replacement = form.locator(`input[name="${name}"]:not([data-pr22-old-day])`);

  await expect(
    replacement,
    'the screen was NOT painted again - the control of the day is the old one',
  ).toHaveCount(1);

  return replacement;
}

/**
 * Proves that a day that was typed in half SURVIVES the repaint of the
 * screen that the tab switch caused.
 *
 * THE REPAINT IS NOT A SAVE
 *   The tab goes away and comes back and the SDK of Supabase paints the screen
 *   again - and the paint builds the control of the day again: the control
 *   that comes knows NOTHING of the day that the reader typed in half.  The
 *   evidence of that day was in the control that went away - and the first
 *   Save after the repaint is the save that may NOT write the NULL that the
 *   reader never asked for.
 *
 * @param page   the page of the browser
 * @param state  the state of the fake
 * @param form   the form of the reader
 * @param day    the name of the control of the day
 * @param writes the writes of the documents that went out
 */
async function theDayIsRefusedAfterTheRepaintOfTheTab(
  page: Page,
  state: MockState,
  form: Locator,
  day: string,
  writes: () => unknown[],
): Promise<void> {
  // THE MARK OF THE CONTROL THAT IS ON THE SCREEN NOW.
  await markTheControlOfTheDay(form.locator(`input[name="${day}"]`));

  // THE READS OF THE FAKE - the paint of the screen reads the screen again.
  const reads = state.requests.length;

  // THE TAB GOES AWAY AND COMES BACK - the paint is NOT a Save.
  await switchTab(page);

  // THE CONTROL THAT THE PAINT BROUGHT - it is NOT the control that the
  // reader typed in half and it says NOTHING that is wrong.
  const replacement = await theControlOfTheDayAfterTheRepaint(form, day);

  await expect(replacement).toHaveValue('');

  expect(
    await replacement.evaluate((node) => (node as HTMLInputElement).validity.badInput),
    'the control that the paint brought still says that it has the bad input',
  ).toBe(false);

  // THE PAINT WAS A REAL PAINT - the app read the screen again.
  expect(
    state.requests.length,
    'the tab switch did NOT paint the screen again',
  ).toBeGreaterThan(reads);

  // THE FIRST SAVE AFTER THE REPAINT IS REFUSED - and NOTHING goes out.
  await saveAndWait(page, state, form);

  expect(
    writes(),
    'the FIRST Save after the repaint of the tab sent a write that the reader never asked for',
  ).toEqual([]);

  await expect(page.getByRole('alert').filter({ hasText: EXPIRY_REFUSAL })).toHaveCount(1);
  await expect(form).toBeVisible();

  // THE SECOND SAVE - THE SAME REFUSAL AND NOT ONE WRITE.
  await saveAgainAndWait(page, state, form);

  expect(
    writes(),
    'the SECOND Save after the repaint of the tab sent a write that the reader never asked for',
  ).toEqual([]);

  await expect(page.getByRole('alert').filter({ hasText: EXPIRY_REFUSAL })).toHaveCount(1);
  await expect(form).toBeVisible();
}

test.describe('PR22-D10: a day that was typed in half survives the repaint of the tab (UI-6)', () => {
  test.use({ locale: 'en-US' });

  test('PR22-D10: the metadata of the document that is EDITED (no other field was typed)', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTheSection(page);

    const onScreen = theRowOfTheDocument(page, PDF_OF_UI6.name);

    await onScreen.getByRole('button', { name: /^edit metadata$/i }).click();

    const form = theFormOfTheEdit(page, DOCUMENT_UI6_ONE.id);

    await expect(form).toBeVisible();

    // THE DAY IS TYPED IN HALF INTO THE EMPTY CONTROL - the control is cleared
    // first and ONE digit is typed: the browser fires NO input event for it.
    await partialDayFromEmpty(page, form.locator('input[name="expiry_date"]'), true);

    // THE TAB GOES AWAY AND COMES BACK - the screen is painted again and the
    // first Save may NOT write a NULL over the day of the document.
    await theDayIsRefusedAfterTheRepaintOfTheTab(
      page,
      state,
      form,
      'expiry_date',
      () => theUpdatesOfTheDocuments(state),
    );

    // NOTHING WENT OUT AT ALL - not a row and not an object.
    expect(theInsertsOfTheDocuments(state)).toEqual([]);
    expect(theUpdatesOfTheDocuments(state)).toEqual([]);
    expect(storageUploadCallsOf(state)).toEqual([]);

    // THE ROW OF THE FAKE STILL HOLDS THE DAY THAT IT HELD.
    expect(theRowOfTheState(state, DOCUMENT_UI6_ONE.id).expiry_date).toBe('2027-01-01');

    // THE CONTROL OF THE CONTINUATION - the reader writes the day IN FULL.
    await form.locator('input[name="expiry_date"]').fill('2028-02-02');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => theUpdatesOfTheDocuments(state).length).toBe(1);

    const body = theRowOfTheBody(theUpdatesOfTheDocuments(state)[0]);

    // THE UPDATE IS THE DAY THAT THE READER WROTE.
    expect(body.expiry_date).toBe('2028-02-02');
  });

  test('PR22-D10: the metadata of the document that is EDITED (another field was typed)', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTheSection(page);

    const onScreen = theRowOfTheDocument(page, PDF_OF_UI6.name);

    await onScreen.getByRole('button', { name: /^edit metadata$/i }).click();

    const form = theFormOfTheEdit(page, DOCUMENT_UI6_ONE.id);

    await expect(form).toBeVisible();

    // ANOTHER FIELD OF THE DOCUMENT - the reader typed it as well.
    await form.locator('[name="document_type"]').fill('E2E UI6 Roadworthy certificate PAINTED');

    // THE DAY IS TYPED IN HALF INTO THE EMPTY CONTROL - the control is cleared
    // first and ONE digit is typed: the browser fires NO input event for it.
    await partialDayFromEmpty(page, form.locator('input[name="expiry_date"]'), true);

    // THE TAB GOES AWAY AND COMES BACK - the screen is painted again and the
    // first Save may NOT write a NULL over the day of the document.
    await theDayIsRefusedAfterTheRepaintOfTheTab(
      page,
      state,
      form,
      'expiry_date',
      () => theUpdatesOfTheDocuments(state),
    );

    // NOTHING WENT OUT AT ALL - not a row and not an object.
    expect(theInsertsOfTheDocuments(state)).toEqual([]);
    expect(theUpdatesOfTheDocuments(state)).toEqual([]);
    expect(storageUploadCallsOf(state)).toEqual([]);

    // THE ROW OF THE FAKE STILL HOLDS THE DAY THAT IT HELD.
    expect(theRowOfTheState(state, DOCUMENT_UI6_ONE.id).expiry_date).toBe('2027-01-01');
    expect(theRowOfTheState(state, DOCUMENT_UI6_ONE.id).document_type).toBe(
      'E2E UI6 Roadworthy certificate',
    );

    // THE CONTROL OF THE CONTINUATION - the reader writes the day IN FULL.
    await form.locator('input[name="expiry_date"]').fill('2028-02-02');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => theUpdatesOfTheDocuments(state).length).toBe(1);

    const body = theRowOfTheBody(theUpdatesOfTheDocuments(state)[0]);

    // THE UPDATE IS THE DAY THAT THE READER WROTE AND THE FIELD THAT HE TYPED.
    expect(body.expiry_date).toBe('2028-02-02');
    expect(body.document_type).toBe('E2E UI6 Roadworthy certificate PAINTED');
  });

  test('PR22-D10: the document that is ADDED (no other field was typed)', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTheSection(page);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);

    await expect(form).toBeVisible();

    // THE FIELDS THAT THE FORM NEEDS TO BE GOOD.
    await form.locator('[name="document_type"]').fill('E2E UI6 Repainted Expiry');
    await form.locator('[name="association"]').selectOption({ label: 'Transporter' });
    await chooseTheFile(form, PDF_OF_UI6);

    // THE DAY IS TYPED IN HALF INTO THE EMPTY CONTROL - the control was empty
    // and ONE digit is typed: the browser fires NO input event for it.
    await partialDayFromEmpty(page, form.locator('input[name="expiry_date"]'), false);

    // THE TAB GOES AWAY AND COMES BACK - the screen is painted again and the
    // first Save may NOT write a row with NO day and upload its object.
    await theDayIsRefusedAfterTheRepaintOfTheTab(
      page,
      state,
      form,
      'expiry_date',
      () => theInsertsOfTheDocuments(state),
    );

    // NOTHING WENT OUT AT ALL - not a row and not an object.
    expect(theInsertsOfTheDocuments(state)).toEqual([]);
    expect(theUpdatesOfTheDocuments(state)).toEqual([]);
    expect(storageUploadCallsOf(state)).toEqual([]);

    // THE CONTROL OF THE CONTINUATION - the reader writes the day IN FULL.
    await form.locator('input[name="expiry_date"]').fill('2028-02-02');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => theInsertsOfTheDocuments(state).length).toBe(1);
    await expect.poll(() => storageUploadCallsOf(state).length).toBe(1);

    const body = theRowOfTheBody(theInsertsOfTheDocuments(state)[0]);

    // THE DAY THAT THE READER WROTE IS THE DAY THAT WENT OUT - and the row
    // that is written is a NEW row with a NEW id.
    expect(body.expiry_date).toBe('2028-02-02');
    expect(String(body.id)).not.toBe(DOCUMENT_UI6_ONE.id);
  });

  test('PR22-D10: the document that is ADDED (another field was typed)', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTheSection(page);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);

    await expect(form).toBeVisible();

    // THE FIELDS THAT THE FORM NEEDS TO BE GOOD.
    await form.locator('[name="document_type"]').fill('E2E UI6 Repainted Expiry');
    await form.locator('[name="association"]').selectOption({ label: 'Transporter' });
    await chooseTheFile(form, PDF_OF_UI6);

    // ANOTHER FIELD OF THE DOCUMENT - the reader typed it as well.
    await form.locator('[name="original_filename"]').fill('e2e-ui6-painted.pdf');

    // THE DAY IS TYPED IN HALF INTO THE EMPTY CONTROL - the control was empty
    // and ONE digit is typed: the browser fires NO input event for it.
    await partialDayFromEmpty(page, form.locator('input[name="expiry_date"]'), false);

    // THE TAB GOES AWAY AND COMES BACK - the screen is painted again and the
    // first Save may NOT write a row with NO day and upload its object.
    await theDayIsRefusedAfterTheRepaintOfTheTab(
      page,
      state,
      form,
      'expiry_date',
      () => theInsertsOfTheDocuments(state),
    );

    // NOTHING WENT OUT AT ALL - not a row and not an object.
    expect(theInsertsOfTheDocuments(state)).toEqual([]);
    expect(theUpdatesOfTheDocuments(state)).toEqual([]);
    expect(storageUploadCallsOf(state)).toEqual([]);

    // THE CONTROL OF THE CONTINUATION - the reader writes the day IN FULL.
    await form.locator('input[name="expiry_date"]').fill('2028-02-02');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => theInsertsOfTheDocuments(state).length).toBe(1);
    await expect.poll(() => storageUploadCallsOf(state).length).toBe(1);

    const body = theRowOfTheBody(theInsertsOfTheDocuments(state)[0]);

    // THE DAY THAT THE READER WROTE IS THE DAY THAT WENT OUT - and the row
    // that is written is a NEW row with a NEW id and the name that he typed.
    expect(body.expiry_date).toBe('2028-02-02');
    expect(body.original_filename).toBe('e2e-ui6-painted.pdf');
    expect(String(body.id)).not.toBe(DOCUMENT_UI6_ONE.id);
  });

  test('PR22-D10: the REPLACEMENT of a document (no other field was typed)', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTheSection(page);

    const rowsBefore = state.complianceDocuments.length;

    const onScreen = theRowOfTheDocument(page, PDF_OF_UI6.name);

    await onScreen.getByRole('button', { name: /^replace document$/i }).click();

    const form = theFormOfTheReplace(page, DOCUMENT_UI6_ONE.id);

    await expect(form).toBeVisible();

    // THE FIELDS THAT THE FORM NEEDS TO BE GOOD.
    await fillTheDocument(form, 'E2E UI6 Roadworthy certificate Replaced', 'Transporter', '');
    await chooseTheFile(form, PDF_OF_UI6_TWO);

    // THE DAY IS TYPED IN HALF INTO THE EMPTY CONTROL - the control is cleared
    // first and ONE digit is typed: the browser fires NO input event for it.
    await partialDayFromEmpty(page, form.locator('input[name="expiry_date"]'), true);

    // THE TAB GOES AWAY AND COMES BACK - the screen is painted again and the
    // first Save may NOT write a row with NO day and upload its object.
    await theDayIsRefusedAfterTheRepaintOfTheTab(
      page,
      state,
      form,
      'expiry_date',
      () => theInsertsOfTheDocuments(state),
    );

    // NOTHING WENT OUT AT ALL - not a row and not an object.
    expect(theInsertsOfTheDocuments(state)).toEqual([]);
    expect(theUpdatesOfTheDocuments(state)).toEqual([]);
    expect(storageUploadCallsOf(state)).toEqual([]);

    // THE OLD ROW IS STILL THE ROW THAT IT WAS - with its own day.
    expect(state.complianceDocuments.length).toBe(rowsBefore);
    expect(theRowOfTheState(state, DOCUMENT_UI6_ONE.id).expiry_date).toBe('2027-01-01');

    // THE CONTROL OF THE CONTINUATION - the reader writes the day IN FULL.
    await form.locator('input[name="expiry_date"]').fill('2028-02-02');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => theInsertsOfTheDocuments(state).length).toBe(1);
    await expect.poll(() => storageUploadCallsOf(state).length).toBe(1);

    const body = theRowOfTheBody(theInsertsOfTheDocuments(state)[0]);

    // THE DAY THAT THE READER WROTE IS THE DAY THAT WENT OUT - and the row
    // that is written is a NEW row with a NEW id.
    expect(body.expiry_date).toBe('2028-02-02');
    expect(String(body.id)).not.toBe(DOCUMENT_UI6_ONE.id);
  });

  test('PR22-D10: the REPLACEMENT of a document (another field was typed)', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openTheSection(page);

    const rowsBefore = state.complianceDocuments.length;

    const onScreen = theRowOfTheDocument(page, PDF_OF_UI6.name);

    await onScreen.getByRole('button', { name: /^replace document$/i }).click();

    const form = theFormOfTheReplace(page, DOCUMENT_UI6_ONE.id);

    await expect(form).toBeVisible();

    // THE FIELDS THAT THE FORM NEEDS TO BE GOOD.
    await fillTheDocument(form, 'E2E UI6 Roadworthy certificate Replaced', 'Transporter', '');
    await chooseTheFile(form, PDF_OF_UI6_TWO);

    // ANOTHER FIELD OF THE DOCUMENT - the reader typed it as well.
    await form.locator('[name="original_filename"]').fill('e2e-ui6-replacement-painted.pdf');

    // THE DAY IS TYPED IN HALF INTO THE EMPTY CONTROL - the control is cleared
    // first and ONE digit is typed: the browser fires NO input event for it.
    await partialDayFromEmpty(page, form.locator('input[name="expiry_date"]'), true);

    // THE TAB GOES AWAY AND COMES BACK - the screen is painted again and the
    // first Save may NOT write a row with NO day and upload its object.
    await theDayIsRefusedAfterTheRepaintOfTheTab(
      page,
      state,
      form,
      'expiry_date',
      () => theInsertsOfTheDocuments(state),
    );

    // NOTHING WENT OUT AT ALL - not a row and not an object.
    expect(theInsertsOfTheDocuments(state)).toEqual([]);
    expect(theUpdatesOfTheDocuments(state)).toEqual([]);
    expect(storageUploadCallsOf(state)).toEqual([]);

    // THE OLD ROW IS STILL THE ROW THAT IT WAS - with its own day.
    expect(state.complianceDocuments.length).toBe(rowsBefore);
    expect(theRowOfTheState(state, DOCUMENT_UI6_ONE.id).expiry_date).toBe('2027-01-01');

    // THE CONTROL OF THE CONTINUATION - the reader writes the day IN FULL.
    await form.locator('input[name="expiry_date"]').fill('2028-02-02');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => theInsertsOfTheDocuments(state).length).toBe(1);
    await expect.poll(() => storageUploadCallsOf(state).length).toBe(1);

    const body = theRowOfTheBody(theInsertsOfTheDocuments(state)[0]);

    // THE DAY THAT THE READER WROTE IS THE DAY THAT WENT OUT - and the row
    // that is written is a NEW row with a NEW id and the name that he typed.
    expect(body.expiry_date).toBe('2028-02-02');
    expect(body.original_filename).toBe('e2e-ui6-replacement-painted.pdf');
    expect(String(body.id)).not.toBe(DOCUMENT_UI6_ONE.id);
  });
});
