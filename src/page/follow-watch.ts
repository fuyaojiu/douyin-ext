// 识别抖音网页版的关注 / 取关请求（设计文档 §2.4）：body 为 type=0 取关、type=1 关注，响应 status_code 0 为成功
const FOLLOW_PATH = '/aweme/v1/web/commit/follow/user/';

export interface FollowCommit { uid: string; action: 'follow' | 'unfollow' }

export function parseFollowCommit(url: string, body: unknown, responseText: string): FollowCommit | null {
  if (new URL(url, 'https://www.douyin.com').pathname !== FOLLOW_PATH) return null;
  const form = typeof body === 'string' ? new URLSearchParams(body) : body instanceof URLSearchParams ? body : null;
  const uid = form?.get('user_id');
  const type = form?.get('type');
  if (!uid || (type !== '0' && type !== '1')) return null;
  try {
    if ((JSON.parse(responseText) as { status_code?: unknown }).status_code !== 0) return null;
  } catch {
    return null;
  }
  return { uid, action: type === '0' ? 'unfollow' : 'follow' };
}
