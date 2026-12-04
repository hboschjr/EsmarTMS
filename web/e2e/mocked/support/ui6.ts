import { expect, type Locator, type Page } from '@playwright/test';

import {
  USER_ID,
  type MockComplianceDocument,
  type MockDriver,
  type MockState,
  type MockStorageObject,
  type MockTransporter,
  type MockVehicle,
} from './supabase-mock';
import { openTransporter } from './ui5';

// ---------------------------------------------------------------------------
// THE HELPERS OF THE SPECS OF UI-6 - THE COMPLIANCE DOCUMENTS.
//
// THE CONTRACT OF THE INTERFACE OF UI-6
//
//   the documents live in a SECTION of the detail of a transporter,
//   /transporters/<uuid>, below the trucks and the drivers: there is no route
//   and no nav item of their own; the heading of the section is an h2 that
//   says 'Compliance documents' and the documents are TABLE ROWS under it;
//
//   the buttons are exactly 'Add document', 'Edit metadata',
//   'Replace document', 'Retry upload', 'Open', 'Save' and 'Cancel';
//
//   the forms carry data-form = compliance-create |
//   compliance-edit:<document id> | compliance-replace:<document id> |
//   compliance-retry:<document id>;
//
//   the fields of the forms carry the names of the columns of the database:
//     document_type, expiry_date and original_filename - and the association
//     is ONE pick-list of the name 'association' whose options are the literal
//     'Transporter', the registrations of the trucks of this transporter and
//     the full names of the drivers of this transporter;
//
//   the file is chosen in the ONLY input of the type file of the form;
//
//   the state of a document is the literal text 'File available',
//   'Upload needed' or 'File state unknown';
//
//   every form is sent with the button that says 'Save' - the retry is sent
//   with the button that says 'Retry upload';
//
//   a refusal of the database and a refusal of Storage are shown in a box
//   with the role 'alert';
//
//   the expiry control is the text date control of UI-5 (a partial date is
//   typed as '2026-12') and the stored day is shown as the literal
//   YYYY-MM-DD - never through a timezone of the browser;
//
//   'Open' is a link with target="_blank" and rel="noopener noreferrer"
//   whose href is the validated signed URL.
//
// THE ORDER OF THE ROWS
//   The rows of the section are the newest created_at first and then the id
//   ASCENDING - the natural tiebreak of a read that asks for created_at.desc,
//   and the order that the fake answers when the read asks for no order at
//   all.  The read of the interface has to ASK for it:
//     order=created_at.desc,id.asc
//
// THE FIXTURES
//   The rows of the tests of UI-6 are their own rows - they are added to the
//   state of the fake by the test that needs them, so that the rows of the
//   tests of UI-2a, of UI-4b and of UI-5 stay exactly as they are.
//
// NOTHING IS A REAL DOCUMENT
//   Every name, every code and every file of these fixtures belongs to the
//   domain example.test and to no one at all: the files are a handful of bytes
//   that carry the magic number of their type and nothing else.
// ---------------------------------------------------------------------------

/** The dash of a value that is not there - the dash of src/format.ts. */
export const DASH = '-';

/** The bucket of the documents - it is private and it is fixed. */
export const BUCKET = 'onboarding-documents';

/** The heading of the section of the documents. */
export const SECTION = 'Compliance documents';

/** The state of a document whose object is in the bucket. */
export const FILE_AVAILABLE = 'File available';

/** The state of a document whose object is NOT in the bucket. */
export const UPLOAD_NEEDED = 'Upload needed';

/** The state of a document whose folder could not be listed. */
export const STATE_UNKNOWN = 'File state unknown';

/** The wording of a write that changed no row. */
export const NO_CHANGE = 'No change was saved.';

/** The refusal of a document type that is blank - decision E8. */
export const DOCUMENT_TYPE_REFUSAL = 'The document type may not be empty.';

/** The refusal of a file that is neither a PDF nor a PNG - decision E8. */
export const FILE_TYPE_REFUSAL = 'Choose a PDF or PNG file.';

/** The refusal of a file without a byte - decision E8. */
export const FILE_EMPTY_REFUSAL = 'The file may not be empty.';

/** The refusal of a file of more than 5 MiB - decision E8. */
export const FILE_SIZE_REFUSAL = 'The file may be at most 5 MiB.';

/** The refusal of a day that was typed in half - decision E8. */
export const EXPIRY_REFUSAL = 'Enter the date in full, or clear the field.';

/** The size of the biggest file that the interface takes - 5 MiB, inclusive. */
export const FIVE_MEBIBYTES = 5 * 1024 * 1024;

/** The name of the form of the add of a document. */
export const FORM = {
  add: 'form[data-form="compliance-create"]',
} as const;

/** The form of the edit of the metadata of ONE document. */
export function editForm(id: string): string {
  return `form[data-form="compliance-edit:${id}"]`;
}

/** The form of the replacement of ONE document. */
export function replaceForm(id: string): string {
  return `form[data-form="compliance-replace:${id}"]`;
}

/** The form of the retry of the upload of ONE document. */
export function retryForm(id: string): string {
  return `form[data-form="compliance-retry:${id}"]`;
}

/** The form of the add of a document. */
export function theFormOfTheAdd(page: Page): Locator {
  return page.locator(FORM.add);
}

/** The form of the edit of the metadata of ONE document. */
export function theFormOfTheEdit(page: Page, id: string): Locator {
  return page.locator(editForm(id));
}

/** The form of the replacement of ONE document. */
export function theFormOfTheReplace(page: Page, id: string): Locator {
  return page.locator(replaceForm(id));
}

/** The form of the retry of the upload of ONE document. */
export function theFormOfTheRetry(page: Page, id: string): Locator {
  return page.locator(retryForm(id));
}

/**
 * The row of a document of the screen - the row that holds the words.
 *
 * @param page  the page of the browser
 * @param words the words that the row holds - the filename of the document
 * @returns the row
 */
export function theRowOfTheDocument(page: Page, words: string): Locator {
  return page.getByRole('row').filter({ hasText: words });
}

// ---------------------------------------------------------------------------
// THE FILES OF THE TESTS - a handful of bytes and the magic number of the type
// ---------------------------------------------------------------------------

/** A file of a test - a name, a type and the bytes of it. */
export interface TheFile {
  /** The name of the file - it is stored literally. */
  name: string;
  /** The type of the file. */
  mimeType: string;
  /** The bytes of the file. */
  bytes: Buffer;
}

/**
 * The bytes of a tiny PDF - the magic number and a mark of the test.
 *
 *   It is NOT a real document and it holds nothing of anybody.
 *
 * @param mark the mark of the test
 * @returns the bytes of the file
 */
export function theBytesOfAPdf(mark: string): Buffer {
  return Buffer.from(`%PDF-1.4\n% ${mark}\n%%EOF\n`, 'utf8');
}

/**
 * The bytes of a tiny PNG - the magic number and a mark of the test.
 *
 *   It is NOT a real picture and it holds nothing of anybody.
 *
 * @param mark the mark of the test
 * @returns the bytes of the file
 */
export function theBytesOfAPng(mark: string): Buffer {
  const magic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  return Buffer.concat([magic, Buffer.from(mark, 'utf8')]);
}

/** The PDF of the tests - the file of the document of the transporter. */
export const PDF_OF_UI6: TheFile = {
  name: 'e2e-ui6-roadworthy.pdf',
  mimeType: 'application/pdf',
  bytes: theBytesOfAPdf('e2e ui6 roadworthy'),
};

/** The PNG of the tests - the file of the document of the driver. */
export const PNG_OF_UI6: TheFile = {
  name: 'e2e-ui6-driver-licence.png',
  mimeType: 'image/png',
  bytes: theBytesOfAPng('e2e ui6 driver licence'),
};

/** The second PDF of the tests - the file of the replacement. */
export const PDF_OF_UI6_TWO: TheFile = {
  name: 'e2e-ui6-replacement.pdf',
  mimeType: 'application/pdf',
  bytes: theBytesOfAPdf('e2e ui6 replacement'),
};

/** A file that is neither a PDF nor a PNG - the file that is refused. */
export const TEXT_OF_UI6: TheFile = {
  name: 'e2e-ui6-notes.txt',
  mimeType: 'text/plain',
  bytes: Buffer.from('e2e ui6 notes of the test', 'utf8'),
};

/** A file without a byte - the file that is refused. */
export const EMPTY_OF_UI6: TheFile = {
  name: 'e2e-ui6-empty.pdf',
  mimeType: 'application/pdf',
  bytes: Buffer.alloc(0),
};

/** A file of 5 MiB and one byte - the file that is refused. */
export const TOO_BIG_OF_UI6: TheFile = {
  name: 'e2e-ui6-too-big.pdf',
  mimeType: 'application/pdf',
  bytes: Buffer.alloc(FIVE_MEBIBYTES + 1, 0x41),
};

/** A file whose name tries to be an element - the name is stored as text. */
export const MARKUP_NAME_OF_UI6: TheFile = {
  name: '<img src=x onerror=window.__xss=1>.pdf',
  mimeType: 'application/pdf',
  bytes: theBytesOfAPdf('e2e ui6 markup name'),
};

// ---------------------------------------------------------------------------
// THE ROWS OF THE TESTS
// ---------------------------------------------------------------------------

/** The transporter of the tests of UI-6. */
export const TRANSPORTER_UI6_ONE: MockTransporter = {
  id: '66666666-6666-4666-8666-000000000006',
  name: 'E2E UI6 Transporter Alpha',
  sage_code: 'E2EUI6A',
  sage_name: 'E2E UI6 Transporter Alpha',
  registration_number: 'E2E UI6 REG A',
  vat_number: 'E2E UI6 VAT A',
  address: 'E2E UI6 Address A',
  status: 'draft',
  approved_by: null,
  approved_at: null,
  payment_schedule: null,
  payment_schedule_confirmed_by: null,
  payment_schedule_confirmed_at: null,
  created_by: USER_ID,
  created_at: '2026-12-03T07:00:00.000Z',
};

/** The truck of the tests - the association of the second document. */
export const TRUCK_UI6_ONE: MockVehicle = {
  id: '77777777-7777-4777-8777-000000000007',
  transporter_id: TRANSPORTER_UI6_ONE.id,
  registration: 'E2E UI6 TRUCK 01',
  git_policy_number: 'E2E-GIT-UI6-001',
  git_insurer: 'E2E UI6 Insurer',
  git_cover_limit_zar: '500000.00',
  git_expiry: '2027-03-01',
  git_contingent_expiry: null,
  driver_licence_expiry: null,
  created_by: USER_ID,
  created_at: '2026-12-03T07:00:00.000Z',
};

/** The driver of the tests - the association of the third document. */
export const DRIVER_UI6_ONE: MockDriver = {
  id: '88888888-8888-4888-8888-000000000008',
  transporter_id: TRANSPORTER_UI6_ONE.id,
  full_name: 'E2E UI6 Driver Alpha',
  licence_number: 'E2E-LIC-UI6-001',
  licence_expiry: '2027-06-01',
  phone: '0800000006',
  created_by: USER_ID,
  created_at: '2026-12-03T07:00:00.000Z',
};

/** The folder of the documents of the transporter of the tests. */
export const FOLDER_OF_UI6 = `transporters/${TRANSPORTER_UI6_ONE.id}/compliance`;

/**
 * The first document - of the transporter itself, with an object.
 *
 *   THE DAY OF THE EXPIRY IS A DAY
 *     2027-01-01 is stored and shown literally: a browser that passed it
 *     through a timezone of the west would show 2026-12-31.
 */
export const DOCUMENT_UI6_ONE: MockComplianceDocument = {
  id: '99999999-9999-4999-8999-000000000011',
  transporter_id: TRANSPORTER_UI6_ONE.id,
  vehicle_id: null,
  driver_id: null,
  document_type: 'E2E UI6 Roadworthy certificate',
  expiry_date: '2027-01-01',
  bucket_id: BUCKET,
  object_name: `${FOLDER_OF_UI6}/99999999-9999-4999-8999-000000000011`,
  original_filename: PDF_OF_UI6.name,
  uploaded_by: USER_ID,
  uploaded_at: '2026-12-03T10:00:00.000Z',
  created_by: USER_ID,
  created_at: '2026-12-03T10:00:00.000Z',
};

/**
 * The second document - of the truck, WITHOUT an object and without a day.
 *
 *   It carries the SAME created_at as the first document: the two rows prove
 *   the second half of the order, the id descending.
 */
export const DOCUMENT_UI6_TWO: MockComplianceDocument = {
  id: '99999999-9999-4999-8999-000000000012',
  transporter_id: TRANSPORTER_UI6_ONE.id,
  vehicle_id: TRUCK_UI6_ONE.id,
  driver_id: null,
  document_type: 'E2E UI6 Truck licence',
  expiry_date: null,
  bucket_id: BUCKET,
  object_name: `${FOLDER_OF_UI6}/99999999-9999-4999-8999-000000000012`,
  original_filename: 'e2e-ui6-truck-licence.pdf',
  uploaded_by: USER_ID,
  uploaded_at: '2026-12-03T10:00:00.000Z',
  created_by: USER_ID,
  created_at: '2026-12-03T10:00:00.000Z',
};

/** The third document - of the driver, with an object and the oldest row. */
export const DOCUMENT_UI6_THREE: MockComplianceDocument = {
  id: '99999999-9999-4999-8999-000000000013',
  transporter_id: TRANSPORTER_UI6_ONE.id,
  vehicle_id: null,
  driver_id: DRIVER_UI6_ONE.id,
  document_type: 'E2E UI6 Driver licence',
  expiry_date: '2026-12-31',
  bucket_id: BUCKET,
  object_name: `${FOLDER_OF_UI6}/99999999-9999-4999-8999-000000000013`,
  original_filename: PNG_OF_UI6.name,
  uploaded_by: USER_ID,
  uploaded_at: '2026-12-01T10:00:00.000Z',
  created_by: USER_ID,
  created_at: '2026-12-01T10:00:00.000Z',
};

/**
 * The object of a document of the fake - the bytes that the upload carried.
 *
 * @param document    the row of the document
 * @param bytes       the bytes of the object
 * @param contentType the type of the part of the upload
 * @returns the object
 */
export function anObjectOf(
  document: MockComplianceDocument,
  bytes: Uint8Array,
  contentType: string,
): MockStorageObject {
  return {
    bucket: BUCKET,
    name: document.object_name,
    contentType,
    bytes,
    size: bytes.byteLength,
    createdAt: document.uploaded_at,
    uploadedBy: document.uploaded_by,
  };
}

/**
 * Puts the rows of the tests of UI-6 into the state of the fake.
 *
 *   The first and the third document HAVE an object: their state is
 *   'File available'.  The second document has NO object: its state is
 *   'Upload needed'.
 *
 * @param state the state of the fake
 * @returns the state
 */
export function withUi6Rows(state: MockState): MockState {
  state.transporters = [...state.transporters, { ...TRANSPORTER_UI6_ONE }];
  state.vehicles = [...state.vehicles, { ...TRUCK_UI6_ONE }];
  state.drivers = [...state.drivers, { ...DRIVER_UI6_ONE }];
  state.complianceDocuments = [
    ...state.complianceDocuments,
    { ...DOCUMENT_UI6_ONE },
    { ...DOCUMENT_UI6_TWO },
    { ...DOCUMENT_UI6_THREE },
  ];
  state.storageObjects = [
    ...state.storageObjects,
    anObjectOf(DOCUMENT_UI6_ONE, PDF_OF_UI6.bytes, PDF_OF_UI6.mimeType),
    anObjectOf(DOCUMENT_UI6_THREE, PNG_OF_UI6.bytes, PNG_OF_UI6.mimeType),
  ];

  return state;
}

/**
 * How many documents the test of the pagination puts into the folder.
 *
 *   It is more than the page of the list of the fake (the fake answers 100
 *   entries when the caller asks for no limit) and more than any page that an
 *   interface of a folder would ask for: the app has to read a SECOND page.
 */
export const MANY_DOCUMENTS_OF_UI6 = 120;

/** The words that every row of the documents of the pagination carries. */
export const THE_TYPE_OF_THE_PAGES = 'E2E UI6 Page';

/**
 * Puts MANY documents with an object into the folder of the transporter.
 *
 *   Every document has its own row and its own object, so that the list of the
 *   folder answers them all - and so that the screen may show them all as
 *   'File available'.
 *
 * @param state the state of the fake
 * @param count how many documents - MANY_DOCUMENTS_OF_UI6 by default
 * @returns the state
 */
export function withManyDocumentsOfUi6(
  state: MockState,
  count: number = MANY_DOCUMENTS_OF_UI6,
): MockState {
  const rows: MockComplianceDocument[] = [];
  const objects: MockStorageObject[] = [];

  for (let index = 0; index < count; index += 1) {
    const id = `99999999-9999-4999-8999-00000000${(1000 + index).toString(16).padStart(4, '0')}`;
    const row: MockComplianceDocument = {
      id,
      transporter_id: TRANSPORTER_UI6_ONE.id,
      vehicle_id: null,
      driver_id: null,
      document_type: `${THE_TYPE_OF_THE_PAGES} ${index + 1}`,
      expiry_date: '2027-09-01',
      bucket_id: BUCKET,
      object_name: `${FOLDER_OF_UI6}/${id}`,
      original_filename: `e2e-ui6-page-${index + 1}.pdf`,
      uploaded_by: USER_ID,
      uploaded_at: '2026-12-02T10:00:00.000Z',
      created_by: USER_ID,
      created_at: '2026-12-02T10:00:00.000Z',
    };

    rows.push(row);
    objects.push(anObjectOf(row, PDF_OF_UI6.bytes, PDF_OF_UI6.mimeType));
  }

  state.complianceDocuments = [...state.complianceDocuments, ...rows];
  state.storageObjects = [...state.storageObjects, ...objects];

  return state;
}

// ---------------------------------------------------------------------------
// THE STEPS OF THE READER
// ---------------------------------------------------------------------------

/**
 * Opens the detail of the transporter of the tests and waits for the section.
 *
 * @param page the page of the browser
 */
export async function openTheSection(page: Page): Promise<void> {
  await openTransporter(page, TRANSPORTER_UI6_ONE);

  await expect(page.getByRole('heading', { name: SECTION, level: 2 })).toBeVisible();
}

/**
 * Chooses a file in the ONLY input of the type file of a form.
 *
 * @param form the form of the document
 * @param file the file of the test
 */
export async function chooseTheFile(form: Locator, file: TheFile): Promise<void> {
  await form.locator('input[type="file"]').setInputFiles({
    name: file.name,
    mimeType: file.mimeType,
    buffer: file.bytes,
  });
}

/**
 * Fills the form of a document - the type, the association and the day.
 *
 * @param form         the form of the document
 * @param documentType the type that the reader types - '' leaves it alone
 * @param association  the option of the pick-list - '' leaves it alone
 * @param expiry       the day that the reader types - '' leaves it alone
 */
export async function fillTheDocument(
  form: Locator,
  documentType: string,
  association: string,
  expiry: string,
): Promise<void> {
  if (documentType !== '') await form.locator('[name="document_type"]').fill(documentType);
  if (association !== '') {
    await form.locator('[name="association"]').selectOption({ label: association });
  }
  if (expiry !== '') await form.locator('[name="expiry_date"]').fill(expiry);
}

/**
 * Adds a document through the interface and waits for it.
 *
 *   THE BARRIER - the test goes on when the form is gone and the row of the
 *   document is on the screen: the requests of the add are in the log of the
 *   fake before the log is read.
 *
 * @param page   the page of the browser
 * @param wanted the type, the association, the day and the file
 */
export async function addADocument(
  page: Page,
  wanted: {
    documentType: string;
    association: string;
    expiry: string;
    file: TheFile;
  },
): Promise<void> {
  await page.getByRole('button', { name: /^add document$/i }).click();

  const form = theFormOfTheAdd(page);

  await expect(form).toBeVisible();

  await fillTheDocument(form, wanted.documentType, wanted.association, wanted.expiry);
  await chooseTheFile(form, wanted.file);

  await form.getByRole('button', { name: /^save$/i }).click();

  await expect(form).toHaveCount(0);
  await expect(theRowOfTheDocument(page, wanted.file.name)).toBeVisible();
}

/**
 * The types of the documents of the screen, in the order of the rows.
 *
 * @param page  the page of the browser
 * @param types the types that the test looks for
 * @returns the types, in the order of the rows that hold them
 */
export async function theTypesOfTheRows(page: Page, types: readonly string[]): Promise<string[]> {
  const rows = await page.getByRole('row').allTextContents();
  const found: string[] = [];

  for (const row of rows) {
    for (const type of types) {
      if (row.includes(type)) found.push(type);
    }
  }

  return found;
}
