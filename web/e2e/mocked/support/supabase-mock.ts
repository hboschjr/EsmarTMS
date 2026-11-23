// ---------------------------------------------------------------------------
// e2e/mocked/support/supabase-mock.ts - the FAKE Supabase of the browser
// tests.
//
// WHY A FAKE
//   The tests of this folder run ANYWHERE: on the machine of Tommy, in CI and
//   on the machine of Dennis.  They need no test user, no password, no
//   project of Supabase and no secret of any kind.  Every answer of the
//   server is written here.
//
// THE FAKE VALUES - there is NO secret in this file:
//   the address of the project is https://example.supabase.co, the public
//   anon key is public-anon-test and the e-mail of the test user is
//   operations@example.com.  The password that the test types is a word and
//   is never sent anywhere: the fake answers every sign in with the same
//   fake session.
//
// WHAT THE FAKE ANSWERS
//   * POST /auth/v1/token?grant_type=password   the fake session
//   * POST /auth/v1/logout                       the end of the session - the
//                                               URL is kept, so that a test
//                                               may ask whether the logout of
//                                               the idle carried the scope
//                                               "local" (S2)
//   * GET  /rest/v1/app_users                    the ONE row of the caller
//   * GET  /rest/v1/loads                        the list of the loads
//   * GET  /rest/v1/loads?id=eq.<uuid>           one load
//   * GET  /rest/v1/legs                         the legs of a load
//   * GET  /rest/v1/transporter_vehicles         the trucks of the legs
//   * PATCH /rest/v1/loads and /rest/v1/legs     the closing of a record
//
// THE SWITCHES - a test may break the fake on purpose:
//   profileStatus      the answer of the read of app_users (500 = broken)
//   patchChangesNoRow  the PATCH answers 200 with [] - a write that changed
//                      no row (S3)
//   zeroRows           the list of the loads answers [] - a table with no row
// ---------------------------------------------------------------------------

import type { BrowserContext, Page, Route } from '@playwright/test';

/** The address of the FAKE project - no project of Supabase is ever reached. */
export const SUPABASE_ORIGIN = 'https://example.supabase.co';

/** The id of the fake user - a fixed UUID, never a real one. */
export const USER_ID = 'e2e0000-0000-4000-8000-000000000001';

/** The e-mail of the fake user. */
export const USER_EMAIL = 'operations@example.com';

/** The password that the tests type - a word, never a secret. */
export const USER_PASSWORD = 'fake-password';

/** The key of the local storage that carries the moment of the last activity. */
export const ACTIVITY_KEY = 'tms:lastActivity';

/** The text of the idle logout - the wording of the interface. */
export const IDLE_NOTICE = 'You were logged out after 30 minutes without activity.';

/** A load of the fake list. */
export interface MockLoad {
  id: string;
  loadcon: string | null;
  kind: string | null;
  status: string | null;
  notes: string | null;
  load_value_zar: number | string | null;
}

/** A leg of the fake list. */
export interface MockLeg {
  id: string;
  load_id: string;
  seq: number | null;
  status: string | null;
  delivery_date: string | null;
  vehicle_id: string | null;
}

/** A truck of the fake list. */
export interface MockVehicle {
  id: string;
  registration: string | null;
}

/** The state of the fake - a test may change it while it runs. */
export interface MockState {
  /** The role of the ONE row of app_users of the caller. */
  role: string;
  /** Whether the row of app_users is active. */
  active: boolean;
  /** The loads of the list. */
  loads: MockLoad[];
  /** The legs of the loads. */
  legs: MockLeg[];
  /** The trucks of the legs. */
  vehicles: MockVehicle[];
  /** The answer of the read of app_users - 200 is the normal one. */
  profileStatus: number;
  /** When it is true, the PATCH answers 200 with [] - a write of no row. */
  patchChangesNoRow: boolean;
  /** When it is true, the list of the loads answers with no row at all. */
  zeroRows: boolean;
  /** The URLs of the calls of the logout - the scope is in them. */
  logoutCalls: string[];
  /** The gate of the held answer of the reads of the loads - null when none. */
  holdLoads: Promise<void> | null;
  /** The gate of the held answer of the reads of the legs - null when none. */
  holdLegs: Promise<void> | null;
  /** The gate of the held answer of the reads of the trucks - null when none. */
  holdVehicles: Promise<void> | null;
  /** The number of the reads that wait for their release. */
  heldReads: number;
}

/** The tables whose answer a test may hold. */
export type HeldTable = 'loads' | 'legs' | 'vehicles';

/** The load that the tests of the values and of the phone use. */
export const LOAD_ONE: MockLoad = {
  id: '11111111-1111-4111-8111-000000000001',
  loadcon: 'E2E-MOCK-0001',
  kind: 'LC',
  status: 'active',
  notes: 'E2E mocked load',
  load_value_zar: 1234567.5,
};

/** The load whose value is empty - the cell must show a dash. */
export const LOAD_TWO: MockLoad = {
  id: '11111111-1111-4111-8111-000000000002',
  loadcon: 'E2E-MOCK-0002',
  kind: 'LC',
  status: 'active',
  notes: 'E2E mocked load without a value',
  load_value_zar: null,
};

/** The leg of the load of the tests. */
export const LEG_ONE: MockLeg = {
  id: '22222222-2222-4222-8222-000000000001',
  load_id: LOAD_ONE.id,
  seq: 1,
  status: 'active',
  delivery_date: '2030-01-01',
  vehicle_id: '33333333-3333-4333-8333-000000000001',
};

/** The truck of the leg. */
export const VEHICLE_ONE: MockVehicle = {
  id: '33333333-3333-4333-8333-000000000001',
  registration: 'E2E-MOCK-01',
};

/**
 * A fresh state of the fake.
 *
 * @returns the state
 */
export function freshState(): MockState {
  return {
    role: 'operations',
    active: true,
    loads: [LOAD_ONE, LOAD_TWO],
    legs: [LEG_ONE],
    vehicles: [VEHICLE_ONE],
    profileStatus: 200,
    patchChangesNoRow: false,
    zeroRows: false,
    logoutCalls: [],
    holdLoads: null,
    holdLegs: null,
    holdVehicles: null,
    heldReads: 0,
  };
}

/**
 * Holds the answer of the reads of a table - the answer waits for the
 * release of the test.
 *
 * @param state the state of the fake
 * @param table the table whose answer is held
 * @returns the function that releases the answer
 */
export function holdTable(state: MockState, table: HeldTable): () => void {
  let release = (): void => {};

  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });

  if (table === 'loads') state.holdLoads = gate;
  if (table === 'legs') state.holdLegs = gate;
  if (table === 'vehicles') state.holdVehicles = gate;

  return () => {
    if (table === 'loads') state.holdLoads = null;
    if (table === 'legs') state.holdLegs = null;
    if (table === 'vehicles') state.holdVehicles = null;

    release();
  };
}

/** The fake session of the fake user. */
function fakeSession(): Record<string, unknown> {
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + 86_400;

  const encode = (value: unknown): string =>
    Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');

  const header = encode({ alg: 'HS256', typ: 'JWT' });
  const payload = encode({
    sub: USER_ID,
    aud: 'authenticated',
    role: 'authenticated',
    email: USER_EMAIL,
    iat: now,
    exp: expiresAt,
  });

  return {
    access_token: `${header}.${payload}.fake-signature-not-real`,
    token_type: 'bearer',
    expires_in: 86_400,
    expires_at: expiresAt,
    refresh_token: 'fake-refresh-token',
    user: {
      id: USER_ID,
      aud: 'authenticated',
      role: 'authenticated',
      email: USER_EMAIL,
      email_confirmed_at: new Date(now * 1000).toISOString(),
      phone: '',
      confirmed_at: new Date(now * 1000).toISOString(),
      last_sign_in_at: new Date(now * 1000).toISOString(),
      app_metadata: { provider: 'email', providers: ['email'] },
      user_metadata: {},
      identities: [],
      created_at: new Date(now * 1000).toISOString(),
      updated_at: new Date(now * 1000).toISOString(),
      is_anonymous: false,
    },
  };
}

/**
 * The id that the query carries - "eq.<uuid>" becomes "<uuid>".
 *
 * @param filter the value of the filter of the query
 * @returns the id, or null when the filter carries none
 */
function idOf(filter: string | null): string | null {
  if (!filter) return null;

  if (filter.startsWith('eq.')) return filter.slice(3);

  if (filter.startsWith('in.(')) {
    return filter.slice(4, -1).split(',')[0] ?? null;
  }

  return null;
}

/**
 * The answer of the fake: a JSON body with the status.
 *
 * @param route  the way of the browser
 * @param status the status of the answer
 * @param body   the body of the answer
 */
async function json(route: Route, status: number, body: unknown): Promise<void> {
  await route.fulfill({
    status,
    contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*' },
    body: JSON.stringify(body),
  });
}

/**
 * Answers the requests of Auth.
 *
 * @param route the way of the browser
 * @param state the state of the fake
 */
async function answerAuth(route: Route, state: MockState): Promise<void> {
  const url = new URL(route.request().url());
  const path = url.pathname;

  if (path === '/auth/v1/token') {
    await json(route, 200, fakeSession());

    return;
  }

  if (path === '/auth/v1/logout') {
    // The scope of the logout is in the query: "global" is the default of the
    // SDK and "local" is what the idle logout has to ask for (S2).
    state.logoutCalls.push(url.toString());

    await json(route, 200, {});

    return;
  }

  if (path === '/auth/v1/user') {
    await json(route, 200, fakeSession().user);

    return;
  }

  await json(route, 404, { message: 'not found', code: '404' });
}

/**
 * Answers the questions of the database.
 *
 * @param route the way of the browser
 * @param state the state of the fake
 */
async function answerRest(route: Route, state: MockState): Promise<void> {
  const request = route.request();
  const url = new URL(request.url());
  const table = url.pathname.replace('/rest/v1/', '');
  const id = idOf(url.searchParams.get('id'));

  if (request.method() === 'PATCH') {
    const payload = (JSON.parse(request.postData() ?? '{}')) as { status?: string };

    // A write that changed NO row: the server answers 200 with an empty
    // list - the interface must not call it a success (S3).
    if (state.patchChangesNoRow) {
      await json(route, 200, []);

      return;
    }

    const rows = table === 'loads' ? state.loads : state.legs;
    const row = rows.find((candidate) => candidate.id === id);

    if (!row) {
      await json(route, 200, []);

      return;
    }

    row.status = payload.status ?? row.status;

    await json(route, 200, [row]);

    return;
  }

  if (table === 'app_users') {
    if (state.profileStatus !== 200) {
      await json(route, state.profileStatus, {
        message: 'the fake database is broken',
        code: 'XX000',
      });

      return;
    }

    await json(route, 200, [{ role: state.role, active: state.active }]);

    return;
  }

  if (table === 'loads') {
    // The answer waits for the release of the test - the read is still on
    // its way while the user signs out (M2).
    if (state.holdLoads) {
      state.heldReads += 1;
      await state.holdLoads;
    }

    if (state.zeroRows) {
      await json(route, 200, []);

      return;
    }

    if (id) {
      const row = state.loads.find((candidate) => candidate.id === id);

      await json(route, 200, row ? [row] : []);

      return;
    }

    await json(route, 200, state.loads);

    return;
  }

  if (table === 'legs') {
    if (state.holdLegs) {
      state.heldReads += 1;
      await state.holdLegs;
    }

    const loadId = idOf(url.searchParams.get('load_id'));
    const rows = state.legs.filter((leg) => !loadId || leg.load_id === loadId);

    await json(route, 200, rows);

    return;
  }

  if (table === 'transporter_vehicles') {
    if (state.holdVehicles) {
      state.heldReads += 1;
      await state.holdVehicles;
    }

    const wanted = idOf(url.searchParams.get('id'));
    const rows = state.vehicles.filter(
      (vehicle) => !wanted || vehicle.id === wanted || wanted.includes(vehicle.id),
    );

    await json(route, 200, rows);

    return;
  }

  await json(route, 200, []);
}

/**
 * Puts the fake of Supabase in front of every page of the browser.
 *
 * @param context the browser
 * @param state   the state of the fake
 */
export async function installMock(context: BrowserContext, state: MockState): Promise<void> {
  await context.route(`${SUPABASE_ORIGIN}/**`, async (route: Route) => {
    const path = new URL(route.request().url()).pathname;

    if (path.startsWith('/auth/v1/')) {
      await answerAuth(route, state);

      return;
    }

    if (path.startsWith('/rest/v1/')) {
      await answerRest(route, state);

      return;
    }

    await route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
  });
}

/**
 * Fills the form of the sign in and sends it - the page is NOT left.
 *
 * @param page the page of the browser
 */
export async function fillLogin(page: Page): Promise<void> {
  await page.locator('input[name="email"]').fill(USER_EMAIL);
  await page.locator('input[name="password"]').fill(USER_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

/**
 * Signs the fake user in - the page goes to the sign in and the form is sent.
 *
 * @param page the page of the browser
 */
export async function signIn(page: Page): Promise<void> {
  await page.goto('/login');

  await fillLogin(page);
}

/**
 * The rows of the list of the loads.
 *
 * @param page the page of the browser
 */
export function loadRows(page: Page) {
  return page.getByRole('row').filter({ hasText: 'E2E mocked load' });
}

/**
 * The row of the load with the given notes.
 *
 * @param page  the page of the browser
 * @param notes the notes of the load
 */
export function rowWithNotes(page: Page, notes: string) {
  return page.getByRole('row').filter({ hasText: notes });
}
