import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { clearStoredDateWithKeyboard } from './support/redraw';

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
//   * a value that the SERVER refused goes out AGAIN when the reader saves
//     the load once more - even when he touches NOTHING: the value of a
//     refused draft is the value that the reader typed;
//   * a successful save of a LEG leaves NO refused draft of the load behind:
//     the next edit shows the STORED value and an untouched save carries NO
//     value;
//   * a form belongs to the USER that opened it: a session of ANOTHER user
//     closes the form of the edit and the form of the new load, and a token
//     that was refreshed of the SAME user does not close them;
//   * a token that was refreshed of the SAME user paints the form of the
//     edit again - and the value that the form is painted with is NOT a
//     value that the reader typed: a save that changed only the reference
//     carries NO value and reverts NO money;
//   * an edit that changes only the reference does NOT carry the value of the
//     load - so a second tab that saves another field may never revert a
//     newer value;
//   * the value of a load may be changed only while the load is a DRAFT: a
//     value that is typed for a load that is not a draft any more changes NO
//     row and the screen says exactly "No change was saved.";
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
  holdTable,
  insertCallsOf,
  installMock,
  LEG_TWO,
  LOAD_DRAFT,
  LOAD_ONE,
  MILESTONE_ONE,
  patchCallsOf,
  STORAGE_KEY,
  type MockMilestone,
  type MockState,
  USER_EMAIL,
  USER_EMAIL_TWO,
  USER_ID,
  USER_ID_TWO,
  writeSession,
} from './support/supabase-mock';
import { createLoadButton, FORM, loadEditButton, signIn } from './support/ui2a';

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

/**
 * The probe of the session - what this tab heard of.
 *
 * THE CHANNEL OF THE SDK
 *   The SDK of Supabase tells the other tabs of a browser of a session that
 *   changed on the channel of the storage of that browser, and the app of
 *   this tab hears the very same message.  The probe listens on that channel:
 *   it is the way to prove that this tab heard of the session BEFORE the test
 *   goes on - a test that waits for a thing that may not happen proves
 *   nothing.
 *
 * @param page the page of the browser
 */
async function listenForSessions(page: Page): Promise<void> {
  await page.evaluate((name) => {
    const win = window as unknown as { __sessions?: string[] };

    win.__sessions = [];

    const probe = new BroadcastChannel(name);

    probe.addEventListener('message', (event) => {
      const data = event.data as { session?: { user?: { id?: string } } } | null;

      win.__sessions?.push(data?.session?.user?.id ?? '');
    });
  }, STORAGE_KEY);
}

/**
 * The users whose sessions this tab heard.
 *
 * @param page the page of the browser
 * @returns the ids of the users
 */
async function heardUsers(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const win = window as unknown as { __sessions?: string[] };

    return win.__sessions ?? [];
  });
}

/**
 * Throws the sessions that were heard away - only the sessions that are
 * heard from here on count.
 *
 * @param page the page of the browser
 */
async function forgetHeardSessions(page: Page): Promise<void> {
  await page.evaluate(() => {
    const win = window as unknown as { __sessions?: string[] };

    win.__sessions = [];
  });
}

/**
 * The other tab of the same browser signs in - the session of a browser is
 * SHARED by its tabs.
 *
 * THE WRITE AND THE READ
 *   The session is written into the storage of the browser and every tab of
 *   that browser reads that storage.  The SDK of a tab reads the storage when
 *   it starts and it tells the other tabs of the session that it found - so
 *   the tab that signs in is read AGAIN and the read is certain and not a
 *   race: a race is not a test.
 *
 * NO LOG OUT ANYWHERE
 *   The session of the browser changes under the reader of the other tab:
 *   nobody logged out, the other tab simply signed in as another one.
 *
 * @param context the browser
 * @param page    the page that waits for the session
 * @param userId  the id of the user of the session
 * @param email   the e-mail of the user of the session
 */
async function otherTabSignsIn(
  context: BrowserContext,
  page: Page,
  userId: string,
  email: string,
): Promise<void> {
  const other = await context.newPage();

  // THE ORIGIN OF THE APP - the storage of the session belongs to the origin
  // and to nothing else.
  await other.goto('/loads');

  // THE SESSION OF THE USER - into the storage of the browser, which every
  // tab of this browser reads.
  await writeSession(other, 3600, userId, email);

  // ONLY THE SESSIONS FROM HERE ON COUNT
  await forgetHeardSessions(page);

  // THE TAB READS THE SESSION AGAIN - the SDK of that tab reads the storage
  // when it starts and it tells the other tabs of the session that it found.
  await other.reload();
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

    // THE READER CLEARS THE MOMENT ON PURPOSE - with the KEYBOARD of the
    // reader: a moment of a row may only be lost when the reader himself
    // clears it.
    await clearStoredDateWithKeyboard(
      page,
      form.locator('input[name="loadcon_sent_to_transporter_at"]'),
    );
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

  // THE VALUE THAT THE READER TYPES GOES OUT - ALWAYS.
  //
  //   The rule of the value is narrow: the value goes out ONLY when the
  //   reader changed it.  A reader that types a value of his own HAS changed
  //   it, and the value that goes out is the STRING that he typed - never a
  //   number of JavaScript and never a rounded amount.
  test('a value that the READER types goes out as the STRING that was typed', async ({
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

    // THE FORM IS OPENED WITH THE VALUE OF THE LOAD - 50000.00
    await expect(form.locator('input[name="load_value_zar"]')).toHaveValue('50000.00');

    // THE READER TYPES A VALUE OF HIS OWN
    await form.locator('input[name="load_value_zar"]').fill('61234.56');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(1);

    const body = patchCallsOf(state, 'loads')[0].body as Record<string, unknown>;

    // THE VALUE GOES OUT - the STRING that was typed, byte for byte.
    expect(typeof body.load_value_zar).toBe('string');
    expect(body.load_value_zar).toBe('61234.56');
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

  // THE REFUSAL AND THE CORRECTION - DENNIS S9.
  //
  //   A refusal keeps the values that were typed (Dennis S9): NOTHING was
  //   written, the screen stays on the load, the form stays open and the
  //   fields that were typed are still in it.  The reader may then CORRECT
  //   the value that was refused and save the load again - and the value
  //   that he corrected goes out as the STRING that he typed it.
  test('a refused value that is CORRECTED goes out as the STRING that was typed', async ({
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

    // THE VALUE THAT IS REFUSED - the exponent of JavaScript is not a decimal
    // of a database.
    await form.locator('input[name="customer_reference"]').fill('E2E-REF-778');
    await form.locator('input[name="load_value_zar"]').fill('1e3');
    await form.getByRole('button', { name: /^save$/i }).click();

    // THE REFUSAL - the same words as the create of a load
    const alert = page.getByRole('alert');

    await expect(alert).toBeVisible();
    await expect(alert).toHaveText('Load value: digits and one point only, e.g. 400000.00');

    // A MOMENT - a write that goes out late would still be caught here.
    await page.waitForTimeout(250);

    // NOTHING WAS WRITTEN
    expect(patchCallsOf(state, 'loads').length).toBe(0);

    // THE SCREEN STAYS ON THE LOAD AND THE FORM STAYS OPEN
    await expect(page).toHaveURL(new RegExp(`/loads/${LOAD_DRAFT.id}$`));
    await expect(form).toBeVisible();

    // AND THE VALUES THAT WERE TYPED ARE STILL IN THE FORM - the reader may
    // correct the value that was refused and save the load again.
    await expect(form.locator('input[name="customer_reference"]')).toHaveValue('E2E-REF-778');
    await expect(form.locator('input[name="load_value_zar"]')).toHaveValue('1e3');

    // THE READER CORRECTS THE VALUE AND SAVES AGAIN
    await form.locator('input[name="load_value_zar"]').fill('61234.56');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(1);

    const body = patchCallsOf(state, 'loads')[0].body as Record<string, unknown>;

    // THE VALUE THAT WAS CORRECTED GOES OUT - the STRING that was typed,
    // never a number and never rounded.
    expect(typeof body.load_value_zar).toBe('string');
    expect(body.load_value_zar).toBe('61234.56');

    // AND THE REFERENCE THAT WAS TYPED BEFORE THE REFUSAL WENT WITH IT
    expect(body.customer_reference).toBe('E2E-REF-778');
  });

  // THE REFUSAL OF THE SERVER AND THE RETRY - DENNIS 15e r4.
  //
  //   A refusal of the SERVER is not a refusal of the form: the value was
  //   typed, it was a plain decimal and the write went out.  The server says
  //   no, the screen says the words of the server UNCHANGED, the form stays
  //   open and the value that was typed is still in the field of the value.
  //
  //   The reader may then save the load AGAIN - and he may do it WITHOUT
  //   touching the field of the value: no typing, no key and no click in the
  //   field.  The value of his draft is the value that he typed, and that
  //   value goes out as the STRING that he typed it.
  //
  //   A repaint that threw the typing of the reader away would send NO value
  //   at all on that retry: the money of the load would stay as it is and the
  //   screen would say that the load was saved.
  test('a value that the SERVER refused goes out on a retry that touches NOTHING', async ({
    context,
    page,
  }) => {
    const state = freshState();

    state.role = 'operations';

    // THE SERVER REFUSES - the GIT invariant of the cover
    state.patchRefusal = 'GIT: load value exceeds cover';

    await installMock(context, state);
    await signIn(page);

    // THE LOAD - THE DRAFT (E2E-MOCK-0003) with the value 50000.00
    await openLoad(page, 'E2E-MOCK-0003');

    await loadEditButton(page).click();

    const form = page.locator(FORM.loadEdit);

    // THE FORM IS OPENED WITH THE VALUE OF THE LOAD - 50000.00
    await expect(form.locator('input[name="load_value_zar"]')).toHaveValue('50000.00');

    // THE READER TYPES A VALUE OF HIS OWN - and a reference, so that the
    // form looks like the save of a reader and not like the save of a
    // machine.
    await form.locator('input[name="customer_reference"]').fill('E2E-REF-779');
    await form.locator('input[name="load_value_zar"]').fill('45000.00');
    await form.getByRole('button', { name: /^save$/i }).click();

    // THE WRITE WENT OUT - and the server refused it
    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(1);

    // THE REFUSAL OF THE SERVER IS SHOWN UNCHANGED - the words of the server
    // and not a rewording of them.
    const alert = page.getByRole('alert');

    await expect(alert).toBeVisible();
    await expect(alert).toHaveText('GIT: load value exceeds cover');

    // THE SCREEN STAYS ON THE LOAD AND THE FORM STAYS OPEN
    await expect(page).toHaveURL(new RegExp(`/loads/${LOAD_DRAFT.id}$`));
    await expect(form).toBeVisible();

    // AND THE VALUES THAT WERE TYPED ARE STILL IN THE FORM - the reader did
    // not type them a second time.
    await expect(form.locator('input[name="load_value_zar"]')).toHaveValue('45000.00');
    await expect(form.locator('input[name="customer_reference"]')).toHaveValue('E2E-REF-779');

    // AND THE MONEY OF THE LOAD IS STILL THERE - a write that was refused
    // changed NO row.
    const refused = state.loads.find((load) => load.id === LOAD_DRAFT.id);

    expect(refused?.load_value_zar).toBe('50000.00');

    // THE SERVER DOES NOT REFUSE ANY MORE
    state.patchRefusal = null;

    // THE READER SAVES AGAIN - and he touches NOTHING: the field of the value
    // is not filled, not typed in and not clicked.  The only thing that moves
    // is the button of the save.
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(2);

    const body = patchCallsOf(state, 'loads')[1].body as Record<string, unknown>;

    // THE VALUE THAT WAS TYPED GOES OUT - the STRING that was typed, byte
    // for byte, and NOT nothing at all: the repaint of the refusal may not
    // throw the typing of the reader away.
    expect(typeof body.load_value_zar).toBe('string');
    expect(body.load_value_zar).toBe('45000.00');

    // AND THE REFERENCE THAT WAS TYPED WENT WITH IT
    expect(body.customer_reference).toBe('E2E-REF-779');

    // AND THE MONEY OF THE LOAD IS THE MONEY THAT WAS TYPED
    const row = state.loads.find((load) => load.id === LOAD_DRAFT.id);

    expect(row?.load_value_zar).toBe('45000.00');
  });

  // THE REFUSAL OF THE SERVER AND THE SAVE OF A LEG - DENNIS 15h r5, M6.
  //
  //   A successful save of a leg closes the forms.  It must throw the refused
  //   draft of the load away with them: the next edit starts with the money
  //   that is STORED, and a save that touches the value NOT at all carries NO
  //   value.  A draft that comes back shows the reader money that was never
  //   saved, and its untouched save closes the form without saying a word.
  test('a successful leg save does NOT leave a refused load draft behind', async ({
    context,
    page,
  }) => {
    const state = freshState();

    state.role = 'operations';

    // THE SERVER REFUSES - the GIT invariant of the cover
    state.patchRefusal = 'GIT: load value exceeds cover';

    await installMock(context, state);
    await signIn(page);

    // THE LOAD - THE DRAFT (E2E-MOCK-0003) with the value 50000.00
    await openLoad(page, 'E2E-MOCK-0003');

    await loadEditButton(page).click();

    const form = page.locator(FORM.loadEdit);
    const legForm = page.locator(FORM.legEdit);
    const value = form.locator('input[name="load_value_zar"]');

    // THE EDIT OF THE LOAD OPENS THE FORM OF THE LEG AS WELL
    await expect(form).toBeVisible();
    await expect(legForm).toBeVisible();
    await expect(value).toHaveValue('50000.00');

    // THE READER TYPES A VALUE OF HIS OWN - and a reference, so that the
    // form looks like the save of a reader and not like the save of a machine.
    await form.locator('input[name="customer_reference"]').fill('E2E-REF-780');
    await value.fill('45000.00');
    await page.locator(FORM.loadEdit).getByRole('button', { name: /^save$/i }).click();

    // THE WRITE WENT OUT - and the server refused it
    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(1);

    const alert = page.getByRole('alert');

    await expect(alert).toBeVisible();
    await expect(alert).toHaveText('GIT: load value exceeds cover');

    // THE SCREEN STAYS ON THE LOAD AND THE FORM STAYS OPEN WITH THE REFUSED
    // VALUE - the row itself still carries the money that is stored.
    await expect(page).toHaveURL(new RegExp(`/loads/${LOAD_DRAFT.id}$`));
    await expect(form).toBeVisible();
    await expect(value).toHaveValue('45000.00');

    const refused = state.loads.find((load) => load.id === LOAD_DRAFT.id);

    expect(refused?.load_value_zar).toBe('50000.00');

    // THE REFUSAL WAS OF THE LOAD - the switch of the fake refuses every
    // PATCH, so the successful save of the leg needs the switch cleared.
    state.patchRefusal = null;

    // ONLY THE LEG IS SAVED - the value of the load is not touched again and
    // the Save of the load is not clicked.
    await legForm.locator('input[name="loading_address"]').fill('E2E Test Loading Address 2');
    await page.locator(FORM.legEdit).getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'legs').length).toBe(1);

    const legBody = patchCallsOf(state, 'legs')[0].body as Record<string, unknown>;

    expect(legBody.loading_address).toBe('E2E Test Loading Address 2');

    // THE SUCCESSFUL SAVE OF THE LEG CLOSED THE FORM OF THE LOAD AS WELL
    await expect(page.locator(FORM.loadEdit)).toHaveCount(0);

    // THE NEXT EDIT - the value is the value of the ROW, not the refused
    // draft, and no refusal of the old form comes back.
    await loadEditButton(page).click();

    await expect(form).toBeVisible();
    await expect(value).toHaveValue('50000.00');
    await expect(page.getByRole('alert')).toHaveCount(0);

    // THE READER SAVES WITHOUT TOUCHING THE VALUE - no fill, no key and no
    // click in the field.  The body carries NO value and the row does not move.
    await page.locator(FORM.loadEdit).getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(2);

    const body = patchCallsOf(state, 'loads')[1].body as Record<string, unknown>;

    expect(Object.keys(body)).not.toContain('load_value_zar');

    const row = state.loads.find((load) => load.id === LOAD_DRAFT.id);

    expect(row?.load_value_zar).toBe('50000.00');
  });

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

  // THE VALUE OF A LOAD THAT IS NOT A DRAFT ANY MORE.
  //
  //   The value of a load may be changed only while the load is a DRAFT.  A
  //   load that was activated in ANOTHER session is not the draft of THIS
  //   session any more, and the write that carries the value may match the
  //   draft only.  A write that matched no row is NOT a success: the screen
  //   says exactly "No change was saved." and the money of the load is still
  //   the money of the load.
  test('a value that is typed for a load that is NOT a draft any more changes NO row', async ({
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

    // THE VALUE OF THE DRAFT - 50000.00
    await expect(form.locator('input[name="load_value_zar"]')).toHaveValue('50000.00');

    // ELSEWHERE - the load is activated in ANOTHER session: the row of THIS
    // state is not a draft any more and the constant LOAD_DRAFT is NOT
    // touched - the other session reads the row of the fake and not the
    // constant of the test.
    state.loads = state.loads.map((load) =>
      load.id === LOAD_DRAFT.id ? { ...load, status: 'active' } : load,
    );

    // THE PAGE IS NOT RELOADED - the screen still shows the draft and the
    // form of the edit is still open.
    await form.locator('input[name="load_value_zar"]').fill('45000.00');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(1);

    const call = patchCallsOf(state, 'loads')[0];

    // THE WRITE IS THE WRITE OF A DRAFT - the id of the load and the status
    // of the row are in the address of the call.  The order of the filters
    // is of no matter, so they are looked for one by one.
    expect(call.url).toContain('loads?');
    expect(call.url).toContain(`id=eq.${LOAD_DRAFT.id}`);
    expect(call.url).toContain('status=eq.draft');

    // THE VALUE GOES OUT - the reader changed it and the body says so.
    const body = call.body as Record<string, unknown>;

    expect(body.load_value_zar).toBe('45000.00');

    // THE ROW IS NOT A DRAFT ANY MORE - the write changed NO row and the
    // screen says so in the words of the interface.
    const alert = page.getByRole('alert');

    await expect(alert).toBeVisible();
    await expect(alert).toHaveText('No change was saved.');

    // AND THE MONEY OF THE LOAD IS STILL THERE - the value of the load is
    // '50000.00' and not the '45000.00' that was typed.
    const row = state.loads.find((load) => load.id === LOAD_DRAFT.id);

    expect(row?.load_value_zar).toBe('50000.00');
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

  // A CHANGE OF THE USER CLOSES THE FORMS.
  //
  //   The form belongs to the USER that opened it: a session of another user
  //   is another reader, and the work of the reader that is not there any more
  //   may not stay on the screen.
  //
  //   THE REASON OF THE OLD APPROACH - the one that this file has left behind
  //   - was the value of the form: it was the value that the load had WHEN THE
  //   FORM WAS OPENED, and a save that changed only the reference carried
  //   that value - so the money of a load that was given a newer value in
  //   the meanwhile was REVERTED in silence.
  //
  //   THE VALUE GOES OUT ONLY WHEN THE READER TYPED IT - the opened value is
  //   the baseline of nothing any more.  And the form of a reader that is not
  //   there any more is not his form any more: it is closed, and the reader
  //   opens it again.
  test('a change of the user closes the form of the edit', async ({ context, page }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    // THE LOAD - THE DRAFT (E2E-MOCK-0003) with the value 50000.00
    await openLoad(page, 'E2E-MOCK-0003');

    await loadEditButton(page).click();

    const form = page.locator(FORM.loadEdit);

    await expect(form).toBeVisible();
    await expect(form.locator('input[name="load_value_zar"]')).toHaveValue('50000.00');

    await listenForSessions(page);

    // THE OTHER USER - the second tab of the same browser signs in as the
    // other one and nobody logs out anywhere.
    await otherTabSignsIn(context, page, USER_ID_TWO, USER_EMAIL_TWO);

    // THIS TAB HEARS OF THE SESSION OF THE OTHER USER
    await expect.poll(() => heardUsers(page), { timeout: 20_000 }).toContain(USER_ID_TWO);

    // at the pace of a human
    await page.waitForTimeout(2000);

    // NO FORM MAY BE LEFT OPEN - the form of the edit belongs to the user
    // that opened it, and the user of this tab is another one now.  The form
    // of the new load is not on this page, and it may not be open either.
    expect.soft(
      await page.locator(FORM.loadEdit).count(),
      'the form of the edit survived the change of the user',
    ).toBe(0);

    expect.soft(
      await page.locator(FORM.loadCreate).count(),
      'the form of the new load survived the change of the user',
    ).toBe(0);

    // THE FORM OF THE EDIT - the reader opens it again: the value that the
    // form is opened with is the value that THIS tab has.  The form is
    // opened ONLY when it is gone - the fix closes it and the reader opens
    // it again, and the source of today leaves it open and the reader saves
    // in it.
    if ((await page.locator(FORM.loadEdit).count()) === 0) {
      await loadEditButton(page).click();

      await expect(form).toBeVisible();
    }

    // ELSEWHERE - the value of the load is newer: the row of THIS state
    // carries the newer value and the constant LOAD_DRAFT is NOT touched.
    state.loads = state.loads.map((load) =>
      load.id === LOAD_DRAFT.id ? { ...load, load_value_zar: '60000.00' } : load,
    );

    // ONLY THE REFERENCE CHANGES
    await form.locator('input[name="customer_reference"]').fill('E2E-REF-OF-THE-OTHER-USER');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(1);

    const body = patchCallsOf(state, 'loads')[0].body as Record<string, unknown>;

    // THE VALUE OF THE LOAD IS NOT IN THE BODY - the reader changed only the
    // reference, so the value may not go out: the money of the load may not
    // be reverted in silence.
    expect(Object.keys(body)).not.toContain('load_value_zar');

    expect(body.customer_reference).toBe('E2E-REF-OF-THE-OTHER-USER');

    // AND THE MONEY OF THE LOAD IS STILL THERE - the newer value is still the
    // value of the load.
    const row = state.loads.find((load) => load.id === LOAD_DRAFT.id);

    expect(row?.load_value_zar).toBe('60000.00');
  });

  // THE FORM OF THE NEW LOAD BELONGS TO THE USER AS WELL - it is on the list
  // of the loads and it is opened there.
  test('a change of the user closes the form of the new load', async ({ context, page }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    // THE LIST OF THE LOADS - the form of the new load is open
    await createLoadButton(page).click();

    await expect(page.locator(FORM.loadCreate)).toBeVisible();

    await listenForSessions(page);

    // THE OTHER USER - the second tab of the same browser signs in as the
    // other one and nobody logs out anywhere.
    await otherTabSignsIn(context, page, USER_ID_TWO, USER_EMAIL_TWO);

    // THIS TAB HEARS OF THE SESSION OF THE OTHER USER
    await expect.poll(() => heardUsers(page), { timeout: 20_000 }).toContain(USER_ID_TWO);

    // at the pace of a human
    await page.waitForTimeout(2000);

    // THE FORM OF THE NEW LOAD IS GONE - it belongs to the user that opened
    // it and the user of this tab is another one now.
    expect(await page.locator(FORM.loadCreate).count()).toBe(0);
  });

  // A TOKEN OF THE SAME USER KEEPS THE FORM.
  //
  //   The choice of this file: a session of ANOTHER user, a Log out and
  //   PASSWORD_RECOVERY close the forms - a token that was REFRESHED of the
  //   SAME user does not, and the form of that reader is his: it stays open.
  //   A form that is closed for nothing is a form that costs the reader his
  //   work.
  test('a token of the SAME user keeps the form of the edit', async ({ context, page }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    // THE LOAD - THE DRAFT (E2E-MOCK-0003) with the value 50000.00
    await openLoad(page, 'E2E-MOCK-0003');

    await loadEditButton(page).click();

    const form = page.locator(FORM.loadEdit);

    await expect(form).toBeVisible();
    await expect(form.locator('input[name="load_value_zar"]')).toHaveValue('50000.00');

    await listenForSessions(page);

    // THE SAME USER - the session of the browser is written again in the
    // other tab: it is another token of the same reader and nobody logs out
    // anywhere.
    await otherTabSignsIn(context, page, USER_ID, USER_EMAIL);

    // THIS TAB HEARS OF THE SESSION
    await expect.poll(() => heardUsers(page), { timeout: 20_000 }).toContain(USER_ID);

    // at the pace of a human
    await page.waitForTimeout(2000);

    // THE FORM IS STILL OPEN - the form belongs to the user that opened it and
    // that user is the same one.
    await expect(form).toBeVisible();

    // ONLY THE REFERENCE CHANGES
    await form.locator('input[name="customer_reference"]').fill('E2E-REF-OF-THE-SAME-USER');
    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(1);

    const body = patchCallsOf(state, 'loads')[0].body as Record<string, unknown>;

    // THE VALUE OF THE LOAD IS NOT IN THE BODY - the form was opened with the
    // value 50000.00 and the reader changed only the reference.
    expect(Object.keys(body)).not.toContain('load_value_zar');

    expect(body.customer_reference).toBe('E2E-REF-OF-THE-SAME-USER');

    // AND THE MONEY OF THE LOAD IS STILL THERE
    const row = state.loads.find((load) => load.id === LOAD_DRAFT.id);

    expect(row?.load_value_zar).toBe('50000.00');
  });

  // A SESSION OF THE SAME USER PAINTS THE FORM AGAIN - AND THE VALUE THAT
  // THE FORM IS PAINTED WITH IS NOT A VALUE THAT THE READER TYPED.
  //
  //   The choice of the file: a session of ANOTHER user, a Log out and
  //   PASSWORD_RECOVERY close the forms - a token that was REFRESHED of the
  //   SAME user does not, and the form of that reader is his: it stays open.
  //
  //   But the form is PAINTED again: the load is read again and the field of
  //   the value is built with the value that the load has NOW.  That is the
  //   OLD trap of this file and the approach that it has left behind: the
  //   baseline of the change was the value that the form was OPENED with, so
  //   a paint that showed another value looked like a CHANGE of the reader -
  //   and the comparison of the save read that value as a change and carried
  //   it out.
  //
  //   The baseline of the value is the TYPING of the reader now, and a paint
  //   of the same user is a paint and nothing else: it is not a change.
  //
  //   The save that changed only the reference may carry NO value at all, and
  //   the money of the load may NOT go back to the value that the form was
  //   painted with.
  test('a session of the SAME user does NOT carry the value that the reader did NOT type', async ({
    context,
    page,
  }) => {
    const state = freshState();

    state.role = 'operations';

    await installMock(context, state);
    await signIn(page);

    // THE LOAD - THE DRAFT (E2E-MOCK-0003) with the value 50000.00
    await openLoad(page, 'E2E-MOCK-0003');

    await loadEditButton(page).click();

    const form = page.locator(FORM.loadEdit);

    await expect(form).toBeVisible();
    await expect(form.locator('input[name="load_value_zar"]')).toHaveValue('50000.00');

    await listenForSessions(page);

    // ELSEWHERE - the value of the load is newer: the row of THIS state
    // carries the newer value and the constant LOAD_DRAFT is NOT touched.
    state.loads = state.loads.map((load) =>
      load.id === LOAD_DRAFT.id ? { ...load, load_value_zar: '60000.00' } : load,
    );

    // THE SAME USER - the session of the browser is written again in the
    // other tab: it is another token of the same reader and nobody logs out
    // anywhere.
    await otherTabSignsIn(context, page, USER_ID, USER_EMAIL);

    // THIS TAB HEARS OF THE SESSION
    await expect.poll(() => heardUsers(page), { timeout: 20_000 }).toContain(USER_ID);

    // at the pace of a human - the form is painted again in the meanwhile,
    // with the value that the load has now
    await page.waitForTimeout(2000);

    // THE FORM IS STILL OPEN - the form belongs to the user that opened it
    // and that user is the same one.
    await expect(form).toBeVisible();

    // ELSEWHERE AGAIN - the value of the load is newer still: 70000.00
    state.loads = state.loads.map((load) =>
      load.id === LOAD_DRAFT.id ? { ...load, load_value_zar: '70000.00' } : load,
    );

    // ONLY THE REFERENCE CHANGES
    await form.locator('input[name="customer_reference"]').fill('E2E-REF-OF-THE-SAME-USER');

    // THE REFERENCE THAT WAS TYPED IS STILL THERE - the paint of the session
    // happened already and it did not throw the work of the reader away.
    await expect(form.locator('input[name="customer_reference"]')).toHaveValue(
      'E2E-REF-OF-THE-SAME-USER',
    );

    await form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(state, 'loads').length).toBe(1);

    const body = patchCallsOf(state, 'loads')[0].body as Record<string, unknown>;

    // THE VALUE OF THE LOAD IS NOT IN THE BODY - the reader changed only the
    // reference, so the value may not go out: the value that the form was
    // painted with is NOT a value that the reader typed, and the money of the
    // load may not be reverted in silence.
    expect(Object.keys(body)).not.toContain('load_value_zar');

    expect(body.customer_reference).toBe('E2E-REF-OF-THE-SAME-USER');

    // AND THE MONEY OF THE LOAD IS STILL THERE - the value of 70000.00 was
    // not reverted to the value that the form was painted with.
    const row = state.loads.find((load) => load.id === LOAD_DRAFT.id);

    expect(row?.load_value_zar).toBe('70000.00');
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

// ---------------------------------------------------------------------------
// PR22-D2: THE CANCEL OF THE FORM OF THE EDIT OF A LOAD INVALIDATES THE FORM.
//
// WHAT IS PROVED HERE
//   The Cancel of the form of the fields of BE-1 throws the form away - NOTHING
//   is written.  The paint of the Cancel asks the server for the load and for
//   its legs again and THOSE answers are HELD in this test: the paint cannot
//   land and the cancelled form is STILL on the screen, with its values and
//   with its Save.
//
//   The Save of that form must write NOTHING: the form was thrown away, so
//   there are no fields to change and the reader must be told exactly
//   "No change was saved.".
//
//   THE RED OF THIS TEST ON THE PRODUCT CODE OF MAIN
//     The Save of the cancelled form PATCHs the loads: the write goes out and
//     the test fails on the assertion about the write.
// ---------------------------------------------------------------------------

/**
 * The number of the requests of one method to one table of the fake - the
 * requests are in the log BEFORE the answer is held, so a held read is counted
 * here and not in the counters of the answers.
 *
 * @param state  the state of the fake
 * @param table  the table
 * @param method the method of the request
 * @returns the number of the requests
 */
function requestsToTheTable(state: MockState, table: string, method: string): number {
  return state.requests.filter(
    (request) => request.table === table && request.method === method,
  ).length;
}

/**
 * Waits for a write of the browser to a table of the fake and tells whether it
 * came.  A red run fails fast: the write of the defect arrives at once and the
 * answer of the fake is the barrier of the log that is read afterwards.
 *
 * @param page    the page of the browser
 * @param table   the table of the write
 * @param timeout how long the barrier waits for a write that must never come
 * @returns true when a POST or a PATCH of the table came
 */
function aWriteCameTo(page: Page, table: string, timeout = 4000): Promise<boolean> {
  return page
    .waitForResponse(
      (answer) =>
        answer.url().includes(`/rest/v1/${table}`) &&
        ['POST', 'PATCH'].includes(answer.request().method()),
      { timeout },
    )
    .then(
      () => true,
      () => false,
    );
}

test.describe('PR22-D2: the CANCELLED form of the edit of a load writes NOTHING', () => {
  test('PR22-D2: the CANCELLED form of the edit of a load sends NO write when Save is pressed again', async ({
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

    // THE FORM IS FILLED WITH GOOD VALUES - a refusal of a value may never hide
    // the defect that is proved here.
    await form.locator('input[name="customer_reference"]').fill('E2E-CANCELLED-REF');
    await form.locator('input[name="depot"]').fill('E2E Cancelled Depot');
    await form.locator('input[name="controller"]').fill('E2E Cancelled Controller');

    // THE READS OF THE DETAIL ARE HELD - the paint of the Cancel cannot land
    // and the cancelled form stays on the screen.
    const releaseLoads = holdTable(state, 'loads');
    const releaseLegs = holdTable(state, 'legs');

    try {
      const readsBefore = requestsToTheTable(state, 'loads', 'GET');

      // THE CANCEL OF THAT FORM.
      await form.getByRole('button', { name: /^cancel$/i }).click();

      // THE PAINT THAT THE CANCEL ASKED FOR IS HELD: the cancelled form is
      // STILL on the screen and the window of the stale save exists.
      await expect
        .poll(() => requestsToTheTable(state, 'loads', 'GET'))
        .toBeGreaterThan(readsBefore);

      await expect(
        form,
        'the cancelled form of the edit of the load is NOT on the screen any more - the window of the stale save does not exist',
      ).toBeVisible();

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'loads');

      await form.getByRole('button', { name: /^save$/i }).click();

      expect(
        await wrote,
        'the CANCELLED form of the edit of a load sent a write of the loads',
      ).toBe(false);

      // NOTHING WAS WRITTEN - no INSERT and no PATCH of the loads.
      expect(insertCallsOf(state, 'loads'), 'the CANCELLED form of the edit of a load wrote to the database').toEqual([]);
      expect(patchCallsOf(state, 'loads'), 'the CANCELLED form of the edit of a load wrote to the database').toEqual([]);

      // THE ROW OF THE FAKE IS UNCHANGED.
      const row = state.loads.find((load) => load.id === LOAD_DRAFT.id);

      expect(row?.customer_reference).toBe('E2E-REF-001');
      expect(row?.depot).toBe('E2E Test Depot');
      expect(row?.controller).toBe('E2E Test Controller');

      // AND THE READER IS TOLD THAT NOTHING WAS SAVED.
      await expect(form.locator('[role="alert"]')).toHaveCount(1);
      await expect(form.locator('[role="alert"]')).toHaveText('No change was saved.');
    } finally {
      releaseLegs();
      releaseLoads();
    }

    // THE CANCELLED FORM IS GONE once the paint of the Cancel lands.
    await expect(form).toHaveCount(0);
  });
});

// ---------------------------------------------------------------------------
// PR22-D3: THE CANCEL OF THE FORMS OF THE TIMELINE INVALIDATES THE FORMS.
//
// WHAT IS PROVED HERE
//   The Cancel of the form of a new milestone and the Cancel of the form of
//   the edit of a milestone throw their forms away - NOTHING is written.  The
//   paint of the Cancel asks the server for the load and for its legs again
//   and THOSE answers are HELD in this test: the paint cannot land and the
//   cancelled form is STILL on the screen, with its values and with its Save.
//
//   The Save of such a form must write NOTHING: the form was thrown away, so
//   there is no milestone to add and no milestone to change, and the reader
//   must be told exactly "No change was saved.".
//
//   THE RED OF THESE TESTS ON THE PRODUCT CODE OF MAIN
//     The Save of the cancelled form POSTs the milestones and the Save of the
//     cancelled form of the edit PATCHs them: the write goes out and the tests
//     fail on the assertion about the write.
//
//   THE GUARD OF THE FIX MUST CARRY THE IDENTITY
//     The guard of the fix compares the id of the leg (or of the milestone)
//     that the Save carries with the id of the form that is open: a guard
//     that only asks whether a form is open at all would let the form of
//     ANOTHER row write.
// ---------------------------------------------------------------------------

test.describe('PR22-D3: the CANCELLED forms of the timeline write NOTHING', () => {
  test('PR22-D3: the CANCELLED form of a new milestone sends NO write when Save is pressed again', async ({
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

    await expect(form).toBeVisible();

    // THE FORM IS FILLED WITH GOOD VALUES - a refusal of the type or of the
    // moment may never hide the defect that is proved here.
    await form.locator('select[name="milestone_type"]').selectOption('border_post');
    await form.locator('input[name="occurred_at"]').fill('2030-01-02T10:30');
    await form.locator('input[name="comment"]').fill('E2E test cancelled milestone');

    // THE READS OF THE DETAIL ARE HELD - the paint of the Cancel cannot land
    // and the cancelled form stays on the screen.
    const releaseLoads = holdTable(state, 'loads');
    const releaseLegs = holdTable(state, 'legs');

    try {
      const readsBefore = requestsToTheTable(state, 'loads', 'GET');

      // THE CANCEL OF THAT FORM.
      await form.getByRole('button', { name: /^cancel$/i }).click();

      // THE PAINT THAT THE CANCEL ASKED FOR IS HELD: the cancelled form is
      // STILL on the screen and the window of the stale save exists.
      await expect
        .poll(() => requestsToTheTable(state, 'loads', 'GET'))
        .toBeGreaterThan(readsBefore);

      await expect(
        form,
        'the cancelled form of the new milestone is NOT on the screen any more - the window of the stale save does not exist',
      ).toBeVisible();

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'leg_milestones');

      await form.getByRole('button', { name: /^save$/i }).click();

      expect(
        await wrote,
        'the CANCELLED form of a new milestone sent a write of the milestones',
      ).toBe(false);

      // NOTHING WAS WRITTEN - no INSERT and no PATCH of the milestones.
      expect(insertCallsOf(state, 'leg_milestones'), 'the CANCELLED form of a new milestone wrote to the database').toEqual([]);
      expect(patchCallsOf(state, 'leg_milestones'), 'the CANCELLED form of a new milestone wrote to the database').toEqual([]);

      // THE ROWS OF THE FAKE ARE UNCHANGED.
      expect(state.milestones).toHaveLength(1);
      expect(state.milestones[0].id).toBe(MILESTONE_ONE.id);
      expect(state.milestones[0].comment).toBe('E2E mocked milestone');

      // AND THE READER IS TOLD THAT NOTHING WAS SAVED.
      await expect(form.locator('[role="alert"]')).toHaveCount(1);
      await expect(form.locator('[role="alert"]')).toHaveText('No change was saved.');
    } finally {
      releaseLegs();
      releaseLoads();
    }

    // THE CANCELLED FORM IS GONE once the paint of the Cancel lands.
    await expect(form).toHaveCount(0);
  });

  test('PR22-D3: the CANCELLED form of the edit of a milestone sends NO write when Save is pressed again', async ({
    context,
    page,
  }) => {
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

    await expect(form).toBeVisible();

    // THE FORM IS FILLED WITH GOOD VALUES - a refusal of the type or of the
    // moment may never hide the defect that is proved here.
    await form.locator('input[name="comment"]').fill('E2E edited cancelled milestone');

    // THE READS OF THE DETAIL ARE HELD - the paint of the Cancel cannot land
    // and the cancelled form stays on the screen.
    const releaseLoads = holdTable(state, 'loads');
    const releaseLegs = holdTable(state, 'legs');

    try {
      const readsBefore = requestsToTheTable(state, 'loads', 'GET');

      // THE CANCEL OF THAT FORM.
      await form.getByRole('button', { name: /^cancel$/i }).click();

      // THE PAINT THAT THE CANCEL ASKED FOR IS HELD: the cancelled form is
      // STILL on the screen and the window of the stale save exists.
      await expect
        .poll(() => requestsToTheTable(state, 'loads', 'GET'))
        .toBeGreaterThan(readsBefore);

      await expect(
        form,
        'the cancelled form of the edit of the milestone is NOT on the screen any more - the window of the stale save does not exist',
      ).toBeVisible();

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'leg_milestones');

      await form.getByRole('button', { name: /^save$/i }).click();

      expect(
        await wrote,
        'the CANCELLED form of the edit of a milestone sent a write of the milestones',
      ).toBe(false);

      // NOTHING WAS WRITTEN - no INSERT and no PATCH of the milestones.
      expect(insertCallsOf(state, 'leg_milestones'), 'the CANCELLED form of the edit of a milestone wrote to the database').toEqual([]);
      expect(patchCallsOf(state, 'leg_milestones'), 'the CANCELLED form of the edit of a milestone wrote to the database').toEqual([]);

      // THE ROW OF THE FAKE IS UNCHANGED.
      expect(state.milestones).toHaveLength(1);
      expect(state.milestones[0].comment).toBe('E2E mocked milestone');

      // AND THE READER IS TOLD THAT NOTHING WAS SAVED.
      await expect(form.locator('[role="alert"]')).toHaveCount(1);
      await expect(form.locator('[role="alert"]')).toHaveText('No change was saved.');
    } finally {
      releaseLegs();
      releaseLoads();
    }

    // THE CANCELLED FORM IS GONE once the paint of the Cancel lands.
    await expect(form).toHaveCount(0);
  });

  test('PR22-D22: the form of a new milestone of leg A sends NO write once leg B opened its own form', async ({
    context,
    page,
  }) => {
    const state = freshState();

    state.role = 'operations';

    // THE SECOND LEG OF THE DRAFT LOAD - the fake has ONE leg of the draft
    // load and the form of the leg A may only be closed by the form of the leg
    // B: a second leg of the draft load is put into the state here.
    state.legs = [
      ...state.legs,
      { ...LEG_TWO, id: '22222222-2222-4222-8222-000000000042', seq: 2 },
    ];

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    // THE FORM OF THE NEW MILESTONE OF THE LEG A - the FIRST button of the
    // screen is the one of the leg A.
    await page.getByRole('button', { name: /^add milestone$/i }).first().click();

    const form = page.locator(FORM.milestoneAdd).first();

    await expect(form).toBeVisible();

    // THE FORM IS FILLED WITH GOOD VALUES - a refusal of the type or of the
    // moment may never hide the defect that is proved here.
    await form.locator('select[name="milestone_type"]').selectOption('border_post');
    await form.locator('input[name="occurred_at"]').fill('2030-01-02T10:30');
    await form.locator('input[name="comment"]').fill('E2E test milestone of the leg A');

    // THE READS OF THE DETAIL ARE HELD - the paint of the second form cannot
    // land and the form of the leg A stays on the screen.
    const releaseLoads = holdTable(state, 'loads');
    const releaseLegs = holdTable(state, 'legs');

    try {
      const readsBefore = requestsToTheTable(state, 'loads', 'GET');

      // THE FORM OF THE NEW MILESTONE OF THE LEG B - the variable of the app
      // points at the leg B now while the form of the leg A is still on the
      // screen.
      await page.getByRole('button', { name: /^add milestone$/i }).nth(1).click();

      // THE PAINT THAT THE SECOND FORM ASKED FOR IS HELD: the form of the leg
      // A is STILL on the screen and the window of the stale save exists.
      await expect
        .poll(() => requestsToTheTable(state, 'loads', 'GET'))
        .toBeGreaterThan(readsBefore);

      await expect(
        form,
        'the form of the new milestone of the leg A is NOT on the screen any more - the window of the stale save does not exist',
      ).toBeVisible();

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'leg_milestones');

      await form.getByRole('button', { name: /^save$/i }).click();

      expect(
        await wrote,
        'the form of the new milestone of the leg A sent a write of the milestones',
      ).toBe(false);

      // NOTHING WAS WRITTEN - no INSERT and no PATCH of the milestones.
      expect(
        insertCallsOf(state, 'leg_milestones'),
        'the form of the new milestone of the leg A wrote to the database',
      ).toEqual([]);
      expect(
        patchCallsOf(state, 'leg_milestones'),
        'the form of the new milestone of the leg A wrote to the database',
      ).toEqual([]);

      // THE ROWS OF THE FAKE ARE UNCHANGED.
      expect(state.milestones).toHaveLength(1);
      expect(state.milestones[0].id).toBe(MILESTONE_ONE.id);
      expect(state.milestones[0].comment).toBe('E2E mocked milestone');

      // AND THE READER IS TOLD THAT NOTHING WAS SAVED.
      await expect(form.locator('[role="alert"]')).toHaveCount(1);
      await expect(form.locator('[role="alert"]')).toHaveText('No change was saved.');
    } finally {
      releaseLegs();
      releaseLoads();
    }

    // THE FORM OF THE LEG A IS GONE - the form of the leg B took its place
    // once the paint of the second form landed.
    await expect(page.locator(FORM.milestoneAdd)).toHaveCount(1);
  });

  test('PR22-D22: the edit form of milestone 1 sends NO write once milestone 2 opened its own edit', async ({
    context,
    page,
  }) => {
    const state = freshState();

    state.role = 'operations';

    // THE TIMELINE OF THE LEG OF THIS LOAD - the milestone of the fake hangs
    // on the leg of the ACTIVE load, so the leg of the draft load had no
    // milestone at all and the form of the edit could never exist.  There are
    // TWO milestones now: the form of the edit of the first one may only be
    // closed by the form of the edit of the second one.
    state.milestones = [{ ...MILESTONE_ONE, leg_id: LEG_TWO.id }, MILESTONE_EARLY];

    await installMock(context, state);
    await signIn(page);

    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    // THE BUTTONS OF THE ROWS OF THE TIMELINE - the rows carry the id of the
    // milestone and the buttons are in the order of the reader.
    const editButtons = page.locator('tr[data-id]').getByRole('button', { name: /^edit$/i });

    // THE EDIT OF THE FIRST MILESTONE.
    await editButtons.first().click();

    const form = page.locator(FORM.milestoneEdit).first();

    await expect(form).toBeVisible();

    // THE FORM IS FILLED WITH GOOD VALUES - a refusal of the type or of the
    // moment may never hide the defect that is proved here.
    await form.locator('input[name="comment"]').fill('E2E edited milestone of the first form');

    // THE READS OF THE DETAIL ARE HELD - the paint of the second form cannot
    // land and the form of the first milestone stays on the screen.
    const releaseLoads = holdTable(state, 'loads');
    const releaseLegs = holdTable(state, 'legs');

    try {
      const readsBefore = requestsToTheTable(state, 'loads', 'GET');

      // THE EDIT OF THE SECOND MILESTONE - the variable of the app points at
      // the second milestone now while the form of the first one is still on
      // the screen.
      await editButtons.nth(1).click();

      // THE PAINT THAT THE SECOND FORM ASKED FOR IS HELD: the form of the
      // first milestone is STILL on the screen and the window of the stale
      // save exists.
      await expect
        .poll(() => requestsToTheTable(state, 'loads', 'GET'))
        .toBeGreaterThan(readsBefore);

      await expect(
        form,
        'the form of the edit of the first milestone is NOT on the screen any more - the window of the stale save does not exist',
      ).toBeVisible();

      // THE BARRIER OF THE NOTHING - a write that must never come.
      const wrote = aWriteCameTo(page, 'leg_milestones');

      await form.getByRole('button', { name: /^save$/i }).click();

      expect(
        await wrote,
        'the form of the edit of the first milestone sent a write of the milestones',
      ).toBe(false);

      // NOTHING WAS WRITTEN - no INSERT and no PATCH of the milestones.
      expect(
        insertCallsOf(state, 'leg_milestones'),
        'the form of the edit of the first milestone wrote to the database',
      ).toEqual([]);
      expect(
        patchCallsOf(state, 'leg_milestones'),
        'the form of the edit of the first milestone wrote to the database',
      ).toEqual([]);

      // THE ROWS OF THE FAKE ARE UNCHANGED.
      expect(state.milestones).toHaveLength(2);
      expect(state.milestones[0].id).toBe(MILESTONE_ONE.id);
      expect(state.milestones[0].comment).toBe('E2E mocked milestone');
      expect(state.milestones[1].id).toBe(MILESTONE_EARLY.id);
      expect(state.milestones[1].comment).toBe('E2E mocked earlier milestone');

      // AND THE READER IS TOLD THAT NOTHING WAS SAVED.
      await expect(form.locator('[role="alert"]')).toHaveCount(1);
      await expect(form.locator('[role="alert"]')).toHaveText('No change was saved.');
    } finally {
      releaseLegs();
      releaseLoads();
    }

    // THE FORM OF THE FIRST MILESTONE IS GONE - the form of the second
    // milestone took its place once the paint of the second form landed.
    await expect(page.locator(FORM.milestoneEdit)).toHaveCount(1);
  });
});
