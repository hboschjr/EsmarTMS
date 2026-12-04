import { expect, type Page } from '@playwright/test';

import {
  DRIVER_ONE,
  TRANSPORTER_ONE,
  USER_EMAIL,
  USER_PASSWORD,
  type MockLeg,
  type MockLoad,
  type MockOverride,
  type MockState,
  type MockVehicle,
} from './supabase-mock';

// ---------------------------------------------------------------------------
// THE HELPERS OF THE SPECS OF UI-3.
//
// THE CONTRACT OF THE INTERFACE - the same contract as the mocked tests of
// UI-2 (see e2e/mocked/support/ui2a.ts):
//
//   the button that grants says "Grant GIT override" and its form is
//   form[data-form="git-override"];
//
//   the button that edits a closed row says "Edit with reason" and its forms
//   are form[data-form="load-locked-edit"] and
//   form[data-form="leg-locked-edit"];
//
//   every form is sent with the button that says "Save";
//
//   the fields of the forms carry the names of the columns of the database:
//     the grant:    leg_id, reason, granted_vehicle_id, granted_value_zar
//                   and granted_delivery_date
//     the edit:     edit_reason and the fields that the row carries
//
// THE FIXTURES
//   The rows of the tests of UI-3 are their own rows - they are added to the
//   state of the fake by the test that needs them, so that the rows of the
//   tests of UI-2 stay exactly as they are.
//
//   LOAD_UI3         an ACTIVE ML with TWO legs and a value that the cover of
//                    the trucks does not carry - the refusal of the GIT is
//                    'GIT: load value exceeds cover' and the grant of ONE leg
//                    does not carry the other
//   LOAD_UI3_CLOSED  a CLOSED load with a closed leg - the row that
//                    management may edit with a reason
//   LOAD_UI3_CLOSED_B a SECOND CLOSED load - the other side of the route: a
//                    form that is open on the first one may not walk to it
//
// THE HELPERS OF THE SPECS
//   The card of the load and its notes, the way a load of the fake is opened
//   from the list of the loads and the refusal of the GIT live here and not
//   in a spec: the specs of the rounds of UI-3 need the very same helpers,
//   and a helper that is written twice is a helper that one day answers
//   something else.
// ---------------------------------------------------------------------------

/**
 * The refusal of the GIT - the bytes of the database.
 */
export const GIT_COVER = 'GIT: load value exceeds cover';

/** The name of every form of UI-3. */
export const FORM = {
  override: 'form[data-form="git-override"]',
  lockedLoad: 'form[data-form="load-locked-edit"]',
  lockedLeg: 'form[data-form="leg-locked-edit"]',
} as const;

/**
 * The load of the tests - an active ML with two legs.
 *
 * THE ID CARRIES LETTERS
 *   The uuid of Postgres compares the ids without the case of their letters,
 *   and the case of the letters of an id is a thing that only an id with
 *   letters in it may show: the id of this load ends with an 'a', so the
 *   deep link of it may carry it in upper case - like a link that a reader
 *   copied from somewhere else and that a machine wrote with the letters of
 *   its own.
 */
export const LOAD_UI3: MockLoad = {
  id: '11111111-1111-4111-8111-0000000000a6',
  loadcon: 'E2E-MOCK-0016',
  kind: 'ML',
  status: 'active',
  notes: 'E2E ui3 over-cover load',
  load_value_zar: '750000.00',
  customer_reference: 'E2E-REF-016',
  customer_request_details: 'E2E ui3 request details',
  commercial_requirements: 'E2E ui3 commercial requirements',
  depot: 'E2E ui3 depot',
  controller: 'E2E ui3 controller',
  loadcon_sent_to_transporter_at: null,
  loadcon_sent_to_customer_at: null,
};

/** The load of the tests of the edit of a closed row - it is delivered. */
export const LOAD_UI3_CLOSED: MockLoad = {
  id: '11111111-1111-4111-8111-000000000017',
  loadcon: 'E2E-MOCK-0017',
  kind: 'LC',
  status: 'delivered',
  notes: 'E2E ui3 closed load',
  load_value_zar: '50000.00',
  customer_reference: 'E2E-REF-017',
  customer_request_details: 'E2E ui3 closed request details',
  commercial_requirements: 'E2E ui3 closed commercial requirements',
  depot: 'E2E ui3 closed depot',
  controller: 'E2E ui3 closed controller',
  loadcon_sent_to_transporter_at: '2026-12-02T08:00:00.000Z',
  loadcon_sent_to_customer_at: '2026-12-02T09:00:00.000Z',
};

/** The first leg of the ML of the tests. */
export const LEG_UI3_ONE: MockLeg = {
  id: '22222222-2222-4222-8222-000000000026',
  load_id: LOAD_UI3.id,
  seq: 1,
  status: 'active',
  delivery_date: '2030-01-01',
  vehicle_id: '33333333-3333-4333-8333-000000000036',
  transporter_id: TRANSPORTER_ONE.id,
  loading_address: 'E2E ui3 loading address one',
  offloading_address: 'E2E ui3 offloading address one',
  driver_id: DRIVER_ONE.id,
};

/** The second leg of the ML of the tests. */
export const LEG_UI3_TWO: MockLeg = {
  id: '22222222-2222-4222-8222-000000000027',
  load_id: LOAD_UI3.id,
  seq: 2,
  status: 'active',
  delivery_date: '2030-01-02',
  vehicle_id: '33333333-3333-4333-8333-000000000037',
  transporter_id: TRANSPORTER_ONE.id,
  loading_address: 'E2E ui3 loading address two',
  offloading_address: 'E2E ui3 offloading address two',
  driver_id: DRIVER_ONE.id,
};

/** The closed leg of the closed load of the tests. */
export const LEG_UI3_CLOSED: MockLeg = {
  id: '22222222-2222-4222-8222-000000000028',
  load_id: LOAD_UI3_CLOSED.id,
  seq: 1,
  status: 'delivered',
  delivery_date: '2030-01-01',
  vehicle_id: '33333333-3333-4333-8333-000000000036',
  transporter_id: TRANSPORTER_ONE.id,
  loading_address: 'E2E ui3 closed loading address',
  offloading_address: 'E2E ui3 closed offloading address',
  driver_id: DRIVER_ONE.id,
};

/**
 * The SECOND closed load of the tests - the other side of the route.
 *
 *   A closed load that is NOT the closed load of the tests: the route of a
 *   form is proved with two closed loads - the form that is open on the first
 *   one may NOT walk to the second one.
 */
export const LOAD_UI3_CLOSED_B: MockLoad = {
  id: '11111111-1111-4111-8111-000000000018',
  loadcon: 'E2E-MOCK-0018',
  kind: 'LC',
  status: 'delivered',
  notes: 'E2E ui3 closed load B',
  load_value_zar: '60000.00',
  customer_reference: 'E2E-REF-018',
  customer_request_details: 'E2E ui3 closed request details B',
  commercial_requirements: 'E2E ui3 closed commercial requirements B',
  depot: 'E2E ui3 closed depot B',
  controller: 'E2E ui3 closed controller B',
  loadcon_sent_to_transporter_at: '2026-12-02T08:00:00.000Z',
  loadcon_sent_to_customer_at: '2026-12-02T09:00:00.000Z',
};

/** The closed leg of the SECOND closed load of the tests. */
export const LEG_UI3_CLOSED_B: MockLeg = {
  id: '22222222-2222-4222-8222-000000000029',
  load_id: LOAD_UI3_CLOSED_B.id,
  seq: 1,
  status: 'delivered',
  delivery_date: '2030-01-01',
  vehicle_id: '33333333-3333-4333-8333-000000000036',
  transporter_id: TRANSPORTER_ONE.id,
  loading_address: 'E2E ui3 closed loading address B',
  offloading_address: 'E2E ui3 closed offloading address B',
  driver_id: DRIVER_ONE.id,
};

/** The first truck of the tests of UI-3. */
export const VEHICLE_UI3_ONE: MockVehicle = {
  id: '33333333-3333-4333-8333-000000000036',
  registration: 'E2E-UI3-01',
  transporter_id: TRANSPORTER_ONE.id,
};

/** The second truck of the tests of UI-3. */
export const VEHICLE_UI3_TWO: MockVehicle = {
  id: '33333333-3333-4333-8333-000000000037',
  registration: 'E2E-UI3-02',
  transporter_id: TRANSPORTER_ONE.id,
};

/** The grant that the history of the tests carries. */
export const OVERRIDE_UI3: MockOverride = {
  id: '44444444-4444-4444-8444-000000000046',
  leg_id: LEG_UI3_ONE.id,
  reason: 'E2E ui3 the customer confirmed the value',
  granted_vehicle_id: VEHICLE_UI3_ONE.id,
  granted_value_zar: '750000.00',
  granted_delivery_date: '2030-01-01',
  granted_policy_number: 'E2E-POL-UI3',
  granted_cover_limit_zar: '100000.00',
  granted_policy_expiry: '2031-01-01',
  voided_at: null,
  voided_reason: null,
  created_by: 'e2e0000-0000-4000-8000-000000000002',
  created_at: '2026-12-02T08:00:00.000Z',
};

/**
 * Puts the rows of the tests of UI-3 into the state of the fake.
 *
 * @param state the state of the fake
 */
export function withUi3Rows(state: MockState): MockState {
  state.loads = [...state.loads, { ...LOAD_UI3 }, { ...LOAD_UI3_CLOSED }];
  state.legs = [
    ...state.legs,
    { ...LEG_UI3_ONE },
    { ...LEG_UI3_TWO },
    { ...LEG_UI3_CLOSED },
  ];
  state.vehicles = [...state.vehicles, { ...VEHICLE_UI3_ONE }, { ...VEHICLE_UI3_TWO }];
  state.overrides = [...state.overrides, { ...OVERRIDE_UI3 }];

  return state;
}

/**
 * Puts the SECOND closed load of the tests into the state of the fake.
 *
 *   It is a load of its own and a test that needs it asks for it - the rows of
 *   the tests of UI-3 stay exactly as they are for the tests that do not need
 *   a second closed load.
 *
 * @param state the state of the fake
 */
export function withUi3ClosedLoadB(state: MockState): MockState {
  state.loads = [...state.loads, { ...LOAD_UI3_CLOSED_B }];
  state.legs = [...state.legs, { ...LEG_UI3_CLOSED_B }];

  return state;
}

/**
 * The SECOND closed leg of the closed load of the tests.
 *
 *   A closed load with TWO closed legs: the form of the edit of a closed leg
 *   may be closed by the form of the edit of ANOTHER closed leg - and the
 *   refusal that was HELD belongs to the leg that brought it and to no other.
 */
export const LEG_UI3_CLOSED_TWO: MockLeg = {
  id: '22222222-2222-4222-8222-000000000030',
  load_id: LOAD_UI3_CLOSED.id,
  seq: 2,
  status: 'delivered',
  delivery_date: '2030-01-02',
  vehicle_id: '33333333-3333-4333-8333-000000000037',
  transporter_id: TRANSPORTER_ONE.id,
  loading_address: 'E2E ui3 closed loading address two',
  offloading_address: 'E2E ui3 closed offloading address two',
  driver_id: DRIVER_ONE.id,
};

/**
 * Puts the SECOND closed leg of the closed load of the tests into the state
 * of the fake.
 *
 *   It is a leg of its own and a test that needs it asks for it - the rows of
 *   the tests of UI-3 stay exactly as they are for the tests that do not need
 *   a second closed leg.
 *
 * @param state the state of the fake
 */
export function withUi3SecondClosedLeg(state: MockState): MockState {
  state.legs = [...state.legs, { ...LEG_UI3_CLOSED_TWO }];

  return state;
}

/**
 * Signs in with the fake user of the fake project.
 *
 * THE LANDING OF THE READER
 *   Administration lands on the customers (UI-4b) and the other office roles
 *   land on the loads.  The helper takes both landings and leaves EVERY
 *   caller on the list of the loads: a reader that landed on the customers
 *   walks to the loads through the nav of the office screens.
 *
 * @param page the page of the browser
 */
export async function signIn(page: Page): Promise<void> {
  await page.goto('/login');
  await page.locator('input[name="email"]').fill(USER_EMAIL);
  await page.locator('input[name="password"]').fill(USER_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();

  // THE LANDING IS THE ONE OF THE ROLE - the loads or the customers.
  await expect(page).toHaveURL(/\/(loads|customers)/);

  // THE CALLERS OF THIS HELPER WANT THE LIST OF THE LOADS.
  if (new URL(page.url()).pathname !== '/loads') {
    await page.getByRole('link', { name: 'Loads' }).click();

    await expect(page).toHaveURL(/\/loads$/);
    await expect(page.getByRole('heading', { name: 'Loads', exact: true })).toBeVisible();
  }
}

/**
 * The button that grants a GIT override.
 *
 * @param page the page of the browser
 * @returns the button
 */
export function grantButton(page: Page) {
  return page.getByRole('button', { name: /^grant git override$/i });
}

/**
 * The button that edits a closed row with a reason.
 *
 * @param page the page of the browser
 * @returns the button
 */
export function editWithReasonButton(page: Page) {
  return page.getByRole('button', { name: /^edit with reason$/i });
}

/**
 * The button that edits the CLOSED LOAD with a reason - it is the one of the
 * card of the load and not the one of a card of a leg.
 *
 * @param page the page of the browser
 * @returns the button
 */
export function closedLoadEditButton(page: Page) {
  return page
    .locator('section.card')
    .filter({ has: page.getByRole('heading', { name: 'The load', exact: true }) })
    .getByRole('button', { name: /^edit with reason$/i });
}

/**
 * The button that edits ONE LEG with a reason - it is the one of the block of
 * the leg.
 *
 * @param page  the page of the browser
 * @param seq   the sequence of the leg
 * @returns the button
 */
export function closedLegEditButton(page: Page, seq: number) {
  return page
    .locator('section.leg-block')
    .filter({ has: page.getByRole('heading', { name: `Leg ${seq}`, exact: true }) })
    .getByRole('button', { name: /^edit with reason$/i });
}

/**
 * The card of the load that is on the screen.
 *
 * @param page the page of the browser
 * @returns the card
 */
export function loadCard(page: Page) {
  return page
    .locator('section.card')
    .filter({ has: page.getByRole('heading', { name: 'The load', exact: true }) });
}

/**
 * The notes of the load that is on the screen.
 *
 * @param page the page of the browser
 * @returns the notes
 */
export function notesOfTheLoad(page: Page) {
  return loadCard(page)
    .locator('dl.facts > dt', { hasText: /^Notes$/ })
    .locator('xpath=following-sibling::dd[1]');
}

/**
 * Opens a load of the fake from the list of the loads.
 *
 * THE ROW OPENS THE LOAD - it is a CLICK of the interface and NOT a reload
 * of the page: the state of the interface belongs to the page, and a reload
 * of the page would hide the leaks that the specs are about.
 *
 * @param page the page of the browser
 * @param load the load of the fake - its loadcon tells the rows of the list
 *             apart and its notes tell the detail apart
 */
export async function openLoad(
  page: Page,
  load: { loadcon: string | null; notes: string | null },
): Promise<void> {
  const wanted = load.loadcon ?? '';

  if (wanted === '') throw new Error('the load of the tests has no loadcon');

  await page
    .getByRole('row')
    .filter({ hasText: wanted })
    .getByRole('button', { name: /^open$/i })
    .click();

  await expect(page).toHaveURL(/\/loads\/[0-9a-f-]{36}$/);

  // THE DETAIL IS ON THE SCREEN - and not only the address of it.
  await expect(page.getByRole('heading', { name: 'The load', level: 1 })).toBeVisible();
  await expect(notesOfTheLoad(page)).toHaveText(load.notes ?? '');
}

/**
 * Delivers the load of the tests and the server refuses it - the refusal of
 * the GIT is what opens the way to the grant.
 *
 * @param page  the page of the browser
 * @param state the state of the fake
 */
export async function refuseDelivery(page: Page, state: MockState): Promise<void> {
  // THE SERVER REFUSES THE DELIVERY - the GIT invariant of the cover
  state.patchRefusal = GIT_COVER;

  await page.getByRole('button', { name: /^deliver$/i }).first().click();

  await expect(page.getByRole('dialog')).toBeVisible();

  await page.getByRole('dialog').getByRole('button', { name: /^yes$/i }).click();

  await expect(page.getByRole('alert')).toHaveText(GIT_COVER);
}
