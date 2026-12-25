// 每个入口各自打成一个 IIFE 文件：MV3 的 content script 不能是 ES module
import { build } from 'vite';
import { cpSync } from 'node:fs';

const entries = [
  { name: 'page-api', entry: 'src/page/index.ts' },
  { name: 'content', entry: 'src/content/index.tsx' },
  { name: 'zhihu-page', entry: 'src/zhihu/page/index.ts' },
  { name: 'zhihu-content', entry: 'src/zhihu/index.tsx' },
  { name: 'background', entry: 'src/background/index.ts' },
];

for (const [i, { name, entry }] of entries.entries()) {
  await build({
    configFile: false,
    logLevel: 'warn',
    publicDir: false,
    oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
    define: { 'process.env.NODE_ENV': '"production"' },
    build: {
      outDir: 'dist',
      emptyOutDir: i === 0,
      minify: false,
      lib: { entry, formats: ['iife'], name: `dyfm_${name.replaceAll('-', '_')}`, fileName: () => `${name}.js` },
    },
  });
}
cpSync('public/manifest.json', 'dist/manifest.json');
console.log('built dist/');
