import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';

import {
  freshState,
  insertCallsOf,
  installMock,
  patchCallsOf,
  storageUploadCallsOf,
  type MockState,
} from './support/supabase-mock';
import { signIn } from './support/ui2a';
import {
  driverEditForm,
  openTransporter,
  TRUCK_UI5_ONE,
  truckEditForm,
  TRANSPORTER_UI5_ONE,
  DRIVER_UI5_ONE,
  withUi5Rows,
} from './support/ui5';
import {
  chooseTheFile,
  DOCUMENT_UI6_ONE,
  EXPIRY_REFUSAL,
  openTheSection,
  PDF_OF_UI6,
  theFormOfTheEdit,
  theFormOfTheReplace,
  theRowOfTheDocument,
  withUi6Rows,
} from './support/ui6';
import { clearStoredDateWithKeyboard, switchTab } from './support/redraw';

// ---------------------------------------------------------------------------
// PR24-T1 - THE STORED DATE IS REFUSED WHEN THE FORM HAS AN ID AND NO ROW.
//
// WHAT IS PROVED HERE
//   A form of the edit of a stored day carries the id of the row it edits.
//   That id is the promise of the interface: "this form is about THAT row".
//   The guard of the day of the database compares the blank of the reader
//   with the day of the ROW - and when the row is not there any more, the
//   comparison is not made at all and the blank goes out as a NULL.
//
//   TWO WAYS OF LOSING THE ROW WHILE THE FORM IS OPEN
//     C2  the READ of the UI-6 documents FAILED - the section is painted with
//         no document at all (main.ts:6863) and the form of the open stays on
//         the screen, painted from its own draft;
//     C1  the READ of the UI-5 trucks or drivers ANSWERED WITHOUT THE ROW -
//         the row leaves the table and the form of the open stays on the
//         screen, painted from its own draft.
//
//   THE ATTACK
//     1. the reader drafts a field of the business (so that the form is a
//        real change and the rules of the client are satisfied);
//     2. the row is lost - the read fails (C2) or the read answers without
//        the row (C1);
//     3. the reader empties the day of the row WITHOUT asking for it - the
//        blank of a script, not the clear of the keyboard of the reader;
//     4. the reader presses Save.
//
//   ON THE BASE the guard is skipped (the row is not there) and the write
//   that goes out carries the NULL of a day that the row held.  THE STORED
//   DAY IS LOST WITHOUT ANYBODY ASKING FOR IT.
//
//   WHAT MUST HAPPEN
//     The Save must write NOTHING and the reader must be told why:
//     "Enter the date in full, or clear the field."
//
//   THE CONTROLS (they are green on the base and they stay green)
//     none    the row IS there, the blank of a script is refused and nothing
//             is written;
//     trusted the row is lost (the failed read of C2, the omitted row of C1)
//             and the reader clears the day with HIS OWN KEYBOARD - that clear
//             is a clear that was asked for and it is written: exactly ONE
//             write that carries the NULL.
//
// The Supabase of this test is a FAKE - there is no user, no password and no
// secret in this file.
// ---------------------------------------------------------------------------

test.setTimeout(60_000);

// THE WORDS OF THE REFUSAL OF A DAY - the same words in UI-5 and in UI-6.
const REFUSAL = EXPIRY_REFUSAL;

// THE DAY THAT THE ROW OF THE TESTS HOLDS.
const STORED_EXPIRY_OF_THE_DOCUMENT = '2027-01-01';
const STORED_GIT_OF_THE_TRUCK = '2026-12-10';
const STORED_LICENCE_OF_THE_DRIVER = '2027-06-01';

// ---------------------------------------------------------------------------
// THE ANSWER OF THE SCREEN.
//
// THE ALERT OF THE FORM AND THE ALERT OF THE PAGE
//   The refusal of the day of a form of UI-5 and of UI-6 is painted IN the
//   form (the message of the form), and the failure of a read of a section is
//   painted in the section.  A test that looks at the first alert of the page
//   may look at the wrong one - so the alert of the form is asked for first.
// ---------------------------------------------------------------------------

/**
 * Whether the screen says something - an alert that carries words.
 *
 * @param page the page of the browser
 * @param form the form of the reader
 * @returns true when a word is on the screen
 */
const anAnswerIsOnTheScreen = async (page: Page, form: Locator): Promise<boolean> => {
  const inForm = form.getByRole('alert');

  if ((await inForm.count()) > 0) {
    if ((await inForm.first().innerText()).trim() !== '') return true;
  }

  const onPage = page.getByRole('alert');
  const count = await onPage.count();

  for (let index = 0; index < count; index += 1) {
    const one = onPage.nth(index);

    if (!(await one.isVisible())) continue;
    if ((await one.innerText()).trim() !== '') return true;
  }

  return false;
};

/**
 * The words of the answer of the screen - the alert of the form when the form
 * has one, and the alert of the page when the answer is painted outside of
 * the form.
 *
 * @param page the page of the browser
 * @param form the form of the reader
 * @returns the words of the answer
 */
const theAnswerOfTheScreen = async (page: Page, form: Locator): Promise<string> => {
  const inForm = form.getByRole('alert');

  if ((await inForm.count()) > 0) return (await inForm.first().innerText()).trim();

  const onPage = page.getByRole('alert');

  if ((await onPage.count()) > 0) return (await onPage.first().innerText()).trim();

  return '';
};

/**
 * The Save of the reader and the answer of the screen.
 *
 *   A Save is answered with a write or with a word - and both of them are an
 *   answer.  The test waits for the one of the two that comes.
 *
 * @param page   the page of the browser
 * @param form   the form of the reader
 * @param writes how many writes the table holds now
 * @returns the number of writes when the answer came
 */
const saveAndWaitForTheAnswer = async (
  page: Page,
  form: Locator,
  writes: () => number,
): Promise<number> => {
  await form.getByRole('button', { name: /^save$/i }).click();

  await expect
    .poll(
      async () => {
        if (writes() > 0) return true;

        return anAnswerIsOnTheScreen(page, form);
      },
      {
        timeout: 10_000,
        message: 'the Save of the reader was answered neither with a write nor with a word',
      },
    )
    .toBe(true);

  return writes();
};

// ---------------------------------------------------------------------------
// THE OPENING OF THE FOUR FORMS.
//
// EVERY ONE OF THEM OPENS ON A ROW THAT HOLDS A DAY
// ---------------------------------------------------------------------------

/**
 * Opens the form of the edit of the metadata of the document of the tests.
 *
 * @param context the context of the browser
 * @param page    the page of the browser
 * @returns the state of the fake and the form of the reader
 */
const openTheEditOfTheDocument = async (
  context: BrowserContext,
  page: Page,
): Promise<{ s: MockState; form: Locator }> => {
  const s = withUi6Rows(freshState());
  s.role = 'administration';

  await installMock(context, s);
  await signIn(page);
  await openTheSection(page);

  const onScreen = theRowOfTheDocument(page, PDF_OF_UI6.name);

  await onScreen.getByRole('button', { name: /^edit metadata$/i }).click();

  const form = theFormOfTheEdit(page, DOCUMENT_UI6_ONE.id);

  await expect(form).toBeVisible();

  return { s, form };
};

/**
 * Opens the form of the replacement of the document of the tests.
 *
 * @param context the context of the browser
 * @param page    the page of the browser
 * @returns the state of the fake and the form of the reader
 */
const openTheReplaceOfTheDocument = async (
  context: BrowserContext,
  page: Page,
): Promise<{ s: MockState; form: Locator }> => {
  const s = withUi6Rows(freshState());
  s.role = 'administration';

  await installMock(context, s);
  await signIn(page);
  await openTheSection(page);

  const onScreen = theRowOfTheDocument(page, PDF_OF_UI6.name);

  await onScreen.getByRole('button', { name: /^replace document$/i }).click();

  const form = theFormOfTheReplace(page, DOCUMENT_UI6_ONE.id);

  await expect(form).toBeVisible();

  return { s, form };
};

/**
 * Opens the form of the edit of the truck of the tests.
 *
 * @param context the context of the browser
 * @param page    the page of the browser
 * @returns the state of the fake and the form of the reader
 */
const openTheEditOfTheTruck = async (
  context: BrowserContext,
  page: Page,
): Promise<{ s: MockState; form: Locator }> => {
  const s = withUi5Rows(freshState());
  s.role = 'administration';

  await installMock(context, s);
  await signIn(page);
  await openTransporter(page, TRANSPORTER_UI5_ONE);

  await page
    .getByRole('row')
    .filter({ hasText: 'E2E UI5 TRUCK 01' })
    .getByRole('button', { name: /^edit$/i })
    .click();

  const form = page.locator(truckEditForm(TRUCK_UI5_ONE.id));

  await expect(form).toBeVisible();

  return { s, form };
};

/**
 * Opens the form of the edit of the driver of the tests.
 *
 * @param context the context of the browser
 * @param page    the page of the browser
 * @returns the state of the fake and the form of the reader
 */
const openTheEditOfTheDriver = async (
  context: BrowserContext,
  page: Page,
): Promise<{ s: MockState; form: Locator }> => {
  const s = withUi5Rows(freshState());
  s.role = 'administration';

  await installMock(context, s);
  await signIn(page);
  await openTransporter(page, TRANSPORTER_UI5_ONE);

  await page
    .getByRole('row')
    .filter({ hasText: 'E2E-LIC-UI5-001' })
    .getByRole('button', { name: /^edit$/i })
    .click();

  const form = page.locator(driverEditForm(DRIVER_UI5_ONE.id));

  await expect(form).toBeVisible();

  return { s, form };
};

// ---------------------------------------------------------------------------
// THE TWO WAYS OF LOSING THE ROW.
//
// C2 - THE READ OF THE DOCUMENTS FAILED
//   The read of the section answers with an error, the section is painted
//   with no document at all and the reader is told that the storage of the
//   documents could not be reached.  The form of the open stays on the
//   screen: it is painted from its own draft.
//
// C1 - THE READ ANSWERED WITHOUT THE ROW
//   The row is taken out of the fake and the tab goes away and comes back:
//   the read of the section is current and it answers without the row.  The
//   row leaves the table and the form of the open stays on the screen.
// ---------------------------------------------------------------------------

/**
 * Makes the read of the documents of UI-6 fail and waits for the paint of
 * that failure - the documents of the section are gone from the table.
 *
 * @param s    the state of the fake
 * @param page the page of the browser
 */
const withTheFailedReadOfTheDocuments = async (s: MockState, page: Page): Promise<void> => {
  s.readFailures.compliance_documents = 500;

  await switchTab(page);

  // THE SECTION IS PAINTED WITH NO DOCUMENT - the row of the document left
  // the table and the alert of the failure is on the screen.
  await expect(
    theRowOfTheDocument(page, PDF_OF_UI6.name),
    'the failed read of the documents did not paint the section',
  ).toHaveCount(0);
};

/**
 * Takes the truck out of the fake, lets the read of the section answer
 * without it, and puts it back afterwards.
 *
 *   The row is put back in the fake - and NOT on the screen: the row of the
 *   screen is the row of the LAST read, and that read did not carry it.
 *
 * @param s    the state of the fake
 * @param page the page of the browser
 */
const withTheOmittedTruck = async (s: MockState, page: Page): Promise<void> => {
  const kept = s.vehicles.filter((vehicle) => vehicle.id !== TRUCK_UI5_ONE.id);

  s.vehicles = kept.filter((vehicle) => vehicle.id !== TRUCK_UI5_ONE.id);

  await switchTab(page);

  await expect(
    page.getByRole('row').filter({ hasText: 'E2E UI5 TRUCK 01' }),
    'the read of the trucks did not answer without the row',
  ).toHaveCount(0);

  // THE ROW IS BACK IN THE FAKE - the write of the Save may find it there.
  s.vehicles = [...kept, { ...TRUCK_UI5_ONE }];
};

/**
 * Takes the driver out of the fake, lets the read of the section answer
 * without it, and puts it back afterwards.
 *
 * @param s    the state of the fake
 * @param page the page of the browser
 */
const withTheOmittedDriver = async (s: MockState, page: Page): Promise<void> => {
  const kept = s.drivers.filter((driver) => driver.id !== DRIVER_UI5_ONE.id);

  s.drivers = kept;

  await switchTab(page);

  await expect(
    page.getByRole('row').filter({ hasText: 'E2E-LIC-UI5-001' }),
    'the read of the drivers did not answer without the row',
  ).toHaveCount(0);

  // THE ROW IS BACK IN THE FAKE - the write of the Save may find it there.
  s.drivers = [...kept, { ...DRIVER_UI5_ONE }];
};

// ---------------------------------------------------------------------------
// C2 - THE EDIT OF THE METADATA OF A DOCUMENT WHOSE READ FAILED.
// ---------------------------------------------------------------------------

test('PR24-A C2-edit: a failed read of the documents leaves the edit with an id and no stored row - an untrusted blank of the expiry writes nothing', async ({
  context,
  page,
}) => {
  const { s, form } = await openTheEditOfTheDocument(context, page);

  // THE DRAFT OF THE READER - a field of the business, so that the Save is a
  // real change and the rules of the client are satisfied.
  await form.locator('[name="document_type"]').fill('E2E PR24 C2 type');

  // THE ROW IS LOST - the read of the documents fails and the section is
  // painted with no document at all.
  await withTheFailedReadOfTheDocuments(s, page);

  // THE FORM OF THE OPEN IS STILL THERE AND IT STILL SHOWS THE DAY OF THE
  // ROW - the reader sees a day that the row holds and the row is not there.
  await expect(form).toBeVisible();
  await expect(form.locator('[name="expiry_date"]')).toHaveValue(STORED_EXPIRY_OF_THE_DOCUMENT);

  // THE BLANK OF A SCRIPT - the reader did NOT ask for the loss of the day.
  await form.locator('[name="expiry_date"]').fill('');

  const before = patchCallsOf(s, 'compliance_documents').length;

  await saveAndWaitForTheAnswer(page, form, () => patchCallsOf(s, 'compliance_documents').length);

  const sent = patchCallsOf(s, 'compliance_documents').slice(before);

  expect(
    sent.filter((call) => (call.body as Record<string, unknown>).expiry_date === null).length,
    'a NULL went out over the day of the row',
  ).toBe(0);

  expect(
    sent.length,
    'a write went out although the stored row of the form was not there any more',
  ).toBe(0);

  // AND THE READER MUST BE TOLD WHY NOTHING WAS SAVED.
  expect(
    await theAnswerOfTheScreen(page, form),
    'the reader was NOT told why nothing was saved',
  ).toBe(REFUSAL);
});

test('PR24-A C2-edit-none: the stored row is on the screen - an untrusted blank of the expiry is refused and nothing is written', async ({
  context,
  page,
}) => {
  const { s, form } = await openTheEditOfTheDocument(context, page);

  await form.locator('[name="document_type"]').fill('E2E PR24 C2 type');

  // THE DAY IS EMPTIED ON PURPOSE - no digit, no half day, no keyboard.
  await form.locator('[name="expiry_date"]').fill('');

  const before = patchCallsOf(s, 'compliance_documents').length;

  await saveAndWaitForTheAnswer(page, form, () => patchCallsOf(s, 'compliance_documents').length);

  expect(
    patchCallsOf(s, 'compliance_documents').slice(before).length,
    'the blank of a script wrote over the day of the row',
  ).toBe(0);

  expect(
    await theAnswerOfTheScreen(page, form),
    'the reader was NOT told why nothing was saved',
  ).toBe(REFUSAL);
});

test('PR24-A C2-edit-trusted: after the failed read the trusted clear of the expiry still saves the NULL', async ({
  context,
  page,
}) => {
  const { s, form } = await openTheEditOfTheDocument(context, page);

  await form.locator('[name="document_type"]').fill('E2E PR24 C2 type');

  await withTheFailedReadOfTheDocuments(s, page);

  await expect(form).toBeVisible();

  // THE CLEAR OF THE READER - the keyboard of the reader, and not a script.
  const day = form.locator('[name="expiry_date"]');

  await expect(day).toHaveValue(STORED_EXPIRY_OF_THE_DOCUMENT);

  await clearStoredDateWithKeyboard(page, day);

  const before = patchCallsOf(s, 'compliance_documents').length;

  await saveAndWaitForTheAnswer(page, form, () => patchCallsOf(s, 'compliance_documents').length);

  const sent = patchCallsOf(s, 'compliance_documents').slice(before);

  expect(
    sent.length,
    'the deliberate clear of the reader was not saved at all',
  ).toBe(1);

  expect(
    (sent[0].body as Record<string, unknown>).expiry_date,
    'the deliberate clear of the reader did not save the NULL',
  ).toBeNull();
});

// ---------------------------------------------------------------------------
// C2 - THE REPLACEMENT OF A DOCUMENT WHOSE READ FAILED.
// ---------------------------------------------------------------------------

test('PR24-A C2-replace: a failed read of the documents leaves the replacement with an id and no stored row - an untrusted blank of the expiry writes nothing', async ({
  context,
  page,
}) => {
  const { s, form } = await openTheReplaceOfTheDocument(context, page);

  // THE DRAFT OF THE READER - the type of the document and the file of the
  // replacement: the form is a real change.
  await form.locator('[name="document_type"]').fill('E2E PR24 C2 replacement');
  await chooseTheFile(form, PDF_OF_UI6);

  // THE ROW IS LOST - the read of the documents fails.
  await withTheFailedReadOfTheDocuments(s, page);

  await expect(form).toBeVisible();
  await expect(form.locator('[name="expiry_date"]')).toHaveValue(STORED_EXPIRY_OF_THE_DOCUMENT);

  // THE BLANK OF A SCRIPT - the reader did NOT ask for the loss of the day.
  await form.locator('[name="expiry_date"]').fill('');

  const before = insertCallsOf(s, 'compliance_documents').length;
  const uploads = storageUploadCallsOf(s).length;

  await saveAndWaitForTheAnswer(
    page,
    form,
    () => insertCallsOf(s, 'compliance_documents').length,
  );

  const sent = insertCallsOf(s, 'compliance_documents').slice(before);

  expect(
    sent.filter((call) => (call.body as Record<string, unknown>).expiry_date === null).length,
    'a NULL went out over the day of the row',
  ).toBe(0);

  expect(
    sent.length,
    'the replacement was written although the stored row of the form was not there any more',
  ).toBe(0);

  expect(
    storageUploadCallsOf(s).length - uploads,
    'the object of the replacement was uploaded although the day was refused',
  ).toBe(0);

  // AND THE READER MUST BE TOLD WHY NOTHING WAS SAVED.
  expect(
    await theAnswerOfTheScreen(page, form),
    'the reader was NOT told why nothing was saved',
  ).toBe(REFUSAL);
});

test('PR24-A C2-replace-none: the stored row is on the screen - an untrusted blank of the expiry is refused and nothing is written', async ({
  context,
  page,
}) => {
  const { s, form } = await openTheReplaceOfTheDocument(context, page);

  await form.locator('[name="document_type"]').fill('E2E PR24 C2 replacement');
  await chooseTheFile(form, PDF_OF_UI6);

  await form.locator('[name="expiry_date"]').fill('');

  const before = insertCallsOf(s, 'compliance_documents').length;
  const uploads = storageUploadCallsOf(s).length;

  await saveAndWaitForTheAnswer(
    page,
    form,
    () => insertCallsOf(s, 'compliance_documents').length,
  );

  expect(
    insertCallsOf(s, 'compliance_documents').slice(before).length,
    'the blank of a script wrote a new document over the day of the row',
  ).toBe(0);

  expect(
    storageUploadCallsOf(s).length - uploads,
    'the object of the replacement was uploaded although the day was refused',
  ).toBe(0);

  expect(
    await theAnswerOfTheScreen(page, form),
    'the reader was NOT told why nothing was saved',
  ).toBe(REFUSAL);
});

test('PR24-A C2-replace-trusted: after the failed read the trusted clear of the expiry still saves the NULL', async ({
  context,
  page,
}) => {
  const { s, form } = await openTheReplaceOfTheDocument(context, page);

  await form.locator('[name="document_type"]').fill('E2E PR24 C2 replacement');
  await chooseTheFile(form, PDF_OF_UI6);

  await withTheFailedReadOfTheDocuments(s, page);

  await expect(form).toBeVisible();

  // THE CLEAR OF THE READER - the keyboard of the reader, and not a script.
  const day = form.locator('[name="expiry_date"]');

  await expect(day).toHaveValue(STORED_EXPIRY_OF_THE_DOCUMENT);

  await clearStoredDateWithKeyboard(page, day);

  const before = insertCallsOf(s, 'compliance_documents').length;

  await saveAndWaitForTheAnswer(
    page,
    form,
    () => insertCallsOf(s, 'compliance_documents').length,
  );

  const sent = insertCallsOf(s, 'compliance_documents').slice(before);

  expect(
    sent.length,
    'the deliberate clear of the reader was not saved at all',
  ).toBe(1);

  expect(
    (sent[0].body as Record<string, unknown>).expiry_date,
    'the deliberate clear of the reader did not save the NULL',
  ).toBeNull();
});

// ---------------------------------------------------------------------------
// C1 - THE EDIT OF A TRUCK WHOSE READ ANSWERED WITHOUT THE ROW.
// ---------------------------------------------------------------------------

test('PR24-A C1-truck: a read of the trucks that omits the row leaves the edit with an id and no stored row - an untrusted blank of the GIT expiry writes nothing', async ({
  context,
  page,
}) => {
  const { s, form } = await openTheEditOfTheTruck(context, page);

  // THE DRAFT OF THE READER - the registration of the truck, so that the Save
  // is a real change and the rules of the client are satisfied.
  await form.locator('[name="registration"]').fill('E2E PR24 REG A');

  // THE ROW IS LOST - the read of the trucks answers without the row.
  await withTheOmittedTruck(s, page);

  await expect(form).toBeVisible();
  await expect(form.locator('[name="git_expiry"]')).toHaveValue(STORED_GIT_OF_THE_TRUCK);

  // THE BLANK OF A SCRIPT - the reader did NOT ask for the loss of the day.
  await form.locator('[name="git_expiry"]').fill('');

  const before = patchCallsOf(s, 'transporter_vehicles').length;

  await saveAndWaitForTheAnswer(page, form, () => patchCallsOf(s, 'transporter_vehicles').length);

  const sent = patchCallsOf(s, 'transporter_vehicles').slice(before);

  expect(
    sent.filter((call) => (call.body as Record<string, unknown>).git_expiry === null).length,
    'a NULL went out over the day of the row',
  ).toBe(0);

  expect(
    sent.length,
    'a write went out although the stored row of the form was not there any more',
  ).toBe(0);

  // AND THE READER MUST BE TOLD WHY NOTHING WAS SAVED.
  expect(
    await theAnswerOfTheScreen(page, form),
    'the reader was NOT told why nothing was saved',
  ).toBe(REFUSAL);
});

test('PR24-A C1-truck-none: the stored row is on the screen - an untrusted blank of the GIT expiry is refused and nothing is written', async ({
  context,
  page,
}) => {
  const { s, form } = await openTheEditOfTheTruck(context, page);

  await form.locator('[name="registration"]').fill('E2E PR24 REG A');

  await form.locator('[name="git_expiry"]').fill('');

  const before = patchCallsOf(s, 'transporter_vehicles').length;

  await saveAndWaitForTheAnswer(page, form, () => patchCallsOf(s, 'transporter_vehicles').length);

  expect(
    patchCallsOf(s, 'transporter_vehicles').slice(before).length,
    'the blank of a script wrote over the day of the row',
  ).toBe(0);

  expect(
    await theAnswerOfTheScreen(page, form),
    'the reader was NOT told why nothing was saved',
  ).toBe(REFUSAL);
});

test('PR24-A C1-truck-trusted: after the read that omitted the row the trusted clear of the GIT expiry still saves the NULL', async ({
  context,
  page,
}) => {
  const { s, form } = await openTheEditOfTheTruck(context, page);

  await form.locator('[name="registration"]').fill('E2E PR24 REG A');

  await withTheOmittedTruck(s, page);

  await expect(form).toBeVisible();

  // THE CLEAR OF THE READER - the keyboard of the reader, and not a script.
  const day = form.locator('[name="git_expiry"]');

  await expect(day).toHaveValue(STORED_GIT_OF_THE_TRUCK);

  await clearStoredDateWithKeyboard(page, day);

  const before = patchCallsOf(s, 'transporter_vehicles').length;

  await saveAndWaitForTheAnswer(page, form, () => patchCallsOf(s, 'transporter_vehicles').length);

  const sent = patchCallsOf(s, 'transporter_vehicles').slice(before);

  expect(
    sent.length,
    'the deliberate clear of the reader was not saved at all',
  ).toBe(1);

  expect(
    (sent[0].body as Record<string, unknown>).git_expiry,
    'the deliberate clear of the reader did not save the NULL',
  ).toBeNull();
});

// ---------------------------------------------------------------------------
// C1 - THE EDIT OF A DRIVER WHOSE READ ANSWERED WITHOUT THE ROW.
// ---------------------------------------------------------------------------

test('PR24-A C1-driver: a read of the drivers that omits the row leaves the edit with an id and no stored row - an untrusted blank of the licence expiry writes nothing', async ({
  context,
  page,
}) => {
  const { s, form } = await openTheEditOfTheDriver(context, page);

  // THE DRAFT OF THE READER - the phone of the driver, so that the Save is a
  // real change and the rules of the client are satisfied.
  await form.locator('[name="phone"]').fill('0800001234');

  // THE ROW IS LOST - the read of the drivers answers without the row.
  await withTheOmittedDriver(s, page);

  await expect(form).toBeVisible();
  await expect(form.locator('[name="licence_expiry"]')).toHaveValue(STORED_LICENCE_OF_THE_DRIVER);

  // THE BLANK OF A SCRIPT - the reader did NOT ask for the loss of the day.
  await form.locator('[name="licence_expiry"]').fill('');

  const before = patchCallsOf(s, 'transporter_drivers').length;

  await saveAndWaitForTheAnswer(page, form, () => patchCallsOf(s, 'transporter_drivers').length);

  const sent = patchCallsOf(s, 'transporter_drivers').slice(before);

  expect(
    sent.filter((call) => (call.body as Record<string, unknown>).licence_expiry === null).length,
    'a NULL went out over the day of the row',
  ).toBe(0);

  expect(
    sent.length,
    'a write went out although the stored row of the form was not there any more',
  ).toBe(0);

  // AND THE READER MUST BE TOLD WHY NOTHING WAS SAVED.
  expect(
    await theAnswerOfTheScreen(page, form),
    'the reader was NOT told why nothing was saved',
  ).toBe(REFUSAL);
});

test('PR24-A C1-driver-none: the stored row is on the screen - an untrusted blank of the licence expiry is refused and nothing is written', async ({
  context,
  page,
}) => {
  const { s, form } = await openTheEditOfTheDriver(context, page);

  await form.locator('[name="phone"]').fill('0800001234');

  await form.locator('[name="licence_expiry"]').fill('');

  const before = patchCallsOf(s, 'transporter_drivers').length;

  await saveAndWaitForTheAnswer(page, form, () => patchCallsOf(s, 'transporter_drivers').length);

  expect(
    patchCallsOf(s, 'transporter_drivers').slice(before).length,
    'the blank of a script wrote over the day of the row',
  ).toBe(0);

  expect(
    await theAnswerOfTheScreen(page, form),
    'the reader was NOT told why nothing was saved',
  ).toBe(REFUSAL);
});

test('PR24-A C1-driver-trusted: after the read that omitted the row the trusted clear of the licence expiry still saves the NULL', async ({
  context,
  page,
}) => {
  const { s, form } = await openTheEditOfTheDriver(context, page);

  await form.locator('[name="phone"]').fill('0800001234');

  await withTheOmittedDriver(s, page);

  await expect(form).toBeVisible();

  // THE CLEAR OF THE READER - the keyboard of the reader, and not a script.
  const day = form.locator('[name="licence_expiry"]');

  await expect(day).toHaveValue(STORED_LICENCE_OF_THE_DRIVER);

  await clearStoredDateWithKeyboard(page, day);

  const before = patchCallsOf(s, 'transporter_drivers').length;

  await saveAndWaitForTheAnswer(page, form, () => patchCallsOf(s, 'transporter_drivers').length);

  const sent = patchCallsOf(s, 'transporter_drivers').slice(before);

  expect(
    sent.length,
    'the deliberate clear of the reader was not saved at all',
  ).toBe(1);

  expect(
    (sent[0].body as Record<string, unknown>).licence_expiry,
    'the deliberate clear of the reader did not save the NULL',
  ).toBeNull();
});
