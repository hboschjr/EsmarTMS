import { expect, test, type Page } from '@playwright/test';

// ---------------------------------------------------------------------------
// N1 of the review of Dennis (round 2) - THE RESULT OF A CLOSE AFTER A RENDER.
//
// THE BUG
//   handleClose in src/main.ts takes the stamp of the render BEFORE the write
//   and closeRecord waits for the pop-up and then for the write.  When a
//   render happens in that time - and a render happens on its own, without
//   the user doing anything - the stamp is old, handleClose returns early,
//   and the answer of the server is DROPPED:
//     * a refusal of the GIT invariant is not shown at all;
//     * a delivered load still shows as active with its buttons;
//     * a write that changed no row does not say "No change was saved.".
//
// THE RENDERS THAT COME ON THEIR OWN
//   * the switch of the tab: supabase-js listens for "visibilitychange" and
//     recovers the session (_recoverAndRefresh), which emits SIGNED_IN - and
//     the interface renders on every event of the session;
//   * the refresh of the token: the SDK refreshes a session that is about to
//     expire, and the refresh emits an event of the session too.
//
// THE TESTS
//   Every test proves that the render really happened: the number of the
//   reads of the list of the loads rises (the list is read again by every
//   render) - and C2 proves that the refresh of the token really happened.
// ---------------------------------------------------------------------------

import {
  freshState,
  installMock,
  loadRows,
  rowWithNotes,
  signIn,
  writeSession,
  type MockState,
} from './support/supabase-mock';

/** The wording of a write that changed no row. */
const NO_CHANGE = 'No change was saved.';

/** The refusal of the GIT invariant - the bytes of the server. */
const GIT_COVER = 'GIT: load value exceeds cover';

/**
 * The pop-up of the delivery of the load of the tests.
 *
 * @param page the page of the browser
 */
async function openDeliverPopUp(page: Page): Promise<void> {
  const row = rowWithNotes(page, 'E2E mocked load').first();

  await expect(row).toBeVisible();
  await row.getByRole('button', { name: /^deliver$/i }).click();

  await expect(page.getByRole('dialog')).toBeVisible();
}

/**
 * Switches the tab away and back - the tab switch that supabase-js listens
 * for.
 *
 * The state of the visibility of the document is overridden and the event of
 * the SDK is dispatched on the document; the event bubbles to the window,
 * where the SDK listens for it.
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

/**
 * Waits for a render - the list of the loads is read again by every render.
 *
 * @param state  the state of the fake
 * @param before the number of the reads before the render
 */
async function waitForRender(state: MockState, before: number): Promise<void> {
  await expect.poll(() => state.loadReads, { timeout: 20_000 }).toBeGreaterThan(before);
}

test.describe('the result of a close after a render', () => {
  test('C3: a zero-row answer after a tab switch still shows "No change was saved."', async ({
    context,
    page,
  }) => {
    const state = freshState();

    // the server answers the PATCH with 200 and with no row at all
    state.patchChangesNoRow = true;

    await installMock(context, state);

    await signIn(page);
    await expect(loadRows(page).first()).toBeVisible();

    await openDeliverPopUp(page);

    // the render happens while the pop-up is open
    const before = state.loadReads;

    await switchTab(page);
    await waitForRender(state, before);

    await page.getByRole('dialog').getByRole('button', { name: /^yes$/i }).click();

    // the message of the write that changed no row must be in the row
    const row = rowWithNotes(page, 'E2E mocked load').first();

    await expect(row.getByRole('alert')).toHaveText(NO_CHANGE);
  });

  test('C4: a GIT refusal after a tab switch is still shown unchanged', async ({
    context,
    page,
  }) => {
    const state = freshState();

    // the server refuses the write with the refusal of the GIT invariant
    state.patchRefusal = GIT_COVER;

    await installMock(context, state);

    await signIn(page);
    await expect(loadRows(page).first()).toBeVisible();

    await openDeliverPopUp(page);

    // the render happens while the pop-up is open
    const before = state.loadReads;

    await switchTab(page);
    await waitForRender(state, before);

    await page.getByRole('dialog').getByRole('button', { name: /^yes$/i }).click();

    // the refusal of the server must be shown UNCHANGED, next to the record
    const row = rowWithNotes(page, 'E2E mocked load').first();

    await expect(row.getByRole('alert')).toHaveText(GIT_COVER);
  });

  test('C5: a delivery after a tab switch shows the load as delivered', async ({
    context,
    page,
  }) => {
    const state = freshState();

    await installMock(context, state);

    await signIn(page);
    await expect(loadRows(page).first()).toBeVisible();

    await openDeliverPopUp(page);

    // the render happens while the pop-up is open
    const before = state.loadReads;

    await switchTab(page);
    await waitForRender(state, before);

    await page.getByRole('dialog').getByRole('button', { name: /^yes$/i }).click();

    // the interface reads the record again from the server: the row shows the
    // new status and it carries no button of the closing any more
    const row = rowWithNotes(page, 'E2E mocked load').first();

    await expect(row).toContainText(/delivered/i);
    await expect(row.getByRole('button', { name: /^deliver$/i })).toHaveCount(0);
    await expect(row.getByRole('button', { name: /^cancel$/i })).toHaveCount(0);
  });

  test('C2: a zero-row answer after a real token refresh still shows "No change was saved."', async ({
    context,
    page,
  }) => {
    const state = freshState();

    // the server answers the PATCH with 200 and with no row at all
    state.patchChangesNoRow = true;

    await installMock(context, state);

    await page.clock.install();

    await signIn(page);
    await expect(loadRows(page).first()).toBeVisible();

    await openDeliverPopUp(page);

    // The session of the fake user expires in two minutes: the SDK refreshes
    // a session that is about to expire, and the refresh emits an event of
    // the session - and the interface renders on every event of the session.
    await writeSession(page, 120);

    // the refresh happens while the pop-up is open
    const before = state.loadReads;

    await page.clock.fastForward(60 * 1000);

    // the SDK really refreshed the token
    await expect.poll(() => state.refreshCalls.length, { timeout: 20_000 }).toBeGreaterThan(0);

    // and the refresh really rendered the interface
    await waitForRender(state, before);

    await page.getByRole('dialog').getByRole('button', { name: /^yes$/i }).click();

    // the message of the write that changed no row must be in the row
    const row = rowWithNotes(page, 'E2E mocked load').first();

    await expect(row.getByRole('alert')).toHaveText(NO_CHANGE);
  });
});
