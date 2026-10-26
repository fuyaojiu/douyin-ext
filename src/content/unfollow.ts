import type { FollowUser } from '../shared/types';
import type { DouyinApi } from './douyin-api';
import type { Store } from './store';

export const UNFOLLOW_MIN_INTERVAL_MS = 1500;

export type UnfollowResult =
  | { ok: true }
  | { ok: false; reason: 'too_fast' }
  | { ok: false; reason: 'error'; message: string };

export interface Unfollower {
  unfollow(user: FollowUser): Promise<UnfollowResult>;
}

export function createUnfollower(deps: { api: DouyinApi; store: Store; now: () => number; minIntervalMs?: number }): Unfollower {
  const minInterval = deps.minIntervalMs ?? UNFOLLOW_MIN_INTERVAL_MS;
  let lastSentAt = -Infinity;
  let inFlight = false;

  return {
    async unfollow(user) {
      if (inFlight || deps.now() - lastSentAt < minInterval) return { ok: false, reason: 'too_fast' };
      inFlight = true;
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
