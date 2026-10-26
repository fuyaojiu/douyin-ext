import type { JobKind } from './types';

// content(ISOLATED) ↔ page-api(MAIN) 之间经 window.postMessage 传递
export interface XhrRequest { method: 'GET' | 'POST'; url: string; body?: string; headers?: Record<string, string> }
// 网络错误时 status 为 0、text 为空串
export interface XhrResponse { status: number; text: string }

export const BRIDGE_CONTENT = 'dyfm-content';
export const BRIDGE_PAGE = 'dyfm-page';

export interface BridgeRequest { source: typeof BRIDGE_CONTENT; id: string; req: XhrRequest }
export interface BridgeResponse { source: typeof BRIDGE_PAGE; id: string; res?: XhrResponse; error?: string }

// content ↔ background 之间经 chrome.runtime 传递
export interface JobStartMessage { type: 'job:start'; kind: JobKind; intervalMs: number }
export interface JobStopMessage { type: 'job:stop' }
export interface JobTickMessage { type: 'job:tick'; kind: JobKind }
export type TickReply = 'continue' | 'stop';
