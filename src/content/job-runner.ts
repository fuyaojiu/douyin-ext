import type { AnyJobKind, Job, JobKind, StepOutcome } from '../shared/types';
import type { TickReply } from '../shared/messages';
import { COPY } from '../shared/copy';
import type { JobLease } from './lease';

export const JOB_INTERVALS: Record<JobKind, number> = { sync: 1000, scan: 2000 };
export const BACKOFF_MS = [30000, 60000, 120000] as const;
export const WATCHDOG_MS = 90000;
// 租约有效期；运行中每个 tick 检查一次，剩余不足一半时续期
export const LEASE_MS = 30000;

export type RunnerState<K extends AnyJobKind = JobKind> =
  | { status: 'idle' }
  | { status: 'running'; kind: K }
  | { status: 'waiting'; kind: K; retryAt: number }
  | { status: 'paused'; kind: K; message?: string };

export interface RunnerRuntime<K extends AnyJobKind = JobKind> {
  start(kind: K, intervalMs: number): void;
  stop(): void;
}

export interface JobRunner<K extends AnyJobKind = JobKind> {
  // 别的标签页正在跑任务时返回 false，且不动当前任务的数据
  run(kind: K): Promise<boolean>;
  pause(): Promise<void>;
  handleTick(kind: K): Promise<TickReply>;
  state(): RunnerState<K>;
  subscribe(fn: () => void): () => void;
}

// 页面侧调度：background 只管按间隔发 tick，退避等待、连续失败暂停、看门狗都在这里
// （service worker 空闲约 30 秒会被回收，长等待放在页面定时器里才可靠）
export function createJobRunner<K extends AnyJobKind = JobKind>(deps: {
  jobs: Record<K, Job>;
  lease: JobLease;
  runtime: RunnerRuntime<K>;
  timers: { set(fn: () => void, ms: number): unknown; clear(h: unknown): void };
  now: () => number;
  intervals?: Record<K, number>;
  // 连续失败后暂停时显示的说明
  riskPaused?: string;
}): JobRunner<K> {
  const { jobs, lease, runtime, timers } = deps;
  const intervals = deps.intervals ?? (JOB_INTERVALS as Record<K, number>);
  const riskPaused = deps.riskPaused ?? COPY.riskPaused;
  const listeners = new Set<() => void>();
  let state: RunnerState<K> = { status: 'idle' };
  let failures = 0;
  let backoffTimer: unknown = null;
  let watchdog: unknown = null;

  function setState(s: RunnerState<K>) {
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

  function armWatchdog(kind: K) {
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
      }, (e: unknown) => haltIfActive(kind, e));
    }, WATCHDOG_MS);
  }

  function enterRunning(kind: K) {
    setState({ status: 'running', kind });
    runtime.start(kind, intervals[kind]);
    armWatchdog(kind);
  }

  // 租约还在自己手里（必要时续期）返回 true；被别的标签页占了返回 false
  async function holdLease(kind: K, untilMs = deps.now() + LEASE_MS): Promise<boolean> {
    const lock = await lease.peek();
    if (lock && lock.owner !== lease.owner) return false;
    if (lock && lock.expiresAt >= untilMs - LEASE_MS / 2) return true;
    return lease.acquire(kind, untilMs);
  }

  // 保存进度、释放租约失败（如磁盘写满）也要落到暂停，错误照样抛给调用方
  async function stopWith(kind: K, message?: string) {
    clearWatchdog();
    try {
      await jobs[kind].pause();
      await lease.release();
    } finally {
      setState(message === undefined ? { status: 'paused', kind } : { status: 'paused', kind, message });
    }
  }

  // 续租约等写存储失败（如磁盘写满）时，任务若还在跑就停下并显示原因，不能卡在"运行中"让按钮一直灰着
  function haltIfActive(kind: K, e: unknown) {
    if ((state.status !== 'running' && state.status !== 'waiting') || state.kind !== kind) return;
    clearWatchdog();
    clearBackoff();
    runtime.stop();
    setState({ status: 'paused', kind, message: e instanceof Error ? e.message : String(e) });
  }

  // 别的标签页接手了：不再碰任务数据（进度由对方维护），只把自己停下
  async function yieldToOtherTab(kind: K) {
    clearWatchdog();
    clearBackoff();
    runtime.stop();
    setState({ status: 'paused', kind, message: COPY.otherTab });
  }

  async function handleTick(kind: K): Promise<TickReply> {
    try {
      return await tick(kind);
    } catch (e) {
      haltIfActive(kind, e);
      return 'stop';
    }
  }

  async function tick(kind: K): Promise<TickReply> {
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
        // 先置为空闲：任务已经完成，释放租约失败也不影响，租约到期自然失效
        setState({ status: 'idle' });
        await lease.release();
        return 'stop';
      case 'retry': {
        failures++;
        clearWatchdog();
        if (failures > BACKOFF_MS.length) {
          await stopWith(kind, riskPaused);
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
