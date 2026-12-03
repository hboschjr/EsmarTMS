import { expect, type Locator, type Page } from '@playwright/test';

// ---------------------------------------------------------------------------
// THE BARRIER OF THE PAINT.
//
// WHY IT IS HERE
//   The fake of the database answers at once and the app of the browser
//   paints the answer in the task that comes after it: a test that waits
//   for the ANSWER and that looks at the screen right after it may look at
//   the screen that was there BEFORE the answer - the old DOM.  A test that
//   looks at the old DOM proves nothing: the form that is on the screen may
//   be a form that the answer has already thrown away.
//
//   The counters of the fake count the reads that were ANSWERED and not the
//   reads that were asked for (see supabase-mock.ts), and these helpers wait
//   for the PAINT that the answer caused.
//
// THE TWO BARRIERS
//   waitForThePaint   the paint comes - the element that was on the screen is
//                     not on the screen any more, and the browser has painted
//                     the new one;
//   waitForTheQuiet   the paint MAY come - the page is given the chance to
//                     paint it, and the test proves afterwards that it did
//                     NOT come.
//
// THE BROWSER IS ASKED, NOT THE APP
//   The barrier is a question to the BROWSER: two frames of the browser and
//   the element that the paint replaced.  The app of the browser is not
//   changed in any way by these helpers: there is no hook in it and there
//   will never be one.
// ---------------------------------------------------------------------------

/**
 * Waits for the paint that the answer of the server caused.
 *
 *   The element that is on the screen NOW is the element that the paint
 *   replaces: the paint is over when that element is not on the screen any
 *   more.  That is a state of the DOM that ONLY the new paint brings - and
 *   it is the proof that the test does not look at the old DOM.
 *
 *   The element is MARKED before the answer comes: the mark is in the DOM of
 *   the screen and it is gone when the screen is painted again.  The mark
 *   makes the paint of the app replace the screen even when the new page and
 *   the old page are the same words - and that is the STRONGER test: the
 *   work of the reader has to survive a screen that really was painted
 *   again.
 *
 * @param page    the page of the browser
 * @param before  the element that is on the screen now - null when the page
 *                has no element that the paint replaces
 * @param trigger what makes the answer of the server come
 */
export async function waitForThePaint(
  page: Page,
  before: Locator | null,
  trigger: () => Promise<void>,
): Promise<void> {
  // THE MARK - it is put on the element BEFORE the answer comes, or the
  // barrier would wait for a paint that is already over.
  if (before !== null) {
    await before.first().evaluate((node) => {
      node.setAttribute('data-ui4b-paint', 'marked');
    });
  }

  await trigger();

  if (before !== null) {
    await expect
      .poll(async () => page.evaluate(() => document.querySelector('[data-ui4b-paint]') === null), {
        timeout: 10_000,
        message: 'the paint of the answer of the server did not come',
      })
      .toBe(true);
  }

  await theFramesOfTheBrowser(page);
}

/**
 * Waits until the answer of the server had its chance to paint.
 *
 *   The page is watched while the reads of the fake stop moving: a paint of
 *   the app reads the load again, and the counter of the reads of the fake
 *   moves with it.  The wait is over when the counter stood still for two
 *   rounds - and the test that called this helper proves afterwards that the
 *   paint did NOT come.
 *
 * @param page    the page of the browser
 * @param paints  the counter of the paints of the app - the reads of the
 *                fake that every paint of the app causes
 * @param trigger what makes the answer of the server come
 */
export async function waitForTheQuiet(
  page: Page,
  paints: () => number,
  trigger: () => Promise<void>,
): Promise<void> {
  await trigger();

  let seen = paints();
  let quiet = 0;

  await expect
    .poll(
      async () => {
        await page.waitForTimeout(100);

        const now = paints();

        if (now === seen) {
          quiet += 1;
        } else {
          seen = now;
          quiet = 0;
        }

        return quiet;
      },
      {
        timeout: 10_000,
        message: 'the answer of the server never settled',
      },
    )
    .toBeGreaterThanOrEqual(2);

  await theFramesOfTheBrowser(page);
}

/**
 * The frames of the browser - two of them, so that the browser has painted
 * what the answer of the server brought.
 *
 * @param page the page of the browser
 */
async function theFramesOfTheBrowser(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => resolve());
        });
      }),
  );
}
