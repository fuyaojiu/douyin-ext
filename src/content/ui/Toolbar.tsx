import { useEffect, useState } from 'preact/hooks';
import type { JobKind, ScanProgress, SyncProgress } from '../../shared/types';
import { COPY } from '../../shared/copy';
import { ApiError } from '../douyin-api';
import { useDeps, useSubscribe } from './context';
import { formatEta, formatSince } from './format';

type Login = 'checking' | 'ok' | 'no';
interface Stored { sync: SyncProgress | null; scan: ScanProgress | null; userCount: number }

const isLive = (p: { status: string } | null) => p !== null && (p.status === 'running' || p.status === 'paused');

export function Toolbar() {
  const { api, store, syncJob, scanJob, runner, now } = useDeps();
  useSubscribe(runner.subscribe);
  useSubscribe(syncJob.subscribe);
  useSubscribe(scanJob.subscribe);

  const [login, setLogin] = useState<Login>('checking');
  const [stored, setStored] = useState<Stored>({ sync: null, scan: null, userCount: 0 });
  const [, setTick] = useState(0);

  useEffect(() => {
    // 只有明确未登录才禁用；风控 / 网络错误不挡住按钮，交给任务自己的重试
    api.getSelf().then(
      () => setLogin('ok'),
      (e) => setLogin(e instanceof ApiError && e.kind === 'not_logged_in' ? 'no' : 'ok'),
    );
  }, [api]);

  useEffect(() => {
    const load = async () => {
      const [sync, scan, users] = await Promise.all([store.getSyncProgress(), store.getScanProgress(), store.getUsers()]);
      setStored({ sync, scan, userCount: Object.keys(users).length });
    };
    void load();
    return store.onChanged((keys) => {
      if (keys.some((k) => k === 'users' || k === 'syncProgress' || k === 'scanProgress')) void load();
    });
  }, [store]);

  const state = runner.state();

  // 退避等待时每秒刷新倒计时
  useEffect(() => {
    if (state.status !== 'waiting') return;
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [state.status]);

  const nowSec = Math.floor(now() / 1000);
  const sync = syncJob.snapshot() ?? stored.sync;
  const scan = scanJob.snapshot() ?? stored.scan;
  const busy = state.status === 'running' || state.status === 'waiting';
  const activeKind = busy ? state.kind : null;
  const disabled = login !== 'ok' || busy;

  const start = async (kind: JobKind) => {
    await (kind === 'sync' ? syncJob : scanJob).prepare();
    runner.run(kind);
  };

  const syncText =
    activeKind === 'sync' || isLive(sync)
      ? `${activeKind === 'sync' ? '同步中' : '已暂停'} ${sync?.fetched ?? 0}/${sync?.total ?? '?'}`
      : sync?.status === 'done' && sync.finishedAt
        ? `已同步 ${stored.userCount} · ${formatSince(sync.finishedAt, nowSec)}`
        : '尚未同步';

  const scanText = scan && (activeKind === 'scan' || isLive(scan)) ? `${scan.done}/${scan.total} · 预计剩余 ${formatEta(scan.total - scan.done)}` : null;

  // 页面刷新后 runner 是 idle，但存储里还有没跑完的任务
  const resume = state.status === 'idle' ? (isLive(sync) ? 'sync' : isLive(scan) ? 'scan' : null) : null;

  return (
    <section class="dyfm-toolbar">
      {login === 'no' && <p class="dyfm-alert">{COPY.notLoggedIn}</p>}

      <div class="dyfm-row">
        <button class="dyfm-btn dyfm-btn-primary" disabled={disabled} onClick={() => void start('sync')}>
          同步列表
        </button>
        <span class="dyfm-status">{syncText}</span>
      </div>

      <div class="dyfm-row">
        {activeKind === 'scan' ? (
          <button class="dyfm-btn" onClick={() => void runner.pause()}>
            暂停
          </button>
        ) : (
          <button class="dyfm-btn" disabled={disabled} onClick={() => void start('scan')}>
            {state.status === 'paused' && state.kind === 'scan' ? '继续扫描' : '开始扫描活跃度'}
          </button>
        )}
        {scanText && <span class="dyfm-status">{scanText}</span>}
      </div>

      {state.status === 'waiting' && <p class="dyfm-notice">{COPY.waiting(Math.max(0, Math.ceil((state.retryAt - now()) / 1000)))}</p>}

      {state.status === 'paused' && state.message && (
        <p class="dyfm-alert">
          {state.message}
          <button class="dyfm-btn dyfm-btn-small" disabled={login !== 'ok'} onClick={() => void start(state.kind)}>
            继续
          </button>
        </p>
      )}

      {resume && (
        <p class="dyfm-notice">
          {resume === 'sync' ? COPY.resumeSync(sync!.fetched, sync!.total) : COPY.resumeScan(scan!.done, scan!.total)}
          <button class="dyfm-btn dyfm-btn-small" disabled={login !== 'ok'} onClick={() => void start(resume)}>
            继续
          </button>
        </p>
      )}
    </section>
  );
}
