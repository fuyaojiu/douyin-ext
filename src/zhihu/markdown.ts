// 知乎正文 HTML → Markdown。标签集合以 2026-12-24 实测为准（设计文档 §3）
import { formatDate } from './dates';
import type { ExportItem, ItemKind } from './types';

const ORIGIN = 'https://www.zhihu.com';
const KIND_LABEL: Record<ItemKind, string> = { answer: '回答', article: '文章', pin: '想法', zvideo: '视频' };
const BLOCK_TAGS = new Set(['P', 'DIV', 'SECTION', 'ARTICLE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'UL', 'OL', 'LI', 'PRE', 'HR', 'FIGURE', 'TABLE']);

interface Context {
  // 收到图片地址，返回写进 Markdown 的地址
  image(url: string): string;
  footnotes: Map<string, string>;
}

// ---------- 地址 ----------

function resolveLink(href: string | null): string | null {
  if (!href) return null;
  try {
    const url = new URL(href, ORIGIN);
    const target = url.hostname === 'link.zhihu.com' ? url.searchParams.get('target') : null;
    const final = target ?? url.href;
    return /^(https?|mailto):/i.test(final) ? final : null;
  } catch {
    return null;
  }
}

function imageUrl(img: Element): string | null {
  for (const name of ['data-original', 'data-actualsrc', 'src']) {
    const value = img.getAttribute(name)?.trim();
    if (!value) continue;
    const url = value.startsWith('//') ? `https:${value}` : value.replace(/^http:/i, 'https:');
    if (url.startsWith('https:')) return url;
  }
  return null;
}

export const linkDestination = (url: string) => (/[\s()<>]/.test(url) ? `<${url.replace(/</g, '%3C').replace(/>/g, '%3E')}>` : url);

// ---------- 行内 ----------
// 行内结果里 "\n" 只来自 <br>：源码里的换行都已折叠成空格

const escapeText = (s: string) =>
  s
    .replace(/[\\`*[\]<>$]/g, '\\$&')
    .replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, '\\_')
    .replace(/~~/g, '\\~~');

const collapse = (s: string) => s.replace(/\u200b/g, '').replace(/[ \t\r\n\f\u00a0]+/g, ' ');

function inlineCode(text: string): string {
  if (text === '') return '';
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((m) => m.length));
  const fence = '`'.repeat(longest + 1);
  const pad = longest > 0 ? ' ' : '';
  return fence + pad + text + pad + fence;
}

// 强调标记紧挨着标点、外侧又是文字时，Markdown 不认（中文里很常见），所以把两端标点移到标记外面
const EDGE = String.raw`(?:\\[^\p{L}\p{N}\s]|[\p{P}\s])*`;
const EDGES_WITH_PUNCTUATION = new RegExp(`^(${EDGE})([\\s\\S]*?)(${EDGE})$`, 'u');
const EDGES_WITH_SPACE = /^(\s*)([\s\S]*?)(\s*)$/;

const BRACKETS = [['(', ')'], ['[', ']'], ['（', '）'], ['【', '】'], ['《', '》'], ['「', '」'], ['『', '』'], ['“', '”'], ['‘', '’']];
const balanced = (s: string) => BRACKETS.every(([open, close]) => s.split(open).length === s.split(close).length);

function emphasize(el: Element, marker: '**' | '*', ctx: Context): string {
  const tag = marker === '**' ? 'strong' : 'em';
  const pattern = el.children.length === 0 ? EDGES_WITH_PUNCTUATION : EDGES_WITH_SPACE;
  return inlineOf(el.childNodes, ctx)
    .split(/(\n+)/)
    .map((line) => {
      if (line.startsWith('\n')) return line;
      const [, before, core, after] = pattern.exec(line)!;
      if (core === '') return before + after;
      if (balanced(core)) return before + marker + core + marker + after;
      // 移走标点会拆散一对括号，改用 HTML 标签，它不受紧挨标点的限制
      const [, space, whole, trailing] = EDGES_WITH_SPACE.exec(line)!;
      return `${space}<${tag}>${whole}</${tag}>${trailing}`;
    })
    .join('');
}

function link(el: Element, ctx: Context): string {
  const text = inlineOf(el.childNodes, ctx).replace(/\n+/g, ' ').trim();
  const url = resolveLink(el.getAttribute('href'));
  if (!url || text === '') return text;
  const plain = (el.textContent ?? '').trim();
  if (plain === url || `https://${plain}` === url || `http://${plain}` === url) return `<${url}>`;
  return `[${text}](${linkDestination(url)})`;
}

function footnote(el: Element, ctx: Context): string {
  const number = el.getAttribute('data-numero') ?? String(ctx.footnotes.size + 1);
  const url = resolveLink(el.getAttribute('data-url'));
  ctx.footnotes.set(number, [escapeText(collapse(el.getAttribute('data-text') ?? '').trim()), url && `<${url}>`].filter(Boolean).join(' '));
  return `[^${number}]`;
}

function image(img: Element, ctx: Context, alt = img.getAttribute('data-caption') ?? ''): string {
  if (img.hasAttribute('eeimg')) {
    const tex = (img.getAttribute('alt') ?? '').trim();
    // 知乎用结尾的 \\ 表示独占一行的公式
    return tex.endsWith('\\\\') ? `$$${tex.slice(0, -2).trim()}$$` : `$${tex}$`;
  }
  const url = imageUrl(img);
  return url ? `![${escapeText(collapse(alt).trim())}](${linkDestination(ctx.image(url))})` : '';
}

// <noscript> 里是同一张图的备份；旁边的懒加载 <img> 可用时跳过
const isBackup = (el: Element) => el.tagName === 'NOSCRIPT' && [...(el.parentElement?.children ?? [])].some((s) => s.tagName === 'IMG' && imageUrl(s) !== null);

function inlineOf(nodes: Iterable<Node>, ctx: Context): string {
  let out = '';
  for (const node of nodes) {
    if (node.nodeType === 3) {
      out += escapeText(collapse((node as Text).data));
      continue;
    }
    if (node.nodeType !== 1) continue;
    const el = node as Element;
    switch (el.tagName) {
      case 'BR':
        out += '\n';
        break;
      case 'B':
      case 'STRONG':
        out += emphasize(el, '**', ctx);
        break;
      case 'I':
      case 'EM':
        out += emphasize(el, '*', ctx);
        break;
      case 'U': {
        const text = inlineOf(el.childNodes, ctx);
        out += text.trim() === '' ? text : `<u>${text}</u>`;
        break;
      }
      case 'CODE':
        out += inlineCode(el.textContent ?? '');
        break;
      case 'A':
        out += link(el, ctx);
        break;
      case 'IMG':
        out += image(el, ctx);
        break;
      case 'SUP':
        out += el.hasAttribute('data-text') ? footnote(el, ctx) : inlineOf(el.childNodes, ctx);
        break;
      case 'SCRIPT':
      case 'STYLE':
        break;
      default:
        if (!isBackup(el)) out += inlineOf(el.childNodes, ctx);
    }
  }
  return out;
}

// 行首会被当成标题、列表、分割线的写法加上转义
const escapeLineStart = (line: string) =>
  line
    .replace(/^(#{1,6})(?=\s|$)/, '\\$1')
    .replace(/^([-+])(?=\s|$)/, '\\$1')
    .replace(/^(\d+)([.)])(?=\s|$)/, '$1\\$2')
    .replace(/^(-{2,}|={2,})$/, '\\$1');

const paragraphs = (inline: string): string[] =>
  inline
    .replace(/ *\n */g, '\n')
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter((p) => p !== '')
    .map((p) => p.split('\n').map(escapeLineStart).join('  \n'));

// ---------- 块级 ----------

const isVideo = (el: Element) => el.tagName === 'A' && el.classList.contains('video-box');
const isBlock = (node: Node): node is Element => node.nodeType === 1 && (BLOCK_TAGS.has((node as Element).tagName) || isVideo(node as Element));

function blocksOf(parent: Element, ctx: Context): string[] {
  const out: string[] = [];
  let run: Node[] = [];
  const flush = () => {
    out.push(...paragraphs(inlineOf(run, ctx)));
    run = [];
  };
  for (const node of parent.childNodes) {
    if (!isBlock(node)) {
      run.push(node);
      continue;
    }
    flush();
    out.push(...block(node, ctx).filter((b) => b !== ''));
  }
  flush();
  return out;
}

function block(el: Element, ctx: Context): string[] {
  if (isVideo(el)) return video(el, ctx);
  switch (el.tagName) {
    case 'H1':
    case 'H2':
    case 'H3':
    case 'H4':
    case 'H5':
    case 'H6': {
      const text = inlineOf(el.childNodes, ctx).replace(/\n+/g, ' ').trim();
      return text === '' ? [] : [`${'#'.repeat(Number(el.tagName[1]))} ${text}`];
    }
    case 'HR':
      return ['---'];
    case 'BLOCKQUOTE': {
      const inner = blocksOf(el, ctx).join('\n\n');
      return inner === '' ? [] : [inner.split('\n').map((l) => (l === '' ? '>' : `> ${l}`)).join('\n')];
    }
    case 'UL':
    case 'OL':
      return [list(el, ctx)];
    case 'PRE':
      return [codeBlock(el)];
    case 'FIGURE':
      return figure(el, ctx);
    case 'TABLE':
      return [table(el, ctx)];
    default:
      return blocksOf(el, ctx);
  }
}

function list(el: Element, ctx: Context): string {
  const ordered = el.tagName === 'OL';
  let number = Number(el.getAttribute('start') ?? 1) || 1;
  const items: string[] = [];
  for (const child of el.children) {
    const nested = child.tagName === 'UL' || child.tagName === 'OL';
    const marker = ordered ? `${number}. ` : '- ';
    const indent = ' '.repeat(marker.length);
    if (nested && items.length > 0) {
      // 不规范但常见：子列表直接写在 <ul> 下，归到上一项
      const previous = ordered ? ' '.repeat(`${number - 1}. `.length) : indent;
      items[items.length - 1] += `\n${list(child, ctx).replace(/^(?=.)/gm, previous)}`;
      continue;
    }
    let text = '';
    const parts = nested ? [{ text: list(child, ctx), list: true }] : listItemParts(child, ctx);
    for (const p of parts) text += text === '' ? p.text : (p.list ? '\n' : '\n\n') + p.text;
    items.push(marker + text.replace(/\n(?=.)/g, `\n${indent}`));
    number++;
  }
  return items.join('\n');
}

function listItemParts(li: Element, ctx: Context): { text: string; list: boolean }[] {
  const parts: { text: string; list: boolean }[] = [];
  let run = li.ownerDocument.createElement('div');
  const flush = () => {
    parts.push(...blocksOf(run, ctx).map((text) => ({ text, list: false })));
    run = li.ownerDocument.createElement('div');
  };
  for (const node of [...li.childNodes]) {
    const tag = node.nodeType === 1 ? (node as Element).tagName : '';
    if (tag === 'UL' || tag === 'OL') {
      flush();
      parts.push({ text: list(node as Element, ctx), list: true });
    } else {
      run.append(node.cloneNode(true));
    }
  }
  flush();
  return parts;
}

function codeBlock(pre: Element): string {
  const code = pre.querySelector('code') ?? pre;
  const language = /(?:^|\s)language-(\S+)/.exec(code.getAttribute('class') ?? '')?.[1] ?? '';
  const text = (code.textContent ?? '').replace(/\n+$/, '');
  const longest = Math.max(2, ...(text.match(/`{3,}/g) ?? []).map((m) => m.length));
  const fence = '`'.repeat(longest + 1);
  return `${fence}${language === 'text' ? '' : language}\n${text}\n${fence}`;
}

function figure(el: Element, ctx: Context): string[] {
  const caption = collapse(el.querySelector('figcaption')?.textContent ?? '').trim();
  const out: string[] = [];
  const seen = new Set<string>();
  for (const child of el.querySelectorAll('img, a.video-box')) {
    if (isVideo(child)) {
      out.push(...video(child, ctx));
      continue;
    }
    const url = imageUrl(child);
    const backup = child.closest('noscript');
    if (child.closest('a.video-box') || (backup && isBackup(backup)) || !url || seen.has(url)) continue;
    seen.add(url);
    out.push(image(child, ctx, caption || undefined));
  }
  if (caption && out.length > 0) out.push(`*${escapeText(caption)}*`);
  return out;
}

function video(el: Element, ctx: Context): string[] {
  const url = resolveLink(el.getAttribute('href'));
  const poster = el.getAttribute('data-poster') || el.querySelector('img')?.getAttribute('src');
  const title = collapse(el.getAttribute('data-name') ?? '').trim();
  return [
    poster ? `![视频封面](${linkDestination(ctx.image(poster.replace(/^http:/i, 'https:')))})` : '',
    url ? `[▶ ${title ? escapeText(title) : '观看视频'}](${linkDestination(url)})` : '',
  ].filter((s) => s !== '');
}

function table(el: Element, ctx: Context): string {
  const rows = [...el.querySelectorAll('tr')].map((tr) =>
    [...tr.children].map((cell) => inlineOf(cell.childNodes, ctx).trim().replace(/\n+/g, '<br>').replace(/\|/g, '\\|')),
  );
  const width = Math.max(0, ...rows.map((r) => r.length));
  if (width === 0) return '';
  const line = (cells: string[]) => `| ${Array.from({ length: width }, (_, i) => cells[i] ?? '').join(' | ')} |`;
  return [line(rows[0]), line(Array<string>(width).fill('---')), ...rows.slice(1).map(line)].join('\n');
}

// ---------- 对外 ----------

function convert(html: string, image: Context['image']): string {
  const ctx: Context = { image, footnotes: new Map() };
  const blocks = blocksOf(new DOMParser().parseFromString(html, 'text/html').body, ctx);
  const notes = [...ctx.footnotes].map(([n, text]) => `[^${n}]: ${text}`);
  return [...blocks, ...(notes.length ? [notes.join('\n')] : [])].join('\n\n');
}

// files：图片地址 → 相对 index.md 的本地路径；没有的保留网络地址
export function htmlToMarkdown(html: string, files: ReadonlyMap<string, string>): string {
  return convert(html, (url) => files.get(url) ?? url);
}

export function listImages(html: string): string[] {
  const urls = new Set<string>();
  convert(html, (url) => {
    urls.add(url);
    return url;
  });
  return [...urls];
}

export function renderMarkdown(item: ExportItem, files: ReadonlyMap<string, string>): string {
  const { author } = item;
  const date = item.createdAt === null ? null : formatDate(item.createdAt);
  // JSON 字符串同时也是合法的 YAML 双引号字符串
  const meta = [
    `id: ${JSON.stringify(item.key)}`,
    `type: ${JSON.stringify(KIND_LABEL[item.kind])}`,
    `title: ${JSON.stringify(item.title)}`,
    `author: ${JSON.stringify(author.name)}`,
    author.url && `author_url: ${JSON.stringify(author.url)}`,
    `url: ${JSON.stringify(item.url)}`,
    `voteup: ${item.voteup}`,
    date && `created: ${date}`,
    item.noReprint && 'no_reprint: true',
  ].filter(Boolean);
  const name = escapeText(author.name);
  const byline = [`作者：${author.url ? `[${name}](${author.url})` : name}`, `${item.voteup} 赞同`, date, `[查看原文](${item.url})`].filter(Boolean).join(' · ');
  const body = htmlToMarkdown(item.html, files);
  return [
    `---\n${meta.join('\n')}\n---`,
    `# ${escapeText(collapse(item.title).trim())}`,
    byline,
    ...(item.noReprint ? ['> 作者已设置禁止转载，仅供自己离线阅读。'] : []),
    ...(body ? [body] : []),
  ].join('\n\n') + '\n';
}
