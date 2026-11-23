import { expect, test, type Page } from '@playwright/test';

// ---------------------------------------------------------------------------
// KM1 of the review of Dennis (round 3) - THE REDRAW OF THE LIST OF THE LOADS.
//
// THE BUG
//   paint() does not paint a page that is ALREADY on the screen: it compares
//   the HTML of the page that is there with the HTML of the page that is
//   about to be painted, and an identical page is left alone.  That is what
//   keeps the words of a user who types into the form of the sign in.
//
//   The rows of the list of the loads carry NO id: two loads with the same
//   notes, the same loadcon, the same kind, the same status and the same
//   value have the SAME HTML.  When the database changed between two renders
//   - a load that was closed and a new load with the same text - the HTML of
//   the list did not change, the page was NOT painted again, and the buttons
//   on the screen kept the OLD id: the Deliver of the row closed a load that
//   was not the load of that row any more.
//
//   This is a REAL case with SYNTHETIC data: both loads are ordinary rows of
//   the table of the loads and both of them may be closed.
//
//   BUT THE FIXTURE IS NOT VALID PRODUCTION DATA: the two loads share the
//   loadcon 'E2E-SAME-0001' and the loadcon of a load is UNIQUE.  The
//   duplication is DELIBERATE and it is the point of the test: the rows of
//   the list carry no id, so two loads with the very same loadcon, notes,
//   kind, status and value have the very same HTML - and the bug (a list
//   that is not painted again, because the HTML did not change) needs two
//   loads whose text is IDENTICAL.  The test stays as it is.
//
// THE TEST
//   The list is painted with one load, the database swaps that load for
//   another one with the very same text, and a render happens on its own (the
//   switch of the tab).  The page must be painted again - and the Deliver of
//   the row must close the load that is on the screen now.
//
// The Supabase of this test is a FAKE - there is no user, no password and no
// secret in this file.
// ---------------------------------------------------------------------------

import {
  freshState,
  installMock,
  patchCallsOf,
  rowWithNotes,
  USER_EMAIL,
  USER_PASSWORD,
  type MockLoad,
} from './support/supabase-mock';

/**
 * The load that the list shows first - the id is the one of the OLD load.
 */
const LOAD_A: MockLoad = {
  id: 'aaaaaaaa-0000-4000-8000-000000000001',
  loadcon: 'E2E-SAME-0001',
  kind: 'LC',
  status: 'active',
  notes: 'E2E the very same text',
  load_value_zar: 400000,
};

/**
 * The load that takes its place - the same text and another id.
 */
const LOAD_B: MockLoad = {
  id: 'bbbbbbbb-0000-4000-8000-000000000002',
  loadcon: 'E2E-SAME-0001',
  kind: 'LC',
  status: 'active',
  notes: 'E2E the very same text',
  load_value_zar: 400000,
};

/**
 * Switches the tab away and back - the tab switch that supabase-js listens
 * for, and that renders the interface without the user doing anything.
 *
 * @param page the page of the browser
 */
async function switchTab(page: Page): Promise<void> {
  await page.evaluate(() => {
    const set = (value: 'hidden' | 'visible'): void => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: (): string => value,
      });

      Object.defineProperty(document, 'hidden', {
        configurable: true,
        get: (): boolean => value === 'hidden',
      });

      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    };

    set('hidden');
    set('visible');
  });
}

test.describe('the redraw of the list of the loads', () => {
  test('KM1: a redraw of the loads list with other records replaces the page', async ({
    context,
    page,
  }) => {
    const state = freshState();

    // the list holds the OLD load
    state.loads = [{ ...LOAD_A }];

    await installMock(context, state);

    await page.goto('/login');
    await page.locator('input[name="email"]').fill(USER_EMAIL);
    await page.locator('input[name="password"]').fill(USER_PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page).toHaveURL(/\/loads/);
    await expect(page.getByRole('row').filter({ hasText: 'E2E-SAME-0001' }).first()).toBeVisible();

    // THE DATABASE CHANGED - the load of the row is another load now, with
    // the very same text
    state.loads = [{ ...LOAD_B }];

    // A RENDER HAPPENS ON ITS OWN - the switch of the tab
    const before = state.loadReads;

    await switchTab(page);

    await expect
      .poll(() => state.loadReads, { timeout: 20_000 })
      .toBeGreaterThan(before);

    // the row of the screen is the row of the database now
    const row = rowWithNotes(page, 'E2E the very same text').first();

    await expect(row).toBeVisible();

    // THE DELIVER OF THE ROW CLOSES THE LOAD OF THE ROW
    await row.getByRole('button', { name: /^deliver$/i }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: /^yes$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'loads').length, { timeout: 20_000 }).toBeGreaterThan(0);

    const writes = patchCallsOf(state, 'loads');

    // THE WRITE MUST CARRY THE ID OF THE LOAD THAT IS ON THE SCREEN
    expect(writes[0].url, 'the write closed the load that was on the screen before').toContain(
      LOAD_B.id,
    );
    expect(writes[0].url).not.toContain(LOAD_A.id);
  });
});
