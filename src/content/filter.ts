import type { AccountState, ActivityRecord, FollowUser } from '../shared/types';
import { deriveActivity, type Activity } from './activity';

export interface Range { min: number | null; max: number | null }
export type ActivityFilter = { mode: 'any' } | { mode: 'olderThan'; days: number } | { mode: 'unknown' };
export type RelationFilter = 'all' | 'mutual' | 'oneWay';
export interface Filters {
  state: 'all' | AccountState;
  relation: RelationFilter;
  activity: ActivityFilter;
  followers: Range;
  aweme: Range;
  favorited: Range;
  privateOnly: boolean;
}
export type SortKey = 'nickname' | 'state' | 'isMutual' | 'followerCount' | 'awemeCount' | 'totalFavorited' | 'lastPost';
export interface Sort { key: SortKey; dir: 'asc' | 'desc' }
export interface Row { user: FollowUser; activity: Activity }

const ANY: Range = { min: null, max: null };
export const DEFAULT_FILTERS: Filters = {
  state: 'all',
  relation: 'all',
  activity: { mode: 'any' },
  followers: ANY,
  aweme: ANY,
  favorited: ANY,
  privateOnly: false,
};
export const DEFAULT_SORT: Sort = { key: 'followerCount', dir: 'desc' };

export function buildRows(users: FollowUser[], activity: Record<string, ActivityRecord>, unfollowed: Set<string>): Row[] {
  return users.filter((u) => !unfollowed.has(u.uid)).map((user) => ({ user, activity: deriveActivity(user, activity[user.uid]) }));
}

// 当前关注数：快照里的账号减去其中已取关的（不在快照里的已取关记录不影响）
export function countActive(users: FollowUser[], unfollowed: Set<string>): number {
  let n = 0;
  for (const u of users) if (!unfollowed.has(u.uid)) n++;
  return n;
}

const inRange = (n: number, r: Range) => (r.min === null || n >= r.min) && (r.max === null || n <= r.max);

function matchesActivity(a: Activity, f: ActivityFilter, nowSec: number): boolean {
  switch (f.mode) {
    case 'any':
      return true;
    case 'unknown':
      return a.kind === 'unknown';
    case 'olderThan':
      return a.kind === 'none' || (a.kind === 'known' && a.at < nowSec - f.days * 86400);
  }
}

export function applyFilters(rows: Row[], f: Filters, nowSec: number): Row[] {
  return rows.filter(({ user, activity }) =>
    (f.state === 'all' || user.state === f.state) &&
    // 旧快照没有 isMutual、旧筛选设置没有 relation：分别按"单向"和"全部"处理
    ((f.relation ?? 'all') === 'all' || (f.relation === 'mutual') === Boolean(user.isMutual)) &&
    (!f.privateOnly || user.isPrivate) &&
    inRange(user.followerCount, f.followers) &&
    inRange(user.awemeCount, f.aweme) &&
    inRange(user.totalFavorited, f.favorited) &&
    matchesActivity(activity, f.activity, nowSec),
  );
}

const STATE_ORDER: Record<AccountState, number> = { normal: 0, banned: 1, canceled: 2 };

function compare(a: Row, b: Row, key: SortKey): number {
  switch (key) {
    case 'nickname':
      return a.user.nickname.localeCompare(b.user.nickname, 'zh');
    case 'state':
      return STATE_ORDER[a.user.state] - STATE_ORDER[b.user.state];
    case 'isMutual':
      return Number(Boolean(a.user.isMutual)) - Number(Boolean(b.user.isMutual));
    case 'lastPost':
      return (a.activity as { at: number }).at - (b.activity as { at: number }).at;
    default:
      return a.user[key] - b.user[key];
  }
}

// Array.prototype.sort 是稳定排序；按最近发布排序时，没有已知时间的行始终放最后
export function sortRows(rows: Row[], s: Sort): Row[] {
  const sign = s.dir === 'asc' ? 1 : -1;
  if (s.key !== 'lastPost') return [...rows].sort((a, b) => sign * compare(a, b, s.key));
  const known = rows.filter((r) => r.activity.kind === 'known');
  const rest = rows.filter((r) => r.activity.kind !== 'known');
  return [...known.sort((a, b) => sign * compare(a, b, 'lastPost')), ...rest];
}
