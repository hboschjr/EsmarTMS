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
// ---------------------------------------------------------------------------

import { el, text } from '../dom';
import { formatZar } from '../format';
import type { CloseStatus, CloseTable } from '../close';
import type { LoadRow } from '../api';

/** What the list needs. */
export interface LoadsContext {
  loads: LoadRow[];
  /** Whether the role of the caller may close. */
  mayClose: boolean;
  /** The refusal of the server, per record. */
  errors: Map<string, string>;
  onOpen: (id: string) => void;
  onClose: (table: CloseTable, id: string, status: CloseStatus, button: HTMLButtonElement) => void;
  onLogout: () => void;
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
 * Builds the list of the loads.
 *
 * @param context what the list needs
 * @returns the page
 */
export function renderLoads(context: LoadsContext): HTMLElement {
  const logOut = el('button', { type: 'button', class: 'button' }, 'Log out');

  logOut.addEventListener('click', () => context.onLogout());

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

    return el(
      'tr',
      // The id of the record in the markup - two loads with the same text
      // have the same words, and only the id tells them apart.
      { 'data-id': load.id },
      el('td', { class: 'cell-notes', 'data-label': 'Notes' }, open, ' ', text(load.notes)),
      el('td', { 'data-label': 'Loadcon' }, text(load.loadcon)),
      el('td', { 'data-label': 'Kind' }, text(load.kind)),
      status,
      el('td', { class: 'cell-value', 'data-label': 'Value (ZAR)' }, formatZar(load.load_value_zar)),
      actions,
    );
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

  return el(
    'main',
    { class: 'page' },
    el('div', { class: 'page-head' }, el('h1', {}, 'Loads'), el('div', { class: 'actions' }, logOut)),
    // The table scrolls inside its own box on a wide screen - and on a NARROW
    // screen the rows of the table become CARDS (the style sheet): every row
    // keeps its elements - it is still a table, a row is still a row and a
    // cell is still a cell - and the name of the column stands in front of
    // every cell.  The page itself never scrolls sideways.
    el('div', { class: 'table-wrap' }, table),
  );
}
