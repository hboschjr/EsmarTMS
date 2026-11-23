import { describe, expect, it, vi } from 'vitest';

// the client of the database is the fake of the tests - the module of the
// database is never reached and there is NO network in this test
vi.mock('../src/supabase', async () => {
  const { fakeClient } = await import('./support/fake-supabase');

  return {
    supabase: fakeClient(),
    config: {
      supabaseUrl: 'https://example.supabase.co',
      supabaseAnonKey: 'public-anon-test',
      siteUrl: 'http://localhost:4173',
    },
  };
});

import {
  loadInsertPayload,
  milestoneInsertPayload,
  orderMilestones,
} from '../src/api';

// ---------------------------------------------------------------------------
// THE TEXT, THE TIMESTAMPS AND THE TIMELINE OF UI-2A.
//
// THE TEXT
//   The interface shows "Up to 200 characters" and it does NOTHING else:
//   it does not trim the text, it does not truncate it and it does not
//   substitute its own rule of the length.  The text goes as it was typed
//   and the database normalises it or refuses it.
//
//   A text of 201 characters is therefore sent as it was typed - the
//   database refuses it and the refusal is shown unchanged.
//
// THE TIMESTAMPS
//   A timestamp that was not changed keeps the ISO of the server - byte for
//   byte.  A timestamp that was changed becomes an ISO with an unambiguous
//   offset.  A timestamp that is invalid or incomplete is NOT submitted.
//
// THE TIMELINE
//   The milestones are ordered for the reader by occurred_at, then by
//   created_at and then by the id.  The milestones repeat and they are not
//   validated in the browser.
//
// THE CONTRACT - src/api.ts:
//
//   orderMilestones(rows)   the order of the timeline of a leg
// ---------------------------------------------------------------------------

/** The id of the leg of the tests. */
const LEG_ID = '20000000-0000-4000-8000-000000000020';

/** A milestone of the tests - the shape of a row of the timeline. */
interface MilestoneLike {
  id: string;
  leg_id: string;
  milestone_type: string;
  occurred_at: string;
  comment: string | null;
  created_at: string;
}

/** A milestone of the tests. */
function milestone(id: string, occurredAt: string, createdAt: string): MilestoneLike {
  return {
    id,
    leg_id: LEG_ID,
    milestone_type: 'loading',
    occurred_at: occurredAt,
    comment: null,
    created_at: createdAt,
  };
}

describe('orderMilestones - the order of the timeline', () => {
  it('orders by the moment of the milestone', () => {
    const rows = [
      milestone('c0000000-0000-4000-8000-000000000003', '2026-11-25T08:00:00.000Z', '2026-11-25T08:00:01.000Z'),
      milestone('c0000000-0000-4000-8000-000000000001', '2026-11-23T08:00:00.000Z', '2026-11-23T08:00:01.000Z'),
      milestone('c0000000-0000-4000-8000-000000000002', '2026-11-24T08:00:00.000Z', '2026-11-24T08:00:01.000Z'),
    ];

    const ordered = orderMilestones(rows);

    expect(ordered.map((row: MilestoneLike) => row.occurred_at)).toEqual([
      '2026-11-23T08:00:00.000Z',
      '2026-11-24T08:00:00.000Z',
      '2026-11-25T08:00:00.000Z',
    ]);
  });

  it('orders by the creation time when the moments are the same', () => {
    const rows = [
      milestone('c0000000-0000-4000-8000-000000000002', '2026-11-23T08:00:00.000Z', '2026-11-23T08:00:09.000Z'),
      milestone('c0000000-0000-4000-8000-000000000001', '2026-11-23T08:00:00.000Z', '2026-11-23T08:00:02.000Z'),
    ];

    const ordered = orderMilestones(rows);

    expect(ordered.map((row: MilestoneLike) => row.created_at)).toEqual([
      '2026-11-23T08:00:02.000Z',
      '2026-11-23T08:00:09.000Z',
    ]);
  });

  it('orders by the id when the moments and the creation times are the same', () => {
    const rows = [
      milestone('c0000000-0000-4000-8000-000000000002', '2026-11-23T08:00:00.000Z', '2026-11-23T08:00:02.000Z'),
      milestone('c0000000-0000-4000-8000-000000000001', '2026-11-23T08:00:00.000Z', '2026-11-23T08:00:02.000Z'),
    ];

    const ordered = orderMilestones(rows);

    expect(ordered.map((row: MilestoneLike) => row.id)).toEqual([
      'c0000000-0000-4000-8000-000000000001',
      'c0000000-0000-4000-8000-000000000002',
    ]);
  });

  it('keeps every milestone - the milestones repeat', () => {
    const rows = [
      milestone('c0000000-0000-4000-8000-000000000001', '2026-11-23T08:00:00.000Z', '2026-11-23T08:00:02.000Z'),
      milestone('c0000000-0000-4000-8000-000000000002', '2026-11-23T08:00:00.000Z', '2026-11-23T08:00:02.000Z'),
    ];

    expect(orderMilestones(rows).length).toBe(2);
  });
});

describe('the text of the interface', () => {
  it('sends a text of 200 characters as it was typed', () => {
    const typed = 'a'.repeat(200);

    const payload = loadInsertPayload({
      kind: 'LC',
      customerId: null,
      notes: 'E2E test load',
      loadValue: null,
      customerReference: typed,
    });

    expect(payload.customer_reference).toBe(typed);
    expect(String(payload.customer_reference).length).toBe(200);
  });

  it('sends a text of 201 characters as it was typed - the database refuses it', () => {
    const typed = 'a'.repeat(201);

    const payload = loadInsertPayload({
      kind: 'LC',
      customerId: null,
      notes: 'E2E test load',
      loadValue: null,
      customerReference: typed,
    });

    expect(payload.customer_reference).toBe(typed);
    expect(String(payload.customer_reference).length).toBe(201);
  });

  it('does NOT cut a long text of the interface', () => {
    const typed = 'b'.repeat(500);

    const payload = milestoneInsertPayload({
      legId: LEG_ID,
      milestoneType: 'border_post',
      occurredAt: '2026-11-23T10:30',
      comment: typed,
    });

    expect(payload?.comment).toBe(typed);
  });

  it('sends a text of only spaces as it was typed', () => {
    const payload = milestoneInsertPayload({
      legId: LEG_ID,
      milestoneType: 'border_post',
      occurredAt: '2026-11-23T10:30',
      comment: '   ',
    });

    expect(payload?.comment).toBe('   ');
  });

  it('sends a text that looks like markup as TEXT - it is never markup', () => {
    const typed = '<img onerror=alert(1)>';

    const payload = loadInsertPayload({
      kind: 'LC',
      customerId: null,
      notes: 'E2E test load',
      loadValue: null,
      customerReference: typed,
    });

    expect(payload.customer_reference).toBe('<img onerror=alert(1)>');
  });
});
