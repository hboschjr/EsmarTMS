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
//
// THE COUNTER OF THE RENDERS
//   Every render takes a number and every number is used once.  A read of
//   the database is on its way for a while and the user may sign out in
//   the meantime: a paint that belongs to an old render may never go over
//   the sign in.  The sign out is there to clear an unattended screen.
//
// THE PAINT OF THE SAME PAGE
//   A page that is already on the screen is not painted again: the words of
//   a user who types into the form of the sign in are never thrown away by
//   a paint that shows the same page.  The event INITIAL_SESSION of Supabase
//   is NOT a change of the session - the start has read the session itself -
//   and it may never paint over the sign in.
// ---------------------------------------------------------------------------

import { isAuthPKCECodeVerifierMissingError, type AuthError, type Session } from '@supabase/supabase-js';

import { fetchLegs, fetchLoad, fetchLoads, fetchProfile, fetchRegistrations } from './api';
import type { LegRow, LoadRow } from './api';
import { closeRecord, sessionIsUnchanged, type CloseClient, type CloseStatus, type CloseTable, type SessionSnapshot } from './close';
import { closeOpenConfirms, confirmClose } from './confirm';
import { clear, el } from './dom';
import { ACTIVITY_KEY, createIdleTimer, IDLE_MS, type IdleTimer } from './idle';
import { canClose, routeFor, type Profile } from './roles';
import { navigate, onRouteChange, routeFromPath } from './router';
import { config, supabase } from './supabase';
import { renderLoadDetail } from './views/load-detail';
import { renderLoads } from './views/loads';
import { renderLogin, clearPasswordField } from './views/login';
import { renderNoAccess } from './views/no-access';
import { PROFILE_ERROR, renderProfileError } from './views/profile-error';
import { renderResetPassword, type ResetLinkState } from './views/reset-password';

import './styles.css';

const root = document.getElementById('app');

if (!root) {
  throw new Error('the page carries no #app');
}

const app = root as HTMLElement;

/** The session of the browser - null when nobody is signed in. */
let session: Session | null = null;

/**
 * The id of the user whose session the app is working with - null when
 * nobody is signed in.
 *
 * The session of the browser is SHARED by the tabs: it lives in the local
 * storage, and a reset link that is opened in another tab replaces it with
 * the session of the user of that link.  The app compares the id of every
 * event of the session with this one, and a difference is a change of the
 * session - the open pop-ups of the closing die with it.
 */
let authUserId: string | null = null;

/**
 * The number of the changes of the session that the app has seen.
 *
 * A pop-up of the closing remembers the number of the moment it was opened
 * and may not write when the number has moved on: the session under which
 * the pop-up was opened is not the session of the browser any more.
 */
let authGeneration = 0;

/** The row of app_users of the caller - null when there is none. */
let profile: Profile | null = null;

/** Whether the row of the caller was already read. */
let profileLoaded = false;

/**
 * Whether the row of the caller could not be READ - the server refused or
 * could not be reached.  This is not a user without a role.
 */
let profileFailed = false;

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
 * The message of a pop-up that may not write - the session under which it was
 * opened is not the session of the browser any more.
 */
const SESSION_CHANGED = 'Your session changed. Nothing was saved - please check and try again.';

/**
 * The counter of the renders.
 *
 * EVERY render takes a number and every number is only used once: the
 * number tells whether a render is still the current one.  A read of the
 * database is on its way for a while - and the user may sign out in the
 * meantime.  A paint that belongs to an old render may never go over the
 * sign in: the sign out is there to clear an unattended screen.
 */
let renderCount = 0;

/**
 * The stamp of a render - a painter takes one when it starts and keeps it
 * until it paints.
 */
interface RenderStamp {
  /** The number of the render that took the stamp. */
  readonly count: number;
}

/**
 * Starts a render and takes its stamp.
 *
 * @returns the stamp of the render
 */
function beginRender(): RenderStamp {
  renderCount += 1;

  return { count: renderCount };
}

/**
 * Whether the render of the stamp is still the current one.
 *
 * The render is current when no other render has started since the stamp
 * was taken AND when there is still a session - the session that the
 * onAuthStateChange of Supabase keeps, so that no question is asked again.
 *
 * @param stamp the stamp of the render
 * @returns true when the render may still paint
 */
function isCurrent(stamp: RenderStamp): boolean {
  return stamp.count === renderCount && session !== null;
}

/**
 * The code of the link of the reset - it is in the address of the browser.
 *
 * @returns the code, or null when the address carries none
 */
function resetCode(): string | null {
  try {
    return new URLSearchParams(window.location.search).get('code');
  } catch {
    return null;
  }
}

/**
 * The state of the link of the reset of the password.
 *
 * The page of the new password does not guess why a link does not work: the
 * exchange of the code of the link is the only thing that knows.
 *
 *   'none'          there is no link of the reset in the address
 *   'ok'            the link was exchanged for the session of the recovery
 *   'other-browser' the code VERIFIER of the flow of PKCE is not in this
 *                   browser: the link was opened somewhere else and it can
 *                   never be exchanged
 *   'expired'       the exchange failed: the link has expired or it was
 *                   used already
 */
let resetLink: ResetLinkState = 'none';

/**
 * The state of the link of the reset - read from the result of the exchange
 * of the code.
 *
 * @param error the error of the exchange of the code - null when there was none
 * @param code  the code of the link - null when the address carries none
 * @returns the state of the link
 */
function resetLinkState(error: AuthError | null, code: string | null): ResetLinkState {
  if (error) {
    // The code VERIFIER of the flow of PKCE is not in this browser: the link
    // was opened in another browser and it can never be exchanged.
    if (isAuthPKCECodeVerifierMissingError(error)) return 'other-browser';

    // The exchange could not be CHECKED - the network is broken or the
    // server is down.  The link did NOT expire: it was never checked, and
    // the user may open it again when the connection is back.
    if (isRetryableResetError(error)) return 'failed';

    // Every other refusal of the exchange - the link has expired, it was
    // used already, or the server says no.
    return 'expired';
  }

  if (code === null) return 'none';

  // The exchange worked: the session of the recovery is here.
  if (session !== null) return 'ok';

  // There was a code, the SDK exchanged nothing and there is no session:
  // the code VERIFIER is not in this browser - the link was opened
  // somewhere else.
  return 'other-browser';
}

/**
 * Whether the exchange of the code of the link could not be CHECKED.
 *
 * The SDK says so itself when the fetch of the exchange failed:
 * AuthRetryableFetchError is the error of a call that may be tried again.
 * The same is true of an answer without a status (0 - the request never
 * reached the server) and of the answer of a server that is in trouble
 * (500 and more).
 *
 * A link that comes back with an error CODE was REFUSED by the server - the
 * link expired, the link was used already - and the link may not be blamed
 * for a broken network.  The SDK reports such a refusal with the status 500
 * and with the code in the details of the error.
 *
 * @param error the error of the exchange
 * @returns whether the link may not be blamed for the refusal
 */
function isRetryableResetError(error: AuthError): boolean {
  // A refusal of the server with a code: the link is the problem.
  if (hasErrorCode(error)) return false;

  // The error of a fetch that failed may be tried again - the SDK says so.
  if (error.name === 'AuthRetryableFetchError') return true;

  const status = error.status ?? 0;

  // No answer at all (0) or the answer of a server that is in trouble.
  return status === 0 || status >= 500;
}

/**
 * Whether the refusal of the server carries a code - the code of the link
 * that expired, of the link that was used already.
 *
 * @param error the error of the exchange
 * @returns whether the error carries a code
 */
function hasErrorCode(error: AuthError): boolean {
  if (typeof error.code === 'string' && error.code !== '') return true;

  const details = (error as AuthError & { details?: { code?: string } | null }).details;

  return typeof details?.code === 'string' && details.code !== '';
}

/**
 * Puts a page on the screen.
 *
 * A page that is ALREADY on the screen is not put on the screen again: the
 * words of a user who types into the form of the sign in are not thrown away
 * by a paint that shows the same page.  The page is built and compared with
 * the one on the screen - and only a DIFFERENT page replaces the one that is
 * there.
 *
 * @param node the page
 */
function paint(node: HTMLElement): void {
  // The page on the screen and the page that is about to be painted are the
  // SAME page - the user may be typing in it: the page stays as it is.
  //
  // BUT ONLY WHEN THE USER MAY BE TYPING IN IT.  The words of a user live in
  // the fields of the DOM and not in its markup, so the form of the sign in,
  // of the forgotten password and of the new password survives every paint
  // that shows the same screen.
  //
  // Every other page is painted again, ALWAYS.  The rows of the list of the
  // loads carry no id in their markup: two loads with the same text have the
  // same HTML, a page that is not painted again keeps the OLD buttons, and
  // the button of the row then closes a load that is not the load of that
  // row any more (KM1).
  if (app.innerHTML === node.outerHTML && app.querySelector('form') !== null) return;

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
 *
 * BOTH sign outs - the idle one and the one of the "Log out" button - sign
 * THIS device out only: the scope of the calls is "local".  This is the
 * decision of Max of 23 Nov: a user who logs out on purpose is out of his own
 * device and keeps the session of his other devices.  A "sign out everywhere"
 * button may come later as a button of its own.
 */
async function handleIdle(): Promise<void> {
  idleNotice = 'You were logged out after 30 minutes without activity.';

  // The pop-ups of the closing die with the session: their YES may not
  // write under the next session and they may not block the sign in.
  closeOpenConfirms();

  await supabase.auth.signOut({ scope: 'local' });

  // The paints that are on their way may not paint over the sign in.
  renderCount += 1;
}

/**
 * The sign out of the "Log out" button - THIS device only, like the idle
 * logout.
 */
async function handleLogout(): Promise<void> {
  // The pop-ups of the closing die with the session: their YES may not
  // write under the next session and they may not block the sign in.
  closeOpenConfirms();

  await supabase.auth.signOut({ scope: 'local' });

  // The paints that are on their way may not paint over the sign in.
  renderCount += 1;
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
    clearPasswordField();
    await render();

    return;
  }

  const { data, error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    loginError = error.message;

    // THE PASSWORD OF A REFUSED SIGN IN GOES AWAY - the page on the screen
    // is the same page when the refusal of the server carries the same
    // words, and the page is not painted again.  The password of the user
    // may not stay in the field for the next person at this computer.
    clearPasswordField();

    await render();

    return;
  }

  // The user that is signed in now - the events of the session of the SDK
  // are compared with this id, and a difference is a change of the session.
  if (data.session) {
    authUserId = data.session.user.id;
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

  // THE SESSION UNDER WHICH THE POP-UP WAS OPENED - the pop-up may not write
  // under a session that is not this one.
  const snapshot: SessionSnapshot = {
    userId: session?.user.id ?? null,
    generation: authGeneration,
  };

  try {
    const result = await closeRecord(
      supabase as unknown as CloseClient,
      table,
      id,
      status,
      async (question: CloseStatus) => {
        const answer = await confirmClose(question);

        if (!answer) return false;

        // THE CHECK RIGHT BEFORE THE WRITE.
        //
        // The session of the browser is SHARED by the tabs and a write in
        // THIS tab fires no event of the storage: the app may not know of a
        // session that changed.  The session is therefore read from the
        // storage of the browser - the storage that the other tab writes
        // into - and it is compared with the session of the click.
        //
        // Nothing is written when ONE of the three does not hold:
        //   * the number of the changes of the session is the same - no
        //     event of the session came in between;
        //   * the session of the app is the session of the click;
        //   * the session of the STORAGE is the session of the click.
        const storedUserId = (await supabase.auth.getSession()).data.session?.user.id ?? null;

        const unchanged = await sessionIsUnchanged(
          snapshot,
          { userId: session?.user.id ?? null, generation: authGeneration },
          storedUserId,
        );

        if (!unchanged) {
          // NOTHING IS WRITTEN - and the user is told that nothing was saved.
          if (session !== null) {
            errors.set(id, SESSION_CHANGED);
          }

          return false;
        }

        return true;
      },
    );

    // The user may have signed out while the write was on its way: then the
    // record is not read again and nothing is painted over the sign in.
    //
    // A RENDER in the meantime is NOT a reason to drop the answer: the
    // answer of the server belongs to the record and not to the render - a
    // render that happens on its own (the switch of the tab, the refresh of
    // the token) may never hide a refusal of the GIT invariant or a load
    // that was delivered.
    if (session === null) return;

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
 *
 * @param stamp the stamp of the render
 */
async function paintLoads(stamp: RenderStamp): Promise<void> {
  let loads;

  try {
    loads = await fetchLoads();
  } catch (error) {
    if (!isCurrent(stamp)) return;

    paintFailure(error);

    return;
  }

  // The read took time.  The render may not be the current one any more and
  // the user may have signed out in the meantime: then NOTHING is painted -
  // the data of the business never goes over the sign in.
  if (!isCurrent(stamp)) return;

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
 * @param id    the id of the load
 * @param stamp the stamp of the render
 */
async function paintLoad(id: string, stamp: RenderStamp): Promise<void> {
  let load: LoadRow | null;
  let legs: LegRow[];

  try {
    // The load and its legs are asked for together: the answer of the legs
    // is on its way while the answer of the load is still on its way.
    [load, legs] = await Promise.all([fetchLoad(id), fetchLegs(id)]);
  } catch (error) {
    if (!isCurrent(stamp)) return;

    paintFailure(error);

    return;
  }

  // The reads took time.  The render may not be the current one any more and
  // the user may have signed out in the meantime: then NOTHING is painted -
  // the data of the business never goes over the sign in.
  if (!isCurrent(stamp)) return;

  if (!load) {
    navigate('/loads');

    return;
  }

  let registrations: Map<string, string>;

  try {
    registrations = await fetchRegistrations(
      legs.map((leg) => leg.vehicle_id).filter((value): value is string => typeof value === 'string'),
    );
  } catch (error) {
    if (!isCurrent(stamp)) return;

    paintFailure(error);

    return;
  }

  if (!isCurrent(stamp)) return;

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
  // EVERY render takes a number: it tells the painters of an older render
  // that their screen is not on the page any more.
  const stamp = beginRender();
  const route = routeFromPath(window.location.pathname);

  // The page of the new password is shown with a session and without one.
  if (route.name === 'reset-password') {
    // The state of the link is read from the exchange of the code: a link
    // that was opened in another browser and a link that expired are two
    // different reasons, and a link that does not work shows NO form.
    paint(
      renderResetPassword({
        error: resetError,
        link: resetLink,
        onSubmit: (password) => {
          void handleResetPassword(password);
        },
        onBack: () => navigate('/login'),
      }),
    );

    return;
  }

  if (!session) {
    stopIdle();
    profile = null;
    profileLoaded = false;
    profileFailed = false;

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
    let loaded: Profile | null = null;
    let failed = false;

    try {
      loaded = await fetchProfile(session.user.id);
    } catch {
      failed = true;
    }

    // The read took time: the render may not be the current one any more and
    // the user may have signed out in the meantime.
    if (!isCurrent(stamp)) return;

    profile = loaded;
    profileFailed = failed;
    profileLoaded = true;
    startIdle();
  }

  // A broken read of the profile is NOT a user without a role: the server
  // could not be reached.  The user is told that his access could not be
  // loaded and he may try again - the page of no access is only for a row
  // of app_users that really says so.
  if (profileFailed) {
    paint(
      renderProfileError({
        message: PROFILE_ERROR,
        onRetry: () => {
          // The row is read again from the server.
          profileLoaded = false;
          profileFailed = false;

          void render();
        },
        onLogout: () => {
          void handleLogout();
        },
      }),
    );

    return;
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
    await paintLoad(route.id, stamp);
    return;
  }

  await paintLoads(stamp);
}

/**
 * Watches the session of Supabase.
 */
supabase.auth.onAuthStateChange((event, nextSession) => {
  // THE CHANGE OF THE SESSION IS SEEN AT ONCE - and the pop-ups of the
  // closing die with it, in THIS task and not in the next one.
  //
  // The session of the browser is SHARED by the tabs: a reset link that is
  // opened in another tab replaces the session of this tab with the session
  // of the user of that link.  That exchange does not sign anybody out - it
  // brings the event PASSWORD_RECOVERY - and the pop-up of the closing lived
  // on, because it sits in the body of the page and not in the interface.
  // Its YES then wrote with the token of the OTHER user: supabase-js reads
  // the token of every call from the storage of the browser.
  //
  // The answer is SYNCHRONOUS on purpose: a sign out of another tab may not
  // be answered one task later (KM2), and a pop-up that waits for the next
  // tick of the clock may be clicked in the meantime.
  const nextUserId = nextSession?.user.id ?? null;

  if (event === 'SIGNED_OUT' || event === 'PASSWORD_RECOVERY' || nextUserId !== authUserId) {
    authGeneration += 1;

    // The pop-ups of the closing die with the session: their YES may not
    // write under the next session and they may not block the sign in.
    closeOpenConfirms();
  }

  authUserId = nextUserId;

  // The callback of the auth state may not await another call of Supabase:
  // the work happens in the next tick of the clock.
  window.setTimeout(() => {
    if (event === 'SIGNED_OUT') {
      // The pop-ups of the closing die with the session: their YES may not
      // write under the next session and they may not block the sign in.
      closeOpenConfirms();

      // The paints that are on their way may not paint over the sign in.
      renderCount += 1;

      session = null;
      profile = null;
      profileLoaded = false;
      profileFailed = false;
      stopIdle();

      navigate('/login');
      void render();

      return;
    }

    // THE SESSION OF THE START IS NOT A CHANGE OF THE SESSION.
    //   The event INITIAL_SESSION is the SDK saying: "this is the session
    //   that the browser has".  The start of the interface has read that
    //   session itself (start() -> getSession) and has painted the screen of
    //   it.  A paint here paints the sign in a SECOND time - and a user who
    //   typed in between the two paints loses every word: the second form is
    //   empty, the click on "Sign in" finds nothing to send and NO request
    //   ever leaves the browser.
    //
    //   The session is still taken (the SDK may know it before the start has
    //   read it) but the page is left alone: the screen of the start stays.
    if (event === 'INITIAL_SESSION') {
      if (nextSession !== null) session = nextSession;

      return;
    }

    session = nextSession;
    profileLoaded = false;

    if (event === 'PASSWORD_RECOVERY') {
      // The link of the reset was exchanged for a session: the new password
      // may be set now.  The page of the new password is shown with and
      // without a session.
      navigate('/reset-password');
    }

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
  // The code of the link of the reset is read BEFORE the SDK looks at the
  // address of the browser: a link that is exchanged well takes its code
  // out of the address.
  const code = resetCode();

  // The SDK looks at the address of the browser and exchanges the code of
  // the link of the reset for a session.  The result of that exchange is
  // the ONLY thing that tells the reasons of a link that does not work
  // apart: the code VERIFIER of the flow of PKCE is not in this browser
  // (the link was opened elsewhere) or the server refused the code (the
  // link has expired or it was used already).
  const { error } = await supabase.auth.initialize();

  const { data } = await supabase.auth.getSession();

  session = data.session;

  // The id of the user of that session - the events of the session of the
  // SDK are compared with it, and a difference is a change of the session.
  authUserId = session?.user.id ?? null;

  resetLink = resetLinkState(error, code);

  await render();
}

void start();
