// 选择并记住导出文件夹
import { exportRoot, type DirHandle } from './export-dir';

export interface Folder {
  // 已选文件夹的显示名；没选过为 null
  current(): Promise<string | null>;
  // 弹出系统的文件夹选择框；用户取消时返回 false。必须在点击事件里调用
  pick(): Promise<boolean>;
  // 取得可写的句柄；需要时弹出浏览器的授权提示，用户拒绝返回 null。必须在点击事件里调用
  open(): Promise<DirHandle | null>;
}

// TypeScript 的 DOM 类型里还没有这几个接口
type RealHandle = FileSystemDirectoryHandle & {
  requestPermission(opts: { mode: 'readwrite' }): Promise<PermissionState>;
  queryPermission(opts: { mode: 'readwrite' }): Promise<PermissionState>;
};
type Picker = (opts: { id: string; mode: 'readwrite'; startIn: string }) => Promise<RealHandle>;

const DB = 'dyfm-zhihu-export';
const STORE = 'handles';

function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const request = run(db.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.transaction!.oncomplete = () => db.close();
    };
  });
}

export function createFolder(): Folder {
  let handle: RealHandle | null = null;
  // IndexedDB 属于知乎域名，页面脚本也能读到，所以只存"知乎导出"这一层的句柄，不存用户选的上级文件夹
  const load = async () => (handle ??= ((await withStore('readonly', (s) => s.get('root')).catch(() => null)) as RealHandle | null | undefined) ?? null);

  return {
    current: async () => (await load())?.name ?? null,
    async pick() {
      let picked: RealHandle;
      try {
        picked = await (window as unknown as { showDirectoryPicker: Picker }).showDirectoryPicker({ id: 'zhihu-export', mode: 'readwrite', startIn: 'documents' });
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return false;
        throw e;
      }
      handle = (await exportRoot(picked as unknown as DirHandle)) as unknown as RealHandle;
      await withStore('readwrite', (s) => s.put(handle, 'root')).catch(() => {
        // 记不住也能用，只是下次要重新选
      });
      return true;
    },
    async open() {
      const h = await load();
      if (!h) return null;
      const mode = { mode: 'readwrite' } as const;
      const granted = (await h.queryPermission(mode)) === 'granted' || (await h.requestPermission(mode)) === 'granted';
      return granted ? (h as unknown as DirHandle) : null;
    },
  };
}
