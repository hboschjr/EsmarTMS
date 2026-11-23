// ---------------------------------------------------------------------------
// src/reset-link.ts - the state of the link of the reset of the password.
//
// THE LINK OF THE RESET - the states and their words.
//
//   'none'          there is no link of the reset in the address
//   'ok'            the link was exchanged for the session of the recovery
//   'other-browser' the code VERIFIER is not in this browser: the link was
//                   opened somewhere else and it can never be exchanged
//   'invalid'       the link is NOT a link of the flow of PKCE: it can never
//                   be exchanged, whatever the state of the connection is
//   'expired'       the exchange was REFUSED: the link has expired or it was
//                   used already
//   'failed'        the exchange could not be CHECKED: the network is broken
//                   or the server is down.  The link may be perfectly good -
//                   it did not expire
//
// THE MISTAKE THAT THIS MODULE FIXES
//   A link that is NOT a link of the flow of PKCE - an IMPLICIT link with
//   "#access_token" in the address, for instance - is refused by the SDK
//   with AuthPKCEGrantCodeExchangeError ("Not a valid PKCE flow url.").
//   That error carries the status 500 and NO code.
//
//   The old rule of the retryable errors said: a status of 500 or more means
//   that the server is in trouble and the link may be opened again.  So the
//   link of an IMPLICIT flow was told to the user as "check your connection"
//   - and the connection is perfect.  The LINK is the problem: it was never
//   a link of PKCE and it can never be exchanged.
//
//   The message of the connection is now ONLY for a real failure of the
//   network: AuthRetryableFetchError (the fetch failed) or an answer with the
//   status 0 (the request never reached the server).  An error WITHOUT a
//   status is a REFUSAL of the exchange: the request reached the server and
//   the server said no - the link may not be blamed for the network.
//
// THIS MODULE IS PURE
//   The decision is a function of the error of the exchange, of the code of
//   the link and of the session - and of nothing else.  It is here and not
//   in the router so that it can be tested without a browser
//   (web/tests/reset-link-state.test.ts).
// ---------------------------------------------------------------------------

import { isAuthPKCECodeVerifierMissingError, type AuthError } from '@supabase/supabase-js';

/**
 * The state of the link of the reset of the password.
 */
export type ResetLinkState = 'ok' | 'other-browser' | 'invalid' | 'expired' | 'failed' | 'none';

/**
 * The message of a link that was opened in another browser.
 */
export const FOREIGN_MESSAGE =
  'This link was opened in a different browser. It only works in the browser where you asked for the new password - open the link there again, or ask for a new link.';

/**
 * The message of a link that expired or that was used already.
 */
export const EXPIRED_MESSAGE =
  'This reset link has expired or was already used. Ask for a new link on the sign-in page.';

/**
 * The message of a link that could not be checked - the network is broken or
 * the server is down.  The link did NOT expire: it was never checked.
 */
export const FAILED_MESSAGE =
  'The reset link could not be checked. Check your connection and open the link again.';

/**
 * The message of a link that is not a link of the flow of PKCE.
 *
 * The link can never be exchanged - so the page says that a new link has to
 * be asked for, and it shows NO form.
 */
export const INVALID_MESSAGE = 'This reset link is invalid or expired. Request a new one.';

/**
 * The name of the error of the SDK that says: this is not a link of the flow
 * of PKCE.
 *
 * The version of the SDK of this project (auth-js 2.119.2) has no guard of
 * its own for it - the guards that it has are isAuthApiError, isAuthError,
 * isAuthImplicitGrantRedirectError, isAuthRefreshDiscardedError,
 * isAuthRetryableFetchError and isAuthSessionMissingError - so the name of
 * the error is the guard.
 */
const PKCE_GRANT_CODE_EXCHANGE = 'AuthPKCEGrantCodeExchangeError';

/**
 * The state of the link of the reset - read from the result of the exchange
 * of the code.
 *
 * @param error      the error of the exchange of the code - null when there was none
 * @param code       the code of the link - null when the address carries none
 * @param hasSession whether the session of the recovery is here
 * @returns the state of the link
 */
export function resetLinkState(
  error: AuthError | null,
  code: string | null,
  hasSession: boolean,
): ResetLinkState {
  if (error) {
    // The code VERIFIER of the flow of PKCE is not in this browser: the link
    // was opened in another browser and it can never be exchanged.
    if (isAuthPKCECodeVerifierMissingError(error)) return 'other-browser';

    // The link is NOT a link of the flow of PKCE: it can never be exchanged,
    // whatever the state of the connection is.
    if (error.name === PKCE_GRANT_CODE_EXCHANGE) return 'invalid';

    // The exchange could not be CHECKED - the network is broken or the
    // server is down.  The link did NOT expire: it was never checked, and
    // the user may open it again when the connection is back.
    if (isRetryableResetError(error)) return 'failed';

    // Every other refusal of the exchange - the link has expired, it was
    // used already, or the server says no.
    return 'expired';
  }

  if (code === null) return 'none';

  // The exchange worked: the session of the recovery is here.
  if (hasSession) return 'ok';

  // There was a code, the SDK exchanged nothing and there is no session:
  // the code VERIFIER is not in this browser - the link was opened
  // somewhere else.
  return 'other-browser';
}

/**
 * The message of a state of the link - and nothing for the states that show
 * the form.
 *
 * @param state the state of the link
 * @returns the message, or null when the form is shown
 */
export function resetLinkMessage(state: ResetLinkState): string | null {
  switch (state) {
    case 'other-browser':
      return FOREIGN_MESSAGE;
    case 'invalid':
      return INVALID_MESSAGE;
    case 'expired':
      return EXPIRED_MESSAGE;
    case 'failed':
      return FAILED_MESSAGE;
    default:
      return null;
  }
}

/**
 * Whether the exchange of the code of the link could not be CHECKED.
 *
 * The SDK says so itself when the fetch of the exchange failed:
 * AuthRetryableFetchError is the error of a call that may be tried again.
 * The same is true of an answer with the status 0 - the request never
 * reached the server.
 *
 * An error WITHOUT a status is NOT a broken connection: the request reached
 * the server and the server refused the link.  The missing status may not be
 * read as the status 0 of a request that never left - that is the root
 * cause of the old rule.
 *
 * A link that comes back with an error CODE was REFUSED by the server - the
 * link expired, the link was used already - and the link may not be blamed
 * for a broken network.  The SDK reports such a refusal with the status 500
 * and with the code in the details of the error.
 *
 * A status of 500 or more on its own is NOT a broken network any more: the
 * SDK answers a status of 500 or more with an AuthRetryableFetchError (the
 * server is in trouble) and the error that says "this is not a link of PKCE"
 * (AuthPKCEGrantCodeExchangeError) carries the status 500 as well - so the
 * status alone may not decide.
 *
 * @param error the error of the exchange
 * @returns whether the link may not be blamed for the refusal
 */
function isRetryableResetError(error: AuthError): boolean {
  // A refusal of the server with a code: the link is the problem.
  if (hasErrorCode(error)) return false;

  // The error of a fetch that failed may be tried again - the SDK says so.
  if (error.name === 'AuthRetryableFetchError') return true;

  // No answer at all (the status 0): the request never reached the server.
  // A MISSING status is not the status 0 - it is the refusal of the
  // exchange: the request reached the server and the server said no.
  return error.status === 0;
}

/**
 * Whether the refusal of the server carries a code - the code of the link
 * that expired, of the link that was used already.
 *
 * @param error the error of the exchange
 * @returns whether the error carries a code
 */
function hasErrorCode(error: AuthError): boolean {
  if (typeof error.code === 'string' && error.code !== '') return true;

  const details = error as AuthError & { details?: { code?: unknown } | null };

  if (details.details && typeof details.details.code === 'string' && details.details.code !== '') {
    return true;
  }

  return false;
}
