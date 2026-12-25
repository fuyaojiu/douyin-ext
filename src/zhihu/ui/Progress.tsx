import { useEffect, useReducer } from 'preact/hooks';
import type { RunnerState } from '../../content/job-runner';
import type { ExportProgress } from '../export-job';

function useEverySecond(active: boolean) {
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => tick(undefined), 1000);
    return () => clearInterval(id);
  }, [active]);
}

function headline(state: RunnerState<'export'>, p: ExportProgress): string {
  if (p.status === 'done') return '导出完成';
  if (state.status === 'paused') return '已暂停';
  if (state.status === 'waiting') return `知乎暂时没有响应，${Math.max(0, Math.ceil((state.retryAt - Date.now()) / 1000))} 秒后自动重试`;
  return p.current ? `正在导出：${p.current}` : '正在准备…';
}

export function Progress({ state, progress: p }: { state: RunnerState<'export'>; progress: ExportProgress }) {
  useEverySecond(state.status === 'waiting');
  return (
    <div class="progress">
      <div role="status">
        <h2>{headline(state, p)}</h2>
      </div>
      <dl>
        <div>
          <dt>新存</dt>
          <dd>{p.saved}</dd>
        </div>
        <div>
          <dt>已有，跳过</dt>
          <dd>{p.skipped}</dd>
        </div>
        <div>
          <dt>图片</dt>
          <dd>{p.images}</dd>
        </div>
      </dl>
      {p.needsForeground && <p class="notice warn">页面在后台时不会继续加载，请切回这个标签页。</p>}
      {state.status === 'paused' && state.message && <p class="notice warn">{state.message}</p>}
      {p.missingImages > 0 && <p class="hint">{p.missingImages} 张图片没下载到，正文里保留了网络地址，下次导出会自动补。</p>}
      {p.unavailable > 0 && <p class="hint">{p.unavailable} 条已删除、不可见或不支持，无法导出。</p>}
    </div>
  );
}
