import { describe, expect, it } from 'vitest';

// ---------------------------------------------------------------------------
// THE WINDOW OF THE GIT OF THE NEXT THIRTY DAYS (UI-5).
//
// THE CONTRACT - THE MODULE OF THE TRANSPORTERS (web/src/transporters.ts)
//
//   gitExpiryWindow(now: Date) -> { from: string; to: string }
//
//   THE WINDOW
//     Let D be the calendar day of the instant in AFRICA/JOHANNESBURG.  The
//     window holds the rows of the trucks whose git_expiry is from D to D + 30
//     calendar days - and BOTH ends are INCLUDED.  There are thirty-one days
//     in the window: today, tomorrow and the thirtieth day.
//
//   THE DAYS ARE SAST AND NOT THE DAYS OF THE BROWSER
//     The day is derived from the instant with Intl.DateTimeFormat and the
//     time zone 'Africa/Johannesburg' - the browser of the reader may sit in
//     any time zone and the window does not move.  The thirty days are added
//     with an explicit calendar arithmetic and not with the milliseconds of a
//     day: the day of the year and the year are the calendar of SAST.
//
//   THE SERVER DOES NOT CHOOSE "TODAY"
//     There is no server endpoint and there is no migration: the two ISO
//     days go to PostgREST as the filters gte and lte, and Postgres compares
//     the dates that the browser supplied.
//
// THE RED OF THIS FILE
//   The module of the transporters does not exist at the head of the branch:
//   the load of it fails and every test of this file fails with it.
// ---------------------------------------------------------------------------

/** The type of the module of the transporters. */
type TransportersModule = typeof import('../src/transporters');

/**
 * The address of the module of the transporters.
 *
 * The address is a NAME and not a literal: the module is loaded WHEN A TEST
 * NEEDS IT, so that a module that is not there fails the test that wanted it.
 */
const SPECIFIER_OF_THE_TRANSPORTERS = '../src/transporters';

/**
 * The module of the transporters.
 *
 * @returns the module of the transporters
 */
async function moduleOfTheTransporters(): Promise<TransportersModule> {
  return import(/* @vite-ignore */ SPECIFIER_OF_THE_TRANSPORTERS) as Promise<TransportersModule>;
}

/**
 * The window of the given instant.
 *
 * @param instant the instant - an ISO string of the UTC
 * @returns the window - the first and the last day of it
 */
async function windowOf(instant: string): Promise<{ from: string; to: string }> {
  const transporters = await moduleOfTheTransporters();

  return transporters.gitExpiryWindow(new Date(instant));
}

// ---------------------------------------------------------------------------
// THE MOMENT THAT THE PLAN NAMES
// ---------------------------------------------------------------------------

describe('the window of the GIT of the next thirty days', () => {
  it('reads the day of SAST and not the day of the browser', async () => {
    expect(await windowOf('2026-12-03T22:30:00Z')).toEqual({
      from: '2026-12-04',
      to: '2027-01-03',
    });
  });

  it('holds the thirtieth day and not the thirty-first', async () => {
    const window = await windowOf('2026-12-03T22:30:00Z');

    expect(window.to).toBe('2027-01-03');
    expect(window.from).not.toBe('2026-12-05');
  });

  it('holds today and the thirtieth day of the window', async () => {
    const window = await windowOf('2026-12-03T22:30:00Z');

    const days = daysBetween(window.from, window.to);

    expect(days).toBe(30);
  });
});

// ---------------------------------------------------------------------------
// THE MIDNIGHT OF SAST
// ---------------------------------------------------------------------------

describe('the midnight of SAST', () => {
  it('takes the day BEFORE when the instant is one minute before the midnight of SAST', async () => {
    expect(await windowOf('2026-12-03T21:59:00Z')).toEqual({
      from: '2026-12-03',
      to: '2027-01-02',
    });
  });

  it('takes the day of the date when the instant is AT the midnight of SAST', async () => {
    expect(await windowOf('2026-12-03T22:00:00Z')).toEqual({
      from: '2026-12-04',
      to: '2027-01-03',
    });
  });

  it('takes the day of the date when the instant is in the middle of SAST', async () => {
    expect(await windowOf('2026-12-04T12:00:00Z')).toEqual({
      from: '2026-12-04',
      to: '2027-01-03',
    });
  });
});

// ---------------------------------------------------------------------------
// THE EDGES OF THE CALENDAR
// ---------------------------------------------------------------------------

describe('the edges of the calendar', () => {
  it('crosses the end of a month', async () => {
    expect(await windowOf('2026-01-15T08:00:00Z')).toEqual({
      from: '2026-01-15',
      to: '2026-02-14',
    });
  });

  it('crosses the end of a year', async () => {
    expect(await windowOf('2026-12-20T08:00:00Z')).toEqual({
      from: '2026-12-20',
      to: '2027-01-19',
    });
  });

  it('crosses the end of a year that holds a thirtieth of February', async () => {
    expect(await windowOf('2026-01-31T08:00:00Z')).toEqual({
      from: '2026-01-31',
      to: '2026-03-02',
    });
  });

  it('counts the leap day of February of a leap year', async () => {
    expect(await windowOf('2024-02-01T08:00:00Z')).toEqual({
      from: '2024-02-01',
      to: '2024-03-02',
    });
  });

  it('does NOT count the leap day of February of a common year', async () => {
    expect(await windowOf('2025-02-01T08:00:00Z')).toEqual({
      from: '2025-02-01',
      to: '2025-03-03',
    });
  });

  it('holds the leap day itself', async () => {
    expect(await windowOf('2024-02-29T08:00:00Z')).toEqual({
      from: '2024-02-29',
      to: '2024-03-30',
    });
  });
});

// ---------------------------------------------------------------------------
// THE BROWSER OF ANOTHER TIME ZONE
// ---------------------------------------------------------------------------

describe('the browser of another time zone', () => {
  it('gives the same window when the browser sits in New York', async () => {
    const before = process.env.TZ;

    try {
      process.env.TZ = 'America/New_York';

      expect(await windowOf('2026-12-03T22:30:00Z')).toEqual({
        from: '2026-12-04',
        to: '2027-01-03',
      });
    } finally {
      process.env.TZ = before;
    }
  });

  it('gives the same window when the browser sits in Tokyo', async () => {
    const before = process.env.TZ;

    try {
      process.env.TZ = 'Asia/Tokyo';

      expect(await windowOf('2026-12-03T22:30:00Z')).toEqual({
        from: '2026-12-04',
        to: '2027-01-03',
      });
    } finally {
      process.env.TZ = before;
    }
  });

  it('gives the same window when the browser sits in UTC', async () => {
    const before = process.env.TZ;

    try {
      process.env.TZ = 'UTC';

      expect(await windowOf('2026-12-03T22:30:00Z')).toEqual({
        from: '2026-12-04',
        to: '2027-01-03',
      });
    } finally {
      process.env.TZ = before;
    }
  });
});

// ---------------------------------------------------------------------------
// THE SHAPE OF THE WINDOW
// ---------------------------------------------------------------------------

describe('the shape of the window', () => {
  it('carries two ISO days and nothing else', async () => {
    const window = await windowOf('2026-12-03T22:30:00Z');

    expect(Object.keys(window).sort()).toEqual(['from', 'to']);
    expect(window.from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(window.to).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('never sends a moment and never sends a time of the day', async () => {
    const window = await windowOf('2026-12-03T22:30:00Z');

    expect(window.from).not.toContain('T');
    expect(window.to).not.toContain('T');
    expect(window.from).not.toContain(':');
  });

  it('never ends before it begins', async () => {
    for (const instant of [
      '2026-01-01T00:00:00Z',
      '2026-06-15T00:00:00Z',
      '2026-12-31T00:00:00Z',
      '2027-01-01T00:00:00Z',
    ]) {
      const window = await windowOf(instant);

      expect(window.to > window.from).toBe(true);
    }
  });
});

/**
 * The number of the days between two ISO days.
 *
 * @param from the first day
 * @param to   the last day
 * @returns the number of the days between them
 */
function daysBetween(from: string, to: string): number {
  const first = Date.parse(`${from}T00:00:00Z`);
  const last = Date.parse(`${to}T00:00:00Z`);

  return Math.round((last - first) / 86_400_000);
}
