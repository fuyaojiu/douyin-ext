import { useEffect, useState } from 'preact/hooks';
import type { AppDeps } from '../deps';
import { DepsContext, LiveCountContext } from './context';
import { Toolbar } from './Toolbar';
import { Panel } from './Panel';

export function Root({ deps }: { deps: AppDeps }) {
  const [open, setOpen] = useState(false);
  const [liveCount, setLiveCount] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <DepsContext.Provider value={deps}>
      <LiveCountContext.Provider value={{ count: liveCount, set: setLiveCount }}>
      {!open && (
        <button class="dyfm-fab" onClick={() => setOpen(true)}>
          关注管理
        </button>
      )}
      {open && (
        // 面板内的按键不冒泡到抖音页面，避免触发抖音的快捷键
        <div
          class="dyfm-overlay"
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false);
            e.stopPropagation();
          }}
        >
          <div class="dyfm-panel" role="dialog" aria-label="关注管理">
            <header class="dyfm-header">
              <h1>关注管理</h1>
              <button class="dyfm-close" aria-label="关闭" onClick={() => setOpen(false)}>
                ×
              </button>
            </header>
            <Toolbar />
            <Panel />
          </div>
        </div>
      )}
      </LiveCountContext.Provider>
    </DepsContext.Provider>
  );
}
