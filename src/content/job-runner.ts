import type { Job, JobKind, StepOutcome } from '../shared/types';
import type { TickReply } from '../shared/messages';
import { COPY } from '../shared/copy';
import type { JobLease } from './lease';

export const JOB_INTERVALS: Record<JobKind, number> = { sync: 1000, scan: 2000 };
export const BACKOFF_MS = [30000, 60000, 120000] as const;
export const WATCHDOG_MS = 90000;
// 租约有效期；运行中每个 tick 检查一次，剩余不足一半时续期
export const LEASE_MS = 30000;

export type RunnerState =
  | { status: 'idle' }
  | { status: 'running'; kind: JobKind }
  | { status: 'waiting'; kind: JobKind; retryAt: number }
  | { status: 'paused'; kind: JobKind; message?: string };

export interface RunnerRuntime {
  start(kind: JobKind, intervalMs: number): void;
  stop(): void;
}

export interface JobRunner {
  // 别的标签页正在跑任务时返回 false，且不动当前任务的数据
  run(kind: JobKind): Promise<boolean>;
  pause(): Promise<void>;
  handleTick(kind: JobKind): Promise<TickReply>;
  state(): RunnerState;
  subscribe(fn: () => void): () => void;
}

// 页面侧调度：background 只管按间隔发 tick，退避等待、连续失败暂停、看门狗都在这里
// （service worker 空闲约 30 秒会被回收，长等待放在页面定时器里才可靠）
export function createJobRunner(deps: {
  jobs: Record<JobKind, Job>;
  lease: JobLease;
  runtime: RunnerRuntime;
  timers: { set(fn: () => void, ms: number): unknown; clear(h: unknown): void };
  now: () => number;
  intervals?: Record<JobKind, number>;
}): JobRunner {
  const { jobs, lease, runtime, timers } = deps;
  const intervals = deps.intervals ?? JOB_INTERVALS;
  const listeners = new Set<() => void>();
  let state: RunnerState = { status: 'idle' };
  let failures = 0;
  let backoffTimer: unknown = null;
  let watchdog: unknown = null;

  function setState(s: RunnerState) {
    state = s;
    for (const fn of listeners) fn();
  }

  function clearBackoff() {
    if (backoffTimer !== null) timers.clear(backoffTimer);
    backoffTimer = null;
  }

  function clearWatchdog() {
    if (watchdog !== null) timers.clear(watchdog);
    watchdog = null;
  }

  function armWatchdog(kind: JobKind) {
    clearWatchdog();
    watchdog = timers.set(() => {
      watchdog = null;
      if (state.status !== 'running' || state.kind !== kind) return;
      void holdLease(kind).then((held) => {
        if (state.status !== 'running' || state.kind !== kind) return;
        if (!held) {
          void yieldToOtherTab(kind);
          return;
        }
        runtime.start(kind, intervals[kind]);
        armWatchdog(kind);
      });
    }, WATCHDOG_MS);
  }

  function enterRunning(kind: JobKind) {
    setState({ status: 'running', kind });
    runtime.start(kind, intervals[kind]);
    armWatchdog(kind);
  }

  // 租约还在自己手里（必要时续期）返回 true；被别的标签页占了返回 false
  async function holdLease(kind: JobKind, untilMs = deps.now() + LEASE_MS): Promise<boolean> {
    const lock = await lease.peek();
    if (lock && lock.owner !== lease.owner) return false;
    if (lock && lock.expiresAt >= untilMs - LEASE_MS / 2) return true;
    return lease.acquire(kind, untilMs);
  }

  async function stopWith(kind: JobKind, message?: string) {
    clearWatchdog();
    await jobs[kind].pause();
    await lease.release();
    setState(message === undefined ? { status: 'paused', kind } : { status: 'paused', kind, message });
  }

  // 别的标签页接手了：不再碰任务数据（进度由对方维护），只把自己停下
  async function yieldToOtherTab(kind: JobKind) {
    clearWatchdog();
    clearBackoff();
    runtime.stop();
    setState({ status: 'paused', kind, message: COPY.otherTab });
  }

  async function handleTick(kind: JobKind): Promise<TickReply> {
    if (state.status !== 'running' || state.kind !== kind) return 'stop';
    if (!(await holdLease(kind))) {
      await yieldToOtherTab(kind);
      return 'stop';
    }
    armWatchdog(kind);
    let outcome: StepOutcome;
    try {
      outcome = await jobs[kind].step();
    } catch (e) {
      outcome = { kind: 'fatal', message: e instanceof Error ? e.message : String(e) };
    }
    // 等待 step 期间用户可能点了暂停
    if (state.status !== 'running' || state.kind !== kind) return 'stop';

    switch (outcome.kind) {
      case 'continue':
        failures = 0;
        return 'continue';
      case 'done':
        failures = 0;
        clearWatchdog();
        await lease.release();
        setState({ status: 'idle' });
        return 'stop';
      case 'retry': {
        failures++;
        clearWatchdog();
        if (failures > BACKOFF_MS.length) {
          await stopWith(kind, COPY.riskPaused);
          return 'stop';
        }
        const wait = BACKOFF_MS[failures - 1];
        const retryAt = deps.now() + wait;
        // 等待期间没有 tick，提前把租约续到重试之后，别的标签页不能趁机接手
        await lease.acquire(kind, retryAt + LEASE_MS);
        setState({ status: 'waiting', kind, retryAt });
        backoffTimer = timers.set(() => {
          backoffTimer = null;
          enterRunning(kind);
        }, wait);
        return 'stop';
      }
      case 'fatal':
        await stopWith(kind, outcome.message);
        return 'stop';
    }
  }

  return {
    async run(kind) {
      if (!(await holdLease(kind))) return false;
      clearBackoff();
      failures = 0;
      await jobs[kind].prepare();
      enterRunning(kind);
      return true;
    },
    async pause() {
      const s = state;
      runtime.stop();
      clearBackoff();
      clearWatchdog();
      if (s.status === 'idle') return;
      if (s.status === 'paused' && s.message === COPY.otherTab) return;
      await stopWith(s.kind);
    },
    handleTick,
    state: () => state,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
