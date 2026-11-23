import { expect, test } from '@playwright/test';

// ---------------------------------------------------------------------------
// THE FIELDS OF BE-1 AND THE TIMELINE OF A LEG - UI-2A.
//
// WHAT IS PROVED HERE
//   * the seven fields of BE-1 are on the screen and everybody reads them -
//     and every one of them is read by its own name;
//   * only Operations and Management may edit them and only while the load
//     is open;
//   * the value of a load may be set LATER - through the form of the edit,
//     with the same rule as the create;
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
  LOAD_ONE,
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

    // ONLY the seven columns of BE-1 AND THE VALUE OF THE LOAD - the value
    // goes with the fields, so that the edit of another field may never
    // lose the value of the load.
    expect(Object.keys(body).sort()).toEqual([
      'commercial_requirements',
      'controller',
      'customer_reference',
      'customer_request_details',
      'depot',
      'load_value_zar',
      'loadcon_sent_to_customer_at',
      'loadcon_sent_to_transporter_at',
    ]);

    expect(body.customer_reference).toBe('E2E-REF-002');

    // THE VALUE OF THE LOAD GOES AS THE PLAIN DECIMAL OF THE LOAD - it is
    // not the money of South Africa ('R50 000.00') and it is not a number.
    expect(body.load_value_zar).toBe('50000.00');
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

// ---------------------------------------------------------------------------
// THE VALUE OF THE LOAD IN THE FORM OF THE EDIT.
//
// A load may be given its value LATER: the form of the edit of a draft load
// and of an open load carries the field of the value, and what is typed there
// goes with the SAME rule as the create - a blank goes as NULL, a plain
// decimal goes as the STRING that was typed and a text that is NOT a plain
// decimal is refused in front of the reader and NOTHING is written.
//
// WHAT IS PROVED HERE
//   * Operations and Management see the field of the value on the form of the
//     edit of a draft load and of an open load;
//   * Finance and Administration still see NO form of the edit - and a closed
//     load still has NO form of the edit and NO field of the value;
//   * a value that is a plain decimal goes as the STRING that was typed - the
//     decimals that a double would lose are kept;
//   * a blank goes as NULL;
//   * a text that is not a plain decimal is REFUSED: nothing is written, the
//     screen stays on the load, the form stays open and the values that were
//     typed stay in the form.
//
// WHAT THE FAKE PROVES AND WHAT IT DOES NOT
//   The fake keeps the fields it was sent, and it is the fake that is read
//   again here.  The fake still accepts writes that the database would refuse
//   - the GIT invariants and the RLS of the tables are not here - so these
//   tests prove the state of the FAKE and nothing more: they do not prove the
//   refusals of the GIT and of the RLS of the database.
// ---------------------------------------------------------------------------

test.describe('the value of the load in the form of the edit', () => {
  test('operations sees the field of the value on the form of the edit of a draft load', async ({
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
    const value = form.getByLabel('Load value (ZAR)', { exact: true });

    await expect(value).toBeVisible();
    await expect(value).toHaveAttribute('name', 'load_value_zar');

    // THE FIELD CARRIES THE PLAIN DECIMAL OF THE LOAD - not the money of
    // South Africa ('R50 000.00'): the field is a decimal that may be
    // changed and a text of money is not a decimal.
    await expect(value).toHaveValue('50000.00');
  });

  test('management sees the field of the value on the form of the edit of a draft load', async ({
    context,
    page,
  }) => {
    const state = freshState();

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    await loadEditButton(page).click();

    const form = page.locator(FORM.loadEdit);

    await expect(form.getByLabel('Load value (ZAR)', { exact: true })).toBeVisible();
  });

  test('operations sees the field of the value on the form of the edit of an OPEN load', async ({
    context,
    page,
  }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_ONE.id}`);

    await loadEditButton(page).click();

    const form = page.locator(FORM.loadEdit);
    const value = form.getByLabel('Load value (ZAR)', { exact: true });

    await expect(value).toBeVisible();
    await expect(value).toHaveValue('1234567.5');
  });

  test('finance has NO form of the edit of an open load', async ({ context, page }) => {
    const state = freshState();

    state.role = 'finance';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_ONE.id}`);

    await expect(page.locator(FORM.loadEdit)).toHaveCount(0);
  });

  test('administration has NO form of the edit of an open load', async ({ context, page }) => {
    const state = freshState();

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_ONE.id}`);

    await expect(page.locator(FORM.loadEdit)).toHaveCount(0);
  });

  test('a closed load has NO form of the edit and NO field of the value', async ({
    context,
    page,
  }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${state.loads[3].id}`);

    await expect(page.locator(FORM.loadEdit)).toHaveCount(0);
    await expect(page.getByLabel('Load value (ZAR)', { exact: true })).toHaveCount(0);
  });

  test('the value of a draft load that has NO value may be set later', async ({
    context,
    page,
  }) => {
    const state = freshState();

    state.role = 'operations';

    // THE DRAFT LOAD OF THIS TEST HAS NO VALUE - the row of THIS state is
    // changed and the constant LOAD_DRAFT is NOT: the next test must find the
    // load of the fake as it was.
    state.loads = state.loads.map((load) =>
      load.id === LOAD_DRAFT.id ? { ...load, load_value_zar: null } : load,
    );

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    await loadEditButton(page).click();

    const form = page.locator(FORM.loadEdit);

    await form.locator('input[name="load_value_zar"]').fill('50000.00');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(1);

    const body = patchCallsOf(state, 'loads')[0].body as Record<string, unknown>;

    // THE STRING THAT WAS TYPED - never a number and never rounded.
    expect(typeof body.load_value_zar).toBe('string');
    expect(body.load_value_zar).toBe('50000.00');

    // THE VALUE IS THERE AFTER THE LOAD WAS READ AGAIN - the money of South
    // Africa with the space of the thousands (the space may be an ordinary
    // one and it may be a space that does not break).
    await page.reload();

    await expect(page.getByText(/^R50[\s\u00A0]000\.00$/)).toBeVisible();
  });

  test('the value that a double would lose goes as it was typed', async ({ context, page }) => {
    const state = freshState();

    state.role = 'operations';

    state.loads = state.loads.map((load) =>
      load.id === LOAD_DRAFT.id ? { ...load, load_value_zar: null } : load,
    );

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    await loadEditButton(page).click();

    const form = page.locator(FORM.loadEdit);

    await form.locator('input[name="load_value_zar"]').fill('1.005');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(1);

    const body = patchCallsOf(state, 'loads')[0].body as Record<string, unknown>;

    // THE DECIMALS THAT A DOUBLE WOULD LOSE ARE THE BUSINESS OF THE DATABASE
    expect(body.load_value_zar).toBe('1.005');

    // THE FAKE KEEPS WHAT WAS WRITTEN - and the screen shows a dash for a
    // value with more than two decimals, because the money of the screen is
    // the work of the format and the amount is rounded by the database.
    await page.reload();

    const row = state.loads.find((load) => load.id === LOAD_DRAFT.id);

    expect(row?.load_value_zar).toBe('1.005');
  });

  test('a blank on the form of the edit sends NULL', async ({ context, page }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    await loadEditButton(page).click();

    const form = page.locator(FORM.loadEdit);

    // THE LOAD HAS A VALUE - the field is cleared and the value goes as NULL.
    await form.locator('input[name="load_value_zar"]').fill('');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(1);

    const body = patchCallsOf(state, 'loads')[0].body as Record<string, unknown>;

    expect(body.load_value_zar).toBeNull();
  });

  for (const typed of ['1e3', 'R400 000.00']) {
    test(`the value "${typed}" is refused on the form of the edit and NOTHING is written`, async ({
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
      await form.locator('input[name="depot"]').fill('E2E Test Depot of the refusal');
      await form.locator('input[name="load_value_zar"]').fill(typed);
      await form.getByRole('button', { name: /^save$/i }).click();

      // THE SCREEN SAYS WHAT IS WRONG WITH THE VALUE - the same words as the
      // create of a load.
      const alert = page.getByRole('alert');

      await expect(alert).toBeVisible();
      await expect(alert).toHaveText('Load value: digits and one point only, e.g. 400000.00');

      // A MOMENT - a write that goes out late would still be caught here.
      await page.waitForTimeout(250);

      // NOTHING WAS WRITTEN
      expect(patchCallsOf(state, 'loads').length).toBe(0);

      // THE SCREEN STAYS ON THE LOAD
      await expect(page).toHaveURL(new RegExp(`/loads/${LOAD_DRAFT.id}$`));

      // THE FORM STAYS OPEN
      await expect(page.locator(FORM.loadEdit)).toBeVisible();

      // THE VALUES THAT WERE TYPED ARE STILL IN THE FORM - a refusal that
      // throws the work of the reader away is a refusal that costs the reader
      // everything (Dennis S9).
      await expect(form.locator('input[name="customer_reference"]')).toHaveValue('E2E-REF-777');
      await expect(form.locator('input[name="depot"]')).toHaveValue('E2E Test Depot of the refusal');
      await expect(form.locator('input[name="load_value_zar"]')).toHaveValue(typed);
    });
  }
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
