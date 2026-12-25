import { beforeEach, it, expect } from 'vitest';
import { createLease } from '../src/content/lease';
import { createMemoryStorage } from '../src/shared/memory-storage';

let t: number;
let mem: ReturnType<typeof createMemoryStorage>;
const now = () => t;
beforeEach(() => {
  t = 1_000_000;
  mem = createMemoryStorage();
});

it('a free lease can be acquired', async () => {
  const a = createLease({ area: mem, owner: 'A', now });
  expect(await a.acquire('sync', t + 30000)).toBe(true);
  expect(await a.peek()).toEqual({ owner: 'A', kind: 'sync', expiresAt: t + 30000 });
});

it('another tab cannot take a live lease, but can after it expires', async () => {
  const a = createLease({ area: mem, owner: 'A', now });
  const b = createLease({ area: mem, owner: 'B', now });
  await a.acquire('sync', t + 30000);
  expect(await b.acquire('scan', t + 30000)).toBe(false);
  t += 30001;
  expect(await a.peek()).toBeNull();
  expect(await b.acquire('scan', t + 30000)).toBe(true);
});

it('the owner can renew its own lease', async () => {
  const a = createLease({ area: mem, owner: 'A', now });
  await a.acquire('scan', t + 30000);
  expect(await a.acquire('scan', t + 90000)).toBe(true);
  expect((await a.peek())!.expiresAt).toBe(t + 90000);
});

it('release only removes the caller’s own lease', async () => {
  const a = createLease({ area: mem, owner: 'A', now });
  const b = createLease({ area: mem, owner: 'B', now });
  await a.acquire('sync', t + 30000);
  await b.release();
  expect((await a.peek())!.owner).toBe('A');
  await a.release();
  expect(await a.peek()).toBeNull();
});

it('leases with different keys do not block each other', async () => {
  const douyin = createLease({ area: mem, owner: 'A', now });
  const zhihu = createLease({ area: mem, owner: 'B', now, key: 'zhihuLock' });
  await douyin.acquire('scan', t + 30000);
  expect(await zhihu.acquire('export', t + 30000)).toBe(true);
  expect((await douyin.peek())!.owner).toBe('A');
});
