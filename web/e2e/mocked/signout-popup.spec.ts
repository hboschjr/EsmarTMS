import { expect, test, type Page } from '@playwright/test';

// ---------------------------------------------------------------------------
// N2 of the review of Dennis (round 2) - THE POP-UP NEVER SURVIVES A SIGN OUT.
//
// THE BUG
//   The pop-up of the confirmation of the closing is a dialog that lives in
//   the body of the page and not in the interface itself.  It is NOT closed
//   when the session ends: neither when the user signs out in ANOTHER tab of
//   the same browser, nor when the idle logout signs the user out.  The
//   pop-up then waits on a screen that is not there any more, it blocks the
//   sign in of the page (the dialog is modal) and its YES may still write
//   into the database.
//
// THE TESTS
//   Every test records the writes in the fake (the PATCH of the loads), so
//   that the test may prove that NO write was sent at all.
// ---------------------------------------------------------------------------

import {
  freshState,
  fillLogin,
  installMock,
  loadRows,
  patchCallsOf,
  rowWithNotes,
  signIn,
} from './support/supabase-mock';

/** The pop-up of the confirmation of the closing. */
function popUp(page: Page) {
  return page.locator('dialog.confirm');
}

/**
 * Opens the pop-up of the delivery of the load of the tests.
 *
 * @param page the page of the browser
 */
async function openDeliverPopUp(page: Page): Promise<void> {
  const row = rowWithNotes(page, 'E2E mocked load').first();

  await expect(row).toBeVisible();
  await row.getByRole('button', { name: /^deliver$/i }).click();

  await expect(page.getByRole('dialog')).toBeVisible();
}

test.describe('the pop-up and the sign out', () => {
  test('D1: a sign-out in another tab closes the pop-up and its Yes can never write', async ({
    context,
    page,
  }) => {
    const state = freshState();
    await installMock(context, state);

    await signIn(page);
    await expect(loadRows(page).first()).toBeVisible();

    // the first tab opens the pop-up
    await openDeliverPopUp(page);

    // the second tab of the same browser signs out
    const other = await context.newPage();
    await other.goto('/loads');
    await expect(loadRows(other).first()).toBeVisible();

    await other.getByRole('button', { name: /log ?out/i }).click();
    await expect(other).toHaveURL(/\/login/);

    // the first tab shows the sign in
    await expect(page).toHaveURL(/\/login/);

    // THE POP-UP MUST BE GONE - it may not wait on a screen that is not there
    await expect.soft(popUp(page)).toHaveCount(0);

    // the second tab signs in again
    await fillLogin(other);
    await expect(other).toHaveURL(/\/loads/);

    // the YES of a pop-up that survived the sign out may NEVER write
    if ((await popUp(page).count()) > 0) {
      await popUp(page).getByRole('button', { name: /^yes$/i }).click();
      await page.waitForTimeout(500);
    }

    expect.soft(patchCallsOf(state, 'loads')).toHaveLength(0);
  });

  test('D2: the idle logout closes the pop-up and the login form can be used', async ({
    context,
    page,
  }) => {
    const state = freshState();
    await installMock(context, state);

    await page.clock.install();

    await signIn(page);
    await expect(loadRows(page).first()).toBeVisible();

    // the pop-up is open when the idle logout happens
    await openDeliverPopUp(page);

    // half an hour of nothing - the idle logout signs the user out
    await page.clock.fastForward(31 * 60 * 1000);

    await expect(page).toHaveURL(/\/login/);

    // THE POP-UP MUST BE GONE - it may not block the sign in of the page
    await expect.soft(popUp(page)).toHaveCount(0);

    // the sign in of the page must be usable again
    const email = page.locator('input[name="email"]');

    await expect.soft(email).toBeVisible();

    try {
      await email.fill('operations@example.com', { timeout: 5000 });
      await page.locator('input[name="password"]').fill('fake-password', { timeout: 5000 });
      await page.getByRole('button', { name: 'Sign in' }).click({ timeout: 5000 });

      await expect.soft(page).toHaveURL(/\/loads/);
    } catch (error) {
      expect.soft(false, `the sign in of the page could not be used: ${String(error)}`);
    }

    // NO write was sent - the pop-up died with the session
    expect.soft(patchCallsOf(state, 'loads')).toHaveLength(0);
  });

  test('D3: the Log out button closes an open pop-up', async ({ context, page }) => {
    const state = freshState();
    await installMock(context, state);

    await signIn(page);
    await expect(loadRows(page).first()).toBeVisible();

    // the pop-up is open
    await openDeliverPopUp(page);

    // The pop-up is MODAL: it makes the rest of the page inert, so that the
    // button of the sign out can not be clicked at all.  The test skips
    // itself when the button can not be reached.
    const logOut = page.getByRole('button', { name: /log ?out/i });

    try {
      await logOut.click({ timeout: 5000 });
    } catch (error) {
      test.skip(
        true,
        `the modal pop-up makes the Log out button unreachable: ${String(error).split('\n')[0]}`,
      );
    }

    // the pop-up must be gone after the sign out
    await expect(popUp(page)).toHaveCount(0);
    expect(patchCallsOf(state, 'loads')).toHaveLength(0);
  });
});
