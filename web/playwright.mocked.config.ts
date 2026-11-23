import { defineConfig, devices } from '@playwright/test';

// ---------------------------------------------------------------------------
// The MOCKED browser tests of UI-1.
//
// THEY RUN ANYWHERE: on the machine of Tommy, in CI and on the machine of
// Dennis.  They need no test user, no password, no project of Supabase and no
// secret of any kind - the Supabase of every test is a FAKE that is written
// in e2e/mocked/support/supabase-mock.ts and that answers in the browser.
//
// THE BUILD
//   The web server of the tests builds the interface with the three FAKE
//   public values and serves it with vite preview:
//     VITE_SUPABASE_URL=https://example.supabase.co
//     VITE_SUPABASE_ANON_KEY=public-anon-test
//     VITE_SITE_URL=http://localhost:4173
//   The anon key is the public one by design and the value here is a word -
//   there is no key in this file.
//
// THE COMMAND
//   npm run e2e:mocked
// ---------------------------------------------------------------------------

const baseURL = 'http://localhost:4173';

export default defineConfig({
  testDir: './e2e/mocked',
  testMatch: /.*\.spec\.ts/,
  // The tests of the idle logout walk through the clock of the browser and
  // the tests of the closing change the rows of the fake - they run one
  // after the other.
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: {
    baseURL,
    // No trace, no screenshot and no video: they would hold the rows of the
    // fake in the artefacts.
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
  webServer: {
    command: 'npx vite build && npx vite preview --port 4173 --strictPort',
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    stdout: 'pipe',
    stderr: 'pipe',
    env: {
      VITE_SUPABASE_URL: 'https://example.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'public-anon-test',
      VITE_SITE_URL: baseURL,
    },
  },
});
