// MAIN world：和抖音页面共享 window，抖音的签名 SDK 挂在 XMLHttpRequest 上，所以必须用 XHR 发请求
import type { XhrRequest, XhrResponse } from '../shared/messages';
import { handleMessage } from './handle-message';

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
