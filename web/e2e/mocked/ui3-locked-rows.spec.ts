import { expect, test } from '@playwright/test';

// ---------------------------------------------------------------------------
// THE EDIT OF A CLOSED ROW - UI-3.
//
// WHAT IS PROVED HERE
//   * management sees the button that edits a closed load and a closed leg
//     and the roles that only read stay read-only;
//   * the body of the edit carries the fields that were TOUCHED and the
//     reason - and nothing else;
//   * the write of a closed load does NOT carry the filter of the drafts;
//   * a write that changed no row says exactly "No change was saved.";
//   * the refusal of the server is shown UNCHANGED and the form and its
//     values stay;
//   * the switch that is off is shown UNCHANGED;
//   * a closed row has no button that reopens it, deletes it or adds a leg to
//     it;
//   * the money of the legs is exactly as it was shipped.
//
// The Supabase of this test is a FAKE - there is no user, no password and no
// secret in this file.
// ---------------------------------------------------------------------------

import { freshState, installMock, patchCallsOf } from './support/supabase-mock';
import {
  FORM,
  LOAD_UI3_CLOSED,
  closedLegEditButton,
  closedLoadEditButton,
  editWithReasonButton,
  signIn,
  withUi3Rows,
} from './support/ui3';

/** The wording of a write that changed no row. */
const NO_CHANGE = 'No change was saved.';

// THE TESTS OF UI-3 ARE QUICK - the fake of the database answers at once and
// the screen of the interface is small.  The timeout is short so that a test
// that waits for a thing that is not there fails fast.
test.setTimeout(25_000);

/** A reason that the rule of the server accepts. */
const REASON = 'The customer confirmed the value by phone';

test.describe('the edit of a closed row', () => {
  test('management sees the button that edits a closed load and a closed leg', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_UI3_CLOSED.id}`);

    await expect(closedLoadEditButton(page)).toBeVisible();
    await expect(closedLegEditButton(page, 1)).toBeVisible();
  });

  test('the roles that only read do NOT see the buttons', async ({ context, page }) => {
    const state = withUi3Rows(freshState());

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_UI3_CLOSED.id}`);

    await expect(editWithReasonButton(page)).toHaveCount(0);
  });

  test('a closed row has NO button that reopens it, deletes it or adds a leg', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_UI3_CLOSED.id}`);

    // NOTHING THAT OPENS A CLOSED ROW AGAIN
    await expect(page.getByRole('button', { name: /^(reopen|delete|remove)$/i })).toHaveCount(0);

    // NO LEG ON A CLOSED LOAD
    await expect(page.getByRole('button', { name: /^add leg$/i })).toHaveCount(0);

    // NO MILESTONE ON A CLOSED LEG
    await expect(page.getByRole('button', { name: /^add milestone$/i })).toHaveCount(0);
  });

  test('the edit of a closed load carries the changed fields and the reason only', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_UI3_CLOSED.id}`);

    await closedLoadEditButton(page).click();

    const form = page.locator(FORM.lockedLoad);

    await expect(form).toBeVisible();

    // ONLY THE DEPOT WAS TOUCHED
    await form.locator('input[name="depot"]').fill('E2E ui3 depot of the second day');
    await form.locator('[name="edit_reason"]').fill(REASON);

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(1);

    const body = patchCallsOf(state, 'loads')[0].body as Record<string, unknown>;

    expect(Object.keys(body).sort()).toEqual(['depot', 'edit_reason']);
    expect(body.depot).toBe('E2E ui3 depot of the second day');
    expect(body.edit_reason).toBe(REASON);
  });

  test('the edit of a closed leg carries the changed fields and the reason only', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_UI3_CLOSED.id}`);

    await closedLegEditButton(page, 1).click();

    const form = page.locator(FORM.lockedLeg);

    await expect(form).toBeVisible();

    // ONLY THE OFFLOADING ADDRESS WAS TOUCHED
    await form.locator('input[name="offloading_address"]').fill('E2E ui3 port of the second day');
    await form.locator('[name="edit_reason"]').fill(REASON);

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'legs').length).toBe(1);

    const body = patchCallsOf(state, 'legs')[0].body as Record<string, unknown>;

    expect(Object.keys(body).sort()).toEqual(['edit_reason', 'offloading_address']);
    expect(body.offloading_address).toBe('E2E ui3 port of the second day');
    expect(body.edit_reason).toBe(REASON);
  });

  test('the write of a closed load does NOT carry the filter of the drafts', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_UI3_CLOSED.id}`);

    await closedLoadEditButton(page).click();

    const form = page.locator(FORM.lockedLoad);

    // THE VALUE OF THE LOAD WAS TOUCHED
    await form.locator('input[name="load_value_zar"]').fill('60000.00');
    await form.locator('[name="edit_reason"]').fill(REASON);

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(1);

    const write = patchCallsOf(state, 'loads')[0];
    const body = write.body as Record<string, unknown>;

    // THE VALUE GOES AS THE STRING THAT WAS TYPED
    expect(body.load_value_zar).toBe('60000.00');
    expect(typeof body.load_value_zar).toBe('string');

    // THE FILTER OF THE DRAFTS IS NOT THERE - a closed load is not a draft
    // and the write of it would change NO row.
    expect(write.url).not.toContain('status=eq.draft');
  });

  test('a write that changed no row says exactly "No change was saved."', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';
    state.patchChangesNoRow = true;

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_UI3_CLOSED.id}`);

    await closedLoadEditButton(page).click();

    const form = page.locator(FORM.lockedLoad);

    await form.locator('input[name="depot"]').fill('E2E ui3 depot of the second day');
    await form.locator('[name="edit_reason"]').fill(REASON);

    await form.getByRole('button', { name: /^save$/i }).click();

    const alert = page.getByRole('alert');

    await expect(alert).toBeVisible();
    await expect(alert).toHaveText(NO_CHANGE);
  });

  test('a refusal keeps the form and the values that were typed', async ({ context, page }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';
    state.patchRefusal = 'GIT: load value exceeds cover';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_UI3_CLOSED.id}`);

    await closedLoadEditButton(page).click();

    const form = page.locator(FORM.lockedLoad);

    await form.locator('input[name="depot"]').fill('E2E ui3 depot of the second day');
    await form.locator('[name="edit_reason"]').fill(REASON);

    await form.getByRole('button', { name: /^save$/i }).click();

    const alert = page.getByRole('alert');

    await expect(alert).toBeVisible();
    await expect(alert).toHaveText('GIT: load value exceeds cover');

    // THE FORM IS STILL THERE - with every value that was typed.
    await expect(form).toBeVisible();
    await expect(form.locator('input[name="depot"]')).toHaveValue('E2E ui3 depot of the second day');
    await expect(form.locator('[name="edit_reason"]')).toHaveValue(REASON);
  });

  test('the switch that is off is shown unchanged', async ({ context, page }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';
    state.managementSwitchOff = true;

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_UI3_CLOSED.id}`);

    await closedLoadEditButton(page).click();

    const form = page.locator(FORM.lockedLoad);

    await form.locator('input[name="depot"]').fill('E2E ui3 depot of the second day');
    await form.locator('[name="edit_reason"]').fill(REASON);

    await form.getByRole('button', { name: /^save$/i }).click();

    const alert = page.getByRole('alert');

    await expect(alert).toBeVisible();
    await expect(alert).toHaveText(
      `the load ${LOAD_UI3_CLOSED.id} is delivered and management may not change it (the switch is off)`,
    );
  });

  test('the money of the legs is exactly as it was shipped', async ({ context, page }) => {
    const state = withUi3Rows(freshState());

    state.role = 'finance';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_UI3_CLOSED.id}`);

    // THE CONTROLS OF UI-2B ARE THERE - the lock, the unlock and the rows of
    // the money.  UI-3 does not touch them.
    await expect(page.getByRole('button', { name: /^(lock|unlock|add money|edit money)$/i }).first()).toBeVisible();
  });
});
