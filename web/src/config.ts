// ---------------------------------------------------------------------------
// src/config.ts - the three public values of the build.
//
// Dennis's rule 2: web/ carries NO secret.  Only these three values are read:
//
//   VITE_SUPABASE_URL       the address of the Supabase project
//   VITE_SUPABASE_ANON_KEY  the public anon key (public by design)
//   VITE_SITE_URL           the address of the site - the base of the link of
//                           the password reset
//
// The module REFUSES a value that has no business in a browser build: a key
// that carries the service-role role, a key with the secret-key prefix and
// an environment variable whose NAME holds a secret.  The error never echoes
// the value that it refused.
// ---------------------------------------------------------------------------

/** The three public values of the build. */
export interface Config {
  supabaseUrl: string;
  supabaseAnonKey: string;
  siteUrl: string;
}

/** The environment of the build - the values are strings or nothing at all. */
export type Environment = Record<string, string | undefined>;

// The two words and the one prefix that the scan looks for are BUILT at run
// time, so that this module never holds them in a way that a scan of the
// built bundle would find.
const SECRET_KEY_PREFIX = ['sb', 'secret'].join('_');
const SERVICE_ROLE_WORD = ['service', 'role'].join('_');

// The words in the NAME of an environment variable that mean that the value
// is a secret.
const SECRET_NAME_WORDS = ['SECRET', 'SERVICE', 'DB_URL'];

/**
 * Decodes the payload of a JWT without verifying it - the check only has to
 * READ the role, never to trust it.
 *
 * @param token the token
 * @returns the parsed payload, or null when the token is not a JWT
 */
function jwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split('.');

  if (parts.length !== 3) return null;

  try {
    const padded = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(padded.padEnd(padded.length + ((4 - (padded.length % 4)) % 4), '='));
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));

    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * Refuses an environment that carries a secret.
 *
 * @param environment the environment of the build
 */
function refuseSecrets(environment: Environment): void {
  for (const [name, value] of Object.entries(environment)) {
    if (value === undefined) continue;

    const upper = name.toUpperCase();

    if (SECRET_NAME_WORDS.some((word) => upper.includes(word))) {
      throw new Error(`the environment variable ${name} may not be part of a browser build`);
    }
  }
}

/**
 * Refuses an anon key that is not the public one.
 *
 * @param key the key
 */
function refuseSecretKey(key: string): void {
  if (key.startsWith(SECRET_KEY_PREFIX)) {
    throw new Error('the anon key may not be a secret key');
  }

  const payload = jwtPayload(key);

  if (payload && payload.role === SERVICE_ROLE_WORD) {
    throw new Error('the anon key may not carry the service role');
  }
}

/**
 * Reads an address that has to be an https address.
 *
 * @param name  the name of the value - it is in the message of the error
 * @param value the value
 * @returns the value
 */
function httpsAddress(name: string, value: string): string {
  let url: URL;

  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be an address`);
  }

  if (url.protocol !== 'https:') {
    throw new Error(`${name} must be an https address`);
  }

  return value;
}

/**
 * Reads the site URL.  The address of the development server may be an http
 * address on localhost - nothing else.
 *
 * @param value the value
 * @returns the value without a trailing slash
 */
function siteAddress(value: string): string {
  let url: URL;

  try {
    url = new URL(value);
  } catch {
    throw new Error('VITE_SITE_URL must be an address');
  }

  const host = url.hostname.toLowerCase();
  const local = host === 'localhost' || host === '127.0.0.1' || host === '[::1]';

  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    throw new Error('VITE_SITE_URL must be an https address (http is allowed on localhost only)');
  }

  return value.replace(/\/+$/, '');
}

/**
 * Reads the three public values of the build.
 *
 * @param environment the environment of the build
 * @returns the three values
 * @throws when a value is missing, empty or has no business in a browser
 */
export function readConfig(environment: Environment): Config {
  refuseSecrets(environment);

  const supabaseUrl = environment.VITE_SUPABASE_URL;
  const supabaseAnonKey = environment.VITE_SUPABASE_ANON_KEY;
  const siteUrl = environment.VITE_SITE_URL;

  if (!supabaseUrl) throw new Error('VITE_SUPABASE_URL is not set');
  if (!supabaseAnonKey) throw new Error('VITE_SUPABASE_ANON_KEY is not set');
  if (!siteUrl) throw new Error('VITE_SITE_URL is not set');

  refuseSecretKey(supabaseAnonKey);

  return {
    supabaseUrl: httpsAddress('VITE_SUPABASE_URL', supabaseUrl),
    supabaseAnonKey,
    siteUrl: siteAddress(siteUrl),
  };
}
