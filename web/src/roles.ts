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
