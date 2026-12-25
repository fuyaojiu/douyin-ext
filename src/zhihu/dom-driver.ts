import type { PageDriver } from './page-data';

export const profilePath = (user: string) => `/people/${user}`;

// 在知乎个人主页上切标签、滚动、翻页，触发页面自己去请求数据
export function createDomDriver(user: string): PageDriver {
  return {
    showTab(kind) {
      const path = kind === 'collections' ? `${profilePath(user)}/collections` : profilePath(user);
      if (location.pathname === path) return;
      document.querySelector<HTMLAnchorElement>(`a.Tabs-link[href="${path}"]`)?.click();
    },
    scroll() {
      // 已经在底部时再滚到底不会触发滚动事件，所以先往回一点
      const bottom = document.documentElement.scrollHeight;
      window.scrollTo(0, bottom - window.innerHeight - 1500);
      setTimeout(() => window.scrollTo(0, document.documentElement.scrollHeight), 150);
    },
    nextPage() {
      [...document.querySelectorAll<HTMLButtonElement>('.Pagination button')].find((b) => b.textContent?.trim() === '下一页')?.click();
    },
    hidden: () => document.hidden,
  };
}
