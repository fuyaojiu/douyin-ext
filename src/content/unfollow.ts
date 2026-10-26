import type { FollowUser } from '../shared/types';
import type { DouyinApi } from './douyin-api';
import type { Store } from './store';

export const UNFOLLOW_MIN_INTERVAL_MS = 1500;

export type UnfollowResult =
  | { ok: true }
  | { ok: false; reason: 'too_fast' }
  | { ok: false; reason: 'blocked'; message: string }
  | { ok: false; reason: 'error'; message: string };

export interface Unfollower {
  unfollow(user: FollowUser): Promise<UnfollowResult>;
}

export function createUnfollower(deps: {
  api: DouyinApi;
  store: Store;
  now: () => number;
  minIntervalMs?: number;
  // 返回非空文案时拒绝取关（同步进行中取关会让新快照漏人、让已取关的账号复活）
  blocked?: () => Promise<string | null>;
}): Unfollower {
  const minInterval = deps.minIntervalMs ?? UNFOLLOW_MIN_INTERVAL_MS;
  let lastSentAt = -Infinity;
  let inFlight = false;

  return {
    async unfollow(user) {
      if (inFlight || deps.now() - lastSentAt < minInterval) return { ok: false, reason: 'too_fast' };
      inFlight = true;
      const reason = await deps.blocked?.();
      if (reason) {
        inFlight = false;
        return { ok: false, reason: 'blocked', message: reason };
      }
      lastSentAt = deps.now();
      try {
        await deps.api.unfollow(user.uid, user.secUid);
        await deps.store.addUnfollowed(user.uid);
        return { ok: true };
      } catch (e) {
        return { ok: false, reason: 'error', message: e instanceof Error ? e.message : String(e) };
      } finally {
        inFlight = false;
      }
    },
  };
}
