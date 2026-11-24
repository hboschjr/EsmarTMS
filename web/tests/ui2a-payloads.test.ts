import { describe, expect, it, vi } from 'vitest';

// the client of the database is the fake of the tests - the module of the
// database is never reached and there is NO network in this test
vi.mock('../src/supabase', async () => {
  const { fakeClient } = await import('./support/fake-supabase');

  return {
    supabase: fakeClient(),
    config: {
      supabaseUrl: 'https://example.supabase.co',
      supabaseAnonKey: 'public-anon-test',
      siteUrl: 'http://localhost:4173',
    },
  };
});

import {
  localDateTimeToIso,
  localInputValue,
  loadFieldsPayload,
  loadInsertPayload,
  milestoneEditPayload,
  milestoneInsertPayload,
  nextSeq,
  legEditPayload,
  legInsertPayload,
  MILESTONE_TYPES,
} from '../src/api';

// ---------------------------------------------------------------------------
// THE PAYLOADS OF UI-2A - the bodies that the interface sends.
//
// THE RULE OF EVERY PAYLOAD
//   It carries the fields of the CLIENT and nothing else:
//   * no id - the id belongs to the database;
//   * no loadcon - the loadcon belongs to the database and it is immutable;
//   * no status - the status belongs to the database (except the activation,
//     which sends ONLY the status);
//   * no created_by and no created_at - they belong to the server.
//
// THE TEXT
//   The text goes as it was typed: the interface does not trim it, does not
//   truncate it and does not substitute its own rule of the length.  The
//   database normalises the text and refuses the text that is too long.
//
// THE MONEY
//   The value of a load is the string that was typed: it is never a number of
//   JavaScript and no arithmetic is ever done on it.
//
// THE CONTRACT - the builders of src/api.ts:
//
//   loadInsertPayload(values)        the body of the INSERT of a load
//   legInsertPayload(values)         the body of the INSERT of a leg
//   legEditPayload(values)           the body of the UPDATE of a leg
//   loadFieldsPayload(values)        the body of the UPDATE of the fields
//                                    of BE-1 of a load
//   milestoneInsertPayload(values)   the body of the INSERT of a milestone
//   milestoneEditPayload(values)     the body of the UPDATE of a milestone
//   nextSeq(legs)                    the seq of the leg that comes next
//   localDateTimeToIso(value)        the ISO of a local date and time
//   localInputValue(iso)             the local date and time of an ISO
// ---------------------------------------------------------------------------

/** The id of the load of the tests. */
const LOAD_ID = '10000000-0000-4000-8000-000000000010';

/** The id of the leg of the tests. */
const LEG_ID = '20000000-0000-4000-8000-000000000020';

/** The id of the customer of the tests. */
const CUSTOMER_ID = '70000000-0000-4000-8000-000000000070';

/** The id of the transporter of the tests. */
const TRANSPORTER_ID = '30000000-0000-4000-8000-000000000030';

/** The id of the truck of the tests. */
const VEHICLE_ID = '60000000-0000-4000-8000-000000000060';

/** The id of the driver of the tests. */
const DRIVER_ID = '50000000-0000-4000-8000-000000000050';

/** The columns that belong to the server and that may never travel. */
const FORBIDDEN = ['id', 'loadcon', 'status', 'created_by', 'created_at'];

describe('loadInsertPayload - the body of the INSERT of a load', () => {
  it('carries the kind, the customer, the notes and the value', () => {
    const payload = loadInsertPayload({
      kind: 'LC',
      customerId: CUSTOMER_ID,
      notes: 'E2E test load',
      loadValue: '50000.00',
    });

    expect(payload.kind).toBe('LC');
    expect(payload.customer_id).toBe(CUSTOMER_ID);
    expect(payload.notes).toBe('E2E test load');
    expect(payload.load_value_zar).toBe('50000.00');
  });

  it('carries nothing that belongs to the server', () => {
    const payload = loadInsertPayload({
      kind: 'ML',
      customerId: CUSTOMER_ID,
      notes: 'E2E test load',
      loadValue: '50000.00',
    });

    for (const forbidden of FORBIDDEN) {
      expect(Object.keys(payload)).not.toContain(forbidden);
    }
  });

  it('carries nothing else at all', () => {
    const payload = loadInsertPayload({
      kind: 'LC',
      customerId: CUSTOMER_ID,
      notes: 'E2E test load',
      loadValue: '50000.00',
    });

    expect(Object.keys(payload).sort()).toEqual([
      'customer_id',
      'kind',
      'load_value_zar',
      'notes',
    ]);
  });

  it('sends NULL when the value is blank', () => {
    const payload = loadInsertPayload({
      kind: 'LC',
      customerId: CUSTOMER_ID,
      notes: 'E2E test load',
      loadValue: '',
    });

    expect(payload.load_value_zar).toBeNull();
  });

  it('sends NULL when the value is only spaces', () => {
    const payload = loadInsertPayload({
      kind: 'LC',
      customerId: CUSTOMER_ID,
      notes: 'E2E test load',
      loadValue: '   ',
    });

    expect(payload.load_value_zar).toBeNull();
  });

  it('keeps the value as the STRING that was typed - never a number', () => {
    const typed = '12345678901234567.89';

    const payload = loadInsertPayload({
      kind: 'LC',
      customerId: CUSTOMER_ID,
      notes: 'E2E test load',
      loadValue: typed,
    });

    expect(typeof payload.load_value_zar).toBe('string');
    expect(payload.load_value_zar).toBe(typed);
  });

  it('keeps the decimals of the value that a double would lose', () => {
    const payload = loadInsertPayload({
      kind: 'LC',
      customerId: CUSTOMER_ID,
      notes: 'E2E test load',
      loadValue: '1.005',
    });

    expect(payload.load_value_zar).toBe('1.005');
  });

  it('carries the seven fields of BE-1 when they were filled in', () => {
    const payload = loadInsertPayload({
      kind: 'LC',
      customerId: CUSTOMER_ID,
      notes: 'E2E test load',
      loadValue: '50000.00',
      customerReference: 'E2E-REF-001',
      customerRequestDetails: 'E2E test request details',
      commercialRequirements: 'E2E test commercial requirements',
      depot: 'E2E Test Depot',
      controller: 'E2E Test Controller',
    });

    expect(payload.customer_reference).toBe('E2E-REF-001');
    expect(payload.customer_request_details).toBe('E2E test request details');
    expect(payload.commercial_requirements).toBe('E2E test commercial requirements');
    expect(payload.depot).toBe('E2E Test Depot');
    expect(payload.controller).toBe('E2E Test Controller');
  });

  it('leaves the fields of BE-1 out when they were not filled in', () => {
    const payload = loadInsertPayload({
      kind: 'LC',
      customerId: CUSTOMER_ID,
      notes: 'E2E test load',
      loadValue: '50000.00',
    });

    expect(Object.keys(payload)).not.toContain('customer_reference');
    expect(Object.keys(payload)).not.toContain('customer_request_details');
    expect(Object.keys(payload)).not.toContain('commercial_requirements');
    expect(Object.keys(payload)).not.toContain('depot');
    expect(Object.keys(payload)).not.toContain('controller');
  });

  it('sends the text of BE-1 as it was typed - no trim of the interface', () => {
    const payload = loadInsertPayload({
      kind: 'LC',
      customerId: CUSTOMER_ID,
      notes: 'E2E test load',
      loadValue: '50000.00',
      customerReference: '  E2E-REF-001  ',
    });

    expect(payload.customer_reference).toBe('  E2E-REF-001  ');
  });

  it('sends a blank text of BE-1 as it was typed - the database normalises it', () => {
    const payload = loadInsertPayload({
      kind: 'LC',
      customerId: CUSTOMER_ID,
      notes: 'E2E test load',
      loadValue: '50000.00',
      customerReference: '',
    });

    expect(payload.customer_reference).toBe('');
  });
});

describe('legInsertPayload - the body of the INSERT of a leg', () => {
  it('carries the load, the seq, the addresses and the driver', () => {
    const payload = legInsertPayload({
      loadId: LOAD_ID,
      seq: 1,
      transporterId: TRANSPORTER_ID,
      vehicleId: VEHICLE_ID,
      deliveryDate: '2026-12-01',
      loadingAddress: 'E2E Test Depot',
      offloadingAddress: 'E2E Test Port',
      driverId: DRIVER_ID,
    });

    expect(payload.load_id).toBe(LOAD_ID);
    expect(payload.seq).toBe(1);
    expect(payload.transporter_id).toBe(TRANSPORTER_ID);
    expect(payload.vehicle_id).toBe(VEHICLE_ID);
    expect(payload.delivery_date).toBe('2026-12-01');
    expect(payload.loading_address).toBe('E2E Test Depot');
    expect(payload.offloading_address).toBe('E2E Test Port');
    expect(payload.driver_id).toBe(DRIVER_ID);
  });

  it('carries nothing that belongs to the server', () => {
    const payload = legInsertPayload({
      loadId: LOAD_ID,
      seq: 1,
      transporterId: TRANSPORTER_ID,
      vehicleId: VEHICLE_ID,
      deliveryDate: '2026-12-01',
      loadingAddress: 'E2E Test Depot',
      offloadingAddress: 'E2E Test Port',
      driverId: DRIVER_ID,
    });

    for (const forbidden of FORBIDDEN) {
      expect(Object.keys(payload)).not.toContain(forbidden);
    }

    expect(Object.keys(payload).sort()).toEqual([
      'delivery_date',
      'driver_id',
      'load_id',
      'loading_address',
      'offloading_address',
      'seq',
      'transporter_id',
      'vehicle_id',
    ]);
  });

  it('carries the seq as a POSITIVE INTEGER', () => {
    const payload = legInsertPayload({
      loadId: LOAD_ID,
      seq: 3,
      transporterId: null,
      vehicleId: null,
      deliveryDate: '',
      loadingAddress: 'E2E Test Depot',
      offloadingAddress: 'E2E Test Port',
      driverId: null,
    });

    expect(payload.seq).toBe(3);
    expect(Number.isInteger(payload.seq)).toBe(true);
    expect(payload.seq).toBeGreaterThan(0);
  });

  it('carries NOTHING of the leg that is not there - a draft leg may be incomplete', () => {
    const payload = legInsertPayload({
      loadId: LOAD_ID,
      seq: 1,
      transporterId: null,
      vehicleId: null,
      deliveryDate: '',
      loadingAddress: 'E2E Test Depot',
      offloadingAddress: '',
      driverId: null,
    });

    expect(payload.transporter_id).toBeNull();
    expect(payload.vehicle_id).toBeNull();
    expect(payload.delivery_date).toBeNull();
    expect(payload.driver_id).toBeNull();
  });
});

describe('legEditPayload - the body of the UPDATE of an existing leg', () => {
  it('carries the two addresses and the driver - and nothing else', () => {
    const payload = legEditPayload({
      loadingAddress: 'E2E Test Depot',
      offloadingAddress: 'E2E Test Port',
      driverId: DRIVER_ID,
    });

    expect(payload.loading_address).toBe('E2E Test Depot');
    expect(payload.offloading_address).toBe('E2E Test Port');
    expect(payload.driver_id).toBe(DRIVER_ID);

    expect(Object.keys(payload).sort()).toEqual([
      'driver_id',
      'loading_address',
      'offloading_address',
    ]);
  });

  it('sends NULL when the driver was cleared with "No driver"', () => {
    const payload = legEditPayload({
      loadingAddress: 'E2E Test Depot',
      offloadingAddress: 'E2E Test Port',
      driverId: null,
    });

    expect(payload.driver_id).toBeNull();
  });
});

describe('loadFieldsPayload - the body of the UPDATE of the fields of BE-1', () => {
  it('carries the seven columns of BE-1 and nothing else when the form carries no value', () => {
    const payload = loadFieldsPayload({
      customerReference: 'E2E-REF-001',
      customerRequestDetails: 'E2E test request details',
      commercialRequirements: 'E2E test commercial requirements',
      depot: 'E2E Test Depot',
      controller: 'E2E Test Controller',
      loadconSentToTransporterAt: '',
      loadconSentToCustomerAt: '',
    });

    expect(Object.keys(payload).sort()).toEqual([
      'commercial_requirements',
      'controller',
      'customer_reference',
      'customer_request_details',
      'depot',
      'loadcon_sent_to_customer_at',
      'loadcon_sent_to_transporter_at',
    ]);
  });

  it('carries nothing that belongs to the server', () => {
    const payload = loadFieldsPayload({
      customerReference: 'E2E-REF-001',
      customerRequestDetails: '',
      commercialRequirements: '',
      depot: '',
      controller: '',
      loadconSentToTransporterAt: '',
      loadconSentToCustomerAt: '',
    });

    for (const forbidden of FORBIDDEN) {
      expect(Object.keys(payload)).not.toContain(forbidden);
    }
  });

  it('sends the text as it was typed - the interface does not trim it', () => {
    const payload = loadFieldsPayload({
      customerReference: '  E2E-REF-001  ',
      customerRequestDetails: '   ',
      commercialRequirements: '',
      depot: '',
      controller: '',
      loadconSentToTransporterAt: '',
      loadconSentToCustomerAt: '',
    });

    expect(payload.customer_reference).toBe('  E2E-REF-001  ');
    expect(payload.customer_request_details).toBe('   ');
  });

  it('sends NULL when the loadcon was cleared', () => {
    const payload = loadFieldsPayload({
      customerReference: '',
      customerRequestDetails: '',
      commercialRequirements: '',
      depot: '',
      controller: '',
      loadconSentToTransporterAt: '',
      loadconSentToCustomerAt: '',
      originalLoadconSentToTransporterAt: '2026-11-23T08:00:00.000Z',
      originalLoadconSentToCustomerAt: '2026-11-23T09:00:00.000Z',
    });

    expect(payload.loadcon_sent_to_transporter_at).toBeNull();
    expect(payload.loadcon_sent_to_customer_at).toBeNull();
  });

  it('keeps the ISO of the server when the timestamp was not changed', () => {
    const original = '2026-11-23T08:00:00.000Z';

    const payload = loadFieldsPayload({
      customerReference: '',
      customerRequestDetails: '',
      commercialRequirements: '',
      depot: '',
      controller: '',
      loadconSentToTransporterAt: localInputValue(original),
      loadconSentToCustomerAt: '',
      originalLoadconSentToTransporterAt: original,
      originalLoadconSentToCustomerAt: null,
    });

    expect(payload.loadcon_sent_to_transporter_at).toBe(original);
  });

  it('sends the ISO of the new moment when the timestamp was changed', () => {
    const payload = loadFieldsPayload({
      customerReference: '',
      customerRequestDetails: '',
      commercialRequirements: '',
      depot: '',
      controller: '',
      loadconSentToTransporterAt: '2026-12-24T10:30',
      loadconSentToCustomerAt: '',
    });

    const sent = payload.loadcon_sent_to_transporter_at;

    expect(typeof sent).toBe('string');
    expect(sent).not.toBeNull();
    expect(new Date(String(sent)).getFullYear()).toBe(2026);
  });

  it('does NOT submit an invalid or an incomplete date', () => {
    const payload = loadFieldsPayload({
      customerReference: '',
      customerRequestDetails: '',
      commercialRequirements: '',
      depot: '',
      controller: '',
      loadconSentToTransporterAt: '2026-12-24',
      loadconSentToCustomerAt: 'not a date at all',
    });

    expect(Object.keys(payload)).not.toContain('loadcon_sent_to_transporter_at');
    expect(Object.keys(payload)).not.toContain('loadcon_sent_to_customer_at');
  });
});

// ---------------------------------------------------------------------------
// THE VALUE OF THE LOAD IN THE BODY OF THE UPDATE OF THE FIELDS.
//
// WHY A BODY OF THE UPDATE MAY CARRY THE VALUE OF THE LOAD
//   A DRAFT load may be given its value LATER: the form of the edit of a
//   draft load carries the field of the value, and what is typed there goes
//   to the database with the SAME rule as the create - a blank goes as NULL,
//   a plain decimal goes as the STRING that was typed and a text that is not
//   a plain decimal is REFUSED and NOTHING is written.
//
//   The value of a load that is NOT a draft may not change: the form of the
//   edit of such a load carries no field of the value at all, so the body of
//   that edit carries no value either.  That is the scope that was agreed -
//   the change of the value of an open load touches the GIT cover and stays
//   out of this PR.
//
// WHY AN EDIT THAT CHANGES ONLY THE REFERENCE MAY NOT CARRY THE VALUE
//   Two tabs of the same load are two screens of the same record.  The tab A
//   saves a new value and the tab B - whose screen still shows the OLD value
//   - saves only the reference.  If the body of the tab B carried the value
//   that the reader of that tab did NOT change, it would silently REVERT the
//   money of the tab A, and nobody would see it happen.  So a reference-only
//   edit must leave the value out: the value goes with the body ONLY when
//   the reader changed it.
//
//   The decision of whether the form carried a value belongs to the SCREEN
//   and not only to this helper - the helper builds what it is given - so the
//   two tabs are proved by the mocked test of the two tabs.
//
// THE BACKSTOP OF THE RULE
//   The rule of src/decimal.ts is the rule of the screen: the form refuses a
//   value that is not a plain decimal BEFORE the body is built.  The body
//   builder is the belt to the braces of that refusal - a value that is not a
//   plain decimal is NEITHER a value NOR a blank, so the body is NOT built and
//   a lost value is a gone value.
//
// THE SIGNATURE OF THE HELPER
//   The signature of loadFieldsPayload carries the loadValue: the form of the
//   edit may carry the value and the body carries it with the fields.  The
//   helper below is the real one and it is called with the real type - no
//   cast and no shadow of the helper: the contract of the value is GREEN.
// ---------------------------------------------------------------------------

/** The values of the form of the edit - with the value of the load. */
type LoadFieldsValuesWithValue = Parameters<typeof loadFieldsPayload>[0];

/** The values of the form of the edit - the same ones in every test. */
const FIELDS_OF_BE_1: LoadFieldsValuesWithValue = {
  customerReference: 'E2E-REF-001',
  customerRequestDetails: 'E2E test request details',
  commercialRequirements: 'E2E test commercial requirements',
  depot: 'E2E Test Depot',
  controller: 'E2E Test Controller',
  loadconSentToTransporterAt: '',
  loadconSentToCustomerAt: '',
};

describe('loadFieldsPayload - the value of the load in the body of the UPDATE', () => {
  it('sends NULL when the value is blank', () => {
    const payload = loadFieldsPayload({ ...FIELDS_OF_BE_1, loadValue: '' });

    expect(payload.load_value_zar).toBeNull();
  });

  it('sends NULL when the value is only spaces', () => {
    const payload = loadFieldsPayload({ ...FIELDS_OF_BE_1, loadValue: '   ' });

    expect(payload.load_value_zar).toBeNull();
  });

  it('keeps the value as the STRING that was typed - never a number', () => {
    const typed = '50000.00';

    const payload = loadFieldsPayload({ ...FIELDS_OF_BE_1, loadValue: typed });

    expect(typeof payload.load_value_zar).toBe('string');
    expect(payload.load_value_zar).toBe(typed);
  });

  it('keeps the decimals of the value that a double would lose', () => {
    const payload = loadFieldsPayload({ ...FIELDS_OF_BE_1, loadValue: '1.005' });

    expect(payload.load_value_zar).toBe('1.005');
  });

  it('does NOT refuse a negative value - the refusal of a negative is the work of the database', () => {
    const payload = loadFieldsPayload({ ...FIELDS_OF_BE_1, loadValue: '-1.5' });

    // THE DATABASE HAS THE CHECK - the interface makes no rule of its own
    // about the sign of an amount and it never refuses one in front of the
    // reader.
    expect(payload.load_value_zar).toBe('-1.5');
  });

  it('refuses a value that is not a plain decimal and builds NO body', () => {
    // '1e3' is 1000 for JavaScript and 1000.00 for Postgres - neither of
    // them was typed.  'R400 000.00' and '1,000.50' are the money of a
    // reader and not a decimal of a database.
    for (const typed of ['1e3', 'R400 000.00', '1,000.50']) {
      expect(
        () => loadFieldsPayload({ ...FIELDS_OF_BE_1, loadValue: typed }),
        typed,
      ).toThrow();
    }
  });

  it('leaves the value out when the form did not carry one at all', () => {
    // THE SEVEN COLUMNS OF BE-1 STAY SEVEN - a body without a value is the
    // body of the fields of BE-1 and nothing else.
    //
    // THIS IS THE BODY OF A REFERENCE-ONLY EDIT: the form did not carry a
    // value, so the value may NOT go out - otherwise a second tab that saved
    // a newer value of the load would be reverted in silence by an edit that
    // changed only the reference.
    const payload = loadFieldsPayload({ ...FIELDS_OF_BE_1 });

    expect(Object.keys(payload)).not.toContain('load_value_zar');
  });
});

describe('milestoneInsertPayload - the body of the INSERT of a milestone', () => {
  it('carries the leg, the type, the moment and the comment - and nothing else', () => {
    const payload = milestoneInsertPayload({
      legId: LEG_ID,
      milestoneType: 'loading',
      occurredAt: '2026-11-23T10:30',
      comment: 'E2E test milestone',
    });

    expect(payload).not.toBeNull();
    expect(payload?.leg_id).toBe(LEG_ID);
    expect(payload?.milestone_type).toBe('loading');
    expect(payload?.occurred_at).not.toBeNull();
    expect(payload?.comment).toBe('E2E test milestone');

    expect(Object.keys(payload ?? {}).sort()).toEqual([
      'comment',
      'leg_id',
      'milestone_type',
      'occurred_at',
    ]);
  });

  it('carries nothing that belongs to the server', () => {
    const payload = milestoneInsertPayload({
      legId: LEG_ID,
      milestoneType: 'loading',
      occurredAt: '2026-11-23T10:30',
      comment: '',
    });

    for (const forbidden of FORBIDDEN) {
      expect(Object.keys(payload ?? {})).not.toContain(forbidden);
    }
  });

  it('accepts every one of the six types', () => {
    for (const type of MILESTONE_TYPES) {
      const payload = milestoneInsertPayload({
        legId: LEG_ID,
        milestoneType: type,
        occurredAt: '2026-11-23T10:30',
        comment: '',
      });

      expect(payload?.milestone_type).toBe(type);
    }
  });

  it('knows the six types of the database and no other', () => {
    expect([...MILESTONE_TYPES].sort()).toEqual([
      'border_post',
      'in_transit',
      'loaded',
      'loading',
      'offloaded',
      'offloading',
    ]);
  });

  it('accepts a repeated type - the milestones repeat', () => {
    const first = milestoneInsertPayload({
      legId: LEG_ID,
      milestoneType: 'border_post',
      occurredAt: '2026-11-23T10:30',
      comment: '',
    });

    const second = milestoneInsertPayload({
      legId: LEG_ID,
      milestoneType: 'border_post',
      occurredAt: '2026-11-24T10:30',
      comment: '',
    });

    expect(first?.milestone_type).toBe('border_post');
    expect(second?.milestone_type).toBe('border_post');
  });

  it('does NOT submit an invalid or an incomplete date', () => {
    const payload = milestoneInsertPayload({
      legId: LEG_ID,
      milestoneType: 'loading',
      occurredAt: '2026-11-23',
      comment: '',
    });

    expect(payload).toBeNull();
  });

  it('sends the comment as it was typed - no trim of the interface', () => {
    const payload = milestoneInsertPayload({
      legId: LEG_ID,
      milestoneType: 'loading',
      occurredAt: '2026-11-23T10:30',
      comment: '  E2E test milestone  ',
    });

    expect(payload?.comment).toBe('  E2E test milestone  ');
  });
});

describe('milestoneEditPayload - the body of the UPDATE of a milestone', () => {
  it('carries the type, the moment and the comment - and nothing else', () => {
    const payload = milestoneEditPayload({
      milestoneType: 'offloaded',
      occurredAt: '2026-11-23T10:30',
      comment: 'E2E test milestone',
    });

    expect(Object.keys(payload ?? {}).sort()).toEqual([
      'comment',
      'milestone_type',
      'occurred_at',
    ]);

    expect(payload?.milestone_type).toBe('offloaded');
  });

  it('keeps the ISO of the server when the moment was not changed', () => {
    const original = '2026-11-23T08:00:00.000Z';

    const payload = milestoneEditPayload({
      milestoneType: 'loading',
      occurredAt: localInputValue(original),
      comment: '',
      originalOccurredAt: original,
    });

    expect(payload?.occurred_at).toBe(original);
  });

  it('does NOT submit an invalid or an incomplete date', () => {
    const payload = milestoneEditPayload({
      milestoneType: 'loading',
      occurredAt: 'not a date at all',
      comment: '',
    });

    expect(payload).toBeNull();
  });
});

describe('nextSeq - the seq of the leg that comes next', () => {
  it('is one after the legs that are there', () => {
    expect(nextSeq([{ seq: 1 }, { seq: 2 }])).toBe(3);
  });

  it('is one when there is no leg at all', () => {
    expect(nextSeq([])).toBe(1);
  });

  it('does not renumber the legs that are there', () => {
    expect(nextSeq([{ seq: 1 }, { seq: 5 }])).toBe(6);
  });

  it('ignores a leg that has no seq', () => {
    expect(nextSeq([{ seq: null }, { seq: 2 }])).toBe(3);
  });
});

describe('the local date and time', () => {
  it('becomes an ISO with an unambiguous offset', () => {
    const iso = localDateTimeToIso('2026-11-23T10:30');

    expect(iso).not.toBeNull();
    expect(String(iso)).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/);
  });

  it('keeps the wall clock of the local time', () => {
    const iso = String(localDateTimeToIso('2026-11-23T10:30'));
    const moment = new Date(iso);

    expect(moment.getFullYear()).toBe(2026);
    expect(moment.getMonth()).toBe(10);
    expect(moment.getDate()).toBe(23);
    expect(moment.getHours()).toBe(10);
    expect(moment.getMinutes()).toBe(30);
  });

  it('refuses an incomplete date', () => {
    expect(localDateTimeToIso('2026-11-23')).toBeNull();
    expect(localDateTimeToIso('10:30')).toBeNull();
    expect(localDateTimeToIso('')).toBeNull();
  });

  it('refuses a date that is not a date', () => {
    expect(localDateTimeToIso('not a date at all')).toBeNull();
    expect(localDateTimeToIso('2026-13-45T99:99')).toBeNull();
  });

  it('comes back from an ISO as the local date and time of the input', () => {
    const local = localInputValue('2026-11-23T08:00:00.000Z');

    expect(local).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);

    // the same MOMENT - the text of the ISO is the work of the
    // implementation and the moment is the truth
    expect(new Date(String(localDateTimeToIso(local))).getTime()).toBe(
      new Date('2026-11-23T08:00:00.000Z').getTime(),
    );
  });

  it('is empty when there is no ISO at all', () => {
    expect(localInputValue(null)).toBe('');
  });
});
