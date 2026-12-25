// @vitest-environment jsdom
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { createExportDir, type ExportDir } from '../../src/zhihu/export-dir';
import { parseItem } from '../../src/zhihu/parse';
import { createItemSaver, fixMissingImage, type SaveResult } from '../../src/zhihu/save-item';
import type { ExportItem } from '../../src/zhihu/types';
import { rawAnswer } from './fixtures';
import { createMemoryDir } from './memory-dir';

let mem: ReturnType<typeof createMemoryDir>;
let dir: ExportDir;
beforeEach(() => {
  mem = createMemoryDir();
  dir = createExportDir(mem.handle);
});

const img = (n: number) => `https://pic1.zhimg.com/v2-${n}_r.jpg`;
const answer = (id: string, images: number, over: Record<string, unknown> = {}) =>
  parseItem(rawAnswer({ id, content: Array.from({ length: images }, (_, i) => `<figure><img data-original="${img(i + 1)}"/></figure>`).join('') + '<p>文</p>', ...over }))!;
const ok = (type = 'image/jpeg') => vi.fn(async (url: string) => new Blob([`data of ${url}`], { type }));

async function save(item: ExportItem, fetchImage: (url: string) => Promise<Blob>, base = ['赞同']): Promise<SaveResult> {
  const saver = createItemSaver({ dir, base, item, fetchImage });
  for (let i = 0; i < 100; i++) {
    const result = await saver.step();
    if (result) return result;
  }
  throw new Error('never finished');
}

it('按 作者/标题 存放，图片编号，正文指向本地图片', async () => {
  const result = await save(answer('1', 2), ok());
  expect(result).toEqual({ path: '赞同/林溪/怎样挑一口好锅？', images: 2, missing: [], existed: false });
  expect(mem.files()).toEqual(['赞同/林溪/怎样挑一口好锅？/images/001.jpg', '赞同/林溪/怎样挑一口好锅？/images/002.jpg', '赞同/林溪/怎样挑一口好锅？/index.md']);
  expect(await mem.read('赞同/林溪/怎样挑一口好锅？/images/002.jpg')).toBe(`data of ${img(2)}`);
  expect(await mem.read('赞同/林溪/怎样挑一口好锅？/index.md')).toContain('![](images/001.jpg)\n\n![](images/002.jpg)');
});

it('扩展名以实际返回的图片类型为准', async () => {
  await save(answer('1', 1), ok('image/webp'));
  expect(mem.files()[0]).toBe('赞同/林溪/怎样挑一口好锅？/images/001.webp');
});

it('同一目录下标题重复时加编号，不覆盖', async () => {
  await save(answer('1', 0), ok());
  const second = await save(answer('2', 0), ok());
  expect(second.path).toBe('赞同/林溪/怎样挑一口好锅？ (2)');
  expect(await mem.read('赞同/林溪/怎样挑一口好锅？/index.md')).toContain('answer:1');
});

it('同一篇已经在磁盘上时不重新下载，也不改动', async () => {
  await save(answer('1', 1), ok());
  await dir.write(['赞同', '林溪', '怎样挑一口好锅？', 'index.md'], '---\nid: "answer:1"\n---\n我加的笔记');
  const fetchImage = ok();
  expect(await save(answer('1', 1), fetchImage)).toMatchObject({ existed: true, path: '赞同/林溪/怎样挑一口好锅？' });
  expect(fetchImage).not.toHaveBeenCalled();
  expect(await mem.read('赞同/林溪/怎样挑一口好锅？/index.md')).toContain('我加的笔记');
});

it('上次只下了图、没写完正文的，接着用同一个文件夹', async () => {
  await dir.write(['赞同', '林溪', '怎样挑一口好锅？', 'images', '001.jpg'], '半截');
  expect((await save(answer('1', 1), ok())).path).toBe('赞同/林溪/怎样挑一口好锅？');
});

it('图片偶尔失败会重试；一直失败的保留网络地址并报告', async () => {
  let flaky = 0;
  const fetchImage = vi.fn(async (url: string) => {
    if (url === img(1) && flaky++ === 0) throw new Error('timeout');
    if (url === img(2)) throw new Error('404');
    return new Blob(['x'], { type: 'image/png' });
  });
  const result = await save(answer('1', 3), fetchImage);
  expect(result).toMatchObject({ images: 2, missing: [{ url: img(2), file: 'images/002' }] });
  expect(await mem.read(`${result.path}/index.md`)).toContain(`![](images/001.png)\n\n![](${img(2)})\n\n![](images/003.png)`);
});

describe('图片很多或很慢时', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const after = (ms: number) => new Promise((r) => setTimeout(r, ms));

  it('一步最多持续几秒，没下完的留给下一步，这样中途可以停', async () => {
    const saver = createItemSaver({ dir, base: ['赞同'], item: answer('1', 100), fetchImage: async () => (await after(1000), new Blob(['x'], { type: 'image/jpeg' })) });
    await saver.step();
    let finished = false;
    const step = saver.step().then((r) => { finished = true; return r; });
    await vi.advanceTimersByTimeAsync(10000);
    expect(finished).toBe(true);
    expect(await step).toBeNull();
    expect(saver.downloaded()).toBeGreaterThan(0);
    expect(saver.downloaded()).toBeLessThan(100);
  });

  it('一张特别慢的图不耽误其他图', async () => {
    const saver = createItemSaver({ dir, base: ['赞同'], item: answer('1', 20), fetchImage: async (url) => (await after(url === img(1) ? 4000 : 100), new Blob(['x'], { type: 'image/jpeg' })) });
    await saver.step();
    const step = saver.step();
    await vi.advanceTimersByTimeAsync(1000);
    expect(saver.downloaded()).toBe(19);
    await vi.advanceTimersByTimeAsync(4000);
    await step;
  });
});

it('补图：下载成功后写入文件，并把正文里的网络地址换成本地路径', async () => {
  const failing = vi.fn(async () => Promise.reject(new Error('offline')));
  const { path, missing } = await save(answer('1', 1), failing);
  await fixMissingImage(dir, { path, ...missing[0] }, ok('image/gif'));
  expect(await mem.read(`${path}/index.md`)).toContain('![](images/001.gif)');
  expect(await mem.read(`${path}/images/001.gif`)).toBe(`data of ${img(1)}`);
});

it('磁盘写入失败时抛错，不当成已保存', async () => {
  mem.failWritesWith(new DOMException('disk full', 'QuotaExceededError'));
  await expect(save(answer('1', 1), ok())).rejects.toThrow('disk full');
});
