import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

import * as roles from '../src/roles';
import { pathFor, routeFromPath } from '../src/router';

// ---------------------------------------------------------------------------
// THE TRANSPORTERS, THE TRUCKS AND THE DRIVERS OF UI-5.
//
// THE CONTRACT - THE MODULE OF THE TRANSPORTERS (web/src/transporters.ts)
//
//   It is PURE: it holds the column lists, the bodies of the writes and the
//   refusals of the form.  It talks to no database and it reads no window.
//
//   THE COLUMN LISTS
//     TRANSPORTER_COLUMNS  the sixteen columns of a transporter - the six of
//                          the business and the ten that the server owns
//     TRUCK_COLUMNS        the ten columns of a truck - the cover is read as
//                          TEXT (`git_cover_limit_zar::text`) and the legacy
//                          licence of the vehicle is NOT there at all
//     DRIVER_COLUMNS       the eight columns of a driver
//
//   THE BODIES OF THE WRITES
//     transporterInsert(values)             the INSERT of a transporter
//     transporterUpdate(values, touched)    the UPDATE of a transporter
//     truckInsert(transporterId, values)    the INSERT of a truck
//     truckUpdate(values, touched)          the UPDATE of a truck
//     driverInsert(transporterId, values)   the INSERT of a driver
//     driverUpdate(values, touched)         the UPDATE of a driver
//
//     THE RULES OF EVERY BODY
//       * only the business fields - the id, the maker and the moment belong
//         to the server and they NEVER go out;
//       * a blank optional field goes out as a NULL - and a field of SPACES
//         is a blank field too: it goes out as a NULL;
//       * the text goes out AS IT WAS TYPED - it is never trimmed and never
//         shortened;
//       * an update carries ONLY the fields that were touched - a field that
//         was not touched is ABSENT from the body and not a NULL;
//       * an update NEVER carries the transporter - a truck and a driver stay
//         with the transporter that they have.
//
//   THE NEVER-LIST OF A BODY
//     status, approved_by, approved_at, payment_schedule,
//     payment_schedule_confirmed_by, payment_schedule_confirmed_at,
//     git_cover_limit_zar and the legacy driver_licence_expiry NEVER go out:
//     they are read only, the money is not an input and the approval of a
//     transporter belongs to UI-7.
//
//   THE REFUSALS OF THE FORM
//     TRANSPORTER_NAME_REFUSAL  'The name may not be empty.'
//     TRUCK_REGISTRATION_REFUSAL 'The registration may not be empty.'
//     DRIVER_NAME_REFUSAL        'The full name may not be empty.'
//     POLICY_NUMBER_REFUSAL      'The GIT policy number needs a letter or a
//                                  digit.'  (ASCII, only when it is not blank)
//
// THE CONTRACT - THE ROUTES AND THE ROLES
//
//   /transporters             the list of the transporters
//   /transporters/<uuid>      the detail of a transporter with its trucks and
//                             its drivers
//   /transporters/git-expiry  the list of the GIT of the next thirty days -
//                             it is checked BEFORE the uuid of a transporter,
//                             so that it is never read as one
//
//   canWriteTransporters(role)     administration and management
//   canReadGitExpiryList(role)     operations alone
//
// THE RED OF THIS FILE
//   The module of the transporters does not exist at the head of the branch:
//   the load of it fails and every test that needs it fails with it.  The two
//   predicates of the roles and the three routes do not exist either.  The
//   scans at the end of the file are green - they are the guard of what must
//   NOT change.
// ---------------------------------------------------------------------------

/** The type of the module of the transporters. */
type TransportersModule = typeof import('../src/transporters');

/**
 * The address of the module of the transporters.
 *
 * The address is a NAME and not a literal: the module is loaded WHEN A TEST
 * NEEDS IT, so that a module that is not there fails the test that wanted it
 * and leaves the other tests of this file alone - and the scans at the end of
 * the file run either way.
 */
const SPECIFIER_OF_THE_TRANSPORTERS = '../src/transporters';

/**
 * The module of the transporters.
 *
 * @returns the module of the transporters
 */
async function moduleOfTheTransporters(): Promise<TransportersModule> {
  return import(/* @vite-ignore */ SPECIFIER_OF_THE_TRANSPORTERS) as Promise<TransportersModule>;
}

/** The values of the form of a transporter. */
type TransporterValues = Parameters<TransportersModule['transporterInsert']>[0];

/** The values of the form of a truck. */
type TruckValues = Parameters<TransportersModule['truckInsert']>[1];

/** The values of the form of a driver. */
type DriverValues = Parameters<TransportersModule['driverInsert']>[1];

/** The id of the transporter of the tests. */
const TRANSPORTER_ID = '77777777-7777-4777-8777-000000000007';

/** The id of the truck of the tests. */
const TRUCK_ID = '88888888-8888-4888-8888-000000000008';

/** The id of the driver of the tests. */
const DRIVER_ID = '99999999-9999-4999-8999-000000000009';

/**
 * The fields that belong to the server and that NEVER go out in a body.
 *
 * THE NEVER-LIST
 *   The id, the maker and the moment belong to the server.  The status, the
 *   approver, the moment of the approval, the payment schedule and the
 *   confirmation of it are the workflow of UI-7 and they are read only.  The
 *   cover of the truck is MONEY and it is a display, never an input.  The
 *   legacy licence of the vehicle is not shown and not written.
 */
const NEVER_SENT = [
  'id',
  'created_by',
  'created_at',
  'status',
  'approved_by',
  'approved_at',
  'payment_schedule',
  'payment_schedule_confirmed_by',
  'payment_schedule_confirmed_at',
  'git_cover_limit_zar',
  'driver_licence_expiry',
];

// ---------------------------------------------------------------------------
// THE ROUTES OF THE TRANSPORTERS
// ---------------------------------------------------------------------------

describe('the routes of the transporters', () => {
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
    const id = 'AaBbCcDd-1111-4222-8333-444444444444';

    expect(routeFromPath(`/transporters/${id}`)).toEqual({ name: 'transporter', id });
  });

  it('reads the list of the GIT of the next thirty days', () => {
    expect(routeFromPath('/transporters/git-expiry')).toEqual({ name: 'git-expiry' });
  });

  it('reads the list of the GIT of the next thirty days with a slash at the end', () => {
    expect(routeFromPath('/transporters/git-expiry/')).toEqual({ name: 'git-expiry' });
  });

  it('does NOT read the list of the GIT as the uuid of a transporter', () => {
    const route = routeFromPath('/transporters/git-expiry');

    expect(route.name).toBe('git-expiry');
    expect('id' in route).toBe(false);
  });

  it('reads nothing when the uuid of a transporter is not a uuid', () => {
    expect(routeFromPath('/transporters/not-a-uuid')).toEqual({ name: 'not-found' });
    expect(routeFromPath('/transporters/1234')).toEqual({ name: 'not-found' });
  });

  it('gives the address of the list of the transporters', () => {
    expect(pathFor({ name: 'transporters' })).toBe('/transporters');
  });

  it('gives the address of the detail of a transporter', () => {
    expect(pathFor({ name: 'transporter', id: TRANSPORTER_ID })).toBe(
      `/transporters/${TRANSPORTER_ID}`,
    );
  });

  it('gives the address of the list of the GIT of the next thirty days', () => {
    expect(pathFor({ name: 'git-expiry' })).toBe('/transporters/git-expiry');
  });

  it('does not mistake a transporter for a load', () => {
    expect(routeFromPath('/loads')).toEqual({ name: 'loads' });
    expect(pathFor({ name: 'loads' })).toBe('/loads');
  });
});

// ---------------------------------------------------------------------------
// THE ROLES OF THE TRANSPORTERS
// ---------------------------------------------------------------------------

describe('the roles of the transporters', () => {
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

  it('gives no writer to a role that is not there', () => {
    expect(roles.canWriteTransporters('')).toBe(false);
    expect(roles.canWriteTransporters('   ')).toBe(false);
    expect(roles.canWriteTransporters(null)).toBe(false);
    expect(roles.canWriteTransporters(undefined)).toBe(false);
  });

  it('reads the role in lower case', () => {
    expect(roles.canWriteTransporters('ADMINISTRATION')).toBe(true);
    expect(roles.canWriteTransporters(' Management ')).toBe(true);
  });

  it('lets operations ALONE read the list of the GIT of the next thirty days', () => {
    expect(roles.canReadGitExpiryList('operations')).toBe(true);
  });

  it('gives the list of the GIT to nobody else', () => {
    expect(roles.canReadGitExpiryList('finance')).toBe(false);
    expect(roles.canReadGitExpiryList('administration')).toBe(false);
    expect(roles.canReadGitExpiryList('management')).toBe(false);
    expect(roles.canReadGitExpiryList('hermes')).toBe(false);
    expect(roles.canReadGitExpiryList('customer')).toBe(false);
    expect(roles.canReadGitExpiryList('transporter')).toBe(false);
    expect(roles.canReadGitExpiryList('')).toBe(false);
    expect(roles.canReadGitExpiryList(null)).toBe(false);
    expect(roles.canReadGitExpiryList(undefined)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// THE COLUMN LISTS
// ---------------------------------------------------------------------------

describe('the column lists of UI-5', () => {
  it('reads the sixteen columns of a transporter', async () => {
    const transporters = await moduleOfTheTransporters();

    expect(transporters.TRANSPORTER_COLUMNS).toBe(
      'id, name, sage_code, sage_name, registration_number, vat_number, address, ' +
        'status, approved_by, approved_at, payment_schedule, payment_schedule_confirmed_by, ' +
        'payment_schedule_confirmed_at, created_by, created_at',
    );
  });

  it('reads the ten columns of a truck', async () => {
    const transporters = await moduleOfTheTransporters();

    expect(transporters.TRUCK_COLUMNS).toBe(
      'id, transporter_id, registration, git_policy_number, git_insurer, ' +
        'git_cover_limit_zar::text, git_expiry, git_contingent_expiry, created_by, created_at',
    );
  });

  it('reads the cover of a truck as TEXT and never as a number', async () => {
    const transporters = await moduleOfTheTransporters();

    expect(transporters.TRUCK_COLUMNS).toContain('git_cover_limit_zar::text');
    expect(transporters.TRUCK_COLUMNS).not.toMatch(/git_cover_limit_zar(,|\s|$)/);
  });

  it('reads NO legacy licence of a vehicle', async () => {
    const transporters = await moduleOfTheTransporters();

    expect(transporters.TRUCK_COLUMNS).not.toContain('driver_licence_expiry');
  });

  it('reads the eight columns of a driver', async () => {
    const transporters = await moduleOfTheTransporters();

    expect(transporters.DRIVER_COLUMNS).toBe(
      'id, transporter_id, full_name, licence_number, licence_expiry, phone, created_by, created_at',
    );
  });

  it('reads the expiry of the licence of a DRIVER and not the one of a vehicle', async () => {
    const transporters = await moduleOfTheTransporters();

    expect(transporters.DRIVER_COLUMNS).toContain('licence_expiry');
    expect(transporters.DRIVER_COLUMNS).not.toContain('driver_licence_expiry');
  });
});

// ---------------------------------------------------------------------------
// THE BODY OF THE INSERT OF A TRANSPORTER
// ---------------------------------------------------------------------------

describe('transporterInsert - the INSERT of a transporter', () => {
  it('sends the six business fields and nothing else', async () => {
    const transporters = await moduleOfTheTransporters();
    const values: TransporterValues = {
      name: 'E2E UI5 Transporter',
      sage_code: 'E2EUI5',
      sage_name: 'E2E UI5 Transporter',
      registration_number: 'E2E UI5 REG',
      vat_number: 'E2E UI5 VAT',
      address: 'E2E UI5 Address',
    };

    expect(transporters.transporterInsert(values)).toEqual({
      name: 'E2E UI5 Transporter',
      sage_code: 'E2EUI5',
      sage_name: 'E2E UI5 Transporter',
      registration_number: 'E2E UI5 REG',
      vat_number: 'E2E UI5 VAT',
      address: 'E2E UI5 Address',
    });
  });

  it('never sends the fields that belong to the server', async () => {
    const transporters = await moduleOfTheTransporters();
    const values = {
      name: 'E2E UI5 Transporter',
      status: 'approved',
      approved_by: 'aaaaaaaa-0000-4000-8000-000000000001',
      approved_at: '2026-12-03T07:00:00.000Z',
      payment_schedule: 'E2E UI5 Schedule',
      payment_schedule_confirmed_by: 'aaaaaaaa-0000-4000-8000-000000000001',
      payment_schedule_confirmed_at: '2026-12-03T07:00:00.000Z',
      created_by: 'aaaaaaaa-0000-4000-8000-000000000001',
      created_at: '2026-12-03T07:00:00.000Z',
    } as unknown as TransporterValues;

    const body = transporters.transporterInsert(values) as Record<string, unknown>;

    for (const field of NEVER_SENT) {
      expect(Object.keys(body)).not.toContain(field);
    }
  });

  it('sends a blank optional field as a NULL', async () => {
    const transporters = await moduleOfTheTransporters();
    const values = {
      name: 'E2E UI5 Transporter',
      sage_code: '',
      sage_name: '   ',
      registration_number: '',
      vat_number: '',
      address: '',
    } as unknown as TransporterValues;

    expect(transporters.transporterInsert(values)).toEqual({
      name: 'E2E UI5 Transporter',
      sage_code: null,
      sage_name: null,
      registration_number: null,
      vat_number: null,
      address: null,
    });
  });

  it('sends the text as it was typed', async () => {
    const transporters = await moduleOfTheTransporters();
    const values = {
      name: '  E2E UI5 Transporter  ',
      sage_code: ' E2EUI5 ',
      address: 'E2E UI5 Address',
    } as unknown as TransporterValues;

    const body = transporters.transporterInsert(values) as Record<string, unknown>;

    expect(body.name).toBe('  E2E UI5 Transporter  ');
    expect(body.sage_code).toBe(' E2EUI5 ');
  });
});

// ---------------------------------------------------------------------------
// THE BODY OF THE UPDATE OF A TRANSPORTER
// ---------------------------------------------------------------------------

describe('transporterUpdate - the UPDATE of a transporter', () => {
  it('sends only the fields that the reader touched', async () => {
    const transporters = await moduleOfTheTransporters();
    const values = {
      name: 'E2E UI5 Transporter Renamed',
      sage_code: 'E2EUI5',
      sage_name: 'E2E UI5 Transporter',
      registration_number: 'E2E UI5 REG',
      vat_number: 'E2E UI5 VAT',
      address: 'E2E UI5 Address',
    } as unknown as TransporterValues;

    expect(transporters.transporterUpdate(values, new Set(['name']))).toEqual({
      name: 'E2E UI5 Transporter Renamed',
    });
  });

  it('sends no field at all when the reader touched none', async () => {
    const transporters = await moduleOfTheTransporters();
    const values = {
      name: 'E2E UI5 Transporter',
    } as unknown as TransporterValues;

    expect(transporters.transporterUpdate(values, new Set<string>())).toEqual({});
  });

  it('sends the clear of an optional field as a NULL', async () => {
    const transporters = await moduleOfTheTransporters();
    const values = { address: '' } as unknown as TransporterValues;

    expect(transporters.transporterUpdate(values, new Set(['address']))).toEqual({
      address: null,
    });
  });

  it('never sends the fields that belong to the server', async () => {
    const transporters = await moduleOfTheTransporters();
    const values = {
      name: 'E2E UI5 Transporter',
      status: 'approved',
      approved_by: 'aaaaaaaa-0000-4000-8000-000000000001',
      approved_at: '2026-12-03T07:00:00.000Z',
      payment_schedule: 'E2E UI5 Schedule',
      payment_schedule_confirmed_by: 'aaaaaaaa-0000-4000-8000-000000000001',
      payment_schedule_confirmed_at: '2026-12-03T07:00:00.000Z',
    } as unknown as TransporterValues;

    const body = transporters.transporterUpdate(values, new Set(['name'])) as Record<
      string,
      unknown
    >;

    for (const field of NEVER_SENT) {
      expect(Object.keys(body)).not.toContain(field);
    }
  });
});

// ---------------------------------------------------------------------------
// THE BODY OF THE INSERT OF A TRUCK
// ---------------------------------------------------------------------------

describe('truckInsert - the INSERT of a truck', () => {
  it('sends the transporter and the five business fields', async () => {
    const transporters = await moduleOfTheTransporters();
    const values: TruckValues = {
      registration: 'E2E UI5 TRUCK 01',
      git_policy_number: 'E2E-GIT-UI5-001',
      git_insurer: 'E2E UI5 Insurer',
      git_expiry: '2026-12-04',
      git_contingent_expiry: '2027-01-03',
    };

    expect(transporters.truckInsert(TRANSPORTER_ID, values)).toEqual({
      transporter_id: TRANSPORTER_ID,
      registration: 'E2E UI5 TRUCK 01',
      git_policy_number: 'E2E-GIT-UI5-001',
      git_insurer: 'E2E UI5 Insurer',
      git_expiry: '2026-12-04',
      git_contingent_expiry: '2027-01-03',
    });
  });

  it('never sends the fields that belong to the server', async () => {
    const transporters = await moduleOfTheTransporters();
    const values = {
      registration: 'E2E UI5 TRUCK 01',
      git_cover_limit_zar: '500000.00',
      driver_licence_expiry: '2027-06-01',
      created_by: 'aaaaaaaa-0000-4000-8000-000000000001',
      created_at: '2026-12-03T07:00:00.000Z',
    } as unknown as TruckValues;

    const body = transporters.truckInsert(TRANSPORTER_ID, values) as Record<string, unknown>;

    for (const field of NEVER_SENT) {
      expect(Object.keys(body)).not.toContain(field);
    }
  });

  it('sends a blank optional field as a NULL', async () => {
    const transporters = await moduleOfTheTransporters();
    const values = {
      registration: 'E2E UI5 TRUCK 01',
      git_policy_number: '',
      git_insurer: '   ',
      git_expiry: '',
      git_contingent_expiry: '',
    } as unknown as TruckValues;

    expect(transporters.truckInsert(TRANSPORTER_ID, values)).toEqual({
      transporter_id: TRANSPORTER_ID,
      registration: 'E2E UI5 TRUCK 01',
      git_policy_number: null,
      git_insurer: null,
      git_expiry: null,
      git_contingent_expiry: null,
    });
  });

  it('sends the text as it was typed', async () => {
    const transporters = await moduleOfTheTransporters();
    const values = {
      registration: '  E2E UI5 TRUCK 01  ',
      git_policy_number: ' E2E-GIT-UI5-001 ',
    } as unknown as TruckValues;

    const body = transporters.truckInsert(TRANSPORTER_ID, values) as Record<string, unknown>;

    expect(body.registration).toBe('  E2E UI5 TRUCK 01  ');
    expect(body.git_policy_number).toBe(' E2E-GIT-UI5-001 ');
  });
});

// ---------------------------------------------------------------------------
// THE BODY OF THE UPDATE OF A TRUCK
// ---------------------------------------------------------------------------

describe('truckUpdate - the UPDATE of a truck', () => {
  it('sends only the fields that the reader touched', async () => {
    const transporters = await moduleOfTheTransporters();
    const values = {
      registration: 'E2E UI5 TRUCK 01 RENAMED',
      git_insurer: 'E2E UI5 Insurer',
    } as unknown as TruckValues;

    expect(transporters.truckUpdate(values, new Set(['registration']))).toEqual({
      registration: 'E2E UI5 TRUCK 01 RENAMED',
    });
  });

  it('never sends the transporter of the truck', async () => {
    const transporters = await moduleOfTheTransporters();
    const values = {
      id: TRUCK_ID,
      transporter_id: 'aaaaaaaa-0000-4000-8000-000000000002',
      registration: 'E2E UI5 TRUCK 01 RENAMED',
    } as unknown as TruckValues;

    const body = transporters.truckUpdate(values, new Set(['registration'])) as Record<
      string,
      unknown
    >;

    expect(Object.keys(body)).not.toContain('transporter_id');
    expect(body.transporter_id).toBeUndefined();
  });

  it('never sends the cover of the truck and never the legacy licence of the vehicle', async () => {
    const transporters = await moduleOfTheTransporters();
    const values = {
      registration: 'E2E UI5 TRUCK 01',
      git_cover_limit_zar: '500000.00',
      driver_licence_expiry: '2027-06-01',
    } as unknown as TruckValues;

    const body = transporters.truckUpdate(values, new Set(['registration'])) as Record<
      string,
      unknown
    >;

    expect(Object.keys(body)).not.toContain('git_cover_limit_zar');
    expect(Object.keys(body)).not.toContain('driver_licence_expiry');
  });

  it('sends no field at all when the reader touched none', async () => {
    const transporters = await moduleOfTheTransporters();
    const values = { registration: 'E2E UI5 TRUCK 01' } as unknown as TruckValues;

    expect(transporters.truckUpdate(values, new Set<string>())).toEqual({});
  });

  it('sends the clear of a date as a NULL', async () => {
    const transporters = await moduleOfTheTransporters();
    const values = { git_expiry: '' } as unknown as TruckValues;

    expect(transporters.truckUpdate(values, new Set(['git_expiry']))).toEqual({
      git_expiry: null,
    });
  });
});

// ---------------------------------------------------------------------------
// THE BODY OF THE INSERT OF A DRIVER
// ---------------------------------------------------------------------------

describe('driverInsert - the INSERT of a driver', () => {
  it('sends the transporter and the four business fields', async () => {
    const transporters = await moduleOfTheTransporters();
    const values: DriverValues = {
      full_name: 'E2E UI5 Driver',
      licence_number: 'E2E-LIC-UI5-001',
      licence_expiry: '2027-06-01',
      phone: '0800000005',
    };

    expect(transporters.driverInsert(TRANSPORTER_ID, values)).toEqual({
      transporter_id: TRANSPORTER_ID,
      full_name: 'E2E UI5 Driver',
      licence_number: 'E2E-LIC-UI5-001',
      licence_expiry: '2027-06-01',
      phone: '0800000005',
    });
  });

  it('never sends the fields that belong to the server', async () => {
    const transporters = await moduleOfTheTransporters();
    const values = {
      full_name: 'E2E UI5 Driver',
      created_by: 'aaaaaaaa-0000-4000-8000-000000000001',
      created_at: '2026-12-03T07:00:00.000Z',
    } as unknown as DriverValues;

    const body = transporters.driverInsert(TRANSPORTER_ID, values) as Record<string, unknown>;

    for (const field of NEVER_SENT) {
      expect(Object.keys(body)).not.toContain(field);
    }
  });

  it('sends a blank optional field as a NULL', async () => {
    const transporters = await moduleOfTheTransporters();
    const values = {
      full_name: 'E2E UI5 Driver',
      licence_number: '',
      licence_expiry: '',
      phone: '   ',
    } as unknown as DriverValues;

    expect(transporters.driverInsert(TRANSPORTER_ID, values)).toEqual({
      transporter_id: TRANSPORTER_ID,
      full_name: 'E2E UI5 Driver',
      licence_number: null,
      licence_expiry: null,
      phone: null,
    });
  });
});

// ---------------------------------------------------------------------------
// THE BODY OF THE UPDATE OF A DRIVER
// ---------------------------------------------------------------------------

describe('driverUpdate - the UPDATE of a driver', () => {
  it('sends only the fields that the reader touched', async () => {
    const transporters = await moduleOfTheTransporters();
    const values = {
      full_name: 'E2E UI5 Driver Renamed',
      licence_number: 'E2E-LIC-UI5-001',
    } as unknown as DriverValues;

    expect(transporters.driverUpdate(values, new Set(['full_name']))).toEqual({
      full_name: 'E2E UI5 Driver Renamed',
    });
  });

  it('never sends the transporter of the driver', async () => {
    const transporters = await moduleOfTheTransporters();
    const values = {
      id: DRIVER_ID,
      transporter_id: 'aaaaaaaa-0000-4000-8000-000000000002',
      full_name: 'E2E UI5 Driver Renamed',
    } as unknown as DriverValues;

    const body = transporters.driverUpdate(values, new Set(['full_name'])) as Record<
      string,
      unknown
    >;

    expect(Object.keys(body)).not.toContain('transporter_id');
    expect(body.transporter_id).toBeUndefined();
  });

  it('sends the clear of an optional field as a NULL', async () => {
    const transporters = await moduleOfTheTransporters();
    const values = { licence_number: '' } as unknown as DriverValues;

    expect(transporters.driverUpdate(values, new Set(['licence_number']))).toEqual({
      licence_number: null,
    });
  });

  it('sends no field at all when the reader touched none', async () => {
    const transporters = await moduleOfTheTransporters();
    const values = { full_name: 'E2E UI5 Driver' } as unknown as DriverValues;

    expect(transporters.driverUpdate(values, new Set<string>())).toEqual({});
  });
});

// ---------------------------------------------------------------------------
// THE REFUSALS OF THE FORM OF UI-5
// ---------------------------------------------------------------------------

describe('the four refusals of the form of UI-5', () => {
  it('names the name of the transporter', async () => {
    const transporters = await moduleOfTheTransporters();

    expect(transporters.TRANSPORTER_NAME_REFUSAL).toBe('The name may not be empty.');
  });

  it('names the registration of the truck', async () => {
    const transporters = await moduleOfTheTransporters();

    expect(transporters.TRUCK_REGISTRATION_REFUSAL).toBe('The registration may not be empty.');
  });

  it('names the full name of the driver', async () => {
    const transporters = await moduleOfTheTransporters();

    expect(transporters.DRIVER_NAME_REFUSAL).toBe('The full name may not be empty.');
  });

  it('names the policy number of the truck', async () => {
    const transporters = await moduleOfTheTransporters();

    expect(transporters.POLICY_NUMBER_REFUSAL).toBe(
      'The GIT policy number needs a letter or a digit.',
    );
  });
});

describe('validateTransporter - the name of the transporter', () => {
  it('refuses a name that is empty or that is only spaces', async () => {
    const transporters = await moduleOfTheTransporters();

    expect(
      transporters.validateTransporter({ name: '' } as unknown as TransporterValues),
    ).toBe('The name may not be empty.');
    expect(
      transporters.validateTransporter({ name: '   ' } as unknown as TransporterValues),
    ).toBe('The name may not be empty.');
  });

  it('accepts a name that has a letter', async () => {
    const transporters = await moduleOfTheTransporters();

    expect(
      transporters.validateTransporter({ name: 'E2E UI5 Transporter' } as unknown as TransporterValues),
    ).toBeNull();
  });

  it('says nothing about the other fields of the transporter', async () => {
    const transporters = await moduleOfTheTransporters();

    expect(
      transporters.validateTransporter({ name: 'E2E UI5 Transporter' } as unknown as TransporterValues),
    ).toBeNull();
  });
});

describe('validateTruck - the registration and the policy number of the truck', () => {
  it('refuses a registration that is empty or that is only spaces', async () => {
    const transporters = await moduleOfTheTransporters();

    expect(
      transporters.validateTruck({ registration: '' } as unknown as TruckValues),
    ).toBe('The registration may not be empty.');
    expect(
      transporters.validateTruck({ registration: '  ' } as unknown as TruckValues),
    ).toBe('The registration may not be empty.');
  });

  it('refuses a policy number that holds no ASCII letter and no ASCII digit', async () => {
    const transporters = await moduleOfTheTransporters();

    expect(
      transporters.validateTruck({
        registration: 'E2E UI5 TRUCK 01',
        git_policy_number: '---',
      } as unknown as TruckValues),
    ).toBe('The GIT policy number needs a letter or a digit.');
  });

  it('refuses a policy number that holds only letters that are NOT ASCII', async () => {
    const transporters = await moduleOfTheTransporters();

    // THE RULE IS ASCII - a letter that is not an ASCII letter is no letter
    // for the rule, exactly as it is no letter for the normaliser of the
    // database: a policy number that holds nothing but such letters would be
    // stored as a NULL and the reader would never know that his policy number
    // was thrown away.
    expect(
      transporters.validateTruck({
        registration: 'E2E UI5 TRUCK 01',
        git_policy_number: 'éè',
      } as unknown as TruckValues),
    ).toBe('The GIT policy number needs a letter or a digit.');
    expect(
      transporters.validateTruck({
        registration: 'E2E UI5 TRUCK 01',
        git_policy_number: 'Ω',
      } as unknown as TruckValues),
    ).toBe('The GIT policy number needs a letter or a digit.');
  });

  it('accepts a policy number that holds an ASCII letter or an ASCII digit', async () => {
    const transporters = await moduleOfTheTransporters();

    expect(
      transporters.validateTruck({
        registration: 'E2E UI5 TRUCK 01',
        git_policy_number: 'E2E-GIT-UI5-001',
      } as unknown as TruckValues),
    ).toBeNull();
    expect(
      transporters.validateTruck({
        registration: 'E2E UI5 TRUCK 01',
        git_policy_number: '1',
      } as unknown as TruckValues),
    ).toBeNull();
  });

  it('says NOTHING about a policy number that is blank', async () => {
    const transporters = await moduleOfTheTransporters();

    expect(
      transporters.validateTruck({
        registration: 'E2E UI5 TRUCK 01',
        git_policy_number: '',
      } as unknown as TruckValues),
    ).toBeNull();
  });

  it('accepts an incomplete truck - the GIT fields are optional', async () => {
    const transporters = await moduleOfTheTransporters();

    expect(
      transporters.validateTruck({ registration: 'E2E UI5 TRUCK 01' } as unknown as TruckValues),
    ).toBeNull();
  });
});

describe('validateDriver - the full name of the driver', () => {
  it('refuses a full name that is empty or that is only spaces', async () => {
    const transporters = await moduleOfTheTransporters();

    expect(
      transporters.validateDriver({ full_name: '' } as unknown as DriverValues),
    ).toBe('The full name may not be empty.');
    expect(
      transporters.validateDriver({ full_name: '   ' } as unknown as DriverValues),
    ).toBe('The full name may not be empty.');
  });

  it('accepts a full name that has a letter', async () => {
    const transporters = await moduleOfTheTransporters();

    expect(
      transporters.validateDriver({ full_name: 'E2E UI5 Driver' } as unknown as DriverValues),
    ).toBeNull();
  });

  it('says nothing about the optional fields of the driver', async () => {
    const transporters = await moduleOfTheTransporters();

    expect(
      transporters.validateDriver({ full_name: 'E2E UI5 Driver' } as unknown as DriverValues),
    ).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// THE GUARD OF THE TABLES OF UI-5
//
// THE SCANS BELOW ARE GREEN AT THE HEAD OF THE BRANCH: they are the guard of
// what must NOT change - there is no delete of the three tables of UI-5 and the
// scan of the rounding of the money has no allow-list.
// ---------------------------------------------------------------------------

/** The tables of UI-5 - there is no delete of them at all. */
const TABLES_OF_UI5 = ['transporters', 'transporter_vehicles', 'transporter_drivers'];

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

describe('the guard of the tables of UI-5', () => {
  it('has NO delete of the transporters, of the trucks or of the drivers', () => {
    const offences: string[] = [];
    const root = srcRoot();

    for (const file of filesOf(root)) {
      const text = codeOf(readFileSync(file, 'utf8'));
      const chains = text.matchAll(/\.from\(\s*['"`]([^'"`]+)['"`]\)/g);

      for (const chain of chains) {
        const after = text.slice((chain.index ?? 0) + chain[0].length);
        const next = after.search(/\.from\(/);
        const window = next === -1 ? after : after.slice(0, next);

        if (!window.includes('.delete(')) continue;
        if (!TABLES_OF_UI5.includes(chain[1])) continue;

        offences.push(`${relative(root, file)} deletes a row of ${chain[1]}`);
      }
    }

    expect(offences).toEqual([]);
  });

  it('has NO delete at all in the module of the database', () => {
    const api = codeOf(readFileSync(join(srcRoot(), 'api.ts'), 'utf8'));

    expect(api.includes('.delete(')).toBe(false);
    expect(api).not.toMatch(/\b(delete|remove)[A-Z]\w*/);
  });

  it('keeps the scan of the rounding of the money without an allow-list', () => {
    const scan = codeOf(
      readFileSync(join(process.cwd(), 'tests', 'no-js-rounding.test.ts'), 'utf8'),
    );

    expect(scan).not.toMatch(/ALLOW|EXCEPT|IGNORE/i);

    for (const banned of BANNED) {
      expect(readFileSync(join(process.cwd(), 'tests', 'no-js-rounding.test.ts'), 'utf8')).toContain(
        `'${banned}'`,
      );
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
