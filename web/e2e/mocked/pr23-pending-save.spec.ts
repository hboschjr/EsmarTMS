import { expect, test } from '@playwright/test';

import {
  CUSTOMER_ONE,
  freshState,
  holdWrites,
  insertCallsOf,
  installMock,
  loadWithNotes,
  USER_ID,
  USER_ID_TWO,
  USER_EMAIL_TWO,
} from './support/supabase-mock';
import { createLoadButton, FORM, signIn } from './support/ui2a';
import { listenForSessions, otherTabSignsIn, waitForTheSessionOf } from './support/sessions';

// ---------------------------------------------------------------------------
// THE SAVE THAT IS STILL ON ITS WAY - PR23, SF-e.
//
// WHAT IS PROVED HERE
//   * the Save of a reader that is GONE does NOT swallow the Save of the
//     reader that came after him: the write of B goes out while the write of
//     A is still held;
//   * the answer of A does NOT navigate into the load of A and does NOT take
//     the screen of B away: the form of the new load of B is still there;
//   * when the write of B is answered the screen opens the load of B, and the
//     two writes carry their own notes and their own session.
//
// THE TWO GATES
//   The write of A and the write of B are held by a gate each.  The release of
//   the gate of A may not take the gate of B away - the mock keeps the gate
//   that belongs to the release.
//
// THE BASE OF THIS TEST
//   RED on the base (main@beb4399): the flag of the writing of A is still true
//   when B saves, so the Save of B returns WITHOUT a write and the count of
//   the inserts stays 1.  The test fails on that count and on nothing else.
//
// The Supabase of this test is a FAKE - there is no user, no password and no
// secret in this file.
// ---------------------------------------------------------------------------

test.setTimeout(120_000);

/** The notes of the load of A. */
const NOTES_A = 'PR23 by A';

/** The notes of the load of B. */
const NOTES_B = 'PR23 by B';

/**
 * The fields of the body of an insert.
 *
 *   The body of the client is the object of the load - and the fake keeps it
 *   as it was sent, so a test may read the notes of the write.
 *
 * @param body the body that the browser sent
 * @returns the fields of the body
 */
function fieldsOf(body: unknown): Record<string, unknown> {
  const record = body as Record<string, unknown> | Array<Record<string, unknown>> | null;

  if (Array.isArray(record)) {
    return record[0] ?? {};
  }

  return record ?? {};
}

test(
  'PR23-E01 create-load: a Save of user A that is still on its way does not swallow the Save of user B nor navigate B',
  async ({ context, page }) => {
    const s = freshState();

    s.role = 'operations';

    await installMock(context, s);
    await signIn(page);

    // THE SCREEN OF A
    await createLoadButton(page).click();

    const formA = page.locator(FORM.loadCreate);

    await expect(formA).toBeVisible();
    await formA.locator('select[name="kind"]').selectOption('LC');
    await formA.locator('select[name="customer_id"]').selectOption(CUSTOMER_ONE.id);
    await formA.locator('input[name="notes"]').fill(NOTES_A);
    await formA.locator('input[name="load_value_zar"]').fill('1000.00');

    let relA: (() => void) | null = null;
    let relB: (() => void) | null = null;

    try {
      // THE WRITE OF A IS HELD - it goes out and the fake keeps the answer.
      relA = holdWrites(s);
      await formA.getByRole('button', { name: /^save$/i }).click();
      await expect.poll(() => insertCallsOf(s, 'loads').length).toBe(1);

      // THE ANSWER OF A IS WATCHED FOR - it comes when the test lets it.
      const answerOfA = page.waitForResponse((response) =>
        (response.request().postData() ?? '').includes(NOTES_A),
      );

      // B SIGNS IN FROM ANOTHER TAB OF THE SAME BROWSER
      await listenForSessions(page);
      await otherTabSignsIn(context, page, USER_ID_TWO, USER_EMAIL_TWO);
      await waitForTheSessionOf(page, USER_ID_TWO);

      // THE SCREEN OF B
      await expect(createLoadButton(page)).toBeVisible({ timeout: 20_000 });

      // THE WRITE OF B IS HELD BY A GATE OF ITS OWN
      relB = holdWrites(s);

      await createLoadButton(page).click();

      const formB = page.locator(FORM.loadCreate);

      await expect(formB).toBeVisible();
      await formB.locator('select[name="kind"]').selectOption('LC');
      await formB.locator('select[name="customer_id"]').selectOption(CUSTOMER_ONE.id);
      await formB.locator('input[name="notes"]').fill(NOTES_B);
      await formB.locator('input[name="load_value_zar"]').fill('2000.00');
      await formB.getByRole('button', { name: /^save$/i }).click();

      // THE WRITE OF B GOES OUT - on the base it is swallowed by the flag of
      // the writing of A and the count of the inserts stays 1.
      await expect.poll(() => insertCallsOf(s, 'loads').length, { timeout: 5000 }).toBe(2);

      // THE ANSWER OF B IS WATCHED FOR - it comes when the test lets it.
      const answerOfB = page.waitForResponse((response) =>
        (response.request().postData() ?? '').includes(NOTES_B),
      );

      // A ANSWERS NOW
      relA();
      relA = null;

      await answerOfA;

      // THE ROW OF A IS IN THE FAKE NOW
      await expect
        .poll(() => loadWithNotes(s, NOTES_A)?.id ?? null, { timeout: 10_000 })
        .not.toBeNull();

      const idA = loadWithNotes(s, NOTES_A)?.id ?? '';

      // A DID NOT NAVIGATE INTO ITS OWN LOAD AND DID NOT TAKE THE SCREEN OF B
      // AWAY.  The window is five observations of the poll, so that a
      // navigation that comes late is still seen.
      let observations = 0;

      await expect
        .poll(
          async () => {
            const url = page.url();

            if (new RegExp(`/loads/${idA}`).test(url)) {
              throw new Error(`A navigated into its own load: ${url}`);
            }

            if (!(await page.locator(FORM.loadCreate).isVisible())) {
              throw new Error(`the form of B is gone: ${url}`);
            }

            observations += 1;

            return observations;
          },
          {
            timeout: 15_000,
            intervals: [200, 200, 200, 200, 200, 200, 200, 200, 200, 200],
          },
        )
        .toBeGreaterThanOrEqual(5);

      // B ANSWERS NOW
      relB();
      relB = null;

      await answerOfB;

      // THE ROW OF B IS IN THE FAKE NOW
      await expect
        .poll(() => loadWithNotes(s, NOTES_B)?.id ?? null, { timeout: 10_000 })
        .not.toBeNull();

      const idB = loadWithNotes(s, NOTES_B)?.id ?? '';

      // THE SCREEN OPENS THE LOAD OF B
      await expect.poll(() => page.url(), { timeout: 20_000 }).toMatch(new RegExp(`/loads/${idB}`));

      // THE TWO WRITES CARRY THEIR OWN NOTES AND THEIR OWN SESSION
      const calls = insertCallsOf(s, 'loads');

      expect(calls.length).toBe(2);
      expect(fieldsOf(calls[0].body).notes).toBe(NOTES_A);
      expect(calls[0].sub).toBe(USER_ID);
      expect(fieldsOf(calls[1].body).notes).toBe(NOTES_B);
      expect(calls[1].sub).toBe(USER_ID_TWO);
    } finally {
      // EVERY GATE IS RELEASED - a test that leaves a gate closed hangs the
      // next test of the fake.
      relA?.();
      relB?.();
    }
  },
);
