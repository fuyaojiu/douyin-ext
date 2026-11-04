import { it, expect } from 'vitest';
import { buildRows, applyFilters, sortRows, toggleSort, countActive, DEFAULT_FILTERS, type Filters, type Row } from '../src/content/filter';
import type { Activity } from '../src/content/activity';
import type { FollowUser } from '../src/shared/types';
import { makeUser } from './fixtures/users';

const NOW = 1793000000, DAY = 86400;
const row = (u: Partial<FollowUser>, activity: Activity = { kind: 'unknown' }): Row => ({ user: makeUser(u), activity });
const f = (over: Partial<Filters>): Filters => ({ ...DEFAULT_FILTERS, ...over });

it('buildRows drops unfollowed and attaches activity', () => {
  const rows = buildRows([makeUser({ uid: 'a', awemeCount: 0 }), makeUser({ uid: 'b' })], {}, new Set(['b']));
  expect(rows.map((r) => [r.user.uid, r.activity.kind])).toEqual([['a', 'unknown']]);
});

it('state filter', () => {
  const rows = [row({ uid: 'a' }), row({ uid: 'b', state: 'banned' })];
  expect(applyFilters(rows, f({ state: 'banned' }), NOW).map((r) => r.user.uid)).toEqual(['b']);
});

it('olderThan matches old known and none only', () => {
  const rows = [
    row({ uid: 'old' }, { kind: 'known', at: NOW - 200 * DAY, source: 'scan' }),
    row({ uid: 'new' }, { kind: 'known', at: NOW - 10 * DAY, source: 'scan' }),
    row({ uid: 'none' }, { kind: 'none' }), row({ uid: 'unk' }), row({ uid: 'na' }, { kind: 'na' }),
  ];
  expect(applyFilters(rows, f({ activity: { mode: 'olderThan', days: 180 } }), NOW).map((r) => r.user.uid)).toEqual(['old', 'none']);
  expect(applyFilters(rows, f({ activity: { mode: 'unknown' } }), NOW).map((r) => r.user.uid)).toEqual(['unk']);
});

it('ranges are inclusive and null means unbounded', () => {
  const rows = [999, 1000, 5000, 5001].map((n, i) => row({ uid: String(i), followerCount: n }));
  expect(applyFilters(rows, f({ followers: { min: 1000, max: 5000 } }), NOW).map((r) => r.user.followerCount)).toEqual([1000, 5000]);
  expect(applyFilters(rows, f({ followers: { min: null, max: 1000 } }), NOW).map((r) => r.user.followerCount)).toEqual([999, 1000]);
});

it('privateOnly and combined filters intersect', () => {
  const rows = [row({ uid: 'a', isPrivate: true, awemeCount: 0 }), row({ uid: 'b', isPrivate: true, awemeCount: 9 }), row({ uid: 'c', awemeCount: 0 })];
  expect(applyFilters(rows, f({ privateOnly: true, aweme: { min: null, max: 0 } }), NOW).map((r) => r.user.uid)).toEqual(['a']);
});

it('sorts numbers and nickname, stable on ties', () => {
  const rows = [row({ uid: 'a', followerCount: 5, nickname: '乙' }), row({ uid: 'b', followerCount: 9, nickname: '甲' }), row({ uid: 'c', followerCount: 5, nickname: '丙' })];
  expect(sortRows(rows, [{ key: 'followerCount', dir: 'desc' }]).map((r) => r.user.uid)).toEqual(['b', 'a', 'c']);
  expect(sortRows(rows, [{ key: 'nickname', dir: 'asc' }]).map((r) => r.user.nickname)).toEqual([...rows.map((r) => r.user.nickname)].sort((x, y) => x.localeCompare(y, 'zh')));
});

it('lastPost sort keeps rows without known time last in both directions', () => {
  const rows = [row({ uid: 'u' }), row({ uid: 'k1' }, { kind: 'known', at: 10, source: 'scan' }), row({ uid: 'n' }, { kind: 'none' }), row({ uid: 'k2' }, { kind: 'known', at: 20, source: 'scan' })];
  expect(sortRows(rows, [{ key: 'lastPost', dir: 'desc' }]).map((r) => r.user.uid)).toEqual(['k2', 'k1', 'u', 'n']);
  expect(sortRows(rows, [{ key: 'lastPost', dir: 'asc' }]).map((r) => r.user.uid)).toEqual(['k1', 'k2', 'u', 'n']);
});

it('relation filter separates mutual and one-way follows', () => {
  const rows = [row({ uid: 'm', isMutual: true }), row({ uid: 'o' })];
  expect(applyFilters(rows, f({ relation: 'mutual' }), NOW).map((r) => r.user.uid)).toEqual(['m']);
  expect(applyFilters(rows, f({ relation: 'oneWay' }), NOW).map((r) => r.user.uid)).toEqual(['o']);
  expect(applyFilters(rows, f({ relation: 'all' }), NOW).map((r) => r.user.uid)).toEqual(['m', 'o']);
});

it('sorting by mutual puts mutual follows first when descending', () => {
  const rows = [row({ uid: 'o1' }), row({ uid: 'm', isMutual: true }), row({ uid: 'o2' })];
  expect(sortRows(rows, [{ key: 'isMutual', dir: 'desc' }]).map((r) => r.user.uid)).toEqual(['m', 'o1', 'o2']);
});

it('snapshots synced before the mutual flag existed count as one-way, and old saved filters without relation show everyone', () => {
  const legacy = row({ uid: 'old' });
  delete (legacy.user as Partial<FollowUser>).isMutual;
  expect(applyFilters([legacy], f({ relation: 'oneWay' }), NOW).map((r) => r.user.uid)).toEqual(['old']);
  const savedBeforeRelation = { ...DEFAULT_FILTERS } as Partial<Filters>;
  delete savedBeforeRelation.relation;
  expect(applyFilters([legacy], savedBeforeRelation as Filters, NOW).map((r) => r.user.uid)).toEqual(['old']);
});

it('countActive subtracts unfollowed accounts that are in the snapshot, ignoring ones that are not', () => {
  const users = [makeUser({ uid: 'a' }), makeUser({ uid: 'b' }), makeUser({ uid: 'c' })];
  expect(countActive(users, new Set())).toBe(3);
  expect(countActive(users, new Set(['b', 'not-in-snapshot']))).toBe(2);
});

it('toggleSort: a click appends ascending, the next flips to descending in place, the next removes it', () => {
  let sort = toggleSort([], 'state');
  expect(sort).toEqual([{ key: 'state', dir: 'asc' }]);
  sort = toggleSort(sort, 'followerCount');
  expect(sort).toEqual([{ key: 'state', dir: 'asc' }, { key: 'followerCount', dir: 'asc' }]);
  sort = toggleSort(sort, 'state');
  expect(sort).toEqual([{ key: 'state', dir: 'desc' }, { key: 'followerCount', dir: 'asc' }]);
  sort = toggleSort(sort, 'state');
  expect(sort).toEqual([{ key: 'followerCount', dir: 'asc' }]);
});

it('sorts by several columns in priority order', () => {
  const rows = [row({ uid: 'a', followerCount: 5 }), row({ uid: 'b', state: 'banned', followerCount: 9 }), row({ uid: 'c', followerCount: 9 }), row({ uid: 'd', state: 'banned', followerCount: 1 })];
  expect(sortRows(rows, [{ key: 'state', dir: 'asc' }, { key: 'followerCount', dir: 'desc' }]).map((r) => r.user.uid)).toEqual(['c', 'a', 'b', 'd']);
});

it('rows without a known post time stay after known ones and fall through to the next column', () => {
  const rows = [
    row({ uid: 'u1', followerCount: 1 }), row({ uid: 'k', followerCount: 5 }, { kind: 'known', at: 10, source: 'scan' }),
    row({ uid: 'u9', followerCount: 9 }), row({ uid: 'n5', followerCount: 5 }, { kind: 'none' }),
  ];
  expect(sortRows(rows, [{ key: 'lastPost', dir: 'asc' }, { key: 'followerCount', dir: 'desc' }]).map((r) => r.user.uid)).toEqual(['k', 'u9', 'n5', 'u1']);
});

it('an empty sort keeps the original order', () => {
  const rows = [row({ uid: 'x', followerCount: 1 }), row({ uid: 'y', followerCount: 9 })];
  expect(sortRows(rows, []).map((r) => r.user.uid)).toEqual(['x', 'y']);
});
