import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { POST as create } from '../app/api/fiat/donations/route';
import { GET as lookup } from '../app/api/fiat/donations/[token]/route';
import { GET as list } from '../app/api/fiat/admin/donations/route';
import { POST as reconcile } from '../app/api/fiat/admin/donations/[id]/reconcile/route';
import { GET as summary } from '../app/api/fiat/summary/route';

function request(path: string, body?: unknown, admin = false, origin = 'http://localhost:3000') {
  return new Request(`http://localhost:3000/api/fiat/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { host: 'localhost:3000', origin, 'content-type': 'application/json',
      ...(admin ? { authorization: `Bearer ${process.env.FIAT_ADMIN_KEY}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

test('API lifecycle enforces auth, origin, reference deduplication and public privacy', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'relief-fiat-routes-'));
  const previousPath = process.env.FIAT_DB_PATH;
  const previousKey = process.env.FIAT_ADMIN_KEY;
  process.env.FIAT_DB_PATH = join(directory, 'routes.sqlite');
  try {
    delete process.env.FIAT_ADMIN_KEY;
    assert.equal((await list(request('admin/donations'))).status, 503);
    process.env.FIAT_ADMIN_KEY = 'routes-test-key-'.repeat(3);
    assert.equal((await list(request('admin/donations'))).status, 401);
    const wrong = request('admin/donations');
    wrong.headers.set('authorization', 'Bearer wrong');
    assert.equal((await list(wrong)).status, 401);
    const body = { campaignId: 'relief-demo', amountVnd: '123456' };
    assert.equal((await create(request('donations', body, false, 'https://other.test'))).status, 403);
    const created = await create(request('donations', body));
    assert.equal(created.status, 200);
    assert.equal(created.headers.get('cache-control'), 'no-store');
    const { donation } = await created.json();
    const second = (await (await create(request('donations', body))).json()).donation;
    const context = { params: Promise.resolve({ token: donation.lookupToken }) };
    assert.equal((await lookup(request(`donations/${donation.lookupToken}`), context)).status, 200);
    const listing = await list(request('admin/donations', undefined, true));
    assert.equal(listing.status, 200);
    assert.equal((await listing.json()).donations.length, 2);
    const reconcileBody = { decision: 'confirmed', bankReference: 'DEMO-API-REF', note: 'private note' };
    const reconcileContext = { params: Promise.resolve({ id: donation.id }) };
    const path = `admin/donations/${donation.id}/reconcile`;
    assert.equal((await reconcile(request(path, reconcileBody), reconcileContext)).status, 401);
    assert.equal((await reconcile(request(path, reconcileBody, true, 'https://other.test'), reconcileContext)).status, 403);
    const result = await reconcile(request(path, reconcileBody, true), reconcileContext);
    assert.equal(result.status, 200);
    const resultBody = await result.json();
    assert.deepEqual(await (await reconcile(request(path, reconcileBody, true), reconcileContext)).json(), resultBody);
    assert.equal((await reconcile(request(`admin/donations/${second.id}/reconcile`, reconcileBody, true), { params: Promise.resolve({ id: second.id }) })).status, 409);
    assert.equal((await reconcile(request(path, { decision: 'rejected' }, true), reconcileContext)).status, 409);
    const publicBody = await (await lookup(request(`donations/${donation.lookupToken}`), context)).json();
    assert.equal(publicBody.donation.status, 'confirmed');
    assert.equal(publicBody.donation.confirmationSource, 'manual');
    assert.ok(!('bankReference' in publicBody.donation));
    assert.ok(!('note' in publicBody.donation));
    assert.deepEqual(await (await summary(request('summary'))).json(), {
      mode: 'mock', campaignId: 'relief-demo', confirmedAmountVnd: '123456', confirmedCount: 1, pendingCount: 1,
    });
    assert.equal((await create(request('donations', { ...body, amountVnd: '0' }))).status, 400);
    assert.equal((await create(request('donations', { ...body, extra: 'x'.repeat(8192) }))).status, 413);
  } finally {
    if (previousPath === undefined) delete process.env.FIAT_DB_PATH; else process.env.FIAT_DB_PATH = previousPath;
    if (previousKey === undefined) delete process.env.FIAT_ADMIN_KEY; else process.env.FIAT_ADMIN_KEY = previousKey;
    rmSync(directory, { recursive: true, force: true });
  }
});
