import { describe, expect, it } from 'vitest';

import {
  canActivateLoad,
  canAddLeg,
  canClose,
  canCreateLoad,
  canEditLeg,
  canEditLoadFields,
  canWriteMilestone,
  routeFor,
} from '../src/roles';

describe('routeFor - the screen that a role gets', () => {
  it('sends an operations user to the loads', () => {
    expect(routeFor({ role: 'operations', active: true })).toBe('loads');
  });

  it('sends a management user to the loads', () => {
    expect(routeFor({ role: 'management', active: true })).toBe('loads');
  });

  it('sends a finance user to the loads', () => {
    expect(routeFor({ role: 'finance', active: true })).toBe('loads');
  });

  it('sends an administration user to the loads', () => {
    expect(routeFor({ role: 'administration', active: true })).toBe('loads');
  });
});

describe('routeFor - the users that get no screen', () => {
  it('gives no access to a user without an app_users row', () => {
    expect(routeFor(null)).toBe('no-access');
  });

  it('gives no access to an inactive user', () => {
    expect(routeFor({ role: 'operations', active: false })).toBe('no-access');
    expect(routeFor({ role: 'management', active: false })).toBe('no-access');
    expect(routeFor({ role: 'finance', active: false })).toBe('no-access');
    expect(routeFor({ role: 'administration', active: false })).toBe('no-access');
  });

  it('gives no access to hermes', () => {
    expect(routeFor({ role: 'hermes', active: true })).toBe('no-access');
  });

  it('gives no access to a customer', () => {
    expect(routeFor({ role: 'customer', active: true })).toBe('no-access');
  });

  it('gives no access to a transporter', () => {
    expect(routeFor({ role: 'transporter', active: true })).toBe('no-access');
  });

  it('gives no access to a role that the database does not know', () => {
    expect(routeFor({ role: 'wizard', active: true })).toBe('no-access');
  });

  it('gives no access to an empty role', () => {
    expect(routeFor({ role: '', active: true })).toBe('no-access');
  });
});

describe('canClose - the buttons that close a load or a leg', () => {
  it('lets operations close', () => {
    expect(canClose('operations')).toBe(true);
  });

  it('lets management close', () => {
    expect(canClose('management')).toBe(true);
  });

  it('does not let finance close', () => {
    expect(canClose('finance')).toBe(false);
  });

  it('does not let administration close', () => {
    expect(canClose('administration')).toBe(false);
  });

  it('does not let hermes, a customer or a transporter close', () => {
    expect(canClose('hermes')).toBe(false);
    expect(canClose('customer')).toBe(false);
    expect(canClose('transporter')).toBe(false);
  });

  it('does not let a role that the database does not know close', () => {
    expect(canClose('wizard')).toBe(false);
  });

  it('does not let anybody without a role close', () => {
    expect(canClose(null)).toBe(false);
    expect(canClose(undefined)).toBe(false);
    expect(canClose('')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// THE WRITE OF UI-2A - the roles that get NO interface at all get no write
// either.
//
// The full matrix of the write is in tests/ui2a-roles.test.ts - here are the
// roles that the interface does not know: they get no screen (above) and they
// get no write button either.
// ---------------------------------------------------------------------------

describe('the write predicates of UI-2A - the roles that get no interface', () => {
  it('gives no write to hermes, a customer or a transporter', () => {
    for (const role of ['hermes', 'customer', 'transporter']) {
      expect(canCreateLoad(role)).toBe(false);
      expect(canAddLeg(role, 'draft')).toBe(false);
      expect(canActivateLoad(role, 'draft')).toBe(false);
      expect(canEditLoadFields(role, 'active')).toBe(false);
      expect(canEditLeg(role, 'active', 'active')).toBe(false);
      expect(canWriteMilestone(role, 'active', 'active')).toBe(false);
    }
  });

  it('gives no write to a role that the database does not know', () => {
    expect(canCreateLoad('wizard')).toBe(false);
    expect(canAddLeg('wizard', 'draft')).toBe(false);
    expect(canActivateLoad('wizard', 'draft')).toBe(false);
    expect(canEditLoadFields('wizard', 'active')).toBe(false);
    expect(canEditLeg('wizard', 'active', 'active')).toBe(false);
    expect(canWriteMilestone('wizard', 'active', 'active')).toBe(false);
  });
});
