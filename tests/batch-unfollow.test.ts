import { afterEach, beforeEach, it, expect, vi } from 'vitest';
import { createBatchUnfollower, type BatchUnfollower } from '../src/content/batch-unfollow';
import type { UnfollowResult } from '../src/content/unfollow';
import type { FollowUser } from '../src/shared/types';
import { makeUser } from './fixtures/users';

const users = (n: number) => Array.from({ length: n }, (_, i) => makeUser({ uid: `u${i}` }));
let unfollow: ReturnType<typeof vi.fn<(u: FollowUser) => Promise<UnfollowResult>>>;
let batch: BatchUnfollower;

beforeEach(() => {
  vi.useFakeTimers();
  unfollow = vi.fn<(u: FollowUser) => Promise<UnfollowResult>>().mockResolvedValue({ ok: true });
  batch = createBatchUnfollower({
    unfollower: { unfollow },
    timers: { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) },
    now: () => Date.now(),
  });
});
afterEach(() => vi.useRealTimers());

it('unfollows one by one, at least 3 seconds apart', async () => {
  batch.start(users(3));
  await vi.advanceTimersByTimeAsync(0);
  expect(unfollow).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(2999);
  expect(unfollow).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(unfollow).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(3000);
  expect(unfollow.mock.calls.map(([u]) => u.uid)).toEqual(['u0', 'u1', 'u2']);
  expect(batch.state()).toEqual({ status: 'finished', reason: 'completed', total: 3, done: 3, failed: 0 });
});

it('handles at most 200 accounts per run', async () => {
  batch.start(users(250));
  expect(batch.state()).toMatchObject({ status: 'running', total: 200 });
  await vi.advanceTimersByTimeAsync(200 * 3000);
  expect(unfollow).toHaveBeenCalledTimes(200);
  expect(batch.state()).toMatchObject({ status: 'finished', reason: 'completed', done: 200 });
});

it('stop ends the run during the wait', async () => {
  batch.start(users(3));
  await vi.advanceTimersByTimeAsync(0);
  batch.stop();
  await vi.advanceTimersByTimeAsync(0);
  expect(batch.state()).toEqual({ status: 'finished', reason: 'stopped', total: 3, done: 1, failed: 0 });
  await vi.advanceTimersByTimeAsync(10000);
  expect(unfollow).toHaveBeenCalledTimes(1);
});

it('three failures in a row stop the run', async () => {
  unfollow.mockResolvedValue({ ok: false, reason: 'error', message: 'status_code 2096' });
  batch.start(users(5));
  await vi.advanceTimersByTimeAsync(20000);
  expect(unfollow).toHaveBeenCalledTimes(3);
  expect(batch.state()).toMatchObject({ status: 'finished', reason: 'tooManyFailures', failed: 3, done: 0 });
});

it('isolated failures are skipped and counted', async () => {
  unfollow
    .mockResolvedValueOnce({ ok: false, reason: 'error', message: 'x' })
    .mockResolvedValueOnce({ ok: true })
    .mockResolvedValueOnce({ ok: false, reason: 'error', message: 'x' })
    .mockResolvedValueOnce({ ok: true });
  batch.start(users(4));
  await vi.advanceTimersByTimeAsync(20000);
  expect(batch.state()).toEqual({ status: 'finished', reason: 'completed', total: 4, done: 2, failed: 2 });
});

it('a blocked unfollow (sync running) stops the run with its message', async () => {
  unfollow.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false, reason: 'blocked', message: '同步进行中，暂时不能取关' });
  batch.start(users(3));
  await vi.advanceTimersByTimeAsync(10000);
  expect(batch.state()).toEqual({ status: 'finished', reason: 'blocked', message: '同步进行中，暂时不能取关', total: 3, done: 1, failed: 0 });
  expect(unfollow).toHaveBeenCalledTimes(2);
});

it('a too-fast refusal is retried after the single-unfollow interval', async () => {
  unfollow.mockResolvedValueOnce({ ok: false, reason: 'too_fast' }).mockResolvedValueOnce({ ok: true });
  batch.start(users(1));
  await vi.advanceTimersByTimeAsync(0);
  expect(unfollow).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1500);
  expect(unfollow).toHaveBeenCalledTimes(2);
  expect(batch.state()).toMatchObject({ status: 'finished', reason: 'completed', done: 1 });
});

it('ignores start while a run is in progress and reports the current account', async () => {
  let seen: string | null = null;
  unfollow.mockImplementation(async () => {
    const s = batch.state();
    seen = s.status === 'running' ? s.current : null;
    return { ok: true };
  });
  batch.start(users(2));
  batch.start(users(5));
  await vi.advanceTimersByTimeAsync(0);
  expect(seen).toBe('u0');
  expect(batch.state()).toMatchObject({ status: 'running', total: 2 });
});
