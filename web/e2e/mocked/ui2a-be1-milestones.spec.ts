import { expect, test, type Page } from '@playwright/test';

// ---------------------------------------------------------------------------
// THE FIELDS OF BE-1 AND THE TIMELINE OF A LEG - UI-2A.
//
// WHAT IS PROVED HERE
//   * the seven fields of BE-1 are on the screen and everybody reads them -
//     and every one of them is read by its own name;
//   * only Operations and Management may edit them and only while the load
//     is open;
//   * the value of a load may be set LATER - through the form of the edit of
//     a DRAFT load, with the same rule as the create; the value of a load
//     that is NOT a draft may not change at all, so the form of the edit of
//     an open load carries NO field of the value (the change of the value of
//     an open load touches the GIT cover and stays out of this PR);
//   * a DRAFT that was refused belongs to ONE load and ONE user: the values
//     that were typed do not walk to another load and they do not survive
//     the Log out;
//   * an edit that changes only the reference does NOT carry the value of the
//     load - so a second tab that saves another field may never revert a
//     newer value;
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
  fillLogin,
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

/**
 * Opens a load of the fake from the list of the loads.
 *
 * THE ROW OPENS THE LOAD - it is a CLICK of the interface and NOT a reload
 * of the page: the state of the interface belongs to the page, and a reload
 * of the page would hide the leaks that this file is about.
 *
 * @param page    the page of the browser
 * @param loadcon the loadcon of the load - it tells the rows of the list
 *                apart
 */
async function openLoad(page: Page, loadcon: string): Promise<void> {
  await page
    .getByRole('row')
    .filter({ hasText: loadcon })
    .getByRole('button', { name: /^open$/i })
    .click();

  await expect(page).toHaveURL(/\/loads\/[0-9a-f-]{36}$/);
}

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

  test('operations edits the fields of a draft load and the reference alone carries no value', async ({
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

    await expect(form).toBeVisible();

    await form.locator('input[name="customer_reference"]').fill('E2E-REF-002');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(1);

    const body = patchCallsOf(state, 'loads')[0].body as Record<string, unknown>;

    // ONLY the seven columns of BE-1 - the value of the load is NOT one of
    // them: the reader changed only the reference, so the value may not go
    // out - a second tab that saved a newer value would be reverted by this
    // save, in silence.
    expect(Object.keys(body).sort()).toEqual([
      'commercial_requirements',
      'controller',
      'customer_reference',
      'customer_request_details',
      'depot',
      'loadcon_sent_to_customer_at',
      'loadcon_sent_to_transporter_at',
    ]);

    expect(Object.keys(body)).not.toContain('load_value_zar');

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

// ---------------------------------------------------------------------------
// THE VALUE OF THE LOAD IN THE FORM OF THE EDIT.
//
// THE VALUE OF A DRAFT LOAD
//   A load may be given its value LATER: the form of the edit of a DRAFT load
//   carries the field of the value, and what is typed there goes with the
//   SAME rule as the create - a blank goes as NULL, a plain decimal goes as
//   the STRING that was typed and a text that is NOT a plain decimal is
//   refused in front of the reader and NOTHING is written.
//
// THE VALUE OF A LOAD THAT IS NOT A DRAFT
//   The value of a load that is not a draft may NOT change: the form of the
//   edit of such a load carries NO field of the value at all.  That is the
//   scope that was agreed: the change of the value of an open load touches
//   the GIT cover and stays out of this PR.
//
// WHAT IS PROVED HERE
//   * Operations and Management see the field of the value on the form of the
//     edit of a DRAFT load - and on the form of the edit of an open load
//     there is NO field of the value, while the value itself is still shown
//     on the page (read only);
//   * an edit that changes only the reference does NOT carry the value of the
//     load - neither on a draft nor on an open load;
//   * a draft that was refused belongs to ONE load and ONE user;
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

  test('operations sees NO field of the value on the form of the edit of an OPEN load', async ({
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

    // THE FORM OF THE FIELDS OF BE-1 IS THERE
    await expect(form).toBeVisible();
    await expect(form.locator('input[name="customer_reference"]')).toHaveCount(1);

    // BUT THERE IS NO FIELD OF THE VALUE - the value of a load that is not a
    // draft may not change, so the form does not carry it (the change of the
    // value of an open load touches the GIT cover and stays out of this PR).
    await expect(form.locator('input[name="load_value_zar"]')).toHaveCount(0);
    await expect(form.getByLabel('Load value (ZAR)', { exact: true })).toHaveCount(0);

    // THE VALUE IS STILL ON THE PAGE - it is shown, and it is read only
    await expect(page.getByText('Value (ZAR)', { exact: true })).toBeVisible();
    await expect(page.getByText(/^R1[\s\u00A0]234[\s\u00A0]567\.50$/)).toBeVisible();
  });

  test('a reference-only save of an open load does NOT carry the value of the load', async ({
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

    await form.locator('input[name="customer_reference"]').fill('E2E-REF-002');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(1);

    const body = patchCallsOf(state, 'loads')[0].body as Record<string, unknown>;

    // THE VALUE OF THE LOAD IS NOT IN THE BODY - the reader changed only the
    // reference, so the value may not go out: a second tab that saved a newer
    // value would be reverted by this save, in silence.
    expect(Object.keys(body)).not.toContain('load_value_zar');

    expect(body.customer_reference).toBe('E2E-REF-002');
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

  // TWO TABS OF THE SAME LOAD - THE MONEY OF ONE TAB MAY NOT BE REVERTED BY
  // THE OTHER ONE.
  //
  //   The form of the edit carries the value of the load, and the reader may
  //   change it.  Two tabs of the same load are two screens of the same
  //   record: the tab A saves a new value and the tab B - whose screen still
  //   shows the OLD value - saves only the reference.  If the tab B carries
  //   the value that it did not change, it silently REVERTS the money of the
  //   tab A, and the reader of the tab B never sees it happen.
  test('a reference-only save in one tab does NOT revert the value that another tab saved', async ({
    context,
    page,
  }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    // THE SECOND TAB - the same load, the same browser, the same fake
    const second = await context.newPage();

    await page.goto(`/loads/${LOAD_DRAFT.id}`);
    await second.goto(`/loads/${LOAD_DRAFT.id}`);

    await loadEditButton(page).click();
    await loadEditButton(second).click();

    // THE TAB A - THE VALUE CHANGES
    const formA = page.locator(FORM.loadEdit);

    await formA.locator('input[name="load_value_zar"]').fill('200.00');
    await formA.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(1);

    const first = patchCallsOf(state, 'loads')[0].body as Record<string, unknown>;

    // THE VALUE GOES AS THE STRING THAT WAS TYPED - never a number
    expect(typeof first.load_value_zar).toBe('string');
    expect(first.load_value_zar).toBe('200.00');

    // THE TAB B - ONLY THE REFERENCE CHANGES
    const formB = second.locator(FORM.loadEdit);

    await formB.locator('input[name="customer_reference"]').fill('E2E-REF-OF-THE-SECOND-TAB');
    await formB.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(2);

    const secondBody = patchCallsOf(state, 'loads')[1].body as Record<string, unknown>;

    // THE VALUE OF THE LOAD IS NOT IN THE BODY OF THE SECOND TAB - the
    // reader of that tab changed only the reference, so the value may not go
    // out: the money of the tab A may not be reverted in silence.
    expect(Object.keys(secondBody)).not.toContain('load_value_zar');

    expect(secondBody.customer_reference).toBe('E2E-REF-OF-THE-SECOND-TAB');

    // AND THE MONEY OF THE TAB A IS STILL THERE
    const row = state.loads.find((load) => load.id === LOAD_DRAFT.id);

    expect(row?.load_value_zar).toBe('200.00');
  });
});

// ---------------------------------------------------------------------------
// THE DRAFT OF THE FORM BELONGS TO ONE LOAD AND ONE USER.
//
// A refusal keeps the values that were typed (Dennis S9) - and the draft of
// the form is the state of the INTERFACE and not the state of a record: it
// belongs to the load that was open and to the user that was signed in.
//
// So a draft of a refused edit of the load A may NOT be the draft of the edit
// of the load B, and it may not survive the Log out: a refused edit of the
// load A that is applied to the load B writes the fields of the load A onto
// the load B, and a draft that outlives the session of its user is the work
// of a reader that is not there any more.
//
// THE WAY OUT OF THE PAGE
//   The page is NOT reloaded anywhere in these tests: the draft lives in the
//   state of the interface, and a reload of the page would throw that state
//   away and hide the leak.  The Back of the browser and the Back of the page
//   are the ways of the interface that a reader uses.
// ---------------------------------------------------------------------------

test.describe('the draft of the form belongs to ONE load and ONE user', () => {
  test('a refused edit of ONE load is NOT the draft of ANOTHER load', async ({ context, page }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    // THE LOAD A - THE DRAFT (E2E-MOCK-0003)
    await openLoad(page, 'E2E-MOCK-0003');

    await loadEditButton(page).click();

    const formA = page.locator(FORM.loadEdit);

    await formA.locator('input[name="customer_reference"]').fill('A-REF-OF-THE-DRAFT');
    await formA.locator('input[name="depot"]').fill('A-DEPOT');
    await formA.locator('input[name="load_value_zar"]').fill('1e3');
    await formA.getByRole('button', { name: /^save$/i }).click();

    // THE REFUSAL - the same words as the create of a load
    const alert = page.getByRole('alert');

    await expect(alert).toBeVisible();
    await expect(alert).toHaveText('Load value: digits and one point only, e.g. 400000.00');

    // A MOMENT - a write that goes out late would still be caught here.
    await page.waitForTimeout(250);

    // NOTHING WAS WRITTEN
    expect(patchCallsOf(state, 'loads').length).toBe(0);

    // THE SCREEN STAYS ON THE LOAD A AND THE FORM STAYS OPEN
    await expect(page).toHaveURL(new RegExp(`/loads/${LOAD_DRAFT.id}$`));
    await expect(page.locator(FORM.loadEdit)).toBeVisible();

    // THE BACK OF THE BROWSER - the load A is left behind and the page is
    // NOT reloaded
    await page.goBack();

    await expect(page).toHaveURL(/\/loads$/);

    // THE LOAD B - THE ACTIVE ONE (E2E-MOCK-0001)
    await openLoad(page, 'E2E-MOCK-0001');

    await loadEditButton(page).click();

    const formB = page.locator(FORM.loadEdit);
    const referenceOfB = await formB.locator('input[name="customer_reference"]').inputValue();
    const depotOfB = await formB.locator('input[name="depot"]').inputValue();

    // THE FORM OF B CARRIES B'S OWN FIELDS - and NOTHING of the load A
    expect(referenceOfB).not.toContain('A-REF-OF-THE-DRAFT');
    expect(depotOfB).not.toContain('A-DEPOT');

    // AND THE LOAD B HAS NO FIELDS OF BE-1 OF ITS OWN - the form of B is
    // empty and it is not the form of the load A with other words in it
    expect(referenceOfB).toBe('');
    expect(depotOfB).toBe('');

    // ONLY THE REFERENCE OF B CHANGES
    await formB.locator('input[name="customer_reference"]').fill('B-REF-ONLY');
    await formB.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(1);

    const call = patchCallsOf(state, 'loads')[0];

    // THE WRITE WENT TO THE LOAD B
    expect(call.url).toContain(`loads?id=eq.${LOAD_ONE.id}`);

    const body = call.body as Record<string, unknown>;

    expect(body.customer_reference).toBe('B-REF-ONLY');

    // AND NOTHING OF THE LOAD A WENT WITH IT - the fields of the load A are
    // NOT the fields of the load B
    const sent = JSON.stringify(body);

    expect(sent).not.toContain('A-REF-OF-THE-DRAFT');
    expect(sent).not.toContain('A-DEPOT');
    expect(sent).not.toContain('E2E mocked request details');
    expect(sent).not.toContain('E2E mocked commercial requirements');
    expect(sent).not.toContain('E2E Test Controller');
  });

  test('a refused edit does NOT survive the Log out', async ({ context, page }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    // THE LOAD A - THE REFUSED EDIT
    await openLoad(page, 'E2E-MOCK-0003');

    await loadEditButton(page).click();

    const formA = page.locator(FORM.loadEdit);

    await formA.locator('input[name="customer_reference"]').fill('REF-OF-USER-A');
    await formA.locator('input[name="load_value_zar"]').fill('1e3');
    await formA.getByRole('button', { name: /^save$/i }).click();

    // THE REFUSAL
    const alert = page.getByRole('alert');

    await expect(alert).toBeVisible();
    await expect(alert).toHaveText('Load value: digits and one point only, e.g. 400000.00');

    // A MOMENT - a write that goes out late would still be caught here.
    await page.waitForTimeout(250);

    expect(patchCallsOf(state, 'loads').length).toBe(0);

    // BACK TO THE LIST - the page of the load is left and the page is NOT
    // reloaded
    await page.getByRole('button', { name: /back to the loads/i }).click();

    await expect(page).toHaveURL(/\/loads$/);

    // THE LOG OUT - the page is NOT reloaded
    await page.getByRole('button', { name: 'Log out' }).click();

    await expect(page).toHaveURL(/\/login$/);

    // THE SIGN IN AGAIN - the page is NOT reloaded
    await fillLogin(page);

    await expect(page).toHaveURL(/\/loads/);

    // THE FORM OF ANOTHER LOAD - NOTHING of the user that was signed out
    await openLoad(page, 'E2E-MOCK-0001');

    await loadEditButton(page).click();

    const formB = page.locator(FORM.loadEdit);
    const referenceOfB = await formB.locator('input[name="customer_reference"]').inputValue();

    expect(referenceOfB).not.toContain('REF-OF-USER-A');
    expect(referenceOfB).toBe('');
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
