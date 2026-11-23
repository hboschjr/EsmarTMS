import { expect, test } from '@playwright/test';

// ---------------------------------------------------------------------------
// The phone - the test of S3 of the review of Dennis.
//
// The plan of Herman asks for a check of the phone: the interface of the TMS
// is used on a phone in the yard.  The list of the loads is a table of six
// columns with a width of 40rem - at the width of a phone (375 pixels) it
// pushes the page sideways and the buttons of the closing are out of reach.
//
// WHAT THE TEST ASKS
//   * the list of the loads and the detail of a load fit the width of the
//     phone - the page does not scroll sideways
//   * the buttons of the closing are there and may be seen
// ---------------------------------------------------------------------------

import { freshState, installMock, loadRows, rowWithNotes, signIn } from './support/supabase-mock';

/** The width of a small phone, in pixels. */
const PHONE_WIDTH = 375;

/** The height of a small phone, in pixels. */
const PHONE_HEIGHT = 667;

test.describe('the phone', () => {
  test('S3: the list of the loads and the detail fit a phone of 375 pixels', async ({
    context,
    page,
  }) => {
    const state = freshState();

    await installMock(context, state);

    await page.setViewportSize({ width: PHONE_WIDTH, height: PHONE_HEIGHT });

    await signIn(page);
    await expect(loadRows(page).first()).toBeVisible();

    // the page does not scroll sideways
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );

    expect(overflow).toBeLessThanOrEqual(1);

    // the buttons of the closing are there
    await expect(page.getByRole('button', { name: /^deliver$/i }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /^cancel$/i }).first()).toBeVisible();

    // the detail of a load
    await rowWithNotes(page, 'E2E mocked load')
      .first()
      .getByRole('button', { name: /^open$/i })
      .click();

    await expect(page).toHaveURL(/\/loads\/[0-9a-fA-F-]{36}/);
    await expect(page.getByRole('table', { name: 'The legs of the load' })).toBeVisible();

    const overflowOfDetail = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );

    expect(overflowOfDetail).toBeLessThanOrEqual(1);

    // the buttons of the closing of the load and of the leg are there
    await expect(page.getByRole('button', { name: /^deliver$/i }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /^cancel$/i }).first()).toBeVisible();
  });
});
