import type { ExportDir } from './export-dir';
import { safeName } from './names';
import type { CollectionInfo } from './types';

// 导出记录存在导出目录里：换一个文件夹就是一份全新的导出
export const INDEX_FILE = '_导出记录.json';

export type Scope = 'upvotes' | `collection:${string}`;
// file 不带扩展名：下载成功后才知道图片类型
export interface MissingImage { url: string; file: string }

interface IndexData {
  version: 1;
  说明: string;
  // 收藏夹 id → 文件夹名
  collections: Record<string, string>;
  // 范围 → 内容 key → 文件夹路径
  items: Record<string, Record<string, string>>;
  // 赞同记录已完整导出到哪个时间点（秒）
  upvotesThrough: number | null;
  // 文件夹路径 → 没下载到的图片
  missingImages: Record<string, MissingImage[]>;
}

export interface ExportIndex {
  has(scope: Scope, key: string): boolean;
  add(scope: Scope, key: string, path: string, missing: MissingImage[]): void;
  collectionDir(collection: CollectionInfo): string;
  upvotesThrough(): number | null;
  setUpvotesThrough(time: number): void;
  missingImages(): (MissingImage & { path: string })[];
  imageFixed(image: MissingImage & { path: string }): void;
  save(): Promise<void>;
}

const empty = (): IndexData => ({ version: 1, 说明: '插件用它判断哪些内容已经导出过，请不要删除', collections: {}, items: {}, upvotesThrough: null, missingImages: {} });

function parse(text: string | null): IndexData {
  if (text === null) return empty();
  try {
    const data = JSON.parse(text) as Partial<IndexData> | null;
    // 损坏时从头记：save-item 会按 index.md 里的 id 认出已存过的内容
    return data?.version === 1 ? { ...empty(), ...data } : empty();
  } catch {
    return empty();
  }
}

export async function loadIndex(dir: ExportDir): Promise<ExportIndex> {
  const data = parse(await dir.readText([INDEX_FILE]));

  return {
    has: (scope, key) => data.items[scope]?.[key] !== undefined,
    add(scope, key, path, missing) {
      (data.items[scope] ??= {})[key] = path;
      if (missing.length > 0) data.missingImages[path] = missing;
    },
    collectionDir({ id, title }) {
      const known = data.collections[id];
      if (known !== undefined) return known;
      const taken = new Set(Object.values(data.collections).map((n) => n.toLowerCase()));
      const base = safeName(title);
      let name = base;
      for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} (${n})`;
      data.collections[id] = name;
      return name;
    },
    upvotesThrough: () => data.upvotesThrough,
    setUpvotesThrough(time) {
      data.upvotesThrough = time;
    },
    missingImages: () => Object.entries(data.missingImages).flatMap(([path, images]) => images.map((i) => ({ path, ...i }))),
    imageFixed({ path, url }) {
      const rest = (data.missingImages[path] ?? []).filter((i) => i.url !== url);
      if (rest.length > 0) data.missingImages[path] = rest;
      else delete data.missingImages[path];
    },
    save: () => dir.write([INDEX_FILE], JSON.stringify(data, null, 1)),
  };
}
