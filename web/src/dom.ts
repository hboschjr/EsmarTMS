// ---------------------------------------------------------------------------
// src/dom.ts - the safe builder of the DOM.
//
// EVERY piece of data that comes from the database, from Auth or from a file
// reaches the page through this module.  A string child becomes a TEXT NODE:
// it is never parsed as markup, so a note that carries "<img onerror=...>"
// is shown as the text that it is and it never runs.
//
// The module holds no secret and no address.
// ---------------------------------------------------------------------------

/** The attributes of an element. */
export type Attributes = Record<string, string | number | boolean | null | undefined>;

/** What a child of an element may be. */
export type Child = string | number | Node | null | undefined;

/**
 * Builds an element.
 *
 * @param tag   the name of the tag
 * @param attrs the attributes of the element - a null or a false value sets
 *               no attribute at all
 * @param children the children - a string becomes a text node, a node is
 *                  appended as it is
 * @returns the element
 */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attributes = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);

  for (const [name, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;

    node.setAttribute(name, value === true ? '' : String(value));
  }

  // The text of two string children is joined with ONE space - and only when
  // the text does not already carry a space at the seam, so that the text of
  // the data is never changed.
  let previous: string | null = null;

  for (const child of children) {
    if (child === null || child === undefined) continue;

    if (typeof child === 'object') {
      node.appendChild(child);
      previous = null;
      continue;
    }

    const text = String(child);

    if (previous !== null && !/\s$/.test(previous) && !/^\s/.test(text)) {
      node.appendChild(document.createTextNode(' '));
    }

    node.appendChild(document.createTextNode(text));
    previous = text;
  }

  return node;
}

/**
 * Removes every child of an element.
 *
 * @param node the element
 * @returns the element
 */
export function clear(node: HTMLElement): HTMLElement {
  while (node.firstChild) node.removeChild(node.firstChild);

  return node;
}

/**
 * A text of the data, safe to show: the empty text becomes a dash, so that a
 * cell of a table is never empty and the table keeps its shape.
 *
 * @param value the value
 * @returns the text
 */
export function text(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'string') return value.trim() === '' ? '—' : value;
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '—';

  return String(value);
}
