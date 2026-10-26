import type { JobKind } from '../shared/types';
import type { StorageAreaLike, StorageChangeSource } from '../shared/memory-storage';
import type { Bridge } from './bridge';
import { createDouyinApi, type DouyinApi } from './douyin-api';
import { createStore, type Store } from './store';
import { createSyncJob, type SyncJob } from './sync';
import { createScanJob, type ScanJob } from './scan';
import { createUnfollower, type Unfollower } from './unfollow';
import { createJobRunner, type JobRunner, type RunnerRuntime } from './job-runner';

export interface AppDeps {
  store: Store;
  api: DouyinApi;
  syncJob: SyncJob;
  scanJob: ScanJob;
  runner: JobRunner;
  unfollower: Unfollower;
  now: () => number;
}

export function createAppDeps(env: {
  bridge: Bridge;
  storage: StorageAreaLike;
  changes?: StorageChangeSource;
  runtime: RunnerRuntime;
  now?: () => number;
  intervals?: Record<JobKind, number>;
}): AppDeps {
  const now = env.now ?? Date.now;
  const store = createStore(env.storage, env.changes);
  const api = createDouyinApi(env.bridge);
  const syncJob = createSyncJob({ api, store, now });
  const scanJob = createScanJob({ api, store, now });
  const runner = createJobRunner({
    jobs: { sync: syncJob, scan: scanJob },
    runtime: env.runtime,
    timers: { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) },
    now,
    intervals: env.intervals,
  });
  const unfollower = createUnfollower({ api, store, now });
  return { store, api, syncJob, scanJob, runner, unfollower, now };
}
