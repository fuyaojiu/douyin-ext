import { it, expect } from 'vitest';
import { formatCount, formatActivity, formatSince, formatEta } from '../src/content/ui/format';
import { makeUser } from './fixtures/users';

const NOW = 1793000000, DAY = 86400;

it.each([[0, '0'], [9642, '9642'], [10000, '1万'], [24162, '2.4万'], [109009, '10.9万'], [1845532, '184.6万'], [100000000, '1亿'], [123456789, '1.2亿']])(
  'formatCount(%d) = %s',
  (n, s) => expect(formatCount(n)).toBe(s),
);

it('formatActivity', () => {
  const u = makeUser({ uid: 'a' });
  const p = makeUser({ uid: 'a', isPrivate: true });
  expect(formatActivity({ kind: 'na' }, u, NOW, null)).toBe('—');
  expect(formatActivity({ kind: 'known', at: NOW - 5 * DAY, source: 'unseen' }, u, NOW, null)).toBe('30天内');
  expect(formatActivity({ kind: 'known', at: NOW - 213 * DAY - 5, source: 'scan' }, u, NOW, null)).toBe('213天前');
  expect(formatActivity({ kind: 'known', at: NOW - 100, source: 'scan' }, u, NOW, null)).toBe('今天');
  expect(formatActivity({ kind: 'none' }, u, NOW, null)).toBe('无作品');
  expect(formatActivity({ kind: 'unknown' }, u, NOW, null)).toBe('—');
  expect(formatActivity({ kind: 'unknown' }, p, NOW, null)).toBe('私密');
  expect(formatActivity({ kind: 'unknown' }, u, NOW, 'a')).toBe('扫描中…');
});

it.each([[30, '刚刚'], [125, '2分钟前'], [7200, '2小时前'], [3 * DAY, '3天前']])('formatSince(-%d) = %s', (ago, s) => expect(formatSince(NOW - ago, NOW)).toBe(s));

it.each([[2470, '1h38m'], [25, '1m'], [10, '<1m']])('formatEta(%d) = %s', (n, s) => expect(formatEta(n)).toBe(s));
