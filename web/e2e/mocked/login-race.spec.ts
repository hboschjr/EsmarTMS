import { expect, test } from '@playwright/test';

// ---------------------------------------------------------------------------
// The race of the sign in - the test of L1.
//
// THE BUG
//   The login form is painted TWICE at the start: once by start() -> render()
//   and once by the event INITIAL_SESSION of onAuthStateChange, because the
//   handler of the event does not look at the event and paints again.  The
//   second paint replaces the form with an EMPTY one - and the words of a
//   user who typed in between the two paints are gone.
//
//   The user who signs in on a slow connection loses what he typed, the click
//   on "Sign in" finds an empty form and NO request ever leaves the browser:
//   the page stays on /login.
//
// HOW THE TEST MAKES THE RACE DETERMINISTIC
//   The clock of the browser is FROZEN before the page is opened
//   (page.clock.install + page.clock.pauseAt).  The work that the app leaves
//   for the next tick of the clock - the session of Supabase that arrives at
//   the start - stays in the queue of the browser: the paint of the start
//   happens only when the test lets the clock run (page.clock.runFor).  The
//   test types in the window between the two paints, exactly where a user on
//   a slow connection types.
//
//   The test takes a HANDLE of the field of the email as soon as the form is
//   on the screen and it never takes a new one: the test asks whether THAT
//   form is still the form of the page and whether it still carries the
//   words of the user.
//
// The Supabase of this test is a FAKE - there is no user, no password and no
// secret in this file.
// ---------------------------------------------------------------------------

import {
  USER_EMAIL,
  USER_PASSWORD,
  freshState,
  installMock,
  loadRows,
} from './support/supabase-mock';

test.describe('the race of the sign in', () => {
  test('L1: what the user types right after the login form appears is kept and signs in', async ({
    context,
    page,
  }) => {
    const state = freshState();
    await installMock(context, state);

    // THE CLOCK IS FROZEN BEFORE THE PAGE IS OPENED - the work of the start
    // waits in the queue of the browser until the test lets it run.
    await page.clock.install();
    await page.clock.pauseAt(Date.now());

    // EVERY sign in of the browser is recorded: the test proves that the
    // request really left the browser.
    const signIns: string[] = [];

    page.on('request', (request) => {
      if (request.method() !== 'POST') return;

      if (request.url().includes('/auth/v1/token') && request.url().includes('grant_type=password')) {
        signIns.push(request.url());
      }
    });

    await page.goto('/login');
    await expect(page.locator('input[name="email"]')).toBeVisible();

    // THE FORM THE USER TYPES IN - the handle is taken once and it is never
    // taken again: the test asks about THIS form and not about "a form".
    const email = await page.locator('input[name="email"]').elementHandle();
    const password = await page.locator('input[name="password"]').elementHandle();

    await email!.fill(USER_EMAIL);
    await password!.fill(USER_PASSWORD);

    // THE APP IS IDLE - the work of the start runs and the page settles.
    await page.clock.runFor(500);
    await page.waitForTimeout(200);

    // THE FORM IS STILL THE FORM - the paint of the start may not take the
    // words of the user away.
    expect(
      await email!.evaluate((node) => node.isConnected),
      'the login form was replaced while the user was typing in it',
    ).toBe(true);

    expect(await email!.evaluate((node) => (node as HTMLInputElement).value)).toBe(USER_EMAIL);
    expect(await password!.evaluate((node) => (node as HTMLInputElement).value)).toBe(USER_PASSWORD);

    // THE CLOCK RUNS AGAIN - the sign in is an ordinary one from here on.
    await page.clock.resume();

    await page.getByRole('button', { name: 'Sign in' }).click();

    // THE REQUEST LEFT THE BROWSER - an empty form never sends one.
    await expect
      .poll(() => signIns.length, {
        message: 'no sign in request was sent to /auth/v1/token',
      })
      .toBeGreaterThan(0);

    // AND THE PAGE LEFT THE SIGN IN.
    await expect(page).toHaveURL(/\/loads/);
    await expect(loadRows(page).first()).toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// L2 of the review of Dennis (round 3) - THE PASSWORD OF A REFUSED SIGN IN.
//
// THE BUG
//   The sign in that fails shows the refusal of the server.  The page of the
//   sign in is painted again - but a page that is ALREADY on the screen is
//   not painted again when its HTML did not change, and the second refusal
//   carries the SAME words as the first one: the HTML is the same, the page
//   stays as it is, and the password of the user stays in the field.
//
//   A password that stays in the field is a password that the next person at
//   this computer sends to the server.
//
// THE TEST
//   The sign in fails twice with the same error - and the field of the
//   password must be EMPTY after the second refusal.
//
// The Supabase of this test is a FAKE - there is no user, no password and no
// secret in this file.
// ---------------------------------------------------------------------------

test.describe('the password of a refused sign in', () => {
  test('L2: a second failed sign-in with the same error clears the password field', async ({
    context,
    page,
  }) => {
    const state = freshState();

    // THE SERVER REFUSES THE SIGN IN
    state.signInError = 'Invalid login credentials';

    await installMock(context, state);

    await page.goto('/login');

    await page.locator('input[name="email"]').fill(USER_EMAIL);
    await page.locator('input[name="password"]').fill('the-wrong-password');
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page.getByRole('alert')).toHaveText('Invalid login credentials');

    // THE SAME REFUSAL, THE SECOND TIME - the words are the same, so the
    // page on the screen is the same.  The user types the password again.
    await page.locator('input[name="email"]').fill(USER_EMAIL);
    await page.locator('input[name="password"]').fill('the-wrong-password');
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page.getByRole('alert')).toHaveText('Invalid login credentials');

    // THE PASSWORD MUST BE EMPTY - the refusal of the server stays, the
    // password does not
    await expect(page.locator('input[name="password"]')).toHaveValue('');
  });
});
