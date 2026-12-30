// Synthetic QA accounts only. Never initiates a bank payment.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
const origin = 'https://relief-transparency-demo.eastasia.cloudapp.azure.com';
async function api(action, body, cookie = '', extra = {}) {
  await new Promise(resolve => setTimeout(resolve, 550));
  return fetch(`${origin}/api/owners/${action}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}), ...extra },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }), redirect: 'error',
  });
}
const page = await fetch(`${origin}/owners`);
assert.equal(page.status, 200);
assert.match(await page.text(), /Không gian của chủ quỹ/);
const cookies = [];
for (let i = 0; i < 2; i++) {
  const body = { username: `qa-${randomBytes(8).toString('hex')}`, name: 'Kiểm thử triển khai', password: randomBytes(24).toString('base64url') };
  const registered = await api('register', body);
  assert.equal(registered.status, 200);
  const loggedIn = await api('login', body);
  assert.equal(loggedIn.status, 200);
  const cookie = loggedIn.headers.get('set-cookie');
  assert.match(cookie, /^__Secure-relief_owner=/);
  for (const flag of ['HttpOnly', 'SameSite=Strict', 'Secure']) assert.ok(cookie.includes(flag));
  cookies.push(cookie.split(';')[0]);
}
const created = await api('funds', { name: 'Quỹ kiểm thử triển khai', purpose: 'Dữ liệu tổng hợp để kiểm tra phân quyền, không nhận tiền.', ownerId: 'forged', status: 'active' }, cookies[0]);
assert.equal(created.status, 200);
const fund = await created.json();
assert.equal(fund.status, 'draft');
assert.equal(fund.canReceive, false);
const mine = await api('session', undefined, cookies[0]);
assert.equal((await mine.json()).funds.length, 1);
const other = await api('session', undefined, cookies[1]);
assert.equal((await other.json()).funds.length, 0);
assert.equal((await api('funds', { name: 'invalid' }, cookies[0], { Origin: 'https://invalid.example' })).status, 403);
for (const cookie of cookies) {
  assert.equal((await api('logout', {}, cookie)).status, 200);
  assert.equal((await api('session', undefined, cookie)).status, 401);
}
for (const path of ['/admin/payments', '/api/fiat/admin/donations', '/api/webhooks/sepay', '/api/owners/unknown']) {
  assert.equal((await fetch(origin + path)).status, 404);
}
assert.equal((await fetch(origin + '/donate')).status, 200);
const config = await (await fetch(origin + '/api/fiat/config')).json();
assert.equal(config.liveEnabled, false);
console.log('PASS HTTPS owner registration/login/draft/isolation/CSRF/logout; donor Test and blocked admin routes preserved. Two synthetic QA accounts retained, sessions revoked.');
