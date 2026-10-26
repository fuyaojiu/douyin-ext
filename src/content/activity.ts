import type { ActivityRecord, FollowUser } from '../shared/types';

export type Activity =
  | { kind: 'na' }
  | { kind: 'known'; at: number; source: 'unseen' | 'scan' }
  | { kind: 'none' }
  | { kind: 'unknown' };

export const SCAN_CACHE_TTL_SEC = 7 * 86400;

// 判断顺序见设计文档 §4.1：na → known → none → unknown
export function deriveActivity(user: FollowUser, record: ActivityRecord | undefined): Activity {
  if (user.state !== 'normal') return { kind: 'na' };

  const scanned = record?.lastPostAt ?? null;
  const unseen = user.unseenLatestAt ?? null;
  if (scanned !== null && (unseen === null || scanned > unseen)) return { kind: 'known', at: scanned, source: 'scan' };
  if (unseen !== null) return { kind: 'known', at: unseen, source: 'unseen' };

  // 私密账号查不到作品不代表没有作品
  if (!user.isPrivate && (user.awemeCount === 0 || record?.lastPostAt === null)) return { kind: 'none' };
  return { kind: 'unknown' };
}

export function buildScanQueue(
  users: FollowUser[],
  activity: Record<string, ActivityRecord>,
  unfollowed: Set<string>,
  nowSec: number,
): string[] {
  const staleBefore = nowSec - SCAN_CACHE_TTL_SEC;
  return users
    .filter((u) => {
      if (u.state !== 'normal' || u.awemeCount <= 0 || u.unseenLatestAt !== undefined || unfollowed.has(u.uid)) return false;
      const record = activity[u.uid];
      return !record || record.checkedAt < staleBefore;
    })
    .map((u) => u.uid);
}
