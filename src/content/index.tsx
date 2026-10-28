// ISOLATED world 入口：组装依赖，接收 background 的 tick
import type { JobStartMessage, JobStopMessage, JobTickMessage } from '../shared/messages';
import { createBridge } from './bridge';
import { createAppDeps } from './deps';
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

const deps = createAppDeps({
  bridge,
  storage: chrome.storage.local,
  changes: chrome.storage.onChanged,
  runtime: {
    start: (kind, intervalMs) => void chrome.runtime.sendMessage<JobStartMessage>({ type: 'job:start', kind, intervalMs }),
    stop: () => void chrome.runtime.sendMessage<JobStopMessage>({ type: 'job:stop' }),
  },
});

chrome.runtime.onMessage.addListener((msg: JobTickMessage, _sender, sendResponse) => {
  if (msg.type !== 'job:tick') return;
  deps.runner.handleTick(msg.kind).then(sendResponse);
  return true;
});

// 页面上的关注 / 取关（page-api 旁听到后广播）同步进已取关记录
window.addEventListener('message', (e) => {
  if (e.source === window) void handleFollowEvent(deps.store, e.data);
});

// 标签页关闭或跳走时尽量释放租约，别的标签页不必等它过期
window.addEventListener('pagehide', () => void deps.lease.release());

mountPanel(deps);
