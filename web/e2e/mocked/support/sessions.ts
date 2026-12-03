import { expect, type BrowserContext, type Page } from '@playwright/test';

import { STORAGE_KEY, writeSession } from './supabase-mock';

// ---------------------------------------------------------------------------
// THE SESSIONS OF THE TABS OF A BROWSER.
//
//   The session of a browser is SHARED by its tabs: a tab that signs in as
//   another user tells the other tabs of that browser of the session that it
//   found, and the app of those tabs hears it.  These helpers are the way to
//   prove that a tab heard of a session BEFORE the test goes on - a test that
//   waits for a thing that may not happen proves nothing.
//
//   THEY LIVE HERE AND NOT IN A SPEC
//     The specs of UI-2A and the specs of UI-3 need the very same probe of
//     the sessions, and a helper that is written twice is a helper that one
//     day answers something else.
// ---------------------------------------------------------------------------

/**
 * The probe of the session - what this tab heard of.
 *
 *   The SDK of Supabase tells the other tabs of a browser of a session that
 *   changed on the channel of the storage of that browser, and the app of
 *   this tab hears the very same message.  The probe listens on that channel:
 *   it is the way to prove that this tab heard of the session BEFORE the test
 *   goes on - a test that waits for a thing that may not happen proves
 *   nothing.
 *
 * @param page the page of the browser
 */
export async function listenForSessions(page: Page): Promise<void> {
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
export async function heardUsers(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const win = window as unknown as { __sessions?: string[] };

    return win.__sessions ?? [];
  });
}

/**
 * The other tab of the same browser signs in - the session of a browser is
 * SHARED by its tabs.
 *
 * @param context the browser
 * @param page    the page that waits for the session
 * @param userId  the id of the user of the session
 * @param email   the e-mail of the user of the session
 */
export async function otherTabSignsIn(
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
  // tab of that browser reads.
  await writeSession(other, 3600, userId, email);

  // ONLY THE SESSIONS FROM HERE ON COUNT
  await page.evaluate(() => {
    const win = window as unknown as { __sessions?: string[] };

    win.__sessions = [];
  });

  // THE TAB READS THE SESSION AGAIN - the SDK of that tab reads the storage
  // when it starts and it tells the other tabs of the session that it found.
  await other.reload();
}

/**
 * Waits until this tab heard of a session of a user.
 *
 * @param page   the page of the browser
 * @param userId the id of the user of the session
 */
export async function waitForTheSessionOf(page: Page, userId: string): Promise<void> {
  await expect.poll(() => heardUsers(page), { timeout: 20_000 }).toContain(userId);

  // at the pace of a human
  await page.waitForTimeout(2000);
}
