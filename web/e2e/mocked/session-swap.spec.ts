import { expect, test, type Page } from '@playwright/test';

// ---------------------------------------------------------------------------
// N2b of the review of Dennis (round 3) - THE POP-UP NEVER SURVIVES A CHANGE
// OF THE SESSION.
//
// THE BUG
//   The session of the browser is SHARED by the tabs: it lives in the local
//   storage.  A reset link that is opened in ANOTHER tab exchanges its code
//   for a session - and that session is the session of the browser now.
//
//   Only the branch SIGNED_OUT of onAuthStateChange answered the open
//   pop-ups with NO.  The exchange of a reset link does NOT sign anybody out:
//   it brings a PASSWORD_RECOVERY (of another user or of the same user), and
//   the app took the generic branch: the session became the session of the
//   other tab, the page was painted again - and the pop-up lived on, because
//   it sits in the body of the page and not in the interface.
//
//   The YES of that pop-up then wrote with the token of the OTHER user:
//   supabase-js reads the token of every call from the storage of the
//   browser, and the storage carries the session of the other tab now.
//
// THE TESTS
//   * N2b - a link of the reset for ANOTHER user: the pop-up is closed and NO
//     write goes out at all;
//   * N2c - the session of the storage is changed behind the back of the tab:
//     the YES is refused and the user is told why;
//   * N2d - a link of the reset for the SAME user: the event PASSWORD_RECOVERY
//     closes the pop-up as well - the id of the user does NOT change there,
//     and only the event itself tells the app that the session was taken
//     over by a link of the reset;
//   * KM2 - a sign out in another tab closes the pop-up in the SAME task: the
//     answer of the app may not wait for the next tick of the clock.
//
// THE CLOCK
//   The tests use the REAL clock of the browser and the waits are at the pace
//   of a human: the bug is not a race of the tests, it is what a user sees.
//
// The Supabase of these tests is a FAKE - there is no user, no password and no
// secret in this file.
// ---------------------------------------------------------------------------

import {
  freshState,
  fillLogin,
  flowIdOfVerifier,
  installMock,
  loadRows,
  patchCallsOf,
  rowWithNotes,
  STORAGE_KEY,
  USER_EMAIL,
  USER_EMAIL_TWO,
  USER_ID,
  USER_ID_TWO,
  writeSession,
} from './support/supabase-mock';

/**
 * The message of a pop-up that may not write - the wording of the fix.
 */
const SESSION_CHANGED = 'Your session changed. Nothing was saved - please check and try again.';

/** The code of a link of the reset - a word, never a real code. */
const CODE_OF_LINK = '11111111-aaaa-4bbb-8ccc-222222222222';

/**
 * The pop-up of the confirmation of the closing.
 *
 * @param page the page of the browser
 */
function popUp(page: Page) {
  return page.locator('dialog.confirm');
}

/**
 * Opens the pop-up of the delivery of the load of the tests.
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
 * Signs the fake user in and opens the pop-up of the delivery.
 *
 * @param page the page of the browser
 */
async function signInAndOpenPopUp(page: Page): Promise<void> {
  await page.goto('/login');
  await fillLogin(page);

  await expect(page).toHaveURL(/\/loads/);
  await expect(loadRows(page).first()).toBeVisible();

  await openDeliverPopUp(page);
}

/**
 * Asks for a link of the reset of the password and gives back the id of the
 * flow of PKCE that the browser keeps a verifier for.
 *
 * The SDK stores the verifier of the flow under the key of the session, the
 * name of the flow and "-code-verifier" - and the link of the reset carries
 * that name as "sb_flow_id".  The link can only be exchanged with it.
 *
 * @param page the page of the browser
 * @returns the id of the flow
 */
async function askForResetLink(page: Page): Promise<string> {
  await page.goto('/login');
  await page.locator('input[name="email"]').fill(USER_EMAIL);
  await page.getByRole('button', { name: 'Forgot password' }).click();

  await expect(page.getByText(/on its way to your inbox/)).toBeVisible();

  const flowId = await flowIdOfVerifier(page);

  expect(flowId, 'the browser keeps no code verifier of the link of the reset').not.toBeNull();

  return flowId as string;
}

/**
 * The id of the user whose session the browser holds now.
 *
 * @param page the page of the browser
 * @returns the id of the user, or null when there is no session at all
 */
async function storedUserId(page: Page): Promise<string | null> {
  return page.evaluate((key) => {
    const raw = window.localStorage.getItem(key);

    if (!raw) return null;

    return (JSON.parse(raw) as { user?: { id?: string } }).user?.id ?? null;
  }, STORAGE_KEY);
}

/**
 * Walks to another screen of the office while the pop-up is open.
 *
 * THE POP-UP MAKES THE PAGE INERT
 *   The pop-up of the closing is a MODAL dialog of the browser and the rest of
 *   the page is inert while it is open: the mouse of the reader cannot reach
 *   the nav of the office.  The nav is walked by the CLICK of the page itself
 *   and the browser sends that click even when the page is inert.
 *
 * @param page  the page of the browser
 * @param label the name of the link of the nav - 'Loads' or 'Customers'
 */
async function walkToAnotherScreen(page: Page, label: string): Promise<void> {
  await page.evaluate((name) => {
    const links = [...document.querySelectorAll('a.nav-link')];
    const link = links.find((one) => (one.textContent ?? '').trim() === name);

    if (!(link instanceof HTMLAnchorElement)) throw new Error(`the nav holds no link '${name}'`);

    link.click();
  }, label);
}

test.describe('the pop-up and the session of another tab', () => {
  test('N2b: a reset link for another user in another tab closes the pop-up and Yes never writes', async ({
    context,
    page,
  }) => {
    const state = freshState();
    await installMock(context, state);

    // TAB A - signed out: the link of the reset is asked for.  The browser
    // keeps the code VERIFIER of that link.
    const flowId = await askForResetLink(page);

    // TAB A - the normal user signs in.  The verifier of the link stays.
    await fillLogin(page);
    await expect(page).toHaveURL(/\/loads/);
    await expect(loadRows(page).first()).toBeVisible();

    // the pop-up of the delivery is open
    await openDeliverPopUp(page);

    // TAB B - the link of the reset of ANOTHER user
    const other = await context.newPage();

    await other.goto(`/reset-password?code=${CODE_OF_LINK}&sb_flow_id=${flowId}`);

    // the exchange really happened
    await expect.poll(() => state.pkceCalls.length, { timeout: 20_000 }).toBeGreaterThan(0);

    // and it really answered with the session of the OTHER user - the session
    // of the browser is SHARED by the tabs
    await expect.poll(() => storedUserId(page), { timeout: 20_000 }).toBe(USER_ID_TWO);

    // at the pace of a human: the app of tab A hears of the event
    await page.waitForTimeout(2000);

    // THE POP-UP MUST BE GONE - it may not wait on the session of another
    // user, and its YES may not write under that session
    const open = await popUp(page).count();

    if (open > 0) {
      await popUp(page).getByRole('button', { name: /^yes$/i }).click();
      await page.waitForTimeout(1000);
    }

    expect.soft(open, 'the pop-up of the closing survived the session of another user').toBe(0);

    // NO write at all - and never one under the session of the other user
    const writes = patchCallsOf(state, 'loads');

    expect.soft(writes, 'a write went out under the session of another user').toHaveLength(0);
    expect.soft(writes.map((call) => call.sub)).not.toContain(USER_ID_TWO);
  });

  test('N2c: Yes is refused when the stored session changed before tab A heard of it', async ({
    context,
    page,
  }) => {
    const state = freshState();
    await installMock(context, state);

    await signInAndOpenPopUp(page);

    // THE SESSION OF THE STORAGE IS CHANGED - a write in the SAME tab fires
    // NO event of the storage, so the app of this tab hears nothing of it.
    // The session of the OTHER user is now the session of the browser.
    await writeSession(page, 3600, USER_ID_TWO, USER_EMAIL_TWO);

    await popUp(page).getByRole('button', { name: /^yes$/i }).click();

    // the write would have gone out - give it the time to go out
    await page.waitForTimeout(1000);

    // NO write may leave the browser
    const writes = patchCallsOf(state, 'loads');

    expect.soft(writes, 'a write went out under a session that the tab had not heard of').toHaveLength(0);
    expect.soft(writes.map((call) => call.sub)).not.toContain(USER_ID_TWO);

    // and the user is told that nothing was saved
    const row = rowWithNotes(page, 'E2E mocked load').first();

    await expect.soft(row.getByRole('alert')).toHaveText(SESSION_CHANGED);
  });

  test('N2d: a reset link for the same user in another tab closes the pop-up too', async ({
    context,
    page,
  }) => {
    const state = freshState();

    // THE SAME USER - the event of the session carries the id of the user
    // that is already signed in.  Only the event PASSWORD_RECOVERY itself
    // tells the app that the session was taken over by a link of the reset.
    state.pkceUserId = USER_ID;

    await installMock(context, state);

    const flowId = await askForResetLink(page);

    await fillLogin(page);
    await expect(page).toHaveURL(/\/loads/);
    await expect(loadRows(page).first()).toBeVisible();

    await openDeliverPopUp(page);

    const other = await context.newPage();

    await other.goto(`/reset-password?code=${CODE_OF_LINK}&sb_flow_id=${flowId}`);

    await expect.poll(() => state.pkceCalls.length, { timeout: 20_000 }).toBeGreaterThan(0);

    await page.waitForTimeout(2000);

    const open = await popUp(page).count();

    if (open > 0) {
      await popUp(page).getByRole('button', { name: /^yes$/i }).click();
      await page.waitForTimeout(1000);
    }

    expect.soft(open, 'the pop-up of the closing survived the event PASSWORD_RECOVERY').toBe(0);
    expect.soft(
      patchCallsOf(state, 'loads'),
      'a write went out after the event PASSWORD_RECOVERY',
    ).toHaveLength(0);
  });
});

test.describe('the pop-up and the sign out of another tab', () => {
  test('KM2: a log out in another tab closes the pop-up in the same task', async ({
    context,
    page,
  }) => {
    const state = freshState();
    await installMock(context, state);

    await signInAndOpenPopUp(page);

    // THE PROBE - a channel of the browser that the app does not know.  The
    // channel of the app was made when the page was opened, and the browser
    // hands the message of the other tab to the channels in the order they
    // were made: the probe therefore looks at the page AFTER the app has
    // heard the event of the session and BEFORE any other task ran.
    await page.evaluate((name) => {
      const probe = new BroadcastChannel(name);
      const win = window as unknown as { __probe?: { dialogs: number; event: string } };

      win.__probe = { dialogs: -1, event: '' };

      probe.addEventListener('message', (event) => {
        const data = event.data as { event?: string } | null;

        win.__probe = {
          event: data?.event ?? '',
          dialogs: document.querySelectorAll('dialog.confirm').length,
        };
      });
    }, STORAGE_KEY);

    // THE WORK OF THE APP IS HELD BACK - the app leaves the answer of the
    // event to the next tick of the clock, and the test wants to see the page
    // in the very task of the event.  The timers of zero milliseconds are
    // therefore put back by five seconds - and only they.
    await page.evaluate(() => {
      const original = window.setTimeout.bind(window);
      const held = window as unknown as { __holdTimers?: boolean };

      held.__holdTimers = true;

      window.setTimeout = ((fn: TimerHandler, delay?: number, ...rest: unknown[]) => {
        if (held.__holdTimers && delay === 0) return original(fn, 5000, ...rest);

        return original(fn, delay, ...rest);
      }) as typeof window.setTimeout;
    });

    // THE OTHER TAB SIGNS OUT
    const other = await context.newPage();

    await other.goto('/loads');
    await expect(loadRows(other).first()).toBeVisible();

    await other.getByRole('button', { name: /log ?out/i }).click();
    await expect(other).toHaveURL(/\/login/);

    // THE PROBE SAW THE EVENT - it is the moment right after the app heard it
    await expect
      .poll(
        async () =>
          page.evaluate(
            () => (window as unknown as { __probe?: { event: string } }).__probe?.event ?? '',
          ),
        { timeout: 20_000 },
      )
      .toBe('SIGNED_OUT');

    const seen = await page.evaluate(
      () => (window as unknown as { __probe?: { dialogs: number } }).__probe?.dialogs ?? -1,
    );

    // THE POP-UP MUST BE GONE IN THE SAME TASK - the answer of the app may
    // not wait for the next tick of the clock
    expect.soft(seen, 'the pop-up of the closing was still open in the task of the event').toBe(0);

    // and NO write may go out
    await page.waitForTimeout(500);

    expect.soft(
      patchCallsOf(state, 'loads'),
      'a write went out after the sign out of the other tab',
    ).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// PR23-R2S - THE LATE ANSWER OF A CLOSING PAINTS NOTHING (SHOULD-FIX 1).
//
// THE BUG
//   The answer of the closing of a record is written into the SHARED map of
//   the errors of the app - and it is written there BEFORE the app asks
//   whether the reader is still on the screen that asked.  The reader of a
//   screen of the closing may walk away while the answer is on its way: the
//   refusal of that answer belongs to a screen that is GONE and it may never
//   be painted on the row that is on the screen now.
//
// THE CONTROL
//   N2c above is the answer of the SAME screen: the reader did not move and
//   the refusal belongs to the row that is in front of him.
//
// THE TEST
//   The stored session is changed behind the back of the tab (no event of the
//   storage, so the app hears nothing of it), the reader walks away to
//   another screen while the pop-up of the closing is open, he answers Yes
//   there - and the answer of screen A paints NOTHING on screen A when the
//   reader comes back to it.
// ---------------------------------------------------------------------------

test.describe('the late answer of a closing', () => {
  test('PR23-R2S close: a late session-changed answer of screen A paints nothing on screen A after the reader moved away and came back', async ({
    context,
    page,
  }) => {
    const state = freshState();
    await installMock(context, state);

    // SCREEN A - the loads, with the pop-up of the delivery open.
    await signInAndOpenPopUp(page);

    // THE SESSION OF THE STORAGE IS CHANGED - a write in the SAME tab fires
    // NO event of the storage, so the app of this tab hears nothing of it.
    // The session of the OTHER user is now the session of the browser.
    await writeSession(page, 3600, USER_ID_TWO, USER_EMAIL_TWO);

    // THE READER WALKS AWAY - the pop-up of the closing lives in the body of
    // the page and it stays open, and the answer that it carries belongs to a
    // screen that is NOT on the page any more.
    await walkToAnotherScreen(page, 'Customers');

    await expect(page).toHaveURL(/\/customers/);

    // THE ANSWER COMES LATE - the Yes of the pop-up of screen A.
    await popUp(page).getByRole('button', { name: /^yes$/i }).click();

    // the answer needs the time of a human
    await page.waitForTimeout(1000);

    // NO write may leave the browser - the session of the storage is not the
    // session of the click.
    expect.soft(
      patchCallsOf(state, 'loads'),
      'a write went out under a session that the tab had not heard of',
    ).toHaveLength(0);

    // THE READER COMES BACK - the screen of the row A is painted again.
    await walkToAnotherScreen(page, 'Loads');

    await expect(loadRows(page).first()).toBeVisible();

    // AND THE REFUSAL OF THE LATE ANSWER IS NOT THERE - it belongs to the
    // screen that is gone and the row of screen A may never carry it.
    const row = rowWithNotes(page, 'E2E mocked load').first();

    await expect.soft(row.getByRole('alert'), 'the late refusal was painted on the row of screen A').toHaveCount(0);
    await expect.soft(page.getByText(SESSION_CHANGED), 'the late refusal was painted on the page').toHaveCount(0);
  });
});

