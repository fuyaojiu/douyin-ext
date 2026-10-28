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

  // 列表作品数不含图文，为 0 也可能有图文；只有扫描确认没有作品才算"无作品"。私密账号查不到作品不代表没有作品
  if (!user.isPrivate && record?.lastPostAt === null) return { kind: 'none' };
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
      if (u.state !== 'normal' || u.unseenLatestAt !== undefined || unfollowed.has(u.uid)) return false;
      const record = activity[u.uid];
      return !record || record.checkedAt < staleBefore;
    })
    .map((u) => u.uid);
}
