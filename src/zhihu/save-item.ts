import type { ExportDir } from './export-dir';
import type { MissingImage } from './export-index';
import { linkDestination, listImages, renderMarkdown } from './markdown';
import { safeName } from './names';
import type { ExportItem } from './types';

const CONCURRENCY = 8;
// 一步最多开始新下载这么久；加上单张超时，要短于租约和看门狗的时限
const STEP_BUDGET_MS = 5000;
const MAX_ATTEMPTS = 3;

export type FetchImage = (url: string) => Promise<Blob>;

export interface SaveResult {
  path: string;
  // 成功下载的图片数
  images: number;
  missing: MissingImage[];
  // 磁盘上已经有这一篇，没有改动
  existed: boolean;
}

export interface ItemSaver {
  // 做一小步（定位文件夹 / 下几秒图片 / 写正文）；全部完成时返回结果
  step(): Promise<SaveResult | null>;
  // 到目前为止成功下载的图片数
  downloaded(): number;
}

const EXTENSIONS: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg', 'image/avif': 'avif', 'image/bmp': 'bmp' };

const extensionOf = (blob: Blob, url: string) => EXTENSIONS[blob.type.split(';')[0]] ?? /\.(\w{3,4})(?:\?|$)/.exec(url)?.[1] ?? 'jpg';

// 按标题找能用的文件夹；index.md 最后才写，所以没有它的文件夹是上次没存完的，可以接着用
async function locate(dir: ExportDir, base: string[], item: ExportItem): Promise<{ path: string[]; existed: boolean }> {
  const parent = [...base, safeName(item.author.name)];
  const title = safeName(item.title);
  for (let n = 1; ; n++) {
    const path = [...parent, n === 1 ? title : `${title} (${n})`];
    const text = await dir.readText([...path, 'index.md']);
    if (text === null) return { path, existed: false };
    if (text.includes(`\nid: ${JSON.stringify(item.key)}\n`)) return { path, existed: true };
  }
}

export function createItemSaver(deps: { dir: ExportDir; base: string[]; item: ExportItem; fetchImage: FetchImage }): ItemSaver {
  const { dir, base, item, fetchImage } = deps;
  let path: string[] | null = null;
  let queue: (MissingImage & { attempts: number })[] = [];
  const missing: MissingImage[] = [];
  const files = new Map<string, string>();

  async function download(image: MissingImage & { attempts: number }) {
    let blob: Blob;
    try {
      blob = await fetchImage(image.url);
    } catch {
      // 只有下载失败才重试；写磁盘失败要抛出去让任务停下
      if (++image.attempts < MAX_ATTEMPTS) queue.push(image);
      else missing.push({ url: image.url, file: image.file });
      return;
    }
    const file = `${image.file}.${extensionOf(blob, image.url)}`;
    await dir.write([...path!, ...file.split('/')], blob);
    files.set(image.url, file);
  }

  return {
    async step() {
      if (path === null) {
        const found = await locate(dir, base, item);
        path = found.path;
        if (found.existed) return { path: path.join('/'), images: 0, missing: [], existed: true };
        queue = listImages(item.html).map((url, i) => ({ url, file: `images/${String(i + 1).padStart(3, '0')}`, attempts: 0 }));
        return null;
      }
      if (queue.length > 0) {
        const deadline = Date.now() + STEP_BUDGET_MS;
        const worker = async () => {
          for (let image = queue.shift(); image; image = Date.now() < deadline ? queue.shift() : undefined) await download(image);
        };
        // 等所有下载都结束再抛错，避免还有写入在后台继续
        const failed = (await Promise.allSettled(Array.from({ length: CONCURRENCY }, worker))).find((r) => r.status === 'rejected');
        if (failed) throw failed.reason;
        return null;
      }
      await dir.write([...path, 'index.md'], renderMarkdown(item, files));
      return { path: path.join('/'), images: files.size, missing: missing.sort((a, b) => a.file.localeCompare(b.file)), existed: false };
    },
    downloaded: () => files.size,
  };
}

// 补下之前失败的图片，并把正文里的网络地址换成本地路径
export async function fixMissingImage(dir: ExportDir, image: MissingImage & { path: string }, fetchImage: FetchImage): Promise<void> {
  const blob = await fetchImage(image.url);
  const base = image.path.split('/');
  const file = `${image.file}.${extensionOf(blob, image.url)}`;
  await dir.write([...base, ...file.split('/')], blob);
  const text = await dir.readText([...base, 'index.md']);
  if (text !== null) await dir.write([...base, 'index.md'], text.replaceAll(`](${linkDestination(image.url)})`, `](${file})`));
}
