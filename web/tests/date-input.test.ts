import { describe, expect, it } from 'vitest';

// ---------------------------------------------------------------------------
// THE STATE OF THE FLAG OF THE BAD INPUT OF A DAY (PR21, MF-1).
//
// THE CONTRACT - THE MODULE OF THE DAYS (web/src/date-input.ts)
//
//   isFullDay(value: string) -> boolean
//
//     Whether the value of a control of a day is a WHOLE day of the calendar:
//     the text is 'YYYY-MM-DD' and the day is a day that the calendar knows.
//     The predicate is the one of web/src/main.ts, moved and NOT changed.
//
//   rememberTheBadInput(
//     flags: Set<string>,
//     days: readonly string[],
//     field: string,
//     value: string,
//     badInput: boolean,
//     trusted: boolean,
//   ) -> void
//
//     The state of the flag of ONE day of ONE form.
//
//     THE FLAG IS ADDED
//       A day whose control has the bad input of the browser is a day that
//       was typed in half: the flag of that day is added.
//
//     THE FLAG IS DELETED - AND ONLY THEN
//       * a COMPLETE day of the calendar with NO bad input - and it does not
//         matter whether the event that carried it was trusted: the reader
//         wrote a whole day;
//       * an EMPTY control with NO bad input and a TRUSTED event - the
//         reader cleared the day on purpose.
//
//     THE FLAG STAYS
//       * an empty control with NO bad input and an event that was NOT
//         trusted: nothing was written and nothing was cleared;
//       * a value that is not a whole day of the calendar;
//       * a field that is not a day of the form and a day of another form.
//
// THE RED OF THIS FILE
//   The module of the days does not exist at the head of the branch: the load
//   of it fails and every test of this file fails with it.
//
// THE ADDRESS OF THE MODULE
//   The address is a NAME and not a literal: the module is loaded WHEN A TEST
//   NEEDS IT, so that a module that is not there fails the test that wanted
//   it.
// ---------------------------------------------------------------------------

/** The type of the module of the days. */
type DateInputModule = typeof import('../src/date-input');

/**
 * The address of the module of the days.
 *
 * The address is a NAME and not a literal: the module is loaded WHEN A TEST
 * NEEDS IT, so that a module that is not there fails the test that wanted it.
 */
const SPECIFIER_OF_THE_DATE_INPUT = '../src/date-input';

/**
 * The module of the days.
 *
 * @returns the module of the days
 */
async function moduleOfTheDateInput(): Promise<DateInputModule> {
  return import(/* @vite-ignore */ SPECIFIER_OF_THE_DATE_INPUT) as Promise<DateInputModule>;
}

/** The days of the form of a truck. */
const DAYS_OF_A_TRUCK = ['git_expiry', 'git_contingent_expiry'] as const;

/** The days of the form of a driver. */
const DAYS_OF_A_DRIVER = ['licence_expiry'] as const;

describe('the flag of the bad input of a day', () => {
  it('is ADDED when the control of the day has the bad input of the browser', async () => {
    const { rememberTheBadInput } = await moduleOfTheDateInput();

    const flags = new Set<string>();

    rememberTheBadInput(flags, DAYS_OF_A_TRUCK, 'git_expiry', '', true, true);

    expect([...flags]).toEqual(['git_expiry']);
  });

  it('is ADDED when the control of the day has the bad input and the event was NOT trusted', async () => {
    const { rememberTheBadInput } = await moduleOfTheDateInput();

    const flags = new Set<string>();

    rememberTheBadInput(flags, DAYS_OF_A_DRIVER, 'licence_expiry', '', true, false);

    expect([...flags]).toEqual(['licence_expiry']);
  });

  it('STAYS when an empty control reports an event that was NOT trusted', async () => {
    const { rememberTheBadInput } = await moduleOfTheDateInput();

    const flags = new Set<string>(['git_expiry']);

    rememberTheBadInput(flags, DAYS_OF_A_TRUCK, 'git_expiry', '', false, false);

    expect([...flags]).toEqual(['git_expiry']);
  });

  it('STAYS when the value of the control is not a whole day', async () => {
    const { rememberTheBadInput } = await moduleOfTheDateInput();

    const flags = new Set<string>(['git_expiry']);

    rememberTheBadInput(flags, DAYS_OF_A_TRUCK, 'git_expiry', '2026-1', false, true);

    expect([...flags]).toEqual(['git_expiry']);
  });

  it('STAYS when the day is a day of the calendar that does not exist', async () => {
    const { rememberTheBadInput } = await moduleOfTheDateInput();

    const flags = new Set<string>(['git_expiry']);

    rememberTheBadInput(flags, DAYS_OF_A_TRUCK, 'git_expiry', '2026-02-30', false, true);

    expect([...flags]).toEqual(['git_expiry']);
  });

  it('STAYS when the field is not a day of the form', async () => {
    const { rememberTheBadInput } = await moduleOfTheDateInput();

    const flags = new Set<string>(['git_expiry']);

    rememberTheBadInput(flags, DAYS_OF_A_TRUCK, 'git_insurer', '', false, true);

    expect([...flags]).toEqual(['git_expiry']);
  });

  it('STAYS when the field is the OTHER day of the form', async () => {
    const { rememberTheBadInput } = await moduleOfTheDateInput();

    const flags = new Set<string>(['git_expiry']);

    rememberTheBadInput(flags, DAYS_OF_A_TRUCK, 'git_contingent_expiry', '', false, true);

    expect([...flags]).toEqual(['git_expiry']);
  });

  it('is DELETED when the reader wrote a whole day of the calendar', async () => {
    const { rememberTheBadInput } = await moduleOfTheDateInput();

    const flags = new Set<string>(['git_expiry']);

    rememberTheBadInput(flags, DAYS_OF_A_TRUCK, 'git_expiry', '2026-12-20', false, true);

    expect([...flags]).toEqual([]);
  });

  it('is DELETED when the reader wrote a whole day and the event was NOT trusted', async () => {
    const { rememberTheBadInput } = await moduleOfTheDateInput();

    const flags = new Set<string>(['git_expiry']);

    rememberTheBadInput(flags, DAYS_OF_A_TRUCK, 'git_expiry', '2026-12-20', false, false);

    expect([...flags]).toEqual([]);
  });

  it('is DELETED when the reader cleared the day on purpose', async () => {
    const { rememberTheBadInput } = await moduleOfTheDateInput();

    const flags = new Set<string>(['git_expiry']);

    rememberTheBadInput(flags, DAYS_OF_A_TRUCK, 'git_expiry', '', false, true);

    expect([...flags]).toEqual([]);
  });

  it('is NOT deleted by the capture of a Save that is not a deliberate clear', async () => {
    const { rememberTheBadInput } = await moduleOfTheDateInput();

    const flags = new Set<string>(['git_expiry']);

    // THE CAPTURE OF THE SAVE - the control of the day is empty and the
    // capture is NOT a deliberate clear of the reader.
    rememberTheBadInput(flags, DAYS_OF_A_TRUCK, 'git_expiry', '', false, false);

    expect([...flags]).toEqual(['git_expiry']);
  });

  it('is ADDED by the capture of a Save that reads the bad input of the control', async () => {
    const { rememberTheBadInput } = await moduleOfTheDateInput();

    const flags = new Set<string>();

    // THE CAPTURE OF THE SAVE - the control of the day is empty and the
    // browser says that it has the bad input.
    rememberTheBadInput(flags, DAYS_OF_A_TRUCK, 'git_expiry', '', true, false);

    expect([...flags]).toEqual(['git_expiry']);
  });
});

describe('the whole day of the calendar', () => {
  it('is the day of the calendar', async () => {
    const { isFullDay } = await moduleOfTheDateInput();

    expect(isFullDay('2026-12-20')).toBe(true);
    expect(isFullDay('2026-02-28')).toBe(true);
  });

  it('is NOT an empty value and NOT a half of a day', async () => {
    const { isFullDay } = await moduleOfTheDateInput();

    expect(isFullDay('')).toBe(false);
    expect(isFullDay('2026-12')).toBe(false);
    expect(isFullDay('2026-12-2')).toBe(false);
    expect(isFullDay('20-12-2026')).toBe(false);
  });

  it('is NOT a day of the calendar that does not exist', async () => {
    const { isFullDay } = await moduleOfTheDateInput();

    expect(isFullDay('2026-02-30')).toBe(false);
    expect(isFullDay('2026-13-01')).toBe(false);
    expect(isFullDay('2025-02-29')).toBe(false);
  });
});
