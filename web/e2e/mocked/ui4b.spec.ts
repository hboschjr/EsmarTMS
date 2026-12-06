import { expect, test, type BrowserContext, type Page } from '@playwright/test';

// ---------------------------------------------------------------------------
// THE MOCKED TESTS OF UI-4b - THE CUSTOMERS, THE CONTACTS AND THE CHECKLIST.
//
// WHAT IS PROVED HERE
//   * the landing of the four office roles and the gate of the roles that get
//     no interface;
//   * the nav of the office screens;
//   * the list of the customers, the order of it and the read that fails;
//   * the create and the edit of a customer, of a contact and of an item of
//     the checklist - with the EXACT body of every write;
//   * the order of the contacts and of the checklist;
//   * the refusals of the server, shown UNCHANGED, with the draft of the
//     reader kept beside them;
//   * the write that changed no row, the double submit of EVERY form of UI-4b,
//     the retry that never happens, the draft that survives a redraw and the
//     draft that dies with the route or with the reader;
//   * the late answer of the server that paints nothing - and that does NOT
//     open the customer that the database made late;
//   * the four refusals of the form and the text that goes as it was typed;
//   * the XSS of the texts and of the message of the server.
//
// THE RED OF THIS FILE
//   The screens of the customers do not exist at the head of the branch: the
//   routes, the views and the forms of UI-4b are not there yet and every test
//   of this file fails.
//
// THE PAGE IS NOT RELOADED
//   Every step of every test is a CLICK of the interface or a CLICK of the
//   browser - and NOT a reload of the page: the state of the interface
//   belongs to the page, and a reload would hide the leaks that the specs
//   are about.  The two tests that reload the page reload it ON PURPOSE: they
//   prove that the change is still there after the reload.
//
// THE BARRIER OF A WRITE
//   A click of Save is a click and NOT the end of the write: the test waits
//   for the request to arrive in the log of the fake before it reads the body
//   of it.  A test that reads the log right after the click may read it
//   BEFORE the request is there - and then it is the TEST that is wrong and
//   not the write of the product.
//
// The Supabase of this test is a FAKE - there is no user, no password and no
// secret in this file.
// ---------------------------------------------------------------------------

import {
  INSERTED_CUSTOMER_ID,
  INSERTED_POD_ITEM_ID,
  USER_EMAIL_TWO,
  USER_ID,
  USER_ID_TWO,
  freshState,
  holdTable,
  holdWrites,
  insertCallsOf,
  installMock,
  patchCallsOf,
  requestsOf,
  requestsWithMethod,
  writeSession,
  type MockState,
} from './support/supabase-mock';
import {
  CONTACT_UI4B_ONE,
  CONTACT_UI4B_THREE,
  CONTACT_UI4B_TWO,
  CUSTOMER_UI4B_ONE,
  DASH,
  FORM,
  POD_ITEM_UI4B_ONE,
  POD_ITEM_UI4B_TWO,
  contactEditForm,
  openCustomer,
  podEditForm,
  signIn,
  theAlerts,
  theMarkersOfTheRows,
  withUi4bRows,
} from './support/ui4b';
import { switchTab } from './support/redraw';
import { listenForSessions, otherTabSignsIn, waitForTheSessionOf } from './support/sessions';
import { waitForTheQuiet } from './support/paint';

/** The wording of a write that changed no row. */
const NO_CHANGE = 'No change was saved.';

/** The refusal of a name without a letter - the words of the interface. */
const CUSTOMER_NAME_REFUSAL = 'The name needs a letter or a digit.';

/** The refusal of a full name that is empty - the words of the interface. */
const CONTACT_NAME_REFUSAL = 'The full name may not be empty.';

/** The refusal of a document type that is empty - the words of the interface. */
const DOCUMENT_TYPE_REFUSAL = 'The document type may not be empty.';

/** The refusal of a display order that is not a whole number. */
const DISPLAY_ORDER_REFUSAL = 'The display order is a whole number of 0 or more.';

/** The refusal of a duplicate document type - the bytes of the database. */
const DUPLICATE_DOCUMENT_TYPE =
  'duplicate key value violates unique constraint "pod_checklist_items_customer_document_type_key"';

/** The refusal of a duplicate display order - the bytes of the database. */
const DUPLICATE_DISPLAY_ORDER =
  'duplicate key value violates unique constraint "pod_checklist_items_customer_display_order_key"';

/** The text that tries to be a script - it is never a script. */
const XSS = '<img src=x onerror=window.__xss=1>';

/** The tables that carry the business of the customers. */
const TABLES_OF_UI4B = ['customers', 'customer_contacts', 'pod_checklist_items'];

/**
 * The requests of the business of the customers - every write of them.
 *
 * @param state the state of the fake
 * @returns the requests
 */
function businessRequests(state: MockState): string[] {
  return state.requests
    .filter((request) => TABLES_OF_UI4B.includes(request.table))
    .map((request) => `${request.method} ${request.table}`);
}

/**
 * The number of the reads that the fake answered for the customers - the
 * paints of the app move with them.
 *
 * @param state the state of the fake
 * @returns the number of the reads
 */
function readsOfTheCustomers(state: MockState): number {
  return state.customerReads + state.contactReads + state.podItemReads;
}

// ---------------------------------------------------------------------------
// THE LANDING OF THE ROLES
// ---------------------------------------------------------------------------

test.describe('the landing of the roles of UI-4b', () => {
  test('administration lands on the customers', async ({ context, page }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await expect(page).toHaveURL(/\/customers$/);
  });

  for (const role of ['finance', 'operations', 'management']) {
    test(`${role} lands on the loads`, async ({ context, page }) => {
      const state = withUi4bRows(freshState());

      state.role = role;

      await installMock(context, state);
      await signIn(page);

      await expect(page).toHaveURL(/\/loads$/);
    });
  }

  for (const role of ['hermes', 'customer', 'transporter']) {
    test(`${role} lands on no-access and asks for NOTHING of the business`, async ({
      context,
      page,
    }) => {
      const state = withUi4bRows(freshState());

      state.role = role;

      await installMock(context, state);
      await signIn(page);

      await expect(page).toHaveURL(/\/no-access$/);

      // THE BARRIER OF THE NOTHING - a request of the business that is on its
      // way has the time to arrive before the log of the fake is read.
      await page.waitForTimeout(500);

      expect(businessRequests(state)).toEqual([]);
      expect(requestsOf(state, 'loads')).toEqual([]);
    });
  }

  test('an inactive user lands on no-access and asks for NOTHING of the business', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';
    state.active = false;

    await installMock(context, state);
    await signIn(page);

    await expect(page).toHaveURL(/\/no-access$/);

    // THE BARRIER OF THE NOTHING - a request of the business that is on its
    // way has the time to arrive before the log of the fake is read.
    await page.waitForTimeout(500);

    expect(businessRequests(state)).toEqual([]);
    expect(requestsOf(state, 'loads')).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// THE NAV OF THE OFFICE SCREENS
// ---------------------------------------------------------------------------

test.describe('the nav of the office screens', () => {
  for (const role of ['finance', 'administration', 'operations', 'management']) {
    test(`${role} walks from the loads to the customers and back`, async ({ context, page }) => {
      const state = withUi4bRows(freshState());

      state.role = role;

      await installMock(context, state);
      await signIn(page);

      await page.getByRole('link', { name: 'Customers' }).click();

      await expect(page).toHaveURL(/\/customers$/);

      await page.getByRole('link', { name: 'Loads' }).click();

      await expect(page).toHaveURL(/\/loads$/);
    });
  }
});

// ---------------------------------------------------------------------------
// THE LIST OF THE CUSTOMERS
// ---------------------------------------------------------------------------

test.describe('the list of the customers', () => {
  test('is the name and then the id', async ({ context, page }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await expect(page).toHaveURL(/\/customers$/);

    // THE SAGE CODES OF THE ROWS - the order of the rows is the name and
    // then the id, and never the sage code.
    expect(await theMarkersOfTheRows(page, /E2EUI4[A-Z]/)).toEqual([
      'E2EUI4B',
      'E2EUI4A',
      'E2EUI4C',
    ]);
  });

  test('opens the customer that the reader chose', async ({ context, page }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await expect(page.getByText('E2E UI4 Customer Alpha').first()).toBeVisible();
  });

  test('is an ALERT and never an empty list when the read fails', async ({ context, page }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';
    state.readFailures['customers'] = 500;

    await installMock(context, state);
    await signIn(page);

    expect((await theAlerts(page)).length, 'the read that failed is not an alert').toBeGreaterThan(
      0,
    );

    await expect(
      page.getByRole('row').filter({ hasText: 'E2EUI4A' }),
      'the list is empty and the reader was told nothing',
    ).toHaveCount(0);
  });
});

// ---------------------------------------------------------------------------
// THE CREATE AND THE EDIT OF A CUSTOMER
// ---------------------------------------------------------------------------

test.describe('the create of a customer', () => {
  for (const role of ['administration', 'management']) {
    test(`${role} creates a customer and lands on its detail`, async ({ context, page }) => {
      const state = withUi4bRows(freshState());

      state.role = role;

      await installMock(context, state);
      await signIn(page);

      await page.getByRole('button', { name: /^create customer$/i }).click();

      const form = page.locator(FORM.customerCreate);

      await expect(form).toHaveCount(1);

      await form.locator('input[name="name"]').fill('E2E UI4 Customer New');
      await form.locator('input[name="sage_code"]').fill('E2EUI4NEW');

      await form.getByRole('button', { name: /^save$/i }).click();

      // THE BARRIER OF THE WRITE - the request is in the log of the fake
      // before the body of it is read.
      await expect.poll(() => insertCallsOf(state, 'customers').length).toBe(1);

      // THE EXACT BODY OF THE INSERT - the six business fields and nothing
      // else.
      const inserts = insertCallsOf(state, 'customers');

      expect(inserts).toHaveLength(1);
      expect(inserts[0].body).toEqual({
        name: 'E2E UI4 Customer New',
        sage_code: 'E2EUI4NEW',
        sage_name: null,
        registration_number: null,
        vat_number: null,
        address: null,
      });

      // THE NEW DETAIL - and the customer that the server made.
      await expect(page).toHaveURL(new RegExp(`/customers/${INSERTED_CUSTOMER_ID}$`, 'i'));

      // A FRESH READ - the detail is read again and not taken from the
      // answer of the insert.
      expect(
        requestsOf(state, 'customers').filter((request) => request.method === 'GET').length,
        'the detail of the new customer was not read again',
      ).toBeGreaterThan(1);

      // NO DELETE EVER LEFT THE BROWSER - the log of the fake says so.
      expect(requestsWithMethod(state, 'DELETE')).toEqual([]);
    });
  }

  test('sends the text of the reader as it was typed', async ({ context, page }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await page.getByRole('button', { name: /^create customer$/i }).click();

    const form = page.locator(FORM.customerCreate);

    await form.locator('input[name="name"]').fill('  E2E UI4 Customer Trimmed  ');
    await form.getByRole('button', { name: /^save$/i }).click();

    // THE BARRIER OF THE WRITE - the request is in the log of the fake before
    // the body of it is read.
    await expect.poll(() => insertCallsOf(state, 'customers').length).toBe(1);

    const inserts = insertCallsOf(state, 'customers');

    expect(inserts).toHaveLength(1);
    expect((inserts[0].body as { name: string }).name).toBe('  E2E UI4 Customer Trimmed  ');
  });
});

test.describe('the edit of a customer', () => {
  test('sends ONLY the fields that the reader touched', async ({ context, page }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const form = page.locator(FORM.customerEdit);

    await expect(form).toHaveCount(1);

    await form.locator('input[name="sage_code"]').fill('E2EUI4EDITED');
    await form.getByRole('button', { name: /^save$/i }).click();

    // THE BARRIER OF THE WRITE - the request is in the log of the fake before
    // the body of it is read.
    await expect.poll(() => patchCallsOf(state, 'customers').length).toBe(1);

    const patches = patchCallsOf(state, 'customers');

    expect(patches).toHaveLength(1);
    expect(patches[0].body).toEqual({ sage_code: 'E2EUI4EDITED' });
  });

  test('sends the clear of an optional field as a NULL', async ({ context, page }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const form = page.locator(FORM.customerEdit);

    await form.locator('input[name="address"]').fill('');
    await form.getByRole('button', { name: /^save$/i }).click();

    // THE BARRIER OF THE WRITE - the request is in the log of the fake before
    // the body of it is read.
    await expect.poll(() => patchCallsOf(state, 'customers').length).toBe(1);

    const patches = patchCallsOf(state, 'customers');

    expect(patches).toHaveLength(1);
    expect(patches[0].body).toEqual({ address: null });
  });

  test('writes NOTHING when the reader cancels', async ({ context, page }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const form = page.locator(FORM.customerEdit);

    await form.locator('input[name="name"]').fill('E2E UI4 Customer Cancelled');
    await form.getByRole('button', { name: /^cancel$/i }).click();

    await expect(form).toHaveCount(0);

    // THE BARRIER OF THE NOTHING - a write that is on its way has the time to
    // arrive before the log of the fake is read.
    await page.waitForTimeout(500);

    expect(patchCallsOf(state, 'customers')).toHaveLength(0);
  });

  test('keeps the change after a RELOAD of the page', async ({ context, page }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const form = page.locator(FORM.customerEdit);

    await form.locator('input[name="sage_code"]').fill('E2EUI4KEPT');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(form).toHaveCount(0);

    await page.reload();

    await expect(page.getByText('E2EUI4KEPT').first()).toBeVisible();
  });
});

test.describe('the customers of the roles that only read', () => {
  for (const role of ['finance', 'operations']) {
    test(`${role} sees no button that writes and writes NOTHING`, async ({ context, page }) => {
      const state = withUi4bRows(freshState());

      state.role = role;

      await installMock(context, state);
      await signIn(page);

      await page.getByRole('link', { name: 'Customers' }).click();

      await expect(page).toHaveURL(/\/customers$/);

      await expect(page.getByRole('button', { name: /^create customer$/i })).toHaveCount(0);

      await openCustomer(page, CUSTOMER_UI4B_ONE);

      await expect(page.getByRole('button', { name: /^edit$/i })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^add contact$/i })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^add document$/i })).toHaveCount(0);

      expect(requestsWithMethod(state, 'POST')).toEqual([]);
      expect(requestsWithMethod(state, 'PATCH')).toEqual([]);
      expect(requestsWithMethod(state, 'DELETE')).toEqual([]);
    });
  }
});

// ---------------------------------------------------------------------------
// THE CONTACTS OF A CUSTOMER
// ---------------------------------------------------------------------------

test.describe('the contacts of a customer', () => {
  test('are the primary one first, then the full name and then the id', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    expect(await theMarkersOfTheRows(page, /E2E UI4 J\d/)).toEqual([
      'E2E UI4 J2',
      'E2E UI4 J3',
      'E2E UI4 J1',
    ]);
  });

  test('show a DASH for an optional value that is not there', async ({ context, page }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    const empty = page.getByRole('row').filter({ hasText: 'E2E UI4 J1' });
    const filled = page.getByRole('row').filter({ hasText: 'E2E UI4 J3' });

    const dash = new RegExp(`^\\s*${DASH}\\s*$`);

    expect(
      await empty.getByRole('cell').filter({ hasText: dash }).count(),
      'the empty optional value of the contact is not a dash',
    ).toBeGreaterThan(0);

    expect(
      await filled.getByRole('cell').filter({ hasText: dash }).count(),
      'a contact that has every value shows a dash',
    ).toBe(0);
  });

  test('are added with the customer and with the business fields alone', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^add contact$/i }).click();

    const form = page.locator(FORM.contactCreate);

    await expect(form).toHaveCount(1);

    await form.locator('input[name="full_name"]').fill('E2E UI4 Contact New');
    await form.locator('input[name="email"]').fill('new@example.test');

    await form.getByRole('button', { name: /^save$/i }).click();

    // THE BARRIER OF THE WRITE - the request is in the log of the fake before
    // the body of it is read.
    await expect.poll(() => insertCallsOf(state, 'customer_contacts').length).toBe(1);

    const inserts = insertCallsOf(state, 'customer_contacts');

    expect(inserts).toHaveLength(1);
    expect(inserts[0].body).toEqual({
      customer_id: CUSTOMER_UI4B_ONE.id,
      full_name: 'E2E UI4 Contact New',
      email: 'new@example.test',
      phone: null,
      job_title: null,
      is_primary: false,
    });
  });

  test('are edited with the touched fields alone and NEVER with the customer', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page
      .getByRole('row')
      .filter({ hasText: 'E2E UI4 J1' })
      .getByRole('button', { name: /^edit$/i })
      .click();

    const form = page.locator(contactEditForm(CONTACT_UI4B_ONE.id));

    await expect(form).toHaveCount(1);

    await form.locator('input[name="email"]').fill('changed@example.test');
    await form.getByRole('button', { name: /^save$/i }).click();

    // THE BARRIER OF THE WRITE - the request is in the log of the fake before
    // the body of it is read.
    await expect.poll(() => patchCallsOf(state, 'customer_contacts').length).toBe(1);

    const patches = patchCallsOf(state, 'customer_contacts');

    expect(patches).toHaveLength(1);
    expect(patches[0].body).toEqual({ email: 'changed@example.test' });
    expect(Object.keys(patches[0].body as Record<string, unknown>)).not.toContain('customer_id');
  });

  test('may be TWO primary contacts - the other one is NOT unset', async ({ context, page }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page
      .getByRole('row')
      .filter({ hasText: 'E2E UI4 J3' })
      .getByRole('button', { name: /^edit$/i })
      .click();

    const form = page.locator(contactEditForm(CONTACT_UI4B_THREE.id));

    await expect(form).toHaveCount(1);

    await form.locator('input[name="is_primary"]').check();
    await form.getByRole('button', { name: /^save$/i }).click();

    // THE BARRIER OF THE WRITE - the request is in the log of the fake before
    // the body of it is read.
    await expect.poll(() => patchCallsOf(state, 'customer_contacts').length).toBe(1);

    const patches = patchCallsOf(state, 'customer_contacts');

    expect(patches).toHaveLength(1);
    expect(patches[0].body).toEqual({ is_primary: true });

    // THE OTHER CONTACT IS STILL THE PRIMARY ONE - there is no rule of one
    // primary contact and the client does not invent one.
    const other = state.contacts.find((contact) => contact.id === CONTACT_UI4B_TWO.id);

    expect(other?.is_primary, 'the other contact was unset').toBe(true);
  });
});

// ---------------------------------------------------------------------------
// THE CHECKLIST OF A CUSTOMER
// ---------------------------------------------------------------------------

test.describe('the checklist of a customer', () => {
  test('is the display order and then the id', async ({ context, page }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    expect(await theMarkersOfTheRows(page, /E2E UI4 POD \w+/)).toEqual([
      'E2E UI4 POD Bravo',
      'E2E UI4 POD Zulu',
      'E2E UI4 POD Alpha',
    ]);
  });

  test('is added with the mandatory one checked and with the next unused order', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = page.locator(FORM.podCreate);

    await expect(form).toHaveCount(1);

    // THE DEFAULTS - the mandatory one is checked and the order is the one
    // that is not used yet.
    await expect(form.locator('input[name="mandatory"]')).toBeChecked();
    await expect(form.locator('input[name="display_order"]')).toHaveValue('2');

    await form.locator('input[name="document_type"]').fill('E2E UI4 POD New');
    await form.getByRole('button', { name: /^save$/i }).click();

    // THE BARRIER OF THE WRITE - the request is in the log of the fake before
    // the body of it is read.
    await expect.poll(() => insertCallsOf(state, 'pod_checklist_items').length).toBe(1);

    const inserts = insertCallsOf(state, 'pod_checklist_items');

    expect(inserts).toHaveLength(1);
    expect(inserts[0].body).toEqual({
      customer_id: CUSTOMER_UI4B_ONE.id,
      document_type: 'E2E UI4 POD New',
      mandatory: true,
      display_order: 2,
    });
  });

  test('is edited with the touched fields alone and NEVER with the customer', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page
      .getByRole('row')
      .filter({ hasText: POD_ITEM_UI4B_ONE.document_type })
      .getByRole('button', { name: /^edit$/i })
      .click();

    const form = page.locator(podEditForm(POD_ITEM_UI4B_ONE.id));

    await expect(form).toHaveCount(1);

    await form.locator('input[name="mandatory"]').uncheck();
    await form.getByRole('button', { name: /^save$/i }).click();

    // THE BARRIER OF THE WRITE - the request is in the log of the fake before
    // the body of it is read.
    await expect.poll(() => patchCallsOf(state, 'pod_checklist_items').length).toBe(1);

    const patches = patchCallsOf(state, 'pod_checklist_items');

    expect(patches).toHaveLength(1);
    expect(patches[0].body).toEqual({ mandatory: false });
    expect(Object.keys(patches[0].body as Record<string, unknown>)).not.toContain('customer_id');
  });

  test('shows the refusal of a duplicate document type and KEEPS the draft', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = page.locator(FORM.podCreate);

    await form.locator('input[name="document_type"]').fill('E2E UI4 POD Alpha');
    await form.getByRole('button', { name: /^save$/i }).click();

    // THE REFUSAL OF THE SERVER - its own words.
    await expect(form.getByRole('alert')).toHaveText(DUPLICATE_DOCUMENT_TYPE);

    // THE DRAFT IS STILL THERE.
    await expect(form).toHaveCount(1);
    await expect(form.locator('input[name="document_type"]')).toHaveValue('E2E UI4 POD Alpha');
  });

  test('shows the refusal of a duplicate display order and KEEPS the draft', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = page.locator(FORM.podCreate);

    await form.locator('input[name="document_type"]').fill('E2E UI4 POD Another');
    await form.locator('input[name="display_order"]').fill('0');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(form.getByRole('alert')).toHaveText(DUPLICATE_DISPLAY_ORDER);

    await expect(form).toHaveCount(1);
    await expect(form.locator('input[name="document_type"]')).toHaveValue('E2E UI4 POD Another');
  });

  test('does NOT renumber the items that are there', async ({ context, page }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = page.locator(FORM.podCreate);

    await form.locator('input[name="document_type"]').fill('E2E UI4 POD New');
    await form.getByRole('button', { name: /^save$/i }).click();

    // THE BARRIER OF THE ANSWER - the row of the item that was inserted is on
    // the screen ONLY when the answer of the server painted it, and the rows
    // of the fake are the rows that that answer made.
    await expect(page.getByRole('row').filter({ hasText: 'E2E UI4 POD New' })).toHaveCount(1);

    // THE ORDER OF THE OTHER ITEMS IS THE ORDER THAT WAS THERE.
    expect(
      state.podItems
        .filter((item) => item.id !== INSERTED_POD_ITEM_ID)
        .map((item) => item.display_order),
    ).toEqual([1, 0, 0]);

    // THE BARRIER OF THE NOTHING - a write that is on its way has the time to
    // arrive before the log of the fake is read.
    await page.waitForTimeout(500);

    expect(patchCallsOf(state, 'pod_checklist_items')).toHaveLength(0);
  });

  test('touches ONLY the table of the checklist', async ({ context, page }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = page.locator(FORM.podCreate);

    await form.locator('input[name="document_type"]').fill('E2E UI4 POD New');
    await form.getByRole('button', { name: /^save$/i }).click();

    // THE BARRIER OF THE WRITE - the request is in the log of the fake before
    // the log of it is read.
    await expect.poll(() => insertCallsOf(state, 'pod_checklist_items').length).toBe(1);

    // THE BARRIER OF THE ANSWER - the write is over and the app is quiet: the
    // log of the fake is the whole log of the write and of nothing else.
    await expect(page.getByRole('row').filter({ hasText: 'E2E UI4 POD New' })).toHaveCount(1);

    await waitForTheQuiet(page, () => readsOfTheCustomers(state), async () => {});

    const writes = state.requests.filter(
      (request) => request.method === 'POST' || request.method === 'PATCH',
    );

    expect(writes.map((request) => request.table)).toEqual(['pod_checklist_items']);
  });

  test('has NO completion, NO upload and NO checklist of a leg', async ({ context, page }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    // NO COMPLETION - the checklist of the customer is a TEMPLATE.
    await expect(
      page.getByRole('checkbox', { name: /complet|done|received/i }),
      'there is a completion on the screen',
    ).toHaveCount(0);

    // NO UPLOAD AND NO FILE.
    await expect(page.locator('input[type="file"]'), 'there is a file input').toHaveCount(0);
    await expect(
      page.getByRole('button', { name: /upload|attach/i }),
      'there is an upload on the screen',
    ).toHaveCount(0);

    // NO REQUEST OF A CHECKLIST OF A LEG.
    // THE BARRIER OF THE NOTHING - a request that is on its way has the time
    // to arrive before the log of the fake is read.
    await page.waitForTimeout(500);

    const tables = state.requests.map((request) => request.table);

    expect(tables.filter((table) => table.includes('pod') && table !== 'pod_checklist_items')).toEqual(
      [],
    );
    expect(tables.filter((table) => table === 'legs')).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// THE WRITE THAT IS SHARED BY THE THREE TABLES
// ---------------------------------------------------------------------------

test.describe('the write of UI-4b', () => {
  test('says exactly "No change was saved." when the write changed no row', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';
    state.postChangesNoRow = true;

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^add contact$/i }).click();

    const form = page.locator(FORM.contactCreate);

    await form.locator('input[name="full_name"]').fill('E2E UI4 Contact New');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(form.getByRole('alert')).toHaveText(NO_CHANGE);
  });

  test('sends ONE request when the reader submits the form twice', async ({ context, page }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^add contact$/i }).click();

    const form = page.locator(FORM.contactCreate);

    await form.locator('input[name="full_name"]').fill('E2E UI4 Contact New');

    const release = holdWrites(state);

    await form.getByRole('button', { name: /^save$/i }).click();

    // THE WRITE IS ON ITS WAY - the button is disabled, but the FORM is not.
    await expect.poll(() => insertCallsOf(state, 'customer_contacts').length).toBe(1);

    // A SECOND SUBMIT OF THE FORM - the disabled button is no barrier for it.
    await form.evaluate((element) => {
      (element as HTMLFormElement).requestSubmit();
    });

    await page.waitForTimeout(500);

    release();

    // EXACTLY ONE WRITE WENT OUT.
    expect(insertCallsOf(state, 'customer_contacts')).toHaveLength(1);
  });

  test('sends ONE request when the reader submits the edit of a customer twice', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const form = page.locator(FORM.customerEdit);

    await form.locator('input[name="sage_code"]').fill('E2EUI4TWICE');

    const release = holdWrites(state);

    await form.getByRole('button', { name: /^save$/i }).click();

    // THE WRITE IS ON ITS WAY - the button is disabled, but the FORM is not.
    await expect.poll(() => patchCallsOf(state, 'customers').length).toBe(1);

    // A SECOND SUBMIT OF THE FORM - the disabled button is no barrier for it.
    await form.evaluate((element) => {
      (element as HTMLFormElement).requestSubmit();
    });

    await page.waitForTimeout(500);

    release();

    // EXACTLY ONE WRITE WENT OUT.
    expect(patchCallsOf(state, 'customers')).toHaveLength(1);
  });

  test('sends ONE request when the reader submits the form of a new customer twice', async ({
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

    await form.locator('input[name="name"]').fill('E2E UI4 Customer Twice');

    const release = holdWrites(state);

    await form.getByRole('button', { name: /^save$/i }).click();

    // THE WRITE IS ON ITS WAY - the button is disabled, but the FORM is not.
    await expect.poll(() => insertCallsOf(state, 'customers').length).toBe(1);

    // A SECOND SUBMIT OF THE FORM - the disabled button is no barrier for it.
    await form.evaluate((element) => {
      (element as HTMLFormElement).requestSubmit();
    });

    await page.waitForTimeout(500);

    release();

    // EXACTLY ONE WRITE WENT OUT.
    expect(insertCallsOf(state, 'customers')).toHaveLength(1);
  });

  test('sends ONE request when the reader submits the form of the checklist twice', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = page.locator(FORM.podCreate);

    await form.locator('input[name="document_type"]').fill('E2E UI4 POD Twice');

    const release = holdWrites(state);

    await form.getByRole('button', { name: /^save$/i }).click();

    // THE WRITE IS ON ITS WAY - the button is disabled, but the FORM is not.
    await expect.poll(() => insertCallsOf(state, 'pod_checklist_items').length).toBe(1);

    // A SECOND SUBMIT OF THE FORM - the disabled button is no barrier for it.
    await form.evaluate((element) => {
      (element as HTMLFormElement).requestSubmit();
    });

    await page.waitForTimeout(500);

    release();

    // EXACTLY ONE WRITE WENT OUT.
    expect(insertCallsOf(state, 'pod_checklist_items')).toHaveLength(1);
  });

  test('never retries a write that was refused', async ({ context, page }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = page.locator(FORM.podCreate);

    await form.locator('input[name="document_type"]').fill('E2E UI4 POD Alpha');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(form.getByRole('alert')).toHaveText(DUPLICATE_DOCUMENT_TYPE);

    // THE BARRIER OF THE NOTHING - a retry that is on its way has the time to
    // arrive before the log of the fake is read.
    await page.waitForTimeout(500);

    expect(insertCallsOf(state, 'pod_checklist_items')).toHaveLength(1);
  });

  test('keeps the draft of the reader when the page is painted again', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^add contact$/i }).click();

    const form = page.locator(FORM.contactCreate);

    await form.locator('input[name="full_name"]').fill('E2E UI4 Contact Draft');

    // THE SAME READER AND THE SAME PAGE - the tab goes away and comes back.
    await switchTab(page);

    await expect(form).toHaveCount(1);
    await expect(form.locator('input[name="full_name"]')).toHaveValue('E2E UI4 Contact Draft');
  });

  test('throws the draft away when the reader goes to another screen', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^add contact$/i }).click();

    const form = page.locator(FORM.contactCreate);

    await form.locator('input[name="full_name"]').fill('E2E UI4 Contact Draft');

    await page.getByRole('link', { name: 'Loads' }).click();

    await expect(page).toHaveURL(/\/loads$/);

    // THE DRAFT IS GONE - and it is gone when the reader comes back too.
    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await expect(page.locator(FORM.contactCreate)).toHaveCount(0);
  });

  test('throws the draft away when another user signs in', async ({ context, page }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await listenForSessions(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^add contact$/i }).click();

    const form = page.locator(FORM.contactCreate);

    await form.locator('input[name="full_name"]').fill('E2E UI4 Contact Draft');

    // ANOTHER USER - the session of a browser belongs to its tabs.
    await otherTabSignsIn(context, page, USER_ID_TWO, USER_EMAIL_TWO);
    await waitForTheSessionOf(page, USER_ID_TWO);

    await expect(page.locator(FORM.contactCreate)).toHaveCount(0);
  });

  test('paints NOTHING when the answer of a write comes after the reader left', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';
    state.patchRefusal = 'the late refusal of the server';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const form = page.locator(FORM.customerEdit);

    await form.locator('input[name="sage_code"]').fill('E2EUI4LATE');

    const release = holdWrites(state);

    await form.getByRole('button', { name: /^save$/i }).click();

    // THE READER LEAVES - the answer of the write is on its way.
    await page.getByRole('link', { name: 'Loads' }).click();

    await expect(page).toHaveURL(/\/loads$/);

    await waitForTheQuiet(page, () => readsOfTheCustomers(state), async () => {
      release();
    });

    // NOTHING IS PAINTED - the refusal of the server is for the screen that
    // asked for it and for nobody else.
    expect(await theAlerts(page)).toEqual([]);
    await expect(page.getByText('the late refusal of the server')).toHaveCount(0);
  });

  test('the create of a customer that comes late does NOT open the customer', async ({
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

    await form.locator('input[name="name"]').fill('E2E UI4 Customer Late');

    const release = holdWrites(state);

    await form.getByRole('button', { name: /^save$/i }).click();

    // THE WRITE IS ON ITS WAY - the request is in the log of the fake.
    await expect.poll(() => insertCallsOf(state, 'customers').length).toBe(1);

    // THE READER WALKS AWAY - the answer of the write is on its way.
    await page.getByRole('link', { name: 'Loads' }).click();

    await expect(page).toHaveURL(/\/loads$/);

    // THE BARRIER OF THE ANSWER - the answer comes and the app is quiet.
    await waitForTheQuiet(page, () => readsOfTheCustomers(state), async () => {
      release();
    });

    // THE PAGE STAYS ON THE LOADS - the customer that the database made is NOT
    // opened under the reader that walked away.
    await expect(page).toHaveURL(/\/loads$/);

    // AND NOTHING IS PAINTED - a late answer paints nothing.
    expect(await theAlerts(page)).toEqual([]);
  });

  test('paints NOTHING when the answer of a write comes after the reader came back', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';
    state.patchRefusal = 'the late refusal of the server';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const form = page.locator(FORM.customerEdit);

    await form.locator('input[name="sage_code"]').fill('E2EUI4LATE');

    const release = holdWrites(state);

    await form.getByRole('button', { name: /^save$/i }).click();

    // THE READER GOES AWAY AND COMES BACK TO THE SAME CUSTOMER.
    await page.getByRole('link', { name: 'Loads' }).click();

    await expect(page).toHaveURL(/\/loads$/);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await waitForTheQuiet(page, () => readsOfTheCustomers(state), async () => {
      release();
    });

    // NOTHING IS PAINTED - the reader that came back sees the customer and
    // NOT the refusal of the write of the reader that left.
    expect(await theAlerts(page)).toEqual([]);
    await expect(page.getByText('the late refusal of the server')).toHaveCount(0);
  });

  test('paints NOTHING when the answer of a read comes after the reader left', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await expect(page).toHaveURL(/\/loads$/);

    // THE READ OF THE LIST OF THE CUSTOMERS IS HELD - it is on its way.
    const release = holdTable(state, 'customers');

    // THE READER WALKS TO THE CUSTOMERS - the screen of the loads is still on
    // the page while the answer of the server is on its way.
    await page.getByRole('link', { name: 'Customers' }).click();

    // THE READER LEAVES AGAIN - and the screen of the loads is still painted.
    await page.getByRole('link', { name: 'Loads' }).click();

    await expect(page).toHaveURL(/\/loads$/);

    await waitForTheQuiet(page, () => readsOfTheCustomers(state), async () => {
      release();
    });

    // NOTHING IS PAINTED - the late answer of the list of the customers does
    // not paint into the screen of the reader that left.
    expect(await theAlerts(page)).toEqual([]);
    await expect(page.getByRole('row').filter({ hasText: 'E2EUI4A' })).toHaveCount(0);
  });
});

// ---------------------------------------------------------------------------
// THE REFUSALS OF THE FORMS
// ---------------------------------------------------------------------------

test.describe('the refusals of the forms of UI-4b', () => {
  test('the name of a customer needs a letter and NOTHING goes out', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const form = page.locator(FORM.customerEdit);

    await form.locator('input[name="name"]').fill('   ');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(form.getByRole('alert')).toHaveText(CUSTOMER_NAME_REFUSAL);

    // THE BARRIER OF THE NOTHING - a write that is on its way has the time to
    // arrive before the log of the fake is read.
    await page.waitForTimeout(500);

    expect(patchCallsOf(state, 'customers')).toHaveLength(0);
  });

  test('the full name of a contact may not be empty and NOTHING goes out', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^add contact$/i }).click();

    const form = page.locator(FORM.contactCreate);

    await form.locator('input[name="full_name"]').fill('   ');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(form.getByRole('alert')).toHaveText(CONTACT_NAME_REFUSAL);

    // THE BARRIER OF THE NOTHING - a write that is on its way has the time to
    // arrive before the log of the fake is read.
    await page.waitForTimeout(500);

    expect(insertCallsOf(state, 'customer_contacts')).toHaveLength(0);
  });

  test('the document type may not be empty and NOTHING goes out', async ({ context, page }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = page.locator(FORM.podCreate);

    await form.locator('input[name="document_type"]').fill('   ');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(form.getByRole('alert')).toHaveText(DOCUMENT_TYPE_REFUSAL);

    // THE BARRIER OF THE NOTHING - a write that is on its way has the time to
    // arrive before the log of the fake is read.
    await page.waitForTimeout(500);

    expect(insertCallsOf(state, 'pod_checklist_items')).toHaveLength(0);
  });

  test('the display order is a whole number of 0 or more and NOTHING goes out', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = page.locator(FORM.podCreate);

    for (const order of ['-1', '1.5', '', 'x']) {
      await form.locator('input[name="display_order"]').fill(order);
      await form.getByRole('button', { name: /^save$/i }).click();

      await expect(form.getByRole('alert'), `the order "${order}"`).toHaveText(
        DISPLAY_ORDER_REFUSAL,
      );
    }

    // THE BARRIER OF THE NOTHING - a write that is on its way has the time to
    // arrive before the log of the fake is read.
    await page.waitForTimeout(500);

    expect(insertCallsOf(state, 'pod_checklist_items')).toHaveLength(0);
  });

  test('a name with the letters and the digits of every alphabet is accepted', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await page.getByRole('button', { name: /^create customer$/i }).click();

    const form = page.locator(FORM.customerCreate);

    await form.locator('input[name="name"]').fill('Ünïcödé Ñ 9');
    await form.getByRole('button', { name: /^save$/i }).click();

    // THE BARRIER OF THE WRITE - the request is in the log of the fake before
    // the body of it is read.
    await expect.poll(() => insertCallsOf(state, 'customers').length).toBe(1);

    const inserts = insertCallsOf(state, 'customers');

    expect(inserts).toHaveLength(1);
    expect((inserts[0].body as { name: string }).name).toBe('Ünïcödé Ñ 9');
  });
});

// ---------------------------------------------------------------------------
// THE XSS OF THE TEXTS
// ---------------------------------------------------------------------------

test.describe('the texts of UI-4b', () => {
  test('are shown LITERALLY and they are never an element', async ({ context, page }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await page.getByRole('button', { name: /^create customer$/i }).click();

    const form = page.locator(FORM.customerCreate);

    await form.locator('input[name="name"]').fill(XSS);
    await form.locator('input[name="sage_code"]').fill(XSS);
    await form.locator('input[name="sage_name"]').fill(XSS);
    await form.locator('input[name="registration_number"]').fill(XSS);
    await form.locator('input[name="vat_number"]').fill(XSS);
    await form.locator('input[name="address"]').fill(XSS);

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(page).toHaveURL(new RegExp(`/customers/${INSERTED_CUSTOMER_ID}$`, 'i'));

    // THE TEXT IS TEXT - there is NO element of the text of the reader.
    expect(await page.locator('img').count(), 'the text of the reader became an element').toBe(0);

    expect(
      await page.evaluate(() => (window as unknown as { __xss?: number }).__xss),
      'the text of the reader ran a script',
    ).toBeUndefined();

    await expect(page.getByText(XSS).first()).toBeVisible();
  });

  test('the message of the server is shown LITERALLY and it is never an element', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';
    state.patchRefusal = XSS;

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const form = page.locator(FORM.customerEdit);

    await form.locator('input[name="sage_code"]').fill('E2EUI4XSS');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(form.getByRole('alert')).toHaveText(XSS);

    expect(await page.locator('img').count(), 'the message of the server became an element').toBe(
      0,
    );

    expect(
      await page.evaluate(() => (window as unknown as { __xss?: number }).__xss),
      'the message of the server ran a script',
    ).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// THE FORMS THAT ARE NO LONGER OPEN - M1
//
// THE DEFECT (the review of Dennis, the must-fix of the PR)
//   The reader opens the edit of a contact on the page of a customer, walks to
//   the loads while the read of the loads is still on its way - the page of the
//   customer is still on the screen - and saves the form that is still there.
//   The walk cleared the form of the state, so the save believes that the form
//   is the form of a NEW contact: the stale edit becomes an INSERT and the
//   customer gets a second row.  The same holds for the checklist item and for
//   the forms of the create.
//
// THE PROOF
//   The read of the loads is HELD: the walk changes the address of the browser
//   and the page of the customer stays on the screen.  The Save of the stale
//   form must send NOTHING - no POST and no PATCH.
// ---------------------------------------------------------------------------

/**
 * Waits for a write of the browser to a table of the fake and tells whether it
 * came.  A red run fails fast: the write of the defect arrives at once and the
 * answer of the fake is the barrier of the log that is read afterwards.
 *
 * @param page    the page of the browser
 * @param table   the table of the write
 * @param timeout how long the barrier waits for a write that must never come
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
 * The number of the requests of one method to one table of the fake - the
 * requests are in the log BEFORE the answer is held, so a held read is
 * counted here and not in the counters of the answers.
 *
 * @param state  the state of the fake
 * @param table  the table
 * @param method the method of the request
 * @returns the number of the requests
 */
function requestsToTheTable(state: MockState, table: string, method: string): number {
  return state.requests.filter(
    (request) => request.table === table && request.method === method,
  ).length;
}

test.describe('M1: a form of a customer that is no longer open', () => {
  test('M1: the stale EDIT form of a contact sends NOTHING when it is saved', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page
      .getByRole('row')
      .filter({ hasText: CONTACT_UI4B_TWO.full_name })
      .getByRole('button', { name: /^edit$/i })
      .click();

    const form = page.locator(contactEditForm(CONTACT_UI4B_TWO.id));

    await expect(form).toBeVisible();

    await form.locator('input[name="phone"]').fill('0800009999');

    // THE WALK TO THE LOADS - the read of the loads is held, so the page of
    // the customer is still on the screen after the walk.
    const release = holdTable(state, 'loads');

    try {
      await page.getByRole('link', { name: 'Loads' }).click();

      await expect(page).toHaveURL(/\/loads$/);
      await expect(form).toBeVisible();

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'customer_contacts');

      await form.getByRole('button', { name: /^save$/i }).click();

      expect(await wrote, 'the stale form of the contact sent a write').toBe(false);
      expect(insertCallsOf(state, 'customer_contacts')).toHaveLength(0);
      expect(patchCallsOf(state, 'customer_contacts')).toHaveLength(0);

      // THE ROW OF THE CONTACT IS THE ONLY ONE.
      expect(
        state.contacts.filter((contact) => contact.full_name === CONTACT_UI4B_TWO.full_name),
      ).toHaveLength(1);
    } finally {
      release();
    }
  });

  test('M1: the stale EDIT form of a document sends NOTHING when it is saved', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page
      .getByRole('row')
      .filter({ hasText: POD_ITEM_UI4B_TWO.document_type })
      .getByRole('button', { name: /^edit$/i })
      .click();

    const form = page.locator(podEditForm(POD_ITEM_UI4B_TWO.id));

    await expect(form).toBeVisible();

    await form.locator('input[name="mandatory"]').check();

    const release = holdTable(state, 'loads');

    try {
      await page.getByRole('link', { name: 'Loads' }).click();

      await expect(page).toHaveURL(/\/loads$/);
      await expect(form).toBeVisible();

      const wrote = aWriteCameTo(page, 'pod_checklist_items');

      await form.getByRole('button', { name: /^save$/i }).click();

      expect(await wrote, 'the stale form of the document sent a write').toBe(false);
      expect(insertCallsOf(state, 'pod_checklist_items')).toHaveLength(0);
      expect(patchCallsOf(state, 'pod_checklist_items')).toHaveLength(0);
    } finally {
      release();
    }
  });

  test('M1: the stale CREATE form of a contact sends NOTHING when it is saved', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^add contact$/i }).click();

    const form = page.locator(FORM.contactCreate);

    await expect(form).toBeVisible();

    await form.locator('input[name="full_name"]').fill('E2E UI4 Contact Stale');

    const release = holdTable(state, 'loads');

    try {
      await page.getByRole('link', { name: 'Loads' }).click();

      await expect(page).toHaveURL(/\/loads$/);
      await expect(form).toBeVisible();

      const wrote = aWriteCameTo(page, 'customer_contacts');

      await form.getByRole('button', { name: /^save$/i }).click();

      expect(await wrote, 'the stale form of the new contact sent a write').toBe(false);
      expect(insertCallsOf(state, 'customer_contacts')).toHaveLength(0);
      expect(patchCallsOf(state, 'customer_contacts')).toHaveLength(0);
    } finally {
      release();
    }
  });

  test('M1: the stale CREATE form of a document sends NOTHING when it is saved', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = page.locator(FORM.podCreate);

    await expect(form).toBeVisible();

    await form.locator('input[name="document_type"]').fill('E2E UI4 POD Stale');

    const release = holdTable(state, 'loads');

    try {
      await page.getByRole('link', { name: 'Loads' }).click();

      await expect(page).toHaveURL(/\/loads$/);
      await expect(form).toBeVisible();

      const wrote = aWriteCameTo(page, 'pod_checklist_items');

      await form.getByRole('button', { name: /^save$/i }).click();

      expect(await wrote, 'the stale form of the new document sent a write').toBe(false);
      expect(insertCallsOf(state, 'pod_checklist_items')).toHaveLength(0);
      expect(patchCallsOf(state, 'pod_checklist_items')).toHaveLength(0);
    } finally {
      release();
    }
  });
});

// ---------------------------------------------------------------------------
// THE DETAIL READ THAT COMES LATE - S1
//
// THE DEFECT
//   The reader opens a customer, the read of the detail is on its way, the
//   reader walks to the loads and the read of the detail comes after the walk:
//   the paint of the customer is stale and paints nothing - and the address of
//   the browser still walks to /customers/<id>.
// ---------------------------------------------------------------------------

test.describe('S1: the detail read that comes after the walk', () => {
  test('S1: the answer of the detail that comes after the walk does NOT move the address', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await expect(page).toHaveURL(/\/customers$/);

    const row = page.getByRole('row').filter({ hasText: CUSTOMER_UI4B_ONE.sage_code ?? '' });

    await expect(row).toHaveCount(1);

    // THE READ OF THE DETAIL IS HELD - the click of Open asks for the customer.
    const release = holdTable(state, 'customers');

    await row.getByRole('button', { name: /^open$/i }).click();

    await expect.poll(() => state.heldReads).toBeGreaterThan(0);

    // THE READER WALKS TO THE LOADS - the detail is still on its way.
    await page.getByRole('link', { name: 'Loads' }).click();

    await expect(page).toHaveURL(/\/loads$/);

    await waitForTheQuiet(page, () => readsOfTheCustomers(state), async () => {
      release();
    });

    // THE ANSWER CAME - and the address of the browser is still the loads.
    await expect(page).toHaveURL(/\/loads$/);
  });

  test('S1: the detail read that follows a create does NOT move the address after the walk', async ({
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

    await form.locator('input[name="name"]').fill('E2E UI4 Customer Late Detail');
    await form.locator('input[name="sage_code"]').fill('E2EUI4LATEDETAIL');

    // THE ANSWER OF THE INSERT IS HELD.
    const releaseTheWrite = holdWrites(state);

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'customers').length).toBe(1);

    // THE READ OF THE DETAIL THAT FOLLOWS THE INSERT IS HELD TOO.
    const readsBefore = requestsToTheTable(state, 'customers', 'GET');
    const releaseTheRead = holdTable(state, 'customers');

    releaseTheWrite();

    // THE BARRIER - the read of the detail is on its way.
    await expect
      .poll(() => requestsToTheTable(state, 'customers', 'GET'))
      .toBeGreaterThan(readsBefore);

    // THE READER WALKS TO THE LOADS - the detail is still on its way.
    await page.getByRole('link', { name: 'Loads' }).click();

    await expect(page).toHaveURL(/\/loads$/);

    await waitForTheQuiet(page, () => readsOfTheCustomers(state), async () => {
      releaseTheRead();
    });

    await expect(page).toHaveURL(/\/loads$/);
  });
});

// ---------------------------------------------------------------------------
// THE HANDOFF OF THE CREATE FROM THE LOADS - S2
//
// THE DEFECT
//   The loads hand the create of a customer over to the customers with a flag
//   of the state.  The flag is not cleared when the forms are cleared - the
//   reader of another session, or the reader who walked away and came back,
//   gets the form of a create that he never asked for.
// ---------------------------------------------------------------------------

test.describe('S2: the handoff of the create from the loads', () => {
  test('S2: the handoff opens the form of the create on the customers', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await expect(page).toHaveURL(/\/loads$/);

    await page.getByRole('button', { name: /^create customer$/i }).click();

    await expect(page).toHaveURL(/\/customers$/);

    // THE NORMAL HANDOFF - the reader asked for the form and he gets it.
    await expect(page.locator(FORM.customerCreate)).toBeVisible();
    await expect(page.locator(FORM.customerCreate).locator('input[name="name"]')).toBeVisible();
  });

  test('S2: the handoff does NOT survive another user', async ({ context, page }) => {
    const state = withUi4bRows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await expect(page).toHaveURL(/\/loads$/);

    await listenForSessions(page);

    // THE READ OF THE LIST IS HELD - the handoff is on its way.
    const release = holdTable(state, 'customers');

    await page.getByRole('button', { name: /^create customer$/i }).click();

    await expect(page).toHaveURL(/\/customers$/);
    await expect.poll(() => state.heldReads).toBeGreaterThan(0);

    // ANOTHER USER - the session of a browser belongs to its tabs.
    await otherTabSignsIn(context, page, USER_ID_TWO, USER_EMAIL_TWO);
    await waitForTheSessionOf(page, USER_ID_TWO);

    await waitForTheQuiet(page, () => readsOfTheCustomers(state), async () => {
      release();
    });

    // THE READER OF THE NEW SESSION ASKED FOR NOTHING.
    await expect(page).toHaveURL(/\/customers$/);
    await expect(page.locator(FORM.customerCreate)).toHaveCount(0);
  });

  test('S2: the handoff does NOT survive the walk away and back', async ({ context, page }) => {
    const state = withUi4bRows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await expect(page).toHaveURL(/\/loads$/);

    // THE READ OF THE LIST IS HELD - the handoff is on its way.
    const release = holdTable(state, 'customers');

    await page.getByRole('button', { name: /^create customer$/i }).click();

    await expect(page).toHaveURL(/\/customers$/);
    await expect.poll(() => state.heldReads).toBeGreaterThan(0);

    // THE READER LEAVES BEFORE THE READ LANDS.
    await page.getByRole('link', { name: 'Loads' }).click();

    await expect(page).toHaveURL(/\/loads$/);

    await waitForTheQuiet(page, () => readsOfTheCustomers(state), async () => {
      release();
    });

    // THE READER COMES BACK - he asked for nothing.
    await page.getByRole('link', { name: 'Customers' }).click();

    await expect(page).toHaveURL(/\/customers$/);
    await expect(
      page.getByRole('row').filter({ hasText: CUSTOMER_UI4B_ONE.sage_code ?? '' }),
    ).toHaveCount(
      1,
    );
    await expect(page.locator(FORM.customerCreate)).toHaveCount(0);
  });
});

// ---------------------------------------------------------------------------
// THE ID OF THE CUSTOMER ON THE DETAIL - S5
// ---------------------------------------------------------------------------

test.describe('S5: the facts of the customer', () => {
  test('S5: the facts carry the id of the customer and it is read only', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    const facts = page.locator('dl.facts');

    await expect(facts).toBeVisible();

    const terms = await facts.locator('dt').allTextContents();
    const values = await facts.locator('dd').allTextContents();
    const index = terms.findIndex((term) => term.trim().toLowerCase() === 'id');

    expect(index, `the facts carry no term 'Id' - the terms are: ${terms.join(' | ')}`).toBeGreaterThanOrEqual(
      0,
    );
    expect((values[index] ?? '').trim().toLowerCase()).toBe(CUSTOMER_UI4B_ONE.id.toLowerCase());

    // THE ID IS A FACT - it is never a field that the reader may change.
    expect(await facts.locator('input, textarea, select, button').count()).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// THE FAKE KEEPS THE REFUSED WRITE - S6
//
// THE DEFECT
//   The fake writes the new values of the row BEFORE it checks the unique
//   index and it never rolls the row back: a refused edit of the checklist is
//   on the screen and in the "database" of the fake.
// ---------------------------------------------------------------------------

test.describe('S6: the edit of the checklist that the unique index refuses', () => {
  test('S6: the refused document type does NOT stay on the row', async ({ context, page }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    const row = page.locator(`tr[data-id="${POD_ITEM_UI4B_TWO.id}"]`);

    await expect(row).toBeVisible();

    await row.getByRole('button', { name: /^edit$/i }).click();

    const form = page.locator(podEditForm(POD_ITEM_UI4B_TWO.id));

    await expect(form).toBeVisible();

    // THE DOCUMENT TYPE OF ANOTHER ITEM OF THE SAME CUSTOMER.
    await form.locator('input[name="document_type"]').fill(POD_ITEM_UI4B_ONE.document_type);
    await form.getByRole('button', { name: /^save$/i }).click();

    // THE REFUSAL OF THE SERVER - its own words.
    await expect(form.getByRole('alert')).toHaveText(DUPLICATE_DOCUMENT_TYPE);

    // THE ROW STILL CARRIES THE DOCUMENT TYPE THAT IT HAD.
    await expect(
      row.getByRole('cell', { name: POD_ITEM_UI4B_TWO.document_type, exact: true }),
    ).toBeVisible();

    // AND THE "DATABASE" OF THE FAKE DID NOT CHANGE EITHER.
    const stored = state.podItems.find((item) => item.id === POD_ITEM_UI4B_TWO.id);

    expect(stored?.document_type).toBe(POD_ITEM_UI4B_TWO.document_type);

    await page.reload();

    const rowAfter = page.locator(`tr[data-id="${POD_ITEM_UI4B_TWO.id}"]`);

    await expect(rowAfter).toBeVisible();
    await expect(
      rowAfter.getByRole('cell', { name: POD_ITEM_UI4B_TWO.document_type, exact: true }),
    ).toBeVisible();
  });

  test('S6: the refused display order does NOT stay on the row', async ({ context, page }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    const row = page.locator(`tr[data-id="${POD_ITEM_UI4B_TWO.id}"]`);

    await expect(row).toBeVisible();

    await row.getByRole('button', { name: /^edit$/i }).click();

    const form = page.locator(podEditForm(POD_ITEM_UI4B_TWO.id));

    await expect(form).toBeVisible();

    // THE DISPLAY ORDER OF ANOTHER ITEM OF THE SAME CUSTOMER.
    await form
      .locator('input[name="display_order"]')
      .fill(String(POD_ITEM_UI4B_ONE.display_order));
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect(form.getByRole('alert')).toHaveText(DUPLICATE_DISPLAY_ORDER);

    // THE ROW STILL CARRIES THE DISPLAY ORDER THAT IT HAD.
    await expect(
      row.getByRole('cell', { name: String(POD_ITEM_UI4B_TWO.display_order), exact: true }),
    ).toBeVisible();

    const stored = state.podItems.find((item) => item.id === POD_ITEM_UI4B_TWO.id);

    expect(stored?.display_order).toBe(POD_ITEM_UI4B_TWO.display_order);

    await page.reload();

    const rowAfter = page.locator(`tr[data-id="${POD_ITEM_UI4B_TWO.id}"]`);

    await expect(rowAfter).toBeVisible();
    await expect(
      rowAfter.getByRole('cell', { name: String(POD_ITEM_UI4B_TWO.display_order), exact: true }),
    ).toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// THE FORMS THAT WRITE UNDER THE NEXT USER - H1 .. H6
//
// THE DEFECT (the 15h review of Dennis, the two must-fixes)
//   The session of a browser belongs to its tabs.  When another tab signs in
//   as ANOTHER user, the auth callback of this tab throws the forms of UI-4b
//   away - but the page that is on the screen stays until the read of the next
//   user lands.  A save of the form that is still there then writes with the
//   token of the NEXT user:
//
//   H1/H2  the saves of the customer create and of the customer edit check
//          only `writing`: the stamp of the screen is taken AFTER the switch,
//          so `screenMoved` cannot see it and the write goes out.
//   H3-H6  the guard of the contact and of the checklist compares the scope of
//          the form that was sent with the scope of the form that is open - and
//          the scopes are REUSABLE ('contact-create', 'contact-edit:<id>'): a
//          second Add contact / Add document / Edit on the stale page puts the
//          very same scope back into the state and the stale form matches.
//
// THE PROOF
//   The read of the customers is HELD, so the page of the reader that is gone
//   is the page that is on the screen; the save of that form must send
//   NOTHING - and never a write whose `sub` is the second user.
// ---------------------------------------------------------------------------

/**
 * The writes of a table that carried the token of the SECOND user - a write
 * that belongs to the reader that is gone may never be sent under the session
 * of the next one.
 *
 * @param state the state of the fake
 * @param table the table of the writes
 * @returns the number of the writes of the second user
 */
function writesOfTheNextUser(state: MockState, table: string): number {
  const writes = [...insertCallsOf(state, table), ...patchCallsOf(state, table)];

  return writes.filter((write) => write.sub === USER_ID_TWO).length;
}

/**
 * Waits for the read of the customers that the paint of a change asks for - the
 * test holds that read, so the page that was there stays on the screen.
 *
 * THE BARRIER OF THE STALE PAGE
 *   A test that clicks Save before the read of the paint is on its way proves
 *   nothing: the paint could still land and take the form away.  The barrier
 *   waits for the request of that read - from here on the answer cannot arrive
 *   before the release of the test.
 *
 * @param state       the state of the fake
 * @param readsBefore the number of the reads of the customers before
 */
async function theHeldPaintCame(state: MockState, readsBefore: number): Promise<void> {
  await expect
    .poll(() => requestsToTheTable(state, 'customers', 'GET'))
    .toBeGreaterThan(readsBefore);
}

/**
 * Another tab of the same browser signs in as the second user and this tab
 * hears of it - and the paint of the next user is on its way and HELD.
 *
 * @param context     the browser
 * @param page        the page of the reader that is gone
 * @param state       the state of the fake
 * @param readsBefore the number of the reads of the customers before
 */
async function anotherUserSignsIn(
  context: BrowserContext,
  page: Page,
  state: MockState,
  readsBefore: number,
): Promise<void> {
  await otherTabSignsIn(context, page, USER_ID_TWO, USER_EMAIL_TWO);
  await waitForTheSessionOf(page, USER_ID_TWO);

  await theHeldPaintCame(state, readsBefore);
}

test.describe('H1-H6: a form of UI-4b that is still on the screen after another user signed in', () => {
  test('H1: the screen of the reader that is gone is BLANK and the stale CREATE form of a customer sends NOTHING', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await expect(page).toHaveURL(/\/customers$/);

    await listenForSessions(page);

    await page.getByRole('button', { name: /^create customer$/i }).click();

    const form = page.locator(FORM.customerCreate);

    await expect(form).toBeVisible();

    await form.locator('input[name="name"]').fill('E2E UI4 Customer Of The Next User');

    // THE READ OF THE CUSTOMERS IS HELD - the paint of the next user may not
    // land before the save of the stale form.
    const release = holdTable(state, 'customers');

    try {
      const readsBefore = requestsToTheTable(state, 'customers', 'GET');

      // ANOTHER USER - the session of a browser belongs to its tabs.
      await anotherUserSignsIn(context, page, state, readsBefore);

      // THE SCREEN OF THE READER THAT IS GONE IS BLANK - SF-E (DENNIS 15h).
      //   The form of the reader that is gone is NOT on the screen any more:
      //   the neutral page of the change of the reader is on the screen and
      //   the form of the reader that is gone went with it.  The reader that
      //   is here may not read the words of the reader that is gone and may
      //   not type into his form - the words that were on the screen were
      //   the words of a reader that is NOT there any more.
      await expect(form).toHaveCount(0);

      await expect(page.getByRole('status')).toHaveText('Loading your access...');

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'customers');

      expect(await wrote, 'the stale form of the new customer sent a write').toBe(false);
      expect(insertCallsOf(state, 'customers')).toHaveLength(0);
      expect(patchCallsOf(state, 'customers')).toHaveLength(0);
      expect(writesOfTheNextUser(state, 'customers')).toBe(0);

      // THE "DATABASE" OF THE FAKE HAS NO ROW OF THE NEXT USER.
      expect(state.customers.filter((customer) => customer.created_by === USER_ID_TWO)).toEqual(
        [],
      );
    } finally {
      release();
    }
  });

  test('H2: the screen of the reader that is gone is BLANK and the stale EDIT form of a customer sends NOTHING', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await listenForSessions(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const form = page.locator(FORM.customerEdit);

    await expect(form).toBeVisible();

    const release = holdTable(state, 'customers');

    try {
      const readsBefore = requestsToTheTable(state, 'customers', 'GET');

      await anotherUserSignsIn(context, page, state, readsBefore);

      // THE SCREEN OF THE READER THAT IS GONE IS BLANK - SF-E (DENNIS 15h).
      //   The form of the reader that is gone is NOT on the screen any more:
      //   the neutral page of the change of the reader is on the screen and
      //   the form of the reader that is gone went with it.  The reader that
      //   is here may not read the words of the reader that is gone and may
      //   not type into his form - the words that were on the screen were
      //   the words of a reader that is NOT there any more.
      await expect(form).toHaveCount(0);

      await expect(page.getByRole('status')).toHaveText('Loading your access...');

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'customers');

      expect(await wrote, 'the stale form of the customer sent a write').toBe(false);
      expect(patchCallsOf(state, 'customers')).toHaveLength(0);
      expect(insertCallsOf(state, 'customers')).toHaveLength(0);
      expect(writesOfTheNextUser(state, 'customers')).toBe(0);

      // THE ROW OF THE CUSTOMER IS THE ROW THAT IT WAS.
      const stored = state.customers.find((customer) => customer.id === CUSTOMER_UI4B_ONE.id);

      expect(stored?.address).toBe(CUSTOMER_UI4B_ONE.address);
    } finally {
      release();
    }
  });

  test('H3: the screen of the reader that is gone is BLANK and the stale CREATE form of a contact sends NOTHING', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await listenForSessions(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^add contact$/i }).click();

    const form = page.locator(FORM.contactCreate);

    await expect(form).toBeVisible();

    await form.locator('input[name="full_name"]').fill('E2E UI4 Contact Of The Next User');

    const release = holdTable(state, 'customers');

    try {
      const readsBefore = requestsToTheTable(state, 'customers', 'GET');

      await anotherUserSignsIn(context, page, state, readsBefore);

      // THE SCREEN OF THE READER THAT IS GONE IS BLANK - SF-E (DENNIS 15h).
      //   The form of the reader that is gone is NOT on the screen any more:
      //   the neutral page of the change of the reader is on the screen and
      //   the form of the reader that is gone went with it.  The reader that
      //   is here may not read the words of the reader that is gone and may
      //   not type into his form - the words that were on the screen were
      //   the words of a reader that is NOT there any more.
      await expect(form).toHaveCount(0);

      await expect(page.getByRole('status')).toHaveText('Loading your access...');

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'customer_contacts');

      expect(await wrote, 'the stale form of the new contact sent a write').toBe(false);
      expect(insertCallsOf(state, 'customer_contacts')).toHaveLength(0);
      expect(patchCallsOf(state, 'customer_contacts')).toHaveLength(0);
      expect(writesOfTheNextUser(state, 'customer_contacts')).toBe(0);

      // THE CUSTOMER HAS NO CONTACT THAT THE NEXT USER MADE.
      expect(
        state.contacts.filter((contact) => contact.full_name === 'E2E UI4 Contact Of The Next User'),
      ).toEqual([]);
    } finally {
      release();
    }
  });

  test('H4: the screen of the reader that is gone is BLANK and the stale EDIT form of a contact sends NOTHING', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await listenForSessions(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    const row = page.locator(`tr[data-id="${CONTACT_UI4B_TWO.id}"]`);

    await row.getByRole('button', { name: /^edit$/i }).click();

    const form = page.locator(contactEditForm(CONTACT_UI4B_TWO.id));

    await expect(form).toBeVisible();

    const release = holdTable(state, 'customers');

    try {
      const readsBefore = requestsToTheTable(state, 'customers', 'GET');

      await anotherUserSignsIn(context, page, state, readsBefore);

      // THE SCREEN OF THE READER THAT IS GONE IS BLANK - SF-E (DENNIS 15h).
      //   The form of the reader that is gone is NOT on the screen any more:
      //   the neutral page of the change of the reader is on the screen and
      //   the form of the reader that is gone went with it.  The reader that
      //   is here may not read the words of the reader that is gone and may
      //   not type into his form - the words that were on the screen were
      //   the words of a reader that is NOT there any more.
      await expect(form).toHaveCount(0);

      await expect(page.getByRole('status')).toHaveText('Loading your access...');

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'customer_contacts');

      expect(await wrote, 'the stale form of the contact sent a write').toBe(false);
      expect(patchCallsOf(state, 'customer_contacts')).toHaveLength(0);
      expect(insertCallsOf(state, 'customer_contacts')).toHaveLength(0);
      expect(writesOfTheNextUser(state, 'customer_contacts')).toBe(0);

      // THE ROW OF THE CONTACT IS THE ROW THAT IT WAS.
      const stored = state.contacts.find((contact) => contact.id === CONTACT_UI4B_TWO.id);

      expect(stored?.phone).toBe(CONTACT_UI4B_TWO.phone);
    } finally {
      release();
    }
  });

  test('H5: the screen of the reader that is gone is BLANK and the stale CREATE form of a document sends NOTHING', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await listenForSessions(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = page.locator(FORM.podCreate);

    await expect(form).toBeVisible();

    await form.locator('input[name="document_type"]').fill('E2E UI4 POD Of The Next User');

    const release = holdTable(state, 'customers');

    try {
      const readsBefore = requestsToTheTable(state, 'customers', 'GET');

      await anotherUserSignsIn(context, page, state, readsBefore);

      // THE SCREEN OF THE READER THAT IS GONE IS BLANK - SF-E (DENNIS 15h).
      //   The form of the reader that is gone is NOT on the screen any more:
      //   the neutral page of the change of the reader is on the screen and
      //   the form of the reader that is gone went with it.  The reader that
      //   is here may not read the words of the reader that is gone and may
      //   not type into his form - the words that were on the screen were
      //   the words of a reader that is NOT there any more.
      await expect(form).toHaveCount(0);

      await expect(page.getByRole('status')).toHaveText('Loading your access...');

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'pod_checklist_items');

      expect(await wrote, 'the stale form of the new document sent a write').toBe(false);
      expect(insertCallsOf(state, 'pod_checklist_items')).toHaveLength(0);
      expect(patchCallsOf(state, 'pod_checklist_items')).toHaveLength(0);
      expect(writesOfTheNextUser(state, 'pod_checklist_items')).toBe(0);

      expect(
        state.podItems.filter((item) => item.document_type === 'E2E UI4 POD Of The Next User'),
      ).toEqual([]);
    } finally {
      release();
    }
  });

  test('H6: the screen of the reader that is gone is BLANK and the stale EDIT form of a document sends NOTHING', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await listenForSessions(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    const row = page.locator(`tr[data-id="${POD_ITEM_UI4B_ONE.id}"]`);

    await row.getByRole('button', { name: /^edit$/i }).click();

    const form = page.locator(podEditForm(POD_ITEM_UI4B_ONE.id));

    await expect(form).toBeVisible();

    const release = holdTable(state, 'customers');

    try {
      const readsBefore = requestsToTheTable(state, 'customers', 'GET');

      await anotherUserSignsIn(context, page, state, readsBefore);

      // THE SCREEN OF THE READER THAT IS GONE IS BLANK - SF-E (DENNIS 15h).
      //   The form of the reader that is gone is NOT on the screen any more:
      //   the neutral page of the change of the reader is on the screen and
      //   the form of the reader that is gone went with it.  The reader that
      //   is here may not read the words of the reader that is gone and may
      //   not type into his form - the words that were on the screen were
      //   the words of a reader that is NOT there any more.
      await expect(form).toHaveCount(0);

      await expect(page.getByRole('status')).toHaveText('Loading your access...');

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'pod_checklist_items');

      expect(await wrote, 'the stale form of the document sent a write').toBe(false);
      expect(patchCallsOf(state, 'pod_checklist_items')).toHaveLength(0);
      expect(insertCallsOf(state, 'pod_checklist_items')).toHaveLength(0);
      expect(writesOfTheNextUser(state, 'pod_checklist_items')).toBe(0);

      const stored = state.podItems.find((item) => item.id === POD_ITEM_UI4B_ONE.id);

      expect(stored?.document_type).toBe(POD_ITEM_UI4B_ONE.document_type);
    } finally {
      release();
    }
  });
});

// ---------------------------------------------------------------------------
// THE FORM OF A CUSTOMER THAT THE READER LEFT - R2-4k, R2-4e
//
// THE DEFECT (the 15e review of Dennis, the should-fix)
//   The saves of the customer create and of the customer edit have no guard at
//   all: a form that is still on the screen of a page that was left writes.
//   The forms of the contact and of the checklist have that guard - these two
//   tests are the same proof for the two forms of the customer.
// ---------------------------------------------------------------------------

test.describe('R2-4k / R2-4e: the form of a customer that is no longer open', () => {
  test('R2-4k: the stale CREATE form of a customer sends NOTHING when it is saved', async ({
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

    await form.locator('input[name="name"]').fill('E2E UI4 Customer Stale');

    // THE WALK TO THE LOADS - the read of the loads is held, so the list of
    // the customers is still on the screen after the walk.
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
    } finally {
      release();
    }
  });

  test('R2-4e: the stale EDIT form of a customer sends NOTHING when it is saved', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const form = page.locator(FORM.customerEdit);

    await expect(form).toBeVisible();

    const release = holdTable(state, 'loads');

    try {
      await page.getByRole('link', { name: 'Loads' }).click();

      await expect(page).toHaveURL(/\/loads$/);
      await expect(form).toBeVisible();

      // THE TYPING COMES AFTER THE WALK - the listener of the stale form puts
      // its own touched set back, so the body of the write is not empty.
      await form.locator('input[name="address"]').fill('E2E UI4 Address After The Walk');

      const wrote = aWriteCameTo(page, 'customers');

      await form.getByRole('button', { name: /^save$/i }).click();

      expect(await wrote, 'the stale form of the customer sent a write').toBe(false);
      expect(patchCallsOf(state, 'customers')).toHaveLength(0);
      expect(insertCallsOf(state, 'customers')).toHaveLength(0);

      const stored = state.customers.find((customer) => customer.id === CUSTOMER_UI4B_ONE.id);

      expect(stored?.address).toBe(CUSTOMER_UI4B_ONE.address);
    } finally {
      release();
    }
  });
});

// ---------------------------------------------------------------------------
// THE FORM OF A CONTACT THAT IS NOT THE FORM THAT WAS OPENED - R2-4n
//
// THE MUTANT
//   "The scope compare always passes" - the guard of the contact compares the
//   scope of the form that was sent with the scope of the form that is open,
//   and a mutant that compares nothing lets EVERY stale form through.  The
//   walk-away tests of M1 open no form after the walk, so the mutant survives
//   them: this test opens the edit of ANOTHER contact on the page that was
//   left and saves the form that is still there.
// ---------------------------------------------------------------------------

test.describe('R2-4n: the stale form of a contact when another form of the same kind is open', () => {
  test('R2-4n: the stale EDIT form of a contact sends NOTHING when the edit of ANOTHER contact was opened', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    const rowOfZulu = page.locator(`tr[data-id="${CONTACT_UI4B_TWO.id}"]`);

    await rowOfZulu.getByRole('button', { name: /^edit$/i }).click();

    const form = page.locator(contactEditForm(CONTACT_UI4B_TWO.id));

    await expect(form).toBeVisible();

    // THE WALK TO THE LOADS - the read of the loads is held, so the page of
    // the customer stays on the screen.
    const releaseTheLoads = holdTable(state, 'loads');
    // AND THE READ OF THE DETAIL THAT FOLLOWS THE BACK OF THE BROWSER.
    const releaseTheDetail = holdTable(state, 'customers');

    try {
      await page.getByRole('link', { name: 'Loads' }).click();

      await expect(page).toHaveURL(/\/loads$/);
      await expect(form).toBeVisible();

      // THE BACK OF THE BROWSER - to the very same customer.
      const readsBefore = requestsToTheTable(state, 'customers', 'GET');

      await page.goBack();

      await expect(page).toHaveURL(/\/customers\/[0-9a-f-]{36}$/i);

      await theHeldPaintCame(state, readsBefore);
      await expect(form).toBeVisible();

      // THE EDIT OF ANOTHER CONTACT - on the page that was left.
      const readsBeforeTheEdit = requestsToTheTable(state, 'customers', 'GET');

      await page
        .locator(`tr[data-id="${CONTACT_UI4B_ONE.id}"]`)
        .getByRole('button', { name: /^edit$/i })
        .click();

      await theHeldPaintCame(state, readsBeforeTheEdit);

      // THE FORM OF ZULU IS STILL THE FORM OF THE SCREEN - it is the stale one.
      await expect(form).toBeVisible();

      // THE TYPING COMES AFTER THE SECOND EDIT - the mutant would write it.
      await form.locator('input[name="phone"]').fill('0800009999');

      const wrote = aWriteCameTo(page, 'customer_contacts');

      await form.getByRole('button', { name: /^save$/i }).click();

      expect(await wrote, 'the stale form of the contact sent a write').toBe(false);
      expect(patchCallsOf(state, 'customer_contacts')).toHaveLength(0);
      expect(insertCallsOf(state, 'customer_contacts')).toHaveLength(0);

      const stored = state.contacts.find((contact) => contact.id === CONTACT_UI4B_TWO.id);

      expect(stored?.phone).toBe(CONTACT_UI4B_TWO.phone);
    } finally {
      releaseTheDetail();
      releaseTheLoads();
    }
  });
});

// ---------------------------------------------------------------------------
// U4b-D1 .. U4b-D6 - THE ROLE OF THE SAME READER GOES DOWN WHILE A FORM OF
// UI-4b IS OPEN (the should-fix of Dennis).
//
// THE DEFECT
//   The auth callback of src/main.ts clears the forms of UI-4b and of UI-5 on
//   a SIGNED_OUT, on a PASSWORD_RECOVERY and on a session of ANOTHER user -
//   and on nothing else.  A role that goes DOWN under the very same user
//   (administration becomes finance while the reader is at work) is not one of
//   them:
//     * a refresh of the token of the SAME user is not a change of the reader,
//       so clearUi4bForms is not called and ui4bOpenToken does not move;
//     * the row of app_users IS read again (profileLoaded = false) and the new
//       role is stored - but nothing clears the form that is open;
//     * no save handler of UI-4b asks the role whether it may write.
//   The buttons of the new role are gone from the screen and the form of the
//   old role is still there: the reader may still send a write.
//
// THE RLS STILL HOLDS
//   The fake refuses a write of finance with the refusal of the RLS, so the
//   database is not wrong: what these tests ask for is that the write is not
//   SENT at all - a should-fix and not a must-fix.
//
// THE TRIGGER - NO SIGN OUT AND NO OTHER USER
//   The row of app_users of the caller now says the other role and the token
//   of the SAME user is refreshed: the session of the browser is written with
//   a life of ONE tick of the SDK and the tab comes back, so that the SDK
//   refreshes it.  Every test proves that the refresh really happened
//   (refreshCalls), that NO logout went out (logoutCalls) and that the user of
//   the fake is still the first one (currentUserId).
//   THE PAGE IS NEVER RELOADED.
//
// THE RED OF THIS BLOCK
//   D1/D3/D5 - the form is still on the screen when the app knows the role.
//   D2/D4/D6 - the read of the paint is HELD, so the stale form is the form of
//   the screen, and the Save of it sends a POST or a PATCH.
// ---------------------------------------------------------------------------

/**
 * The role of the SAME reader goes down - the row of app_users of the caller
 * now says the other role and the token of the same user is refreshed.
 *
 * @param page  the page of the browser
 * @param state the state of the fake
 * @param role  the role that the row of app_users says now
 */
async function theRoleOfTheSameReaderGoesDown(
  page: Page,
  state: MockState,
  role: string,
): Promise<void> {
  // THE ROW OF app_users OF THE CALLER - the same user, another role.
  state.role = role;

  // THE SESSION OF THE BROWSER EXPIRES WITHIN ONE TICK OF THE SDK - the tick
  // reads the session of the storage.
  await writeSession(page, 30);

  // THE TAB COMES BACK - the SDK starts its ticker again and the first tick
  // refreshes a session that is about to expire.
  await switchTab(page);

  // THE TOKEN OF THE SAME USER WAS REALLY REFRESHED.
  await expect.poll(() => state.refreshCalls.length, { timeout: 20_000 }).toBeGreaterThan(0);

  // NO SIGN OUT AND NO OTHER USER - the reader of this tab is the reader that
  // was there.
  expect(state.logoutCalls, 'a logout went out').toEqual([]);
  expect(state.currentUserId, 'the session belongs to another user').toBe(USER_ID);
}

/**
 * Waits until the app KNOWS the new role - the buttons that write are gone
 * from the screen of the customer, because the row of app_users was read
 * again and the paint of the new role is on the screen.
 *
 * @param page the page of the browser
 */
async function theAppKnowsTheNewRole(page: Page): Promise<void> {
  await expect(page.getByRole('button', { name: /^edit$/i })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^add contact$/i })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^add document$/i })).toHaveCount(0);
}

test.describe('U4b-D1 .. U4b-D6: the role of the SAME reader goes down while a form of UI-4b is open', () => {
  test('U4b-D1: the EDIT form of a customer is GONE when the role of the same reader went down', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const form = page.locator(FORM.customerEdit);

    await expect(form).toBeVisible();

    await theRoleOfTheSameReaderGoesDown(page, state, 'finance');

    // THE APP KNOWS THE NEW ROLE - the buttons that write are gone.
    await theAppKnowsTheNewRole(page);

    // AND THE FORM OF THE ROLE THAT IS GONE IS GONE TOO.
    await expect(form, 'the edit form of the customer is still on the screen').toHaveCount(0);
  });

  test('U4b-D2: the stale EDIT form of a customer sends NOTHING after the role of the same reader went down', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const form = page.locator(FORM.customerEdit);

    await expect(form).toBeVisible();

    // THE READ OF THE CUSTOMERS IS HELD - the paint of the new role may not
    // land before the save of the form that is still on the screen.
    const release = holdTable(state, 'customers');

    try {
      const profileReadsBefore = requestsToTheTable(state, 'app_users', 'GET');
      const readsBefore = requestsToTheTable(state, 'customers', 'GET');

      await theRoleOfTheSameReaderGoesDown(page, state, 'finance');

      // THE ROW OF app_users WAS READ AGAIN - the app has the new role.
      await expect
        .poll(() => requestsToTheTable(state, 'app_users', 'GET'))
        .toBeGreaterThan(profileReadsBefore);

      // THE PAINT OF THE NEW ROLE IS ON ITS WAY AND HELD.
      await theHeldPaintCame(state, readsBefore);
      await expect(form).toBeVisible();

      // THE TYPING COMES AFTER THE DOWNGRADE - the body of the write is not
      // empty and the save is not a "No change was saved.".
      await form.locator('input[name="sage_code"]').fill('E2EUI4DOWNGRADED');

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'customers');

      await form.getByRole('button', { name: /^save$/i }).click();

      expect(await wrote, 'the stale form of the customer sent a write').toBe(false);
      expect(patchCallsOf(state, 'customers')).toHaveLength(0);
      expect(insertCallsOf(state, 'customers')).toHaveLength(0);

      // THE ROW OF THE FAKE IS THE ROW THAT IT WAS.
      const stored = state.customers.find((customer) => customer.id === CUSTOMER_UI4B_ONE.id);

      expect(stored?.sage_code).toBe(CUSTOMER_UI4B_ONE.sage_code);
    } finally {
      release();
    }
  });

  test('U4b-D3: the CREATE form of a contact is GONE when the role of the same reader went down', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^add contact$/i }).click();

    const form = page.locator(FORM.contactCreate);

    await expect(form).toBeVisible();

    await theRoleOfTheSameReaderGoesDown(page, state, 'finance');

    await theAppKnowsTheNewRole(page);

    await expect(form, 'the form of the new contact is still on the screen').toHaveCount(0);
  });

  test('U4b-D4: the stale CREATE form of a contact sends NOTHING after the role of the same reader went down', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^add contact$/i }).click();

    const form = page.locator(FORM.contactCreate);

    await expect(form).toBeVisible();

    const release = holdTable(state, 'customers');

    try {
      const profileReadsBefore = requestsToTheTable(state, 'app_users', 'GET');
      const readsBefore = requestsToTheTable(state, 'customers', 'GET');

      await theRoleOfTheSameReaderGoesDown(page, state, 'finance');

      await expect
        .poll(() => requestsToTheTable(state, 'app_users', 'GET'))
        .toBeGreaterThan(profileReadsBefore);

      await theHeldPaintCame(state, readsBefore);
      await expect(form).toBeVisible();

      // THE TYPING COMES AFTER THE DOWNGRADE - the body of the insert is the
      // body of a real contact.
      await form.locator('input[name="full_name"]').fill('E2E UI4 Contact Of The Downgrade');

      const wrote = aWriteCameTo(page, 'customer_contacts');

      await form.getByRole('button', { name: /^save$/i }).click();

      expect(await wrote, 'the stale form of the contact sent a write').toBe(false);
      expect(insertCallsOf(state, 'customer_contacts')).toHaveLength(0);
      expect(patchCallsOf(state, 'customer_contacts')).toHaveLength(0);

      // THE CUSTOMER HAS NO CONTACT OF THE DOWNGRADE.
      expect(
        state.contacts.filter(
          (contact) => contact.full_name === 'E2E UI4 Contact Of The Downgrade',
        ),
      ).toEqual([]);
    } finally {
      release();
    }
  });

  test('U4b-D5: the CREATE form of an item of the checklist is GONE when the role of the same reader went down', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = page.locator(FORM.podCreate);

    await expect(form).toBeVisible();

    await theRoleOfTheSameReaderGoesDown(page, state, 'finance');

    await theAppKnowsTheNewRole(page);

    await expect(form, 'the form of the new item is still on the screen').toHaveCount(0);
  });

  test('U4b-D6: the stale CREATE form of an item of the checklist sends NOTHING after the role of the same reader went down', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = page.locator(FORM.podCreate);

    await expect(form).toBeVisible();

    const release = holdTable(state, 'customers');

    try {
      const profileReadsBefore = requestsToTheTable(state, 'app_users', 'GET');
      const readsBefore = requestsToTheTable(state, 'customers', 'GET');

      await theRoleOfTheSameReaderGoesDown(page, state, 'finance');

      await expect
        .poll(() => requestsToTheTable(state, 'app_users', 'GET'))
        .toBeGreaterThan(profileReadsBefore);

      await theHeldPaintCame(state, readsBefore);
      await expect(form).toBeVisible();

      // THE TYPING COMES AFTER THE DOWNGRADE - the body of the insert is the
      // body of a real item.
      await form.locator('input[name="document_type"]').fill('E2E UI4 POD Of The Downgrade');

      const wrote = aWriteCameTo(page, 'pod_checklist_items');

      await form.getByRole('button', { name: /^save$/i }).click();

      expect(await wrote, 'the stale form of the item sent a write').toBe(false);
      expect(insertCallsOf(state, 'pod_checklist_items')).toHaveLength(0);
      expect(patchCallsOf(state, 'pod_checklist_items')).toHaveLength(0);

      // THE CUSTOMER HAS NO ITEM OF THE DOWNGRADE.
      expect(
        state.podItems.filter((item) => item.document_type === 'E2E UI4 POD Of The Downgrade'),
      ).toEqual([]);
    } finally {
      release();
    }
  });
});

// ---------------------------------------------------------------------------
// PR #18 (UI-6) - THE SHOULD-FIXES OF DENNIS FOR THE FORMS OF UI-4b.
//
// 1) THE TYPING IN A FORM THAT IS OVER FILLS THE FORM THAT IS NEXT
//    The open token of UI-4b guards the SAVE of a form - and nothing else.
//    The input listener of a form of a contact (views/customer-detail.ts, line
//    180) and of a form of an item of the checklist (line 242) call
//    handleContactTyped and handlePodTyped (main.ts), and those write the
//    GLOBAL draft and the GLOBAL touched set without looking at the token of
//    the form they were called from.  When an opener (the Edit of another row)
//    moves the token on and its paint is HELD, the form that is over is still
//    on the screen: what is typed in it belongs to NO form, and the form that
//    is next must show the row of its own row - and send nothing at all.
//
// 2) THE CONTROLS OF A FORM OF UI-4b DO NOT WAIT FOR THE WRITE
//    The four saves of UI-4b (main.ts, lines 3443, 3577, 3729 and 3891)
//    disable the button of the form and NOTHING else, and they return in
//    SILENCE when the form is not the form of the token of now.  The saving
//    of UI-5 holds every control of the form that was submitted (main.ts,
//    line 4155) and tells the reader that nothing was saved (line 4122).
//
// EVERY RED TEST OF THIS BLOCK FAILS ON AN ASSERTION ABOUT THE DEFECT - and
// never on a locator and never on a timeout.
// ---------------------------------------------------------------------------

/** The stale full name of a contact - it belongs to NO row. */
const STALE_CONTACT_NAME = 'E2E UI6 SI3 STALE CONTACT';

/** The stale document type of an item of the checklist - it belongs to NO row. */
const STALE_DOCUMENT_TYPE = 'E2E UI6 SI4 STALE DOCUMENT';

test.describe('PR #18: the typing in a form that is over fills the form that is next', () => {
  test('SI-3: the EDIT form of a contact shows the name of the row and sends NOTHING after a typing in the CREATE form that is over', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    // THE FORM OF THE CREATE OF A CONTACT IS ON THE SCREEN.
    await page.getByRole('button', { name: /^add contact$/i }).click();

    const createForm = page.locator(FORM.contactCreate);

    await expect(createForm).toBeVisible();

    // THE READ OF THE CUSTOMERS IS HELD - the paint of the Edit may not land
    // before the typing of the form that is still on the screen.
    const release = holdTable(state, 'customers');

    try {
      const readsBefore = requestsToTheTable(state, 'customers', 'GET');

      // THE SECOND OPEN OF THE SAME PAGE - handleContactEdit moves the token
      // on and the paint of it is held: the DOM still shows the CREATE form.
      const row = page.locator(`tr[data-id="${CONTACT_UI4B_ONE.id}"]`);

      await row.getByRole('button', { name: /^edit$/i }).click();

      await theHeldPaintCame(state, readsBefore);

      // THE FORM THAT IS STILL ON THE SCREEN IS THE FORM OF THE OPEN THAT IS
      // OVER - the token moved on when the Edit was opened.
      await expect(createForm).toBeVisible();

      // THE TYPING IN THE FORM THAT IS OVER - it belongs to NO form at all.
      await createForm.locator('input[name="full_name"]').fill(STALE_CONTACT_NAME);
    } finally {
      release();
    }

    // THE PAINT OF THE EDIT CAME - the form of the edit of the contact is on
    // the screen now.
    const editForm = page.locator(contactEditForm(CONTACT_UI4B_ONE.id));

    await expect(editForm).toBeVisible();

    // THE FORM SHOWS THE ROW OF THE CONTACT.  RED today: the form shows the
    // typing of the form that is over.
    await expect
      .soft(
        editForm.locator('input[name="full_name"]'),
        'the form of the edit shows the typing of the form that is over',
      )
      .toHaveValue(CONTACT_UI4B_ONE.full_name ?? '');

    // THE BARRIER OF THE WRITE - a write that must never come.
    const wrote = aWriteCameTo(page, 'customer_contacts');

    await editForm.getByRole('button', { name: /^save$/i }).click();

    await wrote;

    const patches = patchCallsOf(state, 'customer_contacts');

    // NO PATCH OF THE CONTACT - the touched set of the form was not touched by
    // the typing of the form that is over.
    expect.soft(patches, 'the Save of the NEW form sent a PATCH of the contact').toHaveLength(0);
    expect.soft(
      patches.map((patch) => patch.body),
      'the Save of the NEW form sent the stale value',
    ).not.toContainEqual({ full_name: STALE_CONTACT_NAME });

    // THE ROW OF THE CONTACT IS THE ROW THAT IT WAS.
    expect.soft(
      state.contacts.find((contact) => contact.id === CONTACT_UI4B_ONE.id)?.full_name,
      'the row of the contact carries the stale value',
    ).toBe(CONTACT_UI4B_ONE.full_name);
  });

  test('SI-4: the EDIT form of an item of the checklist shows the type of the row and sends NOTHING after a typing in the CREATE form that is over', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    // THE FORM OF THE CREATE OF AN ITEM OF THE CHECKLIST IS ON THE SCREEN.
    await page.getByRole('button', { name: /^add document$/i }).click();

    const createForm = page.locator(FORM.podCreate);

    await expect(createForm).toBeVisible();

    // THE READ OF THE CUSTOMERS IS HELD - the paint of the Edit may not land
    // before the typing of the form that is still on the screen.
    const release = holdTable(state, 'customers');

    try {
      const readsBefore = requestsToTheTable(state, 'customers', 'GET');

      const row = page.locator(`tr[data-id="${POD_ITEM_UI4B_ONE.id}"]`);

      await row.getByRole('button', { name: /^edit$/i }).click();

      await theHeldPaintCame(state, readsBefore);

      await expect(createForm).toBeVisible();

      await createForm.locator('input[name="document_type"]').fill(STALE_DOCUMENT_TYPE);
    } finally {
      release();
    }

    const editForm = page.locator(podEditForm(POD_ITEM_UI4B_ONE.id));

    await expect(editForm).toBeVisible();

    // THE FORM SHOWS THE ROW OF THE ITEM.  RED today: the form shows the
    // typing of the form that is over.
    await expect
      .soft(
        editForm.locator('input[name="document_type"]'),
        'the form of the edit shows the typing of the form that is over',
      )
      .toHaveValue(POD_ITEM_UI4B_ONE.document_type ?? '');

    const wrote = aWriteCameTo(page, 'pod_checklist_items');

    await editForm.getByRole('button', { name: /^save$/i }).click();

    await wrote;

    const patches = patchCallsOf(state, 'pod_checklist_items');

    expect.soft(patches, 'the Save of the NEW form sent a PATCH of the item').toHaveLength(0);
    expect.soft(
      patches.map((patch) => patch.body),
      'the Save of the NEW form sent the stale value',
    ).not.toContainEqual({ document_type: STALE_DOCUMENT_TYPE });

    expect.soft(
      state.podItems.find((item) => item.id === POD_ITEM_UI4B_ONE.id)?.document_type,
      'the row of the item carries the stale value',
    ).toBe(POD_ITEM_UI4B_ONE.document_type);
  });

  test('SI-3c: the EDIT form of a contact shows the name of the row when NO read is held', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    // NO READ IS HELD - the paint of the Edit lands at once and the form of
    // the edit shows the row of the contact.  This is the CONTROL of SI-3: it
    // is GREEN today and it has to stay green.
    const row = page.locator(`tr[data-id="${CONTACT_UI4B_ONE.id}"]`);

    await row.getByRole('button', { name: /^edit$/i }).click();

    const editForm = page.locator(contactEditForm(CONTACT_UI4B_ONE.id));

    await expect(editForm).toBeVisible();

    await expect(editForm.locator('input[name="full_name"]')).toHaveValue(
      CONTACT_UI4B_ONE.full_name ?? '',
    );

    // AND THE SAVE OF A FORM THAT CHANGED NOTHING SENDS NOTHING.
    await editForm.getByRole('button', { name: /^save$/i }).click();

    await page.waitForTimeout(500);

    expect(patchCallsOf(state, 'customer_contacts')).toHaveLength(0);
    expect(state.contacts.find((contact) => contact.id === CONTACT_UI4B_ONE.id)?.full_name).toBe(
      CONTACT_UI4B_ONE.full_name,
    );
  });
});

test.describe('PR #18: the form of UI-4b that is over says that NOTHING was saved', () => {
  test('4b-F8a: the stale EDIT form of a customer says that NOTHING was saved', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const form = page.locator(FORM.customerEdit);

    await expect(form).toBeVisible();

    await form.locator('input[name="name"]').fill('E2E UI6 Customer Of The Silent Save');

    // THE READ OF THE CUSTOMERS IS HELD - the paint of the Add contact may
    // not land before the save of the form that is still on the screen.
    const release = holdTable(state, 'customers');

    try {
      const readsBefore = requestsToTheTable(state, 'customers', 'GET');

      // THE SECOND OPEN - the token of the open forms moves on and the paint
      // of it is held: the form of the screen is a form that is over.
      await page.getByRole('button', { name: /^add contact$/i }).click();

      await theHeldPaintCame(state, readsBefore);
      await expect(form).toBeVisible();

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'customers');

      await form.getByRole('button', { name: /^save$/i }).click();

      expect(await wrote, 'the stale form of the customer sent a write').toBe(false);
      expect(patchCallsOf(state, 'customers')).toHaveLength(0);
      expect(insertCallsOf(state, 'customers')).toHaveLength(0);

      // THE ROW OF THE FAKE IS THE ROW THAT IT WAS.
      expect(
        state.customers.find((customer) => customer.id === CUSTOMER_UI4B_ONE.id)?.name,
      ).toBe(CUSTOMER_UI4B_ONE.name);

      // AND THE READER IS TOLD THAT NOTHING WAS SAVED.  RED today: the save
      // of the stale form is a no-op and the form says nothing at all.
      //
      // THE PAINT - the fix of the defect paints the form with the message,
      // and the paint of a stale save that says nothing paints nothing at
      // all: the words are read AFTER the paint had its chance.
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

  test('4b-F8b: the stale CREATE form of a contact says that NOTHING was saved', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^add contact$/i }).click();

    const form = page.locator(FORM.contactCreate);

    await expect(form).toBeVisible();

    await form.locator('input[name="full_name"]').fill('E2E UI6 Contact Of The Silent Save');

    const release = holdTable(state, 'customers');

    try {
      const readsBefore = requestsToTheTable(state, 'customers', 'GET');

      const row = page.locator(`tr[data-id="${CONTACT_UI4B_ONE.id}"]`);

      await row.getByRole('button', { name: /^edit$/i }).click();

      await theHeldPaintCame(state, readsBefore);
      await expect(form).toBeVisible();

      const wrote = aWriteCameTo(page, 'customer_contacts');

      await form.getByRole('button', { name: /^save$/i }).click();

      expect(await wrote, 'the stale form of the contact sent a write').toBe(false);
      expect(insertCallsOf(state, 'customer_contacts')).toHaveLength(0);
      expect(patchCallsOf(state, 'customer_contacts')).toHaveLength(0);

      // AND THE READER IS TOLD THAT NOTHING WAS SAVED.  RED today.
      //
      // THE PAINT - the fix of the defect paints the form with the message,
      // and the paint of a stale save that says nothing paints nothing at
      // all: the words are read AFTER the paint had its chance.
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

  test('4b-F8c: the stale CREATE form of an item of the checklist says that NOTHING was saved', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = page.locator(FORM.podCreate);

    await expect(form).toBeVisible();

    await form.locator('input[name="document_type"]').fill('E2E UI6 POD Of The Silent Save');

    const release = holdTable(state, 'customers');

    try {
      const readsBefore = requestsToTheTable(state, 'customers', 'GET');

      const row = page.locator(`tr[data-id="${POD_ITEM_UI4B_ONE.id}"]`);

      await row.getByRole('button', { name: /^edit$/i }).click();

      await theHeldPaintCame(state, readsBefore);
      await expect(form).toBeVisible();

      const wrote = aWriteCameTo(page, 'pod_checklist_items');

      await form.getByRole('button', { name: /^save$/i }).click();

      expect(await wrote, 'the stale form of the item sent a write').toBe(false);
      expect(insertCallsOf(state, 'pod_checklist_items')).toHaveLength(0);
      expect(patchCallsOf(state, 'pod_checklist_items')).toHaveLength(0);

      // AND THE READER IS TOLD THAT NOTHING WAS SAVED.  RED today.
      //
      // THE PAINT - the fix of the defect paints the form with the message,
      // and the paint of a stale save that says nothing paints nothing at
      // all: the words are read AFTER the paint had its chance.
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

test.describe('PR #18: the controls of a form of UI-4b wait for the write', () => {
  test('4b-F10a: the EDIT of a customer - the reader is not left without a word', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^edit$/i }).first().click();

    const form = page.locator(FORM.customerEdit);
    const input = form.locator('input[name="name"]');

    await expect(form).toBeVisible();

    await input.fill('E2E UI6 Customer Typed In Flight');

    // THE WRITE IS HELD - the answer of the server is not there yet.
    const release = holdWrites(state);

    try {
      await form.getByRole('button', { name: /^save$/i }).click();

      // THE BARRIER OF THE WRITE - the request is in the log of the fake.
      await expect.poll(() => patchCallsOf(state, 'customers').length).toBe(1);

      // THE INPUTS OF THE FORM THAT WAS SUBMITTED ARE DISABLED - RED today:
      // the input is enabled and the typing is lost without a word.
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

    expect(patchCallsOf(state, 'customers')).toHaveLength(1);
  });

  test('4b-F10b: the CREATE of a contact - the reader is not left without a word', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^add contact$/i }).click();

    const form = page.locator(FORM.contactCreate);
    const input = form.locator('input[name="full_name"]');

    await expect(form).toBeVisible();

    await input.fill('E2E UI6 Contact Typed In Flight');

    const release = holdWrites(state);

    try {
      await form.getByRole('button', { name: /^save$/i }).click();

      await expect.poll(() => insertCallsOf(state, 'customer_contacts').length).toBe(1);

      // RED today: the input is enabled and the typing is lost without a word.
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

    expect(insertCallsOf(state, 'customer_contacts')).toHaveLength(1);
  });

  test('4b-F10c: the EDIT of a contact - the reader is not left without a word', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    const row = page.locator(`tr[data-id="${CONTACT_UI4B_ONE.id}"]`);

    await row.getByRole('button', { name: /^edit$/i }).click();

    const form = page.locator(contactEditForm(CONTACT_UI4B_ONE.id));
    const input = form.locator('input[name="full_name"]');

    await expect(form).toBeVisible();

    await input.fill('E2E UI6 Contact Typed In Flight');

    const release = holdWrites(state);

    try {
      await form.getByRole('button', { name: /^save$/i }).click();

      await expect.poll(() => patchCallsOf(state, 'customer_contacts').length).toBe(1);

      // RED today: the input is enabled and the typing is lost without a word.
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

    expect(patchCallsOf(state, 'customer_contacts')).toHaveLength(1);
  });

  test('4b-F10d: the CREATE of an item of the checklist - the reader is not left without a word', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    await page.getByRole('button', { name: /^add document$/i }).click();

    const form = page.locator(FORM.podCreate);
    const input = form.locator('input[name="document_type"]');

    await expect(form).toBeVisible();

    await input.fill('E2E UI6 POD Typed In Flight');

    const release = holdWrites(state);

    try {
      await form.getByRole('button', { name: /^save$/i }).click();

      await expect.poll(() => insertCallsOf(state, 'pod_checklist_items').length).toBe(1);

      // RED today: the input is enabled and the typing is lost without a word.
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

    expect(insertCallsOf(state, 'pod_checklist_items')).toHaveLength(1);
  });

  test('4b-F10e: the EDIT of an item of the checklist - the reader is not left without a word', async ({
    context,
    page,
  }) => {
    const state = withUi4bRows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await openCustomer(page, CUSTOMER_UI4B_ONE);

    const row = page.locator(`tr[data-id="${POD_ITEM_UI4B_ONE.id}"]`);

    await row.getByRole('button', { name: /^edit$/i }).click();

    const form = page.locator(podEditForm(POD_ITEM_UI4B_ONE.id));
    const input = form.locator('input[name="document_type"]');

    await expect(form).toBeVisible();

    await input.fill('E2E UI6 POD Typed In Flight');

    const release = holdWrites(state);

    try {
      await form.getByRole('button', { name: /^save$/i }).click();

      await expect.poll(() => patchCallsOf(state, 'pod_checklist_items').length).toBe(1);

      // RED today: the input is enabled and the typing is lost without a word.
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

    expect(patchCallsOf(state, 'pod_checklist_items')).toHaveLength(1);
  });
});
