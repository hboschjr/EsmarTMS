// ---------------------------------------------------------------------------
// src/compliance.ts - the compliance documents of a transporter.
//
// THIS MODULE IS PURE
//   It builds the bodies of the writes, it validates what the reader typed and
//   it joins a row to the list of the folder of Storage.  It sends no request,
//   it reads no environment and it knows no element of the page.
//
// THE ROW FIRST, THE OBJECT SECOND
//   A document is a ROW of public.compliance_documents and an OBJECT of the
//   bucket onboarding-documents.  The client makes the id of the row and the
//   path of the object from that id - one path, one object, one row - and the
//   row is inserted BEFORE the object is uploaded.  An upload that fails leaves
//   a row with no object: 'Upload needed' - and never a file without a row.
//
// THE COLUMNS
//   Thirteen columns: nine that the client may send and four stamps that the
//   server owns (uploaded_by, uploaded_at, created_by, created_at).  An update
//   of the metadata sends the three editable fields ONLY when the reader
//   touched them, and it never sends the identity, the ownership, the bucket,
//   the object, a child or a stamp.
// ---------------------------------------------------------------------------

/** The columns of a compliance document. */
export const COMPLIANCE_COLUMNS =
  'id, transporter_id, vehicle_id, driver_id, document_type, expiry_date, ' +
  'bucket_id, object_name, original_filename, uploaded_by, uploaded_at, ' +
  'created_by, created_at';

/** The bucket of the compliance documents - a private bucket. */
export const COMPLIANCE_BUCKET = 'onboarding-documents';

/** The size of a file that the interface accepts - five mebibytes. */
export const MAX_FILE_BYTES = 5 * 1024 * 1024;

/** The seconds that a signed link of a file lives. */
export const SIGNED_URL_SECONDS = 60;

/** The refusal of a document type that is empty. */
export const DOCUMENT_TYPE_REFUSAL = 'The document type may not be empty.';

/** The refusal of a file that is neither a PDF nor a PNG - or that is not there. */
export const FILE_TYPE_REFUSAL = 'Choose a PDF or PNG file.';

/** The refusal of a file without a byte. */
export const FILE_EMPTY_REFUSAL = 'The file may not be empty.';

/** The refusal of a file that is bigger than five mebibytes. */
export const FILE_SIZE_REFUSAL = 'The file may be at most 5 MiB.';

/** The refusal of a day that is not a full day of the calendar. */
export const EXPIRY_REFUSAL = 'Enter the date in full, or clear the field.';

/** The refusal of a document of a truck AND of a driver. */
export const ASSOCIATION_REFUSAL = 'Choose a truck or a driver, not both.';

/** The refusal of a signed link that is not the link of the object of the row. */
export const SIGNED_URL_REFUSAL = 'The signed link of the file was refused.';

/** The refusal of an upload that was not stored at the path of the row. */
export const UPLOAD_PATH_REFUSAL = 'The file was not stored at the path of the document.';

/** The MIME types that the interface accepts - and nothing else. */
const ACCEPTED_TYPES = ['application/pdf', 'image/png'];

/** The fields of the metadata that an update may send. */
const EDITABLE_FIELDS = ['document_type', 'expiry_date', 'original_filename'] as const;

/** The values of the form of a document. */
export interface ComplianceValues {
  document_type: string;
  expiry_date: string;
  vehicle_id: string;
  driver_id: string;
  original_filename: string;
}

/** The three facts of the file of a form. */
export interface ComplianceFile {
  name: string;
  type: string;
  size: number;
}

/** The state of the file of a row. */
export type ComplianceFileState = 'available' | 'needed' | 'unknown';

/** What a retry does after the folder was listed again. */
export type RetryDecision = 'upload' | 'none' | 'relist';

/** The body of the INSERT of a document. */
export interface ComplianceInsert {
  id: string;
  transporter_id: string;
  vehicle_id: string | null;
  driver_id: string | null;
  document_type: string;
  expiry_date: string | null;
  bucket_id: string;
  object_name: string;
  original_filename: string | null;
}

/** The body of the UPDATE of the metadata of a document. */
export interface ComplianceUpdate {
  document_type?: string | null;
  expiry_date?: string | null;
  original_filename?: string | null;
}

/**
 * A value that may be blank - the blank is a NULL and never an empty text.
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
 * An id in lower case - the id of a row and the name of its object.
 *
 * @param id the id
 * @returns the id, in lower case
 */
function lowerId(id: string): string {
  return id.toLowerCase();
}

/**
 * The id of a new document - the id that the client makes from the generator
 * that the caller injects.
 *
 * @param randomUuid the generator of the uuid of the browser
 * @returns the id, in lower case
 */
export function complianceDocumentId(randomUuid: () => string): string {
  return lowerId(randomUuid());
}

/**
 * The folder of the compliance documents of a transporter.
 *
 * @param transporterId the id of the transporter
 * @returns the folder, in lower case
 */
export function complianceFolderPrefix(transporterId: string): string {
  return `transporters/${lowerId(transporterId)}/compliance`;
}

/**
 * The path of the object of a document - the id of the row is the name of the
 * object, so that one document is one object and one path.
 *
 * @param transporterId the id of the transporter
 * @param documentId    the id of the document
 * @returns the path of the object
 */
export function complianceObjectName(transporterId: string, documentId: string): string {
  return `${complianceFolderPrefix(transporterId)}/${lowerId(documentId)}`;
}

/**
 * The body of the INSERT of a document - the nine columns that the client owns.
 *
 * @param transporterId the id of the transporter
 * @param documentId    the id of the document
 * @param values        the values of the form
 * @returns the body
 */
export function complianceInsert(
  transporterId: string,
  documentId: string,
  values: ComplianceValues,
): ComplianceInsert {
  const id = lowerId(documentId);

  return {
    id,
    transporter_id: lowerId(transporterId),
    vehicle_id: optional(values.vehicle_id),
    driver_id: optional(values.driver_id),
    document_type: values.document_type,
    expiry_date: optional(values.expiry_date),
    bucket_id: COMPLIANCE_BUCKET,
    object_name: complianceObjectName(transporterId, documentId),
    original_filename: optional(values.original_filename),
  };
}

/**
 * Whether a name is one of the touched names.
 *
 * @param touched the names that the reader touched - a set or a list
 * @param name    the name of the field
 * @returns true when the field was touched
 */
function wasTouched(touched: ReadonlySet<string> | readonly string[], name: string): boolean {
  if (Array.isArray(touched)) return touched.includes(name);

  return (touched as ReadonlySet<string>).has(name);
}

/**
 * The body of the UPDATE of the metadata of a document - the touched fields of
 * the three editable ones, and nothing else.
 *
 * @param values  the values of the form
 * @param touched the fields that the reader touched
 * @returns the body
 */
export function complianceUpdate(
  values: ComplianceValues,
  touched: ReadonlySet<string> | readonly string[],
): ComplianceUpdate {
  const body: ComplianceUpdate = {};

  for (const field of EDITABLE_FIELDS) {
    if (!wasTouched(touched, field)) continue;

    const value = values[field];

    body[field] = typeof value === 'string' && value.trim() !== '' ? value : null;
  }

  return body;
}

/**
 * The refusal of the type of a document - nothing when the type is good.
 *
 * @param value the type that the reader typed
 * @returns the refusal, or null
 */
export function validateDocumentType(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return DOCUMENT_TYPE_REFUSAL;
  if (value.trim() === '') return DOCUMENT_TYPE_REFUSAL;

  return null;
}

/**
 * The refusal of the child of a document - nothing when at most one is chosen.
 *
 * @param values the vehicle and the driver of the form
 * @returns the refusal, or null
 */
export function validateAssociation(values: {
  vehicle_id: string | null | undefined;
  driver_id: string | null | undefined;
}): string | null {
  const vehicle = typeof values.vehicle_id === 'string' ? values.vehicle_id.trim() : '';
  const driver = typeof values.driver_id === 'string' ? values.driver_id.trim() : '';

  if (vehicle !== '' && driver !== '') return ASSOCIATION_REFUSAL;

  return null;
}

/**
 * The refusal of the day of the expiry - nothing when the day is good or when
 * the field was cleared on purpose.
 *
 * @param value    the text of the control
 * @param badInput whether the control of the browser carries a bad input
 * @returns the refusal, or null
 */
export function validateExpiryDate(
  value: string | null | undefined,
  badInput: boolean,
): string | null {
  if (badInput) return EXPIRY_REFUSAL;
  if (typeof value !== 'string') return EXPIRY_REFUSAL;

  const text = value.trim();

  if (text === '') return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return EXPIRY_REFUSAL;

  const year = Number(text.slice(0, 4));
  const month = Number(text.slice(5, 7));
  const day = Number(text.slice(8, 10));

  const instant = new Date(Date.UTC(year, month - 1, day));

  if (
    instant.getUTCFullYear() !== year ||
    instant.getUTCMonth() !== month - 1 ||
    instant.getUTCDate() !== day
  ) {
    return EXPIRY_REFUSAL;
  }

  return null;
}

/**
 * The refusal of the file of a document - nothing when the file is good.
 *
 * @param file the file of the form
 * @returns the refusal, or null
 */
export function validateComplianceFile(
  file: ComplianceFile | null | undefined,
): string | null {
  if (file === null || file === undefined) return FILE_TYPE_REFUSAL;
  if (!ACCEPTED_TYPES.includes(file.type)) return FILE_TYPE_REFUSAL;
  if (file.size === 0) return FILE_EMPTY_REFUSAL;
  if (file.size > MAX_FILE_BYTES) return FILE_SIZE_REFUSAL;

  return null;
}

/**
 * The first refusal of a whole form - the type, the child, the day and then
 * the file.
 *
 * @param form the values, the file and the state of the control of the day
 * @returns the refusal, or null
 */
export function validateComplianceDocument(form: {
  values: ComplianceValues;
  file: ComplianceFile | null | undefined;
  badInput: boolean;
}): string | null {
  const type = validateDocumentType(form.values.document_type);

  if (type !== null) return type;

  const association = validateAssociation(form.values);

  if (association !== null) return association;

  const expiry = validateExpiryDate(form.values.expiry_date, form.badInput);

  if (expiry !== null) return expiry;

  return validateComplianceFile(form.file);
}

/**
 * Whether the folder of a transporter is listed at all - a folder is listed
 * when the transporter has at least one row.
 *
 * @param rows the rows of the documents of the transporter
 * @returns true when the folder is listed
 */
export function shouldListTheFolder(rows: ReadonlyArray<{ object_name: string | null }>): boolean {
  return rows.length > 0;
}

/**
 * The full path of an entry of the list of a folder.
 *
 * @param folder the folder that was listed
 * @param entry  the entry of the list
 * @returns the path of the object
 */
export function objectPathOfEntry(folder: string, entry: string): string {
  if (entry === '') return folder;
  if (entry.startsWith(`${folder}/`)) return entry;

  return `${folder}/${entry}`;
}

/**
 * Whether a page of the list is the last page.
 *
 * @param page  the entries of the page
 * @param limit the limit that was asked for
 * @returns true when the page is the last one
 */
export function listPageIsLast(page: ReadonlyArray<unknown>, limit: number): boolean {
  return page.length < limit;
}

/**
 * The state of the file of a row - the join by the FULL path of the object.
 *
 * @param objectName the path of the object of the row
 * @param objects    the paths of the list of the folder, or null when the list
 *                   failed
 * @returns the state of the file
 */
export function complianceFileState(
  objectName: string,
  objects: ReadonlySet<string> | null,
): ComplianceFileState {
  if (objects === null) return 'unknown';
  if (typeof objectName !== 'string' || objectName.trim() === '') return 'needed';

  return objects.has(objectName) ? 'available' : 'needed';
}

/**
 * What a retry does once the folder was listed again.
 *
 * @param input the state of the file and whether the upload met a conflict
 * @returns the decision
 */
export function retryDecision(input: {
  state?: ComplianceFileState;
  conflict?: boolean;
}): RetryDecision {
  if (input.conflict === true) return 'relist';
  if (input.state === 'needed') return 'upload';
  if (input.state === 'available') return 'none';

  return 'relist';
}

/**
 * The options of the upload of a file - the upload NEVER overwrites an object.
 *
 * @param file the file of the form
 * @returns the options of the upload
 */
export function complianceUploadOptions(file: { type: string }): {
  contentType: string;
  upsert: false;
} {
  return { contentType: file.type, upsert: false };
}

/**
 * The refusal of a signed link of a file - nothing when the link is the signed
 * link of the object of the row.
 *
 * @param url      the answer of the signed link
 * @param expected the configured origin and the path of the object
 * @returns the refusal, or null
 */
export function signedUrlRefusal(
  url: string,
  expected: { origin: string; objectName: string },
): string | null {
  if (typeof url !== 'string' || url === '') return SIGNED_URL_REFUSAL;
  if (typeof expected?.origin !== 'string' || typeof expected?.objectName !== 'string') {
    return SIGNED_URL_REFUSAL;
  }

  let parsed: URL;

  try {
    parsed = new URL(url);
  } catch {
    return SIGNED_URL_REFUSAL;
  }

  if (parsed.protocol !== 'https:') return SIGNED_URL_REFUSAL;
  if (parsed.origin !== expected.origin) return SIGNED_URL_REFUSAL;
  if (parsed.pathname !== `/storage/v1/object/sign/${COMPLIANCE_BUCKET}/${expected.objectName}`) {
    return SIGNED_URL_REFUSAL;
  }

  return null;
}
