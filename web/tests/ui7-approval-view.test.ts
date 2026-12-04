import { describe, expect, it } from 'vitest';

// ---------------------------------------------------------------------------
// THE APPROVAL REQUESTS OF UI-7 - THE VIEW OF THE SECTION.
//
// THE CONTRACT - THE MODULE OF THE VIEW (web/src/views/approvals.ts)
//
//   It paints the SECTION of the requests - the one that lives BELOW the
//   compliance documents of the detail of a transporter.  It paints no route,
//   it starts no request and it writes nothing by itself.
//
//   THE CONTEXT
//     transporter   the id, the status, the payment schedule and the confirmer
//                   of the transporter of the screen;
//     requests      the rows that the read of the requests brought;
//     role          the role of the reader;
//     userId        the id of the reader;
//     readError     the exact words of a read that FAILED - null when the read
//                   was fine.
//
//   THE SECTION
//     the heading is an h2 that says 'Approval requests';
//     a section of NO request says 'No approval requests for this transporter.';
//     a read that FAILED shows its exact error and offers NO write at all -
//     an unknown state is never an empty list and never a form.
//
//   THE ROWS
//     every row carries the id of the request, the label of the operation AND
//     the operation as it is stored, the id of the target, the id of the
//     requester, the status, the id of the decider, the moment of the
//     decision in SAST, the literal note, the id of the consumer and the
//     moment of the consumption in SAST.  A value that is not there is the
//     dash of the interface.
//
//   THE BUTTONS OF A ROW
//     'Decide'                  on a pending request of ANOTHER user, and
//                               only for a role that may decide it;
//     'Approve transporter'     on the request that may carry the final step
//                               of the caller - the NEXT eligible one;
//     'Confirm payment schedule'  the same for the schedule.
//
//   A rejected request and a consumed request carry NO button at all: they
//   are history.  There is no button of a reopen, of a delete and of a
//   cancel.
//
//   THE BUTTONS OF THE SECTION
//     'Request transporter approval' and
//     'Request payment-schedule confirmation' for the four office roles - the
//     first only while the target is not approved and the second only while
//     the target is not confirmed.
//
//   THE TEXT
//     every text of the database - the note, the schedule, the ids and the
//     error - is a text node: a payload of markup is shown as the text that
//     it is and it creates no element and no event.
//
// THE RED OF THIS FILE
//   The module of the view does not exist at the head of the branch: the load
//   of it fails and every test that needs it fails with it.
// ---------------------------------------------------------------------------

/** The type of the module of the view of the approval requests. */
type ApprovalsViewModule = typeof import('../src/views/approvals');

/**
 * The address of the module of the view of the approval requests.
 *
 * The address is a NAME and not a literal: the module is loaded WHEN A TEST
 * NEEDS IT, so that a module that is not there fails the test that wanted it
 * and leaves the other tests of this file alone.
 */
const SPECIFIER_OF_THE_VIEW = '../src/views/approvals';

/**
 * The module of the view of the approval requests.
 *
 * @returns the module of the view
 */
async function moduleOfTheView(): Promise<ApprovalsViewModule> {
  return import(/* @vite-ignore */ SPECIFIER_OF_THE_VIEW) as Promise<ApprovalsViewModule>;
}

/** The id of the requester of the rows of the tests. */
const REQUESTER = 'a0000000-0000-4000-8000-000000000001';

/** The id of the decider of the rows of the tests. */
const DECIDER = 'a0000000-0000-4000-8000-000000000002';

/** The id of the third user of the tests. */
const THIRD = 'a0000000-0000-4000-8000-000000000004';

/** The id of the target of the rows of the tests. */
const TARGET = 'a0000000-0000-4000-8000-000000000003';

/** The heading of the section of the requests. */
const HEADING = 'Approval requests';

/** The state of a section that holds no request at all. */
const EMPTY = 'No approval requests for this transporter.';

/** The dash of a value that is not there. */
const DASH = '-';

/**
 * A row of a request - the fixtures of the tests.
 *
 * @param over the fields that differ from the defaults
 * @returns the row
 */
function aRow(over: Partial<Record<string, unknown>> = {}): Record<string, unknown> {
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

/**
 * The context of the section - the defaults of the tests.
 *
 * @param over the fields that differ from the defaults
 * @returns the context
 */
function aContext(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    transporter: {
      id: TARGET,
      status: 'draft',
      payment_schedule: 'Net 30 - opaque text, never a number',
      payment_schedule_confirmed_by: null,
    },
    requests: [],
    role: 'administration',
    userId: REQUESTER,
    readError: null,
    ...over,
  };
}

/**
 * The names of the buttons of a node.
 *
 * @param node the node
 * @returns the names of the buttons
 */
function buttonsOf(node: HTMLElement): string[] {
  return Array.from(node.querySelectorAll('button')).map((button) => button.textContent ?? '');
}

/**
 * The rows of a node - the text of every row of the table.
 *
 * @param node the node
 * @returns the text of the rows
 */
function rowsOf(node: HTMLElement): string[] {
  return Array.from(node.querySelectorAll('tr')).map((row) => row.textContent ?? '');
}

/**
 * The row of ONE request.
 *
 * @param node the node
 * @param id   the id of the request
 * @returns the row
 */
function theRowOf(node: HTMLElement, id: string): string {
  const found = rowsOf(node).find((text) => text.includes(id));

  if (found === undefined) throw new Error(`the row of the request ${id} was not painted`);

  return found;
}

/**
 * The element of ONE row - the node that carries the buttons of the row.
 *
 * @param node the node
 * @param id   the id of the request
 * @returns the element of the row
 */
function theRowNodeOf(node: HTMLElement, id: string): HTMLElement {
  const found = Array.from(node.querySelectorAll('tr')).find((row) =>
    (row.textContent ?? '').includes(id),
  );

  if (found === undefined) throw new Error(`the row of the request ${id} was not painted`);

  return found as HTMLElement;
}

/**
 * The names of the buttons of ONE row - the buttons of the request itself and
 * NOT the buttons of the section.
 *
 * @param node the node
 * @param id   the id of the request
 * @returns the names of the buttons of the row
 */
function rowButtonsOf(node: HTMLElement, id: string): string[] {
  return buttonsOf(theRowNodeOf(node, id));
}

// ---------------------------------------------------------------------------
// THE SECTION
// ---------------------------------------------------------------------------

describe('the section of the approval requests', () => {
  it('is headed by an h2 that says "Approval requests"', async () => {
    const view = await moduleOfTheView();

    const section = view.renderApprovalSection(aContext() as never) as HTMLElement;

    const heading = section.querySelector('h2');

    expect(heading?.textContent).toBe(HEADING);
  });

  it('says that there is no request when there is none', async () => {
    const view = await moduleOfTheView();

    const section = view.renderApprovalSection(aContext() as never) as HTMLElement;

    expect(section.textContent).toContain(EMPTY);
  });

  it('shows NO row at all when there is no request', async () => {
    const view = await moduleOfTheView();

    const section = view.renderApprovalSection(aContext() as never) as HTMLElement;

    expect(rowsOf(section)).toEqual([]);
  });

  it('shows NO write at all when the read of the requests FAILED', async () => {
    const view = await moduleOfTheView();

    const section = view.renderApprovalSection(
      aContext({ readError: 'permission denied for table approval_requests' }) as never,
    ) as HTMLElement;

    expect(section.textContent).toContain('permission denied for table approval_requests');
    expect(section.textContent).not.toContain(EMPTY);
    expect(buttonsOf(section)).toEqual([]);
  });

  it('never turns a failed read into an empty list', async () => {
    const view = await moduleOfTheView();

    const section = view.renderApprovalSection(
      aContext({ readError: 'the read failed', requests: [aRow()] }) as never,
    ) as HTMLElement;

    expect(section.textContent).toContain('the read failed');
    expect(section.textContent).not.toContain(EMPTY);
    expect(buttonsOf(section)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// THE ROWS
// ---------------------------------------------------------------------------

describe('the rows of the approval requests', () => {
  it('shows the id, the label of the operation and the operation as it is stored', async () => {
    const view = await moduleOfTheView();

    const section = view.renderApprovalSection(
      aContext({ requests: [aRow()] }) as never,
    ) as HTMLElement;

    const row = theRowOf(section, 'a1000000-0000-4000-8000-000000000001');

    expect(row).toContain('Transporter approval');
    expect(row).toContain('transporter_approval');
  });

  it('shows the id of the target and the id of the requester', async () => {
    const view = await moduleOfTheView();

    const section = view.renderApprovalSection(
      aContext({ requests: [aRow()] }) as never,
    ) as HTMLElement;

    const row = theRowOf(section, 'a1000000-0000-4000-8000-000000000001');

    expect(row).toContain(TARGET);
    expect(row).toContain(REQUESTER);
  });

  it('shows the status of the request', async () => {
    const view = await moduleOfTheView();

    const section = view.renderApprovalSection(
      aContext({ requests: [aRow({ status: 'approved' })] }) as never,
    ) as HTMLElement;

    expect(theRowOf(section, 'a1000000-0000-4000-8000-000000000001')).toContain('approved');
  });

  it('shows the id of the decider and the moment of the decision in SAST', async () => {
    const view = await moduleOfTheView();

    const section = view.renderApprovalSection(
      aContext({
        requests: [aRow({ status: 'approved', decided_by: DECIDER, decided_at: '2026-02-01T09:00:00.000Z' })],
      }) as never,
    ) as HTMLElement;

    const row = theRowOf(section, 'a1000000-0000-4000-8000-000000000001');

    expect(row).toContain(DECIDER);
    expect(row).toContain('2026-02-01 11:00:00 SAST');
  });

  it('shows the id of the consumer and the moment of the consumption in SAST', async () => {
    const view = await moduleOfTheView();

    const section = view.renderApprovalSection(
      aContext({
        requests: [
          aRow({
            status: 'approved',
            decided_by: DECIDER,
            decided_at: '2026-02-01T09:00:00.000Z',
            consumed_by: DECIDER,
            consumed_at: '2026-02-01T10:00:00.000Z',
          }),
        ],
      }) as never,
    ) as HTMLElement;

    const row = theRowOf(section, 'a1000000-0000-4000-8000-000000000001');

    expect(row).toContain('2026-02-01 12:00:00 SAST');
  });

  it('shows a dash for every value that is not there', async () => {
    const view = await moduleOfTheView();

    const section = view.renderApprovalSection(
      aContext({ requests: [aRow()] }) as never,
    ) as HTMLElement;

    const row = theRowOf(section, 'a1000000-0000-4000-8000-000000000001');

    expect(row).toContain(DASH);
  });

  it('shows the note as it was typed', async () => {
    const view = await moduleOfTheView();

    const section = view.renderApprovalSection(
      aContext({ requests: [aRow({ note: 'a note of the requester' })] }) as never,
    ) as HTMLElement;

    expect(theRowOf(section, 'a1000000-0000-4000-8000-000000000001')).toContain(
      'a note of the requester',
    );
  });

  it('invents NO moment of the creation - there is no requested_at', async () => {
    const view = await moduleOfTheView();

    const section = view.renderApprovalSection(
      aContext({ requests: [aRow()] }) as never,
    ) as HTMLElement;

    const row = theRowOf(section, 'a1000000-0000-4000-8000-000000000001');

    expect(row).not.toMatch(/requested_at|Requested at|Created/);
  });
});

// ---------------------------------------------------------------------------
// THE BUTTONS OF A ROW
// ---------------------------------------------------------------------------

describe('the buttons of the rows of the approval requests', () => {
  it('offers Decide to another management user on a pending transporter approval', async () => {
    const view = await moduleOfTheView();

    const section = view.renderApprovalSection(
      aContext({ role: 'management', userId: DECIDER, requests: [aRow()] }) as never,
    ) as HTMLElement;

    expect(rowButtonsOf(section, 'a1000000-0000-4000-8000-000000000001')).toContain('Decide');
  });

  it('offers Decide to another finance user on a pending schedule confirmation', async () => {
    const view = await moduleOfTheView();

    const section = view.renderApprovalSection(
      aContext({
        role: 'finance',
        userId: DECIDER,
        requests: [aRow({ operation: 'payment_schedule_confirmation' })],
      }) as never,
    ) as HTMLElement;

    expect(rowButtonsOf(section, 'a1000000-0000-4000-8000-000000000001')).toContain('Decide');
  });

  it('offers NO Decide to the requester', async () => {
    const view = await moduleOfTheView();

    const section = view.renderApprovalSection(
      aContext({ role: 'management', userId: REQUESTER, requests: [aRow()] }) as never,
    ) as HTMLElement;

    expect(rowButtonsOf(section, 'a1000000-0000-4000-8000-000000000001')).not.toContain('Decide');
  });

  it('offers NO Decide to administration and to operations', async () => {
    const view = await moduleOfTheView();

    for (const role of ['administration', 'operations']) {
      const section = view.renderApprovalSection(
        aContext({ role, userId: DECIDER, requests: [aRow()] }) as never,
      ) as HTMLElement;

      expect(rowButtonsOf(section, 'a1000000-0000-4000-8000-000000000001')).not.toContain(
        'Decide',
      );
    }
  });

  it('offers NO Decide on a request that is not pending', async () => {
    const view = await moduleOfTheView();

    for (const status of ['approved', 'rejected']) {
      const section = view.renderApprovalSection(
        aContext({
          role: 'management',
          userId: DECIDER,
          requests: [aRow({ status, decided_by: DECIDER, decided_at: '2026-02-01T09:00:00.000Z' })],
        }) as never,
      ) as HTMLElement;

      expect(rowButtonsOf(section, 'a1000000-0000-4000-8000-000000000001')).not.toContain(
        'Decide',
      );
    }
  });

  it('offers NO button at all on a rejected request', async () => {
    const view = await moduleOfTheView();

    const section = view.renderApprovalSection(
      aContext({
        role: 'management',
        userId: DECIDER,
        requests: [aRow({ status: 'rejected', decided_by: DECIDER, decided_at: '2026-02-01T09:00:00.000Z' })],
      }) as never,
    ) as HTMLElement;

    expect(rowButtonsOf(section, 'a1000000-0000-4000-8000-000000000001')).toEqual([]);
  });

  it('offers NO button at all on a consumed request', async () => {
    const view = await moduleOfTheView();

    const section = view.renderApprovalSection(
      aContext({
        role: 'management',
        userId: DECIDER,
        requests: [
          aRow({
            status: 'approved',
            decided_by: DECIDER,
            decided_at: '2026-02-01T09:00:00.000Z',
            consumed_by: DECIDER,
            consumed_at: '2026-02-01T10:00:00.000Z',
          }),
        ],
      }) as never,
    ) as HTMLElement;

    expect(rowButtonsOf(section, 'a1000000-0000-4000-8000-000000000001')).toEqual([]);
  });

  it('offers NO button of a reopen, of a delete and of a cancel request', async () => {
    const view = await moduleOfTheView();

    const section = view.renderApprovalSection(
      aContext({
        role: 'management',
        userId: DECIDER,
        requests: [aRow({ status: 'approved', decided_by: DECIDER, decided_at: '2026-02-01T09:00:00.000Z' })],
      }) as never,
    ) as HTMLElement;

    for (const name of ['Reopen', 'Delete', 'Cancel request', 'Reset']) {
      expect(rowButtonsOf(section, 'a1000000-0000-4000-8000-000000000001')).not.toContain(name);
    }
  });

  it('offers Approve transporter to the management user that decided the request', async () => {
    const view = await moduleOfTheView();

    const section = view.renderApprovalSection(
      aContext({
        role: 'management',
        userId: DECIDER,
        requests: [aRow({ status: 'approved', decided_by: DECIDER, decided_at: '2026-02-01T09:00:00.000Z' })],
      }) as never,
    ) as HTMLElement;

    expect(rowButtonsOf(section, 'a1000000-0000-4000-8000-000000000001')).toContain(
      'Approve transporter',
    );
  });

  it('offers Confirm payment schedule to the finance user that decided the request', async () => {
    const view = await moduleOfTheView();

    const section = view.renderApprovalSection(
      aContext({
        role: 'finance',
        userId: DECIDER,
        requests: [
          aRow({
            operation: 'payment_schedule_confirmation',
            status: 'approved',
            decided_by: DECIDER,
            decided_at: '2026-02-01T09:00:00.000Z',
          }),
        ],
      }) as never,
    ) as HTMLElement;

    expect(rowButtonsOf(section, 'a1000000-0000-4000-8000-000000000001')).toContain(
      'Confirm payment schedule',
    );
  });

  it('offers NO final step to the user that did NOT decide the request', async () => {
    const view = await moduleOfTheView();

    const section = view.renderApprovalSection(
      aContext({
        role: 'management',
        userId: THIRD,
        requests: [aRow({ status: 'approved', decided_by: DECIDER, decided_at: '2026-02-01T09:00:00.000Z' })],
      }) as never,
    ) as HTMLElement;

    expect(rowButtonsOf(section, 'a1000000-0000-4000-8000-000000000001')).not.toContain(
      'Approve transporter',
    );
  });

  it('offers NO final step to the requester - the decider finishes it', async () => {
    const view = await moduleOfTheView();

    const section = view.renderApprovalSection(
      aContext({
        role: 'management',
        userId: REQUESTER,
        requests: [
          aRow({
            status: 'approved',
            requested_by: REQUESTER,
            decided_by: REQUESTER,
            decided_at: '2026-02-01T09:00:00.000Z',
          }),
        ],
      }) as never,
    ) as HTMLElement;

    expect(rowButtonsOf(section, 'a1000000-0000-4000-8000-000000000001')).not.toContain(
      'Approve transporter',
    );
  });

  it('offers NO final step to a target that is already approved', async () => {
    const view = await moduleOfTheView();

    const section = view.renderApprovalSection(
      aContext({
        role: 'management',
        userId: DECIDER,
        transporter: {
          id: TARGET,
          status: 'approved',
          payment_schedule: null,
          payment_schedule_confirmed_by: null,
        },
        requests: [aRow({ status: 'approved', decided_by: DECIDER, decided_at: '2026-02-01T09:00:00.000Z' })],
      }) as never,
    ) as HTMLElement;

    expect(rowButtonsOf(section, 'a1000000-0000-4000-8000-000000000001')).not.toContain(
      'Approve transporter',
    );
  });

  it('offers NO final step to a schedule that is already confirmed', async () => {
    const view = await moduleOfTheView();

    const section = view.renderApprovalSection(
      aContext({
        role: 'finance',
        userId: DECIDER,
        transporter: {
          id: TARGET,
          status: 'draft',
          payment_schedule: 'Net 30',
          payment_schedule_confirmed_by: THIRD,
        },
        requests: [
          aRow({
            operation: 'payment_schedule_confirmation',
            status: 'approved',
            decided_by: DECIDER,
            decided_at: '2026-02-01T09:00:00.000Z',
          }),
        ],
      }) as never,
    ) as HTMLElement;

    expect(rowButtonsOf(section, 'a1000000-0000-4000-8000-000000000001')).not.toContain(
      'Confirm payment schedule',
    );
  });

  it('offers the final step to the NEXT eligible request only', async () => {
    const view = await moduleOfTheView();

    const older = aRow({
      id: 'a1000000-0000-4000-8000-000000000002',
      status: 'approved',
      decided_by: DECIDER,
      decided_at: '2026-02-01T08:00:00.000Z',
    });
    const newer = aRow({
      id: 'a1000000-0000-4000-8000-000000000003',
      status: 'approved',
      decided_by: DECIDER,
      decided_at: '2026-02-01T09:00:00.000Z',
    });

    const section = view.renderApprovalSection(
      aContext({
        role: 'management',
        userId: DECIDER,
        requests: [older, newer],
      }) as never,
    ) as HTMLElement;

    const rowOfTheOlder = theRowOf(section, 'a1000000-0000-4000-8000-000000000002');
    const rowOfTheNewer = theRowOf(section, 'a1000000-0000-4000-8000-000000000003');

    expect(rowOfTheOlder).toContain('Approve transporter');
    expect(rowOfTheNewer).not.toContain('Approve transporter');
  });

  it('offers NO final step to a role that may not finish the work', async () => {
    const view = await moduleOfTheView();

    const section = view.renderApprovalSection(
      aContext({
        role: 'finance',
        userId: DECIDER,
        requests: [aRow({ status: 'approved', decided_by: DECIDER, decided_at: '2026-02-01T09:00:00.000Z' })],
      }) as never,
    ) as HTMLElement;

    expect(rowButtonsOf(section, 'a1000000-0000-4000-8000-000000000001')).not.toContain(
      'Approve transporter',
    );
  });
});

// ---------------------------------------------------------------------------
// THE BUTTONS OF THE SECTION
// ---------------------------------------------------------------------------

describe('the buttons of the section of the approval requests', () => {
  it('offers the two requests of preparation to the four office roles', async () => {
    const view = await moduleOfTheView();

    for (const role of ['finance', 'administration', 'operations', 'management']) {
      const section = view.renderApprovalSection(aContext({ role }) as never) as HTMLElement;
      const buttons = buttonsOf(section);

      expect(buttons).toContain('Request transporter approval');
      expect(buttons).toContain('Request payment-schedule confirmation');
    }
  });

  it('offers NO request of preparation to a role without an interface', async () => {
    const view = await moduleOfTheView();

    for (const role of ['hermes', 'customer', 'transporter', '']) {
      const section = view.renderApprovalSection(aContext({ role }) as never) as HTMLElement;

      expect(buttonsOf(section)).toEqual([]);
    }
  });

  it('offers NO transporter approval for a target that is already approved', async () => {
    const view = await moduleOfTheView();

    const section = view.renderApprovalSection(
      aContext({
        transporter: {
          id: TARGET,
          status: 'approved',
          payment_schedule: null,
          payment_schedule_confirmed_by: null,
        },
      }) as never,
    ) as HTMLElement;

    expect(buttonsOf(section)).not.toContain('Request transporter approval');
  });

  it('offers NO schedule confirmation for a schedule that is already confirmed', async () => {
    const view = await moduleOfTheView();

    const section = view.renderApprovalSection(
      aContext({
        transporter: {
          id: TARGET,
          status: 'draft',
          payment_schedule: 'Net 30',
          payment_schedule_confirmed_by: THIRD,
        },
      }) as never,
    ) as HTMLElement;

    expect(buttonsOf(section)).not.toContain('Request payment-schedule confirmation');
  });

  it('offers the schedule confirmation of a target whose schedule is missing', async () => {
    const view = await moduleOfTheView();

    const section = view.renderApprovalSection(
      aContext({
        transporter: {
          id: TARGET,
          status: 'draft',
          payment_schedule: null,
          payment_schedule_confirmed_by: null,
        },
      }) as never,
    ) as HTMLElement;

    expect(buttonsOf(section)).toContain('Request payment-schedule confirmation');
  });
});

// ---------------------------------------------------------------------------
// THE TEXT IS NEVER MARKUP
// ---------------------------------------------------------------------------

describe('the text of the approval requests is never markup', () => {
  it('shows a note that looks like markup as the text that it is', async () => {
    const view = await moduleOfTheView();

    const note = '<img src=x onerror="window.__xss=1">';

    const section = view.renderApprovalSection(
      aContext({ requests: [aRow({ note })] }) as never,
    ) as HTMLElement;

    expect(section.textContent).toContain(note);
    expect(section.querySelector('img')).toBeNull();
  });

  it('creates NO element and NO event for a note that looks like markup', async () => {
    const view = await moduleOfTheView();

    const note = '<script>window.__xss=1</script><svg onload="window.__xss=1"></svg>';

    const section = view.renderApprovalSection(
      aContext({ requests: [aRow({ note })] }) as never,
    ) as HTMLElement;

    expect(section.querySelector('script')).toBeNull();
    expect(section.querySelector('svg')).toBeNull();
    expect((window as unknown as { __xss?: number }).__xss).toBeUndefined();
  });

  it('shows an error that looks like markup as the text that it is', async () => {
    const view = await moduleOfTheView();

    const error = '<b>approval refused</b>';

    const section = view.renderApprovalSection(
      aContext({ readError: error }) as never,
    ) as HTMLElement;

    expect(section.textContent).toContain(error);
    expect(section.querySelector('b')).toBeNull();
  });

  it('shows the payment schedule as the opaque text that it is', async () => {
    const view = await moduleOfTheView();

    const schedule = 'R 1 234.56 per load - the words of the office';

    const section = view.renderApprovalSection(
      aContext({
        transporter: {
          id: TARGET,
          status: 'draft',
          payment_schedule: schedule,
          payment_schedule_confirmed_by: null,
        },
      }) as never,
    ) as HTMLElement;

    expect(section.textContent).toContain(schedule);
  });
});
