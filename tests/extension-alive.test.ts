import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { createAliveMonitor, isContextInvalidated, type AliveMonitor } from '../src/content/extension-alive';

let alive: boolean;
let m: AliveMonitor;
beforeEach(() => {
  vi.useFakeTimers();
  alive = true;
  m = createAliveMonitor({
    isAlive: () => alive,
    setInterval: (fn, ms) => setInterval(fn, ms),
    clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>),
  });
});
afterEach(() => {
  m.stop();
  vi.useRealTimers();
});

describe('createAliveMonitor', () => {
  it('notices invalidation on the periodic check and notifies once', () => {
    const dead = vi.fn();
    m.onDead(dead);
    vi.advanceTimersByTime(4999);
    alive = false;
    expect(dead).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(dead).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(20000);
    expect(dead).toHaveBeenCalledTimes(1);
    expect(m.isDead()).toBe(true);
  });

  it('check() reports immediately on user actions', () => {
    const dead = vi.fn();
    m.onDead(dead);
    expect(m.check()).toBe(true);
    alive = false;
    expect(m.check()).toBe(false);
    expect(m.check()).toBe(false);
    expect(dead).toHaveBeenCalledTimes(1);
  });

  it('only an invalidated-context error marks the extension dead', () => {
    m.reportError(new Error('Could not establish connection. Receiving end does not exist.'));
    expect(m.isDead()).toBe(false);
    m.reportError(new Error('Extension context invalidated.'));
    expect(m.isDead()).toBe(true);
  });

  it('a listener added after death is called right away', () => {
    alive = false;
    m.check();
    const late = vi.fn();
    m.onDead(late);
    expect(late).toHaveBeenCalledTimes(1);
  });
});

describe('isContextInvalidated', () => {
  it.each([
    ['Extension context invalidated.', true],
    ['Could not establish connection. Receiving end does not exist.', false],
    ['The message port closed before a response was received.', false],
    ['boom', false],
  ])('%s → %s', (message, expected) => {
    expect(isContextInvalidated(new Error(message))).toBe(expected);
  });
});
