import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { IDLE_MS, createIdleTimer } from '../src/idle';

const KEY = 'tms:lastActivity';

beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  window.localStorage.clear();
});

/** Fires an activity event the way a browser does. */
function activity(type: string): void {
  document.dispatchEvent(new Event(type, { bubbles: true }));
}

/** Fires the storage event of another tab. */
function otherTabWrote(): void {
  window.dispatchEvent(
    new StorageEvent('storage', {
      key: KEY,
      newValue: String(Date.now()),
      storageArea: window.localStorage,
    }),
  );
}

describe('the idle timeout', () => {
  it('is thirty minutes', () => {
    expect(IDLE_MS).toBe(30 * 60 * 1000);
  });

  it('is the default timeout of the timer', () => {
    const onTimeout = vi.fn();
    const timer = createIdleTimer({ onTimeout, storage: window.localStorage, win: window });

    vi.advanceTimersByTime(IDLE_MS - 1);
    expect(onTimeout).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onTimeout).toHaveBeenCalledTimes(1);

    timer.stop();
  });
});

describe('the idle timer - the timeout', () => {
  it('fires once and only once when nothing happens', () => {
    const onTimeout = vi.fn();
    const timer = createIdleTimer({
      timeoutMs: 1000,
      onTimeout,
      storage: window.localStorage,
      win: window,
      now: () => Date.now(),
    });

    vi.advanceTimersByTime(999);
    expect(onTimeout).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onTimeout).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(60_000);
    expect(onTimeout).toHaveBeenCalledTimes(1);

    timer.stop();
  });
});

describe('the idle timer - the activity of this tab', () => {
  const events = ['mousemove', 'keydown', 'pointerdown', 'touchstart', 'scroll'];

  for (const type of events) {
    it(`resets the timer on a ${type}`, () => {
      const onTimeout = vi.fn();
      const timer = createIdleTimer({
        timeoutMs: 1000,
        onTimeout,
        storage: window.localStorage,
        win: window,
        now: () => Date.now(),
      });

      vi.advanceTimersByTime(900);
      activity(type);

      vi.advanceTimersByTime(999);
      expect(onTimeout).not.toHaveBeenCalled();

      vi.advanceTimersByTime(1);
      expect(onTimeout).toHaveBeenCalledTimes(1);

      timer.stop();
    });
  }

  it('writes the moment of the activity into the local storage', () => {
    const onTimeout = vi.fn();
    const timer = createIdleTimer({
      timeoutMs: 1000,
      onTimeout,
      storage: window.localStorage,
      win: window,
      now: () => Date.now(),
    });

    expect(window.localStorage.getItem(KEY)).toBeNull();

    activity('mousemove');

    expect(window.localStorage.getItem(KEY)).not.toBeNull();

    timer.stop();
  });
});

describe('the idle timer - the activity of another tab', () => {
  it('resets the timer when another tab writes the key', () => {
    const onTimeout = vi.fn();
    const timer = createIdleTimer({
      timeoutMs: 1000,
      onTimeout,
      storage: window.localStorage,
      win: window,
      now: () => Date.now(),
    });

    vi.advanceTimersByTime(900);
    otherTabWrote();

    vi.advanceTimersByTime(999);
    expect(onTimeout).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onTimeout).toHaveBeenCalledTimes(1);

    timer.stop();
  });

  it('ignores a storage event of another key', () => {
    const onTimeout = vi.fn();
    const timer = createIdleTimer({
      timeoutMs: 1000,
      onTimeout,
      storage: window.localStorage,
      win: window,
      now: () => Date.now(),
    });

    vi.advanceTimersByTime(900);
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: 'some-other-key',
        newValue: String(Date.now()),
        storageArea: window.localStorage,
      }),
    );

    vi.advanceTimersByTime(100);
    expect(onTimeout).toHaveBeenCalledTimes(1);

    timer.stop();
  });

  it('fires once when the activity stops in every tab', () => {
    const onTimeout = vi.fn();
    const timer = createIdleTimer({
      timeoutMs: 1000,
      onTimeout,
      storage: window.localStorage,
      win: window,
      now: () => Date.now(),
    });

    vi.advanceTimersByTime(500);
    activity('keydown');
    vi.advanceTimersByTime(500);
    otherTabWrote();
    vi.advanceTimersByTime(999);

    expect(onTimeout).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onTimeout).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(60_000);
    expect(onTimeout).toHaveBeenCalledTimes(1);

    timer.stop();
  });
});

describe('the idle timer - stop', () => {
  it('removes the listeners', () => {
    const onTimeout = vi.fn();
    const timer = createIdleTimer({
      timeoutMs: 1000,
      onTimeout,
      storage: window.localStorage,
      win: window,
      now: () => Date.now(),
    });

    timer.stop();

    activity('mousemove');
    expect(window.localStorage.getItem(KEY)).toBeNull();

    vi.advanceTimersByTime(60_000);
    expect(onTimeout).not.toHaveBeenCalled();
  });
});
