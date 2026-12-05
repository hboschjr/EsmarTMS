import { expect, test, type Locator, type Page } from '@playwright/test';

// ---------------------------------------------------------------------------
// web/e2e/mocked/ui6-link-user.spec.ts - THE SIGNED LINK OF THE READER THAT
// WAS THERE.
//
// THE MUST-FIX OF DENNIS FOR PR #18 (comment 7424994291 on PR #18)
//   The administration opens a transporter document and presses Open: the
//   signed anchor "Open the file" is shown.  Then ANOTHER user signs in from
//   another tab while the next user's read of app_users is HELD.
//
//   The user change calls clearUi6Forms() -> dropTheLinkOfTheOpen()
//   (web/src/main.ts), which only nulls the state `complianceLink`.  The
//   RENDERED anchor stays in the DOM until a render() runs - and render()
//   FIRST waits for the profile of the new reader.  So the signed link of the
//   PREVIOUS user stays clickable for the next user, who may not read the
//   compliance documents at all (inactive, no profile, a broken read).
//
//   THE TOKEN IS THE ONLY PROOF
//     A signed URL is a BEARER address: the GET of it carries the token and
//     nothing else, and no session of any reader is asked for (the fake of
//     Storage says so).  Within its 60 seconds the click gets the bytes of the
//     file of the previous reader.
//
//   THE CONTRACT OF THE FIX
//     The signed link leaves the screen with its state: a user change, a route
//     reset and the 60 seconds of the link all take the rendered anchor away
//     - and they take it away AT ONCE, without waiting for a paint.
//
// THE HOLDS OF THE TEST
//   The read of app_users is held (holdProfileRead of the fake): the paint of
//   the next reader waits for it, and the screen of the reader that was there
//     stays on the screen - with the link that is on it.
//
//   The read of the loads and the read of the transporter are held as well
//   (holdTable of the fake): the paint of the page that comes waits for them,
//   and the screen of the page that is left stays on the screen - with the
//   link that is on it.
//
// THE VARIANTS - they are RED today and they have to be GREEN after the fix
//   U6-LINK-USER-1  the next reader is active - the read of his profile is
//                   held.
//   U6-LINK-USER-2  the next reader is INACTIVE - he lands on /no-access.
//   U6-LINK-USER-3  the read of the profile of the next reader FAILS (500).
//   U6-LINK-USER-4  the next reader has a role that may NOT read the
//                   compliance documents.
//
// THE CONTROLS - they are GREEN today and they have to stay green
//   U6-LINK-USER-C1  no hold: the paint of the next reader lands and the
//                    screen is painted without the link.
//   U6-LINK-USER-C2  a SIGNED_OUT from another tab: the sign in is painted
//                    without a profile read and the link is never there.
//
// THE TWO OF THE SCREEN THAT IS LEFT
//   U6-LINK-ROUTE  a walk to another route drops the rendered link - the paint
//                  of the page that comes is held, so the link may only leave
//                  the screen that asked for it BY ITSELF.
//   U6-LINK-60     the 60 seconds drop the rendered link - the paint of the
//                  page is held, so the link may only leave the screen BY
//                  ITSELF.
//
// EVERY RED TEST OF THIS FILE FAILS ON AN ASSERTION ABOUT THE DEFECT - and
// never on a locator and never on a timeout.
//
// The Supabase of these tests is a FAKE - there is no user, no password and no
// secret in this file.  Every name, every code and every file belongs to the
// domain example.test and to no one at all.
// ---------------------------------------------------------------------------

import {
  USER_EMAIL_TWO,
  USER_ID_TWO,
  freshState,
  holdProfileRead,
  holdTable,
  installMock,
  restCallsOf,
  storageGetCallsOf,
  storageSignCallsOf,
  type MockState,
  type ProfileAnswer,
} from './support/supabase-mock';
import { listenForSessions, otherTabSignsIn, waitForTheSessionOf } from './support/sessions';
import { signIn } from './support/ui4b';
import {
  PDF_OF_UI6,
  openTheSection,
  theRowOfTheDocument,
  withUi6Rows,
} from './support/ui6';

// ---------------------------------------------------------------------------
// THE HELPERS OF THIS FILE
// ---------------------------------------------------------------------------

/**
 * The number of the reads of the profile that ARRIVED at the fake - a read
 * that is held is counted when it arrives and not when it is answered.
 *
 * @param state the state of the fake
 * @returns the number of the reads of app_users
 */
function theReadsOfTheProfile(state: MockState): number {
  return restCallsOf(state, 'app_users').filter((call) => call.method === 'GET').length;
}

/**
 * The signed anchors that are on the screen - the anchors of the signed URLs.
 *
 * @param page the page of the browser
 * @returns the number of the anchors
 */
async function theSignedAnchorsOnTheScreen(page: Page): Promise<number> {
  return page.locator('a[href*="/object/sign/"]').count();
}

/**
 * The words of the link of the open that are on the screen.
 *
 * @param page the page of the browser
 * @returns the number of the nodes that carry the words
 */
async function theWordsOfTheLinkOnTheScreen(page: Page): Promise<number> {
  return page.getByText('Open the file').count();
}

/**
 * Opens the file of the document of the tests and waits for the signed anchor.
 *
 * @param page  the page of the browser
 * @param state the state of the fake
 * @returns the anchor of the signed link
 */
async function openTheFileOfTheDocument(page: Page, state: MockState): Promise<Locator> {
  const row = theRowOfTheDocument(page, PDF_OF_UI6.name);

  await row.getByRole('button', { name: /^open$/i }).click();

  // THE BARRIER - the sign is in the log of the fake.
  await expect
    .poll(() => storageSignCallsOf(state).length, {
      message: 'the sign of the object never went out',
    })
    .toBe(1);

  const link = row.getByRole('link');

  await expect(link).toHaveCount(1);
  await expect(link).toHaveAttribute('target', '_blank');

  return link;
}

/**
 * The answers that the fake gave to the reads of the row of the SECOND user -
 * the next reader of the tests.
 *
 * THE NEXT READER IS THE READER OF THE VARIANT
 *   A variant of these tests is worth nothing if the next reader is not the
 *   reader that the variant wants him to be: the fake answers him with the row
 *   of the variant, and the test proves it.
 *
 * @param state the state of the fake
 * @returns the answers of the reads of the row of the next reader
 */
function theProfilesOfTheNextReader(state: MockState): ProfileAnswer[] {
  const answers = state.profileAnswers.filter(
    (answer) => answer.sub !== null && answer.sub.toLowerCase() === USER_ID_TWO.toLowerCase(),
  );

  expect(
    answers.length,
    'the read of the row of the next reader never came to the fake',
  ).toBeGreaterThan(0);

  return answers;
}

/**
 * Waits until the read of the profile of the NEXT reader is on its way.
 *
 *   THE BARRIER OF THE PAINT THAT WAITS
 *     The first tab reads the profile of the next reader and the other tab
 *     reads it as well: BOTH of those reads are held, and the paint of the
 *     screen of the next reader waits for the first one.  A test that waits
 *     for ONE read may look at the screen before the auth event of the first
 *     tab arrived - and the link is still there because the app has not heard
 *     of the change of the reader yet.  Two reads are the barrier of the
 *     change of the reader.
 *
 * @param state  the state of the fake
 * @param before the number of the reads of the profile before the change
 */
async function theProfileOfTheNextReaderIsOnItsWay(
  state: MockState,
  before: number,
): Promise<void> {
  await expect
    .poll(() => theReadsOfTheProfile(state), {
      timeout: 20_000,
      message: 'the read of the profile of the next reader never came',
    })
    .toBeGreaterThanOrEqual(before + 2);
}

// ---------------------------------------------------------------------------
// THE VARIANTS - THE NEXT READER MAY NOT READ THE DOCUMENTS
// ---------------------------------------------------------------------------

test.describe('PR #19: the signed link leaves the screen with its state', () => {
  test('U6-LINK-USER-1: the signed link is gone while the profile of the next reader is read', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    const link = await openTheFileOfTheDocument(page, state);

    await link.scrollIntoViewIfNeeded();

    const box = await link.boundingBox();

    if (box === null) throw new Error('the signed link is not on the screen');

    const profilesBefore = theReadsOfTheProfile(state);

    // THE READ OF THE PROFILE OF THE NEXT READER IS HELD.
    const release = holdProfileRead(state);

    try {
      await listenForSessions(page);
      await otherTabSignsIn(context, page, USER_ID_TWO, USER_EMAIL_TWO);
      await waitForTheSessionOf(page, USER_ID_TWO);

      await theProfileOfTheNextReaderIsOnItsWay(state, profilesBefore);

      // THE ROW OF THE NEXT READER - he is an active reader and his row is
      // read the normal way.
      for (const answer of theProfilesOfTheNextReader(state)) {
        expect(answer.status, 'the row of the next reader was not read').toBe(200);
        expect(answer.active, 'the next reader is not active').toBe(true);
      }

      // THE SIGNED LINK OF THE READER THAT WAS THERE IS NOT ON THE SCREEN.
      //
      // RED today: the anchor of the signed URL stays in the DOM - the state
      // was thrown away and the screen was not painted yet.
      expect(
        await theSignedAnchorsOnTheScreen(page),
        'the signed link of the previous reader is STILL on the screen',
      ).toBe(0);

      expect(
        await theWordsOfTheLinkOnTheScreen(page),
        'the words of the signed link are STILL on the screen',
      ).toBe(0);

      // AND A CLICK WHERE IT WAS SENDS NO SIGNED GET OF THE OBJECT.
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForTimeout(500);

      expect(
        storageGetCallsOf(state),
        'the bytes of the file of the previous reader went out to the next reader',
      ).toHaveLength(0);
    } finally {
      release();
    }
  });

  test('U6-LINK-USER-2: the signed link is gone while the profile of the INACTIVE next reader is read', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    // THE NEXT READER HAS NO INTERFACE - his row of app_users says that he
    // is not active any more and he lands on /no-access.
    state.activeOfTheSecondUser = false;

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    const link = await openTheFileOfTheDocument(page, state);

    await link.scrollIntoViewIfNeeded();

    const box = await link.boundingBox();

    if (box === null) throw new Error('the signed link is not on the screen');

    const profilesBefore = theReadsOfTheProfile(state);

    const release = holdProfileRead(state);

    try {
      await listenForSessions(page);
      await otherTabSignsIn(context, page, USER_ID_TWO, USER_EMAIL_TWO);
      await waitForTheSessionOf(page, USER_ID_TWO);

      await theProfileOfTheNextReaderIsOnItsWay(state, profilesBefore);

      // THE ROW OF THE NEXT READER - he has NO INTERFACE: his row says that
      // he is not active any more.
      for (const answer of theProfilesOfTheNextReader(state)) {
        expect(answer.active, 'the next reader is still active').toBe(false);
      }

      expect(
        await theSignedAnchorsOnTheScreen(page),
        'the signed link of the previous reader is STILL on the screen',
      ).toBe(0);

      expect(
        await theWordsOfTheLinkOnTheScreen(page),
        'the words of the signed link are STILL on the screen',
      ).toBe(0);

      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForTimeout(500);

      expect(
        storageGetCallsOf(state),
        'the bytes of the file of the previous reader went out to the next reader',
      ).toHaveLength(0);
    } finally {
      release();
    }
  });

  test('U6-LINK-USER-3: the signed link is gone while the profile of the next reader FAILS to be read', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    // THE READ OF THE PROFILE OF THE NEXT READER FAILS - 500: the interface
    // is told nothing about the role of the next reader.
    state.profileStatusOfTheSecondUser = 500;

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    const link = await openTheFileOfTheDocument(page, state);

    await link.scrollIntoViewIfNeeded();

    const box = await link.boundingBox();

    if (box === null) throw new Error('the signed link is not on the screen');

    const profilesBefore = theReadsOfTheProfile(state);

    const release = holdProfileRead(state);

    try {
      await listenForSessions(page);
      await otherTabSignsIn(context, page, USER_ID_TWO, USER_EMAIL_TWO);
      await waitForTheSessionOf(page, USER_ID_TWO);

      await theProfileOfTheNextReaderIsOnItsWay(state, profilesBefore);

      // THE READ OF THE ROW OF THE NEXT READER FAILED - the fake answered him
      // with a failure and not with a row.
      for (const answer of theProfilesOfTheNextReader(state)) {
        expect(answer.status, 'the row of the next reader was read').toBe(500);
      }

      expect(
        await theSignedAnchorsOnTheScreen(page),
        'the signed link of the previous reader is STILL on the screen',
      ).toBe(0);

      expect(
        await theWordsOfTheLinkOnTheScreen(page),
        'the words of the signed link are STILL on the screen',
      ).toBe(0);

      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForTimeout(500);

      expect(
        storageGetCallsOf(state),
        'the bytes of the file of the previous reader went out to the next reader',
      ).toHaveLength(0);
    } finally {
      release();
    }
  });

  test('U6-LINK-USER-4: the signed link is gone while the profile of a next reader that may NOT read the documents is read', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    // THE NEXT READER MAY NOT READ THE COMPLIANCE DOCUMENTS - 'hermes' gets
    // no interface of the office at all.
    state.roleOfTheSecondUser = 'hermes';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    const link = await openTheFileOfTheDocument(page, state);

    await link.scrollIntoViewIfNeeded();

    const box = await link.boundingBox();

    if (box === null) throw new Error('the signed link is not on the screen');

    const profilesBefore = theReadsOfTheProfile(state);

    const release = holdProfileRead(state);

    try {
      await listenForSessions(page);
      await otherTabSignsIn(context, page, USER_ID_TWO, USER_EMAIL_TWO);
      await waitForTheSessionOf(page, USER_ID_TWO);

      await theProfileOfTheNextReaderIsOnItsWay(state, profilesBefore);

      // THE ROW OF THE NEXT READER - his role may NOT read the compliance
      // documents.
      for (const answer of theProfilesOfTheNextReader(state)) {
        expect(answer.role, 'the next reader may read the documents').toBe('hermes');
      }

      expect(
        await theSignedAnchorsOnTheScreen(page),
        'the signed link of the previous reader is STILL on the screen',
      ).toBe(0);

      expect(
        await theWordsOfTheLinkOnTheScreen(page),
        'the words of the signed link are STILL on the screen',
      ).toBe(0);

      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForTimeout(500);

      expect(
        storageGetCallsOf(state),
        'the bytes of the file of the previous reader went out to the next reader',
      ).toHaveLength(0);
    } finally {
      release();
    }
  });

  // -------------------------------------------------------------------------
  // THE CONTROLS
  // -------------------------------------------------------------------------

  test('U6-LINK-USER-C1 (CONTROL): without a hold the screen of the next reader is painted without the link', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    const link = await openTheFileOfTheDocument(page, state);

    await link.scrollIntoViewIfNeeded();

    const box = await link.boundingBox();

    if (box === null) throw new Error('the signed link is not on the screen');

    // NO HOLD - the paint of the next reader lands and the screen of the
    // section is painted again without the link.
    await listenForSessions(page);
    await otherTabSignsIn(context, page, USER_ID_TWO, USER_EMAIL_TWO);
    await waitForTheSessionOf(page, USER_ID_TWO);

    await expect
      .poll(
        async () => theSignedAnchorsOnTheScreen(page),
        {
          timeout: 20_000,
          message: 'the signed link is still on the screen after the change of the reader',
        },
      )
      .toBe(0);

    expect(await theWordsOfTheLinkOnTheScreen(page)).toBe(0);

    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(500);

    expect(storageGetCallsOf(state)).toHaveLength(0);
  });

  test('U6-LINK-USER-C2 (CONTROL): a SIGNED_OUT from another tab paints the sign in and no link', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    const link = await openTheFileOfTheDocument(page, state);

    await link.scrollIntoViewIfNeeded();

    const box = await link.boundingBox();

    if (box === null) throw new Error('the signed link is not on the screen');

    // THE SECOND TAB - it is opened BEFORE the hold, so that it has the
    // screen that carries the button of the sign out.
    const other = await context.newPage();

    await other.goto('/loads');
    await expect(other.getByRole('button', { name: /log ?out/i })).toBeVisible();

    // THE READ OF THE PROFILE IS HELD - the sign out paints the sign in
    // without a profile read and the hold is of no matter to it.
    const release = holdProfileRead(state);

    try {
      await other.getByRole('button', { name: /log ?out/i }).click();

      await expect(page).toHaveURL(/\/login/);
      await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();

      expect(
        await theSignedAnchorsOnTheScreen(page),
        'the signed link of the reader that was there is STILL on the screen',
      ).toBe(0);

      expect(await theWordsOfTheLinkOnTheScreen(page)).toBe(0);

      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForTimeout(500);

      expect(storageGetCallsOf(state)).toHaveLength(0);
    } finally {
      release();
    }
  });

  test('U6-LINK-ROUTE: a walk to another route drops the rendered link', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    const link = await openTheFileOfTheDocument(page, state);

    await link.scrollIntoViewIfNeeded();

    const box = await link.boundingBox();

    if (box === null) throw new Error('the signed link is not on the screen');

    // THE READER WALKS TO ANOTHER PAGE - the link of the open belongs to the
    // screen that asked for it.
    //
    // THE PAINT OF THE PAGE THAT COMES IS HELD - the read of the loads waits
    // for the release of the test: the screen of the page that is left stays
    // on the screen, with the link that is on it.  The link may only leave
    // that screen BY ITSELF.
    const release = holdTable(state, 'loads');

    try {
      await page.getByRole('link', { name: 'Loads' }).click();

      await expect(page).toHaveURL(/\/loads/);

      expect(
        await theSignedAnchorsOnTheScreen(page),
        'the signed link of the page that was left is STILL on the screen',
      ).toBe(0);

      expect(await theWordsOfTheLinkOnTheScreen(page)).toBe(0);

      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForTimeout(500);

      expect(storageGetCallsOf(state)).toHaveLength(0);
    } finally {
      release();
    }
  });

  // -------------------------------------------------------------------------
  // THE 60 SECONDS - THE SAME REMOVAL
  // -------------------------------------------------------------------------

  test('U6-LINK-60: the 60 seconds take the rendered link away even when the paint is held', async ({
    context,
    page,
  }) => {
    const state = withUi6Rows(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);
    await openTheSection(page);

    // THE CLOCK OF THE BROWSER - the 60 seconds of the link are the clock of
    // the browser and the test moves it on.
    await page.clock.install();

    const link = await openTheFileOfTheDocument(page, state);

    await link.scrollIntoViewIfNeeded();

    // THE PAINT OF THE PAGE IS HELD - the read of the transporter waits for
    // the release of the test: the page of the transporter stays on the screen
    // and the link may only leave it BY ITSELF.
    const release = holdTable(state, 'transporters');

    try {
      expect(await theSignedAnchorsOnTheScreen(page)).toBe(1);

      // THE 60 SECONDS ARE OVER.
      await page.clock.fastForward(61_000);
      await page.waitForTimeout(500);

      // RED today: the anchor of the signed URL stays in the DOM until a
      // paint comes - and the paint is held.
      expect(
        await theSignedAnchorsOnTheScreen(page),
        'the signed link is STILL on the screen after the 60 seconds of its life',
      ).toBe(0);

      expect(await theWordsOfTheLinkOnTheScreen(page)).toBe(0);
    } finally {
      release();
    }
  });
});
