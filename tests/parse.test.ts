import { describe, it, expect } from 'vitest';
import { parseUser, awemeIdToTime, latestCreateTime } from '../src/content/parse';
import { rawUser } from './fixtures/raw-users';

const T = 1793000000;

describe('parseUser', () => {
  it('maps fields of a normal user', () => {
    const u = parseUser(
      rawUser({ uid: '1', sec_uid: 'S1', nickname: '甲', unique_id: 'jia', follower_count: 24162, aweme_count: 3, total_favorited: 109009, following_count: 107 }),
      T,
    );
    expect(u).toMatchObject({
      uid: '1', secUid: 'S1', nickname: '甲', uniqueId: 'jia', avatar: 'https://a/1.jpg',
      followerCount: 24162, awemeCount: 3, totalFavorited: 109009, followingCount: 107,
      secondaryText: '签名', state: 'normal', isPrivate: false, isLive: false, isMutual: false, syncedAt: T,
    });
    expect(u!.unseenLatestAt).toBeUndefined();
  });

  it.each([[[18]], [[30135]], [[30147]], [[30147, 18, 30135]]])('banned when ban codes %j', (codes) => {
    expect(parseUser(rawUser({ ban_user_functions: codes }), T)!.state).toBe('banned');
  });

  it('other ban codes stay normal', () => {
    expect(parseUser(rawUser({ ban_user_functions: [2, 3, 5, 6, 8, 9, 20, 23] }), T)!.state).toBe('normal');
  });

  it('canceled wins over banned', () => {
    expect(parseUser(rawUser({ user_canceled: true, ban_user_functions: [18] }), T)!.state).toBe('canceled');
  });

  it.each([
    [{ follow_status: 2, follower_status: 1 }, true],
    [{ follow_status: 1, follower_status: 1 }, true],
    [{ follow_status: 2, follower_status: 0 }, true],
    [{ follow_status: 1, follower_status: 0 }, false],
  ])('mutual follow from %j', (fields, mutual) => {
    expect(parseUser(rawUser(fields), T)!.isMutual).toBe(mutual);
  });

  it('private and live flags', () => {
    expect(parseUser(rawUser({ secret: 1, live_status: 1 }), T)).toMatchObject({ isPrivate: true, isLive: true });
  });

  it('unseenLatestAt is the newest valid id time', () => {
    expect(parseUser(rawUser({ not_seen_item_id_list_v2: ['7645041786880012345', 'abc', '7687991459840000999'] }), T)!.unseenLatestAt).toBe(1790000000);
    expect(parseUser(rawUser({ not_seen_item_id_list_v2: [] }), T)!.unseenLatestAt).toBeUndefined();
  });

  it('defaults for missing optional fields', () => {
    const u = parseUser(
      rawUser({ following_list_secondary_information_struct: undefined, avatar_thumb: undefined, unique_id: '', short_id: '12345', follower_count: undefined }),
      T,
    )!;
    expect(u).toMatchObject({ secondaryText: '', avatar: '', uniqueId: '12345', followerCount: 0 });
  });

  it.each([[null], ['x'], [rawUser({ uid: undefined })], [rawUser({ sec_uid: 5 })]])('returns null for %j', (raw) => {
    expect(parseUser(raw, T)).toBeNull();
  });
});

describe('awemeIdToTime', () => {
  it('reads the high 32 bits', () => expect(awemeIdToTime('7700931403026863025')).toBe(1793012815));
  it.each([['abc'], [''], ['-1']])('null for %j', (id) => expect(awemeIdToTime(id)).toBeNull());
});

describe('latestCreateTime', () => {
  it('max create_time including pinned', () => {
    expect(
      latestCreateTime([{ create_time: 1780000000, is_top: 1 }, { create_time: 1790000000, is_top: 0 }, { create_time: 1785000000 }, { create_time: 'x' }]),
    ).toBe(1790000000);
  });
  it('null for empty', () => expect(latestCreateTime([])).toBeNull());
});
