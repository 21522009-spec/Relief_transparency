import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout } from 'node:timers/promises';

// Run after next build. The real HTTP server is private, short-lived, and isolated from app data.
const project = fileURLToPath(new URL('../', import.meta.url));
const tempRoot = resolve(tmpdir());
const runDir = mkdtempSync(join(tempRoot, 'relief-campaign-http-'));
const probe = createServer();
probe.listen(0, '127.0.0.1');
await once(probe, 'listening');
const port = probe.address().port;
await new Promise((done, fail) => probe.close(error => error ? fail(error) : done()));
const origin = 'http://127.0.0.1:' + port;
const key = randomBytes(32).toString('hex');
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(FIAT_|SEPAY_)/i.test(name)));
Object.assign(env, {
  NEXT_TELEMETRY_DISABLED: '1', FIAT_MODE: 'test', FIAT_TEST_QR: 'demo', FIAT_PUBLIC_ORIGIN: '',
  FIAT_TEST_ADMIN_KEY: key, FIAT_ADMIN_KEY: '', FIAT_DB_PATH: '', SEPAY_MODE: 'disabled',
  FIAT_TEST_DB_PATH: join(runDir, 'test.sqlite'), FIAT_LIVE_DB_PATH: join(runDir, 'unused-live.sqlite'),
});
const server = spawn(process.execPath, [join(project, 'node_modules', 'next', 'dist', 'bin', 'next'), 'start', '-H', '127.0.0.1', '-p', String(port)], {
  env, cwd: project, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
});
const closed = new Promise(done => server.once('close', done));
let serverError = null;
let serverOutput = '';
server.on('error', error => { serverError = error; });
for (const stream of [server.stdout, server.stderr]) stream.on('data', chunk => { serverOutput = (serverOutput + String(chunk)).slice(-4000); });
async function call(path, body, admin = false, status = 200) {
  const response = await fetch(origin + '/api/fiat/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { Origin: origin, ...(admin ? { Authorization: 'Bearer ' + key } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(response.status, status, path.split('/')[0]);
  return response.json();
}
try {
  let html;
  for (let retry = 0; retry < 60; retry++) {
    if (serverError || server.exitCode !== null) throw new Error('Next Test server failed to start: ' + serverOutput, { cause: serverError });
    const page = await fetch(origin + '/donate', { signal: AbortSignal.timeout(1500) }).catch(() => null);
    if (page?.ok) { html = await page.text(); break; }
    await setTimeout(250);
  }
  assert.ok(html?.includes('Chọn đợt và số tiền ủng hộ'), 'Donor page ready');
  const adminPage = await fetch(origin + '/admin/payments', { signal: AbortSignal.timeout(5000) });
  assert.ok((await adminPage.text()).includes('Mô phỏng ngân hàng báo có'));
  const base = { name: 'Cứu trợ miền Trung', bank: 'BIDV', holder: 'Người nhận giả lập' };
  const a = (await call('admin/campaigns', { ...base, testAccount: 'TEST-11003456' }, true)).campaign;
  const b = (await call('admin/campaigns', { ...base, testAccount: 'TEST-22003456' }, true)).campaign;
  assert.equal(a.lastFour, b.lastFour);
  assert.equal((await call('campaigns')).campaigns.length, 3);
  const gift = await call('donations', { campaignId: a.id, amountVnd: '10000' });
  assert.equal(gift.donation.campaignId, a.id);
  assert.match(gift.payment.qrPayload, /^relief-demo:/);
  const path = 'donations/' + gift.donation.lookupToken;
  const transfer = { bank: base.bank, testAccount: 'TEST-11003456', amountVnd: '10000', transferContent: gift.donation.transferContent };
  await call('admin/campaign-transfers', transfer, false, 401);
  await call('admin/campaign-transfers', { ...transfer, testAccount: 'TEST-22003456' }, true, 409);
  assert.equal((await call(path)).donation.status, 'pending');
  await call('admin/campaign-transfers', transfer, true);
  const after = await call(path);
  assert.equal(after.donation.status, 'confirmed');
  assert.equal(after.donation.confirmationSource, 'simulator');
  assert.equal((await call('summary?campaignId=' + a.id)).confirmedAmountVnd, '10000');
  assert.equal((await call('summary?campaignId=' + b.id)).confirmedAmountVnd, '0');
  console.log('HTTP smoke passed: 10,000 VND Test to correct campaign; wrong account with same suffix rejected; no bank or Live traffic.');
} finally {
  if (server.exitCode === null && !serverError) server.kill();
  await closed;
  assert.equal(dirname(runDir), tempRoot);
  assert.ok(basename(runDir).startsWith('relief-campaign-http-'));
  rmSync(runDir, { recursive: true, force: true });
}
