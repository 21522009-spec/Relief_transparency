import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { POST as createCampaign } from '../app/api/fiat/admin/campaigns/route';
import { POST as simulate } from '../app/api/fiat/admin/campaign-transfers/route';
import { GET as catalog } from '../app/api/fiat/campaigns/route';
import { GET as summary } from '../app/api/fiat/summary/route';
import { POST as requestDonation } from '../app/api/fiat/donations/route';
import { GET as lookup } from '../app/api/fiat/donations/[token]/route';
import { processSepayEvent, listSepayEvents } from './fiat-store';

test('campaign selection and simulation bind to exact account, code and amount; no live QR or public admin', async () => {
  const saved = { ...process.env };
  const dir = mkdtempSync(join(tmpdir(), 'relief-campaigns-'));
  for (const key of Object.keys(process.env)) if (/^(FIAT_|SEPAY_)/.test(key)) delete process.env[key];
  const localhost = 'http://localhost:3100';
  const internet = 'https://relief.example.test';
  const adminKey = 'campaigns-test-key-'.repeat(3);
  Object.assign(process.env, { FIAT_TEST_DB_PATH: join(dir, 'fiat.sqlite'), FIAT_TEST_ADMIN_KEY: adminKey, FIAT_MODE: 'test' });
  const req = (path: string, body?: unknown, options: { key?: boolean; origin?: string | null } = {}) =>
    new Request(localhost + '/api/fiat/' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', ...(options.origin !== null ? { origin: options.origin ?? localhost } : {}),
        ...(options.key ? { authorization: 'Bearer ' + adminKey } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const input = { name: 'Cứu trợ miền Trung', bank: 'BIDV', holder: 'Chủ tài khoản mẫu', testAccount: 'TEST-11003456' };
  try {
    assert.equal((await createCampaign(req('admin/campaigns', input))).status, 401);
    assert.equal((await createCampaign(req('admin/campaigns', input, { key: true, origin: null }))).status, 403);
    assert.equal((await createCampaign(req('admin/campaigns', input, { key: true, origin: internet }))).status, 403);
    assert.equal((await createCampaign(req('admin/campaigns', { ...input, testAccount: '11003456' }, { key: true }))).status, 400);
    const first = await (await createCampaign(req('admin/campaigns', input, { key: true }))).json();
    assert.equal((await createCampaign(req('admin/campaigns', input, { key: true }))).status, 409);
    const second = await (await createCampaign(req('admin/campaigns', { ...input, testAccount: 'TEST-22003456' }, { key: true }))).json();
    assert.equal(first.campaign.lastFour, second.campaign.lastFour);
    assert.notEqual(first.campaign.id, second.campaign.id);
    const publicCatalog = await (await catalog(req('campaigns'))).json();
    assert.equal(publicCatalog.campaigns.length, 3);
    assert.ok(!JSON.stringify(publicCatalog).includes('11003456'));
    assert.equal((await requestDonation(req('donations', { campaignId: 'missing', amountVnd: '10000' }))).status, 400);
    const create = async (id: string) => (await (await requestDonation(req('donations', { campaignId: id, amountVnd: '10000' }))).json());
    const original = await create('relief-demo');
    const one = await create(first.campaign.id);
    const two = await create(second.campaign.id);
    assert.equal(one.payment.mode, 'mock');
    assert.ok(!('qrUrl' in one.payment));
    assert.equal(one.payment.qrPayload, ['relief-demo',first.campaign.id,one.donation.transferContent,'10000'].join(':'));
    assert.notEqual(one.payment.qrPayload, two.payment.qrPayload);
    const find = async (token: string) => (await (await lookup(req('donations/' + token), { params: Promise.resolve({ token }) })).json());
    const report = async (id: string) => (await (await summary(req('summary?campaignId=' + id))).json());
    assert.equal((await find(one.donation.lookupToken)).campaign.id, first.campaign.id);
    assert.equal((await report(first.campaign.id)).pendingCount, 1);
    const transfer = { bank: input.bank, testAccount: input.testAccount, amountVnd: '10000', transferContent: one.donation.transferContent };
    const route = (body: unknown, key = true) => simulate(req('admin/campaign-transfers', body, { key }));
    assert.equal((await route(transfer, false)).status, 401);
    assert.equal((await route({ ...transfer, testAccount: 'TEST-22003456' })).status, 409);
    assert.equal((await route({ ...transfer, amountVnd: '9999' })).status, 409);
    assert.equal((await route({ ...transfer, transferContent: two.donation.transferContent })).status, 409);
    assert.equal((await route({ ...transfer, transferContent: original.donation.transferContent })).status, 404);
    processSepayEvent({ id: 10, gateway: 'BIDV', accountNumber: 'TEST-PROVIDER', subAccount: 'TEST-VA', code: one.donation.transferContent, transferType: 'in', transferAmount: 10000, referenceCode: 'sample-reference' }, { account: 'TEST-PROVIDER', va: 'TEST-VA' });
    assert.equal(listSepayEvents().events[0]?.reason, 'campaign_mock_only');
    assert.equal((await find(one.donation.lookupToken)).donation.status, 'pending');
    assert.equal((await route(transfer)).status, 200);
    assert.equal((await route(transfer)).status, 200);
    const readBack = await find(one.donation.lookupToken);
    assert.equal(readBack.donation.status, 'confirmed');
    assert.equal(readBack.donation.confirmationSource, 'simulator');
    assert.equal((await report(first.campaign.id)).confirmedAmountVnd, '10000');
    assert.equal((await report(first.campaign.id)).confirmedCount, 1);
    for (const id of [second.campaign.id, 'relief-demo']) {
      assert.equal((await report(id)).confirmedAmountVnd, '0');
      assert.equal((await report(id)).pendingCount, 1);
    }
    process.env.FIAT_PUBLIC_ORIGIN = internet;
    const internetCatalog = new Request(internet + '/api/fiat/campaigns', { headers: { host: 'relief.example.test' } });
    assert.equal((await catalog(internetCatalog)).status, 200);
    const publicAdmin = new Request(internet + '/api/fiat/admin/campaigns', { method: 'POST', headers: { authorization: 'Bearer ' + adminKey, origin: internet } });
    assert.equal((await createCampaign(publicAdmin)).status, 403);
    process.env.FIAT_MODE = 'live';
    assert.equal((await catalog(internetCatalog)).status, 503);
    assert.equal((await route(transfer)).status, 503);
  } finally { process.env = saved; rmSync(dir, { recursive: true, force: true }); }
});
