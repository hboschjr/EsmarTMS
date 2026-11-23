import { describe, expect, it, vi } from 'vitest';

import { closeRecord, sessionIsUnchanged } from '../src/close';

const LEG_ID = '20000000-0000-4000-8000-000000000020';
const LOAD_ID = '10000000-0000-4000-8000-000000000010';
const GIT_COVER = 'GIT: load value exceeds cover';

/**
 * A fake Supabase client - NO network, NO real key, NO real address.
 *
 * It records the chain of the calls and answers with the given result.
 */
function fakeClient(result: { data: unknown[] | null; error: { message: string } | null }) {
  const calls: string[] = [];

  const client = {
    from(table: string) {
      calls.push(`from(${table})`);

      const builder = {
        update(payload: Record<string, unknown>) {
          calls.push(`update(${JSON.stringify(payload)})`);
          return builder;
        },
        eq(column: string, value: string) {
          calls.push(`eq(${column},${value})`);
          return builder;
        },
        select() {
          calls.push('select()');
          return Promise.resolve(result);
        },
      };

      return builder;
    },
  };

  return { client, calls };
}

describe('closeRecord - the answer of the user', () => {
  it('asks first and writes nothing when the answer is no', async () => {
    const { client, calls } = fakeClient({ data: [{ id: LEG_ID }], error: null });
    const confirm = vi.fn().mockResolvedValue(false);

    const result = await closeRecord(client, 'legs', LEG_ID, 'delivered', confirm);

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm).toHaveBeenCalledWith('delivered');
    expect(calls).toEqual([]);
    expect(result.ok).toBe(false);
    expect(result.message).toBeNull();
  });

  it('asks about the status that was asked for', async () => {
    const { client } = fakeClient({ data: [{ id: LEG_ID }], error: null });
    const confirm = vi.fn().mockResolvedValue(false);

    await closeRecord(client, 'legs', LEG_ID, 'cancelled', confirm);

    expect(confirm).toHaveBeenCalledWith('cancelled');
  });
});

describe('closeRecord - the write of the client', () => {
  it('writes the status of the leg when the answer is yes', async () => {
    const { client, calls } = fakeClient({ data: [{ id: LEG_ID }], error: null });
    const confirm = vi.fn().mockResolvedValue(true);

    const result = await closeRecord(client, 'legs', LEG_ID, 'delivered', confirm);

    expect(calls).toEqual([
      'from(legs)',
      'update({"status":"delivered"})',
      `eq(id,${LEG_ID})`,
      'select()',
    ]);
    expect(result.ok).toBe(true);
    expect(result.message).toBeNull();
  });

  it('writes the status of the load when the answer is yes', async () => {
    const { client, calls } = fakeClient({ data: [{ id: LOAD_ID }], error: null });
    const confirm = vi.fn().mockResolvedValue(true);

    const result = await closeRecord(client, 'loads', LOAD_ID, 'cancelled', confirm);

    expect(calls).toEqual([
      'from(loads)',
      'update({"status":"cancelled"})',
      `eq(id,${LOAD_ID})`,
      'select()',
    ]);
    expect(result.ok).toBe(true);
  });

  it('asks before it writes', async () => {
    const order: string[] = [];
    const { client } = fakeClient({
      data: [{ id: LEG_ID }],
      error: null,
    });

    const originalFrom = client.from.bind(client);
    client.from = (table: string) => {
      order.push('write');
      return originalFrom(table);
    };

    const confirm = vi.fn().mockImplementation(async () => {
      order.push('ask');
      return true;
    });

    await closeRecord(client, 'legs', LEG_ID, 'delivered', confirm);

    expect(order).toEqual(['ask', 'write']);
  });
});

describe('closeRecord - the answer of the server', () => {
  it('shows the refusal of the server unchanged', async () => {
    const { client } = fakeClient({ data: null, error: { message: GIT_COVER } });
    const confirm = vi.fn().mockResolvedValue(true);

    const result = await closeRecord(client, 'legs', LEG_ID, 'delivered', confirm);

    expect(result.ok).toBe(false);
    expect(result.message).toBe(GIT_COVER);
  });

  it('does not report a success when no row changed', async () => {
    const { client } = fakeClient({ data: [], error: null });
    const confirm = vi.fn().mockResolvedValue(true);

    const result = await closeRecord(client, 'legs', LEG_ID, 'delivered', confirm);

    expect(result.ok).toBe(false);
    expect(result.message).toBe('No change was saved.');
  });

  it('does not report a success when the server refuses', async () => {
    const { client } = fakeClient({ data: null, error: { message: GIT_COVER } });
    const confirm = vi.fn().mockResolvedValue(true);

    const result = await closeRecord(client, 'legs', LEG_ID, 'delivered', confirm);

    expect(result.ok).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// N2b of the review of Dennis (round 3) - THE POP-UP MAY ONLY WRITE UNDER THE
// SESSION IT WAS OPENED UNDER.
//
// The session of the browser is SHARED by the tabs: it lives in the local
// storage, and a reset link that is opened in another tab replaces it with
// the session of the user of that link.  A write in this tab fires no event
// of the storage, so the app may not know of that change - and the write of
// the pop-up would go out with the token of the other user.
// ---------------------------------------------------------------------------

describe('sessionIsUnchanged - the write of the pop-up', () => {
  const USER = 'e2e0000-0000-4000-8000-000000000001';
  const OTHER = 'e2e0000-0000-4000-8000-000000000002';

  it('lets the write go out when nothing changed', async () => {
    const snapshot = { userId: USER, generation: 3 };
    const current = { userId: USER, generation: 3 };

    await expect(sessionIsUnchanged(snapshot, current, USER)).resolves.toBe(true);
  });

  it('refuses the write when the session of the browser is another user', async () => {
    const snapshot = { userId: USER, generation: 3 };
    const current = { userId: USER, generation: 3 };

    await expect(sessionIsUnchanged(snapshot, current, OTHER)).resolves.toBe(false);
  });

  it('refuses the write when the session of the browser is gone', async () => {
    const snapshot = { userId: USER, generation: 3 };
    const current = { userId: USER, generation: 3 };

    await expect(sessionIsUnchanged(snapshot, current, null)).resolves.toBe(false);
  });

  it('refuses the write when the session of the app is another user', async () => {
    const snapshot = { userId: USER, generation: 3 };
    const current = { userId: OTHER, generation: 3 };

    await expect(sessionIsUnchanged(snapshot, current, USER)).resolves.toBe(false);
  });

  it('refuses the write when the session of the app is gone', async () => {
    const snapshot = { userId: USER, generation: 3 };
    const current = { userId: null, generation: 3 };

    await expect(sessionIsUnchanged(snapshot, current, USER)).resolves.toBe(false);
  });

  it('refuses the write when an event of the session came in between', async () => {
    const snapshot = { userId: USER, generation: 3 };
    const current = { userId: USER, generation: 4 };

    await expect(sessionIsUnchanged(snapshot, current, USER)).resolves.toBe(false);
  });

  it('refuses the write when nobody was signed in', async () => {
    const snapshot = { userId: null, generation: 0 };
    const current = { userId: null, generation: 0 };

    await expect(sessionIsUnchanged(snapshot, current, null)).resolves.toBe(false);
  });
});
