// 知乎页面 MAIN world（旁听）↔ ISOLATED world（插件）之间经 window.postMessage 传递
export const ZHIHU_PAGE = 'dyfm-zhihu-page';
export const ZHIHU_CONTENT = 'dyfm-zhihu-content';

export type CaptureKind = 'collections' | 'activities';

export interface CapturedMessage { source: typeof ZHIHU_PAGE; kind: CaptureKind; user: string; data: unknown }
// 插件已开始接收；在这之前收到的由页面侧先存着
export interface ReadyMessage { source: typeof ZHIHU_CONTENT; type: 'ready' }
