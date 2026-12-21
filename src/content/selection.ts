// 表格勾选：选中的 uid 集合。都返回新集合，方便 Preact 按引用判断是否重渲染

export function toggleOne(sel: Set<string>, uid: string): Set<string> {
  const next = new Set(sel);
  if (!next.delete(uid)) next.add(uid);
  return next;
}

// 当前结果全已选中则全部取消，否则把当前结果全部加入
export function toggleAll(sel: Set<string>, uids: string[]): Set<string> {
  const next = new Set(sel);
  if (selectionState(sel, uids) === 'all') for (const uid of uids) next.delete(uid);
  else for (const uid of uids) next.add(uid);
  return next;
}

// 筛选变化或账号被取关后，去掉已不在当前结果里的；没有变化时返回原集合，避免无谓的重渲染
export function pruneSelection(sel: Set<string>, uids: string[]): Set<string> {
  const current = new Set(uids);
  let changed = false;
  const next = new Set<string>();
  for (const uid of sel) {
    if (current.has(uid)) next.add(uid);
    else changed = true;
  }
  return changed ? next : sel;
}

export function selectionState(sel: Set<string>, uids: string[]): 'none' | 'some' | 'all' {
  let n = 0;
  for (const uid of uids) if (sel.has(uid)) n++;
  if (n === 0) return 'none';
  return n === uids.length ? 'all' : 'some';
}

// 把 n 个分成每组 size 个的区间 [start, end)，用于"打开 1-10 个主页"这类分批按钮
export function chunkRanges(n: number, size: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let start = 0; start < n; start += size) out.push([start, Math.min(start + size, n)]);
  return out;
}
