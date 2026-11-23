#!/usr/bin/env node
// ---------------------------------------------------------------------------
// scripts/check-bundle-secrets.mjs
//
// The quiet secret scan of the built bundle (Dennis's rule 2: no service-role
// key and no other secret under web/).
//
//   node scripts/check-bundle-secrets.mjs dist
//
// It walks the directory that it is given and exits 1 as soon as a file holds
// something that has no business in a browser bundle:
//
//   jwt-service-role    a JWT whose payload carries the service-role role
//   secret-key-prefix   the new Supabase secret-key prefix with a key body
//   service-role-word   the plain text of the service-role role
//   database-url        a postgres:// or postgresql:// connection URL
//   environment-secret  the value of one of the three environment variables
//                       that a secret may be sitting in
//
// The scan prints the NAME of the file and the NAME of the rule and NOTHING
// else: the text that matched is never printed, so a real key can never end
// up in a log, in a CI artefact or in a pull request.
//
// The environment variables it looks at are SUPABASE_SERVICE_ROLE_KEY,
// ESMAR_TMS_SUPABASE_SERVICE_ROLE_KEY and ESMAR_TMS_SUPABASE_DB_URL.  A value
// that is shorter than nine characters is ignored (an empty value or a
// placeholder is no secret).
//
// The two words and the one prefix that the scan looks for are BUILT at run
// time and never written out in this file, so that the scanner itself does
// not trip over its own rules.
//
// The rule of the secret key needs a BODY: the prefix and at least eight
// characters of [A-Za-z0-9_-].  The BARE prefix is not a key - it is the
// check of the SDK of Supabase for the new format of the API keys, and that
// SDK carries the literal in its own code.  A real key (the prefix and a
// body) is caught.
// ---------------------------------------------------------------------------

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const SECRET_ENV_NAMES = [
  'SUPABASE_SERVICE_ROLE_KEY',
  'ESMAR_TMS_SUPABASE_SERVICE_ROLE_KEY',
  'ESMAR_TMS_SUPABASE_DB_URL',
];

// The text that the scan looks for - built, never written out.
const SECRET_KEY_PREFIX = ['sb', 'secret'].join('_');
const SERVICE_ROLE_WORD = ['service', 'role'].join('_');
const DATABASE_URL = /(?:postgres|postgresql):\/\/[^\s"']*/i;

// The prefix of the secret key WITH a body of at least eight characters.
const SECRET_KEY = new RegExp(`${SECRET_KEY_PREFIX}[A-Za-z0-9_-]{8,}`);

/**
 * Decodes the payload of a JWT without verifying it - the scan only has to
 * READ the role, never to trust it.
 *
 * @param {string} token
 * @returns {unknown} the parsed payload, or null when it is not a JWT
 */
function jwtPayload(token) {
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  try {
    const json = Buffer.from(parts[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    const payload = JSON.parse(json);
    return payload && typeof payload === 'object' ? payload : null;
  } catch {
    return null;
  }
}

/**
 * Collects the rules that a single text breaks.
 *
 * @param {string} text
 * @param {string[]} envSecrets the values of the environment variables
 * @returns {string[]} the names of the rules that were broken
 */
function brokenRules(text, envSecrets) {
  const broken = [];

  // a JWT whose payload carries the service-role role
  for (const token of text.split(/[\s"',;]+/)) {
    const payload = jwtPayload(token);
    if (payload && payload.role === SERVICE_ROLE_WORD) {
      broken.push('jwt-service-role');
      break;
    }
  }

  if (SECRET_KEY.test(text)) broken.push('secret-key-prefix');
  if (text.includes(SERVICE_ROLE_WORD)) broken.push('service-role-word');
  if (DATABASE_URL.test(text)) broken.push('database-url');

  for (const secret of envSecrets) {
    if (secret && text.includes(secret)) {
      broken.push('environment-secret');
      break;
    }
  }

  return broken;
}

/**
 * Every file of a directory, recursively.
 *
 * @param {string} dir
 * @returns {string[]} the paths of the files
 */
function filesOf(dir) {
  const found = [];

  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      found.push(...filesOf(path));
    } else if (statSync(path).isFile()) {
      found.push(path);
    }
  }

  return found;
}

function main() {
  const dir = process.argv[2];

  if (!dir) {
    process.stderr.write('usage: check-bundle-secrets.mjs <dir>\n');
    return 2;
  }

  const root = resolve(dir);
  let files;

  try {
    files = filesOf(root);
  } catch {
    process.stderr.write(`the directory ${dir} cannot be read\n`);
    return 1;
  }

  const envSecrets = SECRET_ENV_NAMES.map((name) => process.env[name]).filter(
    (value) => typeof value === 'string' && value.length > 8,
  );

  let failed = false;

  for (const file of files) {
    let text;

    try {
      text = readFileSync(file, 'utf8');
    } catch {
      continue;
    }

    const broken = brokenRules(text, envSecrets);

    if (broken.length > 0) {
      failed = true;
      const name = relative(root, file) || file;
      for (const rule of broken) {
        // ONLY the name of the file and the name of the rule - never the text
        process.stdout.write(`SECRET FOUND: ${name} (${rule})\n`);
      }
    }
  }

  if (failed) {
    process.stdout.write('RESULT: FAIL\n');
    return 1;
  }

  process.stdout.write('RESULT: PASS\n');
  return 0;
}

process.exit(main());
