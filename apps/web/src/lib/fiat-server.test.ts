import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { guardAdmin, guardLocal, readBody, fiatResponse } from './fiat-security';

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
