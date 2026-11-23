import { expect, test, type Page } from '@playwright/test';

// ---------------------------------------------------------------------------
// The phone - the tests of S3 and of S-c of the review of Dennis.
//
// The plan of Herman asks for a check of the phone: the interface of the TMS
// is used on a phone in the yard.  The list of the loads is a table of six
// columns with a width of 40rem - at the width of a phone (375 pixels) it
// pushes the page sideways and the buttons of the closing are out of reach.
//
// WHAT THE TEST OF S3 ASKS
//   * the list of the loads and the detail of a load fit the width of the
//     phone - the page does not scroll sideways
//   * the buttons of the closing are there and may be seen
//
// WHAT THE TESTS OF S-c ASK
//   The buttons of the closing must be ON THE SCREEN of the phone: the whole
//   box of every button of the delivery and of the cancellation lies inside
//   the width of the screen, and nothing of the page scrolls sideways - not
//   the page itself and not the box of a table either.  A button that is
//   there but out of reach is no button for the man in the yard.
// ---------------------------------------------------------------------------

import { freshState, installMock, loadRows, rowWithNotes, signIn, LOAD_ONE } from './support/supabase-mock';

/** The width of a small phone, in pixels. */
const PHONE_WIDTH = 375;

/** The height of a small phone, in pixels. */
const PHONE_HEIGHT = 667;

/**
 * A note of ONE word of 300 characters - a word without a space never breaks
 * itself, and the cell of the notes had no "overflow-wrap".
 */
const LONG_NOTES = 'x'.repeat(300);

/**
 * The buttons of the delivery and of the cancellation that lie on the screen.
 *
 * @param page  the page of the browser
 * @param width the width of the screen of the phone
 */
async function expectButtonsOnScreen(page: Page, width: number): Promise<void> {
  const buttons = page.getByRole('button', { name: /^(deliver|cancel)$/i });

  const count = await buttons.count();

  expect(count).toBeGreaterThan(0);

  for (let index = 0; index < count; index += 1) {
    const button = buttons.nth(index);
    const name = await button.getAttribute('class');
    const box = await button.boundingBox();

    expect(box, `the button ${index} (${name ?? 'no class'}) has no box`).not.toBeNull();

    // the whole button lies inside the width of the screen
    expect(box?.x ?? -1, `the button ${index} starts left of the screen`).toBeGreaterThanOrEqual(0);
    expect(
      (box?.x ?? 0) + (box?.width ?? 0),
      `the button ${index} ends right of the screen`,
    ).toBeLessThanOrEqual(width);
  }
}

/**
 * The places of the page that scroll sideways.
 *
 * @param page the page of the browser
 * @returns the overflow of every place that scrolls sideways
 */
async function sidewaysScroll(page: Page): Promise<number[]> {
  return page.evaluate(() => {
    const over: number[] = [];

    if (document.documentElement.scrollWidth > document.documentElement.clientWidth) {
      over.push(document.documentElement.scrollWidth - document.documentElement.clientWidth);
    }

    for (const wrap of Array.from(document.querySelectorAll('.table-wrap'))) {
      if (wrap.scrollWidth > wrap.clientWidth) {
        over.push(wrap.scrollWidth - wrap.clientWidth);
      }
    }

    return over;
  });
}

test.describe('the phone', () => {
  test('S3: the list of the loads and the detail fit a phone of 375 pixels', async ({
    context,
    page,
  }) => {
    const state = freshState();

    await installMock(context, state);

    await page.setViewportSize({ width: PHONE_WIDTH, height: PHONE_HEIGHT });

    await signIn(page);
    await expect(loadRows(page).first()).toBeVisible();

    // the page does not scroll sideways
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );

    expect(overflow).toBeLessThanOrEqual(1);

    // the buttons of the closing are there
    await expect(page.getByRole('button', { name: /^deliver$/i }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /^cancel$/i }).first()).toBeVisible();

    // the detail of a load
    await rowWithNotes(page, 'E2E mocked load')
      .first()
      .getByRole('button', { name: /^open$/i })
      .click();

    await expect(page).toHaveURL(/\/loads\/[0-9a-fA-F-]{36}/);
    await expect(page.getByRole('table', { name: 'The legs of the load' })).toBeVisible();

    const overflowOfDetail = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );

    expect(overflowOfDetail).toBeLessThanOrEqual(1);

    // the buttons of the closing of the load and of the leg are there
    await expect(page.getByRole('button', { name: /^deliver$/i }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /^cancel$/i }).first()).toBeVisible();
  });

  for (const width of [375, 320]) {
    test(`S-c: the Deliver and Cancel buttons are on screen at ${width} px`, async ({
      context,
      page,
    }) => {
      const state = freshState();

      await installMock(context, state);

      await page.setViewportSize({ width, height: PHONE_HEIGHT });

      await signIn(page);
      await expect(loadRows(page).first()).toBeVisible();

      // THE LIST OF THE LOADS - the buttons lie on the screen and nothing
      // scrolls sideways
      await expectButtonsOnScreen(page, width);
      expect(await sidewaysScroll(page)).toEqual([]);

      // THE DETAIL OF A LOAD - with its leg
      await rowWithNotes(page, 'E2E mocked load')
        .first()
        .getByRole('button', { name: /^open$/i })
        .click();

      await expect(page).toHaveURL(/\/loads\/[0-9a-fA-F-]{36}/);
      await expect(page.getByRole('table', { name: 'The legs of the load' })).toBeVisible();

      await expectButtonsOnScreen(page, width);
      expect(await sidewaysScroll(page)).toEqual([]);
    });
  }

  for (const width of [375, 320]) {
    test(`S-d: a note of 300 characters without a space fits a phone of ${width} pixels`, async ({
      context,
    }) => {
      const state = freshState();

      // the note of the load is ONE word of 300 characters
      state.loads = [{ ...LOAD_ONE, notes: LONG_NOTES }];

      await installMock(context, state);

      const page = await context.newPage();

      await page.setViewportSize({ width, height: PHONE_HEIGHT });

      await signIn(page);

      const row = page.getByRole('row').filter({ hasText: 'E2E-MOCK-0001' }).first();

      await expect(row).toBeVisible();

      // THE PAGE DOES NOT SCROLL SIDEWAYS - the word of the note may not push
      // the page out of the screen
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );

      expect(overflow, 'the page scrolls sideways because of the long note').toBeLessThanOrEqual(1);

      // AND THE BUTTONS OF THE CLOSING ARE ON THE SCREEN
      await expectButtonsOnScreen(page, width);
    });
  }

  // -------------------------------------------------------------------------
  // S-f - THE NOTE OF THE DETAIL OF A LOAD
  //
  // The note of the detail of a load lies in a "dd" of the ".facts" - and the
  // ".facts dd" of the style sheet has no "overflow-wrap": a word of three
  // hundred characters without a space never breaks itself, so it pushes the
  // box of the note, the page and the buttons of the closing out of the
  // screen of the phone.
  //
  // The fix of the round 1 has given the CELL of the table of the list
  // ("overflow-wrap: anywhere") - the note of the DETAIL was forgotten.
  // -------------------------------------------------------------------------
  for (const width of [375, 320]) {
    test(`S-f: the note of the detail of a load fits a phone of ${width} pixels`, async ({
      context,
    }) => {
      const state = freshState();

      // the note of the load is ONE word of 300 characters
      state.loads = [{ ...LOAD_ONE, notes: LONG_NOTES }];

      await installMock(context, state);

      const page = await context.newPage();

      await page.setViewportSize({ width, height: PHONE_HEIGHT });

      await signIn(page);

      // THE DETAIL OF THE LOAD
      await rowWithNotes(page, 'E2E-MOCK-0001')
        .first()
        .getByRole('button', { name: /^open$/i })
        .click();

      await expect(page).toHaveURL(/\/loads\/[0-9a-fA-F-]{36}/);

      // THE NOTE LIES IN A "dd" OF THE ".facts"
      const note = page.locator('.facts dd').filter({ hasText: LONG_NOTES }).first();

      await expect(note).toBeVisible();

      // AND THE NOTE DOES NOT PUSH ITS OWN BOX OUT
      const boxOfTheNote = await note.boundingBox();

      expect(
        (boxOfTheNote?.x ?? 0) + (boxOfTheNote?.width ?? 0),
        'the note of the detail pushes its own box out of the screen',
      ).toBeLessThanOrEqual(width);

      const overflowOfTheNote = await note.evaluate(
        (element) => element.scrollWidth - element.clientWidth,
      );

      expect(
        overflowOfTheNote,
        'the note of the detail does not fit in its own box',
      ).toBeLessThanOrEqual(1);

      // AND THE PAGE DOES NOT SCROLL SIDEWAYS
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );

      expect(overflow, 'the page scrolls sideways because of the long note of the detail').toBeLessThanOrEqual(
        1,
      );

      // AND THE BUTTONS OF THE CLOSING ARE ON THE SCREEN
      await expectButtonsOnScreen(page, width);
    });
  }
});
