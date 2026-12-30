import { existsSync, realpathSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { FiatError } from './fiat-error';

// Live is intentionally unavailable in this release; no environment toggle can unlock it.
export function requireTestMode() {
  const mode = process.env.FIAT_MODE || 'test';
  if (mode !== 'test' || process.env.SEPAY_MODE === 'live') {
    throw new FiatError(503, 'Nhận tiền thật chưa được mở. Chỉ hỗ trợ Test mode.');
  }
}

function canonical(path: string): string {
  const absolute = resolve(path);
  const value = existsSync(absolute) ? realpathSync(absolute)
    : dirname(absolute) === absolute ? absolute : resolve(canonical(dirname(absolute)), basename(absolute));
  return process.platform === 'win32' ? value.toLowerCase() : value;
}

export function testDatabasePath() {
  requireTestMode();
  const explicit = process.env.FIAT_TEST_DB_PATH;
  const legacy = process.env.FIAT_DB_PATH;
  if (explicit && legacy && canonical(explicit) !== canonical(legacy)) {
    throw new FiatError(503, 'Cấu hình database test không nhất quán.');
  }
  // Keep legacy test data in place. New Live storage must never reuse it.
  const testPath = resolve(explicit || legacy || 'data/fiat.sqlite');
  const livePath = resolve(process.env.FIAT_LIVE_DB_PATH || 'data/live/fiat.sqlite');
  if (canonical(testPath) === canonical(livePath)) {
    throw new FiatError(503, 'Database Test và Live phải tách biệt.');
  }
  return testPath;
}

export function testAdminKey() {
  requireTestMode();
  const explicit = process.env.FIAT_TEST_ADMIN_KEY;
  const legacy = process.env.FIAT_ADMIN_KEY;
  if (explicit && legacy && explicit !== legacy) throw new FiatError(503, 'Khóa quản trị test không nhất quán.');
  const key = explicit || legacy;
  if (key && key === process.env.FIAT_LIVE_ADMIN_KEY) throw new FiatError(503, 'Không dùng chung khóa Test và Live.');
  return key;
}
