import { beforeEach, describe, expect, it, vi } from 'vitest';

// ---------------------------------------------------------------------------
// THE WRITES OF UI-2A.
//
// EVERY WRITE ANSWERS THE SAME WAY
//   { ok, message, row }:
//   * ok is true only when the database changed a row;
//   * message is the refusal of the server UNCHANGED (error.message) or
//     exactly "No change was saved." when the write changed no row;
//   * row is the row that the database returned - the interface believes
//     nothing but the row of the server.
//
// NO RETRY
//   A write goes out ONCE.  The activation and the milestones are never
//   tried a second time and a second refusal is never hidden.
//
// NO DELETE
//   There is no delete: the fake fails loudly when one is asked for.
//
// THE CONTRACT - the writes of src/api.ts:
//
//   createLoad(payload)            the INSERT of a load
//   addLeg(payload)                the INSERT of a leg
//   activateLoad(loadId)           the UPDATE of the status of a load
//   updateLoadFields(loadId, body) the UPDATE of the fields of BE-1
//   updateLeg(legId, body)         the UPDATE of the addresses and the driver
//   addMilestone(payload)          the INSERT of a milestone
//   updateMilestone(id, body)      the UPDATE of a milestone
// ---------------------------------------------------------------------------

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

import { chainsOf, fake, lastChainOf } from './support/fake-supabase';

const api = await import('../src/api');

/** The id of the load of the tests. */
const LOAD_ID = '10000000-0000-4000-8000-000000000010';

/** The id of the leg of the tests. */
const LEG_ID = '20000000-0000-4000-8000-000000000020';

/** The id of the milestone of the tests. */
const MILESTONE_ID = '40000000-0000-4000-8000-000000000040';

/** The wording of a write that changed no row. */
const NO_CHANGE = 'No change was saved.';

/** A refusal of the GIT invariant - the bytes of the server. */
const GIT_COVER = 'GIT: load value exceeds cover';

/** A refusal of the activation - the bytes of the server. */
const LC_REFUSAL = 'activation refused: an LC needs exactly 1 leg, this load has 0';

beforeEach(() => {
  fake.reset();
});

describe('createLoad - the INSERT of a load', () => {
  it('writes the body of the load into the table of the loads', async () => {
    fake.rows = [{ id: LOAD_ID, loadcon: 'E2E-MOCK-0003', status: 'draft' }];

    const payload = {
      kind: 'LC',
      customer_id: '70000000-0000-4000-8000-000000000070',
      notes: 'E2E test load',
      load_value_zar: '50000.00',
    };

    await api.createLoad(payload);

    const chain = lastChainOf('loads');

    expect(chain?.operation).toBe('insert');
    expect(chain?.payload).toEqual(payload);
  });

  it('takes the row that the database returned', async () => {
    fake.rows = [{ id: LOAD_ID, loadcon: 'E2E-MOCK-0003', status: 'draft' }];

    const result = await api.createLoad({
      kind: 'LC',
      customer_id: null,
      notes: 'E2E test load',
      load_value_zar: null,
    });

    expect(result.ok).toBe(true);
    expect(result.message).toBeNull();
    expect(result.row?.id).toBe(LOAD_ID);
  });

  it('shows the refusal of the server unchanged', async () => {
    fake.error = { message: 'refused: the value of the load is not a number' };

    const result = await api.createLoad({
      kind: 'LC',
      customer_id: null,
      notes: 'E2E test load',
      load_value_zar: 'not a number',
    });

    expect(result.ok).toBe(false);
    expect(result.message).toBe('refused: the value of the load is not a number');
  });

  it('does not report a success when the write changed no row', async () => {
    fake.rows = [];

    const result = await api.createLoad({
      kind: 'LC',
      customer_id: null,
      notes: 'E2E test load',
      load_value_zar: null,
    });

    expect(result.ok).toBe(false);
    expect(result.message).toBe(NO_CHANGE);
  });

  it('writes ONCE - a refusal is never tried a second time', async () => {
    fake.error = { message: 'refused: the value of the load is not a number' };

    await api.createLoad({
      kind: 'LC',
      customer_id: null,
      notes: 'E2E test load',
      load_value_zar: 'not a number',
    });

    expect(chainsOf('loads').length).toBe(1);
  });
});

describe('addLeg - the INSERT of a leg', () => {
  it('writes the body of the leg into the table of the legs', async () => {
    fake.rows = [{ id: LEG_ID }];

    const payload = {
      load_id: LOAD_ID,
      seq: 1,
      transporter_id: '30000000-0000-4000-8000-000000000030',
      vehicle_id: '60000000-0000-4000-8000-000000000060',
      delivery_date: '2026-12-01',
      loading_address: 'E2E Test Depot',
      offloading_address: 'E2E Test Port',
      driver_id: '50000000-0000-4000-8000-000000000050',
    };

    await api.addLeg(payload);

    const chain = lastChainOf('legs');

    expect(chain?.operation).toBe('insert');
    expect(chain?.payload).toEqual(payload);
  });

  it('does not report a success when the write changed no row', async () => {
    fake.rows = [];

    const result = await api.addLeg({
      load_id: LOAD_ID,
      seq: 1,
      transporter_id: null,
      vehicle_id: null,
      delivery_date: null,
      loading_address: 'E2E Test Depot',
      offloading_address: '',
      driver_id: null,
    });

    expect(result.ok).toBe(false);
    expect(result.message).toBe(NO_CHANGE);
  });

  it('shows the refusal of the server unchanged', async () => {
    fake.error = { message: 'activation refused: an activated LC does not get another leg' };

    const result = await api.addLeg({
      load_id: LOAD_ID,
      seq: 2,
      transporter_id: null,
      vehicle_id: null,
      delivery_date: null,
      loading_address: 'E2E Test Depot',
      offloading_address: '',
      driver_id: null,
    });

    expect(result.ok).toBe(false);
    expect(result.message).toBe('activation refused: an activated LC does not get another leg');
  });
});

describe('activateLoad - the UPDATE of the status of a load', () => {
  it('sends ONLY the status and the id of the load', async () => {
    fake.rows = [{ id: LOAD_ID, status: 'active' }];

    await api.activateLoad(LOAD_ID);

    const chain = lastChainOf('loads');

    expect(chain?.operation).toBe('update');
    expect(chain?.payload).toEqual({ status: 'active' });
    expect(chain?.filters.id).toBe(LOAD_ID);
  });

  it('takes the row that the database returned', async () => {
    fake.rows = [{ id: LOAD_ID, status: 'active' }];

    const result = await api.activateLoad(LOAD_ID);

    expect(result.ok).toBe(true);
    expect(result.message).toBeNull();
    expect(result.row?.status).toBe('active');
  });

  it('shows the refusal of the server unchanged', async () => {
    fake.error = { message: LC_REFUSAL };

    const result = await api.activateLoad(LOAD_ID);

    expect(result.ok).toBe(false);
    expect(result.message).toBe(LC_REFUSAL);
  });

  it('shows the refusal of the GIT unchanged', async () => {
    fake.error = { message: GIT_COVER };

    const result = await api.activateLoad(LOAD_ID);

    expect(result.message).toBe(GIT_COVER);
  });

  it('does not report a success when the write changed no row', async () => {
    fake.rows = [];

    const result = await api.activateLoad(LOAD_ID);

    expect(result.ok).toBe(false);
    expect(result.message).toBe(NO_CHANGE);
  });

  it('writes ONCE - the activation is never retried', async () => {
    fake.error = { message: LC_REFUSAL };

    await api.activateLoad(LOAD_ID);

    expect(chainsOf('loads').length).toBe(1);
  });
});

describe('updateLoadFields - the UPDATE of the fields of BE-1', () => {
  it('writes the body of the fields into the table of the loads', async () => {
    fake.rows = [{ id: LOAD_ID }];

    const payload = {
      customer_reference: 'E2E-REF-001',
      customer_request_details: 'E2E test request details',
      commercial_requirements: 'E2E test commercial requirements',
      depot: 'E2E Test Depot',
      controller: 'E2E Test Controller',
      loadcon_sent_to_transporter_at: null,
      loadcon_sent_to_customer_at: null,
    };

    await api.updateLoadFields(LOAD_ID, payload);

    const chain = lastChainOf('loads');

    expect(chain?.operation).toBe('update');
    expect(chain?.payload).toEqual(payload);
    expect(chain?.filters.id).toBe(LOAD_ID);
  });

  it('does not report a success when the write changed no row', async () => {
    fake.rows = [];

    const result = await api.updateLoadFields(LOAD_ID, {
      customer_reference: 'E2E-REF-001',
      customer_request_details: '',
      commercial_requirements: '',
      depot: '',
      controller: '',
      loadcon_sent_to_transporter_at: null,
      loadcon_sent_to_customer_at: null,
    });

    expect(result.ok).toBe(false);
    expect(result.message).toBe(NO_CHANGE);
  });

  it('shows the refusal of the server unchanged', async () => {
    fake.error = { message: 'refused: the text is longer than the cap of 200 characters' };

    const result = await api.updateLoadFields(LOAD_ID, {
      customer_reference: 'E2E-REF-001',
      customer_request_details: '',
      commercial_requirements: '',
      depot: '',
      controller: '',
      loadcon_sent_to_transporter_at: null,
      loadcon_sent_to_customer_at: null,
    });

    expect(result.message).toBe('refused: the text is longer than the cap of 200 characters');
  });
});

describe('updateLeg - the UPDATE of the addresses and the driver', () => {
  it('writes only the addresses and the driver', async () => {
    fake.rows = [{ id: LEG_ID }];

    const payload = {
      loading_address: 'E2E Test Depot',
      offloading_address: 'E2E Test Port',
      driver_id: '50000000-0000-4000-8000-000000000050',
    };

    await api.updateLeg(LEG_ID, payload);

    const chain = lastChainOf('legs');

    expect(chain?.operation).toBe('update');
    expect(chain?.payload).toEqual(payload);
    expect(chain?.filters.id).toBe(LEG_ID);
  });

  it('sends NULL when the driver was cleared', async () => {
    fake.rows = [{ id: LEG_ID }];

    await api.updateLeg(LEG_ID, {
      loading_address: 'E2E Test Depot',
      offloading_address: 'E2E Test Port',
      driver_id: null,
    });

    expect(lastChainOf('legs')?.payload).toEqual({
      loading_address: 'E2E Test Depot',
      offloading_address: 'E2E Test Port',
      driver_id: null,
    });
  });

  it('does not report a success when the write changed no row', async () => {
    fake.rows = [];

    const result = await api.updateLeg(LEG_ID, {
      loading_address: 'E2E Test Depot',
      offloading_address: 'E2E Test Port',
      driver_id: null,
    });

    expect(result.ok).toBe(false);
    expect(result.message).toBe(NO_CHANGE);
  });
});

describe('addMilestone - the INSERT of a milestone', () => {
  it('writes the body of the milestone into the table of the milestones', async () => {
    fake.rows = [{ id: MILESTONE_ID }];

    const payload = {
      leg_id: LEG_ID,
      milestone_type: 'loading',
      occurred_at: '2026-11-23T08:30:00.000Z',
      comment: 'E2E test milestone',
    };

    await api.addMilestone(payload);

    const chain = lastChainOf('leg_milestones');

    expect(chain?.operation).toBe('insert');
    expect(chain?.payload).toEqual(payload);
  });

  it('does not report a success when the write changed no row', async () => {
    fake.rows = [];

    const result = await api.addMilestone({
      leg_id: LEG_ID,
      milestone_type: 'loading',
      occurred_at: '2026-11-23T08:30:00.000Z',
      comment: '',
    });

    expect(result.ok).toBe(false);
    expect(result.message).toBe(NO_CHANGE);
  });

  it('shows the refusal of the server unchanged', async () => {
    fake.error = { message: 'refused: the leg of the milestone is closed' };

    const result = await api.addMilestone({
      leg_id: LEG_ID,
      milestone_type: 'loading',
      occurred_at: '2026-11-23T08:30:00.000Z',
      comment: '',
    });

    expect(result.message).toBe('refused: the leg of the milestone is closed');
  });

  it('writes ONCE - a milestone is never written twice by the interface', async () => {
    fake.error = { message: 'refused: the leg of the milestone is closed' };

    await api.addMilestone({
      leg_id: LEG_ID,
      milestone_type: 'loading',
      occurred_at: '2026-11-23T08:30:00.000Z',
      comment: '',
    });

    expect(chainsOf('leg_milestones').length).toBe(1);
  });
});

describe('updateMilestone - the UPDATE of a milestone', () => {
  it('writes only the type, the moment and the comment', async () => {
    fake.rows = [{ id: MILESTONE_ID }];

    const payload = {
      milestone_type: 'offloaded',
      occurred_at: '2026-11-23T08:30:00.000Z',
      comment: 'E2E test milestone',
    };

    await api.updateMilestone(MILESTONE_ID, payload);

    const chain = lastChainOf('leg_milestones');

    expect(chain?.operation).toBe('update');
    expect(chain?.payload).toEqual(payload);
    expect(chain?.filters.id).toBe(MILESTONE_ID);
  });

  it('does not report a success when the write changed no row', async () => {
    fake.rows = [];

    const result = await api.updateMilestone(MILESTONE_ID, {
      milestone_type: 'offloaded',
      occurred_at: '2026-11-23T08:30:00.000Z',
      comment: '',
    });

    expect(result.ok).toBe(false);
    expect(result.message).toBe(NO_CHANGE);
  });

  it('shows the refusal of the server unchanged', async () => {
    fake.error = { message: 'refused: the leg of the milestone is closed' };

    const result = await api.updateMilestone(MILESTONE_ID, {
      milestone_type: 'offloaded',
      occurred_at: '2026-11-23T08:30:00.000Z',
      comment: '',
    });

    expect(result.message).toBe('refused: the leg of the milestone is closed');
  });
});

describe('the writes of UI-2A', () => {
  it('never delete a row', async () => {
    fake.rows = [{ id: LOAD_ID }];

    await api.activateLoad(LOAD_ID);
    await api.addMilestone({
      leg_id: LEG_ID,
      milestone_type: 'loading',
      occurred_at: '2026-11-23T08:30:00.000Z',
      comment: '',
    });

    // the fake throws when a delete is asked for - so the fact that the test
    // is here at all is the proof
    expect(chainsOf('leg_milestones').every((chain) => chain.operation !== 'delete')).toBe(true);
  });

  it('never touch the money - the money is not in UI-2A', async () => {
    fake.rows = [{ id: LOAD_ID }];

    await api.activateLoad(LOAD_ID);
    await api.addLeg({
      load_id: LOAD_ID,
      seq: 1,
      transporter_id: null,
      vehicle_id: null,
      delivery_date: null,
      loading_address: 'E2E Test Depot',
      offloading_address: '',
      driver_id: null,
    });

    expect(chainsOf('leg_financials')).toEqual([]);
  });
});
