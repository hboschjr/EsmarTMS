// ---------------------------------------------------------------------------
// src/views/approvals.ts - the section of the approval requests.
//
// THE SECTION
//   The requests of a transporter live in a SECTION of its detail, BELOW the
//   compliance documents.  There is no route, no nav item and no landing
//   page of their own: the reader opens a transporter and the requests of
//   that transporter are there.
//
// THE STATE OF THE SECTION
//   * a read that worked and brought no request says that there is none;
//   * a read that FAILED says its exact error and offers NO write at all: an
//     unknown state is never an empty list and never a form.
//
// THE ROWS
//   Every row carries the id of the request, the label of the operation AND
//   the operation as it is stored, the id of the target, the id of the
//   requester, the status, the id of the decider, the moment of the decision
//   in SAST, the literal note, the id of the consumer and the moment of the
//   consumption in SAST.  A value that is not there is the dash.
//
// THE BUTTONS OF A ROW
//   'Decide' on a pending request of ANOTHER user and only for a role that
//   may decide it; 'Approve transporter' and 'Confirm payment schedule' on
//   the ONE request that may carry the final step of the caller.  A rejected
//   request and a consumed request carry NO button: they are history.
//
// THE TEXT IS NEVER MARKUP
//   Every text of the database reaches the page through a text node.
// ---------------------------------------------------------------------------

import { el } from '../dom';
import {
  APPROVAL_ACTION_GONE,
  APPROVAL_CREATE_PREFIX,
  APPROVAL_DECISION_PREFIX,
  APPROVAL_EMPTY_TEXT,
  APPROVAL_NO_CHANGE,
  APPROVAL_OPERATION_LABELS,
  APPROVAL_ROLE_REFUSAL,
  canCreateApprovals,
  formatSastInstant,
  mayDecideRequest,
  mayFinaliseRequest,
  theTargetIsAlreadyDone,
  type ApprovalRow,
} from '../approvals';
import { alertBox } from './loads';
import { cancelButton, saveButton, textAreaField } from './fields';

/** The dash of a value that is not there. */
const DASH = '-';

/** The words of the two buttons of the preparation. */
const REQUEST_TRANSPORTER = 'Request transporter approval';
const REQUEST_SCHEDULE = 'Request payment-schedule confirmation';

/** The words of the button of a decision. */
const DECIDE = 'Decide';

/** The words of the two final steps. */
const APPROVE_TRANSPORTER = 'Approve transporter';
const CONFIRM_SCHEDULE = 'Confirm payment schedule';

/** What the section of the requests needs to paint itself. */
export interface ApprovalSectionContext {
  /** The transporter of the screen. */
  transporter: {
    id: string;
    status: string;
    payment_schedule: string | null;
    payment_schedule_confirmed_by: string | null;
  };
  /** The rows of the requests of the transporter. */
  requests: ApprovalRow[];
  /** The role of the reader. */
  role: string | null;
  /** The id of the reader. */
  userId: string | null;
  /** The exact words of a read that FAILED - null when the read was fine. */
  readError: string | null;
  /** The operation of the open form of the preparation - null when none is. */
  openCreate?: string | null;
  /** The note that was typed in the open form of the preparation. */
  draft?: string | null;
  /** The id of the request of the open form of a decision - null when none is. */
  openDecision?: string | null;
  /** The words of a refusal of the section. */
  message?: string | null;
  /**
   * Whether the form is the form of the open of NOW - a form of an open that
   * is over may never write and may never touch the draft of the open that
   * comes.
   */
  isTheFormOfTheOpen: (form: HTMLFormElement) => boolean;
  /** The reader asks for the form of the preparation. */
  onRequestCreate?: (operation: string) => void;
  /** The reader throws the form of the preparation away. */
  onCreateCancel?: () => void;
  /** The reader typed a note. */
  onCreateTyped?: (note: string) => void;
  /** The reader sends the form of the preparation. */
  onCreateSave?: (
    note: string,
    form: HTMLFormElement,
    button: HTMLButtonElement,
    userId: string | null,
  ) => void;
  /** The reader asks for the form of a decision. */
  onDecideOpen?: (id: string) => void;
  /** The reader throws the form of a decision away. */
  onDecideCancel?: () => void;
  /** The reader sends the form of a decision. */
  onDecideSubmit?: (
    id: string,
    decision: 'approved' | 'rejected',
    form: HTMLFormElement,
    userId: string | null,
  ) => void;
  /** The reader asks for the final step of a request. */
  onFinal?: (id: string, operation: string, userId: string | null) => void;
}

/**
 * The name of the form of the preparation of a request.
 *
 * @param operation the operation of the request
 * @returns the name of the form
 */
export function approvalCreateScope(operation: string): string {
  return `${APPROVAL_CREATE_PREFIX}${operation}`;
}

/**
 * The name of the form of the decision of a request.
 *
 * @param id the id of the request
 * @returns the name of the form
 */
export function approvalDecisionScope(id: string): string {
  return `${APPROVAL_DECISION_PREFIX}${id}`;
}

/**
 * A value of the database, or the dash when it is not there.
 *
 * @param value the value
 * @returns the words of the value
 */
function orDash(value: string | null | undefined): string {
  if (typeof value !== 'string') return DASH;

  return value.trim() === '' ? DASH : value;
}

/**
 * The label of an operation and the operation as it is stored.
 *
 * @param operation the operation of the row
 * @returns the words of the operation
 */
function wordsOfTheOperation(operation: string): string {
  const label =
    APPROVAL_OPERATION_LABELS[
      operation as keyof typeof APPROVAL_OPERATION_LABELS
    ];

  return label === undefined ? operation : `${label} (${operation})`;
}

/**
 * Builds the row of ONE request.
 *
 * @param context what the section needs
 * @param row     the row of the request
 * @returns the row of the table
 */
function approvalRow(context: ApprovalSectionContext, row: ApprovalRow): HTMLTableRowElement {
  const callerId = context.userId ?? '';
  const role = context.role;
  const target = context.transporter;
  const actions = el('td', { class: 'actions' });

  if (mayDecideRequest(row, callerId, role)) {
    const decide = el('button', { type: 'button', class: 'button' }, DECIDE);

    decide.addEventListener('click', () => {
      context.onDecideOpen?.(row.id);
    });

    actions.appendChild(decide);
  }

  if (
    mayFinaliseRequest(
      context.requests,
      row,
      callerId,
      role,
      row.operation,
      target,
    )
  ) {
    const final =
      row.operation === 'payment_schedule_confirmation' ? CONFIRM_SCHEDULE : APPROVE_TRANSPORTER;
    const button = el('button', { type: 'button', class: 'button' }, final);

    button.addEventListener('click', () => {
      context.onFinal?.(row.id, row.operation, context.userId);
    });

    actions.appendChild(button);
  }

  return el(
    'tr',
    { 'data-request': row.id },
    el('td', {}, orDash(row.id)),
    el('td', {}, wordsOfTheOperation(row.operation)),
    el('td', {}, orDash(row.target_id)),
    el('td', {}, orDash(row.requested_by)),
    el('td', {}, orDash(row.status)),
    el('td', {}, orDash(row.decided_by)),
    el('td', {}, formatSastInstant(row.decided_at)),
    el('td', {}, orDash(row.note)),
    el('td', {}, orDash(row.consumed_by)),
    el('td', {}, formatSastInstant(row.consumed_at)),
    actions,
  );
}

/**
 * Builds the form of the preparation of a request.
 *
 * @param context   what the section needs
 * @param operation the operation of the request
 * @returns the form
 */
function approvalCreateForm(
  context: ApprovalSectionContext,
  operation: string,
): HTMLFormElement {
  const scope = approvalCreateScope(operation);
  const form = el('form', { class: 'form', 'data-form': scope });

  form.appendChild(
    textAreaField(scope, 'Note (optional)', 'note', context.draft ?? '', undefined),
  );

  if (context.message !== null && context.message !== undefined) {
    form.appendChild(alertBox(context.message));
  }

  const save = saveButton(scope);
  const cancel = cancelButton(scope);

  cancel.addEventListener('click', () => {
    context.onCreateCancel?.();
  });

  form.appendChild(el('div', { class: 'actions' }, save, cancel));

  form.addEventListener('submit', (event) => {
    event.preventDefault();

    const control = form.elements.namedItem('note');
    const note = control instanceof HTMLTextAreaElement ? control.value : '';

    // THE BUTTON THAT SAVED THE FORM GOES WITH IT - the handler of the
    // application holds the controls of THAT form while the write of it is
    // on its way, and the controls are the ones of the button.
    context.onCreateSave?.(note, form, save, context.userId);
  });

  form.addEventListener('input', () => {
    // THE TYPING IN A FORM THAT IS OVER - it belongs to NO form: the draft of
    // the preparation that comes is not touched by it.  The note of the reader
    // that is gone may never travel with the request of the reader that is
    // here.
    if (!context.isTheFormOfTheOpen(form)) return;

    const control = form.elements.namedItem('note');
    const note = control instanceof HTMLTextAreaElement ? control.value : '';

    context.onCreateTyped?.(note);
  });

  return form;
}

/**
 * Builds the form of the decision of a request.
 *
 * @param context what the section needs
 * @param id      the id of the request
 * @returns the form
 */
function approvalDecisionForm(
  context: ApprovalSectionContext,
  id: string,
): HTMLFormElement {
  const scope = approvalDecisionScope(id);
  const form = el('form', { class: 'form', 'data-form': scope });

  if (context.message !== null && context.message !== undefined) {
    form.appendChild(alertBox(context.message));
  }

  const approve = el('button', { type: 'submit', class: 'button button-primary' }, 'Approve');
  const reject = el('button', { type: 'submit', class: 'button' }, 'Reject');
  const cancel = cancelButton(scope);

  approve.setAttribute('data-form-button', scope);
  reject.setAttribute('data-form-button', scope);

  cancel.addEventListener('click', () => {
    context.onDecideCancel?.();
  });

  form.appendChild(el('div', { class: 'actions' }, approve, reject, cancel));

  form.addEventListener('submit', (event) => {
    event.preventDefault();

    const button = (event.submitter ?? null) as HTMLButtonElement | null;
    const decision = button?.textContent === 'Reject' ? 'rejected' : 'approved';

    context.onDecideSubmit?.(id, decision, form, context.userId);
  });

  return form;
}

/**
 * Builds the section of the approval requests of a transporter.
 *
 * @param context what the section needs
 * @returns the section
 */
export function renderApprovalSection(context: ApprovalSectionContext): HTMLElement {
  const section = el('section', { class: 'section' });

  section.appendChild(el('h2', {}, 'Approval requests'));

  // A READ THAT FAILED IS NOT AN EMPTY LIST - the exact words of the failure
  // are shown and NO write is offered at all.
  if (context.readError !== null && context.readError !== undefined) {
    section.appendChild(alertBox(context.readError));

    return section;
  }

  // THE SCHEDULE IS OPAQUE TEXT - it is shown as it is stored and it is never
  // parsed, never summed and never written.
  section.appendChild(
    el(
      'p',
      { class: 'facts' },
      'Payment schedule:',
      context.transporter.payment_schedule ?? DASH,
    ),
  );

  if (context.message !== null && context.message !== undefined) {
    section.appendChild(alertBox(context.message));
  }

  const actions = el('div', { class: 'actions' });

  if (canCreateApprovals(context.role)) {
    if (!theTargetIsAlreadyDone('transporter_approval', context.transporter)) {
      const request = el('button', { type: 'button', class: 'button' }, REQUEST_TRANSPORTER);

      request.addEventListener('click', () => {
        context.onRequestCreate?.('transporter_approval');
      });

      actions.appendChild(request);
    }

    if (!theTargetIsAlreadyDone('payment_schedule_confirmation', context.transporter)) {
      const request = el('button', { type: 'button', class: 'button' }, REQUEST_SCHEDULE);

      request.addEventListener('click', () => {
        context.onRequestCreate?.('payment_schedule_confirmation');
      });

      actions.appendChild(request);
    }
  }

  section.appendChild(actions);

  if (context.openCreate !== null && context.openCreate !== undefined) {
    section.appendChild(approvalCreateForm(context, context.openCreate));
  }

  if (context.requests.length > 0) {
    const body = el('tbody');

    for (const row of context.requests) body.appendChild(approvalRow(context, row));

    section.appendChild(el('table', { class: 'table' }, body));
  } else {
    section.appendChild(el('p', { class: 'empty' }, APPROVAL_EMPTY_TEXT));
  }

  if (context.openDecision !== null && context.openDecision !== undefined) {
    section.appendChild(approvalDecisionForm(context, context.openDecision));
  }

  return section;
}

// The words of the three refusals that the section may show are exported, so
// that the module of the wiring and the module of the view say the SAME
// thing.
export { APPROVAL_ACTION_GONE, APPROVAL_NO_CHANGE, APPROVAL_ROLE_REFUSAL };
