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
 * The roles that SEE the money of the legs - finance and management read every
 * row and operations reads the rows that it entered itself.  The RLS of the
 * database is the real guard; these predicates only decide what the interface
 * asks for and what it shows.
 */
const FINANCIAL_SEEN_ROLES = ['finance', 'management', 'operations'];

/**
 * The roles that WRITE the money of the legs - finance, management and
 * operations.  What a write may change is the work of the database: operations
 * writes only its own rows and a row that finance has locked is refused by the
 * guard of the database, in front of the reader and in the words of the
 * database.
 */
const FINANCIAL_WRITE_ROLES = ['finance', 'management', 'operations'];

/**
 * The roles that LOCK the money of the legs - finance and management only.
 * The lock belongs to the office that owns the money.
 */
const FINANCIAL_LOCK_ROLES = ['finance', 'management'];

/**
 * The roles that READ the history of the GIT overrides - the four office roles.
 * The grant is read by everybody of the office and it is WRITTEN by management
 * alone.
 */
const OVERRIDE_READ_ROLES = ['finance', 'administration', 'operations', 'management'];

/**
 * The role that GRANTS a GIT override - management alone.  The grants of the
 * database are the guard of the data; this list only chooses the button.
 */
const OVERRIDE_CREATE_ROLES = ['management'];

/**
 * The role of a row, in lower case.
 *
 * @param role the role
 * @returns the role, or an empty string
 */
export function normalise(role: string | null | undefined): string {
  return typeof role === 'string' ? role.trim().toLowerCase() : '';
}

/**
 * The roles that WRITE the customers, the contacts and the checklist of the
 * documents - administration and management.
 *
 * THE PREDICATE IS PRESENTATION ONLY
 *   The guard of the data stays in the RLS, in the grants and in the triggers
 *   of the database: a hidden button is a convenience and never a security.
 */
const CUSTOMER_WRITE_ROLES = ['administration', 'management'];

/**
 * Whether a role may write the customers, the contacts and the checklist of
 * the documents of a customer.  ONE predicate for the three of them.
 *
 * @param role the role
 * @returns true when the role may write
 */
export function canWriteCustomers(role: string | null | undefined): boolean {
  return CUSTOMER_WRITE_ROLES.includes(normalise(role));
}

/**
 * The roles that write the transporters, the trucks and the drivers of UI-5.
 *
 * THE WRITE IS FOR THE TWO ROLES OF THE OFFICE
 *   Administration and management write the address book of the transporters -
 *   and finance and operations READ it.  The write of the business of a
 *   transporter is NOT a workflow: nobody approves and nobody confirms here.
 */
const TRANSPORTER_WRITE_ROLES = ['administration', 'management'];

/**
 * Whether a role may write the transporters, the trucks and the drivers.
 *
 * @param role the role of the reader
 * @returns true when the role may write
 */
export function canWriteTransporters(role: string | null | undefined): boolean {
  return TRANSPORTER_WRITE_ROLES.includes(normalise(role));
}

/**
 * The roles that READ the compliance documents of a transporter - the four
 * office roles.  The roles that get no interface read nothing at all.
 */
const COMPLIANCE_READ_ROLES = ['finance', 'administration', 'operations', 'management'];

/**
 * The roles that WRITE the compliance documents of a transporter -
 * administration and management.
 *
 * THE PREDICATE IS PRESENTATION ONLY
 *   The guard of the data stays in the RLS, in the grants and in the policies
 *   of the database: a hidden button is a convenience and never a security.
 */
const COMPLIANCE_WRITE_ROLES = ['administration', 'management'];

/**
 * Whether a role may read the metadata of the compliance documents and open
 * the files.
 *
 * @param role the role of the reader
 * @returns true when the role may read
 */
export function canReadComplianceDocuments(role: string | null | undefined): boolean {
  return COMPLIANCE_READ_ROLES.includes(normalise(role));
}

/**
 * Whether a role may write the compliance documents - the metadata and the
 * files.  A role that may not read never writes.
 *
 * @param role the role of the reader
 * @returns true when the role may write
 */
export function canWriteComplianceDocuments(role: string | null | undefined): boolean {
  return COMPLIANCE_WRITE_ROLES.includes(normalise(role));
}

/**
 * The roles that read the list of the GIT of the next thirty days.
 *
 * THE LIST IS FOR OPERATIONS ALONE
 *   The screen of the expiry of the cover is the work of operations: the
 *   other office roles keep their reads of the tables and they get NO list
 *   and NO request of it.
 */
const GIT_EXPIRY_READ_ROLES = ['operations'];

/**
 * Whether a role may read the list of the GIT of the next thirty days.
 *
 * @param role the role of the reader
 * @returns true when the role may read the list
 */
export function canReadGitExpiryList(role: string | null | undefined): boolean {
  return GIT_EXPIRY_READ_ROLES.includes(normalise(role));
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
 * The screen where a role lands.
 *
 * THE LANDING OF THE ROLES
 *   Administration lands on the customers - it is the office that onboards the
 *   customers.  The other three office roles keep their loads: the loads are
 *   their work and nothing of the customers changes that.
 *
 *   The roles that get no interface and the users without a usable row of
 *   app_users land on no-access - exactly as before.
 *
 * @param profile the row of app_users of the caller - null when there is none
 * @returns the path of the screen
 */
export function landingPathFor(profile: Profile | null | undefined): string {
  if (routeFor(profile) === 'no-access') return '/no-access';

  return normalise(profile?.role) === 'administration' ? '/customers' : '/loads';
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
 * Whether a status is closed - a delivered or a cancelled row.  The row of such
 * a status is locked for the edits of the fields and it may only be edited by
 * management, with a reason.
 *
 * @param status the status
 * @returns true when the row is closed
 */
export function isClosedStatus(status: string | null | undefined): boolean {
  const value = normalise(status);

  return value === 'delivered' || value === 'cancelled';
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

/**
 * Whether the role of the caller SEES the money of the legs.
 *
 * THE MATRIX OF THE READ
 *   finance and management read EVERY row of the money and operations reads
 *   the rows that it entered itself.  Administration reads NOTHING - and the
 *   interface asks for NOTHING, so that the browser of an administrator never
 *   carries a penny of Esmar that it may not read.
 *
 * @param role the role
 * @returns true when the role sees the money
 */
export function canSeeFinancials(role: string | null | undefined): boolean {
  return FINANCIAL_SEEN_ROLES.includes(normalise(role));
}

/**
 * Whether the role of the caller WRITES the money of the legs.
 *
 * THE MATRIX OF THE WRITE
 *   finance, management and operations write the money.  WHO may change WHAT
 *   is the work of the database: operations changes its own rows and a row
 *   that finance has locked is refused by private.leg_financials_guard().
 *
 *   The interface does not hide the button of a locked row from finance and
 *   from management - a lock is not a read-only row for the office that owns
 *   it - and it does not hide it from operations either: the attempt of
 *   operations reaches the guard of the database and the refusal of the
 *   database reaches the reader in the words of the database.
 *
 * @param role the role
 * @returns true when the role writes the money
 */
export function canWriteFinancials(role: string | null | undefined): boolean {
  return FINANCIAL_WRITE_ROLES.includes(normalise(role));
}

/**
 * Whether the role of the caller LOCKS the money of the legs.
 *
 * THE LOCK BELONGS TO THE OFFICE OF THE MONEY
 *   finance and management lock and unlock.  Operations never does - and the
 *   interface shows it no button of the lock at all.
 *
 * @param role the role
 * @returns true when the role locks the money
 */
export function canLockFinancials(role: string | null | undefined): boolean {
  return FINANCIAL_LOCK_ROLES.includes(normalise(role));
}

/**
 * Whether the role of the caller READS the history of the GIT overrides.
 *
 * THE MATRIX OF THE READ
 *   Finance, administration, operations and management read the history.  The
 *   history is a fact of the leg and the office reads it like every other
 *   fact of the leg.  The roles that get no interface read nothing.
 *
 * @param role the role
 * @returns true when the role reads the history
 */
export function canReadOverrideHistory(role: string | null | undefined): boolean {
  return OVERRIDE_READ_ROLES.includes(normalise(role));
}

/**
 * Whether the role of the caller MAY GRANT a GIT override.  Management alone
 * grants - the guard of the data stays in the grants and in the policies of
 * the database.
 *
 * @param role the role
 * @returns true when the role may grant
 */
export function canCreateOverride(role: string | null | undefined): boolean {
  return OVERRIDE_CREATE_ROLES.includes(normalise(role));
}

/**
 * Whether the role of the caller may EDIT a closed load - a delivered or a
 * cancelled load.  Management alone edits it, with the changed fields and a
 * fresh reason; the other office roles read it and only read it.
 *
 * THE SWITCH OF THE SERVER IS NOT READ
 *   The switch that the server keeps is never read by the interface, so its
 *   off state does not hide the button: the refusal of the server reaches the
 *   reader in the words of the server.
 *
 * @param role       the role
 * @param loadStatus the status of the load
 * @returns true when the role may edit the closed load
 */
export function canEditClosedLoad(
  role: string | null | undefined,
  loadStatus: string | null | undefined,
): boolean {
  if (!OVERRIDE_CREATE_ROLES.includes(normalise(role))) return false;

  return isClosedStatus(loadStatus);
}

/**
 * Whether the role of the caller may EDIT a closed leg - a delivered or a
 * cancelled leg.  Management alone edits it, with the changed fields and a
 * fresh reason.
 *
 * @param role      the role
 * @param legStatus the status of the leg
 * @returns true when the role may edit the closed leg
 */
export function canEditClosedLeg(
  role: string | null | undefined,
  legStatus: string | null | undefined,
): boolean {
  if (!OVERRIDE_CREATE_ROLES.includes(normalise(role))) return false;

  return isClosedStatus(legStatus);
}
