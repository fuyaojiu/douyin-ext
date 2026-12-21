import type { ActivityRecord, FollowUser, Job, ScanProgress, StepOutcome } from '../shared/types';
import { ApiError, type DouyinApi } from './douyin-api';
import type { Store } from './store';
import { buildScanQueue } from './activity';
import { latestCreateTime } from './parse';

export interface ScanJob extends Job {
  snapshot(): ScanProgress | null;
  current(): string | null;
  // 放弃没跑完的扫描：清空队列；已查到的活跃度保留
  discard(): Promise<void>;
}

// 同一个账号失败两次就放弃
const MAX_FAILURES = 2;

export function createScanJob(deps: { api: DouyinApi; store: Store; now: () => number; flushEvery?: number }): ScanJob {
  const { api, store } = deps;
  const flushEvery = deps.flushEvery ?? 10;
  const nowSec = () => Math.floor(deps.now() / 1000);
  const listeners = new Set<() => void>();
  let progress: ScanProgress | null = null;
  let users: Record<string, FollowUser> = {};
  let pending: ActivityRecord[] = [];
  let current: string | null = null;

  const notify = () => {
    for (const fn of listeners) fn();
  };

  // 活跃度和进度在内存里累积，按批写入存储，避免每 2 秒重写一次大对象
  async function flush() {
    if (pending.length) {
      await store.putActivity(pending);
      pending = [];
    }
    if (progress) await store.setScanProgress(progress);
  }

  async function prepare() {
    users = await store.getUsers();
    const stored = await store.getScanProgress();
    if (stored && (stored.status === 'running' || stored.status === 'paused')) {
      progress = { ...stored, status: 'running' };
    } else {
      const queue = buildScanQueue(Object.values(users), await store.getActivity(), await store.getUnfollowed(), nowSec());
      progress = { status: 'running', queue, done: 0, total: queue.length, failures: {} };
    }
    await flush();
    notify();
  }

  async function process(p: ScanProgress, uid: string): Promise<StepOutcome> {
    const user = users[uid];
    if (!user || (await store.getUnfollowed()).has(uid)) {
      p.done++;
      return { kind: 'continue' };
    }
    current = uid;
    notify();
    try {
      const times = await api.fetchLatestPost(user.secUid);
      // 有作品的账号却返回空列表，可能是风控的假空响应：不能记成"无作品"，按失败处理
      if (times.length === 0 && user.awemeCount > 0) return fail(p, uid, { kind: 'continue' });
      pending.push({ uid, lastPostAt: latestCreateTime(times.map((t) => ({ create_time: t }))), checkedAt: nowSec() });
      delete p.failures[uid];
      p.done++;
      if (pending.length >= flushEvery) await flush();
      return { kind: 'continue' };
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      return fail(p, uid, e.kind === 'risk' ? { kind: 'retry' } : { kind: 'continue' });
    } finally {
      current = null;
    }
  }

  // 失败一次放回队尾，第二次放弃（不写记录，活跃度保持"未知"）
  function fail(p: ScanProgress, uid: string, outcome: StepOutcome): StepOutcome {
    const fails = (p.failures[uid] ?? 0) + 1;
    p.failures[uid] = fails;
    if (fails < MAX_FAILURES) p.queue.push(uid);
    else p.done++;
    return outcome;
  }

  async function step(): Promise<StepOutcome> {
    if (!progress) await prepare();
    const p = progress!;
    const uid = p.queue.shift();
    const outcome = uid === undefined ? { kind: 'continue' as const } : await process(p, uid);
    if (p.queue.length === 0) {
      p.status = 'done';
      await flush();
      notify();
      return { kind: 'done' };
    }
    notify();
    return outcome;
  }

  return {
    prepare,
    step,
    async pause() {
      if (!progress) return;
      if (progress.status !== 'done') progress.status = 'paused';
      // 保存失败（如磁盘写满）也要通知面板，否则那一行一直显示"扫描中…"
      try {
        await flush();
      } finally {
        notify();
      }
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    async discard() {
      pending = [];
      progress = { status: 'idle', queue: [], done: 0, total: 0, failures: {} };
      try {
        await store.setScanProgress(progress);
      } finally {
        notify();
      }
    },
    snapshot: () => progress,
    current: () => current,
  };
}
