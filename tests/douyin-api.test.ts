import { beforeEach, it, expect } from 'vitest';
import { createDouyinApi, UNFOLLOW_REQUEST, type DouyinApi } from '../src/content/douyin-api';
import type { XhrRequest, XhrResponse } from '../src/shared/messages';

function fakeBridge() {
  const requests: XhrRequest[] = [];
  const queue: Array<XhrResponse | Error> = [];
  return {
    requests,
    respond: (r: XhrResponse) => void queue.push(r),
    reject: (e: Error) => void queue.push(e),
    async xhr(req: XhrRequest): Promise<XhrResponse> {
      requests.push(req);
      const next = queue.shift();
      if (!next) throw new Error('no scripted response');
      if (next instanceof Error) throw next;
      return next;
    },
  };
}

let bridge: ReturnType<typeof fakeBridge>;
let api: DouyinApi;
beforeEach(() => {
  bridge = fakeBridge();
  api = createDouyinApi(bridge);
});
const urlOf = (i: number) => new URL(bridge.requests[i].url, 'https://www.douyin.com');

it('fetchFollowingPage builds the request and maps the page', async () => {
  bridge.respond({ status: 200, text: JSON.stringify({ status_code: 0, followings: [{ uid: '1' }, { uid: '2' }], has_more: true, offset: 60, total: 9644 }) });
  const page = await api.fetchFollowingPage({ uid: '93', secUid: 'MS4' }, 40);
  expect(bridge.requests[0].method).toBe('GET');
  expect(urlOf(0).pathname).toBe('/aweme/v1/web/user/following/list/');
  expect(Object.fromEntries(urlOf(0).searchParams)).toMatchObject({
    user_id: '93', sec_user_id: 'MS4', offset: '40', count: '20', source_type: '4', min_time: '0', max_time: '0', device_platform: 'webapp', aid: '6383',
  });
  expect(page).toEqual({ rawUsers: [{ uid: '1' }, { uid: '2' }], hasMore: true, nextOffset: 60, total: 9644 });
});

it('fetchLatestPost returns create_time list', async () => {
  bridge.respond({ status: 200, text: JSON.stringify({ status_code: 0, aweme_list: [{ create_time: 1780000000, is_top: 1 }, { create_time: 1790000000 }] }) });
  expect(await api.fetchLatestPost('SEC')).toEqual([1780000000, 1790000000]);
  expect(urlOf(0).pathname).toBe('/aweme/v1/web/aweme/post/');
  expect(Object.fromEntries(urlOf(0).searchParams)).toMatchObject({ sec_user_id: 'SEC', count: '1', max_cursor: '0' });
  bridge.respond({ status: 200, text: '{"status_code":0}' });
  expect(await api.fetchLatestPost('SEC')).toEqual([]);
});

it('getSelf', async () => {
  bridge.respond({ status: 200, text: '{"status_code":0,"user":{"uid":"93","sec_uid":"MS4"}}' });
  expect(await api.getSelf()).toEqual({ uid: '93', secUid: 'MS4' });
  expect(urlOf(0).pathname).toBe('/aweme/v1/web/user/profile/self/');
  bridge.respond({ status: 200, text: '{"status_code":8}' });
  await expect(api.getSelf()).rejects.toMatchObject({ kind: 'not_logged_in' });
  bridge.respond({ status: 200, text: '{"status_code":0,"user":{}}' });
  await expect(api.getSelf()).rejects.toMatchObject({ kind: 'not_logged_in' });
});

it.each([
  [{ status: 0, text: '' }, 'network'],
  [{ status: 503, text: 'x' }, 'network'],
  [{ status: 429, text: '' }, 'risk'],
  [{ status: 200, text: '' }, 'risk'],
  [{ status: 200, text: '<html>' }, 'risk'],
  [{ status: 200, text: '{"status_code":2154}' }, 'risk'],
])('classifies %j as %s', async (res, kind) => {
  bridge.respond(res);
  await expect(api.fetchLatestPost('S')).rejects.toMatchObject({ kind });
});

it('bridge rejection is network', async () => {
  bridge.reject(new Error('timeout'));
  await expect(api.fetchLatestPost('S')).rejects.toMatchObject({ kind: 'network' });
});

it('unfollow posts the verified request', async () => {
  bridge.respond({ status: 200, text: '{"status_code":0}' });
  await api.unfollow('11', 'S11');
  const r = bridge.requests[0];
  expect(r.method).toBe('POST');
  expect(urlOf(0).pathname).toBe(UNFOLLOW_REQUEST.path);
  expect(r.headers).toMatchObject({ 'Content-Type': UNFOLLOW_REQUEST.contentType });
  expect(Object.fromEntries(new URLSearchParams(r.body))).toEqual({ type: '0', user_id: '11' });
  bridge.respond({ status: 200, text: '{"status_code":9}' });
  await expect(api.unfollow('11', 'S11')).rejects.toMatchObject({ kind: 'risk' });
});
