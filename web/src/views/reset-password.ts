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
//   'invalid'       the link is NOT a link of the flow of PKCE: it can never
//                   be exchanged, whatever the state of the connection is
//   'expired'       the exchange was REFUSED: the link has expired or it was
//                   used already
//   'failed'        the exchange could not be CHECKED: the network is broken
//                   or the server is down.  The link may be perfectly good -
//                   it did not expire
//
// With 'other-browser', with 'invalid', with 'expired' and with 'failed' the
// page shows the reason and NO form - a form that could never work is worse
// than no form.
//
// THE STATES AND THEIR WORDS live in src/reset-link.ts - the decision is a
// pure function and it is tested without a browser.
// ---------------------------------------------------------------------------

import { el } from '../dom';
import {
  EXPIRED_MESSAGE,
  FAILED_MESSAGE,
  FOREIGN_MESSAGE,
  INVALID_MESSAGE,
  resetLinkMessage,
  type ResetLinkState,
} from '../reset-link';

export { EXPIRED_MESSAGE, FAILED_MESSAGE, FOREIGN_MESSAGE, INVALID_MESSAGE };
export type { ResetLinkState };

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
  const reason = resetLinkMessage(context.link);

  if (reason !== null) {
    const back = el('button', { type: 'button', class: 'button' }, 'Back to the sign in');

    back.addEventListener('click', () => context.onBack());

    return el(
      'main',
      { class: 'page page-narrow' },
      el('h1', {}, 'Set a new password'),
      el('p', { class: 'notice notice-strong' }, reason),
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
