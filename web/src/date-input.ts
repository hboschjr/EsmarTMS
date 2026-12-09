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
//   the browser says so with a TRUSTED event and with NOTHING else.  An input
//   event that a script made and that carries nothing is NOT the evidence of a
//   clear, and a change that a script made is NOT the evidence either: the
//   reader of the screen is nobody.
//
//   THE CLEAR OF THE READER WINS OVER THE MARK OF THE BROWSER
//   The clear of the reader arrives at the FIRST segment that was cleared and
//   the browser still says that the day is bad at that moment: the clear of
//   the reader is the evidence and the mark of the browser waits for the Save.
//
// THE CLEARS OF A FORM BELONG TO THE FORM
//   The clear of the reader is remembered by the flags of the form and by the
//   field of that form - and NOT by the control: the paint of the form builds
//   the control again and the clear of the reader survives the control that
//   went away.  A whole day throws the clear of that field away again.
//
//   A BLANK THAT ONLY A SCRIPT MADE NEVER OVERWRITES A STORED DAY
//   A control of a day that held a stored day and that a script emptied is
//   refused at the Save: the reader asked for nothing and the day of the
//   contract is still there.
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
//   between two calls is the memory of the clears of the reader, and it
//   belongs to the flags of the form that carries them.
//   The web/tests/date-input.test.ts proves the rule without a browser.
// ---------------------------------------------------------------------------

/** The days of the calendar - a day of the office is 'YYYY-MM-DD'. */
const FULL_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The CLEARS that the reader asked for, by the flags of the form.
 *
 * THE CLEAR BELONGS TO THE FORM AND TO THE FIELD
 *   The evidence of a clear is remembered by the flags of the form and by the
 *   name of the field - and NOT by the control: the paint of the form builds
 *   the control again and the clear of the reader must survive the control
 *   that went away.  The flags of the form are the key, so the clears of one
 *   form are never the clears of another form.
 */
const trustedClears = new WeakMap<Set<string>, Set<string>>();

/**
 * The clears that the reader asked for in the form of these flags.
 *
 * THE CLEARS ARE MADE ON DEMAND
 *   A form that has never been cleared has no clears yet: the set is made
 *   here and it is remembered for the flags that carry it.
 *
 * @param flags the flags of the form
 * @returns the clears that the reader asked for in that form
 */
export function trustedClearsOf(flags: Set<string>): Set<string> {
  const known = trustedClears.get(flags);

  if (known !== undefined) return known;

  const made = new Set<string>();

  trustedClears.set(flags, made);

  return made;
}

/**
 * Forgets the days of a form: the flags of the days AND the clears of them.
 *
 * THE FORM IS GONE
 *   The form is closed and it is opened again: nothing of the days of the
 *   old form is inherited by the new one - not the refusal of a day that was
 *   typed in half and not the clear that the reader asked for.
 *
 * @param flags the flags of the form
 */
export function forgetTheDaysOfAForm(flags: Set<string>): void {
  flags.clear();
  trustedClearsOf(flags).clear();
}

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

/** A moment of the day - a datetime-local holds 'YYYY-MM-DDTHH:MM'. */
const FULL_MOMENT = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::\d{2})?$/;

/**
 * Whether a value of a control is a WHOLE MOMENT of the calendar.
 *
 * THE MOMENT IS NOT THE DAY
 *   A datetime-local holds a moment of the day and not the day itself: its
 *   value is whole when it is not empty and the browser does not call it bad,
 *   and a moment that the reader typed in full throws the flag of that field
 *   away - and it throws the clear of that field away as well.
 *
 * @param value the value of the control of the moment
 * @returns true when the value is a whole moment of the calendar
 */
function isFullMoment(value: string): boolean {
  const matched = FULL_MOMENT.exec(value);

  if (matched === null) return false;

  const day = matched[1];
  const hours = Number(matched[2]);
  const minutes = Number(matched[3]);

  if (isFullDay(day) !== true) return false;
  if (Number.isFinite(hours) !== true) return false;
  if (Number.isFinite(minutes) !== true) return false;
  if (hours < 0 || hours > 23) return false;
  if (minutes < 0 || minutes > 59) return false;

  return true;
}

/**
 * Whether an event carries the evidence of a DELIBERATE CLEAR.
 *
 * ONLY THE TRUSTED EVENT IS THE EVIDENCE
 *   The reader clears a day on purpose and the browser says so: the event of
 *   the browser is TRUSTED.  That trusted event is the ONLY evidence of a
 *   clear - an input event or a change event that a SCRIPT made is NEVER the
 *   evidence of anything, however empty the control is: a script can empty a
 *   control that holds a stored day, and that emptying says nothing about
 *   the reader.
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

  // THE EVENT OF A SCRIPT - it is never the evidence of a clear.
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
 * THE CLEAR OF THE READER WINS OVER THE MARK OF THE BROWSER
 *   The clear of the reader arrives at the FIRST segment that was cleared and
 *   the browser still says that the day is bad at that moment: the control is
 *   empty and the event is TRUSTED, so the flag of the day goes away and the
 *   clear is remembered for the field of the form.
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

  // THE CLEAR THAT THE READER ASKED FOR - the control is empty and the event
  // carries the evidence of a clear: the reader cleared the day on purpose and
  // a deliberate clear is a NULL that he asked for.  The clear of the reader
  // wins over the mark of the browser and the clear is remembered for the
  // field of THIS form.
  if (value === '' && trusted) {
    flags.delete(field);
    trustedClearsOf(flags).add(field);

    return;
  }

  // THE DAY THAT WAS TYPED IN HALF - the browser says that the value is not a
  // day and the flag of that day is raised.
  if (badInput) {
    flags.add(field);

    return;
  }

  // THE WHOLE DAY - the reader wrote a day of the calendar and the flag of
  // that day goes away - and it goes away whether the event was trusted or
  // not: the day is there.  The clear of that field goes away as well: the
  // field holds a day again and the reader did not clear it.
  if (isFullDay(value)) {
    flags.delete(field);
    trustedClearsOf(flags).delete(field);

    return;
  }

  // THE WHOLE MOMENT - a datetime-local holds a moment of the day and not the
  // day itself: the moment that the reader typed in full throws the flag of
  // that field away and it throws the clear of that field away as well.
  if (isFullMoment(value)) {
    flags.delete(field);
    trustedClearsOf(flags).delete(field);

    return;
  }

  // THE EMPTY CONTROL OF A SCRIPT - nothing was written and nothing was
  // cleared: the flag of the day stays and no clear is remembered.
}

/**
 * Refuses the blanks that ONLY A SCRIPT made over a day that was stored.
 *
 * A BLANK THAT ONLY A SCRIPT MADE NEVER OVERWRITES A STORED DAY
 *   The reader of the screen is nobody: a script may empty the control of a
 *   day that holds a stored day and may save the form, and the day of the
 *   contract would be gone without anybody asking for it.  A blank over a
 *   stored day is therefore REFUSED - and the refusal is the flag of that
 *   day, the very flag that a half typed day raises.
 *
 *   The blank of the reader is NOT refused: the reader asked for it and the
 *   clear of the reader is remembered for that field.
 *
 * @param flags  the flags of the form
 * @param days   the days of the form
 * @param body   the body of the save, as it is about to be written
 * @param stored the days that the form held when it was opened
 * @returns true when at least one blank was refused
 */
export function refuseTheUntrustedBlanks(
  flags: Set<string>,
  days: readonly string[],
  body: Record<string, unknown>,
  stored: Record<string, unknown>,
): boolean {
  const clears = trustedClearsOf(flags);

  let refused = false;

  for (const field of days) {
    // THE FIELD IS NOT IN THE BODY - the save says nothing about that day.
    if (Object.prototype.hasOwnProperty.call(body, field) !== true) continue;

    const value = body[field];

    // THE BODY HOLDS A DAY - there is nothing to refuse.
    if (value !== null && value !== '') continue;

    // THE DAY WAS NEVER STORED - there is nothing to lose.
    const storedValue = stored[field];

    if (typeof storedValue !== 'string') continue;
    if (storedValue === '') continue;

    // THE READER CLEARED THE DAY ON PURPOSE - that blank was asked for.
    if (clears.has(field)) continue;

    flags.add(field);
    refused = true;
  }

  return refused;
}
