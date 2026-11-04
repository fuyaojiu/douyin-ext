import { useEffect, useState } from 'preact/hooks';
import type { AppDeps } from '../deps';
import { COPY } from '../../shared/copy';
import { DepsContext, LiveCountContext } from './context';
import { Toolbar } from './Toolbar';
import { Panel } from './Panel';

export function Root({ deps }: { deps: AppDeps }) {
  const [open, setOpen] = useState(false);
  const [liveCount, setLiveCount] = useState<number | null>(null);
  const [dead, setDead] = useState(false);
  const [bannerClosed, setBannerClosed] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  useEffect(() => deps.alive.onDead(() => setDead(true)), [deps]);
  useEffect(() => deps.writeFailures.onFailure(() => setSaveFailed(true)), [deps]);

  const openPanel = () => {
    // 插件已失效时不打开面板，只（重新）弹出刷新提示
    if (!deps.alive.check()) {
      setBannerClosed(false);
      return;
    }
    setOpen(true);
  };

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
        <button class={dead ? 'dyfm-fab dyfm-fab-dead' : 'dyfm-fab'} title={dead ? COPY.extensionReloaded : undefined} onClick={openPanel}>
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
            {/* 插件失效后整块置灰：fieldset disabled 会禁用里面所有按钮和输入框 */}
            <fieldset class="dyfm-fieldset" disabled={dead}>
              <Toolbar />
              <Panel />
            </fieldset>
          </div>
        </div>
      )}
      {dead && !bannerClosed && (
        <div class="dyfm-banner" role="status">
          <span>{COPY.extensionReloaded}</span>
          <button class="dyfm-reload-btn" onClick={() => location.reload()}>
            刷新页面
          </button>
          <button class="dyfm-banner-close" aria-label="关闭提示" onClick={() => setBannerClosed(true)}>
            ×
          </button>
        </div>
      )}
      {/* 写存储失败（多半是磁盘满）时提示；插件已失效时只留刷新提示，两条横幅不叠在一起 */}
      {!dead && saveFailed && (
        <div class="dyfm-banner" role="status">
          <span>{COPY.saveFailed}</span>
          <button class="dyfm-banner-close" aria-label="关闭提示" onClick={() => setSaveFailed(false)}>
            ×
          </button>
        </div>
      )}
      </LiveCountContext.Provider>
    </DepsContext.Provider>
  );
}
