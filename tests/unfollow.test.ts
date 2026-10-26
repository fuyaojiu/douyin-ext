import { beforeEach, it, expect, vi } from 'vitest';
import { createUnfollower, type Unfollower } from '../src/content/unfollow';
import { createStore, type Store } from '../src/content/store';
import { createMemoryStorage } from '../src/shared/memory-storage';
import { ApiError } from '../src/content/douyin-api';
import { makeUser } from './fixtures/users';
import { fakeApi } from './fixtures/fake-api';

let t: number;
let store: Store;
let api: ReturnType<typeof fakeApi>;
let unfollow: ReturnType<typeof vi.fn<(uid: string, secUid: string) => Promise<void>>>;
let u: Unfollower;
beforeEach(() => {
  t = 1_000_000;
  store = createStore(createMemoryStorage());
  api = fakeApi();
  unfollow = vi.fn<(uid: string, secUid: string) => Promise<void>>().mockResolvedValue(undefined);
  api.unfollow = unfollow;
  u = createUnfollower({ api, store, now: () => t });
});

it('success marks unfollowed', async () => {
  expect(await u.unfollow(makeUser({ uid: 'a', secUid: 'Sa' }))).toEqual({ ok: true });
  expect(unfollow).toHaveBeenCalledWith('a', 'Sa');
  expect(await store.getUnfollowed()).toEqual(new Set(['a']));
});

it('enforces 1500ms between requests', async () => {
  await u.unfollow(makeUser({ uid: 'a' }));
  t += 1499;
  expect(await u.unfollow(makeUser({ uid: 'b' }))).toEqual({ ok: false, reason: 'too_fast' });
  t += 1;
  expect(await u.unfollow(makeUser({ uid: 'b' }))).toEqual({ ok: true });
  expect(unfollow).toHaveBeenCalledTimes(2);
});

it('second call while in flight is too_fast', async () => {
  let release!: () => void;
  unfollow.mockImplementationOnce(() => new Promise<void>((r) => { release = r; }));
  const first = u.unfollow(makeUser({ uid: 'a' }));
  t += 2000; // 已超过最小间隔，但上一次请求还没返回
  expect(await u.unfollow(makeUser({ uid: 'b' }))).toEqual({ ok: false, reason: 'too_fast' });
  release();
  await first;
  expect(unfollow).toHaveBeenCalledTimes(1);
});

it('api error is reported and not marked', async () => {
  unfollow.mockRejectedValueOnce(new ApiError('risk', '取关失败'));
  expect(await u.unfollow(makeUser({ uid: 'a' }))).toEqual({ ok: false, reason: 'error', message: '取关失败' });
  expect(await store.getUnfollowed()).toEqual(new Set());
});

it('refuses while a sync is running, without sending a request', async () => {
  const blocked = createUnfollower({ api, store, now: () => t, blocked: async () => '同步进行中，暂时不能取关' });
  expect(await blocked.unfollow(makeUser({ uid: 'a' }))).toEqual({ ok: false, reason: 'blocked', message: '同步进行中，暂时不能取关' });
  expect(unfollow).not.toHaveBeenCalled();
  expect(await store.getUnfollowed()).toEqual(new Set());
});
