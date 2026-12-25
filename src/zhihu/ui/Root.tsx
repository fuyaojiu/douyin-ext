import { useEffect, useState } from 'preact/hooks';
import { COPY as SHARED_COPY } from '../../shared/copy';
import { useSubscribe } from '../../content/ui/context';
import type { ZhihuDeps } from '../deps';
import { ExportPanel } from './ExportPanel';

export function Root({ deps, initiallyOpen }: { deps: ZhihuDeps; initiallyOpen: boolean }) {
  const [open, setOpen] = useState(initiallyOpen);
  const [dead, setDead] = useState(false);
  useEffect(() => deps.alive.onDead(() => setDead(true)), [deps]);
  useSubscribe(deps.runner.subscribe);
  useSubscribe(deps.job.subscribe);

  const { status } = deps.runner.state();
  const busy = status === 'running' || status === 'waiting';

  return (
    <div class="root">
      {/* 收起时面板只是隐藏：勾选的内容和进度都保留 */}
      <section class="card" hidden={!open} role="dialog" aria-label="内容导出" onKeyDown={(e) => e.stopPropagation()}>
        <header>
          <h1>内容导出</h1>
          <button class="icon" aria-label="收起" onClick={() => setOpen(false)}>
            ×
          </button>
        </header>
        {dead ? (
          <div class="body">
            <p class="notice warn">{SHARED_COPY.extensionReloaded}</p>
            <button class="primary" onClick={() => location.reload()}>
              刷新页面
            </button>
          </div>
        ) : (
          <ExportPanel deps={deps} open={open} />
        )}
      </section>
      {!open && (
        <button class="fab" onClick={() => setOpen(true)}>
          {busy ? `导出中 · 已存 ${deps.job.progress().saved} 篇` : '内容导出'}
        </button>
      )}
    </div>
  );
}
