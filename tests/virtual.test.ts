import { it, expect } from 'vitest';
import { visibleRange } from '../src/content/ui/virtual';

it('visibleRange', () => {
  expect(visibleRange({ scrollTop: 0, viewportHeight: 600, rowHeight: 56, total: 9642, overscan: 5 })).toEqual({ start: 0, end: 16 });
  expect(visibleRange({ scrollTop: 5600, viewportHeight: 600, rowHeight: 56, total: 9642, overscan: 5 })).toEqual({ start: 95, end: 116 });
  expect(visibleRange({ scrollTop: 0, viewportHeight: 600, rowHeight: 56, total: 10, overscan: 5 })).toEqual({ start: 0, end: 10 });
});
