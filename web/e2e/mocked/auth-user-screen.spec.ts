import { expect, test, type Page } from '@playwright/test';

// ---------------------------------------------------------------------------
// web/e2e/mocked/auth-user-screen.spec.ts - THE SCREEN OF THE READER THAT IS
// GONE.
//
// THE FINDING (SF-E)
//   The change of the reader throws the FORMS away and the state with them -
//   and the DOM of the reader that is gone STAYS on the screen until the read
//   of the profile of the next reader comes back.  The deferred render waits
//   for that read FIRST (web/src/main.ts, render()), so the saved notes, the
//   typed drafts, the business fields and the file names of the PREVIOUS
//   reader are on the screen of the NEXT reader for as long as the answer of
//   the server takes.
//
//   This is not a new signed-file fetch - the signed link of PR #19 is
//   another thing and it stays fixed.  This is RETAINED OLD PIXELS.
//
// THE FIX
//   In the branch of the auth change the app paints a NEUTRAL page at once:
//     main.page, an h1 of 'Esmar TMS' and one role="status" paragraph that
//     says 'Loading your access...'.
//   The branch runs for a DIFFERENT user, for a SIGNED_OUT and for a
//   PASSWORD_RECOVERY - and NOT for a TOKEN_REFRESHED of the SAME user: that
//   reader keeps his screen and his work.
//
// THE FOUR TESTS
//   D-RETAIN-INACTIVE    the next reader is INACTIVE - /no-access comes.
//   D-RETAIN-PROFILE-500 the read of the profile of the next reader FAILS -
//                        the screen of the broken read comes.
//   D-RETAIN-OTHER-ROLE  the next reader is ACTIVE with another office role -
//                        his own screen comes and the old DRAFT does not come
//                        back.
//   D-RETAIN-SAME-USER   (CONTROL) a TOKEN_REFRESHED of the SAME reader keeps
//                        his screen and his typed draft.
//
// WHAT THE TESTS PROVE WHILE THE READ IS HELD
//   The neutral page is on the screen and NONE of the old content is: the
//   saved note of the request, the unsaved draft of the preparation, the
//   name of the transporter and the name of the file of the compliance.
//
// WHAT THEY DO NOT PROVE
//   After the release the next reader may legitimately see the SHARED data of
//   the request - the note of the requester is a row of the business and the
//   next reader may read it.  The test therefore proves the ABSENCE of the
//   old content WHILE the read is held and proves the absence of the
//   UNSAVED DRAFT afterwards.
//
// THE BARRIER OF THE SWITCH
//   The read of app_users is held (holdProfileRead of the fake) and BOTH
//   tabs read the profile: two reads are the barrier of the change of the
//   reader.  A test that waits for ONE read may look at the screen before the
//   auth event of the tab arrived.
//
// The Supabase of these tests is a FAKE - there is no user, no password and
// no secret in this file.  Every name, every code and every file belongs to
// the domain example.test and to no one at all.
// ---------------------------------------------------------------------------

import {
  USER_EMAIL_TWO,
  USER_ID,
  USER_ID_TWO,
  freshState,
  holdProfileRead,
  installMock,
  restCallsOf,
  writeSession,
  type MockComplianceDocument,
  type MockState,
} from './support/supabase-mock';
import { listenForSessions, otherTabSignsIn, waitForTheSessionOf } from './support/sessions';
import { signIn } from './support/ui4b';
import { switchTab } from './support/redraw';
import {
  OPERATIONS,
  REQUEST_UI7_PENDING_TRANSPORTER,
  TRANSPORTER_UI7_ONE,
  theFormOfTheCreate,
  withUi7Request,
  withUi7Rows,
} from './support/ui7';

/** The note that the REQUESTER saved - it is a row of the business. */
const SAVED_NOTE = 'A note of the requester';

/** The draft that the READER typed and that was never sent. */
const UNSAVED_DRAFT = 'A confidential unsaved draft';

/** The name of the transporter - it identifies the screen. */
const THE_TRANSPORTER = 'E2E UI7 Transporter One';

/** The name of the file of the compliance - it identifies the screen. */
const THE_FILE = 'e2e-pr20-roadworthy.pdf';

/** The words of the neutral page. */
const LOADING = 'Loading your access...';

/** The words of the screen of a broken read of the profile. */
const PROFILE_ERROR = 'Could not load your access - Try again';

/** The words of the page of no access. */
const NO_ACCESS = 'No access - contact Management.';

/**
 * The document of the compliance of the transporter of the tests - a file of
 * the transporter itself.
 */
const DOCUMENT_OF_UI7: MockComplianceDocument = {
  id: 'a0b00000-0000-4000-8000-0000000000a1',
  transporter_id: TRANSPORTER_UI7_ONE.id,
  vehicle_id: null,
  driver_id: null,
  document_type: 'E2E PR20 Roadworthy certificate',
  expiry_date: '2027-01-01',
  bucket_id: 'onboarding-documents',
  object_name: `transporters/${TRANSPORTER_UI7_ONE.id}/compliance/a0b00000-0000-4000-8000-0000000000a1`,
  original_filename: THE_FILE,
  uploaded_by: USER_ID,
  uploaded_at: '2026-12-05T10:00:00.000Z',
  created_by: USER_ID,
  created_at: '2026-12-05T10:00:00.000Z',
};

/**
 * The state of the fake with the screen of the tests - the transporter, the
 * request that waits for a decision, the document of the compliance and the
 * draft of the preparation.
 *
 * @param state the state of the fake
 * @returns the state of the fake
 */
function withTheScreenOfTheTests(state: MockState): MockState {
  withUi7Rows(state);
  withUi7Request(state, REQUEST_UI7_PENDING_TRANSPORTER);

  state.complianceDocuments = [...state.complianceDocuments, { ...DOCUMENT_OF_UI7 }];

  return state;
}

/**
 * The number of the reads of the profile that ARRIVED at the fake.
 *
 * @param state the state of the fake
 * @returns the number of the reads of app_users
 */
function theReadsOfTheProfile(state: MockState): number {
  return restCallsOf(state, 'app_users').filter((call) => call.method === 'GET').length;
}

/**
 * Waits until the read of the profile of the NEXT reader is on its way.
 *
 *   THE BARRIER OF THE CHANGE OF THE READER
 *     The first tab reads the profile of the next reader and the other tab
 *     reads it as well: BOTH of those reads are held, and the paint of the
 *     screen of the next reader waits for the first one.  Two reads are the
 *     barrier of the change of the reader.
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

/**
 * Waits until ONE read of the profile is on its way - the read of the SAME
 * reader after a refresh of his token.  There is no second tab in that case
 * and there is ONE read only.
 *
 * @param state  the state of the fake
 * @param before the number of the reads of the profile before the refresh
 */
async function theProfileOfTheSameReaderIsOnItsWay(
  state: MockState,
  before: number,
): Promise<void> {
  await expect
    .poll(() => theReadsOfTheProfile(state), {
      timeout: 20_000,
      message: 'the read of the profile of the reader never came',
    })
    .toBeGreaterThanOrEqual(before + 1);
}

/**
 * The number of the reads of the BUSINESS that the browser has made - the
 * tables of the screen that the reader that is gone was on.
 *
 * @param state the state of the fake
 * @returns the number of the reads
 */
function theBusinessReads(state: MockState): number {
  const tables = [
    'transporters',
    'transporter_vehicles',
    'transporter_drivers',
    'compliance_documents',
    'approval_requests',
  ];

  let count = 0;

  for (const table of tables) {
    count += restCallsOf(state, table).filter((call) => call.method === 'GET').length;
  }

  return count;
}

/**
 * Opens the screen of the tests - the detail of the transporter, the request
 * that waits for a decision, the document of the compliance and the draft of
 * the preparation that the reader typed.
 *
 * @param page the page of the browser
 */
async function openTheScreenOfTheTests(page: Page): Promise<void> {
  await page.goto('/transporters');

  await page
    .getByRole('row')
    .filter({ hasText: 'E2E-UI7-0001' })
    .getByRole('button', { name: /^open$/i })
    .click();

  await expect(page).toHaveURL(/\/transporters\/[0-9a-f-]{36}$/i);

  // THE REQUEST THAT WAITS FOR A DECISION - its note is on the screen.
  await expect(page.getByText(SAVED_NOTE)).toBeVisible();

  // THE DOCUMENT OF THE COMPLIANCE - the name of the file is on the screen.
  await expect(page.getByText(THE_FILE)).toBeVisible();

  // THE NAME OF THE TRANSPORTER - it identifies the screen.
  await expect(page.getByText(THE_TRANSPORTER).first()).toBeVisible();

  // THE DRAFT OF THE READER - the preparation is open and the note of the
  // reader is in it.
  await page.getByRole('button', { name: /^request transporter approval$/i }).click();

  const form = theFormOfTheCreate(page, OPERATIONS.transporter);

  await expect(form).toBeVisible();

  await form.locator('[name="note"]').fill(UNSAVED_DRAFT);

  await expect(form.locator('[name="note"]')).toHaveValue(UNSAVED_DRAFT);
}

/**
 * Proves that the neutral page is on the screen and that NONE of the old
 * content of the reader that is gone is on it.
 *
 * @param page the page of the browser
 */
async function theNeutralPageIsOnTheScreen(page: Page): Promise<void> {
  // THE NEUTRAL PAGE - an h1 of 'Esmar TMS' and one status that says that
  // the access is on its way.
  expect(
    await page.getByRole('heading', { name: 'Esmar TMS', level: 1 }).count(),
    'the neutral page is not on the screen',
  ).toBe(1);

  expect(
    await page.getByRole('status').count(),
    'the status of the neutral page is not on the screen',
  ).toBe(1);

  expect(
    await page.getByText(LOADING).count(),
    'the words of the neutral page are not on the screen',
  ).toBe(1);

  // AND NONE OF THE OLD CONTENT IS ON THE SCREEN.
  expect(
    await page.getByText(SAVED_NOTE).count(),
    'the saved note of the requester is STILL on the screen',
  ).toBe(0);

  expect(
    await page.locator('textarea[name="note"]').count(),
    'the unsaved draft of the reader that is gone is STILL on the screen',
  ).toBe(0);

  expect(
    await page.getByText(THE_TRANSPORTER).count(),
    'the business fields of the reader that is gone are STILL on the screen',
  ).toBe(0);

  expect(
    await page.getByText(THE_FILE).count(),
    'the name of the file of the reader that is gone is STILL on the screen',
  ).toBe(0);
}

test.describe('the screen of the reader that is gone (SF-E)', () => {
  test('D-RETAIN-INACTIVE: the screen of the reader that is gone is blank while the profile of the INACTIVE next reader is read', async ({
    context,
    page,
  }) => {
    const state = withTheScreenOfTheTests(freshState());

    state.role = 'administration';

    // THE NEXT READER HAS NO INTERFACE - his row says that he is not active
    // any more and he lands on /no-access.
    state.activeOfTheSecondUser = false;

    await installMock(context, state);
    await signIn(page);
    await listenForSessions(page);
    await openTheScreenOfTheTests(page);

    const profilesBefore = theReadsOfTheProfile(state);
    const businessBefore = theBusinessReads(state);

    const release = holdProfileRead(state);

    try {
      await otherTabSignsIn(context, page, USER_ID_TWO, USER_EMAIL_TWO);
      await waitForTheSessionOf(page, USER_ID_TWO);

      await theProfileOfTheNextReaderIsOnItsWay(state, profilesBefore);

      // RED on the base: the screen of the reader that is gone is STILL on the
      // screen - the saved note, the unsaved draft, the business fields and
      // the name of the file.
      await theNeutralPageIsOnTheScreen(page);

      // AND NO QUESTION OF THE BUSINESS WAS ASKED TO PAINT THE NEUTRAL PAGE.
      expect(
        theBusinessReads(state),
        'the neutral page asked a question of the business',
      ).toBe(businessBefore);
    } finally {
      release();
    }

    // AFTER THE RELEASE - the next reader has no interface at all.
    await expect(page).toHaveURL(/\/no-access$/);
    await expect(page.getByText(NO_ACCESS)).toBeVisible();
  });

  test('D-RETAIN-PROFILE-500: the screen of the reader that is gone is blank while the profile of the next reader FAILS', async ({
    context,
    page,
  }) => {
    const state = withTheScreenOfTheTests(freshState());

    state.role = 'administration';

    // THE READ OF THE PROFILE OF THE NEXT READER FAILS - 500.
    state.profileStatusOfTheSecondUser = 500;

    await installMock(context, state);
    await signIn(page);
    await listenForSessions(page);
    await openTheScreenOfTheTests(page);

    const profilesBefore = theReadsOfTheProfile(state);

    const release = holdProfileRead(state);

    try {
      await otherTabSignsIn(context, page, USER_ID_TWO, USER_EMAIL_TWO);
      await waitForTheSessionOf(page, USER_ID_TWO);

      await theProfileOfTheNextReaderIsOnItsWay(state, profilesBefore);

      // RED on the base: the screen of the reader that is gone is STILL on the
      // screen.
      await theNeutralPageIsOnTheScreen(page);
    } finally {
      release();
    }

    // AFTER THE RELEASE - the screen of the broken read of the profile.
    await expect(page.getByText(PROFILE_ERROR)).toBeVisible();

    // AND NO OLD CONTENT COMES BACK.
    expect(
      await page.locator('textarea[name="note"]').count(),
      'the unsaved draft of the reader that is gone came back',
    ).toBe(0);
  });

  test('D-RETAIN-OTHER-ROLE: the screen of the reader that is gone is blank while the profile of the next reader with another role is read', async ({
    context,
    page,
  }) => {
    const state = withTheScreenOfTheTests(freshState());

    state.role = 'administration';

    // THE NEXT READER IS ACTIVE AND HIS ROLE IS ANOTHER OFFICE ROLE.
    state.roleOfTheSecondUser = 'operations';

    await installMock(context, state);
    await signIn(page);
    await listenForSessions(page);
    await openTheScreenOfTheTests(page);

    const profilesBefore = theReadsOfTheProfile(state);

    const release = holdProfileRead(state);

    try {
      await otherTabSignsIn(context, page, USER_ID_TWO, USER_EMAIL_TWO);
      await waitForTheSessionOf(page, USER_ID_TWO);

      await theProfileOfTheNextReaderIsOnItsWay(state, profilesBefore);

      // RED on the base: the screen of the reader that is gone is STILL on the
      // screen.
      await theNeutralPageIsOnTheScreen(page);
    } finally {
      release();
    }

    // AFTER THE RELEASE - the next reader may legitimately see the SHARED
    // data of the request: the note of the requester is a row of the business
    // and he may read it.  The UNSAVED DRAFT of the reader that is gone may
    // never come back.
    await expect(page.getByText(SAVED_NOTE)).toBeVisible();

    expect(
      await page.locator('textarea[name="note"]').count(),
      'the unsaved draft of the reader that is gone came back',
    ).toBe(0);
  });

  test('D-RETAIN-SAME-USER (CONTROL): the TOKEN_REFRESHED of the SAME reader keeps his screen and his draft', async ({
    context,
    page,
  }) => {
    const state = withTheScreenOfTheTests(freshState());

    state.role = 'administration';

    await installMock(context, state);
    await signIn(page);
    await openTheScreenOfTheTests(page);

    const profilesBefore = theReadsOfTheProfile(state);

    const release = holdProfileRead(state);

    try {
      // THE SESSION OF THE BROWSER EXPIRES WITHIN ONE TICK OF THE SDK - the
      // tick reads the session of the storage.
      await writeSession(page, 30);

      // THE TAB COMES BACK - the SDK refreshes the token of the SAME reader.
      await switchTab(page);

      await theProfileOfTheSameReaderIsOnItsWay(state, profilesBefore);

      // THE SCREEN OF THE READER IS STILL HIS - the draft of the reader that
      // is HERE is his work and a refresh of his token does not throw it
      // away.
      //
      // GREEN on the base and GREEN after the fix: the neutral page is for
      // ANOTHER reader, for a sign out and for a recovery - and NOT for a
      // refresh of the token of the reader that is there.
      await expect(page.getByText(SAVED_NOTE)).toBeVisible();
      await expect(page.getByText(THE_TRANSPORTER).first()).toBeVisible();
      await expect(theFormOfTheCreate(page, OPERATIONS.transporter)).toBeVisible();
      await expect(
        theFormOfTheCreate(page, OPERATIONS.transporter).locator('[name="note"]'),
      ).toHaveValue(UNSAVED_DRAFT);

      expect(
        await page.getByRole('status').count(),
        'the screen of the reader was blanked by a refresh of his own token',
      ).toBe(0);
    } finally {
      release();
    }

    // AFTER THE RELEASE - the screen of the reader is STILL his.
    await expect(page.getByText(SAVED_NOTE)).toBeVisible();
    await expect(
      theFormOfTheCreate(page, OPERATIONS.transporter).locator('[name="note"]'),
    ).toHaveValue(UNSAVED_DRAFT);
  });
});
