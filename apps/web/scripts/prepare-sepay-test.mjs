import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

// Generated runtime credentials, never print their values or overwrite an existing file.
const directory = fileURLToPath(new URL('../data/', import.meta.url));
mkdirSync(directory, { recursive: true });
const path = resolve(directory, 'sepay-tunnel.env');
if (!existsSync(path)) {
  const db = resolve(directory, 'sepay-tunnel.sqlite').replaceAll('\\', '/');
  const contents = [
    '# Synthetic webhook testing only. Keep this ignored file private.',
    'FIAT_MODE=test',
    'FIAT_TEST_QR=demo',
    'SEPAY_MODE=local-test',
    `SEPAY_TEST_WEBHOOK_SECRET=${randomBytes(32).toString('hex')}`,
    'SEPAY_TEST_ACCOUNT_NUMBER=TEST-ACCOUNT',
    'SEPAY_TEST_VA=TEST-VA',
    `FIAT_TEST_DB_PATH=${db}`,
    '',
  ].join('\n');
  writeFileSync(path, contents, { flag: 'wx', mode: 0o600 });
}
console.log('Local test configuration ready (secret not printed).');
