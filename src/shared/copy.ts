export const COPY = {
  notLoggedIn: '请先登录抖音',
  riskPaused: '抖音要求验证，请在页面上完成验证后点继续',
  formatError: '数据格式异常，可能是抖音改版',
  tooFast: '操作太快，请稍等',
  waiting: (sec: number) => `请求受限，${sec} 秒后自动重试`,
  resumeSync: (fetched: number, total: number | null) => `上次同步到 ${fetched}/${total ?? '?'}，是否继续`,
  resumeScan: (done: number, total: number) => `上次扫描到 ${done}/${total}，是否继续`,
} as const;
