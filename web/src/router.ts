// ---------------------------------------------------------------------------
// src/router.ts - the routes of the interface.
//
// The interface has six screens:
//
//   /login            the sign in
//   /reset-password   the new password, after the link of the reset
//   /loads            the list of the loads
//   /loads/<uuid>     a load with its legs
//   /customers        the list of the customers
//   /customers/<uuid> a customer with its contacts and its checklist
//   /transporters     the list of the transporters
//   /transporters/<uuid>          a transporter with its trucks and drivers
//   /transporters/git-expiry      the GIT of the next thirty days
//   /no-access        the screen of a user without a usable app_users row
//
// The routes live in the history of the browser: a deep link that Pages
// answers with index.html finds its screen on the client.
// ---------------------------------------------------------------------------

/** The screens of the interface. */
export type Route =
  | { name: 'login' }
  | { name: 'reset-password' }
  | { name: 'no-access' }
  | { name: 'loads' }
  | { name: 'load'; id: string }
  | { name: 'customers' }
  | { name: 'customer'; id: string }
  | { name: 'transporters' }
  | { name: 'transporter'; id: string }
  | { name: 'git-expiry' }
  | { name: 'not-found' };

/** The event that tells the interface that the route changed. */
export const ROUTE_EVENT = 'tms:route';

/** The shape of the uuid of PostgreSQL - the case of its letters does not matter. */
const UUID = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';

/**
 * The route of an address.
 *
 * @param path the path of the address
 * @returns the route
 */
export function routeFromPath(path: string): Route {
  const clean = path.replace(/\/+$/, '') || '/';

  if (clean === '/login') return { name: 'login' };
  if (clean === '/reset-password') return { name: 'reset-password' };
  if (clean === '/no-access') return { name: 'no-access' };
  if (clean === '/customers') return { name: 'customers' };
  if (clean === '/transporters') return { name: 'transporters' };
  if (clean === '/' || clean === '/loads') return { name: 'loads' };

  // THE LIST OF THE GIT OF THE NEXT THIRTY DAYS
  //   The screen of the GIT is read BEFORE the screen of a transporter: a day
  //   is not a uuid and the list of the GIT may never be read as the detail
  //   of a transporter.
  if (clean === '/transporters/git-expiry') return { name: 'git-expiry' };

  const load = new RegExp(`^/loads/(${UUID})$`).exec(clean);

  if (load) return { name: 'load', id: load[1] };

  const customer = new RegExp(`^/customers/(${UUID})$`).exec(clean);

  if (customer) return { name: 'customer', id: customer[1] };

  const transporter = new RegExp(`^/transporters/(${UUID})$`).exec(clean);

  if (transporter) return { name: 'transporter', id: transporter[1] };

  return { name: 'not-found' };
}

/**
 * The address of a route.
 *
 * @param route the route
 * @returns the path
 */
export function pathFor(route: Route): string {
  switch (route.name) {
    case 'login':
      return '/login';
    case 'reset-password':
      return '/reset-password';
    case 'no-access':
      return '/no-access';
    case 'loads':
      return '/loads';
    case 'load':
      return `/loads/${route.id}`;
    case 'customers':
      return '/customers';
    case 'customer':
      return `/customers/${route.id}`;
    case 'transporters':
      return '/transporters';
    case 'transporter':
      return `/transporters/${route.id}`;
    case 'git-expiry':
      return '/transporters/git-expiry';
    default:
      return '/loads';
  }
}

/**
 * Goes to a route.
 *
 * @param path the path of the route
 */
export function navigate(path: string): void {
  if (window.location.pathname === path) return;

  window.history.pushState({}, '', path);
  window.dispatchEvent(new Event(ROUTE_EVENT));
}

/**
 * Watches the route.
 *
 * @param handler what to do when the route changes
 * @returns the function that stops the watching
 */
export function onRouteChange(handler: () => void): () => void {
  const onPopState = (): void => handler();

  window.addEventListener('popstate', onPopState);
  window.addEventListener(ROUTE_EVENT, handler);

  return () => {
    window.removeEventListener('popstate', onPopState);
    window.removeEventListener(ROUTE_EVENT, handler);
  };
}
