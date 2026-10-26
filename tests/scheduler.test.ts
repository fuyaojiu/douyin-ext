import { afterEach, beforeEach, it, expect, vi } from 'vitest';
import { createScheduler, type Scheduler } from '../src/background/scheduler';
import type { JobKind } from '../src/shared/types';
import type { TickReply } from '../src/shared/messages';

let sendTick: ReturnType<typeof vi.fn<(tabId: number, kind: JobKind) => Promise<TickReply>>>;
let s: Scheduler;
beforeEach(() => {
  vi.useFakeTimers();
  sendTick = vi.fn<(tabId: number, kind: JobKind) => Promise<TickReply>>();
  s = createScheduler({ sendTick, setTimer: (fn, ms) => setTimeout(fn, ms), clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) });
});
afterEach(() => vi.useRealTimers());

it('ticks immediately, then after the interval', async () => {
  sendTick.mockResolvedValue('continue');
  s.start(1, 'scan', 2000);
  await vi.advanceTimersByTimeAsync(0);
  expect(sendTick).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1999);
  expect(sendTick).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(sendTick).toHaveBeenCalledTimes(2);
  expect(sendTick).toHaveBeenLastCalledWith(1, 'scan');
});

it('stop reply ends the job', async () => {
  sendTick.mockResolvedValue('stop');
  s.start(1, 'sync', 1000);
  await vi.advanceTimersByTimeAsync(5000);
  expect(sendTick).toHaveBeenCalledTimes(1);
  expect(s.current()).toBeNull();
});

it('rejected tick ends the job', async () => {
  sendTick.mockRejectedValue(new Error('no tab'));
  s.start(1, 'sync', 1000);
  await vi.advanceTimersByTimeAsync(5000);
  expect(sendTick).toHaveBeenCalledTimes(1);
  expect(s.current()).toBeNull();
});

it('stop(tabId) clears the pending timer; other tab ids are ignored', async () => {
  sendTick.mockResolvedValue('continue');
  s.start(1, 'scan', 2000);
  await vi.advanceTimersByTimeAsync(0);
  s.stop(2);
  expect(s.current()).toEqual({ tabId: 1, kind: 'scan' });
  s.stop(1);
  await vi.advanceTimersByTimeAsync(10000);
  expect(sendTick).toHaveBeenCalledTimes(1);
});

it('a late reply from a replaced job is ignored', async () => {
  let resolveOld!: (r: TickReply) => void;
  sendTick.mockImplementationOnce(() => new Promise<TickReply>((r) => { resolveOld = r; })).mockResolvedValue('stop');
  s.start(1, 'sync', 1000);
  s.start(1, 'scan', 2000);
  resolveOld('continue');
  await vi.advanceTimersByTimeAsync(10000);
  expect(sendTick).toHaveBeenCalledTimes(2);
});
