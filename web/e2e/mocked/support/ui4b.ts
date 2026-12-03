import { expect, type Page } from '@playwright/test';

import {
  USER_EMAIL,
  USER_PASSWORD,
  type MockContact,
  type MockCustomer,
  type MockPodItem,
  type MockState,
} from './supabase-mock';

// ---------------------------------------------------------------------------
// THE HELPERS OF THE SPECS OF UI-4b.
//
// THE CONTRACT OF THE INTERFACE
//
//   the list of the customers is /customers and the detail of a customer is
//   /customers/<uuid>;
//
//   the nav of the office screens carries the links 'Loads' and 'Customers';
//
//   THE HELPER THAT OPENS A CUSTOMER WALKS TO THE LIST FIRST
//     The reader may stand on any screen of the office: the helper walks to
//     the list of the customers through the nav before it opens a customer;
//
//   the buttons are 'Create customer', 'Edit', 'Add contact', 'Add document',
//   'Save', 'Cancel' and 'Open';
//
//   the forms carry data-form = customer-create | customer-edit |
//   contact-create | contact-edit:<id> | pod-create | pod-edit:<id>;
//
//   the fields of the forms carry the names of the columns of the database:
//     the customer: name, sage_code, sage_name, registration_number,
//                   vat_number and address
//     the contact:  full_name, email, phone, job_title and is_primary
//     the item:     document_type, mandatory and display_order
//
// THE FIXTURES
//   The rows of the tests of UI-4b are their own rows - they are added to the
//   state of the fake by the test that needs them, so that the rows of the
//   tests of UI-3 stay exactly as they are.
//
//   EVERY FIXTURE IS A ROW THAT PROVES AN ORDER
//     The customers of the tests carry the SAME name and their ids do not
//     follow their sage codes: the order of the list is the name and then the
//     id, and never the sage code.
//     The contacts of the tests carry the primary one with the name that
//     sorts LAST, and two of them carry the same full name with ids that do
//     not follow their job titles: the order of the list is the primary one
//     first, then the full name and then the id.
//     The items of the checklist carry two rows with the same display order
//     and ids that do not follow their document types: the order of the list
//     is the display order and then the id.
//
// NOTHING IS A REAL COMPANY
//   Every name, every code and every address of these fixtures belongs to the
//   domain example.test and to no one at all.
// ---------------------------------------------------------------------------

/** The dash of a value that is not there - the dash of src/format.ts. */
export const DASH = '-';

/** The name of every form of UI-4b. */
export const FORM = {
  customerCreate: 'form[data-form="customer-create"]',
  customerEdit: 'form[data-form="customer-edit"]',
  contactCreate: 'form[data-form="contact-create"]',
  podCreate: 'form[data-form="pod-create"]',
} as const;

/** The form of the edit of ONE contact. */
export function contactEditForm(id: string): string {
  return `form[data-form="contact-edit:${id}"]`;
}

/** The form of the edit of ONE item of the checklist. */
export function podEditForm(id: string): string {
  return `form[data-form="pod-edit:${id}"]`;
}

/**
 * The customer of the tests - it carries every column of the customer.
 *
 * ITS NAME IS THE NAME OF THE SECOND ONE
 *   The two customers of the tests carry the same name and their sage codes
 *   do NOT follow their ids: the list shows them in the order of their ids
 *   and never in the order of their sage codes.
 */
export const CUSTOMER_UI4B_ONE: MockCustomer = {
  id: '44444444-4444-4444-8444-000000000012',
  name: 'E2E UI4 Customer Alpha',
  sage_code: 'E2EUI4A',
  sage_name: 'E2E UI4 Customer Alpha',
  registration_number: 'E2E UI4 REG A',
  vat_number: 'E2E UI4 VAT A',
  address: 'E2E UI4 Address A',
  created_by: 'e2e0000-0000-4000-8000-000000000001',
  created_at: '2026-12-03T07:00:00.000Z',
};

/** The second customer of the tests - the same name and a lower id. */
export const CUSTOMER_UI4B_TWO: MockCustomer = {
  id: '44444444-4444-4444-8444-000000000010',
  name: 'E2E UI4 Customer Alpha',
  sage_code: 'E2EUI4B',
  sage_name: 'E2E UI4 Customer Alpha',
  registration_number: 'E2E UI4 REG B',
  vat_number: 'E2E UI4 VAT B',
  address: 'E2E UI4 Address B',
  created_by: 'e2e0000-0000-4000-8000-000000000001',
  created_at: '2026-12-03T07:00:00.000Z',
};

/** The third customer of the tests - a name that sorts after the other two. */
export const CUSTOMER_UI4B_THREE: MockCustomer = {
  id: '44444444-4444-4444-8444-000000000011',
  name: 'E2E UI4 Customer Beta',
  sage_code: 'E2EUI4C',
  sage_name: 'E2E UI4 Customer Beta',
  registration_number: 'E2E UI4 REG C',
  vat_number: 'E2E UI4 VAT C',
  address: 'E2E UI4 Address C',
  created_by: 'e2e0000-0000-4000-8000-000000000001',
  created_at: '2026-12-03T07:00:00.000Z',
};

/**
 * The first contact of the tests - the primary one is NOT it.
 *
 * ITS EMAIL AND ITS PHONE ARE EMPTY
 *   The empty optional values of a row are a dash on the screen - and never
 *   an empty cell.
 */
export const CONTACT_UI4B_ONE: MockContact = {
  id: '55555555-5555-4555-8555-000000000012',
  customer_id: CUSTOMER_UI4B_ONE.id,
  full_name: 'E2E UI4 Contact Alpha',
  email: null,
  phone: null,
  job_title: 'E2E UI4 J1',
  is_primary: false,
  created_by: 'e2e0000-0000-4000-8000-000000000001',
  created_at: '2026-12-03T07:00:00.000Z',
};

/** The second contact of the tests - it is the primary one. */
export const CONTACT_UI4B_TWO: MockContact = {
  id: '55555555-5555-4555-8555-000000000013',
  customer_id: CUSTOMER_UI4B_ONE.id,
  full_name: 'E2E UI4 Contact Zulu',
  email: 'zulu@example.test',
  phone: '0800000002',
  job_title: 'E2E UI4 J2',
  is_primary: true,
  created_by: 'e2e0000-0000-4000-8000-000000000001',
  created_at: '2026-12-03T07:00:00.000Z',
};

/** The third contact of the tests - the same full name and a lower id. */
export const CONTACT_UI4B_THREE: MockContact = {
  id: '55555555-5555-4555-8555-000000000010',
  customer_id: CUSTOMER_UI4B_ONE.id,
  full_name: 'E2E UI4 Contact Alpha',
  email: 'alpha-three@example.test',
  phone: '0800000003',
  job_title: 'E2E UI4 J3',
  is_primary: false,
  created_by: 'e2e0000-0000-4000-8000-000000000001',
  created_at: '2026-12-03T07:00:00.000Z',
};

/** The first item of the checklist of the tests - it is the last one. */
export const POD_ITEM_UI4B_ONE: MockPodItem = {
  id: '66666666-6666-4666-8666-000000000012',
  customer_id: CUSTOMER_UI4B_ONE.id,
  document_type: 'E2E UI4 POD Alpha',
  mandatory: true,
  display_order: 1,
  created_by: 'e2e0000-0000-4000-8000-000000000001',
  created_at: '2026-12-03T07:00:00.000Z',
};

/** The second item of the checklist of the tests - the same order, a lower id. */
export const POD_ITEM_UI4B_TWO: MockPodItem = {
  id: '66666666-6666-4666-8666-000000000011',
  customer_id: CUSTOMER_UI4B_ONE.id,
  document_type: 'E2E UI4 POD Zulu',
  mandatory: false,
  display_order: 0,
  created_by: 'e2e0000-0000-4000-8000-000000000001',
  created_at: '2026-12-03T07:00:00.000Z',
};

/** The third item of the checklist of the tests - the same order, the lowest id. */
export const POD_ITEM_UI4B_THREE: MockPodItem = {
  id: '66666666-6666-4666-8666-000000000010',
  customer_id: CUSTOMER_UI4B_ONE.id,
  document_type: 'E2E UI4 POD Bravo',
  mandatory: true,
  display_order: 0,
  created_by: 'e2e0000-0000-4000-8000-000000000001',
  created_at: '2026-12-03T07:00:00.000Z',
};

/**
 * Puts the rows of the tests of UI-4b into the state of the fake.
 *
 * @param state the state of the fake
 * @returns the state
 */
export function withUi4bRows(state: MockState): MockState {
  state.customers = [
    ...state.customers,
    { ...CUSTOMER_UI4B_ONE },
    { ...CUSTOMER_UI4B_TWO },
    { ...CUSTOMER_UI4B_THREE },
  ];
  state.contacts = [
    ...state.contacts,
    { ...CONTACT_UI4B_ONE },
    { ...CONTACT_UI4B_TWO },
    { ...CONTACT_UI4B_THREE },
  ];
  state.podItems = [
    ...state.podItems,
    { ...POD_ITEM_UI4B_ONE },
    { ...POD_ITEM_UI4B_TWO },
    { ...POD_ITEM_UI4B_THREE },
  ];

  return state;
}

/**
 * Signs in with the fake user of the fake project.
 *
 *   The landing of the reader is NOT the thing of this helper: the screen
 *   where a role lands is the thing of the test.
 *
 * @param page the page of the browser
 */
export async function signIn(page: Page): Promise<void> {
  await page.goto('/login');
  await page.locator('input[name="email"]').fill(USER_EMAIL);
  await page.locator('input[name="password"]').fill(USER_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page).toHaveURL(/\/(loads|customers|no-access)/);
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

/**
 * The markers that the rows of the list carry, in the order of the rows.
 *
 * @param page    the page of the browser
 * @param pattern the pattern of the marker of a row
 * @returns the markers, in the order of the rows
 */
export async function theMarkersOfTheRows(
  page: Page,
  pattern: RegExp,
): Promise<string[]> {
  const rows = await page.getByRole('row').allTextContents();
  const markers: string[] = [];

  for (const row of rows) {
    const found = pattern.exec(row);

    if (found) markers.push(found[0]);
  }

  return markers;
}

/**
 * Walks to the list of the customers when the reader stands on another screen.
 *
 *   THE LIST IS /customers AND THE DETAIL IS /customers/<uuid>
 *     The helper opens a customer FROM THE LIST of the customers, so it walks
 *     to the list first when the reader is somewhere else - the nav of the
 *     office screens carries the link 'Customers'.
 *
 *   THE LIST IS PAINTED BEFORE THE ROW IS CLICKED
 *     The address of the browser changes before the rows are on the screen:
 *     the helper waits for the row of the customer, so that the row it clicks
 *     is the row of the paint that is on the screen.
 *
 * @param page   the page of the browser
 * @param wanted the Sage code of the customer of the list
 */
async function goToTheListOfTheCustomers(page: Page, wanted: string): Promise<void> {
  if (new URL(page.url()).pathname !== '/customers') {
    await page.getByRole('link', { name: 'Customers' }).click();

    await expect(page).toHaveURL(/\/customers$/);
  }

  await expect(page.getByRole('row').filter({ hasText: wanted })).toHaveCount(1);
}

/**
 * Opens a customer of the fake from the list of the customers.
 *
 * @param page    the page of the browser
 * @param customer the customer of the fake - its sage code tells the rows of
 *                 the list apart
 */
export async function openCustomer(
  page: Page,
  customer: { sage_code?: string | null },
): Promise<void> {
  const wanted = customer.sage_code ?? '';

  if (wanted === '') throw new Error('the customer of the tests has no sage code');

  await goToTheListOfTheCustomers(page, wanted);

  await page
    .getByRole('row')
    .filter({ hasText: wanted })
    .getByRole('button', { name: /^open$/i })
    .click();

  await expect(page).toHaveURL(/\/customers\/[0-9a-f-]{36}$/i);
}
