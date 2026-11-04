// 开发预览：真实的 store / job / runner / scheduler / 面板，只有抖音接口和 chrome.storage 是假的
import { createMemoryStorage } from '../src/shared/memory-storage';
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

// 在控制台执行 __dyfmKill() 可模拟插件被重新加载后的失效状态
const devWindow = window as unknown as { __dyfmDead?: boolean; __dyfmKill?: () => void };
devWindow.__dyfmKill = () => {
  devWindow.__dyfmDead = true;
};
const alive = createAliveMonitor({
  isAlive: () => !devWindow.__dyfmDead,
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>),
});

let deps: AppDeps;
const scheduler = createScheduler({
  sendTick: (_tabId, kind) => deps.runner.handleTick(kind),
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
});
deps = createAppDeps({
  bridge: createFakeBridge({ users: userCount, latencyMs: Number(params.get('latency') ?? 150) }),
  storage: mem,
  changes: mem.onChanged,
  runtime: { start: (kind, ms) => scheduler.start(1, kind, ms), stop: () => scheduler.stop(1) },
  intervals: { sync: 50, scan: 50 },
  alive,
});
mountPanel(deps);
