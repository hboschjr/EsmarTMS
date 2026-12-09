import { expect, test, type Locator, type Page } from '@playwright/test';
import { CUSTOMER_ONE, freshState, insertCallsOf, installMock, LOAD_DRAFT, LOAD_MONEY, moneyFixtures, patchCallsOf, TRANSPORTER_ONE, VEHICLE_ONE, type MockState } from './support/supabase-mock';
import { addLegButton, createLoadButton, FORM, loadEditButton, signIn } from './support/ui2a';
import { moneyForm, moneySection } from './support/ui2b';
import { FORM as FORM3, LOAD_UI3_CLOSED, closedLegEditButton, closedLoadEditButton, withUi3Rows } from './support/ui3';
import { clearStoredDateWithKeyboard, switchTab } from './support/redraw';

// ---------------------------------------------------------------------------
// PR23-T1a/T1b - SF-f: THE PARTLY TYPED DAY OF THE OLDER DATE FORMS.
//
// WHAT IS PROVED HERE
//   A day that is only PARTLY typed is a day the reader has NOT finished:
//   "1" is not a day, and the browser itself says so (validity.badInput).
//   Such a day must never leave the browser as a NULL and it must never be
//   written to the database.
//
//   The paint of the SAME reader (the tab goes away and comes back and the
//   interface is painted again) rebuilds the control of the day.  The flag of
//   the part that was typed is lost with the old control - and the Save that
//   follows writes the day as NULL, or writes nothing and says nothing.
//
//   THE FORMS OF DENNIS AND THE FORMS THAT WERE FOUND BESIDE THEM
//     D1  financial-edit rate_date
//     D2  closed-leg delivery_date
//     D3  closed-load loadcon_sent_to_transporter_at
//     D4  add-leg delivery_date
//     D5  closed-load loadcon_sent_to_customer_at
//     D6  financial-add rate_date (ZAR) - the day is OMITTED and not sent
//     D7a load-edit loadcon_sent_to_transporter_at
//     D7b load-edit loadcon_sent_to_customer_at
//     D8a create-load loadcon_sent_to_transporter_at
//     D8b create-load loadcon_sent_to_customer_at
//
//   THE TWO CONTROLS
//     C1  a DELIBERATE clear (the reader empties the day on purpose) is NOT a
//         partly typed day: it saves the NULL - the fix must not block it.
//     C2  a VALID retype saves the day that was typed.
//
//   THE RED ON THE BASE
//     The eight D tests are red on the base: the write goes out with the NULL
//     day, or the day is silently dropped and the write goes out anyway, or
//     the refusal of the screen never comes.  The two C tests are GREEN on the
//     base and MUST stay green after the fix.
//
// The Supabase of this test is a FAKE - there is no user, no password and no
// secret in this file.
// ---------------------------------------------------------------------------

test.setTimeout(60_000);
const REASON = 'The customer confirmed the value by phone';
const writesOf = (s: MockState, t: string) => [...insertCallsOf(s, t), ...patchCallsOf(s, t)];
type K = { s: MockState; form: Locator; table: string; field: string };
type C = { id: string; name: string; open: (c: import('@playwright/test').BrowserContext, p: Page) => Promise<K> };

const CASES: C[] = [
  { id: 'D1', name: 'financial-edit rate_date', open: async (c, p) => {
    const s = freshState(); const f = moneyFixtures(); s.role = 'finance';
    f.financials = f.financials.map((x) => ({ ...x, rate_date: '2026-11-30' }));
    s.loads = [...s.loads, f.load]; s.legs = [...s.legs, ...f.legs]; s.financials = [...s.financials, ...f.financials];
    await installMock(c, s); await signIn(p); await p.goto(`/loads/${LOAD_MONEY.id}`); await expect(moneySection(p, 1)).toBeVisible();
    await moneySection(p, 1).getByRole('button', { name: /^edit$/i }).click(); const form = moneyForm(p, 1, 'edit');
    return { s, form, table: 'leg_financials', field: 'rate_date' }; } },
  { id: 'D2', name: 'closed-leg delivery_date', open: async (c, p) => {
    const s = withUi3Rows(freshState()); s.role = 'management'; await installMock(c, s); await signIn(p);
    await p.goto(`/loads/${LOAD_UI3_CLOSED.id}`); await closedLegEditButton(p, 1).click(); const form = p.locator(FORM3.lockedLeg).first();
    await form.locator('[name="edit_reason"]').fill(REASON);
    return { s, form, table: 'legs', field: 'delivery_date' }; } },
  { id: 'D3', name: 'closed-load loadcon_sent_to_transporter_at', open: async (c, p) => {
    const s = withUi3Rows(freshState()); s.role = 'management'; await installMock(c, s); await signIn(p);
    await p.goto(`/loads/${LOAD_UI3_CLOSED.id}`); await closedLoadEditButton(p).click(); const form = p.locator(FORM3.lockedLoad);
    await form.locator('[name="edit_reason"]').fill(REASON);
    return { s, form, table: 'loads', field: 'loadcon_sent_to_transporter_at' }; } },
  { id: 'D4', name: 'add-leg delivery_date', open: async (c, p) => {
    const s = freshState(); s.role = 'operations'; await installMock(c, s); await signIn(p);
    await p.goto(`/loads/${LOAD_DRAFT.id}`); await addLegButton(p).click(); const form = p.locator(FORM.legAdd);
    await form.locator('select[name="transporter_id"]').selectOption(TRANSPORTER_ONE.id); await form.locator('select[name="vehicle_id"]').selectOption(VEHICLE_ONE.id);
    await form.locator('input[name="loading_address"]').fill('ZZ depot'); await form.locator('input[name="offloading_address"]').fill('ZZ port');
    return { s, form, table: 'legs', field: 'delivery_date' }; } },
  { id: 'D5', name: 'closed-load loadcon_sent_to_customer_at', open: async (c, p) => {
    const s = withUi3Rows(freshState()); s.role = 'management'; await installMock(c, s); await signIn(p);
    await p.goto(`/loads/${LOAD_UI3_CLOSED.id}`); await closedLoadEditButton(p).click(); const form = p.locator(FORM3.lockedLoad);
    await form.locator('[name="edit_reason"]').fill(REASON);
    return { s, form, table: 'loads', field: 'loadcon_sent_to_customer_at' }; } },
  { id: 'D6', name: 'financial-add rate_date (ZAR)', open: async (c, p) => {
    const s = freshState(); const f = moneyFixtures(); s.role = 'finance';
    s.loads = [...s.loads, f.load]; s.legs = [...s.legs, ...f.legs]; s.financials = [...s.financials, ...f.financials];
    await installMock(c, s); await signIn(p); await p.goto(`/loads/${LOAD_MONEY.id}`); await expect(moneySection(p, 4)).toBeVisible();
    await moneySection(p, 4).getByRole('button', { name: /^add money$/i }).click(); const form = moneyForm(p, 4, 'add');
    await form.locator('input[name="customer_rate_share"]').fill('20000.00');
    await form.locator('select[name="customer_currency"]').selectOption('ZAR');
    await form.locator('input[name="transporter_cost"]').fill('15000.00');
    await form.locator('select[name="cost_currency"]').selectOption('ZAR');
    return { s, form, table: 'leg_financials', field: 'rate_date' }; } },
  { id: 'D7a', name: 'load-edit loadcon_sent_to_transporter_at', open: async (c, p) => {
    const s = freshState(); s.role = 'operations'; await installMock(c, s); await signIn(p);
    await p.goto(`/loads/${LOAD_DRAFT.id}`); await loadEditButton(p).click(); const form = p.locator(FORM.loadEdit);
    // THE SCREEN DATA MOVES - so the paint of the reader is a REAL paint and
    // the control of the day is really built again (the form of the load is
    // built from the row that comes back).
    s.loads = s.loads.map((l) => (l.id === LOAD_DRAFT.id ? { ...l, depot: 'ZZ depot of the repaint' } : l));
    return { s, form, table: 'loads', field: 'loadcon_sent_to_transporter_at' }; } },
  { id: 'D7b', name: 'load-edit loadcon_sent_to_customer_at', open: async (c, p) => {
    const s = freshState(); s.role = 'operations'; await installMock(c, s); await signIn(p);
    await p.goto(`/loads/${LOAD_DRAFT.id}`); await loadEditButton(p).click(); const form = p.locator(FORM.loadEdit);
    // THE SCREEN DATA MOVES - the real paint of the reader, not an assumed one.
    s.loads = s.loads.map((l) => (l.id === LOAD_DRAFT.id ? { ...l, depot: 'ZZ depot of the repaint' } : l));
    return { s, form, table: 'loads', field: 'loadcon_sent_to_customer_at' }; } },
  { id: 'D8a', name: 'create-load loadcon_sent_to_transporter_at', open: async (c, p) => {
    const s = freshState(); s.role = 'operations'; await installMock(c, s); await signIn(p);
    await createLoadButton(p).click(); const form = p.locator(FORM.loadCreate);
    await form.locator('select[name="kind"]').selectOption('LC'); await form.locator('select[name="customer_id"]').selectOption(CUSTOMER_ONE.id);
    await form.locator('input[name="notes"]').fill('ZZ dates');
    // THE SCREEN DATA MOVES - so the paint of the reader is a REAL paint and
    // the control of the day is really built again.
    s.loads = s.loads.map((l) => ({ ...l, notes: `${l.notes ?? ''} ZZ` }));
    return { s, form, table: 'loads', field: 'loadcon_sent_to_transporter_at' }; } },
  { id: 'D8b', name: 'create-load loadcon_sent_to_customer_at', open: async (c, p) => {
    const s = freshState(); s.role = 'operations'; await installMock(c, s); await signIn(p);
    await createLoadButton(p).click(); const form = p.locator(FORM.loadCreate);
    await form.locator('select[name="kind"]').selectOption('LC'); await form.locator('select[name="customer_id"]').selectOption(CUSTOMER_ONE.id);
    await form.locator('input[name="notes"]').fill('ZZ dates');
    // THE SCREEN DATA MOVES - the real paint of the reader, not an assumed one.
    s.loads = s.loads.map((l) => ({ ...l, notes: `${l.notes ?? ''} ZZ` }));
    return { s, form, table: 'loads', field: 'loadcon_sent_to_customer_at' }; } },
];

// ---------------------------------------------------------------------------
// THE RED TESTS - the partly typed day of every form of the list.
// ---------------------------------------------------------------------------

for (const cs of CASES) {
  test(`PR23-${cs.id} ${cs.name}: a partly typed day survives a repaint and is not saved as NULL`, async ({ context, page }) => {
    const k = await cs.open(context, page);
    await expect(k.form).toBeVisible();

    const sel = `input[name="${k.field}"]`;
    const ctl = k.form.locator(sel);

    // THE DAY IS EMPTY - the reader empties it on purpose before he types.
    const stored = await ctl.inputValue();
    if (stored !== '') await ctl.fill('');

    // THE PARTLY TYPED DAY - the browser itself says that "1" is not a day.
    await ctl.focus();
    await page.keyboard.press('1');

    await expect
      .poll(() => ctl.evaluate((n) => (n as HTMLInputElement).validity.badInput))
      .toBe(true);

    // THE MARK OF THE CONTROL - the paint of the same reader builds the
    // control of the day again, and the new control carries no mark.
    await ctl.evaluate((n) => {
      (n as unknown as { __m?: number }).__m = 1;
    });

    await switchTab(page);

    // THE PAINT REALLY HAPPENED - the control on the screen is NOT the one
    // that was typed into.
    await expect
      .poll(() =>
        k.form
          .locator(sel)
          .evaluate((n) => (n as unknown as { __m?: number }).__m === undefined),
      )
      .toBe(true);

    const before = writesOf(k.s, k.table).length;

    await k.form.getByRole('button', { name: /^save$/i }).click();

    // THE ANSWER OF THE SCREEN COMES - either the write went out (the defect)
    // or the screen refuses the partly typed day (the fix).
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

    // NOTHING MAY GO OUT - a partly typed day is never a NULL.
    expect(
      writesOf(k.s, k.table).slice(before).length,
      'a NULL/blank day was sent to the database',
    ).toBe(0);

    // AND THE READER MUST BE TOLD WHY NOTHING WAS SAVED.
    const alert = k.form.getByRole('alert');
    await expect(alert.first()).toBeVisible();
    expect((await alert.first().innerText()).trim()).not.toBe('');
  });
}

// ---------------------------------------------------------------------------
// THE TWO CONTROLS - they are green on the base and they stay green.
// ---------------------------------------------------------------------------

test('PR23-C1 closed-leg: a deliberate clear still saves NULL', async ({ context, page }) => {
  const cs = CASES[1];
  const k = await cs.open(context, page);
  await expect(k.form).toBeVisible();

  const ctl = k.form.locator(`input[name="${k.field}"]`);

  // THE DAY IS EMPTIED ON PURPOSE - no digit, no paint, no half day.
  //
  //   THE KEYBOARD OF THE READER
  //     The day that is on the screen is a day of the ROW, and a day of a row
  //     may only be lost when the reader himself clears it: the clear of the
  //     reader is the clear of the KEYBOARD of the reader.
  await clearStoredDateWithKeyboard(page, ctl);

  await k.form.getByRole('button', { name: /^save$/i }).click();

  await expect.poll(() => patchCallsOf(k.s, 'legs').length).toBeGreaterThan(0);

  const body = patchCallsOf(k.s, 'legs')[0].body as Record<string, unknown>;

  expect(body.delivery_date, 'the deliberate clear did not save the NULL').toBeNull();
});

test('PR23-C2 add-leg: a valid retype saves the date', async ({ context, page }) => {
  const cs = CASES[3];
  const k = await cs.open(context, page);
  await expect(k.form).toBeVisible();

  const ctl = k.form.locator(`input[name="${k.field}"]`);

  // A WHOLE DAY - the day the reader really wants.
  await ctl.fill('2030-01-02');

  await k.form.getByRole('button', { name: /^save$/i }).click();

  await expect.poll(() => insertCallsOf(k.s, 'legs').length).toBe(1);

  const body = insertCallsOf(k.s, 'legs')[0].body as Record<string, unknown>;

  expect(body.delivery_date, 'the valid day was not saved').toBe('2030-01-02');
});

// ---------------------------------------------------------------------------
// PR23-T6 - THE DAY THAT IS TYPED IN HALF AND THE SAVE THAT COMES AT ONCE.
//
// THE ATTACK
//   The day is typed in half into an EMPTY control and the Save comes at
//   ONCE: there is NO repaint between the typing and the Save, and there is
//   NO event behind the digit that was typed - Chromium fires NO input event
//   when one segment of a day is typed into an EMPTY control.  The value of
//   the control stays '' and the flag of the browser is the only evidence of
//   the day that was typed in half.
//
//   The Save must read the LIVE control itself - and it must refuse: nothing
//   may go out to the database and the reader must be told why.
//
// WHY THE TEST IS GREEN AND THE MUTANT IS RED
//   The capture of the bad input at the Save is the thing that reads the
//   live control.  When the capture of a form is taken away, the Save of
//   THAT form writes the day as it is - and the day that was typed in half
//   goes out to the database.
//
// The Supabase of this test is a FAKE - there is no user, no password and no
// secret in this file.
// ---------------------------------------------------------------------------

for (const cs of CASES) {
  test(`PR23-S${cs.id} ${cs.name}: a day typed in half into an EMPTY control and a Save at once (no repaint, no event) is refused and writes nothing`, async ({ context, page }) => {
    const k = await cs.open(context, page);
    await expect(k.form).toBeVisible();

    const ctl = k.form.locator(`input[name="${k.field}"]`);

    // THE CONTROL IS EMPTY - the reader empties it on purpose.
    const stored = await ctl.inputValue();
    if (stored !== '') await ctl.fill('');

    // THE COUNTER OF THE INPUT EVENTS - it is put up BEFORE the digit is
    // typed, so that the test may prove that NO event came with it.  It sits
    // on the DOCUMENT: a paint of the screen builds the control of the day
    // again, and a counter on the control would go with it.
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

    // THE DAY IS TYPED IN HALF - the browser itself says that "1" is not a day.
    await ctl.focus();
    await page.keyboard.press('1');

    await expect
      .poll(() => ctl.evaluate((n) => (n as HTMLInputElement).validity.badInput))
      .toBe(true);

    // AND NO EVENT CAME WITH IT.
    expect(
      await page.evaluate(
        () => (window as unknown as { __pr23Inputs?: number }).__pr23Inputs ?? 0,
      ),
      'the first digit of a day fired an input event with it',
    ).toBe(0);

    // THE TAB DOES NOT GO AWAY - there is NO repaint here, and the control
    // that the reader typed in is STILL the control of the screen.
    const before = writesOf(k.s, k.table).length;

    // THE SAVE OF THE READER - a REAL click of the REAL button of the form.
    //
    //   THE BROWSER WOULD BLOCK THIS SAVE
    //     The control of the day is a bad input and the browser refuses to
    //     send the submit of a form that holds a bad input: the app would
    //     never hear of the Save and the test would prove nothing at all.
    //     The test lets the Save go the way the app itself lets it go: the
    //     form is not validated for THIS save.
    //
    //   THE APP IS THE ONE THAT REFUSES
    //     The flag of the day comes from the app alone now: the digit that
    //     was typed fired no event and the browser validated nothing.  The
    //     only thing that may still refuse the Save is the reading of the
    //     LIVE control at the Save - and that is the thing the test is about.
    await k.form.evaluate((form) => {
      const theForm = form as HTMLFormElement;

      theForm.noValidate = true;

      const save = theForm.querySelector<HTMLButtonElement>('button[type="submit"]');

      if (save === null) throw new Error('the form carries no Save button');

      save.click();
    });

    // THE ANSWER OF THE SCREEN COMES - either the write went out (the defect)
    // or the screen refuses the day that was typed in half (the fix).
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

    // NOTHING MAY GO OUT - a day that is typed in half is never a NULL.
    expect(
      writesOf(k.s, k.table).slice(before).length,
      'a day that was typed in half was sent to the database',
    ).toBe(0);

    // AND THE READER MUST BE TOLD WHY NOTHING WAS SAVED.
    const alert = k.form.getByRole('alert');
    await expect(alert.first()).toBeVisible();
    expect((await alert.first().innerText()).trim()).not.toBe('');
  });
}
