// @vitest-environment jsdom
import { afterEach, beforeEach, it, expect, vi } from 'vitest';
import { createPageData, type PageData, type PageDriver } from '../../src/zhihu/page-data';
import { activity, rawAnswer } from './fixtures';

let driver: { [K in keyof PageDriver]: ReturnType<typeof vi.fn<PageDriver[K]>> };
let page: PageData;
beforeEach(() => {
  vi.useFakeTimers();
  driver = { showTab: vi.fn(), scroll: vi.fn(), nextPage: vi.fn(), hidden: vi.fn(() => false) };
  page = createPageData({ user: 'lin-xi', driver });
});
afterEach(() => vi.useRealTimers());

const activities = (times: number[], isEnd = false, user = 'lin-xi') => ({
  source: 'dyfm-zhihu-page', kind: 'activities', user,
  data: { data: times.map((t) => activity('MEMBER_VOTEUP_ANSWER', t, rawAnswer({ id: String(t) }))), paging: { is_end: isEnd } },
});
const collections = (ids: number[], isEnd: boolean) => ({
  source: 'dyfm-zhihu-page', kind: 'collections', user: 'lin-xi',
  data: { data: ids.map((id) => ({ id, title: `夹${id}`, item_count: 1 })), paging: { is_end: isEnd } },
});
const times = () => { const out: number[] = []; for (let i = 0; page.upvote(i); i++) out.push(page.upvote(i)!.time); return out; };

it('收下本人的赞同记录，忽略别人的和无关消息，重复的只留一份', () => {
  page.receive(activities([30, 20]));
  page.receive(activities([99], false, 'someone-else'));
  page.receive({ source: 'other' });
  page.receive(null);
  page.receive(activities([30, 20]));
  page.receive(activities([10]));
  expect(times()).toEqual([30, 20, 10]);
});

it('需要更多时切到动态页并滚动，收到新数据就返回', async () => {
  driver.scroll.mockImplementationOnce(() => { setTimeout(() => page.receive(activities([5])), 700); });
  const result = page.loadUpvotes();
  await vi.advanceTimersByTimeAsync(1000);
  expect(await result).toBe('more');
  expect(driver.showTab).toHaveBeenCalledWith('activities');
  expect(times()).toEqual([5]);
});

it('网络慢、十几秒才返回时继续等，不当成卡住', async () => {
  driver.scroll.mockImplementationOnce(() => { setTimeout(() => page.receive(activities([5])), 15000); });
  const result = page.loadUpvotes();
  await vi.advanceTimersByTimeAsync(16000);
  expect(await result).toBe('more');
});

it('已经翻到底就不再滚动', async () => {
  page.receive(activities([5], true));
  expect(await page.loadUpvotes()).toBe('end');
  expect(driver.scroll).not.toHaveBeenCalled();
});

it('一直没有新数据：前台算卡住，后台则提示切回来', async () => {
  const stalled = page.loadUpvotes();
  await vi.advanceTimersByTimeAsync(25000);
  expect(await stalled).toBe('stalled');
  driver.hidden.mockReturnValue(true);
  const hidden = page.loadUpvotes();
  await vi.advanceTimersByTimeAsync(25000);
  expect(await hidden).toBe('hidden');
});

it('收藏夹列表有多页时逐页点开，直到完整', async () => {
  driver.showTab.mockImplementation(() => { setTimeout(() => page.receive(collections([1, 2], false)), 300); });
  driver.nextPage.mockImplementation(() => { setTimeout(() => page.receive(collections([3], true)), 300); });
  const done = page.loadCollections();
  await vi.advanceTimersByTimeAsync(3000);
  expect(await done).toBe(true);
  expect(page.collections().map((c) => c.id)).toEqual(['1', '2', '3']);
});

it('收藏夹列表拿不到时返回 false', async () => {
  const done = page.loadCollections();
  await vi.advanceTimersByTimeAsync(25000);
  expect(await done).toBe(false);
});
