import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createLiveOrder, publicReceipt, receiveLive, resolveLiveEvent } from './live-donations';
import { appendRecords, chainHead, GENESIS, leafHash, liveRecords, markConfirmed, markFailed, markSent, merkleProof, merkleRoot, nextBatch,
  openAnchors, receiptAnchor, verifyMerkle } from './anchor-core';

const h = (s: string) => '0x' + createHash('sha256').update(s).digest('hex');

test('merkle proofs verify for every leaf of odd and even batches, and fail when anything changes', () => {
  for (let n = 1; n <= 9; n++) {
    const leaves = Array.from({ length: n }, (_, i) => h(`leaf-${i}`));
    const root = merkleRoot(leaves);
    if (n === 1) assert.equal(root, leaves[0]);
    leaves.forEach((leaf, i) => {
      const proof = merkleProof(leaves, i);
      assert.ok(verifyMerkle(leaf, proof, root), `n=${n} i=${i}`);
      assert.ok(!verifyMerkle(h('other'), proof, root));
      if (proof.length) assert.ok(!verifyMerkle(leaf, [{ ...proof[0], hash: h('tampered') }, ...proof.slice(1)], root));
    });
  }
  assert.throws(() => merkleRoot([]));
  // The leaf format is part of the public verification: payload key order must not matter, every value must.
  assert.equal(leafHash('receipt', 'PG1', { b: '2', a: '1' }, 's'), leafHash('receipt', 'PG1', { a: '1', b: '2' }, 's'));
  assert.notEqual(leafHash('receipt', 'PG1', { a: '1' }, 's'), leafHash('receipt', 'PG1', { a: '1' }, 't'));
});

test('anchor ledger: reads the live ledger without changing it, append-only, batches resume and verify against public receipts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'relief-anchor-'));
  const keys = ['OWNER_PORTAL_MODE', 'OWNER_DB_PATH', 'LIVE_CONNECTIONS_PATH', 'LIVE_DONATIONS_DB_PATH', 'LIVE_WEBHOOK_SYNTHETIC_A', 'ANCHOR_DB_PATH', 'ANCHOR_EXPLORER_URL'];
  const prior = keys.map(k => process.env[k]);
  Object.assign(process.env, { OWNER_PORTAL_MODE: 'local-preview', OWNER_DB_PATH: join(dir, 'owners.sqlite'), LIVE_CONNECTIONS_PATH: join(dir, 'connections.json'), LIVE_DONATIONS_DB_PATH: join(dir, 'live.sqlite'),
    LIVE_WEBHOOK_SYNTHETIC_A: 'synthetic-A-'.repeat(8), ANCHOR_DB_PATH: join(dir, 'anchors.sqlite') });
  delete process.env.ANCHOR_EXPLORER_URL;
  try {
    const owner = randomUUID(), fundId = randomUUID();
    const owners = new DatabaseSync(process.env.OWNER_DB_PATH!);
    owners.exec('CREATE TABLE owner_users(id TEXT PRIMARY KEY, username TEXT, name TEXT); CREATE TABLE owner_funds(id TEXT PRIMARY KEY, owner_id TEXT, name TEXT, purpose TEXT, created_at TEXT);');
    owners.prepare('INSERT INTO owner_users VALUES (?,?,?)').run(owner, 'synthetic-owner', 'Synthetic owner');
    owners.prepare('INSERT INTO owner_funds VALUES (?,?,?,?,?)').run(fundId, owner, 'Quỹ giả lập', 'Thử ghi dấu', new Date().toISOString());
    owners.close();
    const c = { id: randomUUID(), ownerId: owner, fundId, name: 'Quỹ giả lập', bank: 'BIDV', parent: '0000000009', va: '96247000000091234', holder: 'SYNTHETIC ONLY', secretEnv: 'LIVE_WEBHOOK_SYNTHETIC_A', enabled: true };
    writeFileSync(process.env.LIVE_CONNECTIONS_PATH!, JSON.stringify([c]));
    let eventId = 1;
    const webhook = (fields: Record<string, unknown>) => {
      const id = eventId++;
      const raw = Buffer.from(JSON.stringify({ id, gateway: 'BIDV', accountNumber: c.parent, subAccount: c.va, code: null, referenceCode: `SYNA${id}`, content: 'x', ...fields }));
      const t = String(Math.floor(Date.now() / 1000));
      receiveLive(c.id, raw, new Headers({ 'x-sepay-timestamp': t, 'x-sepay-signature': 'sha256=' + createHmac('sha256', process.env.LIVE_WEBHOOK_SYNTHETIC_A!).update(t + '.').update(raw).digest('hex') }));
      return `${c.id}:${id}`;
    };
    const order = createLiveOrder({ fundId, acceptRealMoney: true, lookupToken: randomBytes(32).toString('hex') });
    webhook({ transferType: 'in', transferAmount: 50_000, content: order.transferContent });          // matched automatically
    const stray = webhook({ transferType: 'in', transferAmount: 20_000, content: 'khong co ma' });   // owner accepts it
    const personal = webhook({ transferType: 'in', transferAmount: 7_000, content: 'tien rieng' });  // owner rejects it
    resolveLiveEvent(owner, { key: stray, decision: 'accept', note: 'Khớp sao kê (giả lập)' });
    resolveLiveEvent(owner, { key: personal, decision: 'reject', note: 'Tiền cá nhân (giả lập)' });

    const ledgerBytes = () => createHash('sha256').update(readFileSync(process.env.LIVE_DONATIONS_DB_PATH!)).digest('hex');
    const before = ledgerBytes();
    const records = liveRecords(process.env.LIVE_DONATIONS_DB_PATH!, process.env.LIVE_CONNECTIONS_PATH!);
    assert.equal(ledgerBytes(), before, 'the live ledger is only read');
    assert.deepEqual(records.map(r => r.kind).sort(), ['decision', 'decision', 'receipt', 'receipt']);
    for (const r of records) assert.ok(!JSON.stringify(r).includes('SYNA') && !JSON.stringify(r).includes(c.parent) && !JSON.stringify(r).includes('giả lập'), 'no bank ids, accounts or notes');

    const db = openAnchors(process.env.ANCHOR_DB_PATH!);
    try {
      assert.equal(appendRecords(db, records), 4);
      assert.equal(appendRecords(db, liveRecords(process.env.LIVE_DONATIONS_DB_PATH!, process.env.LIVE_CONNECTIONS_PATH!)), 0, 'nothing twice');
      // The hash chain covers every entry in order.
      const entries = db.prepare('SELECT seq, leaf, head FROM anchor_entries ORDER BY seq').all() as { seq: number; leaf: string; head: string }[];
      let head = GENESIS;
      for (const e of entries) { head = chainHead(head, e.leaf); assert.equal(e.head, head); }
      assert.throws(() => db.exec("UPDATE anchor_entries SET payload='{}'"), /append-only/);
      assert.throws(() => db.exec('DELETE FROM anchor_entries'), /append-only/);

      const target = { chainId: 31337, contract: '0x' + '11'.repeat(20) };
      const receiptId = publicReceiptIdOf(records, 'sepay-live');
      assert.deepEqual(receiptAnchor(receiptId), { status: 'pending' });
      const b1 = nextBatch(db, target)!;
      assert.deepEqual([b1.fromSeq, b1.toSeq, b1.status], [1, 4, 'prepared']);
      assert.equal(nextBatch(db, target)!.id, b1.id, 'an unfinished batch is resumed, not duplicated');
      assert.throws(() => nextBatch(db, { ...target, chainId: 1 }), /another chain/);
      // A reverted transaction: the batch fails and the same range is batched again.
      markSent(db, b1.id, h('tx-1'));
      markFailed(db, b1.id, 'reverted');
      assert.throws(() => db.prepare("UPDATE anchor_batches SET status='confirmed' WHERE id=?").run(b1.id), /final/);
      const b2 = nextBatch(db, target)!;
      assert.deepEqual([b2.fromSeq, b2.toSeq, b2.root], [1, 4, b1.root]);
      markSent(db, b2.id, h('tx-2'));
      assert.deepEqual(receiptAnchor(receiptId), { status: 'pending' }, 'sent is not anchored yet');
      markConfirmed(db, b2.id, h('tx-2'), 12, Date.UTC(2026, 11, 30, 3, 0));
      assert.equal(nextBatch(db, target), null, 'nothing left');
      assert.throws(() => db.prepare('UPDATE anchor_batches SET root=? WHERE id=?').run(h('x'), b2.id), /final/);

      // A new record goes into the next batch, which starts right after the last one.
      appendRecords(db, [{ kind: 'receipt', ref: 'PG0000000000000001', at: Date.now(), payload: { fundId, amountVnd: '1', confirmedAt: new Date().toISOString(), source: 'sepay-live' } }]);
      assert.deepEqual([nextBatch(db, target)!.fromSeq, nextBatch(db, target)!.toSeq], [5, 5]);

      // Anyone can recompute the leaf from the public receipt plus the published salt, and check it against the root.
      for (const source of ['sepay-live', 'owner-reconciled'] as const) {
        const id = publicReceiptIdOf(records, source);
        const pub = publicReceipt(id), a = receiptAnchor(id);
        assert.ok(a && a.status === 'anchored');
        assert.equal(leafHash('receipt', pub.receiptId, { fundId: pub.fundId, amountVnd: pub.amountVnd, confirmedAt: pub.confirmedAt!, source: pub.source }, a.salt), a.leaf);
        assert.ok(verifyMerkle(a.leaf, a.proof, a.root));
        assert.equal(a.root, b2.root);
        assert.deepEqual([a.txHash, a.blockNumber, a.anchoredAt, a.explorerUrl], [h('tx-2'), 12, '2026-12-30T03:00:00.000Z', null]);
      }
      process.env.ANCHOR_EXPLORER_URL = 'https://sepolia.etherscan.io/';
      const linked = receiptAnchor(publicReceiptIdOf(records, 'sepay-live'));
      assert.equal(linked && linked.status === 'anchored' && linked.explorerUrl, `https://sepolia.etherscan.io/tx/${h('tx-2')}`);
      process.env.ANCHOR_EXPLORER_URL = 'javascript:alert(1)';
      const unsafe = receiptAnchor(publicReceiptIdOf(records, 'sepay-live'));
      assert.equal(unsafe && unsafe.status === 'anchored' && unsafe.explorerUrl, null);
      assert.deepEqual(receiptAnchor('PGFFFFFFFFFFFFFFFF'), { status: 'pending' });
    } finally { db.close(); }
    delete process.env.ANCHOR_DB_PATH;
    assert.equal(receiptAnchor('PG0000000000000001'), null, 'not configured: nothing shown');
  } finally {
    keys.forEach((k, i) => { if (prior[i] === undefined) delete process.env[k]; else process.env[k] = prior[i]; });
    rmSync(dir, { recursive: true, force: true });
  }
});

function publicReceiptIdOf(records: { kind: string; ref: string; payload: Record<string, string> }[], source: string) {
  const r = records.find(x => x.kind === 'receipt' && x.payload.source === source);
  assert.ok(r, source);
  return r.ref;
}

test('an unreadable connections file stops the job instead of silently skipping owner decisions', () => {
  const dir = mkdtempSync(join(tmpdir(), 'anchor-conn-'));
  try {
    const ledger = join(dir, 'live.sqlite');
    const db = new DatabaseSync(ledger);
    db.exec('CREATE TABLE live_orders(receipt_id, fund_id, received_amount, confirmed_at, status); CREATE TABLE live_events(connection_id, event_id, amount, resolution, resolved_at, resolution_note, receipt_id)');
    db.close();
    assert.deepEqual(liveRecords(ledger, join(dir, 'missing.json')), [], 'no connections file yet: nothing connected');
    assert.throws(() => liveRecords(ledger, dir), /cannot read the live connections file \(EISDIR\)/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
