import type { AnyJobKind } from '../shared/types';
import type { TickReply } from '../shared/messages';

export interface Scheduler {
  start(tabId: number, kind: AnyJobKind, intervalMs: number): void;
  stop(tabId?: number): void;
  current(): { tabId: number; kind: AnyJobKind } | null;
}

// 节拍器：给页面发 tick，页面回 continue 就隔 intervalMs 再发；退避等逻辑在页面侧 job-runner
export function createScheduler(deps: {
  sendTick(tabId: number, kind: AnyJobKind): Promise<TickReply>;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
}): Scheduler {
  let job: { tabId: number; kind: AnyJobKind; intervalMs: number; gen: number } | null = null;
  let timer: unknown = null;
  let gen = 0;

  function clear() {
    if (timer !== null) deps.clearTimer(timer);
    timer = null;
    job = null;
  }

  function tick(myGen: number) {
    if (!job || job.gen !== myGen) return;
    const { tabId, kind, intervalMs } = job;
    deps.sendTick(tabId, kind).then(
      (reply) => {
        if (!job || job.gen !== myGen) return;
        if (reply === 'continue') timer = deps.setTimer(() => tick(myGen), intervalMs);
        else clear();
      },
      () => {
        if (job && job.gen === myGen) clear();
      },
    );
  }

  return {
    start(tabId, kind, intervalMs) {
      clear();
      job = { tabId, kind, intervalMs, gen: ++gen };
      tick(job.gen);
    },
    stop(tabId) {
      if (job && (tabId === undefined || tabId === job.tabId)) clear();
    },
    current: () => (job ? { tabId: job.tabId, kind: job.kind } : null),
  };
}
