// ---------------------------------------------------------------------------
// src/views/profile-error.ts - the screen of a broken read of the profile.
//
// A user whose row of app_users may not be READ is not a user without a
// role: the server could not be reached.  The page says that the access
// could not be loaded and offers to try again.
//
// THE PAGE OF NO ACCESS IS NOT THIS PAGE.  That one says "No access -
// contact Management." and it is only for a row of app_users that really
// says that the user gets no screen.  This one says NOTHING of the kind:
// the user may have a role and the database may simply have been down for
// a moment - and there is a way to try again.
// ---------------------------------------------------------------------------

import { el } from '../dom';

/** The message of a broken read of the profile. */
export const PROFILE_ERROR = 'Could not load your access - Try again';

/** What the screen needs. */
export interface ProfileErrorContext {
  /** The message of the error. */
  message: string;
  /** What to do when the user tries again. */
  onRetry: () => void;
  onLogout: () => void;
}

/**
 * Builds the screen of a broken read of the profile.
 *
 * @param context what the screen needs
 * @returns the page
 */
export function renderProfileError(context: ProfileErrorContext): HTMLElement {
  const retry = el('button', { type: 'button', class: 'button button-primary' }, 'Try again');

  retry.addEventListener('click', () => context.onRetry());

  const logOut = el('button', { type: 'button', class: 'button' }, 'Log out');

  logOut.addEventListener('click', () => context.onLogout());

  return el(
    'main',
    { class: 'page page-narrow' },
    el('h1', {}, 'Esmar TMS'),
    el('p', { class: 'alert', role: 'alert' }, context.message),
    el('div', { class: 'actions' }, retry, logOut),
  );
}
