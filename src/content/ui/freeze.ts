import type { Row } from '../filter';

export interface DisplayRow extends Row {
  // 冻结期间已经不在最新结果里（被取关或被筛掉），保留占位但不可再操作
  gone: boolean;
}

// 鼠标在表格里时，行的成员和顺序保持不变，避免后台刷新让行位移、点错取关
export function freezeRows(frozen: Row[], current: Row[]): DisplayRow[] {
  const latest = new Map(current.map((r) => [r.user.uid, r]));
  return frozen.map((r) => {
    const fresh = latest.get(r.user.uid);
    return fresh ? { ...fresh, gone: false } : { ...r, gone: true };
  });
}
