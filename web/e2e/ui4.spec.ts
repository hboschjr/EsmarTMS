import { expect, test, type Locator, type Page } from '@playwright/test';

// ---------------------------------------------------------------------------
// The end-to-end tests of UI-4b - the customers, the contacts and the
// checklist of the documents.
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
// printed and no credential is ever written to a file.
//
// THE CONTRACT OF THE INTERFACE - the same contract as the mocked tests:
//   * the list of the customers is /customers and the detail of a customer is
//     /customers/<uuid>;
//   * the buttons are 'Create customer', 'Edit', 'Add contact', 'Add document',
//     'Save', 'Cancel' and 'Open';
//   * the forms carry data-form = customer-create | customer-edit |
//     contact-create | contact-edit:<id> | pod-create | pod-edit:<id>;
//   * the fields of the forms carry the names of the columns of the database;
//   * every form is sent with the button that says "Save";
//   * the refusal of the database is shown in a box with the role "alert".
//
// THE SEED
//   The rows of the tests are the rows of web/e2e/seed.sql:
//   * 'E2E UI4 Customer' - a SYNTHETIC customer with ONE contact and with ONE
//     document of the checklist of its documents.
//
// THE TESTS ARE REPEATABLE
//   Every row that a test creates carries the moment of the run in its name or
//   in its code: a second run on the same data never fights with the first
//   one.  The tests never delete anything - there is no delete.
//
// THE ROWS OF THE DATABASE ARE READ WITH THE SESSION OF THE READER
//   The proofs of the RLS and of the server-stamped fields talk to PostgREST
//   from INSIDE the browser with the session of the reader: the token never
//   leaves the browser and no credential is ever printed.
//
// THE TWO REFUSALS OF THE DATABASE - THEY ARE NOT THE SAME
//   The INSERT of a reader is refused with the WORDS of the policy: the
//   policy of the insert restricts with WITH CHECK, and the answer of
//   PostgREST is HTTP 403 with the code 42501.
//
//   The UPDATE of a reader is refused SILENTLY: the policy of the update
//   restricts with USING to administration and management, so the row of a
//   reader is NOT in the set of the rows that the update may touch.  The
//   update touches NOTHING and the answer of PostgREST is HTTP 200 with an
//   empty list - the request asks for the rows that were touched.  An empty
//   list IS the refusal of the update, and the rows that the reader reads
//   afterwards are the rows of before.
// ---------------------------------------------------------------------------

const ROLES = ['OPERATIONS', 'MANAGEMENT', 'FINANCE', 'ADMINISTRATION'] as const;
type Role = (typeof ROLES)[number];

/** The roles that may write the customers, the contacts and the checklist. */
const WRITERS: Role[] = ['ADMINISTRATION', 'MANAGEMENT'];

/** The roles that only read. */
const READERS: Role[] = ['FINANCE', 'OPERATIONS'];

/** The Sage code of the customer of the seed. */
const SEED_SAGE_CODE = 'E2EUI4';

/** The name of the customer of the seed. */
const SEED_CUSTOMER_NAME = 'E2E UI4 Customer';

/** The document of the checklist of the seed. */
const SEED_DOCUMENT_TYPE = 'E2E UI4 POD baseline';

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
 * The answer of a call that goes straight to the database.
 */
interface DirectAnswer {
  /** The status of the answer - 0 when the browser had no session. */
  status: number;
  /** The body of the answer, as text. */
  text: string;
}

/**
 * The session of the reader in the browser - the token never leaves it.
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
 * A call that goes straight to the database - with the session of the reader.
 *
 *   It is the way to prove the RLS of the database and the fields that the
 *   server stamps, without the interface: the buttons of the interface are
 *   presentation and never the guard of the data.
 *
 * @param page   the page of the browser
 * @param table  the table of the call
 * @param method the method of the call - POST, PATCH or GET
 * @param query  the query of the call - the search of the address
 * @param body   the body of the call - null for a read
 * @returns the answer of the database
 */
async function callTheDatabase(
  page: Page,
  table: string,
  method: 'GET' | 'POST' | 'PATCH',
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
 *   An answer that is NOT JSON comes back as the text of it, so that the
 *   failure of a test shows what the database answered.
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
 * The row of the customer of the seed - the row whose cell of the sage code
 * is EXACTLY the code of the seed.
 *
 *   The code of the seed is the PREFIX of the code of every customer that a
 *   test of the run creates ('E2EUI4' and 'E2EUI41796332303079'), so a row
 *   that merely CONTAINS the code of the seed is a row of another customer.
 *   The cell is matched exactly and the row is the row that holds it - so a
 *   later run, with more customers of the run in the list, still finds the
 *   row of the seed and only that row.
 *
 * @param page the page of the browser
 * @returns the row of the customer of the seed
 */
function theRowOfTheCustomerOfTheSeed(page: Page): Locator {
  return page
    .getByRole('row')
    .filter({ has: page.getByRole('cell', { name: SEED_SAGE_CODE, exact: true }) });
}

/**
 * Opens the customer of the seed from the list of the customers.
 *
 * @param page the page of the browser
 */
async function openTheCustomerOfTheSeed(page: Page): Promise<void> {
  await page.goto('/customers');

  const row = theRowOfTheCustomerOfTheSeed(page);

  await expect(row).toBeVisible();

  await row.getByRole('button', { name: /^open$/i }).click();

  await expect(page).toHaveURL(/\/customers\/[0-9a-f-]{36}/i);
}

/**
 * The form of the create of a customer.
 *
 * @param page the page of the browser
 * @returns the form
 */
function theFormOfTheCustomer(page: Page): Locator {
  return page.locator('form[data-form="customer-create"]');
}

/**
 * The form of the edit of a customer.
 *
 * @param page the page of the browser
 * @returns the form
 */
function theFormOfTheEditOfTheCustomer(page: Page): Locator {
  return page.locator('form[data-form="customer-edit"]');
}

/**
 * The form of the create of a contact.
 *
 * @param page the page of the browser
 * @returns the form
 */
function theFormOfTheContact(page: Page): Locator {
  return page.locator('form[data-form="contact-create"]');
}

/**
 * The form of the create of a document of the checklist.
 *
 * @param page the page of the browser
 * @returns the form
 */
function theFormOfTheDocument(page: Page): Locator {
  return page.locator('form[data-form="pod-create"]');
}

/**
 * The refusal of a duplicate display order - the bytes of the database.
 */
const DUPLICATE_DISPLAY_ORDER =
  'duplicate key value violates unique constraint "pod_checklist_items_customer_display_order_key"';

/**
 * The refusal of a duplicate document type - the bytes of the database.
 */
const DUPLICATE_DOCUMENT_TYPE =
  'duplicate key value violates unique constraint "pod_checklist_items_customer_document_type_key"';

// ---------------------------------------------------------------------------
// THE WRITE OF THE CUSTOMERS, OF THE CONTACTS AND OF THE CHECKLIST
// ---------------------------------------------------------------------------

test.describe('the customers of UI-4b', () => {
  for (const role of WRITERS) {
    test(`${role} creates a customer, edits it and reads it again`, async ({ page }) => {
      skipWithoutPreview();
      skipWithout(role);

      await login(page, role);

      // THE CREATE - the row carries the moment of the run.
      const name = `E2E UI4 Customer ${Date.now()}`;
      const sageCode = `E2EUI4${Date.now()}`;

      await page.getByRole('button', { name: /^create customer$/i }).click();

      const create = theFormOfTheCustomer(page);

      await expect(create).toBeVisible();

      await create.locator('input[name="name"]').fill(name);
      await create.locator('input[name="sage_code"]').fill(sageCode);
      await create.getByRole('button', { name: /^save$/i }).click();

      // THE DETAIL OF THE NEW CUSTOMER - the id is in the address of it.
      await expect(page).toHaveURL(/\/customers\/[0-9a-f-]{36}/i);

      const customerId = /\/customers\/([0-9a-f-]{36})/i.exec(page.url())?.[1] ?? '';

      expect(customerId).not.toBe('');

      // THE EDIT - the touched fields alone.
      const address = `E2E UI4 Address ${Date.now()}`;

      await page.getByRole('button', { name: /^edit$/i }).first().click();

      const edit = theFormOfTheEditOfTheCustomer(page);

      await expect(edit).toBeVisible();

      await edit.locator('input[name="address"]').fill(address);
      await edit.getByRole('button', { name: /^save$/i }).click();

      await expect(edit).toHaveCount(0);

      // THE CHANGE IS THERE AFTER THE PAGE WAS READ AGAIN.
      await page.reload();

      await expect(page.getByText(address)).toBeVisible();

      // THE SERVER STAMPS THE MAKER AND THE MOMENT OF THE ROW.
      const session = await sessionOfTheReader(page);

      expect(session.userId).not.toBe('');

      const rows = await rowsOfTheDatabase(
        page,
        'customers',
        `?id=eq.${customerId}&select=id,name,sage_code,created_by,created_at`,
      );

      expect(rows).toHaveLength(1);
      expect(rows[0].created_by).toBe(session.userId);
      expect(String(rows[0].created_at ?? '')).not.toBe('');
    });
  }

  for (const role of READERS) {
    test(`${role} reads the customer of the seed and sees NO button that writes`, async ({
      page,
    }) => {
      skipWithoutPreview();
      skipWithout(role);

      await login(page, role);

      await page.goto('/customers');

      // THE ROW OF THE SEED - the row whose sage code is EXACTLY the code of
      // the seed: the customers that the tests of the run create carry the
      // moment of the run in their code and their code BEGINS with the code
      // of the seed.
      await expect(theRowOfTheCustomerOfTheSeed(page)).toBeVisible();
      await expect(page.getByRole('button', { name: /^create customer$/i })).toHaveCount(0);

      await openTheCustomerOfTheSeed(page);

      await expect(page.getByText(SEED_CUSTOMER_NAME).first()).toBeVisible();
      await expect(page.getByRole('button', { name: /^edit$/i })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^add contact$/i })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^add document$/i })).toHaveCount(0);
    });
  }
});

test.describe('the contacts and the checklist of UI-4b', () => {
  for (const role of WRITERS) {
    test(`${role} creates a contact and a document of the checklist and reads them again`, async ({
      page,
    }) => {
      skipWithoutPreview();
      skipWithout(role);

      await login(page, role);

      await openTheCustomerOfTheSeed(page);

      const customerId = /\/customers\/([0-9a-f-]{36})/i.exec(page.url())?.[1] ?? '';

      expect(customerId).not.toBe('');

      // THE CONTACT - the row carries the moment of the run.
      const fullName = `E2E UI4 Contact ${Date.now()}`;

      await page.getByRole('button', { name: /^add contact$/i }).click();

      const contact = theFormOfTheContact(page);

      await expect(contact).toBeVisible();

      await contact.locator('input[name="full_name"]').fill(fullName);
      await contact.locator('input[name="email"]').fill('e2e-ui4-contact@example.test');
      await contact.getByRole('button', { name: /^save$/i }).click();

      await expect(contact).toHaveCount(0);

      // THE DOCUMENT OF THE CHECKLIST - the order that is not used yet.
      const documentType = `E2E UI4 POD ${Date.now()}`;

      await page.getByRole('button', { name: /^add document$/i }).click();

      const document = theFormOfTheDocument(page);

      await expect(document).toBeVisible();

      await expect(document.locator('input[name="mandatory"]')).toBeChecked();

      await document.locator('input[name="document_type"]').fill(documentType);
      await document.getByRole('button', { name: /^save$/i }).click();

      await expect(document).toHaveCount(0);

      // THE ROWS ARE THERE AFTER THE PAGE WAS READ AGAIN.
      await page.reload();

      await expect(page.getByText(fullName)).toBeVisible();
      await expect(page.getByText(documentType)).toBeVisible();

      // THE SERVER STAMPS THE MAKER AND THE MOMENT OF THE ROWS.
      const session = await sessionOfTheReader(page);

      const contacts = await rowsOfTheDatabase(
        page,
        'customer_contacts',
        `?customer_id=eq.${customerId}&full_name=eq.${encodeURIComponent(fullName)}&select=id,full_name,created_by,created_at`,
      );

      expect(contacts).toHaveLength(1);
      expect(contacts[0].created_by).toBe(session.userId);
      expect(String(contacts[0].created_at ?? '')).not.toBe('');

      const documents = await rowsOfTheDatabase(
        page,
        'pod_checklist_items',
        `?customer_id=eq.${customerId}&document_type=eq.${encodeURIComponent(documentType)}&select=id,document_type,created_by,created_at`,
      );

      expect(documents).toHaveLength(1);
      expect(documents[0].created_by).toBe(session.userId);
      expect(String(documents[0].created_at ?? '')).not.toBe('');
    });
  }

  for (const role of READERS) {
    test(`${role} sees NO button of a contact and NO button of a document`, async ({ page }) => {
      skipWithoutPreview();
      skipWithout(role);

      await login(page, role);

      await openTheCustomerOfTheSeed(page);

      await expect(page.getByRole('button', { name: /^add contact$/i })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^add document$/i })).toHaveCount(0);
    });
  }
});

// ---------------------------------------------------------------------------
// THE RLS OF THE DATABASE - THE PROOF THAT THE BUTTONS ARE NOT THE GUARD
// ---------------------------------------------------------------------------

test.describe('the RLS of the tables of UI-4b', () => {
  for (const role of READERS) {
    test(`${role} may NOT insert into the three tables, may NOT update a row and the rows do not change`, async ({
      page,
    }) => {
      skipWithoutPreview();
      skipWithout(role);
      skipWithoutProject();

      await login(page, role);

      await openTheCustomerOfTheSeed(page);

      const customerId = /\/customers\/([0-9a-f-]{36})/i.exec(page.url())?.[1] ?? '';

      expect(customerId).not.toBe('');

      // THE ROWS BEFORE - the rows of the seed and of the reader.
      const customersBefore = await rowsOfTheDatabase(
        page,
        'customers',
        `?id=eq.${customerId}&select=id,name`,
      );
      const contactsBefore = await rowsOfTheDatabase(
        page,
        'customer_contacts',
        `?customer_id=eq.${customerId}&select=id,full_name`,
      );
      const documentsBefore = await rowsOfTheDatabase(
        page,
        'pod_checklist_items',
        `?customer_id=eq.${customerId}&select=id,document_type`,
      );

      // THE ROWS THAT THE UPDATES TOUCH - the reader MUST see them, or the
      // empty answer of the update would prove nothing.
      expect(customersBefore).toHaveLength(1);
      expect(contactsBefore.length).toBeGreaterThan(0);
      expect(documentsBefore.length).toBeGreaterThan(0);

      // THE INSERTS - the RLS refuses every one of them.
      const inserts: { table: string; body: Record<string, unknown> }[] = [
        { table: 'customers', body: { name: `E2E UI4 Forbidden ${Date.now()}` } },
        {
          table: 'customer_contacts',
          body: { customer_id: customerId, full_name: `E2E UI4 Forbidden ${Date.now()}` },
        },
        {
          table: 'pod_checklist_items',
          body: {
            customer_id: customerId,
            document_type: `E2E UI4 Forbidden ${Date.now()}`,
            mandatory: true,
            display_order: 99,
          },
        },
      ];

      for (const insert of inserts) {
        const answer = await callTheDatabase(page, insert.table, 'POST', '', insert.body);

        expect(answer.status, `the insert into ${insert.table} was not refused`).toBe(403);

        const refusal = JSON.parse(answer.text) as { code?: string; message?: string };

        expect(refusal.code).toBe('42501');
        expect(refusal.message).toBe(
          `new row violates row-level security policy for table "${insert.table}"`,
        );
      }

      // THE UPDATES - THE REFUSAL OF THE UPDATE IS SILENT.
      //
      //   The policy of the update of the three tables restricts with USING
      //   to administration and management: the row of a reader is NOT in the
      //   set of the rows that the update may touch.  The update touches
      //   NOTHING and the answer of the database is an empty list - HTTP 200
      //   with [].  It is the refusal of the update, and the rows that the
      //   reader reads afterwards are the rows of before.
      //
      //   Only the INSERT is refused with the words of the policy: the policy
      //   of the insert restricts with WITH CHECK, and the answer is HTTP 403
      //   with the code 42501.
      const updates: { table: string; id: string; body: Record<string, unknown> }[] = [
        {
          table: 'customers',
          id: customerId,
          body: { name: `E2E UI4 Forbidden ${Date.now()}` },
        },
        {
          table: 'customer_contacts',
          id: String(contactsBefore[0]?.id ?? ''),
          body: { full_name: `E2E UI4 Forbidden ${Date.now()}` },
        },
        {
          table: 'pod_checklist_items',
          id: String(documentsBefore[0]?.id ?? ''),
          body: { document_type: `E2E UI4 Forbidden ${Date.now()}` },
        },
      ];

      for (const update of updates) {
        const answer = await callTheDatabase(
          page,
          update.table,
          'PATCH',
          `?id=eq.${update.id}`,
          update.body,
        );

        expect(
          answer.status,
          `the update of ${update.table} was not answered with HTTP 200`,
        ).toBe(200);

        expect(
          bodyOfTheAnswer(answer),
          `the update of ${update.table} touched a row - the answer was ${answer.text}`,
        ).toEqual([]);
      }

      // THE ROWS AFTER - NOT ONE ROW CHANGED.
      const customersAfter = await rowsOfTheDatabase(
        page,
        'customers',
        `?id=eq.${customerId}&select=id,name`,
      );
      const contactsAfter = await rowsOfTheDatabase(
        page,
        'customer_contacts',
        `?customer_id=eq.${customerId}&select=id,full_name`,
      );
      const documentsAfter = await rowsOfTheDatabase(
        page,
        'pod_checklist_items',
        `?customer_id=eq.${customerId}&select=id,document_type`,
      );

      expect(customersAfter).toEqual(customersBefore);
      expect(contactsAfter).toEqual(contactsBefore);
      expect(documentsAfter).toEqual(documentsBefore);
    });
  }
});

// ---------------------------------------------------------------------------
// THE CONFLICTS OF THE CHECKLIST
// ---------------------------------------------------------------------------

test.describe('the conflicts of the checklist of UI-4b', () => {
  for (const role of WRITERS) {
    test(`${role} sees the refusal of the database when the order is used twice`, async ({
      page,
    }) => {
      skipWithoutPreview();
      skipWithout(role);

      await login(page, role);

      await openTheCustomerOfTheSeed(page);

      const customerId = /\/customers\/([0-9a-f-]{36})/i.exec(page.url())?.[1] ?? '';

      expect(customerId).not.toBe('');

      // THE ORDER OF THE DOCUMENT OF THE SEED - it is 0 and it may not be
      // used twice for the same customer.
      const documents = await rowsOfTheDatabase(
        page,
        'pod_checklist_items',
        `?customer_id=eq.${customerId}&select=id,display_order`,
      );

      const order = documents[0]?.display_order ?? 0;

      await page.getByRole('button', { name: /^add document$/i }).click();

      const document = theFormOfTheDocument(page);

      await expect(document).toBeVisible();

      await document.locator('input[name="document_type"]').fill(`E2E UI4 POD ${Date.now()}`);
      await document.locator('input[name="display_order"]').fill(String(order));
      await document.getByRole('button', { name: /^save$/i }).click();

      // THE REFUSAL OF THE DATABASE - ITS OWN WORDS.
      await expect(document.getByRole('alert')).toHaveText(DUPLICATE_DISPLAY_ORDER);

      // THE DRAFT OF THE READER IS STILL THERE.
      await expect(document).toBeVisible();
    });

    test(`${role} sees the refusal of the database when the document type is used twice`, async ({
      page,
    }) => {
      skipWithoutPreview();
      skipWithout(role);

      await login(page, role);

      await openTheCustomerOfTheSeed(page);

      const customerId = /\/customers\/([0-9a-f-]{36})/i.exec(page.url())?.[1] ?? '';

      expect(customerId).not.toBe('');

      await page.getByRole('button', { name: /^add document$/i }).click();

      const document = theFormOfTheDocument(page);

      await expect(document).toBeVisible();

      await document.locator('input[name="document_type"]').fill(SEED_DOCUMENT_TYPE);
      await document.getByRole('button', { name: /^save$/i }).click();

      await expect(document.getByRole('alert')).toHaveText(DUPLICATE_DOCUMENT_TYPE);
      await expect(document).toBeVisible();
    });
  }
});

// ---------------------------------------------------------------------------
// THERE IS NO CHECKLIST OF A LEG AND NO UPLOAD
// ---------------------------------------------------------------------------

test.describe('there is no checklist of a leg - UI-4b', () => {
  for (const role of ROLES) {
    test(`${role} sees NO completion, NO upload and NO file`, async ({ page }) => {
      skipWithoutPreview();
      skipWithout(role);

      await login(page, role);

      await openTheCustomerOfTheSeed(page);

      await expect(
        page.getByRole('checkbox', { name: /complet|done|received/i }),
        'there is a completion on the screen',
      ).toHaveCount(0);

      await expect(page.locator('input[type="file"]'), 'there is a file input').toHaveCount(0);

      await expect(
        page.getByRole('button', { name: /upload|attach/i }),
        'there is an upload on the screen',
      ).toHaveCount(0);
    });
  }
});

// ---------------------------------------------------------------------------
// THE EDIT OF A CONTACT AND OF A DOCUMENT - THE PROOF THAT THE EDIT IS STORED
//
//   The rows of the run carry the moment of the run in their names, so that a
//   later run finds its own rows and nobody deletes anything.  The proof of
//   the edit is on the screen after the reload AND in the database, read with
//   the session of the reader.
// ---------------------------------------------------------------------------

test.describe('the edit of a contact and of a document of UI-4b', () => {
  for (const role of WRITERS) {
    test(`S4: ${role} edits a contact and a document of the checklist and reads them again`, async ({
      page,
    }) => {
      skipWithoutPreview();
      skipWithout(role);
      skipWithoutProject();

      await login(page, role);

      await openTheCustomerOfTheSeed(page);

      const customerId = /\/customers\/([0-9a-f-]{36})/i.exec(page.url())?.[1] ?? '';

      expect(customerId).not.toBe('');

      const stamp = Date.now();

      // THE CONTACT - the row carries the moment of the run.
      const fullName = `E2E UI4 Contact ${stamp}`;

      await page.getByRole('button', { name: /^add contact$/i }).click();

      const contact = theFormOfTheContact(page);

      await expect(contact).toBeVisible();

      await contact.locator('input[name="full_name"]').fill(fullName);
      await contact.locator('input[name="email"]').fill('e2e-ui4-contact@example.test');
      await contact.getByRole('button', { name: /^save$/i }).click();

      await expect(contact).toHaveCount(0);

      // THE DOCUMENT OF THE CHECKLIST - the order that is not used yet.
      const documentType = `E2E UI4 POD ${stamp}`;

      await page.getByRole('button', { name: /^add document$/i }).click();

      const document = theFormOfTheDocument(page);

      await expect(document).toBeVisible();

      await document.locator('input[name="document_type"]').fill(documentType);
      await document.getByRole('button', { name: /^save$/i }).click();

      await expect(document).toHaveCount(0);

      // THE EDIT OF THE CONTACT - the phone of the row of the run.
      const phone = `08${stamp}`;

      const contactRow = page
        .getByRole('row')
        .filter({ has: page.getByRole('cell', { name: fullName, exact: true }) });

      await expect(contactRow).toHaveCount(1);

      await contactRow.getByRole('button', { name: /^edit$/i }).click();

      const editOfTheContact = page.locator('form[data-form^="contact-edit:"]');

      await expect(editOfTheContact).toBeVisible();

      await editOfTheContact.locator('input[name="phone"]').fill(phone);
      await editOfTheContact.getByRole('button', { name: /^save$/i }).click();

      await expect(editOfTheContact).toHaveCount(0);

      // THE EDIT OF THE DOCUMENT - a document type of the run and no mandatory.
      const editedType = `E2E UI4 POD edited ${stamp}`;

      const documentRow = page
        .getByRole('row')
        .filter({ has: page.getByRole('cell', { name: documentType, exact: true }) });

      await expect(documentRow).toHaveCount(1);

      await documentRow.getByRole('button', { name: /^edit$/i }).click();

      const editOfTheDocument = page.locator('form[data-form^="pod-edit:"]');

      await expect(editOfTheDocument).toBeVisible();

      await editOfTheDocument.locator('input[name="document_type"]').fill(editedType);
      await editOfTheDocument.locator('input[name="mandatory"]').uncheck();
      await editOfTheDocument.getByRole('button', { name: /^save$/i }).click();

      await expect(editOfTheDocument).toHaveCount(0);

      // THE EDITED VALUES ARE ON THE SCREEN AFTER THE PAGE WAS READ AGAIN.
      await page.reload();

      const contactRowAfter = page
        .getByRole('row')
        .filter({ has: page.getByRole('cell', { name: fullName, exact: true }) });

      await expect(contactRowAfter).toHaveCount(1);
      await expect(contactRowAfter.getByRole('cell', { name: phone, exact: true })).toBeVisible();

      const documentRowAfter = page
        .getByRole('row')
        .filter({ has: page.getByRole('cell', { name: editedType, exact: true }) });

      await expect(documentRowAfter).toHaveCount(1);
      await expect(documentRowAfter.getByRole('cell', { name: 'No', exact: true })).toBeVisible();

      // THE DATABASE - the edit is stored and the row of the contact is ONE.
      const contacts = await rowsOfTheDatabase(
        page,
        'customer_contacts',
        `?customer_id=eq.${customerId}&full_name=eq.${encodeURIComponent(fullName)}&select=id,full_name,phone`,
      );

      expect(contacts).toHaveLength(1);
      expect(contacts[0].phone).toBe(phone);

      const documents = await rowsOfTheDatabase(
        page,
        'pod_checklist_items',
        `?customer_id=eq.${customerId}&document_type=eq.${encodeURIComponent(editedType)}&select=id,document_type,mandatory`,
      );

      expect(documents).toHaveLength(1);
      expect(documents[0].mandatory).toBe(false);

      // THE DOCUMENT TYPE OF THE CREATE IS GONE - the edit replaced it and it
      // made no second row.
      const gone = await rowsOfTheDatabase(
        page,
        'pod_checklist_items',
        `?customer_id=eq.${customerId}&document_type=eq.${encodeURIComponent(documentType)}&select=id`,
      );

      expect(gone).toHaveLength(0);
    });
  }
});
