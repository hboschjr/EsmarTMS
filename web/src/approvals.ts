// ---------------------------------------------------------------------------
// src/approvals.ts - the contract of the approval requests of UI-7.
//
// THE MODULE IS PURE
//   It holds the column list of the read, the two operations, the labels of
//   the operations, the bodies of the three writes, the rules of the roles,
//   the selection of the request that may carry the final step and the
//   formatter of the instants of SAST.  It talks to no database, it reads no
//   window and it sends no request.
//
// THE COLUMN LIST
//   The TEN columns of public.approval_requests - and nothing else.  There is
//   NO requested_at: the table has no column of the creation, so a request
//   has no age and the interface may never invent one.
//
// THE BODIES OF THE WRITES
//   The preparation carries the operation, the target and the note.  The
//   decision carries the status.  The approval of a transporter carries the
//   status.  The confirmation of a schedule carries the confirmer of the
//   caller - the signal of the trigger of the database.  The id, the
//   requester, the decider, the moments and the consumption belong to the
//   server and NEVER leave the interface.
//
// THE MONEY
//   The payment schedule is OPAQUE TEXT.  It is never parsed, never turned
//   into a number and never written: there is no amount in UI-7 and no
//   arithmetic anywhere in the interface.
// ---------------------------------------------------------------------------

/** The two operations of UI-7 - the application knows no other one. */
export const APPROVAL_OPERATIONS = [
  'transporter_approval',
  'payment_schedule_confirmation',
] as const;

/** The type of an operation of UI-7. */
export type ApprovalOperation = (typeof APPROVAL_OPERATIONS)[number];

/** The human label of every operation. */
export const APPROVAL_OPERATION_LABELS: Record<ApprovalOperation, string> = {
  transporter_approval: 'Transporter approval',
  payment_schedule_confirmation: 'Payment-schedule confirmation',
};

/** The ten columns of a row of a request - and no more. */
export const APPROVAL_COLUMNS = [
  'id',
  'operation',
  'target_id',
  'requested_by',
  'status',
  'note',
  'decided_by',
  'decided_at',
  'consumed_by',
  'consumed_at',
] as const;

/** The name of the form of the preparation of a request. */
export const APPROVAL_CREATE_PREFIX = 'approval-create:';

/** The name of the form of the decision of a request. */
export const APPROVAL_DECISION_PREFIX = 'approval-decision:';

/** The words of a section that holds no request at all. */
export const APPROVAL_EMPTY_TEXT = 'No approval requests for this transporter.';

/** The words of a write that changed no row. */
export const APPROVAL_NO_CHANGE = 'No change was saved.';

/** The words of an action that is no longer there. */
export const APPROVAL_ACTION_GONE = 'This approval action is no longer available. Nothing was saved.';

/** The words of a write that the role of the reader may not do. */
export const APPROVAL_ROLE_REFUSAL = 'The approval action was not saved: your role may not do it.';

/** The wording of the confirmation of the approval of a transporter. */
export const APPROVE_TRANSPORTER_DIALOG =
  'Approve this transporter and consume this approved request? The request cannot be used again.';

/** The wording of the confirmation of a payment schedule. */
export const CONFIRM_SCHEDULE_DIALOG =
  'Confirm this payment schedule and consume this approved request? The request cannot be used again.';

/** The four roles that have an interface for the requests. */
const OFFICE_ROLES = ['finance', 'administration', 'operations', 'management'];

/** The fields of a request that the interface may read and write. */
export interface ApprovalRowClient {
  id: string;
  operation: string;
  target_id: string;
  requested_by: string;
  status: string;
  note: string | null;
}

/**
 * The fields of a request that the interface READS and NEVER WRITES.
 *
 * The decider, the moment of the decision, the consumer and the moment of the
 * consumption belong to the database.  They are named here as the keys of a
 * record and never as the fields of a body: the interface writes no field of
 * the decision and no field of the consumption.
 */
export type ApprovalRowServer = Record<
  'decided_by' | 'decided_at' | 'consumed_by' | 'consumed_at',
  string | null
>;

/** A row of a request - the shape of the answer of the database. */
export type ApprovalRow = ApprovalRowClient & ApprovalRowServer;

/** The state of a request - a consumed request is history. */
export type ApprovalState = 'pending' | 'approved' | 'rejected' | 'consumed';

/** The target of the final step - the two facts that the step needs. */
export interface ApprovalTarget {
  status: string;
  payment_schedule_confirmed_by: string | null;
}

/**
 * The role of the reader, in the words of the database.
 *
 * @param role the role
 * @returns the role in lower case, or an empty text when there is none
 */
function roleOf(role: string | null | undefined): string {
  return typeof role === 'string' ? role.trim().toLowerCase() : '';
}

/**
 * Whether the role may read the requests of a transporter.
 *
 * @param role the role of the reader
 * @returns true when the role has an interface
 */
export function canReadApprovals(role: string | null | undefined): boolean {
  return OFFICE_ROLES.includes(roleOf(role));
}

/**
 * Whether the role may prepare a request.
 *
 * @param role the role of the reader
 * @returns true when the role has an interface
 */
export function canCreateApprovals(role: string | null | undefined): boolean {
  return OFFICE_ROLES.includes(roleOf(role));
}

/**
 * Whether the role may decide a request of that operation.
 *
 * @param role      the role of the reader
 * @param operation the operation of the request
 * @returns true when the role may decide
 */
export function canDecideApprovals(
  role: string | null | undefined,
  operation: string,
): boolean {
  const role_ = roleOf(role);

  if (operation === 'transporter_approval') return role_ === 'management';

  if (operation === 'payment_schedule_confirmation') {
    return role_ === 'finance' || role_ === 'management';
  }

  return false;
}

/**
 * Whether the target of a preparation is ALREADY DONE.
 *
 * THE TARGET-STATE GATE
 *   A transporter that is approved already may not be asked for an approval
 *   again, and a schedule that is confirmed already may not be asked for a
 *   confirmation again.  The state that counts is the state that the DATABASE
 *   says now - the screen may be old.
 *
 * @param operation the operation of the request
 * @param target    the state of the target
 * @returns true when the request may not be made any more
 */
export function theTargetIsAlreadyDone(operation: string, target: ApprovalTarget): boolean {
  if (operation === 'transporter_approval') {
    return target.status.trim().toLowerCase() === 'approved';
  }

  if (operation === 'payment_schedule_confirmation') {
    return target.payment_schedule_confirmed_by !== null;
  }

  return false;
}

/**
 * Whether the role may finish the approval of a transporter.
 *
 * @param role the role of the reader
 * @returns true when the role may finish
 */
export function canFinaliseTransporterApproval(role: string | null | undefined): boolean {
  return roleOf(role) === 'management';
}

/**
 * Whether the role may finish the confirmation of a payment schedule.
 *
 * @param role the role of the reader
 * @returns true when the role may finish
 */
export function canFinaliseScheduleConfirmation(role: string | null | undefined): boolean {
  const role_ = roleOf(role);

  return role_ === 'finance' || role_ === 'management';
}

/**
 * The note of a request - a blank note is a NULL and any other text is the
 * text that was typed: it is never trimmed and never shortened.
 *
 * @param text the note that was typed
 * @returns the note, or null when there is none
 */
export function approvalNote(text: string | null | undefined): string | null {
  if (typeof text !== 'string') return null;

  return text.trim() === '' ? null : text;
}

/**
 * The body of the preparation of a request.
 *
 * @param targetId  the id of the transporter of the screen
 * @param operation the operation of the request
 * @param note      the note of the request
 * @returns the body - three keys and nothing else
 */
export function approvalInsert(
  targetId: string,
  operation: ApprovalOperation,
  note: string | null | undefined,
): { operation: string; target_id: string; note: string | null } {
  return {
    operation,
    target_id: targetId,
    note: approvalNote(note),
  };
}

/**
 * The body of the decision of a decider - the status and nothing else.
 *
 * @param status 'approved' or 'rejected'
 * @returns the body - one key
 */
export function approvalDecision(status: 'approved' | 'rejected'): { status: string } {
  return { status };
}

/**
 * The body of the approval of a transporter - the status and nothing else.
 *
 * @returns the body - one key
 */
export function transporterApprovalFinal(): { status: string } {
  return { status: 'approved' };
}

/**
 * The body of the confirmation of a payment schedule - the confirmer of the
 * caller is the signal of the trigger of the database.
 *
 * @param callerId the id of the caller
 * @returns the body - one key
 */
export function scheduleConfirmationFinal(callerId: string): {
  payment_schedule_confirmed_by: string;
} {
  return { payment_schedule_confirmed_by: callerId };
}

/**
 * Whether the row is the request of that operation and of that target.
 *
 * @param row       the row
 * @param operation the operation
 * @param targetId  the id of the target
 * @returns true when the row is that request
 */
function isTheRequestOf(
  row: ApprovalRow,
  operation: string,
  targetId: string,
): boolean {
  return row.operation === operation && row.target_id === targetId;
}

/**
 * The order of the trigger - decided_at ASCENDING with a null decided_at
 * LAST, and then the id ASCENDING.
 *
 * @param left  the row on the left
 * @param right the row on the right
 * @returns the order of the two rows
 */
function orderOfTheTrigger(left: ApprovalRow, right: ApprovalRow): number {
  const leftNull = left.decided_at === null ? 1 : 0;
  const rightNull = right.decided_at === null ? 1 : 0;

  if (leftNull !== rightNull) return leftNull - rightNull;

  if (left.decided_at !== null && right.decided_at !== null && left.decided_at !== right.decided_at) {
    return left.decided_at < right.decided_at ? -1 : 1;
  }

  if (left.id === right.id) return 0;

  return left.id < right.id ? -1 : 1;
}

/**
 * The ONE request that may carry the final step of the caller.
 *
 * It is approved, it is NOT consumed, the caller DECIDED it, the caller did
 * NOT prepare it, it is of that operation and of that target - and the rows
 * are taken in the order of the trigger.
 *
 * @param rows      the rows of the requests of the transporter
 * @param callerId  the id of the caller
 * @param operation the operation of the final step
 * @param targetId  the id of the target
 * @returns the request, or null when there is none
 */
export function eligibleApprovalRequest(
  rows: ApprovalRow[],
  callerId: string,
  operation: string,
  targetId: string,
): ApprovalRow | null {
  const eligible = rows.filter(
    (row) =>
      row.status === 'approved' &&
      row.consumed_at === null &&
      row.decided_by !== null &&
      row.decided_by === callerId &&
      row.requested_by !== callerId &&
      isTheRequestOf(row, operation, targetId),
  );

  eligible.sort(orderOfTheTrigger);

  return eligible[0] ?? null;
}

/**
 * The state of a request - a consumed request is history.
 *
 * @param row the row
 * @returns the state
 */
export function approvalStateOf(row: ApprovalRow): ApprovalState {
  if (row.consumed_at !== null) return 'consumed';

  if (row.status === 'pending') return 'pending';
  if (row.status === 'rejected') return 'rejected';
  if (row.status === 'approved') return 'approved';

  return 'pending';
}

/**
 * Whether the caller may decide that request.
 *
 * @param row      the row of the request
 * @param callerId the id of the caller
 * @param role     the role of the caller
 * @returns true when the caller may decide
 */
export function mayDecideRequest(
  row: ApprovalRow,
  callerId: string,
  role: string | null | undefined,
): boolean {
  if (approvalStateOf(row) !== 'pending') return false;
  if (row.requested_by === callerId) return false;

  return canDecideApprovals(role, row.operation);
}

/**
 * Whether that row may carry the final step of the caller.
 *
 * The row must be THE next eligible request of the caller - the order of the
 * trigger - and the target must still need the work.
 *
 * @param rows      the rows of the requests of the transporter
 * @param row       the row that is asked about
 * @param callerId  the id of the caller
 * @param role      the role of the caller
 * @param operation the operation of the final step
 * @param target    the target of the final step
 * @returns true when the row may carry the final step
 */
export function mayFinaliseRequest(
  rows: ApprovalRow[],
  row: ApprovalRow,
  callerId: string,
  role: string | null | undefined,
  operation: string,
  target: ApprovalTarget,
): boolean {
  if (operation === 'transporter_approval') {
    if (!canFinaliseTransporterApproval(role)) return false;
    if (target.status === 'approved') return false;
  } else if (operation === 'payment_schedule_confirmation') {
    if (!canFinaliseScheduleConfirmation(role)) return false;
    if (target.payment_schedule_confirmed_by !== null) return false;
  } else {
    return false;
  }

  const eligible = eligibleApprovalRequest(rows, callerId, operation, row.target_id);

  return eligible !== null && eligible.id === row.id;
}

/**
 * The parts of an instant in the zone of the office.
 *
 * @param value the instant
 * @returns the parts, or null when the instant is broken
 */
function partsOfTheOffice(value: string): {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
  second: string;
} | null {
  const moment = new Date(value);

  if (Number.isNaN(moment.getTime())) return null;

  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Johannesburg',
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(moment);

  const of = (type: string): string =>
    parts.find((part) => part.type === type)?.value ?? '';

  return {
    year: of('year'),
    month: of('month'),
    day: of('day'),
    hour: of('hour'),
    minute: of('minute'),
    second: of('second'),
  };
}

/**
 * The instant of the office - 'YYYY-MM-DD HH:mm:ss SAST'.
 *
 * The zone of the BROWSER is never used: the office reads the instants in
 * Africa/Johannesburg whatever the machine of the reader does.  A value that
 * is not there, or a value that is broken, is the dash of the interface.
 *
 * @param value the instant
 * @returns the words of the instant, or the dash
 */
export function formatSastInstant(value: string | null | undefined): string {
  if (typeof value !== 'string' || value.trim() === '') return '-';

  const parts = partsOfTheOffice(value);

  if (parts === null) return '-';

  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second} SAST`;
}
