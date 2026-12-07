import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { freshState, insertCallsOf, installMock, LOAD_DRAFT, LOAD_MONEY, moneyFixtures, patchCallsOf, type MockState } from './support/supabase-mock';
import { FORM, loadEditButton, signIn } from './support/ui2a';
import { moneyForm, moneySection } from './support/ui2b';
import { FORM as FORM3, LOAD_UI3_CLOSED, closedLegEditButton, closedLoadEditButton, withUi3Rows } from './support/ui3';
import { switchTab } from './support/redraw';

// ---------------------------------------------------------------------------
// PR23-T4a - SF-4: THE SYNTHETIC BLANK CHANGE OVER A STORED DAY.
//
// WHAT IS PROVED HERE
//   Every date of the older forms of Dennis (UI-2A, UI-2B, UI-3) is a day
//   that is ALREADY IN THE DATABASE.  The reader opens the form, the day is
//   on the screen, and the reader can lose it.
//
//   A day that is only PARTLY typed is a day the reader has NOT finished:
//   "1" is not a day and the browser itself says so (validity.badInput).
//   The paint of the SAME reader (the tab goes away and comes back and the
//   interface is painted again) builds the control of the day again.
//
//   THE ATTACK
//     1. the reader empties the day and types a single digit;
//     2. the paint of the same reader builds the control of the day again;
//     3. a STANDALONE synthetic `change` event is dispatched on the new
//        control - a change with NO input event behind it;
//     4. the reader presses Save.
//
//   ON THE BASE the step 3 makes the screen forget that the day was half
//   typed, and the Save of step 4 writes the NULL over the day that was
//   stored.  THE STORED DAY IS LOST.
//
//   WHAT MUST HAPPEN
//     The Save must not write a NULL over the stored day, and the screen
//     must refuse the day with a visible message.
//
//   THE FAMILIES (every one of them has a STORED day)
//     D1  financial-edit rate_date
//     D2  closed-leg delivery_date
//     D3  closed-load loadcon_sent_to_transporter_at
//     D5  closed-load loadcon_sent_to_customer_at
//     D7a load-edit loadcon_sent_to_transporter_at
//     D7b load-edit loadcon_sent_to_customer_at
//
//   TWO PAINTS, TWO WORDS - AND BOTH OF THEM ARE MEASURED, NOT ASSUMED
//     The paint of the same reader does NOT behave the same in every form:
//       - in the financial-edit, the closed-leg and the closed-load forms
//         the paint keeps the control of the day EMPTY (the half typed day
//         of the reader is still there, and it is no longer bad);
//       - in the load-edit form the paint builds the form AGAIN from the
//         row that comes back, so the control of the day carries the
//         STORED DAY again - the paint gives the day of the reader back.
//     The tests therefore measure the state of the new control instead of
//     believing in one behaviour for all the forms.
//
//   THE CONTROLS (they are green on the base and they stay green)
//     a  a DELIBERATE clear still saves the NULL - the fix must not block it;
//     b  a partly typed day that is cleared ON PURPOSE afterwards still
//        saves the NULL;
//     c  a VALID retype saves the day that was typed;
//     d  (closed-leg only) a REAL reader who empties the day with the
//        keyboard still saves the NULL.
//
// The Supabase of this test is a FAKE - there is no user, no password and no
// secret in this file.
// ---------------------------------------------------------------------------

test.setTimeout(60_000);

const REASON = 'The customer confirmed the value by phone';

type Write = { body: Record<string, unknown> };

const writesOf = (s: MockState, t: string): Write[] =>
  [...insertCallsOf(s, t), ...patchCallsOf(s, t)] as unknown as Write[];

// THE STATE ROW IS A ROW OF THE DATABASE - the columns are put on the row
// itself, so the screen really reads the stored day.
const withCols = <T>(rows: T[], cols: Record<string, unknown>): T[] =>
  rows.map((r) => Object.assign({}, r, cols) as T);

// THE CONTROL OF A MOMENT SHOWS THE MOMENT IN THE TIME OF THE READER.
const localInputValue = (iso: string): string => {
  const d = new Date(iso);
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

const TRANSPORTER_AT = '2026-11-30T09:00:00+00:00';
const CUSTOMER_AT = '2026-11-30T11:00:00+00:00';

type K = { s: MockState; form: Locator; table: string; field: string; valid: string };
type C = {
  id: string;
  name: string;
  table: string;
  field: string;
  valid: string;
  // WHAT THE CONTROL OF THE DAY SHOWS AFTER THE PAINT OF THE SAME READER.
  afterPaint: { value: string; bad: boolean };
  open: (c: BrowserContext, p: Page) => Promise<K>;
};

const CASES: C[] = [
  { id: 'D1', name: 'financial-edit rate_date', table: 'leg_financials', field: 'rate_date', valid: '2030-01-02',
    afterPaint: { value: '', bad: false },
    open: async (c, p) => {
      const s = freshState(); const f = moneyFixtures(); s.role = 'finance';
      f.financials = f.financials.map((x) => ({ ...x, rate_date: '2026-11-30' }));
      s.loads = [...s.loads, f.load]; s.legs = [...s.legs, ...f.legs]; s.financials = [...s.financials, ...f.financials];
      await installMock(c, s); await signIn(p); await p.goto(`/loads/${LOAD_MONEY.id}`); await expect(moneySection(p, 1)).toBeVisible();
      await moneySection(p, 1).getByRole('button', { name: /^edit$/i }).click(); const form = moneyForm(p, 1, 'edit');
      return { s, form, table: 'leg_financials', field: 'rate_date', valid: '2030-01-02' }; } },
  { id: 'D2', name: 'closed-leg delivery_date', table: 'legs', field: 'delivery_date', valid: '2030-01-02',
    afterPaint: { value: '', bad: false },
    open: async (c, p) => {
      const s = withUi3Rows(freshState()); s.role = 'management';
      // THE STORED DAY OF THE LEG.
      s.legs = withCols(s.legs, { delivery_date: '2030-01-01' });
      await installMock(c, s); await signIn(p);
      await p.goto(`/loads/${LOAD_UI3_CLOSED.id}`); await closedLegEditButton(p, 1).click(); const form = p.locator(FORM3.lockedLeg).first();
      await form.locator('[name="edit_reason"]').fill(REASON);
      return { s, form, table: 'legs', field: 'delivery_date', valid: '2030-01-02' }; } },
  { id: 'D3', name: 'closed-load loadcon_sent_to_transporter_at', table: 'loads', field: 'loadcon_sent_to_transporter_at', valid: '2030-01-02T12:00',
    afterPaint: { value: '', bad: false },
    open: async (c, p) => {
      const s = withUi3Rows(freshState()); s.role = 'management';
      // THE STORED MOMENT OF THE TRANSPORTER (the customer moment stays
      // empty, so the two moments cannot be in a wrong order).
      s.loads = withCols(s.loads, { loadcon_sent_to_transporter_at: TRANSPORTER_AT, loadcon_sent_to_customer_at: null });
      await installMock(c, s); await signIn(p);
      await p.goto(`/loads/${LOAD_UI3_CLOSED.id}`); await closedLoadEditButton(p).click(); const form = p.locator(FORM3.lockedLoad);
      await form.locator('[name="edit_reason"]').fill(REASON);
      return { s, form, table: 'loads', field: 'loadcon_sent_to_transporter_at', valid: '2030-01-02T12:00' }; } },
  { id: 'D5', name: 'closed-load loadcon_sent_to_customer_at', table: 'loads', field: 'loadcon_sent_to_customer_at', valid: '2030-01-02T12:00',
    afterPaint: { value: '', bad: false },
    open: async (c, p) => {
      const s = withUi3Rows(freshState()); s.role = 'management';
      // THE STORED MOMENT OF THE CUSTOMER (after the moment of the
      // transporter).
      s.loads = withCols(s.loads, { loadcon_sent_to_transporter_at: TRANSPORTER_AT, loadcon_sent_to_customer_at: CUSTOMER_AT });
      await installMock(c, s); await signIn(p);
      await p.goto(`/loads/${LOAD_UI3_CLOSED.id}`); await closedLoadEditButton(p).click(); const form = p.locator(FORM3.lockedLoad);
      await form.locator('[name="edit_reason"]').fill(REASON);
      return { s, form, table: 'loads', field: 'loadcon_sent_to_customer_at', valid: '2030-01-02T12:00' }; } },
  { id: 'D7a', name: 'load-edit loadcon_sent_to_transporter_at', table: 'loads', field: 'loadcon_sent_to_transporter_at', valid: '2030-01-02T12:00',
    // THE PAINT OF THE LOAD-EDIT BUILDS THE FORM AGAIN FROM THE ROW - the
    // control of the day carries the STORED DAY again.
    afterPaint: { value: localInputValue(TRANSPORTER_AT), bad: false },
    open: async (c, p) => {
      const s = freshState(); s.role = 'operations';
      // THE STORED MOMENT OF THE TRANSPORTER.
      s.loads = withCols(s.loads, { loadcon_sent_to_transporter_at: TRANSPORTER_AT, loadcon_sent_to_customer_at: null });
      await installMock(c, s); await signIn(p);
      await p.goto(`/loads/${LOAD_DRAFT.id}`); await loadEditButton(p).click(); const form = p.locator(FORM.loadEdit);
      // THE SCREEN DATA MOVES - so the paint of the reader is a REAL paint
      // and the control of the day is really built again (the form of the
      // load is built from the row that comes back).
      s.loads = s.loads.map((l) => (l.id === LOAD_DRAFT.id ? { ...l, depot: 'ZZ depot of the repaint' } : l));
      return { s, form, table: 'loads', field: 'loadcon_sent_to_transporter_at', valid: '2030-01-02T12:00' }; } },
  { id: 'D7b', name: 'load-edit loadcon_sent_to_customer_at', table: 'loads', field: 'loadcon_sent_to_customer_at', valid: '2030-01-02T12:00',
    afterPaint: { value: localInputValue(CUSTOMER_AT), bad: false },
    open: async (c, p) => {
      const s = freshState(); s.role = 'operations';
      // THE STORED MOMENT OF THE CUSTOMER (after the moment of the
      // transporter).
      s.loads = withCols(s.loads, { loadcon_sent_to_transporter_at: TRANSPORTER_AT, loadcon_sent_to_customer_at: CUSTOMER_AT });
      await installMock(c, s); await signIn(p);
      await p.goto(`/loads/${LOAD_DRAFT.id}`); await loadEditButton(p).click(); const form = p.locator(FORM.loadEdit);
      // THE SCREEN DATA MOVES - the real paint of the reader, not an
      // assumed one.
      s.loads = s.loads.map((l) => (l.id === LOAD_DRAFT.id ? { ...l, depot: 'ZZ depot of the repaint' } : l));
      return { s, form, table: 'loads', field: 'loadcon_sent_to_customer_at', valid: '2030-01-02T12:00' }; } },
];

// ---------------------------------------------------------------------------
// THE SMALL MACHINES OF THE ATTACK - used by the red tests and by the
// controls, so that both walk the very same steps.
// ---------------------------------------------------------------------------

const ctlOf = (k: K): Locator => k.form.locator(`input[name="${k.field}"]`);

const badInputOf = (ctl: Locator): Promise<boolean> =>
  ctl.evaluate((n) => (n as HTMLInputElement).validity.badInput);

const markControl = (ctl: Locator): Promise<void> =>
  ctl.evaluate((n) => {
    (n as unknown as { __m?: number }).__m = 1;
  });

const stateOf = (ctl: Locator): Promise<{ replaced: boolean; value: string; bad: boolean }> =>
  ctl.evaluate((n) => {
    const e = n as HTMLInputElement;
    return {
      replaced: (n as unknown as { __m?: number }).__m === undefined,
      value: e.value,
      bad: e.validity.badInput,
    };
  });

// THE PARTLY TYPED DAY AND THE PAINT OF THE SAME READER.
const partialDayAndRepaint = async (k: K, page: Page, cs: C): Promise<Locator> => {
  const ctl = ctlOf(k);

  // THE DAY IS EMPTIED - the reader empties it before he types.
  await ctl.fill('');

  // THE PARTLY TYPED DAY - the browser itself says that "1" is not a day.
  await ctl.focus();
  await page.keyboard.press('1');

  await expect.poll(() => badInputOf(ctl), { timeout: 5000 }).toBe(true);

  // THE MARK OF THE CONTROL - the paint of the same reader builds the
  // control of the day again, and the new control carries no mark.
  await markControl(ctl);

  await switchTab(page);

  // THE PAINT REALLY HAPPENED - the control on the screen is NOT the one
  // that was typed into: it is a fresh control and it is no longer bad.
  await expect.poll(() => stateOf(ctl), { timeout: 5000 }).toEqual({
    replaced: true,
    value: cs.afterPaint.value,
    bad: cs.afterPaint.bad,
  });

  return ctl;
};

// THE SAVE OF THE FORM AND THE ANSWER OF THE SCREEN.
const saveAndWait = async (k: K, before: number): Promise<void> => {
  await k.form.getByRole('button', { name: /^save$/i }).click();

  await expect
    .poll(
      async () => {
        if (writesOf(k.s, k.table).length > before) return true;

        const alert = k.form.getByRole('alert');
        if ((await alert.count()) === 0) return false;
        if (!(await alert.first().isVisible())) return false;

        return (await alert.first().innerText()).trim().length > 0;
      },
      { timeout: 5000 },
    )
    .toBe(true);
};

const patchBody = (s: MockState, table: string): Record<string, unknown> =>
  patchCallsOf(s, table)[0].body as Record<string, unknown>;

// ---------------------------------------------------------------------------
// THE RED TESTS - the synthetic blank change over a stored day.
//
// On the base they are RED: the NULL goes out to the database and the stored
// day is lost.  The message of the failure says so.
// ---------------------------------------------------------------------------

for (const cs of CASES) {
  test(`PR23-SF4-${cs.id} ${cs.name}: a synthetic blank change after a partly typed day does not save NULL over the stored day`, async ({ context, page }) => {
    const k = await cs.open(context, page);
    await expect(k.form).toBeVisible();

    const ctl = ctlOf(k);

    // THE STORED DAY IS ON THE SCREEN - this is the day that must survive.
    const shown = await ctl.inputValue();
    expect(shown.trim(), 'the stored day is not shown in the control of the day').not.toBe('');

    // THE ATTACK - the partly typed day and the paint of the same reader.
    const fresh = await partialDayAndRepaint(k, page, cs);

    // THE COUNTER OF THE INPUT EVENTS on the NEW control - a change event
    // that stands alone must NOT carry an input event with it.
    await fresh.evaluate((n) => {
      const e = n as HTMLInputElement & { __inputs?: number };
      e.__inputs = 0;
      e.addEventListener('input', () => {
        e.__inputs = (e.__inputs ?? 0) + 1;
      });
    });

    // THE STANDALONE SYNTHETIC CHANGE - untrusted, and with no input behind
    // it: nothing really happened to the day of the reader.
    await fresh.evaluate((n) => {
      n.dispatchEvent(new Event('change', { bubbles: true }));
    });

    expect(
      await fresh.evaluate((n) => (n as unknown as { __inputs?: number }).__inputs),
      'the standalone change event carried input events with it',
    ).toBe(0);

    const before = writesOf(k.s, k.table).length;

    // THE SAVE OF THE READER.
    await saveAndWait(k, before);

    const sent = writesOf(k.s, k.table).slice(before);

    if (cs.afterPaint.value === '') {
      // THE CONTROL OF THE DAY IS STILL THE HALF TYPED DAY OF THE READER
      // - nothing of the stored day is on the screen, so the Save has
      // NOTHING to save and must write NOTHING.
      expect(
        sent.length,
        'a NULL/blank day was sent to the database - the synthetic blank change overwrote the stored day',
      ).toBe(0);

      // AND THE READER MUST BE TOLD WHY NOTHING WAS SAVED.
      const alert = k.form.getByRole('alert');
      await expect(alert.first()).toBeVisible();
      expect((await alert.first().innerText()).trim()).not.toBe('');
    } else {
      // THE PAINT GAVE THE STORED DAY BACK TO THE READER - the Save of the
      // form may go out, but it must NEVER carry a NULL for the day.
      expect(
        sent.filter((w) => w.body?.[k.field] === null || w.body?.[k.field] === '').length,
        'a NULL/blank day was sent to the database - the synthetic blank change overwrote the stored day',
      ).toBe(0);
    }
  });
}

// ---------------------------------------------------------------------------
// THE CONTROLS - they are green on the base and they stay green.
//
// a  a deliberate clear saves the NULL;
// b  a partly typed day that is cleared on purpose afterwards saves the NULL;
// c  a valid retype saves the new day;
// d  (closed-leg only) a trusted keyboard clear saves the NULL.
// ---------------------------------------------------------------------------

for (const cs of CASES) {
  test(`PR23-SF4c-${cs.id}-a ${cs.name}: a deliberate clear still saves the NULL`, async ({ context, page }) => {
    const k = await cs.open(context, page);
    await expect(k.form).toBeVisible();

    const ctl = ctlOf(k);

    // THE DAY IS EMPTIED ON PURPOSE - no digit, no paint, no half day.
    await ctl.fill('');

    await k.form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(k.s, k.table).length, { timeout: 5000 }).toBe(1);

    expect(
      patchBody(k.s, k.table)[k.field],
      'the deliberate clear did not save the NULL',
    ).toBeNull();
  });

  test(`PR23-SF4c-${cs.id}-b ${cs.name}: a partly typed day that is cleared on purpose afterwards still saves the NULL`, async ({ context, page }) => {
    const k = await cs.open(context, page);
    await expect(k.form).toBeVisible();

    // THE PARTLY TYPED DAY AND THE PAINT - and the day of the reader is
    // half typed when the paint happens.
    const fresh = await partialDayAndRepaint(k, page, cs);

    // THE LOG OF THE INPUT EVENTS of the new control.
    await fresh.evaluate((n) => {
      const e = n as HTMLInputElement & { __inputs?: number; __trusted?: boolean };
      e.__inputs = 0;
      e.__trusted = false;
      e.addEventListener('input', (ev) => {
        e.__inputs = (e.__inputs ?? 0) + 1;
        e.__trusted = (ev as Event).isTrusted;
      });
    });

    // THE CLEAR ON PURPOSE on the new control - an untrusted input and an
    // untrusted change, and the value stays empty.
    await fresh.fill('');

    expect(
      await fresh.evaluate((n) => (n as unknown as { __inputs?: number }).__inputs),
      'the deliberate clear produced no input event at all',
    ).toBeGreaterThan(0);

    expect(
      await fresh.evaluate((n) => (n as unknown as { __trusted?: boolean }).__trusted),
      'the deliberate clear was not an untrusted input event',
    ).toBe(false);

    expect(
      await fresh.evaluate((n) => (n as HTMLInputElement).value),
      'the deliberate clear did not leave the day empty',
    ).toBe('');

    await k.form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(k.s, k.table).length, { timeout: 5000 }).toBe(1);

    expect(
      patchBody(k.s, k.table)[k.field],
      'the deliberate clear after a partly typed day did not save the NULL',
    ).toBeNull();
  });

  test(`PR23-SF4c-${cs.id}-c ${cs.name}: a valid retype saves the new day`, async ({ context, page }) => {
    const k = await cs.open(context, page);
    await expect(k.form).toBeVisible();

    // THE PARTLY TYPED DAY AND THE PAINT.
    const fresh = await partialDayAndRepaint(k, page, cs);

    // A WHOLE DAY - the day the reader really wants.
    await fresh.fill(k.valid);

    await k.form.getByRole('button', { name: /^save$/i }).click();

    await expect.poll(() => patchCallsOf(k.s, k.table).length, { timeout: 5000 }).toBe(1);

    const saved = patchBody(k.s, k.table)[k.field];

    expect(saved, 'the valid day was not saved').not.toBeNull();
    expect(String(saved), 'the valid day that was typed was not the day that was saved').toContain('2030-01-02');
  });
}

// ---------------------------------------------------------------------------
// THE CONTROL OF THE CLOSED-LEG: A REAL READER WHO EMPTIES THE DAY WITH THE
// KEYBOARD.  It proves that a real clear is still saved - the fix must not
// turn every empty day of a real reader into a refusal.
// ---------------------------------------------------------------------------

test('PR23-SF4c-D2-d closed-leg delivery_date: a real reader who empties the day with the keyboard still saves the NULL', async ({ context, page }) => {
  const cs = CASES.find((x) => x.id === 'D2');
  if (!cs) throw new Error('the closed-leg case is missing');

  const k = await cs.open(context, page);
  await expect(k.form).toBeVisible();

  const ctl = ctlOf(k);

  // THE STORED DAY IS ON THE SCREEN.
  expect((await ctl.inputValue()).trim(), 'the stored day is not shown in the control of the day').not.toBe('');

  // THE REAL CLEAR - the keyboard of the reader, on the three parts of the
  // day (the day, the month, the year).
  await ctl.focus();
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Backspace');

  const after = await ctl.evaluate((n) => {
    const e = n as HTMLInputElement;
    return { value: e.value, bad: e.validity.badInput };
  });

  expect(after.value, 'the keyboard of the reader did not empty the day').toBe('');
  expect(after.bad, 'the emptied day of the reader is a bad input').toBe(false);

  const before = writesOf(k.s, k.table).length;

  // THE SAVE OF THE READER - the screen answers with a write or with a
  // refusal, and both of them are an answer.
  await saveAndWait(k, before);

  expect(
    patchCallsOf(k.s, k.table).length,
    'the real keyboard clear of the reader was refused - the day was not saved at all',
  ).toBe(1);

  expect(
    patchBody(k.s, k.table)[k.field],
    'the real keyboard clear did not save the NULL',
  ).toBeNull();
});
