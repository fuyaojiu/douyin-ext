// 开发预览：真实的 store / job / runner / scheduler / 面板，只有抖音接口和 chrome.storage 是假的
import { createMemoryStorage } from '../src/shared/memory-storage';
import type { JobKind } from '../src/shared/types';
import { createScheduler } from '../src/background/scheduler';
import { createAppDeps, type AppDeps } from '../src/content/deps';
import { mountPanel } from '../src/content/ui/mount';
import { createFakeBridge } from './fake-douyin';
import { createAliveMonitor } from '../src/content/extension-alive';

const params = new URLSearchParams(location.search);
const userCount = Number(params.get('users') ?? 9642);
const STORAGE_KEY = `dyfm-dev-${userCount}`;

// 内存存储 + localStorage 持久化，便于验证"刷新后续跑"；数据量超出配额时只在控制台提示
const mem = createMemoryStorage();
const saved = localStorage.getItem(STORAGE_KEY);
if (saved) await mem.set(JSON.parse(saved));
let saveTimer: ReturnType<typeof setTimeout> | undefined;
mem.onChanged.addListener(() => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(await mem.get(null)));
    } catch {
      console.warn('[dyfm-dev] localStorage 配额不足，刷新后数据不会保留；用 ?users=300 试续跑');
    }
  }, 200);
});

// 在控制台执行 __dyfmKill() 可模拟插件被重新加载后的失效状态；__dyfmDiskFull(true/false) 模拟磁盘写满
const devWindow = window as unknown as { __dyfmDead?: boolean; __dyfmKill?: () => void; __dyfmDiskFull?: (on: boolean) => void };
devWindow.__dyfmKill = () => {
  devWindow.__dyfmDead = true;
};
let diskFull = false;
devWindow.__dyfmDiskFull = (on) => {
  diskFull = on;
};
const noSpace = () => Promise.reject(new Error('IO error: .../000022.log: FILE_ERROR_NO_SPACE (ChromeMethodBFE: 3::WritableFileAppend::8)'));
const storage = {
  get: mem.get,
  set: (items: Record<string, unknown>) => (diskFull ? noSpace() : mem.set(items)),
  remove: (keys: string | string[]) => (diskFull ? noSpace() : mem.remove(keys)),
};
const alive = createAliveMonitor({
  isAlive: () => !devWindow.__dyfmDead,
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>),
});

let deps: AppDeps;
const scheduler = createScheduler({
  sendTick: (_tabId, kind) => deps.runner.handleTick(kind as JobKind),
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
});
deps = createAppDeps({
  bridge: createFakeBridge({ users: userCount, latencyMs: Number(params.get('latency') ?? 150) }),
  storage,
  changes: mem.onChanged,
  runtime: { start: (kind, ms) => scheduler.start(1, kind, ms), stop: () => scheduler.stop(1) },
  intervals: { sync: 50, scan: 50 },
  // 预览里没有 chrome.tabs，只打印要打开的链接
  openTabs: (urls) => console.info('[dyfm] open tabs', urls),
  alive,
});
mountPanel(deps);
