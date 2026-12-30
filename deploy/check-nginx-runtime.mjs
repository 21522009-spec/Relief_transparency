// Isolated Linux smoke test. Never changes /etc/nginx or opens a public listener.
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import http from 'node:http';
import https from 'node:https';
import assert from 'node:assert/strict';
import { renderNginx } from './render-nginx.mjs';

const dir = mkdtempSync(join(tmpdir(), 'relief-nginx-check-'));
const host = 'relief-test.example.org';
const upstream = http.createServer((req, res) => {
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ host: req.headers.host, authorization: req.headers.authorization ?? null,
    cookie: req.headers.cookie ?? null, forwarded: req.headers.forwarded ?? null,
    xff: req.headers['x-forwarded-for'], xfh: req.headers['x-forwarded-host'] ?? null }));
});
let nginx;
function request(path, { method = 'GET', headers = {}, body = '' } = {}) {
  return new Promise((resolve, reject) => {
    const req = https.request({ hostname: '127.0.0.1', port: 18443, servername: host,
      // Only this ephemeral loopback test uses a self-signed certificate.
      rejectUnauthorized: false, path, method, headers: { Host: host, ...headers }, timeout: 4000 }, res => {
      let text = ''; res.on('data', chunk => { text += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
    });
    req.on('timeout', () => req.destroy(new Error('request timeout')));
    req.on('error', reject); req.end(body);
  });
}
try {
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-subj', `/CN=${host}`, '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem')], { stdio: 'ignore' });
  let config = renderNginx(host).replaceAll('listen 443 ssl', 'listen 127.0.0.1:18443 ssl')
    .replaceAll('http://127.0.0.1:3100', 'http://127.0.0.1:13100')
    .replace(`/etc/letsencrypt/live/${host}/fullchain.pem`, join(dir, 'cert.pem'))
    .replace(`/etc/letsencrypt/live/${host}/privkey.pem`, join(dir, 'key.pem'));
  config = `pid ${dir}/nginx.pid;\nerror_log ${dir}/error.log;\nevents {}\nhttp {\nclient_body_temp_path ${dir}/body;\nproxy_temp_path ${dir}/proxy;\nfastcgi_temp_path ${dir}/fastcgi;\nuwsgi_temp_path ${dir}/uwsgi;\nscgi_temp_path ${dir}/scgi;\n${config}\n}`;
  writeFileSync(join(dir, 'nginx.conf'), config);
  execFileSync('/usr/sbin/nginx', ['-t', '-p', `${dir}/`, '-c', join(dir, 'nginx.conf')], { stdio: 'pipe' });
  await new Promise((resolve, reject) => { upstream.once('error', reject); upstream.listen(13100, '127.0.0.1', resolve); });
  nginx = spawn('/usr/sbin/nginx', ['-p', `${dir}/`, '-c', join(dir, 'nginx.conf'), '-g', 'daemon off;'], { stdio: 'ignore' });
  let ready = false;
  for (let attempt = 0; attempt < 30; attempt++) {
    try { if ((await request('/donate')).status === 200) { ready = true; break; } } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(ready, 'isolated nginx started');
  for (const path of ['/admin/payments', '/api/fiat/admin/donations', '/%61dmin', '/donate/../admin', '//donate', '/_next/static/../admin', '/api/fiat/config?extra=1']) {
    assert.equal((await request(path)).status, 404, path);
  }
  assert.equal((await request('/donate', { method: 'POST' })).status, 404);
  assert.ok([403, 404].includes((await request('/donate', { headers: { Host: 'wrong.example.org' } })).status), 'unknown Host is rejected by host guard or default server');
  const response = await request('/api/fiat/config', { headers: { Authorization: 'synthetic', Cookie: 'synthetic=1', Forwarded: 'host=localhost', 'X-Forwarded-For': '8.8.8.8', 'X-Forwarded-Host': 'localhost' } });
  assert.equal(response.status, 200);
  assert.deepEqual(JSON.parse(response.text), { host, authorization: null, cookie: null, forwarded: null, xff: '127.0.0.1', xfh: null });
  assert.equal(response.headers['referrer-policy'], 'no-referrer');
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.equal((await request('/api/fiat/donations', { method: 'POST', headers: { 'Content-Length': '17000' }, body: 'x'.repeat(17000) })).status, 413);
  const burst = await Promise.all(Array.from({ length: 90 }, () => request('/api/fiat/summary')));
  assert.ok(burst.some(item => item.status === 429), 'burst is rate limited');
  console.log('PASS: nginx syntax, allowed route, blocked routes/method/Host, stripped headers, privacy headers, body limit, rate limit');
} finally {
  if (nginx && nginx.exitCode === null) {
    await new Promise(resolve => { nginx.once('exit', resolve); nginx.kill('SIGQUIT'); });
  }
  await new Promise(resolve => upstream.close(resolve));
  rmSync(dir, { recursive: true, force: true });
}
