import { describe, expect, it, vi } from 'vitest';

// ---------------------------------------------------------------------------
// The test of S5 of the review of Dennis.
//
// The auth flow of the SDK is IMPLICIT by default: the token of the link of
// the password reset comes back in the address of the browser.  PKCE is the
// flow that Supabase recommends - the code of the link comes back and the
// token is never in the address.
//
// The options of the client are not exported today: src/supabase.ts builds
// the client with the options in the call and throws them away.  The test
// asks for them - the export "clientOptions" is the planned shape of S5.
//
// THE VALUES - they are the fake public values of CI.  There is no secret in
// this file and none in the environment of the test.
// ---------------------------------------------------------------------------

vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'public-anon-test');
vi.stubEnv('VITE_SITE_URL', 'https://example.pages.dev');

const supabaseModule = await import('../src/supabase');

/** The options of the client - the planned export of S5. */
interface PlannedClientOptions {
  auth: {
    flowType?: string;
    persistSession?: boolean;
    autoRefreshToken?: boolean;
    detectSessionInUrl?: boolean;
  };
}

const planned = supabaseModule as unknown as { clientOptions?: PlannedClientOptions };

describe('the options of the client of Supabase', () => {
  it('are exported, so that they may be read and checked', () => {
    expect(planned.clientOptions).toBeDefined();
  });

  it('use the flow of PKCE and not the implicit one', () => {
    expect(planned.clientOptions?.auth.flowType).toBe('pkce');
  });

  it('keep the session of the browser and refresh it', () => {
    expect(planned.clientOptions?.auth.persistSession).toBe(true);
    expect(planned.clientOptions?.auth.autoRefreshToken).toBe(true);
  });

  it('read the session that comes back in the address', () => {
    expect(planned.clientOptions?.auth.detectSessionInUrl).toBe(true);
  });
});
