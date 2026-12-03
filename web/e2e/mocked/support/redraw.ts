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

import type { Page } from '@playwright/test';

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
