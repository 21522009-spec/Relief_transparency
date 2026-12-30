import { FiatError } from './fiat-error';
import { guardLocal, readBody } from './fiat-security';
import { createOwnerFund, limitOwnerAttempts, loginOwner, logoutOwner, ownerEnabled, ownerOverview, registerOwner, sessionOwner } from './owner-store';
import { ownerReconciliation, resolveLiveEvent } from './live-donations';
import { cancelProposal, createProposal, disbursementOverview, editProposal, inviteApprover, reportTransfer, respondInvitation, revokeInvitation, voteProposal } from './disbursement-store';

const DISBURSEMENT_OPS = { invite: inviteApprover, revoke: revokeInvitation, respond: respondInvitation, create: createProposal, edit: editProposal, vote: voteProposal, cancel: cancelProposal, report: reportTransfer } as const;

function cookieName() { return process.env.OWNER_PORTAL_MODE === 'public-draft' ? '__Secure-relief_owner' : 'relief_owner_preview'; }
export function guardOwner(request: Request) {
  if (process.env.OWNER_PORTAL_MODE !== 'public-draft') return guardLocal(request, request.method !== 'GET');
  const configured = process.env.OWNER_PUBLIC_ORIGIN;
  let origin: URL;
  try { origin = new URL(configured || ''); } catch { throw new FiatError(503, 'Chưa cấu hình HTTPS chủ quỹ.'); }
  if (origin.protocol !== 'https:' || origin.origin !== configured || origin.username || origin.password || !process.env.OWNER_DB_PATH) throw new FiatError(503, 'Cấu hình chủ quỹ không hợp lệ.');
  if (request.headers.get('host') !== origin.host) throw new FiatError(403, 'Invalid host.');
  const incoming = request.headers.get('origin');
  if ((request.method !== 'GET' && incoming !== configured) || (incoming && incoming !== configured) || request.headers.get('sec-fetch-site') === 'cross-site') throw new FiatError(403, 'Invalid origin.');
}
function cookie(value: string, age: number) {
  return `${cookieName()}=${value}; HttpOnly; SameSite=Strict; Path=/api/owners; Max-Age=${age}${process.env.OWNER_PORTAL_MODE === 'public-draft' ? '; Secure' : ''}`;
}
function token(request: Request) {
  const matches = (request.headers.get('cookie') || '').split(';').map(v => v.trim()).filter(v => v.startsWith(`${cookieName()}=`));
  return matches.length === 1 ? matches[0].slice(cookieName().length + 1) : '';
}
export async function ownerApi(request: Request, action: string) {
  try {
    ownerEnabled();
    guardOwner(request);
    if (request.method !== 'GET' && !request.headers.get('origin')) throw new FiatError(403, 'Thiếu nguồn yêu cầu.');
    const headers = new Headers({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    let result: unknown;
    if (action === 'session' && request.method === 'GET') result = ownerOverview(token(request));
    else if (action === 'reconciliation' && request.method === 'GET') result = ownerReconciliation(sessionOwner(token(request)));
    else if (action === 'reconcile' && request.method === 'POST') {
      const owner = sessionOwner(token(request));
      result = resolveLiveEvent(owner, await readBody(request));
    }
    else if (action === 'disbursements' && request.method === 'GET') result = disbursementOverview(sessionOwner(token(request)));
    else if (action === 'disbursement' && request.method === 'POST') {
      const owner = sessionOwner(token(request));
      const body = await readBody(request);
      const op = typeof body.op === 'string' && Object.hasOwn(DISBURSEMENT_OPS, body.op) ? DISBURSEMENT_OPS[body.op as keyof typeof DISBURSEMENT_OPS] : null;
      if (!op) throw new FiatError(400, 'Thao tác không hợp lệ.');
      result = op(owner, body);
    }
    else if (action === 'logout' && request.method === 'POST') {
      logoutOwner(token(request));
      headers.set('Set-Cookie', cookie('', 0));
      result = { ok: true };
    } else if (action === 'funds' && request.method === 'POST') {
      result = createOwnerFund(token(request), await readBody(request));
    } else if ((action === 'register' || action === 'login') && request.method === 'POST') {
      const body = await readBody(request);
      limitOwnerAttempts(body.username);
      if (action === 'register') result = { user: await registerOwner(body) };
      else {
        const session = await loginOwner(body);
        headers.set('Set-Cookie', cookie(session, 28800));
        result = { ok: true };
      }
    } else throw new FiatError(404, 'Không tìm thấy chức năng.');
    return Response.json(result, { headers });
  } catch (error) {
    return Response.json({ error: error instanceof FiatError ? error.message : 'Không thể xử lý yêu cầu.' },
      { status: error instanceof FiatError ? error.status : 500, headers: { 'Cache-Control': 'no-store' } });
  }
}
