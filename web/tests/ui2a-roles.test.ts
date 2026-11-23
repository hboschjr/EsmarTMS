import { describe, expect, it } from 'vitest';

import {
  canActivateLoad,
  canAddLeg,
  canCreateLoad,
  canEditLeg,
  canEditLoadFields,
  canWriteMilestone,
} from '../src/roles';

// ---------------------------------------------------------------------------
// THE PREDICATES OF THE WRITE OF UI-2A - they live in src/roles.ts.
//
// THE MATRIX OF THE PLAN (section 4) - "Open" means that the parent is
// neither delivered nor cancelled:
//
//   | Capability             | Finance | Administration | Operations | Management |
//   | Load create            | Hidden  | Hidden          | Create     | Create     |
//   | Leg create/add         | Hidden  | Hidden          | Add        | Add        |
//   | Activation             | Hidden  | Hidden          | Draft      | Draft      |
//   | BE-1 load fields       | Read    | Read            | Edit open  | Edit open  |
//   | BE-1 leg fields        | Read    | Read            | Edit open  | Edit open  |
//   | Milestone add/edit     | Hidden  | Hidden          | Write open | Write open |
//
// THESE PREDICATES ARE PRESENTATION ONLY
//   They choose the buttons - the guard of the data stays in the RLS, in the
//   grants and in the triggers of the database.  A hidden button is a
//   convenience and never a security.
//
// THE CONTRACT
//   canCreateLoad(role)
//   canAddLeg(role, loadStatus)
//   canActivateLoad(role, loadStatus)
//   canEditLoadFields(role, loadStatus)
//   canEditLeg(role, loadStatus, legStatus)
//   canWriteMilestone(role, loadStatus, legStatus)
//
//   Every one of them answers false for a role that the interface does not
//   know, for an empty role and for no role at all.
// ---------------------------------------------------------------------------

/** The roles that may write - operations and management. */
const WRITERS = ['operations', 'management'];

/** The roles that only read. */
const READERS = ['finance', 'administration'];

/** The roles that get no interface at all. */
const OUTSIDERS = ['hermes', 'customer', 'transporter'];

/** The status of a row that may still be written. */
const OPEN = 'active';

/** The status of a row that is born. */
const DRAFT = 'draft';

/** The statuses that close a row for ever. */
const CLOSED = ['delivered', 'cancelled'];

describe('canCreateLoad - the button that creates a draft load', () => {
  it('lets operations create', () => {
    expect(canCreateLoad('operations')).toBe(true);
  });

  it('lets management create', () => {
    expect(canCreateLoad('management')).toBe(true);
  });

  it('does not let finance create', () => {
    expect(canCreateLoad('finance')).toBe(false);
  });

  it('does not let administration create', () => {
    expect(canCreateLoad('administration')).toBe(false);
  });

  it('does not let the roles that get no interface create', () => {
    for (const role of OUTSIDERS) expect(canCreateLoad(role)).toBe(false);
  });

  it('does not let a role that the database does not know create', () => {
    expect(canCreateLoad('wizard')).toBe(false);
    expect(canCreateLoad('')).toBe(false);
    expect(canCreateLoad(null)).toBe(false);
    expect(canCreateLoad(undefined)).toBe(false);
  });

  it('reads the role whatever its case is', () => {
    expect(canCreateLoad('Operations')).toBe(true);
    expect(canCreateLoad('MANAGEMENT')).toBe(true);
  });
});

describe('canAddLeg - the button that adds a leg', () => {
  it('lets operations and management add a leg on an open load', () => {
    for (const role of WRITERS) {
      expect(canAddLeg(role, DRAFT)).toBe(true);
      expect(canAddLeg(role, OPEN)).toBe(true);
    }
  });

  it('hides the button of a closed load - for management too', () => {
    for (const role of WRITERS) {
      for (const status of CLOSED) expect(canAddLeg(role, status)).toBe(false);
    }
  });

  it('hides the button of the roles that only read', () => {
    for (const role of READERS) expect(canAddLeg(role, OPEN)).toBe(false);
  });

  it('hides the button of the roles that get no interface', () => {
    for (const role of OUTSIDERS) expect(canAddLeg(role, OPEN)).toBe(false);
  });

  it('hides the button when there is no role at all', () => {
    expect(canAddLeg(null, OPEN)).toBe(false);
    expect(canAddLeg(undefined, OPEN)).toBe(false);
    expect(canAddLeg('', OPEN)).toBe(false);
  });
});

describe('canActivateLoad - the button that activates a draft', () => {
  it('lets operations and management activate a draft', () => {
    for (const role of WRITERS) expect(canActivateLoad(role, DRAFT)).toBe(true);
  });

  it('hides the button of a load that is not a draft any more', () => {
    for (const role of WRITERS) {
      expect(canActivateLoad(role, OPEN)).toBe(false);
      expect(canActivateLoad(role, 'delivered')).toBe(false);
      expect(canActivateLoad(role, 'cancelled')).toBe(false);
    }
  });

  it('hides the button of the roles that only read', () => {
    for (const role of READERS) expect(canActivateLoad(role, DRAFT)).toBe(false);
  });

  it('hides the button of the roles that get no interface', () => {
    for (const role of OUTSIDERS) expect(canActivateLoad(role, DRAFT)).toBe(false);
  });

  it('hides the button when there is no role at all', () => {
    expect(canActivateLoad(null, DRAFT)).toBe(false);
    expect(canActivateLoad(undefined, DRAFT)).toBe(false);
    expect(canActivateLoad('', DRAFT)).toBe(false);
  });
});

describe('canEditLoadFields - the button that edits the fields of BE-1', () => {
  it('lets operations and management edit an open load', () => {
    for (const role of WRITERS) {
      expect(canEditLoadFields(role, DRAFT)).toBe(true);
      expect(canEditLoadFields(role, OPEN)).toBe(true);
    }
  });

  it('hides the button of a closed load - for management too', () => {
    for (const role of WRITERS) {
      for (const status of CLOSED) expect(canEditLoadFields(role, status)).toBe(false);
    }
  });

  it('hides the button of the roles that only read', () => {
    for (const role of READERS) expect(canEditLoadFields(role, OPEN)).toBe(false);
  });

  it('hides the button of the roles that get no interface', () => {
    for (const role of OUTSIDERS) expect(canEditLoadFields(role, OPEN)).toBe(false);
  });

  it('hides the button when there is no role at all', () => {
    expect(canEditLoadFields(null, OPEN)).toBe(false);
    expect(canEditLoadFields(undefined, OPEN)).toBe(false);
    expect(canEditLoadFields('', OPEN)).toBe(false);
  });
});

describe('canEditLeg - the button that edits the addresses and the driver', () => {
  it('lets operations and management edit while both parents are open', () => {
    for (const role of WRITERS) {
      expect(canEditLeg(role, OPEN, OPEN)).toBe(true);
      expect(canEditLeg(role, DRAFT, 'planned')).toBe(true);
    }
  });

  it('hides the button when the leg is closed', () => {
    for (const role of WRITERS) {
      for (const status of CLOSED) expect(canEditLeg(role, OPEN, status)).toBe(false);
    }
  });

  it('hides the button when the load is closed', () => {
    for (const role of WRITERS) {
      for (const status of CLOSED) expect(canEditLeg(role, status, OPEN)).toBe(false);
    }
  });

  it('hides the button of the roles that only read', () => {
    expect(canEditLeg('finance', OPEN, OPEN)).toBe(false);
    expect(canEditLeg('administration', OPEN, OPEN)).toBe(false);
  });

  it('hides the button of the roles that get no interface', () => {
    for (const role of OUTSIDERS) expect(canEditLeg(role, OPEN, OPEN)).toBe(false);
  });

  it('hides the button when there is no role at all', () => {
    expect(canEditLeg(null, OPEN, OPEN)).toBe(false);
    expect(canEditLeg(undefined, OPEN, OPEN)).toBe(false);
    expect(canEditLeg('', OPEN, OPEN)).toBe(false);
  });
});

describe('canWriteMilestone - the buttons that add and edit a milestone', () => {
  it('lets operations and management write while both parents are open', () => {
    for (const role of WRITERS) {
      expect(canWriteMilestone(role, OPEN, OPEN)).toBe(true);
      expect(canWriteMilestone(role, DRAFT, 'planned')).toBe(true);
    }
  });

  it('hides the button when the leg is closed', () => {
    for (const role of WRITERS) {
      for (const status of CLOSED) expect(canWriteMilestone(role, OPEN, status)).toBe(false);
    }
  });

  it('hides the button when the load is closed', () => {
    for (const role of WRITERS) {
      for (const status of CLOSED) expect(canWriteMilestone(role, status, OPEN)).toBe(false);
    }
  });

  it('hides the button of the roles that only read', () => {
    expect(canWriteMilestone('finance', OPEN, OPEN)).toBe(false);
    expect(canWriteMilestone('administration', OPEN, OPEN)).toBe(false);
  });

  it('hides the button of the roles that get no interface', () => {
    for (const role of OUTSIDERS) expect(canWriteMilestone(role, OPEN, OPEN)).toBe(false);
  });

  it('hides the button when there is no role at all', () => {
    expect(canWriteMilestone(null, OPEN, OPEN)).toBe(false);
    expect(canWriteMilestone(undefined, OPEN, OPEN)).toBe(false);
    expect(canWriteMilestone('', OPEN, OPEN)).toBe(false);
  });
});
