export const COPY = {
  notLoggedIn: '请先登录抖音',
  // 多数情况下抖音只是静默限流、不弹验证，文案要同时覆盖两种情况
  riskPaused: '抖音暂时限制了请求。如果页面弹出验证，请先完成；没有弹出就过段时间再点继续（可先打开抖音自己的关注列表，看是否已恢复）',
  formatError: '数据格式异常，可能是抖音改版',
  tooFast: '操作太快，请稍等',
  otherTab: '任务正在另一个标签页运行',
  extensionReloaded: '插件已更新或重新加载，请刷新页面后再使用',
  scanHelpTitle: '扫描活跃度是做什么的？',
  scanHelp: [
    '逐个查询你关注的账号最近一次发作品的时间，填到表格的"最近发布"列。',
    '查完后，在筛选栏"最近发布"里选"超过 N 天未发布"，就能筛出长期不更新的账号。',
    '只查需要查的账号：状态正常、近 30 天没有未看作品、7 天内没查过的。近 30 天有未看作品的账号直接显示"30天内"，不用查。',
    '每个账号大约 2.4 秒，可以随时暂停，下次接着查；查到的结果保留 7 天。',
    '只读取对方的作品时间，不会改动你的账号。',
    '如果不打算按"多久没更新"来筛选，可以不扫。',
  ],
  syncBusy: '同步进行中，暂时不能取关',
  syncIncomplete: '同步数据不完整，请重新点"同步列表"',
  waiting: (sec: number) => `请求受限，${sec} 秒后自动重试`,
  resumeSync: (fetched: number, total: number | null) => `上次同步到 ${fetched}/${total ?? '?'}，是否继续`,
  resumeScan: (done: number, total: number) => `上次扫描到 ${done}/${total}，是否继续`,
} as const;
