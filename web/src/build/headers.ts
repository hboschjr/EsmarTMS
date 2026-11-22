// ---------------------------------------------------------------------------
// src/build/headers.ts - the headers of the built site.
//
// Cloudflare Pages reads web/public/_headers and copies it into the build.
// The template carries the origin of Supabase as a placeholder, because the
// address of the project is only known at build time: the build replaces the
// placeholder with the origin and FAILS when the placeholder is still there.
//
// The module is used by the build and by the tests - it holds nothing but the
// rendering of the template.
// ---------------------------------------------------------------------------

/** The placeholder of the origin of Supabase. */
export const SUPABASE_ORIGIN_PLACEHOLDER = '__SUPABASE_ORIGIN__';

/**
 * Renders the headers of the site.
 *
 * @param template    the template of web/public/_headers
 * @param supabaseUrl the address of the Supabase project
 * @returns the headers, with the origin of Supabase in the connect-src
 * @throws when the address is not an https address
 */
export function renderHeaders(template: string, supabaseUrl: string): string {
  let url: URL;

  try {
    url = new URL(supabaseUrl);
  } catch {
    throw new Error('the address of Supabase is not an address');
  }

  if (url.protocol !== 'https:') {
    throw new Error('the address of Supabase must be an https address');
  }

  return template.split(SUPABASE_ORIGIN_PLACEHOLDER).join(url.origin);
}
