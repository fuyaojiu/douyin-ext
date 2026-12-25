import { ApiError } from '../shared/api-error';
import { isEndOf, parseItem } from './parse';
import type { ExportItem } from './types';

const ORIGIN = 'https://www.zhihu.com';
const PAGE_SIZE = 20;

export interface ItemsPage {
  // null：已删除或不支持的类型
  items: (ExportItem | null)[];
  isEnd: boolean;
  // 包含接口不返回的已失效内容，所以可能大于实际条数
  total: number;
  nextOffset: number;
}

export interface ZhihuApi {
  getMe(): Promise<{ token: string; name: string }>;
  fetchItems(collectionId: string, offset: number): Promise<ItemsPage>;
}

type Json = Record<string, unknown>;

export function createZhihuApi(get: (url: string) => Promise<{ status: number; text: string }>): ZhihuApi {
  async function request(path: string): Promise<Json> {
    let res;
    try {
      res = await get(ORIGIN + path);
    } catch (e) {
      throw new ApiError('network', e instanceof Error ? e.message : String(e));
    }
    if (res.status === 401) throw new ApiError('not_logged_in', 'HTTP 401');
    if (res.status === 403 || res.status === 429) throw new ApiError('risk', `HTTP ${res.status}`);
    if (res.status < 200 || res.status >= 300) throw new ApiError('network', `HTTP ${res.status}`);
    let json: Json;
    try {
      json = JSON.parse(res.text) as Json;
    } catch {
      throw new ApiError('risk', 'invalid JSON');
    }
    // 要求人机验证时也可能返回 200，错误写在 error 里
    if (json.error) throw new ApiError('risk', JSON.stringify(json.error));
    return json;
  }

  return {
    async getMe() {
      const me = await request('/api/v4/me');
      if (typeof me.url_token !== 'string') throw new ApiError('not_logged_in', 'no url_token');
      return { token: me.url_token, name: String(me.name ?? '') };
    },
    async fetchItems(collectionId, offset) {
      const json = await request(`/api/v4/collections/${collectionId}/items?offset=${offset}&limit=${PAGE_SIZE}`);
      const data = Array.isArray(json.data) ? (json.data as Json[]) : [];
      const totals = (json.paging as Json | undefined)?.totals;
      return {
        items: data.map((d) => parseItem(d.content)),
        isEnd: isEndOf(json),
        total: typeof totals === 'number' ? totals : data.length,
        // 失效内容也占偏移，所以按页大小前进，而不是按实际返回的条数
        nextOffset: offset + PAGE_SIZE,
      };
    },
  };
}
