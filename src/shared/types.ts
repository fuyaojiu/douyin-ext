export type AccountState = 'normal' | 'banned' | 'canceled';

export interface FollowUser {
  uid: string;
  secUid: string;
  nickname: string;
  uniqueId: string;
  avatar: string;
  followerCount: number;
  // 关注列表接口给的作品数：只算视频，不含图文（设计文档 §2.1），不能据此判断"无作品"
  awemeCount: number;
  totalFavorited: number;
  followingCount: number;
  secondaryText: string;
  isPrivate: boolean;
  isLive: boolean;
  isMutual: boolean;
  state: AccountState;
  unseenLatestAt?: number;
  syncedAt: number;
}

// 只在查询成功时写入；lastPostAt 为 null 表示查过但没有作品
export interface ActivityRecord {
  uid: string;
  lastPostAt: number | null;
  checkedAt: number;
}

export interface SyncProgress {
  status: 'idle' | 'running' | 'paused' | 'done';
  nextOffset: number;
  fetched: number;
  total: number | null;
  pages: number;
  startedAt: number;
  finishedAt?: number;
}

export interface ScanProgress {
  status: 'idle' | 'running' | 'paused' | 'done';
  queue: string[];
  done: number;
  total: number;
  failures: Record<string, number>;
}

export type JobKind = 'sync' | 'scan';
// 知乎导出和抖音任务共用节拍器、调度器和租约的代码，但各用各的实例
export type AnyJobKind = JobKind | 'export';

export type StepOutcome =
  | { kind: 'continue' }
  | { kind: 'done' }
  | { kind: 'retry' }
  | { kind: 'fatal'; message: string };

export interface Job {
  prepare(): Promise<void>;
  step(): Promise<StepOutcome>;
  pause(): Promise<void>;
  subscribe(fn: () => void): () => void;
}
