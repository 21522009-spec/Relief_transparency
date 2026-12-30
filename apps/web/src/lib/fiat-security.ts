import { timingSafeEqual } from 'node:crypto';
import { requireTestMode, testAdminKey } from './fiat-config';
import { FiatError } from './fiat-error';
export { FiatError } from './fiat-error';

const localHosts = new Set(['localhost', '127.0.0.1', '[::1]']);
// Only donor routes opt in. Admin routes must continue to use guardLocal.
// TLS proxy must preserve Host; forwarded headers never authorize a request.
export function guardDonor(request: Request, mutation = false) {
  requireTestMode();
  const configured = process.env.FIAT_PUBLIC_ORIGIN;
  if (!configured) return guardLocal(request, mutation);
  let publicUrl: URL;
  try { publicUrl = new URL(configured); }
  catch { throw new FiatError(503, 'Invalid public Test origin configuration.'); }
  if (publicUrl.protocol !== 'https:' || publicUrl.origin !== configured ||
      publicUrl.username || publicUrl.password || localHosts.has(publicUrl.hostname)) {
    throw new FiatError(503, 'Invalid public Test origin configuration.');
  }
  if (request.headers.get('host') !== publicUrl.host) throw new FiatError(403, 'Invalid host.');
  const url = new URL(request.url);
  if (!localHosts.has(url.hostname) && url.hostname !== publicUrl.hostname) throw new FiatError(403, 'Invalid host.');
  const origin = request.headers.get('origin');
  if ((mutation && !origin) || (origin && origin !== configured) ||
      request.headers.get('sec-fetch-site') === 'cross-site') throw new FiatError(403, 'Invalid origin.');
}

export function guardLocal(request: Request, mutation = false) {
  const url = new URL(request.url);
  if (!localHosts.has(url.hostname)) throw new FiatError(403, 'Mock payments are available only on localhost.');
  const host = request.headers.get('host');
  let actualOrigin = url.origin;
  if (host) {
    // Next may canonicalize its URL hostname; validate the HTTP Host separately.
    if (!/^(localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i.test(host)) throw new FiatError(403, 'Invalid host.');
    let actual: URL;
    try { actual = new URL(`${url.protocol}//${host}`); }
    catch { throw new FiatError(403, 'Invalid host.'); }
    if (!localHosts.has(actual.hostname) || actual.port !== url.port) throw new FiatError(403, 'Invalid host.');
    actualOrigin = actual.origin;
  }
  if (mutation) {
    const origin = request.headers.get('origin');
    if (origin && origin !== actualOrigin) throw new FiatError(403, 'Invalid origin.');
    if (request.headers.get('sec-fetch-site') === 'cross-site') throw new FiatError(403, 'Invalid origin.');
  }
}

export function guardAdmin(request: Request) {
  const key = testAdminKey();
  if (!key || key.length < 32) throw new FiatError(503, 'Local admin is not configured.');
  const value = request.headers.get('authorization') ?? '';
  const expected = Buffer.from(`Bearer ${key}`);
  const actual = Buffer.from(value);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw new FiatError(401, 'Unauthorized.');
}

export async function readBody(request: Request): Promise<Record<string, unknown>> {
  const declared = request.headers.get('content-length');
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > 8192)) throw new FiatError(413, 'Request body too large.');
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) throw new FiatError(415, 'JSON body required.');
  const reader = request.body?.getReader();
  if (!reader) throw new FiatError(400, 'Invalid JSON body.');
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const result = await reader.read();
    if (result.done) break;
    size += result.value.byteLength;
    if (size > 8192) { await reader.cancel(); throw new FiatError(413, 'Request body too large.'); }
    chunks.push(result.value);
  }
  try {
    const value: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value as Record<string, unknown>;
  } catch { throw new FiatError(400, 'Invalid JSON body.'); }
}

export async function fiatResponse(action: () => unknown | Promise<unknown>): Promise<Response> {
  try { return Response.json(await action(), { headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } }); }
  catch (error) {
    const known = error instanceof FiatError;
    return Response.json({ error: known ? error.message : 'Unable to process mock payment.' }, {
      status: known ? error.status : 500, headers: { 'Cache-Control': 'no-store' },
    });
  }
}
