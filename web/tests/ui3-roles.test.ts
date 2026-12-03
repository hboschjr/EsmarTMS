import { describe, expect, it } from 'vitest';

import {
  canAddLeg,
  canCreateOverride,
  canEditClosedLeg,
  canEditClosedLoad,
  canEditLeg,
  canEditLoadFields,
  canReadOverrideHistory,
  canWriteMilestone,
} from '../src/roles';

// ---------------------------------------------------------------------------
// THE PREDICATES OF UI-3 - they live in src/roles.ts.
//
// THE MATRIX OF THE PLAN (section 3):
//
//   | Capability                    | Finance | Administration | Operations | Management |
//   | Read load/leg and history     | Read    | Read            | Read       | Read       |
//   | Insert GIT override           | None    | None            | None       | Insert only|
//   | Edit delivered/cancelled      | Read    | Read            | Read       | Changed    |
//   |   load/leg                    | only    | only            | only       | fields +   |
//   |                              |         |                 |            | fresh reason|
//   | Reopen/delete/new leg         | None    | None            | None       | None       |
//
// THESE PREDICATES ARE PRESENTATION ONLY
//   They choose the buttons - the guard of the data stays in the RLS, in the
//   grants and in the triggers of the database.  A hidden button is a
//   convenience and never a security.
//
// THE CONTRACT
//   canReadOverrideHistory(role)            the history of the grants
//   canCreateOverride(role)                 the button that grants
//   canEditClosedLoad(role, loadStatus)     the button that edits a closed load
//   canEditClosedLeg(role, legStatus)       the button that edits a closed leg
//
//   Every one of them answers false for a role that the interface does not
//   know, for an empty role and for no role at all.
//
// THERE IS NO PREDICATE FOR THE CLOSED PARENT
//   A milestone, a new leg, a reopen and a delete of a closed row stay
//   FORBIDDEN for management as well - the predicates of UI-2 keep their
//   answer and no new one opens them.
// ---------------------------------------------------------------------------

/** The four office roles - they all read the history. */
const OFFICE = ['finance', 'administration', 'operations', 'management'];

/** The roles that only read the business data. */
const READERS = ['finance', 'administration'];

/** The roles that get no interface at all. */
const OUTSIDERS = ['hermes', 'customer', 'transporter'];

/** The status of a row that may still be written. */
const OPEN = 'active';

/** The statuses that close a row for ever. */
const CLOSED = ['delivered', 'cancelled'];

describe('canReadOverrideHistory - the history of the grants', () => {
  it('lets every office role read the history', () => {
    for (const role of OFFICE) expect(canReadOverrideHistory(role)).toBe(true);
  });

  it('does not let the roles that get no interface read the history', () => {
    for (const role of OUTSIDERS) expect(canReadOverrideHistory(role)).toBe(false);
  });

  it('does not let a role that the database does not know read the history', () => {
    expect(canReadOverrideHistory('wizard')).toBe(false);
    expect(canReadOverrideHistory('')).toBe(false);
    expect(canReadOverrideHistory(null)).toBe(false);
    expect(canReadOverrideHistory(undefined)).toBe(false);
  });

  it('reads the role whatever its case is', () => {
    expect(canReadOverrideHistory('Operations')).toBe(true);
    expect(canReadOverrideHistory('MANAGEMENT')).toBe(true);
  });
});

describe('canCreateOverride - the button that grants', () => {
  it('lets management grant', () => {
    expect(canCreateOverride('management')).toBe(true);
  });

  it('does not let operations grant', () => {
    expect(canCreateOverride('operations')).toBe(false);
  });

  it('does not let the roles that only read grant', () => {
    for (const role of READERS) expect(canCreateOverride(role)).toBe(false);
  });

  it('does not let the roles that get no interface grant', () => {
    for (const role of OUTSIDERS) expect(canCreateOverride(role)).toBe(false);
  });

  it('does not let a role that the database does not know grant', () => {
    expect(canCreateOverride('wizard')).toBe(false);
    expect(canCreateOverride('')).toBe(false);
    expect(canCreateOverride(null)).toBe(false);
    expect(canCreateOverride(undefined)).toBe(false);
  });

  it('reads the role whatever its case is', () => {
    expect(canCreateOverride('Management')).toBe(true);
  });
});

describe('canEditClosedLoad - the button that edits a closed load', () => {
  it('lets management edit a delivered load', () => {
    expect(canEditClosedLoad('management', 'delivered')).toBe(true);
  });

  it('lets management edit a cancelled load', () => {
    expect(canEditClosedLoad('management', 'cancelled')).toBe(true);
  });

  it('does not let the roles that only read edit a closed load', () => {
    for (const role of READERS) {
      for (const status of CLOSED) expect(canEditClosedLoad(role, status)).toBe(false);
    }
  });

  it('does not let operations edit a closed load', () => {
    for (const status of CLOSED) expect(canEditClosedLoad('operations', status)).toBe(false);
  });

  it('does not let the roles that get no interface edit a closed load', () => {
    for (const role of OUTSIDERS) {
      for (const status of CLOSED) expect(canEditClosedLoad(role, status)).toBe(false);
    }
  });

  it('does not let management edit a load that is NOT closed', () => {
    expect(canEditClosedLoad('management', OPEN)).toBe(false);
    expect(canEditClosedLoad('management', 'draft')).toBe(false);
  });

  it('does not let anybody edit a load when there is no role at all', () => {
    expect(canEditClosedLoad(null, 'delivered')).toBe(false);
    expect(canEditClosedLoad(undefined, 'delivered')).toBe(false);
    expect(canEditClosedLoad('', 'delivered')).toBe(false);
  });
});

describe('canEditClosedLeg - the button that edits a closed leg', () => {
  it('lets management edit a delivered leg', () => {
    expect(canEditClosedLeg('management', 'delivered')).toBe(true);
  });

  it('lets management edit a cancelled leg', () => {
    expect(canEditClosedLeg('management', 'cancelled')).toBe(true);
  });

  it('does not let the roles that only read edit a closed leg', () => {
    for (const role of READERS) {
      for (const status of CLOSED) expect(canEditClosedLeg(role, status)).toBe(false);
    }
  });

  it('does not let operations edit a closed leg', () => {
    for (const status of CLOSED) expect(canEditClosedLeg('operations', status)).toBe(false);
  });

  it('does not let the roles that get no interface edit a closed leg', () => {
    for (const role of OUTSIDERS) {
      for (const status of CLOSED) expect(canEditClosedLeg(role, status)).toBe(false);
    }
  });

  it('does not let management edit a leg that is NOT closed', () => {
    expect(canEditClosedLeg('management', OPEN)).toBe(false);
    expect(canEditClosedLeg('management', 'planned')).toBe(false);
  });

  it('does not let anybody edit a leg when there is no role at all', () => {
    expect(canEditClosedLeg(null, 'delivered')).toBe(false);
    expect(canEditClosedLeg(undefined, 'delivered')).toBe(false);
    expect(canEditClosedLeg('', 'delivered')).toBe(false);
  });
});

describe('the predicates of UI-2 keep their answer - UI-3 opens nothing', () => {
  it('does not let a new leg be added to a closed load - not even for management', () => {
    for (const status of CLOSED) {
      expect(canAddLeg('management', status)).toBe(false);
      expect(canAddLeg('operations', status)).toBe(false);
    }
  });

  it('does not let the fields of BE-1 be edited on a closed load', () => {
    for (const status of CLOSED) {
      expect(canEditLoadFields('management', status)).toBe(false);
      expect(canEditLoadFields('operations', status)).toBe(false);
    }
  });

  it('does not let a closed leg be edited the way of UI-2', () => {
    for (const status of CLOSED) {
      expect(canEditLeg('management', OPEN, status)).toBe(false);
      expect(canEditLeg('operations', OPEN, status)).toBe(false);
    }
  });

  it('does not let a milestone be written under a closed parent', () => {
    for (const status of CLOSED) {
      expect(canWriteMilestone('management', OPEN, status)).toBe(false);
      expect(canWriteMilestone('management', status, OPEN)).toBe(false);
      expect(canWriteMilestone('operations', OPEN, status)).toBe(false);
      expect(canWriteMilestone('operations', status, OPEN)).toBe(false);
    }
  });
});
