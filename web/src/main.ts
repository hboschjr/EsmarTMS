// ---------------------------------------------------------------------------
// src/main.ts - the wiring of the interface.
//
// THE ORDER OF THE THINGS
//
//   1. the session of Supabase decides whether there is a user at all;
//   2. the role comes from the ONE row of app_users that belongs to the
//      caller - never from Auth, never from a claim of the token;
//   3. a user without a usable row gets the screen of no access and NOT ONE
//      question of the business data;
//   4. every closing goes through closeRecord and the wording of Herman;
//   5. after a write the record is read again from the server - the
//      interface never believes its own state.
// ---------------------------------------------------------------------------

import type { Session } from '@supabase/supabase-js';

import { fetchLegs, fetchLoad, fetchLoads, fetchProfile, fetchRegistrations } from './api';
import { closeRecord, type CloseClient, type CloseStatus, type CloseTable } from './close';
import { confirmClose } from './confirm';
import { clear, el } from './dom';
import { ACTIVITY_KEY, createIdleTimer, IDLE_MS, type IdleTimer } from './idle';
import { canClose, routeFor, type Profile } from './roles';
import { navigate, onRouteChange, routeFromPath } from './router';
import { config, supabase } from './supabase';
import { renderLoadDetail } from './views/load-detail';
import { renderLoads } from './views/loads';
import { renderLogin } from './views/login';
import { renderNoAccess } from './views/no-access';
import { renderResetPassword } from './views/reset-password';

import './styles.css';

const root = document.getElementById('app');

if (!root) {
  throw new Error('the page carries no #app');
}

const app = root as HTMLElement;

/** The session of the browser - null when nobody is signed in. */
let session: Session | null = null;

/** The row of app_users of the caller - null when there is none. */
let profile: Profile | null = null;

/** Whether the row of the caller was already read. */
let profileLoaded = false;

/** The timer of the idle logout. */
let idleTimer: IdleTimer | null = null;

/** The notice that the idle logout leaves on the sign in. */
let idleNotice: string | null = null;

/** The message of the last refusal of the sign in. */
let loginError: string | null = null;

/** The message of the last password reset. */
let forgotMessage: string | null = null;

/** The message of the last refusal of the new password. */
let resetError: string | null = null;

/** The message of the last action that the server refused. */
const errors = new Map<string, string>();

/**
 * Puts a page on the screen.
 *
 * @param node the page
 */
function paint(node: HTMLElement): void {
  clear(app);
  app.appendChild(node);
}

/**
 * Starts the timer of the idle logout.
 */
function startIdle(): void {
  if (idleTimer) return;

  idleTimer = createIdleTimer({
    timeoutMs: IDLE_MS,
    onTimeout: () => {
      void handleIdle();
    },
    storage: window.localStorage,
    win: window,
  });
}

/**
 * Stops the timer of the idle logout.
 */
function stopIdle(): void {
  if (!idleTimer) return;

  idleTimer.stop();
  idleTimer = null;
}

/**
 * Writes the moment of the last activity into the local storage.
 *
 * The key is the one that the timer of the idle logout reads - and it is the
 * one that the tabs of one browser SHARE: a sign in in one tab keeps the
 * timer of the other tabs alive.
 *
 * @param now the moment of the activity - the clock of the browser
 */
function writeActivity(now: number = Date.now()): void {
  try {
    window.localStorage.setItem(ACTIVITY_KEY, String(now));
  } catch {
    // A storage that refuses the write (private mode, a full disk) does not
    // stop the sign in - only the timer of this tab loses the moment.
  }
}

/**
 * The idle logout: the session goes and the sign in says why.
 */
async function handleIdle(): Promise<void> {
  idleNotice = 'You were logged out after 30 minutes without activity.';

  await supabase.auth.signOut();
}

/**
 * The sign out.
 */
async function handleLogout(): Promise<void> {
  await supabase.auth.signOut();
}

/**
 * The sign in - with the password only.  The browser never creates a user.
 *
 * @param email    the email address
 * @param password the password
 */
async function handleSignIn(email: string, password: string): Promise<void> {
  loginError = null;

  if (email === '' || password === '') {
    loginError = 'Enter the email address and the password.';
    await render();

    return;
  }

  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    loginError = error.message;
    await render();

    return;
  }

  idleNotice = null;

  // THE SIGN IN IS AN ACTIVITY - the moment of the last activity is written
  // into the local storage BEFORE the timer of the idle logout starts.  The
  // timer reads that key when it starts: an old key would fire the timer at
  // once and the user would be thrown out again within a second.
  writeActivity();
}

/**
 * The link of the password reset.
 *
 * @param email the email address
 */
async function handleForgot(email: string): Promise<void> {
  loginError = null;
  forgotMessage = null;

  if (email === '') {
    loginError = 'Enter the email address of your account first.';
    await render();

    return;
  }

  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${config.siteUrl}/reset-password`,
  });

  if (error) {
    loginError = error.message;
  } else {
    forgotMessage = 'A link to set a new password is on its way to your inbox.';
  }

  await render();
}

/**
 * The new password, after the link of the reset.
 *
 * @param password the new password
 */
async function handleResetPassword(password: string): Promise<void> {
  resetError = null;

  const { error } = await supabase.auth.updateUser({ password });

  if (error) {
    resetError = error.message;
    await render();

    return;
  }

  navigate('/loads');
}

/**
 * Closes a load or a leg.
 *
 * @param table  the table of the record
 * @param id     the id of the record
 * @param status the status that the record would get
 * @param button the button that was clicked - it is disabled while the write
 *               runs, so that the record is never written twice
 */
async function handleClose(
  table: CloseTable,
  id: string,
  status: CloseStatus,
  button: HTMLButtonElement,
): Promise<void> {
  button.disabled = true;
  errors.delete(id);

  try {
    const result = await closeRecord(
      supabase as unknown as CloseClient,
      table,
      id,
      status,
      confirmClose,
    );

    if (!result.ok && result.message) {
      // The refusal of the server, unchanged, next to the record.
      errors.set(id, result.message);
    }

    // Whether the write worked or was refused, the record is read again from
    // the server: the interface never believes its own state.
    await render();
  } finally {
    button.disabled = false;
  }
}

/**
 * Paints the page that says that the database could not be reached.
 *
 * @param error the error
 */
function paintFailure(error: unknown): void {
  const message = error instanceof Error ? error.message : 'The database could not be reached.';

  paint(
    el(
      'main',
      { class: 'page page-narrow' },
      el('h1', {}, 'Esmar TMS'),
      el('p', { class: 'alert', role: 'alert' }, message),
    ),
  );
}

/**
 * Paints the list of the loads.
 */
async function paintLoads(): Promise<void> {
  let loads;

  try {
    loads = await fetchLoads();
  } catch (error) {
    paintFailure(error);
    return;
  }

  paint(
    renderLoads({
      loads,
      mayClose: canClose(profile?.role),
      errors,
      onOpen: (id) => navigate(`/loads/${id}`),
      onClose: handleClose,
      onLogout: () => {
        void handleLogout();
      },
    }),
  );
}

/**
 * Paints the detail of a load with its legs.
 *
 * @param id the id of the load
 */
async function paintLoad(id: string): Promise<void> {
  let load;
  let legs;
  let registrations;

  try {
    load = await fetchLoad(id);

    if (!load) {
      navigate('/loads');
      return;
    }

    legs = await fetchLegs(id);
    registrations = await fetchRegistrations(
      legs.map((leg) => leg.vehicle_id).filter((value): value is string => typeof value === 'string'),
    );
  } catch (error) {
    paintFailure(error);
    return;
  }

  paint(
    renderLoadDetail({
      load,
      legs,
      registrations,
      mayClose: canClose(profile?.role),
      errors,
      onClose: handleClose,
      onBack: () => navigate('/loads'),
    }),
  );
}

/**
 * Paints the screen that the route and the role of the caller ask for.
 */
async function render(): Promise<void> {
  const route = routeFromPath(window.location.pathname);

  // The page of the new password is shown with a session and without one.
  if (route.name === 'reset-password') {
    paint(
      renderResetPassword({
        error: resetError,
        onSubmit: (password) => {
          void handleResetPassword(password);
        },
      }),
    );

    return;
  }

  if (!session) {
    stopIdle();
    profile = null;
    profileLoaded = false;

    if (route.name === 'login') {
      paint(
        renderLogin({
          notice: idleNotice,
          error: loginError,
          message: forgotMessage,
          onSignIn: (email, password) => {
            void handleSignIn(email, password);
          },
          onForgot: (email) => {
            void handleForgot(email);
          },
        }),
      );

      return;
    }

    navigate('/login');

    return;
  }

  if (!profileLoaded) {
    try {
      profile = await fetchProfile(session.user.id);
    } catch {
      profile = null;
    }

    profileLoaded = true;
    startIdle();
  }

  const screen = routeFor(profile);

  // No access: NOT ONE question of the business data runs from here.
  if (screen === 'no-access') {
    if (route.name !== 'no-access') {
      navigate('/no-access');
      return;
    }

    paint(
      renderNoAccess({
        onLogout: () => {
          void handleLogout();
        },
      }),
    );

    return;
  }

  if (route.name !== 'loads' && route.name !== 'load') {
    navigate('/loads');
    return;
  }

  if (route.name === 'load') {
    await paintLoad(route.id);
    return;
  }

  await paintLoads();
}

/**
 * Watches the session of Supabase.
 */
supabase.auth.onAuthStateChange((event, nextSession) => {
  // The callback of the auth state may not await another call of Supabase:
  // the work happens in the next tick of the clock.
  window.setTimeout(() => {
    if (event === 'SIGNED_OUT') {
      session = null;
      profile = null;
      profileLoaded = false;
      stopIdle();

      navigate('/login');
      void render();

      return;
    }

    session = nextSession;
    profileLoaded = false;

    void render();
  }, 0);
});

onRouteChange(() => {
  void render();
});

/**
 * Starts the interface.
 */
async function start(): Promise<void> {
  const { data } = await supabase.auth.getSession();

  session = data.session;

  await render();
}

void start();
