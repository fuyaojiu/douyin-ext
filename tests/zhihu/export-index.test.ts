import { beforeEach, it, expect } from 'vitest';
import { createExportDir, type ExportDir } from '../../src/zhihu/export-dir';
import { loadIndex } from '../../src/zhihu/export-index';
import { createMemoryDir } from './memory-dir';

let mem: ReturnType<typeof createMemoryDir>;
let dir: ExportDir;
beforeEach(() => {
  mem = createMemoryDir();
  dir = createExportDir(mem.handle);
});

it('记录保存后，重新读取仍然知道哪些导出过', async () => {
  const a = await loadIndex(dir);
  expect(a.has('upvotes', 'answer:1')).toBe(false);
  a.add('upvotes', 'answer:1', '赞同/林溪/锅', []);
  a.setUpvotesThrough(1735689600);
  await a.save();

  const b = await loadIndex(dir);
  expect(b.has('upvotes', 'answer:1')).toBe(true);
  expect(b.has('collection:5', 'answer:1')).toBe(false);
  expect(b.upvotesThrough()).toBe(1735689600);
});

it('收藏夹重名时加编号；同一个收藏夹改名后仍用原来的文件夹', async () => {
  const a = await loadIndex(dir);
  expect(a.collectionDir({ id: '1', title: '菜谱', count: 0 })).toBe('菜谱');
  expect(a.collectionDir({ id: '2', title: '菜谱', count: 0 })).toBe('菜谱 (2)');
  await a.save();
  const b = await loadIndex(dir);
  expect(b.collectionDir({ id: '1', title: '家常菜', count: 0 })).toBe('菜谱');
});

it('记录文件损坏时当作没有记录', async () => {
  await dir.write(['_导出记录.json'], '{坏的');
  expect((await loadIndex(dir)).has('upvotes', 'answer:1')).toBe(false);
});

it('待补图片：补好一张就去掉一张', async () => {
  const a = await loadIndex(dir);
  a.add('upvotes', 'answer:1', '赞同/林溪/锅', [{ url: 'https://p/1.jpg', file: 'images/001' }, { url: 'https://p/2.jpg', file: 'images/002' }]);
  a.imageFixed({ path: '赞同/林溪/锅', url: 'https://p/1.jpg', file: 'images/001' });
  await a.save();
  expect((await loadIndex(dir)).missingImages()).toEqual([{ path: '赞同/林溪/锅', url: 'https://p/2.jpg', file: 'images/002' }]);
});
