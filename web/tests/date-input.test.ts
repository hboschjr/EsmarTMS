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
//   carriesTheEvidenceOfAClear(
//     event: { isTrusted: boolean; type: string; target?: unknown },
//   ) -> boolean
//
//     Whether the event carries the evidence of a DELIBERATE CLEAR.
//
//     ONLY A TRUSTED EVENT CARRIES THE EVIDENCE
//       The reader clears a day on purpose and the browser says so: the
//       event of the browser is TRUSTED and NOTHING else is.  A script may
//       empty a control and may commit it with a change - and the pair of
//       the two events is still the work of the SCRIPT and not the work of
//       the reader: the reader of the screen is nobody.
//
//     THE EVIDENCE IS NOT CARRIED
//       * an untrusted event of any kind - an empty input, a change that
//         commits it, a change that stands alone, an input that carries
//         nothing, an input of a control that is NOT empty;
//       * an event of another kind.
//
//     THE SAME ANSWER TWICE
//       The function is called by more than one listener for the SAME event:
//       the answer is THE SAME ANSWER both times.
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
//       * an EMPTY control with NO bad input and an event that CARRIES THE
//         EVIDENCE OF A CLEAR - the reader cleared the day on purpose.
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

  it('STAYS when the control is empty and the event was NOT trusted', async () => {
    const { rememberTheBadInput } = await moduleOfTheDateInput();

    const flags = new Set<string>(['git_expiry']);

    // AN EMPTY CONTROL AND AN UNTRUSTED EVENT - the reader cleared nothing on
    // purpose, so the flag of the day STAYS and the refusal of the day stays
    // too: only a TRUSTED clear may take the refusal away.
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

describe('the evidence of a deliberate clear', () => {
  it('is CARRIED by a trusted event of any kind', async () => {
    const { carriesTheEvidenceOfAClear } = await moduleOfTheDateInput();

    const event = { isTrusted: true, type: 'input', target: { value: '' } };

    expect(carriesTheEvidenceOfAClear(event)).toBe(true);
  });

  it('is NOT carried by a change that stands alone', async () => {
    const { carriesTheEvidenceOfAClear } = await moduleOfTheDateInput();

    const event = { isTrusted: false, type: 'change', target: { value: '' } };

    expect(carriesTheEvidenceOfAClear(event)).toBe(false);
  });

  it('is NOT carried by a change that commits an empty input of the SAME control', async () => {
    const { carriesTheEvidenceOfAClear } = await moduleOfTheDateInput();

    const target = { value: '' };
    const input = { isTrusted: false, type: 'input', target };
    const change = { isTrusted: false, type: 'change', target };

    expect(carriesTheEvidenceOfAClear(input)).toBe(false);
    expect(carriesTheEvidenceOfAClear(change)).toBe(false);
  });

  it('is NOT carried by a second change of the SAME control', async () => {
    const { carriesTheEvidenceOfAClear } = await moduleOfTheDateInput();

    const target = { value: '' };
    const input = { isTrusted: false, type: 'input', target };
    const change = { isTrusted: false, type: 'change', target };
    const secondChange = { isTrusted: false, type: 'change', target };

    carriesTheEvidenceOfAClear(input);
    carriesTheEvidenceOfAClear(change);

    // THE MARK OF THE EMPTY INPUT IS USED ONCE - the second change commits
    // nothing that was written.
    expect(carriesTheEvidenceOfAClear(secondChange)).toBe(false);
  });

  it('is carried by a change that commits a TRUSTED empty input of the SAME control', async () => {
    const { carriesTheEvidenceOfAClear } = await moduleOfTheDateInput();

    const target = { value: '' };
    const input = { isTrusted: true, type: 'input', target };
    const change = { isTrusted: true, type: 'change', target };

    // ONLY A TRUSTED EVENT CARRIES THE EVIDENCE OF A CLEAR.
    expect(carriesTheEvidenceOfAClear(input)).toBe(true);
    expect(carriesTheEvidenceOfAClear(change)).toBe(true);
  });

  it('is THE SAME ANSWER when the same event is asked twice', async () => {
    const { carriesTheEvidenceOfAClear } = await moduleOfTheDateInput();

    const target = { value: '' };
    const input = { isTrusted: false, type: 'input', target };
    const change = { isTrusted: false, type: 'change', target };

    carriesTheEvidenceOfAClear(input);

    // THE VERDICT OF THE EVENT DOES NOT CHANGE - and the change of an
    // untrusted pair carries nothing at all.
    expect(carriesTheEvidenceOfAClear(change)).toBe(false);
    expect(carriesTheEvidenceOfAClear(change)).toBe(false);
  });

  it('is NOT carried by a change that follows an input that was NOT empty', async () => {
    const { carriesTheEvidenceOfAClear } = await moduleOfTheDateInput();

    const target = { value: '2026-12-20' };
    const input = { isTrusted: false, type: 'input', target };
    const change = { isTrusted: false, type: 'change', target };

    expect(carriesTheEvidenceOfAClear(input)).toBe(false);
    expect(carriesTheEvidenceOfAClear(change)).toBe(false);
  });

  it('is NOT carried by a change of ANOTHER control', async () => {
    const { carriesTheEvidenceOfAClear } = await moduleOfTheDateInput();

    const targetOfTheEmptyInput = { value: '' };
    const targetOfTheChange = { value: '' };
    const input = { isTrusted: false, type: 'input', target: targetOfTheEmptyInput };
    const change = { isTrusted: false, type: 'change', target: targetOfTheChange };

    expect(carriesTheEvidenceOfAClear(input)).toBe(false);
    expect(carriesTheEvidenceOfAClear(change)).toBe(false);
  });

  it('is NOT carried by a script input that carries nothing', async () => {
    const { carriesTheEvidenceOfAClear } = await moduleOfTheDateInput();

    const event = { isTrusted: false, type: 'input' };

    expect(carriesTheEvidenceOfAClear(event)).toBe(false);
  });

  it('is CARRIED by a TRUSTED input of an EMPTY control', async () => {
    const { carriesTheEvidenceOfAClear } = await moduleOfTheDateInput();

    const event = { isTrusted: true, type: 'input', target: { value: '' } };

    expect(carriesTheEvidenceOfAClear(event)).toBe(true);
  });

  it('is CARRIED by a TRUSTED change of an EMPTY control', async () => {
    const { carriesTheEvidenceOfAClear } = await moduleOfTheDateInput();

    const event = { isTrusted: true, type: 'change', target: { value: '' } };

    expect(carriesTheEvidenceOfAClear(event)).toBe(true);
  });

  it('is NOT carried by an UNTRUSTED change that stands alone', async () => {
    const { carriesTheEvidenceOfAClear } = await moduleOfTheDateInput();

    const event = { isTrusted: false, type: 'change', target: { value: '' } };

    expect(carriesTheEvidenceOfAClear(event)).toBe(false);
  });

  it('is NOT carried by an UNTRUSTED empty input that a change commits', async () => {
    const { carriesTheEvidenceOfAClear } = await moduleOfTheDateInput();

    const target = { value: '' };
    const input = { isTrusted: false, type: 'input', target };
    const change = { isTrusted: false, type: 'change', target };

    expect(carriesTheEvidenceOfAClear(input)).toBe(false);
    expect(carriesTheEvidenceOfAClear(change)).toBe(false);
  });

  it('is NOT carried by a change of ANOTHER control after an empty input', async () => {
    const { carriesTheEvidenceOfAClear } = await moduleOfTheDateInput();

    const targetOfTheEmptyInput = { value: '' };
    const targetOfTheChange = { value: '' };
    const input = { isTrusted: false, type: 'input', target: targetOfTheEmptyInput };
    const change = { isTrusted: false, type: 'change', target: targetOfTheChange };

    expect(carriesTheEvidenceOfAClear(input)).toBe(false);
    expect(carriesTheEvidenceOfAClear(change)).toBe(false);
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
