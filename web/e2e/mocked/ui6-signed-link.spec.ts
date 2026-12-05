import { expect, test } from '@playwright/test';

// ---------------------------------------------------------------------------
// web/e2e/mocked/ui6-signed-link.spec.ts - THE SIGNED LINK THAT EXPIRES.
//
// THE SHOULD-FIX OF DENNIS FOR PR #18 (comment 7423481561 on PR #18)
//   The signed link of a document lives 60 seconds - SIGNED_URL_SECONDS
//   (compliance.ts:37) and complianceLink (main.ts:4413).  The link of the
//   open is painted on the screen and it STAYS there: nothing removes it
//   when its 60 seconds are over, and the reader carries a dead address.
//
//   THE CONTRACT OF THE FIX
//     The link of the open is gone from the screen when the 60 seconds of
//     its life are over.  The reader must not be able to activate a dead
//     link - and the screen must not keep an address that is dead.
//
//   THE CLOCK OF THE TEST
//     The 60 seconds are the clock of the BROWSER and not the clock of the
//     machine: the test installs the clock of Playwright (page.clock) and
//     moves it on.  The clock is installed BEFORE the reader opens the file,
//     so that the timer of the fix - if there is one - is a timer of the
//     fake clock and not a timer of the machine.
//
//     The clock moves 61 seconds and not 60: the test must not stand on the
//     boundary of a timer, and a link that is one second late is a link that
//     is still dead.
//
// EVERY RED TEST OF THIS FILE FAILS ON AN ASSERTION ABOUT THE DEFECT - and
// never on a locator and never on a timeout.
//
// The Supabase of these tests is a FAKE - there is no user, no password and no
// secret in this file.
// ---------------------------------------------------------------------------

import {
  freshState,
  installMock,
  storageSignCallsOf,
} from './support/supabase-mock';
import { signIn } from './support/ui4b';
import {
  BUCKET,
  DOCUMENT_UI6_ONE,
  PDF_OF_UI6,
  openTheSection,
  theRowOfTheDocument,
  withUi6Rows,
} from './support/ui6';

test.describe('PR #19: the signed link of a document leaves the screen when it expires', () => {
  test('U6-LINK-1: the link of the open is gone from the screen after its 60 seconds', async ({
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

    const before = await page.evaluate(() => Date.now());

    const onScreen = theRowOfTheDocument(page, PDF_OF_UI6.name);

    await onScreen.getByRole('button', { name: /^open$/i }).click();

    // THE BARRIER - the sign is in the log of the fake.
    await expect
      .poll(() => storageSignCallsOf(state).length, {
        message: 'the sign of the object never went out',
      })
      .toBe(1);

    expect((storageSignCallsOf(state)[0].body as { expiresIn?: unknown }).expiresIn).toBe(60);
    expect(storageSignCallsOf(state)[0].path).toBe(`${BUCKET}/${DOCUMENT_UI6_ONE.object_name}`);

    // THE LINK IS ON THE SCREEN - the anchor of the file of the document.
    const link = onScreen.getByRole('link');

    await expect(link).toHaveCount(1);
    await expect(link).toHaveAttribute('target', '_blank');

    // THE 60 SECONDS ARE OVER - the link of the file is dead and it is not on
    // the screen any more.
    await page.clock.fastForward(61_000);

    // THE CLOCK OF THE BROWSER DID MOVE - the 61 seconds are over in the page
    // and not only in the test.
    const after = await page.evaluate(() => Date.now());

    expect(after - before, 'the clock of the browser did not move').toBeGreaterThanOrEqual(61_000);

    // RED today: the link of the open is still on the screen - the 60 seconds
    // of its life are over and it never goes away.
    await expect(
      link,
      'the signed link is STILL on the screen after the 60 seconds of its life',
    ).toHaveCount(0);
  });

  test('U6-LINK-2 (CONTROL): the clock of the browser moves the timers of the page', async ({
    page,
  }) => {
    // THE HARNESS OF THE TEST - a timer of the page of 60 seconds is a timer
    // of the fake clock, and the fake clock moves it.  Without this control
    // the red test above could fail because of the TOOLING and not because of
    // the app.
    await page.clock.install();

    await page.evaluate(() => {
      const win = window as unknown as { __fired?: boolean };

      win.__fired = false;

      window.setTimeout(() => {
        win.__fired = true;
      }, 60_000);
    });

    await page.clock.fastForward(61_000);

    expect(
      await page.evaluate(() => (window as unknown as { __fired?: boolean }).__fired),
      'the timer of the page never fired - the clock of the test does not drive the page',
    ).toBe(true);
  });
});
