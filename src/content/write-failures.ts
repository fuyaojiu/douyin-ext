// 写 chrome.storage 失败时（多半是磁盘满：FILE_ERROR_NO_SPACE），抖音页面上的操作照常生效，但插件的记录丢了。
// 这里包住存储的写操作，失败时通知界面提示用户；错误照样抛给调用方，原有的出错处理不变。
import type { StorageAreaLike } from '../shared/memory-storage';
import { isContextInvalidated } from './extension-alive';

export interface WriteFailureMonitor {
  wrap(area: StorageAreaLike): StorageAreaLike;
  onFailure(fn: () => void): () => void;
}

export function createWriteFailureMonitor(): WriteFailureMonitor {
  const listeners = new Set<() => void>();

  // 插件失效导致的失败由 AliveMonitor 提示刷新，这里不重复提示
  function watch<T>(write: Promise<T>): Promise<T> {
    return write.catch((e: unknown) => {
      if (!isContextInvalidated(e)) for (const fn of listeners) fn();
      throw e;
    });
  }

  return {
    wrap: (area) => ({
      get: (keys) => area.get(keys),
      set: (items) => watch(area.set(items)),
      remove: (keys) => watch(area.remove(keys)),
    }),
    onFailure(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
