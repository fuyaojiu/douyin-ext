// 知乎页面按北京时间显示，这里也固定用 UTC+8
export function formatDate(sec: number): string {
  return new Date((sec + 8 * 3600) * 1000).toISOString().slice(0, 10);
}
