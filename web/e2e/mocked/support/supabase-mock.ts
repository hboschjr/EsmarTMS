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
//   compliancePostLostAnswer
//                      the POST of a compliance document WRITES the row and
//                      the answer NEVER comes: the write is ambiguous and the
//                      same write may not go out a second time
//   patchChangesNoRow  the PATCH answers 200 with [] - a write that changed
//                      no row (S3)
//   approvalChangesNoRow
//                      the writes of the REQUESTS of UI-7 (the preparation
//                      and the decision) answer 200 with [] - a write that
//                      changed no row (S3)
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

import type { BrowserContext, Page, Request, Route } from '@playwright/test';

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

/**
 * A row of the compliance documents - the shape of
 * public.compliance_documents (UI-6).
 *
 * THE THIRTEEN COLUMNS AND WHO OWNS THEM
 *   id, transporter_id, vehicle_id, driver_id, document_type, expiry_date,
 *   bucket_id, object_name and original_filename are the columns that a
 *   browser may write - and the id and the object_name are not two free
 *   values: the check constraint of the database ties the path to the two
 *   uuids of the row.
 *
 * THE FOUR STAMPS BELONG TO THE SERVER
 *   uploaded_by and uploaded_at are stamped at the INSERT and created_by and
 *   created_at with them; on an UPDATE the four are RESTORED from the row of
 *   before the update.  What a client sends about them is never the truth.
 *
 * THE DATE IS A DAY
 *   expiry_date is a column of type date: the fake keeps the literal
 *   YYYY-MM-DD of the browser and never a moment of a timezone.
 */
export interface MockComplianceDocument {
  /** The id of the document - the browser supplies it, or the server makes it. */
  id: string;
  /** The transporter of the document - it may never be moved. */
  transporter_id: string;
  /** The truck of the document - or null. */
  vehicle_id: string | null;
  /** The driver of the document - or null. */
  driver_id: string | null;
  /** The type of the document - free text, never empty. */
  document_type: string;
  /** The day of the expiry - or null. */
  expiry_date: string | null;
  /** The bucket of the object - it may never be moved. */
  bucket_id: string;
  /** The path of the object - it may never be moved. */
  object_name: string;
  /** The name of the file as the browser sent it - literal text, or null. */
  original_filename: string | null;
  /** The user that uploaded - the server stamps it. */
  uploaded_by: string | null;
  /** The moment of the upload - the server stamps it. */
  uploaded_at: string;
  /** The user that created the row - the server stamps it. */
  created_by: string | null;
  /** The moment of the creation - the server stamps it. */
  created_at: string;
}

/**
 * A row of the approval requests - the shape of public.approval_requests (UI-7).
 *
 * THE TEN COLUMNS AND WHO OWNS THEM
 *   operation, target_id and note are the columns that a browser may write when
 *   it PREPARES a request - and nothing else is ever written by a browser.
 *
 * THE STAMPS BELONG TO THE SERVER
 *   requested_by is stamped at the INSERT and the row is born 'pending'.
 *   decided_by and decided_at are stamped when a decider decides it.
 *   consumed_by and consumed_at are stamped when the final step consumes it -
 *   and a consumed request may never change its status again.
 *
 * THERE IS NO requested_at
 *   The table has no column of the creation: a request has no age and no
 *   creation time, and neither the interface nor the fake may invent one.
 */
export interface MockApprovalRequest {
  /** The id of the request - the browser supplies it, or the server makes it. */
  id: string;
  /** The operation of the request - one of the two that the app knows. */
  operation: 'transporter_approval' | 'payment_schedule_confirmation';
  /** The target of the request - the canonical id of the transporter. */
  target_id: string;
  /** The user that prepared the request - the server stamps it. */
  requested_by: string;
  /** The status of the request - 'pending', 'approved' or 'rejected'. */
  status: 'pending' | 'approved' | 'rejected';
  /** The note of the preparation - literal text, or null. */
  note: string | null;
  /** The user that decided the request - the server stamps it, or null. */
  decided_by: string | null;
  /** The moment of the decision - the server stamps it, or null. */
  decided_at: string | null;
  /** The user that consumed the request - the server stamps it, or null. */
  consumed_by: string | null;
  /** The moment of the consumption - the server stamps it, or null. */
  consumed_at: string | null;
}

/**
 * An object of the private bucket of the fake - a row of storage.objects with
 * the bytes that the upload carried.
 *
 * THE BYTES ARE SYNTHETIC AND IN MEMORY ONLY
 *   The fake never writes a file and never reaches a project of Supabase: the
 *   bytes are the bytes that the test built, kept in the state of the fake so
 *   that a signed read may answer them again and so that a test may prove
 *   that an overwrite never happened.
 */
export interface MockStorageObject {
  /** The bucket of the object - the bucket of the compliance documents. */
  bucket: string;
  /** The name of the object inside the bucket - the path of the document. */
  name: string;
  /** The content type of the part of the upload - null when none was sent. */
  contentType: string | null;
  /** The bytes that were uploaded. */
  bytes: Uint8Array;
  /** The number of the bytes. */
  size: number;
  /** The moment of the upload. */
  createdAt: string;
  /** The "sub" of the session that uploaded - null when there was none. */
  uploadedBy: string | null;
}

/**
 * A signed URL that the fake minted - the token and the moment of its end.
 *
 * THE TOKEN IS A WORD OF THE FAKE
 *   It is never a token of a project of Supabase, it is never written to a
 *   log and it is never put into the message of an assertion: a test names
 *   the call of the log and never the URL.
 */
export interface MockSignedToken {
  /** The synthetic token of the URL. */
  token: string;
  /** What the token opens - the bucket and the object path. */
  path: string;
  /** The moment - epoch seconds - from which the token is no longer valid. */
  expiresAt: number;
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
 * A call that the fake answered - the ONE ordered log of REST and of Storage.
 *
 * WHY ONE LOG FOR TWO SERVICES
 *   UI-6 writes a document with TWO requests: the POST of the row to REST and
 *   the POST of the object to Storage.  They arrive on two different services
 *   of the fake, and the log of the requests of REST alone can never prove
 *   which of the two came first.  The sequence number is ONE number for both
 *   services, taken at the moment the call ARRIVES, so that a test may prove
 *   that the row was written BEFORE the object was uploaded - and that no
 *   object was uploaded after a row that the server refused.
 *
 * THE TWO FIELDS THAT THE SHAPE OF THE BRIEF DID NOT NAME
 *   `filename` and `overwrote` are the two things a test needs from an upload
 *   and that the other fields can not carry: the name of the part of the
 *   multipart body (the original name of the file) and the proof that an
 *   upload replaced an object that was already there.  They are null and false
 *   for every call that is not an upload.
 */
export interface MockCall {
  /** 1-based and monotonic across REST and Storage - the order of arrival. */
  seq: number;
  /** The service of the call. */
  kind: 'rest' | 'storage';
  /** The method - GET, POST, PATCH or DELETE. */
  method: string;
  /** REST: the table.  Storage: 'upload' | 'list' | 'sign' | 'get'. */
  target: string;
  /**
   * REST: the query string of the call.  Storage: the bucket and the object
   * path - for a list the bucket and the prefix that was asked for.
   */
  path: string;
  /** The parsed JSON body - null for an upload and for a GET. */
  body: unknown;
  /** Storage upload only - the content type of the part of the file. */
  contentType: string | null;
  /** Storage upload only - the x-upsert header exactly as it was sent. */
  upsert: string | null;
  /** Storage upload only - the number of the bytes of the part of the file. */
  bytes: number | null;
  /** Storage upload only - the file name of the part of the file. */
  filename: string | null;
  /** Storage upload only - true when the upload replaced an existing object. */
  overwrote: boolean;
  /** The status that the fake answered. */
  status: number;
}

/**
 * The answer of ONE read of the row of app_users - who asked and what he was
 * told.
 *
 * THE NEXT READER
 *   The row of the profile of the reader that comes is the row that decides
 *   what he may do: a row that says that he is not active sends him to
 *   /no-access, a row that says that his role may not read the documents
 *   keeps him away from them, and a read that fails tells the interface
 *   nothing at all.  A test may prove that the next reader really is that
 *   reader.
 */
export interface ProfileAnswer {
  /** The id of the caller - null when the read carried no token. */
  sub: string | null;
  /** The status of the answer - 200 is the normal one. */
  status: number;
  /** The role of the row - null when the answer was not a row. */
  role: string | null;
  /** The flag of active of the row. */
  active: boolean;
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
  /**
   * The gate of the held answer of the read of app_users - null when none.
   *
   * THE PROFILE OF THE NEXT READER
   *   The read of the row of app_users is the FIRST thing that the interface
   *   does for a reader whose session it does not know yet, and the paint of
   *   the screen of that reader WAITS for it.  A test that holds this gate
   *   holds the paint of the next reader - and the screen of the reader that
   *   was there before stays on the screen while it waits.
   */
  holdProfile: Promise<void> | null;
  /**
   * The role of the row of app_users of the SECOND user - null when the second
   * user is the management of the fake.  A test uses it to make the next
   * reader a reader that may not read the compliance documents.
   */
  roleOfTheSecondUser: string | null;
  /**
   * The flag of active of the row of app_users of the SECOND user - null when
   * it is the flag of the state of the test.
   *
   * THE NEXT READER HAS NO INTERFACE
   *   A row that says that the reader is not active any more sends him to
   *   /no-access: he may not read the documents of a transporter - and the
   *   signed link of the reader that was there before may not be his.
   */
  activeOfTheSecondUser: boolean | null;
  /**
   * The answer of the read of the row of app_users of the SECOND user - null
   * when it is the answer of the state of the test.
   *
   * THE READ OF THE PROFILE OF THE NEXT READER FAILS
   *   The interface is told nothing about the role of the next reader: the
   *   screen that carries the link of the reader that was there before may
   *   never be taken away by a paint that knows nothing.
   */
  profileStatusOfTheSecondUser: number | null;
  /**
   * The answers of the reads of the row of app_users - one entry for every
   * read that arrived.
   *
   * WHO ASKED AND WHAT HE WAS TOLD
   *   The record carries the id of the caller and the row that the fake is
   *   about to answer: a test may prove that the next reader is the reader
   *   that the variant of the test wants him to be.
   */
  profileAnswers: ProfileAnswer[];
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
   * When it is true, the writes of the REQUESTS (UI-7) answer 200 with [] -
   * a write that changed no row: the preparation and the decision of a
   * request change nothing and the server says so with an empty list.
   */
  approvalChangesNoRow: boolean;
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
   * The number of the reads of the transporters that the fake ANSWERED - a
   * read that waited for its release is counted when it goes out.
   */
  transporterReads: number;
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

  // -------------------------------------------------------------------------
  // UI-6 - THE COMPLIANCE DOCUMENTS AND THE PRIVATE BUCKET
  //
  // The documents of a transporter are TWO things that live on two services:
  // the row of public.compliance_documents (REST) and the object of the
  // private bucket onboarding-documents (Storage).  The fake keeps both, so
  // that a read after a write is honest on both sides.
  // -------------------------------------------------------------------------

  /** The rows of public.compliance_documents. */
  complianceDocuments: MockComplianceDocument[];
  /** The rows of public.approval_requests - the requests of UI-7. */
  approvalRequests: MockApprovalRequest[];
  /** The gate of the held answer of the reads of the approval requests. */
  holdApprovalRequests: Promise<void> | null;
  /** How many times the requests of UI-7 were read. */
  approvalReads: number;
  /** The objects of the private bucket onboarding-documents. */
  storageObjects: MockStorageObject[];
  /**
   * The signed URLs that the fake minted - the token, what it opens and the
   * moment of its end.  A signed read that carries a token that is not here,
   * or a token whose moment has passed, is refused.
   */
  signedTokens: MockSignedToken[];
  /**
   * EVERY call that the fake answered - REST and Storage in ONE ordered log.
   * The log of the requests of REST (requests, insertCalls, patchCalls) keeps
   * its own shape: this one is added beside it and carries the sequence number
   * that proves the ORDER of the two services.
   */
  calls: MockCall[];
  /** The gate of the held answer of the reads of the compliance documents. */
  holdComplianceDocuments: Promise<void> | null;
  /**
   * When it is set, the POST of a compliance document answers this status and
   * this body - the refusal of the server for the row.
   */
  compliancePostRefusal: { status: number; body: unknown } | null;
  /**
   * When it is true, the POST of a compliance document answers 200 with [] and
   * NO row is written: the server wrote nothing and the interface must not
   * upload a file for a row that is not there.
   */
  compliancePostNoRow: boolean;
  /**
   * When it is true, the POST of a compliance document WRITES the row and
   * answers a row whose id and object_name are NOT the ones of the request:
   * the write happened and the representation that came back is not the row of
   * this document.  The interface has to notice and must not upload.
   */
  compliancePostMalformedRow: boolean;
  /**
   * When it is true, the POST of a compliance document WRITES the row and the
   * ANSWER NEVER COMES: the call is cut off after the write, so the server
   * stored the document and the reader will never know it.  The answer of
   * such a write is AMBIGUOUS - the interface may not send the same write
   * again, or a SECOND document is stored.
   */
  compliancePostLostAnswer: boolean;
  /**
   * When it is true, the PATCH of a compliance document answers 200 with []
   * and the row stays exactly as it is - a write that changed no row.
   */
  compliancePatchNoRow: boolean;
  /**
   * The failures of Storage - the status and the body of the answer of an
   * upload, of a list and of a sign.  null means that the call is answered
   * normally.
   */
  storageFailures: {
    upload: { status: number; body: unknown } | null;
    list: { status: number; body: unknown } | null;
    sign: { status: number; body: unknown } | null;
  };
  /**
   * The delays of Storage in milliseconds - the answer of an upload, of a list
   * and of a sign waits this long before it goes out.  A slow answer is how a
   * test makes a second submit arrive while the first one is still on its way.
   */
  storageDelays: { upload: number; list: number; sign: number };
  /**
   * The gate of the held answer of an upload - null when none.  The fake
   * awaits it BEFORE it answers, so that a test may interleave a second submit
   * between the arrival of the upload and its answer.
   */
  holdStorageUpload: Promise<void> | null;
  /** The gate of the held answer of a list - null when none. */
  holdStorageList: Promise<void> | null;
  /** The gate of the held answer of a sign - null when none. */
  holdStorageSign: Promise<void> | null;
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
  | 'transporter_drivers'
  | 'compliance_documents'
  | 'approval_requests';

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
    holdProfile: null,
    roleOfTheSecondUser: null,
    activeOfTheSecondUser: null,
    profileStatusOfTheSecondUser: null,
    profileAnswers: [],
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
    approvalChangesNoRow: false,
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
    transporterReads: 0,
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
    // UI-6 - a fresh fake starts with no document, no object and no token: a
    // test adds the rows that it needs itself.
    complianceDocuments: [],
    // UI-7 - a fresh fake starts with no request: a test adds the rows that it
    // needs itself.
    approvalRequests: [],
    holdApprovalRequests: null,
    approvalReads: 0,
    storageObjects: [],
    signedTokens: [],
    calls: [],
    holdComplianceDocuments: null,
    compliancePostRefusal: null,
    compliancePostNoRow: false,
    compliancePostMalformedRow: false,
    compliancePostLostAnswer: false,
    compliancePatchNoRow: false,
    storageFailures: { upload: null, list: null, sign: null },
    storageDelays: { upload: 0, list: 0, sign: 0 },
    holdStorageUpload: null,
    holdStorageList: null,
    holdStorageSign: null,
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
  if (table === 'compliance_documents') state.holdComplianceDocuments = gate;
  if (table === 'approval_requests') state.holdApprovalRequests = gate;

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
    if (table === 'compliance_documents') state.holdComplianceDocuments = null;
    if (table === 'approval_requests') state.holdApprovalRequests = null;

    release();
  };
}

/**
 * Holds the answer of the read of the profile - the answer of the read of
 * app_users waits for the release of the test.
 *
 * WHY A GATE OF ITS OWN
 *   The read of the profile is the FIRST read of a reader that the interface
 *   does not know yet, and the paint of the screen of that reader waits for
 *   it.  A test that holds this gate holds that paint - and the screen of the
 *   reader that was there before stays on the screen, with everything that is
 *   on it, while the next reader waits.
 *
 * @param state the state of the fake
 * @returns the function that releases the answer
 */
export function holdProfileRead(state: MockState): () => void {
  let release = (): void => {};

  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });

  state.holdProfile = gate;

  return () => {
    state.holdProfile = null;

    release();
  };
}

/**
 * Holds the answer of ONE call of Storage - the answer waits for the release
 * of the test.
 *
 * WHY A GATE AND NOT ONLY A DELAY
 *   A delay races the clock of the machine; a gate does not.  The upload of
 *   UI-6 comes after the answer of the row, and a test that wants a SECOND
 *   submit to arrive between the two needs to know exactly where the first
 *   one is: the fake awaits the gate before it answers, so the second submit
 *   is sent while the first one is still on its way.
 *
 * @param state the state of the fake
 * @param what  the call of Storage whose answer is held
 * @returns the function that releases the answer
 */
export function holdStorage(state: MockState, what: 'upload' | 'list' | 'sign'): () => void {
  let release = (): void => {};

  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });

  if (what === 'upload') state.holdStorageUpload = gate;
  if (what === 'list') state.holdStorageList = gate;
  if (what === 'sign') state.holdStorageSign = gate;

  return () => {
    if (what === 'upload') state.holdStorageUpload = null;
    if (what === 'list') state.holdStorageList = null;
    if (what === 'sign') state.holdStorageSign = null;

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
    // A GATE OF ITS OWN - a release may NOT take the gate of a LATER write
    // away.  A test that holds the write of A and then the write of B releases
    // A first, and the write of B must stay held: the gate that the release
    // of A takes away is the gate of A and not the gate of B.
    if (state.holdWrites === gate) {
      state.holdWrites = null;
    }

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
 * The recorder of the status of the answer of a call - one for every call
 * that the fake answered.
 *
 * WHY THE ROUTE IS THE KEY
 *   The status of an answer is only known at the moment the answer goes out,
 *   and the answers of this fake are written in many places: the helpers of
 *   the refusals, the helper of the row of a write, the failure of a read, the
 *   fallback of a table.  A recorder that belongs to the ROUTE needs no change
 *   of signature anywhere: every answer goes through json() or through the
 *   answer of the bytes, and both look the recorder up.  Two calls that are on
 *   their way at the same moment - a held read and a second request - carry
 *   two different routes and never write into each other's entry of the log.
 *
 *   The map is weak: the route of a call is garbage as soon as the call is
 *   answered, and the recorder goes with it.
 */
const statusRecorders = new WeakMap<Route, (status: number) => void>();

/**
 * Opens the entry of a call in the ONE log of REST and of Storage, and makes
 * the status of the answer land in that entry when the answer goes out.
 *
 * THE NUMBER IS TAKEN AT THE MOMENT OF ARRIVAL
 *   The sequence number is taken here, before any gate and before any delay:
 *   the log proves the order in which the calls ARRIVED, which is the order
 *   that UI-6 has to prove - the row first and the object after it.
 *
 * @param state  the state of the fake
 * @param route  the way of the browser
 * @param fields the fields of the call - everything but the number and the status
 * @returns the entry of the log
 */
function recordCall(
  state: MockState,
  route: Route,
  fields: Omit<MockCall, 'seq' | 'status'>,
): MockCall {
  const call: MockCall = { ...fields, seq: state.calls.length + 1, status: 0 };

  state.calls.push(call);

  statusRecorders.set(route, (status: number) => {
    call.status = status;
  });

  return call;
}

/**
 * The answer of the fake: a JSON body with the status.
 *
 * @param route  the way of the browser
 * @param status the status of the answer
 * @param body   the body of the answer
 */
async function json(route: Route, status: number, body: unknown): Promise<void> {
  // THE UNIFIED LOG - the status of this answer lands in the entry of the call
  // when the call has one.  A call of Auth has none and nothing is recorded.
  const record = statusRecorders.get(route);

  if (record) record(status);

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

  // THE SAME CALL IN THE ONE LOG OF REST AND OF STORAGE - the number of the
  // call is taken here, at the moment of arrival, so that a test may prove
  // that the POST of the row came before the POST of the object.  A GET carries
  // no body in the log: the body of a read is the query.
  recordCall(state, route, {
    kind: 'rest',
    method: request.method(),
    target: table,
    path: url.search,
    body: request.method() === 'GET' ? null : body,
    contentType: null,
    upsert: null,
    bytes: null,
    filename: null,
    overwrote: false,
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

    // THE COMPLIANCE DOCUMENTS (UI-6) - the row comes BEFORE the object.  The
    // generic refusal and the generic "write of no row" of the POST are the
    // switches of the other tables: the documents have their own switches,
    // because a refusal of the row is exactly what UI-6 has to survive.
    if (table === 'compliance_documents') {
      await insertCompliance(
        route,
        state,
        body,
        subOf(request.headers()['authorization'] ?? null),
        request.headers()['prefer'] ?? null,
      );

      return;
    }

    // THE APPROVAL REQUESTS (UI-7) - the preparation of a request.  The server
    // owns the stamp of the requester and the row is born pending.
    if (table === 'approval_requests') {
      await insertApproval(
        route,
        state,
        body,
        subOf(request.headers()['authorization'] ?? null),
      );

      return;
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

    // THE COMPLIANCE DOCUMENTS (UI-6) - the metadata of a document.  The
    // generic switches of the PATCH belong to the other tables: a document has
    // its own "write that changed no row".
    if (table === 'compliance_documents') {
      await patchCompliance(
        route,
        state,
        id,
        (body ?? {}) as Record<string, unknown>,
        subOf(request.headers()['authorization'] ?? null),
        request.headers()['prefer'] ?? null,
      );

      return;
    }

    // THE APPROVAL REQUESTS (UI-7) - the decision of a decider.  Only a
    // pending request may be decided and the server owns the stamps.
    if (table === 'approval_requests') {
      await patchApproval(
        route,
        state,
        id,
        (body ?? {}) as Record<string, unknown>,
        subOf(request.headers()['authorization'] ?? null),
      );

      return;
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
    // WHO IS THE CALLER
    //   The token of the session carries the id of the user that asked - and
    //   the session of the browser is SHARED by its tabs: a tab that signs in
    //   as another user asks for the row of THAT user without ever saying so
    //   to the fake.  The id of the token is the truth; the id of the state is
    //   the answer of the fake to the sign in with a password.
    const sub = subOf(request.headers()['authorization'] ?? null);
    const isTheSecondCaller = sameId(sub ?? state.currentUserId, USER_ID_TWO);

    // THE ANSWER OF THE READ OF THE PROFILE - the answer of the row of the
    // caller.  THE ANSWER OF THE SECOND CALLER MAY BE ANOTHER ONE: a test
    // makes the read of the profile of the next reader fail, and the read of
    // the reader that was there before stays the normal one.
    const status =
      isTheSecondCaller && state.profileStatusOfTheSecondUser !== null
        ? state.profileStatusOfTheSecondUser
        : state.profileStatus;

    // The row of the caller - the second user of the fake project is
    // MANAGEMENT, the first one is the role of the state of the test.  The
    // column uuid of PostgreSQL compares the ids without the case of their
    // letters.
    //
    // THE ROLE OF THE SECOND USER MAY BE ANOTHER ONE - a test makes the next
    // reader a reader that may not read the compliance documents.  The rule of
    // the fake is the rule it was: the second caller is the management of the
    // fake, and the switch of a test only says something about the next
    // reader.
    const role =
      isTheSecondCaller && state.roleOfTheSecondUser !== null
        ? state.roleOfTheSecondUser
        : sameId(state.currentUserId, USER_ID_TWO)
          ? ROLE_TWO
          : state.role;

    // THE FLAG OF ACTIVE OF THE SECOND USER MAY BE FALSE - the next reader
    // has no interface any more and he lands on /no-access.
    const active =
      isTheSecondCaller && state.activeOfTheSecondUser !== null
        ? state.activeOfTheSecondUser
        : state.active;

    // THE RECORD OF THE ANSWER - a test may prove that the row of the next
    // reader is the row that the variant of the test asks for.  The record is
    // made when the read ARRIVES: the answer of a held read waits, but the
    // row that it will carry is known already.
    state.profileAnswers.push({ sub, status, role, active });

    // THE READ OF THE PROFILE MAY BE HELD - the answer waits for the release
    // of the test.  The paint of the screen of the reader that waits for this
    // read waits with it: the screen of the reader that was there before stays
    // on the screen until the answer comes.
    if (state.holdProfile) {
      state.heldReads += 1;
      await state.holdProfile;
    }

    if (status !== 200) {
      await json(route, status, {
        message: 'the fake database is broken',
        code: 'XX000',
      });

      return;
    }

    await json(route, 200, [{ role, active }]);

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
    // THE ANSWER OF A HELD READ IS THE ANSWER OF THE MOMENT OF THE REQUEST
    //   The rows of the trucks are TAKEN when the request ARRIVES and not when
    //   it is answered: a test may change the trucks of the fake while the
    //   answer is on its way, and the answer that arrives late then carries
    //   the OLD list of the trucks (PR23-SFc).  The reads that are NOT held
    //   are answered exactly as they were answered before.
    const wanted = idsOf(url.searchParams.get('id'));
    const transporter = idOf(url.searchParams.get('transporter_id'));
    const window = windowOfTheGit(url.searchParams.getAll('git_expiry'));

    const trucksOfTheRequest = (): MockVehicle[] =>
      state.vehicles.filter(
        (vehicle) =>
          (wanted.length === 0 || includesId(wanted, vehicle.id)) &&
          (!transporter || sameId(vehicle.transporter_id, transporter)) &&
          isInsideTheWindow(vehicle, window),
      );

    // THE LIST OF THE TRUCKS AS IT WAS WHEN THE REQUEST ARRIVED - null when
    // the read was not held.
    let snapshot: MockVehicle[] | null = null;

    if (state.holdVehicles) {
      state.heldReads += 1;
      snapshot = trucksOfTheRequest();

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
    //
    // THE WINDOW OF THE GIT - "git_expiry=gte.<day>" and "git_expiry=lte.<day>"
    // are the two ends of the window of the next thirty days and BOTH ends are
    // inside it.  A row without an expiry is never in the window.
    const role = roleOfCaller(state, subOf(request.headers()['authorization'] ?? null));

    // THE RLS OF THE READ - a row that the role may not read is not there.
    if (!READ_ROLES_OF_UI5.includes(role)) {
      await json(route, 200, []);

      return;
    }

    // THE ANSWER OF THE PICK-LIST MAY BE LATE - a test holds it (S2).
    await holdPickListOf(state, transporter);

    // the list of the trucks is FILTERED on the transporter - the trucks of
    // another transporter are never in it.  A read that was HELD answers with
    // the list that the request carried when it ARRIVED.
    const rows = orderedBy(
      snapshot ?? trucksOfTheRequest(),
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

    // THE COUNT IS THE COUNT OF THE ANSWERED READS
    //   The read of the transporters is counted when its answer has LEFT the
    //   server and not when it was asked for: a test that waits for the count
    //   and that looks at the screen after it looks at the screen of THAT
    //   answer - and not at the screen that was there before it.
    state.transporterReads += 1;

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

  if (table === 'compliance_documents') {
    await readCompliance(
      route,
      state,
      url,
      id,
      subOf(request.headers()['authorization'] ?? null),
    );

    return;
  }

  if (table === 'approval_requests') {
    await readApprovalRequests(
      route,
      state,
      url,
      id,
      subOf(request.headers()['authorization'] ?? null),
    );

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

    // THE FINAL STEP OF UI-7 - the approval of a transporter and the
    // confirmation of a payment schedule are NOT ordinary writes: they need
    // an approved request that the caller decided and that the caller did not
    // prepare, and they CONSUME that request.
    if (Object.prototype.hasOwnProperty.call(body, 'status')) {
      const refusal = refusalOfTheFinalTransporterStep(state, row, body, sub, role);

      if (refusal !== null) {
        await json(route, 409, { code: 'P0001', message: refusal, details: null, hint: null });

        return;
      }

      // A transporter that is already approved matches no row: the answer is
      // 200 with an empty list and the interface must not call that a success.
      if (row.status === 'approved') {
        await json(route, 200, []);

        return;
      }

      const request = eligibleApprovalRequest(state, sub ?? '', 'transporter_approval', row.id);

      row.status = 'approved';
      row.approved_by = sub ?? null;
      row.approved_at = new Date().toISOString();

      if (request) {
        request.consumed_by = sub ?? null;
        request.consumed_at = new Date().toISOString();
      }

      await answerWithTheRow(route, 200, prefer, { ...row });

      return;
    }

    if (Object.prototype.hasOwnProperty.call(body, 'payment_schedule_confirmed_by')) {
      const refusal = refusalOfTheFinalScheduleStep(state, row, body, sub, role);

      if (refusal !== null) {
        await json(route, 409, { code: 'P0001', message: refusal, details: null, hint: null });

        return;
      }

      // A schedule that is already confirmed matches no row.
      if (row.payment_schedule_confirmed_by !== null) {
        await json(route, 200, []);

        return;
      }

      const request = eligibleApprovalRequest(
        state,
        sub ?? '',
        'payment_schedule_confirmation',
        row.id,
      );

      row.payment_schedule_confirmed_by = sub ?? null;
      row.payment_schedule_confirmed_at = new Date().toISOString();

      if (request) {
        request.consumed_by = sub ?? null;
        request.consumed_at = new Date().toISOString();
      }

      await answerWithTheRow(route, 200, prefer, { ...row });

      return;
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

    // THE WRITE IS ATOMIC
    //   The truck that is CHECKED is the truck that is WRITTEN: the values of
    //   the body are put into a COPY of the row, the GIT check of the database
    //   is made against that copy and the row of the fake is only written
    //   when the check passes.
    //
    //   The database writes NOTHING when it refuses: a write that the GIT
    //   check refuses leaves the row of the truck exactly as it was, and the
    //   reader that reads it again sees the truck that he knows - NOT a truck
    //   that carries a policy that the database never accepted.
    const candidate: MockVehicle = { ...row };

    for (const column of WRITABLE_TRUCK_COLUMNS) {
      if (!Object.prototype.hasOwnProperty.call(body, column)) continue;

      if (column === 'git_policy_number') {
        candidate.git_policy_number = policyNumberOf(textOf(body[column]));

        continue;
      }

      if (column === 'git_expiry' || column === 'git_contingent_expiry') {
        (candidate as unknown as Record<string, unknown>)[column] = dayOf(body[column]);

        continue;
      }

      (candidate as unknown as Record<string, unknown>)[column] = textOf(body[column]);
    }

    // THE GIT CHECK OF THE DATABASE - a truck that carries a leg is checked
    // again when its policy changes.
    const refusal = refusalOfTheGitCheck(state, candidate);

    if (refusal !== null) {
      await json(route, 409, {
        code: 'P0001',
        message: refusal,
        details: null,
        hint: null,
      });

      return;
    }

    // THE WRITE - the row of the fake is written NOW and not before.
    Object.assign(row, candidate);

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

    if (path.startsWith('/storage/v1/')) {
      await answerStorage(route, state);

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

// ---------------------------------------------------------------------------
// UI-6 - THE COMPLIANCE DOCUMENTS (public.compliance_documents).
//
// THE RULES COME FROM THE MIGRATIONS AND WERE CHECKED ON THE DATABASE
//   supabase/migrations/20261122100000_onboarding_records.sql:109-143  the table
//   supabase/migrations/20261122100100_onboarding_rules.sql:77-86    the RLS
//   supabase/migrations/20261122100100_onboarding_rules.sql:97-136   the stamps
//   supabase/migrations/20261122100100_onboarding_rules.sql:145-217  the guard
//   supabase/migrations/20261122100400_pr3_review_r1.sql:660-686     the freeze
//
//   The policies, read out of pg_policies of the database tms_test on the port
//   54342:
//     compliance_documents_select  USING   the four office roles
//     compliance_documents_insert  CHECK   administration and management
//     compliance_documents_update  USING   administration and management
//     compliance_documents_update  CHECK   administration and management
//   There is NO policy and NO grant for DELETE.
//
//   THE ORDER OF THE REFUSALS IS THE ORDER OF THE DATABASE
//     1 the RLS, for a role that may not write;
//     2 the trigger of the guard (the vehicle and the driver);
//     3 the trigger of the ownership (an UPDATE only);
//     4 the trigger of the stamps - what the client sent is thrown away;
//     5 the NOT NULL columns, the CHECK constraints and the unique indexes.
//   The triggers of BEFORE fire in the order of their names - guard, ownership,
//   stamps - and the constraints are looked at after them.
// ---------------------------------------------------------------------------

/** The roles that may write the compliance documents - administration and management. */
const WRITE_ROLES_OF_UI6 = ['administration', 'management'];

/**
 * The roles that may read the compliance documents - the four office roles.
 *
 * A role that is not one of them - hermes, customer, transporter, a caller
 * without a session - reads NOTHING: the SELECT policy excludes every row, so
 * the answer is 200 with an empty list and never a refusal.
 */
const READ_ROLES_OF_UI6 = ['finance', 'administration', 'operations', 'management'];

/** The bucket of the compliance documents - a private bucket, never a public one. */
export const ONBOARDING_BUCKET = 'onboarding-documents';

/**
 * The id of the compliance document that the fake makes of an insert that
 * carries no id.
 *
 * THE BROWSER SUPPLIES THE ID (E3)
 *   UI-6 generates one lower-case UUID with crypto.randomUUID() and sends it
 *   with the derived path, so the id of a row of the tests is the id that the
 *   test made.  The constant is here for the one insert that carries none: the
 *   column has a default and the fake issues one, exactly like the database.
 */
export const INSERTED_COMPLIANCE_DOCUMENT_ID = 'c0000000-0000-4000-8000-000000000001';

/**
 * The id that the fake issues for the n-th insert that carried no id.
 *
 * @param index the number of the rows that the state already holds
 * @returns the id
 */
function complianceIdMadeOf(index: number): string {
  return `c0000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`;
}

/**
 * The path of the object of a document - the shape that the CHECK constraint
 * of the database demands.
 *
 * THE CASE OF THE LETTERS
 *   The constraint compares object_name with 'transporters/' || transporter_id
 *   ::text || '/compliance/' || id::text, and the cast of a uuid to text is the
 *   LOWER-CASE canonical form.  A path that carries the ids in upper case is
 *   refused by the constraint - the fake compares the lower-case form, exactly
 *   like the database does.
 *
 * @param transporterId the id of the transporter
 * @param documentId    the id of the document
 * @returns the path of the object
 */
function objectPathOf(transporterId: string, documentId: string): string {
  return `transporters/${transporterId.toLowerCase()}/compliance/${documentId.toLowerCase()}`;
}

/**
 * The canonical text of a uuid that a client sent.
 *
 * THE COLUMN uuid OF POSTGRESQL DOES NOT KEEP THE CASE
 *   A uuid is stored in its canonical lower-case form and it is returned that
 *   way: a client that sends an id in upper case gets the lower-case id back,
 *   and the words of a refusal carry the lower-case id as well.  object_name
 *   is TEXT and keeps the letters that were sent - which is exactly why a path
 *   in upper case is refused by the check constraint of the table.
 *
 * @param value the value of the body
 * @returns the lower-case text, or null when the value holds no text
 */
function uuidOf(value: unknown): string | null {
  const text = textOf(value);

  return text === null ? null : text.toLowerCase();
}

/**
 * The value of a column of a compliance document, for the order of a read.
 *
 * @param row    the row
 * @param column the name of the column
 * @returns the value of the column as text, or null
 */
function valueOfTheCompliance(row: MockComplianceDocument, column: string): string | null {
  if (column === 'id') return row.id;
  if (column === 'transporter_id') return row.transporter_id;
  if (column === 'vehicle_id') return row.vehicle_id;
  if (column === 'driver_id') return row.driver_id;
  if (column === 'document_type') return row.document_type;
  if (column === 'expiry_date') return row.expiry_date;
  if (column === 'bucket_id') return row.bucket_id;
  if (column === 'object_name') return row.object_name;
  if (column === 'original_filename') return row.original_filename;
  if (column === 'uploaded_by') return row.uploaded_by;
  if (column === 'uploaded_at') return row.uploaded_at;
  if (column === 'created_by') return row.created_by;
  if (column === 'created_at') return row.created_at;

  return null;
}

/**
 * The refusal of the trigger of the guard - the words of PostgreSQL.
 *
 * THE WORDS COME FROM THE DATABASE
 *   private.compliance_document_guard() raises with
 *   'compliance document refused: the vehicle % does not exist',
 *   'compliance document refused: the vehicle % belongs to another transporter',
 *   'compliance document refused: the driver % does not exist' and
 *   'compliance document refused: the driver % belongs to another transporter'.
 *   The raise has no DETAIL and no HINT, so details and hint are null, and the
 *   code of a raise exception is P0001.
 *
 * @param route   the way of the browser
 * @param message the words of the refusal
 */
async function refuseOfTheGuard(route: Route, message: string): Promise<void> {
  await json(route, 409, {
    code: 'P0001',
    message,
    details: null,
    hint: null,
  });
}

/**
 * The refusal of the trigger of the ownership - the words of PostgreSQL.
 *
 * THE WORDS COME FROM THE DATABASE
 *   private.compliance_document_ownership() (the body of
 *   20261122100400_pr3_review_r1.sql:661-686, which replaced the one of
 *   20261122100100_onboarding_rules.sql) raises, in this order:
 *     'compliance document refused: the object of a document may never be changed'
 *     'compliance document refused: the transporter of a document may never be changed'
 *     'compliance document refused: the vehicle of a document may never be changed'
 *     'compliance document refused: the driver of a document may never be changed'
 *     'compliance document refused: the bucket of a document may never be changed'
 *
 * @param route the way of the browser
 * @param what  which of the five fields was moved
 */
async function refuseOfTheOwnership(
  route: Route,
  what: 'object' | 'transporter' | 'vehicle' | 'driver' | 'bucket',
): Promise<void> {
  await refuseOfTheGuard(
    route,
    `compliance document refused: the ${what} of a document may never be changed`,
  );
}

/**
 * The refusal of a duplicate key - the words of PostgreSQL and its DETAIL.
 *
 * THE WORDS COME FROM THE DATABASE
 *   The DETAIL of a unique violation is "Key (id)=(<uuid>) already exists." and
 *   it is deterministic, so the fake carries it: PostgREST puts it in the field
 *   "details" of the error and a test may read it.  The DETAIL of a CHECK
 *   violation is "Failing row contains (...)" and it holds the timestamps of
 *   now(), so the fake does NOT carry that one - the existing helpers of this
 *   file answer details: null for a check as well.
 *
 * @param route      the way of the browser
 * @param constraint the name of the unique index
 * @param detail     the DETAIL of PostgreSQL
 */
async function refuseOfTheDuplicateKey(
  route: Route,
  constraint: string,
  detail: string,
): Promise<void> {
  await json(route, 409, {
    code: '23505',
    message: `duplicate key value violates unique constraint "${constraint}"`,
    details: detail,
    hint: null,
  });
}

/**
 * The guard of the vehicle and of the driver of a document - the trigger of
 * the database, answered by the fake.
 *
 * THE GUARD LOOKS AT THE ROW THAT WOULD BE WRITTEN
 *   It runs on the NEW row - on an UPDATE that is the row with the fields of
 *   the body applied - and it runs BEFORE the trigger of the ownership: a
 *   write that moves the driver of a document to a driver of ANOTHER
 *   transporter is refused by the guard and never reaches the freeze.
 *
 * @param state        the state of the fake
 * @param transporterId the transporter of the row
 * @param vehicleId    the vehicle of the row, or null
 * @param driverId     the driver of the row, or null
 * @returns the words of the refusal, or null when the guard passes
 */
function refusalOfTheComplianceGuard(
  state: MockState,
  transporterId: string,
  vehicleId: string | null,
  driverId: string | null,
): string | null {
  if (vehicleId !== null) {
    const vehicle = state.vehicles.find((candidate) => sameId(candidate.id, vehicleId));

    if (!vehicle) {
      return `compliance document refused: the vehicle ${vehicleId} does not exist`;
    }

    if (!sameId(vehicle.transporter_id, transporterId)) {
      return `compliance document refused: the vehicle ${vehicleId} belongs to another transporter`;
    }
  }

  if (driverId !== null) {
    const driver = state.drivers.find((candidate) => sameId(candidate.id, driverId));

    if (!driver) {
      return `compliance document refused: the driver ${driverId} does not exist`;
    }

    if (!sameId(driver.transporter_id, transporterId)) {
      return `compliance document refused: the driver ${driverId} belongs to another transporter`;
    }
  }

  return null;
}

/**
 * The READ of the compliance documents.
 *
 * THE FILTERS AND THE ORDER
 *   The read honours "transporter_id=eq.<uuid>", "id=eq.<uuid>",
 *   "vehicle_id=eq.<uuid>", "driver_id=eq.<uuid>" and the parameter "order".
 *   A query without an order is the order of UI-6: the newest row first, and
 *   the id of the rows of one moment after it - "created_at.desc,id.asc".
 *
 * THE RLS OF THE READ
 *   The SELECT policy is the four office roles.  A reader that is not one of
 *   them gets 200 with an empty list - the policy excludes the row and the
 *   answer is never a refusal.  (The database would refuse the call of a
 *   caller that may not even call current_app_role; the fake answers the
 *   empty list of the policy, like it does for every other table.)
 *
 * @param route the way of the browser
 * @param state the state of the fake
 * @param url   the address of the call - the filters and the order
 * @param id    the id of the filter "id=eq.<uuid>" - null when there is none
 * @param sub   the id of the user whose session reads
 */
async function readCompliance(
  route: Route,
  state: MockState,
  url: URL,
  id: string | null,
  sub: string | null,
): Promise<void> {
  // THE ANSWER MAY BE LATE - a test holds it and lets the reader go away.
  if (state.holdComplianceDocuments) {
    state.heldReads += 1;
    await state.holdComplianceDocuments;

    // THE HELD READ MAY END WITH AN ERROR.
    if (await answerHeldFailure(route, state, 'compliance_documents')) return;
  }

  const role = roleOfCaller(state, sub);

  // THE RLS OF THE READ - a row that the role may not read is not there.
  if (!READ_ROLES_OF_UI6.includes(role)) {
    await json(route, 200, []);

    return;
  }

  const transporter = idOf(url.searchParams.get('transporter_id'));
  const vehicle = idOf(url.searchParams.get('vehicle_id'));
  const driver = idOf(url.searchParams.get('driver_id'));

  const rows = state.complianceDocuments.filter(
    (row) =>
      (!id || sameId(row.id, id)) &&
      (!transporter || sameId(row.transporter_id, transporter)) &&
      (!vehicle || sameId(row.vehicle_id, vehicle)) &&
      (!driver || sameId(row.driver_id, driver)),
  );

  // THE ORDER - the order of the query, or the order of UI-6: the newest row
  // first and the id after it, so that two rows of one moment never move.
  const order = url.searchParams.get('order') ?? 'created_at.desc,id.asc';

  await json(route, 200, orderedBy(rows, order, valueOfTheCompliance));
}

/**
 * The INSERT of a compliance document - the row that comes BEFORE the object.
 *
 * THE RLS
 *   The INSERT policy is administration and management.  A role that is not
 *   one of them is refused with 403 and with 42501 and NO row is written; the
 *   words are the words of PostgreSQL:
 *     new row violates row-level security policy for table "compliance_documents"
 *   (the answer of an INSERT of an operations user on tms_test, port 54342).
 *
 * THE SERVER OWNS THE FOUR STAMPS
 *   uploaded_by and created_by are the "sub" of the session and uploaded_at
 *   and created_at are the moment of the write.  What the client sent for them
 *   is thrown away: the trigger private.onboarding_stamps() assigns them.
 *
 * THE PATH IS THE CHECK CONSTRAINT
 *   object_name has to be 'transporters/' || transporter_id::text ||
 *   '/compliance/' || id::text, otherwise PostgreSQL answers
 *     new row for relation "compliance_documents" violates check constraint
 *     "compliance_documents_object_name_check"
 *   (23514, produced on tms_test).  The check of the vehicle OR the driver
 *   follows it:
 *     new row for relation "compliance_documents" violates check constraint
 *     "compliance_documents_vehicle_or_driver_check"
 *
 * THE DUPLICATE
 *   A path that is already there is a duplicate of the id as well - the check
 *   constraint ties the path to the id of the row - so the database answers
 *     duplicate key value violates unique constraint "compliance_documents_pkey"
 *   with the DETAIL "Key (id)=(<uuid>) already exists."  The unique index of
 *   the path (compliance_documents_object_name_key) can not be reached by an
 *   INSERT: a second row with the path of another row is refused by the check
 *   constraint first.  The fake answers the one that the database answers.
 *
 * @param route  the way of the browser
 * @param state  the state of the fake
 * @param body   the body of the insert
 * @param sub    the id of the user whose session wrote
 * @param prefer the header that asks for the rows that the server returns
 */
async function insertCompliance(
  route: Route,
  state: MockState,
  body: unknown,
  sub: string | null,
  prefer: string | null,
): Promise<void> {
  const payload = (body ?? {}) as Record<string, unknown>;
  const role = roleOfCaller(state, sub);

  // THE RLS - a role that may not write is refused and NO row is written.
  if (!WRITE_ROLES_OF_UI6.includes(role)) {
    await refuseOfTheRls(route, 'compliance_documents');

    return;
  }

  // THE REFUSAL OF THE ROW - the switch of a test.  It comes after the RLS
  // (the database refuses the role before it looks at anything else) and before
  // every check of the body.
  if (state.compliancePostRefusal !== null) {
    await json(route, state.compliancePostRefusal.status, state.compliancePostRefusal.body);

    return;
  }

  const sentId = uuidOf(payload.id);
  const id = sentId ?? complianceIdMadeOf(state.complianceDocuments.length);
  const transporterId = uuidOf(payload.transporter_id) ?? '';
  const vehicleId = uuidOf(payload.vehicle_id);
  const driverId = uuidOf(payload.driver_id);
  const bucketId = textOf(payload.bucket_id) ?? ONBOARDING_BUCKET;
  const objectName = textOf(payload.object_name) ?? '';

  // THE TRIGGER OF THE GUARD - the vehicle and the driver belong to the
  // transporter of the document.  It runs before the check constraints.
  const guard = refusalOfTheComplianceGuard(state, transporterId, vehicleId, driverId);

  if (guard !== null) {
    await refuseOfTheGuard(route, guard);

    return;
  }

  // THE CHECK OF THE PATH - the first of the two checks of the table.
  if (objectName !== objectPathOf(transporterId, id)) {
    await refuseOfTheCheck(route, 'compliance_documents', 'compliance_documents_object_name_check');

    return;
  }

  // THE CHECK OF THE VEHICLE OR THE DRIVER - a document may belong to a truck
  // or to a driver, never to both.
  if (vehicleId !== null && driverId !== null) {
    await refuseOfTheCheck(
      route,
      'compliance_documents',
      'compliance_documents_vehicle_or_driver_check',
    );

    return;
  }

  // THE PRIMARY KEY - the same id twice.  It is what the database answers for
  // a path that is already there, because the path of a row IS its id.
  if (state.complianceDocuments.some((row) => sameId(row.id, id))) {
    await refuseOfTheDuplicateKey(
      route,
      'compliance_documents_pkey',
      `Key (id)=(${id.toLowerCase()}) already exists.`,
    );

    return;
  }

  // THE UNIQUE INDEX OF THE PATH - a row of the state that carries this path
  // under another id.  An INSERT can not make one (the check of the path
  // refuses it first), so this is the answer for a state that a test seeded.
  if (state.complianceDocuments.some((row) => row.object_name === objectName)) {
    await refuseOfTheDuplicateKey(
      route,
      'compliance_documents_object_name_key',
      `Key (object_name)=(${objectName}) already exists.`,
    );

    return;
  }

  // THE WRITE OF NO ROW - the server answers 200 with an empty list and
  // NOTHING is written: there is no row for an object and the interface must
  // not upload one.
  if (state.compliancePostNoRow) {
    await json(route, 200, []);

    return;
  }

  // THE SERVER STAMPS THE FOUR MOMENTS AND THE TWO ACTORS - what the client
  // sent for them is thrown away.
  const stampedAt = new Date().toISOString();

  const row: MockComplianceDocument = {
    id,
    transporter_id: transporterId,
    vehicle_id: vehicleId,
    driver_id: driverId,
    document_type: textOf(payload.document_type) ?? '',
    expiry_date: dayOf(payload.expiry_date),
    bucket_id: bucketId,
    object_name: objectName,
    original_filename: textOf(payload.original_filename),
    uploaded_by: sub,
    uploaded_at: stampedAt,
    created_by: sub,
    created_at: stampedAt,
  };

  state.complianceDocuments = [...state.complianceDocuments, row];

  // THE ANSWER THAT IS LOST - the row IS written and the answer NEVER comes:
  // the call is cut off after the write.  The server stored the document and
  // the reader will never know it: the answer of such a write is AMBIGUOUS
  // and the same write may not go out a second time.
  if (state.compliancePostLostAnswer) {
    await route.abort('failed');

    return;
  }

  // THE MALFORMED REPRESENTATION - the row IS written and the answer is a row
  // that is not the row of this request: another id and another path.  The
  // interface has to compare the answer with what it sent and must not upload.
  if (state.compliancePostMalformedRow) {
    await answerWithTheRow(route, 201, prefer, {
      ...row,
      id: 'e0000000-0000-4000-8000-0000000000e1',
      object_name: objectPathOf(transporterId, 'e0000000-0000-4000-8000-0000000000e1'),
    });

    return;
  }

  await answerWithTheRow(route, 201, prefer, { ...row });
}

/**
 * The UPDATE of a compliance document - the metadata only.
 *
 * THE RLS OF THE UPDATE
 *   The USING and the CHECK of the UPDATE policy are administration and
 *   management.  A role that is not one of them matches NO row - the database
 *   answered "UPDATE 0" for an operations user on tms_test - and PostgREST
 *   answers 200 with an empty list: it is never an error and the row stays as
 *   it is.
 *
 * THE ORDER OF THE REFUSALS IS THE ORDER OF THE DATABASE
 *   1 the guard (the vehicle and the driver of the row that would be written);
 *   2 the ownership (the object, the transporter, the vehicle, the driver and
 *     the bucket may never be moved - the trigger compares with IS DISTINCT
 *     FROM, so a body that repeats the value of the row is not a change);
 *   3 the check of the path of the row that would be written - a body that
 *     moves the id breaks the path, and the database answers the check
 *     constraint;
 *   4 the stamps are RESTORED from the row of before the update.
 *
 * @param route  the way of the browser
 * @param state  the state of the fake
 * @param id     the id of the filter "id=eq.<uuid>" - null when there is none
 * @param body   the body of the write
 * @param sub    the id of the user whose session wrote
 * @param prefer the header that asks for the rows that the server returns
 */
async function patchCompliance(
  route: Route,
  state: MockState,
  id: string | null,
  body: Record<string, unknown>,
  sub: string | null,
  prefer: string | null,
): Promise<void> {
  const role = roleOfCaller(state, sub);
  const row = state.complianceDocuments.find((candidate) => sameId(candidate.id, id));

  // THE USING OF THE POLICY AND THE ROW THAT IS NOT THERE - the server answers
  // 200 with an empty list and nothing is written.
  if (id === null || !row || !WRITE_ROLES_OF_UI6.includes(role)) {
    await json(route, 200, []);

    return;
  }

  // THE WRITE OF NO ROW - the switch of a test.  Nothing is applied.
  if (state.compliancePatchNoRow) {
    await json(route, 200, []);

    return;
  }

  // THE ROW THAT THE WRITE WOULD MAKE - the body applied to the row, with the
  // four stamps of the row: the trigger restores them.
  const next: MockComplianceDocument = {
    ...row,
    id: uuidOf(body.id) ?? row.id,
    transporter_id: uuidOf(body.transporter_id) ?? row.transporter_id,
    vehicle_id: Object.prototype.hasOwnProperty.call(body, 'vehicle_id')
      ? uuidOf(body.vehicle_id)
      : row.vehicle_id,
    driver_id: Object.prototype.hasOwnProperty.call(body, 'driver_id')
      ? uuidOf(body.driver_id)
      : row.driver_id,
    document_type: Object.prototype.hasOwnProperty.call(body, 'document_type')
      ? (textOf(body.document_type) ?? row.document_type)
      : row.document_type,
    expiry_date: Object.prototype.hasOwnProperty.call(body, 'expiry_date')
      ? dayOf(body.expiry_date)
      : row.expiry_date,
    bucket_id: textOf(body.bucket_id) ?? row.bucket_id,
    object_name: textOf(body.object_name) ?? row.object_name,
    original_filename: Object.prototype.hasOwnProperty.call(body, 'original_filename')
      ? textOf(body.original_filename)
      : row.original_filename,
    uploaded_by: row.uploaded_by,
    uploaded_at: row.uploaded_at,
    created_by: row.created_by,
    created_at: row.created_at,
  };

  // THE TRIGGER OF THE GUARD - it runs first, on the row that would be written.
  const guard = refusalOfTheComplianceGuard(
    state,
    next.transporter_id,
    next.vehicle_id,
    next.driver_id,
  );

  if (guard !== null) {
    await refuseOfTheGuard(route, guard);

    return;
  }

  // THE TRIGGER OF THE OWNERSHIP - the five fields that may never move.  The
  // trigger compares with IS DISTINCT FROM: a body that repeats the value of
  // the row is not a change and is not refused.  A uuid column compares
  // without the case of its letters - a body that repeats the id in another
  // case is the same id - and a text column compares letter for letter.
  const ownership: {
    column: 'object_name' | 'transporter_id' | 'vehicle_id' | 'driver_id' | 'bucket_id';
    what: 'object' | 'transporter' | 'vehicle' | 'driver' | 'bucket';
    uuid: boolean;
  }[] = [
    { column: 'object_name', what: 'object', uuid: false },
    { column: 'transporter_id', what: 'transporter', uuid: true },
    { column: 'vehicle_id', what: 'vehicle', uuid: true },
    { column: 'driver_id', what: 'driver', uuid: true },
    { column: 'bucket_id', what: 'bucket', uuid: false },
  ];

  for (const { column, what, uuid } of ownership) {
    const before = row[column];
    const after = next[column];

    const moved =
      before === null || after === null
        ? before !== after
        : uuid
          ? before.toLowerCase() !== after.toLowerCase()
          : before !== after;

    if (moved) {
      await refuseOfTheOwnership(route, what);

      return;
    }
  }

  // THE CHECK OF THE PATH - a body that moved the id leaves the path of the row
  // behind, and the database refuses the row that would be written.
  if (next.object_name !== objectPathOf(next.transporter_id, next.id)) {
    await refuseOfTheCheck(route, 'compliance_documents', 'compliance_documents_object_name_check');

    return;
  }

  // THE WRITE IS ACCEPTED - the stored row takes the values NOW.
  Object.assign(row, next);

  await answerWithTheRow(route, 200, prefer, { ...row });
}

// ---------------------------------------------------------------------------
// UI-6 - THE STORAGE OF THE PRIVATE BUCKET onboarding-documents.
//
// WHAT IS VERIFIED AND WHAT IS A CONVENTION
//   VERIFIED on the local Postgres (tms_test, port 54342) from pg_policies:
//     onboarding_objects_insert  CHECK
//       bucket_id = 'onboarding-documents'
//       AND the role is administration or management
//       AND name ~ '^transporters/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}
//                        /compliance/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
//       AND a transporter whose id is the second segment of the path exists
//       AND a compliance_documents row with the same bucket_id, the same
//           object_name and the transporter of the folder exists
//     onboarding_objects_select  USING
//       bucket_id = 'onboarding-documents'
//       AND the role is one of the four office roles
//       AND a compliance_documents row with the same bucket_id and the same
//           object_name exists
//     And the words of PostgreSQL for a refused INSERT into storage.objects:
//       new row violates row-level security policy for table "objects"
//
//   VERIFIED in the installed client (@supabase/storage-js 2.119.2,
//   node_modules/@supabase/storage-js/dist/index.mjs):
//     * prepareUploadFormData sends a FormData with a field "cacheControl" and
//       ONE UNNAMED file part (body.append("", file));
//     * the upload sends the header x-upsert: String(options.upsert) and the
//       default of upsert is false;
//     * the answer of an upload is read from data.Id and data.Key;
//     * a list posts to /object/list/<bucket> with the body
//       {limit, offset, sortBy: {column, order}, prefix} and the defaults
//       limit 100, offset 0, sortBy {column: "name", order: "asc"};
//     * createSignedUrl posts to /object/sign/<bucket>/<path> with the body
//       {expiresIn} and builds the URL from data.signedURL.
//     * the message of an error of Storage is read from body.message, then
//       body.msg, then body.error.
//
//   NOT VERIFIED - there is no access to the build project of Supabase here, so
//   these four are the CONVENTIONS of the Storage API and not something that
//   this file observed on a live project:
//     * the status and the body of a DUPLICATE object - 409 with
//       {"statusCode":"409","error":"Duplicate","message":"The resource already exists"};
//     * the status and the body of an RLS REFUSAL of an upload - 400 with
//       {"statusCode":"400","error":"InvalidRequest","message":"new row violates row-level security policy for table \"objects\""};
//     * the name of an entry of a LIST - the name RELATIVE to the prefix, as
//       the installed client documents it;
//     * the status of an INVALID token - 403 with
//       {"statusCode":"403","error":"InvalidToken","message":"Invalid token"}.
//   A test that asserts one of those four asserts the convention of this fake.
// ---------------------------------------------------------------------------

/**
 * The shape of the path that the INSERT policy of storage.objects demands -
 * taken from the expression of the policy in pg_policies, letter for letter.
 */
const ONBOARDING_PATH_SHAPE =
  /^transporters\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/compliance\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * The part of the file of a multipart body - what the upload carried.
 */
interface MultipartFilePart {
  /** The file name of the part - null when the part carried none. */
  filename: string | null;
  /** The content type of the part - null when the part carried none. */
  contentType: string | null;
  /** The bytes of the part. */
  bytes: Uint8Array;
}

/**
 * The boundary of a multipart body.
 *
 * @param contentType the value of the header content-type
 * @returns the boundary, or null when the body is not a multipart one
 */
function boundaryOf(contentType: string | null): string | null {
  if (!contentType || !contentType.toLowerCase().includes('multipart/form-data')) return null;

  const found = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType);

  if (!found) return null;

  return (found[1] ?? found[2] ?? '').trim() || null;
}

/**
 * The value of a parameter of a header - "filename=\"a.pdf\"" is "a.pdf".
 *
 * @param header  the header of the part
 * @param name    the name of the parameter
 * @returns the value, or null when the header carries none
 */
function parameterOf(header: string, name: string): string | null {
  const found = new RegExp(`${name}="([^"]*)"`, 'i').exec(header);

  return found ? (found[1] ?? null) : null;
}

/**
 * The part of the FILE of a multipart body - the unnamed part that the
 * installed client appends.
 *
 * WHY THE FAKE PARSES THE BODY ITSELF
 *   supabase-js sends a FormData with a field "cacheControl" and ONE part
 *   whose name is the empty string and whose file name is the name of the
 *   File.  The fake has to see the bytes and the content type of that part: a
 *   test proves that the bytes of a signed read are the bytes that the upload
 *   carried, and that the content type of the upload was the type of the file.
 *
 * @param contentType the value of the header content-type of the request
 * @param raw         the body of the request
 * @returns the part of the file, or null when there is none
 */
function filePartOf(contentType: string | null, raw: Uint8Array): MultipartFilePart | null {
  const boundary = boundaryOf(contentType);

  if (boundary === null) return null;

  const buffer = Buffer.from(raw);
  const delimiter = Buffer.from(`--${boundary}`, 'utf8');
  const separator = Buffer.from('\r\n\r\n', 'utf8');

  let index = buffer.indexOf(delimiter);

  while (index !== -1) {
    const start = index + delimiter.length;
    const next = buffer.indexOf(delimiter, start);

    if (next === -1) break;

    let part = buffer.subarray(start, next);

    // The part begins with the CRLF that follows the delimiter and it ends
    // with the CRLF that comes before the next one.
    if (part.length >= 2 && part[0] === 13 && part[1] === 10) part = part.subarray(2);
    if (part.length >= 2 && part[part.length - 2] === 13 && part[part.length - 1] === 10) {
      part = part.subarray(0, part.length - 2);
    }

    const split = part.indexOf(separator);
    const header = (split === -1 ? part : part.subarray(0, split)).toString('utf8');
    const bytes = split === -1 ? Buffer.alloc(0) : part.subarray(split + separator.length);

    const disposition = /content-disposition:[^\r\n]*/i.exec(header)?.[0] ?? '';
    const filename = parameterOf(disposition, 'filename');
    const name = parameterOf(disposition, 'name');

    // The part of the file is the one that carries a file name, or - a Blob
    // that was appended without one - the part whose name is the empty string.
    if (filename !== null || name === '') {
      const type = /content-type:\s*([^\r\n]+)/i.exec(header)?.[1]?.trim() ?? null;

      return { filename, contentType: type, bytes: new Uint8Array(bytes) };
    }

    index = next;
  }

  return null;
}

/**
 * The body of a call of Storage that carries JSON - the list and the sign.
 *
 * @param request the request of the browser
 * @returns the parsed body, or an empty object when there was none
 */
function jsonBodyOf(request: Request): unknown {
  try {
    return JSON.parse(request.postData() ?? '{}') as unknown;
  } catch {
    return {};
  }
}

/**
 * Waits for the delay of a call of Storage.
 *
 * @param milliseconds the delay
 * @returns nothing
 */
async function waitOf(milliseconds: number): Promise<void> {
  if (milliseconds <= 0) return;

  await new Promise<void>((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

/**
 * The id of an object of the fake - the last segment of its path.
 *
 * THE ID IS THE ID OF THE DOCUMENT
 *   Storage mints its own id for an object and an overwrite keeps it.  The
 *   fake derives the id from the name of the object, so that the id of the
 *   answer of an upload, the id of an entry of a list and the id of a signed
 *   read are ONE id for one path - and so that an overwrite keeps it too.
 *
 * @param name the name of the object
 * @returns the id
 */
function objectIdOf(name: string): string {
  const last = name.split('/').pop() ?? '';

  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(last)
    ? last.toLowerCase()
    : 's0000000-0000-4000-8000-000000000000';
}

/**
 * The compliance row that the SELECT policy of storage.objects asks for - the
 * row whose bucket and whose path are the bucket and the path of the object.
 *
 * @param state  the state of the fake
 * @param bucket the bucket of the object
 * @param name   the name of the object
 * @returns the row, or null when there is none
 */
function complianceRowOfTheObject(
  state: MockState,
  bucket: string,
  name: string,
): MockComplianceDocument | null {
  return (
    state.complianceDocuments.find(
      (row) => row.bucket_id === bucket && row.object_name === name,
    ) ?? null
  );
}

/**
 * The refusal of the RLS of storage.objects - the words of PostgreSQL inside
 * the shape of an error of the Storage API.
 *
 * THE STATUS AND THE SHAPE ARE A CONVENTION
 *   The words come from the database (an INSERT into storage.objects of an
 *   operations user on tms_test answers
 *   "new row violates row-level security policy for table \"objects\""), the
 *   status and the wrapper are the convention of the Storage API and were not
 *   verified against the build project.
 *
 * @param route the way of the browser
 */
async function refuseOfTheStorageRls(route: Route): Promise<void> {
  await json(route, 400, {
    statusCode: '400',
    error: 'InvalidRequest',
    message: 'new row violates row-level security policy for table "objects"',
  });
}

/**
 * The refusal of a bucket that the fake does not hold.
 *
 * @param route the way of the browser
 */
async function refuseOfTheUnknownBucket(route: Route): Promise<void> {
  await json(route, 404, {
    statusCode: '404',
    error: 'Not Found',
    message: 'Bucket not found',
  });
}

/**
 * The refusal of an object that is not there - or that the reader may not see.
 *
 * @param route the way of the browser
 */
async function refuseOfTheUnknownObject(route: Route): Promise<void> {
  await json(route, 404, {
    statusCode: '404',
    error: 'Not Found',
    message: 'Object not found',
  });
}

/**
 * The UPLOAD of an object of the bucket onboarding-documents.
 *
 * THE ORDER OF THE ANSWERS
 *   the gate of the test, the delay of the test, the failure of the test, the
 *   bucket, the RLS of the INSERT policy (the role, the shape of the path, the
 *   transporter of the folder and the row of the document), the duplicate, and
 *   then the write.
 *
 * THE DUPLICATE IS NEVER AN OVERWRITE BY ACCIDENT
 *   A path that is already there is refused with 409 "Duplicate" unless the
 *   header x-upsert is exactly "true".  An upload that carries x-upsert: true
 *   and replaces an object sets overwrote on the entry of the log: a test
 *   proves that NO call of the whole run ever overwrote an object.
 *
 * @param route      the way of the browser
 * @param state      the state of the fake
 * @param bucket     the bucket of the call
 * @param objectPath the path of the object inside the bucket
 * @param sub        the id of the user whose session wrote
 */
async function answerStorageUpload(
  route: Route,
  state: MockState,
  bucket: string,
  objectPath: string,
  sub: string | null,
): Promise<void> {
  const request = route.request();
  const file = filePartOf(
    request.headers()['content-type'] ?? null,
    request.postDataBuffer() ?? new Uint8Array(0),
  );
  const upsert = request.headers()['x-upsert'] ?? null;

  // THE LOG - the entry is opened before the gate and before the delay, so the
  // number of the call is the order of its arrival.
  const call = recordCall(state, route, {
    kind: 'storage',
    method: request.method(),
    target: 'upload',
    path: `${bucket}/${objectPath}`,
    body: null,
    contentType: file?.contentType ?? null,
    upsert,
    bytes: file ? file.bytes.length : null,
    filename: file?.filename ?? null,
    overwrote: false,
  });

  if (state.holdStorageUpload) await state.holdStorageUpload;

  await waitOf(state.storageDelays.upload);

  if (state.storageFailures.upload !== null) {
    await json(route, state.storageFailures.upload.status, state.storageFailures.upload.body);

    return;
  }

  if (bucket !== ONBOARDING_BUCKET) {
    await refuseOfTheUnknownBucket(route);

    return;
  }

  // THE RLS OF THE INSERT - the role, the shape of the path, the transporter
  // of the folder and the row of the document.  All four are one policy, so
  // all four are one refusal.
  const role = roleOfCaller(state, sub);
  const folder = objectPath.split('/')[1] ?? '';
  const transporter = state.transporters.find((candidate) => sameId(candidate.id, folder));
  const document = complianceRowOfTheObject(state, bucket, objectPath);

  if (
    !WRITE_ROLES_OF_UI6.includes(role) ||
    !ONBOARDING_PATH_SHAPE.test(objectPath) ||
    !transporter ||
    !document ||
    !sameId(document.transporter_id, folder)
  ) {
    await refuseOfTheStorageRls(route);

    return;
  }

  const existing = state.storageObjects.find(
    (object) => object.bucket === bucket && object.name === objectPath,
  );

  // THE PATH IS ALREADY THERE - a second upload to it is a duplicate, unless
  // the caller asked for an upsert.
  if (existing && upsert !== 'true') {
    await json(route, 409, {
      statusCode: '409',
      error: 'Duplicate',
      message: 'The resource already exists',
    });

    return;
  }

  if (existing) {
    existing.bytes = file?.bytes ?? new Uint8Array(0);
    existing.size = existing.bytes.length;
    existing.contentType = file?.contentType ?? null;
    existing.uploadedBy = sub;
    call.overwrote = true;
  } else {
    state.storageObjects = [
      ...state.storageObjects,
      {
        bucket,
        name: objectPath,
        contentType: file?.contentType ?? null,
        bytes: file?.bytes ?? new Uint8Array(0),
        size: file?.bytes.length ?? 0,
        createdAt: new Date().toISOString(),
        uploadedBy: sub,
      },
    ];
  }

  await json(route, 200, { Id: objectIdOf(objectPath), Key: `${bucket}/${objectPath}` });
}

/**
 * The LIST of the objects of a prefix of the bucket.
 *
 * THE NAME OF AN ENTRY IS RELATIVE TO THE PREFIX
 *   A list of the prefix "transporters/<id>/compliance" answers the entries
 *   with the name of the object RELATIVE to that prefix - the id of the
 *   document - which is the shape that the installed client documents.  It is
 *   a convention: it was not verified against the build project.
 *
 * THE LIST IS BOUND TO THE ROWS, LIKE THE SELECT POLICY
 *   An object whose compliance_documents row is not there is not in the list:
 *   the SELECT policy of storage.objects demands the row.  A reader that is not
 *   one of the four office roles gets an EMPTY list - the policy excludes every
 *   row and the answer of a list is never a refusal.
 *
 * @param route  the way of the browser
 * @param state  the state of the fake
 * @param bucket the bucket of the call
 * @param sub    the id of the user whose session reads
 */
async function answerStorageList(
  route: Route,
  state: MockState,
  bucket: string,
  sub: string | null,
): Promise<void> {
  const request = route.request();
  const body = jsonBodyOf(request) as {
    limit?: unknown;
    offset?: unknown;
    sortBy?: { column?: unknown; order?: unknown };
    prefix?: unknown;
  };
  const prefix = typeof body.prefix === 'string' ? body.prefix : '';

  recordCall(state, route, {
    kind: 'storage',
    method: request.method(),
    target: 'list',
    path: `${bucket}/${prefix}`,
    body,
    contentType: null,
    upsert: null,
    bytes: null,
    filename: null,
    overwrote: false,
  });

  if (state.holdStorageList) await state.holdStorageList;

  await waitOf(state.storageDelays.list);

  if (state.storageFailures.list !== null) {
    await json(route, state.storageFailures.list.status, state.storageFailures.list.body);

    return;
  }

  if (bucket !== ONBOARDING_BUCKET) {
    await refuseOfTheUnknownBucket(route);

    return;
  }

  const role = roleOfCaller(state, sub);

  if (!READ_ROLES_OF_UI6.includes(role)) {
    await json(route, 200, []);

    return;
  }

  const limit = typeof body.limit === 'number' && Number.isFinite(body.limit) ? body.limit : 100;
  const offset = typeof body.offset === 'number' && Number.isFinite(body.offset) ? body.offset : 0;
  const column = typeof body.sortBy?.column === 'string' ? body.sortBy.column : 'name';
  const descending = body.sortBy?.order === 'desc';

  const inPrefix = state.storageObjects.filter(
    (object) =>
      object.bucket === bucket &&
      (prefix === '' || object.name.startsWith(`${prefix}/`) || object.name === prefix) &&
      complianceRowOfTheObject(state, bucket, object.name) !== null,
  );

  const sorted = inPrefix.slice().sort((left, right) => {
    const first =
      column === 'created_at' || column === 'updated_at'
        ? left.createdAt
        : column === 'size'
          ? String(left.size)
          : left.name;
    const second =
      column === 'created_at' || column === 'updated_at'
        ? right.createdAt
        : column === 'size'
          ? String(right.size)
          : right.name;

    const result = first.localeCompare(second);

    return descending ? -result : result;
  });

  const page = sorted.slice(offset, offset + limit);

  await json(
    route,
    200,
    page.map((object) => ({
      name: prefix === '' ? object.name : object.name.slice(prefix.length + 1),
      id: objectIdOf(object.name),
      created_at: object.createdAt,
      // The fake keeps ONE moment for an object: the moment of its upload.  An
      // overwrite changes the bytes and not this moment, so updated_at is the
      // same value - the proof of an overwrite is overwrote on the call.
      updated_at: object.createdAt,
      last_accessed_at: object.createdAt,
      metadata: {
        eTag: `e2e-etag-${object.size.toString(16)}`,
        size: object.size,
        mimetype: object.contentType,
        // The default of the installed client (DEFAULT_FILE_OPTIONS).
        cacheControl: '3600',
      },
    })),
  );
}

/**
 * The SIGN of an object - the POST that mints a signed URL.
 *
 * THE OBJECT HAS TO BE VISIBLE TO THE READER
 *   The SELECT policy of storage.objects hides an object from a reader that is
 *   not one of the four office roles, and it hides an object whose
 *   compliance_documents row is not there.  An object that is hidden is not
 *   found, so the answer is 404 "Object not found" and never a refusal.
 *
 * @param route      the way of the browser
 * @param state      the state of the fake
 * @param bucket     the bucket of the call
 * @param objectPath the path of the object inside the bucket
 * @param sub        the id of the user whose session reads
 */
async function answerStorageSign(
  route: Route,
  state: MockState,
  bucket: string,
  objectPath: string,
  sub: string | null,
): Promise<void> {
  const request = route.request();
  const body = jsonBodyOf(request) as { expiresIn?: unknown };

  recordCall(state, route, {
    kind: 'storage',
    method: request.method(),
    target: 'sign',
    path: `${bucket}/${objectPath}`,
    body,
    contentType: null,
    upsert: null,
    bytes: null,
    filename: null,
    overwrote: false,
  });

  if (state.holdStorageSign) await state.holdStorageSign;

  await waitOf(state.storageDelays.sign);

  if (state.storageFailures.sign !== null) {
    await json(route, state.storageFailures.sign.status, state.storageFailures.sign.body);

    return;
  }

  if (bucket !== ONBOARDING_BUCKET) {
    await refuseOfTheUnknownBucket(route);

    return;
  }

  const role = roleOfCaller(state, sub);
  const object = state.storageObjects.find(
    (candidate) => candidate.bucket === bucket && candidate.name === objectPath,
  );
  const visible =
    READ_ROLES_OF_UI6.includes(role) &&
    object !== undefined &&
    complianceRowOfTheObject(state, bucket, objectPath) !== null;

  if (!visible) {
    await refuseOfTheUnknownObject(route);

    return;
  }

  // expiresIn IS REQUIRED - the lifetime of the URL is the caller's decision
  // (60 seconds for UI-6).  The status and the words of this refusal are a
  // convention of the Storage API that was not verified against the project.
  const expiresIn = body.expiresIn;

  if (typeof expiresIn !== 'number' || !Number.isFinite(expiresIn) || expiresIn <= 0) {
    await json(route, 400, {
      statusCode: '400',
      error: 'InvalidRequest',
      message: 'expiresIn is required',
    });

    return;
  }

  const exp = Math.floor(Date.now() / 1000) + Math.floor(expiresIn);
  const token = `fake-signed-token-${String(state.signedTokens.length + 1).padStart(4, '0')}`;

  state.signedTokens = [...state.signedTokens, { token, path: `${bucket}/${objectPath}`, expiresAt: exp }];

  await json(route, 200, {
    signedURL: `/object/sign/${bucket}/${objectPath}?token=${token}&exp=${exp}`,
  });
}

/**
 * The GET of a signed URL - the bytes of the object.
 *
 * THE TOKEN IS THE ONLY PROOF
 *   The signed URL carries a token and the moment of its end.  A token that
 *   the fake never minted, a token of ANOTHER path and a token whose moment has
 *   passed are all refused with 403 "Invalid token" - a convention of the
 *   Storage API that was not verified against the build project.
 *
 * @param route      the way of the browser
 * @param state      the state of the fake
 * @param bucket     the bucket of the call
 * @param objectPath the path of the object inside the bucket
 */
async function answerStorageGet(
  route: Route,
  state: MockState,
  bucket: string,
  objectPath: string,
): Promise<void> {
  const request = route.request();
  const url = new URL(request.url());
  const token = url.searchParams.get('token');

  recordCall(state, route, {
    kind: 'storage',
    method: request.method(),
    target: 'get',
    path: `${bucket}/${objectPath}`,
    body: null,
    contentType: null,
    upsert: null,
    bytes: null,
    filename: null,
    overwrote: false,
  });

  const signed = state.signedTokens.find(
    (candidate) =>
      candidate.token === token && candidate.path === `${bucket}/${objectPath}`,
  );
  const now = Math.floor(Date.now() / 1000);

  if (!signed || signed.expiresAt <= now) {
    await json(route, 403, {
      statusCode: '403',
      error: 'InvalidToken',
      message: 'Invalid token',
    });

    return;
  }

  const object = state.storageObjects.find(
    (candidate) => candidate.bucket === bucket && candidate.name === objectPath,
  );

  if (!object) {
    await refuseOfTheUnknownObject(route);

    return;
  }

  // THE BYTES THAT WERE STORED - and the content type that came with them.
  const record = statusRecorders.get(route);

  if (record) record(200);

  await route.fulfill({
    status: 200,
    contentType: object.contentType ?? 'application/octet-stream',
    headers: { 'access-control-allow-origin': '*' },
    body: Buffer.from(object.bytes),
  });
}

/**
 * Answers the calls of Storage - the bucket of the compliance documents.
 *
 * THE FOUR CALLS
 *   POST /storage/v1/object/onboarding-documents/<path>          the upload
 *   POST /storage/v1/object/list/onboarding-documents            the list
 *   POST /storage/v1/object/sign/onboarding-documents/<path>     the sign
 *   GET  /storage/v1/object/sign/onboarding-documents/<path>     the bytes
 *
 * @param route the way of the browser
 * @param state the state of the fake
 */
async function answerStorage(route: Route, state: MockState): Promise<void> {
  const request = route.request();
  const url = new URL(request.url());
  const method = request.method();
  const sub = subOf(request.headers()['authorization'] ?? null);

  let rest = '';

  try {
    rest = decodeURIComponent(url.pathname.slice('/storage/v1/object/'.length));
  } catch {
    rest = url.pathname.slice('/storage/v1/object/'.length);
  }

  if (rest.startsWith('list/')) {
    await answerStorageList(route, state, rest.slice('list/'.length), sub);

    return;
  }

  if (rest.startsWith('sign/')) {
    const rest2 = rest.slice('sign/'.length);
    const slash = rest2.indexOf('/');
    const bucket = slash === -1 ? rest2 : rest2.slice(0, slash);
    const objectPath = slash === -1 ? '' : rest2.slice(slash + 1);

    if (method === 'GET') {
      await answerStorageGet(route, state, bucket, objectPath);

      return;
    }

    await answerStorageSign(route, state, bucket, objectPath, sub);

    return;
  }

  const slash = rest.indexOf('/');
  const bucket = slash === -1 ? rest : rest.slice(0, slash);
  const objectPath = slash === -1 ? '' : rest.slice(slash + 1);

  await answerStorageUpload(route, state, bucket, objectPath, sub);
}

// ---------------------------------------------------------------------------
// UI-6 - THE ONE LOG OF REST AND OF STORAGE.
// ---------------------------------------------------------------------------

/**
 * Every call that the fake answered - REST and Storage, in the order of their
 * arrival.
 *
 * @param state the state of the fake
 * @returns the calls
 */
export function callsOf(state: MockState): MockCall[] {
  return state.calls;
}

/**
 * The calls of Storage alone.
 *
 * @param state the state of the fake
 * @returns the calls of Storage
 */
export function storageCallsOf(state: MockState): MockCall[] {
  return state.calls.filter((call) => call.kind === 'storage');
}

/**
 * The calls of REST alone - of one table, or of every table.
 *
 * @param state the state of the fake
 * @param table the table - every table when it is left out
 * @returns the calls of REST
 */
export function restCallsOf(state: MockState, table?: string): MockCall[] {
  return state.calls.filter(
    (call) => call.kind === 'rest' && (table === undefined || call.target === table),
  );
}

/**
 * The uploads - the calls that carried a file.
 *
 * @param state the state of the fake
 * @returns the uploads
 */
export function storageUploadCallsOf(state: MockState): MockCall[] {
  return state.calls.filter((call) => call.kind === 'storage' && call.target === 'upload');
}

/**
 * The lists - the calls that asked for the objects of a prefix.
 *
 * @param state the state of the fake
 * @returns the lists
 */
export function storageListCallsOf(state: MockState): MockCall[] {
  return state.calls.filter((call) => call.kind === 'storage' && call.target === 'list');
}

/**
 * The signs - the calls that minted a signed URL.  The GET of a signed URL is
 * target 'get' and is not one of them.
 *
 * @param state the state of the fake
 * @returns the signs
 */
export function storageSignCallsOf(state: MockState): MockCall[] {
  return state.calls.filter((call) => call.kind === 'storage' && call.target === 'sign');
}

/**
 * The GETs of a signed URL - the calls that asked for the BYTES of an object
 * with a signed address.
 *
 * THE TOKEN IS THE ONLY PROOF
 *   A signed URL is a bearer address: the GET of it carries the token of the
 *   link and nothing else, and no session of any reader is asked for.  A test
 *   that proves that NO such GET went out proves that the file of the
 *   document did not go out to anybody.
 *
 * @param state the state of the fake
 * @returns the GETs of the signed URLs
 */
export function storageGetCallsOf(state: MockState): MockCall[] {
  return state.calls.filter((call) => call.kind === 'storage' && call.target === 'get');
}

/**
 * The order of the calls - one word per call, in the order of their arrival.
 *
 * WHY A LIST OF WORDS
 *   A test proves that the row was written before the object was uploaded with
 *   one comparison of two words: "POST rest compliance_documents" comes before
 *   "POST storage upload onboarding-documents/transporters/<t>/compliance/<id>".
 *   The token of a signed URL is never in this list - the path is.
 *
 * @param state the state of the fake
 * @returns the words of the calls
 */
export function orderOf(state: MockState): string[] {
  return state.calls.map((call) =>
    call.kind === 'rest'
      ? `${call.method} rest ${call.target}`
      : `${call.method} storage ${call.target} ${call.path}`,
  );
}

// ---------------------------------------------------------------------------
// UI-7 - THE APPROVAL REQUESTS OF THE FAKE.
// ---------------------------------------------------------------------------

/**
 * The roles that read the requests of a transporter - the four office roles.
 */
export const READ_ROLES_OF_UI7 = ['finance', 'administration', 'operations', 'management'];

/**
 * The roles that may PREPARE a request - the four office roles.
 */
export const CREATE_ROLES_OF_UI7 = ['finance', 'administration', 'operations', 'management'];

/**
 * The two operations of UI-7 - the app knows no other one.
 */
export const OPERATIONS_OF_UI7 = ['transporter_approval', 'payment_schedule_confirmation'] as const;

/**
 * The refusals of D17 - the words of the server, shown UNCHANGED.
 *
 * THEY ARE THE WORDS OF THE DATABASE
 *   Every one of them is the message of a trigger or of a guard of the
 *   migrations:
 *     private.approval_requests_guard()  - the requests
 *     private.transporters_guard()        - the final steps
 *   The interface shows them exactly as they arrive - it never rewrites them
 *   and never replaces them with a sentence of its own.
 */
export const REFUSALS_OF_UI7 = {
  selfDecision: 'approval refused: the requester may not decide their own request',
  wrongRoleTransporter: 'approval refused: only management may decide a transporter_approval request',
  wrongRoleSchedule:
    'approval refused: only finance or management may decide a payment_schedule_confirmation request',
  wrongRoleApprove: 'approval refused: only management may approve a transporter',
  wrongRoleConfirm: 'approval refused: only finance or management may confirm a payment schedule',
  noApprovedTransporter:
    'approval refused: there is no approved transporter_approval request for this transporter that was decided by another user',
  noApprovedSchedule:
    'approval refused: there is no approved payment_schedule_confirmation request for this transporter that was decided by another user',
  financeOnlySchedule: 'approval refused: finance may only confirm the payment schedule of a transporter',
  consumedStatus: 'approval refused: a consumed approval request may not change its status',
  directConsumption:
    'approval refused: the consumption of an approval request belongs to the final step',
  decisionFields: 'approval refused: the decision fields belong to the decision branch',
  fixedRequest:
    'approval refused: the requester, the target and the operation of an approval request may not be changed',
  approverBranch: 'approval refused: the approver belongs to the approval branch',
  confirmerBranch: 'approval refused: the confirmer belongs to the confirmation branch',
} as const;

/**
 * The order of the requests that may carry the final step.
 *
 * WHY THIS ORDER
 *   The final step consumes ONE request - the oldest approved one that the
 *   caller decided.  The order is decided_at ASC and a null decided_at LAST,
 *   and then id ASC so that two rows of one moment never move.
 *
 * @param row  the row of a request
 * @returns the number of the comparison
 */
function orderNumberOfTheApproval(row: MockApprovalRequest): number {
  return row.decided_at === null ? 1 : 0;
}

/**
 * The request that may carry the final step of the caller - the approved and
 * unconsumed request of that target that the caller decided and that the
 * caller did not prepare.
 *
 * @param state     the state of the fake
 * @param userId    the id of the caller
 * @param operation the operation of the request
 * @param targetId  the id of the transporter
 * @returns the request, or null when there is none
 */
export function eligibleApprovalRequest(
  state: MockState,
  userId: string,
  operation: MockApprovalRequest['operation'],
  targetId: string,
): MockApprovalRequest | null {
  const rows = state.approvalRequests
    .filter(
      (row) =>
        row.operation === operation &&
        sameId(row.target_id, targetId) &&
        row.status === 'approved' &&
        row.consumed_at === null &&
        row.decided_by !== null &&
        sameId(row.decided_by, userId) &&
        !sameId(row.requested_by, userId),
    )
    .sort((left, right) => {
      const byDecision = orderNumberOfTheApproval(left) - orderNumberOfTheApproval(right);

      if (byDecision !== 0) return byDecision;

      if (left.decided_at !== null && right.decided_at !== null && left.decided_at !== right.decided_at) {
        return left.decided_at < right.decided_at ? -1 : 1;
      }

      return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
    });

  return rows[0] ?? null;
}

/**
 * The READ of the requests of a transporter.
 *
 * THE RLS
 *   The four office roles read the requests of a transporter.  A role that
 *   gets no interface reads NOTHING at all.
 *
 * @param route the route of Playwright
 * @param state the state of the fake
 * @param url   the address of the call
 * @param id    the id of the address, when it carries one
 * @param sub   the id of the caller
 * @returns nothing - the answer is on the wire
 */
async function readApprovalRequests(
  route: Route,
  state: MockState,
  url: URL,
  id: string | null,
  sub: string | null,
): Promise<void> {
  // THE ANSWER MAY BE LATE - a test holds it and lets the reader go away.
  if (state.holdApprovalRequests) {
    state.heldReads += 1;
    await state.holdApprovalRequests;
  }

  state.approvalReads += 1;

  const role = roleOfCaller(state, sub);

  if (!READ_ROLES_OF_UI7.includes(role)) {
    await json(route, 200, []);

    return;
  }

  const target = idOf(url.searchParams.get('target_id'));
  const status = url.searchParams.get('status');
  const consumed = url.searchParams.get('consumed_at');

  const rows = state.approvalRequests.filter((row) => {
    if (id && !sameId(row.id, id)) return false;
    if (target && !sameId(row.target_id, target)) return false;
    if (status === 'eq.pending' && row.status !== 'pending') return false;
    if (status === 'eq.approved' && row.status !== 'approved') return false;
    if (consumed === 'is.null' && row.consumed_at !== null) return false;

    return true;
  });

  const order = url.searchParams.get('order') ?? 'id.asc';

  await json(route, 200, orderedBy(rows, order, valueOfTheApproval));
}

/**
 * The value of a request - the column that the order of the query uses.
 *
 * @param row    the row of a request
 * @param column the name of the column
 * @returns the value
 */
function valueOfTheApproval(row: MockApprovalRequest, column: string): string | null {
  if (column === 'id') return row.id;
  if (column === 'operation') return row.operation;
  if (column === 'status') return row.status;
  if (column === 'target_id') return row.target_id;
  if (column === 'requested_by') return row.requested_by;
  if (column === 'decided_by') return row.decided_by;
  if (column === 'decided_at') return row.decided_at;
  if (column === 'consumed_by') return row.consumed_by;
  if (column === 'consumed_at') return row.consumed_at;

  return null;
}

/**
 * A new id for a row that the browser did not name.
 *
 * @returns the id
 */
function randomUuid(): string {
  return '00000000-0000-4000-8000-00000000' + Math.floor(Math.random() * 1e10).toString().padStart(10, '0');
}

/**
 * The INSERT of a request - the preparation of an approval request.
 *
 * THE SERVER OWNS THE STAMPS
 *   requested_by is the "sub" of the session and the row is born 'pending'.
 *   What the client sent for requested_by, status, decided_by, decided_at,
 *   consumed_by and consumed_at is THROWN AWAY: the trigger of the database
 *   owns them.
 *
 * @param route the route of Playwright
 * @param state the state of the fake
 * @param body  the body that the browser sent
 * @param sub   the id of the caller
 * @returns nothing - the answer is on the wire
 */
async function insertApproval(
  route: Route,
  state: MockState,
  body: unknown,
  sub: string | null,
): Promise<void> {
  const payload = (body ?? {}) as Record<string, unknown>;
  const role = roleOfCaller(state, sub);

  // THE SWITCH OF THE TEST - the write changed NO row: the server answers
  // 200 with an empty list and the interface may not call that a success.
  if (state.approvalChangesNoRow) {
    await json(route, 200, []);

    return;
  }

  // THE RLS OF THE INSERT - the four office roles may prepare a request.
  if (!CREATE_ROLES_OF_UI7.includes(role)) {
    await json(route, 409, {
      code: 'P0001',
      message:
        'new row violates row-level security policy for table "approval_requests"',
      details: null,
      hint: null,
    });

    return;
  }

  // THE CHECK OF THE OPERATION - the app knows two operations only.
  const operation = payload.operation;

  if (
    typeof operation !== 'string' ||
    !(OPERATIONS_OF_UI7 as readonly string[]).includes(operation)
  ) {
    await json(route, 409, {
      code: 'P0001',
      message: `new row for relation "approval_requests" violates check constraint "approval_requests_operation_check"`,
      details: null,
      hint: null,
    });

    return;
  }

  const target = payload.target_id;

  if (typeof target !== 'string' || target.length === 0) {
    await json(route, 409, {
      code: 'P0001',
      message: `new row for relation "approval_requests" violates not-null constraint "approval_requests_target_id_check"`,
      details: null,
      hint: null,
    });

    return;
  }

  // THE NOTE - the text as it was typed, and null when it is blank.
  const rawNote = payload.note;
  const note =
    typeof rawNote === 'string' && rawNote.trim().length > 0 ? rawNote : null;

  const row: MockApprovalRequest = {
    id: typeof payload.id === 'string' && payload.id.length > 0 ? payload.id : randomUuid(),
    operation: operation as MockApprovalRequest['operation'],
    target_id: target,
    requested_by: sub ?? '',
    status: 'pending',
    note,
    decided_by: null,
    decided_at: null,
    consumed_by: null,
    consumed_at: null,
  };

  state.approvalRequests.push(row);

  await json(route, 201, [row]);
}

/**
 * The PATCH of a request - the DECISION of a decider.
 *
 * THE SERVER OWNS THE STAMPS
 *   decided_by is the "sub" of the session and decided_at is the moment of the
 *   write.  What the client sent for them is thrown away.
 *
 * THE PENDING ONLY
 *   A request may be decided ONCE and only while it is pending: a decision of
 *   a row that is not pending matches no row and the answer is 200 with an
 *   empty list.
 *
 * @param route the route of Playwright
 * @param state the state of the fake
 * @param id    the id of the request of the address
 * @param body  the body that the browser sent
 * @param sub   the id of the caller
 * @returns nothing - the answer is on the wire
 */
async function patchApproval(
  route: Route,
  state: MockState,
  id: string | null,
  body: unknown,
  sub: string | null,
): Promise<void> {
  const payload = (body ?? {}) as Record<string, unknown>;
  const role = roleOfCaller(state, sub);

  // THE SWITCH OF THE TEST - the write changed NO row: the server answers
  // 200 with an empty list and the interface may not call that a success.
  if (state.approvalChangesNoRow) {
    await json(route, 200, []);

    return;
  }

  const row = state.approvalRequests.find((candidate) => sameId(candidate.id, id));

  if (!row) {
    await json(route, 200, []);

    return;
  }

  // THE CONSUMPTION BELONGS TO THE FINAL STEP - a client that names the
  // consumption of a request is refused.
  if ('consumed_by' in payload || 'consumed_at' in payload) {
    await json(route, 409, {
      code: 'P0001',
      message: REFUSALS_OF_UI7.directConsumption,
      details: null,
      hint: null,
    });

    return;
  }

  // THE DECISION FIELDS BELONG TO THE DECISION BRANCH - the client may not
  // write them.
  if ('decided_by' in payload || 'decided_at' in payload) {
    await json(route, 409, {
      code: 'P0001',
      message: REFUSALS_OF_UI7.decisionFields,
      details: null,
      hint: null,
    });

    return;
  }

  // THE REQUESTER, THE TARGET AND THE OPERATION ARE FIXED when the request is
  // raised.
  if ('requested_by' in payload || 'target_id' in payload || 'operation' in payload) {
    await json(route, 409, {
      code: 'P0001',
      message: REFUSALS_OF_UI7.fixedRequest,
      details: null,
      hint: null,
    });

    return;
  }

  const status = payload.status;

  // A CONSUMED REQUEST IS HISTORY - it may not change its status any more.
  if (row.consumed_at !== null && status !== undefined && status !== row.status) {
    await json(route, 409, {
      code: 'P0001',
      message: REFUSALS_OF_UI7.consumedStatus,
      details: null,
      hint: null,
    });

    return;
  }

  // THE PENDING ONLY - a decision of a decided request matches no row and the
  // answer is 200 with an empty list.
  if (row.status !== 'pending') {
    await json(route, 200, []);

    return;
  }

  if (status !== 'approved' && status !== 'rejected') {
    await json(route, 409, {
      code: 'P0001',
      message: `new row for relation "approval_requests" violates check constraint "approval_requests_status_check"`,
      details: null,
      hint: null,
    });

    return;
  }

  // THE ROLE OF THE DECISION - the words of the trigger of the database.
  if (row.operation === 'transporter_approval' && role !== 'management') {
    await json(route, 409, {
      code: 'P0001',
      message: REFUSALS_OF_UI7.wrongRoleTransporter,
      details: null,
      hint: null,
    });

    return;
  }

  if (row.operation === 'payment_schedule_confirmation' && role !== 'finance' && role !== 'management') {
    await json(route, 409, {
      code: 'P0001',
      message: REFUSALS_OF_UI7.wrongRoleSchedule,
      details: null,
      hint: null,
    });

    return;
  }

  // THE REQUESTER MAY NEVER DECIDE THEIR OWN REQUEST.
  if (sameId(row.requested_by, sub)) {
    await json(route, 409, {
      code: 'P0001',
      message: REFUSALS_OF_UI7.selfDecision,
      details: null,
      hint: null,
    });

    return;
  }

  row.status = status;
  row.decided_by = sub ?? null;
  row.decided_at = new Date().toISOString();

  await json(route, 200, [row]);
}

/**
 * The FINAL STEP of a transporter approval - the write of the status.
 *
 * IT NEEDS AN APPROVED REQUEST
 *   The management user writes 'approved' only when an approved and
 *   unconsumed transporter_approval request of that transporter was decided by
 *   ANOTHER user.  The write CONSUMES that request: it may never be used
 *   again.
 *
 * @param state    the state of the fake
 * @param row      the transporter
 * @param payload  the body of the write
 * @param sub      the id of the caller
 * @param role     the role of the caller
 * @returns null when the write is allowed, the words of the refusal otherwise
 */
function refusalOfTheFinalTransporterStep(
  state: MockState,
  row: MockTransporter,
  payload: Record<string, unknown>,
  sub: string | null,
  role: string,
): string | null {
  if (role !== 'management') return REFUSALS_OF_UI7.wrongRoleApprove;

  const request = eligibleApprovalRequest(
    state,
    sub ?? '',
    'transporter_approval',
    row.id,
  );

  if (!request) return REFUSALS_OF_UI7.noApprovedTransporter;

  if (payload.approved_by !== undefined || payload.approved_at !== undefined) {
    return REFUSALS_OF_UI7.approverBranch;
  }

  return null;
}

/**
 * The FINAL STEP of a schedule confirmation - the write of the confirmer.
 *
 * @param state   the state of the fake
 * @param row     the transporter
 * @param payload the body of the write
 * @param sub     the id of the caller
 * @param role    the role of the caller
 * @returns null when the write is allowed, the words of the refusal otherwise
 */
function refusalOfTheFinalScheduleStep(
  state: MockState,
  row: MockTransporter,
  payload: Record<string, unknown>,
  sub: string | null,
  role: string,
): string | null {
  if (role !== 'finance' && role !== 'management') return REFUSALS_OF_UI7.wrongRoleConfirm;

  if ('payment_schedule_confirmed_at' in payload) {
    return REFUSALS_OF_UI7.confirmerBranch;
  }

  const request = eligibleApprovalRequest(
    state,
    sub ?? '',
    'payment_schedule_confirmation',
    row.id,
  );

  if (!request) return REFUSALS_OF_UI7.noApprovedSchedule;

  return null;
}
