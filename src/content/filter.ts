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
export interface SortItem { key: SortKey; dir: 'asc' | 'desc' }
// 多列排序：按列表顺序依次比较；空列表表示保持同步时的原始顺序
export type Sort = SortItem[];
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
export const DEFAULT_SORT: Sort = [{ key: 'followerCount', dir: 'desc' }];

// 点击表头：不在列表里 → 追加正序；正序 → 原位改倒序；倒序 → 移除
export function toggleSort(sort: Sort, key: SortKey): Sort {
  const i = sort.findIndex((s) => s.key === key);
  if (i === -1) return [...sort, { key, dir: 'asc' }];
  if (sort[i].dir === 'asc') return sort.map((s, j) => (j === i ? { key, dir: 'desc' } : s));
  return sort.filter((_, j) => j !== i);
}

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

const knownAt = (r: Row) => (r.activity.kind === 'known' ? r.activity.at : null);

// 返回带方向的比较结果；最近发布未知的行无论升降序都排在已知行之后，彼此相等交给下一列
function compareBy(a: Row, b: Row, { key, dir }: SortItem): number {
  const sign = dir === 'asc' ? 1 : -1;
  switch (key) {
    case 'nickname':
      return sign * a.user.nickname.localeCompare(b.user.nickname, 'zh');
    case 'state':
      return sign * (STATE_ORDER[a.user.state] - STATE_ORDER[b.user.state]);
    case 'isMutual':
      return sign * (Number(Boolean(a.user.isMutual)) - Number(Boolean(b.user.isMutual)));
    case 'lastPost': {
      const ta = knownAt(a);
      const tb = knownAt(b);
      if (ta === null || tb === null) return ta === tb ? 0 : ta === null ? 1 : -1;
      return sign * (ta - tb);
    }
    default:
      return sign * (a.user[key] - b.user[key]);
  }
}

// Array.prototype.sort 是稳定排序：所有排序列都相同的行保持原有先后
export function sortRows(rows: Row[], sort: Sort): Row[] {
  if (sort.length === 0) return [...rows];
  return [...rows].sort((a, b) => {
    for (const item of sort) {
      const c = compareBy(a, b, item);
      if (c !== 0) return c;
    }
    return 0;
  });
}
