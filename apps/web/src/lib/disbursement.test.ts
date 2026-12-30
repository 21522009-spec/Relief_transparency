import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createLiveOrder, fundIncomeVnd, receiveLive, type LiveConnection } from './live-donations';
import { createProposal, disbursementEnabled, disbursementOverview, publicDisbursements } from './disbursement-store';
import { ownerApi } from './owner-api';

// Disbursement proposals, 3-of-5, end to end through the owner API. Synthetic data only.
const KEYS = ['OWNER_PORTAL_MODE', 'OWNER_PUBLIC_ORIGIN', 'OWNER_DB_PATH', 'LIVE_CONNECTIONS_PATH', 'LIVE_DONATIONS_DB_PATH', 'LIVE_WEBHOOK_SYNTHETIC_A', 'DISBURSEMENT_MODE', 'DISBURSEMENT_DB_PATH'];
const vnToday = (ms = Date.now()) => new Date(ms + 7 * 3600_000).toISOString().slice(0, 10);

test('disbursement: 3 of 5 other people approve the same content, edits reset approvals, the cap and gate hold', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'relief-disb-'));
  const prior = KEYS.map(k => process.env[k]);
  Object.assign(process.env, { OWNER_PORTAL_MODE: 'local-preview', OWNER_DB_PATH: join(dir, 'owners.sqlite'), LIVE_CONNECTIONS_PATH: join(dir, 'connections.json'),
    LIVE_DONATIONS_DB_PATH: join(dir, 'live.sqlite'), LIVE_WEBHOOK_SYNTHETIC_A: 'synthetic-A-'.repeat(8), DISBURSEMENT_MODE: 'simulation', DISBURSEMENT_DB_PATH: join(dir, 'disb.sqlite') });
  delete process.env.OWNER_PUBLIC_ORIGIN;
  const call = async (action: string, cookie = '', payload?: Record<string, unknown>) => {
    const method = payload ? 'POST' : 'GET';
    const headers: Record<string, string> = { host: 'localhost:3100', ...(cookie ? { cookie } : {}), ...(payload ? { origin: 'http://localhost:3100', 'content-type': 'application/json' } : {}) };
    const response = await ownerApi(new Request(`http://localhost:3100/api/owners/${action}`, { method, headers, body: payload ? JSON.stringify(payload) : undefined }), action);
    return { status: response.status, body: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] ?? '' };
  };
  const op = (cookie: string, name: string, body: Record<string, unknown>) => call('disbursement', cookie, { op: name, ...body });
  try {
    const people: Record<string, { id: string; cookie: string }> = {};
    for (const who of ['owner', 'a1', 'a2', 'a3', 'a4', 'a5', 'outsider']) {
      const reg = await call('register', '', { username: `synthetic-${who}`, name: `Synthetic ${who}`, password: 'synthetic-test-pass' });
      assert.equal(reg.status, 200, reg.body.error);
      const login = await call('login', '', { username: `synthetic-${who}`, password: 'synthetic-test-pass' });
      people[who] = { id: reg.body.user.id, cookie: login.cookie };
    }
    const { owner, a1, a2, a3, a4, a5, outsider } = people;
    const fundId = (await call('funds', owner.cookie, { name: 'Quỹ giả lập chi', purpose: 'Mục đích thử nghiệm đề nghị chi' })).body.id;
    const c: LiveConnection = { id: randomUUID(), ownerId: owner.id, fundId, name: 'Quỹ giả lập chi', bank: 'BIDV', parent: '0000000009', va: '96247000091234',
      holder: 'SYNTHETIC ONLY', secretEnv: 'LIVE_WEBHOOK_SYNTHETIC_A', enabled: true };
    writeFileSync(process.env.LIVE_CONNECTIONS_PATH!, JSON.stringify([c]));
    const token = randomBytes(32).toString('hex');
    const paid = createLiveOrder({ fundId, acceptRealMoney: true, lookupToken: token });
    const raw = Buffer.from(JSON.stringify({ id: 1, gateway: 'BIDV', accountNumber: c.parent, subAccount: c.va, transferType: 'in', code: null, referenceCode: 'SYN1', transferAmount: 1_000_000, content: paid.transferContent }));
    const t = String(Math.floor(Date.now() / 1000));
    receiveLive(c.id, raw, new Headers({ 'x-sepay-timestamp': t, 'x-sepay-signature': 'sha256=' + createHmac('sha256', process.env.LIVE_WEBHOOK_SYNTHETIC_A!).update(t + '.').update(raw).digest('hex') }));
    assert.equal(fundIncomeVnd(fundId), 1_000_000);
    const live = new DatabaseSync(process.env.LIVE_DONATIONS_DB_PATH!, { readOnly: true });
    const ledgerBefore = live.prepare('SELECT (SELECT COUNT(*) FROM live_orders) o, (SELECT COUNT(*) FROM live_events) e, (SELECT group_concat(status) FROM live_orders) s').get();
    live.close();

    const content = { fundId, recipientName: 'Trạm y tế giả lập', recipientBank: 'Ngân hàng giả lập', recipientAccount: '0123 456 789', purpose: 'Mua nước uống cho điểm sơ tán (giả lập)', deadline: vnToday() };
    // No group yet; owner is never an approver; unknown accounts and other owners are refused.
    assert.equal((await op(owner.cookie, 'create', { ...content, amountVnd: '100000' })).status, 409);
    assert.equal((await op(owner.cookie, 'invite', { fundId, username: 'synthetic-owner' })).status, 400);
    assert.equal((await op(owner.cookie, 'invite', { fundId, username: 'nobody-here' })).status, 404);
    assert.equal((await op(a1.cookie, 'invite', { fundId, username: 'synthetic-a2' })).status, 404);
    assert.equal((await op('', 'invite', { fundId, username: 'synthetic-a2' })).status, 401);
    for (const who of ['a1', 'a2', 'a3', 'a4', 'a5']) assert.equal((await op(owner.cookie, 'invite', { fundId, username: `@synthetic-${who}` })).status, 200);
    assert.equal((await op(owner.cookie, 'invite', { fundId, username: 'synthetic-outsider' })).status, 409);
    assert.equal((await op(outsider.cookie, 'respond', { fundId, accept: true })).status, 404);
    for (const p of [a1, a2, a3, a4]) assert.equal((await op(p.cookie, 'respond', { fundId, accept: true })).status, 200);
    assert.equal((await op(a5.cookie, 'respond', { fundId, accept: false })).status, 200);
    assert.equal((await op(a5.cookie, 'respond', { fundId, accept: true })).status, 404);
    assert.equal((await op(owner.cookie, 'create', { ...content, amountVnd: '100000' })).status, 409, '4 of 5 is not a group');
    assert.equal((await op(owner.cookie, 'invite', { fundId, username: 'synthetic-a5' })).status, 200);
    assert.equal((await op(a5.cookie, 'respond', { fundId, accept: true })).status, 200);
    assert.equal((await call('disbursements', owner.cookie)).body.myFunds[0].ready, true);

    // Spending cap: income minus everything pending, approved or reported.
    assert.equal((await op(owner.cookie, 'create', { ...content, amountVnd: '1.500.000' })).status, 409);
    const p1 = (await op(owner.cookie, 'create', { ...content, amountVnd: '600.000' })).body.id;
    assert.equal((await op(owner.cookie, 'create', { ...content, amountVnd: '500000' })).status, 409);
    const p2 = (await op(owner.cookie, 'create', { ...content, amountVnd: '400000', recipientName: 'Đơn vị giả lập B' })).body.id;
    assert.ok(p1 && p2);

    const view = async (who: { cookie: string }, id: string) => (await call('disbursements', who.cookie)).body.proposals.find((p: { id: string }) => p.id === id);
    const vote = async (who: { cookie: string }, id: string, decision: string, note = '', override: Record<string, unknown> = {}) => {
      const p = await view(who, id) ?? { version: 1, contentHash: 'x' };
      return op(who.cookie, 'vote', { id, version: p.version, contentHash: p.contentHash, decision, note, ...override });
    };
    assert.equal((await vote(owner, p1, 'approve')).status, 404, 'owner is not in the group');
    assert.equal((await vote(outsider, p1, 'approve')).status, 404);
    assert.equal(await view(outsider, p1), undefined, 'outsiders do not see proposals');
    assert.equal((await vote(a1, p1, 'approve', '', { contentHash: '0'.repeat(64) })).status, 409, 'vote must bind the content seen');
    assert.equal((await vote(a1, p1, 'approve')).status, 200);
    assert.equal((await vote(a1, p1, 'approve')).status, 409, 'one vote per person');
    assert.equal((await vote(a2, p1, 'approve')).status, 200);
    const seenByA3 = await view(a3, p1);

    // Editing creates version 2; the two approvals stop counting; a stale vote is refused.
    assert.equal((await op(a1.cookie, 'edit', { ...content, id: p1, amountVnd: '550000' })).status, 404, 'only the proposer edits');
    assert.equal((await op(owner.cookie, 'edit', { ...content, id: p1, amountVnd: '550000' })).body.version, 2);
    assert.equal((await view(owner, p1)).approvals, 0);
    assert.equal((await op(a3.cookie, 'vote', { id: p1, version: seenByA3.version, contentHash: seenByA3.contentHash, decision: 'approve' })).status, 409);
    for (const p of [a1, a2]) assert.equal((await vote(p, p1, 'approve')).body.status, 'pending');
    assert.equal((await vote(a3, p1, 'approve')).body.status, 'approved');
    assert.equal((await vote(a4, p1, 'approve')).status, 409, 'closed after quorum');
    assert.equal((await op(owner.cookie, 'edit', { ...content, id: p1, amountVnd: '1000' })).status, 409, 'approved content is frozen');

    // Report: only the fund owner, only after quorum, past dates only, a bank reference used once.
    assert.equal((await op(a1.cookie, 'report', { id: p1, transferRef: 'FT26365SYN001', transferDate: vnToday() })).status, 404);
    assert.equal((await op(owner.cookie, 'report', { id: p2, transferRef: 'FT26365SYN001', transferDate: vnToday() })).status, 409);
    assert.equal((await op(owner.cookie, 'report', { id: p1, transferRef: 'FT26365SYN001', transferDate: vnToday(Date.now() + 3 * 86_400_000) })).status, 400);
    assert.equal((await op(owner.cookie, 'report', { id: p1, transferRef: 'FT26365SYN001', transferDate: vnToday(), note: 'đã chuyển (giả lập)' })).status, 200);
    assert.equal((await view(a1, p1)).status, 'reported');
    assert.equal((await op(owner.cookie, 'cancel', { id: p1 })).status, 409, 'a reported transfer cannot be cancelled away');

    // Three rejections close a proposal (only 2 approvals would remain possible). A rejection needs a reason.
    assert.equal((await vote(a1, p2, 'reject')).status, 400);
    for (const p of [a1, a2]) assert.equal((await vote(p, p2, 'reject', 'Thiếu báo giá (giả lập)')).body.status, 'pending');
    assert.equal((await vote(a3, p2, 'reject', 'Thiếu báo giá (giả lập)')).body.status, 'rejected');
    const owned = (await call('disbursements', owner.cookie)).body.myFunds[0];
    assert.deepEqual([owned.incomeVnd, owned.committedVnd, owned.reportedVnd, owned.availableVnd], [1_000_000, 0, 550_000, 450_000]);

    // A pending proposal past its deadline expires and frees its reservation.
    const p3 = createProposal(owner.id, { ...content, amountVnd: '450000' }).id;
    const later = disbursementOverview(owner.id, Date.now() + 2 * 86_400_000);
    assert.equal(later.enabled && later.proposals.find(p => p.id === p3)?.status, 'expired');

    // Public view: no full account, no voter names or notes, no content hash or bank reference.
    const pub = publicDisbursements();
    assert.equal(pub.enabled && pub.proposals.length, 3);
    const text = JSON.stringify(pub);
    for (const secret of ['0123456789', '0123 456 789', 'Synthetic a1', 'Thiếu báo giá', 'FT26365SYN001', 'đã chuyển (giả lập)', seenByA3.contentHash, owner.id]) assert.ok(!text.includes(secret), secret);
    assert.ok(text.includes('"accountLastFour":"6789"'));

    // History is append-only; recorded votes are final.
    const disb = new DatabaseSync(process.env.DISBURSEMENT_DB_PATH!);
    assert.throws(() => disb.exec("UPDATE disb_log SET kind='x'"), /append-only/);
    assert.throws(() => disb.exec("DELETE FROM disb_log"), /append-only/);
    assert.throws(() => disb.exec("UPDATE disb_votes SET decision='approve'"), /final/);
    assert.throws(() => disb.exec('UPDATE disb_versions SET amount=1'), /immutable/);
    disb.close();

    // The live ledger was only read.
    const after = new DatabaseSync(process.env.LIVE_DONATIONS_DB_PATH!, { readOnly: true });
    assert.deepEqual(after.prepare('SELECT (SELECT COUNT(*) FROM live_orders) o, (SELECT COUNT(*) FROM live_events) e, (SELECT group_concat(status) FROM live_orders) s').get(), ledgerBefore);
    after.close();

    // Hard gate: Azure's public-draft never enables it, whatever DISBURSEMENT_MODE says.
    Object.assign(process.env, { OWNER_PORTAL_MODE: 'public-draft' });
    assert.equal(disbursementEnabled(), false);
    assert.deepEqual(publicDisbursements(), { enabled: false });
    assert.throws(() => createProposal(owner.id, { ...content, amountVnd: '1000' }), /đang chờ/);
    process.env.OWNER_PORTAL_MODE = 'local-preview';
    delete process.env.DISBURSEMENT_MODE;
    assert.equal(disbursementEnabled(), false);
    assert.equal((await call('disbursements', owner.cookie)).body.enabled, false);
  } finally {
    KEYS.forEach((k, i) => { if (prior[i] === undefined) delete process.env[k]; else process.env[k] = prior[i]; });
    rmSync(dir, { recursive: true, force: true });
  }
});
