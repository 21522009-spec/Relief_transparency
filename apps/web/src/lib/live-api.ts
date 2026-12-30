import { guardOwner } from './owner-api';
import { FiatError } from './fiat-error';
import { readBody } from './fiat-security';
import { receiptAnchor } from './anchor-core';
import { createLiveOrder, liveCatalog, lookupLiveOrder, publicFundHistory, publicFundList, publicReceipt, receiveLive } from './live-donations';

export async function liveApi(request: Request, parts: string[]) {
  try {
    let result: unknown;
    if (parts.length === 2 && parts[0] === 'webhooks' && request.method === 'POST') {
      if (request.headers.get('content-type')?.split(';')[0].toLowerCase() !== 'application/json') throw new FiatError(415, 'JSON required.');
      if (Number(request.headers.get('content-length') || 0) > 16384) throw new FiatError(413, 'Payload quá lớn.');
      const reader = request.body?.getReader();
      if (!reader) throw new FiatError(400, 'Empty payload.');
      let size = 0;
      const chunks: Uint8Array[] = [];
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        size += chunk.value.length;
        if (size > 16384) { await reader.cancel(); throw new FiatError(413, 'Payload quá lớn.'); }
        chunks.push(chunk.value);
      }
      result = receiveLive(parts[1], Buffer.concat(chunks), request.headers);
    } else {
      guardOwner(request);
      if (parts.length === 1 && parts[0] === 'funds' && request.method === 'GET') result = liveCatalog();
      else if (parts.length === 1 && parts[0] === 'orders' && request.method === 'POST') result = createLiveOrder(await readBody(request));
      else if (parts.length === 2 && parts[0] === 'orders' && request.method === 'GET') result = lookupLiveOrder(parts[1]);
      else if (parts.length === 2 && parts[0] === 'public' && parts[1] === 'funds' && request.method === 'GET') result = publicFundList();
      else if (parts.length === 3 && parts[0] === 'public' && parts[1] === 'funds' && request.method === 'GET') result = publicFundHistory(parts[2]);
      else if (parts.length === 3 && parts[0] === 'public' && parts[1] === 'receipts' && request.method === 'GET') result = { ...publicReceipt(parts[2]), anchor: receiptAnchor(parts[2]) };
      else throw new FiatError(404, 'Không tìm thấy chức năng.');
    }
    return Response.json(result, { headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
  } catch (error) {
    return Response.json({ success: false, error: error instanceof FiatError ? error.message : 'Không thể xử lý yêu cầu.' },
      { status: error instanceof FiatError ? error.status : 500, headers: { 'Cache-Control': 'no-store' } });
  }
}
