import { ZHIHU_PAGE, type CaptureKind, type CapturedMessage } from '../messages';

const PATTERNS: [CaptureKind, RegExp][] = [
  ['activities', /^https:\/\/www\.zhihu\.com\/api\/v3\/moments\/([^/?]+)\/activities(?:\?|$)/],
  ['collections', /^https:\/\/www\.zhihu\.com\/api\/v4\/people\/([^/?]+)\/collections(?:\?|$)/],
];

function match(url: string): { kind: CaptureKind; user: string } | null {
  for (const [kind, pattern] of PATTERNS) {
    const user = pattern.exec(url)?.[1];
    if (user) return { kind, user };
  }
  return null;
}

export interface Relay {
  wants(url: string): boolean;
  capture(url: string, data: unknown): void;
  ready(): void;
}

export function createRelay(post: (msg: CapturedMessage) => void): Relay {
  let waiting: CapturedMessage[] | null = [];
  return {
    wants: (url) => match(url) !== null,
    capture(url, data) {
      const hit = match(url);
      if (!hit) return;
      const msg: CapturedMessage = { source: ZHIHU_PAGE, ...hit, data };
      if (waiting) waiting.push(msg);
      else post(msg);
    },
    ready() {
      const early = waiting ?? [];
      waiting = null;
      early.forEach(post);
    },
  };
}
