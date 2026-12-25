import { useEffect, useState } from 'preact/hooks';
import { createExportDir } from '../export-dir';
import type { ZhihuDeps } from '../deps';
import type { CollectionInfo } from '../types';
import { Progress } from './Progress';

// 知乎站内跳转不刷新页面，所以面板打开时定时看一眼当前是不是自己的主页
const PATH_POLL_MS = 1000;

type List = 'loading' | 'ready' | 'failed';

export function ExportPanel({ deps, open }: { deps: ZhihuDeps; open: boolean }) {
  const { page, folder, job, runner } = deps;
  const [onProfile, setOnProfile] = useState(deps.onProfile);
  const [list, setList] = useState<List>('loading');
  const [collections, setCollections] = useState<CollectionInfo[]>([]);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [upvotes, setUpvotes] = useState(false);
  const [folderName, setFolderName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // 暂停或完成后点"重新选择"，回到选择界面
  const [choosing, setChoosing] = useState(true);

  useEffect(() => void folder.current().then(setFolderName), [folder]);

  useEffect(() => {
    if (!open) return;
    setOnProfile(deps.onProfile());
    const id = setInterval(() => setOnProfile(deps.onProfile()), PATH_POLL_MS);
    return () => clearInterval(id);
  }, [open, deps]);

  const loadList = () => {
    setList('loading');
    void page.loadCollections().then((complete) => {
      setCollections(page.collections());
      setList(complete ? 'ready' : 'failed');
    });
  };
  const needList = open && onProfile && collections.length === 0;
  useEffect(() => {
    if (needList) loadList();
  }, [needList]);

  const state = runner.state();
  const busy = state.status === 'running' || state.status === 'waiting';

  // 出错信息直接给用户看：这里都是用户点击触发的操作
  const attempt = (action: () => Promise<void>) => () => {
    setError(null);
    action().catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  };

  const pick = attempt(async () => {
    if (await folder.pick()) setFolderName(await folder.current());
  });

  const start = attempt(async () => {
    const root = await folder.open();
    if (!root) {
      setError('没有获得写入文件夹的权限，请在浏览器弹出的提示里点"允许"，或重新选择文件夹');
      return;
    }
    await job.configure(createExportDir(root), { collections: collections.filter((c) => chosen.has(c.id)), upvotes });
    setChoosing(false);
    if (!(await runner.run('export'))) {
      setChoosing(true);
      setError('另一个知乎标签页正在导出');
    }
  });

  const resume = attempt(async () => {
    // 继续之前确认文件夹仍可写，授权提示只能在点击时弹出
    if (!(await folder.open())) {
      setError('没有获得写入文件夹的权限');
      return;
    }
    if (!(await runner.run('export'))) setError('另一个知乎标签页正在导出');
  });

  if (!choosing) {
    return (
      <div class="body">
        <Progress state={state} progress={job.progress()} />
        {error && <p class="notice warn">{error}</p>}
        <div class="actions">
          {busy && <button onClick={attempt(() => runner.pause())}>暂停</button>}
          {state.status === 'paused' && (
            <button class="primary" onClick={resume}>
              继续
            </button>
          )}
          {!busy && <button onClick={() => setChoosing(true)}>重新选择</button>}
        </div>
      </div>
    );
  }

  if (!onProfile) {
    return (
      <div class="body">
        <p>收藏和赞同记录只在你自己的主页上才会加载，需要先过去。</p>
        <button class="primary" onClick={deps.goToProfile}>
          前往我的主页
        </button>
      </div>
    );
  }

  const allChosen = collections.length > 0 && collections.every((c) => chosen.has(c.id));
  const toggle = (id: string) =>
    setChosen((before) => {
      const next = new Set(before);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const nothingChosen = chosen.size === 0 && !upvotes;

  return (
    <div class="body">
      <div class="folder">
        <span>
          保存到 <strong>{folderName ?? '还没选择文件夹'}</strong>
        </span>
        <button onClick={pick}>{folderName ? '更换' : '选择文件夹'}</button>
      </div>

      <label class="row upvotes">
        <input type="checkbox" checked={upvotes} onChange={() => setUpvotes(!upvotes)} />
        <span>我赞同过的内容</span>
      </label>
      {upvotes && <p class="hint">导出赞同时，页面会自己往下滚动，请让这个标签页留在前台。</p>}

      <div class="list">
        <label class="row all">
          <input type="checkbox" checked={allChosen} disabled={collections.length === 0} onChange={() => setChosen(new Set(allChosen ? [] : collections.map((c) => c.id)))} />
          <span>我的收藏夹</span>
          {collections.length > 0 && <small>{collections.length} 个</small>}
        </label>
        {collections.map((c) => (
          <label class="row" key={c.id}>
            <input type="checkbox" checked={chosen.has(c.id)} onChange={() => toggle(c.id)} />
            <span>{c.title}</span>
            <small>{c.count}</small>
          </label>
        ))}
        {list === 'loading' && <p class="hint">正在读取收藏夹…</p>}
        {list === 'ready' && collections.length === 0 && <p class="hint">还没有收藏夹</p>}
        {list === 'failed' && (
          <p class="hint">
            {collections.length > 0 ? '只读到一部分收藏夹。' : '没有读到收藏夹。'}
            <button class="link" onClick={loadList}>
              重试
            </button>
            ，仍不行就刷新页面。
          </p>
        )}
      </div>

      {error && <p class="notice warn">{error}</p>}
      <button class="primary" disabled={nothingChosen || folderName === null} onClick={start}>
        开始导出
      </button>
      <p class="hint">已经导出过的会自动跳过，不会覆盖或删除本地文件。</p>
    </div>
  );
}
