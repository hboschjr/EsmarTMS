import { describe, expect, it } from 'vitest';

import * as roles from '../src/roles';

// ---------------------------------------------------------------------------
// THE ROLES OF THE MONEY OF A LEG - UI-2B.
//
// THE MATRIX OF THE MONEY
//
//   the role            the money of the legs
//   ------------------  ---------------------------------------------------
//   finance             reads every row, writes every row, locks and unlocks
//   management          reads every row, writes every row, locks and unlocks
//   operations          reads and writes ONLY its own rows that are NOT
//                       locked, and it NEVER locks and NEVER unlocks
//   administration      sees NO section of money at all and it sends NO
//                       request for the money
//
// THE CLOSING OF THE LOAD IS NOT A PART OF THE QUESTION
//   The money of a leg has its own lock and the closing of the load does not
//   hide it: the money of a leg of a closed load is still read.  The
//   predicates therefore ask for the role and for NOTHING else.
//
// THE PREDICATES DO NOT EXIST YET
//   They are written by the next step - these tests read them through the
//   contract below, so that a missing predicate fails the TEST and says what
//   is missing.
// ---------------------------------------------------------------------------

/** The predicates of the money of a leg. */
interface FinancialRoles {
  canSeeFinancials: (role: string | null | undefined) => boolean;
  canWriteFinancials: (role: string | null | undefined) => boolean;
  canLockFinancials: (role: string | null | undefined) => boolean;
}

/** The predicates of the money, read through the contract. */
const money = roles as unknown as FinancialRoles;

/**
 * The predicate that does not exist yet - the test fails with a clear word
 * instead of a mystery of TypeScript.
 *
 * @param name  the name of the predicate
 * @param value the predicate itself
 * @returns the predicate
 */
function predicate<T>(name: string, value: T | undefined): T {
  if (typeof value !== 'function') {
    throw new Error(`UI-2B has to write "${name}" - it does not exist yet`);
  }

  return value as T;
}

/**
 * Whether the role sees the money of the legs.
 *
 * @param role the role
 * @returns true when the role sees the money
 */
function canSee(role: string | null | undefined): boolean {
  return predicate('canSeeFinancials', money.canSeeFinancials)(role);
}

/**
 * Whether the role writes the money of the legs.
 *
 * @param role the role
 * @returns true when the role writes the money
 */
function canWrite(role: string | null | undefined): boolean {
  return predicate('canWriteFinancials', money.canWriteFinancials)(role);
}

/**
 * Whether the role locks the money of the legs.
 *
 * @param role the role
 * @returns true when the role locks the money
 */
function canLock(role: string | null | undefined): boolean {
  return predicate('canLockFinancials', money.canLockFinancials)(role);
}

describe('canSeeFinancials - who sees the money of a leg', () => {
  it('is for finance and management', () => {
    expect(canSee('finance')).toBe(true);
    expect(canSee('management')).toBe(true);
  });

  it('is for operations - it sees its own rows', () => {
    expect(canSee('operations')).toBe(true);
  });

  it('is NOT for administration', () => {
    expect(canSee('administration')).toBe(false);
  });

  it('is for nobody else', () => {
    expect(canSee('hermes')).toBe(false);
    expect(canSee('customer')).toBe(false);
    expect(canSee('')).toBe(false);
    expect(canSee(null)).toBe(false);
    expect(canSee(undefined)).toBe(false);
  });
});

describe('canWriteFinancials - who writes the money of a leg', () => {
  it('is for finance, management and operations', () => {
    expect(canWrite('finance')).toBe(true);
    expect(canWrite('management')).toBe(true);
    expect(canWrite('operations')).toBe(true);
  });

  it('is NOT for administration', () => {
    expect(canWrite('administration')).toBe(false);
  });

  it('is for nobody else', () => {
    expect(canWrite('hermes')).toBe(false);
    expect(canWrite('')).toBe(false);
    expect(canWrite(null)).toBe(false);
  });
});

describe('canLockFinancials - who locks the money of a leg', () => {
  it('is for finance and management', () => {
    expect(canLock('finance')).toBe(true);
    expect(canLock('management')).toBe(true);
  });

  it('is NOT for operations - the lock belongs to finance', () => {
    expect(canLock('operations')).toBe(false);
  });

  it('is NOT for administration', () => {
    expect(canLock('administration')).toBe(false);
  });
});
