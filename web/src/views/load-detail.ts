// ---------------------------------------------------------------------------
// src/views/load-detail.ts - one load with its legs and their timelines.
//
// The load carries its own buttons of the closing and every leg carries its
// own.  The buttons are shown to operations and management only, and only
// while the record is open.
//
// THE REFUSAL OF THE DATABASE
//   The refusal of the closing is shown UNCHANGED in a box next to the record
//   that it belongs to.  The refusal of an action of UI-2A is shown
//   UNCHANGED in a box with the role "alert" next to the action that was
//   refused - and there is ONE box of that kind on the screen: the last
//   refusal of the last action.
//
// THE EDIT BUTTON
//   The button that says "Edit" opens the form of the fields of BE-1 of the
//   load - with the field of the VALUE of the load, because a value may be
//   given later - AND the form of the addresses and the driver of every leg
//   that may be edited.  Every milestone carries its own button that says
//   "Edit" and it opens the form of that milestone.
//
// A REFUSAL KEEPS THE FORM
//   A form that is refused is built again with the values that were typed -
//   the work of the reader is never thrown away (Dennis S9).
//
// THE TIMELINE
//   The milestones of a leg are ordered for the reader by the moment of the
//   milestone, then by the moment of its creation and then by its id.
// ---------------------------------------------------------------------------

import { el, text } from '../dom';
import { formatMoney, formatZar } from '../format';
import {
  canActivateLoad,
  canAddLeg,
  canCreateOverride,
  canEditClosedLeg,
  canEditClosedLoad,
  canEditLeg,
  canEditLoadFields,
  canEditLoadValue,
  canLockFinancials,
  canReadOverrideHistory,
  canSeeFinancials,
  canWriteFinancials,
  canWriteMilestone,
} from '../roles';
import type {
  DriverRow,
  FinancialRow,
  LegRow,
  LoadRow,
  MilestoneRow,
  OverrideRow,
  TransporterRow,
  VehicleRow,
} from '../api';
import { FINANCIAL_CURRENCIES, MILESTONE_TYPES, localInputValue, orderMilestones } from '../api';
import { alertBox, closeButton, isOpen, type LoadsContext } from './loads';
import { renderNav } from './nav';
import {
  cancelButton,
  saveButton,
  selectField,
  textAreaField,
  textField,
  valueOf,
  type Option,
} from './fields';

/** The message of a refusal and the place where it belongs. */
export interface ActionMessage {
  /** Where the box of the refusal stands - the scope of the action. */
  scope: string;
  /** The words of the refusal - the message of the server, unchanged. */
  text: string;
}

/** The values of the fields of BE-1 of a load. */
export interface LoadFieldsValues {
  customerReference: string;
  customerRequestDetails: string;
  commercialRequirements: string;
  depot: string;
  controller: string;
  loadconSentToTransporterAt: string;
  loadconSentToCustomerAt: string;
  /**
   * The value of the load - the STRING that was typed.
   *
   * The value of a DRAFT load may be given LATER, so the form of the edit of
   * a draft carries it - and the form of the edit of a load that is NOT a
   * draft carries NO field of the value at all: the value of such a load may
   * not change.  The field is not there, and the value is not in this
   * object either: there is nothing to parse and nothing to send.
   */
  loadValue?: string;
}

/** The values of the form of a leg. */
export interface LegValues {
  transporterId: string | null;
  vehicleId: string | null;
  deliveryDate: string | null;
  loadingAddress: string | null;
  offloadingAddress: string | null;
  driverId: string | null;
}

/**
 * The values of the form of a grant.
 *
 * THE THREE FIELDS OF THE GRANT
 *   The truck, the value and the day are named by the reader: they are the
 *   state that the grant says that the load has.  The value is the STRING
 *   that was typed and it is never a number of JavaScript.
 */
export interface OverrideValues {
  /** The leg that the grant is for - management chooses it. */
  legId: string;
  /** The why of the grant - the words of the reader. */
  reason: string;
  /** The truck that the grant names. */
  grantedVehicleId: string;
  /** The value that the grant names - the STRING that was typed. */
  grantedValueZar: string;
  /** The day that the grant names. */
  grantedDeliveryDate: string;
}

/**
 * The values of the form of the edit of a CLOSED load.
 *
 * THE REASON IS FRESH
 *   The reason is a field of the form like every other field, and it starts
 *   empty: the server stores the reason of the last edit as NULL.
 */
export interface LockedLoadValues {
  customerReference: string;
  customerRequestDetails: string;
  commercialRequirements: string;
  depot: string;
  controller: string;
  loadconSentToTransporterAt: string;
  loadconSentToCustomerAt: string;
  /** The value of the load - the STRING that was typed. */
  loadValue: string;
  /** The why of the edit - the words of the reader. */
  editReason: string;
}

/** The values of the form of the edit of a CLOSED leg. */
export interface LockedLegValues {
  loadingAddress: string;
  offloadingAddress: string;
  driverId: string;
  vehicleId: string;
  deliveryDate: string;
  /** The why of the edit - the words of the reader. */
  editReason: string;
}

/** The values of the form of a milestone. */
export interface MilestoneValues {
  milestoneType: string;
  occurredAt: string;
  comment: string | null;
}

/**
 * The names of the fields of the money of a leg - the names that the form
 * sends and the names that the fields of the form carry.
 */
export const FINANCIAL_FIELDS = [
  'customer_rate_share',
  'customer_currency',
  'transporter_cost',
  'cost_currency',
  'usd_zar_rate',
  'rate_date',
  'rate_source',
] as const;

/**
 * The values of the form of the money of a leg - by the name of the field.
 *
 * The values are the TEXT that was typed: the money of a leg is never a number
 * of JavaScript and the browser never rounds it.
 */
export type FinancialFormValues = Record<string, string>;

/** The values of the form of the money of a leg - by the name of the field. */
export interface FinancialValues {
  customerRateShare: string;
  customerCurrency: string;
  transporterCost: string;
  costCurrency: string;
  usdZarRate: string;
  rateDate: string;
  rateSource: string;
}

/** The pick-lists of a transporter - the trucks and the drivers. */
export interface PickLists {
  vehicles: VehicleRow[];
  drivers: DriverRow[];
  error: string | null;
}

/** What the detail needs. */
export interface LoadDetailContext {
  load: LoadRow;
  legs: LegRow[];
  /** The milestones of every leg - by the id of the leg. */
  milestones: Map<string, MilestoneRow[]>;
  /**
   * The money of every leg - by the id of the leg.  A leg that has no money yet
   * is a null in the map and NOT an empty row.
   */
  financials: Map<string, FinancialRow | null>;
  /** The drivers of the transporters of the legs - by the id of the driver. */
  drivers: Map<string, DriverRow>;
  /**
   * THE HISTORY OF THE GRANTS - by the id of the leg.
   *
   * A leg that has no grant is a null in the map and NOT an empty list - and a
   * leg that has no grant shows NOTHING at all: the word of an override may
   * not be on the screen of a leg without a grant.
   */
  overrides: Map<string, OverrideRow[]>;
  /**
   * THE TRUCKS OF THE TRANSPORTERS OF THE LEGS - by the id of the transporter.
   *
   * The trucks of the form of a grant and of the edit of a closed leg are the
   * trucks of the transporter of the leg - they are read when the form is
   * opened.
   */
  vehicles: Map<string, VehicleRow[]>;
  /** The transporters of the pick-list. */
  transporters: TransporterRow[];
  /** The registration of the truck of a leg - when it could be read. */
  registrations: Map<string, string>;
  /** The role of the caller - it chooses the buttons. */
  role: string | null;
  mayClose: boolean;
  /** Whether the edit of the fields of BE-1 and of the legs is open. */
  editing: boolean;
  /**
   * The values that were typed in the form of the edit - they are the
   * defaults of the form after a refusal, because a refusal may never throw
   * the work of the reader away (Dennis S9).
   *
   * The draft BELONGS TO ONE LOAD: it is the draft of the load that is on the
   * screen and of nobody else.  The screen gives this form only the draft of
   * its own load.
   */
  editDraft: LoadFieldsValues | null;
  /** Whether the form of a new leg is open. */
  addingLeg: boolean;
  /** The leg whose form of a milestone is open. */
  addingMilestoneFor: string | null;
  /** The milestone whose form of the edit is open. */
  editingMilestone: string | null;
  /** The leg whose form of a NEW row of money is open. */
  addingFinancialFor: string | null;
  /** The leg whose form of the edit of the row of money is open. */
  editingFinancialFor: string | null;
  /**
   * The values that were typed in the form of a new row of money - they are
   * the defaults of the form after a refusal, because a refusal may never
   * throw the work of the reader away (Dennis S9).
   */
  financialAddDraft: FinancialFormValues | null;
  /**
   * The values that were typed in the form of the edit of the money of a leg.
   */
  financialEditDraft: FinancialFormValues | null;
  /**
   * The fields of the form of a new row of money that the reader TYPED in.
   *
   * THE BODY CARRIES WHAT THE READER TOUCHED
   *   A field that the reader did not touch is NOT in the body of the write:
   *   the baseline of the change is the TYPING of the reader and not the value
   *   that the form was painted with.
   */
  financialAddTouched: ReadonlySet<string>;
  /** The fields of the form of the edit of the money that the reader TYPED in. */
  financialEditTouched: ReadonlySet<string>;
  /** Whether the form of a grant is open. */
  granting: boolean;
  /**
   * The values that were typed in the form of a grant - they are the defaults
   * of the form after a refusal, because a refusal may never throw the work
   * of the reader away (Dennis S9).
   */
  overrideDraft: OverrideValues | null;
  /** Whether the form of the edit of a closed load is open. */
  editingClosedLoad: boolean;
  /**
   * The values that were typed in the form of the edit of a closed load - and
   * the fields that the reader TYPED in, because only those go out with the
   * write.
   */
  lockedLoadDraft: { values: LockedLoadValues | null; touched: ReadonlySet<string> } | null;
  /** The fields of the form of the edit of a closed load that the reader TYPED in. */
  lockedLoadTouched: ReadonlySet<string>;
  /** The leg whose form of the edit of a closed leg is open. */
  editingClosedLeg: string | null;
  /** The values that were typed in the form of the edit of a closed leg. */
  lockedLegDraft: { values: LockedLegValues | null; touched: ReadonlySet<string> } | null;
  /** The fields of the form of the edit of a closed leg that the reader TYPED in. */
  lockedLegTouched: ReadonlySet<string>;
  /** The refusal of the last action - and the place where it belongs. */
  message: ActionMessage | null;
  /**
   * THE REFUSAL OF THE EDIT OF A CLOSED ROW THAT IS HELD
   *   The grant of the GIT is opened against the refusal of the GIT, and the
   *   refusal of the edit is HELD while the grant is open: the grant carries it
   *   and it comes back to the edit when the grant is done.
   */
  heldRefusal: ActionMessage | null;
  errors: Map<string, string>;
  onClose: LoadsContext['onClose'];
  onBack: () => void;
  /** The reader walks to another screen. */
  onNavigate: (path: string) => void;
  onEdit: () => void;
  onCancelEdit: () => void;
  /**
   * Called when the reader TYPES in the field of the value of the load.
   *
   * THE VALUE GOES OUT ONLY WHEN THE READER TYPED IT
   *   The value that the form is PAINTED with is never a value that the
   *   reader typed: a paint of the same user reads the load again and builds
   *   the field with the value that the load has NOW.  So the flag of the
   *   value is set by the EVENT of the typing and by nothing else - and the
   *   field of the value of a load that is NOT a draft does not exist at all.
   */
  onValueTyped: () => void;
  onAddLeg: () => void;
  onCancelAddLeg: () => void;
  onActivate: (loadId: string, button: HTMLButtonElement) => void;
  onSaveFields: (values: LoadFieldsValues, button: HTMLButtonElement) => void;
  onSaveLeg: (values: LegValues, button: HTMLButtonElement) => void;
  onSaveLegEdit: (legId: string, values: LegValues, button: HTMLButtonElement) => void;
  onAddMilestone: (legId: string) => void;
  onEditMilestone: (milestoneId: string) => void;
  onCancelMilestone: () => void;
  onCancelMilestoneEdit: () => void;
  onSaveMilestone: (legId: string, values: MilestoneValues, button: HTMLButtonElement) => void;
  onSaveMilestoneEdit: (milestoneId: string, values: MilestoneValues, button: HTMLButtonElement) => void;
  onAddFinancial: (legId: string) => void;
  onCancelFinancialAdd: () => void;
  onEditFinancial: (legId: string) => void;
  onCancelFinancialEdit: () => void;
  onSaveFinancialAdd: (legId: string, values: FinancialValues, button: HTMLButtonElement) => void;
  onSaveFinancialEdit: (
    legId: string,
    values: FinancialValues,
    touched: ReadonlySet<string>,
    button: HTMLButtonElement,
  ) => void;
  onLockFinancial: (legId: string, locked: boolean, button: HTMLButtonElement) => void;
  /**
   * Called when the reader TYPES in a field of the form of the money.
   *
   * THE DRAFT FOLLOWS THE TYPING
   *   The values that were typed are the defaults of the form the next time it
   *   is painted, so that a paint of the same screen may never throw the work
   *   of the reader away - and so that the field that the reader typed in is
   *   the field that goes out with the write.
   *
   * THE DAY OF THE RATE THAT IS PARTIAL
   *   The control of the day is a control of the browser: a text that is not a
   *   day is the "bad input" of the control and its value is ''.  The flag of
   *   the bad input comes with the typing of the day - it is kept with the
   *   draft of the form, because a painted control has no bad input any more.
   */
  onFinancialTyped: (
    kind: 'add' | 'edit',
    legId: string,
    field: string,
    values: FinancialFormValues,
    dayBadInput?: boolean,
  ) => void;
  onPickLists: (transporterId: string) => Promise<PickLists>;
  /** Opens the form of a grant. */
  onGrantOpen: () => void;
  /** Throws the form of a grant away - NOTHING is written. */
  onCancelGrant: () => void;
  /** Saves a grant. */
  onSaveOverride: (values: OverrideValues, button: HTMLButtonElement) => void;
  /**
   * Called when the reader TYPES in the form of a grant - and when the leg
   * that is chosen fills the truck, the value and the day.
   *
   * THE DRAFT FOLLOWS THE TYPING
   *   The values that were typed are the defaults of the form the next time it
   *   is painted, so that a paint of the same screen may never throw the work
   *   of the reader away.
   */
  onOverrideTyped: (values: OverrideValues) => void;
  /** Opens the form of the edit of a closed load. */
  onEditClosedLoad: () => void;
  /** Throws the form of the edit of a closed load away. */
  onCancelClosedLoad: () => void;
  /** Saves the edit of a closed load. */
  onSaveClosedLoad: (
    values: LockedLoadValues,
    touched: ReadonlySet<string>,
    button: HTMLButtonElement,
  ) => void;
  /** Opens the form of the edit of a closed leg. */
  onEditClosedLeg: (legId: string) => void;
  /** Throws the form of the edit of a closed leg away. */
  onCancelClosedLeg: () => void;
  /** Saves the edit of a closed leg. */
  onSaveClosedLeg: (
    legId: string,
    values: LockedLegValues,
    touched: ReadonlySet<string>,
    button: HTMLButtonElement,
  ) => void;
  /**
   * Called when the reader TYPES in a field of the form of the edit of a closed
   * load - the draft follows the typing and the fields that were typed in are
   * the fields that go out with the write.
   *
   * THE MOMENT THAT IS NOT A MOMENT
   *   The control of a moment is a control of the browser: a text that is not a
   *   moment is the "bad input" of the control and its value becomes ''.  The
   *   flag of that bad input comes with the typing of the moment - and it is
   *   kept with the draft of the form, because a painted control has no bad
   *   input any more.
   */
  onLockedLoadTyped: (field: string, values: LockedLoadValues, momentBadInput?: boolean) => void;
  /**
   * Called when the reader TYPES in a field of the form of the edit of a
   * closed leg.
   *
   * THE FLAG OF THE BAD INPUT OF A DAY
   *   The day of a leg is a control of the browser: a text that is not a day is
   *   the "bad input" of the control and its value becomes ''.  The flag of
   *   that bad input comes with the typing of the reader - and it is kept
   *   with the draft of the form, because a painted control has no bad input
   *   any more.
   */
  onLockedLegTyped: (
    legId: string,
    field: string,
    values: LockedLegValues,
    momentBadInput?: boolean,
  ) => void;
}

/** The words of the six types of a milestone. */
const MILESTONE_LABELS: Record<string, string> = {
  loading: 'Loading',
  loaded: 'Loaded',
  in_transit: 'In transit',
  border_post: 'Border post',
  offloading: 'Offloading',
  offloaded: 'Offloaded',
};

/** The words of the loadcon that was not sent. */
export const NOT_SENT = 'Not sent';

/**
 * The options of the six types of a milestone.
 *
 * @returns the options
 */
function milestoneOptions(): Option[] {
  return MILESTONE_TYPES.map((type) => ({ value: type, label: MILESTONE_LABELS[type] }));
}

/**
 * The label of a driver - the name and the licence number when there is one.
 *
 * @param driver the driver
 * @returns the words of the option
 */
function driverLabel(driver: DriverRow): string {
  const name = typeof driver.full_name === 'string' ? driver.full_name : '';
  const licence = typeof driver.licence_number === 'string' ? driver.licence_number : '';

  if (licence === '') return name;

  return `${name} — ${licence}`;
}

/**
 * The options of the drivers of a transporter - "No driver" is always there.
 *
 * @param drivers the drivers
 * @returns the options
 */
function driverOptions(drivers: DriverRow[]): Option[] {
  const options: Option[] = [{ value: '', label: 'No driver' }];

  for (const driver of drivers) options.push({ value: driver.id, label: driverLabel(driver) });

  return options;
}

/**
 * The options of the trucks of a transporter.
 *
 * @param vehicles the trucks
 * @returns the options
 */
function vehicleOptions(vehicles: VehicleRow[]): Option[] {
  const options: Option[] = [{ value: '', label: 'No truck' }];

  for (const vehicle of vehicles) {
    options.push({ value: vehicle.id, label: text(vehicle.registration) });
  }

  return options;
}

/**
 * The box of a refusal - when the refusal belongs to the scope.
 *
 * @param scope   the scope of the action
 * @param message the refusal of the last action
 * @returns the box, or null when the refusal belongs somewhere else
 */
function refusalOf(scope: string, message: ActionMessage | null): HTMLElement | null {
  if (!message || message.scope !== scope) return null;

  return alertBox(message.text);
}

/**
 * Fills a pick-list with options - and chooses the one that is named.
 *
 * THE OPTIONS OF THE BROWSER
 *   A pick-list that is filled again keeps the choice that it had, when that
 *   choice is still one of the options.
 *
 * @param control the control of the pick-list
 * @param options the options of the list
 * @param value   the option that is chosen
 */
function replaceOptions(control: HTMLSelectElement | null, options: Option[], value: string): void {
  if (!control) return;

  const chosen = options.some((option) => option.value === value) ? value : '';

  control.replaceChildren();

  for (const option of options) {
    const node = el('option', { value: option.value }, option.label);

    if (option.value === chosen) node.setAttribute('selected', '');

    control.appendChild(node);
  }
}

/**
 * Builds the form of the fields of BE-1 of a load.
 *
 * THE VALUE OF THE LOAD
 *   The value may be given LATER - so the form of the edit of a DRAFT load
 *   carries the field of the value, with the PLAIN DECIMAL of the load in it
 *   and not the money of South Africa ('R50 000.00'): a text of money is not
 *   a decimal of a database and the reader has to be able to change the
 *   digits.
 *
 *   The form of the edit of a load that is NOT a draft carries NO field of
 *   the value: the value of such a load may not change.  The value itself is
 *   still on the page - read only, as the fact "Value (ZAR)".
 *
 * THE VALUES THAT WERE TYPED
 *   After a refusal the form is built again - and the values that were typed
 *   are the defaults of it, so that the reader does not type all of it a
 *   second time (Dennis S9).
 *
 * THE TYPING OF THE READER
 *   The field of the value tells the app that the reader typed in it - and
 *   the value of the load goes out ONLY when he did.  A value that the form
 *   was PAINTED with is not a value that the reader typed.
 *
 * @param context what the detail needs
 * @returns the form
 */
function loadEditForm(context: LoadDetailContext): HTMLElement {
  const scope = 'load-edit';
  const load = context.load;

  // THE DRAFT OF THE FORM - the values that were typed and were refused.  It
  // belongs to THIS load: the draft of the load A is not the draft of the
  // load B.
  const draft = context.editDraft;

  const form = el('form', { class: 'form', 'data-form': scope });

  // THE VALUE OF THE LOAD - only a DRAFT may be given a value and only a
  // DRAFT may change it.
  const mayEditValue = canEditLoadValue(context.role, load.status);

  const children: HTMLElement[] = [];

  if (mayEditValue) {
    // The value is the PLAIN DECIMAL of the load, and a load that has no
    // value yet may be given one here.
    const valueField = textField(
      scope,
      'Load value (ZAR)',
      'load_value_zar',
      draft?.loadValue ?? loadValueText(load.load_value_zar),
    );

    // THE TYPING OF THE READER - the flag of the value is set when the reader
    // types in the field and by NOTHING else.  The value that the form is
    // painted with is not a value that the reader typed: a paint of the same
    // user reads the load again and builds the field with the value that the
    // load has NOW.
    valueField.querySelector('input')?.addEventListener('input', () => {
      context.onValueTyped();
    });

    children.push(valueField);
  }

  children.push(
    textField(scope, 'Customer reference', 'customer_reference', draft?.customerReference ?? load.customer_reference),
    textAreaField(scope, 'Request details', 'customer_request_details', draft?.customerRequestDetails ?? load.customer_request_details),
    textAreaField(scope, 'Commercial requirements', 'commercial_requirements', draft?.commercialRequirements ?? load.commercial_requirements),
    textField(scope, 'Depot', 'depot', draft?.depot ?? load.depot),
    textField(scope, 'Controller', 'controller', draft?.controller ?? load.controller),
    textField(scope, 'Loadcon sent to the transporter', 'loadcon_sent_to_transporter_at', draft?.loadconSentToTransporterAt ?? localInputValue(load.loadcon_sent_to_transporter_at), undefined, 'datetime-local'),
    textField(scope, 'Loadcon sent to the customer', 'loadcon_sent_to_customer_at', draft?.loadconSentToCustomerAt ?? localInputValue(load.loadcon_sent_to_customer_at), undefined, 'datetime-local'),
  );

  const fields = el('div', { class: 'form-grid' }, ...children);

  // THE HINT OF THE TEXT - once in the form.
  fields.appendChild(el('p', { class: 'hint' }, 'Up to 200 characters'));

  const refusal = refusalOf(scope, context.message);

  if (refusal) fields.appendChild(refusal);

  const save = saveButton(scope);
  const cancel = cancelButton(scope);

  cancel.addEventListener('click', () => context.onCancelEdit());

  form.appendChild(fields);
  form.appendChild(el('div', { class: 'actions' }, save, cancel));

  form.addEventListener('submit', (event) => {
    event.preventDefault();

    const values: LoadFieldsValues = {
      customerReference: valueOf(form, 'customer_reference'),
      customerRequestDetails: valueOf(form, 'customer_request_details'),
      commercialRequirements: valueOf(form, 'commercial_requirements'),
      depot: valueOf(form, 'depot'),
      controller: valueOf(form, 'controller'),
      loadconSentToTransporterAt: valueOf(form, 'loadcon_sent_to_transporter_at'),
      loadconSentToCustomerAt: valueOf(form, 'loadcon_sent_to_customer_at'),
    };

    // THE VALUE OF THE LOAD - the form carries it for a DRAFT only, and the
    // body carries it ONLY when the reader changed it.  A form without the
    // field sends no value at all.
    if (mayEditValue) values.loadValue = valueOf(form, 'load_value_zar');

    context.onSaveFields(values, save);
  });

  return form;
}

/**
 * The text of the value of the load for the field of the edit.
 *
 * The column is read as load_value_zar::text, so the value of the database
 * arrives as the TEXT of its decimal - and it goes into the field as it is,
 * so that the reader may change the digits that the database sent.  A value
 * that arrives as a number is turned into its own text first (the way
 * formatZar does) and it is NEVER read as a number of JavaScript.
 *
 * @param value the value of the load
 * @returns the text of the field - an empty text when there is no value
 */
export function loadValueText(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';

  return String(value);
}

/**
 * Builds the form of a new leg.
 *
 * @param context what the detail needs
 * @returns the form
 */
function legAddForm(context: LoadDetailContext): HTMLElement {
  const scope = 'leg-add';
  const form = el('form', { class: 'form', 'data-form': scope });

  const transporters: Option[] = [{ value: '', label: 'No transporter' }];

  for (const transporter of context.transporters) {
    transporters.push({ value: transporter.id, label: text(transporter.name) });
  }

  const transporterField = selectField(scope, 'Transporter', 'transporter_id', transporters, '');
  const vehicleField = selectField(scope, 'Truck', 'vehicle_id', vehicleOptions([]), '');
  const driverField = selectField(scope, 'Driver', 'driver_id', driverOptions([]), '');

  const transporter = transporterField.querySelector('select');
  const vehicle = vehicleField.querySelector('select');
  const driver = driverField.querySelector('select');

  const fields = el(
    'div',
    { class: 'form-grid' },
    transporterField,
    vehicleField,
    textField(scope, 'Delivery date', 'delivery_date', null, undefined, 'date'),
    textField(scope, 'Loading address', 'loading_address', ''),
    textField(scope, 'Offloading address', 'offloading_address', ''),
    driverField,
  );

  fields.appendChild(el('p', { class: 'hint' }, 'Up to 200 characters'));

  const refusal = refusalOf(scope, context.message);

  if (refusal) fields.appendChild(refusal);

  const save = saveButton(scope);
  const cancel = cancelButton(scope);

  cancel.addEventListener('click', () => context.onCancelAddLeg());

  form.appendChild(fields);
  form.appendChild(el('div', { class: 'actions' }, save, cancel));

  // THE TRANSPORTER CHANGES - the truck and the driver of the transporter that
  // was there before are NOT the truck and the driver of this one.
  if (transporter && vehicle && driver) {
    transporter.addEventListener('change', () => {
      const transporterId = transporter.value;

      // THE TRUCK AND THE DRIVER OF THE TRANSPORTER THAT WAS THERE BEFORE
      // ARE NOT THE TRUCK AND THE DRIVER OF THIS ONE.
      vehicle.replaceChildren();
      driver.replaceChildren();

      if (transporterId === '') return;

      void context.onPickLists(transporterId).then((lists) => {
        if (lists.error !== null) return;

        // THE TRANSPORTER MAY HAVE CHANGED - the answer of the transporter
        // that was left behind is LATE and it never reaches the lists of the
        // form: the lists of the form are the lists of the transporter that
        // is chosen NOW.
        if (transporter.value !== transporterId) return;

        for (const option of vehicleOptions(lists.vehicles)) {
          vehicle.appendChild(el('option', { value: option.value }, option.label));
        }

        for (const option of driverOptions(lists.drivers)) {
          driver.appendChild(el('option', { value: option.value }, option.label));
        }
      });
    });
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();

    context.onSaveLeg(
      {
        transporterId: valueOf(form, 'transporter_id'),
        vehicleId: valueOf(form, 'vehicle_id'),
        deliveryDate: valueOf(form, 'delivery_date'),
        loadingAddress: valueOf(form, 'loading_address'),
        offloadingAddress: valueOf(form, 'offloading_address'),
        driverId: valueOf(form, 'driver_id'),
      },
      save,
    );
  });

  return form;
}

/**
 * Builds the form of the addresses and the driver of an existing leg.
 *
 * @param context what the detail needs
 * @param leg     the leg
 * @returns the form
 */
function legEditForm(context: LoadDetailContext, leg: LegRow): HTMLElement {
  const scope = `leg-edit:${leg.id}`;
  const form = el('form', { class: 'form', 'data-form': 'leg-edit' });

  // THE DRIVERS OF THE TRANSPORTER OF THE LEG - the map of the drivers is
  // keyed by the id of the DRIVER (paintLoad), so the transporter is not
  // looked up in it: the drivers that belong to the transporter of the leg
  // are the ones that carry it.
  const drivers: DriverRow[] = [];

  if (leg.transporter_id) {
    for (const driver of context.drivers.values()) {
      if (driver.transporter_id === leg.transporter_id) drivers.push(driver);
    }
  }

  const driverOptionsOfLeg = driverOptions(drivers);

  // THE DRIVER OF THE LEG IS ALWAYS IN THE LIST - a driver that may not be
  // read is never lost by the save of the form.
  if (leg.driver_id && !driverOptionsOfLeg.some((option) => option.value === leg.driver_id)) {
    driverOptionsOfLeg.push({ value: leg.driver_id, label: text(leg.driver_id) });
  }

  const fields = el(
    'div',
    { class: 'form-grid' },
    textField(scope, 'Loading address', 'loading_address', leg.loading_address),
    textField(scope, 'Offloading address', 'offloading_address', leg.offloading_address),
    selectField(scope, 'Driver', 'driver_id', driverOptionsOfLeg, leg.driver_id ?? ''),
  );

  fields.appendChild(el('p', { class: 'hint' }, 'Up to 200 characters'));

  const refusal = refusalOf(scope, context.message);

  if (refusal) fields.appendChild(refusal);

  const save = saveButton(scope);
  const cancel = cancelButton(scope);

  cancel.addEventListener('click', () => context.onCancelEdit());

  form.appendChild(fields);
  form.appendChild(el('div', { class: 'actions' }, save, cancel));

  form.addEventListener('submit', (event) => {
    event.preventDefault();

    context.onSaveLegEdit(
      leg.id,
      {
        transporterId: leg.transporter_id ?? null,
        vehicleId: leg.vehicle_id ?? null,
        deliveryDate: leg.delivery_date ?? null,
        loadingAddress: valueOf(form, 'loading_address'),
        offloadingAddress: valueOf(form, 'offloading_address'),
        driverId: valueOf(form, 'driver_id'),
      },
      save,
    );
  });

  return form;
}

// ---------------------------------------------------------------------------
// THE GRANTS AND THE CLOSED ROWS - UI-3
// ---------------------------------------------------------------------------

/** The fields of the business of the form of the edit of a closed load. */
export const LOCKED_LOAD_FIELDS = [
  'customer_reference',
  'customer_request_details',
  'commercial_requirements',
  'depot',
  'controller',
  'loadcon_sent_to_transporter_at',
  'loadcon_sent_to_customer_at',
  'load_value_zar',
];

/**
 * The moments of the form of the edit of a closed load - the controls of the
 * browser that hold a day AND a time.
 *
 * A text that is not a moment is the "bad input" of the control and its value
 * becomes '' - and the flag of that bad input comes with the typing of the
 * reader, because a painted control has no bad input any more.
 */
export const LOCKED_LOAD_MOMENTS = ['loadcon_sent_to_transporter_at', 'loadcon_sent_to_customer_at'];

/** The fields of the form of a grant. */
export const OVERRIDE_FIELDS = [
  'leg_id',
  'granted_vehicle_id',
  'granted_value_zar',
  'granted_delivery_date',
  'reason',
];

/** The fields of the business of the form of the edit of a closed leg. */
export const LOCKED_LEG_FIELDS = [
  'loading_address',
  'offloading_address',
  'driver_id',
  'vehicle_id',
  'delivery_date',
];

/**
 * The fields of the edit of a closed leg that are a DAY of the browser.
 *
 * THE DAY OF THE LEG IS A DAY AND NOT A MOMENT
 *   The control of the day of a leg is a control of the browser: a text that is
 *   not a day is the "bad input" of the control and its value becomes ''.  The
 *   flag comes with the typing of the reader and it is kept in the draft,
 *   because a painted control has no bad input any more.
 */
export const LOCKED_LEG_MOMENTS = ['delivery_date'];

/**
 * Whether a refusal is the refusal of the GIT.
 *
 * THE WORDS OF THE SERVER
 *   The refusals of the GIT begin with "GIT: " - they are the refusals of
 *   the invariant of the cover.  A refusal that is not a refusal of the GIT
 *   opens no way to a grant.
 *
 * @param message the refusal of the server
 * @returns true when the refusal is a refusal of the GIT
 */
function isGitRefusal(message: string | null | undefined): boolean {
  if (typeof message !== 'string') return false;

  return message.trim().toUpperCase().startsWith('GIT:');
}

/**
 * The refusal of the GIT that the reader may grant against - the refusal of
 * the load, the refusal of one of its legs or the refusal of the edit of a
 * closed row.
 *
 * A GIT-REFUSED EDIT OPENS THE SAME WAY
 *   The edit of a closed row that the GIT refuses may be granted against as
 *   well - and the edit keeps its fields and its reason while the grant is
 *   made.
 *
 * @param context what the detail needs
 * @returns the refusal, or null when there is none
 */
function gitRefusalOf(context: LoadDetailContext): string | null {
  const ofTheLoad = context.errors.get(context.load.id);

  if (isGitRefusal(ofTheLoad)) return ofTheLoad ?? null;

  for (const leg of context.legs) {
    const ofTheLeg = context.errors.get(leg.id);

    if (isGitRefusal(ofTheLeg)) return ofTheLeg ?? null;
  }

  // THE REFUSAL OF THE EDIT OF A CLOSED ROW - the edit of a closed load and
  // the edit of a closed leg.
  if (context.message && isGitRefusal(context.message.text)) return context.message.text;

  // THE REFUSAL THAT IS HELD - the edit of a closed row was refused by the GIT
  // and the grant that is opened against it carries the refusal while it is
  // open.
  if (context.heldRefusal && isGitRefusal(context.heldRefusal.text)) {
    return context.heldRefusal.text;
  }

  return null;
}

/**
 * The values of the form of the edit of a closed load.
 *
 * @param form the form
 * @returns the values
 */
function lockedLoadValuesOf(form: HTMLFormElement): LockedLoadValues {
  return {
    customerReference: valueOf(form, 'customer_reference'),
    customerRequestDetails: valueOf(form, 'customer_request_details'),
    commercialRequirements: valueOf(form, 'commercial_requirements'),
    depot: valueOf(form, 'depot'),
    controller: valueOf(form, 'controller'),
    loadconSentToTransporterAt: valueOf(form, 'loadcon_sent_to_transporter_at'),
    loadconSentToCustomerAt: valueOf(form, 'loadcon_sent_to_customer_at'),
    loadValue: valueOf(form, 'load_value_zar'),
    editReason: valueOf(form, 'edit_reason'),
  };
}

/**
 * The values of the form of the edit of a closed leg.
 *
 * @param form the form
 * @returns the values
 */
function lockedLegValuesOf(form: HTMLFormElement): LockedLegValues {
  return {
    loadingAddress: valueOf(form, 'loading_address'),
    offloadingAddress: valueOf(form, 'offloading_address'),
    driverId: valueOf(form, 'driver_id'),
    vehicleId: valueOf(form, 'vehicle_id'),
    deliveryDate: valueOf(form, 'delivery_date'),
    editReason: valueOf(form, 'edit_reason'),
  };
}

/**
 * Builds the history of the grants of a leg.
 *
 * THE HISTORY IS READ ONLY
 *   The grants are facts: the reason, the truck, the value and the day that
 *   were granted, the snapshot of the policy that the server took, the maker,
 *   the moment and the fields of the voiding.  The screen shows them and it
 *   NEVER computes a badge of its own: the server is the judge of a grant.
 *
 * A LEG WITHOUT A GRANT SHOWS NOTHING
 *   The block is built only when the leg HAS a grant - the word of an
 *   override may not be on the screen of a leg without a grant.
 *
 * @param context what the detail needs
 * @param leg     the leg
 * @returns the block, or null when the leg has no grant
 */
function overrideHistory(context: LoadDetailContext, leg: LegRow): HTMLElement | null {
  const grants = context.overrides.get(leg.id) ?? [];

  if (grants.length === 0) return null;

  const rows = grants.map((grant) => {
    const registration = grant.granted_vehicle_id
      ? context.registrations.get(grant.granted_vehicle_id)
      : undefined;

    return el(
      'tr',
      // The id of the record in the markup - two grants with the same words
      // have the same text, and only the id tells them apart.
      { 'data-override-id': grant.id },
      el('td', { 'data-label': 'Reason' }, text(grant.reason)),
      el('td', { 'data-label': 'Truck' }, text(registration ?? grant.granted_vehicle_id)),
      el('td', { 'data-label': 'Value (ZAR)' }, formatZar(grant.granted_value_zar)),
      el('td', { 'data-label': 'Delivery date' }, text(grant.granted_delivery_date)),
      el('td', { 'data-label': 'Policy' }, text(grant.granted_policy_number)),
      el('td', { 'data-label': 'Cover (ZAR)' }, formatZar(grant.granted_cover_limit_zar)),
      el('td', { 'data-label': 'Policy expiry' }, text(grant.granted_policy_expiry)),
      el('td', { 'data-label': 'Created at' }, text(grant.created_at)),
      el('td', { 'data-label': 'Created by' }, text(grant.created_by)),
      el('td', { 'data-label': 'Voided at' }, text(grant.voided_at)),
      el('td', { 'data-label': 'Voided reason' }, text(grant.voided_reason)),
    );
  });

  const table = el(
    'table',
    { class: 'table' },
    el('caption', { class: 'visually-hidden' }, 'The GIT overrides of the leg'),
    el(
      'thead',
      {},
      el(
        'tr',
        {},
        el('th', { scope: 'col' }, 'Reason'),
        el('th', { scope: 'col' }, 'Truck'),
        el('th', { scope: 'col' }, 'Value (ZAR)'),
        el('th', { scope: 'col' }, 'Delivery date'),
        el('th', { scope: 'col' }, 'Policy'),
        el('th', { scope: 'col' }, 'Cover (ZAR)'),
        el('th', { scope: 'col' }, 'Policy expiry'),
        el('th', { scope: 'col' }, 'Created at'),
        el('th', { scope: 'col' }, 'Created by'),
        el('th', { scope: 'col' }, 'Voided at'),
        el('th', { scope: 'col' }, 'Voided reason'),
      ),
    ),
    el('tbody', {}, ...rows),
  );

  return el('div', { class: 'override-block' }, el('h4', {}, 'The GIT overrides of the leg'), table);
}

/**
 * Builds the form of a grant of the GIT.
 *
 * THE LEG IS CHOSEN BY MANAGEMENT
 *   A refusal of the GIT does not name a leg: an ML has more than one leg and
 *   the grant of one leg never carries the other.  The form carries the legs
 *   of the load and management chooses the leg that the grant is for.
 *
 * THE THREE FIELDS OF THE GRANT
 *   The truck, the value and the day are filled with the state of the leg that
 *   is chosen: the truck of the leg, the value of the load and the day of the
 *   leg.  Management may change them to the state that is meant.
 *
 * THE MONEY IS TEXT
 *   The value of the grant is the PLAIN DECIMAL of the load and it goes as the
 *   STRING that was typed - never as the money of South Africa and never as a
 *   number of JavaScript.
 *
 * @param context what the detail needs
 * @returns the form
 */
function overrideForm(context: LoadDetailContext): HTMLElement {
  const scope = 'git-override';
  const form = el('form', { class: 'form', 'data-form': 'git-override' });

  const draft = context.overrideDraft;

  // THE LEG OF THE GRANT - management chooses it, and a load that has ONE leg
  // may have it already.  A load that has MORE than one leg is never guessed:
  // the grant of one leg never carries the other.
  const legOptions: Option[] = [{ value: '', label: 'Choose the leg' }];

  for (const leg of context.legs) {
    legOptions.push({ value: leg.id, label: `Leg ${text(leg.seq)}` });
  }

  const legOfTheDraft = draft?.legId ?? '';
  const legOfTheForm = legOfTheDraft !== '' ? legOfTheDraft : context.legs.length === 1 ? context.legs[0].id : '';

  const chosenLeg = context.legs.find((leg) => leg.id === legOfTheForm) ?? null;

  // THE TRUCKS OF THE TRANSPORTER OF THE LEG - they were read when the form
  // was opened.
  const vehicles = chosenLeg?.transporter_id
    ? context.vehicles.get(chosenLeg.transporter_id) ?? []
    : [];

  const legField = selectField(scope, 'Leg', 'leg_id', legOptions, legOfTheForm);
  const vehicleField = selectField(
    scope,
    'Truck',
    'granted_vehicle_id',
    vehicleOptions(vehicles),
    draft?.grantedVehicleId ?? chosenLeg?.vehicle_id ?? '',
  );
  const valueField = textField(
    scope,
    'Value of the grant (ZAR)',
    'granted_value_zar',
    draft?.grantedValueZar ?? '',
  );
  const dayField = textField(
    scope,
    'Delivery date',
    'granted_delivery_date',
    draft?.grantedDeliveryDate ?? '',
    undefined,
    'date',
  );

  const fields = el(
    'div',
    { class: 'form-grid' },
    legField,
    vehicleField,
    valueField,
    dayField,
    textAreaField(scope, 'Reason of the grant', 'reason', draft?.reason ?? ''),
  );

  fields.appendChild(el('p', { class: 'hint' }, 'Up to 200 characters'));

  // THE REFUSAL THAT BROUGHT THE READER HERE - it is shown beside the button
  // of the save, and the refusal of the last save takes its place.
  const refusal = refusalOf(scope, context.message) ?? gitRefusalBox(context);

  if (refusal) fields.appendChild(refusal);

  const save = saveButton(scope);
  const cancel = cancelButton(scope);

  cancel.addEventListener('click', () => context.onCancelGrant());

  form.appendChild(fields);
  form.appendChild(el('div', { class: 'actions' }, save, cancel));

  const legControl = legField.querySelector('select');
  const vehicleControl = vehicleField.querySelector('select');
  const valueControl = valueField.querySelector('input');
  const dayControl = dayField.querySelector('input');

  /**
   * The values of the form of the grant.
   *
   * @returns the values
   */
  const valuesOf = (): OverrideValues => ({
    legId: valueOf(form, 'leg_id'),
    reason: valueOf(form, 'reason'),
    grantedVehicleId: valueOf(form, 'granted_vehicle_id'),
    grantedValueZar: valueOf(form, 'granted_value_zar'),
    grantedDeliveryDate: valueOf(form, 'granted_delivery_date'),
  });

  /**
   * Fills the form with the state of the leg that is chosen.
   *
   * @param leg the leg - null when there is none
   */
  const fillForLeg = (leg: LegRow | null): void => {
    if (!leg) return;

    const trucks = leg.transporter_id ? context.vehicles.get(leg.transporter_id) ?? [] : [];

    replaceOptions(vehicleControl, vehicleOptions(trucks), leg.vehicle_id ?? '');

    if (valueControl) valueControl.value = loadValueText(context.load.load_value_zar);
    if (dayControl) dayControl.value = leg.delivery_date ?? '';
  };

  // THE LEG CHANGES - the truck, the value and the day follow the leg, and
  // the draft of the grant follows them too.
  if (legControl) {
    legControl.addEventListener('change', () => {
      const chosen = context.legs.find((leg) => leg.id === legControl.value);

      fillForLeg(chosen ?? null);

      context.onOverrideTyped(valuesOf());
    });
  }

  // THE TYPING OF THE READER - the draft of the grant follows the typing, so
  // that a paint of the same screen may never throw the work of the reader
  // away.
  for (const name of OVERRIDE_FIELDS) {
    const control = form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | null;

    if (!control) continue;

    const report = (): void => {
      context.onOverrideTyped(valuesOf());
    };

    control.addEventListener('input', report);
    control.addEventListener('change', report);
  }

  // THE FORM OPENS WITH THE STATE OF THE LEG - but a form that was refused
  // keeps the values that were typed.
  if (!draft) fillForLeg(chosenLeg);

  form.addEventListener('submit', (event) => {
    event.preventDefault();

    context.onSaveOverride(valuesOf(), save);
  });

  return form;
}

/**
 * The box of the refusal of the GIT that brought the reader to the grant.
 *
 * @param context what the detail needs
 * @returns the box, or null when there is no refusal of the GIT
 */
function gitRefusalBox(context: LoadDetailContext): HTMLElement | null {
  const refusal = gitRefusalOf(context);

  if (refusal === null) return null;

  return alertBox(refusal);
}

/**
 * Builds the form of the edit of a CLOSED load.
 *
 * THE FIELDS OF THE EDIT
 *   The seven fields of BE-1, the value of the load and the reason.  The
 *   status, the id, the loadcon, the kind, the maker, the moment and the
 *   snapshot of the GIT belong to the server: they are never in the body.
 *
 * THE REASON IS FRESH
 *   The reason starts empty: the server stores the reason of the last edit as
 *   NULL and a later edit needs a reason of its own.
 *
 * THE TYPING OF THE READER
 *   Only the fields that the reader TYPED in go out with the write: the edit
 *   of another field may never revert what another session saved in the
 *   meantime.
 *
 * @param context what the detail needs
 * @returns the form
 */
function lockedLoadEditForm(context: LoadDetailContext): HTMLElement {
  const scope = 'load-locked-edit';
  const load = context.load;
  const draft = context.lockedLoadDraft;
  const values = draft?.values;

  const form = el('form', { class: 'form', 'data-form': 'load-locked-edit' });

  const fields = el(
    'div',
    { class: 'form-grid' },
    textField(scope, 'Customer reference', 'customer_reference', values?.customerReference ?? load.customer_reference),
    textAreaField(scope, 'Request details', 'customer_request_details', values?.customerRequestDetails ?? load.customer_request_details),
    textAreaField(scope, 'Commercial requirements', 'commercial_requirements', values?.commercialRequirements ?? load.commercial_requirements),
    textField(scope, 'Depot', 'depot', values?.depot ?? load.depot),
    textField(scope, 'Controller', 'controller', values?.controller ?? load.controller),
    textField(scope, 'Loadcon sent to the transporter', 'loadcon_sent_to_transporter_at', values?.loadconSentToTransporterAt ?? localInputValue(load.loadcon_sent_to_transporter_at), undefined, 'datetime-local'),
    textField(scope, 'Loadcon sent to the customer', 'loadcon_sent_to_customer_at', values?.loadconSentToCustomerAt ?? localInputValue(load.loadcon_sent_to_customer_at), undefined, 'datetime-local'),
    textField(scope, 'Load value (ZAR)', 'load_value_zar', values?.loadValue ?? loadValueText(load.load_value_zar)),
    textAreaField(scope, 'Reason of the edit', 'edit_reason', values?.editReason ?? ''),
  );

  fields.appendChild(el('p', { class: 'hint' }, 'Up to 200 characters'));

  // THE REFUSAL OF THE EDIT - and the form of the grant carries it while it
  // is open: there is ONE box of a refusal on the screen.
  const refusal = context.granting ? null : refusalOf(scope, context.message);

  if (refusal) fields.appendChild(refusal);

  const save = saveButton(scope);
  const cancel = cancelButton(scope);

  cancel.addEventListener('click', () => context.onCancelClosedLoad());

  form.appendChild(fields);
  form.appendChild(el('div', { class: 'actions' }, save, cancel));

  // THE TYPING OF THE READER - the draft follows the typing, so that a paint
  // of the same screen may never throw the work of the reader away, and the
  // fields that were typed in are the fields that go out with the write.
  for (const name of [...LOCKED_LOAD_FIELDS, 'edit_reason']) {
    const control = form.elements.namedItem(name) as
      | HTMLInputElement
      | HTMLSelectElement
      | HTMLTextAreaElement
      | null;

    if (!control) continue;

    const report = (): void => {
      context.onLockedLoadTyped(
        name,
        lockedLoadValuesOf(form),
        LOCKED_LOAD_MOMENTS.includes(name) ? dayIsNotADay(control) : false,
      );
    };

    control.addEventListener('input', report);
    control.addEventListener('change', report);
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();

    context.onSaveClosedLoad(lockedLoadValuesOf(form), context.lockedLoadTouched, save);
  });

  return form;
}

/**
 * Builds the form of the edit of a CLOSED leg.
 *
 * THE FIELDS OF THE EDIT
 *   The two addresses, the driver, the truck and the day - and the reason.
 *   The status, the id, the load of the leg, the maker, the moment, the
 *   sequence, the transporter and the snapshot of the GIT belong to the
 *   server: they are never in the body.
 *
 * @param context what the detail needs
 * @param leg     the leg
 * @returns the form
 */
function lockedLegEditForm(context: LoadDetailContext, leg: LegRow): HTMLElement {
  const scope = `leg-locked-edit:${leg.id}`;
  const draft = context.lockedLegDraft;
  const values = draft?.values;

  const form = el('form', { class: 'form', 'data-form': 'leg-locked-edit' });

  // THE DRIVERS OF THE TRANSPORTER OF THE LEG - the map of the drivers is
  // keyed by the id of the DRIVER, so the transporter is not looked up in it.
  const drivers: DriverRow[] = [];

  if (leg.transporter_id) {
    for (const driver of context.drivers.values()) {
      if (driver.transporter_id === leg.transporter_id) drivers.push(driver);
    }
  }

  const driverOptionsOfLeg = driverOptions(drivers);

  if (leg.driver_id && !driverOptionsOfLeg.some((option) => option.value === leg.driver_id)) {
    driverOptionsOfLeg.push({ value: leg.driver_id, label: text(leg.driver_id) });
  }

  // THE TRUCKS OF THE TRANSPORTER OF THE LEG - they were read when the form
  // was opened.
  const vehicles = leg.transporter_id ? context.vehicles.get(leg.transporter_id) ?? [] : [];

  const fields = el(
    'div',
    { class: 'form-grid' },
    textField(scope, 'Loading address', 'loading_address', values?.loadingAddress ?? leg.loading_address),
    textField(scope, 'Offloading address', 'offloading_address', values?.offloadingAddress ?? leg.offloading_address),
    selectField(scope, 'Driver', 'driver_id', driverOptionsOfLeg, values?.driverId ?? leg.driver_id ?? ''),
    selectField(scope, 'Truck', 'vehicle_id', vehicleOptions(vehicles), values?.vehicleId ?? leg.vehicle_id ?? ''),
    textField(scope, 'Delivery date', 'delivery_date', values?.deliveryDate ?? leg.delivery_date, undefined, 'date'),
    textAreaField(scope, 'Reason of the edit', 'edit_reason', values?.editReason ?? ''),
  );

  fields.appendChild(el('p', { class: 'hint' }, 'Up to 200 characters'));

  // THE REFUSAL OF THE EDIT - and the form of the grant carries it while it
  // is open: there is ONE box of a refusal on the screen.
  const refusal = context.granting ? null : refusalOf(scope, context.message);

  if (refusal) fields.appendChild(refusal);

  const save = saveButton(scope);
  const cancel = cancelButton(scope);

  cancel.addEventListener('click', () => context.onCancelClosedLeg());

  form.appendChild(fields);
  form.appendChild(el('div', { class: 'actions' }, save, cancel));

  // THE TYPING OF THE READER - the draft follows the typing, so that a paint
  // of the same screen may never throw the work of the reader away, and the
  // fields that were typed in are the fields that go out with the write.
  for (const name of [...LOCKED_LEG_FIELDS, 'edit_reason']) {
    const control = form.elements.namedItem(name) as
      | HTMLInputElement
      | HTMLSelectElement
      | HTMLTextAreaElement
      | null;

    if (!control) continue;

    const report = (): void => {
      context.onLockedLegTyped(
        leg.id,
        name,
        lockedLegValuesOf(form),
        LOCKED_LEG_MOMENTS.includes(name) ? dayIsNotADay(control) : false,
      );
    };

    control.addEventListener('input', report);
    control.addEventListener('change', report);
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();

    context.onSaveClosedLeg(leg.id, lockedLegValuesOf(form), context.lockedLegTouched, save);
  });

  return form;
}

/**
 * Builds the form of a new milestone of a leg.
 *
 * @param context what the detail needs
 * @param leg     the leg
 * @returns the form
 */
function milestoneAddForm(context: LoadDetailContext, leg: LegRow): HTMLElement {
  const scope = `milestone-add:${leg.id}`;
  const form = el('form', { class: 'form', 'data-form': 'milestone-add' });

  const fields = el(
    'div',
    { class: 'form-grid' },
    selectField(scope, 'Type', 'milestone_type', milestoneOptions(), MILESTONE_TYPES[0]),
    textField(scope, 'Occurred at', 'occurred_at', localNow(), undefined, 'datetime-local'),
    textField(scope, 'Comment', 'comment', ''),
  );

  fields.appendChild(el('p', { class: 'hint' }, 'Up to 200 characters'));

  const refusal = refusalOf(scope, context.message);

  if (refusal) fields.appendChild(refusal);

  const save = saveButton(scope);
  const cancel = cancelButton(scope);

  cancel.addEventListener('click', () => context.onCancelMilestone());

  form.appendChild(fields);
  form.appendChild(el('div', { class: 'actions' }, save, cancel));

  form.addEventListener('submit', (event) => {
    event.preventDefault();

    context.onSaveMilestone(
      leg.id,
      {
        milestoneType: valueOf(form, 'milestone_type'),
        occurredAt: valueOf(form, 'occurred_at'),
        comment: valueOf(form, 'comment'),
      },
      save,
    );
  });

  return form;
}

/**
 * Builds the form of the edit of a milestone.
 *
 * @param context   what the detail needs
 * @param milestone the milestone
 * @returns the form
 */
function milestoneEditForm(context: LoadDetailContext, milestone: MilestoneRow): HTMLElement {
  const scope = `milestone-edit:${milestone.id}`;
  const form = el('form', { class: 'form', 'data-form': 'milestone-edit' });

  const fields = el(
    'div',
    { class: 'form-grid' },
    selectField(scope, 'Type', 'milestone_type', milestoneOptions(), milestone.milestone_type ?? ''),
    textField(scope, 'Occurred at', 'occurred_at', localValue(milestone.occurred_at), undefined, 'datetime-local'),
    textField(scope, 'Comment', 'comment', milestone.comment),
  );

  fields.appendChild(el('p', { class: 'hint' }, 'Up to 200 characters'));

  const refusal = refusalOf(scope, context.message);

  if (refusal) fields.appendChild(refusal);

  const save = saveButton(scope);
  const cancel = cancelButton(scope);

  cancel.addEventListener('click', () => context.onCancelMilestoneEdit());

  form.appendChild(fields);
  form.appendChild(el('div', { class: 'actions' }, save, cancel));

  form.addEventListener('submit', (event) => {
    event.preventDefault();

    context.onSaveMilestoneEdit(
      milestone.id,
      {
        milestoneType: valueOf(form, 'milestone_type'),
        occurredAt: valueOf(form, 'occurred_at'),
        comment: valueOf(form, 'comment'),
      },
      save,
    );
  });

  return form;
}

/**
 * The options of the currencies of the money - ZAR and USD and nothing else.
 *
 * @returns the options
 */
function currencyOptions(): Option[] {
  return FINANCIAL_CURRENCIES().map((currency) => ({ value: currency, label: currency }));
}

/**
 * The values of a form of the money that is added - the money of a leg that
 * has none yet.
 *
 * @returns the values
 */
function emptyFinancialValues(): FinancialFormValues {
  return {
    customer_rate_share: '',
    customer_currency: 'ZAR',
    transporter_cost: '',
    cost_currency: 'ZAR',
    usd_zar_rate: '',
    rate_date: '',
    rate_source: '',
  };
}

/**
 * The values of the form of the edit of the money of a leg - the row as the
 * database stored it.
 *
 * @param row the row of the money
 * @returns the values
 */
function financialValuesOf(row: FinancialRow): FinancialFormValues {
  return {
    customer_rate_share: row.customer_rate_share ?? '',
    customer_currency: row.customer_currency ?? '',
    transporter_cost: row.transporter_cost ?? '',
    cost_currency: row.cost_currency ?? '',
    usd_zar_rate: row.usd_zar_rate ?? '',
    rate_date: row.rate_date ?? '',
    rate_source: row.rate_source ?? '',
  };
}

/**
 * The values of a form of the money - the text of every field of it.
 *
 * @param form the form
 * @returns the values, by the name of the field
 */
function financialValuesOfForm(form: HTMLFormElement): FinancialFormValues {
  const values: FinancialFormValues = {};

  for (const name of FINANCIAL_FIELDS) values[name] = valueOf(form, name);

  return values;
}

/**
 * Whether the control of the day of the rate is NOT a day.
 *
 * THE CONTROL OF THE BROWSER
 *   The control of the day is a control of the BROWSER: a day that the reader
 *   typed and that is not a day is not taken by the control, the value of the
 *   control becomes '' and the control says that it has the "bad input".
 *
 * THE MEASURED WORD OF CHROMIUM
 *   The bad input is the ONLY word of the control that tells a PARTIAL day
 *   from a day that the reader CLEARED ON PURPOSE: a day that is written into
 *   the control (fill()) is never the bad input - the control throws the text
 *   away, its value becomes '' and it says NOTHING - and a control that was
 *   cleared on purpose (fill('')) is the very same empty control with NO bad
 *   input at all.  Only the keyboard - a day that is a day and then one part
 *   of it backspaced away - makes the control carry the bad input.
 *
 *   So the day is refused when the control says that it has the bad input and
 *   ONLY then: an empty day that the reader cleared on purpose is not a day
 *   that is refused, it is a clear that the contract of the money allows - the
 *   rate and the day of a row of ZAR only may be NULL.
 *
 * @param control the control of the day or of the moment
 * @returns true when the control does not carry a day of the calendar
 */
function dayIsNotADay(
  control: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement,
): boolean {
  return control.validity.badInput;
}

/**
 * Builds the form of the money of a leg - the form of a NEW row of money and
 * the form of the edit of the row that is there.
 *
 * THE VALUES THAT WERE TYPED
 *   After a refusal the form is built again - and the values that were typed
 *   are the defaults of it, so that the reader does not type all of it a
 *   second time (Dennis S9).
 *
 * THE TYPING OF THE READER
 *   The flag of every field is set by the EVENT of the typing and by nothing
 *   else: the value that the form is PAINTED with is not a value that the
 *   reader typed.  Only the fields that the reader typed go out with the
 *   write - and a field that was cleared on purpose goes out as a NULL.
 *
 * @param context what the detail needs
 * @param leg     the leg
 * @param kind    "add" for a new row and "edit" for the row that is there
 * @param values  the values of the form
 * @param touched the fields that the reader typed in
 * @returns the form
 */
function financialForm(
  context: LoadDetailContext,
  leg: LegRow,
  kind: 'add' | 'edit',
  values: FinancialFormValues,
  touched: ReadonlySet<string>,
): HTMLElement {
  const scope = `financial-${kind}:${leg.id}`;
  const form = el('form', { class: 'form', 'data-form': `financial-${kind}` });

  const fields = el(
    'div',
    { class: 'form-grid' },
    textField(scope, 'Customer rate share', 'customer_rate_share', values.customer_rate_share),
    selectField(scope, 'Customer currency', 'customer_currency', currencyOptions(), values.customer_currency),
    textField(scope, 'Transporter cost', 'transporter_cost', values.transporter_cost),
    selectField(scope, 'Cost currency', 'cost_currency', currencyOptions(), values.cost_currency),
    textField(scope, 'USD/ZAR rate', 'usd_zar_rate', values.usd_zar_rate),
    // THE DAY OF THE RATE IS A DAY - the control of the browser is a date and
    // not a text: the words that are not a day are not a day there either.
    textField(scope, 'Rate date', 'rate_date', values.rate_date, undefined, 'date'),
    textField(scope, 'Rate source', 'rate_source', values.rate_source),
  );

  const refusal = refusalOf(scope, context.message);

  if (refusal) fields.appendChild(refusal);

  const save = saveButton(scope);
  const cancel = cancelButton(scope);

  cancel.addEventListener('click', () => {
    if (kind === 'add') {
      context.onCancelFinancialAdd();
      return;
    }

    context.onCancelFinancialEdit();
  });

  form.appendChild(fields);
  form.appendChild(el('div', { class: 'actions' }, save, cancel));

  // THE TYPING OF THE READER - the draft of the form follows the typing, so
  // that a paint of the same screen may never throw the work of the reader
  // away.
  //
  //   The controls are looked for in the form and not in the grid of the
  //   fields: the form is the one that carries the values of the form, and
  //   the values that are read at the typing are the values of the FORM.
  //
  //   THE DAY OF THE RATE IS A CONTROL OF THE BROWSER
  //     A text that is not a day makes the control "bad input" and its value
  //     becomes ''.  The flag of the bad input is reported with the typing of
  //     the day - and it is the flag of the CONTROL of the browser, so the
  //     browser may never be asked to read a day.
  for (const name of FINANCIAL_FIELDS) {
    const control = form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | null;

    if (!control) continue;

    const report = (): void => {
      context.onFinancialTyped(
        kind,
        leg.id,
        name,
        financialValuesOfForm(form),
        name === 'rate_date' ? dayIsNotADay(control) : false,
      );
    };

    control.addEventListener('input', report);
    control.addEventListener('change', report);
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();

    const read: FinancialValues = {
      customerRateShare: valueOf(form, 'customer_rate_share'),
      customerCurrency: valueOf(form, 'customer_currency'),
      transporterCost: valueOf(form, 'transporter_cost'),
      costCurrency: valueOf(form, 'cost_currency'),
      usdZarRate: valueOf(form, 'usd_zar_rate'),
      rateDate: valueOf(form, 'rate_date'),
      rateSource: valueOf(form, 'rate_source'),
    };

    if (kind === 'add') {
      context.onSaveFinancialAdd(leg.id, read, save);
      return;
    }

    context.onSaveFinancialEdit(leg.id, read, touched, save);
  });

  return form;
}

/**
 * Builds the section of the money of a leg.
 *
 * ONE SECTION FOR EVERY LEG
 *   The money of a leg is on the load that already exists: there is NO route
 *   of the money and NO page of its own.  The section is built for every leg
 *   of the load - and it is built only for the role that may read the money:
 *   an administrator sees NO section of the money at all, and the browser of
 *   an administrator never asks for a penny of it.
 *
 * THE MONEY IS SHOWN IN THE CURRENCY OF THE MONEY
 *   The amounts are shown with formatMoney - the amount of a leg wears the
 *   currency that it carries, so a dollar is "USD 40 000.00" and never
 *   "R40 000.00" - and formatMoney shows a dash for an amount with more than
 *   two decimals, because such an amount is not a stored amount.  The rate is
 *   shown as the text that came: the rate is not money and it is not rounded.
 *
 * THERE IS NO DELETE
 *   The money of a leg is never deleted by the screen: there is no button of
 *   the deleting and there is no route of the deleting.
 *
 * @param context what the detail needs
 * @param leg     the leg
 * @returns the section
 */
function financialBlock(context: LoadDetailContext, leg: LegRow): HTMLElement {
  const block = el('section', { class: 'financial-block' }, el('h4', {}, 'The money of the leg'));

  const row = context.financials.get(leg.id) ?? null;

  if (row) {
    block.appendChild(
      el(
        'dl',
        { class: 'facts' },
        el('dt', {}, 'Customer rate share'),
        el('dd', {}, formatMoney(row.customer_rate_share, row.customer_currency)),
        el('dt', {}, 'Customer currency'),
        el('dd', {}, text(row.customer_currency)),
        el('dt', {}, 'Transporter cost'),
        el('dd', {}, formatMoney(row.transporter_cost, row.cost_currency)),
        el('dt', {}, 'Cost currency'),
        el('dd', {}, text(row.cost_currency)),
        el('dt', {}, 'USD/ZAR rate'),
        el('dd', {}, text(row.usd_zar_rate)),
        el('dt', {}, 'Rate date'),
        el('dd', {}, text(row.rate_date)),
        el('dt', {}, 'Rate source'),
        el('dd', {}, text(row.rate_source)),
        el('dt', {}, 'Locked'),
        el('dd', {}, row.locked_at ? 'Yes' : 'No'),
      ),
    );
  }

  const actions = el('div', { class: 'actions' });
  const mayWrite = canWriteFinancials(context.role);

  if (row) {
    // THE EDIT OF THE ROW THAT IS THERE - the lock is NOT a read-only row for
    // the office that owns the money: finance and management edit a locked
    // row, and the attempt of operations reaches the guard of the database.
    if (mayWrite) {
      const edit = el('button', { type: 'button', class: 'button button-small' }, 'Edit');

      edit.addEventListener('click', () => context.onEditFinancial(leg.id));

      actions.appendChild(edit);
    }
  } else if (mayWrite) {
    const add = el('button', { type: 'button', class: 'button button-small button-primary' }, 'Add money');

    add.addEventListener('click', () => context.onAddFinancial(leg.id));

    actions.appendChild(add);
  }

  // THE LOCK - the lock belongs to the office of the money: finance and
  // management lock and unlock, and operations never does.
  if (row && canLockFinancials(context.role)) {
    const locked = typeof row.locked_at === 'string' && row.locked_at !== '';
    const lock = el('button', { type: 'button', class: 'button button-small' }, locked ? 'Unlock' : 'Lock');

    lock.addEventListener('click', () => context.onLockFinancial(leg.id, !locked, lock));

    actions.appendChild(lock);
  }

  if (actions.childElementCount > 0) block.appendChild(actions);

  // THE REFUSAL OF THE LOCK - it belongs to the money of this leg.
  const refusal = refusalOf(`financial:${leg.id}`, context.message);

  if (refusal) block.appendChild(refusal);

  if (context.addingFinancialFor === leg.id) {
    const draft = context.financialAddDraft ?? emptyFinancialValues();

    block.appendChild(financialForm(context, leg, 'add', draft, context.financialAddTouched));
  }

  if (context.editingFinancialFor === leg.id && row) {
    const draft = context.financialEditDraft ?? financialValuesOf(row);

    block.appendChild(financialForm(context, leg, 'edit', draft, context.financialEditTouched));
  }

  return block;
}

/**
 * The local date and time of now - the moment that a new milestone gets.
 *
 * @returns the local date and time
 */
function localNow(): string {
  const moment = new Date();

  return localValue(moment.toISOString());
}

/**
 * The local date and time of an ISO of the server.
 *
 * @param iso the ISO of the server
 * @returns the local date and time, or an empty text
 */
function localValue(iso: string | null | undefined): string {
  if (typeof iso !== 'string' || iso.trim() === '') return '';

  const moment = new Date(iso);

  if (Number.isNaN(moment.getTime())) return '';

  const pad = (value: number): string => String(value).padStart(2, '0');

  return `${moment.getFullYear()}-${pad(moment.getMonth() + 1)}-${pad(moment.getDate())}T${pad(moment.getHours())}:${pad(moment.getMinutes())}`;
}

/**
 * Builds the detail of a load.
 *
 * @param context what the detail needs
 * @returns the page
 */
export function renderLoadDetail(context: LoadDetailContext): HTMLElement {
  const back = el('button', { type: 'button', class: 'button button-quiet' }, 'Back to the loads');

  back.addEventListener('click', () => context.onBack());

  const loadActions = el('div', { class: 'actions' });

  if (context.mayClose && isOpen(context.load.status)) {
    loadActions.appendChild(closeButton('Deliver', 'loads', context.load.id, 'delivered', context));
    loadActions.appendChild(closeButton('Cancel', 'loads', context.load.id, 'cancelled', context));
  }

  const mayActivate = canActivateLoad(context.role, context.load.status);

  if (mayActivate) {
    const activate = el('button', { type: 'button', class: 'button button-primary' }, 'Activate');

    activate.addEventListener('click', () => context.onActivate(context.load.id, activate));

    loadActions.appendChild(activate);
  }

  const mayEditFields = canEditLoadFields(context.role, context.load.status);

  if (mayEditFields) {
    const edit = el('button', { type: 'button', class: 'button' }, 'Edit');

    edit.setAttribute('aria-pressed', context.editing ? 'true' : 'false');
    edit.addEventListener('click', () => context.onEdit());

    loadActions.appendChild(edit);
  }

  // THE GRANT OF THE GIT - management grants it after a refusal of the GIT.
  // The grant is for ONE leg and management chooses the leg in the form.
  if (canCreateOverride(context.role) && gitRefusalOf(context) !== null) {
    const grant = el('button', { type: 'button', class: 'button button-primary' }, 'Grant GIT override');

    grant.addEventListener('click', () => context.onGrantOpen());

    loadActions.appendChild(grant);
  }

  // THE EDIT OF A CLOSED LOAD - management edits it with a fresh reason.  The
  // switch of the server is NOT read, so its off state does not hide the
  // button: the refusal of the server reaches the reader in its own words.
  if (canEditClosedLoad(context.role, context.load.status)) {
    const edit = el('button', { type: 'button', class: 'button' }, 'Edit with reason');

    edit.setAttribute('aria-pressed', context.editingClosedLoad ? 'true' : 'false');
    edit.addEventListener('click', () => context.onEditClosedLoad());

    loadActions.appendChild(edit);
  }

  const loadStatus = el('dd', { class: 'cell-status' }, text(context.load.status));
  const loadRefusal = context.errors.get(context.load.id);

  // THE REFUSAL OF THE GIT IS CARRIED BY THE FORM OF THE GRANT - the form is
  // where the reader acts on it, and there is ONE box of a refusal on the
  // screen.
  if (loadRefusal && !(context.granting && isGitRefusal(loadRefusal))) {
    loadStatus.appendChild(alertBox(loadRefusal));
  }

  const load = el(
    'section',
    { class: 'card' },
    el('h2', {}, 'The load'),
    el(
      'dl',
      { class: 'facts' },
      el('dt', {}, 'Notes'),
      el('dd', {}, text(context.load.notes)),
      el('dt', {}, 'Loadcon'),
      el('dd', {}, text(context.load.loadcon)),
      el('dt', {}, 'Kind'),
      el('dd', {}, text(context.load.kind)),
      el('dt', {}, 'Status'),
      loadStatus,
      el('dt', {}, 'Value (ZAR)'),
      el('dd', {}, formatZar(context.load.load_value_zar)),
    ),
    loadActions,
  );

  const activationRefusal = refusalOf('activate', context.message);

  if (activationRefusal) load.appendChild(activationRefusal);

  // THE FORM OF THE GRANT - it is opened by the button that grants and it
  // closes when the reader cancels it or when the grant is saved.
  //
  //   THE FLAG ALONE PAINTS NOTHING - a form belongs to the role that may
  //   open it: the flag of a form of another reader may not paint a form for
  //   this one.
  if (context.granting && canCreateOverride(context.role)) load.appendChild(overrideForm(context));

  // THE FIELDS OF BE-1 -------------------------------------------------------

  const be1 = el('section', { class: 'card' }, el('h2', {}, 'The fields of BE-1'));

  //   THE FLAG ALONE PAINTS NOTHING - the edit of a closed load belongs to
  //   management and to a closed row: the role and the status are read again
  //   before the form is painted.
  if (context.editingClosedLoad && canEditClosedLoad(context.role, context.load.status)) {
    be1.appendChild(lockedLoadEditForm(context));
  } else if (mayEditFields && context.editing) {
    be1.appendChild(loadEditForm(context));
  } else {
    be1.appendChild(
      el(
        'dl',
        { class: 'facts' },
        el('dt', {}, 'Customer reference'),
        el('dd', {}, text(context.load.customer_reference)),
        el('dt', {}, 'Request details'),
        el('dd', {}, text(context.load.customer_request_details)),
        el('dt', {}, 'Commercial requirements'),
        el('dd', {}, text(context.load.commercial_requirements)),
        el('dt', {}, 'Depot'),
        el('dd', {}, text(context.load.depot)),
        el('dt', {}, 'Controller'),
        el('dd', {}, text(context.load.controller)),
        el('dt', {}, 'Loadcon sent to the transporter'),
        el('dd', {}, sentText(context.load.loadcon_sent_to_transporter_at)),
        el('dt', {}, 'Loadcon sent to the customer'),
        el('dd', {}, sentText(context.load.loadcon_sent_to_customer_at)),
      ),
    );
  }

  // THE LEGS -----------------------------------------------------------------

  const legRows = context.legs.map((leg) => {
    const status = el('td', { class: 'cell-status', 'data-label': 'Status' }, text(leg.status));
    const refusal = context.errors.get(leg.id);

    // THE REFUSAL OF THE GIT IS CARRIED BY THE FORM OF THE GRANT - the form is
    // where the reader acts on it, and there is ONE box of a refusal on the
    // screen.
    if (refusal && !(context.granting && isGitRefusal(refusal))) {
      status.appendChild(alertBox(refusal));
    }

    const actions = el('td', { class: 'cell-actions', 'data-label': 'Actions' });

    if (context.mayClose && isOpen(leg.status)) {
      actions.appendChild(closeButton('Deliver', 'legs', leg.id, 'delivered', context));
      actions.appendChild(closeButton('Cancel', 'legs', leg.id, 'cancelled', context));
    }

    const registration = leg.vehicle_id ? context.registrations.get(leg.vehicle_id) : undefined;

    return el(
      'tr',
      // The id of the record in the markup - two legs with the same words
      // have the same text, and only the id tells them apart.  The attribute
      // is NOT "data-id": the rows of the timeline of the legs carry that
      // one, and the reader of the timeline finds them by it.
      { 'data-leg-id': leg.id },
      el('td', { 'data-label': 'Leg' }, text(leg.seq)),
      status,
      el('td', { 'data-label': 'Delivery date' }, text(leg.delivery_date)),
      el('td', { 'data-label': 'Truck' }, text(registration)),
      actions,
    );
  });

  const legsCard = el('section', { class: 'card' }, el('h2', {}, 'The legs'));

  if (canAddLeg(context.role, context.load.status)) {
    const addLeg = el('button', { type: 'button', class: 'button button-primary' }, 'Add leg');

    addLeg.addEventListener('click', () => context.onAddLeg());

    legsCard.appendChild(el('div', { class: 'actions' }, addLeg));
  }

  if (context.addingLeg) legsCard.appendChild(legAddForm(context));

  legsCard.appendChild(
    el(
      'table',
      { class: 'table' },
      el('caption', { class: 'visually-hidden' }, 'The legs of the load'),
      el(
        'thead',
        {},
        el(
          'tr',
          {},
          el('th', { scope: 'col' }, 'Leg'),
          el('th', { scope: 'col' }, 'Status'),
          el('th', { scope: 'col' }, 'Delivery date'),
          el('th', { scope: 'col' }, 'Truck'),
          el('th', { scope: 'col' }, 'Actions'),
        ),
      ),
      el('tbody', {}, ...legRows),
    ),
  );

  for (const leg of context.legs) {
    legsCard.appendChild(legBlock(context, leg));
  }

  // THE PAGE -----------------------------------------------------------------

  const page = el(
    'main',
    { class: 'page' },
    renderNav({ current: 'loads', onNavigate: context.onNavigate }),
    el('div', { class: 'page-head' }, el('h1', {}, 'The load'), el('div', { class: 'actions' }, back)),
  );

  const pageRefusal = refusalOf('page', context.message);

  if (pageRefusal) page.appendChild(pageRefusal);

  page.appendChild(load);
  page.appendChild(be1);
  page.appendChild(legsCard);

  return page;
}

/**
 * Builds the block of a leg - its fields of BE-1, its timeline and its
 * forms.
 *
 * @param context what the detail needs
 * @param leg     the leg
 * @returns the block
 */
function legBlock(context: LoadDetailContext, leg: LegRow): HTMLElement {
  const block = el('section', { class: 'leg-block' }, el('h3', {}, `Leg ${text(leg.seq)}`));

  const driver = leg.driver_id ? context.drivers.get(leg.driver_id) : undefined;

  block.appendChild(
    el(
      'dl',
      { class: 'facts' },
      el('dt', {}, 'Loading address'),
      el('dd', {}, text(leg.loading_address)),
      el('dt', {}, 'Offloading address'),
      el('dd', {}, text(leg.offloading_address)),
      el('dt', {}, 'Driver'),
      el('dd', {}, driver ? text(driver.full_name) : text(leg.driver_id)),
    ),
  );

  const mayWrite = canWriteMilestone(context.role, context.load.status, leg.status);
  // THE TIMELINE IS ORDERED FOR THE READER - by the moment of the
  // milestone, then by the moment of its creation and then by its id.
  const milestones = orderMilestones(context.milestones.get(leg.id) ?? []);

  const timeline = el('div', { class: 'timeline' }, el('h4', {}, 'The timeline of the leg'));

  const rows = milestones.map((milestone) => {
    const actions = el('td', { class: 'cell-actions', 'data-label': 'Actions' });

    if (mayWrite) {
      const edit = el('button', { type: 'button', class: 'button button-small' }, 'Edit');

      edit.addEventListener('click', () => context.onEditMilestone(milestone.id));

      actions.appendChild(edit);
    }

    return el(
      'tr',
      // The id of the record in the markup - the reader of the timeline finds
      // the milestones by it.
      { 'data-id': milestone.id },
      el('td', { 'data-label': 'Type' }, text(milestone.milestone_type)),
      el('td', { 'data-label': 'Occurred at' }, text(milestone.occurred_at)),
      el('td', { 'data-label': 'Comment' }, text(milestone.comment)),
      el('td', { 'data-label': 'Created at' }, text(milestone.created_at)),
      actions,
    );
  });

  timeline.appendChild(
    el(
      'table',
      { class: 'table' },
      el('caption', { class: 'visually-hidden' }, `The timeline of leg ${text(leg.seq)}`),
      el(
        'thead',
        {},
        el(
          'tr',
          {},
          el('th', { scope: 'col' }, 'Type'),
          el('th', { scope: 'col' }, 'Occurred at'),
          el('th', { scope: 'col' }, 'Comment'),
          el('th', { scope: 'col' }, 'Created at'),
          el('th', { scope: 'col' }, 'Actions'),
        ),
      ),
      el('tbody', {}, ...rows),
    ),
  );

  if (mayWrite) {
    const add = el('button', { type: 'button', class: 'button button-small' }, 'Add milestone');

    add.addEventListener('click', () => context.onAddMilestone(leg.id));

    timeline.appendChild(el('div', { class: 'actions' }, add));
  }

  if (context.addingMilestoneFor === leg.id) timeline.appendChild(milestoneAddForm(context, leg));

  for (const milestone of milestones) {
    if (context.editingMilestone === milestone.id) {
      timeline.appendChild(milestoneEditForm(context, milestone));
    }
  }

  block.appendChild(timeline);

  // THE MONEY OF THE LEG - one section for every leg, and NO section at all
  // for the role that may not read the money.
  if (canSeeFinancials(context.role)) {
    block.appendChild(financialBlock(context, leg));
  }

  // THE HISTORY OF THE GRANTS - the four office roles read it, and a leg
  // without a grant shows NOTHING of it.
  if (canReadOverrideHistory(context.role)) {
    const history = overrideHistory(context, leg);

    if (history) block.appendChild(history);
  }

  // THE EDIT OF A CLOSED LEG - management edits it with a fresh reason.
  if (canEditClosedLeg(context.role, leg.status)) {
    const edit = el('button', { type: 'button', class: 'button button-small' }, 'Edit with reason');

    edit.setAttribute('aria-pressed', context.editingClosedLeg === leg.id ? 'true' : 'false');
    edit.addEventListener('click', () => context.onEditClosedLeg(leg.id));

    block.appendChild(el('div', { class: 'actions' }, edit));
  }

  // THE EDIT OF A CLOSED LEG - management edits it with a fresh reason.
  //
  //   THE FLAG ALONE PAINTS NOTHING - the form belongs to the role that may
  //   open it and to the leg that may be edited: the role and the status are
  //   read again before the form is painted.
  if (context.editingClosedLeg === leg.id && canEditClosedLeg(context.role, leg.status)) {
    block.appendChild(lockedLegEditForm(context, leg));
  }

  if (context.editing && canEditLeg(context.role, context.load.status, leg.status)) {
    block.appendChild(legEditForm(context, leg));
  }

  return block;
}

/**
 * The words of a loadcon that was sent - or the words of a loadcon that was
 * not sent at all.
 *
 * @param value the moment of the server
 * @returns the words
 */
function sentText(value: string | null | undefined): string {
  if (typeof value !== 'string' || value.trim() === '') return NOT_SENT;

  return value;
}
