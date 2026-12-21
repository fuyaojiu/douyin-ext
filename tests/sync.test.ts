import { beforeEach, it, expect } from 'vitest';
import { createSyncJob, type SyncJob } from '../src/content/sync';
import { createStore, type Store } from '../src/content/store';
import { createMemoryStorage } from '../src/shared/memory-storage';
import { ApiError } from '../src/content/douyin-api';
import { rawUser } from './fixtures/raw-users';
import { makeUser } from './fixtures/users';
import { fakeApi } from './fixtures/fake-api';

const now = () => 1793000000000;
let mem: ReturnType<typeof createMemoryStorage>;
let store: Store;
let api: ReturnType<typeof fakeApi>;
let pages: ReturnType<typeof fakeApi>['pages'];
let job: SyncJob;
beforeEach(() => {
  mem = createMemoryStorage();
  store = createStore(mem);
  api = fakeApi();
  pages = api.pages;
  job = createSyncJob({ api, store, now });
});

it('fresh prepare resets progress and pages', async () => {
  await store.putSyncPage(7, [makeUser()]);
  await job.prepare();
  expect(await store.getSyncProgress()).toEqual({ status: 'running', nextOffset: 0, fetched: 0, total: null, pages: 0, startedAt: 1793000000 });
  expect(Object.keys(await mem.get(null)).some((k) => k.startsWith('syncPage:'))).toBe(false);
});

it('step writes the page and advances', async () => {
  pages[0] = { rawUsers: [rawUser({ uid: 'a', sec_uid: 'Sa' }), rawUser({ uid: 'b', sec_uid: 'Sb' })], hasMore: true, nextOffset: 20, total: 9644 };
  await job.prepare();
  expect(await job.step()).toEqual({ kind: 'continue' });
  expect(await store.getSyncProgress()).toMatchObject({ nextOffset: 20, fetched: 2, total: 9644, pages: 1 });
  expect((await mem.get('syncPage:0'))['syncPage:0']).toHaveLength(2);
});

it('last page commits and finishes', async () => {
  pages[0] = { rawUsers: [rawUser({ uid: 'a', sec_uid: 'Sa' })], hasMore: false, nextOffset: 1, total: 1 };
  await job.prepare();
  expect(await job.step()).toEqual({ kind: 'done' });
  expect(Object.keys(await store.getUsers())).toEqual(['a']);
  expect(await store.getSyncProgress()).toMatchObject({ status: 'done', finishedAt: 1793000000 });
});

it('resumes from stored progress', async () => {
  await store.setSyncProgress({ status: 'paused', nextOffset: 40, fetched: 40, total: 100, pages: 2, startedAt: 1 });
  pages[40] = { rawUsers: [rawUser({ uid: 'c', sec_uid: 'Sc' })], hasMore: true, nextOffset: 60, total: 100 };
  const fresh = createSyncJob({ api, store, now });
  await fresh.prepare();
  await fresh.step();
  expect(api.requestedOffsets).toEqual([40]);
  expect(await mem.get('syncPage:2')).toHaveProperty('syncPage:2');
});

it('api risk/network errors retry without moving', async () => {
  pages[0] = new ApiError('risk', 'x');
  await job.prepare();
  expect(await job.step()).toEqual({ kind: 'retry' });
  expect(await store.getSyncProgress()).toMatchObject({ nextOffset: 0, pages: 0 });
});

it('not logged in is fatal', async () => {
  api.selfError = new ApiError('not_logged_in', 'x');
  await job.prepare();
  expect(await job.step()).toEqual({ kind: 'fatal', message: '请先登录抖音' });
});

it('fatal when more than half of a page fails to parse', async () => {
  pages[0] = { rawUsers: [rawUser({ uid: 'a', sec_uid: 'Sa' }), {}, {}], hasMore: true, nextOffset: 20, total: 3 };
  await job.prepare();
  expect(await job.step()).toEqual({ kind: 'fatal', message: '数据格式异常，可能是抖音改版' });
  expect(await mem.get('syncPage:0')).toEqual({});
});

it('fatal when offset does not advance', async () => {
  pages[0] = { rawUsers: [rawUser({ uid: 'a', sec_uid: 'Sa' })], hasMore: true, nextOffset: 0, total: 9 };
  await job.prepare();
  expect(await job.step()).toEqual({ kind: 'fatal', message: '数据格式异常，可能是抖音改版' });
});

it('empty page with has_more ends the sync', async () => {
  pages[0] = { rawUsers: [], hasMore: true, nextOffset: 20, total: 0 };
  await job.prepare();
  expect(await job.step()).toEqual({ kind: 'done' });
});

it('getSelf is called once per instance', async () => {
  pages[0] = { rawUsers: [rawUser({ uid: 'a', sec_uid: 'Sa' })], hasMore: true, nextOffset: 20, total: 40 };
  pages[20] = { rawUsers: [rawUser({ uid: 'b', sec_uid: 'Sb' })], hasMore: false, nextOffset: 40, total: 40 };
  await job.prepare();
  await job.step();
  await job.step();
  expect(api.selfCalls).toBe(1);
});

it('pause marks paused', async () => {
  await job.prepare();
  await job.pause();
  expect(await store.getSyncProgress()).toMatchObject({ status: 'paused' });
});

it('an empty page far short of total is treated as a transient failure', async () => {
  pages[0] = { rawUsers: [], hasMore: true, nextOffset: 20, total: 9644 };
  await job.prepare();
  expect(await job.step()).toEqual({ kind: 'retry' });
  expect(await store.getSyncProgress()).toMatchObject({ status: 'running', nextOffset: 0 });
});

it('a sync whose pages were removed by another tab fails instead of committing a partial snapshot', async () => {
  pages[0] = { rawUsers: [rawUser({ uid: 'a', sec_uid: 'Sa' })], hasMore: true, nextOffset: 20, total: 2 };
  pages[20] = { rawUsers: [rawUser({ uid: 'b', sec_uid: 'Sb' })], hasMore: false, nextOffset: 40, total: 2 };
  await mem.set({ users: { old: makeUser({ uid: 'old' }) } });
  await job.prepare();
  await job.step();
  await mem.remove('syncPage:0');
  expect(await job.step()).toEqual({ kind: 'fatal', message: '同步数据不完整，请重新点"同步列表"' });
  expect(Object.keys(await store.getUsers())).toEqual(['old']);
  expect(await store.getSyncProgress()).toMatchObject({ status: 'idle' });
});

it('a fake empty last page does not shrink the snapshot below the total seen earlier', async () => {
  pages[0] = { rawUsers: [rawUser({ uid: 'a', sec_uid: 'Sa' })], hasMore: true, nextOffset: 20, total: 100 };
  pages[20] = { rawUsers: [], hasMore: false, nextOffset: 20, total: 0 };
  await job.prepare();
  await job.step();
  expect(await job.step()).toEqual({ kind: 'retry' });
  expect(await store.getSyncProgress()).toMatchObject({ status: 'running', nextOffset: 20, total: 100 });
});

it('a fake empty first page without total does not wipe an existing snapshot', async () => {
  await store.putSyncPage(0, Array.from({ length: 100 }, (_, i) => makeUser({ uid: `u${i}` })));
  await store.commitSync(1, { status: 'done', nextOffset: 100, fetched: 100, total: 100, pages: 1, startedAt: 1, finishedAt: 1 });
  pages[0] = { rawUsers: [], hasMore: false, nextOffset: 0, total: null };
  const fresh = createSyncJob({ api, store, now });
  await fresh.prepare();
  expect(await fresh.step()).toEqual({ kind: 'retry' });
  expect(Object.keys(await store.getUsers())).toHaveLength(100);
});

it('discard drops fetched pages and goes back to the last complete sync', async () => {
  await store.putSyncPage(0, [makeUser({ uid: 'old' })]);
  await store.commitSync(1, { status: 'done', nextOffset: 0, fetched: 1, total: 1, pages: 1, startedAt: 5, finishedAt: 9 });
  await store.putSyncPage(0, [makeUser({ uid: 'new' })]);
  await store.setSyncProgress({ status: 'paused', nextOffset: 20, fetched: 20, total: 100, pages: 1, startedAt: 10 });
  await job.discard();
  expect(await store.getSyncProgress()).toMatchObject({ status: 'done', fetched: 1, finishedAt: 9 });
  expect(job.snapshot()).toMatchObject({ status: 'done' });
  expect(Object.keys(await mem.get(null)).some((k) => k.startsWith('syncPage:'))).toBe(false);
  expect(Object.keys(await store.getUsers())).toEqual(['old']);
});

it('discard without any earlier sync goes back to not synced', async () => {
  await store.setSyncProgress({ status: 'paused', nextOffset: 20, fetched: 20, total: 100, pages: 1, startedAt: 10 });
  await job.discard();
  expect(await store.getSyncProgress()).toMatchObject({ status: 'idle', fetched: 0 });
});
