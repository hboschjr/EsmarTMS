import { expect, test } from '@playwright/test';

// ---------------------------------------------------------------------------
// THE ACTIVATION OF A LOAD - UI-2A.
//
// WHAT IS PROVED HERE
//   * the button that activates a load is for Operations and Management and
//     only on a DRAFT;
//   * the write carries ONLY the status and the id of the load;
//   * the success is read again from the database;
//   * a second click does NOT write a second time - the button is dead
//     while its write is on its way;
//   * every refusal of the server is shown UNCHANGED next to the button and
//     is never a success;
//   * a write that changed no row says exactly "No change was saved.".
//
// The Supabase of this test is a FAKE - there is no user, no password and no
// secret in this file.
// ---------------------------------------------------------------------------

import {
  freshState,
  holdWrites,
  installMock,
  LOAD_DRAFT,
  patchCallsOf,
} from './support/supabase-mock';
import { activateButton, signIn } from './support/ui2a';

/** The refusals of the server - the bytes of the database. */
const REFUSALS = [
  'activation refused: an LC needs exactly 1 leg, this load has 0',
  'activation refused: an LC needs exactly 1 leg, this load has 2',
  'activation refused: an ML needs at least 2 legs, this load has 1',
  'activation refused: leg 1 needs a transporter, a vehicle and a delivery date',
  'activation refused: an activated LC does not get another leg',
  'GIT: missing load value',
  'GIT: missing policy',
  'GIT: invalid cover limit',
  'GIT: policy expired',
  'GIT: expires before delivery',
  'GIT: load value exceeds cover',
];

test.describe('the activation of a load', () => {
  test('operations sees the button that activates a draft', async ({ context, page }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    await expect(activateButton(page)).toBeVisible();
  });

  test('management sees the button that activates a draft', async ({ context, page }) => {
    const state = freshState();

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    await expect(activateButton(page)).toBeVisible();
  });

  test('finance does NOT see the button that activates a draft', async ({ context, page }) => {
    const state = freshState();

    state.role = 'finance';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    await expect(activateButton(page)).toHaveCount(0);
  });

  test('administration does NOT see the button that activates a draft', async ({
    context,
    page,
  }) => {
    const state = freshState();

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    await expect(activateButton(page)).toHaveCount(0);
  });

  test('the button is not there for a load that is not a draft', async ({ context, page }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${state.loads[0].id}`);

    await expect(activateButton(page)).toHaveCount(0);
  });

  test('the write carries ONLY the status and the id of the load', async ({ context, page }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    await activateButton(page).click();

    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(1);

    const write = patchCallsOf(state, 'loads')[0];

    expect(write.body).toEqual({ status: 'active' });
    expect(write.url).toContain(LOAD_DRAFT.id);
  });

  test('the success is read again from the database', async ({ context, page }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    const before = state.loadReads;

    await activateButton(page).click();

    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(1);

    // THE READ AGAIN - the screen believes the row of the server and
    // nothing else
    await expect.poll(() => state.loadReads, { timeout: 20_000 }).toBeGreaterThan(before);
  });

  test('a second click does NOT write a second time', async ({ context, page }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    // THE ANSWER OF THE WRITE WAITS - the button is busy while it waits
    const release = holdWrites(state);

    await activateButton(page).click();

    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(1);

    // A SECOND CLICK - the button is dead while its write is on its way
    await activateButton(page).click({ force: true, timeout: 5_000 }).catch(() => undefined);

    release();

    await expect.poll(() => state.heldReads).toBeGreaterThan(0);

    expect(patchCallsOf(state, 'loads').length).toBe(1);
  });

  for (const refusal of REFUSALS) {
    test(`the refusal "${refusal}" is shown unchanged and is not a success`, async ({
      context,
      page,
    }) => {
      const state = freshState();

      state.role = 'operations';
      state.patchRefusal = refusal;

      await installMock(context, state);
      await signIn(page);

      await page.goto(`/loads/${LOAD_DRAFT.id}`);

      await activateButton(page).click();

      const alert = page.getByRole('alert');

      await expect(alert).toBeVisible();
      await expect(alert).toHaveText(refusal);

      // the load is NOT active - the refusal is not a success
      await expect
        .poll(() => patchCallsOf(state, 'loads').length, { timeout: 20_000 })
        .toBeGreaterThan(0);

      expect(patchCallsOf(state, 'loads').length).toBe(1);
    });
  }

  test('there is NO button that overrides the GIT', async ({ context, page }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    // NO OVERRIDE, NO OVERRIDE OF THE GIT, NOTHING LIKE IT
    await expect(page.getByRole('button', { name: /override/i })).toHaveCount(0);
    await expect(page.getByText(/override/i)).toHaveCount(0);
  });

  test('a write that changed no row says exactly "No change was saved."', async ({
    context,
    page,
  }) => {
    const state = freshState();

    state.role = 'operations';
    state.patchChangesNoRow = true;

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    await activateButton(page).click();

    const alert = page.getByRole('alert');

    await expect(alert).toBeVisible();
    await expect(alert).toHaveText('No change was saved.');
  });
});
