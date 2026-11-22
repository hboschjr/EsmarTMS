import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test, type Page } from '@playwright/test';

// ---------------------------------------------------------------------------
// The end-to-end tests of UI-1.
//
// THEY RUN AGAINST THE PREVIEW, NOT IN CI: they need a real Supabase Auth
// (the build project of Supabase, synthetic data only) and the Cloudflare
// branch preview of the interface.  Tommy runs them by hand against the
// preview with the credentials of the environment.
//
// THE ENVIRONMENT - the ONLY variables that are read:
//   E2E_BASE_URL                          the address of the preview
//   E2E_<ROLE>_EMAIL / E2E_<ROLE>_PASSWORD   the test user of a role
//   with ROLE in OPERATIONS, MANAGEMENT, FINANCE, ADMINISTRATION, NOACCESS
//
// A test whose variables are missing SKIPS itself.  No credential is ever
// printed and no credential is ever written to a file.
//
// THE CONTRACT OF THE INTERFACE - the things that the tests look for:
//   * the login page is /login, with input[name="email"],
//     input[name="password"] and a button that says "Sign in";
//   * the list of the loads is /loads and it is a table: every load is a row
//     and the notes of the load are the first cell of the row;
//   * the button that closes a leg says "Deliver", the button that closes a
//     load says "Cancel";
//   * the confirm step is a dialog that shows the exact wording of Herman and
//     that has a "Yes" and a "No" button;
//   * the control that logs out says "Log out";
//   * the page that sets a new password is /reset-password;
//   * a user without a usable app_users row sees the text "No access".
//
// THE TEXTS - they are spelled out here on purpose: these tests check the
// DEPLOYED build and not a constant of the source.
//
// The wording of the confirm step is checked on the WORDING element (the one
// that the aria-labelledby of the dialog points at) and NOT on the dialog
// itself: the dialog holds the "Yes" and the "No" button that this very test
// clicks, and the text of a button is part of the text of the dialog - the
// text of the dialog can therefore never be exactly the wording of Herman.
// On the wording element toHaveText is exact, so the bytes of Herman are
// checked byte for byte here too (the unit test tests/confirm.test.ts checks
// the same bytes in the source).
// ---------------------------------------------------------------------------

const DELIVER_TEXT = 'Are you sure you would like to mark this as delivered? As this cannot be edited.';
const CANCEL_TEXT = 'Are you sure you would like to mark this as cancelled? As this cannot be edited.';
const GIT_COVER = 'GIT: load value exceeds cover';

const ROLES = ['OPERATIONS', 'MANAGEMENT', 'FINANCE', 'ADMINISTRATION', 'NOACCESS'] as const;
type Role = (typeof ROLES)[number];

function credentials(role: Role): { email: string; password: string } {
  return {
    email: process.env[`E2E_${role}_EMAIL`] ?? '',
    password: process.env[`E2E_${role}_PASSWORD`] ?? '',
  };
}

/** Skips the test when the credentials of the role are not in the environment. */
function skipWithout(role: Role): void {
  const { email, password } = credentials(role);
  test.skip(!email || !password, `E2E_${role}_EMAIL and E2E_${role}_PASSWORD are not set`);
}

/** Skips the test when the address of the preview is not in the environment. */
function skipWithoutPreview(): void {
  test.skip(!process.env.E2E_BASE_URL, 'E2E_BASE_URL is not set');
}

/** Signs a test user in. */
async function login(page: Page, role: Role): Promise<void> {
  const { email, password } = credentials(role);

  await page.goto('/login');
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole('button', { name: /sign in|log in/i }).click();
}

/** Every row of the loads list that carries the given notes. */
function rowsWith(page: Page, notes: string) {
  return page.getByRole('row', { name: new RegExp(notes) });
}

/**
 * The row of the load that is still open.  The seed of the browser tests may
 * have been applied more than once, so there may be more than one row with the
 * same notes - the test takes the one that was not closed yet.
 */
async function openRow(page: Page, notes: string) {
  const rows = rowsWith(page, notes);
  const count = await rows.count();

  for (let index = 0; index < count; index += 1) {
    const row = rows.nth(index);
    const text = (await row.innerText()).toLowerCase();

    if (!text.includes('delivered') && !text.includes('cancelled')) {
      return row;
    }
  }

  return rows.first();
}

/** The confirm dialog of the interface. */
function confirmDialog(page: Page) {
  return page.getByRole('dialog');
}

/** The wording element of the confirm dialog - the one the dialog is labelled by. */
function confirmWording(page: Page) {
  return page.locator('#confirm-wording');
}

// ---------------------------------------------------------------------------
// the roles and the screens
// ---------------------------------------------------------------------------

test.describe('the roles', () => {
  test.beforeEach(() => {
    skipWithoutPreview();
  });

  for (const role of ROLES) {
    test(`${role} signs in and lands on the loads`, async ({ page }) => {
      skipWithout(role);

      if (role === 'NOACCESS') {
        // a user without a usable app_users row lands on the no-access page
        await login(page, role);
        await expect(page.getByText(/no access/i)).toBeVisible();
        return;
      }

      await login(page, role);
      await page.waitForURL(/\/loads/);

      await expect(page.getByRole('row', { name: /E2E / }).first()).toBeVisible();
    });
  }

  test('a user without a usable app_users row sees no access and no data', async ({ page }) => {
    skipWithout('NOACCESS');

    await login(page, 'NOACCESS');

    await expect(page.getByText(/no access/i)).toBeVisible();
    await expect(page.getByRole('row', { name: /E2E / })).toHaveCount(0);
  });

  test('the log out returns to the login page', async ({ page }) => {
    skipWithout('OPERATIONS');

    await login(page, 'OPERATIONS');
    await page.waitForURL(/\/loads/);

    await page.getByRole('button', { name: /log ?out/i }).click();

    await expect(page).toHaveURL(/\/login/);
  });

  test('the reset-password page exists', async ({ page }) => {
    const response = await page.goto('/reset-password');

    expect(response?.status()).toBeLessThan(400);
    await expect(page.locator('input[name="password"]')).toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// the buttons that close
// ---------------------------------------------------------------------------

test.describe('the close buttons', () => {
  test.beforeEach(() => {
    skipWithoutPreview();
  });

  for (const role of ['FINANCE', 'ADMINISTRATION'] as const) {
    test(`${role} sees no close button`, async ({ page }) => {
      skipWithout(role);

      await login(page, role);
      await page.waitForURL(/\/loads/);

      await expect(page.getByRole('button', { name: /^deliver$/i })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^cancel$/i })).toHaveCount(0);
    });
  }
});

// ---------------------------------------------------------------------------
// the closing of a leg
// ---------------------------------------------------------------------------

test.describe('the delivery of a leg', () => {
  test.beforeEach(() => {
    skipWithoutPreview();
  });

  test('the dialog shows the exact wording and No changes nothing', async ({ page }) => {
    skipWithout('OPERATIONS');

    await login(page, 'OPERATIONS');
    await page.waitForURL(/\/loads/);

    const row = await openRow(page, 'E2E deliver');
    await row.getByRole('button', { name: /^deliver$/i }).click();

    const dialog = confirmDialog(page);
    await expect(dialog).toBeVisible();
    await expect(confirmWording(page)).toHaveText(DELIVER_TEXT);

    await dialog.getByRole('button', { name: /^no$/i }).click();
    await expect(dialog).toBeHidden();

    await page.reload();
    const after = await openRow(page, 'E2E deliver');
    await expect(after).not.toContainText(/delivered/i);
  });

  test('Yes closes the leg and it stays closed after a reload', async ({ page }) => {
    skipWithout('OPERATIONS');

    await login(page, 'OPERATIONS');
    await page.waitForURL(/\/loads/);

    const row = await openRow(page, 'E2E deliver');
    await row.getByRole('button', { name: /^deliver$/i }).click();

    const dialog = confirmDialog(page);
    await expect(confirmWording(page)).toHaveText(DELIVER_TEXT);
    await dialog.getByRole('button', { name: /^yes$/i }).click();
    await expect(dialog).toBeHidden();

    await page.reload();
    const after = await openRow(page, 'E2E deliver');
    await expect(after).toContainText(/delivered/i);
  });
});

// ---------------------------------------------------------------------------
// the closing of a load
// ---------------------------------------------------------------------------

test.describe('the cancellation of a load', () => {
  test.beforeEach(() => {
    skipWithoutPreview();
  });

  test('the dialog shows the exact wording of the cancellation', async ({ page }) => {
    skipWithout('OPERATIONS');

    await login(page, 'OPERATIONS');
    await page.waitForURL(/\/loads/);

    const row = await openRow(page, 'E2E cancel');
    await row.getByRole('button', { name: /^cancel$/i }).click();

    const dialog = confirmDialog(page);
    await expect(dialog).toBeVisible();
    await expect(confirmWording(page)).toHaveText(CANCEL_TEXT);

    await dialog.getByRole('button', { name: /^no$/i }).click();
    await expect(dialog).toBeHidden();
  });
});

// ---------------------------------------------------------------------------
// the refusal of the database
// ---------------------------------------------------------------------------

test.describe('the refusal of the GIT invariant', () => {
  test.beforeEach(() => {
    skipWithoutPreview();
  });

  test('the message of the server is shown unchanged', async ({ page }) => {
    skipWithout('OPERATIONS');

    await login(page, 'OPERATIONS');
    await page.waitForURL(/\/loads/);

    const row = await openRow(page, 'E2E git-block');
    await row.getByRole('button', { name: /^deliver$/i }).click();

    const dialog = confirmDialog(page);
    await dialog.getByRole('button', { name: /^yes$/i }).click();
    await expect(dialog).toBeHidden();

    await expect(page.getByText(GIT_COVER, { exact: true })).toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// the headers of the preview - the STATIC step
// ---------------------------------------------------------------------------

test.describe('the built bundle', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');

  test('the built _headers holds the CSP and the noindex of the crawler', () => {
    const headers = readFileSync(join(root, 'dist', '_headers'), 'utf8');

    expect(headers).toContain('Content-Security-Policy:');
    expect(headers).toContain("default-src 'self'");
    expect(headers).toContain("script-src 'self'");
    expect(headers).toContain("object-src 'none'");
    expect(headers).toContain("frame-ancestors 'none'");
    expect(headers).toContain("base-uri 'self'");
    expect(headers).toContain("form-action 'self'");
    expect(headers).toContain('X-Robots-Tag: noindex, nofollow');
    expect(headers).toContain('X-Content-Type-Options: nosniff');
    expect(headers).toContain('Referrer-Policy: no-referrer');
    expect(headers).not.toContain('__SUPABASE_ORIGIN__');
    expect(headers).not.toContain('*.supabase.co');
  });

  test('the built page tells the crawler to stay away', () => {
    const html = readFileSync(join(root, 'dist', 'index.html'), 'utf8');

    expect(html).toContain('<meta name="robots" content="noindex, nofollow">');
  });
});

test.describe('the headers of the preview', () => {
  test.beforeEach(() => {
    skipWithoutPreview();
  });

  test('the answer carries the noindex of the crawler and a CSP', async ({ page }) => {
    const response = await page.goto('/loads');
    const headers = response?.headers() ?? {};

    expect(headers['x-robots-tag']).toBe('noindex, nofollow');
    expect(headers['content-security-policy']).toBeTruthy();
  });
});
