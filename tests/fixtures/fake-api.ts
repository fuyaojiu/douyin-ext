import { ApiError, type DouyinApi, type FollowingPage, type SelfInfo } from '../../src/content/douyin-api';

// 可编排的 DouyinApi：pages 按 offset、posts 按 secUid 返回结果或抛出 ApiError
export function fakeApi() {
  const api = {
    pages: {} as Record<number, FollowingPage | ApiError>,
    posts: {} as Record<string, number[] | ApiError>,
    defaultPost: [1790000000] as number[],
    selfError: null as ApiError | null,
    selfCalls: 0,
    requestedOffsets: [] as number[],
    calls: [] as string[],
    async getSelf(): Promise<SelfInfo> {
      api.selfCalls++;
      if (api.selfError) throw api.selfError;
      return { uid: '93', secUid: 'MS4' };
    },
    async fetchFollowingPage(_self: SelfInfo, offset: number): Promise<FollowingPage> {
      api.requestedOffsets.push(offset);
      const p = api.pages[offset];
      if (p instanceof ApiError) throw p;
      if (!p) throw new Error(`no page at offset ${offset}`);
      return p;
    },
    async fetchLatestPost(secUid: string): Promise<number[]> {
      api.calls.push(secUid);
      const p = api.posts[secUid] ?? api.defaultPost;
      if (p instanceof ApiError) throw p;
      return p;
    },
    async unfollow(_uid: string, _secUid: string): Promise<void> {},
  };
  return api satisfies DouyinApi;
}
