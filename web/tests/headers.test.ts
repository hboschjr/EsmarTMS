import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { renderHeaders } from '../src/build/headers';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** The template of the headers that the build copies into dist. */
function template(): string {
  return readFileSync(join(root, 'public', '_headers'), 'utf8');
}

/** The page of the interface. */
function indexHtml(): string {
  return readFileSync(join(root, 'index.html'), 'utf8');
}

describe('the template of the headers', () => {
  it('holds a Content-Security-Policy for every path', () => {
    const headers = template();

    expect(headers).toMatch(/^\/\*$/m);
    expect(headers).toContain('Content-Security-Policy:');
  });

  it('keeps the scripts and the default at the site itself', () => {
    const headers = template();

    expect(headers).toContain("default-src 'self'");
    expect(headers).toContain("script-src 'self'");
  });

  it('locks the object, the frame, the base and the form down', () => {
    const headers = template();

    expect(headers).toContain("object-src 'none'");
    expect(headers).toContain("frame-ancestors 'none'");
    expect(headers).toContain("base-uri 'self'");
    expect(headers).toContain("form-action 'self'");
  });

  it('tells the crawler to stay away', () => {
    const headers = template();

    expect(headers).toContain('X-Robots-Tag: noindex, nofollow');
  });

  it('sets the three headers of the browser', () => {
    const headers = template();

    expect(headers).toContain('X-Content-Type-Options: nosniff');
    expect(headers).toContain('Referrer-Policy: no-referrer');
  });

  it('names the Supabase origin as a placeholder in the connect-src', () => {
    const headers = template();

    expect(headers).toMatch(/connect-src[^;\n]*__SUPABASE_ORIGIN__/);
  });

  it('does not allow a wildcard Supabase origin', () => {
    const headers = template();

    expect(headers).not.toContain('https://*.supabase.co');
    expect(headers).not.toContain('*.supabase.co');
  });
});

describe('renderHeaders - the placeholder of the Supabase origin', () => {
  it('puts the origin of the Supabase URL into the connect-src', () => {
    const rendered = renderHeaders(template(), 'https://example.supabase.co');

    expect(rendered).toContain('https://example.supabase.co');
    expect(rendered).not.toContain('__SUPABASE_ORIGIN__');
  });

  it('takes the origin and not the whole address', () => {
    const rendered = renderHeaders(template(), 'https://example.supabase.co/rest/v1/');

    expect(rendered).toContain('https://example.supabase.co');
    expect(rendered).not.toContain('https://example.supabase.co/rest/v1/');
  });

  it('keeps the other directives of the template', () => {
    const rendered = renderHeaders(template(), 'https://example.supabase.co');

    expect(rendered).toContain("default-src 'self'");
    expect(rendered).toContain("script-src 'self'");
    expect(rendered).toContain("object-src 'none'");
    expect(rendered).toContain("frame-ancestors 'none'");
    expect(rendered).toContain("base-uri 'self'");
    expect(rendered).toContain("form-action 'self'");
    expect(rendered).toContain('X-Robots-Tag: noindex, nofollow');
    expect(rendered).toContain('X-Content-Type-Options: nosniff');
    expect(rendered).toContain('Referrer-Policy: no-referrer');
  });

  it('refuses a Supabase URL that is not https', () => {
    expect(() => renderHeaders(template(), 'http://example.supabase.co')).toThrow();
  });

  it('refuses a Supabase URL that is no address', () => {
    expect(() => renderHeaders(template(), 'not-a-url')).toThrow();
  });
});

describe('the page of the interface', () => {
  it('tells the crawler to stay away', () => {
    expect(indexHtml()).toContain('<meta name="robots" content="noindex, nofollow">');
  });

  it('loads no script and no style sheet from another host', () => {
    const html = indexHtml();

    expect(html).not.toMatch(/<script[^>]+src=["']https?:/i);
    expect(html).not.toMatch(/<link[^>]+href=["']https?:/i);
  });
});
