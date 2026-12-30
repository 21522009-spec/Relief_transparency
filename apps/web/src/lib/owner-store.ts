import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { FiatError } from './fiat-error';
import { liveConnections } from './live-donations';

// Public mode permits drafts only; never authorizes collection of real funds.
export function ownerEnabled() {
  if (!['local-preview', 'public-draft'].includes(process.env.OWNER_PORTAL_MODE || '')) throw new FiatError(503, 'Khu vực chủ quỹ chưa được bật.');
}
function database() {
  ownerEnabled();
  const path = resolve(process.env.OWNER_DB_PATH || 'data/owners.sqlite');
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  const allowed = new Set(['owner_users', 'owner_sessions', 'owner_funds', 'owner_attempts']);
  if (db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().some(row => !allowed.has(String(row.name)))) {
    db.close();
    throw new FiatError(503, 'Dữ liệu chủ quỹ phải dùng database riêng.');
  }
  db.exec(`PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS owner_users (
      id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
      salt TEXT NOT NULL, password_hash TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS owner_sessions (
      token_hash TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES owner_users(id), expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS owner_funds (
      id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES owner_users(id),
      name TEXT NOT NULL, purpose TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS owner_attempts (bucket TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL);
  `);
  return db;
}
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
function text(value: unknown, min: number, max: number) {
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new FiatError(400, 'Thông tin không hợp lệ hoặc quá dài.');
  }
  return value.trim();
}
function credentials(input: Record<string, unknown>) {
  const username = text(input.username, 3, 64).toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]+$/.test(username)) throw new FiatError(400, 'Tên đăng nhập chỉ dùng chữ không dấu, số, dấu chấm, gạch ngang.');
  if (typeof input.password !== 'string' || input.password.length < 12 || input.password.length > 128) {
    throw new FiatError(400, 'Mật khẩu cần từ 12 đến 128 ký tự.');
  }
  return { username, password: input.password };
}
let activeHashes = 0;
async function derive(password: string, salt: string): Promise<Buffer> {
  if (activeHashes >= 2) throw new FiatError(429, 'Máy chủ đang bận. Vui lòng thử lại sau.');
  activeHashes++;
  try {
    return await new Promise<Buffer>((resolve, reject) => scrypt(password, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 },
      (error, value) => error ? reject(error) : resolve(value)));
  } finally { activeHashes--; }
}
export function limitOwnerAttempts(username?: unknown) {
  const db = database();
  try {
    const now = Date.now();
    db.prepare('DELETE FROM owner_attempts WHERE expires <= ?').run(now);
    const buckets: [string, number][] = [['auth', process.env.OWNER_PORTAL_MODE === 'public-draft' ? 100 : 20]];
    if (typeof username === 'string') buckets.push([hash(username.trim().toLowerCase()), 20]);
    for (const [bucket, limit] of buckets) {
      const row = db.prepare(`INSERT INTO owner_attempts VALUES (?,1,?)
        ON CONFLICT(bucket) DO UPDATE SET count=count+1 RETURNING count`).get(bucket, now + 15 * 60_000);
      if (Number(row?.count) > limit) throw new FiatError(429, 'Đã thử quá nhiều lần. Vui lòng chờ 15 phút.');
    }
  } finally { db.close(); }
}
export async function registerOwner(input: Record<string, unknown>) {
  ownerEnabled();
  const { username, password } = credentials(input);
  const name = text(input.name, 2, 80);
  const salt = randomBytes(16).toString('hex');
  const digest = await derive(password, salt);
  const db = database();
  try {
    const id = randomUUID();
    const result = db.prepare('INSERT OR IGNORE INTO owner_users SELECT ?,?,?,?,? WHERE (SELECT COUNT(*) FROM owner_users)<1000').run(id, username, name, salt, digest.toString('hex'));
    if (!result.changes) throw new FiatError(409, 'Tên đăng nhập không khả dụng.');
    return { id, username, name };
  } finally { db.close(); }
}
export async function loginOwner(input: Record<string, unknown>) {
  const { username, password } = credentials(input);
  const db = database();
  try {
    const row = db.prepare('SELECT * FROM owner_users WHERE username=?').get(username);
    const actual = await derive(password, String(row?.salt || '00000000000000000000000000000000'));
    const expected = row ? Buffer.from(String(row.password_hash), 'hex') : Buffer.alloc(64);
    if (!timingSafeEqual(actual, expected) || !row) throw new FiatError(401, 'Tên đăng nhập hoặc mật khẩu không đúng.');
    const token = randomBytes(32).toString('hex');
    db.prepare('DELETE FROM owner_sessions WHERE expires <= ?').run(Date.now());
    db.prepare('INSERT INTO owner_sessions VALUES (?,?,?)').run(hash(token), row.id, Date.now() + 8 * 60 * 60_000);
    return token;
  } finally { db.close(); }
}
function ownerId(db: DatabaseSync, token: string) {
  if (!/^[a-f0-9]{64}$/.test(token)) throw new FiatError(401, 'Vui lòng đăng nhập.');
  const session = db.prepare('SELECT owner_id FROM owner_sessions WHERE token_hash=? AND expires>?').get(hash(token), Date.now());
  if (!session) throw new FiatError(401, 'Phiên đăng nhập đã hết hạn.');
  return String(session.owner_id);
}
export function sessionOwner(token: string) {
  const db = database();
  try { return ownerId(db, token); } finally { db.close(); }
}
export function ownerOverview(token: string) {
  const db = database();
  try {
    const id = ownerId(db, token);
    const user = db.prepare('SELECT id,username,name FROM owner_users WHERE id=?').get(id);
    const funds = db.prepare('SELECT id,name,purpose,created_at FROM owner_funds WHERE owner_id=? ORDER BY created_at DESC').all(id);
    const connections = liveConnections();
    return { user, funds: funds.map(fund => {
      const c = connections.find(c => c.fundId === fund.id && c.ownerId === id);
      return { ...fund, status: c?.enabled ? 'live' : 'draft', bankVerified: !!c, canReceive: !!c?.enabled, bank: c?.bank, lastFour: c?.va.slice(-4) };
    }) };
  } finally { db.close(); }
}
export function createOwnerFund(token: string, input: Record<string, unknown>) {
  const name = text(input.name, 3, 120);
  const purpose = text(input.purpose, 10, 1000);
  const db = database();
  try {
    const owner = ownerId(db, token);
    const id = randomUUID();
    // No owner ID, bank identity or activation status supplied by a client is trusted.
    const result = db.prepare(`INSERT INTO owner_funds SELECT ?,?,?,?,?
      WHERE (SELECT COUNT(*) FROM owner_funds WHERE owner_id=?) < 20`).run(id, owner, name, purpose, new Date().toISOString(), owner);
    if (!result.changes) throw new FiatError(409, 'Bản thử nghiệm giới hạn 20 quỹ mỗi tài khoản.');
    return { id, name, purpose, status: 'draft', bankVerified: false, canReceive: false };
  } finally { db.close(); }
}
export function logoutOwner(token: string) {
  const db = database();
  try { db.prepare('DELETE FROM owner_sessions WHERE token_hash=?').run(hash(token)); }
  finally { db.close(); }
}
