import type { FollowUser } from '../../src/shared/types';

export function makeUser(overrides: Partial<FollowUser> = {}): FollowUser {
  const uid = overrides.uid ?? 'u1';
  return {
    uid,
    secUid: `S-${uid}`,
    nickname: uid,
    uniqueId: uid,
    avatar: '',
    followerCount: 0,
    awemeCount: 5,
    totalFavorited: 0,
    followingCount: 0,
    secondaryText: '',
    isPrivate: false,
    isLive: false,
    isMutual: false,
    state: 'normal',
    syncedAt: 1793000000,
    ...overrides,
  };
}
