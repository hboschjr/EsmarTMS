import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';

import {
  CUSTOMER_ONE,
  freshState,
  holdTable,
  insertCallsOf,
  installMock,
  LEG_TWO,
  LOAD_DRAFT,
  MILESTONE_ONE,
  patchCallsOf,
  TRANSPORTER_ONE,
  VEHICLE_ONE,
  type HeldTable,
  type MockState,
} from './support/supabase-mock';
import { addLegButton, createLoadButton, FORM, signIn } from './support/ui2a';

// ---------------------------------------------------------------------------
// PR24-B - H1: AN ORDINARY SAVE BELONGS TO THE OPEN OF ITS OWN FORM.
//
// WHAT IS PROVED HERE
//   The three forms of UI-2A that the reader opens and closes again - the form
//   of a new load, the form of a new leg and the form of the edit of a
//   milestone - carry a day and are saved with an ORDINARY Save: a valid value
//   in a valid form and no day that the browser refuses.  Nothing is deferred,
//   nothing is refused by the browser and nothing is a race: the reader presses
//   Save and the write goes out.
//
//   Such a Save belongs to the OPEN that painted the form.  The app knows only
//   the flags of the screen (`creating`, `addingLeg`, `editingMilestone` -
//   src/main.ts) and those flags say that SOME open is on the screen - not
//   that the open on the screen is the open of the form that was submitted.
//   So a form that was CANCELLED and is still on the screen (the repaint of
//   the Cancel is held, or the Cancel and the reopen happen in one task) may
//   be saved by the app, and the write carries the values of the form that
//   the reader threw away.
//
// THE ATTACK
//   1. the reader opens the form and types VALID ordinary values;
//   2. the reader CANCELS the form - the repaint of the screen is HELD, so
//      the cancelled form is STILL on the screen;
//   3. the reader opens the SAME form again (Create load / Add leg / Edit
//      milestone) - the repaint is HELD as well, so the NEW form is never
//      painted and the OLD form is the only form of its kind on the screen;
//   4. the reader presses Save on the form that he sees - the form of the
//      CANCELLED open.
//
//   On the base the write of the CANCELLED form goes out.  The fix binds the
//   ordinary Save to the open of its own form (the stamp of the open in
//   src/main.ts, `data-open-generation`), so the Save of the cancelled form
//   writes NOTHING and the reader is told exactly "No change was saved.".
//
// THE CONTROLS (they are green on the base and they stay green)
//   a  an ordinary valid Save of a form that was NOT cancelled writes exactly
//      once;
//   b  a Cancel and a reopen WITHOUT a hold paint a NEW form, and a valid Save
//      of that new form writes exactly once with the VALUES OF THE NEW FORM.
//
// The Supabase of this test is a FAKE - there is no user, no password and no
// secret in this file.
// ---------------------------------------------------------------------------

test.setTimeout(90_000);

/** The words of a save that wrote nothing. */
const NO_CHANGE = 'No change was saved.';

type Write = { body: Record<string, unknown> };

/**
 * The writes of a table - the INSERTs and the PATCHes of it.
 *
 * @param state the state of the fake
 * @param table the table
 * @returns the writes of the table
 */
const writesOf = (s: MockState, t: string): Write[] =>
  [...insertCallsOf(s, t), ...patchCallsOf(s, t)] as unknown as Write[];

/**
 * Counts the READS that the page asked for, table by table.
 *
 * WHY IT IS HERE
 *   The Cancel of a form asks the screen for a repaint, and the repaint of the
 *   screen is HELD by the test.  The test has to know that the repaint is
 *   really on its way before it opens the form again - otherwise the reopen
 *   may happen before the Cancel has been painted at all, and the window of
 *   the stale form does not exist.
 *
 * @param page the page of the browser
 * @returns the counter of the reads of a table
 */
const readerOf = (page: Page): ((table: string) => number) => {
  const counts = new Map<string, number>();

  page.on('request', (req) => {
    if (req.method() !== 'GET') return;

    const url = new URL(req.url());

    // THE FAKE PROJECT - every read of the app is a read of the fake.
    if (!url.host.endsWith('supabase.co')) return;

    const parts = url.pathname.split('/').filter(Boolean);
    const table = parts[parts.length - 1] ?? '';

    counts.set(table, (counts.get(table) ?? 0) + 1);
  });

  return (table: string) => counts.get(table) ?? 0;
};

/**
 * The number of the reads of a set of tables together.
 *
 * @param reads the counter of the reads
 * @param tables the tables
 * @returns the number of the reads
 */
const readsOf = (reads: (table: string) => number, tables: HeldTable[]): number =>
  tables.reduce((sum, table) => sum + reads(table), 0);

type Case = {
  id: string;
  name: string;
  // THE TABLE OF THE WRITE OF THE FORM.
  table: string;
  // THE READS THAT THE REPAINT OF THE SCREEN WAITS FOR - the paint of the
  // Cancel cannot land while they are held.
  holds: HeldTable[];
  // THE FIELD OF THE BODY OF THE WRITE THAT CARRIES THE TAG.
  tagField: string;
  open: (c: BrowserContext, p: Page) => Promise<{ s: MockState; form: Locator }>;
  // THE BUTTON THAT OPENS THE FORM AGAIN - the real button of the screen.
  reopen: (p: Page) => Locator;
  // FILLS THE FORM WITH VALID ORDINARY VALUES - no day that the browser
  // refuses and no deferred callback.
  fill: (form: Locator, tag: string) => Promise<void>;
};

const CASES: Case[] = [
  {
    id: 'create-load',
    name: 'form of a new load',
    table: 'loads',
    holds: ['loads'],
    tagField: 'notes',
    open: async (c, p) => {
      const s = freshState();
      s.role = 'operations';
      await installMock(c, s);
      await signIn(p);
      await createLoadButton(p).click();
      const form = p.locator(FORM.loadCreate);
      return { s, form };
    },
    reopen: (p) => createLoadButton(p),
    fill: async (form, tag) => {
      await form.locator('select[name="kind"]').selectOption('LC');
      await form.locator('select[name="customer_id"]').selectOption(CUSTOMER_ONE.id);
      await form.locator('input[name="notes"]').fill(tag);
      await form.locator('input[name="load_value_zar"]').fill('50000.00');
    },
  },
  {
    id: 'add-leg',
    name: 'form of a new leg',
    table: 'legs',
    holds: ['loads', 'legs'],
    tagField: 'offloading_address',
    open: async (c, p) => {
      const s = freshState();
      s.role = 'operations';
      await installMock(c, s);
      await signIn(p);
      await p.goto(`/loads/${LOAD_DRAFT.id}`);
      await addLegButton(p).click();
      const form = p.locator(FORM.legAdd);
      return { s, form };
    },
    reopen: (p) => addLegButton(p),
    fill: async (form, tag) => {
      await form.locator('select[name="transporter_id"]').selectOption(TRANSPORTER_ONE.id);
      await form.locator('select[name="vehicle_id"]').selectOption(VEHICLE_ONE.id);
      await form.locator('input[name="delivery_date"]').fill('2030-01-01');
      await form.locator('input[name="loading_address"]').fill('PR24-B depot');
      await form.locator('input[name="offloading_address"]').fill(tag);
    },
  },
  {
    id: 'milestone-edit',
    name: 'form of the edit of a milestone',
    table: 'leg_milestones',
    holds: ['loads', 'legs'],
    tagField: 'comment',
    open: async (c, p) => {
      const s = freshState();
      s.role = 'operations';
      // THE TIMELINE OF THE LEG OF THIS LOAD - the milestone of the fake hangs
      // on the leg of the draft load, so the form of the edit could never
      // exist otherwise.
      s.milestones = [{ ...MILESTONE_ONE, leg_id: LEG_TWO.id }];
      await installMock(c, s);
      await signIn(p);
      await p.goto(`/loads/${LOAD_DRAFT.id}`);
      await p.getByRole('button', { name: /^edit$/i }).last().click();
      const form = p.locator(FORM.milestoneEdit);
      return { s, form };
    },
    reopen: (p) => p.getByRole('button', { name: /^edit$/i }).last(),
    fill: async (form, tag) => {
      await form.locator('input[name="comment"]').fill(tag);
    },
  },
];

// THE TAG OF THE CANCELLED DRAFT - it is typed in the field of the form that
// the reader typed it in, and a write that carries the tag is a write of the
// form that was cancelled.
const tagOf = (id: string, phase: string): string => `PR24-B ${id} ${phase}`;

for (const cs of CASES) {
  // -------------------------------------------------------------------------
  // THE ATTACK - the Save of a CANCELLED form that is still on the screen.
  // -------------------------------------------------------------------------
  test(`PR24-B ${cs.id} held-reopen: the Save of the CANCELLED form writes nothing`, async ({
    context,
    page,
  }) => {
    const k = await cs.open(context, page);

    await expect(k.form).toBeVisible();

    // THE VALID ORDINARY VALUES - a refusal of a day or of a value may never
    // hide the defect that is proved here.
    const oldTag = tagOf(cs.id, 'cancelled');

    await cs.fill(k.form, oldTag);

    // THE HANDLES OF THE ATTACK - the form of the open, the Save of the form,
    // the Cancel of the form and the button that opens the form again.
    const formH = (await k.form.elementHandle())!;
    const saveH = (await k.form.getByRole('button', { name: /^save$/i }).elementHandle())!;
    const cancelH = (await k.form.getByRole('button', { name: /^cancel$/i }).elementHandle())!;
    const reopenH = (await cs.reopen(page).elementHandle())!;

    expect(formH, 'the form of the open is not on the screen').not.toBeNull();
    expect(saveH, 'the Save of the form is not on the screen').not.toBeNull();
    expect(cancelH, 'the Cancel of the form is not on the screen').not.toBeNull();
    expect(reopenH, 'the button that opens the form again is not on the screen').not.toBeNull();

    const reads = readerOf(page);
    const before = writesOf(k.s, cs.table).length;

    // THE READS THAT THE REPAINT OF THE SCREEN WAITS FOR - the paint of the
    // Cancel cannot land while they are held and the cancelled form stays on
    // the screen.
    const releases: Array<() => void> = [];

    for (const table of cs.holds) releases.push(holdTable(k.s, table));

    try {
      const readsBefore = readsOf(reads, cs.holds);

      // THE CANCEL OF THE FORM - the app's own button.
      await cancelH.click();

      // THE REPAINT IS ON ITS WAY - the paint of the Cancel cannot land while
      // the reads are held.
      await expect
        .poll(() => readsOf(reads, cs.holds), { timeout: 15_000 })
        .toBeGreaterThan(readsBefore);

      const readsAfterCancel = readsOf(reads, cs.holds);

      // THE SAME FORM IS OPENED AGAIN - the repaint is held as well, so the
      // new form is never painted.
      await reopenH.click();

      // THE OPEN WENT THROUGH - the app reads again before it opens the form.
      await expect
        .poll(() => readsOf(reads, cs.holds), { timeout: 15_000 })
        .toBeGreaterThan(readsAfterCancel);

      await page.waitForTimeout(500);

      // THE OLD FORM IS STILL ON THE SCREEN - the window of the stale save
      // exists.
      expect(
        await formH.evaluate((n) => (n as HTMLElement).isConnected),
        'the cancelled form is NOT on the screen any more - the window of the stale save does not exist',
      ).toBe(true);

      // THE SAVE OF THE READER - the ordinary Save of the form that he sees.
      await saveH.click();

      // THE WINDOW OF THE OBSERVATION - the write of the cancelled form must
      // not go out at all, and the observation is a window and not a moment.
      for (let step = 0; step < 6; step += 1) {
        await page.waitForTimeout(300);

        const sent = writesOf(k.s, cs.table).slice(before);

        expect(
          sent.length,
          `the Save of the CANCELLED form wrote to the ${cs.table} table after ${(step + 1) * 300}ms`,
        ).toBe(0);

        // AND THE WRITE THAT WENT OUT WOULD CARRY THE DRAFT OF THE CANCELLED
        // FORM - the values of a form that the reader threw away never reach
        // the database.
        for (const w of sent) {
          expect(
            w.body?.[cs.tagField],
            'a write carries the values of the CANCELLED form',
          ).not.toBe(oldTag);
        }
      }

      // AND THE READER IS TOLD THAT NOTHING WAS SAVED.
      await expect(k.form.locator('[role="alert"]')).toHaveCount(1);
      await expect(k.form.locator('[role="alert"]')).toHaveText(NO_CHANGE);
    } finally {
      // EVERY HOLD IS RELEASED - the screen of the reader must not stay stuck.
      for (const release of releases) release();
    }
  });

  // -------------------------------------------------------------------------
  // THE CONTROL - an ordinary valid Save of a form that was NOT cancelled.
  // -------------------------------------------------------------------------
  test(`PR24-B ${cs.id} no-cancel: an ordinary Save writes exactly once`, async ({ context, page }) => {
    const k = await cs.open(context, page);

    await expect(k.form).toBeVisible();

    const tag = tagOf(cs.id, 'no-cancel');

    await cs.fill(k.form, tag);

    const before = writesOf(k.s, cs.table).length;

    await k.form.getByRole('button', { name: /^save$/i }).click();

    await expect
      .poll(() => writesOf(k.s, cs.table).length - before, { timeout: 15_000 })
      .toBe(1);

    const sent = writesOf(k.s, cs.table).slice(before);

    expect(sent[0].body?.[cs.tagField], 'the write does not carry the value of the form').toBe(tag);
  });

  // -------------------------------------------------------------------------
  // THE CONTROL - a Cancel and a reopen WITHOUT a hold paint a NEW form, and
  // the valid Save of that new form writes once with the values of the NEW
  // form.
  // -------------------------------------------------------------------------
  test(`PR24-B ${cs.id} reopen-unheld: the reopened form writes exactly once`, async ({
    context,
    page,
  }) => {
    const k = await cs.open(context, page);

    await expect(k.form).toBeVisible();

    const oldTag = tagOf(cs.id, 'old form');

    await cs.fill(k.form, oldTag);

    const oldFormH = (await k.form.elementHandle())!;

    // THE CANCEL OF THE FORM - nothing is held, so the paint of the Cancel
    // lands and the cancelled form is gone.
    await k.form.getByRole('button', { name: /^cancel$/i }).click();

    await expect(k.form).toHaveCount(0);

    expect(
      await oldFormH.evaluate((n) => (n as HTMLElement).isConnected),
      'the cancelled form is STILL on the screen - the repaint of the Cancel did not land',
    ).toBe(false);

    // THE SAME FORM IS OPENED AGAIN - a NEW form is painted this time.
    await cs.reopen(page).click();

    await expect(k.form).toBeVisible();

    expect(
      await oldFormH.evaluate((n) => (n as HTMLElement).isConnected),
      'the OLD form is on the screen again - the reopen did not paint a new form',
    ).toBe(false);

    const newTag = tagOf(cs.id, 'new form');

    await cs.fill(k.form, newTag);

    const before = writesOf(k.s, cs.table).length;

    await k.form.getByRole('button', { name: /^save$/i }).click();

    await expect
      .poll(() => writesOf(k.s, cs.table).length - before, { timeout: 15_000 })
      .toBe(1);

    const sent = writesOf(k.s, cs.table).slice(before);

    // THE WRITE CARRIES THE VALUES OF THE NEW FORM - never the values of the
    // form that the reader threw away.
    expect(sent[0].body?.[cs.tagField], 'the write does not carry the value of the new form').toBe(
      newTag,
    );
    expect(sent[0].body?.[cs.tagField], 'the write carries the value of the cancelled form').not.toBe(
      oldTag,
    );
  });
}
