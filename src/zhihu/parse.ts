import { formatDate } from './dates';
import type { CollectionInfo, ExportItem, ItemKind, UpvoteEntry } from './types';

type Json = Record<string, unknown>;

const TITLE_CHARS = 30;
const UPVOTE_VERBS = new Set(['MEMBER_VOTEUP_ANSWER', 'MEMBER_VOTEUP_ARTICLE', 'MEMBER_VOTE_PIN']);

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const firstNumber = (...values: unknown[]): number | null => (values.find((v) => typeof v === 'number') as number | undefined) ?? null;
const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// 知乎的 id 可能有 19 位：接口给数字时 JSON.parse 会丢精度，改从地址里取
function idOf(raw: Json): string | null {
  if (typeof raw.id === 'string' && raw.id !== '') return raw.id;
  if (typeof raw.id === 'number' && Number.isSafeInteger(raw.id)) return String(raw.id);
  return /(\d+)(?:\?.*)?$/.exec(str(raw.url))?.[1] ?? null;
}

function authorOf(raw: unknown): ExportItem['author'] {
  const a = isObject(raw) ? raw : {};
  const token = str(a.url_token);
  const anonymous = token === '' || a.id === '0';
  return { name: str(a.name) || '匿名用户', url: anonymous ? null : `https://www.zhihu.com/people/${token}` };
}

function plainText(html: string): string {
  return (new DOMParser().parseFromString(html, 'text/html').body.textContent ?? '').replace(/\s+/g, ' ').trim();
}

const imageHtml = (url: string) => `<figure><img data-original="${escapeHtml(url)}"/></figure>`;
const videoHtml = (url: string, cover: string) => `<a class="video-box" href="${escapeHtml(url)}" data-poster="${escapeHtml(cover)}"></a>`;

function pinHtml(raw: Json, pageUrl: string): string {
  const blocks = Array.isArray(raw.content) ? raw.content.filter(isObject) : [];
  const parts = blocks.map((b) => {
    switch (b.type) {
      case 'text':
        return `<div>${str(b.content) || str(b.own_text)}</div>`;
      case 'image':
        return imageHtml(str(b.original_url) || str(b.url));
      case 'video':
        return videoHtml(pageUrl, str(b.thumbnail) || str(b.cover_info && (b.cover_info as Json).thumbnail));
      case 'link':
        return `<p><a href="${escapeHtml(str(b.url))}">${escapeHtml(str(b.title) || str(b.url))}</a></p>`;
      default:
        return '';
    }
  });
  // 转发的想法带上原想法
  if (isObject(raw.origin_pin)) {
    const origin = raw.origin_pin;
    parts.push(`<blockquote><p>${escapeHtml(authorOf(origin.author).name)}：</p>${pinHtml(origin, pageUrl)}</blockquote>`);
  }
  return parts.join('');
}

function pinTitle(raw: Json, html: string, createdAt: number | null): string {
  const blocks = Array.isArray(raw.content) ? raw.content.filter(isObject) : [];
  const title = blocks.map((b) => (b.type === 'text' ? str(b.title).trim() : '')).find((t) => t !== '');
  if (title) return title;
  const text = [...plainText(html)].slice(0, TITLE_CHARS).join('').trim();
  return text || (createdAt === null ? '想法' : `想法 ${formatDate(createdAt)}`);
}

export function parseItem(raw: unknown): ExportItem | null {
  if (!isObject(raw) || raw.is_deleted === true) return null;
  const id = idOf(raw);
  if (id === null) return null;
  const base = (kind: ItemKind, rest: Pick<ExportItem, 'title' | 'url' | 'html'>): ExportItem => ({
    key: `${kind}:${id}`,
    kind,
    title: rest.title,
    author: authorOf(raw.author),
    url: rest.url,
    createdAt: firstNumber(raw.created_time, raw.created, raw.published_at, raw.created_at),
    voteup: firstNumber(raw.voteup_count, raw.like_count, raw.reaction_count) ?? 0,
    noReprint: raw.is_copyable === false,
    html: rest.html,
  });

  switch (raw.type) {
    case 'answer': {
      if (typeof raw.content !== 'string') return null;
      const question = isObject(raw.question) ? raw.question : {};
      const questionId = /\/question\/(\d+)\//.exec(str(raw.url))?.[1] ?? idOf(question);
      return base('answer', {
        title: str(question.title),
        url: questionId ? `https://www.zhihu.com/question/${questionId}/answer/${id}` : `https://www.zhihu.com/answer/${id}`,
        html: raw.content,
      });
    }
    case 'article':
      if (typeof raw.content !== 'string') return null;
      return base('article', { title: str(raw.title), url: `https://zhuanlan.zhihu.com/p/${id}`, html: raw.content });
    case 'pin': {
      if (!Array.isArray(raw.content)) return null;
      const url = `https://www.zhihu.com/pin/${id}`;
      const html = pinHtml(raw, url);
      return base('pin', { title: pinTitle(raw, html, firstNumber(raw.created)), url, html });
    }
    case 'zvideo': {
      const url = `https://www.zhihu.com/zvideo/${id}`;
      return base('zvideo', { title: str(raw.title), url, html: `<p>${escapeHtml(str(raw.description))}</p>${videoHtml(url, str(raw.image_url))}` });
    }
    default:
      return null;
  }
}

const dataOf = (json: unknown): Json[] => (isObject(json) && Array.isArray(json.data) ? json.data.filter(isObject) : []);
export const isEndOf = (json: unknown): boolean => isObject(json) && isObject(json.paging) && json.paging.is_end === true;

export function parseCollections(json: unknown): { collections: CollectionInfo[]; isEnd: boolean } {
  return {
    collections: dataOf(json).map((c) => ({ id: String(c.id), title: str(c.title), count: firstNumber(c.item_count, c.answer_count) ?? 0 })),
    isEnd: isEndOf(json),
  };
}

export function parseUpvotes(json: unknown): { entries: UpvoteEntry[]; isEnd: boolean } {
  return {
    entries: dataOf(json)
      .filter((a) => UPVOTE_VERBS.has(str(a.verb)))
      .map((a) => ({ id: String(a.id), time: firstNumber(a.created_time) ?? 0, sticky: a.is_sticky === true, item: parseItem(a.target) })),
    isEnd: isEndOf(json),
  };
}
