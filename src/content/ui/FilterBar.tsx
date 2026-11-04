import type { AccountState } from '../../shared/types';
import type { ActivityFilter, Filters, Range } from '../filter';

const STATE_OPTIONS: Array<['all' | AccountState, string]> = [
  ['all', '全部'],
  ['normal', '正常'],
  ['banned', '封禁'],
  ['canceled', '注销'],
];

const RELATION_OPTIONS: Array<[Filters['relation'], string]> = [
  ['all', '全部'],
  ['mutual', '只看互关'],
  ['oneWay', '只看单向关注'],
];

const DEFAULT_DAYS = 180;

// 空串或非数字视为不限
const toBound = (v: string): number | null => {
  const t = v.trim();
  const n = Number(t);
  return t === '' || !Number.isFinite(n) ? null : n;
};

function RangeInput({ label, title, value, onChange }: { label: string; title?: string; value: Range; onChange: (r: Range) => void }) {
  return (
    <label class="dyfm-field" title={title}>
      <span>{label}</span>
      <input type="number" min="0" placeholder="最小" value={value.min ?? ''} onInput={(e) => onChange({ ...value, min: toBound(e.currentTarget.value) })} />
      <span class="dyfm-sep">~</span>
      <input type="number" min="0" placeholder="最大" value={value.max ?? ''} onInput={(e) => onChange({ ...value, max: toBound(e.currentTarget.value) })} />
    </label>
  );
}

export function FilterBar(props: {
  filters: Filters;
  count: number;
  onChange: (f: Filters) => void;
  onReset: () => void;
  canResetSort: boolean;
  onResetSort: () => void;
}) {
  const { filters, count, onChange, onReset, canResetSort, onResetSort } = props;
  const set = <K extends keyof Filters>(key: K, value: Filters[K]) => onChange({ ...filters, [key]: value });
  const activity = filters.activity;

  const onActivityMode = (mode: string) => {
    const next: ActivityFilter = mode === 'olderThan' ? { mode, days: DEFAULT_DAYS } : mode === 'unknown' ? { mode } : { mode: 'any' };
    set('activity', next);
  };

  return (
    <section class="dyfm-filters">
      <label class="dyfm-field">
        <span>状态</span>
        <select value={filters.state} onChange={(e) => set('state', e.currentTarget.value as Filters['state'])}>
          {STATE_OPTIONS.map(([v, text]) => (
            <option value={v}>{text}</option>
          ))}
        </select>
      </label>

      <label class="dyfm-field">
        <span>关系</span>
        <select value={filters.relation} onChange={(e) => set('relation', e.currentTarget.value as Filters['relation'])}>
          {RELATION_OPTIONS.map(([v, text]) => (
            <option value={v}>{text}</option>
          ))}
        </select>
      </label>

      <label class="dyfm-field">
        <span>最近发布</span>
        <select value={activity.mode} onChange={(e) => onActivityMode(e.currentTarget.value)}>
          <option value="any">不限</option>
          <option value="olderThan">超过 N 天未发布</option>
          <option value="unknown">未知</option>
        </select>
        {activity.mode === 'olderThan' && (
          <>
            <input
              class="dyfm-days"
              type="number"
              min="1"
              value={activity.days}
              // 失焦或回车时才提交，避免清空输入框时立刻被改回
              onChange={(e) => {
                const n = Math.floor(Number(e.currentTarget.value));
                if (Number.isFinite(n) && n > 0) set('activity', { mode: 'olderThan', days: n });
                else e.currentTarget.value = String(activity.days);
              }}
            />
            <span>天</span>
          </>
        )}
      </label>

      <RangeInput label="粉丝" value={filters.followers} onChange={(r) => set('followers', r)} />
      <RangeInput label="视频" title="关注列表只统计视频，不含图文" value={filters.aweme} onChange={(r) => set('aweme', r)} />
      <RangeInput label="获赞" value={filters.favorited} onChange={(r) => set('favorited', r)} />

      <label class="dyfm-field dyfm-check">
        <input type="checkbox" checked={filters.privateOnly} onChange={(e) => set('privateOnly', e.currentTarget.checked)} />
        <span>只看私密账号</span>
      </label>

      <div class="dyfm-count">
        共 {count} 个结果
        <button class="dyfm-btn dyfm-btn-small" onClick={onReset}>
          重置筛选
        </button>
        {/* 清空所有排序条件，按同步时的原始顺序显示 */}
        <button class="dyfm-btn dyfm-btn-small" disabled={!canResetSort} onClick={onResetSort}>
          重置排序
        </button>
      </div>
    </section>
  );
}
