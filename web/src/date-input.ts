// ---------------------------------------------------------------------------
// src/date-input.ts - the day of a form and the flag of its bad input.
//
// THE DAY OF A FORM IS A DAY OF THE CALENDAR
//   A day of the form of a truck, of a driver or of a document is a native
//   date control of the browser and its value is either a WHOLE day of the
//   calendar ('YYYY-MM-DD') or NOTHING at all - and there is a third thing
//   that only the browser knows: a day that was TYPED IN HALF.
//
// THE BAD INPUT OF THE BROWSER
//   A native date control whose value was typed in half carries an EMPTY value
//   and a RAISED flag of badInput: the browser itself refuses the day.  The
//   interface asks the control and never guesses.
//
// THE FLAG OF THE BAD INPUT LIVES IN THE DRAFT OF THE FORM
//   The paint of the form builds the control again and the control that comes
//   has NO bad input any more: the only evidence of the day that was typed in
//   half is the flag of the draft - and the flag is what makes a SECOND Save
//   refuse the day again instead of writing a NULL that the reader never
//   asked for.
//
//   Chromium fires NO input event when one segment of a day is typed into an
//   EMPTY control: the value of the control stays '' and only the flag of the
//   browser changes.  The flag is therefore also READ at the Save - before any
//   paint of a refusal - and the reading of the Save is NOT a clear: a Save
//   never throws the flag of a day away.
//
// THE FLAG BELONGS TO THE DAY THAT CARRIES IT
//   A day that was typed in half keeps its flag until THAT day is typed in
//   again - with a whole day, or with an empty field that the reader cleared
//   ON PURPOSE.  The typing of another field, the typing of the other day of
//   the same form, a file that was chosen and a paint of the form never throw
//   it away.
//
//   A WHOLE DAY clears the flag - and it does not matter whether the event
//   that carried it was trusted: the reader wrote a whole day.
//
//   AN EMPTY DAY clears the flag ONLY when the reader cleared it on purpose:
//   the browser says so with a TRUSTED event, or with a CHANGE event that
//   commits an EMPTY control - and a change is the evidence of a clear only
//   when an EMPTY INPUT came first on that SAME control: the input is the
//   writing of the reader and the change is the committing of it.  An input
//   event that a script made and that carries nothing is NOT the evidence of a
//   clear: the control is blank and nobody wrote anything, and a change that
//   comes without that empty input is NOT the evidence either: nothing was
//   written and nothing was cleared.
//
//   ANYTHING ELSE leaves the flag alone: a value that is not a whole day of
//   the calendar, an empty control without the evidence of a clear, a field
//   that is not a day of the form and a day of another form.
//
// THIS MODULE IS PURE
//   It reads no DOM and it writes no DOM: the state of the flag of a day is a
//   function of the flag, of the days of the form, of the field, of the value
//   of the control, of the flag of the browser and of the evidence of a
//   deliberate clear - and nothing else.  The only thing that is remembered
//   between two calls is the memory of the events that it has already read.
//   The web/tests/date-input.test.ts proves the rule without a browser.
// ---------------------------------------------------------------------------

/** The days of the calendar - a day of the office is 'YYYY-MM-DD'. */
const FULL_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The marks of the EMPTY INPUTS that the browser has already given.
 *
 * THE MARK BELONGS TO THE CONTROL THAT CARRIES IT
 *   A control whose value became '' is marked, and the mark is the writing
 *   of the reader that a change commits later on.  The mark of a control is
 *   consumed by the FIRST reading of the change of that control: the
 *   evidence of a clear is used once and once only.
 */
const emptyInputSeen = new WeakSet<object>();

/**
 * The verdicts of the events that have already been read.
 *
 * THE SAME EVENT ASKED TWICE
 *   The function is called by more than one listener for the SAME event and
 *   the answer must be THE SAME ANSWER both times: the verdict of an event
 *   is remembered here, so that the second listener hears what the first one
 *   heard and the mark of the empty input is not spent twice.
 */
const verdicts = new WeakMap<object, boolean>();

/**
 * Whether a day of the form is a day of the calendar.
 *
 * THE DAY THAT WAS TYPED IN HALF
 *   A day that is not a day is refused in front of the reader: a day that was
 *   CLEARED ON PURPOSE is a NULL that the contract of the database allows and
 *   a day that was typed in half is a day that nobody may read.
 *
 * @param value the value of the control of the day
 * @returns true when the value is a day of the calendar
 */
export function isFullDay(value: string): boolean {
  if (FULL_DAY.test(value) !== true) return false;

  const moment = Date.parse(`${value}T00:00:00Z`);

  if (Number.isFinite(moment) !== true) return false;

  return new Date(moment).toISOString().slice(0, 10) === value;
}

/**
 * Whether an event carries the evidence of a DELIBERATE CLEAR.
 *
 * THE EVIDENCE OF A CLEAR
 *   The reader clears a day on purpose and the browser says so: the event of
 *   the browser is TRUSTED, or the browser COMMITS an EMPTY control with a
 *   CHANGE event that follows an EMPTY INPUT of that same control - the
 *   input is the writing and the change is the committing of it.  An input
 *   event that a script made and that carries nothing is NOT the evidence of
 *   anything: the control is blank and nobody wrote anything, and a change
 *   that comes without that empty input is NOT the evidence either.
 *
 * THE SAME ANSWER TWICE
 *   The function is called by more than one listener for the SAME event: the
 *   verdict of an event is remembered and the mark of the empty input is
 *   consumed by the FIRST reading of the change that follows it.
 *
 * @param event the event of the control of a day
 * @returns true when the event carries the evidence of a deliberate clear
 */
export function carriesTheEvidenceOfAClear(event: {
  isTrusted: boolean;
  type: string;
  target?: unknown;
}): boolean {
  // THE TRUSTED EVENT - the reader did it and the browser says so.
  if (event.isTrusted === true) return true;

  const raw: unknown = event;

  // THE EVENT IS NOT AN OBJECT - there is nothing to remember about it.
  if (typeof raw !== 'object' || raw === null) return false;

  // THE SAME EVENT ASKED TWICE - the same answer both times.
  const known = verdicts.get(raw);

  if (known !== undefined) return known;

  const target = event.target;

  // THE EMPTY INPUT - the control was emptied and the browser said so: the
  // mark of the control is raised, and a control that is NOT empty loses the
  // mark that it had.
  if (event.type === 'input') {
    if (typeof target === 'object' && target !== null) {
      const value = (target as { value?: unknown }).value;

      if (value === '') emptyInputSeen.add(target);
      else emptyInputSeen.delete(target);
    }

    verdicts.set(raw, false);

    return false;
  }

  // THE CHANGE - it carries the evidence only when an EMPTY INPUT came
  // first on that SAME control, and the mark is spent here.
  if (event.type === 'change') {
    let verdict = false;

    if (typeof target === 'object' && target !== null) {
      verdict = emptyInputSeen.has(target);
      emptyInputSeen.delete(target);
    }

    verdicts.set(raw, verdict);

    return verdict;
  }

  // ANY OTHER EVENT - it says nothing about a clear.
  verdicts.set(raw, false);

  return false;
}

/**
 * The READING OF THE SAVE - the evidence of the browser about ONE day of a
 * form.
 *
 * THE READING NEVER CLEARS
 *   The value of a control of a day is NOT the writing of the reader: the
 *   browser commits a whole day into a control that goes away and the value
 *   that is left in the DOM is the value of THAT commit.  A reading of the
 *   Save that cleared the flag of a day would defeat the guard of the paint:
 *   the day that was typed in half would be forgotten because the browser put
 *   a whole day into the control on its way out.
 *
 *   Every writing of a whole day is heard by the browser as an event, and the
 *   event clears the flag of that day: the reading of the Save has ONE work to
 *   do - to catch the day that NO event carries, because Chromium fires no
 *   input event when one segment of a day is typed into an EMPTY control.
 *
 * @param flags    the flags of the form
 * @param days     the days of the form
 * @param field    the day that was read
 * @param badInput the flag of the browser of that control
 */
export function captureTheBadInput(
  flags: Set<string>,
  days: readonly string[],
  field: string,
  badInput: boolean,
): void {
  if (days.includes(field) !== true) return;
  if (badInput !== true) return;

  flags.add(field);
}

/**
 * Remembers the flag of the bad input of ONE day of a form.
 *
 * THE FLAG BELONGS TO THE DAY THAT CARRIES IT
 *   A day that was typed in half keeps its flag until THAT day is typed in
 *   again - with a whole day or with an empty field that the reader cleared
 *   on purpose.  The typing of another field and the typing of another day of
 *   the same form never clear it.
 *
 * @param flags    the flags of the form
 * @param days     the days of the form
 * @param field    the field that the event was about
 * @param value    the value of the control of that field
 * @param badInput the flag of the browser of that control
 * @param trusted  whether the event carries the evidence of a deliberate clear
 */
export function rememberTheBadInput(
  flags: Set<string>,
  days: readonly string[],
  field: string,
  value: string,
  badInput: boolean,
  trusted: boolean,
): void {
  if (days.includes(field) !== true) return;

  // THE DAY THAT WAS TYPED IN HALF - the browser says that the value is not a
  // day and the flag of that day is raised.
  if (badInput) {
    flags.add(field);

    return;
  }

  // THE WHOLE DAY - the reader wrote a day of the calendar and the flag of
  // that day goes away - and it goes away whether the event was trusted or
  // not: the day is there.
  if (isFullDay(value)) {
    flags.delete(field);

    return;
  }

  // THE CLEAR THAT THE READER ASKED FOR - the control is empty and the event
  // carries the evidence of a clear: the reader cleared the day on purpose and
  // a deliberate clear is a NULL that he asked for.
  if (value === '' && trusted) {
    flags.delete(field);
  }
}
