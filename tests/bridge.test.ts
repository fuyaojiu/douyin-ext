import { afterEach, describe, it, expect, vi } from 'vitest';
import { createBridge } from '../src/content/bridge';
import { handleMessage } from '../src/page/handle-message';
import { BRIDGE_PAGE, type BridgeRequest, type XhrRequest, type XhrResponse } from '../src/shared/messages';

type DoXhr = (req: XhrRequest) => Promise<XhrResponse>;

// 内存通道：bridge.post → handleMessage → reply → bridge 的 listener，都异步投递，模拟 postMessage
function wired(doXhr: DoXhr) {
  let toBridge: ((d: unknown) => void) | null = null;
  return createBridge({
    post: (msg) => queueMicrotask(() => handleMessage(msg, doXhr, (res) => queueMicrotask(() => toBridge?.(res)))),
    listen: (h) => { toBridge = h; return () => { toBridge = null; }; },
  });
}

afterEach(() => vi.useRealTimers());

describe('bridge', () => {
  it('round trip', async () => {
    const doXhr = vi.fn<DoXhr>().mockResolvedValue({ status: 200, text: 'ok' });
    await expect(wired(doXhr).xhr({ method: 'GET', url: '/x' })).resolves.toEqual({ status: 200, text: 'ok' });
    expect(doXhr).toHaveBeenCalledWith({ method: 'GET', url: '/x' });
  });

  it('concurrent requests resolve to their own responses even when replies arrive out of order', async () => {
    const doXhr: DoXhr = (req) =>
      req.url === '/slow'
        ? new Promise((r) => setTimeout(() => r({ status: 200, text: 'slow' }), 50))
        : Promise.resolve({ status: 200, text: 'fast' });
    const bridge = wired(doXhr);
    const [a, b] = await Promise.all([bridge.xhr({ method: 'GET', url: '/slow' }), bridge.xhr({ method: 'GET', url: '/fast' })]);
    expect([a.text, b.text]).toEqual(['slow', 'fast']);
  });

  it('bridge ignores foreign sources and unknown ids', async () => {
    const posted: BridgeRequest[] = [];
    let pushToBridge: (d: unknown) => void = () => {};
    const manualBridge = createBridge({ post: (m) => posted.push(m), listen: (h) => { pushToBridge = h; return () => {}; } });
    const p = manualBridge.xhr({ method: 'GET', url: '/' });
    const id = posted[0].id;
    pushToBridge({ source: 'other', id, res: { status: 500, text: 'bad' } });
    pushToBridge({ source: BRIDGE_PAGE, id: 'nope', res: { status: 500, text: 'bad' } });
    pushToBridge({ source: BRIDGE_PAGE, id, res: { status: 200, text: 'good' } });
    await expect(p).resolves.toEqual({ status: 200, text: 'good' });
  });

  it('handleMessage ignores non-content messages', () => {
    const doXhr = vi.fn<DoXhr>();
    const reply = vi.fn();
    handleMessage({ source: 'x', id: '1', req: { method: 'GET', url: '/' } }, doXhr, reply);
    expect(doXhr).not.toHaveBeenCalled();
    expect(reply).not.toHaveBeenCalled();
  });

  it('times out after 15000ms', async () => {
    vi.useFakeTimers();
    const silentBridge = createBridge({ post: () => {}, listen: () => () => {} });
    const p = silentBridge.xhr({ method: 'GET', url: '/' });
    const check = expect(p).rejects.toThrow('timeout');
    vi.advanceTimersByTime(15000);
    await check;
  });

  it('propagates doXhr errors', async () => {
    const doXhr = vi.fn<DoXhr>().mockRejectedValue(new Error('boom'));
    await expect(wired(doXhr).xhr({ method: 'GET', url: '/' })).rejects.toThrow('boom');
  });
});
