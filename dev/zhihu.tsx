// 开发预览：真实的任务 / 调度 / 落盘 / 面板，只有知乎接口、页面和 chrome 接口是假的
import { createMemoryStorage } from '../src/shared/memory-storage';
import { createScheduler } from '../src/background/scheduler';
import { createAliveMonitor } from '../src/content/extension-alive';
import { createZhihuApi } from '../src/zhihu/api';
import { createZhihuDeps, type ZhihuDeps } from '../src/zhihu/deps';
import { exportRoot, type DirHandle } from '../src/zhihu/export-dir';
import { ZHIHU_PAGE, type CaptureKind } from '../src/zhihu/messages';
import { createPageData } from '../src/zhihu/page-data';
import { mountPanel } from '../src/zhihu/ui/mount';

const params = new URLSearchParams(location.search);
const collectionCount = Number(params.get('collections') ?? 14);
const failRate = Number(params.get('fail') ?? 0);
const later = (ms: number) => new Promise((r) => setTimeout(r, ms));

const content = (n: number) => ({
  type: n % 5 === 0 ? 'article' : 'answer',
  id: String(1000 + n),
  title: `示例文章 ${n}`,
  question: { id: String(n), title: `示例问题 ${n}：怎样挑一口好锅？` },
  author: { id: 'x', url_token: `user-${n % 4}`, name: `作者${n % 4}` },
  voteup_count: n * 3,
  created_time: 1735689600 + n * 86400,
  content: `<p>第 ${n} 篇的正文。</p>` + Array.from({ length: n % 4 }, (_, i) => `<figure><img data-original="https://pic1.zhimg.com/dev-${n}-${i}.jpg"/></figure>`).join(''),
});

const api = createZhihuApi(async (url) => {
  await later(200);
  const [, id, offset] = /collections\/(\d+)\/items\?offset=(\d+)/.exec(url)!;
  const total = 20 + Number(id);
  const count = Math.min(20, total - Number(offset));
  const data = Array.from({ length: count }, (_, i) => ({ content: content(Number(id) * 100 + Number(offset) + i) }));
  return { status: 200, text: JSON.stringify({ data, paging: { is_end: Number(offset) + 20 >= total, totals: total + 2 } }) };
});

let page = 0;
let shown: CaptureKind | null = null;
const emit = (kind: CaptureKind, data: unknown[], isEnd: boolean) => pageData.receive({ source: ZHIHU_PAGE, kind, user: 'me', data: { data, paging: { is_end: isEnd } } });
const pageData = createPageData({
  user: 'me',
  driver: {
    showTab(kind) {
      if (kind === shown) return;
      shown = kind;
      if (kind !== 'collections') return;
      const list = Array.from({ length: collectionCount }, (_, i) => ({ id: i + 1, title: i === 2 ? '名字特别特别长的收藏夹用来看看面板里会不会被挤坏' : `收藏夹 ${i + 1}`, item_count: 21 + i }));
      setTimeout(() => emit('collections', list, true), 600);
    },
    scroll() {
      const n = page++;
      setTimeout(() => emit('activities', Array.from({ length: 7 }, (_, i) => ({ id: `${n}-${i}`, verb: 'MEMBER_VOTEUP_ANSWER', created_time: 1798000000 - (n * 7 + i) * 3600, target: content(5000 + n * 7 + i) })), n >= 5), 400);
    },
    nextPage() {},
    hidden: () => document.hidden,
  },
});

let root: DirHandle | null = null;
let deps: ZhihuDeps;
const scheduler = createScheduler({
  sendTick: () => deps.runner.handleTick('export'),
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
});
deps = createZhihuDeps({
  api,
  page: pageData,
  folder: {
    current: async () => root?.name ?? null,
    async pick() {
      root = await exportRoot((await navigator.storage.getDirectory()) as unknown as DirHandle);
      return true;
    },
    open: async () => root,
  },
  async fetchImage() {
    await later(100);
    if (Math.random() < failRate) throw new Error('模拟失败');
    return new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#1772f6"/></svg>'], { type: 'image/svg+xml' });
  },
  storage: createMemoryStorage(),
  runtime: { start: (kind, ms) => scheduler.start(1, kind, ms), stop: () => scheduler.stop(1) },
  alive: createAliveMonitor({ isAlive: () => true, setInterval: (fn, ms) => setInterval(fn, ms), clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>) }),
  onProfile: () => !params.has('away'),
  goToProfile: () => location.assign('/dev/zhihu.html'),
});
mountPanel(deps, { open: false });
