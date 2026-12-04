// ---------------------------------------------------------------------------
// src/api.ts - the questions that the interface asks the database.
//
// Every question asks for the columns that the screen shows and for nothing
// else.  The role of the user is NEVER read from Auth: it comes from the one
// row of public.app_users that belongs to the caller.
//
// The database is the guard of the data (RLS): the interface only asks.
//
// THE WRITES OF UI-2A
//   Every write answers the same way: { ok, message, row }.  The message is
//   the refusal of the server UNCHANGED (error.message) or exactly "No
//   change was saved." when the write changed no row.  A write goes out ONCE
//   and it is never retried.
//
//   The bodies carry the fields of the CLIENT and nothing else: no id, no
//   loadcon, no status (except the activation, which sends ONLY the status),
//   no created_by and no created_at.
//
// THE MONEY
//   The value of a load travels as the STRING that was typed.  It is never a
//   number of JavaScript and no arithmetic is ever done on it - the rounding
//   of an amount is the work of the database.  A value that is not a plain
//   decimal ('1e3') is NOT a value and NOT a blank: the form of the create
//   refuses it in front of the reader and NOTHING is written - the rule is in
//   src/decimal.ts.
//
//   The value may be given LATER: the form of the edit of a DRAFT carries the
//   field of the value and the body of that edit carries the value ONLY when
//   the reader changed it, so the edit of another field may never revert a
//   newer value.  A write that carries the value matches the DRAFT rows
//   only - the value of a load that is not a draft any more may not change.
// ---------------------------------------------------------------------------

import { supabase } from './supabase';
import { messageFor, type ServerError } from './errors';
import { CONTACT_COLUMNS, CUSTOMER_COLUMNS, POD_ITEM_COLUMNS } from './customers';
import { DRIVER_COLUMNS, TRANSPORTER_COLUMNS, TRUCK_COLUMNS } from './transporters';
import { isPlainUnsignedDecimal, isPositiveUnsignedDecimal, parseLoadValue } from './decimal';
import type { Profile } from './roles';
import { COMPLIANCE_BUCKET, COMPLIANCE_COLUMNS, UPLOAD_PATH_REFUSAL } from './compliance';
import { APPROVAL_COLUMNS, type ApprovalRow } from './approvals';

/** The columns of a row - the shape of the answer of the database. */
export type Row = Record<string, unknown>;

/** A row of the list of the loads. */
export interface LoadRow {
  id: string;
  loadcon: string | null;
  kind: string | null;
  status: string | null;
  notes: string | null;
  /**
   * The value of the load - as TEXT.
   *
   * The column is read as `load_value_zar::text` so that the EXACT decimal
   * of the database arrives: the amount is rounded by the database (the
   * function private.round_zar) and the browser never touches the digits of
   * an amount.
   */
  load_value_zar: string | null;
  /**
   * The seven fields of BE-1.  The list of the loads does not ask for them,
   * so they are only there when the DETAIL of the load was read.
   */
  customer_reference?: string | null;
  customer_request_details?: string | null;
  commercial_requirements?: string | null;
  depot?: string | null;
  controller?: string | null;
  loadcon_sent_to_transporter_at?: string | null;
  loadcon_sent_to_customer_at?: string | null;
}

/** A row of the legs of a load. */
export interface LegRow {
  id: string;
  load_id: string;
  seq: number | null;
  status: string | null;
  delivery_date: string | null;
  vehicle_id: string | null;
  /** The three fields of BE-1 of the leg. */
  transporter_id?: string | null;
  loading_address?: string | null;
  offloading_address?: string | null;
  driver_id?: string | null;
}

/** A row of the history of the GIT overrides - a grant of a leg. */
export interface OverrideRow {
  id: string;
  /** The leg that the grant is for. */
  leg_id: string;
  /** The why of the grant - the words of the reader of the screen. */
  reason: string | null;
  /** The truck that the grant names. */
  granted_vehicle_id: string | null;
  /**
   * The value that the grant names - as TEXT.
   *
   * The column is read as `granted_value_zar::text` so that the EXACT decimal
   * of the database arrives and the browser never touches the digits of an
   * amount.
   */
  granted_value_zar: string | null;
  /** The day that the grant names. */
  granted_delivery_date: string | null;
  /**
   * THE SNAPSHOT OF THE POLICY - it belongs to the SERVER.
   *
   * The grant takes the policy of the truck of the moment of the grant, and
   * the snapshot is a fact of the history: the screen shows it and never
   * computes it.
   */
  granted_policy_number: string | null;
  /** The cover that the server took - as TEXT. */
  granted_cover_limit_zar: string | null;
  /** The day that the policy of the grant expires. */
  granted_policy_expiry: string | null;
  /** The moment of the voiding - the server owns it. */
  voided_at: string | null;
  /** The why of the voiding - the server owns it. */
  voided_reason: string | null;
  /** The user that granted - the server owns it. */
  created_by: string | null;
  /** The moment of the grant - the server owns it. */
  created_at: string | null;
}

/** A row of the timeline of a leg. */
export interface MilestoneRow {
  id: string;
  leg_id: string;
  milestone_type: string | null;
  occurred_at: string | null;
  comment: string | null;
  created_at: string | null;
}

/** A row of the address book - a customer of the pick-list. */
export interface CustomerRow {
  id: string;
  name: string | null;
  /**
   * The six fields of the business of a customer of UI-4b.
   *
   * The form of a new load asks for the id and the name alone, so these
   * fields are only there when the DETAIL of a customer was read.
   */
  sage_code?: string | null;
  sage_name?: string | null;
  registration_number?: string | null;
  vat_number?: string | null;
  address?: string | null;
  created_by?: string | null;
  created_at?: string | null;
}

/** A row of the address book - a transporter of the pick-list. */
export interface TransporterRow {
  id: string;
  name: string | null;
}

/** A row of the pick-list of the trucks. */
export interface VehicleRow {
  id: string;
  transporter_id: string | null;
  registration: string | null;
}

/** A row of the pick-list of the drivers. */
export interface DriverRow {
  id: string;
  transporter_id: string | null;
  full_name: string | null;
  licence_number: string | null;
}

/** The columns of the loads of the list. */
const LOAD_COLUMNS = 'id, loadcon, kind, status, notes, load_value_zar::text';

/** The columns of the loads of the detail - the list and the seven of BE-1. */
const LOAD_DETAIL_COLUMNS = `${LOAD_COLUMNS}, customer_reference, customer_request_details, commercial_requirements, depot, controller, loadcon_sent_to_transporter_at, loadcon_sent_to_customer_at`;

/** The columns of the legs - the ones of UI-1 and the three of BE-1. */
const LEG_COLUMNS =
  'id, load_id, seq, status, delivery_date, vehicle_id, transporter_id, loading_address, offloading_address, driver_id';

/** The columns of the timeline of a leg. */
const MILESTONE_COLUMNS = 'id, leg_id, milestone_type, occurred_at, comment, created_at';

/**
 * The columns of the history of the grants - the facts that the screen shows.
 *
 * THE MONEY IS TEXT
 *   The value of the grant and the cover that the server took are read as
 *   TEXT, so that the EXACT decimal of the database arrives and the browser
 *   never touches the digits of an amount.
 */
const OVERRIDE_COLUMNS =
  'id, leg_id, reason, granted_vehicle_id, granted_value_zar::text, granted_delivery_date, granted_policy_number, granted_cover_limit_zar::text, granted_policy_expiry, voided_at, voided_reason, created_by, created_at';

/** The six types of a milestone - the types of the database. */
export const MILESTONE_TYPES = [
  'loading',
  'loaded',
  'in_transit',
  'border_post',
  'offloading',
  'offloaded',
] as const;

/** The answer of a write. */
export interface WriteResult {
  /** Whether the database changed a row. */
  ok: boolean;
  /** The refusal of the server, unchanged - null when there was none. */
  message: string | null;
  /** The row that the database returned - null when there was none. */
  row: Row | null;
}

/**
 * Reads the row of app_users of the caller - the role and the flag only.
 *
 * @param userId the id of the caller
 * @returns the row, or null when there is none
 */
export async function fetchProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await supabase
    .from('app_users')
    .select('role, active')
    .eq('user_id', userId)
    .maybeSingle();

  if (error) throw error;

  return (data as Profile | null) ?? null;
}

/**
 * Reads the loads.
 *
 * @returns the loads, the newest first
 */
export async function fetchLoads(): Promise<LoadRow[]> {
  const { data, error } = await supabase
    .from('loads')
    .select(LOAD_COLUMNS)
    .order('created_at', { ascending: false });

  if (error) throw error;

  return (data as LoadRow[] | null) ?? [];
}

/**
 * Reads one load with the seven fields of BE-1.
 *
 * @param loadId the id of the load
 * @returns the load, or null when it may not be read
 */
export async function fetchLoad(loadId: string): Promise<LoadRow | null> {
  const { data, error } = await supabase
    .from('loads')
    .select(LOAD_DETAIL_COLUMNS)
    .eq('id', loadId)
    .maybeSingle();

  if (error) throw error;

  return (data as LoadRow | null) ?? null;
}

/**
 * Reads the legs of a load.
 *
 * @param loadId the id of the load
 * @returns the legs, in their order
 */
export async function fetchLegs(loadId: string): Promise<LegRow[]> {
  const { data, error } = await supabase
    .from('legs')
    .select(LEG_COLUMNS)
    .eq('load_id', loadId)
    .order('seq', { ascending: true });

  if (error) throw error;

  return (data as LegRow[] | null) ?? [];
}

/**
 * Reads the timeline of a leg.
 *
 * @param legId the id of the leg
 * @returns the milestones of the leg
 */
export async function fetchMilestones(legId: string): Promise<MilestoneRow[]> {
  const { data, error } = await supabase
    .from('leg_milestones')
    .select(MILESTONE_COLUMNS)
    .eq('leg_id', legId);

  if (error) throw error;

  return (data as MilestoneRow[] | null) ?? [];
}

/**
 * Reads the history of the grants of the legs of a load.
 *
 * THE READ IS THE READ OF THE LEGS
 *   The history is read for the legs that are on the screen and for nothing
 *   else - and a read that is broken is an ERROR and never an empty list.
 *
 * @param legIds the ids of the legs
 * @returns the grants of the legs
 */
export async function fetchOverrides(legIds: string[]): Promise<OverrideRow[]> {
  const ids = legIds.filter((id) => typeof id === 'string' && id !== '');

  // NOTHING TO ASK FOR - the browser asks the database NOTHING when there is
  // no leg on the screen.
  if (ids.length === 0) return [];

  const { data, error } = await supabase
    .from('git_overrides')
    .select(OVERRIDE_COLUMNS)
    .in('leg_id', ids);

  if (error) throw error;

  return (data as OverrideRow[] | null) ?? [];
}

/**
 * Reads the registrations of the trucks of the legs - when the role of the
 * caller may read them.  A truck that may not be read has no registration.
 *
 * @param vehicleIds the ids of the trucks
 * @returns the registration of every truck that could be read
 */
export async function fetchRegistrations(vehicleIds: string[]): Promise<Map<string, string>> {
  const ids = vehicleIds.filter((id) => typeof id === 'string' && id !== '');

  if (ids.length === 0) return new Map();

  const { data, error } = await supabase
    .from('transporter_vehicles')
    .select('id, registration')
    .in('id', ids);

  if (error) return new Map();

  const registrations = new Map<string, string>();

  for (const row of (data as { id: string; registration: string | null }[] | null) ?? []) {
    if (row && typeof row.registration === 'string') registrations.set(row.id, row.registration);
  }

  return registrations;
}

/**
 * Reads the customers of the form of the new load.
 *
 * @returns the customers of the address book
 */
export async function fetchCustomers(): Promise<CustomerRow[]> {
  const { data, error } = await supabase
    .from('customers')
    .select('id, name')
    .order('name', { ascending: true });

  if (error) throw error;

  return (data as CustomerRow[] | null) ?? [];
}

/**
 * Reads the transporters of the pick-list of the legs.
 *
 * @returns the transporters of the address book
 */
export async function fetchTransporters(): Promise<TransporterRow[]> {
  const { data, error } = await supabase
    .from('transporters')
    .select('id, name')
    .order('name', { ascending: true });

  if (error) throw error;

  return (data as TransporterRow[] | null) ?? [];
}

/**
 * Reads the trucks of ONE transporter.
 *
 * A transporter that is not there asks for nothing at all - and a list that
 * could not be read is an ERROR and never an empty list.
 *
 * @param transporterId the id of the transporter - null asks for nothing
 * @returns the trucks of the transporter
 */
export async function fetchVehicles(transporterId: string | null): Promise<VehicleRow[]> {
  if (typeof transporterId !== 'string' || transporterId === '') return [];

  const { data, error } = await supabase
    .from('transporter_vehicles')
    .select('id, transporter_id, registration')
    .eq('transporter_id', transporterId)
    .order('registration', { ascending: true });

  if (error) throw error;

  return (data as VehicleRow[] | null) ?? [];
}

/**
 * Reads the drivers of ONE transporter.
 *
 * A leg without a transporter has NO driver at all - and a list that could
 * not be read is an ERROR and never an empty list.
 *
 * @param transporterId the id of the transporter - null asks for nothing
 * @returns the drivers of the transporter
 */
export async function fetchDrivers(transporterId: string | null): Promise<DriverRow[]> {
  if (typeof transporterId !== 'string' || transporterId === '') return [];

  const { data, error } = await supabase
    .from('transporter_drivers')
    .select('id, transporter_id, full_name, licence_number')
    .eq('transporter_id', transporterId)
    .order('full_name', { ascending: true });

  if (error) throw error;

  return (data as DriverRow[] | null) ?? [];
}

// ---------------------------------------------------------------------------
// THE BODIES OF THE WRITES
// ---------------------------------------------------------------------------

/**
 * The body of the INSERT of a load.
 *
 * The loadcon and the status belong to the database and the fields of BE-1
 * are only there when they were filled in.  The value of the load is the
 * string that was typed - and it is NULL ONLY when it is blank, because a
 * blank is a value that is allowed to be missing.
 *
 * A value that is NOT a plain decimal is neither a value nor a blank: the
 * form of the create refuses it in front of the reader (see handleSaveLoad
 * in src/main.ts) and NOTHING is written.  So a body is never built for it
 * and the value of the load is NEVER lost in silence.
 *
 * The two moments of the loadcon go as the instants that were typed - the
 * SAME conversion as the form of the edit - and a moment that was left empty
 * is NULL and never a made up instant.
 *
 * @param values the values of the form
 * @returns the body
 */
export function loadInsertPayload(values: {
  kind: string;
  customerId: string | null;
  notes: string | null;
  loadValue: string | null;
  customerReference?: string;
  customerRequestDetails?: string;
  commercialRequirements?: string;
  depot?: string;
  controller?: string;
  loadconSentToTransporterAt?: string | null;
  loadconSentToCustomerAt?: string | null;
}): Row {
  const parsedValue = parseLoadValue(values.loadValue);

  // A value that is not a plain decimal is NOT a value and it is NOT a blank:
  // the body of a load is not built for it.  The create of the screen refuses
  // it BEFORE it gets here, so this is the belt to the braces of that
  // refusal - and it is loud, because a lost value is a gone value.
  if (parsedValue.kind === 'invalid') {
    throw new Error('the value of the load is not a plain decimal - it is not written');
  }

  const payload: Row = {
    kind: values.kind,
    customer_id: values.customerId === '' ? null : values.customerId,
    notes: values.notes === '' ? null : values.notes,
    load_value_zar: parsedValue.kind === 'blank' ? null : parsedValue.value,
  };

  if (values.customerReference !== undefined) payload.customer_reference = values.customerReference;
  if (values.customerRequestDetails !== undefined) {
    payload.customer_request_details = values.customerRequestDetails;
  }
  if (values.commercialRequirements !== undefined) {
    payload.commercial_requirements = values.commercialRequirements;
  }
  if (values.depot !== undefined) payload.depot = values.depot;
  if (values.controller !== undefined) payload.controller = values.controller;

  if (values.loadconSentToTransporterAt !== undefined) {
    const toTransporter = timestampPayload(values.loadconSentToTransporterAt, undefined);

    if (toTransporter !== undefined) payload.loadcon_sent_to_transporter_at = toTransporter;
  }

  if (values.loadconSentToCustomerAt !== undefined) {
    const toCustomer = timestampPayload(values.loadconSentToCustomerAt, undefined);

    if (toCustomer !== undefined) payload.loadcon_sent_to_customer_at = toCustomer;
  }

  return payload;
}

/**
 * The body of the INSERT of a leg.
 *
 * A draft leg may be incomplete: the transporter, the truck, the date and the
 * driver are NULL when they are not there.
 *
 * @param values the values of the form
 * @returns the body
 */
export function legInsertPayload(values: {
  loadId: string;
  seq: number;
  transporterId: string | null;
  vehicleId: string | null;
  deliveryDate: string | null;
  loadingAddress: string | null;
  offloadingAddress: string | null;
  driverId: string | null;
}): Row {
  return {
    load_id: values.loadId,
    seq: values.seq,
    transporter_id: values.transporterId === '' ? null : values.transporterId,
    vehicle_id: values.vehicleId === '' ? null : values.vehicleId,
    delivery_date: values.deliveryDate === '' ? null : values.deliveryDate,
    loading_address: values.loadingAddress,
    offloading_address: values.offloadingAddress,
    driver_id: values.driverId === '' ? null : values.driverId,
  };
}

/**
 * The body of the UPDATE of an existing leg - the two addresses and the
 * driver, and nothing else.
 *
 * @param values the values of the form
 * @returns the body
 */
export function legEditPayload(values: {
  loadingAddress: string | null;
  offloadingAddress: string | null;
  driverId: string | null;
}): Row {
  return {
    loading_address: values.loadingAddress,
    offloading_address: values.offloadingAddress,
    driver_id: values.driverId === '' ? null : values.driverId,
  };
}

/**
 * The body of the UPDATE of the fields of BE-1 of a load - AND of the value of
 * the load, when the reader changed it.
 *
 * THE VALUE MAY BE GIVEN LATER
 *   A load may be given its value after it was made, so the body of the edit
 *   carries the value WITH the fields: a blank goes as NULL, a plain decimal
 *   goes as the STRING that was typed - never as a number of JavaScript and
 *   never rounded - and a text that is NOT a plain decimal is NEITHER a value
 *   NOR a blank.  The body is NOT built for it and the screen refuses it in
 *   front of the reader (see handleSaveFields in src/main.ts), so the value of
 *   a load is NEVER lost in silence.
 *
 * THE VALUE GOES OUT ONLY WHEN THE READER TYPED IT
 *   The decision belongs to the SCREEN and not only to this helper: the value
 *   is in the body ONLY when the reader typed in the field of the value (see
 *   handleSaveFields in src/main.ts).  An edit of ANOTHER field may therefore
 *   never revert a value that was saved in the meantime by another tab - the
 *   value of that tab stays out of the body and the money of the load stays as
 *   it is.
 *
 * A BODY WITHOUT A VALUE
 *   A body that carries no value at all is the body of the fields of BE-1 and
 *   nothing else - the value is only in the body when the form of the edit
 *   sent it.
 *
 * @param values the values of the form
 * @returns the body
 */
export function loadFieldsPayload(values: {
  customerReference: string | null;
  customerRequestDetails: string | null;
  commercialRequirements: string | null;
  depot: string | null;
  controller: string | null;
  loadconSentToTransporterAt: string | null;
  loadconSentToCustomerAt: string | null;
  loadValue?: string | null;
  originalLoadconSentToTransporterAt?: string | null;
  originalLoadconSentToCustomerAt?: string | null;
}): Row {
  const payload: Row = {
    customer_reference: values.customerReference,
    customer_request_details: values.customerRequestDetails,
    commercial_requirements: values.commercialRequirements,
    depot: values.depot,
    controller: values.controller,
  };

  // THE VALUE OF THE LOAD - it goes with the fields of BE-1 ONLY when the
  // reader typed in the field of the value: the screen sends it only then,
  // and a body without it may never revert the value that another tab saved
  // in the meantime.
  if (values.loadValue !== undefined) {
    const parsedValue = parseLoadValue(values.loadValue);

    // A value that is not a plain decimal is NOT a value and it is NOT a
    // blank: the body of the update is not built for it.  The edit of the
    // screen refuses it BEFORE it gets here, so this is the belt to the
    // braces of that refusal - and it is loud, because a lost value is a
    // gone value.
    if (parsedValue.kind === 'invalid') {
      throw new Error('the value of the load is not a plain decimal - it is not written');
    }

    payload.load_value_zar = parsedValue.kind === 'blank' ? null : parsedValue.value;
  }

  const toTransporter = timestampPayload(
    values.loadconSentToTransporterAt,
    values.originalLoadconSentToTransporterAt,
  );

  const toCustomer = timestampPayload(
    values.loadconSentToCustomerAt,
    values.originalLoadconSentToCustomerAt,
  );

  // A timestamp that is invalid or incomplete is NOT submitted at all.
  if (toTransporter !== undefined) payload.loadcon_sent_to_transporter_at = toTransporter;
  if (toCustomer !== undefined) payload.loadcon_sent_to_customer_at = toCustomer;

  return payload;
}

/**
 * The moment of a closed row.
 *
 * A moment that was cleared is NULL, a moment that the reader typed is the
 * local time of the browser and it becomes the ISO of the server, and the ISO
 * of the server goes out byte for byte.  A moment that is neither is NOT
 * submitted at all.
 *
 * @param value the value of the field
 * @returns the value of the body, or undefined when it is not submitted
 */
function closedTimestamp(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;

  const typed = typeof value === 'string' ? value.trim() : '';

  if (typed === '') return null;

  const iso = localDateTimeToIso(typed);

  if (iso !== null) return iso;

  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(typed) ? typed : undefined;
}

/**
 * The body of the INSERT of a grant - the five fields of the client and
 * nothing else.
 *
 * THE SERVER OWNS THE REST
 *   The id, the maker, the moment, the snapshot of the policy and the fields of
 *   the voiding belong to the server: the client never sends them and never
 *   sends them empty either.
 *
 * THE MONEY IS TEXT
 *   The value that was typed goes out as the STRING that was typed - never as
 *   a number of JavaScript and never rounded.  The rounding of an amount is
 *   the work of the database (the function private.round_zar).
 *
 * THE REASON IS THE REASON THAT WAS TYPED
 *   The reason is never trimmed and never rewritten.
 *
 * @param values the values of the form
 * @returns the body
 */
export function overrideInsertPayload(values: {
  legId: string;
  reason: string;
  grantedVehicleId: string | null;
  grantedValueZar: string | null;
  grantedDeliveryDate: string | null;
}): Row {
  return {
    leg_id: values.legId,
    reason: values.reason,
    granted_vehicle_id: values.grantedVehicleId,
    granted_value_zar: values.grantedValueZar,
    granted_delivery_date: values.grantedDeliveryDate,
  };
}

/**
 * The body of the UPDATE of a CLOSED load - the fields that the reader TOUCHED
 * and the reason, and nothing else.
 *
 * ONLY THE TOUCHED FIELDS GO OUT
 *   A field that the reader did not touch is NOT in the body: the edit of
 *   another field may never revert what another session saved in the meantime.
 *
 * NO CHANGE - NO WRITE
 *   When no field of the business was touched, the body is null: the screen
 *   writes NOTHING and it says exactly "No change was saved.".
 *
 * THE VALUE OF THE LOAD
 *   The value goes as the STRING that was typed - a blank goes as NULL and a
 *   text that is NOT a plain decimal is refused before the body is built, so
 *   that a value is never lost in silence.
 *
 * @param values the values of the form
 * @returns the body, or null when nothing of the business was touched
 */
export function lockedLoadEditPayload(values: {
  editReason: string;
  customerReference?: string | null;
  customerRequestDetails?: string | null;
  commercialRequirements?: string | null;
  depot?: string | null;
  controller?: string | null;
  loadconSentToTransporterAt?: string | null;
  loadconSentToCustomerAt?: string | null;
  loadValue?: string | null;
}): Row | null {
  const payload: Row = {};

  if (values.customerReference !== undefined) {
    payload.customer_reference = values.customerReference;
  }

  if (values.customerRequestDetails !== undefined) {
    payload.customer_request_details = values.customerRequestDetails;
  }

  if (values.commercialRequirements !== undefined) {
    payload.commercial_requirements = values.commercialRequirements;
  }

  if (values.depot !== undefined) payload.depot = values.depot;
  if (values.controller !== undefined) payload.controller = values.controller;

  if (values.loadValue !== undefined) {
    const parsedValue = parseLoadValue(values.loadValue);

    if (parsedValue.kind === 'invalid') {
      throw new Error('the value of the load is not a plain decimal - it is not written');
    }

    payload.load_value_zar = parsedValue.kind === 'blank' ? null : parsedValue.value;
  }

  if (values.loadconSentToTransporterAt !== undefined) {
    const toTransporter = closedTimestamp(values.loadconSentToTransporterAt);

    if (toTransporter !== undefined) payload.loadcon_sent_to_transporter_at = toTransporter;
  }

  if (values.loadconSentToCustomerAt !== undefined) {
    const toCustomer = closedTimestamp(values.loadconSentToCustomerAt);

    if (toCustomer !== undefined) payload.loadcon_sent_to_customer_at = toCustomer;
  }

  // NOTHING OF THE BUSINESS WAS TOUCHED - there is no write.
  if (Object.keys(payload).length === 0) return null;

  // THE REASON GOES WITH THE CHANGE - the server stores it as it was typed.
  payload.edit_reason = values.editReason;

  return payload;
}

/**
 * The body of the UPDATE of a CLOSED leg - the fields that the reader TOUCHED
 * and the reason, and nothing else.
 *
 * ONLY THE TOUCHED FIELDS GO OUT
 *   A field that the reader did not touch is NOT in the body: the edit of
 *   another field may never revert what another session saved in the meantime.
 *
 * NO CHANGE - NO WRITE
 *   When no field of the business was touched, the body is null: the screen
 *   writes NOTHING and it says exactly "No change was saved.".
 *
 * @param values the values of the form
 * @returns the body, or null when nothing of the business was touched
 */
export function lockedLegEditPayload(values: {
  editReason: string;
  loadingAddress?: string | null;
  offloadingAddress?: string | null;
  driverId?: string | null;
  vehicleId?: string | null;
  deliveryDate?: string | null;
}): Row | null {
  const payload: Row = {};

  if (values.loadingAddress !== undefined) payload.loading_address = values.loadingAddress;
  if (values.offloadingAddress !== undefined) payload.offloading_address = values.offloadingAddress;

  // A field that was cleared on purpose goes out as a NULL.
  if (values.driverId !== undefined) payload.driver_id = values.driverId === '' ? null : values.driverId;
  if (values.vehicleId !== undefined) payload.vehicle_id = values.vehicleId === '' ? null : values.vehicleId;
  if (values.deliveryDate !== undefined) {
    payload.delivery_date = values.deliveryDate === '' ? null : values.deliveryDate;
  }

  // NOTHING OF THE BUSINESS WAS TOUCHED - there is no write.
  if (Object.keys(payload).length === 0) return null;

  // THE REASON GOES WITH THE CHANGE - the server stores it as it was typed.
  payload.edit_reason = values.editReason;

  return payload;
}

/**
 * The body of the INSERT of a milestone.
 *
 * @param values the values of the form
 * @returns the body, or null when the moment is not a moment
 */
export function milestoneInsertPayload(values: {
  legId: string;
  milestoneType: string;
  occurredAt: string;
  comment: string | null;
}): Row | null {
  const moment = localDateTimeToIso(values.occurredAt);

  if (moment === null) return null;

  return {
    leg_id: values.legId,
    milestone_type: values.milestoneType,
    occurred_at: moment,
    comment: values.comment,
  };
}

/**
 * The body of the UPDATE of a milestone - the type, the moment and the
 * comment, and nothing else.
 *
 * @param values the values of the form
 * @returns the body, or null when the moment is not a moment
 */
export function milestoneEditPayload(values: {
  milestoneType: string;
  occurredAt: string;
  comment: string | null;
  originalOccurredAt?: string | null;
}): Row | null {
  const moment = momentPayload(values.occurredAt, values.originalOccurredAt);

  if (moment === null) return null;

  return {
    milestone_type: values.milestoneType,
    occurred_at: moment,
    comment: values.comment,
  };
}

/**
 * The seq of the leg that comes next - the legs that are there are never
 * renumbered.
 *
 * @param legs the legs of the load
 * @returns the seq of the next leg
 */
export function nextSeq(legs: { seq: number | null }[]): number {
  let highest = 0;

  for (const leg of legs) {
    if (typeof leg.seq === 'number' && Number.isFinite(leg.seq) && leg.seq > highest) {
      highest = leg.seq;
    }
  }

  return highest + 1;
}

/** A milestone that carries the three things that the order needs. */
export interface MilestoneLike {
  id: string;
  occurred_at: string | null;
  created_at: string | null;
}

/**
 * The order of the timeline of a leg: by the moment of the milestone, then by
 * the moment of its creation and then by its id.
 *
 * @param rows the milestones
 * @returns the milestones in the order of the reader
 */
export function orderMilestones<T extends MilestoneLike>(rows: T[]): T[] {
  return [...rows].sort((one, other) => {
    const moment = compareMoments(one.occurred_at, other.occurred_at);

    if (moment !== 0) return moment;

    const created = compareMoments(one.created_at, other.created_at);

    if (created !== 0) return created;

    if (one.id === other.id) return 0;

    return one.id < other.id ? -1 : 1;
  });
}

/**
 * Compares two moments - a moment that is not there comes last.
 *
 * @param one   the first moment
 * @param other the second moment
 * @returns the order of the two
 */
function compareMoments(one: string | null, other: string | null): number {
  const first = typeof one === 'string' ? one : '';
  const second = typeof other === 'string' ? other : '';

  if (first === second) return 0;
  if (first === '') return 1;
  if (second === '') return -1;

  return first < second ? -1 : 1;
}

/**
 * Two digits of a number - a zero in front of them.
 *
 * @param value the number
 * @param size  the number of the digits
 * @returns the digits
 */
function pad(value: number, size = 2): string {
  return String(value).padStart(size, '0');
}

/**
 * The offset of the zone of the browser - the offset that makes the moment
 * of a local date and time unambiguous.
 *
 * @param date the moment
 * @returns the offset, like "+02:00"
 */
function offsetOf(date: Date): string {
  const minutes = -date.getTimezoneOffset();
  const sign = minutes < 0 ? '-' : '+';
  const absolute = minutes < 0 ? -minutes : minutes;
  const hours = (absolute - (absolute % 60)) / 60;

  return `${sign}${pad(hours)}:${pad(absolute % 60)}`;
}

/**
 * A local date and time as an ISO with the offset of the zone of the
 * browser.  The wall clock of the local time is kept - the moment is the
 * truth and the text of the ISO is the work of the implementation.
 *
 * @param value the local date and time - "2026-11-23T10:30"
 * @returns the ISO, or null when the value is not a date and a time
 */
export function localDateTimeToIso(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;

  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim());

  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] === undefined ? 0 : Number(match[6]);

  if (month < 1 || month > 12) return null;
  if (day < 1 || day > 31) return null;
  if (hour > 23 || minute > 59 || second > 59) return null;

  const local = new Date(year, month - 1, day, hour, minute, second, 0);

  // THE DATE MUST NOT ROLL OVER - the 31st of February is not a date.
  if (
    local.getFullYear() !== year ||
    local.getMonth() !== month - 1 ||
    local.getDate() !== day
  ) {
    return null;
  }

  return `${pad(local.getFullYear(), 4)}-${pad(local.getMonth() + 1)}-${pad(local.getDate())}T${pad(local.getHours())}:${pad(local.getMinutes())}:${pad(local.getSeconds())}.${pad(local.getMilliseconds(), 3)}${offsetOf(local)}`;
}

/**
 * An ISO as the local date and time of a field of a form.
 *
 * @param iso the ISO of the server - null when there is none
 * @returns the local date and time, or an empty text
 */
export function localInputValue(iso: string | null | undefined): string {
  if (typeof iso !== 'string' || iso.trim() === '') return '';

  const moment = new Date(iso);

  if (Number.isNaN(moment.getTime())) return '';

  return `${pad(moment.getFullYear(), 4)}-${pad(moment.getMonth() + 1)}-${pad(moment.getDate())}T${pad(moment.getHours())}:${pad(moment.getMinutes())}`;
}

/**
 * The body of a timestamp of a form.
 *
 * A timestamp that was cleared is NULL, a timestamp that was not changed
 * keeps the ISO of the server byte for byte, and a timestamp that is invalid
 * or incomplete is NOT submitted at all.
 *
 * @param value    the value of the field
 * @param original the ISO of the server - null when there is none
 * @returns the value of the body, or undefined when it is not submitted
 */
function timestampPayload(
  value: string | null | undefined,
  original: string | null | undefined,
): string | null | undefined {
  const typed = typeof value === 'string' ? value.trim() : '';

  if (typed === '') return null;

  if (typeof original === 'string' && original !== '' && typed === localInputValue(original)) {
    return original;
  }

  const iso = localDateTimeToIso(typed);

  return iso === null ? undefined : iso;
}

/**
 * The moment of a milestone.
 *
 * A moment that was not changed keeps the ISO of the server byte for byte,
 * and a moment that is invalid or incomplete is NOT submitted at all.
 *
 * @param value    the value of the field
 * @param original the ISO of the server - null when there is none
 * @returns the moment, or null when it is not submitted
 */
function momentPayload(value: string | null | undefined, original: string | null | undefined): string | null {
  const typed = typeof value === 'string' ? value.trim() : '';

  if (typed === '') return null;

  if (typeof original === 'string' && original !== '' && typed === localInputValue(original)) {
    return original;
  }

  return localDateTimeToIso(typed);
}

// ---------------------------------------------------------------------------
// THE WRITES
// ---------------------------------------------------------------------------

/**
 * The answer of a write.
 *
 * @param run the write itself
 * @returns the answer of the write
 */
async function write(run: () => PromiseLike<{ data: unknown; error: ServerError | null }>): Promise<WriteResult> {
  const { data, error } = await run();
  const row = (data as Row | null) ?? null;
  const message = messageFor(error, row === null ? 0 : 1);

  return { ok: error === null && row !== null, message, row };
}

/**
 * The INSERT of a load.  The body carries the fields of the client only.
 *
 * @param payload the body
 * @returns the answer of the write
 */
export async function createLoad(payload: Row): Promise<WriteResult> {
  return write(() =>
    supabase
      .from('loads')
      .insert(payload)
      .select('id, loadcon, kind, status, notes, load_value_zar::text')
      .maybeSingle(),
  );
}

/**
 * The INSERT of a leg.  The body carries the fields of the client only.
 *
 * @param payload the body
 * @returns the answer of the write
 */
export async function addLeg(payload: Row): Promise<WriteResult> {
  return write(() =>
    supabase.from('legs').insert(payload).select('id, load_id, seq, status').maybeSingle(),
  );
}

/**
 * The UPDATE of the status of a load - the activation.  It sends ONLY the
 * status and the id of the load.
 *
 * @param loadId the id of the load
 * @returns the answer of the write
 */
export async function activateLoad(loadId: string): Promise<WriteResult> {
  return write(() =>
    supabase
      .from('loads')
      .update({ status: 'active' })
      .eq('id', loadId)
      .select('id, loadcon, status')
      .maybeSingle(),
  );
}

/**
 * The UPDATE of the fields of BE-1 of a load - and of the value of the load.
 *
 * THE VALUE OF A DRAFT ONLY
 *   A body that carries the value of the load matches the DRAFT rows only:
 *   the value of a load may be changed while the load is a draft and never
 *   after that.  A load that was activated in another session is not the
 *   draft of this session any more, and the write that carries the value
 *   changes NO row - the interface says then exactly "No change was saved."
 *   and the money of the load stays as it is.
 *
 *   A body without the value - the body of the fields of BE-1 and of nothing
 *   else - matches the id of the load alone: the edit of another field of a
 *   load that is open still works.
 *
 * @param loadId  the id of the load
 * @param payload the body
 * @returns the answer of the write
 */
export async function updateLoadFields(loadId: string, payload: Row): Promise<WriteResult> {
  // THE VALUE GOES OUT - the body carries the key of the value, and then the
  // write may touch a DRAFT row only.  A clear of the value is a null and not
  // an absence, so the KEY is what counts and not the value of the key.
  const carriesValue = Object.prototype.hasOwnProperty.call(payload, 'load_value_zar');

  return write(() => {
    const query = supabase.from('loads').update(payload).eq('id', loadId);

    return (carriesValue ? query.eq('status', 'draft') : query)
      .select('id, loadcon, status')
      .maybeSingle();
  });
}

/**
 * The UPDATE of the addresses and the driver of a leg.
 *
 * @param legId   the id of the leg
 * @param payload the body
 * @returns the answer of the write
 */
export async function updateLeg(legId: string, payload: Row): Promise<WriteResult> {
  return write(() =>
    supabase.from('legs').update(payload).eq('id', legId).select('id, status').maybeSingle(),
  );
}

/**
 * The UPDATE of a CLOSED load - the changed fields and the reason.
 *
 * THE FILTER OF THE DRAFTS IS NOT THERE
 *   A closed load is not a draft: the write of it carries no filter of the
 *   status, so that the row of the load is really the row that is written.
 *
 * @param loadId  the id of the load
 * @param payload the body
 * @returns the answer of the write
 */
export async function updateClosedLoad(loadId: string, payload: Row): Promise<WriteResult> {
  return write(() =>
    supabase.from('loads').update(payload).eq('id', loadId).select('id, loadcon, status').maybeSingle(),
  );
}

/**
 * The INSERT of a grant - the five fields of the client.
 *
 * @param payload the body
 * @returns the answer of the write
 */
export async function createOverride(payload: Row): Promise<WriteResult> {
  return write(() =>
    supabase.from('git_overrides').insert(payload).select(OVERRIDE_COLUMNS).maybeSingle(),
  );
}

/**
 * The INSERT of a milestone.
 *
 * @param payload the body
 * @returns the answer of the write
 */
export async function addMilestone(payload: Row): Promise<WriteResult> {
  return write(() =>
    supabase
      .from('leg_milestones')
      .insert(payload)
      .select('id, leg_id, milestone_type, occurred_at, comment, created_at')
      .maybeSingle(),
  );
}

/**
 * The UPDATE of a milestone - the type, the moment and the comment.
 *
 * @param milestoneId the id of the milestone
 * @param payload     the body
 * @returns the answer of the write
 */
export async function updateMilestone(milestoneId: string, payload: Row): Promise<WriteResult> {
  return write(() =>
    supabase
      .from('leg_milestones')
      .update(payload)
      .eq('id', milestoneId)
      .select('id, leg_id, milestone_type, occurred_at, comment, created_at')
      .maybeSingle(),
  );
}

// ---------------------------------------------------------------------------
// THE MONEY OF THE LEGS - UI-2B
//
// THE AMOUNTS ARE TEXT
//   The rate share of the customer and the cost of the transporter travel as
//   the STRING that was typed - never as a number of JavaScript and never
//   rounded.  The rounding of an amount is the work of the database (the
//   function private.round_zar) and the browser never touches the digits of
//   an amount.  The rate of the dollar keeps its six decimals and it is not
//   an amount of money at all.
//
// THE AMOUNTS ARE UNSIGNED
//   The money of a leg is PAID money: the rate share and the cost may not be
//   negative.  The rule of the minus belongs to the value of a load and to
//   nothing else - so the rule of the money is the rule of an UNSIGNED
//   decimal (see src/decimal.ts).  A text that is not one ('1e3', '-5') is
//   refused in front of the reader and NOTHING is written.
//
// THE BODY CARRIES THE BUSINESS AND NOTHING ELSE
//   The leg, the caller and the lock belong to the SERVER: the body of the
//   insert carries the leg and the fields of the business, the body of the
//   update carries ONLY the fields of the business that the reader touched
//   and the body of the lock carries ONLY the moment of the lock.
//
// THE UPDATE CARRIES WHAT THE READER TOUCHED
//   A field that the reader did not touch is NOT in the body: the KEY of the
//   body is what counts.  A field that was cleared on purpose is a NULL and
//   not an absence - a clear of the rate of the dollar is a write too.
//
// THE USD NEEDS A RATE AND A DAY
//   When one of the two currencies is USD the money needs the rate of the
//   dollar and the day of that rate.  The rate is POSITIVE and the rule of
//   that is lexical - a rate of '0' and a rate of '0.00' are not a rate - and
//   the browser never reads the rate as a number of JavaScript.
//
// THE DAY IS A DAY OF THE CALENDAR
//   The day of the rate is a DATE of the database and not a text: a day that
//   is not a day is refused by the helpers of the money, in front of the
//   reader, and NOTHING goes out.  The rule of the day is lexical as well -
//   the year, the month and the day are TEXT and the browser invents no day
//   that the calendar does not have.
// ---------------------------------------------------------------------------

/**
 * The two currencies of the money of a leg - ZAR and USD.
 *
 * IT IS A CALL AND IT IS A LIST
 *   The name is read as a list by the screen and it is CALLED for the list of
 *   the two of them, so that a reader of the code may use it the way that
 *   fits: `FINANCIAL_CURRENCIES()` for the list of the currencies and
 *   `[...FINANCIAL_CURRENCIES]` for the very same list.
 */
const CURRENCIES = ['ZAR', 'USD'] as const;

/** The currencies of the money of a leg - a call and a list of the two. */
export const FINANCIAL_CURRENCIES = Object.assign(
  (): readonly string[] => CURRENCIES,
  { [Symbol.iterator]: (): IterableIterator<string> => CURRENCIES[Symbol.iterator]() },
);

/** A row of the money of a leg - the amounts are TEXT. */
export interface FinancialRow {
  leg_id: string;
  customer_rate_share: string | null;
  customer_currency: string | null;
  transporter_cost: string | null;
  cost_currency: string | null;
  usd_zar_rate: string | null;
  rate_date: string | null;
  rate_source: string | null;
  entered_by: string | null;
  locked_at: string | null;
  locked_by: string | null;
}

/**
 * The columns of the money of a leg - the amounts and the rate are read as
 * TEXT, so that the EXACT decimal of the database arrives.
 */
const FINANCIAL_COLUMNS =
  'leg_id, customer_rate_share::text, customer_currency, transporter_cost::text, cost_currency, usd_zar_rate::text, rate_date, rate_source, entered_by, locked_at, locked_by';

/**
 * The values of the money of a leg - the form of the screen speaks in the
 * names of the form and the body of the write speaks in the names of the
 * database.
 *
 * A value that is UNDEFINED was not touched by the reader and it is not in the
 * body of the update.  A value that is NULL was cleared on purpose and it goes
 * as a NULL.
 */
export interface FinancialValues {
  /** The leg the money belongs to - it is in the body of the insert only. */
  legId?: string;
  customerRateShare?: string;
  customerCurrency?: string;
  transporterCost?: string;
  costCurrency?: string;
  usdZarRate?: string | null;
  rateDate?: string | null;
  rateSource?: string | null;
}

/**
 * The text of a value of the form, trimmed - the text of spaces is a blank.
 *
 * @param value the value
 * @returns the text
 */
function textOfValue(value: string | null | undefined): string {
  return typeof value === 'string' ? value.trim() : '';
}

// ---------------------------------------------------------------------------
// THE DAY OF THE RATE
//
//   The day of the rate is a DAY of the calendar and not a text: the column of
//   the database carries a date and the browser may not send it a word.  A day
//   that is not a day - "31/12/2030", "2030/01/01", "2030-13-01", "not a day" -
//   is REFUSED by the helpers of the money, in front of the reader, and NOTHING
//   goes out.
//
//   THE RULE IS LEXICAL
//     The day is read as TEXT - four digits, a dash, two digits, a dash and
//     two digits - and it is never read as a number of JavaScript.  The days
//     of the months are a table and the leap year is a table too: the browser
//     counts with nothing and it may not invent a day that the calendar does
//     not have.
// ---------------------------------------------------------------------------

/**
 * A day of the calendar - the year, the month and the day.
 */
const CALENDAR_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * The days of every month of the year - the days of February are decided by
 * the year and by nothing else.
 */
const DAYS_OF_THE_MONTH = new Map<string, string>([
  ['01', '31'],
  ['02', '29'],
  ['03', '31'],
  ['04', '30'],
  ['05', '31'],
  ['06', '30'],
  ['07', '31'],
  ['08', '31'],
  ['09', '30'],
  ['10', '31'],
  ['11', '30'],
  ['12', '31'],
]);

/**
 * The two digits that are a multiple of four - the rule of the leap year.
 *
 * A year is a leap year when its last two digits are here - and a year of a
 * century is a leap year only when its first two digits are here as well: a
 * hundred is not a leap year and four hundred is.
 */
const MULTIPLES_OF_FOUR: ReadonlySet<string> = new Set([
  '00', '04', '08', '12', '16', '20', '24', '28', '32', '36',
  '40', '44', '48', '52', '56', '60', '64', '68', '72', '76',
  '80', '84', '88', '92', '96',
]);

/**
 * Whether a year is a leap year - the rule is lexical and counts nothing.
 *
 * @param year the four digits of the year
 * @returns true when the year is a leap year
 */
function isLeapYear(year: string): boolean {
  const head = year.slice(0, 2);
  const tail = year.slice(2);

  if (!MULTIPLES_OF_FOUR.has(tail)) return false;

  // A century is a leap year only when it is a multiple of four hundred.
  if (tail === '00') return MULTIPLES_OF_FOUR.has(head);

  return true;
}

/**
 * Whether a text is a day of the calendar - "2030-01-01" and nothing else.
 *
 * @param text the text
 * @returns true when the text is a day of the calendar
 */
function isCalendarDay(text: string): boolean {
  const match = CALENDAR_DAY.exec(text);

  if (!match) return false;

  const [, year, month, day] = match;

  const days = DAYS_OF_THE_MONTH.get(month);

  if (days === undefined) return false;

  // The days of February are twenty-nine only in a leap year.
  const last = month === '02' && !isLeapYear(year) ? '28' : days;

  // The two digits of the day and the two digits of the last day of the month
  // are compared as the TEXTS that they are: both of them carry a leading
  // zero and the order of the texts is the order of the days.
  return day >= '01' && day <= last;
}

/**
 * The refusal of a day of the rate that is not a day of the calendar.
 *
 * The words are the words of the calendar and they are the SAME words for the
 * day that is not a day and for the day that the control of the browser has
 * as the bad input.
 */
export const RATE_DATE_REFUSAL = 'Rate date: a day of the calendar, e.g. 2030-01-01.';

/**
 * The day of the rate - a DAY of the calendar and not a text.
 *
 * THE DAY THAT GOES OUT IS THE DAY THAT WAS VALIDATED
 *   The day is validated as the TRIMMED text and the trimmed text is what
 *   goes out: a day that carries the spaces around it is the same day of the
 *   calendar, and the write may not carry the spaces of the screen.
 *
 * @param value the text that was typed
 * @returns the text of the day, without the spaces around it
 * @throws when the text is not a day of the calendar
 */
function financialDay(value: string | null | undefined): string {
  const text = textOfValue(value);

  if (!isCalendarDay(text)) {
    throw new Error(RATE_DATE_REFUSAL);
  }

  // THE STRING OF THE DAY THAT WAS VALIDATED - and never a day of a number
  // of JavaScript.
  return text;
}

/**
 * An amount of the money of a leg - UNSIGNED and plain.
 *
 * @param value the text that was typed
 * @param label the name of the amount, for the words of the refusal
 * @returns the text that was typed
 * @throws when the amount is blank or is not a plain unsigned decimal
 */
function financialAmount(value: string | null | undefined, label: string): string {
  const text = textOfValue(value);

  if (text === '') throw new Error(`${label} is required.`);

  if (!isPlainUnsignedDecimal(text)) {
    throw new Error(`${label}: digits and one point only, e.g. 20000.00`);
  }

  // THE STRING THAT WAS TYPED - and never a number of JavaScript.
  return value as string;
}

/**
 * The currency of the money of a leg - ZAR or USD and nothing else.
 *
 * @param value the text that was typed
 * @returns the currency
 * @throws when the currency is not one of the two
 */
function financialCurrency(value: string | null | undefined): string {
  const text = textOfValue(value);

  if (!FINANCIAL_CURRENCIES().includes(text)) {
    throw new Error('Currency: ZAR or USD.');
  }

  return text;
}

/**
 * The rate of the dollar - positive, and never read as a number.
 *
 * @param value the text that was typed
 * @returns the text that was typed
 * @throws when the rate is not a positive unsigned decimal
 */
function financialRate(value: string | null | undefined): string {
  const text = textOfValue(value);

  if (!isPositiveUnsignedDecimal(text)) {
    throw new Error('Rate: the rate has to be a positive number, e.g. 18.25');
  }

  return value as string;
}

/**
 * The body of the INSERT of the money of a leg.
 *
 * THE BODY CARRIES THE LEG AND THE BUSINESS
 *   The leg is the row that the money belongs to and the fields of the
 *   business are the two amounts and the two currencies with the rate, the day
 *   and the source of the rate.  The caller and the lock are NOT in the body:
 *   the server stamps them.
 *
 * THE RATE IS ONLY THERE WHEN IT IS NEEDED
 *   A money of ZAR only may leave the rate, the day and the source out - and
 *   a rate that is there is a rate that is positive.
 *
 * THE DAY IS A DAY OF THE CALENDAR
 *   A day that is there is a day of the calendar: "2030-01-01" and nothing
 *   else.  A day that is not a day is refused here, in front of the reader,
 *   and NOTHING goes out.
 *
 * @param values the values of the form
 * @returns the body
 * @throws when a value of the form is not a value that may be written
 */
export function financialInsertPayload(values: FinancialValues): Row {
  const legId = textOfValue(values.legId);

  if (legId === '') throw new Error('The leg of the money is required.');

  const customerCurrency = financialCurrency(values.customerCurrency);
  const costCurrency = financialCurrency(values.costCurrency);

  const body: Row = {
    leg_id: values.legId,
    customer_rate_share: financialAmount(values.customerRateShare, 'Customer rate share'),
    customer_currency: customerCurrency,
    transporter_cost: financialAmount(values.transporterCost, 'Transporter cost'),
    cost_currency: costCurrency,
  };

  const rate = textOfValue(values.usdZarRate);
  const day = textOfValue(values.rateDate);
  const source = textOfValue(values.rateSource);

  // A USD NEEDS A RATE AND A DAY - and the rate is positive.
  if (customerCurrency === 'USD' || costCurrency === 'USD') {
    if (rate === '') throw new Error('Rate: a USD needs a positive rate, e.g. 18.25');

    body.usd_zar_rate = financialRate(values.usdZarRate);

    if (day === '') throw new Error('Rate date: a USD needs the day of the rate.');

    body.rate_date = financialDay(values.rateDate);
  } else {
    // ZAR ONLY - a rate that is there is a rate that is positive, and a blank
    // rate and a blank day are left out of the body.
    if (rate !== '') body.usd_zar_rate = financialRate(values.usdZarRate);
    if (day !== '') body.rate_date = financialDay(values.rateDate);
  }

  if (source !== '') body.rate_source = values.rateSource;

  return body;
}

/**
 * The body of the UPDATE of the money of a leg.
 *
 * ONLY WHAT THE READER TOUCHED
 *   A field that is UNDEFINED was not touched and it is not in the body - the
 *   body of an edit of the cost may therefore never revert the rate of
 *   another tab.  A field that was cleared on purpose is a NULL and not an
 *   absence.
 *
 * THE CURRENCY AND THE RATE
 *   A currency that is not ZAR and not USD is refused, and a rate that is
 *   there is a rate that is positive.  The rule of the USD that needs a rate
 *   and a day belongs to the row as a whole and the DATABASE is the guard of
 *   it: a clear of the rate of a USD row is refused by the database in the
 *   words of the database.
 *
 * THE DAY IS A DAY OF THE CALENDAR
 *   A day that is there is a day of the calendar: "2030-01-01" and nothing
 *   else.  A day that is not a day is refused here, in front of the reader,
 *   and NOTHING goes out.
 *
 * @param values the values of the form
 * @returns the body
 * @throws when a value of the form is not a value that may be written
 */
export function financialUpdatePayload(values: FinancialValues): Row {
  const body: Row = {};

  if (values.customerRateShare !== undefined) {
    body.customer_rate_share = financialAmount(values.customerRateShare, 'Customer rate share');
  }

  if (values.customerCurrency !== undefined) {
    body.customer_currency = financialCurrency(values.customerCurrency);
  }

  if (values.transporterCost !== undefined) {
    body.transporter_cost = financialAmount(values.transporterCost, 'Transporter cost');
  }

  if (values.costCurrency !== undefined) {
    body.cost_currency = financialCurrency(values.costCurrency);
  }

  if (values.usdZarRate !== undefined) {
    if (values.usdZarRate === null) {
      body.usd_zar_rate = null;
    } else if (textOfValue(values.usdZarRate) === '') {
      body.usd_zar_rate = null;
    } else {
      body.usd_zar_rate = financialRate(values.usdZarRate);
    }
  }

  if (values.rateDate !== undefined) {
    if (values.rateDate === null) {
      body.rate_date = null;
    } else if (textOfValue(values.rateDate) === '') {
      body.rate_date = null;
    } else {
      // THE DAY IS A DAY - a day that is not a day is refused in front of the
      // reader and NOTHING goes out.
      body.rate_date = financialDay(values.rateDate);
    }
  }

  if (values.rateSource !== undefined) {
    if (values.rateSource === null) {
      body.rate_source = null;
    } else {
      body.rate_source = textOfValue(values.rateSource) === '' ? null : values.rateSource;
    }
  }

  return body;
}

/**
 * The body of the LOCK of the money of a leg - the moment of the lock and
 * nothing else.  The caller of the lock is the server that stamps it.
 *
 * @param lockedAt the moment of the lock - an ISO
 * @returns the body
 */
export function financialLockPayload(lockedAt: string): Row {
  return { locked_at: lockedAt };
}

/**
 * The body of the UNLOCK of the money of a leg - the moment of the lock goes
 * back to NULL and nothing else.
 *
 * @returns the body
 */
export function financialUnlockPayload(): Row {
  return { locked_at: null };
}

/**
 * Reads the money of a leg.
 *
 * A leg that has no money yet answers null - it is not an empty row and it is
 * not an error.  A read that is broken is an ERROR and never a null.
 *
 * @param legId the id of the leg
 * @returns the row of the money, or null when the leg has no money yet
 */
export async function fetchLegFinancials(legId: string): Promise<FinancialRow | null> {
  const { data, error } = await supabase
    .from('leg_financials')
    .select(FINANCIAL_COLUMNS)
    .eq('leg_id', legId)
    .maybeSingle();

  if (error) throw error;

  return (data as FinancialRow | null) ?? null;
}

/**
 * The INSERT of the money of a leg.  The body carries the fields of the
 * business and nothing else.
 *
 * @param payload the body
 * @returns the answer of the write
 */
export async function addFinancial(payload: Row): Promise<WriteResult> {
  return write(() =>
    supabase.from('leg_financials').insert(payload).select(FINANCIAL_COLUMNS).maybeSingle(),
  );
}

/**
 * The UPDATE of the money of a leg - the fields of the business that the
 * reader touched, and the lock of the money.
 *
 * @param legId   the id of the leg
 * @param payload the body
 * @returns the answer of the write
 */
export async function updateFinancial(legId: string, payload: Row): Promise<WriteResult> {
  return write(() =>
    supabase
      .from('leg_financials')
      .update(payload)
      .eq('leg_id', legId)
      .select(FINANCIAL_COLUMNS)
      .maybeSingle(),
  );
}

// ---------------------------------------------------------------------------
// THE CUSTOMERS, THE CONTACTS AND THE CHECKLIST - UI-4b
//
// THE READS ASK FOR THE COLUMNS THAT THE SCREEN SHOWS
//   The list of the customers is read in the order of the name and of the id;
//   the contacts of a customer are read with the primary one first and then
//   with the full name and the id; the items of the checklist are read with
//   the display order and then with the id.
//
// THE WRITES ANSWER THE SAME WAY AS EVERY OTHER WRITE
//   { ok, message, row }: the refusal of the server is shown UNCHANGED and a
//   write that changed no row says exactly "No change was saved.".  A write
//   goes out ONCE and it is never retried.
//
// THERE IS NO DELETE
//   The database grants no Delete and there is no delete in this module: the
//   rows of the onboarding of a customer live for ever.
// ---------------------------------------------------------------------------

/** A row of a contact of a customer. */
export interface ContactRow {
  id: string;
  customer_id: string;
  full_name: string | null;
  email?: string | null;
  phone?: string | null;
  job_title?: string | null;
  is_primary?: boolean | null;
  created_by?: string | null;
  created_at?: string | null;
}

/** A row of an item of the checklist of a customer. */
export interface PodItemRow {
  id: string;
  customer_id: string;
  document_type: string | null;
  mandatory?: boolean | null;
  display_order?: number | null;
  created_by?: string | null;
  created_at?: string | null;
}

/**
 * The list of the customers - in the order of the name and of the id.
 *
 * @returns the customers
 */
export async function fetchCustomerList(): Promise<CustomerRow[]> {
  const { data, error } = await supabase
    .from('customers')
    .select(CUSTOMER_COLUMNS)
    .order('name', { ascending: true })
    .order('id', { ascending: true });

  if (error) throw error;

  return (data as CustomerRow[] | null) ?? [];
}

/**
 * ONE customer.
 *
 * @param customerId the id of the customer
 * @returns the customer, or null when there is none
 */
export async function fetchCustomer(customerId: string): Promise<CustomerRow | null> {
  const { data, error } = await supabase
    .from('customers')
    .select(CUSTOMER_COLUMNS)
    .eq('id', customerId)
    .maybeSingle();

  if (error) throw error;

  return (data as CustomerRow | null) ?? null;
}

/**
 * The INSERT of a customer.  The body carries the fields of the business and
 * nothing else.
 *
 * @param payload the body
 * @returns the answer of the write
 */
export async function insertCustomer(payload: Row): Promise<WriteResult> {
  return write(() =>
    supabase.from('customers').insert(payload).select(CUSTOMER_COLUMNS).maybeSingle(),
  );
}

/**
 * The UPDATE of a customer - the fields of the business that the reader
 * touched.
 *
 * @param customerId the id of the customer
 * @param payload    the body
 * @returns the answer of the write
 */
export async function updateCustomer(customerId: string, payload: Row): Promise<WriteResult> {
  return write(() =>
    supabase
      .from('customers')
      .update(payload)
      .eq('id', customerId)
      .select(CUSTOMER_COLUMNS)
      .maybeSingle(),
  );
}

/**
 * The contacts of ONE customer - the primary one first and then the full name
 * and the id.
 *
 * @param customerId the id of the customer
 * @returns the contacts
 */
export async function fetchContacts(customerId: string): Promise<ContactRow[]> {
  const { data, error } = await supabase
    .from('customer_contacts')
    .select(CONTACT_COLUMNS)
    .eq('customer_id', customerId)
    .order('is_primary', { ascending: false })
    .order('full_name', { ascending: true })
    .order('id', { ascending: true });

  if (error) throw error;

  return (data as ContactRow[] | null) ?? [];
}

/**
 * The INSERT of a contact.  The body carries the customer and the fields of
 * the business and nothing else.
 *
 * @param payload the body
 * @returns the answer of the write
 */
export async function insertContact(payload: Row): Promise<WriteResult> {
  return write(() =>
    supabase.from('customer_contacts').insert(payload).select(CONTACT_COLUMNS).maybeSingle(),
  );
}

/**
 * The UPDATE of a contact - the fields of the business that the reader
 * touched and never the customer.
 *
 * @param contactId the id of the contact
 * @param payload   the body
 * @returns the answer of the write
 */
export async function updateContact(contactId: string, payload: Row): Promise<WriteResult> {
  return write(() =>
    supabase
      .from('customer_contacts')
      .update(payload)
      .eq('id', contactId)
      .select(CONTACT_COLUMNS)
      .maybeSingle(),
  );
}

/**
 * The items of the checklist of ONE customer - the display order and then the
 * id.
 *
 * @param customerId the id of the customer
 * @returns the items of the checklist
 */
export async function fetchPodItems(customerId: string): Promise<PodItemRow[]> {
  const { data, error } = await supabase
    .from('pod_checklist_items')
    .select(POD_ITEM_COLUMNS)
    .eq('customer_id', customerId)
    .order('display_order', { ascending: true })
    .order('id', { ascending: true });

  if (error) throw error;

  return (data as PodItemRow[] | null) ?? [];
}

/**
 * The INSERT of an item of the checklist.  The body carries the customer and
 * the fields of the business and nothing else.
 *
 * @param payload the body
 * @returns the answer of the write
 */
export async function insertPodItem(payload: Row): Promise<WriteResult> {
  return write(() =>
    supabase.from('pod_checklist_items').insert(payload).select(POD_ITEM_COLUMNS).maybeSingle(),
  );
}

/**
 * The UPDATE of an item of the checklist - the fields of the business that the
 * reader touched and never the customer.
 *
 * @param podItemId the id of the item
 * @param payload   the body
 * @returns the answer of the write
 */
export async function updatePodItem(podItemId: string, payload: Row): Promise<WriteResult> {
  return write(() =>
    supabase
      .from('pod_checklist_items')
      .update(payload)
      .eq('id', podItemId)
      .select(POD_ITEM_COLUMNS)
      .maybeSingle(),
  );
}

// ---------------------------------------------------------------------------
// THE ADDRESS BOOK OF THE OFFICE - UI-5
//
// THE READS
//   The list of the transporters is read with its name and its id as the
//   order, and the trucks and the drivers of a transporter are read with the
//   transporter as the filter of them.  The list of the GIT of the next thirty
//   days is read with the two ends of the window on the column of the expiry.
//
// THE WRITES
//   The body of a write carries the fields of the business and nothing else.
//   There is NO delete in this module: the address book of the office lives
//   for ever.
// ---------------------------------------------------------------------------

/** A row of the transporters of the list and of the detail. */
export interface TransporterDetailRow {
  id: string;
  name: string | null;
  sage_code: string | null;
  sage_name: string | null;
  registration_number: string | null;
  vat_number: string | null;
  address: string | null;
  status: string | null;
  approved_by: string | null;
  approved_at: string | null;
  payment_schedule: string | null;
  payment_schedule_confirmed_by: string | null;
  payment_schedule_confirmed_at: string | null;
  created_by: string | null;
  created_at: string | null;
}

/** A row of the trucks of a transporter. */
export interface TruckDetailRow {
  id: string;
  transporter_id: string | null;
  registration: string | null;
  git_policy_number: string | null;
  git_insurer: string | null;
  /** The cover of the truck - the TEXT of the database, never a number. */
  git_cover_limit_zar: string | null;
  git_expiry: string | null;
  git_contingent_expiry: string | null;
  created_by: string | null;
  created_at: string | null;
}

/** A row of the drivers of a transporter. */
export interface DriverDetailRow {
  id: string;
  transporter_id: string | null;
  full_name: string | null;
  licence_number: string | null;
  licence_expiry: string | null;
  phone: string | null;
  created_by: string | null;
  created_at: string | null;
}

/** A truck of the list of the GIT - with the name of its transporter. */
export interface GitTruckRow extends TruckDetailRow {
  transporter: { name: string | null } | null;
}

/**
 * The list of the transporters - the name and then the id.
 *
 * @returns the transporters of the office
 */
export async function fetchTransporterList(): Promise<TransporterDetailRow[]> {
  const { data, error } = await supabase
    .from('transporters')
    .select(TRANSPORTER_COLUMNS)
    .order('name', { ascending: true })
    .order('id', { ascending: true });

  if (error) throw error;

  return (data as unknown as TransporterDetailRow[] | null) ?? [];
}

/**
 * The detail of ONE transporter.
 *
 * @param transporterId the id of the transporter
 * @returns the transporter, or null when there is none
 */
export async function fetchTransporter(
  transporterId: string,
): Promise<TransporterDetailRow | null> {
  const { data, error } = await supabase
    .from('transporters')
    .select(TRANSPORTER_COLUMNS)
    .eq('id', transporterId)
    .maybeSingle();

  if (error) throw error;

  return (data as TransporterDetailRow | null) ?? null;
}

/**
 * The trucks of ONE transporter - the transporter is the filter of them.
 *
 * @param transporterId the id of the transporter
 * @returns the trucks of the transporter
 */
export async function fetchTrucksOfTransporter(
  transporterId: string,
): Promise<TruckDetailRow[]> {
  if (typeof transporterId !== 'string' || transporterId === '') return [];

  const { data, error } = await supabase
    .from('transporter_vehicles')
    .select(TRUCK_COLUMNS)
    .eq('transporter_id', transporterId)
    .order('registration', { ascending: true })
    // THE ORDER CARRIES A TIEBREAK - two trucks of the same registration are in
    // the order of their id: the order of every other list of the interface.
    .order('id', { ascending: true });

  if (error) throw error;

  return (data as unknown as TruckDetailRow[] | null) ?? [];
}

/**
 * The drivers of ONE transporter - the transporter is the filter of them.
 *
 * @param transporterId the id of the transporter
 * @returns the drivers of the transporter
 */
export async function fetchDriversOfTransporter(
  transporterId: string,
): Promise<DriverDetailRow[]> {
  if (typeof transporterId !== 'string' || transporterId === '') return [];

  const { data, error } = await supabase
    .from('transporter_drivers')
    .select(DRIVER_COLUMNS)
    .eq('transporter_id', transporterId)
    .order('full_name', { ascending: true })
    // THE ORDER CARRIES A TIEBREAK - two drivers of the same name are in the
    // order of their id: the order of every other list of the interface.
    .order('id', { ascending: true });

  if (error) throw error;

  return (data as unknown as DriverDetailRow[] | null) ?? [];
}

/**
 * The trucks whose GIT cover expires in the window of the next thirty days.
 *
 * THE WINDOW HAS TWO ENDS
 *   The window is asked for with the two ends of it on the column of the
 *   expiry - "gte" on the first day and "lte" on the last day - and both ends
 *   are inside it.
 *
 * @param from the first day of the window
 * @param to   the last day of the window
 * @returns the trucks of the window
 */
export async function fetchTrucksOfGitWindow(
  from: string,
  to: string,
): Promise<GitTruckRow[]> {
  const { data, error } = await supabase
    .from('transporter_vehicles')
    .select(`${TRUCK_COLUMNS}, transporter:transporters(name)`)
    .filter('git_expiry', 'gte', from)
    .filter('git_expiry', 'lte', to)
    .order('git_expiry', { ascending: true })
    .order('registration', { ascending: true })
    .order('id', { ascending: true });

  if (error) throw error;

  return (data as unknown as GitTruckRow[] | null) ?? [];
}

/**
 * The INSERT of a transporter.
 *
 * @param payload the body
 * @returns the answer of the write
 */
export async function insertTransporter(payload: Row): Promise<WriteResult> {
  return write(() =>
    supabase.from('transporters').insert(payload).select(TRANSPORTER_COLUMNS).maybeSingle(),
  );
}

/**
 * The UPDATE of a transporter - the fields of the business that the reader
 * touched and never the status, the approval or the payment.
 *
 * @param transporterId the id of the transporter
 * @param payload       the body
 * @returns the answer of the write
 */
export async function updateTransporter(
  transporterId: string,
  payload: Row,
): Promise<WriteResult> {
  return write(() =>
    supabase
      .from('transporters')
      .update(payload)
      .eq('id', transporterId)
      .select(TRANSPORTER_COLUMNS)
      .maybeSingle(),
  );
}

/**
 * The INSERT of a truck.
 *
 * @param payload the body
 * @returns the answer of the write
 */
export async function insertTruck(payload: Row): Promise<WriteResult> {
  return write(() =>
    supabase.from('transporter_vehicles').insert(payload).select(TRUCK_COLUMNS).maybeSingle(),
  );
}

/**
 * The UPDATE of a truck - the fields of the business that the reader touched
 * and never the transporter.
 *
 * @param truckId the id of the truck
 * @param payload the body
 * @returns the answer of the write
 */
export async function updateTruck(truckId: string, payload: Row): Promise<WriteResult> {
  return write(() =>
    supabase
      .from('transporter_vehicles')
      .update(payload)
      .eq('id', truckId)
      .select(TRUCK_COLUMNS)
      .maybeSingle(),
  );
}

/**
 * The INSERT of a driver.
 *
 * @param payload the body
 * @returns the answer of the write
 */
export async function insertDriver(payload: Row): Promise<WriteResult> {
  return write(() =>
    supabase.from('transporter_drivers').insert(payload).select(DRIVER_COLUMNS).maybeSingle(),
  );
}

/**
 * The UPDATE of a driver - the fields of the business that the reader touched
 * and never the transporter.
 *
 * @param driverId the id of the driver
 * @param payload  the body
 * @returns the answer of the write
 */
export async function updateDriver(driverId: string, payload: Row): Promise<WriteResult> {
  return write(() =>
    supabase
      .from('transporter_drivers')
      .update(payload)
      .eq('id', driverId)
      .select(DRIVER_COLUMNS)
      .maybeSingle(),
  );
}

// ---------------------------------------------------------------------------
// UI-6 - the compliance documents of a transporter.
//
// THE ROW FIRST AND THE OBJECT SECOND
//   A document is a row of public.compliance_documents and an object of the
//   bucket onboarding-documents.  The read of the rows asks for the order that
//   the screen shows - the newest created_at first and then the id ascending.
//
// THE STORAGE IS THE SESSION OF THE READER
//   Every call of Storage goes out with the session of the signed-in reader:
//   there is no service key in the interface and there never will be.
// ---------------------------------------------------------------------------

/** A row of a compliance document. */
export interface ComplianceDocumentRow {
  id: string;
  transporter_id: string | null;
  vehicle_id: string | null;
  driver_id: string | null;
  document_type: string | null;
  expiry_date: string | null;
  bucket_id: string | null;
  object_name: string | null;
  original_filename: string | null;
  uploaded_by: string | null;
  uploaded_at: string | null;
  created_by: string | null;
  created_at: string | null;
}

/** The page of the list of a folder that the interface asks for. */
const LIST_PAGE = 100;

/**
 * The documents of a transporter - the newest created_at first and then the id
 * ascending.
 *
 * @param transporterId the id of the transporter
 * @returns the rows of the documents
 */
export async function fetchComplianceDocuments(
  transporterId: string,
): Promise<ComplianceDocumentRow[]> {
  const { data, error } = await supabase
    .from('compliance_documents')
    .select(COMPLIANCE_COLUMNS)
    .eq('transporter_id', transporterId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: true });

  if (error) throw error;

  return (data as unknown as ComplianceDocumentRow[] | null) ?? [];
}

/**
 * The INSERT of a compliance document.
 *
 * @param payload the body
 * @returns the answer of the write
 */
export async function insertComplianceDocument(payload: Row): Promise<WriteResult> {
  return write(() =>
    supabase
      .from('compliance_documents')
      .insert(payload)
      .select(COMPLIANCE_COLUMNS)
      .maybeSingle(),
  );
}

/**
 * The UPDATE of the metadata of a compliance document - the touched fields of
 * the three editable ones and nothing else.
 *
 * @param documentId the id of the document
 * @param payload    the body
 * @returns the answer of the write
 */
export async function updateComplianceDocument(
  documentId: string,
  payload: Row,
): Promise<WriteResult> {
  return write(() =>
    supabase
      .from('compliance_documents')
      .update(payload)
      .eq('id', documentId)
      .select(COMPLIANCE_COLUMNS)
      .maybeSingle(),
  );
}

/**
 * The paths of the objects of the folder of a transporter - every page of the
 * list, so that a folder of more than one page is joined whole.
 *
 * @param folder  the folder of the transporter
 * @param pathOf  the full path of an entry of the list
 * @param isLast  whether a page is the last page
 * @returns the paths of the objects
 */
export async function listComplianceObjects(
  folder: string,
  pathOf: (folder: string, entry: string) => string,
  isLast: (page: ReadonlyArray<unknown>, limit: number) => boolean,
): Promise<Set<string>> {
  const paths = new Set<string>();
  let offset = 0;

  for (;;) {
    const { data, error } = await supabase.storage
      .from(COMPLIANCE_BUCKET)
      .list(folder, { limit: LIST_PAGE, offset, sortBy: { column: 'name', order: 'asc' } });

    if (error) throw error;

    const page = (data as { name: string }[] | null) ?? [];

    for (const entry of page) {
      if (typeof entry?.name !== 'string') continue;

      paths.add(pathOf(folder, entry.name));
    }

    if (isLast(page, LIST_PAGE)) return paths;

    offset += LIST_PAGE;
  }
}

/**
 * The upload of the file of a document - to the path of the row, and it never
 * overwrites an object.
 *
 * THE PATH OF THE ANSWER IS THE PATH OF THE ROW
 *   The answer of Storage carries the path of the object that was stored: an
 *   answer without a refusal AND with the path of the row is a success, and
 *   every other answer is a refusal - the reader is told and the row says
 *   'Upload needed' rather than 'File available'.
 *
 * @param path    the path of the object of the row
 * @param file    the file of the form
 * @param options the options of the upload
 * @returns the refusal of Storage, or null when the object is at the path
 */
export async function uploadComplianceObject(
  path: string,
  file: File,
  options: { contentType: string; upsert: false },
): Promise<string | null> {
  const { data, error } = await supabase.storage.from(COMPLIANCE_BUCKET).upload(path, file, options);

  if (error === null) {
    const stored = (data as { path?: unknown } | null | undefined)?.path;

    if (typeof stored === 'string' && stored !== '' && stored === path) return null;

    return UPLOAD_PATH_REFUSAL;
  }

  return messageFor(error as ServerError, 1);
}

/**
 * Whether an upload met a conflict - an object that is already at the path.
 *
 * @param message the refusal of Storage
 * @returns true when the upload met a conflict
 */
export function isAConflictOfStorage(message: string | null): boolean {
  if (typeof message !== 'string') return false;

  const text = message.toLowerCase();

  return text.includes('already exists') || text.includes('duplicate') || text.includes('409');
}

/**
 * The signed link of the object of a document - asked for on demand and never
 * kept in the screen.
 *
 * @param path the path of the object of the row
 * @param seconds how long the link lives
 * @returns the signed link
 */
export async function signComplianceObject(path: string, seconds: number): Promise<string> {
  const { data, error } = await supabase.storage.from(COMPLIANCE_BUCKET).createSignedUrl(path, seconds);

  if (error) throw error;

  const signed = (data as { signedUrl?: string } | null)?.signedUrl;

  if (typeof signed !== 'string' || signed === '') {
    throw new Error('The signed link of the file was refused.');
  }

  return signed;
}

// ---------------------------------------------------------------------------
// THE APPROVAL REQUESTS OF UI-7
//
// THE READ
//   The read is SCOPED: it asks for the requests of ONE transporter - the
//   transporter of the screen - and it asks for the TEN columns of the
//   contract and for nothing else.  The order is the id ASCENDING, so that
//   the rows of the screen are the rows of the database and never a guess.
//
// THE WRITES
//   Every write asks for the row that it wants and for nothing else: the
//   preparation inserts ONE row, the decision asks for a PENDING and
//   UNCONSUMED row of that id, the approval of a transporter asks for a row
//   that is NOT approved and the confirmation of a schedule asks for a row
//   whose confirmer is still NULL.
//
//   The bodies carry the fields of the CLIENT only.  The id, the requester,
//   the decider, the moments and the consumption belong to the database and
//   never leave the interface.
//
// THE MONEY
//   No amount is read and no amount is written.  The payment schedule is
//   opaque text.
// ---------------------------------------------------------------------------

/**
 * Reads the requests of ONE transporter.
 *
 * @param targetId the id of the transporter of the screen
 * @returns the rows of the requests, the id ASCENDING
 */
export async function fetchApprovalRequests(targetId: string): Promise<ApprovalRow[]> {
  const { data, error } = await supabase
    .from('approval_requests')
    .select(APPROVAL_COLUMNS.join(', '))
    .eq('target_id', targetId)
    .order('id', { ascending: true });

  if (error) throw error;

  return (data as unknown as ApprovalRow[] | null) ?? [];
}

/**
 * The PREPARATION of a request - the body carries the operation, the target
 * and the note and nothing else.
 *
 * @param payload the body of the preparation
 * @returns the answer of the write
 */
export async function createApprovalRequest(payload: Row): Promise<WriteResult> {
  return write(() =>
    supabase
      .from('approval_requests')
      .insert(payload)
      .select(APPROVAL_COLUMNS.join(', '))
      .maybeSingle(),
  );
}

/**
 * The DECISION of a request - the body carries the status and nothing else
 * and the write asks for a PENDING and UNCONSUMED row.
 *
 * @param requestId the id of the request
 * @param payload   the body of the decision
 * @returns the answer of the write
 */
export async function decideApprovalRequest(
  requestId: string,
  payload: Row,
): Promise<WriteResult> {
  return write(() =>
    supabase
      .from('approval_requests')
      .update(payload)
      .eq('id', requestId)
      .eq('status', 'pending')
      .is('consumed_at', null)
      .select(APPROVAL_COLUMNS.join(', '))
      .maybeSingle(),
  );
}

/**
 * The FINAL STEP of the approval of a transporter - the body carries the
 * status and nothing else and the write asks for a row that is not approved.
 *
 * @param transporterId the id of the transporter
 * @returns the answer of the write
 */
export async function approveTransporter(transporterId: string): Promise<WriteResult> {
  return write(() =>
    supabase
      .from('transporters')
      .update({ status: 'approved' })
      .eq('id', transporterId)
      .neq('status', 'approved')
      .select(TRANSPORTER_COLUMNS)
      .maybeSingle(),
  );
}

/**
 * The FINAL STEP of the confirmation of a payment schedule - the body carries
 * the confirmer of the caller and nothing else and the write asks for a row
 * whose confirmer is still null.
 *
 * @param transporterId the id of the transporter
 * @param callerId      the id of the caller
 * @returns the answer of the write
 */
export async function confirmPaymentSchedule(
  transporterId: string,
  callerId: string,
): Promise<WriteResult> {
  return write(() =>
    supabase
      .from('transporters')
      .update({ payment_schedule_confirmed_by: callerId })
      .eq('id', transporterId)
      .is('payment_schedule_confirmed_by', null)
      .select(TRANSPORTER_COLUMNS)
      .maybeSingle(),
  );
}
