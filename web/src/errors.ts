// ---------------------------------------------------------------------------
// src/errors.ts - what the interface says when the database refuses.
//
// The refusal of the database is shown UNCHANGED: no prefix, no rewording, no
// translation and no change of the case.  The refusals of the migrations read
// like "GIT: load value exceeds cover" and the user has to see exactly that.
//
// A write that changed no row is NOT a success: it says
// "No change was saved." - the interface never reports a success that the
// server did not confirm.
// ---------------------------------------------------------------------------

/** The shape of the error of the server that the interface reads. */
export interface ServerError {
  message: string;
}

/** The text of a write that changed no row. */
export const NO_CHANGE = 'No change was saved.';

/**
 * The message that the interface shows.
 *
 * @param error    the error of the server - null when there was none
 * @param rowCount the number of rows that changed - undefined when it is not
 *                 known
 * @returns the message, or null when there is nothing to say
 */
export function messageFor(
  error: ServerError | null | undefined,
  rowCount: number | undefined,
): string | null {
  if (error && typeof error.message === 'string' && error.message !== '') {
    return error.message;
  }

  if (rowCount === 0) return NO_CHANGE;

  return null;
}
