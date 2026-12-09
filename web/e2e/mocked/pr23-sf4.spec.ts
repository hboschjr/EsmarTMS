import { expect, test, type BrowserContext, type ElementHandle, type Locator, type Page } from '@playwright/test';
import { freshState, holdTable, insertCallsOf, installMock, LEG_TWO, LOAD_DRAFT, LOAD_MONEY, MILESTONE_ONE, moneyFixtures, patchCallsOf, storageUploadCallsOf, type HeldTable, type MockState } from './support/supabase-mock';
import { addLegButton, createLoadButton, FORM, loadEditButton, signIn } from './support/ui2a';
import { moneyForm, moneySection } from './support/ui2b';
import { FORM as FORM3, LOAD_UI3_CLOSED, closedLegEditButton, closedLoadEditButton, withUi3Rows } from './support/ui3';
import { DRIVER_UI5_ONE, DRIVER_UI5_THREE, driverEditForm, openTransporter, TRUCK_UI5_ONE, TRUCK_UI5_THREE, truckEditForm, TRANSPORTER_UI5_ONE, TRANSPORTER_UI5_TWO, withUi5Rows } from './support/ui5';
import { chooseTheFile, DOCUMENT_UI6_ONE, openTheSection, PDF_OF_UI6, theFormOfTheEdit, theFormOfTheReplace, theRowOfTheDocument, withUi6Rows } from './support/ui6';
import { clearStoredDateWithKeyboard, switchTab } from './support/redraw';
import { waitForTheQuiet } from './support/paint';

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

// ---------------------------------------------------------------------------
// THE QUIET OF THE SCREEN.
//
// WHY IT IS HERE
//   The D7 cases move the row of the load in the fake WHILE the page may
//   still be reading it.  A read that is ANSWERED after the move paints a
//   page that ALREADY carries the new depot, and the paint of the tab that
//   comes later builds the VERY SAME page - and the app leaves an identical
//   page with a form alone (main.ts, by design).  The control of the day is
//   then NOT replaced and the poll of the test runs out of time.
//
//   The screen is therefore SETTLED before the data of the row moves: the
//   requests of the page are counted from the very first moment of the case
//   and the row is only changed when the count stands still.
// ---------------------------------------------------------------------------

/**
 * Counts the requests of the page from this moment on - the requests that
 * were ANSWERED and the requests that FAILED.  The count is read with the
 * getter that is returned.
 *
 * @param p the page of the browser
 * @returns the getter of the number of the requests that are done
 */
const watchRequests = (p: Page): (() => number) => {
  let count = 0;

  p.on('requestfinished', () => {
    count += 1;
  });

  p.on('requestfailed', () => {
    count += 1;
  });

  return () => count;
};

/**
 * Waits until the screen of the reader is quiet - until no request of the
 * page comes for a whole window of 300 ms.
 *
 * @param p        the page of the browser
 * @param requests the getter of the number of the requests that are done
 */
const settleTheScreen = async (p: Page, requests: () => number): Promise<void> => {
  let seen = requests();

  await expect
    .poll(
      async () => {
        await p.waitForTimeout(300);

        const now = requests();
        const quiet = now === seen;

        seen = now;

        return quiet;
      },
      {
        timeout: 10_000,
        message: 'the requests of the page never settled',
      },
    )
    .toBe(true);
};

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
      // THE REQUESTS OF THE PAGE ARE COUNTED FROM THE VERY FIRST MOMENT -
      // the read of the boot of the page has to be counted too.
      const requests = watchRequests(p);
      const s = freshState(); s.role = 'operations';
      // THE STORED MOMENT OF THE TRANSPORTER.
      s.loads = withCols(s.loads, { loadcon_sent_to_transporter_at: TRANSPORTER_AT, loadcon_sent_to_customer_at: null });
      await installMock(c, s); await signIn(p);
      await p.goto(`/loads/${LOAD_DRAFT.id}`); await loadEditButton(p).click(); const form = p.locator(FORM.loadEdit);
      // THE FORM IS ON THE SCREEN ...
      await expect(form).toBeVisible();
      // ... AND THE SCREEN IS QUIET - no read of the page is on its way, so
      // no read can be answered after the move of the row below.
      await settleTheScreen(p, requests);
      // THE SCREEN DATA MOVES - so the paint of the reader is a REAL paint
      // and the control of the day is really built again (the form of the
      // load is built from the row that comes back).
      s.loads = s.loads.map((l) => (l.id === LOAD_DRAFT.id ? { ...l, depot: 'ZZ depot of the repaint' } : l));
      return { s, form, table: 'loads', field: 'loadcon_sent_to_transporter_at', valid: '2030-01-02T12:00' }; } },
  { id: 'D7b', name: 'load-edit loadcon_sent_to_customer_at', table: 'loads', field: 'loadcon_sent_to_customer_at', valid: '2030-01-02T12:00',
    afterPaint: { value: localInputValue(CUSTOMER_AT), bad: false },
    open: async (c, p) => {
      // THE REQUESTS OF THE PAGE ARE COUNTED FROM THE VERY FIRST MOMENT -
      // the read of the boot of the page has to be counted too.
      const requests = watchRequests(p);
      const s = freshState(); s.role = 'operations';
      // THE STORED MOMENT OF THE CUSTOMER (after the moment of the
      // transporter).
      s.loads = withCols(s.loads, { loadcon_sent_to_transporter_at: TRANSPORTER_AT, loadcon_sent_to_customer_at: CUSTOMER_AT });
      await installMock(c, s); await signIn(p);
      await p.goto(`/loads/${LOAD_DRAFT.id}`); await loadEditButton(p).click(); const form = p.locator(FORM.loadEdit);
      // THE FORM IS ON THE SCREEN ...
      await expect(form).toBeVisible();
      // ... AND THE SCREEN IS QUIET - no read of the page is on its way, so
      // no read can be answered after the move of the row below.
      await settleTheScreen(p, requests);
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

  // THE MOVE OF THE ROW DID NOT REACH THE SCREEN YET
  //
  //   The repaint of the D7 cases moves the row of the load in the fake, and
  //   the move has to reach the screen WITH the paint of the tab - and not
  //   before it.  A screen that already carries the new depot before the tab
  //   switch means that a read of the page was answered after the move, and
  //   the paint of the tab then builds the VERY SAME page - and the app
  //   leaves an identical page with a form alone.  The guard turns that race
  //   into a clear message instead of a timeout of the poll below.
  expect(
    await page.locator('#app').innerHTML(),
    'the data change of the repaint reached the screen before the tab switch',
  ).not.toContain('ZZ depot of the repaint');

  // THE MARK OF THE CONTROL - the paint of the same reader builds the
  // control of the day again, and the new control carries no mark.
  await markControl(ctl);

  await switchTab(page);

  // THE PAINT REALLY HAPPENED - the control on the screen is NOT the one
  // that was typed into: it is a fresh control and it is no longer bad.
  //
  // THE WAIT IS A BARRIER AND NOT A MOMENT OF TIME
  //   The paint of the tab comes when the app has read the screen again, and
  //   the read of the screen is slower on a busy machine than on an idle one.
  //   The wait is long enough for the paint that IS coming and it proves
  //   NOTHING less than the five seconds did: the expected words of the
  //   control are the very same words.
  await expect.poll(() => stateOf(ctl), { timeout: 20_000 }).toEqual({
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
    //
    //   THE KEYBOARD OF THE READER
    //     The day that is on the screen is a day of the ROW, and a day of a row
    //     may only be lost when the reader himself clears it: the clear of the
    //     reader is the clear of the KEYBOARD of the reader (the helper of
    //     support/redraw.ts).  A clear that a SCRIPT makes is not a clear.
    await clearStoredDateWithKeyboard(page, ctl);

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

    // THE CLEAR ON PURPOSE on the new control.
    //
    //   THE DAY CAME BACK OR THE DAY IS GONE
    //     The paint of the same reader either gives the day of the row BACK
    //     (the load-edit) or takes it AWAY (the other forms).  A day that is
    //     ON THE SCREEN is a day of the row and only the keyboard of the
    //     reader may clear it.  A day that is NOT there any more is not a day
    //     that anybody may clear: the control is EMPTY.
    //
    //   MF-1 - ONLY A TRUSTED CLEAR MAY CARRY THE NULL
    //     The day of the reader may only be lost when the reader HIMSELF
    //     clears it, and the clear of the reader is the clear of HIS OWN
    //     KEYBOARD (the helper of support/redraw.ts).  A clear that a SCRIPT
    //     makes is not a clear of the reader (the event of the script is
    //     UNTRUSTED) and an untrusted clear is NO EVIDENCE at all - so the
    //     half day is COMPLETED FIRST and is cleared with the keyboard
    //     AFTERWARDS: the reader completes the day and clears it with the
    //     keyboard, and only a trusted clear may carry the NULL.
    const theDayIsOnTheScreen = cs.afterPaint.value !== '';

    if (theDayIsOnTheScreen) {
      // THE REAL CLEAR - the keyboard of the reader.
      await clearStoredDateWithKeyboard(page, fresh);
    } else {
      // THE WHOLE DAY FIRST - the reader completes the day ...
      await fresh.fill(cs.valid);
      // ... AND THEN THE KEYBOARD OF THE READER CLEARS IT.
      await clearStoredDateWithKeyboard(page, fresh);
    }

    expect(
      await fresh.evaluate((n) => (n as unknown as { __inputs?: number }).__inputs),
      'the deliberate clear produced no input event at all',
    ).toBeGreaterThan(0);

    expect(
      await fresh.evaluate((n) => (n as unknown as { __trusted?: boolean }).__trusted),
      'the deliberate clear was not the event of the reader',
    ).toBe(true);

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

// ---------------------------------------------------------------------------
// PR23-T4b - THE SAME ATTACK IN THE OTHER FORMS OF THE OFFICE.
//
// WHAT IS PROVED HERE
//   The attack of T4a is not a fact of the three older forms only: the forms
//   of UI-5 (the trucks and the drivers of a transporter), the forms of UI-6
//   (the metadata and the replacement of a document) and the form of the edit
//   of a MILESTONE hold a day that is ALREADY IN THE DATABASE as well, and
//   they can lose it in the very same way.
//
//   THE FAMILIES OF THIS BLOCK
//     U1  the git_expiry of a truck of UI-5
//     U2  the git_contingent_expiry of a truck of UI-5
//     U3  the licence_expiry of a driver of UI-5
//     U4  the expiry_date of the METADATA of a document of UI-6
//     U5  the expiry_date of the REPLACEMENT of a document of UI-6
//     M1  the occurred_at of a milestone of a leg
//
//   THE SAME SEQUENCE
//     the day is emptied, ONE digit is typed (the browser itself says that
//     the day is a bad input), the tab goes away and comes back (the screen
//     is painted again), a STANDALONE synthetic change is dispatched on the
//     control that the paint brought - a change with NO input event behind
//     it - and the reader presses Save.
//
//   THE PAINT OF THE SAME READER - MEASURED, NOT ASSUMED
//     In the forms of UI-5 and of UI-6 the paint builds the control of the
//     day AGAIN and the control that comes is EMPTY: the day of the row is
//     gone from the screen and the half typed day of the reader is gone with
//     the control that went away.
//     In the form of the edit of a MILESTONE the paint does NOT build the
//     control again: the control that the reader typed in half is still the
//     control of the screen and it still says that it has the bad input.
//     The family M1 therefore does not wait for a new control - it waits for
//     the ANSWER of the Save.
//
//   WHAT MUST HAPPEN
//     The Save may NOT write a NULL over the day that the row holds, and the
//     reader must be REFUSED with the words of the family.
//
//   THE CONTROLS - they are green on the base and they stay green
//     a  a deliberate clear still saves the NULL;
//     b  a partly typed day that is cleared on purpose afterwards still saves
//        the NULL;
//     c  a valid retype saves the day that was typed.
//     The milestone has NO clear control: its day is REQUIRED, so only the
//     valid retype (c) is proved there.
//
// The Supabase of this test is a FAKE - there is no user, no password and no
// secret in this file.
// ---------------------------------------------------------------------------

// THE REFUSAL OF A DAY THAT IS NOT A DAY - the words of UI-5 and of UI-6 are
// the very same words.
const DAY_REFUSAL = 'Enter the date in full, or clear the field.';

// THE WORDS OF THE ANSWER THAT IS NOT A REFUSAL OF A DAY.
const NO_CHANGE = 'No change was saved.';

// A family of this block - the shape is the shape of the families of T4a, so
// that the very same machines of the attack walk every one of them.
type Family = C & {
  // THE DAY THAT THE ROW HOLDS - the day that must survive.
  stored: string;
  // THE REPLACEMENT UPLOADS AN OBJECT - the other families do not.
  uploads: boolean;
};

const FAMILIES: Family[] = [
  { id: 'U1', name: 'UI-5 truck git_expiry', table: 'transporter_vehicles', field: 'git_expiry',
    valid: '2030-01-02', stored: '2026-12-10', uploads: false,
    afterPaint: { value: '', bad: false },
    open: async (c, p) => {
      const s = withUi5Rows(freshState()); s.role = 'administration';
      await installMock(c, s); await signIn(p);
      await openTransporter(p, TRANSPORTER_UI5_ONE);
      // THE ROW OF THE TRUCK - the name of a truck is NOT the name of a row.
      await p.getByRole('row').filter({ hasText: 'E2E UI5 TRUCK 01' })
        .getByRole('button', { name: /^edit$/i }).click();
      const form = p.locator(truckEditForm(TRUCK_UI5_ONE.id));
      return { s, form, table: 'transporter_vehicles', field: 'git_expiry', valid: '2030-01-02' }; } },
  { id: 'U2', name: 'UI-5 truck git_contingent_expiry', table: 'transporter_vehicles', field: 'git_contingent_expiry',
    valid: '2030-01-02', stored: '2027-01-09', uploads: false,
    afterPaint: { value: '', bad: false },
    open: async (c, p) => {
      const s = withUi5Rows(freshState()); s.role = 'administration';
      await installMock(c, s); await signIn(p);
      await openTransporter(p, TRANSPORTER_UI5_ONE);
      await p.getByRole('row').filter({ hasText: 'E2E UI5 TRUCK 01' })
        .getByRole('button', { name: /^edit$/i }).click();
      const form = p.locator(truckEditForm(TRUCK_UI5_ONE.id));
      return { s, form, table: 'transporter_vehicles', field: 'git_contingent_expiry', valid: '2030-01-02' }; } },
  { id: 'U3', name: 'UI-5 driver licence_expiry', table: 'transporter_drivers', field: 'licence_expiry',
    valid: '2030-01-02', stored: '2027-06-01', uploads: false,
    afterPaint: { value: '', bad: false },
    open: async (c, p) => {
      const s = withUi5Rows(freshState()); s.role = 'administration';
      await installMock(c, s); await signIn(p);
      await openTransporter(p, TRANSPORTER_UI5_ONE);
      // THE ROW OF THE DRIVER - two drivers of the tests carry the same name
      // and the licence number names the row.
      await p.getByRole('row').filter({ hasText: 'E2E-LIC-UI5-001' })
        .getByRole('button', { name: /^edit$/i }).click();
      const form = p.locator(driverEditForm(DRIVER_UI5_ONE.id));
      return { s, form, table: 'transporter_drivers', field: 'licence_expiry', valid: '2030-01-02' }; } },
  { id: 'U4', name: 'UI-6 metadata edit expiry_date', table: 'compliance_documents', field: 'expiry_date',
    valid: '2030-01-02', stored: '2027-01-01', uploads: false,
    afterPaint: { value: '', bad: false },
    open: async (c, p) => {
      const s = withUi6Rows(freshState()); s.role = 'administration';
      await installMock(c, s); await signIn(p); await openTheSection(p);
      const onScreen = theRowOfTheDocument(p, PDF_OF_UI6.name);
      await onScreen.getByRole('button', { name: /^edit metadata$/i }).click();
      const form = theFormOfTheEdit(p, DOCUMENT_UI6_ONE.id);
      return { s, form, table: 'compliance_documents', field: 'expiry_date', valid: '2030-01-02' }; } },
  { id: 'U5', name: 'UI-6 replacement expiry_date', table: 'compliance_documents', field: 'expiry_date',
    valid: '2030-01-02', stored: '2027-01-01', uploads: true,
    afterPaint: { value: '', bad: false },
    open: async (c, p) => {
      const s = withUi6Rows(freshState()); s.role = 'administration';
      await installMock(c, s); await signIn(p); await openTheSection(p);
      const onScreen = theRowOfTheDocument(p, PDF_OF_UI6.name);
      await onScreen.getByRole('button', { name: /^replace document$/i }).click();
      const form = theFormOfTheReplace(p, DOCUMENT_UI6_ONE.id);
      // THE FORM OF THE REPLACEMENT IS A NEW ROW AND A NEW OBJECT - the type
      // of the document and the file are there.
      await form.locator('[name="document_type"]').fill('E2E UI6 Replacement');
      await chooseTheFile(form, PDF_OF_UI6);
      return { s, form, table: 'compliance_documents', field: 'expiry_date', valid: '2030-01-02' }; } },
];

// THE SAVE OF A FAMILY AND THE ANSWER OF THE SCREEN - a write or a refusal,
// and both of them are an answer.
const saveAndWaitOfTheFamily = async (page: Page, k: K, before: number): Promise<void> => {
  await k.form.getByRole('button', { name: /^save$/i }).click();

  await expect
    .poll(
      async () => {
        if (writesOf(k.s, k.table).length > before) return true;

        const alert = page.getByRole('alert');
        if ((await alert.count()) === 0) return false;
        if (!(await alert.first().isVisible())) return false;

        return (await alert.first().innerText()).trim().length > 0;
      },
      { timeout: 5000 },
    )
    .toBe(true);
};

// THE ANSWER OF THE SCREEN - the alert of the form when the form has one,
// and the alert of the page when the answer is painted outside of the form.
const theAnswerOfTheScreen = async (page: Page, form: Locator): Promise<Locator> => {
  const inForm = form.getByRole('alert');
  if ((await inForm.count()) > 0) return inForm.first();
  return page.getByRole('alert').first();
};

// THE DAY THAT WENT OUT - the value of the day in the body of a write.
const theDayOfTheWrite = (w: Write, field: string): unknown => w.body?.[field];

// ---------------------------------------------------------------------------
// THE RED TESTS OF THE FAMILIES OF UI-5 AND OF UI-6.
//
// On the base they are RED: the NULL goes out to the database and the day
// that the row holds is lost.  The message of the failure says so.
// ---------------------------------------------------------------------------

for (const fam of FAMILIES) {
  test(`PR23-SF4-${fam.id} ${fam.name}: a synthetic blank change after a partly typed day does not save NULL over the stored day`, async ({ context, page }) => {
    const k = await fam.open(context, page);
    await expect(k.form).toBeVisible();

    const ctl = ctlOf(k);

    // THE STORED DAY IS ON THE SCREEN - this is the day that must survive.
    expect(
      (await ctl.inputValue()).trim(),
      'the stored day is not shown in the control of the day',
    ).toBe(fam.stored);

    // THE ATTACK - the partly typed day and the paint of the same reader.
    const fresh = await partialDayAndRepaint(k, page, fam);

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

    const before = writesOf(k.s, fam.table).length;

    // THE SAVE OF THE READER.
    await saveAndWaitOfTheFamily(page, k, before);

    const sent = writesOf(k.s, fam.table).slice(before);

    // NOT ONE WRITE MAY CARRY A NULL OR A BLANK FOR THE DAY.
    expect(
      sent.filter((w) => {
        const v = theDayOfTheWrite(w, fam.field);
        return v === null || v === '';
      }).length,
      'a NULL/blank day was sent to the database - the synthetic blank change overwrote the stored day',
    ).toBe(0);

    // AND THE OBJECT OF THE REPLACEMENT MAY NOT GO OUT.
    if (fam.uploads) {
      expect(
        storageUploadCallsOf(k.s).length,
        'the replacement uploaded its object although the day was refused',
      ).toBe(0);
    }

    // AND THE READER MUST BE TOLD WHY NOTHING WAS SAVED.
    const alert = await theAnswerOfTheScreen(page, k.form);
    await expect(alert, 'the reader was NOT told why nothing was saved').toBeVisible();
    expect((await alert.innerText()).trim()).toBe(DAY_REFUSAL);
  });
}

// ---------------------------------------------------------------------------
// THE CONTROLS OF THE FAMILIES OF UI-5 AND OF UI-6.
//
// a  a deliberate clear still saves the NULL;
// b  a partly typed day that is cleared on purpose afterwards still saves the
//    NULL;
// c  a valid retype saves the day that was typed.
// ---------------------------------------------------------------------------

for (const fam of FAMILIES) {
  test(`PR23-SF4c-${fam.id}-a ${fam.name}: a deliberate clear still saves the NULL`, async ({ context, page }) => {
    const k = await fam.open(context, page);
    await expect(k.form).toBeVisible();

    const ctl = ctlOf(k);

    // THE DAY IS EMPTIED ON PURPOSE - no digit, no paint, no half day.
    //
    //   THE KEYBOARD OF THE READER
    //     The day that is on the screen is a day of the ROW, and a day of a row
    //     may only be lost when the reader himself clears it: the clear of the
    //     reader is the clear of the KEYBOARD of the reader (the helper of
    //     support/redraw.ts).  A clear that a SCRIPT makes is not a clear.
    await clearStoredDateWithKeyboard(page, ctl);

    const before = writesOf(k.s, fam.table).length;

    await saveAndWaitOfTheFamily(page, k, before);

    const sent = writesOf(k.s, fam.table).slice(before);

    expect(sent.length, 'the deliberate clear was not saved at all').toBe(1);
    expect(
      theDayOfTheWrite(sent[0], fam.field),
      'the deliberate clear did not save the NULL',
    ).toBeNull();
  });

  test(`PR23-SF4c-${fam.id}-b ${fam.name}: a partly typed day that is cleared on purpose afterwards still saves the NULL`, async ({ context, page }) => {
    const k = await fam.open(context, page);
    await expect(k.form).toBeVisible();

    // THE PARTLY TYPED DAY AND THE PAINT - and the day of the reader is
    // half typed when the paint happens.
    const fresh = await partialDayAndRepaint(k, page, fam);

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

    // THE CLEAR ON PURPOSE on the new control.
    //
    //   THE DAY CAME BACK OR THE DAY IS GONE
    //     The paint of the same reader either gives the day of the row BACK or
    //     takes it AWAY.  A day that is ON THE SCREEN is a day of the row and
    //     only the keyboard of the reader may clear it.  A day that is NOT
    //     there any more is not a day that anybody may clear: the control is
    //     EMPTY.
    //
    //   MF-1 - ONLY A TRUSTED CLEAR MAY CARRY THE NULL
    //     The day of the reader may only be lost when the reader HIMSELF
    //     clears it, and the clear of the reader is the clear of HIS OWN
    //     KEYBOARD (the helper of support/redraw.ts).  A clear that a SCRIPT
    //     makes is not a clear of the reader (the event of the script is
    //     UNTRUSTED) and an untrusted clear is NO EVIDENCE at all - so the
    //     half day is COMPLETED FIRST and is cleared with the keyboard
    //     AFTERWARDS: the reader completes the day and clears it with the
    //     keyboard, and only a trusted clear may carry the NULL.
    const theDayIsOnTheScreen = fam.afterPaint.value !== '';

    if (theDayIsOnTheScreen) {
      // THE REAL CLEAR - the keyboard of the reader.
      await clearStoredDateWithKeyboard(page, fresh);
    } else {
      // THE WHOLE DAY FIRST - the reader completes the day ...
      await fresh.fill(fam.valid);
      // ... AND THEN THE KEYBOARD OF THE READER CLEARS IT.
      await clearStoredDateWithKeyboard(page, fresh);
    }

    expect(
      await fresh.evaluate((n) => (n as unknown as { __inputs?: number }).__inputs),
      'the deliberate clear produced no input event at all',
    ).toBeGreaterThan(0);

    expect(
      await fresh.evaluate((n) => (n as unknown as { __trusted?: boolean }).__trusted),
      'the deliberate clear was not the event of the reader',
    ).toBe(true);

    expect(
      await fresh.evaluate((n) => (n as HTMLInputElement).value),
      'the deliberate clear did not leave the day empty',
    ).toBe('');

    const before = writesOf(k.s, fam.table).length;

    await saveAndWaitOfTheFamily(page, k, before);

    const sent = writesOf(k.s, fam.table).slice(before);

    expect(sent.length, 'the deliberate clear after a partly typed day was not saved at all').toBe(1);
    expect(
      theDayOfTheWrite(sent[0], fam.field),
      'the deliberate clear after a partly typed day did not save the NULL',
    ).toBeNull();
  });

  test(`PR23-SF4c-${fam.id}-c ${fam.name}: a valid retype saves the new day`, async ({ context, page }) => {
    const k = await fam.open(context, page);
    await expect(k.form).toBeVisible();

    // THE PARTLY TYPED DAY AND THE PAINT.
    const fresh = await partialDayAndRepaint(k, page, fam);

    // A WHOLE DAY - the day the reader really wants.
    await fresh.fill(fam.valid);

    const before = writesOf(k.s, fam.table).length;

    await saveAndWaitOfTheFamily(page, k, before);

    const sent = writesOf(k.s, fam.table).slice(before);

    expect(sent.length, 'the valid day was not saved at all').toBe(1);

    const saved = theDayOfTheWrite(sent[0], fam.field);

    expect(saved, 'the valid day was not saved').not.toBeNull();
    expect(String(saved), 'the valid day that was typed was not the day that was saved').toContain('2030-01-02');
  });
}

// ---------------------------------------------------------------------------
// M1 - THE MOMENT OF A MILESTONE.
//
// THE PAINT OF THE SAME READER DOES NOT BUILD THE CONTROL OF THE MOMENT AGAIN
//   The timeline of a leg is not built again by the paint of the tab: the
//   control that the reader typed in half is STILL the control of the screen
//   and it still says that it has the bad input.  The family M1 therefore
//   does not wait for a new control - it waits for the ANSWER of the Save.
//
// WHAT IS WRONG ON THE BASE
//   Nothing is written - the moment that is not a moment is not a NULL - but
//   the reader is told NOTHING at all: the screen is silent.  The reader who
//   typed half of a moment must be told WHY nothing was saved, and the
//   answer may not be the answer of a load that did not change.
// ---------------------------------------------------------------------------

const theHalfTypedMomentOfTheMilestone = async (k: K, page: Page): Promise<Locator> => {
  const ctl = ctlOf(k);

  // THE DAY IS EMPTIED - the reader empties it before he types.
  await ctl.fill('');

  // THE PARTLY TYPED MOMENT - the browser itself says that it is a bad input.
  await ctl.focus();
  await page.keyboard.press('1');

  await expect.poll(() => badInputOf(ctl), { timeout: 5000 }).toBe(true);

  // THE TAB GOES AWAY AND COMES BACK - the screen is painted again.
  await switchTab(page);

  // THE CONTROL IS STILL THE CONTROL OF THE READER - it still says that it
  // has the bad input.
  await expect.poll(() => badInputOf(ctl), { timeout: 5000 }).toBe(true);

  return ctl;
};

const openTheMilestoneEdit = async (c: BrowserContext, p: Page): Promise<K> => {
  const s = freshState(); s.role = 'operations';
  // THE TIMELINE OF THE LEG OF THIS LOAD - the milestone of the fake hangs
  // on the leg of the ACTIVE load, so the leg of the draft load had no
  // milestone at all and the form of the edit could never exist.
  s.milestones = [{ ...MILESTONE_ONE, leg_id: LEG_TWO.id }];
  await installMock(c, s); await signIn(p);
  await p.goto(`/loads/${LOAD_DRAFT.id}`);
  await p.getByRole('button', { name: /^edit$/i }).last().click();
  const form = p.locator(FORM.milestoneEdit);
  return { s, form, table: 'leg_milestones', field: 'occurred_at', valid: '2030-01-02T10:30' };
};

test('PR23-SF4-M1 milestone edit occurred_at: a synthetic blank change after a partly typed moment does not save NULL over the stored moment', async ({ context, page }) => {
  const k = await openTheMilestoneEdit(context, page);
  await expect(k.form).toBeVisible();

  const ctl = ctlOf(k);

  // THE STORED MOMENT IS ON THE SCREEN - this is the moment that must
  // survive.
  expect(
    (await ctl.inputValue()).trim(),
    'the stored moment is not shown in the control of the moment',
  ).not.toBe('');

  // THE ATTACK - the partly typed moment and the paint of the same reader.
  const fresh = await theHalfTypedMomentOfTheMilestone(k, page);

  // THE COUNTER OF THE INPUT EVENTS - a change event that stands alone must
  // NOT carry an input event with it.
  await fresh.evaluate((n) => {
    const e = n as HTMLInputElement & { __inputs?: number };
    e.__inputs = 0;
    e.addEventListener('input', () => {
      e.__inputs = (e.__inputs ?? 0) + 1;
    });
  });

  // THE STANDALONE SYNTHETIC CHANGE.
  await fresh.evaluate((n) => {
    n.dispatchEvent(new Event('change', { bubbles: true }));
  });

  expect(
    await fresh.evaluate((n) => (n as unknown as { __inputs?: number }).__inputs),
    'the standalone change event carried input events with it',
  ).toBe(0);

  const before = writesOf(k.s, k.table).length;

  // THE SAVE OF THE READER - and the wait is the wait for the QUIET: the
  // answer of the screen may be NOTHING, and a silence may not be turned
  // into an error of the harness.
  await waitForTheQuiet(page, () => k.s.requests.length, async () => {
    await k.form.getByRole('button', { name: /^save$/i }).click();
  });

  // NOTHING WAS WRITTEN - and NOT a NULL over the moment of the row.
  expect(
    writesOf(k.s, k.table).length,
    'a write went out for a moment that was typed in half',
  ).toBe(before);

  expect(
    writesOf(k.s, k.table).slice(before).filter((w) => {
      const v = theDayOfTheWrite(w, k.field);
      return v === null || v === '';
    }).length,
    'a NULL/blank moment was sent to the database - the synthetic blank change overwrote the stored moment',
  ).toBe(0);

  // THE ROW OF THE FAKE STILL HOLDS THE MOMENT THAT IT HELD.
  expect(k.s.milestones[0]?.occurred_at).toBe('2030-01-01T08:00:00.000Z');

  // AND THE READER MUST BE TOLD WHY NOTHING WAS SAVED - and the answer may
  // NOT be the answer of a row that did not change.
  const alert = await theAnswerOfTheScreen(page, k.form);
  await expect(alert, 'the reader was NOT told why nothing was saved').toBeVisible();

  const answer = (await alert.innerText()).trim();

  expect(answer, 'the reader was told nothing at all').not.toBe('');
  expect(
    answer,
    'the reader was told that nothing changed - a moment that was typed in half is a REFUSAL of a day',
  ).not.toBe(NO_CHANGE);
});

// THE ONLY CONTROL OF THE MILESTONE - ITS DAY IS REQUIRED, SO THERE IS NO
// CLEAR TO PROVE: a valid retype saves the moment that was typed.
test('PR23-SF4c-M1-c milestone edit occurred_at: a valid retype saves the new moment', async ({ context, page }) => {
  const k = await openTheMilestoneEdit(context, page);
  await expect(k.form).toBeVisible();

  // THE PARTLY TYPED MOMENT AND THE PAINT.
  const fresh = await theHalfTypedMomentOfTheMilestone(k, page);

  // A WHOLE MOMENT - the moment the reader really wants.
  await fresh.fill(k.valid);

  const before = writesOf(k.s, k.table).length;

  await saveAndWaitOfTheFamily(page, k, before);

  const sent = writesOf(k.s, k.table).slice(before);

  expect(sent.length, 'the valid moment was not saved at all').toBe(1);

  const saved = theDayOfTheWrite(sent[0], k.field);

  expect(saved, 'the valid moment was not saved').not.toBeNull();
  expect(String(saved), 'the valid moment that was typed was not the moment that was saved').toContain('2030-01-02');
});

// ---------------------------------------------------------------------------
// PR23-T6 - THE MOMENT OF THE MILESTONE THAT IS TYPED IN HALF AND THE SAVE
// THAT COMES AT ONCE.
//
// THE ATTACK
//   The moment is typed in half into an EMPTY control and the Save comes at
//   ONCE: there is NO repaint between the typing and the Save, and there is
//   NO event behind the digit that was typed - Chromium fires NO input event
//   when one segment of a moment is typed into an EMPTY control.  The value
//   of the control stays '' and the flag of the browser is the only evidence
//   of the moment that was typed in half.
//
//   The Save must read the LIVE control itself - and it must refuse: nothing
//   may go out to the database and the reader must be told why.
//
// WHY THE TEST IS GREEN AND THE MUTANT IS RED
//   The capture of the bad input at the Save is the thing that reads the live
//   control.  When the capture of the form of the milestone is taken away,
//   the Save writes the moment as it is - and the moment that was typed in
//   half goes out to the database.
//
// The Supabase of this test is a FAKE - there is no user, no password and no
// secret in this file.
// ---------------------------------------------------------------------------

test('PR23-SM1 milestone edit occurred_at: a day typed in half into an EMPTY control and a Save at once (no repaint, no event) is refused and writes nothing', async ({ context, page }) => {
  const k = await openTheMilestoneEdit(context, page);
  await expect(k.form).toBeVisible();

  const ctl = ctlOf(k);

  // THE CONTROL IS EMPTY - the reader empties it on purpose.
  const stored = await ctl.inputValue();
  if (stored !== '') await ctl.fill('');

  // THE COUNTER OF THE INPUT EVENTS - it is put up BEFORE the digit is typed,
  // so that the test may prove that NO event came with it.  It sits on the
  // DOCUMENT: a paint of the screen builds the control of the moment again,
  // and a counter on the control would go with it.
  await page.evaluate(() => {
    const w = window as unknown as { __pr23Inputs?: number };

    w.__pr23Inputs = 0;
    document.addEventListener(
      'input',
      () => {
        w.__pr23Inputs = (w.__pr23Inputs ?? 0) + 1;
      },
      true,
    );
  });

  // THE MOMENT IS TYPED IN HALF - the browser itself says that "1" is not a
  // moment.
  await ctl.focus();
  await page.keyboard.press('1');

  await expect.poll(() => badInputOf(ctl), { timeout: 5000 }).toBe(true);

  // AND NO EVENT CAME WITH IT.
  expect(
    await page.evaluate(
      () => (window as unknown as { __pr23Inputs?: number }).__pr23Inputs ?? 0,
    ),
    'the first digit of a moment fired an input event with it',
  ).toBe(0);

  // THE TAB DOES NOT GO AWAY - there is NO repaint here, and the control that
  // the reader typed in is STILL the control of the screen.
  const before = writesOf(k.s, k.table).length;

  // THE SAVE OF THE READER - a REAL click of the REAL button of the form.
  //
  //   THE BROWSER WOULD BLOCK THIS SAVE
  //     The control of the moment is a bad input and the browser refuses to
  //     send the submit of a form that holds a bad input: the app would
  //     never hear of the Save and the test would prove nothing at all.  The
  //     test lets the Save go the way the app itself lets it go: the form is
  //     not validated for THIS save.
  //
  //   THE APP IS THE ONE THAT REFUSES
  //     The flag of the moment comes from the app alone now: the digit that
  //     was typed fired no event and the browser validated nothing.  The only
  //     thing that may still refuse the Save is the reading of the LIVE
  //     control at the Save - and that is the thing the test is about.
  await k.form.evaluate((form) => {
    const theForm = form as HTMLFormElement;

    theForm.noValidate = true;

    const save = theForm.querySelector<HTMLButtonElement>('button[type="submit"]');

    if (save === null) throw new Error('the form carries no Save button');

    save.click();
  });

  // THE ANSWER OF THE SCREEN COMES - either the write went out (the defect)
  // or the screen refuses the moment that was typed in half (the fix).
  await expect
    .poll(
      async () => {
        if (writesOf(k.s, k.table).length > before) return true;

        const alert = await theAnswerOfTheScreen(page, k.form);
        if ((await alert.count()) === 0) return false;
        if (!(await alert.first().isVisible())) return false;

        return (await alert.first().innerText()).trim().length > 0;
      },
      { timeout: 5000 },
    )
    .toBe(true);

  // NOTHING MAY GO OUT - a moment that is typed in half is never a NULL.
  expect(
    writesOf(k.s, k.table).slice(before).length,
    'a moment that was typed in half was sent to the database',
  ).toBe(0);

  // AND THE READER MUST BE TOLD WHY NOTHING WAS SAVED.
  const alert = await theAnswerOfTheScreen(page, k.form);

  await expect(alert, 'the reader was NOT told why nothing was saved').toBeVisible();

  const answer = (await alert.innerText()).trim();

  expect(answer, 'the reader was told nothing at all').not.toBe('');

  // A MOMENT THAT WAS TYPED IN HALF IS A REFUSAL OF A DAY - and not the
  // answer of a row that did not change.  The day of the milestone is
  // required, so the screen would stay quiet about it anyway: the reader
  // must be told WHY nothing was saved.
  expect(
    answer,
    'the reader was told that nothing changed - a moment that was typed in half is a REFUSAL of a day',
  ).not.toBe(NO_CHANGE);
});

// ---------------------------------------------------------------------------
// PR23-R2X - THE ATTACK MATRIX OF MF-1: A SCRIPT BLANK NEVER WRITES A NULL
// OVER A STORED DAY.
//
// WHAT IS PROVED HERE
//   The date of a row that is ALREADY IN THE DATABASE may only be lost when
//   a REAL reader really clears it with his own hands.  A SCRIPT may not
//   clear it: a blank that arrives over a synthetic event is not a clear, it
//   is a FORGERY of a clear, and the app may never answer a forgery with a
//   NULL over the day that the row holds.
//
// THE FIVE SEQUENCES (the words of Dennis)
//   X7   the value is blanked by the script and a STANDALONE change is
//        dispatched - a change with no input event behind it;
//   X9   the value is blanked by the script and NOTHING is dispatched;
//   X10  the value is blanked by the script and an input and a change are
//        dispatched;
//   X11  a half typed day and the paint of the same reader and then the
//        blank of the script with an input and a change;
//   X12  a half typed day and then the blank of the script with an input and
//        a change - and NO paint between them.
//
// EVERY SEQUENCE IS A SCRIPT
//   The value is blanked by the script itself (the value property of the
//   control) and the events are dispatched by the script itself.  The reader
//   NEVER presses a key for the blank - the keyboard is only used for the
//   half typed day of X11 and of X12, and for the trusted clear of the
//   controls below.
//
// WHAT MUST HAPPEN
//   The Save may NOT write a NULL and may not write a blank for the day, and
//   the reader must be told why nothing was saved.
//
// The Supabase of this test is a FAKE - there is no user, no password and no
// secret in this file.
// ---------------------------------------------------------------------------

// THE BLANK OF THE SCRIPT - the value property is set and NO event comes
// out of it: a script cannot pretend to be a reader.
const blankTheValueByScript = async (ctl: Locator): Promise<void> => {
  await ctl.evaluate((n) => {
    (n as HTMLInputElement).value = '';
  });
};

// THE EVENT OF THE SCRIPT - an event that the browser did not make.
const dispatchTheEventOfTheScript = async (
  ctl: Locator,
  type: 'input' | 'change',
): Promise<void> => {
  await ctl.evaluate((n, t) => {
    n.dispatchEvent(new Event(t, { bubbles: true }));
  }, type);
};

type Attack = {
  id: string;
  name: string;
  // THE ATTACK ITSELF - it gives back the control that the attack was made
  // on, because the paint of the same reader may have built the control
  // again.
  run: (k: K, page: Page, cs: C) => Promise<Locator>;
};

const ATTACKS: Attack[] = [
  {
    id: 'X7',
    name: 'a script blank and a standalone change',
    run: async (k) => {
      const ctl = ctlOf(k);

      await blankTheValueByScript(ctl);
      await dispatchTheEventOfTheScript(ctl, 'change');

      return ctl;
    },
  },
  {
    id: 'X9',
    name: 'a script blank and no event at all',
    run: async (k) => {
      const ctl = ctlOf(k);

      await blankTheValueByScript(ctl);

      return ctl;
    },
  },
  {
    id: 'X10',
    name: 'a script blank with an input and a change',
    run: async (k) => {
      const ctl = ctlOf(k);

      await blankTheValueByScript(ctl);
      await dispatchTheEventOfTheScript(ctl, 'input');
      await dispatchTheEventOfTheScript(ctl, 'change');

      return ctl;
    },
  },
  {
    id: 'X11',
    name: 'a half typed day, the paint of the same reader and a script blank with an input and a change',
    run: async (k, page, cs) => {
      const fresh = await partialDayAndRepaint(k, page, cs);

      await blankTheValueByScript(fresh);
      await dispatchTheEventOfTheScript(fresh, 'input');
      await dispatchTheEventOfTheScript(fresh, 'change');

      return fresh;
    },
  },
  {
    id: 'X12',
    name: 'a half typed day and a script blank with an input and a change, with no paint',
    run: async (k, page) => {
      const ctl = ctlOf(k);

      // THE DAY IS EMPTIED AND THE DAY IS TYPED IN HALF - the browser itself
      // says that "1" is not a day.
      await ctl.fill('');
      await ctl.focus();
      await page.keyboard.press('1');

      await expect.poll(() => badInputOf(ctl), { timeout: 5000 }).toBe(true);

      await blankTheValueByScript(ctl);
      await dispatchTheEventOfTheScript(ctl, 'input');
      await dispatchTheEventOfTheScript(ctl, 'change');

      return ctl;
    },
  },
];

// THE ATTACK, THE SAVE AND THE ANSWER OF THE SCREEN - the same words for
// every family and for every sequence.
const theAttackAndTheSave = async (
  page: Page,
  k: K,
  field: string,
  uploads: boolean,
  save: () => Promise<void>,
): Promise<void> => {
  const before = writesOf(k.s, k.table).length;
  const uploadsBefore = storageUploadCallsOf(k.s).length;

  // THE SAVE OF THE READER - the screen answers with a write or with a
  // refusal, and both of them are an answer.
  await save();

  const sent = writesOf(k.s, k.table).slice(before);

  // A REFUSAL WRITES NOTHING - the day that the app refuses may not reach the
  // database at all, not even as a blank and not even as another field of the
  // row.
  expect(sent.length, 'the refused day wrote to the database - a refusal writes nothing').toBe(0);

  // NOT ONE WRITE MAY CARRY A NULL OR A BLANK FOR THE DAY.
  expect(
    sent.filter((w) => {
      const v = theDayOfTheWrite(w, field);
      return v === null || v === '';
    }).length,
    'a NULL/blank day was sent to the database - the script blank overwrote the stored day',
  ).toBe(0);

  // AND THE OBJECT OF THE REPLACEMENT MAY NOT GO OUT.
  if (uploads) {
    expect(
      storageUploadCallsOf(k.s).length - uploadsBefore,
      'the replacement uploaded its object although the day was refused',
    ).toBe(0);
  }

  // AND THE READER MUST BE TOLD WHY NOTHING WAS SAVED - the WORDS of the
  // refusal are the words of the family, so the text itself is not pinned
  // here: a refusal with words is a refusal.
  const alert = await theAnswerOfTheScreen(page, k.form);
  await expect(alert, 'the reader was NOT told why nothing was saved').toBeVisible();
  expect((await alert.innerText()).trim(), 'the reader was told nothing at all').not.toBe('');
};

// THE MATRIX OVER THE SIX FAMILIES OF THE OLDER FORMS.
for (const cs of CASES) {
  for (const at of ATTACKS) {
    test(`PR23-R2X ${at.id} ${cs.id} ${cs.name}: a script blank never writes NULL over the stored day`, async ({ context, page }) => {
      const k = await cs.open(context, page);
      await expect(k.form).toBeVisible();

      const ctl = ctlOf(k);

      // THE STORED DAY IS ON THE SCREEN - this is the day that must survive.
      expect(
        (await ctl.inputValue()).trim(),
        'the stored day is not shown in the control of the day',
      ).not.toBe('');

      // THE ATTACK OF THE SCRIPT.
      const attacked = await at.run(k, page, cs);

      expect(
        await attacked.inputValue(),
        'the script did not blank the day of the reader',
      ).toBe('');

      const before = writesOf(k.s, k.table).length;

      await theAttackAndTheSave(page, k, k.field, false, async () => {
        await saveAndWait(k, before);
      });
    });
  }
}

// THE MATRIX OVER THE FIVE FAMILIES OF UI-5 AND OF UI-6.
for (const fam of FAMILIES) {
  for (const at of ATTACKS) {
    test(`PR23-R2X ${at.id} ${fam.id} ${fam.name}: a script blank never writes NULL over the stored day`, async ({ context, page }) => {
      const k = await fam.open(context, page);
      await expect(k.form).toBeVisible();

      const ctl = ctlOf(k);

      // THE STORED DAY IS ON THE SCREEN - this is the day that must survive.
      expect(
        (await ctl.inputValue()).trim(),
        'the stored day is not shown in the control of the day',
      ).not.toBe('');

      // THE ATTACK OF THE SCRIPT.
      const attacked = await at.run(k, page, fam);

      expect(
        await attacked.inputValue(),
        'the script did not blank the day of the reader',
      ).toBe('');

      const before = writesOf(k.s, fam.table).length;

      await theAttackAndTheSave(page, k, fam.field, fam.uploads, async () => {
        await saveAndWaitOfTheFamily(page, k, before);
      });
    });
  }
}

// ---------------------------------------------------------------------------
// PR23-R4S - A STALE READ OF ANOTHER TRANSPORTER MAY NOT REPLACE THE ROWS OF
// THE SCREEN.
//
// WHAT IS PROVED HERE
//   The rows of the screen of a transporter are held in ONE place - the rows
//   of the trucks and the rows of the drivers of the transporter that is on
//   the screen.  A read that answers LATE - a read of transporter A that is
//   answered after transporter B is painted - may NOT replace the rows of the
//   screen.  Such a read is a paint that is dropped (the screen of the reader
//   is on B now) and a paint that is dropped may not touch the rows of the
//   screen either.
//
// THE ATTACK
//   1. the reader opens transporter A and the read of the rows of A is HELD;
//   2. the reader goes back to A - the read of A is the held one;
//   3. the reader opens transporter B and opens the edit of a row of B;
//   4. the read of A answers - it is dropped as a paint, but the rows of the
//      screen are the rows of A now;
//   5. the reader empties the day of the row of B with a SCRIPT (an untrusted
//      blank) and presses Save;
//   6. the Save looks the row of B up in the rows of the screen, does NOT find
//      it, and the refusal of the untrusted blank is SKIPPED - the NULL of the
//      stored day goes to the database and the reader is told NOTHING.
//
// WHAT MUST HAPPEN
//   The Save may NOT write a NULL over the stored day of the row of B, and the
//   reader must be refused with the words of the day.
//
// THE MODES
//   'stale'         the attack above - the Save writes NOTHING and the reader
//                   is refused with the words of the day;
//   'none'          the control - the rows of B are on the screen and the very
//                   same untrusted blank is refused;
//   'stale-trusted' the control of the trusted clear - the very same stale
//                   screen, but the day is cleared with the KEYBOARD of the
//                   reader: a trusted clear still saves the NULL (exactly one
//                   write that carries it) and is NOT refused.
//
// THE FAMILIES
//   U1  the git_expiry of the truck E2E UI5 TRUCK 03 of the transporter
//       E2EUI5B - the table of the rows is transporter_vehicles;
//   U2  the git_contingent_expiry of the SAME truck E2E UI5 TRUCK 03 - the
//       truck of the second transporter carries a git_contingent_expiry of its
//       own (2027-01-11), so no other truck is needed;
//   U3  the licence_expiry of the driver E2E-LIC-UI5-003 of the same
//       transporter - the table of the rows is transporter_drivers.
//
// The Supabase of this test is a FAKE - there is no user, no password and no
// secret in this file.
// ---------------------------------------------------------------------------

// A FAMILY OF THIS BLOCK - the day of a truck of UI-5 or of a driver of UI-5
// that belongs to the SECOND transporter of the tests.
type R4S = {
  id: string;
  name: string;
  // THE TABLE OF THE ROW AND THE FIELD OF THE DAY.
  table: HeldTable;
  field: string;
  // THE DAY THAT THE ROW OF B HOLDS - the day that must survive.
  stored: string;
  // THE ROW OF B - the text of the row and the id of the row.
  rowText: string;
  rowId: string;
  // THE FORM OF THE EDIT OF THE ROW.
  formOf: (id: string) => string;
};

// THE THREE FAMILIES - the truck E2E UI5 TRUCK 03 of the transporter
// E2EUI5B carries a git_expiry AND a git_contingent_expiry, and the driver
// E2E-LIC-UI5-003 of the same transporter carries a licence_expiry.
const R4S_FAMILIES: R4S[] = [
  { id: 'U1', name: 'UI-5 truck git_expiry of the second transporter',
    table: 'transporter_vehicles', field: 'git_expiry', stored: '2026-12-12',
    rowText: 'E2E UI5 TRUCK 03', rowId: TRUCK_UI5_THREE.id, formOf: truckEditForm },
  { id: 'U2', name: 'UI-5 truck git_contingent_expiry of the second transporter',
    table: 'transporter_vehicles', field: 'git_contingent_expiry', stored: '2027-01-11',
    rowText: 'E2E UI5 TRUCK 03', rowId: TRUCK_UI5_THREE.id, formOf: truckEditForm },
  { id: 'U3', name: 'UI-5 driver licence_expiry of the second transporter',
    table: 'transporter_drivers', field: 'licence_expiry', stored: '2027-08-01',
    rowText: 'E2E-LIC-UI5-003', rowId: DRIVER_UI5_THREE.id, formOf: driverEditForm },
];

// THE MODES OF THE BLOCK.
type R4SMode = 'stale' | 'none' | 'stale-trusted';

// THE SCREEN OF THE ROW OF B - the edit of the row is opened and the form of
// it is given back.
//
// @param page the page of the browser
// @param fam  the family of the case
// @returns the form of the edit of the row of B
const openTheEditOfTheRowOfB = async (page: Page, fam: R4S): Promise<Locator> => {
  await openTransporter(page, TRANSPORTER_UI5_TWO);

  // THE ROW OF B - a name of a truck is NOT the name of a row.
  await page.getByRole('row').filter({ hasText: fam.rowText })
    .getByRole('button', { name: /^edit$/i }).click();

  const form = page.locator(fam.formOf(fam.rowId));

  await expect(form, 'the form of the edit of the row of B is not on the screen').toBeVisible();

  return form;
};

// THE STALE SCREEN - the read of transporter A is HELD and it answers AFTER
// the screen of transporter B is painted.
//
// WHY THE URL OF A IS NOT WAITED FOR
//   The address of the browser moves with the ANSWER of the read of the
//   detail - the address of the reader that walked away moves too, and that
//   is the very thing this block is about.  The test therefore waits for the
//   COUNTER of the held reads: the read of A is on its way and it waits for
//   the release of the test.
//
// WHY THE LIST IS WALKED AND NOT THE DETAIL
//   The reader walks to the list and opens A again - the read of the rows of
//   A is the held one.
//
// @param page the page of the browser
// @param s    the state of the fake
// @param fam  the family of the case
// @returns the form of the edit of the row of B
const theStaleScreen = async (page: Page, s: MockState, fam: R4S): Promise<Locator> => {
  // THE FIRST TRANSPORTER IS ON THE SCREEN.
  await openTransporter(page, TRANSPORTER_UI5_ONE);

  // FROM NOW ON THE READ OF THE TABLE IS HELD - the release is the release of
  // the test and the read that is held stays held until it is called.
  const release = holdTable(s, fam.table);

  try {
    // THE READER WALKS TO THE LIST AND OPENS THE FIRST TRANSPORTER AGAIN -
    // the read of the rows of A is the held one.
    const before = s.heldReads;

    await page.getByRole('link', { name: 'Transporters' }).click();

    await expect(page).toHaveURL(/\/transporters$/);

    await page.getByRole('row').filter({ hasText: TRANSPORTER_UI5_ONE.sage_code ?? '' })
      .getByRole('button', { name: /^open$/i }).click();

    await expect
      .poll(() => s.heldReads, {
        timeout: 15_000,
        message: 'the read of the first transporter was NOT held - the attack did not happen at all',
      })
      .toBeGreaterThan(before);

    // THE LATER READS MAY PASS - the read that is held stays held: the field of
    // the state is emptied WITHOUT the release of the test.
    if (fam.table === 'transporter_vehicles') s.holdTransporterVehicles = null;
    else s.holdTransporterDrivers = null;

    // THE SECOND TRANSPORTER IS PAINTED - its rows are on the screen.
    const form = await openTheEditOfTheRowOfB(page, fam);

    // THE STALE READ ANSWERS NOW - it is AFTER the paint of the second one.
    release();

    await page.waitForTimeout(1500);

    return form;
  } finally {
    release();
  }
};

// THE ALERTS THAT ARE ON THE SCREEN - the visible ones only.
//
// @param page the page of the browser
// @returns the words of every visible alert
const theVisibleAlerts = async (page: Page): Promise<string[]> => {
  const alerts = page.getByRole('alert');
  const words: string[] = [];

  for (let index = 0; index < (await alerts.count()); index += 1) {
    const one = alerts.nth(index);

    if (!(await one.isVisible())) continue;

    words.push((await one.innerText()).trim());
  }

  return words;
};

// THE CASE OF ONE FAMILY IN ONE MODE - the whole walk of the case and every
// word of it.
//
// @param context the context of the browser
// @param page    the page of the browser
// @param fam     the family of the case
// @param mode    the mode of the case
const runTheR4S = async (
  context: BrowserContext,
  page: Page,
  fam: R4S,
  mode: R4SMode,
): Promise<void> => {
  const s = withUi5Rows(freshState()); s.role = 'administration';
  await installMock(context, s); await signIn(page);

  // THE SCREEN OF THE ROW OF B - the stale one (the read of the first
  // transporter answers after the second one is painted) or the plain one.
  const form = mode === 'none'
    ? await openTheEditOfTheRowOfB(page, fam)
    : await theStaleScreen(page, s, fam);

  await expect(form, 'the form of the row of B is not on the screen any more').toBeVisible();

  const ctl = form.locator(`input[name="${fam.field}"]`);

  // THE STORED DAY OF THE ROW OF B IS ON THE SCREEN - this is the day that
  // must survive.
  expect(
    (await ctl.inputValue()).trim(),
    'the stored day of the row of B is not shown in the control of the day',
  ).toBe(fam.stored);

  if (mode === 'stale-trusted') {
    // THE REAL CLEAR - the keyboard of the reader.
    await clearStoredDateWithKeyboard(page, ctl);

    await form.getByRole('button', { name: /^save$/i }).click();

    // EXACTLY ONE WRITE - and it carries the NULL of the day.
    await expect
      .poll(() => patchCallsOf(s, fam.table).length, {
        timeout: 10_000,
        message: 'the trusted clear of the stale screen did not write at all',
      })
      .toBe(1);

    const body = patchCallsOf(s, fam.table)[0].body as Record<string, unknown>;

    expect(body[fam.field], 'the trusted clear of the stale screen did not save the NULL').toBeNull();

    // AND THE READER IS NOT REFUSED - the trusted clear is a clear.
    expect(
      (await theVisibleAlerts(page)).join(' | '),
      'the trusted clear of the stale screen was refused - the door on the real reader is closed',
    ).not.toContain(DAY_REFUSAL);

    return;
  }

  // THE UNTRUSTED BLANK - the script empties the day of the reader.
  await ctl.fill('');

  const before = writesOf(s, fam.table).length;

  // THE SAVE OF THE READER.
  await form.getByRole('button', { name: /^save$/i }).click();

  // THE WINDOW OF THE OBSERVATION - three seconds, ten observations of a
  // third of a second.  It is an OBSERVATION and not a moment: the write of
  // the stale screen goes out in the task that comes.
  const WINDOW = 10;
  const STEP = 300;

  for (let step = 0; step < WINDOW; step += 1) {
    await page.waitForTimeout(STEP);

    expect(
      writesOf(s, fam.table).length,
      `a write went out ${(step + 1) * STEP}ms after the Save - the stale read of the other transporter replaced the rows of the screen and the NULL of the stored day went to the database`,
    ).toBe(before);
  }

  // AND THE READER MUST BE TOLD WHY NOTHING WAS SAVED.
  const alert = await theAnswerOfTheScreen(page, form);

  await expect(alert, 'the reader was NOT told why nothing was saved').toBeVisible();

  expect(
    (await alert.innerText()).trim(),
    'the reader was told the wrong words',
  ).toBe(DAY_REFUSAL);
};

// PR23-R4S U1 - THE ATTACK OF THE STALE READ OVER THE DAY OF A TRUCK.
test('PR23-R4S U1 stale: a stale read of another transporter does not replace the rows of the screen - an untrusted blank of a truck date is refused', async ({ context, page }) => {
  await runTheR4S(context, page, R4S_FAMILIES[0], 'stale');
});

// PR23-R4S U1 - THE CONTROL WITHOUT THE STALE READ.
test('PR23-R4S U1 none: the rows of the screen are the rows of the transporter on the screen - an untrusted blank of a truck date is refused', async ({ context, page }) => {
  await runTheR4S(context, page, R4S_FAMILIES[0], 'none');
});

// PR23-R4S U1 - THE CONTROL OF THE TRUSTED CLEAR ON THE STALE SCREEN.
test('PR23-R4S U1 stale-trusted: the stale read of another transporter does not replace the rows of the screen - a trusted clear of a truck date still saves the NULL', async ({ context, page }) => {
  await runTheR4S(context, page, R4S_FAMILIES[0], 'stale-trusted');
});

// PR23-R4S U2 - THE ATTACK OF THE STALE READ OVER THE CONTINGENT DAY OF A TRUCK.
test('PR23-R4S U2 stale: a stale read of another transporter does not replace the rows of the screen - an untrusted blank of a truck contingent date is refused', async ({ context, page }) => {
  await runTheR4S(context, page, R4S_FAMILIES[1], 'stale');
});

// PR23-R4S U2 - THE CONTROL WITHOUT THE STALE READ.
test('PR23-R4S U2 none: the rows of the screen are the rows of the transporter on the screen - an untrusted blank of a truck contingent date is refused', async ({ context, page }) => {
  await runTheR4S(context, page, R4S_FAMILIES[1], 'none');
});

// PR23-R4S U2 - THE CONTROL OF THE TRUSTED CLEAR ON THE STALE SCREEN.
test('PR23-R4S U2 stale-trusted: the stale read of another transporter does not replace the rows of the screen - a trusted clear of a truck contingent date still saves the NULL', async ({ context, page }) => {
  await runTheR4S(context, page, R4S_FAMILIES[1], 'stale-trusted');
});

// PR23-R4S U3 - THE ATTACK OF THE STALE READ OVER THE DAY OF A DRIVER.
test('PR23-R4S U3 stale: a stale read of another transporter does not replace the rows of the screen - an untrusted blank of a driver date is refused', async ({ context, page }) => {
  await runTheR4S(context, page, R4S_FAMILIES[2], 'stale');
});

// PR23-R4S U3 - THE CONTROL WITHOUT THE STALE READ.
test('PR23-R4S U3 none: the rows of the screen are the rows of the transporter on the screen - an untrusted blank of a driver date is refused', async ({ context, page }) => {
  await runTheR4S(context, page, R4S_FAMILIES[2], 'none');
});

// PR23-R4S U3 - THE CONTROL OF THE TRUSTED CLEAR ON THE STALE SCREEN.
test('PR23-R4S U3 stale-trusted: the stale read of another transporter does not replace the rows of the screen - a trusted clear of a driver date still saves the NULL', async ({ context, page }) => {
  await runTheR4S(context, page, R4S_FAMILIES[2], 'stale-trusted');
});

// ---------------------------------------------------------------------------
// PR23-R2K - THE CONTROL OF THE TRUSTED KEYBOARD CLEAR.
//
// WHAT IS PROVED HERE
//   The fix of MF-1 must not close the door on the REAL reader: a reader who
//   empties the stored day with his own keyboard really clears the day, and
//   a real clear may still save the NULL.
//
// EVERY ONE OF THE ELEVEN FAMILIES
//   The clear is done by the keyboard of the reader (the helper of
//   support/redraw.ts), the Save is the Save of the form, and the write that
//   goes out must be ONE write that carries the NULL of the day.
//
// The Supabase of this test is a FAKE - there is no user, no password and no
// secret in this file.
// ---------------------------------------------------------------------------

for (const cs of CASES) {
  test(`PR23-R2K ${cs.id} ${cs.name}: a trusted keyboard clear of the stored day still saves the NULL`, async ({ context, page }) => {
    const k = await cs.open(context, page);
    await expect(k.form).toBeVisible();

    const ctl = ctlOf(k);

    // THE STORED DAY IS ON THE SCREEN.
    expect(
      (await ctl.inputValue()).trim(),
      'the stored day is not shown in the control of the day',
    ).not.toBe('');

    // THE REAL CLEAR - the keyboard of the reader.
    await clearStoredDateWithKeyboard(page, ctl);

    const before = writesOf(k.s, k.table).length;

    await saveAndWait(k, before);

    const sent = writesOf(k.s, k.table).slice(before);

    expect(sent.length, 'the trusted keyboard clear was not saved at all').toBe(1);
    expect(
      theDayOfTheWrite(sent[0], k.field),
      'the trusted keyboard clear did not save the NULL',
    ).toBeNull();
  });
}

for (const fam of FAMILIES) {
  test(`PR23-R2K ${fam.id} ${fam.name}: a trusted keyboard clear of the stored day still saves the NULL`, async ({ context, page }) => {
    const k = await fam.open(context, page);
    await expect(k.form).toBeVisible();

    const ctl = ctlOf(k);

    // THE STORED DAY IS ON THE SCREEN.
    expect(
      (await ctl.inputValue()).trim(),
      'the stored day is not shown in the control of the day',
    ).not.toBe('');

    // THE REAL CLEAR - the keyboard of the reader.
    await clearStoredDateWithKeyboard(page, ctl);

    const before = writesOf(k.s, fam.table).length;

    await saveAndWaitOfTheFamily(page, k, before);

    const sent = writesOf(k.s, fam.table).slice(before);

    expect(sent.length, 'the trusted keyboard clear was not saved at all').toBe(1);
    expect(
      theDayOfTheWrite(sent[0], fam.field),
      'the trusted keyboard clear did not save the NULL',
    ).toBeNull();
  });
}

// ---------------------------------------------------------------------------
// PR23-R2G - MF-2 (ROUND 2): THE DEFERRED SAVE BELONGS TO THE OPEN THAT ASKED
// FOR IT.
//
// WHAT IS PROVED HERE
//   The Save of a day that the BROWSER refuses is DEFERRED by the app: the
//   browser blocks the form, the app hears of the refusal in the capture
//   phase and it asks for the Save again in the task that comes (src/main.ts,
//   `letTheSaveOfTheRefusedDayGo`).
//
//   The deferred Save of an open that was CANCELLED belongs to THAT open - and
//   the open that asked for it is gone.  A deferred Save must never write the
//   values of a form that the reader closed.
//
// THE ATTACK
//   1. the reader types a day that is only part of a day (the browser says so
//      with validity.badInput) and the app remembers the refusal;
//   2. the reader asks for the Save of the form - the browser blocks it, and
//      the app DEFERS the Save;
//   3. the reader types a whole day in the control (the browser is happy now)
//      and CLOSES the open - the Edit button of the card is the toggle;
//   4. the deferred Save of the closed open goes out anyway.
//
// THE THREE MODES
//   'none'        the open is NOT closed - the deferred Save belongs to an
//                 open that is still on the screen, so it GOES OUT (exactly
//                 one write).  This is the control that keeps the test honest.
//   'close-only'  the open is closed and stays closed - the deferred Save
//                 writes NOTHING.
//   'close-reopen' the open is closed and a NEW open is begun - the deferred
//                 Save of the CLOSED open still writes NOTHING, and it never
//                 carries the depot of the closed form.
//
//   On the base 'close-reopen' is RED: the write of the closed open goes out
//   and it carries the depot of the closed form.
//
// The Supabase of this test is a FAKE - there is no user, no password and no
// secret in this file.
// ---------------------------------------------------------------------------

// MF-2 (round 2): a deferred Save of the refused day belongs to the open that asked for it.
for (const mode of ['close-reopen', 'close-only', 'none'] as const) {
  test(`PR23-R2G ${mode}: the deferred Save of a cancelled load edit writes nothing`, async ({ context, page }) => {
    const cs = CASES.find((x) => x.id === 'D7a')!;
    const k = await cs.open(context, page);
    await expect(k.form).toBeVisible();
    await k.form.locator('[name="depot"]').fill('PR23 cancelled old form');
    const ctl = ctlOf(k);
    await ctl.fill(''); await ctl.focus(); await page.keyboard.press('1');
    await expect.poll(() => badInputOf(ctl), { timeout: 5000 }).toBe(true);
    const before = writesOf(k.s, 'loads').length;
    const formH = await k.form.elementHandle(); const ctlH = await ctl.elementHandle(); const toggleH = await loadEditButton(page).elementHandle();
    await page.evaluate(([f, c, t, m]) => {
      const form = f as HTMLFormElement; const inp = c as HTMLInputElement;
      form.requestSubmit();
      inp.value = '2030-01-02T12:00';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      if (m !== 'none') (t as HTMLElement).click();
      if (m === 'close-reopen') (t as HTMLElement).click();
    }, [formH, ctlH, toggleH, mode] as const);
    // THE WINDOW OF THE OBSERVATION - three seconds, ten observations of a
    // third of a second.  It is an OBSERVATION and not a moment: the deferred
    // Save goes out in the task that comes and the reader may close the open
    // in that very task.
    const WINDOW = 10;
    const STEP = 300;
    const writes = (): Write[] => writesOf(k.s, 'loads').slice(before);

    if (mode === 'none') {
      // THE CONTROL - the open is still on the screen, so the deferred Save
      // of that open GOES OUT.  Exactly one write and one write only.
      await expect
        .poll(() => writes().length, { timeout: 5000, intervals: Array(WINDOW).fill(STEP) })
        .toBe(1);
    } else {
      // THE CLOSED OPEN - the count of the writes stays 0 for the WHOLE
      // window.  The observation is the proof and not a single moment of it.
      for (let step = 0; step < WINDOW; step += 1) {
        await page.waitForTimeout(STEP);

        expect(
          writes().length,
          `the deferred Save of the closed open wrote after ${(step + 1) * STEP}ms`,
        ).toBe(0);
      }

      // AND NO WRITE CARRIES THE DEPOT OF THE CLOSED FORM - the values of a
      // form that the reader closed may never reach the database.
      for (const w of writes()) {
        expect(
          w.body?.depot,
          'a write carries the depot of the closed form',
        ).not.toBe('PR23 cancelled old form');
      }
    }
  });
}

// ---------------------------------------------------------------------------
// PR23-R3G - MF-2 (ROUND 3): THE DEFERRED SAVE OF A CANCELLED FORM OF UI-2A.
//
// WHAT IS PROVED HERE
//   The deferred Save of MF-2 belongs to the OPEN that asked for it.  The four
//   forms of UI-2A that carry a day - the create of a load, the add of a leg,
//   the edit of a load and the edit of a milestone - are served by ONE helper
//   (src/main.ts, `letTheSaveOfTheRefusedDayGo`), and that helper knows ONE
//   generation only: the generation of the open of the edit of the load.  A
//   create-load, an add-leg and a milestone-edit form that was CANCELLED may
//   still be on the screen - the repaint of the screen is HELD, or a Cancel
//   and a reopen of the same milestone happen in ONE task - and their deferred
//   Save writes the draft that the reader threw away.
//
// THE ATTACK
//   1. the reader opens the form and types a day that is only PART of a day
//      (the browser itself says so with validity.badInput);
//   2. the reader asks for the Save: the browser blocks the form, the app
//      hears of the refusal in the capture phase and it DEFERS the Save;
//   3. the reader types a whole day in the control and CANCELS the form - or
//      cancels it and opens the form again;
//   4. the deferred Save of the CANCELLED form goes out anyway and it carries
//      the values of the form that the reader threw away.
//
// THE MODES
//   'none'              the form is NOT closed: the deferred Save belongs to
//                       an open that is still on the screen, so it goes out -
//                       exactly ONE write.  This is the control that keeps the
//                       test honest.
//   'close-only'        the form is closed and stays closed: NOTHING is
//                       written.
//   'close-reopen'      the form is closed and the form is opened AGAIN in ONE
//                       task: the deferred Save of the CLOSED form writes
//                       NOTHING.
//   'held-close-reopen' the reads that the repaint of the screen waits for are
//                       HELD, so the closed form is STILL on the screen: the
//                       deferred Save writes NOTHING.
//   'held-open-again'   (the edit of a milestone only) the form is opened again
//                       while the repaint is HELD: the deferred Save writes
//                       NOTHING.
//
//   On the base the modes 'held-close-reopen' of the three forms and the modes
//   'close-reopen' and 'held-open-again' of the edit of the milestone are RED:
//   the write of the cancelled draft goes out and it carries the tag of the
//   cancelled form.
//
// The Supabase of this test is a FAKE - there is no user, no password and no
// secret in this file.
// ---------------------------------------------------------------------------

// THE TAG OF THE CANCELLED DRAFT - it is typed in the field of the form that
// the reader typed it in, and a write that carries the tag is a write of the
// form that was cancelled.
const R3_TAG = 'PR23 R3 cancelled';

type R3 = {
  id: string;
  name: string;
  // THE TABLE OF THE WRITE OF THE FORM.
  table: string;
  // THE FIELD OF THE FORM WHERE THE TAG OF THE DRAFT IS TYPED.
  tagField: string;
  // THE DAY OF THE FORM - the day that is typed in half.
  dayField: string;
  // THE READS THAT THE REPAINT OF THE SCREEN WAITS FOR - the paint of the
  // Cancel cannot land while they are held.
  holds: HeldTable[];
  open: (c: BrowserContext, p: Page) => Promise<{ s: MockState; form: Locator }>;
  // THE BUTTON THAT OPENS THE FORM AGAIN - the real button of the screen.
  reopen: (p: Page) => Locator;
};

const R3_CASES: R3[] = [
  {
    id: 'load-create',
    name: 'form of a new load',
    table: 'loads',
    tagField: 'notes',
    dayField: 'loadcon_sent_to_transporter_at',
    holds: ['loads'],
    open: async (c, p) => {
      const s = freshState(); s.role = 'operations';
      await installMock(c, s); await signIn(p);
      await createLoadButton(p).click();
      const form = p.locator(FORM.loadCreate);
      return { s, form };
    },
    reopen: (p) => createLoadButton(p),
  },
  {
    id: 'leg-add',
    name: 'form of a new leg',
    table: 'legs',
    tagField: 'offloading_address',
    dayField: 'delivery_date',
    holds: ['loads', 'legs'],
    open: async (c, p) => {
      const s = freshState(); s.role = 'operations';
      await installMock(c, s); await signIn(p);
      await p.goto(`/loads/${LOAD_DRAFT.id}`);
      await addLegButton(p).click();
      const form = p.locator(FORM.legAdd);
      return { s, form };
    },
    reopen: (p) => addLegButton(p),
  },
  {
    id: 'milestone-edit',
    name: 'form of the edit of a milestone',
    table: 'leg_milestones',
    tagField: 'comment',
    dayField: 'occurred_at',
    holds: ['loads', 'legs'],
    open: async (c, p) => {
      const s = freshState(); s.role = 'operations';
      // THE TIMELINE OF THE LEG OF THIS LOAD - the milestone of the fake hangs
      // on the leg of the ACTIVE load, so the leg of the draft load had no
      // milestone at all and the form of the edit could never exist.
      s.milestones = [{ ...MILESTONE_ONE, leg_id: LEG_TWO.id }];
      await installMock(c, s); await signIn(p);
      await p.goto(`/loads/${LOAD_DRAFT.id}`);
      await p.getByRole('button', { name: /^edit$/i }).last().click();
      const form = p.locator(FORM.milestoneEdit);
      return { s, form };
    },
    reopen: (p) => p.getByRole('button', { name: /^edit$/i }).last(),
  },
];

const R3_MODES = ['none', 'close-only', 'close-reopen', 'held-close-reopen', 'held-open-again'] as const;

type R3Mode = (typeof R3_MODES)[number];

// THE WORDS OF EVERY MODE - the same words for the three forms.
const R3_WORDS: Record<R3Mode, string> = {
  none: 'the deferred Save of an open that is still on the screen goes out - exactly one write',
  'close-only': 'the deferred Save of a cancelled form writes nothing',
  'close-reopen':
    'the deferred Save of a cancelled form writes nothing, even when the form is opened again',
  'held-close-reopen':
    'the deferred Save of a cancelled form whose repaint is held writes nothing',
  'held-open-again':
    'the deferred Save of a form that was opened again while its repaint was held writes nothing',
};

// THE DEFERRED SAVE IS TAKEN - the callbacks of no delay that the app queues
// during the Save of the reader are NOT scheduled: they are kept for the test,
// and the day of the reader is typed in full afterwards.
//
// @param page the page of the browser
// @param form the form of the open
// @param ctl  the control of the day
// @returns the number of the callbacks that were taken
const takeTheDeferredSave = async (
  page: Page,
  form: ElementHandle,
  ctl: ElementHandle,
): Promise<number> =>
  page.evaluate(
    ([f, c]) => {
      const w = window as unknown as { __r3Deferred?: Array<() => void> };

      w.__r3Deferred = [];

      const original = window.setTimeout;
      const call = original.bind(window);

      // THE setTimeout OF THE APP IS TAKEN - a callback of no delay is KEPT
      // and not scheduled.
      window.setTimeout = ((cb: () => void, delay?: number) => {
        if ((delay ?? 0) === 0) {
          (w.__r3Deferred as Array<() => void>).push(cb);

          return 0;
        }

        return call(cb, delay);
      }) as unknown as typeof window.setTimeout;

      const theForm = f as HTMLFormElement;
      const theControl = c as HTMLInputElement;

      // THE SAVE OF THE READER - the browser blocks the form of the day that is
      // typed in half and the app defers the Save in the task that comes.
      theForm.requestSubmit();

      window.setTimeout = original;

      // THE WHOLE DAY - the reader types the day that he really wants and the
      // flag of the bad input goes away.
      theControl.value = theControl.type === 'date' ? '2030-01-02' : '2030-01-02T12:00';
      theControl.dispatchEvent(new Event('input', { bubbles: true }));

      return (w.__r3Deferred as Array<() => void>).length;
    },
    [form, ctl] as const,
  );

// THE DEFERRED SAVES GO OUT - the callbacks that the app queued are fired.
//
// @param page the page of the browser
// @returns the number of the callbacks that were fired
const fireTheDeferredSaves = async (page: Page): Promise<number> =>
  page.evaluate(() => {
    const w = window as unknown as { __r3Deferred?: Array<() => void> };

    const list = w.__r3Deferred ?? [];

    w.__r3Deferred = [];

    for (const cb of list) cb();

    return list.length;
  });

for (const cs of R3_CASES) {
  for (const mode of R3_MODES) {
    // THE MODE OF THE OPEN AGAIN - only the edit of a milestone has one.
    if (mode === 'held-open-again' && cs.id !== 'milestone-edit') continue;

    test(`PR23-R3G ${cs.id} ${mode}: ${R3_WORDS[mode]}`, async ({ context, page }) => {
      const k = await cs.open(context, page);

      await expect(k.form).toBeVisible();

      // THE TAG OF THE DRAFT - the field of the form that the reader typed it
      // in.
      await k.form.locator(`[name="${cs.tagField}"]`).fill(R3_TAG);

      // THE DAY THAT IS TYPED IN HALF - the browser itself says that "1" is
      // not a day.
      const ctl = k.form.locator(`input[name="${cs.dayField}"]`);

      await ctl.fill('');
      await ctl.focus();
      await page.keyboard.press('1');

      await expect.poll(() => badInputOf(ctl), { timeout: 5000 }).toBe(true);

      const before = writesOf(k.s, cs.table).length;

      // THE HANDLES OF THE ATTACK - the form of the open, the control of the
      // day, the Cancel of the form and the button that opens the form again.
      const formH = (await k.form.elementHandle())!;
      const ctlH = (await ctl.elementHandle())!;
      const cancelH = (await k.form.getByRole('button', { name: /^cancel$/i }).elementHandle())!;
      const reopenH = (await cs.reopen(page).elementHandle())!;

      expect(formH, 'the form of the open is not on the screen').not.toBeNull();
      expect(cancelH, 'the Cancel of the form is not on the screen').not.toBeNull();
      expect(reopenH, 'the button that opens the form again is not on the screen').not.toBeNull();

      // THE DEFERRED SAVE IS TAKEN - the app queued it and the test keeps it.
      const taken = await takeTheDeferredSave(page, formH, ctlH);

      expect(
        taken,
        'the deferred Save was NOT taken - the attack did not happen at all',
      ).toBe(1);

      // THE READS THAT THE REPAINT OF THE SCREEN WAITS FOR - the paint of the
      // Cancel cannot land while they are held and the cancelled form stays on
      // the screen.
      const releases: Array<() => void> = [];

      if (mode === 'held-close-reopen' || mode === 'held-open-again') {
        for (const table of cs.holds) releases.push(holdTable(k.s, table));
      }

      try {
        if (mode === 'none') {
          // NOTHING - the open is NOT closed and the deferred Save belongs to
          // an open that is still on the screen.
        } else if (mode === 'close-only') {
          // THE CANCEL OF THE FORM - the app's own button.
          await k.form.getByRole('button', { name: /^cancel$/i }).click();

          // THE FORM IS GONE - the paint of the Cancel landed.
          await expect(k.form).toHaveCount(0);
        } else if (mode === 'close-reopen') {
          // THE CANCEL AND THE REOPEN IN ONE TASK - the task of the reader.
          // The deferred Save goes out in that very task: the reads of the
          // screen cannot have answered in it.
          await page.evaluate(
            ([c, r]) => {
              (c as HTMLElement).click();
              (r as HTMLElement).click();

              const w = window as unknown as { __r3Deferred?: Array<() => void> };

              for (const cb of w.__r3Deferred ?? []) cb();

              w.__r3Deferred = [];
            },
            [cancelH, reopenH] as const,
          );
        } else if (mode === 'held-close-reopen') {
          // THE CANCEL AND THE REOPEN - the repaint of the screen is HELD, so
          // the cancelled form is STILL on the screen.
          await page.evaluate(
            ([c, r]) => {
              (c as HTMLElement).click();
              (r as HTMLElement).click();
            },
            [cancelH, reopenH] as const,
          );

          await page.waitForTimeout(500);

          // THE OLD FORM IS STILL ON THE SCREEN - the window of the stale save
          // exists.
          expect(
            await formH.evaluate((n) => (n as HTMLElement).isConnected),
            'the cancelled form is NOT on the screen any more - the window of the stale save does not exist',
          ).toBe(true);
        } else {
          // THE FORM IS OPENED AGAIN - the repaint of the screen is HELD, so
          // the form of the reader is still on the screen.
          await page.evaluate((r) => {
            (r as HTMLElement).click();
          }, reopenH);

          await page.waitForTimeout(500);

          expect(
            await formH.evaluate((n) => (n as HTMLElement).isConnected),
            'the form of the reader is NOT on the screen any more - the window of the stale save does not exist',
          ).toBe(true);
        }

        // THE DEFERRED SAVE GOES OUT - the callbacks of the app are fired.
        if (mode !== 'close-reopen') {
          await fireTheDeferredSaves(page);
        }
      } finally {
        // THE READS ARE RELEASED - the screen of the reader may paint again.
        for (const release of releases) release();
      }

      // THE WINDOW OF THE OBSERVATION - ten observations of a third of a
      // second.  It is an OBSERVATION and not a moment: the deferred Save goes
      // out in the task that comes and the reader may close the open in that
      // very task.
      const WINDOW = 10;
      const STEP = 300;
      const writes = (): Write[] => writesOf(k.s, cs.table).slice(before);

      if (mode === 'none') {
        // THE CONTROL - the open is still on the screen, so the deferred Save
        // of that open GOES OUT.  Exactly one write and one write only.
        await expect
          .poll(() => writes().length, { timeout: 5000, intervals: Array(WINDOW).fill(STEP) })
          .toBe(1);

        // AND THE WRITE CARRIES THE TAG OF THE OPEN - the values of the open
        // that is on the screen go to the database.
        expect(
          writes()[0]?.body?.[cs.tagField],
          'the deferred Save did not write the values of the open that is on the screen',
        ).toBe(R3_TAG);
      } else {
        // THE CANCELLED OPEN - the count of the writes stays 0 for the WHOLE
        // window.  The observation is the proof and not a single moment of it.
        for (let step = 0; step < WINDOW; step += 1) {
          await page.waitForTimeout(STEP);

          expect(
            writes().length,
            `the deferred Save of the cancelled open wrote the draft "${R3_TAG}" to the database after ${(step + 1) * STEP}ms`,
          ).toBe(0);
        }

        // AND NO WRITE CARRIES THE TAG OF THE CANCELLED FORM - the values of a
        // form that the reader closed may never reach the database.
        for (const w of writes()) {
          expect(
            w.body?.[cs.tagField],
            'a write carries the tag of the cancelled form',
          ).not.toBe(R3_TAG);
        }
      }
    });
  }
}
