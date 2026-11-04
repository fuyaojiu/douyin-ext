export const COPY = {
  notLoggedIn: '请先登录抖音',
  // 多数情况下抖音只是静默限流、不弹验证，文案要同时覆盖两种情况
  riskPaused: '抖音暂时限制了请求。如果页面弹出验证，请先完成；没有弹出就过段时间再点继续（可先打开抖音自己的关注列表，看是否已恢复）',
  formatError: '数据格式异常，可能是抖音改版',
  tooFast: '操作太快，请稍等',
  otherTab: '任务正在另一个标签页运行',
  extensionReloaded: '插件已更新或重新加载，请刷新页面后再使用',
  syncBusy: '同步进行中，暂时不能取关',
  syncIncomplete: '同步数据不完整，请重新点"同步列表"',
  waiting: (sec: number) => `请求受限，${sec} 秒后自动重试`,
  resumeSync: (fetched: number, total: number | null) => `上次同步到 ${fetched}/${total ?? '?'}，是否继续`,
  resumeScan: (done: number, total: number) => `上次扫描到 ${done}/${total}，是否继续`,
} as const;
