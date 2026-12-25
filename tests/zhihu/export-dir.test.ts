import { it, expect } from 'vitest';
import { createExportDir, exportRoot } from '../../src/zhihu/export-dir';
import { createMemoryDir } from './memory-dir';

it('写入时自动建好各级文件夹，能读回来', async () => {
  const mem = createMemoryDir();
  const dir = createExportDir(mem.handle);
  await dir.write(['收藏', '菜谱', 'index.md'], '内容');
  expect(mem.files()).toEqual(['收藏/菜谱/index.md']);
  expect(await dir.readText(['收藏', '菜谱', 'index.md'])).toBe('内容');
});

it('文件或上级文件夹不存在时返回 null', async () => {
  const dir = createExportDir(createMemoryDir().handle);
  expect(await dir.readText(['没有', 'index.md'])).toBeNull();
});

it('在用户选的文件夹里建"知乎导出"；选的就是它时不再套一层', async () => {
  const mem = createMemoryDir('文稿');
  expect((await exportRoot(mem.handle)).name).toBe('知乎导出');
  const chosen = createMemoryDir('知乎导出').handle;
  expect(await exportRoot(chosen)).toBe(chosen);
});
