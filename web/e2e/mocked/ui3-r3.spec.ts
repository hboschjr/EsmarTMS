import { expect, test } from '@playwright/test';

// ---------------------------------------------------------------------------
// THE ROUND 3 OF THE REVIEW OF UI-3 - THE MOCKED TESTS.
//
// WHAT IS PROVED HERE
//   * the grant of the GIT opens on a deep link that carries the id of the
//     load in UPPER CASE: the id of the route and the id of the server are
//     ONE id, and the case of the letters of a uuid is not a thing;
//   * a grant that waits for its answer paints NOTHING for a reader that came
//     in the meantime - even when the load is the very same load;
//   * the form of the grant is INERT while another save of UI-3 is on its
//     way.
//
// THE ONE RED OF THIS ROUND
//   The first test of this file is RED against the code of 42830f4: the
//   opener of the grant compares the id of the route with the id of the load
//   as STRINGS, and the route keeps the letters of the link as they are.
//   The click on "Grant GIT override" on an upper-case deep link does NOTHING
//   at all - no form and no message.  The fix belongs to the code (the two
//   ids are compared without the case) and NOT to this file - a test that is
//   green is a test that proves nothing.
//
// THE FAKE IS LIKE POSTGRES
//   The column uuid of PostgreSQL compares the ids without the case of their
//   letters, and the fake of this file does the same: the deep link of the
//   first test finds the row that it is the link of.
//
// THE PAGE IS RELOADED ONCE
//   The deep link of the first test IS a reload of the page: the address of
//   the link is the thing that is under test.  Every other step of every test
//   here is a CLICK of the interface.
//
// The Supabase of this test is a FAKE - there is no user, no password and no
// secret in this file.
// ---------------------------------------------------------------------------

import {
  freshState,
  holdTable,
  holdWrites,
  insertCallsOf,
  installMock,
  USER_EMAIL_TWO,
  USER_ID_TWO,
} from './support/supabase-mock';
import {
  FORM,
  GIT_COVER,
  LOAD_UI3,
  grantButton,
  loadCard,
  notesOfTheLoad,
  openLoad,
  refuseDelivery,
  signIn,
  withUi3Rows,
} from './support/ui3';
import { listenForSessions, otherTabSignsIn, waitForTheSessionOf } from './support/sessions';

/** The depot that the reader of the tests types. */
const DEPOT = 'E2E ui3 depot of the second day';

// THE TESTS OF UI-3 ARE QUICK - the fake of the database answers at once and
// the screen of the interface is small.  The timeout is short so that a test
// that waits for a thing that is not there fails fast.
test.setTimeout(40_000);

// ---------------------------------------------------------------------------
// M1 - THE GRANT OPENS ON A DEEP LINK THAT CARRIES THE ID IN UPPER CASE.
// ---------------------------------------------------------------------------

test.describe('the grant of the GIT and the case of the letters of the id', () => {
  test('the form of the grant opens on a deep link with the id in UPPER CASE', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    // THE DEEP LINK - the id of the load in UPPER CASE.  The uuid of Postgres
    // does not care about the case of its letters, so the link is the link of
    // that load and the detail of it is painted.
    await page.goto(`/loads/${LOAD_UI3.id.toUpperCase()}`);

    await expect(page).toHaveURL(/\/loads\/[0-9A-F-]{36}$/);

    // THE DETAIL IS ON THE SCREEN - the heading of the load and its notes.
    await expect(page.getByRole('heading', { name: 'The load', level: 1 })).toBeVisible();
    await expect(notesOfTheLoad(page)).toHaveText(LOAD_UI3.notes ?? '');

    // THE REFUSAL OF THE GIT - the refusal opens the way to the grant.
    await refuseDelivery(page, state);

    // THE CLICK ON THE GRANT - the id of the route and the id of the server
    // are ONE id.
    await grantButton(page).first().click();

    // THE FORM OF THE GRANT IS OPEN - the click of the reader on an upper-case
    // deep link is the click of the reader on the load.
    await expect(page.locator(FORM.override)).toHaveCount(1);
  });
});

// ---------------------------------------------------------------------------
// S1 - A GRANT THAT WAITS FOR ITS ANSWER PAINTS NOTHING FOR A NEW READER.
// ---------------------------------------------------------------------------

test.describe('the answer of the grant and the reader that comes in', () => {
  test('the form of the grant paints NOTHING for a reader that came while the answer was on its way', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    // THE LOAD OF THE GRANT - the delivery is refused and the refusal opens
    // the way to the grant.
    await openLoad(page, LOAD_UI3);

    await refuseDelivery(page, state);

    // THE ANSWER OF THE TRUCKS IS LATE - the opener of the grant waits for
    // the trucks of the legs of this load.
    const release = holdTable(state, 'vehicles');

    await grantButton(page).first().click();

    // THE READ IS ON ITS WAY - it waits for the release of the test.
    await expect.poll(() => state.heldReads).toBeGreaterThan(0);

    // THE OTHER READER - another MANAGEMENT user signs in in another tab of
    // the same browser.  The page is NOT left: it is the very same load.
    await listenForSessions(page);

    await otherTabSignsIn(context, page, USER_ID_TWO, USER_EMAIL_TWO);

    await waitForTheSessionOf(page, USER_ID_TWO);

    // THE PAGE IS STILL THE DETAIL OF THE LOAD - the reader did not go back.
    await expect(page).toHaveURL(/\/loads\/[0-9a-f-]{36}$/);

    // AND THE SCREEN OF THE READER THAT IS GONE IS BLANK - SF-E (DENNIS 15h).
    //   The neutral page of the change of the reader is on the screen and the
    //   form of the grant of the reader that is gone went with it.
    await expect(page.getByRole('status')).toHaveText('Loading your access...');

    // THE ANSWER OF THE SERVER LANDS NOW - it belongs to the reader that asked
    // for it and to nothing else.
    release();

    // THE FORM OF THE GRANT IS NOT PAINTED - and it is not painted later
    // either, so the wait for it is the proof.
    const painted = await page
      .waitForSelector(FORM.override, { timeout: 5_000, state: 'attached' })
      .then(() => true)
      .catch(() => false);

    expect.soft(
      painted,
      'the form of the grant was painted for the reader that came in the meantime',
    ).toBe(false);

    // AND NOTHING IS WRITTEN - a form that is not painted is a form that is
    // not there.
    await page.waitForTimeout(500);

    expect(insertCallsOf(state, 'git_overrides')).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// THE WRITE THAT IS ON ITS WAY OWNS THE FORM OF THE GRANT.
// ---------------------------------------------------------------------------

test.describe('the write that is on its way owns the form of the grant', () => {
  test('the form of the grant does NOT open while the save of the load is on its way', async ({
    context,
    page,
  }) => {
    const state = withUi3Rows(freshState());

    state.role = 'management';

    await installMock(context, state);
    await signIn(page);

    // THE LOAD OF THE GRANT - the delivery is refused and the refusal opens
    // the way to the grant.
    await openLoad(page, LOAD_UI3);

    await refuseDelivery(page, state);

    // THE FORM OF THE FIELDS OF THE LOAD - the load is open and management
    // may change the fields of it.
    await loadCard(page).getByRole('button', { name: /^edit$/i }).click();

    const loadForm = page.locator('form[data-form="load-edit"]');

    await expect(loadForm).toBeVisible();

    await loadForm.locator('input[name="depot"]').fill(DEPOT);

    // THE SAVE IS ON ITS WAY - the answer of the server waits for the test.
    const release = holdWrites(state);

    await loadForm.getByRole('button', { name: /^save$/i }).click();

    // THE OTHER FORM - the reader may NOT open the form of the grant while the
    // save of the load is on its way.
    await grantButton(page).first().click();

    // THE FORM OF THE GRANT IS NOT OPEN - and it is not painted later either,
    // so the wait for it is the proof.
    const painted = await page
      .waitForSelector(FORM.override, { timeout: 5_000, state: 'attached' })
      .then(() => true)
      .catch(() => false);

    expect.soft(
      painted,
      'the form of the grant opened while the save of the load was on its way',
    ).toBe(false);

    // THE ANSWER OF THE SERVER - the refusal lands in the form that was sent.
    release();

    await expect(loadForm.getByRole('alert')).toHaveText(GIT_COVER);

    // AND NOTHING IS WRITTEN - a grant that is not painted is a grant that is
    // not there.
    await page.waitForTimeout(500);

    expect(insertCallsOf(state, 'git_overrides')).toHaveLength(0);
  });
});
