// ---------------------------------------------------------------------------
// src/close.ts - the ONE way to close a load or a leg.
//
// Every closing of the interface goes through this module:
//
//   1. the user is asked - with the wording of Herman, through confirmClose;
//   2. the answer "no" writes NOTHING;
//   3. the answer "yes" writes the status and reads the rows that changed;
//   4. the refusal of the server is returned UNCHANGED;
//   5. a write that changed no row is NOT a success.
//
// The interface never reports a success that the server did not confirm: the
// caller re-reads the record from the server after a success.
// ---------------------------------------------------------------------------

import { messageFor } from './errors';

/** The two statuses that close a record. */
export type CloseStatus = 'delivered' | 'cancelled';

/** The tables that may be closed. */
export type CloseTable = 'loads' | 'legs';

/** The answer of the server to a write. */
export interface CloseResponse {
  data: unknown[] | null;
  error: { message: string } | null;
}

/** The builder of the query of a write. */
export interface CloseBuilder {
  update(payload: Record<string, unknown>): CloseBuilder;
  eq(column: string, value: string): CloseBuilder;
  select(...columns: unknown[]): PromiseLike<CloseResponse>;
}

/** The part of the client of Supabase that the closing needs. */
export interface CloseClient {
  from(table: string): CloseBuilder;
}

/** The answer of the closing. */
export interface CloseResult {
  ok: boolean;
  message: string | null;
}

/** The question that the user is asked before a write. */
export type ConfirmClose = (status: CloseStatus) => Promise<boolean>;

/**
 * Closes a load or a leg.
 *
 * @param client  the client of the database
 * @param table   the table of the record
 * @param id      the id of the record
 * @param status  the status that the record gets
 * @param confirm the question that the user is asked
 * @returns whether the record changed and the message of the server, if any
 */
export async function closeRecord(
  client: CloseClient,
  table: CloseTable,
  id: string,
  status: CloseStatus,
  confirm: ConfirmClose,
): Promise<CloseResult> {
  const answer = await confirm(status);

  if (!answer) return { ok: false, message: null };

  const { data, error } = await client
    .from(table)
    .update({ status })
    .eq('id', id)
    .select();

  const count = Array.isArray(data) ? data.length : 0;
  const message = messageFor(error, count);

  return { ok: !error && count > 0, message };
}
