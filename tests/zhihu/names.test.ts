import { it, expect } from 'vitest';
import { safeName } from '../../src/zhihu/names';

it('去掉文件名不允许的字符', () => {
  expect(safeName('A/B 测试：什么是 "好"?')).toBe('A B 测试：什么是 好');
  expect(safeName('a\\b|c<d>e*f:g')).toBe('a b c d e f g');
  expect(safeName('一行\n两行\t三')).toBe('一行 两行 三');
});

it('去掉开头和结尾的点、空格：开头的点会变成隐藏文件夹，结尾的点浏览器不接受', () => {
  expect(safeName('  .NET 入门... ')).toBe('NET 入门');
});

it('太长时截断，不切坏 emoji，末尾不留空格', () => {
  expect(safeName('字'.repeat(200))).toBe('字'.repeat(60));
  expect(safeName('字'.repeat(59) + '😀😀')).toBe('字'.repeat(59) + '😀');
  expect(safeName('字'.repeat(59) + ' 后面')).toBe('字'.repeat(59));
});

it('清洗后为空时用占位名', () => {
  expect(safeName('???')).toBe('未命名');
  expect(safeName('')).toBe('未命名');
});

it('避开系统保留名和浏览器拒绝的后缀', () => {
  expect(safeName('CON')).toBe('CON_');
  expect(safeName('如何使用 app.local')).toBe('如何使用 app.local_');
});
