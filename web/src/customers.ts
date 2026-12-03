// ---------------------------------------------------------------------------
// src/customers.ts - the contract of the customers, of the contacts and of the
// checklist of the documents (UI-4b).
//
// The module is PURE: it holds the column lists, the bodies of the writes and
// the refusals of the form.  It talks to no database, it reads no window and
// it changes nothing outside itself.
//
// THE NAMES ARE THE NAMES OF THE COLUMNS
//   The values of the form speak in the names of the columns of the database
//   (name, sage_code, full_name, display_order, ...) and the body of the
//   write speaks in the very same names.
//
// THE RULES OF EVERY BODY
//   * only the business fields - id, created_by and created_at belong to the
//     server and they NEVER go out;
//   * a blank optional field goes out as a NULL;
//   * the text goes out AS IT WAS TYPED - it is never trimmed and never
//     shortened;
//   * an update carries ONLY the fields that were touched - a field that was
//     not touched is ABSENT from the body and not a NULL;
//   * an update NEVER carries customer_id - a contact and an item of the
//     checklist stay with the customer that they have.
//
// THE ORDER OF THE CHECKLIST
//   The order of the items of the checklist is a whole number of 0 or more and
//   it is NOT money: it is read with Number() and it is never rounded here.
//
// THERE IS NO DELETE
//   The database grants no Delete and this module has no body that removes a
//   row: the rows of the onboarding of a customer live for ever.
// ---------------------------------------------------------------------------

/** The nine columns of a customer. */
export const CUSTOMER_COLUMNS =
  'id, name, sage_code, sage_name, registration_number, vat_number, address, created_by, created_at';

/** The nine columns of a contact. */
export const CONTACT_COLUMNS =
  'id, customer_id, full_name, email, phone, job_title, is_primary, created_by, created_at';

/** The seven columns of an item of the checklist. */
export const POD_ITEM_COLUMNS =
  'id, customer_id, document_type, mandatory, display_order, created_by, created_at';

/** The refusal of a name of a customer that has no letter and no digit. */
export const CUSTOMER_NAME_REFUSAL = 'The name needs a letter or a digit.';

/** The refusal of a full name of a contact that is empty. */
export const CONTACT_NAME_REFUSAL = 'The full name may not be empty.';

/** The refusal of a document type that is empty. */
export const DOCUMENT_TYPE_REFUSAL = 'The document type may not be empty.';

/** The refusal of a display order that is not a whole number of 0 or more. */
export const DISPLAY_ORDER_REFUSAL = 'The display order is a whole number of 0 or more.';

/**
 * The refusal of a primary contact that is not a boolean.
 *
 * The refusal of the form is a refusal of the CLIENT: it names the field that
 * the reader has to fix and it never writes anything.
 */
const PRIMARY_REFUSAL = 'The primary contact is yes or no.';

/** The refusal of a mandatory item that is not a boolean. */
const MANDATORY_REFUSAL = 'The mandatory item is yes or no.';

/**
 * The value of a field of a form - the text that was typed, a boolean of a
 * checkbox or nothing at all.
 */
export type FieldValue = string | boolean | null | undefined;

/** The values of the form of a customer. */
export interface CustomerValues {
  name?: FieldValue;
  sage_code?: FieldValue;
  sage_name?: FieldValue;
  registration_number?: FieldValue;
  vat_number?: FieldValue;
  address?: FieldValue;
}

/** The values of the form of a contact. */
export interface ContactValues {
  full_name?: FieldValue;
  email?: FieldValue;
  phone?: FieldValue;
  job_title?: FieldValue;
  is_primary?: FieldValue;
}

/** The values of the form of an item of the checklist. */
export interface PodItemValues {
  document_type?: FieldValue;
  mandatory?: FieldValue;
  display_order?: FieldValue;
}

/** The body of a write of a customer - the six fields of the business. */
export type CustomerBody = {
  name?: string | null;
  sage_code?: string | null;
  sage_name?: string | null;
  registration_number?: string | null;
  vat_number?: string | null;
  address?: string | null;
};

/** The body of a write of a contact - the customer and the five fields. */
export type ContactBody = {
  customer_id?: string;
  full_name?: string | null;
  email?: string | null;
  phone?: string | null;
  job_title?: string | null;
  is_primary?: boolean;
};

/** The body of a write of an item of the checklist. */
export type PodItemBody = {
  customer_id?: string;
  document_type?: string | null;
  mandatory?: boolean;
  display_order?: number;
};

/**
 * The text of a field - a blank field is a NULL and a field that has text is
 * the text AS IT WAS TYPED.
 *
 * THE TEXT IS NEVER TRIMMED
 *   The text of the reader is the text of the reader: a name that was typed
 *   with spaces around it is a name with spaces around it.  Only a field that
 *   has NO text at all - an empty field and a field of spaces - is a NULL.
 *
 * @param value the value of the field
 * @returns the text, or null when the field is blank
 */
function textOf(value: FieldValue): string | null {
  if (typeof value !== 'string') return null;
  if (value.trim() === '') return null;

  return value;
}

/**
 * Whether a text has a letter or a digit.
 *
 * THE LETTERS OF EVERY ALPHABET
 *   A name of a customer is a name of a person and of a company: the letters
 *   of every alphabet count - a name of Han, of Greek or of Cyrillic is a
 *   name and not a row of signs.
 *
 * @param text the text
 * @returns true when the text has a letter or a digit
 */
function hasLetterOrDigit(text: string): boolean {
  return /[\p{L}\p{N}]/u.test(text);
}

/**
 * Whether a text is a whole number of 0 or more.
 *
 * THE ORDER IS NOT MONEY
 *   The order of the checklist is a whole number and it is read with Number():
 *   ' 1' and '1 ' are not an order, and '-1' and '1.5' are not an order
 *   either.
 *
 * @param text the text
 * @returns true when the text is a whole number of 0 or more
 */
function isWholeOrder(text: string): boolean {
  return /^\d+$/.test(text);
}

/**
 * The whole number of a text of an order - or null when the text is not an
 * order.
 *
 * @param text the text
 * @returns the number, or null when the text is not an order
 */
function orderOf(text: FieldValue): number | null {
  if (typeof text !== 'string') return null;
  if (!isWholeOrder(text)) return null;

  return Number(text);
}

/**
 * The body of the INSERT of a customer - the six fields of the business and
 * nothing else.
 *
 * @param values the values of the form
 * @returns the body
 */
export function customerInsert(values: CustomerValues): CustomerBody {
  return {
    name: textOf(values.name),
    sage_code: textOf(values.sage_code),
    sage_name: textOf(values.sage_name),
    registration_number: textOf(values.registration_number),
    vat_number: textOf(values.vat_number),
    address: textOf(values.address),
  };
}

/**
 * The body of the UPDATE of a customer - ONLY the fields that the reader
 * touched.
 *
 * @param values  the values of the form
 * @param touched the fields that the reader typed in
 * @returns the body
 */
export function customerUpdate(values: CustomerValues, touched: Set<string>): CustomerBody {
  const body: CustomerBody = {};

  if (touched.has('name')) body.name = textOf(values.name);
  if (touched.has('sage_code')) body.sage_code = textOf(values.sage_code);
  if (touched.has('sage_name')) body.sage_name = textOf(values.sage_name);
  if (touched.has('registration_number')) body.registration_number = textOf(values.registration_number);
  if (touched.has('vat_number')) body.vat_number = textOf(values.vat_number);
  if (touched.has('address')) body.address = textOf(values.address);

  return body;
}

/**
 * The body of the INSERT of a contact - the customer and the five fields of
 * the business.
 *
 * @param customerId the id of the customer
 * @param values     the values of the form
 * @returns the body
 */
export function contactInsert(customerId: string, values: ContactValues): ContactBody {
  return {
    customer_id: customerId,
    full_name: textOf(values.full_name),
    email: textOf(values.email),
    phone: textOf(values.phone),
    job_title: textOf(values.job_title),
    is_primary: values.is_primary === true,
  };
}

/**
 * The body of the UPDATE of a contact - ONLY the fields that the reader
 * touched and NEVER the customer.
 *
 * @param values  the values of the form
 * @param touched the fields that the reader typed in
 * @returns the body
 */
export function contactUpdate(values: ContactValues, touched: Set<string>): ContactBody {
  const body: ContactBody = {};

  if (touched.has('full_name')) body.full_name = textOf(values.full_name);
  if (touched.has('email')) body.email = textOf(values.email);
  if (touched.has('phone')) body.phone = textOf(values.phone);
  if (touched.has('job_title')) body.job_title = textOf(values.job_title);
  if (touched.has('is_primary')) body.is_primary = values.is_primary === true;

  return body;
}

/**
 * The body of the INSERT of an item of the checklist - the customer and the
 * three fields of the business.
 *
 * @param customerId the id of the customer
 * @param values     the values of the form
 * @returns the body
 */
export function podItemInsert(customerId: string, values: PodItemValues): PodItemBody {
  return {
    customer_id: customerId,
    document_type: textOf(values.document_type),
    mandatory: values.mandatory !== false,
    display_order: orderOf(values.display_order) ?? 0,
  };
}

/**
 * The body of the UPDATE of an item of the checklist - ONLY the fields that
 * the reader touched and NEVER the customer.
 *
 * @param values  the values of the form
 * @param touched the fields that the reader typed in
 * @returns the body
 */
export function podItemUpdate(values: PodItemValues, touched: Set<string>): PodItemBody {
  const body: PodItemBody = {};

  if (touched.has('document_type')) body.document_type = textOf(values.document_type);
  if (touched.has('mandatory')) body.mandatory = values.mandatory === true;
  if (touched.has('display_order')) body.display_order = orderOf(values.display_order) ?? 0;

  return body;
}

/**
 * The refusal of the form of a customer - the name needs a letter or a digit.
 *
 * @param values the values of the form
 * @returns the refusal, or null when the form may be saved
 */
export function validateCustomer(values: CustomerValues): string | null {
  const name = textOf(values.name);

  if (name === null || !hasLetterOrDigit(name)) return CUSTOMER_NAME_REFUSAL;

  return null;
}

/**
 * The refusal of the form of a contact - the full name may not be empty.
 *
 * @param values the values of the form
 * @returns the refusal, or null when the form may be saved
 */
export function validateContact(values: ContactValues): string | null {
  if (textOf(values.full_name) === null) return CONTACT_NAME_REFUSAL;

  if (values.is_primary !== undefined && values.is_primary !== null) {
    if (typeof values.is_primary !== 'boolean') return PRIMARY_REFUSAL;
  }

  return null;
}

/**
 * The refusal of the form of an item of the checklist - the display order is a
 * whole number of 0 or more and the document type may not be empty.
 *
 * THE ORDER OF THE CHECK IS THE ORDER OF THE FORM
 *   The order is checked FIRST: it is the field that the reader fills in with
 *   a number and a number that is not a number is refused before anything
 *   else is looked at.
 *
 * @param values the values of the form
 * @returns the refusal, or null when the form may be saved
 */
export function validatePodItem(values: PodItemValues): string | null {
  if (orderOf(values.display_order) === null) return DISPLAY_ORDER_REFUSAL;

  if (textOf(values.document_type) === null) return DOCUMENT_TYPE_REFUSAL;

  if (values.mandatory !== undefined && values.mandatory !== null) {
    if (typeof values.mandatory !== 'boolean') return MANDATORY_REFUSAL;
  }

  return null;
}

/**
 * The order of the next item of the checklist - the biggest order of the
 * checklist and one more, and 0 when the checklist is empty.
 *
 * THE ITEMS THAT ARE THERE ARE NOT RENUMBERED
 *   The order of an item that is there is its order: the checklist of a
 *   customer keeps the order that the office gave it.
 *
 * @param items the items of the checklist
 * @returns the order of the next item
 */
export function nextDisplayOrder(items: Array<{ display_order: number }>): number {
  let biggest = -1;

  for (const item of items) {
    if (item.display_order > biggest) biggest = item.display_order;
  }

  return biggest + 1;
}
