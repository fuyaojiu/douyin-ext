# 抖音关注管理插件 设计文档

日期：2026-10-26
状态：待审阅

## 1. 目标

用户关注了约 1 万个抖音账号（页面显示 9650，接口实际返回 9642），想梳理"我的关注"：

- 找出**被封禁 / 已注销**的账号
- 找出**长期不更新**的账号（按最近一次发布作品的时间）
- 按**账号规模**（粉丝数、作品数、获赞数）筛选、排序

筛出后在插件面板里**逐个**点"取消关注"。

### 成功标准

1. 能完整拉取关注列表（约 9642 条），刷新页面后可从断点续拉
2. 能识别封禁、注销账号（以 2026-10-26 实测为准：封禁 113 个、注销 2 个）
3. 活跃度扫描可后台运行约 2.5 小时，可暂停、可续跑、结果缓存
4. 能按状态、最近发布天数、粉丝/作品/获赞范围组合筛选，按列排序
5. 面板内单击取关成功后，该行从列表移除

### 不做（本版本）

- 导出（CSV/Excel/JSON）
- 互关判断
- 关键词搜索、自定义标签分组
- 历史快照对比
- 任何数据上传到服务器

### 使用前提

- 仅用户本人使用，桌面版 Chrome，已登录 `www.douyin.com`
- 数据只存在本机浏览器

## 2. 接口实测结论（2026-10-26，用户本人账号，只读）

### 2.1 关注列表

- `GET /aweme/v1/web/user/following/list/`
- 关键参数：`user_id`、`sec_user_id`、`offset`、`count=20`、`min_time=0`、`max_time=0`、`source_type=4`，外加抖音网页通用的设备参数
- **不需要 a_bogus 签名**，在页面里带 Cookie 直接请求即可
- 每页最多 20 条（传 `count=100` 仍返回 20）；用响应里的 `offset` 作为下一页的 `offset`，`has_more` 为 false 时结束
- 9642 条共 483 页，间隔 1 秒约 8 分钟；每页响应约 250KB
- 响应顶层 `total` 为 9644，与页面显示 9650 有差异，差出的账号接口不返回，插件不处理

每个用户对象中用到的字段：

| 字段 | 含义 |
|---|---|
| `uid` / `sec_uid` | 用户 ID / 主页 URL 用的加密 ID |
| `nickname` / `unique_id` | 昵称 / 抖音号 |
| `avatar_thumb.url_list[0]` | 头像 |
| `follower_count` / `aweme_count` / `total_favorited` / `following_count` | 粉丝 / **视频**数 / 获赞 / 关注数。`aweme_count` 只算视频、不含图文（`aweme_type: 68`）：2026-10-28 对比 19 个账号，列表值普遍小于主页作品数，只发图文的账号列表值为 0 |
| `follow_status` / `follower_status` | 关注关系。粉丝列表实测互关账号为 `follow_status: 2` + `follower_status: 1`，单向关注为 `1` + `0`；插件按"`follower_status === 1` 或 `follow_status === 2`"判定互关 |
| `secret` | 1 = 私密账号（实测 131 个） |
| `live_status` | 1 = 正在直播 |
| `user_canceled` | true = 已注销 |
| `ban_user_functions` | 被限制的功能代码数组 |
| `not_seen_item_id_list_v2` | 用户未看的近期作品 ID 列表 |
| `following_list_secondary_information_struct` | 列表第二行文字及其类型 |

`following_list_secondary_information_struct.secondary_information_priority` 实测取值：

| 值 | 文字示例 | 数量 |
|---|---|---|
| 1 | 正在直播 / 正在连线 | 462 |
| 6 | N个作品未看 / 10+个作品未看 | 4331 |
| 7 | 签名 | 4834 |
| 8 | 名字: 备注名 | 13 |
| 9 | 该用户已注销 | 2 |

### 2.2 封禁 / 注销识别

- **注销**：`user_canceled === true`（第二行文字为"该用户已注销"）
- **封禁**：`ban_user_functions` 含 `18`、`30135`、`30147` 任一。实测 113 个账号三者同时出现，且全部为默认头像、作品数 0、昵称被重置为数字；正常账号中这三个代码一次都没出现。抽查两个账号主页均显示"该用户被禁言"
- `ban_user_functions` 中的其他代码（2、3、5、6、8、9、20、23 等）在正常账号中也普遍存在，**不作为封禁依据**

### 2.3 活跃度

**免费信号**：抖音作品 ID 的高 32 位是发布时间（Unix 秒），即 `Number(BigInt(id) >> 32n)`。`not_seen_item_id_list_v2` 非空的 4662 个账号，最新未看作品全部在 30 天内，可直接判定"30 天内有更新"，不必单独查询。

**逐个查询**：其余账号用

- `GET /aweme/v1/web/aweme/post/?sec_user_id=...&max_cursor=0&count=1&...`
- 该接口需要 a_bogus 签名。**必须在页面主环境（MAIN world）用 XMLHttpRequest 发出**，抖音页面自身的安全 SDK 会自动追加签名；实测 `fetch` 和 XHR 均可拿到数据
- `count=1` 时返回"最多 3 条置顶作品 + 1 条最新非置顶作品"（`is_top=1` 为置顶），取所有返回作品 `create_time` 的最大值即为最近发布时间
- 单次约 370KB、0.35 秒

需要逐个查询的数量：约 4980 个没有未看作品，去掉封禁、注销、作品数为 0 后约 4300 个。间隔 2 秒约 2.5 小时、总流量约 1.5GB。

### 2.3.1 接口限流（2026-10-28 观察）

几天内多轮全量拉取后，关注列表接口对该账号返回 HTTP 200 + 空响应体，连抖音官方的关注弹窗也显示"你还没有关注"；粉丝列表、主页、作品列表接口不受影响。插件对空响应按风控处理（退避后暂停），用户应隔几个小时再同步。

### 2.4 取消关注（2026-10-26 实测：用户本人在关注弹窗里取关一个账号时抓包）

- `POST /aweme/v1/web/commit/follow/user/`
- query：抖音网页通用参数（`device_platform`、`aid`、`channel`、`pc_client_type`、`version_code`、`version_name`、`cookie_enabled`、`platform` 等，外加一批浏览器 / 设备参数）；页面自身的签名 SDK 会在 XHR 上自动追加签名
- 请求头：`Content-Type: application/x-www-form-urlencoded; charset=UTF-8`；页面另带一个 `uifid` 请求头，其值与 Cookie `UIFID` 相同（Cookie 会随请求自动发送，插件不额外设置这个头）
- body：`type=0&user_id=<uid>`，**没有** `sec_user_id`
- 成功响应：`{"status_code":0,"status_msg":"","follow_status":0,...}`

同一次验证中还确认：`/aweme/v1/web/user/profile/self/` 和关注列表接口用插件的最小参数集（见实现计划 Task 7 的 `COMMON_PARAMS`、`FOLLOWING_PARAMS`）从 MAIN world 的 XHR 发出，都返回 200、`status_code: 0`，且自动带上了 a_bogus。

## 3. 架构

Chrome Manifest V3 扩展，只在 `https://www.douyin.com/*` 生效。

```
┌───────────────────────── 抖音页面 tab ─────────────────────────┐
│                                                                 │
│  MAIN world                      ISOLATED world                 │
│  ┌──────────────┐  postMessage   ┌──────────────────────────┐   │
│  │  page-api    │◄──────────────►│  content                 │   │
│  │  (调抖音接口)  │   带请求 ID     │  ├ 悬浮按钮 + 面板(Preact) │   │
│  └──────────────┘                │  ├ store (读写存储)        │   │
│                                  │  └ sync / scan / unfollow │   │
│                                  └────────────▲─────────────┘   │
└───────────────────────────────────────────────┼─────────────────┘
                                                │ chrome.runtime 消息
                                     ┌──────────▼──────────┐
                                     │ background (SW)     │
                                     │ 扫描节拍器           │
                                     └─────────────────────┘
                     存储：chrome.storage.local（unlimitedStorage）
```

### 3.1 模块职责

| 模块 | 运行环境 | 职责 | 依赖 |
|---|---|---|---|
| `page-api` | MAIN world content script | 唯一直接请求抖音接口的代码。提供三个操作：`fetchFollowingPage(offset)`、`fetchLatestPost(secUid)`、`unfollow(uid, secUid)`。统一用 XHR 发请求。通过 `window.postMessage` 接收请求、返回结果，消息带唯一请求 ID 和固定来源标记，忽略其他来源的消息 | 抖音页面自身的签名 SDK |
| `content/bridge` | ISOLATED world | 把对 `page-api` 的 postMessage 调用包装成 Promise，带超时（15 秒） | `page-api` |
| `content/parse` | ISOLATED world（纯函数） | 原始用户对象 → `FollowUser`；封禁、注销判断；作品 ID 转时间；作品列表 → 最近发布时间 | 无 |
| `content/store` | ISOLATED world | `chrome.storage.local` 读写：关注快照、活跃度缓存、同步/扫描进度、筛选条件 | `chrome.storage` |
| `content/sync` | ISOLATED world | 同步关注列表流程（第 4.1 节） | bridge、parse、store |
| `content/scan` | ISOLATED world | 活跃度扫描：队列选择、处理单个账号、进度（第 4.2 节） | bridge、parse、store |
| `content/unfollow` | ISOLATED world | 取关、间隔限制（第 4.3 节） | bridge、store |
| `content/lease` | ISOLATED world | 跨标签页任务租约（存储键 `jobLock`，有效期 30 秒，运行中每个 tick 续期，退避等待时续到重试之后）。同一时间只有一个标签页能跑同步 / 扫描；拿不到租约的标签页显示"任务正在另一个标签页运行"并禁用开始按钮 | `chrome.storage` |
| `content/filter` | ISOLATED world（纯函数） | 筛选、排序 | 无 |
| `content/ui` | ISOLATED world | 悬浮按钮、Shadow DOM 全屏面板、虚拟滚动表格 | 上述模块 |
| `background` | Service worker | 节拍器：同步和扫描共用。收到 `job:start {kind, intervalMs}` 后给对应 tab 发 `job:tick {kind}`。页面回复 `continue` 则隔 `intervalMs` 发下一次；回复 `stop`、收到 `job:stop`、或 tab 关闭时停止。同一时间只跑一个任务。退避等待不在这里做（见第 6 节） | `chrome.tabs`、`chrome.runtime` |

节拍器放在 background 的原因：抖音页面被放到后台时，Chrome 会限制页面里的定时器（隐藏超过 5 分钟后可能降到每分钟一次），8 分钟的同步和 2.5 小时的扫描都会被拖得很慢。Service worker 里的定时器不受页面可见性影响，每 1～2 秒一次的消息往来也会让它保持存活。页面里的 `sync` 和 `scan` 不自己计时，每收到一次 tick 只做一步（拉一页 / 查一个账号）。

页面侧有一个任务调度器 `job-runner`，负责：把 tick 交给当前任务；退避等待（用页面定时器，30～120 秒的等待即使被限流也最多多等 1 分钟；放在 service worker 里则可能因为空闲约 30 秒被回收而丢失）；连续失败 4 次时暂停；90 秒看门狗——运行中 90 秒没收到 tick 就重新发 `job:start`，应对 service worker 被重启。

### 3.2 技术选型

- TypeScript + Vite（多入口构建出 `page-api.js`、`content.js`、`background.js`、`manifest.json`）
- 面板 UI：Preact
- 单元测试：Vitest
- 权限：`storage`、`unlimitedStorage`；`host_permissions`: `https://www.douyin.com/*`

## 4. 数据模型与流程

### 4.1 数据模型

```ts
type AccountState = 'normal' | 'banned' | 'canceled';

interface FollowUser {
  uid: string;
  secUid: string;
  nickname: string;
  uniqueId: string;
  avatar: string;
  followerCount: number;
  awemeCount: number;
  totalFavorited: number;
  followingCount: number;
  secondaryText: string;
  isPrivate: boolean;
  isLive: boolean;
  isMutual: boolean;        // 是否互关
  state: AccountState;
  unseenLatestAt?: number;  // 未看作品中最新一条的发布时间（秒）
  syncedAt: number;         // 本条在哪次同步中拉到（秒）
}

interface ActivityRecord {   // 只在查询成功时写入
  uid: string;
  lastPostAt: number | null; // null = 查过但没有作品
  checkedAt: number;
}

interface SyncProgress {
  status: 'idle' | 'running' | 'paused' | 'done';
  nextOffset: number;
  fetched: number;
  total: number | null;
  pages: number;             // 已写入的 syncPage 数，也是下一页的页号
  startedAt: number;
  finishedAt?: number;
}

interface ScanProgress {
  status: 'idle' | 'running' | 'paused' | 'done';
  queue: string[];   // 待查 uid
  done: number;      // 已处理（成功或放弃）
  total: number;
  failures: Record<string, number>; // uid → 失败次数
}
```

**活跃度结论** `Activity`（面板展示和筛选用，由纯函数从 `FollowUser` + `ActivityRecord` 推出）：

| 结论 | 条件（按顺序判断） |
|---|---|
| `n/a` 不适用 | `state` 为 `banned` 或 `canceled` |
| `known(t)` 已知 | 有 `unseenLatestAt` 或 `ActivityRecord.lastPostAt` 非 null，`t` 取两者中较新的 |
| `none` 无作品 | 扫描结果 `lastPostAt === null` 且不是私密账号（列表的作品数不含图文，为 0 不代表没有作品，不能据此判断） |
| `unknown` 未知 | 其余情况（还没扫描、扫描失败、私密账号查不到作品） |

**存储键**（避免每次写入整个大对象）：

- `users`：`Record<uid, FollowUser>` 当前快照，只在同步完成时整体写一次
- `syncPage:<n>`：同步进行中第 n 页解析后的数据；同步完成时合并成 `users` 并删除这些键
- `activity`：`Record<uid, ActivityRecord>`，与快照分开存，重新同步不会丢；扫描时在内存中累积，每 10 条或暂停 / 完成时写一次
- `syncProgress`、`scanProgress`、`filters`、`unfollowed`（已取关 uid 集合）

### 4.2 同步关注列表

1. 用户点"同步列表"。如果 `syncProgress` 为 `running` 或 `paused`，从 `nextOffset` 继续；否则从 0 开始，删除所有 `syncPage:*` 键。然后发 `job:start {kind: 'sync', intervalMs: 1000}`
2. 每收到一次 `job:tick {kind: 'sync'}`：`bridge.fetchFollowingPage(nextOffset)` → `parse` 每个用户 → 写入 `syncPage:<n>`，更新 `nextOffset`、`fetched`、`total`
3. `has_more` 为 false 或本页为空时这一步结束同步（`job-runner` 回复 `stop`）；否则回复 `continue`
4. 完整跑完：检查 `syncPage:0..pages-1` 全部存在（缺页说明被别处提交或删除，放弃本轮并提示"同步数据不完整"）；然后把 `users`、`syncProgress`（done）、`usersMeta`（账号数）以及更新后的 `unfollowed` 一次写入，再删除页数据。`unfollowed` 中再次出现的 uid 移出该集合（说明用户又关注了）
   - 遇到空页时，用前面各页给出的 `total`（第一页就空时用上一次快照的账号数）判断是否拉全，不信任空页自带的 `total`
5. 同步期间面板显示的仍是旧快照，同时显示进度

### 4.3 活跃度扫描

**队列**（点"开始扫描"时生成）：`state === 'normal'`、`unseenLatestAt` 为空（列表作品数为 0 的账号也要扫，可能只发图文）、`activity[uid]` 不存在或 `checkedAt` 早于 7 天前、未被取关。

**开始**：生成队列写入 `scanProgress`，发 `job:start {kind: 'scan', intervalMs: 2000}`。

**单个账号**（每收到一次 `job:tick {kind: 'scan'}` 处理一个）：

1. 从 `queue` 取出队首 uid
2. `bridge.fetchLatestPost(secUid)`，取返回作品 `create_time` 的最大值；没有作品就记为 `null`
3. 写入 `activity[uid]`，`done + 1`；队列空了结束扫描（`job-runner` 回复 `stop`），否则回复 `continue`
4. 失败：`failures[uid] + 1`，放回队尾（达到 2 就不再放回，计入已处理）。`risk` 类错误（空响应、非 JSON、`status_code ≠ 0`、HTTP 403/429）还要触发退避；`network` 类错误（超时、HTTP 0/5xx）直接继续下一个
5. 轮到的账号已被取关或已不在快照里：直接跳过，不发请求
6. 作品数大于 0 的账号却返回空作品列表：视为一次失败（可能是风控的假空响应），不记为"无作品"；两次都为空则不写记录，活跃度保持"未知"

队列为空时 `status = 'done'`，background 停止。

**暂停 / 续跑**：暂停时发 `job:stop`，队列留在存储里。页面刷新后打开面板，如果 `scanProgress.status` 为 `running` 或 `paused`，提示"上次扫描到 x/y，是否继续"。同步进行中不能开始扫描，反过来也一样（按钮置灰并提示）。

### 4.4 页面上的关注 / 取关

用户可能从面板点昵称打开对方主页，在抖音页面上直接取关。每个抖音标签页里的 page-api 都旁听页面自己发出的 `POST /aweme/v1/web/commit/follow/user/`（只读请求体和响应，不修改、不拦截）：`type=0` 且响应 `status_code: 0` → 写入 `unfollowed`；`type=1` 且成功 → 从 `unfollowed` 移除。面板经存储变化通知自动刷新，不需要重新同步。

### 4.5 取消关注

1. 用户点某一行的"取关"，按钮变成"取关中…"
2. 距离上一次取关不到 1.5 秒：不发请求，提示"操作太快，请稍等"；上一次请求还没返回时同样拒绝
3. 同步进行中（本标签页或其他标签页）：不发请求，提示"同步进行中，暂时不能取关"——同步中取关会让新快照漏掉账号、让已取关的账号复活
4. `bridge.unfollow(uid, secUid)` 成功 → uid 加入 `unfollowed`
5. 失败 → 这一行显示错误文字，按钮恢复
6. 鼠标在表格内时，行的成员和顺序冻结（单元格数值照常更新），已取关的行原地变灰显示"已取关"；鼠标移出表格后再整体刷新，避免后台刷新导致行位移、点错账号


### 4.6 勾选与批量取关（2026-11-07 用户追加，原范围里"不做批量取关"已取消）

- 表格首列为复选框；表头复选框作用于**当前筛选结果全部**（包括滚动后才看得到的行），部分选中时显示半选。筛选变化或账号被取关后，自动去掉不在当前结果里的勾选
- 有勾选时表格上方出现操作栏"已选 N 个 [批量取关] [取消选择]"；点批量取关先在面板内确认（写明数量、无法撤销、预计耗时）；超过 200 个时只处理按当前排序的前 200 个，确认文案提示剩余数量
- 执行（`content/batch-unfollow`）：逐个调用单个取关，两次开始至少隔 3 秒，每轮最多 200 个；操作栏显示进度、失败数、预计剩余和"停止"；执行期间锁住勾选框和单个取关按钮
- 停止条件：用户点停止；同步开始（单个取关返回 blocked）；连续 3 次失败（提示可能被限流）。不连续的单个失败计数后跳过
- 进度不持久化：页面刷新会中断本轮，已取关的保留；计时用页面定时器，标签页长时间在后台时会变慢

## 5. 面板界面

在抖音页面右下角放一个悬浮按钮，点开后是全屏面板（Shadow DOM 隔离样式），按 Esc 或点关闭按钮收起。

```
┌─────────────────────────────────────────────────────────────┐
│ 关注管理    [同步列表] 已同步 9642 · 2小时前                  │
│            [开始扫描活跃度] 1830/4300 · 预计剩余 1h22m  [暂停] │
├─────────────────────────────────────────────────────────────┤
│ 状态 [全部▾]  最近发布 [超过 __ 天 / 未知]                    │
│ 粉丝 [__]~[__]  作品 [__]~[__]  获赞 [__]~[__]  □ 只看私密账号 │
│ 共 284 个结果                                      [重置筛选] │
├─────────────────────────────────────────────────────────────┤
│ 头像 昵称        状态  互关  粉丝↓   视频   获赞    最近发布   │
│ ○   xxxxxxxx        封禁   2.4万    0     10.9万  —     [取关] │
│ ○   某某            正常   1.2万    38    50万    213天前 [取关]│
│ ○   ...                                    扫描中…     [取关] │
└─────────────────────────────────────────────────────────────┘
```

**筛选**（同时生效的条件取交集，空值表示不限）：

- 状态：全部 / 正常 / 封禁 / 注销
- 关系：全部 / 只看互关 / 只看单向关注（旧快照没有互关字段，按单向处理，重新同步后才准确）
- 最近发布：三选一——不限 / 超过 N 天未发布（匹配 `known(t)` 且 `t` 早于 N 天前，以及 `none`）/ 未知（匹配 `unknown`）
- 粉丝数、视频数、获赞数：最小值 ~ 最大值（视频数即列表的 `aweme_count`，不含图文，列头和筛选项上有提示）
- 只看私密账号

**最近发布列显示**（对应第 4.1 节的活跃度结论）：

- `known(t)`：`N天前`（不足 1 天显示 `今天`）；来源只有未看作品信号时显示 `30天内`
- `none`：`无作品`
- `unknown`：`—`；私密账号显示 `私密`
- `n/a`：`—`
- 正在查询的那一个：`扫描中…`

**其他**：

- 多列排序：排序条件是一个有序列表。点表头：不在列表里 → 追加为正序；正序 → 原位改倒序；倒序 → 从列表移除。依次按列表比较，参与排序的列在表头显示优先级编号和方向（如"状态 ①↑""粉丝 ②↓"，只有一列时只显示箭头）。打开面板默认"粉丝 ↓"；"重置排序"清空列表，按同步时的原始顺序显示。按"最近发布"排序时，没有已知时间的行无论升降序都排在已知行之后，彼此再按下一列比较
- 虚拟滚动，只渲染可见的行
- 昵称点开对方主页 `https://www.douyin.com/user/{secUid}`（新标签页）
- 筛选条件存进 `filters`，下次打开时恢复

## 6. 错误处理

| 情况 | 识别方式 | 处理 |
|---|---|---|
| 未登录 | 关注列表接口 `status_code` 不为 0，或页面里拿不到当前用户 `user_id` / `sec_user_id` | 面板提示"请先登录抖音"，同步、扫描按钮不可点 |
| 风控 / 验证码 | 响应体为空、JSON 解析失败、`status_code` 不为 0、HTTP 403/429 | 页面回复 `stop`，`job-runner` 依次等 30、60、120 秒（面板显示"请求受限，N 秒后自动重试"）后重新发 `job:start`；第 4 次仍失败则把任务置为 `paused`，面板提示"抖音暂时限制了请求。如果页面弹出验证，请先完成；没有弹出就过段时间再点继续（可先打开抖音自己的关注列表，看是否已恢复）"——实测多数时候是静默限流（空响应、页面不弹验证），只能等待。任意一次成功后退避计数清零 |
| 单个账号查询失败 | 单次请求出错或超时 | `failures[uid] + 1`，放回队尾，最多重试 1 次 |
| 页面刷新 / 关闭 | — | 进度已持久化；background 发现 tab 关闭就停止节拍；重新打开面板时提示续跑 |
| 取关失败 | 接口返回错误 | 这一行显示原因，按钮恢复 |
| 接口字段变化 | `parse` 发现必需字段（`uid`、`sec_uid`）缺失 | 跳过该条并计数；单页超过一半解析失败时暂停，并提示"数据格式异常，可能是抖音改版" |
| bridge 超时 | 15 秒没有回复 | 按单次请求失败处理 |
| 插件被重新加载 / 更新 | 旧页面里 `chrome.runtime.id` 变空，或调用插件接口报 "Extension context invalidated"（每 5 秒检查一次，用户操作前也检查；"Receiving end does not exist" 只是 service worker 暂未启动，不算） | 页面顶部横幅"插件已更新或重新加载，请刷新页面后再使用" + 刷新按钮；面板整体置灰；悬浮按钮变灰，点击只重新弹出横幅；不再调用插件接口（借鉴 arknote-clip 的 ExtensionStatusMonitor） |
| 存储写入失败 | `chrome.storage` 的 `set` / `remove` 报错（多半是磁盘写满：`FILE_ERROR_NO_SPACE`；"Extension context invalidated" 归上一行处理） | 页面顶部横幅"插件数据没能保存，可能是磁盘空间不足。请清理磁盘后重新点"同步列表""，可关闭，再次失败时重新弹出；错误照样抛给调用方，原有出错处理不变；插件已失效时只显示刷新横幅。同步 / 扫描进行中写入失败（续租约、保存进度、释放租约）时任务转为"已暂停"并显示错误，不会卡在"运行中"；清理磁盘后点继续，从上次保存的进度接着跑 |
| 同时打开多个抖音标签页 | `jobLock` 被其他标签页持有且未过期 | 只有持有租约的标签页运行任务；其他标签页显示"任务正在另一个标签页运行"；持有者的 tick 或看门狗发现租约被别人拿走时自行停下，不再写任务数据 |

**当前用户 ID 的获取**：关注列表请求需要 `user_id` 和 `sec_user_id`。插件由 `page-api` 调用 `GET /aweme/v1/web/user/profile/self/` 获取（页面加载时本来就会请求这个接口），不依赖页面 DOM。

## 7. 测试

### 7.1 单元测试（Vitest）

纯逻辑模块全部覆盖，测试数据按实测字段结构手工构造，不含真实昵称、ID：

- `parse`：正常、封禁（含 18/30135/30147）、只含其他 ban 代码的正常账号、注销、私密、缺字段
- 作品 ID → 时间（用已知 ID / 时间对照）
- 作品列表 → 最近发布时间（含置顶作品比最新作品新或旧两种情况、空列表）
- 扫描队列选择（各排除条件）
- 活跃度结论推导（`n/a`、`known` 取较新、`none`、私密账号落到 `unknown`）
- 筛选、排序（每个条件单独测、组合测、空值）

### 7.2 手动端到端（在真实 Chrome 中"加载已解压的扩展程序"）

1. 完整同步一次，核对数量约 9642；中途刷新一次页面，确认能续拉
2. 状态筛选"封禁"约 113 个、"注销"约 2 个
3. 活跃度扫描跑约 50 个后暂停，刷新页面后续跑，核对几个账号主页上的最近作品日期
4. 把页面切到后台 10 分钟，确认扫描速度没有明显下降
5. 对**用户指定的一个账号**测取关，确认这一行被移除，并在抖音里确认已取关

## 8. 待实现时确认

- 取关接口的路径、参数和成功响应格式（第 2.4 节）
- 风控触发时的响应长什么样：首次遇到时记录下来，补充第 6 节的识别规则
