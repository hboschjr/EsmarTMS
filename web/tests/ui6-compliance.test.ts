import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

import * as roles from '../src/roles';
import { pathFor, routeFromPath } from '../src/router';

// ---------------------------------------------------------------------------
// THE COMPLIANCE DOCUMENTS OF UI-6.
//
// THE CONTRACT - THE MODULE OF THE COMPLIANCE DOCUMENTS (web/src/compliance.ts)
//
//   It is PURE: it holds the column list of the read, the id and the path of
//   an object, the two bodies of the writes, the rules of the form, the
//   decisions of the state of a file and the refusal of a signed link.  It
//   talks to no database, it reads no window and it sends no request.
//
//   THE COLUMN LIST
//     COMPLIANCE_COLUMNS    the thirteen columns of a compliance document -
//                           the nine that the client may send and the four
//                           stamps that the server owns
//
//   THE ID AND THE PATH
//     complianceDocumentId(randomUuid)      one lower-case uuid, from a
//                                           generator that the caller injects
//     complianceFolderPrefix(transporterId) 'transporters/<id>/compliance'
//     complianceObjectName(t, documentId)   the folder and the id of the
//                                           document - NEVER the filename of
//                                           the reader and NEVER an extension
//
//   THE BODIES OF THE WRITES
//     complianceInsert(transporterId, documentId, values)
//     complianceUpdate(values, touched)
//
//     THE RULES OF EVERY BODY
//       * the INSERT carries EXACTLY nine keys - the id, the transporter, the
//         two children, the type, the expiry, the bucket, the object and the
//         literal filename;
//       * the four stamps of the server (uploaded_by, uploaded_at, created_by,
//         created_at) NEVER go out: the trigger of the database owns them and
//         a client that sent them would be inventing an actor and a moment;
//       * an UPDATE carries ONLY the fields that were touched, and only among
//         document_type, expiry_date and original_filename - a field that was
//         not touched is ABSENT from the body and not a NULL, so that the edit
//         of one field may never revert what another session saved;
//       * an UPDATE NEVER carries the id, the transporter, a child, the
//         bucket, the object or a stamp: the ownership and the object of a
//         document are frozen by the database and the interface does not even
//         try;
//       * a blank optional field goes out as a NULL; a text goes out AS IT
//         WAS TYPED - it is never trimmed and never shortened;
//       * nothing of a workflow ever goes out: no status, no approval and no
//         payment.  An upload does not approve a transporter.
//
//   THE REFUSALS OF THE FORM
//     DOCUMENT_TYPE_REFUSAL   'The document type may not be empty.'
//     FILE_TYPE_REFUSAL       'Choose a PDF or PNG file.'
//     FILE_EMPTY_REFUSAL      'The file may not be empty.'
//     FILE_SIZE_REFUSAL       'The file may be at most 5 MiB.'
//     EXPIRY_REFUSAL          'Enter the date in full, or clear the field.'
//     ASSOCIATION_REFUSAL     'Choose a truck or a driver, not both.'
//     SIGNED_URL_REFUSAL      'The signed link of the file was refused.'
//
//   THE FILE RULES ARE THE RULES OF THE INTERFACE
//     The bucket of the documents carries no limit of MIME and no limit of
//     size, so nothing but the interface keeps a JPEG or a huge file out.
//     The MIME is read from File.type and NEVER guessed from the name of the
//     file: a name says what the reader called it and nothing else.
//
//   THE STATE OF THE FILE OF A ROW
//     A row is joined to the list of the folder by the FULL object path.  An
//     object that is in the list is 'available', an object that is not in the
//     list is 'needed' - and a list that FAILED is 'unknown'.  A failure of
//     the list may never be read as a missing object: a false "Upload needed"
//     would send a second upload at an object that is already there.
//
//   THE RETRY
//     A retry re-lists first: 'needed' uploads to the SAME path with
//     upsert false, 'available' sends nothing at all, 'unknown' and a
//     conflict re-list.  A conflict never licenses an overwrite.
//
//   THE SIGNED LINK
//     The link of a file is accepted only when it is https, when its origin is
//     the configured origin of Supabase and when its path is exactly the
//     signed path of this bucket and this object.  Every other answer - a
//     javascript:, a data:, a foreign origin, another path, a malformed
//     address - is refused with the SAME words, and the words never carry a
//     piece of the answer that was refused.
//
// THE CONTRACT - THE ROLES
//
//   canReadComplianceDocuments(role)   finance, administration, operations and
//                                      management
//   canWriteComplianceDocuments(role)  administration and management
//
//   The roles that get no interface (hermes, customer, transporter) read
//   nothing and write nothing, and a role that is not there is no role.
//
// THE RED OF THIS FILE
//   The module of the compliance documents does not exist at the head of the
//   branch: the load of it fails and every test that needs it fails with it.
//   The two predicates of the roles do not exist either.  The routes, the
//   landing pages, the helpers of UI-1 to UI-5 and the scans at the end of
//   the file are GREEN - they are the guard of what must NOT change.
// ---------------------------------------------------------------------------

/** The type of the module of the compliance documents. */
type ComplianceModule = typeof import('../src/compliance');

/**
 * The address of the module of the compliance documents.
 *
 * The address is a NAME and not a literal: the module is loaded WHEN A TEST
 * NEEDS IT, so that a module that is not there fails the test that wanted it
 * and leaves the other tests of this file alone - and the routes, the roles
 * and the scans at the end of the file run either way.
 */
const SPECIFIER_OF_COMPLIANCE = '../src/compliance';

/**
 * The module of the compliance documents.
 *
 * @returns the module of the compliance documents
 */
async function moduleOfCompliance(): Promise<ComplianceModule> {
  return import(/* @vite-ignore */ SPECIFIER_OF_COMPLIANCE) as Promise<ComplianceModule>;
}

/**
 * The values of the form of a document - the shape of the contract.
 *
 * The type is written here and not read from the module on purpose: the file
 * has to be readable and type-checkable while the module is not there yet, and
 * the assertions below are what pins the module to this shape.
 */
interface ComplianceValues {
  document_type: string;
  expiry_date: string;
  vehicle_id: string;
  driver_id: string;
  original_filename: string;
}

/** The file of the form of a document - the three facts of a File. */
interface ComplianceFile {
  name: string;
  type: string;
  size: number;
}

/** The id of the transporter of the tests. */
const TRANSPORTER_ID = '66666666-6666-4666-8666-000000000006';

/** The id of the truck of the tests. */
const VEHICLE_ID = '77777777-7777-4777-8777-000000000007';

/** The id of the driver of the tests. */
const DRIVER_ID = '88888888-8888-4888-8888-000000000008';

/** The id of the document of the tests. */
const DOCUMENT_ID = '99999999-9999-4999-8999-000000000009';

/** The id of the document that replaces the document of the tests. */
const OTHER_DOCUMENT_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

/** The id of a transporter whose letters are in mixed case. */
const MIXED_TRANSPORTER_ID = 'AaBbCcDd-1111-4222-8333-444444444444';

/** The folder of the compliance documents of the transporter of the tests. */
const FOLDER = `transporters/${TRANSPORTER_ID}/compliance`;

/** The object of the document of the tests. */
const OBJECT_NAME = `${FOLDER}/${DOCUMENT_ID}`;

/** The object of the document that replaces the document of the tests. */
const OTHER_OBJECT_NAME = `${FOLDER}/${OTHER_DOCUMENT_ID}`;

/** The values of a document that is complete. */
const VALUES: ComplianceValues = {
  document_type: 'E2E UI6 Roadworthy certificate',
  expiry_date: '2027-06-30',
  vehicle_id: VEHICLE_ID,
  driver_id: '',
  original_filename: 'e2e-ui6-roadworthy.pdf',
};

/**
 * The fields that NEVER go out in the INSERT of a document.
 *
 * THE NEVER-LIST OF AN INSERT
 *   The four stamps belong to the trigger of the database: a client that sent
 *   them would be inventing the actor and the moment of an upload.  The
 *   status, the approver, the moment of the approval and the payment schedule
 *   are the workflow of UI-7 and they are read only - an upload is not an
 *   approval and it never touches the money.
 */
const NEVER_SENT_IN_AN_INSERT = [
  'uploaded_by',
  'uploaded_at',
  'created_by',
  'created_at',
  'status',
  'approved_by',
  'approved_at',
  'payment_schedule',
  'payment_schedule_confirmed_by',
  'payment_schedule_confirmed_at',
];

/**
 * The fields that NEVER go out in the UPDATE of a document.
 *
 * THE NEVER-LIST OF AN UPDATE
 *   Everything of the NEVER-LIST of an insert, and the identity of the
 *   document with it: the id, the transporter, the two children, the bucket
 *   and the object are frozen by the guards of the database and the interface
 *   never sends them - not even when the reader touched the control that
 *   shows them.
 */
const NEVER_SENT_IN_AN_UPDATE = [
  'id',
  'transporter_id',
  'vehicle_id',
  'driver_id',
  'bucket_id',
  'object_name',
  ...NEVER_SENT_IN_AN_INSERT,
];

/**
 * A file of the form.
 *
 * @param name the name of the file
 * @param type the MIME of the file - what File.type says
 * @param size the size of the file in bytes
 * @returns the file
 */
function fileOf(name: string, type: string, size: number): ComplianceFile {
  return { name, type, size };
}

/**
 * The values of a document, with the given fields replaced.
 *
 * @param changes the fields that change
 * @returns the values
 */
function valuesOf(changes: Partial<ComplianceValues>): ComplianceValues {
  return { ...VALUES, ...changes };
}

// ---------------------------------------------------------------------------
// THE ROUTES - UI-6 ADDS NO ROUTE
// ---------------------------------------------------------------------------

describe('the routes of the transporters - UI-6 adds no route of its own', () => {
  it('reads the list of the transporters', () => {
    expect(routeFromPath('/transporters')).toEqual({ name: 'transporters' });
  });

  it('reads the detail of a transporter', () => {
    expect(routeFromPath(`/transporters/${TRANSPORTER_ID}`)).toEqual({
      name: 'transporter',
      id: TRANSPORTER_ID,
    });
  });

  it('reads the detail of a transporter whose uuid is in mixed case', () => {
    expect(routeFromPath(`/transporters/${MIXED_TRANSPORTER_ID}`)).toEqual({
      name: 'transporter',
      id: MIXED_TRANSPORTER_ID,
    });
  });

  it('reads the list of the GIT of the next thirty days', () => {
    expect(routeFromPath('/transporters/git-expiry')).toEqual({ name: 'git-expiry' });
  });

  it('does NOT read the list of the GIT as the uuid of a transporter', () => {
    const route = routeFromPath('/transporters/git-expiry');

    expect(route.name).toBe('git-expiry');
    expect('id' in route).toBe(false);
  });

  it('reads nothing when the uuid of a transporter is not a uuid', () => {
    expect(routeFromPath('/transporters/not-a-uuid')).toEqual({ name: 'not-found' });
  });

  it('gives the address of the list of the transporters', () => {
    expect(pathFor({ name: 'transporters' })).toBe('/transporters');
  });

  it('gives the address of the detail of a transporter', () => {
    expect(pathFor({ name: 'transporter', id: TRANSPORTER_ID })).toBe(`/transporters/${TRANSPORTER_ID}`);
  });

  it('gives the address of the list of the GIT of the next thirty days', () => {
    expect(pathFor({ name: 'git-expiry' })).toBe('/transporters/git-expiry');
  });

  it('keeps the routes of the loads and of the customers', () => {
    expect(routeFromPath('/loads')).toEqual({ name: 'loads' });
    expect(routeFromPath('/customers')).toEqual({ name: 'customers' });
    expect(pathFor({ name: 'loads' })).toBe('/loads');
    expect(pathFor({ name: 'customers' })).toBe('/customers');
  });

  it('has NO route of the compliance documents', () => {
    // E1: the documents are a SECTION of the detail of a transporter and not
    // a screen of their own - there is no address that opens them.
    expect(routeFromPath('/compliance')).toEqual({ name: 'not-found' });
    expect(routeFromPath('/compliance-documents')).toEqual({ name: 'not-found' });
    expect(routeFromPath('/transporters/compliance')).toEqual({ name: 'not-found' });
    expect(routeFromPath(`/transporters/${TRANSPORTER_ID}/compliance`)).toEqual({
      name: 'not-found',
    });
  });
});

// ---------------------------------------------------------------------------
// THE ROLES OF THE COMPLIANCE DOCUMENTS
// ---------------------------------------------------------------------------

describe('the roles of the compliance documents', () => {
  it('lets the four office roles read the metadata and open the files', () => {
    expect(roles.canReadComplianceDocuments('finance')).toBe(true);
    expect(roles.canReadComplianceDocuments('administration')).toBe(true);
    expect(roles.canReadComplianceDocuments('operations')).toBe(true);
    expect(roles.canReadComplianceDocuments('management')).toBe(true);
  });

  it('lets NO role without an interface read the compliance documents', () => {
    expect(roles.canReadComplianceDocuments('hermes')).toBe(false);
    expect(roles.canReadComplianceDocuments('customer')).toBe(false);
    expect(roles.canReadComplianceDocuments('transporter')).toBe(false);
  });

  it('gives no reader to a role that is not there', () => {
    expect(roles.canReadComplianceDocuments('')).toBe(false);
    expect(roles.canReadComplianceDocuments('   ')).toBe(false);
    expect(roles.canReadComplianceDocuments('supervisor')).toBe(false);
    expect(roles.canReadComplianceDocuments(null)).toBe(false);
    expect(roles.canReadComplianceDocuments(undefined)).toBe(false);
  });

  it('reads the role of the reader in lower case', () => {
    expect(roles.canReadComplianceDocuments('FINANCE')).toBe(true);
    expect(roles.canReadComplianceDocuments(' Management ')).toBe(true);
  });

  it('lets administration and management write the compliance documents', () => {
    expect(roles.canWriteComplianceDocuments('administration')).toBe(true);
    expect(roles.canWriteComplianceDocuments('management')).toBe(true);
  });

  it('lets finance and operations READ the compliance documents and never write them', () => {
    expect(roles.canWriteComplianceDocuments('finance')).toBe(false);
    expect(roles.canWriteComplianceDocuments('operations')).toBe(false);
  });

  it('lets NO role without an interface write the compliance documents', () => {
    expect(roles.canWriteComplianceDocuments('hermes')).toBe(false);
    expect(roles.canWriteComplianceDocuments('customer')).toBe(false);
    expect(roles.canWriteComplianceDocuments('transporter')).toBe(false);
  });

  it('gives no writer to a role that is not there', () => {
    expect(roles.canWriteComplianceDocuments('')).toBe(false);
    expect(roles.canWriteComplianceDocuments('   ')).toBe(false);
    expect(roles.canWriteComplianceDocuments('supervisor')).toBe(false);
    expect(roles.canWriteComplianceDocuments(null)).toBe(false);
    expect(roles.canWriteComplianceDocuments(undefined)).toBe(false);
  });

  it('reads the role of the writer in lower case', () => {
    expect(roles.canWriteComplianceDocuments('ADMINISTRATION')).toBe(true);
    expect(roles.canWriteComplianceDocuments(' Management ')).toBe(true);
  });

  it('never gives a write to a role that may not even read', () => {
    for (const role of ['hermes', 'customer', 'transporter', '', 'supervisor']) {
      expect(roles.canWriteComplianceDocuments(role)).toBe(false);
    }
  });
});

// ---------------------------------------------------------------------------
// THE ROLE HELPERS AND THE LANDING PAGES OF UI-1 TO UI-5 ARE UNTOUCHED
// ---------------------------------------------------------------------------

describe('the roles and the landing pages of UI-1 to UI-5', () => {
  it('lets administration and management write the transporters, the trucks and the drivers', () => {
    expect(roles.canWriteTransporters('administration')).toBe(true);
    expect(roles.canWriteTransporters('management')).toBe(true);
  });

  it('lets NOBODY else write the transporters, the trucks and the drivers', () => {
    expect(roles.canWriteTransporters('finance')).toBe(false);
    expect(roles.canWriteTransporters('operations')).toBe(false);
    expect(roles.canWriteTransporters('hermes')).toBe(false);
    expect(roles.canWriteTransporters('customer')).toBe(false);
    expect(roles.canWriteTransporters('transporter')).toBe(false);
  });

  it('lets operations ALONE read the list of the GIT of the next thirty days', () => {
    expect(roles.canReadGitExpiryList('operations')).toBe(true);
    expect(roles.canReadGitExpiryList('finance')).toBe(false);
    expect(roles.canReadGitExpiryList('administration')).toBe(false);
    expect(roles.canReadGitExpiryList('management')).toBe(false);
  });

  it('lets administration and management write the customers, the contacts and the checklist', () => {
    expect(roles.canWriteCustomers('administration')).toBe(true);
    expect(roles.canWriteCustomers('management')).toBe(true);
    expect(roles.canWriteCustomers('finance')).toBe(false);
    expect(roles.canWriteCustomers('operations')).toBe(false);
  });

  it('keeps the closing and the creation of a load with operations and management', () => {
    expect(roles.canClose('operations')).toBe(true);
    expect(roles.canClose('management')).toBe(true);
    expect(roles.canClose('finance')).toBe(false);
    expect(roles.canCreateLoad('operations')).toBe(true);
    expect(roles.canCreateLoad('management')).toBe(true);
    expect(roles.canCreateLoad('finance')).toBe(false);
    expect(roles.canCreateLoad('administration')).toBe(false);
  });

  it('keeps the matrix of the money of the legs', () => {
    expect(roles.canSeeFinancials('finance')).toBe(true);
    expect(roles.canSeeFinancials('management')).toBe(true);
    expect(roles.canSeeFinancials('operations')).toBe(true);
    expect(roles.canSeeFinancials('administration')).toBe(false);
    expect(roles.canWriteFinancials('finance')).toBe(true);
    expect(roles.canLockFinancials('finance')).toBe(true);
    expect(roles.canLockFinancials('operations')).toBe(false);
  });

  it('keeps the history of the GIT overrides and the grant of an override', () => {
    expect(roles.canReadOverrideHistory('finance')).toBe(true);
    expect(roles.canReadOverrideHistory('administration')).toBe(true);
    expect(roles.canReadOverrideHistory('operations')).toBe(true);
    expect(roles.canReadOverrideHistory('management')).toBe(true);
    expect(roles.canCreateOverride('management')).toBe(true);
    expect(roles.canCreateOverride('operations')).toBe(false);
    expect(roles.canCreateOverride('finance')).toBe(false);
  });

  it('gives the loads to the four office roles and no screen to anybody else', () => {
    expect(roles.routeFor({ role: 'finance', active: true })).toBe('loads');
    expect(roles.routeFor({ role: 'administration', active: true })).toBe('loads');
    expect(roles.routeFor({ role: 'operations', active: true })).toBe('loads');
    expect(roles.routeFor({ role: 'management', active: true })).toBe('loads');
    expect(roles.routeFor({ role: 'hermes', active: true })).toBe('no-access');
    expect(roles.routeFor({ role: 'customer', active: true })).toBe('no-access');
    expect(roles.routeFor({ role: 'transporter', active: true })).toBe('no-access');
    expect(roles.routeFor({ role: 'operations', active: false })).toBe('no-access');
    expect(roles.routeFor(null)).toBe('no-access');
  });

  it('lands administration on the customers and the other three office roles on the loads', () => {
    expect(roles.landingPathFor({ role: 'administration', active: true })).toBe('/customers');
    expect(roles.landingPathFor({ role: 'finance', active: true })).toBe('/loads');
    expect(roles.landingPathFor({ role: 'operations', active: true })).toBe('/loads');
    expect(roles.landingPathFor({ role: 'management', active: true })).toBe('/loads');
  });

  it('lands a user without a usable row of app_users on no-access', () => {
    expect(roles.landingPathFor({ role: 'hermes', active: true })).toBe('/no-access');
    expect(roles.landingPathFor({ role: 'customer', active: true })).toBe('/no-access');
    expect(roles.landingPathFor({ role: 'transporter', active: true })).toBe('/no-access');
    expect(roles.landingPathFor({ role: 'operations', active: false })).toBe('/no-access');
    expect(roles.landingPathFor(null)).toBe('/no-access');
  });
});

// ---------------------------------------------------------------------------
// THE COLUMN LIST AND THE CONSTANTS OF UI-6
// ---------------------------------------------------------------------------

describe('the column list and the constants of UI-6', () => {
  it('reads the thirteen columns of a compliance document', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.COMPLIANCE_COLUMNS).toBe(
      'id, transporter_id, vehicle_id, driver_id, document_type, expiry_date, ' +
        'bucket_id, object_name, original_filename, uploaded_by, uploaded_at, ' +
        'created_by, created_at',
    );
  });

  it('reads the thirteen columns and no more', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.COMPLIANCE_COLUMNS.split(', ').length).toBe(13);
  });

  it('reads the four stamps that the server owns', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.COMPLIANCE_COLUMNS).toContain('uploaded_by');
    expect(compliance.COMPLIANCE_COLUMNS).toContain('uploaded_at');
    expect(compliance.COMPLIANCE_COLUMNS).toContain('created_by');
    expect(compliance.COMPLIANCE_COLUMNS).toContain('created_at');
  });

  it('reads NO field of a workflow and no field of the money', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.COMPLIANCE_COLUMNS).not.toContain('status');
    expect(compliance.COMPLIANCE_COLUMNS).not.toContain('approved_by');
    expect(compliance.COMPLIANCE_COLUMNS).not.toContain('approved_at');
    expect(compliance.COMPLIANCE_COLUMNS).not.toContain('payment_schedule');
    expect(compliance.COMPLIANCE_COLUMNS).not.toContain('git_');
  });

  it('names the bucket of the documents', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.COMPLIANCE_BUCKET).toBe('onboarding-documents');
  });

  it('limits a file to five mebibytes', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.MAX_FILE_BYTES).toBe(5 * 1024 * 1024);
    expect(compliance.MAX_FILE_BYTES).toBe(5_242_880);
  });

  it('mints a signed link for sixty seconds', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.SIGNED_URL_SECONDS).toBe(60);
  });

  it('names the refusal of the document type', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.DOCUMENT_TYPE_REFUSAL).toBe('The document type may not be empty.');
  });

  it('names the refusal of the type of the file', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.FILE_TYPE_REFUSAL).toBe('Choose a PDF or PNG file.');
  });

  it('names the refusal of an empty file', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.FILE_EMPTY_REFUSAL).toBe('The file may not be empty.');
  });

  it('names the refusal of a file that is too big', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.FILE_SIZE_REFUSAL).toBe('The file may be at most 5 MiB.');
  });

  it('names the refusal of a day that was typed in half', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.EXPIRY_REFUSAL).toBe('Enter the date in full, or clear the field.');
  });

  it('names the refusal of two children', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.ASSOCIATION_REFUSAL).toBe('Choose a truck or a driver, not both.');
  });

  it('names the refusal of a signed link', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.SIGNED_URL_REFUSAL).toBe('The signed link of the file was refused.');
  });
});

// ---------------------------------------------------------------------------
// THE ID AND THE PATH OF A DOCUMENT
// ---------------------------------------------------------------------------

describe('complianceDocumentId - the id of a document', () => {
  it('takes the uuid of the generator that the caller injects', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.complianceDocumentId(() => DOCUMENT_ID)).toBe(DOCUMENT_ID);
  });

  it('lower-cases the uuid of the generator', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.complianceDocumentId(() => DOCUMENT_ID.toUpperCase())).toBe(DOCUMENT_ID);
  });

  it('lower-cases a uuid whose letters are in mixed case', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.complianceDocumentId(() => 'AaBbCcDd-1111-4222-8333-444444444444')).toBe(
      'aabbccdd-1111-4222-8333-444444444444',
    );
  });

  it('is deterministic - the same generator gives the same id', async () => {
    const compliance = await moduleOfCompliance();
    const generator = (): string => DOCUMENT_ID;

    expect(compliance.complianceDocumentId(generator)).toBe(
      compliance.complianceDocumentId(generator),
    );
  });

  it('gives a replacement a fresh id', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.complianceDocumentId(() => OTHER_DOCUMENT_ID)).not.toBe(
      compliance.complianceDocumentId(() => DOCUMENT_ID),
    );
  });
});

describe('complianceFolderPrefix - the folder of the documents of a transporter', () => {
  it('is the canonical folder of the compliance documents', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.complianceFolderPrefix(TRANSPORTER_ID)).toBe(FOLDER);
  });

  it('lower-cases the id of the transporter', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.complianceFolderPrefix(TRANSPORTER_ID.toUpperCase())).toBe(FOLDER);
    expect(compliance.complianceFolderPrefix(MIXED_TRANSPORTER_ID)).toBe(
      'transporters/aabbccdd-1111-4222-8333-444444444444/compliance',
    );
  });

  it('carries no slash at its end', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.complianceFolderPrefix(TRANSPORTER_ID).endsWith('/')).toBe(false);
  });
});

describe('complianceObjectName - the object of a document', () => {
  it('is the folder of the transporter and the id of the document', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.complianceObjectName(TRANSPORTER_ID, DOCUMENT_ID)).toBe(OBJECT_NAME);
  });

  it('lower-cases both ids', async () => {
    const compliance = await moduleOfCompliance();
    const name = compliance.complianceObjectName(
      TRANSPORTER_ID.toUpperCase(),
      DOCUMENT_ID.toUpperCase(),
    );

    expect(name).toBe(OBJECT_NAME);
    expect(name).toBe(name.toLowerCase());
  });

  it('ends with the id of the document, so that the path is consistent with the id', async () => {
    const compliance = await moduleOfCompliance();
    const id = compliance.complianceDocumentId(() => DOCUMENT_ID.toUpperCase());
    const name = compliance.complianceObjectName(MIXED_TRANSPORTER_ID, id);

    expect(name.endsWith(`/${id}`)).toBe(true);
    expect(name.startsWith(compliance.complianceFolderPrefix(MIXED_TRANSPORTER_ID))).toBe(true);
  });

  it('never carries the name of the file of the reader and never an extension', async () => {
    const compliance = await moduleOfCompliance();
    const name = compliance.complianceObjectName(TRANSPORTER_ID, DOCUMENT_ID);

    expect(name).not.toContain('e2e-ui6');
    expect(name).not.toContain('.pdf');
    expect(name).not.toContain('.png');
    expect(name).not.toContain('.');
  });
});

// ---------------------------------------------------------------------------
// THE BODY OF THE INSERT OF A DOCUMENT
// ---------------------------------------------------------------------------

describe('complianceInsert - the INSERT of a document', () => {
  it('sends the nine fields of the document and nothing else', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.complianceInsert(TRANSPORTER_ID, DOCUMENT_ID, VALUES)).toEqual({
      id: DOCUMENT_ID,
      transporter_id: TRANSPORTER_ID,
      vehicle_id: VEHICLE_ID,
      driver_id: null,
      document_type: 'E2E UI6 Roadworthy certificate',
      expiry_date: '2027-06-30',
      bucket_id: 'onboarding-documents',
      object_name: OBJECT_NAME,
      original_filename: 'e2e-ui6-roadworthy.pdf',
    });
  });

  it('sends exactly nine keys', async () => {
    const compliance = await moduleOfCompliance();
    const body = compliance.complianceInsert(TRANSPORTER_ID, DOCUMENT_ID, VALUES);

    expect(Object.keys(body).sort()).toEqual([
      'bucket_id',
      'document_type',
      'driver_id',
      'expiry_date',
      'id',
      'object_name',
      'original_filename',
      'transporter_id',
      'vehicle_id',
    ]);
  });

  it('never sends the fields that belong to the server', async () => {
    const compliance = await moduleOfCompliance();
    const values = {
      ...VALUES,
      uploaded_by: 'aaaaaaaa-0000-4000-8000-000000000001',
      uploaded_at: '2026-12-04T07:00:00.000Z',
      created_by: 'aaaaaaaa-0000-4000-8000-000000000001',
      created_at: '2026-12-04T07:00:00.000Z',
      status: 'approved',
      approved_by: 'aaaaaaaa-0000-4000-8000-000000000001',
      approved_at: '2026-12-04T07:00:00.000Z',
      payment_schedule: 'E2E UI6 Schedule',
      payment_schedule_confirmed_by: 'aaaaaaaa-0000-4000-8000-000000000001',
      payment_schedule_confirmed_at: '2026-12-04T07:00:00.000Z',
    } as unknown as ComplianceValues;

    const body = compliance.complianceInsert(TRANSPORTER_ID, DOCUMENT_ID, values);

    for (const field of NEVER_SENT_IN_AN_INSERT) {
      expect(Object.keys(body)).not.toContain(field);
    }
  });

  it('sends the bucket of the documents and never another bucket', async () => {
    const compliance = await moduleOfCompliance();
    const body = compliance.complianceInsert(TRANSPORTER_ID, DOCUMENT_ID, VALUES);

    expect(body.bucket_id).toBe('onboarding-documents');
    expect(body.bucket_id).toBe(compliance.COMPLIANCE_BUCKET);
  });

  it('sends the object of the canonical path of the document', async () => {
    const compliance = await moduleOfCompliance();
    const body = compliance.complianceInsert(TRANSPORTER_ID, DOCUMENT_ID, VALUES);

    expect(body.object_name).toBe(OBJECT_NAME);
    expect(body.object_name).toBe(compliance.complianceObjectName(TRANSPORTER_ID, DOCUMENT_ID));
  });

  it('sends a blank child as a NULL', async () => {
    const compliance = await moduleOfCompliance();

    expect(
      compliance.complianceInsert(
        TRANSPORTER_ID,
        DOCUMENT_ID,
        valuesOf({ vehicle_id: '', driver_id: '' }),
      ),
    ).toEqual({
      id: DOCUMENT_ID,
      transporter_id: TRANSPORTER_ID,
      vehicle_id: null,
      driver_id: null,
      document_type: 'E2E UI6 Roadworthy certificate',
      expiry_date: '2027-06-30',
      bucket_id: 'onboarding-documents',
      object_name: OBJECT_NAME,
      original_filename: 'e2e-ui6-roadworthy.pdf',
    });
  });

  it('sends a driver as the child of the document and no truck', async () => {
    const compliance = await moduleOfCompliance();
    const body = compliance.complianceInsert(
      TRANSPORTER_ID,
      DOCUMENT_ID,
      valuesOf({ vehicle_id: '', driver_id: DRIVER_ID }),
    );

    expect(body.vehicle_id).toBeNull();
    expect(body.driver_id).toBe(DRIVER_ID);
  });

  it('sends a blank expiry as a NULL', async () => {
    const compliance = await moduleOfCompliance();
    const body = compliance.complianceInsert(
      TRANSPORTER_ID,
      DOCUMENT_ID,
      valuesOf({ expiry_date: '' }),
    );

    expect(body.expiry_date).toBeNull();
  });

  it('sends the text as it was typed', async () => {
    const compliance = await moduleOfCompliance();
    const body = compliance.complianceInsert(
      TRANSPORTER_ID,
      DOCUMENT_ID,
      valuesOf({
        document_type: '  E2E UI6 Roadworthy certificate  ',
        original_filename: '  e2e-ui6-roadworthy.pdf  ',
      }),
    );

    expect(body.document_type).toBe('  E2E UI6 Roadworthy certificate  ');
    expect(body.original_filename).toBe('  e2e-ui6-roadworthy.pdf  ');
  });

  it('sends the filename of the reader literally - no basename and no markup', async () => {
    const compliance = await moduleOfCompliance();
    const filename = 'e2e-ui6-<img src=x onerror=alert(1)> & "quoted".pdf';
    const body = compliance.complianceInsert(
      TRANSPORTER_ID,
      DOCUMENT_ID,
      valuesOf({ original_filename: filename }),
    );

    expect(body.original_filename).toBe(filename);
  });

  it('sends an id and a path in upper case as lower case', async () => {
    const compliance = await moduleOfCompliance();
    const body = compliance.complianceInsert(
      TRANSPORTER_ID.toUpperCase(),
      DOCUMENT_ID.toUpperCase(),
      VALUES,
    );

    expect(body.id).toBe(DOCUMENT_ID);
    expect(body.object_name).toBe(OBJECT_NAME);
    expect(body.object_name.endsWith(`/${body.id}`)).toBe(true);
  });

  it('sends an id and a path in mixed case as lower case', async () => {
    const compliance = await moduleOfCompliance();
    const id = 'AaBbCcDd-1111-4222-8333-444444444444';
    const body = compliance.complianceInsert(MIXED_TRANSPORTER_ID, id, VALUES);

    expect(body.id).toBe('aabbccdd-1111-4222-8333-444444444444');
    expect(body.object_name).toBe(
      'transporters/aabbccdd-1111-4222-8333-444444444444/compliance/' +
        'aabbccdd-1111-4222-8333-444444444444',
    );
  });

  it('never carries the name of the file in the object', async () => {
    const compliance = await moduleOfCompliance();
    const body = compliance.complianceInsert(
      TRANSPORTER_ID,
      DOCUMENT_ID,
      valuesOf({ original_filename: 'e2e-ui6-roadworthy.pdf' }),
    );

    expect(body.object_name).not.toContain('e2e-ui6-roadworthy');
    expect(body.object_name).not.toContain('.pdf');
  });
});

// ---------------------------------------------------------------------------
// THE BODY OF THE UPDATE OF THE METADATA OF A DOCUMENT
// ---------------------------------------------------------------------------

describe('complianceUpdate - the UPDATE of the metadata of a document', () => {
  it('sends only the fields that the reader touched', async () => {
    const compliance = await moduleOfCompliance();

    expect(
      compliance.complianceUpdate(
        valuesOf({ document_type: 'E2E UI6 Roadworthy certificate RENAMED' }),
        new Set(['document_type']),
      ),
    ).toEqual({ document_type: 'E2E UI6 Roadworthy certificate RENAMED' });
  });

  it('sends an untouched field as ABSENT and not as a NULL', async () => {
    const compliance = await moduleOfCompliance();
    const body = compliance.complianceUpdate(valuesOf({ document_type: 'E2E UI6 Changed' }), new Set(['document_type']));

    expect(Object.keys(body)).not.toContain('expiry_date');
    expect(Object.keys(body)).not.toContain('original_filename');
    expect(body.expiry_date).toBeUndefined();
    expect(body.original_filename).toBeUndefined();
  });

  it('sends the three editable fields when the reader touched the three of them', async () => {
    const compliance = await moduleOfCompliance();

    expect(
      compliance.complianceUpdate(
        valuesOf({
          document_type: 'E2E UI6 Public liability',
          expiry_date: '2028-01-31',
          original_filename: 'e2e-ui6-public-liability.png',
        }),
        new Set(['document_type', 'expiry_date', 'original_filename']),
      ),
    ).toEqual({
      document_type: 'E2E UI6 Public liability',
      expiry_date: '2028-01-31',
      original_filename: 'e2e-ui6-public-liability.png',
    });
  });

  it('takes the touched fields from a list as well as from a set', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.complianceUpdate(valuesOf({ expiry_date: '2028-01-31' }), ['expiry_date'])).toEqual(
      { expiry_date: '2028-01-31' },
    );
  });

  it('sends no field at all when the reader touched none', async () => {
    const compliance = await moduleOfCompliance();
    const body = compliance.complianceUpdate(VALUES, new Set<string>());

    expect(body).toEqual({});
    expect(Object.keys(body).length).toBe(0);
  });

  it('sends the clear of the expiry as a NULL', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.complianceUpdate(valuesOf({ expiry_date: '' }), new Set(['expiry_date']))).toEqual({
      expiry_date: null,
    });
  });

  it('sends the clear of the filename as a NULL', async () => {
    const compliance = await moduleOfCompliance();

    expect(
      compliance.complianceUpdate(valuesOf({ original_filename: '' }), new Set(['original_filename'])),
    ).toEqual({ original_filename: null });
  });

  it('sends the text of an edited field as it was typed', async () => {
    const compliance = await moduleOfCompliance();
    const body = compliance.complianceUpdate(
      valuesOf({ document_type: '  E2E UI6 Roadworthy certificate  ' }),
      new Set(['document_type']),
    );

    expect(body.document_type).toBe('  E2E UI6 Roadworthy certificate  ');
  });

  it('never sends the identity, the ownership, the bucket, the object or a stamp', async () => {
    const compliance = await moduleOfCompliance();
    const values = {
      ...VALUES,
      id: DOCUMENT_ID,
      transporter_id: TRANSPORTER_ID,
      bucket_id: 'onboarding-documents',
      object_name: OBJECT_NAME,
      uploaded_by: 'aaaaaaaa-0000-4000-8000-000000000001',
      uploaded_at: '2026-12-04T07:00:00.000Z',
      created_by: 'aaaaaaaa-0000-4000-8000-000000000001',
      created_at: '2026-12-04T07:00:00.000Z',
      status: 'approved',
      approved_by: 'aaaaaaaa-0000-4000-8000-000000000001',
      approved_at: '2026-12-04T07:00:00.000Z',
      payment_schedule: 'E2E UI6 Schedule',
      payment_schedule_confirmed_by: 'aaaaaaaa-0000-4000-8000-000000000001',
      payment_schedule_confirmed_at: '2026-12-04T07:00:00.000Z',
    } as unknown as ComplianceValues;

    const body = compliance.complianceUpdate(values, new Set(['document_type']));

    for (const field of NEVER_SENT_IN_AN_UPDATE) {
      expect(Object.keys(body)).not.toContain(field);
    }
  });

  it('never sends a child of the document - not even when the reader touched it', async () => {
    const compliance = await moduleOfCompliance();
    const body = compliance.complianceUpdate(
      valuesOf({ vehicle_id: VEHICLE_ID, driver_id: DRIVER_ID }),
      new Set(['vehicle_id', 'driver_id', 'document_type']),
    );

    expect(body).toEqual({ document_type: VALUES.document_type });
    expect(Object.keys(body)).not.toContain('vehicle_id');
    expect(Object.keys(body)).not.toContain('driver_id');
  });

  it('never sends the transporter, the bucket or the object - not even when the reader touched them', async () => {
    const compliance = await moduleOfCompliance();
    const body = compliance.complianceUpdate(VALUES, [
      'transporter_id',
      'bucket_id',
      'object_name',
      'id',
      'uploaded_by',
      'uploaded_at',
      'created_by',
      'created_at',
      'expiry_date',
    ]);

    expect(body).toEqual({ expiry_date: '2027-06-30' });
  });
});

// ---------------------------------------------------------------------------
// THE REPLACEMENT OF A DOCUMENT - A NEW ROW AND A NEW OBJECT
// ---------------------------------------------------------------------------

describe('the replacement of a document', () => {
  it('gives the replacement a fresh id and a fresh object path', async () => {
    const compliance = await moduleOfCompliance();
    const first = compliance.complianceInsert(
      TRANSPORTER_ID,
      DOCUMENT_ID,
      valuesOf({ original_filename: 'e2e-ui6-old.pdf' }),
    );
    const second = compliance.complianceInsert(
      TRANSPORTER_ID,
      OTHER_DOCUMENT_ID,
      valuesOf({ original_filename: 'e2e-ui6-new.pdf' }),
    );

    expect(second.id).not.toBe(first.id);
    expect(second.object_name).not.toBe(first.object_name);
    expect(second.object_name).toBe(OTHER_OBJECT_NAME);
  });

  it('never mutates the row that it replaces', async () => {
    const compliance = await moduleOfCompliance();
    const first = compliance.complianceInsert(
      TRANSPORTER_ID,
      DOCUMENT_ID,
      valuesOf({ original_filename: 'e2e-ui6-old.pdf' }),
    );
    const before = { ...first };

    compliance.complianceInsert(
      TRANSPORTER_ID,
      OTHER_DOCUMENT_ID,
      valuesOf({ original_filename: 'e2e-ui6-new.pdf' }),
    );

    expect(first).toEqual(before);
    expect(first.object_name).toBe(OBJECT_NAME);
  });

  it('carries no marker of a supersession - there is no such column', async () => {
    const compliance = await moduleOfCompliance();
    const body = compliance.complianceInsert(
      TRANSPORTER_ID,
      OTHER_DOCUMENT_ID,
      valuesOf({ original_filename: 'e2e-ui6-new.pdf' }),
    );

    expect(Object.keys(body).sort()).toEqual([
      'bucket_id',
      'document_type',
      'driver_id',
      'expiry_date',
      'id',
      'object_name',
      'original_filename',
      'transporter_id',
      'vehicle_id',
    ]);
    expect(Object.keys(body)).not.toContain('replaces');
    expect(Object.keys(body)).not.toContain('superseded_by');
    expect(Object.keys(body)).not.toContain('replaces_id');
  });

  it('stores the filename of the NEW file and never the old one', async () => {
    const compliance = await moduleOfCompliance();
    const body = compliance.complianceInsert(
      TRANSPORTER_ID,
      OTHER_DOCUMENT_ID,
      valuesOf({ original_filename: 'e2e-ui6-new.pdf' }),
    );

    expect(body.original_filename).toBe('e2e-ui6-new.pdf');
    expect(body.original_filename).not.toBe('e2e-ui6-old.pdf');
  });
});

// ---------------------------------------------------------------------------
// THE REFUSAL OF THE DOCUMENT TYPE
// ---------------------------------------------------------------------------

describe('validateDocumentType - the type of the document', () => {
  it('refuses a type that is empty', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.validateDocumentType('')).toBe(compliance.DOCUMENT_TYPE_REFUSAL);
    expect(compliance.validateDocumentType('')).toBe('The document type may not be empty.');
  });

  it('refuses a type that is only spaces', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.validateDocumentType(' ')).toBe('The document type may not be empty.');
    expect(compliance.validateDocumentType('   ')).toBe('The document type may not be empty.');
    expect(compliance.validateDocumentType('\t\n ')).toBe('The document type may not be empty.');
  });

  it('accepts a type that has a letter or a digit', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.validateDocumentType('E2E UI6 Roadworthy certificate')).toBeNull();
    expect(compliance.validateDocumentType('1')).toBeNull();
  });

  it('accepts a type that has spaces around it - the text is not trimmed', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.validateDocumentType('  E2E UI6 Roadworthy certificate  ')).toBeNull();
  });

  it('invents no taxonomy - any nonblank text is a type', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.validateDocumentType('E2E UI6 <b>anything</b> & "quoted"')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// THE REFUSAL OF THE ASSOCIATION
// ---------------------------------------------------------------------------

describe('validateAssociation - the child of the document', () => {
  it('accepts a document of the transporter with no child', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.validateAssociation({ vehicle_id: '', driver_id: '' })).toBeNull();
  });

  it('accepts a document of one truck', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.validateAssociation({ vehicle_id: VEHICLE_ID, driver_id: '' })).toBeNull();
  });

  it('accepts a document of one driver', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.validateAssociation({ vehicle_id: '', driver_id: DRIVER_ID })).toBeNull();
  });

  it('refuses a document of a truck AND of a driver', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.validateAssociation({ vehicle_id: VEHICLE_ID, driver_id: DRIVER_ID })).toBe(
      compliance.ASSOCIATION_REFUSAL,
    );
    expect(compliance.validateAssociation({ vehicle_id: VEHICLE_ID, driver_id: DRIVER_ID })).toBe(
      'Choose a truck or a driver, not both.',
    );
  });

  it('reads a blank string as no child', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.validateAssociation({ vehicle_id: '   ', driver_id: '   ' })).toBeNull();
    expect(compliance.validateAssociation({ vehicle_id: VEHICLE_ID, driver_id: '   ' })).toBeNull();
    expect(compliance.validateAssociation({ vehicle_id: '   ', driver_id: DRIVER_ID })).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// THE REFUSAL OF THE EXPIRY
// ---------------------------------------------------------------------------

describe('validateExpiryDate - the expiry of the document', () => {
  it('accepts a day that was cleared on purpose', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.validateExpiryDate('', false)).toBeNull();
  });

  it('accepts a full day of the calendar', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.validateExpiryDate('2027-06-30', false)).toBeNull();
    expect(compliance.validateExpiryDate('2028-02-29', false)).toBeNull();
  });

  it('refuses a day when the control of the browser carries the bad input', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.validateExpiryDate('', true)).toBe(compliance.EXPIRY_REFUSAL);
    expect(compliance.validateExpiryDate('2027-06-30', true)).toBe(compliance.EXPIRY_REFUSAL);
    expect(compliance.validateExpiryDate('', true)).toBe(
      'Enter the date in full, or clear the field.',
    );
  });

  it('refuses a day that was typed in half', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.validateExpiryDate('2026-1-30', false)).toBe(compliance.EXPIRY_REFUSAL);
    expect(compliance.validateExpiryDate('2027-06', false)).toBe(compliance.EXPIRY_REFUSAL);
    expect(compliance.validateExpiryDate('2027', false)).toBe(compliance.EXPIRY_REFUSAL);
  });

  it('refuses a day that is not written as YYYY-MM-DD', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.validateExpiryDate('30-06-2027', false)).toBe(compliance.EXPIRY_REFUSAL);
    expect(compliance.validateExpiryDate('2027/06/30', false)).toBe(compliance.EXPIRY_REFUSAL);
    expect(compliance.validateExpiryDate('2027-06-30T00:00:00Z', false)).toBe(
      compliance.EXPIRY_REFUSAL,
    );
    expect(compliance.validateExpiryDate('not a day', false)).toBe(compliance.EXPIRY_REFUSAL);
  });

  it('refuses a day that the calendar does not have', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.validateExpiryDate('2027-02-29', false)).toBe(compliance.EXPIRY_REFUSAL);
    expect(compliance.validateExpiryDate('2027-02-30', false)).toBe(compliance.EXPIRY_REFUSAL);
    expect(compliance.validateExpiryDate('2027-06-31', false)).toBe(compliance.EXPIRY_REFUSAL);
    expect(compliance.validateExpiryDate('2027-13-01', false)).toBe(compliance.EXPIRY_REFUSAL);
  });

  it('says nothing about the day when it is blank and the control is clean', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.validateExpiryDate('', false)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// THE REFUSALS OF THE FILE
// ---------------------------------------------------------------------------

describe('validateComplianceFile - the file of the document', () => {
  it('refuses a file that is not there', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.validateComplianceFile(null)).toBe(compliance.FILE_TYPE_REFUSAL);
    expect(compliance.validateComplianceFile(undefined)).toBe(compliance.FILE_TYPE_REFUSAL);
  });

  it('accepts a PDF and a PNG', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.validateComplianceFile(fileOf('e2e-ui6-a.pdf', 'application/pdf', 1024))).toBeNull();
    expect(compliance.validateComplianceFile(fileOf('e2e-ui6-a.png', 'image/png', 1024))).toBeNull();
  });

  it('refuses a MIME that is neither a PDF nor a PNG', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.validateComplianceFile(fileOf('e2e-ui6-a.jpg', 'image/jpeg', 1024))).toBe(
      compliance.FILE_TYPE_REFUSAL,
    );
    expect(compliance.validateComplianceFile(fileOf('e2e-ui6-a.txt', 'text/plain', 1024))).toBe(
      compliance.FILE_TYPE_REFUSAL,
    );
    expect(compliance.validateComplianceFile(fileOf('e2e-ui6-a.pdf', 'application/x-pdf', 1024))).toBe(
      compliance.FILE_TYPE_REFUSAL,
    );
  });

  it('refuses a MIME that is not exactly the MIME of a PDF or of a PNG', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.validateComplianceFile(fileOf('e2e-ui6-a.pdf', 'application/pdf ', 1024))).toBe(
      compliance.FILE_TYPE_REFUSAL,
    );
    expect(compliance.validateComplianceFile(fileOf('e2e-ui6-a.pdf', ' application/pdf', 1024))).toBe(
      compliance.FILE_TYPE_REFUSAL,
    );
    expect(compliance.validateComplianceFile(fileOf('e2e-ui6-a.png', 'IMAGE/PNG', 1024))).toBe(
      compliance.FILE_TYPE_REFUSAL,
    );
    expect(compliance.validateComplianceFile(fileOf('e2e-ui6-a.pdf', '', 1024))).toBe(
      compliance.FILE_TYPE_REFUSAL,
    );
  });

  it('never guesses the MIME from the name of the file', async () => {
    const compliance = await moduleOfCompliance();

    // A name says what the reader called the file and nothing else.
    expect(compliance.validateComplianceFile(fileOf('e2e-ui6-a.pdf', 'text/plain', 1024))).toBe(
      compliance.FILE_TYPE_REFUSAL,
    );
    expect(compliance.validateComplianceFile(fileOf('e2e-ui6-a.txt', 'application/pdf', 1024))).toBeNull();
    expect(compliance.validateComplianceFile(fileOf('e2e-ui6-a', 'image/png', 1024))).toBeNull();
  });

  it('refuses a file of zero bytes', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.validateComplianceFile(fileOf('e2e-ui6-a.pdf', 'application/pdf', 0))).toBe(
      compliance.FILE_EMPTY_REFUSAL,
    );
    expect(compliance.validateComplianceFile(fileOf('e2e-ui6-a.png', 'image/png', 0))).toBe(
      'The file may not be empty.',
    );
  });

  it('refuses the type before it refuses the emptiness', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.validateComplianceFile(fileOf('e2e-ui6-a.jpg', 'image/jpeg', 0))).toBe(
      compliance.FILE_TYPE_REFUSAL,
    );
  });

  it('accepts a file of exactly five mebibytes', async () => {
    const compliance = await moduleOfCompliance();

    expect(
      compliance.validateComplianceFile(
        fileOf('e2e-ui6-a.pdf', 'application/pdf', compliance.MAX_FILE_BYTES),
      ),
    ).toBeNull();
  });

  it('refuses a file of one byte more than five mebibytes', async () => {
    const compliance = await moduleOfCompliance();

    expect(
      compliance.validateComplianceFile(
        fileOf('e2e-ui6-a.pdf', 'application/pdf', compliance.MAX_FILE_BYTES + 1),
      ),
    ).toBe(compliance.FILE_SIZE_REFUSAL);
    expect(
      compliance.validateComplianceFile(
        fileOf('e2e-ui6-a.png', 'image/png', compliance.MAX_FILE_BYTES + 1),
      ),
    ).toBe('The file may be at most 5 MiB.');
  });

  it('accepts a file of one byte', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.validateComplianceFile(fileOf('e2e-ui6-a.pdf', 'application/pdf', 1))).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// THE ORDER OF THE REFUSALS OF THE WHOLE FORM
// ---------------------------------------------------------------------------

describe('validateComplianceDocument - the order of the refusals', () => {
  it('says nothing when the whole form is good', async () => {
    const compliance = await moduleOfCompliance();

    expect(
      compliance.validateComplianceDocument({
        values: VALUES,
        file: fileOf('e2e-ui6-a.pdf', 'application/pdf', 1024),
        badInput: false,
      }),
    ).toBeNull();
  });

  it('refuses the document type before anything else', async () => {
    const compliance = await moduleOfCompliance();

    expect(
      compliance.validateComplianceDocument({
        values: valuesOf({
          document_type: '   ',
          vehicle_id: VEHICLE_ID,
          driver_id: DRIVER_ID,
          expiry_date: 'not a day',
        }),
        file: fileOf('e2e-ui6-a.jpg', 'image/jpeg', 0),
        badInput: true,
      }),
    ).toBe(compliance.DOCUMENT_TYPE_REFUSAL);
  });

  it('refuses the association before the expiry and before the file', async () => {
    const compliance = await moduleOfCompliance();

    expect(
      compliance.validateComplianceDocument({
        values: valuesOf({
          vehicle_id: VEHICLE_ID,
          driver_id: DRIVER_ID,
          expiry_date: 'not a day',
        }),
        file: fileOf('e2e-ui6-a.jpg', 'image/jpeg', 0),
        badInput: true,
      }),
    ).toBe(compliance.ASSOCIATION_REFUSAL);
  });

  it('refuses the expiry before the file', async () => {
    const compliance = await moduleOfCompliance();

    expect(
      compliance.validateComplianceDocument({
        values: valuesOf({ expiry_date: 'not a day' }),
        file: fileOf('e2e-ui6-a.jpg', 'image/jpeg', 0),
        badInput: true,
      }),
    ).toBe(compliance.EXPIRY_REFUSAL);
  });

  it('refuses the file when the three fields of the row are good', async () => {
    const compliance = await moduleOfCompliance();

    expect(
      compliance.validateComplianceDocument({
        values: VALUES,
        file: fileOf('e2e-ui6-a.jpg', 'image/jpeg', 1024),
        badInput: false,
      }),
    ).toBe(compliance.FILE_TYPE_REFUSAL);
  });

  it('refuses a form with no file at all', async () => {
    const compliance = await moduleOfCompliance();

    expect(
      compliance.validateComplianceDocument({
        values: VALUES,
        file: null,
        badInput: false,
      }),
    ).toBe(compliance.FILE_TYPE_REFUSAL);
  });

  it('refuses the file when the day of the expiry was typed in half', async () => {
    const compliance = await moduleOfCompliance();

    expect(
      compliance.validateComplianceDocument({
        values: valuesOf({ expiry_date: '' }),
        file: fileOf('e2e-ui6-a.pdf', 'application/pdf', 1024),
        badInput: true,
      }),
    ).toBe(compliance.EXPIRY_REFUSAL);
  });
});

// ---------------------------------------------------------------------------
// THE FOLDER OF THE COMPLIANCE DOCUMENTS
// ---------------------------------------------------------------------------

describe('shouldListTheFolder - whether the folder is listed at all', () => {
  it('does NOT list the folder when there is no row', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.shouldListTheFolder([])).toBe(false);
  });

  it('lists the folder when there is one row', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.shouldListTheFolder([{ object_name: OBJECT_NAME }])).toBe(true);
  });

  it('lists the folder when there are many rows', async () => {
    const compliance = await moduleOfCompliance();

    expect(
      compliance.shouldListTheFolder([
        { object_name: OBJECT_NAME },
        { object_name: OTHER_OBJECT_NAME },
      ]),
    ).toBe(true);
  });

  it('lists the folder even when a row has no object', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.shouldListTheFolder([{ object_name: '' }])).toBe(true);
  });
});

describe('objectPathOfEntry - the path of an entry of the list', () => {
  it('builds the full path of an entry that is relative to the folder', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.objectPathOfEntry(FOLDER, DOCUMENT_ID)).toBe(OBJECT_NAME);
  });

  it('keeps the path of an entry that already carries the folder', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.objectPathOfEntry(FOLDER, OBJECT_NAME)).toBe(OBJECT_NAME);
  });

  it('never doubles the slash and never doubles the folder', async () => {
    const compliance = await moduleOfCompliance();
    const fromName = compliance.objectPathOfEntry(FOLDER, DOCUMENT_ID);
    const fromPath = compliance.objectPathOfEntry(FOLDER, OBJECT_NAME);

    expect(fromName).not.toContain('//');
    expect(fromPath).not.toContain('//');
    expect(fromPath).not.toContain(`${FOLDER}/${FOLDER}`);
    expect(fromName).toBe(fromPath);
  });

  it('builds the path of another document of the same folder', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.objectPathOfEntry(FOLDER, OTHER_DOCUMENT_ID)).toBe(OTHER_OBJECT_NAME);
  });
});

describe('listPageIsLast - the end of the pages of the list', () => {
  it('says that a short page is the last page', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.listPageIsLast([], 100)).toBe(true);
    expect(compliance.listPageIsLast(Array.from({ length: 99 }, (_, at) => at), 100)).toBe(true);
  });

  it('says that a full page is NOT the last page', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.listPageIsLast(Array.from({ length: 100 }, (_, at) => at), 100)).toBe(false);
    expect(compliance.listPageIsLast(Array.from({ length: 1 }, (_, at) => at), 1)).toBe(false);
  });

  it('says that a page that is longer than the limit is not the last page', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.listPageIsLast(Array.from({ length: 101 }, (_, at) => at), 100)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// THE STATE OF THE FILE OF A ROW
// ---------------------------------------------------------------------------

describe('complianceFileState - the state of the file of a row', () => {
  it('says that the file is available when the full path is in the list', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.complianceFileState(OBJECT_NAME, new Set([OBJECT_NAME]))).toBe('available');
  });

  it('says that the file is needed when the list does not hold the full path', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.complianceFileState(OBJECT_NAME, new Set([OTHER_OBJECT_NAME]))).toBe('needed');
    expect(compliance.complianceFileState(OBJECT_NAME, new Set<string>())).toBe('needed');
  });

  it('joins by the FULL path - a bare name in the list is not the object', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.complianceFileState(OBJECT_NAME, new Set([DOCUMENT_ID]))).toBe('needed');
    expect(compliance.complianceFileState(OBJECT_NAME, new Set([FOLDER]))).toBe('needed');
  });

  it('says that the state is unknown when the list failed', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.complianceFileState(OBJECT_NAME, null)).toBe('unknown');
  });

  it('never reads a failure of the list as a missing object', async () => {
    const compliance = await moduleOfCompliance();
    const state = compliance.complianceFileState(OBJECT_NAME, null);

    expect(state).not.toBe('needed');
    expect(state).toBe('unknown');
  });

  it('never says that a row with no object has a file', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.complianceFileState('', new Set(['']))).not.toBe('available');
    expect(compliance.complianceFileState('', new Set([OBJECT_NAME]))).not.toBe('available');
    expect(compliance.complianceFileState('', null)).not.toBe('available');
  });
});

// ---------------------------------------------------------------------------
// THE RETRY
// ---------------------------------------------------------------------------

describe('retryDecision - what a retry does', () => {
  it('uploads again when the object is confirmed missing', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.retryDecision({ state: 'needed' })).toBe('upload');
  });

  it('sends nothing when the object is there', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.retryDecision({ state: 'available' })).toBe('none');
  });

  it('re-lists when the state of the file is unknown', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.retryDecision({ state: 'unknown' })).toBe('relist');
  });

  it('never uploads when the state of the file is unknown', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.retryDecision({ state: 'unknown' })).not.toBe('upload');
  });

  it('re-lists when the upload answered a conflict', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.retryDecision({ conflict: true })).toBe('relist');
  });

  it('re-lists and never uploads when a conflict comes with a missing object', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.retryDecision({ state: 'needed', conflict: true })).toBe('relist');
  });

  it('re-lists and never uploads when a conflict comes with an available object', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.retryDecision({ state: 'available', conflict: true })).toBe('relist');
  });

  it('answers one of the three decisions and nothing else', async () => {
    const compliance = await moduleOfCompliance();

    for (const input of [
      { state: 'needed' as const },
      { state: 'available' as const },
      { state: 'unknown' as const },
      { conflict: true },
    ]) {
      expect(['upload', 'none', 'relist']).toContain(compliance.retryDecision(input));
    }
  });
});

describe('complianceUploadOptions - the options of an upload', () => {
  it('carries the content type of the file and never an upsert', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.complianceUploadOptions({ type: 'application/pdf' })).toEqual({
      contentType: 'application/pdf',
      upsert: false,
    });
  });

  it('carries the content type of a PNG as well', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.complianceUploadOptions({ type: 'image/png' })).toEqual({
      contentType: 'image/png',
      upsert: false,
    });
  });

  it('never overwrites an object - the upsert is false for every file', async () => {
    const compliance = await moduleOfCompliance();

    for (const type of ['application/pdf', 'image/png', 'text/plain', '']) {
      const options = compliance.complianceUploadOptions({ type });

      expect(options.upsert).toBe(false);
      expect(options.contentType).toBe(type);
    }
  });
});

// ---------------------------------------------------------------------------
// THE SIGNED LINK OF A FILE
// ---------------------------------------------------------------------------

/** The origin of the tests - a synthetic host and never a real project. */
const ORIGIN = 'https://example.test';

/** The signed path of the object of the document of the tests. */
const SIGNED_PATH = `/storage/v1/object/sign/onboarding-documents/${OBJECT_NAME}`;

/** The signed link of the object of the document of the tests. */
const SIGNED_URL = `${ORIGIN}${SIGNED_PATH}?token=synthetic-token-not-a-secret`;

/** What the interface expects of the answer of the signed link. */
const EXPECTED = { origin: ORIGIN, objectName: OBJECT_NAME };

describe('signedUrlRefusal - the link of a file', () => {
  it('accepts the signed link of the object of the row', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.signedUrlRefusal(SIGNED_URL, EXPECTED)).toBeNull();
  });

  it('accepts a link that carries a fragment', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.signedUrlRefusal(`${SIGNED_URL}#page=2`, EXPECTED)).toBeNull();
  });

  it('accepts a link that carries other keys of the query', async () => {
    const compliance = await moduleOfCompliance();

    expect(
      compliance.signedUrlRefusal(
        `${SIGNED_URL}&download=1&redirect=${encodeURIComponent('https://evil.example.test')}`,
        EXPECTED,
      ),
    ).toBeNull();
  });

  it('refuses a link that is not https', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.signedUrlRefusal(`http://example.test${SIGNED_PATH}?token=x`, EXPECTED)).toBe(
      compliance.SIGNED_URL_REFUSAL,
    );
  });

  it('refuses a link that is not https even when the configured origin is not https', async () => {
    const compliance = await moduleOfCompliance();

    expect(
      compliance.signedUrlRefusal(`http://example.test${SIGNED_PATH}?token=x`, {
        origin: 'http://example.test',
        objectName: OBJECT_NAME,
      }),
    ).toBe(compliance.SIGNED_URL_REFUSAL);
  });

  it('refuses a javascript link', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.signedUrlRefusal('javascript:alert(1)', EXPECTED)).toBe(
      compliance.SIGNED_URL_REFUSAL,
    );
  });

  it('refuses a data link', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.signedUrlRefusal('data:text/plain,SYNTHETIC', EXPECTED)).toBe(
      compliance.SIGNED_URL_REFUSAL,
    );
  });

  it('refuses a link of a foreign origin', async () => {
    const compliance = await moduleOfCompliance();

    expect(
      compliance.signedUrlRefusal(`https://evil.example.test${SIGNED_PATH}?token=x`, EXPECTED),
    ).toBe(compliance.SIGNED_URL_REFUSAL);
  });

  it('refuses a link whose host only begins like the configured origin', async () => {
    const compliance = await moduleOfCompliance();

    expect(
      compliance.signedUrlRefusal(`https://example.test.evil.test${SIGNED_PATH}?token=x`, EXPECTED),
    ).toBe(compliance.SIGNED_URL_REFUSAL);
  });

  it('refuses the public path of the bucket', async () => {
    const compliance = await moduleOfCompliance();

    expect(
      compliance.signedUrlRefusal(
        `${ORIGIN}/storage/v1/object/public/onboarding-documents/${OBJECT_NAME}`,
        EXPECTED,
      ),
    ).toBe(compliance.SIGNED_URL_REFUSAL);
  });

  it('refuses the signed path of another bucket', async () => {
    const compliance = await moduleOfCompliance();

    expect(
      compliance.signedUrlRefusal(`${ORIGIN}/storage/v1/object/sign/other-bucket/${OBJECT_NAME}`, EXPECTED),
    ).toBe(compliance.SIGNED_URL_REFUSAL);
  });

  it('refuses the signed path of another document of the same folder', async () => {
    const compliance = await moduleOfCompliance();

    expect(
      compliance.signedUrlRefusal(
        `${ORIGIN}/storage/v1/object/sign/onboarding-documents/${OTHER_OBJECT_NAME}?token=x`,
        EXPECTED,
      ),
    ).toBe(compliance.SIGNED_URL_REFUSAL);
  });

  it('refuses the signed path of the folder and not of the object', async () => {
    const compliance = await moduleOfCompliance();

    expect(
      compliance.signedUrlRefusal(
        `${ORIGIN}/storage/v1/object/sign/onboarding-documents/${FOLDER}?token=x`,
        EXPECTED,
      ),
    ).toBe(compliance.SIGNED_URL_REFUSAL);
  });

  it('refuses a path that climbs out of the object with a dot dot', async () => {
    const compliance = await moduleOfCompliance();

    expect(
      compliance.signedUrlRefusal(
        `${ORIGIN}/storage/v1/object/sign/onboarding-documents/${OBJECT_NAME}/../../../../etc/passwd`,
        EXPECTED,
      ),
    ).toBe(compliance.SIGNED_URL_REFUSAL);
  });

  it('refuses a path that carries an encoded slash after the object', async () => {
    const compliance = await moduleOfCompliance();

    expect(
      compliance.signedUrlRefusal(`${ORIGIN}${SIGNED_PATH}/..%2F..%2Fother`, EXPECTED),
    ).toBe(compliance.SIGNED_URL_REFUSAL);
  });

  it('refuses an address that is not an address', async () => {
    const compliance = await moduleOfCompliance();

    expect(compliance.signedUrlRefusal('not-a-url', EXPECTED)).toBe(compliance.SIGNED_URL_REFUSAL);
    expect(compliance.signedUrlRefusal('', EXPECTED)).toBe(compliance.SIGNED_URL_REFUSAL);
  });

  it('refuses with the same words in every case', async () => {
    const compliance = await moduleOfCompliance();
    const candidates = [
      'javascript:alert(1)',
      'data:text/plain,SYNTHETIC',
      `http://example.test${SIGNED_PATH}?token=x`,
      `https://evil.example.test${SIGNED_PATH}?token=x`,
      `${ORIGIN}/storage/v1/object/public/onboarding-documents/${OBJECT_NAME}`,
      `${ORIGIN}/storage/v1/object/sign/onboarding-documents/${OTHER_OBJECT_NAME}`,
      `${ORIGIN}${SIGNED_PATH}/../../../../etc/passwd`,
      'not-a-url',
    ];

    for (const candidate of candidates) {
      expect(compliance.signedUrlRefusal(candidate, EXPECTED)).toBe(
        'The signed link of the file was refused.',
      );
    }
  });

  it('never leaks a piece of the link that it refused', async () => {
    const compliance = await moduleOfCompliance();
    const candidate = `https://evil.example.test${SIGNED_PATH}?token=synthetic-token-not-a-secret`;
    const refusal = compliance.signedUrlRefusal(candidate, EXPECTED);

    expect(refusal).toBe(compliance.SIGNED_URL_REFUSAL);
    expect(refusal).not.toContain('synthetic-token-not-a-secret');
    expect(refusal).not.toContain('evil.example.test');
    expect(refusal).not.toContain(candidate);
    expect(refusal).not.toContain(OBJECT_NAME);
  });
});

// ---------------------------------------------------------------------------
// THE GUARD OF THE TABLES AND OF THE STORAGE OF UI-6
//
// THE SCANS BELOW ARE GREEN AT THE HEAD OF THE BRANCH: they are the guard of
// what must NOT change - there is no delete of a compliance document, there is
// no Storage call that overwrites, moves, removes or exposes an object, and
// the scan of the rounding of the money has no allow-list.
// ---------------------------------------------------------------------------

/** The tables that may never lose a row - the three of UI-5 and the one of UI-6. */
const TABLES_WITHOUT_DELETE = [
  'transporters',
  'transporter_vehicles',
  'transporter_drivers',
  'compliance_documents',
];

/** The names that may not round a number in the sources of the interface. */
const BANNED: readonly string[] = [
  'toFixed(',
  'toPrecision(',
  'Math.round(',
  'Math.floor(',
  'Math.ceil(',
  'Math.trunc(',
  'parseFloat(',
  'Intl.NumberFormat(',
];

/**
 * The calls that may never follow a chain of Storage.
 *
 * `.update(` and `.remove(` stay inside the chain: the interface legitimately
 * calls `.update(` on a row of a table and `.remove()` on an element of the
 * page, so only the window of a chain of Storage may be read for them.
 */
const BANNED_IN_A_STORAGE_CHAIN: readonly string[] = [
  '.update(',
  '.remove(',
  '.move(',
  '.copy(',
  '.getPublicUrl(',
  '.createSignedUploadUrl(',
  'upsert: true',
  'upsert:true',
];

/**
 * The calls that may not appear in a file of web/src at all.
 *
 * A handle of Storage may be kept in a variable - `const bucket =
 * supabase.storage.from(BUCKET)` - and the call that follows it is then
 * outside the window of the chain.  A public URL and a signed upload URL may
 * never be asked for anywhere, so they are banned in the whole file.
 */
const BANNED_IN_A_FILE: readonly string[] = ['.getPublicUrl(', '.createSignedUploadUrl('];

/** The address of the folder of the scans of the money. */
const SCAN_OF_THE_ROUNDING = join(process.cwd(), 'tests', 'no-js-rounding.test.ts');

/**
 * The root of the sources of the interface.
 *
 * @returns the folder of the sources
 */
function srcRoot(): string {
  const candidates = [join(process.cwd(), 'src'), join(process.cwd(), 'web', 'src')];

  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }

  throw new Error('the sources of the interface (web/src) were not found');
}

/**
 * Every file under a folder.
 *
 * @param folder the folder
 * @returns the paths of the files
 */
function filesOf(folder: string): string[] {
  const found: string[] = [];

  for (const entry of readdirSync(folder)) {
    const path = join(folder, entry);

    if (statSync(path).isDirectory()) {
      found.push(...filesOf(path));
      continue;
    }

    found.push(path);
  }

  return found;
}

/**
 * The code of a file - the comments are taken away.
 *
 * @param text the text of the file
 * @returns the code
 */
function codeOf(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

/**
 * The windows of the chains of a table, in the manner of UI-5: from the table
 * of the chain to the next chain of a table.
 *
 * @param text the code of the file
 * @returns the windows, with the name of the table
 */
function tableWindows(text: string): { table: string; window: string }[] {
  const windows: { table: string; window: string }[] = [];
  const chains = text.matchAll(/\.from\(\s*['"`]([^'"`]+)['"`]\)/g);

  for (const chain of chains) {
    const after = text.slice((chain.index ?? 0) + chain[0].length);
    const next = after.search(/\.from\(/);

    windows.push({ table: chain[1], window: next === -1 ? after : after.slice(0, next) });
  }

  return windows;
}

/**
 * The windows of the chains of Storage: from the bucket of the chain to the
 * next chain of Storage or to the end of the statement, whichever comes
 * first.
 *
 * THE END OF THE STATEMENT
 *   A window that runs to the end of the file would read the `.remove(` of a
 *   Set or the `.update(` of another subject as a call of Storage.  The
 *   statement ends at its semicolon and a chain of Storage never holds one.
 *
 * @param text the code of the file
 * @returns the windows
 */
function storageWindows(text: string): string[] {
  const windows: string[] = [];
  const chains = text.matchAll(/storage\s*\.\s*from\(/g);

  for (const chain of chains) {
    const after = text.slice((chain.index ?? 0) + chain[0].length);
    const stops = [after.search(/storage\s*\.\s*from\(/), after.search(/;/)].filter(
      (at) => at !== -1,
    );

    windows.push(stops.length === 0 ? after : after.slice(0, Math.min(...stops)));
  }

  return windows;
}

describe('the guard of the tables and of the storage of UI-6', () => {
  it('has NO delete of a transporter, of a truck, of a driver or of a compliance document', () => {
    const offences: string[] = [];
    const root = srcRoot();

    for (const file of filesOf(root)) {
      const text = codeOf(readFileSync(file, 'utf8'));

      for (const chain of tableWindows(text)) {
        if (!chain.window.includes('.delete(')) continue;
        if (!TABLES_WITHOUT_DELETE.includes(chain.table)) continue;

        offences.push(`${relative(root, file)} deletes a row of ${chain.table}`);
      }
    }

    expect(offences).toEqual([]);
  });

  it('has NO delete of a compliance document in the statement of its chain', () => {
    const offences: string[] = [];
    const root = srcRoot();

    for (const file of filesOf(root)) {
      const text = codeOf(readFileSync(file, 'utf8'));
      const chains = text.matchAll(/\.from\(\s*['"`]compliance_documents['"`]\)/g);

      for (const chain of chains) {
        const after = text.slice((chain.index ?? 0) + chain[0].length);
        const end = after.search(/;/);
        const window = end === -1 ? after : after.slice(0, end);

        if (window.includes('.delete(')) {
          offences.push(`${relative(root, file)} deletes a row of compliance_documents`);
        }
      }
    }

    expect(offences).toEqual([]);
  });

  it('has NO delete at all in the module of the database', () => {
    const api = codeOf(readFileSync(join(srcRoot(), 'api.ts'), 'utf8'));

    expect(api.includes('.delete(')).toBe(false);
    expect(api).not.toMatch(/\b(delete|remove)[A-Z]\w*/);
  });

  it('has NO chain of Storage that updates, removes, moves, copies or exposes an object', () => {
    const offences: string[] = [];
    const root = srcRoot();

    for (const file of filesOf(root)) {
      const text = codeOf(readFileSync(file, 'utf8'));

      for (const window of storageWindows(text)) {
        for (const banned of BANNED_IN_A_STORAGE_CHAIN) {
          if (window.includes(banned)) {
            offences.push(`${relative(root, file)} carries "${banned}" after storage.from(`);
          }
        }
      }
    }

    expect(offences).toEqual([]);
  });

  it('has NO call anywhere that asks for a public URL or for a signed upload URL', () => {
    const offences: string[] = [];
    const root = srcRoot();

    for (const file of filesOf(root)) {
      const text = codeOf(readFileSync(file, 'utf8'));

      for (const banned of BANNED_IN_A_FILE) {
        if (text.includes(banned)) {
          offences.push(`${relative(root, file)} carries "${banned}"`);
        }
      }
    }

    expect(offences).toEqual([]);
  });

  it('never sends an upsert that is true - in a chain of Storage or anywhere else', () => {
    const offences: string[] = [];
    const root = srcRoot();

    for (const file of filesOf(root)) {
      const text = codeOf(readFileSync(file, 'utf8'));

      if (/upsert\s*[:=]\s*true/.test(text)) {
        offences.push(`${relative(root, file)} carries an upsert that is true`);
      }
    }

    expect(offences).toEqual([]);
  });

  it('keeps the scan of the rounding of the money without an allow-list', () => {
    const scan = codeOf(readFileSync(SCAN_OF_THE_ROUNDING, 'utf8'));

    expect(scan).not.toMatch(/ALLOW|EXCEPT|IGNORE/i);

    for (const banned of BANNED) {
      expect(readFileSync(SCAN_OF_THE_ROUNDING, 'utf8')).toContain(`'${banned}'`);
    }
  });

  it('keeps the sources of the interface free of the rounding of a number', () => {
    const offences: string[] = [];
    const root = srcRoot();

    for (const file of filesOf(root)) {
      const text = readFileSync(file, 'utf8');

      for (const banned of BANNED) {
        if (text.includes(banned)) offences.push(`${relative(root, file)} carries "${banned}"`);
      }
    }

    expect(offences).toEqual([]);
  });
});
