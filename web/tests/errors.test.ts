import { describe, expect, it } from 'vitest';

import { messageFor } from '../src/errors';

// The refusals of the database, exactly as the migrations write them.  The
// interface shows them UNCHANGED - no prefix, no rewording, no translation.
const GIT_COVER = 'GIT: load value exceeds cover';
const GIT_EXPIRED = 'GIT: policy expired';
const GIT_MISSING_POLICY = 'GIT: missing policy';
const LEG_LOCKED = 'the leg 20000000-0000-4000-8000-000000000020 is delivered and may not be reopened';

describe('messageFor - the refusal of the server', () => {
  it('returns the message of the server unchanged', () => {
    expect(messageFor({ message: GIT_COVER }, 0)).toBe(GIT_COVER);
  });

  it('returns an expired policy unchanged', () => {
    expect(messageFor({ message: GIT_EXPIRED }, 0)).toBe(GIT_EXPIRED);
  });

  it('returns a missing policy unchanged', () => {
    expect(messageFor({ message: GIT_MISSING_POLICY }, 0)).toBe(GIT_MISSING_POLICY);
  });

  it('returns the lock of a closed leg unchanged', () => {
    expect(messageFor({ message: LEG_LOCKED }, 0)).toBe(LEG_LOCKED);
  });

  it('does not add a prefix to the message', () => {
    const message = messageFor({ message: GIT_COVER }, 0);

    expect(message?.startsWith('Error')).toBe(false);
    expect(message).toBe(GIT_COVER);
  });

  it('does not change the case or the punctuation of the message', () => {
    const message = messageFor({ message: GIT_COVER }, 0);

    expect(message).toBe(GIT_COVER);
    expect(message?.toUpperCase()).not.toBe(GIT_COVER);
  });

  it('shows the refusal of the server even when no row changed', () => {
    expect(messageFor({ message: GIT_COVER }, 0)).toBe(GIT_COVER);
  });
});

describe('messageFor - the write that changed nothing', () => {
  it('says exactly "No change was saved." when no row changed', () => {
    expect(messageFor(null, 0)).toBe('No change was saved.');
  });

  it('says exactly "No change was saved." when the error is missing', () => {
    expect(messageFor(undefined, 0)).toBe('No change was saved.');
  });
});

describe('messageFor - the write that worked', () => {
  it('says nothing when a row changed', () => {
    expect(messageFor(null, 1)).toBeNull();
  });

  it('says nothing when more than one row changed', () => {
    expect(messageFor(null, 3)).toBeNull();
  });

  it('says nothing when there is no error and the row count is unknown', () => {
    expect(messageFor(null, undefined)).toBeNull();
  });
});
