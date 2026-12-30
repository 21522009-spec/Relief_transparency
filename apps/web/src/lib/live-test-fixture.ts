import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createLiveOrder, receiveLive, type LiveConnection } from './live-donations';

// Synthetic fixtures only: no real account, VA, holder or key.
const KEYS = ['LIVE_CONNECTIONS_PATH', 'OWNER_DB_PATH', 'LIVE_DONATIONS_DB_PATH', 'LIVE_WEBHOOK_SYNTHETIC_A', 'LIVE_WEBHOOK_SYNTHETIC_B', 'OWNER_PORTAL_MODE'];
export function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'relief-public-'));
  const prior = KEYS.map(k => process.env[k]);
  const connections: LiveConnection[] = [0, 1].map(i => ({ id: randomUUID(), ownerId: randomUUID(), fundId: randomUUID(), name: 'Same name', bank: 'BIDV',
    parent: `000000000${i}`, va: `9624700000${i}1234`, holder: 'SYNTHETIC ONLY', secretEnv: `LIVE_WEBHOOK_SYNTHETIC_${i ? 'B' : 'A'}`, enabled: true }));
  process.env.OWNER_DB_PATH = join(dir, 'owners.sqlite');
  process.env.LIVE_DONATIONS_DB_PATH = join(dir, 'live.sqlite');
  process.env.LIVE_CONNECTIONS_PATH = join(dir, 'connections.json');
  process.env.LIVE_WEBHOOK_SYNTHETIC_A = 'synthetic-A-'.repeat(8);
  process.env.LIVE_WEBHOOK_SYNTHETIC_B = 'synthetic-B-'.repeat(8);
  delete process.env.OWNER_PORTAL_MODE;
  const owners = new DatabaseSync(process.env.OWNER_DB_PATH);
  owners.exec('CREATE TABLE owner_funds(id TEXT,owner_id TEXT)');
  for (const c of connections) owners.prepare('INSERT INTO owner_funds VALUES (?,?)').run(c.fundId, c.ownerId);
  owners.close();
  writeFileSync(process.env.LIVE_CONNECTIONS_PATH, JSON.stringify(connections));
  let nextId = 100;
  const send = (c: LiveConnection, fields: Record<string, unknown>, at: number) => {
    const e: Record<string, unknown> = { id: nextId++, gateway: 'BIDV', accountNumber: c.parent, subAccount: c.va, transferType: 'in', code: null, referenceCode: `SYNTHREF${nextId}`, ...fields };
    const raw = Buffer.from(JSON.stringify(e));
    const t = String(Math.floor(at / 1000));
    const headers = new Headers({ 'x-sepay-timestamp': t, 'x-sepay-signature': 'sha256=' + createHmac('sha256', process.env[c.secretEnv]!).update(t + '.').update(raw).digest('hex') });
    receiveLive(c.id, raw, headers, at);
    return { resend: () => receiveLive(c.id, raw, headers, at) };
  };
  // amountVnd null → open-amount request (amount typed in the banking app).
  const order = (c: LiveConnection, amountVnd: string | null, at: number) => {
    const token = randomBytes(32).toString('hex');
    return { token, ...createLiveOrder({ fundId: c.fundId, ...(amountVnd ? { amountVnd } : {}), acceptRealMoney: true, lookupToken: token }, at) };
  };
  const cleanup = () => { KEYS.forEach((k, i) => { if (prior[i] === undefined) delete process.env[k]; else process.env[k] = prior[i]; }); rmSync(dir, { recursive: true, force: true }); };
  return { dir, connections, send, order, cleanup };
}
