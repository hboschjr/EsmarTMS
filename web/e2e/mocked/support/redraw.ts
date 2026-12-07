// ---------------------------------------------------------------------------
// web/e2e/mocked/support/redraw.ts - the redraw of the SAME reader.
//
// WHAT THIS IS
//   The interface of the page belongs to the page: a reader that changes
//   NOTHING may see his work painted away by a paint that he did not ask
//   for.  The SDK of Supabase listens for "visibilitychange" and paints the
//   interface again when the tab comes back - and that paint is the paint of
//   the SAME reader and of the SAME session.
//
// WHY IT MATTERS
//   A paint of the same reader is NOT a new reader and NOT a new page: the
//   form that is open and the work that was typed in it belong to that
//   reader, and a paint may never throw them away.
//
//   The tests of this file use the very same trigger as the tests of UI-3:
//   the tab goes away and comes back, and the page is painted again.
//
// THE PAGE IS NOT RELOADED
//   The trigger of this file is a CLICK of the browser and NOT a reload of
//   the page: a reload would throw away the state of the page and would hide
//   the leaks that the specs are about.
// ---------------------------------------------------------------------------

import { expect, type Locator, type Page } from '@playwright/test';

/**
 * Switches the tab away and back - the switch that the SDK of Supabase
 * listens for, and that paints the interface again without the reader doing
 * anything.
 *
 * @param page the page of the browser
 */
export async function switchTab(page: Page): Promise<void> {
  await page.evaluate(() => {
    const set = (value: 'hidden' | 'visible'): void => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: (): string => value,
      });

      Object.defineProperty(document, 'hidden', {
        configurable: true,
        get: (): boolean => value === 'hidden',
      });

      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    };

    set('hidden');
    set('visible');
  });
}

/**
 * Clears a STORED date with the KEYBOARD of the reader - the only clear that
 * the app may trust.
 *
 * WHY IT IS MEASURED AND NOT ASSUMED
 *   A trusted keyboard clear of a stored `type=date` / `datetime-local` fires
 *   ONE trusted `input` + `change` pair, at the FIRST segment that is
 *   cleared, with a value of '' and with `validity.badInput === TRUE`.  The
 *   clearing of the remaining segments fires NO event at all, and the flag of
 *   the browser turns false SILENTLY once every segment is empty.  So the
 *   loop below asks the CONTROL and not the events: it stops when the
 *   control is empty AND the browser says that the empty control is a valid
 *   empty control.
 *
 *   The segments are walked with Backspace and ArrowRight: a date has three
 *   segments and a datetime-local has six (en-US), so eight rounds are
 *   enough for both.
 *
 * @param page the page of the browser
 * @param control the control of the day
 */
export async function clearStoredDateWithKeyboard(page: Page, control: Locator): Promise<void> {
  await control.focus();

  for (let round = 0; round < 8; round += 1) {
    const state = await control.evaluate((n) => {
      const e = n as HTMLInputElement;
      return { value: e.value, bad: e.validity.badInput };
    });

    // EVERY SEGMENT IS EMPTY - the day of the reader is really gone.
    if (state.value === '' && !state.bad) break;

    await page.keyboard.press('Backspace');
    await page.keyboard.press('ArrowRight');
  }

  // THE READER LEAVES THE CONTROL - the clear is over.
  await page.keyboard.press('Tab');

  const after = await control.evaluate((n) => {
    const e = n as HTMLInputElement;
    return { value: e.value, bad: e.validity.badInput };
  });

  expect(after.value, 'the keyboard of the reader did not empty the day').toBe('');
  expect(after.bad, 'the emptied day of the reader is still a bad input').toBe(false);
}
