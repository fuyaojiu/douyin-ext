import type { AnyJobKind } from './types';

// content(ISOLATED) ↔ page-api(MAIN) 之间经 window.postMessage 传递
export interface XhrRequest { method: 'GET' | 'POST'; url: string; body?: string; headers?: Record<string, string> }
// 网络错误时 status 为 0、text 为空串
export interface XhrResponse { status: number; text: string }

export const BRIDGE_CONTENT = 'dyfm-content';
export const BRIDGE_PAGE = 'dyfm-page';

// page-api 旁听到抖音页面自己的关注 / 取关请求后广播给 content
export const PAGE_EVENT = 'dyfm-page-event';
export interface FollowCommitEvent { source: typeof PAGE_EVENT; type: 'follow-commit'; uid: string; action: 'follow' | 'unfollow' }

export interface BridgeRequest { source: typeof BRIDGE_CONTENT; id: string; req: XhrRequest }
export interface BridgeResponse { source: typeof BRIDGE_PAGE; id: string; res?: XhrResponse; error?: string }

// content ↔ background 之间经 chrome.runtime 传递
export interface JobStartMessage { type: 'job:start'; kind: AnyJobKind; intervalMs: number }
export interface JobStopMessage { type: 'job:stop' }
// 在后台标签页打开一批链接（content 里 window.open 一次点击只放行一个）
export interface OpenTabsMessage { type: 'tabs:open'; urls: string[] }
export interface JobTickMessage { type: 'job:tick'; kind: AnyJobKind }
export type TickReply = 'continue' | 'stop';
