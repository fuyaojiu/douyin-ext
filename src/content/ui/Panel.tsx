import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { ActivityRecord, FollowUser } from '../../shared/types';
import { COPY } from '../../shared/copy';
import { applyFilters, buildRows, countActive, DEFAULT_FILTERS, DEFAULT_SORT, sortRows, toggleSort, type Filters, type Sort, type SortKey } from '../filter';
import { LiveCountContext, useDeps, useSubscribe } from './context';
import { FilterBar } from './FilterBar';
import { UserTable } from './UserTable';
import { BatchBar } from './BatchBar';
import { pruneSelection, toggleAll, toggleOne } from '../selection';

interface Data { users: FollowUser[]; activity: Record<string, ActivityRecord>; unfollowed: Set<string> }

const SAVE_DEBOUNCE_MS = 300;
const TOAST_MS = 2000;

export function Panel() {
  const { store, scanJob, unfollower, batchUnfollower, alive, now } = useDeps();
  useSubscribe(scanJob.subscribe);
  useSubscribe(batchUnfollower.subscribe);

  const [data, setData] = useState<Data | null>(null);
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [filtersLoaded, setFiltersLoaded] = useState(false);
  const [sort, setSort] = useState<Sort>(DEFAULT_SORT);
  const [toast, setToast] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    void Promise.all([store.getUsers(), store.getActivity(), store.getUnfollowed()]).then(([users, activity, unfollowed]) =>
      setData({ users: Object.values(users), activity, unfollowed }),
    );
    void store.getFilters().then((f) => {
      // 旧版本保存的筛选可能缺新加的字段，用默认值补齐
      if (f) setFilters({ ...DEFAULT_FILTERS, ...f });
      setFiltersLoaded(true);
    });
    // 只重读变化了的那一项；users 约 5MB，只在同步提交时才重读
    const patch = (part: Partial<Data>) => setData((d) => (d ? { ...d, ...part } : d));
    return store.onChanged((keys) => {
      if (keys.includes('users')) void store.getUsers().then((u) => patch({ users: Object.values(u) }));
      if (keys.includes('activity')) void store.getActivity().then((activity) => patch({ activity }));
      if (keys.includes('unfollowed')) void store.getUnfollowed().then((unfollowed) => patch({ unfollowed }));
    });
  }, [store]);

  useEffect(() => {
    if (!filtersLoaded) return;
    // 写入失败由页面横幅提示，这里只把插件失效上报，不留未处理的 Promise
    const id = setTimeout(() => store.setFilters(filters).catch((e: unknown) => alive.reportError(e)), SAVE_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [filters, filtersLoaded, store, alive]);

  // 按分钟取整，避免每次重渲染都重新筛选 1 万行
  const nowSec = Math.floor(now() / 60000) * 60;

  // 取关（面板里或抖音页面上）后 unfollowed 变化，当前关注数随之更新；用 layout effect 在绘制前交给工具栏，避免先闪一个旧数
  const setLiveCount = useContext(LiveCountContext).set;
  useLayoutEffect(() => setLiveCount(data ? countActive(data.users, data.unfollowed) : null), [data, setLiveCount]);

  const rows = useMemo(
    () => (data ? sortRows(applyFilters(buildRows(data.users, data.activity, data.unfollowed), filters, nowSec), sort) : []),
    [data, filters, sort, nowSec],
  );

  // 勾选只保留仍在当前结果里的账号（筛选变化、被取关后自动去掉）
  const resultUids = useMemo(() => rows.map((r) => r.user.uid), [rows]);
  useEffect(() => setSelected((s) => pruneSelection(s, resultUids)), [resultUids]);
  // 按当前排序交给批量取关，超出 200 个时先处理排在前面的
  const selectedUsers = useMemo(() => rows.filter((r) => selected.has(r.user.uid)).map((r) => r.user), [rows, selected]);
  const batchRunning = batchUnfollower.state().status === 'running';

  const onSort = (key: SortKey) => setSort((s) => toggleSort(s, key));

  const showToast = (text: string) => {
    clearTimeout(toastTimer.current);
    setToast(text);
    toastTimer.current = setTimeout(() => setToast(null), TOAST_MS);
  };

  const onUnfollow = async (user: FollowUser) => {
    const res = await unfollower.unfollow(user);
    if (!res.ok && res.reason === 'too_fast') showToast(COPY.tooFast);
    if (!res.ok && res.reason === 'blocked') showToast(res.message);
    return res;
  };

  return (
    <div class="dyfm-body">
      <FilterBar
        filters={filters}
        count={rows.length}
        onChange={setFilters}
        onReset={() => setFilters(DEFAULT_FILTERS)}
        canResetSort={sort.length > 0}
        onResetSort={() => setSort([])}
      />
      {toast && <div class="dyfm-toast">{toast}</div>}
      <BatchBar selected={selectedUsers} onClear={() => setSelected(new Set())} />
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
          unfollowed={data.unfollowed}
          resetKey={JSON.stringify([filters, sort])}
          onUnfollow={onUnfollow}
          selected={selected}
          onToggle={(uid) => setSelected((s) => toggleOne(s, uid))}
          onToggleAll={() => setSelected((s) => toggleAll(s, resultUids))}
          locked={batchRunning}
        />
      )}
    </div>
  );
}
