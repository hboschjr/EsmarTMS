// ---------------------------------------------------------------------------
// src/idle.ts - the idle logout of thirty minutes.
//
// Herman's answer of 22 Nov: the interface logs the user out after THIRTY
// MINUTES without activity.
//
// The moment of the last activity is kept in the local storage, under
// tms:lastActivity, so that the tabs of one browser share the one clock: the
// activity in any tab resets the timer in every tab.
// ---------------------------------------------------------------------------

/** The idle timeout of thirty minutes, in milliseconds. */
export const IDLE_MS = 30 * 60 * 1000;

/** The key of the local storage that carries the moment of the last activity. */
export const ACTIVITY_KEY = 'tms:lastActivity';

/** The events of the user that count as activity. */
const ACTIVITY_EVENTS = ['mousemove', 'keydown', 'pointerdown', 'touchstart', 'scroll'];

/** The options of the timer. */
export interface IdleTimerOptions {
  timeoutMs?: number;
  onTimeout: () => void;
  storage: Storage;
  win: Window;
  now?: () => number;
}

/** The timer of the idle logout. */
export interface IdleTimer {
  stop(): void;
}

/**
 * Starts the timer of the idle logout.
 *
 * @param options the options of the timer
 * @returns the timer
 */
export function createIdleTimer(options: IdleTimerOptions): IdleTimer {
  const timeoutMs = options.timeoutMs ?? IDLE_MS;
  const now = options.now ?? (() => Date.now());
  const { storage, win } = options;

  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let fired = false;
  let lastWritten = Number.NEGATIVE_INFINITY;

  const stored = storage.getItem(ACTIVITY_KEY);
  const parsed = stored === null ? Number.NaN : Number(stored);

  let lastActivity = Number.isFinite(parsed) && parsed > 0 ? parsed : now();

  const schedule = (): void => {
    if (stopped) return;

    if (timer !== undefined) clearTimeout(timer);

    const elapsed = now() - lastActivity;
    const remaining = timeoutMs - elapsed;

    timer = setTimeout(check, remaining > 0 ? remaining : 0);
  };

  const check = (): void => {
    if (stopped) return;

    const elapsed = now() - lastActivity;

    if (elapsed >= timeoutMs) {
      if (fired) return;

      fired = true;
      options.onTimeout();

      return;
    }

    schedule();
  };

  const touch = (): void => {
    if (stopped) return;

    lastActivity = now();

    // The moment of the activity is written at most once a second - a mouse
    // that moves fires an event many times a second.
    if (now() - lastWritten >= 1000) {
      lastWritten = now();

      try {
        storage.setItem(ACTIVITY_KEY, String(lastActivity));
      } catch {
        // A storage that refuses the write (private mode, a full disk) does
        // not stop the timer of this tab.
      }
    }

    schedule();
  };

  const onStorage = (event: StorageEvent): void => {
    if (event.key !== ACTIVITY_KEY) return;

    // Another tab of the same browser was active.
    touch();
  };

  const onActivity = (): void => {
    touch();
  };

  for (const name of ACTIVITY_EVENTS) {
    win.document.addEventListener(name, onActivity);
  }

  win.addEventListener('storage', onStorage);

  schedule();

  return {
    stop(): void {
      stopped = true;

      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }

      for (const name of ACTIVITY_EVENTS) {
        win.document.removeEventListener(name, onActivity);
      }

      win.removeEventListener('storage', onStorage);
    },
  };
}
