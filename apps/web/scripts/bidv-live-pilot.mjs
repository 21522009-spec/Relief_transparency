import { createHash, createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, realpathSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath, pathToFileURL } from 'node:url';

const amount = 10000;
const digest = value => createHash('sha256').update(value).digest('hex');
const numeric = value => typeof value === 'string' && /^[0-9]{6,25}$/.test(value);
const safeLabel = value => typeof value === 'string' && value.length >= 3 && value.length <= 80 && !/[\p{Cc}\p{Cf}]/u.test(value);
const fail = (status) => Object.assign(new Error('Request rejected'), { status });
export function pilotConfig(env) {
  const { BIDV_PILOT_CONFIRM, BIDV_PILOT_PARENT: parent, BIDV_PILOT_VA: va, BIDV_PILOT_HOLDER: holder,
    BIDV_PILOT_SECRET: secret } = env;
  if (BIDV_PILOT_CONFIRM !== 'I_AUTHORIZE_ONE_10000_VND_DEMO') throw new Error('Bản Live chưa được mở.');
  if (!numeric(parent) || !/^96247[A-Z0-9]{1,14}$/.test(va || '') || parent === va || !safeLabel(holder) ||
      typeof secret !== 'string' || secret.length < 32 || secret.length > 500 ||
      secret === env.SEPAY_TEST_WEBHOOK_SECRET) throw new Error('Cần tài khoản BIDV, VA được cấp, tên thụ hưởng và khóa HMAC Live riêng.');
  return { parent, va, holder, secret };
}
export function pilotQr(va, code) {
  const url = new URL('https://vietqr.app/img');
  url.search = new URLSearchParams({ acc: va, bank: 'BIDV', amount: String(amount), des: code });
  return url.href;
}
function tokenMatch(value, code) {
  if (typeof value !== 'string' || value.length > 4096) return false;
  const codes = value.match(/(?<![\p{L}\p{N}_-])NT547[0-9]{10}(?![\p{L}\p{N}_-])/gu) ?? [];
  return codes.length === 1 && codes[0] === code;
}
function verified(raw, headers, secret, now) {
  const t = headers['x-sepay-timestamp'];
  const signature = headers['x-sepay-signature'];
  if (typeof t !== 'string' || !/^[0-9]{10}$/.test(t) || Math.abs(Math.floor(now / 1000) - Number(t)) > 300 ||
      typeof signature !== 'string' || !/^sha256=[0-9a-f]{64}$/i.test(signature)) throw fail(401);
  const expected = createHmac('sha256', secret).update(t + '.').update(raw).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature.slice(7), 'hex'))) throw fail(401);
  let body;
  try { body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw)); } catch { throw fail(400); }
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      !Number.isSafeInteger(body.id) || !Number.isSafeInteger(body.transferAmount) ||
      typeof body.referenceCode !== 'string' || body.referenceCode.trim().length < 1 || body.referenceCode.length > 128 ||
      (body.code != null && typeof body.code !== 'string') || !['in','out'].includes(body.transferType)) throw fail(400);
  return body;
}
export function openPilot(db, config, now = Date.now) {
  db.exec('PRAGMA busy_timeout=5000; BEGIN IMMEDIATE');
  try {
    const storage = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
    if (storage.length && (storage.length !== 1 || storage[0].name !== 'bidv_live_pilot')) throw new Error('Không dùng chung kho dữ liệu.');
    db.exec(`CREATE TABLE IF NOT EXISTS bidv_live_pilot (
      id INTEGER PRIMARY KEY CHECK(id=1), destination TEXT NOT NULL, code TEXT NOT NULL,
      confirmed_at TEXT, event_id INTEGER, reference_digest TEXT)`);
    const destination = digest('BIDV:' + config.parent + ':' + config.va);
    db.prepare('INSERT OR IGNORE INTO bidv_live_pilot(id,destination,code) VALUES(1,?,?)')
      .run(destination, 'NT547' + String(randomInt(0, 10 ** 10)).padStart(10, '0'));
    if (db.prepare('SELECT destination FROM bidv_live_pilot WHERE id=1').get().destination !== destination) throw new Error('Tài khoản không khớp phiên đã lưu.');
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
  const read = () => db.prepare('SELECT code, confirmed_at AS confirmedAt FROM bidv_live_pilot WHERE id=1').get();
  function receive(raw, headers) {
    const event = verified(raw, headers, config.secret, now());
    const { code } = read();
    if (event.id <= 0 || event.gateway !== 'BIDV' || event.accountNumber !== config.parent || event.subAccount !== config.va ||
        event.transferType !== 'in' || event.transferAmount !== amount || !tokenMatch(event.content, code) ||
        (event.code && event.code !== code)) return false;
    return db.prepare('UPDATE bidv_live_pilot SET confirmed_at=?,event_id=?,reference_digest=? WHERE id=1 AND confirmed_at IS NULL')
      .run(new Date(now()).toISOString(), event.id, digest(event.referenceCode.trim())).changes === 1;
  }
  return { read, receive };
}
const escape = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function html(pilot, config) {
  const { code, confirmedAt } = pilot.read();
  const details = confirmedAt ? '' : `<p>Đối chiếu tên người nhận, số tiền và mã trong app ngân hàng trước khi tự xác nhận. Không quét lần hai nếu ngân hàng đã báo thành công.</p>
    <p><a href="${escape(pilotQr(config.va, code))}" target="_blank" rel="noopener noreferrer">Mở QR do SePay tạo ↗</a></p>
    <p>Chỉ khi mở QR, số VA, số tiền và mã nội dung mới được gửi tới dịch vụ tạo QR của SePay.</p>`;
  return `<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>NT547 | Demo BIDV riêng</title><style>body{font:17px system-ui;background:#ecf5f2;color:#18382d;padding:25px}main{max-width:560px;margin:5vh auto;padding:28px;border-radius:20px;background:white}a{color:#146348}code{font-size:1.1em}</style>
    <main><p>NT547 · THỬ RIÊNG · TIỀN THẬT</p><h1>Kiểm chứng báo có BIDV</h1><p><strong>10.000 ₫</strong> · BIDV · VA •••• ${config.va.slice(-4)}</p>
    <p>Người nhận dự kiến: ${escape(config.holder)}</p><p>Nội dung: <code>${escape(code)}</code></p>
    <p><strong>${confirmedAt ? 'Đã nhận · SePay đã báo có' : 'Đang chờ xác nhận từ SePay'}</strong></p>
    <p>Không phải trang kêu gọi quyên góp công khai. Đây là lượt kiểm thử cố định, không chuyển tiền bằng website.</p>
    ${details}<form action="/" method="get"><button>Làm mới trạng thái</button></form></main></html>`;
}
function response(res, status, data, contentType = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': contentType, 'Cache-Control':'no-store', 'Referrer-Policy':'no-referrer',
    'X-Content-Type-Options':'nosniff', 'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'" });
  res.end(contentType.startsWith('application/json') ? JSON.stringify(data) : data);
}
export function pilotServers(pilot, config) {
  const ui = createServer((req, res) => {
    if (req.method !== 'GET' || req.url !== '/' || req.headers.host !== '127.0.0.1:' + ui.address().port ||
        req.headers['sec-fetch-site'] === 'cross-site') return response(res, 404, { error:'not_found' });
    return response(res, 200, html(pilot,config), 'text/html; charset=utf-8');
  });
  const callback = createServer({ requestTimeout:10000, headersTimeout:8000 }, async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/bidv-pilot/sepay') return response(res, 404, { error:'not_found' });
    if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') return response(res, 415, { error:'json_required' });
    if (Number(req.headers['content-length'] || 0) > 16384) return response(res, 413, { error:'too_large' });
    const chunks = [];
    let bytes = 0;
    try {
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > 16384) return response(res, 413, { error:'too_large' });
        chunks.push(chunk);
      }
      pilot.receive(Buffer.concat(chunks), req.headers);
      return response(res, 200, { success:true });
    } catch (error) { return response(res, error.status || 500, { error:'rejected' }); }
  });
  return { ui, callback };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const config = pilotConfig(process.env);
    const dir = fileURLToPath(new URL('../data/bidv-live-pilot/', import.meta.url));
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = join(dir, 'bidv-single-payment.sqlite');
    // Refuse redirection to a different location, including a Test ledger.
    if (realpathSync(dir).replace(/\\/g,'/').toLowerCase() !== dir.replace(/\\/g,'/').replace(/\/$/,'').toLowerCase() ||
        (existsSync(file) && realpathSync(file).toLowerCase() !== file.toLowerCase())) throw new Error('Kho Live bị chuyển hướng.');
    const db = new DatabaseSync(file);
    const pilot = openPilot(db,config);
    const { ui, callback } = pilotServers(pilot,config);
    for (const server of [ui, callback]) server.once('error', () => { console.error('Không mở được cổng cục bộ cho demo.'); process.exit(1); });
    ui.listen(8786,'127.0.0.1',()=>console.log('Trang kiểm thử riêng: http://127.0.0.1:8786'));
    callback.listen(8787,'127.0.0.1',()=>console.log('Đầu nhận riêng: POST /bidv-pilot/sepay (cổng 8787, chưa public).'));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
