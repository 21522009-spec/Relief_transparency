import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const directory = new URL('../data/', import.meta.url);
mkdirSync(directory, { recursive: true });
try {
  writeFileSync(new URL('fiat-admin.env', directory),
    `# Local mock administration only. Never commit or share this file.\nFIAT_ADMIN_KEY=${randomBytes(32).toString('hex')}\n`,
    { flag: 'wx', mode: 0o600 });
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
}
console.log(`Local admin configuration ready: ${fileURLToPath(new URL('fiat-admin.env', directory))} (key not printed).`);
