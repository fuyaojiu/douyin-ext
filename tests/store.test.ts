import { beforeEach, it, expect } from 'vitest';
import { createMemoryStorage } from '../src/shared/memory-storage';
import { createStore, type Store } from '../src/content/store';
import { DEFAULT_FILTERS } from '../src/content/filter';
import { makeUser } from './fixtures/users';
import type { SyncProgress } from '../src/shared/types';

const DONE: SyncProgress = { status: 'done', nextOffset: 40, fetched: 2, total: 2, pages: 2, startedAt: 1, finishedAt: 2 };

let mem: ReturnType<typeof createMemoryStorage>;
let store: Store;
beforeEach(() => {
  mem = createMemoryStorage();
  store = createStore(mem, mem.onChanged);
});

it('commitSync replaces users with all pages and clears page keys', async () => {
  await mem.set({ users: { old: makeUser({ uid: 'old' }) } });
  await store.putSyncPage(0, [makeUser({ uid: 'a' })]);
  await store.putSyncPage(1, [makeUser({ uid: 'b' })]);
  expect(await store.commitSync(2, DONE)).toBe(2);
  expect(Object.keys(await store.getUsers()).sort()).toEqual(['a', 'b']);
  expect(Object.keys(await mem.get(null)).filter((k) => k.startsWith('syncPage:'))).toEqual([]);
});

it('commitSync drops re-followed uids from unfollowed', async () => {
  await store.addUnfollowed('a');
  await store.addUnfollowed('z');
  await store.putSyncPage(0, [makeUser({ uid: 'a' })]);
  await store.commitSync(1, DONE);
  expect([...(await store.getUnfollowed())]).toEqual(['z']);
});

it('putActivity merges by uid', async () => {
  await store.putActivity([{ uid: 'a', lastPostAt: 1, checkedAt: 1 }, { uid: 'b', lastPostAt: 2, checkedAt: 1 }]);
  await store.putActivity([{ uid: 'a', lastPostAt: 9, checkedAt: 2 }]);
  expect(await store.getActivity()).toEqual({ a: { uid: 'a', lastPostAt: 9, checkedAt: 2 }, b: { uid: 'b', lastPostAt: 2, checkedAt: 1 } });
});

it('unfollowed set dedupes', async () => {
  await store.addUnfollowed('a');
  await store.addUnfollowed('a');
  expect([...(await store.getUnfollowed())]).toEqual(['a']);
});

it('progress and filters roundtrip, null when unset', async () => {
  expect(await store.getSyncProgress()).toBeNull();
  const p = { status: 'running', nextOffset: 40, fetched: 40, total: 9644, pages: 2, startedAt: 1 } as const;
  await store.setSyncProgress(p);
  expect(await store.getSyncProgress()).toEqual(p);
  await store.setFilters(DEFAULT_FILTERS);
  expect(await store.getFilters()).toEqual(DEFAULT_FILTERS);
});

it('clearSyncPages only removes page keys', async () => {
  await store.putSyncPage(0, []);
  await store.setFilters(DEFAULT_FILTERS);
  await store.clearSyncPages();
  expect(Object.keys(await mem.get(null))).toEqual(['filters']);
});

it('onChanged reports keys until unsubscribed', async () => {
  const seen: string[][] = [];
  const off = store.onChanged((k) => seen.push(k));
  await store.addUnfollowed('a');
  off();
  await store.addUnfollowed('b');
  expect(seen).toEqual([['unfollowed']]);
});

it('commitSync refuses when a page is missing and leaves the snapshot alone', async () => {
  await mem.set({ users: { old: makeUser({ uid: 'old' }) } });
  await store.putSyncPage(0, [makeUser({ uid: 'a' })]);
  await store.putSyncPage(2, [makeUser({ uid: 'c' })]);
  expect(await store.commitSync(3, DONE)).toBeNull();
  expect(Object.keys(await store.getUsers())).toEqual(['old']);
  expect(await store.getSyncProgress()).toBeNull();
});

it('commitSync writes users, progress and meta in a single write', async () => {
  await store.putSyncPage(0, [makeUser({ uid: 'a' }), makeUser({ uid: 'b' })]);
  const writes: string[][] = [];
  const off = store.onChanged((k) => writes.push(k));
  await store.commitSync(1, DONE);
  off();
  expect(writes[0].sort()).toEqual(['syncProgress', 'users', 'usersMeta']);
  expect(await store.getSyncProgress()).toEqual(DONE);
  expect(await store.getUsersMeta()).toEqual({ count: 2, committedAt: 2 });
});
