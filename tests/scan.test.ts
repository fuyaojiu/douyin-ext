import { beforeEach, it, expect } from 'vitest';
import { createScanJob, type ScanJob } from '../src/content/scan';
import { createStore, type Store } from '../src/content/store';
import { createMemoryStorage } from '../src/shared/memory-storage';
import { ApiError } from '../src/content/douyin-api';
import { makeUser } from './fixtures/users';
import { fakeApi } from './fixtures/fake-api';

const now = () => 1793000000000;
let store: Store;
let api: ReturnType<typeof fakeApi>;
let job: ScanJob;

async function setUsers(uids: string[]) {
  await store.putSyncPage(0, uids.map((uid) => makeUser({ uid })));
  await store.commitSync(1, { status: 'done', nextOffset: 0, fetched: uids.length, total: uids.length, pages: 1, startedAt: 1, finishedAt: 1 });
}

beforeEach(async () => {
  store = createStore(createMemoryStorage());
  api = fakeApi();
  await setUsers(['a', 'b', 'c']);
  job = createScanJob({ api, store, now });
});

it('prepare builds the queue from stored data', async () => {
  await job.prepare();
  expect(await store.getScanProgress()).toEqual({ status: 'running', queue: ['a', 'b', 'c'], done: 0, total: 3, failures: {} });
});

it('resumes stored queue', async () => {
  await store.setScanProgress({ status: 'paused', queue: ['c'], done: 2, total: 3, failures: {} });
  const fresh = createScanJob({ api, store, now });
  await fresh.prepare();
  expect(fresh.snapshot()).toMatchObject({ status: 'running', queue: ['c'], done: 2 });
});

it('success records the newest create_time and flushes every 10', async () => {
  await setUsers(Array.from({ length: 11 }, (_, i) => `u${i}`));
  api.defaultPost = [1780000000, 1790000000];
  await job.prepare();
  for (let i = 0; i < 9; i++) await job.step();
  expect(await store.getActivity()).toEqual({});
  await job.step();
  const act = await store.getActivity();
  expect(Object.keys(act)).toHaveLength(10);
  expect(act.u0).toEqual({ uid: 'u0', lastPostAt: 1790000000, checkedAt: 1793000000 });
});

it('an empty post list for an account that has works is a soft failure, never "no works"', async () => {
  await setUsers(['a']);
  api.posts['S-a'] = [];
  await job.prepare();
  expect(await job.step()).toEqual({ kind: 'continue' });
  expect(job.snapshot()).toMatchObject({ queue: ['a'], failures: { a: 1 }, done: 0 });
  expect(await job.step()).toEqual({ kind: 'done' });
  expect(await store.getActivity()).toEqual({});
  expect(await store.getScanProgress()).toMatchObject({ status: 'done', done: 1 });
});

it('network failure requeues once, then drops', async () => {
  await setUsers(['a', 'b']);
  api.posts['S-a'] = new ApiError('network', 'timeout');
  await job.prepare();
  expect(await job.step()).toEqual({ kind: 'continue' });
  expect(job.snapshot()).toMatchObject({ queue: ['b', 'a'], failures: { a: 1 }, done: 0 });
  await job.step();
  await job.step();
  expect(job.snapshot()).toMatchObject({ queue: [], done: 2 });
});

it('risk failure requeues and asks to retry', async () => {
  api.posts['S-a'] = new ApiError('risk', 'status_code 2154');
  await job.prepare();
  expect(await job.step()).toEqual({ kind: 'retry' });
  expect(job.snapshot()!.queue.at(-1)).toBe('a');
});

it('skips uids unfollowed after prepare', async () => {
  await job.prepare();
  await store.addUnfollowed('a');
  expect(await job.step()).toEqual({ kind: 'continue' });
  expect(api.calls).toEqual([]);
  expect(job.snapshot()).toMatchObject({ done: 1 });
});

it('current() is set only during the request', async () => {
  let seenCurrent: string | null = null;
  api.fetchLatestPost = async () => {
    seenCurrent = job.current();
    return [];
  };
  await job.prepare();
  await job.step();
  expect(seenCurrent).toBe('a');
  expect(job.current()).toBeNull();
});

it('pause flushes pending records', async () => {
  await job.prepare();
  await job.step();
  await job.pause();
  expect(Object.keys(await store.getActivity())).toEqual(['a']);
  expect(await store.getScanProgress()).toMatchObject({ status: 'paused', queue: ['b', 'c'] });
});

it('an account with a zero list count gets scanned: image-only posts give a time, no posts give "no works"', async () => {
  await store.putSyncPage(0, [makeUser({ uid: 'img', awemeCount: 0 }), makeUser({ uid: 'empty', awemeCount: 0 })]);
  await store.commitSync(1, { status: 'done', nextOffset: 0, fetched: 2, total: 2, pages: 1, startedAt: 1, finishedAt: 1 });
  api.posts['S-img'] = [1790000000];
  api.posts['S-empty'] = [];
  await job.prepare();
  await job.step();
  expect(await job.step()).toEqual({ kind: 'done' });
  const act = await store.getActivity();
  expect(act.img.lastPostAt).toBe(1790000000);
  expect(act.empty.lastPostAt).toBeNull();
});

it('pause still notifies subscribers when saving fails (e.g. disk full), so the panel drops the "scanning" marker', async () => {
  const mem = createMemoryStorage();
  let full = false;
  store = createStore({ get: mem.get, set: (items) => (full ? Promise.reject(new Error('FILE_ERROR_NO_SPACE')) : mem.set(items)), remove: mem.remove });
  await setUsers(['a']);
  job = createScanJob({ api, store, now });
  await job.prepare();
  const seen: (string | undefined)[] = [];
  job.subscribe(() => seen.push(job.snapshot()?.status));
  full = true;
  await expect(job.pause()).rejects.toThrow('FILE_ERROR_NO_SPACE');
  expect(seen).toEqual(['paused']);
});

it('discard clears the unfinished scan but keeps activity already found', async () => {
  await job.prepare();
  await job.step();
  await job.pause();
  const found = await store.getActivity();
  const fresh = createScanJob({ api, store, now });
  await fresh.discard();
  expect(await store.getScanProgress()).toEqual({ status: 'idle', queue: [], done: 0, total: 0, failures: {} });
  expect(await store.getActivity()).toEqual(found);
  // 再开始扫描时重新建队列，而不是接着旧的
  await fresh.prepare();
  expect((await store.getScanProgress())?.status).toBe('running');
});
