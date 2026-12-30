import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createLiveOrder, lookupLiveOrder, OPEN_ORDER_TTL_MS, publicFundHistory } from './live-donations';
import { fixture } from './live-test-fixture';

const events = () => {
  const db = new DatabaseSync(process.env.LIVE_DONATIONS_DB_PATH!, { readOnly: true });
  try { return db.prepare('SELECT event_id, outcome, amount, direction, order_id FROM live_events ORDER BY created_at, event_id').all(); } finally { db.close(); }
};

test('open-amount QR: donor types the amount in the app and the ledger keeps what actually arrived', () => {
  const f = fixture();
  try {
    const now = Date.now();
    const [a, b] = f.connections;
    const open = f.order(a, null, now);
    assert.equal(open.amountMode, 'open');
    assert.equal(open.amountVnd, null);
    const qr = new URL(open.qrUrl!);
    assert.equal(qr.searchParams.has('amount'), false);
    assert.equal(qr.searchParams.get('des'), open.transferContent);
    assert.equal(qr.searchParams.get('acc'), a.va);
    assert.equal(new URL(open.qrDownloadUrl!).searchParams.get('download'), 'true');
    assert.equal(Date.parse(open.expiresAt), now + OPEN_ORDER_TTL_MS);

    // Lost response / reload: the same token returns the same request, never a second one.
    assert.equal(createLiveOrder({ fundId: a.fundId, acceptRealMoney: true, lookupToken: open.token }, now).id, open.id);
    assert.throws(() => createLiveOrder({ fundId: a.fundId, amountVnd: '10000', acceptRealMoney: true, lookupToken: open.token }, now), /nội dung khác/);
    assert.throws(() => createLiveOrder({ fundId: b.fundId, acceptRealMoney: true, lookupToken: open.token }, now), /nội dung khác/);

    // Wrong VA (signed by this fund's connection): stored with its amount, request stays pending.
    f.send(a, { id: 1, referenceCode: 'R1', subAccount: b.va, transferAmount: 75000, content: open.transferContent }, now);
    assert.equal(lookupLiveOrder(open.token, now).status, 'pending');

    // The real payment: any positive amount the donor typed.
    const paid = f.send(a, { id: 2, referenceCode: 'R2', transferAmount: 75000, content: `Ung ho ${open.transferContent} chuc binh an` }, now);
    paid.resend(); paid.resend();
    const confirmed = lookupLiveOrder(open.token, now);
    assert.equal(confirmed.status, 'confirmed');
    assert.equal(confirmed.receivedAmountVnd, '75000');
    assert.equal(confirmed.qrUrl, null);
    assert.match(confirmed.receiptId!, /^PG[0-9A-F]{16}$/);

    // Same id, different content is not a redelivery: rejected, nothing stored.
    assert.throws(() => f.send(a, { id: 2, referenceCode: 'R2', transferAmount: 90000, content: open.transferContent }, now), /không nhất quán/);

    // A second, different real transfer with the same code is kept for reconciliation, not added.
    f.send(a, { id: 3, referenceCode: 'R3', transferAmount: 20000, content: open.transferContent }, now);

    // Banking app lower-cased the code and added text: still recognised.
    const lower = f.order(a, null, now);
    f.send(a, { id: 4, referenceCode: 'R4', transferAmount: 5000, content: `ck ${lower.transferContent.toLowerCase()}.` }, now);
    assert.equal(lookupLiveOrder(lower.token, now).receivedAmountVnd, '5000');

    // Two different codes in one transfer: never guessed.
    const x = f.order(a, null, now), y = f.order(a, null, now);
    f.send(a, { id: 5, referenceCode: 'R5', transferAmount: 8000, content: `${x.transferContent} ${y.transferContent}` }, now);
    assert.equal(lookupLiveOrder(x.token, now).status, 'pending');
    assert.equal(lookupLiveOrder(y.token, now).status, 'pending');

    // Late payment after the QR expired → review, with its amount.
    const late = f.order(a, null, now);
    f.send(a, { id: 6, referenceCode: 'R6', transferAmount: 30000, content: late.transferContent }, now + OPEN_ORDER_TTL_MS + 1);
    assert.equal(lookupLiveOrder(late.token, now + OPEN_ORDER_TTL_MS + 1).status, 'review');
    assert.equal(lookupLiveOrder(late.token, now + OPEN_ORDER_TTL_MS + 1).receivedAmountVnd, null);

    // Money leaving the account is recorded but is not a donation.
    f.send(a, { id: 7, referenceCode: 'R7', transferType: 'out', transferAmount: 40000, content: 'chi ho tro' }, now);

    // Older fixed-amount QR keeps its exact-amount rule.
    const fixedOrder = f.order(a, '10000', now);
    assert.equal(new URL(fixedOrder.qrUrl!).searchParams.get('amount'), '10000');
    f.send(a, { id: 8, referenceCode: 'R8', transferAmount: 9999, content: fixedOrder.transferContent }, now);
    assert.equal(lookupLiveOrder(fixedOrder.token, now).status, 'pending');
    f.send(a, { id: 9, referenceCode: 'R9', transferAmount: 10000, content: fixedOrder.transferContent }, now);
    assert.equal(lookupLiveOrder(fixedOrder.token, now).receivedAmountVnd, '10000');

    const outcomes = Object.fromEntries(events().map(e => [e.event_id, [e.outcome, e.amount, e.direction]]));
    assert.deepEqual(outcomes, {
      1: ['unmatched', 75000, 'in'], 2: ['confirmed', 75000, 'in'], 3: ['duplicate_payment', 20000, 'in'], 4: ['confirmed', 5000, 'in'],
      5: ['unmatched', 8000, 'in'], 6: ['review', 30000, 'in'], 7: ['outgoing', 40000, 'out'], 8: ['unmatched', 9999, 'in'], 9: ['confirmed', 10000, 'in'],
    });

    const history = publicFundHistory(a.fundId, now);
    assert.equal(history.income.confirmedAmountVnd, String(75000 + 5000 + 10000));
    assert.equal(history.income.confirmedCount, 3);
    assert.equal(history.income.unresolvedNotificationCount, 5); // 1, 3, 5, 6, 8; outgoing excluded
    assert.equal(publicFundHistory(b.fundId, now).income.confirmedAmountVnd, '0');
  } finally { f.cleanup(); }
});

test('v1 ledger with a confirmed fixed-amount order migrates to v2 and keeps old QR rules', () => {
  const f = fixture();
  try {
    const now = Date.now();
    const [a] = f.connections;
    const old = f.order(a, '10000', now); // creates a v2 ledger; rebuild it as v1 below
    const path = process.env.LIVE_DONATIONS_DB_PATH!;
    const db = new DatabaseSync(path);
    db.exec(`DROP TABLE live_orders; DROP TABLE live_events;
      CREATE TABLE live_orders (
        id TEXT PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, connection_id TEXT NOT NULL, fund_id TEXT NOT NULL,
        name TEXT NOT NULL, bank TEXT NOT NULL, parent TEXT NOT NULL, va TEXT NOT NULL, holder TEXT NOT NULL,
        amount INTEGER NOT NULL, code TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL, expires INTEGER NOT NULL,
        confirmed_at INTEGER, status TEXT NOT NULL DEFAULT 'pending', receipt_id TEXT, received_amount INTEGER);
      CREATE TABLE live_events (
        connection_id TEXT NOT NULL, event_id TEXT NOT NULL, ref_hash TEXT NOT NULL, fingerprint TEXT NOT NULL,
        order_id TEXT, outcome TEXT NOT NULL, created_at INTEGER NOT NULL,
        PRIMARY KEY(connection_id,event_id), UNIQUE(connection_id,ref_hash));
      PRAGMA user_version=1;`);
    const insert = db.prepare(`INSERT INTO live_orders(id,token_hash,connection_id,fund_id,name,bank,parent,va,holder,amount,code,created_at,expires,confirmed_at,status,receipt_id,received_amount)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    const confirmedId = randomUUID();
    insert.run(confirmedId, randomBytes(32).toString('hex'), a.id, a.fundId, a.name, a.bank, a.parent, a.va, a.holder, 10000, 'RF' + 'D'.repeat(24), now, now + 1_800_000, now, 'confirmed', 'PG' + '1'.repeat(16), 10000);
    insert.run(old.id, randomBytes(32).toString('hex'), a.id, a.fundId, a.name, a.bank, a.parent, a.va, a.holder, 10000, old.transferContent, now, now + 1_800_000, null, 'pending', null, null);
    db.prepare('INSERT INTO live_events VALUES(?,?,?,?,?,?,?)').run(a.id, '50', 'h50', 'f50', confirmedId, 'confirmed', now);
    db.close();

    const history = publicFundHistory(a.fundId, now);
    assert.equal(history.income.confirmedAmountVnd, '10000');
    assert.deepEqual(history.income.receipts.map(r => r.receiptId), ['PG' + '1'.repeat(16)]);
    const after = new DatabaseSync(path, { readOnly: true });
    assert.equal(after.prepare('PRAGMA user_version').get()?.user_version, 3);
    assert.equal(after.prepare("SELECT amount_mode FROM live_orders WHERE id=?").get(old.id)?.amount_mode, 'fixed');
    assert.equal(after.prepare("SELECT amount FROM live_events WHERE event_id='50'").get()?.amount, 10000);
    assert.equal(after.prepare("SELECT COUNT(*) n FROM live_orders").get()?.n, 2);
    after.close();

    // The still-valid old QR keeps exact-amount matching after the migration.
    f.send(a, { id: 51, referenceCode: 'R51', transferAmount: 12000, content: old.transferContent }, now);
    f.send(a, { id: 52, referenceCode: 'R52', transferAmount: 10000, content: old.transferContent }, now);
    assert.equal(publicFundHistory(a.fundId, now).income.confirmedAmountVnd, '20000');
  } finally { f.cleanup(); }
});
