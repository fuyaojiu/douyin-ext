import { it, expect } from 'vitest';
import { freezeRows } from '../src/content/ui/freeze';
import type { Row } from '../src/content/filter';
import { makeUser } from './fixtures/users';

const row = (uid: string, followerCount = 0): Row => ({ user: makeUser({ uid, followerCount }), activity: { kind: 'unknown' } });

it('keeps the frozen order and membership while values update', () => {
  const frozen = [row('a', 1), row('b', 1), row('c', 1)];
  // 后台刷新后：a 被筛掉、c 的粉丝数变了、新出现 d、顺序也变了
  const current = [row('d', 9), row('c', 5), row('b', 1)];
  const shown = freezeRows(frozen, current);
  expect(shown.map((r) => r.user.uid)).toEqual(['a', 'b', 'c']);
  expect(shown.map((r) => r.gone)).toEqual([true, false, false]);
  expect(shown[2].user.followerCount).toBe(5);
});
