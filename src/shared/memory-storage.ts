// chrome.storage.local 的最小接口；测试和开发预览用内存实现代替
export interface StorageAreaLike {
  get(keys: string | string[] | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}

type ChangeListener = (changes: Record<string, unknown>, areaName: string) => void;

export interface StorageChangeSource {
  addListener(fn: ChangeListener): void;
  removeListener(fn: ChangeListener): void;
}

export function createMemoryStorage(): StorageAreaLike & { onChanged: StorageChangeSource } {
  const data = new Map<string, unknown>();
  const listeners = new Set<ChangeListener>();
  const emit = (keys: string[]) => {
    if (keys.length === 0) return;
    const changes = Object.fromEntries(keys.map((k) => [k, { newValue: data.get(k) }]));
    for (const fn of listeners) fn(changes, 'local');
  };

  return {
    async get(keys) {
      const wanted = keys === null ? [...data.keys()] : typeof keys === 'string' ? [keys] : keys;
      return Object.fromEntries(wanted.filter((k) => data.has(k)).map((k) => [k, structuredClone(data.get(k))]));
    },
    async set(items) {
      for (const [k, v] of Object.entries(items)) data.set(k, structuredClone(v));
      emit(Object.keys(items));
    },
    async remove(keys) {
      const list = (typeof keys === 'string' ? [keys] : keys).filter((k) => data.has(k));
      for (const k of list) data.delete(k);
      emit(list);
    },
    onChanged: {
      addListener: (fn) => listeners.add(fn),
      removeListener: (fn) => listeners.delete(fn),
    },
  };
}
