import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLiveOrder, lookupLiveOrder, OPEN_ORDER_TTL_MS, publicFundHistory, publicFundList, publicReceipt, receiveLive, type LiveConnection } from './live-donations';
import { ownerApi } from './owner-api';

// End to end with the real owners ledger and the owner API. Synthetic data only.
const KEYS = ['OWNER_PORTAL_MODE', 'OWNER_PUBLIC_ORIGIN', 'OWNER_DB_PATH', 'LIVE_CONNECTIONS_PATH', 'LIVE_DONATIONS_DB_PATH', 'LIVE_WEBHOOK_SYNTHETIC_A', 'LIVE_WEBHOOK_SYNTHETIC_B'];
const ORIGIN = 'https://owners.example.org';

test('owner reconciliation: only the fund owner decides once, accepted income gets a public receipt, notes stay private', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'relief-reconcile-'));
  const prior = KEYS.map(k => process.env[k]);
  Object.assign(process.env, { OWNER_PORTAL_MODE: 'public-draft', OWNER_PUBLIC_ORIGIN: ORIGIN, OWNER_DB_PATH: join(dir, 'owners.sqlite'),
    LIVE_CONNECTIONS_PATH: join(dir, 'connections.json'), LIVE_DONATIONS_DB_PATH: join(dir, 'live.sqlite'),
    LIVE_WEBHOOK_SYNTHETIC_A: 'synthetic-A-'.repeat(8), LIVE_WEBHOOK_SYNTHETIC_B: 'synthetic-B-'.repeat(8) });
  const call = async (action: string, method: 'GET' | 'POST', cookie = '', payload?: unknown) => {
    const headers: Record<string, string> = { host: 'owners.example.org', ...(cookie ? { cookie } : {}) };
    if (method === 'POST') Object.assign(headers, { origin: ORIGIN, 'content-type': 'application/json' });
    const response = await ownerApi(new Request(`http://localhost:3100/api/owners/${action}`, { method, headers, body: method === 'POST' ? JSON.stringify(payload ?? {}) : undefined }), action);
    return { status: response.status, body: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] ?? '' };
  };
  try {
    const owners: { id: string; cookie: string; fundId: string }[] = [];
    for (const who of ['alpha', 'beta']) {
      const reg = await call('register', 'POST', '', { username: `synthetic-${who}`, name: `Synthetic ${who}`, password: 'synthetic-test-pass' });
      assert.equal(reg.status, 200);
      const login = await call('login', 'POST', '', { username: `synthetic-${who}`, password: 'synthetic-test-pass' });
      const fund = await call('funds', 'POST', login.cookie, { name: 'Quỹ giả lập', purpose: `Mục đích thử nghiệm của ${who}` });
      owners.push({ id: reg.body.user.id, cookie: login.cookie, fundId: fund.body.id });
    }
    const connections: LiveConnection[] = owners.map((o, i) => ({ id: randomUUID(), ownerId: o.id, fundId: o.fundId, name: 'Quỹ giả lập', bank: 'BIDV',
      parent: `000000000${i}`, va: `9624700000${i}1234`, holder: 'SYNTHETIC ONLY', secretEnv: `LIVE_WEBHOOK_SYNTHETIC_${i ? 'B' : 'A'}`, enabled: true }));
    writeFileSync(process.env.LIVE_CONNECTIONS_PATH!, JSON.stringify(connections));
    const [a, b] = connections;
    const now = Date.now();
    const send = (c: LiveConnection, e: Record<string, unknown>, at = now) => {
      const raw = Buffer.from(JSON.stringify({ gateway: 'BIDV', accountNumber: c.parent, subAccount: c.va, transferType: 'in', code: null, ...e }));
      const t = String(Math.floor(at / 1000));
      receiveLive(c.id, raw, new Headers({ 'x-sepay-timestamp': t, 'x-sepay-signature': 'sha256=' + createHmac('sha256', process.env[c.secretEnv]!).update(t + '.').update(raw).digest('hex') }), at);
    };
    const order = (c: LiveConnection) => { const token = randomBytes(32).toString('hex'); return { token, ...createLiveOrder({ fundId: c.fundId, acceptRealMoney: true, lookupToken: token }, now) }; };

    const paid = order(a);
    send(a, { id: 1, referenceCode: 'R1', transferAmount: 50000, content: paid.transferContent });            // auto
    send(a, { id: 2, referenceCode: 'R2', transferAmount: 20000, content: paid.transferContent });            // second payment
    send(a, { id: 3, referenceCode: 'R3', transferAmount: 15000, content: 'ung ho quy' });                    // no code
    const late = order(a);
    send(a, { id: 4, referenceCode: 'R4', transferAmount: 30000, content: late.transferContent }, now + OPEN_ORDER_TTL_MS + 1);
    send(a, { id: 5, referenceCode: 'R5', transferAmount: 99000, content: 'chuyen nham' });                   // will be rejected
    send(a, { id: 6, referenceCode: 'R6', transferType: 'out', transferAmount: 40000, content: 'chi' });       // outgoing
    send(b, { id: 7, referenceCode: 'R7', transferAmount: 11000, content: 'beta' });

    assert.equal(publicFundHistory(a.fundId).income.unresolvedNotificationCount, 4);
    assert.equal(publicFundHistory(a.fundId).income.confirmedAmountVnd, '50000');

    // Anonymous and cross-owner access are refused.
    assert.equal((await call('reconciliation', 'GET')).status, 401);
    const listA = await call('reconciliation', 'GET', owners[0].cookie);
    assert.equal(listA.status, 200);
    assert.deepEqual(listA.body.items.map((i: { eventId: string }) => i.eventId).sort(), ['2', '3', '4', '5']);
    assert.deepEqual(listA.body.outgoing.map((i: { eventId: string }) => i.eventId), ['6']);
    const listB = await call('reconciliation', 'GET', owners[1].cookie);
    assert.deepEqual(listB.body.items.map((i: { eventId: string }) => i.eventId), ['7']);
    const key = (id: string) => listA.body.items.find((i: { eventId: string }) => i.eventId === id).key;
    assert.equal((await call('reconcile', 'POST', owners[1].cookie, { key: key('3'), decision: 'accept', note: 'not my fund' })).status, 404);
    assert.equal((await call('reconcile', 'POST', '', { key: key('3'), decision: 'accept', note: 'anonymous' })).status, 401);

    // Validation: a note is required; outgoing money cannot be turned into income.
    assert.equal((await call('reconcile', 'POST', owners[0].cookie, { key: key('3'), decision: 'accept', note: '' })).status, 400);
    assert.equal((await call('reconcile', 'POST', owners[0].cookie, { key: listA.body.outgoing[0].key, decision: 'accept', note: 'try outgoing' })).status, 409);
    assert.equal((await call('reconcile', 'POST', owners[0].cookie, { key: key('3'), decision: 'maybe', note: 'hmm hmm' })).status, 400);

    const privateNote = 'Khop sao ke luc 9:05 - ghi chu rieng';
    const accepted = await call('reconcile', 'POST', owners[0].cookie, { key: key('3'), decision: 'accept', note: privateNote });
    assert.equal(accepted.status, 200);
    assert.match(accepted.body.receiptId, /^PG[0-9A-F]{16}$/);
    // Decisions are final: a repeat or a change of mind is refused, never a second receipt.
    assert.equal((await call('reconcile', 'POST', owners[0].cookie, { key: key('3'), decision: 'accept', note: privateNote })).status, 409);
    assert.equal((await call('reconcile', 'POST', owners[0].cookie, { key: key('3'), decision: 'reject', note: 'changed mind' })).status, 409);
    assert.equal((await call('reconcile', 'POST', owners[0].cookie, { key: key('2'), decision: 'accept', note: 'nguoi gui chuyen them' })).status, 200);
    assert.equal((await call('reconcile', 'POST', owners[0].cookie, { key: key('4'), decision: 'accept', note: 'den muon, da xac minh' })).status, 200);
    assert.equal((await call('reconcile', 'POST', owners[0].cookie, { key: key('5'), decision: 'reject', note: 'tien ca nhan, khong phai ung ho' })).status, 200);

    const history = publicFundHistory(a.fundId);
    assert.equal(history.income.confirmedAmountVnd, String(50000 + 15000 + 20000 + 30000));
    assert.equal(history.income.confirmedCount, 4);
    assert.equal(history.income.manualCount, 3);
    assert.equal(history.income.unresolvedNotificationCount, 0);
    assert.equal(history.income.rejectedNotificationCount, 1);
    assert.equal(history.income.receipts.filter(r => r.source === 'owner-reconciled').length, 3);
    assert.equal(history.fund.purpose, 'Mục đích thử nghiệm của alpha');
    assert.equal(history.fund.organizer, 'Synthetic alpha');
    assert.equal(publicFundHistory(b.fundId).income.confirmedAmountVnd, '0');

    const receipt = publicReceipt(accepted.body.receiptId);
    assert.equal(receipt.source, 'owner-reconciled');
    assert.equal(receipt.amountVnd, '15000');
    assert.equal(receipt.fundId, a.fundId);
    const published = JSON.stringify([history, receipt, publicFundList()]);
    for (const secret of [privateNote, 'ghi chu', a.parent, a.va, owners[0].id, 'R3', paid.transferContent]) assert.ok(!published.includes(secret), `leaked ${secret}`);

    // The donor whose payment arrived late now sees it as received.
    const donor = lookupLiveOrder(late.token, now + OPEN_ORDER_TTL_MS + 2);
    assert.equal(donor.status, 'confirmed');
    assert.equal(donor.receivedAmountVnd, '30000');

    const list = publicFundList();
    assert.equal(list.funds.length, 2);
    assert.equal(list.funds.find(f => f.id === a.fundId)?.confirmedAmountVnd, '115000');
  } finally {
    KEYS.forEach((k, i) => { if (prior[i] === undefined) delete process.env[k]; else process.env[k] = prior[i]; });
    rmSync(dir, { recursive: true, force: true });
  }
});
