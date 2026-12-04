// ---------------------------------------------------------------------------
// src/views/customers.ts - the list of the customers.
//
// One row per customer: the name, the Sage code and the Sage name, and the
// button that opens the customer with its contacts and its checklist.
//
// THE FORM OF A NEW CUSTOMER
//   Administration and management get the button that creates a customer -
//   finance and operations keep a list that they only read.  The form sends
//   the six fields of the business of a customer: the id, the maker and the
//   moment belong to the database.
//
// THE DRAFT OF THE READER
//   The values that were typed are the work of the reader: a paint of the
//   same reader paints them again and a paint of another screen throws them
//   away.  A refusal of the server keeps them and shows its own words.
// ---------------------------------------------------------------------------

import { el } from '../dom';
import { EMPTY_VALUE } from '../format';
import type { CustomerRow } from '../api';
import type { CustomerValues } from '../customers';
import { canWriteCustomers } from '../roles';
import { cancelButton, saveButton, textField, valueOf } from './fields';
import { alertBox } from './loads';
import { renderNav } from './nav';

/** The refusal of the last action - and the form that it belongs to. */
export interface Ui4bMessage {
  /** The scope of the form that the refusal belongs to. */
  scope: string;
  /** The words of the refusal - the words of the server, unchanged. */
  text: string;
}

/** The six fields of the business of a customer. */
export const CUSTOMER_FIELDS: ReadonlyArray<{ name: keyof CustomerValues; label: string }> = [
  { name: 'name', label: 'Name' },
  { name: 'sage_code', label: 'Sage code' },
  { name: 'sage_name', label: 'Sage name' },
  { name: 'registration_number', label: 'Registration number' },
  { name: 'vat_number', label: 'VAT number' },
  { name: 'address', label: 'Address' },
];

/**
 * The text of a value of a form - a value that is not there is an empty
 * text.
 *
 * @param value the value
 * @returns the text
 */
export function textOfValue(value: string | boolean | null | undefined): string {
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value !== 'string') return '';

  return value;
}

/**
 * The text of a value of the screen - a value that is not there is the dash
 * of the interface.
 *
 * @param value the value
 * @returns the text
 */
export function optionalText(value: string | null | undefined): string {
  if (value === null || value === undefined) return EMPTY_VALUE;
  if (value.trim() === '') return EMPTY_VALUE;

  return value;
}

/**
 * The values of the form of a customer - the text that was typed.
 *
 * @param form the form
 * @returns the values
 */
export function customerValuesOf(form: HTMLFormElement): CustomerValues {
  return {
    name: valueOf(form, 'name'),
    sage_code: valueOf(form, 'sage_code'),
    sage_name: valueOf(form, 'sage_name'),
    registration_number: valueOf(form, 'registration_number'),
    vat_number: valueOf(form, 'vat_number'),
    address: valueOf(form, 'address'),
  };
}

/** What the form of a customer needs. */
export interface CustomerFormContext {
  /** The refusal of the last action - it belongs to this form. */
  message: Ui4bMessage | null;
  /** The values that the form is painted with. */
  values: CustomerValues;
  /**
   * The fields that the reader TYPED in.
   *
   * THE SET IS THE SAME ONE EVERYWHERE
   *   The set belongs to the draft of the form and the view and the handler
   *   hold the SAME set: the typing of the reader adds its field to it and
   *   nothing is lost between two typings.
   */
  touched: Set<string>;
  /**
   * Whether the form is the form of the open of NOW.
   *
   * THE TYPING IN A FORM THAT IS OVER
   *   A form that is still on the screen while the paint that takes its place
   *   is on its way belongs to a paint that is over: what is typed in it
   *   belongs to NO form and it may never fill the form that comes.
   */
  isTheFormOfTheOpen: (form: HTMLFormElement) => boolean;
  /** The reader typed in the form. */
  onTyped: (values: CustomerValues, touched: Set<string>) => void;
  /** The reader threw the form away. */
  onCancel: () => void;
  /** The reader saved the form. */
  onSave: (values: CustomerValues, button: HTMLButtonElement) => void;
}

/**
 * Builds the form of a customer - the create and the edit.
 *
 * THE VALUES OF THE READER
 *   After a refusal and after a paint the form is built again - and the
 *   values that were typed are the values of the form, so that the reader
 *   does not type all of it a second time.
 *
 * @param scope   the name of the form - it keeps the ids of two forms apart
 * @param context what the form needs
 * @returns the form
 */
export function customerForm(scope: string, context: CustomerFormContext): HTMLElement {
  const form = el('form', { class: 'form', 'data-form': scope });
  const fields = el('div', { class: 'form-grid' });

  for (const field of CUSTOMER_FIELDS) {
    fields.appendChild(
      textField(scope, field.label, field.name, textOfValue(context.values[field.name])),
    );
  }

  if (context.message !== null && context.message.scope === scope) {
    fields.appendChild(alertBox(context.message.text));
  }

  const save = saveButton(scope);
  const cancel = cancelButton(scope);

  cancel.addEventListener('click', () => context.onCancel());

  form.appendChild(fields);
  form.appendChild(el('div', { class: 'actions' }, save, cancel));

  // THE TYPING OF THE READER - the values of the form are the values that
  // the reader typed and the field that he typed in is a field that he
  // TOUCHED: only a touched field goes out with a save.
  form.addEventListener('input', (event) => {
    const target = event.target;

    if (!(target instanceof HTMLInputElement)) return;

    // THE TYPING IN A FORM THAT IS OVER - it belongs to NO form: the draft and
    // the touched set of the form that comes are not touched by it.
    if (!context.isTheFormOfTheOpen(form)) return;

    context.touched.add(target.name);

    context.onTyped(customerValuesOf(form), context.touched);
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();

    context.onSave(customerValuesOf(form), save);
  });

  return form;
}

/** What the list of the customers needs. */
export interface CustomersContext {
  /** The role of the caller - it chooses the buttons. */
  role: string | null;
  /** The customers of the list. */
  customers: CustomerRow[];
  /** The refusal of the last action - it belongs to a form of the screen. */
  message: Ui4bMessage | null;
  /** Whether the form of a new customer is open. */
  creating: boolean;
  /** The values of the form of a new customer - null before the first typing. */
  draft: CustomerValues | null;
  /** The fields of the form of a new customer that the reader typed in. */
  touched: Set<string>;
  /** Whether the form is the form of the open of NOW. */
  isTheFormOfTheOpen: (form: HTMLFormElement) => boolean;
  /** The reader opens the form of a new customer. */
  onCreate: () => void;
  /** The reader throws the form of a new customer away. */
  onCancelCreate: () => void;
  /** The reader typed in the form of a new customer. */
  onTyped: (values: CustomerValues, touched: Set<string>) => void;
  /** The reader saved the form of a new customer. */
  onSave: (values: CustomerValues, button: HTMLButtonElement) => void;
  /** The reader opens a customer. */
  onOpen: (id: string) => void;
  /** The reader walks to another screen. */
  onNavigate: (path: string) => void;
}

/**
 * Builds the list of the customers.
 *
 * @param context what the list needs
 * @returns the page
 */
export function renderCustomers(context: CustomersContext): HTMLElement {
  const actions = el('div', { class: 'actions' });
  const mayWrite = canWriteCustomers(context.role);

  if (mayWrite) {
    const create = el(
      'button',
      { type: 'button', class: 'button button-primary' },
      'Create customer',
    );

    create.addEventListener('click', () => context.onCreate());

    actions.appendChild(create);
  }

  const rows = context.customers.map((customer) => {
    const open = el('button', { type: 'button', class: 'button button-quiet button-small' }, 'Open');

    open.addEventListener('click', () => context.onOpen(customer.id));

    const row = el(
      'tr',
      { 'data-id': customer.id, class: 'opens' },
      el('td', { 'data-label': 'Name' }, optionalText(customer.name)),
      el('td', { 'data-label': 'Sage code' }, optionalText(customer.sage_code)),
      el('td', { 'data-label': 'Sage name' }, optionalText(customer.sage_name)),
      el('td', { class: 'cell-actions', 'data-label': 'Actions' }, open),
    );

    // THE ROW OPENS THE CUSTOMER - the reader may click anywhere in the row.
    // A button of the row does its own work and never opens the customer.
    row.addEventListener('click', (event) => {
      const target = event.target;

      if (target instanceof Element && target.closest('button') !== null) return;

      context.onOpen(customer.id);
    });

    return row;
  });

  const table = el(
    'table',
    { class: 'table' },
    el('caption', { class: 'visually-hidden' }, 'The customers'),
    el(
      'thead',
      {},
      el(
        'tr',
        {},
        el('th', { scope: 'col' }, 'Name'),
        el('th', { scope: 'col' }, 'Sage code'),
        el('th', { scope: 'col' }, 'Sage name'),
        el('th', { scope: 'col' }, 'Actions'),
      ),
    ),
    el('tbody', {}, ...rows),
  );

  return el(
    'main',
    { class: 'page' },
    renderNav({ current: 'customers', onNavigate: context.onNavigate }),
    el('div', { class: 'page-head' }, el('h1', {}, 'Customers'), actions),
    // THE FORM BELONGS TO A READER WHO MAY WRITE - a reader who may only read
    // the list never gets the form of a create, whatever the state says.
    context.creating && mayWrite
      ? customerForm('customer-create', {
          message: context.message,
          values: context.draft ?? {},
          touched: context.touched,
          isTheFormOfTheOpen: context.isTheFormOfTheOpen,
          onTyped: context.onTyped,
          onCancel: context.onCancelCreate,
          onSave: context.onSave,
        })
      : null,
    el('div', { class: 'table-wrap' }, table),
  );
}
