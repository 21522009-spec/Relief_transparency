import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { FiatError } from './fiat-security';
import { sepayAccountKey, sepayFingerprint, type SepayEvent } from './sepay';
import { testDatabasePath } from './fiat-config';
import { testPayment } from './fiat-payment';

export const FIAT_CAMPAIGN_ID = 'relief-demo';
export const FIAT_CAMPAIGN_NAME = 'Cứu trợ thiên tai — mô phỏng';
export const FIAT_WARNING = 'Mô phỏng cục bộ: không chuyển tiền thật. Mã QR này không phải mã thanh toán ngân hàng.';
type Row = { campaign_id?: string; id: string; lookup_token: string; amount_vnd: string; status: 'pending' | 'confirmed' | 'rejected'; transfer_content: string; created_at: string; confirmed_at: string | null; bank_reference: string | null; note: string | null };

function connect() {
  const path = testDatabasePath();
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA busy_timeout=5000');
    // Persist the environment label before touching business tables. Unknown or
    // Live labels fail closed. Existing unlabelled local demo databases are Test.
    db.exec('BEGIN IMMEDIATE');
    db.exec('CREATE TABLE IF NOT EXISTS fiat_environment (id INTEGER PRIMARY KEY CHECK(id=1), mode TEXT NOT NULL)');
    const environment = db.prepare('SELECT mode FROM fiat_environment WHERE id=1').get();
    if (environment && environment.mode !== 'test') throw new FiatError(503, 'Database không thuộc Test mode.');
    if (!environment) db.prepare("INSERT INTO fiat_environment VALUES (1, 'test')").run();
    db.exec('COMMIT');
    db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS fiat_donations (
        id TEXT PRIMARY KEY, lookup_token TEXT NOT NULL UNIQUE, amount_vnd TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('pending','confirmed','rejected')),
        transfer_content TEXT NOT NULL, created_at TEXT NOT NULL, confirmed_at TEXT,
        bank_reference TEXT UNIQUE, note TEXT);
      CREATE INDEX IF NOT EXISTS fiat_status_idx ON fiat_donations(status);
      CREATE UNIQUE INDEX IF NOT EXISTS fiat_transfer_content_idx ON fiat_donations(transfer_content);
      CREATE TABLE IF NOT EXISTS fiat_test_campaigns (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, bank TEXT NOT NULL,
        holder TEXT NOT NULL, last_four TEXT NOT NULL, account_fingerprint TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS fiat_donation_campaign (
        donation_id TEXT PRIMARY KEY REFERENCES fiat_donations(id),
        campaign_id TEXT NOT NULL REFERENCES fiat_test_campaigns(id));
      CREATE INDEX IF NOT EXISTS fiat_donation_campaign_idx ON fiat_donation_campaign(campaign_id);
      CREATE TABLE IF NOT EXISTS fiat_audit (
        id INTEGER PRIMARY KEY, donation_id TEXT NOT NULL, operator TEXT NOT NULL,
        action TEXT NOT NULL, bank_reference TEXT, note TEXT, created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS sepay_events (
        provider_id INTEGER PRIMARY KEY, fingerprint TEXT NOT NULL, account_key TEXT NOT NULL,
        reference_key TEXT NOT NULL, amount_vnd TEXT NOT NULL, donation_id TEXT,
        outcome TEXT NOT NULL, reason TEXT NOT NULL, created_at TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS sepay_reference_idx ON sepay_events(account_key,reference_key);
      CREATE TABLE IF NOT EXISTS sepay_references (
        account_key TEXT NOT NULL, reference_key TEXT NOT NULL, provider_id INTEGER NOT NULL,
        PRIMARY KEY(account_key,reference_key));`);
    return db;
  } catch (error) { if (db.isTransaction) db.exec('ROLLBACK'); db.close(); throw error; }
}

type Campaign = { id: string; name: string; bank: string; holder: string; lastFour: string };
const defaultCampaign: Campaign = { id: FIAT_CAMPAIGN_ID, name: FIAT_CAMPAIGN_NAME, bank: '', holder: '', lastFour: '' };
const campaignColumns = 'id,name,bank,holder,last_four AS lastFour';
const donationRows = 'SELECT d.*,c.campaign_id FROM fiat_donations d LEFT JOIN fiat_donation_campaign c ON d.id=c.donation_id';
const demoAccountPattern = /^TEST-[0-9]{6,16}$/;
const fingerprintAccount = (bank: string, account: string) => createHash('sha256').update(`${bank}:${account}`).digest('hex');
const demoBanks = new Set(['BIDV', 'Vietcombank', 'VietinBank', 'Agribank', 'MB', 'ACB', 'Techcombank']);
function getCampaign(db: DatabaseSync, id: string): Campaign | undefined {
  return id === FIAT_CAMPAIGN_ID ? defaultCampaign :
    db.prepare(`SELECT ${campaignColumns} FROM fiat_test_campaigns WHERE id=?`).get(id) as Campaign | undefined;
}
export function listTestCampaigns() {
  const db = connect();
  try {
    const rows = db.prepare(`SELECT ${campaignColumns} FROM fiat_test_campaigns ORDER BY created_at DESC,id`).all() as Campaign[];
    return { campaigns: [defaultCampaign, ...rows] };
  } finally { db.close(); }
}
export function createTestCampaign(body: Record<string, unknown>) {
  const name = typeof body.name === 'string' ? body.name.trim().normalize('NFC') : '';
  const holder = typeof body.holder === 'string' ? body.holder.trim().normalize('NFC') : '';
  const { bank, testAccount } = body;
  const clean = (value: string) => value.length >= 3 && value.length <= 80 && !/[\p{Cc}\p{Cf}]/u.test(value);
  if (!clean(name) || !clean(holder) || typeof bank !== 'string' || !demoBanks.has(bank) ||
      typeof testAccount !== 'string' || !demoAccountPattern.test(testAccount)) {
    throw new FiatError(400, 'Nhập tên đợt, tên chủ tài khoản mẫu, ngân hàng và số tài khoản dạng TEST-123456. Không nhập tài khoản thật.');
  }
  const id = randomUUID();
  const fingerprint = fingerprintAccount(bank, testAccount);
  const lastFour = testAccount.slice(-4);
  const db = connect();
  try {
    const result = db.prepare('INSERT INTO fiat_test_campaigns VALUES (?,?,?,?,?,?,?) ON CONFLICT(account_fingerprint) DO NOTHING')
      .run(id, name, bank, holder, lastFour, fingerprint, new Date().toISOString());
    if (!result.changes) throw new FiatError(409, 'Tài khoản Test này đã được dùng cho một đợt khác.');
    return { campaign: { id, name, bank, holder, lastFour } };
  } finally { db.close(); }
}
function campaignPayment(row: Row) {
  if (!row.campaign_id) return testPayment(row.transfer_content, row.amount_vnd);
  return { mode: 'mock' as const, qrPayload: `relief-demo:${row.campaign_id}:${row.transfer_content}:${row.amount_vnd}`, warning: FIAT_WARNING };
}

function publicDonation(row: Row, db?: DatabaseSync) {
  const operator = row.status === 'confirmed' && db
    ? db.prepare("SELECT operator FROM fiat_audit WHERE donation_id=? AND action='confirmed' ORDER BY id DESC LIMIT 1").get(row.id)?.operator : null;
  const confirmationSource = operator === 'sepay-local-test' ? 'sepay' : operator === 'local-admin' ? 'manual' : operator === 'local-bank-simulator' ? 'simulator' : null;
  return { id: row.id, lookupToken: row.lookup_token, campaignId: row.campaign_id ?? FIAT_CAMPAIGN_ID,
    amountVnd: row.amount_vnd, status: row.status, transferContent: row.transfer_content,
    createdAt: row.created_at, confirmedAt: row.confirmed_at, confirmationSource };
}
function adminDonation(row: Row, db: DatabaseSync) {
  const { lookupToken: _lookupToken, ...donation } = publicDonation(row, db);
  void _lookupToken;
  return { ...donation, bankReference: row.bank_reference, note: row.note };
}

export function createDonation(body: Record<string, unknown>) {
  if (typeof body.campaignId !== 'string' || typeof body.amountVnd !== 'string' ||
      !/^[1-9]\d{0,9}$/.test(body.amountVnd) || BigInt(body.amountVnd) > 1000000000n) {
    throw new FiatError(400, 'Invalid campaign or amount (1–1,000,000,000 VND).');
  }
  const row: Row = { id: randomUUID(), lookup_token: randomBytes(32).toString('hex'),
    amount_vnd: body.amountVnd, status: 'pending', transfer_content: `DEMO-${randomBytes(12).toString('hex').toUpperCase()}`,
    created_at: new Date().toISOString(), confirmed_at: null, bank_reference: null, note: null };
  const db = connect();
  try {
    const campaign = getCampaign(db, body.campaignId);
    if (!campaign) throw new FiatError(400, 'Đợt quyên góp không tồn tại.');
    if (campaign.id !== FIAT_CAMPAIGN_ID) row.campaign_id = campaign.id;
    const payment = campaignPayment(row);
    db.exec('BEGIN IMMEDIATE');
    db.prepare('INSERT INTO fiat_donations VALUES (?,?,?,?,?,?,?,?,?)').run(row.id, row.lookup_token, row.amount_vnd, row.status, row.transfer_content, row.created_at, null, null, null);
    if (row.campaign_id) db.prepare('INSERT INTO fiat_donation_campaign VALUES (?,?)').run(row.id, row.campaign_id);
    db.exec('COMMIT');
    return { donation: publicDonation(row), payment, campaign };
  } catch (error) { if (db.isTransaction) db.exec('ROLLBACK'); throw error; }
  finally { db.close(); }
}

export function lookupDonation(token: string) {
  if (!/^[a-f0-9]{64}$/.test(token)) throw new FiatError(404, 'Donation not found.');
  const db = connect();
  try {
    const row = db.prepare(donationRows + ' WHERE d.lookup_token=?').get(token) as Row | undefined;
    if (!row) throw new FiatError(404, 'Donation not found.');
    // An old test request outside the provider QR limits stays readable.
    let payment;
    try { payment = campaignPayment(row); }
    catch { payment = { mode: 'unavailable' as const, warning: 'Không tạo được QR test cho yêu cầu này. Không chuyển tiền thật.' }; }
    return { donation: publicDonation(row, db), payment, campaign: getCampaign(db, row.campaign_id ?? FIAT_CAMPAIGN_ID) };
  } finally { db.close(); }
}

export function fiatSummary(campaignId = FIAT_CAMPAIGN_ID) {
  const db = connect();
  try {
    if (!getCampaign(db, campaignId)) throw new FiatError(404, 'Đợt quyên góp không tồn tại.');
    const rows = db.prepare(`SELECT d.amount_vnd,d.status FROM fiat_donations d
      LEFT JOIN fiat_donation_campaign c ON c.donation_id=d.id WHERE COALESCE(c.campaign_id,?)=?`)
      .all(FIAT_CAMPAIGN_ID, campaignId) as Pick<Row, 'amount_vnd' | 'status'>[];
    return { mode: 'mock', campaignId,
      confirmedAmountVnd: rows.reduce((sum, row) => sum + (row.status === 'confirmed' ? BigInt(row.amount_vnd) : 0n), 0n).toString(),
      confirmedCount: rows.filter(row => row.status === 'confirmed').length,
      pendingCount: rows.filter(row => row.status === 'pending').length };
  } finally { db.close(); }
}

export function listDonations() {
  const db = connect();
  try { return { donations: (db.prepare(donationRows + ' ORDER BY d.created_at DESC,d.id').all() as Row[]).map(row => adminDonation(row, db)) }; }
  finally { db.close(); }
}

export function reconcileDonation(id: string, body: Record<string, unknown>) {
  const decision = body.decision;
  const reference = body.bankReference ?? '';
  const note = body.note ?? '';
  if ((decision !== 'confirmed' && decision !== 'rejected') || typeof reference !== 'string' ||
      reference.length > 128 || typeof note !== 'string' || note.length > 1000 ||
      (decision === 'confirmed' && !/^DEMO-[A-Za-z0-9][A-Za-z0-9._-]{0,122}$/.test(reference))) {
    throw new FiatError(400, 'Invalid reconciliation; confirmed references must begin with DEMO-.');
  }
  const db = connect();
  try {
    db.exec('BEGIN IMMEDIATE');
    const row = db.prepare(donationRows + ' WHERE d.id=?').get(id) as Row | undefined;
    if (!row) throw new FiatError(404, 'Donation not found.');
    if (row.status !== 'pending') {
      if (row.status === 'confirmed' && decision === 'confirmed' && row.bank_reference === reference) {
        db.exec('COMMIT'); return { donation: adminDonation(row, db) };
      }
      throw new FiatError(409, 'Final donation status cannot change.');
    }
    const bankReference = decision === 'confirmed' ? reference : null;
    if (bankReference && db.prepare('SELECT id FROM fiat_donations WHERE bank_reference=?').get(bankReference)) throw new FiatError(409, 'Mock bank reference already used.');
    const timestamp = new Date().toISOString();
    db.prepare('UPDATE fiat_donations SET status=?,confirmed_at=?,bank_reference=?,note=? WHERE id=?').run(decision, decision === 'confirmed' ? timestamp : null, bankReference, note || null, id);
    db.prepare('INSERT INTO fiat_audit(donation_id,operator,action,bank_reference,note,created_at) VALUES (?,?,?,?,?,?)').run(id, 'local-admin', decision, bankReference, note || null, timestamp);
    const updated = db.prepare(donationRows + ' WHERE d.id=?').get(id) as Row;
    db.exec('COMMIT');
    return { donation: adminDonation(updated, db) };
  } catch (error) { if (db.isTransaction) db.exec('ROLLBACK'); throw error; }
  finally { db.close(); }
}

// This is a private simulator, not a bank webhook. It never contacts a bank.
export function simulateCampaignTransfer(body: Record<string, unknown>) {
  const { bank, testAccount, amountVnd, transferContent } = body;
  if (typeof bank !== 'string' || !demoBanks.has(bank) || typeof testAccount !== 'string' || !demoAccountPattern.test(testAccount) ||
      typeof amountVnd !== 'string' || !/^[1-9][0-9]{0,9}$/.test(amountVnd) || BigInt(amountVnd) > 1000000000n ||
      typeof transferContent !== 'string' || !/^DEMO-[A-F0-9]{24}$/.test(transferContent)) {
    throw new FiatError(400, 'Cần ngân hàng, tài khoản Test, số tiền và mã nội dung demo hợp lệ.');
  }
  const db = connect();
  try {
    db.exec('BEGIN IMMEDIATE');
    const row = db.prepare(donationRows + ' WHERE d.transfer_content=?').get(transferContent) as Row | undefined;
    if (!row?.campaign_id) throw new FiatError(404, 'Không tìm thấy mã yêu cầu của đợt Test.');
    const destination = db.prepare('SELECT account_fingerprint FROM fiat_test_campaigns WHERE id=?').get(row.campaign_id);
    if (destination?.account_fingerprint !== fingerprintAccount(bank, testAccount) || amountVnd !== row.amount_vnd) {
      throw new FiatError(409, 'Không khớp tài khoản Test hoặc số tiền. Yêu cầu không đổi trạng thái.');
    }
    const reference = `DEMO-LOCAL-${row.id}`;
    if (row.status === 'confirmed' && row.bank_reference === reference &&
        publicDonation(row, db).confirmationSource === 'simulator') {
      db.exec('COMMIT'); return { donation: adminDonation(row, db) };
    }
    if (row.status !== 'pending') throw new FiatError(409, 'Yêu cầu đã có trạng thái cuối.');
    const timestamp = new Date().toISOString();
    db.prepare("UPDATE fiat_donations SET status='confirmed',confirmed_at=?,bank_reference=? WHERE id=?")
      .run(timestamp, reference, row.id);
    db.prepare("INSERT INTO fiat_audit(donation_id,operator,action,bank_reference,created_at) VALUES (?,'local-bank-simulator','confirmed',?,?)")
      .run(row.id, reference, timestamp);
    const updated = db.prepare(donationRows + ' WHERE d.id=?').get(row.id) as Row;
    db.exec('COMMIT');
    return { donation: adminDonation(updated, db) };
  } catch (error) { if (db.isTransaction) db.exec('ROLLBACK'); throw error; }
  finally { db.close(); }
}

export function processSepayEvent(event: SepayEvent, config: { account: string; va: string }) {
  const db = connect();
  try {
    db.exec('BEGIN IMMEDIATE');
    const fingerprint = sepayFingerprint(event);
    const previous = db.prepare('SELECT fingerprint FROM sepay_events WHERE provider_id=?').get(event.id);
    if (previous) {
      if (previous.fingerprint !== fingerprint) throw new FiatError(409, 'Conflicting webhook retry.');
      db.exec('COMMIT'); return { success: true };
    }
    const accountKey = sepayAccountKey(event.accountNumber);
    const referenceKey = sepayAccountKey(event.referenceCode);
    const duplicate = db.prepare('SELECT provider_id FROM sepay_references WHERE account_key=? AND reference_key=?').get(accountKey, referenceKey);
    db.prepare('INSERT OR IGNORE INTO sepay_references VALUES (?,?,?)').run(accountKey, referenceKey, event.id);
    const row = event.code && /^DEMO-[A-F0-9]{24}$/.test(event.code)
      ? db.prepare(donationRows + ' WHERE d.transfer_content=?').get(event.code) as Row | undefined : undefined;
    let reason = 'confirmed';
    if (event.gateway !== 'BIDV') reason = 'wrong_bank';
    else if (event.accountNumber !== config.account) reason = 'wrong_account';
    else if (event.subAccount !== config.va) reason = 'wrong_va';
    else if (event.transferType !== 'in') reason = 'outgoing';
    else if (duplicate) reason = 'duplicate_reference';
    else if (!row) reason = 'unmatched_code';
    else if (row.campaign_id) reason = 'campaign_mock_only';
    else if (row.amount_vnd !== String(event.transferAmount)) reason = 'amount_mismatch';
    else if (row.status !== 'pending') reason = 'final_state';
    const timestamp = new Date().toISOString();
    if (reason === 'confirmed' && row) {
      const reference = `DEMO-SEPAY-${event.id}`;
      if (db.prepare('SELECT id FROM fiat_donations WHERE bank_reference=?').get(reference)) reason = 'reference_used';
      else {
        db.prepare("UPDATE fiat_donations SET status='confirmed',confirmed_at=?,bank_reference=? WHERE id=? AND status='pending'").run(timestamp, reference, row.id);
        db.prepare('INSERT INTO fiat_audit(donation_id,operator,action,bank_reference,note,created_at) VALUES (?,?,?,?,?,?)').run(row.id, 'sepay-local-test', 'confirmed', reference, null, timestamp);
      }
    }
    const outcome = reason === 'confirmed' ? 'confirmed' : ['outgoing', 'duplicate_reference'].includes(reason) ? 'ignored' : 'review';
    db.prepare('INSERT INTO sepay_events VALUES (?,?,?,?,?,?,?,?,?)').run(event.id, fingerprint, accountKey, referenceKey, String(event.transferAmount), row?.id ?? null, outcome, reason, timestamp);
    db.exec('COMMIT');
    return { success: true };
  } catch (error) { if (db.isTransaction) db.exec('ROLLBACK'); throw error; }
  finally { db.close(); }
}

export function listSepayEvents() {
  const db = connect();
  try { return { events: db.prepare('SELECT provider_id AS providerId,amount_vnd AS amountVnd,donation_id AS donationId,outcome,reason,created_at AS createdAt FROM sepay_events ORDER BY created_at DESC,provider_id DESC LIMIT 200').all() }; }
  finally { db.close(); }
}
