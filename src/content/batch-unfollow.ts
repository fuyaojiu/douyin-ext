import type { FollowUser } from '../shared/types';
import { UNFOLLOW_MIN_INTERVAL_MS, type Unfollower } from './unfollow';

// 批量取关：逐个调用单个取关，两次开始至少隔 3 秒，每轮最多 200 个，降低被抖音限流的风险
export const BATCH_INTERVAL_MS = 3000;
export const BATCH_MAX = 200;
export const BATCH_MAX_CONSECUTIVE_FAILURES = 3;

export type BatchFinishReason = 'completed' | 'stopped' | 'tooManyFailures' | 'blocked';

export type BatchState =
  | { status: 'idle' }
  | { status: 'running'; total: number; done: number; failed: number; current: string | null }
  | { status: 'finished'; reason: BatchFinishReason; total: number; done: number; failed: number; message?: string };

export interface BatchUnfollower {
  // 只处理前 BATCH_MAX 个；运行中再次调用会被忽略
  start(users: FollowUser[]): void;
  stop(): void;
  state(): BatchState;
  subscribe(fn: () => void): () => void;
}

export function createBatchUnfollower(deps: {
  unfollower: Pick<Unfollower, 'unfollow'>;
  timers: { set(fn: () => void, ms: number): unknown; clear(h: unknown): void };
  now: () => number;
  intervalMs?: number;
  max?: number;
}): BatchUnfollower {
  const intervalMs = deps.intervalMs ?? BATCH_INTERVAL_MS;
  const max = deps.max ?? BATCH_MAX;
  const listeners = new Set<() => void>();
  let state: BatchState = { status: 'idle' };
  let stopped = false;
  let wake: (() => void) | null = null;
  let timer: unknown = null;

  const notify = () => {
    for (const fn of listeners) fn();
  };

  // 可被 stop() 提前唤醒的等待
  const sleep = (ms: number) =>
    new Promise<void>((resolve) => {
      wake = resolve;
      timer = deps.timers.set(() => {
        timer = null;
        wake = null;
        resolve();
      }, ms);
    });

  async function run(list: FollowUser[]) {
    let done = 0;
    let failed = 0;
    let consecutive = 0;
    let lastStart = -Infinity;
    const finish = (reason: BatchFinishReason, message?: string) => {
      state = message === undefined ? { status: 'finished', reason, total: list.length, done, failed } : { status: 'finished', reason, total: list.length, done, failed, message };
      notify();
    };

    for (const user of list) {
      const wait = lastStart + intervalMs - deps.now();
      if (wait > 0) await sleep(wait);
      if (stopped) return finish('stopped');

      lastStart = deps.now();
      state = { status: 'running', total: list.length, done, failed, current: user.uid };
      notify();

      let res = await deps.unfollower.unfollow(user);
      // 单个取关自己也有 1.5 秒的最小间隔；碰上了就等一下再试一次
      if (!res.ok && res.reason === 'too_fast') {
        await sleep(UNFOLLOW_MIN_INTERVAL_MS);
        if (stopped) return finish('stopped');
        res = await deps.unfollower.unfollow(user);
      }

      if (res.ok) {
        done++;
        consecutive = 0;
      } else if (res.reason === 'blocked') {
        return finish('blocked', res.message);
      } else {
        failed++;
        consecutive++;
        if (consecutive >= BATCH_MAX_CONSECUTIVE_FAILURES) return finish('tooManyFailures');
      }
      state = { status: 'running', total: list.length, done, failed, current: null };
      notify();
      if (stopped) return finish('stopped');
    }
    finish('completed');
  }

  return {
    start(users) {
      if (state.status === 'running') return;
      stopped = false;
      const list = users.slice(0, max);
      state = { status: 'running', total: list.length, done: 0, failed: 0, current: null };
      notify();
      void run(list);
    },
    stop() {
      if (state.status !== 'running') return;
      stopped = true;
      if (timer !== null) deps.timers.clear(timer);
      timer = null;
      const w = wake;
      wake = null;
      w?.();
    },
    state: () => state,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
