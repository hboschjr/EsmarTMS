import {
  expect,
  test,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test';

// ---------------------------------------------------------------------------
// The end-to-end tests of UI-6 - the compliance documents of a transporter and
// their private objects.
//
// THEY RUN AGAINST THE PREVIEW, NOT IN CI: they need a real Supabase Auth (the
// build project of Supabase, synthetic data only) and the preview of the
// interface.  Tommy runs them by hand against the preview with the
// credentials of the environment.
//
// THE ENVIRONMENT - the ONLY variables that are read:
//   E2E_BASE_URL                            the address of the preview
//   E2E_<ROLE>_EMAIL / E2E_<ROLE>_PASSWORD   the test user of a role
//   with ROLE in OPERATIONS, MANAGEMENT, FINANCE, ADMINISTRATION
//   E2E_SUPABASE_URL                        the address of the project - PUBLIC
//   E2E_SUPABASE_ANON_KEY                   the public key of the project
//
// A test whose variables are missing SKIPS itself.  No credential is ever
// printed, no credential is ever written to a file and no signed URL ever
// leaves the browser.
//
// THE CONTRACT OF THE INTERFACE - the same contract as the mocked tests:
//   * the documents live in the section 'Compliance documents' of the detail
//     of a transporter, /transporters/<uuid>, under the trucks and the
//     drivers - there is no route and no nav item of their own;
//   * the buttons are 'Add document', 'Edit metadata', 'Replace document',
//     'Retry upload', 'Open', 'Save' and 'Cancel';
//   * the forms carry data-form = compliance-create |
//     compliance-edit:<id> | compliance-replace:<id> | compliance-retry:<id>;
//   * the fields of the forms carry the names of the columns of the database:
//     document_type, expiry_date and original_filename - and the association
//     is ONE pick-list of the name 'association' whose options are
//     'Transporter', the registrations of the trucks of this transporter and
//     the names of the drivers of this transporter;
//   * the file is chosen in the only input of the type file of the form;
//   * the state of a document is the text 'File available' or the text
//     'Upload needed';
//   * every form is sent with the button that says "Save" - the retry is sent
//     with the button that says "Retry upload";
//   * the refusal of the database and the refusal of Storage are shown in a
//     box with the role "alert".
//
// THE SEED
//   The rows of the tests are the rows of the scenario 'E2E ui6 compliance' of
//   web/e2e/seed.sql - a SYNTHETIC transporter with ONE truck, with ONE driver
//   and with ONE row of a document that has NO object:
//     the transporter  e6e00000-0000-4000-8000-000000000001
//     the truck        e6e00000-0000-4000-8000-000000000002
//     the driver       e6e00000-0000-4000-8000-000000000003
//     the document     e6e00000-0000-4000-8000-000000000004
//   The names of the rows and the words of the row of the document are read
//   from the project itself, so that the assertions hold whatever the seed
//   called them.
//
// THE TESTS ARE REPEATABLE
//   Every row that a test creates carries the moment of the run in its type
//   and in its filename: a second run on the same data never fights with the
//   first one.  The tests never delete anything and they never overwrite an
//   object: the forbidden attempts are ATTEMPTS that have to be refused.
//
// THE ROWS OF THE DATABASE ARE READ WITH THE SESSION OF THE READER
//   The proofs of the RLS and of the server-stamped fields talk to PostgREST
//   from INSIDE the browser with the session of the reader.
//
// THE FORBIDDEN ATTEMPTS GO OUT WITH THE REQUEST CONTEXT OF THE PAGE
//   A direct POST, PATCH or DELETE of a row and a direct upload or removal of
//   an object are sent with page.request and with the token of the session of
//   the page.  The token is read into the test and it is NEVER printed, never
//   written and never part of a message of an assertion.
//
// THE TWO REFUSALS OF THE DATABASE - THEY ARE NOT THE SAME
//   The INSERT of a reader is refused with the WORDS of the policy: the
//   policy of the insert restricts with WITH CHECK, and the answer of
//   PostgREST is HTTP 403 with the code 42501.
//
//   The UPDATE of a reader is refused SILENTLY: the policy of the update
//   restricts with USING, so the row of a reader is NOT in the set of the rows
//   that the update may touch.  The update touches NOTHING and the answer of
//   PostgREST is HTTP 200 with an empty list.
//
//   The UPDATE of an administrator that would move the association of a
//   document is refused by the trigger of the ownership: HTTP 400 and the
//   words 'compliance document refused'.
//
// THE SIGNED READ NEVER LEAVES THE BROWSER
//   The bytes of a document are read by a fetch of the page itself: the
//   address that Storage signed is made, checked and used inside the browser
//   and only the bytes come back to the test.
//
// THE LOG OF THE REQUESTS
//   A test that watches the requests of the project records the METHOD, the
//   PATH WITHOUT ITS QUERY and the body of a call of PostgREST.  No header is
//   kept - the header of the authorization carries the token - and no query
//   is kept - the query of a signed address carries the token of the read.
// ---------------------------------------------------------------------------

const ROLES = ['OPERATIONS', 'MANAGEMENT', 'FINANCE', 'ADMINISTRATION'] as const;
type Role = (typeof ROLES)[number];

/** The roles that may write the documents. */
const WRITERS: Role[] = ['ADMINISTRATION', 'MANAGEMENT'];

/** The roles that only read. */
const READERS: Role[] = ['FINANCE', 'OPERATIONS'];

/** The bucket of the documents - it is private and it is fixed. */
const BUCKET = 'onboarding-documents';

/** The id of the transporter of the seed. */
const SEED_TRANSPORTER_ID = 'e6e00000-0000-4000-8000-000000000001';

/** The id of the truck of the seed. */
const SEED_TRUCK_ID = 'e6e00000-0000-4000-8000-000000000002';

/** The id of the driver of the seed. */
const SEED_DRIVER_ID = 'e6e00000-0000-4000-8000-000000000003';

/** The id of the row of the document of the seed - a row WITHOUT an object. */
const SEED_DOCUMENT_ID = 'e6e00000-0000-4000-8000-000000000004';

/** The path of the object of the row of the seed - there is no object of it. */
const SEED_OBJECT_NAME = `transporters/${SEED_TRANSPORTER_ID}/compliance/${SEED_DOCUMENT_ID}`;

/** The state of a document whose object is in the bucket. */
const FILE_AVAILABLE = 'File available';

/** The state of a document whose object is NOT in the bucket. */
const UPLOAD_NEEDED = 'Upload needed';

/** The refusal of a file that is neither a PDF nor a PNG - decision E8. */
const FILE_TYPE_REFUSAL = 'Choose a PDF or PNG file.';

/** The refusal of a file without a byte - decision E8. */
const FILE_EMPTY_REFUSAL = 'The file may not be empty.';

/** The refusal of a file of more than 5 MiB - decision E8. */
const FILE_SIZE_REFUSAL = 'The file may be at most 5 MiB.';

/** The refusal of a day that was typed in half - decision E8. */
const DAY_REFUSAL = 'Enter the date in full, or clear the field.';

/** The words of the trigger that keeps the association of a document. */
const OWNERSHIP_REFUSAL = 'compliance document refused';

/** The words of the policy that refuses the insert of a reader. */
const REFUSAL_OF_THE_INSERT = 'new row violates row-level security policy for table';

/** The size of the biggest file that the interface takes - 5 MiB, inclusive. */
const FIVE_MEBIBYTES = 5 * 1024 * 1024;

/**
 * The credentials of a role.
 *
 * @param role the role
 * @returns the credentials - empty when they are not in the environment
 */
function credentials(role: Role): { email: string; password: string } {
  return {
    email: process.env[`E2E_${role}_EMAIL`] ?? '',
    password: process.env[`E2E_${role}_PASSWORD`] ?? '',
  };
}

/** Skips the test when the credentials of the role are not in the environment. */
function skipWithout(role: Role): void {
  const { email, password } = credentials(role);

  test.skip(!email || !password, `E2E_${role}_EMAIL and E2E_${role}_PASSWORD are not set`);
}

/** Skips the test when the address of the preview is not in the environment. */
function skipWithoutPreview(): void {
  test.skip(!process.env.E2E_BASE_URL, 'E2E_BASE_URL is not set');
}

/** Skips the test when the address of the project is not in the environment. */
function skipWithoutProject(): void {
  test.skip(
    !process.env.E2E_SUPABASE_URL || !process.env.E2E_SUPABASE_ANON_KEY,
    'E2E_SUPABASE_URL and E2E_SUPABASE_ANON_KEY are not set',
  );
}

/**
 * Signs a test user in.
 *
 *   The landing of the reader is the landing of HIS role: administration
 *   lands on the customers and the other office roles on the loads.
 *
 * @param page the page of the browser
 * @param role the role
 */
async function login(page: Page, role: Role): Promise<void> {
  const { email, password } = credentials(role);

  await page.goto('/login');
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole('button', { name: /sign in|log in/i }).click();

  await expect(page).toHaveURL(/\/(loads|customers)/);
}

/**
 * A FRESH BROWSER FOR A ROLE - and what the reader of that role does in it.
 *
 *   /login sends a reader that is ALREADY signed in to the landing of his
 *   role: a role that follows another role on the SAME page would never see
 *   the form of the sign in.  Every role of a loop gets its own context of the
 *   browser, signs in there and goes away with it - no role inherits the
 *   session of another role.
 *
 * @param context the browser of the test
 * @param role    the role of the reader
 * @param body    what the reader of that role does
 */
async function withAFreshReaderOf(
  context: BrowserContext,
  role: Role,
  body: (page: Page) => Promise<void>,
): Promise<void> {
  const fresh = await context.browser()!.newContext({ baseURL: process.env.E2E_BASE_URL });

  try {
    const page = await fresh.newPage();

    await login(page, role);

    await body(page);
  } finally {
    await fresh.close();
  }
}

/**
 * The answer of a call that goes straight to the project.
 */
interface DirectAnswer {
  /** The status of the answer - 0 when the browser had no session. */
  status: number;
  /** The body of the answer, as text. */
  text: string;
}

/**
 * A call that goes straight to the database - with the session of the reader.
 *
 *   It is the way to prove the RLS of the database and the fields that the
 *   server stamps, without the interface: the buttons of the interface are
 *   presentation and never the guard of the data.
 *
 * @param page   the page of the browser
 * @param table  the table of the call
 * @param method the method of the call - POST, PATCH, DELETE or GET
 * @param query  the query of the call - the search of the address
 * @param body   the body of the call - null for a read
 * @returns the answer of the database
 */
async function callTheDatabase(
  page: Page,
  table: string,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  query: string,
  body: unknown,
): Promise<DirectAnswer> {
  return page.evaluate(
    async ({ url, anonKey, table, method, query, body }) => {
      const key = Object.keys(window.localStorage).find(
        (name) => name.startsWith('sb-') && name.endsWith('-auth-token'),
      );

      if (!key) return { status: 0, text: 'there is no session in the browser' };

      const stored = window.localStorage.getItem(key);

      if (!stored) return { status: 0, text: 'there is no session in the browser' };

      const session = JSON.parse(stored) as { access_token?: string };

      if (!session.access_token) return { status: 0, text: 'there is no token in the session' };

      const response = await fetch(`${url}/rest/v1/${table}${query}`, {
        method,
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        body: body === null ? undefined : JSON.stringify(body),
      });

      return { status: response.status, text: await response.text() };
    },
    {
      url: process.env.E2E_SUPABASE_URL as string,
      anonKey: process.env.E2E_SUPABASE_ANON_KEY as string,
      table,
      method,
      query,
      body,
    },
  );
}

/**
 * The rows of a table - read with the session of the reader.
 *
 * @param page  the page of the browser
 * @param table the table of the read
 * @param query the query of the read - the search of the address
 * @returns the rows of the answer
 */
async function rowsOfTheDatabase(
  page: Page,
  table: string,
  query: string,
): Promise<Record<string, unknown>[]> {
  const answer = await callTheDatabase(page, table, 'GET', query, null);

  expect(answer.status, `the read of ${table} answered ${answer.status}`).toBe(200);

  return JSON.parse(answer.text) as Record<string, unknown>[];
}

/**
 * The body of an answer of the database - the rows that were touched, or the
 * words of the refusal.
 *
 * @param answer the answer of the database
 * @returns the body of the answer
 */
function bodyOfTheAnswer(answer: DirectAnswer): unknown {
  try {
    return JSON.parse(answer.text);
  } catch {
    return answer.text;
  }
}

/**
 * The names of the objects that the answer of a DELETE of the Storage names.
 *
 *   The answer of the Storage server is a JSON list of the objects that were
 *   deleted - an empty list when nothing was deleted.  An answer that is not
 *   a JSON list names nothing.
 *
 * @param text  the body of the answer
 * @returns the names of the objects that the answer names
 */
function theDeletedNamesOfTheAnswer(text: string): string[] {
  let parsed: unknown;

  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }

  if (!Array.isArray(parsed)) return [];

  return parsed
    .map((entry) =>
      typeof entry === 'object' && entry !== null
        ? (entry as { name?: unknown }).name
        : undefined,
    )
    .filter((name): name is string => typeof name === 'string');
}

/**
 * The session of the reader in the browser.
 *
 *   The token is read into the test for the calls that go out with
 *   page.request.  It is never printed and it never becomes part of a message
 *   of an assertion.
 *
 * @param page the page of the browser
 * @returns the id of the user and the token - empty when there is no session
 */
async function sessionOfTheReader(page: Page): Promise<{ userId: string; token: string }> {
  return page.evaluate(() => {
    const key = Object.keys(window.localStorage).find(
      (name) => name.startsWith('sb-') && name.endsWith('-auth-token'),
    );

    if (!key) return { userId: '', token: '' };

    const stored = window.localStorage.getItem(key);

    if (!stored) return { userId: '', token: '' };

    const session = JSON.parse(stored) as { access_token?: string; user?: { id?: string } };

    return { userId: session.user?.id ?? '', token: session.access_token ?? '' };
  });
}

/**
 * A call that goes straight to the project with the request context of the
 * page - the calls that are FORBIDDEN and that have to be refused.
 *
 * @param page    the page of the browser - its session is the session of the call
 * @param path    the path of the call, from the address of the project
 * @param method  the method of the call
 * @param query   the query of the call - '' when there is none
 * @param body    the body of the call - null when there is none
 * @param headers the headers of the call - without the key and the token
 * @returns the answer of the project
 */
async function callTheProject(
  page: Page,
  path: string,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  query: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<DirectAnswer> {
  const session = await sessionOfTheReader(page);

  expect(session.token, 'the browser holds no session').not.toBe('');

  const answer = await page.request.fetch(
    `${process.env.E2E_SUPABASE_URL as string}${path}${query}`,
    {
      method,
      headers: {
        apikey: process.env.E2E_SUPABASE_ANON_KEY as string,
        Authorization: `Bearer ${session.token}`,
        ...headers,
      },
      data: body === null ? undefined : (body as string | Buffer | object),
    },
  );

  return { status: answer.status(), text: await answer.text() };
}

/**
 * A request of the project that a test watched.
 *
 *   NO HEADER AND NO QUERY: the header of the authorization and the query of
 *   a signed address carry a token and a token is never kept.
 */
interface WatchedRequest {
  /** The place of the request in the log - the first request is 0. */
  order: number;
  /** The method of the request. */
  method: string;
  /** The path of the address, WITHOUT its query. */
  path: string;
  /** The table of a call of PostgREST - '' when the request is not one. */
  table: string;
  /** The body of a call of PostgREST - null when it carries none. */
  body: unknown;
  /** The value of the header x-upsert of a call of Storage. */
  upsert: string;
}

/**
 * Watches the requests that the page sends to the project.
 *
 *   Only the requests of the address of the project are kept and only their
 *   method, their path without the query, the body of a call of PostgREST and
 *   the value of x-upsert are kept.
 *
 * @param page the page of the browser
 * @param log  the log that the requests go into
 */
function watchTheRequests(page: Page, log: WatchedRequest[]): void {
  const project = new URL(process.env.E2E_SUPABASE_URL as string);

  page.on('request', (request) => {
    const address = new URL(request.url());

    if (address.origin !== project.origin) return;

    const table = /^\/rest\/v1\/([a-z_]+)/.exec(address.pathname)?.[1] ?? '';
    const isStorage = address.pathname.startsWith('/storage/v1/');

    if (table === '' && !isStorage) return;

    let body: unknown = null;

    if (table !== '') {
      const sent = request.postData();

      if (sent !== null && sent !== '') {
        try {
          body = JSON.parse(sent);
        } catch {
          body = null;
        }
      }
    }

    log.push({
      order: log.length,
      method: request.method(),
      path: address.pathname,
      table,
      body,
      upsert: request.headers()['x-upsert'] ?? '',
    });
  });
}

/**
 * The calls of one method to one table of the log.
 *
 * @param log    the log of the requests
 * @param table  the table of the calls
 * @param method the method of the calls
 * @returns the calls
 */
function theCallsOfTheTable(
  log: WatchedRequest[],
  table: string,
  method: string,
): WatchedRequest[] {
  return log.filter((call) => call.table === table && call.method === method);
}

/**
 * The uploads of the bucket of the log - the POSTs of an object.
 *
 *   The POST that signs an address is NOT an upload: its path carries the
 *   word 'sign' before the bucket.
 *
 * @param log the log of the requests
 * @returns the uploads
 */
function theUploadsOfTheBucket(log: WatchedRequest[]): WatchedRequest[] {
  return log.filter(
    (call) => call.method === 'POST' && call.path.startsWith(`/storage/v1/object/${BUCKET}/`),
  );
}

/**
 * The body of a call of PostgREST as ONE row.
 *
 *   A body may be one row or a list of one row.
 *
 * @param call the call of the log
 * @returns the row of the body
 */
function theRowOfTheBody(call: WatchedRequest): Record<string, unknown> {
  const body = call.body;

  if (Array.isArray(body)) return (body[0] ?? {}) as Record<string, unknown>;
  if (body !== null && typeof body === 'object') return body as Record<string, unknown>;

  return {};
}

/**
 * The path of the object of a call of PostgREST.
 *
 * @param call the call of the log
 * @returns the object_name of the body, or ''
 */
function theObjectNameOf(call: WatchedRequest): string {
  return String(theRowOfTheBody(call).object_name ?? '');
}

/**
 * The bytes of a file - as the hexadecimal text of them.
 *
 * @param bytes the bytes
 * @returns the text of the bytes
 */
function hexOf(bytes: Buffer): string {
  return bytes.toString('hex');
}

/**
 * The bytes of a tiny PDF of this run.
 *
 *   It is the magic number of a PDF and a mark of the run: it is NOT a real
 *   document and it holds nothing of anybody.
 *
 * @param mark the mark of the run
 * @returns the bytes of the file
 */
function theBytesOfAPdf(mark: string): Buffer {
  return Buffer.from(`%PDF-1.4\n% ${mark}\n%%EOF\n`, 'utf8');
}

/**
 * The bytes of a tiny PNG of this run.
 *
 *   It is the magic number of a PNG and a mark of the run: it is NOT a real
 *   picture and it holds nothing of anybody.
 *
 * @param mark the mark of the run
 * @returns the bytes of the file
 */
function theBytesOfAPng(mark: string): Buffer {
  const magic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  return Buffer.concat([magic, Buffer.from(mark, 'utf8')]);
}

/** A file of a test - a name, a type and the bytes of it. */
interface TheFileOfTheRun {
  /** The name of the file - it is stored literally. */
  name: string;
  /** The type of the file. */
  mimeType: string;
  /** The bytes of the file. */
  bytes: Buffer;
}

/**
 * The answer of a signed read that was made inside the browser.
 */
interface SignedRead {
  /** The status of the read of the object - 0 when no address was signed. */
  status: number;
  /** The bytes of the object, as the hexadecimal text of them. */
  hex: string;
}

/**
 * The bytes of the object of a document - read with the session of the reader.
 *
 *   THE ADDRESS NEVER LEAVES THE BROWSER
 *     The address is signed, checked and used inside the page: it has to be
 *     https, it has to be the origin of the project and its path has to be the
 *     path of THIS object.  Only the status and the bytes come back.
 *
 * @param page       the page of the browser
 * @param objectName the path of the object in the bucket
 * @returns the status of the read and the bytes of the object
 */
async function theBytesOfTheObject(page: Page, objectName: string): Promise<SignedRead> {
  return page.evaluate(
    async ({ url, anonKey, bucket, objectName }) => {
      const key = Object.keys(window.localStorage).find(
        (name) => name.startsWith('sb-') && name.endsWith('-auth-token'),
      );

      if (!key) return { status: 0, hex: '' };

      const stored = window.localStorage.getItem(key);

      if (!stored) return { status: 0, hex: '' };

      const session = JSON.parse(stored) as { access_token?: string };

      if (!session.access_token) return { status: 0, hex: '' };

      const sign = await fetch(`${url}/storage/v1/object/sign/${bucket}/${objectName}`, {
        method: 'POST',
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ expiresIn: 60 }),
      });

      if (!sign.ok) return { status: sign.status, hex: '' };

      const answer = (await sign.json()) as { signedURL?: string };
      const signed = answer.signedURL ?? '';

      if (signed === '') return { status: 0, hex: '' };

      const address = new URL(signed.startsWith('http') ? signed : `${url}/storage/v1${signed}`);

      if (address.protocol !== 'https:') return { status: 0, hex: '' };
      if (address.origin !== new URL(url).origin) return { status: 0, hex: '' };
      if (!address.pathname.includes(`/object/sign/${bucket}/${objectName}`)) {
        return { status: 0, hex: '' };
      }

      const read = await fetch(address.toString());

      if (!read.ok) return { status: read.status, hex: '' };

      const bytes = new Uint8Array(await read.arrayBuffer());

      let hex = '';

      for (const byte of bytes) hex += byte.toString(16).padStart(2, '0');

      return { status: read.status, hex };
    },
    {
      url: process.env.E2E_SUPABASE_URL as string,
      anonKey: process.env.E2E_SUPABASE_ANON_KEY as string,
      bucket: BUCKET,
      objectName,
    },
  );
}

/**
 * The rows of the scenario 'E2E ui6 compliance' - read with the session of the
 * reader.
 */
interface TheFixtureOfTheSeed {
  /** The row of the transporter. */
  transporter: Record<string, unknown>;
  /** The row of the truck. */
  truck: Record<string, unknown>;
  /** The row of the driver. */
  driver: Record<string, unknown>;
  /** The row of the document that has NO object. */
  document: Record<string, unknown>;
}

/**
 * The rows of the scenario 'E2E ui6 compliance'.
 *
 *   The ids are the FIXED ids of the seed: the names and the words of the rows
 *   are read from the project, so that the assertions hold whatever the seed
 *   called them - and a seed that is not in the project fails the test here.
 *
 * @param page the page of the browser
 * @returns the rows of the scenario
 */
async function theFixtureOfTheSeed(page: Page): Promise<TheFixtureOfTheSeed> {
  const transporters = await rowsOfTheDatabase(
    page,
    'transporters',
    `?id=eq.${SEED_TRANSPORTER_ID}&select=*`,
  );
  const trucks = await rowsOfTheDatabase(
    page,
    'transporter_vehicles',
    `?id=eq.${SEED_TRUCK_ID}&select=*`,
  );
  const drivers = await rowsOfTheDatabase(
    page,
    'transporter_drivers',
    `?id=eq.${SEED_DRIVER_ID}&select=*`,
  );
  const documents = await rowsOfTheDatabase(
    page,
    'compliance_documents',
    `?id=eq.${SEED_DOCUMENT_ID}&select=*`,
  );

  expect(transporters, 'the transporter of the seed is not in the project').toHaveLength(1);
  expect(trucks, 'the truck of the seed is not in the project').toHaveLength(1);
  expect(drivers, 'the driver of the seed is not in the project').toHaveLength(1);
  expect(documents, 'the row of the document of the seed is not in the project').toHaveLength(1);

  return {
    transporter: transporters[0],
    truck: trucks[0],
    driver: drivers[0],
    document: documents[0],
  };
}

/**
 * The columns of the workflow of the transporter of the seed.
 *
 *   An upload never approves, never changes a status, never touches the
 *   payment schedule and never confirms it.
 *
 * @param page the page of the browser
 * @returns the columns of the workflow
 */
async function theWorkflowOfTheTransporter(page: Page): Promise<Record<string, unknown>> {
  const rows = await rowsOfTheDatabase(
    page,
    'transporters',
    `?id=eq.${SEED_TRANSPORTER_ID}&select=status,approved_by,approved_at,` +
      'payment_schedule,payment_schedule_confirmed_by,payment_schedule_confirmed_at&limit=1',
  );

  expect(rows).toHaveLength(1);

  return rows[0];
}

/**
 * The rows of the documents of the transporter of the seed.
 *
 * @param page the page of the browser
 * @returns the rows - the newest first
 */
async function theRowsOfTheDocuments(page: Page): Promise<Record<string, unknown>[]> {
  return rowsOfTheDatabase(
    page,
    'compliance_documents',
    `?transporter_id=eq.${SEED_TRANSPORTER_ID}&select=*&order=created_at.desc,id.desc`,
  );
}

/**
 * The row of ONE document - read by its id.
 *
 *   A replacement may carry the type of the row that it replaces: the rows of
 *   a replacement are read by their id and never by their type.
 *
 * @param page the page of the browser
 * @param id   the id of the document
 * @returns the row of the document
 */
async function theRowOfTheDocumentById(page: Page, id: string): Promise<Record<string, unknown>> {
  const rows = await rowsOfTheDatabase(page, 'compliance_documents', `?id=eq.${id}&select=*`);

  expect(rows, `there is no row of the document ${id}`).toHaveLength(1);

  return rows[0];
}

/**
 * The row of the document of this run - the row whose type is EXACTLY the type
 * that the test typed.
 *
 * @param page         the page of the browser
 * @param documentType the type that the test typed
 * @returns the row of the document
 */
async function theRowOfTheDocumentOfTheRun(
  page: Page,
  documentType: string,
): Promise<Record<string, unknown>> {
  const rows = await rowsOfTheDatabase(
    page,
    'compliance_documents',
    `?transporter_id=eq.${SEED_TRANSPORTER_ID}` +
      `&document_type=eq.${encodeURIComponent(documentType)}&select=*`,
  );

  expect(rows, `there is no row of the type ${documentType}`).toHaveLength(1);

  return rows[0];
}

/**
 * Opens the transporter of the seed.
 *
 * @param page the page of the browser
 */
async function openTheTransporterOfTheSeed(page: Page): Promise<void> {
  await page.goto(`/transporters/${SEED_TRANSPORTER_ID}`);

  await expect(page).toHaveURL(new RegExp(`/transporters/${SEED_TRANSPORTER_ID}$`, 'i'));
  await expect(page.getByRole('heading', { name: /compliance documents/i })).toBeVisible();
}

/**
 * The row of a document of the screen - the row that holds the words.
 *
 * @param page  the page of the browser
 * @param words the words that the row holds - the filename or the type
 * @returns the row
 */
function theRowOfTheDocument(page: Page, words: string): Locator {
  return page.getByRole('row').filter({ hasText: words });
}

/** The form of the add of a document. */
function theFormOfTheAdd(page: Page): Locator {
  return page.locator('form[data-form="compliance-create"]');
}

/** The form of the edit of the metadata of ONE document. */
function theFormOfTheEdit(page: Page, id: string): Locator {
  return page.locator(`form[data-form="compliance-edit:${id}"]`);
}

/** The form of the replacement of ONE document. */
function theFormOfTheReplace(page: Page, id: string): Locator {
  return page.locator(`form[data-form="compliance-replace:${id}"]`);
}

/** The form of the retry of the upload of ONE document. */
function theFormOfTheRetry(page: Page, id: string): Locator {
  return page.locator(`form[data-form="compliance-retry:${id}"]`);
}

/**
 * Adds a document through the interface and waits for it.
 *
 *   THE BARRIER - the test goes on when the form is gone and the row of the
 *   document is on the screen: the requests of the add are in the log before
 *   the log is read.
 *
 * @param page   the page of the browser
 * @param wanted the type, the association, the day and the file
 */
async function addADocument(
  page: Page,
  wanted: {
    documentType: string;
    association: string;
    expiry: string;
    file: TheFileOfTheRun;
  },
): Promise<void> {
  await page.getByRole('button', { name: /^add document$/i }).click();

  const form = theFormOfTheAdd(page);

  await expect(form).toBeVisible();

  await form.locator('[name="document_type"]').fill(wanted.documentType);
  await form.locator('[name="association"]').selectOption({ label: wanted.association });

  if (wanted.expiry !== '') await form.locator('[name="expiry_date"]').fill(wanted.expiry);

  await form.locator('input[type="file"]').setInputFiles({
    name: wanted.file.name,
    mimeType: wanted.file.mimeType,
    buffer: wanted.file.bytes,
  });

  await form.getByRole('button', { name: /^save$/i }).click();

  await expect(form).toHaveCount(0);
  await expect(theRowOfTheDocument(page, wanted.file.name)).toBeVisible();
}

/**
 * The file of a document of this run.
 *
 * @param run  the moment of the run
 * @param mark the mark of the document
 * @param kind the kind of the file
 * @returns the file
 */
function theFileOfTheRun(run: number, mark: string, kind: 'pdf' | 'png'): TheFileOfTheRun {
  if (kind === 'pdf') {
    return {
      name: `e2e-ui6-${mark}-${run}.pdf`,
      mimeType: 'application/pdf',
      bytes: theBytesOfAPdf(`e2e ui6 ${mark} ${run}`),
    };
  }

  return {
    name: `e2e-ui6-${mark}-${run}.png`,
    mimeType: 'image/png',
    bytes: theBytesOfAPng(`e2e ui6 ${mark} ${run}`),
  };
}

// ---------------------------------------------------------------------------
// THE DOCUMENTS OF A TRANSPORTER - THE ADD, THE READ AND THE OPEN
// ---------------------------------------------------------------------------

test.describe('the compliance documents of a transporter', () => {
  for (const role of WRITERS) {
    test(`${role} adds a document of the transporter, of a truck and of a driver and reads them again after a reload`, async ({
      page,
    }) => {
      skipWithoutPreview();
      skipWithoutProject();
      skipWithout(role);

      const run = Date.now();
      const log: WatchedRequest[] = [];

      watchTheRequests(page, log);

      await login(page, role);

      const fixture = await theFixtureOfTheSeed(page);
      const workflowBefore = await theWorkflowOfTheTransporter(page);

      await openTheTransporterOfTheSeed(page);

      const registration = String(fixture.truck.registration ?? '');
      const driverName = String(fixture.driver.full_name ?? '');

      expect(registration).not.toBe('');
      expect(driverName).not.toBe('');

      const wanted = [
        {
          documentType: `E2E UI6 Transporter ${run}`,
          association: 'Transporter',
          expiry: '2027-06-01',
          file: theFileOfTheRun(run, 'transporter', 'pdf'),
          vehicleId: null,
          driverId: null,
        },
        {
          documentType: `E2E UI6 Truck ${run}`,
          association: registration,
          expiry: '2027-07-02',
          file: theFileOfTheRun(run, 'truck', 'png'),
          vehicleId: SEED_TRUCK_ID,
          driverId: null,
        },
        {
          documentType: `E2E UI6 Driver ${run}`,
          association: driverName,
          expiry: '',
          file: theFileOfTheRun(run, 'driver', 'pdf'),
          vehicleId: null,
          driverId: SEED_DRIVER_ID,
        },
      ];

      for (const document of wanted) await addADocument(page, document);

      // THE ROWS ARE THERE AFTER THE PAGE WAS READ AGAIN - with the
      // association, with the day as it was typed and with the filename as it
      // was named.
      await page.reload();

      await expect(page.getByRole('heading', { name: /compliance documents/i })).toBeVisible();

      for (const document of wanted) {
        const row = theRowOfTheDocument(page, document.file.name);

        await expect(row).toBeVisible();
        await expect(row).toContainText(document.documentType);
        await expect(row).toContainText(document.association);
        await expect(row).toContainText(document.file.name);
        await expect(row).toContainText(FILE_AVAILABLE);

        if (document.expiry !== '') await expect(row).toContainText(document.expiry);
      }

      // THE ROW WENT OUT BEFORE THE OBJECT - and the body of the row carries
      // the nine fields of the contract and NO stamp of the server.
      for (const document of wanted) {
        const row = await theRowOfTheDocumentOfTheRun(page, document.documentType);
        const objectName = String(row.object_name ?? '');

        expect(objectName).toBe(
          `transporters/${SEED_TRANSPORTER_ID}/compliance/${String(row.id ?? '')}`,
        );
        expect(row.bucket_id).toBe(BUCKET);
        expect(row.original_filename).toBe(document.file.name);
        expect(row.vehicle_id).toBe(document.vehicleId);
        expect(row.driver_id).toBe(document.driverId);
        expect(row.expiry_date).toBe(document.expiry === '' ? null : document.expiry);

        const insert = theCallsOfTheTable(log, 'compliance_documents', 'POST').find(
          (call) => theObjectNameOf(call) === objectName,
        );

        expect(insert, `there is no insert of the row of ${document.documentType}`).toBeDefined();

        const body = theRowOfTheBody(insert as WatchedRequest);

        expect(Object.keys(body).sort()).toEqual([
          'bucket_id',
          'document_type',
          'driver_id',
          'expiry_date',
          'id',
          'object_name',
          'original_filename',
          'transporter_id',
          'vehicle_id',
        ]);

        const upload = theUploadsOfTheBucket(log).filter((call) =>
          call.path.endsWith(`/${objectName}`),
        );

        expect(upload, `there is no upload of the object of ${document.documentType}`).toHaveLength(
          1,
        );
        expect(upload[0].upsert).toBe('false');
        expect((insert as WatchedRequest).order).toBeLessThan(upload[0].order);
      }

      // THE SERVER STAMPS THE MAKER AND THE MOMENT OF EVERY ROW.
      const session = await sessionOfTheReader(page);

      expect(session.userId).not.toBe('');

      for (const document of wanted) {
        const row = await theRowOfTheDocumentOfTheRun(page, document.documentType);

        expect(row.created_by).toBe(session.userId);
        expect(row.uploaded_by).toBe(session.userId);
        expect(String(row.created_at ?? '')).not.toBe('');
        expect(String(row.uploaded_at ?? '')).not.toBe('');
      }

      // AN UPLOAD NEVER APPROVES AND NEVER CONFIRMS ANYTHING.
      const workflowAfter = await theWorkflowOfTheTransporter(page);

      expect(workflowAfter).toEqual(workflowBefore);
    });
  }

  test('the four office roles read the documents and open a document - the signed read returns the original bytes', async ({
    context,
    page,
  }) => {
    skipWithoutPreview();
    skipWithoutProject();
    skipWithout('ADMINISTRATION');

    const run = Date.now();

    await login(page, 'ADMINISTRATION');

    await openTheTransporterOfTheSeed(page);

    const file = theFileOfTheRun(run, 'read', 'pdf');

    await addADocument(page, {
      documentType: `E2E UI6 Read ${run}`,
      association: 'Transporter',
      expiry: '2027-08-03',
      file,
    });

    const row = await theRowOfTheDocumentOfTheRun(page, `E2E UI6 Read ${run}`);
    const objectName = String(row.object_name ?? '');

    expect(objectName).not.toBe('');

    for (const role of ROLES) {
      skipWithout(role);

      await withAFreshReaderOf(context, role, async (reader) => {
        await openTheTransporterOfTheSeed(reader);

        const onScreen = theRowOfTheDocument(reader, file.name);

        await expect(onScreen).toBeVisible();
        await expect(onScreen).toContainText(FILE_AVAILABLE);

        await onScreen.getByRole('button', { name: /^open$/i }).click();

        // THE LINK OF THE OPEN - a normal anchor for a separate activation.
        const link = onScreen.getByRole('link');

        await expect(link).toHaveCount(1);
        await expect(link).toHaveAttribute('target', '_blank');
        await expect(link).toHaveAttribute('rel', /noopener/);
        await expect(link).toHaveAttribute('rel', /noreferrer/);

        // THE READ OF THE OBJECT - with the session of THIS role, and the
        // bytes are the bytes that were uploaded.
        const read = await theBytesOfTheObject(reader, objectName);

        expect(read.status, `the signed read of ${role} answered ${read.status}`).toBe(200);
        expect(read.hex).toBe(hexOf(file.bytes));
      });
    }
  });

  for (const role of READERS) {
    test(`${role} sees NO control that writes the documents`, async ({ page }) => {
      skipWithoutPreview();
      skipWithoutProject();
      skipWithout(role);

      await login(page, role);

      const fixture = await theFixtureOfTheSeed(page);

      await openTheTransporterOfTheSeed(page);

      // THE ROW OF THE SEED IS READ - it has no object, so a writer would see
      // the retry of the upload here.  The row is told apart by its filename:
      // the type of the row ('GIT policy') is also the text of a header of the
      // trucks of this transporter.
      const seeded = String(fixture.document.original_filename ?? '');

      expect(seeded).not.toBe('');

      const pending = theRowOfTheDocument(page, seeded);

      await expect(pending).toBeVisible();
      await expect(pending).toContainText(UPLOAD_NEEDED);

      await expect(page.getByRole('button', { name: /^add document$/i })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^edit metadata$/i })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^replace document$/i })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^retry upload$/i })).toHaveCount(0);
      await expect(page.locator('form[data-form^="compliance-"]')).toHaveCount(0);
    });
  }

  test('opens the document in a new tab under the deployed CSP', async ({ context, page }) => {
    skipWithoutPreview();
    skipWithoutProject();
    skipWithout('ADMINISTRATION');

    const run = Date.now();

    await login(page, 'ADMINISTRATION');

    await openTheTransporterOfTheSeed(page);

    const file = theFileOfTheRun(run, 'tab', 'png');

    await addADocument(page, {
      documentType: `E2E UI6 Tab ${run}`,
      association: 'Transporter',
      expiry: '',
      file,
    });

    const row = await theRowOfTheDocumentOfTheRun(page, `E2E UI6 Tab ${run}`);
    const objectName = String(row.object_name ?? '');

    const onScreen = theRowOfTheDocument(page, file.name);

    await onScreen.getByRole('button', { name: /^open$/i }).click();

    const link = onScreen.getByRole('link');

    await expect(link).toHaveCount(1);

    const opened = context.waitForEvent('page');

    await link.click();

    const tab = await opened;

    try {
      await tab.waitForLoadState('domcontentloaded');

      // ONLY THE ORIGIN AND THE PATH ARE READ - the query of a signed address
      // carries the token of the read and it is never printed.
      const address = new URL(tab.url());

      expect(address.protocol).toBe('https:');
      expect(address.origin).toBe(new URL(process.env.E2E_SUPABASE_URL as string).origin);
      expect(address.pathname).toContain(`/object/sign/${BUCKET}/${objectName}`);
    } finally {
      await tab.close();
    }
  });
});

// ---------------------------------------------------------------------------
// THE GUARD OF THE DATABASE AND OF STORAGE - THE BUTTONS ARE NOT THE GUARD
// ---------------------------------------------------------------------------

test.describe('the guard of the database and of Storage', () => {
  test('refuses the row POST of finance and of operations with 403 and with 42501', async ({
    context,
  }) => {
    skipWithoutPreview();
    skipWithoutProject();

    for (const role of READERS) {
      skipWithout(role);

      await withAFreshReaderOf(context, role, async (page) => {
        const fixture = await theFixtureOfTheSeed(page);
        const before = await theRowsOfTheDocuments(page);

        const answer = await callTheProject(
          page,
          '/rest/v1/compliance_documents',
          'POST',
          '',
          {
            id: 'e6e00000-0000-4000-8000-0000000000f1',
            transporter_id: SEED_TRANSPORTER_ID,
            vehicle_id: null,
            driver_id: null,
            document_type: `E2E UI6 Forbidden ${Date.now()}`,
            expiry_date: null,
            bucket_id: BUCKET,
            object_name: `transporters/${SEED_TRANSPORTER_ID}/compliance/e6e00000-0000-4000-8000-0000000000f1`,
            original_filename: 'e2e-ui6-forbidden.pdf',
          },
          { 'Content-Type': 'application/json', Prefer: 'return=representation' },
        );

        expect(answer.status, `the insert of ${role} answered ${answer.status}`).toBe(403);

        const body = bodyOfTheAnswer(answer) as { code?: string; message?: string };

        expect(body.code).toBe('42501');
        expect(String(body.message ?? '')).toContain(REFUSAL_OF_THE_INSERT);

        // THE ROW WAS NOT MADE.
        const after = await theRowsOfTheDocuments(page);

        expect(after).toEqual(before);
        expect(after.map((row) => String(row.id))).toContain(String(fixture.document.id ?? ''));
      });
    }
  });

  test('answers the row PATCH of finance and of operations with 200 and with an EMPTY list - and the row did not move', async ({
    context,
  }) => {
    skipWithoutPreview();
    skipWithoutProject();

    for (const role of READERS) {
      skipWithout(role);

      await withAFreshReaderOf(context, role, async (page) => {
        const before = await theRowsOfTheDocuments(page);

        const answer = await callTheProject(
          page,
          '/rest/v1/compliance_documents',
          'PATCH',
          `?id=eq.${SEED_DOCUMENT_ID}`,
          { document_type: `E2E UI6 Forbidden ${Date.now()}` },
          { 'Content-Type': 'application/json', Prefer: 'return=representation' },
        );

        // THE REFUSAL OF THE UPDATE IS SILENT - 200 with an empty list.
        expect(answer.status, `the update of ${role} answered ${answer.status}`).toBe(200);
        expect(bodyOfTheAnswer(answer)).toEqual([]);

        const after = await theRowsOfTheDocuments(page);

        expect(after).toEqual(before);
      });
    }
  });

  test('refuses the upload of Storage of finance and of operations - and no object was made', async ({
    context,
  }) => {
    skipWithoutPreview();
    skipWithoutProject();

    for (const role of READERS) {
      skipWithout(role);

      await withAFreshReaderOf(context, role, async (page) => {
        const answer = await callTheProject(
          page,
          `/storage/v1/object/${BUCKET}/${SEED_OBJECT_NAME}`,
          'POST',
          '',
          theBytesOfAPdf(`e2e ui6 forbidden ${Date.now()}`),
          { 'Content-Type': 'application/pdf', 'x-upsert': 'false' },
        );

        expect(answer.status, `the upload of ${role} answered ${answer.status}`).toBeGreaterThanOrEqual(
          400,
        );

        // THE OBJECT OF THE ROW OF THE SEED IS STILL NOT THERE.
        const read = await theBytesOfTheObject(page, SEED_OBJECT_NAME);

        expect(read.status).toBeGreaterThanOrEqual(400);
        expect(read.hex).toBe('');
      });
    }
  });

  test('refuses to overwrite the object of a document - the second upload to its path and the upload with x-upsert - and the bytes did not move', async ({
    page,
  }) => {
    skipWithoutPreview();
    skipWithoutProject();
    skipWithout('ADMINISTRATION');

    const run = Date.now();

    await login(page, 'ADMINISTRATION');

    await openTheTransporterOfTheSeed(page);

    const file = theFileOfTheRun(run, 'overwrite', 'pdf');

    await addADocument(page, {
      documentType: `E2E UI6 Overwrite ${run}`,
      association: 'Transporter',
      expiry: '',
      file,
    });

    const row = await theRowOfTheDocumentOfTheRun(page, `E2E UI6 Overwrite ${run}`);
    const objectName = String(row.object_name ?? '');
    const other = theBytesOfAPdf(`e2e ui6 other ${run}`);

    const before = await theBytesOfTheObject(page, objectName);

    expect(before.status).toBe(200);
    expect(before.hex).toBe(hexOf(file.bytes));

    // THE SECOND UPLOAD TO THE PATH OF THE DOCUMENT - Storage refuses a
    // duplicate and it never replaces the object.
    const duplicate = await callTheProject(
      page,
      `/storage/v1/object/${BUCKET}/${objectName}`,
      'POST',
      '',
      other,
      { 'Content-Type': 'application/pdf', 'x-upsert': 'false' },
    );

    expect(duplicate.status, `the second upload answered ${duplicate.status}`).toBeGreaterThanOrEqual(
      400,
    );

    // THE UPLOAD THAT ASKS FOR AN OVERWRITE - there is no grant of an update
    // and no policy of an update on the objects.
    const upsert = await callTheProject(
      page,
      `/storage/v1/object/${BUCKET}/${objectName}`,
      'POST',
      '',
      other,
      { 'Content-Type': 'application/pdf', 'x-upsert': 'true' },
    );

    expect(upsert.status, `the upload with x-upsert answered ${upsert.status}`).toBeGreaterThanOrEqual(
      400,
    );

    // THE BYTES AND THE ROW ARE THE BYTES AND THE ROW OF BEFORE.
    const after = await theBytesOfTheObject(page, objectName);

    expect(after.status).toBe(200);
    expect(after.hex).toBe(hexOf(file.bytes));

    const rows = await theRowsOfTheDocuments(page);

    expect(rows.map((document) => String(document.id))).toContain(String(row.id ?? ''));
    expect(await theRowOfTheDocumentById(page, String(row.id ?? ''))).toEqual(row);
  });

  test('refuses the DELETE of a row and the DELETE of an object - and the row and the bytes are still there', async ({
    page,
  }) => {
    skipWithoutPreview();
    skipWithoutProject();
    skipWithout('ADMINISTRATION');

    const run = Date.now();

    await login(page, 'ADMINISTRATION');

    await openTheTransporterOfTheSeed(page);

    const file = theFileOfTheRun(run, 'delete', 'pdf');

    await addADocument(page, {
      documentType: `E2E UI6 Delete ${run}`,
      association: 'Transporter',
      expiry: '',
      file,
    });

    const row = await theRowOfTheDocumentOfTheRun(page, `E2E UI6 Delete ${run}`);
    const objectName = String(row.object_name ?? '');
    const id = String(row.id ?? '');

    const before = await theBytesOfTheObject(page, objectName);

    expect(before.status).toBe(200);
    expect(before.hex).toBe(hexOf(file.bytes));

    // THERE IS NO DELETE OF A ROW.
    const deletedRow = await callTheProject(
      page,
      '/rest/v1/compliance_documents',
      'DELETE',
      `?id=eq.${id}`,
      null,
      { Prefer: 'return=representation' },
    );

    expect(
      deletedRow.status,
      `the delete of the row answered ${deletedRow.status}`,
    ).toBeGreaterThanOrEqual(400);

    // THERE IS NO DELETE OF AN OBJECT.
    //
    // A DELETE that answers 200 with nothing removed is how Supabase Storage
    // replies - the answer is NOT the proof, the object that survives is.  So
    // the test accepts the refusal (>= 400) and the 200 of the Storage server
    // (a 3xx or another 2xx is no answer of the rule), and it proves that the
    // answer does not name the object.
    const deletedObject = await callTheProject(
      page,
      `/storage/v1/object/${BUCKET}`,
      'DELETE',
      '',
      { prefixes: [objectName] },
      { 'Content-Type': 'application/json' },
    );

    expect(
      deletedObject.status === 200 || deletedObject.status >= 400,
      `the delete of the object answered ${deletedObject.status}`,
    ).toBe(true);

    // when the answer names the objects that were deleted, it may NOT name ours
    expect(theDeletedNamesOfTheAnswer(deletedObject.text)).not.toContain(objectName);

    // THE ROW AND THE BYTES ARE STILL THERE - and the row is the row of before.
    expect(await theRowOfTheDocumentById(page, id)).toEqual(row);

    const after = await theBytesOfTheObject(page, objectName);

    expect(after.status).toBe(200);
    expect(after.hex).toBe(hexOf(file.bytes));

    const seed = await theFixtureOfTheSeed(page);

    expect(String(seed.document.id ?? '')).toBe(SEED_DOCUMENT_ID);
  });
});

// ---------------------------------------------------------------------------
// THE EDIT OF THE METADATA AND THE REPLACEMENT OF A FILE
// ---------------------------------------------------------------------------

test.describe('the metadata edit and the replacement', () => {
  test('sends ONLY the touched field of an edit of the metadata and the row keeps its stamps', async ({
    page,
  }) => {
    skipWithoutPreview();
    skipWithoutProject();
    skipWithout('ADMINISTRATION');

    const run = Date.now();
    const log: WatchedRequest[] = [];

    watchTheRequests(page, log);

    await login(page, 'ADMINISTRATION');

    await openTheTransporterOfTheSeed(page);

    const file = theFileOfTheRun(run, 'edit', 'pdf');

    await addADocument(page, {
      documentType: `E2E UI6 Edit ${run}`,
      association: 'Transporter',
      expiry: '2027-09-04',
      file,
    });

    const before = await theRowOfTheDocumentOfTheRun(page, `E2E UI6 Edit ${run}`);
    const id = String(before.id ?? '');

    const onScreen = theRowOfTheDocument(page, file.name);

    await onScreen.getByRole('button', { name: /^edit metadata$/i }).click();

    const form = theFormOfTheEdit(page, id);

    await expect(form).toBeVisible();

    // ONLY THE DAY IS TOUCHED - the type and the filename are left alone.
    await form.locator('[name="expiry_date"]').fill('2028-01-05');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(form).toHaveCount(0);
    await expect(onScreen).toContainText('2028-01-05');

    // THE REQUEST CARRIES THE TOUCHED FIELD ALONE.
    const updates = theCallsOfTheTable(log, 'compliance_documents', 'PATCH');

    expect(updates).toHaveLength(1);
    expect(Object.keys(theRowOfTheBody(updates[0]))).toEqual(['expiry_date']);
    expect(theRowOfTheBody(updates[0]).expiry_date).toBe('2028-01-05');

    // THE ROW KEEPS ITS STAMPS, ITS OBJECT AND ITS ASSOCIATION.
    const after = await theRowOfTheDocumentById(page, id);

    expect(after.expiry_date).toBe('2028-01-05');
    expect(after.id).toBe(before.id);
    expect(after.transporter_id).toBe(before.transporter_id);
    expect(after.vehicle_id).toBe(before.vehicle_id);
    expect(after.driver_id).toBe(before.driver_id);
    expect(after.bucket_id).toBe(before.bucket_id);
    expect(after.object_name).toBe(before.object_name);
    expect(after.original_filename).toBe(before.original_filename);
    expect(after.document_type).toBe(before.document_type);
    expect(after.created_by).toBe(before.created_by);
    expect(after.created_at).toBe(before.created_at);
    expect(after.uploaded_by).toBe(before.uploaded_by);
    expect(after.uploaded_at).toBe(before.uploaded_at);

    // THE BYTES NEVER MOVED.
    const read = await theBytesOfTheObject(page, String(after.object_name ?? ''));

    expect(read.status).toBe(200);
    expect(read.hex).toBe(hexOf(file.bytes));
  });

  test('refuses an edit that would move the association of a document and the row did not move', async ({
    page,
  }) => {
    skipWithoutPreview();
    skipWithoutProject();
    skipWithout('ADMINISTRATION');

    await login(page, 'ADMINISTRATION');

    const before = await theRowsOfTheDocuments(page);

    // THE ROW OF THE SEED HAS NO TRUCK - the edit would give it one.
    const answer = await callTheProject(
      page,
      '/rest/v1/compliance_documents',
      'PATCH',
      `?id=eq.${SEED_DOCUMENT_ID}`,
      { vehicle_id: SEED_TRUCK_ID },
      { 'Content-Type': 'application/json', Prefer: 'return=representation' },
    );

    expect(answer.status, `the edit of the association answered ${answer.status}`).toBeGreaterThanOrEqual(
      400,
    );
    expect(String((bodyOfTheAnswer(answer) as { message?: string }).message ?? '')).toContain(
      OWNERSHIP_REFUSAL,
    );

    const after = await theRowsOfTheDocuments(page);

    expect(after).toEqual(before);
  });

  test('replaces a document with a NEW row and a NEW object - the old row and the old bytes stay', async ({
    page,
  }) => {
    skipWithoutPreview();
    skipWithoutProject();
    skipWithout('ADMINISTRATION');

    const run = Date.now();

    await login(page, 'ADMINISTRATION');

    const workflowBefore = await theWorkflowOfTheTransporter(page);

    await openTheTransporterOfTheSeed(page);

    const oldFile = theFileOfTheRun(run, 'replace-old', 'pdf');

    await addADocument(page, {
      documentType: `E2E UI6 Replace ${run}`,
      association: 'Transporter',
      expiry: '2027-10-06',
      file: oldFile,
    });

    const oldRow = await theRowOfTheDocumentOfTheRun(page, `E2E UI6 Replace ${run}`);
    const oldObject = String(oldRow.object_name ?? '');
    const oldId = String(oldRow.id ?? '');

    const newFile = theFileOfTheRun(run, 'replace-new', 'png');

    const onScreen = theRowOfTheDocument(page, oldFile.name);

    await onScreen.getByRole('button', { name: /^replace document$/i }).click();

    const form = theFormOfTheReplace(page, oldId);

    await expect(form).toBeVisible();

    await form.locator('input[type="file"]').setInputFiles({
      name: newFile.name,
      mimeType: newFile.mimeType,
      buffer: newFile.bytes,
    });

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(form).toHaveCount(0);
    await expect(theRowOfTheDocument(page, newFile.name)).toBeVisible();

    // THE NEW ROW IS A NEW ROW - a new id, a new object and the filename of
    // the NEW file.  The type of the new row may be the type of the old one,
    // so the rows are told apart by their filename and never by their type.
    const rows = await theRowsOfTheDocuments(page);
    const added = rows.find((row) => String(row.original_filename ?? '') === newFile.name);

    expect(added, 'the replacement made no new row').toBeDefined();

    const newRow = added as Record<string, unknown>;
    const newObject = String(newRow.object_name ?? '');

    expect(String(newRow.id ?? '')).not.toBe(oldId);
    expect(newObject).not.toBe(oldObject);
    expect(newObject).toBe(
      `transporters/${SEED_TRANSPORTER_ID}/compliance/${String(newRow.id ?? '')}`,
    );
    expect(newRow.transporter_id).toBe(oldRow.transporter_id);
    expect(newRow.bucket_id).toBe(BUCKET);

    // THE OLD ROW DID NOT MOVE AND ITS BYTES ARE ITS OWN BYTES.
    const oldAfter = await theRowOfTheDocumentById(page, oldId);

    expect(oldAfter).toEqual(oldRow);

    const oldRead = await theBytesOfTheObject(page, oldObject);

    expect(oldRead.status).toBe(200);
    expect(oldRead.hex).toBe(hexOf(oldFile.bytes));

    // THE NEW OBJECT CARRIES THE BYTES OF THE NEW FILE.
    const newRead = await theBytesOfTheObject(page, newObject);

    expect(newRead.status).toBe(200);
    expect(newRead.hex).toBe(hexOf(newFile.bytes));

    // AN UPLOAD NEVER APPROVES AND NEVER CONFIRMS ANYTHING.
    expect(await theWorkflowOfTheTransporter(page)).toEqual(workflowBefore);
  });
});

// ---------------------------------------------------------------------------
// THE FAILED UPLOAD AND THE RETRY
// ---------------------------------------------------------------------------

test.describe('the failed upload and the retry', () => {
  test('keeps the row as Upload needed after a forced failure of the upload - and the explicit retry sends ONE upload to the same path', async ({
    page,
  }) => {
    skipWithoutPreview();
    skipWithoutProject();
    skipWithout('ADMINISTRATION');

    const run = Date.now();
    const log: WatchedRequest[] = [];

    watchTheRequests(page, log);

    await login(page, 'ADMINISTRATION');

    const rowsBefore = await theRowsOfTheDocuments(page);
    const workflowBefore = await theWorkflowOfTheTransporter(page);

    await openTheTransporterOfTheSeed(page);

    const file = theFileOfTheRun(run, 'retry', 'pdf');

    // THE FAULT - the upload of the browser fails ONCE.
    let failed = false;

    await page.route(`**/storage/v1/object/${BUCKET}/**`, async (route) => {
      if (route.request().method() === 'POST' && !failed) {
        failed = true;

        await route.abort('failed');

        return;
      }

      await route.continue();
    });

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);

    await expect(form).toBeVisible();

    await form.locator('[name="document_type"]').fill(`E2E UI6 Retry ${run}`);
    await form.locator('[name="association"]').selectOption({ label: 'Transporter' });
    await form.locator('[name="expiry_date"]').fill('2027-11-07');
    await form.locator('input[type="file"]').setInputFiles({
      name: file.name,
      mimeType: file.mimeType,
      buffer: file.bytes,
    });
    await form.getByRole('button', { name: /^save$/i }).click();

    // THE ROW IS MADE AND THE UPLOAD FAILED - the reader is told in the SECTION
    // and the form of the add is thrown away (decision E5): the row that stays
    // asks for the upload and the reader retries it himself.
    await expect(page.getByRole('alert').first()).toBeVisible();
    await expect(form).toHaveCount(0);

    // THE PENDING ROW IS ON THE SCREEN AND IT OFFERS THE RETRY.
    const pendingOnScreen = theRowOfTheDocument(page, file.name);

    await expect(pendingOnScreen).toBeVisible();
    await expect(pendingOnScreen).toContainText(UPLOAD_NEEDED);
    await expect(pendingOnScreen.getByRole('button', { name: /^retry upload$/i })).toBeVisible();

    const pending = await theRowOfTheDocumentOfTheRun(page, `E2E UI6 Retry ${run}`);
    const objectName = String(pending.object_name ?? '');
    const id = String(pending.id ?? '');

    expect(objectName).toBe(`transporters/${SEED_TRANSPORTER_ID}/compliance/${id}`);

    // THE PENDING ROW SURVIVES THE RELOAD AND IT ASKS FOR AN UPLOAD.
    await page.reload();

    const onScreen = theRowOfTheDocument(page, file.name);

    await expect(onScreen).toBeVisible();
    await expect(onScreen).toContainText(UPLOAD_NEEDED);

    // NO OBJECT WAS MADE BY THE FAILED UPLOAD.
    const missing = await theBytesOfTheObject(page, objectName);

    expect(missing.status).toBeGreaterThanOrEqual(400);

    // THE FAULT IS REMOVED AND THE READER RETRIES - once, with the same file.
    await page.unroute(`**/storage/v1/object/${BUCKET}/**`);

    const uploadsBefore = theUploadsOfTheBucket(log).length;

    await onScreen.getByRole('button', { name: /^retry upload$/i }).click();

    const retry = theFormOfTheRetry(page, id);

    await expect(retry).toBeVisible();

    await retry.locator('input[type="file"]').setInputFiles({
      name: file.name,
      mimeType: file.mimeType,
      buffer: file.bytes,
    });

    await retry.getByRole('button', { name: /^retry upload$/i }).click();

    await expect(retry).toHaveCount(0);
    await expect(onScreen).toContainText(FILE_AVAILABLE);

    // ONE UPLOAD, THE SAME PATH AND NO OVERWRITE.
    const uploads = theUploadsOfTheBucket(log).slice(uploadsBefore);

    expect(uploads).toHaveLength(1);
    expect(uploads[0].path.endsWith(`/${objectName}`)).toBe(true);
    expect(uploads[0].upsert).toBe('false');

    // THE ROW IS THE ROW OF BEFORE - the retry makes no second row.
    const rowsAfter = await theRowsOfTheDocuments(page);

    expect(rowsAfter.length).toBe(rowsBefore.length + 1);
    expect(await theRowOfTheDocumentOfTheRun(page, `E2E UI6 Retry ${run}`)).toEqual(pending);

    // THE OBJECT CARRIES THE BYTES OF THE FILE.
    const read = await theBytesOfTheObject(page, objectName);

    expect(read.status).toBe(200);
    expect(read.hex).toBe(hexOf(file.bytes));

    // AN UPLOAD NEVER APPROVES AND NEVER CONFIRMS ANYTHING.
    expect(await theWorkflowOfTheTransporter(page)).toEqual(workflowBefore);
  });

  test('sends NO second upload when the retry finds the object already there', async ({ page }) => {
    skipWithoutPreview();
    skipWithoutProject();
    skipWithout('ADMINISTRATION');

    const run = Date.now();
    const log: WatchedRequest[] = [];

    watchTheRequests(page, log);

    await login(page, 'ADMINISTRATION');

    const workflowBefore = await theWorkflowOfTheTransporter(page);

    await openTheTransporterOfTheSeed(page);

    const file = theFileOfTheRun(run, 'ambiguous', 'pdf');

    // THE UPLOAD OF THE BROWSER FAILS ONCE - the row is made and the object
    // is not there.
    let failed = false;

    await page.route(`**/storage/v1/object/${BUCKET}/**`, async (route) => {
      if (route.request().method() === 'POST' && !failed) {
        failed = true;

        await route.abort('failed');

        return;
      }

      await route.continue();
    });

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);

    await expect(form).toBeVisible();

    await form.locator('[name="document_type"]').fill(`E2E UI6 Ambiguous ${run}`);
    await form.locator('[name="association"]').selectOption({ label: 'Transporter' });
    await form.locator('input[type="file"]').setInputFiles({
      name: file.name,
      mimeType: file.mimeType,
      buffer: file.bytes,
    });
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').first()).toBeVisible();

    const pending = await theRowOfTheDocumentOfTheRun(page, `E2E UI6 Ambiguous ${run}`);
    const objectName = String(pending.object_name ?? '');
    const id = String(pending.id ?? '');

    await page.unroute(`**/storage/v1/object/${BUCKET}/**`);

    // THE OBJECT ARRIVES OUT OF THE INTERFACE - the ambiguous case of E5.
    const direct = await callTheProject(
      page,
      `/storage/v1/object/${BUCKET}/${objectName}`,
      'POST',
      '',
      file.bytes,
      { 'Content-Type': 'application/pdf', 'x-upsert': 'false' },
    );

    expect(direct.status, `the direct upload answered ${direct.status}`).toBe(200);

    // THE READER RETRIES WITHOUT A RELOAD - the screen still believes that the
    // object is missing, so the retry is offered; the interface lists first,
    // finds the object and sends NOTHING.
    const onScreen = theRowOfTheDocument(page, file.name);

    await expect(onScreen).toBeVisible();
    await expect(onScreen).toContainText(UPLOAD_NEEDED);

    const uploadsBefore = theUploadsOfTheBucket(log).length;

    await onScreen.getByRole('button', { name: /^retry upload$/i }).click();

    const retry = theFormOfTheRetry(page, id);

    await expect(retry).toBeVisible();

    await retry.locator('input[type="file"]').setInputFiles({
      name: file.name,
      mimeType: file.mimeType,
      buffer: file.bytes,
    });

    await retry.getByRole('button', { name: /^retry upload$/i }).click();

    await expect(retry).toHaveCount(0);
    await expect(onScreen).toContainText(FILE_AVAILABLE);

    expect(theUploadsOfTheBucket(log).length).toBe(uploadsBefore);

    const read = await theBytesOfTheObject(page, objectName);

    expect(read.status).toBe(200);
    expect(read.hex).toBe(hexOf(file.bytes));

    // AN UPLOAD NEVER APPROVES AND NEVER CONFIRMS ANYTHING.
    expect(await theWorkflowOfTheTransporter(page)).toEqual(workflowBefore);
  });
});

/**
 * Makes the day of a control a day that is PARTIAL - the way a READER makes it.
 *
 * THE MEASURED WORD OF CHROMIUM
 *   A day that is WRITTEN into the control (fill()) is never the bad input of
 *   the control - and a control that was CLEARED ON PURPOSE (fill('')) is the
 *   very same empty control with NO bad input at all.  Only the keyboard makes
 *   the control say that it has the bad input - and the bad input is the only
 *   thing that tells a PARTIAL day from a day that the reader cleared on
 *   purpose.
 *
 *   THIS IS THE SAME WORD AS THE MOCKED U6-PARTIAL-DATE
 *     The refusal of the interface (web/src/compliance.ts) is asked of the
 *     control of the browser: the flag of the bad input of the control is the
 *     only thing that the interface asks for.  A day that was written into the
 *     control with fill() is a day that the browser has already thrown away
 *     and the refusal never comes.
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
 * Waits until the requests of the page stand still - the barrier of the
 * NOTHING that went out.
 *
 *   A click of Save is a click and NOT the end of the write: the test waits
 *   until the log of the requests stands still for two rounds and it reads
 *   the log AFTER that.  A test that looked at the log right after the click
 *   could look at a log that the write has not reached yet - and it would
 *   prove nothing.
 *
 * @param page the page of the browser
 * @param log  the log of the requests
 */
async function waitForTheQuiet(page: Page, log: WatchedRequest[]): Promise<void> {
  let seen = log.length;
  let quiet = 0;

  await expect
    .poll(
      async () => {
        await page.waitForTimeout(100);

        const now = log.length;

        if (now === seen) {
          quiet += 1;
        } else {
          seen = now;
          quiet = 0;
        }

        return quiet;
      },
      {
        timeout: 10_000,
        message: 'the requests of the page never settled',
      },
    )
    .toBeGreaterThanOrEqual(2);
}

// ---------------------------------------------------------------------------
// THE VALIDATION OF THE FORM - THE WORDS OF E8 AND NOTHING IS WRITTEN
// ---------------------------------------------------------------------------

test.describe('the validation of the form', () => {
  test.use({ locale: 'en-US' });

  test('shows the refusals of the file and of the day and writes NOTHING', async ({ page }) => {
    skipWithoutPreview();
    skipWithoutProject();
    skipWithout('ADMINISTRATION');

    const run = Date.now();
    const log: WatchedRequest[] = [];

    watchTheRequests(page, log);

    await login(page, 'ADMINISTRATION');

    const rowsBefore = await theRowsOfTheDocuments(page);

    await openTheTransporterOfTheSeed(page);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);

    await expect(form).toBeVisible();

    await form.locator('[name="document_type"]').fill(`E2E UI6 Validation ${run}`);
    await form.locator('[name="association"]').selectOption({ label: 'Transporter' });

    const cases = [
      {
        words: FILE_TYPE_REFUSAL,
        file: {
          name: `e2e-ui6-unsafe-${run}.txt`,
          mimeType: 'text/plain',
          bytes: Buffer.from(`e2e ui6 unsafe ${run}`, 'utf8'),
        },
      },
      {
        words: FILE_EMPTY_REFUSAL,
        file: {
          name: `e2e-ui6-empty-${run}.pdf`,
          mimeType: 'application/pdf',
          bytes: Buffer.alloc(0),
        },
      },
      {
        words: FILE_SIZE_REFUSAL,
        file: {
          name: `e2e-ui6-big-${run}.pdf`,
          mimeType: 'application/pdf',
          bytes: Buffer.alloc(FIVE_MEBIBYTES + 1, 0x41),
        },
      },
    ];

    for (const refusal of cases) {
      await form.locator('input[type="file"]').setInputFiles({
        name: refusal.file.name,
        mimeType: refusal.file.mimeType,
        buffer: refusal.file.bytes,
      });

      await form.getByRole('button', { name: /^save$/i }).click();

      await expect(page.getByRole('alert').filter({ hasText: refusal.words })).toHaveCount(1);
      await expect(form).toBeVisible();
    }

    // THE DAY THAT WAS TYPED IN HALF - a good file and a day that is not a day.
    //
    // THE DAY IS TYPED WITH THE KEYBOARD
    //   The expiry is a native date control (web/src/compliance.ts asks the
    //   control of the browser for its flag of the bad input) and a day that
    //   is WRITTEN into the control with fill() is a day that the browser has
    //   already thrown away: the field is simply empty and the refusal never
    //   comes.  Only the keyboard makes the control carry the bad input -
    //   the very same word as the mocked U6-PARTIAL-DATE.
    const good = theFileOfTheRun(run, 'validation', 'pdf');

    await form.locator('input[type="file"]').setInputFiles({
      name: good.name,
      mimeType: good.mimeType,
      buffer: good.bytes,
    });

    // THE FILE FIRST AND THE DAY AFTERWARDS - a painted control has no bad
    // input any more, and the file of the form is painted with the form.
    await partialDay(page, form.locator('input[name="expiry_date"]'), '2027-12-02');

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: DAY_REFUSAL })).toHaveCount(1);
    await expect(form).toBeVisible();

    // NOTHING WAS WRITTEN - no row and no object.
    expect(theCallsOfTheTable(log, 'compliance_documents', 'POST')).toEqual([]);
    expect(theCallsOfTheTable(log, 'compliance_documents', 'PATCH')).toEqual([]);
    expect(theUploadsOfTheBucket(log)).toEqual([]);

    // THE SECOND SAVE - THE SAME REFUSAL AND NOTHING AT ALL (PR21, MF-1)
    //   The reader did not change anything and he saves again: the refusal
    //   comes back with the SAME words, the form stays open and NOTHING goes
    //   out - no row, no update and no object.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: DAY_REFUSAL })).toHaveCount(1);
    await expect(form).toBeVisible();

    // THE DAY THAT WAS TYPED INTO AN EMPTY CONTROL (PR21, MF-1)
    //   The refusal painted the form again and the control of the day came
    //   back EMPTY.  The reader types ONE segment of a day into the empty
    //   control: the digit fires no input event at all and the refusal of the
    //   day must stand all the same.
    await partialDayFromEmpty(page, form.locator('input[name="expiry_date"]'), true);

    // THE FIRST SAVE OF THE EMPTY CONTROL IS REFUSED.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: DAY_REFUSAL })).toHaveCount(1);
    await expect(form).toBeVisible();

    // THE SECOND SAVE OF THE EMPTY CONTROL IS REFUSED AGAIN - with the SAME
    // words.  A second Save that only asks the painted control - a control
    // that is empty and that has NO bad input any more - would write a row
    // with NO expiry and it would upload the object of that row.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: DAY_REFUSAL })).toHaveCount(1);
    await expect(form).toBeVisible();

    // THE BARRIER OF THE NOTHING THAT WENT OUT - the log of the requests
    // stands still and it is read AFTER that.
    await waitForTheQuiet(page, log);

    expect(theCallsOfTheTable(log, 'compliance_documents', 'POST')).toEqual([]);
    expect(theCallsOfTheTable(log, 'compliance_documents', 'PATCH')).toEqual([]);
    expect(theUploadsOfTheBucket(log)).toEqual([]);

    const rowsAfter = await theRowsOfTheDocuments(page);

    expect(rowsAfter).toEqual(rowsBefore);
  });
});

// ---------------------------------------------------------------------------
// THE DAY THAT WAS TYPED IN HALF - THE METADATA OF A DOCUMENT (PR21, MF-1)
//
// WHAT IS PROVED HERE
//   * a day that was typed in half is refused with the words of the interface;
//   * the SECOND Save of the SAME form is refused with the SAME words;
//   * NO write goes out while the refusal stands - no PATCH of the metadata
//     and no object in the bucket;
//   * the row of the document keeps the day that it held: a refusal never
//     erases a day and never writes a NULL that the reader never asked for.
//
// THE ROW OF THE TEST
//   The document of this test is created through the interface with the
//   moment of the run in its type and in its filename: the row belongs to the
//   run and it stays there - the tests never delete anything.
// ---------------------------------------------------------------------------

test.describe('the day that was typed in half - the metadata of a document', () => {
  test.use({ locale: 'en-US' });

  test('refuses the SECOND Save of the metadata and does not erase the day of the row', async ({
    page,
  }) => {
    skipWithoutPreview();
    skipWithoutProject();
    skipWithout('ADMINISTRATION');

    const run = Date.now();
    const log: WatchedRequest[] = [];

    watchTheRequests(page, log);

    await login(page, 'ADMINISTRATION');

    await openTheTransporterOfTheSeed(page);

    // THE DOCUMENT OF THE RUN - it is created through the interface with a
    // day that is a day and with a file that is a few bytes long.
    const documentType = `E2E UI6 Repeated Save ${run}`;
    const file = theFileOfTheRun(run, 'repeated-save', 'pdf');

    await addADocument(page, {
      documentType,
      association: 'Transporter',
      expiry: '2028-02-02',
      file,
    });

    const row = await theRowOfTheDocumentOfTheRun(page, documentType);

    const id = String(row.id);
    const expiry = String(row.expiry_date);

    expect(expiry).toBe('2028-02-02');

    // THE COUNTS OF THE SETUP - the POST of the create and the upload of the
    // object of the run are the writes that the setup made.
    const postsOfTheSetup = theCallsOfTheTable(log, 'compliance_documents', 'POST').length;
    const uploadsOfTheSetup = theUploadsOfTheBucket(log).length;

    expect(postsOfTheSetup).toBe(1);
    expect(uploadsOfTheSetup).toBe(1);

    // THE EDIT OF THE METADATA - the day is typed in HALF.
    await theRowOfTheDocument(page, file.name)
      .getByRole('button', { name: /^edit metadata$/i })
      .click();

    const form = theFormOfTheEdit(page, id);

    await expect(form).toBeVisible();

    await partialDay(page, form.locator('input[name="expiry_date"]'), '2028-02-02');

    // THE FIRST SAVE IS REFUSED.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: DAY_REFUSAL })).toHaveCount(1);
    await expect(form).toBeVisible();

    // THE SECOND SAVE IS REFUSED AGAIN - with the SAME words.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: DAY_REFUSAL })).toHaveCount(1);
    await expect(form).toBeVisible();

    // THE DAY THAT WAS TYPED INTO AN EMPTY CONTROL (PR21, MF-1)
    //   The refusal painted the form again and the control of the day came
    //   back EMPTY.  The reader clears the day on purpose and types ONE
    //   segment of a day into the empty control: the digit fires no input
    //   event at all and the refusal of the day must stand all the same.
    await partialDayFromEmpty(page, form.locator('input[name="expiry_date"]'), true);

    // THE FIRST SAVE OF THE EMPTY CONTROL IS REFUSED.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: DAY_REFUSAL })).toHaveCount(1);
    await expect(form).toBeVisible();

    // THE SECOND SAVE OF THE EMPTY CONTROL IS REFUSED AGAIN - with the SAME
    // words.  A second Save that only asks the painted control - a control
    // that is empty and that has NO bad input any more - would send the EMPTY
    // day as a NULL and the row would lose the day that it holds.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: DAY_REFUSAL })).toHaveCount(1);
    await expect(form).toBeVisible();

    // THE BARRIER OF THE NOTHING THAT WENT OUT - the log of the requests
    // stands still and it is read AFTER that.
    await waitForTheQuiet(page, log);

    // NO NEW WRITE - the ONE POST of the setup and NO PATCH at all.
    expect(theCallsOfTheTable(log, 'compliance_documents', 'POST')).toHaveLength(postsOfTheSetup);
    expect(theCallsOfTheTable(log, 'compliance_documents', 'PATCH')).toEqual([]);
    expect(theUploadsOfTheBucket(log)).toHaveLength(uploadsOfTheSetup);

    // THE ROW IS THE ROW THAT IT WAS - the same id and the same day.
    const after = await theRowOfTheDocumentById(page, id);

    expect(String(after.id)).toBe(id);
    expect(String(after.expiry_date)).toBe(expiry);
  });
});

// ---------------------------------------------------------------------------
// THE READER THAT CHANGED - DECISION E12
// ---------------------------------------------------------------------------

test.describe('the reader that changed', () => {
  test('sends NOTHING when the reader of an open form is no longer the reader that is signed in', async ({
    context,
    page,
  }) => {
    skipWithoutPreview();
    skipWithoutProject();
    skipWithout('ADMINISTRATION');
    skipWithout('MANAGEMENT');

    const run = Date.now();
    const log: WatchedRequest[] = [];

    watchTheRequests(page, log);

    await login(page, 'ADMINISTRATION');

    const rowsBefore = await theRowsOfTheDocuments(page);

    await openTheTransporterOfTheSeed(page);

    const file = theFileOfTheRun(run, 'stale', 'pdf');

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = theFormOfTheAdd(page);

    await expect(form).toBeVisible();

    await form.locator('[name="document_type"]').fill(`E2E UI6 Stale ${run}`);
    await form.locator('[name="association"]').selectOption({ label: 'Transporter' });
    await form.locator('input[type="file"]').setInputFiles({
      name: file.name,
      mimeType: file.mimeType,
      buffer: file.bytes,
    });

    // A SECOND TAB OF THE SAME BROWSER SIGNS OUT AND SIGNS IN AS ANOTHER
    // READER - the session of this tab is the session of that reader now.
    const other = await context.newPage();

    try {
      await other.goto('/loads');

      await other.getByRole('button', { name: /^log out$/i }).click();

      await login(other, 'MANAGEMENT');
    } finally {
      await other.close();
    }

    // THE FORM OF THE READER THAT IS GONE IS NOT ON THE SCREEN ANY MORE.
    await expect(theFormOfTheAdd(page)).toHaveCount(0);

    // AND NOTHING WENT OUT UNDER THE NEXT READER.
    expect(theCallsOfTheTable(log, 'compliance_documents', 'POST')).toEqual([]);
    expect(theCallsOfTheTable(log, 'compliance_documents', 'PATCH')).toEqual([]);
    expect(theUploadsOfTheBucket(log)).toEqual([]);

    const rowsAfter = await theRowsOfTheDocuments(page);

    expect(rowsAfter).toEqual(rowsBefore);
  });
});
