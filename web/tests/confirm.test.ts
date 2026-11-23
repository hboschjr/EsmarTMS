import { beforeEach, describe, expect, it } from 'vitest';

import { CANCEL_TEXT, DELIVER_TEXT, closeOpenConfirms, confirmClose } from '../src/confirm';

// Herman's wording, byte for byte.  The interface may not change a word of it.
const DELIVER = 'Are you sure you would like to mark this as delivered? As this cannot be edited.';
const CANCEL = 'Are you sure you would like to mark this as cancelled? As this cannot be edited.';

beforeEach(() => {
  document.body.innerHTML = '';

  // jsdom has no layout engine, so the modal behaviour of <dialog> is stubbed
  // here.  The stub only opens and closes the dialog - it never answers.
  if (typeof HTMLDialogElement !== 'undefined') {
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
      this.removeAttribute('open');
    };
  }
});

/** The dialog that the confirm step has opened. */
function dialog(): HTMLDialogElement {
  const node = document.querySelector('dialog');

  if (!node) {
    throw new Error('the confirm dialog is not in the document');
  }

  return node as HTMLDialogElement;
}

/** The button of the dialog that carries the given label. */
function findButton(label: string): HTMLButtonElement {
  const buttons = Array.from(dialog().querySelectorAll('button'));
  const hit = buttons.find((button) => (button.textContent ?? '').trim() === label);

  if (!hit) {
    throw new Error(`the dialog has no "${label}" button`);
  }

  return hit;
}

/** Every piece of text that the dialog shows. */
function texts(): string[] {
  return Array.from(dialog().querySelectorAll('*')).map((node) => node.textContent ?? '');
}

/** Lets the promises of the module settle. */
async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('the texts of the confirm step', () => {
  it('exports the delivery wording byte for byte', () => {
    expect(DELIVER_TEXT).toBe(DELIVER);
  });

  it('exports the cancellation wording byte for byte', () => {
    expect(CANCEL_TEXT).toBe(CANCEL);
  });
});

describe('confirmClose - the dialog', () => {
  it('opens a dialog that shows the delivery wording', () => {
    const promise = confirmClose('delivered');

    expect(document.querySelector('dialog')).not.toBeNull();
    expect(texts()).toContain(DELIVER);

    void promise;
  });

  it('opens a dialog that shows the cancellation wording', () => {
    const promise = confirmClose('cancelled');

    expect(texts()).toContain(CANCEL);

    void promise;
  });

  it('offers a Yes button and a No button', () => {
    const promise = confirmClose('delivered');

    expect(findButton('Yes')).toBeTruthy();
    expect(findButton('No')).toBeTruthy();

    void promise;
  });

  it('puts the focus on No', async () => {
    const promise = confirmClose('delivered');
    await flush();

    expect(document.activeElement).toBe(findButton('No'));

    void promise;
  });
});

describe('confirmClose - the answers', () => {
  it('resolves false when No is clicked', async () => {
    const promise = confirmClose('delivered');

    findButton('No').click();

    await expect(promise).resolves.toBe(false);
  });

  it('resolves false when the Escape key is pressed', async () => {
    const promise = confirmClose('delivered');

    dialog().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));

    await expect(promise).resolves.toBe(false);
  });

  it('resolves true when Yes is clicked', async () => {
    const promise = confirmClose('delivered');

    findButton('Yes').click();

    await expect(promise).resolves.toBe(true);
  });

  it('resolves true for the cancellation too', async () => {
    const promise = confirmClose('cancelled');

    findButton('Yes').click();

    await expect(promise).resolves.toBe(true);
  });
});

describe('confirmClose - the double answer', () => {
  it('does not resolve twice when Yes is clicked twice', async () => {
    let resolutions = 0;
    const promise = confirmClose('delivered').then((answer: boolean) => {
      resolutions += 1;
      return answer;
    });

    const yes = findButton('Yes');
    yes.click();
    yes.click();

    await expect(promise).resolves.toBe(true);
    expect(resolutions).toBe(1);
  });
});

describe('confirmClose - the dialog after the answer', () => {
  it('removes the dialog after Yes', async () => {
    const promise = confirmClose('delivered');

    findButton('Yes').click();
    await promise;
    await flush();

    expect(document.querySelector('dialog')).toBeNull();
  });

  it('removes the dialog after No', async () => {
    const promise = confirmClose('delivered');

    findButton('No').click();
    await promise;
    await flush();

    expect(document.querySelector('dialog')).toBeNull();
  });

  it('removes the dialog after the Escape key', async () => {
    const promise = confirmClose('delivered');

    dialog().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await promise;
    await flush();

    expect(document.querySelector('dialog')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// N2 of the review of Dennis - THE POP-UP NEVER SURVIVES A SIGN OUT.
//
// The pop-up of the closing is a dialog in the body of the page and nothing
// closed it when the session ended: its YES could then write under the NEXT
// session and it kept the sign in of the page inert.  closeOpenConfirms()
// answers every open pop-up NO - the promise of the closing resolves false
// and the dialog leaves the page.
// ---------------------------------------------------------------------------

describe('closeOpenConfirms - the pop-up and the sign out', () => {
  it('answers an open pop-up with No', async () => {
    const promise = confirmClose('delivered');

    expect(document.querySelector('dialog.confirm')).not.toBeNull();

    closeOpenConfirms();

    await expect(promise).resolves.toBe(false);
  });

  it('takes the open pop-up off the page', async () => {
    const promise = confirmClose('delivered');

    closeOpenConfirms();

    await promise;
    await flush();

    expect(document.querySelector('dialog.confirm')).toBeNull();
  });

  it('answers EVERY open pop-up', async () => {
    const first = confirmClose('delivered');
    const second = confirmClose('cancelled');

    expect(document.querySelectorAll('dialog.confirm')).toHaveLength(2);

    closeOpenConfirms();

    await expect(first).resolves.toBe(false);
    await expect(second).resolves.toBe(false);

    expect(document.querySelector('dialog.confirm')).toBeNull();
  });

  it('does nothing when there is no open pop-up', () => {
    expect(() => closeOpenConfirms()).not.toThrow();
  });
});
