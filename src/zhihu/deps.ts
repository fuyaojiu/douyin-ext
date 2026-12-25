import type { StorageAreaLike } from '../shared/memory-storage';
import type { AliveMonitor } from '../content/extension-alive';
import { createJobRunner, type JobRunner, type RunnerRuntime } from '../content/job-runner';
import { createLease } from '../content/lease';
import type { ZhihuApi } from './api';
import { COPY } from './copy';
import { createExportJob, type ExportJob } from './export-job';
import type { Folder } from './folder';
import type { PageData } from './page-data';
import type { FetchImage } from './save-item';

// 每一步之间的间隔；知乎接口另有 1 秒的最小间隔
const TICK_MS = 100;

export interface ZhihuDeps {
  page: PageData;
  folder: Folder;
  job: ExportJob;
  runner: JobRunner<'export'>;
  release: () => Promise<void>;
  alive: AliveMonitor;
  // 收藏夹列表和动态只在自己的主页上才会加载
  onProfile: () => boolean;
  goToProfile: () => void;
}

export function createZhihuDeps(env: {
  api: ZhihuApi;
  page: PageData;
  folder: Folder;
  fetchImage: FetchImage;
  storage: StorageAreaLike;
  runtime: RunnerRuntime<'export'>;
  alive: AliveMonitor;
  onProfile: () => boolean;
  goToProfile: () => void;
}): ZhihuDeps {
  const lease = createLease({ area: env.storage, owner: crypto.randomUUID(), now: Date.now, key: 'zhihuJobLock' });
  const job = createExportJob({ api: env.api, page: env.page, fetchImage: env.fetchImage, sleep: (ms) => new Promise((r) => setTimeout(r, ms)), now: Date.now });
  const runner = createJobRunner<'export'>({
    jobs: { export: job },
    lease,
    runtime: env.runtime,
    timers: { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) },
    now: Date.now,
    intervals: { export: TICK_MS },
    riskPaused: COPY.riskPaused,
  });
  return { page: env.page, folder: env.folder, job, runner, release: () => lease.release(), alive: env.alive, onProfile: env.onProfile, goToProfile: env.goToProfile };
}
