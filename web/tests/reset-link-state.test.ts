import { describe, expect, it } from 'vitest';

import {
  AuthApiError,
  AuthError,
  AuthPKCECodeVerifierMissingError,
  AuthPKCEGrantCodeExchangeError,
  AuthRetryableFetchError,
} from '@supabase/supabase-js';

// ---------------------------------------------------------------------------
// THE LINK OF THE RESET OF THE PASSWORD - THE STATE AND ITS MESSAGE.
//
// THE BUG (the scope item R of the clean-up PR 1)
//   A link that is NOT a valid link of the flow of PKCE - an IMPLICIT link
//   with "#access_token" in the address, for instance - is refused by the SDK
//   with AuthPKCEGrantCodeExchangeError ("Not a valid PKCE flow url.").  That
//   error carries the status 500 and NO code.
//
//   The old rule of the retryable errors said: a status of 500 or more means
//   that the server is in trouble and the link may be opened again.  So the
//   link of an IMPLICIT flow was told to the user as "check your connection" -
//   and the connection is perfect.  The link itself is the problem: it was
//   never a link of PKCE and it can never be exchanged.
//
// THE RULE
//   * a link that is not a link of PKCE is INVALID: "This reset link is
//     invalid or expired. Request a new one." - and NO form;
//   * the message of the connection is ONLY for a real failure of the
//     network: AuthRetryableFetchError (the fetch failed) or an answer
//     without a status (0 - the request never reached the server);
//   * every other refusal of the exchange is a link that EXPIRED.
//
// THE MODULE
//   The decision is a PURE function of the error of the exchange, of the code
//   of the link and of the session - it lives in src/reset-link.ts so that it
//   can be tested without a browser.
// ---------------------------------------------------------------------------

/** The state of the link of the reset. */
type ResetLinkState = 'ok' | 'other-browser' | 'expired' | 'failed' | 'invalid' | 'none';

/** The pure module of the state of the link. */
interface ResetLinkModule {
  resetLinkState: (
    error: unknown,
    code: string | null,
    hasSession: boolean,
  ) => ResetLinkState;
  resetLinkMessage: (state: ResetLinkState) => string | null;
  INVALID_MESSAGE: string;
  FAILED_MESSAGE: string;
  EXPIRED_MESSAGE: string;
  FOREIGN_MESSAGE: string;
}

const MODULE_PATH = '/src/reset-link';

/**
 * Loads the module of the state of the link.
 *
 * @returns the module
 */
async function loadModule(): Promise<ResetLinkModule> {
  let loaded: Partial<ResetLinkModule>;

  try {
    loaded = (await import(MODULE_PATH)) as Partial<ResetLinkModule>;
  } catch {
    throw new Error('src/reset-link.ts does not exist yet - the planned module of the state of the link');
  }

  if (typeof loaded.resetLinkState !== 'function') {
    throw new Error('src/reset-link.ts does not export resetLinkState yet');
  }

  return loaded as ResetLinkModule;
}

describe('the link of the reset that is not a link of PKCE', () => {
  it('is invalid and not a broken connection', async () => {
    const module = await loadModule();

    // THE ERROR OF THE SDK: the status 500 and NO code - the OLD rule read
    // the 500 as "the server is in trouble" and the user was told to check
    // the connection.
    const error = new AuthPKCEGrantCodeExchangeError('Not a valid PKCE flow url.');

    expect(module.resetLinkState(error, null, false)).toBe('invalid');
    expect(module.resetLinkMessage('invalid')).toBe(module.INVALID_MESSAGE);
  });

  it('says exactly that the link is invalid or expired', async () => {
    const module = await loadModule();

    expect(module.INVALID_MESSAGE).toBe('This reset link is invalid or expired. Request a new one.');
  });
});

describe('the states of the link of the reset', () => {
  it('keeps the message of the connection for the failures of the network', async () => {
    const module = await loadModule();

    // the fetch of the exchange failed - the request never reached the server
    expect(module.resetLinkState(new AuthRetryableFetchError('fetch failed', 0), null, false)).toBe('failed');

    // the server is in trouble - the SDK says so itself
    expect(module.resetLinkState(new AuthRetryableFetchError('the server is busy', 503), null, false)).toBe(
      'failed',
    );

    expect(module.resetLinkMessage('failed')).toBe(module.FAILED_MESSAGE);
  });

  it('keeps the message of the expired link for a refusal of the server', async () => {
    const module = await loadModule();

    const error = new AuthApiError('Email link is invalid or has expired', 400, 'otp_expired');

    expect(module.resetLinkState(error, 'the-code', false)).toBe('expired');
    expect(module.resetLinkMessage('expired')).toBe(module.EXPIRED_MESSAGE);
  });

  it('keeps the message of the expired link for an error without a status', async () => {
    const module = await loadModule();

    // THE ERROR OF THE SDK WITHOUT A STATUS: the SDK does not always carry a
    // status, and a MISSING status is not a broken connection - the request
    // reached the server and the server refused the link.  A missing status
    // may not be read as the status 0 of a request that never left.
    const error = new AuthError('bad link');

    expect(module.resetLinkState(error, 'the-code', false)).toBe('expired');
    expect(module.resetLinkMessage('expired')).toBe(module.EXPIRED_MESSAGE);
    expect(module.resetLinkMessage('expired')).not.toBe(module.FAILED_MESSAGE);
  });

  it('keeps the message of the other browser for a link of another browser', async () => {
    const module = await loadModule();

    expect(module.resetLinkState(new AuthPKCECodeVerifierMissingError(), 'the-code', false)).toBe('other-browser');
    expect(module.resetLinkMessage('other-browser')).toBe(module.FOREIGN_MESSAGE);
  });

  it('shows the form when the link was exchanged for a session', async () => {
    const module = await loadModule();

    expect(module.resetLinkState(null, 'the-code', true)).toBe('ok');
    expect(module.resetLinkMessage('ok')).toBeNull();
  });

  it('says that there is no link when the address carries no code', async () => {
    const module = await loadModule();

    expect(module.resetLinkState(null, null, false)).toBe('none');
    expect(module.resetLinkMessage('none')).toBeNull();
  });
});
