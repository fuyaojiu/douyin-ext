// ISOLATED world 入口：组装依赖，接收 background 的 tick
import type { JobStartMessage, JobStopMessage, JobTickMessage, OpenTabsMessage } from '../shared/messages';
import { createBridge } from './bridge';
import { createAppDeps } from './deps';
import { createAliveMonitor } from './extension-alive';
import { handleFollowEvent } from './follow-events';
import { mountPanel } from './ui/mount';

const bridge = createBridge({
  post: (msg) => window.postMessage(msg, location.origin),
  listen: (handler) => {
    const fn = (e: MessageEvent) => {
      if (e.source === window) handler(e.data);
    };
    window.addEventListener('message', fn);
    return () => window.removeEventListener('message', fn);
  },
});

// 插件重新加载后 chrome.runtime.id 会变空；一旦失效，界面提示刷新页面，并停止再调插件接口
const alive = createAliveMonitor({
  isAlive: () => Boolean(chrome.runtime?.id),
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>),
});

function send(msg: JobStartMessage | JobStopMessage | OpenTabsMessage) {
  if (!alive.check()) return;
  try {
    chrome.runtime.sendMessage(msg).catch((e: unknown) => alive.reportError(e));
  } catch (e) {
    alive.reportError(e);
  }
}

const deps = createAppDeps({
  bridge,
  storage: chrome.storage.local,
  changes: chrome.storage.onChanged,
  runtime: {
    start: (kind, intervalMs) => send({ type: 'job:start', kind, intervalMs }),
    stop: () => send({ type: 'job:stop' }),
  },
  openTabs: (urls) => send({ type: 'tabs:open', urls }),
  alive,
});

chrome.runtime.onMessage.addListener((msg: JobTickMessage, _sender, sendResponse) => {
  if (msg.type !== 'job:tick' || msg.kind === 'export') return;
  deps.runner.handleTick(msg.kind).then(sendResponse);
  return true;
});

// 页面上的关注 / 取关（page-api 旁听到后广播）同步进已取关记录
window.addEventListener('message', (e) => {
  if (e.source !== window || alive.isDead()) return;
  handleFollowEvent(deps.store, e.data).catch((err: unknown) => alive.reportError(err));
});

// 标签页关闭或跳走时尽量释放租约，别的标签页不必等它过期
window.addEventListener('pagehide', () => {
  if (!alive.isDead()) deps.lease.release().catch(() => {});
});

mountPanel(deps);
