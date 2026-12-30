import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderNginx } from './render-nginx.mjs';

test('rejects config injection and non-DNS input', () => {
  for (const host of ['', undefined, 'localhost', '127.0.0.1', 'https://demo.example.org',
    'demo.example.org:443', 'demo.example.org/x', 'demo.example.org;return 200;',
    'demo.example.org\n}', '*.example.org', '-demo.example.org']) {
    assert.throws(() => renderNginx(host));
  }
});
test('preserves public Host, loopback upstream and default denial', () => {
  const config = renderNginx('relief.example.org');
  for (const required of ['default 0;', 'ssl_reject_handshake on;',
    'proxy_pass http://127.0.0.1:3100;', 'proxy_set_header Host $http_host;',
    'if ($relief_allowed = 0) { return 404; }', 'client_max_body_size 16k;',
    'limit_req_status 429;', 'access_log off;', 'Referrer-Policy no-referrer',
    'proxy_set_header Authorization "";', 'proxy_set_header X-Forwarded-Host "";']) {
    assert.ok(config.includes(required), required);
  }
  assert.ok(!config.includes('proxy_set_header Host localhost'));
  assert.ok(!config.includes('listen 3100'));
});
test('raw route allowlist rejects administrative and normalization paths', () => {
  // Exercise regexes emitted in the actual config; not a substitute for nginx integration.
  const config = renderNginx('relief.example.org');
  const patterns = [...config.matchAll(/^    "?~([^"\s]+)"? 1;$/gm)].map(m => new RegExp(m[1]));
  const allowed = patterns.slice(0, 6);
  const bad = patterns.slice(6);
  const check = (method, path) => !bad.some(r => r.test(path)) && allowed.some(r => r.test(`${method}:${path}`));
  assert.equal(check('GET', '/donate?token=abc'), true);
  assert.equal(check('POST', '/api/webhooks/sepay'), true);
  assert.equal(check('GET', '/api/fiat/donations/' + 'a'.repeat(64)), true);
  assert.equal(check('GET', '/_next/static/chunks/app/donate/page-123.js'), true);
  for (const path of ['/admin', '/api/fiat/admin/donations', '/%61dmin',
    '//donate', '/x/../donate', '/donate/', '/_next/static/../../admin',
    '/_next/static/%2e%2e/admin', '/_next/image', '/api/webhooks/sepay?x=1']) {
    assert.equal(check('GET', path), false, path);
  }
  assert.equal(check('POST', '/donate'), false);
  assert.equal(check('GET', '/api/fiat/campaigns'), true);
  assert.equal(check('GET', '/api/fiat/summary?campaignId=relief-demo'), true);
  assert.equal(check('GET', '/api/fiat/summary?campaignId=550e8400-e29b-41d4-a716-446655440000'), true);
  assert.equal(check('GET', '/api/fiat/summary?campaignId=foo'), false);
  assert.equal(check('POST', '/api/fiat/admin/campaigns'), false);
  assert.equal(check('POST', '/api/fiat/admin/campaign-transfers'), false);
});
