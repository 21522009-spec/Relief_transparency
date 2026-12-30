import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { POST } from '../app/api/webhooks/sepay/route';
import { GET } from '../app/api/fiat/admin/webhook-events/route';
import { createDonation, fiatSummary, listSepayEvents, lookupDonation } from './fiat-store';
import { resolveSepayCode } from './sepay';

test('SePay content fallback is exact, unambiguous and does not override provider code', () => {
  const code = 'DEMO-' + 'A1'.repeat(12);
  for (const missing of [null, '']) {
    assert.equal(resolveSepayCode(missing, code), code);
    assert.equal(resolveSepayCode(missing, `Ung ho (${code}) cam on`), code);
    for (const invalid of [code.toLowerCase(), code + 'F', 'X' + code, code + '_', 'é' + code, code.slice(0, -1), `${code} ${code}`, `${code} DEMO-${'B'.repeat(24)}`, 'no code']) {
      assert.equal(resolveSepayCode(missing, invalid), null);
    }
  }
  assert.equal(resolveSepayCode('OTHER', code), 'OTHER');
  assert.equal(resolveSepayCode(' ', code), ' ');
});

test('SePay local-only authenticated atomic mock confirmation', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sepay-test-'));
  const saved = { ...process.env };
  process.env.FIAT_DB_PATH = join(dir, 'fiat.sqlite');
  process.env.SEPAY_MODE = 'local-test';
  process.env.SEPAY_TEST_WEBHOOK_SECRET = 'local-test-secret-'.repeat(3);
  process.env.SEPAY_TEST_ACCOUNT_NUMBER = 'TEST-ACCOUNT';
  process.env.SEPAY_TEST_VA = 'TEST-VA';
  process.env.FIAT_ADMIN_KEY = 'test-admin-'.repeat(4);
  const secret = process.env.SEPAY_TEST_WEBHOOK_SECRET;
  const donation = () => createDonation({ campaignId: 'relief-demo', amountVnd: '12345' }).donation;
  let serial = 0;
  const payload = (code: string) => ({ id: ++serial, gateway: 'BIDV', accountNumber: 'TEST-ACCOUNT', subAccount: 'TEST-VA', code, content: 'private description', transferType: 'in', transferAmount: 12345, referenceCode: `private-ref-${serial}` });
  const send = async (body: unknown, options: { timestamp?: string; signature?: string; raw?: string; contentType?: string; url?: string } = {}) => {
    const raw = options.raw ?? JSON.stringify(body);
    const timestamp = options.timestamp ?? String(Math.floor(Date.now() / 1000));
    const signature = options.signature ?? `sha256=${createHmac('sha256', secret).update(timestamp + '.').update(raw).digest('hex')}`;
    return POST(new Request(options.url ?? 'http://localhost:3000/api/webhooks/sepay', { method: 'POST', body: raw, headers: { 'content-type': options.contentType ?? 'application/json', 'x-sepay-timestamp': timestamp, 'x-sepay-signature': signature } }));
  };
  try {
    const first = donation();
    const event = payload(first.transferContent);
    for (const mode of ['', 'live', 'production']) {
      process.env.SEPAY_MODE = mode;
      assert.equal((await send(event)).status, 503);
    }
    process.env.SEPAY_MODE = 'local-test';
    assert.equal((await send(event, { url: 'https://example.com/api/webhooks/sepay' })).status, 403);
    assert.equal((await send(event, { signature: 'sha256=' + '0'.repeat(64) })).status, 401);
    const signedTime = String(Math.floor(Date.now() / 1000));
    const signedBody = JSON.stringify(event);
    const signedSignature = `sha256=${createHmac('sha256', secret).update(signedTime + '.').update(signedBody).digest('hex')}`;
    assert.equal((await send(event, { raw: signedBody + ' ', timestamp: signedTime, signature: signedSignature })).status, 401);
    for (const offset of [-301, 302]) assert.equal((await send(event, { timestamp: String(Math.floor(Date.now() / 1000) + offset) })).status, 401);
    assert.equal((await send(event, { timestamp: '001' })).status, 401);
    assert.equal((await send(event, { raw: '{' })).status, 400);
    assert.equal((await send(event, { raw: 'x'.repeat(16385) })).status, 413);
    assert.equal((await send(event, { contentType: 'text/plain' })).status, 415);
    assert.equal((await send({ ...event, transferAmount: 0 })).status, 400);
    const valid = await send(event);
    assert.equal(valid.status, 200);
    assert.deepEqual(await valid.json(), { success: true });
    assert.equal((await send(event)).status, 200);
    assert.equal((await send({ ...event, transferAmount: 12346 })).status, 409);
    assert.equal(fiatSummary().confirmedCount, 1);
    assert.equal((await send({ ...event, id: ++serial })).status, 200);
    assert.equal(listSepayEvents().events.length, 2);
    assert.equal((await send(payload(first.transferContent))).status, 200);
    assert.ok(listSepayEvents().events.some(item => item.reason === 'final_state'));
    for (const change of [{ transferAmount: 1 }, { transferAmount: 12346 }, { subAccount: 'OTHER-VA' }, { accountNumber: 'OTHER-ACCOUNT' }, { transferType: 'out' }, { gateway: 'OTHER' }, { code: null }]) {
      const pending = donation();
      assert.equal((await send({ ...payload(pending.transferContent), ...change })).status, 200);
    }
    assert.equal(fiatSummary().confirmedCount, 1);
    const admin = await GET(new Request('http://localhost:3000/api/fiat/admin/webhook-events', { headers: { authorization: `Bearer ${process.env.FIAT_ADMIN_KEY}` } }));
    assert.equal(admin.status, 200);
    const output = await admin.text();
    for (const privateValue of ['TEST-ACCOUNT', 'TEST-VA', 'private description', 'private-ref', 'fingerprint', 'account_key']) assert.equal(output.includes(privateValue), false);
    assert.equal((await GET(new Request('http://localhost:3000/api/fiat/admin/webhook-events'))).status, 401);
    const pending = donation();
    const rollbackEvent = payload(pending.transferContent);
    const db = new DatabaseSync(process.env.FIAT_DB_PATH!);
    db.exec("CREATE TRIGGER test_audit_failure BEFORE INSERT ON fiat_audit BEGIN SELECT RAISE(ABORT, 'test'); END;");
    assert.equal((await send(rollbackEvent)).status, 500);
    assert.equal(fiatSummary().confirmedCount, 1);
    assert.equal(db.prepare('SELECT provider_id FROM sepay_events WHERE provider_id=?').get(rollbackEvent.id), undefined);
    db.exec('DROP TRIGGER test_audit_failure');
    db.close();
    assert.equal((await send(rollbackEvent)).status, 200);
    assert.equal(fiatSummary().confirmedCount, 2);
    // Same path as SePay Test mode: signed content contains the code, code=null.
    const fallbackDonation = donation();
    const fallbackEvent = { ...payload(fallbackDonation.transferContent), code: null, content: `Ung ho ${fallbackDonation.transferContent}` };
    assert.equal((await send(fallbackEvent)).status, 200);
    assert.equal((await send(fallbackEvent)).status, 200);
    assert.equal((await send({ ...fallbackEvent, id: ++serial })).status, 200);
    assert.equal(fiatSummary().confirmedCount, 3);
    assert.equal(lookupDonation(fallbackDonation.lookupToken).donation.confirmationSource, 'sepay');
    for (const change of [{ transferAmount: 1 }, { subAccount: 'OTHER' }, { accountNumber: 'OTHER' }, { gateway: 'OTHER' }, { transferType: 'out' }, { code: 'OTHER' }]) {
      const target = donation();
      assert.equal((await send({ ...payload(target.transferContent), code: null, content: target.transferContent, ...change })).status, 200);
    }
    const ambiguous = donation();
    assert.equal((await send({ ...payload(ambiguous.transferContent), code: '', content: `${ambiguous.transferContent} ${fallbackDonation.transferContent}` })).status, 200);
    assert.equal(fiatSummary().confirmedCount, 3);
    assert.equal(lookupDonation(ambiguous.lookupToken).donation.status, 'pending');
    assert.equal(lookupDonation(ambiguous.lookupToken).donation.confirmationSource, null);
    for (const reason of ['unmatched_code', 'amount_mismatch', 'wrong_bank', 'wrong_account', 'wrong_va']) {
      assert.ok(listSepayEvents().events.some(item => item.outcome === 'review' && item.reason === reason));
    }
    assert.ok(listSepayEvents().events.some(item => item.outcome === 'ignored' && item.reason === 'duplicate_reference'));
  } finally { process.env = saved; rmSync(dir, { recursive: true, force: true }); }
});
