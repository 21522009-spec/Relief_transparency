import test from 'node:test';
import assert from 'node:assert/strict';
import { guardDonor, guardLocal } from './fiat-security';

test('public Test origin is opt-in, exact, donor-only and does not enable Live', () => {
  const saved = { ...process.env };
  const origin = 'https://relief.example.test';
  const req = (headers: Record<string, string> = {}, url = 'http://localhost:3100/api/fiat/donations') =>
    new Request(url, { headers: { host: 'relief.example.test', origin, ...headers } });
  try {
    process.env.FIAT_MODE = 'test';
    process.env.SEPAY_MODE = 'local-test';
    delete process.env.FIAT_PUBLIC_ORIGIN;
    assert.throws(() => guardDonor(req()), /host/i);
    process.env.FIAT_PUBLIC_ORIGIN = origin;
    assert.doesNotThrow(() => guardDonor(req(), true));
    assert.doesNotThrow(() => guardDonor(new Request(origin, { headers: { host: 'relief.example.test' } })));
    assert.throws(() => guardLocal(req()), /host/i);
    const rejectedHeaders: Record<string, string>[] = [
      { host: 'evil.test' }, { origin: 'https://evil.test' }, { origin: '' },
      { 'sec-fetch-site': 'cross-site' },
      { host: 'localhost:3100', 'x-forwarded-host': 'relief.example.test' },
    ];
    for (const headers of rejectedHeaders) assert.throws(() => guardDonor(req(headers), true));
    assert.throws(() => guardDonor(req({}, 'https://evil.test/api/fiat/donations')));
    for (const value of ['http://relief.example.test', origin + '/', origin + '/path', 'https://user:pass@relief.example.test', 'https://localhost', 'invalid']) {
      process.env.FIAT_PUBLIC_ORIGIN = value;
      assert.throws(() => guardDonor(req()), /configuration/);
    }
    process.env.FIAT_PUBLIC_ORIGIN = origin;
    process.env.FIAT_MODE = 'live';
    assert.throws(() => guardDonor(req()), /Test mode/);
    process.env.FIAT_MODE = 'test';
    process.env.SEPAY_MODE = 'live';
    assert.throws(() => guardDonor(req()), /Test mode/);
  } finally {
    for (const key of ['FIAT_MODE', 'SEPAY_MODE', 'FIAT_PUBLIC_ORIGIN']) {
      if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
    }
  }
});
