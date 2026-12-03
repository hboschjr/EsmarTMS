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
//   * POST /auth/v1/token?grant_type=refresh_token
//                                               the fake session again - the
//                                               call is RECORDED, so that a
//                                               test may prove that the SDK
//                                               refreshed the token (C2)
//   * POST /auth/v1/token?grant_type=pkce       the exchange of the code of
//                                               the reset - the fake session
//                                               of the SECOND fake user U2
//                                               (the session of the browser is
//                                               SHARED: the exchange of another
//                                               tab takes the session of the
//                                               user of that tab) or the refusal
//                                               of the switch pkceError
//                                               (K1, K3, K5) - the BODY of the
//                                               call is RECORDED, so that a test
//                                               may prove that the code and the
//                                               code VERIFIER of the exchange
//                                               came from this browser (K1)
//   * POST /auth/v1/recover                     the link of the reset of the
//                                               password - the call is
//                                               RECORDED
//   * PUT  /auth/v1/user                        the new password - the call
//                                               is RECORDED (K1)
//   * POST /auth/v1/logout                       the end of the session - the
//                                               URL is kept, so that a test
//                                               may ask whether the logout of
//                                               the idle carried the scope
//                                               "local" (S2)
//   * GET  /rest/v1/app_users                    the ONE row of the caller
//   * GET  /rest/v1/loads                        the list of the loads - the
//                                               reads are COUNTED, so that a
//                                               test may prove that a render
//                                               happened (C3, C4, C5)
//   * GET  /rest/v1/loads?id=eq.<uuid>           one load
//   * GET  /rest/v1/legs                         the legs of a load
//   * GET  /rest/v1/transporter_vehicles         the trucks of the legs
//   * GET  /rest/v1/leg_financials               the money of the legs - the
//                                               answer is the MATRIX of the
//                                               RLS: finance and management
//                                               read every row, operations
//                                               reads ONLY the rows that it
//                                               entered and administration
//                                               reads NOTHING at all
//   * POST /rest/v1/leg_financials               the INSERT of the money of a
//                                               leg - the server stamps the
//                                               caller, forces the row
//                                               UNLOCKED and refuses a leg
//                                               that already carries a row
//   * PATCH /rest/v1/leg_financials              the UPDATE of the money - the
//                                               guard of the database: a row
//                                               that finance has locked is
//                                               refused with the words of the
//                                               server
//   * PATCH /rest/v1/loads and /rest/v1/legs     the closing of a record -
//                                               every call is RECORDED with
//                                               its Authorization header AND
//                                               with the "sub" of its token, so
//                                               that a test may prove that NO
//                                               write was sent (D1, D2) and
//                                               that no write went out under
//                                               the session of ANOTHER user
//                                               (N2b) - and a call that
//                                               carries the filter
//                                               "status=eq.draft" writes the
//                                               row ONLY when that row IS a
//                                               draft: a write that matched
//                                               no row answers 200 with an
//                                               empty list and the body is
//                                               NOT applied (S4)
//
// THE SWITCHES - a test may break the fake on purpose:
//   profileStatus      the answer of the read of app_users (500 = broken)
//   patchChangesNoRow  the PATCH answers 200 with [] - a write that changed
//                      no row (S3)
//   patchRefusal       the PATCH answers 4xx with this message - the refusal
//                      of the GIT invariant (C4)
//   zeroRows           the list of the loads answers [] - a table with no row
//   sessionExpiresIn   the life of the fake session in seconds - a session
//                      that expires soon makes the SDK refresh it (C2)
//   pkceError          the exchange of the code of the reset answers 4xx
//                      with this message (K3, K5)
//   pkceUserId         the user whose session the exchange of the code of the
//                      reset answers with - the SECOND user U2 by default
//                      (N2b): the session of the browser is SHARED, so the
//                      exchange of another tab takes the session of that user
// ---------------------------------------------------------------------------

import type { BrowserContext, Page, Route } from '@playwright/test';

/** The address of the FAKE project - no project of Supabase is ever reached. */
export const SUPABASE_ORIGIN = 'https://example.supabase.co';

/**
 * The key of the storage that carries the session of the FAKE project.
 *
 * The SDK builds it from the address of the project: "sb-" and the first
 * part of the host and "-auth-token" (the default of supabase-js).  For the
 * fake project it is "sb-example-auth-token".
 */
export const STORAGE_KEY = 'sb-example-auth-token';

/**
 * The key of the storage that carries the code VERIFIER of the flow of PKCE.
 *
 * The SDK writes the verifier of a flow under the key of the session, the
 * name of the flow and "-code-verifier" - and the verifier of a reset of the
 * password carries the tell of the recovery behind it (PKCE_STORED_VERIFIER),
 * so that the SDK knows that the session is a recovery.  The name of the flow
 * travels in the address of the browser behind "sb_flow_id".
 */
export const PKCE_FLOW_ID = 'fakeflowid1234';

/** The key of the storage that carries the code VERIFIER of the flow of PKCE. */
export const PKCE_VERIFIER_KEY = `${STORAGE_KEY}-flow-${PKCE_FLOW_ID}-code-verifier`;

/**
 * The key of the storage that carries the code VERIFIER of the flow of PKCE
 * in the old way - without the name of the flow.  The SDK still looks for it
 * when it reads the address of the browser.
 */
export const PKCE_VERIFIER_OLD_KEY = `${STORAGE_KEY}-code-verifier`;

/**
 * The code VERIFIER of the flow of PKCE - the value that the SDK sends as the
 * "code_verifier" of the exchange.
 *
 * The SDK takes it out of the STORED value: it splits the stored value on "/"
 * and the part in front of the slash is the code VERIFIER that travels, the
 * part behind it is the tell of the recovery (PKCE_STORED_VERIFIER).
 */
export const PKCE_VERIFIER = 'fake-code-verifier-of-the-test';

/** The tell of a recovery - the SDK knows that the session is a recovery. */
export const PKCE_RECOVERY_TELL = 'recovery';

/**
 * What really goes into the storage of the browser: the code VERIFIER and the
 * tell of the recovery behind a slash.
 *
 * The SDK writes it that way when the browser asks for a reset of the
 * password, and it sends the part in front of the slash for the exchange.
 */
export const PKCE_STORED_VERIFIER = `${PKCE_VERIFIER}/${PKCE_RECOVERY_TELL}`;

/** The id of the fake user - a fixed UUID, never a real one. */
export const USER_ID = 'e2e0000-0000-4000-8000-000000000001';

/** The e-mail of the fake user. */
export const USER_EMAIL = 'operations@example.com';

/**
 * The id of the SECOND fake user - another user of the same fake project.
 *
 * The session of the browser is SHARED by the tabs: a reset link that is
 * opened in another tab replaces the session of this tab with the session of
 * the user of that link (N2b).
 */
export const USER_ID_TWO = 'e2e0000-0000-4000-8000-000000000002';

/** The e-mail of the second fake user - management of the fake project. */
export const USER_EMAIL_TWO = 'management@example.com';

/** The role of the second fake user - management may close a record. */
export const ROLE_TWO = 'management';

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
  /** The seven fields of BE-1 - they are there when the load carries them. */
  customer_reference?: string | null;
  customer_request_details?: string | null;
  commercial_requirements?: string | null;
  depot?: string | null;
  controller?: string | null;
  loadcon_sent_to_transporter_at?: string | null;
  loadcon_sent_to_customer_at?: string | null;
}

/** A leg of the fake list. */
export interface MockLeg {
  id: string;
  load_id: string;
  seq: number | null;
  status: string | null;
  delivery_date: string | null;
  vehicle_id: string | null;
  /** The three fields of BE-1 of a leg and the transporter of the leg. */
  transporter_id?: string | null;
  loading_address?: string | null;
  offloading_address?: string | null;
  driver_id?: string | null;
}

/** A truck of the fake list. */
export interface MockVehicle {
  id: string;
  registration: string | null;
  /** The transporter of the truck - the pick-list filters on it. */
  transporter_id: string | null;
  /**
   * THE GIT OF THE TRUCK (UI-5)
   *   The four fields of the policy and the two moments of it.  The cover is
   *   the MONEY of the policy: the interface reads it as text and never
   *   writes it.
   */
  git_policy_number?: string | null;
  git_insurer?: string | null;
  git_cover_limit_zar?: number | string | null;
  git_expiry?: string | null;
  git_contingent_expiry?: string | null;
  /** The maker of the row - the server stamps it. */
  created_by?: string | null;
  /** The moment of the creation - the server stamps it. */
  created_at?: string | null;
  /**
   * THE LEGACY LICENCE OF THE VEHICLE
   *   The column of the old form.  UI-5 does NOT read it and does NOT write
   *   it - it is here so that a test may prove that it stays as it is.
   */
  driver_licence_expiry?: string | null;
}

/**
 * A customer of the fake - the source of the pick-list of the new load.
 *
 * THE BUSINESS FIELDS AND THE FIELDS OF THE SERVER
 *   The pick-list of the new load asks for the id and the name alone, and the
 *   list and the detail of the customers ask for every column.  The fields
 *   that are not there are the ones that the row does not carry.
 */
export interface MockCustomer {
  id: string;
  name: string | null;
  /** The Sage code of the customer. */
  sage_code?: string | null;
  /** The Sage name of the customer. */
  sage_name?: string | null;
  /** The registration number of the customer. */
  registration_number?: string | null;
  /** The VAT number of the customer. */
  vat_number?: string | null;
  /** The address of the customer. */
  address?: string | null;
  /** The user that created the row - the server stamps it. */
  created_by?: string | null;
  /** The moment of the creation - the server stamps it. */
  created_at?: string | null;
}

/**
 * A contact of a customer - the shape of public.customer_contacts.
 *
 * THE SERVER OWNS THE MAKER AND THE MOMENT
 *   created_by and created_at belong to the server: the client names the
 *   customer, the full name, the email, the phone, the job title and the
 *   flag of the primary one - and nothing else.
 */
export interface MockContact {
  id: string;
  customer_id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  job_title: string | null;
  /** The flag of the primary contact - an ordinary boolean. */
  is_primary: boolean;
  /** The user that created the row - the server stamps it. */
  created_by: string | null;
  /** The moment of the creation - the server stamps it. */
  created_at: string | null;
}

/**
 * An item of the checklist of a customer - the shape of
 * public.pod_checklist_items.
 *
 * IT IS A TEMPLATE AND NOT A CHECKLIST OF A LEG
 *   The row is the document that a customer asks for - there is no snapshot
 *   of it, no file and no completion.
 */
export interface MockPodItem {
  id: string;
  customer_id: string;
  document_type: string;
  /** Whether the document is a mandatory one. */
  mandatory: boolean;
  /** The place of the document in the checklist - a whole number of 0 or more. */
  display_order: number;
  /** The user that created the row - the server stamps it. */
  created_by: string | null;
  /** The moment of the creation - the server stamps it. */
  created_at: string | null;
}

/**
 * Every request that the browser sent to the database of the fake.
 *
 * THE LOG OF THE REQUESTS
 *   The log carries the method, the table, the query and the body of EVERY
 *   request - a test may prove exactly what the interface asked, and it may
 *   prove that NO delete ever left the browser.
 */
export interface MockRequest {
  /** The method of the request - GET, POST, PATCH or DELETE. */
  method: string;
  /** The table of the request. */
  table: string;
  /** The query of the request - the search of the address. */
  query: string;
  /** The body of the request - null when there was none. */
  body: unknown;
  /** The header that asks for the rows that the server returns. */
  prefer: string | null;
}

/**
 * A transporter of the fake - the source of the pick-list of a leg.
 *
 * THE BUSINESS FIELDS AND THE FIELDS OF THE WORKFLOW (UI-5)
 *   The pick-list of a leg asks for the id and the name alone.  The list and
 *   the detail of UI-5 ask for every column - and the status, the approver,
 *   the moment of the approval, the payment schedule and the confirmation of
 *   it are READ ONLY: the interface never writes them.
 */
export interface MockTransporter {
  id: string;
  name: string | null;
  /** The Sage code of the transporter. */
  sage_code?: string | null;
  /** The Sage name of the transporter. */
  sage_name?: string | null;
  /** The registration number of the transporter. */
  registration_number?: string | null;
  /** The VAT number of the transporter. */
  vat_number?: string | null;
  /** The address of the transporter. */
  address?: string | null;
  /** The state of the transporter - the server owns it. */
  status?: string | null;
  /** The user that approved the transporter - the server owns it. */
  approved_by?: string | null;
  /** The moment of the approval - the server owns it. */
  approved_at?: string | null;
  /** The payment schedule of the transporter - the server owns it. */
  payment_schedule?: string | null;
  /** The user that confirmed the payment schedule - the server owns it. */
  payment_schedule_confirmed_by?: string | null;
  /** The moment of the confirmation - the server owns it. */
  payment_schedule_confirmed_at?: string | null;
  /** The user that created the row - the server stamps it. */
  created_by?: string | null;
  /** The moment of the creation - the server stamps it. */
  created_at?: string | null;
}

/**
 * A driver of the fake - the pick-list of the driver of a leg.
 *
 * THE FIELDS OF UI-5
 *   The expiry of the licence and the phone of the driver came with UI-5 -
 *   they are not there when the row does not carry them.
 */
export interface MockDriver {
  id: string;
  transporter_id: string | null;
  full_name: string | null;
  licence_number: string | null;
  /** The day of the expiry of the licence of the driver. */
  licence_expiry?: string | null;
  /** The phone of the driver. */
  phone?: string | null;
  /** The user that created the row - the server stamps it. */
  created_by?: string | null;
  /** The moment of the creation - the server stamps it. */
  created_at?: string | null;
}

/** A milestone of the fake - the timeline of a leg. */
export interface MockMilestone {
  id: string;
  leg_id: string | null;
  milestone_type: string | null;
  occurred_at: string | null;
  comment: string | null;
  created_at: string | null;
}

/**
 * A row of the money of a leg - the shape of public.leg_financials.
 *
 * THE MONEY IS TEXT
 *   The amounts and the rate are the TEXT of the decimal of the database: the
 *   read asks for them as text (`customer_rate_share::text`) and the browser
 *   never reads them as numbers of JavaScript.
 *
 * THE LOCK
 *   locked_at is the moment of the lock and locked_by is the user that locked
 *   the row: the SERVER stamps them and the client never sends them.
 */
export interface MockFinancial {
  leg_id: string;
  customer_rate_share: string;
  customer_currency: string;
  transporter_cost: string;
  cost_currency: string;
  usd_zar_rate: string | null;
  rate_date: string | null;
  rate_source: string | null;
  /** The user that entered the row - the server stamps it. */
  entered_by: string | null;
  /** The moment of the lock - the server stamps it. */
  locked_at: string | null;
  /** The user that locked the row - the server stamps it. */
  locked_by: string | null;
}

/**
 * A grant of the GIT - the shape of public.git_overrides.
 *
 * THE SERVER OWNS THE SNAPSHOT AND THE VOIDING
 *   The policy, the cover and the expiry that the server took at the moment of
 *   the grant, the maker, the moment and the fields of the voiding belong to
 *   the server: the client names the leg, the reason, the truck, the value and
 *   the day - and nothing else.
 */
export interface MockOverride {
  id: string;
  leg_id: string;
  reason: string;
  /** The truck that the grant approves. */
  granted_vehicle_id: string | null;
  /** The value that the grant approves - as TEXT. */
  granted_value_zar: string | null;
  /** The day that the grant approves. */
  granted_delivery_date: string | null;
  /** The policy of the truck at the moment of the grant - the server stamps it. */
  granted_policy_number: string | null;
  /** The cover of the truck at the moment of the grant - the server stamps it. */
  granted_cover_limit_zar: string | null;
  /** The expiry of the policy at the moment of the grant - the server stamps it. */
  granted_policy_expiry: string | null;
  /** The moment of the voiding - the server stamps it. */
  voided_at: string | null;
  /** The why of the voiding - the server stamps it. */
  voided_reason: string | null;
  /** The user that granted - the server stamps it. */
  created_by: string | null;
  /** The moment of the grant - the server stamps it. */
  created_at: string | null;
}

// ---------------------------------------------------------------------------
// THE COLUMNS THAT A WRITE MAY CHANGE
// ---------------------------------------------------------------------------

/**
 * The columns of a load that a write may change.
 *
 * The id, the loadcon and the created_at belong to the server: a write never
 * carries them and the fake never lets them change.
 */
const WRITABLE_LOAD_COLUMNS = [
  'kind',
  'notes',
  'load_value_zar',
  'customer_reference',
  'customer_request_details',
  'commercial_requirements',
  'depot',
  'controller',
  'loadcon_sent_to_transporter_at',
  'loadcon_sent_to_customer_at',
  'status',
];

/**
 * The columns of a leg that a write may change.
 *
 * The id and the load of the leg belong to the server.
 */
const WRITABLE_LEG_COLUMNS = [
  'seq',
  'status',
  'delivery_date',
  'vehicle_id',
  'transporter_id',
  'loading_address',
  'offloading_address',
  'driver_id',
];

/**
 * The columns of the money of a leg that a write may change.
 *
 * The leg, the caller and the lock belong to the server: the client sends the
 * fields of the business and nothing else.
 */
const WRITABLE_FINANCIAL_COLUMNS = [
  'customer_rate_share',
  'customer_currency',
  'transporter_cost',
  'cost_currency',
  'usd_zar_rate',
  'rate_date',
  'rate_source',
];

/**
 * The fields of the money that the database does NOT allow to be empty.
 */
const REQUIRED_FINANCIAL_COLUMNS = [
  'customer_rate_share',
  'customer_currency',
  'transporter_cost',
  'cost_currency',
];

/**
 * Puts what was written into the row of the fake.
 *
 * THE FAKE KEEPS WHAT WAS WRITTEN
 *   A write that changed a field has to change the row of the fake too, or a
 *   read after a write is a lie: the reader of the screen would see a value
 *   that the database never sent.  A field that is in the body is applied,
 *   and a field that is in the body with a NULL is applied as NULL - the
 *   clearing of a field is a write too.
 *
 * @param row     the row of the fake
 * @param body    the body of the write
 * @param columns the columns that the write may change
 * @returns nothing
 */
function applyWritten(
  row: Record<string, unknown>,
  body: Record<string, unknown>,
  columns: string[],
): void {
  for (const column of columns) {
    if (!Object.prototype.hasOwnProperty.call(body, column)) continue;

    row[column] = body[column];
  }
}

/** A write that the browser sent - the record of it. */
export interface PatchCall {
  /** The table that was written - "loads" or "legs". */
  table: string;
  /** The whole URL of the call. */
  url: string;
  /** The value of the Authorization header - null when there was none. */
  authorization: string | null;
  /**
   * The "sub" of the token of the call - the id of the user whose session
   * wrote.  It is null when the call carried no token at all.
   */
  sub: string | null;
  /** The body of the write. */
  body: unknown;
}

/** An insert that the browser sent - the record of it. */
export interface InsertCall {
  /** The table that was written - "loads", "legs" or "leg_milestones". */
  table: string;
  /** The whole URL of the call. */
  url: string;
  /** The value of the Authorization header - null when there was none. */
  authorization: string | null;
  /** The "sub" of the token of the call - the id of the user that wrote. */
  sub: string | null;
  /** The body of the insert - the fields of the client and nothing else. */
  body: unknown;
}

/**
 * The body of the exchange of the code of the reset - the record of it.
 *
 * The body of the SDK carries two fields: the code of the link ("auth_code")
 * and the code VERIFIER that the browser sent ("code_verifier").
 */
export interface PkceBody {
  /** The code of the link that the browser sent - "auth_code". */
  authCode: string | null;
  /** The code VERIFIER that the browser sent - "code_verifier". */
  codeVerifier: string | null;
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
  /** The customers of the form of the new load. */
  customers: MockCustomer[];
  /** The contacts of the customers - the rows of public.customer_contacts. */
  contacts: MockContact[];
  /**
   * The items of the checklist of the customers - the rows of
   * public.pod_checklist_items.
   */
  podItems: MockPodItem[];
  /** The transporters of the pick-list of a leg. */
  transporters: MockTransporter[];
  /** The drivers of the pick-list of a leg. */
  drivers: MockDriver[];
  /** The milestones of the timelines. */
  milestones: MockMilestone[];
  /** The money of the legs - the rows of public.leg_financials. */
  financials: MockFinancial[];
  /** The grants of the GIT - the rows of public.git_overrides. */
  overrides: MockOverride[];
  /**
   * The reads of the money - the address of every read of the table of the
   * money.  A test may prove that NO request for the money was sent at all.
   */
  financialReads: string[];
  /** The answer of the read of app_users - 200 is the normal one. */
  profileStatus: number;
  /** When it is true, the PATCH answers 200 with [] - a write of no row. */
  patchChangesNoRow: boolean;
  /**
   * When it is set, the PATCH answers 4xx with this message - the refusal
   * of the GIT invariant (C4).
   */
  patchRefusal: string | null;
  /** When it is true, the list of the loads answers with no row at all. */
  zeroRows: boolean;
  /**
   * The life of the fake session in seconds - a session that expires soon
   * makes the SDK refresh it by itself (C2).
   */
  sessionExpiresIn: number;
  /**
   * When it is set, the exchange of the code of the reset answers 4xx with
   * this message - the link of the reset has expired (K3, K5).
   */
  pkceError: string | null;
  /**
   * When it is set, the exchange of the code of the reset FAILS like a
   * broken network does: "abort" cuts the call off, "server" answers 503.
   * The interface cannot tell the two apart from a link that expired (K6).
   */
  pkceFailure: 'abort' | 'server' | null;
  /**
   * When it is set, the sign in with the password answers 4xx with this
   * message - the refusal of the server (L2).
   */
  signInError: string | null;
  /**
   * The user whose session the exchange of the code of the reset answers
   * with - the SECOND user U2 by default (N2b).  The session of the browser
   * is SHARED by the tabs: the exchange of another tab takes the session of
   * that user.
   */
  pkceUserId: string;
  /**
   * The user of the last session that the fake answered - the answers of
   * the user of Auth follow it, so that the fake never answers with the
   * user of another one.
   */
  currentUserId: string;
  /** The URLs of the calls of the link of the reset of the password. */
  recoverCalls: string[];
  /** The URLs of the calls of the logout - the scope is in them. */
  logoutCalls: string[];
  /** Every write that the browser sent - with its Authorization header. */
  patchCalls: PatchCall[];
  /** Every insert that the browser sent - with its Authorization header. */
  insertCalls: InsertCall[];
  /**
   * EVERY request that the browser sent - with its method, its table, its
   * query and its body.
   *
   *   The log is the proof that NO delete ever left the browser: there is no
   *   delete of a customer, of a contact or of an item of the checklist, and
   *   the log says so.
   */
  requests: MockRequest[];
  /**
   * When it is set, the POST answers 4xx with this message - the refusal
   * of the server for an insert.
   */
  postRefusal: string | null;
  /** When it is true, the POST answers 200 with [] - a write of no row. */
  postChangesNoRow: boolean;
  /**
   * When it is true, the switch of the MANAGEMENT is OFF - a closed row may
   * not be changed at all, not even by management, and the refusal carries
   * the words of the database.
   */
  managementSwitchOff: boolean;
  /**
   * The reads that are broken - the table and the status of the answer.
   * A read that is broken is an ERROR and never an empty list.
   */
  readFailures: Record<string, number>;
  /**
   * The reads that are broken WHEN THEY ARE RELEASED - the table and the
   * status of the answer.
   *
   *   The table is the table of the read, exactly as it is in the address of
   *   the call: "loads", "legs" or "transporter_vehicles".
   *
   *   A read that waits for the release of the test may END with an error:
   *   the failure happens at the moment of the release and not before it.
   *   A test may then prove that a late ERROR paints nothing (G1).
   */
  heldReadFailures: Record<string, number>;
  /** The URLs of the calls of the refresh of the token. */
  refreshCalls: string[];
  /** The URLs of the calls of the exchange of the code of the reset. */
  pkceCalls: string[];
  /** The bodies of the calls of the exchange of the code of the reset. */
  pkceBodies: PkceBody[];
  /** The number of the writes of the new password. */
  userUpdates: number;
  /** The number of the reads of the list of the loads. */
  loadReads: number;
  /**
   * The number of the reads of the customers that the fake ANSWERED - a read
   * that waited for its release is counted when it goes out.
   */
  customerReads: number;
  /**
   * The number of the reads of the contacts that the fake ANSWERED - a read
   * that waited for its release is counted when it goes out.
   */
  contactReads: number;
  /**
   * The number of the reads of the checklist that the fake ANSWERED - a read
   * that waited for its release is counted when it goes out.
   */
  podItemReads: number;
  /**
   * The number of the reads of the trucks that the fake ANSWERED - a read that
   * waited for its release is counted when it goes out, so that a test may
   * prove that a late answer has left the server (S4).
   */
  vehicleReads: number;
  /** The gate of the held answer of the reads of the loads - null when none. */
  holdLoads: Promise<void> | null;
  /** The gate of the held answer of the reads of the legs - null when none. */
  holdLegs: Promise<void> | null;
  /** The gate of the held answer of the reads of the trucks - null when none. */
  holdVehicles: Promise<void> | null;
  /** The gate of the held answer of the reads of the customers - null when none. */
  holdCustomers: Promise<void> | null;
  /** The gate of the held answer of the reads of the contacts - null when none. */
  holdContacts: Promise<void> | null;
  /** The gate of the held answer of the reads of the checklist - null when none. */
  holdPodItems: Promise<void> | null;
  /** The gate of the held answer of the reads of the transporters - null when none. */
  holdTransporters: Promise<void> | null;
  /** The gate of the held answer of the reads of the trucks of UI-5 - null when none. */
  holdTransporterVehicles: Promise<void> | null;
  /** The gate of the held answer of the reads of the drivers of UI-5 - null when none. */
  holdTransporterDrivers: Promise<void> | null;
  /** The gate of the held answer of the writes - null when none. */
  holdWrites: Promise<void> | null;
  /**
   * The day of the database - the day of Africa/Johannesburg.  A test that
   * wants a fixed day sets it here; null means the day of the machine.
   */
  todayOfSast: string | null;
  /** The number of the reads that wait for their release. */
  heldReads: number;
  /**
   * The transporter whose pick-list waits for the release of the test - the
   * answer of the pick-list of a transporter that was left behind may be
   * LATE, and a late answer must never reach the lists of the form (S2).
   */
  holdPickListTransporterId: string | null;
  /** The gate of the held pick-list - null when none. */
  holdPickListGate: Promise<void> | null;
  /** The number of the pick-lists that wait for their release. */
  heldPickLists: number;
}

/** The tables whose answer a test may hold. */
export type HeldTable =
  | 'loads'
  | 'legs'
  | 'vehicles'
  | 'customers'
  | 'customer_contacts'
  | 'pod_checklist_items'
  | 'transporters'
  | 'transporter_vehicles'
  | 'transporter_drivers';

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

/** The customer of the tests - the source of the pick-list of a new load. */
export const CUSTOMER_ONE: MockCustomer = {
  id: '44444444-4444-4444-8444-000000000001',
  name: 'E2E Test Customer',
};

/** The second customer of the tests. */
export const CUSTOMER_TWO: MockCustomer = {
  id: '44444444-4444-4444-8444-000000000002',
  name: 'E2E Test Customer Two',
};

/** The first transporter of the tests. */
export const TRANSPORTER_ONE: MockTransporter = {
  id: '55555555-5555-4555-8555-000000000001',
  name: 'E2E Test Transporter',
};

/** The second transporter of the tests - the lists are filtered on it. */
export const TRANSPORTER_TWO: MockTransporter = {
  id: '55555555-5555-4555-8555-000000000002',
  name: 'E2E Test Transporter Two',
};

/** The id of the load that the fake makes of an insert. */
export const INSERTED_LOAD_ID = 'aaaaaaaa-0000-4000-8000-000000000001';

/** The id of the leg that the fake makes of an insert. */
export const INSERTED_LEG_ID = 'bbbbbbbb-0000-4000-8000-000000000001';

/** The id of the milestone that the fake makes of an insert. */
export const INSERTED_MILESTONE_ID = 'cccccccc-0000-4000-8000-000000000001';

/** The id of the grant of the GIT that the fake makes of an insert. */
export const INSERTED_OVERRIDE_ID = 'dddddddd-0000-4000-8000-000000000001';

/** The truck of the leg. */
export const VEHICLE_ONE: MockVehicle = {
  id: '33333333-3333-4333-8333-000000000001',
  registration: 'E2E-MOCK-01',
  transporter_id: TRANSPORTER_ONE.id,
};

/** The truck of the OTHER transporter - it is never in the list of one. */
export const VEHICLE_TWO: MockVehicle = {
  id: '33333333-3333-4333-8333-000000000002',
  registration: 'E2E-MOCK-02',
  transporter_id: TRANSPORTER_TWO.id,
};

/** A driver of the FIRST transporter - with a licence number. */
export const DRIVER_ONE: MockDriver = {
  id: '66666666-6666-4666-8666-000000000001',
  transporter_id: TRANSPORTER_ONE.id,
  full_name: 'E2E Test Driver One',
  licence_number: 'E2E-LIC-001',
};

/** A driver of the FIRST transporter - without a licence number. */
export const DRIVER_TWO: MockDriver = {
  id: '66666666-6666-4666-8666-000000000002',
  transporter_id: TRANSPORTER_ONE.id,
  full_name: 'E2E Test Driver Two',
  licence_number: null,
};

/** A driver of the SECOND transporter - he is never in the list of the first. */
export const DRIVER_THREE: MockDriver = {
  id: '66666666-6666-4666-8666-000000000003',
  transporter_id: TRANSPORTER_TWO.id,
  full_name: 'E2E Test Driver Three',
  licence_number: 'E2E-LIC-003',
};

/** A DRAFT load - the load that may be activated. */
export const LOAD_DRAFT: MockLoad = {
  id: '11111111-1111-4111-8111-000000000003',
  loadcon: 'E2E-MOCK-0003',
  kind: 'LC',
  status: 'draft',
  notes: 'E2E mocked draft load',
  load_value_zar: '50000.00',
  customer_reference: 'E2E-REF-001',
  customer_request_details: 'E2E mocked request details',
  commercial_requirements: 'E2E mocked commercial requirements',
  depot: 'E2E Test Depot',
  controller: 'E2E Test Controller',
  loadcon_sent_to_transporter_at: null,
  loadcon_sent_to_customer_at: null,
};

/** A CLOSED load - the load that may not be edited any more. */
export const LOAD_CLOSED: MockLoad = {
  id: '11111111-1111-4111-8111-000000000004',
  loadcon: 'E2E-MOCK-0004',
  kind: 'LC',
  status: 'delivered',
  notes: 'E2E mocked closed load',
  load_value_zar: '50000.00',
};

/** The leg of the draft load - it has a transporter and no driver. */
export const LEG_TWO: MockLeg = {
  id: '22222222-2222-4222-8222-000000000002',
  load_id: LOAD_DRAFT.id,
  seq: 1,
  status: 'planned',
  delivery_date: '2030-01-01',
  vehicle_id: VEHICLE_ONE.id,
  transporter_id: TRANSPORTER_ONE.id,
  // THE ADDRESS OF THE LEG IS NOT THE DEPOT OF THE LOAD - the two texts are
  // different, so a test may name them one by one without a ".first()".
  loading_address: 'E2E Test Loading Address',
  offloading_address: 'E2E Test Port',
  driver_id: null,
};

/** A milestone of the timeline of a leg. */
export const MILESTONE_ONE: MockMilestone = {
  id: '77777777-7777-4777-8777-000000000001',
  leg_id: LEG_ONE.id,
  milestone_type: 'loading',
  occurred_at: '2030-01-01T08:00:00.000Z',
  comment: 'E2E mocked milestone',
  created_at: '2030-01-01T08:00:01.000Z',
};

// ---------------------------------------------------------------------------
// THE MONEY OF THE LEGS - the rows of public.leg_financials.
//
// THE THREE ROWS OF THE TESTS
//   FINANCIAL_MINE      the row that the reader of the test entered - it is
//                       UNLOCKED and it is in ZAR
//   FINANCIAL_THEIRS    the row of ANOTHER user - operations may not read it
//                       and it is LOCKED by the other user
//   FINANCIAL_LOCKED    the row of the reader that FINANCE has locked - the
//                       reader may read it but the server refuses every change
//
// THE FOUR LEGS OF THE MONEY
//   The key of the table is the leg: a leg carries ONE row of money.  The
//   legs below are added to the state of the test that needs them - the legs
//   of the state of the fake stay as they are, so that the tests of UI-2A
//   find the legs that they know.
// ---------------------------------------------------------------------------

/** The load that carries the money of the tests. */
export const LOAD_MONEY: MockLoad = {
  id: '11111111-1111-4111-8111-000000000005',
  loadcon: 'E2E-MOCK-0005',
  kind: 'LC',
  status: 'draft',
  notes: 'E2E mocked money load',
  load_value_zar: '50000.00',
  customer_reference: 'E2E-REF-005',
  customer_request_details: 'E2E mocked request details',
  commercial_requirements: 'E2E mocked commercial requirements',
  depot: 'E2E Test Depot',
  controller: 'E2E Test Controller',
  loadcon_sent_to_transporter_at: null,
  loadcon_sent_to_customer_at: null,
};

/** The id of the leg that carries the money of the reader of the test. */
export const LEG_MONEY = '22222222-2222-4222-8222-000000000011';

/** The id of the leg that carries the money of ANOTHER user. */
export const LEG_MONEY_THEIRS = '22222222-2222-4222-8222-000000000012';

/** The id of the leg that carries the money that finance has locked. */
export const LEG_MONEY_LOCKED = '22222222-2222-4222-8222-000000000013';

/** The id of the leg that has NO money yet - the INSERT of the tests. */
export const LEG_MONEY_NEW = '22222222-2222-4222-8222-000000000014';

/** The id of the leg of the CLOSED load that carries money. */
export const LEG_MONEY_CLOSED = '22222222-2222-4222-8222-000000000015';

/** The money of the reader of the test - ZAR and UNLOCKED. */
export const FINANCIAL_MINE: MockFinancial = {
  leg_id: LEG_MONEY,
  customer_rate_share: '20000.00',
  customer_currency: 'ZAR',
  transporter_cost: '15000.00',
  cost_currency: 'ZAR',
  usd_zar_rate: null,
  rate_date: null,
  rate_source: null,
  entered_by: USER_ID,
  locked_at: null,
  locked_by: null,
};

/** The money of ANOTHER user - USD and LOCKED. */
export const FINANCIAL_THEIRS: MockFinancial = {
  leg_id: LEG_MONEY_THEIRS,
  customer_rate_share: '40000.00',
  customer_currency: 'USD',
  transporter_cost: '35000.00',
  cost_currency: 'USD',
  usd_zar_rate: '18.25',
  rate_date: '2030-01-01',
  rate_source: 'E2E mocked rate source',
  entered_by: USER_ID_TWO,
  locked_at: '2030-01-01T09:00:00.000Z',
  locked_by: USER_ID_TWO,
};

/** The money of the reader that finance has LOCKED. */
export const FINANCIAL_LOCKED: MockFinancial = {
  leg_id: LEG_MONEY_LOCKED,
  customer_rate_share: '30000.00',
  customer_currency: 'ZAR',
  transporter_cost: '25000.00',
  cost_currency: 'ZAR',
  usd_zar_rate: null,
  rate_date: null,
  rate_source: null,
  entered_by: USER_ID,
  locked_at: '2030-01-01T09:00:00.000Z',
  locked_by: USER_ID_TWO,
};

/** The money of the leg of the CLOSED load. */
export const FINANCIAL_CLOSED: MockFinancial = {
  leg_id: LEG_MONEY_CLOSED,
  customer_rate_share: '12000.00',
  customer_currency: 'ZAR',
  transporter_cost: '9000.00',
  cost_currency: 'ZAR',
  usd_zar_rate: null,
  rate_date: null,
  rate_source: null,
  entered_by: USER_ID,
  locked_at: null,
  locked_by: null,
};

/**
 * A leg of the money of the tests.
 *
 * @param id   the id of the leg
 * @param load the load that carries the leg
 * @param seq  the number of the leg
 * @returns the leg
 */
function moneyLeg(id: string, load: string, seq: number): MockLeg {
  return {
    id,
    load_id: load,
    seq,
    status: 'planned',
    delivery_date: '2030-01-01',
    vehicle_id: VEHICLE_ONE.id,
    transporter_id: TRANSPORTER_ONE.id,
    loading_address: 'E2E Test Loading Address',
    offloading_address: 'E2E Test Port',
    driver_id: null,
  };
}

/**
 * The load, the legs and the money of the tests - the load of the money
 * carries FOUR legs and the closed load carries one, so that the matrix of
 * the roles has something to read and something to hide.
 *
 * @returns the load, the legs and the rows of the money
 */
export function moneyFixtures(): {
  load: MockLoad;
  legs: MockLeg[];
  financials: MockFinancial[];
} {
  return {
    load: { ...LOAD_MONEY },
    legs: [
      moneyLeg(LEG_MONEY, LOAD_MONEY.id, 1),
      moneyLeg(LEG_MONEY_THEIRS, LOAD_MONEY.id, 2),
      moneyLeg(LEG_MONEY_LOCKED, LOAD_MONEY.id, 3),
      moneyLeg(LEG_MONEY_NEW, LOAD_MONEY.id, 4),
      moneyLeg(LEG_MONEY_CLOSED, LOAD_CLOSED.id, 1),
    ],
    financials: [
      { ...FINANCIAL_MINE },
      { ...FINANCIAL_THEIRS },
      { ...FINANCIAL_LOCKED },
      { ...FINANCIAL_CLOSED },
    ],
  };
}

/**
 * A fresh state of the fake.
 *
 * EVERY TEST GETS ITS OWN ROWS: the constants above are the SHAPE of the
 * rows, not the rows of this state.  A test that closes a load changes the
 * row in its own fake - and the next test must not find that load already
 * delivered, because the fake of a test is fresh and not the state of the
 * test before it.
 *
 * @returns the state
 */
export function freshState(): MockState {
  return {
    role: 'operations',
    active: true,
    loads: [{ ...LOAD_ONE }, { ...LOAD_TWO }, { ...LOAD_DRAFT }, { ...LOAD_CLOSED }],
    legs: [{ ...LEG_ONE }, { ...LEG_TWO }],
    vehicles: [{ ...VEHICLE_ONE }, { ...VEHICLE_TWO }],
    customers: [{ ...CUSTOMER_ONE }, { ...CUSTOMER_TWO }],
    contacts: [],
    podItems: [],
    transporters: [{ ...TRANSPORTER_ONE }, { ...TRANSPORTER_TWO }],
    drivers: [{ ...DRIVER_ONE }, { ...DRIVER_TWO }, { ...DRIVER_THREE }],
    milestones: [{ ...MILESTONE_ONE }],
    financials: [],
    overrides: [],
    financialReads: [],
    profileStatus: 200,
    patchChangesNoRow: false,
    patchRefusal: null,
    zeroRows: false,
    sessionExpiresIn: 86_400,
    pkceError: null,
    pkceFailure: null,
    signInError: null,
    pkceUserId: USER_ID_TWO,
    currentUserId: USER_ID,
    recoverCalls: [],
    logoutCalls: [],
    patchCalls: [],
    insertCalls: [],
    requests: [],
    postRefusal: null,
    postChangesNoRow: false,
    managementSwitchOff: false,
    readFailures: {},
    heldReadFailures: {},
    refreshCalls: [],
    pkceCalls: [],
    pkceBodies: [],
    userUpdates: 0,
    loadReads: 0,
    vehicleReads: 0,
    customerReads: 0,
    contactReads: 0,
    podItemReads: 0,
    holdLoads: null,
    holdLegs: null,
    holdVehicles: null,
    holdCustomers: null,
    holdContacts: null,
    holdPodItems: null,
    holdTransporters: null,
    holdTransporterVehicles: null,
    holdTransporterDrivers: null,
    holdWrites: null,
    todayOfSast: null,
    heldReads: 0,
    holdPickListTransporterId: null,
    holdPickListGate: null,
    heldPickLists: 0,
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
  if (table === 'customers') state.holdCustomers = gate;
  if (table === 'customer_contacts') state.holdContacts = gate;
  if (table === 'pod_checklist_items') state.holdPodItems = gate;
  if (table === 'transporters') state.holdTransporters = gate;
  if (table === 'transporter_vehicles') state.holdTransporterVehicles = gate;
  if (table === 'transporter_drivers') state.holdTransporterDrivers = gate;

  return () => {
    if (table === 'loads') state.holdLoads = null;
    if (table === 'legs') state.holdLegs = null;
    if (table === 'vehicles') state.holdVehicles = null;
    if (table === 'customers') state.holdCustomers = null;
    if (table === 'customer_contacts') state.holdContacts = null;
    if (table === 'pod_checklist_items') state.holdPodItems = null;
    if (table === 'transporters') state.holdTransporters = null;
    if (table === 'transporter_vehicles') state.holdTransporterVehicles = null;
    if (table === 'transporter_drivers') state.holdTransporterDrivers = null;

    release();
  };
}

/**
 * Holds the answer of the writes - the answer waits for the release of the
 * test.  A test uses it to prove that a button that is disabled while its
 * write is on its way does NOT write a second time.
 *
 * @param state the state of the fake
 * @returns the function that releases the answer
 */
export function holdWrites(state: MockState): () => void {
  let release = (): void => {};

  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });

  state.holdWrites = gate;

  return () => {
    state.holdWrites = null;

    release();
  };
}

/**
 * Holds the answer of the pick-list of ONE transporter - the trucks and the
 * drivers of that transporter wait for the release of the test.
 *
 * A test uses it to prove that a LATE answer of the transporter that was left
 * behind never reaches the lists of the form (S2): the answer of the
 * transporter that is chosen NOW must be the only one that is in the lists.
 *
 * @param state         the state of the fake
 * @param transporterId the id of the transporter whose answer is held
 * @returns the function that releases the answer
 */
export function holdPickList(state: MockState, transporterId: string): () => void {
  let release = (): void => {};

  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });

  state.holdPickListTransporterId = transporterId;
  state.holdPickListGate = gate;

  return () => {
    state.holdPickListTransporterId = null;
    state.holdPickListGate = null;

    release();
  };
}

/**
 * Waits for the release of the test when the pick-list of the transporter of
 * the query is held.
 *
 * A query that is NOT filtered on a transporter - the registrations of the
 * trucks of the legs, for instance - is never held: it is not a pick-list.
 *
 * @param state       the state of the fake
 * @param transporter the id of the transporter of the query - null when the
 *                    query carries none
 * @returns nothing
 */
async function holdPickListOf(state: MockState, transporter: string | null): Promise<void> {
  if (transporter === null) return;
  if (state.holdPickListGate === null) return;

  // THE CASE OF THE LETTERS - the column uuid of PostgreSQL compares the ids
  // without the case of their letters: the pick-list of the transporter of the
  // query is the pick-list of that transporter and not of another one that
  // carries the same id in another case.
  if (!sameId(state.holdPickListTransporterId, transporter)) return;

  const gate = state.holdPickListGate;

  state.heldPickLists += 1;

  await gate;
}

/**
 * The fake session of a fake user.
 *
 * @param state  the state of the fake
 * @param userId the id of the user of the session
 * @param email  the e-mail of the user of the session
 * @returns the session
 */
function fakeSession(
  state: MockState,
  userId: string = USER_ID,
  email: string = USER_ID === userId ? USER_EMAIL : USER_EMAIL_TWO,
): Record<string, unknown> {
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + state.sessionExpiresIn;

  const encode = (value: unknown): string =>
    Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');

  const header = encode({ alg: 'HS256', typ: 'JWT' });
  const payload = encode({
    sub: userId,
    aud: 'authenticated',
    role: 'authenticated',
    email,
    iat: now,
    exp: expiresAt,
  });

  return {
    access_token: `${header}.${payload}.fake-signature-not-real`,
    token_type: 'bearer',
    expires_in: state.sessionExpiresIn,
    expires_at: expiresAt,
    refresh_token: 'fake-refresh-token',
    user: {
      id: userId,
      aud: 'authenticated',
      role: 'authenticated',
      email,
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
 * The "sub" of the token of a call - the id of the user whose session it is.
 *
 * @param authorization the value of the Authorization header - null when
 *                       there was none
 * @returns the id of the user, or null when the header carries no token
 */
export function subOf(authorization: string | null): string | null {
  if (!authorization) return null;

  const token = authorization.replace(/^Bearer\s+/i, '');
  const part = token.split('.')[1];

  if (!part) return null;

  try {
    const payload = JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as {
      sub?: unknown;
    };

    return typeof payload.sub === 'string' ? payload.sub : null;
  } catch {
    return null;
  }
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
 * Whether two ids are the same id.
 *
 * THE UUID OF POSTGRES DOES NOT CARE ABOUT THE CASE
 *   The column uuid of PostgreSQL compares the ids without the case of their
 *   letters: '11111111-1111-4111-8111-0000000000a6' and
 *   '11111111-1111-4111-8111-0000000000A6' are ONE id and not two.  The fake
 *   compares the ids of its rows and the ids of the calls in the same way, so
 *   a deep link that carries the id in upper case finds the row that it is
 *   the link of - like the database and not like a string.
 *
 * @param left  the id of the row
 * @param right the id of the call
 * @returns true when they are the same id
 */
function sameId(left: unknown, right: unknown): boolean {
  if (typeof left !== 'string' || typeof right !== 'string') return false;

  return left.toLowerCase() === right.toLowerCase();
}

/**
 * Whether a list of ids holds an id.
 *
 * THE CASE OF THE LETTERS
 *   The ids of a query and the ids of the rows are compared without the case
 *   of their letters, exactly like the column uuid of PostgreSQL does: the
 *   list of the ids of a query ("in.(a,b)") holds an id when it holds it
 *   without the case of its letters.
 *
 * @param ids  the ids of the query
 * @param id   the id of the row
 * @returns true when the list holds the id
 */
function includesId(ids: readonly string[], id: unknown): boolean {
  return ids.some((candidate) => sameId(candidate, id));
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
  const request = route.request();
  const url = new URL(request.url());
  const path = url.pathname;

  if (path === '/auth/v1/token') {
    const grant = url.searchParams.get('grant_type') ?? '';

    // The refresh of the token - the SDK asks for it when the session is
    // about to expire (C2).  The call is recorded, so that the test may prove
    // that the token really was refreshed.
    if (grant === 'refresh_token') {
      state.refreshCalls.push(url.toString());

      const refreshed = fakeSession(state, state.currentUserId);

      state.currentUserId = state.currentUserId;

      await json(route, 200, refreshed);

      return;
    }

    // The exchange of the code of the reset - the flow of PKCE (K1, K3, K5).
    if (grant === 'pkce') {
      state.pkceCalls.push(url.toString());

      // The BODY of the exchange is recorded too: it carries the code of the
      // link and the code VERIFIER that the browser sent.  A test may then
      // prove that the verifier really came from THIS browser (K1) - the
      // storage of the browser is NOT read for that, because the SDK deletes
      // the verifier as soon as the exchange is answered and a read of it
      // races the SDK.
      let body: { auth_code?: unknown; code_verifier?: unknown } = {};

      try {
        body = JSON.parse(request.postData() ?? '{}') as typeof body;
      } catch {
        body = {};
      }

      state.pkceBodies.push({
        authCode: typeof body.auth_code === 'string' ? body.auth_code : null,
        codeVerifier: typeof body.code_verifier === 'string' ? body.code_verifier : null,
      });

      if (state.pkceError) {
        await json(route, 400, {
          code: 'flow_state_expired',
          error: state.pkceError,
          msg: state.pkceError,
        });

        return;
      }

      // THE NETWORK IS BROKEN - the exchange never reaches the server (K6)
      if (state.pkceFailure === 'abort') {
        await route.abort('failed');

        return;
      }

      if (state.pkceFailure === 'server') {
        await json(route, 503, { message: 'the server is busy', code: 'XX000' });

        return;
      }

      // THE SESSION OF THE OTHER USER (N2b) - the session of the browser is
      // SHARED by the tabs: the exchange of another tab takes the session of
      // the user of that link.
      state.currentUserId = state.pkceUserId;

      await json(route, 200, fakeSession(state, state.pkceUserId));

      return;
    }

    // The sign in with the password - the fake user of the tests.
    if (state.signInError) {
      await json(route, 401, {
        code: 'invalid_credentials',
        error_code: 'invalid_credentials',
        message: state.signInError,
        msg: state.signInError,
      });

      return;
    }

    state.currentUserId = USER_ID;

    await json(route, 200, fakeSession(state, USER_ID));

    return;
  }

  if (path === '/auth/v1/recover') {
    // The link of the reset of the password - the call is recorded, so that a
    // test may prove that the link was asked for (N2b).
    state.recoverCalls.push(url.toString());

    await json(route, 200, {});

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
    // The new password - the write of the user (K1).
    if (request.method() === 'PUT') {
      state.userUpdates += 1;
    }

    // The user of the session that the browser holds - never the user of
    // another one.
    await json(route, 200, fakeSession(state, state.currentUserId).user);

    return;
  }

  await json(route, 404, { message: 'not found', code: '404' });
}

/**
 * The failure of a read that was HELD - the answer of a read that waited for
 * the release of the test may END with an error.
 *
 * THE FAILURE IS AT THE MOMENT OF THE RELEASE
 *   A read that is broken before it is held never reaches the gate: the
 *   failure of a held read happens when the test releases it, and that is the
 *   moment of the answer that comes late.
 *
 * @param route the way of the browser
 * @param state the state of the fake
 * @param table the table that was read
 * @returns true when the answer was the failure
 */
async function answerHeldFailure(route: Route, state: MockState, table: string): Promise<boolean> {
  const failure = state.heldReadFailures[table];

  if (failure === undefined) return false;

  await json(route, failure, {
    code: 'XX000',
    message: 'the fake database is broken',
    details: null,
    hint: null,
  });

  return true;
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

  // THE BODY OF A WRITE - the fields that the browser sent.
  let body: unknown = {};

  if (request.method() !== 'GET') {
    try {
      body = JSON.parse(request.postData() ?? '{}') as unknown;
    } catch {
      body = null;
    }
  }

  // EVERY REQUEST IS RECORDED - with its method, its table, its query and its
  // body.  The log is the proof that NO delete ever left the browser and that
  // the body of a write is EXACTLY the body that the interface built.
  state.requests.push({
    method: request.method(),
    table,
    query: url.search,
    body,
    prefer: request.headers()['prefer'] ?? null,
  });

  // A READ THAT IS BROKEN - the table and the status of the answer.  A read
  // that is broken is an ERROR and never an empty list.
  const failure = state.readFailures[table];

  if (request.method() === 'GET' && failure !== undefined) {
    await json(route, failure, {
      code: 'XX000',
      message: 'the fake database is broken',
      details: null,
      hint: null,
    });

    return;
  }

  if (request.method() === 'POST') {
    // EVERY insert is recorded - with the header that carries the session and
    // with the body that the browser sent.  A test may then prove that the
    // client sent ONLY the fields that belong to it.
    state.insertCalls.push({
      table,
      url: request.url(),
      authorization: request.headers()['authorization'] ?? null,
      sub: subOf(request.headers()['authorization'] ?? null),
      body,
    });

    if (state.holdWrites) {
      state.heldReads += 1;
      await state.holdWrites;
    }

    // The refusal of the server - the answer is shown UNCHANGED.
    if (state.postRefusal) {
      await json(route, 409, {
        code: 'P0001',
        message: state.postRefusal,
        details: null,
        hint: null,
      });

      return;
    }

    // An insert that changed NO row: the server answers 200 with an empty
    // list - the interface must not call that a success.
    if (state.postChangesNoRow) {
      await json(route, 200, []);

      return;
    }

    // THE MONEY OF A LEG - the server stamps the caller and refuses a leg
    // that already carries a row of money.
    if (table === 'leg_financials') {
      await insertFinancial(
        route,
        state,
        body,
        subOf(request.headers()['authorization'] ?? null),
      );

      return;
    }

    // THE GRANT OF THE GIT - the server stamps the snapshot of the policy,
    // the maker and the moment, and it refuses a client that names them.
    if (table === 'git_overrides') {
      await insertOverride(
        route,
        state,
        body,
        subOf(request.headers()['authorization'] ?? null),
      );

      return;
    }

    // THE TABLES OF UI-5 - the transporters, the trucks and the drivers.  The
    // server owns the maker and the moment of the row and the workflow of the
    // transporter, the RLS refuses the roles that may not write and the
    // unique indexes and the checks of the database refuse the rows that it
    // may not hold.
    if (
      table === 'transporters' ||
      table === 'transporter_vehicles' ||
      table === 'transporter_drivers'
    ) {
      await insertOfUi5(
        route,
        state,
        table,
        body,
        subOf(request.headers()['authorization'] ?? null),
        request.headers()['prefer'] ?? null,
      );

      return;
    }

    // THE TABLES OF UI-4b - the customers, the contacts and the checklist.
    // The server owns the maker and the moment of the row, the RLS refuses
    // the roles that may not write and the checks of the database refuse the
    // rows that it may not hold.
    if (table === 'customers' || table === 'customer_contacts' || table === 'pod_checklist_items') {
      await insertOfUi4b(
        route,
        state,
        table,
        body,
        subOf(request.headers()['authorization'] ?? null),
        request.headers()['prefer'] ?? null,
      );

      return;
    }

    await json(route, 201, [insertedRow(table, body, state)]);

    return;
  }

  if (request.method() === 'DELETE') {
    // NOTHING IS EVER DELETED - the interface has no delete at all.
    await json(route, 405, {
      code: 'P0001',
      message: 'refused: the row may not be deleted',
      details: null,
      hint: null,
    });

    return;
  }

  if (request.method() === 'PATCH') {
    // EVERY write is recorded - with the header that carries the session.
    // A test may then prove that NO write was sent at all (D1, D2).
    state.patchCalls.push({
      table,
      url: request.url(),
      authorization: request.headers()['authorization'] ?? null,
      sub: subOf(request.headers()['authorization'] ?? null),
      body,
    });

    if (state.holdWrites) {
      state.heldReads += 1;
      await state.holdWrites;
    }

    // The refusal of the server - the GIT invariant (C4).  The message of the
    // server is shown UNCHANGED, so the fake answers it as PostgREST does.
    if (state.patchRefusal) {
      await json(route, 409, {
        code: 'P0001',
        message: state.patchRefusal,
        details: null,
        hint: null,
      });

      return;
    }

    // A write that changed NO row: the server answers 200 with an empty
    // list - the interface must not call it a success (S3).
    if (state.patchChangesNoRow) {
      await json(route, 200, []);

      return;
    }

    const payload = (body ?? {}) as Record<string, unknown>;

    // THE TABLES OF UI-5 - the transporters, the trucks and the drivers.  A
    // write that matched no row answers 200 with an empty list, the guard of
    // finance refuses the business fields of a transporter and the GIT check
    // refuses the policy of a truck that carries a leg.
    if (
      table === 'transporters' ||
      table === 'transporter_vehicles' ||
      table === 'transporter_drivers'
    ) {
      await patchOfUi5(
        route,
        state,
        table,
        id,
        payload,
        subOf(request.headers()['authorization'] ?? null),
        request.headers()['prefer'] ?? null,
      );

      return;
    }

    // THE TABLES OF UI-4b - the customers, the contacts and the checklist.
    // The RLS refuses the roles that may not write, the checks of the
    // database refuse the rows that it may not hold and a write that matched
    // no row answers 200 with an empty list.
    if (table === 'customers' || table === 'customer_contacts' || table === 'pod_checklist_items') {
      await patchOfUi4b(
        route,
        state,
        table,
        id,
        payload,
        subOf(request.headers()['authorization'] ?? null),
        request.headers()['prefer'] ?? null,
      );

      return;
    }

    // THE MONEY OF A LEG - the guard of the database: a row that finance has
    // locked may not be changed by operations, and the refusal of the server
    // is shown UNCHANGED.
    if (table === 'leg_financials') {
      await patchFinancial(
        route,
        state,
        url,
        payload,
        subOf(request.headers()['authorization'] ?? null),
      );

      return;
    }

    if (table === 'leg_milestones') {
      const row = state.milestones.find((candidate) => sameId(candidate.id, id));

      if (!row) {
        await json(route, 200, []);

        return;
      }

      row.milestone_type = (payload.milestone_type as string) ?? row.milestone_type;
      row.occurred_at = (payload.occurred_at as string) ?? row.occurred_at;
      row.comment = (payload.comment as string) ?? row.comment;

      await json(route, 200, [row]);

      return;
    }

    const rows = table === 'loads' ? state.loads : state.legs;
    const row = rows.find((candidate) => sameId(candidate.id, id));

    if (!row) {
      await json(route, 200, []);

      return;
    }

    // THE FILTER OF THE STATUS - a write that may touch a DRAFT row only
    // carries "status=eq.draft" in the address of the call, and the fake
    // keeps that rule: the row is written ONLY when it IS a draft.  A write
    // that matched no row answers 200 with an empty list and the body is NOT
    // applied - the row of the fake stays as it is (S4).
    const statusFilter = url.searchParams.get('status');

    if (statusFilter === 'eq.draft' && row.status !== 'draft') {
      await json(route, 200, []);

      return;
    }

    // THE LOCK OF A CLOSED ROW - a delivered or a cancelled row may be
    // changed by MANAGEMENT only, with the switch on and with a fresh reason.
    // The words of the refusals are the words of the database.
    if (row.status === 'delivered' || row.status === 'cancelled') {
      const what = table === 'loads' ? 'load' : 'leg';
      const role = roleOfCaller(state, subOf(request.headers()['authorization'] ?? null));

      // A closed row may never be reopened - not even by management.
      if (payload.status !== undefined && payload.status !== row.status) {
        await json(route, 409, {
          code: 'P0001',
          message: `the ${what} ${row.id} is ${row.status} and may not be reopened`,
          details: null,
          hint: null,
        });

        return;
      }

      // Only management may change a closed row.
      if (role !== 'management') {
        await json(route, 409, {
          code: 'P0001',
          message: `the ${what} ${row.id} is ${row.status} and may not be changed by ${role}`,
          details: null,
          hint: null,
        });

        return;
      }

      // The switch of the management is off - the row is closed for ever.
      if (state.managementSwitchOff) {
        await json(route, 409, {
          code: 'P0001',
          message: `the ${what} ${row.id} is ${row.status} and management may not change it (the switch is off)`,
          details: null,
          hint: null,
        });

        return;
      }

      // The reason is write only and it is needed for EVERY change.
      if (!visibleReasonOf(textOf(payload.edit_reason))) {
        await json(route, 409, {
          code: 'P0001',
          message: `the edit of the ${what} ${row.id} needs a reason`,
          details: null,
          hint: null,
        });

        return;
      }
    }

    // THE FIELDS THAT WERE WRITTEN ARE APPLIED - the closing of a record
    // sends only the status and the edit of the fields of BE-1 sends the
    // fields of BE-1, and the row of the fake carries what was written: a
    // read after a write is honest.
    applyWritten(
      row as unknown as Record<string, unknown>,
      payload,
      table === 'loads' ? WRITABLE_LOAD_COLUMNS : WRITABLE_LEG_COLUMNS,
    );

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

    // The row of the caller - the second user of the fake project is
    // MANAGEMENT, the first one is the role of the state of the test.  The
    // column uuid of PostgreSQL compares the ids without the case of their
    // letters.
    const role = sameId(state.currentUserId, USER_ID_TWO) ? ROLE_TWO : state.role;

    await json(route, 200, [{ role, active: state.active }]);

    return;
  }

  if (table === 'loads') {
    // The answer waits for the release of the test - the read is still on
    // its way while the user signs out (M2).
    if (state.holdLoads) {
      state.heldReads += 1;
      await state.holdLoads;

      // THE HELD READ MAY END WITH AN ERROR.
      if (await answerHeldFailure(route, state, table)) return;
    }

    // THE BODY OF THE ANSWER - the rows that the reader asked for.
    let body: unknown;

    if (state.zeroRows) {
      body = [];
    } else if (id) {
      const row = state.loads.find((candidate) => sameId(candidate.id, id));

      body = row ? [row] : [];
    } else {
      body = state.loads;
    }

    await json(route, 200, body);

    // EVERY read of the list is counted: a test may prove that a render
    // really happened while the pop-up was open (C3, C4, C5).
    //
    // THE COUNT IS THE COUNT OF THE ANSWERED READS
    //   The read is counted when its answer has LEFT the server and not when
    //   it was asked for: a test that waits for the count and that looks at
    //   the screen after it looks at the screen of THAT answer - and not at
    //   the screen that was there before it (C6).
    state.loadReads += 1;

    return;
  }

  if (table === 'legs') {
    if (state.holdLegs) {
      state.heldReads += 1;
      await state.holdLegs;

      // THE HELD READ MAY END WITH AN ERROR.
      if (await answerHeldFailure(route, state, table)) return;
    }

    const loadId = idOf(url.searchParams.get('load_id'));
    const rows = state.legs.filter((leg) => !loadId || sameId(leg.load_id, loadId));

    await json(route, 200, rows);

    return;
  }

  if (table === 'transporter_vehicles') {
    if (state.holdVehicles) {
      state.heldReads += 1;
      await state.holdVehicles;

      // THE HELD READ MAY END WITH AN ERROR - and the error that comes late
      // paints nothing (G1).
      if (await answerHeldFailure(route, state, table)) return;
    }

    // THE ANSWER OF UI-5 MAY BE LATE - a test holds it and lets the reader go
    // away.
    if (state.holdTransporterVehicles) {
      state.heldReads += 1;
      await state.holdTransporterVehicles;

      if (await answerHeldFailure(route, state, table)) return;
    }

    // THE LIST OF THE TRUCKS - "id=eq.<id>" is ONE id and "id=in.(<a>,<b>)"
    // is the list of the ids of the query.  EVERY id of the list is used and
    // every id is compared without the case of its letters, exactly like the
    // column uuid of PostgreSQL does: a truck of the list is a truck of the
    // list and not a truck whose id is PART of the id of another one.
    const wanted = idsOf(url.searchParams.get('id'));
    const transporter = idOf(url.searchParams.get('transporter_id'));
    const role = roleOfCaller(state, subOf(request.headers()['authorization'] ?? null));

    // THE RLS OF THE READ - a row that the role may not read is not there.
    if (!READ_ROLES_OF_UI5.includes(role)) {
      await json(route, 200, []);

      return;
    }

    // THE WINDOW OF THE GIT - "git_expiry=gte.<day>" and "git_expiry=lte.<day>"
    // are the two ends of the window of the next thirty days and BOTH ends are
    // inside it.  A row without an expiry is never in the window.
    const window = windowOfTheGit(url.searchParams.getAll('git_expiry'));

    // THE ANSWER OF THE PICK-LIST MAY BE LATE - a test holds it (S2).
    await holdPickListOf(state, transporter);

    // the list of the trucks is FILTERED on the transporter - the trucks of
    // another transporter are never in it
    const rows = orderedBy(
      state.vehicles.filter(
        (vehicle) =>
          (wanted.length === 0 || includesId(wanted, vehicle.id)) &&
          (!transporter || sameId(vehicle.transporter_id, transporter)) &&
          isInsideTheWindow(vehicle, window),
      ),
      url.searchParams.get('order'),
      (vehicle, column) => valueOfTheTruck(vehicle, column),
    );

    // THE TRANSPORTER OF THE TRUCK - the list of the GIT shows the name of the
    // transporter of every truck.  The browser asks for it as an embedded
    // resource and the fake answers it.
    const withTransporter = withTheTransporterOfEveryTruck(
      state,
      rows,
      url.searchParams.get('select'),
    );

    // THE ANSWER GOES OUT NOW - a test may prove that the late answer has
    // left the server.
    await json(route, 200, withTransporter);

    // THE COUNT IS THE COUNT OF THE ANSWERED READS
    //   The read of the trucks is counted when its answer has LEFT the server
    //   and not when it was asked for: a test that waits for the count and
    //   that looks at the screen after it looks at the screen of THAT answer
    //   - and not at the screen that was there before it (C6).
    state.vehicleReads += 1;

    return;
  }

  if (table === 'transporter_drivers') {
    const transporter = idOf(url.searchParams.get('transporter_id'));
    const role = roleOfCaller(state, subOf(request.headers()['authorization'] ?? null));

    // THE ANSWER OF UI-5 MAY BE LATE - a test holds it and lets the reader go
    // away.
    if (state.holdTransporterDrivers) {
      state.heldReads += 1;
      await state.holdTransporterDrivers;

      if (await answerHeldFailure(route, state, table)) return;
    }

    // THE RLS OF THE READ - hermes does not read the drivers.
    if (!READ_ROLES_OF_UI5_DRIVERS.includes(role)) {
      await json(route, 200, []);

      return;
    }

    // THE ANSWER OF THE PICK-LIST MAY BE LATE - a test holds it (S2).
    await holdPickListOf(state, transporter);

    // the list of the drivers is FILTERED on the transporter - the drivers of
    // another transporter are never in it
    const rows = orderedBy(
      state.drivers.filter(
        (driver) => !transporter || sameId(driver.transporter_id, transporter),
      ),
      url.searchParams.get('order'),
      (driver, column) => valueOfTheDriver(driver, column),
    );

    await json(route, 200, rows);

    return;
  }

  if (table === 'customers') {
    // THE ANSWER MAY BE LATE - a test holds it and lets the reader go away.
    if (state.holdCustomers) {
      state.heldReads += 1;
      await state.holdCustomers;

      if (await answerHeldFailure(route, state, table)) return;
    }

    // THE LIST OF THE CUSTOMERS - the name first and the id after it.  The
    // column uuid of PostgreSQL compares the ids without the case of their
    // letters, and the order of the id is the order of the id.
    const rows = state.customers
      .filter((customer) => !id || sameId(customer.id, id))
      .slice()
      .sort((left, right) => {
        const byName = (left.name ?? '').localeCompare(right.name ?? '');

        if (byName !== 0) return byName;

        return left.id.localeCompare(right.id);
      });

    await json(route, 200, rows);

    state.customerReads += 1;

    return;
  }

  if (table === 'customer_contacts') {
    if (state.holdContacts) {
      state.heldReads += 1;
      await state.holdContacts;

      if (await answerHeldFailure(route, state, table)) return;
    }

    // THE CONTACTS OF ONE CUSTOMER - the primary one first, then the full
    // name and the id.
    const customerId = idOf(url.searchParams.get('customer_id'));

    const rows = state.contacts
      .filter((contact) => !customerId || sameId(contact.customer_id, customerId))
      .slice()
      .sort((left, right) => {
        if (left.is_primary !== right.is_primary) return left.is_primary ? -1 : 1;

        const byName = left.full_name.localeCompare(right.full_name);

        if (byName !== 0) return byName;

        return left.id.localeCompare(right.id);
      });

    await json(route, 200, rows);

    state.contactReads += 1;

    return;
  }

  if (table === 'pod_checklist_items') {
    if (state.holdPodItems) {
      state.heldReads += 1;
      await state.holdPodItems;

      if (await answerHeldFailure(route, state, table)) return;
    }

    // THE CHECKLIST OF ONE CUSTOMER - the display order first and the id
    // after it.
    const customerId = idOf(url.searchParams.get('customer_id'));

    const rows = state.podItems
      .filter((item) => !customerId || sameId(item.customer_id, customerId))
      .slice()
      .sort((left, right) => {
        if (left.display_order !== right.display_order) {
          return left.display_order - right.display_order;
        }

        return left.id.localeCompare(right.id);
      });

    await json(route, 200, rows);

    state.podItemReads += 1;

    return;
  }

  if (table === 'transporters') {
    // THE ANSWER MAY BE LATE - a test holds it and lets the reader go away.
    if (state.holdTransporters) {
      state.heldReads += 1;
      await state.holdTransporters;

      if (await answerHeldFailure(route, state, table)) return;
    }

    const wanted = idsOf(url.searchParams.get('id'));
    const role = roleOfCaller(state, subOf(request.headers()['authorization'] ?? null));

    // THE RLS OF THE READ - a row that the role may not read is not there: the
    // answer is 200 with an empty list and NEVER a refusal.
    if (!READ_ROLES_OF_UI5.includes(role)) {
      await json(route, 200, []);

      return;
    }

    // THE LIST OF THE TRANSPORTERS - the order of the query of the browser.
    const rows = orderedBy(
      state.transporters.filter(
        (transporter) => wanted.length === 0 || includesId(wanted, transporter.id),
      ),
      url.searchParams.get('order'),
      (transporter, column) => valueOfTheTransporter(transporter, column),
    );

    await json(route, 200, rows);

    return;
  }

  if (table === 'leg_milestones') {
    const legId = idOf(url.searchParams.get('leg_id'));
    const rows = state.milestones.filter((row) => !legId || sameId(row.leg_id, legId));

    await json(route, 200, rows);

    return;
  }

  if (table === 'leg_financials') {
    // THE MATRIX OF THE READ - the RLS of the database, answered by the fake:
    // finance and management read EVERY row, operations reads ONLY the rows
    // that it entered itself and administration reads NOTHING at all.
    state.financialReads.push(request.url());

    const sub = subOf(request.headers()['authorization'] ?? null);
    const role = roleOfCaller(state, sub);

    if (role === 'administration') {
      await json(route, 200, []);

      return;
    }

    const wanted = idsOf(url.searchParams.get('leg_id'));

    const rows = state.financials.filter((row) => {
      if (wanted.length > 0 && !includesId(wanted, row.leg_id)) return false;

      // THE OWNERSHIP - the column uuid of PostgreSQL compares the ids without
      // the case of their letters: the row of the caller is the row of the
      // caller and not of another one that carries the same id in another
      // case.
      if (role === 'operations') return sameId(row.entered_by, sub);

      return true;
    });

    await json(route, 200, rows);

    return;
  }

  if (table === 'git_overrides') {
    // THE RLS OF THE DATABASE - the four office roles read the history and
    // the roles that get no interface read NOTHING at all.
    const role = roleOfCaller(state, subOf(request.headers()['authorization'] ?? null));

    if (!OFFICE_ROLES.includes(role)) {
      await json(route, 200, []);

      return;
    }

    const wanted = idsOf(url.searchParams.get('leg_id'));

    const rows = state.overrides.filter(
      (row) => wanted.length === 0 || includesId(wanted, row.leg_id),
    );

    await json(route, 200, rows);

    return;
  }

  await json(route, 200, []);
}

/**
 * The row that the database makes of an insert.
 *
 * THE SERVER OWNS THE ID, THE LOADCON AND THE STATUS
 *   The fake issues the loadcon of a load and forces the status to 'draft' -
 *   the client may not send them and the row of the fake proves that the
 *   client did not.
 *
 * THE FAKE KEEPS WHAT WAS WRITTEN
 *   The row carries the fields that were written - the fields of BE-1 of a
 *   load, the transporter, the addresses and the driver of a leg - so that a
 *   read after the insert is honest.
 *
 * @param table the table that was written
 * @param body  the body of the insert
 * @param state the state of the fake
 * @returns the row
 */
function insertedRow(table: string, body: unknown, state: MockState): Record<string, unknown> {
  const payload = (body ?? {}) as Record<string, unknown>;

  if (table === 'loads') {
    const row: MockLoad = {
      id: INSERTED_LOAD_ID,
      loadcon: 'E2E-MOCK-9999',
      kind: (payload.kind as string) ?? 'LC',
      status: 'draft',
      notes: (payload.notes as string) ?? null,
      load_value_zar: (payload.load_value_zar as string) ?? null,
      // THE FIELDS OF BE-1 THAT WERE WRITTEN - they are on the row that the
      // screen reads again.
      customer_reference: (payload.customer_reference as string) ?? null,
      customer_request_details: (payload.customer_request_details as string) ?? null,
      commercial_requirements: (payload.commercial_requirements as string) ?? null,
      depot: (payload.depot as string) ?? null,
      controller: (payload.controller as string) ?? null,
      loadcon_sent_to_transporter_at: (payload.loadcon_sent_to_transporter_at as string) ?? null,
      loadcon_sent_to_customer_at: (payload.loadcon_sent_to_customer_at as string) ?? null,
    };

    state.loads = [row, ...state.loads];

    return { ...row };
  }

  if (table === 'legs') {
    const row: MockLeg = {
      id: INSERTED_LEG_ID,
      load_id: (payload.load_id as string) ?? '',
      seq: (payload.seq as number) ?? null,
      status: 'planned',
      delivery_date: (payload.delivery_date as string) ?? null,
      vehicle_id: (payload.vehicle_id as string) ?? null,
      // THE TRANSPORTER, THE ADDRESSES AND THE DRIVER THAT WERE WRITTEN -
      // they are on the row that the screen reads again.
      transporter_id: (payload.transporter_id as string) ?? null,
      loading_address: (payload.loading_address as string) ?? null,
      offloading_address: (payload.offloading_address as string) ?? null,
      driver_id: (payload.driver_id as string) ?? null,
    };

    state.legs = [...state.legs, row];

    return { ...row };
  }

  const row: MockMilestone = {
    id: INSERTED_MILESTONE_ID,
    leg_id: (payload.leg_id as string) ?? null,
    milestone_type: (payload.milestone_type as string) ?? null,
    occurred_at: (payload.occurred_at as string) ?? null,
    comment: (payload.comment as string) ?? null,
    created_at: '2030-01-01T00:00:00.000Z',
  };

  state.milestones = [...state.milestones, row];

  return { ...row };
}

/**
 * The roles that read the office data - the four office roles.
 */
const OFFICE_ROLES = ['finance', 'administration', 'operations', 'management'];

/**
 * The characters that the server strips of a reason - the whitespace of every
 * kind and the characters that are invisible and no whitespace at all.
 *
 * THE LIST OF THE SERVER, EXACTLY
 *   supabase/migrations/20261122100400_pr3_review_r1.sql:73-92
 */
const INVISIBLE_CHARACTERS =
  /[\s\u00a0\u0085\u1680\u2000-\u200b\u2028\u2029\u202f\u205f\u3000\ufeff\u2060\u180e\u200c\u200d\u00ad]/g;

/**
 * The visible characters of a text - the whitespace and the invisible
 * characters are gone.
 *
 * @param text the text
 * @returns the visible characters
 */
function visibleTextOf(text: string | null): string {
  return (text ?? '').replace(INVISIBLE_CHARACTERS, '');
}

/**
 * The rule of the reason of the server - ten visible characters and a letter
 * or a digit.
 *
 * @param text the text
 * @returns true when the text is a reason
 */
function visibleReasonOf(text: string | null): boolean {
  const visible = visibleTextOf(text);

  return [...visible].length >= 10 && /[\p{L}\p{N}]/u.test(visible);
}

/**
 * The INSERT of a grant of the GIT.
 *
 * THE RLS OF THE DATABASE
 *   Only MANAGEMENT may grant: an insert of another role is refused with 403
 *   and the code of the permission of PostgreSQL (42501) - the refusal comes
 *   before the checks of the body (S8).
 *
 * THE SERVER OWNS THE SNAPSHOT AND THE VOIDING
 *   The policy, the cover, the expiry, the maker, the moment and the fields of
 *   the voiding belong to the server - a client that names them is refused
 *   with the words of the database.
 *
 * THE REASON OF THE GRANT
 *   The rule of the server: ten visible characters and a letter or a digit.
 *
 * THE ROW OF THE FAKE
 *   The grant is a row of the state of the fake: a read after the write is
 *   honest and the history of the leg carries the grant that was made.
 *
 * @param route the way of the browser
 * @param state the state of the fake
 * @param body  the body of the insert
 * @param sub   the id of the user whose session wrote
 */
async function insertOverride(
  route: Route,
  state: MockState,
  body: unknown,
  sub: string | null,
): Promise<void> {
  const payload = (body ?? {}) as Record<string, unknown>;

  // THE RLS OF THE DATABASE - ONLY MANAGEMENT MAY GRANT (S8).
  //
  //   The grant of a GIT override is the work of management alone.  The policy
  //   of the database refuses an insert of another role with 403 and the code
  //   of the permission of PostgreSQL (42501) - and the refusal comes BEFORE
  //   the checks of the body, because the database never lets a row that the
  //   role may not write into the table.
  //
  //   The client hides the button that grants from the roles that may not
  //   grant: the refusal of the database is the LAST wall and the fake builds
  //   it, so that a test may prove that the wall is there.
  if (roleOfCaller(state, sub) !== ROLE_TWO) {
    await json(route, 403, {
      code: '42501',
      message: 'new row violates row-level security policy for table "git_overrides"',
      details: null,
      hint: null,
    });

    return;
  }

  // THE SERVER OWNS THE SNAPSHOT AND THE VOIDING - the client may not name
  // them, not even with an empty value.
  for (const key of [
    'id',
    'created_by',
    'created_at',
    'granted_policy_number',
    'granted_cover_limit_zar',
    'granted_policy_expiry',
    'voided_at',
    'voided_reason',
  ]) {
    if (!Object.prototype.hasOwnProperty.call(payload, key)) continue;

    await json(route, 409, {
      code: 'P0001',
      message: 'refused: the granted values of the override belong to the server',
      details: null,
      hint: null,
    });

    return;
  }

  // THE REASON - the two checks of the server.
  const reason = textOf(payload.reason) ?? '';

  if ([...visibleTextOf(reason)].length < 10) {
    await json(route, 409, {
      code: '23514',
      message: 'new row for relation "git_overrides" violates check constraint "git_overrides_reason_length_check"',
      details: null,
      hint: null,
    });

    return;
  }

  if (!/[\p{L}\p{N}]/u.test(visibleTextOf(reason))) {
    await json(route, 409, {
      code: '23514',
      message: 'new row for relation "git_overrides" violates check constraint "git_overrides_reason_alnum_check"',
      details: null,
      hint: null,
    });

    return;
  }

  const leg = state.legs.find((candidate) => sameId(candidate.id, payload.leg_id));

  if (!leg) {
    await json(route, 409, {
      code: 'P0001',
      message: 'refused: the leg of the grant is unknown',
      details: null,
      hint: null,
    });

    return;
  }

  const vehicleId = (textOf(payload.granted_vehicle_id) ?? leg.vehicle_id) as string | null;
  const vehicle = state.vehicles.find((candidate) => sameId(candidate.id, vehicleId));

  if (!vehicle) {
    await json(route, 409, {
      code: 'P0001',
      message: 'refused: the truck of the grant is unknown',
      details: null,
      hint: null,
    });

    return;
  }

  if (leg.transporter_id && !sameId(vehicle.transporter_id, leg.transporter_id)) {
    await json(route, 409, {
      code: 'P0001',
      message: 'refused: the truck of the grant belongs to another transporter',
      details: null,
      hint: null,
    });

    return;
  }

  const load = state.loads.find((candidate) => sameId(candidate.id, leg.load_id));

  const row: MockOverride = {
    id: INSERTED_OVERRIDE_ID,
    leg_id: leg.id,
    reason,
    granted_vehicle_id: vehicle.id,
    // THE MONEY IS TEXT - the value that was typed, never a number.
    granted_value_zar:
      textOf(payload.granted_value_zar) ??
      (load?.load_value_zar === null || load?.load_value_zar === undefined
        ? null
        : textOf(load.load_value_zar)),
    granted_delivery_date: textOf(payload.granted_delivery_date) ?? leg.delivery_date,
    // THE SERVER STAMPS THE SNAPSHOT OF THE POLICY
    granted_policy_number: 'E2E-POL-UI3',
    granted_cover_limit_zar: '100000.00',
    granted_policy_expiry: '2031-01-01',
    // A grant is never born voided.
    voided_at: null,
    voided_reason: null,
    created_by: sub,
    created_at: '2026-12-02T08:00:00.000Z',
  };

  state.overrides = [...state.overrides, row];

  await json(route, 201, [row]);
}

/**
 * The grants of a leg - the rows of the state of the fake.
 *
 * @param state the state of the fake
 * @param legId the id of the leg
 * @returns the grants of the leg
 */
export function overridesOf(state: MockState, legId: string): MockOverride[] {
  return state.overrides.filter((row) => sameId(row.leg_id, legId));
}

/**
 * The ids of the calls of the money of the legs - "eq.<id>" and "in.(<a>,<b>)".
 *
 * @param filter the value of the filter of the query
 * @returns the ids
 */
function idsOf(filter: string | null): string[] {
  if (!filter) return [];

  if (filter.startsWith('eq.')) return [filter.slice(3)];

  if (filter.startsWith('in.(')) {
    return filter
      .slice(4, -1)
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part !== '');
  }

  return [];
}

/**
 * The role of the caller of a call - the role of the state of the test, or
 * MANAGEMENT for the second user of the fake project.
 *
 * @param state the state of the fake
 * @param sub   the id of the user whose session it is
 * @returns the role
 */
function roleOfCaller(state: MockState, sub: string | null): string {
  if (!sub) return 'anonymous';

  // THE CASE OF THE LETTERS - the column uuid of PostgreSQL compares the ids
  // without the case of their letters: the caller that is the second user is
  // the second user and not another one that carries the same id in another
  // case.
  if (sameId(sub, USER_ID_TWO)) return ROLE_TWO;

  return state.role;
}

/**
 * The text of a value that the browser sent - the money is TEXT and the fake
 * keeps it as the text that arrived.
 *
 * @param value the value of the body
 * @returns the text, or null when the value was null
 */
function textOf(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value;

  return String(value);
}

/**
 * The INSERT of the money of a leg.
 *
 * THE SERVER OWNS THE CALLER AND THE LOCK
 *   The fake stamps entered_by with the session of the caller and forces the
 *   new row to be UNLOCKED - the client may not send those columns and the
 *   row of the fake proves that the client did not.
 *
 * A LEG CARRIES ONE ROW
 *   The key of the table is the leg: an insert of a leg that already carries
 *   money is refused with the words of the database.
 *
 * @param route the way of the browser
 * @param state the state of the fake
 * @param body  the body of the insert
 * @param sub   the id of the user whose session it is
 */
async function insertFinancial(
  route: Route,
  state: MockState,
  body: unknown,
  sub: string | null,
): Promise<void> {
  const payload = (body ?? {}) as Record<string, unknown>;
  const legId = typeof payload.leg_id === 'string' ? payload.leg_id : '';

  if (state.financials.some((row) => sameId(row.leg_id, legId))) {
    await json(route, 409, {
      code: '23505',
      message: 'duplicate key value violates unique constraint "leg_financials_pkey"',
      details: null,
      hint: null,
    });

    return;
  }

  const row: MockFinancial = {
    leg_id: legId,
    customer_rate_share: textOf(payload.customer_rate_share) ?? '',
    customer_currency: textOf(payload.customer_currency) ?? '',
    transporter_cost: textOf(payload.transporter_cost) ?? '',
    cost_currency: textOf(payload.cost_currency) ?? '',
    usd_zar_rate: textOf(payload.usd_zar_rate),
    rate_date: textOf(payload.rate_date),
    rate_source: textOf(payload.rate_source),
    entered_by: sub,
    locked_at: null,
    locked_by: null,
  };

  state.financials = [...state.financials, row];

  await json(route, 201, [{ ...row }]);
}

/**
 * The UPDATE of the money of a leg.
 *
 * THE MATRIX OF THE WRITE
 *   Finance and management may change EVERY row - a locked row as well.
 *   Operations may change ONLY the rows that it entered itself and that are
 *   NOT locked: the row of another user is not even visible to the writer
 *   and the row that finance has locked is refused by the guard of the
 *   database with the words of the server.
 *
 * @param route the way of the browser
 * @param state the state of the fake
 * @param url   the address of the call - the filter of the leg
 * @param body  the body of the write
 * @param sub   the id of the user whose session it is
 */
async function patchFinancial(
  route: Route,
  state: MockState,
  url: URL,
  body: Record<string, unknown>,
  sub: string | null,
): Promise<void> {
  const wanted = idsOf(url.searchParams.get('leg_id'));
  const row = state.financials.find((candidate) => includesId(wanted, candidate.leg_id));

  // A WRITE THAT MATCHED NO ROW - the server answers 200 with an empty list
  // and the interface must not call that a success.
  if (!row) {
    await json(route, 200, []);

    return;
  }

  const role = roleOfCaller(state, sub);

  // ADMINISTRATION MAY NOT TOUCH THE MONEY AT ALL.
  if (role === 'administration') {
    await json(route, 403, {
      code: '42501',
      message: 'permission denied for table leg_financials',
      details: null,
      hint: null,
    });

    return;
  }

  if (role === 'operations') {
    // THE RLS - the row of another user is not visible to the writer.  The
    // column uuid of PostgreSQL compares the ids without the case of their
    // letters: the row of the caller is the row of the caller.
    if (!sameId(row.entered_by, sub)) {
      await json(route, 200, []);

      return;
    }

    // THE GUARD - a row that finance has locked may not be changed.
    if (row.locked_at !== null) {
      await json(route, 409, {
        code: 'P0001',
        message: 'refused: the row is locked by finance and may not be changed',
        details: null,
        hint: null,
      });

      return;
    }
  }

  // THE FIELDS OF THE BUSINESS MAY NOT BE EMPTY.
  for (const column of REQUIRED_FINANCIAL_COLUMNS) {
    if (!Object.prototype.hasOwnProperty.call(body, column)) continue;

    if (textOf(body[column]) === '') {
      await json(route, 409, {
        code: '23502',
        message: `null value in column "${column}" of relation "leg_financials" violates not-null constraint`,
        details: null,
        hint: null,
      });

      return;
    }
  }

  applyFinancial(row, body, sub);

  await json(route, 200, [{ ...row }]);
}

/**
 * Puts what was written into the row of the money.
 *
 * THE LOCK BELONGS TO THE SERVER
 *   The client sends locked_at and nothing else: the fake stamps the locker
 *   and clears it with the unlock.  A write of the business that carries no
 *   locked_at leaves the lock of the row as it is - finance may edit a row
 *   that is locked, and the lock stays.
 *
 * @param row    the row of the money
 * @param body   the body of the write
 * @param sub    the id of the user whose session it is
 */
function applyFinancial(row: MockFinancial, body: Record<string, unknown>, sub: string | null): void {
  const target = row as unknown as Record<string, unknown>;

  for (const column of WRITABLE_FINANCIAL_COLUMNS) {
    if (!Object.prototype.hasOwnProperty.call(body, column)) continue;

    target[column] = textOf(body[column]);
  }

  if (!Object.prototype.hasOwnProperty.call(body, 'locked_at')) return;

  if (body.locked_at === null) {
    row.locked_at = null;
    row.locked_by = null;

    return;
  }

  row.locked_at = textOf(body.locked_at);
  row.locked_by = sub;
}

// ---------------------------------------------------------------------------
// THE TABLES OF UI-4b - THE CUSTOMERS, THE CONTACTS AND THE CHECKLIST.
//
// THE RLS OF THE DATABASE
//   The four office roles read the three tables and administration and
//   management WRITE them.  A role that may not write is refused with 403 and
//   with the code of the permission of PostgreSQL (42501) - and NOT ONE row is
//   written.
//
// THE SERVER OWNS THE MAKER AND THE MOMENT
//   On the insert the server stamps created_by with the session of the caller
//   and created_at with the moment of the insert; on the update it RESTORES
//   the values of the row of before the update.  What the client sent is
//   never the truth.
//
// THE CHECKS OF THE DATABASE
//   The words of the refusals are the words of PostgreSQL:
//     new row for relation "customers" violates check constraint
//       "customers_name_visible_check"
//     new row for relation "customer_contacts" violates check constraint
//       "customer_contacts_full_name_check"
//     new row for relation "pod_checklist_items" violates check constraint
//       "pod_checklist_items_display_order_check"
//     duplicate key value violates unique constraint
//       "pod_checklist_items_customer_document_type_key"
//     duplicate key value violates unique constraint
//       "pod_checklist_items_customer_display_order_key"
// ---------------------------------------------------------------------------

/** The roles that may write the tables of UI-4b. */
const WRITE_ROLES_OF_UI4B = ['administration', 'management'];

// ---------------------------------------------------------------------------
// THE RULES OF UI-5 - THE TRANSPORTERS, THE TRUCKS AND THE DRIVERS.
//
// THE RULES COME FROM THE MIGRATIONS OF THE DATABASE
//   public.transporters         select {finance, administration, operations,
//                                     management, hermes}
//                               insert {administration, management}
//                               update {administration, management, finance}
//   public.transporter_vehicles select {finance, administration, operations,
//                                     management, hermes}
//                               insert {administration, management}
//                               update {administration, management}
//   public.transporter_drivers  select {finance, administration, operations,
//                                     management}
//                               insert {administration, management}
//                               update {administration, management}
//
//   A row that a role may NOT read is not there: the answer of a read is 200
//   with an empty list and NEVER a refusal.  A row that a role may not WRITE
//   is refused with 403 and with 42501 - the words of PostgreSQL.
//
//   AN UPDATE THAT MATCHED NO ROW
//     The USING of the policy of the update decides which rows may be written.
//     A role whose USING excludes the row writes NOTHING: the server answers
//     200 with an empty list and the row of the fake stays as it is.
// ---------------------------------------------------------------------------

/** The roles that may write the transporters, the trucks and the drivers. */
const WRITE_ROLES_OF_UI5 = ['administration', 'management'];

/**
 * The roles that may update a transporter.
 *
 * THE EXCEPTION OF FINANCE
 *   Finance may update a transporter - and the ONLY thing that it may change is
 *   the confirmation of the payment schedule.  Every other field of the
 *   business is refused by the guard of the database.
 */
const UPDATE_ROLES_OF_UI5_TRANSPORTERS = ['administration', 'management', 'finance'];

/** The roles that read the transporters and their trucks. */
const READ_ROLES_OF_UI5 = ['finance', 'administration', 'operations', 'management', 'hermes'];

/** The roles that read the drivers - hermes does not read them. */
const READ_ROLES_OF_UI5_DRIVERS = ['finance', 'administration', 'operations', 'management'];

/** The columns that a client may write in the table of the transporters. */
const WRITABLE_TRANSPORTER_COLUMNS = [
  'name',
  'sage_code',
  'sage_name',
  'registration_number',
  'vat_number',
  'address',
];

/** The columns that a client may write in the table of the trucks. */
const WRITABLE_TRUCK_COLUMNS = [
  'registration',
  'git_policy_number',
  'git_insurer',
  'git_expiry',
  'git_contingent_expiry',
];

/** The columns that a client may write in the table of the drivers. */
const WRITABLE_DRIVER_COLUMNS = ['full_name', 'licence_number', 'licence_expiry', 'phone'];

/** The id that the fake makes of an inserted transporter. */
export const INSERTED_TRANSPORTER_ID = 'bbbbbbbb-0000-4000-8000-00000000000b';

/** The id that the fake makes of an inserted truck. */
export const INSERTED_TRUCK_ID = 'cccccccc-0000-4000-8000-00000000000c';

/** The id that the fake makes of an inserted driver. */
export const INSERTED_DRIVER_ID = 'dddddddd-0000-4000-8000-00000000000d';

/** A letter or a digit - the rule of the name of a customer. */
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

/** The id that the fake makes of an inserted customer. */
export const INSERTED_CUSTOMER_ID = '77777777-0000-4000-8000-000000000007';

/** The id that the fake makes of an inserted contact. */
export const INSERTED_CONTACT_ID = '88888888-0000-4000-8000-000000000008';

/** The id that the fake makes of an inserted item of the checklist. */
export const INSERTED_POD_ITEM_ID = '99999999-0000-4000-8000-000000000009';

/** The columns that a client may write in the table of the customers. */
const WRITABLE_CUSTOMER_COLUMNS = [
  'name',
  'sage_code',
  'sage_name',
  'registration_number',
  'vat_number',
  'address',
];

/** The columns that a client may write in the table of the contacts. */
const WRITABLE_CONTACT_COLUMNS = [
  'customer_id',
  'full_name',
  'email',
  'phone',
  'job_title',
  'is_primary',
];

/** The columns that a client may write in the table of the checklist. */
const WRITABLE_POD_ITEM_COLUMNS = ['customer_id', 'document_type', 'mandatory', 'display_order'];

/**
 * The refusal of the RLS of the database - the words of PostgreSQL.
 *
 * @param route the way of the browser
 * @param table the table of the write
 */
async function refuseOfTheRls(route: Route, table: string): Promise<void> {
  await json(route, 403, {
    code: '42501',
    message: `new row violates row-level security policy for table "${table}"`,
    details: null,
    hint: null,
  });
}

/**
 * The refusal of a check of the database - the words of PostgreSQL.
 *
 * @param route    the way of the browser
 * @param relation the table of the write
 * @param check    the name of the check
 */
async function refuseOfTheCheck(route: Route, relation: string, check: string): Promise<void> {
  await json(route, 400, {
    code: '23514',
    message: `new row for relation "${relation}" violates check constraint "${check}"`,
    details: null,
    hint: null,
  });
}

/**
 * The refusal of a unique index of the database - the words of PostgreSQL.
 *
 * @param route      the way of the browser
 * @param constraint the name of the index
 */
async function refuseOfTheUnique(route: Route, constraint: string): Promise<void> {
  await json(route, 409, {
    code: '23505',
    message: `duplicate key value violates unique constraint "${constraint}"`,
    details: null,
    hint: null,
  });
}

/**
 * The refusal of a column that may not be empty - the words of PostgreSQL.
 *
 * @param route    the way of the browser
 * @param relation the table of the write
 * @param column   the name of the column
 */
async function refuseOfTheNull(route: Route, relation: string, column: string): Promise<void> {
  await json(route, 400, {
    code: '23502',
    message: `null value in column "${column}" of relation "${relation}" violates not-null constraint`,
    details: null,
    hint: null,
  });
}

/**
 * The name of a customer that the database may hold - it needs a letter or a
 * digit.
 *
 * @param value the name that was written
 * @returns true when the database accepts the name
 */
function nameOfTheCustomerIsAllowed(value: unknown): boolean {
  if (typeof value !== 'string') return false;

  return LETTER_OR_DIGIT.test(value);
}

/**
 * The full name of a contact that the database may hold - it may not be only
 * spaces.
 *
 * @param value the full name that was written
 * @returns true when the database accepts the full name
 */
function fullNameOfTheContactIsAllowed(value: unknown): boolean {
  if (typeof value !== 'string') return false;

  // btrim() of PostgreSQL takes the spaces of the two ends away.
  return value.replace(/^ +| +$/g, '') !== '';
}

/**
 * The order of an item of the checklist that the database may hold - it is a
 * whole number of 0 or more.
 *
 * @param value the order that was written
 * @returns true when the database accepts the order
 */
function displayOrderIsAllowed(value: unknown): boolean {
  if (typeof value === 'number') return Number.isInteger(value) && value >= 0;
  if (typeof value !== 'string') return false;

  if (!/^\d+$/.test(value)) return false;

  return Number(value) >= 0;
}

/**
 * The whole number of an order - the order of the database is an integer.
 *
 * @param value the order that was written
 * @returns the number, or null when there is none
 */
function wholeNumberOf(value: unknown): number | null {
  if (typeof value === 'number') return Number.isInteger(value) ? value : null;
  if (typeof value !== 'string') return null;
  if (!/^\d+$/.test(value)) return null;

  return Number(value);
}

/**
 * The boolean of a flag - the flag of the database is a boolean.
 *
 * @param value  the value that was written
 * @param absent the value of a flag that was not written
 * @returns the boolean
 */
function booleanOf(value: unknown, absent: boolean): boolean {
  if (typeof value === 'boolean') return value;

  return absent;
}

/**
 * The INSERT of a row of the tables of UI-4b.
 *
 * @param route  the way of the browser
 * @param state  the state of the fake
 * @param table  the table of the write
 * @param body   the body of the insert
 * @param sub    the id of the user whose session it is
 * @param prefer the header that asks for the rows that the server returns
 */
async function insertOfUi4b(
  route: Route,
  state: MockState,
  table: string,
  body: unknown,
  sub: string | null,
  prefer: string | null,
): Promise<void> {
  const payload = (body ?? {}) as Record<string, unknown>;
  const role = roleOfCaller(state, sub);

  // THE RLS - a role that may not write is refused and NO row is written.
  if (!WRITE_ROLES_OF_UI4B.includes(role)) {
    await refuseOfTheRls(route, table);

    return;
  }

  // THE SERVER OWNS THE MAKER AND THE MOMENT - what the client sent about
  // them is thrown away.
  const created_by = sub;
  const created_at = new Date().toISOString();

  if (table === 'customers') {
    const name = payload.name;

    if (name === null || name === undefined) {
      await refuseOfTheNull(route, 'customers', 'name');

      return;
    }

    if (!nameOfTheCustomerIsAllowed(name)) {
      await refuseOfTheCheck(route, 'customers', 'customers_name_visible_check');

      return;
    }

    const row: MockCustomer = {
      id: INSERTED_CUSTOMER_ID,
      name: textOf(name),
      sage_code: textOf(payload.sage_code),
      sage_name: textOf(payload.sage_name),
      registration_number: textOf(payload.registration_number),
      vat_number: textOf(payload.vat_number),
      address: textOf(payload.address),
      created_by,
      created_at,
    };

    state.customers = [...state.customers, row];

    await answerWithTheRow(route, 201, prefer, { ...row });

    return;
  }

  if (table === 'customer_contacts') {
    const customerId = textOf(payload.customer_id);
    const fullName = payload.full_name;

    if (customerId === null) {
      await refuseOfTheNull(route, 'customer_contacts', 'customer_id');

      return;
    }

    if (fullName === null || fullName === undefined) {
      await refuseOfTheNull(route, 'customer_contacts', 'full_name');

      return;
    }

    if (!fullNameOfTheContactIsAllowed(fullName)) {
      await refuseOfTheCheck(route, 'customer_contacts', 'customer_contacts_full_name_check');

      return;
    }

    const row: MockContact = {
      id: INSERTED_CONTACT_ID,
      customer_id: customerId,
      full_name: textOf(fullName) ?? '',
      email: textOf(payload.email),
      phone: textOf(payload.phone),
      job_title: textOf(payload.job_title),
      is_primary: booleanOf(payload.is_primary, false),
      created_by,
      created_at,
    };

    state.contacts = [...state.contacts, row];

    await answerWithTheRow(route, 201, prefer, { ...row });

    return;
  }

  const customerId = textOf(payload.customer_id);
  const documentType = payload.document_type;
  const displayOrder = wholeNumberOf(payload.display_order);

  if (customerId === null) {
    await refuseOfTheNull(route, 'pod_checklist_items', 'customer_id');

    return;
  }

  if (documentType === null || documentType === undefined) {
    await refuseOfTheNull(route, 'pod_checklist_items', 'document_type');

    return;
  }

  if (displayOrder === null || !displayOrderIsAllowed(payload.display_order)) {
    await refuseOfTheCheck(route, 'pod_checklist_items', 'pod_checklist_items_display_order_check');

    return;
  }

  // THE TWO UNIQUE INDEXES - one checklist item per document type and one
  // item per place in the list, per customer.
  const sameType = state.podItems.some(
    (item) => sameId(item.customer_id, customerId) && item.document_type === textOf(documentType),
  );

  if (sameType) {
    await refuseOfTheUnique(route, 'pod_checklist_items_customer_document_type_key');

    return;
  }

  const sameOrder = state.podItems.some(
    (item) => sameId(item.customer_id, customerId) && item.display_order === displayOrder,
  );

  if (sameOrder) {
    await refuseOfTheUnique(route, 'pod_checklist_items_customer_display_order_key');

    return;
  }

  const row: MockPodItem = {
    id: INSERTED_POD_ITEM_ID,
    customer_id: customerId,
    document_type: textOf(documentType) ?? '',
    mandatory: booleanOf(payload.mandatory, true),
    display_order: displayOrder,
    created_by,
    created_at,
  };

  state.podItems = [...state.podItems, row];

  await answerWithTheRow(route, 201, prefer, { ...row });
}

/**
 * The UPDATE of a row of the tables of UI-4b.
 *
 * @param route  the way of the browser
 * @param state  the state of the fake
 * @param table  the table of the write
 * @param id     the id of the row that is written
 * @param body   the body of the write
 * @param sub    the id of the user whose session it is
 * @param prefer the header that asks for the rows that the server returns
 */
async function patchOfUi4b(
  route: Route,
  state: MockState,
  table: string,
  id: string | null,
  body: Record<string, unknown>,
  sub: string | null,
  prefer: string | null,
): Promise<void> {
  const role = roleOfCaller(state, sub);

  // THE RLS - a role that may not write is refused and NO row is written.
  if (!WRITE_ROLES_OF_UI4B.includes(role)) {
    await refuseOfTheRls(route, table);

    return;
  }

  // A WRITE THAT MATCHED NO ROW - the server answers 200 with an empty list
  // and the row of the fake stays as it is.
  if (id === null) {
    await json(route, 200, []);

    return;
  }

  if (table === 'customers') {
    const row = state.customers.find((customer) => sameId(customer.id, id));

    if (!row) {
      await json(route, 200, []);

      return;
    }

    if (Object.prototype.hasOwnProperty.call(body, 'name')) {
      const name = body.name;

      if (name === null || name === undefined) {
        await refuseOfTheNull(route, 'customers', 'name');

        return;
      }

      if (!nameOfTheCustomerIsAllowed(name)) {
        await refuseOfTheCheck(route, 'customers', 'customers_name_visible_check');

        return;
      }
    }

    for (const column of WRITABLE_CUSTOMER_COLUMNS) {
      if (!Object.prototype.hasOwnProperty.call(body, column)) continue;

      (row as unknown as Record<string, unknown>)[column] = textOf(body[column]);
    }

    await answerWithTheRow(route, 200, prefer, { ...row });

    return;
  }

  if (table === 'customer_contacts') {
    const row = state.contacts.find((contact) => sameId(contact.id, id));

    if (!row) {
      await json(route, 200, []);

      return;
    }

    if (Object.prototype.hasOwnProperty.call(body, 'full_name')) {
      const fullName = body.full_name;

      if (fullName === null || fullName === undefined) {
        await refuseOfTheNull(route, 'customer_contacts', 'full_name');

        return;
      }

      if (!fullNameOfTheContactIsAllowed(fullName)) {
        await refuseOfTheCheck(route, 'customer_contacts', 'customer_contacts_full_name_check');

        return;
      }
    }

    for (const column of WRITABLE_CONTACT_COLUMNS) {
      if (!Object.prototype.hasOwnProperty.call(body, column)) continue;

      if (column === 'is_primary') {
        row.is_primary = booleanOf(body.is_primary, row.is_primary);
        continue;
      }

      (row as unknown as Record<string, unknown>)[column] = textOf(body[column]);
    }

    await answerWithTheRow(route, 200, prefer, { ...row });

    return;
  }

  const row = state.podItems.find((item) => sameId(item.id, id));

  if (!row) {
    await json(route, 200, []);

    return;
  }

  if (Object.prototype.hasOwnProperty.call(body, 'display_order')) {
    if (!displayOrderIsAllowed(body.display_order)) {
      await refuseOfTheCheck(route, 'pod_checklist_items', 'pod_checklist_items_display_order_check');

      return;
    }
  }

  // THE ROW THAT THE WRITE WOULD MAKE - the values are computed BEFORE the
  // two unique indexes are looked at, and the stored row is touched ONLY when
  // the write is accepted: a refused edit leaves the row exactly as it was,
  // like the real database does.
  const next: MockPodItem = { ...row };

  for (const column of WRITABLE_POD_ITEM_COLUMNS) {
    if (!Object.prototype.hasOwnProperty.call(body, column)) continue;

    if (column === 'mandatory') {
      next.mandatory = booleanOf(body.mandatory, row.mandatory);
      continue;
    }

    if (column === 'display_order') {
      next.display_order = wholeNumberOf(body.display_order) ?? row.display_order;
      continue;
    }

    (next as unknown as Record<string, unknown>)[column] = textOf(body[column]);
  }

  // THE TWO UNIQUE INDEXES - the row that is written may not make a
  // duplicate of the document type or of the order of ANOTHER row.
  const sameType = state.podItems.some(
    (item) =>
      !sameId(item.id, next.id) &&
      sameId(item.customer_id, next.customer_id) &&
      item.document_type === next.document_type,
  );

  if (sameType) {
    await refuseOfTheUnique(route, 'pod_checklist_items_customer_document_type_key');

    return;
  }

  const sameOrder = state.podItems.some(
    (item) =>
      !sameId(item.id, next.id) &&
      sameId(item.customer_id, next.customer_id) &&
      item.display_order === next.display_order,
  );

  if (sameOrder) {
    await refuseOfTheUnique(route, 'pod_checklist_items_customer_display_order_key');

    return;
  }

  // THE WRITE IS ACCEPTED - the stored row takes the values NOW.
  Object.assign(row, next);

  await answerWithTheRow(route, 200, prefer, { ...row });
}

// ---------------------------------------------------------------------------
// THE HELPERS OF UI-5
// ---------------------------------------------------------------------------

/**
 * The order of the rows - the order of the query of the browser.
 *
 * THE ORDER OF POSTGREST
 *   The parameter "order" holds the columns and their direction: "name.asc"
 *   and "git_expiry.asc,registration.asc,id.asc".  A query without an order
 *   keeps the order of the rows of the fake.
 *
 * @param rows    the rows
 * @param order   the order of the query - null when the query has none
 * @param valueOf the value of a column of a row
 * @returns the rows in the order of the query
 */
function orderedBy<T>(
  rows: T[],
  order: string | null,
  valueOf: (row: T, column: string) => string | null,
): T[] {
  if (!order) return rows;

  const columns = order
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '')
    .map((part) => {
      const [column, direction] = part.split('.');

      return { column: column ?? '', descending: direction === 'desc' };
    })
    .filter((part) => part.column !== '');

  if (columns.length === 0) return rows;

  return rows.slice().sort((left, right) => {
    for (const part of columns) {
      const first = valueOf(left, part.column) ?? '';
      const second = valueOf(right, part.column) ?? '';

      if (first === second) continue;

      const result = first.localeCompare(second);

      return part.descending ? -result : result;
    }

    return 0;
  });
}

/**
 * The value of a column of a transporter.
 *
 * @param transporter the transporter
 * @param column     the name of the column
 * @returns the value of the column
 */
function valueOfTheTransporter(transporter: MockTransporter, column: string): string | null {
  if (column === 'id') return transporter.id;
  if (column === 'name') return transporter.name;
  if (column === 'sage_code') return transporter.sage_code ?? null;
  if (column === 'sage_name') return transporter.sage_name ?? null;
  if (column === 'registration_number') return transporter.registration_number ?? null;
  if (column === 'vat_number') return transporter.vat_number ?? null;
  if (column === 'address') return transporter.address ?? null;
  if (column === 'status') return transporter.status ?? null;

  return null;
}

/**
 * The value of a column of a truck.
 *
 * @param vehicle the truck
 * @param column  the name of the column
 * @returns the value of the column
 */
function valueOfTheTruck(vehicle: MockVehicle, column: string): string | null {
  if (column === 'id') return vehicle.id;
  if (column === 'transporter_id') return vehicle.transporter_id;
  if (column === 'registration') return vehicle.registration;
  if (column === 'git_policy_number') return vehicle.git_policy_number ?? null;
  if (column === 'git_insurer') return vehicle.git_insurer ?? null;
  if (column === 'git_cover_limit_zar') return vehicle.git_cover_limit_zar === null ||
    vehicle.git_cover_limit_zar === undefined
    ? null
    : String(vehicle.git_cover_limit_zar);
  if (column === 'git_expiry') return vehicle.git_expiry ?? null;
  if (column === 'git_contingent_expiry') return vehicle.git_contingent_expiry ?? null;

  return null;
}

/**
 * The value of a column of a driver.
 *
 * @param driver the driver
 * @param column the name of the column
 * @returns the value of the column
 */
function valueOfTheDriver(driver: MockDriver, column: string): string | null {
  if (column === 'id') return driver.id;
  if (column === 'transporter_id') return driver.transporter_id;
  if (column === 'full_name') return driver.full_name;
  if (column === 'licence_number') return driver.licence_number;
  if (column === 'licence_expiry') return driver.licence_expiry ?? null;
  if (column === 'phone') return driver.phone ?? null;

  return null;
}

/**
 * The two ends of the window of the next thirty days.
 *
 * THE WINDOW OF THE BROWSER
 *   The browser asks for the rows of the trucks whose expiry is from the first
 *   day to the last day - and it asks for it twice on the same column:
 *   "git_expiry=gte.<day>" and "git_expiry=lte.<day>".  A query without a
 *   window has no end and EVERY row is in it.
 */
export interface GitWindow {
  /** The first day of the window - null when the query has none. */
  from: string | null;
  /** The last day of the window - null when the query has none. */
  to: string | null;
}

/**
 * The window of a read of the trucks.
 *
 * @param filters the filters of the column git_expiry
 * @returns the two ends of the window
 */
function windowOfTheGit(filters: string[]): GitWindow {
  const window: GitWindow = { from: null, to: null };

  for (const filter of filters) {
    if (filter.startsWith('gte.')) window.from = filter.slice(4);
    if (filter.startsWith('lte.')) window.to = filter.slice(4);
  }

  return window;
}

/**
 * The truck is inside the window of the GIT.
 *
 * @param vehicle the truck
 * @param window  the two ends of the window
 * @returns true when the truck is inside the window
 */
function isInsideTheWindow(vehicle: MockVehicle, window: GitWindow): boolean {
  if (window.from === null && window.to === null) return true;

  const day = vehicle.git_expiry ?? null;

  // A truck without an expiry is never in the window of the GIT.
  if (day === null) return false;
  if (window.from !== null && day < window.from) return false;
  if (window.to !== null && day > window.to) return false;

  return true;
}

/**
 * The transporter of every truck - the name of it.
 *
 * THE EMBEDDED RESOURCE
 *   The list of the GIT shows the name of the transporter of every truck.  The
 *   browser may ask for it as an embedded resource - "transporter:transporters
 *   (name)" - and the fake answers it with the name of the transporter of the
 *   truck.
 *
 * @param rows   the trucks
 * @param select the columns of the query
 * @returns the trucks with the transporter of each of them
 */
function withTheTransporterOfEveryTruck(
  state: MockState,
  rows: MockVehicle[],
  select: string | null,
): Record<string, unknown>[] {
  if (!select || !select.includes('transporter:transporters')) {
    return rows as unknown as Record<string, unknown>[];
  }

  return rows.map((vehicle) => {
    const transporter = state.transporters.find((candidate) =>
      sameId(candidate.id, vehicle.transporter_id ?? ''),
    );

    return { ...vehicle, transporter: { name: transporter?.name ?? null } };
  });
}

/**
 * The day of a date of the database - the first ten characters of it.
 *
 * @param value the value that was written
 * @returns the day, or null when the value holds no day
 */
function dayOf(value: unknown): string | null {
  if (typeof value !== 'string') return null;

  const day = value.slice(0, 10);

  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
}

/**
 * The number of a value of the database.
 *
 * @param value the value
 * @returns the number, or null when the value holds no number
 */
function numberOf(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  if (!/^-?\d+(\.\d+)?$/.test(value.trim())) return null;

  return Number(value.trim());
}

/**
 * The policy number of a truck - the trigger of the database stores a NULL
 * when the number holds no ASCII letter and no ASCII digit.
 *
 * @param value the policy number that was written
 * @returns the policy number, or null when it holds no letter and no digit
 */
function policyNumberOf(value: string | null): string | null {
  if (value === null) return null;
  if (!/[A-Za-z0-9]/.test(value)) return null;

  return value;
}

/**
 * The policy number of the database is a real one.
 *
 * @param value the policy number
 * @returns true when the number holds an ASCII letter or an ASCII digit
 */
function policyIsReal(value: string | null): boolean {
  if (value === null) return false;

  return /[A-Za-z0-9]/.test(value);
}

/**
 * The day of the database - the day of Africa/Johannesburg.
 *
 * @param state the state of the fake
 * @returns the day of the database
 */
function todayOfTheDatabase(state: MockState): string {
  if (state.todayOfSast) return state.todayOfSast;

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Johannesburg',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

  return parts;
}

/**
 * The refusal of the GIT check of the database.
 *
 * THE CHECK FAILS CLOSED
 *   A truck whose policy holds no letter and no digit, or whose cover or whose
 *   expiry is missing, has NO policy and the check refuses it.  A truck whose
 *   policy expired before the day of the database, or that expires before the
 *   day of the delivery, or whose cover is below the value of the load, is
 *   refused too.
 *
 * @param state   the state of the fake
 * @param vehicle the truck that was written
 * @returns the words of the refusal, or null when the check passes
 */
function refusalOfTheGitCheck(state: MockState, vehicle: MockVehicle): string | null {
  const legs = state.legs.filter((leg) => leg.vehicle_id && sameId(leg.vehicle_id, vehicle.id));

  for (const leg of legs) {
    const load = state.loads.find((candidate) => sameId(candidate.id, leg.load_id));

    if (!load) continue;

    const loadValue = numberOf(load.load_value_zar);

    if (loadValue === null) return 'GIT: missing load value';

    const policy = vehicle.git_policy_number ?? null;
    const cover = numberOf(vehicle.git_cover_limit_zar);
    const expiry = vehicle.git_expiry ?? null;

    if (!policyIsReal(policy) || cover === null || expiry === null) {
      return 'GIT: missing policy';
    }

    if (!Number.isFinite(cover) || cover < 0) return 'GIT: invalid cover limit';
    if (expiry < todayOfTheDatabase(state)) return 'GIT: policy expired';
    if (!leg.delivery_date || expiry < leg.delivery_date) return 'GIT: expires before delivery';
    if (loadValue > cover) return 'GIT: load value exceeds cover';
  }

  return null;
}

/**
 * The INSERT of a row of the tables of UI-5.
 *
 * THE RULES OF THE DATABASE
 *   The RLS refuses the roles that may not write the table with 403 and with
 *   42501.  The server owns the maker and the moment of the row and the
 *   workflow of the transporter: a transporter that is born is a draft and it
 *   carries no approver and no moment of the approval.  The unique indexes of
 *   the database refuse the duplicates and the checks refuse the rows that the
 *   database may not hold.
 *
 * @param route  the way of the browser
 * @param state  the state of the fake
 * @param table  the table of the write
 * @param body   the body of the insert
 * @param sub    the id of the user whose session it is
 * @param prefer the header that asks for the rows that the server returns
 */
async function insertOfUi5(
  route: Route,
  state: MockState,
  table: string,
  body: unknown,
  sub: string | null,
  prefer: string | null,
): Promise<void> {
  const payload = (body ?? {}) as Record<string, unknown>;
  const role = roleOfCaller(state, sub);

  // THE RLS - a role that may not write is refused and NO row is written.
  if (!WRITE_ROLES_OF_UI5.includes(role)) {
    await refuseOfTheRls(route, table);

    return;
  }

  // THE SERVER OWNS THE MAKER AND THE MOMENT - what the client sent about
  // them is thrown away.
  const created_by = sub;
  const created_at = new Date().toISOString();

  if (table === 'transporters') {
    const name = payload.name;

    if (name === null || name === undefined) {
      await refuseOfTheNull(route, 'transporters', 'name');

      return;
    }

    const row: MockTransporter = {
      id: INSERTED_TRANSPORTER_ID,
      name: textOf(name) ?? '',
      sage_code: textOf(payload.sage_code),
      sage_name: textOf(payload.sage_name),
      registration_number: textOf(payload.registration_number),
      vat_number: textOf(payload.vat_number),
      address: textOf(payload.address),
      // THE WORKFLOW BELONGS TO THE SERVER - a transporter is never born
      // approved and it carries no approver and no moment of the approval.
      status: 'draft',
      approved_by: null,
      approved_at: null,
      payment_schedule: null,
      payment_schedule_confirmed_by: null,
      payment_schedule_confirmed_at: null,
      created_by,
      created_at,
    };

    state.transporters = [...state.transporters, row];

    await answerWithTheRow(route, 201, prefer, { ...row });

    return;
  }

  if (table === 'transporter_vehicles') {
    const transporterId = textOf(payload.transporter_id);
    const registration = payload.registration;

    if (transporterId === null) {
      await refuseOfTheNull(route, 'transporter_vehicles', 'transporter_id');

      return;
    }

    if (registration === null || registration === undefined) {
      await refuseOfTheNull(route, 'transporter_vehicles', 'registration');

      return;
    }

    // THE UNIQUE INDEX - one registration per transporter.
    const sameRegistration = state.vehicles.some(
      (vehicle) =>
        sameId(vehicle.transporter_id, transporterId) &&
        vehicle.registration === textOf(registration),
    );

    if (sameRegistration) {
      await refuseOfTheUnique(route, 'transporter_vehicles_transporter_registration_key');

      return;
    }

    const row: MockVehicle = {
      id: INSERTED_TRUCK_ID,
      transporter_id: transporterId,
      registration: textOf(registration) ?? '',
      // THE POLICY NUMBER - the trigger of the database stores a NULL when the
      // number holds no ASCII letter and no ASCII digit.
      git_policy_number: policyNumberOf(textOf(payload.git_policy_number)),
      git_insurer: textOf(payload.git_insurer),
      git_expiry: dayOf(payload.git_expiry),
      git_contingent_expiry: dayOf(payload.git_contingent_expiry),
      // THE COVER IS THE MONEY OF THE POLICY - it is not an input of UI-5.
      git_cover_limit_zar: null,
      created_by,
      created_at,
    };

    state.vehicles = [...state.vehicles, row];

    await answerWithTheRow(route, 201, prefer, { ...row });

    return;
  }

  const transporterId = textOf(payload.transporter_id);
  const fullName = payload.full_name;

  if (transporterId === null) {
    await refuseOfTheNull(route, 'transporter_drivers', 'transporter_id');

    return;
  }

  if (fullName === null || fullName === undefined) {
    await refuseOfTheNull(route, 'transporter_drivers', 'full_name');

    return;
  }

  // THE CHECK OF THE DATABASE - the full name of a driver may not be empty.
  if (!fullNameOfTheContactIsAllowed(fullName)) {
    await refuseOfTheCheck(route, 'transporter_drivers', 'transporter_drivers_full_name_check');

    return;
  }

  // THE UNIQUE INDEX - one licence number per transporter.  A driver without a
  // licence number is not a duplicate of anything.
  const licenceNumber = textOf(payload.licence_number);

  if (licenceNumber !== null) {
    const sameLicence = state.drivers.some(
      (driver) =>
        sameId(driver.transporter_id, transporterId) && driver.licence_number === licenceNumber,
    );

    if (sameLicence) {
      await refuseOfTheUnique(route, 'transporter_drivers_transporter_licence_key');

      return;
    }
  }

  const row: MockDriver = {
    id: INSERTED_DRIVER_ID,
    transporter_id: transporterId,
    full_name: textOf(fullName) ?? '',
    licence_number: licenceNumber,
    licence_expiry: dayOf(payload.licence_expiry),
    phone: textOf(payload.phone),
    created_by,
    created_at,
  };

  state.drivers = [...state.drivers, row];

  await answerWithTheRow(route, 201, prefer, { ...row });
}

/**
 * The UPDATE of a row of the tables of UI-5.
 *
 * THE RLS OF THE UPDATE
 *   The USING of the policy decides which rows may be written.  A role whose
 *   USING excludes the row writes NOTHING: the server answers 200 with an
 *   empty list and the row of the fake stays as it is.
 *
 * THE EXCEPTION OF FINANCE
 *   Finance may update a transporter - and the ONLY thing that it may change is
 *   the confirmation of the payment schedule.  Every other field of the
 *   business is refused by the guard of the database with the words of the
 *   database.
 *
 * @param route  the way of the browser
 * @param state  the state of the fake
 * @param table  the table of the write
 * @param id     the id of the row that is written
 * @param body   the body of the write
 * @param sub    the id of the user whose session it is
 * @param prefer the header that asks for the rows that the server returns
 */
async function patchOfUi5(
  route: Route,
  state: MockState,
  table: string,
  id: string | null,
  body: Record<string, unknown>,
  sub: string | null,
  prefer: string | null,
): Promise<void> {
  const role = roleOfCaller(state, sub);

  // A WRITE THAT MATCHED NO ROW - the server answers 200 with an empty list
  // and the row of the fake stays as it is.
  if (id === null) {
    await json(route, 200, []);

    return;
  }

  if (table === 'transporters') {
    const row = state.transporters.find((transporter) => sameId(transporter.id, id));

    // THE USING OF THE POLICY - a role that may not write the row of a
    // transporter writes NOTHING.
    if (!row || !UPDATE_ROLES_OF_UI5_TRANSPORTERS.includes(role)) {
      await json(route, 200, []);

      return;
    }

    // THE GUARD OF FINANCE - the only thing that finance may change is the
    // confirmation of the payment schedule.
    if (role === 'finance') {
      const refused = Object.keys(body).filter(
        (column) =>
          column !== 'payment_schedule_confirmed_by' && column !== 'payment_schedule_confirmed_at',
      );

      if (refused.length > 0) {
        await json(route, 409, {
          code: 'P0001',
          message:
            'approval refused: finance may only confirm the payment schedule of a transporter',
          details: null,
          hint: null,
        });

        return;
      }
    }

    for (const column of WRITABLE_TRANSPORTER_COLUMNS) {
      if (!Object.prototype.hasOwnProperty.call(body, column)) continue;

      (row as unknown as Record<string, unknown>)[column] = textOf(body[column]);
    }

    await answerWithTheRow(route, 200, prefer, { ...row });

    return;
  }

  if (table === 'transporter_vehicles') {
    const row = state.vehicles.find((vehicle) => sameId(vehicle.id, id));

    // THE USING OF THE POLICY - only administration and management may write
    // the row of a truck.
    if (!row || !WRITE_ROLES_OF_UI5.includes(role)) {
      await json(route, 200, []);

      return;
    }

    for (const column of WRITABLE_TRUCK_COLUMNS) {
      if (!Object.prototype.hasOwnProperty.call(body, column)) continue;

      if (column === 'git_policy_number') {
        row.git_policy_number = policyNumberOf(textOf(body[column]));

        continue;
      }

      if (column === 'git_expiry' || column === 'git_contingent_expiry') {
        (row as unknown as Record<string, unknown>)[column] = dayOf(body[column]);

        continue;
      }

      (row as unknown as Record<string, unknown>)[column] = textOf(body[column]);
    }

    // THE GIT CHECK OF THE DATABASE - a truck that carries a leg is checked
    // again when its policy changes.
    const refusal = refusalOfTheGitCheck(state, row);

    if (refusal !== null) {
      await json(route, 409, {
        code: 'P0001',
        message: refusal,
        details: null,
        hint: null,
      });

      return;
    }

    await answerWithTheRow(route, 200, prefer, { ...row });

    return;
  }

  const row = state.drivers.find((driver) => sameId(driver.id, id));

  // THE USING OF THE POLICY - only administration and management may write
  // the row of a driver.
  if (!row || !WRITE_ROLES_OF_UI5.includes(role)) {
    await json(route, 200, []);

    return;
  }

  if (Object.prototype.hasOwnProperty.call(body, 'full_name')) {
    const fullName = body.full_name;

    if (fullName === null || fullName === undefined) {
      await refuseOfTheNull(route, 'transporter_drivers', 'full_name');

      return;
    }

    if (!fullNameOfTheContactIsAllowed(fullName)) {
      await refuseOfTheCheck(route, 'transporter_drivers', 'transporter_drivers_full_name_check');

      return;
    }
  }

  for (const column of WRITABLE_DRIVER_COLUMNS) {
    if (!Object.prototype.hasOwnProperty.call(body, column)) continue;

    if (column === 'licence_expiry') {
      row.licence_expiry = dayOf(body[column]);

      continue;
    }

    (row as unknown as Record<string, unknown>)[column] = textOf(body[column]);
  }

  // THE UNIQUE INDEX - one licence number per transporter.
  const licenceNumber = row.licence_number;

  if (licenceNumber !== null) {
    const sameLicence = state.drivers.some(
      (driver) =>
        !sameId(driver.id, row.id) &&
        sameId(driver.transporter_id, row.transporter_id) &&
        driver.licence_number === licenceNumber,
    );

    if (sameLicence) {
      await refuseOfTheUnique(route, 'transporter_drivers_transporter_licence_key');

      return;
    }
  }

  await answerWithTheRow(route, 200, prefer, { ...row });
}

/**
 * The answer of a write - the rows that the server returns.
 *
 * THE HEADER OF THE REPRESENTATION
 *   PostgREST returns the rows of a write only when the client asks for them
 *   with the header "Prefer: return=representation".  A client that does not
 *   ask for them gets 201 with an empty body - and the interface believes
 *   nothing but the row of the server.
 *
 * @param route  the way of the browser
 * @param status the status of the answer - 201 of an insert, 200 of an update
 * @param prefer the header that asks for the rows that the server returns
 * @param row    the row that the server returned
 */
async function answerWithTheRow(
  route: Route,
  status: number,
  prefer: string | null,
  row: Record<string, unknown>,
): Promise<void> {
  if (typeof prefer === 'string' && prefer.includes('return=representation')) {
    await json(route, status, [row]);

    return;
  }

  await json(route, status, []);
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
 * Writes a session of the fake user into the storage of the browser.
 *
 * The life of the session is counted from the clock of the BROWSER - the test
 * may make a session that expires soon, so that the SDK refreshes it by
 * itself (C2).
 *
 * A write in the SAME tab fires NO event of the storage: the app of that tab
 * hears nothing of it (N2c).
 *
 * @param page              the page of the browser
 * @param expiresInSeconds  the life of the session in seconds
 * @param userId            the id of the user of the session - the fake user
 *                           of the tests by default
 * @param email             the e-mail of the user of the session
 */
export async function writeSession(
  page: Page,
  expiresInSeconds: number,
  userId: string = USER_ID,
  email: string = USER_ID === userId ? USER_EMAIL : USER_EMAIL_TWO,
): Promise<void> {
  await page.evaluate(
    ({ seconds, key, userId, email }) => {
      const now = Math.floor(Date.now() / 1000);
      const expiresAt = now + seconds;

      const encode = (value: unknown): string =>
        btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

      const header = encode({ alg: 'HS256', typ: 'JWT' });
      const payload = encode({
        sub: userId,
        aud: 'authenticated',
        role: 'authenticated',
        email,
        iat: now,
        exp: expiresAt,
      });

      const session = {
        access_token: `${header}.${payload}.fake-signature-not-real`,
        token_type: 'bearer',
        expires_in: seconds,
        expires_at: expiresAt,
        refresh_token: 'fake-refresh-token',
        user: {
          id: userId,
          aud: 'authenticated',
          role: 'authenticated',
          email,
          app_metadata: { provider: 'email', providers: ['email'] },
          user_metadata: {},
          identities: [],
          created_at: new Date(now * 1000).toISOString(),
          updated_at: new Date(now * 1000).toISOString(),
        },
      };

      window.localStorage.setItem(key, JSON.stringify(session));
    },
    { seconds: expiresInSeconds, key: STORAGE_KEY, userId, email },
  );
}

/**
 * The id of the flow of PKCE that the browser keeps a verifier for.
 *
 * The SDK stores the verifier of a flow under the key of the session, the name
 * of the flow and "-code-verifier" - the name of the flow is a UUID that the
 * SDK itself made, and the link of the reset carries it as "sb_flow_id".
 *
 * @param page the page of the browser
 * @returns the id of the flow, or null when the browser keeps no verifier
 */
export async function flowIdOfVerifier(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const key = Object.keys(window.localStorage).find(
      (name) => name.includes('-flow-') && name.endsWith('-code-verifier'),
    );

    if (!key) return null;

    const flow = key.split('-flow-')[1] ?? '';

    return flow.replace('-code-verifier', '') || null;
  });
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

/**
 * The writes that the browser sent to the table of the records.
 *
 * @param state the state of the fake
 * @param table the table - "loads", "legs" or "leg_financials"
 * @returns the writes
 */
export function patchCallsOf(state: MockState, table: string): PatchCall[] {
  return state.patchCalls.filter((call) => call.table === table);
}

/**
 * The inserts that the browser sent to the table of the records.
 *
 * @param state the state of the fake
 * @param table the table - "loads", "legs", "leg_milestones" or "leg_financials"
 * @returns the inserts
 */
export function insertCallsOf(state: MockState, table: string): InsertCall[] {
  return state.insertCalls.filter((call) => call.table === table);
}

/**
 * The requests that the browser sent to one table - with their method, their
 * query and their body.
 *
 * @param state the state of the fake
 * @param table the table
 * @returns the requests
 */
export function requestsOf(state: MockState, table: string): MockRequest[] {
  return state.requests.filter((request) => request.table === table);
}

/**
 * The requests that the browser sent with one method.
 *
 * @param state  the state of the fake
 * @param method the method - "GET", "POST", "PATCH" or "DELETE"
 * @returns the requests
 */
export function requestsWithMethod(state: MockState, method: string): MockRequest[] {
  return state.requests.filter((request) => request.method === method);
}

/**
 * The load of the fake that carries the given notes.
 *
 * @param state the state of the fake
 * @param notes the notes of the load
 * @returns the load, or null when there is none
 */
export function loadWithNotes(state: MockState, notes: string): MockLoad | null {
  return state.loads.find((load) => load.notes === notes) ?? null;
}

/**
 * The row of the money of a leg - the row that the fake holds.
 *
 * @param state the state of the fake
 * @param legId the id of the leg
 * @returns the row of the money, or null when the leg has none
 */
export function financialOf(state: MockState, legId: string): MockFinancial | null {
  return state.financials.find((row) => sameId(row.leg_id, legId)) ?? null;
}
