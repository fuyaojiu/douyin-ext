// 虚拟滚动：只渲染可视区域附近的行；end 不含
export function visibleRange(o: { scrollTop: number; viewportHeight: number; rowHeight: number; total: number; overscan: number }): { start: number; end: number } {
  const first = Math.floor(o.scrollTop / o.rowHeight);
  const count = Math.ceil(o.viewportHeight / o.rowHeight);
  return { start: Math.max(0, first - o.overscan), end: Math.min(o.total, first + count + o.overscan) };
}
