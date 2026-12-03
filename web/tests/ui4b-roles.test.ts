import { describe, expect, it } from 'vitest';

import { canWriteCustomers, landingPathFor, routeFor } from '../src/roles';
import { pathFor, routeFromPath } from '../src/router';

// ---------------------------------------------------------------------------
// THE ROLES AND THE ROUTES OF UI-4b.
//
// THE MATRIX OF THE PLAN (section 3):
//
//   | Capability                    | Finance | Administration | Operations | Management |
//   | Read customer/contact/template| Read    | Read            | Read       | Read       |
//   | Create/edit customer          | None    | Write           | None       | Write      |
//   | Create/edit contact           | None    | Write           | None       | Write      |
//   | Create/edit template item     | None    | Write           | None       | Write      |
//   | Delete any onboarding row     | None    | None            | None       | None      |
//
// THESE PREDICATES ARE PRESENTATION ONLY
//   They choose the buttons - the guard of the data stays in the RLS, in the
//   grants and in the triggers of the database.  A hidden button is a
//   convenience and never a security.
//
// THE CONTRACT
//   canWriteCustomers(role)   the write of the customers, of the contacts and
//                             of the POD checklist templates - ONE predicate
//                             for the three of them
//   landingPathFor(profile)   the screen where a role lands: administration
//                             lands on the customers and the other three
//                             office roles keep their loads
//   routeFor(profile)         UNCHANGED - it stays the gate of the access and
//                             it still answers 'loads' or 'no-access'
//
// THE ROUTES
//   /customers            the list of the customers
//   /customers/<uuid>     a customer with its contacts and its checklist
//
//   The uuid is read like PostgreSQL reads it: the letters of its case do not
//   matter - a deep link that a machine wrote with the letters of its own
//   opens the same customer.
//
// THE ROLES THAT GET NO INTERFACE
//   Hermes, a customer and a transporter are not users of the interface, and
//   an inactive user and a user without a row of app_users get nothing either:
//   they land on no-access and they make NO business request at all.
// ---------------------------------------------------------------------------

/** The four office roles - they all read the customers. */
const OFFICE = ['finance', 'administration', 'operations', 'management'];

/** The roles that get no interface at all. */
const OUTSIDERS = ['hermes', 'customer', 'transporter'];

/** The uuid of the customer of the tests - the letters are in upper case. */
const CUSTOMER_ID = 'AAAAAAAA-BBBB-4CCC-8DDD-EEEEEEEEEEEE';

describe('canWriteCustomers - the write of the customers, of the contacts and of the checklist', () => {
  it('lets administration write', () => {
    expect(canWriteCustomers('administration')).toBe(true);
  });

  it('lets management write', () => {
    expect(canWriteCustomers('management')).toBe(true);
  });

  it('does not let finance write', () => {
    expect(canWriteCustomers('finance')).toBe(false);
  });

  it('does not let operations write', () => {
    expect(canWriteCustomers('operations')).toBe(false);
  });

  it('does not let the roles that get no interface write', () => {
    for (const role of OUTSIDERS) expect(canWriteCustomers(role)).toBe(false);
  });

  it('does not let a role that the database does not know write', () => {
    expect(canWriteCustomers('wizard')).toBe(false);
  });

  it('does not let anybody without a role write', () => {
    expect(canWriteCustomers(null)).toBe(false);
    expect(canWriteCustomers(undefined)).toBe(false);
    expect(canWriteCustomers('')).toBe(false);
  });
});

describe('landingPathFor - the screen where a role lands', () => {
  it('sends administration to the customers', () => {
    expect(landingPathFor({ role: 'administration', active: true })).toBe('/customers');
  });

  it('keeps the other three office roles on the loads', () => {
    expect(landingPathFor({ role: 'finance', active: true })).toBe('/loads');
    expect(landingPathFor({ role: 'operations', active: true })).toBe('/loads');
    expect(landingPathFor({ role: 'management', active: true })).toBe('/loads');
  });

  it('sends the roles that get no interface to no-access', () => {
    for (const role of OUTSIDERS) {
      expect(landingPathFor({ role, active: true })).toBe('/no-access');
    }
  });

  it('sends an inactive user to no-access', () => {
    for (const role of OFFICE) {
      expect(landingPathFor({ role, active: false })).toBe('/no-access');
    }
  });

  it('sends a user without a row of app_users to no-access', () => {
    expect(landingPathFor(null)).toBe('/no-access');
    expect(landingPathFor(undefined)).toBe('/no-access');
    expect(landingPathFor({ role: null, active: true })).toBe('/no-access');
    expect(landingPathFor({ role: '', active: true })).toBe('/no-access');
  });

  it('sends a role that the database does not know to no-access', () => {
    expect(landingPathFor({ role: 'wizard', active: true })).toBe('/no-access');
  });
});

describe('routeFor - the gate of the access stays the gate', () => {
  it('still gives the office screen to every office role', () => {
    for (const role of OFFICE) {
      expect(routeFor({ role, active: true })).toBe('loads');
    }
  });

  it('still gives no-access to the roles that get no interface', () => {
    for (const role of OUTSIDERS) {
      expect(routeFor({ role, active: true })).toBe('no-access');
    }
  });

  it('still gives no-access to an inactive user and to no user', () => {
    expect(routeFor({ role: 'administration', active: false })).toBe('no-access');
    expect(routeFor(null)).toBe('no-access');
  });
});

describe('the routes of the customers', () => {
  it('reads the list of the customers', () => {
    expect(routeFromPath('/customers')).toEqual({ name: 'customers' });
  });

  it('reads the detail of a customer', () => {
    expect(routeFromPath(`/customers/${CUSTOMER_ID}`)).toEqual({
      name: 'customer',
      id: CUSTOMER_ID,
    });
  });

  it('reads the detail of a customer whose uuid is in lower case', () => {
    const id = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

    expect(routeFromPath(`/customers/${id}`)).toEqual({ name: 'customer', id });
  });

  it('reads nothing when the uuid of a customer is not a uuid', () => {
    expect(routeFromPath('/customers/not-a-uuid')).toEqual({ name: 'not-found' });
    expect(routeFromPath('/customers/1234')).toEqual({ name: 'not-found' });
  });

  it('gives the address of the list of the customers', () => {
    expect(pathFor({ name: 'customers' })).toBe('/customers');
  });

  it('gives the address of the detail of a customer', () => {
    expect(pathFor({ name: 'customer', id: CUSTOMER_ID })).toBe(`/customers/${CUSTOMER_ID}`);
  });

  it('does not mistake a customer for a load', () => {
    expect(routeFromPath('/loads')).toEqual({ name: 'loads' });
    expect(pathFor({ name: 'loads' })).toBe('/loads');
  });
});
