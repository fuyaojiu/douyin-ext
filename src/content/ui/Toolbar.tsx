import { useContext, useEffect, useState } from 'preact/hooks';
import type { JobKind, ScanProgress, SyncProgress } from '../../shared/types';
import { COPY } from '../../shared/copy';
import { ApiError } from '../douyin-api';
import type { LockRecord } from '../lease';
import { LiveCountContext, useDeps, useSubscribe } from './context';
import { formatEta, formatSince } from './format';

type Login = 'checking' | 'ok' | 'no';

// 别的标签页持有租约时，每隔几秒复查一次它是否已过期
const FOREIGN_LOCK_POLL_MS = 5000;

const isLive = (p: { status: string } | null) => p !== null && (p.status === 'running' || p.status === 'paused');

export function Toolbar() {
  const { api, store, syncJob, scanJob, runner, lease, alive, now } = useDeps();
  useSubscribe(runner.subscribe);
  useSubscribe(syncJob.subscribe);
  useSubscribe(scanJob.subscribe);

  const [login, setLogin] = useState<Login>('checking');
  const [storedSync, setStoredSync] = useState<SyncProgress | null>(null);
  const [storedScan, setStoredScan] = useState<ScanProgress | null>(null);
  const [lock, setLock] = useState<LockRecord | null>(null);
  const [showScanHelp, setShowScanHelp] = useState(false);
  const liveCount = useContext(LiveCountContext).count;
  const [, setTick] = useState(0);

  useEffect(() => {
    // 只有明确未登录才禁用；风控 / 网络错误不挡住按钮，交给任务自己的重试
    api.getSelf().then(
      () => setLogin('ok'),
      (e) => setLogin(e instanceof ApiError && e.kind === 'not_logged_in' ? 'no' : 'ok'),
    );
  }, [api]);

  // 只读小键：进度、租约；不在这里读整份 users，当前关注数由面板算好后经 LiveCountContext 传来
  useEffect(() => {
    const loadSync = () => void store.getSyncProgress().then(setStoredSync);
    const loadScan = () => void store.getScanProgress().then(setStoredScan);
    const loadLock = () => void lease.peek().then(setLock);
    loadSync();
    loadScan();
    loadLock();
    return store.onChanged((keys) => {
      if (keys.includes('syncProgress')) loadSync();
      if (keys.includes('scanProgress')) loadScan();
      if (keys.includes('jobLock')) loadLock();
    });
  }, [store, lease]);

  const foreign = lock !== null && lock.owner !== lease.owner;
  useEffect(() => {
    if (!foreign) return;
    const id = setInterval(() => void lease.peek().then(setLock), FOREIGN_LOCK_POLL_MS);
    return () => clearInterval(id);
  }, [foreign, lease]);

  const state = runner.state();

  // 退避等待时每秒刷新倒计时
  useEffect(() => {
    if (state.status !== 'waiting') return;
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [state.status]);

  const nowSec = Math.floor(now() / 1000);
  const sync = syncJob.snapshot() ?? storedSync;
  const scan = scanJob.snapshot() ?? storedScan;
  const busy = state.status === 'running' || state.status === 'waiting';
  const activeKind = busy ? state.kind : null;
  const disabled = login !== 'ok' || busy || foreign;

  // runner.run 会先拿租约再 prepare；拿不到时什么都不改，提示由租约状态显示；写存储失败由页面横幅提示
  const start = (kind: JobKind) => void runner.run(kind).catch((e: unknown) => alive.reportError(e));
  // 放弃前再看一眼租约：别的标签页刚接手同一个任务时不能动它的进度
  const discard = (kind: JobKind) =>
    void (async () => {
      const held = await lease.peek();
      if (held && held.owner !== lease.owner) return setLock(held);
      await (kind === 'sync' ? syncJob : scanJob).discard();
    })().catch((e: unknown) => alive.reportError(e));

  const syncText =
    activeKind === 'sync' || isLive(sync)
      ? `${activeKind === 'sync' ? '同步中' : '已暂停'} ${sync?.fetched ?? 0}/${sync?.total ?? '?'}`
      : sync?.status === 'done' && sync.finishedAt
        ? `当前关注 ${liveCount ?? '…'} · 上次同步 ${formatSince(sync.finishedAt, nowSec)}`
        : '尚未同步';

  const scanText = scan && (activeKind === 'scan' || isLive(scan)) ? `${scan.done}/${scan.total} · 预计剩余 ${formatEta(scan.total - scan.done)}` : null;

  // 页面刷新后 runner 是 idle，但存储里还有没跑完的任务
  const resume = state.status === 'idle' && !foreign ? (isLive(sync) ? 'sync' : isLive(scan) ? 'scan' : null) : null;

  return (
    <section class="dyfm-toolbar">
      {login === 'no' && <p class="dyfm-alert">{COPY.notLoggedIn}</p>}
      {foreign && <p class="dyfm-notice">{COPY.otherTab}</p>}

      <div class="dyfm-row">
        <button class="dyfm-btn dyfm-btn-primary" disabled={disabled} onClick={() => start('sync')}>
          同步列表
        </button>
        <span class="dyfm-status">{syncText}</span>
      </div>

      <div class="dyfm-row">
        {activeKind === 'scan' ? (
          <button class="dyfm-btn" onClick={() => void runner.pause().catch((e: unknown) => alive.reportError(e))}>
            暂停
          </button>
        ) : (
          <button class="dyfm-btn" disabled={disabled} onClick={() => start('scan')}>
            {state.status === 'paused' && state.kind === 'scan' ? '继续扫描' : '开始扫描活跃度'}
          </button>
        )}
        <button
          class="dyfm-help-btn"
          aria-label={COPY.scanHelpTitle}
          aria-expanded={showScanHelp}
          title={COPY.scanHelpTitle}
          onClick={() => setShowScanHelp((v) => !v)}
        >
          ?
        </button>
        {scanText && <span class="dyfm-status">{scanText}</span>}
      </div>

      {showScanHelp && (
        <div class="dyfm-help-pop" role="note">
          <strong>{COPY.scanHelpTitle}</strong>
          <ul>
            {COPY.scanHelp.map((line) => (
              <li>{line}</li>
            ))}
          </ul>
        </div>
      )}

      {state.status === 'waiting' && <p class="dyfm-notice">{COPY.waiting(Math.max(0, Math.ceil((state.retryAt - now()) / 1000)))}</p>}

      {state.status === 'paused' && state.message && !foreign && (
        <p class="dyfm-alert">
          {state.message}
          <button class="dyfm-btn dyfm-btn-small" disabled={login !== 'ok'} onClick={() => start(state.kind)}>
            继续
          </button>
        </p>
      )}

      {resume && (
        <p class="dyfm-notice">
          {resume === 'sync' ? COPY.resumeSync(sync!.fetched, sync!.total) : COPY.resumeScan(scan!.done, scan!.total)}
          <button class="dyfm-btn dyfm-btn-small" disabled={login !== 'ok'} onClick={() => start(resume)}>
            继续
          </button>
          <button class="dyfm-btn dyfm-btn-small" onClick={() => discard(resume)}>
            放弃
          </button>
        </p>
      )}
    </section>
  );
}
