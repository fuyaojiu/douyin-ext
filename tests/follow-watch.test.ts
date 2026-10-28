import { beforeEach, describe, it, expect } from 'vitest';
import { parseFollowCommit } from '../src/page/follow-watch';
import { handleFollowEvent } from '../src/content/follow-events';
import { createStore, type Store } from '../src/content/store';
import { createMemoryStorage } from '../src/shared/memory-storage';
import { PAGE_EVENT } from '../src/shared/messages';

const PATH = '/aweme/v1/web/commit/follow/user/?device_platform=webapp&aid=6383';
const OK = '{"status_code":0,"status_msg":"","follow_status":0}';

describe('parseFollowCommit', () => {
  it('recognises a successful unfollow and follow', () => {
    expect(parseFollowCommit(PATH, 'type=0&user_id=11', OK)).toEqual({ uid: '11', action: 'unfollow' });
    expect(parseFollowCommit(`https://www.douyin.com${PATH}`, 'type=1&user_id=22', OK)).toEqual({ uid: '22', action: 'follow' });
  });
  it('accepts a URLSearchParams body', () => {
    expect(parseFollowCommit(PATH, new URLSearchParams({ type: '0', user_id: '33' }), OK)).toEqual({ uid: '33', action: 'unfollow' });
  });
  it.each([
    ['a failed request', PATH, 'type=0&user_id=11', '{"status_code":2096}'],
    ['an empty response', PATH, 'type=0&user_id=11', ''],
    ['another endpoint', '/aweme/v1/web/user/following/list/', 'type=0&user_id=11', OK],
    ['a missing user_id', PATH, 'type=0', OK],
    ['an unknown type', PATH, 'type=4&user_id=11', OK],
    ['a non-form body', PATH, null, OK],
  ])('ignores %s', (_name, url, body, text) => {
    expect(parseFollowCommit(url, body, text)).toBeNull();
  });
});

describe('handleFollowEvent', () => {
  let store: Store;
  beforeEach(() => {
    store = createStore(createMemoryStorage());
  });
  it('marks unfollows and clears re-follows', async () => {
    expect(await handleFollowEvent(store, { source: PAGE_EVENT, type: 'follow-commit', uid: 'a', action: 'unfollow' })).toBe(true);
    expect(await store.getUnfollowed()).toEqual(new Set(['a']));
    await handleFollowEvent(store, { source: PAGE_EVENT, type: 'follow-commit', uid: 'a', action: 'follow' });
    expect(await store.getUnfollowed()).toEqual(new Set());
  });
  it('ignores other messages', async () => {
    expect(await handleFollowEvent(store, { source: 'other', type: 'follow-commit', uid: 'a', action: 'unfollow' })).toBe(false);
    expect(await handleFollowEvent(store, { source: PAGE_EVENT, type: 'follow-commit', uid: 5, action: 'unfollow' })).toBe(false);
    expect(await store.getUnfollowed()).toEqual(new Set());
  });
});
