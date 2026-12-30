import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createLiveOrder, receiveLive } from './live-donations';
import { addVoucher, classifyOutflow, createProposal, disbursementOverview, inviteApprover, publicDisbursements, reportTransfer, respondInvitation, voteProposal } from './disbursement-store';

// Bank "out" notifications matched to approved proposals. Synthetic data only.
const KEYS = ['OWNER_PORTAL_MODE', 'OWNER_DB_PATH', 'LIVE_CONNECTIONS_PATH', 'LIVE_DONATIONS_DB_PATH', 'LIVE_WEBHOOK_SYNTHETIC_A', 'LIVE_WEBHOOK_SYNTHETIC_B', 'DISBURSEMENT_MODE', 'DISBURSEMENT_DB_PATH', 'VOUCHER_DIR'];

test('outflows: matched once, mismatches and early transfers need explanation, never counted twice', () => {
  const dir = mkdtempSync(join(tmpdir(), 'relief-outflow-'));
  const prior = KEYS.map(k => process.env[k]);
  Object.assign(process.env, { OWNER_PORTAL_MODE: 'local-preview', OWNER_DB_PATH: join(dir, 'owners.sqlite'), LIVE_CONNECTIONS_PATH: join(dir, 'connections.json'),
    LIVE_DONATIONS_DB_PATH: join(dir, 'live.sqlite'), LIVE_WEBHOOK_SYNTHETIC_A: 'synthetic-A-'.repeat(8), LIVE_WEBHOOK_SYNTHETIC_B: 'synthetic-B-'.repeat(8),
    DISBURSEMENT_MODE: 'simulation', DISBURSEMENT_DB_PATH: join(dir, 'disb.sqlite') });
  delete process.env.VOUCHER_DIR;
  try {
    const owner = randomUUID(), other = randomUUID(), approvers = [0, 1, 2, 3, 4].map(() => randomUUID());
    const fundId = randomUUID(), otherFund = randomUUID();
    const owners = new DatabaseSync(process.env.OWNER_DB_PATH!);
    owners.exec('CREATE TABLE owner_users(id TEXT PRIMARY KEY, username TEXT, name TEXT); CREATE TABLE owner_funds(id TEXT PRIMARY KEY, owner_id TEXT, name TEXT, purpose TEXT, created_at TEXT);');
    for (const [id, u] of [[owner, 'owner'], [other, 'other'], ...approvers.map((id, i) => [id, `a${i}`])]) owners.prepare('INSERT INTO owner_users VALUES (?,?,?)').run(id, `synthetic-${u}`, `Synthetic ${u}`);
    owners.prepare('INSERT INTO owner_funds VALUES (?,?,?,?,?)').run(fundId, owner, 'Quỹ giả lập', 'Thử tiền ra', new Date().toISOString());
    owners.prepare('INSERT INTO owner_funds VALUES (?,?,?,?,?)').run(otherFund, other, 'Quỹ khác', 'Thử tiền ra', new Date().toISOString());
    owners.close();
    const conns = [[fundId, owner, 'A'], [otherFund, other, 'B']].map(([f, o, k], i) => ({ id: randomUUID(), ownerId: o, fundId: f, name: 'Quỹ giả lập', bank: 'BIDV',
      parent: `000000000${i}`, va: `9624700000${i}1234`, holder: 'SYNTHETIC ONLY', secretEnv: `LIVE_WEBHOOK_SYNTHETIC_${k}`, enabled: true }));
    writeFileSync(process.env.LIVE_CONNECTIONS_PATH!, JSON.stringify(conns));
    const [c, cOther] = conns;
    let id = 1;
    const send = (conn: typeof c, fields: Record<string, unknown>, at = Date.now()) => {
      const eventId = id++;
      const raw = Buffer.from(JSON.stringify({ id: eventId, gateway: 'BIDV', accountNumber: conn.parent, subAccount: conn.va, transferType: 'out', code: null, referenceCode: `SYN${eventId}`, content: 'chi', ...fields }));
      const t = String(Math.floor(at / 1000));
      receiveLive(conn.id, raw, new Headers({ 'x-sepay-timestamp': t, 'x-sepay-signature': 'sha256=' + createHmac('sha256', process.env[conn.secretEnv]!).update(t + '.').update(raw).digest('hex') }), at);
      return `${conn.id}:${eventId}`;
    };
    const order = createLiveOrder({ fundId, acceptRealMoney: true, lookupToken: randomBytes(32).toString('hex') });
    const incoming = send(c, { transferType: 'in', transferAmount: 1_000_000, content: order.transferContent });
    const early = send(c, { transferAmount: 100_000 }, Date.now() - 3_600_000);       // left the account an hour before any approval

    approvers.forEach((a, i) => { inviteApprover(owner, { fundId, username: `synthetic-a${i}` }); respondInvitation(a, { fundId, accept: true }); });
    const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
    const make = (amountVnd: string, recipientName: string) => createProposal(owner, { fundId, recipientName, recipientBank: 'Ngân hàng giả lập', recipientAccount: '0123456789', purpose: 'Chi thử nghiệm (giả lập)', amountVnd, deadline: today }).id;
    const approve = (pid: string) => approvers.slice(0, 3).forEach(a => {
      const v = disbursementOverview(a); const p = v.enabled ? v.proposals.find(x => x.id === pid)! : null;
      voteProposal(a, { id: pid, version: p!.version, contentHash: p!.contentHash, decision: 'approve' });
    });
    const p1 = make('300000', 'Đơn vị A'), p2 = make('200000', 'Đơn vị B'), p3 = make('100000', 'Đơn vị C'), p4 = make('50000', 'Đơn vị D');
    [p1, p2, p3].forEach(approve);
    [p1, p2, p3].forEach((pid, i) => reportTransfer(owner, { id: pid, transferRef: `FTSYN${i}0001`, transferDate: today }));
    const o1 = send(c, { transferAmount: 300_000 }), o2 = send(c, { transferAmount: 250_000 }), o3 = send(c, { transferAmount: 100_000 });
    const personal = send(c, { transferAmount: 54_321 }), left = send(c, { transferAmount: 77_777 }), foreign = send(cOther, { transferAmount: 10_000 });
    const live = new DatabaseSync(process.env.LIVE_DONATIONS_DB_PATH!, { readOnly: true });
    const ledger = () => live.prepare('SELECT COUNT(*) n, group_concat(outcome) o, group_concat(COALESCE(resolution,\'-\')) r FROM live_events').get();
    const before = ledger();

    const status = (fn: () => unknown, code: number) => assert.throws(fn, (e: { status: number }) => e.status === code);
    const classify = (key: string, kind: string, proposalId?: string, who = owner, note = 'Khớp biên lai (giả lập)') => classifyOutflow(who, { fundId, key, kind, proposalId, note });
    status(() => classify(o1, 'proposal', p1, approvers[0]), 404);                 // only the fund owner classifies
    status(() => classify(o1, 'proposal', p1, owner, 'x'), 400);                   // a reason is required
    status(() => classify(incoming, 'unexplained'), 404);                          // incoming money is not an outflow
    status(() => classify(foreign, 'unexplained'), 404);                           // another fund's outflow
    status(() => classify(o1, 'proposal', p4), 409);                               // not approved / not reported
    status(() => classify(o1, 'maybe'), 400);

    assert.equal(classify(o1, 'proposal', p1).status, 'reconciled');
    status(() => classify(o1, 'unexplained'), 409);                                // final
    status(() => classify(o3, 'proposal', p1), 409);                               // one outflow per proposal
    const mismatch = classify(o2, 'proposal', p2);
    assert.equal(mismatch.status, 'needs_explanation');
    assert.match(mismatch.reason!, /250\.000 ₫.*200\.000 ₫/);
    assert.match(classify(early, 'proposal', p3).reason!, /trước khi đề nghị đủ 3 người duyệt/);
    assert.equal(classify(o3, 'unexplained').status, 'needs_explanation');
    assert.equal(classify(personal, 'not-fund', undefined, owner, 'Chi tiêu cá nhân (giả lập)').status, 'not-fund');

    // Each outflow counts once; the matched proposals' own amounts no longer count; personal never.
    const mine = disbursementOverview(owner);
    const f = mine.enabled ? mine.myFunds[0] : null;
    assert.deepEqual([f!.incomeVnd, f!.committedVnd, f!.reportedVnd, f!.spentVnd, f!.unexplainedVnd, f!.availableVnd],
      [1_000_000, 50_000, 0, 750_000, 450_000, 200_000]);
    assert.equal(f!.outflows.filter(o => !o.status).length, 1);
    const statuses = mine.enabled ? Object.fromEntries(mine.proposals.map(p => [p.id, p.status])) : {};
    assert.deepEqual([statuses[p1], statuses[p2], statuses[p3], statuses[p4]], ['reconciled', 'needs_explanation', 'needs_explanation', 'pending']);
    status(() => createProposal(owner, { fundId, recipientName: 'Đơn vị E', recipientBank: 'Ngân hàng giả lập', recipientAccount: '0123456789', purpose: 'Chi thử nghiệm (giả lập)', amountVnd: '200001', deadline: today }), 409);

    // Approvers oversee every outflow, including "not the fund's".
    const a = disbursementOverview(approvers[4]);
    assert.ok(a.enabled && a.approverOf[0].outflows.some(o => o.amountVnd === 54_321 && o.status === 'not-fund' && o.note === 'Chi tiêu cá nhân (giả lập)'));

    // Public: totals, the unexplained outflow and counts; no notes, SePay ids or personal amounts.
    const pub = publicDisbursements();
    assert.ok(pub.enabled);
    const summary = pub.funds.find(x => x.spentVnd !== '0')!;
    assert.deepEqual([summary.spentVnd, summary.unexplainedVnd, summary.notFundCount, summary.unclassifiedCount], ['750000', '450000', 1, 1]);
    assert.deepEqual(summary.unexplained.map(x => x.amountVnd), ['100000']);
    const text = JSON.stringify(pub);
    for (const secret of ['54321', '77777', 'Khớp biên lai', 'Chi tiêu cá nhân', o1, c.id]) assert.ok(!text.includes(secret), secret);
    const p1Public = pub.proposals.find(p => p.recipientName === 'Đơn vị A')!;
    assert.equal(p1Public.statusText, 'Đã đối soát');
    assert.equal(p1Public.outflow.amountVnd, '300000');

    // Vouchers can still be posted after matching.
    addVoucher(owner, { proposalId: p1, label: 'Biên lai (giả lập)', type: 'application/pdf', redactionConfirmed: true, bytes: Buffer.from('%PDF-1.4\ntrailer<<>>\n%%EOF\n') });

    // Classification is final in the database too, and the live ledger was only read.
    const db = new DatabaseSync(process.env.DISBURSEMENT_DB_PATH!);
    assert.throws(() => db.exec("UPDATE disb_outflows SET status='reconciled'"), /final/);
    assert.throws(() => db.exec('DELETE FROM disb_outflows'), /final/);
    db.close();
    assert.deepEqual(ledger(), before);
    live.close();
    void left;
  } finally {
    KEYS.forEach((k, i) => { if (prior[i] === undefined) delete process.env[k]; else process.env[k] = prior[i]; });
    rmSync(dir, { recursive: true, force: true });
  }
});
