// ---------------------------------------------------------------------------
// src/transporters.ts - the contract of the transporters, the trucks and the
// drivers of UI-5.
//
// THE MODULE IS PURE
//   It carries no DOM and it asks nothing of the database: it holds the three
//   column lists of the reads, the six bodies of the writes, the four rules of
//   the forms and the window of the GIT of the next thirty days.
//
// THE BUSINESS FIELDS ONLY
//   A body carries the fields of the business and nothing else: the id, the
//   stamps of the server, the status, the approval and the payment of the
//   transporter, the cover of the truck and the legacy licence of the vehicle
//   NEVER go out.  The child NEVER moves to another transporter.
//
// THE TEXT IS THE TEXT
//   The values are sent exactly as they were typed: a blank optional field is
//   a NULL and a text that has letters in it is the text of the reader.
//
// THE MONEY IS NEVER TOUCHED
//   The cover of the truck is read as TEXT and it is only DISPLAYED: no
//   amount is ever parsed, counted or rounded in this file.
// ---------------------------------------------------------------------------

/** The columns of a transporter - the fifteen of the reads of UI-5. */
export const TRANSPORTER_COLUMNS =
  'id, name, sage_code, sage_name, registration_number, vat_number, address, ' +
  'status, approved_by, approved_at, payment_schedule, payment_schedule_confirmed_by, ' +
  'payment_schedule_confirmed_at, created_by, created_at';

/**
 * The columns of a truck.
 *
 * THE COVER IS TEXT
 *   The cover of the truck is MONEY and it is read as `::text`, so that the
 *   exact decimal of the database arrives and the browser never touches the
 *   digits of an amount.  The legacy licence of the vehicle is NOT read.
 */
export const TRUCK_COLUMNS =
  'id, transporter_id, registration, git_policy_number, git_insurer, ' +
  'git_cover_limit_zar::text, git_expiry, git_contingent_expiry, created_by, created_at';

/** The columns of a driver - the licence of the driver and not the legacy one. */
export const DRIVER_COLUMNS =
  'id, transporter_id, full_name, licence_number, licence_expiry, phone, created_by, created_at';

/** The refusal of the name of the transporter. */
export const TRANSPORTER_NAME_REFUSAL = 'The name may not be empty.';

/** The refusal of the registration of the truck. */
export const TRUCK_REGISTRATION_REFUSAL = 'The registration may not be empty.';

/** The refusal of the full name of the driver. */
export const DRIVER_NAME_REFUSAL = 'The full name may not be empty.';

/** The refusal of the policy number of the truck. */
export const POLICY_NUMBER_REFUSAL = 'The GIT policy number needs a letter or a digit.';

/** The time zone of the office - the days of the GIT are the days of SAST. */
export const SAST = 'Africa/Johannesburg';

/** The values of the form of a transporter. */
export interface TransporterValues {
  name: string;
  sage_code: string;
  sage_name: string;
  registration_number: string;
  vat_number: string;
  address: string;
}

/** The values of the form of a truck. */
export interface TruckValues {
  registration: string;
  git_policy_number: string;
  git_insurer: string;
  git_expiry: string;
  git_contingent_expiry: string;
}

/** The values of the form of a driver. */
export interface DriverValues {
  full_name: string;
  licence_number: string;
  licence_expiry: string;
  phone: string;
}

/**
 * A value of the form that is NOT there.
 *
 * A blank - an empty text or a text of spaces only - is a value that the
 * database allows to be missing and it goes as a NULL.  A text that has
 * letters in it goes exactly as it was typed: the reader is never corrected
 * behind his back.
 *
 * @param value the value of the form
 * @returns the value, or null when it is blank
 */
function optional(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  if (value.trim() === '') return null;

  return value;
}

/**
 * The body of the INSERT of a transporter.
 *
 * @param values the values of the form
 * @returns the body
 */
export function transporterInsert(values: TransporterValues): Record<string, string | null> {
  return {
    name: values.name,
    sage_code: optional(values.sage_code),
    sage_name: optional(values.sage_name),
    registration_number: optional(values.registration_number),
    vat_number: optional(values.vat_number),
    address: optional(values.address),
  };
}

/**
 * The body of the UPDATE of a transporter.
 *
 * ONLY THE FIELDS THAT THE READER TOUCHED
 *   A field that was not touched is ABSENT from the body and not a NULL: the
 *   edit of another field may never revert what another session saved in the
 *   meantime.
 *
 * @param values  the values of the form
 * @param touched the fields that the reader typed in
 * @returns the body
 */
export function transporterUpdate(
  values: TransporterValues,
  touched: ReadonlySet<string>,
): Record<string, string | null> {
  const body: Record<string, string | null> = {};

  if (touched.has('name')) body.name = values.name;
  if (touched.has('sage_code')) body.sage_code = optional(values.sage_code);
  if (touched.has('sage_name')) body.sage_name = optional(values.sage_name);
  if (touched.has('registration_number')) {
    body.registration_number = optional(values.registration_number);
  }
  if (touched.has('vat_number')) body.vat_number = optional(values.vat_number);
  if (touched.has('address')) body.address = optional(values.address);

  return body;
}

/**
 * The body of the INSERT of a truck - the transporter and the five fields of
 * the business.
 *
 * @param transporterId the id of the transporter of the truck
 * @param values        the values of the form
 * @returns the body
 */
export function truckInsert(
  transporterId: string,
  values: TruckValues,
): Record<string, string | null> {
  return {
    transporter_id: transporterId,
    registration: values.registration,
    git_policy_number: optional(values.git_policy_number),
    git_insurer: optional(values.git_insurer),
    git_expiry: optional(values.git_expiry),
    git_contingent_expiry: optional(values.git_contingent_expiry),
  };
}

/**
 * The body of the UPDATE of a truck - the fields that the reader touched and
 * NEVER the transporter.
 *
 * @param values  the values of the form
 * @param touched the fields that the reader typed in
 * @returns the body
 */
export function truckUpdate(
  values: TruckValues,
  touched: ReadonlySet<string>,
): Record<string, string | null> {
  const body: Record<string, string | null> = {};

  if (touched.has('registration')) body.registration = values.registration;
  if (touched.has('git_policy_number')) body.git_policy_number = optional(values.git_policy_number);
  if (touched.has('git_insurer')) body.git_insurer = optional(values.git_insurer);
  if (touched.has('git_expiry')) body.git_expiry = optional(values.git_expiry);
  if (touched.has('git_contingent_expiry')) {
    body.git_contingent_expiry = optional(values.git_contingent_expiry);
  }

  return body;
}

/**
 * The body of the INSERT of a driver - the transporter and the four fields of
 * the business.
 *
 * @param transporterId the id of the transporter of the driver
 * @param values        the values of the form
 * @returns the body
 */
export function driverInsert(
  transporterId: string,
  values: DriverValues,
): Record<string, string | null> {
  return {
    transporter_id: transporterId,
    full_name: values.full_name,
    licence_number: optional(values.licence_number),
    licence_expiry: optional(values.licence_expiry),
    phone: optional(values.phone),
  };
}

/**
 * The body of the UPDATE of a driver - the fields that the reader touched and
 * NEVER the transporter.
 *
 * @param values  the values of the form
 * @param touched the fields that the reader typed in
 * @returns the body
 */
export function driverUpdate(
  values: DriverValues,
  touched: ReadonlySet<string>,
): Record<string, string | null> {
  const body: Record<string, string | null> = {};

  if (touched.has('full_name')) body.full_name = values.full_name;
  if (touched.has('licence_number')) body.licence_number = optional(values.licence_number);
  if (touched.has('licence_expiry')) body.licence_expiry = optional(values.licence_expiry);
  if (touched.has('phone')) body.phone = optional(values.phone);

  return body;
}

/**
 * The rule of the name of the transporter.
 *
 * @param values the values of the form
 * @returns the refusal, or null when the form is good
 */
export function validateTransporter(values: TransporterValues): string | null {
  if (typeof values.name !== 'string' || values.name.trim() === '') {
    return TRANSPORTER_NAME_REFUSAL;
  }

  return null;
}

/**
 * The rule of the truck - the registration and the policy number.
 *
 * THE POLICY NUMBER
 *   A policy number that holds NO ASCII letter and NO ASCII digit is refused
 *   in front of the reader: the database stores a NULL for it and the reader
 *   would never know that his policy number was thrown away.  A policy number
 *   that is BLANK is not refused: a blank is a value that may be missing.
 *
 * @param values the values of the form
 * @returns the refusal, or null when the form is good
 */
export function validateTruck(values: TruckValues): string | null {
  if (typeof values.registration !== 'string' || values.registration.trim() === '') {
    return TRUCK_REGISTRATION_REFUSAL;
  }

  const policy = values.git_policy_number;

  if (typeof policy === 'string' && policy.trim() !== '' && !/[A-Za-z0-9]/.test(policy)) {
    return POLICY_NUMBER_REFUSAL;
  }

  return null;
}

/**
 * The rule of the driver - the full name.
 *
 * @param values the values of the form
 * @returns the refusal, or null when the form is good
 */
export function validateDriver(values: DriverValues): string | null {
  if (typeof values.full_name !== 'string' || values.full_name.trim() === '') {
    return DRIVER_NAME_REFUSAL;
  }

  return null;
}

/** The window of the GIT of the next thirty days. */
export interface GitExpiryWindow {
  /** The first day of the window - today in SAST. */
  from: string;
  /** The last day of the window - the thirtieth day, inclusive. */
  to: string;
}

/**
 * The day of SAST of an instant.
 *
 * THE DAY OF THE OFFICE
 *   The window of the GIT is a window of the OFFICE and not of the browser:
 *   the day is read in Africa/Johannesburg and the browser of New York and
 *   the browser of Tokyo read the SAME window.
 *
 * @param now the instant
 * @returns the day of SAST - 'YYYY-MM-DD'
 */
function dayOfSast(now: Date): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: SAST,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const year = parts.find((part) => part.type === 'year')?.value ?? '';
  const month = parts.find((part) => part.type === 'month')?.value ?? '';
  const day = parts.find((part) => part.type === 'day')?.value ?? '';

  return `${year}-${month}-${day}`;
}

/**
 * A day of the calendar as a text of two digits.
 *
 * @param value the number of the day or of the month
 * @returns the two digits
 */
function twoDigits(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * The window of the GIT of the next thirty days.
 *
 * THE WINDOW IS INCLUSIVE
 *   The window holds today and the thirtieth day of it - and it holds them in
 *   SAST.  The thirty days are CALENDAR days: the end of a month, the end of
 *   a year and the leap day of February are counted by the calendar and not
 *   by thirty times twenty four hours.
 *
 * @param now the instant of the reader
 * @returns the first day and the last day of the window
 */
export function gitExpiryWindow(now: Date): GitExpiryWindow {
  const from = dayOfSast(now);

  // THE CALENDAR OF THE THIRTY DAYS
  //   The days of the window are counted from the midnight of the first day
  //   of it - and a day is always twenty four hours in UTC, so the calendar
  //   of the office and the calendar of the browser cannot disagree.
  const first = Date.parse(`${from}T00:00:00Z`);
  const last = new Date(first + 30 * 86_400_000);

  const to =
    `${last.getUTCFullYear()}-` +
    `${twoDigits(last.getUTCMonth() + 1)}-` +
    `${twoDigits(last.getUTCDate())}`;

  return { from, to };
}
