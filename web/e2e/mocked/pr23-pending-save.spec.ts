import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';

import {
  CUSTOMER_ONE,
  freshState,
  holdWrites,
  insertCallsOf,
  installMock,
  LOAD_DRAFT,
  loadWithNotes,
  patchCallsOf,
  TRANSPORTER_ONE,
  USER_ID,
  USER_ID_TWO,
  USER_EMAIL_TWO,
  VEHICLE_ONE,
} from './support/supabase-mock';
import {
  activateButton,
  addLegButton,
  createLoadButton,
  FORM,
  loadEditButton,
  signIn,
} from './support/ui2a';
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
//   The four tests below are the ONE case of SF-e with four different
//   handlers: the leg that is added, the load that is activated, the fields of
//   the load that are edited and the leg that is edited.  The steps of the
//   case are the SAME for the four of them, so they live here - once.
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
