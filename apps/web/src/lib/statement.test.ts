import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { crc32, deflateRawSync } from 'node:zlib';
import { createLiveOrder, receiveLive } from './live-donations';
import { parseStatement } from './statement-file';
import { classifyOutflow, createProposal, disbursementOverview, importStatement, inviteApprover, publicDisbursements, reportTransfer, respondInvitation, voteProposal } from './disbursement-store';

// Bank statements uploaded by the fund owner. Every file here is synthetic: invented account
// numbers, references and payees.
const csv = (rows: string[][]) => Buffer.from('\uFEFF' + rows.map(r => r.map(c => /[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c).join(',')).join('\r\n'), 'utf8');
const vnDay = (offsetDays = 0) => new Date(Date.now() + 7 * 3600_000 + offsetDays * 86_400_000).toISOString().slice(0, 10);
const dmy = (iso: string) => iso.split('-').reverse().join('/');

function zip(files: Record<string, string>) {
  const locals: Buffer[] = [], central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text, 'utf8'), data = deflateRawSync(raw), n = Buffer.from(name);
    const head = Buffer.alloc(30); head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(8, 8);
    head.writeUInt32LE(crc32(raw), 14); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(raw.length, 22); head.writeUInt16LE(n.length, 26);
    const dir = Buffer.alloc(46); dir.writeUInt32LE(0x02014b50, 0); dir.writeUInt16LE(20, 4); dir.writeUInt16LE(20, 6); dir.writeUInt16LE(8, 10);
    dir.writeUInt32LE(crc32(raw), 16); dir.writeUInt32LE(data.length, 20); dir.writeUInt32LE(raw.length, 24); dir.writeUInt16LE(n.length, 28); dir.writeUInt32LE(offset, 42);
    locals.push(head, n, data); central.push(dir, n); offset += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

test('statement parser: BIDV-style CSV and XLSX, outgoing lines only, refuses what it cannot read safely', () => {
  const file = csv([
    ['NGÂN HÀNG GIẢ LẬP', '', '', '', '', '', ''],
    ['SAO KÊ TÀI KHOẢN', '', '', '', '', '', ''],
    ['Số tài khoản: 0000 0000 07', '', '', '', '', '', ''],
    ['STT', 'Ngày giao dịch', 'Số tham chiếu', 'Số tiền ghi nợ', 'Số tiền ghi có', 'Số dư', 'Mô tả'],
    ['1', '28/12/2026 09:15:02', 'FTSYN0001', '300,000', '', '1,700,000', 'Chuyen tien cho Don vi A (gia lap)'],
    ['2', '28/12/2026', 'FTSYN0002', '', '2,000,000', '3,700,000', 'Ung ho quy'],
    ['3', '29/12/2026', 'FTSYN0003', '1.500.000', '', '2,200,000', 'Mua vat tu, "gia lap"'],
    ['4', '29/12/2026', '', '50,000', '', '2,150,000', 'Phi'],
    ['5', '29/12/2026', 'FTSYN0005', '12.345,67', '', '', 'So le'],
    ['6', '29/12/2026', 'FTSYN0003', '1.500.000', '', '', 'Trung'],
    ['', 'Tổng cộng', '', '1,850,000', '2,000,000', '', ''],
  ]);
  const p = parseStatement(file);
  assert.deepEqual(p.lines.map(l => [l.date, l.time, l.amount, l.ref]), [['2026-12-28', '09:15:02', 300_000, 'FTSYN0001'], ['2026-12-29', null, 1_500_000, 'FTSYN0003']]);
  assert.equal(p.lines[1].description, 'Mua vat tu, "gia lap"');
  assert.equal(p.incoming, 1);
  assert.deepEqual(p.skipped.map(s => s.reason), ['Thiếu số tham chiếu', 'Số tiền không đọc được', 'Trùng số tham chiếu trong file']);
  assert.deepEqual([p.periodFrom, p.periodTo], ['2026-12-28', '2026-12-29']);
  assert.ok(p.numbersBeforeHeader.includes('0000000007'));

  // An unquoted "120,000" splits into two cells: the line is refused, not read as 120 ₫.
  const split = parseStatement(Buffer.from('Ngày giao dịch,Số tham chiếu,Số tiền ghi nợ,Mô tả\n29/12/2026,FTSPLIT,120,000,Chi\n'));
  assert.deepEqual([split.lines.length, split.skipped[0]?.reason], [0, 'Dòng bị lệch cột (thường do số tiền có dấu phẩy mà không có ngoặc kép)']);

  // Signed single amount column, semicolon separator.
  const signed = parseStatement(Buffer.from('Ngày;Mã giao dịch;Số tiền;Nội dung\n2026-12-20;REFX1;-200.000;Chi\n2026-12-21;REFX2;+90.000;Thu\n'));
  assert.deepEqual(signed.lines.map(l => [l.amount, l.ref]), [[200_000, 'REFX1']]);
  assert.equal(signed.incoming, 1);

  // XLSX: shared and inline strings, numeric amounts and an Excel serial date with time.
  const serial = (Date.UTC(2026, 11, 27, 14, 30) / 86_400_000 + 25569).toString();
  const xlsx = zip({
    'xl/sharedStrings.xml': '<sst><si><t>Ngày hiệu lực</t></si><si><t>Số bút toán</t></si><si><r><t>Ghi </t></r><r><t>nợ</t></r></si><si><t>Diễn giải</t></si><si><t>Tài khoản 0000000007</t></si></sst>',
    'xl/worksheets/sheet1.xml': `<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>4</v></c></row>
      <row r="3"><c r="A3" t="s"><v>0</v></c><c r="B3" t="s"><v>1</v></c><c r="C3" t="s"><v>2</v></c><c r="D3" t="s"><v>3</v></c></row>
      <row r="4"><c r="A4"><v>${serial}</v></c><c r="B4" t="inlineStr"><is><t>BT&amp;9001</t></is></c><c r="C4"><v>250000</v></c><c r="D4" t="inlineStr"><is><t>Chi &lt;gia lap&gt;</t></is></c></row>
      <row r="5"><c r="A5" t="str"><v>27/12/2026</v></c><c r="B5" t="str"><v>BT9002</v></c><c r="C5"/><c r="D5" t="str"><v>Tien vao</v></c></row>
    </sheetData></worksheet>`,
  });
  const x = parseStatement(xlsx);
  assert.deepEqual(x.lines.map(l => [l.date, l.time, l.amount, l.ref, l.description]), [['2026-12-27', '14:30:00', 250_000, 'BT&9001', 'Chi <gia lap>']]);
  assert.ok(x.numbersBeforeHeader.includes('0000000007'));

  const status = (bytes: Buffer, pattern: RegExp) => assert.throws(() => parseStatement(bytes), (e: { message: string }) => pattern.test(e.message));
  status(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0]), /\.xls/);
  status(Buffer.from('%PDF-1.4\n'), /PDF/);
  status(Buffer.from('Ngày,Số tiền ghi nợ,Mô tả\n29/12/2026,100000,x\n'), /số tham chiếu/);
  status(Buffer.from('a,b,c\n1,2,3\n'), /Không nhận ra bảng giao dịch/);
  status(Buffer.from([0x4e, 0x67, 0xe0, 0x79, 0x0a]), /UTF-8/);
  status(zip({ 'xl/worksheets/sheet1.xml': '<worksheet>' + 'x'.repeat(30 * 1024 * 1024) + '</worksheet>' }), /quá lớn/);
});

const KEYS = ['OWNER_PORTAL_MODE', 'OWNER_DB_PATH', 'LIVE_CONNECTIONS_PATH', 'LIVE_DONATIONS_DB_PATH', 'LIVE_WEBHOOK_SYNTHETIC_A', 'DISBURSEMENT_MODE', 'DISBURSEMENT_DB_PATH', 'VOUCHER_DIR'];

test('statement import: preview, no double entries, same-day dates, private descriptions', () => {
  const dir = mkdtempSync(join(tmpdir(), 'relief-statement-'));
  const prior = KEYS.map(k => process.env[k]);
  Object.assign(process.env, { OWNER_PORTAL_MODE: 'local-preview', OWNER_DB_PATH: join(dir, 'owners.sqlite'), LIVE_CONNECTIONS_PATH: join(dir, 'connections.json'),
    LIVE_DONATIONS_DB_PATH: join(dir, 'live.sqlite'), LIVE_WEBHOOK_SYNTHETIC_A: 'synthetic-A-'.repeat(8), DISBURSEMENT_MODE: 'simulation', DISBURSEMENT_DB_PATH: join(dir, 'disb.sqlite') });
  delete process.env.VOUCHER_DIR;
  try {
    const owner = randomUUID(), approvers = [0, 1, 2, 3, 4].map(() => randomUUID()), fundId = randomUUID();
    const owners = new DatabaseSync(process.env.OWNER_DB_PATH!);
    owners.exec('CREATE TABLE owner_users(id TEXT PRIMARY KEY, username TEXT, name TEXT); CREATE TABLE owner_funds(id TEXT PRIMARY KEY, owner_id TEXT, name TEXT, purpose TEXT, created_at TEXT);');
    for (const [id, u] of [[owner, 'owner'], ...approvers.map((id, i) => [id, `a${i}`])]) owners.prepare('INSERT INTO owner_users VALUES (?,?,?)').run(id, `synthetic-${u}`, `Synthetic ${u}`);
    owners.prepare('INSERT INTO owner_funds VALUES (?,?,?,?,?)').run(fundId, owner, 'Quỹ giả lập', 'Thử sao kê', new Date().toISOString());
    owners.close();
    const c = { id: randomUUID(), ownerId: owner, fundId, name: 'Quỹ giả lập', bank: 'BIDV', parent: '0000000007', va: '96247000000071234', holder: 'SYNTHETIC ONLY', secretEnv: 'LIVE_WEBHOOK_SYNTHETIC_A', enabled: true };
    writeFileSync(process.env.LIVE_CONNECTIONS_PATH!, JSON.stringify([c]));
    let eventId = 1;
    const webhook = (fields: Record<string, unknown>) => {
      const raw = Buffer.from(JSON.stringify({ id: eventId++, gateway: 'BIDV', accountNumber: c.parent, subAccount: c.va, code: null, content: 'x', ...fields }));
      const t = String(Math.floor(Date.now() / 1000));
      receiveLive(c.id, raw, new Headers({ 'x-sepay-timestamp': t, 'x-sepay-signature': 'sha256=' + createHmac('sha256', process.env.LIVE_WEBHOOK_SYNTHETIC_A!).update(t + '.').update(raw).digest('hex') }));
    };
    const order = createLiveOrder({ fundId, acceptRealMoney: true, lookupToken: randomBytes(32).toString('hex') });
    webhook({ transferType: 'in', transferAmount: 2_000_000, referenceCode: 'SYNIN1', content: order.transferContent });
    webhook({ transferType: 'out', transferAmount: 70_000, referenceCode: 'FTSYNBANK' });      // also on the statement below

    approvers.forEach((a, i) => { inviteApprover(owner, { fundId, username: `synthetic-a${i}` }); respondInvitation(a, { fundId, accept: true }); });
    const today = vnDay(), yesterday = vnDay(-1);
    const make = (amountVnd: string, recipientName: string) => {
      const id = createProposal(owner, { fundId, recipientName, recipientBank: 'Ngân hàng giả lập', recipientAccount: '0123456789', purpose: 'Chi thử nghiệm (giả lập)', amountVnd, deadline: today }).id;
      approvers.slice(0, 3).forEach(a => { const v = disbursementOverview(a); const p = v.enabled ? v.proposals.find(x => x.id === id)! : null; voteProposal(a, { id, version: p!.version, contentHash: p!.contentHash, decision: 'approve' }); });
      reportTransfer(owner, { id, transferRef: `FTREP${recipientName.slice(-1)}0001`, transferDate: today });
      return id;
    };
    const pToday = make('300000', 'Đơn vị A'), pEarly = make('150000', 'Đơn vị B');

    const header = [['SAO KÊ TÀI KHOẢN (GIẢ LẬP)'], ['Số tài khoản: 0000000007'], ['Ngày giao dịch', 'Số tham chiếu', 'Số tiền ghi nợ', 'Số tiền ghi có', 'Mô tả']];
    const first = csv([...header,
      [dmy(today), 'FTSYN1001', '300,000', '', 'Chuyen Don vi A gia lap'],
      [dmy(yesterday), 'FTSYN1002', '150,000', '', 'Chuyen Don vi B gia lap'],
      [dmy(today), 'FTSYN1003', '45,678', '', 'Ca phe rieng tu gia lap'],
      [dmy(today), 'FTSYNBANK', '70,000', '', 'Da co tu SePay'],
      [dmy(vnDay(2)), 'FTSYN1009', '10,000', '', 'Ngay tuong lai'],
      [dmy(today), 'FTSYNIN', '', '2,000,000', 'Tien vao']]);
    const status = (fn: () => unknown, code: number) => assert.throws(fn, (e: { status: number }) => e.status === code);
    status(() => importStatement(approvers[0], { fundId, bytes: first, commit: true }), 404);

    const preview = importStatement(owner, { fundId, bytes: first, commit: false });
    assert.equal(preview.saved, false);
    assert.deepEqual([preview.accountMatch, preview.accountLastFour, preview.outCount, preview.newCount, preview.newTotalVnd, preview.fromBankCount, preview.incomingCount],
      [true, '0007', 4, 3, 495_678, 1, 1]);
    assert.deepEqual(preview.skipped.map(s => s.reason), ['Ngày giao dịch sau hôm nay']);
    const listed = () => { const v = disbursementOverview(owner); return v.enabled ? v.myFunds[0].outflows : []; };
    assert.equal(listed().length, 1);                                     // preview saved nothing

    const saved = importStatement(owner, { fundId, bytes: first, commit: true });
    assert.equal(saved.saved, true);
    status(() => importStatement(owner, { fundId, bytes: first, commit: true }), 409);           // same file twice
    // A later statement overlapping the first: only the new line is added.
    const second = csv([...header, [dmy(today), 'FTSYN1001', '300,000', '', 'Chuyen Don vi A gia lap'], [dmy(today), 'FTSYN1004', '20,000', '', 'Le phi gia lap']]);
    assert.deepEqual((({ knownCount, newCount }) => [knownCount, newCount])(importStatement(owner, { fundId, bytes: second, commit: false })), [1, 1]);
    importStatement(owner, { fundId, bytes: second, commit: true });
    // A statement whose header shows another account needs an explicit confirmation.
    const other = csv([['Số tài khoản: 9999999999'], header[2], [dmy(today), 'FTSYN2001', '5,000', '', 'Khac']]);
    status(() => importStatement(owner, { fundId, bytes: other, commit: true }), 409);
    assert.equal(importStatement(owner, { fundId, bytes: other, commit: true, confirmAccount: true }).accountMatch, false);

    const outflows = listed();
    assert.equal(outflows.length, 6);                                     // 1 from the bank + 5 statement lines
    const byAmount = (n: number) => outflows.find(o => o.amountVnd === n)!;
    assert.equal(outflows.filter(o => o.amountVnd === 70_000).length, 1);  // listed once, from the bank
    assert.equal(byAmount(70_000).source, 'bank');
    assert.equal(byAmount(300_000).source, 'statement');
    assert.equal(byAmount(300_000).dateOnly, true);
    assert.equal(byAmount(45_678).description, 'Ca phe rieng tu gia lap');

    // Date-only lines: the approval day itself is not "before approval"; the day before is.
    assert.equal(classifyOutflow(owner, { fundId, key: byAmount(300_000).key, kind: 'proposal', proposalId: pToday, note: 'Khớp sao kê (giả lập)' }).status, 'reconciled');
    assert.match(classifyOutflow(owner, { fundId, key: byAmount(150_000).key, kind: 'proposal', proposalId: pEarly, note: 'Khớp sao kê (giả lập)' }).reason!, /trước khi đề nghị đủ 3 người duyệt/);
    classifyOutflow(owner, { fundId, key: byAmount(45_678).key, kind: 'not-fund', note: 'Chi tiêu cá nhân (giả lập)' });
    classifyOutflow(owner, { fundId, key: byAmount(20_000).key, kind: 'unexplained', note: 'Phí chưa có đề nghị (giả lập)' });

    const mine = disbursementOverview(owner);
    const f = mine.enabled ? mine.myFunds[0] : null;
    assert.deepEqual([f!.spentVnd, f!.unexplainedVnd], [470_000, 170_000]);
    assert.equal(f!.statements.length, 3);

    // Approvers see amounts and the file hashes, never the statement descriptions.
    const a = disbursementOverview(approvers[0]);
    const seen = a.enabled ? a.approverOf[0] : null;
    assert.ok(seen!.outflows.every(o => o.description === null));
    assert.equal(seen!.statements.length, 3);

    const pub = publicDisbursements();
    assert.ok(pub.enabled);
    const text = JSON.stringify(pub);
    for (const secret of ['Ca phe', 'Chuyen Don vi', 'FTSYN', '45678', saved.sha256, '0000000007']) assert.ok(!text.includes(secret), secret);
    const summary = pub.funds[0];
    assert.equal(summary.statements.length, 3);
    assert.ok(summary.statements.some(s => s.accountMatch === false));
    assert.equal(pub.proposals.find(p => p.recipientName === 'Đơn vị A')!.outflow.source, 'statement');

    const db = new DatabaseSync(process.env.DISBURSEMENT_DB_PATH!);
    for (const sql of ["UPDATE disb_statement_lines SET amount=1", 'DELETE FROM disb_statement_lines', "UPDATE disb_statements SET sha256='x'", 'DELETE FROM disb_statements'])
      assert.throws(() => db.exec(sql), /final/);
    db.close();
  } finally {
    KEYS.forEach((k, i) => { if (prior[i] === undefined) delete process.env[k]; else process.env[k] = prior[i]; });
    rmSync(dir, { recursive: true, force: true });
  }
});
