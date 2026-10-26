import { BRIDGE_CONTENT, BRIDGE_PAGE, type BridgeRequest, type BridgeResponse, type XhrRequest, type XhrResponse } from '../shared/messages';

function isBridgeRequest(data: unknown): data is BridgeRequest {
  const d = data as BridgeRequest | null;
  return typeof d === 'object' && d !== null && d.source === BRIDGE_CONTENT && typeof d.id === 'string' && typeof d.req === 'object';
}

export function handleMessage(
  data: unknown,
  doXhr: (req: XhrRequest) => Promise<XhrResponse>,
  reply: (msg: BridgeResponse) => void,
): void {
  if (!isBridgeRequest(data)) return;
  const { id, req } = data;
  doXhr(req).then(
    (res) => reply({ source: BRIDGE_PAGE, id, res }),
    (err) => reply({ source: BRIDGE_PAGE, id, error: err instanceof Error ? err.message : String(err) }),
  );
}
