import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { defineConfig, loadEnv, type Plugin } from 'vite';

import { renderHeaders } from './src/build/headers';

const root = dirname(fileURLToPath(import.meta.url));

/**
 * The plugin of the headers.
 *
 * Cloudflare Pages reads the file web/public/_headers.  The template carries
 * the origin of Supabase as a placeholder, because the address of the project
 * is only known at build time: the build writes dist/_headers with the origin
 * in it and the build FAILS when the placeholder is still there.
 */
function headersPlugin(supabaseUrl: string): Plugin {
  return {
    name: 'tms-headers',
    apply: 'build',
    closeBundle() {
      if (!supabaseUrl) {
        throw new Error(
          'VITE_SUPABASE_URL is not set - the build of the headers needs the address of the project',
        );
      }

      const template = readFileSync(join(root, 'public', '_headers'), 'utf8');
      const rendered = renderHeaders(template, supabaseUrl);

      if (rendered.includes('__SUPABASE_ORIGIN__')) {
        throw new Error('the placeholder of the origin of Supabase is still in the headers');
      }

      writeFileSync(join(root, 'dist', '_headers'), rendered, 'utf8');
    },
  };
}

/**
 * The build of the interface.
 *
 * There is NO plugin that rewrites the shipped code: the bundle goes out of
 * the build exactly as the minifier wrote it.  In particular the bare literal
 * "sb_secret_" of the SDK of Supabase is NOT a key - it is the check of the
 * SDK for the new format of the API keys - and it is left alone.  The rule
 * of the quiet scan carries a key body (the prefix and at least eight
 * characters), so the bare literal of the SDK passes the scan as itself.
 */
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, root, 'VITE_');

  return {
    plugins: [headersPlugin(env.VITE_SUPABASE_URL ?? '')],
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      target: 'es2022',
      // Nothing is inlined into the page: the policy of the site allows only
      // the files of the site itself (script-src 'self' and style-src 'self').
      assetsInlineLimit: 0,
    },
  };
});
