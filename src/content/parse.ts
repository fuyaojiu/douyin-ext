import type { AccountState, FollowUser } from '../shared/types';

// 实测：这三个代码只出现在被处罚（禁言、作品隐藏）的账号上，见设计文档 §2.2
export const BANNED_CODES = [18, 30135, 30147] as const;

type Raw = Record<string, unknown>;

const isObject = (v: unknown): v is Raw => typeof v === 'object' && v !== null;
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

// 抖音作品 ID 的高 32 位是发布时间（Unix 秒）
export function awemeIdToTime(id: string): number | null {
  if (!/^\d+$/.test(id)) return null;
  return Number(BigInt(id) >> 32n);
}

export function latestCreateTime(list: unknown[]): number | null {
  let latest: number | null = null;
  for (const item of list) {
    const t = isObject(item) ? item.create_time : undefined;
    if (typeof t === 'number' && (latest === null || t > latest)) latest = t;
  }
  return latest;
}

function stateOf(raw: Raw): AccountState {
  if (raw.user_canceled === true) return 'canceled';
  const codes = Array.isArray(raw.ban_user_functions) ? raw.ban_user_functions : [];
  if (codes.some((c) => (BANNED_CODES as readonly unknown[]).includes(c))) return 'banned';
  return 'normal';
}

function unseenLatest(raw: Raw): number | undefined {
  const ids = Array.isArray(raw.not_seen_item_id_list_v2) ? raw.not_seen_item_id_list_v2 : [];
  let latest: number | undefined;
  for (const id of ids) {
    const t = typeof id === 'string' ? awemeIdToTime(id) : null;
    if (t !== null && (latest === undefined || t > latest)) latest = t;
  }
  return latest;
}

export function parseUser(raw: unknown, syncedAt: number): FollowUser | null {
  if (!isObject(raw) || typeof raw.uid !== 'string' || typeof raw.sec_uid !== 'string') return null;
  const secondary = isObject(raw.following_list_secondary_information_struct) ? raw.following_list_secondary_information_struct : {};
  const avatars = isObject(raw.avatar_thumb) && Array.isArray(raw.avatar_thumb.url_list) ? raw.avatar_thumb.url_list : [];
  const user: FollowUser = {
    uid: raw.uid,
    secUid: raw.sec_uid,
    nickname: str(raw.nickname),
    uniqueId: str(raw.unique_id) || str(raw.short_id),
    avatar: str(avatars[0]),
    followerCount: num(raw.follower_count),
    awemeCount: num(raw.aweme_count),
    totalFavorited: num(raw.total_favorited),
    followingCount: num(raw.following_count),
    secondaryText: str(secondary.secondary_information_text),
    isPrivate: raw.secret === 1,
    isLive: raw.live_status === 1,
    // 粉丝列表实测互关为 follow_status 2 + follower_status 1；任一成立即算互关
    isMutual: raw.follower_status === 1 || raw.follow_status === 2,
    state: stateOf(raw),
    syncedAt,
  };
  const unseen = unseenLatest(raw);
  if (unseen !== undefined) user.unseenLatestAt = unseen;
  return user;
}
