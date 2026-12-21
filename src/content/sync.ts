import type { Job, StepOutcome, SyncProgress } from '../shared/types';
import { COPY } from '../shared/copy';
import { ApiError, type DouyinApi, type SelfInfo } from './douyin-api';
import type { Store } from './store';
import { parseUser } from './parse';

export interface SyncJob extends Job {
  snapshot(): SyncProgress | null;
  // 放弃没跑完的同步：删掉已拉取的页，进度回到上一次完整同步（没有则回到未同步）
  discard(): Promise<void>;
}

// 空页时拉到的数量低于 total 的这个比例，视为风控返回的假空页
const MIN_COMPLETE_RATIO = 0.95;

export function createSyncJob(deps: { api: DouyinApi; store: Store; now: () => number }): SyncJob {
  const { api, store } = deps;
  const nowSec = () => Math.floor(deps.now() / 1000);
  const listeners = new Set<() => void>();
  let progress: SyncProgress | null = null;
  let self: SelfInfo | null = null;
  // 上一次完整快照的账号数，用来识别风控返回的假空页
  let baseline = 0;

  async function save(p: SyncProgress) {
    progress = p;
    await store.setSyncProgress(p);
    for (const fn of listeners) fn();
  }

  async function prepare() {
    baseline = (await store.getUsersMeta())?.count ?? 0;
    const stored = await store.getSyncProgress();
    if (stored && (stored.status === 'running' || stored.status === 'paused')) {
      await save({ ...stored, status: 'running' });
      return;
    }
    await store.clearSyncPages();
    await save({ status: 'running', nextOffset: 0, fetched: 0, total: null, pages: 0, startedAt: nowSec() });
  }

  async function step(): Promise<StepOutcome> {
    if (!progress) await prepare();
    const p = progress!;
    try {
      self ??= await api.getSelf();
      const page = await api.fetchFollowingPage(self, p.nextOffset);
      const raw = page.rawUsers;
      const users = raw.map((r) => parseUser(r, nowSec())).filter((u) => u !== null);
      if (raw.length - users.length > raw.length / 2) return { kind: 'fatal', message: COPY.formatError };

      const isLast = !page.hasMore || raw.length === 0;
      // 空页的 total 不可信：以前面各页给出的 total 为准；第一页就空时参考上一次快照的数量
      const expected = p.pages === 0 ? Math.max(page.total ?? 0, baseline) : Math.max(p.total ?? 0, page.total ?? 0);
      if (raw.length === 0 && p.fetched < expected * MIN_COMPLETE_RATIO) return { kind: 'retry' };
      if (!isLast && page.nextOffset <= p.nextOffset) return { kind: 'fatal', message: COPY.formatError };

      if (raw.length > 0) await store.putSyncPage(p.pages, users);
      const next: SyncProgress = {
        ...p,
        nextOffset: page.nextOffset,
        fetched: p.fetched + users.length,
        total: page.total ?? p.total,
        pages: p.pages + (raw.length > 0 ? 1 : 0),
      };
      if (!isLast) {
        await save(next);
        return { kind: 'continue' };
      }
      const done: SyncProgress = { ...next, status: 'done', finishedAt: nowSec() };
      if ((await store.commitSync(next.pages, done)) === null) {
        // 页数据被别处删掉（例如另一个标签页已提交）：放弃这一轮，不写残缺快照
        await store.clearSyncPages();
        await save({ status: 'idle', nextOffset: 0, fetched: 0, total: null, pages: 0, startedAt: nowSec() });
        return { kind: 'fatal', message: COPY.syncIncomplete };
      }
      progress = done;
      for (const fn of listeners) fn();
      return { kind: 'done' };
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      return e.kind === 'not_logged_in' ? { kind: 'fatal', message: COPY.notLoggedIn } : { kind: 'retry' };
    }
  }

  return {
    prepare,
    step,
    async pause() {
      const p = progress ?? (await store.getSyncProgress());
      if (p && p.status !== 'done') await save({ ...p, status: 'paused' });
    },
    async discard() {
      await store.clearSyncPages();
      const meta = await store.getUsersMeta();
      await save(
        meta
          ? { status: 'done', nextOffset: 0, fetched: meta.count, total: meta.count, pages: 0, startedAt: meta.committedAt, finishedAt: meta.committedAt }
          : { status: 'idle', nextOffset: 0, fetched: 0, total: null, pages: 0, startedAt: nowSec() },
      );
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    snapshot: () => progress,
  };
}
