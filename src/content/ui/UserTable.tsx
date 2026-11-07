import { useEffect, useRef, useState } from 'preact/hooks';
import type { AccountState, FollowUser } from '../../shared/types';
import type { Row, Sort, SortKey } from '../filter';
import type { UnfollowResult } from '../unfollow';
import { formatActivity, formatCount } from './format';
import { visibleRange } from './virtual';
import { freezeRows } from './freeze';
import { selectionState } from '../selection';

const ROW_HEIGHT = 56;
const OVERSCAN = 8;

const VIDEO_HINT = '关注列表只统计视频，不含图文';

const COLUMNS: Array<{ key: SortKey | null; label: string; title?: string }> = [
  { key: null, label: '' },
  { key: 'nickname', label: '昵称' },
  { key: 'state', label: '状态' },
  { key: 'isMutual', label: '互关' },
  { key: 'followerCount', label: '粉丝' },
  { key: 'awemeCount', label: '视频', title: VIDEO_HINT },
  { key: 'totalFavorited', label: '获赞' },
  { key: 'lastPost', label: '最近发布' },
  { key: null, label: '操作' },
];

const STATE_LABEL: Record<AccountState, string> = { normal: '正常', banned: '封禁', canceled: '注销' };

// 参与排序的列显示优先级编号和方向，如 " ①↑"；只有一列排序时不显示编号
function sortMark(sort: Sort, key: SortKey): string {
  const i = sort.findIndex((s) => s.key === key);
  if (i === -1) return '';
  const arrow = sort[i].dir === 'asc' ? '↑' : '↓';
  return sort.length > 1 ? ` ${String.fromCharCode(0x2460 + i)}${arrow}` : ` ${arrow}`;
}

type RowStatus = { status: 'pending' } | { status: 'error'; message: string };

export function UserTable(props: {
  rows: Row[];
  sort: Sort;
  onSort: (key: SortKey) => void;
  nowSec: number;
  scanningUid: string | null;
  unfollowed: Set<string>;
  resetKey: string;
  onUnfollow: (user: FollowUser) => Promise<UnfollowResult>;
  selected: Set<string>;
  onToggle: (uid: string) => void;
  onToggleAll: () => void;
  // 批量取关进行中：锁住勾选和单个取关按钮
  locked: boolean;
}) {
  const { rows, sort, onSort, nowSec, scanningUid, unfollowed, resetKey, onUnfollow, selected, onToggle, onToggleAll, locked } = props;
  const headerCheck = useRef<HTMLInputElement>(null);
  const allState = selectionState(selected, rows.map((r) => r.user.uid));
  // "半选"只能通过 DOM 属性设置
  useEffect(() => {
    if (headerCheck.current) headerCheck.current.indeterminate = allState === 'some';
  }, [allState]);
  const scroller = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewport, setViewport] = useState(600);
  const [rowStatus, setRowStatus] = useState<Record<string, RowStatus>>({});
  // 鼠标停在数据行上时冻结行的成员和顺序，移出后再整体刷新
  const [frozen, setFrozen] = useState<Row[] | null>(null);
  const display = frozen ? freezeRows(frozen, rows) : rows.map((r) => ({ ...r, gone: false }));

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

  const { start, end } = visibleRange({ scrollTop, viewportHeight: viewport, rowHeight: ROW_HEIGHT, total: display.length, overscan: OVERSCAN });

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
        <div class="dyfm-th dyfm-check-cell" role="columnheader">
          <input
            ref={headerCheck}
            type="checkbox"
            aria-label="全选当前结果"
            title="全选当前筛选结果"
            checked={allState === 'all'}
            disabled={locked || rows.length === 0}
            onChange={onToggleAll}
          />
        </div>
        {COLUMNS.map(({ key, label, title }) => (
          <div
            role="columnheader"
            title={title}
            class={key ? 'dyfm-th dyfm-sortable' : 'dyfm-th'}
            onClick={key ? () => onSort(key) : undefined}
          >
            {label}
            {key && sortMark(sort, key)}
          </div>
        ))}
      </div>
      {/* 只在鼠标停在数据行上时冻结；表头不在冻结区内，点表头排序立即生效 */}
      <div
        class="dyfm-scroll"
        ref={scroller}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        onPointerEnter={() => setFrozen(rows)}
        onPointerLeave={() => setFrozen(null)}
      >
        <div style={{ height: `${display.length * ROW_HEIGHT}px`, position: 'relative' }}>
          {display.slice(start, end).map(({ user, activity, gone }, i) => {
            const st = rowStatus[user.uid];
            return (
              <div
                key={user.uid}
                role="row"
                class={gone ? 'dyfm-tr dyfm-gone' : 'dyfm-tr'}
                style={{ top: `${(start + i) * ROW_HEIGHT}px`, height: `${ROW_HEIGHT}px` }}
              >
                <div class="dyfm-td dyfm-check-cell">
                  <input
                    type="checkbox"
                    aria-label={`选择 ${user.nickname || user.uniqueId}`}
                    checked={!gone && selected.has(user.uid)}
                    disabled={gone || locked}
                    onChange={() => onToggle(user.uid)}
                  />
                </div>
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
                <div class="dyfm-td">{user.isMutual ? <span class="dyfm-badge dyfm-badge-mutual">互关</span> : '—'}</div>
                <div class="dyfm-td dyfm-num">{formatCount(user.followerCount)}</div>
                <div class="dyfm-td dyfm-num">{formatCount(user.awemeCount)}</div>
                <div class="dyfm-td dyfm-num">{formatCount(user.totalFavorited)}</div>
                <div class="dyfm-td">{formatActivity(activity, user, nowSec, scanningUid)}</div>
                <div class="dyfm-td dyfm-action">
                  <button class="dyfm-btn dyfm-btn-small" disabled={gone || locked || st?.status === 'pending'} onClick={() => void click(user)}>
                    {gone ? (unfollowed.has(user.uid) ? '已取关' : '已移出') : st?.status === 'pending' ? '取关中…' : '取关'}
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
