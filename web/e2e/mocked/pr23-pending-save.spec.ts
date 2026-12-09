import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';

import {
  CUSTOMER_ONE,
  freshState,
  holdWrites,
  insertCallsOf,
  installMock,
  LEG_MONEY,
  LEG_MONEY_NEW,
  LEG_TWO,
  LOAD_DRAFT,
  LOAD_MONEY,
  LOAD_ONE,
  LOAD_TWO,
  loadWithNotes,
  MILESTONE_ONE,
  moneyFixtures,
  patchCallsOf,
  rowWithNotes,
  TRANSPORTER_ONE,
  USER_ID,
  USER_ID_TWO,
  USER_EMAIL_TWO,
  VEHICLE_ONE,
  type MockFinancial,
  type MockLeg,
  type MockState,
} from './support/supabase-mock';
import {
  activateButton,
  addLegButton,
  createLoadButton,
  FORM,
  loadEditButton,
  signIn,
} from './support/ui2a';
import { moneyForm, moneySection } from './support/ui2b';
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
//   THE ONE EXCEPTION - E11, THE CLOSING
//     The closing does NOT take the flag of the writing: the write of B goes
//     out on the base as well.  The defect of that handler is the ANSWER of
//     A, which paints the closing of A on the screen of B, and the test fails
//     on that row and on nothing else.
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

// ---------------------------------------------------------------------------
// E01b - THE LOCK OF THE WRITER THAT CAME AFTER.
//
// THE QUESTION
//   The write of A ends while the write of B is STILL on its way.  The end of
//   the write of A may NOT give the lock of B back: the lock belongs to the
//   writer that took it, and a writer that is gone may not unlock a writer
//   that is writing.
//
// THE PROOF
//   While the write of B is held, the Save of B is pressed AGAIN - the button
//   is made clickable again with the page itself, because the question is
//   the LOCK and not the button.  The count of the inserts of the loads must
//   stay 2: the lock of B was not given back by the end of the write of A.
//
// THE RED ON THE MUTANT
//   The mutant gives the lock back to EVERY writer - the token is thrown away
//   and `writing = 0` - so the end of the write of A unlocks the write of B,
//   the second Save of B goes out and the count of the inserts becomes 3.
//
// The Supabase of this test is a FAKE - there is no user, no password and no
// secret in this file.
// ---------------------------------------------------------------------------

test(
  'PR23-E01b create-load: the end of the write of user A does not give back the lock that user B holds',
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

      const formB = page.locator(FORM.loadCreate).first();

      await expect(formB).toBeVisible();
      await formB.locator('select[name="kind"]').selectOption('LC');
      await formB.locator('select[name="customer_id"]').selectOption(CUSTOMER_ONE.id);
      await formB.locator('input[name="notes"]').fill(NOTES_B);
      await formB.locator('input[name="load_value_zar"]').fill('2000.00');
      await formB.getByRole('button', { name: /^save$/i }).click();

      // THE WRITE OF B GOES OUT AND IS HELD BY THE GATE OF B.
      await expect.poll(() => insertCallsOf(s, 'loads').length, { timeout: 5000 }).toBe(2);

      // A ANSWERS NOW - the write of A ENDS here, while the write of B is
      // still on its way.
      relA();
      relA = null;

      await answerOfA;

      // THE ROW OF A IS IN THE FAKE NOW
      await expect
        .poll(() => loadWithNotes(s, NOTES_A)?.id ?? null, { timeout: 10_000 })
        .not.toBeNull();

      // THE FORM OF B IS STILL THERE - the answer of A may not close it.
      if (!(await formB.isVisible())) {
        throw new Error(
          `the form of B is gone - the answer of A closed it: ${page.url()}`,
        );
      }

      // THE FORM OF B IS THE FORM OF B - it carries the notes of B.
      if ((await formB.locator('input[name="notes"]').inputValue()) !== NOTES_B) {
        throw new Error('the form that is on the screen does not carry the notes of B');
      }

      // THE SAVE OF B IS PRESSED AGAIN - the button is dead while the write
      // of B is on its way, so the test makes it clickable again with the
      // page itself.  THE QUESTION IS THE LOCK and not the button.
      const saveOfB = formB.getByRole('button', { name: /^save$/i });

      await expect(saveOfB).toBeVisible({ timeout: 10_000 });

      const clickable = await saveOfB.evaluate((node) => {
        const button = node as HTMLButtonElement;

        button.disabled = false;

        return !button.disabled;
      });

      expect(clickable, 'the Save button of B could not be made clickable again').toBe(true);

      await saveOfB.click({ timeout: 10_000 });

      // THE LOCK OF B WAS NOT GIVEN BACK - the count of the inserts stays 2.
      // The window is FIVE observations of the poll, and there is NO sleep.
      let observations = 0;

      await expect
        .poll(
          async () => {
            const inserts = insertCallsOf(s, 'loads').length;

            if (inserts !== 2) {
              throw new Error(
                `the lock of B was given back by the end of the write of A: the count of the inserts is ${inserts}`,
              );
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
    } finally {
      // EVERY GATE IS RELEASED - a test that leaves a gate closed hangs the
      // next test of the fake.
      relA?.();
      relB?.();
      relA = null;
      relB = null;
    }

    // B ANSWERS NOW - the insert of B completes.
    await expect
      .poll(() => loadWithNotes(s, NOTES_B)?.id ?? null, { timeout: 15_000 })
      .not.toBeNull();
  },
);

// ---------------------------------------------------------------------------
// THE MARKERS OF THE TWO WRITES
//
//   The write of A and the write of B carry their OWN text - the address of
//   the leg, the depot of the load - so that a test may tell the two writes
//   apart in the body of the write, in the answer of the write and on the
//   screen of B.
// ---------------------------------------------------------------------------

/** The text that the write of A carries. */
const MARK_A = 'PR23 by A';

/** The text that the write of B carries. */
const MARK_B = 'PR23 by B';

// ---------------------------------------------------------------------------
// THE HELPERS OF THE TESTS THAT FOLLOW
//
//   The tests below are the ONE case of SF-e with one handler each: the leg
//   that is added, the load that is activated, the fields of the load that are
//   edited, the leg that is edited, the milestone that is added, the milestone
//   that is edited, the money that is added, the money that is edited, the
//   money that is locked and the record that is closed.  The steps of the case
//   are the SAME for all of them, so they live here - once.
// ---------------------------------------------------------------------------

/**
 * The alerts that are on the screen - the texts of them.
 *
 * @param page the page of the browser
 * @returns the texts of the alerts that are visible
 */
async function visibleAlertTexts(page: Page): Promise<string[]> {
  const alerts = page.getByRole('alert');
  const count = await alerts.count();
  const texts: string[] = [];

  for (let index = 0; index < count; index += 1) {
    const alert = alerts.nth(index);

    if (await alert.isVisible()) {
      texts.push((await alert.innerText()).trim());
    }
  }

  return texts;
}

/**
 * B SIGNS IN FROM ANOTHER TAB OF THE SAME BROWSER.
 *
 *   The session of a browser is SHARED by its tabs: the session of the tab
 *   that signs in takes the session of the tab that waits for it.  The test
 *   waits until this tab HEARD of the session of B - a test that waits for a
 *   thing that may not happen proves nothing.
 *
 * @param context the browser
 * @param page    the page that waits for the session
 */
async function switchToUserB(context: BrowserContext, page: Page): Promise<void> {
  await listenForSessions(page);
  await otherTabSignsIn(context, page, USER_ID_TWO, USER_EMAIL_TWO);
  await waitForTheSessionOf(page, USER_ID_TWO);
}

/**
 * THE SCREEN OF B - the detail of the load.
 *
 *   The app may keep the screen of the load when the reader changes, and it
 *   may send the new reader to the list of the loads.  The load is opened from
 *   the list with a CLICK of the interface and NEVER with a reload of the
 *   page: a reload of the page would take the write of A - that is still on
 *   its way - away.
 *
 * @param page    the page of the browser
 * @param loadId  the id of the load
 * @param loadcon the loadcon of the load - it tells the rows of the list apart
 */
async function openTheLoadScreenOfB(page: Page, loadId: string, loadcon: string): Promise<void> {
  const wanted = `/loads/${loadId}`;

  if (new URL(page.url()).pathname !== wanted) {
    const open = page
      .getByRole('row')
      .filter({ hasText: loadcon })
      .getByRole('button', { name: /^open$/i });

    await expect(open).toBeVisible({ timeout: 20_000 });
    await open.click();
  }

  await expect(page).toHaveURL(new RegExp(`${wanted}$`), { timeout: 20_000 });
}

/**
 * THE FORM OF B - the app may REFUSE to open it while the write of A is on
 * its way: the lock of the writing of A is still held and the screen of the
 * new reader is still closed.  That is the defect itself.
 *
 *   The wait is BOUNDED and the test does NOT insist that the form is there:
 *   the PROOF of the defect is the COUNT of the writes, not the form.  The
 *   form is filled and saved when the app opened it - and on the base it
 *   does not, so the count of the writes stays 1.
 *
 * @param form the form of B
 * @returns true when the form is on the screen
 */
async function openTheFormOfB(form: Locator): Promise<boolean> {
  await expect(form).toBeVisible({ timeout: 10_000 }).catch(() => undefined);

  return await form.first().isVisible();
}

/**
 * THE ANSWER OF A DOES NOT TOUCH THE SCREEN OF B.
 *
 *   The answer of A is LATE: the write of A went out before the reader
 *   changed and its answer comes after the reader changed.  The answer of A
 *   may not paint an alert of its own, may not move the screen and may not
 *   take the form of B away.
 *
 *   The window is FIVE observations of the poll, so that an answer that comes
 *   late is still seen.  There is NO waitForTimeout here: the poll IS the
 *   wait.
 *
 * @param page         the page of the browser
 * @param marker       the text that the write of A carries - null when the
 *                     write of A carries no text of its own
 * @param alertsBefore the alerts that were on the screen BEFORE the answer of
 *                     A came
 * @param form         the form of B - null when there is no form
 * @param path         the path of the screen of B
 */
async function expectTheScreenOfBIsUntouched(
  page: Page,
  marker: string | null,
  alertsBefore: string[],
  form: Locator | null,
  path: string,
): Promise<void> {
  // THE HANDLER OF THE ANSWER OF A RUNS - the microtasks of an answer are
  // drained before the next task of the browser, and the task below IS that
  // next task.
  await page.evaluate(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  let observations = 0;

  await expect
    .poll(
      async () => {
        const url = page.url();

        // THE URL DID NOT MOVE
        if (new URL(url).pathname !== path) {
          throw new Error(`the screen moved away: ${url}`);
        }

        // NO ALERT CAME AND NO ALERT CARRIES THE TEXT OF A
        const alerts = await visibleAlertTexts(page);

        for (const text of alerts) {
          if (!alertsBefore.includes(text)) {
            throw new Error(`a new alert came to the screen of B: ${text}`);
          }

          if (marker !== null && text.includes(marker)) {
            throw new Error(`the screen of B shows the answer of A: ${text}`);
          }
        }

        // THE FORM OF B IS STILL THERE
        if (form !== null && !(await form.first().isVisible())) {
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
}

// ---------------------------------------------------------------------------
// E02 - THE LEG THAT IS ADDED (handleSaveLeg - an INSERT into the legs).
//
// THE RED ON THE BASE
//   The flag of the writing of A is still true when B saves, so the Save of B
//   returns WITHOUT a write and the count of the inserts stays 1.  The test
//   fails on that count and on nothing else.
// ---------------------------------------------------------------------------

test(
  'PR23-E02 add-leg: a Save of user A that is still on its way does not swallow the Save of user B nor close the form of B',
  async ({ context, page }) => {
    const s = freshState();

    s.role = 'operations';

    await installMock(context, s);
    await signIn(page);

    // THE SCREEN OF A - the load of the draft and the form of a new leg
    await page.goto(`/loads/${LOAD_DRAFT.id}`);
    await expect(addLegButton(page)).toBeVisible();

    await addLegButton(page).click();

    const formA = page.locator(FORM.legAdd);

    await expect(page.locator(FORM.legAdd)).toHaveCount(1);
    await expect(formA).toBeVisible();
    await formA.locator('select[name="transporter_id"]').selectOption(TRANSPORTER_ONE.id);
    await formA.locator('select[name="vehicle_id"]').selectOption(VEHICLE_ONE.id);
    await formA.locator('input[name="loading_address"]').fill(MARK_A);
    await formA.locator('input[name="offloading_address"]').fill('E2E Test Port');

    let relA: (() => void) | null = null;
    let relB: (() => void) | null = null;

    try {
      // THE WRITE OF A IS HELD - it goes out and the fake keeps the answer.
      relA = holdWrites(s);
      await formA.getByRole('button', { name: /^save$/i }).click();
      await expect.poll(() => insertCallsOf(s, 'legs').length).toBe(1);

      // THE ANSWER OF A IS WATCHED FOR - it comes when the test lets it.
      const answerOfA = page.waitForResponse((response) =>
        (response.request().postData() ?? '').includes(MARK_A),
      );

      // B SIGNS IN FROM ANOTHER TAB OF THE SAME BROWSER
      await switchToUserB(context, page);

      // THE SCREEN OF B - the load of the draft, again
      await openTheLoadScreenOfB(page, LOAD_DRAFT.id, LOAD_DRAFT.loadcon ?? '');
      await expect(addLegButton(page)).toBeVisible({ timeout: 20_000 });

      // THE WRITE OF B IS HELD BY A GATE OF ITS OWN
      relB = holdWrites(s);

      await addLegButton(page).click();

      const formB = page.locator(FORM.legAdd);

      await expect(page.locator(FORM.legAdd)).toHaveCount(1);
      await expect(formB).toBeVisible();
      await formB.locator('select[name="transporter_id"]').selectOption(TRANSPORTER_ONE.id);
      await formB.locator('select[name="vehicle_id"]').selectOption(VEHICLE_ONE.id);
      await formB.locator('input[name="loading_address"]').fill(MARK_B);
      await formB.locator('input[name="offloading_address"]').fill('E2E Test Port');

      const saveOfB = formB.getByRole('button', { name: /^save$/i });

      await expect(saveOfB).toBeVisible();

      // THE CLICK OF B - the button may be DEAD while the write of A is on
      // its way (that is the defect), so the click is bounded and the PROOF
      // is the count of the writes below.
      await saveOfB.click({ force: true, timeout: 10_000 }).catch(() => undefined);

      // THE WRITE OF B GOES OUT - on the base it is swallowed by the flag of
      // the writing of A and the count of the inserts stays 1.
      await expect
        .poll(() => insertCallsOf(s, 'legs').length, { timeout: 5000 })
        .toBe(2);

      // THE ANSWER OF B IS WATCHED FOR - it comes when the test lets it.
      const answerOfB = page.waitForResponse((response) =>
        (response.request().postData() ?? '').includes(MARK_B),
      );

      // THE ALERTS THAT ARE ON THE SCREEN BEFORE A ANSWERS
      const alertsBefore = await visibleAlertTexts(page);

      // A ANSWERS NOW
      relA();
      relA = null;

      await answerOfA;

      // A DID NOT TAKE THE SCREEN OF B AWAY - the form of the leg of B is
      // still there and the screen did not move.
      await expectTheScreenOfBIsUntouched(
        page,
        MARK_A,
        alertsBefore,
        formB,
        `/loads/${LOAD_DRAFT.id}`,
      );

      // B ANSWERS NOW
      relB();
      relB = null;

      await answerOfB;

      // THE TWO WRITES CARRY THEIR OWN ADDRESS AND THEIR OWN SESSION
      const calls = insertCallsOf(s, 'legs');

      expect(calls.length).toBe(2);
      expect(fieldsOf(calls[0].body).loading_address).toBe(MARK_A);
      expect(calls[0].sub).toBe(USER_ID);
      expect(fieldsOf(calls[1].body).loading_address).toBe(MARK_B);
      expect(calls[1].sub).toBe(USER_ID_TWO);
    } finally {
      // EVERY GATE IS RELEASED - a test that leaves a gate closed hangs the
      // next test of the fake.
      relA?.();
      relB?.();
    }
  },
);

// ---------------------------------------------------------------------------
// E03 - THE LOAD THAT IS ACTIVATED (handleActivate - a PATCH of the loads).
//
// THE RED ON THE BASE
//   The flag of the writing of A is still true when B activates, so the write
//   of B returns WITHOUT a write and the count of the writes stays 1.  The
//   test fails on that count and on nothing else.
// ---------------------------------------------------------------------------

test(
  'PR23-E03 activate: a Save of user A that is still on its way does not swallow the Save of user B nor touch the screen of B',
  async ({ context, page }) => {
    const s = freshState();

    s.role = 'operations';

    await installMock(context, s);
    await signIn(page);

    // THE SCREEN OF A - the load of the draft and the button that activates it
    await page.goto(`/loads/${LOAD_DRAFT.id}`);
    await expect(activateButton(page)).toBeVisible();

    let relA: (() => void) | null = null;
    let relB: (() => void) | null = null;

    try {
      // THE WRITE OF A IS HELD - it goes out and the fake keeps the answer.
      relA = holdWrites(s);
      await activateButton(page).click();
      await expect.poll(() => patchCallsOf(s, 'loads').length).toBe(1);

      // THE ANSWER OF A IS WATCHED FOR - it comes when the test lets it.
      const answerOfA = page.waitForResponse(
        (response) =>
          response.request().method() === 'PATCH' &&
          response.url().includes('/rest/v1/loads'),
      );

      // B SIGNS IN FROM ANOTHER TAB OF THE SAME BROWSER
      await switchToUserB(context, page);

      // THE SCREEN OF B - the load of the draft, again
      await openTheLoadScreenOfB(page, LOAD_DRAFT.id, LOAD_DRAFT.loadcon ?? '');
      await expect(activateButton(page)).toBeVisible({ timeout: 20_000 });

      // THE WRITE OF B IS HELD BY A GATE OF ITS OWN
      relB = holdWrites(s);

      // THE CLICK OF B - the button may be DEAD while the write of A is on
      // its way (that is the defect), so the click is bounded and the PROOF
      // is the count of the writes below.
      await activateButton(page)
        .click({ force: true, timeout: 10_000 })
        .catch(() => undefined);

      // THE WRITE OF B GOES OUT - on the base it is swallowed by the flag of
      // the writing of A and the count of the writes stays 1.
      await expect
        .poll(() => patchCallsOf(s, 'loads').length, { timeout: 5000 })
        .toBe(2);

      // THE ANSWER OF B IS WATCHED FOR - it comes when the test lets it.
      const answerOfB = page.waitForResponse(
        (response) =>
          response.request().method() === 'PATCH' &&
          response.url().includes('/rest/v1/loads'),
      );

      // THE ALERTS THAT ARE ON THE SCREEN BEFORE A ANSWERS
      const alertsBefore = await visibleAlertTexts(page);

      // A ANSWERS NOW
      relA();
      relA = null;

      await answerOfA;

      // A DID NOT TOUCH THE SCREEN OF B - the screen did not move and no
      // alert of A came.
      await expectTheScreenOfBIsUntouched(
        page,
        null,
        alertsBefore,
        null,
        `/loads/${LOAD_DRAFT.id}`,
      );

      // B ANSWERS NOW
      relB();
      relB = null;

      await answerOfB;

      // THE TWO WRITES CARRY THEIR OWN SESSION - the write of A went out
      // under the session of A and the write of B under the session of B.
      const calls = patchCallsOf(s, 'loads');

      expect(calls.length).toBe(2);
      expect(calls[0].sub).toBe(USER_ID);
      expect(calls[1].sub).toBe(USER_ID_TWO);
    } finally {
      // EVERY GATE IS RELEASED - a test that leaves a gate closed hangs the
      // next test of the fake.
      relA?.();
      relB?.();
    }
  },
);

// ---------------------------------------------------------------------------
// E03b - THE REFUSAL OF THE ACTIVATION (handleActivate - a PATCH of the loads).
//
// THE MUTANT THAT THIS TEST KILLS
//   The post-write screen check of the handler - the line
//   `if (screenMoved(stamp)) return;` that stands after
//   `const result = await activateLoad(loadId);`.
//
// WHY E03 DID NOT KILL IT
//   On a SUCCESS the answer that comes late only repaints the screen that is
//   on the screen: nothing of it is seen, and E03 stays green with the check
//   removed.  A REFUSAL is the answer that PAINTS: the words of the database
//   go into the box of the refusal of the activation, and that box is on the
//   screen of B.
//
// WHERE THE REFUSAL IS SET
//   The fake looks at the refusal AFTER the gate of the write: the write of A
//   waits for its release and the refusal is read when the gate opens.  The
//   refusal is therefore set JUST BEFORE the release of A - and it is taken
//   away as soon as the answer of A was seen, so that the write of B - which
//   waits for its OWN gate - is NOT refused.
//
// THE TWO GATES
//   The same two gates as in E03: the write of A and the write of B are held
//   by a gate each, and every gate is released in the finally.
// ---------------------------------------------------------------------------

/** The words of the refusal of the database - the fake refuses the write with them. */
const REFUSAL_OF_THE_DATABASE = 'PR23 refused by the database';

test(
  'PR23-E03b activate: the REFUSAL of the write of user A that answers late paints NOTHING on the screen of user B',
  async ({ context, page }) => {
    const s = freshState();

    s.role = 'operations';

    await installMock(context, s);
    await signIn(page);

    // THE SCREEN OF A - the load of the draft and the button that activates it
    await page.goto(`/loads/${LOAD_DRAFT.id}`);
    await expect(activateButton(page)).toBeVisible();

    let relA: (() => void) | null = null;
    let relB: (() => void) | null = null;

    try {
      // THE WRITE OF A IS HELD - it goes out and the fake keeps the answer.
      relA = holdWrites(s);
      await activateButton(page).click();
      await expect.poll(() => patchCallsOf(s, 'loads').length).toBe(1);

      // THE ANSWER OF A IS WATCHED FOR - it comes when the test lets it.
      const answerOfA = page.waitForResponse(
        (response) =>
          response.request().method() === 'PATCH' &&
          response.url().includes('/rest/v1/loads'),
      );

      // B SIGNS IN FROM ANOTHER TAB OF THE SAME BROWSER
      await switchToUserB(context, page);

      // THE SCREEN OF B - the load of the draft, again
      await openTheLoadScreenOfB(page, LOAD_DRAFT.id, LOAD_DRAFT.loadcon ?? '');
      await expect(activateButton(page)).toBeVisible({ timeout: 20_000 });

      // THE WRITE OF B IS HELD BY A GATE OF ITS OWN
      relB = holdWrites(s);

      // THE CLICK OF B - the button may be DEAD while the write of A is on its
      // way (that is the defect), so the click is bounded and the PROOF is the
      // count of the writes below.
      await activateButton(page)
        .click({ force: true, timeout: 10_000 })
        .catch(() => undefined);

      // THE WRITE OF B GOES OUT - it is not swallowed by the flag of the
      // writing of A.
      await expect
        .poll(() => patchCallsOf(s, 'loads').length, { timeout: 5000 })
        .toBe(2);

      // THE ALERTS THAT ARE ON THE SCREEN BEFORE A ANSWERS
      const alertsBefore = await visibleAlertTexts(page);

      // THE REFUSAL OF THE DATABASE - it stands around the release of A only:
      // the fake reads it AFTER the gate of the write opens, so the write of A
      // is refused and the write of B - which waits for its OWN gate - is not.
      s.patchRefusal = REFUSAL_OF_THE_DATABASE;

      // A ANSWERS NOW
      relA();
      relA = null;

      const refusalOfA = await answerOfA;

      // THE ANSWER OF A IS THE REFUSAL OF THE DATABASE
      expect(refusalOfA.status()).toBe(409);

      // THE REFUSAL IS TAKEN AWAY - the write of B must not be refused.
      s.patchRefusal = null;

      // A PAINTED NOTHING ON THE SCREEN OF B - the screen did not move and no
      // alert of the refusal of A is on it.
      await expectTheScreenOfBIsUntouched(
        page,
        REFUSAL_OF_THE_DATABASE,
        alertsBefore,
        null,
        `/loads/${LOAD_DRAFT.id}`,
      );

      // THE ANSWER OF B IS WATCHED FOR - it comes when the test lets it.
      const answerOfB = page.waitForResponse(
        (response) =>
          response.request().method() === 'PATCH' &&
          response.url().includes('/rest/v1/loads'),
      );

      // B ANSWERS NOW
      relB();
      relB = null;

      const answerOfBResponse = await answerOfB;

      // THE WRITE OF B WENT THROUGH - it was not refused.
      expect(answerOfBResponse.status()).toBe(200);

      // THE LOAD OF THE DRAFT IS ACTIVE NOW - the write of B landed.
      expect(s.loads.find((load) => load.id === LOAD_DRAFT.id)?.status).toBe('active');

      // NO ALERT OF THE REFUSAL IS ON THE SCREEN OF B - not after the answer of
      // A and not after the answer of B.
      for (const text of await visibleAlertTexts(page)) {
        expect(text).not.toContain(REFUSAL_OF_THE_DATABASE);
      }

      // THE TWO WRITES CARRY THEIR OWN SESSION
      const calls = patchCallsOf(s, 'loads');

      expect(calls.length).toBe(2);
      expect(calls[0].sub).toBe(USER_ID);
      expect(calls[1].sub).toBe(USER_ID_TWO);
    } finally {
      // EVERY GATE IS RELEASED - a test that leaves a gate closed hangs the
      // next test of the fake, and the refusal goes with them.
      s.patchRefusal = null;
      relA?.();
      relB?.();
    }
  },
);

// ---------------------------------------------------------------------------
// E04 - THE FIELDS OF THE LOAD (handleSaveFields - a PATCH of the loads).
//
// THE RED ON THE BASE
//   The flag of the writing of A is still true when B saves, so the Save of B
//   returns WITHOUT a write and the count of the writes stays 1.  The test
//   fails on that count and on nothing else.
// ---------------------------------------------------------------------------

test(
  'PR23-E04 load-edit fields: a Save of user A that is still on its way does not swallow the Save of user B nor close the form of B',
  async ({ context, page }) => {
    const s = freshState();

    s.role = 'operations';

    await installMock(context, s);
    await signIn(page);

    // THE SCREEN OF A - the load of the draft and the form of its fields
    await page.goto(`/loads/${LOAD_DRAFT.id}`);
    await expect(loadEditButton(page)).toBeVisible();

    await loadEditButton(page).click();

    const formA = page.locator(FORM.loadEdit);

    await expect(formA).toBeVisible();
    await formA.locator('input[name="depot"]').fill(MARK_A);

    let relA: (() => void) | null = null;
    let relB: (() => void) | null = null;

    try {
      // THE WRITE OF A IS HELD - it goes out and the fake keeps the answer.
      relA = holdWrites(s);
      await formA.getByRole('button', { name: /^save$/i }).click();
      await expect.poll(() => patchCallsOf(s, 'loads').length).toBe(1);

      // THE ANSWER OF A IS WATCHED FOR - it comes when the test lets it.
      const answerOfA = page.waitForResponse((response) =>
        (response.request().postData() ?? '').includes(MARK_A),
      );

      // B SIGNS IN FROM ANOTHER TAB OF THE SAME BROWSER
      await switchToUserB(context, page);

      // THE SCREEN OF B - the load of the draft, again
      await openTheLoadScreenOfB(page, LOAD_DRAFT.id, LOAD_DRAFT.loadcon ?? '');
      await expect(loadEditButton(page)).toBeVisible({ timeout: 20_000 });

      // THE WRITE OF B IS HELD BY A GATE OF ITS OWN
      relB = holdWrites(s);

      // THE SCREEN OF B - the form of the fields of the load
      await loadEditButton(page).click({ force: true, timeout: 10_000 }).catch(() => undefined);

      const formB = page.locator(FORM.loadEdit);

      if (await openTheFormOfB(formB)) {
        await expect(formB).toHaveCount(1);
        await formB.locator('input[name="depot"]').fill(MARK_B);

        const saveOfB = formB.getByRole('button', { name: /^save$/i });

        await expect(saveOfB).toBeVisible();

        // THE CLICK OF B - the button may be DEAD while the write of A is on
        // its way (that is the defect), so the click is bounded and the PROOF
        // is the count of the writes below.
        await saveOfB.click({ force: true, timeout: 10_000 }).catch(() => undefined);
      }

      // THE WRITE OF B GOES OUT - on the base it is swallowed by the flag of
      // the writing of A and the count of the writes stays 1.
      await expect
        .poll(() => patchCallsOf(s, 'loads').length, { timeout: 5000 })
        .toBe(2);

      // THE ANSWER OF B IS WATCHED FOR - it comes when the test lets it.
      const answerOfB = page.waitForResponse((response) =>
        (response.request().postData() ?? '').includes(MARK_B),
      );

      // THE ALERTS THAT ARE ON THE SCREEN BEFORE A ANSWERS
      const alertsBefore = await visibleAlertTexts(page);

      // A ANSWERS NOW
      relA();
      relA = null;

      await answerOfA;

      // A DID NOT TAKE THE SCREEN OF B AWAY - the form of the fields of B is
      // still there and the screen did not move.
      await expectTheScreenOfBIsUntouched(
        page,
        MARK_A,
        alertsBefore,
        formB,
        `/loads/${LOAD_DRAFT.id}`,
      );

      // B ANSWERS NOW
      relB();
      relB = null;

      await answerOfB;

      // THE TWO WRITES CARRY THEIR OWN DEPOT AND THEIR OWN SESSION
      const calls = patchCallsOf(s, 'loads');

      expect(calls.length).toBe(2);
      expect(fieldsOf(calls[0].body).depot).toBe(MARK_A);
      expect(calls[0].sub).toBe(USER_ID);
      expect(fieldsOf(calls[1].body).depot).toBe(MARK_B);
      expect(calls[1].sub).toBe(USER_ID_TWO);
    } finally {
      // EVERY GATE IS RELEASED - a test that leaves a gate closed hangs the
      // next test of the fake.
      relA?.();
      relB?.();
    }
  },
);

// ---------------------------------------------------------------------------
// E05 - THE LEG THAT IS EDITED (handleSaveLegEdit - a PATCH of the legs).
//
// THE RED ON THE BASE
//   The flag of the writing of A is still true when B saves, so the Save of B
//   returns WITHOUT a write and the count of the writes stays 1.  The test
//   fails on that count and on nothing else.
// ---------------------------------------------------------------------------

test(
  'PR23-E05 leg-edit: a Save of user A that is still on its way does not swallow the Save of user B nor close the form of B',
  async ({ context, page }) => {
    const s = freshState();

    s.role = 'operations';

    await installMock(context, s);
    await signIn(page);

    // THE SCREEN OF A - the load of the draft and the form of its leg
    await page.goto(`/loads/${LOAD_DRAFT.id}`);
    await expect(loadEditButton(page)).toBeVisible();

    await loadEditButton(page).click();

    const formA = page.locator(FORM.legEdit);

    await expect(page.locator(FORM.legEdit)).toHaveCount(1);
    await expect(formA).toBeVisible();
    await formA.locator('input[name="loading_address"]').fill(MARK_A);

    let relA: (() => void) | null = null;
    let relB: (() => void) | null = null;

    try {
      // THE WRITE OF A IS HELD - it goes out and the fake keeps the answer.
      relA = holdWrites(s);
      await formA.getByRole('button', { name: /^save$/i }).click();
      await expect.poll(() => patchCallsOf(s, 'legs').length).toBe(1);

      // THE ANSWER OF A IS WATCHED FOR - it comes when the test lets it.
      const answerOfA = page.waitForResponse((response) =>
        (response.request().postData() ?? '').includes(MARK_A),
      );

      // B SIGNS IN FROM ANOTHER TAB OF THE SAME BROWSER
      await switchToUserB(context, page);

      // THE SCREEN OF B - the load of the draft, again
      await openTheLoadScreenOfB(page, LOAD_DRAFT.id, LOAD_DRAFT.loadcon ?? '');
      await expect(loadEditButton(page)).toBeVisible({ timeout: 20_000 });

      // THE WRITE OF B IS HELD BY A GATE OF ITS OWN
      relB = holdWrites(s);

      // THE SCREEN OF B - the form of the leg of the load
      await loadEditButton(page).click({ force: true, timeout: 10_000 }).catch(() => undefined);

      const formB = page.locator(FORM.legEdit);

      if (await openTheFormOfB(formB)) {
        await expect(formB).toHaveCount(1);
        await formB.locator('input[name="loading_address"]').fill(MARK_B);

        const saveOfB = formB.getByRole('button', { name: /^save$/i });

        await expect(saveOfB).toBeVisible();

        // THE CLICK OF B - the button may be DEAD while the write of A is on
        // its way (that is the defect), so the click is bounded and the PROOF
        // is the count of the writes below.
        await saveOfB.click({ force: true, timeout: 10_000 }).catch(() => undefined);
      }

      // THE WRITE OF B GOES OUT - on the base it is swallowed by the flag of
      // the writing of A and the count of the writes stays 1.
      await expect
        .poll(() => patchCallsOf(s, 'legs').length, { timeout: 5000 })
        .toBe(2);

      // THE ANSWER OF B IS WATCHED FOR - it comes when the test lets it.
      const answerOfB = page.waitForResponse((response) =>
        (response.request().postData() ?? '').includes(MARK_B),
      );

      // THE ALERTS THAT ARE ON THE SCREEN BEFORE A ANSWERS
      const alertsBefore = await visibleAlertTexts(page);

      // A ANSWERS NOW
      relA();
      relA = null;

      await answerOfA;

      // A DID NOT TAKE THE SCREEN OF B AWAY - the form of the leg of B is
      // still there and the screen did not move.
      await expectTheScreenOfBIsUntouched(
        page,
        MARK_A,
        alertsBefore,
        formB,
        `/loads/${LOAD_DRAFT.id}`,
      );

      // B ANSWERS NOW
      relB();
      relB = null;

      await answerOfB;

      // THE TWO WRITES CARRY THEIR OWN ADDRESS AND THEIR OWN SESSION
      const calls = patchCallsOf(s, 'legs');

      expect(calls.length).toBe(2);
      expect(fieldsOf(calls[0].body).loading_address).toBe(MARK_A);
      expect(calls[0].sub).toBe(USER_ID);
      expect(fieldsOf(calls[1].body).loading_address).toBe(MARK_B);
      expect(calls[1].sub).toBe(USER_ID_TWO);
    } finally {
      // EVERY GATE IS RELEASED - a test that leaves a gate closed hangs the
      // next test of the fake.
      relA?.();
      relB?.();
    }
  },
);

// ---------------------------------------------------------------------------
// THE HELPERS OF THE MONEY AND OF THE CLOSING
//
//   The money of a leg lives on the load that already exists and every leg of
//   the load carries ONE section of money.  The closing of a record asks
//   first: the dialog of the confirmation is in the body of the page and its
//   "Yes" is the answer of the reader.
//
//   THE TWO LEGS OF THE MONEY THAT THE TESTS BELOW ADD
//     LEG_MONEY_SECOND   the leg that carries NO money - the money of B goes
//                        there, because the fake refuses a leg that already
//                        carries a row of money;
//     LEG_MONEY_OF_B     the leg that carries a row of money that is UNLOCKED
//                        - the lock of B goes there, because the money of the
//                        leg of A is LOCKED by the time the write of B is
//                        answered.
// ---------------------------------------------------------------------------

/** The id of the leg that carries NO money yet. */
const LEG_MONEY_SECOND = '22222222-2222-4222-8222-000000000016';

/** The id of the leg whose money B locks. */
const LEG_MONEY_OF_B = '22222222-2222-4222-8222-000000000017';

/**
 * The state of the tests of the money - the load of the money carries its
 * legs and its rows of money.
 *
 * @param role the role of the reader of the test
 * @returns the state of the fake
 */
function stateWithTheMoney(role: string): MockState {
  const state = freshState();
  const fixtures = moneyFixtures();

  state.role = role;
  state.loads = [...state.loads, fixtures.load];
  state.legs = [...state.legs, ...fixtures.legs];
  state.financials = [...state.financials, ...fixtures.financials];

  return state;
}

/**
 * A leg of the load of the money that carries NO money yet.
 *
 * @param id  the id of the leg
 * @param seq the number of the leg
 * @returns the leg
 */
function theLegOfTheMoney(id: string, seq: number): MockLeg {
  return {
    id,
    load_id: LOAD_MONEY.id,
    seq,
    status: 'planned',
    delivery_date: '2030-01-01',
    vehicle_id: VEHICLE_ONE.id,
    transporter_id: TRANSPORTER_ONE.id,
    loading_address: 'E2E Test Loading Address',
    offloading_address: 'E2E Test Port',
    driver_id: null,
  };
}

/**
 * A row of money that is UNLOCKED - the money of the leg of B.
 *
 * @param legId the id of the leg
 * @returns the row of money
 */
function theMoneyOfTheLeg(legId: string): MockFinancial {
  return {
    leg_id: legId,
    customer_rate_share: '5000.00',
    customer_currency: 'ZAR',
    transporter_cost: '4000.00',
    cost_currency: 'ZAR',
    usd_zar_rate: null,
    rate_date: null,
    rate_source: null,
    entered_by: USER_ID,
    locked_at: null,
    locked_by: null,
  };
}

/**
 * THE CLICK OF THE READER AND THE DIALOG OF THE CONFIRMATION.
 *
 *   The closing of a record asks first - the dialog is in the body of the page
 *   and its "Yes" is the answer of the reader.  The lock of the money asks
 *   nothing: the click is the whole of the answer.
 *
 *   The click is BOUNDED: the button may be DEAD while the write of A is on its
 *   way (that is the defect), and the PROOF of the defect is the count of the
 *   writes and not the click.
 *
 * @param page   the page of the browser
 * @param button the button of the reader
 */
async function clickAndAnswerTheDialog(page: Page, button: Locator): Promise<void> {
  await button.click({ force: true, timeout: 10_000 }).catch(() => undefined);

  const dialog = page.getByRole('dialog').first();

  const asked = await dialog
    .waitFor({ state: 'visible', timeout: 3_000 })
    .then(() => true)
    .catch(() => false);

  if (asked) {
    await dialog.getByRole('button', { name: /^yes$/i }).click({ timeout: 10_000 }).catch(() => undefined);
  }
}

// ---------------------------------------------------------------------------
// E06 - THE MILESTONE THAT IS ADDED (handleSaveMilestone - an INSERT into the
// leg_milestones).
//
// THE RED ON THE BASE
//   The flag of the writing of A is still true when B saves, so the Save of B
//   returns WITHOUT a write and the count of the inserts stays 1.  The test
//   fails on that count and on nothing else.
// ---------------------------------------------------------------------------

test(
  'PR23-E06 milestone-add: a Save of user A that is still on its way does not swallow the Save of user B nor close the form of B',
  async ({ context, page }) => {
    const s = freshState();

    s.role = 'operations';
    // B WRITES THE TIMELINE AS WELL - the timeline belongs to the office that
    // works with the loads, so the second reader is that office too.
    s.roleOfTheSecondUser = 'operations';

    await installMock(context, s);
    await signIn(page);

    // THE SCREEN OF A - the load of the draft and the form of a new milestone
    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    const addMilestone = page.getByRole('button', { name: /^add milestone$/i }).first();

    await expect(addMilestone).toBeVisible();
    await addMilestone.click();

    const formA = page.locator(FORM.milestoneAdd);

    await expect(formA).toBeVisible();
    await formA.locator('select[name="milestone_type"]').selectOption('border_post');
    await formA.locator('input[name="occurred_at"]').fill('2030-01-02T10:30');
    await formA.locator('input[name="comment"]').fill(MARK_A);

    let relA: (() => void) | null = null;
    let relB: (() => void) | null = null;

    try {
      // THE WRITE OF A IS HELD - it goes out and the fake keeps the answer.
      relA = holdWrites(s);
      await formA.getByRole('button', { name: /^save$/i }).click();
      await expect.poll(() => insertCallsOf(s, 'leg_milestones').length).toBe(1);

      // THE ANSWER OF A IS WATCHED FOR - it comes when the test lets it.
      const answerOfA = page.waitForResponse((response) =>
        (response.request().postData() ?? '').includes(MARK_A),
      );

      // B SIGNS IN FROM ANOTHER TAB OF THE SAME BROWSER
      await switchToUserB(context, page);

      // THE SCREEN OF B - the load of the draft, again
      await openTheLoadScreenOfB(page, LOAD_DRAFT.id, LOAD_DRAFT.loadcon ?? '');
      await expect(addMilestone).toBeVisible({ timeout: 20_000 });

      // THE WRITE OF B IS HELD BY A GATE OF ITS OWN
      relB = holdWrites(s);

      // THE SCREEN OF B - the form of the new milestone
      await addMilestone.click({ force: true, timeout: 10_000 }).catch(() => undefined);

      const formB = page.locator(FORM.milestoneAdd);

      if (await openTheFormOfB(formB)) {
        await formB.locator('select[name="milestone_type"]').selectOption('border_post');
        await formB.locator('input[name="occurred_at"]').fill('2030-01-03T10:30');
        await formB.locator('input[name="comment"]').fill(MARK_B);

        const saveOfB = formB.getByRole('button', { name: /^save$/i });

        await expect(saveOfB).toBeVisible();

        // THE CLICK OF B - the button may be DEAD while the write of A is on
        // its way (that is the defect), so the click is bounded and the PROOF
        // is the count of the writes below.
        await saveOfB.click({ force: true, timeout: 10_000 }).catch(() => undefined);
      }

      // THE WRITE OF B GOES OUT - on the base it is swallowed by the flag of
      // the writing of A and the count of the inserts stays 1.
      await expect
        .poll(() => insertCallsOf(s, 'leg_milestones').length, { timeout: 5000 })
        .toBe(2);

      // THE ANSWER OF B IS WATCHED FOR - it comes when the test lets it.
      const answerOfB = page.waitForResponse((response) =>
        (response.request().postData() ?? '').includes(MARK_B),
      );

      // THE ALERTS THAT ARE ON THE SCREEN BEFORE A ANSWERS
      const alertsBefore = await visibleAlertTexts(page);

      // A ANSWERS NOW
      relA();
      relA = null;

      await answerOfA;

      // A DID NOT TAKE THE SCREEN OF B AWAY - the form of the milestone of B is
      // still there and the screen did not move.
      await expectTheScreenOfBIsUntouched(
        page,
        MARK_A,
        alertsBefore,
        formB,
        `/loads/${LOAD_DRAFT.id}`,
      );

      // B ANSWERS NOW
      relB();
      relB = null;

      await answerOfB;

      // THE TWO WRITES CARRY THEIR OWN COMMENT AND THEIR OWN SESSION
      const calls = insertCallsOf(s, 'leg_milestones');

      expect(calls.length).toBe(2);
      expect(fieldsOf(calls[0].body).comment).toBe(MARK_A);
      expect(calls[0].sub).toBe(USER_ID);
      expect(fieldsOf(calls[1].body).comment).toBe(MARK_B);
      expect(calls[1].sub).toBe(USER_ID_TWO);
    } finally {
      // EVERY GATE IS RELEASED - a test that leaves a gate closed hangs the
      // next test of the fake.
      relA?.();
      relB?.();
    }
  },
);

// ---------------------------------------------------------------------------
// E07 - THE MILESTONE THAT IS EDITED (handleSaveMilestoneEdit - a PATCH of the
// leg_milestones).
//
// THE RED ON THE BASE
//   The flag of the writing of A is still true when B saves, so the Save of B
//   returns WITHOUT a write and the count of the writes stays 1.  The test
//   fails on that count and on nothing else.
//
// THE SAME ROW
//   The fake takes the change of A and the change of B on the SAME milestone:
//   the row is still UNLOCKED and the change of B is a change of the comment
//   alone, so the two writes do not fight.
// ---------------------------------------------------------------------------

test(
  'PR23-E07 milestone-edit: a Save of user A that is still on its way does not swallow the Save of user B nor close the form of B',
  async ({ context, page }) => {
    const s = freshState();

    s.role = 'operations';
    s.roleOfTheSecondUser = 'operations';

    // THE TIMELINE OF THE LEG OF THIS LOAD - the milestone of the fake hangs
    // on the leg of the ACTIVE load, so the leg of the draft load had no
    // milestone at all and the form of the edit could never exist.
    s.milestones = [{ ...MILESTONE_ONE, leg_id: LEG_TWO.id }];

    await installMock(context, s);
    await signIn(page);

    // THE SCREEN OF A - the load of the draft and the form of the milestone
    await page.goto(`/loads/${LOAD_DRAFT.id}`);

    // THE BUTTON OF THE MILESTONE - the LAST button that says "Edit" is the
    // one of the timeline of the leg.
    const editMilestone = page.getByRole('button', { name: /^edit$/i }).last();

    await expect(editMilestone).toBeVisible();
    await editMilestone.click();

    const formA = page.locator(FORM.milestoneEdit);

    await expect(formA).toBeVisible();
    await formA.locator('input[name="comment"]').fill(MARK_A);

    let relA: (() => void) | null = null;
    let relB: (() => void) | null = null;

    try {
      // THE WRITE OF A IS HELD - it goes out and the fake keeps the answer.
      relA = holdWrites(s);
      await formA.getByRole('button', { name: /^save$/i }).click();
      await expect.poll(() => patchCallsOf(s, 'leg_milestones').length).toBe(1);

      // THE ANSWER OF A IS WATCHED FOR - it comes when the test lets it.
      const answerOfA = page.waitForResponse((response) =>
        (response.request().postData() ?? '').includes(MARK_A),
      );

      // B SIGNS IN FROM ANOTHER TAB OF THE SAME BROWSER
      await switchToUserB(context, page);

      // THE SCREEN OF B - the load of the draft, again
      await openTheLoadScreenOfB(page, LOAD_DRAFT.id, LOAD_DRAFT.loadcon ?? '');
      await expect(editMilestone).toBeVisible({ timeout: 20_000 });

      // THE WRITE OF B IS HELD BY A GATE OF ITS OWN
      relB = holdWrites(s);

      // THE SCREEN OF B - the form of the milestone
      await editMilestone.click({ force: true, timeout: 10_000 }).catch(() => undefined);

      const formB = page.locator(FORM.milestoneEdit);

      if (await openTheFormOfB(formB)) {
        await formB.locator('input[name="comment"]').fill(MARK_B);

        const saveOfB = formB.getByRole('button', { name: /^save$/i });

        await expect(saveOfB).toBeVisible();

        // THE CLICK OF B - the button may be DEAD while the write of A is on
        // its way (that is the defect), so the click is bounded and the PROOF
        // is the count of the writes below.
        await saveOfB.click({ force: true, timeout: 10_000 }).catch(() => undefined);
      }

      // THE WRITE OF B GOES OUT - on the base it is swallowed by the flag of
      // the writing of A and the count of the writes stays 1.
      await expect
        .poll(() => patchCallsOf(s, 'leg_milestones').length, { timeout: 5000 })
        .toBe(2);

      // THE ANSWER OF B IS WATCHED FOR - it comes when the test lets it.
      const answerOfB = page.waitForResponse((response) =>
        (response.request().postData() ?? '').includes(MARK_B),
      );

      // THE ALERTS THAT ARE ON THE SCREEN BEFORE A ANSWERS
      const alertsBefore = await visibleAlertTexts(page);

      // A ANSWERS NOW
      relA();
      relA = null;

      await answerOfA;

      // A DID NOT TAKE THE SCREEN OF B AWAY - the form of the milestone of B is
      // still there and the screen did not move.
      await expectTheScreenOfBIsUntouched(
        page,
        MARK_A,
        alertsBefore,
        formB,
        `/loads/${LOAD_DRAFT.id}`,
      );

      // B ANSWERS NOW
      relB();
      relB = null;

      await answerOfB;

      // THE TWO WRITES CARRY THEIR OWN COMMENT AND THEIR OWN SESSION
      const calls = patchCallsOf(s, 'leg_milestones');

      expect(calls.length).toBe(2);
      expect(fieldsOf(calls[0].body).comment).toBe(MARK_A);
      expect(calls[0].sub).toBe(USER_ID);
      expect(fieldsOf(calls[1].body).comment).toBe(MARK_B);
      expect(calls[1].sub).toBe(USER_ID_TWO);
    } finally {
      // EVERY GATE IS RELEASED - a test that leaves a gate closed hangs the
      // next test of the fake.
      relA?.();
      relB?.();
    }
  },
);

// ---------------------------------------------------------------------------
// E08 - THE MONEY THAT IS ADDED (handleSaveFinancialAdd - an INSERT into the
// leg_financials).
//
// THE RED ON THE BASE
//   The flag of the writing of A is still true when B saves, so the Save of B
//   returns WITHOUT a write and the count of the inserts stays 1.  The test
//   fails on that count and on nothing else.
//
// THE ROLE OF THE READERS
//   The money is the business of FINANCE and of MANAGEMENT: A is finance and
//   B is the management of the fake - the other user of the fake - and the
//   management may add the money of a leg as well.
//
// THE OTHER LEG
//   The money of B goes to ANOTHER leg: the fake refuses an insert of a leg
//   that already carries a row of money and the row of A is there by the time
//   the write of B is answered.
// ---------------------------------------------------------------------------

test(
  'PR23-E08 financial-add: a Save of user A that is still on its way does not swallow the Save of user B nor close the form of B',
  async ({ context, page }) => {
    const s = stateWithTheMoney('finance');

    // THE LEG OF B - it carries no money yet.
    s.legs = [...s.legs, theLegOfTheMoney(LEG_MONEY_SECOND, 5)];

    await installMock(context, s);
    await signIn(page);

    // THE SCREEN OF A - the load of the money and the form of a new row
    await page.goto(`/loads/${LOAD_MONEY.id}`);
    await expect(moneySection(page, 4)).toBeVisible();

    await moneySection(page, 4).getByRole('button', { name: /^add money$/i }).click();

    const formA = moneyForm(page, 4, 'add');

    await expect(formA).toBeVisible();
    await formA.locator('input[name="customer_rate_share"]').fill('20000.00');
    await formA.locator('select[name="customer_currency"]').selectOption('ZAR');
    await formA.locator('input[name="transporter_cost"]').fill('15000.00');
    await formA.locator('select[name="cost_currency"]').selectOption('ZAR');

    let relA: (() => void) | null = null;
    let relB: (() => void) | null = null;

    try {
      // THE WRITE OF A IS HELD - it goes out and the fake keeps the answer.
      relA = holdWrites(s);
      await formA.getByRole('button', { name: /^save$/i }).click();
      await expect.poll(() => insertCallsOf(s, 'leg_financials').length).toBe(1);

      // THE ANSWER OF A IS WATCHED FOR - it comes when the test lets it.
      const answerOfA = page.waitForResponse(
        (response) =>
          response.request().method() === 'POST' &&
          response.url().includes('/rest/v1/leg_financials'),
      );

      // B SIGNS IN FROM ANOTHER TAB OF THE SAME BROWSER
      await switchToUserB(context, page);

      // THE SCREEN OF B - the load of the money, again
      await openTheLoadScreenOfB(page, LOAD_MONEY.id, LOAD_MONEY.loadcon ?? '');
      await expect(moneySection(page, 5)).toBeVisible({ timeout: 20_000 });

      // THE WRITE OF B IS HELD BY A GATE OF ITS OWN
      relB = holdWrites(s);

      // THE SCREEN OF B - the form of the new row of money of the leg of B
      await moneySection(page, 5)
        .getByRole('button', { name: /^add money$/i })
        .click({ force: true, timeout: 10_000 })
        .catch(() => undefined);

      const formB = moneyForm(page, 5, 'add');

      if (await openTheFormOfB(formB)) {
        await formB.locator('input[name="customer_rate_share"]').fill('21000.00');
        await formB.locator('select[name="customer_currency"]').selectOption('ZAR');
        await formB.locator('input[name="transporter_cost"]').fill('16000.00');
        await formB.locator('select[name="cost_currency"]').selectOption('ZAR');

        const saveOfB = formB.getByRole('button', { name: /^save$/i });

        await expect(saveOfB).toBeVisible();

        // THE CLICK OF B - the button may be DEAD while the write of A is on
        // its way (that is the defect), so the click is bounded and the PROOF
        // is the count of the writes below.
        await saveOfB.click({ force: true, timeout: 10_000 }).catch(() => undefined);
      }

      // THE WRITE OF B GOES OUT - on the base it is swallowed by the flag of
      // the writing of A and the count of the inserts stays 1.
      await expect
        .poll(() => insertCallsOf(s, 'leg_financials').length, { timeout: 5000 })
        .toBe(2);

      // THE ANSWER OF B IS WATCHED FOR - it comes when the test lets it.
      const answerOfB = page.waitForResponse(
        (response) =>
          response.request().method() === 'POST' &&
          response.url().includes('/rest/v1/leg_financials'),
      );

      // THE ALERTS THAT ARE ON THE SCREEN BEFORE A ANSWERS
      const alertsBefore = await visibleAlertTexts(page);

      // A ANSWERS NOW
      relA();
      relA = null;

      await answerOfA;

      // A DID NOT TAKE THE SCREEN OF B AWAY - the form of the money of B is
      // still there and the screen did not move.
      await expectTheScreenOfBIsUntouched(
        page,
        null,
        alertsBefore,
        formB,
        `/loads/${LOAD_MONEY.id}`,
      );

      // B ANSWERS NOW
      relB();
      relB = null;

      await answerOfB;

      // THE TWO WRITES CARRY THEIR OWN LEG AND THEIR OWN SESSION
      const calls = insertCallsOf(s, 'leg_financials');

      expect(calls.length).toBe(2);
      expect(fieldsOf(calls[0].body).leg_id).toBe(LEG_MONEY_NEW);
      expect(fieldsOf(calls[0].body).transporter_cost).toBe('15000.00');
      expect(calls[0].sub).toBe(USER_ID);
      expect(fieldsOf(calls[1].body).leg_id).toBe(LEG_MONEY_SECOND);
      expect(fieldsOf(calls[1].body).transporter_cost).toBe('16000.00');
      expect(calls[1].sub).toBe(USER_ID_TWO);
    } finally {
      // EVERY GATE IS RELEASED - a test that leaves a gate closed hangs the
      // next test of the fake.
      relA?.();
      relB?.();
    }
  },
);

// ---------------------------------------------------------------------------
// E09 - THE MONEY THAT IS EDITED (handleSaveFinancialEdit - a PATCH of the
// leg_financials).
//
// THE RED ON THE BASE
//   The flag of the writing of A is still true when B saves, so the Save of B
//   returns WITHOUT a write and the count of the writes stays 1.  The test
//   fails on that count and on nothing else.
//
// THE SAME ROW
//   The fake takes the change of A and the change of B on the SAME row of
//   money: the row is still UNLOCKED while the write of A is on its way and
//   management may change every row of the money.
// ---------------------------------------------------------------------------

test(
  'PR23-E09 financial-edit: a Save of user A that is still on its way does not swallow the Save of user B nor close the form of B',
  async ({ context, page }) => {
    const s = stateWithTheMoney('finance');

    await installMock(context, s);
    await signIn(page);

    // THE SCREEN OF A - the load of the money and the form of its row
    await page.goto(`/loads/${LOAD_MONEY.id}`);
    await expect(moneySection(page, 1)).toBeVisible();

    await moneySection(page, 1).getByRole('button', { name: /^edit$/i }).click();

    const formA = moneyForm(page, 1, 'edit');

    await expect(formA).toBeVisible();
    await formA.locator('input[name="transporter_cost"]').fill('16000.00');

    let relA: (() => void) | null = null;
    let relB: (() => void) | null = null;

    try {
      // THE WRITE OF A IS HELD - it goes out and the fake keeps the answer.
      relA = holdWrites(s);
      await formA.getByRole('button', { name: /^save$/i }).click();
      await expect.poll(() => patchCallsOf(s, 'leg_financials').length).toBe(1);

      // THE ANSWER OF A IS WATCHED FOR - it comes when the test lets it.
      const answerOfA = page.waitForResponse(
        (response) =>
          response.request().method() === 'PATCH' &&
          response.url().includes('/rest/v1/leg_financials'),
      );

      // B SIGNS IN FROM ANOTHER TAB OF THE SAME BROWSER
      await switchToUserB(context, page);

      // THE SCREEN OF B - the load of the money, again
      await openTheLoadScreenOfB(page, LOAD_MONEY.id, LOAD_MONEY.loadcon ?? '');
      await expect(moneySection(page, 1)).toBeVisible({ timeout: 20_000 });

      // THE WRITE OF B IS HELD BY A GATE OF ITS OWN
      relB = holdWrites(s);

      // THE SCREEN OF B - the form of the row of money
      await moneySection(page, 1)
        .getByRole('button', { name: /^edit$/i })
        .click({ force: true, timeout: 10_000 })
        .catch(() => undefined);

      const formB = moneyForm(page, 1, 'edit');

      if (await openTheFormOfB(formB)) {
        await formB.locator('input[name="transporter_cost"]').fill('17000.00');

        const saveOfB = formB.getByRole('button', { name: /^save$/i });

        await expect(saveOfB).toBeVisible();

        // THE CLICK OF B - the button may be DEAD while the write of A is on
        // its way (that is the defect), so the click is bounded and the PROOF
        // is the count of the writes below.
        await saveOfB.click({ force: true, timeout: 10_000 }).catch(() => undefined);
      }

      // THE WRITE OF B GOES OUT - on the base it is swallowed by the flag of
      // the writing of A and the count of the writes stays 1.
      await expect
        .poll(() => patchCallsOf(s, 'leg_financials').length, { timeout: 5000 })
        .toBe(2);

      // THE ANSWER OF B IS WATCHED FOR - it comes when the test lets it.
      const answerOfB = page.waitForResponse(
        (response) =>
          response.request().method() === 'PATCH' &&
          response.url().includes('/rest/v1/leg_financials'),
      );

      // THE ALERTS THAT ARE ON THE SCREEN BEFORE A ANSWERS
      const alertsBefore = await visibleAlertTexts(page);

      // A ANSWERS NOW
      relA();
      relA = null;

      await answerOfA;

      // A DID NOT TAKE THE SCREEN OF B AWAY - the form of the money of B is
      // still there and the screen did not move.
      await expectTheScreenOfBIsUntouched(
        page,
        null,
        alertsBefore,
        formB,
        `/loads/${LOAD_MONEY.id}`,
      );

      // B ANSWERS NOW
      relB();
      relB = null;

      await answerOfB;

      // THE TWO WRITES CARRY THEIR OWN COST AND THEIR OWN SESSION
      const calls = patchCallsOf(s, 'leg_financials');

      expect(calls.length).toBe(2);
      expect(fieldsOf(calls[0].body).transporter_cost).toBe('16000.00');
      expect(calls[0].sub).toBe(USER_ID);
      expect(fieldsOf(calls[1].body).transporter_cost).toBe('17000.00');
      expect(calls[1].sub).toBe(USER_ID_TWO);
    } finally {
      // EVERY GATE IS RELEASED - a test that leaves a gate closed hangs the
      // next test of the fake.
      relA?.();
      relB?.();
    }
  },
);

// ---------------------------------------------------------------------------
// E10 - THE MONEY THAT IS LOCKED (handleLockFinancial - a PATCH of the
// leg_financials).
//
// THE RED ON THE BASE
//   The flag of the writing of A is still true when B locks, so the lock of B
//   returns WITHOUT a write and the count of the writes stays 1.  The test
//   fails on that count and on nothing else.
//
// THE ROLE OF THE READERS
//   The lock is the business of FINANCE and of MANAGEMENT: A is finance and B
//   is the management of the fake.
//
// THE OTHER ROW
//   The lock of B goes to ANOTHER row of money: the row of A is LOCKED by the
//   time the write of B is answered and the fake would answer the second lock
//   of that row with the words of the database.
// ---------------------------------------------------------------------------

test(
  'PR23-E10 lock-financial: a Save of user A that is still on its way does not swallow the Save of user B nor touch the screen of B',
  async ({ context, page }) => {
    const s = stateWithTheMoney('finance');

    // THE ROW OF MONEY OF B - it is UNLOCKED and it waits for the lock of B.
    s.legs = [...s.legs, theLegOfTheMoney(LEG_MONEY_OF_B, 5)];
    s.financials = [...s.financials, theMoneyOfTheLeg(LEG_MONEY_OF_B)];

    await installMock(context, s);
    await signIn(page);

    // THE SCREEN OF A - the load of the money and the lock of its first row
    await page.goto(`/loads/${LOAD_MONEY.id}`);
    await expect(moneySection(page, 1)).toBeVisible();

    let relA: (() => void) | null = null;
    let relB: (() => void) | null = null;

    try {
      // THE WRITE OF A IS HELD - it goes out and the fake keeps the answer.
      relA = holdWrites(s);

      // THE LOCK OF A - the lock asks nothing: the click is the answer.
      await moneySection(page, 1)
        .getByRole('button', { name: /^lock$/i })
        .click({ force: true, timeout: 10_000 })
        .catch(() => undefined);

      await expect.poll(() => patchCallsOf(s, 'leg_financials').length).toBe(1);

      // THE ANSWER OF A IS WATCHED FOR - it comes when the test lets it.
      const answerOfA = page.waitForResponse(
        (response) =>
          response.request().method() === 'PATCH' &&
          response.url().includes('/rest/v1/leg_financials'),
      );

      // B SIGNS IN FROM ANOTHER TAB OF THE SAME BROWSER
      await switchToUserB(context, page);

      // THE SCREEN OF B - the load of the money, again
      await openTheLoadScreenOfB(page, LOAD_MONEY.id, LOAD_MONEY.loadcon ?? '');
      await expect(moneySection(page, 5)).toBeVisible({ timeout: 20_000 });

      // THE WRITE OF B IS HELD BY A GATE OF ITS OWN
      relB = holdWrites(s);

      // THE LOCK OF B - the button may be DEAD while the write of A is on its
      // way (that is the defect), so the click is bounded and the PROOF is the
      // count of the writes below.
      await moneySection(page, 5)
        .getByRole('button', { name: /^lock$/i })
        .click({ force: true, timeout: 10_000 })
        .catch(() => undefined);

      // THE WRITE OF B GOES OUT - on the base it is swallowed by the flag of
      // the writing of A and the count of the writes stays 1.
      await expect
        .poll(() => patchCallsOf(s, 'leg_financials').length, { timeout: 5000 })
        .toBe(2);

      // THE ANSWER OF B IS WATCHED FOR - it comes when the test lets it.
      const answerOfB = page.waitForResponse(
        (response) =>
          response.request().method() === 'PATCH' &&
          response.url().includes('/rest/v1/leg_financials'),
      );

      // THE ALERTS THAT ARE ON THE SCREEN BEFORE A ANSWERS
      const alertsBefore = await visibleAlertTexts(page);

      // A ANSWERS NOW
      relA();
      relA = null;

      await answerOfA;

      // A DID NOT TOUCH THE SCREEN OF B - the screen did not move and no alert
      // of A came.
      await expectTheScreenOfBIsUntouched(
        page,
        null,
        alertsBefore,
        null,
        `/loads/${LOAD_MONEY.id}`,
      );

      // B ANSWERS NOW
      relB();
      relB = null;

      await answerOfB;

      // THE TWO WRITES CARRY THEIR OWN LEG AND THEIR OWN SESSION
      const calls = patchCallsOf(s, 'leg_financials');

      expect(calls.length).toBe(2);
      expect(calls[0].url).toContain(`leg_id=eq.${LEG_MONEY}`);
      expect(calls[0].sub).toBe(USER_ID);
      expect(calls[1].url).toContain(`leg_id=eq.${LEG_MONEY_OF_B}`);
      expect(calls[1].sub).toBe(USER_ID_TWO);
    } finally {
      // EVERY GATE IS RELEASED - a test that leaves a gate closed hangs the
      // next test of the fake.
      relA?.();
      relB?.();
    }
  },
);

// ---------------------------------------------------------------------------
// E10b - THE REFUSAL OF THE LOCK OF THE MONEY (handleLockFinancial - a PATCH of
// the leg_financials).
//
// THE MUTANT THAT THIS TEST KILLS
//   The post-write screen check of the handler - the line
//   `if (screenMoved(stamp)) return;` that stands after
//   `await updateFinancial(legId, payload);`.
//
// WHY E10 DID NOT KILL IT
//   On a SUCCESS the answer that comes late only repaints the screen that is
//   on the screen: nothing of it is seen, and E10 stays green with the check
//   removed.  A REFUSAL is the answer that PAINTS: the words of the database
//   go into the box of the refusal of the lock - and that box is on the screen
//   of B, in the money of the leg of A.
//
// WHERE THE REFUSAL IS SET
//   The fake looks at the refusal AFTER the gate of the write: the write of A
//   waits for its release and the refusal is read when the gate opens.  The
//   refusal is therefore set JUST BEFORE the release of A - and it is taken
//   away as soon as the answer of A was seen, so that the write of B - which
//   waits for its OWN gate - is NOT refused.
//
// THE TWO GATES
//   The same two gates as in E10: the write of A and the write of B are held
//   by a gate each, and every gate is released in the finally.
// ---------------------------------------------------------------------------

test(
  'PR23-E10b lock-financial: the REFUSAL of the write of user A that answers late paints NOTHING on the screen of user B',
  async ({ context, page }) => {
    const s = stateWithTheMoney('finance');

    // THE ROW OF MONEY OF B - it is UNLOCKED and it waits for the lock of B.
    s.legs = [...s.legs, theLegOfTheMoney(LEG_MONEY_OF_B, 5)];
    s.financials = [...s.financials, theMoneyOfTheLeg(LEG_MONEY_OF_B)];

    await installMock(context, s);
    await signIn(page);

    // THE SCREEN OF A - the load of the money and the lock of its first row
    await page.goto(`/loads/${LOAD_MONEY.id}`);
    await expect(moneySection(page, 1)).toBeVisible();

    let relA: (() => void) | null = null;
    let relB: (() => void) | null = null;

    try {
      // THE WRITE OF A IS HELD - it goes out and the fake keeps the answer.
      relA = holdWrites(s);

      // THE LOCK OF A - the lock asks nothing: the click is the answer.
      await moneySection(page, 1)
        .getByRole('button', { name: /^lock$/i })
        .click({ force: true, timeout: 10_000 })
        .catch(() => undefined);

      await expect.poll(() => patchCallsOf(s, 'leg_financials').length).toBe(1);

      // THE ANSWER OF A IS WATCHED FOR - it comes when the test lets it.
      const answerOfA = page.waitForResponse(
        (response) =>
          response.request().method() === 'PATCH' &&
          response.url().includes('/rest/v1/leg_financials'),
      );

      // B SIGNS IN FROM ANOTHER TAB OF THE SAME BROWSER
      await switchToUserB(context, page);

      // THE SCREEN OF B - the load of the money, again
      await openTheLoadScreenOfB(page, LOAD_MONEY.id, LOAD_MONEY.loadcon ?? '');
      await expect(moneySection(page, 5)).toBeVisible({ timeout: 20_000 });

      // THE WRITE OF B IS HELD BY A GATE OF ITS OWN
      relB = holdWrites(s);

      // THE LOCK OF B - the button may be DEAD while the write of A is on its
      // way (that is the defect), so the click is bounded and the PROOF is the
      // count of the writes below.
      await moneySection(page, 5)
        .getByRole('button', { name: /^lock$/i })
        .click({ force: true, timeout: 10_000 })
        .catch(() => undefined);

      // THE WRITE OF B GOES OUT - it is not swallowed by the flag of the
      // writing of A.
      await expect
        .poll(() => patchCallsOf(s, 'leg_financials').length, { timeout: 5000 })
        .toBe(2);

      // THE ALERTS THAT ARE ON THE SCREEN BEFORE A ANSWERS
      const alertsBefore = await visibleAlertTexts(page);

      // THE REFUSAL OF THE DATABASE - it stands around the release of A only:
      // the fake reads it AFTER the gate of the write opens, so the write of A
      // is refused and the write of B - which waits for its OWN gate - is not.
      s.patchRefusal = REFUSAL_OF_THE_DATABASE;

      // A ANSWERS NOW
      relA();
      relA = null;

      const refusalOfA = await answerOfA;

      // THE ANSWER OF A IS THE REFUSAL OF THE DATABASE
      expect(refusalOfA.status()).toBe(409);

      // THE REFUSAL IS TAKEN AWAY - the write of B must not be refused.
      s.patchRefusal = null;

      // A PAINTED NOTHING ON THE SCREEN OF B - the screen did not move and no
      // alert of the refusal of A is on it.
      await expectTheScreenOfBIsUntouched(
        page,
        REFUSAL_OF_THE_DATABASE,
        alertsBefore,
        null,
        `/loads/${LOAD_MONEY.id}`,
      );

      // THE ANSWER OF B IS WATCHED FOR - it comes when the test lets it.
      const answerOfB = page.waitForResponse(
        (response) =>
          response.request().method() === 'PATCH' &&
          response.url().includes('/rest/v1/leg_financials'),
      );

      // B ANSWERS NOW
      relB();
      relB = null;

      const answerOfBResponse = await answerOfB;

      // THE WRITE OF B WENT THROUGH - it was not refused.
      expect(answerOfBResponse.status()).toBe(200);

      // THE MONEY OF THE LEG OF B IS LOCKED NOW - the write of B landed.
      expect(
        s.financials.find((financial) => financial.leg_id === LEG_MONEY_OF_B)?.locked_at ?? null,
      ).not.toBeNull();

      // NO ALERT OF THE REFUSAL IS ON THE SCREEN OF B - not after the answer of
      // A and not after the answer of B.
      for (const text of await visibleAlertTexts(page)) {
        expect(text).not.toContain(REFUSAL_OF_THE_DATABASE);
      }

      // THE TWO WRITES CARRY THEIR OWN LEG AND THEIR OWN SESSION
      const calls = patchCallsOf(s, 'leg_financials');

      expect(calls.length).toBe(2);
      expect(calls[0].url).toContain(`leg_id=eq.${LEG_MONEY}`);
      expect(calls[0].sub).toBe(USER_ID);
      expect(calls[1].url).toContain(`leg_id=eq.${LEG_MONEY_OF_B}`);
      expect(calls[1].sub).toBe(USER_ID_TWO);
    } finally {
      // EVERY GATE IS RELEASED - a test that leaves a gate closed hangs the
      // next test of the fake, and the refusal goes with them.
      s.patchRefusal = null;
      relA?.();
      relB?.();
    }
  },
);

// ---------------------------------------------------------------------------
// E11 - THE RECORD THAT IS CLOSED (handleClose - a PATCH of the loads).
//
// THE RED ON THE BASE
//   The closing does NOT take the flag of the writing: the closing of B goes
//   out while the closing of A is still held and the count of the writes is 2
//   even on the base.  The defect of THIS handler is the ANSWER of A: the
//   answer of A re-reads the list of the loads and paints it, so the row of
//   the load of A shows "delivered" on the screen of B - a reader that never
//   asked for that closing sees it.  The test fails on that row and on
//   nothing else.
//
// THE DIALOG OF THE CONFIRMATION
//   The closing asks first: the dialog is in the body of the page and the
//   "Yes" of the reader is the answer of the reader.  The answer of B goes
//   out under the gate of B.
//
// THE OTHER RECORD
//   The closing of B goes to ANOTHER load: the load of A is DELIVERED by the
//   time the write of B is answered and a closed row may not be closed again.
// ---------------------------------------------------------------------------

test(
  'PR23-E11 close: a Save of user A that is still on its way does not paint the closing of A on the screen of B',
  async ({ context, page }) => {
    const s = freshState();

    s.role = 'operations';
    // B CLOSES A RECORD AS WELL - the closing belongs to the office that
    // works with the loads, so the second reader is that office too.
    s.roleOfTheSecondUser = 'operations';

    await installMock(context, s);
    await signIn(page);

    // THE SCREEN OF A - the list of the loads and the closing of the first one
    const rowOfA = rowWithNotes(page, 'E2E mocked load').first();

    await expect(rowOfA).toBeVisible();

    let relA: (() => void) | null = null;
    let relB: (() => void) | null = null;

    try {
      // THE WRITE OF A IS HELD - it goes out and the fake keeps the answer.
      relA = holdWrites(s);

      // THE CLOSING OF A - the dialog asks and the "Yes" of A is the answer.
      await clickAndAnswerTheDialog(
        page,
        rowOfA.getByRole('button', { name: /^deliver$/i }),
      );

      await expect.poll(() => patchCallsOf(s, 'loads').length).toBe(1);

      // THE ANSWER OF A IS WATCHED FOR - it comes when the test lets it.
      const answerOfA = page.waitForResponse(
        (response) =>
          response.request().method() === 'PATCH' &&
          response.url().includes('/rest/v1/loads'),
      );

      // B SIGNS IN FROM ANOTHER TAB OF THE SAME BROWSER
      await switchToUserB(context, page);

      // THE SCREEN OF B - the list of the loads, again
      const rowOfB = rowWithNotes(page, 'E2E mocked load without a value');

      await expect(rowOfB).toBeVisible({ timeout: 20_000 });

      // THE WRITE OF B IS HELD BY A GATE OF ITS OWN
      relB = holdWrites(s);

      // THE CLOSING OF B - the closing does NOT take the flag of the writing,
      // so the answer of B goes out while the answer of A is still away.  The
      // click is bounded and the PROOF is the count of the writes below.
      await clickAndAnswerTheDialog(
        page,
        rowOfB.getByRole('button', { name: /^deliver$/i }),
      );

      // THE WRITE OF B GOES OUT - the closing does NOT take the flag of the
      // writing, so the count of the writes is 2 even on the base.
      await expect.poll(() => patchCallsOf(s, 'loads').length, { timeout: 5000 }).toBe(2);

      // THE ANSWER OF B IS WATCHED FOR - it comes when the test lets it.
      const answerOfB = page.waitForResponse(
        (response) =>
          response.request().method() === 'PATCH' &&
          response.url().includes('/rest/v1/loads'),
      );

      // THE ALERTS THAT ARE ON THE SCREEN BEFORE A ANSWERS
      const alertsBefore = await visibleAlertTexts(page);

      // THE ROW OF A IS STILL THE ROW OF A - the closing of A has not been
      // answered yet, so the load of A is still an ACTIVE load.
      await expect(rowOfA).toContainText(/active/i);

      // A ANSWERS NOW
      relA();
      relA = null;

      await answerOfA;

      // A DID NOT PAINT THE CLOSING OF A ON THE SCREEN OF B - the list of the
      // loads is still there, no alert of A came and the row of the load of A
      // is STILL the row of an active load: a reader that never asked for that
      // closing may not see it.
      //
      //   The window is FIVE observations of the poll, so that an answer that
      //   comes late is still seen.
      let observations = 0;

      await expect
        .poll(
          async () => {
            const url = page.url();

            if (new URL(url).pathname !== '/loads') {
              throw new Error(`the screen moved away: ${url}`);
            }

            const alerts = await visibleAlertTexts(page);

            for (const text of alerts) {
              if (!alertsBefore.includes(text)) {
                throw new Error(`a new alert came to the screen of B: ${text}`);
              }
            }

            const row = await rowOfA.innerText();

            if (/delivered/i.test(row)) {
              throw new Error(`the closing of A reached the screen of B: ${row}`);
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

      // THE TWO WRITES CARRY THEIR OWN LOAD AND THEIR OWN SESSION
      const calls = patchCallsOf(s, 'loads');

      expect(calls.length).toBe(2);
      expect(calls[0].url).toContain(LOAD_ONE.id);
      expect(calls[0].sub).toBe(USER_ID);
      expect(calls[1].url).toContain(LOAD_TWO.id);
      expect(calls[1].sub).toBe(USER_ID_TWO);
    } finally {
      // EVERY GATE IS RELEASED - a test that leaves a gate closed hangs the
      // next test of the fake.
      relA?.();
      relB?.();
    }
  },
);
