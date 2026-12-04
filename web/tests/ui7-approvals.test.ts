import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

import { pathFor, routeFromPath } from '../src/router';

// ---------------------------------------------------------------------------
// THE APPROVAL REQUESTS OF UI-7 - THE PURE CONTRACT.
//
// THE CONTRACT - THE MODULE OF THE APPROVAL REQUESTS (web/src/approvals.ts)
//
//   It is PURE: it holds the column list of the read, the two operations, the
//   labels of the operations, the bodies of the three writes, the rules of the
//   roles, the selection of the request that may carry the final step and the
//   formatter of the instants of SAST.  It talks to no database, it reads no
//   window and it sends no request.
//
//   THE COLUMN LIST
//     APPROVAL_COLUMNS   the TEN columns of public.approval_requests:
//                        id, operation, target_id, requested_by, status, note,
//                        decided_by, decided_at, consumed_by and consumed_at.
//
//   THERE IS NO requested_at
//     The table has no column of the creation: a request has no age and no
//     creation time, and neither the module nor the interface may invent one.
//
//   THE TWO OPERATIONS
//     APPROVAL_OPERATIONS         'transporter_approval' and
//                                 'payment_schedule_confirmation' - and no
//                                 other one;
//     APPROVAL_OPERATION_LABELS    'Transporter approval' and
//                                 'Payment-schedule confirmation'.
//
//   THE FORMS
//     APPROVAL_CREATE_PREFIX    'approval-create:'   + the operation
//     APPROVAL_DECISION_PREFIX  'approval-decision:' + the id of the request
//
//   THE BODIES OF THE THREE WRITES
//     approvalInsert(targetId, operation, note)
//         EXACTLY three keys: operation, target_id and note.  The id, the
//         requester, the status, the decision and the consumption NEVER go
//         out: the trigger of the database owns them.
//     approvalDecision(status)
//         EXACTLY one key: the status - 'approved' or 'rejected'.  The
//         decider and the moment of the decision NEVER go out.
//     transporterApprovalFinal()
//         EXACTLY one key: status - 'approved'.  The approver and the moment
//         of the approval NEVER go out.
//     scheduleConfirmationFinal(callerId)
//         EXACTLY one key: payment_schedule_confirmed_by - the id of the
//         caller, as the signal of the trigger.  The schedule itself, the
//         moment of the confirmation and the consumption NEVER go out.
//
//   THE NOTE
//     approvalNote(text) sends a blank note (or a note of spaces only) as a
//     NULL and any other text AS IT WAS TYPED - it is never trimmed and
//     never shortened.
//
//   THE ROLES
//     canReadApprovals(role)               the four office roles
//     canCreateApprovals(role)             the four office roles
//     canDecideApprovals(role, operation)  management for a transporter
//                                          approval; finance and management
//                                          for a schedule confirmation
//     canFinaliseTransporterApproval(role)  management only
//     canFinaliseScheduleConfirmation(role) finance and management only
//     The roles that get no interface read nothing and write nothing, and a
//     role that is not there is no role.
//
//   THE FINAL STEP
//     eligibleApprovalRequest(rows, callerId, operation, targetId)
//         the ONE request that may carry the final step of the caller: it is
//         approved, it is NOT consumed, the caller DECIDED it, the caller did
//         NOT prepare it, it is of that operation and of that target, and the
//         rows are taken in the order of the trigger - decided_at ASCENDING
//         with a null decided_at LAST, and then the id ASCENDING.
//
//   THE STATE OF A ROW
//     approvalStateOf(row) is 'pending', 'approved', 'rejected' or
//     'consumed' - a consumed request is history and carries no button.
//
//   THE INSTANTS
//     formatSastInstant(value) reads the instant in Africa/Johannesburg and
//     writes 'YYYY-MM-DD HH:mm:ss SAST'.  A null or a broken value is the
//     dash of the interface.  The instant of the BROWSER is never used.
//
//   THE TEXTS
//     APPROVAL_EMPTY_TEXT     'No approval requests for this transporter.'
//     APPROVAL_NO_CHANGE      'No change was saved.'
//     APPROVAL_ACTION_GONE    'This approval action is no longer available.
//                               Nothing was saved.'
//     APPROVAL_ROLE_REFUSAL   'The approval action was not saved: your role
//                               may not do it.'
//     APPROVE_TRANSPORTER_DIALOG and CONFIRM_SCHEDULE_DIALOG - the words of
//     the two confirmations of the final step.
//
// THE RED OF THIS FILE
//   The module of the approval requests does not exist at the head of the
//   branch: the load of it fails and every test that needs it fails with it.
//   The routes, the roles of UI-1 to UI-6 and the scans at the end of the
//   file are GREEN - they are the guard of what must NOT change.
// ---------------------------------------------------------------------------

/** The type of the module of the approval requests. */
type ApprovalsModule = typeof import('../src/approvals');

/**
 * The address of the module of the approval requests.
 *
 * The address is a NAME and not a literal: the module is loaded WHEN A TEST
 * NEEDS IT, so that a module that is not there fails the test that wanted it
 * and leaves the other tests of this file alone.
 */
const SPECIFIER_OF_APPROVALS = '../src/approvals';

/**
 * The module of the approval requests.
 *
 * @returns the module of the approval requests
 */
async function moduleOfApprovals(): Promise<ApprovalsModule> {
  return import(/* @vite-ignore */ SPECIFIER_OF_APPROVALS) as Promise<ApprovalsModule>;
}

/**
 * A row of a request - the shape of the contract.
 *
 * The type is written here and not read from the module on purpose: the file
 * has to be readable and type-checkable while the module is not there yet, and
 * the assertions below are what pins the module to this shape.
 */
interface ApprovalRow {
  id: string;
  operation: string;
  target_id: string;
  requested_by: string;
  status: string;
  note: string | null;
  decided_by: string | null;
  decided_at: string | null;
  consumed_by: string | null;
  consumed_at: string | null;
}

/** The id of the requester of the rows of the tests. */
const REQUESTER = 'a0000000-0000-4000-8000-000000000001';

/** The id of the decider of the rows of the tests. */
const DECIDER = 'a0000000-0000-4000-8000-000000000002';

/** The id of the target of the rows of the tests. */
const TARGET = 'a0000000-0000-4000-8000-000000000003';

/**
 * A row of a request - the fixtures of the tests.
 *
 * @param over the fields that differ from the defaults
 * @returns the row
 */
function aRow(over: Partial<ApprovalRow> = {}): ApprovalRow {
  return {
    id: 'a1000000-0000-4000-8000-000000000001',
    operation: 'transporter_approval',
    target_id: TARGET,
    requested_by: REQUESTER,
    status: 'pending',
    note: null,
    decided_by: null,
    decided_at: null,
    consumed_by: null,
    consumed_at: null,
    ...over,
  };
}

// ---------------------------------------------------------------------------
// THE ROUTES - UI-7 ADDS NO ROUTE OF ITS OWN
// ---------------------------------------------------------------------------

describe('the routes of the transporters - UI-7 adds no route of its own', () => {
  it('reads the list of the transporters', () => {
    expect(routeFromPath('/transporters')).toEqual({ name: 'transporters' });
  });

  it('reads the detail of a transporter', () => {
    expect(routeFromPath(`/transporters/${TARGET}`)).toEqual({
      name: 'transporter',
      id: TARGET,
    });
  });

  it('gives the address of the detail of a transporter', () => {
    expect(pathFor({ name: 'transporter', id: TARGET })).toBe(`/transporters/${TARGET}`);
  });

  it('has NO route of the approval requests', () => {
    // D8: the requests are a SECTION of the detail of a transporter and not a
    // screen of their own - there is no address that opens them.
    expect(routeFromPath('/approvals')).toEqual({ name: 'not-found' });
    expect(routeFromPath('/approval-requests')).toEqual({ name: 'not-found' });
    expect(routeFromPath('/workflow')).toEqual({ name: 'not-found' });
    expect(routeFromPath(`/transporters/${TARGET}/approvals`)).toEqual({ name: 'not-found' });
  });
});

// ---------------------------------------------------------------------------
// THE ROLES OF THE APPROVAL REQUESTS
// ---------------------------------------------------------------------------

describe('the roles of the approval requests', () => {
  it('lets the four office roles read the requests', async () => {
    const approvals = await moduleOfApprovals();

    for (const role of ['finance', 'administration', 'operations', 'management']) {
      expect(approvals.canReadApprovals(role)).toBe(true);
    }
  });

  it('lets NO role without an interface read the requests', async () => {
    const approvals = await moduleOfApprovals();

    for (const role of ['hermes', 'customer', 'transporter', 'no-access', '']) {
      expect(approvals.canReadApprovals(role)).toBe(false);
    }
  });

  it('gives no reader to a role that is not there', async () => {
    const approvals = await moduleOfApprovals();

    expect(approvals.canReadApprovals('chief')).toBe(false);
    expect(approvals.canReadApprovals(null)).toBe(false);
    expect(approvals.canReadApprovals(undefined)).toBe(false);
  });

  it('reads the role of the reader in lower case', async () => {
    const approvals = await moduleOfApprovals();

    expect(approvals.canReadApprovals('Management')).toBe(true);
    expect(approvals.canReadApprovals('  FINANCE  ')).toBe(true);
  });

  it('lets the four office roles prepare a request', async () => {
    const approvals = await moduleOfApprovals();

    for (const role of ['finance', 'administration', 'operations', 'management']) {
      expect(approvals.canCreateApprovals(role)).toBe(true);
    }
  });

  it('lets NO other role prepare a request', async () => {
    const approvals = await moduleOfApprovals();

    for (const role of ['hermes', 'customer', 'transporter', 'chief', '']) {
      expect(approvals.canCreateApprovals(role)).toBe(false);
    }
  });

  it('lets management alone decide a transporter approval', async () => {
    const approvals = await moduleOfApprovals();

    expect(approvals.canDecideApprovals('management', 'transporter_approval')).toBe(true);

    for (const role of ['finance', 'administration', 'operations', 'hermes', '']) {
      expect(approvals.canDecideApprovals(role, 'transporter_approval')).toBe(false);
    }
  });

  it('lets finance and management decide a schedule confirmation', async () => {
    const approvals = await moduleOfApprovals();

    expect(approvals.canDecideApprovals('finance', 'payment_schedule_confirmation')).toBe(true);
    expect(approvals.canDecideApprovals('management', 'payment_schedule_confirmation')).toBe(true);

    for (const role of ['administration', 'operations', 'hermes', '']) {
      expect(approvals.canDecideApprovals(role, 'payment_schedule_confirmation')).toBe(false);
    }
  });

  it('gives no decision to a role that is not there', async () => {
    const approvals = await moduleOfApprovals();

    expect(approvals.canDecideApprovals('chief', 'transporter_approval')).toBe(false);
    expect(approvals.canDecideApprovals(null, 'payment_schedule_confirmation')).toBe(false);
  });

  it('lets management alone finish a transporter approval', async () => {
    const approvals = await moduleOfApprovals();

    expect(approvals.canFinaliseTransporterApproval('management')).toBe(true);

    for (const role of ['finance', 'administration', 'operations', 'hermes', '']) {
      expect(approvals.canFinaliseTransporterApproval(role)).toBe(false);
    }
  });

  it('lets finance and management finish a schedule confirmation', async () => {
    const approvals = await moduleOfApprovals();

    expect(approvals.canFinaliseScheduleConfirmation('finance')).toBe(true);
    expect(approvals.canFinaliseScheduleConfirmation('management')).toBe(true);

    for (const role of ['administration', 'operations', 'hermes', '']) {
      expect(approvals.canFinaliseScheduleConfirmation(role)).toBe(false);
    }
  });
});

// ---------------------------------------------------------------------------
// THE COLUMNS, THE OPERATIONS AND THE TEXTS
// ---------------------------------------------------------------------------

describe('the column list and the constants of UI-7', () => {
  it('reads the ten columns of an approval request', async () => {
    const approvals = await moduleOfApprovals();

    expect([...approvals.APPROVAL_COLUMNS]).toEqual([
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
    ]);
  });

  it('reads the ten columns and no more', async () => {
    const approvals = await moduleOfApprovals();

    expect(approvals.APPROVAL_COLUMNS).toHaveLength(10);
  });

  it('invents NO column of the creation and NO column of the money', async () => {
    const approvals = await moduleOfApprovals();

    expect([...approvals.APPROVAL_COLUMNS]).not.toContain('requested_at');
    expect([...approvals.APPROVAL_COLUMNS]).not.toContain('created_at');
    expect([...approvals.APPROVAL_COLUMNS]).not.toContain('amount');
    expect([...approvals.APPROVAL_COLUMNS]).not.toContain('payment_schedule');
  });

  it('knows the two operations and no other one', async () => {
    const approvals = await moduleOfApprovals();

    expect([...approvals.APPROVAL_OPERATIONS]).toEqual([
      'transporter_approval',
      'payment_schedule_confirmation',
    ]);
  });

  it('names the two operations', async () => {
    const approvals = await moduleOfApprovals();

    expect(approvals.APPROVAL_OPERATION_LABELS.transporter_approval).toBe('Transporter approval');
    expect(approvals.APPROVAL_OPERATION_LABELS.payment_schedule_confirmation).toBe(
      'Payment-schedule confirmation',
    );
  });

  it('names the scope of the two forms', async () => {
    const approvals = await moduleOfApprovals();

    expect(approvals.APPROVAL_CREATE_PREFIX).toBe('approval-create:');
    expect(approvals.APPROVAL_DECISION_PREFIX).toBe('approval-decision:');
  });

  it('names the empty state of the section', async () => {
    const approvals = await moduleOfApprovals();

    expect(approvals.APPROVAL_EMPTY_TEXT).toBe('No approval requests for this transporter.');
  });

  it('names the three local words of a refused write', async () => {
    const approvals = await moduleOfApprovals();

    expect(approvals.APPROVAL_NO_CHANGE).toBe('No change was saved.');
    expect(approvals.APPROVAL_ACTION_GONE).toBe(
      'This approval action is no longer available. Nothing was saved.',
    );
    expect(approvals.APPROVAL_ROLE_REFUSAL).toBe(
      'The approval action was not saved: your role may not do it.',
    );
  });

  it('names the two confirmations of the final step', async () => {
    const approvals = await moduleOfApprovals();

    expect(approvals.APPROVE_TRANSPORTER_DIALOG).toBe(
      'Approve this transporter and consume this approved request? The request cannot be used again.',
    );
    expect(approvals.CONFIRM_SCHEDULE_DIALOG).toBe(
      'Confirm this payment schedule and consume this approved request? The request cannot be used again.',
    );
  });
});

// ---------------------------------------------------------------------------
// THE BODY OF THE PREPARATION
// ---------------------------------------------------------------------------

describe('approvalInsert - the preparation of a request', () => {
  it('sends the operation, the target and the note and nothing else', async () => {
    const approvals = await moduleOfApprovals();

    const body = approvals.approvalInsert(TARGET, 'transporter_approval', 'a note');

    expect(body).toEqual({
      operation: 'transporter_approval',
      target_id: TARGET,
      note: 'a note',
    });
  });

  it('sends exactly three keys', async () => {
    const approvals = await moduleOfApprovals();

    const body = approvals.approvalInsert(TARGET, 'payment_schedule_confirmation', null);

    expect(Object.keys(body).sort()).toEqual(['note', 'operation', 'target_id']);
  });

  it('never sends the fields that belong to the server', async () => {
    const approvals = await moduleOfApprovals();

    const body = approvals.approvalInsert(TARGET, 'transporter_approval', 'a note') as Record<
      string,
      unknown
    >;

    for (const column of [
      'id',
      'requested_by',
      'status',
      'decided_by',
      'decided_at',
      'consumed_by',
      'consumed_at',
    ]) {
      expect(body).not.toHaveProperty(column);
    }
  });

  it('sends no field of the target of the transporter', async () => {
    const approvals = await moduleOfApprovals();

    const body = approvals.approvalInsert(TARGET, 'transporter_approval', null) as Record<
      string,
      unknown
    >;

    expect(body).not.toHaveProperty('status');
    expect(body).not.toHaveProperty('payment_schedule');
    expect(body).not.toHaveProperty('payment_schedule_confirmed_by');
  });

  it('sends a blank note as a NULL', async () => {
    const approvals = await moduleOfApprovals();

    expect(approvals.approvalInsert(TARGET, 'transporter_approval', '').note).toBeNull();
    expect(approvals.approvalInsert(TARGET, 'transporter_approval', '   ').note).toBeNull();
    expect(approvals.approvalInsert(TARGET, 'transporter_approval', null).note).toBeNull();
  });

  it('sends the note as it was typed - it is not trimmed', async () => {
    const approvals = await moduleOfApprovals();

    expect(approvals.approvalInsert(TARGET, 'transporter_approval', '  a note  ').note).toBe(
      '  a note  ',
    );
  });

  it('sends a note that looks like markup as the text that it is', async () => {
    const approvals = await moduleOfApprovals();

    const note = '<img src=x onerror=alert(1)>';

    expect(approvals.approvalInsert(TARGET, 'transporter_approval', note).note).toBe(note);
  });
});

// ---------------------------------------------------------------------------
// THE BODY OF THE DECISION
// ---------------------------------------------------------------------------

describe('approvalDecision - the decision of a decider', () => {
  it('sends the status and nothing else', async () => {
    const approvals = await moduleOfApprovals();

    expect(approvals.approvalDecision('approved')).toEqual({ status: 'approved' });
    expect(approvals.approvalDecision('rejected')).toEqual({ status: 'rejected' });
  });

  it('sends exactly one key', async () => {
    const approvals = await moduleOfApprovals();

    expect(Object.keys(approvals.approvalDecision('approved'))).toEqual(['status']);
  });

  it('never sends the decider, the moment, the note or the consumption', async () => {
    const approvals = await moduleOfApprovals();

    const body = approvals.approvalDecision('approved') as Record<string, unknown>;

    for (const column of [
      'decided_by',
      'decided_at',
      'note',
      'consumed_by',
      'consumed_at',
      'requested_by',
      'target_id',
      'operation',
    ]) {
      expect(body).not.toHaveProperty(column);
    }
  });
});

// ---------------------------------------------------------------------------
// THE BODIES OF THE TWO FINAL STEPS
// ---------------------------------------------------------------------------

describe('transporterApprovalFinal - the approval of the transporter', () => {
  it('sends the status only', async () => {
    const approvals = await moduleOfApprovals();

    expect(approvals.transporterApprovalFinal()).toEqual({ status: 'approved' });
  });

  it('never sends the approver, the moment or the consumption', async () => {
    const approvals = await moduleOfApprovals();

    const body = approvals.transporterApprovalFinal() as Record<string, unknown>;

    for (const column of [
      'approved_by',
      'approved_at',
      'consumed_by',
      'consumed_at',
      'requested_by',
      'payment_schedule',
    ]) {
      expect(body).not.toHaveProperty(column);
    }
  });
});

describe('scheduleConfirmationFinal - the confirmation of the payment schedule', () => {
  it('sends the confirmer of the caller and nothing else', async () => {
    const approvals = await moduleOfApprovals();

    expect(approvals.scheduleConfirmationFinal(DECIDER)).toEqual({
      payment_schedule_confirmed_by: DECIDER,
    });
  });

  it('sends exactly one key', async () => {
    const approvals = await moduleOfApprovals();

    expect(Object.keys(approvals.scheduleConfirmationFinal(DECIDER))).toEqual([
      'payment_schedule_confirmed_by',
    ]);
  });

  it('never sends the schedule, the moment or the consumption', async () => {
    const approvals = await moduleOfApprovals();

    const body = approvals.scheduleConfirmationFinal(DECIDER) as Record<string, unknown>;

    for (const column of [
      'payment_schedule',
      'payment_schedule_confirmed_at',
      'consumed_by',
      'consumed_at',
      'status',
      'approved_by',
      'approved_at',
    ]) {
      expect(body).not.toHaveProperty(column);
    }
  });
});

// ---------------------------------------------------------------------------
// THE ELIGIBLE REQUEST OF THE FINAL STEP
// ---------------------------------------------------------------------------

describe('eligibleApprovalRequest - the request that may carry the final step', () => {
  it('takes the approved and unconsumed request that the caller decided', async () => {
    const approvals = await moduleOfApprovals();

    const row = aRow({ status: 'approved', decided_by: DECIDER, decided_at: '2026-02-01T09:00:00Z' });

    const found = approvals.eligibleApprovalRequest([row], DECIDER, 'transporter_approval', TARGET);

    expect(found?.id).toBe(row.id);
  });

  it('takes NO row when there is none', async () => {
    const approvals = await moduleOfApprovals();

    expect(approvals.eligibleApprovalRequest([], DECIDER, 'transporter_approval', TARGET)).toBeNull();
  });

  it('takes NO pending request', async () => {
    const approvals = await moduleOfApprovals();

    const row = aRow({ status: 'pending' });

    expect(
      approvals.eligibleApprovalRequest([row], DECIDER, 'transporter_approval', TARGET),
    ).toBeNull();
  });

  it('takes NO rejected request', async () => {
    const approvals = await moduleOfApprovals();

    const row = aRow({ status: 'rejected', decided_by: DECIDER, decided_at: '2026-02-01T09:00:00Z' });

    expect(
      approvals.eligibleApprovalRequest([row], DECIDER, 'transporter_approval', TARGET),
    ).toBeNull();
  });

  it('takes NO consumed request - it is history', async () => {
    const approvals = await moduleOfApprovals();

    const row = aRow({
      status: 'approved',
      decided_by: DECIDER,
      decided_at: '2026-02-01T09:00:00Z',
      consumed_by: DECIDER,
      consumed_at: '2026-02-01T10:00:00Z',
    });

    expect(
      approvals.eligibleApprovalRequest([row], DECIDER, 'transporter_approval', TARGET),
    ).toBeNull();
  });

  it('takes NO request that the caller prepared - the requester may never finish it', async () => {
    const approvals = await moduleOfApprovals();

    const row = aRow({
      status: 'approved',
      requested_by: DECIDER,
      decided_by: DECIDER,
      decided_at: '2026-02-01T09:00:00Z',
    });

    expect(
      approvals.eligibleApprovalRequest([row], DECIDER, 'transporter_approval', TARGET),
    ).toBeNull();
  });

  it('takes NO request that another user decided', async () => {
    const approvals = await moduleOfApprovals();

    const row = aRow({
      status: 'approved',
      decided_by: REQUESTER,
      decided_at: '2026-02-01T09:00:00Z',
    });

    expect(
      approvals.eligibleApprovalRequest([row], DECIDER, 'transporter_approval', TARGET),
    ).toBeNull();
  });

  it('takes NO request of another operation', async () => {
    const approvals = await moduleOfApprovals();

    const row = aRow({
      operation: 'payment_schedule_confirmation',
      status: 'approved',
      decided_by: DECIDER,
      decided_at: '2026-02-01T09:00:00Z',
    });

    expect(
      approvals.eligibleApprovalRequest([row], DECIDER, 'transporter_approval', TARGET),
    ).toBeNull();
  });

  it('takes NO request of another target', async () => {
    const approvals = await moduleOfApprovals();

    const row = aRow({
      target_id: 'a0000000-0000-4000-8000-000000000009',
      status: 'approved',
      decided_by: DECIDER,
      decided_at: '2026-02-01T09:00:00Z',
    });

    expect(
      approvals.eligibleApprovalRequest([row], DECIDER, 'transporter_approval', TARGET),
    ).toBeNull();
  });

  it('takes the OLDEST of the duplicates - the order of the trigger', async () => {
    const approvals = await moduleOfApprovals();

    const older = aRow({
      id: 'a1000000-0000-4000-8000-000000000002',
      status: 'approved',
      decided_by: DECIDER,
      decided_at: '2026-02-01T08:00:00Z',
    });
    const newer = aRow({
      id: 'a1000000-0000-4000-8000-000000000003',
      status: 'approved',
      decided_by: DECIDER,
      decided_at: '2026-02-01T09:00:00Z',
    });

    const found = approvals.eligibleApprovalRequest(
      [newer, older],
      DECIDER,
      'transporter_approval',
      TARGET,
    );

    expect(found?.id).toBe(older.id);
  });

  it('takes the row of the smaller id when the two rows carry the same moment', async () => {
    const approvals = await moduleOfApprovals();

    const first = aRow({
      id: 'a1000000-0000-4000-8000-000000000002',
      status: 'approved',
      decided_by: DECIDER,
      decided_at: '2026-02-01T08:00:00Z',
    });
    const second = aRow({
      id: 'a1000000-0000-4000-8000-000000000001',
      status: 'approved',
      decided_by: DECIDER,
      decided_at: '2026-02-01T08:00:00Z',
    });

    const found = approvals.eligibleApprovalRequest(
      [second, first],
      DECIDER,
      'transporter_approval',
      TARGET,
    );

    expect(found?.id).toBe(second.id);
  });

  it('gives EVERY decider its own eligible set', async () => {
    const approvals = await moduleOfApprovals();

    const mine = aRow({
      id: 'a1000000-0000-4000-8000-000000000002',
      status: 'approved',
      decided_by: DECIDER,
      decided_at: '2026-02-01T09:00:00Z',
    });
    const other = aRow({
      id: 'a1000000-0000-4000-8000-000000000003',
      status: 'approved',
      decided_by: REQUESTER,
      decided_at: '2026-02-01T08:00:00Z',
    });

    const found = approvals.eligibleApprovalRequest(
      [mine, other],
      DECIDER,
      'transporter_approval',
      TARGET,
    );

    expect(found?.id).toBe(mine.id);
  });
});

// ---------------------------------------------------------------------------
// THE STATE OF A ROW AND THE BUTTONS OF A ROW
// ---------------------------------------------------------------------------

describe('approvalStateOf - the state of a request', () => {
  it('reads a pending request', async () => {
    const approvals = await moduleOfApprovals();

    expect(approvals.approvalStateOf(aRow({ status: 'pending' }))).toBe('pending');
  });

  it('reads an approved request', async () => {
    const approvals = await moduleOfApprovals();

    expect(approvals.approvalStateOf(aRow({ status: 'approved' }))).toBe('approved');
  });

  it('reads a rejected request', async () => {
    const approvals = await moduleOfApprovals();

    expect(approvals.approvalStateOf(aRow({ status: 'rejected' }))).toBe('rejected');
  });

  it('reads a consumed request - it is history', async () => {
    const approvals = await moduleOfApprovals();

    const row = aRow({
      status: 'approved',
      consumed_by: DECIDER,
      consumed_at: '2026-02-01T10:00:00Z',
    });

    expect(approvals.approvalStateOf(row)).toBe('consumed');
  });
});

describe('mayDecideRequest - the decision of a row', () => {
  it('lets another management user decide a pending transporter approval', async () => {
    const approvals = await moduleOfApprovals();

    expect(approvals.mayDecideRequest(aRow({ status: 'pending' }), DECIDER, 'management')).toBe(
      true,
    );
  });

  it('lets another finance user decide a pending schedule confirmation', async () => {
    const approvals = await moduleOfApprovals();

    const row = aRow({ status: 'pending', operation: 'payment_schedule_confirmation' });

    expect(approvals.mayDecideRequest(row, DECIDER, 'finance')).toBe(true);
  });

  it('gives NO decision to the requester', async () => {
    const approvals = await moduleOfApprovals();

    const row = aRow({ status: 'pending', requested_by: DECIDER });

    expect(approvals.mayDecideRequest(row, DECIDER, 'management')).toBe(false);
  });

  it('gives NO decision to the wrong role', async () => {
    const approvals = await moduleOfApprovals();

    expect(approvals.mayDecideRequest(aRow({ status: 'pending' }), DECIDER, 'administration')).toBe(
      false,
    );
    expect(approvals.mayDecideRequest(aRow({ status: 'pending' }), DECIDER, 'operations')).toBe(
      false,
    );
  });

  it('gives NO decision to a decided request', async () => {
    const approvals = await moduleOfApprovals();

    const row = aRow({ status: 'approved', decided_by: DECIDER, decided_at: '2026-02-01T09:00:00Z' });

    expect(approvals.mayDecideRequest(row, DECIDER, 'management')).toBe(false);
  });
});

describe('mayFinaliseRequest - the final step of a row', () => {
  const target = { status: 'draft', payment_schedule_confirmed_by: null };

  it('lets the decider finish the transporter approval', async () => {
    const approvals = await moduleOfApprovals();

    const row = aRow({ status: 'approved', decided_by: DECIDER, decided_at: '2026-02-01T09:00:00Z' });

    expect(
      approvals.mayFinaliseRequest([row], row, DECIDER, 'management', 'transporter_approval', target),
    ).toBe(true);
  });

  it('lets the decider finish the schedule confirmation', async () => {
    const approvals = await moduleOfApprovals();

    const row = aRow({
      operation: 'payment_schedule_confirmation',
      status: 'approved',
      decided_by: DECIDER,
      decided_at: '2026-02-01T09:00:00Z',
    });

    expect(
      approvals.mayFinaliseRequest([row], row, DECIDER, 'finance', 'payment_schedule_confirmation', target),
    ).toBe(true);
  });

  it('gives NO final step to the requester', async () => {
    const approvals = await moduleOfApprovals();

    const row = aRow({
      status: 'approved',
      requested_by: DECIDER,
      decided_by: DECIDER,
      decided_at: '2026-02-01T09:00:00Z',
    });

    expect(
      approvals.mayFinaliseRequest([row], row, DECIDER, 'management', 'transporter_approval', target),
    ).toBe(false);
  });

  it('gives NO final step to the wrong role', async () => {
    const approvals = await moduleOfApprovals();

    const row = aRow({ status: 'approved', decided_by: DECIDER, decided_at: '2026-02-01T09:00:00Z' });

    expect(
      approvals.mayFinaliseRequest([row], row, DECIDER, 'finance', 'transporter_approval', target),
    ).toBe(false);
  });

  it('gives NO final step to a target that is already approved', async () => {
    const approvals = await moduleOfApprovals();

    const row = aRow({ status: 'approved', decided_by: DECIDER, decided_at: '2026-02-01T09:00:00Z' });

    expect(
      approvals.mayFinaliseRequest(
        [row],
        row,
        DECIDER,
        'management',
        'transporter_approval',
        { status: 'approved', payment_schedule_confirmed_by: null },
      ),
    ).toBe(false);
  });

  it('gives NO final step to a schedule that is already confirmed', async () => {
    const approvals = await moduleOfApprovals();

    const row = aRow({
      operation: 'payment_schedule_confirmation',
      status: 'approved',
      decided_by: DECIDER,
      decided_at: '2026-02-01T09:00:00Z',
    });

    expect(
      approvals.mayFinaliseRequest(
        [row],
        row,
        DECIDER,
        'finance',
        'payment_schedule_confirmation',
        { status: 'draft', payment_schedule_confirmed_by: REQUESTER },
      ),
    ).toBe(false);
  });

  it('gives the final step to the NEXT eligible request only', async () => {
    const approvals = await moduleOfApprovals();

    const older = aRow({
      id: 'a1000000-0000-4000-8000-000000000002',
      status: 'approved',
      decided_by: DECIDER,
      decided_at: '2026-02-01T08:00:00Z',
    });
    const newer = aRow({
      id: 'a1000000-0000-4000-8000-000000000003',
      status: 'approved',
      decided_by: DECIDER,
      decided_at: '2026-02-01T09:00:00Z',
    });

    expect(
      approvals.mayFinaliseRequest(
        [older, newer],
        newer,
        DECIDER,
        'management',
        'transporter_approval',
        target,
      ),
    ).toBe(false);

    expect(
      approvals.mayFinaliseRequest(
        [older, newer],
        older,
        DECIDER,
        'management',
        'transporter_approval',
        target,
      ),
    ).toBe(true);
  });

  it('gives NO final step to a consumed request', async () => {
    const approvals = await moduleOfApprovals();

    const row = aRow({
      status: 'approved',
      decided_by: DECIDER,
      decided_at: '2026-02-01T09:00:00Z',
      consumed_by: DECIDER,
      consumed_at: '2026-02-01T10:00:00Z',
    });

    expect(
      approvals.mayFinaliseRequest([row], row, DECIDER, 'management', 'transporter_approval', target),
    ).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// THE INSTANTS OF SAST
// ---------------------------------------------------------------------------

describe('formatSastInstant - the instants of the office', () => {
  it('reads an instant in SAST and never in the zone of the browser', async () => {
    const approvals = await moduleOfApprovals();

    expect(approvals.formatSastInstant('2026-02-01T09:00:00.000Z')).toBe(
      '2026-02-01 11:00:00 SAST',
    );
  });

  it('reads the day of SAST and not the day of UTC', async () => {
    const approvals = await moduleOfApprovals();

    expect(approvals.formatSastInstant('2026-02-01T22:30:00.000Z')).toBe(
      '2026-02-02 00:30:00 SAST',
    );
  });

  it('reads the day of SAST at the midnight of the office', async () => {
    const approvals = await moduleOfApprovals();

    expect(approvals.formatSastInstant('2026-01-31T21:59:59.000Z')).toBe(
      '2026-01-31 23:59:59 SAST',
    );
  });

  it('writes a null instant as the dash of the interface', async () => {
    const approvals = await moduleOfApprovals();

    expect(approvals.formatSastInstant(null)).toBe('-');
    expect(approvals.formatSastInstant(undefined)).toBe('-');
    expect(approvals.formatSastInstant('')).toBe('-');
  });

  it('writes a broken instant as the dash of the interface', async () => {
    const approvals = await moduleOfApprovals();

    expect(approvals.formatSastInstant('not a moment')).toBe('-');
    expect(approvals.formatSastInstant('2026-13-45T99:00:00Z')).toBe('-');
  });

  it('carries the seconds and never a fraction of a second', async () => {
    const approvals = await moduleOfApprovals();

    expect(approvals.formatSastInstant('2026-02-01T09:00:00.987Z')).toBe(
      '2026-02-01 11:00:00 SAST',
    );
  });
});

// ---------------------------------------------------------------------------
// THE GUARDS OF THE SOURCES - WHAT MUST NOT CHANGE
// ---------------------------------------------------------------------------

/**
 * The root of the sources of the interface.
 *
 * @returns the folder of the sources
 */
function srcRoot(): string {
  const candidates = [join(process.cwd(), 'src'), join(process.cwd(), 'web', 'src')];

  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }

  throw new Error('the sources of the interface (web/src) were not found');
}

/**
 * Every file under a folder.
 *
 * @param folder the folder
 * @returns the paths of the files
 */
function filesOf(folder: string): string[] {
  const found: string[] = [];

  for (const entry of readdirSync(folder)) {
    const path = join(folder, entry);

    if (statSync(path).isDirectory()) {
      found.push(...filesOf(path));
      continue;
    }

    found.push(path);
  }

  return found;
}

/**
 * The code of a file - the comments are taken away.
 *
 * @param text the text of the file
 * @returns the code
 */
function codeOf(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

/**
 * A WRITE of innerHTML - the text of the database would become markup.
 *
 * A COMPARISON of innerHTML is NOT a write and may not be reported: main.ts
 * reads the markup of the app to know whether the screen has to be painted
 * again (`app.innerHTML === node.outerHTML`) and that read writes nothing.
 *
 * THE WRITES THAT THE SCAN CATCHES
 *   x.innerHTML = ...      x.innerHTML += ...
 *   x.innerHTML ??= ...    x.innerHTML &&= ...    x.innerHTML ||= ...
 *   x['innerHTML'] = ...
 *
 * THE READS THAT THE SCAN LEAVES ALONE
 *   x.innerHTML === y      x.innerHTML == y       x.innerHTML != y
 *   x.innerHTML !== y      x.innerHTML >= y       x.innerHTML <= y
 */
const WRITE_OF_MARKUP =
  /(?:\.\s*innerHTML|\[\s*['"`]innerHTML['"`]\s*\])\s*(?:\*\*|\?\?|&&|\|\||[+\-*/%&|^])?\s*=(?!=)/;

describe('the guard of the sources of UI-7', () => {
  it('has NO innerHTML anywhere - the text of the database is never markup', () => {
    const offences: string[] = [];
    const root = srcRoot();

    for (const file of filesOf(root)) {
      const text = codeOf(readFileSync(file, 'utf8'));

      if (WRITE_OF_MARKUP.test(text)) offences.push(`${relative(root, file)} uses innerHTML`);
    }

    expect(offences).toEqual([]);
  });

  it('has NO delete of an approval request', () => {
    const offences: string[] = [];
    const root = srcRoot();

    for (const file of filesOf(root)) {
      const text = codeOf(readFileSync(file, 'utf8'));
      const chains = text.matchAll(/\.from\(\s*['"`]approval_requests['"`]\)/g);

      for (const chain of chains) {
        const after = text.slice((chain.index ?? 0) + chain[0].length);
        const end = after.search(/;/);
        const window = end === -1 ? after : after.slice(0, end);

        if (window.includes('.delete(')) {
          offences.push(`${relative(root, file)} deletes a row of approval_requests`);
        }
      }
    }

    expect(offences).toEqual([]);
  });

  it('never writes the consumption of a request from the interface', () => {
    const offences: string[] = [];
    const root = srcRoot();

    for (const file of filesOf(root)) {
      const text = codeOf(readFileSync(file, 'utf8'));

      if (/consumed_at\s*:/.test(text) || /consumed_by\s*:/.test(text)) {
        offences.push(`${relative(root, file)} writes a field of the consumption`);
      }
    }

    expect(offences).toEqual([]);
  });

  it('never writes the decider or the moment of the decision from the interface', () => {
    const offences: string[] = [];
    const root = srcRoot();

    for (const file of filesOf(root)) {
      const text = codeOf(readFileSync(file, 'utf8'));

      if (/decided_by\s*:/.test(text) || /decided_at\s*:/.test(text)) {
        offences.push(`${relative(root, file)} writes a field of the decision`);
      }
    }

    expect(offences).toEqual([]);
  });

  it('keeps the sources of the interface free of the rounding of a number', () => {
    const offences: string[] = [];
    const root = srcRoot();
    const banned = [
      'toFixed(',
      'toPrecision(',
      'Math.round(',
      'Math.floor(',
      'Math.ceil(',
      'Math.trunc(',
      'parseFloat(',
      'Intl.NumberFormat(',
    ];

    for (const file of filesOf(root)) {
      const text = readFileSync(file, 'utf8');

      for (const name of banned) {
        if (text.includes(name)) offences.push(`${relative(root, file)} carries "${name}"`);
      }
    }

    expect(offences).toEqual([]);
  });

  it('keeps the scan of the rounding of the money without an allow-list', () => {
    const scan = codeOf(readFileSync(join(process.cwd(), 'tests', 'no-js-rounding.test.ts'), 'utf8'));

    expect(scan).not.toMatch(/ALLOW|EXCEPT|IGNORE/i);
  });
});
