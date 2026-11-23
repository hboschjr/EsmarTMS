// ---------------------------------------------------------------------------
// src/views/fields.ts - the controls of the forms of UI-2A.
//
// Every control is built with the safe builder of src/dom.ts: a value of the
// data is a TEXT and never markup.
//
// THE HINT OF THE TEXT
//   The forms of the text of BE-1 and the form of the comment of a milestone
//   show "Up to 200 characters" - ONCE in every form.  The interface does NOT
//   trim the text, does NOT cut it and does not substitute its own rule of
//   the length: the text goes as it was typed and the database normalises it
//   or refuses it.
//
// THE PICK-LISTS
//   A pick-list carries the id of the row and never its name: the name is
//   for the reader of the screen and the id is for the database.
// ---------------------------------------------------------------------------

import { el } from '../dom';

/** The hint of the text of a form. */
export const TEXT_HINT = 'Up to 200 characters';

/** An option of a pick-list. */
export interface Option {
  /** The id of the row - the value that the form sends. */
  value: string;
  /** The words that the reader sees. */
  label: string;
}

/**
 * Builds a field of a form - the label, the control and the hint.
 *
 * @param scope  the name of the form - it keeps the ids of two forms apart
 * @param label  the words of the label
 * @param control the control of the field
 * @param hint   the hint of the field - nothing when there is none
 * @returns the field
 */
export function field(scope: string, label: string, control: HTMLElement, hint?: string): HTMLElement {
  const id = `field-${scope}-${control.getAttribute('name') ?? 'control'}`;

  control.setAttribute('id', id);

  const parts: (HTMLElement | null)[] = [
    el('label', { for: id }, label),
    control,
  ];

  if (hint !== undefined) parts.push(el('p', { class: 'hint' }, hint));

  return el('div', { class: 'field' }, ...parts);
}

/**
 * Builds a field of one line.
 *
 * @param scope  the name of the form
 * @param label  the words of the label
 * @param name   the name of the control - the name that the form sends
 * @param value  the value of the control
 * @param hint   the hint of the field - nothing when there is none
 * @param type   the type of the control - "text" when there is none
 * @returns the field
 */
export function textField(
  scope: string,
  label: string,
  name: string,
  value: string | null | undefined,
  hint?: string,
  type = 'text',
): HTMLElement {
  const control = el('input', { class: 'input', type, name });

  control.setAttribute('value', value === null || value === undefined ? '' : value);

  return field(scope, label, control, hint);
}

/**
 * Builds a field of many lines.
 *
 * @param scope  the name of the form
 * @param label  the words of the label
 * @param name   the name of the control - the name that the form sends
 * @param value  the value of the control
 * @param hint   the hint of the field - nothing when there is none
 * @returns the field
 */
export function textAreaField(
  scope: string,
  label: string,
  name: string,
  value: string | null | undefined,
  hint?: string,
): HTMLElement {
  const control = el('textarea', { class: 'input', name, rows: 3 });

  control.setAttribute('value', value === null || value === undefined ? '' : value);
  control.textContent = value === null || value === undefined ? '' : value;

  return field(scope, label, control, hint);
}

/**
 * Builds a field of a pick-list.
 *
 * @param scope   the name of the form
 * @param label   the words of the label
 * @param name    the name of the control - the name that the form sends
 * @param options the options of the list
 * @param value   the option that is chosen
 * @returns the field
 */
export function selectField(
  scope: string,
  label: string,
  name: string,
  options: Option[],
  value: string | null | undefined,
): HTMLElement {
  const control = el('select', { class: 'input', name });

  for (const option of options) {
    const node = el('option', { value: option.value }, option.label);

    if (option.value === value) node.setAttribute('selected', '');

    control.appendChild(node);
  }

  return field(scope, label, control);
}

/**
 * The value of a control of a form - the text of the field, exactly as it was
 * typed.
 *
 * @param form  the form
 * @param name  the name of the control
 * @returns the value of the control, or an empty text when it is not there
 */
export function valueOf(form: HTMLFormElement, name: string): string {
  const control = form.elements.namedItem(name);

  if (control === null) return '';

  const element = control as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

  return typeof element.value === 'string' ? element.value : '';
}

/**
 * The button that saves a form.
 *
 * @param scope the name of the form
 * @returns the button
 */
export function saveButton(scope: string): HTMLButtonElement {
  const button = el('button', { type: 'submit', class: 'button button-primary' }, 'Save');

  button.setAttribute('data-form-button', scope);

  return button;
}

/**
 * The button that throws a form away - it writes NOTHING.
 *
 * @param scope the name of the form
 * @returns the button
 */
export function cancelButton(scope: string): HTMLButtonElement {
  const button = el('button', { type: 'button', class: 'button' }, 'Cancel');

  button.setAttribute('data-form-button', scope);

  return button;
}
