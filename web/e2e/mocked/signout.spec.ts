import { expect, test } from '@playwright/test';

// ---------------------------------------------------------------------------
// The sign out - the tests of M2 and of S2 of the review of Dennis.
//
// M2 - A READ THAT IS STILL ON ITS WAY
//   paintLoads and paintLoad in src/main.ts paint AFTER their awaits without
//   checking that the session is still the same.  A read that is still on its
//   way when the user signs out therefore paints the business data over the
//   sign in - and the sign out is there to clear an unattended screen.
//
// S2 - THE SCOPE OF THE IDLE LOGOUT
//   signOut() uses the scope "global" of the SDK: the idle logout of one
//   computer signs the user out of their other devices as well.  The idle
//   logout has to ask for the scope "local" - and the query of the call
//   carries it.
//
// THE LOG OUT BUTTON - THE SAME SCOPE "local"
//   The decision of Max of 23 Nov: the explicit "Log out" button of the page
//   signs THIS device out only, exactly like the idle logout.  The button may
//   NOT keep the default of the SDK ("global"), for a user who logs out on
//   purpose is still out of his other devices as well.  A "sign out
//   everywhere" button may come later as a button of its own - it is NOT
//   built here.
// ---------------------------------------------------------------------------

import {
  freshState,
  holdTable,
  installMock,
  loadRows,
  signIn,
} from './support/supabase-mock';

test.describe('the sign out', () => {
  test('M2: a held read of the list may not paint the data over the sign in', async ({
    context,
    page,
  }) => {
    const state = freshState();
    await installMock(context, state);

    await signIn(page);
    await expect(loadRows(page).first()).toBeVisible();

    // a second tab of the same browser - it has the same session
    const other = await context.newPage();
    await other.goto('/loads');
    await expect(loadRows(other).first()).toBeVisible();

    // the answer of the list of the loads is held from now on
    const release = holdTable(state, 'loads');

    // the first tab reads again - the answer stays on its way
    await page.reload();

    // the read is really on its way before anybody signs out
    await expect.poll(() => state.heldReads).toBeGreaterThan(0);

    // the second tab signs out
    await other.getByRole('button', { name: /log ?out/i }).click();

    // the first tab shows the sign in
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();

    // the answer of the server arrives now
    const answer = page.waitForResponse(
      (response) =>
        response.url().includes('/rest/v1/loads') && response.request().method() === 'GET',
    );

    release();
    await answer;
    await page.waitForTimeout(300);

    // the sign in may STILL be there - no row of a load may be painted over
    // it
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
    await expect(loadRows(page)).toHaveCount(0);
  });

  test('M2: a held read of the detail may not paint the data over the sign in', async ({
    context,
    page,
  }) => {
    const state = freshState();
    await installMock(context, state);

    await signIn(page);
    await expect(loadRows(page).first()).toBeVisible();

    // the first tab opens the detail of the load
    await loadRows(page)
      .first()
      .getByRole('button', { name: /^open$/i })
      .click();
    await expect(page).toHaveURL(/\/loads\/[0-9a-fA-F-]{36}/);

    // a second tab of the same browser - it has the same session
    const other = await context.newPage();
    await other.goto('/loads');
    await expect(loadRows(other).first()).toBeVisible();

    // the reads of the detail are held from now on
    const releaseLoads = holdTable(state, 'loads');
    const releaseLegs = holdTable(state, 'legs');
    const releaseVehicles = holdTable(state, 'vehicles');

    // the first tab reads the detail again - the answers stay on their way
    await page.reload();

    // the read of the load is really on its way before anybody signs out
    await expect.poll(() => state.heldReads).toBeGreaterThan(0);

    // the second tab signs out
    await other.getByRole('button', { name: /log ?out/i }).click();

    // the first tab shows the sign in
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();

    // the answers of the server arrive now
    const answer = page.waitForResponse(
      (response) =>
        response.url().includes('/rest/v1/legs') && response.request().method() === 'GET',
    );

    releaseLoads();
    releaseLegs();
    releaseVehicles();

    await answer;
    await page.waitForTimeout(300);

    // the sign in may STILL be there - no row of a load and no row of a leg
    // may be painted over it
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
    await expect(loadRows(page)).toHaveCount(0);
    await expect(page.getByRole('row', { name: /E2E/ })).toHaveCount(0);
    await expect(page.getByRole('table')).toHaveCount(0);
  });

  test('S2: the idle logout signs THIS device out only', async ({ context, page }) => {
    const state = freshState();
    await installMock(context, state);

    await page.clock.install();

    await signIn(page);
    await expect(loadRows(page).first()).toBeVisible();

    // the activity of the user
    await page.mouse.move(12, 12);

    // thirty one minutes without activity: the idle logout happens
    await page.clock.fastForward(31 * 60 * 1000);

    await expect(page).toHaveURL(/\/login/);

    // the call of the logout carries the scope "local"
    expect(state.logoutCalls).toHaveLength(1);
    expect(state.logoutCalls[0]).toContain('/auth/v1/logout?scope=local');
  });

  test('the Log out button signs THIS device out only', async ({ context, page }) => {
    const state = freshState();
    await installMock(context, state);

    await signIn(page);
    await expect(loadRows(page).first()).toBeVisible();

    // the button of the page - the user logs out on purpose
    await page.getByRole('button', { name: 'Log out' }).click();

    // the page goes to the sign in
    await expect(page).toHaveURL(/\/login/);

    // the call of the logout carries the scope "local" - the other devices of
    // the user keep their session
    expect(state.logoutCalls).toHaveLength(1);
    expect(state.logoutCalls[0]).toContain('/auth/v1/logout?scope=local');
  });
});
