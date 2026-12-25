import type { AnyJobKind } from '../shared/types';
import type { StorageAreaLike } from '../shared/memory-storage';

// 跨标签页的任务租约：同一时间只有一个标签页能跑同步 / 扫描
export interface LockRecord { owner: string; kind: AnyJobKind; expiresAt: number }

export interface JobLease {
  readonly owner: string;
  // 租约空闲、已过期或本来就是自己的，就写入并返回 true；被别的标签页占着返回 false
  acquire(kind: AnyJobKind, untilMs: number): Promise<boolean>;
  release(): Promise<void>;
  // 当前仍有效的租约（不论属于谁）
  peek(): Promise<LockRecord | null>;
}

const DEFAULT_KEY = 'jobLock';

export function createLease(deps: { area: StorageAreaLike; owner: string; now: () => number; key?: string }): JobLease {
  const { area, owner, key = DEFAULT_KEY } = deps;

  async function live(): Promise<LockRecord | null> {
    const lock = (await area.get(key))[key] as LockRecord | undefined;
    return lock && lock.expiresAt > deps.now() ? lock : null;
  }

  return {
    owner,
    async acquire(kind, untilMs) {
      const lock = await live();
      if (lock && lock.owner !== owner) return false;
      await area.set({ [key]: { owner, kind, expiresAt: untilMs } satisfies LockRecord });
      return true;
    },
    async release() {
      const lock = (await area.get(key))[key] as LockRecord | undefined;
      if (lock?.owner === owner) await area.remove(key);
    },
    peek: live,
  };
}
