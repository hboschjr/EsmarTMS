import { describe, expect, it } from 'vitest';

import { el } from '../src/dom';

describe('el - the safe DOM builder', () => {
  it('builds an element with the tag that it is given', () => {
    const node = el('p', {}, 'hello');

    expect(node.tagName).toBe('P');
    expect(node.textContent).toBe('hello');
  });

  it('sets the attributes of the element', () => {
    const node = el('input', { type: 'text', name: 'email', id: 'the-email' });

    expect(node.getAttribute('type')).toBe('text');
    expect(node.getAttribute('name')).toBe('email');
    expect(node.getAttribute('id')).toBe('the-email');
  });

  it('joins the children into the text of the element', () => {
    const node = el('p', {}, 'one', ' two', ' three');

    expect(node.textContent).toBe('one two three');
  });
});

describe('el - the text is never HTML', () => {
  it('renders an img tag with an onerror as text', () => {
    const node = el('div', {}, '<img src=x onerror="alert(1)">');

    expect(node.querySelector('img')).toBeNull();
    expect(node.textContent).toBe('<img src=x onerror="alert(1)">');
  });

  it('renders a script tag as text', () => {
    const node = el('div', {}, '<script>alert(1)</script>');

    expect(node.querySelector('script')).toBeNull();
    expect(node.textContent).toBe('<script>alert(1)</script>');
  });

  it('never builds an element out of a child that holds markup', () => {
    const node = el('div', {}, '<b>bold</b>');

    expect(node.querySelector('b')).toBeNull();
    expect(node.children.length).toBe(0);
    expect(node.textContent).toBe('<b>bold</b>');
  });

  it('keeps the markup of the child inside the text of the element', () => {
    const node = el('div', {}, '<b>bold</b>');

    expect(node.innerHTML).toContain('&lt;b&gt;');
  });

  it('does not run a handler that a child carries', () => {
    const node = el('div', {}, '<img src=x onerror="globalThis.__pwned = true">');

    expect((globalThis as Record<string, unknown>).__pwned).toBeUndefined();
    expect(node.querySelector('img')).toBeNull();
  });
});
