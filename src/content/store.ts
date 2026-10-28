import type { ActivityRecord, FollowUser, ScanProgress, SyncProgress } from '../shared/types';
import type { StorageAreaLike, StorageChangeSource } from '../shared/memory-storage';
import type { Filters } from './filter';

export interface UsersMeta { count: number; committedAt: number }

export interface Store {
  getUsers(): Promise<Record<string, FollowUser>>;
  getUsersMeta(): Promise<UsersMeta | null>;
  putSyncPage(index: number, users: FollowUser[]): Promise<void>;
  clearSyncPages(): Promise<void>;
  // 页 0..pages-1 必须都在，否则返回 null 且不改快照；快照、进度、元数据一次写入
  commitSync(pages: number, finalProgress: SyncProgress): Promise<number | null>;
  getActivity(): Promise<Record<string, ActivityRecord>>;
  putActivity(records: ActivityRecord[]): Promise<void>;
  getSyncProgress(): Promise<SyncProgress | null>;
  setSyncProgress(p: SyncProgress): Promise<void>;
  getScanProgress(): Promise<ScanProgress | null>;
  setScanProgress(p: ScanProgress): Promise<void>;
  getFilters(): Promise<Filters | null>;
  setFilters(f: Filters): Promise<void>;
  getUnfollowed(): Promise<Set<string>>;
  addUnfollowed(uid: string): Promise<void>;
  removeUnfollowed(uid: string): Promise<void>;
  onChanged(fn: (keys: string[]) => void): () => void;
}

const PAGE_PREFIX = 'syncPage:';

export function createStore(area: StorageAreaLike, changes?: StorageChangeSource): Store {
  async function read<T>(key: string): Promise<T | null> {
    const got = await area.get(key);
    return key in got ? (got[key] as T) : null;
  }
  const write = (key: string, value: unknown) => area.set({ [key]: value });

  async function pageKeys(): Promise<{ keys: string[]; all: Record<string, unknown> }> {
    const all = await area.get(null);
    const keys = Object.keys(all)
      .filter((k) => k.startsWith(PAGE_PREFIX))
      .sort((a, b) => Number(a.slice(PAGE_PREFIX.length)) - Number(b.slice(PAGE_PREFIX.length)));
    return { keys, all };
  }

  const getUnfollowed = async () => new Set((await read<string[]>('unfollowed')) ?? []);

  return {
    getUsers: async () => (await read<Record<string, FollowUser>>('users')) ?? {},
    getUsersMeta: () => read<UsersMeta>('usersMeta'),
    putSyncPage: (index, users) => write(PAGE_PREFIX + index, users),
    async clearSyncPages() {
      const { keys } = await pageKeys();
      if (keys.length) await area.remove(keys);
    },
    async commitSync(pages, finalProgress) {
      const { keys, all } = await pageKeys();
      const users: Record<string, FollowUser> = {};
      for (let i = 0; i < pages; i++) {
        const page = all[PAGE_PREFIX + i] as FollowUser[] | undefined;
        if (!page) return null;
        for (const u of page) users[u.uid] = u;
      }
      const count = Object.keys(users).length;
      const items: Record<string, unknown> = {
        users,
        syncProgress: finalProgress,
        usersMeta: { count, committedAt: finalProgress.finishedAt ?? finalProgress.startedAt } satisfies UsersMeta,
      };
      const unfollowed = await getUnfollowed();
      const stillGone = [...unfollowed].filter((uid) => !(uid in users));
      if (stillGone.length !== unfollowed.size) items.unfollowed = stillGone;
      await area.set(items);
      if (keys.length) await area.remove(keys);
      return count;
    },
    getActivity: async () => (await read<Record<string, ActivityRecord>>('activity')) ?? {},
    async putActivity(records) {
      const activity = (await read<Record<string, ActivityRecord>>('activity')) ?? {};
      for (const r of records) activity[r.uid] = r;
      await write('activity', activity);
    },
    getSyncProgress: () => read<SyncProgress>('syncProgress'),
    setSyncProgress: (p) => write('syncProgress', p),
    getScanProgress: () => read<ScanProgress>('scanProgress'),
    setScanProgress: (p) => write('scanProgress', p),
    getFilters: () => read<Filters>('filters'),
    setFilters: (f) => write('filters', f),
    getUnfollowed,
    async addUnfollowed(uid) {
      const set = await getUnfollowed();
      if (set.has(uid)) return;
      set.add(uid);
      await write('unfollowed', [...set]);
    },
    async removeUnfollowed(uid) {
      const set = await getUnfollowed();
      if (!set.delete(uid)) return;
      await write('unfollowed', [...set]);
    },
    onChanged(fn) {
      if (!changes) return () => {};
      const listener = (c: Record<string, unknown>, areaName: string) => {
        if (areaName === 'local') fn(Object.keys(c));
      };
      changes.addListener(listener);
      return () => changes.removeListener(listener);
    },
  };
}
