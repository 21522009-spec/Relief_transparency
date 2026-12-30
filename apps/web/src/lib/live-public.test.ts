import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createLiveOrder, lookupLiveOrder, publicFundHistory, publicReceipt, receiveLive, type LiveConnection } from './live-donations';
import { liveApi } from './live-api';

// Synthetic fixtures only: no real account, VA, holder or key.
const KEYS = ['LIVE_CONNECTIONS_PATH', 'OWNER_DB_PATH', 'LIVE_DONATIONS_DB_PATH', 'LIVE_WEBHOOK_SYNTHETIC_A', 'LIVE_WEBHOOK_SYNTHETIC_B', 'OWNER_PORTAL_MODE'];
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'relief-public-'));
  const prior = KEYS.map(k => process.env[k]);
  const connections: LiveConnection[] = [0, 1].map(i => ({ id: randomUUID(), ownerId: randomUUID(), fundId: randomUUID(), name: 'Same name', bank: 'BIDV',
    parent: `000000000${i}`, va: `9624700000${i}1234`, holder: 'SYNTHETIC ONLY', secretEnv: `LIVE_WEBHOOK_SYNTHETIC_${i ? 'B' : 'A'}`, enabled: true }));
  process.env.OWNER_DB_PATH = join(dir, 'owners.sqlite');
  process.env.LIVE_DONATIONS_DB_PATH = join(dir, 'live.sqlite');
  process.env.LIVE_CONNECTIONS_PATH = join(dir, 'connections.json');
  process.env.LIVE_WEBHOOK_SYNTHETIC_A = 'synthetic-A-'.repeat(8);
  process.env.LIVE_WEBHOOK_SYNTHETIC_B = 'synthetic-B-'.repeat(8);
  delete process.env.OWNER_PORTAL_MODE;
  const owners = new DatabaseSync(process.env.OWNER_DB_PATH);
  owners.exec('CREATE TABLE owner_funds(id TEXT,owner_id TEXT)');
  for (const c of connections) owners.prepare('INSERT INTO owner_funds VALUES (?,?)').run(c.fundId, c.ownerId);
  owners.close();
  writeFileSync(process.env.LIVE_CONNECTIONS_PATH, JSON.stringify(connections));
  let nextId = 100;
  const send = (c: LiveConnection, fields: Record<string, unknown>, at: number) => {
    const e = { id: nextId++, gateway: 'BIDV', accountNumber: c.parent, subAccount: c.va, transferType: 'in', code: null, referenceCode: `SYNTHREF${nextId}`, ...fields };
    const raw = Buffer.from(JSON.stringify(e));
    const t = String(Math.floor(at / 1000));
    const headers = new Headers({ 'x-sepay-timestamp': t, 'x-sepay-signature': 'sha256=' + createHmac('sha256', process.env[c.secretEnv]!).update(t + '.').update(raw).digest('hex') });
    receiveLive(c.id, raw, headers, at);
    return { resend: () => receiveLive(c.id, raw, headers, at) };
  };
  const order = (c: LiveConnection, amountVnd: string, at: number) => {
    const token = randomBytes(32).toString('hex');
    return { token, ...createLiveOrder({ fundId: c.fundId, amountVnd, acceptRealMoney: true, lookupToken: token }, at) };
  };
  const cleanup = () => { KEYS.forEach((k, i) => { if (prior[i] === undefined) delete process.env[k]; else process.env[k] = prior[i]; }); rmSync(dir, { recursive: true, force: true }); };
  return { dir, connections, send, order, cleanup };
}

test('public history: per-fund totals count confirmed payments once and expose public fields only', async () => {
  const f = fixture();
  try {
    const now = Date.now();
    const [a, b] = f.connections;
    const a1 = f.order(a, '10000', now);
    const delivery = f.send(a, { transferAmount: 10000, content: `CK ${a1.transferContent}` }, now);
    delivery.resend(); delivery.resend();                       // provider redelivery
    const a2 = f.order(a, '50000', now);                         // QR shown, never paid
    f.send(a, { transferAmount: 9000, content: a2.transferContent }, now);   // wrong amount → unmatched
    const a3 = f.order(a, '70000', now);
    f.send(a, { transferAmount: 70000, content: a3.transferContent }, now + 31 * 60_000); // late → review
    const b1 = f.order(b, '20000', now);
    f.send(b, { transferAmount: 20000, content: b1.transferContent }, now);

    const ha = publicFundHistory(a.fundId, now);
    const hb = publicFundHistory(b.fundId, now);
    assert.equal(ha.income.confirmedAmountVnd, '10000');
    assert.equal(ha.income.confirmedCount, 1);
    assert.equal(ha.income.receipts.length, 1);
    assert.equal(ha.income.unresolvedNotificationCount, 2);
    assert.equal(hb.income.confirmedAmountVnd, '20000');
    assert.equal(hb.income.unresolvedNotificationCount, 0);
    // Same name and same last four digits stay separate funds.
    assert.equal(ha.fund.name, hb.fund.name);
    assert.equal(ha.fund.lastFour, hb.fund.lastFour);
    assert.notEqual(ha.income.receipts[0].receiptId, hb.income.receipts[0].receiptId);
    assert.equal(ha.spending.status, 'insufficient-data');
    assert.ok(!('balance' in ha) && !JSON.stringify(ha).includes('balance'));

    const receiptId = ha.income.receipts[0].receiptId;
    assert.match(receiptId, /^PG[0-9A-F]{16}$/);
    assert.equal(lookupLiveOrder(a1.token, now).receiptId, receiptId);
    assert.equal(lookupLiveOrder(a2.token, now).receiptId, null);
    const r = publicReceipt(receiptId);
    assert.equal(r.fundId, a.fundId);
    assert.equal(r.amountVnd, '10000');
    assert.equal(r.kind, 'website-receipt');

    // Private keys never work as public receipt ids.
    for (const bad of [a1.token, a1.transferContent, a1.id, 'SYNTHREF101', receiptId.toLowerCase(), '']) assert.throws(() => publicReceipt(bad), /Không tìm thấy/);
    assert.throws(() => publicFundHistory(randomUUID()), /Không tìm thấy/);
    assert.throws(() => publicFundHistory('../etc'), /Không tìm thấy/);

    const published = JSON.stringify([ha, hb, r]);
    for (const secret of [a.parent, b.parent, a.va, b.va, a1.token, a1.transferContent, b1.transferContent, 'SYNTHREF', 'CK ', a.id, process.env.LIVE_WEBHOOK_SYNTHETIC_A!])
      assert.ok(!published.includes(secret), `public output leaked ${secret}`);

    // Anonymous HTTP read through the same API router.
    const response = await liveApi(new Request(`http://localhost:3000/api/live/public/funds/${a.fundId}`), ['public', 'funds', a.fundId]);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal((await response.json()).income.confirmedAmountVnd, '10000');
    const missing = await liveApi(new Request('http://localhost:3000/api/live/public/receipts/PG0000000000000000'), ['public', 'receipts', 'PG0000000000000000']);
    assert.equal(missing.status, 404);

    // Disabling a fund stops new donations but keeps its public history.
    f.connections[0].enabled = false;
    writeFileSync(process.env.LIVE_CONNECTIONS_PATH!, JSON.stringify(f.connections));
    const disabled = publicFundHistory(a.fundId, now);
    assert.equal(disabled.fund.acceptingDonations, false);
    assert.equal(disabled.income.confirmedAmountVnd, '10000');
  } finally { f.cleanup(); }
});

test('v0 ledger migrates with a verified backup, keeps existing rows and stays writable by the previous release', () => {
  const f = fixture();
  try {
    const now = Date.now();
    const [a] = f.connections;
    const path = process.env.LIVE_DONATIONS_DB_PATH!;
    // Exact schema written by the release before this change.
    const old = new DatabaseSync(path);
    old.exec(`CREATE TABLE live_orders (
      id TEXT PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, connection_id TEXT NOT NULL, fund_id TEXT NOT NULL,
      name TEXT NOT NULL, bank TEXT NOT NULL, parent TEXT NOT NULL, va TEXT NOT NULL, holder TEXT NOT NULL,
      amount INTEGER NOT NULL, code TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL, expires INTEGER NOT NULL,
      confirmed_at INTEGER, status TEXT NOT NULL DEFAULT 'pending');
    CREATE INDEX live_order_connection ON live_orders(connection_id);
    CREATE TABLE live_events (
      connection_id TEXT NOT NULL, event_id TEXT NOT NULL, ref_hash TEXT NOT NULL, fingerprint TEXT NOT NULL,
      order_id TEXT, outcome TEXT NOT NULL, created_at INTEGER NOT NULL,
      PRIMARY KEY(connection_id,event_id), UNIQUE(connection_id,ref_hash));`);
    const insertOld = old.prepare(`INSERT INTO live_orders(id,token_hash,connection_id,fund_id,name,bank,parent,va,holder,amount,code,created_at,expires)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    const row = (code: string) => [randomUUID(), randomBytes(32).toString('hex'), a.id, a.fundId, a.name, a.bank, a.parent, a.va, a.holder, 10000, code, now, now + 1_800_000] as const;
    const confirmed = row('RF' + 'A'.repeat(24)), pending = row('RF' + 'B'.repeat(24));
    insertOld.run(...confirmed); insertOld.run(...pending);
    old.prepare("UPDATE live_orders SET status='confirmed', confirmed_at=? WHERE id=?").run(now, confirmed[0]);
    old.prepare('INSERT INTO live_events VALUES(?,?,?,?,?,?,?)').run(a.id, '1', 'h1', 'f1', confirmed[0], 'confirmed', now);
    old.close();

    const first = publicFundHistory(a.fundId, now);
    assert.equal(first.income.confirmedAmountVnd, '10000');
    assert.equal(first.income.confirmedCount, 1);
    const receiptId = first.income.receipts[0].receiptId;

    assert.ok(existsSync(path + '.pre-v1.bak'));
    const backup = new DatabaseSync(path + '.pre-v1.bak', { readOnly: true });
    assert.equal(backup.prepare('SELECT COUNT(*) n FROM live_orders').get()?.n, 2);
    assert.equal(backup.prepare('PRAGMA user_version').get()?.user_version, 0);
    backup.close();

    const db = new DatabaseSync(path);
    assert.equal(db.prepare('PRAGMA user_version').get()?.user_version, 1);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM live_orders').get()?.n, 2);
    assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(r => r.name).join(), 'live_events,live_orders');
    // Rollback compatibility: the previous release's statements still succeed on the v1 schema.
    db.prepare(`INSERT INTO live_orders(id,token_hash,connection_id,fund_id,name,bank,parent,va,holder,amount,code,created_at,expires)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(...row('RF' + 'C'.repeat(24)));
    db.prepare('INSERT INTO live_events VALUES(?,?,?,?,?,?,?)').run(a.id, '2', 'h2', 'f2', pending[0], 'confirmed', now);
    db.prepare("UPDATE live_orders SET status='confirmed', confirmed_at=? WHERE id=? AND status='pending'").run(now + 1, pending[0]);
    db.close();

    // Back on this release: the old-style confirmation gets exactly one receipt; existing ids do not change.
    const second = publicFundHistory(a.fundId, now);
    assert.equal(second.income.confirmedAmountVnd, '20000');
    assert.equal(second.income.confirmedCount, 2);
    assert.ok(second.income.receipts.some(r => r.receiptId === receiptId));
    const third = publicFundHistory(a.fundId, now);
    assert.deepEqual(third.income.receipts.map(r => r.receiptId).sort(), second.income.receipts.map(r => r.receiptId).sort());
  } finally { f.cleanup(); }
});
