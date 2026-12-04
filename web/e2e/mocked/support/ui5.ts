import { expect, type Page } from '@playwright/test';

import {
  type MockDriver,
  type MockState,
  type MockTransporter,
  type MockVehicle,
} from './supabase-mock';

// ---------------------------------------------------------------------------
// THE HELPERS OF THE SPECS OF UI-5.
//
// THE CONTRACT OF THE INTERFACE
//
//   the list of the transporters is /transporters and the detail of a
//   transporter is /transporters/<uuid>;
//
//   the list of the GIT of the next thirty days is /transporters/git-expiry and
//   ONLY operations may read it - the office roles that follow the address are
//   sent to /transporters and they read NO list of the GIT;
//
//   the nav of the office screens carries the links 'Loads', 'Customers' and
//   'Transporters' for the four office roles;
//
//   the buttons are 'Create transporter', 'Add truck', 'Add driver', 'Edit',
//   'Save', 'Cancel' and 'Open';
//
//   the forms carry data-form = transporter-create | transporter-edit |
//   truck-create | truck-edit:<id> | driver-create | driver-edit:<id>;
//
//   the fields of the forms carry the names of the columns of the database:
//     the transporter: name, sage_code, sage_name, registration_number,
//                     vat_number and address
//     the truck:       registration, git_policy_number, git_insurer,
//                     git_expiry and git_contingent_expiry
//     the driver:      full_name, licence_number, licence_expiry and phone
//
// THE FIXTURES
//   The rows of the tests of UI-5 are their own rows - they are added to the
//   state of the fake by the test that needs them, so that the rows of the
//   tests of UI-2a and of UI-4b stay exactly as they are.
//
//   EVERY FIXTURE IS A ROW THAT PROVES AN ORDER
//     The two transporters of the tests carry the SAME name and their ids do
//     not follow their sage codes: the order of the list is the name and then
//     the id, and never the sage code.
//
// NOTHING IS A REAL COMPANY
//   Every name, every code and every address of these fixtures belongs to the
//   domain example.test and to no one at all.
// ---------------------------------------------------------------------------

/** The dash of a value that is not there - the dash of src/format.ts. */
export const DASH = '-';

/** The name of every form of UI-5. */
export const FORM = {
  transporterCreate: 'form[data-form="transporter-create"]',
  transporterEdit: 'form[data-form="transporter-edit"]',
  truckCreate: 'form[data-form="truck-create"]',
  driverCreate: 'form[data-form="driver-create"]',
} as const;

/** The form of the edit of ONE truck. */
export function truckEditForm(id: string): string {
  return `form[data-form="truck-edit:${id}"]`;
}

/** The form of the edit of ONE driver. */
export function driverEditForm(id: string): string {
  return `form[data-form="driver-edit:${id}"]`;
}

/**
 * The transporter of the tests - it carries every column of the transporter.
 *
 * THE METADATA OF THE WORKFLOW IS READ ONLY
 *   The status, the approver, the moment of the approval, the payment
 *   schedule and the confirmation of it belong to UI-7: they are on the screen
 *   and they are never written.
 */
export const TRANSPORTER_UI5_ONE: MockTransporter = {
  id: '77777777-7777-4777-8777-000000000011',
  name: 'E2E UI5 Transporter Alpha',
  sage_code: 'E2EUI5A',
  sage_name: 'E2E UI5 Transporter Alpha',
  registration_number: 'E2E UI5 REG A',
  vat_number: 'E2E UI5 VAT A',
  address: 'E2E UI5 Address A',
  status: 'approved',
  approved_by: 'e2e0000-0000-4000-8000-000000000001',
  approved_at: '2026-12-03T07:00:00.000Z',
  payment_schedule: 'E2E UI5 Schedule',
  payment_schedule_confirmed_by: 'e2e0000-0000-4000-8000-000000000002',
  payment_schedule_confirmed_at: '2026-12-03T07:00:00.000Z',
  created_by: 'e2e0000-0000-4000-8000-000000000001',
  created_at: '2026-12-03T07:00:00.000Z',
};

/** The second transporter of the tests - the same name and a lower id. */
export const TRANSPORTER_UI5_TWO: MockTransporter = {
  id: '77777777-7777-4777-8777-000000000010',
  name: 'E2E UI5 Transporter Alpha',
  sage_code: 'E2EUI5B',
  sage_name: 'E2E UI5 Transporter Alpha',
  registration_number: 'E2E UI5 REG B',
  vat_number: 'E2E UI5 VAT B',
  address: 'E2E UI5 Address B',
  status: 'draft',
  approved_by: null,
  approved_at: null,
  payment_schedule: null,
  payment_schedule_confirmed_by: null,
  payment_schedule_confirmed_at: null,
  created_by: 'e2e0000-0000-4000-8000-000000000001',
  created_at: '2026-12-03T07:00:00.000Z',
};

/**
 * The truck of the tests - it carries the GIT of its policy.
 *
 * THE COVER IS THE TEXT OF THE DATABASE
 *   The cover is read as text (`git_cover_limit_zar::text`) and it is never
 *   an input: it is not a field of the form of the truck.
 */
export const TRUCK_UI5_ONE: MockVehicle = {
  id: '88888888-8888-4888-8888-000000000011',
  transporter_id: TRANSPORTER_UI5_ONE.id,
  registration: 'E2E UI5 TRUCK 01',
  git_policy_number: 'E2E-GIT-UI5-001',
  git_insurer: 'E2E UI5 Insurer',
  git_cover_limit_zar: '500000.00',
  git_expiry: '2026-12-10',
  git_contingent_expiry: '2027-01-09',
  driver_licence_expiry: '2027-06-01',
  created_by: 'e2e0000-0000-4000-8000-000000000001',
  created_at: '2026-12-03T07:00:00.000Z',
};

/** The second truck of the tests - the same transporter. */
export const TRUCK_UI5_TWO: MockVehicle = {
  id: '88888888-8888-4888-8888-000000000010',
  transporter_id: TRANSPORTER_UI5_ONE.id,
  registration: 'E2E UI5 TRUCK 02',
  git_policy_number: 'E2E-GIT-UI5-002',
  git_insurer: 'E2E UI5 Insurer Two',
  git_cover_limit_zar: '250000.00',
  git_expiry: '2026-12-11',
  git_contingent_expiry: '2027-01-10',
  created_by: 'e2e0000-0000-4000-8000-000000000001',
  created_at: '2026-12-03T07:00:00.000Z',
};

/** The truck of the OTHER transporter - it is never in the list of the first. */
export const TRUCK_UI5_THREE: MockVehicle = {
  id: '88888888-8888-4888-8888-000000000012',
  transporter_id: TRANSPORTER_UI5_TWO.id,
  registration: 'E2E UI5 TRUCK 03',
  git_policy_number: 'E2E-GIT-UI5-003',
  git_insurer: 'E2E UI5 Insurer Three',
  git_cover_limit_zar: '100000.00',
  git_expiry: '2026-12-12',
  git_contingent_expiry: '2027-01-11',
  created_by: 'e2e0000-0000-4000-8000-000000000001',
  created_at: '2026-12-03T07:00:00.000Z',
};

/** The driver of the tests - with the expiry of his licence. */
export const DRIVER_UI5_ONE: MockDriver = {
  id: '99999999-9999-4999-8999-000000000011',
  transporter_id: TRANSPORTER_UI5_ONE.id,
  full_name: 'E2E UI5 Driver Alpha',
  licence_number: 'E2E-LIC-UI5-001',
  licence_expiry: '2027-06-01',
  phone: '0800000005',
  created_by: 'e2e0000-0000-4000-8000-000000000001',
  created_at: '2026-12-03T07:00:00.000Z',
};

/** The second driver of the tests - the same full name and a lower id. */
export const DRIVER_UI5_TWO: MockDriver = {
  id: '99999999-9999-4999-8999-000000000010',
  transporter_id: TRANSPORTER_UI5_ONE.id,
  full_name: 'E2E UI5 Driver Alpha',
  licence_number: 'E2E-LIC-UI5-002',
  licence_expiry: null,
  phone: null,
  created_by: 'e2e0000-0000-4000-8000-000000000001',
  created_at: '2026-12-03T07:00:00.000Z',
};

/** The driver of the OTHER transporter - he is never in the list of the first. */
export const DRIVER_UI5_THREE: MockDriver = {
  id: '99999999-9999-4999-8999-000000000012',
  transporter_id: TRANSPORTER_UI5_TWO.id,
  full_name: 'E2E UI5 Driver Bravo',
  licence_number: 'E2E-LIC-UI5-003',
  licence_expiry: '2027-08-01',
  phone: '0800000006',
  created_by: 'e2e0000-0000-4000-8000-000000000001',
  created_at: '2026-12-03T07:00:00.000Z',
};

/**
 * Puts the rows of the tests of UI-5 into the state of the fake.
 *
 * @param state the state of the fake
 * @returns the state
 */
export function withUi5Rows(state: MockState): MockState {
  state.transporters = [
    ...state.transporters,
    { ...TRANSPORTER_UI5_ONE },
    { ...TRANSPORTER_UI5_TWO },
  ];
  state.vehicles = [
    ...state.vehicles,
    { ...TRUCK_UI5_ONE },
    { ...TRUCK_UI5_TWO },
    { ...TRUCK_UI5_THREE },
  ];
  state.drivers = [
    ...state.drivers,
    { ...DRIVER_UI5_ONE },
    { ...DRIVER_UI5_TWO },
    { ...DRIVER_UI5_THREE },
  ];

  return state;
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
 * The text of the rows of the screen - in the order of the rows.
 *
 * @param page the page of the browser
 * @returns the text of every row
 */
export async function theRows(page: Page): Promise<string[]> {
  return page.getByRole('row').allTextContents();
}

/**
 * Walks to the list of the transporters when the reader stands on another screen.
 *
 * @param page   the page of the browser
 * @param wanted the Sage code of the transporter of the list
 */
async function goToTheListOfTheTransporters(page: Page, wanted: string): Promise<void> {
  if (new URL(page.url()).pathname !== '/transporters') {
    await page.getByRole('link', { name: 'Transporters' }).click();

    await expect(page).toHaveURL(/\/transporters$/);
  }

  await expect(page.getByRole('row').filter({ hasText: wanted })).toHaveCount(1);
}

/**
 * Opens a transporter of the fake from the list of the transporters.
 *
 * @param page        the page of the browser
 * @param transporter the transporter of the fake - its sage code tells the rows
 *                    of the list apart
 */
export async function openTransporter(
  page: Page,
  transporter: { sage_code?: string | null },
): Promise<void> {
  const wanted = transporter.sage_code ?? '';

  if (wanted === '') throw new Error('the transporter of the tests has no sage code');

  await goToTheListOfTheTransporters(page, wanted);

  await page
    .getByRole('row')
    .filter({ hasText: wanted })
    .getByRole('button', { name: /^open$/i })
    .click();

  await expect(page).toHaveURL(/\/transporters\/[0-9a-f-]{36}$/i);
}
