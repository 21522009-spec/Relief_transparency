import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { FiatError } from './fiat-security';
import { requireTestMode } from './fiat-config';

export type SepayEvent = { id: number; gateway: string; accountNumber: string; subAccount: string; code: string | null; transferType: 'in' | 'out'; transferAmount: number; referenceCode: string };
// Only use signed content when the provider has not extracted a code. Never
// guess between multiple codes or replace a nonempty provider code.
export function resolveSepayCode(code: string | null, content: string): string | null {
  if (code !== null && code !== '') return code;
  const matches = [...content.matchAll(/(?<![\p{L}\p{N}_-])DEMO-[A-F0-9]{24}(?![\p{L}\p{N}_-])/gu)];
  return matches.length === 1 ? matches[0][0] : null;
}
export function sepayConfig() {
  requireTestMode();
  if (process.env.SEPAY_MODE !== 'local-test') throw new FiatError(503, 'SePay local test is disabled.');
  const secret = process.env.SEPAY_TEST_WEBHOOK_SECRET;
  const account = process.env.SEPAY_TEST_ACCOUNT_NUMBER;
  const va = process.env.SEPAY_TEST_VA;
  if (!secret || secret.length < 32 || !account || !va) throw new FiatError(503, 'SePay local test is not configured.');
  if (secret === process.env.SEPAY_LIVE_WEBHOOK_SECRET || va === process.env.SEPAY_LIVE_VA) throw new FiatError(503, 'Không dùng chung cấu hình SePay Test và Live.');
  return { secret, account, va };
}
export async function readSepayEvent(request: Request, secret: string): Promise<SepayEvent> {
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new FiatError(415, 'JSON body required.');
  const declared = request.headers.get('content-length');
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > 16384)) throw new FiatError(413, 'Request body too large.');
  const reader = request.body?.getReader();
  if (!reader) throw new FiatError(400, 'Invalid body.');
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    size += chunk.value.byteLength;
    if (size > 16384) { await reader.cancel(); throw new FiatError(413, 'Request body too large.'); }
    chunks.push(chunk.value);
  }
  const raw = Buffer.concat(chunks);
  const timestamp = request.headers.get('x-sepay-timestamp') ?? '';
  const signature = request.headers.get('x-sepay-signature') ?? '';
  if (!/^(0|[1-9]\d{0,15})$/.test(timestamp) || !Number.isSafeInteger(Number(timestamp)) || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300 || !/^sha256=[a-fA-F0-9]{64}$/.test(signature)) throw new FiatError(401, 'Invalid webhook authentication.');
  const expected = createHmac('sha256', secret).update(timestamp + '.').update(raw).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature.slice(7), 'hex'))) throw new FiatError(401, 'Invalid webhook authentication.');
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
    body = parsed as Record<string, unknown>;
  } catch { throw new FiatError(400, 'Invalid JSON body.'); }
  const string = (key: string, max = 256) => typeof body[key] === 'string' && (body[key] as string).length <= max;
  if (!Number.isSafeInteger(body.id) || Number(body.id) <= 0 || !Number.isSafeInteger(body.transferAmount) || Number(body.transferAmount) <= 0 ||
      !string('gateway') || !string('accountNumber') || !string('subAccount') || !(body.code === null || string('code')) || !string('content', 8192) ||
      !string('referenceCode') || !body.referenceCode || (body.transferType !== 'in' && body.transferType !== 'out')) throw new FiatError(400, 'Invalid webhook payload.');
  return { id: body.id as number, gateway: body.gateway as string, accountNumber: body.accountNumber as string, subAccount: body.subAccount as string,
    code: resolveSepayCode(body.code as string | null, body.content as string), transferType: body.transferType, transferAmount: body.transferAmount as number, referenceCode: body.referenceCode as string };
}
export function sepayFingerprint(event: SepayEvent) { return createHash('sha256').update(JSON.stringify(event)).digest('hex'); }
export function sepayAccountKey(account: string) { return createHash('sha256').update(account).digest('hex'); }
