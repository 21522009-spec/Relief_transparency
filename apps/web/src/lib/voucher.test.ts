import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { crc32, deflateSync } from 'node:zlib';
import { createLiveOrder, receiveLive } from './live-donations';
import { addVoucher, createProposal, disbursementOverview, inviteApprover, publicDisbursements, readVoucher, reportTransfer, respondInvitation, voteProposal, withdrawVoucher } from './disbursement-store';
import { cleanVoucher, VOUCHER_MAX_BYTES } from './voucher-file';
import { GET } from '../app/api/disbursements/vouchers/[id]/route';

// Synthetic files only. Hidden "GPS" text stands in for real metadata.
const KEYS = ['OWNER_PORTAL_MODE', 'OWNER_DB_PATH', 'LIVE_CONNECTIONS_PATH', 'LIVE_DONATIONS_DB_PATH', 'LIVE_WEBHOOK_SYNTHETIC_A', 'DISBURSEMENT_MODE', 'DISBURSEMENT_DB_PATH', 'VOUCHER_DIR'];
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const chunk = (type: string, data: Buffer) => {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), 8 + data.length);
  return out;
};
const png = (secret: string, pixel = [200, 10, 10]) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0])), chunk('tEXt', Buffer.from(`Comment\0${secret}`, 'latin1')),
  chunk('eXIf', Buffer.from(`MM\0*${secret}`, 'latin1')), chunk('IDAT', deflateSync(Buffer.from([0, ...pixel]))), chunk('IEND', Buffer.alloc(0))]);
const seg = (marker: number, data: Buffer) => { const h = Buffer.from([0xff, marker, 0, 0]); h.writeUInt16BE(data.length + 2, 2); return Buffer.concat([h, data]); };
const jpeg = (secret: string) => Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1')),
  seg(0xe1, Buffer.from(`Exif\0\0${secret}`, 'latin1')), seg(0xfe, Buffer.from(secret, 'latin1')), seg(0xdb, Buffer.alloc(65, 1)),
  seg(0xda, Buffer.from([1, 1, 0, 0, 63, 0])), Buffer.from([0x12, 0x34, 0x56]), Buffer.from([0xff, 0xd9])]);
const pdf = (body = '') => Buffer.from(`%PDF-1.4\n1 0 obj<<${body}>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n`, 'latin1');

test('voucher files: only PNG/JPEG/PDF by content, hidden image metadata removed, active PDFs refused', () => {
  const p = cleanVoucher(png('GPS 10.7626,106.6601'), 'image/png');
  assert.equal(p.type, 'image/png');
  assert.ok(!p.bytes.includes('GPS') && p.removedBytes > 0 && p.bytes.includes('IDAT'));
  const j = cleanVoucher(jpeg('GPS 21.0285,105.8542'), 'image/jpeg');
  assert.ok(!j.bytes.includes('GPS') && j.bytes.includes('JFIF') && j.bytes.subarray(-2).equals(Buffer.from([0xff, 0xd9])));
  assert.equal(cleanVoucher(pdf(), 'application/pdf').removedBytes, 0);
  const refused = (bytes: Buffer, type: string, status: number) => assert.throws(() => cleanVoucher(bytes, type), (e: { status: number }) => e.status === status);
  refused(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'image/svg+xml', 415);
  refused(Buffer.from('<!doctype html><script>alert(1)</script>'), 'image/png', 415);
  refused(png('x'), 'image/jpeg', 415);                               // declared type must match the bytes
  refused(png('x').subarray(0, 40), 'image/png', 415);                // truncated
  refused(pdf('/OpenAction<</S/JavaScript/JS(app.alert(1))>>'), 'application/pdf', 415);
  refused(pdf('/OpenAction<</S/J#61vaScript>>'), 'application/pdf', 415);
  refused(pdf('/EmbeddedFiles<<>>'), 'application/pdf', 415);
  const hidden = deflateSync(Buffer.from('1 0 obj<</S/JavaScript/JS(app.alert(1))>>endobj', 'latin1'));
  refused(Buffer.concat([Buffer.from('%PDF-1.5\n2 0 obj<</Type/ObjStm/Filter/FlateDecode>>stream\n', 'latin1'), hidden, Buffer.from('\nendstream endobj\n%%EOF\n', 'latin1')]), 'application/pdf', 415);
  const bomb = deflateSync(Buffer.alloc(32 * 1024 * 1024));
  refused(Buffer.concat([Buffer.from('%PDF-1.5\n2 0 obj<</Filter/FlateDecode>>stream\n', 'latin1'), bomb, Buffer.from('\nendstream endobj\n%%EOF\n', 'latin1')]), 'application/pdf', 415);
  const safe = deflateSync(Buffer.from('BT /F1 12 Tf (Bien lai gia lap) Tj ET', 'latin1'));
  assert.equal(cleanVoucher(Buffer.concat([Buffer.from('%PDF-1.5\n2 0 obj<</Filter/FlateDecode>>stream\n', 'latin1'), safe, Buffer.from('\nendstream endobj\n%%EOF\n', 'latin1')]), 'application/pdf').type, 'application/pdf');
  refused(Buffer.alloc(VOUCHER_MAX_BYTES + 1, 0xff), 'image/jpeg', 413);
  refused(Buffer.alloc(0), 'image/png', 400);
});

test('vouchers: owner posts redacted evidence after a reported transfer; public hash matches the served bytes', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'relief-voucher-'));
  const prior = KEYS.map(k => process.env[k]);
  Object.assign(process.env, { OWNER_PORTAL_MODE: 'local-preview', OWNER_DB_PATH: join(dir, 'owners.sqlite'), LIVE_CONNECTIONS_PATH: join(dir, 'connections.json'),
    LIVE_DONATIONS_DB_PATH: join(dir, 'live.sqlite'), LIVE_WEBHOOK_SYNTHETIC_A: 'synthetic-A-'.repeat(8), DISBURSEMENT_MODE: 'simulation', DISBURSEMENT_DB_PATH: join(dir, 'disb.sqlite') });
  delete process.env.VOUCHER_DIR;
  try {
    const ids = { owner: randomUUID(), a: [1, 2, 3, 4, 5].map(() => randomUUID()) };
    const fundId = randomUUID();
    const owners = new DatabaseSync(process.env.OWNER_DB_PATH!);
    owners.exec('CREATE TABLE owner_users(id TEXT PRIMARY KEY, username TEXT, name TEXT); CREATE TABLE owner_funds(id TEXT PRIMARY KEY, owner_id TEXT, name TEXT, purpose TEXT, created_at TEXT);');
    owners.prepare('INSERT INTO owner_users VALUES (?,?,?)').run(ids.owner, 'synthetic-owner', 'Synthetic owner');
    ids.a.forEach((id, i) => owners.prepare('INSERT INTO owner_users VALUES (?,?,?)').run(id, `synthetic-a${i}`, `Synthetic a${i}`));
    owners.prepare('INSERT INTO owner_funds VALUES (?,?,?,?,?)').run(fundId, ids.owner, 'Quỹ giả lập', 'Thử chứng từ', new Date().toISOString());
    owners.close();
    const c = { id: randomUUID(), ownerId: ids.owner, fundId, name: 'Quỹ giả lập', bank: 'BIDV', parent: '0000000009', va: '96247000091234', holder: 'SYNTHETIC ONLY', secretEnv: 'LIVE_WEBHOOK_SYNTHETIC_A', enabled: true };
    writeFileSync(process.env.LIVE_CONNECTIONS_PATH!, JSON.stringify([c]));
    const order = createLiveOrder({ fundId, acceptRealMoney: true, lookupToken: randomBytes(32).toString('hex') });
    const raw = Buffer.from(JSON.stringify({ id: 1, gateway: 'BIDV', accountNumber: c.parent, subAccount: c.va, transferType: 'in', code: null, referenceCode: 'SYN1', transferAmount: 500_000, content: order.transferContent }));
    const t = String(Math.floor(Date.now() / 1000));
    receiveLive(c.id, raw, new Headers({ 'x-sepay-timestamp': t, 'x-sepay-signature': 'sha256=' + createHmac('sha256', process.env.LIVE_WEBHOOK_SYNTHETIC_A!).update(t + '.').update(raw).digest('hex') }));
    ids.a.forEach((id, i) => { inviteApprover(ids.owner, { fundId, username: `synthetic-a${i}` }); respondInvitation(id, { fundId, accept: true }); });
    const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
    const { id } = createProposal(ids.owner, { fundId, recipientName: 'Đơn vị giả lập', recipientBank: 'Ngân hàng giả lập', recipientAccount: '0123456789', purpose: 'Mua nước uống (giả lập)', amountVnd: '300000', deadline: today });
    const upload = (who: string, bytes: Buffer, extra: Record<string, unknown> = {}) =>
      addVoucher(who, { proposalId: id, label: 'Biên lai chuyển khoản (giả lập)', type: 'image/png', redactionConfirmed: true, bytes, ...extra });
    const status = (fn: () => unknown, code: number) => assert.throws(fn, (e: { status: number }) => e.status === code);

    status(() => upload(ids.owner, png('a')), 409);                                       // not approved yet
    for (const a of ids.a.slice(0, 3)) {
      const view = disbursementOverview(a);
      const p = view.enabled ? view.proposals[0] : null;
      voteProposal(a, { id, version: p!.version, contentHash: p!.contentHash, decision: 'approve' });
    }
    status(() => upload(ids.owner, png('a')), 409);                                       // approved but not reported
    reportTransfer(ids.owner, { id, transferRef: 'FTSYN0001', transferDate: today });
    status(() => upload(ids.a[0], png('a')), 404);                                        // approvers cannot post
    status(() => upload(ids.owner, png('a'), { redactionConfirmed: false }), 400);
    status(() => upload(ids.owner, png('a'), { label: 'x' }), 400);

    const first = upload(ids.owner, png('GPS 10.7626,106.6601'));
    assert.equal(first.metadataRemoved, true);
    assert.ok(existsSync(join(dir, 'vouchers')), 'stored next to the ledger, outside the source tree');
    const served = readVoucher(first.id);
    assert.equal(sha(served.bytes), first.sha256);
    assert.ok(!served.bytes.includes('GPS'));
    const response = await GET(new Request('http://localhost/x'), { params: Promise.resolve({ id: first.id }) });
    assert.equal(response.status, 200);
    assert.equal(sha(Buffer.from(await response.arrayBuffer())), first.sha256);
    assert.match(response.headers.get('content-security-policy')!, /sandbox/);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('content-type'), 'image/png');
    status(() => upload(ids.owner, png('GPS 10.7626,106.6601')), 409);                   // same bytes after cleaning
    const pdfVoucher = upload(ids.owner, pdf(), { type: 'application/pdf', label: 'Hóa đơn (giả lập)' });
    assert.match((await GET(new Request('http://localhost/x'), { params: Promise.resolve({ id: pdfVoucher.id }) })).headers.get('content-disposition')!, /^attachment/);
    upload(ids.owner, jpeg('GPS 1'), { type: 'image/jpeg' });
    upload(ids.owner, png('', [1, 2, 3]));
    upload(ids.owner, png('', [4, 5, 6]));
    status(() => upload(ids.owner, png('', [7, 8, 9])), 409);                             // 5 per proposal

    const pub = publicDisbursements();
    const listed = pub.enabled ? pub.proposals[0].vouchers : [];
    assert.equal(listed.length, 5);
    assert.equal(listed.find(v => v.id === first.id)?.sha256, first.sha256);
    assert.ok(!JSON.stringify(pub).includes(ids.owner));

    // A file changed on disk is refused rather than served under the published hash.
    const file = readdirSync(join(dir, 'vouchers')).find(f => f.startsWith(pdfVoucher.id))!;
    writeFileSync(join(dir, 'vouchers', file), pdf('/Type/Catalog'));
    status(() => readVoucher(pdfVoucher.id), 410);

    // Withdrawal removes the bytes, keeps the record and the history; it is recorded once.
    status(() => withdrawVoucher(ids.a[0], { voucherId: first.id, reason: 'Quên che số điện thoại' }), 404);
    status(() => withdrawVoucher(ids.owner, { voucherId: first.id, reason: 'x' }), 400);
    withdrawVoucher(ids.owner, { voucherId: first.id, reason: 'Quên che số điện thoại (giả lập)' });
    status(() => readVoucher(first.id), 404);
    assert.ok(!readdirSync(join(dir, 'vouchers')).some(f => f.startsWith(first.id)));
    status(() => withdrawVoucher(ids.owner, { voucherId: first.id, reason: 'Lần hai thử' }), 409);
    const after = publicDisbursements();
    const gone = after.enabled ? after.proposals[0].vouchers.find(v => v.id === first.id) : undefined;
    assert.ok(gone?.withdrawnAt && gone.sha256 === first.sha256);
    assert.ok(!JSON.stringify(after).includes('Quên che'), 'the reason is not public');
    const history = disbursementOverview(ids.owner);
    assert.ok(history.enabled && history.proposals[0].history.some(h => h.what.startsWith('Gỡ chứng từ')));
    const db = new DatabaseSync(process.env.DISBURSEMENT_DB_PATH!);
    assert.throws(() => db.exec('DELETE FROM disb_vouchers'), /kept/);
    assert.throws(() => db.exec("UPDATE disb_vouchers SET sha256='00'"), /fixed/);
    db.close();

    // Hard gate: nothing is served or accepted in public-draft (Azure).
    process.env.OWNER_PORTAL_MODE = 'public-draft';
    status(() => readVoucher(pdfVoucher.id), 404);
    status(() => upload(ids.owner, png('', [9, 9, 9])), 503);
  } finally {
    KEYS.forEach((k, i) => { if (prior[i] === undefined) delete process.env[k]; else process.env[k] = prior[i]; });
    rmSync(dir, { recursive: true, force: true });
  }
});
