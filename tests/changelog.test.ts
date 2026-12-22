import { it, expect } from 'vitest';
import { releaseNotes } from '../scripts/changelog';

const CHANGELOG = `# 更新日志

写给用户看的说明。

## 0.2.0

新版介绍。

### 新增

- 导出名单

## 0.1.0

第一个版本。

## 0.0.9
`;

it('取出对应版本的内容，包含小标题，不含版本标题和其他版本', () => {
  expect(releaseNotes(CHANGELOG, '0.2.0')).toBe('新版介绍。\n\n### 新增\n\n- 导出名单');
  expect(releaseNotes(CHANGELOG, '0.1.0')).toBe('第一个版本。');
});

it('最后一个版本取到文件末尾', () => {
  expect(releaseNotes('## 1.0.0\n\n- 甲\n- 乙\n', '1.0.0')).toBe('- 甲\n- 乙');
});

it('没有这个版本时报错，并指出版本号', () => {
  expect(() => releaseNotes(CHANGELOG, '0.3.0')).toThrow('0.3.0');
});

it('版本号必须完全一致，不会误用相近的版本', () => {
  expect(() => releaseNotes('## 0.1.01\n\n甲\n\n## 10.1.0\n\n乙\n\n## 0x1.0\n\n丙\n', '0.1.0')).toThrow('0.1.0');
});

it('版本标题下面没有内容时报错', () => {
  expect(() => releaseNotes(CHANGELOG, '0.0.9')).toThrow('0.0.9');
  expect(() => releaseNotes('## 2.0.0\n\n## 1.0.0\n\n甲\n', '2.0.0')).toThrow('2.0.0');
});
