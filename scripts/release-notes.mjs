// 输出当前版本（以 public/manifest.json 为准）的功能介绍，发版时用作 release 说明
import { readFileSync } from 'node:fs';
import { releaseNotes } from './changelog.ts';

const { version } = JSON.parse(readFileSync('public/manifest.json', 'utf8'));
try {
  console.log(releaseNotes(readFileSync('CHANGELOG.md', 'utf8'), version));
} catch (error) {
  console.error(process.env.GITHUB_ACTIONS ? `::error::${error.message}` : error.message);
  process.exit(1);
}
