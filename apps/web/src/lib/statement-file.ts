import { inflateRawSync } from 'node:zlib';
import { FiatError } from './fiat-error';

// Reads a bank statement the fund owner downloaded (Excel .xlsx or CSV) and returns only the
// money that LEFT the account. Column names differ between banks and export versions, so the
// header row is recognised by name, never by position. The file itself is never stored.
//
// No spreadsheet library: an .xlsx is a ZIP of XML files, and only the first sheet's cell values
// are needed. Inflation is capped so a crafted file cannot exhaust memory.
export const STATEMENT_MAX_BYTES = 2 * 1024 * 1024;
const MAX_ROWS = 5000;
const INFLATE_BUDGET = 24 * 1024 * 1024;

export type StatementLine = { line: number; date: string; time: string | null; amount: number; ref: string; description: string };
export type ParsedStatement = {
  lines: StatementLine[]; incoming: number; skipped: { line: number; reason: string }[];
  periodFrom: string | null; periodTo: string | null; numbersBeforeHeader: string[]; columns: Record<string, string>;
};

const fail = (message: string) => { throw new FiatError(400, message); };

// ---- File formats
function unzip(bytes: Buffer) {
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i--) if (bytes.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  if (end < 0) fail('File Excel bị hỏng hoặc không đúng định dạng .xlsx.');
  const count = bytes.readUInt16LE(end + 10);
  let p = bytes.readUInt32LE(end + 16), budget = INFLATE_BUDGET;
  if (count > 2000) fail('File Excel có quá nhiều thành phần.');
  const files = new Map<string, () => Buffer>();
  for (let i = 0; i < count; i++) {
    if (p + 46 > bytes.length || bytes.readUInt32LE(p) !== 0x02014b50) fail('File Excel bị hỏng.');
    const method = bytes.readUInt16LE(p + 10), size = bytes.readUInt32LE(p + 20), nameLen = bytes.readUInt16LE(p + 28);
    const extra = bytes.readUInt16LE(p + 30), comment = bytes.readUInt16LE(p + 32), local = bytes.readUInt32LE(p + 42);
    const name = bytes.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    files.set(name, () => {
      if (local + 30 > bytes.length || bytes.readUInt32LE(local) !== 0x04034b50) fail('File Excel bị hỏng.');
      const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
      const data = bytes.subarray(start, start + size);
      if (method === 0) return data;
      if (method !== 8) fail('File Excel dùng kiểu nén chưa hỗ trợ.');
      try {
        const out = inflateRawSync(data, { maxOutputLength: budget });
        budget -= out.length;
        return out;
      } catch { return fail('File Excel quá lớn sau khi giải nén hoặc bị hỏng.'); }
    });
    p += 46 + nameLen + extra + comment;
  }
  return files;
}
const entity = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) => {
  const k = e.toLowerCase();
  if (k[0] === '#') { const n = k[1] === 'x' ? parseInt(k.slice(2), 16) : Number(k.slice(1)); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; }
  return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[k];
});
const texts = (xml: string) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => entity(m[1])).join('');
function readXlsx(bytes: Buffer): string[][] {
  const files = unzip(bytes);
  const sheetName = files.has('xl/worksheets/sheet1.xml') ? 'xl/worksheets/sheet1.xml'
    : [...files.keys()].filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort()[0];
  if (!sheetName) fail('Không tìm thấy trang tính trong file Excel.');
  const shared = files.has('xl/sharedStrings.xml') ? [...files.get('xl/sharedStrings.xml')!().toString('utf8').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => texts(m[1])) : [];
  const sheet = files.get(sheetName)!().toString('utf8');
  const rows: string[][] = [];
  for (const row of sheet.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    if (rows.length >= MAX_ROWS) fail(`Sao kê có hơn ${MAX_ROWS} dòng. Hãy tải theo từng tháng.`);
    const cells: string[] = [];
    for (const c of row[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = /\br="([A-Z]+)\d+"/.exec(c[1])?.[1], type = /\bt="(\w+)"/.exec(c[1])?.[1] ?? 'n', body = c[2] ?? '';
      const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
      const value = type === 's' ? shared[Number(v)] ?? '' : type === 'inlineStr' ? texts(body) : entity(v ?? '');
      const col = ref ? [...ref].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1 : cells.length;
      if (col > 200) continue;
      cells[col] = type === 'n' && v ? `\u0000${value}` : value;   // mark numeric cells (dates may be Excel serials)
    }
    rows.push(Array.from(cells, x => x ?? ''));
  }
  return rows;
}
function readCsv(bytes: Buffer): string[][] {
  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, ''); }
  catch { return fail('File CSV không phải mã UTF-8. Hãy mở bằng Excel và lưu lại dạng “CSV UTF-8” hoặc .xlsx.'); }
  const first = text.split(/\r?\n/).slice(0, 40).join('\n');
  const sep = [',', ';', '\t'].map(s => [s, first.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false; else cell += ch; }
    else if (ch === '"' && cell === '') quoted = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
      if (rows.length > MAX_ROWS) fail(`Sao kê có hơn ${MAX_ROWS} dòng. Hãy tải theo từng tháng.`);
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
export function readStatementRows(bytes: Buffer): string[][] {
  if (bytes.length === 0) fail('File rỗng.');
  if (bytes.length > STATEMENT_MAX_BYTES) throw new FiatError(413, 'File lớn hơn 2 MB. Hãy tải sao kê theo từng tháng.');
  if (bytes.subarray(0, 4).toString('latin1') === 'PK\u0003\u0004') return readXlsx(bytes);
  if (bytes.subarray(0, 4).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]))) fail('Đây là file Excel đời cũ (.xls). Hãy mở bằng Excel rồi “Lưu thành” .xlsx, sau đó tải lại.');
  if (bytes.subarray(0, 5).toString('latin1') === '%PDF-') fail('Chưa đọc được sao kê dạng PDF. Hãy tải sao kê dạng Excel (.xlsx) hoặc CSV từ ngân hàng.');
  return readCsv(bytes);
}

// ---- Columns
const norm = (s: string) => s.replace(/^\u0000/, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase()
  .replace(/\(.*?\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
// Ordered by preference. Short names must match the whole cell; longer ones may be part of it.
const COLUMNS: Record<string, string[]> = {
  date: ['ngay giao dich', 'ngay gd', 'thoi gian giao dich', 'ngay hach toan', 'ngay hieu luc', 'transaction date', 'posting date', 'value date', 'thoi gian', 'ngay', 'date'],
  debit: ['so tien ghi no', 'ghi no', 'phat sinh no', 'so tien no', 'so tien rut', 'tien ra', 'debit amount', 'debit', 'withdrawal', 'no'],
  credit: ['so tien ghi co', 'ghi co', 'phat sinh co', 'so tien co', 'tien vao', 'credit amount', 'credit', 'deposit', 'co'],
  amount: ['so tien giao dich', 'so tien', 'amount'],
  ref: ['so tham chieu', 'so but toan', 'ma giao dich', 'so giao dich', 'so chung tu', 'ma gd', 'so ct', 'so ref', 'reference number', 'reference', 'ref no', 'transaction no', 'transaction id'],
  description: ['noi dung giao dich', 'mo ta giao dich', 'noi dung', 'mo ta', 'dien giai', 'chi tiet giao dich', 'chi tiet', 'description', 'details', 'remark'],
};
function findColumns(row: string[]) {
  const cells = row.map(norm), found: Record<string, number> = {}, used = new Set<number>();
  for (const [key, names] of Object.entries(COLUMNS)) for (const name of names) {
    const i = cells.findIndex((c, j) => !used.has(j) && (c === name || (name.length >= 8 && c.includes(name))));
    if (i >= 0) { found[key] = i; used.add(i); break; }
  }
  return found;
}

// ---- Values
function parseAmount(raw: string): number | null {
  if (raw.startsWith('\u0000')) {                          // numeric Excel cell
    const n = Number(raw.slice(1));
    return n === 0 ? null : Number.isSafeInteger(n) ? n : NaN;
  }
  let s = raw.replace(/\s|vnd|đ/gi, '');
  if (!s || s === '-' || /^0+([.,]0+)?$/.test(s)) return null;
  const negative = /^-|-$|^\(.*\)$/.test(s);
  s = s.replace(/[()+-]/g, '');
  const decimals = /[.,](\d{1,2})$/.exec(s);
  if (decimals) { if (/[1-9]/.test(decimals[1])) return NaN; s = s.slice(0, decimals.index); }   // VND has no decimals
  if (!/^\d{1,3}([.,]\d{3})*$|^\d{1,15}$/.test(s)) return NaN;
  const n = Number(s.replace(/[.,]/g, ''));
  return n === 0 ? null : Number.isSafeInteger(n) ? (negative ? -n : n) : NaN;
}
function parseDate(raw: string): { date: string; time: string | null } | null {
  const s = raw.trim();
  if (s.startsWith('\u0000')) {      // Excel serial date (days since 1899-12-30), fraction = time of day
    const n = Number(s.slice(1));
    if (!(n > 30000 && n < 80000)) return null;
    const ms = Math.round((n - 25569) * 86_400_000), d = new Date(ms).toISOString();
    return { date: d.slice(0, 10), time: n % 1 ? d.slice(11, 19) : null };
  }
  let m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
  let y: number, mo: number, d: number;
  if (m) { d = +m[1]; mo = +m[2]; y = +m[3]; }
  else if ((m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s))) { y = +m[1]; mo = +m[2]; d = +m[3]; }
  else return null;
  const date = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  if (Number.isNaN(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date || y < 2000) return null;
  const hh = m[4] == null ? null : +m[4], mm = m[5] == null ? null : +m[5], ss = m[6] == null ? 0 : +m[6];
  return { date, time: hh != null && hh < 24 && mm! < 60 && ss < 60 ? `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : null };
}
const clean = (s: string) => s.replace(/^\u0000/, '').replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim();

export function parseStatement(bytes: Buffer): ParsedStatement {
  const rows = readStatementRows(bytes);
  let headerAt = -1, cols: Record<string, number> = {};
  for (let i = 0; i < Math.min(rows.length, 60); i++) {
    const found = findColumns(rows[i]);
    if (found.date != null && (found.debit != null || found.amount != null)) { headerAt = i; cols = found; break; }
  }
  if (headerAt < 0) fail('Không nhận ra bảng giao dịch trong file. Cần có cột ngày giao dịch và cột số tiền ghi nợ (tiền ra). Hãy tải đúng file sao kê từ ngân hàng, không sửa tiêu đề cột.');
  if (cols.ref == null) fail('Sao kê thiếu cột số tham chiếu (số bút toán hoặc mã giao dịch), nên không chống được việc nhập trùng. Hãy tải bản sao kê có cột này.');
  const width = rows[headerAt].reduce((n, c, j) => clean(c) ? j + 1 : n, 0);
  const lines: StatementLine[] = [], skipped: { line: number; reason: string }[] = [], dates: string[] = [];
  let incoming = 0;
  const seen = new Set<string>();
  for (let i = headerAt + 1; i < rows.length; i++) {
    const r = rows[i], at = parseDate(r[cols.date] ?? '');
    if (!at) continue;                                        // titles, totals, footers
    // More filled cells than the header has columns: a value was split (e.g. 120,000 unquoted
    // in a CSV), so every amount on the line may be wrong. Never guess.
    if (r.slice(width).some(c => clean(c))) { skipped.push({ line: i + 1, reason: 'Dòng bị lệch cột (thường do số tiền có dấu phẩy mà không có ngoặc kép)' }); continue; }
    dates.push(at.date);
    let out: number | null;
    if (cols.debit != null) {
      out = parseAmount(r[cols.debit] ?? '');
      if (out != null && out < 0) out = -out;
    } else {
      const a = parseAmount(r[cols.amount] ?? '');
      out = a != null && a < 0 ? -a : null;
      if (a != null && a > 0) { incoming++; continue; }
    }
    if (out == null) { if (cols.credit != null && parseAmount(r[cols.credit] ?? '')) incoming++; continue; }
    if (Number.isNaN(out)) { skipped.push({ line: i + 1, reason: 'Số tiền không đọc được' }); continue; }
    const ref = clean(r[cols.ref] ?? '');
    if (ref.length < 3 || ref.length > 64) { skipped.push({ line: i + 1, reason: 'Thiếu số tham chiếu' }); continue; }
    const key = `${ref}|${out}`;
    if (seen.has(key)) { skipped.push({ line: i + 1, reason: 'Trùng số tham chiếu trong file' }); continue; }
    seen.add(key);
    lines.push({ line: i + 1, date: at.date, time: at.time, amount: out, ref, description: clean(r[cols.description] ?? '').slice(0, 200) });
  }
  dates.sort();
  const numbersBeforeHeader = [...new Set(rows.slice(0, headerAt).flatMap(r => r.join(' ').replace(/\u0000/g, '').match(/\d[\d .-]{6,}\d/g) ?? []).map(s => s.replace(/\D/g, '')))];
  return { lines, incoming, skipped, periodFrom: dates[0] ?? null, periodTo: dates.at(-1) ?? null, numbersBeforeHeader,
    columns: Object.fromEntries(Object.entries(cols).map(([k, i]) => [k, clean(rows[headerAt][i] ?? '')])) };
}
