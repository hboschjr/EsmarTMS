import { describe, expect, it } from 'vitest';

import { readConfig } from '../src/config';

// The values below are OBVIOUSLY FAKE: the tests of the build never carry a
// real Supabase key, a real password or a real database URL.
const SUPABASE_URL = 'https://example.supabase.co';
const ANON_KEY = 'public-anon-test';
const SITE_URL = 'https://tms.example.pages.dev';

function env(extra: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  return {
    VITE_SUPABASE_URL: SUPABASE_URL,
    VITE_SUPABASE_ANON_KEY: ANON_KEY,
    VITE_SITE_URL: SITE_URL,
    ...extra,
  };
}

function b64url(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64url');
}

/** A JWT whose payload carries the given claims - a FAKE one. */
function fakeJwt(claims: Record<string, unknown>): string {
  const head = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify(claims));
  return `${head}.${body}.signature-not-real`;
}

/** Runs the function and returns the error it threw. */
function thrown(fn: () => unknown): Error {
  try {
    fn();
  } catch (error) {
    return error as Error;
  }
  throw new Error('the call did not throw');
}

describe('readConfig - the three public values', () => {
  it('reads the Supabase URL, the anon key and the site URL', () => {
    const config = readConfig(env());

    expect(config.supabaseUrl).toBe(SUPABASE_URL);
    expect(config.supabaseAnonKey).toBe(ANON_KEY);
    expect(config.siteUrl).toBe(SITE_URL);
  });

  it('removes a trailing slash from the site URL', () => {
    const config = readConfig(env({ VITE_SITE_URL: 'https://tms.example.pages.dev/' }));

    expect(config.siteUrl).toBe('https://tms.example.pages.dev');
  });

  it('leaves the Supabase URL without a trailing slash alone', () => {
    const config = readConfig(env({ VITE_SUPABASE_URL: 'https://example.supabase.co' }));

    expect(config.supabaseUrl).toBe('https://example.supabase.co');
  });

  it('reads a site URL that carries a path', () => {
    const config = readConfig(env({ VITE_SITE_URL: 'https://tms.example.pages.dev/app' }));

    expect(config.siteUrl).toBe('https://tms.example.pages.dev/app');
  });
});

describe('readConfig - the values that are missing', () => {
  it('refuses a missing Supabase URL', () => {
    const error = thrown(() => readConfig(env({ VITE_SUPABASE_URL: undefined })));

    expect(error).toBeInstanceOf(Error);
  });

  it('refuses a missing anon key', () => {
    const error = thrown(() => readConfig(env({ VITE_SUPABASE_ANON_KEY: undefined })));

    expect(error).toBeInstanceOf(Error);
  });

  it('refuses a missing site URL', () => {
    const error = thrown(() => readConfig(env({ VITE_SITE_URL: undefined })));

    expect(error).toBeInstanceOf(Error);
  });

  it('refuses an empty value', () => {
    const error = thrown(() => readConfig(env({ VITE_SUPABASE_ANON_KEY: '' })));

    expect(error).toBeInstanceOf(Error);
  });
});

describe('readConfig - the addresses', () => {
  it('refuses a Supabase URL that is not https', () => {
    const error = thrown(() => readConfig(env({ VITE_SUPABASE_URL: 'http://example.supabase.co' })));

    expect(error).toBeInstanceOf(Error);
  });

  it('refuses a site URL that is not https', () => {
    const error = thrown(() => readConfig(env({ VITE_SITE_URL: 'http://tms.example.pages.dev' })));

    expect(error).toBeInstanceOf(Error);
  });

  it('refuses a site URL that is not an address at all', () => {
    const error = thrown(() => readConfig(env({ VITE_SITE_URL: 'not-a-url' })));

    expect(error).toBeInstanceOf(Error);
  });

  it('accepts http://localhost for the development server', () => {
    const config = readConfig(env({ VITE_SITE_URL: 'http://localhost' }));

    expect(config.siteUrl).toBe('http://localhost');
  });

  it('accepts http://localhost with a port for the development server', () => {
    const config = readConfig(env({ VITE_SITE_URL: 'http://localhost:5173' }));

    expect(config.siteUrl).toBe('http://localhost:5173');
  });

  it('refuses http://localhost that pretends to be another host', () => {
    const error = thrown(() => readConfig(env({ VITE_SITE_URL: 'http://localhost.evil.example' })));

    expect(error).toBeInstanceOf(Error);
  });
});

describe('readConfig - the keys that may not be in a browser build', () => {
  it('refuses a key whose JWT payload carries the service-role role', () => {
    const serviceKey = fakeJwt({ role: 'service_role', iss: 'supabase' });
    const error = thrown(() => readConfig(env({ VITE_SUPABASE_ANON_KEY: serviceKey })));

    expect(error).toBeInstanceOf(Error);
    expect(error.message).not.toContain(serviceKey);
  });

  it('refuses a key that starts with the secret-key prefix', () => {
    const secretKey = ['sb', 'secret', 'not-a-real-key'].join('_');
    const error = thrown(() => readConfig(env({ VITE_SUPABASE_ANON_KEY: secretKey })));

    expect(error).toBeInstanceOf(Error);
    expect(error.message).not.toContain(secretKey);
  });

  it('refuses an extra environment variable whose name holds SERVICE', () => {
    const error = thrown(() => readConfig(env({ SUPABASE_SERVICE_ROLE_KEY: 'not-a-real-key' })));

    expect(error).toBeInstanceOf(Error);
    expect(error.message).not.toContain('not-a-real-key');
  });

  it('refuses an extra environment variable whose name holds SECRET', () => {
    const error = thrown(() => readConfig(env({ MY_SECRET_VALUE: 'not-a-real-key' })));

    expect(error).toBeInstanceOf(Error);
    expect(error.message).not.toContain('not-a-real-key');
  });

  it('refuses an extra environment variable whose name holds DB_URL', () => {
    const error = thrown(() => readConfig(env({ ESMAR_TMS_SUPABASE_DB_URL: 'not-a-real-url' })));

    expect(error).toBeInstanceOf(Error);
    expect(error.message).not.toContain('not-a-real-url');
  });

  it('never echoes the key that it refused', () => {
    const secretKey = fakeJwt({ role: 'service_role' });
    const error = thrown(() => readConfig(env({ VITE_SUPABASE_ANON_KEY: secretKey })));

    expect(error.message).not.toContain(secretKey);
    expect(error.message).not.toContain('eyJ');
  });

  it('allows an extra environment variable that holds no secret in its name', () => {
    const config = readConfig(env({ SOME_PUBLIC_FLAG: 'on' }));

    expect(config.supabaseUrl).toBe(SUPABASE_URL);
  });
});
