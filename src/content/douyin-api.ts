import type { XhrRequest } from '../shared/messages';
import type { Bridge } from './bridge';

// 参数集在 2026-10-26 实测可用（设计文档 §2.1、§2.4）
export const COMMON_PARAMS = { device_platform: 'webapp', aid: '6383', channel: 'channel_pc_web', pc_client_type: '1', version_code: '170400', version_name: '17.4.0', cookie_enabled: 'true', platform: 'PC' };
export const FOLLOWING_PARAMS = { min_time: '0', max_time: '0', count: '20', source_type: '4', gps_access: '0', address_book_access: '0', is_top: '1' };
export const POST_PARAMS = { max_cursor: '0', locate_query: 'false', show_live_replay_strategy: '1', need_time_list: '1', time_list_query: '0', whale_cut_token: '', cut_version: '1', count: '1', publish_video_strategy_type: '2', from_user_page: '1', version_code: '290100', version_name: '29.1.0' };
export const UNFOLLOW_REQUEST = { path: '/aweme/v1/web/commit/follow/user/', contentType: 'application/x-www-form-urlencoded; charset=UTF-8', body: (uid: string) => ({ type: '0', user_id: uid }) };

export type ApiErrorKind = 'risk' | 'network' | 'not_logged_in';

export class ApiError extends Error {
  constructor(readonly kind: ApiErrorKind, message: string) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface SelfInfo { uid: string; secUid: string }
export interface FollowingPage { rawUsers: unknown[]; hasMore: boolean; nextOffset: number; total: number | null }

export interface DouyinApi {
  getSelf(): Promise<SelfInfo>;
  fetchFollowingPage(self: SelfInfo, offset: number): Promise<FollowingPage>;
  fetchLatestPost(secUid: string): Promise<number[]>;
  unfollow(uid: string, secUid: string): Promise<void>;
}

type Json = Record<string, unknown>;

const withQuery = (path: string, params: Record<string, string>) => `${path}?${new URLSearchParams(params)}`;

export function createDouyinApi(bridge: Bridge): DouyinApi {
  // 传输层错误分类：超时 / 断网 / 5xx 算 network，空响应 / 非 JSON / 403 / 429 算 risk（风控常见表现）
  async function request(req: XhrRequest): Promise<Json> {
    let res;
    try {
      res = await bridge.xhr(req);
    } catch (e) {
      throw new ApiError('network', e instanceof Error ? e.message : String(e));
    }
    if (res.status === 403 || res.status === 429) throw new ApiError('risk', `HTTP ${res.status}`);
    if (res.status < 200 || res.status >= 300) throw new ApiError('network', `HTTP ${res.status}`);
    if (res.text.trim() === '') throw new ApiError('risk', 'empty response');
    try {
      return JSON.parse(res.text) as Json;
    } catch {
      throw new ApiError('risk', 'invalid JSON');
    }
  }

  async function requestOk(req: XhrRequest): Promise<Json> {
    const json = await request(req);
    if (json.status_code !== 0) throw new ApiError('risk', `status_code ${String(json.status_code)}`);
    return json;
  }

  return {
    async getSelf() {
      const json = await request({ method: 'GET', url: withQuery('/aweme/v1/web/user/profile/self/', COMMON_PARAMS) });
      const user = json.user as Json | undefined;
      if (json.status_code !== 0 || typeof user?.uid !== 'string' || typeof user?.sec_uid !== 'string') {
        throw new ApiError('not_logged_in', `status_code ${String(json.status_code)}`);
      }
      return { uid: user.uid, secUid: user.sec_uid };
    },

    async fetchFollowingPage(self, offset) {
      const json = await requestOk({
        method: 'GET',
        url: withQuery('/aweme/v1/web/user/following/list/', { ...COMMON_PARAMS, ...FOLLOWING_PARAMS, user_id: self.uid, sec_user_id: self.secUid, offset: String(offset) }),
      });
      return {
        rawUsers: Array.isArray(json.followings) ? json.followings : [],
        hasMore: Boolean(json.has_more),
        nextOffset: typeof json.offset === 'number' ? json.offset : offset,
        total: typeof json.total === 'number' ? json.total : null,
      };
    },

    async fetchLatestPost(secUid) {
      const json = await requestOk({ method: 'GET', url: withQuery('/aweme/v1/web/aweme/post/', { ...COMMON_PARAMS, ...POST_PARAMS, sec_user_id: secUid }) });
      const list = Array.isArray(json.aweme_list) ? (json.aweme_list as Json[]) : [];
      return list.map((a) => a.create_time).filter((t): t is number => typeof t === 'number');
    },

    // 实测 body 只需要 user_id；secUid 保留在签名里，与调用方的接口保持一致
    async unfollow(uid, _secUid) {
      await requestOk({
        method: 'POST',
        url: withQuery(UNFOLLOW_REQUEST.path, COMMON_PARAMS),
        headers: { 'Content-Type': UNFOLLOW_REQUEST.contentType },
        body: new URLSearchParams(UNFOLLOW_REQUEST.body(uid)).toString(),
      });
    },
  };
}
