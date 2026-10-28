import { describe, it, expect } from 'vitest';
import { deriveActivity, buildScanQueue } from '../src/content/activity';
import { makeUser } from './fixtures/users';

const NOW = 1793000000, DAY = 86400;

describe('deriveActivity', () => {
  it('na for banned / canceled even with a record', () => {
    for (const state of ['banned', 'canceled'] as const)
      expect(deriveActivity(makeUser({ state }), { uid: 'u1', lastPostAt: NOW, checkedAt: NOW })).toEqual({ kind: 'na' });
  });
  it('known from unseen', () => {
    expect(deriveActivity(makeUser({ unseenLatestAt: 1790000000 }), undefined)).toEqual({ kind: 'known', at: 1790000000, source: 'unseen' });
  });
  it('known picks the newer source', () => {
    const u = makeUser({ unseenLatestAt: 1790000000 });
    expect(deriveActivity(u, { uid: 'u1', lastPostAt: 1791000000, checkedAt: NOW })).toEqual({ kind: 'known', at: 1791000000, source: 'scan' });
    expect(deriveActivity(u, { uid: 'u1', lastPostAt: 1780000000, checkedAt: NOW })).toEqual({ kind: 'known', at: 1790000000, source: 'unseen' });
  });
  it('a zero list count is not "no works" until a scan confirms it (the list count excludes image posts)', () => {
    expect(deriveActivity(makeUser({ awemeCount: 0 }), undefined)).toEqual({ kind: 'unknown' });
  });
  it('none only when a scan found no posts, unless private', () => {
    expect(deriveActivity(makeUser(), { uid: 'u1', lastPostAt: null, checkedAt: NOW })).toEqual({ kind: 'none' });
    expect(deriveActivity(makeUser({ awemeCount: 0, isPrivate: true }), undefined)).toEqual({ kind: 'unknown' });
    expect(deriveActivity(makeUser({ isPrivate: true }), { uid: 'u1', lastPostAt: null, checkedAt: NOW })).toEqual({ kind: 'unknown' });
  });
  it('unknown when never scanned', () => expect(deriveActivity(makeUser(), undefined)).toEqual({ kind: 'unknown' }));
});

describe('buildScanQueue', () => {
  it('keeps normal accounts without unseen works and with a stale or missing record, not unfollowed — in input order, including zero list counts', () => {
    const users = [
      makeUser({ uid: 'a' }), makeUser({ uid: 'b', state: 'banned' }), makeUser({ uid: 'c', state: 'canceled' }),
      makeUser({ uid: 'd', awemeCount: 0 }), makeUser({ uid: 'e', unseenLatestAt: NOW }), makeUser({ uid: 'f' }),
      makeUser({ uid: 'g' }), makeUser({ uid: 'h' }),
    ];
    const activity = { f: { uid: 'f', lastPostAt: 1, checkedAt: NOW - 8 * DAY }, g: { uid: 'g', lastPostAt: 1, checkedAt: NOW - DAY } };
    expect(buildScanQueue(users, activity, new Set(['h']), NOW)).toEqual(['a', 'd', 'f']);
  });
});
