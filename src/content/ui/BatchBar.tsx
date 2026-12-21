import { useEffect, useState } from 'preact/hooks';
import type { FollowUser } from '../../shared/types';
import { COPY } from '../../shared/copy';
import { BATCH_INTERVAL_MS, BATCH_MAX, type BatchState } from '../batch-unfollow';
import { useDeps, useSubscribe } from './context';
import { formatEta } from './format';
import { chunkRanges } from '../selection';

const OPEN_CHUNK = 10;

function resultText(s: Extract<BatchState, { status: 'finished' }>): string {
  switch (s.reason) {
    case 'completed':
      return COPY.batchCompleted(s.done, s.failed);
    case 'stopped':
      return COPY.batchStopped(s.done, s.failed);
    case 'tooManyFailures':
      return COPY.batchTooManyFailures(s.done, s.failed);
    case 'blocked':
      return COPY.batchBlocked(s.message ?? '', s.done);
  }
}

// 表格上方的批量操作栏：已选数量 → 确认 → 执行进度 → 结果
export function BatchBar({ selected, onClear }: { selected: FollowUser[]; onClear: () => void }) {
  const { batchUnfollower, openTabs } = useDeps();
  useSubscribe(batchUnfollower.subscribe);
  const [confirming, setConfirming] = useState(false);
  // 已点过的分批按钮置灰提示；勾选或排序变了（分组随之变）才重新计，扫描刷新数据不算
  const [opened, setOpened] = useState<Set<number>>(new Set());
  const selectionKey = selected.map((u) => u.uid).join(',');
  useEffect(() => setOpened(new Set()), [selectionKey]);
  // 记住已经被关掉的结果，同一份结果不再显示
  const [dismissed, setDismissed] = useState<BatchState | null>(null);
  const state = batchUnfollower.state();

  if (state.status === 'running') {
    const processed = state.done + state.failed;
    return (
      <div class="dyfm-batchbar" role="status">
        <span>{COPY.batchRunning(processed, state.total, state.failed, formatEta(state.total - processed, BATCH_INTERVAL_MS))}</span>
        <button class="dyfm-btn dyfm-btn-small" onClick={() => batchUnfollower.stop()}>
          停止
        </button>
      </div>
    );
  }

  const result = state.status === 'finished' && state !== dismissed ? (
    <div class="dyfm-batchbar" role="status">
      <span>{resultText(state)}</span>
      <button class="dyfm-btn dyfm-btn-small" onClick={() => setDismissed(state)}>
        知道了
      </button>
    </div>
  ) : null;

  if (selected.length === 0) return result;

  const count = Math.min(selected.length, BATCH_MAX);
  if (confirming) {
    return (
      <div class="dyfm-batchbar dyfm-batchbar-confirm" role="alertdialog">
        <span>
          {COPY.batchConfirm(count, formatEta(count, BATCH_INTERVAL_MS))}
          {selected.length > BATCH_MAX && ` ${COPY.batchCapNote(selected.length - BATCH_MAX)}`}
        </span>
        <button
          class="dyfm-btn dyfm-btn-small dyfm-btn-danger"
          onClick={() => {
            setConfirming(false);
            batchUnfollower.start(selected);
          }}
        >
          确定取关
        </button>
        <button class="dyfm-btn dyfm-btn-small" onClick={() => setConfirming(false)}>
          取消
        </button>
      </div>
    );
  }

  return (
    <>
      {result}
      <div class="dyfm-batchbar">
        <span>{COPY.batchSelected(selected.length)}</span>
        <button class="dyfm-btn dyfm-btn-small dyfm-btn-danger" onClick={() => setConfirming(true)}>
          批量取关
        </button>
        <button class="dyfm-btn dyfm-btn-small" onClick={onClear}>
          取消选择
        </button>
        {chunkRanges(selected.length, OPEN_CHUNK).map(([start, end]) => (
          <button
            key={start}
            class={`dyfm-btn dyfm-btn-small${opened.has(start) ? ' dyfm-btn-visited' : ''}`}
            onClick={() => {
              openTabs(selected.slice(start, end).map((u) => `https://www.douyin.com/user/${u.secUid}`));
              setOpened((s) => new Set(s).add(start));
            }}
          >
            {COPY.openProfiles(start + 1, end)}
          </button>
        ))}
      </div>
    </>
  );
}
