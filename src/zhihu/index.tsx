// 知乎页面 ISOLATED world 入口：组装依赖，接收 background 的 tick
import { ApiError } from '../shared/api-error';
import type { JobStartMessage, JobStopMessage, JobTickMessage } from '../shared/messages';
import { createAliveMonitor } from '../content/extension-alive';
import { createZhihuApi } from './api';
import { createZhihuDeps } from './deps';
import { createDomDriver, profilePath } from './dom-driver';
import { fetchImage, get } from './fetch';
import { createFolder } from './folder';
import { ZHIHU_CONTENT, type ReadyMessage } from './messages';
import { createPageData } from './page-data';
import { mountPanel } from './ui/mount';

const OPEN_FLAG = 'dyfm-zhihu-open';
const LOGIN_RETRY_MS = 30000;

const api = createZhihuApi(get);

// 没登录就不显示按钮；限流或断网时过一会儿再试
async function waitForUser(): Promise<string | null> {
  for (;;) {
    try {
      return (await api.getMe()).token;
    } catch (e) {
      if (!(e instanceof ApiError) || e.kind === 'not_logged_in') return null;
      await new Promise((r) => setTimeout(r, LOGIN_RETRY_MS));
    }
  }
}

async function start() {
  const user = await waitForUser();
  if (user === null) return;

  const alive = createAliveMonitor({
    isAlive: () => Boolean(chrome.runtime?.id),
    setInterval: (fn, ms) => setInterval(fn, ms),
    clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>),
  });
  const send = (msg: JobStartMessage | JobStopMessage) => {
    if (!alive.check()) return;
    try {
      chrome.runtime.sendMessage(msg).catch((e: unknown) => alive.reportError(e));
    } catch (e) {
      alive.reportError(e);
    }
  };

  const page = createPageData({ user, driver: createDomDriver(user) });
  const home = profilePath(user);
  const deps = createZhihuDeps({
    api,
    page,
    folder: createFolder(),
    fetchImage,
    storage: chrome.storage.local,
    runtime: { start: (kind, intervalMs) => send({ type: 'job:start', kind, intervalMs }), stop: () => send({ type: 'job:stop' }) },
    alive,
    onProfile: () => location.pathname === home || location.pathname.startsWith(`${home}/`),
    goToProfile: () => {
      sessionStorage.setItem(OPEN_FLAG, '1');
      location.assign(`${home}/collections`);
    },
  });

  window.addEventListener('message', (e) => {
    if (e.source === window) page.receive(e.data);
  });
  window.postMessage({ source: ZHIHU_CONTENT, type: 'ready' } satisfies ReadyMessage, location.origin);

  chrome.runtime.onMessage.addListener((msg: JobTickMessage, _sender, sendResponse) => {
    if (msg.type !== 'job:tick' || msg.kind !== 'export') return;
    deps.runner.handleTick(msg.kind).then(sendResponse);
    return true;
  });

  window.addEventListener('pagehide', () => {
    if (!alive.isDead()) deps.release().catch(() => {});
  });

  // 从别的页面点"前往我的主页"过来的，自动打开面板
  const open = sessionStorage.getItem(OPEN_FLAG) !== null;
  sessionStorage.removeItem(OPEN_FLAG);
  mountPanel(deps, { open });
}

void start();
