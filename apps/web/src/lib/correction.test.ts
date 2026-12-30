import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createLiveOrder, receiveLive } from './live-donations';
import { classifyOutflow, correctOutflow, createProposal, disbursementOverview, inviteApprover, publicDisbursements, reportTransfer, respondInvitation, voteProposal } from './disbursement-store';

// Correcting a wrong outflow classification. Synthetic data only.
const KEYS = ['OWNER_PORTAL_MODE', 'OWNER_DB_PATH', 'LIVE_CONNECTIONS_PATH', 'LIVE_DONATIONS_DB_PATH', 'LIVE_WEBHOOK_SYNTHETIC_A', 'DISBURSEMENT_MODE', 'DISBURSEMENT_DB_PATH', 'VOUCHER_DIR'];

test('corrections: old classification kept, proposals released and re-matched, figures follow, limited and public', () => {
  const dir = mkdtempSync(join(tmpdir(), 'relief-correction-'));
  const prior = KEYS.map(k => process.env[k]);
  Object.assign(process.env, { OWNER_PORTAL_MODE: 'local-preview', OWNER_DB_PATH: join(dir, 'owners.sqlite'), LIVE_CONNECTIONS_PATH: join(dir, 'connections.json'),
    LIVE_DONATIONS_DB_PATH: join(dir, 'live.sqlite'), LIVE_WEBHOOK_SYNTHETIC_A: 'synthetic-A-'.repeat(8), DISBURSEMENT_MODE: 'simulation', DISBURSEMENT_DB_PATH: join(dir, 'disb.sqlite') });
  delete process.env.VOUCHER_DIR;
  try {
    const owner = randomUUID(), approvers = [0, 1, 2, 3, 4].map(() => randomUUID()), fundId = randomUUID();
    const owners = new DatabaseSync(process.env.OWNER_DB_PATH!);
    owners.exec('CREATE TABLE owner_users(id TEXT PRIMARY KEY, username TEXT, name TEXT); CREATE TABLE owner_funds(id TEXT PRIMARY KEY, owner_id TEXT, name TEXT, purpose TEXT, created_at TEXT);');
    for (const [id, u] of [[owner, 'owner'], ...approvers.map((id, i) => [id, `a${i}`])]) owners.prepare('INSERT INTO owner_users VALUES (?,?,?)').run(id, `synthetic-${u}`, `Synthetic ${u}`);
    owners.prepare('INSERT INTO owner_funds VALUES (?,?,?,?,?)').run(fundId, owner, 'Quỹ giả lập', 'Thử đính chính', new Date().toISOString());
    owners.close();
    const c = { id: randomUUID(), ownerId: owner, fundId, name: 'Quỹ giả lập', bank: 'BIDV', parent: '0000000008', va: '96247000000081234', holder: 'SYNTHETIC ONLY', secretEnv: 'LIVE_WEBHOOK_SYNTHETIC_A', enabled: true };
    writeFileSync(process.env.LIVE_CONNECTIONS_PATH!, JSON.stringify([c]));
    let eventId = 1;
    const webhook = (fields: Record<string, unknown>) => {
      const id = eventId++;
      const raw = Buffer.from(JSON.stringify({ id, gateway: 'BIDV', accountNumber: c.parent, subAccount: c.va, code: null, referenceCode: `SYNC${id}`, content: 'x', ...fields }));
      const t = String(Math.floor(Date.now() / 1000));
      receiveLive(c.id, raw, new Headers({ 'x-sepay-timestamp': t, 'x-sepay-signature': 'sha256=' + createHmac('sha256', process.env.LIVE_WEBHOOK_SYNTHETIC_A!).update(t + '.').update(raw).digest('hex') }));
      return `${c.id}:${id}`;
    };
    const order = createLiveOrder({ fundId, acceptRealMoney: true, lookupToken: randomBytes(32).toString('hex') });
    webhook({ transferType: 'in', transferAmount: 1_000_000, content: order.transferContent });
    approvers.forEach((a, i) => { inviteApprover(owner, { fundId, username: `synthetic-a${i}` }); respondInvitation(a, { fundId, accept: true }); });
    const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
    const make = (amountVnd: string, recipientName: string, ref: string) => {
      const id = createProposal(owner, { fundId, recipientName, recipientBank: 'Ngân hàng giả lập', recipientAccount: '0123456789', purpose: 'Chi thử nghiệm (giả lập)', amountVnd, deadline: today }).id;
      approvers.slice(0, 3).forEach(a => { const v = disbursementOverview(a); const p = v.enabled ? v.proposals.find(x => x.id === id)! : null; voteProposal(a, { id, version: p!.version, contentHash: p!.contentHash, decision: 'approve' }); });
      reportTransfer(owner, { id, transferRef: ref, transferDate: today });
      return id;
    };
    const pA = make('300000', 'Đơn vị A', 'FTSYNA0001'), pB = make('200000', 'Đơn vị B', 'FTSYNB0001');
    const out300 = webhook({ transferType: 'out', transferAmount: 300_000 }), out200 = webhook({ transferType: 'out', transferAmount: 200_000 });

    const status = (fn: () => unknown, code: number) => assert.throws(fn, (e: { status: number }) => e.status === code);
    const fix = (key: string, kind: string, proposalId?: string, reason = 'Bấm nhầm khi phân loại (giả lập)', who = owner) => correctOutflow(who, { fundId, key, kind, proposalId, reason });
    const state = () => {
      const v = disbursementOverview(owner);
      if (!v.enabled) throw new Error('disabled');
      const f = v.myFunds[0], st = Object.fromEntries(v.proposals.map(p => [p.id, p.status]));
      return { spent: f.spentVnd, unexplained: f.unexplainedVnd, available: f.availableVnd, a: st[pA], b: st[pB], o300: f.outflows.find(o => o.key === out300)! };
    };

    status(() => fix(out300, 'not-fund'), 404);                                        // not classified yet
    // The owner mistakenly matches the 300 000 ₫ outflow to B, and marks the 200 000 ₫ one personal.
    classifyOutflow(owner, { fundId, key: out300, kind: 'proposal', proposalId: pB, note: 'Khớp biên lai (giả lập)' });
    classifyOutflow(owner, { fundId, key: out200, kind: 'not-fund', note: 'Tưởng là chi cá nhân (giả lập)' });
    let s = state();
    assert.deepEqual([s.a, s.b, s.spent, s.unexplained], ['reported', 'needs_explanation', 300_000, 300_000]);

    status(() => fix(out300, 'proposal', pA, 'ngắn'), 400);                            // reason too short
    status(() => fix(out300, 'proposal', pA, undefined, approvers[0]), 404);            // only the owner
    status(() => fix(out200, 'not-fund'), 400);                                         // nothing changes
    status(() => fix(out300, 'proposal', pB), 400);

    // 300 000 ₫ really was A's transfer: B goes back to waiting for its bank match.
    assert.equal(fix(out300, 'proposal', pA, 'Bấm nhầm đề nghị, đúng là Đơn vị A (giả lập)').status, 'reconciled');
    s = state();
    assert.deepEqual([s.a, s.b, s.spent, s.unexplained], ['reconciled', 'reported', 300_000, 0]);
    assert.equal(s.o300.corrections.length, 1);
    assert.equal(s.o300.corrections[0].oldNote, 'Khớp biên lai (giả lập)');
    assert.equal(s.o300.correctionsLeft, 2);
    // The 200 000 ₫ "personal" outflow was B's transfer after all.
    assert.equal(fix(out200, 'proposal', pB, 'Không phải chi cá nhân, là chuyển cho Đơn vị B (giả lập)').status, 'reconciled');
    s = state();
    assert.deepEqual([s.a, s.b, s.spent, s.available], ['reconciled', 'reconciled', 500_000, 500_000]);
    status(() => fix(out300, 'proposal', pB), 409);                                     // B already has its outflow

    // At most three corrections per outflow.
    fix(out300, 'unexplained', undefined, 'Lần đính chính thứ hai (giả lập)');
    assert.equal(state().a, 'reported');
    fix(out300, 'proposal', pA, 'Lần đính chính thứ ba (giả lập)');
    status(() => fix(out300, 'not-fund', undefined, 'Lần đính chính thứ tư (giả lập)'), 409);
    assert.equal(state().o300.correctionsLeft, 0);

    // Public: every correction with amount, from/to and reason; never the private notes.
    const pub = publicDisbursements();
    assert.ok(pub.enabled);
    const f = pub.funds[0];
    assert.equal(f.corrections.length, 4);
    const first = f.corrections.at(-1)!;
    assert.deepEqual([first.amountVnd, first.from, first.to], ['300000', 'Cần giải trình (đề nghị chi cho Đơn vị B)', 'Đã đối soát (đề nghị chi cho Đơn vị A)']);
    assert.equal(first.reason, 'Bấm nhầm đề nghị, đúng là Đơn vị A (giả lập)');
    const text = JSON.stringify(pub);
    for (const secret of ['Khớp biên lai', 'Tưởng là chi cá nhân', out300]) assert.ok(!text.includes(secret), secret);
    const history = disbursementOverview(owner);
    assert.ok(history.enabled && history.proposals.find(p => p.id === pB)!.history.some(h => /không còn gắn/.test(h.what)));

    // Database: no change without a matching correction record; corrections are append-only.
    const db = new DatabaseSync(process.env.DISBURSEMENT_DB_PATH!);
    assert.throws(() => db.exec("UPDATE disb_outflows SET status='not-fund', kind='not-fund', proposal_id=NULL"), /final/);
    assert.throws(() => db.exec('UPDATE disb_outflows SET amount=1'), /final/);
    assert.throws(() => db.exec("UPDATE disb_outflow_corrections SET reason='x'"), /append-only/);
    assert.throws(() => db.exec('DELETE FROM disb_outflow_corrections'), /append-only/);
    db.close();
  } finally {
    KEYS.forEach((k, i) => { if (prior[i] === undefined) delete process.env[k]; else process.env[k] = prior[i]; });
    rmSync(dir, { recursive: true, force: true });
  }
});
