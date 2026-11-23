import { expect, test } from '@playwright/test';

// ---------------------------------------------------------------------------
// The profile of the caller - the test of S4 of the review of Dennis.
//
// THE BUG
//   When the read of the row of app_users fails, src/main.ts catches the
//   error and sets the profile to null.  The role of a user without a row is
//   "no access" - so a BROKEN DATABASE looks like a user without a role.  The
//   user is told "No access - contact Management." and the real reason (the
//   server could not be reached) is never shown, and there is no way to try
//   again.
//
// WHAT THE TEST ASKS
//   * a retryable error with a "Try again" button - NOT the page of no access
//   * after the answer of the server is good again, the button shows the list
//     of the loads
// ---------------------------------------------------------------------------

import { freshState, installMock, loadRows, signIn } from './support/supabase-mock';

test.describe('the profile of the caller', () => {
  test('S4: a broken read of the profile is a retryable error and not "No access"', async ({
    context,
    page,
  }) => {
    const state = freshState();

    // the read of app_users fails
    state.profileStatus = 500;

    await installMock(context, state);

    await signIn(page);

    // the user may NOT be told that he has no access: the server is broken
    await expect(page.getByText(/no access/i)).toHaveCount(0);

    // the error may be tried again
    const retry = page.getByRole('button', { name: /try again/i });

    await expect(retry).toBeVisible();

    // the server is good again
    state.profileStatus = 200;

    await retry.click();

    await expect(loadRows(page).first()).toBeVisible();
    await expect(page).toHaveURL(/\/loads/);
  });
});
