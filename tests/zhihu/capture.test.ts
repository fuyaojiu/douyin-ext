import { it, expect, vi } from 'vitest';
import { createRelay } from '../../src/zhihu/page/capture';

const ACTIVITIES = 'https://www.zhihu.com/api/v3/moments/lin-xi/activities?offset=1&page_num=2';
const COLLECTIONS = 'https://www.zhihu.com/api/v4/people/lin-xi/collections?include=x&offset=0&limit=20';

it('只转发收藏夹列表和个人动态，带上是谁的', () => {
  const post = vi.fn();
  const relay = createRelay(post);
  relay.ready();
  expect(relay.wants(ACTIVITIES)).toBe(true);
  expect(relay.wants(COLLECTIONS)).toBe(true);
  for (const url of ['https://www.zhihu.com/api/v4/me', 'https://www.zhihu.com/api/v4/collections/5/items?offset=0', 'https://example.com/api/v3/moments/lin-xi/activities', '']) expect(relay.wants(url)).toBe(false);

  relay.capture(ACTIVITIES, { data: [1] });
  relay.capture(COLLECTIONS, { data: [2] });
  relay.capture('https://www.zhihu.com/api/v4/me', { secret: 1 });
  expect(post.mock.calls.map(([m]) => m)).toEqual([
    { source: 'dyfm-zhihu-page', kind: 'activities', user: 'lin-xi', data: { data: [1] } },
    { source: 'dyfm-zhihu-page', kind: 'collections', user: 'lin-xi', data: { data: [2] } },
  ]);
});

it('插件就绪之前收到的先存着，就绪后按顺序补发，只补一次', () => {
  const post = vi.fn();
  const relay = createRelay(post);
  relay.capture(ACTIVITIES, 'a');
  relay.capture(ACTIVITIES, 'b');
  expect(post).not.toHaveBeenCalled();
  relay.ready();
  relay.ready();
  expect(post.mock.calls.map(([m]) => m.data)).toEqual(['a', 'b']);
});
