import { expect, test } from '@playwright/test';

// ---------------------------------------------------------------------------
// The closing of a record and the values of a load.
//
// S3 - A WRITE THAT CHANGED NO ROW
//   The server answers the PATCH with 200 and an empty list: nothing changed.
//   The interface must not call that a success - it says "No change was
//   saved." in the row that it belongs to.
//
// S6 - THE VALUE OF A LOAD
//   The value is money in South Africa: it is shown as "R1 234 567.50" and
//   not as the raw number 1234567.5.  A value that is empty shows a dash.
//
// THE TEXTS
//   They are spelled out here on purpose: these tests look at the BUILD and
//   not at a constant of the source.
// ---------------------------------------------------------------------------

import { freshState, installMock, loadRows, rowWithNotes, signIn } from './support/supabase-mock';

/** The wording of the delivery - the bytes of Herman. */
const DELIVER_TEXT = 'Are you sure you would like to mark this as delivered? As this cannot be edited.';

/** The wording of a write that changed no row. */
const NO_CHANGE = 'No change was saved.';

/** The value of 1234567.5 Rand - the space between the thousands is a NO-BREAK SPACE (U+00A0). */
const ZAR = 'R1\u00A0234\u00A0567.50';

test.describe('the closing of a record', () => {
  test('S3: a write that changed no row is not a success', async ({ context, page }) => {
    const state = freshState();

    // the server answers the PATCH with 200 and with no row at all
    state.patchChangesNoRow = true;

    await installMock(context, state);

    await signIn(page);
    await expect(loadRows(page).first()).toBeVisible();

    const row = rowWithNotes(page, 'E2E mocked load').first();

    await row.getByRole('button', { name: /^deliver$/i }).click();

    const dialog = page.getByRole('dialog');

    await expect(dialog).toBeVisible();
    await expect(page.locator('#confirm-wording')).toHaveText(DELIVER_TEXT);

    await dialog.getByRole('button', { name: /^yes$/i }).click();

    await expect(dialog).toBeHidden();

    // the message of the write that changed no row
    await expect(page.getByRole('alert')).toHaveText(NO_CHANGE);
  });
});

test.describe('the value of a load', () => {
  test('S6: the value is money and not a raw number', async ({ context, page }) => {
    const state = freshState();

    await installMock(context, state);

    await signIn(page);
    await expect(loadRows(page).first()).toBeVisible();

    // the list
    const row = rowWithNotes(page, 'E2E mocked load').first();

    await expect(row.locator('td.cell-value')).toHaveText(ZAR);

    // the detail of the load
    await row.getByRole('button', { name: /^open$/i }).click();
    await expect(page).toHaveURL(/\/loads\/[0-9a-fA-F-]{36}/);

    const value = page
      .locator('dt', { hasText: 'Value (ZAR)' })
      .locator('xpath=following-sibling::dd[1]');

    await expect(value).toHaveText(ZAR);
  });

  test('S6: a load without a value shows a dash', async ({ context, page }) => {
    const state = freshState();

    await installMock(context, state);

    await signIn(page);
    await expect(loadRows(page).first()).toBeVisible();

    const row = rowWithNotes(page, 'without a value').first();

    await expect(row.locator('td.cell-value')).toHaveText('-');

    // the detail of the load
    await row.getByRole('button', { name: /^open$/i }).click();
    await expect(page).toHaveURL(/\/loads\/[0-9a-fA-F-]{36}/);

    const value = page
      .locator('dt', { hasText: 'Value (ZAR)' })
      .locator('xpath=following-sibling::dd[1]');

    await expect(value).toHaveText('-');
  });
});
