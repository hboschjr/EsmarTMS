// ---------------------------------------------------------------------------
// src/roles.ts - the role of the caller and what it may do.
//
// The role comes from the ONE row of public.app_users that belongs to the
// caller - never from Auth, never from a claim of the token.
//
// Dennis's rule 1: the role chooses the screens and the buttons.  It is NOT
// the guard of the data: RLS, the grants and the triggers of the database
// remain the real guard, and no control of the interface is relied upon for
// the security.
//
// The roles that get NO interface in phase 1 are hermes, customer and
// transporter - they exist in app_role and they are not users of the
// interface.
// ---------------------------------------------------------------------------

/** The row of app_users that the interface reads - role and active only. */
export interface Profile {
  role: string | null | undefined;
  active: boolean | null | undefined;
}

/** The screens of the interface. */
export type RouteName = 'loads' | 'no-access';

/** The roles that get the loads. */
const SCREEN_ROLES = ['finance', 'administration', 'operations', 'management'];

/** The roles that may close a load or a leg. */
const CLOSING_ROLES = ['operations', 'management'];

/**
 * The roles that may write - operations and management.  The roles that only
 * read (finance and administration) never get a button that writes.
 */
const WRITE_ROLES = ['operations', 'management'];

/**
 * The role of a row, in lower case.
 *
 * @param role the role
 * @returns the role, or an empty string
 */
function normalise(role: string | null | undefined): string {
  return typeof role === 'string' ? role.trim().toLowerCase() : '';
}

/**
 * The screen that a row gets.
 *
 * @param profile the row of app_users of the caller - null when there is none
 * @returns the name of the screen
 */
export function routeFor(profile: Profile | null | undefined): RouteName {
  if (!profile) return 'no-access';
  if (profile.active !== true) return 'no-access';
  if (!SCREEN_ROLES.includes(normalise(profile.role))) return 'no-access';

  return 'loads';
}

/**
 * Whether a role may close a load or a leg.  The buttons of the closing are
 * shown to operations and management only - the guard of the data stays in
 * the database.
 *
 * @param role the role
 * @returns true when the role may close
 */
export function canClose(role: string | null | undefined): boolean {
  return CLOSING_ROLES.includes(normalise(role));
}

/**
 * Whether a status is still open - a delivered or a cancelled row is closed
 * for ever and it never gets a button that writes again.
 *
 * @param status the status
 * @returns true when the row is still open
 */
export function isOpenStatus(status: string | null | undefined): boolean {
  const value = normalise(status);

  return value !== 'delivered' && value !== 'cancelled';
}

/**
 * Whether the role of the caller may create a draft load.  The button is
 * shown to operations and management only - the guard of the data stays in
 * the database.
 *
 * @param role the role
 * @returns true when the role may create
 */
export function canCreateLoad(role: string | null | undefined): boolean {
  return WRITE_ROLES.includes(normalise(role));
}

/**
 * Whether the role of the caller may add a leg to the load.  A closed load
 * never gets the button - not even for management.
 *
 * @param role       the role
 * @param loadStatus the status of the load
 * @returns true when the role may add a leg
 */
export function canAddLeg(
  role: string | null | undefined,
  loadStatus: string | null | undefined,
): boolean {
  return WRITE_ROLES.includes(normalise(role)) && isOpenStatus(loadStatus);
}

/**
 * Whether the role of the caller may activate the load.  Only a draft may be
 * activated - the database is the guard of the transition.
 *
 * @param role       the role
 * @param loadStatus the status of the load
 * @returns true when the role may activate
 */
export function canActivateLoad(
  role: string | null | undefined,
  loadStatus: string | null | undefined,
): boolean {
  if (!WRITE_ROLES.includes(normalise(role))) return false;

  return normalise(loadStatus) === 'draft';
}

/**
 * Whether the role of the caller may edit the fields of BE-1 of the load.
 *
 * @param role       the role
 * @param loadStatus the status of the load
 * @returns true when the role may edit
 */
export function canEditLoadFields(
  role: string | null | undefined,
  loadStatus: string | null | undefined,
): boolean {
  return WRITE_ROLES.includes(normalise(role)) && isOpenStatus(loadStatus);
}

/**
 * Whether the role of the caller may change the VALUE of the load.
 *
 * THE VALUE OF A DRAFT ONLY
 *   A draft may be given its value - and a load that is NOT a draft may not
 *   change its value: the change of the value of an open load touches the
 *   GIT cover (the cover of every leg is checked again when the value of the
 *   load changes) and that stays out of this PR.
 *
 *   The value of such a load is still shown on the page - read only, as the
 *   fact "Value (ZAR)" - and the form of the edit of it carries NO field of
 *   the value at all.
 *
 * @param role       the role
 * @param loadStatus the status of the load
 * @returns true when the role may change the value of the load
 */
export function canEditLoadValue(
  role: string | null | undefined,
  loadStatus: string | null | undefined,
): boolean {
  return WRITE_ROLES.includes(normalise(role)) && normalise(loadStatus) === 'draft';
}

/**
 * Whether the role of the caller may edit the addresses and the driver of the
 * leg.  BOTH parents must be open.
 *
 * @param role       the role
 * @param loadStatus the status of the load
 * @param legStatus  the status of the leg
 * @returns true when the role may edit
 */
export function canEditLeg(
  role: string | null | undefined,
  loadStatus: string | null | undefined,
  legStatus: string | null | undefined,
): boolean {
  if (!WRITE_ROLES.includes(normalise(role))) return false;

  return isOpenStatus(loadStatus) && isOpenStatus(legStatus);
}

/**
 * Whether the role of the caller may add and edit the milestones of the leg.
 * BOTH parents must be open - a milestone of a closed leg is never written.
 *
 * @param role       the role
 * @param loadStatus the status of the load
 * @param legStatus  the status of the leg
 * @returns true when the role may write
 */
export function canWriteMilestone(
  role: string | null | undefined,
  loadStatus: string | null | undefined,
  legStatus: string | null | undefined,
): boolean {
  return canEditLeg(role, loadStatus, legStatus);
}
