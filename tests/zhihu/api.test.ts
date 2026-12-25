// @vitest-environment jsdom
import { it, expect, vi } from 'vitest';
import { createZhihuApi } from '../../src/zhihu/api';
import { rawAnswer, rawArticle } from './fixtures';

const respond = (status: number, body: unknown) => vi.fn(async (_url: string) => ({ status, text: typeof body === 'string' ? body : JSON.stringify(body) }));

it('getMe 返回当前用户', async () => {
  expect(await createZhihuApi(respond(200, { url_token: 'lin-xi', name: '林溪' })).getMe()).toEqual({ token: 'lin-xi', name: '林溪' });
});

it('fetchItems 按偏移取一页，不支持的内容为 null', async () => {
  const get = respond(200, { data: [{ content: rawAnswer() }, { content: { type: 'ebook', id: '1' } }, { content: rawArticle() }], paging: { is_end: false, totals: 104 } });
  const page = await createZhihuApi(get).fetchItems('724723509', 40);
  expect(get).toHaveBeenCalledWith('https://www.zhihu.com/api/v4/collections/724723509/items?offset=40&limit=20');
  expect(page.items.map((i) => i?.kind ?? null)).toEqual(['answer', null, 'article']);
  expect(page).toMatchObject({ isEnd: false, total: 104, nextOffset: 60 });
});

it.each([
  [401, '{}', 'not_logged_in'],
  [403, '{"error":{"code":10003}}', 'risk'],
  [429, '', 'risk'],
  [200, '<html>验证</html>', 'risk'],
  [200, '{"error":{"code":40352}}', 'risk'],
  [502, '', 'network'],
])('HTTP %i %s 归为 %s', async (status, body, kind) => {
  await expect(createZhihuApi(respond(status, body)).fetchItems('1', 0)).rejects.toMatchObject({ kind });
});

it('断网归为 network', async () => {
  await expect(createZhihuApi(async () => Promise.reject(new TypeError('Failed to fetch'))).getMe()).rejects.toMatchObject({ kind: 'network' });
});
