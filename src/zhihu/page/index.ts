// MAIN world，document_start：这两个接口要知乎自己的签名，插件不能直接请求，所以旁听页面读取响应的那一刻，只读不改
import { ZHIHU_CONTENT, type ReadyMessage } from '../messages';
import { createRelay } from './capture';

const relay = createRelay((msg) => window.postMessage(msg, location.origin));

window.addEventListener('message', (e) => {
  const data = e.data as ReadyMessage | null;
  if (e.source === window && data?.source === ZHIHU_CONTENT && data.type === 'ready') relay.ready();
});

const originalJson = Response.prototype.json;
Response.prototype.json = function (this: Response): Promise<unknown> {
  const result = originalJson.call(this) as Promise<unknown>;
  if (relay.wants(this.url)) {
    const { url } = this;
    // 读取失败由页面自己处理，这里只是不转发
    result.then((data) => relay.capture(url, data), () => {});
  }
  return result;
};
