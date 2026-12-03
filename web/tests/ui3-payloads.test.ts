import { describe, expect, it, vi } from 'vitest';

// ---------------------------------------------------------------------------
// THE BODIES OF UI-3.
//
// The bodies are pure functions of src/api.ts - the client of the database is
// the fake of the tests (there is no network in this file).
// ---------------------------------------------------------------------------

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
  lockedLegEditPayload,
  lockedLoadEditPayload,
  overrideInsertPayload,
} from '../src/api';

// ---------------------------------------------------------------------------
// THE BODIES OF UI-3.
//
// THE BODY OF A GRANT - the five fields of the client and nothing else:
//   leg_id, reason, granted_vehicle_id, granted_value_zar and
//   granted_delivery_date.  The id, the maker, the moment, the snapshot of
//   the policy and the fields of the voiding belong to the SERVER - the
//   client never sends them and never sends them empty either.
//
// THE BODY OF AN EDIT OF A CLOSED ROW - the fields that were TOUCHED and the
//   reason, and nothing else:
//   * a load: the seven fields of BE-1, the value of the load and the reason;
//   * a leg: the two addresses, the driver, the truck, the day and the reason.
//
//   The status, the id, the loadcon, the kind, the load of the leg, the
//   maker, the moment, the sequence, the transporter and the snapshot of the
//   GIT belong to the server - they are never in the body.
//
//   A field that was NOT touched is NOT in the body: the edit of another
//   field may never revert what another session saved in the meantime.
//
//   NO CHANGE - NO WRITE
//   When no field of the business was touched, the body is null: the screen
//   writes NOTHING and it says exactly "No change was saved.".
//
// THE CONTRACT
//   overrideInsertPayload(values)   the body of the INSERT of a grant
//   lockedLoadEditPayload(values)   the body of the UPDATE of a closed load
//                                  - null when nothing changed
//   lockedLegEditPayload(values)    the body of the UPDATE of a closed leg
//                                  - null when nothing changed
//
// THE MONEY IS TEXT
//   The value of the load and the value of the grant travel as the STRING
//   that was typed - never as a number of JavaScript and never rounded.  The
//   rounding of an amount is the work of the database (the function
//   private.round_zar).
// ---------------------------------------------------------------------------

/** The id of the leg of the tests. */
const LEG_ID = '20000000-0000-4000-8000-000000000020';

/** The id of the truck of the grant. */
const VEHICLE_ID = '30000000-0000-4000-8000-000000000030';

/** A reason that the rule of the server accepts. */
const REASON = 'The customer confirmed the value by phone';

describe('overrideInsertPayload - the body of the INSERT of a grant', () => {
  it('carries EXACTLY the five fields of the client', () => {
    const payload = overrideInsertPayload({
      legId: LEG_ID,
      reason: REASON,
      grantedVehicleId: VEHICLE_ID,
      grantedValueZar: '75000.00',
      grantedDeliveryDate: '2030-01-01',
    });

    expect(Object.keys(payload).sort()).toEqual([
      'granted_delivery_date',
      'granted_value_zar',
      'granted_vehicle_id',
      'leg_id',
      'reason',
    ]);
  });

  it('carries the leg, the reason, the truck, the value and the day', () => {
    const payload = overrideInsertPayload({
      legId: LEG_ID,
      reason: REASON,
      grantedVehicleId: VEHICLE_ID,
      grantedValueZar: '75000.00',
      grantedDeliveryDate: '2030-01-01',
    });

    expect(payload.leg_id).toBe(LEG_ID);
    expect(payload.reason).toBe(REASON);
    expect(payload.granted_vehicle_id).toBe(VEHICLE_ID);
    expect(payload.granted_value_zar).toBe('75000.00');
    expect(payload.granted_delivery_date).toBe('2030-01-01');
  });

  it('carries the value as the STRING that was typed - never as a number', () => {
    const payload = overrideInsertPayload({
      legId: LEG_ID,
      reason: REASON,
      grantedVehicleId: VEHICLE_ID,
      grantedValueZar: '12345678901234567.89',
      grantedDeliveryDate: '2030-01-01',
    });

    expect(typeof payload.granted_value_zar).toBe('string');
    expect(payload.granted_value_zar).toBe('12345678901234567.89');
  });

  it('does NOT round the value of the grant', () => {
    const payload = overrideInsertPayload({
      legId: LEG_ID,
      reason: REASON,
      grantedVehicleId: VEHICLE_ID,
      grantedValueZar: '1.005',
      grantedDeliveryDate: '2030-01-01',
    });

    expect(payload.granted_value_zar).toBe('1.005');
  });

  it('carries the reason as it was typed - it is never trimmed', () => {
    const payload = overrideInsertPayload({
      legId: LEG_ID,
      reason: '  The customer confirmed the value by phone  ',
      grantedVehicleId: VEHICLE_ID,
      grantedValueZar: '75000.00',
      grantedDeliveryDate: '2030-01-01',
    });

    expect(payload.reason).toBe('  The customer confirmed the value by phone  ');
  });

  it('sends NO key of the server - not even an empty one', () => {
    const payload = overrideInsertPayload({
      legId: LEG_ID,
      reason: REASON,
      grantedVehicleId: VEHICLE_ID,
      grantedValueZar: '75000.00',
      grantedDeliveryDate: '2030-01-01',
    });

    for (const key of [
      'id',
      'created_by',
      'created_at',
      'updated_at',
      'granted_policy_number',
      'granted_cover_limit_zar',
      'granted_policy_expiry',
      'voided_at',
      'voided_reason',
      'status',
    ]) {
      expect(Object.prototype.hasOwnProperty.call(payload, key)).toBe(false);
    }
  });
});

describe('lockedLoadEditPayload - the body of the UPDATE of a closed load', () => {
  it('carries the fields that were touched and the reason', () => {
    const payload = lockedLoadEditPayload({
      editReason: REASON,
      depot: 'E2E Test Depot',
    });

    expect(payload).toEqual({ depot: 'E2E Test Depot', edit_reason: REASON });
  });

  it('carries ALL the fields of the edit of a closed load and nothing else', () => {
    const payload = lockedLoadEditPayload({
      editReason: REASON,
      customerReference: 'E2E-REF-001',
      customerRequestDetails: 'E2E mocked request details',
      commercialRequirements: 'E2E mocked commercial requirements',
      depot: 'E2E Test Depot',
      controller: 'E2E Test Controller',
      loadconSentToTransporterAt: '2026-12-02T08:00:00.000Z',
      loadconSentToCustomerAt: '2026-12-02T09:00:00.000Z',
      loadValue: '75000.00',
    });

    expect(Object.keys(payload ?? {}).sort()).toEqual([
      'commercial_requirements',
      'controller',
      'customer_reference',
      'customer_request_details',
      'depot',
      'edit_reason',
      'load_value_zar',
      'loadcon_sent_to_customer_at',
      'loadcon_sent_to_transporter_at',
    ]);
  });

  it('carries NO field of the server - not the status and not the snapshot', () => {
    const payload = lockedLoadEditPayload({
      editReason: REASON,
      depot: 'E2E Test Depot',
    });

    for (const key of [
      'id',
      'loadcon',
      'kind',
      'status',
      'load_id',
      'notes',
      'customer_id',
      'created_by',
      'created_at',
      'updated_at',
      'seq',
      'transporter_id',
      'git_snapshot_policy_number',
      'git_snapshot_cover_limit_zar',
      'git_snapshot_expiry',
    ]) {
      expect(Object.prototype.hasOwnProperty.call(payload ?? {}, key)).toBe(false);
    }
  });

  it('carries the value of the load as the STRING that was typed', () => {
    const payload = lockedLoadEditPayload({
      editReason: REASON,
      loadValue: '12345678901234567.89',
    });

    expect(payload?.load_value_zar).toBe('12345678901234567.89');
    expect(typeof payload?.load_value_zar).toBe('string');
  });

  it('sends a blank value as NULL - the NULL semantics of UI-2', () => {
    const payload = lockedLoadEditPayload({ editReason: REASON, loadValue: '' });

    expect(payload?.load_value_zar).toBeNull();
  });

  it('refuses a value that is not a plain decimal - it writes NOTHING', () => {
    expect(() =>
      lockedLoadEditPayload({ editReason: REASON, loadValue: '1e3' }),
    ).toThrow();
  });

  it('writes NOTHING when no field of the business was touched', () => {
    expect(lockedLoadEditPayload({ editReason: REASON })).toBeNull();
  });

  it('carries the reason as it was typed', () => {
    const payload = lockedLoadEditPayload({
      editReason: '  The customer confirmed the value by phone  ',
      depot: 'E2E Test Depot',
    });

    expect(payload?.edit_reason).toBe('  The customer confirmed the value by phone  ');
  });
});

describe('lockedLegEditPayload - the body of the UPDATE of a closed leg', () => {
  it('carries the fields that were touched and the reason', () => {
    const payload = lockedLegEditPayload({
      editReason: REASON,
      offloadingAddress: 'E2E Test Port',
    });

    expect(payload).toEqual({ offloading_address: 'E2E Test Port', edit_reason: REASON });
  });

  it('carries ALL the fields of the edit of a closed leg and nothing else', () => {
    const payload = lockedLegEditPayload({
      editReason: REASON,
      loadingAddress: 'E2E Test Loading Address',
      offloadingAddress: 'E2E Test Port',
      driverId: '60000000-0000-4000-8000-000000000060',
      vehicleId: VEHICLE_ID,
      deliveryDate: '2030-01-01',
    });

    expect(Object.keys(payload ?? {}).sort()).toEqual([
      'delivery_date',
      'driver_id',
      'edit_reason',
      'loading_address',
      'offloading_address',
      'vehicle_id',
    ]);
  });

  it('carries NO field of the server - not the status and not the snapshot', () => {
    const payload = lockedLegEditPayload({
      editReason: REASON,
      offloadingAddress: 'E2E Test Port',
    });

    for (const key of [
      'id',
      'load_id',
      'seq',
      'status',
      'transporter_id',
      'created_by',
      'created_at',
      'updated_at',
      'git_snapshot_policy_number',
      'git_snapshot_cover_limit_zar',
      'git_snapshot_expiry',
    ]) {
      expect(Object.prototype.hasOwnProperty.call(payload ?? {}, key)).toBe(false);
    }
  });

  it('sends a cleared field as NULL', () => {
    const payload = lockedLegEditPayload({
      editReason: REASON,
      driverId: '',
      vehicleId: '',
      deliveryDate: '',
    });

    expect(payload?.driver_id).toBeNull();
    expect(payload?.vehicle_id).toBeNull();
    expect(payload?.delivery_date).toBeNull();
  });

  it('writes NOTHING when no field of the business was touched', () => {
    expect(lockedLegEditPayload({ editReason: REASON })).toBeNull();
  });

  it('carries the reason as it was typed', () => {
    const payload = lockedLegEditPayload({
      editReason: '  The customer confirmed the address  ',
      offloadingAddress: 'E2E Test Port',
    });

    expect(payload?.edit_reason).toBe('  The customer confirmed the address  ');
  });
});
