// ---------------------------------------------------------------------------
// src/views/reset-password.ts - the new password.
//
// The link of the reset brings the user here with a recovery session.  The
// new password is set with updateUser - the browser never creates a user.
//
// THE FLOW OF PKCE - the link carries a code and not a token.  The SDK
// exchanges the code for the session and the code VERIFIER lives in the
// browser that asked for the reset.  A link that is opened in another
// browser can therefore never be exchanged: the page says so instead of
// showing a form that can not work.
//
// THE STATE OF THE LINK - the page does not guess why a link does not work:
// it knows the reason of the exchange of the code.
//
//   'none'          there is no link of the reset in the address
//   'ok'            the link was exchanged for the session of the recovery
//   'other-browser' the code VERIFIER is not in this browser: the link was
//                   opened somewhere else and it can never be exchanged
//   'expired'       the exchange was REFUSED: the link has expired or it was
//                   used already
//   'failed'        the exchange could not be CHECKED: the network is broken
//                   or the server is down.  The link may be perfectly good -
//                   it did not expire
//
// With 'other-browser', with 'expired' and with 'failed' the page shows the
// reason and NO form - a form that could never work is worse than no form.
// ---------------------------------------------------------------------------

import { el } from '../dom';

/**
 * The state of the link of the reset of the password.
 */
export type ResetLinkState = 'ok' | 'other-browser' | 'expired' | 'failed' | 'none';

/**
 * The message of a link that was opened in another browser.
 */
export const FOREIGN_MESSAGE =
  'This link was opened in a different browser. It only works in the browser where you asked for the new password - open the link there again, or ask for a new link.';

/**
 * The message of a link that expired or that was used already.
 */
export const EXPIRED_MESSAGE =
  'This reset link has expired or was already used. Ask for a new link on the sign-in page.';

/**
 * The message of a link that could not be checked - the network is broken or
 * the server is down.  The link did NOT expire: it was never checked.
 */
export const FAILED_MESSAGE =
  'The reset link could not be checked. Check your connection and open the link again.';

/** What the new password needs. */
export interface ResetPasswordContext {
  /** The refusal of the last attempt. */
  error: string | null;
  /** The state of the link of the reset. */
  link: ResetLinkState;
  onSubmit: (password: string) => void;
  onBack: () => void;
}

/**
 * Builds the page of the new password.
 *
 * @param context what the new password needs
 * @returns the page
 */
export function renderResetPassword(context: ResetPasswordContext): HTMLElement {
  if (context.link === 'other-browser' || context.link === 'expired' || context.link === 'failed') {
    const back = el('button', { type: 'button', class: 'button' }, 'Back to the sign in');

    back.addEventListener('click', () => context.onBack());

    const message =
      context.link === 'other-browser'
        ? FOREIGN_MESSAGE
        : context.link === 'failed'
          ? FAILED_MESSAGE
          : EXPIRED_MESSAGE;

    return el(
      'main',
      { class: 'page page-narrow' },
      el('h1', {}, 'Set a new password'),
      el('p', { class: 'notice notice-strong' }, message),
      el('div', { class: 'actions' }, back),
    );
  }

  const password = el('input', {
    id: 'new-password',
    name: 'password',
    type: 'password',
    class: 'input',
    autocomplete: 'new-password',
    required: true,
  });

  const again = el('input', {
    id: 'new-password-again',
    name: 'password-again',
    type: 'password',
    class: 'input',
    autocomplete: 'new-password',
    required: true,
  });

  const message = el('p', { class: 'alert', role: 'alert' }, context.error ?? '');

  if (!context.error) message.remove();

  const form = el(
    'form',
    { class: 'form', novalidate: '' },
    el('div', { class: 'field' }, el('label', { for: 'new-password' }, 'New password'), password),
    el(
      'div',
      { class: 'field' },
      el('label', { for: 'new-password-again' }, 'Repeat the new password'),
      again,
    ),
    message,
    el(
      'div',
      { class: 'actions' },
      el('button', { type: 'submit', class: 'button button-primary' }, 'Set the password'),
    ),
  );

  form.addEventListener('submit', (event) => {
    event.preventDefault();

    if (password.value !== again.value) {
      message.textContent = 'The two passwords are not the same.';
      return;
    }

    context.onSubmit(password.value);
  });

  return el(
    'main',
    { class: 'page page-narrow' },
    el('h1', {}, 'Set a new password'),
    el('p', { class: 'notice' }, 'Choose the password that you will use to sign in.'),
    form,
  );
}
