import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { testDatabasePath, testAdminKey } from './fiat-config';
import { createDonation, lookupDonation, fiatSummary } from './fiat-store';
import { sepayConfig } from './sepay';
import { testPayment } from './fiat-payment';
import { testVietQrUrl } from './vietqr';
import { POST as create } from '../app/api/fiat/donations/route';
import { POST as webhook } from '../app/api/webhooks/sepay/route';
import { GET as config } from '../app/api/fiat/config/route';

test('Test/Live isolation fails closed, preserves legacy test data, and labels storage', async () => {
  const saved = { ...process.env };
  const directory = mkdtempSync(join(tmpdir(), 'fiat-env-'));
  const testPath = join(directory, 'test.sqlite');
  const livePath = join(directory, 'live.sqlite');
  for (const name of Object.keys(process.env)) if (/^(FIAT_|SEPAY_)/.test(name)) delete process.env[name];
  Object.assign(process.env, { FIAT_MODE: 'test', FIAT_TEST_DB_PATH: testPath, FIAT_LIVE_DB_PATH: livePath, FIAT_TEST_ADMIN_KEY: 'test-key-'.repeat(8) });
  try {
    assert.equal(testDatabasePath(), testPath);
    process.env.FIAT_DB_PATH = testPath;
    assert.equal(testDatabasePath(), testPath);
    process.env.FIAT_DB_PATH = livePath;
    assert.throws(testDatabasePath, /không nhất quán/);
    delete process.env.FIAT_DB_PATH;
    process.env.FIAT_LIVE_DB_PATH = testPath;
    assert.throws(testDatabasePath, /tách biệt/);
    process.env.FIAT_LIVE_DB_PATH = livePath;
    process.env.FIAT_LIVE_ADMIN_KEY = process.env.FIAT_TEST_ADMIN_KEY;
    assert.throws(testAdminKey, /chung khóa/);
    delete process.env.FIAT_LIVE_ADMIN_KEY;
    process.env.FIAT_ADMIN_KEY = 'different-key';
    assert.throws(testAdminKey, /không nhất quán/);
    delete process.env.FIAT_ADMIN_KEY;
    const record = createDonation({ campaignId: 'relief-demo', amountVnd: '1000' }).donation;
    const db = new DatabaseSync(testPath);
    assert.equal(db.prepare('SELECT mode FROM fiat_environment').get()?.mode, 'test');
    db.close();
    for (const mode of ['live', 'production', 'typo']) {
      process.env.FIAT_MODE = mode;
      assert.throws(fiatSummary, /chưa được mở/);
      assert.equal((await create(new Request('http://localhost:3000/api/fiat/donations', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ campaignId: 'relief-demo', amountVnd: '1000' }) }))).status, 503);
      assert.equal((await webhook(new Request('http://localhost:3000/api/webhooks/sepay', { method: 'POST', body: '{}' }))).status, 503);
      assert.equal((await config(new Request('http://localhost:3000/api/fiat/config'))).status, 503);
    }
    assert.equal(existsSync(livePath), false);
    process.env.FIAT_MODE = 'test';
    assert.equal(lookupDonation(record.lookupToken).donation.status, 'pending');
    const sealed = new DatabaseSync(livePath);
    sealed.exec("CREATE TABLE fiat_environment (id INTEGER PRIMARY KEY, mode TEXT); INSERT INTO fiat_environment VALUES (1, 'live');");
    sealed.close();
    // Even pointing at a differently named Live-marked database cannot adopt it.
    process.env.FIAT_TEST_DB_PATH = livePath;
    process.env.FIAT_LIVE_DB_PATH = join(directory, 'another.sqlite');
    assert.throws(fiatSummary, /không thuộc Test/);
    const unchanged = new DatabaseSync(livePath);
    assert.equal(unchanged.prepare("SELECT name FROM sqlite_master WHERE name='fiat_donations'").get(), undefined);
    unchanged.close();
  } finally { process.env = saved; rmSync(directory, { recursive: true, force: true }); }
});

test('VietQR URL only uses synthetic BIDV VA, exact amount and reference; never lookup token', () => {
  const code = 'DEMO-' + 'A1'.repeat(12);
  const url = new URL(testVietQrUrl('SBSEPAYTEST123', '1000', code));
  assert.equal(url.origin, 'https://vietqr.app');
  assert.equal(url.pathname, '/img');
  assert.deepEqual(Object.fromEntries(url.searchParams), { acc: 'SBSEPAYTEST123', bank: 'BIDV', amount: '1000', des: code, template: 'compact' });
  for (const va of ['', '96247REAL123', '0000000001', 'SBSEPAYX&bank=Other', 'sbsepaytest']) assert.throws(() => testVietQrUrl(va, '1000', code));
  for (const amount of ['999', '499000001', '01', '1e3', '1000.0', '-1000']) assert.throws(() => testVietQrUrl('SBSEPAYTEST123', amount, code));
  for (const ref of ['LIVE-' + 'A'.repeat(24), code + '&acc=x', 'x'.repeat(64)]) assert.throws(() => testVietQrUrl('SBSEPAYTEST123', '1000', ref));
});

test('VietQR opt-in never falls back to Live config; invalid QR creates no donation', async () => {
  const saved = { ...process.env };
  const directory = mkdtempSync(join(tmpdir(), 'fiat-qr-'));
  for (const name of Object.keys(process.env)) if (/^(FIAT_|SEPAY_)/.test(name)) delete process.env[name];
  Object.assign(process.env, { FIAT_MODE: 'test', FIAT_TEST_DB_PATH: join(directory, 'test.sqlite'), FIAT_TEST_QR: 'vietqr', SEPAY_MODE: 'local-test', SEPAY_TEST_VA: 'SBSEPAYTEST123', SEPAY_TEST_ACCOUNT_NUMBER: 'TEST', SEPAY_TEST_WEBHOOK_SECRET: 's'.repeat(64) });
  try {
    const record = createDonation({ campaignId: 'relief-demo', amountVnd: '1000' });
    assert.equal(record.payment.mode, 'vietqr-test');
    assert.deepEqual(lookupDonation(record.donation.lookupToken).payment, record.payment);
    const response = await config(new Request('http://localhost:3000/api/fiat/config'));
    assert.deepEqual(await response.json(), { mode: 'test', liveEnabled: false, qrMode: 'vietqr-test', minimumVnd: 1000, maximumVnd: 499000000 });
    assert.throws(() => createDonation({ campaignId: 'relief-demo', amountVnd: '1' }));
    assert.equal(fiatSummary().pendingCount, 1);
    process.env.SEPAY_LIVE_WEBHOOK_SECRET = process.env.SEPAY_TEST_WEBHOOK_SECRET;
    assert.throws(sepayConfig, /chung cấu hình/);
    delete process.env.SEPAY_LIVE_WEBHOOK_SECRET;
    process.env.SEPAY_LIVE_VA = process.env.SEPAY_TEST_VA;
    assert.throws(() => testPayment(record.donation.transferContent, '1000'), /VA Live/);
    delete process.env.SEPAY_TEST_VA;
    assert.throws(() => testPayment(record.donation.transferContent, '1000'));
    process.env.FIAT_TEST_QR = 'typo';
    assert.throws(() => testPayment(record.donation.transferContent, '1000'));
    assert.equal(lookupDonation(record.donation.lookupToken).payment.mode, 'unavailable');
  } finally { process.env = saved; rmSync(directory, { recursive: true, force: true }); }
});
