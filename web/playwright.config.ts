import { defineConfig, devices } from '@playwright/test';

// The end-to-end tests run against the Cloudflare branch preview of the TMS
// interface and against the Supabase BUILD project (synthetic data only).
//
// The address of the preview comes from E2E_BASE_URL and the credentials of
// the test users come from E2E_<ROLE>_EMAIL / E2E_<ROLE>_PASSWORD.  Nothing
// is read from a file and no credential is ever printed: a test whose
// environment variable is missing SKIPS itself.
const baseURL = process.env.E2E_BASE_URL;

export default defineConfig({
  testDir: './e2e',
  testMatch: /.*\.spec\.ts/,
  // The MOCKED tests (e2e/mocked) run against a fake Supabase and against
  // their own preview - they have their own configuration
  // (playwright.mocked.config.ts) and they never run against the preview of
  // the branch.
  testIgnore: '**/mocked/**',
  // The tests share one synthetic dataset and they close rows, so they run
  // one after the other.
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: {
    baseURL,
    // No trace, no screenshot and no video: they would hold the data of the
    // build project (and a password of a test user) in the artefacts.
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
