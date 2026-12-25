import { ZHIHU_PAGE, type CaptureKind, type CapturedMessage } from './messages';
import { parseCollections, parseUpvotes } from './parse';
import type { CollectionInfo, UpvoteEntry } from './types';

// 要短于看门狗的 90 秒；网络慢时动态接口可能十几秒才返回
const WAIT_MS = 20000;
const POLL_MS = 250;
// 页面有时错过一次滚动，隔一会儿再滚一下
const NUDGE_MS = 2000;

// 对知乎个人主页的操作，全部是普通的点击和滚动
export interface PageDriver {
  showTab(kind: CaptureKind): void;
  scroll(): void;
  // 收藏夹超过一页时点"下一页"
  nextPage(): void;
  hidden(): boolean;
}

export interface PageData {
  receive(message: unknown): void;
  collections(): CollectionInfo[];
  // 读完整的收藏夹列表；一直读不到时返回 false
  loadCollections(): Promise<boolean>;
  upvote(index: number): UpvoteEntry | undefined;
  // more：有新数据；end：已到最早；stalled：没有反应；hidden：标签页在后台，页面不会加载
  loadUpvotes(): Promise<'more' | 'end' | 'stalled' | 'hidden'>;
}

export function createPageData(deps: { user: string; driver: PageDriver }): PageData {
  const { user, driver } = deps;
  const collections = new Map<string, CollectionInfo>();
  const upvotes = new Map<string, UpvoteEntry>();
  const order: UpvoteEntry[] = [];
  const pages: Record<CaptureKind, number> = { collections: 0, activities: 0 };
  const ended: Record<CaptureKind, boolean> = { collections: false, activities: false };

  async function waitForPage(kind: CaptureKind, nudge: () => void): Promise<boolean> {
    const before = pages[kind];
    for (let waited = 0; waited < WAIT_MS; waited += POLL_MS) {
      if (waited % NUDGE_MS === 0) nudge();
      await new Promise((r) => setTimeout(r, POLL_MS));
      if (pages[kind] > before) return true;
    }
    return false;
  }

  return {
    receive(message) {
      const msg = message as CapturedMessage | null;
      if (typeof msg !== 'object' || msg === null || msg.source !== ZHIHU_PAGE || msg.user !== user) return;
      // 被限流时响应里只有 error，不算一页
      if (!Array.isArray((msg.data as { data?: unknown } | null)?.data)) return;
      if (msg.kind === 'collections') {
        const page = parseCollections(msg.data);
        for (const c of page.collections) collections.set(c.id, c);
        ended.collections ||= page.isEnd;
      } else {
        const page = parseUpvotes(msg.data);
        for (const e of page.entries) {
          if (upvotes.has(e.id)) continue;
          upvotes.set(e.id, e);
          order.push(e);
        }
        ended.activities ||= page.isEnd;
      }
      pages[msg.kind]++;
    },
    collections: () => [...collections.values()],
    async loadCollections() {
      if (pages.collections === 0 && !(await waitForPage('collections', () => driver.showTab('collections')))) return false;
      while (!ended.collections) {
        let clicked = false;
        const loaded = await waitForPage('collections', () => {
          if (!clicked) driver.nextPage();
          clicked = true;
        });
        if (!loaded) return false;
      }
      return true;
    },
    upvote: (index) => order[index],
    async loadUpvotes() {
      if (ended.activities) return 'end';
      const loaded = await waitForPage('activities', () => {
        driver.showTab('activities');
        driver.scroll();
      });
      if (loaded) return 'more';
      return driver.hidden() ? 'hidden' : 'stalled';
    },
  };
}
