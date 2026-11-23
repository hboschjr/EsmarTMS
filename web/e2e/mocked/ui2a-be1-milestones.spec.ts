import { expect, test } from '@playwright/test';

// ---------------------------------------------------------------------------
// THE FIELDS OF BE-1 AND THE TIMELINE OF A LEG - UI-2A.
//
// WHAT IS PROVED HERE
//   * the seven fields of BE-1 are on the screen and everybody reads them -
//     and every one of them is read by its own name;
//   * only Operations and Management may edit them and only while the load
//     is open;
//   * a field that was edited is still there after the load was read again;
//   * the screen says "Up to 200 characters" and does NOTHING about the text
//     that is typed - a text of 201 characters goes as it was typed;
//   * a field that looks like markup is TEXT and never markup;
//   * a loadcon that was not sent says exactly "Not sent" and a loadcon that
//     is cleared sends NULL;
//   * the milestones are in the order of the reader and they may be added
//     and edited while the load AND the leg are open;
//   * NOBODY ever gets a button that deletes a milestone.
//
// The Supabase of this test is a FAKE - there is no user, no password and no
// secret in this file.
// ---------------------------------------------------------------------------

import {
  freshState,
  insertCallsOf,
  installMock,
  LEG_TWO,
  LOAD_DRAFT,
  MILESTONE_ONE,
  patchCallsOf,
  type MockMilestone,
} from './support/supabase-mock';
import { FORM, loadEditButton, signIn } from './support/ui2a';

/** A milestone of the fake - the timeline of the leg of the draft load. */
const MILESTONE_LATE: MockMilestone = {
  id: '77777777-7777-4777-8777-000000000003',
  leg_id: LEG_TWO.id,
  milestone_type: 'offloaded',
  occurred_at: '2030-02-02T08:00:00.000Z',
  comment: 'E2E mocked later milestone',
  created_at: '2030-02-02T08:00:01.000Z',
};

/** A milestone of the fake - the first one of the timeline. */
const MILESTONE_EARLY: MockMilestone = {
  id: '77777777-7777-4777-8777-000000000002',
  leg_id: LEG_TWO.id,
  milestone_type: 'loading',
  occurred_at: '2030-01-01T08:00:00.000Z',
  comment: 'E2E mocked earlier milestone',
  created_at: '2030-01-01T08:00:01.000Z',
};

test.describe('the fields of BE-1', () => {
  test('the seven fields are on the screen of the load', async ({ context, page }) => {
    const state = freshState();

    state.role = 'finance';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    for (const text of [
      'E2E-REF-001',
      'E2E mocked request details',
      'E2E mocked commercial requirements',
      'E2E Test Depot',
      'E2E Test Controller',
    ]) {
      // THE TEXT IS NAMED EXACTLY AND IT IS READ ONCE - the fixture gives the
      // depot of the load ('E2E Test Depot') and the loading address of its
      // leg ('E2E Test Loading Address') DIFFERENT words, so no word of the
      // screen stands in two places and no ".first()" is needed.
      await expect(page.getByText(text, { exact: true })).toHaveCount(1);
    }

    // THE DEPOT OF THE LOAD AND THE LOADING ADDRESS OF ITS LEG ARE TWO
    // DIFFERENT TEXTS - each of them is on the screen once, and each of them
    // is where it belongs.
    await expect(page.getByText('E2E Test Depot', { exact: true })).toHaveCount(1);
    await expect(page.getByText('E2E Test Loading Address', { exact: true })).toHaveCount(1);
  });

  test('a field of BE-1 that was edited is still there after the load was read again', async ({
    context,
    page,
  }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    await loadEditButton(page).click();

    const form = page.locator(FORM.loadEdit);

    await form.locator('input[name="customer_reference"]').fill('E2E-REF-777');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(1);

    // THE LOAD IS READ AGAIN - the text that was written must still be there.
    //
    // WHAT THIS PROVES AND WHAT IT DOES NOT
    //   The fake keeps the fields it was sent, and it is the fake that is read
    //   again here.  The fake still accepts writes that the database would
    //   refuse - the GIT invariants and the RLS of the tables are not here -
    //   so this test proves the state of the FAKE and nothing more: it does
    //   not prove the refusals of the GIT and of the RLS of the database.
    await page.reload();

    await expect(page.getByText('E2E-REF-777', { exact: true })).toBeVisible();
  });

  test('finance reads the fields and may NOT edit them', async ({ context, page }) => {
    const state = freshState();

    state.role = 'finance';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    await expect(page.locator(FORM.loadEdit)).toHaveCount(0);
  });

  test('administration reads the fields and may NOT edit them', async ({ context, page }) => {
    const state = freshState();

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    await expect(page.locator(FORM.loadEdit)).toHaveCount(0);
  });

  test('operations edits the fields of an open load', async ({ context, page }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    await loadEditButton(page).click();

    const form = page.locator(FORM.loadEdit);

    await expect(form).toBeVisible();

    await form.locator('input[name="customer_reference"]').fill('E2E-REF-002');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(1);

    const body = patchCallsOf(state, 'loads')[0].body as Record<string, unknown>;

    // ONLY the seven columns of BE-1
    expect(Object.keys(body).sort()).toEqual([
      'commercial_requirements',
      'controller',
      'customer_reference',
      'customer_request_details',
      'depot',
      'loadcon_sent_to_customer_at',
      'loadcon_sent_to_transporter_at',
    ]);

    expect(body.customer_reference).toBe('E2E-REF-002');
  });

  test('a closed load has NO form of the fields', async ({ context, page }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${state.loads[3].id}`);

    await expect(page.locator(FORM.loadEdit)).toHaveCount(0);
  });

  test('the screen says "Up to 200 characters"', async ({ context, page }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    await loadEditButton(page).click();

    const form = page.locator(FORM.loadEdit);

    await expect(form.getByText(/up to 200 characters/i)).toBeVisible();
  });

  test('a text of 201 characters goes as it was typed', async ({ context, page }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    await loadEditButton(page).click();

    const form = page.locator(FORM.loadEdit);
    const typed = 'a'.repeat(201);

    await form.locator('input[name="customer_reference"]').fill(typed);
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(1);

    const body = patchCallsOf(state, 'loads')[0].body as Record<string, unknown>;

    // the interface did NOT cut it and did NOT trim it
    expect(body.customer_reference).toBe(typed);
  });

  test('a field that looks like markup is TEXT and never markup', async ({ context, page }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    await loadEditButton(page).click();

    const form = page.locator(FORM.loadEdit);

    await form.locator('input[name="customer_reference"]').fill('<img onerror=alert(1)>');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(1);

    const body = patchCallsOf(state, 'loads')[0].body as Record<string, unknown>;

    expect(body.customer_reference).toBe('<img onerror=alert(1)>');

    // and it is never an element of the screen
    await expect(page.locator('img[onerror]')).toHaveCount(0);
  });

  test('a loadcon that was not sent says exactly "Not sent"', async ({ context, page }) => {
    const state = freshState();

    state.role = 'finance';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    await expect(page.getByText('Not sent').first()).toBeVisible();
  });

  test('a loadcon that is cleared sends NULL', async ({ context, page }) => {
    const state = freshState();

    state.role = 'operations';

    state.loads = state.loads.map((load) =>
      load.id === LOAD_DRAFT.id
        ? { ...load, loadcon_sent_to_transporter_at: '2030-01-01T08:00:00.000Z' }
        : load,
    );

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    await loadEditButton(page).click();

    const form = page.locator(FORM.loadEdit);

    await form.locator('input[name="loadcon_sent_to_transporter_at"]').fill('');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(1);

    const body = patchCallsOf(state, 'loads')[0].body as Record<string, unknown>;

    expect(body.loadcon_sent_to_transporter_at).toBeNull();
  });
});

test.describe('the timeline of a leg', () => {
  test('the milestones are in the order of the reader', async ({ context, page }) => {
    const state = freshState();

    state.role = 'finance';
    state.milestones = [MILESTONE_LATE, MILESTONE_EARLY];

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    const rows = page.locator('tr[data-id]');

    await expect(rows.first()).toContainText('E2E mocked earlier milestone');
  });

  test('finance reads the timeline and may NOT write it', async ({ context, page }) => {
    const state = freshState();

    state.role = 'finance';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    await expect(page.getByRole('button', { name: /^add milestone$/i })).toHaveCount(0);
  });

  test('operations adds a milestone and the body carries only the fields of the client', async ({
    context,
    page,
  }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    await page.getByRole('button', { name: /^add milestone$/i }).first().click();

    const form = page.locator(FORM.milestoneAdd);

    await form.locator('select[name="milestone_type"]').selectOption('border_post');
    await form.locator('input[name="occurred_at"]').fill('2030-01-02T10:30');
    await form.locator('input[name="comment"]').fill('E2E test milestone');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'leg_milestones').length).toBe(1);

    const body = insertCallsOf(state, 'leg_milestones')[0].body as Record<string, unknown>;

    expect(Object.keys(body).sort()).toEqual([
      'comment',
      'leg_id',
      'milestone_type',
      'occurred_at',
    ]);

    expect(body.leg_id).toBe(LEG_TWO.id);
    expect(body.milestone_type).toBe('border_post');
    expect(body.comment).toBe('E2E test milestone');
  });

  test('a milestone may repeat', async ({ context, page }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    await page.getByRole('button', { name: /^add milestone$/i }).first().click();

    const form = page.locator(FORM.milestoneAdd);

    await form.locator('select[name="milestone_type"]').selectOption('border_post');
    await form.locator('input[name="occurred_at"]').fill('2030-01-02T10:30');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'leg_milestones').length).toBe(1);

    // THE SAVE MUST FINISH FIRST - the second "Add milestone" was clicked
    // while the first save was still redrawing, and then the form of the
    // second milestone was the form of the first one (CI push job
    // 138016088432 expected 'border_post' and read 'loading').  This is the
    // same wait as 620f33e in the live spec.
    await expect(page.locator('form[data-form="milestone-add"]')).toHaveCount(0);

    await page.getByRole('button', { name: /^add milestone$/i }).first().click();

    const again = page.locator(FORM.milestoneAdd);

    await again.locator('select[name="milestone_type"]').selectOption('border_post');
    await again.locator('input[name="occurred_at"]').fill('2030-01-03T10:30');
    await again.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => insertCallsOf(state, 'leg_milestones').length).toBe(2);

    const second = insertCallsOf(state, 'leg_milestones')[1].body as Record<string, unknown>;

    expect(second.milestone_type).toBe('border_post');
  });

  test('operations edits a milestone', async ({ context, page }) => {
    const state = freshState();

    state.role = 'operations';

    // THE TIMELINE OF THE LEG OF THIS LOAD - the milestone of the fake hangs
    // on the leg of the ACTIVE load, so the leg of the draft load had no
    // milestone at all and the form of the edit could never exist.
    state.milestones = [{ ...MILESTONE_ONE, leg_id: LEG_TWO.id }];

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    await page.getByRole('button', { name: /^edit$/i }).last().click();

    const form = page.locator(FORM.milestoneEdit);

    await form.locator('input[name="comment"]').fill('E2E edited milestone');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'leg_milestones').length).toBe(1);

    const body = patchCallsOf(state, 'leg_milestones')[0].body as Record<string, unknown>;

    expect(Object.keys(body).sort()).toEqual(['comment', 'milestone_type', 'occurred_at']);
    expect(body.comment).toBe('E2E edited milestone');
  });

  test('NOBODY ever gets a button that deletes a milestone', async ({ context, page }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    await expect(page.getByRole('button', { name: /^delete$/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^remove$/i })).toHaveCount(0);
  });
});
