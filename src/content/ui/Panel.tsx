import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { ActivityRecord, FollowUser } from '../../shared/types';
import { COPY } from '../../shared/copy';
import { applyFilters, buildRows, DEFAULT_FILTERS, DEFAULT_SORT, sortRows, type Filters, type Sort, type SortKey } from '../filter';
import { useDeps, useSubscribe } from './context';
import { FilterBar } from './FilterBar';
import { UserTable } from './UserTable';

interface Data { users: FollowUser[]; activity: Record<string, ActivityRecord>; unfollowed: Set<string> }

const FADE_MS = 300;
const SAVE_DEBOUNCE_MS = 300;
const TOAST_MS = 2000;

export function Panel() {
  const { store, scanJob, unfollower, now } = useDeps();
  useSubscribe(scanJob.subscribe);

  const [data, setData] = useState<Data | null>(null);
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [filtersLoaded, setFiltersLoaded] = useState(false);
  const [sort, setSort] = useState<Sort>(DEFAULT_SORT);
  const [fading, setFading] = useState<Set<string>>(new Set());
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    const load = async () => {
      const [users, activity, unfollowed] = await Promise.all([store.getUsers(), store.getActivity(), store.getUnfollowed()]);
      setData({ users: Object.values(users), activity, unfollowed });
    };
    void load();
    void store.getFilters().then((f) => {
      if (f) setFilters(f);
      setFiltersLoaded(true);
    });
    return store.onChanged((keys) => {
      if (keys.some((k) => k === 'users' || k === 'activity' || k === 'unfollowed')) void load();
    });
  }, [store]);

  useEffect(() => {
    if (!filtersLoaded) return;
    const id = setTimeout(() => void store.setFilters(filters), SAVE_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [filters, filtersLoaded, store]);

  // 按分钟取整，避免每次重渲染都重新筛选 1 万行
  const nowSec = Math.floor(now() / 60000) * 60;

  const rows = useMemo(() => {
    if (!data) return [];
    // 刚取关的行先留着做淡出动画
    const hidden = new Set([...data.unfollowed].filter((uid) => !fading.has(uid)));
    return sortRows(applyFilters(buildRows(data.users, data.activity, hidden), filters, nowSec), sort);
  }, [data, filters, sort, fading, nowSec]);

  const onSort = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'nickname' ? 'asc' : 'desc' }));

  const showToast = (text: string) => {
    clearTimeout(toastTimer.current);
    setToast(text);
    toastTimer.current = setTimeout(() => setToast(null), TOAST_MS);
  };

  const onUnfollow = async (user: FollowUser) => {
    const res = await unfollower.unfollow(user);
    if (res.ok) {
      setFading((s) => new Set(s).add(user.uid));
      setTimeout(() => setFading((s) => {
        const next = new Set(s);
        next.delete(user.uid);
        return next;
      }), FADE_MS);
    } else if (res.reason === 'too_fast') {
      showToast(COPY.tooFast);
    }
    return res;
  };

  return (
    <div class="dyfm-body">
      <FilterBar filters={filters} count={rows.length} onChange={setFilters} onReset={() => setFilters(DEFAULT_FILTERS)} />
      {toast && <div class="dyfm-toast">{toast}</div>}
      {!data ? (
        <p class="dyfm-empty">加载中…</p>
      ) : data.users.length === 0 ? (
        <p class="dyfm-empty">还没有数据，先点"同步列表"</p>
      ) : rows.length === 0 ? (
        <p class="dyfm-empty">没有符合条件的账号</p>
      ) : (
        <UserTable
          rows={rows}
          sort={sort}
          onSort={onSort}
          nowSec={nowSec}
          scanningUid={scanJob.current()}
          fading={fading}
          resetKey={JSON.stringify([filters, sort])}
          onUnfollow={onUnfollow}
        />
      )}
    </div>
  );
}
