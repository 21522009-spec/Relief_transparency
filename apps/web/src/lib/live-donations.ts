import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { FiatError } from './fiat-error';

export type LiveConnection = { id: string; fundId: string; ownerId: string; bank: 'BIDV'; parent: string; va: string; holder: string; name: string; secretEnv: string; enabled: boolean };
const digest = (s: string) => createHash('sha256').update(s).digest('hex');
const uuid = /^[0-9a-f-]{36}$/;
// This registry is provisioned by the operator after verification, never by public POST.
// Each connection belongs to one specific owner/fund. Secrets remain outside the DB.
export function liveConnections(): LiveConnection[] {
  const path = process.env.LIVE_CONNECTIONS_PATH;
  if (!path) return [];
  const raw = readFileSync(path, 'utf8');
  if (raw.length > 65536) throw new FiatError(503, 'Cấu hình kết nối quá lớn.');
  const rows: unknown = JSON.parse(raw);
  if (!Array.isArray(rows) || rows.length > 100) throw new FiatError(503, 'Cấu hình kết nối không hợp lệ.');
  const ids = new Set(), funds = new Set(), destinations = new Set();
  return rows.map((r: LiveConnection) => {
    if (!r || !uuid.test(r.id) || !uuid.test(r.fundId) || !uuid.test(r.ownerId) || r.bank !== 'BIDV' ||
      !/^\d{6,25}$/.test(r.parent) || !/^96247[A-Z0-9]{1,14}$/.test(r.va) || r.parent === r.va ||
      typeof r.holder !== 'string' || !r.holder.trim() || r.holder.length > 80 || /[\p{Cc}\p{Cf}]/u.test(r.holder) ||
      typeof r.name !== 'string' || !r.name.trim() || r.name.length > 120 ||
      !/^LIVE_WEBHOOK_[A-Z0-9_]+$/.test(r.secretEnv) || typeof r.enabled !== 'boolean') throw new FiatError(503, 'Kết nối ngân hàng chưa hợp lệ.');
    const destination = r.bank + ':' + r.parent + ':' + r.va;
    if (ids.has(r.id) || funds.has(r.fundId) || destinations.has(destination)) throw new FiatError(503, 'Kết nối ngân hàng bị trùng.');
    ids.add(r.id); funds.add(r.fundId); destinations.add(destination);
    // A fund/owner binding must exist in the owners ledger; a stale registry cannot publish it.
    if (!process.env.OWNER_DB_PATH) throw new FiatError(503, 'Chưa cấu hình kho chủ quỹ.');
    const owners = new DatabaseSync(process.env.OWNER_DB_PATH, { readOnly: true });
    try {
      if (!owners.prepare('SELECT id FROM owner_funds WHERE id=? AND owner_id=?').get(r.fundId, r.ownerId)) throw new FiatError(503, 'Quỹ không khớp chủ sở hữu.');
    } finally { owners.close(); }
    return r;
  });
}
function secret(c: LiveConnection) {
  const value = process.env[c.secretEnv];
  if (!value || value.length < 32 || value.length > 500) throw new FiatError(503, 'Chưa cấu hình báo có cho quỹ.');
  return value;
}
function database() {
  if (!process.env.LIVE_DONATIONS_DB_PATH) throw new FiatError(503, 'Chưa mở sổ nhận tiền thật.');
  const path = resolve(process.env.LIVE_DONATIONS_DB_PATH);
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  const allowed = new Set(['live_orders', 'live_events']);
  if (db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().some(r => !allowed.has(String(r.name)))) {
    db.close(); throw new FiatError(503, 'Kho nhận tiền thật phải tách biệt.');
  }
  db.exec(`PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS live_orders (
      id TEXT PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, connection_id TEXT NOT NULL, fund_id TEXT NOT NULL,
      name TEXT NOT NULL, bank TEXT NOT NULL, parent TEXT NOT NULL, va TEXT NOT NULL, holder TEXT NOT NULL,
      amount INTEGER NOT NULL, code TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL, expires INTEGER NOT NULL,
      confirmed_at INTEGER, status TEXT NOT NULL DEFAULT 'pending');
    CREATE INDEX IF NOT EXISTS live_order_connection ON live_orders(connection_id);
    CREATE TABLE IF NOT EXISTS live_events (
      connection_id TEXT NOT NULL, event_id TEXT NOT NULL, ref_hash TEXT NOT NULL, fingerprint TEXT NOT NULL,
      order_id TEXT, outcome TEXT NOT NULL, created_at INTEGER NOT NULL,
      PRIMARY KEY(connection_id,event_id), UNIQUE(connection_id,ref_hash));`);
  try { migrate(db, path); } catch (error) { db.close(); throw error; }
  return db;
}
// v1: nullable receipt_id/received_amount on live_orders.
// v2: live_orders.amount may be NULL for open-amount requests (amount_mode='open'), and
//     live_events keeps the amount and direction of EVERY notification. No new tables.
//     The release before v1 inserts into live_events positionally, so it cannot run on a
//     v2 ledger: roll back to a v2-aware release, or restore the .pre-v2 backup only if no
//     notification arrived since (see deploy/README.md).
export const LIVE_SCHEMA_VERSION = 2;
const ledgerRows = (db: DatabaseSync) => Number(db.prepare('SELECT (SELECT COUNT(*) FROM live_orders) + (SELECT COUNT(*) FROM live_events) n').get()?.n);
function backupBefore(db: DatabaseSync, path: string, version: number) {
  if (ledgerRows(db) === 0) return;
  // Keep a verified copy of the ledger next to it before altering anything.
  const backup = `${path}.pre-v${version}.bak`;
  if (!existsSync(backup)) db.exec(`VACUUM INTO '${backup.replace(/'/g, "''")}'`);
  const copy = new DatabaseSync(backup, { readOnly: true });
  try {
    if (copy.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok' || ledgerRows(copy) < 1) throw new FiatError(503, 'Không sao lưu được sổ nhận tiền thật.');
  } finally { copy.close(); }
}
function inTransaction(db: DatabaseSync, work: () => void) {
  db.exec('BEGIN IMMEDIATE');
  try { work(); db.exec('COMMIT'); } catch (error) { if (db.isTransaction) db.exec('ROLLBACK'); throw error; }
}
const newReceiptId = () => 'PG' + randomBytes(8).toString('hex').toUpperCase();
function migrate(db: DatabaseSync, path: string) {
  const version = () => Number(db.prepare('PRAGMA user_version').get()?.user_version ?? 0);
  if (version() > LIVE_SCHEMA_VERSION) throw new FiatError(503, 'Sổ nhận tiền thật mới hơn phiên bản này.');
  if (version() < 1) {
    backupBefore(db, path, 1);
    db.exec('BEGIN IMMEDIATE');
    try {
      if (version() < 1) {
        const columns = new Set(db.prepare('PRAGMA table_info(live_orders)').all().map(c => String(c.name)));
        if (!columns.has('receipt_id')) db.exec('ALTER TABLE live_orders ADD COLUMN receipt_id TEXT');
        if (!columns.has('received_amount')) db.exec('ALTER TABLE live_orders ADD COLUMN received_amount INTEGER');
        db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS live_order_receipt ON live_orders(receipt_id);
          CREATE INDEX IF NOT EXISTS live_order_fund_status ON live_orders(fund_id, status);
          PRAGMA user_version=1;`);
      }
      db.exec('COMMIT');
    } catch (error) { if (db.isTransaction) db.exec('ROLLBACK'); throw error; }
  }
  if (version() < 2) {
    backupBefore(db, path, 2);
    inTransaction(db, () => {
      if (version() >= 2) return;
      // SQLite cannot drop NOT NULL in place: rebuild live_orders with the same column order.
      db.exec(`CREATE TABLE live_orders_v2 (
        id TEXT PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, connection_id TEXT NOT NULL, fund_id TEXT NOT NULL,
        name TEXT NOT NULL, bank TEXT NOT NULL, parent TEXT NOT NULL, va TEXT NOT NULL, holder TEXT NOT NULL,
        amount INTEGER CHECK (amount IS NULL OR amount > 0), code TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL, expires INTEGER NOT NULL,
        confirmed_at INTEGER, status TEXT NOT NULL DEFAULT 'pending', receipt_id TEXT, received_amount INTEGER,
        amount_mode TEXT NOT NULL DEFAULT 'fixed' CHECK (amount_mode IN ('fixed','open')),
        CHECK (amount_mode = 'open' OR amount IS NOT NULL));
      INSERT INTO live_orders_v2 (id,token_hash,connection_id,fund_id,name,bank,parent,va,holder,amount,code,created_at,expires,confirmed_at,status,receipt_id,received_amount)
        SELECT id,token_hash,connection_id,fund_id,name,bank,parent,va,holder,amount,code,created_at,expires,confirmed_at,status,receipt_id,received_amount FROM live_orders;
      DROP TABLE live_orders;
      ALTER TABLE live_orders_v2 RENAME TO live_orders;
      CREATE INDEX live_order_connection ON live_orders(connection_id);
      CREATE UNIQUE INDEX live_order_receipt ON live_orders(receipt_id);
      CREATE INDEX live_order_fund_status ON live_orders(fund_id, status);`);
      const columns = new Set(db.prepare('PRAGMA table_info(live_events)').all().map(c => String(c.name)));
      if (!columns.has('amount')) db.exec('ALTER TABLE live_events ADD COLUMN amount INTEGER');
      if (!columns.has('direction')) db.exec('ALTER TABLE live_events ADD COLUMN direction TEXT');
      // Events from before v2 kept no amount; a confirmed one equals its order's exact amount.
      db.exec(`UPDATE live_events SET amount = (SELECT COALESCE(o.received_amount, o.amount) FROM live_orders o WHERE o.id = live_events.order_id), direction = 'in'
        WHERE outcome = 'confirmed' AND amount IS NULL;
        PRAGMA user_version=2;`);
    });
  }
  // Orders confirmed by this or an older release (which required an exact amount match)
  // receive a public receipt exactly once.
  if (db.prepare("SELECT 1 FROM live_orders WHERE status='confirmed' AND receipt_id IS NULL LIMIT 1").get()) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const missing = db.prepare("SELECT id FROM live_orders WHERE status='confirmed' AND receipt_id IS NULL").all();
      const set = db.prepare("UPDATE live_orders SET receipt_id=?, received_amount=COALESCE(received_amount, amount) WHERE id=? AND receipt_id IS NULL");
      for (const row of missing) set.run(newReceiptId(), String(row.id));
      db.exec('COMMIT');
    } catch (error) { if (db.isTransaction) db.exec('ROLLBACK'); throw error; }
  }
}
type Order = { id: string; connection_id: string; fund_id: string; name: string; bank: string; parent: string; va: string; holder: string; amount: number; code: string; created_at: number; expires: number; confirmed_at: number | null; status: string; receipt_id: string | null; received_amount: number | null; amount_mode: 'fixed' | 'open' };
export function liveCatalog() {
  return { funds: liveConnections().filter(c => c.enabled).map(c => {
    secret(c);
    return { id: c.fundId, name: c.name, bank: c.bank, holder: c.holder, lastFour: c.va.slice(-4), mode: 'live' };
  }) };
}
function view(order: Order, now: number) {
  const current = liveConnections().find(c => c.id === order.connection_id);
  const active = !!current?.enabled && current.fundId === order.fund_id && current.parent === order.parent && current.va === order.va;
  const status = order.status === 'pending' && order.expires <= now ? 'expired' : order.status;
  const qr = new URL('https://vietqr.app/img');
  // Open-amount requests omit `amount`: the donor types it in the banking app (SePay QR docs).
  const params: Record<string, string> = { acc: order.va, bank: order.bank, des: order.code, template: 'compact' };
  if (order.amount_mode === 'fixed' && order.amount != null) params.amount = String(order.amount);
  qr.search = new URLSearchParams(params).toString();
  const download = new URL(qr.href); download.searchParams.set('download', 'true');
  return { id: order.id, fundId: order.fund_id, fundName: order.name, bank: order.bank, va: order.va, holder: order.holder,
    amountMode: order.amount_mode, amountVnd: order.amount == null ? null : String(order.amount),
    receivedAmountVnd: order.status === 'confirmed' && order.received_amount != null ? String(order.received_amount) : null,
    transferContent: order.code, status, expiresAt: new Date(order.expires).toISOString(),
    confirmedAt: order.confirmed_at ? new Date(order.confirmed_at).toISOString() : null,
    qrUrl: active && status === 'pending' ? qr.href : null, qrDownloadUrl: active && status === 'pending' ? download.href : null, mode: 'live', confirmationSource: order.confirmed_at ? 'sepay-live' : null,
    receiptId: order.status === 'confirmed' ? order.receipt_id : null };
}
export const OPEN_ORDER_TTL_MS = 24 * 60 * 60_000;
export function createLiveOrder(input: Record<string, unknown>, now = Date.now()) {
  if (input.acceptRealMoney !== true) throw new FiatError(400, 'Vui lòng xác nhận đây là chuyển tiền thật.');
  // No amountVnd → open amount (typed in the banking app). A fixed amount stays supported for older clients.
  const fixed = input.amountVnd !== undefined && input.amountVnd !== null;
  if (fixed && (typeof input.amountVnd !== 'string' || !/^[1-9]\d{0,7}$/.test(input.amountVnd) || Number(input.amountVnd) < 1000 || Number(input.amountVnd) > 10000000)) throw new FiatError(400, 'Số tiền từ 1.000 đến 10.000.000 ₫.');
  const amount = fixed ? Number(input.amountVnd) : null;
  const connection = liveConnections().find(c => c.fundId === input.fundId && c.enabled);
  if (!connection) throw new FiatError(404, 'Quỹ chưa được mở nhận tiền thật.');
  secret(connection);
  // Client supplies an unpredictable idempotency/lookup token, allowing recovery after a lost response.
  if (typeof input.lookupToken !== 'string' || !/^[a-f0-9]{64}$/.test(input.lookupToken)) throw new FiatError(400, 'Mã yêu cầu không hợp lệ.');
  const db = database();
  try {
    db.exec('BEGIN IMMEDIATE');
    const existing = db.prepare('SELECT * FROM live_orders WHERE token_hash=?').get(digest(input.lookupToken)) as Order | undefined;
    if (existing) {
      if (existing.fund_id !== input.fundId || existing.amount !== amount) throw new FiatError(409, 'Yêu cầu đã tồn tại với nội dung khác.');
      db.exec('COMMIT'); return view(existing, now);
    }
    if (Number(db.prepare('SELECT COUNT(*) n FROM live_orders WHERE created_at>?').get(now - 60_000)?.n) >= 30) throw new FiatError(429, 'Có nhiều yêu cầu, vui lòng thử lại sau một phút.');
    const id = randomUUID(), code = 'RF' + randomBytes(12).toString('hex').toUpperCase();
    // Fixed-amount QR keeps its 30-minute window; an open-amount QR stays valid for a day.
    db.prepare(`INSERT INTO live_orders(id,token_hash,connection_id,fund_id,name,bank,parent,va,holder,amount,code,created_at,expires,amount_mode)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, digest(input.lookupToken), connection.id, connection.fundId, connection.name, connection.bank, connection.parent, connection.va, connection.holder,
      amount, code, now, now + (fixed ? 30 * 60_000 : OPEN_ORDER_TTL_MS), fixed ? 'fixed' : 'open');
    const order = db.prepare('SELECT * FROM live_orders WHERE id=?').get(id) as Order;
    db.exec('COMMIT'); return view(order, now);
  } catch (error) { if (db.isTransaction) db.exec('ROLLBACK'); throw error; }
  finally { db.close(); }
}
export function lookupLiveOrder(token: string, now = Date.now()) {
  if (!/^[a-f0-9]{64}$/.test(token)) throw new FiatError(404, 'Không tìm thấy yêu cầu.');
  const db = database();
  try {
    const row = db.prepare('SELECT * FROM live_orders WHERE token_hash=?').get(digest(token)) as Order | undefined;
    if (!row) throw new FiatError(404, 'Không tìm thấy yêu cầu.');
    return view(row, now);
  } finally { db.close(); }
}
export function receiveLive(connectionId: string, raw: Buffer, headers: Headers, now = Date.now()) {
  const connection = liveConnections().find(c => c.id === connectionId);
  if (!connection) throw new FiatError(404, 'Không tìm thấy kết nối.');
  const t = headers.get('x-sepay-timestamp') || '', signature = headers.get('x-sepay-signature') || '';
  if (raw.length > 16384) throw new FiatError(413, 'Payload quá lớn.');
  if (!/^\d{10}$/.test(t) || Math.abs(now / 1000 - Number(t)) > 300 || !/^sha256=[a-f0-9]{64}$/i.test(signature)) throw new FiatError(401, 'Chữ ký không hợp lệ.');
  const expected = createHmac('sha256', secret(connection)).update(t + '.').update(raw).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature.slice(7), 'hex'))) throw new FiatError(401, 'Chữ ký không hợp lệ.');
  let e: Record<string, unknown>;
  try { e = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw)); } catch { throw new FiatError(400, 'JSON không hợp lệ.'); }
  if (!e || !Number.isSafeInteger(e.id) || Number(e.id) <= 0 || !Number.isSafeInteger(e.transferAmount) || Number(e.transferAmount) <= 0 ||
      typeof e.referenceCode !== 'string' || !e.referenceCode.trim() || e.referenceCode.length > 128 || typeof e.content !== 'string' || e.content.length > 4096 ||
      (e.code != null && typeof e.code !== 'string')) throw new FiatError(400, 'Giao dịch không hợp lệ.');
  // Banking apps may change letter case or add text around the code; never guess between two codes.
  const matches = [...new Set((e.content.match(/(?<![\p{L}\p{N}_-])RF[A-F0-9]{24}(?![\p{L}\p{N}_-])/giu) || []).map(m => m.toUpperCase()))];
  const code = matches.length === 1 && (!e.code || String(e.code).toUpperCase() === matches[0]) ? matches[0] : '';
  const direction = e.transferType === 'in' || e.transferType === 'out' ? e.transferType : 'unknown';
  // Fingerprint business fields, not provider delivery timestamp/formatting.
  const fingerprint = digest(JSON.stringify([e.id, e.gateway, e.accountNumber, e.subAccount, e.transferType, e.transferAmount, e.referenceCode, e.content, e.code ?? null]));
  const db = database();
  try {
    db.exec('BEGIN IMMEDIATE');
    const seen = db.prepare('SELECT fingerprint FROM live_events WHERE connection_id=? AND (event_id=? OR ref_hash=?)').all(connection.id, String(e.id), digest(e.referenceCode.trim()));
    if (seen.length) {
      if (seen.some(r => r.fingerprint !== fingerprint)) throw new FiatError(409, 'Giao dịch trùng không nhất quán.');
      db.exec('COMMIT'); return { success: true };
    }
    const order = db.prepare('SELECT * FROM live_orders WHERE connection_id=? AND code=?').get(connection.id, code) as Order | undefined;
    let outcome = direction === 'out' ? 'outgoing' : 'unmatched';
    const amountOk = order?.amount_mode === 'open' || e.transferAmount === order?.amount;
    if (order && e.gateway === order.bank && e.accountNumber === order.parent && e.subAccount === order.va && direction === 'in' && amountOk) {
      // Late notifications and disabled connections go to review rather than falsely confirming a new donation.
      outcome = order.status !== 'pending' ? 'duplicate_payment' : !connection.enabled || now >= order.expires ? 'review' : 'confirmed';
      if (outcome === 'confirmed') db.prepare("UPDATE live_orders SET status='confirmed',confirmed_at=?,received_amount=?,receipt_id=? WHERE id=? AND status='pending'").run(now, Number(e.transferAmount), newReceiptId(), order.id);
      else if (outcome === 'review') db.prepare("UPDATE live_orders SET status='review' WHERE id=? AND status='pending'").run(order.id);
    }
    // Every notification keeps its amount, so unmatched, late or second payments can be reconciled later.
    db.prepare('INSERT INTO live_events(connection_id,event_id,ref_hash,fingerprint,order_id,outcome,created_at,amount,direction) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(connection.id, String(e.id), digest(e.referenceCode.trim()), fingerprint, order?.id ?? null, outcome, now, Number(e.transferAmount), direction);
    db.exec('COMMIT'); return { success: true };
  } catch (error) { if (db.isTransaction) db.exec('ROLLBACK'); throw error; }
  finally { db.close(); }
}
// ---- Public, unauthenticated read models. Select ONLY public columns: never the lookup
// token hash, transfer code, parent account, full VA, bank reference or webhook payload.
const PUBLIC_RECEIPT_LIMIT = 200;
const receiptPattern = /^PG[0-9A-F]{16}$/;
const iso = (ms: number | null) => (ms ? new Date(ms).toISOString() : null);
export function publicFundHistory(fundId: unknown, now = Date.now()) {
  if (typeof fundId !== 'string' || !uuid.test(fundId)) throw new FiatError(404, 'Không tìm thấy quỹ.');
  const connection = liveConnections().find(c => c.fundId === fundId);
  if (!connection) throw new FiatError(404, 'Không tìm thấy quỹ.');
  const db = database();
  try {
    const totals = db.prepare("SELECT COUNT(*) n, COALESCE(SUM(received_amount),0) total, MAX(confirmed_at) last FROM live_orders WHERE fund_id=? AND status='confirmed'").get(fundId);
    const receipts = db.prepare(`SELECT receipt_id, received_amount, confirmed_at FROM live_orders
      WHERE fund_id=? AND status='confirmed' ORDER BY confirmed_at DESC, receipt_id LIMIT ${PUBLIC_RECEIPT_LIMIT}`).all(fundId);
    // Incoming notifications on this fund's connections that did not confirm a request: counted,
    // never added to the total until someone reconciles them.
    const connectionIds = new Set([connection.id, ...db.prepare('SELECT DISTINCT connection_id FROM live_orders WHERE fund_id=?').all(fundId).map(r => String(r.connection_id))]);
    const marks = [...connectionIds].map(() => '?').join(',');
    const unresolved = Number(db.prepare(`SELECT COUNT(*) n FROM live_events WHERE outcome NOT IN ('confirmed','outgoing') AND connection_id IN (${marks})`).get(...connectionIds)?.n ?? 0);
    return {
      fund: { id: connection.fundId, name: connection.name, bank: connection.bank, holder: connection.holder, lastFour: connection.va.slice(-4), acceptingDonations: connection.enabled },
      income: {
        confirmedAmountVnd: String(totals?.total ?? 0), confirmedCount: Number(totals?.n ?? 0), lastConfirmedAt: iso(Number(totals?.last) || null),
        receipts: receipts.map(r => ({ receiptId: String(r.receipt_id), amountVnd: String(r.received_amount), confirmedAt: iso(Number(r.confirmed_at)), status: 'confirmed' as const })),
        shownCount: receipts.length, limit: PUBLIC_RECEIPT_LIMIT, unresolvedNotificationCount: unresolved,
        source: 'sepay-live' as const,
      },
      spending: { status: 'insufficient-data' as const, message: 'Chưa đủ dữ liệu đối soát chi' },
      generatedAt: new Date(now).toISOString(),
    };
  } finally { db.close(); }
}
export function publicReceipt(receiptId: unknown) {
  if (typeof receiptId !== 'string' || !receiptPattern.test(receiptId)) throw new FiatError(404, 'Không tìm thấy phiếu.');
  const db = database();
  try {
    const r = db.prepare("SELECT receipt_id, fund_id, name, bank, holder, va, received_amount, confirmed_at FROM live_orders WHERE receipt_id=? AND status='confirmed'").get(receiptId);
    if (!r) throw new FiatError(404, 'Không tìm thấy phiếu.');
    return { receiptId: String(r.receipt_id), kind: 'website-receipt' as const, fundId: String(r.fund_id), fundName: String(r.name), bank: String(r.bank),
      holder: String(r.holder), lastFour: String(r.va).slice(-4), amountVnd: String(r.received_amount), confirmedAt: iso(Number(r.confirmed_at)), source: 'sepay-live' as const };
  } finally { db.close(); }
}
