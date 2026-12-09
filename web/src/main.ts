// ---------------------------------------------------------------------------
// src/main.ts - the wiring of the interface.
//
// THE ORDER OF THE THINGS
//
//   1. the session of Supabase decides whether there is a user at all;
//   2. the role comes from the ONE row of app_users that belongs to the
//      caller - never from Auth, never from a claim of the token;
//   3. a user without a usable row gets the screen of no access and NOT ONE
//      question of the business data;
//   4. every closing goes through closeRecord and the wording of Herman;
//   5. after a write the record is read again from the server - the
//      interface never believes its own state.
//
// THE COUNTER OF THE RENDERS
//   Every render takes a number and every number is used once.  A read of
//   the database is on its way for a while and the user may sign out in
//   the meantime: a paint that belongs to an old render may never go over
//   the sign in.  The sign out is there to clear an unattended screen.
//
// THE PAINT OF THE SAME PAGE
//   A page that is already on the screen is not painted again: the words of
//   a user who types into the form of the sign in are never thrown away by
//   a paint that shows the same page.  The event INITIAL_SESSION of Supabase
//   is NOT a change of the session - the start has read the session itself -
//   and it may never paint over the sign in.
// ---------------------------------------------------------------------------

import type { Session } from '@supabase/supabase-js';

import {
  activateLoad,
  addLeg,
  addMilestone,
  createOverride,
  fetchCustomers,
  fetchDrivers,
  fetchLegFinancials,
  fetchLegs,
  fetchLoad,
  fetchLoads,
  fetchMilestones,
  fetchOverrides,
  fetchProfile,
  fetchRegistrations,
  fetchTransporters,
  fetchVehicles,
  legEditPayload,
  legInsertPayload,
  loadFieldsPayload,
  loadInsertPayload,
  lockedLegEditPayload,
  lockedLoadEditPayload,
  milestoneEditPayload,
  milestoneInsertPayload,
  nextSeq,
  overrideInsertPayload,
  updateClosedLoad,
  updateLeg,
  updateLoadFields,
  updateMilestone,
  createLoad,
  addFinancial,
  updateFinancial,
  financialInsertPayload,
  financialLockPayload,
  financialUnlockPayload,
  financialUpdatePayload,
  RATE_DATE_REFUSAL,
  fetchCustomer,
  fetchCustomerList,
  fetchContacts,
  fetchPodItems,
  insertContact,
  insertCustomer,
  insertPodItem,
  updateContact,
  updateCustomer,
  updatePodItem,
  fetchTransporter,
  fetchTransporterList,
  fetchTrucksOfTransporter,
  fetchDriversOfTransporter,
  fetchTrucksOfGitWindow,
  insertTransporter,
  updateTransporter,
  insertTruck,
  updateTruck,
  insertDriver,
  updateDriver,
  fetchComplianceDocuments,
  insertComplianceDocument,
  updateComplianceDocument,
  listComplianceObjects,
  uploadComplianceObject,
  isAConflictOfStorage,
  signComplianceObject,
  fetchApprovalRequests,
  createApprovalRequest,
  decideApprovalRequest,
  approveTransporter,
  confirmPaymentSchedule,
} from './api';
import type {
  ComplianceDocumentRow,
  CustomerRow,
  ContactRow,
  DriverRow,
  DriverDetailRow,
  FinancialRow,
  GitTruckRow,
  LegRow,
  LoadRow,
  MilestoneRow,
  OverrideRow,
  PodItemRow,
  Row,
  TransporterDetailRow,
  TransporterRow,
  TruckDetailRow,
  VehicleRow,
  WriteResult,
} from './api';
import { closeRecord, sessionIsUnchanged, type CloseClient, type CloseStatus, type CloseTable, type SessionSnapshot } from './close';
import { closeOpenConfirms, confirmClose, openActionConfirm } from './confirm';
import {
  contactInsert,
  contactUpdate,
  customerInsert,
  customerUpdate,
  podItemInsert,
  podItemUpdate,
  validateContact,
  validateCustomer,
  validatePodItem,
} from './customers';
import type { ContactValues, CustomerValues, PodItemValues } from './customers';
import {
  captureTheBadInput,
  carriesTheEvidenceOfAClear,
  forgetTheDaysOfAForm,
  isFullDay,
  rememberTheBadInput,
  refuseTheUntrustedBlanks,
} from './date-input';
import { isPlainUnsignedDecimal, parseLoadValue } from './decimal';
import { clear, el } from './dom';
import { NO_CHANGE } from './errors';
import { ACTIVITY_KEY, createIdleTimer, IDLE_MS, type IdleTimer } from './idle';
import {
  canClose,
  canReadComplianceDocuments,
  canReadGitExpiryList,
  canReadOverrideHistory,
  canSeeFinancials,
  canWriteComplianceDocuments,
  canWriteCustomers,
  canWriteTransporters,
  landingPathFor,
  normalise,
  routeFor,
  type Profile,
} from './roles';
import {
  APPROVAL_ACTION_GONE,
  APPROVAL_ROLE_REFUSAL,
  APPROVE_TRANSPORTER_DIALOG,
  CONFIRM_SCHEDULE_DIALOG,
  approvalDecision,
  approvalInsert,
  canCreateApprovals,
  canReadApprovals,
  mayDecideRequest,
  mayFinaliseRequest,
  theTargetIsAlreadyDone,
  type ApprovalOperation,
  type ApprovalRow,
} from './approvals';
import { renderApprovalSection } from './views/approvals';
import { isValidReason } from './reason';
import { navigate, onRouteChange, routeFromPath } from './router';
import { config, supabase } from './supabase';
import {
  renderLoadDetail,
  LOCKED_LEG_FIELDS,
  LOCKED_LEG_MOMENTS,
  LOCKED_LOAD_FIELDS,
  LOCKED_LOAD_MOMENTS,
  type ActionMessage,
  type LoadDetailContext,
  type FinancialFormValues,
  type FinancialValues,
  type LegValues,
  type LoadFieldsValues,
  type LockedLegValues,
  type LockedLoadValues,
  type MilestoneValues,
  type OverrideValues,
  type PickLists,
} from './views/load-detail';
import { alertBox, renderLoads, type LoadValues } from './views/loads';
import { renderLogin, clearPasswordField } from './views/login';
import { renderNoAccess } from './views/no-access';
import { PROFILE_ERROR, renderProfileError } from './views/profile-error';
import { resetLinkState, type ResetLinkState } from './reset-link';
import { renderResetPassword } from './views/reset-password';
import { renderCustomers, type Ui4bMessage } from './views/customers';
import {
  renderCustomerDetail,
  CONTACT_CREATE_SCOPE,
  CUSTOMER_EDIT_SCOPE,
  POD_CREATE_SCOPE,
  contactEditScope,
  podEditScope,
  type OpenForm,
} from './views/customer-detail';
import {
  renderGitExpiryList,
  renderTransporterDetail,
  renderTransporterList,
  APPROVAL_HOLDER,
  COMPLIANCE_HOLDER,
  DRIVER_CREATE_SCOPE,
  TRANSPORTER_CREATE_SCOPE,
  TRANSPORTER_EDIT_SCOPE,
  TRUCK_CREATE_SCOPE,
  driverEditScope,
  truckEditScope,
  type OpenChildForm,
  type Ui5Message,
} from './views/transporters';
import {
  driverInsert,
  driverUpdate,
  gitExpiryWindow,
  transporterInsert,
  transporterUpdate,
  truckInsert,
  truckUpdate,
  validateDriver,
  validateTransporter,
  validateTruck,
} from './transporters';
import type { DriverValues, TransporterValues, TruckValues } from './transporters';
import {
  complianceDocumentId,
  complianceFileState,
  complianceFolderPrefix,
  complianceInsert,
  complianceUploadOptions,
  complianceUpdate,
  listPageIsLast,
  objectPathOfEntry,
  retryDecision,
  shouldListTheFolder,
  SIGNED_URL_SECONDS,
  signedUrlRefusal,
  validateComplianceDocument,
  validateComplianceFile,
  validateDocumentType,
  validateExpiryDate,
  type ComplianceInsert,
  type ComplianceValues,
} from './compliance';
import {
  renderComplianceSection,
  complianceFileOf,
  complianceScopeOf,
  complianceValuesOf,
  COMPLIANCE_CREATE_SCOPE,
  COMPLIANCE_EDIT_PREFIX,
  COMPLIANCE_LINK_MARK,
  COMPLIANCE_REPLACE_PREFIX,
  COMPLIANCE_RETRY_PREFIX,
  type ComplianceFormKind,
  type OpenComplianceForm,
} from './views/compliance';

import './styles.css';

const root = document.getElementById('app');

if (!root) {
  throw new Error('the page carries no #app');
}

const app = root as HTMLElement;

// THE LISTENER OF THE DAYS OF THE FOUR FORMS - it is registered ONCE, on the
// root of the application, and it hears the typing of EVERY form: the form
// says which days it has and the state of the screen says which leg it is.
// The listener is in the CAPTURE phase, so it hears the event of a day before
// the form itself hears it.
app.addEventListener('input', rememberTheBadInputOfTheDaysOfTheForms, true);
app.addEventListener('change', rememberTheBadInputOfTheDaysOfTheForms, true);

// THE SAVE OF A DAY THAT THE BROWSER REFUSES - the browser blocks the form
// of the day that was typed in half and the app never hears of the Save.
app.addEventListener('invalid', letTheSaveOfTheRefusedDayGo, true);

/** The session of the browser - null when nobody is signed in. */
let session: Session | null = null;

/**
 * The id of the user whose session the app is working with - null when
 * nobody is signed in.
 *
 * The session of the browser is SHARED by the tabs: it lives in the local
 * storage, and a reset link that is opened in another tab replaces it with
 * the session of the user of that link.  The app compares the id of every
 * event of the session with this one, and a difference is a change of the
 * session - the open pop-ups of the closing die with it.
 */
let authUserId: string | null = null;

/**
 * The number of the changes of the session that the app has seen.
 *
 * A pop-up of the closing remembers the number of the moment it was opened
 * and may not write when the number has moved on: the session under which
 * the pop-up was opened is not the session of the browser any more.
 */
let authGeneration = 0;

/**
 * The number of the changes of the PAGE that the app has seen.
 *
 * THE PAGE AND THE SESSION ARE TWO THINGS
 *   The page is the route of the browser and the reader is the session: a
 *   reader that walks away and comes back to the VERY SAME load is on the SAME
 *   load with ANOTHER page, and the answer that comes late belongs to the page
 *   that asked for it and to NOTHING else.
 */
let pageGeneration = 0;

/**
 * The screen that a question of the reader was asked for - the numbers of the
 * changes of the session and of the page when the question was asked.
 */
interface ScreenStamp {
  /** The number of the changes of the session. */
  readonly auth: number;
  /** The number of the changes of the page. */
  readonly page: number;
}

/**
 * Takes the stamp of the screen that the reader is on.
 *
 * @returns the stamp
 */
function takeScreenStamp(): ScreenStamp {
  return { auth: authGeneration, page: pageGeneration };
}

/**
 * Whether the screen of the reader is another one now.
 *
 * @param stamp the stamp of the screen that was asked for
 * @returns true when the session or the page has moved on
 */
function screenMoved(stamp: ScreenStamp): boolean {
  return authGeneration !== stamp.auth || pageGeneration !== stamp.page;
}

/** The row of app_users of the caller - null when there is none. */
let profile: Profile | null = null;

/** Whether the row of the caller was already read. */
let profileLoaded = false;

/**
 * Whether the row of the caller could not be READ - the server refused or
 * could not be reached.  This is not a user without a role.
 */
let profileFailed = false;

/**
 * Whether the row of app_users that was read AGAIN is another row than the one
 * that was stored before the read (E17).
 *
 * THE ROLE OF A READER IS NOT HIS FOR EVER
 *   A change of the role of the SAME user arrives with no sign-out, no other
 *   user and no walk to another route: another tab refreshes the token, this
 *   tab hears TOKEN_REFRESHED and reads the row of app_users again.  Nothing
 *   but that read tells the interface that the reader is another reader now.
 *
 *   * The FIRST read of a row is NOT a change - nothing was stored before it,
 *     and a row that was never stored (a read that failed) is no row either.
 *   * A row that is GONE is a change: the caller has no role any more.
 *   * 'Administration' and 'administration' are the SAME role - the comparison
 *     is the normalisation that the predicates of the roles use.
 *
 * @param before the row that was stored before the read - null when none was
 * @param after  the row that the read returned - null when there is none
 * @returns true when the role or the flag of the caller is another one
 */
function theProfileIsAnotherOne(before: Profile | null, after: Profile | null): boolean {
  if (before === null) return false;
  if (after === null) return true;

  return normalise(before.role) !== normalise(after.role) || before.active !== after.active;
}

/** The timer of the idle logout. */
let idleTimer: IdleTimer | null = null;

/** The notice that the idle logout leaves on the sign in. */
let idleNotice: string | null = null;

/** The message of the last refusal of the sign in. */
let loginError: string | null = null;

/**
 * The refusal of the last action of UI-2A and the place where it belongs.
 *
 * There is ONE box of that kind on the screen: the refusal of the last
 * action.  The message of the server is shown UNCHANGED - no prefix, no
 * rewording and no change of the case.
 */
let actionMessage: ActionMessage | null = null;

/**
 * Whether the forms of UI-2A are open.
 *
 * The forms live in the state of the app and not in the markup: a write is
 * followed by a read of the server and by a paint of the page, and the forms
 * that the user opened are still open after that paint.
 */
let creating = false;
let editing = false;

/**
 * THE GENERATION OF THE OPEN OF THE EDIT OF THE LOAD.
 *
 * A DEFERRED SAVE BELONGS TO THE OPEN THAT ASKED FOR IT
 *   The Save of a day that the browser refuses is DEFERRED by the app: it
 *   goes out in the task that comes.  A Save that is deferred belongs to the
 *   open that asked for it - an open that is closed in the meantime is an
 *   open that is gone, and its Save goes out to nothing.
 *
 *   The number is moved on every open and on every close of the edit of the
 *   load, and on every reset of the screen: a close kills the open that is
 *   on its way.
 */
let loadEditOpenGeneration = 0;

let addingLeg = false;
let addingMilestoneFor: string | null = null;
let editingMilestone: string | null = null;

/**
 * THE STATE OF UI-3 - the grants and the edits of the closed rows.
 *
 * THE FORMS LIVE IN THE STATE OF THE APP
 *   A write is followed by a read of the server and by a paint of the page,
 *   and the forms that the reader opened are still open after that paint.
 */
let granting = false;
let editingClosedLoad = false;
let editingClosedLeg: string | null = null;

/**
 * THE GENERATION OF EVERY OPEN FORM
 *
 * A CLOSE MAKES THE OPEN THAT IS ON ITS WAY STALE
 *   An open reads the server before it paints its form, and the read takes
 *   time: the reader may close the form in the meantime.  The generation of
 *   the form is remembered BEFORE the read, and an open that comes late is
 *   thrown away when the generation has moved on - a closed form may never
 *   come back and it may never save itself.
 *
 *   The generation moves on when a form is CLOSED - and never when a form is
 *   opened.
 */
let createOpenGeneration = 0;
let addLegOpenGeneration = 0;
/** The open of the edit of a milestone - the deferred Save of that form belongs to it. */
let milestoneEditOpenGeneration = 0;
let grantOpenGeneration = 0;
let closedLegOpenGeneration = 0;

/**
 * THE REFUSAL OF THE EDIT OF A CLOSED ROW THAT IS HELD
 *
 * THE GRANT CARRIES THE REFUSAL THAT BROUGHT THE READER HERE
 *   The edit of a closed load was refused by the GIT and the reader opened the
 *   grant against that refusal: the refusal is HELD while the grant is open, so
 *   that the grant may show it and so that it comes back to the edit when the
 *   grant is cancelled or saved.
 */
let heldRefusal: ActionMessage | null = null;

/**
 * The values that were typed in the form of a grant.
 *
 * A refusal may NEVER throw the work of the reader away (Dennis S9): the
 * values that were typed are kept here and they are the defaults of the form
 * the next time it is painted.  The draft is thrown away when the grant is
 * saved and when the reader cancels the form.
 *
 * THE DRAFT BELONGS TO ONE LOAD
 *   The draft of the load A is not the draft of the load B: the legs of the
 *   load A are not the legs of the load B.
 */
interface OverrideDraft {
  /** The id of the load the draft belongs to. */
  loadId: string;
  /** The values that were typed and were refused. */
  values: OverrideValues;
}

/** The draft of the form of a grant. */
let overrideDraft: OverrideDraft | null = null;

/**
 * The draft of the form of the edit of a closed load - the values that were
 * typed AND the fields that the reader typed in.
 *
 * THE DRAFT BELONGS TO ONE LOAD
 *   The draft of the load A is not the draft of the load B: the fields of the
 *   load A are not the fields of the load B.
 */
interface LockedLoadDraft {
  /** The id of the load the draft belongs to. */
  loadId: string;
  /** The values that were typed and were refused - null before the first typing. */
  values: LockedLoadValues | null;
  /** The fields of the business that the reader TYPED in. */
  touched: Set<string>;
  /**
   * THE MOMENTS THAT THE READER TYPED AS A DATE THAT IS NOT A DATE
   *   The control of a moment is a control of the browser: a text that is not a
   *   moment is the "bad input" of the control and its value becomes ''.  The
   *   flag comes with the typing of the reader and it is kept here, because a
   *   painted control has no bad input any more.
   */
  badInput: Set<string>;
}

/** The draft of the form of the edit of a closed load. */
let lockedLoadDraft: LockedLoadDraft | null = null;

/** The draft of the form of the edit of a closed leg. */
interface LockedLegDraft {
  /** The id of the load the draft belongs to. */
  loadId: string;
  /** The id of the leg the draft belongs to. */
  legId: string;
  /** The values that were typed and were refused - null before the first typing. */
  values: LockedLegValues | null;
  /** The fields of the business that the reader TYPED in. */
  touched: Set<string>;
  /**
   * THE DAYS THAT THE READER TYPED AS A DATE THAT IS NOT A DATE
   *   The control of a day is a control of the browser: a text that is not a
   *   day is the "bad input" of the control and its value becomes ''.  The flag
   *   comes with the typing of the reader and it is kept here, because a
   *   painted control has no bad input any more.
   */
  badInput: Set<string>;
}

/** The draft of the form of the edit of a closed leg. */
let lockedLegDraft: LockedLegDraft | null = null;

/**
 * Throws the forms of UI-3 away - NOTHING is written.
 *
 * THE FORMS DIE WITH THE READER AND WITH THE PAGE
 *   The grant of the GIT, the edit of a closed load and the edit of a closed
 *   leg belong to the READER that opened them and to the PAGE that they were
 *   opened on: the work of a reader that is not there any more may never be
 *   written under the next reader, and the form of the load A may never walk
 *   to the load B.
 *
 *   The drafts go with the forms: the values that were typed and the fields
 *   that were touched are the work of that reader and of that page.
 *
 *   The refusal of UI-3 goes with them too - it is the refusal of a write that
 *   the reader that is gone made.
 */
function clearUi3Forms(): void {
  // A CLOSE KILLS THE OPEN THAT IS ON ITS WAY (PR22 15e)
  grantOpenGeneration += 1;
  granting = false;
  overrideDraft = null;
  editingClosedLoad = false;
  lockedLoadDraft = null;
  closedLegOpenGeneration += 1;
  editingClosedLeg = null;
  lockedLegDraft = null;

  // THE FLAGS OF THE DAYS OF THE FOUR FORMS - they die with the forms.
  dayFlagsOfTheForms.clear();

  // THE REFUSAL THAT WAS HELD - it is the refusal of a reader that is gone.
  heldRefusal = null;

  // THE TRUCKS OF THE FORMS - they are the trucks of the legs of the load
  // that was on the screen, and they die with the forms that show them: the
  // trucks of the load A are never the trucks of the load B.
  vehiclesOfTheForm.clear();

  // THE REFUSAL OF UI-3 - it is the refusal of the reader that is gone.
  if (actionMessage !== null && isUi3Scope(actionMessage.scope)) actionMessage = null;
}

/**
 * Whether a scope of a message belongs to UI-3 - the grant of the GIT and the
 * edits of the closed rows.
 *
 * @param scope the scope of the message
 * @returns true when the scope belongs to UI-3
 */
function isUi3Scope(scope: string): boolean {
  return (
    scope === 'git-override' || scope === 'load-locked-edit' || scope.startsWith('leg-locked-edit:')
  );
}

/**
 * Whether a scope of a message belongs to the EDIT of a closed row - the edit
 * of a closed load and the edit of a closed leg.
 *
 * THE GRANT IS OPENED AGAINST THE REFUSAL OF AN EDIT
 *   The refusal of the edit of a closed row is the refusal that the grant is
 *   opened against - and the refusal of a closed LEG is the refusal of the leg
 *   and not the refusal of another row.
 *
 * @param scope the scope of the message
 * @returns true when the scope belongs to the edit of a closed row
 */
function isLockedEditScope(scope: string): boolean {
  return scope === 'load-locked-edit' || scope.startsWith('leg-locked-edit:');
}

/**
 * Whether the form that brought the refusal that was HELD is still open.
 *
 * THE REFUSAL DOES NOT OUTLIVE ITS ORIGIN
 *   The refusal that is held belongs to the edit of a closed row - and that
 *   edit may be closed while the grant is open: the reader cancels it, or the
 *   server saves it.  The refusal then goes with the edit that brought it: a
 *   refusal with no form behind it would paint a way to the grant that opens
 *   nothing.
 *
 * @returns true when the form of the refusal that was held is still open
 */
function theOriginOfTheHeldRefusalIsOpen(): boolean {
  if (heldRefusal === null) return false;

  if (heldRefusal.scope === 'load-locked-edit') return editingClosedLoad;

  if (heldRefusal.scope.startsWith('leg-locked-edit:')) {
    return editingClosedLeg === heldRefusal.scope.slice('leg-locked-edit:'.length);
  }

  return false;
}

/**
 * THE TRUCKS OF THE TRANSPORTERS OF THE LEGS - by the id of the transporter.
 *
 * The trucks of the form of a grant and of the form of the edit of a closed
 * leg are the trucks of the transporter of the leg: they are read when the
 * form is opened and they are kept while the form is open.
 */
const vehiclesOfTheForm = new Map<string, VehicleRow[]>();

/** The customers of the form of a new load. */
let customersOfTheForm: CustomerRow[] = [];

/**
 * The values that were typed in the form of a new load.
 *
 * A refusal may NEVER throw the work of the reader away (Dennis S9): the
 * values that were typed are kept here and they are the defaults of the form
 * the next time it is painted.  The draft is thrown away when the load is
 * made and when the reader cancels the form.
 */
let createDraft: LoadValues | null = null;

/**
 * The draft of the form of the edit of a load.
 *
 * IT BELONGS TO ONE LOAD
 *   The values that were typed are the fields of the load that was open, and
 *   of no other load: the screen gives the form of the load B only the draft
 *   of the load B.
 */
interface EditDraft {
  /** The id of the load the draft belongs to. */
  loadId: string;
  /** The values that were typed and were refused. */
  values: LoadFieldsValues;
}

/**
 * The values that were typed in the form of the edit of a load.
 *
 * The same rule as the form of the new load: a refusal keeps the values that
 * were typed, and the draft is thrown away when the edit is saved and when
 * the reader cancels it.
 *
 * THE DRAFT BELONGS TO ONE LOAD AND ONE USER
 *   The draft is the work of the reader: it belongs to the load that was open
 *   and to the reader that was signed in.  The draft of a refused edit of the
 *   load A may NOT be the draft of the edit of the load B - the fields of the
 *   load A are not the fields of the load B - and it may not survive the Log
 *   out into the sign in of the next reader.
 */
let editDraft: EditDraft | null = null;

/**
 * Whether the READER typed in the field of the value of the form of the edit.
 *
 * THE VALUE GOES OUT ONLY WHEN THE READER TYPED IT
 *   Two tabs of the same load are two screens of the same record: the tab A
 *   saves a new value and the tab B - whose screen still shows the old one -
 *   saves only the reference.  The value of the tab B may NOT go out with it:
 *   it would revert the money of the tab A in silence, and nobody would see
 *   it happen.
 *
 *   The flag is set by the EVENT of the typing and by nothing else: the value
 *   that the form is PAINTED with is never a value that the reader typed.  A
 *   paint of the same user reads the load again and builds the field with the
 *   value that the load has NOW - and that value may be a value that the
 *   reader never saw and never typed.  So the baseline of the change is not
 *   the value that the form was opened with: it is the TYPING of the reader.
 */
let editValueTyped = false;

/** The transporters of the form of a new leg. */
let transportersOfTheForm: TransporterRow[] = [];

/**
 * The legs of the load that is on the screen - the seq of the next leg is
 * one after the seq that the reader sees.
 */
let legsOfTheScreen: LegRow[] = [];

/**
 * The load that is on the screen - the ISO of the server of a timestamp that
 * was not changed is kept byte for byte.
 */
let loadOfTheScreen: LoadRow | null = null;

/**
 * The milestones that are on the screen - by the id of the milestone.  The
 * ISO of the server of a moment that was not changed is kept byte for byte.
 */
const milestonesOfTheScreen = new Map<string, MilestoneRow>();

/**
 * The forms of the money of the legs.
 *
 * ONE FORM AT A TIME
 *   The form of a new row of money and the form of the edit of a row of money
 *   are the forms of the screen: they live in the state of the app and not in
 *   the markup, because a write is followed by a read of the server and by a
 *   paint of the page - and the form that the reader opened is still open
 *   after that paint.
 */
let addingFinancialFor: string | null = null;
let editingFinancialFor: string | null = null;

/**
 * The draft of the form of the money of a leg.
 *
 * IT BELONGS TO ONE LOAD AND ONE LEG
 *   The values that were typed are the fields of the leg that was open, and of
 *   no other leg: the screen gives the form of the leg B only the draft of the
 *   leg B.  The draft is the work of the reader and it may not survive the Log
 *   out into the sign in of the next reader.
 */
interface FinancialDraft {
  /** The id of the load the draft belongs to. */
  loadId: string;
  /** The id of the leg the draft belongs to. */
  legId: string;
  /** The values that were typed - by the name of the field. */
  values: FinancialFormValues;
  /**
   * Whether the day of the rate was PARTIAL - the control of the browser could
   * not make a day of it and its value is ''.
   *
   * THE FLAG SURVIVES THE PAINT
   *   The control of the day is rebuilt by every paint and a rebuilt control
   *   has no bad input any more - so the flag of the bad input has to be kept
   *   with the DRAFT of the form.  A paint may never turn a day that was
   *   refused into a day that was never typed.
   */
  rateDateBadInput: boolean;
}

/** The draft of the form of a new row of money. */
let financialAddDraft: FinancialDraft | null = null;

/** The draft of the form of the edit of the money of a leg. */
let financialEditDraft: FinancialDraft | null = null;

/**
 * The fields of the form of a new row of money that the reader TYPED in.
 *
 * THE BODY CARRIES WHAT THE READER TOUCHED
 *   Two tabs of the same leg are two screens of the same row: the tab A saves
 *   a new cost and the tab B - whose screen still shows the old one - saves
 *   only the rate share.  The cost of the tab B may NOT go out with it: it
 *   would revert the money of the tab A in silence, and nobody would see it
 *   happen.
 *
 *   The flag is set by the EVENT of the typing and by nothing else: the value
 *   that the form is PAINTED with is never a value that the reader typed.  So
 *   the baseline of the change is not the value that the form was opened with:
 *   it is the TYPING of the reader.
 */
const financialAddTouched = new Set<string>();

/** The fields of the form of the edit of the money that the reader TYPED in. */
const financialEditTouched = new Set<string>();

/**
 * Whether a write is on its way - the buttons of the write are dead while it
 * is, and a write is never sent twice.
 *
 * THE LOCK BELONGS TO THE WRITER THAT TOOK IT
 *   The number is the token of the writer that holds the lock: 0 means that
 *   nobody writes and a positive number belongs to ONE writer.  The answer of
 *   a writer that is gone may not open the lock of the writer that came
 *   after him - so the lock is given back ONLY by the writer that owns it.
 */
let writing = 0;

/** The number of the locks that were taken - every lock takes a number of its own. */
let writingCounter = 0;

/**
 * Takes the lock of the writes.
 *
 * @returns the token of the lock - the writer that took it owns it
 */
function acquireWriting(): number {
  writingCounter += 1;
  writing = writingCounter;

  return writingCounter;
}

/**
 * Gives the lock of the writes back - but ONLY when the lock is still the one
 * of this writer.
 *
 * @param token the token of the lock of this writer
 */
function releaseWriting(token: number): void {
  if (writing === token) writing = 0;
}

/** The message of the last password reset. */
let forgotMessage: string | null = null;

/** The message of the last refusal of the new password. */
let resetError: string | null = null;

/** The message of the last action that the server refused. */
const errors = new Map<string, string>();

/**
 * The message of a pop-up that may not write - the session under which it was
 * opened is not the session of the browser any more.
 */
const SESSION_CHANGED = 'Your session changed. Nothing was saved - please check and try again.';

/**
 * The counter of the renders.
 *
 * EVERY render takes a number and every number is only used once: the
 * number tells whether a render is still the current one.  A read of the
 * database is on its way for a while - and the user may sign out in the
 * meantime.  A paint that belongs to an old render may never go over the
 * sign in: the sign out is there to clear an unattended screen.
 */
let renderCount = 0;

/**
 * The stamp of a render - a painter takes one when it starts and keeps it
 * until it paints.
 */
interface RenderStamp {
  /** The number of the render that took the stamp. */
  readonly count: number;
}

/**
 * Starts a render and takes its stamp.
 *
 * @returns the stamp of the render
 */
function beginRender(): RenderStamp {
  renderCount += 1;

  return { count: renderCount };
}

/**
 * The neutral page of a change of the reader.
 *
 * THE PAGE THAT CARRIES NOTHING
 *   The reader that is gone takes his screen with him: his saved notes, his
 *   typed drafts, the business fields of his screen and the names of his
 *   files.  The page of the change of the reader carries NONE of them - it
 *   says that the access is on its way and it waits.
 *
 * IT IS NOT THE PAGE OF NO ACCESS
 *   The reader that is gone is not the reader that is here, and the answer of
 *   the server decides what comes: the page of no access, the page of the
 *   broken read of the profile or the screen of the next reader.
 *
 * THE PAGE THAT CARRIES NOTHING
 *   The reader that is gone takes his screen with him: his saved notes, his
 *   typed drafts, the business fields of his screen and the names of his
 *   files.  The page of the change of the reader carries NONE of them - it
 *   says that the access is on its way and it waits.
 *
 *   It is NOT the page of no access: the reader that is gone is not the
 *   reader that is here, and the answer of the server decides what comes.
 *
 * @returns the page
 */
function renderTheNeutralPage(): HTMLElement {
  const status = el('p', { class: 'notice', role: 'status' }, 'Loading your access...');

  return el('main', { class: 'page page-narrow' }, el('h1', {}, 'Esmar TMS'), status);
}

/**
 * Whether the render of the stamp is still the current one.
 *
 * The render is current when no other render has started since the stamp
 * was taken AND when there is still a session - the session that the
 * onAuthStateChange of Supabase keeps, so that no question is asked again.
 *
 * @param stamp the stamp of the render
 * @returns true when the render may still paint
 */
function isCurrent(stamp: RenderStamp): boolean {
  return stamp.count === renderCount && session !== null;
}

/**
 * The code of the link of the reset - it is in the address of the browser.
 *
 * @returns the code, or null when the address carries none
 */
function resetCode(): string | null {
  try {
    return new URLSearchParams(window.location.search).get('code');
  } catch {
    return null;
  }
}

/**
 * The state of the link of the reset of the password.
 *
 * The page of the new password does not guess why a link does not work: the
 * exchange of the code of the link is the only thing that knows.  The states
 * and their words live in src/reset-link.ts.
 */
let resetLink: ResetLinkState = 'none';

/**
 * Whether the page is being painted at this moment.
 *
 * THE BROWSER COMMITS A CONTROL THAT GOES AWAY
 *   A control of a moment that the reader typed a partial date in is committed
 *   by the browser when the page is replaced: the browser writes a whole moment
 *   back into the control and the control says that it has NO bad input any
 *   more.  That commit is NOT the typing of the reader, and it may never throw
 *   the flag of the bad input away.
 */
let painting = false;

/**
 * Puts a page on the screen.
 *
 * A page that is ALREADY on the screen is not put on the screen again: the
 * words of a user who types into the form of the sign in are not thrown away
 * by a paint that shows the same page.  The page is built and compared with
 * the one on the screen - and only a DIFFERENT page replaces the one that is
 * there.
 *
 * @param node the page
 * @returns true when the page on the screen was REPLACED - false when the
 *          page that was already there was left alone
 */
function paint(node: HTMLElement): boolean {
  // THE POP-UPS OF AN OPEN THAT IS GONE GO WITH THE PAINT - the pop-up of the
  // final step of UI-7 belongs to the open that opened it: a paint that lands
  // takes it away, and a paint that is on its way leaves it on the screen.
  for (const dialog of document.querySelectorAll('dialog.action-confirm')) {
    if (dialog.getAttribute('data-open-token') !== String(ui7OpenToken)) dialog.remove();
  }

  // The page on the screen and the page that is about to be painted are the
  // SAME page - the user may be typing in it: the page stays as it is.
  //
  // BUT ONLY WHEN THE USER MAY BE TYPING IN IT.  The words of a user live in
  // the fields of the DOM and not in its markup, so the form of the sign in,
  // of the forgotten password and of the new password survives every paint
  // that shows the same screen.
  //
  // Every other page is painted again, ALWAYS.  The rows of the list of the
  // loads carry no id in their markup: two loads with the same text have the
  // same HTML, a page that is not painted again keeps the OLD buttons, and
  // the button of the row then closes a load that is not the load of that
  // row any more (KM1).
  //
  // THE OPEN OF EVERY FORM IS STAMPED BEFORE THE COMPARISON - the forms that
  // are painted carry the generation of the open that paints them, and the
  // stamp is part of the markup of the page: a form that is painted again is
  // a form that carries the stamp of the open that is on the screen now.
  stampTheFormsWithTheirOpen(node);

  if (app.innerHTML === node.outerHTML && app.querySelector('form') !== null) return false;

  // THE DAYS OF THE FORMS THAT ARE OPEN ARE READ HERE - the paint builds the
  // control of the day again and the control that comes knows NOTHING of the
  // day that the reader typed in half: the evidence is read BEFORE the old
  // controls go away.
  captureTheOpenDaysBeforeTheyGo(app);

  // THE PAGE IS REPLACED - the browser commits the controls that go away, and
  // that commit is NOT the typing of the reader.
  painting = true;

  try {
    clear(app);
    app.appendChild(node);
  } finally {
    painting = false;
  }

  return true;
}

/**
 * Starts the timer of the idle logout.
 */
function startIdle(): void {
  if (idleTimer) return;

  idleTimer = createIdleTimer({
    timeoutMs: IDLE_MS,
    onTimeout: () => {
      void handleIdle();
    },
    storage: window.localStorage,
    win: window,
  });
}

/**
 * Stops the timer of the idle logout.
 */
function stopIdle(): void {
  if (!idleTimer) return;

  idleTimer.stop();
  idleTimer = null;
}

/**
 * Writes the moment of the last activity into the local storage.
 *
 * The key is the one that the timer of the idle logout reads - and it is the
 * one that the tabs of one browser SHARE: a sign in in one tab keeps the
 * timer of the other tabs alive.
 *
 * @param now the moment of the activity - the clock of the browser
 */
function writeActivity(now: number = Date.now()): void {
  try {
    window.localStorage.setItem(ACTIVITY_KEY, String(now));
  } catch {
    // A storage that refuses the write (private mode, a full disk) does not
    // stop the sign in - only the timer of this tab loses the moment.
  }
}

/**
 * The idle logout: the session goes and the sign in says why.
 *
 * BOTH sign outs - the idle one and the one of the "Log out" button - sign
 * THIS device out only: the scope of the calls is "local".  This is the
 * decision of Max of 23 Nov: a user who logs out on purpose is out of his own
 * device and keeps the session of his other devices.  A "sign out everywhere"
 * button may come later as a button of its own.
 */
async function handleIdle(): Promise<void> {
  idleNotice = 'You were logged out after 30 minutes without activity.';

  // The pop-ups of the closing die with the session: their YES may not
  // write under the next session and they may not block the sign in.
  closeOpenConfirms();

  await supabase.auth.signOut({ scope: 'local' });

  // The paints that are on their way may not paint over the sign in.
  renderCount += 1;
}

/**
 * The sign out of the "Log out" button - THIS device only, like the idle
 * logout.
 */
async function handleLogout(): Promise<void> {
  // The pop-ups of the closing die with the session: their YES may not
  // write under the next session and they may not block the sign in.
  closeOpenConfirms();

  await supabase.auth.signOut({ scope: 'local' });

  // The paints that are on their way may not paint over the sign in.
  renderCount += 1;
}

/**
 * The sign in - with the password only.  The browser never creates a user.
 *
 * @param email    the email address
 * @param password the password
 */
async function handleSignIn(email: string, password: string): Promise<void> {
  loginError = null;

  if (email === '' || password === '') {
    loginError = 'Enter the email address and the password.';
    clearPasswordField();
    await render();

    return;
  }

  const { data, error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    loginError = error.message;

    // THE PASSWORD OF A REFUSED SIGN IN GOES AWAY - the page on the screen
    // is the same page when the refusal of the server carries the same
    // words, and the page is not painted again.  The password of the user
    // may not stay in the field for the next person at this computer.
    clearPasswordField();

    await render();

    return;
  }

  // The user that is signed in now - the events of the session of the SDK
  // are compared with this id, and a difference is a change of the session.
  if (data.session) {
    authUserId = data.session.user.id;
  }

  idleNotice = null;

  // THE SIGN IN IS AN ACTIVITY - the moment of the last activity is written
  // into the local storage BEFORE the timer of the idle logout starts.  The
  // timer reads that key when it starts: an old key would fire the timer at
  // once and the user would be thrown out again within a second.
  writeActivity();
}

/**
 * The link of the password reset.
 *
 * @param email the email address
 */
async function handleForgot(email: string): Promise<void> {
  loginError = null;
  forgotMessage = null;

  if (email === '') {
    loginError = 'Enter the email address of your account first.';
    await render();

    return;
  }

  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${config.siteUrl}/reset-password`,
  });

  if (error) {
    loginError = error.message;
  } else {
    forgotMessage = 'A link to set a new password is on its way to your inbox.';
  }

  await render();
}

/**
 * The new password, after the link of the reset.
 *
 * @param password the new password
 */
async function handleResetPassword(password: string): Promise<void> {
  resetError = null;

  const { error } = await supabase.auth.updateUser({ password });

  if (error) {
    resetError = error.message;
    await render();

    return;
  }

  navigate('/loads');
}

/**
 * Closes a load or a leg.
 *
 * @param table  the table of the record
 * @param id     the id of the record
 * @param status the status that the record would get
 * @param button the button that was clicked - it is disabled while the write
 *               runs, so that the record is never written twice
 */
async function handleClose(
  table: CloseTable,
  id: string,
  status: CloseStatus,
  button: HTMLButtonElement,
): Promise<void> {
  button.disabled = true;
  errors.delete(id);

  // THE SCREEN OF THIS CLOSING - it is remembered BEFORE the write goes out,
  // because the write takes time and the reader may change in the meantime.
  const stamp = takeScreenStamp();

  // THE SESSION UNDER WHICH THE POP-UP WAS OPENED - the pop-up may not write
  // under a session that is not this one.
  const snapshot: SessionSnapshot = {
    userId: session?.user.id ?? null,
    generation: authGeneration,
  };

  try {
    const result = await closeRecord(
      supabase as unknown as CloseClient,
      table,
      id,
      status,
      async (question: CloseStatus) => {
        const answer = await confirmClose(question);

        if (!answer) return false;

        // THE CHECK RIGHT BEFORE THE WRITE.
        //
        // The session of the browser is SHARED by the tabs and a write in
        // THIS tab fires no event of the storage: the app may not know of a
        // session that changed.  The session is therefore read from the
        // storage of the browser - the storage that the other tab writes
        // into - and it is compared with the session of the click.
        //
        // Nothing is written when ONE of the three does not hold:
        //   * the number of the changes of the session is the same - no
        //     event of the session came in between;
        //   * the session of the app is the session of the click;
        //   * the session of the STORAGE is the session of the click.
        const storedUserId = (await supabase.auth.getSession()).data.session?.user.id ?? null;

        const unchanged = await sessionIsUnchanged(
          snapshot,
          { userId: session?.user.id ?? null, generation: authGeneration },
          storedUserId,
        );

        if (!unchanged) {
          // THE ANSWER THAT COMES LATE PAINTS NOTHING - the reader is on
          // another screen or in another session now, so this row is not
          // touched at all: nothing is written and no refusal is published.
          if (screenMoved(stamp)) return false;

          // NOTHING IS WRITTEN - and the user is told that nothing was saved.
          if (session !== null) {
            errors.set(id, SESSION_CHANGED);
          }

          return false;
        }

        return true;
      },
    );

    // The user may have signed out while the write was on its way: then the
    // record is not read again and nothing is painted over the sign in.
    //
    // A RENDER in the meantime is NOT a reason to drop the answer: the
    // answer of the server belongs to the record and not to the render - a
    // render that happens on its own (the switch of the tab, the refresh of
    // the token) may never hide a refusal of the GIT invariant or a load
    // that was delivered.
    if (session === null) return;

    // THE ANSWER THAT COMES LATE PAINTS NOTHING - the reader is on another
    // screen or in another session now, so the write that was sent is neither
    // cancelled nor retried and NOTHING of this screen is touched.
    if (screenMoved(stamp)) return;

    if (!result.ok && result.message) {
      // The refusal of the server, unchanged, next to the record.
      errors.set(id, result.message);
    }

    // Whether the write worked or was refused, the record is read again from
    // the server: the interface never believes its own state.
    await render();
  } finally {
    button.disabled = false;
  }
}

/**
 * The words of a refusal of the server - the message of the server,
 * unchanged.
 *
 * @param error the error
 * @returns the words
 */
function wordsOf(error: unknown): string {
  if (error instanceof Error && error.message !== '') return error.message;

  return 'The database could not be reached.';
}

/**
 * Opens the form of a new load - the customers of the pick-list are read
 * first.
 */
async function handleCreateOpen(): Promise<void> {
  actionMessage = null;

  // THE GENERATION OF THIS OPEN - it is remembered BEFORE the read of the
  // customers, because the read takes time and the form may be closed while
  // the read is on its way.
  const generation = createOpenGeneration;

  try {
    const customers = await fetchCustomers();

    if (session === null) return;

    // A STALE OPEN - the form was closed while the read was on its way (PR22 15e)
    if (generation !== createOpenGeneration) return;

    customersOfTheForm = customers;
    creating = true;

    // THE FLAGS OF THE DAYS - a form that opens is a form that starts clean.
    clearTheFlagsOfTheDaysOfTheForm('load-create');

    await render();
  } catch (error) {
    if (session === null) return;

    // A STALE OPEN THAT FAILS PAINTS NOTHING - the form was closed while the
    // read was on its way, so the refusal belongs to a form that is not here.
    if (generation !== createOpenGeneration) return;

    actionMessage = { scope: 'page', text: wordsOf(error) };

    await render();
  }
}

/**
 * Throws the form of a new load away - NOTHING is written.
 */
function handleCancelCreate(): void {
  // A CLOSE KILLS THE OPEN THAT IS ON ITS WAY (PR22 15e)
  createOpenGeneration += 1;
  creating = false;
  createDraft = null;

  // THE FLAGS OF THE DAYS - the form that is closed takes its days with it.
  clearTheFlagsOfTheDaysOfTheForm('load-create');

  actionMessage = null;

  void render();
}

/**
 * The refusal of a value of a load that is not a plain decimal.
 *
 * The words are the same for the three of them ('R400 000.00', '1,000.50'
 * and '1e3'): the reader typed something that is not a decimal of a
 * database, and a text that is not a decimal is not a value.
 */
const LOAD_VALUE_REFUSAL = 'Load value: digits and one point only, e.g. 400000.00';

/**
 * The refusal of a moment of the load that is not a moment.
 *
 * THE CONTROL OF THE BROWSER SAYS IT
 *   A text that is not a day and a time is the "bad input" of the control of the
 *   browser and its value is ''.  The reader may write the whole moment again
 *   or clear the field on purpose - and a clear that the reader asked for is a
 *   NULL that the contract of the load allows.
 */
const DATE_REFUSAL = 'Enter the date and time in full, or clear the field.';

/**
 * The refusal of a DAY of a leg that is not a day.
 *
 * THE DAY OF A LEG IS A DAY AND NOT A MOMENT
 *   The day of a leg is a day and not a moment: the words of the refusal are
 *   the words of a day and not the words of a moment.
 */
const DAY_REFUSAL = 'Enter the date in full, or clear the field.';

/**
 * Creates a draft load.
 *
 * The loadcon and the status belong to the database: the body carries the
 * fields of the client only.  On success the load is read again and its own
 * page is opened.
 *
 * THE VALUES THAT WERE TYPED ARE KEPT
 *   A refusal may never throw the work of the reader away (Dennis S9): the
 *   values that were typed are the defaults of the form after a refusal - of
 *   the value and of the server alike.  The draft is thrown away when the
 *   load is made.
 *
 * @param values the values of the form
 * @param button the button that was clicked
 */
async function handleSaveLoad(values: LoadValues, button: HTMLButtonElement): Promise<void> {
  if (writing) return;

  // A form that was cancelled or closed saves NOTHING (PR22 MF-1)
  if (!creating) {
    sayThatNothingWasSaved(button);

    return;
  }

  // THE OPEN THAT PAINTED THIS FORM - an ordinary Save belongs to the open of
  // its own form (PR24 H1): a form that was cancelled and that is still on the
  // screen may not write, and a refused Save writes NOTHING.
  const formOfTheSave = button.closest('form');

  if (formOfTheSave === null || isTheFormOfTheOpenThatIsOnTheScreen(formOfTheSave) !== true) {
    sayThatNothingWasSaved(button);

    return;
  }

  // THE LOCK OF THE WRITE - it belongs to the writer that took it, and only
  // that writer may give it back.
  const writeToken = acquireWriting();

  // THE SCREEN OF THIS WRITE - it is remembered BEFORE the write goes out,
  // because the write takes time and the reader may change in the meantime.
  const stamp = takeScreenStamp();
  button.disabled = true;
  actionMessage = null;

  // THE DRAFT OF THE FORM - it is kept until the load is made or the reader
  // cancels the form.
  createDraft = values;

  try {
    // THE MOMENT OF THE LOADCON THAT IS PARTIAL (PR23 F1c): the control of
    // the browser has the bad input and the moment is not a moment.  The
    // moment is refused HERE, in front of the reader, and NOTHING goes out -
    // a write that carries a NULL of the loadcon clears the moment of the
    // load without the reader ever asking for it.
    //
    //   THE FLAG OF THE MOMENT IS READ HERE - the control of the form is read
    //   before the paint of the refusal: a moment that was typed in half has
    //   no value and the browser itself says that it is a bad input.  The
    //   flag that a paint has taken away is still here: it is the flag of the
    //   moment that the reader typed in half and it survives every paint.
    const scopeOfTheNewLoad = 'load-create';
    const daysOfTheNewLoad = daysOfTheForm(scopeOfTheNewLoad);
    const formOfTheNewLoad = button.closest('form');

    if (formOfTheNewLoad !== null) {
      captureTheBadInputOfTheDaysOfAForm(
        formOfTheNewLoad,
        daysOfTheNewLoad,
        flagsOf(scopeOfTheNewLoad),
      );
    }

    if (daysOfTheNewLoad.some((field) => flagsOf(scopeOfTheNewLoad).has(field))) {
      actionMessage = { scope: scopeOfTheNewLoad, text: DATE_REFUSAL };

      await render();

      return;
    }

    // THE VALUE OF THE LOAD - the three answers of the rule of src/decimal.ts.
    //   A blank goes as NULL and a plain decimal goes as the STRING that was
    //   typed.  A text that is NOT a plain decimal is NONE of the two: it is
    //   refused HERE, in front of the reader, and NOTHING is written - the
    //   screen stays on the form of the new load and it does not open a load
    //   that has no value.
    //
    //   WHY: a load with NO value may not be activated - the database refuses
    //   it ('GIT: missing load value') and it may not be given a truck.  The
    //   value may be given LATER - the form of the edit of a DRAFT carries
    //   the field of the value - but a value that was lost in silence is a
    //   value that is GONE.
    const parsedValue = parseLoadValue(values.loadValue);

    if (parsedValue.kind === 'invalid') {
      actionMessage = { scope: 'load-create', text: LOAD_VALUE_REFUSAL };

      await render();

      return;
    }

    const payload = loadInsertPayload({
      kind: values.kind,
      customerId: values.customerId,
      notes: values.notes,
      loadValue: values.loadValue,
      customerReference: values.customerReference ?? undefined,
      customerRequestDetails: values.customerRequestDetails ?? undefined,
      commercialRequirements: values.commercialRequirements ?? undefined,
      depot: values.depot ?? undefined,
      controller: values.controller ?? undefined,
      loadconSentToTransporterAt: values.loadconSentToTransporterAt ?? undefined,
      loadconSentToCustomerAt: values.loadconSentToCustomerAt ?? undefined,
    });

    const result = await createLoad(payload);

    // The user may have signed out while the write was on its way.
    if (session === null) return;

    // THE ANSWER THAT COMES LATE PAINTS NOTHING - the reader is on another
    // screen or in another session now, so the write that was sent is neither
    // cancelled nor retried and NOTHING of this screen is touched.
    if (screenMoved(stamp)) return;

    if (!result.ok) {
      actionMessage = { scope: 'load-create', text: result.message ?? NO_CHANGE };

      await render();

      return;
    }

    const id = typeof result.row?.id === 'string' ? result.row.id : null;

    if (id === null) {
      actionMessage = { scope: 'load-create', text: NO_CHANGE };

      await render();

      return;
    }

    // A CLOSE KILLS THE OPEN THAT IS ON ITS WAY (PR22 15e)
    createOpenGeneration += 1;
    creating = false;

    // THE FLAGS OF THE DAYS - the load that was made takes its days with it.
    clearTheFlagsOfTheDaysOfTheForm('load-create');

    // THE LOAD WAS MADE - the draft of the form is thrown away with it.
    createDraft = null;

    // THE SCREEN OPENS THE LOAD THAT THE DATABASE MADE - the page of the
    // load reads it again from the server.
    navigate(`/loads/${id}`);
  } finally {
    releaseWriting(writeToken);
    button.disabled = false;
  }
}

/**
 * Opens the form of a new leg - the transporters of the pick-list are read
 * first.
 */
async function handleAddLegOpen(): Promise<void> {
  actionMessage = null;

  // THE GENERATION OF THIS OPEN - it is remembered BEFORE the read of the
  // transporters, because the read takes time and the form may be closed while
  // the read is on its way.
  const generation = addLegOpenGeneration;

  try {
    const transporters = await fetchTransporters();

    if (session === null) return;

    // A STALE OPEN - the form was closed while the read was on its way (PR22 15e)
    if (generation !== addLegOpenGeneration) return;

    transportersOfTheForm = transporters;
    addingLeg = true;

    // THE FLAGS OF THE DAYS - a form that opens is a form that starts clean.
    clearTheFlagsOfTheDaysOfTheForm('leg-add');

    await render();
  } catch (error) {
    if (session === null) return;

    // A STALE OPEN THAT FAILS PAINTS NOTHING - the form was closed while the
    // read was on its way, so the refusal belongs to a form that is not here.
    if (generation !== addLegOpenGeneration) return;

    actionMessage = { scope: 'page', text: wordsOf(error) };

    await render();
  }
}

/**
 * Throws the form of a new leg away - NOTHING is written.
 */
function handleCancelAddLeg(): void {
  // A CLOSE KILLS THE OPEN THAT IS ON ITS WAY (PR22 15e)
  addLegOpenGeneration += 1;
  addingLeg = false;

  // THE FLAGS OF THE DAYS - the form that is closed takes its days with it.
  clearTheFlagsOfTheDaysOfTheForm('leg-add');

  actionMessage = null;

  void render();
}

/**
 * Adds a leg to the load.
 *
 * The seq of the leg is one after the seq that the reader sees and the legs
 * that are there are never renumbered.  The status of the leg belongs to the
 * database.
 *
 * @param loadId the id of the load
 * @param values the values of the form
 * @param button the button that was clicked
 */
async function handleSaveLeg(
  loadId: string,
  values: LegValues,
  button: HTMLButtonElement,
): Promise<void> {
  if (writing) return;

  // A form that was cancelled or closed saves NOTHING (PR22 MF-1)
  if (!addingLeg) {
    sayThatNothingWasSaved(button);

    return;
  }

  // THE OPEN THAT PAINTED THIS FORM - an ordinary Save belongs to the open of
  // its own form (PR24 H1): a form that was cancelled and that is still on the
  // screen may not write, and a refused Save writes NOTHING.
  const formOfTheSave = button.closest('form');

  if (formOfTheSave === null || isTheFormOfTheOpenThatIsOnTheScreen(formOfTheSave) !== true) {
    sayThatNothingWasSaved(button);

    return;
  }

  // THE LOCK OF THE WRITE - it belongs to the writer that took it, and only
  // that writer may give it back.
  const writeToken = acquireWriting();

  // THE SCREEN OF THIS WRITE - it is remembered BEFORE the write goes out,
  // because the write takes time and the reader may change in the meantime.
  const stamp = takeScreenStamp();
  button.disabled = true;
  actionMessage = null;

  try {
    // THE DAY OF THE LEG THAT IS PARTIAL (PR23 F1c): the control of the
    // browser has the bad input and the day is not a day of the calendar.
    // The day is refused HERE, in front of the reader, and NOTHING goes out -
    // a write that carries a NULL of the delivery clears the day of the leg
    // without the reader ever asking for it.
    //
    //   THE FLAG OF THE DAY IS READ HERE - the control of the form is read
    //   before the paint of the refusal: a day that was typed in half has no
    //   value and the browser itself says that it is a bad input.  The flag
    //   that a paint has taken away is still here: it is the flag of the day
    //   that the reader typed in half and it survives every paint.
    const scopeOfTheNewLeg = 'leg-add';
    const daysOfTheNewLeg = daysOfTheForm(scopeOfTheNewLeg);
    const formOfTheNewLeg = button.closest('form');

    if (formOfTheNewLeg !== null) {
      captureTheBadInputOfTheDaysOfAForm(
        formOfTheNewLeg,
        daysOfTheNewLeg,
        flagsOf(scopeOfTheNewLeg),
      );
    }

    if (daysOfTheNewLeg.some((field) => flagsOf(scopeOfTheNewLeg).has(field))) {
      actionMessage = { scope: scopeOfTheNewLeg, text: DAY_REFUSAL };

      await render();

      return;
    }

    const payload = legInsertPayload({
      loadId,
      seq: nextSeq(legsOfTheScreen),
      transporterId: values.transporterId,
      vehicleId: values.vehicleId,
      deliveryDate: values.deliveryDate,
      loadingAddress: values.loadingAddress,
      offloadingAddress: values.offloadingAddress,
      driverId: values.driverId,
    });

    const result = await addLeg(payload);

    if (session === null) return;

    // THE ANSWER THAT COMES LATE PAINTS NOTHING - the reader is on another
    // screen or in another session now, so the write that was sent is neither
    // cancelled nor retried and NOTHING of this screen is touched.
    if (screenMoved(stamp)) return;

    if (!result.ok) {
      actionMessage = { scope: 'leg-add', text: result.message ?? NO_CHANGE };

      await render();

      return;
    }

    // A CLOSE KILLS THE OPEN THAT IS ON ITS WAY (PR22 15e)
    addLegOpenGeneration += 1;
    addingLeg = false;

    // THE FLAGS OF THE DAYS - the edit that is saved takes its days with it.
    clearTheFlagsOfTheDaysOfTheForm('leg-add');

    // THE READ AGAIN - the interface never believes its own state.
    await render();
  } finally {
    releaseWriting(writeToken);
    button.disabled = false;
  }
}

/**
 * Activates a draft load.
 *
 * The write carries ONLY the status and the id of the load: the database
 * decides whether the load may be activated and the refusal is shown
 * UNCHANGED.  A write is never tried a second time.
 *
 * @param loadId the id of the load
 * @param button the button that was clicked
 */
async function handleActivate(loadId: string, button: HTMLButtonElement): Promise<void> {
  if (writing) return;

  // THE LOCK OF THE WRITE - it belongs to the writer that took it, and only
  // that writer may give it back.
  const writeToken = acquireWriting();

  // THE SCREEN OF THIS WRITE - it is remembered BEFORE the write goes out,
  // because the write takes time and the reader may change in the meantime.
  const stamp = takeScreenStamp();
  button.disabled = true;
  actionMessage = null;

  try {
    const result = await activateLoad(loadId);

    if (session === null) return;

    // THE ANSWER THAT COMES LATE PAINTS NOTHING - the reader is on another
    // screen or in another session now, so the write that was sent is neither
    // cancelled nor retried and NOTHING of this screen is touched.
    if (screenMoved(stamp)) return;

    if (!result.ok) {
      actionMessage = { scope: 'activate', text: result.message ?? NO_CHANGE };
    }

    // Whether the write worked or was refused, the load is read again.
    await render();
  } finally {
    releaseWriting(writeToken);
    button.disabled = false;
  }
}

/**
 * Opens the edit of the fields of BE-1 and of the legs - or closes it.
 *
 * WHILE A WRITE IS ON ITS WAY THE FORM IS INERT
 *   A write that is on its way has to land in the form that was sent: the
 *   Edit and the Cancel may not close that form, or the refusal of the
 *   server would land in another place than the one the reader is looking at.
 */
function handleEdit(): void {
  if (writing) return;

  // THE OPEN THAT IS ON ITS WAY - a Save that was deferred belongs to the
  // open that asked for it, and this open is another one now.
  loadEditOpenGeneration += 1;
  editing = !editing;
  actionMessage = null;

  // THE FLAGS OF THE DAYS - a form that opens is a form that starts clean
  // and a form that is closed takes its days with it.
  clearTheFlagsOfTheDaysOfTheForm('load-edit');

  // THE FLAG OF THE VALUE - the form is opened with the value that the load
  // has and the reader typed NOTHING in it yet.  The form that is closed
  // takes the flag with it.
  editValueTyped = false;

  if (!editing) {
    // THE DRAFT OF THE FORM - it is thrown away with the form.
    editDraft = null;
  }

  void render();
}

/**
 * Closes the edit - NOTHING is written.
 *
 * WHILE A WRITE IS ON ITS WAY THE FORM IS INERT
 *   The form that was sent stays open until the answer of the server is in
 *   it - and the answer of the server has to land in THAT form.
 */
function handleCancelEdit(): void {
  if (writing) return;

  // THE FLAGS OF THE DAYS - the form that is closed takes its days with it.
  if (editingMilestone !== null) {
    clearTheFlagsOfTheDaysOfTheForm(`milestone-edit:${editingMilestone}`);
  }

  editing = false;
  editingMilestone = null;
  editDraft = null;
  editValueTyped = false;

  // THE OPEN OF THE EDIT OF THE MILESTONE IS GONE - a Save that was deferred
  // belongs to the open that asked for it.
  milestoneEditOpenGeneration += 1;

  // THE OPEN THAT IS ON ITS WAY - the Save that was deferred for the edit
  // that is closed now belongs to an open that is gone.
  loadEditOpenGeneration += 1;

  clearTheFlagsOfTheDaysOfTheForm('load-edit');

  actionMessage = null;

  void render();
}

/**
 * Saves the fields of BE-1 of a load - AND the value of the load, when the
 * reader typed it.
 *
 * The body carries the seven columns of BE-1 - and the value of the load ONLY
 * when the reader typed in the field of the value: an edit of another field
 * may never revert a value that was saved in the meantime by another tab (see
 * the rule of the value below).
 *
 * THE VALUE OF THE LOAD
 *   A blank goes as NULL and a plain decimal goes as the STRING that was
 *   typed.  A text that is NOT a plain decimal is refused HERE, in front of
 *   the reader: NOTHING is written, the screen stays on the load and the form
 *   stays open with the values that were typed.
 *
 *   The form of a load that is not a DRAFT carries NO field of the value -
 *   the value of such a load may not change - and then there is nothing to
 *   parse and nothing to send.
 *
 * WHY THE VALUE GOES OUT ONLY WHEN THE READER TYPED IT
 *   Two tabs of the same load are two screens of the same record: the tab A
 *   saves a new value and the tab B - whose screen still shows the old one -
 *   saves only the reference.  The value of the tab B may NOT go out with it:
 *   it would revert the money of the tab A in silence, and nobody would see
 *   it happen.
 *
 *   So the baseline of the value is not the value that the form was OPENED
 *   with: it is the TYPING of the reader.  The value that the form is PAINTED
 *   with is never a value that he typed - a paint of the same user reads the
 *   load again and builds the field with the value that the load has NOW, and
 *   that value may be a value that the reader never saw.  A save that changed
 *   only the reference carries NO value at all, and the money of the load may
 *   NOT be reverted in silence.
 *
 * THE VALUES THAT WERE TYPED ARE KEPT
 *   A refusal may never throw the work of the reader away (Dennis S9): the
 *   values that were typed are the defaults of the form after a refusal - of
 *   the value and of the server alike.
 *
 * @param values the values of the form
 * @param button the button that was clicked
 */
async function handleSaveFields(values: LoadFieldsValues, button: HTMLButtonElement): Promise<void> {
  if (writing) return;

  // A form that was cancelled or closed saves NOTHING (PR22 MF-1)
  if (!editing) {
    sayThatNothingWasSaved(button);

    return;
  }

  // THE LOCK OF THE WRITE - it belongs to the writer that took it, and only
  // that writer may give it back.
  const writeToken = acquireWriting();

  // THE SCREEN OF THIS WRITE - it is remembered BEFORE the write goes out,
  // because the write takes time and the reader may change in the meantime.
  const stamp = takeScreenStamp();
  button.disabled = true;
  actionMessage = null;

  try {
    const load = loadOfTheScreen;

    if (!load) {
      actionMessage = { scope: 'load-edit', text: NO_CHANGE };

      await render();

      return;
    }

    // THE DRAFT OF THE FORM - it is kept until the edit is saved or the reader
    // cancels it, and it belongs to the load that is on the screen.
    editDraft = { loadId: load.id, values };

    // THE MOMENT OF THE LOADCON THAT IS PARTIAL (PR23 F1c): the control of
    // the browser has the bad input and the moment is not a moment.  The
    // moment is refused HERE, in front of the reader, and NOTHING goes out -
    // a write that carries a NULL of the loadcon clears the moment of the
    // load without the reader ever asking for it.
    //
    //   THE DRAFT STAYS - a refusal may never throw the work of the reader
    //   away (Dennis S9): the values that were typed are the defaults of the
    //   form after the refusal.
    //
    //   THE FLAG OF THE MOMENT IS READ HERE - the control of the form is read
    //   before the paint of the refusal: a moment that was typed in half has
    //   no value and the browser itself says that it is a bad input.  The
    //   flag that a paint has taken away is still here: it is the flag of the
    //   moment that the reader typed in half and it survives every paint.
    const scopeOfTheEdit = 'load-edit';
    const daysOfTheEdit = daysOfTheForm(scopeOfTheEdit);
    const formOfTheEdit = button.closest('form');

    if (formOfTheEdit !== null) {
      captureTheBadInputOfTheDaysOfAForm(formOfTheEdit, daysOfTheEdit, flagsOf(scopeOfTheEdit));

      // A BLANK THAT ONLY A SCRIPT MADE - the two moments of the loadcon are
      // days that the load ALREADY holds: a blank over them may not be written
      // unless the reader asked for it with his own hands.
      refuseTheUntrustedBlanks(
        flagsOf(scopeOfTheEdit),
        daysOfTheEdit,
        theDaysOfTheControls(formOfTheEdit, daysOfTheEdit),
        {
          loadcon_sent_to_transporter_at: load.loadcon_sent_to_transporter_at ?? null,
          loadcon_sent_to_customer_at: load.loadcon_sent_to_customer_at ?? null,
        },
      );
    }

    if (daysOfTheEdit.some((field) => flagsOf(scopeOfTheEdit).has(field))) {
      actionMessage = { scope: scopeOfTheEdit, text: DATE_REFUSAL };

      await render();

      return;
    }

    // THE VALUE OF THE LOAD - the three answers of the rule of src/decimal.ts,
    // the same rule as the create.  A text that is NOT a plain decimal is
    // refused HERE, in front of the reader: NOTHING is written, the screen
    // stays on the load and the form stays open with the values that were
    // typed.
    //
    //   A form without the field of the value - the form of a load that is
    //   not a DRAFT - carries no value at all: there is nothing to parse and
    //   nothing to send.
    let loadValue: string | undefined;

    if (values.loadValue !== undefined) {
      const parsedValue = parseLoadValue(values.loadValue);

      if (parsedValue.kind === 'invalid') {
        actionMessage = { scope: 'load-edit', text: LOAD_VALUE_REFUSAL };

        await render();

        return;
      }

      // ONLY A VALUE THAT THE READER TYPED GOES OUT - a blank that the
      // reader typed goes as NULL and a plain decimal goes as the STRING
      // that he typed.  A value that the form was PAINTED with is not a
      // value that the reader typed, and nothing goes out at all.
      if (editValueTyped) {
        loadValue = values.loadValue;
      }
    }

    const payload = loadFieldsPayload({
      customerReference: values.customerReference,
      customerRequestDetails: values.customerRequestDetails,
      commercialRequirements: values.commercialRequirements,
      depot: values.depot,
      controller: values.controller,
      loadconSentToTransporterAt: values.loadconSentToTransporterAt,
      loadconSentToCustomerAt: values.loadconSentToCustomerAt,
      loadValue,
      originalLoadconSentToTransporterAt: load.loadcon_sent_to_transporter_at ?? null,
      originalLoadconSentToCustomerAt: load.loadcon_sent_to_customer_at ?? null,
    });

    const result = await updateLoadFields(load.id, payload);

    if (session === null) return;

    // THE ANSWER THAT COMES LATE PAINTS NOTHING - the reader is on another
    // screen or in another session now, so the write that was sent is neither
    // cancelled nor retried and NOTHING of this screen is touched.
    if (screenMoved(stamp)) return;

    if (!result.ok) {
      actionMessage = { scope: 'load-edit', text: result.message ?? NO_CHANGE };

      await render();

      return;
    }

    editing = false;

    // THE OPEN THAT IS ON ITS WAY - the edit that is saved is closed, and a
    // Save that was deferred belongs to the open that asked for it.
    loadEditOpenGeneration += 1;

    // THE FLAGS OF THE DAYS - the edit that is saved takes its days with it.
    clearTheFlagsOfTheDaysOfTheForm('load-edit');

    // THE EDIT WAS SAVED - the draft of the form is thrown away with it.
    editDraft = null;
    editValueTyped = false;

    await render();
  } finally {
    releaseWriting(writeToken);
    button.disabled = false;
  }
}

/**
 * Saves the addresses and the driver of a leg - and nothing else.
 *
 * @param legId  the id of the leg
 * @param values the values of the form
 * @param button the button that was clicked
 */
async function handleSaveLegEdit(
  legId: string,
  values: LegValues,
  button: HTMLButtonElement,
): Promise<void> {
  if (writing) return;

  // A form that was cancelled or closed saves NOTHING (PR22 MF-1)
  if (!editing) {
    sayThatNothingWasSaved(button);

    return;
  }

  // THE LOCK OF THE WRITE - it belongs to the writer that took it, and only
  // that writer may give it back.
  const writeToken = acquireWriting();

  // THE SCREEN OF THIS WRITE - it is remembered BEFORE the write goes out,
  // because the write takes time and the reader may change in the meantime.
  const stamp = takeScreenStamp();
  button.disabled = true;
  actionMessage = null;

  try {
    const payload = legEditPayload({
      loadingAddress: values.loadingAddress,
      offloadingAddress: values.offloadingAddress,
      driverId: values.driverId,
    });

    const result = await updateLeg(legId, payload);

    if (session === null) return;

    // THE ANSWER THAT COMES LATE PAINTS NOTHING - the reader is on another
    // screen or in another session now, so the write that was sent is neither
    // cancelled nor retried and NOTHING of this screen is touched.
    if (screenMoved(stamp)) return;

    if (!result.ok) {
      actionMessage = { scope: `leg-edit:${legId}`, text: result.message ?? NO_CHANGE };

      await render();

      return;
    }

    editing = false;

    // THE OPEN THAT IS ON ITS WAY - the edit that is saved is closed, and a
    // Save that was deferred belongs to the open that asked for it.
    loadEditOpenGeneration += 1;

    // THE EDIT WAS SAVED - the draft of the form is thrown away with it.
    editDraft = null;
    editValueTyped = false;

    await render();
  } finally {
    releaseWriting(writeToken);
    button.disabled = false;
  }
}

/**
 * Opens the form of a new milestone of a leg.
 *
 * @param legId the id of the leg
 */
function handleAddMilestoneOpen(legId: string): void {
  addingMilestoneFor = legId;
  editingMilestone = null;

  // THE OPEN OF THE EDIT OF THE MILESTONE IS GONE - the add of a milestone
  // closes the edit of a milestone, and a Save that was deferred for that
  // edit belongs to an open that is gone.
  milestoneEditOpenGeneration += 1;

  actionMessage = null;

  void render();
}

/**
 * Closes the form of a new milestone - NOTHING is written.
 */
function handleCancelMilestone(): void {
  addingMilestoneFor = null;
  actionMessage = null;

  void render();
}

/**
 * Opens the form of the edit of a milestone.
 *
 * @param milestoneId the id of the milestone
 */
function handleEditMilestoneOpen(milestoneId: string): void {
  editingMilestone = milestoneId;
  addingMilestoneFor = null;

  // THE OPEN OF THE EDIT OF THE MILESTONE - a Save that is deferred for the
  // edit of THIS milestone belongs to THIS open.
  milestoneEditOpenGeneration += 1;

  // THE FLAGS OF THE DAYS - a form that opens is a form that starts clean.
  clearTheFlagsOfTheDaysOfTheForm(`milestone-edit:${milestoneId}`);

  actionMessage = null;

  void render();
}

/**
 * Closes the form of the edit of a milestone - NOTHING is written.
 */
function handleCancelMilestoneEdit(): void {
  // THE FLAGS OF THE DAYS - the form that is closed takes its days with it.
  if (editingMilestone !== null) {
    clearTheFlagsOfTheDaysOfTheForm(`milestone-edit:${editingMilestone}`);
  }

  editingMilestone = null;
  actionMessage = null;

  // THE OPEN OF THE EDIT OF THE MILESTONE IS GONE - the edit that is closed
  // is an open that is gone, and its deferred Save goes out to nothing.
  milestoneEditOpenGeneration += 1;

  void render();
}

/**
 * Adds a milestone to the timeline of a leg.
 *
 * The body carries the leg, the type, the moment and the comment - and
 * nothing else: the creator and the creation time belong to the server.
 *
 * @param legId  the id of the leg
 * @param values the values of the form
 * @param button the button that was clicked
 */
async function handleSaveMilestone(
  legId: string,
  values: MilestoneValues,
  button: HTMLButtonElement,
): Promise<void> {
  if (writing) return;

  // A form that was cancelled or closed saves NOTHING (PR22 MF-1)
  if (addingMilestoneFor !== legId) {
    sayThatNothingWasSaved(button);

    return;
  }

  // THE LOCK OF THE WRITE - it belongs to the writer that took it, and only
  // that writer may give it back.
  const writeToken = acquireWriting();

  // THE SCREEN OF THIS WRITE - it is remembered BEFORE the write goes out,
  // because the write takes time and the reader may change in the meantime.
  const stamp = takeScreenStamp();
  button.disabled = true;
  actionMessage = null;

  try {
    const payload = milestoneInsertPayload({
      legId,
      milestoneType: values.milestoneType,
      occurredAt: values.occurredAt,
      comment: values.comment,
    });

    // A moment that is invalid or incomplete is NOT submitted.
    if (payload === null) {
      actionMessage = { scope: `milestone-add:${legId}`, text: NO_CHANGE };

      await render();

      return;
    }

    const result = await addMilestone(payload);

    if (session === null) return;

    // THE ANSWER THAT COMES LATE PAINTS NOTHING - the reader is on another
    // screen or in another session now, so the write that was sent is neither
    // cancelled nor retried and NOTHING of this screen is touched.
    if (screenMoved(stamp)) return;

    if (!result.ok) {
      actionMessage = { scope: `milestone-add:${legId}`, text: result.message ?? NO_CHANGE };

      await render();

      return;
    }

    addingMilestoneFor = null;

    await render();
  } finally {
    releaseWriting(writeToken);
    button.disabled = false;
  }
}

/**
 * Saves the type, the moment and the comment of a milestone - and nothing
 * else.
 *
 * @param milestoneId the id of the milestone
 * @param values      the values of the form
 * @param button      the button that was clicked
 */
async function handleSaveMilestoneEdit(
  milestoneId: string,
  values: MilestoneValues,
  button: HTMLButtonElement,
): Promise<void> {
  if (writing) return;

  // A form that was cancelled or closed saves NOTHING (PR22 MF-1)
  if (editingMilestone !== milestoneId) {
    sayThatNothingWasSaved(button);

    return;
  }

  // THE OPEN THAT PAINTED THIS FORM - an ordinary Save belongs to the open of
  // its own form (PR24 H1): a form that was cancelled and that is still on the
  // screen may not write, and a refused Save writes NOTHING.
  const formOfTheSave = button.closest('form');

  if (formOfTheSave === null || isTheFormOfTheOpenThatIsOnTheScreen(formOfTheSave) !== true) {
    sayThatNothingWasSaved(button);

    return;
  }

  // THE LOCK OF THE WRITE - it belongs to the writer that took it, and only
  // that writer may give it back.
  const writeToken = acquireWriting();

  // THE SCREEN OF THIS WRITE - it is remembered BEFORE the write goes out,
  // because the write takes time and the reader may change in the meantime.
  const stamp = takeScreenStamp();
  button.disabled = true;
  actionMessage = null;

  try {
    const milestone = milestonesOfTheScreen.get(milestoneId);

    // THE MOMENT OF THE MILESTONE THAT IS PARTIAL (PR23 F1c): the control of
    // the browser has the bad input and the moment is not a moment.  The
    // moment is refused HERE, in front of the reader, and NOTHING goes out -
    // a write that carries a NULL of the moment clears the moment of the
    // milestone without the reader ever asking for it.
    //
    //   THE DAY OF A MILESTONE IS REQUIRED - there is no clear to prove: a
    //   moment that is not a moment is a refusal and not a NULL.
    //
    //   THE FLAG OF THE MOMENT IS READ HERE - the control of the form is read
    //   before the paint of the refusal: a moment that was typed in half has
    //   no value and the browser itself says that it is a bad input.  The
    //   flag that a paint has taken away is still here: it is the flag of the
    //   moment that the reader typed in half and it survives every paint.
    const scopeOfTheEdit = `milestone-edit:${milestoneId}`;
    const daysOfTheEdit = daysOfTheForm(scopeOfTheEdit);
    const formOfTheEdit = button.closest('form');

    if (formOfTheEdit !== null) {
      captureTheBadInputOfTheDaysOfAForm(formOfTheEdit, daysOfTheEdit, flagsOf(scopeOfTheEdit));
    }

    if (daysOfTheEdit.some((field) => flagsOf(scopeOfTheEdit).has(field))) {
      actionMessage = { scope: scopeOfTheEdit, text: DATE_REFUSAL };

      await render();

      return;
    }

    const payload = milestoneEditPayload({
      milestoneType: values.milestoneType,
      occurredAt: values.occurredAt,
      comment: values.comment,
      originalOccurredAt: milestone?.occurred_at ?? null,
    });

    // A moment that is invalid or incomplete is NOT submitted.
    if (payload === null) {
      actionMessage = { scope: `milestone-edit:${milestoneId}`, text: NO_CHANGE };

      await render();

      return;
    }

    const result = await updateMilestone(milestoneId, payload);

    if (session === null) return;

    // THE ANSWER THAT COMES LATE PAINTS NOTHING - the reader is on another
    // screen or in another session now, so the write that was sent is neither
    // cancelled nor retried and NOTHING of this screen is touched.
    if (screenMoved(stamp)) return;

    if (!result.ok) {
      actionMessage = { scope: `milestone-edit:${milestoneId}`, text: result.message ?? NO_CHANGE };

      await render();

      return;
    }

    editingMilestone = null;

    // THE OPEN OF THE EDIT OF THE MILESTONE IS GONE - the edit that is saved
    // is an open that is gone, and its deferred Save goes out to nothing.
    milestoneEditOpenGeneration += 1;

    // THE FLAGS OF THE DAYS - the edit that is saved takes its days with it.
    clearTheFlagsOfTheDaysOfTheForm(`milestone-edit:${milestoneId}`);

    await render();
  } finally {
    releaseWriting(writeToken);
    button.disabled = false;
  }
}

/**
 * Opens the form of a new row of money for a leg.
 *
 * THE FORM OPENS AT ONCE
 *   Opening a form writes NOTHING: the page that is on the screen knows its
 *   own data already, and the form of the money opens with the click and not
 *   after a read of the server.
 *
 * WHILE A WRITE IS ON ITS WAY NOTHING OPENS
 *   A write that is on its way has to land in the form that was sent - and
 *   only ONE form of the money is open at a time, so a second form may only
 *   be opened DURING a write.  The opening is therefore inert while a write
 *   is on its way.
 *
 * @param legId the id of the leg
 */
function handleAddFinancialOpen(legId: string): void {
  if (writing) return;

  addingFinancialFor = legId;
  editingFinancialFor = null;
  financialAddDraft = null;
  financialEditDraft = null;
  financialAddTouched.clear();
  financialEditTouched.clear();

  // THE FLAGS OF THE DAYS - a form that opens is a form that starts clean.
  dayFlagsOfTheForms.clear();

  actionMessage = null;

  paintTheLoadOnTheScreen();
}

/**
 * Closes the form of a new row of money - NOTHING is written.
 *
 * WHILE A WRITE IS ON ITS WAY THE FORM IS INERT
 *   The form that was sent stays open until the answer of the server is in
 *   it - and the answer of the server has to land in THAT form.
 */
function handleCancelFinancialAdd(): void {
  if (writing) return;

  addingFinancialFor = null;
  financialAddDraft = null;
  financialAddTouched.clear();

  // THE FLAGS OF THE DAYS - the form that is closed takes its days with it.
  dayFlagsOfTheForms.clear();

  actionMessage = null;

  paintTheLoadOnTheScreen();
}

/**
 * Opens the form of the edit of the money of a leg.
 *
 * THE EDIT THAT IS OPENED AGAIN (C1)
 *   The form of this leg is ALREADY open: the work of the reader may NOT be
 *   thrown away.  The form of the money is closed and opened again, the draft
 *   and the fields that the reader touched are cleared - and the screen keeps
 *   the text that was typed while the draft of it is gone.  The Save then
 *   sends nothing and the screen says that nothing was saved.
 *
 *   So the Edit of a leg whose form is open does NOTHING at all: no clear,
 *   no paint - and the draft of the reader stays where it is.
 *
 * WHILE A WRITE IS ON ITS WAY NOTHING OPENS
 *   A write that is on its way has to land in the form that was sent - and
 *   only ONE form of the money is open at a time, so a second form may only
 *   be opened DURING a write.  The opening is therefore inert while a write
 *   is on its way.
 *
 * @param legId the id of the leg
 */
function handleEditFinancialOpen(legId: string): void {
  if (writing) return;

  // THE EDIT OF THE SAME LEG AGAIN - the form of this leg is already open.
  if (editingFinancialFor === legId) return;

  editingFinancialFor = legId;
  addingFinancialFor = null;
  financialAddDraft = null;
  financialEditDraft = null;
  financialAddTouched.clear();
  financialEditTouched.clear();

  // THE FLAGS OF THE DAYS - a form that opens is a form that starts clean.
  dayFlagsOfTheForms.clear();

  actionMessage = null;

  paintTheLoadOnTheScreen();
}

/**
 * Closes the form of the edit of the money of a leg - NOTHING is written.
 *
 * WHILE A WRITE IS ON ITS WAY THE FORM IS INERT
 *   The form that was sent stays open until the answer of the server is in
 *   it - and the answer of the server has to land in THAT form.
 */
function handleCancelFinancialEdit(): void {
  if (writing) return;

  editingFinancialFor = null;
  financialEditDraft = null;
  financialEditTouched.clear();

  // THE FLAGS OF THE DAYS - the form that is closed takes its days with it.
  dayFlagsOfTheForms.clear();

  actionMessage = null;

  paintTheLoadOnTheScreen();
}

/**
 * The reader TYPED in a field of the form of the money.
 *
 * THE DRAFT FOLLOWS THE TYPING
 *   The values that were typed are the defaults of the form the next time it
 *   is painted, so that a paint of the same screen may never throw the work of
 *   the reader away (Dennis S9) - and so that a form that is built again
 *   after a refusal carries the values that were typed.
 *
 * THE DAY OF THE RATE THAT IS PARTIAL
 *   The control of the day is the control of the BROWSER: a text that is not a
 *   day is not taken by the control and its value becomes ''.  The flag of the
 *   bad input is set by the EVENT of the typing and by nothing else, and it
 *   stays in the draft of the form - so that a paint may never lose it.
 *   A day that is typed VALIDLY clears the flag.
 *
 * @param kind   "add" for a new row and "edit" for the row that is there
 * @param legId  the id of the leg
 * @param field  the name of the field that was typed in
 * @param values the values of the form - by the name of the field
 * @param dayBadInput whether the control of the day carries no day
 */
function handleFinancialTyped(
  kind: 'add' | 'edit',
  legId: string,
  field: string,
  values: FinancialFormValues,
  dayBadInput = false,
): void {
  const touched = kind === 'add' ? financialAddTouched : financialEditTouched;

  touched.add(field);

  // THE FLAG OF THE BAD INPUT OF THE DAY - it is set by the typing of the day
  // and it is cleared by a day that is a day.  The typing of ANOTHER field
  // never clears it: the day of the reader is still partial.
  const before = kind === 'add' ? financialAddDraft : financialEditDraft;

  const rateDateBadInput =
    field === 'rate_date' ? dayBadInput : (before?.rateDateBadInput ?? false);

  const fresh: FinancialDraft = {
    loadId: loadOfTheScreen?.id ?? '',
    legId,
    values,
    rateDateBadInput,
  };

  if (kind === 'add') {
    financialAddDraft = fresh;
    return;
  }

  financialEditDraft = fresh;
}

/**
 * Throws the drafts of the money of the legs away.
 *
 * A successful write of the money closes the form of the money - and it throws
 * the refused draft of the money away with it (Dennis 15h r5, M6).  A draft
 * that comes back shows the reader money that was never saved, and its
 * untouched save closes the form without saying a word.
 */
function clearFinancialDrafts(): void {
  financialAddDraft = null;
  financialEditDraft = null;
  financialAddTouched.clear();
  financialEditTouched.clear();
  dayFlagsOfTheForms.clear();
}

/**
 * The body of the UPDATE of the money of a leg - ONLY the fields that the
 * reader typed in.
 *
 * A field that the reader did not touch is not in the body, and a field that
 * was cleared on purpose goes out as a NULL.
 *
 * @param values  the values of the form
 * @param touched the fields that the reader typed in
 * @returns the body
 */
function touchedFinancialValues(
  values: FinancialValues,
  touched: ReadonlySet<string>,
): {
  customerRateShare?: string;
  customerCurrency?: string;
  transporterCost?: string;
  costCurrency?: string;
  usdZarRate?: string | null;
  rateDate?: string | null;
  rateSource?: string | null;
} {
  return {
    customerRateShare: touched.has('customer_rate_share') ? values.customerRateShare : undefined,
    customerCurrency: touched.has('customer_currency') ? values.customerCurrency : undefined,
    transporterCost: touched.has('transporter_cost') ? values.transporterCost : undefined,
    costCurrency: touched.has('cost_currency') ? values.costCurrency : undefined,
    usdZarRate: touched.has('usd_zar_rate') ? values.usdZarRate : undefined,
    rateDate: touched.has('rate_date') ? values.rateDate : undefined,
    rateSource: touched.has('rate_source') ? values.rateSource : undefined,
  };
}

/**
 * Adds the money of a leg.
 *
 * THE BODY CARRIES THE LEG AND THE BUSINESS
 *   The body carries the leg and the fields of the business - and nothing
 *   else: the caller and the lock belong to the server.  The amounts are the
 *   STRING that was typed: the browser never rounds an amount and the
 *   rounding is the work of the database.
 *
 * A MONEY THAT MAY NOT BE WRITTEN IS REFUSED IN FRONT OF THE READER
 *   A blank that is required and a text that is not a plain unsigned decimal
 *   are refused here and NOTHING goes out: the money of a leg is never lost in
 *   silence.
 *
 * @param legId  the id of the leg
 * @param values the values of the form
 * @param button the button that was clicked
 */
async function handleSaveFinancialAdd(
  legId: string,
  values: FinancialValues,
  button: HTMLButtonElement,
): Promise<void> {
  if (writing) return;

  // A form that was cancelled or closed saves NOTHING (PR22 MF-1)
  if (addingFinancialFor !== legId) {
    sayThatNothingWasSaved(button);

    return;
  }

  // THE LOCK OF THE WRITE - it belongs to the writer that took it, and only
  // that writer may give it back.
  const writeToken = acquireWriting();

  // THE SCREEN OF THIS WRITE - it is remembered BEFORE the write goes out,
  // because the write takes time and the reader may change in the meantime.
  const stamp = takeScreenStamp();
  button.disabled = true;
  actionMessage = null;

  try {
    // THE DAY OF THE RATE THAT IS PARTIAL (B1): the control of the browser
    // has the bad input and the day is not a day of the calendar.  The day is
    // refused HERE, in front of the reader, and NOTHING goes out - a write
    // that carries rate_date NULL clears the day of the row without the
    // reader ever asking for it.
    //
    //   THE FLAG OF THE DAY IS READ HERE - the control of the form is read
    //   before the paint of the refusal: a day that was typed in half has no
    //   value and the browser itself says that it is a bad input.  The flag
    //   that a paint has taken away is still here: it is the flag of the day
    //   that the reader typed in half and it survives every paint.
    const scopeOfTheMoney = `financial-add:${legId}`;
    const daysOfTheMoney = daysOfTheForm(scopeOfTheMoney);
    const formOfTheMoney = button.closest('form');

    if (formOfTheMoney !== null) {
      captureTheBadInputOfTheDaysOfAForm(formOfTheMoney, daysOfTheMoney, flagsOf(scopeOfTheMoney));
    }

    if (flagsOf(scopeOfTheMoney).has('rate_date')) {
      actionMessage = { scope: scopeOfTheMoney, text: RATE_DATE_REFUSAL };

      await render();

      return;
    }

    let payload;

    try {
      payload = financialInsertPayload({
        legId,
        customerRateShare: values.customerRateShare,
        customerCurrency: values.customerCurrency,
        transporterCost: values.transporterCost,
        costCurrency: values.costCurrency,
        usdZarRate: values.usdZarRate,
        rateDate: values.rateDate,
        rateSource: values.rateSource,
      });
    } catch (error) {
      actionMessage = { scope: `financial-add:${legId}`, text: wordsOf(error) };

      await render();

      return;
    }

    const result = await addFinancial(payload);

    if (session === null) return;

    // THE ANSWER THAT COMES LATE PAINTS NOTHING - the reader is on another
    // screen or in another session now, so the write that was sent is neither
    // cancelled nor retried and NOTHING of this screen is touched.
    if (screenMoved(stamp)) return;

    if (!result.ok) {
      actionMessage = { scope: `financial-add:${legId}`, text: result.message ?? NO_CHANGE };

      await render();

      return;
    }

    addingFinancialFor = null;
    clearFinancialDrafts();

    await render();
  } finally {
    releaseWriting(writeToken);
    button.disabled = false;
  }
}

/**
 * Saves the money of a leg - ONLY the fields that the reader typed in.
 *
 * A SAVE THAT CHANGED NOTHING IS NOT A WRITE
 *   An untouched form has NOTHING in its body - and a write with no fields in
 *   it is not a write at all: nothing goes out to the database, the form stays
 *   open and the reader is told exactly "No change was saved.".  The reader
 *   is never told that he saved something that was never sent.
 *
 * @param legId   the id of the leg
 * @param values  the values of the form
 * @param touched the fields that the reader typed in
 * @param button  the button that was clicked
 */
async function handleSaveFinancialEdit(
  legId: string,
  values: FinancialValues,
  touched: ReadonlySet<string>,
  button: HTMLButtonElement,
): Promise<void> {
  if (writing) return;

  // A form that was cancelled or closed saves NOTHING (PR22 MF-1)
  if (editingFinancialFor !== legId) {
    sayThatNothingWasSaved(button);

    return;
  }

  // THE LOCK OF THE WRITE - it belongs to the writer that took it, and only
  // that writer may give it back.
  const writeToken = acquireWriting();

  // THE SCREEN OF THIS WRITE - it is remembered BEFORE the write goes out,
  // because the write takes time and the reader may change in the meantime.
  const stamp = takeScreenStamp();
  button.disabled = true;
  actionMessage = null;

  try {
    // THE DAY OF THE RATE THAT IS PARTIAL (B1): the control of the browser
    // has the bad input and the day is not a day of the calendar.  The day is
    // refused HERE, in front of the reader, and NOTHING goes out - a write
    // that carries rate_date NULL clears the day of the row without the
    // reader ever asking for it.
    //
    //   THE FLAG OF THE DAY IS READ HERE - the control of the form is read
    //   before the paint of the refusal: a day that was typed in half has no
    //   value and the browser itself says that it is a bad input.  The flag
    //   that a paint has taken away is still here: it is the flag of the day
    //   that the reader typed in half and it survives every paint.
    const scopeOfTheMoney = `financial-edit:${legId}`;
    const daysOfTheMoney = daysOfTheForm(scopeOfTheMoney);
    const formOfTheMoney = button.closest('form');

    if (formOfTheMoney !== null) {
      captureTheBadInputOfTheDaysOfAForm(formOfTheMoney, daysOfTheMoney, flagsOf(scopeOfTheMoney));

      // A BLANK THAT ONLY A SCRIPT MADE - the day of the rate is a day that the
      // row of the money ALREADY holds: a blank over it may not be written
      // unless the reader asked for it with his own hands.
      refuseTheUntrustedBlanks(
        flagsOf(scopeOfTheMoney),
        daysOfTheMoney,
        theDaysOfTheControls(formOfTheMoney, daysOfTheMoney),
        {
          rate_date: screenOfTheLoad?.financials.get(legId)?.rate_date ?? null,
        },
      );
    }

    if (flagsOf(scopeOfTheMoney).has('rate_date')) {
      actionMessage = { scope: scopeOfTheMoney, text: RATE_DATE_REFUSAL };

      await render();

      return;
    }

    let payload;

    try {
      payload = financialUpdatePayload(touchedFinancialValues(values, touched));
    } catch (error) {
      actionMessage = { scope: `financial-edit:${legId}`, text: wordsOf(error) };

      await render();

      return;
    }

    // NO EMPTY BODY GOES OUT - a write with no fields in it is not a write.
    if (Object.keys(payload).length === 0) {
      actionMessage = { scope: `financial-edit:${legId}`, text: NO_CHANGE };

      await render();

      return;
    }

    const result = await updateFinancial(legId, payload);

    if (session === null) return;

    // THE ANSWER THAT COMES LATE PAINTS NOTHING - the reader is on another
    // screen or in another session now, so the write that was sent is neither
    // cancelled nor retried and NOTHING of this screen is touched.
    if (screenMoved(stamp)) return;

    if (!result.ok) {
      actionMessage = { scope: `financial-edit:${legId}`, text: result.message ?? NO_CHANGE };

      await render();

      return;
    }

    editingFinancialFor = null;
    clearFinancialDrafts();

    await render();
  } finally {
    releaseWriting(writeToken);
    button.disabled = false;
  }
}

/**
 * Locks the money of a leg - or unlocks it.
 *
 * THE BODY CARRIES THE MOMENT OF THE LOCK AND NOTHING ELSE
 *   The caller of the lock is the server that stamps it, and the server is
 *   the guard of the lock: the lock belongs to finance and to management.
 *
 * THE LOCK IS A WRITE OF ITS OWN AND IT CLOSES THE FORM
 *   A form that stays open after a lock shows the reader a field that carries
 *   the value that is STORED instead of the value that he typed - and his
 *   untouched save would then write an empty body over the row.  The reader
 *   may not be left looking at a field that was reset in silence: the form of
 *   the money is closed with the lock, exactly as it is closed with a
 *   successful save.
 *
 * @param legId  the id of the leg
 * @param locked whether the money is locked after this write
 * @param button the button that was clicked
 */
async function handleLockFinancial(
  legId: string,
  locked: boolean,
  button: HTMLButtonElement,
): Promise<void> {
  if (writing) return;

  // THE LOCK OF THE WRITE - it belongs to the writer that took it, and only
  // that writer may give it back.
  const writeToken = acquireWriting();

  // THE SCREEN OF THIS WRITE - it is remembered BEFORE the write goes out,
  // because the write takes time and the reader may change in the meantime.
  const stamp = takeScreenStamp();
  button.disabled = true;
  actionMessage = null;

  try {
    const payload = locked
      ? financialLockPayload(new Date().toISOString())
      : financialUnlockPayload();

    const result = await updateFinancial(legId, payload);

    if (session === null) return;

    // THE ANSWER THAT COMES LATE PAINTS NOTHING - the reader is on another
    // screen or in another session now, so the write that was sent is neither
    // cancelled nor retried and NOTHING of this screen is touched.
    if (screenMoved(stamp)) return;

    if (!result.ok) {
      actionMessage = { scope: `financial:${legId}`, text: result.message ?? NO_CHANGE };

      await render();

      return;
    }

    // THE FORM OF THE MONEY IS CLOSED - and the drafts go with it.
    addingFinancialFor = null;
    editingFinancialFor = null;
    clearFinancialDrafts();

    await render();
  } finally {
    releaseWriting(writeToken);
    button.disabled = false;
  }
}

/**
 * Reads the trucks and the drivers of a transporter.
 *
 * A list that could not be read is an ERROR and never an empty list: the
 * refusal is shown and the empty list is NOT shown in its place.
 *
 * @param transporterId the id of the transporter
 * @returns the lists - and the refusal, when there was one
 */
async function handlePickLists(transporterId: string): Promise<PickLists> {
  try {
    const [vehicles, drivers] = await Promise.all([
      fetchVehicles(transporterId),
      fetchDrivers(transporterId),
    ]);

    return { vehicles, drivers, error: null };
  } catch (error) {
    if (session !== null) {
      actionMessage = { scope: 'leg-add', text: wordsOf(error) };

      await render();
    }

    return { vehicles: [], drivers: [], error: wordsOf(error) };
  }
}

// ---------------------------------------------------------------------------
// THE GRANTS AND THE CLOSED ROWS - UI-3
// ---------------------------------------------------------------------------

/** The words of a reason that the rule of the server refuses. */
const REASON_REFUSAL = 'The reason needs ten visible characters and a letter or a digit.';

/**
 * The words of a grant that names no truck.
 *
 * THE GRANT IS EXPLICIT
 *   The truck, the value and the day of the grant are the three things that
 *   management approves: a grant that names none of them is a blanket and a
 *   blanket adds nothing.
 */
const GRANT_TRUCK_REFUSAL = 'The truck of the grant is required - choose the truck that is granted.';

/** The words of a grant that names no value. */
const GRANT_VALUE_REQUIRED = 'The value of the grant is required - type the value that is granted.';

/**
 * The words of a grant whose value is not a decimal of a database.
 *
 * THE EXPONENT AND THE THOUSANDS ARE NOT DECIMALS
 *   '1e3' is 1000 for JavaScript and '12,5' is twelve and a half for the
 *   reader of the screen - and neither of them is the text that was typed.
 */
const GRANT_VALUE_REFUSAL = 'The value of the grant: digits and one point only, e.g. 750000.00';

/** The words of a grant that names no day. */
const GRANT_DAY_REFUSAL = 'The delivery date of the grant is required - choose the day that is granted.';

/**
 * Reads the trucks of the transporters of the legs.
 *
 * THE TRUCK OF A GRANT AND OF A CLOSED LEG
 *   The truck is the truck of the transporter of the leg: the list is read
 *   before the form is painted, so that the reader may choose the truck that
 *   is meant without waiting for the screen.
 *
 * THE CACHE IS NOT TOUCHED HERE
 *   The read belongs to the form that asked for it and to nothing else: the
 *   trucks are returned to the caller and the caller puts them into the cache
 *   of the form ONLY when the reader of the form is still the reader of the
 *   page.  A read that comes late may never replace the trucks of a form that
 *   is fresh.
 *
 * @param legs the legs
 * @returns the trucks of the transporters of the legs
 */
async function readVehiclesOfTheLegs(legs: LegRow[]): Promise<Map<string, VehicleRow[]>> {
  const transporters = new Set<string>();

  for (const leg of legs) {
    if (typeof leg.transporter_id === 'string' && leg.transporter_id !== '') {
      transporters.add(leg.transporter_id);
    }
  }

  const trucks = new Map<string, VehicleRow[]>();

  for (const transporterId of transporters) {
    const vehicles = await fetchVehicles(transporterId);

    trucks.set(transporterId, vehicles);
  }

  return trucks;
}

/**
 * Whether the form of a grant still belongs to the page that opened it.
 *
 * THE ANSWER THAT COMES LATE PAINTS NOTHING
 *   The trucks of the legs are read before the form is painted, and the read
 *   takes time: the reader may leave the load - or sign out - in the
 *   meantime.  The answer that comes late belongs to the load and to the
 *   session that asked for it, and to NOTHING else: the form of a grant may
 *   never walk to another load.
 *
 * THE PAGE AND THE SESSION ARE TWO THINGS
 *   The reader that walks away and comes back to the VERY SAME load is on the
 *   SAME load with ANOTHER page: the answer that comes late belongs to the
 *   page that asked for it and to NOTHING else.
 *
 * THE CASE OF THE LETTERS
 *   The column uuid of Postgres does not care about the case of its letters and
 *   the route keeps the letters of the link as they are: the id of the route
 *   and the id of the load of the server are ONE id, whatever the case of the
 *   link.
 *
 * @param loadId the id of the load that opened the grant
 * @param stamp  the screen that the grant was asked for
 * @returns true when the reader is still on that load and in that session
 */
function grantBelongsToThePage(loadId: string, stamp: ScreenStamp): boolean {
  // THE SESSION AND THE PAGE - the reader of the grant is another one now, or
  // the reader walked away and came back to the VERY SAME load.
  if (screenMoved(stamp)) return false;

  // THE LOAD - the page of the grant is another one now.
  const route = routeFromPath(window.location.pathname);

  if (route.name !== 'load') return false;

  // THE CASE OF THE LETTERS - the uuid of Postgres does not care about the
  // case of its letters: the id of the route and the id of the load are ONE id.
  return route.id.toLowerCase() === loadId.toLowerCase();
}

/**
 * Opens the form of a grant.
 *
 * THE TRUCKS ARE READ FIRST
 *   The truck of the grant is the truck of the transporter of the leg: the
 *   list is read before the form is painted.
 *
 * THE ANSWER THAT COMES LATE PAINTS NOTHING
 *   The read of the trucks takes time and the reader may leave the load in the
 *   meantime: the form of the grant belongs to the load and to the session
 *   that asked for it, and a late answer paints NOTHING on another load.
 *
 * WHILE A WRITE IS ON ITS WAY THE FORM IS INERT
 *   A write that is on its way has to land in the form that was sent: the form
 *   of the grant may not open while another write waits for the server.
 */
async function handleGrantOpen(): Promise<void> {
  if (writing) return;

  // THE REFUSAL OF THE LOCKED EDIT IS HELD - the grant is opened against the
  // refusal of the GIT, and the grant carries it while it is open: the refusal
  // comes back to the edit when the grant is cancelled or saved.
  //
  //   The refusal of a closed LEG is held as well - it is the refusal of that
  //   leg and not the refusal of another row.
  if (actionMessage !== null && isLockedEditScope(actionMessage.scope)) {
    heldRefusal = actionMessage;
  }

  actionMessage = null;

  // THE LOAD AND THE SESSION OF THIS GRANT - they are remembered BEFORE the
  // read of the trucks, because the read takes time and the page may be
  // another one when the answer comes.
  const loadId = loadOfTheScreen?.id ?? '';
  const stamp = takeScreenStamp();

  // THE GENERATION OF THIS OPEN - it is remembered BEFORE the read of the
  // trucks, because the read takes time and the form may be closed while the
  // read is on its way.
  const generation = grantOpenGeneration;

  try {
    const read = await readVehiclesOfTheLegs(legsOfTheScreen);

    if (session === null) return;

    // A STALE OPEN - the form was closed while the read was on its way (PR22 15e)
    if (generation !== grantOpenGeneration) return;

    // THE READER IS GONE - the page and the session of the grant are not the
    // ones of the reader any more: NOTHING is painted.
    if (!grantBelongsToThePage(loadId, stamp)) return;

    // THE TRUCKS OF THE FORM - the read is put into the cache ONLY now that
    // the reader of the form is still the reader of this page: a read that
    // comes late may never take the trucks of a form that is fresh.
    for (const [transporterId, vehicles] of read) vehiclesOfTheForm.set(transporterId, vehicles);

    granting = true;

    await render();
  } catch (error) {
    if (session === null) return;

    // A STALE OPEN THAT FAILS PAINTS NOTHING - the form was closed while the
    // read was on its way, so the refusal belongs to a form that is not here.
    if (generation !== grantOpenGeneration) return;

    // THE REFUSAL THAT COMES LATE PAINTS NOTHING - a refusal of the reader
    // that is gone is not the refusal of the reader that is here.
    if (!grantBelongsToThePage(loadId, stamp)) return;

    actionMessage = { scope: 'git-override', text: wordsOf(error) };

    await render();
  }
}

/**
 * Throws the form of a grant away - NOTHING is written.
 *
 * WHILE A WRITE IS ON ITS WAY THE FORM IS INERT
 *   The form that was sent stays open until the answer of the server is in it
 *   - and the answer of the server has to land in THAT form.
 */
function handleCancelGrant(): void {
  if (writing) return;

  // A CLOSE KILLS THE OPEN THAT IS ON ITS WAY (PR22 15e)
  grantOpenGeneration += 1;
  granting = false;
  overrideDraft = null;

  // THE REFUSAL THAT WAS HELD COMES BACK - it belongs to the edit of the
  // closed row and not to the grant - and it comes back ONLY while the form
  // that brought it is still open: a refusal with no form behind it would
  // paint a way to the grant that opens nothing.
  actionMessage = theOriginOfTheHeldRefusalIsOpen() ? heldRefusal : null;
  heldRefusal = null;

  void render();
}

/**
 * Saves a grant of the GIT.
 *
 * THE BODY CARRIES THE FIVE FIELDS OF THE CLIENT
 *   The leg, the reason, the truck, the value and the day.  The id, the
 *   maker, the moment, the snapshot of the policy and the fields of the
 *   voiding belong to the server.
 *
 * THE MONEY IS TEXT
 *   The value of the grant goes out as the STRING that was typed.
 *
 * THERE IS NO RETRY
 *   The grant does NOT deliver the load and does NOT edit anything: the
 *   action that was refused is the work of the reader, who reviews the grant
 *   and clicks again.
 *
 * @param values the values of the form
 * @param button the button that was clicked
 */
async function handleSaveOverride(values: OverrideValues, button: HTMLButtonElement): Promise<void> {
  if (writing) return;

  // A form that was cancelled or closed saves NOTHING (PR22 MF-1)
  if (!granting) {
    sayThatNothingWasSaved(button);

    return;
  }

  const writeToken = acquireWriting();
  button.disabled = true;
  actionMessage = null;

  // THE SCREEN OF THIS SAVE - it is remembered BEFORE the write, because the
  // write takes time and the reader may leave the page in the meantime.
  const stamp = takeScreenStamp();

  try {
    // THE DRAFT OF THE FORM - it is kept until the grant is saved or the
    // reader cancels the form, so that a refusal may never throw the work of
    // the reader away.
    overrideDraft = { loadId: loadOfTheScreen?.id ?? '', values };

    // THE LEG OF THE GRANT - management chooses it and a grant without a leg
    // is no grant at all.
    if (values.legId === '') {
      actionMessage = { scope: 'git-override', text: 'Choose the leg that the grant is for.' };

      await render();

      return;
    }

    // THE TRUCK OF THE GRANT - the grant approves a truck and a grant that
    // names none approves no truck at all: NOTHING is written.
    if (values.grantedVehicleId === '') {
      actionMessage = { scope: 'git-override', text: GRANT_TRUCK_REFUSAL };

      await render();

      return;
    }

    // THE VALUE OF THE GRANT - the grant approves a value and a grant that
    // names none approves no value at all: NOTHING is written.
    if (values.grantedValueZar.trim() === '') {
      actionMessage = { scope: 'git-override', text: GRANT_VALUE_REQUIRED };

      await render();

      return;
    }

    // THE VALUE IS A DECIMAL OF A DATABASE
    //   The exponent ('1e3') and the thousands ('12,5') are not decimals and
    //   they are refused here, in front of the reader: NOTHING is written.
    //   The value that is a plain decimal goes out as the STRING that was
    //   typed - the rounding of the money is the work of the database.
    if (!isPlainUnsignedDecimal(values.grantedValueZar)) {
      actionMessage = { scope: 'git-override', text: GRANT_VALUE_REFUSAL };

      await render();

      return;
    }

    // THE DAY OF THE GRANT - the grant approves a day and a grant that names
    // none approves no day at all: NOTHING is written.
    if (values.grantedDeliveryDate.trim() === '') {
      actionMessage = { scope: 'git-override', text: GRANT_DAY_REFUSAL };

      await render();

      return;
    }

    // THE REASON - the rule of the server, refused here in front of the
    // reader: NOTHING is written.
    if (!isValidReason(values.reason)) {
      actionMessage = { scope: 'git-override', text: REASON_REFUSAL };

      await render();

      return;
    }

    const payload = overrideInsertPayload({
      legId: values.legId,
      reason: values.reason,
      grantedVehicleId: values.grantedVehicleId === '' ? null : values.grantedVehicleId,
      grantedValueZar: values.grantedValueZar === '' ? null : values.grantedValueZar,
      grantedDeliveryDate: values.grantedDeliveryDate === '' ? null : values.grantedDeliveryDate,
    });

    const result = await createOverride(payload);

    if (session === null) return;

    // THE ANSWER THAT COMES LATE PAINTS NOTHING - the reader is on another
    // page or in another session.  The write that was sent is neither cancelled
    // nor retried, and the page that is on the screen is read again.
    if (screenMoved(stamp)) {
      void render();

      return;
    }

    if (!result.ok) {
      // The refusal of the server, unchanged, and every input of the form.
      actionMessage = { scope: 'git-override', text: result.message ?? NO_CHANGE };

      await render();

      return;
    }

    // THE GRANT WAS SAVED - the draft is thrown away with it and the grant
    // that the SERVER stamped is read again.
    //
    //   A CLOSE KILLS THE OPEN THAT IS ON ITS WAY (PR22 15e)
    grantOpenGeneration += 1;
    granting = false;
    overrideDraft = null;

    // THE REFUSAL THAT WAS HELD COMES BACK - it belongs to the edit of the
    // closed row and not to the grant - and it comes back ONLY while the form
    // that brought it is still open.
    actionMessage = theOriginOfTheHeldRefusalIsOpen() ? heldRefusal : null;
    heldRefusal = null;

    await render();
  } finally {
    releaseWriting(writeToken);
    button.disabled = false;
  }
}

/**
 * The typing of the reader in the form of a grant.
 *
 * THE DRAFT FOLLOWS THE TYPING
 *   The values that were typed are the defaults of the form the next time it
 *   is painted, so that a paint of the same screen may never throw the work of
 *   the reader away - and the leg that is chosen fills the truck, the value and
 *   the day of the draft too.
 *
 * @param values the values of the form
 */
function handleOverrideTyped(values: OverrideValues): void {
  // THE COMMIT OF THE BROWSER - the page was replaced and the browser wrote a
  // whole day back into the control that went away.  That is NOT the typing of
  // the reader and it may never throw the work of the reader away.
  if (painting) return;

  overrideDraft = { loadId: loadOfTheScreen?.id ?? '', values };
}

/**
 * Opens the form of the edit of a closed load.
 *
 * THE DRAFT IS BORN WITH THE FORM
 *   The fields that the reader TYPED in are kept in the draft, and the draft
 *   is the same set of fields at every paint of the form.
 *
 * A SECOND CLICK KEEPS THE WORK OF THE READER
 *   The form of the load is already open and the work of the reader is his:
 *   the draft and the fields that were touched stay as they are.
 *
 * WHILE A WRITE IS ON ITS WAY THE FORM IS INERT
 *   A write that is on its way has to land in the form that was sent.
 */
function handleEditClosedLoad(): void {
  if (writing) return;

  // THE FORM IS ALREADY OPEN - the work of the reader is his and it stays:
  // the draft and the fields that were touched are NOT thrown away.
  if (editingClosedLoad) return;

  actionMessage = null;

  const load = loadOfTheScreen;

  lockedLoadDraft = {
    loadId: load?.id ?? '',
    values: null,
    touched: new Set<string>(),
    badInput: new Set<string>(),
  };

  editingClosedLoad = true;

  // THE FLAGS OF THE DAYS - a form that opens is a form that starts clean.
  dayFlagsOfTheForms.clear();

  void render();
}

/**
 * Throws the form of the edit of a closed load away - NOTHING is written.
 *
 * WHILE A WRITE IS ON ITS WAY THE FORM IS INERT
 *   The form that was sent stays open until the answer of the server is in it
 *   - and the answer of the server has to land in THAT form.
 */
function handleCancelClosedLoad(): void {
  if (writing) return;

  editingClosedLoad = false;
  lockedLoadDraft = null;

  // THE FLAGS OF THE DAYS - the form that is closed takes its days with it.
  dayFlagsOfTheForms.clear();

  actionMessage = null;

  // THE REFUSAL THAT WAS HELD GOES WITH THE EDIT - the refusal belonged to
  // this edit and it may not outlive it.
  heldRefusal = null;

  void render();
}

/**
 * The typing of the reader in the form of the edit of a closed load.
 *
 * THE DRAFT FOLLOWS THE TYPING
 *   The values that were typed are the defaults of the form the next time it
 *   is painted, and the fields that were typed in are the fields that go out
 *   with the write.
 *
 * THE FLAG OF THE BAD INPUT OF A MOMENT
 *   The control of a moment is a control of the browser: a text that is not a
 *   moment is the "bad input" of the control and its value becomes ''.  The
 *   flag is set by the typing of the moment and it is cleared by a moment that
 *   is a moment - the typing of ANOTHER field never clears it: the moment of
 *   the reader is still partial.
 *
 * @param field         the field that the reader typed in
 * @param values        the values of the form
 * @param momentBadInput whether the control of the moment carries no moment
 */
function handleLockedLoadTyped(
  field: string,
  values: LockedLoadValues,
  momentBadInput = false,
): void {
  if (!lockedLoadDraft) return;

  // THE COMMIT OF THE BROWSER - the page was replaced and the browser wrote a
  // whole moment back into the control that went away.  That is NOT the typing
  // of the reader and it may never throw the work of the reader away.
  if (painting) return;

  lockedLoadDraft.values = values;

  if (LOCKED_LOAD_FIELDS.includes(field)) lockedLoadDraft.touched.add(field);

  if (LOCKED_LOAD_MOMENTS.includes(field)) {
    if (momentBadInput) lockedLoadDraft.badInput.add(field);
    else lockedLoadDraft.badInput.delete(field);
  }
}

/**
 * Saves the edit of a closed load - the fields that the reader touched and a
 * fresh reason.
 *
 * ONLY THE TOUCHED FIELDS GO OUT
 *   A field that the reader did not touch is NOT in the body: the edit of
 *   another field may never revert what another session saved in the meantime.
 *
 * NO CHANGE - NO WRITE
 *   When no field of the business was touched, NOTHING is written and the
 *   screen says exactly "No change was saved.".
 *
 * @param values  the values of the form
 * @param touched the fields that the reader typed in
 * @param button  the button that was clicked
 */
async function handleSaveClosedLoad(
  values: LockedLoadValues,
  touched: ReadonlySet<string>,
  button: HTMLButtonElement,
): Promise<void> {
  if (writing) return;

  // A form that was cancelled or closed saves NOTHING (PR22 MF-1)
  if (!editingClosedLoad) {
    sayThatNothingWasSaved(button);

    return;
  }

  const writeToken = acquireWriting();
  button.disabled = true;
  actionMessage = null;

  // THE SCREEN OF THIS SAVE - it is remembered BEFORE the write, because the
  // write takes time and the reader may leave the page in the meantime.
  const stamp = takeScreenStamp();

  try {
    const load = loadOfTheScreen;

    if (!load) {
      actionMessage = { scope: 'load-locked-edit', text: NO_CHANGE };

      await render();

      return;
    }

    // THE DRAFT OF THE FORM - it is kept until the edit is saved or the
    // reader cancels it.  The flag of the moments that are not moments comes
    // with it: a painted control has no bad input any more.
    lockedLoadDraft = {
      loadId: load.id,
      values,
      touched: new Set(touched),
      badInput: new Set(lockedLoadDraft?.badInput ?? []),
    };

    // NO CHANGE - NO WRITE
    //   The check comes BEFORE the reason: a save that changed nothing has no
    //   reason to give, and the screen says exactly "No change was saved.".
    if (touched.size === 0) {
      actionMessage = { scope: 'load-locked-edit', text: NO_CHANGE };

      await render();

      return;
    }

    // THE MOMENT THAT IS NOT A MOMENT
    //   The control of the browser says that the moment that was typed is not a
    //   moment: its value is '' and a '' that the reader did not clear on
    //   purpose is a NULL that was never asked for.  NOTHING is written and the
    //   reader is told why.
    //
    //   THE READER IS TOLD AT ONCE - nothing was written, so the page that is on
    //   the screen knows its own data already: the reader reads the refusal
    //   without waiting for a read of the server.
    //
    //   THE FLAG OF THE MOMENT IS READ HERE - the control of the form is read
    //   before the paint of the refusal: a moment that was typed in half has no
    //   value and the browser itself says that it is a bad input.  The flag
    //   that a paint has taken away is still here: it is the flag of the
    //   moment that the reader typed in half and it survives every paint.
    const scopeOfTheClosedLoad = 'load-locked-edit';
    const daysOfTheClosedLoad = daysOfTheForm(scopeOfTheClosedLoad);
    const formOfTheClosedLoad = button.closest('form');

    if (formOfTheClosedLoad !== null) {
      captureTheBadInputOfTheDaysOfAForm(
        formOfTheClosedLoad,
        daysOfTheClosedLoad,
        flagsOf(scopeOfTheClosedLoad),
      );

      // A BLANK THAT ONLY A SCRIPT MADE - the two moments of the loadcon are
      // moments that the load ALREADY holds: a blank over them may not be
      // written unless the reader asked for it with his own hands.
      refuseTheUntrustedBlanks(
        flagsOf(scopeOfTheClosedLoad),
        daysOfTheClosedLoad,
        theDaysOfTheControls(formOfTheClosedLoad, daysOfTheClosedLoad),
        {
          loadcon_sent_to_transporter_at: load.loadcon_sent_to_transporter_at ?? null,
          loadcon_sent_to_customer_at: load.loadcon_sent_to_customer_at ?? null,
        },
      );
    }

    if (
      daysOfTheClosedLoad.some(
        (field) => touched.has(field) && flagsOf(scopeOfTheClosedLoad).has(field),
      )
    ) {
      actionMessage = { scope: scopeOfTheClosedLoad, text: DATE_REFUSAL };

      paintTheLoadOnTheScreen();

      return;
    }

    // THE REASON - the rule of the server, refused here in front of the
    // reader: NOTHING is written.
    if (!isValidReason(values.editReason)) {
      actionMessage = { scope: 'load-locked-edit', text: REASON_REFUSAL };

      await render();

      return;
    }

    // THE VALUE OF THE LOAD - the three answers of the rule of src/decimal.ts:
    // a blank goes as NULL, a plain decimal goes as the STRING that was typed
    // and a text that is NOT a plain decimal is refused here, before anything
    // is written.
    let loadValue: string | undefined;

    if (touched.has('load_value_zar')) {
      const parsedValue = parseLoadValue(values.loadValue);

      if (parsedValue.kind === 'invalid') {
        actionMessage = { scope: 'load-locked-edit', text: LOAD_VALUE_REFUSAL };

        await render();

        return;
      }

      loadValue = values.loadValue;
    }

    const payload = lockedLoadEditPayload({
      editReason: values.editReason,
      customerReference: touched.has('customer_reference') ? values.customerReference : undefined,
      customerRequestDetails: touched.has('customer_request_details')
        ? values.customerRequestDetails
        : undefined,
      commercialRequirements: touched.has('commercial_requirements')
        ? values.commercialRequirements
        : undefined,
      depot: touched.has('depot') ? values.depot : undefined,
      controller: touched.has('controller') ? values.controller : undefined,
      loadconSentToTransporterAt: touched.has('loadcon_sent_to_transporter_at')
        ? values.loadconSentToTransporterAt
        : undefined,
      loadconSentToCustomerAt: touched.has('loadcon_sent_to_customer_at')
        ? values.loadconSentToCustomerAt
        : undefined,
      loadValue,
    });

    // NO CHANGE - NO WRITE
    if (payload === null) {
      actionMessage = { scope: 'load-locked-edit', text: NO_CHANGE };

      await render();

      return;
    }

    const result = await updateClosedLoad(load.id, payload);

    if (session === null) return;

    // THE ANSWER THAT COMES LATE PAINTS NOTHING - the reader is on another
    // page or in another session.  The write that was sent is neither cancelled
    // nor retried, and the page that is on the screen is read again.
    if (screenMoved(stamp)) {
      void render();

      return;
    }

    if (!result.ok) {
      // The refusal of the server, unchanged, and the form keeps every value
      // that was typed.
      actionMessage = { scope: 'load-locked-edit', text: result.message ?? NO_CHANGE };

      await render();

      return;
    }

    // THE EDIT WAS SAVED - the form closes and the draft is thrown away with
    // it: the reason of the next edit starts empty, because the server stores
    // the reason of the last edit as NULL.
    editingClosedLoad = false;
    lockedLoadDraft = null;

    // THE FLAGS OF THE DAYS - the edit that is saved takes its days with it.
    dayFlagsOfTheForms.clear();

    // THE REFUSAL THAT WAS HELD GOES WITH THE EDIT - the edit that brought it
    // is saved and it is not there any more.
    heldRefusal = null;

    await render();
  } finally {
    releaseWriting(writeToken);
    button.disabled = false;
  }
}

/**
 * Opens the form of the edit of a closed leg.
 *
 * A SECOND CLICK KEEPS THE WORK OF THE READER
 *   The form of the leg is already open and the work of the reader is his:
 *   the draft and the fields that were touched stay as they are.
 *
 * THE ANSWER THAT COMES LATE PAINTS NOTHING
 *   The trucks of the leg are read before the form is painted, and the read
 *   takes time: the reader may leave the load in the meantime.  The answer that
 *   comes late belongs to the page that asked for it and to NOTHING else.
 *
 * WHILE A WRITE IS ON ITS WAY THE FORM IS INERT
 *   A write that is on its way has to land in the form that was sent.
 *
 * @param legId the id of the leg
 */
async function handleEditClosedLeg(legId: string): Promise<void> {
  if (writing) return;

  // THE FORM IS ALREADY OPEN - the work of the reader is his and it stays:
  // the draft and the fields that were touched are NOT thrown away.
  if (editingClosedLeg === legId) return;

  actionMessage = null;

  // THE SCREEN OF THIS FORM - it is remembered BEFORE the read of the trucks,
  // because the read takes time and the page may be another one when the
  // answer comes.
  const stamp = takeScreenStamp();

  // THE GENERATION OF THIS OPEN - it is remembered BEFORE the read of the
  // trucks, because the read takes time and the form may be closed while the
  // read is on its way.
  const generation = closedLegOpenGeneration;

  try {
    const leg = legsOfTheScreen.find((candidate) => candidate.id === legId);

    const read = leg ? await readVehiclesOfTheLegs([leg]) : new Map<string, VehicleRow[]>();

    if (session === null) return;

    // A STALE OPEN - the form was closed while the read was on its way (PR22 15e)
    if (generation !== closedLegOpenGeneration) return;

    // THE READER IS GONE - the page and the session are not the ones of the
    // reader any more: NOTHING is painted.
    if (screenMoved(stamp)) return;

    // THE TRUCKS OF THE FORM - the read is put into the cache ONLY now that
    // the reader of the form is still the reader of this page: a read that
    // comes late may never take the trucks of a form that is fresh.
    for (const [transporterId, vehicles] of read) vehiclesOfTheForm.set(transporterId, vehicles);

    lockedLegDraft = {
      loadId: loadOfTheScreen?.id ?? '',
      legId,
      values: null,
      touched: new Set<string>(),
      badInput: new Set<string>(),
    };

    editingClosedLeg = legId;

    // THE FLAGS OF THE DAYS - a form that opens is a form that starts clean.
    dayFlagsOfTheForms.clear();

    // THE REFUSAL THAT WAS HELD BELONGS TO THE EDIT THAT BROUGHT IT - the
    // refusal of the closed leg A is not the refusal of the closed leg B: the
    // grant that is still open may not show the refusal of an edit that is
    // not behind it any more.
    if (heldRefusal !== null && !theOriginOfTheHeldRefusalIsOpen()) heldRefusal = null;

    await render();
  } catch (error) {
    if (session === null) return;

    // A STALE OPEN THAT FAILS PAINTS NOTHING - the form was closed while the
    // read was on its way, so the refusal belongs to a form that is not here.
    if (generation !== closedLegOpenGeneration) return;

    // THE REFUSAL THAT COMES LATE PAINTS NOTHING - a refusal of the reader
    // that is gone is not the refusal of the reader that is here.
    if (screenMoved(stamp)) return;

    actionMessage = { scope: `leg-locked-edit:${legId}`, text: wordsOf(error) };

    await render();
  }
}

/**
 * Throws the form of the edit of a closed leg away - NOTHING is written.
 *
 * WHILE A WRITE IS ON ITS WAY THE FORM IS INERT
 *   The form that was sent stays open until the answer of the server is in it
 *   - and the answer of the server has to land in THAT form.
 */
function handleCancelClosedLeg(): void {
  if (writing) return;

  // A CLOSE KILLS THE OPEN THAT IS ON ITS WAY (PR22 15e)
  closedLegOpenGeneration += 1;
  editingClosedLeg = null;
  lockedLegDraft = null;

  // THE FLAGS OF THE DAYS - the form that is closed takes its days with it.
  dayFlagsOfTheForms.clear();

  actionMessage = null;

  // THE REFUSAL THAT WAS HELD GOES WITH THE EDIT - the refusal belonged to
  // this edit and it may not outlive it.
  heldRefusal = null;

  void render();
}

/**
 * The typing of the reader in the form of the edit of a closed leg.
 *
 * THE FLAG OF THE BAD INPUT OF A DAY
 *   The control of a day is a control of the browser: a text that is not a
 *   day is the "bad input" of the control and its value becomes ''.  The flag
 *   is set by the typing of the day and it is cleared by a day that IS a day -
 *   the typing of ANOTHER field never clears it: the day of the reader is
 *   still partial.
 *
 * @param legId          the id of the leg
 * @param field          the field that the reader typed in
 * @param values         the values of the form
 * @param momentBadInput whether the control of the day carries no day
 */
function handleLockedLegTyped(
  legId: string,
  field: string,
  values: LockedLegValues,
  momentBadInput = false,
): void {
  if (!lockedLegDraft || lockedLegDraft.legId !== legId) return;

  // THE COMMIT OF THE BROWSER - the page was replaced and the browser wrote a
  // whole day back into the control that went away.  That is NOT the typing of
  // the reader and it may never throw the work of the reader away.
  if (painting) return;

  lockedLegDraft.values = values;

  if (LOCKED_LEG_FIELDS.includes(field)) lockedLegDraft.touched.add(field);

  if (LOCKED_LEG_MOMENTS.includes(field)) {
    if (momentBadInput) lockedLegDraft.badInput.add(field);
    else lockedLegDraft.badInput.delete(field);
  }
}

/**
 * Saves the edit of a closed leg - the fields that the reader touched and a
 * fresh reason.
 *
 * @param legId  the id of the leg
 * @param values the values of the form
 * @param touched the fields that the reader typed in
 * @param button the button that was clicked
 */
async function handleSaveClosedLeg(
  legId: string,
  values: LockedLegValues,
  touched: ReadonlySet<string>,
  button: HTMLButtonElement,
): Promise<void> {
  if (writing) return;

  // A form that was cancelled or closed saves NOTHING (PR22 MF-1)
  if (editingClosedLeg !== legId) {
    sayThatNothingWasSaved(button);

    return;
  }

  const writeToken = acquireWriting();
  button.disabled = true;
  actionMessage = null;

  // THE SCREEN OF THIS SAVE - it is remembered BEFORE the write, because the
  // write takes time and the reader may leave the page in the meantime.
  const stamp = takeScreenStamp();

  const scope = `leg-locked-edit:${legId}`;

  try {
    // THE DRAFT OF THE FORM - it is kept until the edit is saved or the
    // reader cancels it.  The flag of the days that are not days comes with
    // it: a painted control has no bad input any more.
    lockedLegDraft = {
      loadId: loadOfTheScreen?.id ?? '',
      legId,
      values,
      touched: new Set(touched),
      badInput: new Set(lockedLegDraft?.badInput ?? []),
    };

    // NO CHANGE - NO WRITE
    //   The check comes BEFORE the reason: a save that changed nothing has no
    //   reason to give, and the screen says exactly "No change was saved.".
    if (touched.size === 0) {
      actionMessage = { scope, text: NO_CHANGE };

      await render();

      return;
    }

    // THE DAY THAT IS NOT A DAY
    //   The control of the browser says that the day that was typed is not a
    //   day: its value is '' and a '' that the reader did not clear on
    //   purpose is a NULL that was never asked for.  NOTHING is written and the
    //   reader is told why.
    //
    //   THE READER IS TOLD AT ONCE - nothing was written, so the page that is on
    //   the screen knows its own data already: the reader reads the refusal
    //   without waiting for a read of the server.
    //
    //   THE FLAG OF THE DAY IS READ HERE - the control of the form is read
    //   before the paint of the refusal: a day that was typed in half has no
    //   value and the browser itself says that it is a bad input.  The flag
    //   that a paint has taken away is still here: it is the flag of the day
    //   that the reader typed in half and it survives every paint.
    const scopeOfTheClosedLeg = scope;
    const daysOfTheClosedLeg = daysOfTheForm(scopeOfTheClosedLeg);
    const formOfTheClosedLeg = button.closest('form');

    if (formOfTheClosedLeg !== null) {
      captureTheBadInputOfTheDaysOfAForm(
        formOfTheClosedLeg,
        daysOfTheClosedLeg,
        flagsOf(scopeOfTheClosedLeg),
      );

      // A BLANK THAT ONLY A SCRIPT MADE - the day of the delivery is a day that
      // the leg ALREADY holds: a blank over it may not be written unless the
      // reader asked for it with his own hands.
      const legOfTheEdit = legsOfTheScreen.find((candidate) => candidate.id === legId);

      refuseTheUntrustedBlanks(
        flagsOf(scopeOfTheClosedLeg),
        daysOfTheClosedLeg,
        theDaysOfTheControls(formOfTheClosedLeg, daysOfTheClosedLeg),
        {
          delivery_date: legOfTheEdit?.delivery_date ?? null,
        },
      );
    }

    if (
      daysOfTheClosedLeg.some(
        (field) => touched.has(field) && flagsOf(scopeOfTheClosedLeg).has(field),
      )
    ) {
      actionMessage = { scope, text: DAY_REFUSAL };

      paintTheLoadOnTheScreen();

      return;
    }

    // THE REASON - the rule of the server, refused here in front of the
    // reader: NOTHING is written.
    if (!isValidReason(values.editReason)) {
      actionMessage = { scope, text: REASON_REFUSAL };

      await render();

      return;
    }

    const payload = lockedLegEditPayload({
      editReason: values.editReason,
      loadingAddress: touched.has('loading_address') ? values.loadingAddress : undefined,
      offloadingAddress: touched.has('offloading_address') ? values.offloadingAddress : undefined,
      driverId: touched.has('driver_id') ? values.driverId : undefined,
      vehicleId: touched.has('vehicle_id') ? values.vehicleId : undefined,
      deliveryDate: touched.has('delivery_date') ? values.deliveryDate : undefined,
    });

    // NO CHANGE - NO WRITE
    if (payload === null) {
      actionMessage = { scope, text: NO_CHANGE };

      await render();

      return;
    }

    const result = await updateLeg(legId, payload);

    if (session === null) return;

    // THE ANSWER THAT COMES LATE PAINTS NOTHING - the reader is on another
    // page or in another session.  The write that was sent is neither cancelled
    // nor retried, and the page that is on the screen is read again.
    if (screenMoved(stamp)) {
      void render();

      return;
    }

    if (!result.ok) {
      // The refusal of the server, unchanged, and the form keeps every value
      // that was typed.
      actionMessage = { scope, text: result.message ?? NO_CHANGE };

      await render();

      return;
    }

    // THE EDIT WAS SAVED - the form closes and the draft is thrown away with
    // it: the reason of the next edit starts empty, because the server stores
    // the reason of the last edit as NULL.
    //
    //   A CLOSE KILLS THE OPEN THAT IS ON ITS WAY (PR22 15e)
    closedLegOpenGeneration += 1;
    editingClosedLeg = null;
    lockedLegDraft = null;

    // THE FLAGS OF THE DAYS - the edit that is saved takes its days with it.
    dayFlagsOfTheForms.clear();

    // THE REFUSAL THAT WAS HELD GOES WITH THE EDIT - the edit that brought it
    // is saved and it is not there any more.
    heldRefusal = null;

    await render();
  } finally {
    releaseWriting(writeToken);
    button.disabled = false;
  }
}

// ---------------------------------------------------------------------------
// THE CUSTOMERS, THE CONTACTS AND THE CHECKLIST - UI-4b
//
// ONE DRAFT PER OPEN FORM
//   The values that were typed are the work of the reader: a paint of the
//   same reader paints them again and a paint of another screen throws them
//   away.  A refusal of the server keeps the draft and shows its own words
//   beside the form that caused it.
//
// THE WRITE GOES OUT ONCE
//   The guard of the writing is the guard of the whole interface: a form
//   that is submitted twice sends ONE write.  There is no retry and there is
//   no optimistic success: a success is read again from the server.
//
// THERE IS NO DELETE
//   The interface of UI-4b has no button that takes a row away and the
//   module of the database has no delete: the onboarding of a customer lives
//   for ever.
// ---------------------------------------------------------------------------

/** The refusal of the last action of UI-4b - it belongs to a form. */
let ui4bMessage: Ui4bMessage | null = null;

/** Whether the form of a new customer is open. */
let creatingCustomer = false;

/** The values that were typed in the form of a new customer. */
let customerCreateValues: CustomerValues | null = null;

/** The fields of the form of a new customer that the reader TYPED in. */
let customerCreateTouched = new Set<string>();

/** Whether the form of the edit of the customer is open. */
let editingCustomer = false;

/** The values that were typed in the form of the edit of the customer. */
let customerEditValues: CustomerValues | null = null;

/** The fields of the form of the edit of the customer that the reader TYPED in. */
let customerEditTouched = new Set<string>();

/** The form of a contact that is open - null when it is closed. */
let contactForm: OpenForm | null = null;

/** The values that were typed in the form of the contact. */
let contactValues: ContactValues | null = null;

/** The fields of the form of the contact that the reader TYPED in. */
let contactTouched = new Set<string>();

/** The form of an item of the checklist that is open - null when it is closed. */
let podForm: OpenForm | null = null;

/** The values that were typed in the form of the item of the checklist. */
let podValues: PodItemValues | null = null;

/** The fields of the form of the item that the reader TYPED in. */
let podTouched = new Set<string>();

/**
 * Whether the form of a new customer is opened on the screen of the
 * customers when it is painted.
 *
 * THE BUTTON OF THE LOADS WALKS TO THE CUSTOMERS
 *   The button of the loads opens the form of a new customer on the screen
 *   of the customers - the form belongs to that screen and not to this one.
 */
let openTheCustomerFormOnTheCustomersScreen = false;

/** The customer that is on the screen - the detail of a customer. */
let customerOfTheScreen: CustomerRow | null = null;

/**
 * The token of the form of UI-4b that is open NOW.
 *
 * ONE TOKEN FOR EVERY OPEN AND FOR EVERY RESET
 *   A form of UI-4b belongs to the page and to the reader who opened it.  The
 *   page that was left stays on the screen until the read of the next page
 *   lands, so a form that is still in the DOM is NOT a form any more - and the
 *   scope of a form ('contact-create', 'contact-edit:<id>') is REUSABLE: a
 *   second Add contact or a second Edit on the page that was left puts the
 *   very same scope back into the state and a stale form would match it.
 *
 *   The token moves on every time a form is OPENED and every time the forms
 *   are thrown away, and every form that is painted carries the token of the
 *   moment of its paint in `data-open-token`.  A save writes only when the
 *   form that was sent carries the token of NOW: a stale form writes NOTHING,
 *   neither under the reader who left nor under the next one.
 */
let ui4bOpenToken = 0;

/**
 * Stamps the token of NOW on every form of UI-4b of a page that is painted.
 *
 * THE TOKEN IS AN ATTRIBUTE
 *   `paint()` leaves the page alone when its markup is the one that is
 *   already on the screen, so the token is an ATTRIBUTE and never a property
 *   of the element: the element that is left on the screen keeps the token of
 *   the paint that built it.
 *
 * @param node the page that is about to be painted
 * @returns the page
 */
function stampTheOpenToken(node: HTMLElement): HTMLElement {
  for (const form of node.querySelectorAll('form[data-form]')) {
    form.setAttribute('data-open-token', String(ui4bOpenToken));
  }

  return node;
}

/**
 * Whether the form of the button that saved is the form of the token of NOW.
 *
 * @param button the button that saved the form
 * @returns true when the form may write
 */
function isTheFormOfTheOpenToken(button: HTMLButtonElement): boolean {
  const form = button.closest('form');

  if (form === null) return false;

  return isTheFormOfTheUi4bOpen(form);
}

/**
 * Whether the form is the form of the token of NOW.
 *
 * THE TYPING OF A FORM THAT IS OVER
 *   The token guards the SAVE of a form - and the typing of it as well: a
 *   form that is still on the screen while the paint that takes its place is
 *   on its way carries the token of a paint that is over, and what is typed in
 *   it belongs to NO form.
 *
 * @param form the form
 * @returns true when the form belongs to the open of now
 */
function isTheFormOfTheUi4bOpen(form: HTMLFormElement): boolean {
  return form.getAttribute('data-open-token') === String(ui4bOpenToken);
}

/**
 * Throws the forms of UI-4b away.
 *
 * THE FORMS BELONG TO THE PAGE AND TO THE READER
 *   A page that is left has no form any more and nothing is written by
 *   leaving it: the values that were typed are not the values of the form of
 *   the page that comes.
 */
function clearUi4bForms(): void {
  ui4bMessage = null;

  // THE TOKEN MOVES ON - every form that is on the screen belongs to a paint
  // that is over: the save of such a form writes NOTHING.
  ui4bOpenToken += 1;

  creatingCustomer = false;
  customerCreateValues = null;
  customerCreateTouched = new Set<string>();

  editingCustomer = false;
  customerEditValues = null;
  customerEditTouched = new Set<string>();

  contactForm = null;
  contactValues = null;
  contactTouched = new Set<string>();

  podForm = null;
  podValues = null;
  podTouched = new Set<string>();

  // THE HANDOFF OF THE LOADS DIES WITH THE FORMS - the flag belongs to the
  // reader who clicked the button of the loads and to the page he was on:
  // a reader of another session, or a reader who walked away, asked for
  // nothing and he gets no form.
  openTheCustomerFormOnTheCustomersScreen = false;

  // THE CUSTOMER OF THE SCREEN DIES WITH THE FORMS - the id of the customer
  // is the id of the writes of its forms, and a form that is no longer open
  // may never write to the customer of the page that was left.
  customerOfTheScreen = null;
}

/**
 * Walks to the customers and opens the form of a new customer there.
 *
 * THE FLAG IS SET AFTER THE WALK
 *   The walk to the customers is a route change, and a route change throws
 *   the forms of UI-4b away - the flag of the handoff with them.  The flag is
 *   therefore set AFTER the walk: the paint of the customers that this walk
 *   starts reads it when its own read comes back.
 */
function handleCustomerCreateFromTheLoads(): void {
  if (writing) return;

  navigate('/customers');

  openTheCustomerFormOnTheCustomersScreen = true;
}

/**
 * Opens the form of a new customer.
 */
function handleCustomerCreateOpen(): void {
  if (writing) return;

  ui4bOpenToken += 1;

  creatingCustomer = true;
  customerCreateValues = null;
  customerCreateTouched = new Set<string>();
  ui4bMessage = null;

  void render();
}

/**
 * Throws the form of a new customer away - NOTHING is written.
 */
function handleCustomerCreateCancel(): void {
  if (writing) return;

  creatingCustomer = false;
  customerCreateValues = null;
  customerCreateTouched = new Set<string>();
  ui4bMessage = null;

  void render();
}

/**
 * The typing of the reader in the form of a new customer.
 *
 * @param values  the values of the form
 * @param touched the fields that the reader typed in
 */
function handleCustomerCreateTyped(values: CustomerValues, touched: Set<string>): void {
  customerCreateValues = values;
  customerCreateTouched = touched;
}

/**
 * Saves the form of a new customer.
 *
 * THE FORM THAT WAS SENT IS THE FORM THAT IS OPEN
 *   A form that is still on the screen of a page that was left, or of a reader
 *   that is gone, is NOT a form any more: it carries the token of a paint that
 *   is over and NOTHING is written.
 *
 * @param values the values of the form
 * @param button the button that saves
 */
async function handleCustomerCreateSave(
  values: CustomerValues,
  button: HTMLButtonElement,
): Promise<void> {
  if (writing) return;

  // THE GUARD COMES BEFORE ANYTHING IS WRITTEN - and before the form is
  // marked as writing: a stale submit leaves the button as it was.
  //
  // AND THE READER IS TOLD - the form that is still on the screen is the form
  // that writes nothing: a save that returns without a word reads as a save
  // that worked.
  if (!isTheFormOfTheOpenToken(button)) {
    sayThatNothingWasSaved(button);

    return;
  }

  if (!creatingCustomer) return;

  // THE ROLE OF NOW MAY WRITE - a role that went down while the form was open
  // writes NOTHING, whatever the form of the screen is.
  if (!canWriteCustomers(profile?.role ?? null)) return;

  // THE CONTROLS OF THE FORM WAIT - the write of THIS form is in flight: what
  // is typed in it now would never be sent and the form closes when the write
  // is saved.  The controls come back when the form stays open.
  const releaseTheForm = holdTheControlsOfTheForm(button);

  const writeToken = acquireWriting();
  ui4bMessage = null;

  const stamp = takeScreenStamp();

  try {
    // THE NAME OF THE CUSTOMER - the rule of the client, refused here in
    // front of the reader: NOTHING is written.
    const refusal = validateCustomer(values);

    if (refusal !== null) {
      ui4bMessage = { scope: 'customer-create', text: refusal };

      await render();

      return;
    }

    const result = await insertCustomer(customerInsert(values));

    // The user may have signed out while the write was on its way.
    if (session === null) return;

    // THE ANSWER THAT COMES LATE PAINTS NOTHING - the reader is on another
    // page or in another session.  The write that was sent is neither
    // cancelled nor retried, and the page that is on the screen is read again.
    if (screenMoved(stamp)) {
      void render();

      return;
    }

    if (!result.ok) {
      ui4bMessage = { scope: 'customer-create', text: result.message ?? NO_CHANGE };

      await render();

      return;
    }

    const id = typeof result.row?.id === 'string' ? result.row.id : null;

    if (id === null) {
      ui4bMessage = { scope: 'customer-create', text: NO_CHANGE };

      await render();

      return;
    }

    // THE CUSTOMER WAS MADE - the draft of the form goes with it.
    creatingCustomer = false;
    customerCreateValues = null;
    customerCreateTouched = new Set<string>();

    // THE SCREEN OPENS THE CUSTOMER THAT THE DATABASE MADE - the page of the
    // customer reads it again from the server: the row of the answer of the
    // insert is NOT the row of the screen, and the contacts and the checklist
    // of the new customer are read with it.
    await openTheCustomer(id);
  } finally {
    releaseWriting(writeToken);
    releaseTheForm();
  }
}

/**
 * Opens the form of the edit of the customer.
 */
function handleCustomerEditOpen(): void {
  if (writing) return;

  ui4bOpenToken += 1;

  editingCustomer = true;
  customerEditValues = null;
  customerEditTouched = new Set<string>();
  ui4bMessage = null;

  void render();
}

/**
 * Throws the form of the edit of the customer away - NOTHING is written.
 */
function handleCustomerEditCancel(): void {
  if (writing) return;

  editingCustomer = false;
  customerEditValues = null;
  customerEditTouched = new Set<string>();
  ui4bMessage = null;

  void render();
}

/**
 * The typing of the reader in the form of the edit of the customer.
 *
 * @param values  the values of the form
 * @param touched the fields that the reader typed in
 */
function handleCustomerEditTyped(values: CustomerValues, touched: Set<string>): void {
  customerEditValues = values;
  customerEditTouched = touched;
}

/**
 * Saves the form of the edit of the customer.
 *
 * THE FORM THAT WAS SENT IS THE FORM THAT IS OPEN
 *   A form that is still on the screen of a page that was left, or of a reader
 *   that is gone, is NOT a form any more: it carries the token of a paint that
 *   is over and NOTHING is written.
 *
 * @param values the values of the form
 * @param button the button that saves
 */
async function handleCustomerEditSave(
  values: CustomerValues,
  button: HTMLButtonElement,
): Promise<void> {
  if (writing) return;

  // THE GUARD COMES BEFORE ANYTHING IS WRITTEN - and before the form is
  // marked as writing: a stale submit leaves the button as it was.
  //
  // AND THE READER IS TOLD - the form that is still on the screen is the form
  // that writes nothing: a save that returns without a word reads as a save
  // that worked.
  if (!isTheFormOfTheOpenToken(button)) {
    sayThatNothingWasSaved(button);

    return;
  }

  if (!editingCustomer) return;

  // THE ROLE OF NOW MAY WRITE - a role that went down while the form was open
  // writes NOTHING, whatever the form of the screen is.
  if (!canWriteCustomers(profile?.role ?? null)) return;

  // THE CONTROLS OF THE FORM WAIT - the write of THIS form is in flight: what
  // is typed in it now would never be sent and the form closes when the write
  // is saved.  The controls come back when the form stays open.
  const releaseTheForm = holdTheControlsOfTheForm(button);

  const writeToken = acquireWriting();
  ui4bMessage = null;

  const stamp = takeScreenStamp();

  try {
    // THE NAME OF THE CUSTOMER - the rule of the client, refused here in
    // front of the reader: NOTHING is written.
    const refusal = validateCustomer(values);

    if (refusal !== null) {
      ui4bMessage = { scope: CUSTOMER_EDIT_SCOPE, text: refusal };

      await render();

      return;
    }

    // THE BODY CARRIES THE FIELDS THAT THE READER TOUCHED - a field that was
    // not touched is ABSENT from the body and not a NULL.
    const body = customerUpdate(values, customerEditTouched);

    if (Object.keys(body).length === 0) {
      ui4bMessage = { scope: CUSTOMER_EDIT_SCOPE, text: NO_CHANGE };

      await render();

      return;
    }

    const customerId = customerOfTheScreen?.id ?? '';

    const result = await updateCustomer(customerId, body);

    if (session === null) return;

    if (screenMoved(stamp)) {
      void render();

      return;
    }

    if (!result.ok) {
      // The refusal of the server, unchanged, and the form keeps every value
      // that was typed.
      ui4bMessage = { scope: CUSTOMER_EDIT_SCOPE, text: result.message ?? NO_CHANGE };

      await render();

      return;
    }

    // THE EDIT WAS SAVED - the form closes and the draft goes with it.
    editingCustomer = false;
    customerEditValues = null;
    customerEditTouched = new Set<string>();

    // THE READ AGAIN - the screen shows what the server has now.
    await render();
  } finally {
    releaseWriting(writeToken);
    releaseTheForm();
  }
}

/**
 * Opens the form of a new contact.
 */
function handleContactAdd(): void {
  if (writing) return;

  ui4bOpenToken += 1;

  contactForm = { scope: CONTACT_CREATE_SCOPE, id: null };
  contactValues = null;
  contactTouched = new Set<string>();
  ui4bMessage = null;

  void render();
}

/**
 * Opens the form of the edit of ONE contact.
 *
 * @param contactId the id of the contact
 */
function handleContactEdit(contactId: string): void {
  if (writing) return;

  ui4bOpenToken += 1;

  contactForm = { scope: contactEditScope(contactId), id: contactId };
  contactValues = null;
  contactTouched = new Set<string>();
  ui4bMessage = null;

  void render();
}

/**
 * Throws the form of the contact away - NOTHING is written.
 */
function handleContactCancel(): void {
  if (writing) return;

  contactForm = null;
  contactValues = null;
  contactTouched = new Set<string>();
  ui4bMessage = null;

  void render();
}

/**
 * The typing of the reader in the form of the contact.
 *
 * @param values  the values of the form
 * @param touched the fields that the reader typed in
 */
function handleContactTyped(values: ContactValues, touched: Set<string>): void {
  contactValues = values;
  contactTouched = touched;
}

/**
 * Saves the form of a contact.
 *
 * THE FORM THAT WAS SENT IS THE FORM THAT IS OPEN
 *   A form that is still on the screen of a page that was left is NOT a form
 *   any more: it carries the token of a paint that is over, the state has no
 *   form of it and NOTHING is written.  A save of a stale form may never fall
 *   back to an INSERT - an edit that is sent as a create stores a second row.
 *
 * @param values the values of the form
 * @param button the button that saves
 */
async function handleContactSave(
  values: ContactValues,
  button: HTMLButtonElement,
): Promise<void> {
  if (writing) return;

  const open = contactForm;

  // THE GUARD COMES BEFORE ANYTHING IS WRITTEN - and before the form is
  // marked as writing: a stale submit leaves the button as it was.
  //
  // AND THE READER IS TOLD - the form that is still on the screen is the form
  // that writes nothing: a save that returns without a word reads as a save
  // that worked.
  if (!isTheFormOfTheOpenToken(button)) {
    sayThatNothingWasSaved(button);

    return;
  }

  if (open === null) return;

  // THE ROLE OF NOW MAY WRITE - a role that went down while the form was open
  // writes NOTHING, whatever the form of the screen is.
  if (!canWriteCustomers(profile?.role ?? null)) return;

  // THE CONTROLS OF THE FORM WAIT - the write of THIS form is in flight: what
  // is typed in it now would never be sent and the form closes when the write
  // is saved.  The controls come back when the form stays open.
  const releaseTheForm = holdTheControlsOfTheForm(button);

  const writeToken = acquireWriting();
  ui4bMessage = null;

  const stamp = takeScreenStamp();

  const scope = open.scope;
  const contactId = open.id;

  try {
    // THE FULL NAME OF THE CONTACT - the rule of the client, refused here in
    // front of the reader: NOTHING is written.
    const refusal = validateContact(values);

    if (refusal !== null) {
      ui4bMessage = { scope, text: refusal };

      await render();

      return;
    }

    const customerId = customerOfTheScreen?.id ?? '';

    // A NEW CONTACT carries the customer and every field of the business; an
    // edit carries ONLY the fields that the reader touched and NEVER the
    // customer.
    const body =
      contactId === null
        ? contactInsert(customerId, values)
        : contactUpdate(values, contactTouched);

    if (contactId !== null && Object.keys(body).length === 0) {
      ui4bMessage = { scope, text: NO_CHANGE };

      await render();

      return;
    }

    const result =
      contactId === null
        ? await insertContact(body)
        : await updateContact(contactId, body);

    if (session === null) return;

    if (screenMoved(stamp)) {
      void render();

      return;
    }

    if (!result.ok) {
      ui4bMessage = { scope, text: result.message ?? NO_CHANGE };

      await render();

      return;
    }

    // THE CONTACT WAS WRITTEN - the form closes and the draft goes with it.
    contactForm = null;
    contactValues = null;
    contactTouched = new Set<string>();

    // THE READ AGAIN - the screen shows what the server has now.
    await render();
  } finally {
    releaseWriting(writeToken);
    releaseTheForm();
  }
}

/**
 * Opens the form of a new item of the checklist.
 */
function handlePodAdd(): void {
  if (writing) return;

  ui4bOpenToken += 1;

  podForm = { scope: POD_CREATE_SCOPE, id: null };
  podValues = null;
  podTouched = new Set<string>();
  ui4bMessage = null;

  void render();
}

/**
 * Opens the form of the edit of ONE item of the checklist.
 *
 * @param podItemId the id of the item
 */
function handlePodEdit(podItemId: string): void {
  if (writing) return;

  ui4bOpenToken += 1;

  podForm = { scope: podEditScope(podItemId), id: podItemId };
  podValues = null;
  podTouched = new Set<string>();
  ui4bMessage = null;

  void render();
}

/**
 * Throws the form of the item away - NOTHING is written.
 */
function handlePodCancel(): void {
  if (writing) return;

  podForm = null;
  podValues = null;
  podTouched = new Set<string>();
  ui4bMessage = null;

  void render();
}

/**
 * The typing of the reader in the form of the item of the checklist.
 *
 * @param values  the values of the form
 * @param touched the fields that the reader typed in
 */
function handlePodTyped(values: PodItemValues, touched: Set<string>): void {
  podValues = values;
  podTouched = touched;
}

/**
 * Saves the form of an item of the checklist.
 *
 * THE FORM THAT WAS SENT IS THE FORM THAT IS OPEN
 *   A form that is still on the screen of a page that was left is NOT a form
 *   any more: it carries the token of a paint that is over, the state has no
 *   form of it and NOTHING is written.  A save of a stale form may never fall
 *   back to an INSERT.
 *
 * @param values the values of the form
 * @param button the button that saves
 */
async function handlePodSave(
  values: PodItemValues,
  button: HTMLButtonElement,
): Promise<void> {
  if (writing) return;

  const open = podForm;

  // THE GUARD COMES BEFORE ANYTHING IS WRITTEN - and before the form is
  // marked as writing: a stale submit leaves the button as it was.
  //
  // AND THE READER IS TOLD - the form that is still on the screen is the form
  // that writes nothing: a save that returns without a word reads as a save
  // that worked.
  if (!isTheFormOfTheOpenToken(button)) {
    sayThatNothingWasSaved(button);

    return;
  }

  if (open === null) return;

  // THE ROLE OF NOW MAY WRITE - a role that went down while the form was open
  // writes NOTHING, whatever the form of the screen is.
  if (!canWriteCustomers(profile?.role ?? null)) return;

  // THE CONTROLS OF THE FORM WAIT - the write of THIS form is in flight: what
  // is typed in it now would never be sent and the form closes when the write
  // is saved.  The controls come back when the form stays open.
  const releaseTheForm = holdTheControlsOfTheForm(button);

  const writeToken = acquireWriting();
  ui4bMessage = null;

  const stamp = takeScreenStamp();

  const scope = open.scope;
  const podItemId = open.id;

  try {
    // THE DOCUMENT TYPE AND THE ORDER - the rules of the client, refused here
    // in front of the reader: NOTHING is written.
    const refusal = validatePodItem(values);

    if (refusal !== null) {
      ui4bMessage = { scope, text: refusal };

      await render();

      return;
    }

    const customerId = customerOfTheScreen?.id ?? '';

    // A NEW ITEM carries the customer and every field of the business; an
    // edit carries ONLY the fields that the reader touched and NEVER the
    // customer.
    const body =
      podItemId === null ? podItemInsert(customerId, values) : podItemUpdate(values, podTouched);

    if (podItemId !== null && Object.keys(body).length === 0) {
      ui4bMessage = { scope, text: NO_CHANGE };

      await render();

      return;
    }

    const result =
      podItemId === null ? await insertPodItem(body) : await updatePodItem(podItemId, body);

    if (session === null) return;

    if (screenMoved(stamp)) {
      void render();

      return;
    }

    if (!result.ok) {
      ui4bMessage = { scope, text: result.message ?? NO_CHANGE };

      await render();

      return;
    }

    // THE ITEM WAS WRITTEN - the form closes and the draft goes with it.
    podForm = null;
    podValues = null;
    podTouched = new Set<string>();

    // THE READ AGAIN - the screen shows what the server has now.
    await render();
  } finally {
    releaseWriting(writeToken);
    releaseTheForm();
  }
}

// ---------------------------------------------------------------------------
// THE ADDRESS BOOK OF THE OFFICE - UI-5
//
// THERE IS NO DELETE
//   The interface of UI-5 has no button that takes a row away and the module
//   of the database has no delete: the address book of the office lives for
//   ever.
//
// THE WRITE IS NOT A WORKFLOW
//   The status, the approval and the payment of a transporter are facts that
//   the screen shows: they are never an input of a form and they never go
//   out with a write.  Editing a transporter never approves it and never
//   confirms a schedule.
//
// THE DRAFT BELONGS TO THE PAGE
//   The values that were typed are the work of the reader on the page that he
//   is on: a page that is left has no form any more and nothing is written
//   by leaving it.
// ---------------------------------------------------------------------------

/** The refusal of the last action of UI-5 - it belongs to a form. */
let ui5Message: Ui5Message | null = null;

/** Whether the form of a new transporter is open. */
let creatingTransporter = false;

/** The values that were typed in the form of a new transporter. */
let transporterCreateValues: TransporterValues | null = null;

/** The fields of the form of a new transporter that the reader TYPED in. */
let transporterCreateTouched = new Set<string>();

/** Whether the form of the edit of the transporter is open. */
let editingTransporter = false;

/** The values that were typed in the form of the edit of the transporter. */
let transporterEditValues: TransporterValues | null = null;

/** The fields of the form of the edit of the transporter that the reader TYPED in. */
let transporterEditTouched = new Set<string>();

/** The form of a truck that is open - null when it is closed. */
let truckForm: OpenChildForm | null = null;

let trucksOfTheScreen: TruckDetailRow[] = [];
let driversOfTheScreen: DriverDetailRow[] = [];

/** The values that were typed in the form of a truck. */
let truckValues: TruckValues | null = null;

/** The fields of the form of a truck that the reader TYPED in. */
let truckTouched = new Set<string>();

/** The form of a driver that is open - null when it is closed. */
let driverForm: OpenChildForm | null = null;

/** The values that were typed in the form of a driver. */
let driverValues: DriverValues | null = null;

/** The fields of the form of a driver that the reader TYPED in. */
let driverTouched = new Set<string>();

/**
 * The days of the form of a truck that were TYPED IN HALF.
 *
 * THE FLAG OF THE BAD INPUT SURVIVES THE PAINT
 *   A native date control whose value was typed in half has an EMPTY value and
 *   a RAISED flag of badInput - and the PAINT of the form builds the control
 *   again: the control that comes has no bad input any more and the flag of
 *   the browser is gone.  The day that was typed in half is therefore KEPT HERE,
 *   in the draft of the form, and the Save of the form looks at it: a second
 *   Save of a day that was typed in half is refused AGAIN.
 *
 *   The flag belongs to THAT day: the typing of another field and the typing
 *   of the other day of the truck never clear it, and only the day itself -
 *   typed in whole or cleared on purpose - throws it away.
 */
let truckBadInput = new Set<string>();

/**
 * The day of the form of a driver that was TYPED IN HALF - the flag of the bad
 * input of the browser, kept in the draft of the form for the same reason.
 */
let driverBadInput = new Set<string>();

/** The days of the form of a truck - the controls of the browser that are days. */
const TRUCK_DAYS: readonly string[] = ['git_expiry', 'git_contingent_expiry'];

/** The day of the form of a driver - the control of the browser that is a day. */
const DRIVER_DAYS: readonly string[] = ['licence_expiry'];

/** The day of the form of a document - the control of the browser that is a day. */
const COMPLIANCE_DAYS: readonly string[] = ['expiry_date'];

/**
 * THE FLAGS OF THE DAYS OF THE FOUR FORMS - the days that were typed in half
 * and the flag of every one of them.
 *
 * THE FLAG SURVIVES THE PAINT
 *   A paint of the form builds the control of the day again and the control
 *   that comes knows NOTHING of the day that the reader typed in half: the
 *   flag of the browser of THAT control is the only evidence of it, and the
 *   paint takes it away.  The flags of the days therefore live HERE, outside
 *   the DOM, and the Save of the form reads them.
 *
 * THE SCOPE OF A FORM
 *   The scope is the name of the form with the leg of it: the money of the
 *   leg A and the money of the leg B are two forms and their days are two
 *   sets of flags.
 */
const dayFlagsOfTheForms = new Map<string, Set<string>>();

/** The day of the money of a leg - the day of the rate. */
const DAYS_OF_THE_MONEY: readonly string[] = ['rate_date'];

/**
 * The day of a leg that is ADDED - the day of the delivery.
 *
 * THE DAY OF A LEG IS A DAY AND NOT A MOMENT
 *   The day of a leg is a day of the calendar and not a moment of a day: a
 *   day that was typed in half is refused with the words of a day.
 */
const DAYS_OF_THE_NEW_LEG: readonly string[] = ['delivery_date'];

/**
 * The moment of a milestone - the moment that it happened.
 */
const MOMENT_OF_THE_MILESTONE: readonly string[] = ['occurred_at'];

/**
 * The days of a form - by the scope of the form.
 *
 * @param scope the scope of the form
 * @returns the names of the days of that form
 */
function daysOfTheForm(scope: string): readonly string[] {
  if (scope.startsWith('financial-add:') || scope.startsWith('financial-edit:')) return DAYS_OF_THE_MONEY;

  if (scope === 'load-locked-edit') return LOCKED_LOAD_MOMENTS;

  if (scope.startsWith('leg-locked-edit:')) return LOCKED_LEG_MOMENTS;

  // THE DAY OF THE LEG THAT IS ADDED - the form of the new leg carries one
  // day: the day of the delivery.
  if (scope === 'leg-add') return DAYS_OF_THE_NEW_LEG;

  // THE MOMENTS OF THE LOADCON - the form of the edit of the load and the
  // form of the new load carry the two moments of the loadcon.
  if (scope === 'load-edit' || scope === 'load-create') return LOCKED_LOAD_MOMENTS;

  // THE MOMENT OF A MILESTONE - the form of the edit of a milestone carries
  // the moment that it happened.
  if (scope.startsWith('milestone-edit:')) return MOMENT_OF_THE_MILESTONE;

  return [];
}

/**
 * The scope of a form that is on the screen - null when the form is not one
 * of the four forms of the days.
 *
 * THE LEG OF THE FORM
 *   The name of the form carries the KIND of the form and the state of the
 *   screen carries the LEG of it: the form of the money that is open belongs
 *   to the leg that is being added to, and the form of the edit of a closed
 *   leg belongs to the leg that is being edited.
 *
 * @param form the form
 * @returns the scope of the form - null when the form has no days
 */
function scopeOfTheForm(form: HTMLFormElement): string | null {
  const name = form.getAttribute('data-form') ?? '';

  if (name === 'financial-add') {
    return addingFinancialFor === null ? null : `financial-add:${addingFinancialFor}`;
  }

  if (name === 'financial-edit') {
    return editingFinancialFor === null ? null : `financial-edit:${editingFinancialFor}`;
  }

  if (name === 'load-locked-edit') return 'load-locked-edit';

  if (name === 'leg-locked-edit') {
    return editingClosedLeg === null ? null : `leg-locked-edit:${editingClosedLeg}`;
  }

  // THE FORMS OF UI-2A - the form of the new leg, the form of the edit of
  // the load, the form of the new load and the form of the edit of a
  // milestone.  Their scope is the name of the form - and the scope of the
  // milestone carries the id of the milestone, so the moments of two
  // milestones are two sets of flags.
  if (name === 'leg-add') return 'leg-add';

  if (name === 'load-edit') return 'load-edit';

  if (name === 'load-create') return 'load-create';

  if (name === 'milestone-edit') {
    return editingMilestone === null ? null : `milestone-edit:${editingMilestone}`;
  }

  return null;
}

/**
 * The flags of the days of a form - the set that belongs to the scope.
 *
 * @param scope the scope of the form
 * @returns the flags of the days of that form
 */
function flagsOf(scope: string): Set<string> {
  const known = dayFlagsOfTheForms.get(scope);

  if (known !== undefined) return known;

  const fresh = new Set<string>();

  dayFlagsOfTheForms.set(scope, fresh);

  return fresh;
}

/**
 * Throws the flags of the days of ONE form away.
 *
 * A form that OPENS is a form that starts clean, and a form that is CLOSED
 * takes its days with it: the flag of a day that was typed in half belongs to
 * the form that the reader typed it in.
 *
 * THE CLEARS GO WITH THE DAYS - the clear that the reader asked for belongs to
 * the form that he asked it in: a form that is closed takes the clears of its
 * days with it, so that a clear of a form that is gone may never make a blank
 * of the NEXT form of the same scope pass.
 *
 * @param scope the scope of the form
 */
function clearTheFlagsOfTheDaysOfTheForm(scope: string): void {
  const known = dayFlagsOfTheForms.get(scope);

  // THE DAYS OF THE FORM ARE FORGOTTEN - the flags AND the clears.
  if (known !== undefined) forgetTheDaysOfAForm(known);

  dayFlagsOfTheForms.delete(scope);
}

/**
 * The typing of the reader in one of the four forms of the days.
 *
 * THE EVENT IS THE EVIDENCE
 *   The flag of a day that was typed in half is thrown away only by the day
 *   itself: a whole day, or a day that the reader cleared on purpose.  A
 *   change that stands ALONE - a change that a script made and that carries
 *   no input behind it - is NOT the evidence of a clear and it may never
 *   throw the flag away.
 *
 * THE EVENT NEVER RAISES THE FLAG
 *   The flag of a day is raised by the READING of the control - the mark of
 *   the browser - at the paint and at the Save, and the event of the reader
 *   only throws it away.  The mark of the browser is NOT given to the reading
 *   of the event here: a control that the reader is emptying still carries
 *   the mark - the day is not a day WHILE the reader deletes it - and the
 *   mark would leave the flag of the day standing: the honest clear of a
 *   real reader was then refused, and a real reader may clear a day.
 *
 * @param event the event of the control of a day
 */
function rememberTheBadInputOfTheDaysOfTheForms(event: Event): void {
  // THE COMMIT OF THE BROWSER - the page was replaced and the browser wrote
  // a whole day back into the control that went away.  That is NOT the typing
  // of the reader and it may never throw the work of the reader away.
  if (painting) return;

  const target = event.target;

  if (!(target instanceof HTMLInputElement)) return;

  const form = target.closest('form');

  if (!(form instanceof HTMLFormElement)) return;

  const scope = scopeOfTheForm(form);

  if (scope === null) return;

  const days = daysOfTheForm(scope);

  if (days.length === 0) return;
  if (days.includes(target.name) !== true) return;

  const flags = flagsOf(scope);

  rememberTheBadInput(
    flags,
    days,
    target.name,
    target.value,
    false,
    carriesTheEvidenceOfAClear(event),
  );

  // THE MOMENT OF A CLOSED ROW IS NOT A DAY
  //   A datetime-local holds a moment of the day and not the day itself, and
  //   the value of such a control is whole when it is not empty and the
  //   browser does not call it bad: the moment that the reader typed in full
  //   throws the flag of the moment away.
  if (target.value !== '' && target.validity.badInput !== true) {
    flags.delete(target.name);
  }
}

/**
 * Whether a scope belongs to a form of UI-2A that carries a day.
 *
 * THE FORMS OF UI-2A ARE THE ONES THAT SAVE WITHOUT THE BROWSER
 *   The forms of the money and of the closed rows have their own guard and
 *   their own words, and the browser may block them as it always did: this
 *   is about the forms of UI-2A alone.
 *
 * @param scope the scope of a form
 * @returns true when the scope belongs to a form of UI-2A
 */
function isTheScopeOfTheFormOfUi2a(scope: string): boolean {
  return (
    scope === 'leg-add' ||
    scope === 'load-edit' ||
    scope === 'load-create' ||
    scope.startsWith('milestone-edit:')
  );
}

/**
 * The generation of the open that owns the form of a scope.
 *
 * THE DEFERRED SAVE BELONGS TO THE OPEN OF ITS OWN FORM
 *   The four forms of UI-2A that carry a day have an open each - the create
 *   of a load, the add of a leg, the edit of a load and the edit of a
 *   milestone - and a Save that was deferred for one of them belongs to the
 *   open of THAT form and to no other one.
 *
 *   A scope that is not one of the four has no open at all: -1 is the answer,
 *   and a Save that belongs to no open goes out to nothing.
 *
 * @param scope the scope of the form
 * @returns the generation of the open of that scope - -1 when the scope has
 *          no open
 */
function openGenerationOf(scope: string): number {
  if (scope === 'load-create') return createOpenGeneration;

  if (scope === 'leg-add') return addLegOpenGeneration;

  if (scope === 'load-edit') return loadEditOpenGeneration;

  if (scope.startsWith('milestone-edit:')) return milestoneEditOpenGeneration;

  return -1;
}

/**
 * Stamps every form of a page with the open that paints it.
 *
 * THE SAVE OF A FORM BELONGS TO THE OPEN OF THAT FORM
 *   The app knows the flags of the screen - `creating`, `addingLeg`,
 *   `editingMilestone` - and those flags say that SOME open is on the screen,
 *   not that the open on the screen is the open of the form that was
 *   submitted.  A form that was CANCELLED and that is still on the screen
 *   (the repaint of the Cancel is held, or the Cancel and the reopen happen
 *   in one task) may therefore be saved by the app, and the write carries the
 *   values of the form that the reader threw away.
 *
 *   The stamp is the answer to that question: a form that is painted carries
 *   the generation of the open that painted it, and an ordinary Save of that
 *   form is admitted only when the stamp is the generation of the open that
 *   is on the screen now.
 *
 *   The stamp is set BEFORE the comparison of the markup, so a form that is
 *   painted again is a form that carries the stamp of the open that is on the
 *   screen now.
 *
 * @param node the page that is about to be painted
 */
function stampTheFormsWithTheirOpen(node: HTMLElement): void {
  for (const form of node.querySelectorAll('form')) {
    if (!(form instanceof HTMLFormElement)) continue;

    // THE SCOPE OF THE FORM - the scope of the form of the edit of a
    // milestone carries the id of the milestone, and the scope of a form is
    // NOT the name of the form.
    const scope = scopeOfTheForm(form);

    // A FORM WITH NO SCOPE - a form that belongs to no open carries no stamp.
    if (scope === null) continue;

    form.setAttribute('data-open-generation', String(openGenerationOf(scope)));
  }
}

/**
 * Tells whether a form belongs to the open that is on the screen now.
 *
 * THE APP FAILS CLOSED
 *   A form without a stamp is a form of no open: the app may not write with
 *   it.  A form whose stamp is not the generation of the open that is on the
 *   screen now is a form of an open that is GONE - the reader cancelled it -
 *   and the write of such a form carries the values of a form that the
 *   reader threw away.
 *
 * @param form the form that was submitted
 * @returns true when the form was painted by the open that is on the screen
 *          now - false when the form is stale or unstamped
 */
function isTheFormOfTheOpenThatIsOnTheScreen(form: HTMLFormElement): boolean {
  const scope = scopeOfTheForm(form);

  if (scope === null) return false;

  // THE STAMP OF THE FORM - a form without a stamp is a form of no open.
  const stamp = form.getAttribute('data-open-generation');

  if (stamp === null) return false;

  return stamp === String(openGenerationOf(scope));
}

/**
 * Lets the Save of a form whose day the BROWSER refuses go out.
 *
 * THE BROWSER BLOCKS THE FORM BEFORE THE APP HEARS OF IT
 *   A control that the browser says is not valid blocks the submit of its
 *   form: the submit event is never sent and the app never hears of the
 *   Save.  The day that was typed in half is such a control - and the
 *   browser says so with the event of the invalid control.  The app reads
 *   that event in the CAPTURE phase: the event does not bubble, but it is
 *   caught on the way down.
 *
 *   THE SAVE GOES OUT ANYWAY
 *     The app is the one that knows the day of the reader and the app is
 *     the one that refuses it: the browser may not block the form of the
 *     day that the APP refuses.  The form is not validated for THIS save and
 *     the Save of the form is asked for in the task that comes - the browser
 *     is in the middle of its validation now and it may not be asked for a
 *     submit in the middle of it.
 *
 *   THE WORK OF THE READER STAYS
 *     The Save goes through the Save of the form and not around it: the
 *     draft of the form is the draft of the save and the refusal of the
 *     app is the answer of the office.
 *
 * @param event the event of the invalid control
 */
function letTheSaveOfTheRefusedDayGo(event: Event): void {
  // A write that is on its way - the Save of the form waits for it.
  if (writing) return;

  const target = event.target;

  if (!(target instanceof HTMLInputElement)) return;

  // ONLY A DAY THAT WAS TYPED IN HALF - the mark of the browser is the mark
  // of the browser and the app never guesses it.
  if (target.validity.badInput !== true) return;

  const form = target.closest('form');

  if (!(form instanceof HTMLFormElement)) return;

  const scope = scopeOfTheForm(form);

  if (scope === null) return;
  if (isTheScopeOfTheFormOfUi2a(scope) !== true) return;

  const days = daysOfTheForm(scope);

  if (days.includes(target.name) !== true) return;

  // THE FLAG OF THE DAY - the browser says that the day is not a day.
  captureTheBadInput(flagsOf(scope), days, target.name, true);

  // THE OPEN THAT ASKED FOR THIS SAVE - a Save that is deferred belongs to
  // the open that asked for it, and that open is the open of the form that
  // asked: the create, the leg, the load or the milestone.
  const generation = openGenerationOf(scope);

  // A SCOPE WITH NO OPEN - a Save that belongs to no open goes out to nothing.
  if (generation === -1) return;

  // THE SAVE GOES OUT - the browser may not block the form of the day that
  // the APP refuses.
  setTimeout(() => {
    // The form that is on the screen is the form that is saved: a form that
    // a paint has taken away is not a form any more.
    if (form.isConnected !== true) return;

    // THE OPEN THAT ASKED FOR THIS SAVE IS GONE - the open of the form that
    // was closed (or the screen that was left) is another one now, and a
    // deferred Save belongs to the open that asked for it.
    if (generation !== openGenerationOf(scope)) return;

    form.noValidate = true;
    form.requestSubmit();
    form.noValidate = false;
  }, 0);
}

/**
 * The rule of the flag of the bad input of ONE day of a form - and the day of
 * the calendar - live in web/src/date-input.ts: the rule is the same rule for
 * a truck, for a driver and for a document and the tests of it need no
 * browser.
 */

/** The transporter that is on the screen - the id of it is the id of the writes. */
let transporterOfTheScreen: TransporterDetailRow | null = null;

/**
 * The forms of UI-5 that have sent their write already.
 *
 * A WRITE THAT WENT OUT IS NOT SENT AGAIN
 *   A form that sent its write - and that the server refused - does not send
 *   it a second time: the reader reads the refusal and NOTHING goes out until
 *   he changes something in the form.  The scope of the form is the name of
 *   it - and a form of another entity is another form.
 */
const submittedFormsOfUi5 = new Set<string>();

/**
 * The token of the form of UI-5 that is open NOW.
 *
 * ONE TOKEN FOR EVERY OPEN AND FOR EVERY RESET
 *   A form of UI-5 belongs to the page and to the reader who opened it.  The
 *   page that was left stays on the screen until the read of the next page
 *   lands, so a form that is still in the DOM is NOT a form any more - and the
 *   scope of a form ('truck-edit:<id>') is REUSABLE: a second Add truck or a
 *   second Edit on the page that was left puts the very same scope back into
 *   the state and a stale form would match it.
 *
 *   The token moves on every time a form is OPENED and every time the forms
 *   are thrown away, and every form that is painted carries the token of the
 *   moment of its paint in `data-open-token`.  A save writes only when the
 *   form that was sent carried the token of NOW: a stale form writes NOTHING,
 *   neither under the reader who left nor under the next one.
 */
let ui5OpenToken = 0;

/**
 * Stamps the token of NOW on every form of UI-5 of a page that is painted.
 *
 * THE TOKEN IS AN ATTRIBUTE
 *   `paint()` leaves the page alone when its markup is the one that is
 *   already on the screen, so the token is an ATTRIBUTE and never a property
 *   of the element: the element that is left on the screen keeps the token of
 *   the paint that built it.
 *
 * @param node the page that is about to be painted
 * @returns the page
 */
function stampTheUi5OpenToken(node: HTMLElement): HTMLElement {
  for (const form of node.querySelectorAll('form[data-form]')) {
    form.setAttribute('data-open-token', String(ui5OpenToken));
  }

  return node;
}

/**
 * Whether the form of the button that saved is the form of the token of NOW.
 *
 * @param button the button that saved the form
 * @returns true when the form may write
 */
function isTheFormOfTheUi5OpenToken(button: HTMLButtonElement): boolean {
  const form = button.closest('form');

  if (form === null) return false;

  return isTheFormOfTheUi5Open(form);
}

/**
 * Whether the form is the form of the token of NOW.
 *
 * THE TYPING OF A FORM THAT IS OVER
 *   The token guards the SAVE of a form - and the typing of it as well: a
 *   form that is still on the screen while the paint that takes its place is
 *   on its way carries the token of a paint that is over, and what is typed in
 *   it belongs to NO form.
 *
 * @param form the form
 * @returns true when the form belongs to the open of now
 */
function isTheFormOfTheUi5Open(form: HTMLFormElement): boolean {
  return form.getAttribute('data-open-token') === String(ui5OpenToken);
}

/**
 * Tells the reader of a form of UI-5 that NOTHING was saved.
 *
 * THE REFUSAL THAT WAS SILENT
 *   The form that saved belongs to a paint that is over and the paint that
 *   takes its place is not on the screen yet: the form that the reader sees is
 *   the form that writes nothing.  Nothing is written AND the reader is told,
 *   in the form that is still on the screen, that nothing was: a save that
 *   returns without a word reads as a save that worked.
 *
 * THE WORD IS THE WORD OF THE FORM
 *   The form keeps ONE message: the alert that is already in it is the alert
 *   that says it, and a form that has none gets one in the place of the
 *   message of the form.  The paint that is on its way paints the form again
 *   and the word goes with it.
 *
 * @param button the button that saved the form
 */
function sayThatNothingWasSaved(button: HTMLButtonElement): void {
  const form = button.closest('form');

  if (form === null) return;

  const message = form.querySelector('[role="alert"]');

  if (message !== null) {
    message.textContent = NO_CHANGE;

    return;
  }

  const grid = form.querySelector('.form-grid') ?? form;

  grid.appendChild(alertBox(NO_CHANGE));
}

/**
 * Holds the controls of the form that was submitted while its write is in
 * flight.
 *
 * THE TYPING THAT COMES AFTER SAVE
 *   The write of a form is in flight for a while: the form that was sent is
 *   the form that the server will store.  What is typed after Save is not sent
 *   with it, and the form closes when the write is saved - the typing would be
 *   lost without a word.  The controls of THAT form are therefore disabled
 *   while its write is in flight, and they come back when the write is refused
 *   or fails and the form stays open with its draft.
 *
 * @param button the button that saved the form
 * @returns the release of the controls
 */
function holdTheControlsOfTheForm(button: HTMLButtonElement): () => void {
  const form = button.closest('form');

  if (form === null) return () => {};

  const controls = Array.from(
    form.querySelectorAll('input, select, textarea, button'),
  ) as (HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | HTMLButtonElement)[];

  // Only the controls that were enabled are held - a control that was disabled
  // before the save stays disabled after it.
  const held = controls.filter((control) => control.disabled !== true);

  for (const control of held) control.disabled = true;

  return () => {
    for (const control of held) control.disabled = false;
  };
}

/**
 * Whether one of the controls of the form of the button is in the state of
 * the browser that says that its value is not a day.
 *
 * THE FLAG OF THE BROWSER
 *   A native date control whose value was typed in half carries an EMPTY
 *   value and a RAISED flag of badInput: the browser itself refuses the day.
 *   The interface asks the control and never guesses.
 *
 * @param button the button that saved the form
 * @param names  the names of the controls
 * @returns true when one of the controls is in bad input
 */
function aControlIsInBadInput(button: HTMLButtonElement, names: readonly string[]): boolean {
  const form = button.closest('form');

  if (form === null) return false;

  for (const name of names) {
    const control = form.elements.namedItem(name);

    if (control instanceof HTMLInputElement && control.validity.badInput) return true;
  }

  return false;
}

/**
 * Reads every control of a day of the form of the button and remembers what
 * the browser says about it - BEFORE any paint of a refusal.
 *
 * THE READING OF THE SAVE
 *   Chromium fires NO input event when one segment of a day is typed into an
 *   EMPTY control: the value of the control stays '' and the flag of the
 *   browser is the only evidence of the day that was typed in half.  The Save
 *   reads that evidence itself - and it reads it BEFORE the first branch that
 *   may paint, because the paint builds the control again and the control
 *   that comes has NO bad input any more.
 *
 * THE READING IS NOT A CLEAR
 *   A Save never throws the flag of a day away: the value of a control is NOT
 *   the writing of the reader - the browser commits a whole day into a
 *   control that goes away - and the guard of the paint may not be defeated by
 *   the reading of the Save.
 *
 * @param button the button that saved the form
 * @param days   the days of the form
 * @param flags  the flags of the form
 */
function captureTheBadInputOfTheDays(
  button: HTMLButtonElement,
  days: readonly string[],
  flags: Set<string>,
): void {
  const form = button.closest('form');

  if (form === null) return;

  captureTheBadInputOfTheDaysOfAForm(form, days, flags);
}

/**
 * Reads the values that the CONTROLS of a form hold right now.
 *
 *   These are the values that the reader SEES - not the values that the reader
 *   ASKED for: a control that a script emptied holds a blank even though the
 *   day of the contract is still there.
 *
 * @param form  the form
 * @param days  the days of the form
 * @returns the values of the days that the form holds
 */
function theDaysOfTheControls(form: HTMLFormElement, days: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};

  for (const day of days) {
    const c = form.elements.namedItem(day);

    if (c instanceof HTMLInputElement) out[day] = c.value;
  }

  return out;
}

/**
 * Reads every day of a form and remembers what the browser says about it.
 *
 * THE READING IS NOT A CLEAR
 *   The reading of a form only ADDS a flag: a day that was typed in half keeps
 *   its flag until THAT day is typed in again, and the reading of a paint may
 *   never throw a flag away.
 *
 * @param form  the form
 * @param days  the days of the form
 * @param flags the flags of the form
 */
function captureTheBadInputOfTheDaysOfAForm(
  form: HTMLFormElement,
  days: readonly string[],
  flags: Set<string>,
): void {
  for (const name of days) {
    const control = form.elements.namedItem(name);

    if (!(control instanceof HTMLInputElement)) continue;

    captureTheBadInput(flags, days, name, control.validity.badInput);
  }
}

/**
 * Reads the days of the forms that are OPEN before a paint takes their
 * controls away.
 *
 * THE EVIDENCE OF A HALF TYPED DAY IS IN THE CONTROL THAT GOES AWAY
 *   A repaint of the screen builds the control of the day again and the
 *   control that comes knows NOTHING of the day that the reader typed in half:
 *   the flag of the browser of THAT control is the only evidence of it, and the
 *   paint takes it away.  The days of the forms that are open are therefore
 *   read HERE, BEFORE the paint - and the reading only ADDS a flag: it never
 *   throws a flag away.
 *
 * THE FORMS THAT ARE READ
 *   Only the forms that are open are read: the form of the truck, the form of
 *   the driver and the form of the document that is on the screen.  A form of
 *   another open is not read, and a form that is closed is not read either.
 *
 * @param root the node whose forms are read
 */
function captureTheOpenDaysBeforeTheyGo(root: ParentNode): void {
  for (const form of root.querySelectorAll<HTMLFormElement>('form[data-form]')) {
    const scope = form.getAttribute('data-form') ?? '';

    // THE TRUCK THAT IS OPEN.
    if (truckForm !== null && scope === truckForm.scope && isTheFormOfTheUi5Open(form)) {
      captureTheBadInputOfTheDaysOfAForm(form, TRUCK_DAYS, truckBadInput);

      continue;
    }

    // THE DRIVER THAT IS OPEN.
    if (driverForm !== null && scope === driverForm.scope && isTheFormOfTheUi5Open(form)) {
      captureTheBadInputOfTheDaysOfAForm(form, DRIVER_DAYS, driverBadInput);

      continue;
    }

    // THE DOCUMENT THAT IS OPEN - the scope of the form of a document is the
    // name that the form carries, and the Save of the form knows its own form
    // by that name.
    //
    //   THE TOKEN OF UI-6 IS NOT ASKED FOR - the token of the open moves with a
    //   sign-in, and a sign-in of the SAME reader paints the screen again: the
    //   form that is on the screen is the form of that reader and the day that
    //   he typed in half belongs to it.  A reader that is GONE throws the forms
    //   of UI-6 away, and then there is no form to read at all.
    if (complianceFormOpen !== null && scope === complianceScopeOf(complianceFormOpen)) {
      captureTheBadInputOfTheDaysOfAForm(form, COMPLIANCE_DAYS, complianceBadInput);
    }

    // THE DAYS OF THE MONEY AND OF THE CLOSED ROWS - the form of the money
    // and the forms of the closed rows carry their own scope, and the scope
    // says which days the form has.  The reading of a paint only ADDS a flag:
    // it never throws a flag away.
    const scopeOfTheDays = scopeOfTheForm(form);

    if (scopeOfTheDays !== null) {
      const days = daysOfTheForm(scopeOfTheDays);

      if (days.length > 0) {
        captureTheBadInputOfTheDaysOfAForm(form, days, flagsOf(scopeOfTheDays));
      }
    }
  }
}

/**
 * Whether one of the days of the form is not a day of the calendar.
 *
 * @param days the values of the days of the form
 * @returns true when a day of the form is not a day
 */
function aDayIsNotADay(days: readonly string[]): boolean {
  for (const day of days) {
    if (day.trim() === '') continue;
    if (isFullDay(day) !== true) return true;
  }

  return false;
}

/**
 * Throws the forms of UI-5 away.
 *
 * THE FORMS BELONG TO THE PAGE AND TO THE READER
 *   A page that is left has no form any more and nothing is written by
 *   leaving it: the values that were typed are not the values of the form of
 *   the page that comes.
 */
function clearUi5Forms(): void {
  trucksOfTheScreen = [];
  driversOfTheScreen = [];

  ui5Message = null;

  // THE TOKEN MOVES ON - every form that is on the screen belongs to a paint
  // that is over: the save of such a form writes NOTHING.
  ui5OpenToken += 1;

  submittedFormsOfUi5.clear();

  creatingTransporter = false;
  transporterCreateValues = null;
  transporterCreateTouched = new Set<string>();

  editingTransporter = false;
  transporterEditValues = null;
  transporterEditTouched = new Set<string>();

  truckForm = null;
  truckValues = null;
  truckTouched = new Set<string>();
  forgetTheDaysOfAForm(truckBadInput);

  driverForm = null;
  driverValues = null;
  driverTouched = new Set<string>();
  forgetTheDaysOfAForm(driverBadInput);
}

// ---------------------------------------------------------------------------
// UI-6 - THE COMPLIANCE DOCUMENTS OF A TRANSPORTER
//
// THE ROW FIRST AND THE OBJECT SECOND
//   A document is a ROW of public.compliance_documents and an OBJECT of the
//   private bucket.  The row is inserted before the object is uploaded, and
//   an upload that fails leaves a row that says 'Upload needed' - never an
//   object without a row.
//
// THE TOKEN OF AN OPEN FORM (E12)
//   Every form of UI-6 carries the number of the open it belongs to, and a
//   write looks at that number FIRST - before any request and before the flag
//   of the write.  The number moves when a form is opened, when a form is
//   thrown away, when the page or the session changes and when a new sign-in
//   arrives (E15).
//
// THE SCREEN THAT IS GONE
//   Every answer that comes late is dropped: the reader is on another page or
//   in another session, and the answer belongs to the screen that asked.
// ---------------------------------------------------------------------------

/** The number of the open that the forms of UI-6 on the screen belong to. */
let ui6OpenToken = 0;

/** The form of a document that is open - null when none is. */
let complianceFormOpen: OpenComplianceForm | null = null;

/** The values that were typed in the form of a document. */
let complianceDraft: ComplianceValues | null = null;

/** The fields of the form of a document that the reader touched. */
let complianceTouched = new Set<string>();

/**
 * The day of the form of a document that was TYPED IN HALF.
 *
 * THE FLAG OF THE BAD INPUT SURVIVES THE PAINT
 *   The paint of the section builds the control of the day again: the control
 *   that comes has no bad input any more.  The day that was typed in half is
 *   KEPT HERE and every Save of the form looks at it: a second Save of a day
 *   that was typed in half is refused AGAIN.
 */
let complianceBadInput = new Set<string>();

/** The file that was chosen - it lives here and not in the DOM of the form. */
let complianceFile: File | null = null;

/** The refusal of the form of a document. */
let complianceFormMessage: { scope: string; text: string } | null = null;

/** The refusal of the section itself - the upload, the sign, the retry. */
let complianceSectionMessage: string | null = null;

/** The words of the refusal of the list of the folder - null when it worked. */
let complianceListFailure: string | null = null;

/** The rows of the documents that are on the screen. */
let complianceDocuments: ComplianceDocumentRow[] = [];

/** The paths of the objects of the folder - null when the list failed. */
let complianceObjects: Set<string> | null = null;

/** The signed link of the open of a document - the address of its file. */
let complianceLink: { documentId: string; url: string } | null = null;

/** Whether the link of the open was painted already. */
let complianceLinkPainted = false;

/**
 * The timer that drops the link of the open when its 60 seconds are over.
 *
 * It is null when there is no timer - and it is the timer of the PAGE: the
 * 60 seconds of the life of a signed link are the seconds of the browser of
 * the reader.
 */
let theTimerOfTheLink: number | null = null;

/**
 * Clears the timer of the link of the open - no timer of a link that is gone
 * may fire.
 */
function clearTheTimerOfTheLink(): void {
  if (theTimerOfTheLink === null) return;

  window.clearTimeout(theTimerOfTheLink);
  theTimerOfTheLink = null;
}

/**
 * Schedules the drop of the link of the open - the link leaves the screen when
 * the 60 seconds of its life are over.
 *
 * THE TIMER FIRES FOR ITS OWN LINK ONLY
 *   A link that was opened after this one is another link: the timer of the
 *   old one may not drop the new one, and the screen is painted again only
 *   when the link that is on it is the link of this timer.
 *
 * @param link the link of the open
 */
function scheduleTheDropOfTheLink(link: { documentId: string; url: string }): void {
  clearTheTimerOfTheLink();

  theTimerOfTheLink = window.setTimeout(() => {
    theTimerOfTheLink = null;

    if (complianceLink === null) return;
    if (complianceLink.documentId !== link.documentId) return;
    if (complianceLink.url !== link.url) return;

    dropTheLinkOfTheOpen();

    void render();
  }, SIGNED_URL_SECONDS * 1000);
}

/**
 * The forms of UI-6 that have sent their write already.
 *
 * A WRITE THAT WENT OUT IS NOT SENT AGAIN
 *   A form of a document that sent its write - and that the server refused, or
 *   whose answer never came - does not send it a second time: the reader reads
 *   the refusal and NOTHING goes out until he changes something in the form.
 *   The scope of the form is the name of it - and the add of a document and
 *   the replacement of another one are two forms.
 */
const submittedFormsOfUi6 = new Set<string>();

/**
 * The words of a refusal that was thrown.
 *
 * @param error the refusal
 * @returns the words of it
 */
function wordsOfTheRefusalOfUi7(error: unknown): string {
  if (error instanceof Error && error.message !== '') return error.message;

  // THE ERROR OF THE SERVER IS A PLAIN OBJECT - the client of the database
  // hands the error of PostgREST over as it is: the words of it are read from
  // the field of the message and nothing is reworded.
  const message = (error as { message?: unknown } | null | undefined)?.message;

  if (typeof message === 'string' && message !== '') return message;

  return 'The approval requests could not be read.';
}

/**
 * The words of a refusal of the interface.
 *
 * @param error the error of the server
 * @returns the words of the refusal
 */
function wordsOfTheRefusal(error: unknown): string {
  if (error instanceof Error && error.message !== '') return error.message;

  return 'The storage of the documents could not be reached.';
}

/**
 * The origin of the project - the origin that a signed link has to carry.
 *
 * @returns the origin
 */
function originOfTheProject(): string {
  try {
    return new URL(config.supabaseUrl).origin;
  } catch {
    return '';
  }
}

/**
 * Moves the token of the open forms of UI-6.
 *
 * E16 - THE TOKEN MOVES AT THE EVENT
 *   A new sign-in moves the number of the open at once, in the callback of the
 *   auth state and not in the paint that follows it: a save needs no paint, so
 *   a form that is still on the screen in the moment of the sign-in may write
 *   nothing from that moment on.
 */
function moveTheOpenToken(): void {
  ui6OpenToken += 1;
}

/**
 * Stamps the token of NOW on every form of UI-6 of a node that is painted.
 *
 * @param node the node that is painted
 */
function stampTheUi6OpenToken(node: HTMLElement): void {
  for (const form of node.querySelectorAll('form[data-form^="compliance-"]')) {
    form.setAttribute('data-open-token', String(ui6OpenToken));
  }
}

/**
 * Whether the form that was sent carries the token of NOW (E12).
 *
 * @param form the form that was sent
 * @returns true when the form belongs to the open of now
 */
function carriesTheTokenOfNow(form: HTMLFormElement | null): boolean {
  if (form === null) return false;

  const carried = form.getAttribute('data-open-token');

  return carried !== null && carried === String(ui6OpenToken);
}

/**
 * Whether the form is the form of the open of NOW - the token of the form of a
 * document and the token of the open of now.
 *
 * THE TYPING OF A FORM THAT IS OVER
 *   The token guards the SAVE of a form - and the typing of it as well: a
 *   form that is still on the screen while the paint that takes its place is
 *   on its way carries the token of a paint that is over, and what is typed in
 *   it belongs to NO form.
 *
 * @param form the form
 * @returns true when the form belongs to the open of now
 */
function isTheFormOfTheUi6Open(form: HTMLFormElement): boolean {
  return carriesTheTokenOfNow(form);
}

/**
 * The words of a save that the role of the reader may not do (E17).
 *
 * A refusal for the role is never silent: the reader is told in the section of
 * the documents that the save was not done.
 */
const COMPLIANCE_ROLE_REFUSAL =
  'The document was not saved: your role may not change the compliance documents.';

/**
 * Whether the write that was sent is still the write of the form of NOW, of the
 * session that sent it and of a role that may write (E12, E17).
 *
 * THE ROLE OF THE WRITE
 *   A token that is the token of now and a session that is the session of the
 *   write are not enough: the role of the caller may have changed between two
 *   phases of the same write, and a role that may not write sends nothing from
 *   the moment the interface knows it.
 *
 * @param token  the token of the form that sent the write
 * @param userId the id of the user that sent it
 * @returns true when the write may go on
 */
function theWriteIsStillTheOne(token: number, userId: string | null): boolean {
  return (
    token === ui6OpenToken &&
    session !== null &&
    session.user.id === userId &&
    canWriteComplianceDocuments(profile?.role)
  );
}

/**
 * Tells the reader that the write was not done because his role may not write
 * the compliance documents (E17).
 *
 * A write that stops for the TOKEN or for the session says nothing - the form
 * that sent it is not the form of the screen any more and the reader sees
 * another screen.  A write that stops for the ROLE is another thing: the
 * reader pressed Save and nothing happened, and he has to be told so.
 *
 * @param screen the stamp of the screen of the write
 */
async function refuseTheWriteForTheRole(screen: ScreenStamp): Promise<void> {
  if (canWriteComplianceDocuments(profile?.role)) return;
  if (screenMoved(screen)) return;

  complianceFormMessage = null;
  complianceSectionMessage = COMPLIANCE_ROLE_REFUSAL;

  await render();
}

/**
 * Takes the rendered link of the open away - the anchor of the signed URL is
 * removed from the page AT ONCE.
 *
 * THE LINK LEAVES THE SCREEN WITH ITS STATE
 *   The state of the link of an open is thrown away by a change of the reader,
 *   by a change of the page and by the 60 seconds of its life - and the
 *   RENDERED anchor goes with it.
 *
 * WHY THE ANCHOR IS TAKEN AWAY AND NOT ONLY THE STATE
 *   The paint that follows a change of the reader may be LATE: the paint of
 *   the next reader waits for the row of app_users, and the paint of the page
 *   that comes waits for the data of the page.  Until that paint lands, the
 *   screen of the reader that was there before is on the screen - with its
 *   link.  A signed URL is a BEARER address: the GET of it carries the token
 *   and nothing else, and no session of any reader is asked for.  The next
 *   reader may be one who may not read the compliance documents at all (a
 *   reader that is not active, a reader whose row was never read, a reader
 *   whose role may not read them) - and the click of that reader gets the
 *   bytes of the file of the reader that was there before.
 */
function removeTheRenderedLinkOfTheOpen(): void {
  for (const anchor of document.querySelectorAll(`a[${COMPLIANCE_LINK_MARK}]`)) {
    anchor.remove();
  }
}

/**
 * Throws the link of an open away - the address of a file never outlives the
 * screen that asked for it.
 */
function dropTheLinkOfTheOpen(): void {
  // THE TIMER OF THE LINK GOES WITH IT - a timer of a link that is gone may
  // not fire and may not drop the link of another open.
  clearTheTimerOfTheLink();

  complianceLink = null;
  complianceLinkPainted = false;

  // THE RENDERED LINK GOES WITH THE STATE - the anchor of the signed URL is
  // taken from the page at once, without waiting for a paint that may be
  // late.
  removeTheRenderedLinkOfTheOpen();
}

/**
 * Throws the form of a document away - nothing is written by it any more.
 */
function throwAwayTheFormOfCompliance(): void {
  moveTheOpenToken();

  complianceFormOpen = null;
  complianceDraft = null;
  complianceTouched = new Set<string>();
  complianceFile = null;
  complianceFormMessage = null;

  // THE FLAG OF THE DAY GOES WITH THE FORM - a form that is not open has no
  // day that was typed in half.
  forgetTheDaysOfAForm(complianceBadInput);
}

/**
 * Throws the forms of UI-6 away.
 *
 * THE FORMS BELONG TO THE PAGE AND TO THE READER
 *   A page that is left has no form any more and nothing is written by
 *   leaving it: the values that were typed are not the values of the form of
 *   the page that comes.  The token moves with them.
 */
function clearUi6Forms(): void {
  moveTheOpenToken();

  complianceFormOpen = null;
  complianceDraft = null;
  complianceTouched = new Set<string>();
  complianceFile = null;
  complianceFormMessage = null;
  complianceSectionMessage = null;
  forgetTheDaysOfAForm(complianceBadInput);
  complianceListFailure = null;
  complianceDocuments = [];
  complianceObjects = null;

  dropTheLinkOfTheOpen();
}

/**
 * The scope of the form of a document that is open - '' when there is none.
 *
 * @returns the scope of the form
 */
function theScopeOfTheOpenFormOfCompliance(): string {
  if (complianceFormOpen === null) return '';

  return complianceScopeOf(complianceFormOpen);
}

/**
 * Arms the form of a document again - the reader changed something in it.
 *
 * THE CHANGE IS THE ARMING
 *   The write that went out is not sent again until the reader changes
 *   something in the form: the typing and the choice of the file arm it
 *   again, and the scope of the form is the name of it.
 */
function armTheFormOfComplianceAgain(): void {
  const scope = theScopeOfTheOpenFormOfCompliance();

  if (scope === '') return;

  submittedFormsOfUi6.delete(scope);
}

/**
 * Opens a form of a document - the token of the open moves with it.
 *
 * @param kind       what the form does
 * @param documentId the document of the form - null for the add
 */
function openComplianceForm(kind: ComplianceFormKind, documentId: string | null): void {
  if (writing) return;

  moveTheOpenToken();

  // THE FORM THAT IS OPEN IS A NEW FORM - the write that a form of another
  // open sent is not the write of this one.
  submittedFormsOfUi6.clear();

  complianceFormOpen = { kind, documentId };
  complianceDraft = null;
  complianceTouched = new Set<string>();
  complianceFile = null;
  complianceFormMessage = null;
  complianceSectionMessage = null;

  // THE FLAG OF THE DAY GOES WITH THE FORM - a form that is not open has no
  // day that was typed in half.
  forgetTheDaysOfAForm(complianceBadInput);

  void render();
}

/**
 * Throws the form of a document away - NOTHING is written.
 */
function handleComplianceCancel(): void {
  if (writing) return;

  throwAwayTheFormOfCompliance();
  complianceSectionMessage = null;

  void render();
}

/**
 * The typing of the reader in the form of a document.
 *
 * @param values  the values of the form
 * @param touched the fields that the reader touched
 * @param field   the field that was typed in
 * @param badInput the flag of the browser of that control
 * @param value   the value of the control of that field
 * @param trusted whether the event carries the evidence of a deliberate clear
 */
function handleComplianceTyped(
  values: ComplianceValues,
  touched: Set<string>,
  field: string,
  badInput = false,
  value = '',
  trusted = false,
): void {
  // THE COMMIT OF THE BROWSER - the page was replaced and the browser wrote a
  // whole day back into the control that went away.  That is NOT the typing of
  // the reader and it may never throw the flag of the bad input away.
  if (painting) return;

  complianceDraft = values;
  complianceTouched = touched;

  // THE FLAG OF THE DAY - it belongs to THAT day.
  rememberTheBadInput(complianceBadInput, COMPLIANCE_DAYS, field, value, badInput, trusted);

  // THE FORM IS ARMED AGAIN - the reader changed something in it.
  armTheFormOfComplianceAgain();
}

/**
 * The file that the reader chose in the form of a document.
 *
 * @param file    the file - null when the choice was cleared
 * @param values  the values of the form
 * @param touched the fields that the reader touched
 */
function handleComplianceFile(
  file: File | null,
  values: ComplianceValues,
  touched: Set<string>,
): void {
  complianceFile = file;
  complianceDraft = values;
  complianceTouched = touched;

  // THE FORM IS ARMED AGAIN - the reader chose another file.
  armTheFormOfComplianceAgain();
}

/**
 * Whether the row that the server returned is the row of the request.
 *
 * THE INTERFACE BELIEVES NOTHING BUT THE ROW OF THE SERVER
 *   An object is uploaded for the row that the server returned and for
 *   nothing else: a representation whose id or whose path is not the one of
 *   the request is not the row of this document.
 *
 * @param row  the row that the server returned
 * @param body the body of the request
 * @returns true when the row is the row of the request
 */
function theAnswerIsTheRowOfTheRequest(row: Row | null, body: ComplianceInsert): boolean {
  if (row === null) return false;

  const id = typeof row.id === 'string' ? row.id.toLowerCase() : '';
  const objectName = typeof row.object_name === 'string' ? row.object_name : '';

  return id === body.id && objectName === body.object_name;
}

/**
 * Saves the add or the replacement of a document - the row first and the
 * object after it.
 *
 * @param scope the scope of the form
 * @param values the values of the form
 * @param file  the file of the form
 * @param button the button that saves the form
 */
async function saveComplianceRow(
  scope: string,
  values: ComplianceValues,
  file: File | null,
  button: HTMLButtonElement,
): Promise<void> {
  // THE CONTROLS OF THE FORM WAIT - the write of THIS form is in flight: what
  // is typed in it now would never be sent and the form closes when the write
  // is saved.  The controls come back when the form stays open.
  const releaseTheForm = holdTheControlsOfTheForm(button);

  const writeToken = acquireWriting();
  complianceSectionMessage = null;

  const screen = takeScreenStamp();
  const token = ui6OpenToken;
  const userId = session?.user.id ?? null;

  try {
    // E8 - the whole form is refused in front of the reader: NOTHING is written.
    //
    // THE NATIVE DAY CONTROL - the flag of the browser is asked for: the
    // control of the day of the expiry is a native date control and the
    // BROWSER itself knows that its value is a day that is not a day.
    //
    // THE FLAG OF THE DRAFT - the paint of the form builds the control again
    // and the control that comes has NO bad input any more: the day that was
    // typed in half is kept in the draft of the form and every Save looks at
    // it.  A second Save of a day that was typed in half is refused AGAIN and
    // NOTHING goes out.
    const refusal = validateComplianceDocument({
      values,
      file,
      badInput:
        complianceBadInput.has('expiry_date') || aControlIsInBadInput(button, ['expiry_date']),
    });

    if (refusal !== null) {
      await sayThatTheFormOfComplianceIsRefused(scope, refusal);

      return;
    }

    // THE WRITE THAT WENT OUT IS NOT SENT AGAIN.
    //
    // THE ROW OF THE DOCUMENT IS NEW EVERY TIME
    //   The id of the row and the path of the object are made for EVERY save:
    //   a second Save of a form that did not change would store a SECOND
    //   document under another path - and a Save whose answer was lost would
    //   store a document that the reader never sees.  The write goes out once
    //   and the reader arms the form again by changing something in it.
    if (submittedFormsOfUi6.has(scope)) {
      await render();

      return;
    }

    submittedFormsOfUi6.add(scope);

    // THE MESSAGE OF THE FORM IS EMPTY - the refusal of the last write goes
    // away with the write that goes out now.  IT IS NOT EMPTIED BEFORE THE
    // BRANCH ABOVE: a second save of a form whose write was refused keeps the
    // words of the server (the rule of UI-5, PR17 SF4 / U6-REF).
    complianceFormMessage = null;

    const transporterId = transporterOfTheScreen?.id ?? '';
    const body = complianceInsert(
      transporterId,
      complianceDocumentId(() => crypto.randomUUID()),
      values,
    );
    const result = await insertComplianceDocument(body as unknown as Row);

    // E12/E17 - the form that sent the row is the form of NOW, the session is
    // the session that sent it and the role may still write: the upload of the
    // second phase goes out under the role of the first one or not at all.
    if (!theWriteIsStillTheOne(token, userId)) {
      await refuseTheWriteForTheRole(screen);

      return;
    }

    if (!result.ok || !theAnswerIsTheRowOfTheRequest(result.row, body)) {
      complianceFormMessage = { scope, text: result.message ?? NO_CHANGE };

      if (screenMoved(screen)) return;

      await render();

      return;
    }

    // THE OBJECT - the row of the server is there, and the upload NEVER
    // overwrites an object.
    const refusalOfStorage = await uploadComplianceObject(
      body.object_name,
      file as File,
      complianceUploadOptions(file as File),
    );

    // E12/E17 - the token, the session and the role are looked at again before
    // anything else goes out.
    if (!theWriteIsStillTheOne(token, userId)) {
      await refuseTheWriteForTheRole(screen);

      return;
    }

    if (screenMoved(screen)) return;

    throwAwayTheFormOfCompliance();

    // E5 - the row stays and the object is missing: the row says 'Upload
    // needed' and the reader retries it himself.  Nothing is retried here.
    if (refusalOfStorage !== null) complianceSectionMessage = refusalOfStorage;

    await render();
  } finally {
    releaseWriting(writeToken);
    releaseTheForm();
  }
}

/**
 * Saves the metadata of a document - ONLY the fields that the reader touched.
 *
 * @param scope      the scope of the form
 * @param documentId the document of the form
 * @param values     the values of the form
 * @param button     the button that saves the form
 */
async function saveComplianceMetadata(
  scope: string,
  documentId: string,
  values: ComplianceValues,
  button: HTMLButtonElement,
): Promise<void> {
  // THE CONTROLS OF THE FORM WAIT - the write of THIS form is in flight: what
  // is typed in it now would never be sent and the form closes when the write
  // is saved.  The controls come back when the form stays open.
  const releaseTheForm = holdTheControlsOfTheForm(button);

  const writeToken = acquireWriting();
  complianceFormMessage = null;
  complianceSectionMessage = null;

  const screen = takeScreenStamp();
  const token = ui6OpenToken;
  const userId = session?.user.id ?? null;

  try {
    const touched = complianceTouched;
    const body = complianceUpdate(values, touched);

    // NO CHANGE - NO WRITE: an untouched form sends nothing at all.
    //
    // THE DAY THAT WAS TYPED IN HALF IS A CHANGE
    //   A form in which the reader typed half of a day did NOT stay untouched:
    //   the day is the change that he must NOT have, and the branch of the
    //   no change may never hide the refusal of the day.  Only a form that is
    //   clean and untouched says that nothing changed.
    if (Object.keys(body).length === 0 && complianceBadInput.has('expiry_date') !== true) {
      complianceFormMessage = { scope, text: NO_CHANGE };

      await render();

      return;
    }

    // E8 - a field that the reader touched is refused in front of him.
    const refusalOfTheType = touched.has('document_type')
      ? validateDocumentType(values.document_type)
      : null;

    if (refusalOfTheType !== null) {
      await sayThatTheFormOfComplianceIsRefused(scope, refusalOfTheType);

      return;
    }

    // THE NATIVE DAY CONTROL - the control of the day of the expiry is a
    // native date control and the BROWSER itself knows that its value is a
    // day that is not a day: the value of such a control is empty and its
    // flag of badInput is raised.
    //
    // THE FLAG OF THE DRAFT - the day that was typed in half is kept in the
    // draft of the form: the paint builds the control again and the control
    // that comes has no bad input any more.  A second Save of a day that was
    // typed in half is refused AGAIN and NOTHING goes out.
    const expiryIsInBadInput =
      complianceBadInput.has('expiry_date') ||
      (touched.has('expiry_date') && aControlIsInBadInput(button, ['expiry_date']));

    const refusalOfTheDay =
      touched.has('expiry_date') || complianceBadInput.has('expiry_date')
        ? validateExpiryDate(values.expiry_date, expiryIsInBadInput)
        : null;

    if (refusalOfTheDay !== null) {
      await sayThatTheFormOfComplianceIsRefused(scope, refusalOfTheDay);

      return;
    }

    const result = await updateComplianceDocument(documentId, body as unknown as Row);

    // E12/E17 - the row was updated under the role that sent it: the paint of
    // the result and the form that goes with it belong to that role.
    if (!theWriteIsStillTheOne(token, userId)) {
      await refuseTheWriteForTheRole(screen);

      return;
    }

    if (screenMoved(screen)) return;

    if (!result.ok) {
      complianceFormMessage = { scope, text: result.message ?? NO_CHANGE };

      await render();

      return;
    }

    throwAwayTheFormOfCompliance();

    await render();
  } finally {
    releaseWriting(writeToken);
    releaseTheForm();
  }
}

/**
 * Saves the retry of the upload of a document - the folder is listed FIRST.
 *
 * @param scope      the scope of the form
 * @param documentId the document of the form
 * @param file       the file of the form
 * @param button     the button that saves the form
 */
async function saveComplianceRetry(
  scope: string,
  documentId: string,
  file: File | null,
  button: HTMLButtonElement,
): Promise<void> {
  // THE CONTROLS OF THE FORM WAIT - the write of THIS form is in flight: what
  // is typed in it now would never be sent and the form closes when the write
  // is saved.  The controls come back when the form stays open.
  const releaseTheForm = holdTheControlsOfTheForm(button);

  const writeToken = acquireWriting();
  complianceFormMessage = null;
  complianceSectionMessage = null;

  const screen = takeScreenStamp();
  const token = ui6OpenToken;
  const userId = session?.user.id ?? null;

  try {
    const refusal = validateComplianceFile(file);

    if (refusal !== null) {
      complianceFormMessage = { scope, text: refusal };

      await render();

      return;
    }

    const row = complianceDocuments.find((document) => document.id === documentId);
    const objectName = typeof row?.object_name === 'string' ? row.object_name : '';

    if (objectName === '') {
      complianceFormMessage = { scope, text: NO_CHANGE };

      await render();

      return;
    }

    const folder = complianceFolderPrefix(transporterOfTheScreen?.id ?? '');
    let objects: Set<string>;

    // E9 - the folder is listed again BEFORE anything is uploaded: an object
    // that is there already is never uploaded a second time.
    try {
      objects = await listComplianceObjects(folder, objectPathOfEntry, listPageIsLast);
    } catch (error) {
      if (!theWriteIsStillTheOne(token, userId)) {
        await refuseTheWriteForTheRole(screen);

        return;
      }

      if (screenMoved(screen)) return;

      complianceFormMessage = { scope, text: wordsOfTheRefusal(error) };

      await render();

      return;
    }

    // E17 - the folder was listed: the upload that follows goes out under the
    // role that listed it or not at all.
    if (!theWriteIsStillTheOne(token, userId)) {
      await refuseTheWriteForTheRole(screen);

      return;
    }

    const decision = retryDecision({ state: complianceFileState(objectName, objects) });

    // THE OBJECT IS THERE - nothing is uploaded and the row is resolved.
    if (decision === 'none') {
      if (screenMoved(screen)) return;

      throwAwayTheFormOfCompliance();

      await render();

      return;
    }

    const refusalOfStorage = await uploadComplianceObject(
      objectName,
      file as File,
      complianceUploadOptions(file as File),
    );

    if (!theWriteIsStillTheOne(token, userId)) {
      await refuseTheWriteForTheRole(screen);

      return;
    }

    if (screenMoved(screen)) return;

    // THE CONFLICT - the object of the path was there first: nothing is
    // overwritten and the folder is read again by the paint that follows.
    if (refusalOfStorage !== null && isAConflictOfStorage(refusalOfStorage)) {
      throwAwayTheFormOfCompliance();
      complianceSectionMessage = refusalOfStorage;

      await render();

      return;
    }

    if (refusalOfStorage !== null) {
      complianceFormMessage = { scope, text: refusalOfStorage };

      await render();

      return;
    }

    throwAwayTheFormOfCompliance();

    await render();
  } finally {
    releaseWriting(writeToken);
    releaseTheForm();
  }
}

/**
 * Saves the form of a document that was sent.
 *
 * E12 - the token of the form comes FIRST: before any request and before the
 * flag of the write.
 *
 * @param form   the form that was sent
 * @param button the button that sent it
 */
async function handleComplianceSave(
  form: HTMLFormElement,
  button: HTMLButtonElement,
): Promise<void> {
  // E17 - THE ROLE OF THE READER COMES FIRST.  A role that may not write the
  // compliance documents sends nothing at all - whatever the token of the form
  // is - and the reader is told in the section that the save was not done: the
  // form he pressed Save on may be a form of the role that is gone.
  if (!canWriteComplianceDocuments(profile?.role)) {
    complianceFormMessage = null;
    complianceSectionMessage = COMPLIANCE_ROLE_REFUSAL;

    await render();

    return;
  }

  // E12 - the token of the form comes FIRST: before any request and before the
  // flag of the write.
  //
  // AND THE READER IS TOLD - the form that is still on the screen is the form
  // that writes nothing: a save that returns without a word reads as a save
  // that worked.
  if (!carriesTheTokenOfNow(form)) {
    sayThatNothingWasSaved(button);

    return;
  }

  if (writing) return;

  // THE READING OF THE DAY - the reader may type half of a day into an EMPTY
  // control and the browser fires NO input event for it: the evidence of the
  // day is read HERE, once, before the dispatch to the path of the form - so
  // that EVERY path of UI-6 captures before its own helper may paint.
  captureTheBadInputOfTheDays(button, COMPLIANCE_DAYS, complianceBadInput);

  const scope = form.getAttribute('data-form') ?? '';
  const storedId = scope.startsWith(COMPLIANCE_EDIT_PREFIX)
    ? scope.slice(COMPLIANCE_EDIT_PREFIX.length)
    : scope.startsWith(COMPLIANCE_REPLACE_PREFIX)
      ? scope.slice(COMPLIANCE_REPLACE_PREFIX.length)
      : null;
  const storedDocument = storedId === null ? null : (complianceDocuments.find((document) => document.id === storedId) ?? null);

  // THE FORM THAT HAS AN ID IS ABOUT THAT ROW - and the guard of the day of
  // the database compares the blank of the reader with the day of the ROW.
  //
  // THE ROW IS NOT THERE ANY MORE
  //   The read of the documents FAILED (the section is painted with no
  //   document at all) or it answered WITHOUT the row: the form of the open
  //   stays on the screen, painted from its own draft, and the row it edits
  //   is not there.  The guard was then SKIPPED - and a blank that nobody
  //   asked for went out as a NULL over the day of the row.
  //
  //   The id of the form is the promise of the interface: "this form is about
  //   THAT row".  The row may be gone - the day of the row may NOT be lost
  //   without the reader asking for it.  So every day is treated as a day
  //   that the row held: an untrusted blank is refused and a deliberate clear
  //   of the reader still saves the NULL.
  if (storedId !== null) {
    const storedDays = (storedDocument ?? Object.fromEntries(COMPLIANCE_DAYS.map((day) => [day, 'unknown']))) as unknown as Record<string, unknown>;

    refuseTheUntrustedBlanks(complianceBadInput, COMPLIANCE_DAYS, theDaysOfTheControls(form, COMPLIANCE_DAYS), storedDays);
  }
  const values = complianceValuesOf(form);
  const file = complianceFile ?? complianceFileOf(form);

  if (scope === COMPLIANCE_CREATE_SCOPE) {
    await saveComplianceRow(scope, values, file, button);

    return;
  }

  if (scope.startsWith(COMPLIANCE_EDIT_PREFIX)) {
    await saveComplianceMetadata(scope, scope.slice(COMPLIANCE_EDIT_PREFIX.length), values, button);

    return;
  }

  if (scope.startsWith(COMPLIANCE_REPLACE_PREFIX)) {
    await saveComplianceRow(scope, values, file, button);

    return;
  }

  if (scope.startsWith(COMPLIANCE_RETRY_PREFIX)) {
    await saveComplianceRetry(scope, scope.slice(COMPLIANCE_RETRY_PREFIX.length), file, button);
  }
}

/**
 * Opens the file of a document - the signed link is asked for on demand and
 * it lives in the screen that asked for it.
 *
 * @param documentId the document
 */
async function handleComplianceOpen(documentId: string): Promise<void> {
  if (writing) return;

  const row = complianceDocuments.find((document) => document.id === documentId);
  const objectName = typeof row?.object_name === 'string' ? row.object_name : '';

  if (objectName === '') return;

  const screen = takeScreenStamp();
  const userId = session?.user.id ?? null;
  let url: string;

  try {
    url = await signComplianceObject(objectName, SIGNED_URL_SECONDS);
  } catch (error) {
    if (session === null || session.user.id !== userId) return;
    if (screenMoved(screen)) return;

    complianceSectionMessage = wordsOfTheRefusal(error);

    await render();

    return;
  }

  // THE ANSWER THAT COMES LATE PAINTS NOTHING.
  if (session === null || session.user.id !== userId) return;
  if (screenMoved(screen)) return;

  // THE LINK HAS TO BE THE LINK OF THE OBJECT OF THE ROW.
  const refusal = signedUrlRefusal(url, { origin: originOfTheProject(), objectName });

  if (refusal !== null) {
    complianceSectionMessage = refusal;

    await render();

    return;
  }

  complianceLink = { documentId, url };

  // THE LINK HAS 60 SECONDS - and it leaves the screen when they are over.
  scheduleTheDropOfTheLink(complianceLink);

  await render();
}

/**
 * The rows of the documents of a transporter and the objects of its folder.
 */
interface ComplianceRead {
  /** The rows of the documents - in the order of the read. */
  documents: ComplianceDocumentRow[];
  /** The paths of the objects of the folder - null when the list failed. */
  objects: Set<string> | null;
  /** The words of the refusal of the list - null when it worked. */
  failure: string | null;
}

/**
 * Reads the documents of a transporter and the folder of them.
 *
 * A folder is listed only when the transporter has a row at all, and a list
 * that fails NEVER says that an upload is needed: the state of the files is
 * unknown and the words of Storage are shown.
 *
 * @param transporterId the id of the transporter
 * @returns the rows and the objects
 */
async function readTheComplianceDocuments(transporterId: string): Promise<ComplianceRead> {
  const documents = await fetchComplianceDocuments(transporterId);

  if (!shouldListTheFolder(documents)) {
    return { documents, objects: new Set<string>(), failure: null };
  }

  const folder = complianceFolderPrefix(transporterId);

  try {
    const objects = await listComplianceObjects(folder, objectPathOfEntry, listPageIsLast);

    return { documents, objects, failure: null };
  } catch (error) {
    return { documents, objects: null, failure: wordsOfTheRefusal(error) };
  }
}

/**
 * Paints the section of the documents into the holder of the screen.
 *
 * @param trucks  the trucks of the transporter
 * @param drivers the drivers of the transporter
 */
function paintTheSectionOfTheDocuments(
  trucks: TruckDetailRow[],
  drivers: DriverDetailRow[],
): void {
  const holder = document.querySelector(`[${COMPLIANCE_HOLDER}]`);

  if (holder === null) return;

  // THE LINK OF AN OPEN DOES NOT SURVIVE A PAINT - the address of a file
  // belongs to the screen that asked for it.
  if (complianceLinkPainted) dropTheLinkOfTheOpen();
  complianceLinkPainted = complianceLink !== null;

  const section = renderComplianceSection({
    role: profile?.role ?? null,
    documents: complianceDocuments,
    trucks,
    drivers,
    stateOf: (row) =>
      complianceFileState(typeof row.object_name === 'string' ? row.object_name : '', complianceObjects),
    sectionMessage: complianceListFailure ?? complianceSectionMessage,
    formMessage: complianceFormMessage,
    openForm: complianceFormOpen,
    draft: complianceDraft,
    touched: complianceTouched,
    file: complianceFile,
    link: complianceLink,
    onAdd: () => {
      openComplianceForm('create', null);
    },
    onEdit: (id) => {
      openComplianceForm('edit', id);
    },
    onReplace: (id) => {
      openComplianceForm('replace', id);
    },
    onRetry: (id) => {
      openComplianceForm('retry', id);
    },
    onOpen: (id) => {
      void handleComplianceOpen(id);
    },
    onCancel: handleComplianceCancel,
    onTyped: handleComplianceTyped,
    onFile: handleComplianceFile,
    isTheFormOfTheOpen: isTheFormOfTheUi6Open,
    onSave: (form, button) => {
      void handleComplianceSave(form, button);
    },
  });

  // E12 - the forms of the section carry the token of the open of NOW.
  stampTheUi6OpenToken(section);

  // THE DAYS OF THE FORM THAT IS OPEN ARE READ HERE - the section is replaced
  // and the control of the day is built again: the evidence of the day that
  // the reader typed in half is read BEFORE the old controls go away.
  captureTheOpenDaysBeforeTheyGo(holder);

  // THE COMMIT OF THE BROWSER - the section is replaced and the browser
  // commits the controls that go away: that commit is NOT the typing of the
  // reader and it may never throw the flag of the bad input away.
  painting = true;

  try {
    holder.replaceChildren(section);
  } finally {
    painting = false;
  }
}

/**
 * Tells the reader of a form of UI-6 that the form is refused.
 *
 * THE WORDS ARE PAINTED AT ONCE
 *   The press of Save is answered with the words of the refusal and not with
 *   a screen that is still on its way: the section of the documents is
 *   painted with the refusal of the reader before the paint of the screen
 *   that follows.
 *
 *   The section of the documents is the only part of the screen that the read
 *   of the documents paints: a screen that is painted again puts the section
 *   back to nothing until that read lands, and the words of the refusal would
 *   disappear for a moment - and a read that FAILED paints the section with
 *   the words of the failure of the storage: the refusal of the day must not
 *   hide behind the words of the storage.  The reader pressed Save and the
 *   words of the refusal are the answer of that press.
 *
 * @param scope the scope of the form of the reader
 * @param text  the words of the refusal
 */
async function sayThatTheFormOfComplianceIsRefused(scope: string, text: string): Promise<void> {
  complianceFormMessage = { scope, text };

  // THE WORDS ARE ON THE SCREEN AT ONCE - the section of the documents is
  // painted before the screen that follows.
  paintTheSectionOfTheDocuments(trucksOfTheScreen, driversOfTheScreen);

  await render();

  // THE SECTION IS PAINTED AGAIN - the screen that came has put an empty
  // holder where the section of the documents was: the section is painted at
  // once, so that the words of the refusal do not disappear while the read of
  // the documents is on its way.
  paintTheSectionOfTheDocuments(trucksOfTheScreen, driversOfTheScreen);
}

/**
 * Reads the documents of a transporter and paints the section of them.
 *
 * @param transporterId the id of the transporter
 * @param trucks        the trucks of the transporter
 * @param drivers       the drivers of the transporter
 * @param stamp         the stamp of the render
 * @param screen        the stamp of the screen
 */
async function paintTheComplianceSection(
  transporterId: string,
  trucks: TruckDetailRow[],
  drivers: DriverDetailRow[],
  stamp: RenderStamp,
  screen: ScreenStamp,
): Promise<void> {
  let read: ComplianceRead;

  try {
    read = await readTheComplianceDocuments(transporterId);
  } catch (error) {
    // THE ANSWER THAT COMES LATE PAINTS NOTHING.
    if (!isCurrent(stamp) || screenMoved(screen)) return;

    complianceDocuments = [];
    complianceObjects = null;
    complianceListFailure = wordsOfTheRefusal(error);

    paintTheSectionOfTheDocuments(trucks, drivers);

    return;
  }

  if (!isCurrent(stamp) || screenMoved(screen)) return;

  complianceDocuments = read.documents;
  complianceObjects = read.objects;
  complianceListFailure = read.failure;

  paintTheSectionOfTheDocuments(trucks, drivers);
}

// ---------------------------------------------------------------------------
// UI-7 - THE APPROVAL REQUESTS OF A TRANSPORTER
//
// THE SECTION
//   The requests live in a SECTION of the screen of the transporter, below
//   the compliance documents.  There is no route and no nav item of their
//   own: the reader opens a transporter and the requests are there.
//
// THE TOKEN OF THE OPEN
//   Every form of UI-7 carries the token of the open that opened it.  The
//   token moves on every open, on every throw-away, on every sign in - the
//   same user as well - and on every change of the role.  A form whose token
//   is old sends NOTHING: it may not write under a session that is not the
//   session of the open.
//
// THE WRITES
//   A write that is not made is NEVER silent: the reader is told, in the
//   words of D18, that nothing was saved.
//
// THE MONEY
//   No amount is read and no amount is written.  The payment schedule is
//   opaque text and it is shown as it is stored.
// ---------------------------------------------------------------------------

/** The token of the open of UI-7 - it moves on every open. */
let ui7OpenToken = 0;

/** The operation of the open form of the preparation - null when none is. */
let approvalCreateOpen: string | null = null;

/** The note that was typed - it lives in the memory of the tab. */
let approvalNoteDraft: string | null = null;

/** The id of the request of the open form of a decision - null when none is. */
let approvalDecisionOpen: string | null = null;

/** The rows of the requests of the transporter of the screen. */
let approvalRequests: ApprovalRow[] = [];

/** The exact words of a read that FAILED - null when the read was fine. */
let approvalReadError: string | null = null;

/** The words of a refusal of the section. */
let approvalMessage: string | null = null;

/** True when the reader that is on the screen just lost his interface. */
let theReaderJustLostTheInterface = false;

/** True when the page of no access comes after the paint that is on its way. */
let noAccessAfterThePaint = false;

/**
 * Takes the reader that just lost his interface to the page of no access.
 *
 * THE PAINT COMES FIRST
 *   The screen that is on the screen is painted and the page of no access
 *   comes after that paint - the screen of the detail of a transporter carries
 *   the forms of UI-7 and the reader that lost his interface must be able to
 *   see the form that he is trying to send and must be told that nothing was
 *   saved.
 *
 * THE FLAG IS TAKEN BY THE PAINT THAT OWNS IT
 *   The flag belongs to ONE paint of the detail of a transporter: the paint
 *   takes it when it starts and it decides with it - the success, the failure
 *   of the read and the row that is not there all of them end at the page of
 *   no access when the paint owes it, and the flag of the global is false
 *   when the paint is over.  The NEXT reader is therefore never bounced by
 *   the reader that is gone.
 *
 * @param owes whether this paint owes the navigation to the page of no access
 */
function takeTheReaderWithoutAccessToNoAccess(owes: boolean): void {
  if (!owes) return;

  navigate('/no-access');
}

/** The final step that waits for an answer - null when there is none. */
let approvalFinal: {
  id: string;
  operation: string;
  token: number;
  userId: string | null;
} | null = null;

/**
 * Moves the token of the open of UI-7.
 */
function moveTheUi7OpenToken(): void {
  ui7OpenToken += 1;
}

/**
 * Stamps the token of the open on the forms of UI-7 that are on the screen.
 *
 * @param node the node that was built
 */
function stampTheUi7OpenToken(node: HTMLElement): void {
  for (const form of node.querySelectorAll('form[data-form^="approval-"]')) {
    form.setAttribute('data-open-token', String(ui7OpenToken));
  }
}

/**
 * Whether the node carries the token of the open of NOW.
 *
 * @param node the node that was built
 * @returns true when the node is of the open of now
 */
function carriesTheUi7Token(node: HTMLElement): boolean {
  return node.getAttribute('data-open-token') === String(ui7OpenToken);
}

/**
 * Throws the forms of UI-7 away - NOTHING is written.
 *
 * THE POP-UP OF THE FINAL STEP STAYS
 *   It is thrown away by the PAINT: a paint that is on its way leaves it on
 *   the screen - the reader of the open that is gone may still close it -
 *   and a paint that lands takes it away, because its token is old.
 */
function clearUi7Forms(): void {
  moveTheUi7OpenToken();

  approvalCreateOpen = null;
  approvalNoteDraft = null;
  approvalDecisionOpen = null;
  approvalMessage = null;
  approvalFinal = null;

  // THE PENDING NAVIGATION TO THE PAGE OF NO ACCESS GOES AWAY WITH THE
  // FORMS - the reader that is gone takes his pending navigation with him and
  // the next reader may never be bounced by it.
  noAccessAfterThePaint = false;
}

/**
 * The id of the reader of now.
 *
 * @returns the id of the reader, or null when there is none
 */
function theIdOfTheReader(): string | null {
  return session === null ? null : session.user.id;
}

/**
 * Paints the section of the requests - and nothing else: no read, no write
 * and no await, so that a message may be shown while a paint is on its way.
 */
function paintTheSectionOfTheApprovals(): void {
  const holder = document.querySelector(`[${APPROVAL_HOLDER}]`);

  if (holder === null) return;

  const transporter = transporterOfTheScreen;

  if (transporter === null) return;

  const section = renderApprovalSection({
    transporter: {
      id: transporter.id,
      status: transporter.status ?? 'draft',
      payment_schedule: transporter.payment_schedule ?? null,
      payment_schedule_confirmed_by: transporter.payment_schedule_confirmed_by ?? null,
    },
    requests: approvalRequests,
    role: profile?.role ?? null,
    userId: theIdOfTheReader(),
    readError: approvalReadError,
    openCreate: approvalCreateOpen,
    draft: approvalNoteDraft,
    openDecision: approvalDecisionOpen,
    message: approvalMessage,
    isTheFormOfTheOpen: (form) => carriesTheUi7Token(form),
    onRequestCreate: handleApprovalCreateOpen,
    onCreateCancel: handleApprovalCreateCancel,
    onCreateTyped: handleApprovalCreateTyped,
    onCreateSave: handleApprovalCreateSave,
    onDecideOpen: handleApprovalDecisionOpen,
    onDecideCancel: handleApprovalDecisionCancel,
    onDecideSubmit: handleApprovalDecisionSubmit,
    onFinal: handleApprovalFinalOpen,
  });

  stampTheUi7OpenToken(section);

  holder.replaceChildren(section);
}

/**
 * Shows the words of a refusal of the section - the reader is told that
 * nothing was saved.
 *
 * @param text the words
 */
function paintTheUi7MessageNow(text: string): void {
  approvalMessage = text;

  paintTheSectionOfTheApprovals();
}

/**
 * Reads the requests of the transporter and paints the section of them.
 *
 * @param transporterId the id of the transporter
 * @param stamp         the stamp of the render
 * @param screen        the stamp of the screen
 */
async function paintTheApprovalSection(
  transporterId: string,
  stamp: RenderStamp,
  screen: ScreenStamp,
): Promise<void> {
  let rows: ApprovalRow[] = [];
  let failure: string | null = null;

  try {
    rows = await fetchApprovalRequests(transporterId);
  } catch (error) {
    failure = wordsOfTheRefusalOfUi7(error);
  }

  // THE ANSWER THAT COMES LATE PAINTS NOTHING.
  if (!isCurrent(stamp) || screenMoved(screen)) return;

  approvalRequests = rows;
  approvalReadError = failure;

  paintTheSectionOfTheApprovals();
}

/**
 * The reader asks for the form of the preparation of a request.
 *
 * THE DRAFT IS EMPTY
 *   Every preparation is a preparation of its own: the note that was typed in
 *   an open that is over - a form that was cancelled, a form of a reader that
 *   is gone - is not the note of this one.  The draft lives in the memory of
 *   the tab and a redraw of the SAME reader keeps it - but a NEW preparation
 *   starts empty.
 *
 * @param operation the operation of the request
 */
function handleApprovalCreateOpen(operation: string): void {
  if (writing) return;

  // THE FORM IS AN OPEN - the token moves on with it.
  moveTheUi7OpenToken();

  approvalCreateOpen = operation;
  approvalDecisionOpen = null;
  approvalNoteDraft = null;
  approvalMessage = null;

  void render();
}

/**
 * The reader throws the form of the preparation away - NOTHING is written.
 */
function handleApprovalCreateCancel(): void {
  if (writing) return;

  moveTheUi7OpenToken();

  approvalCreateOpen = null;
  approvalNoteDraft = null;
  approvalMessage = null;

  void render();
}

/**
 * The typing of the reader in the form of the preparation - the note lives in
 * the memory of the tab, so that a redraw of the same reader keeps it.
 *
 * @param note the note that was typed
 */
function handleApprovalCreateTyped(note: string): void {
  approvalNoteDraft = note;
}

/**
 * The reader sends the form of the preparation.
 *
 * THE TARGET-STATE GATE
 *   The target of the request is read AGAIN before the request is made: the
 *   preparation acts on what the database says NOW and not on what the screen
 *   said when the form was opened.  A transporter that is approved already and
 *   a schedule that is confirmed already get NO request at all - the reader is
 *   told the words of D18 and NOTHING is sent.
 *
 * @param note    the note that was typed
 * @param form    the form that was sent
 * @param button  the button that saved the form
 * @param userId  the id of the reader of the open
 */
async function handleApprovalCreateSave(
  note: string,
  form: HTMLFormElement,
  button: HTMLButtonElement,
  userId: string | null,
): Promise<void> {
  if (writing) return;

  // THE FORM IS OF AN OPEN THAT IS GONE - it sends NOTHING.  The reader is
  // told: a write that is not made is never silent.
  if (!carriesTheUi7Token(form)) {
    if (userId === theIdOfTheReader()) paintTheUi7MessageNow(APPROVAL_ACTION_GONE);

    return;
  }

  const operation = approvalCreateOpen;

  if (operation === null) return;

  const role = profile?.role ?? null;

  if (!canCreateApprovals(role)) {
    paintTheUi7MessageNow(APPROVAL_ROLE_REFUSAL);

    return;
  }

  const transporter = transporterOfTheScreen;

  if (transporter === null) return;

  const token = ui7OpenToken;

  const writeToken = acquireWriting();
  approvalMessage = null;

  // THE CONTROLS OF THE FORM ARE HELD - the note, the Save and the Cancel
  // are of no use while the write of THIS form is on its way: the note that is
  // typed after the Save is not the note that is sent, the second Save is a
  // second request and the Cancel of a save that is on its way cancels
  // nothing at all.
  //
  // THE HOLD COVERS THE WHOLE WRITE - the read that comes first AND the
  // write itself - and it is given back by the one finally below, whatever
  // the write ends in.
  const releaseTheControls = holdTheControlsOfTheForm(button);

  try {
    // THE READ OF THE TARGET THAT COMES FIRST - the target may be done
    // already and the screen does not know it.
    let fresh: TransporterDetailRow | null = null;
    let failure: string | null = null;

    try {
      fresh = await fetchTransporter(transporter.id);
    } catch (error) {
      failure = wordsOfTheRefusalOfUi7(error);
    }

    // THE ANSWER THAT COMES LATE PAINTS NOTHING.
    if (token !== ui7OpenToken) return;

    if (failure !== null) {
      paintTheUi7MessageNow(failure);

      return;
    }

    // THE TARGET IS ALREADY DONE - the request is NOT made and NOTHING is
    // sent.
    if (
      fresh === null ||
      theTargetIsAlreadyDone(operation, {
        status: fresh.status ?? 'draft',
        payment_schedule_confirmed_by: fresh.payment_schedule_confirmed_by ?? null,
      })
    ) {
      paintTheUi7MessageNow(APPROVAL_ACTION_GONE);

      return;
    }

    const result = await createApprovalRequest(
      approvalInsert(transporter.id, operation as ApprovalOperation, note),
    );

    // THE ANSWER THAT COMES LATE PAINTS NOTHING.
    if (token !== ui7OpenToken) return;

    if (!result.ok) {
      paintTheUi7MessageNow(result.message ?? NO_CHANGE);

      return;
    }

    approvalCreateOpen = null;
    approvalNoteDraft = null;

    void render();
  } finally {
    releaseWriting(writeToken);

    releaseTheControls();
  }
}

/**
 * The reader asks for the form of the decision of a request.
 *
 * @param id the id of the request
 */
function handleApprovalDecisionOpen(id: string): void {
  if (writing) return;

  moveTheUi7OpenToken();

  approvalDecisionOpen = id;
  approvalCreateOpen = null;
  approvalMessage = null;

  void render();
}

/**
 * The reader throws the form of a decision away - NOTHING is written.
 */
function handleApprovalDecisionCancel(): void {
  if (writing) return;

  moveTheUi7OpenToken();

  approvalDecisionOpen = null;
  approvalMessage = null;

  void render();
}

/**
 * The reader sends the form of the decision of a request.
 *
 * @param id       the id of the request
 * @param decision the decision of the reader
 * @param form     the form that was sent
 * @param userId   the id of the reader of the open
 */
async function handleApprovalDecisionSubmit(
  id: string,
  decision: 'approved' | 'rejected',
  form: HTMLFormElement,
  userId: string | null,
): Promise<void> {
  if (writing) return;

  // THE FORM IS OF AN OPEN THAT IS GONE - it sends NOTHING.
  if (!carriesTheUi7Token(form)) {
    if (userId === theIdOfTheReader()) paintTheUi7MessageNow(APPROVAL_ACTION_GONE);

    return;
  }

  const role = profile?.role ?? null;
  const row = approvalRequests.find((one) => one.id === id) ?? null;

  if (row === null || !mayDecideRequest(row, theIdOfTheReader() ?? '', role)) {
    paintTheUi7MessageNow(APPROVAL_ACTION_GONE);

    return;
  }

  const token = ui7OpenToken;

  const writeToken = acquireWriting();
  approvalMessage = null;

  // THE LOCK OF THE WRITE IS GIVEN BACK - the write may fail and it may fail
  // with a fetch that is refused: the lock goes back in every case.
  let result: WriteResult;

  try {
    result = await decideApprovalRequest(id, approvalDecision(decision));
  } finally {
    releaseWriting(writeToken);
  }

  // THE ANSWER THAT COMES LATE PAINTS NOTHING.
  if (token !== ui7OpenToken) return;

  if (!result.ok) {
    paintTheUi7MessageNow(result.message ?? NO_CHANGE);

    return;
  }

  // THE DECISION IS DONE - the form of the decision is closed and the token of
  // the open moves BEFORE the paint that follows: the form that is still on
  // the screen is a form of an open that is gone and a second Approve of it
  // sends NO second PATCH.
  approvalDecisionOpen = null;

  moveTheUi7OpenToken();

  void render();
}

/**
 * The reader asks for the final step of a request.
 *
 * @param id        the id of the request
 * @param operation the operation of the request
 */
async function handleApprovalFinalOpen(id: string, operation: string): Promise<void> {
  if (writing) return;

  const role = profile?.role ?? null;
  const callerId = theIdOfTheReader();
  const transporter = transporterOfTheScreen;

  if (transporter === null || callerId === null) return;

  const row = approvalRequests.find((one) => one.id === id) ?? null;

  if (row === null) return;

  if (
    !mayFinaliseRequest(
      approvalRequests,
      row,
      callerId,
      role,
      operation,
      {
        status: transporter.status ?? 'draft',
        payment_schedule_confirmed_by: transporter.payment_schedule_confirmed_by,
      },
    )
  ) {
    paintTheUi7MessageNow(APPROVAL_ACTION_GONE);

    return;
  }

  // THE POP-UP IS AN OPEN - the token moves on with it: a form that was on
  // the screen before this open may never write.
  moveTheUi7OpenToken();

  const token = ui7OpenToken;

  const wording =
    operation === 'payment_schedule_confirmation'
      ? CONFIRM_SCHEDULE_DIALOG
      : APPROVE_TRANSPORTER_DIALOG;

  // THE SCHEDULE IS OPAQUE TEXT - it is shown as it is stored and it is never
  // parsed and never summed.
  const detail =
    operation === 'payment_schedule_confirmation'
      ? transporter.payment_schedule ?? '-'
      : null;

  const confirm = openActionConfirm(wording, detail);

  confirm.dialog.setAttribute('data-open-token', String(token));

  approvalFinal = { id, operation, token, userId: callerId };

  const yes = await confirm.answered;

  if (approvalFinal !== null && approvalFinal.id === id) approvalFinal = null;

  if (!yes) return;

  await handleApprovalFinalWrite(id, operation, token, callerId);
}

/**
 * The final step of a request - the read that comes first, the write that
 * comes second.
 *
 * @param id        the id of the request
 * @param operation the operation of the request
 * @param token     the token of the open that opened the final step
 * @param callerId  the id of the caller
 */
async function handleApprovalFinalWrite(
  id: string,
  operation: string,
  token: number,
  callerId: string,
): Promise<void> {
  // THE OPEN THAT OPENED THE FINAL STEP IS GONE - it writes NOTHING.
  if (token !== ui7OpenToken) {
    if (callerId === theIdOfTheReader()) paintTheUi7MessageNow(APPROVAL_ACTION_GONE);

    return;
  }

  const transporter = transporterOfTheScreen;

  if (transporter === null) return;

  // THE READ THAT COMES FIRST - the rows of the requests and the transporter
  // are asked for AGAIN, so that the final step acts on what the database
  // says NOW and not on what the screen said when it was opened.
  let freshRequests: ApprovalRow[] = [];
  let freshTransporter: TransporterDetailRow | null = null;

  try {
    [freshRequests, freshTransporter] = await Promise.all([
      fetchApprovalRequests(transporter.id),
      fetchTransporter(transporter.id),
    ]);
  } catch (error) {
    if (token !== ui7OpenToken) return;

    // THE WORDS OF THE ERROR OF THE SERVER - and not the words of the storage.
    paintTheUi7MessageNow(wordsOfTheRefusalOfUi7(error));

    return;
  }

  // THE OPEN THAT OPENED THE FINAL STEP IS GONE - it writes NOTHING.
  if (token !== ui7OpenToken) {
    if (callerId === theIdOfTheReader()) paintTheUi7MessageNow(APPROVAL_ACTION_GONE);

    return;
  }

  const role = profile?.role ?? null;
  const row = freshRequests.find((one) => one.id === id) ?? null;

  if (row === null || freshTransporter === null) {
    paintTheUi7MessageNow(APPROVAL_ACTION_GONE);

    return;
  }

  if (
    !mayFinaliseRequest(
      freshRequests,
      row,
      callerId,
      role,
      operation,
      {
        status: freshTransporter.status ?? 'draft',
        payment_schedule_confirmed_by: freshTransporter.payment_schedule_confirmed_by,
      },
    )
  ) {
    paintTheUi7MessageNow(APPROVAL_ACTION_GONE);

    return;
  }

  const writeToken = acquireWriting();
  approvalMessage = null;

  // THE LOCK OF THE WRITE IS GIVEN BACK - the write may fail and it may fail
  // with a fetch that is refused: the lock goes back in every case.
  let result: WriteResult;

  try {
    result =
      operation === 'payment_schedule_confirmation'
        ? await confirmPaymentSchedule(freshTransporter.id, callerId)
        : await approveTransporter(freshTransporter.id);
  } finally {
    releaseWriting(writeToken);
  }

  // THE ANSWER THAT COMES LATE PAINTS NOTHING.
  if (token !== ui7OpenToken) return;

  if (!result.ok) {
    paintTheUi7MessageNow(result.message ?? NO_CHANGE);

    return;
  }

  void render();
}

/**
 * Opens the form of a new transporter.
 */
function handleTransporterCreateOpen(): void {
  if (writing) return;

  // THE FORM IS AN OPEN - the token moves on with it: a form that was on the
  // screen before this open may never write.
  ui5OpenToken += 1;

  creatingTransporter = true;
  transporterCreateValues = null;
  transporterCreateTouched = new Set<string>();
  ui5Message = null;

  void render();
}

/**
 * Throws the form of a new transporter away - NOTHING is written.
 */
function handleTransporterCreateCancel(): void {
  if (writing) return;

  // THE TOKEN MOVES ON - the form that is still on the screen belongs to a
  // paint that is over: its save writes NOTHING.
  ui5OpenToken += 1;

  creatingTransporter = false;
  transporterCreateValues = null;
  transporterCreateTouched = new Set<string>();
  ui5Message = null;

  void render();
}

/**
 * The typing of the reader in the form of a new transporter.
 *
 * @param values  the values of the form
 * @param touched the fields that the reader typed in
 */
function handleTransporterCreateTyped(values: TransporterValues, touched: Set<string>): void {
  transporterCreateValues = values;
  transporterCreateTouched = touched;

  // THE FORM IS ARMED AGAIN - the reader changed something in it.
  submittedFormsOfUi5.delete(TRANSPORTER_CREATE_SCOPE);
}

/**
 * Saves the form of a new transporter.
 *
 * @param values the values of the form
 * @param button the button that saves
 */
async function handleTransporterCreateSave(
  values: TransporterValues,
  button: HTMLButtonElement,
): Promise<void> {
  if (writing) return;

  // THE FORM OF THE TOKEN OF NOW - a form that belongs to a paint that is over
  // writes NOTHING: not under the reader who left it and not under the next.
  // And the reader of the form that is still on the screen is TOLD that
  // nothing was saved.
  if (!isTheFormOfTheUi5OpenToken(button)) {
    sayThatNothingWasSaved(button);

    return;
  }

  // THE FORM OF THE SCREEN - a form that was thrown away writes NOTHING, not
  // even when the token of the paint that is on the screen is the token of now.
  if (!creatingTransporter) {
    sayThatNothingWasSaved(button);

    return;
  }

  // THE ROLE OF NOW MAY WRITE - a role that went down while the form was open
  // writes NOTHING, whatever the form of the screen is.
  if (!canWriteTransporters(profile?.role ?? null)) return;

  // THE CONTROLS OF THE FORM WAIT - the write of THIS form is in flight: what
  // is typed in it now would never be sent and the form closes when the write
  // is saved.  The controls come back when the form stays open.
  const releaseTheForm = holdTheControlsOfTheForm(button);

  const writeToken = acquireWriting();

  const stamp = takeScreenStamp();

  try {
    // THE NAME OF THE TRANSPORTER - the rule of the client, refused here in
    // front of the reader: NOTHING is written.
    const refusal = validateTransporter(values);

    if (refusal !== null) {
      ui5Message = { scope: TRANSPORTER_CREATE_SCOPE, text: refusal };

      await render();

      return;
    }

    // THE WRITE THAT WENT OUT IS NOT SENT AGAIN.
    if (submittedFormsOfUi5.has(TRANSPORTER_CREATE_SCOPE)) {
      await render();

      return;
    }

    submittedFormsOfUi5.add(TRANSPORTER_CREATE_SCOPE);

    // THE MESSAGE OF THE FORM IS EMPTY - the refusal of the last write goes
    // away with the write that goes out now.  IT IS NOT EMPTYED BEFORE THE
    // BRANCH ABOVE: a second save of a form whose write was refused keeps the
    // words of the server.
    ui5Message = null;

    const result = await insertTransporter(transporterInsert(values));

    // The user may have signed out while the write was on its way.
    if (session === null) return;

    // THE ANSWER THAT COMES LATE PAINTS NOTHING - the reader is on another
    // page or in another session.  The write that was sent is neither
    // cancelled nor retried.
    if (screenMoved(stamp)) {
      void render();

      return;
    }

    if (!result.ok) {
      // The refusal of the server, unchanged, and the form keeps every value
      // that was typed.
      ui5Message = { scope: TRANSPORTER_CREATE_SCOPE, text: result.message ?? NO_CHANGE };

      await render();

      return;
    }

    const id = typeof result.row?.id === 'string' ? result.row.id : null;

    if (id === null) {
      ui5Message = { scope: TRANSPORTER_CREATE_SCOPE, text: NO_CHANGE };

      await render();

      return;
    }

    // THE TRANSPORTER WAS MADE - the draft of the form goes with it.
    creatingTransporter = false;
    transporterCreateValues = null;
    transporterCreateTouched = new Set<string>();

    // THE SCREEN OPENS THE TRANSPORTER THAT THE DATABASE MADE - the page of
    // the transporter reads it again from the server.
    await openTheTransporter(id);
  } finally {
    releaseWriting(writeToken);
    releaseTheForm();
  }
}

/**
 * Opens the form of the edit of the transporter.
 */
function handleTransporterEditOpen(): void {
  if (writing) return;

  // THE FORM IS AN OPEN - the token moves on with it: a form that was on the
  // screen before this open may never write.
  ui5OpenToken += 1;

  editingTransporter = true;
  transporterEditValues = null;
  transporterEditTouched = new Set<string>();
  ui5Message = null;

  void render();
}

/**
 * Throws the form of the edit of the transporter away - NOTHING is written.
 */
function handleTransporterEditCancel(): void {
  if (writing) return;

  // THE TOKEN MOVES ON - the form that is still on the screen belongs to a
  // paint that is over: its save writes NOTHING.
  ui5OpenToken += 1;

  editingTransporter = false;
  transporterEditValues = null;
  transporterEditTouched = new Set<string>();
  ui5Message = null;

  void render();
}

/**
 * The typing of the reader in the form of the edit of the transporter.
 *
 * @param values  the values of the form
 * @param touched the fields that the reader typed in
 */
function handleTransporterEditTyped(values: TransporterValues, touched: Set<string>): void {
  transporterEditValues = values;
  transporterEditTouched = touched;

  // THE FORM IS ARMED AGAIN - the reader changed something in it.
  submittedFormsOfUi5.delete(TRANSPORTER_EDIT_SCOPE);
}

/**
 * Saves the form of the edit of the transporter.
 *
 * @param values the values of the form
 * @param button the button that saves
 */
async function handleTransporterEditSave(
  values: TransporterValues,
  button: HTMLButtonElement,
): Promise<void> {
  if (writing) return;

  // THE FORM OF THE TOKEN OF NOW - a form that belongs to a paint that is over
  // writes NOTHING: not under the reader who left it and not under the next.
  // And the reader of the form that is still on the screen is TOLD that
  // nothing was saved.
  if (!isTheFormOfTheUi5OpenToken(button)) {
    sayThatNothingWasSaved(button);

    return;
  }

  // THE FORM OF THE SCREEN - a form that was thrown away writes NOTHING, not
  // even when the token of the paint that is on the screen is the token of now.
  if (!editingTransporter) {
    sayThatNothingWasSaved(button);

    return;
  }

  // THE ROLE OF NOW MAY WRITE - a role that went down while the form was open
  // writes NOTHING, whatever the form of the screen is.
  if (!canWriteTransporters(profile?.role ?? null)) return;

  // THE CONTROLS OF THE FORM WAIT - the write of THIS form is in flight: what
  // is typed in it now would never be sent and the form closes when the write
  // is saved.  The controls come back when the form stays open.
  const releaseTheForm = holdTheControlsOfTheForm(button);

  const writeToken = acquireWriting();

  const stamp = takeScreenStamp();

  try {
    const refusal = validateTransporter(values);

    if (refusal !== null) {
      ui5Message = { scope: TRANSPORTER_EDIT_SCOPE, text: refusal };

      await render();

      return;
    }

    // THE BODY CARRIES THE FIELDS THAT THE READER TOUCHED - a field that was
    // not touched is ABSENT from the body and not a NULL.
    const body = transporterUpdate(values, transporterEditTouched);

    if (Object.keys(body).length === 0) {
      ui5Message = { scope: TRANSPORTER_EDIT_SCOPE, text: NO_CHANGE };

      await render();

      return;
    }

    // THE WRITE THAT WENT OUT IS NOT SENT AGAIN.
    if (submittedFormsOfUi5.has(TRANSPORTER_EDIT_SCOPE)) {
      await render();

      return;
    }

    submittedFormsOfUi5.add(TRANSPORTER_EDIT_SCOPE);

    // THE MESSAGE OF THE FORM IS EMPTY - the refusal of the last write goes
    // away with the write that goes out now.  IT IS NOT EMPTYED BEFORE THE
    // BRANCH ABOVE: a second save of a form whose write was refused keeps the
    // words of the server.
    ui5Message = null;

    const transporterId = transporterOfTheScreen?.id ?? '';
    const result = await updateTransporter(transporterId, body);

    if (session === null) return;

    if (screenMoved(stamp)) {
      void render();

      return;
    }

    if (!result.ok) {
      ui5Message = { scope: TRANSPORTER_EDIT_SCOPE, text: result.message ?? NO_CHANGE };

      await render();

      return;
    }

    // THE EDIT WAS SAVED - the form closes and the draft goes with it.
    editingTransporter = false;
    transporterEditValues = null;
    transporterEditTouched = new Set<string>();

    // THE READ AGAIN - the screen shows what the server has now.
    await render();
  } finally {
    releaseWriting(writeToken);
    releaseTheForm();
  }
}

/**
 * Opens the form of a new truck.
 */
function handleTruckAdd(): void {
  if (writing) return;

  // THE FORM IS AN OPEN - the token moves on with it: a form that was on the
  // screen before this open may never write.
  ui5OpenToken += 1;

  truckForm = { scope: TRUCK_CREATE_SCOPE, id: null };
  truckValues = null;
  truckTouched = new Set<string>();

  // THE FLAGS OF THE DAYS GO WITH THE FORM - a form that is not open has no
  // day that was typed in half.
  forgetTheDaysOfAForm(truckBadInput);
  ui5Message = null;

  void render();
}

/**
 * Opens the form of the edit of a truck.
 *
 * @param truckId the id of the truck
 */
function handleTruckEdit(truckId: string): void {
  if (writing) return;

  // THE FORM IS AN OPEN - the token moves on with it: a form that was on the
  // screen before this open may never write.
  ui5OpenToken += 1;

  truckForm = { scope: truckEditScope(truckId), id: truckId };
  truckValues = null;
  truckTouched = new Set<string>();

  // THE FLAGS OF THE DAYS GO WITH THE FORM - a form that is not open has no
  // day that was typed in half.
  forgetTheDaysOfAForm(truckBadInput);
  ui5Message = null;

  void render();
}

/**
 * Throws the form of a truck away - NOTHING is written.
 */
function handleTruckCancel(): void {
  if (writing) return;

  // THE TOKEN MOVES ON - the form that is still on the screen belongs to a
  // paint that is over: its save writes NOTHING and it never creates a truck.
  ui5OpenToken += 1;

  truckForm = null;
  truckValues = null;
  truckTouched = new Set<string>();

  // THE FLAGS OF THE DAYS GO WITH THE FORM - a form that is closed has no day
  // that was typed in half.
  forgetTheDaysOfAForm(truckBadInput);
  ui5Message = null;

  void render();
}

/**
 * The typing of the reader in the form of a truck.
 *
 * @param values  the values of the form
 * @param touched the fields that the reader typed in
 * @param field   the field that was typed in
 * @param badInput the flag of the browser of that control
 * @param value   the value of the control of that field
 * @param trusted whether the event carries the evidence of a deliberate clear
 */
function handleTruckTyped(
  values: TruckValues,
  touched: Set<string>,
  field: string,
  badInput = false,
  value = '',
  trusted = false,
): void {
  // THE COMMIT OF THE BROWSER - the page was replaced and the browser wrote a
  // whole day back into the control that went away.  That is NOT the typing of
  // the reader and it may never throw the flag of the bad input away.
  if (painting) return;

  truckValues = values;
  truckTouched = touched;

  // THE FLAG OF THE DAY - it belongs to THAT day.
  rememberTheBadInput(truckBadInput, TRUCK_DAYS, field, value, badInput, trusted);

  // THE FORM IS ARMED AGAIN - the reader changed something in it.
  submittedFormsOfUi5.delete(truckForm?.scope ?? TRUCK_CREATE_SCOPE);
}

/**
 * Saves the form of a truck.
 *
 * @param values the values of the form
 * @param button the button that saves
 */
async function handleTruckSave(values: TruckValues, button: HTMLButtonElement): Promise<void> {
  if (writing) return;

  // THE FORM OF THE TOKEN OF NOW - a form that belongs to a paint that is over
  // writes NOTHING: not under the reader who left it and not under the next.
  // And the reader of the form that is still on the screen is TOLD that
  // nothing was saved.
  if (!isTheFormOfTheUi5OpenToken(button)) {
    sayThatNothingWasSaved(button);

    return;
  }

  // THE FORM OF THE SCREEN - a form that was thrown away writes NOTHING: the
  // edit of a truck that was cancelled may NEVER create a second truck.
  if (truckForm === null) {
    sayThatNothingWasSaved(button);

    return;
  }

  // THE ROLE OF NOW MAY WRITE - a role that went down while the form was open
  // writes NOTHING, whatever the form of the screen is.
  if (!canWriteTransporters(profile?.role ?? null)) return;

  // THE CONTROLS OF THE FORM WAIT - the write of THIS form is in flight: what
  // is typed in it now would never be sent and the form closes when the write
  // is saved.  The controls come back when the form stays open.
  const releaseTheForm = holdTheControlsOfTheForm(button);

  const writeToken = acquireWriting();

  const stamp = takeScreenStamp();

  const scope = truckForm?.scope ?? TRUCK_CREATE_SCOPE;
  const truckId = truckForm?.id ?? null;

  try {
    // THE READING OF THE DAYS - the reader may type half of a day into an
    // EMPTY control and the browser fires NO input event for it: the evidence
    // of the day is read HERE, before the first branch that may paint.
    captureTheBadInputOfTheDays(button, TRUCK_DAYS, truckBadInput);

    const storedTruck = truckId === null ? null : (trucksOfTheScreen.find((row) => row.id === truckId) ?? null);

    // THE FORM THAT HAS AN ID IS ABOUT THAT ROW - and the guard of the day of
    // the database compares the blank of the reader with the day of the ROW.
    //
    // THE ROW IS NOT THERE ANY MORE
    //   The read of the trucks answered WITHOUT the row: the row leaves the
    //   table and the form of the open stays on the screen, painted from its
    //   own draft.  The guard was then SKIPPED - and a blank that nobody
    //   asked for went out as a NULL over the day of the row.
    //
    //   The id of the form is the promise of the interface: "this form is about
    //   THAT row".  The row may be gone - the day of the row may NOT be lost
    //   without the reader asking for it.  So every day is treated as a day
    //   that the row held: an untrusted blank is refused and a deliberate clear
    //   of the reader still saves the NULL.
    if (truckId !== null && button.form !== null) {
      const storedDays = (storedTruck ?? Object.fromEntries(TRUCK_DAYS.map((day) => [day, 'unknown']))) as unknown as Record<string, unknown>;

      refuseTheUntrustedBlanks(truckBadInput, TRUCK_DAYS, theDaysOfTheControls(button.form, TRUCK_DAYS), storedDays);
    }

    // THE REGISTRATION AND THE POLICY NUMBER - the rules of the client,
    // refused here in front of the reader: NOTHING is written.
    const refusal = validateTruck(values);

    if (refusal !== null) {
      ui5Message = { scope, text: refusal };

      await render();

      return;
    }

    // THE DAY THAT WAS TYPED IN HALF - a day that was cleared on purpose is a
    // NULL and a day that was typed in half is refused here.
    //
    //   THE NATIVE DAY CONTROL - the control of a day is a native date
    //   control and the BROWSER itself knows that its value is a day that is
    //   not a day: the value of such a control is empty and its flag of
    //   badInput is raised.  The reader may not type half of a day and the
    //   interface says so in front of him.
    //
    //   THE FLAG OF THE DRAFT - the paint of the form builds the control again
    //   and the control that comes has NO bad input any more: the day that was
    //   typed in half is therefore kept in the draft of the form and the Save
    //   looks at it.  A second Save of a day that was typed in half is refused
    //   AGAIN and NOTHING goes out.
    if (
      truckBadInput.size > 0 ||
      aControlIsInBadInput(button, ['git_expiry', 'git_contingent_expiry']) ||
      aDayIsNotADay([values.git_expiry, values.git_contingent_expiry])
    ) {
      ui5Message = { scope, text: DAY_REFUSAL };

      await render();

      return;
    }

    // THE WRITE THAT WENT OUT IS NOT SENT AGAIN.
    if (submittedFormsOfUi5.has(scope)) {
      await render();

      return;
    }

    submittedFormsOfUi5.add(scope);

    // THE MESSAGE OF THE FORM IS EMPTY - the refusal of the last write goes
    // away with the write that goes out now.  IT IS NOT EMPTYED BEFORE THE
    // BRANCH ABOVE: a second save of a form whose write was refused keeps the
    // words of the server.
    ui5Message = null;

    const transporterId = transporterOfTheScreen?.id ?? '';

    // A NEW TRUCK carries the transporter and every field of the business; an
    // edit carries ONLY the fields that the reader touched and NEVER the
    // transporter.
    const body =
      truckId === null ? truckInsert(transporterId, values) : truckUpdate(values, truckTouched);

    if (truckId !== null && Object.keys(body).length === 0) {
      ui5Message = { scope, text: NO_CHANGE };

      await render();

      return;
    }

    const result = truckId === null ? await insertTruck(body) : await updateTruck(truckId, body);

    if (session === null) return;

    if (screenMoved(stamp)) {
      void render();

      return;
    }

    if (!result.ok) {
      ui5Message = { scope, text: result.message ?? NO_CHANGE };

      await render();

      return;
    }

    // THE TRUCK WAS WRITTEN - the form closes and the draft goes with it.
    truckForm = null;
    truckValues = null;
    truckTouched = new Set<string>();
    forgetTheDaysOfAForm(truckBadInput);

    // THE READ AGAIN - the screen shows what the server has now.
    await render();
  } finally {
    releaseWriting(writeToken);
    releaseTheForm();
  }
}

/**
 * Opens the form of a new driver.
 */
function handleDriverAdd(): void {
  if (writing) return;

  // THE FORM IS AN OPEN - the token moves on with it: a form that was on the
  // screen before this open may never write.
  ui5OpenToken += 1;

  driverForm = { scope: DRIVER_CREATE_SCOPE, id: null };
  driverValues = null;
  driverTouched = new Set<string>();

  // THE FLAGS OF THE DAYS GO WITH THE FORM - a form that is not open has no
  // day that was typed in half.
  forgetTheDaysOfAForm(driverBadInput);
  ui5Message = null;

  void render();
}

/**
 * Opens the form of the edit of a driver.
 *
 * @param driverId the id of the driver
 */
function handleDriverEdit(driverId: string): void {
  if (writing) return;

  // THE FORM IS AN OPEN - the token moves on with it: a form that was on the
  // screen before this open may never write.
  ui5OpenToken += 1;

  driverForm = { scope: driverEditScope(driverId), id: driverId };
  driverValues = null;
  driverTouched = new Set<string>();

  // THE FLAGS OF THE DAYS GO WITH THE FORM - a form that is not open has no
  // day that was typed in half.
  forgetTheDaysOfAForm(driverBadInput);
  ui5Message = null;

  void render();
}

/**
 * Throws the form of a driver away - NOTHING is written.
 */
function handleDriverCancel(): void {
  if (writing) return;

  // THE TOKEN MOVES ON - the form that is still on the screen belongs to a
  // paint that is over: its save writes NOTHING and it never creates a driver.
  ui5OpenToken += 1;

  driverForm = null;
  driverValues = null;
  driverTouched = new Set<string>();

  // THE FLAGS OF THE DAYS GO WITH THE FORM - a form that is closed has no day
  // that was typed in half.
  forgetTheDaysOfAForm(driverBadInput);
  ui5Message = null;

  void render();
}

/**
 * The typing of the reader in the form of a driver.
 *
 * @param values  the values of the form
 * @param touched the fields that the reader typed in
 * @param field   the field that was typed in
 * @param badInput the flag of the browser of that control
 * @param value   the value of the control of that field
 * @param trusted whether the event carries the evidence of a deliberate clear
 */
function handleDriverTyped(
  values: DriverValues,
  touched: Set<string>,
  field: string,
  badInput = false,
  value = '',
  trusted = false,
): void {
  // THE COMMIT OF THE BROWSER - the page was replaced and the browser wrote a
  // whole day back into the control that went away.  That is NOT the typing of
  // the reader and it may never throw the flag of the bad input away.
  if (painting) return;

  driverValues = values;
  driverTouched = touched;

  // THE FLAG OF THE DAY - it belongs to THAT day.
  rememberTheBadInput(driverBadInput, DRIVER_DAYS, field, value, badInput, trusted);

  // THE FORM IS ARMED AGAIN - the reader changed something in it.
  submittedFormsOfUi5.delete(driverForm?.scope ?? DRIVER_CREATE_SCOPE);
}

/**
 * Saves the form of a driver.
 *
 * @param values the values of the form
 * @param button the button that saves
 */
async function handleDriverSave(values: DriverValues, button: HTMLButtonElement): Promise<void> {
  if (writing) return;

  // THE FORM OF THE TOKEN OF NOW - a form that belongs to a paint that is over
  // writes NOTHING: not under the reader who left it and not under the next.
  // And the reader of the form that is still on the screen is TOLD that
  // nothing was saved.
  if (!isTheFormOfTheUi5OpenToken(button)) {
    sayThatNothingWasSaved(button);

    return;
  }

  // THE FORM OF THE SCREEN - a form that was thrown away writes NOTHING: the
  // edit of a driver that was cancelled may NEVER create a second driver.
  if (driverForm === null) {
    sayThatNothingWasSaved(button);

    return;
  }

  // THE ROLE OF NOW MAY WRITE - a role that went down while the form was open
  // writes NOTHING, whatever the form of the screen is.
  if (!canWriteTransporters(profile?.role ?? null)) return;

  // THE CONTROLS OF THE FORM WAIT - the write of THIS form is in flight: what
  // is typed in it now would never be sent and the form closes when the write
  // is saved.  The controls come back when the form stays open.
  const releaseTheForm = holdTheControlsOfTheForm(button);

  const writeToken = acquireWriting();

  const stamp = takeScreenStamp();

  const scope = driverForm?.scope ?? DRIVER_CREATE_SCOPE;
  const driverId = driverForm?.id ?? null;

  try {
    // THE READING OF THE DAYS - the reader may type half of a day into an
    // EMPTY control and the browser fires NO input event for it: the evidence
    // of the day is read HERE, before the first branch that may paint.
    captureTheBadInputOfTheDays(button, DRIVER_DAYS, driverBadInput);
    const storedDriver = driverId === null ? null : (driversOfTheScreen.find((row) => row.id === driverId) ?? null);

    // THE FORM THAT HAS AN ID IS ABOUT THAT ROW - and the guard of the day of
    // the database compares the blank of the reader with the day of the ROW.
    //
    // THE ROW IS NOT THERE ANY MORE
    //   The read of the drivers answered WITHOUT the row: the row leaves the
    //   table and the form of the open stays on the screen, painted from its
    //   own draft.  The guard was then SKIPPED - and a blank that nobody
    //   asked for went out as a NULL over the day of the row.
    //
    //   The id of the form is the promise of the interface: "this form is about
    //   THAT row".  The row may be gone - the day of the row may NOT be lost
    //   without the reader asking for it.  So every day is treated as a day
    //   that the row held: an untrusted blank is refused and a deliberate clear
    //   of the reader still saves the NULL.
    if (driverId !== null && button.form !== null) {
      const storedDays = (storedDriver ?? Object.fromEntries(DRIVER_DAYS.map((day) => [day, 'unknown']))) as unknown as Record<string, unknown>;

      refuseTheUntrustedBlanks(driverBadInput, DRIVER_DAYS, theDaysOfTheControls(button.form, DRIVER_DAYS), storedDays);
    }

    // THE FULL NAME - the rule of the client, refused here in front of the
    // reader: NOTHING is written.
    const refusal = validateDriver(values);

    if (refusal !== null) {
      ui5Message = { scope, text: refusal };

      await render();

      return;
    }

    // THE DAY THAT WAS TYPED IN HALF - a day that was cleared on purpose is a
    // NULL and a day that was typed in half is refused here.
    //
    //   THE NATIVE DAY CONTROL - the flag of the browser comes first.
    //   THE FLAG OF THE DRAFT - the day that was typed in half is kept in the
    //   draft of the form: a second Save of it is refused AGAIN.
    if (
      driverBadInput.size > 0 ||
      aControlIsInBadInput(button, ['licence_expiry']) ||
      aDayIsNotADay([values.licence_expiry])
    ) {
      ui5Message = { scope, text: DAY_REFUSAL };

      await render();

      return;
    }

    // THE WRITE THAT WENT OUT IS NOT SENT AGAIN.
    if (submittedFormsOfUi5.has(scope)) {
      await render();

      return;
    }

    submittedFormsOfUi5.add(scope);

    // THE MESSAGE OF THE FORM IS EMPTY - the refusal of the last write goes
    // away with the write that goes out now.  IT IS NOT EMPTYED BEFORE THE
    // BRANCH ABOVE: a second save of a form whose write was refused keeps the
    // words of the server.
    ui5Message = null;

    const transporterId = transporterOfTheScreen?.id ?? '';

    // A NEW DRIVER carries the transporter and every field of the business;
    // an edit carries ONLY the fields that the reader touched and NEVER the
    // transporter.
    const body =
      driverId === null ? driverInsert(transporterId, values) : driverUpdate(values, driverTouched);

    if (driverId !== null && Object.keys(body).length === 0) {
      ui5Message = { scope, text: NO_CHANGE };

      await render();

      return;
    }

    const result = driverId === null ? await insertDriver(body) : await updateDriver(driverId, body);

    if (session === null) return;

    if (screenMoved(stamp)) {
      void render();

      return;
    }

    if (!result.ok) {
      ui5Message = { scope, text: result.message ?? NO_CHANGE };

      await render();

      return;
    }

    // THE DRIVER WAS WRITTEN - the form closes and the draft goes with it.
    driverForm = null;
    driverValues = null;
    driverTouched = new Set<string>();
    forgetTheDaysOfAForm(driverBadInput);

    // THE READ AGAIN - the screen shows what the server has now.
    await render();
  } finally {
    releaseWriting(writeToken);
    releaseTheForm();
  }
}

/**
 * Opens the transporter of the screen.
 *
 * THE SCREEN BEFORE THE ADDRESS
 *   The transporter is painted BEFORE the address of the browser changes: the
 *   reader sees the transporter with its trucks and its drivers and the
 *   address of the browser follows it.
 *
 * @param transporterId the id of the transporter
 */
async function openTheTransporter(transporterId: string): Promise<void> {
  const stamp = beginRender();

  await paintTransporterDetail(transporterId, stamp);

  // THE ANSWER THAT COMES LATE MOVES NOTHING - the reader walked away while
  // the detail was on its way: the paint of the transporter is stale and paints
  // nothing, and the address of the browser stays where the reader walked.
  if (!isCurrent(stamp)) return;

  navigate(`/transporters/${transporterId}`);
}

/**
 * Paints the list of the transporters.
 *
 * @param stamp the stamp of the render
 */
async function paintTransporterList(stamp: RenderStamp): Promise<void> {
  let transporters: TransporterDetailRow[];

  try {
    transporters = await fetchTransporterList();
  } catch (error) {
    if (!isCurrent(stamp)) return;

    paintFailure(error);

    return;
  }

  // The read took time.  The render may not be the current one any more and
  // the user may have signed out in the meantime: then NOTHING is painted.
  if (!isCurrent(stamp)) return;

  paint(
    stampTheUi5OpenToken(
      renderTransporterList({
        role: profile?.role ?? null,
        transporters,
        message: ui5Message,
        creating: creatingTransporter,
        draft: transporterCreateValues,
        touched: transporterCreateTouched,
        isTheFormOfTheOpen: isTheFormOfTheUi5Open,
        onCreate: handleTransporterCreateOpen,
        onCancelCreate: handleTransporterCreateCancel,
        onTyped: handleTransporterCreateTyped,
        onSave: (values, button) => {
          void handleTransporterCreateSave(values, button);
        },
        onOpen: (id) => {
          void openTheTransporter(id);
        },
        onNavigate: (path) => {
          navigate(path);
        },
      }),
    ),
  );
}

/**
 * Paints the detail of a transporter - with its trucks and its drivers.
 *
 * @param transporterId the id of the transporter
 * @param stamp         the stamp of the render
 */
async function paintTransporterDetail(transporterId: string, stamp: RenderStamp): Promise<void> {
  const screen = takeScreenStamp();

  // THE PENDING NAVIGATION OF THIS PAINT - it belongs to THIS paint and to
  // nothing else.  The flag is taken HERE and it is cleared HERE: every exit
  // of this paint - the success, the failure of the read, the row that is not
  // there and the answer that comes late - leaves NO residue behind, and an
  // old paint may never clear the flag of a newer one.
  const owesThePageOfNoAccess = noAccessAfterThePaint;

  noAccessAfterThePaint = false;

  let transporter: TransporterDetailRow | null;
  let trucks: TruckDetailRow[];
  let drivers: DriverDetailRow[];

  try {
    const read = await Promise.all([
      fetchTransporter(transporterId),
      fetchTrucksOfTransporter(transporterId),
      fetchDriversOfTransporter(transporterId),
    ]);

    transporter = read[0];
    trucks = read[1];
    drivers = read[2];
  } catch (error) {
    if (!isCurrent(stamp)) return;

    // THE READER THAT LOST HIS INTERFACE - the page of no access comes and
    // NOT the error of a read that failed: he has no interface any more and
    // the error of the read is of no use to him.
    if (owesThePageOfNoAccess) {
      navigate('/no-access');

      return;
    }

    paintFailure(error);

    return;
  }

  if (!isCurrent(stamp)) return;

  // THE ROWS OF THE SCREEN - they are the rows of THIS paint only: a read
  // that answers late replaces nothing, and the Save of a truck or of a driver
  // of the screen must find its own stored row.
  trucksOfTheScreen = trucks;
  driversOfTheScreen = drivers;

  if (transporter === null) {
    // THE READER THAT LOST HIS INTERFACE - the page of no access comes and
    // NOT the list of the transporters.
    if (owesThePageOfNoAccess) {
      navigate('/no-access');

      return;
    }

    navigate('/transporters');

    return;
  }

  // THE TRANSPORTER THAT IS ON THE SCREEN - the id of the transporter is the
  // id of the writes of its forms.
  transporterOfTheScreen = transporter;

  // THE SCREEN BEFORE THE DOCUMENTS
  //   The screen of the transporter is painted first and the section of the
  //   documents is painted into its holder when the rows and the folder were
  //   read: the reader may leave the screen while that read is on its way.
  const mayReadTheDocuments = canReadComplianceDocuments(profile?.role ?? null);

  // THE REQUESTS OF THE TRANSPORTER - only the four office roles have an
  // interface for them and only they send the read of them.
  const mayReadTheApprovals = canReadApprovals(profile?.role ?? null);

  paint(
    stampTheUi5OpenToken(
      renderTransporterDetail({
        role: profile?.role ?? null,
        transporter,
        trucks: trucksOfTheScreen,
        drivers: driversOfTheScreen,
        message: ui5Message,
        editing: editingTransporter,
        editDraft: transporterEditValues,
        editTouched: transporterEditTouched,
        truckForm,
        truckDraft: truckValues,
        truckTouched,
        driverForm,
        driverDraft: driverValues,
        driverTouched,
        isTheFormOfTheOpen: isTheFormOfTheUi5Open,
        onEdit: handleTransporterEditOpen,
        onCancelEdit: handleTransporterEditCancel,
        onEditTyped: handleTransporterEditTyped,
        onSaveEdit: (values, button) => {
          void handleTransporterEditSave(values, button);
        },
        onAddTruck: handleTruckAdd,
        onEditTruck: handleTruckEdit,
        onCancelTruck: handleTruckCancel,
        onTruckTyped: handleTruckTyped,
        onSaveTruck: (values, button) => {
          void handleTruckSave(values, button);
        },
        onAddDriver: handleDriverAdd,
        onEditDriver: handleDriverEdit,
        onCancelDriver: handleDriverCancel,
        onDriverTyped: handleDriverTyped,
        onSaveDriver: (values, button) => {
          void handleDriverSave(values, button);
        },
        onBack: () => {
          navigate('/transporters');
        },
        onNavigate: (path) => {
          navigate(path);
        },
        withCompliance: mayReadTheDocuments,
        withApprovals: mayReadTheApprovals,
      }),
    ),
  );

  // THE SECTION OF THE REQUESTS IS PAINTED WHEN ITS READ IS DONE
  void paintTheApprovalSection(transporterId, stamp, screen);

  // THE SECTION IS PAINTED WHEN ITS READ IS DONE
  //   The screen of the transporter is already on the screen and the address of
  //   the browser follows it: the reader may leave the screen while the read of
  //   the documents is on its way, and the answer that comes late paints
  //   NOTHING.  The stamp of the render and the stamp of the screen are looked
  //   at before anything is painted.
  //
  //   A READER THAT MAY NOT READ THE DOCUMENTS GETS NO READ OF THEM AT ALL.
  if (mayReadTheDocuments) {
    void paintTheComplianceSection(transporterId, trucks, drivers, stamp, screen);
  }

  // THE READER THAT LOST HIS INTERFACE IS TAKEN TO THE PAGE OF NO ACCESS -
  // but the paint of the screen that is on the screen comes first.
  takeTheReaderWithoutAccessToNoAccess(owesThePageOfNoAccess);
}

/**
 * Paints the list of the GIT of the next thirty days.
 *
 * @param stamp the stamp of the render
 */
async function paintGitExpiryList(stamp: RenderStamp): Promise<void> {
  // THE WINDOW OF THE BROWSER - the days of the office, read from the instant
  // of the reader.
  const window = gitExpiryWindow(new Date());

  let trucks: GitTruckRow[];

  try {
    trucks = await fetchTrucksOfGitWindow(window.from, window.to);
  } catch (error) {
    if (!isCurrent(stamp)) return;

    paintFailure(error);

    return;
  }

  if (!isCurrent(stamp)) return;

  paint(
    renderGitExpiryList({
      window,
      trucks,
      onOpen: (id) => {
        void openTheTransporter(id);
      },
      onNavigate: (path) => {
        navigate(path);
      },
    }),
  );
}

/**
 * Opens the customer of the screen.
 *
 * THE SCREEN BEFORE THE ADDRESS
 *   The customer is painted BEFORE the address of the browser changes: the
 *   reader sees the customer with its contacts and its checklist and the
 *   address of the browser follows it.
 *
 * @param customerId the id of the customer
 */
async function openTheCustomer(customerId: string): Promise<void> {
  const stamp = beginRender();

  await paintCustomer(customerId, stamp);

  // THE ANSWER THAT COMES LATE MOVES NOTHING - the reader walked away while
  // the detail was on its way: the paint of the customer is stale and paints
  // nothing, and the address of the browser stays where the reader walked.
  if (!isCurrent(stamp)) return;

  navigate(`/customers/${customerId}`);
}

/**
 * Paints the list of the customers.
 *
 * @param stamp the stamp of the render
 */
async function paintCustomers(stamp: RenderStamp): Promise<void> {
  let customers: CustomerRow[];

  try {
    customers = await fetchCustomerList();
  } catch (error) {
    if (!isCurrent(stamp)) return;

    paintFailure(error);

    return;
  }

  // The read took time.  The render may not be the current one any more and
  // the user may have signed out in the meantime: then NOTHING is painted.
  if (!isCurrent(stamp)) return;

  // THE FORM OF A NEW CUSTOMER - it was opened by the button of the loads and
  // it belongs to THIS screen.
  if (openTheCustomerFormOnTheCustomersScreen) {
    openTheCustomerFormOnTheCustomersScreen = false;

    // THE FORM OF THE HANDOFF IS A FORM THAT IS OPENED - the token moves on
    // with it: the form of the reader that asked for nothing may never write.
    ui4bOpenToken += 1;

    creatingCustomer = true;
    customerCreateValues = null;
    customerCreateTouched = new Set<string>();
  }

  const page = stampTheOpenToken(
    renderCustomers({
      role: profile?.role ?? null,
      customers,
      message: ui4bMessage,
      creating: creatingCustomer,
      draft: customerCreateValues,
      touched: customerCreateTouched,
      isTheFormOfTheOpen: isTheFormOfTheUi4bOpen,
      onCreate: handleCustomerCreateOpen,
      onCancelCreate: handleCustomerCreateCancel,
      onTyped: handleCustomerCreateTyped,
      onSave: (values, button) => {
        void handleCustomerCreateSave(values, button);
      },
      onOpen: (id) => {
        void openTheCustomer(id);
      },
      onNavigate: (path) => {
        navigate(path);
      },
    }),
  );

  paint(page);
}

/**
 * Paints the detail of a customer - with its contacts and its checklist.
 *
 * @param customerId the id of the customer
 * @param stamp      the stamp of the render
 */
async function paintCustomer(customerId: string, stamp: RenderStamp): Promise<void> {
  let customer: CustomerRow | null;
  let contacts: ContactRow[];
  let podItems: PodItemRow[];

  try {
    const read = await Promise.all([
      fetchCustomer(customerId),
      fetchContacts(customerId),
      fetchPodItems(customerId),
    ]);

    customer = read[0];
    contacts = read[1];
    podItems = read[2];
  } catch (error) {
    if (!isCurrent(stamp)) return;

    paintFailure(error);

    return;
  }

  if (!isCurrent(stamp)) return;

  if (customer === null) {
    navigate('/customers');

    return;
  }

  // THE CUSTOMER THAT IS ON THE SCREEN - the id of the customer is the id
  // of the writes of its forms.
  customerOfTheScreen = customer;

  const page = stampTheOpenToken(
    renderCustomerDetail({
      role: profile?.role ?? null,
      customer,
      contacts,
      podItems,
      message: ui4bMessage,
      editingCustomer,
      customerDraft: customerEditValues,
      customerTouched: customerEditTouched,
      contactForm,
      contactDraft: contactValues,
      contactTouched,
      podForm,
      podDraft: podValues,
      podTouched,
      isTheFormOfTheOpen: isTheFormOfTheUi4bOpen,
      onEditCustomer: handleCustomerEditOpen,
      onCancelCustomer: handleCustomerEditCancel,
      onCustomerTyped: handleCustomerEditTyped,
      onSaveCustomer: (values, button) => {
        void handleCustomerEditSave(values, button);
      },
      onAddContact: handleContactAdd,
      onEditContact: handleContactEdit,
      onCancelContact: handleContactCancel,
      onContactTyped: handleContactTyped,
      onSaveContact: (values, button) => {
        void handleContactSave(values, button);
      },
      onAddPodItem: handlePodAdd,
      onEditPodItem: handlePodEdit,
      onCancelPodItem: handlePodCancel,
      onPodTyped: handlePodTyped,
      onSavePodItem: (values, button) => {
        void handlePodSave(values, button);
      },
      onBack: () => {
        navigate('/customers');
      },
      onNavigate: (path) => {
        navigate(path);
      },
    }),
  );

  paint(page);
}

/**
 * Paints the page that says that the database could not be reached.
 *
 * @param error the error
 */
function paintFailure(error: unknown): void {  const message = error instanceof Error ? error.message : 'The database could not be reached.';
  paint(
    el(
      'main',
      { class: 'page page-narrow' },
      el('h1', {}, 'Esmar TMS'),
      el('p', { class: 'alert', role: 'alert' }, message),
    ),
  );
}

/**
 * Paints the list of the loads.
 *
 * @param stamp the stamp of the render
 */
async function paintLoads(stamp: RenderStamp): Promise<void> {
  let loads;

  try {
    loads = await fetchLoads();
  } catch (error) {
    if (!isCurrent(stamp)) return;

    paintFailure(error);

    return;
  }

  // The read took time.  The render may not be the current one any more and
  // the user may have signed out in the meantime: then NOTHING is painted -
  // the data of the business never goes over the sign in.
  if (!isCurrent(stamp)) return;

  paint(
    renderLoads({
      loads,
      mayClose: canClose(profile?.role),
      role: profile?.role ?? null,
      mayWriteCustomers: canWriteCustomers(profile?.role),
      customers: customersOfTheForm,
      creating,
      createDraft,
      message: actionMessage,
      errors,
      onOpen: (id) => navigate(`/loads/${id}`),
      onClose: handleClose,
      onLogout: () => {
        void handleLogout();
      },
      onCreate: () => {
        void handleCreateOpen();
      },
      onCancelCreate: handleCancelCreate,
      onSaveLoad: (values, button) => {
        void handleSaveLoad(values, button);
      },
      onCreateCustomer: handleCustomerCreateFromTheLoads,
      onNavigate: (path) => {
        navigate(path);
      },
    }),
  );
}

/**
 * Paints the detail of a load with its legs.
 *
 * @param id    the id of the load
 * @param stamp the stamp of the render
 */
async function paintLoad(id: string, stamp: RenderStamp): Promise<void> {
  let load: LoadRow | null;
  let legs: LegRow[];

  try {
    // The load and its legs are asked for together: the answer of the legs
    // is on its way while the answer of the load is still on its way.
    [load, legs] = await Promise.all([fetchLoad(id), fetchLegs(id)]);
  } catch (error) {
    if (!isCurrent(stamp)) return;

    paintFailure(error);

    return;
  }

  // The reads took time.  The render may not be the current one any more and
  // the user may have signed out in the meantime: then NOTHING is painted -
  // the data of the business never goes over the sign in.
  if (!isCurrent(stamp)) return;

  if (!load) {
    navigate('/loads');

    return;
  }

  // THE TIMELINE OF EVERY LEG - the milestones of the legs of the load.
  const timelines = new Map<string, MilestoneRow[]>();

  try {
    const answers = await Promise.all(legs.map((leg) => fetchMilestones(leg.id)));

    for (const [index, leg] of legs.entries()) {
      timelines.set(leg.id, answers[index]);
    }
  } catch (error) {
    if (!isCurrent(stamp)) return;

    paintFailure(error);

    return;
  }

  if (!isCurrent(stamp)) return;

  let registrations: Map<string, string>;

  try {
    registrations = await fetchRegistrations(
      legs.map((leg) => leg.vehicle_id).filter((value): value is string => typeof value === 'string'),
    );
  } catch (error) {
    if (!isCurrent(stamp)) return;

    paintFailure(error);

    return;
  }

  if (!isCurrent(stamp)) return;

  // THE MONEY OF THE LEGS - the money is read only for the role that may read
  // it: an administration reads NO money at all, and the browser of an
  // administrator never asks for a penny of it.
  const financials = new Map<string, FinancialRow | null>();

  if (canSeeFinancials(profile?.role)) {
    try {
      const answers = await Promise.all(legs.map((leg) => fetchLegFinancials(leg.id)));

      for (const [index, leg] of legs.entries()) {
        financials.set(leg.id, answers[index]);
      }
    } catch (error) {
      if (!isCurrent(stamp)) return;

      paintFailure(error);

      return;
    }
  }

  if (!isCurrent(stamp)) return;

  // THE HISTORY OF THE GRANTS - the history of the legs of the load.  It is
  // read for the role that may read it: an administration reads the history
  // of the grants, but the roles that get no interface read NOTHING at all.
  const overrides = new Map<string, OverrideRow[]>();

  if (canReadOverrideHistory(profile?.role)) {
    try {
      const grants = await fetchOverrides(legs.map((leg) => leg.id));

      for (const grant of grants) {
        const ofTheLeg = overrides.get(grant.leg_id) ?? [];

        ofTheLeg.push(grant);
        overrides.set(grant.leg_id, ofTheLeg);
      }
    } catch (error) {
      if (!isCurrent(stamp)) return;

      paintFailure(error);

      return;
    }
  }

  if (!isCurrent(stamp)) return;

  // THE DRIVERS OF THE LEGS - the name of a driver is for the reader of the
  // screen.  A driver that may not be read has no name: the list of the
  // drivers of the FORMS is read again when the form needs it.
  const drivers = new Map<string, DriverRow>();
  const transportersOfTheLegs = new Set<string>();

  for (const leg of legs) {
    if (typeof leg.transporter_id === 'string' && leg.transporter_id !== '') {
      transportersOfTheLegs.add(leg.transporter_id);
    }
  }

  for (const transporterId of transportersOfTheLegs) {
    try {
      const list = await fetchDrivers(transporterId);

      for (const driver of list) drivers.set(driver.id, driver);
    } catch {
      // A driver that may not be read has no name - the list of the forms is
      // read again when the form needs it, and THAT read is an error.
    }
  }

  if (!isCurrent(stamp)) return;

  // THE STATE OF THE SCREEN - the forms of UI-2A and the ISO of the server.
  loadOfTheScreen = load;
  legsOfTheScreen = legs;
  milestonesOfTheScreen.clear();

  for (const milestones of timelines.values()) {
    for (const milestone of milestones) milestonesOfTheScreen.set(milestone.id, milestone);
  }

  const screen: ScreenOfTheLoad = {
    load,
    legs,
    milestones: timelines,
    financials,
    drivers,
    overrides,
    transporters: transportersOfTheForm,
    registrations,
  };

  // THE SCREEN THAT IS ON THE PAGE - the data of the load is kept, so that a
  // form of the money may be opened AT ONCE: opening a form writes NOTHING
  // and the page that is on the screen knows its own data already.
  screenOfTheLoad = screen;

  paintTheDetailOfTheLoad(screen);
}

/**
 * The data of the load that is on the screen.
 *
 * IT IS KEPT, SO THAT THE SCREEN MAY BE PAINTED AGAIN AT ONCE
 *   Opening a form of the money of a leg writes NOTHING: the page that is on
 *   the screen knows its own data already, and the form opens at once instead
 *   of after a read of the server.
 */
interface ScreenOfTheLoad {
  load: LoadRow;
  legs: LegRow[];
  milestones: Map<string, MilestoneRow[]>;
  financials: Map<string, FinancialRow | null>;
  drivers: Map<string, DriverRow>;
  /** The history of the grants - by the id of the leg. */
  overrides: Map<string, OverrideRow[]>;
  transporters: TransporterRow[];
  registrations: Map<string, string>;
}

/** The load that is on the screen - its data, as it was read. */
let screenOfTheLoad: ScreenOfTheLoad | null = null;

/**
 * The context of the detail of the load - the screen and the state of the
 * forms.
 *
 * @param screen the data of the load that is on the screen
 * @returns the context
 */
function detailContext(screen: ScreenOfTheLoad): LoadDetailContext {
  const load = screen.load;

  // THE DRAFT OF THIS LOAD - the draft of the load A is not the draft of
  // the load B, and the form of the load B is painted with the fields of
  // the load B.
  const draftOfThisLoad = editDraft && editDraft.loadId === load.id ? editDraft.values : null;

  // THE DRAFT OF THE MONEY OF THIS LOAD - the draft of the money belongs to
  // the load AND to the leg that it was typed for.
  const addDraftOfThisLoad =
    financialAddDraft &&
    financialAddDraft.loadId === load.id &&
    financialAddDraft.legId === addingFinancialFor
      ? financialAddDraft.values
      : null;

  const editDraftOfThisLoad =
    financialEditDraft &&
    financialEditDraft.loadId === load.id &&
    financialEditDraft.legId === editingFinancialFor
      ? financialEditDraft.values
      : null;

  // THE DRAFT OF THE CLOSED ROWS OF THIS LOAD - the draft of the load A is
  // not the draft of the load B.
  const lockedLoadDraftOfThisLoad =
    lockedLoadDraft && lockedLoadDraft.loadId === load.id ? lockedLoadDraft : null;

  const lockedLegDraftOfThisLoad =
    lockedLegDraft &&
    lockedLegDraft.loadId === load.id &&
    lockedLegDraft.legId === editingClosedLeg
      ? lockedLegDraft
      : null;

  return {
    load,
    legs: screen.legs,
    milestones: screen.milestones,
    financials: screen.financials,
    drivers: screen.drivers,
    overrides: screen.overrides,
    vehicles: vehiclesOfTheForm,
    transporters: screen.transporters,
    registrations: screen.registrations,
    role: profile?.role ?? null,
    mayClose: canClose(profile?.role),
    editing,
    editDraft: draftOfThisLoad,
    addingLeg,
    addingMilestoneFor,
    editingMilestone,
    addingFinancialFor,
    editingFinancialFor,
    financialAddDraft: addDraftOfThisLoad,
    financialEditDraft: editDraftOfThisLoad,
    financialAddTouched,
    financialEditTouched,
    granting,
    overrideDraft:
      overrideDraft && overrideDraft.loadId === load.id ? overrideDraft.values : null,
    editingClosedLoad,
    lockedLoadDraft: lockedLoadDraftOfThisLoad,
    lockedLoadTouched: lockedLoadDraftOfThisLoad?.touched ?? new Set<string>(),
    editingClosedLeg,
    lockedLegDraft: lockedLegDraftOfThisLoad,
    lockedLegTouched: lockedLegDraftOfThisLoad?.touched ?? new Set<string>(),
    message: actionMessage,
    heldRefusal,
    errors,
    onClose: handleClose,
    onBack: () => navigate('/loads'),
    onNavigate: (path) => {
      navigate(path);
    },
    onEdit: handleEdit,
    onCancelEdit: handleCancelEdit,
    onValueTyped: () => {
      // THE READER TYPED IN THE FIELD OF THE VALUE - the value goes out
      // with the body of the save, and it goes as the STRING that he typed.
      editValueTyped = true;
    },
    onAddLeg: () => {
      void handleAddLegOpen();
    },
    onCancelAddLeg: handleCancelAddLeg,
    onActivate: (loadId, button) => {
      void handleActivate(loadId, button);
    },
    onSaveFields: (values, button) => {
      void handleSaveFields(values, button);
    },
    onSaveLeg: (values, button) => {
      void handleSaveLeg(load.id, values, button);
    },
    onSaveLegEdit: (legId, values, button) => {
      void handleSaveLegEdit(legId, values, button);
    },
    onAddMilestone: handleAddMilestoneOpen,
    onCancelMilestone: handleCancelMilestone,
    onCancelMilestoneEdit: handleCancelMilestoneEdit,
    onSaveMilestone: (legId, values, button) => {
      void handleSaveMilestone(legId, values, button);
    },
    onEditMilestone: handleEditMilestoneOpen,
    onSaveMilestoneEdit: (milestoneId, values, button) => {
      void handleSaveMilestoneEdit(milestoneId, values, button);
    },
    onAddFinancial: handleAddFinancialOpen,
    onCancelFinancialAdd: handleCancelFinancialAdd,
    onEditFinancial: handleEditFinancialOpen,
    onCancelFinancialEdit: handleCancelFinancialEdit,
    onSaveFinancialAdd: (legId, values, button) => {
      void handleSaveFinancialAdd(legId, values, button);
    },
    onSaveFinancialEdit: (legId, values, touched, button) => {
      void handleSaveFinancialEdit(legId, values, touched, button);
    },
    onLockFinancial: (legId, locked, button) => {
      void handleLockFinancial(legId, locked, button);
    },
    onFinancialTyped: handleFinancialTyped,
    onPickLists: handlePickLists,
    onGrantOpen: () => {
      void handleGrantOpen();
    },
    onCancelGrant: handleCancelGrant,
    onSaveOverride: (values, button) => {
      void handleSaveOverride(values, button);
    },
    onOverrideTyped: handleOverrideTyped,
    onEditClosedLoad: handleEditClosedLoad,
    onCancelClosedLoad: handleCancelClosedLoad,
    onSaveClosedLoad: (values, touched, button) => {
      void handleSaveClosedLoad(values, touched, button);
    },
    onEditClosedLeg: (legId) => {
      void handleEditClosedLeg(legId);
    },
    onCancelClosedLeg: handleCancelClosedLeg,
    onSaveClosedLeg: (legId, values, touched, button) => {
      void handleSaveClosedLeg(legId, values, touched, button);
    },
    onLockedLoadTyped: handleLockedLoadTyped,
    onLockedLegTyped: handleLockedLegTyped,
  };
}

/**
 * Paints the detail of a load - and takes the flag of the value with it when
 * the page was built again.
 *
 * THE ONE PAINT OF THE DETAIL
 *   The detail of a load is painted in TWO ways: the paint that reads the load
 *   from the server and the paint that uses the screen that is already on the
 *   page.  Both of them build the WHOLE page again - and the value that the
 *   form of the load is painted with is NEVER a value that the reader typed.
 *
 *   So the flag of the value is taken with the page in BOTH of them - through
 *   THIS ONE helper, so that a paint may never forget the rule of the other
 *   one again.
 *
 * @param screen the screen of the load
 * @returns true when the page on the screen was replaced
 */
function paintTheDetailOfTheLoad(screen: ScreenOfTheLoad): boolean {
  const draftOfThisLoad = editDraft && editDraft.loadId === screen.load.id ? editDraft.values : null;

  const replaced = paint(renderLoadDetail(detailContext(screen)));

  // THE FLAG OF THE VALUE - a form that is built again and that carries NO
  // draft is a CLEAN form: the reader typed NOTHING in the field of the
  // value, and the value that the form is painted with is NOT a value that
  // he typed.  A paint of the same user reads the load again and builds the
  // field with the value that the load has NOW - and that value may not go
  // out with a save that changed only the reference.
  //
  //   A form that was NOT replaced keeps the words of the reader - and the
  //   flag with them.
  //
  //   A form that carries a draft is NOT clean: it is built with the values
  //   that the reader typed and were refused (Dennis S9), and the flag of the
  //   value stays with the draft - so a retry sends the value that was typed
  //   and not nothing at all.
  if (replaced && draftOfThisLoad === null) editValueTyped = false;

  return replaced;
}

/**
 * Paints the load that is on the screen AGAIN - without asking the server.
 *
 * OPENING A FORM WRITES NOTHING
 *   The form of the money of a leg opens AT ONCE: the page knows its own data
 *   already, and the reader does not wait for a read of the server to see the
 *   form that he asked for.
 *
 * @returns true when the page was replaced
 */
function paintTheLoadOnTheScreen(): boolean {
  if (!screenOfTheLoad) return false;

  return paintTheDetailOfTheLoad(screenOfTheLoad);
}

/**
 * Paints the screen that the route and the role of the caller ask for.
 */
async function render(): Promise<void> {
  // EVERY render takes a number: it tells the painters of an older render
  // that their screen is not on the page any more.
  const stamp = beginRender();

  theReaderJustLostTheInterface = false;

  const route = routeFromPath(window.location.pathname);

  // The page of the new password is shown with a session and without one.
  if (route.name === 'reset-password') {
    // The state of the link is read from the exchange of the code: a link
    // that was opened in another browser and a link that expired are two
    // different reasons, and a link that does not work shows NO form.
    paint(
      renderResetPassword({
        error: resetError,
        link: resetLink,
        onSubmit: (password) => {
          void handleResetPassword(password);
        },
        onBack: () => navigate('/login'),
      }),
    );

    return;
  }

  if (!session) {
    stopIdle();
    profile = null;
    profileLoaded = false;
    profileFailed = false;

    if (route.name === 'login') {
      paint(
        renderLogin({
          notice: idleNotice,
          error: loginError,
          message: forgotMessage,
          onSignIn: (email, password) => {
            void handleSignIn(email, password);
          },
          onForgot: (email) => {
            void handleForgot(email);
          },
        }),
      );

      return;
    }

    navigate('/login');

    return;
  }

  if (!profileLoaded) {
    // E17 - the row that was stored before this read: the comparison is made
    // with the row of BEFORE and not with whatever the variable holds when the
    // answer comes.
    const storedBefore = profile;
    let loaded: Profile | null = null;
    let failed = false;

    try {
      loaded = await fetchProfile(session.user.id);
    } catch {
      failed = true;
    }

    // The read took time: the render may not be the current one any more and
    // the user may have signed out in the meantime.
    if (!isCurrent(stamp)) return;

    // E17 - A ROLE CHANGE OF THE SAME READER THROWS THE FORMS OF UI-6 AWAY.
    //   The forms of UI-6 belong to the role that opened them: a reader whose
    //   role (or whose flag of active) is another one may not send the work of
    //   the role that is gone.  The forms go at once - before any await and
    //   before the paint that follows - and the token of the open moves with
    //   them: a save needs no paint.
    //
    //   E18 - A READ THAT FAILED THROWS THE FORMS AWAY AS WELL: the interface
    //   was told nothing about the role, the screen of that failure carries no
    //   form at all, and the reader who tries again may be under a role that
    //   the interface never read.  A role that became another one is another
    //   role - the failed read may not hide the change.
    if (failed || theProfileIsAnotherOne(storedBefore, loaded)) {
      clearUi6Forms();
      // THE FORMS OF UI-7 GO WITH THEM - a reader whose role is another one,
      // or whose active flag moved, may not use the forms of the requests
      // that were opened under the role that was.
      clearUi7Forms();
    }
    // THE ROLE OF THE SAME READER MOVED - the row of app_users is read again
    // on a refresh of the token of the SAME user, and the role of the row may
    // have gone down while the forms of UI-4b and of UI-5 were open.  Those
    // forms were opened under the role that was: they are thrown away with
    // their drafts, and every form that is on the screen belongs to a paint
    // that is over.
    if (profile !== null && loaded !== null && profile.role !== loaded.role) {
      clearUi4bForms();
      clearUi5Forms();
      clearUi7Forms();
    }

    profile = loaded;
    profileFailed = failed;
    profileLoaded = true;
    startIdle();

    // THE READER THAT JUST LOST HIS INTERFACE - the row of app_users says
    // now that he is not active any more.  THE SCREEN THAT IS ON THE SCREEN
    // IS PAINTED FIRST: the paint that follows the read of the new state is
    // on its way, and the page of no access comes after it and not instead
    // of it.
    if (
      storedBefore !== null &&
      loaded !== null &&
      storedBefore.active === true &&
      loaded.active !== true
    ) {
      theReaderJustLostTheInterface = true;
    }
  }

  // A broken read of the profile is NOT a user without a role: the server
  // could not be reached.  The user is told that his access could not be
  // loaded and he may try again - the page of no access is only for a row
  // of app_users that really says so.
  if (profileFailed) {
    paint(
      renderProfileError({
        message: PROFILE_ERROR,
        onRetry: () => {
          // The row is read again from the server.
          profileLoaded = false;
          profileFailed = false;

          void render();
        },
        onLogout: () => {
          void handleLogout();
        },
      }),
    );

    return;
  }

  const screen = routeFor(profile);

  // No access: NOT ONE question of the business data runs from here.
  if (screen === 'no-access') {
    if (route.name !== 'no-access') {
      if (theReaderJustLostTheInterface && route.name === 'transporter') {
        // THE SCREEN OF THE DETAIL OF A TRANSPORTER IS PAINTED FIRST - it
        // carries the forms of UI-7 and the reader that lost his interface
        // must see the form that he is trying to send and must be told that
        // nothing was saved.  THE PAGE OF NO ACCESS COMES AFTER THAT PAINT.
        noAccessAfterThePaint = true;
      } else {
        // EVERY OTHER SCREEN - the reader goes to the page of no access at
        // once and NOT ONE question of the business data runs from here: the
        // base 9c575dc did that and the reader that has no interface any more
        // sees no list, no detail and no GIT.
        navigate('/no-access');

        return;
      }
    } else {
      paint(
        renderNoAccess({
          onLogout: () => {
            void handleLogout();
          },
        }),
      );

      return;
    }
  }

  // THE ROOT - the screen of the role of the reader: administration lands on
  // the customers and the other three office roles keep their loads.
  if (window.location.pathname === '/') {
    navigate(landingPathFor(profile));

    return;
  }

  // THE LANDING OF THE READER - the screen of his role: administration lands
  // on the customers and the other three office roles keep their loads.
  if (route.name === 'login' || route.name === 'not-found') {
    navigate(landingPathFor(profile));

    return;
  }

  if (route.name === 'customers') {
    await paintCustomers(stamp);

    return;
  }

  if (route.name === 'customer') {
    await paintCustomer(route.id, stamp);

    return;
  }

  if (route.name === 'transporters') {
    await paintTransporterList(stamp);

    return;
  }

  if (route.name === 'transporter') {
    await paintTransporterDetail(route.id, stamp);

    return;
  }

  // THE LIST OF THE GIT OF THE NEXT THIRTY DAYS IS FOR OPERATIONS ALONE
  //   The other office roles are sent to the list of the transporters and
  //   NO question of the window of the GIT is asked of the database.
  if (route.name === 'git-expiry') {
    if (!canReadGitExpiryList(profile?.role ?? null)) {
      navigate('/transporters');

      return;
    }

    await paintGitExpiryList(stamp);

    return;
  }

  if (route.name !== 'loads' && route.name !== 'load') {
    navigate(landingPathFor(profile));

    return;
  }

  if (route.name === 'load') {
    await paintLoad(route.id, stamp);
    return;
  }

  await paintLoads(stamp);
}

/**
 * Watches the session of Supabase.
 */
supabase.auth.onAuthStateChange((event, nextSession) => {
  // THE CHANGE OF THE SESSION IS SEEN AT ONCE - and the pop-ups of the
  // closing die with it, in THIS task and not in the next one.
  //
  // The session of the browser is SHARED by the tabs: a reset link that is
  // opened in another tab replaces the session of this tab with the session
  // of the user of that link.  That exchange does not sign anybody out - it
  // brings the event PASSWORD_RECOVERY - and the pop-up of the closing lived
  // on, because it sits in the body of the page and not in the interface.
  // Its YES then wrote with the token of the OTHER user: supabase-js reads
  // the token of every call from the storage of the browser.
  //
  // The answer is SYNCHRONOUS on purpose: a sign out of another tab may not
  // be answered one task later (KM2), and a pop-up that waits for the next
  // tick of the clock may be clicked in the meantime.
  const nextUserId = nextSession?.user.id ?? null;

  // E16 - A NEW SIGN-IN MOVES THE TOKEN OF THE OPEN FORMS OF UI-6 AT THE
  // EVENT, also the sign-in of the SAME user from another tab: a save needs no
  // paint, so the form that is on the screen may write NOTHING from this
  // moment on - whatever the paint that follows does or does not do.  A token
  // that was only REFRESHED is not a sign-in and moves nothing: the form of
  // that reader stays the form of now.
  if (event === 'SIGNED_IN') {
    moveTheOpenToken();

    // E16 FOR UI-7 - a sign-in moves the token of the open of the requests
    // as well: the form of the reader that is gone writes NOTHING from this
    // moment on - whatever the paint that follows does or does not do.  The
    // pop-up of the final step stays on the screen: it writes nothing, and
    // the reader may close it with the NO.
    moveTheUi7OpenToken();
  }

  // A CHANGE OF THE USER IS A CHANGE OF THE READER - the branch below runs on
  // a Log out, on a reset of the password and on a session of ANOTHER user.
  //   A token that was REFRESHED of the SAME user is NOT a change of the
  //   user: the form of that reader is his and it stays open - a form that is
  //   closed for nothing is a form that costs the reader his work - and the
  //   flag of the value is not thrown away with the session: a save that
  //   changed only the reference still sends no value at all.
  if (event === 'SIGNED_OUT' || event === 'PASSWORD_RECOVERY' || nextUserId !== authUserId) {
    authGeneration += 1;

    // THE PAGE OF THE NEW READER IS ANOTHER PAGE - the numbers of the session
    // and of the page move on together, and the answer that comes late paints
    // NOTHING for the reader that is here.
    pageGeneration += 1;

    // THE LOCK OF THE WRITER THAT IS GONE IS RELEASED - the reader that is
    // here now may write, and the answer of the writer that is gone is
    // ignored by the stamp of the screen.
    writing = 0;

    // The pop-ups of the closing die with the session: their YES may not
    // write under the next session and they may not block the sign in.
    closeOpenConfirms();

    // THE DRAFTS OF THE FORMS DIE WITH THE SESSION - the values that were
    // typed are the work of a reader that is not there any more, and they may
    // not be the beginning of the form of the next one.  A leftover draft of
    // the load A or of the reader that has gone may NOT be written under the
    // next session.
    createDraft = null;
    editDraft = null;

    // THE FLAG OF THE VALUE DIES WITH THE SESSION - the value that the
    // reader typed belongs to the reader that typed it.
    editValueTyped = false;

    // THE FORMS THEMSELVES DIE WITH THE SESSION - a form belongs to the
    // reader that opened it, and the reader of this tab is another one now.
    //
    //   The form of the edit that is left open is worse than a form on the
    //   screen: it carries the work of the reader that is not there any more
    //   - the values that were typed - and the next reader opens the form
    //   again with the values that HE has.
    // A CLOSE KILLS THE OPEN THAT IS ON ITS WAY (PR22 15e)
    createOpenGeneration += 1;
    creating = false;
    editing = false;

    // THE OPEN OF THE EDIT OF THE LOAD IS GONE - a Save that was deferred
    // belongs to the open that asked for it.
    loadEditOpenGeneration += 1;

    addLegOpenGeneration += 1;
    addingLeg = false;
    addingMilestoneFor = null;
    editingMilestone = null;

    // THE OPEN OF THE EDIT OF THE MILESTONE IS GONE - a Save that was
    // deferred belongs to the open that asked for it.
    milestoneEditOpenGeneration += 1;

    // THE FORMS OF THE MONEY DIE WITH THE SESSION - the money of a leg is the
    // work of the reader that typed it, and the reader of this tab is another
    // one now.
    addingFinancialFor = null;
    editingFinancialFor = null;
    clearFinancialDrafts();

    // THE FORMS OF UI-3 DIE WITH THE SESSION - the grant of the GIT and the
    // edits of the closed rows are the work of the reader that opened them,
    // and the reader of this tab is another one now.  The draft of the grant
    // and the draft of the closed rows go with them: the work of a reader
    // that is not there any more may never be written under the next one.
    clearUi3Forms();

    // THE FORMS OF UI-4B DIE WITH THE SESSION - the customers, the contacts
    // and the checklist are the work of the reader that opened them.
    clearUi4bForms();

    // THE FORMS OF UI-5 DIE WITH THE SESSION - the transporters, the trucks
    // and the drivers are the work of the reader that opened them.
    clearUi5Forms();

    // THE FORMS OF UI-6 DIE WITH THE SESSION - the documents of a transporter
    // are the work of the reader that opened them, and the token of the open
    // moves with them: nothing of this session may be written under the next.
    clearUi6Forms();

    // THE FORMS OF UI-7 DIE WITH THE SESSION - the requests of a transporter
    // are the work of the reader that opened them, and the token of the open
    // moves with them: nothing of this session may be written under the next.
    // THE POP-UP OF THE FINAL STEP STAYS - it writes nothing, and a pop-up
    // of an action is not the pop-up of a closing.
    clearUi7Forms();

    // THE SCREEN OF THE READER THAT IS GONE GOES AWAY AT ONCE - SF-E
    //   (Dennis 15h, 7431501295).
    //   The paint of the next reader waits for the answer of the server and
    //   that answer may take a while: until it comes, the DOM that is on the
    //   screen is the DOM of the reader that is GONE - his saved notes, his
    //   typed drafts, the business fields of his screen and the names of his
    //   files.  The next reader would read them and would type into them.
    //   That is retained OLD PIXELS of a reader that is not there any more and
    //   it is blanked HERE, in the one place where the change of the reader
    //   is known.
    //
    //   THE PAINTS THAT ARE ON THEIR WAY MAY NOT PAINT OVER THIS PAGE: they
    //   belong to the reader that is gone - the render of the old reader is
    //   invalidated before the neutral page is painted.
    //
    //   THE SESSION OF THE START IS NOT A CHANGE OF THE READER
    //     The event INITIAL_SESSION is the SDK saying: "this is the session
    //     that the browser has" - and the start of the interface has read that
    //     session itself and has painted the screen of it.  A paint here
    //     paints the sign in a SECOND time and the reader that typed in
    //     between the two paints loses every word.  The neutral page is
    //     therefore NOT painted on the session of the start.
    //
    //   THE TOKEN OF THE SAME READER IS NOT A CHANGE OF THE READER
    //     A token that was REFRESHED of the SAME reader is not a change of
    //     the reader: that reader keeps his screen and his work and the
    //     neutral page would throw his words away.
    if (event !== 'INITIAL_SESSION') {
      beginRender();

      paint(renderTheNeutralPage());
    }
  }

  authUserId = nextUserId;

  // The callback of the auth state may not await another call of Supabase:
  // the work happens in the next tick of the clock.
  window.setTimeout(() => {
    if (event === 'SIGNED_OUT') {
      // The pop-ups of the closing die with the session: their YES may not
      // write under the next session and they may not block the sign in.
      closeOpenConfirms();

      // The paints that are on their way may not paint over the sign in.
      renderCount += 1;

      session = null;
      profile = null;
      profileLoaded = false;
      profileFailed = false;
      stopIdle();

      navigate('/login');
      void render();

      return;
    }

    // THE SESSION OF THE START IS NOT A CHANGE OF THE SESSION.
    //   The event INITIAL_SESSION is the SDK saying: "this is the session
    //   that the browser has".  The start of the interface has read that
    //   session itself (start() -> getSession) and has painted the screen of
    //   it.  A paint here paints the sign in a SECOND time - and a user who
    //   typed in between the two paints loses every word: the second form is
    //   empty, the click on "Sign in" finds nothing to send and NO request
    //   ever leaves the browser.
    //
    //   The session is still taken (the SDK may know it before the start has
    //   read it) but the page is left alone: the screen of the start stays.
    if (event === 'INITIAL_SESSION') {
      if (nextSession !== null) session = nextSession;

      return;
    }

    session = nextSession;
    profileLoaded = false;

    // E16 - the token of the open forms of UI-6 moved at the event, in the
    // body of this callback: the form of the screen is stale from that moment
    // on.  A token that was only REFRESHED is not a sign-in and moves nothing.

    if (event === 'PASSWORD_RECOVERY') {
      // The link of the reset was exchanged for a session: the new password
      // may be set now.  The page of the new password is shown with and
      // without a session.
      navigate('/reset-password');
    }

    void render();
  }, 0);
});

onRouteChange(() => {
  // THE PAGE IS ANOTHER PAGE - the number of the changes of the page moves on,
  // and the answer that comes late belongs to the page that asked for it.
  pageGeneration += 1;

  // THE FORMS OF UI-2A BELONG TO THE PAGE - a page that is left has no form
  // any more, and nothing is written by leaving it.
  //
  //   The drafts go with them: the values that were typed in the form of the
  //   page that was left are NOT the values of the form of the page that
  //   comes.  A refusal keeps the values that were typed on the form that was
  //   refused - and this is a ROUTE that changed, so the form of that page
  //   is gone and its draft goes with it.
  // A CLOSE KILLS THE OPEN THAT IS ON ITS WAY (PR22 15e)
  createOpenGeneration += 1;
  creating = false;
  editing = false;

  // THE OPEN OF THE EDIT OF THE LOAD IS GONE - a Save that was deferred
  // belongs to the open that asked for it.
  loadEditOpenGeneration += 1;

  createDraft = null;
  editDraft = null;
  editValueTyped = false;
  addLegOpenGeneration += 1;
  addingLeg = false;
  addingMilestoneFor = null;
  editingMilestone = null;

  // THE OPEN OF THE EDIT OF THE MILESTONE IS GONE - a Save that was deferred
  // belongs to the open that asked for it.
  milestoneEditOpenGeneration += 1;

  // THE FORMS OF THE MONEY BELONG TO THE PAGE - the money of a leg is the
  // money of the load that is on the screen, and the draft of the money of
  // the load that was left is not the draft of the money of the load that
  // comes.
  addingFinancialFor = null;
  editingFinancialFor = null;
  clearFinancialDrafts();

  // THE FORMS OF UI-3 BELONG TO THE PAGE - the grant of the GIT and the edits
  // of the closed rows are opened on ONE load: the form of the load A may
  // never walk to the load B, and the draft of the load A is not the draft of
  // the load B.
  clearUi3Forms();

  // THE FORMS OF UI-4B BELONG TO THE PAGE - the customers, the contacts and
  // the checklist of a customer belong to the page that is left, and the
  // draft of the form of the page that was left is not the draft of the form
  // of the page that comes.
  clearUi4bForms();

  // THE FORMS OF UI-5 BELONG TO THE PAGE - the transporters, the trucks and
  // the drivers belong to the page that is left, and the draft of the form of
  // the page that was left is not the draft of the form of the page that
  // comes.
  clearUi5Forms();

  // THE FORMS OF UI-6 BELONG TO THE PAGE - the documents, the file that was
  // chosen and the link of an open die with the page that is left.
  clearUi6Forms();

  // THE FORMS OF UI-7 BELONG TO THE PAGE - the requests of a transporter are
  // opened on ONE transporter: the form of the transporter A may never walk
  // to the transporter B, and the draft of the form of the page that was
  // left is not the draft of the form of the page that comes.  THE POP-UP OF
  // THE FINAL STEP STAYS - it writes nothing.
  clearUi7Forms();

  actionMessage = null;

  void render();
});

/**
 * Starts the interface.
 */
async function start(): Promise<void> {
  // The code of the link of the reset is read BEFORE the SDK looks at the
  // address of the browser: a link that is exchanged well takes its code
  // out of the address.
  const code = resetCode();

  // The SDK looks at the address of the browser and exchanges the code of
  // the link of the reset for a session.  The result of that exchange is
  // the ONLY thing that tells the reasons of a link that does not work
  // apart: the code VERIFIER of the flow of PKCE is not in this browser
  // (the link was opened elsewhere) or the server refused the code (the
  // link has expired or it was used already).
  const { error } = await supabase.auth.initialize();

  const { data } = await supabase.auth.getSession();

  session = data.session;

  // The id of the user of that session - the events of the session of the
  // SDK are compared with it, and a difference is a change of the session.
  authUserId = session?.user.id ?? null;

  resetLink = resetLinkState(error, code, session !== null);

  await render();
}

void start();
