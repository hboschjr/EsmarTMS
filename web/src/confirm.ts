// ---------------------------------------------------------------------------
// src/confirm.ts - the ONE confirm step of every closing.
//
// The wording is Herman's, byte for byte, and the interface may not change a
// word of it:
//
//   DELIVER  "Are you sure you would like to mark this as delivered? As this
//             cannot be edited."
//   CANCEL   "Are you sure you would like to mark this as cancelled? As this
//             cannot be edited."
//
// The step asks for an explicit answer: the focus starts on "No", the Escape
// key is an answer of "no", the answer is taken once and only once and the
// dialog leaves the page when the answer is in.
// ---------------------------------------------------------------------------

import { el } from './dom';

/** The wording of the delivery, byte for byte. */
export const DELIVER_TEXT =
  'Are you sure you would like to mark this as delivered? As this cannot be edited.';

/** The wording of the cancellation, byte for byte. */
export const CANCEL_TEXT =
  'Are you sure you would like to mark this as cancelled? As this cannot be edited.';

/** The two statuses that close a record. */
export type CloseStatus = 'delivered' | 'cancelled';

/**
 * Asks the user whether the record may be closed.
 *
 * @param status the status that the record would get
 * @returns true when the user says yes
 */
export function confirmClose(status: CloseStatus): Promise<boolean> {
  return new Promise((resolve) => {
    const wording = status === 'delivered' ? DELIVER_TEXT : CANCEL_TEXT;

    const paragraph = el('p', { id: 'confirm-wording', class: 'confirm-wording' }, wording);
    const yes = el('button', { type: 'button', class: 'button button-danger confirm-yes' }, 'Yes');
    const no = el('button', { type: 'button', class: 'button confirm-no' }, 'No');

    const dialog = el(
      'dialog',
      { class: 'confirm', 'aria-labelledby': 'confirm-wording' },
      paragraph,
      el('div', { class: 'confirm-actions' }, yes, no),
    ) as HTMLDialogElement;

    let answered = false;

    const settle = (answer: boolean): void => {
      if (answered) return;

      answered = true;
      dialog.remove();
      resolve(answer);
    };

    yes.addEventListener('click', () => settle(true));
    no.addEventListener('click', () => settle(false));

    dialog.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;

      event.preventDefault();
      settle(false);
    });

    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      settle(false);
    });

    document.body.appendChild(dialog);

    try {
      dialog.showModal();
    } catch {
      dialog.setAttribute('open', '');
    }

    // The focus starts on the cancellation: a stray Enter must never close a
    // record.
    no.focus();
  });
}

/**
 * Answers every open confirm step with NO.
 *
 * The pop-up of the closing lives in the body of the page and not in the
 * interface itself, and it would survive a sign out: its YES could then
 * write under the NEXT session, and it would keep the sign in of the page
 * inert.  The sign out answers every open pop-up NO - the "cancel" event
 * runs the settle of the pop-up, which takes the dialog off the page and
 * resolves the promise of the closing with false.  NO write is sent at all.
 */
export function closeOpenConfirms(): void {
  document.querySelectorAll('dialog.confirm').forEach((dialog) => {
    dialog.dispatchEvent(new Event('cancel'));
  });
}

// ---------------------------------------------------------------------------
// THE GENERIC CONFIRMATION OF AN ACTION (UI-7)
//
//   The two closings of Herman keep their own wording, byte for byte.  The
//   steps of UI-7 ask their own question - the wording is theirs and the
//   answer is the same: an explicit YES or NO, the focus starts on NO, the
//   Escape key means NO and the answer is taken once and only once.
//
//   THE DIALOG OF AN ACTION IS NOT THE DIALOG OF A CLOSING
//   The pop-up of a closing dies with the session: its YES may not write
//   under the NEXT session.  The pop-up of an action of UI-7 belongs to the
//   open that opened it, and the token of that open is what decides whether
//   it may write at all.  The sign out therefore leaves it alone - it writes
//   nothing, because its token died with the session.
// ---------------------------------------------------------------------------

/** The pop-up of an action that waits for an answer. */
export interface ActionConfirm {
  /** The element of the pop-up. */
  readonly dialog: HTMLDialogElement;
  /** The answer of the reader - true when he says yes. */
  readonly answered: Promise<boolean>;
}

/**
 * Asks the user whether an action may be done.
 *
 * @param wording the words of the question
 * @param detail  the words that the reader has to see before he answers -
 *                null when there are none
 * @returns the pop-up and the answer of the reader
 */
export function openActionConfirm(wording: string, detail?: string | null): ActionConfirm {
  let settleTheAnswer: (answer: boolean) => void = () => {};

  const answered = new Promise<boolean>((resolve) => {
    settleTheAnswer = resolve;
  });

  const paragraph = el('p', { id: 'confirm-wording', class: 'confirm-wording' }, wording);
  const yes = el('button', { type: 'button', class: 'button confirm-yes' }, 'Yes');
  const no = el('button', { type: 'button', class: 'button confirm-no' }, 'No');

  const dialog = el(
    'dialog',
    { class: 'confirm action-confirm', 'aria-labelledby': 'confirm-wording' },
    paragraph,
    detail === null || detail === undefined ? null : el('p', { class: 'confirm-detail' }, detail),
    el('div', { class: 'confirm-actions' }, yes, no),
  ) as HTMLDialogElement;

  let taken = false;

  const settle = (answer: boolean): void => {
    if (taken) return;

    taken = true;
    dialog.remove();
    settleTheAnswer(answer);
  };

  yes.addEventListener('click', () => settle(true));
  no.addEventListener('click', () => settle(false));

  // THE ESCAPE KEY IS NO - and the keydown stops the cancel of the browser,
  // so that the pop-up of an action is NOT the pop-up of a closing: it does
  // not die with the session.
  dialog.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;

    event.preventDefault();
    settle(false);
  });

  document.body.appendChild(dialog);

  // The pop-up is NOT modal: it must never make the rest of the page inert
  // while it waits for an answer that a stale open may never use.
  dialog.setAttribute('open', '');

  // The focus starts on the NO: a stray Enter must never consume a request.
  no.focus();

  return { dialog, answered };
}
