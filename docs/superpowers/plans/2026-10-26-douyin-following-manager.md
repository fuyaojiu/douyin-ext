# 抖音关注管理插件 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 做一个 Chrome MV3 扩展：在 `www.douyin.com` 上拉取"我的关注"（约 9642 个），识别封禁、注销、不活跃账号，按规模筛选排序，并在面板里逐个取关。

**Architecture:** MAIN world 脚本 `page-api` 只做一件事——用 XHR 代发请求（借抖音页面自带的签名 SDK）；ISOLATED world 的 content script 负责解析、存储（`chrome.storage.local`）、同步 / 扫描 / 取关逻辑和 Preact 面板；background service worker 只做节拍器，每隔固定毫秒给页面发一次 tick，页面每个 tick 只做一步。

**Tech Stack:** TypeScript、Vite（三个 IIFE 入口）、Preact、Vitest、`@types/chrome`

**Spec:** `docs/superpowers/specs/2026-10-26-douyin-following-manager-design.md`（实现前通读；第 2 节是实测接口结论）

## Global Constraints

- Manifest V3；`content_scripts.matches` 和 `host_permissions` 都只有 `https://www.douyin.com/*`；`permissions` 只有 `storage`、`unlimitedStorage`
- 运行时依赖只有 `preact`；开发依赖 `typescript`、`vite`、`vitest`、`@types/chrome`，安装时用 npm 当前最新稳定版
- 不向 douyin.com 以外的任何地址发请求，不加统计 / 上报
- 节奏常量：同步 `1000` ms / 页；扫描 `2000` ms / 个；取关最小间隔 `1500` ms；退避 `30000`、`60000`、`120000` ms，第 4 次失败暂停；bridge 超时 `15000` ms；活跃度缓存 `604800` 秒（7 天）；扫描每 `10` 条落盘一次；看门狗 `90000` ms
- 封禁代码 `[18, 30135, 30147]`（含任一即封禁）；注销 `user_canceled === true`，优先于封禁
- 作品 ID → 发布时间：`Number(BigInt(id) >> 32n)`（Unix 秒）
- 时间单位：数据模型字段（`syncedAt`、`checkedAt`、`lastPostAt`、`unseenLatestAt`、`startedAt`、`finishedAt`）一律 Unix **秒**；所有注入的 `now()` 返回**毫秒**（`Date.now` 语义），模块内用 `Math.floor(now() / 1000)` 换算
- 代码标识符用英文；界面文案用中文，固定文案全部来自 `src/shared/copy.ts`（Task 2 定义）
- 关注列表接口不需要签名；`/aweme/v1/web/aweme/post/` 需要签名，**所有抖音请求都必须经由 MAIN world 的 XMLHttpRequest 发出**，不用 `fetch`、不从 background 发

## 与设计文档的差异（已同步改进设计文档）

1. 退避等待和"第 4 次失败暂停"放在 content 的 `job-runner`（页面定时器）里，background 只回 `continue` / `stop`。原因：service worker 空闲约 30 秒会被回收，30～120 秒的等待放在 SW 里不可靠；页面定时器被限流最多让等待多出 1 分钟，可以接受。另加 90 秒看门狗：运行中 90 秒没收到 tick 就重新请求 background 开始（应对 SW 被重启）。
2. `ActivityRecord` 只在查询成功时写入，去掉 `failCount`；失败次数记在 `ScanProgress.failures`。`SyncProgress` 增加 `pages`、`finishedAt`。
3. 扫描时区分两类错误：`risk`（空响应、非 JSON、`status_code ≠ 0`、HTTP 403/429）走退避；`network`（超时、HTTP 0/5xx）只把该账号放回队尾，直接继续。
4. 新增固定文案：退避等待中显示"请求受限，N 秒后自动重试"；最近发布 0 天显示"今天"。
5. 按"最近发布"排序时，没有已知时间的行（无作品 / 未知 / 不适用）无论升降序都排在最后。

## Review Focus

1. **同步或扫描进行到一半时刷新页面** → 新的 job 实例从存储里的 `nextOffset` / `queue` 接着跑，页号不覆盖已写的 `syncPage:*`（测试在 Task 8 `resumes from stored progress`、Task 9 `resumes stored queue`）
2. **扫描队列里的账号在扫描过程中被取关** → 轮到它时直接跳过，不发请求（Task 9 `skips uids unfollowed after prepare`）
3. **接口返回 `has_more: true` 但 `offset` 不前进** → 判定数据格式异常并暂停，不能无限循环（Task 8 `fatal when offset does not advance`）
4. **页面被放到后台 / service worker 被回收导致 tick 停了** → 90 秒看门狗重新发 `job:start`（Task 12 `watchdog restarts`）
5. **取关按钮连点、或上一次请求还没返回又点** → 只发一次请求，第二次提示"操作太快，请稍等"（Task 10 `second call while in flight`）

---

## File Structure

```
package.json / tsconfig.json / vite.config.ts / .gitignore
scripts/build.mjs                 三个 IIFE 构建 + 复制 manifest
public/manifest.json
src/shared/types.ts               数据模型、JobKind、StepOutcome、Job
src/shared/copy.ts                固定界面文案
src/shared/messages.ts            window 桥接消息、runtime 消息
src/shared/memory-storage.ts      内存版 StorageArea（测试和开发预览用）
src/page/handle-message.ts        page-api 的纯消息处理
src/page/index.ts                 MAIN world 入口：真实 XHR
src/content/parse.ts              原始用户 → FollowUser；ID→时间
src/content/activity.ts           活跃度结论、扫描队列
src/content/filter.ts             行构建、筛选、排序
src/content/store.ts              chrome.storage 读写
src/content/bridge.ts             postMessage → Promise
src/content/douyin-api.ts         四个抖音接口 + 错误分类
src/content/sync.ts / scan.ts / unfollow.ts / job-runner.ts
src/content/deps.ts               组装 AppDeps
src/content/index.tsx             ISOLATED world 入口
src/content/ui/format.ts / virtual.ts   纯函数
src/content/ui/mount.tsx / Root.tsx / Toolbar.tsx / FilterBar.tsx / UserTable.tsx / panel.css
src/background/scheduler.ts       节拍器（纯逻辑）
src/background/index.ts           SW 入口
dev/index.html / dev/main.tsx / dev/fake-douyin.ts    开发预览（假数据）
tests/**/*.test.ts / tests/fixtures/*.ts
```

---

### Task 1: 与用户一起确认接口细节（只能由主会话执行，需要用户在场）

设计阶段没有调用取关接口，也没有验证"最小参数集"和 `profile/self` 走 XHR 是否可用。本任务确认后，Task 7 的常量才有依据。

**Files:**
- Modify: `docs/superpowers/specs/2026-10-26-douyin-following-manager-design.md`（第 2.4 节）
- Modify: 本计划 Task 7 的 `UNFOLLOW_REQUEST`（如实测与预设不同）

- [ ] **Step 1: 初始化仓库并提交已有文档**

```bash
cd /Users/jiangpeng/myCode/douyin-ext && git init && git add docs && git commit -m "docs: add design spec and implementation plan"
```

- [ ] **Step 2: 在内置浏览器打开 `https://www.douyin.com/user/self`，确认已登录（未登录就请用户扫码），用 `javascript_tool` 挂抓包钩子**

```js
window.__cap = [];
const oOpen = XMLHttpRequest.prototype.open, oSend = XMLHttpRequest.prototype.send;
XMLHttpRequest.prototype.open = function (m, u) { this.__m = m; this.__u = u; return oOpen.apply(this, arguments); };
XMLHttpRequest.prototype.send = function (body) {
  this.addEventListener('load', () => { if (/follow/.test(this.__u)) window.__cap.push({ m: this.__m, u: this.__u, body: String(body ?? ''), t: this.responseText.slice(0, 2000) }); });
  return oSend.apply(this, arguments);
};
'ok'
```

- [ ] **Step 3: 在页面里用 XHR 验证 `profile/self` 和最小参数的关注列表**

用 Task 7 的 `COMMON_PARAMS` 拼 `GET /aweme/v1/web/user/profile/self/`，期望 `status_code === 0` 且 `user.uid`、`user.sec_uid` 都是字符串。再用 `COMMON_PARAMS + FOLLOWING_PARAMS + {user_id, sec_user_id, offset: '0'}` 拼关注列表，期望返回 20 条 `followings`。任一失败：改用页面原始请求的完整参数逐个删减，把真正必需的参数写进 Task 7 常量。

- [ ] **Step 4: 请用户在关注弹窗里挑一个愿意取关的账号，由用户自己点"已关注 → 取消关注"；读 `window.__cap` 记录取关请求的 method、path、query 参数名、body、Content-Type、响应 JSON**

Agent 自己不点取关按钮。

- [ ] **Step 5: 把实测结果写进设计文档 §2.4（替换"未实测"），若与 Task 7 预设的 `UNFOLLOW_REQUEST` 不同，改本计划 Task 7 的常量和对应测试断言；问用户是否要重新关注那个账号**

- [ ] **Step 6: 提交**

```bash
git add docs && git commit -m "docs: record verified unfollow endpoint"
```

---

### Task 2: 脚手架、数据模型、原始数据解析

**Files:**
- Create: `package.json`、`tsconfig.json`、`vite.config.ts`、`.gitignore`
- Create: `src/shared/types.ts`、`src/shared/copy.ts`、`src/content/parse.ts`
- Test: `tests/parse.test.ts`、`tests/fixtures/raw-users.ts`

**Interfaces:**
- Produces（`src/shared/types.ts`，后续所有任务按此使用）：

```ts
export type AccountState = 'normal' | 'banned' | 'canceled';
export interface FollowUser {
  uid: string; secUid: string; nickname: string; uniqueId: string; avatar: string;
  followerCount: number; awemeCount: number; totalFavorited: number; followingCount: number;
  secondaryText: string; isPrivate: boolean; isLive: boolean; state: AccountState;
  unseenLatestAt?: number; syncedAt: number;
}
export interface ActivityRecord { uid: string; lastPostAt: number | null; checkedAt: number }
export interface SyncProgress {
  status: 'idle' | 'running' | 'paused' | 'done';
  nextOffset: number; fetched: number; total: number | null; pages: number;
  startedAt: number; finishedAt?: number;
}
export interface ScanProgress {
  status: 'idle' | 'running' | 'paused' | 'done';
  queue: string[]; done: number; total: number; failures: Record<string, number>;
}
export type JobKind = 'sync' | 'scan';
export type StepOutcome = { kind: 'continue' } | { kind: 'done' } | { kind: 'retry' } | { kind: 'fatal'; message: string };
export interface Job {
  prepare(): Promise<void>; step(): Promise<StepOutcome>; pause(): Promise<void>;
  subscribe(fn: () => void): () => void;
}
```

- Produces（`src/shared/copy.ts`）：

```ts
export const COPY = {
  notLoggedIn: '请先登录抖音',
  riskPaused: '抖音要求验证，请在页面上完成验证后点继续',
  formatError: '数据格式异常，可能是抖音改版',
  tooFast: '操作太快，请稍等',
  waiting: (sec: number) => `请求受限，${sec} 秒后自动重试`,
  resumeSync: (fetched: number, total: number | null) => `上次同步到 ${fetched}/${total ?? '?'}，是否继续`,
  resumeScan: (done: number, total: number) => `上次扫描到 ${done}/${total}，是否继续`,
} as const;
```

- Produces（`src/content/parse.ts`）：`BANNED_CODES: readonly number[]`、`parseUser(raw: unknown, syncedAt: number): FollowUser | null`、`awemeIdToTime(id: string): number | null`、`latestCreateTime(list: unknown[]): number | null`
- Produces（`tests/fixtures/raw-users.ts`）：`rawUser(overrides?: Record<string, unknown>): Record<string, unknown>`——返回带齐 spec §2.1 表中字段的最小原始用户对象（默认 `uid: '1'`、`sec_uid: 'S1'`、`status`/`secret: 0`、`ban_user_functions: []`、`not_seen_item_id_list_v2: null`、`user_canceled: false`、`avatar_thumb: { url_list: ['https://a/1.jpg'] }`、`following_list_secondary_information_struct: { secondary_information_priority: 7, secondary_information_text: '签名', secondary_information_text_type: 0 }`）

- [ ] **Step 1: 建工程**

```bash
npm init -y && npm pkg set type=module scripts.test="vitest run" scripts.typecheck="tsc --noEmit" scripts.build="node scripts/build.mjs" scripts.dev="vite dev --port 5173"
npm install preact && npm install -D typescript vite vitest @types/chrome
```

`tsconfig.json`：`target`/`lib` 为 `ES2022` + `DOM` + `DOM.Iterable`，`module: ESNext`，`moduleResolution: Bundler`，`strict: true`，`noEmit: true`，`jsx: react-jsx`，`jsxImportSource: preact`，`types: ["chrome", "vite/client"]`，`include: ["src", "tests", "dev", "scripts"]`。
`vite.config.ts`：`esbuild: { jsx: 'automatic', jsxImportSource: 'preact' }`，`root` 留默认，`test: { environment: 'node', include: ['tests/**/*.test.ts'] }`。
`.gitignore`：`node_modules`、`dist`。

- [ ] **Step 2: 写 `src/shared/types.ts`、`src/shared/copy.ts`（内容同上 Interfaces）和 `tests/fixtures/raw-users.ts`**

- [ ] **Step 3: 写失败的测试 `tests/parse.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { parseUser, awemeIdToTime, latestCreateTime } from '../src/content/parse';
import { rawUser } from './fixtures/raw-users';

const T = 1793000000;
describe('parseUser', () => {
  it('maps fields of a normal user', () => {
    const u = parseUser(rawUser({ uid: '1', sec_uid: 'S1', nickname: '甲', unique_id: 'jia', follower_count: 24162, aweme_count: 3, total_favorited: 109009, following_count: 107 }), T);
    expect(u).toMatchObject({ uid: '1', secUid: 'S1', nickname: '甲', uniqueId: 'jia', avatar: 'https://a/1.jpg', followerCount: 24162, awemeCount: 3, totalFavorited: 109009, followingCount: 107, secondaryText: '签名', state: 'normal', isPrivate: false, isLive: false, syncedAt: T });
    expect(u!.unseenLatestAt).toBeUndefined();
  });
  it.each([[[18]], [[30135]], [[30147]], [[30147, 18, 30135]]])('banned when ban codes %j', (codes) => {
    expect(parseUser(rawUser({ ban_user_functions: codes }), T)!.state).toBe('banned');
  });
  it('other ban codes stay normal', () => {
    expect(parseUser(rawUser({ ban_user_functions: [2, 3, 5, 6, 8, 9, 20, 23] }), T)!.state).toBe('normal');
  });
  it('canceled wins over banned', () => {
    expect(parseUser(rawUser({ user_canceled: true, ban_user_functions: [18] }), T)!.state).toBe('canceled');
  });
  it('private and live flags', () => {
    expect(parseUser(rawUser({ secret: 1, live_status: 1 }), T)).toMatchObject({ isPrivate: true, isLive: true });
  });
  it('unseenLatestAt is the newest valid id time', () => {
    expect(parseUser(rawUser({ not_seen_item_id_list_v2: ['7645041786880012345', 'abc', '7687991459840000999'] }), T)!.unseenLatestAt).toBe(1790000000);
    expect(parseUser(rawUser({ not_seen_item_id_list_v2: [] }), T)!.unseenLatestAt).toBeUndefined();
  });
  it('defaults for missing optional fields', () => {
    const u = parseUser(rawUser({ following_list_secondary_information_struct: undefined, avatar_thumb: undefined, unique_id: '', short_id: '12345', follower_count: undefined }), T)!;
    expect(u).toMatchObject({ secondaryText: '', avatar: '', uniqueId: '12345', followerCount: 0 });
  });
  it.each([[null], ['x'], [rawUser({ uid: undefined })], [rawUser({ sec_uid: 5 })]])('returns null for %j', (raw) => {
    expect(parseUser(raw, T)).toBeNull();
  });
});
describe('awemeIdToTime', () => {
  it('reads the high 32 bits', () => expect(awemeIdToTime('7700931403026863025')).toBe(1793012815));
  it.each([['abc'], [''], ['-1']])('null for %j', (id) => expect(awemeIdToTime(id)).toBeNull());
});
describe('latestCreateTime', () => {
  it('max create_time including pinned', () => {
    expect(latestCreateTime([{ create_time: 1780000000, is_top: 1 }, { create_time: 1790000000, is_top: 0 }, { create_time: 1785000000 }, { create_time: 'x' }])).toBe(1790000000);
  });
  it('null for empty', () => expect(latestCreateTime([])).toBeNull());
});
```

- [ ] **Step 4: 运行 `npx vitest run tests/parse.test.ts`，期望 FAIL（找不到 `../src/content/parse`）**

- [ ] **Step 5: 实现 `src/content/parse.ts`**

`BANNED_CODES = [18, 30135, 30147] as const`。字段映射见 spec §2.1 表；`uniqueId` 取 `unique_id || short_id || ''`；数值字段非 number 时取 0；`awemeIdToTime` 只接受 `/^\d+$/`。

- [ ] **Step 6: 运行 `npx vitest run tests/parse.test.ts` 和 `npm run typecheck`，期望全部 PASS、无类型错误**

- [ ] **Step 7: 提交**

```bash
git add -A && git commit -m "feat: scaffold project and parse raw following users"
```

---

### Task 3: 活跃度结论与扫描队列

**Files:**
- Create: `src/content/activity.ts`
- Test: `tests/activity.test.ts`、`tests/fixtures/users.ts`

**Interfaces:**
- Consumes: `FollowUser`、`ActivityRecord`（Task 2）
- Produces:
  - `type Activity = { kind: 'na' } | { kind: 'known'; at: number; source: 'unseen' | 'scan' } | { kind: 'none' } | { kind: 'unknown' }`
  - `SCAN_CACHE_TTL_SEC = 604800`
  - `deriveActivity(user: FollowUser, record: ActivityRecord | undefined): Activity`
  - `buildScanQueue(users: FollowUser[], activity: Record<string, ActivityRecord>, unfollowed: Set<string>, nowSec: number): string[]`
  - `tests/fixtures/users.ts`：`makeUser(overrides?: Partial<FollowUser>): FollowUser`（默认 `uid: 'u1'`、`secUid: 'S-u1'`、`state: 'normal'`、`awemeCount: 5`、数值 0、布尔 false、`syncedAt: 1793000000`）

- [ ] **Step 1: 写失败的测试 `tests/activity.test.ts`**

```ts
const NOW = 1793000000, DAY = 86400;
describe('deriveActivity', () => {
  it('na for banned / canceled even with a record', () => {
    for (const state of ['banned', 'canceled'] as const)
      expect(deriveActivity(makeUser({ state }), { uid: 'u1', lastPostAt: NOW, checkedAt: NOW })).toEqual({ kind: 'na' });
  });
  it('known from unseen', () => {
    expect(deriveActivity(makeUser({ unseenLatestAt: 1790000000 }), undefined)).toEqual({ kind: 'known', at: 1790000000, source: 'unseen' });
  });
  it('known picks the newer source', () => {
    const u = makeUser({ unseenLatestAt: 1790000000 });
    expect(deriveActivity(u, { uid: 'u1', lastPostAt: 1791000000, checkedAt: NOW })).toEqual({ kind: 'known', at: 1791000000, source: 'scan' });
    expect(deriveActivity(u, { uid: 'u1', lastPostAt: 1780000000, checkedAt: NOW })).toEqual({ kind: 'known', at: 1790000000, source: 'unseen' });
  });
  it('none for zero works or empty scan, unless private', () => {
    expect(deriveActivity(makeUser({ awemeCount: 0 }), undefined)).toEqual({ kind: 'none' });
    expect(deriveActivity(makeUser(), { uid: 'u1', lastPostAt: null, checkedAt: NOW })).toEqual({ kind: 'none' });
    expect(deriveActivity(makeUser({ awemeCount: 0, isPrivate: true }), undefined)).toEqual({ kind: 'unknown' });
    expect(deriveActivity(makeUser({ isPrivate: true }), { uid: 'u1', lastPostAt: null, checkedAt: NOW })).toEqual({ kind: 'unknown' });
  });
  it('unknown when never scanned', () => expect(deriveActivity(makeUser(), undefined)).toEqual({ kind: 'unknown' }));
});
describe('buildScanQueue', () => {
  it('keeps only normal, has works, no unseen, stale or missing record, not unfollowed — in input order', () => {
    const users = [
      makeUser({ uid: 'a' }), makeUser({ uid: 'b', state: 'banned' }), makeUser({ uid: 'c', state: 'canceled' }),
      makeUser({ uid: 'd', awemeCount: 0 }), makeUser({ uid: 'e', unseenLatestAt: NOW }), makeUser({ uid: 'f' }),
      makeUser({ uid: 'g' }), makeUser({ uid: 'h' }),
    ];
    const activity = { f: { uid: 'f', lastPostAt: 1, checkedAt: NOW - 8 * DAY }, g: { uid: 'g', lastPostAt: 1, checkedAt: NOW - DAY } };
    expect(buildScanQueue(users, activity, new Set(['h']), NOW)).toEqual(['a', 'f']);
  });
});
```

- [ ] **Step 2: 运行 `npx vitest run tests/activity.test.ts`，期望 FAIL（模块不存在）**
- [ ] **Step 3: 实现 `src/content/activity.ts`**（判断顺序：na → known → none → unknown，见 spec §4.1 表；缓存过期条件 `checkedAt < nowSec - SCAN_CACHE_TTL_SEC`）
- [ ] **Step 4: 运行 `npx vitest run tests/activity.test.ts`，期望 PASS**
- [ ] **Step 5: 提交** `git add -A && git commit -m "feat: derive activity and build scan queue"`

---

### Task 4: 行构建、筛选、排序

**Files:**
- Create: `src/content/filter.ts`
- Test: `tests/filter.test.ts`

**Interfaces:**
- Consumes: `FollowUser`、`ActivityRecord`、`AccountState`（Task 2）；`Activity`、`deriveActivity`（Task 3）
- Produces:

```ts
export interface Range { min: number | null; max: number | null }
export type ActivityFilter = { mode: 'any' } | { mode: 'olderThan'; days: number } | { mode: 'unknown' };
export interface Filters { state: 'all' | AccountState; activity: ActivityFilter; followers: Range; aweme: Range; favorited: Range; privateOnly: boolean }
export type SortKey = 'nickname' | 'state' | 'followerCount' | 'awemeCount' | 'totalFavorited' | 'lastPost';
export interface Sort { key: SortKey; dir: 'asc' | 'desc' }
export interface Row { user: FollowUser; activity: Activity }
export const DEFAULT_FILTERS: Filters; // state 'all'、activity any、三个 Range 全 null、privateOnly false
export const DEFAULT_SORT: Sort;       // { key: 'followerCount', dir: 'desc' }
export function buildRows(users: FollowUser[], activity: Record<string, ActivityRecord>, unfollowed: Set<string>): Row[];
export function applyFilters(rows: Row[], f: Filters, nowSec: number): Row[];
export function sortRows(rows: Row[], s: Sort): Row[];   // 返回新数组，稳定排序
```

- [ ] **Step 1: 写失败的测试 `tests/filter.test.ts`**

```ts
const NOW = 1793000000, DAY = 86400;
const row = (u: Partial<FollowUser>, activity: Activity = { kind: 'unknown' }): Row => ({ user: makeUser(u), activity });
const f = (over: Partial<Filters>): Filters => ({ ...DEFAULT_FILTERS, ...over });

it('buildRows drops unfollowed and attaches activity', () => {
  const rows = buildRows([makeUser({ uid: 'a', awemeCount: 0 }), makeUser({ uid: 'b' })], {}, new Set(['b']));
  expect(rows.map(r => [r.user.uid, r.activity.kind])).toEqual([['a', 'none']]);
});
it('state filter', () => {
  const rows = [row({ uid: 'a' }), row({ uid: 'b', state: 'banned' })];
  expect(applyFilters(rows, f({ state: 'banned' }), NOW).map(r => r.user.uid)).toEqual(['b']);
});
it('olderThan matches old known and none only', () => {
  const rows = [
    row({ uid: 'old' }, { kind: 'known', at: NOW - 200 * DAY, source: 'scan' }),
    row({ uid: 'new' }, { kind: 'known', at: NOW - 10 * DAY, source: 'scan' }),
    row({ uid: 'none' }, { kind: 'none' }), row({ uid: 'unk' }), row({ uid: 'na' }, { kind: 'na' }),
  ];
  expect(applyFilters(rows, f({ activity: { mode: 'olderThan', days: 180 } }), NOW).map(r => r.user.uid)).toEqual(['old', 'none']);
  expect(applyFilters(rows, f({ activity: { mode: 'unknown' } }), NOW).map(r => r.user.uid)).toEqual(['unk']);
});
it('ranges are inclusive and null means unbounded', () => {
  const rows = [999, 1000, 5000, 5001].map((n, i) => row({ uid: String(i), followerCount: n }));
  expect(applyFilters(rows, f({ followers: { min: 1000, max: 5000 } }), NOW).map(r => r.user.followerCount)).toEqual([1000, 5000]);
  expect(applyFilters(rows, f({ followers: { min: null, max: 1000 } }), NOW).map(r => r.user.followerCount)).toEqual([999, 1000]);
});
it('privateOnly and combined filters intersect', () => {
  const rows = [row({ uid: 'a', isPrivate: true, awemeCount: 0 }), row({ uid: 'b', isPrivate: true, awemeCount: 9 }), row({ uid: 'c', awemeCount: 0 })];
  expect(applyFilters(rows, f({ privateOnly: true, aweme: { min: null, max: 0 } }), NOW).map(r => r.user.uid)).toEqual(['a']);
});
it('sorts numbers and nickname, stable on ties', () => {
  const rows = [row({ uid: 'a', followerCount: 5, nickname: '乙' }), row({ uid: 'b', followerCount: 9, nickname: '甲' }), row({ uid: 'c', followerCount: 5, nickname: '丙' })];
  expect(sortRows(rows, { key: 'followerCount', dir: 'desc' }).map(r => r.user.uid)).toEqual(['b', 'a', 'c']);
  expect(sortRows(rows, { key: 'nickname', dir: 'asc' }).map(r => r.user.nickname)).toEqual([...rows.map(r => r.user.nickname)].sort((x, y) => x.localeCompare(y, 'zh')));
});
it('lastPost sort keeps rows without known time last in both directions', () => {
  const rows = [row({ uid: 'u' }), row({ uid: 'k1' }, { kind: 'known', at: 10, source: 'scan' }), row({ uid: 'n' }, { kind: 'none' }), row({ uid: 'k2' }, { kind: 'known', at: 20, source: 'scan' })];
  expect(sortRows(rows, { key: 'lastPost', dir: 'desc' }).map(r => r.user.uid)).toEqual(['k2', 'k1', 'u', 'n']);
  expect(sortRows(rows, { key: 'lastPost', dir: 'asc' }).map(r => r.user.uid)).toEqual(['k1', 'k2', 'u', 'n']);
});
```

- [ ] **Step 2: 运行 `npx vitest run tests/filter.test.ts`，期望 FAIL**
- [ ] **Step 3: 实现 `src/content/filter.ts`**（`state` 排序顺序：normal < banned < canceled；昵称用 `localeCompare(_, 'zh')`）
- [ ] **Step 4: 运行 `npx vitest run tests/filter.test.ts`，期望 PASS**
- [ ] **Step 5: 提交** `git add -A && git commit -m "feat: build, filter and sort rows"`

---

### Task 5: 存储层

**Files:**
- Create: `src/shared/memory-storage.ts`、`src/content/store.ts`
- Test: `tests/store.test.ts`

**Interfaces:**
- Consumes: Task 2 类型；`Filters`（Task 4）
- Produces:

```ts
// memory-storage.ts
export interface StorageAreaLike {
  get(keys: string | string[] | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}
export interface StorageChangeSource {
  addListener(fn: (changes: Record<string, unknown>, areaName: string) => void): void;
  removeListener(fn: (changes: Record<string, unknown>, areaName: string) => void): void;
}
export function createMemoryStorage(): StorageAreaLike & { onChanged: StorageChangeSource }; // 值 structuredClone 存取；set/remove 以 areaName 'local' 通知变更的键

// store.ts —— 键名：users、syncPage:<n>、activity、syncProgress、scanProgress、filters、unfollowed(string[])
export interface Store {
  getUsers(): Promise<Record<string, FollowUser>>;
  putSyncPage(index: number, users: FollowUser[]): Promise<void>;
  clearSyncPages(): Promise<void>;
  commitSync(): Promise<number>;
  getActivity(): Promise<Record<string, ActivityRecord>>;
  putActivity(records: ActivityRecord[]): Promise<void>;
  getSyncProgress(): Promise<SyncProgress | null>; setSyncProgress(p: SyncProgress): Promise<void>;
  getScanProgress(): Promise<ScanProgress | null>; setScanProgress(p: ScanProgress): Promise<void>;
  getFilters(): Promise<Filters | null>; setFilters(f: Filters): Promise<void>;
  getUnfollowed(): Promise<Set<string>>; addUnfollowed(uid: string): Promise<void>;
  onChanged(fn: (keys: string[]) => void): () => void;
}
export function createStore(area: StorageAreaLike, changes?: StorageChangeSource): Store;
```

- [ ] **Step 1: 写失败的测试 `tests/store.test.ts`**（每个用例 `const mem = createMemoryStorage(); const store = createStore(mem, mem.onChanged);`）

```ts
it('commitSync replaces users with all pages and clears page keys', async () => {
  await mem.set({ users: { old: makeUser({ uid: 'old' }) } });
  await store.putSyncPage(0, [makeUser({ uid: 'a' })]);
  await store.putSyncPage(1, [makeUser({ uid: 'b' })]);
  expect(await store.commitSync()).toBe(2);
  expect(Object.keys(await store.getUsers()).sort()).toEqual(['a', 'b']);
  expect(Object.keys(await mem.get(null)).filter(k => k.startsWith('syncPage:'))).toEqual([]);
});
it('commitSync drops re-followed uids from unfollowed', async () => {
  await store.addUnfollowed('a'); await store.addUnfollowed('z');
  await store.putSyncPage(0, [makeUser({ uid: 'a' })]);
  await store.commitSync();
  expect([...await store.getUnfollowed()]).toEqual(['z']);
});
it('putActivity merges by uid', async () => {
  await store.putActivity([{ uid: 'a', lastPostAt: 1, checkedAt: 1 }, { uid: 'b', lastPostAt: 2, checkedAt: 1 }]);
  await store.putActivity([{ uid: 'a', lastPostAt: 9, checkedAt: 2 }]);
  expect(await store.getActivity()).toEqual({ a: { uid: 'a', lastPostAt: 9, checkedAt: 2 }, b: { uid: 'b', lastPostAt: 2, checkedAt: 1 } });
});
it('unfollowed set dedupes', async () => {
  await store.addUnfollowed('a'); await store.addUnfollowed('a');
  expect([...await store.getUnfollowed()]).toEqual(['a']);
});
it('progress and filters roundtrip, null when unset', async () => {
  expect(await store.getSyncProgress()).toBeNull();
  const p = { status: 'running', nextOffset: 40, fetched: 40, total: 9644, pages: 2, startedAt: 1 } as const;
  await store.setSyncProgress(p); expect(await store.getSyncProgress()).toEqual(p);
  await store.setFilters(DEFAULT_FILTERS); expect(await store.getFilters()).toEqual(DEFAULT_FILTERS);
});
it('clearSyncPages only removes page keys', async () => {
  await store.putSyncPage(0, []); await store.setFilters(DEFAULT_FILTERS);
  await store.clearSyncPages();
  expect(Object.keys(await mem.get(null))).toEqual(['filters']);
});
it('onChanged reports keys until unsubscribed', async () => {
  const seen: string[][] = []; const off = store.onChanged(k => seen.push(k));
  await store.addUnfollowed('a'); off(); await store.addUnfollowed('b');
  expect(seen).toEqual([['unfollowed']]);
});
```

- [ ] **Step 2: 运行 `npx vitest run tests/store.test.ts`，期望 FAIL**
- [ ] **Step 3: 实现 `src/shared/memory-storage.ts` 和 `src/content/store.ts`**（`commitSync` 用 `get(null)` 取全部 `syncPage:*` 键按页号合并；`onChanged` 只转发 `areaName === 'local'`）
- [ ] **Step 4: 运行 `npx vitest run tests/store.test.ts`，期望 PASS**
- [ ] **Step 5: 提交** `git add -A && git commit -m "feat: storage layer over chrome.storage"`

---

### Task 6: 页面桥接（content ↔ MAIN world）

**Files:**
- Create: `src/shared/messages.ts`、`src/page/handle-message.ts`、`src/content/bridge.ts`
- Test: `tests/bridge.test.ts`

**Interfaces:**
- Consumes: `JobKind`（Task 2）
- Produces:

```ts
// messages.ts
export interface XhrRequest { method: 'GET' | 'POST'; url: string; body?: string; headers?: Record<string, string> }
export interface XhrResponse { status: number; text: string }   // 网络错误时 status 0、text ''
export const BRIDGE_CONTENT = 'dyfm-content', BRIDGE_PAGE = 'dyfm-page';
export interface BridgeRequest { source: typeof BRIDGE_CONTENT; id: string; req: XhrRequest }
export interface BridgeResponse { source: typeof BRIDGE_PAGE; id: string; res?: XhrResponse; error?: string }
export interface JobStartMessage { type: 'job:start'; kind: JobKind; intervalMs: number }
export interface JobStopMessage { type: 'job:stop' }
export interface JobTickMessage { type: 'job:tick'; kind: JobKind }
export type TickReply = 'continue' | 'stop';

// page/handle-message.ts —— 非 BRIDGE_CONTENT 来源直接忽略；doXhr 抛错时回 { error: message }
export function handleMessage(data: unknown, doXhr: (req: XhrRequest) => Promise<XhrResponse>, reply: (msg: BridgeResponse) => void): void;

// content/bridge.ts —— 超时 reject new Error('timeout')；收到 error 字段 reject new Error(error)
export interface Bridge { xhr(req: XhrRequest): Promise<XhrResponse> }
export function createBridge(opts: { post(msg: BridgeRequest): void; listen(handler: (data: unknown) => void): () => void; timeoutMs?: number; newId?: () => string }): Bridge;
```

- [ ] **Step 1: 写失败的测试 `tests/bridge.test.ts`**（用一个内存通道把 bridge 的 `post` 接到 `handleMessage`，`reply` 再回送给 bridge 的 listener）

```ts
it('round trip', async () => { /* doXhr 返回 { status: 200, text: 'ok' } */
  await expect(bridge.xhr({ method: 'GET', url: '/x' })).resolves.toEqual({ status: 200, text: 'ok' });
  expect(doXhr).toHaveBeenCalledWith({ method: 'GET', url: '/x' });
});
it('concurrent requests resolve to their own responses even when replies arrive out of order', async () => {
  // doXhr: url '/slow' 延迟 50ms 返回 text 'slow'，'/fast' 立即返回 'fast'
  const [a, b] = await Promise.all([bridge.xhr({ method: 'GET', url: '/slow' }), bridge.xhr({ method: 'GET', url: '/fast' })]);
  expect([a.text, b.text]).toEqual(['slow', 'fast']);
});
it('bridge ignores foreign sources and unknown ids', async () => {
  // 手动通道：post 只记录消息，不自动回复；pushToBridge 直接调用 bridge 注册的 listener
  const p = manualBridge.xhr({ method: 'GET', url: '/' });
  const id = posted[0].id;
  pushToBridge({ source: 'other', id, res: { status: 500, text: 'bad' } });
  pushToBridge({ source: BRIDGE_PAGE, id: 'nope', res: { status: 500, text: 'bad' } });
  pushToBridge({ source: BRIDGE_PAGE, id, res: { status: 200, text: 'good' } });
  await expect(p).resolves.toEqual({ status: 200, text: 'good' });
});
it('handleMessage ignores non-content messages', () => {
  handleMessage({ source: 'x', id: '1', req: { method: 'GET', url: '/' } }, doXhr, reply);
  expect(doXhr).not.toHaveBeenCalled();
});
it('times out after 15000ms', async () => {
  vi.useFakeTimers(); const p = silentBridge.xhr({ method: 'GET', url: '/' }); // post 什么都不做
  vi.advanceTimersByTime(15000); await expect(p).rejects.toThrow('timeout');
});
it('propagates doXhr errors', async () => {
  // doXhr 抛 new Error('boom')
  await expect(bridge.xhr({ method: 'GET', url: '/' })).rejects.toThrow('boom');
});
```

- [ ] **Step 2: 运行 `npx vitest run tests/bridge.test.ts`，期望 FAIL**
- [ ] **Step 3: 实现三个文件**（`newId` 默认 `crypto.randomUUID()`；请求表 `Map<id, {resolve, reject, timer}>`）
- [ ] **Step 4: 运行 `npx vitest run tests/bridge.test.ts`，期望 PASS**
- [ ] **Step 5: 提交** `git add -A && git commit -m "feat: postMessage bridge between content and page"`

---

### Task 7: 抖音接口与错误分类

**Files:**
- Create: `src/content/douyin-api.ts`
- Test: `tests/douyin-api.test.ts`

**Interfaces:**
- Consumes: `Bridge`、`XhrRequest`、`XhrResponse`（Task 6）
- Produces:

```ts
export const COMMON_PARAMS = { device_platform: 'webapp', aid: '6383', channel: 'channel_pc_web', pc_client_type: '1', version_code: '170400', version_name: '17.4.0', cookie_enabled: 'true', platform: 'PC' };
export const FOLLOWING_PARAMS = { min_time: '0', max_time: '0', count: '20', source_type: '4', gps_access: '0', address_book_access: '0', is_top: '1' };
export const POST_PARAMS = { max_cursor: '0', locate_query: 'false', show_live_replay_strategy: '1', need_time_list: '1', time_list_query: '0', whale_cut_token: '', cut_version: '1', count: '1', publish_video_strategy_type: '2', from_user_page: '1', version_code: '290100', version_name: '29.1.0' };
// Task 1 实测（见设计文档 §2.4）：
export const UNFOLLOW_REQUEST = { path: '/aweme/v1/web/commit/follow/user/', contentType: 'application/x-www-form-urlencoded; charset=UTF-8', body: (uid: string) => ({ type: '0', user_id: uid }) };

export type ApiErrorKind = 'risk' | 'network' | 'not_logged_in';
export class ApiError extends Error { constructor(readonly kind: ApiErrorKind, message: string) }
export interface SelfInfo { uid: string; secUid: string }
export interface FollowingPage { rawUsers: unknown[]; hasMore: boolean; nextOffset: number; total: number | null }
export interface DouyinApi {
  getSelf(): Promise<SelfInfo>;                                          // GET /aweme/v1/web/user/profile/self/
  fetchFollowingPage(self: SelfInfo, offset: number): Promise<FollowingPage>; // GET /aweme/v1/web/user/following/list/
  fetchLatestPost(secUid: string): Promise<number[]>;                    // GET /aweme/v1/web/aweme/post/ → aweme_list[].create_time
  unfollow(uid: string, secUid: string): Promise<void>;
}
export function createDouyinApi(bridge: Bridge): DouyinApi;
```

错误分类（所有方法共用）：bridge reject → `network`；HTTP `0` 或 `>= 500` → `network`；`403` / `429` → `risk`；其他非 2xx → `network`；`text.trim() === ''` → `risk`；`JSON.parse` 失败 → `risk`；`status_code !== 0` → `risk`（`getSelf` 例外：`status_code !== 0` 或 `user.uid` / `user.sec_uid` 不是字符串 → `not_logged_in`）。

- [ ] **Step 1: 写失败的测试 `tests/douyin-api.test.ts`**（fake bridge：记录请求，按队列返回预设 `XhrResponse` 或 reject）

```ts
it('fetchFollowingPage builds the request and maps the page', async () => {
  bridge.respond({ status: 200, text: JSON.stringify({ status_code: 0, followings: [{ uid: '1' }, { uid: '2' }], has_more: true, offset: 60, total: 9644 }) });
  const page = await api.fetchFollowingPage({ uid: '93', secUid: 'MS4' }, 40);
  const url = new URL(bridge.requests[0].url, 'https://www.douyin.com');
  expect(bridge.requests[0].method).toBe('GET');
  expect(url.pathname).toBe('/aweme/v1/web/user/following/list/');
  expect(Object.fromEntries(url.searchParams)).toMatchObject({ user_id: '93', sec_user_id: 'MS4', offset: '40', count: '20', source_type: '4', min_time: '0', max_time: '0', device_platform: 'webapp', aid: '6383' });
  expect(page).toEqual({ rawUsers: [{ uid: '1' }, { uid: '2' }], hasMore: true, nextOffset: 60, total: 9644 });
});
it('fetchLatestPost returns create_time list', async () => {
  bridge.respond({ status: 200, text: JSON.stringify({ status_code: 0, aweme_list: [{ create_time: 1780000000, is_top: 1 }, { create_time: 1790000000 }] }) });
  expect(await api.fetchLatestPost('SEC')).toEqual([1780000000, 1790000000]);
  const url = new URL(bridge.requests[0].url, 'https://www.douyin.com');
  expect(url.pathname).toBe('/aweme/v1/web/aweme/post/');
  expect(Object.fromEntries(url.searchParams)).toMatchObject({ sec_user_id: 'SEC', count: '1', max_cursor: '0' });
  bridge.respond({ status: 200, text: '{"status_code":0}' });
  expect(await api.fetchLatestPost('SEC')).toEqual([]);
});
it('getSelf', async () => {
  bridge.respond({ status: 200, text: '{"status_code":0,"user":{"uid":"93","sec_uid":"MS4"}}' });
  expect(await api.getSelf()).toEqual({ uid: '93', secUid: 'MS4' });
  bridge.respond({ status: 200, text: '{"status_code":8}' });
  await expect(api.getSelf()).rejects.toMatchObject({ kind: 'not_logged_in' });
  bridge.respond({ status: 200, text: '{"status_code":0,"user":{}}' });
  await expect(api.getSelf()).rejects.toMatchObject({ kind: 'not_logged_in' });
});
it.each([
  [{ status: 0, text: '' }, 'network'], [{ status: 503, text: 'x' }, 'network'], [{ status: 429, text: '' }, 'risk'],
  [{ status: 200, text: '' }, 'risk'], [{ status: 200, text: '<html>' }, 'risk'], [{ status: 200, text: '{"status_code":2154}' }, 'risk'],
])('classifies %j as %s', async (res, kind) => {
  bridge.respond(res);
  await expect(api.fetchLatestPost('S')).rejects.toMatchObject({ kind });
});
it('bridge rejection is network', async () => {
  bridge.reject(new Error('timeout'));
  await expect(api.fetchLatestPost('S')).rejects.toMatchObject({ kind: 'network' });
});
it('unfollow posts the verified request', async () => {
  bridge.respond({ status: 200, text: '{"status_code":0}' });
  await api.unfollow('11', 'S11');
  const r = bridge.requests[0];
  expect(r.method).toBe('POST');
  expect(new URL(r.url, 'https://www.douyin.com').pathname).toBe(UNFOLLOW_REQUEST.path);
  expect(r.headers).toMatchObject({ 'Content-Type': UNFOLLOW_REQUEST.contentType });
  expect(Object.fromEntries(new URLSearchParams(r.body))).toEqual({ type: '0', user_id: '11' });
  bridge.respond({ status: 200, text: '{"status_code":9}' });
  await expect(api.unfollow('11', 'S11')).rejects.toMatchObject({ kind: 'risk' });
});
```

- [ ] **Step 2: 运行 `npx vitest run tests/douyin-api.test.ts`，期望 FAIL**
- [ ] **Step 3: 实现 `src/content/douyin-api.ts`**（URL 用相对路径 + `URLSearchParams`，参数合并顺序 `COMMON_PARAMS` → 接口常量 → 动态参数；unfollow 的 query 用 `COMMON_PARAMS`，body 用 `URLSearchParams(UNFOLLOW_REQUEST.body(...)).toString()`）
- [ ] **Step 4: 运行 `npx vitest run tests/douyin-api.test.ts`，期望 PASS**
- [ ] **Step 5: 提交** `git add -A && git commit -m "feat: douyin api client with error classification"`

---

### Task 8: 同步任务

**Files:**
- Create: `src/content/sync.ts`
- Test: `tests/sync.test.ts`

**Interfaces:**
- Consumes: `DouyinApi`、`ApiError`、`FollowingPage`（Task 7）；`Store`（Task 5）；`parseUser`（Task 2）；`Job`、`StepOutcome`、`SyncProgress`、`COPY`（Task 2）
- Produces: `interface SyncJob extends Job { snapshot(): SyncProgress | null }`；`createSyncJob(deps: { api: DouyinApi; store: Store; now: () => number }): SyncJob`

行为：
- `prepare()`：存储里的进度是 `running`/`paused` 就沿用；否则 `clearSyncPages()` 并写入 `{ status: 'running', nextOffset: 0, fetched: 0, total: null, pages: 0, startedAt: nowSec }`。沿用时把 status 置为 `running`。
- `step()`：首次调用时 `getSelf()` 并缓存在实例里；拉 `nextOffset` 页 → `parseUser` 每个 → 写 `syncPage:<pages>` → 更新进度；最后一页（`!hasMore` 或 `rawUsers` 为空）→ `commitSync()`，`status: 'done'`、`finishedAt: nowSec`，返回 `done`。
- 解析失败数 `> rawUsers.length / 2` → `fatal(COPY.formatError)`，不写任何东西；`hasMore` 为 true、本页非空但 `nextOffset <= 当前 offset` → `fatal(COPY.formatError)`。
- `ApiError` 的 `not_logged_in` → `fatal(COPY.notLoggedIn)`；`risk` / `network` → `retry`，进度不变。
- `pause()`：status 置 `paused`。每次进度变化都通知 `subscribe` 的监听者。

- [ ] **Step 1: 写失败的测试 `tests/sync.test.ts`**（每个用例新建 `mem = createMemoryStorage()`、`store = createStore(mem)`；fake api：`getSelf` 默认返回 `{ uid: '93', secUid: 'MS4' }`，设了 `api.selfError` 就抛它，调用次数记在 `api.selfCalls`；`fetchFollowingPage` 按 offset 查 `pages` 表返回 `FollowingPage` 或抛其中的 `ApiError`，请求过的 offset 记在 `api.requestedOffsets`；`now = () => 1793000000000`）

```ts
it('fresh prepare resets progress and pages', async () => {
  await store.putSyncPage(7, [makeUser()]);
  await job.prepare();
  expect(await store.getSyncProgress()).toEqual({ status: 'running', nextOffset: 0, fetched: 0, total: null, pages: 0, startedAt: 1793000000 });
  expect(Object.keys(await mem.get(null)).some(k => k.startsWith('syncPage:'))).toBe(false);
});
it('step writes the page and advances', async () => {
  pages[0] = { rawUsers: [rawUser({ uid: 'a', sec_uid: 'Sa' }), rawUser({ uid: 'b', sec_uid: 'Sb' })], hasMore: true, nextOffset: 20, total: 9644 };
  await job.prepare();
  expect(await job.step()).toEqual({ kind: 'continue' });
  expect(await store.getSyncProgress()).toMatchObject({ nextOffset: 20, fetched: 2, total: 9644, pages: 1 });
  expect((await mem.get('syncPage:0'))['syncPage:0']).toHaveLength(2);
});
it('last page commits and finishes', async () => {
  pages[0] = { rawUsers: [rawUser({ uid: 'a', sec_uid: 'Sa' })], hasMore: false, nextOffset: 1, total: 1 };
  await job.prepare();
  expect(await job.step()).toEqual({ kind: 'done' });
  expect(Object.keys(await store.getUsers())).toEqual(['a']);
  expect(await store.getSyncProgress()).toMatchObject({ status: 'done', finishedAt: 1793000000 });
});
it('resumes from stored progress', async () => {
  await store.setSyncProgress({ status: 'paused', nextOffset: 40, fetched: 40, total: 100, pages: 2, startedAt: 1 });
  pages[40] = { rawUsers: [rawUser({ uid: 'c', sec_uid: 'Sc' })], hasMore: true, nextOffset: 60, total: 100 };
  const fresh = createSyncJob({ api, store, now });
  await fresh.prepare(); await fresh.step();
  expect(api.requestedOffsets).toEqual([40]);
  expect(await mem.get('syncPage:2')).toHaveProperty('syncPage:2');
});
it('api risk/network errors retry without moving', async () => {
  pages[0] = new ApiError('risk', 'x');
  await job.prepare();
  expect(await job.step()).toEqual({ kind: 'retry' });
  expect(await store.getSyncProgress()).toMatchObject({ nextOffset: 0, pages: 0 });
});
it('not logged in is fatal', async () => {
  api.selfError = new ApiError('not_logged_in', 'x');
  await job.prepare();
  expect(await job.step()).toEqual({ kind: 'fatal', message: '请先登录抖音' });
});
it('fatal when more than half of a page fails to parse', async () => {
  pages[0] = { rawUsers: [rawUser({ uid: 'a', sec_uid: 'Sa' }), {}, {}], hasMore: true, nextOffset: 20, total: 3 };
  await job.prepare();
  expect(await job.step()).toEqual({ kind: 'fatal', message: '数据格式异常，可能是抖音改版' });
  expect(await mem.get('syncPage:0')).toEqual({});
});
it('fatal when offset does not advance', async () => {
  pages[0] = { rawUsers: [rawUser({ uid: 'a', sec_uid: 'Sa' })], hasMore: true, nextOffset: 0, total: 9 };
  await job.prepare();
  expect(await job.step()).toEqual({ kind: 'fatal', message: '数据格式异常，可能是抖音改版' });
});
it('empty page with has_more ends the sync', async () => {
  pages[0] = { rawUsers: [], hasMore: true, nextOffset: 20, total: 0 };
  await job.prepare();
  expect(await job.step()).toEqual({ kind: 'done' });
});
it('getSelf is called once per instance', async () => {
  pages[0] = { rawUsers: [rawUser({ uid: 'a', sec_uid: 'Sa' })], hasMore: true, nextOffset: 20, total: 40 };
  pages[20] = { rawUsers: [rawUser({ uid: 'b', sec_uid: 'Sb' })], hasMore: false, nextOffset: 40, total: 40 };
  await job.prepare(); await job.step(); await job.step();
  expect(api.selfCalls).toBe(1);
});
it('pause marks paused', async () => {
  await job.prepare(); await job.pause();
  expect(await store.getSyncProgress()).toMatchObject({ status: 'paused' });
});
```

- [ ] **Step 2: 运行 `npx vitest run tests/sync.test.ts`，期望 FAIL**
- [ ] **Step 3: 实现 `src/content/sync.ts`**
- [ ] **Step 4: 运行 `npx vitest run tests/sync.test.ts`，期望 PASS**
- [ ] **Step 5: 提交** `git add -A && git commit -m "feat: resumable following-list sync job"`

---

### Task 9: 活跃度扫描任务

**Files:**
- Create: `src/content/scan.ts`
- Test: `tests/scan.test.ts`

**Interfaces:**
- Consumes: `DouyinApi`、`ApiError`（Task 7）；`Store`（Task 5）；`buildScanQueue`（Task 3）；`latestCreateTime`（Task 2）；`Job`、`ScanProgress`、`ActivityRecord`（Task 2）
- Produces: `interface ScanJob extends Job { snapshot(): ScanProgress | null; current(): string | null }`；`createScanJob(deps: { api: DouyinApi; store: Store; now: () => number; flushEvery?: number /* 10 */ }): ScanJob`

行为：
- `prepare()`：存储里 `running`/`paused` 就沿用（status 改 `running`）；否则用 `buildScanQueue(Object.values(users), activity, unfollowed, nowSec)` 生成 `{ status: 'running', queue, done: 0, total: queue.length, failures: {} }` 并落盘。
- `step()`：队列空 → 落盘、`status: 'done'`、返回 `done`。取队首 uid；若在 `getUnfollowed()` 里或已不在 `users` 里 → `done + 1`，返回 `continue`（不发请求）。否则 `current = uid`，`fetchLatestPost(secUid)` → 记录 `{ uid, lastPostAt: latestCreateTime(...), checkedAt: nowSec }` 进内存待写列表，`done + 1`，删 `failures[uid]`；待写满 `flushEvery` 条就 `putActivity` + `setScanProgress`。这一步之后队列空了则落盘并返回 `done`，否则 `continue`。
- 失败：`failures[uid] += 1`；`< 2` 则放回队尾，否则丢弃并 `done + 1`；`risk` 返回 `retry`，其他返回 `continue`。
- `pause()`：落盘待写记录和进度（status `paused`）。`current()` 在请求期间为该 uid，请求结束后为 `null`。

- [ ] **Step 1: 写失败的测试 `tests/scan.test.ts`**（默认用 `store.putSyncPage(0, [makeUser({ uid: 'a', secUid: 'Sa' }), makeUser({ uid: 'b', secUid: 'Sb' }), makeUser({ uid: 'c', secUid: 'Sc' })]); await store.commitSync()` 准备 users，个别用例按注释替换；fake api `fetchLatestPost` 按 secUid 查表返回数组或抛 `ApiError`，默认返回 `[1790000000]`，调用记录在 `api.calls`；`now = () => 1793000000000`）

```ts
it('prepare builds the queue from stored data', async () => {
  await job.prepare();
  expect(await store.getScanProgress()).toEqual({ status: 'running', queue: ['a', 'b', 'c'], done: 0, total: 3, failures: {} });
});
it('resumes stored queue', async () => {
  await store.setScanProgress({ status: 'paused', queue: ['c'], done: 2, total: 3, failures: {} });
  const fresh = createScanJob({ api, store, now }); await fresh.prepare();
  expect(fresh.snapshot()).toMatchObject({ status: 'running', queue: ['c'], done: 2 });
});
it('success records the newest create_time and flushes every 10', async () => {
  // 准备 11 个用户 u0..u10，每个返回 [1780000000, 1790000000]
  await job.prepare();
  for (let i = 0; i < 9; i++) await job.step();
  expect(await store.getActivity()).toEqual({});
  await job.step();
  const act = await store.getActivity();
  expect(Object.keys(act)).toHaveLength(10);
  expect(act.u0).toEqual({ uid: 'u0', lastPostAt: 1790000000, checkedAt: 1793000000 });
});
it('empty result records null', async () => { /* a 返回 []，队列只有 a */
  await job.prepare(); expect(await job.step()).toEqual({ kind: 'done' });
  expect((await store.getActivity()).a.lastPostAt).toBeNull();
  expect(await store.getScanProgress()).toMatchObject({ status: 'done', done: 1 });
});
it('network failure requeues once, then drops', async () => { /* 队列 a、b；a 总是抛 network */
  await job.prepare();
  expect(await job.step()).toEqual({ kind: 'continue' });
  expect(job.snapshot()).toMatchObject({ queue: ['b', 'a'], failures: { a: 1 }, done: 0 });
  await job.step();                     // b 成功
  await job.step();                     // a 第二次失败 → 丢弃
  expect(job.snapshot()).toMatchObject({ queue: [], done: 2 });
});
it('risk failure requeues and asks to retry', async () => { /* a 抛 risk */
  await job.prepare();
  expect(await job.step()).toEqual({ kind: 'retry' });
  expect(job.snapshot()!.queue.at(-1)).toBe('a');
});
it('skips uids unfollowed after prepare', async () => {
  await job.prepare(); await store.addUnfollowed('a');
  expect(await job.step()).toEqual({ kind: 'continue' });
  expect(api.calls).toEqual([]);
  expect(job.snapshot()).toMatchObject({ done: 1 });
});
it('current() is set only during the request', async () => { /* fetchLatestPost 内部断言 job.current() === 'a' */
  await job.prepare(); await job.step();
  expect(seenCurrent).toBe('a'); expect(job.current()).toBeNull();
});
it('pause flushes pending records', async () => {
  await job.prepare(); await job.step(); await job.pause();
  expect(Object.keys(await store.getActivity())).toEqual(['a']);
  expect(await store.getScanProgress()).toMatchObject({ status: 'paused', queue: ['b', 'c'] });
});
```

- [ ] **Step 2: 运行 `npx vitest run tests/scan.test.ts`，期望 FAIL**
- [ ] **Step 3: 实现 `src/content/scan.ts`**
- [ ] **Step 4: 运行 `npx vitest run tests/scan.test.ts`，期望 PASS**
- [ ] **Step 5: 提交** `git add -A && git commit -m "feat: resumable activity scan job"`

---

### Task 10: 取关

**Files:**
- Create: `src/content/unfollow.ts`
- Test: `tests/unfollow.test.ts`

**Interfaces:**
- Consumes: `DouyinApi`、`ApiError`（Task 7）；`Store`（Task 5）；`FollowUser`（Task 2）
- Produces: `UNFOLLOW_MIN_INTERVAL_MS = 1500`；`type UnfollowResult = { ok: true } | { ok: false; reason: 'too_fast' } | { ok: false; reason: 'error'; message: string }`；`interface Unfollower { unfollow(user: FollowUser): Promise<UnfollowResult> }`；`createUnfollower(deps: { api: DouyinApi; store: Store; now: () => number; minIntervalMs?: number }): Unfollower`

规则：距上一次**发出**请求不足 `minIntervalMs` → `too_fast`，不发请求；发请求前就记录时间（所以请求进行中再点也是 `too_fast`）。成功 → `addUnfollowed(uid)`。

- [ ] **Step 1: 写失败的测试 `tests/unfollow.test.ts`**（`let t = 1_000_000; now = () => t`）

```ts
it('success marks unfollowed', async () => {
  expect(await u.unfollow(makeUser({ uid: 'a', secUid: 'Sa' }))).toEqual({ ok: true });
  expect(api.unfollow).toHaveBeenCalledWith('a', 'Sa');
  expect(await store.getUnfollowed()).toEqual(new Set(['a']));
});
it('enforces 1500ms between requests', async () => {
  await u.unfollow(makeUser({ uid: 'a' })); t += 1499;
  expect(await u.unfollow(makeUser({ uid: 'b' }))).toEqual({ ok: false, reason: 'too_fast' });
  t += 1;
  expect(await u.unfollow(makeUser({ uid: 'b' }))).toEqual({ ok: true });
  expect(api.unfollow).toHaveBeenCalledTimes(2);
});
it('second call while in flight is too_fast', async () => {
  // api.unfollow 返回一个手动 resolve 的 Promise
  const first = u.unfollow(makeUser({ uid: 'a' }));
  expect(await u.unfollow(makeUser({ uid: 'a' }))).toEqual({ ok: false, reason: 'too_fast' });
  release(); await first;
  expect(api.unfollow).toHaveBeenCalledTimes(1);
});
it('api error is reported and not marked', async () => {
  api.unfollow.mockRejectedValueOnce(new ApiError('risk', '取关失败'));
  expect(await u.unfollow(makeUser({ uid: 'a' }))).toEqual({ ok: false, reason: 'error', message: '取关失败' });
  expect(await store.getUnfollowed()).toEqual(new Set());
});
```

- [ ] **Step 2: 运行 `npx vitest run tests/unfollow.test.ts`，期望 FAIL**
- [ ] **Step 3: 实现 `src/content/unfollow.ts`**
- [ ] **Step 4: 运行 `npx vitest run tests/unfollow.test.ts`，期望 PASS**
- [ ] **Step 5: 提交** `git add -A && git commit -m "feat: rate-limited unfollow"`

---

### Task 11: background 节拍器

**Files:**
- Create: `src/background/scheduler.ts`
- Test: `tests/scheduler.test.ts`

**Interfaces:**
- Consumes: `JobKind`（Task 2）、`TickReply`（Task 6）
- Produces: `interface Scheduler { start(tabId: number, kind: JobKind, intervalMs: number): void; stop(tabId?: number): void; current(): { tabId: number; kind: JobKind } | null }`；`createScheduler(deps: { sendTick(tabId: number, kind: JobKind): Promise<TickReply>; setTimer(fn: () => void, ms: number): unknown; clearTimer(handle: unknown): void }): Scheduler`

规则：`start` 立即发第一次 tick，并替换掉任何正在进行的任务；回 `continue` → `intervalMs` 后发下一次；回 `stop` 或 `sendTick` reject → 清空；`stop(tabId)` 只在 tabId 与当前任务一致（或不传）时停止并清掉等待中的定时器；用代号（generation）丢弃旧任务迟到的回复。

- [ ] **Step 1: 写失败的测试 `tests/scheduler.test.ts`**（`vi.useFakeTimers()`，`setTimer = setTimeout`，`clearTimer = clearTimeout`；`sendTick` 是 `vi.fn` 按脚本返回）

```ts
it('ticks immediately, then after the interval', async () => {
  sendTick.mockResolvedValue('continue');
  s.start(1, 'scan', 2000); await vi.advanceTimersByTimeAsync(0);
  expect(sendTick).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1999); expect(sendTick).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1); expect(sendTick).toHaveBeenCalledTimes(2);
  expect(sendTick).toHaveBeenLastCalledWith(1, 'scan');
});
it('stop reply ends the job', async () => {
  sendTick.mockResolvedValue('stop');
  s.start(1, 'sync', 1000); await vi.advanceTimersByTimeAsync(5000);
  expect(sendTick).toHaveBeenCalledTimes(1); expect(s.current()).toBeNull();
});
it('rejected tick ends the job', async () => {
  sendTick.mockRejectedValue(new Error('no tab'));
  s.start(1, 'sync', 1000); await vi.advanceTimersByTimeAsync(5000);
  expect(sendTick).toHaveBeenCalledTimes(1); expect(s.current()).toBeNull();
});
it('stop(tabId) clears the pending timer; other tab ids are ignored', async () => {
  sendTick.mockResolvedValue('continue');
  s.start(1, 'scan', 2000); await vi.advanceTimersByTimeAsync(0);
  s.stop(2); expect(s.current()).toEqual({ tabId: 1, kind: 'scan' });
  s.stop(1); await vi.advanceTimersByTimeAsync(10000);
  expect(sendTick).toHaveBeenCalledTimes(1);
});
it('a late reply from a replaced job is ignored', async () => {
  let resolveOld!: (r: 'continue') => void;
  sendTick.mockImplementationOnce(() => new Promise(r => { resolveOld = r; })).mockResolvedValue('stop');
  s.start(1, 'sync', 1000); s.start(1, 'scan', 2000);
  resolveOld('continue'); await vi.advanceTimersByTimeAsync(10000);
  expect(sendTick).toHaveBeenCalledTimes(2);
});
```

- [ ] **Step 2: 运行 `npx vitest run tests/scheduler.test.ts`，期望 FAIL**
- [ ] **Step 3: 实现 `src/background/scheduler.ts`**
- [ ] **Step 4: 运行 `npx vitest run tests/scheduler.test.ts`，期望 PASS**
- [ ] **Step 5: 提交** `git add -A && git commit -m "feat: background tick scheduler"`

---

### Task 12: content 侧任务调度（退避、暂停、看门狗）

**Files:**
- Create: `src/content/job-runner.ts`
- Test: `tests/job-runner.test.ts`

**Interfaces:**
- Consumes: `Job`、`JobKind`、`StepOutcome`、`COPY`（Task 2）；`TickReply`（Task 6）
- Produces:

```ts
export const JOB_INTERVALS: Record<JobKind, number> = { sync: 1000, scan: 2000 };
export const BACKOFF_MS = [30000, 60000, 120000] as const;
export const WATCHDOG_MS = 90000;
export type RunnerState =
  | { status: 'idle' }
  | { status: 'running'; kind: JobKind }
  | { status: 'waiting'; kind: JobKind; retryAt: number }      // retryAt：毫秒
  | { status: 'paused'; kind: JobKind; message?: string };
export interface RunnerRuntime { start(kind: JobKind, intervalMs: number): void; stop(): void }
export interface JobRunner {
  run(kind: JobKind): void; pause(): Promise<void>; handleTick(kind: JobKind): Promise<TickReply>;
  state(): RunnerState; subscribe(fn: () => void): () => void;
}
export function createJobRunner(deps: { jobs: Record<JobKind, Job>; runtime: RunnerRuntime; timers: { set(fn: () => void, ms: number): unknown; clear(h: unknown): void }; now: () => number; intervals?: Record<JobKind, number> }): JobRunner;
```

规则：
- `run(kind)`：连续失败计数清零，状态 `running`，`runtime.start(kind, intervals[kind])`，启动看门狗。
- `handleTick(kind)`：状态不是 `running` 或 kind 不一致 → `'stop'`，不调用 `step`。每次 tick 重置看门狗。`continue` → 计数清零，回 `'continue'`；`done` → `idle`，回 `'stop'`；`retry` → 计数 +1，若 ≤ 3 → `waiting`（`retryAt = now() + BACKOFF_MS[n-1]`），定时器到点后回到 `running` 并 `runtime.start`，回 `'stop'`；第 4 次 → `job.pause()`，`paused` + `COPY.riskPaused`，回 `'stop'`；`fatal` → `job.pause()`，`paused` + 该 message，回 `'stop'`。
- `pause()`：`runtime.stop()`、清掉退避和看门狗定时器、`job.pause()`、状态 `paused`（无 message）。
- 看门狗：`running` 状态下 `WATCHDOG_MS` 内没收到 tick → `runtime.start(kind, interval)` 并重新计时。进入 `waiting` / `paused` / `idle` 时清掉看门狗，回到 `running` 时重新开始计时。
- 任何状态变化都通知订阅者。

- [ ] **Step 1: 写失败的测试 `tests/job-runner.test.ts`**（`vi.useFakeTimers()`；`now: () => Date.now()`，`timers: { set: setTimeout, clear: clearTimeout }`；fake job 的 `step` 按 `script(job, outcomes)` 依次返回；fake runtime 的 `start`/`stop` 是 `vi.fn`）

```ts
it('run starts the background job', () => {
  r.run('scan');
  expect(runtime.start).toHaveBeenCalledWith('scan', 2000);
  expect(r.state()).toEqual({ status: 'running', kind: 'scan' });
});
it('ignores ticks when not running that kind', async () => {
  expect(await r.handleTick('scan')).toBe('stop');
  r.run('sync'); expect(await r.handleTick('scan')).toBe('stop');
  expect(jobs.scan.step).not.toHaveBeenCalled();
});
it('continue and done', async () => {
  r.run('scan'); script(jobs.scan, [{ kind: 'continue' }, { kind: 'done' }]);
  expect(await r.handleTick('scan')).toBe('continue');
  expect(await r.handleTick('scan')).toBe('stop');
  expect(r.state()).toEqual({ status: 'idle' });
});
it('backs off 30s, 60s, 120s, then pauses with the risk message', async () => {
  r.run('scan'); script(jobs.scan, [{ kind: 'retry' }, { kind: 'retry' }, { kind: 'retry' }, { kind: 'retry' }]);
  for (const wait of [30000, 60000, 120000]) {
    expect(await r.handleTick('scan')).toBe('stop');
    expect(r.state()).toMatchObject({ status: 'waiting', kind: 'scan' });
    runtime.start.mockClear();
    await vi.advanceTimersByTimeAsync(wait - 1); expect(runtime.start).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1); expect(runtime.start).toHaveBeenCalledWith('scan', 2000);
  }
  expect(await r.handleTick('scan')).toBe('stop');
  expect(jobs.scan.pause).toHaveBeenCalled();
  expect(r.state()).toEqual({ status: 'paused', kind: 'scan', message: '抖音要求验证，请在页面上完成验证后点继续' });
});
it('a success resets the backoff level', async () => {
  r.run('scan'); script(jobs.scan, [{ kind: 'retry' }, { kind: 'continue' }, { kind: 'retry' }]);
  await r.handleTick('scan'); await vi.advanceTimersByTimeAsync(30000);
  await r.handleTick('scan'); await r.handleTick('scan');
  expect(r.state()).toMatchObject({ status: 'waiting', retryAt: Date.now() + 30000 });
});
it('fatal pauses with its message', async () => {
  r.run('sync'); script(jobs.sync, [{ kind: 'fatal', message: '请先登录抖音' }]);
  await r.handleTick('sync');
  expect(r.state()).toEqual({ status: 'paused', kind: 'sync', message: '请先登录抖音' });
});
it('pause stops runtime, clears backoff, pauses the job', async () => {
  r.run('scan'); script(jobs.scan, [{ kind: 'retry' }]); await r.handleTick('scan');
  await r.pause(); runtime.start.mockClear(); await vi.advanceTimersByTimeAsync(200000);
  expect(runtime.stop).toHaveBeenCalled(); expect(jobs.scan.pause).toHaveBeenCalled();
  expect(runtime.start).not.toHaveBeenCalled();
  expect(r.state()).toEqual({ status: 'paused', kind: 'scan' });
});
it('watchdog restarts when ticks stop arriving', async () => {
  r.run('scan'); runtime.start.mockClear();
  await vi.advanceTimersByTimeAsync(89999); expect(runtime.start).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1); expect(runtime.start).toHaveBeenCalledWith('scan', 2000);
});
it('notifies subscribers on state change', () => {
  const fn = vi.fn(); r.subscribe(fn); r.run('sync'); expect(fn).toHaveBeenCalled();
});
```

- [ ] **Step 2: 运行 `npx vitest run tests/job-runner.test.ts`，期望 FAIL**
- [ ] **Step 3: 实现 `src/content/job-runner.ts`**
- [ ] **Step 4: 运行 `npx vitest run tests/job-runner.test.ts`，期望 PASS**
- [ ] **Step 5: 提交** `git add -A && git commit -m "feat: content job runner with backoff and watchdog"`

---

### Task 13: 三个入口、组装依赖、构建出可加载的扩展

**Files:**
- Create: `src/page/index.ts`、`src/background/index.ts`、`src/content/deps.ts`、`src/content/index.tsx`
- Create: `scripts/build.mjs`、`public/manifest.json`

**Interfaces:**
- Consumes: Task 5～12 的全部工厂函数
- Produces（`src/content/deps.ts`）：

```ts
export interface AppDeps { store: Store; api: DouyinApi; syncJob: SyncJob; scanJob: ScanJob; runner: JobRunner; unfollower: Unfollower; now: () => number }
export function createAppDeps(env: { bridge: Bridge; storage: StorageAreaLike; changes?: StorageChangeSource; runtime: RunnerRuntime; now?: () => number; intervals?: Record<JobKind, number> }): AppDeps;
// now 缺省 Date.now；intervals 缺省 JOB_INTERVALS，透传给 createJobRunner（开发预览用来加速）
```

- [ ] **Step 1: 写 `public/manifest.json`**

```json
{
  "manifest_version": 3,
  "name": "抖音关注管理",
  "version": "0.1.0",
  "description": "筛选抖音关注中的封禁、注销、不活跃账号，并逐个取消关注",
  "permissions": ["storage", "unlimitedStorage"],
  "host_permissions": ["https://www.douyin.com/*"],
  "background": { "service_worker": "background.js" },
  "content_scripts": [
    { "matches": ["https://www.douyin.com/*"], "js": ["page-api.js"], "world": "MAIN", "run_at": "document_idle" },
    { "matches": ["https://www.douyin.com/*"], "js": ["content.js"], "run_at": "document_idle" }
  ]
}
```

- [ ] **Step 2: 写 `scripts/build.mjs`**：依次对 `src/page/index.ts → page-api.js`、`src/content/index.tsx → content.js`、`src/background/index.ts → background.js` 调用 Vite 的 `build()`，`configFile: false`，`esbuild` 的 jsx 设置同 `vite.config.ts`，`build.lib = { entry, formats: ['iife'], name: 'dyfm_<name>', fileName: () => '<name>.js' }`，`outDir: 'dist'`，只有第一次 `emptyOutDir: true`，`define: { 'process.env.NODE_ENV': '"production"' }`；最后 `fs.cpSync('public/manifest.json', 'dist/manifest.json')`。

- [ ] **Step 3: 写 `src/page/index.ts`**：`window.addEventListener('message', e => { if (e.source === window) handleMessage(e.data, doXhr, msg => window.postMessage(msg, location.origin)) })`。`doXhr` 用 `XMLHttpRequest`（`withCredentials = true`，按 `headers` 设请求头，`onload` → `{ status, text: responseText }`，`onerror`/`ontimeout` → `{ status: 0, text: '' }`）——必须用 XHR，签名 SDK 挂在它上面。

- [ ] **Step 4: 写 `src/background/index.ts`**：`createScheduler({ sendTick: (tabId, kind) => chrome.tabs.sendMessage(tabId, { type: 'job:tick', kind }), setTimer: setTimeout, clearTimer: clearTimeout })`；`runtime.onMessage` 处理 `job:start`（用 `sender.tab.id`）和 `job:stop`（`stop(sender.tab?.id)`）；`tabs.onRemoved` → `stop(tabId)`。

- [ ] **Step 5: 写 `src/content/deps.ts` 和 `src/content/index.tsx`**：`index.tsx` 创建 bridge（`post` = `window.postMessage(msg, location.origin)`，`listen` 只接收 `e.source === window` 的消息）、`runtime`（`start` / `stop` 发 `job:start` / `job:stop`）、`createAppDeps({ bridge, storage: chrome.storage.local, changes: chrome.storage.onChanged, runtime })`；`chrome.runtime.onMessage` 收到 `job:tick` → `deps.runner.handleTick(msg.kind).then(sendResponse)`，返回 `true`。面板挂载在 Task 15 加。

- [ ] **Step 6: 构建并检查产物**

Run: `npm run typecheck && npm test && npm run build && ls dist && grep -c "^import " dist/content.js dist/page-api.js dist/background.js`
Expected: typecheck、测试全部通过；`dist` 含 `manifest.json background.js content.js page-api.js`；三个文件的 `^import ` 计数都是 `0`（IIFE，无 ES module 导入）

- [ ] **Step 7: 提交** `git add -A && git commit -m "feat: wire entries and build loadable extension"`

---

### Task 14: 界面用的格式化与虚拟滚动纯函数

**Files:**
- Create: `src/content/ui/format.ts`、`src/content/ui/virtual.ts`
- Test: `tests/format.test.ts`、`tests/virtual.test.ts`

**Interfaces:**
- Consumes: `Activity`（Task 3）、`FollowUser`（Task 2）
- Produces:
  - `SCAN_STEP_ESTIMATE_MS = 2400`
  - `formatCount(n: number): string`
  - `formatActivity(activity: Activity, user: FollowUser, nowSec: number, scanningUid: string | null): string`
  - `formatSince(sec: number, nowSec: number): string`
  - `formatEta(remaining: number, stepMs?: number): string`
  - `visibleRange(o: { scrollTop: number; viewportHeight: number; rowHeight: number; total: number; overscan: number }): { start: number; end: number }`（`first = floor(scrollTop/rowHeight)`，`count = ceil(viewportHeight/rowHeight)`，`start = max(0, first - overscan)`，`end = min(total, first + count + overscan)`，end 不含）

- [ ] **Step 1: 写失败的测试**

```ts
const NOW = 1793000000, DAY = 86400;
it.each([[0, '0'], [9642, '9642'], [10000, '1万'], [24162, '2.4万'], [109009, '10.9万'], [1845532, '184.6万'], [100000000, '1亿'], [123456789, '1.2亿']])('formatCount(%d) = %s', (n, s) => expect(formatCount(n)).toBe(s));
it('formatActivity', () => {
  const u = makeUser({ uid: 'a' }), p = makeUser({ uid: 'a', isPrivate: true });
  expect(formatActivity({ kind: 'na' }, u, NOW, null)).toBe('—');
  expect(formatActivity({ kind: 'known', at: NOW - 5 * DAY, source: 'unseen' }, u, NOW, null)).toBe('30天内');
  expect(formatActivity({ kind: 'known', at: NOW - 213 * DAY - 5, source: 'scan' }, u, NOW, null)).toBe('213天前');
  expect(formatActivity({ kind: 'known', at: NOW - 100, source: 'scan' }, u, NOW, null)).toBe('今天');
  expect(formatActivity({ kind: 'none' }, u, NOW, null)).toBe('无作品');
  expect(formatActivity({ kind: 'unknown' }, u, NOW, null)).toBe('—');
  expect(formatActivity({ kind: 'unknown' }, p, NOW, null)).toBe('私密');
  expect(formatActivity({ kind: 'unknown' }, u, NOW, 'a')).toBe('扫描中…');
});
it.each([[30, '刚刚'], [125, '2分钟前'], [7200, '2小时前'], [3 * DAY, '3天前']])('formatSince(-%d) = %s', (ago, s) => expect(formatSince(NOW - ago, NOW)).toBe(s));
it.each([[2470, '1h38m'], [25, '1m'], [10, '<1m']])('formatEta(%d) = %s', (n, s) => expect(formatEta(n)).toBe(s));
it('visibleRange', () => {
  expect(visibleRange({ scrollTop: 0, viewportHeight: 600, rowHeight: 56, total: 9642, overscan: 5 })).toEqual({ start: 0, end: 16 });
  expect(visibleRange({ scrollTop: 5600, viewportHeight: 600, rowHeight: 56, total: 9642, overscan: 5 })).toEqual({ start: 95, end: 116 });
  expect(visibleRange({ scrollTop: 0, viewportHeight: 600, rowHeight: 56, total: 10, overscan: 5 })).toEqual({ start: 0, end: 10 });
});
```

- [ ] **Step 2: 运行 `npx vitest run tests/format.test.ts tests/virtual.test.ts`，期望 FAIL**
- [ ] **Step 3: 实现两个文件**（`formatCount`：`< 10000` 原样；`< 1e8` 除以 1e4 保留一位小数去掉 `.0` 加"万"；否则除以 1e8 加"亿"。`formatEta`：总毫秒 `< 60000` 为 `<1m`，否则 `Xh Ym` 去空格、无小时只写 `Ym`）
- [ ] **Step 4: 运行同上命令，期望 PASS**
- [ ] **Step 5: 提交** `git add -A && git commit -m "feat: ui formatting and virtual list helpers"`

---

### Task 15: 面板外壳、工具栏、开发预览

**Files:**
- Create: `src/content/ui/mount.tsx`、`src/content/ui/Root.tsx`、`src/content/ui/Toolbar.tsx`、`src/content/ui/panel.css`
- Create: `dev/index.html`、`dev/main.tsx`、`dev/fake-douyin.ts`、`.claude/launch.json`
- Modify: `src/content/index.tsx`（末尾调用 `mountPanel(deps)`）

**Interfaces:**
- Consumes: `AppDeps`（Task 13）、`COPY`（Task 2）、`formatSince`、`formatEta`（Task 14）、`createScheduler`（Task 11，开发预览用）、`createMemoryStorage`（Task 5）
- Produces: `mountPanel(deps: AppDeps): void`；`Root` 组件把 `deps` 通过 Preact context 提供给子组件（`useDeps(): AppDeps`）；`Root` 里给 Task 16 留一个 `<Panel />` 位置，本任务先渲染一个空的占位 `div`

界面要求：
- `mountPanel`：在 `document.body` 加 `<div id="dyfm-root">`，`attachShadow({ mode: 'open' })`，把 `panel.css`（`import css from './panel.css?inline'`）放进 `<style>`，渲染 `Root`。
- 右下角悬浮按钮（文字"关注管理"）；点击打开全屏面板（`position: fixed; inset: 0; z-index: 2147483647`），Esc 或右上角 × 关闭。
- 打开时调用 `deps.api.getSelf()`；`not_logged_in` → 工具栏显示 `COPY.notLoggedIn`，两个按钮禁用。
- 工具栏：
  - [同步列表]：runner 处于 `running` / `waiting` 时禁用；点击 → `await syncJob.prepare(); runner.run('sync')`。同步中显示 `同步中 {fetched}/{total ?? '?'}`；完成后显示 `已同步 {用户数} · {formatSince(finishedAt)}`。
  - [开始扫描活跃度]：同步进行中（runner 为 sync 的 `running`/`waiting`）禁用；点击 → `await scanJob.prepare(); runner.run('scan')`。扫描中显示 `{done}/{total} · 预计剩余 {formatEta(total - done)}` 和 [暂停]（→ `runner.pause()`）；暂停后显示 [继续]（→ `runner.run(kind)`）。
  - runner `waiting` → 显示 `COPY.waiting(剩余秒数)`；`paused` 且有 message → 显示该 message 和 [继续]。
  - 打开面板时 runner 为 `idle`，而存储里 `syncProgress` / `scanProgress` 为 `running` / `paused` → 显示 `COPY.resumeSync(...)` / `COPY.resumeScan(...)` 和 [继续]（先 `prepare()` 再 `run()`）。
- 订阅 `runner.subscribe`、`syncJob.subscribe`、`scanJob.subscribe` 触发重渲染。

开发预览：
- `dev/fake-douyin.ts`：`createFakeBridge(opts: { users: number; latencyMs: number }): Bridge`——根据 URL 路径返回 JSON 文本：`profile/self` 返回固定 self；`following/list` 按 `offset` 每页 20 条、`has_more`、`offset`、`total`，用户由 `rawUser` 同形状生成（共 9642 个，其中 113 个带 `[18, 30135, 30147]`、2 个 `user_canceled: true`、131 个 `secret: 1`，一半带 1～3 个近期 `not_seen_item_id_list_v2`）；`aweme/post` 返回 1～2 条随机近 400 天的 `create_time`；`commit/follow/user` 返回 `{"status_code":0}`。
- `dev/main.tsx`：`createAppDeps({ bridge: createFakeBridge({ users: 9642, latencyMs: 150 }), storage: mem, changes: mem.onChanged, runtime, intervals: { sync: 50, scan: 50 } })`，其中 `runtime` 包一层真实 `createScheduler`（`tabId` 固定 1，`sendTick = (_, kind) => deps.runner.handleTick(kind)`，`setTimer`/`clearTimer` 用 `setTimeout`/`clearTimeout`）；然后 `mountPanel(deps)`。
- `.claude/launch.json`：`{ "version": "0.0.1", "configurations": [{ "name": "dev", "runtimeExecutable": "npm", "runtimeArgs": ["run", "dev"], "port": 5173 }] }`；`dev/index.html` 引入 `/dev/main.tsx`，`npm run dev` 的 Vite root 为项目根，访问 `http://localhost:5173/dev/`。

- [ ] **Step 1: 实现上述文件**
- [ ] **Step 2: 运行 `npm run typecheck && npm test && npm run build`，期望全部通过**
- [ ] **Step 3: 用 `preview_start`（name `dev`）打开 `http://localhost:5173/dev/`，逐项确认**：悬浮按钮可见；点开是全屏面板；点[同步列表]进度从 `0/?` 涨到 `已同步 9642`；点[开始扫描活跃度]出现进度和预计剩余、[暂停]后变[继续]、再点继续能接着涨；刷新页面后打开面板出现"上次扫描到 x/y，是否继续"；Esc 能关闭面板。每项截图或 `read_page` 留证。
- [ ] **Step 4: 提交** `git add -A && git commit -m "feat: panel shell, toolbar and dev preview"`

---

### Task 16: 筛选栏、虚拟表格、取关按钮

**Files:**
- Create: `src/content/ui/Panel.tsx`、`src/content/ui/FilterBar.tsx`、`src/content/ui/UserTable.tsx`
- Modify: `src/content/ui/Root.tsx`（占位换成 `<Panel />`）、`src/content/ui/panel.css`

**Interfaces:**
- Consumes: `buildRows`、`applyFilters`、`sortRows`、`DEFAULT_FILTERS`、`DEFAULT_SORT`、`Filters`、`Sort`（Task 4）；`formatCount`、`formatActivity`、`visibleRange`（Task 14）；`useDeps`（Task 15）；`COPY`（Task 2）
- Produces: 无（叶子组件）

界面要求：
- `Panel`：打开时读取 `users`、`activity`、`unfollowed`、`filters`（缺省 `DEFAULT_FILTERS`）；`store.onChanged` 涉及 `users` / `activity` / `unfollowed` 时重新读取。`rows = sortRows(applyFilters(buildRows(...), filters, nowSec), sort)`，用 `useMemo`。筛选变化 300 ms 防抖后 `store.setFilters`。显示 `共 {rows.length} 个结果` 和 [重置筛选]（→ `DEFAULT_FILTERS`）。
- `FilterBar`：状态下拉（全部 / 正常 / 封禁 / 注销）；最近发布下拉（不限 / 超过 N 天未发布 / 未知），选第二项时出现天数输入框（默认 180）；粉丝、作品、获赞各两个数字输入框，空串或非数字视为 `null`；"只看私密账号"复选框。
- `UserTable`：行高 56px，容器滚动，`visibleRange` 的 `overscan` 为 8，只渲染可见行（上下用占位高度撑开）。列：头像（32px，`loading="lazy"`）、昵称（`<a href="https://www.douyin.com/user/{secUid}" target="_blank" rel="noopener noreferrer">`）、状态（正常 / 封禁 / 注销，三种颜色标签）、粉丝、作品、获赞（`formatCount`）、最近发布（`formatActivity(activity, user, nowSec, scanJob.current())`）、操作。
- 表头点击排序：同一列切换升降序；换列时默认降序（昵称列默认升序）；当前排序列显示 ↑ / ↓。
- 取关按钮：文字"取关"；点击后变"取关中…"并禁用；结果 `ok` → 该行加淡出类（`opacity` 过渡 300ms），之后随 `unfollowed` 变化从列表消失；`too_fast` → 面板顶部提示 `COPY.tooFast` 2 秒；`error` → 该行显示 `message`，按钮恢复。

- [ ] **Step 1: 实现上述文件**
- [ ] **Step 2: 运行 `npm run typecheck && npm test && npm run build`，期望全部通过**
- [ ] **Step 3: 在开发预览里逐项确认**：同步完成后状态选"封禁"显示 `共 113 个结果`、"注销"为 `共 2 个结果`；从顶滚到底流畅、DOM 中行数始终不超过约 30（`read_page` 或 `javascript_tool` 数 `tr`）；按粉丝列排序升降切换正确；粉丝最小值填 `10000` 后结果全部 ≥ 1万；扫描一段时间后"超过 180 天未发布"有结果且"最近发布"列显示 `N天前`；对一行点"取关"后该行消失、结果数减 1；1.5 秒内连点两行，第二次出现"操作太快，请稍等"；关掉面板再打开，筛选条件保留。
- [ ] **Step 4: 提交** `git add -A && git commit -m "feat: filter bar, virtual table and unfollow button"`

---

### Task 17: 真实环境端到端验收（主会话执行，需要用户在场）

**Files:**
- Modify: `docs/superpowers/specs/2026-10-26-douyin-following-manager-design.md`（第 8 节：记录首次遇到的风控响应样式，如有）

- [ ] **Step 1: `npm run build`，请用户在 Chrome 打开 `chrome://extensions` → 开启开发者模式 → "加载已解压的扩展程序"选 `/Users/jiangpeng/myCode/douyin-ext/dist`，然后打开 `https://www.douyin.com/user/self`**
- [ ] **Step 2: 完整同步一次，核对已同步数量约 9642；同步途中刷新一次页面，确认出现"上次同步到 x/y"并能续拉**
- [ ] **Step 3: 状态筛选"封禁"约 113 个、"注销"约 2 个**
- [ ] **Step 4: 活跃度扫描跑约 50 个后暂停，刷新页面后继续；挑 3 个账号打开主页，核对最新作品日期与"最近发布"列一致**
- [ ] **Step 5: 把抖音标签页切到后台 10 分钟，回来确认扫描进度仍按约每 2.4 秒一个前进（10 分钟约 250 个）**
- [ ] **Step 6: 用户指定一个账号，在面板里点"取关"，确认该行消失；用户在抖音里确认已取关**
- [ ] **Step 6b: 两个标签页：在第一个标签页扫描进行中，从面板昵称链接打开第二个抖音标签页并打开面板，确认显示"任务正在另一个标签页运行"、开始按钮禁用；关掉第一个标签页约 30 秒后，第二个标签页可以继续**
- [ ] **Step 6c: 面板打开时观察抖音页面：视频是否继续播放、在筛选框里输入数字是否触发抖音快捷键（审查时列为需真实页面确认）**
- [ ] **Step 7: 若过程中遇到风控 / 验证码，记录响应样式到设计文档第 8 节；提交** `git add -A && git commit -m "docs: record e2e verification results"`
