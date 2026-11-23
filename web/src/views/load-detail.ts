// ---------------------------------------------------------------------------
// src/views/load-detail.ts - one load with its legs.
//
// The load carries its own buttons of the closing and every leg carries its
// own.  The buttons are shown to operations and management only, and only
// while the record is open.
//
// The refusal of the database is shown UNCHANGED in a box next to the record
// that it belongs to.
// ---------------------------------------------------------------------------

import { el, text } from '../dom';
import { formatZar } from '../format';
import type { LegRow, LoadRow } from '../api';
import { alertBox, closeButton, isOpen, type LoadsContext } from './loads';

/** What the detail needs. */
export interface LoadDetailContext {
  load: LoadRow;
  legs: LegRow[];
  /** The registration of the truck of a leg - when it could be read. */
  registrations: Map<string, string>;
  mayClose: boolean;
  errors: Map<string, string>;
  onClose: LoadsContext['onClose'];
  onBack: () => void;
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

  const loadStatus = el('dd', { class: 'cell-status' }, text(context.load.status));
  const loadRefusal = context.errors.get(context.load.id);

  if (loadRefusal) loadStatus.appendChild(alertBox(loadRefusal));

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

  const legRows = context.legs.map((leg) => {
    const status = el('td', { class: 'cell-status', 'data-label': 'Status' }, text(leg.status));
    const refusal = context.errors.get(leg.id);

    if (refusal) status.appendChild(alertBox(refusal));

    const actions = el('td', { class: 'cell-actions', 'data-label': 'Actions' });

    if (context.mayClose && isOpen(leg.status)) {
      actions.appendChild(closeButton('Deliver', 'legs', leg.id, 'delivered', context));
      actions.appendChild(closeButton('Cancel', 'legs', leg.id, 'cancelled', context));
    }

    const registration = leg.vehicle_id ? context.registrations.get(leg.vehicle_id) : undefined;

    return el(
      'tr',
      // The id of the record in the markup - two legs with the same words
      // have the same text, and only the id tells them apart.
      { 'data-id': leg.id },
      el('td', { 'data-label': 'Leg' }, text(leg.seq)),
      status,
      el('td', { 'data-label': 'Delivery date' }, text(leg.delivery_date)),
      el('td', { 'data-label': 'Truck' }, text(registration)),
      actions,
    );
  });

  const legs = el(
    'section',
    { class: 'card' },
    el('h2', {}, 'The legs'),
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

  return el(
    'main',
    { class: 'page' },
    el('div', { class: 'page-head' }, el('h1', {}, 'The load'), el('div', { class: 'actions' }, back)),
    load,
    legs,
  );
}
