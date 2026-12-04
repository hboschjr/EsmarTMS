// ---------------------------------------------------------------------------
// src/views/loads.ts - the list of the loads.
//
// One row per load: the notes of the load are the first cell, then the
// loadcon, the kind, the status and the value.  The row opens the load with
// its legs.
//
// The buttons that close a load are shown to operations and management only,
// and only while the load is open.  The refusal of the database is shown
// UNCHANGED in the row that it belongs to.
//
// THE FORM OF A NEW LOAD
//   Operations and management get the button that creates a draft load -
//   finance and administration keep a list that they only read.  The form
//   sends the kind, the customer of the pick-list, the notes, the value, the
//   fields of BE-1 and the two moments of the loadcon: the loadcon and the
//   status belong to the database.
// ---------------------------------------------------------------------------

import { el, text } from '../dom';
import { formatZar } from '../format';
import type { CloseStatus, CloseTable } from '../close';
import type { CustomerRow, LoadRow } from '../api';
import { canCreateLoad } from '../roles';
import { cancelButton, saveButton, selectField, textAreaField, textField, valueOf, type Option } from './fields';
import { renderNav } from './nav';
import type { ActionMessage } from './load-detail';

/** The values of the form of a new load. */
export interface LoadValues {
  kind: string;
  customerId: string | null;
  notes: string | null;
  loadValue: string | null;
  customerReference: string | null;
  customerRequestDetails: string | null;
  commercialRequirements: string | null;
  depot: string | null;
  controller: string | null;
  /** The moments of the loadcon - they are the moments of the edit. */
  loadconSentToTransporterAt: string | null;
  loadconSentToCustomerAt: string | null;
}

/** What the list needs. */
export interface LoadsContext {
  loads: LoadRow[];
  /** Whether the role of the caller may close. */
  mayClose: boolean;
  /** The role of the caller - it chooses the buttons. */
  role: string | null;
  /**
   * Whether the role of the caller may write the customers.
   *
   * THE BUTTON OF THE CUSTOMERS IS ON THE LOADS TOO
   *   The office that onboards a customer works with the loads and with the
   *   customers: the button is on both screens and it opens the form of the
   *   customer on the screen of the customers.
   */
  mayWriteCustomers: boolean;
  /** The customers of the pick-list of the form of a new load. */
  customers: CustomerRow[];
  /** Whether the form of a new load is open. */
  creating: boolean;
  /**
   * The values that were typed in the form of a new load - they are the
   * defaults of the form after a refusal, because a refusal may never throw
   * the work of the reader away (Dennis S9).
   */
  createDraft: LoadValues | null;
  /** The refusal of the last action - and the place where it belongs. */
  message: ActionMessage | null;
  /** The refusal of the server, per record. */
  errors: Map<string, string>;
  onOpen: (id: string) => void;
  onClose: (table: CloseTable, id: string, status: CloseStatus, button: HTMLButtonElement) => void;
  onLogout: () => void;
  onCreate: () => void;
  onCancelCreate: () => void;
  onSaveLoad: (values: LoadValues, button: HTMLButtonElement) => void;
  /** The reader opens the form of a new customer. */
  onCreateCustomer: () => void;
  /** The reader walks to another screen. */
  onNavigate: (path: string) => void;
}

/**
 * Whether a status is still open - a delivered or a cancelled row is closed
 * for ever.
 *
 * @param status the status
 * @returns true when the row may still be closed
 */
export function isOpen(status: string | null | undefined): boolean {
  const value = typeof status === 'string' ? status.trim().toLowerCase() : '';

  return value !== 'delivered' && value !== 'cancelled';
}

/**
 * Builds the button that closes a record.
 *
 * @param label  the label of the button
 * @param table  the table of the record
 * @param id     the id of the record
 * @param status the status that the record would get
 * @param context what the list needs
 * @returns the button
 */
export function closeButton(
  label: string,
  table: CloseTable,
  id: string,
  status: CloseStatus,
  context: { onClose: LoadsContext['onClose'] },
): HTMLButtonElement {
  const button = el(
    'button',
    {
      type: 'button',
      class: label === 'Deliver' ? 'button button-primary button-small' : 'button button-small',
    },
    label,
  );

  button.addEventListener('click', () => context.onClose(table, id, status, button));

  return button;
}

/**
 * Builds the alert of a refusal - the message of the server, unchanged.
 *
 * @param message the message of the server
 * @returns the alert
 */
export function alertBox(message: string): HTMLElement {
  return el('p', { class: 'alert', role: 'alert' }, message);
}

/**
 * Builds the form of a new load.
 *
 * THE VALUES THAT WERE TYPED
 *   After a refusal the form is built again - and the values that were typed
 *   are the defaults of it, so that the reader does not type all of it a
 *   second time (Dennis S9).
 *
 * @param context what the list needs
 * @returns the form
 */
function loadCreateForm(context: LoadsContext): HTMLElement {
  const scope = 'load-create';

  // THE DRAFT OF THE FORM - the values that were typed and were refused.
  const draft = context.createDraft;

  const form = el('form', { class: 'form', 'data-form': scope });

  const customers: Option[] = [{ value: '', label: 'No customer' }];

  for (const customer of context.customers) {
    customers.push({ value: customer.id, label: text(customer.name) });
  }

  const kinds: Option[] = [
    { value: 'LC', label: 'LC' },
    { value: 'ML', label: 'ML' },
  ];

  const fields = el(
    'div',
    { class: 'form-grid' },
    selectField(scope, 'Kind', 'kind', kinds, draft?.kind ?? 'LC'),
    selectField(scope, 'Customer', 'customer_id', customers, draft?.customerId ?? ''),
    textField(scope, 'Notes', 'notes', draft?.notes ?? ''),
    textField(scope, 'Load value (ZAR)', 'load_value_zar', draft?.loadValue ?? ''),
    textField(scope, 'Customer reference', 'customer_reference', draft?.customerReference ?? ''),
    textAreaField(scope, 'Request details', 'customer_request_details', draft?.customerRequestDetails ?? ''),
    textAreaField(scope, 'Commercial requirements', 'commercial_requirements', draft?.commercialRequirements ?? ''),
    textField(scope, 'Depot', 'depot', draft?.depot ?? ''),
    textField(scope, 'Controller', 'controller', draft?.controller ?? ''),
    // THE MOMENTS OF THE LOADCON - the same labels as the form of the edit:
    // the reader of the screen learns ONE thing about the loadcon and not
    // two.
    textField(
      scope,
      'Loadcon sent to the transporter',
      'loadcon_sent_to_transporter_at',
      draft?.loadconSentToTransporterAt ?? '',
      undefined,
      'datetime-local',
    ),
    textField(scope, 'Loadcon sent to the customer', 'loadcon_sent_to_customer_at', draft?.loadconSentToCustomerAt ?? '', undefined, 'datetime-local'),
  );

  // THE HINT OF THE TEXT - once in the form.
  fields.appendChild(el('p', { class: 'hint' }, 'Up to 200 characters'));

  if (context.message && context.message.scope === scope) {
    fields.appendChild(alertBox(context.message.text));
  }

  const save = saveButton(scope);
  const cancel = cancelButton(scope);

  cancel.addEventListener('click', () => context.onCancelCreate());

  form.appendChild(fields);
  form.appendChild(el('div', { class: 'actions' }, save, cancel));

  form.addEventListener('submit', (event) => {
    event.preventDefault();

    context.onSaveLoad(
      {
        kind: valueOf(form, 'kind'),
        customerId: valueOf(form, 'customer_id'),
        notes: valueOf(form, 'notes'),
        loadValue: valueOf(form, 'load_value_zar'),
        customerReference: valueOf(form, 'customer_reference'),
        customerRequestDetails: valueOf(form, 'customer_request_details'),
        commercialRequirements: valueOf(form, 'commercial_requirements'),
        depot: valueOf(form, 'depot'),
        controller: valueOf(form, 'controller'),
        loadconSentToTransporterAt: valueOf(form, 'loadcon_sent_to_transporter_at'),
        loadconSentToCustomerAt: valueOf(form, 'loadcon_sent_to_customer_at'),
      },
      save,
    );
  });

  return form;
}

/**
 * Builds the list of the loads.
 *
 * @param context what the list needs
 * @returns the page
 */
export function renderLoads(context: LoadsContext): HTMLElement {
  const logOut = el('button', { type: 'button', class: 'button' }, 'Log out');

  logOut.addEventListener('click', () => context.onLogout());

  const actions = el('div', { class: 'actions' });

  if (canCreateLoad(context.role)) {
    const create = el('button', { type: 'button', class: 'button button-primary' }, 'Create load');

    create.addEventListener('click', () => context.onCreate());

    actions.appendChild(create);
  }

  if (context.mayWriteCustomers) {
    const createCustomer = el(
      'button',
      { type: 'button', class: 'button button-primary' },
      'Create customer',
    );

    createCustomer.addEventListener('click', () => context.onCreateCustomer());

    actions.appendChild(createCustomer);
  }

  actions.appendChild(logOut);

  const rows = context.loads.map((load) => {
    const open = el('button', { type: 'button', class: 'button button-quiet button-small' }, 'Open');

    open.addEventListener('click', () => context.onOpen(load.id));

    const status = el('td', { class: 'cell-status', 'data-label': 'Status' }, text(load.status));
    const refusal = context.errors.get(load.id);

    if (refusal) status.appendChild(alertBox(refusal));

    const actions = el('td', { class: 'cell-actions', 'data-label': 'Actions' });

    if (context.mayClose && isOpen(load.status)) {
      actions.appendChild(closeButton('Deliver', 'loads', load.id, 'delivered', context));
      actions.appendChild(closeButton('Cancel', 'loads', load.id, 'cancelled', context));
    }

    const row = el(
      'tr',
      // The id of the record in the markup - two loads with the same text
      // have the same words, and only the id tells them apart.
      { 'data-id': load.id, class: 'opens' },
      el('td', { class: 'cell-notes', 'data-label': 'Notes' }, open, ' ', text(load.notes)),
      el('td', { 'data-label': 'Loadcon' }, text(load.loadcon)),
      el('td', { 'data-label': 'Kind' }, text(load.kind)),
      status,
      el('td', { class: 'cell-value', 'data-label': 'Value (ZAR)' }, formatZar(load.load_value_zar)),
      actions,
    );

    // THE ROW OPENS THE LOAD - the reader may click anywhere in the row.  A
    // button of the row does its own work and never opens the load.
    row.addEventListener('click', (event) => {
      const target = event.target;

      if (target instanceof Element && target.closest('button') !== null) return;

      context.onOpen(load.id);
    });

    return row;
  });

  const table = el(
    'table',
    { class: 'table' },
    el('caption', { class: 'visually-hidden' }, 'The loads'),
    el(
      'thead',
      {},
      el(
        'tr',
        {},
        el('th', { scope: 'col' }, 'Notes'),
        el('th', { scope: 'col' }, 'Loadcon'),
        el('th', { scope: 'col' }, 'Kind'),
        el('th', { scope: 'col' }, 'Status'),
        el('th', { scope: 'col' }, 'Value (ZAR)'),
        el('th', { scope: 'col' }, 'Actions'),
      ),
    ),
    el('tbody', {}, ...rows),
  );

  const pageRefusal =
    context.message && context.message.scope === 'page' ? alertBox(context.message.text) : null;

  return el(
    'main',
    { class: 'page' },
    renderNav({ current: 'loads', onNavigate: context.onNavigate }),
    el('div', { class: 'page-head' }, el('h1', {}, 'Loads'), actions),
    pageRefusal,
    context.creating ? loadCreateForm(context) : null,
    // The table scrolls inside its own box on a wide screen - and on a NARROW
    // screen the rows of the table become CARDS (the style sheet): every row
    // keeps its elements - it is still a table, a row is still a row and a
    // cell is still a cell - and the name of the column stands in front of
    // every cell.  The page itself never scrolls sideways.
    el('div', { class: 'table-wrap' }, table),
  );
}
