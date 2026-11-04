import { afterEach, beforeEach, it, expect, vi } from 'vitest';
import { createJobRunner, LEASE_MS, type JobRunner } from '../src/content/job-runner';
import { createLease, type JobLease } from '../src/content/lease';
import { createMemoryStorage, type StorageAreaLike } from '../src/shared/memory-storage';
import type { JobKind, StepOutcome } from '../src/shared/types';

function fakeJob() {
  return {
    prepare: vi.fn(async () => {}),
    step: vi.fn<() => Promise<StepOutcome>>(),
    pause: vi.fn(async () => {}),
    subscribe: vi.fn(() => () => {}),
  };
}
const script = (job: ReturnType<typeof fakeJob>, outcomes: StepOutcome[]) => {
  for (const o of outcomes) job.step.mockResolvedValueOnce(o);
};

let jobs: Record<JobKind, ReturnType<typeof fakeJob>>;
type Start = (kind: JobKind, intervalMs: number) => void;
let runtime: { start: ReturnType<typeof vi.fn<Start>>; stop: ReturnType<typeof vi.fn<() => void>> };
let r: JobRunner;
let mem: ReturnType<typeof createMemoryStorage>;
let otherTab: JobLease;
// 磁盘写满时 chrome.storage 的写操作报这个错
const NO_SPACE = new Error('IO error: .../000022.log: FILE_ERROR_NO_SPACE (ChromeMethodBFE: 3::WritableFileAppend::8)');
let diskFull: boolean;
beforeEach(() => {
  vi.useFakeTimers();
  jobs = { sync: fakeJob(), scan: fakeJob() };
  runtime = { start: vi.fn<Start>(), stop: vi.fn<() => void>() };
  mem = createMemoryStorage();
  diskFull = false;
  const area: StorageAreaLike = {
    get: mem.get,
    set: (items) => (diskFull ? Promise.reject(NO_SPACE) : mem.set(items)),
    remove: (keys) => (diskFull ? Promise.reject(NO_SPACE) : mem.remove(keys)),
  };
  const now = () => Date.now();
  otherTab = createLease({ area: mem, owner: 'other-tab', now });
  r = createJobRunner({
    lease: createLease({ area, owner: 'this-tab', now }),
    jobs,
    runtime,
    timers: { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) },
    now: () => Date.now(),
  });
});
afterEach(() => vi.useRealTimers());

it('run starts the background job', async () => {
  await r.run('scan');
  expect(jobs.scan.prepare).toHaveBeenCalled();
  expect(runtime.start).toHaveBeenCalledWith('scan', 2000);
  expect(r.state()).toEqual({ status: 'running', kind: 'scan' });
});

it('ignores ticks when not running that kind', async () => {
  expect(await r.handleTick('scan')).toBe('stop');
  await r.run('sync');
  expect(await r.handleTick('scan')).toBe('stop');
  expect(jobs.scan.step).not.toHaveBeenCalled();
});

it('continue and done', async () => {
  await r.run('scan');
  script(jobs.scan, [{ kind: 'continue' }, { kind: 'done' }]);
  expect(await r.handleTick('scan')).toBe('continue');
  expect(await r.handleTick('scan')).toBe('stop');
  expect(r.state()).toEqual({ status: 'idle' });
});

it('backs off 30s, 60s, 120s, then pauses with the risk message', async () => {
  await r.run('scan');
  script(jobs.scan, [{ kind: 'retry' }, { kind: 'retry' }, { kind: 'retry' }, { kind: 'retry' }]);
  for (const wait of [30000, 60000, 120000]) {
    expect(await r.handleTick('scan')).toBe('stop');
    expect(r.state()).toMatchObject({ status: 'waiting', kind: 'scan' });
    runtime.start.mockClear();
    await vi.advanceTimersByTimeAsync(wait - 1);
    expect(runtime.start).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(runtime.start).toHaveBeenCalledWith('scan', 2000);
  }
  expect(await r.handleTick('scan')).toBe('stop');
  expect(jobs.scan.pause).toHaveBeenCalled();
  expect(r.state()).toEqual({ status: 'paused', kind: 'scan', message: '抖音暂时限制了请求。如果页面弹出验证，请先完成；没有弹出就过段时间再点继续（可先打开抖音自己的关注列表，看是否已恢复）' });
});

it('a success resets the backoff level', async () => {
  await r.run('scan');
  script(jobs.scan, [{ kind: 'retry' }, { kind: 'continue' }, { kind: 'retry' }]);
  await r.handleTick('scan');
  await vi.advanceTimersByTimeAsync(30000);
  await r.handleTick('scan');
  await r.handleTick('scan');
  expect(r.state()).toMatchObject({ status: 'waiting', retryAt: Date.now() + 30000 });
});

it('fatal pauses with its message', async () => {
  await r.run('sync');
  script(jobs.sync, [{ kind: 'fatal', message: '请先登录抖音' }]);
  await r.handleTick('sync');
  expect(r.state()).toEqual({ status: 'paused', kind: 'sync', message: '请先登录抖音' });
});

it('a thrown step error pauses with its message instead of leaving the tick unanswered', async () => {
  await r.run('sync');
  jobs.sync.step.mockRejectedValueOnce(new Error('boom'));
  expect(await r.handleTick('sync')).toBe('stop');
  expect(r.state()).toEqual({ status: 'paused', kind: 'sync', message: 'boom' });
});

it('pause stops runtime, clears backoff, pauses the job', async () => {
  await r.run('scan');
  script(jobs.scan, [{ kind: 'retry' }]);
  await r.handleTick('scan');
  await r.pause();
  runtime.start.mockClear();
  await vi.advanceTimersByTimeAsync(200000);
  expect(runtime.stop).toHaveBeenCalled();
  expect(jobs.scan.pause).toHaveBeenCalled();
  expect(runtime.start).not.toHaveBeenCalled();
  expect(r.state()).toEqual({ status: 'paused', kind: 'scan' });
});

it('watchdog restarts when ticks stop arriving', async () => {
  await r.run('scan');
  runtime.start.mockClear();
  await vi.advanceTimersByTimeAsync(89999);
  expect(runtime.start).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(runtime.start).toHaveBeenCalledWith('scan', 2000);
});

it('notifies subscribers on state change', async () => {
  const fn = vi.fn();
  r.subscribe(fn);
  await r.run('sync');
  expect(fn).toHaveBeenCalled();
});

it('run refuses while another tab holds the lease, without touching the job', async () => {
  await otherTab.acquire('sync', Date.now() + LEASE_MS);
  expect(await r.run('scan')).toBe(false);
  expect(jobs.scan.prepare).not.toHaveBeenCalled();
  expect(runtime.start).not.toHaveBeenCalled();
  expect(r.state()).toEqual({ status: 'idle' });
});

it('a tick yields when another tab has taken over the lease', async () => {
  await r.run('scan');
  await vi.advanceTimersByTimeAsync(LEASE_MS + 1);
  await otherTab.acquire('scan', Date.now() + LEASE_MS);
  expect(await r.handleTick('scan')).toBe('stop');
  expect(jobs.scan.step).not.toHaveBeenCalled();
  expect(r.state()).toEqual({ status: 'paused', kind: 'scan', message: '任务正在另一个标签页运行' });
});

it('watchdog yields to another tab instead of restarting', async () => {
  await r.run('scan');
  runtime.start.mockClear();
  await vi.advanceTimersByTimeAsync(LEASE_MS + 1);
  await otherTab.acquire('scan', Date.now() + 10 * LEASE_MS);
  await vi.advanceTimersByTimeAsync(90000);
  expect(runtime.start).not.toHaveBeenCalled();
  expect(r.state()).toMatchObject({ status: 'paused', message: '任务正在另一个标签页运行' });
});

it('the lease is held while waiting and released when the job stops', async () => {
  await r.run('scan');
  script(jobs.scan, [{ kind: 'retry' }]);
  await r.handleTick('scan');
  const waiting = r.state() as { retryAt: number };
  expect((await otherTab.peek())!.expiresAt).toBeGreaterThan(waiting.retryAt);
  expect(await otherTab.acquire('sync', Date.now() + LEASE_MS)).toBe(false);
  await r.pause();
  expect(await otherTab.peek()).toBeNull();
});

// 磁盘写满等写存储失败：任务必须落到明确的状态（暂停 / 空闲），不能卡在"运行中"让按钮一直灰着
it('a tick that cannot renew the lease pauses instead of staying running', async () => {
  await r.run('scan');
  await vi.advanceTimersByTimeAsync(LEASE_MS / 2 + 1);
  diskFull = true;
  expect(await r.handleTick('scan')).toBe('stop');
  expect(jobs.scan.step).not.toHaveBeenCalled();
  expect(runtime.stop).toHaveBeenCalled();
  expect(r.state()).toEqual({ status: 'paused', kind: 'scan', message: NO_SPACE.message });
});

it('a failed step still pauses when saving the paused progress fails too', async () => {
  await r.run('sync');
  jobs.sync.step.mockRejectedValueOnce(NO_SPACE);
  jobs.sync.pause.mockRejectedValueOnce(NO_SPACE);
  diskFull = true;
  expect(await r.handleTick('sync')).toBe('stop');
  expect(r.state()).toEqual({ status: 'paused', kind: 'sync', message: NO_SPACE.message });
});

it('a backoff that cannot extend the lease pauses instead of staying running', async () => {
  await r.run('scan');
  script(jobs.scan, [{ kind: 'retry' }]);
  diskFull = true;
  expect(await r.handleTick('scan')).toBe('stop');
  expect(r.state()).toEqual({ status: 'paused', kind: 'scan', message: NO_SPACE.message });
  runtime.start.mockClear();
  await vi.advanceTimersByTimeAsync(200000);
  expect(runtime.start).not.toHaveBeenCalled();
});

it('a finished job ends idle even if releasing the lease fails', async () => {
  await r.run('scan');
  script(jobs.scan, [{ kind: 'done' }]);
  diskFull = true;
  expect(await r.handleTick('scan')).toBe('stop');
  expect(r.state()).toEqual({ status: 'idle' });
});

it('the watchdog pauses when it cannot renew the lease', async () => {
  await r.run('scan');
  runtime.start.mockClear();
  diskFull = true;
  await vi.advanceTimersByTimeAsync(90000);
  expect(runtime.start).not.toHaveBeenCalled();
  expect(r.state()).toEqual({ status: 'paused', kind: 'scan', message: NO_SPACE.message });
});

it('pause ends paused even when saving progress fails, and still reports the error', async () => {
  await r.run('scan');
  jobs.scan.pause.mockRejectedValueOnce(NO_SPACE);
  await expect(r.pause()).rejects.toBe(NO_SPACE);
  expect(r.state()).toEqual({ status: 'paused', kind: 'scan' });
});

it('after a disk-full pause, continuing works once space is back', async () => {
  await r.run('sync');
  jobs.sync.step.mockRejectedValueOnce(NO_SPACE);
  jobs.sync.pause.mockRejectedValueOnce(NO_SPACE);
  diskFull = true;
  await r.handleTick('sync');
  diskFull = false;
  expect(await r.run('sync')).toBe(true);
  expect(r.state()).toEqual({ status: 'running', kind: 'sync' });
});
