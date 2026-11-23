import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

const script = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'check-bundle-secrets.mjs');

const made: string[] = [];

afterEach(() => {
  for (const dir of made.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** A fresh directory with the given files in it. */
function fixture(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'tms-bundle-scan-'));
  made.push(dir);

  for (const [name, text] of Object.entries(files)) {
    const path = join(dir, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text, 'utf8');
  }

  return dir;
}

/** Runs the scan and returns its exit code and its output. */
function scan(dir: string): { code: number; output: string } {
  try {
    const stdout = execFileSync(process.execPath, [script, dir], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { code: 0, output: String(stdout) };
  } catch (error) {
    const failure = error as { status?: number; stdout?: string; stderr?: string };
    return {
      code: failure.status ?? 1,
      output: `${failure.stdout ?? ''}${failure.stderr ?? ''}`,
    };
  }
}

function b64url(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64url');
}

/** A JWT whose payload carries the service-role role - a FAKE one. */
function fakeServiceJwt(): string {
  const head = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify({ role: 'service_role', iss: 'supabase' }));
  return `${head}.${body}.signature-not-real`;
}

describe('the quiet scan - a bundle that is clean', () => {
  it('passes a bundle that holds the public values only', () => {
    const dir = fixture({
      'index.html': '<html><body>hello</body></html>',
      'assets/app.js': 'const url = "https://example.supabase.co"; const key = "public-anon-test";',
    });

    const result = scan(dir);

    expect(result.code).toBe(0);
    expect(result.output).not.toContain('SECRET FOUND');
  });

  it('fails when the directory does not exist', () => {
    const result = scan(join(tmpdir(), 'tms-bundle-scan-does-not-exist-12345'));

    expect(result.code).not.toBe(0);
  });
});

describe('the quiet scan - a bundle that holds a secret', () => {
  it('finds a JWT whose payload carries the service-role role', () => {
    const dir = fixture({ 'assets/app.js': `const key = "${fakeServiceJwt()}";` });

    const result = scan(dir);

    expect(result.code).toBe(1);
    expect(result.output).toContain('app.js');
    expect(result.output).toContain('jwt-service-role');
  });

  it('finds the secret-key prefix', () => {
    const dir = fixture({ 'assets/app.js': 'const key = "sb_secret_not-a-real-key";' });

    const result = scan(dir);

    expect(result.code).toBe(1);
    expect(result.output).toContain('app.js');
    expect(result.output).toContain('secret-key-prefix');
  });

  it('finds the plain text of the service-role role', () => {
    const dir = fixture({ 'assets/app.js': 'const role = "service_role";' });

    const result = scan(dir);

    expect(result.code).toBe(1);
    expect(result.output).toContain('app.js');
    expect(result.output).toContain('service-role-word');
  });

  it('finds a database URL', () => {
    const dir = fixture({ 'assets/app.js': 'const url = "postgres://user:pw@db.example:5432/tms";' });

    const result = scan(dir);

    expect(result.code).toBe(1);
    expect(result.output).toContain('app.js');
    expect(result.output).toContain('database-url');
  });

  it('looks into the sub directories', () => {
    const dir = fixture({ 'assets/chunks/app-1234.js': 'const url = "postgresql://db.example/tms";' });

    const result = scan(dir);

    expect(result.code).toBe(1);
    expect(result.output).toContain('app-1234.js');
    expect(result.output).toContain('database-url');
  });
});

describe('the quiet scan - the prefix of the secret key', () => {
  // The prefix on its own is NOT a key: the SDK of Supabase carries the bare
  // literal "sb_secret_" in its own code - it is the check of the SDK for the
  // new format of the API keys.  The scan must let that bare prefix pass.
  it('passes a bundle that holds the bare prefix and no key body', () => {
    const dir = fixture({ 'assets/app.js': 'const check = "sb_secret_";' });

    const result = scan(dir);

    expect(result.code).toBe(0);
    expect(result.output).not.toContain('SECRET FOUND');
  });

  // A key is the prefix and a body: the scan must still catch it.
  it('finds a secret key with a body of 32 characters', () => {
    const body = 'Ab3_-'.repeat(6) + 'Ab';
    expect(body).toHaveLength(32);

    const dir = fixture({ 'assets/app.js': `const key = "sb_secret_${body}";` });

    const result = scan(dir);

    expect(result.code).toBe(1);
    expect(result.output).toContain('app.js');
    expect(result.output).toContain('secret-key-prefix');
  });
});

describe('the quiet scan - the value of an environment variable', () => {
  const names = ['SUPABASE_SERVICE_ROLE_KEY', 'ESMAR_TMS_SUPABASE_SERVICE_ROLE_KEY', 'ESMAR_TMS_SUPABASE_DB_URL'];

  for (const name of names) {
    it(`finds the value of ${name}`, () => {
      const value = 'a-fake-value-that-is-not-a-secret-1234';
      const before = process.env[name];
      process.env[name] = value;

      try {
        const dir = fixture({ 'assets/app.js': `const key = "${value}";` });
        const result = scan(dir);

        expect(result.code).toBe(1);
        expect(result.output).toContain('app.js');
        expect(result.output).toContain('environment-secret');
      } finally {
        if (before === undefined) {
          delete process.env[name];
        } else {
          process.env[name] = before;
        }
      }
    });
  }

  it('ignores a value that is too short to be a secret', () => {
    const name = 'SUPABASE_SERVICE_ROLE_KEY';
    const before = process.env[name];
    process.env[name] = 'short';

    try {
      const dir = fixture({ 'assets/app.js': 'const key = "short";' });
      const result = scan(dir);

      expect(result.code).toBe(0);
    } finally {
      if (before === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = before;
      }
    }
  });
});

describe('the quiet scan - the output stays quiet', () => {
  it('never prints the text that it found', () => {
    const serviceJwt = fakeServiceJwt();
    const dir = fixture({
      'assets/app.js': `const a = "${serviceJwt}"; const b = "sb_secret_not-a-real-key"; const c = "postgres://db.example/tms";`,
    });

    const result = scan(dir);

    expect(result.code).toBe(1);
    expect(result.output).not.toContain(serviceJwt);
    expect(result.output).not.toContain('sb_secret');
    expect(result.output).not.toContain('postgres://');
    expect(result.output).not.toContain('service_role');
  });

  it('prints the name of the file and the name of the rule only', () => {
    const dir = fixture({ 'assets/app.js': 'const role = "service_role";' });

    const result = scan(dir);

    expect(result.output).toContain('app.js');
    expect(result.output).toContain('service-role-word');
    expect(result.output.split('\n').filter((line) => line.startsWith('SECRET FOUND')).length).toBeGreaterThan(0);
  });
});
