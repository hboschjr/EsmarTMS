import { expect, test } from '@playwright/test';

// ---------------------------------------------------------------------------
// The idle logout - the tests of M1 of the review of Dennis.
//
// THE BUG
//   src/idle.ts reads the moment of the last activity (tms:lastActivity) when
//   the timer starts and fires at once when that moment is 30 minutes old.
//   Nothing writes that key on a successful sign in and nothing clears it on
//   a sign out - so the sign in AFTER an idle logout (or after an explicit
//   logout) is thrown out again within a second.
//
// WHAT THE TESTS DO
//   The clock of the browser is the clock of the test (page.clock): the test
//   walks through the 31 minutes of the idle timeout without waiting for
//   them.  The Supabase of the test is a fake - there is no user, no password
//   and no secret in this file.
//
// THE CONTROLS
//   The tests of the fourth case may pass today - they are the CONTROLS that
//   say what may NOT break when the bug is fixed: a reload with a session
//   that is kept stays signed in, and the activity of a second tab keeps the
//   first tab signed in.
// ---------------------------------------------------------------------------

import {
  ACTIVITY_KEY,
  IDLE_NOTICE,
  freshState,
  fillLogin,
  installMock,
  loadRows,
  signIn,
} from './support/supabase-mock';

/** Thirty one minutes - more than the thirty minutes of the idle timeout. */
const THIRTY_ONE_MINUTES = 31 * 60 * 1000;

test.describe('the idle logout', () => {
  test('M1: the sign in AFTER an idle logout keeps the user signed in', async ({
    context,
    page,
  }) => {
    const state = freshState();
    await installMock(context, state);

    await page.clock.install();

    await signIn(page);
    await expect(loadRows(page).first()).toBeVisible();

    // the activity of the user - the moment of the last activity is written
    await page.mouse.move(12, 12);

    // thirty one minutes without activity: the idle logout happens
    await page.clock.fastForward(THIRTY_ONE_MINUTES);

    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByText(IDLE_NOTICE)).toBeVisible();

    const logoutsBefore = state.logoutCalls.length;

    // THE SIGN IN AGAIN - it must hold
    await fillLogin(page);
    await expect(page).toHaveURL(/\/loads/);
    await expect(loadRows(page).first()).toBeVisible();

    // five seconds of the clock: the timer of the idle logout would fire at
    // once when the key of the last activity is old
    await page.clock.fastForward(5000);

    await expect(page).toHaveURL(/\/loads/);
    await expect(loadRows(page).first()).toBeVisible();
    expect(state.logoutCalls.length).toBe(logoutsBefore);
  });

  test('M1: the sign in AFTER an explicit log out keeps the user signed in', async ({
    context,
    page,
  }) => {
    const state = freshState();
    await installMock(context, state);

    await page.clock.install();

    await signIn(page);
    await expect(loadRows(page).first()).toBeVisible();

    await page.mouse.move(12, 12);

    // the log out of the user
    await page.getByRole('button', { name: /log ?out/i }).click();
    await expect(page).toHaveURL(/\/login/);

    // thirty one minutes pass - the timer of the idle logout is stopped
    await page.clock.fastForward(THIRTY_ONE_MINUTES);

    const logoutsBefore = state.logoutCalls.length;

    // THE SIGN IN AGAIN - it must hold
    await fillLogin(page);
    await expect(page).toHaveURL(/\/loads/);
    await expect(loadRows(page).first()).toBeVisible();

    await page.clock.fastForward(5000);

    await expect(page).toHaveURL(/\/loads/);
    await expect(loadRows(page).first()).toBeVisible();
    expect(state.logoutCalls.length).toBe(logoutsBefore);
  });

  test('M1: a stale tms:lastActivity in a fresh browser does not throw the sign in out', async ({
    context,
    page,
  }) => {
    const state = freshState();
    await installMock(context, state);

    // a moment of the last activity that is thirty one minutes old
    const stale = Date.now() - THIRTY_ONE_MINUTES;

    await context.addInitScript((value) => {
      window.localStorage.setItem('tms:lastActivity', String(value));
    }, stale);

    await page.clock.install();

    await signIn(page);
    await expect(page).toHaveURL(/\/loads/);
    await expect(loadRows(page).first()).toBeVisible();

    await page.clock.fastForward(5000);

    await expect(page).toHaveURL(/\/loads/);
    await expect(loadRows(page).first()).toBeVisible();
    expect(state.logoutCalls).toHaveLength(0);
  });

  test('CONTROL: a reload with a session that is kept stays signed in', async ({
    context,
    page,
  }) => {
    const state = freshState();
    await installMock(context, state);

    await page.clock.install();

    await signIn(page);
    await expect(loadRows(page).first()).toBeVisible();

    await page.reload();

    await expect(page).toHaveURL(/\/loads/);
    await expect(loadRows(page).first()).toBeVisible();

    // five seconds of the clock: the timer of the idle logout may not fire
    // at once after a reload with a session that is kept
    await page.clock.fastForward(5000);

    await expect(page).toHaveURL(/\/loads/);
    expect(state.logoutCalls).toHaveLength(0);
  });

  test('CONTROL: the activity of a second tab keeps the first tab signed in', async ({
    context,
    page,
  }) => {
    const state = freshState();
    await installMock(context, state);

    await page.clock.install();

    await signIn(page);
    await expect(loadRows(page).first()).toBeVisible();

    // twenty nine minutes: the first tab is idle, but the end of the thirty
    // minutes is not yet
    await page.clock.fastForward(29 * 60 * 1000);

    // a second tab of the SAME browser - the user is active there
    const other = await context.newPage();
    await other.goto('/login');
    await other.waitForLoadState('networkidle');

    const before = await page.evaluate((key) => window.localStorage.getItem(key), ACTIVITY_KEY);

    await other.mouse.move(10, 10);
    await other.waitForTimeout(1100);
    await other.mouse.move(20, 20);

    // the first tab takes the new moment of the last activity - the write of
    // the timer of the second tab is seen by the timer of the first tab
    await expect
      .poll(async () => page.evaluate((key) => window.localStorage.getItem(key), ACTIVITY_KEY))
      .not.toBe(before);

    // two more minutes: the first tab is idle for thirty one minutes of its
    // own clock - the activity of the second tab keeps it signed in
    await page.clock.fastForward(2 * 60 * 1000);

    await expect(page).toHaveURL(/\/loads/);
    await expect(loadRows(page).first()).toBeVisible();
    expect(state.logoutCalls).toHaveLength(0);
  });
});
