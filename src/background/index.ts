import type { JobStartMessage, JobStopMessage, JobTickMessage, OpenTabsMessage, TickReply } from '../shared/messages';
import { createScheduler } from './scheduler';

const newScheduler = () =>
  createScheduler({
    sendTick: (tabId, kind) => chrome.tabs.sendMessage<JobTickMessage, TickReply>(tabId, { type: 'job:tick', kind }),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  });

// 一个节拍器同一时间只跑一个任务；抖音和知乎各用一个，互不打断
const douyin = newScheduler();
const zhihu = newScheduler();

chrome.runtime.onMessage.addListener((msg: JobStartMessage | JobStopMessage | OpenTabsMessage, sender) => {
  const tabId = sender.tab?.id;
  if (msg.type === 'tabs:open') {
    // 不切走当前页；紧挨着来源标签页依次排开
    const base = sender.tab?.index;
    msg.urls.forEach((url, i) => {
      void chrome.tabs.create({ url, active: false, ...(base !== undefined && { index: base + 1 + i }), ...(tabId !== undefined && { openerTabId: tabId }) });
    });
    return;
  }
  if (tabId === undefined) return;
  if (msg.type === 'job:start') (msg.kind === 'export' ? zhihu : douyin).start(tabId, msg.kind, msg.intervalMs);
  else if (msg.type === 'job:stop') stop(tabId);
});

// 只会停掉属于这个标签页的任务
function stop(tabId: number) {
  douyin.stop(tabId);
  zhihu.stop(tabId);
}

chrome.tabs.onRemoved.addListener(stop);
