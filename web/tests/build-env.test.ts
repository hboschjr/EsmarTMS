// @vitest-environment node
//
// The test runs a REAL build of Vite - and esbuild needs the environment of
// Node and not the one of jsdom.

import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import { build } from 'vite';

// ---------------------------------------------------------------------------
// The test of S1 of the review of Dennis.
//
// THE BUG
//   src/supabase.ts hands the WHOLE import.meta.env to readConfig:
//
//     export const config = readConfig(import.meta.env as ...);
//
//   Vite inlines every VITE_* variable of the build environment into the
//   bundle - so a variable that the interface does NOT read still travels
//   into the built site.  The refusal of the secrets (config.ts) runs AFTER
//   the value has already shipped.
//
// THE TEST
//   It runs a REAL vite build - the programmatic API of Vite, a build in a
//   temporary directory - with the three fake public values AND with one
//   extra variable, VITE_TMS_PROBE.  The probe is a word, not a secret, and
//   it may not be found in ANY file of the output.
//
//   The three fake public values are the ones of CI:
//     https://example.supabase.co, public-anon-test and a https address.
// ---------------------------------------------------------------------------

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** The probe - a word that may not travel into the bundle. */
const PROBE = 'probe-not-inlined-7f3a';

const made: string[] = [];

afterEach(() => {
  for (const dir of made.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

/**
 * Every file of a directory, with its path.
 *
 * @param dir the directory
 * @returns the paths of the files
 */
function filesOf(dir: string): string[] {
  const found: string[] = [];

  for (const name of readdirSync(dir)) {
    const path = join(dir, name);

    if (statSync(path).isDirectory()) {
      found.push(...filesOf(path));

      continue;
    }

    found.push(path);
  }

  return found;
}

/**
 * Builds the interface with the probe in the environment of the build.
 *
 * @returns the directory of the build
 */
async function buildWithTheProbe(): Promise<string> {
  const outDir = mkdtempSync(join(tmpdir(), 'tms-build-env-'));
  made.push(outDir);

  const keys = [
    'VITE_SUPABASE_URL',
    'VITE_SUPABASE_ANON_KEY',
    'VITE_SITE_URL',
    'VITE_TMS_PROBE',
  ];
  const before = new Map(keys.map((key) => [key, process.env[key]]));

  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-anon-test';
  process.env.VITE_SITE_URL = 'https://example.pages.dev';
  process.env.VITE_TMS_PROBE = PROBE;

  try {
    // The plugin of the headers writes web/dist/_headers - the directory has
    // to be there (web/dist is never committed).
    mkdirSync(join(root, 'dist'), { recursive: true });

    await build({
      root,
      logLevel: 'error',
      build: { outDir, emptyOutDir: true },
    });
  } finally {
    for (const [key, value] of before) {
      if (value === undefined) {
        delete process.env[key];

        continue;
      }

      process.env[key] = value;
    }
  }

  return outDir;
}

describe('the environment of the build', () => {
  it(
    'inlines no variable that the interface does not read',
    async () => {
      const outDir = await buildWithTheProbe();
      const files = filesOf(outDir);

      // the build really built something
      expect(files.length).toBeGreaterThan(0);

      // the files that carry the probe - the bundle itself is never printed
      const offenders = files.filter((file) => readFileSync(file, 'utf8').includes(PROBE));

      expect(offenders, 'the probe is inlined in these files of the build').toEqual([]);
    },
    300_000,
  );
});
