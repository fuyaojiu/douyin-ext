import { describe, it, expect, vi } from 'vitest';
import { createWriteFailureMonitor } from '../src/content/write-failures';
import { createAppDeps } from '../src/content/deps';
import { createBridge } from '../src/content/bridge';
import { createMemoryStorage, type StorageAreaLike } from '../src/shared/memory-storage';

// 磁盘写满时 chrome.storage 实际抛出的错误
const NO_SPACE = new Error('IO error: .../000022.log: FILE_ERROR_NO_SPACE (ChromeMethodBFE: 3::WritableFileAppend::8)');
const INVALIDATED = new Error('Extension context invalidated.');

function failingArea(error: unknown): StorageAreaLike {
  const mem = createMemoryStorage();
  return {
    get: mem.get,
    set: () => Promise.reject(error),
    remove: () => Promise.reject(error),
  };
}

describe('createWriteFailureMonitor', () => {
  it('notifies when set fails and still rejects to the caller', async () => {
    const m = createWriteFailureMonitor();
    const failed = vi.fn();
    m.onFailure(failed);
    await expect(m.wrap(failingArea(NO_SPACE)).set({ a: 1 })).rejects.toBe(NO_SPACE);
    expect(failed).toHaveBeenCalledTimes(1);
  });

  it('notifies when remove fails', async () => {
    const m = createWriteFailureMonitor();
    const failed = vi.fn();
    m.onFailure(failed);
    await expect(m.wrap(failingArea(NO_SPACE)).remove('a')).rejects.toBe(NO_SPACE);
    expect(failed).toHaveBeenCalledTimes(1);
  });

  it('stays quiet when writes succeed and reads pass through', async () => {
    const m = createWriteFailureMonitor();
    const failed = vi.fn();
    m.onFailure(failed);
    const area = m.wrap(createMemoryStorage());
    await area.set({ a: 1 });
    expect(await area.get('a')).toEqual({ a: 1 });
    await area.remove('a');
    expect(await area.get('a')).toEqual({});
    expect(failed).not.toHaveBeenCalled();
  });

  it('leaves invalidated-context errors to the alive monitor', async () => {
    const m = createWriteFailureMonitor();
    const failed = vi.fn();
    m.onFailure(failed);
    await expect(m.wrap(failingArea(INVALIDATED)).set({ a: 1 })).rejects.toBe(INVALIDATED);
    expect(failed).not.toHaveBeenCalled();
  });

  it('stops notifying after unsubscribe', async () => {
    const m = createWriteFailureMonitor();
    const failed = vi.fn();
    m.onFailure(failed)();
    await expect(m.wrap(failingArea(NO_SPACE)).set({ a: 1 })).rejects.toBe(NO_SPACE);
    expect(failed).not.toHaveBeenCalled();
  });
});

describe('createAppDeps', () => {
  it('reports a failed store write, e.g. recording an unfollow made on the Douyin page', async () => {
    const deps = createAppDeps({
      bridge: createBridge({ post: () => {}, listen: () => () => {} }),
      storage: failingArea(NO_SPACE),
      runtime: { start: () => {}, stop: () => {} },
      openTabs: () => {},
      alive: { check: () => true, reportError: () => {}, isDead: () => false, onDead: () => () => {}, stop: () => {} },
    });
    const failed = vi.fn();
    deps.writeFailures.onFailure(failed);
    await expect(deps.store.addUnfollowed('a')).rejects.toBe(NO_SPACE);
    expect(failed).toHaveBeenCalledTimes(1);
  });
});
