import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { FiatError } from './fiat-error';
import { fundAccountNumber, fundIncomeVnd, fundOutflows } from './live-donations';
import { parseStatement } from './statement-file';
import { cleanVoucher, VOUCHER_EXT, type VoucherType } from './voucher-file';

// Disbursement proposals with a 3-of-5 approval rule. SIMULATION ONLY for now (Duy's decision,
// 04/12/2026): there is no real group of 5 approvers yet. The feature is hard-disabled in
// public-draft (Azure) regardless of any other variable; opening it there needs a code change
// and review, not an env flip (docs/vnd-disbursement-next.md).
//
// Approval on this website is a governance record. It does not lock the bank account and does
// not move money: after quorum the account holder transfers in the banking app and reports it.
// Data lives in its own SQLite file; the owners ledger and the live ledger are only read.
export function disbursementEnabled() {
  return process.env.OWNER_PORTAL_MODE === 'local-preview' && process.env.DISBURSEMENT_MODE === 'simulation' && !!process.env.DISBURSEMENT_DB_PATH;
}
function requireEnabled() {
  if (!disbursementEnabled()) throw new FiatError(503, 'Chức năng đề nghị chi đang chờ: chưa có nhóm 5 người duyệt.');
}
export const GROUP_SIZE = 5;
export const QUORUM = 3;
const DAY = 86_400_000;
const STATUS_TEXT: Record<string, string> = {
  pending: 'Chờ duyệt', approved: 'Đã duyệt, chờ chuyển', reported: 'Người chuyển đã báo chi',
  rejected: 'Bị từ chối', cancelled: 'Đã hủy', expired: 'Hết hạn', reconciled: 'Đã đối soát', needs_explanation: 'Cần giải trình',
};
const SPENT = ['reported', 'reconciled', 'needs_explanation'];
const RESERVING = ['pending', 'approved'];
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const hash256 = (b: Buffer) => createHash('sha256').update(b).digest('hex');

function database() {
  requireEnabled();
  const path = resolve(process.env.DISBURSEMENT_DB_PATH!);
  for (const other of [process.env.OWNER_DB_PATH, process.env.LIVE_DONATIONS_DB_PATH, process.env.FIAT_TEST_DB_PATH])
    if (other && resolve(other) === path) throw new FiatError(503, 'Sổ đề nghị chi phải là file riêng.');
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  const allowed = new Set(['disb_members', 'disb_proposals', 'disb_versions', 'disb_votes', 'disb_log', 'disb_vouchers', 'disb_outflows', 'disb_statements', 'disb_statement_lines', 'disb_outflow_corrections']);
  if (db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().some(r => !allowed.has(String(r.name)))) {
    db.close(); throw new FiatError(503, 'Sổ đề nghị chi phải là file riêng.');
  }
  db.exec(`PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS disb_members (
      fund_id TEXT NOT NULL, user_id TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('invited','active','declined')),
      invited_at INTEGER NOT NULL, responded_at INTEGER, PRIMARY KEY(fund_id,user_id));
    CREATE TABLE IF NOT EXISTS disb_proposals (
      id TEXT PRIMARY KEY, fund_id TEXT NOT NULL, proposer_id TEXT NOT NULL, version INTEGER NOT NULL,
      status TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
      approved_at INTEGER, reported_at INTEGER, transfer_date TEXT, transfer_ref_hash TEXT UNIQUE, report_note TEXT);
    CREATE INDEX IF NOT EXISTS disb_proposal_fund ON disb_proposals(fund_id);
    CREATE TABLE IF NOT EXISTS disb_versions (
      proposal_id TEXT NOT NULL REFERENCES disb_proposals(id), version INTEGER NOT NULL,
      recipient_name TEXT NOT NULL, recipient_bank TEXT NOT NULL, recipient_account TEXT NOT NULL,
      purpose TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount > 0), deadline TEXT NOT NULL,
      content_hash TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(proposal_id,version));
    CREATE TABLE IF NOT EXISTS disb_votes (
      proposal_id TEXT NOT NULL, version INTEGER NOT NULL, voter_id TEXT NOT NULL,
      decision TEXT NOT NULL CHECK(decision IN ('approve','reject')), note TEXT, created_at INTEGER NOT NULL,
      PRIMARY KEY(proposal_id,version,voter_id), FOREIGN KEY(proposal_id,version) REFERENCES disb_versions(proposal_id,version));
    CREATE TABLE IF NOT EXISTS disb_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT, proposal_id TEXT, fund_id TEXT NOT NULL, at INTEGER NOT NULL,
      actor_id TEXT NOT NULL, kind TEXT NOT NULL, version INTEGER);
    CREATE TABLE IF NOT EXISTS disb_vouchers (
      id TEXT PRIMARY KEY, proposal_id TEXT NOT NULL REFERENCES disb_proposals(id), label TEXT NOT NULL,
      type TEXT NOT NULL, size INTEGER NOT NULL, sha256 TEXT NOT NULL, uploaded_at INTEGER NOT NULL, uploader_id TEXT NOT NULL,
      withdrawn_at INTEGER, withdraw_reason TEXT);
    CREATE INDEX IF NOT EXISTS disb_voucher_proposal ON disb_vouchers(proposal_id);
    CREATE TRIGGER IF NOT EXISTS disb_vouchers_fixed BEFORE UPDATE ON disb_vouchers
      WHEN NEW.id<>OLD.id OR NEW.proposal_id<>OLD.proposal_id OR NEW.sha256<>OLD.sha256 OR NEW.size<>OLD.size OR NEW.type<>OLD.type OR OLD.withdrawn_at IS NOT NULL
      BEGIN SELECT RAISE(ABORT,'vouchers are fixed; only one withdrawal is recorded'); END;
    CREATE TRIGGER IF NOT EXISTS disb_vouchers_kept BEFORE DELETE ON disb_vouchers BEGIN SELECT RAISE(ABORT,'vouchers are kept'); END;
    CREATE TABLE IF NOT EXISTS disb_outflows (
      event_key TEXT PRIMARY KEY, fund_id TEXT NOT NULL, amount INTEGER, event_at INTEGER NOT NULL,
      kind TEXT NOT NULL CHECK(kind IN ('proposal','unexplained','not-fund')), proposal_id TEXT UNIQUE REFERENCES disb_proposals(id),
      status TEXT NOT NULL CHECK(status IN ('reconciled','needs_explanation','not-fund')), reason TEXT,
      note TEXT NOT NULL, classified_by TEXT NOT NULL, classified_at INTEGER NOT NULL);
    -- A classification changes only through a correction recorded first, with the old values,
    -- and the update must carry exactly the correction's new values. Corrections are append-only.
    CREATE TABLE IF NOT EXISTS disb_outflow_corrections (
      id INTEGER PRIMARY KEY AUTOINCREMENT, event_key TEXT NOT NULL REFERENCES disb_outflows(event_key), fund_id TEXT NOT NULL,
      old_kind TEXT NOT NULL, old_proposal_id TEXT, old_status TEXT NOT NULL, old_reason TEXT, old_note TEXT NOT NULL, old_classified_by TEXT NOT NULL, old_classified_at INTEGER NOT NULL,
      new_kind TEXT NOT NULL, new_proposal_id TEXT, new_status TEXT NOT NULL, new_reason TEXT, reason TEXT NOT NULL, corrected_by TEXT NOT NULL, corrected_at INTEGER NOT NULL,
      UNIQUE(event_key, old_classified_at));
    CREATE TRIGGER IF NOT EXISTS disb_corrections_append_u BEFORE UPDATE ON disb_outflow_corrections BEGIN SELECT RAISE(ABORT,'corrections are append-only'); END;
    CREATE TRIGGER IF NOT EXISTS disb_corrections_append_d BEFORE DELETE ON disb_outflow_corrections BEGIN SELECT RAISE(ABORT,'corrections are append-only'); END;
    DROP TRIGGER IF EXISTS disb_outflows_final_u;
    CREATE TRIGGER IF NOT EXISTS disb_outflows_corrected_only BEFORE UPDATE ON disb_outflows
      WHEN NOT EXISTS (SELECT 1 FROM disb_outflow_corrections c WHERE c.event_key=OLD.event_key AND c.old_classified_at=OLD.classified_at
        AND c.old_kind=OLD.kind AND c.old_proposal_id IS OLD.proposal_id AND c.old_status=OLD.status
        AND c.corrected_at=NEW.classified_at AND c.new_kind=NEW.kind AND c.new_proposal_id IS NEW.proposal_id AND c.new_status=NEW.status
        AND c.new_reason IS NEW.reason AND c.reason=NEW.note AND c.corrected_by=NEW.classified_by)
        OR NEW.event_key<>OLD.event_key OR NEW.fund_id<>OLD.fund_id OR NEW.amount IS NOT OLD.amount OR NEW.event_at<>OLD.event_at
      BEGIN SELECT RAISE(ABORT,'outflow classification is final'); END;
    CREATE TRIGGER IF NOT EXISTS disb_outflows_final_d BEFORE DELETE ON disb_outflows BEGIN SELECT RAISE(ABORT,'outflow classification is final'); END;
    CREATE TABLE IF NOT EXISTS disb_statements (
      id TEXT PRIMARY KEY, fund_id TEXT NOT NULL, sha256 TEXT NOT NULL, period_from TEXT, period_to TEXT,
      out_lines INTEGER NOT NULL, new_lines INTEGER NOT NULL, account_match INTEGER, imported_by TEXT NOT NULL, imported_at INTEGER NOT NULL,
      UNIQUE(fund_id, sha256));
    CREATE TABLE IF NOT EXISTS disb_statement_lines (
      event_key TEXT PRIMARY KEY, fund_id TEXT NOT NULL, statement_id TEXT NOT NULL REFERENCES disb_statements(id),
      ref_hash TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount > 0), event_date TEXT NOT NULL, event_at INTEGER NOT NULL,
      has_time INTEGER NOT NULL, description TEXT NOT NULL, UNIQUE(fund_id, ref_hash, amount));
    CREATE TRIGGER IF NOT EXISTS disb_statements_final_u BEFORE UPDATE ON disb_statements BEGIN SELECT RAISE(ABORT,'statements are final'); END;
    CREATE TRIGGER IF NOT EXISTS disb_statements_final_d BEFORE DELETE ON disb_statements BEGIN SELECT RAISE(ABORT,'statements are final'); END;
    CREATE TRIGGER IF NOT EXISTS disb_statement_lines_final_u BEFORE UPDATE ON disb_statement_lines BEGIN SELECT RAISE(ABORT,'statements are final'); END;
    CREATE TRIGGER IF NOT EXISTS disb_statement_lines_final_d BEFORE DELETE ON disb_statement_lines BEGIN SELECT RAISE(ABORT,'statements are final'); END;
    CREATE TRIGGER IF NOT EXISTS disb_log_append_only_u BEFORE UPDATE ON disb_log BEGIN SELECT RAISE(ABORT,'append-only'); END;
    CREATE TRIGGER IF NOT EXISTS disb_log_append_only_d BEFORE DELETE ON disb_log BEGIN SELECT RAISE(ABORT,'append-only'); END;
    CREATE TRIGGER IF NOT EXISTS disb_versions_frozen BEFORE UPDATE ON disb_versions BEGIN SELECT RAISE(ABORT,'versions are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS disb_votes_final BEFORE UPDATE ON disb_votes BEGIN SELECT RAISE(ABORT,'votes are final'); END;`);
  return db;
}
function tx<T>(db: DatabaseSync, work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try { const result = work(); db.exec('COMMIT'); return result; } catch (error) { if (db.isTransaction) db.exec('ROLLBACK'); throw error; }
}

// ---- Owners ledger, read-only: accounts and fund ownership are never taken from the client.
type User = { id: string; username: string; name: string };
type Fund = { id: string; name: string; ownerId: string };
function owners<T>(work: (db: DatabaseSync) => T): T {
  if (!process.env.OWNER_DB_PATH) throw new FiatError(503, 'Chưa cấu hình kho chủ quỹ.');
  const db = new DatabaseSync(resolve(process.env.OWNER_DB_PATH), { readOnly: true });
  try { return work(db); } finally { db.close(); }
}
function users(ids: string[]): Map<string, User> {
  if (!ids.length) return new Map();
  return owners(db => new Map(db.prepare(`SELECT id,username,name FROM owner_users WHERE id IN (${ids.map(() => '?').join(',')})`).all(...ids)
    .map(r => [String(r.id), { id: String(r.id), username: String(r.username), name: String(r.name) }])));
}
function fundsById(ids: string[]): Map<string, Fund> {
  if (!ids.length) return new Map();
  return owners(db => new Map(db.prepare(`SELECT id,name,owner_id FROM owner_funds WHERE id IN (${ids.map(() => '?').join(',')})`).all(...ids)
    .map(r => [String(r.id), { id: String(r.id), name: String(r.name), ownerId: String(r.owner_id) }])));
}
function ownedFunds(userId: string): Fund[] {
  return owners(db => db.prepare('SELECT id,name,owner_id FROM owner_funds WHERE owner_id=? ORDER BY created_at DESC').all(userId)
    .map(r => ({ id: String(r.id), name: String(r.name), ownerId: String(r.owner_id) })));
}
function ownFund(userId: string, fundId: unknown): Fund {
  const fund = typeof fundId === 'string' ? fundsById([fundId]).get(fundId) : undefined;
  if (!fund || fund.ownerId !== userId) throw new FiatError(404, 'Không tìm thấy quỹ của bạn.');
  return fund;
}

// ---- Input validation. Messages are written for people who are not technical.
function text(value: unknown, min: number, max: number, message: string) {
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max || /[\p{Cc}\p{Cf}]/u.test(value)) throw new FiatError(400, message);
  return value.trim().replace(/\s+/g, ' ');
}
const vnDate = (ms: number) => new Date(ms + 7 * 3600_000).toISOString().slice(0, 10);
const endOfDay = (date: string) => Date.parse(`${date}T23:59:59.999+07:00`);
function content(input: Record<string, unknown>, now: number) {
  const recipientName = text(input.recipientName, 2, 120, 'Tên người hoặc đơn vị nhận cần từ 2 đến 120 ký tự.');
  const recipientBank = text(input.recipientBank, 2, 60, 'Tên ngân hàng nhận cần từ 2 đến 60 ký tự.');
  const recipientAccount = typeof input.recipientAccount === 'string' ? input.recipientAccount.replace(/[\s.-]/g, '') : '';
  if (!/^\d{6,20}$/.test(recipientAccount)) throw new FiatError(400, 'Số tài khoản nhận chỉ gồm 6 đến 20 chữ số.');
  const purpose = text(input.purpose, 10, 1000, 'Mục đích chi cần từ 10 đến 1000 ký tự.');
  const raw = typeof input.amountVnd === 'number' ? String(input.amountVnd) : typeof input.amountVnd === 'string' ? input.amountVnd.replace(/[.,\s]/g, '') : '';
  if (!/^[1-9]\d{0,10}$/.test(raw) || Number(raw) > 10_000_000_000) throw new FiatError(400, 'Số tiền là số nguyên VND, lớn hơn 0.');
  const deadline = typeof input.deadline === 'string' ? input.deadline : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(deadline) || Number.isNaN(endOfDay(deadline)) || vnDate(endOfDay(deadline)) !== deadline) throw new FiatError(400, 'Thời hạn không hợp lệ.');
  if (deadline < vnDate(now) || endOfDay(deadline) > now + 366 * DAY) throw new FiatError(400, 'Thời hạn phải từ hôm nay đến tối đa một năm tới.');
  return { recipientName, recipientBank, recipientAccount, purpose, amount: Number(raw), deadline };
}
type Content = ReturnType<typeof content>;
// The hash binds a vote to the exact content the approver saw. A random nonce keeps the
// low-entropy account number from being guessed from the hash; the hash is never published.
const contentHash = (fundId: string, version: number, c: Content) =>
  hash(JSON.stringify([fundId, version, c.recipientName, c.recipientBank, c.recipientAccount, c.purpose, c.amount, c.deadline, randomBytes(16).toString('hex')]));

function log(db: DatabaseSync, fundId: string, proposalId: string | null, actor: string, kind: string, version: number | null, now: number) {
  db.prepare('INSERT INTO disb_log (proposal_id,fund_id,at,actor_id,kind,version) VALUES (?,?,?,?,?,?)').run(proposalId, fundId, now, actor, kind, version);
}
function expire(db: DatabaseSync, now: number) {
  const rows = db.prepare(`SELECT p.id, p.fund_id, p.version, v.deadline FROM disb_proposals p JOIN disb_versions v ON v.proposal_id=p.id AND v.version=p.version
    WHERE p.status IN ('pending','approved')`).all();
  for (const r of rows) if (endOfDay(String(r.deadline)) < now) {
    db.prepare("UPDATE disb_proposals SET status='expired', updated_at=? WHERE id=? AND status IN ('pending','approved')").run(now, r.id);
    log(db, String(r.fund_id), String(r.id), 'system', 'expired', Number(r.version), now);
  }
}
function activeMembers(db: DatabaseSync, fundId: string) {
  return db.prepare("SELECT user_id FROM disb_members WHERE fund_id=? AND status='active'").all(fundId).map(r => String(r.user_id));
}
function money(db: DatabaseSync, fundId: string, excludeProposal?: string) {
  const income = fundIncomeVnd(fundId) ?? 0;
  const sum = (statuses: string[]) => Number(db.prepare(`SELECT COALESCE(SUM(v.amount),0) n FROM disb_proposals p JOIN disb_versions v ON v.proposal_id=p.id AND v.version=p.version
      WHERE p.fund_id=? AND p.id<>? AND p.status IN (${statuses.map(() => '?').join(',')})`).get(fundId, excludeProposal ?? '', ...statuses)?.n ?? 0);
  // A reported proposal reserves its amount until a bank outflow is matched to it; from then on the
  // outflow's own amount counts instead, so nothing is subtracted twice. Fund outflows without a
  // proposal ("cần giải trình") are subtracted once as well. "Không thuộc quỹ" is never counted.
  const committed = sum(RESERVING), reported = sum(['reported']);
  const out = (where: string) => Number(db.prepare(`SELECT COALESCE(SUM(amount),0) n FROM disb_outflows WHERE fund_id=? AND (proposal_id IS NULL OR proposal_id<>?) AND ${where}`).get(fundId, excludeProposal ?? '')?.n ?? 0);
  const spent = out("kind IN ('proposal','unexplained')"), unexplained = out("status='needs_explanation'");
  return { incomeVnd: income, committedVnd: committed, reportedVnd: reported, spentVnd: spent, unexplainedVnd: unexplained, availableVnd: income - committed - reported - spent };
}
function proposal(db: DatabaseSync, id: unknown) {
  const p = typeof id === 'string' ? db.prepare('SELECT * FROM disb_proposals WHERE id=?').get(id) : undefined;
  if (!p) throw new FiatError(404, 'Không tìm thấy đề nghị chi.');
  return p;
}

// ---- Approver group. The fund owner invites; each person accepts for themself. The owner
// cannot be an approver of their own fund, so 3 approvals always come from 3 other people.
export function inviteApprover(userId: string, input: Record<string, unknown>, now = Date.now()) {
  const fund = ownFund(userId, input.fundId);
  const username = typeof input.username === 'string' ? input.username.trim().toLowerCase().replace(/^@/, '') : '';
  const invitee = owners(db => db.prepare('SELECT id FROM owner_users WHERE username=?').get(username));
  if (!invitee) throw new FiatError(404, 'Không có tài khoản với tên đăng nhập này. Người được mời cần tự đăng ký trước.');
  const inviteeId = String(invitee.id);
  if (inviteeId === userId) throw new FiatError(400, 'Chủ quỹ không thể tự duyệt khoản chi của quỹ mình.');
  const db = database();
  try {
    tx(db, () => {
      const current = db.prepare('SELECT status FROM disb_members WHERE fund_id=? AND user_id=?').get(fund.id, inviteeId);
      if (current && current.status !== 'declined') throw new FiatError(409, current.status === 'active' ? 'Người này đã ở trong nhóm duyệt.' : 'Người này đã được mời, đang chờ trả lời.');
      const taken = Number(db.prepare("SELECT COUNT(*) n FROM disb_members WHERE fund_id=? AND status<>'declined'").get(fund.id)?.n);
      if (taken >= GROUP_SIZE) throw new FiatError(409, `Nhóm duyệt đã đủ ${GROUP_SIZE} người hoặc lời mời.`);
      db.prepare(`INSERT INTO disb_members VALUES (?,?,'invited',?,NULL) ON CONFLICT(fund_id,user_id) DO UPDATE SET status='invited', invited_at=excluded.invited_at, responded_at=NULL`)
        .run(fund.id, inviteeId, now);
      log(db, fund.id, null, userId, 'invited', null, now);
    });
    return { ok: true };
  } finally { db.close(); }
}
export function revokeInvitation(userId: string, input: Record<string, unknown>, now = Date.now()) {
  const fund = ownFund(userId, input.fundId);
  const db = database();
  try {
    tx(db, () => {
      const changed = db.prepare("DELETE FROM disb_members WHERE fund_id=? AND user_id=? AND status='invited'").run(fund.id, String(input.userId ?? ''));
      if (Number(changed.changes) !== 1) throw new FiatError(409, 'Chỉ thu hồi được lời mời chưa được trả lời. Thành viên đã nhận lời không thể bị gỡ ở bản này.');
      log(db, fund.id, null, userId, 'invitation_revoked', null, now);
    });
    return { ok: true };
  } finally { db.close(); }
}
export function respondInvitation(userId: string, input: Record<string, unknown>, now = Date.now()) {
  if (input.accept !== true && input.accept !== false) throw new FiatError(400, 'Vui lòng chọn nhận lời hoặc từ chối.');
  const fundId = String(input.fundId ?? '');
  const db = database();
  try {
    tx(db, () => {
      const changed = db.prepare("UPDATE disb_members SET status=?, responded_at=? WHERE fund_id=? AND user_id=? AND status='invited'")
        .run(input.accept ? 'active' : 'declined', now, fundId, userId);
      if (Number(changed.changes) !== 1) throw new FiatError(404, 'Không tìm thấy lời mời đang chờ.');
      log(db, fundId, null, userId, input.accept ? 'joined' : 'declined', null, now);
    });
    return { ok: true };
  } finally { db.close(); }
}

// ---- Proposals.
function insertVersion(db: DatabaseSync, id: string, fundId: string, version: number, c: Content, now: number) {
  db.prepare('INSERT INTO disb_versions VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run(id, version, c.recipientName, c.recipientBank, c.recipientAccount, c.purpose, c.amount, c.deadline, contentHash(fundId, version, c), now);
}
function overLimit(db: DatabaseSync, fundId: string, amount: number, exclude?: string) {
  const m = money(db, fundId, exclude);
  if (amount > m.availableVnd) throw new FiatError(409, `Số tiền vượt số còn có thể đề nghị (${new Intl.NumberFormat('vi-VN').format(Math.max(0, m.availableVnd))} ₫). Số này bằng tiền quỹ đã nhận trừ các đề nghị đang chờ, đã duyệt hoặc đã báo chi.`);
}
export function createProposal(userId: string, input: Record<string, unknown>, now = Date.now()) {
  const fund = ownFund(userId, input.fundId);
  const c = content(input, now);
  const db = database();
  try {
    return tx(db, () => {
      expire(db, now);
      if (activeMembers(db, fund.id).length < GROUP_SIZE) throw new FiatError(409, `Cần đủ ${GROUP_SIZE} người đã nhận lời vào nhóm duyệt trước khi lập đề nghị chi.`);
      overLimit(db, fund.id, c.amount);
      const id = randomUUID();
      db.prepare("INSERT INTO disb_proposals (id,fund_id,proposer_id,version,status,created_at,updated_at) VALUES (?,?,?,1,'pending',?,?)").run(id, fund.id, userId, now, now);
      insertVersion(db, id, fund.id, 1, c, now);
      log(db, fund.id, id, userId, 'created', 1, now);
      return { id, version: 1 };
    });
  } finally { db.close(); }
}
export function editProposal(userId: string, input: Record<string, unknown>, now = Date.now()) {
  const c = content(input, now);
  const db = database();
  try {
    return tx(db, () => {
      expire(db, now);
      const p = proposal(db, input.id);
      if (p.proposer_id !== userId) throw new FiatError(404, 'Không tìm thấy đề nghị chi.');
      if (p.status !== 'pending') throw new FiatError(409, 'Chỉ sửa được đề nghị đang chờ duyệt.');
      overLimit(db, String(p.fund_id), c.amount, String(p.id));
      const version = Number(p.version) + 1;
      insertVersion(db, String(p.id), String(p.fund_id), version, c, now);
      // Votes are keyed by version: every earlier approval stops counting.
      db.prepare('UPDATE disb_proposals SET version=?, updated_at=? WHERE id=? AND version=?').run(version, now, p.id, p.version);
      log(db, String(p.fund_id), String(p.id), userId, 'edited', version, now);
      return { id: String(p.id), version };
    });
  } finally { db.close(); }
}
export function voteProposal(userId: string, input: Record<string, unknown>, now = Date.now()) {
  if (input.decision !== 'approve' && input.decision !== 'reject') throw new FiatError(400, 'Vui lòng chọn duyệt hoặc từ chối.');
  const note = typeof input.note === 'string' ? input.note.trim() : '';
  if (note.length > 300 || /[\p{Cc}\p{Cf}]/u.test(note)) throw new FiatError(400, 'Ghi chú tối đa 300 ký tự.');
  if (input.decision === 'reject' && note.length < 5) throw new FiatError(400, 'Khi từ chối, hãy ghi lý do (ít nhất 5 ký tự) để chủ quỹ biết cần sửa gì.');
  const db = database();
  try {
    return tx(db, () => {
      expire(db, now);
      const p = proposal(db, input.id);
      if (!activeMembers(db, String(p.fund_id)).includes(userId)) throw new FiatError(404, 'Không tìm thấy đề nghị chi.');
      if (p.proposer_id === userId) throw new FiatError(403, 'Người lập đề nghị không thể tự duyệt.');
      if (p.status !== 'pending') throw new FiatError(409, `Đề nghị này đang ở trạng thái “${STATUS_TEXT[String(p.status)]}”, không thể duyệt nữa.`);
      const v = db.prepare('SELECT * FROM disb_versions WHERE proposal_id=? AND version=?').get(p.id, p.version)!;
      if (Number(input.version) !== Number(p.version) || input.contentHash !== v.content_hash)
        throw new FiatError(409, 'Nội dung đề nghị vừa được sửa. Hãy tải lại trang và đọc kỹ nội dung mới trước khi duyệt.');
      if (db.prepare('SELECT 1 FROM disb_votes WHERE proposal_id=? AND version=? AND voter_id=?').get(p.id, p.version, userId))
        throw new FiatError(409, 'Bạn đã bỏ phiếu cho nội dung này.');
      db.prepare('INSERT INTO disb_votes VALUES (?,?,?,?,?,?)').run(String(p.id), Number(p.version), userId, String(input.decision), note || null, now);
      log(db, String(p.fund_id), String(p.id), userId, input.decision === 'approve' ? 'approved_vote' : 'rejected_vote', Number(p.version), now);
      const count = (d: string) => Number(db.prepare('SELECT COUNT(*) n FROM disb_votes WHERE proposal_id=? AND version=? AND decision=?').get(p.id, p.version, d)?.n);
      let status = 'pending';
      if (count('approve') >= QUORUM) {
        overLimit(db, String(p.fund_id), Number(v.amount), String(p.id));
        status = 'approved';
        db.prepare("UPDATE disb_proposals SET status='approved', approved_at=?, updated_at=? WHERE id=? AND status='pending'").run(now, now, p.id);
        log(db, String(p.fund_id), String(p.id), 'system', 'quorum_reached', Number(p.version), now);
      } else if (count('reject') > GROUP_SIZE - QUORUM) {
        status = 'rejected';
        db.prepare("UPDATE disb_proposals SET status='rejected', updated_at=? WHERE id=? AND status='pending'").run(now, p.id);
        log(db, String(p.fund_id), String(p.id), 'system', 'rejected', Number(p.version), now);
      }
      return { ok: true, status, statusText: STATUS_TEXT[status] };
    });
  } finally { db.close(); }
}
export function cancelProposal(userId: string, input: Record<string, unknown>, now = Date.now()) {
  const db = database();
  try {
    tx(db, () => {
      expire(db, now);
      const p = proposal(db, input.id);
      if (p.proposer_id !== userId) throw new FiatError(404, 'Không tìm thấy đề nghị chi.');
      const changed = db.prepare("UPDATE disb_proposals SET status='cancelled', updated_at=? WHERE id=? AND status IN ('pending','approved')").run(now, p.id);
      if (Number(changed.changes) !== 1) throw new FiatError(409, 'Chỉ hủy được đề nghị chưa báo chi.');
      log(db, String(p.fund_id), String(p.id), userId, 'cancelled', Number(p.version), now);
    });
    return { ok: true };
  } finally { db.close(); }
}
// The account holder declares the transfer. This is a self-report, never "bank confirmed".
export function reportTransfer(userId: string, input: Record<string, unknown>, now = Date.now()) {
  const ref = typeof input.transferRef === 'string' ? input.transferRef.trim().toUpperCase() : '';
  if (!/^[A-Z0-9][A-Z0-9._/-]{3,63}$/.test(ref)) throw new FiatError(400, 'Mã giao dịch ngân hàng gồm 4 đến 64 chữ hoặc số, xem trong biên lai của app ngân hàng.');
  const date = typeof input.transferDate === 'string' ? input.transferDate : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(endOfDay(date)) || date > vnDate(now)) throw new FiatError(400, 'Ngày chuyển không hợp lệ hoặc ở tương lai.');
  const note = typeof input.note === 'string' ? input.note.trim() : '';
  if (note.length > 300 || /[\p{Cc}\p{Cf}]/u.test(note)) throw new FiatError(400, 'Ghi chú tối đa 300 ký tự.');
  const db = database();
  try {
    tx(db, () => {
      expire(db, now);
      const p = proposal(db, input.id);
      const fund = fundsById([String(p.fund_id)]).get(String(p.fund_id));
      if (!fund || fund.ownerId !== userId) throw new FiatError(404, 'Không tìm thấy đề nghị chi.');
      if (p.status !== 'approved') throw new FiatError(409, 'Chỉ báo đã chuyển cho đề nghị đã đủ 3 người duyệt.');
      if (date < vnDate(Number(p.approved_at))) throw new FiatError(400, 'Ngày chuyển không thể trước ngày đề nghị đủ duyệt.');
      const refHash = hash('disbursement-transfer:' + ref);
      if (db.prepare('SELECT 1 FROM disb_proposals WHERE transfer_ref_hash=?').get(refHash)) throw new FiatError(409, 'Mã giao dịch này đã được dùng cho một đề nghị khác.');
      const changed = db.prepare("UPDATE disb_proposals SET status='reported', reported_at=?, transfer_date=?, transfer_ref_hash=?, report_note=?, updated_at=? WHERE id=? AND status='approved'")
        .run(now, date, refHash, note || null, now, p.id);
      if (Number(changed.changes) !== 1) throw new FiatError(409, 'Đề nghị này đã được báo chi.');
      log(db, String(p.fund_id), String(p.id), userId, 'reported', Number(p.version), now);
    });
    return { ok: true };
  } finally { db.close(); }
}

// ---- Outflows: the fund owner classifies each bank "out" notification once. Nothing is matched
// automatically and nothing is made to look regular: a different amount or a transfer before the
// approval is recorded as "Cần giải trình" with the reason, never as reconciled.
const OUTFLOW_KINDS = ['proposal', 'unexplained', 'not-fund'];
type OutflowEvent = { key: string; amountVnd: number | null; atMs: number; dateOnly: boolean };
// Decides what an outflow means for the fund and, when it is matched to a proposal, moves that
// proposal to "reconciled" or "needs explanation". Shared by first classification and correction.
function decide(db: DatabaseSync, fund: Fund, event: OutflowEvent, kind: unknown, proposalId: unknown, userId: string, now: number) {
  if (!OUTFLOW_KINDS.includes(String(kind))) throw new FiatError(400, 'Hãy chọn cách phân loại khoản tiền ra.');
  if (kind !== 'not-fund' && (event.amountVnd == null || event.amountVnd <= 0)) throw new FiatError(409, 'Khoản này thiếu số tiền nên chưa thể tính vào chi của quỹ.');
  if (kind !== 'proposal') return { proposalId: null, status: kind === 'not-fund' ? 'not-fund' : 'needs_explanation', reason: kind === 'unexplained' ? 'Tiền ra của quỹ chưa gắn với đề nghị chi nào' : null };
  const p = proposal(db, proposalId);
  if (p.fund_id !== fund.id) throw new FiatError(404, 'Không tìm thấy đề nghị chi.');
  if (p.status !== 'reported') throw new FiatError(409, 'Chỉ khớp được với đề nghị đã đủ duyệt, đã báo chi và chưa gắn khoản tiền ra nào.');
  const approved = Number(db.prepare('SELECT amount FROM disb_versions WHERE proposal_id=? AND version=?').get(p.id, p.version)?.amount);
  let reason: string | null = null;
  // A statement line may carry only a date: then only a day before approval counts as early.
  if (event.dateOnly ? vnDate(event.atMs) < vnDate(Number(p.approved_at)) : event.atMs < Number(p.approved_at)) reason = 'Tiền ra trước khi đề nghị đủ 3 người duyệt';
  else if (event.amountVnd !== approved) reason = `Số tiền ra (${new Intl.NumberFormat('vi-VN').format(event.amountVnd!)} ₫) khác số được duyệt (${new Intl.NumberFormat('vi-VN').format(approved)} ₫)`;
  const status = reason ? 'needs_explanation' : 'reconciled';
  db.prepare("UPDATE disb_proposals SET status=?, updated_at=? WHERE id=? AND status='reported'").run(status, now, p.id);
  log(db, fund.id, String(p.id), userId, reason ? 'outflow_mismatch' : 'outflow_matched', Number(p.version), now);
  return { proposalId: String(p.id), status, reason };
}
export function classifyOutflow(userId: string, input: Record<string, unknown>, now = Date.now()) {
  const fund = ownFund(userId, input.fundId);
  if (!OUTFLOW_KINDS.includes(String(input.kind))) throw new FiatError(400, 'Hãy chọn cách phân loại khoản tiền ra.');
  const note = text(input.note, 5, 300, 'Hãy ghi căn cứ phân loại, từ 5 đến 300 ký tự, ví dụ: khớp biên lai chuyển khoản lúc 9:05.');
  const db = database();
  try {
    return tx(db, () => {
      const event = outflowsOf(db, fund.id, true).find(e => e.key === input.key);
      if (!event) throw new FiatError(404, 'Không tìm thấy khoản tiền ra của quỹ này.');
      if (db.prepare('SELECT 1 FROM disb_outflows WHERE event_key=?').get(event.key)) throw new FiatError(409, 'Khoản tiền ra này đã được phân loại. Nếu phân loại sai, hãy dùng nút Đính chính.');
      const d = decide(db, fund, event, input.kind, input.proposalId, userId, now);
      if (input.kind !== 'proposal') log(db, fund.id, null, userId, input.kind === 'unexplained' ? 'outflow_unexplained' : 'outflow_not_fund', null, now);
      db.prepare('INSERT INTO disb_outflows VALUES (?,?,?,?,?,?,?,?,?,?,?)')
        .run(event.key, fund.id, event.amountVnd, event.atMs, String(input.kind), d.proposalId, d.status, d.reason, note, userId, now);
      return { ok: true, status: d.status, statusText: STATUS_TEXT[d.status] ?? 'Không thuộc quỹ', reason: d.reason };
    });
  } finally { db.close(); }
}
export const MAX_CORRECTIONS = 3;
// Correcting a wrong classification never erases it: the old values go into an append-only
// correction record with a public reason, then the classification is replaced. A proposal that
// loses its outflow goes back to "reported" (waiting for the bank match).
export function correctOutflow(userId: string, input: Record<string, unknown>, now = Date.now()) {
  const fund = ownFund(userId, input.fundId);
  if (!OUTFLOW_KINDS.includes(String(input.kind))) throw new FiatError(400, 'Hãy chọn cách phân loại mới.');
  const reason = text(input.reason, 10, 300, 'Hãy ghi lý do đính chính, từ 10 đến 300 ký tự. Lý do này hiện công khai.');
  const db = database();
  try {
    return tx(db, () => {
      const old = db.prepare('SELECT * FROM disb_outflows WHERE event_key=? AND fund_id=?').get(String(input.key ?? ''), fund.id);
      if (!old) throw new FiatError(404, 'Khoản tiền ra này chưa được phân loại nên không cần đính chính.');
      const done = Number(db.prepare('SELECT COUNT(*) n FROM disb_outflow_corrections WHERE event_key=?').get(old.event_key)?.n);
      if (done >= MAX_CORRECTIONS) throw new FiatError(409, `Khoản này đã đính chính ${MAX_CORRECTIONS} lần, không đính chính thêm được. Hãy giải trình với nhóm duyệt.`);
      if (input.kind === old.kind && (input.kind !== 'proposal' || input.proposalId === old.proposal_id)) throw new FiatError(400, 'Phân loại mới giống phân loại hiện tại.');
      const event = outflowsOf(db, fund.id, true).find(e => e.key === old.event_key)
        ?? { key: String(old.event_key), amountVnd: old.amount == null ? null : Number(old.amount), atMs: Number(old.event_at), dateOnly: false };
      const at = Math.max(now, Number(old.classified_at) + 1);
      if (old.proposal_id != null) {
        db.prepare("UPDATE disb_proposals SET status='reported', updated_at=? WHERE id=? AND status IN ('reconciled','needs_explanation')").run(at, old.proposal_id);
        log(db, fund.id, String(old.proposal_id), userId, 'outflow_released', null, at);
      }
      const d = decide(db, fund, event, input.kind, input.proposalId, userId, at);
      db.prepare(`INSERT INTO disb_outflow_corrections(event_key,fund_id,old_kind,old_proposal_id,old_status,old_reason,old_note,old_classified_by,old_classified_at,
          new_kind,new_proposal_id,new_status,new_reason,reason,corrected_by,corrected_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(old.event_key, fund.id, old.kind, old.proposal_id, old.status, old.reason, old.note, old.classified_by, old.classified_at,
          String(input.kind), d.proposalId, d.status, d.reason, reason, userId, at);
      db.prepare('UPDATE disb_outflows SET kind=?, proposal_id=?, status=?, reason=?, note=?, classified_by=?, classified_at=? WHERE event_key=?')
        .run(String(input.kind), d.proposalId, d.status, d.reason, reason, userId, at, old.event_key);
      log(db, fund.id, null, userId, 'outflow_corrected', null, at);
      return { ok: true, status: d.status, statusText: STATUS_TEXT[d.status] ?? 'Không thuộc quỹ', reason: d.reason, correctionsLeft: MAX_CORRECTIONS - done - 1 };
    });
  } finally { db.close(); }
}
// What each correction changed, in words. Amounts are included: a correction always involves
// a classification that was, or becomes, part of the fund's spending.
const CLASS_TEXT = (status: unknown) => status === 'reconciled' ? 'Đã đối soát' : status === 'not-fund' ? 'Không thuộc quỹ' : 'Cần giải trình';
function correctionsOf(db: DatabaseSync, fundId: string) {
  const rows = db.prepare(`SELECT c.*, o.amount, o.event_at, l.has_time FROM disb_outflow_corrections c JOIN disb_outflows o ON o.event_key=c.event_key
    LEFT JOIN disb_statement_lines l ON l.event_key=c.event_key WHERE c.fund_id=? ORDER BY c.id DESC LIMIT 500`).all(fundId);
  const ids = [...new Set(rows.flatMap(r => [r.old_proposal_id, r.new_proposal_id]).filter(x => x != null).map(String))];
  const names = new Map(ids.length ? db.prepare(`SELECT p.id, v.recipient_name FROM disb_proposals p JOIN disb_versions v ON v.proposal_id=p.id AND v.version=p.version
    WHERE p.id IN (${ids.map(() => '?').join(',')})`).all(...ids).map(r => [String(r.id), String(r.recipient_name)]) : []);
  const describe = (status: unknown, proposalId: unknown) => CLASS_TEXT(status) + (proposalId != null ? ` (đề nghị chi cho ${names.get(String(proposalId)) ?? '?'})` : '');
  return rows.map(r => ({ key: String(r.event_key), at: iso(r.corrected_at), amountVnd: r.amount == null ? null : String(r.amount), eventAt: iso(r.event_at), dateOnly: r.has_time === 0,
    from: describe(r.old_status, r.old_proposal_id), to: describe(r.new_status, r.new_proposal_id), reason: String(r.reason), oldNote: String(r.old_note) }));
}
function matchesOf(db: DatabaseSync, proposalIds: string[]) {
  type Match = { amountVnd: string | null; at: string | null; dateOnly: boolean; source: 'bank' | 'statement'; reason: string | null; checkedAt: string | null; status: string };
  if (!proposalIds.length) return new Map<string, Match>();
  return new Map(db.prepare(`SELECT o.*, l.has_time FROM disb_outflows o LEFT JOIN disb_statement_lines l ON l.event_key=o.event_key
      WHERE o.proposal_id IN (${proposalIds.map(() => '?').join(',')})`).all(...proposalIds)
    .map(r => [String(r.proposal_id), { amountVnd: r.amount == null ? null : String(r.amount), at: iso(r.event_at), dateOnly: r.has_time === 0,
      source: String(r.event_key).startsWith('S:') ? 'statement' : 'bank', reason: r.reason == null ? null : String(r.reason),
      checkedAt: iso(r.classified_at), status: String(r.status) } as Match]));
}
// Outflows from both sources: bank "out" notifications (SePay) and statement lines the owner
// imported. The same transfer from both sources (same bank reference and amount) is listed once:
// the bank notification is preferred unless the statement line was already classified.
// Statement descriptions can name private payees, so only the owner sees them.
function outflowsOf(db: DatabaseSync, fundId: string, forOwner = false) {
  const classified = new Map(db.prepare('SELECT * FROM disb_outflows WHERE fund_id=?').all(fundId).map(r => [String(r.event_key), r]));
  const lines = db.prepare(`SELECT l.*, s.imported_at FROM disb_statement_lines l JOIN disb_statements s ON s.id=l.statement_id
    WHERE l.fund_id=? ORDER BY l.event_at DESC LIMIT 2000`).all(fundId);
  const bank = fundOutflows(fundId);
  const fixes = new Map<string, ReturnType<typeof correctionsOf>>();
  for (const c of correctionsOf(db, fundId)) fixes.set(c.key, [...(fixes.get(c.key) ?? []), c]);
  const pair = (refHash: unknown, amount: unknown) => `${refHash}|${amount}`;
  const lineByPair = new Map(lines.map(l => [pair(l.ref_hash, l.amount), l]));
  const bankPairs = new Set(bank.map(e => pair(e.refHash, e.amountVnd)));
  const items = [
    ...bank.filter(e => { const l = lineByPair.get(pair(e.refHash, e.amountVnd)); return !l || classified.has(e.key) || !classified.has(String(l.event_key)); })
      .map(e => ({ key: e.key, source: 'bank' as const, eventId: e.eventId as string | null, amountVnd: e.amountVnd, atMs: e.at, dateOnly: false, description: null as string | null, importedAt: null as string | null })),
    ...lines.filter(l => !bankPairs.has(pair(l.ref_hash, l.amount)) || classified.has(String(l.event_key)))
      .map(l => ({ key: String(l.event_key), source: 'statement' as const, eventId: null, amountVnd: Number(l.amount), atMs: Number(l.event_at), dateOnly: l.has_time === 0,
        description: forOwner ? String(l.description) : null, importedAt: iso(l.imported_at) })),
  ].sort((x, y) => y.atMs - x.atMs);
  return items.map(e => {
    const c = classified.get(e.key);
    return { ...e, at: iso(e.atMs), kind: c ? String(c.kind) : null, status: c ? String(c.status) : null,
      reason: c?.reason == null ? null : String(c.reason), proposalId: c?.proposal_id == null ? null : String(c.proposal_id),
      note: c ? String(c.note) : null, classifiedAt: c ? iso(c.classified_at) : null,
      corrections: (fixes.get(e.key) ?? []).map(({ at, from, to, reason, oldNote }) => ({ at, from, to, reason, oldNote })),
      correctionsLeft: c ? MAX_CORRECTIONS - (fixes.get(e.key)?.length ?? 0) : 0 };
  });
}

// ---- Bank statements uploaded by the fund owner, for accounts whose bank connection does not
// report outgoing money. The owner supplied the file, so pages say so; only outgoing lines are
// kept (date, amount, hashed reference, description for the owner), plus the file's SHA-256 so
// an approver given the original file can check it is the one imported. The file is not stored.
export function importStatement(userId: string, input: { fundId: unknown; bytes: Buffer; commit: boolean; confirmAccount?: boolean }, now = Date.now()) {
  const fund = ownFund(userId, input.fundId);
  const parsed = parseStatement(input.bytes);
  const sha256 = hash256(input.bytes), account = fundAccountNumber(fund.id);
  const accountMatch = account ? parsed.numbersBeforeHeader.some(n => n.includes(account)) : null;
  const today = vnDate(now), skipped = [...parsed.skipped];
  const lines = parsed.lines.filter(l => l.date <= today || (skipped.push({ line: l.line, reason: 'Ngày giao dịch sau hôm nay' }), false));
  if (!lines.length && !parsed.incoming) throw new FiatError(400, 'Không thấy giao dịch nào trong file. Hãy kiểm tra lại khoảng ngày khi tải sao kê.');
  const db = database();
  try {
    return tx(db, () => {
      const previous = db.prepare('SELECT imported_at FROM disb_statements WHERE fund_id=? AND sha256=?').get(fund.id, sha256);
      const bankPairs = new Set(fundOutflows(fund.id).map(e => `${e.refHash}|${e.amountVnd}`));
      const known = db.prepare('SELECT 1 FROM disb_statement_lines WHERE fund_id=? AND ref_hash=? AND amount=?');
      const rows = lines.map(l => {
        const refHash = hash(l.ref);
        const state = known.get(fund.id, refHash, l.amount) ? 'known' : bankPairs.has(`${refHash}|${l.amount}`) ? 'bank' : 'new';
        return { ...l, refHash, state, key: 'S:' + hash(`${fund.id}|${refHash}|${l.amount}`).slice(0, 32),
          at: Date.parse(`${l.date}T${l.time ?? '00:00:00'}+07:00`) };
      });
      const fresh = rows.filter(r => r.state === 'new'), sum = (x: typeof rows) => x.reduce((n, r) => n + r.amount, 0);
      const summary = { sha256, accountLastFour: account ? account.slice(-4) : null, accountMatch, periodFrom: parsed.periodFrom, periodTo: parsed.periodTo,
        incomingCount: parsed.incoming, outCount: rows.length, outTotalVnd: sum(rows), newCount: fresh.length, newTotalVnd: sum(fresh),
        knownCount: rows.filter(r => r.state === 'known').length, fromBankCount: rows.filter(r => r.state === 'bank').length,
        skippedCount: skipped.length, skipped: skipped.slice(0, 20), columns: parsed.columns, alreadyImportedAt: previous ? iso(previous.imported_at) : null,
        newLines: fresh.slice(0, 100).map(r => ({ date: r.date, time: r.time, amountVnd: r.amount, description: r.description })) };
      if (!input.commit) return { ...summary, saved: false };
      if (previous) throw new FiatError(409, `File sao kê này đã được nhập lúc ${new Date(Number(previous.imported_at)).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}.`);
      if (!fresh.length) throw new FiatError(409, 'File này không có khoản tiền ra mới: các khoản đều đã có từ lần nhập trước hoặc từ báo nợ ngân hàng.');
      if (accountMatch === false && !input.confirmAccount) throw new FiatError(409, 'Không thấy số tài khoản nhận quỹ trong file. Hãy kiểm tra lại file, hoặc xác nhận đây đúng là sao kê của tài khoản quỹ.');
      const id = 'SK' + randomBytes(8).toString('hex').toUpperCase();
      db.prepare('INSERT INTO disb_statements VALUES (?,?,?,?,?,?,?,?,?,?)').run(id, fund.id, sha256, parsed.periodFrom, parsed.periodTo, rows.length, fresh.length,
        accountMatch == null ? null : Number(accountMatch), userId, now);
      const insert = db.prepare('INSERT INTO disb_statement_lines VALUES (?,?,?,?,?,?,?,?,?)');
      for (const r of fresh) insert.run(r.key, fund.id, id, r.refHash, r.amount, r.date, r.at, r.time ? 1 : 0, r.description);
      log(db, fund.id, null, userId, 'statement_imported', null, now);
      return { ...summary, saved: true, statementId: id };
    });
  } finally { db.close(); }
}
function statementsOf(db: DatabaseSync, fundId: string) {
  return db.prepare('SELECT * FROM disb_statements WHERE fund_id=? ORDER BY imported_at DESC LIMIT 100').all(fundId).map(r => ({
    id: String(r.id), sha256: String(r.sha256), periodFrom: r.period_from == null ? null : String(r.period_from), periodTo: r.period_to == null ? null : String(r.period_to),
    newLines: Number(r.new_lines), accountMatch: r.account_match == null ? null : r.account_match === 1, importedAt: iso(r.imported_at) }));
}

// ---- Vouchers: redacted evidence of a reported transfer. Stored outside the database and the
// source tree; the SHA-256 is of the exact bytes served. A hash proves the file was not changed
// after publication, never that the document itself is genuine.
export const VOUCHERS_PER_PROPOSAL = 5;
const voucherDir = () => resolve(process.env.VOUCHER_DIR || join(dirname(resolve(process.env.DISBURSEMENT_DB_PATH!)), 'vouchers'));
const voucherPath = (id: string, type: string) => join(voucherDir(), `${id}.${VOUCHER_EXT[type as VoucherType]}`);
const voucherId = /^CT[0-9A-F]{16}$/;
export function addVoucher(userId: string, input: { proposalId: unknown; label: unknown; type: unknown; redactionConfirmed: unknown; bytes: Buffer }, now = Date.now()) {
  if (input.redactionConfirmed !== true) throw new FiatError(400, 'Hãy xác nhận bạn đã che thông tin riêng tư trước khi đăng.');
  const label = text(input.label, 3, 120, 'Tên chứng từ cần từ 3 đến 120 ký tự, ví dụ: Biên lai chuyển khoản.');
  const db = database();
  try {
    const p = proposal(db, input.proposalId);
    const fund = fundsById([String(p.fund_id)]).get(String(p.fund_id));
    if (!fund || fund.ownerId !== userId) throw new FiatError(404, 'Không tìm thấy đề nghị chi.');
    if (!SPENT.includes(String(p.status))) throw new FiatError(409, 'Chỉ đăng chứng từ sau khi đề nghị đủ 3 người duyệt và bạn đã báo đã chuyển.');
    const clean = cleanVoucher(input.bytes, input.type);
    const sha256 = hash256(clean.bytes);
    const id = 'CT' + randomBytes(8).toString('hex').toUpperCase();
    mkdirSync(voucherDir(), { recursive: true, mode: 0o750 });
    const path = voucherPath(id, clean.type), temp = path + '.part';
    tx(db, () => {
      const active = db.prepare('SELECT sha256 FROM disb_vouchers WHERE proposal_id=? AND withdrawn_at IS NULL').all(p.id).map(r => String(r.sha256));
      if (active.includes(sha256)) throw new FiatError(409, 'File này đã được đăng cho đề nghị này.');
      if (active.length >= VOUCHERS_PER_PROPOSAL) throw new FiatError(409, `Mỗi đề nghị đăng tối đa ${VOUCHERS_PER_PROPOSAL} chứng từ.`);
      writeFileSync(temp, clean.bytes, { mode: 0o640, flag: 'wx' });
      try {
        renameSync(temp, path);
        db.prepare('INSERT INTO disb_vouchers (id,proposal_id,label,type,size,sha256,uploaded_at,uploader_id) VALUES (?,?,?,?,?,?,?,?)')
          .run(id, String(p.id), label, clean.type, clean.bytes.length, sha256, now, userId);
        log(db, String(p.fund_id), String(p.id), userId, 'voucher_added', Number(p.version), now);
      } catch (error) { rmSync(temp, { force: true }); rmSync(path, { force: true }); throw error; }
    });
    return { id, sha256, size: clean.bytes.length, type: clean.type, metadataRemoved: clean.removedBytes > 0 };
  } finally { db.close(); }
}
// Taking a file down (for example personal data was missed) removes the bytes; the record,
// its hash and the time stay in the history.
export function withdrawVoucher(userId: string, input: Record<string, unknown>, now = Date.now()) {
  const reason = text(input.reason, 5, 300, 'Hãy ghi lý do gỡ, từ 5 đến 300 ký tự.');
  const db = database();
  try {
    const v = typeof input.voucherId === 'string' && voucherId.test(input.voucherId) ? db.prepare('SELECT * FROM disb_vouchers WHERE id=?').get(input.voucherId) : undefined;
    if (!v) throw new FiatError(404, 'Không tìm thấy chứng từ.');
    const p = proposal(db, v.proposal_id);
    const fund = fundsById([String(p.fund_id)]).get(String(p.fund_id));
    if (!fund || fund.ownerId !== userId) throw new FiatError(404, 'Không tìm thấy chứng từ.');
    tx(db, () => {
      const changed = db.prepare('UPDATE disb_vouchers SET withdrawn_at=?, withdraw_reason=? WHERE id=? AND withdrawn_at IS NULL').run(now, reason, v.id);
      if (Number(changed.changes) !== 1) throw new FiatError(409, 'Chứng từ này đã được gỡ.');
      log(db, String(p.fund_id), String(p.id), userId, 'voucher_withdrawn', Number(p.version), now);
    });
    rmSync(voucherPath(String(v.id), String(v.type)), { force: true });
    return { ok: true };
  } finally { db.close(); }
}
// Public file: re-hashes the bytes on every read and refuses to serve a file that changed on disk.
export function readVoucher(id: unknown) {
  if (!disbursementEnabled() || typeof id !== 'string' || !voucherId.test(id)) throw new FiatError(404, 'Không tìm thấy chứng từ.');
  const db = database();
  try {
    const v = db.prepare('SELECT id,type,sha256 FROM disb_vouchers WHERE id=? AND withdrawn_at IS NULL').get(id);
    const path = v && voucherPath(String(v.id), String(v.type));
    if (!v || !path || !existsSync(path)) throw new FiatError(404, 'Không tìm thấy chứng từ.');
    const bytes = readFileSync(path);
    if (hash256(bytes) !== v.sha256) throw new FiatError(410, 'File chứng từ không còn khớp với mã SHA-256 đã công bố.');
    return { id: String(v.id), type: String(v.type) as VoucherType, sha256: String(v.sha256), bytes };
  } finally { db.close(); }
}
function vouchersOf(db: DatabaseSync, ids: string[]) {
  if (!ids.length) return [];
  return db.prepare(`SELECT id,proposal_id,label,type,size,sha256,uploaded_at,withdrawn_at FROM disb_vouchers WHERE proposal_id IN (${ids.map(() => '?').join(',')}) ORDER BY uploaded_at`).all(...ids)
    .map(v => ({ proposalId: String(v.proposal_id), id: String(v.id), label: String(v.label), type: String(v.type), size: Number(v.size), sha256: String(v.sha256),
      uploadedAt: iso(v.uploaded_at), withdrawnAt: iso(v.withdrawn_at) }));
}

// ---- Read models.
const iso = (ms: unknown) => (ms == null ? null : new Date(Number(ms)).toISOString());
const LOG_TEXT: Record<string, string> = {
  created: 'Lập đề nghị', edited: 'Sửa nội dung (các lượt duyệt cũ không còn hiệu lực)', approved_vote: 'Duyệt', rejected_vote: 'Từ chối',
  quorum_reached: 'Đủ 3 người duyệt', rejected: 'Bị từ chối (không còn đủ người để duyệt)', cancelled: 'Hủy đề nghị', expired: 'Quá thời hạn',
  reported: 'Chủ tài khoản báo đã chuyển', outflow_matched: 'Khớp với báo nợ ngân hàng', outflow_unexplained: 'Tiền ra chưa có đề nghị chi', outflow_not_fund: 'Tiền ra không thuộc quỹ', outflow_mismatch: 'Gắn với báo nợ ngân hàng nhưng cần giải trình', voucher_added: 'Đăng chứng từ', voucher_withdrawn: 'Gỡ chứng từ khỏi trang công khai', statement_imported: 'Nhập sao kê ngân hàng', outflow_released: 'Đính chính: khoản tiền ra không còn gắn với đề nghị này', outflow_corrected: 'Đính chính phân loại tiền ra',
};
export function disbursementOverview(userId: string, now = Date.now()) {
  if (!disbursementEnabled()) return { enabled: false as const };
  const db = database();
  try {
    tx(db, () => expire(db, now));
    const mine = ownedFunds(userId);
    const memberships = db.prepare('SELECT fund_id, status FROM disb_members WHERE user_id=?').all(userId);
    const fundIds = [...new Set([...mine.map(f => f.id), ...memberships.map(m => String(m.fund_id))])];
    const funds = fundsById(fundIds);
    const members = fundIds.length ? db.prepare(`SELECT * FROM disb_members WHERE fund_id IN (${fundIds.map(() => '?').join(',')}) AND status<>'declined' ORDER BY invited_at`).all(...fundIds) : [];
    const activeIn = new Set(memberships.filter(m => m.status === 'active').map(m => String(m.fund_id)));
    const visible = [...new Set([...mine.map(f => f.id), ...activeIn])];
    const rows = visible.length ? db.prepare(`SELECT p.*, v.recipient_name, v.recipient_bank, v.recipient_account, v.purpose, v.amount, v.deadline, v.content_hash
        FROM disb_proposals p JOIN disb_versions v ON v.proposal_id=p.id AND v.version=p.version
        WHERE p.fund_id IN (${visible.map(() => '?').join(',')}) ORDER BY p.created_at DESC LIMIT 200`).all(...visible) : [];
    const votes = rows.length ? db.prepare(`SELECT * FROM disb_votes WHERE proposal_id IN (${rows.map(() => '?').join(',')}) ORDER BY created_at`).all(...rows.map(r => r.id)) : [];
    const history = rows.length ? db.prepare(`SELECT * FROM disb_log WHERE proposal_id IN (${rows.map(() => '?').join(',')}) ORDER BY id`).all(...rows.map(r => r.id)) : [];
    const vouchers = vouchersOf(db, rows.map(r => String(r.id)));
    const matched = matchesOf(db, rows.map(r => String(r.id)));
    const people = users([...new Set([...members.map(m => String(m.user_id)), ...votes.map(v => String(v.voter_id)), ...history.map(h => String(h.actor_id)),
      ...[...funds.values()].map(f => f.ownerId)])]);
    const person = (id: string) => id === 'system' ? 'Hệ thống' : people.get(id)?.name ?? 'Tài khoản không còn';
    return {
      enabled: true as const, simulation: true as const, groupSize: GROUP_SIZE, quorum: QUORUM,
      myFunds: mine.map(f => {
        const list = members.filter(m => m.fund_id === f.id);
        return { fundId: f.id, name: f.name, ...money(db, f.id), incomeKnown: fundIncomeVnd(f.id) !== null, outflows: outflowsOf(db, f.id, true), statements: statementsOf(db, f.id),
          accountLastFour: fundAccountNumber(f.id)?.slice(-4) ?? null,
          ready: list.filter(m => m.status === 'active').length >= GROUP_SIZE,
          members: list.map(m => ({ userId: String(m.user_id), username: people.get(String(m.user_id))?.username ?? '?', name: person(String(m.user_id)), status: String(m.status) })) };
      }),
      invitations: memberships.filter(m => m.status === 'invited').map(m => {
        const f = funds.get(String(m.fund_id));
        return { fundId: String(m.fund_id), fundName: f?.name ?? 'Quỹ', ownerName: f ? person(f.ownerId) : '' };
      }),
      // Approvers oversee the fund: they see its figures and every outflow, including "không thuộc quỹ".
      approverOf: [...activeIn].map(id => ({ fundId: id, fundName: funds.get(id)?.name ?? 'Quỹ', ownerName: person(funds.get(id)?.ownerId ?? ''), ...money(db, id), outflows: outflowsOf(db, id), statements: statementsOf(db, id) })),
      proposals: rows.map(r => {
        const own = r.proposer_id === userId, isOwner = funds.get(String(r.fund_id))?.ownerId === userId;
        const current = votes.filter(v => v.proposal_id === r.id && v.version === r.version);
        const myVote = current.find(v => v.voter_id === userId);
        const approver = activeIn.has(String(r.fund_id));
        return {
          id: String(r.id), fundId: String(r.fund_id), fundName: funds.get(String(r.fund_id))?.name ?? 'Quỹ', role: isOwner ? 'owner' : 'approver',
          proposer: person(String(r.proposer_id)), status: String(r.status), statusText: STATUS_TEXT[String(r.status)], version: Number(r.version), contentHash: String(r.content_hash),
          recipientName: String(r.recipient_name), recipientBank: String(r.recipient_bank), recipientAccount: String(r.recipient_account),
          purpose: String(r.purpose), amountVnd: String(r.amount), deadline: String(r.deadline),
          approvals: current.filter(v => v.decision === 'approve').length, rejections: current.filter(v => v.decision === 'reject').length,
          votes: current.map(v => ({ name: person(String(v.voter_id)), decision: String(v.decision), note: v.note == null ? null : String(v.note), at: iso(v.created_at) })),
          myVote: myVote ? String(myVote.decision) : null,
          canVote: approver && !own && r.status === 'pending' && !myVote,
          canEdit: own && r.status === 'pending', canCancel: own && (r.status === 'pending' || r.status === 'approved'),
          canReport: isOwner && r.status === 'approved', outflow: matched.get(String(r.id)) ?? null, canAddVoucher: isOwner && SPENT.includes(String(r.status)),
          vouchers: vouchers.filter(v => v.proposalId === r.id).map(v => ({ id: v.id, label: v.label, type: v.type, size: v.size, sha256: v.sha256, uploadedAt: v.uploadedAt, withdrawnAt: v.withdrawnAt })),
          createdAt: iso(r.created_at), approvedAt: iso(r.approved_at), reportedAt: iso(r.reported_at), transferDate: r.transfer_date == null ? null : String(r.transfer_date),
          reportNote: r.report_note == null ? null : String(r.report_note),
          history: history.filter(h => h.proposal_id === r.id).map(h => ({ at: iso(h.at), who: person(String(h.actor_id)), what: LOG_TEXT[String(h.kind)] ?? String(h.kind), version: h.version == null ? null : Number(h.version) })),
        };
      }),
    };
  } finally { db.close(); }
}
// Public: no account number (last 4 only), no voter identities or notes, no content hash, no transfer reference.
export function publicDisbursements(now = Date.now()) {
  if (!disbursementEnabled()) return { enabled: false as const };
  const db = database();
  try {
    tx(db, () => expire(db, now));
    const rows = db.prepare(`SELECT p.id, p.fund_id, p.version, p.status, p.created_at, p.approved_at, p.transfer_date, v.recipient_name, v.recipient_account, v.purpose, v.amount, v.deadline,
        (SELECT COUNT(*) FROM disb_votes x WHERE x.proposal_id=p.id AND x.version=p.version AND x.decision='approve') approvals
      FROM disb_proposals p JOIN disb_versions v ON v.proposal_id=p.id AND v.version=p.version ORDER BY p.created_at DESC LIMIT 200`).all();
    const funds = fundsById([...new Set(rows.map(r => String(r.fund_id)))]);
    const vouchers = vouchersOf(db, rows.map(r => String(r.id)));
    const matched = matchesOf(db, rows.map(r => String(r.id)));
    const fundIds = [...new Set([...rows.map(r => String(r.fund_id)), ...db.prepare('SELECT DISTINCT fund_id FROM disb_members').all().map(r => String(r.fund_id))])];
    const names = fundsById(fundIds);
    return {
      enabled: true as const, simulation: true as const, quorum: QUORUM, groupSize: GROUP_SIZE,
      // Spending per fund as far as bank "out" notifications show it. No balance is published:
      // opening balance and full coverage of outflows are not known.
      funds: fundIds.map(id => {
        const m = money(db, id), o = outflowsOf(db, id);
        return { fundName: names.get(id)?.name ?? 'Quỹ', spentVnd: String(m.spentVnd), unexplainedVnd: String(m.unexplainedVnd), committedVnd: String(m.committedVnd + m.reportedVnd),
          unexplained: o.filter(x => x.status === 'needs_explanation' && !x.proposalId).map(x => ({ amountVnd: String(x.amountVnd), at: x.at, dateOnly: x.dateOnly, source: x.source, reason: x.reason })),
          notFundCount: o.filter(x => x.status === 'not-fund').length, unclassifiedCount: o.filter(x => !x.status).length,
          corrections: correctionsOf(db, id).map(({ at, amountVnd, eventAt, dateOnly, from, to, reason }) => ({ at, amountVnd, eventAt, dateOnly, from, to, reason })),
          statements: statementsOf(db, id).map(({ periodFrom, periodTo, importedAt, accountMatch, newLines }) => ({ periodFrom, periodTo, importedAt, accountMatch, newLines })) };
      }),
      proposals: rows.map(r => ({ id: String(r.id).slice(0, 8), fundName: funds.get(String(r.fund_id))?.name ?? 'Quỹ', status: String(r.status), statusText: STATUS_TEXT[String(r.status)],
        version: Number(r.version), recipientName: String(r.recipient_name), accountLastFour: String(r.recipient_account).slice(-4), purpose: String(r.purpose),
        amountVnd: String(r.amount), deadline: String(r.deadline), approvals: Number(r.approvals), createdAt: iso(r.created_at), approvedAt: iso(r.approved_at),
        transferDate: r.transfer_date == null ? null : String(r.transfer_date),
        outflow: (({ amountVnd, at, dateOnly, source, reason, checkedAt }) => ({ amountVnd, at, dateOnly, source, reason, checkedAt }))(matched.get(String(r.id)) ?? { amountVnd: null, at: null, dateOnly: false, source: null, reason: null, checkedAt: null }),
        vouchers: vouchers.filter(v => v.proposalId === r.id).map(v => ({ id: v.id, label: v.label, type: v.type, size: v.size, sha256: v.sha256, uploadedAt: v.uploadedAt, withdrawnAt: v.withdrawnAt })) })),
    };
  } finally { db.close(); }
}
