import { PAGE_EVENT, type FollowCommitEvent } from '../shared/messages';
import type { Store } from './store';

function isFollowCommit(data: unknown): data is FollowCommitEvent {
  const d = data as FollowCommitEvent | null;
  return typeof d === 'object' && d !== null && d.source === PAGE_EVENT && d.type === 'follow-commit' && typeof d.uid === 'string' && (d.action === 'follow' || d.action === 'unfollow');
}

// 在抖音页面上（例如从面板打开的对方主页）取关 / 重新关注，同步到已取关记录；面板经存储变化通知自动刷新
export async function handleFollowEvent(store: Store, data: unknown): Promise<boolean> {
  if (!isFollowCommit(data)) return false;
  if (data.action === 'unfollow') await store.addUnfollowed(data.uid);
  else await store.removeUnfollowed(data.uid);
  return true;
}
