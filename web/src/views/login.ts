// ---------------------------------------------------------------------------
// src/views/login.ts - the sign in.
//
// There is no sign-up: Herman creates the users of Auth and the rows of
// app_users.  The browser may never create a user.
//
// The labels of the fields are real labels, the fields carry the names that
// the browser tests look for and the button says "Sign in".
// ---------------------------------------------------------------------------

import { el } from '../dom';

/** What the sign in needs. */
export interface LoginContext {
  /** The notice of the interface - for example the idle logout. */
  notice: string | null;
  /** The refusal of the last attempt. */
  error: string | null;
  /** The message of the last action that worked. */
  message: string | null;
  onSignIn: (email: string, password: string) => void;
  onForgot: (email: string) => void;
}

/**
 * Builds the sign in.
 *
 * @param context what the sign in needs
 * @returns the page
 */
export function renderLogin(context: LoginContext): HTMLElement {
  const email = el('input', {
    id: 'login-email',
    name: 'email',
    type: 'email',
    class: 'input',
    autocomplete: 'username',
    required: true,
  });

  const password = el('input', {
    id: 'login-password',
    name: 'password',
    type: 'password',
    class: 'input',
    autocomplete: 'current-password',
    required: true,
  });

  const message = el('p', { class: 'alert', role: 'alert' }, context.error ?? '');

  if (!context.error) message.remove();

  const signIn = el('button', { type: 'submit', class: 'button button-primary' }, 'Sign in');
  const forgot = el('button', { type: 'button', class: 'button button-quiet' }, 'Forgot password');

  const form = el(
    'form',
    { class: 'form', novalidate: '' },
    el('div', { class: 'field' }, el('label', { for: 'login-email' }, 'Email'), email),
    el('div', { class: 'field' }, el('label', { for: 'login-password' }, 'Password'), password),
    message,
    el('div', { class: 'actions' }, signIn, forgot),
  );

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    context.onSignIn(email.value.trim(), password.value);
  });

  forgot.addEventListener('click', () => {
    context.onForgot(email.value.trim());
  });

  const notices: HTMLElement[] = [];

  if (context.notice) {
    notices.push(el('p', { class: 'notice', role: 'status' }, context.notice));
  }

  if (context.message) {
    notices.push(el('p', { class: 'notice', role: 'status' }, context.message));
  }

  return el(
    'main',
    { class: 'page page-narrow' },
    el('h1', {}, 'Esmar TMS'),
    ...notices,
    form,
  );
}

/**
 * Clears the field of the password of the sign in that is on the screen.
 *
 * A sign in that the server refuses leaves the password of the user in the
 * field: the page on the screen is the same page - the refusal of the
 * server carries the same words every time - and the page is not painted
 * again.  A password that stays in the field is a password that the next
 * person at this computer sends to the server.
 *
 * The field of the EMAIL stays: the address of the user is not a secret
 * that has to be typed again.
 */
export function clearPasswordField(): void {
  const field = document.querySelector('input[name="password"]');

  if (field instanceof HTMLInputElement) field.value = '';
}
