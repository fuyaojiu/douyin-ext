import { BRIDGE_CONTENT, BRIDGE_PAGE, type BridgeRequest, type BridgeResponse, type XhrRequest, type XhrResponse } from '../shared/messages';

export interface Bridge {
  xhr(req: XhrRequest): Promise<XhrResponse>;
}

interface Pending {
  resolve(res: XhrResponse): void;
  reject(err: Error): void;
  timer: ReturnType<typeof setTimeout>;
}

export function createBridge(opts: {
  post(msg: BridgeRequest): void;
  listen(handler: (data: unknown) => void): () => void;
  timeoutMs?: number;
  newId?: () => string;
}): Bridge {
  const timeoutMs = opts.timeoutMs ?? 15000;
  const newId = opts.newId ?? (() => crypto.randomUUID());
  const pending = new Map<string, Pending>();

  opts.listen((data) => {
    const msg = data as BridgeResponse | null;
    if (typeof msg !== 'object' || msg === null || msg.source !== BRIDGE_PAGE) return;
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    clearTimeout(p.timer);
    if (msg.res) p.resolve(msg.res);
    else p.reject(new Error(msg.error ?? 'bridge error'));
  });

  return {
    xhr(req) {
      return new Promise((resolve, reject) => {
        const id = newId();
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error('timeout'));
        }, timeoutMs);
        pending.set(id, { resolve, reject, timer });
        opts.post({ source: BRIDGE_CONTENT, id, req });
      });
    },
  };
}
