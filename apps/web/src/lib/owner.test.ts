import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createOwnerFund, loginOwner, logoutOwner, ownerOverview, registerOwner } from './owner-store';
import { ownerApi } from './owner-api';

test('public draft portal requires exact HTTPS origin and issues secure revocable sessions', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'relief-owner-public-'));
  const prior = { mode: process.env.OWNER_PORTAL_MODE, path: process.env.OWNER_DB_PATH, origin: process.env.OWNER_PUBLIC_ORIGIN };
  const origin = 'https://owners.example.org';
  process.env.OWNER_PORTAL_MODE = 'public-draft';
  process.env.OWNER_PUBLIC_ORIGIN = origin;
  process.env.OWNER_DB_PATH = join(folder, 'owners.sqlite');
  const body = { username: 'public-tester', name: 'Synthetic Owner', password: 'synthetic-test-pass' };
  function req(action: string, headers = {}, payload: unknown = body) {
    return new Request(`http://localhost:3100/api/owners/${action}`, { method: 'POST', headers: { host: 'owners.example.org', origin, 'content-type': 'application/json', ...headers }, body: JSON.stringify(payload) });
  }
  try {
    assert.equal((await ownerApi(req('register', { host: 'evil.example' }), 'register')).status, 403);
    assert.equal((await ownerApi(req('register', { origin: 'https://evil.example' }), 'register')).status, 403);
    assert.equal((await ownerApi(req('register', { origin: '' }), 'register')).status, 403);
    assert.equal((await ownerApi(req('register', { 'sec-fetch-site': 'cross-site' }), 'register')).status, 403);
    assert.equal((await ownerApi(req('register'), 'register')).status, 200);
    const login = await ownerApi(req('login'), 'login');
    assert.equal(login.status, 200);
    assert.match(login.headers.get('set-cookie')!, /^__Secure-relief_owner=.*; Secure$/);
    const cookie = login.headers.get('set-cookie')!.split(';')[0];
    const fund = await ownerApi(req('funds', { cookie }, { name: 'Public draft', purpose: 'Synthetic draft for deployment tests', status: 'active' }), 'funds');
    assert.equal((await fund.json()).canReceive, false);
    const logout = await ownerApi(req('logout', { cookie }), 'logout');
    assert.match(logout.headers.get('set-cookie')!, /Max-Age=0; Secure/);
    assert.equal((await ownerApi(req('funds', { cookie }, { name: 'Public draft', purpose: 'Synthetic draft for deployment tests' }), 'funds')).status, 401);
    process.env.OWNER_PUBLIC_ORIGIN = 'http://owners.example.org';
    assert.equal((await ownerApi(req('login'), 'login')).status, 503);
  } finally {
    for (const [key, value] of Object.entries({ OWNER_PORTAL_MODE: prior.mode, OWNER_DB_PATH: prior.path, OWNER_PUBLIC_ORIGIN: prior.origin })) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    rmSync(folder, { recursive: true, force: true });
  }
});

test('owner sessions isolate funds, cannot activate money collection, expire and revoke', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'relief-owner-'));
  const prior = { mode: process.env.OWNER_PORTAL_MODE, path: process.env.OWNER_DB_PATH };
  process.env.OWNER_PORTAL_MODE = 'local-preview';
  process.env.OWNER_DB_PATH = join(folder, 'owners.sqlite');
  try {
    const a = await registerOwner({ username: 'alice', name: 'Alice Test', password: 'synthetic-password-A' });
    const b = await registerOwner({ username: 'bob', name: 'Bob Test', password: 'synthetic-password-B' });
    await assert.rejects(registerOwner({ username: 'ALICE', name: 'Other', password: 'synthetic-password-C' }), /không khả dụng/);
    await assert.rejects(loginOwner({ username: 'alice', password: 'incorrect-password' }), /không đúng/);
    const tokenA = await loginOwner({ username: 'alice', password: 'synthetic-password-A' });
    const tokenB = await loginOwner({ username: 'bob', password: 'synthetic-password-B' });
    const forged = { name: 'Same fund name', purpose: 'Synthetic purpose for isolation test', ownerId: b.id, status: 'active', bankVerified: true };
    const fund = createOwnerFund(tokenA, forged);
    assert.equal(fund.canReceive, false);
    assert.equal(fund.bankVerified, false);
    assert.equal(fund.status, 'draft');
    assert.equal(ownerOverview(tokenA).user?.id, a.id);
    assert.equal(ownerOverview(tokenA).funds.length, 1);
    assert.equal(ownerOverview(tokenB).funds.length, 0);
    const other = createOwnerFund(tokenB, forged);
    assert.notEqual(fund.id, other.id);
    assert.ok(!JSON.stringify(ownerOverview(tokenA)).includes(other.id));
    assert.throws(() => createOwnerFund('invalid', forged), /đăng nhập/);
    const db = new DatabaseSync(process.env.OWNER_DB_PATH);
    try {
      assert.ok(!JSON.stringify(db.prepare('SELECT * FROM owner_users').all()).includes('synthetic-password'));
      assert.ok(!JSON.stringify(db.prepare('SELECT * FROM owner_sessions').all()).includes(tokenA));
      db.prepare('UPDATE owner_sessions SET expires=0 WHERE owner_id=?').run(b.id);
    } finally { db.close(); }
    assert.throws(() => ownerOverview(tokenB), /hết hạn/);
    logoutOwner(tokenA);
    assert.throws(() => ownerOverview(tokenA), /hết hạn/);
  } finally {
    if (prior.mode === undefined) delete process.env.OWNER_PORTAL_MODE; else process.env.OWNER_PORTAL_MODE = prior.mode;
    if (prior.path === undefined) delete process.env.OWNER_DB_PATH; else process.env.OWNER_DB_PATH = prior.path;
    rmSync(folder, { recursive: true, force: true });
  }
});

test('owner API fails closed, rejects CSRF/public hosts, uses HttpOnly cookies and limits attempts', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'relief-owner-api-'));
  const prior = { mode: process.env.OWNER_PORTAL_MODE, path: process.env.OWNER_DB_PATH };
  process.env.OWNER_DB_PATH = join(folder, 'owners.sqlite');
  function request(action: string, body = {}, extra: Record<string, string> = {}) {
    return new Request(`http://localhost:3000/api/owners/${action}`, { method: 'POST', headers: { origin: 'http://localhost:3000', 'content-type': 'application/json', ...extra }, body: JSON.stringify(body) });
  }
  try {
    delete process.env.OWNER_PORTAL_MODE;
    assert.equal((await ownerApi(request('register'), 'register')).status, 503);
    process.env.OWNER_PORTAL_MODE = 'local-preview';
    assert.equal((await ownerApi(request('register', {}, { origin: 'https://evil.example' }), 'register')).status, 403);
    assert.equal((await ownerApi(request('register', {}, { origin: '' }), 'register')).status, 403);
    assert.equal((await ownerApi(request('register', {}, { host: 'public.example' }), 'register')).status, 403);
    const body = { username: 'tester', name: 'Synthetic User', password: 'test-only-password' };
    assert.equal((await ownerApi(request('register', body), 'register')).status, 200);
    const login = await ownerApi(request('login', body), 'login');
    assert.equal(login.status, 200);
    assert.match(login.headers.get('set-cookie')!, /HttpOnly; SameSite=Strict/);
    const cookie = login.headers.get('set-cookie')!.split(';')[0];
    assert.deepEqual(await login.json(), { ok: true });
    const session = () => ownerApi(new Request('http://localhost:3000/api/owners/session', { headers: { cookie } }), 'session');
    assert.equal((await session()).status, 200);
    assert.equal((await ownerApi(request('logout', {}, { cookie }), 'logout')).status, 200);
    assert.equal((await session()).status, 401);
    for (let i = 0; i < 20; i++) await ownerApi(request('login', {}), 'login');
    assert.equal((await ownerApi(request('login', body), 'login')).status, 429);
    process.env.OWNER_DB_PATH = join(folder, 'existing.sqlite');
    const db = new DatabaseSync(process.env.OWNER_DB_PATH);
    db.exec('CREATE TABLE bidv_live_pilot(id INTEGER PRIMARY KEY)'); db.close();
    assert.throws(() => ownerOverview('a'.repeat(64)), /database riêng/);
  } finally {
    if (prior.mode === undefined) delete process.env.OWNER_PORTAL_MODE; else process.env.OWNER_PORTAL_MODE = prior.mode;
    if (prior.path === undefined) delete process.env.OWNER_DB_PATH; else process.env.OWNER_DB_PATH = prior.path;
    rmSync(folder, { recursive: true, force: true });
  }
});
