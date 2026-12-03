// ---------------------------------------------------------------------------
// src/reason.ts - the reason of a grant and the reason of an edit of a closed
// row.
//
// THE RULE OF THE DATABASE
//   The reason of a GIT override and the reason of the edit of a closed load or
//   a closed leg are the SAME rule (supabase/migrations/20261122100400_pr3_review_r1.sql:73-92):
//
//     private.visible_text(p_text)   the whitespace of every kind and the
//                                   characters that are invisible and no
//                                   whitespace at all are taken away
//     private.visible_reason(text)  ten VISIBLE characters and a letter or a
//                                   digit
//
//   The server stays authoritative - this module is the EARLY feedback of the
//   screen and never a decision of the database.
//
// THE VISIBLE CHARACTERS OF A REASON
//   A plain space is a WORD SEPARATOR and the reader sees it: the text that
//   holds nothing but plain spaces keeps its words apart.  Every other
//   whitespace - a tab, a newline, a no-break space, an em space - and every
//   character that is invisible and no whitespace at all are gone.
//
//   A text that is too short to be a reason is the text that the SERVER
//   counts: the spaces of such a text are gone as well.  The answer of
//   isValidReason is therefore EXACTLY the answer of the server - ten visible
//   characters and a letter or a digit.
//
// THE REASON IS NEVER REWRITTEN
//   The reason that goes to the server is the reason that was typed - it is
//   never trimmed and never shortened.  This module only READS the reason.
// ---------------------------------------------------------------------------

/**
 * The whitespace of every kind - a tab, a newline, a no-break space, an em
 * space, U+0085 and the rest.
 */
const WHITESPACE = /\s/g;

/**
 * The characters that are gone whatever the length of the text: the whitespace
 * of every kind but the plain space, and the characters that are invisible and
 * no whitespace at all.  The list of the server, exactly.
 */
const NOT_VISIBLE =
  /[\t\n\r\u000b\u000c\u00a0\u0085\u1680\u2000-\u200b\u2028\u2029\u202f\u205f\u3000\ufeff\u2060\u180e\u200c\u200d\u00ad]/g;

/** The whitespace of every kind - the class of the server and nothing else. */
const EVERY_WHITESPACE =
  /[\s\u00a0\u0085\u1680\u2000-\u200b\u2028\u2029\u202f\u205f\u3000\ufeff\u2060\u180e\u200c\u200d\u00ad]/g;

/** A letter or a digit - of any script. */
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

/** The number of visible characters that a reason must hold. */
const MIN_VISIBLE = 10;

/**
 * The visible characters of a reason.
 *
 * THE REASON IS NOT CHANGED
 *   The text that is returned is a copy - the reason that was given keeps its
 *   spaces and its invisible characters.
 *
 * @param reason the reason - null and undefined are the empty reason
 * @returns the visible characters of the reason
 */
export function visibleReason(reason: string | null | undefined): string {
  if (typeof reason !== 'string') return '';

  // THE TEXT AS THE READER SEES IT - the words stay apart and the characters
  // that are invisible are gone.
  const seen = reason.trim().replace(NOT_VISIBLE, '');

  // THE TEXT THAT THE SERVER COUNTS - every whitespace of every kind is gone.
  const counted = seen.replace(WHITESPACE, '');

  // A text that is long enough to be a reason keeps its words apart - a text
  // that is too short is the text that the server counts.
  if (counted.length >= MIN_VISIBLE) return seen;

  return counted;
}

/**
 * Whether a reason is good enough for the server.
 *
 * THE RULE
 *   Ten visible characters AND a letter or a digit - the characters are
 *   counted, never the bytes, so that a script that is not the Latin one is
 *   counted fairly.
 *
 * @param reason the reason - null and undefined are not a reason
 * @returns true when the reason may be sent
 */
export function isValidReason(reason: string | null | undefined): boolean {
  const visible = visibleReason(reason);

  if (visible.length === 0) return false;

  // The characters and not the code units - an emoji is one character.
  if (Array.from(visible).length < MIN_VISIBLE) return false;

  return LETTER_OR_DIGIT.test(visible);
}

/**
 * The text that the server counts - the whitespace of every kind and the
 * characters that are invisible and no whitespace at all are gone.
 *
 * @param reason the reason - null and undefined are the empty reason
 * @returns the text that the server counts
 */
export function countedReason(reason: string | null | undefined): string {
  if (typeof reason !== 'string') return '';

  return reason.replace(EVERY_WHITESPACE, '');
}
