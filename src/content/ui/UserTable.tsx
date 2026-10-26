import { useEffect, useRef, useState } from 'preact/hooks';
import type { AccountState, FollowUser } from '../../shared/types';
import type { Row, Sort, SortKey } from '../filter';
import type { UnfollowResult } from '../unfollow';
import { formatActivity, formatCount } from './format';
import { visibleRange } from './virtual';

const ROW_HEIGHT = 56;
const OVERSCAN = 8;

const COLUMNS: Array<{ key: SortKey | null; label: string }> = [
  { key: null, label: '' },
  { key: 'nickname', label: '昵称' },
  { key: 'state', label: '状态' },
  { key: 'followerCount', label: '粉丝' },
  { key: 'awemeCount', label: '作品' },
  { key: 'totalFavorited', label: '获赞' },
  { key: 'lastPost', label: '最近发布' },
  { key: null, label: '操作' },
];

const STATE_LABEL: Record<AccountState, string> = { normal: '正常', banned: '封禁', canceled: '注销' };

type RowStatus = { status: 'pending' } | { status: 'error'; message: string };

export function UserTable(props: {
  rows: Row[];
  sort: Sort;
  onSort: (key: SortKey) => void;
  nowSec: number;
  scanningUid: string | null;
  fading: Set<string>;
  resetKey: string;
  onUnfollow: (user: FollowUser) => Promise<UnfollowResult>;
}) {
  const { rows, sort, onSort, nowSec, scanningUid, fading, resetKey, onUnfollow } = props;
  const scroller = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewport, setViewport] = useState(600);
  const [rowStatus, setRowStatus] = useState<Record<string, RowStatus>>({});

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setViewport(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 筛选或排序变化时回到顶部；扫描刷新数据时保持滚动位置
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0;
    setScrollTop(0);
  }, [resetKey]);

  const { start, end } = visibleRange({ scrollTop, viewportHeight: viewport, rowHeight: ROW_HEIGHT, total: rows.length, overscan: OVERSCAN });

  const click = async (user: FollowUser) => {
    setRowStatus((s) => ({ ...s, [user.uid]: { status: 'pending' } }));
    const res = await onUnfollow(user);
    setRowStatus((s) => {
      const next = { ...s };
      if (!res.ok && res.reason === 'error') next[user.uid] = { status: 'error', message: res.message };
      else delete next[user.uid];
      return next;
    });
  };

  return (
    <div class="dyfm-table" role="table">
      <div class="dyfm-thead" role="row">
        {COLUMNS.map(({ key, label }) => (
          <div
            role="columnheader"
            class={key ? 'dyfm-th dyfm-sortable' : 'dyfm-th'}
            onClick={key ? () => onSort(key) : undefined}
          >
            {label}
            {key && sort.key === key && (sort.dir === 'asc' ? ' ↑' : ' ↓')}
          </div>
        ))}
      </div>
      <div class="dyfm-scroll" ref={scroller} onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}>
        <div style={{ height: `${rows.length * ROW_HEIGHT}px`, position: 'relative' }}>
          {rows.slice(start, end).map(({ user, activity }, i) => {
            const st = rowStatus[user.uid];
            return (
              <div
                key={user.uid}
                role="row"
                class={fading.has(user.uid) ? 'dyfm-tr dyfm-fade' : 'dyfm-tr'}
                style={{ top: `${(start + i) * ROW_HEIGHT}px`, height: `${ROW_HEIGHT}px` }}
              >
                <div class="dyfm-td">
                  {user.avatar && <img class="dyfm-avatar" src={user.avatar} loading="lazy" alt="" />}
                </div>
                <div class="dyfm-td dyfm-name" title={user.secondaryText}>
                  <a href={`https://www.douyin.com/user/${user.secUid}`} target="_blank" rel="noopener noreferrer">
                    {user.nickname || user.uniqueId}
                  </a>
                  {user.uniqueId && <span class="dyfm-sub">抖音号 {user.uniqueId}</span>}
                </div>
                <div class="dyfm-td">
                  <span class={`dyfm-badge dyfm-badge-${user.state}`}>{STATE_LABEL[user.state]}</span>
                </div>
                <div class="dyfm-td dyfm-num">{formatCount(user.followerCount)}</div>
                <div class="dyfm-td dyfm-num">{formatCount(user.awemeCount)}</div>
                <div class="dyfm-td dyfm-num">{formatCount(user.totalFavorited)}</div>
                <div class="dyfm-td">{formatActivity(activity, user, nowSec, scanningUid)}</div>
                <div class="dyfm-td dyfm-action">
                  <button class="dyfm-btn dyfm-btn-small" disabled={st?.status === 'pending' || fading.has(user.uid)} onClick={() => void click(user)}>
                    {st?.status === 'pending' ? '取关中…' : '取关'}
                  </button>
                  {st?.status === 'error' && <span class="dyfm-error">{st.message}</span>}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
