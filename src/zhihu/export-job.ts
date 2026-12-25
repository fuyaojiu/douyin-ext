import type { Job, StepOutcome } from '../shared/types';
import { ApiError } from '../shared/api-error';
import type { ZhihuApi } from './api';
import { COPY } from './copy';
import type { ExportDir } from './export-dir';
import { loadIndex, type ExportIndex, type MissingImage, type Scope } from './export-index';
import type { PageData } from './page-data';
import { createItemSaver, fixMissingImage, type FetchImage, type ItemSaver } from './save-item';
import type { CollectionInfo, ExportItem } from './types';

const REQUEST_GAP_MS = 1000;
const SAVE_INDEX_EVERY = 10;
const FIX_BATCH = 6;

export interface ExportSelection { collections: CollectionInfo[]; upvotes: boolean }

export interface ExportProgress {
  status: 'idle' | 'running' | 'paused' | 'done';
  // 正在处理的收藏夹或"赞同"
  current: string | null;
  saved: number;
  // 之前已导出，这次跳过
  skipped: number;
  images: number;
  missingImages: number;
  // 已删除、不可见或不支持的内容
  unavailable: number;
  // 导出赞同时标签页被切到后台，页面不会继续加载
  needsForeground: boolean;
}

export interface ExportJob extends Job {
  // 开始一次新的导出前调用；之后 prepare 会从头读取导出记录
  configure(dir: ExportDir, selection: ExportSelection): Promise<void>;
  progress(): ExportProgress;
}

type Next = { kind: 'item'; item: ExportItem } | { kind: 'more' } | { kind: 'end' } | { kind: 'hidden' } | { kind: 'stalled' };

interface Source {
  label: string;
  scope: Scope;
  base: string[];
  next(): Promise<Next>;
  finish(): void;
}

const initial = (): ExportProgress => ({ status: 'idle', current: null, saved: 0, skipped: 0, images: 0, missingImages: 0, unavailable: 0, needsForeground: false });

export function createExportJob(deps: {
  api: Pick<ZhihuApi, 'fetchItems'>;
  page: Pick<PageData, 'upvote' | 'loadUpvotes'>;
  fetchImage: FetchImage;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
}): ExportJob {
  const { api, page, fetchImage } = deps;
  const listeners = new Set<() => void>();
  let progress = initial();
  let target: { dir: ExportDir; selection: ExportSelection } | null = null;
  let index: ExportIndex | null = null;
  let sources: Source[] = [];
  let toFix: (MissingImage & { path: string })[] = [];
  // imagesBefore：开始存这一篇之前的图片总数
  let saving: { item: ExportItem; source: Source; saver: ItemSaver; imagesBefore: number } | null = null;
  let unsavedRecords = 0;
  let lastRequestAt = -Infinity;
  let inFlight: Promise<StepOutcome> | null = null;

  function update(patch: Partial<ExportProgress>) {
    progress = { ...progress, ...patch };
    for (const fn of listeners) fn();
  }

  async function saveIndex() {
    await index!.save();
    unsavedRecords = 0;
  }

  function collectionSource(collection: CollectionInfo): Source {
    const buffer: ExportItem[] = [];
    let offset = 0;
    let ended = false;
    let received = 0;
    let total = 0;
    return {
      label: collection.title,
      scope: `collection:${collection.id}`,
      base: ['收藏', index!.collectionDir(collection)],
      async next() {
        const item = buffer.shift();
        if (item) return { kind: 'item', item };
        if (ended) return { kind: 'end' };
        const wait = lastRequestAt + REQUEST_GAP_MS - deps.now();
        if (wait > 0) await deps.sleep(wait);
        lastRequestAt = deps.now();
        const res = await api.fetchItems(collection.id, offset);
        const usable = res.items.filter((i) => i !== null);
        buffer.push(...usable);
        received += usable.length;
        total = res.total;
        offset = res.nextOffset;
        ended = res.isEnd;
        return { kind: 'more' };
      },
      finish: () => update({ unavailable: progress.unavailable + Math.max(0, total - received) }),
    };
  }

  function upvoteSource(): Source {
    // 上次完整导出到的时间点：再往前的都导出过了
    const through = index!.upvotesThrough();
    let position = 0;
    let newest = through;
    return {
      label: '赞同',
      scope: 'upvotes',
      base: ['赞同'],
      async next() {
        for (;;) {
          const entry = page.upvote(position);
          if (!entry) {
            const kind = await page.loadUpvotes();
            return { kind };
          }
          if (!entry.sticky && through !== null && entry.time <= through) return { kind: 'end' };
          position++;
          newest = Math.max(newest ?? 0, entry.time);
          if (entry.item) return { kind: 'item', item: entry.item };
          update({ unavailable: progress.unavailable + 1 });
        }
      },
      // 只有翻到底或翻到上次的位置才会走到这里；中途停下不记，否则更早的会被漏掉
      finish() {
        if (newest !== null) index!.setUpvotesThrough(newest);
      },
    };
  }

  const startSaving = (item: ExportItem, source: Source, imagesBefore = progress.images) => {
    saving = { item, source, imagesBefore, saver: createItemSaver({ dir: target!.dir, base: source.base, item, fetchImage }) };
  };

  async function fixImages(): Promise<void> {
    const batch = toFix.splice(0, FIX_BATCH);
    const results = await Promise.allSettled(batch.map((image) => fetchImage(image.url).then((blob) => ({ image, blob }))));
    // 同一篇的多张图要改同一个 index.md，所以逐张写
    for (const r of results) {
      if (r.status === 'rejected') continue;
      const { image, blob } = r.value;
      await fixMissingImage(target!.dir, image, async () => blob);
      index!.imageFixed(image);
      update({ images: progress.images + 1, missingImages: progress.missingImages - 1 });
    }
    await saveIndex();
  }

  async function continueSaving(): Promise<void> {
    const { item, source, saver, imagesBefore } = saving!;
    let result;
    try {
      result = await saver.step();
    } catch (e) {
      // 写磁盘失败：这一篇下次从头存，免得缺图
      startSaving(item, source, imagesBefore);
      throw e;
    }
    const images = imagesBefore + saver.downloaded();
    if (images !== progress.images) update({ images });
    if (!result) return;
    saving = null;
    index!.add(source.scope, item.key, result.path, result.missing);
    update({
      saved: progress.saved + (result.existed ? 0 : 1),
      skipped: progress.skipped + (result.existed ? 1 : 0),
      missingImages: progress.missingImages + result.missing.length,
    });
    if (++unsavedRecords >= SAVE_INDEX_EVERY) await saveIndex();
  }

  async function advance(): Promise<StepOutcome> {
    if (toFix.length > 0) {
      await fixImages();
      return { kind: 'continue' };
    }
    if (saving) {
      await continueSaving();
      return { kind: 'continue' };
    }
    const source = sources[0];
    if (!source) {
      await saveIndex();
      update({ status: 'done', current: null });
      return { kind: 'done' };
    }
    if (progress.current !== source.label) update({ current: source.label });
    for (;;) {
      const next = await source.next();
      if (progress.needsForeground !== (next.kind === 'hidden')) update({ needsForeground: next.kind === 'hidden' });
      switch (next.kind) {
        case 'item':
          if (index!.has(source.scope, next.item.key)) {
            update({ skipped: progress.skipped + 1 });
            continue;
          }
          startSaving(next.item, source);
          return { kind: 'continue' };
        case 'end':
          source.finish();
          sources.shift();
          await saveIndex();
          return { kind: 'continue' };
        case 'stalled':
          return { kind: 'retry' };
        case 'more':
        case 'hidden':
          return { kind: 'continue' };
      }
    }
  }

  async function guarded(): Promise<StepOutcome> {
    try {
      return await advance();
    } catch (e) {
      if (e instanceof ApiError) return e.kind === 'not_logged_in' ? { kind: 'fatal', message: COPY.notLoggedIn } : { kind: 'retry' };
      if (e instanceof DOMException) {
        if (e.name === 'NotAllowedError') return { kind: 'fatal', message: COPY.folderDenied };
        if (e.name === 'NotFoundError') return { kind: 'fatal', message: COPY.folderGone };
        if (e.name === 'QuotaExceededError') return { kind: 'fatal', message: COPY.diskFull };
      }
      throw e;
    }
  }

  return {
    async configure(dir, selection) {
      // 上一次导出刚暂停时可能还有一步没做完
      if (inFlight) await inFlight.catch(() => {});
      target = { dir, selection };
      index = null;
      sources = [];
      toFix = [];
      saving = null;
      progress = initial();
    },
    async prepare() {
      if (!target) throw new Error('not configured');
      if (!index) {
        index = await loadIndex(target.dir);
        toFix = index.missingImages();
        sources = [...target.selection.collections.map(collectionSource), ...(target.selection.upvotes ? [upvoteSource()] : [])];
        update({ missingImages: toFix.length });
      }
      update({ status: 'running' });
    },
    // 暂停后立刻继续、或看门狗重发 tick 时，上一步可能还没结束：等它做完，不同时跑两步
    async step() {
      if (inFlight) {
        await inFlight.catch(() => {});
        return { kind: 'continue' };
      }
      inFlight = guarded();
      try {
        return await inFlight;
      } finally {
        inFlight = null;
      }
    },
    async pause() {
      if (progress.status === 'running') update({ status: 'paused', needsForeground: false });
      // 文件夹不可写时存不上也没关系：下次会按 index.md 里的 id 认出已存过的内容
      await index?.save().catch(() => {});
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    progress: () => progress,
  };
}
