// ---------------------------------------------------------------------------
// src/views/customer-detail.ts - a customer with its contacts and its
// checklist.
//
// THE CUSTOMER
//   The page shows the six fields of the business of the customer and the
//   two fields of the server - the maker and the moment.  Administration and
//   management get the button that edits the customer: finance and
//   operations read the customer and only read it.
//
// THE CONTACTS AND THE CHECKLIST
//   The contacts are the primary one first and then the full name and the
//   id; the items of the checklist are the display order and then the id.  A
//   value that is not there is the dash of the interface and never an empty
//   cell.
//
// THERE IS NO DELETE
//   The page has no button that takes a row away: the database grants no
//   Delete and the onboarding of a customer lives for ever.
//
// THE DRAFT OF THE READER
//   The values that were typed are the work of the reader: a paint of the
//   same reader paints them again and a paint of another screen throws them
//   away.  A refusal of the server keeps them and shows its own words.
// ---------------------------------------------------------------------------

import { el } from '../dom';
import { EMPTY_VALUE } from '../format';
import type { ContactRow, CustomerRow, PodItemRow } from '../api';
import type { ContactValues, CustomerValues, PodItemValues } from '../customers';
import { nextDisplayOrder } from '../customers';
import { canWriteCustomers } from '../roles';
import { cancelButton, field, saveButton, textField, valueOf } from './fields';
import { alertBox } from './loads';
import { renderNav } from './nav';
import {
  customerForm,
  optionalText,
  textOfValue,
  type Ui4bMessage,
} from './customers';

/** The scope of the form of the edit of the customer. */
export const CUSTOMER_EDIT_SCOPE = 'customer-edit';

/** The scope of the form of a new contact. */
export const CONTACT_CREATE_SCOPE = 'contact-create';

/** The scope of the form of a new item of the checklist. */
export const POD_CREATE_SCOPE = 'pod-create';

/**
 * The scope of the form of the edit of ONE contact.
 *
 * @param id the id of the contact
 * @returns the scope
 */
export function contactEditScope(id: string): string {
  return `contact-edit:${id}`;
}

/**
 * The scope of the form of the edit of ONE item of the checklist.
 *
 * @param id the id of the item
 * @returns the scope
 */
export function podEditScope(id: string): string {
  return `pod-edit:${id}`;
}

/**
 * Builds a field of a box - the label and the box.
 *
 * @param scope   the name of the form
 * @param label   the words of the label
 * @param name    the name of the control - the name that the form sends
 * @param checked whether the box is checked
 * @returns the field
 */
function checkField(scope: string, label: string, name: string, checked: boolean): HTMLElement {
  const control = el('input', { class: 'input', type: 'checkbox', name });

  if (checked) control.setAttribute('checked', '');

  return field(scope, label, control);
}

/**
 * The yes and the no of a box.
 *
 * @param value the value of the box - null when it is not there
 * @returns the words
 */
function yesOrNo(value: boolean | null | undefined): string {
  if (value === null || value === undefined) return EMPTY_VALUE;

  return value ? 'Yes' : 'No';
}

/**
 * The values of the form of a contact.
 *
 * @param form the form
 * @returns the values
 */
export function contactValuesOf(form: HTMLFormElement): ContactValues {
  const primary = form.elements.namedItem('is_primary') as HTMLInputElement | null;

  return {
    full_name: valueOf(form, 'full_name'),
    email: valueOf(form, 'email'),
    phone: valueOf(form, 'phone'),
    job_title: valueOf(form, 'job_title'),
    is_primary: primary !== null && primary.checked,
  };
}

/**
 * The values of the form of an item of the checklist.
 *
 * @param form the form
 * @returns the values
 */
export function podValuesOf(form: HTMLFormElement): PodItemValues {
  const mandatory = form.elements.namedItem('mandatory') as HTMLInputElement | null;

  return {
    document_type: valueOf(form, 'document_type'),
    mandatory: mandatory !== null && mandatory.checked,
    display_order: valueOf(form, 'display_order'),
  };
}

/** The form of a contact - the create and the edit. */
export interface ContactFormContext {
  message: Ui4bMessage | null;
  values: ContactValues;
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
  onTyped: (values: ContactValues, touched: Set<string>) => void;
  onCancel: () => void;
  onSave: (values: ContactValues, button: HTMLButtonElement) => void;
}

/**
 * Builds the form of a contact.
 *
 * @param scope   the name of the form
 * @param context what the form needs
 * @returns the form
 */
function contactForm(scope: string, context: ContactFormContext): HTMLElement {
  const form = el('form', { class: 'form', 'data-form': scope });
  const fields = el('div', { class: 'form-grid' });

  fields.appendChild(
    textField(scope, 'Full name', 'full_name', textOfValue(context.values.full_name)),
  );
  fields.appendChild(textField(scope, 'Email', 'email', textOfValue(context.values.email)));
  fields.appendChild(textField(scope, 'Phone', 'phone', textOfValue(context.values.phone)));
  fields.appendChild(
    textField(scope, 'Job title', 'job_title', textOfValue(context.values.job_title)),
  );
  fields.appendChild(
    checkField(scope, 'Primary contact', 'is_primary', context.values.is_primary === true),
  );

  if (context.message !== null && context.message.scope === scope) {
    fields.appendChild(alertBox(context.message.text));
  }

  const save = saveButton(scope);
  const cancel = cancelButton(scope);

  cancel.addEventListener('click', () => context.onCancel());

  form.appendChild(fields);
  form.appendChild(el('div', { class: 'actions' }, save, cancel));

  form.addEventListener('input', (event) => {
    const target = event.target;

    if (!(target instanceof HTMLInputElement)) return;

    // THE TYPING IN A FORM THAT IS OVER - it belongs to NO form: the draft and
    // the touched set of the form that comes are not touched by it.
    if (!context.isTheFormOfTheOpen(form)) return;

    context.touched.add(target.name);

    context.onTyped(contactValuesOf(form), context.touched);
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();

    context.onSave(contactValuesOf(form), save);
  });

  return form;
}

/** The form of an item of the checklist - the create and the edit. */
export interface PodFormContext {
  message: Ui4bMessage | null;
  values: PodItemValues;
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
  onTyped: (values: PodItemValues, touched: Set<string>) => void;
  onCancel: () => void;
  onSave: (values: PodItemValues, button: HTMLButtonElement) => void;
}

/**
 * Builds the form of an item of the checklist.
 *
 * @param scope   the name of the form
 * @param context what the form needs
 * @returns the form
 */
function podForm(scope: string, context: PodFormContext): HTMLElement {
  const form = el('form', { class: 'form', 'data-form': scope });
  const fields = el('div', { class: 'form-grid' });

  fields.appendChild(
    textField(scope, 'Document type', 'document_type', textOfValue(context.values.document_type)),
  );
  fields.appendChild(
    checkField(scope, 'Mandatory', 'mandatory', context.values.mandatory !== false),
  );
  fields.appendChild(
    textField(scope, 'Display order', 'display_order', textOfValue(context.values.display_order)),
  );

  if (context.message !== null && context.message.scope === scope) {
    fields.appendChild(alertBox(context.message.text));
  }

  const save = saveButton(scope);
  const cancel = cancelButton(scope);

  cancel.addEventListener('click', () => context.onCancel());

  form.appendChild(fields);
  form.appendChild(el('div', { class: 'actions' }, save, cancel));

  form.addEventListener('input', (event) => {
    const target = event.target;

    if (!(target instanceof HTMLInputElement)) return;

    // THE TYPING IN A FORM THAT IS OVER - it belongs to NO form: the draft and
    // the touched set of the form that comes are not touched by it.
    if (!context.isTheFormOfTheOpen(form)) return;

    context.touched.add(target.name);

    context.onTyped(podValuesOf(form), context.touched);
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();

    context.onSave(podValuesOf(form), save);
  });

  return form;
}

/** The form of a contact that is open. */
export interface OpenForm {
  /** The scope of the form - it is the name of the form on the page. */
  scope: string;
  /** The id of the row that is edited - null when the form creates a row. */
  id: string | null;
}

/** What the detail of a customer needs. */
export interface CustomerDetailContext {
  /** The role of the caller - it chooses the buttons. */
  role: string | null;
  /** The customer of the page. */
  customer: CustomerRow | null;
  /** The contacts of the customer. */
  contacts: ContactRow[];
  /** The items of the checklist of the customer. */
  podItems: PodItemRow[];
  /** The refusal of the last action - it belongs to a form of the screen. */
  message: Ui4bMessage | null;
  /** Whether the form of the edit of the customer is open. */
  editingCustomer: boolean;
  /** The values of the form of the edit of the customer. */
  customerDraft: CustomerValues | null;
  /** The fields of the form of the customer that the reader typed in. */
  customerTouched: Set<string>;
  /** The form of a contact that is open - null when it is closed. */
  contactForm: OpenForm | null;
  /** The values of the form of the contact. */
  contactDraft: ContactValues | null;
  /** The fields of the form of the contact that the reader typed in. */
  contactTouched: Set<string>;
  /** The form of an item of the checklist that is open - null when it is closed. */
  podForm: OpenForm | null;
  /** The values of the form of the item. */
  podDraft: PodItemValues | null;
  /** The fields of the form of the item that the reader typed in. */
  podTouched: Set<string>;
  /** Whether the form is the form of the open of NOW. */
  isTheFormOfTheOpen: (form: HTMLFormElement) => boolean;
  /** The reader opens the form of the edit of the customer. */
  onEditCustomer: () => void;
  /** The reader throws the form of the edit of the customer away. */
  onCancelCustomer: () => void;
  /** The reader typed in the form of the edit of the customer. */
  onCustomerTyped: (values: CustomerValues, touched: Set<string>) => void;
  /** The reader saved the form of the edit of the customer. */
  onSaveCustomer: (values: CustomerValues, button: HTMLButtonElement) => void;
  /** The reader opens the form of a new contact. */
  onAddContact: () => void;
  /** The reader opens the form of the edit of a contact. */
  onEditContact: (id: string) => void;
  /** The reader throws the form of the contact away. */
  onCancelContact: () => void;
  /** The reader typed in the form of the contact. */
  onContactTyped: (values: ContactValues, touched: Set<string>) => void;
  /** The reader saved the form of the contact. */
  onSaveContact: (values: ContactValues, button: HTMLButtonElement) => void;
  /** The reader opens the form of a new item of the checklist. */
  onAddPodItem: () => void;
  /** The reader opens the form of the edit of an item of the checklist. */
  onEditPodItem: (id: string) => void;
  /** The reader throws the form of the item away. */
  onCancelPodItem: () => void;
  /** The reader typed in the form of the item. */
  onPodTyped: (values: PodItemValues, touched: Set<string>) => void;
  /** The reader saved the form of the item. */
  onSavePodItem: (values: PodItemValues, button: HTMLButtonElement) => void;
  /** The reader walks to the list of the customers. */
  onBack: () => void;
  /** The reader walks to another screen. */
  onNavigate: (path: string) => void;
}

/**
 * Builds the detail of a customer.
 *
 * @param context what the detail needs
 * @returns the page
 */
export function renderCustomerDetail(context: CustomerDetailContext): HTMLElement {
  const customer = context.customer;
  const mayWrite = canWriteCustomers(context.role);

  const actions = el('div', { class: 'actions' });
  const back = el('button', { type: 'button', class: 'button' }, 'Back');

  back.addEventListener('click', () => context.onBack());

  actions.appendChild(back);

  if (mayWrite) {
    const edit = el('button', { type: 'button', class: 'button button-primary' }, 'Edit');

    edit.addEventListener('click', () => context.onEditCustomer());

    actions.appendChild(edit);
  }

  const facts = el(
    'dl',
    { class: 'facts' },
    el('dt', {}, 'Name'),
    el('dd', {}, optionalText(customer?.name ?? null)),
    el('dt', {}, 'Sage code'),
    el('dd', {}, optionalText(customer?.sage_code ?? null)),
    el('dt', {}, 'Sage name'),
    el('dd', {}, optionalText(customer?.sage_name ?? null)),
    el('dt', {}, 'Registration number'),
    el('dd', {}, optionalText(customer?.registration_number ?? null)),
    el('dt', {}, 'VAT number'),
    el('dd', {}, optionalText(customer?.vat_number ?? null)),
    el('dt', {}, 'Address'),
    el('dd', {}, optionalText(customer?.address ?? null)),
    el('dt', {}, 'Created at'),
    el('dd', {}, optionalText(customer?.created_at ?? null)),
    el('dt', {}, 'Created by'),
    el('dd', {}, optionalText(customer?.created_by ?? null)),
    // THE ID OF THE CUSTOMER - it is a fact of the row and it is READ ONLY:
    // the reader may never change it and there is no control for it.
    el('dt', {}, 'Id'),
    el('dd', {}, optionalText(customer?.id ?? null)),
  );

  const contactRows = context.contacts.map((contact) => {
    const row = el(
      'tr',
      { 'data-id': contact.id },
      el('td', { 'data-label': 'Full name' }, optionalText(contact.full_name)),
      el('td', { 'data-label': 'Email' }, optionalText(contact.email ?? null)),
      el('td', { 'data-label': 'Phone' }, optionalText(contact.phone ?? null)),
      el('td', { 'data-label': 'Job title' }, optionalText(contact.job_title ?? null)),
      el('td', { 'data-label': 'Primary contact' }, yesOrNo(contact.is_primary)),
    );

    if (mayWrite) {
      const edit = el('button', { type: 'button', class: 'button button-small' }, 'Edit');

      edit.addEventListener('click', () => context.onEditContact(contact.id));

      row.appendChild(el('td', { class: 'cell-actions', 'data-label': 'Actions' }, edit));
    }

    return row;
  });

  const contactTable = el(
    'table',
    { class: 'table' },
    el('caption', { class: 'visually-hidden' }, 'The contacts of the customer'),
    el(
      'thead',
      {},
      el(
        'tr',
        {},
        el('th', { scope: 'col' }, 'Full name'),
        el('th', { scope: 'col' }, 'Email'),
        el('th', { scope: 'col' }, 'Phone'),
        el('th', { scope: 'col' }, 'Job title'),
        el('th', { scope: 'col' }, 'Primary contact'),
        el('th', { scope: 'col' }, 'Actions'),
      ),
    ),
    el('tbody', {}, ...contactRows),
  );

  const contactActions = el('div', { class: 'actions' });

  if (mayWrite) {
    const add = el('button', { type: 'button', class: 'button button-primary' }, 'Add contact');

    add.addEventListener('click', () => context.onAddContact());

    contactActions.appendChild(add);
  }

  const podRows = context.podItems.map((item) => {
    const row = el(
      'tr',
      { 'data-id': item.id },
      el('td', { 'data-label': 'Document type' }, optionalText(item.document_type)),
      // THE SPACE BETWEEN THE CELLS - the cells of a table stand next to each
      // other and the text of a row is ONE text: the space keeps the words of
      // the document type apart from the words of the cell that follows it.
      ' ',
      el('td', { 'data-label': 'Mandatory' }, yesOrNo(item.mandatory)),
      ' ',
      el('td', { 'data-label': 'Display order' }, optionalText(item.display_order?.toString() ?? null)),
      ' ',
    );

    if (mayWrite) {
      const edit = el('button', { type: 'button', class: 'button button-small' }, 'Edit');

      edit.addEventListener('click', () => context.onEditPodItem(item.id));

      row.appendChild(el('td', { class: 'cell-actions', 'data-label': 'Actions' }, edit));
    }

    return row;
  });

  const podTable = el(
    'table',
    { class: 'table' },
    el('caption', { class: 'visually-hidden' }, 'The checklist of the customer'),
    el(
      'thead',
      {},
      el(
        'tr',
        {},
        el('th', { scope: 'col' }, 'Document type'),
        el('th', { scope: 'col' }, 'Mandatory'),
        el('th', { scope: 'col' }, 'Display order'),
        el('th', { scope: 'col' }, 'Actions'),
      ),
    ),
    el('tbody', {}, ...podRows),
  );

  const podActions = el('div', { class: 'actions' });

  if (mayWrite) {
    const add = el('button', { type: 'button', class: 'button button-primary' }, 'Add document');

    add.addEventListener('click', () => context.onAddPodItem());

    podActions.appendChild(add);
  }

  const customerDefaults: CustomerValues = {
    name: customer?.name ?? '',
    sage_code: customer?.sage_code ?? '',
    sage_name: customer?.sage_name ?? '',
    registration_number: customer?.registration_number ?? '',
    vat_number: customer?.vat_number ?? '',
    address: customer?.address ?? '',
  };

  const contactDefaults: ContactValues = {};

  if (context.contactForm !== null && context.contactForm.id !== null) {
    const contact = context.contacts.find((row) => row.id === context.contactForm?.id);

    contactDefaults.full_name = contact?.full_name ?? '';
    contactDefaults.email = contact?.email ?? '';
    contactDefaults.phone = contact?.phone ?? '';
    contactDefaults.job_title = contact?.job_title ?? '';
    contactDefaults.is_primary = contact?.is_primary === true;
  }

  const podDefaults: PodItemValues = {
    document_type: '',
    mandatory: true,
    // THE ORDER OF THE NEXT ITEM - the biggest order of the checklist and one
    // more.  The items that are there are NOT renumbered.
    display_order: String(
      nextDisplayOrder(context.podItems.map((item) => ({ display_order: item.display_order ?? 0 }))),
    ),
  };

  if (context.podForm !== null && context.podForm.id !== null) {
    const item = context.podItems.find((row) => row.id === context.podForm?.id);

    podDefaults.document_type = item?.document_type ?? '';
    podDefaults.mandatory = item?.mandatory !== false;
    podDefaults.display_order = item?.display_order?.toString() ?? '';
  }

  return el(
    'main',
    { class: 'page' },
    renderNav({ current: 'customers', onNavigate: context.onNavigate }),
    el(
      'div',
      { class: 'page-head' },
      el('h1', {}, optionalText(customer?.name ?? null)),
      actions,
    ),
    facts,
    context.editingCustomer
      ? customerForm(CUSTOMER_EDIT_SCOPE, {
          message: context.message,
          values: context.customerDraft ?? customerDefaults,
          touched: context.customerTouched,
          isTheFormOfTheOpen: context.isTheFormOfTheOpen,
          onTyped: context.onCustomerTyped,
          onCancel: context.onCancelCustomer,
          onSave: context.onSaveCustomer,
        })
      : null,
    el('h2', {}, 'Contacts'),
    contactActions,
    el('div', { class: 'table-wrap' }, contactTable),
    context.contactForm !== null
      ? contactForm(context.contactForm.scope, {
          message: context.message,
          values: context.contactDraft ?? contactDefaults,
          touched: context.contactTouched,
          isTheFormOfTheOpen: context.isTheFormOfTheOpen,
          onTyped: context.onContactTyped,
          onCancel: context.onCancelContact,
          onSave: context.onSaveContact,
        })
      : null,
    el('h2', {}, 'POD checklist'),
    podActions,
    el('div', { class: 'table-wrap' }, podTable),
    context.podForm !== null
      ? podForm(context.podForm.scope, {
          message: context.message,
          values: context.podDraft ?? podDefaults,
          touched: context.podTouched,
          isTheFormOfTheOpen: context.isTheFormOfTheOpen,
          onTyped: context.onPodTyped,
          onCancel: context.onCancelPodItem,
          onSave: context.onSavePodItem,
        })
      : null,
  );
}
