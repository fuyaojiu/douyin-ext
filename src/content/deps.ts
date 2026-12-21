import type { JobKind } from '../shared/types';
import type { StorageAreaLike, StorageChangeSource } from '../shared/memory-storage';
import type { Bridge } from './bridge';
import { createDouyinApi, type DouyinApi } from './douyin-api';
import { createStore, type Store } from './store';
import { createSyncJob, type SyncJob } from './sync';
import { createScanJob, type ScanJob } from './scan';
import { createUnfollower, type Unfollower } from './unfollow';
import { createBatchUnfollower, type BatchUnfollower } from './batch-unfollow';
import { createJobRunner, type JobRunner, type RunnerRuntime } from './job-runner';
import { createLease, type JobLease } from './lease';
import type { AliveMonitor } from './extension-alive';
import { createWriteFailureMonitor, type WriteFailureMonitor } from './write-failures';
import { COPY } from '../shared/copy';

export interface AppDeps {
  store: Store;
  api: DouyinApi;
  syncJob: SyncJob;
  scanJob: ScanJob;
  runner: JobRunner;
  lease: JobLease;
  alive: AliveMonitor;
  writeFailures: WriteFailureMonitor;
  unfollower: Unfollower;
  batchUnfollower: BatchUnfollower;
  // 在后台新标签页打开，不离开当前页
  openTabs: (urls: string[]) => void;
  now: () => number;
}

export function createAppDeps(env: {
  bridge: Bridge;
  storage: StorageAreaLike;
  changes?: StorageChangeSource;
  runtime: RunnerRuntime;
  openTabs: (urls: string[]) => void;
  alive: AliveMonitor;
  now?: () => number;
  intervals?: Record<JobKind, number>;
}): AppDeps {
  const now = env.now ?? Date.now;
  const writeFailures = createWriteFailureMonitor();
  const storage = writeFailures.wrap(env.storage);
  const store = createStore(storage, env.changes);
  const api = createDouyinApi(env.bridge);
  const syncJob = createSyncJob({ api, store, now });
  const scanJob = createScanJob({ api, store, now });
  const lease = createLease({ area: storage, owner: crypto.randomUUID(), now });
  const runner = createJobRunner({
    jobs: { sync: syncJob, scan: scanJob },
    lease,
    runtime: env.runtime,
    timers: { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) },
    now,
    intervals: env.intervals,
  });
  const blocked = async () => {
    const s = runner.state();
    if ((s.status === 'running' || s.status === 'waiting') && s.kind === 'sync') return COPY.syncBusy;
    return (await lease.peek())?.kind === 'sync' ? COPY.syncBusy : null;
  };
  const unfollower = createUnfollower({ api, store, now, blocked });
  const batchUnfollower = createBatchUnfollower({
    unfollower,
    timers: { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) },
    now,
  });
  return { store, api, syncJob, scanJob, runner, lease, alive: env.alive, writeFailures, unfollower, batchUnfollower, openTabs: env.openTabs, now };
}
