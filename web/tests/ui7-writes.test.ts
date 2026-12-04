import { beforeEach, describe, expect, it, vi } from 'vitest';

// ---------------------------------------------------------------------------
// THE WRITES OF UI-7 - A WRITE THAT CHANGED NO ROW IS NOT A SUCCESS.
//
// EVERY WRITE ANSWERS THE SAME WAY
//   { ok, message, row }:
//   * ok is true ONLY when the database changed a row;
//   * message is the refusal of the server UNCHANGED (error.message) or
//     exactly "No change was saved." when the write changed no row;
//   * row is the row that the database returned - the interface believes
//     nothing but the row of the server.
//
// THE FOUR WRITES OF UI-7 (web/src/api.ts)
//   createApprovalRequest(payload)      the PREPARATION of a request - the
//                                        INSERT of public.approval_requests;
//   decideApprovalRequest(id, payload)   the DECISION of a decider - the PATCH
//                                        of a PENDING and UNCONSUMED row;
//   approveTransporter(id)               the FINAL STEP of the approval of a
//                                        transporter - the PATCH of the row
//                                        that is not approved yet;
//   confirmPaymentSchedule(id, caller)   the FINAL STEP of the confirmation of
//                                        a payment schedule - the PATCH of
//                                        the row whose confirmer is null.
//
// THE ANSWER THAT CHANGED NO ROW
//   The server answers 200 with an EMPTY LIST when the write matched no row.
//   The row is then null and the write is NOT a success: the interface tells
//   the reader that nothing was saved and the form stays open.
//
// WHY THIS FILE EXISTS - THE MUTANT M13 OF THE CHECK OF THE MUTANTS
//   The mutant took the row out of the answer of the write:
//     ok: error === null && row !== null   ->   ok: error === null
//   The mutant reported a write that changed NO row as a success: the form
//   was closed, the section was painted again and the reader was told
//   NOTHING.  NO test of UI-7 pinned the rule and the mutant SURVIVED.
//
// THE FAKE
//   There is NO network, NO project of Supabase and NO secret in this file:
//   the client of the database is the fake of tests/support/fake-supabase.ts
//   and it answers with the rows of the test - with NO row when the test
//   asks for a write that changed nothing.
// ---------------------------------------------------------------------------

vi.mock('../src/supabase', async () => {
  const { fakeClient } = await import('./support/fake-supabase');

  return {
    supabase: fakeClient(),
    config: {
      supabaseUrl: 'https://example.supabase.co',
      supabaseAnonKey: 'public-anon-test',
      siteUrl: 'http://localhost:4173',
    },
  };
});

import { chainsOf, fake, lastChainOf } from './support/fake-supabase';

const api = await import('../src/api');

/** The id of the transporter of the tests - it is synthetic and it says so. */
const TRANSPORTER_ID = '77777777-7777-4777-8777-000000000001';

/** The id of the request of the tests - it is synthetic and it says so. */
const REQUEST_ID = 'a7e00000-0000-4000-8000-000000000001';

/** The id of the reader of the tests - it is synthetic and it says so. */
const CALLER_ID = 'e2e0000-0000-4000-8000-000000000001';

/** The wording of a write that changed no row. */
const NO_CHANGE = 'No change was saved.';

/** The body of the preparation of a request - three keys and nothing else. */
const PREPARATION = {
  operation: 'transporter_approval',
  target_id: TRANSPORTER_ID,
  note: 'A note of the requester',
};

beforeEach(() => {
  fake.reset();
});

describe('the writes of UI-7 - the preparation of a request', () => {
  it('does not report a success when the write changed no row', async () => {
    fake.rows = [];

    const result = await api.createApprovalRequest(PREPARATION);

    expect(result.ok).toBe(false);
    expect(result.message).toBe(NO_CHANGE);
    expect(result.row).toBeNull();
  });

  it('writes ONCE - a request is never written twice', async () => {
    fake.rows = [];

    await api.createApprovalRequest(PREPARATION);

    expect(chainsOf('approval_requests').length).toBe(1);
    expect(lastChainOf('approval_requests')?.operation).toBe('insert');
  });

  it('takes the row that the database returned', async () => {
    fake.rows = [{ id: REQUEST_ID, status: 'pending' }];

    const result = await api.createApprovalRequest(PREPARATION);

    expect(result.ok).toBe(true);
    expect(result.message).toBeNull();
    expect(result.row?.id).toBe(REQUEST_ID);
  });
});

describe('the writes of UI-7 - the decision of a decider', () => {
  it('does not report a success when the write changed no row', async () => {
    fake.rows = [];

    const result = await api.decideApprovalRequest(REQUEST_ID, { status: 'approved' });

    expect(result.ok).toBe(false);
    expect(result.message).toBe(NO_CHANGE);
    expect(result.row).toBeNull();
  });

  it('writes ONCE - a decision is never sent twice', async () => {
    fake.rows = [];

    await api.decideApprovalRequest(REQUEST_ID, { status: 'approved' });

    expect(chainsOf('approval_requests').length).toBe(1);
    expect(lastChainOf('approval_requests')?.operation).toBe('update');
  });

  it('takes the row that the database returned', async () => {
    fake.rows = [{ id: REQUEST_ID, status: 'approved' }];

    const result = await api.decideApprovalRequest(REQUEST_ID, { status: 'approved' });

    expect(result.ok).toBe(true);
    expect(result.message).toBeNull();
    expect(result.row?.status).toBe('approved');
  });
});

describe('the writes of UI-7 - the final step of the approval of a transporter', () => {
  it('does not report a success when the write changed no row', async () => {
    fake.rows = [];

    const result = await api.approveTransporter(TRANSPORTER_ID);

    expect(result.ok).toBe(false);
    expect(result.message).toBe(NO_CHANGE);
    expect(result.row).toBeNull();
  });

  it('writes ONCE - the transporter is never approved twice', async () => {
    fake.rows = [];

    await api.approveTransporter(TRANSPORTER_ID);

    expect(chainsOf('transporters').length).toBe(1);
    expect(lastChainOf('transporters')?.operation).toBe('update');
  });

  it('takes the row that the database returned', async () => {
    fake.rows = [{ id: TRANSPORTER_ID, status: 'approved' }];

    const result = await api.approveTransporter(TRANSPORTER_ID);

    expect(result.ok).toBe(true);
    expect(result.message).toBeNull();
    expect(result.row?.status).toBe('approved');
  });
});

describe('the writes of UI-7 - the final step of the confirmation of a schedule', () => {
  it('does not report a success when the write changed no row', async () => {
    fake.rows = [];

    const result = await api.confirmPaymentSchedule(TRANSPORTER_ID, CALLER_ID);

    expect(result.ok).toBe(false);
    expect(result.message).toBe(NO_CHANGE);
    expect(result.row).toBeNull();
  });

  it('writes ONCE - the schedule is never confirmed twice', async () => {
    fake.rows = [];

    await api.confirmPaymentSchedule(TRANSPORTER_ID, CALLER_ID);

    expect(chainsOf('transporters').length).toBe(1);
    expect(lastChainOf('transporters')?.operation).toBe('update');
  });

  it('takes the row that the database returned', async () => {
    fake.rows = [{ id: TRANSPORTER_ID, payment_schedule_confirmed_by: CALLER_ID }];

    const result = await api.confirmPaymentSchedule(TRANSPORTER_ID, CALLER_ID);

    expect(result.ok).toBe(true);
    expect(result.message).toBeNull();
    expect(result.row?.payment_schedule_confirmed_by).toBe(CALLER_ID);
  });
});

describe('the writes of UI-7 - the rule of every write', () => {
  it('shows the refusal of the server UNCHANGED', async () => {
    fake.error = { message: 'refused: the request is not pending any more' };

    const result = await api.decideApprovalRequest(REQUEST_ID, { status: 'approved' });

    expect(result.ok).toBe(false);
    expect(result.message).toBe('refused: the request is not pending any more');
  });

  it('a write that changed no row is a refusal and NOT a success', async () => {
    fake.rows = [];

    const results = [
      await api.createApprovalRequest(PREPARATION),
      await api.decideApprovalRequest(REQUEST_ID, { status: 'approved' }),
      await api.approveTransporter(TRANSPORTER_ID),
      await api.confirmPaymentSchedule(TRANSPORTER_ID, CALLER_ID),
    ];

    expect(results.every((result) => result.ok === false)).toBe(true);
    expect(results.every((result) => result.message === NO_CHANGE)).toBe(true);
  });
});
