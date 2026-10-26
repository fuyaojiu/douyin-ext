import type { JobStartMessage, JobStopMessage, JobTickMessage, TickReply } from '../shared/messages';
import { createScheduler } from './scheduler';

const scheduler = createScheduler({
  sendTick: (tabId, kind) => chrome.tabs.sendMessage<JobTickMessage, TickReply>(tabId, { type: 'job:tick', kind }),
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
});

chrome.runtime.onMessage.addListener((msg: JobStartMessage | JobStopMessage, sender) => {
  const tabId = sender.tab?.id;
  if (msg.type === 'job:start' && tabId !== undefined) scheduler.start(tabId, msg.kind, msg.intervalMs);
  else if (msg.type === 'job:stop') scheduler.stop(tabId);
});

chrome.tabs.onRemoved.addListener((tabId) => scheduler.stop(tabId));
