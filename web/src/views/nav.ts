// ---------------------------------------------------------------------------
// src/views/nav.ts - the nav of the office screens.
//
// TWO LINKS AND NOTHING MORE
//   The office screens are the loads and the customers.  The nav is a LINK
//   and not a button: it is an address of the browser, the keyboard reaches
//   it and the reader may open it in another tab.
//
//   The link of the screen that is on the page is marked, so that the reader
//   knows where he is.
//
// THE ADDRESS BOOK OF THE OFFICE
//   The link of the transporters is the third of the nav: the four office
//   roles read the address book and administration and management write it.
// ---------------------------------------------------------------------------

import { el } from '../dom';

/** What the nav needs. */
export interface NavContext {
  /** The screen that is on the page. */
  current: 'loads' | 'customers' | 'transporters';
  /** What to do when the reader walks to another screen. */
  onNavigate: (path: string) => void;
}

/**
 * Builds the nav of the office screens.
 *
 * @param context what the nav needs
 * @returns the nav
 */
export function renderNav(context: NavContext): HTMLElement {
  const link = (path: string, label: string, current: boolean): HTMLAnchorElement => {
    const anchor = el(
      'a',
      { class: current ? 'nav-link nav-link-current' : 'nav-link', href: path },
      label,
    );

    // THE NAV WALKS INSIDE THE INTERFACE - the address of the link is the
    // address of the screen and the click does not reload the page.
    anchor.addEventListener('click', (event) => {
      event.preventDefault();

      context.onNavigate(path);
    });

    return anchor;
  };

  return el(
    'nav',
    { class: 'nav', 'aria-label': 'The screens of the office' },
    link('/loads', 'Loads', context.current === 'loads'),
    link('/customers', 'Customers', context.current === 'customers'),
    link('/transporters', 'Transporters', context.current === 'transporters'),
  );
}
