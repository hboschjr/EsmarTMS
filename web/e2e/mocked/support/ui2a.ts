import { expect, type Page } from '@playwright/test';

import { USER_EMAIL, USER_PASSWORD } from './supabase-mock';

// ---------------------------------------------------------------------------
// THE HELPERS OF THE SPECS OF UI-2A.
//
// THE FORMS
//   Every form of UI-2A carries the name of what it writes, so that a test
//   may find it without guessing:
//
//   form[data-form="load-create"]      the form of a new load
//   form[data-form="load-edit"]        the form of the fields of BE-1
//   form[data-form="leg-add"]          the form of a new leg
//   form[data-form="leg-edit"]         the form of the addresses and the driver
//   form[data-form="milestone-add"]    the form of a new milestone
//   form[data-form="milestone-edit"]   the form of a milestone
//
// THE BUTTONS
//   "Create load"   the button that opens the form of a new load
//   "Add leg"       the button that opens the form of a new leg
//   "Activate"      the button that activates a draft
//   "Edit"          the button that opens the form of what it edits
//   "Add milestone" the button that opens the form of a new milestone
//   "Save"          the button that sends the form
//   "No driver"     the entry of the list of the drivers that clears the driver
// ---------------------------------------------------------------------------

/** The name of every form of UI-2A. */
export const FORM = {
  loadCreate: 'form[data-form="load-create"]',
  loadEdit: 'form[data-form="load-edit"]',
  legAdd: 'form[data-form="leg-add"]',
  legEdit: 'form[data-form="leg-edit"]',
  milestoneAdd: 'form[data-form="milestone-add"]',
  milestoneEdit: 'form[data-form="milestone-edit"]',
} as const;

/**
 * Signs in with the fake user of the fake project.
 *
 * THE LANDING OF THE READER
 *   Administration lands on the customers (UI-4b) and the other office roles
 *   land on the loads.  The helper takes both landings and leaves EVERY
 *   caller on the list of the loads: a reader that landed on the customers
 *   walks to the loads through the nav of the office screens.
 *
 * @param page the page of the browser
 */
export async function signIn(page: Page): Promise<void> {
  await page.goto('/login');
  await page.locator('input[name="email"]').fill(USER_EMAIL);
  await page.locator('input[name="password"]').fill(USER_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();

  // THE LANDING IS THE ONE OF THE ROLE - the loads or the customers.
  await expect(page).toHaveURL(/\/(loads|customers)/);

  // THE CALLERS OF THIS HELPER WANT THE LIST OF THE LOADS.
  if (new URL(page.url()).pathname !== '/loads') {
    await page.getByRole('link', { name: 'Loads' }).click();

    await expect(page).toHaveURL(/\/loads$/);
    await expect(page.getByRole('heading', { name: 'Loads', exact: true })).toBeVisible();
  }
}

/**
 * The button that creates a load.
 *
 * @param page the page of the browser
 * @returns the button
 */
export function createLoadButton(page: Page) {
  return page.getByRole('button', { name: /^create load$/i });
}

/**
 * The button that adds a leg.
 *
 * @param page the page of the browser
 * @returns the button
 */
export function addLegButton(page: Page) {
  return page.getByRole('button', { name: /^add leg$/i });
}

/**
 * The button that activates a draft.
 *
 * @param page the page of the browser
 * @returns the button
 */
export function activateButton(page: Page) {
  return page.getByRole('button', { name: /^activate$/i });
}

/**
 * The button that opens the form of the fields of BE-1 of the load.
 *
 * It is NOT a ".first()" of the buttons that say "Edit": the card of a leg
 * carries a button of its own that says "Edit" too, and the form of the leg
 * is not the form of the load.  The button of the load is the one of the card
 * that carries the heading "The load".
 *
 * @param page the page of the browser
 * @returns the button
 */
export function loadEditButton(page: Page) {
  return page
    .locator('section.card')
    .filter({ has: page.getByRole('heading', { name: 'The load', exact: true }) })
    .getByRole('button', { name: /^edit$/i });
}
