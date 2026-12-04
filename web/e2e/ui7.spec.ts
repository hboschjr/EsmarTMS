import {
  expect,
  test,
  type BrowserContext,
  type Locator,
  type Page,
  type Response as BrowserResponse,
} from '@playwright/test';

// ---------------------------------------------------------------------------
// web/e2e/ui7.spec.ts - THE APPROVAL REQUESTS OF A TRANSPORTER (UI-7).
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
//   E2E_MANAGEMENT2_EMAIL / E2E_MANAGEMENT2_PASSWORD
//                                           the SECOND management user - the
//                                           decider of the approval of a
//                                           transporter.  It is provisioned
//                                           out of band and the tests that
//                                           need it SKIP themselves when it
//                                           is not in the environment.
//   E2E_NOACCESS_EMAIL / E2E_NOACCESS_PASSWORD   the user with NO interface - the
//                                           test that needs it SKIPS itself
//                                           when it is not in the environment
//   E2E_SUPABASE_URL                        the address of the project - PUBLIC
//   E2E_SUPABASE_ANON_KEY                   the public key of the project
//
// A test whose variables are missing SKIPS itself.  No credential is ever
// printed, no credential is ever written to a file and no signed URL ever
// leaves the browser.
//
// THE CONTRACT OF THE INTERFACE - the same contract as the mocked tests:
//   * the requests live in a SECTION of the detail of a transporter,
//     /transporters/<uuid>, BELOW the compliance documents: there is no route
//     and no nav item of their own;
//   * the heading of the section is an h2 that says 'Approval requests' and
//     the requests are TABLE ROWS under it;
//   * the buttons are exactly 'Request transporter approval', 'Request
//     payment-schedule confirmation', 'Decide', 'Approve', 'Reject', 'Cancel',
//     'Approve transporter' and 'Confirm payment schedule';
//   * the forms carry data-form = approval-create:<operation> |
//     approval-decision:<request id> and every form carries data-open-token;
//   * the field of the form of a creation is the ONLY field 'note'; the form
//     of a decision carries NO field at all;
//   * the refusal of the database is shown in a box with the role "alert" and
//     the words of the server are shown UNCHANGED;
//   * a write that changed no row says exactly 'No change was saved.';
//   * the instants are shown as 'YYYY-MM-DD HH:mm:ss SAST';
//   * the final step is a CONFIRM DIALOG with the exact wording of the
//     decision D19, the buttons 'Yes' and 'No', the focus on 'No' and the
//     Escape key on 'No'.
//
// WHERE THE WORDS OF THE SERVER COME FROM - and this is the truth of the LIVE
// database, not a weakening of a test:
//   * the interface NEVER offers the forbidden action - the requester gets no
//     'Decide' and a wrong role gets no 'Decide' and no final step.  The
//     words of the server are therefore proved with the session of the reader
//     against PostgREST, the way the mocked tests prove them;
//   * the refusal of the ROLE of a DECISION is SILENT in the live database:
//     the policy of the update (supabase/migrations/20261121090300_rls.sql:
//     the policy approval_requests_update) hides the row of the request from
//     the wrong role, so the answer is 200 with an empty list and the trigger
//     never speaks.  The words 'only management may decide a
//     transporter_approval request' and 'only finance or management may
//     decide a payment_schedule_confirmation request' are the words of the
//     trigger and the trigger only speaks to a role that the policy lets
//     through - to a service role or to the owner of the table.  The test
//     therefore proves that the wrong role SAVES NOTHING, which is the part
//     of the refusal that a user can reach;
//   * the refusal of the role of the FINAL STEP is NOT silent: the policy of
//     the update lets the administration through, the trigger speaks and the
//     words are exact.
//
// THE 403 OF A DIRECT INSERT
//   EVERY office role may insert a request - the policy approval_requests_insert
//   lets finance, administration, operations, management and hermes insert a
//   row of approval_requests - so no office user can be shown a 403 for the
//   insert of a request.  The 403 of a direct insert is proved with the same
//   helper on the transporters, where the roles of finance and operations may
//   not write a row.  A 403 for a request would need a user of a role that is
//   outside the policy and the live environment has no such user.
//
// THE SEED
//   The rows of the reads are the rows of the scenario 'E2E ui7 approvals' of
//   web/e2e/seed.sql - THREE SYNTHETIC DRAFT transporters with FIXED ids:
//     the transporter of the approval    e7e00000-0000-4000-8000-000000000001
//     the transporter of the schedule    e7e00000-0000-4000-8000-000000000002
//                                         its payment schedule is the LITERAL
//                                         text '30 days after the invoice'
//     the transporter of no schedule     e7e00000-0000-4000-8000-000000000003
//                                         its payment schedule IS NULL - a
//                                         missing schedule is allowed
//   The seed writes NO request history: the seeded rows are for the READS
//   and for the missing schedule and NOTHING else.
//
// THE TESTS ARE REPEATABLE
//   Every test that moves a transporter from draft to approved, or that
//   confirms a schedule, creates its OWN transporter through the real session
//   of an administration reader: the name and the code of that transporter
//   carry the moment of the run, so that a second run on the same data never
//   fights with the first one.  The tests never delete anything: the history
//   that they make stays - the forbidden attempts are ATTEMPTS that have to
//   be refused.
//
// THE ROWS OF THE DATABASE ARE READ WITH THE SESSION OF THE READER
//   The proofs of the RLS and of the server-stamped fields talk to PostgREST
//   from INSIDE the browser with the session of the reader.
//
// THE FORBIDDEN ATTEMPTS GO OUT WITH THE REQUEST CONTEXT OF THE PAGE
//   A direct POST or PATCH of a row is sent with page.request and with the
//   token of the session of the page.  The token is read into the test and it
//   is NEVER printed, never written and never part of a message of an
//   assertion.
//
// THE MONEY
//   UI-7 shows and writes NO amount: the payment schedule is opaque text and
//   it is never parsed.
//
// THE BROWSER OF THE TESTS
//   The browser runs in the time zone of the west of the Atlantic, so that an
//   instant that went through the clock of the browser would move: the
//   instants of the screen are the instants of the server in SAST.
//
// THESE TESTS ARE RED ON PURPOSE
//   The source of UI-7 does not exist yet: the tests describe the behaviour
//   that the source has to have.
// ---------------------------------------------------------------------------

// THE BROWSER OF THE TESTS - a timezone of the west, so that an instant that
// went through the clock of the browser would move.
test.use({ timezoneId: 'America/Los_Angeles' });

// THE TIME OF A TEST - the tests of the approvals carry up to three sessions
// and several reads of the database: the time of the configuration (60
// seconds) is too short for them.
test.setTimeout(120_000);

/** The roles of the office. */
const ROLES = ['OPERATIONS', 'MANAGEMENT', 'FINANCE', 'ADMINISTRATION'] as const;

/** A role of the office. */
type Role = (typeof ROLES)[number];

/**
 * A reader of the tests - a role of the office, the SECOND management user or
 * the user with NO interface.
 */
type Who = Role | 'MANAGEMENT2' | 'NOACCESS';

/** The id of the transporter of the approval of the seed. */
const SEED_APPROVAL_TRANSPORTER_ID = 'e7e00000-0000-4000-8000-000000000001';

/** The id of the transporter of the payment schedule of the seed. */
const SEED_SCHEDULE_TRANSPORTER_ID = 'e7e00000-0000-4000-8000-000000000002';

/** The id of the transporter of the missing payment schedule of the seed. */
const SEED_NO_SCHEDULE_TRANSPORTER_ID = 'e7e00000-0000-4000-8000-000000000003';

/** The heading of the section of the requests. */
const SECTION = 'Approval requests';

/** The state of a section that holds no request at all. */
const EMPTY = 'No approval requests for this transporter.';

/** The words of a write that changed no row. */
const NO_CHANGE = 'No change was saved.';

/** The wording of the dialog of the approval of a transporter. */
const APPROVE_DIALOG =
  'Approve this transporter and consume this approved request? The request cannot be used again.';

/** The wording of the dialog of the confirmation of a payment schedule. */
const CONFIRM_DIALOG =
  'Confirm this payment schedule and consume this approved request? The request cannot be used again.';

/** The operation of the approval of a transporter. */
const OPERATION_TRANSPORTER = 'transporter_approval';

/** The operation of the confirmation of a payment schedule. */
const OPERATION_SCHEDULE = 'payment_schedule_confirmation';

/** The payment schedule of the seed - the LITERAL text of it. */
const LITERAL_SCHEDULE = '30 days after the invoice';

/** The words of the trigger that refuses the decision of the requester. */
const SELF_REFUSAL = 'approval refused: the requester may not decide their own request';

/** The words of the trigger that refuses a name of the decider. */
const DECIDER_REFUSAL = 'approval refused: the decision fields belong to the decision branch';

/** The words of the trigger that refuses a name of the consumption. */
const CONSUMPTION_REFUSAL =
  'approval refused: the consumption of an approval request belongs to the final step';

/** The words of the trigger that refuses the approval of a transporter. */
const APPROVER_REFUSAL = 'approval refused: only management may approve a transporter';

/** The words of the trigger that refuses the confirmation of a schedule. */
const CONFIRMER_REFUSAL =
  'approval refused: only finance or management may confirm a payment schedule';

/** The words of the trigger that refuses the status of a consumed request. */
const CONSUMED_REFUSAL = 'approval refused: a consumed approval request may not change its status';

/** The words of the policy that refuses the insert of a row. */
const REFUSAL_OF_THE_INSERT = 'new row violates row-level security policy for table';

/**
 * The credentials of a reader.
 *
 * @param who the reader
 * @returns the credentials - empty when they are not in the environment
 */
function credentialsOf(who: Who): { email: string; password: string } {
  if (who === 'MANAGEMENT2') {
    return {
      email: process.env['E2E_MANAGEMENT2_EMAIL'] ?? '',
      password: process.env['E2E_MANAGEMENT2_PASSWORD'] ?? '',
    };
  }

  if (who === 'NOACCESS') {
    return {
      email: process.env['E2E_NOACCESS_EMAIL'] ?? '',
      password: process.env['E2E_NOACCESS_PASSWORD'] ?? '',
    };
  }

  return {
    email: process.env[`E2E_${who}_EMAIL`] ?? '',
    password: process.env[`E2E_${who}_PASSWORD`] ?? '',
  };
}

/**
 * Skips the test when the credentials of the reader are not in the
 * environment.
 *
 * @param who the reader
 * @returns nothing - the test skips itself
 */
function skipWithout(who: Who): void {
  const { email, password } = credentialsOf(who);

  test.skip(!email || !password, `the credentials of ${who} are not set`);
}

/**
 * Skips the test when the address of the preview is not in the environment.
 *
 * @returns nothing - the test skips itself
 */
function skipWithoutPreview(): void {
  test.skip(!process.env.E2E_BASE_URL, 'E2E_BASE_URL is not set');
}

/**
 * Skips the test when the address of the project is not in the environment.
 *
 * @returns nothing - the test skips itself
 */
function skipWithoutProject(): void {
  test.skip(
    !process.env.E2E_SUPABASE_URL || !process.env.E2E_SUPABASE_ANON_KEY,
    'E2E_SUPABASE_URL and E2E_SUPABASE_ANON_KEY are not set',
  );
}

/**
 * Signs a reader in.
 *
 *   The landing of the reader is the landing of HIS role: administration
 *   lands on the customers and the other office roles on the loads.
 *
 * @param page the page of the browser
 * @param who  the reader
 * @returns nothing - the reader is signed in
 */
async function login(page: Page, who: Who): Promise<void> {
  const { email, password } = credentialsOf(who);

  await page.goto('/login');
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole('button', { name: /sign in|log in/i }).click();

  if (who !== 'NOACCESS') await expect(page).toHaveURL(/\/(loads|customers)/);
}

/**
 * The readers of a test - ONE BROWSER AND ONE SESSION FOR EVERY READER.
 *
 *   Two users are two sessions: the session of a reader lives in the storage
 *   of his own browser, so two readers of the same test need two browsers.
 *   Every browser goes away with the test - no reader inherits the session of
 *   another reader.
 *
 * @param context the browser of the test
 * @param who     the readers
 * @param body    what the readers do
 * @returns nothing - every browser of the readers is closed again
 */
async function withReaders(
  context: BrowserContext,
  who: Who[],
  body: (pages: Page[]) => Promise<void>,
): Promise<void> {
  const browsers = await Promise.all(
    who.map(() => context.browser()!.newContext({ baseURL: process.env.E2E_BASE_URL })),
  );

  try {
    const pages: Page[] = [];

    for (const [index, browser] of browsers.entries()) {
      const page = await browser.newPage();

      await login(page, who[index]);

      pages.push(page);
    }

    await body(pages);
  } finally {
    for (const browser of browsers) await browser.close();
  }
}

/**
 * A FRESH BROWSER FOR A READER - and what the reader does in it.
 *
 * @param context the browser of the test
 * @param who     the reader
 * @param body    what the reader does
 * @returns nothing - the browser of the reader is closed again
 */
async function withAFreshReaderOf(
  context: BrowserContext,
  who: Who,
  body: (page: Page) => Promise<void>,
): Promise<void> {
  await withReaders(context, [who], async (pages) => {
    await body(pages[0]);
  });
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
}

/**
 * Watches the requests that the page sends to the project.
 *
 *   Only the requests of the address of the project are kept and only their
 *   method, their path without the query and the body of a call of PostgREST
 *   are kept.
 *
 * @param page the page of the browser
 * @param log  the log that the requests go into
 * @returns nothing - the log is filled while the page lives
 */
function watchTheRequests(page: Page, log: WatchedRequest[]): void {
  const project = new URL(process.env.E2E_SUPABASE_URL as string);

  page.on('request', (request) => {
    const address = new URL(request.url());

    if (address.origin !== project.origin) return;

    const table = /^\/rest\/v1\/([a-z_]+)/.exec(address.pathname)?.[1] ?? '';

    if (table === '') return;

    let body: unknown = null;

    const sent = request.postData();

    if (sent !== null && sent !== '') {
      try {
        body = JSON.parse(sent);
      } catch {
        body = null;
      }
    }

    log.push({
      order: log.length,
      method: request.method(),
      path: address.pathname,
      table,
      body,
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

// ---------------------------------------------------------------------------
// THE HELPERS OF THE RACES - THE STATE OF BEFORE AND THE ANSWER OF A WRITE
// ---------------------------------------------------------------------------

/**
 * The headers of an answer that is served again.
 *
 *   The length and the encoding are of the body that is served and NOT of the
 *   body of before: the answer of before is a body of another length.
 *
 * @param response the answer of the server
 * @returns the headers
 */
function theHeadersOfTheAnswer(response: BrowserResponse): Record<string, string> {
  const headers: Record<string, string> = {};

  for (const [name, value] of Object.entries(response.headers())) {
    const key = name.toLowerCase();

    if (key === 'content-length' || key === 'content-encoding') continue;

    headers[key] = value;
  }

  return headers;
}

/**
 * The answer of BEFORE - the answer of the server that is kept and served
 * again.
 */
interface StaleAnswer {
  /** The status of the answer. */
  status: number;
  /** The headers of the answer - without the length and the encoding. */
  headers: Record<string, string>;
  /** The body of the answer. */
  body: Promise<string>;
}

/**
 * The frozen reads of a page.
 */
interface FrozenReads {
  /** Whether the answer of BEFORE is captured. */
  isCaptured(): boolean;
  /** The body of the answer of BEFORE. */
  body(): Promise<string>;
  /** Removes the route - the reads of the page are the reads of the server again. */
  release(): Promise<void>;
}

/**
 * Freezes the reads of ONE table of a page - the page keeps the state of
 * BEFORE.
 *
 *   The FIRST read of the page goes to the server and its answer is kept.
 *   Every read after it is answered with that answer: the page believes that
 *   nothing has changed.  ONLY THE READS ARE FROZEN - every other request of
 *   the page, the writes especially, goes to the server as it is.  The race of
 *   the test is therefore a race AT THE SERVER and not a refusal of the
 *   client: the write of the second actor goes out and the database answers
 *   that it changed no row.
 *
 *   The answer of before is the answer of the SERVER and not a hand-made one:
 *   it is the answer that the browser really got, with its headers and its
 *   body, so that the page reads it exactly as it reads the server.
 *
 * @param page  the page of the browser
 * @param table the table of the read
 * @param match the test of the query of the read
 * @returns the frozen reads of the page
 */
async function freezeTheReadsOf(
  page: Page,
  table: string,
  match: (url: URL) => boolean,
): Promise<FrozenReads> {
  let answer: StaleAnswer | null = null;
  let captured = false;

  page.on('response', (response) => {
    // ONLY THE FIRST ANSWER IS KEPT - it is the state of BEFORE.
    if (answer !== null) return;

    const url = new URL(response.url());

    if (url.pathname !== `/rest/v1/${table}`) return;
    if (!match(url)) return;
    if (response.request().method() !== 'GET') return;

    const body = response.text().catch(() => '');

    answer = {
      status: response.status(),
      headers: theHeadersOfTheAnswer(response),
      body,
    };

    void body.then(() => {
      captured = true;
    });
  });

  const predicate = (url: URL): boolean => url.pathname === `/rest/v1/${table}` && match(url);

  await page.route(predicate, async (route) => {
    // A WRITE GOES TO THE SERVER AS IT IS - and so does a read that has no
    // answer of before yet.
    if (route.request().method() !== 'GET' || answer === null) {
      await route.continue();
      return;
    }

    await route.fulfill({
      status: answer.status,
      headers: answer.headers,
      body: await answer.body,
    });
  });

  return {
    isCaptured: () => captured,
    body: async () => (answer === null ? '' : await answer.body),
    release: async () => {
      await page.unroute(predicate);
    },
  };
}

/**
 * The answer of a write that a test watched.
 */
interface WatchedAnswer {
  /** The status of the answer. */
  status: number;
  /** The body of the answer - the text of the JSON. */
  text: string;
}

/**
 * Watches the answers of the writes of ONE table of a page.
 *
 *   Only the status and the body are kept: the body of the answer of a write
 *   carries no secret - it is the row of the write or the empty list of a
 *   write that changed no row.
 *
 * @param page   the page of the browser
 * @param table  the table of the write
 * @param method the method of the write
 * @param log    the log that the answers go into
 * @returns nothing - the log is filled while the page lives
 */
function watchTheAnswersOf(
  page: Page,
  table: string,
  method: string,
  log: WatchedAnswer[],
): void {
  page.on('response', (response) => {
    const url = new URL(response.url());

    if (url.pathname !== `/rest/v1/${table}`) return;
    if (response.request().method() !== method) return;

    void response.text().then(
      (text) => {
        log.push({ status: response.status(), text });
      },
      () => {
        log.push({ status: response.status(), text: '' });
      },
    );
  });
}

// ---------------------------------------------------------------------------
// THE HELPERS OF THE SECTION OF THE REQUESTS
// ---------------------------------------------------------------------------

/**
 * The instant of the server as the screen shows it - 'YYYY-MM-DD HH:mm:ss
 * SAST'.
 *
 *   The conversion is explicit and it is the zone of Johannesburg: the clock
 *   of the browser is never the clock of the screen.
 *
 * @param iso the instant of the server
 * @returns the words of the screen
 */
function theSastOf(iso: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Johannesburg',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(iso));

  const value: Record<string, string> = {};

  for (const part of parts) value[part.type] = part.value;

  return `${value.year}-${value.month}-${value.day} ${value.hour}:${value.minute}:${value.second} SAST`;
}

/**
 * Opens the detail of a transporter and waits for the section of the
 * requests.
 *
 * @param page          the page of the browser
 * @param transporterId the id of the transporter
 * @returns nothing - the section is on the screen
 */
async function openTheSection(page: Page, transporterId: string): Promise<void> {
  await page.goto(`/transporters/${transporterId}`);

  await expect(page).toHaveURL(new RegExp(`/transporters/${transporterId}$`, 'i'));
  await expect(page.getByRole('heading', { name: SECTION, level: 2 })).toBeVisible();
}

/**
 * The words of the alerts that are on the screen.
 *
 * @param page the page of the browser
 * @returns the words of every alert
 */
async function theAlertsOfThePage(page: Page): Promise<string[]> {
  return page.getByRole('alert').allTextContents();
}

/**
 * The row of ONE request of the screen - the row that holds the words.
 *
 * @param page the page of the browser
 * @param id   the id of the request
 * @returns the row
 */
function theRowOfTheRequest(page: Page, id: string): Locator {
  return page.getByRole('row').filter({ hasText: id });
}

/**
 * The row of ONE request of the screen that holds a note.
 *
 * @param page the page of the browser
 * @param note the note of the request
 * @returns the row
 */
function theRowOfTheNote(page: Page, note: string): Locator {
  return page.getByRole('row').filter({ hasText: note });
}

/**
 * The form of the creation of a request of ONE operation.
 *
 * @param page      the page of the browser
 * @param operation the operation of the request
 * @returns the form
 */
function theFormOfTheCreate(page: Page, operation: string): Locator {
  return page.locator(`form[data-form="approval-create:${operation}"]`);
}

/**
 * The form of the decision of ONE request.
 *
 * @param page the page of the browser
 * @param id   the id of the request
 * @returns the form
 */
function theFormOfTheDecision(page: Page, id: string): Locator {
  return page.locator(`form[data-form="approval-decision:${id}"]`);
}

/**
 * The button of the preparation of the approval of a transporter.
 *
 * @param page the page of the browser
 * @returns the button
 */
function theButtonOfTheApproval(page: Page): Locator {
  return page.getByRole('button', { name: /^request transporter approval$/i });
}

/**
 * The button of the preparation of the confirmation of a schedule.
 *
 * @param page the page of the browser
 * @returns the button
 */
function theButtonOfTheSchedule(page: Page): Locator {
  return page.getByRole('button', { name: /^request payment-schedule confirmation$/i });
}

/**
 * Raises a request through the interface and waits for it.
 *
 *   The note is the mark of the request: the test finds the row of the
 *   request by the note that it typed.
 *
 * @param page      the page of the browser
 * @param operation the operation of the request
 * @param note      the note of the request
 * @returns nothing - the request is on the screen
 */
async function raiseARequest(page: Page, operation: string, note: string): Promise<void> {
  const button =
    operation === OPERATION_TRANSPORTER ? theButtonOfTheApproval(page) : theButtonOfTheSchedule(page);

  await button.click();

  const form = theFormOfTheCreate(page, operation);

  await expect(form).toBeVisible();

  await form.locator('[name="note"]').fill(note);

  await form.getByRole('button', { name: /^save$/i }).click();

  await expect(theRowOfTheNote(page, note)).toBeVisible();
}

/**
 * Decides ONE request through the interface - the Decide button, the form and
 * the answer.
 *
 * @param page   the page of the browser
 * @param id     the id of the request
 * @param answer 'approve' or 'reject'
 * @returns nothing - the decision is on the screen
 */
async function decideARequest(page: Page, id: string, answer: 'approve' | 'reject'): Promise<void> {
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
function theDialogOfTheFinalStep(page: Page): Locator {
  return page.locator('dialog.confirm');
}

/**
 * The words of the confirm dialog of the final step.
 *
 * @param page the page of the browser
 * @returns the words of the dialog
 */
async function theWordsOfTheDialog(page: Page): Promise<string> {
  return (await theDialogOfTheFinalStep(page).innerText()).trim();
}

/**
 * Opens the confirm dialog of the final step - the button of the row and
 * nothing else.
 *
 * @param page the page of the browser
 * @param id   the id of the request
 * @param name the name of the button - 'Approve transporter' or
 *             'Confirm payment schedule'
 * @returns nothing - the dialog is on the screen
 */
async function openTheFinalStep(page: Page, id: string, name: RegExp): Promise<void> {
  await theRowOfTheRequest(page, id).getByRole('button', { name }).click();

  await expect(theDialogOfTheFinalStep(page)).toBeVisible();
}

/**
 * Answers the confirm dialog of the final step.
 *
 * @param page   the page of the browser
 * @param answer 'yes' or 'no'
 * @returns nothing - the dialog is closed again
 */
async function answerTheFinalStep(page: Page, answer: 'yes' | 'no'): Promise<void> {
  const dialog = theDialogOfTheFinalStep(page);

  await expect(dialog).toBeVisible();

  await dialog.getByRole('button', { name: answer === 'yes' ? /^yes$/i : /^no$/i }).click();
}

/**
 * The rows of the requests of ONE transporter - read with the session of the
 * reader.
 *
 * @param page          the page of the browser
 * @param transporterId the id of the transporter
 * @returns the rows of the requests
 */
async function theRowsOfTheRequests(
  page: Page,
  transporterId: string,
): Promise<Record<string, unknown>[]> {
  return rowsOfTheDatabase(
    page,
    'approval_requests',
    `?target_id=eq.${transporterId}&select=*&order=id.asc`,
  );
}

/**
 * The request that carries a note - the row of the request.
 *
 * @param rows the rows of the requests
 * @param note the note of the request
 * @returns the row of the request
 */
function theRequestOfTheNote(
  rows: Record<string, unknown>[],
  note: string,
): Record<string, unknown> {
  const found = rows.find((row) => String(row.note ?? '') === note);

  expect(found, `there is no request with the note ${note}`).toBeDefined();

  return found as Record<string, unknown>;
}

/**
 * The state of ONE transporter - read with the session of the reader.
 *
 * @param page          the page of the browser
 * @param transporterId the id of the transporter
 * @returns the row of the transporter
 */
async function theStateOfTheTransporter(
  page: Page,
  transporterId: string,
): Promise<Record<string, unknown>> {
  const rows = await rowsOfTheDatabase(page, 'transporters', `?id=eq.${transporterId}&select=*`);

  expect(rows, `there is no transporter ${transporterId}`).toHaveLength(1);

  return rows[0];
}

/**
 * The status of ONE request - read with the session of the reader.
 *
 * @param page          the page of the browser
 * @param transporterId the id of the transporter
 * @param id            the id of the request
 * @returns the status of the request
 */
async function theStatusOfTheRequest(
  page: Page,
  transporterId: string,
  id: string,
): Promise<string> {
  const rows = await theRowsOfTheRequests(page, transporterId);

  const found = rows.find((row) => String(row.id ?? '') === id);

  return String(found?.status ?? '');
}

/**
 * Creates a transporter of this run - through the REAL session of an
 * administration reader.
 *
 *   The transporter carries the moment of the run in its name and in its
 *   code, so that a second run on the same data never fights with the first
 *   one.  The row is born a draft - the trigger of the server decides that -
 *   and the test never deletes it and never changes it.
 *
 * @param admin    the page of the administration reader
 * @param run      the moment of the run
 * @param kind     the kind of the transporter - 'approval' or 'schedule'
 * @param schedule the payment schedule of the transporter - null for none
 * @returns the row of the new transporter
 */
async function createATransporterOfTheRun(
  admin: Page,
  run: number,
  kind: string,
  schedule: string | null,
): Promise<Record<string, unknown>> {
  const name = `E2E UI7 transporter ${kind} ${run}`;
  const code = `E2EUI7${kind.toUpperCase()}${run}`;

  const answer = await callTheProject(
    admin,
    '/rest/v1/transporters',
    'POST',
    '',
    { name, sage_code: code, sage_name: name, payment_schedule: schedule },
    { 'Content-Type': 'application/json', Prefer: 'return=representation' },
  );

  expect(answer.status, `the insert of the transporter answered ${answer.status}`).toBe(201);

  const body = bodyOfTheAnswer(answer);

  expect(Array.isArray(body), 'the insert of the transporter returned no row').toBe(true);

  const rows = body as Record<string, unknown>[];

  expect(rows).toHaveLength(1);

  const row = rows[0];

  expect(String(row.id ?? '')).not.toBe('');
  expect(row.status).toBe('draft');

  return row;
}

// ---------------------------------------------------------------------------
// THE SECTION OF THE REQUESTS AND THE ROLES
// ---------------------------------------------------------------------------

test.describe('the section of the approval requests', () => {
  for (const role of ROLES) {
    test(`${role} reads the section of the approval requests of the transporter`, async ({
      page,
    }) => {
      skipWithoutPreview();
      skipWithoutProject();
      skipWithout(role);

      await login(page, role);

      await openTheSection(page, SEED_APPROVAL_TRANSPORTER_ID);

      // THE SECTION IS THERE AND IT IS EMPTY - the seed writes NO request.
      await expect(page.getByText(EMPTY)).toBeVisible();

      // THE TWO BUTTONS OF THE PREPARATION ARE THERE - every office role may
      // prepare a request of either operation.
      await expect(theButtonOfTheApproval(page)).toBeVisible();
      await expect(theButtonOfTheSchedule(page)).toBeVisible();

      // AND THERE IS NO DECISION AND NO FINAL STEP - there is no request to
      // decide and no request to finish.
      await expect(page.getByRole('button', { name: /^decide$/i })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^approve transporter$/i })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^confirm payment schedule$/i })).toHaveCount(0);
      await expect(page.locator('form[data-form^="approval-"]')).toHaveCount(0);
    });
  }

  for (const role of ROLES) {
    test(`${role} may raise a request of the transporter approval and of the payment schedule`, async ({
      context,
    }) => {
      skipWithoutPreview();
      skipWithoutProject();
      skipWithout('ADMINISTRATION');
      skipWithout(role);

      const run = Date.now();

      await withReaders(context, ['ADMINISTRATION', role], async ([admin, reader]) => {
        const transporter = await createATransporterOfTheRun(admin, run, 'approval', LITERAL_SCHEDULE);

        const id = String(transporter.id ?? '');

        const log: WatchedRequest[] = [];

        watchTheRequests(reader, log);

        await openTheSection(reader, id);

        const noteOfTheApproval = `E2E UI7 note ${role} ${run}`;
        const noteOfTheSchedule = `E2E UI7 schedule note ${role} ${run}`;

        await raiseARequest(reader, OPERATION_TRANSPORTER, noteOfTheApproval);
        await raiseARequest(reader, OPERATION_SCHEDULE, noteOfTheSchedule);

        // THE TWO REQUESTS ARE THERE AND THEY WAIT FOR A DECISION.
        const rows = await theRowsOfTheRequests(reader, id);

        expect(rows).toHaveLength(2);

        const session = await sessionOfTheReader(reader);

        const approval = theRequestOfTheNote(rows, noteOfTheApproval);
        const schedule = theRequestOfTheNote(rows, noteOfTheSchedule);

        expect(approval.operation).toBe(OPERATION_TRANSPORTER);
        expect(schedule.operation).toBe(OPERATION_SCHEDULE);

        for (const request of [approval, schedule]) {
          expect(request.target_id).toBe(id);
          expect(request.status).toBe('pending');
          expect(request.requested_by).toBe(session.userId);
          expect(request.decided_by).toBeNull();
          expect(request.decided_at).toBeNull();
          expect(request.consumed_by).toBeNull();
          expect(request.consumed_at).toBeNull();
        }

        // THE ROWS CARRY THE OPERATION AND THE NOTE AS THEY WERE TYPED.
        await expect(theRowOfTheRequest(reader, String(approval.id ?? ''))).toContainText(
          OPERATION_TRANSPORTER,
        );
        await expect(theRowOfTheRequest(reader, String(approval.id ?? ''))).toContainText(
          noteOfTheApproval,
        );
        await expect(theRowOfTheRequest(reader, String(schedule.id ?? ''))).toContainText(
          OPERATION_SCHEDULE,
        );

        // THE POST CARRIES THE OPERATION, THE TARGET AND THE NOTE AND NOTHING
        // ELSE - no id, no requester, no status and no decision.
        const inserts = theCallsOfTheTable(log, 'approval_requests', 'POST');

        expect(inserts).toHaveLength(2);

        expect(theRowOfTheBody(inserts[0])).toEqual({
          operation: OPERATION_TRANSPORTER,
          target_id: id,
          note: noteOfTheApproval,
        });
        expect(theRowOfTheBody(inserts[1])).toEqual({
          operation: OPERATION_SCHEDULE,
          target_id: id,
          note: noteOfTheSchedule,
        });

        // THE PREPARATION CHANGES NOTHING OF THE TRANSPORTER.
        expect(theCallsOfTheTable(log, 'transporters', 'PATCH')).toEqual([]);

        const state = await theStateOfTheTransporter(reader, id);

        expect(state.status).toBe('draft');
        expect(state.approved_by).toBeNull();
        expect(state.approved_at).toBeNull();
        expect(state.payment_schedule).toBe(LITERAL_SCHEDULE);
        expect(state.payment_schedule_confirmed_by).toBeNull();
        expect(state.payment_schedule_confirmed_at).toBeNull();
      });
    });
  }

  test('a role with no interface gets no section of the approval requests', async ({ page }) => {
    skipWithoutPreview();
    skipWithoutProject();
    skipWithout('NOACCESS');

    await login(page, 'NOACCESS');

    await page.goto(`/transporters/${SEED_APPROVAL_TRANSPORTER_ID}`);

    // NO SECTION, NO BUTTON, NO FORM - the user with no interface gets no
    // interface of the approvals at all.
    await expect(page.getByRole('heading', { name: SECTION, level: 2 })).toHaveCount(0);
    await expect(theButtonOfTheApproval(page)).toHaveCount(0);
    await expect(theButtonOfTheSchedule(page)).toHaveCount(0);
    await expect(page.locator('form[data-form^="approval-"]')).toHaveCount(0);
  });
});

// ---------------------------------------------------------------------------
// THE APPROVAL OF A TRANSPORTER - THE REQUEST, THE DECISION AND THE FINAL STEP
// ---------------------------------------------------------------------------

test.describe('the approval of a transporter', () => {
  test('management raises the request, the second management user decides it and approves the transporter', async ({
    context,
  }) => {
    skipWithoutPreview();
    skipWithoutProject();
    skipWithout('ADMINISTRATION');
    skipWithout('MANAGEMENT');
    skipWithout('MANAGEMENT2');

    const run = Date.now();

    await withReaders(
      context,
      ['ADMINISTRATION', 'MANAGEMENT', 'MANAGEMENT2'],
      async ([admin, first, second]) => {
        const transporter = await createATransporterOfTheRun(admin, run, 'approval', null);

        const id = String(transporter.id ?? '');
        const note = `E2E UI7 transporter approval ${run}`;

        const logOfTheFirst: WatchedRequest[] = [];

        watchTheRequests(first, logOfTheFirst);

        const logOfTheSecond: WatchedRequest[] = [];

        watchTheRequests(second, logOfTheSecond);

        // THE FIRST MANAGEMENT USER PREPARES THE REQUEST.
        await openTheSection(first, id);

        await raiseARequest(first, OPERATION_TRANSPORTER, note);

        const request = theRequestOfTheNote(await theRowsOfTheRequests(first, id), note);
        const requestId = String(request.id ?? '');
        const sessionOfTheFirst = await sessionOfTheReader(first);

        expect(request.status).toBe('pending');
        expect(request.requested_by).toBe(sessionOfTheFirst.userId);

        // THE POST OF THE REQUEST CARRIES THE OPERATION, THE TARGET AND THE
        // NOTE AND NOTHING ELSE.
        const inserts = theCallsOfTheTable(logOfTheFirst, 'approval_requests', 'POST');

        expect(inserts).toHaveLength(1);
        expect(theRowOfTheBody(inserts[0])).toEqual({
          operation: OPERATION_TRANSPORTER,
          target_id: id,
          note,
        });

        // THE REQUESTER SEES NO DECISION - he may never decide his own
        // request.
        await expect(
          theRowOfTheRequest(first, requestId).getByRole('button', { name: /^decide$/i }),
        ).toHaveCount(0);

        // THE SECOND MANAGEMENT USER DECIDES THE REQUEST OF THE OTHER.
        await openTheSection(second, id);

        const row = theRowOfTheRequest(second, requestId);

        await expect(row).toBeVisible();
        await expect(row).toContainText(note);

        await decideARequest(second, requestId, 'approve');

        await expect
          .poll(async () => theStatusOfTheRequest(second, id, requestId), {
            timeout: 20_000,
            message: 'the decision never came',
          })
          .toBe('approved');

        const decided = theRequestOfTheNote(await theRowsOfTheRequests(second, id), note);
        const sessionOfTheSecond = await sessionOfTheReader(second);

        expect(decided.decided_by).toBe(sessionOfTheSecond.userId);
        expect(String(decided.decided_at ?? '')).not.toBe('');
        expect(decided.consumed_by).toBeNull();
        expect(decided.consumed_at).toBeNull();

        // THE DECISION PATCH CARRIES THE STATUS AND NOTHING ELSE.
        const decisions = theCallsOfTheTable(logOfTheSecond, 'approval_requests', 'PATCH');

        expect(decisions).toHaveLength(1);
        expect(Object.keys(theRowOfTheBody(decisions[0]))).toEqual(['status']);
        expect(theRowOfTheBody(decisions[0]).status).toBe('approved');

        // THE APPROVAL ALONE CHANGES NOTHING OF THE TRANSPORTER - the
        // transporter is still a draft.
        const beforeTheFinalStep = await theStateOfTheTransporter(second, id);

        expect(beforeTheFinalStep.status).toBe('draft');
        expect(beforeTheFinalStep.approved_by).toBeNull();
        expect(beforeTheFinalStep.approved_at).toBeNull();

        // THE DECIDER SEES THE FINAL STEP.
        await expect(
          theRowOfTheRequest(second, requestId).getByRole('button', {
            name: /^approve transporter$/i,
          }),
        ).toBeVisible();

        await openTheFinalStep(second, requestId, /^approve transporter$/i);

        // THE DIALOG SAYS THE EXACT WORDS AND THE FOCUS STARTS ON 'No'.
        expect(await theWordsOfTheDialog(second)).toContain(APPROVE_DIALOG);

        const focused = await second.evaluate(() => document.activeElement?.textContent ?? '');

        expect(focused.trim()).toBe('No');

        await answerTheFinalStep(second, 'yes');

        // THE TRANSPORTER IS APPROVED BY THE DECIDER.
        await expect
          .poll(async () => String((await theStateOfTheTransporter(second, id)).status ?? ''), {
            timeout: 20_000,
            message: 'the approval never came',
          })
          .toBe('approved');

        const approved = await theStateOfTheTransporter(second, id);

        expect(approved.status).toBe('approved');
        expect(approved.approved_by).toBe(sessionOfTheSecond.userId);
        expect(String(approved.approved_at ?? '')).not.toBe('');

        // THE APPROVAL PATCH CARRIES THE STATUS AND NOTHING ELSE - never the
        // approver, never the moment and never the consumption.
        const approvals = theCallsOfTheTable(logOfTheSecond, 'transporters', 'PATCH');

        expect(approvals).toHaveLength(1);
        expect(Object.keys(theRowOfTheBody(approvals[0]))).toEqual(['status']);
        expect(theRowOfTheBody(approvals[0]).status).toBe('approved');

        // THE REQUEST IS CONSUMED - the request of the approval may never
        // carry a second one.
        const consumed = theRequestOfTheNote(await theRowsOfTheRequests(second, id), note);

        expect(consumed.status).toBe('approved');
        expect(consumed.consumed_by).toBe(sessionOfTheSecond.userId);
        expect(String(consumed.consumed_at ?? '')).not.toBe('');

        // THE SCREEN SHOWS THE INSTANTS OF SAST.
        await expect(theRowOfTheRequest(second, requestId)).toContainText(
          theSastOf(String(consumed.decided_at ?? '')),
        );
        await expect(theRowOfTheRequest(second, requestId)).toContainText(
          theSastOf(String(consumed.consumed_at ?? '')),
        );

        // THE CONSUMED ROW IS HISTORY - it carries no button any more.
        await expect(theRowOfTheRequest(second, requestId).getByRole('button')).toHaveCount(0);

        // AND THE TRANSPORTER IS APPROVED - so nobody may ask for its approval
        // any more.
        await expect(theButtonOfTheApproval(second)).toHaveCount(0);
      },
    );
  });

  test('the requester may never decide their own request', async ({ context }) => {
    skipWithoutPreview();
    skipWithoutProject();
    skipWithout('ADMINISTRATION');
    skipWithout('MANAGEMENT');

    const run = Date.now();

    await withReaders(context, ['ADMINISTRATION', 'MANAGEMENT'], async ([admin, first]) => {
      const transporter = await createATransporterOfTheRun(admin, run, 'approval', null);

      const id = String(transporter.id ?? '');
      const note = `E2E UI7 self ${run}`;

      await openTheSection(first, id);

      await raiseARequest(first, OPERATION_TRANSPORTER, note);

      const request = theRequestOfTheNote(await theRowsOfTheRequests(first, id), note);
      const requestId = String(request.id ?? '');

      // HIS OWN ROW CARRIES NO DECISION - the interface never offers it.
      await expect(
        theRowOfTheRequest(first, requestId).getByRole('button', { name: /^decide$/i }),
      ).toHaveCount(0);

      // AND THE DATABASE REFUSES HIS OWN DECISION WITH THE EXACT WORDS.
      const answer = await callTheProject(
        first,
        '/rest/v1/approval_requests',
        'PATCH',
        `?id=eq.${requestId}&status=eq.pending&consumed_at=is.null`,
        { status: 'approved' },
        { 'Content-Type': 'application/json', Prefer: 'return=representation' },
      );

      expect(
        answer.status,
        `the decision of the requester answered ${answer.status}`,
      ).toBeGreaterThanOrEqual(400);

      const body = bodyOfTheAnswer(answer) as { message?: string };

      expect(String(body.message ?? '')).toContain(SELF_REFUSAL);

      // THE REQUEST IS STILL PENDING - nothing was saved.
      const after = theRequestOfTheNote(await theRowsOfTheRequests(first, id), note);

      expect(after.status).toBe('pending');
      expect(after.decided_by).toBeNull();
      expect(after.decided_at).toBeNull();
      expect(after.consumed_by).toBeNull();
    });
  });
});

// ---------------------------------------------------------------------------
// THE CONFIRMATION OF A PAYMENT SCHEDULE
// ---------------------------------------------------------------------------

test.describe('the confirmation of a payment schedule', () => {
  test('administration raises the request, finance decides it and confirms the payment schedule', async ({
    context,
  }) => {
    skipWithoutPreview();
    skipWithoutProject();
    skipWithout('ADMINISTRATION');
    skipWithout('FINANCE');

    const run = Date.now();

    await withReaders(context, ['ADMINISTRATION', 'FINANCE'], async ([admin, finance]) => {
      const transporter = await createATransporterOfTheRun(admin, run, 'schedule', LITERAL_SCHEDULE);

      const id = String(transporter.id ?? '');
      const note = `E2E UI7 schedule ${run}`;

      const log: WatchedRequest[] = [];

      watchTheRequests(finance, log);

      // THE ADMINISTRATION PREPARES THE REQUEST OF THE SCHEDULE.
      await openTheSection(admin, id);

      await raiseARequest(admin, OPERATION_SCHEDULE, note);

      const request = theRequestOfTheNote(await theRowsOfTheRequests(admin, id), note);
      const requestId = String(request.id ?? '');

      expect(request.status).toBe('pending');

      // THE FINANCE DECIDES THE REQUEST OF THE OTHER.
      await openTheSection(finance, id);

      await decideARequest(finance, requestId, 'approve');

      await expect
        .poll(async () => theStatusOfTheRequest(finance, id, requestId), {
          timeout: 20_000,
          message: 'the decision never came',
        })
        .toBe('approved');

      // THE DECIDER SEES THE FINAL STEP - the dialog says the exact words and
      // shows the schedule as the OPAQUE TEXT that it is.
      await expect(
        theRowOfTheRequest(finance, requestId).getByRole('button', {
          name: /^confirm payment schedule$/i,
        }),
      ).toBeVisible();

      await openTheFinalStep(finance, requestId, /^confirm payment schedule$/i);

      const words = await theWordsOfTheDialog(finance);

      expect(words).toContain(CONFIRM_DIALOG);
      expect(words).toContain(LITERAL_SCHEDULE);

      await answerTheFinalStep(finance, 'yes');

      // THE SCHEDULE IS CONFIRMED BY THE DECIDER.
      await expect
        .poll(
          async () => String((await theStateOfTheTransporter(finance, id)).payment_schedule_confirmed_by ?? ''),
          { timeout: 20_000, message: 'the confirmation never came' },
        )
        .not.toBe('');

      const state = await theStateOfTheTransporter(finance, id);
        const sessionOfTheFinance = await sessionOfTheReader(finance);

      expect(state.payment_schedule_confirmed_by).toBe(sessionOfTheFinance.userId);
      expect(String(state.payment_schedule_confirmed_at ?? '')).not.toBe('');
      expect(state.payment_schedule).toBe(LITERAL_SCHEDULE);

      // THE CONFIRMATION APPROVES NOTHING - the transporter is still a draft.
      expect(state.status).toBe('draft');
      expect(state.approved_by).toBeNull();

      // THE CONFIRMATION PATCH CARRIES THE CONFIRMER AND NOTHING ELSE - never
      // the terms of the schedule and never the moment.
      const confirmations = theCallsOfTheTable(log, 'transporters', 'PATCH');

      expect(confirmations).toHaveLength(1);
      expect(Object.keys(theRowOfTheBody(confirmations[0]))).toEqual(['payment_schedule_confirmed_by']);
      expect(theRowOfTheBody(confirmations[0]).payment_schedule_confirmed_by).toBe(
        sessionOfTheFinance.userId,
      );

      // THE REQUEST IS CONSUMED.
      const consumed = theRequestOfTheNote(await theRowsOfTheRequests(finance, id), note);

      expect(consumed.consumed_by).toBe(sessionOfTheFinance.userId);
      expect(String(consumed.consumed_at ?? '')).not.toBe('');
    });
  });

  test('administration raises the request, management decides it and confirms the payment schedule', async ({
    context,
  }) => {
    skipWithoutPreview();
    skipWithoutProject();
    skipWithout('ADMINISTRATION');
    skipWithout('MANAGEMENT');

    const run = Date.now();

    await withReaders(context, ['ADMINISTRATION', 'MANAGEMENT'], async ([admin, management]) => {
      const transporter = await createATransporterOfTheRun(admin, run, 'schedule', LITERAL_SCHEDULE);

      const id = String(transporter.id ?? '');
      const note = `E2E UI7 schedule management ${run}`;

      // THE ADMINISTRATION PREPARES THE REQUEST OF THE SCHEDULE.
      await openTheSection(admin, id);

      await raiseARequest(admin, OPERATION_SCHEDULE, note);

      const request = theRequestOfTheNote(await theRowsOfTheRequests(admin, id), note);
      const requestId = String(request.id ?? '');

      // THE MANAGEMENT DECIDES THE REQUEST OF THE OTHER AND FINISHES IT.
      await openTheSection(management, id);

      await decideARequest(management, requestId, 'approve');

      await expect
        .poll(async () => theStatusOfTheRequest(management, id, requestId), {
          timeout: 20_000,
          message: 'the decision never came',
        })
        .toBe('approved');

      await expect(
        theRowOfTheRequest(management, requestId).getByRole('button', {
          name: /^confirm payment schedule$/i,
        }),
      ).toBeVisible();

      await openTheFinalStep(management, requestId, /^confirm payment schedule$/i);

      expect(await theWordsOfTheDialog(management)).toContain(CONFIRM_DIALOG);

      await answerTheFinalStep(management, 'yes');

      await expect
        .poll(
          async () =>
            String((await theStateOfTheTransporter(management, id)).payment_schedule_confirmed_by ?? ''),
          { timeout: 20_000, message: 'the confirmation never came' },
        )
        .not.toBe('');

      const state = await theStateOfTheTransporter(management, id);
      const sessionOfTheManagement = await sessionOfTheReader(management);

      expect(state.payment_schedule_confirmed_by).toBe(sessionOfTheManagement.userId);
      expect(state.payment_schedule).toBe(LITERAL_SCHEDULE);
      expect(state.status).toBe('draft');

      // THE REQUEST IS CONSUMED BY THE DECIDER.
      const consumed = theRequestOfTheNote(await theRowsOfTheRequests(management, id), note);

      expect(consumed.consumed_by).toBe(sessionOfTheManagement.userId);
      expect(String(consumed.consumed_at ?? '')).not.toBe('');
    });
  });

  test('a missing schedule may be confirmed', async ({ context }) => {
    skipWithoutPreview();
    skipWithoutProject();
    skipWithout('ADMINISTRATION');
    skipWithout('FINANCE');

    const run = Date.now();

    await withReaders(context, ['ADMINISTRATION', 'FINANCE'], async ([admin, finance]) => {
      const transporter = await createATransporterOfTheRun(admin, run, 'no schedule', null);

      const id = String(transporter.id ?? '');
      const note = `E2E UI7 no schedule ${run}`;

      const state = await theStateOfTheTransporter(admin, id);

      // THE TRANSPORTER HAS NO SCHEDULE - a missing schedule is allowed.
      expect(state.payment_schedule).toBeNull();
      expect(state.payment_schedule_confirmed_by).toBeNull();

      await openTheSection(admin, id);

      await raiseARequest(admin, OPERATION_SCHEDULE, note);

      const request = theRequestOfTheNote(await theRowsOfTheRequests(admin, id), note);
      const requestId = String(request.id ?? '');

      await openTheSection(finance, id);

      await decideARequest(finance, requestId, 'approve');

      await expect
        .poll(async () => theStatusOfTheRequest(finance, id, requestId), {
          timeout: 20_000,
          message: 'the decision never came',
        })
        .toBe('approved');

      await openTheFinalStep(finance, requestId, /^confirm payment schedule$/i);

      await answerTheFinalStep(finance, 'yes');

      // THE MISSING SCHEDULE IS CONFIRMED AND IT STAYS MISSING.
      await expect
        .poll(
          async () =>
            String((await theStateOfTheTransporter(finance, id)).payment_schedule_confirmed_by ?? ''),
          { timeout: 20_000, message: 'the confirmation never came' },
        )
        .not.toBe('');

      const after = await theStateOfTheTransporter(finance, id);

      expect(after.payment_schedule).toBeNull();
      expect(after.payment_schedule_confirmed_by).toBe((await sessionOfTheReader(finance)).userId);
      expect(String(after.payment_schedule_confirmed_at ?? '')).not.toBe('');
    });
  });

  test('the payment schedule of the seed is literal text and the missing schedule of the seed is allowed', async ({
    page,
  }) => {
    skipWithoutPreview();
    skipWithoutProject();
    skipWithout('FINANCE');

    await login(page, 'FINANCE');

    await openTheSection(page, SEED_SCHEDULE_TRANSPORTER_ID);

    const state = await theStateOfTheTransporter(page, SEED_SCHEDULE_TRANSPORTER_ID);

    // THE SCHEDULE OF THE SEED IS THE LITERAL TEXT - it is never a number and
    // it is never parsed.
    expect(state.payment_schedule).toBe(LITERAL_SCHEDULE);

    // AND THE TRANSPORTER OF THE MISSING SCHEDULE CARRIES NO SCHEDULE AT ALL
    // - a missing schedule is allowed and it is not an error.
    await openTheSection(page, SEED_NO_SCHEDULE_TRANSPORTER_ID);

    const missing = await theStateOfTheTransporter(page, SEED_NO_SCHEDULE_TRANSPORTER_ID);

    expect(missing.payment_schedule).toBeNull();
    expect(missing.payment_schedule_confirmed_by).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// THE REJECTION, THE HISTORY, THE SINGLE USE AND THE RELOAD
// ---------------------------------------------------------------------------

test.describe('the rejection, the history and the single use', () => {
  test('a rejected request is history and a NEW request may be raised', async ({ context }) => {
    skipWithoutPreview();
    skipWithoutProject();
    skipWithout('ADMINISTRATION');
    skipWithout('MANAGEMENT');

    const run = Date.now();

    await withReaders(context, ['ADMINISTRATION', 'MANAGEMENT'], async ([admin, management]) => {
      const transporter = await createATransporterOfTheRun(admin, run, 'schedule', LITERAL_SCHEDULE);

      const id = String(transporter.id ?? '');
      const noteOfTheRejected = `E2E UI7 rejected ${run}`;

      await openTheSection(admin, id);

      await raiseARequest(admin, OPERATION_SCHEDULE, noteOfTheRejected);

      const request = theRequestOfTheNote(await theRowsOfTheRequests(admin, id), noteOfTheRejected);
      const requestId = String(request.id ?? '');

      // THE MANAGEMENT REJECTS THE REQUEST OF THE OTHER.
      await openTheSection(management, id);

      await decideARequest(management, requestId, 'reject');

      await expect
        .poll(async () => theStatusOfTheRequest(management, id, requestId), {
          timeout: 20_000,
          message: 'the decision never came',
        })
        .toBe('rejected');

      const rejected = theRequestOfTheNote(await theRowsOfTheRequests(management, id), noteOfTheRejected);

      expect(rejected.decided_by).toBe((await sessionOfTheReader(management)).userId);
      expect(rejected.consumed_at).toBeNull();

      // THE REJECTED ROW IS HISTORY - it carries NO button at all: no
      // decision, no final step, no delete and no reopen.
      await expect(
        theRowOfTheRequest(management, requestId).getByRole('button'),
      ).toHaveCount(0);

      // AND A NEW REQUEST MAY BE RAISED - a new row, not the old one.
      const noteOfTheNew = `E2E UI7 new ${run}`;

      await openTheSection(admin, id);

      await raiseARequest(admin, OPERATION_SCHEDULE, noteOfTheNew);

      const rows = await theRowsOfTheRequests(admin, id);

      expect(rows).toHaveLength(2);

      const fresh = theRequestOfTheNote(rows, noteOfTheNew);

      expect(String(fresh.id ?? '')).not.toBe(requestId);
      expect(fresh.status).toBe('pending');

      // AND THE NEW REQUEST MAY BE DECIDED - the decider sees it.
      await openTheSection(management, id);

      await expect(
        theRowOfTheRequest(management, String(fresh.id ?? '')).getByRole('button', {
          name: /^decide$/i,
        }),
      ).toBeVisible();
    });
  });

  test('a consumed request may not be used again', async ({ context }) => {
    skipWithoutPreview();
    skipWithoutProject();
    skipWithout('ADMINISTRATION');
    skipWithout('FINANCE');

    const run = Date.now();

    await withReaders(context, ['ADMINISTRATION', 'FINANCE'], async ([admin, finance]) => {
      const transporter = await createATransporterOfTheRun(admin, run, 'schedule', LITERAL_SCHEDULE);

      const id = String(transporter.id ?? '');
      const note = `E2E UI7 single use ${run}`;

      await openTheSection(admin, id);

      await raiseARequest(admin, OPERATION_SCHEDULE, note);

      const request = theRequestOfTheNote(await theRowsOfTheRequests(admin, id), note);
      const requestId = String(request.id ?? '');

      await openTheSection(finance, id);

      await decideARequest(finance, requestId, 'approve');

      await expect
        .poll(async () => theStatusOfTheRequest(finance, id, requestId), {
          timeout: 20_000,
          message: 'the decision never came',
        })
        .toBe('approved');

      await openTheFinalStep(finance, requestId, /^confirm payment schedule$/i);

      await answerTheFinalStep(finance, 'yes');

      await expect
        .poll(
          async () =>
            String((await theStateOfTheTransporter(finance, id)).payment_schedule_confirmed_by ?? ''),
          { timeout: 20_000, message: 'the confirmation never came' },
        )
        .not.toBe('');

      const consumed = theRequestOfTheNote(await theRowsOfTheRequests(finance, id), note);

      expect(String(consumed.consumed_at ?? '')).not.toBe('');

      // THE CONSUMED ROW IS HISTORY - it carries no button at all.
      await expect(
        theRowOfTheRequest(finance, requestId).getByRole('button'),
      ).toHaveCount(0);

      // AND THE DATABASE REFUSES A SECOND STATUS OF THE CONSUMED REQUEST WITH
      // THE EXACT WORDS.
      const answer = await callTheProject(
        finance,
        '/rest/v1/approval_requests',
        'PATCH',
        `?id=eq.${requestId}`,
        { status: 'rejected' },
        { 'Content-Type': 'application/json', Prefer: 'return=representation' },
      );

      expect(
        answer.status,
        `the status of the consumed request answered ${answer.status}`,
      ).toBeGreaterThanOrEqual(400);

      const body = bodyOfTheAnswer(answer) as { message?: string };

      expect(String(body.message ?? '')).toContain(CONSUMED_REFUSAL);

      // THE REQUEST IS STILL THE REQUEST THAT WAS CONSUMED.
      const after = theRequestOfTheNote(await theRowsOfTheRequests(finance, id), note);

      expect(after.status).toBe('approved');
      expect(after.consumed_by).toBe(consumed.consumed_by);
      expect(after.consumed_at).toBe(consumed.consumed_at);
    });
  });

  test('the approval survives a reload of the page', async ({ context }) => {
    skipWithoutPreview();
    skipWithoutProject();
    skipWithout('ADMINISTRATION');
    skipWithout('FINANCE');

    const run = Date.now();

    await withReaders(context, ['ADMINISTRATION', 'FINANCE'], async ([admin, finance]) => {
      const transporter = await createATransporterOfTheRun(admin, run, 'schedule', LITERAL_SCHEDULE);

      const id = String(transporter.id ?? '');
      const note = `E2E UI7 reload ${run}`;

      await openTheSection(admin, id);

      await raiseARequest(admin, OPERATION_SCHEDULE, note);

      const request = theRequestOfTheNote(await theRowsOfTheRequests(admin, id), note);
      const requestId = String(request.id ?? '');

      await openTheSection(finance, id);

      await decideARequest(finance, requestId, 'approve');

      await expect
        .poll(async () => theStatusOfTheRequest(finance, id, requestId), {
          timeout: 20_000,
          message: 'the decision never came',
        })
        .toBe('approved');

      await openTheFinalStep(finance, requestId, /^confirm payment schedule$/i);

      await answerTheFinalStep(finance, 'yes');

      await expect
        .poll(
          async () =>
            String((await theStateOfTheTransporter(finance, id)).payment_schedule_confirmed_by ?? ''),
          { timeout: 20_000, message: 'the confirmation never came' },
        )
        .not.toBe('');

      const consumed = theRequestOfTheNote(await theRowsOfTheRequests(finance, id), note);

      // THE PAGE IS READ AGAIN - the state of the final step is still there.
      await finance.reload();

      await expect(finance.getByRole('heading', { name: SECTION, level: 2 })).toBeVisible();

      const row = theRowOfTheRequest(finance, requestId);

      await expect(row).toBeVisible();
      await expect(row).toContainText(theSastOf(String(consumed.consumed_at ?? '')));

      // THE CONSUMED ROW IS STILL HISTORY AFTER THE RELOAD.
      await expect(row.getByRole('button')).toHaveCount(0);

      const state = await theStateOfTheTransporter(finance, id);

      expect(state.payment_schedule_confirmed_by).toBe(consumed.consumed_by);
      expect(state.payment_schedule).toBe(LITERAL_SCHEDULE);
    });
  });
});

// ---------------------------------------------------------------------------
// THE RACES - THE TWO DECIDERS AND THE TWICE OF THE FINAL STEP
//
// THE RACE IS A RACE AT THE SERVER
//   The second actor of a race works with a screen of BEFORE: his page reads
//   the state of BEFORE and his write goes to the server.  The reads of his
//   page are FROZEN for that - the answer of the server of BEFORE is served
//   again and again - while EVERY WRITE goes to the server as it is.  The
//   write of the second actor therefore reaches the database, the database
//   changes NO ROW and answers 200 with an empty list, and the screen says
//   exactly 'No change was saved.' (D18).
//
//   The reads are frozen with the answer of the SERVER and not with a
//   hand-made body: the answer of before is the answer that the browser
//   really got, with its headers and its body.
//
//   The words of the client - 'This approval action is no longer available.
//   Nothing was saved.' - are the words of an action that is no longer valid
//   BEFORE a request is sent (D18).  They are NOT the words of a race: a race
//   that the client refuses locally never reaches the database, so the race
//   of these two tests is made with the frozen reads.
//
//   EVERY RACE TEST READS THE DATABASE: the decision of the first decider
//   stands, the schedule is confirmed once and the request is consumed once.
// ---------------------------------------------------------------------------

test.describe('the races', () => {
  test('the second of two deciders saves NOTHING and the screen says No change was saved.', async ({
    context,
  }) => {
    skipWithoutPreview();
    skipWithoutProject();
    skipWithout('ADMINISTRATION');
    skipWithout('MANAGEMENT');
    skipWithout('FINANCE');

    const run = Date.now();

    await withReaders(
      context,
      ['ADMINISTRATION', 'FINANCE', 'MANAGEMENT'],
      async ([admin, finance, management]) => {
        const transporter = await createATransporterOfTheRun(admin, run, 'schedule', LITERAL_SCHEDULE);

        const id = String(transporter.id ?? '');
        const note = `E2E UI7 race ${run}`;

        await openTheSection(admin, id);

        await raiseARequest(admin, OPERATION_SCHEDULE, note);

        const request = theRequestOfTheNote(await theRowsOfTheRequests(admin, id), note);
        const requestId = String(request.id ?? '');

        // THE READS OF THE FINANCE ARE FROZEN - his page keeps the state of
        // BEFORE and his write goes to the server.
        const frozen = await freezeTheReadsOf(
          finance,
          'approval_requests',
          (url) => url.searchParams.get('target_id') === `eq.${id}`,
        );

        const answers: WatchedAnswer[] = [];

        watchTheAnswersOf(finance, 'approval_requests', 'PATCH', answers);

        // THE DECISION OF THE FIRST DECIDER - it is read before the race and
        // it is compared with the row of AFTER.
        let decided: Record<string, unknown> = {};

        try {
          // THE FINANCE OPENS THE PAGE - the request is still pending and his
          // screen offers the decision.
          await openTheSection(finance, id);

          await expect(
            theRowOfTheRequest(finance, requestId).getByRole('button', { name: /^decide$/i }),
          ).toBeVisible();

          await expect
            .poll(() => frozen.isCaptured(), {
              timeout: 20_000,
              message: 'the read of the requests never came',
            })
            .toBe(true);

          // THE STATE OF BEFORE IS THE PENDING REQUEST - that is the state of
          // the screen of the second decider.
          const stale = JSON.parse(await frozen.body()) as Record<string, unknown>[];

          expect(stale).toHaveLength(1);
          expect(String(stale[0].id ?? '')).toBe(requestId);
          expect(stale[0].status).toBe('pending');

          // THE MANAGEMENT DECIDES THE REQUEST FIRST.
          await openTheSection(management, id);

          await decideARequest(management, requestId, 'approve');

          await expect
            .poll(async () => theStatusOfTheRequest(management, id, requestId), {
              timeout: 20_000,
              message: 'the decision never came',
            })
            .toBe('approved');

          decided = theRequestOfTheNote(await theRowsOfTheRequests(management, id), note);

          expect(decided.status).toBe('approved');
          expect(decided.decided_by).toBe((await sessionOfTheReader(management)).userId);
          expect(decided.consumed_by).toBeNull();

          // THE FINANCE DECIDES THE SAME REQUEST WITH HIS OLD SCREEN - his
          // write goes to the server and the server changes NO ROW.
          await decideARequest(finance, requestId, 'approve');

          await expect
            .poll(async () => (await theAlertsOfThePage(finance)).join(' '), {
              timeout: 20_000,
              message: 'the screen never said that nothing was saved',
            })
            .toContain(NO_CHANGE);

          // THE WRITE WENT OUT AND THE DATABASE ANSWERED THAT IT CHANGED NO
          // ROW - 200 and an empty list.
          await expect
            .poll(() => answers.length, {
              timeout: 20_000,
              message: 'the write of the second decider never went out',
            })
            .toBeGreaterThan(0);

          expect(answers[0].status).toBe(200);
          expect(JSON.parse(answers[0].text)).toEqual([]);
        } finally {
          await frozen.release();
        }

        // THE READS OF THE FINANCE ARE THE READS OF THE DATABASE AGAIN.
        const after = theRequestOfTheNote(await theRowsOfTheRequests(finance, id), note);

        // THE DECISION OF THE MANAGEMENT STANDS AND NOTHING WAS CHANGED BY THE
        // SECOND DECIDER.
        expect(after.status).toBe('approved');
        expect(after.decided_by).toBe(decided.decided_by);
        expect(after.decided_by).toBe((await sessionOfTheReader(management)).userId);
        expect(after.decided_by).not.toBe((await sessionOfTheReader(finance)).userId);
        expect(after.decided_at).toBe(decided.decided_at);
        expect(after.consumed_by).toBeNull();
        expect(after.consumed_at).toBeNull();
      },
    );
  });

  test('the final step succeeds only once', async ({ context }) => {
    skipWithoutPreview();
    skipWithoutProject();
    skipWithout('ADMINISTRATION');
    skipWithout('FINANCE');

    const run = Date.now();

    await withReaders(context, ['ADMINISTRATION', 'FINANCE'], async ([admin, finance]) => {
      const transporter = await createATransporterOfTheRun(admin, run, 'schedule', LITERAL_SCHEDULE);

      const id = String(transporter.id ?? '');
      const note = `E2E UI7 twice ${run}`;

      await openTheSection(admin, id);

      await raiseARequest(admin, OPERATION_SCHEDULE, note);

      const request = theRequestOfTheNote(await theRowsOfTheRequests(admin, id), note);
      const requestId = String(request.id ?? '');

      await openTheSection(finance, id);

      await decideARequest(finance, requestId, 'approve');

      await expect
        .poll(async () => theStatusOfTheRequest(finance, id, requestId), {
          timeout: 20_000,
          message: 'the decision never came',
        })
        .toBe('approved');

      // A SECOND TAB OF THE SAME SESSION - the tab is old, it still offers the
      // final step.  ITS READS ARE FROZEN: the tab keeps the state of BEFORE
      // and its write goes to the server.
      const old = await finance.context().newPage();

      const frozenRequests = await freezeTheReadsOf(
        old,
        'approval_requests',
        (url) => url.searchParams.get('target_id') === `eq.${id}`,
      );

      const frozenTransporter = await freezeTheReadsOf(
        old,
        'transporters',
        (url) => url.searchParams.get('id') === `eq.${id}`,
      );

      const answers: WatchedAnswer[] = [];

      watchTheAnswersOf(old, 'transporters', 'PATCH', answers);

      // THE STATE OF AFTER THE FIRST CONFIRMATION - it is read before the
      // race of the old tab and it is compared with the state of AFTER.
      let confirmed: Record<string, unknown> = {};
      let consumed: Record<string, unknown> = {};

      try {
        await openTheSection(old, id);

        await expect(
          theRowOfTheRequest(old, requestId).getByRole('button', {
            name: /^confirm payment schedule$/i,
          }),
        ).toBeVisible();

        await expect
          .poll(() => frozenRequests.isCaptured() && frozenTransporter.isCaptured(), {
            timeout: 20_000,
            message: 'the reads of the old tab never came',
          })
          .toBe(true);

        // THE STATE OF BEFORE - the request is approved and NOT consumed and
        // the schedule of the transporter is NOT confirmed.
        const staleRequests = JSON.parse(await frozenRequests.body()) as Record<string, unknown>[];

        expect(staleRequests).toHaveLength(1);
        expect(String(staleRequests[0].id ?? '')).toBe(requestId);
        expect(staleRequests[0].status).toBe('approved');
        expect(staleRequests[0].consumed_at).toBeNull();

        const staleTransporter = JSON.parse(await frozenTransporter.body()) as Record<
          string,
          unknown
        >[];

        expect(staleTransporter).toHaveLength(1);
        expect(staleTransporter[0].payment_schedule_confirmed_by).toBeNull();

        // THE FIRST TAB CONFIRMS THE SCHEDULE.
        await openTheFinalStep(finance, requestId, /^confirm payment schedule$/i);

        await answerTheFinalStep(finance, 'yes');

        await expect
          .poll(
            async () =>
              String((await theStateOfTheTransporter(finance, id)).payment_schedule_confirmed_by ?? ''),
            { timeout: 20_000, message: 'the confirmation never came' },
          )
          .not.toBe('');

        confirmed = await theStateOfTheTransporter(finance, id);
        consumed = theRequestOfTheNote(await theRowsOfTheRequests(finance, id), note);

        expect(confirmed.payment_schedule_confirmed_by).toBe(
          (await sessionOfTheReader(finance)).userId,
        );
        expect(consumed.status).toBe('approved');
        expect(consumed.consumed_by).toBe((await sessionOfTheReader(finance)).userId);

        // THE OLD TAB CONFIRMS IT AGAIN - the second final step saves NOTHING.
        await openTheFinalStep(old, requestId, /^confirm payment schedule$/i);

        await answerTheFinalStep(old, 'yes');

        await expect
          .poll(async () => (await theAlertsOfThePage(old)).join(' '), {
            timeout: 20_000,
            message: 'the screen never said that nothing was saved',
          })
          .toContain(NO_CHANGE);

        // THE WRITE WENT OUT AND THE DATABASE ANSWERED THAT IT CHANGED NO ROW
        // - 200 and an empty list.
        await expect
          .poll(() => answers.length, {
            timeout: 20_000,
            message: 'the second final step never went out',
          })
          .toBeGreaterThan(0);

        expect(answers[0].status).toBe(200);
        expect(JSON.parse(answers[0].text)).toEqual([]);
      } finally {
        await frozenRequests.release();
        await frozenTransporter.release();
        await old.close();
      }

      // THE SCHEDULE IS CONFIRMED ONCE AND THE REQUEST IS CONSUMED ONCE.
      const after = await theStateOfTheTransporter(finance, id);

      expect(after.payment_schedule_confirmed_by).toBe(confirmed.payment_schedule_confirmed_by);
      expect(after.payment_schedule_confirmed_at).toBe(confirmed.payment_schedule_confirmed_at);
      expect(after.payment_schedule).toBe(LITERAL_SCHEDULE);

      const afterRequest = theRequestOfTheNote(await theRowsOfTheRequests(finance, id), note);

      expect(afterRequest.consumed_by).toBe(consumed.consumed_by);
      expect(afterRequest.consumed_at).toBe(consumed.consumed_at);
      expect(afterRequest.status).toBe('approved');
    });
  });
});

// ---------------------------------------------------------------------------
// THE GUARD OF THE DATABASE - THE BUTTONS ARE NOT THE GUARD
// ---------------------------------------------------------------------------

test.describe('the guard of the database', () => {
  test('a direct PATCH that names the decider is refused with the exact words', async ({
    context,
  }) => {
    skipWithoutPreview();
    skipWithoutProject();
    skipWithout('ADMINISTRATION');
    skipWithout('MANAGEMENT');

    const run = Date.now();

    await withReaders(context, ['ADMINISTRATION', 'MANAGEMENT'], async ([admin, management]) => {
      const transporter = await createATransporterOfTheRun(admin, run, 'approval', null);

      const id = String(transporter.id ?? '');
      const note = `E2E UI7 decider ${run}`;

      await openTheSection(admin, id);

      await raiseARequest(admin, OPERATION_TRANSPORTER, note);

      const request = theRequestOfTheNote(await theRowsOfTheRequests(admin, id), note);
      const requestId = String(request.id ?? '');

      const sessionOfTheManagement = await sessionOfTheReader(management);

      // THE CLIENT MAY NOT NAME THE DECIDER - the fields of the decision
      // belong to the decision branch of the server.
      const answer = await callTheProject(
        management,
        '/rest/v1/approval_requests',
        'PATCH',
        `?id=eq.${requestId}`,
        { decided_by: sessionOfTheManagement.userId },
        { 'Content-Type': 'application/json', Prefer: 'return=representation' },
      );

      expect(
        answer.status,
        `the name of the decider answered ${answer.status}`,
      ).toBeGreaterThanOrEqual(400);

      const body = bodyOfTheAnswer(answer) as { message?: string };

      expect(String(body.message ?? '')).toContain(DECIDER_REFUSAL);

      // THE REQUEST IS STILL PENDING AND UNDECIDED.
      const after = theRequestOfTheNote(await theRowsOfTheRequests(management, id), note);

      expect(after.status).toBe('pending');
      expect(after.decided_by).toBeNull();
      expect(after.decided_at).toBeNull();
    });
  });

  test('a direct PATCH that names the consumption is refused with the exact words', async ({
    context,
  }) => {
    skipWithoutPreview();
    skipWithoutProject();
    skipWithout('ADMINISTRATION');
    skipWithout('MANAGEMENT');

    const run = Date.now();

    await withReaders(context, ['ADMINISTRATION', 'MANAGEMENT'], async ([admin, management]) => {
      const transporter = await createATransporterOfTheRun(admin, run, 'approval', null);

      const id = String(transporter.id ?? '');
      const note = `E2E UI7 consumption ${run}`;

      await openTheSection(admin, id);

      await raiseARequest(admin, OPERATION_TRANSPORTER, note);

      const request = theRequestOfTheNote(await theRowsOfTheRequests(admin, id), note);
      const requestId = String(request.id ?? '');

      const sessionOfTheManagement = await sessionOfTheReader(management);

      // THE CLIENT MAY NOT CONSUME THE REQUEST - the consumption belongs to
      // the final step of the server.
      const answer = await callTheProject(
        management,
        '/rest/v1/approval_requests',
        'PATCH',
        `?id=eq.${requestId}`,
        { consumed_by: sessionOfTheManagement.userId, consumed_at: '2026-12-04T09:00:00.000Z' },
        { 'Content-Type': 'application/json', Prefer: 'return=representation' },
      );

      expect(
        answer.status,
        `the consumption of the client answered ${answer.status}`,
      ).toBeGreaterThanOrEqual(400);

      const body = bodyOfTheAnswer(answer) as { message?: string };

      expect(String(body.message ?? '')).toContain(CONSUMPTION_REFUSAL);

      // THE REQUEST IS UNCONSUMED.
      const after = theRequestOfTheNote(await theRowsOfTheRequests(management, id), note);

      expect(after.consumed_by).toBeNull();
      expect(after.consumed_at).toBeNull();
    });
  });

  test('a direct PATCH that approves a transporter by a role that may not approve it is refused with the exact words', async ({
    context,
  }) => {
    skipWithoutPreview();
    skipWithoutProject();
    skipWithout('ADMINISTRATION');

    const run = Date.now();

    await withAFreshReaderOf(context, 'ADMINISTRATION', async (admin) => {
      const transporter = await createATransporterOfTheRun(admin, run, 'approval', null);

      const id = String(transporter.id ?? '');

      // ONLY MANAGEMENT MAY APPROVE A TRANSPORTER.
      const answer = await callTheProject(
        admin,
        '/rest/v1/transporters',
        'PATCH',
        `?id=eq.${id}`,
        { status: 'approved' },
        { 'Content-Type': 'application/json', Prefer: 'return=representation' },
      );

      expect(
        answer.status,
        `the approval of the administration answered ${answer.status}`,
      ).toBeGreaterThanOrEqual(400);

      const body = bodyOfTheAnswer(answer) as { message?: string };

      expect(String(body.message ?? '')).toContain(APPROVER_REFUSAL);

      // THE TRANSPORTER IS STILL A DRAFT.
      const state = await theStateOfTheTransporter(admin, id);

      expect(state.status).toBe('draft');
      expect(state.approved_by).toBeNull();
      expect(state.approved_at).toBeNull();
    });
  });

  test('a direct PATCH that confirms a schedule by a role that may not confirm it is refused with the exact words', async ({
    context,
  }) => {
    skipWithoutPreview();
    skipWithoutProject();
    skipWithout('ADMINISTRATION');

    const run = Date.now();

    await withAFreshReaderOf(context, 'ADMINISTRATION', async (admin) => {
      const transporter = await createATransporterOfTheRun(admin, run, 'schedule', LITERAL_SCHEDULE);

      const id = String(transporter.id ?? '');

      const sessionOfTheAdministration = await sessionOfTheReader(admin);

      // ONLY FINANCE OR MANAGEMENT MAY CONFIRM A PAYMENT SCHEDULE.
      const answer = await callTheProject(
        admin,
        '/rest/v1/transporters',
        'PATCH',
        `?id=eq.${id}`,
        { payment_schedule_confirmed_by: sessionOfTheAdministration.userId },
        { 'Content-Type': 'application/json', Prefer: 'return=representation' },
      );

      expect(
        answer.status,
        `the confirmation of the administration answered ${answer.status}`,
      ).toBeGreaterThanOrEqual(400);

      const body = bodyOfTheAnswer(answer) as { message?: string };

      expect(String(body.message ?? '')).toContain(CONFIRMER_REFUSAL);

      // THE SCHEDULE IS NOT CONFIRMED.
      const state = await theStateOfTheTransporter(admin, id);

      expect(state.payment_schedule_confirmed_by).toBeNull();
      expect(state.payment_schedule_confirmed_at).toBeNull();
      expect(state.payment_schedule).toBe(LITERAL_SCHEDULE);
    });
  });

  test('a direct PATCH of a request by a role that may not decide it saves NOTHING', async ({
    context,
  }) => {
    skipWithoutPreview();
    skipWithoutProject();
    skipWithout('ADMINISTRATION');
    skipWithout('FINANCE');
    skipWithout('OPERATIONS');

    const run = Date.now();

    await withReaders(
      context,
      ['ADMINISTRATION', 'FINANCE', 'OPERATIONS'],
      async ([admin, finance, operations]) => {
        const transporter = await createATransporterOfTheRun(admin, run, 'approval', null);

        const id = String(transporter.id ?? '');
        const note = `E2E UI7 wrong role ${run}`;

        await openTheSection(admin, id);

        await raiseARequest(admin, OPERATION_TRANSPORTER, note);

        const request = theRequestOfTheNote(await theRowsOfTheRequests(admin, id), note);
        const requestId = String(request.id ?? '');

        // THE FINANCE MAY NOT DECIDE A TRANSPORTER APPROVAL - the policy of
        // the update hides the row of the request from him, so the answer is
        // an empty list and the trigger never speaks.
        const answerOfTheFinance = await callTheProject(
          finance,
          '/rest/v1/approval_requests',
          'PATCH',
          `?id=eq.${requestId}&status=eq.pending&consumed_at=is.null`,
          { status: 'approved' },
          { 'Content-Type': 'application/json', Prefer: 'return=representation' },
        );

        expect(
          answerOfTheFinance.status,
          `the decision of the finance answered ${answerOfTheFinance.status}`,
        ).toBe(200);
        expect(bodyOfTheAnswer(answerOfTheFinance)).toEqual([]);

        // THE OPERATIONS MAY NOT DECIDE ANYTHING - the same silence.
        const answerOfTheOperations = await callTheProject(
          operations,
          '/rest/v1/approval_requests',
          'PATCH',
          `?id=eq.${requestId}&status=eq.pending&consumed_at=is.null`,
          { status: 'approved' },
          { 'Content-Type': 'application/json', Prefer: 'return=representation' },
        );

        expect(
          answerOfTheOperations.status,
          `the decision of the operations answered ${answerOfTheOperations.status}`,
        ).toBe(200);
        expect(bodyOfTheAnswer(answerOfTheOperations)).toEqual([]);

        // THE REQUEST IS STILL PENDING - the wrong role saved NOTHING.
        const after = theRequestOfTheNote(await theRowsOfTheRequests(admin, id), note);

        expect(after.status).toBe('pending');
        expect(after.decided_by).toBeNull();
        expect(after.decided_at).toBeNull();
      },
    );
  });

  test('a direct POST of a request carries the server own requester and the server own state', async ({
    context,
  }) => {
    skipWithoutPreview();
    skipWithoutProject();
    skipWithout('ADMINISTRATION');

    const run = Date.now();

    await withAFreshReaderOf(context, 'ADMINISTRATION', async (admin) => {
      const transporter = await createATransporterOfTheRun(admin, run, 'approval', null);

      const id = String(transporter.id ?? '');

      const sessionOfTheAdministration = await sessionOfTheReader(admin);

      // THE CLIENT MAY NOT NAME THE REQUESTER, THE STATUS, THE DECIDER OR
      // THE CONSUMPTION - the server owns them.
      const answer = await callTheProject(
        admin,
        '/rest/v1/approval_requests',
        'POST',
        '',
        {
          operation: OPERATION_TRANSPORTER,
          target_id: id,
          note: `E2E UI7 forged ${run}`,
          requested_by: '00000000-0000-4000-8000-000000000001',
          status: 'approved',
          decided_by: '00000000-0000-4000-8000-000000000002',
          consumed_by: '00000000-0000-4000-8000-000000000003',
        },
        { 'Content-Type': 'application/json', Prefer: 'return=representation' },
      );

      expect(answer.status, `the insert of the request answered ${answer.status}`).toBe(201);

      const body = bodyOfTheAnswer(answer);

      expect(Array.isArray(body), 'the insert of the request returned no row').toBe(true);

      const rows = body as Record<string, unknown>[];

      expect(rows).toHaveLength(1);

      const row = rows[0];

      // THE SERVER STAMPS THE REQUESTER AND THE STATE OF THE REQUEST.
      expect(row.requested_by).toBe(sessionOfTheAdministration.userId);
      expect(row.status).toBe('pending');
      expect(row.decided_by).toBeNull();
      expect(row.decided_at).toBeNull();
      expect(row.consumed_by).toBeNull();
      expect(row.consumed_at).toBeNull();
      expect(row.operation).toBe(OPERATION_TRANSPORTER);
      expect(row.target_id).toBe(id);
      expect(row.note).toBe(`E2E UI7 forged ${run}`);
    });
  });

  test('a direct POST of a transporter by a role that may not write it is refused with 403', async ({
    context,
  }) => {
    skipWithoutPreview();
    skipWithoutProject();
    skipWithout('FINANCE');

    const run = Date.now();

    await withAFreshReaderOf(context, 'FINANCE', async (finance) => {
      const name = `E2E UI7 forbidden transporter ${run}`;
      const code = `E2EUI7FORBIDDEN${run}`;

      const answer = await callTheProject(
        finance,
        '/rest/v1/transporters',
        'POST',
        '',
        { name, sage_code: code, sage_name: name },
        { 'Content-Type': 'application/json', Prefer: 'return=representation' },
      );

      expect(answer.status, `the insert of the finance answered ${answer.status}`).toBe(403);

      const body = bodyOfTheAnswer(answer) as { code?: string; message?: string };

      expect(body.code).toBe('42501');
      expect(String(body.message ?? '')).toContain(REFUSAL_OF_THE_INSERT);

      // THE TRANSPORTER WAS NOT MADE.
      const rows = await rowsOfTheDatabase(finance, 'transporters', `?sage_code=eq.${code}&select=*`);

      expect(rows).toEqual([]);
    });
  });
});
