import { it, expect } from 'vitest';
import { toggleOne, toggleAll, pruneSelection, selectionState, chunkRanges } from '../src/content/selection';

it('toggleOne adds and removes a uid', () => {
  const s = toggleOne(new Set(), 'a');
  expect([...s]).toEqual(['a']);
  expect([...toggleOne(s, 'a')]).toEqual([]);
});

it('toggleAll selects every current result, or clears them when all are already selected', () => {
  const all = toggleAll(new Set(['x']), ['a', 'b']);
  expect([...all].sort()).toEqual(['a', 'b', 'x']);
  expect([...toggleAll(new Set(['a', 'b', 'x']), ['a', 'b'])]).toEqual(['x']);
});

it('pruneSelection keeps only uids still in the results and returns the same set when nothing changes', () => {
  const s = new Set(['a', 'b']);
  expect([...pruneSelection(s, ['a', 'c'])]).toEqual(['a']);
  expect(pruneSelection(s, ['a', 'b', 'c'])).toBe(s);
});

it('selectionState reports none, some or all of the current results', () => {
  expect(selectionState(new Set(), ['a', 'b'])).toBe('none');
  expect(selectionState(new Set(['a']), ['a', 'b'])).toBe('some');
  expect(selectionState(new Set(['a', 'b']), ['a', 'b'])).toBe('all');
  expect(selectionState(new Set(), [])).toBe('none');
});

it('chunkRanges splits a count into fixed-size ranges with a shorter last one', () => {
  expect(chunkRanges(0, 10)).toEqual([]);
  expect(chunkRanges(10, 10)).toEqual([[0, 10]]);
  expect(chunkRanges(23, 10)).toEqual([[0, 10], [10, 20], [20, 23]]);
});
