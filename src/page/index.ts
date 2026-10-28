// MAIN world：和抖音页面共享 window，抖音的签名 SDK 挂在 XMLHttpRequest 上，所以必须用 XHR 发请求
import { PAGE_EVENT, type FollowCommitEvent, type XhrRequest, type XhrResponse } from '../shared/messages';
import { handleMessage } from './handle-message';
import { parseFollowCommit } from './follow-watch';

function doXhr(req: XhrRequest): Promise<XhrResponse> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open(req.method, req.url, true);
    xhr.withCredentials = true;
    for (const [k, v] of Object.entries(req.headers ?? {})) xhr.setRequestHeader(k, v);
    xhr.onload = () => resolve({ status: xhr.status, text: xhr.responseText });
    xhr.onerror = xhr.ontimeout = () => resolve({ status: 0, text: '' });
    xhr.send(req.body ?? null);
  });
}

window.addEventListener('message', (e) => {
  if (e.source !== window) return;
  handleMessage(e.data, doXhr, (msg) => window.postMessage(msg, location.origin));
});

// 旁听抖音页面自己发出的关注 / 取关请求（例如在从面板打开的主页上取关），只读不改，成功后广播给 content
const requestUrl = new WeakMap<XMLHttpRequest, string>();
const originalOpen = XMLHttpRequest.prototype.open;
const originalSend = XMLHttpRequest.prototype.send;

XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, ...args: Parameters<XMLHttpRequest['open']>) {
  requestUrl.set(this, String(args[1]));
  return originalOpen.apply(this, args as Parameters<typeof originalOpen>);
} as XMLHttpRequest['open'];

XMLHttpRequest.prototype.send = function (this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null) {
  const url = requestUrl.get(this);
  if (url?.includes('/commit/follow/user/')) {
    this.addEventListener('load', () => {
      // 页面可能把 responseType 设为 json，这时不能读 responseText
      const text = this.responseType === '' || this.responseType === 'text' ? this.responseText : JSON.stringify(this.response);
      const hit = parseFollowCommit(url, body, text);
      if (hit) window.postMessage({ source: PAGE_EVENT, type: 'follow-commit', ...hit } satisfies FollowCommitEvent, location.origin);
    });
  }
  return originalSend.call(this, body);
};
