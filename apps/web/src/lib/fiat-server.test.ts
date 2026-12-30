import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createDonation, lookupDonation, listDonations, reconcileDonation, fiatSummary } from './fiat-store';
import { guardAdmin, guardLocal, readBody, fiatResponse } from './fiat-security';

test('persistent mock donations reconcile atomically, deduplicate and keep private records private', () => {
  const directory = mkdtempSync(join(tmpdir(), 'relief-fiat-'));
  const prior = process.env.FIAT_DB_PATH;
  process.env.FIAT_DB_PATH = join(directory, 'test.sqlite');
  try {
    const first = createDonation({ campaignId: 'relief-demo', amountVnd: '1000000000' });
    const second = createDonation({ campaignId: 'relief-demo', amountVnd: '1' });
    assert.equal(first.payment.mode, 'mock');
    assert.match(first.payment.qrPayload!, /^relief-demo:/);
    assert.equal(first.donation.lookupToken.length, 64);
    assert.deepEqual(lookupDonation(first.donation.lookupToken).donation, first.donation);
    assert.equal(fiatSummary().pendingCount, 2);
    const body = { decision: 'confirmed', bankReference: 'DEMO-REF1', note: 'admin private' };
    const reconciled = reconcileDonation(first.donation.id, body);
    assert.equal(reconciled.donation.status, 'confirmed');
    assert.deepEqual(reconcileDonation(first.donation.id, body), reconciled);
    assert.throws(() => reconcileDonation(second.donation.id, body), /already used/);
    assert.throws(() => reconcileDonation(first.donation.id, { decision: 'rejected' }), /cannot change/);
    assert.deepEqual(fiatSummary(), { mode: 'mock', campaignId: 'relief-demo', confirmedAmountVnd: '1000000000', confirmedCount: 1, pendingCount: 1 });
    const publicResult = JSON.stringify(lookupDonation(first.donation.lookupToken));
    assert.ok(!publicResult.includes('DEMO-REF1') && !publicResult.includes('admin private'));
    assert.ok(!JSON.stringify(listDonations()).includes(first.donation.lookupToken));
    const db = new DatabaseSync(process.env.FIAT_DB_PATH);
    try { assert.equal(db.prepare('SELECT COUNT(*) AS count FROM fiat_audit').get()?.count, 1); }
    finally { db.close(); }
    reconcileDonation(second.donation.id, { decision: 'rejected', note: 'declined' });
    assert.equal(fiatSummary().pendingCount, 0);
    for (const amountVnd of ['0', '-1', '1.1', '01', '1000000001', 1]) assert.throws(() => createDonation({ campaignId: 'relief-demo', amountVnd }));
    assert.throws(() => lookupDonation(first.donation.id), /not found/);
  } finally {
    if (prior === undefined) delete process.env.FIAT_DB_PATH; else process.env.FIAT_DB_PATH = prior;
    rmSync(directory, { recursive: true, force: true });
  }
});

test('local guards fail closed and bound JSON body including streamed bodies', async () => {
  const previous = process.env.FIAT_ADMIN_KEY;
  try {
    delete process.env.FIAT_ADMIN_KEY;
    assert.throws(() => guardAdmin(new Request('http://localhost/api')), /not configured/);
    process.env.FIAT_ADMIN_KEY = 'x'.repeat(32);
    assert.throws(() => guardAdmin(new Request('http://localhost/api')), /Unauthorized/);
    guardAdmin(new Request('http://localhost/api', { headers: { authorization: `Bearer ${process.env.FIAT_ADMIN_KEY}` } }));
    guardLocal(new Request('http://localhost:3000/api'), true);
    guardLocal(new Request('http://[::1]:3000/api'), true);
    guardLocal(new Request('http://localhost:3100/api', { headers: { host: '127.0.0.1:3100', origin: 'http://127.0.0.1:3100' } }), true);
    assert.throws(() => guardLocal(new Request('http://localhost:3100/api', { headers: { host: '127.0.0.1:3100', origin: 'http://localhost:3100' } }), true), /origin/);
    for (const host of ['evil.test:3100', 'localhost:3101', 'user@localhost:3100', 'localhost:3100/']) {
      assert.throws(() => guardLocal(new Request('http://localhost:3100/api', { headers: { host } }), true), /host/);
    }
    assert.throws(() => guardLocal(new Request('http://example.com/api')), /localhost/);
    assert.throws(() => guardLocal(new Request('http://localhost/api', { headers: { origin: 'https://evil.test' } }), true), /origin/);
    assert.throws(() => guardLocal(new Request('http://localhost/api', { headers: { host: 'evil.test' } })), /host/);
    assert.deepEqual(await readBody(new Request('http://localhost/api', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"a":1}' })), { a: 1 });
    await assert.rejects(readBody(new Request('http://localhost/api', { method: 'POST', headers: { 'content-type': 'application/json' }, body: 'x'.repeat(8193) })), /too large/);
    const response = await fiatResponse(() => { throw new Error('secret path and data'); });
    assert.equal(response.status, 500);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.ok(!(await response.text()).includes('secret'));
  } finally { if (previous === undefined) delete process.env.FIAT_ADMIN_KEY; else process.env.FIAT_ADMIN_KEY = previous; }
});
