import { expect, test, type BrowserContext } from '@playwright/test';

// ---------------------------------------------------------------------------
// S-b of the review of Dennis (round 2) - THE LINK OF THE RESET OF THE
// PASSWORD.
//
// THE BUG
//   The link of the reset carries a code, and the code VERIFIER of the flow
//   of PKCE lives in the browser that asked for the reset.  When the link is
//   opened in ANOTHER browser there is no verifier: there is no session and
//   the interface says so - that is right.
//
//   But when the verifier IS there and the exchange FAILS - the link has
//   expired, or it was used already, or the server refuses it - the
//   interface cannot tell the two apart: it says "opened in a different
//   browser", which is not true and sends the user after a new link with a
//   link that is not the problem.  The same happens when the link comes
//   back with error_code=otp_expired: the interface shows a form that can
//   never work.
//
// WHAT THE TESTS ASK
//   * a link in the same browser shows the form and saves the new password;
//   * a link in another browser says that it is another browser;
//   * a link that expired - or that was used already - says that it expired
//     and asks for a new link, and it does NOT say "another browser";
//   * a link that comes back with error_code=otp_expired says the same;
//   * a failed exchange while another session exists shows NO form.
//
// THE MESSAGE OF THE EXPIRED LINK - the text that the fix will use:
//   "This reset link has expired or was already used. Ask for a new link on
//    the sign-in page."
// ---------------------------------------------------------------------------

import {
  freshState,
  installMock,
  PKCE_FLOW_ID,
  PKCE_STORED_VERIFIER,
  PKCE_VERIFIER,
  PKCE_VERIFIER_KEY,
  PKCE_VERIFIER_OLD_KEY,
} from './support/supabase-mock';

/** The message of a link of the reset that expired or that was used already. */
const EXPIRED = 'This reset link has expired or was already used. Ask for a new link on the sign-in page.';

/**
 * The message of a link of the reset that could NOT BE CHECKED - the network
 * is broken or the server is down.  It is not the message of a link that
 * expired: the link may be perfectly good.
 */
const FAILED =
  'The reset link could not be checked. Check your connection and open the link again.';

/** The message of a link that was opened in another browser. */
const FOREIGN =
  'This link was opened in a different browser. It only works in the browser where you asked for the new password - open the link there again, or ask for a new link.';

/**
 * The message of a link that is NOT a link of the flow of PKCE - an IMPLICIT
 * link with "#access_token" in the address, for instance.  The SDK refuses it
 * with AuthPKCEGrantCodeExchangeError ("Not a valid PKCE flow url.") and that
 * error carries the status 500 - so the OLD rule of the retryable errors read
 * it as a server in trouble and told the user to check the connection.  The
 * connection is perfect: the LINK is the problem.
 */
const INVALID = 'This reset link is invalid or expired. Request a new one.';

/** The refusal of the server of an exchange of a code that is no good. */
const FLOW_EXPIRED = 'invalid flow state, flow state has expired';

/**
 * Puts the code VERIFIER of the flow of PKCE into the storage of the browser
 * - as the browser that asked for the reset has it.  The name of the flow
 * travels in the address of the browser behind "sb_flow_id".
 *
 * The stored value is the verifier with the tell of the recovery behind a
 * slash: the SDK splits the stored value and sends the part in front of the
 * slash as the "code_verifier" of the exchange.
 *
 * @param context the context of the browser
 */
async function putVerifier(context: BrowserContext): Promise<void> {
  await context.addInitScript(
    ({ key, oldKey, value }) => {
      // the SDK writes the verifier as JSON - it reads it as JSON as well
      window.localStorage.setItem(key, JSON.stringify(value));
      window.localStorage.setItem(oldKey, JSON.stringify(value));
    },
    {
      key: PKCE_VERIFIER_KEY,
      oldKey: PKCE_VERIFIER_OLD_KEY,
      value: PKCE_STORED_VERIFIER,
    },
  );
}

/**
 * The address of a link of the reset - with the code and the name of the
 * flow of PKCE.
 *
 * @param code the code of the link
 * @returns the address
 */
function linkOfReset(code: string): string {
  return `/reset-password?code=${code}&sb_flow_id=${PKCE_FLOW_ID}`;
}

test.describe('the link of the reset of the password', () => {
  test('K1: a reset link in the same browser shows the form and saves the password', async ({
    context,
    page,
  }) => {
    const state = freshState();
    await installMock(context, state);

    // the verifier of the flow of PKCE is in this browser
    await putVerifier(context);

    await page.goto(linkOfReset('the-code-of-the-link'));

    // the code of the link was exchanged for a session
    await expect.poll(() => state.pkceCalls.length, { timeout: 20_000 }).toBeGreaterThan(0);

    // the exchange carried the code of the link AND the code VERIFIER of this
    // browser.  The proof is the REQUEST itself and not a read of the storage
    // of the browser: the SDK deletes the verifier as soon as the exchange is
    // answered, and a read of it races the SDK.
    await expect.poll(() => state.pkceBodies.length, { timeout: 20_000 }).toBeGreaterThan(0);

    const exchange = state.pkceBodies[0];

    expect(exchange.authCode).toBe('the-code-of-the-link');
    expect(exchange.codeVerifier).toBe(PKCE_VERIFIER);

    // the form of the new password is there
    await expect(page.getByRole('heading', { name: 'Set a new password' })).toBeVisible();
    await expect(page.locator('#new-password')).toBeVisible();
    await expect(page.locator('#new-password-again')).toBeVisible();

    // the new password is written twice and sent
    await page.locator('#new-password').fill('a-new-password-of-the-test');
    await page.locator('#new-password-again').fill('a-new-password-of-the-test');
    await page.getByRole('button', { name: 'Set the password' }).click();

    // the write of the new password went to the server
    await expect.poll(() => state.userUpdates, { timeout: 20_000 }).toBeGreaterThan(0);

    // and the user lands on the list of the loads
    await expect(page).toHaveURL(/\/loads/);
  });

  test('K2: a reset link in another browser says so', async ({ context, page }) => {
    const state = freshState();
    await installMock(context, state);

    // NO verifier in this browser - the link was opened elsewhere
    await page.goto('/reset-password?code=the-code-of-the-link');

    // the interface says that the link was opened in another browser
    await expect(page.getByText(FOREIGN, { exact: true })).toBeVisible();

    // and there is NO form - a form that can never work
    await expect(page.locator('#new-password')).toHaveCount(0);
  });

  test('K3: an expired or used reset link says the link expired', async ({ context, page }) => {
    const state = freshState();

    // the exchange of the code fails - the link has expired
    state.pkceError = FLOW_EXPIRED;

    await installMock(context, state);

    // the verifier IS there - the link was opened in this browser
    await putVerifier(context);

    await page.goto(linkOfReset('the-code-of-the-link'));

    // the exchange really failed
    await expect.poll(() => state.pkceCalls.length, { timeout: 20_000 }).toBeGreaterThan(0);

    // the interface says that the link has expired and asks for a new one
    await expect(page.getByText(EXPIRED, { exact: true })).toBeVisible();

    // it does NOT say that the link was opened in another browser - that is
    // not true
    await expect(page.getByText(FOREIGN, { exact: true })).toHaveCount(0);

    // and there is NO form - a form that can never work
    await expect(page.locator('#new-password')).toHaveCount(0);
  });

  test('K4: a link that comes back with error_code=otp_expired says the link expired', async ({
    context,
    page,
  }) => {
    const state = freshState();
    await installMock(context, state);

    // the link comes back with the refusal of the server in the address
    await page.goto(
      '/reset-password?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired',
    );

    // the interface says that the link has expired and asks for a new one
    await expect(page.getByText(EXPIRED, { exact: true })).toBeVisible();

    // it does NOT say that the link was opened in another browser
    await expect(page.getByText(FOREIGN, { exact: true })).toHaveCount(0);

    // and there is NO form - a form that can never work
    await expect(page.locator('#new-password')).toHaveCount(0);
  });

  test('K5: a failed exchange while another session exists shows no form', async ({
    context,
    page,
  }) => {
    const state = freshState();

    // the exchange of the code fails - the link has expired
    state.pkceError = FLOW_EXPIRED;

    await installMock(context, state);

    // the verifier IS there - the link was opened in this browser
    await putVerifier(context);

    // there is a NORMAL session in this browser
    await page.goto('/login');
    await page.locator('input[name="email"]').fill('operations@example.com');
    await page.locator('input[name="password"]').fill('fake-password');
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page).toHaveURL(/\/loads/);

    // the link of the reset is opened now - and its exchange fails
    await page.goto(linkOfReset('the-code-of-the-link'));

    await expect.poll(() => state.pkceCalls.length, { timeout: 20_000 }).toBeGreaterThan(0);

    // the interface says that the link has expired and asks for a new one
    await expect(page.getByText(EXPIRED, { exact: true })).toBeVisible();

    // and there is NO form - a form that can never work
    await expect(page.locator('#new-password')).toHaveCount(0);
  });

  test('K6: a reset whose exchange fails on the network says to try again, not expired', async ({
    context,
    page,
  }) => {
    const state = freshState();

    // THE NETWORK IS BROKEN - the exchange of the code never reaches the
    // server
    state.pkceFailure = 'abort';

    await installMock(context, state);

    // the verifier IS there - the link was opened in this browser
    await putVerifier(context);

    await page.goto(linkOfReset('the-code-of-the-link'));

    // the exchange really was tried
    await expect.poll(() => state.pkceCalls.length, { timeout: 20_000 }).toBeGreaterThan(0);

    // THE INTERFACE SAYS THAT THE LINK COULD NOT BE CHECKED
    await expect(page.getByText(FAILED, { exact: true })).toBeVisible();

    // it does NOT say that the link expired - the link may be perfectly good
    await expect(page.getByText(EXPIRED, { exact: true })).toHaveCount(0);

    // and there is NO form - a form that can never work
    await expect(page.locator('#new-password')).toHaveCount(0);
  });

  test('K6b: a reset whose exchange answers 503 says to try again, not expired', async ({
    context,
    page,
  }) => {
    const state = freshState();

    // THE SERVER IS DOWN - the exchange answers 503
    state.pkceFailure = 'server';

    await installMock(context, state);

    await putVerifier(context);

    await page.goto(linkOfReset('the-code-of-the-link'));

    await expect.poll(() => state.pkceCalls.length, { timeout: 20_000 }).toBeGreaterThan(0);

    await expect(page.getByText(FAILED, { exact: true })).toBeVisible();
    await expect(page.getByText(EXPIRED, { exact: true })).toHaveCount(0);
    await expect(page.locator('#new-password')).toHaveCount(0);
  });

  test('K7: a link that is not a link of PKCE says the link is invalid', async ({
    context,
    page,
  }) => {
    const state = freshState();
    await installMock(context, state);

    // THE LINK IS NOT A LINK OF THE FLOW OF PKCE - it is an IMPLICIT link
    // with the token in the address.  The SDK refuses it with
    // AuthPKCEGrantCodeExchangeError ("Not a valid PKCE flow url.") and that
    // error carries the status 500 and NO code.
    await page.goto(
      '/reset-password#access_token=fake-access-token&expires_in=3600&refresh_token=fake-refresh-token&token_type=bearer',
    );

    // THE INTERFACE SAYS THAT THE LINK IS INVALID - and not that the
    // connection is broken: the connection is perfect, the LINK is the
    // problem and it may never be exchanged.
    await expect(page.getByText(INVALID, { exact: true })).toBeVisible();

    await expect(page.getByText(FAILED, { exact: true })).toHaveCount(0);
    await expect(page.getByText(EXPIRED, { exact: true })).toHaveCount(0);

    // and there is NO form - a form that can never work
    await expect(page.locator('#new-password')).toHaveCount(0);
  });
});
