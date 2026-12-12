// ---------------------------------------------------------------------------
// src/views/compliance.ts - the compliance documents of a transporter.
//
// THE SECTION OF THE DETAIL
//   The documents of a transporter are a section of the detail of the
//   transporter: the rows of public.compliance_documents and, beside every
//   row, the state of the object of that row in the private bucket.
//
// THE STATE OF A FILE
//   'File available'      the object of the row is in the folder.
//   'Upload needed'       the folder was listed and the object is not in it.
//   'File state unknown'  the folder could NOT be listed: nothing is claimed.
//
// THE LINK OF AN OPEN
//   The signed link is an ordinary anchor that the reader activates himself:
//   target="_blank" and rel="noopener noreferrer".  There is no frame, no
//   embed, no inline viewer and no window.open - and the address of the file
//   is never written anywhere but in the href of that anchor.
//
//   The anchor carries the marker COMPLIANCE_LINK_MARK: the link of an open
//   leaves the screen with its state - a change of the reader, a change of the
//   page and the 60 seconds of its life take it away - and the marker is the
//   way to find the anchor that is on the page when the state is thrown away.
//   The paint that follows may be late, and the address of a file is a BEARER
//   address: the reader that comes may not read the documents at all.
//
// THE FORMS
//   The four forms carry the names of the columns of the database and ONE
//   pick-list of the association whose options are the literal 'Transporter',
//   the registrations of the trucks and the full names of the drivers.
// ---------------------------------------------------------------------------

import { el } from '../dom';
import { carriesTheEvidenceOfAClear } from '../date-input';
import { EMPTY_VALUE } from '../format';
import type { ComplianceDocumentRow } from '../api';
import type { ComplianceFileState, ComplianceValues } from '../compliance';
import { canWriteComplianceDocuments } from '../roles';
import { alertBox } from './loads';
import { cancelButton, field, saveButton, selectField, textField, valueOf, type Option } from './fields';

/** The scope of the form of the add of a document. */
export const COMPLIANCE_CREATE_SCOPE = 'compliance-create';

/**
 * The marker of the anchor of the signed link of an open.
 *
 * THE LINK LEAVES THE SCREEN WITH ITS STATE
 *   The state of the link of an open is thrown away by a change of the
 *   reader, by a change of the page and by the 60 seconds of its life - and
 *   the RENDERED anchor has to go with it.  The marker is the way to find
 *   that anchor on the page: the paint that follows a change may be late, and
 *   the address of a file is a bearer address.
 */
export const COMPLIANCE_LINK_MARK = 'data-compliance-link';

/** The prefix of the scope of the form of the edit of the metadata. */
export const COMPLIANCE_EDIT_PREFIX = 'compliance-edit:';

/** The prefix of the scope of the form of the replacement of a document. */
export const COMPLIANCE_REPLACE_PREFIX = 'compliance-replace:';

/** The prefix of the scope of the form of the retry of an upload. */
export const COMPLIANCE_RETRY_PREFIX = 'compliance-retry:';

/** The words of the three states of the file of a row. */
export const FILE_STATE_WORDS: Record<ComplianceFileState, string> = {
  available: 'File available',
  needed: 'Upload needed',
  unknown: 'File state unknown',
};

/** The value of the pick-list of a truck. */
const VEHICLE_MARK = 'vehicle:';

/** The value of the pick-list of a driver. */
const DRIVER_MARK = 'driver:';

/** The kind of a form of a document. */
export type ComplianceFormKind = 'create' | 'edit' | 'replace' | 'retry';

/** The form of a document that is open - null when none is. */
export interface OpenComplianceForm {
  /** What the form does. */
  kind: ComplianceFormKind;
  /** The document of the form - null for the add. */
  documentId: string | null;
}

/**
 * The scope of a form of a document - the name that the form carries.
 *
 * @param form the form that is open
 * @returns the scope
 */
export function complianceScopeOf(form: OpenComplianceForm): string {
  if (form.kind === 'create') return COMPLIANCE_CREATE_SCOPE;
  if (form.kind === 'edit') return `${COMPLIANCE_EDIT_PREFIX}${form.documentId ?? ''}`;
  if (form.kind === 'replace') return `${COMPLIANCE_REPLACE_PREFIX}${form.documentId ?? ''}`;

  return `${COMPLIANCE_RETRY_PREFIX}${form.documentId ?? ''}`;
}

/**
 * The text of a value that may be missing.
 *
 * @param value the value of the row
 * @returns the text, or the dash of src/format.ts when it is not there
 */
function dashOr(value: string | null | undefined): string {
  if (value === null || value === undefined) return EMPTY_VALUE;
  if (value.trim() === '') return EMPTY_VALUE;

  return value;
}

/** The truck of the association pick-list. */
export interface AssociationTruck {
  id: string;
  registration: string | null;
}

/** The driver of the association pick-list. */
export interface AssociationDriver {
  id: string;
  full_name: string | null;
}

/**
 * The options of the pick-list of the association.
 *
 * @param trucks  the trucks of the transporter
 * @param drivers the drivers of the transporter
 * @returns the options
 */
function associationOptions(
  trucks: ReadonlyArray<AssociationTruck>,
  drivers: ReadonlyArray<AssociationDriver>,
): Option[] {
  return [
    { value: '', label: 'Transporter' },
    ...trucks.map((truck) => ({
      value: `${VEHICLE_MARK}${truck.id}`,
      label: dashOr(truck.registration),
    })),
    ...drivers.map((driver) => ({
      value: `${DRIVER_MARK}${driver.id}`,
      label: dashOr(driver.full_name),
    })),
  ];
}

/**
 * The value of the pick-list of the association.
 *
 * @param values the values of the form or of the row
 * @returns the value of the pick-list
 */
function associationValueOf(values: {
  vehicle_id?: string | null;
  driver_id?: string | null;
}): string {
  if (typeof values.vehicle_id === 'string' && values.vehicle_id !== '') {
    return `${VEHICLE_MARK}${values.vehicle_id}`;
  }

  if (typeof values.driver_id === 'string' && values.driver_id !== '') {
    return `${DRIVER_MARK}${values.driver_id}`;
  }

  return '';
}

/**
 * The vehicle and the driver of the value of the pick-list.
 *
 * @param value the value of the pick-list
 * @returns the vehicle and the driver - a blank text when there is none
 */
function associationOf(value: string): { vehicle_id: string; driver_id: string } {
  if (value.startsWith(VEHICLE_MARK)) {
    return { vehicle_id: value.slice(VEHICLE_MARK.length), driver_id: '' };
  }

  if (value.startsWith(DRIVER_MARK)) {
    return { vehicle_id: '', driver_id: value.slice(DRIVER_MARK.length) };
  }

  return { vehicle_id: '', driver_id: '' };
}

/**
 * The values of the form of a document.
 *
 * @param form the form
 * @returns the values
 */
export function complianceValuesOf(form: HTMLFormElement): ComplianceValues {
  const association = associationOf(valueOf(form, 'association'));

  return {
    document_type: valueOf(form, 'document_type'),
    expiry_date: valueOf(form, 'expiry_date'),
    vehicle_id: association.vehicle_id,
    driver_id: association.driver_id,
    original_filename: valueOf(form, 'original_filename'),
  };
}

/**
 * The file that the input of the form holds.
 *
 * @param form the form
 * @returns the file, or null when there is none
 */
export function complianceFileOf(form: HTMLFormElement): File | null {
  const control = form.elements.namedItem('file');

  if (!(control instanceof HTMLInputElement)) return null;

  return control.files?.[0] ?? null;
}

/** What the section of the compliance documents needs. */
export interface ComplianceContext {
  /** The role of the reader. */
  role: string | null;
  /** The rows of the documents - in the order of the read. */
  documents: ComplianceDocumentRow[];
  /** The trucks of the transporter. */
  trucks: ReadonlyArray<AssociationTruck>;
  /** The drivers of the transporter. */
  drivers: ReadonlyArray<AssociationDriver>;
  /** The state of the file of a row. */
  stateOf: (row: ComplianceDocumentRow) => ComplianceFileState;
  /** The refusal of the section itself - the list of the folder, the upload. */
  sectionMessage: string | null;
  /** The refusal of a form. */
  formMessage: { scope: string; text: string } | null;
  /** The form that is open. */
  openForm: OpenComplianceForm | null;
  /** The values that were typed. */
  draft: ComplianceValues | null;
  /** The fields that the reader touched. */
  touched: Set<string>;
  /** The file that was chosen - it lives in the state and not in the DOM. */
  file: File | null;
  /** The signed link of an open - the address of the file of a document. */
  link: { documentId: string; url: string } | null;
  /**
   * Whether the form is the form of the open of NOW.
   *
   * THE TYPING IN A FORM THAT IS OVER
   *   A form that is still on the screen while the paint that takes its place
   *   is on its way belongs to a paint that is over: what is typed in it
   *   belongs to NO form and it may never fill the form that comes.
   */
  isTheFormOfTheOpen: (form: HTMLFormElement) => boolean;
  onAdd: () => void;
  onEdit: (id: string) => void;
  onReplace: (id: string) => void;
  onRetry: (id: string) => void;
  onOpen: (id: string) => void;
  onCancel: () => void;
  onTyped: (
    values: ComplianceValues,
    touched: Set<string>,
    field: string,
    badInput: boolean,
    value: string,
    trusted: boolean,
  ) => void;
  onFile: (file: File | null, values: ComplianceValues, touched: Set<string>) => void;
  onSave: (form: HTMLFormElement, button: HTMLButtonElement) => void;
}

/**
 * The button that sends the retry of an upload.
 *
 * @param scope the scope of the form
 * @returns the button
 */
function retryButton(scope: string): HTMLButtonElement {
  const button = el('button', { type: 'submit', class: 'button button-primary' }, 'Retry upload');

  button.setAttribute('data-form-button', scope);

  return button;
}

/**
 * The field of the file of a form - the ONLY input of the type file of it.
 *
 * THE FILE LIVES IN THE STATE
 *   A paint of the section builds the form again: the file that the reader
 *   chose is kept in the state of the app and its name is shown here, so that
 *   a paint never throws the choice of the reader away.
 *
 * @param context what the section needs
 * @returns the field
 */
function fileField(context: ComplianceContext): HTMLElement {
  const control = el('input', {
    class: 'input',
    type: 'file',
    name: 'file',
    accept: 'application/pdf,image/png',
  });

  const wrapper = field(complianceScopeOf(context.openForm as OpenComplianceForm), 'File', control);

  if (context.file !== null) {
    wrapper.appendChild(el('p', { class: 'hint' }, `Chosen file: ${context.file.name}`));
  }

  return wrapper;
}

/**
 * The values of a form that was not typed in yet.
 *
 * @param open the form that is open
 * @param row  the row of the document of the form - null when there is none
 * @returns the values
 */
function defaultsOf(
  open: OpenComplianceForm,
  row: ComplianceDocumentRow | null,
): ComplianceValues {
  if (open.kind === 'create' || row === null) {
    return {
      document_type: '',
      expiry_date: '',
      vehicle_id: '',
      driver_id: '',
      original_filename: '',
    };
  }

  return {
    document_type: row.document_type ?? '',
    expiry_date: row.expiry_date ?? '',
    vehicle_id: row.vehicle_id ?? '',
    driver_id: row.driver_id ?? '',
    original_filename: row.original_filename ?? '',
  };
}

/**
 * Builds the form of a document.
 *
 * @param context what the section needs
 * @returns the form
 */
function complianceForm(context: ComplianceContext): HTMLFormElement {
  const open = context.openForm as OpenComplianceForm;
  const scope = complianceScopeOf(open);
  const row =
    open.documentId === null
      ? null
      : context.documents.find((document) => document.id === open.documentId) ?? null;
  const touched = context.touched;
  // THE BROWSER MAY NOT REFUSE THE FORM - the control of the day of the
  // expiry is a native date control and the browser blocks the sending of a
  // form that carries a day that is not a day: the submit never leaves the
  // browser and the reader sees the bubble of the browser instead of the words
  // of the interface.  The interface refuses the day ITSELF - it reads the
  // flag of the browser - and it refuses it with the words of the interface.
  const form = el('form', { class: 'form', 'data-form': scope, novalidate: true });
  const grid = el('div', { class: 'form-grid' });

  if (open.kind === 'retry') {
    grid.appendChild(fileField(context));
  } else {
    const values = context.draft ?? defaultsOf(open, row);

    grid.appendChild(textField(scope, 'Document type', 'document_type', values.document_type));

    // THE ASSOCIATION - the metadata of a document is edited without it: the
    // association belongs to the row and only a replacement makes a new row.
    if (open.kind !== 'edit') {
      grid.appendChild(
        selectField(
          scope,
          'Association',
          'association',
          associationOptions(context.trucks, context.drivers),
          associationValueOf(values),
        ),
      );
    }

    // THE DAY OF THE EXPIRY IS A DAY OF THE CALENDAR - the control is a
    // native date control, so the browser itself refuses a day that is not a
    // day and the reader may never type half of a day.
    grid.appendChild(
      textField(scope, 'Expiry date', 'expiry_date', values.expiry_date, undefined, 'date'),
    );
    grid.appendChild(
      textField(scope, 'Original filename', 'original_filename', values.original_filename),
    );

    if (open.kind !== 'edit') grid.appendChild(fileField(context));
  }

  if (context.formMessage !== null && context.formMessage.scope === scope) {
    grid.appendChild(alertBox(context.formMessage.text));
  }

  const save = open.kind === 'retry' ? retryButton(scope) : saveButton(scope);
  const cancel = cancelButton(scope);

  cancel.addEventListener('click', () => context.onCancel());

  form.appendChild(grid);
  form.appendChild(el('div', { class: 'actions' }, save, cancel));

  form.addEventListener('input', (event) => {
    const target = event.target;

    if (!(target instanceof HTMLInputElement)) return;
    if (target.type === 'file') return;

    // THE TYPING IN A FORM THAT IS OVER - it belongs to NO form: the draft and
    // the touched set of the form that comes are not touched by it.
    if (!context.isTheFormOfTheOpen(form)) return;

    touched.add(target.name);

    // THE FLAG OF THE BROWSER - the control of the day says itself: a native
    // date control whose value was typed in half has an EMPTY value and a
    // RAISED flag of badInput.  The form says WHICH field it was, what the
    // flag of the browser was, what the value of the control is and whether
    // the event carries the evidence of a deliberate clear - the form NEVER
    // guesses.
    context.onTyped(
      complianceValuesOf(form),
      touched,
      target.name,
      target.validity.badInput,
      target.value,
      carriesTheEvidenceOfAClear(event),
    );
  });

  form.addEventListener('change', (event) => {
    const target = event.target;

    // THE CHOICE IN A FORM THAT IS OVER - the file of a form that is over
    // belongs to NO form: it may never be the file of the form that comes.
    if (!context.isTheFormOfTheOpen(form)) return;

    if (target instanceof HTMLInputElement && target.type === 'file') {
      const file = target.files?.[0] ?? null;

      // THE NAME OF THE FILE IS THE FILENAME OF THE ROW - the reader may
      // still change it before he saves.
      if (file !== null) {
        const name = form.elements.namedItem('original_filename');

        if (name instanceof HTMLInputElement) name.value = file.name;
      }

      context.onFile(file, complianceValuesOf(form), touched);

      return;
    }

    if (target instanceof HTMLSelectElement) {
      touched.add(target.name);
      context.onTyped(
        complianceValuesOf(form),
        touched,
        target.name,
        false,
        target.value,
        carriesTheEvidenceOfAClear(event),
      );

      return;
    }

    // THE CHANGE OF A DAY - the browser says the day again when it commits it:
    // the control of the day is a native date control and the flag of the
    // browser comes with the change.  The evidence of a deliberate clear is a
    // TRUSTED event - the event of the reader that the browser itself made: a
    // day that the reader cleared on purpose is committed EMPTY.  The type of
    // the event does not matter and an event of a script is NEVER the evidence
    // of a clear.
    if (target instanceof HTMLInputElement) {
      touched.add(target.name);
      context.onTyped(
        complianceValuesOf(form),
        touched,
        target.name,
        target.validity.badInput,
        target.value,
        carriesTheEvidenceOfAClear(event),
      );
    }
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    context.onSave(form, save);
  });

  return form;
}

/**
 * The read-only details of a row - the id, the bucket, the path of the object
 * and the stamps of the server.
 *
 * @param row the row of the document
 * @returns the cell
 */
function detailsCell(row: ComplianceDocumentRow): HTMLElement {
  return el(
    'td',
    { class: 'cell-details', 'data-label': 'Details' },
    el(
      'dl',
      { class: 'facts' },
      el('dt', {}, 'Id'),
      el('dd', {}, dashOr(row.id)),
      el('dt', {}, 'Bucket'),
      el('dd', {}, dashOr(row.bucket_id)),
      el('dt', {}, 'Object'),
      el('dd', {}, dashOr(row.object_name)),
      el('dt', {}, 'Uploaded by'),
      el('dd', {}, dashOr(row.uploaded_by)),
      el('dt', {}, 'Uploaded at'),
      el('dd', {}, dashOr(row.uploaded_at)),
      el('dt', {}, 'Created by'),
      el('dd', {}, dashOr(row.created_by)),
      el('dt', {}, 'Created at'),
      el('dd', {}, dashOr(row.created_at)),
    ),
  );
}

/**
 * The words of the association of a row.
 *
 * @param row     the row of the document
 * @param trucks  the trucks of the transporter
 * @param drivers the drivers of the transporter
 * @returns the words of the association
 */
function associationLabelOf(
  row: ComplianceDocumentRow,
  trucks: ReadonlyArray<AssociationTruck>,
  drivers: ReadonlyArray<AssociationDriver>,
): string {
  if (typeof row.vehicle_id === 'string' && row.vehicle_id !== '') {
    const truck = trucks.find((candidate) => candidate.id === row.vehicle_id);

    return dashOr(truck?.registration ?? null);
  }

  if (typeof row.driver_id === 'string' && row.driver_id !== '') {
    const driver = drivers.find((candidate) => candidate.id === row.driver_id);

    return dashOr(driver?.full_name ?? null);
  }

  return 'Transporter';
}

/**
 * Builds a row of the documents.
 *
 * @param context  what the section needs
 * @param row      the row of the document
 * @param mayWrite whether the reader may write the documents
 * @returns the row
 */
function documentRow(
  context: ComplianceContext,
  row: ComplianceDocumentRow,
  mayWrite: boolean,
): HTMLElement {
  const state = context.stateOf(row);
  const actions = el('td', { class: 'cell-actions', 'data-label': 'Actions' });

  if (state === 'available') {
    const open = el('button', { type: 'button', class: 'button button-small' }, 'Open');

    open.addEventListener('click', () => context.onOpen(row.id));

    actions.appendChild(open);

    if (context.link !== null && context.link.documentId === row.id) {
      actions.appendChild(
        el(
          'a',
          {
            class: 'button button-small',
            href: context.link.url,
            target: '_blank',
            rel: 'noopener noreferrer',
            // THE MARKER OF THE LINK OF AN OPEN - the anchor is found by it
            // when the link leaves the screen with its state.
            [COMPLIANCE_LINK_MARK]: 'true',
          },
          'Open the file',
        ),
      );
    }
  }

  if (state === 'needed' && mayWrite) {
    const retry = el('button', { type: 'button', class: 'button button-small' }, 'Retry upload');

    retry.addEventListener('click', () => context.onRetry(row.id));

    actions.appendChild(retry);
  }

  if (mayWrite) {
    const edit = el('button', { type: 'button', class: 'button button-small' }, 'Edit metadata');
    const replace = el(
      'button',
      { type: 'button', class: 'button button-small' },
      'Replace document',
    );

    edit.addEventListener('click', () => context.onEdit(row.id));
    replace.addEventListener('click', () => context.onReplace(row.id));

    actions.appendChild(edit);
    actions.appendChild(replace);
  }

  return el(
    'tr',
    { 'data-id': row.id },
    el(
      'td',
      { 'data-label': 'Association' },
      associationLabelOf(row, context.trucks, context.drivers),
    ),
    el('td', { 'data-label': 'Document type' }, dashOr(row.document_type)),
    el('td', { 'data-label': 'Expiry' }, dashOr(row.expiry_date)),
    el('td', { 'data-label': 'Filename' }, dashOr(row.original_filename)),
    el('td', { 'data-label': 'File' }, FILE_STATE_WORDS[state]),
    detailsCell(row),
    actions,
  );
}

/**
 * Builds the table of the documents - the rows in the order of the read.
 *
 * @param context  what the section needs
 * @param mayWrite whether the reader may write the documents
 * @returns the table
 */
function documentsTable(context: ComplianceContext, mayWrite: boolean): HTMLElement {
  const rows = context.documents.map((row) => documentRow(context, row, mayWrite));

  return el(
    'div',
    { class: 'table-wrap' },
    el(
      'table',
      { class: 'table' },
      el('caption', { class: 'visually-hidden' }, 'The compliance documents of the transporter'),
      el(
        'thead',
        {},
        el(
          'tr',
          {},
          el('th', { scope: 'col' }, 'Association'),
          el('th', { scope: 'col' }, 'Document type'),
          el('th', { scope: 'col' }, 'Expiry'),
          el('th', { scope: 'col' }, 'Filename'),
          el('th', { scope: 'col' }, 'File'),
          el('th', { scope: 'col' }, 'Details'),
          el('th', { scope: 'col' }, 'Actions'),
        ),
      ),
      el('tbody', {}, ...rows),
    ),
  );
}

/**
 * Builds the section of the compliance documents of a transporter.
 *
 * @param context what the section needs
 * @returns the section
 */
export function renderComplianceSection(context: ComplianceContext): HTMLElement {
  const mayWrite = canWriteComplianceDocuments(context.role);
  const actions = el('div', { class: 'actions' });

  if (mayWrite) {
    const add = el('button', { type: 'button', class: 'button button-primary' }, 'Add document');

    add.addEventListener('click', () => context.onAdd());

    actions.appendChild(add);
  }

  const children: HTMLElement[] = [el('h2', {}, 'Compliance documents'), actions];

  if (context.sectionMessage !== null) children.push(alertBox(context.sectionMessage));

  if (context.openForm !== null) children.push(complianceForm(context));

  children.push(documentsTable(context, mayWrite));

  return el('section', { class: 'section' }, ...children);
}
