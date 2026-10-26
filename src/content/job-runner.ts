import type { Job, JobKind, StepOutcome } from '../shared/types';
import type { TickReply } from '../shared/messages';
import { COPY } from '../shared/copy';

export const JOB_INTERVALS: Record<JobKind, number> = { sync: 1000, scan: 2000 };
export const BACKOFF_MS = [30000, 60000, 120000] as const;
export const WATCHDOG_MS = 90000;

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
  run(kind: JobKind): void;
  pause(): Promise<void>;
  handleTick(kind: JobKind): Promise<TickReply>;
  state(): RunnerState;
  subscribe(fn: () => void): () => void;
}

// 页面侧调度：background 只管按间隔发 tick，退避等待、连续失败暂停、看门狗都在这里
// （service worker 空闲约 30 秒会被回收，长等待放在页面定时器里才可靠）
export function createJobRunner(deps: {
  jobs: Record<JobKind, Job>;
  runtime: RunnerRuntime;
  timers: { set(fn: () => void, ms: number): unknown; clear(h: unknown): void };
  now: () => number;
  intervals?: Record<JobKind, number>;
}): JobRunner {
  const { jobs, runtime, timers } = deps;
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
      if (state.status === 'running' && state.kind === kind) {
        runtime.start(kind, intervals[kind]);
        armWatchdog(kind);
      }
    }, WATCHDOG_MS);
  }

  function enterRunning(kind: JobKind) {
    setState({ status: 'running', kind });
    runtime.start(kind, intervals[kind]);
    armWatchdog(kind);
  }

  async function stopWith(kind: JobKind, message?: string) {
    clearWatchdog();
    await jobs[kind].pause();
    setState(message === undefined ? { status: 'paused', kind } : { status: 'paused', kind, message });
  }

  async function handleTick(kind: JobKind): Promise<TickReply> {
    if (state.status !== 'running' || state.kind !== kind) return 'stop';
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
        setState({ status: 'waiting', kind, retryAt: deps.now() + wait });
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
    run(kind) {
      clearBackoff();
      failures = 0;
      enterRunning(kind);
    },
    async pause() {
      const s = state;
      runtime.stop();
      clearBackoff();
      clearWatchdog();
      if (s.status !== 'idle') await stopWith(s.kind);
    },
    handleTick,
    state: () => state,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
