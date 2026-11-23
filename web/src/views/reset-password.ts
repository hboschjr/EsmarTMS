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
// ---------------------------------------------------------------------------

import { el } from '../dom';

/** What the new password needs. */
export interface ResetPasswordContext {
  /** The refusal of the last attempt. */
  error: string | null;
  /**
   * Whether the link was opened in a browser that did not ask for the reset.
   */
  foreign: boolean;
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
  if (context.foreign) {
    const back = el('button', { type: 'button', class: 'button' }, 'Back to the sign in');

    back.addEventListener('click', () => context.onBack());

    return el(
      'main',
      { class: 'page page-narrow' },
      el('h1', {}, 'Set a new password'),
      el(
        'p',
        { class: 'notice notice-strong' },
        'This link was opened in a different browser. It only works in the browser where you asked for the new password - open the link there again, or ask for a new link.',
      ),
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
