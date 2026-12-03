import { describe, expect, it } from 'vitest';

import { messageFor, NO_CHANGE } from '../src/errors';

// ---------------------------------------------------------------------------
// THE REGRESSION OF UI-3 - the wording that UI-3 leans on.
//
// THE ZERO-ROW WORDING
//   A write that changed no row is NOT a success: it says exactly
//   "No change was saved."  UI-3 uses it twice - for a grant that changed no
//   row and for an edit of a closed row in which no field of the business was
//   touched (that one writes NOTHING at all).
//
// THE REFUSAL OF THE SERVER
//   The refusal of the database is shown UNCHANGED - no prefix, no rewording
//   and no change of the case.  The refusals of UI-3 are the refusals of the
//   GIT ('GIT: load value exceeds cover'), the refusal of the lock ('the leg
//   X is delivered and may not be changed by operations') and the refusal of
//   the switch ('the load X is delivered and management may not change it (the
//   switch is off)').
//
// THE ROUNDING OF THE MONEY
//   web/tests/no-js-rounding.test.ts keeps its scan of EVERY file of web/src
//   and its allow-list is still NONE - so the files that UI-3 adds to web/src
//   are watched by it as well.  Nothing of this file changes that test.
//
// THE CONTRACT
//   messageFor(error, rowCount)   the message of the screen
//   NO_CHANGE                     the text of a write that changed no row
// ---------------------------------------------------------------------------

describe('the wording of a write that changed no row', () => {
  it('is exactly "No change was saved."', () => {
    expect(NO_CHANGE).toBe('No change was saved.');
  });

  it('is what the screen says when the write changed no row', () => {
    expect(messageFor(null, 0)).toBe('No change was saved.');
    expect(messageFor(undefined, 0)).toBe('No change was saved.');
  });

  it('is NOT what the screen says when the write changed a row', () => {
    expect(messageFor(null, 1)).toBeNull();
    expect(messageFor(null, undefined)).toBeNull();
  });
});

describe('the refusal of the server', () => {
  it('is shown UNCHANGED', () => {
    expect(messageFor({ message: 'GIT: load value exceeds cover' }, 1)).toBe(
      'GIT: load value exceeds cover',
    );
  });

  it('is shown UNCHANGED when the write changed no row as well', () => {
    expect(messageFor({ message: 'GIT: load value exceeds cover' }, 0)).toBe(
      'GIT: load value exceeds cover',
    );
  });

  it('is shown UNCHANGED when the number of the rows is not known', () => {
    expect(messageFor({ message: 'GIT: load value exceeds cover' }, undefined)).toBe(
      'GIT: load value exceeds cover',
    );
  });

  it('keeps the words of the lock of a closed row', () => {
    expect(
      messageFor({ message: 'the leg X is delivered and may not be changed by operations' }, 0),
    ).toBe('the leg X is delivered and may not be changed by operations');
  });

  it('keeps the words of the switch that is off', () => {
    expect(
      messageFor(
        { message: 'the load X is delivered and management may not change it (the switch is off)' },
        0,
      ),
    ).toBe('the load X is delivered and management may not change it (the switch is off)');
  });

  it('says NOTHING when there is no refusal', () => {
    expect(messageFor(null, undefined)).toBeNull();
  });
});
