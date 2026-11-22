// ---------------------------------------------------------------------------
// src/views/no-access.ts - the screen of a user without a usable app_users row.
//
// The user without a row, with an inactive row or with a role that gets no
// interface in phase 1 (hermes, customer and transporter) sees THIS screen
// and nothing else: no navigation, no data and no question of the database.
// The only thing that he may do is to log out.
// ---------------------------------------------------------------------------

import { el } from '../dom';

/** What the screen of no access needs. */
export interface NoAccessContext {
  onLogout: () => void;
}

/**
 * Builds the screen of no access.
 *
 * @param context what the screen needs
 * @returns the page
 */
export function renderNoAccess(context: NoAccessContext): HTMLElement {
  const logOut = el('button', { type: 'button', class: 'button' }, 'Log out');

  logOut.addEventListener('click', () => context.onLogout());

  return el(
    'main',
    { class: 'page page-narrow' },
    el('h1', {}, 'Esmar TMS'),
    el('p', { class: 'notice notice-strong' }, 'No access - contact Management.'),
    el('div', { class: 'actions' }, logOut),
  );
}
