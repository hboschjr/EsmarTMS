// ---------------------------------------------------------------------------
// src/views/transporters.ts - the screens of the address book of the office.
//
// THREE SCREENS
//   The list of the transporters, the detail of a transporter with its trucks
//   and its drivers, and the list of the GIT of the next thirty days that
//   operations reads alone.
//
// THE WRITE IS FOR TWO ROLES
//   Administration and management see the buttons of the writes and the other
//   office roles see NO button of a write at all: the hidden button is a
//   convenience and the guard of the data stays in the database.
//
// THE METADATA IS READ ONLY
//   The status, the approval and the payment of the transporter are facts
//   that the screen shows: they are never an input of a form and they never
//   go out with a write.
//
// THE MONEY IS DISPLAYED
//   The cover of a truck is displayed with the helper of the money of the
//   interface and it is never an input: the browser never touches the digits
//   of an amount.
// ---------------------------------------------------------------------------

import { el } from '../dom';
import { carriesTheEvidenceOfAClear } from '../date-input';
import { EMPTY_VALUE, formatZar } from '../format';
import type { DriverDetailRow, TransporterDetailRow, TruckDetailRow } from '../api';
import type { DriverValues, TransporterValues, TruckValues } from '../transporters';
import { canReadGitExpiryList, canWriteTransporters } from '../roles';
import { cancelButton, saveButton, textField, valueOf } from './fields';
import { alertBox } from './loads';
import { renderNav } from './nav';

/** The scope of the form of a new transporter. */
export const TRANSPORTER_CREATE_SCOPE = 'transporter-create';

/** The scope of the form of the edit of a transporter. */
export const TRANSPORTER_EDIT_SCOPE = 'transporter-edit';

/** The scope of the form of a new truck. */
export const TRUCK_CREATE_SCOPE = 'truck-create';

/** The scope of the form of a new driver. */
export const DRIVER_CREATE_SCOPE = 'driver-create';

/**
 * The scope of the form of the edit of a truck.
 *
 * @param id the id of the truck
 * @returns the scope
 */
export function truckEditScope(id: string): string {
  return `truck-edit:${id}`;
}

/**
 * The scope of the form of the edit of a driver.
 *
 * @param id the id of the driver
 * @returns the scope
 */
export function driverEditScope(id: string): string {
  return `driver-edit:${id}`;
}

/** The refusal of the last action of UI-5 - it belongs to a form. */
export interface Ui5Message {
  scope: string;
  text: string;
}

/** The fields of the form of a transporter. */
export const TRANSPORTER_FIELDS: ReadonlyArray<{
  name: keyof TransporterValues;
  label: string;
}> = [
  { name: 'name', label: 'Name' },
  { name: 'sage_code', label: 'Sage code' },
  { name: 'sage_name', label: 'Sage name' },
  { name: 'registration_number', label: 'Registration number' },
  { name: 'vat_number', label: 'VAT number' },
  { name: 'address', label: 'Address' },
];

/** The fields of the form of a truck - the cover is NOT one of them. */
export const TRUCK_FIELDS: ReadonlyArray<{
  name: keyof TruckValues;
  label: string;
  type?: string;
}> = [
  { name: 'registration', label: 'Registration' },
  { name: 'git_policy_number', label: 'GIT policy number' },
  { name: 'git_insurer', label: 'GIT insurer' },
  // THE DAYS OF THE GIT ARE DAYS OF THE CALENDAR - the control is a native
  // date control, so the browser itself refuses a day that is not a day and
  // the reader may never type half of a day.
  { name: 'git_expiry', label: 'GIT expiry', type: 'date' },
  { name: 'git_contingent_expiry', label: 'GIT contingent expiry', type: 'date' },
];

/** The fields of the form of a driver. */
export const DRIVER_FIELDS: ReadonlyArray<{
  name: keyof DriverValues;
  label: string;
  type?: string;
}> = [
  { name: 'full_name', label: 'Full name' },
  { name: 'licence_number', label: 'Licence number' },
  // THE DAY OF THE LICENCE IS A DAY OF THE CALENDAR - the native date
  // control.
  { name: 'licence_expiry', label: 'Licence expiry', type: 'date' },
  { name: 'phone', label: 'Phone' },
];

/**
 * The text of a value that may be missing.
 *
 * @param value the value of the row
 * @returns the text, or a dash when the value is not there
 */
export function optionalText(value: string | null | undefined): string {
  if (value === null || value === undefined) return EMPTY_VALUE;
  if (value.trim() === '') return EMPTY_VALUE;

  return value;
}

/**
 * The values of the form of a transporter.
 *
 * @param form the form
 * @returns the values
 */
export function transporterValuesOf(form: HTMLFormElement): TransporterValues {
  return {
    name: valueOf(form, 'name'),
    sage_code: valueOf(form, 'sage_code'),
    sage_name: valueOf(form, 'sage_name'),
    registration_number: valueOf(form, 'registration_number'),
    vat_number: valueOf(form, 'vat_number'),
    address: valueOf(form, 'address'),
  };
}

/**
 * The values of the form of a truck.
 *
 * @param form the form
 * @returns the values
 */
export function truckValuesOf(form: HTMLFormElement): TruckValues {
  return {
    registration: valueOf(form, 'registration'),
    git_policy_number: valueOf(form, 'git_policy_number'),
    git_insurer: valueOf(form, 'git_insurer'),
    git_expiry: valueOf(form, 'git_expiry'),
    git_contingent_expiry: valueOf(form, 'git_contingent_expiry'),
  };
}

/**
 * The values of the form of a driver.
 *
 * @param form the form
 * @returns the values
 */
export function driverValuesOf(form: HTMLFormElement): DriverValues {
  return {
    full_name: valueOf(form, 'full_name'),
    licence_number: valueOf(form, 'licence_number'),
    licence_expiry: valueOf(form, 'licence_expiry'),
    phone: valueOf(form, 'phone'),
  };
}

/** What a form of UI-5 needs. */
export interface Ui5FormContext {
  message: Ui5Message | null;
  /**
   * Whether the form is the form of the open of NOW.
   *
   * THE TYPING IN A FORM THAT IS OVER
   *   A form that is still on the screen while the paint that takes its place
   *   is on its way belongs to a paint that is over: what is typed in it
   *   belongs to NO form and it may never fill the form that comes.
   */
  isTheFormOfTheOpen: (form: HTMLFormElement) => boolean;
  onCancel: () => void;
  onSave: (button: HTMLButtonElement) => void;
}

/**
 * Builds a form of UI-5 - the fields, the refusal and the two buttons.
 *
 * @param scope   the scope of the form
 * @param fields  the fields of the form
 * @param values  the values of the form
 * @param touched the fields that the reader typed in
 * @param context what the form needs
 * @param read    what the form says when a field was typed in - it says WHICH
 *                field it was, what the flag of the browser was, what the
 *                value of the control is and whether the event carries the
 *                evidence of a deliberate clear
 * @returns the form
 */
function buildForm(
  scope: string,
  fields: ReadonlyArray<{ name: string; label: string; type?: string }>,
  values: Record<string, string>,
  touched: Set<string>,
  context: Ui5FormContext,
  read: (
    form: HTMLFormElement,
    field: string,
    badInput: boolean,
    value: string,
    trusted: boolean,
  ) => void,
): HTMLFormElement {
  // THE BROWSER MAY NOT REFUSE THE FORM - the control of a day is a native
  // date control and the browser blocks the sending of a form that carries a
  // day that is not a day: the submit never leaves the browser and the reader
  // sees the bubble of the browser instead of the words of the interface.
  // The interface refuses the day ITSELF - it reads the flag of the browser -
  // and it refuses it with the words of the interface.
  const form = el('form', { class: 'form', 'data-form': scope, novalidate: true });
  const grid = el('div', { class: 'form-grid' });

  for (const field of fields) {
    grid.appendChild(
      textField(scope, field.label, field.name, values[field.name] ?? '', undefined, field.type),
    );
  }

  if (context.message !== null && context.message.scope === scope) {
    grid.appendChild(alertBox(context.message.text));
  }

  const save = saveButton(scope);
  const cancel = cancelButton(scope);

  cancel.addEventListener('click', () => context.onCancel());

  form.appendChild(grid);
  form.appendChild(el('div', { class: 'actions' }, save, cancel));

  form.addEventListener('input', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;

    // THE TYPING IN A FORM THAT IS OVER - it belongs to NO form: the draft and
    // the touched set of the form that comes are not touched by it.
    if (!context.isTheFormOfTheOpen(form)) return;

    touched.add(target.name);

    // THE FLAG OF THE BROWSER - the control of a day says itself: a native date
    // control whose value was typed in half has an EMPTY value and a RAISED
    // flag of badInput.  The form says WHICH field it was, what the flag of
    // the browser was, what the value of the control is and whether the event
    // carries the evidence of a deliberate clear - the form NEVER guesses.
    read(
      form,
      target.name,
      target.validity.badInput,
      target.value,
      carriesTheEvidenceOfAClear(event),
    );
  });

  // THE COMMIT OF THE BROWSER - the browser says the value of the control is
  // committed: a day that the reader cleared on purpose is committed EMPTY.
  // The evidence of that clear is a TRUSTED event - the event of the reader
  // that the browser itself made.  The type of the event does not matter: a
  // change event carries the evidence and a trusted input event carries it
  // too.  An event of a script is NEVER the evidence of a clear.
  form.addEventListener('change', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;

    // THE CHANGE IN A FORM THAT IS OVER - it belongs to NO form.
    if (!context.isTheFormOfTheOpen(form)) return;

    touched.add(target.name);

    read(
      form,
      target.name,
      target.validity.badInput,
      target.value,
      carriesTheEvidenceOfAClear(event),
    );
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    context.onSave(save);
  });

  return form;
}

/** What the list of the transporters needs. */
export interface TransporterListContext {
  role: string | null;
  transporters: TransporterDetailRow[];
  message: Ui5Message | null;
  creating: boolean;
  draft: TransporterValues | null;
  touched: Set<string>;
  /** Whether the form is the form of the open of NOW. */
  isTheFormOfTheOpen: (form: HTMLFormElement) => boolean;
  onCreate: () => void;
  onCancelCreate: () => void;
  onTyped: (values: TransporterValues, touched: Set<string>) => void;
  onSave: (values: TransporterValues, button: HTMLButtonElement) => void;
  onOpen: (id: string) => void;
  onNavigate: (path: string) => void;
}

/**
 * Builds the list of the transporters.
 *
 * @param context what the list needs
 * @returns the screen
 */
export function renderTransporterList(context: TransporterListContext): HTMLElement {
  const actions = el('div', { class: 'actions' });

  if (canReadGitExpiryList(context.role)) {
    const git = el(
      'a',
      { class: 'button button-quiet', href: '/transporters/git-expiry' },
      'GIT expiry of the next 30 days',
    );

    git.addEventListener('click', (event) => {
      event.preventDefault();
      context.onNavigate('/transporters/git-expiry');
    });

    actions.appendChild(git);
  }

  if (canWriteTransporters(context.role)) {
    const create = el(
      'button',
      { type: 'button', class: 'button button-primary' },
      'Create transporter',
    );

    create.addEventListener('click', () => context.onCreate());

    actions.appendChild(create);
  }

  const rows = context.transporters.map((transporter) => {
    const open = el('button', { type: 'button', class: 'button button-quiet button-small' }, 'Open');

    open.addEventListener('click', () => context.onOpen(transporter.id));

    const row = el(
      'tr',
      { 'data-id': transporter.id, class: 'opens' },
      el('td', { 'data-label': 'Name' }, optionalText(transporter.name)),
      el('td', { 'data-label': 'Sage code' }, optionalText(transporter.sage_code)),
      el('td', { 'data-label': 'Sage name' }, optionalText(transporter.sage_name)),
      el('td', { 'data-label': 'Status' }, optionalText(transporter.status)),
      el('td', { class: 'cell-actions', 'data-label': 'Actions' }, open),
    );

    row.addEventListener('click', (event) => {
      const target = event.target;
      if (target instanceof Element && target.closest('button') !== null) return;

      context.onOpen(transporter.id);
    });

    return row;
  });

  const table = el(
    'table',
    { class: 'table' },
    el('caption', { class: 'visually-hidden' }, 'The transporters of the office'),
    el(
      'thead',
      {},
      el(
        'tr',
        {},
        el('th', { scope: 'col' }, 'Name'),
        el('th', { scope: 'col' }, 'Sage code'),
        el('th', { scope: 'col' }, 'Sage name'),
        el('th', { scope: 'col' }, 'Status'),
        el('th', { scope: 'col' }, 'Actions'),
      ),
    ),
    el('tbody', {}, ...rows),
  );

  const form = context.creating
    ? buildForm(
        TRANSPORTER_CREATE_SCOPE,
        TRANSPORTER_FIELDS,
        (context.draft ?? {}) as unknown as Record<string, string>,
        context.touched,
        {
          message: context.message,
          isTheFormOfTheOpen: context.isTheFormOfTheOpen,
          onCancel: context.onCancelCreate,
          onSave: (button) => {
            const form = button.closest('form');
            if (form === null) return;

            context.onSave(transporterValuesOf(form), button);
          },
        },
        (form) => context.onTyped(transporterValuesOf(form), context.touched),
      )
    : null;

  return el(
    'main',
    { class: 'page' },
    renderNav({ current: 'transporters', onNavigate: context.onNavigate }),
    el('div', { class: 'page-head' }, el('h1', {}, 'Transporters'), actions),
    form,
    el('div', { class: 'table-wrap' }, table),
  );
}

/** The form of a child that is open - null when it is closed. */
export interface OpenChildForm {
  scope: string;
  id: string | null;
}

/** What the detail of a transporter needs. */
export interface TransporterDetailContext {
  role: string | null;
  transporter: TransporterDetailRow | null;
  trucks: TruckDetailRow[];
  drivers: DriverDetailRow[];
  message: Ui5Message | null;
  editing: boolean;
  editDraft: TransporterValues | null;
  editTouched: Set<string>;
  truckForm: OpenChildForm | null;
  truckDraft: TruckValues | null;
  truckTouched: Set<string>;
  driverForm: OpenChildForm | null;
  driverDraft: DriverValues | null;
  driverTouched: Set<string>;
  /** Whether the form is the form of the open of NOW. */
  isTheFormOfTheOpen: (form: HTMLFormElement) => boolean;
  onEdit: () => void;
  onCancelEdit: () => void;
  onEditTyped: (values: TransporterValues, touched: Set<string>) => void;
  onSaveEdit: (values: TransporterValues, button: HTMLButtonElement) => void;
  onAddTruck: () => void;
  onEditTruck: (id: string) => void;
  onCancelTruck: () => void;
  onTruckTyped: (
    values: TruckValues,
    touched: Set<string>,
    field: string,
    badInput: boolean,
    value: string,
    trusted: boolean,
  ) => void;
  onSaveTruck: (values: TruckValues, button: HTMLButtonElement) => void;
  onAddDriver: () => void;
  onEditDriver: (id: string) => void;
  onCancelDriver: () => void;
  onDriverTyped: (
    values: DriverValues,
    touched: Set<string>,
    field: string,
    badInput: boolean,
    value: string,
    trusted: boolean,
  ) => void;
  onSaveDriver: (values: DriverValues, button: HTMLButtonElement) => void;
  onBack: () => void;
  onNavigate: (path: string) => void;
  /**
   * Whether the reader may read the compliance documents - the section of the
   * documents is painted into the holder of it by the caller, once the rows
   * and the folder were read.
   */
  withCompliance: boolean;
  /**
   * Whether the reader may read the approval requests - the section of the
   * requests is painted into the holder of it by the caller, once the rows
   * were read.
   */
  withApprovals: boolean;
}

/**
 * The name of the holder of the section of the compliance documents.
 */
export const COMPLIANCE_HOLDER = 'data-compliance-section';

/**
 * The name of the holder of the section of the approval requests.
 */
export const APPROVAL_HOLDER = 'data-approval-section';

/**
 * Builds the detail of a transporter.
 *
 * @param context what the detail needs
 * @returns the screen
 */
export function renderTransporterDetail(context: TransporterDetailContext): HTMLElement {
  const transporter = context.transporter;
  const mayWrite = canWriteTransporters(context.role);
  const actions = el('div', { class: 'actions' });
  const back = el('button', { type: 'button', class: 'button' }, 'Back');

  back.addEventListener('click', () => context.onBack());

  actions.appendChild(back);

  if (mayWrite) {
    const edit = el('button', { type: 'button', class: 'button button-primary' }, 'Edit');

    edit.addEventListener('click', () => context.onEdit());

    actions.appendChild(edit);
  }

  const facts = el(
    'dl',
    { class: 'facts' },
    el('dt', {}, 'Name'),
    el('dd', {}, optionalText(transporter?.name ?? null)),
    el('dt', {}, 'Sage code'),
    el('dd', {}, optionalText(transporter?.sage_code ?? null)),
    el('dt', {}, 'Sage name'),
    el('dd', {}, optionalText(transporter?.sage_name ?? null)),
    el('dt', {}, 'Registration number'),
    el('dd', {}, optionalText(transporter?.registration_number ?? null)),
    el('dt', {}, 'VAT number'),
    el('dd', {}, optionalText(transporter?.vat_number ?? null)),
    el('dt', {}, 'Address'),
    el('dd', {}, optionalText(transporter?.address ?? null)),
    el('dt', {}, 'Status'),
    el('dd', {}, optionalText(transporter?.status ?? null)),
    el('dt', {}, 'Approval by'),
    el('dd', {}, optionalText(transporter?.approved_by ?? null)),
    el('dt', {}, 'Approval at'),
    el('dd', {}, optionalText(transporter?.approved_at ?? null)),
    el('dt', {}, 'Payment schedule'),
    el('dd', {}, optionalText(transporter?.payment_schedule ?? null)),
    el('dt', {}, 'Payment schedule confirmed by'),
    el('dd', {}, optionalText(transporter?.payment_schedule_confirmed_by ?? null)),
    el('dt', {}, 'Payment schedule confirmed at'),
    el('dd', {}, optionalText(transporter?.payment_schedule_confirmed_at ?? null)),
    el('dt', {}, 'Created at'),
    el('dd', {}, optionalText(transporter?.created_at ?? null)),
    el('dt', {}, 'Created by'),
    el('dd', {}, optionalText(transporter?.created_by ?? null)),
  );

  const transporterDefaults: Record<string, string> = {
    name: transporter?.name ?? '',
    sage_code: transporter?.sage_code ?? '',
    sage_name: transporter?.sage_name ?? '',
    registration_number: transporter?.registration_number ?? '',
    vat_number: transporter?.vat_number ?? '',
    address: transporter?.address ?? '',
  };

  const editForm = context.editing
    ? buildForm(
        TRANSPORTER_EDIT_SCOPE,
        TRANSPORTER_FIELDS,
        (context.editDraft ?? transporterDefaults) as unknown as Record<string, string>,
        context.editTouched,
        {
          message: context.message,
          isTheFormOfTheOpen: context.isTheFormOfTheOpen,
          onCancel: context.onCancelEdit,
          onSave: (button) => {
            const form = button.closest('form');
            if (form === null) return;

            context.onSaveEdit(transporterValuesOf(form), button);
          },
        },
        (form) => context.onEditTyped(transporterValuesOf(form), context.editTouched),
      )
    : null;

  const truckRows = context.trucks.map((truck) => {
    const row = el(
      'tr',
      { 'data-id': truck.id },
      el('td', { 'data-label': 'Registration' }, optionalText(truck.registration)),
      el('td', { 'data-label': 'GIT policy number' }, optionalText(truck.git_policy_number ?? null)),
      el('td', { 'data-label': 'GIT insurer' }, optionalText(truck.git_insurer ?? null)),
      el('td', { 'data-label': 'Cover' }, formatZar(truck.git_cover_limit_zar ?? null)),
      el('td', { 'data-label': 'GIT expiry' }, optionalText(truck.git_expiry ?? null)),
      el('td', { 'data-label': 'GIT contingent expiry' }, optionalText(truck.git_contingent_expiry ?? null)),
      // THE METADATA OF THE ROW - it is READ ONLY: the id, the maker and the
      // moment of the row are read and never written by the reader.
      el('td', { 'data-label': 'Id' }, optionalText(truck.id)),
      el('td', { 'data-label': 'Created by' }, optionalText(truck.created_by ?? null)),
      el('td', { 'data-label': 'Created at' }, optionalText(truck.created_at ?? null)),
    );

    if (mayWrite) {
      const edit = el('button', { type: 'button', class: 'button button-small' }, 'Edit');

      edit.addEventListener('click', () => context.onEditTruck(truck.id));

      row.appendChild(el('td', { class: 'cell-actions', 'data-label': 'Actions' }, edit));
    }

    return row;
  });

  const truckTable = el(
    'table',
    { class: 'table' },
    el('caption', { class: 'visually-hidden' }, 'The trucks of the transporter'),
    el(
      'thead',
      {},
      el(
        'tr',
        {},
        el('th', { scope: 'col' }, 'Registration'),
        el('th', { scope: 'col' }, 'GIT policy number'),
        el('th', { scope: 'col' }, 'GIT insurer'),
        el('th', { scope: 'col' }, 'Cover'),
        el('th', { scope: 'col' }, 'GIT expiry'),
        el('th', { scope: 'col' }, 'GIT contingent expiry'),
        el('th', { scope: 'col' }, 'Id'),
        el('th', { scope: 'col' }, 'Created by'),
        el('th', { scope: 'col' }, 'Created at'),
        el('th', { scope: 'col' }, 'Actions'),
      ),
    ),
    el('tbody', {}, ...truckRows),
  );

  const truckActions = el('div', { class: 'actions' });

  if (mayWrite) {
    const add = el('button', { type: 'button', class: 'button button-primary' }, 'Add truck');

    add.addEventListener('click', () => context.onAddTruck());

    truckActions.appendChild(add);
  }

  const truckDefaults: Record<string, string> = {};

  if (context.truckForm !== null && context.truckForm.id !== null) {
    const truck = context.trucks.find((row) => row.id === context.truckForm?.id);

    truckDefaults.registration = truck?.registration ?? '';
    truckDefaults.git_policy_number = truck?.git_policy_number ?? '';
    truckDefaults.git_insurer = truck?.git_insurer ?? '';
    truckDefaults.git_expiry = truck?.git_expiry ?? '';
    truckDefaults.git_contingent_expiry = truck?.git_contingent_expiry ?? '';
  }

  const truckForm =
    context.truckForm === null
      ? null
      : buildForm(
          context.truckForm.scope,
          TRUCK_FIELDS,
          (context.truckDraft ?? truckDefaults) as unknown as Record<string, string>,
          context.truckTouched,
          {
            message: context.message,
            isTheFormOfTheOpen: context.isTheFormOfTheOpen,
            onCancel: context.onCancelTruck,
            onSave: (button) => {
              const form = button.closest('form');
              if (form === null) return;

              context.onSaveTruck(truckValuesOf(form), button);
            },
          },
          (form, field, badInput, value, trusted) =>
            context.onTruckTyped(
              truckValuesOf(form),
              context.truckTouched,
              field,
              badInput,
              value,
              trusted,
            ),
        );

  const driverRows = context.drivers.map((driver) => {
    const row = el(
      'tr',
      { 'data-id': driver.id },
      el('td', { 'data-label': 'Full name' }, optionalText(driver.full_name)),
      el('td', { 'data-label': 'Licence number' }, optionalText(driver.licence_number ?? null)),
      el('td', { 'data-label': 'Licence expiry' }, optionalText(driver.licence_expiry ?? null)),
      el('td', { 'data-label': 'Phone' }, optionalText(driver.phone ?? null)),
      // THE METADATA OF THE ROW - it is READ ONLY: the id, the maker and the
      // moment of the row are read and never written by the reader.
      el('td', { 'data-label': 'Id' }, optionalText(driver.id)),
      el('td', { 'data-label': 'Created by' }, optionalText(driver.created_by ?? null)),
      el('td', { 'data-label': 'Created at' }, optionalText(driver.created_at ?? null)),
    );

    if (mayWrite) {
      const edit = el('button', { type: 'button', class: 'button button-small' }, 'Edit');

      edit.addEventListener('click', () => context.onEditDriver(driver.id));

      row.appendChild(el('td', { class: 'cell-actions', 'data-label': 'Actions' }, edit));
    }

    return row;
  });

  const driverTable = el(
    'table',
    { class: 'table' },
    el('caption', { class: 'visually-hidden' }, 'The drivers of the transporter'),
    el(
      'thead',
      {},
      el(
        'tr',
        {},
        el('th', { scope: 'col' }, 'Full name'),
        el('th', { scope: 'col' }, 'Licence number'),
        el('th', { scope: 'col' }, 'Licence expiry'),
        el('th', { scope: 'col' }, 'Phone'),
        el('th', { scope: 'col' }, 'Id'),
        el('th', { scope: 'col' }, 'Created by'),
        el('th', { scope: 'col' }, 'Created at'),
        el('th', { scope: 'col' }, 'Actions'),
      ),
    ),
    el('tbody', {}, ...driverRows),
  );

  const driverActions = el('div', { class: 'actions' });

  if (mayWrite) {
    const add = el('button', { type: 'button', class: 'button button-primary' }, 'Add driver');

    add.addEventListener('click', () => context.onAddDriver());

    driverActions.appendChild(add);
  }

  const driverDefaults: Record<string, string> = {};

  if (context.driverForm !== null && context.driverForm.id !== null) {
    const driver = context.drivers.find((row) => row.id === context.driverForm?.id);

    driverDefaults.full_name = driver?.full_name ?? '';
    driverDefaults.licence_number = driver?.licence_number ?? '';
    driverDefaults.licence_expiry = driver?.licence_expiry ?? '';
    driverDefaults.phone = driver?.phone ?? '';
  }

  const driverForm =
    context.driverForm === null
      ? null
      : buildForm(
          context.driverForm.scope,
          DRIVER_FIELDS,
          (context.driverDraft ?? driverDefaults) as unknown as Record<string, string>,
          context.driverTouched,
          {
            message: context.message,
            isTheFormOfTheOpen: context.isTheFormOfTheOpen,
            onCancel: context.onCancelDriver,
            onSave: (button) => {
              const form = button.closest('form');
              if (form === null) return;

              context.onSaveDriver(driverValuesOf(form), button);
            },
          },
          (form, field, badInput, value, trusted) =>
            context.onDriverTyped(
              driverValuesOf(form),
              context.driverTouched,
              field,
              badInput,
              value,
              trusted,
            ),
        );

  return el(
    'main',
    { class: 'page' },
    renderNav({ current: 'transporters', onNavigate: context.onNavigate }),
    el('div', { class: 'page-head' }, el('h1', {}, 'Transporter'), actions),
    facts,
    editForm,
    el('section', { class: 'section' }, el('h2', {}, 'Trucks'), truckActions, truckForm, truckTable),
    el(
      'section',
      { class: 'section' },
      el('h2', {}, 'Drivers'),
      driverActions,
      driverForm,
      driverTable,
    ),
    // THE DOCUMENTS - the holder is filled by the caller when the rows and the
    // folder of the documents were read: the screen of the transporter is
    // usable while that read is on its way.
    context.withCompliance ? el('div', { [COMPLIANCE_HOLDER]: '' }) : null,
    // THE APPROVAL REQUESTS - the holder is filled by the caller when the
    // rows of the requests were read: the screen of the transporter is usable
    // while that read is on its way.
    context.withApprovals ? el('div', { [APPROVAL_HOLDER]: '' }) : null,
  );
}

/** What the list of the GIT of the next thirty days needs. */
export interface GitExpiryListContext {
  window: { from: string; to: string };
  trucks: {
    id: string;
    transporter_id: string | null;
    registration: string | null;
    git_policy_number: string | null;
    git_insurer: string | null;
    git_cover_limit_zar: string | null;
    git_expiry: string | null;
    git_contingent_expiry: string | null;
    transporter: { name: string | null } | null;
  }[];
  onOpen: (id: string) => void;
  onNavigate: (path: string) => void;
}

/** The text that the screen shows when the window holds no truck at all. */
export const GIT_EXPIRY_EMPTY = 'No truck has GIT cover expiring in the next 30 days.';

/**
 * Builds the list of the GIT of the next thirty days.
 *
 * @param context what the list needs
 * @returns the screen
 */
export function renderGitExpiryList(context: GitExpiryListContext): HTMLElement {
  const rows = context.trucks.map((truck) => {
    const open = el('button', { type: 'button', class: 'button button-quiet button-small' }, 'Open');

    open.addEventListener('click', () => {
      if (typeof truck.transporter_id !== 'string' || truck.transporter_id === '') return;

      context.onOpen(truck.transporter_id);
    });

    return el(
      'tr',
      { 'data-id': truck.id },
      el('td', { 'data-label': 'Transporter' }, optionalText(truck.transporter?.name ?? null)),
      el('td', { 'data-label': 'Registration' }, optionalText(truck.registration)),
      el('td', { 'data-label': 'GIT policy number' }, optionalText(truck.git_policy_number ?? null)),
      el('td', { 'data-label': 'GIT insurer' }, optionalText(truck.git_insurer ?? null)),
      el('td', { 'data-label': 'Cover' }, formatZar(truck.git_cover_limit_zar ?? null)),
      el('td', { 'data-label': 'GIT expiry' }, optionalText(truck.git_expiry ?? null)),
      el(
        'td',
        { 'data-label': 'GIT contingent expiry' },
        optionalText(truck.git_contingent_expiry ?? null),
      ),
      el('td', { class: 'cell-actions', 'data-label': 'Actions' }, open),
    );
  });

  const table = el(
    'table',
    { class: 'table' },
    el('caption', { class: 'visually-hidden' }, 'The GIT cover that expires in the next 30 days'),
    el(
      'thead',
      {},
      el(
        'tr',
        {},
        el('th', { scope: 'col' }, 'Transporter'),
        el('th', { scope: 'col' }, 'Registration'),
        el('th', { scope: 'col' }, 'GIT policy number'),
        el('th', { scope: 'col' }, 'GIT insurer'),
        el('th', { scope: 'col' }, 'Cover'),
        el('th', { scope: 'col' }, 'GIT expiry'),
        el('th', { scope: 'col' }, 'GIT contingent expiry'),
        el('th', { scope: 'col' }, 'Actions'),
      ),
    ),
    el('tbody', {}, ...rows),
  );

  const range = el(
    'p',
    { class: 'lead' },
    `The GIT cover that expires from ${context.window.from} to ${context.window.to} - ` +
      'the days of Africa/Johannesburg, today and the thirtieth day of the window.',
  );

  const body =
    context.trucks.length === 0
      ? el('p', { class: 'empty' }, GIT_EXPIRY_EMPTY)
      : el('div', { class: 'table-wrap' }, table);

  return el(
    'main',
    { class: 'page' },
    renderNav({ current: 'transporters', onNavigate: context.onNavigate }),
    el('div', { class: 'page-head' }, el('h1', {}, 'GIT cover of the next 30 days')),
    range,
    body,
  );
}
