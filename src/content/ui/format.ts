import type { FollowUser } from '../../shared/types';
import type { Activity } from '../activity';

// 扫描每个账号的平均耗时：2 秒间隔 + 约 0.35 秒请求
export const SCAN_STEP_ESTIMATE_MS = 2400;

const DAY = 86400;

const oneDecimal = (n: number) => n.toFixed(1).replace(/\.0$/, '');

export function formatCount(n: number): string {
  if (n < 10000) return String(n);
  if (n < 1e8) return `${oneDecimal(n / 1e4)}万`;
  return `${oneDecimal(n / 1e8)}亿`;
}

export function formatActivity(activity: Activity, user: FollowUser, nowSec: number, scanningUid: string | null): string {
  if (scanningUid === user.uid) return '扫描中…';
  switch (activity.kind) {
    case 'known': {
      if (activity.source === 'unseen') return '30天内';
      const days = Math.floor((nowSec - activity.at) / DAY);
      return days <= 0 ? '今天' : `${days}天前`;
    }
    case 'none':
      return '无作品';
    case 'unknown':
      return user.isPrivate ? '私密' : '—';
    case 'na':
      return '—';
  }
}

export function formatSince(sec: number, nowSec: number): string {
  const diff = nowSec - sec;
  if (diff < 60) return '刚刚';
  if (diff < 3600) return `${Math.floor(diff / 60)}分钟前`;
  if (diff < DAY) return `${Math.floor(diff / 3600)}小时前`;
  return `${Math.floor(diff / DAY)}天前`;
}

export function formatEta(remaining: number, stepMs: number = SCAN_STEP_ESTIMATE_MS): string {
  const minutes = Math.floor((remaining * stepMs) / 60000);
  if (minutes < 1) return '<1m';
  const h = Math.floor(minutes / 60);
  return h > 0 ? `${h}h${minutes % 60}m` : `${minutes}m`;
}
