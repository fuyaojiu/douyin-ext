// 插件被重新加载 / 更新后，已打开页面里的旧 content script 与插件断开：chrome.runtime.id 变空，
// 再调用插件接口会报 "Extension context invalidated"。这里负责尽早发现这种情况，让界面提示刷新页面。

export const ALIVE_CHECK_MS = 5000;

// 只有这个错误说明插件已失效；"Receiving end does not exist" 等只是 service worker 暂时没起来，不算
export function isContextInvalidated(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.toLowerCase().includes('extension context invalidated');
}

export interface AliveMonitor {
  // 立即检查一次（用户操作前调用），返回插件是否仍可用
  check(): boolean;
  // 调用插件接口出错时上报，失效类错误会标记为不可用
  reportError(error: unknown): void;
  isDead(): boolean;
  // 失效时通知一次；已失效后再订阅会立刻收到
  onDead(fn: () => void): () => void;
  stop(): void;
}

export function createAliveMonitor(deps: {
  isAlive: () => boolean;
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (handle: unknown) => void;
  intervalMs?: number;
}): AliveMonitor {
  const listeners = new Set<() => void>();
  let dead = false;
  let timer: unknown = null;

  function stop() {
    if (timer !== null) deps.clearInterval(timer);
    timer = null;
  }

  function markDead() {
    if (dead) return;
    dead = true;
    stop();
    for (const fn of listeners) fn();
  }

  function check(): boolean {
    if (dead) return false;
    let ok = false;
    try {
      ok = deps.isAlive();
    } catch {
      ok = false;
    }
    if (!ok) markDead();
    return ok;
  }

  timer = deps.setInterval(check, deps.intervalMs ?? ALIVE_CHECK_MS);

  return {
    check,
    reportError(error) {
      if (isContextInvalidated(error)) markDead();
    },
    isDead: () => dead,
    onDead(fn) {
      if (dead) {
        fn();
        return () => {};
      }
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    stop,
  };
}
