// Tạo DỮ LIỆU GIẢ để chạy thử website trên máy: một chủ quỹ, một quỹ đã kết nối với tài khoản giả,
// ba khoản ủng hộ đã khớp và một khoản chờ chủ quỹ đối soát. Không dùng tài khoản, khóa hay dữ liệu thật.
//
//   pnpm --filter @relief/web seed:demo    tạo apps/web/data/demo (không ghi đè nếu đã có)
//   pnpm --filter @relief/web dev:demo     chạy website với dữ liệu đó tại http://localhost:3000
//
// Thư mục data/ nằm trong .gitignore. Xóa apps/web/data/demo để tạo lại từ đầu.
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createOwnerFund, loginOwner, registerOwner } from '../src/lib/owner-store';
import { createLiveOrder, receiveLive, type LiveConnection } from '../src/lib/live-donations';

const dir = 'data/demo';
if (existsSync(dir)) {
  console.error(`${dir} đã tồn tại. Xóa thư mục này nếu muốn tạo lại dữ liệu mẫu.`);
  process.exit(1);
}
mkdirSync(dir, { recursive: true });

// Đường dẫn tương đối tính từ apps/web, nơi website chạy.
const env: Record<string, string> = {
  OWNER_PORTAL_MODE: 'local-preview',
  OWNER_DB_PATH: `${dir}/owners.sqlite`,
  LIVE_DONATIONS_DB_PATH: `${dir}/live-donations.sqlite`,
  LIVE_CONNECTIONS_PATH: `${dir}/connections.json`,
  LIVE_WEBHOOK_DEMO: randomBytes(32).toString('hex'),
};
Object.assign(process.env, env);

const login = { username: 'chuquy-demo', password: 'chi-dung-de-chay-thu' };
const owner = await registerOwner({ ...login, name: 'Chủ quỹ mẫu' });
const token = await loginOwner(login);
const fund = createOwnerFund(token, { name: 'Quỹ mẫu cứu trợ lũ miền Trung', purpose: 'Dữ liệu giả để chạy thử: mua nước sạch và lương thực cho các hộ bị ngập.' });

// Bước "xác minh tài khoản nhận" do người vận hành làm; ở đây là một tài khoản BIDV giả.
const connection: LiveConnection = { id: randomUUID(), fundId: fund.id, ownerId: owner.id, bank: 'BIDV', parent: '0000000001',
  va: '96247DEMO0001', holder: 'DU LIEU GIA', name: fund.name, secretEnv: 'LIVE_WEBHOOK_DEMO', enabled: true };
writeFileSync(env.LIVE_CONNECTIONS_PATH, JSON.stringify([connection], null, 2));

// Báo có giả, ký đúng như SePay để đi qua cùng đường xử lý với tiền thật.
let eventId = 1;
function bankCredit(fields: Record<string, unknown>, at: number) {
  const event = { id: eventId++, gateway: 'BIDV', accountNumber: connection.parent, subAccount: connection.va, transferType: 'in', code: null,
    referenceCode: `DEMO${eventId}`, ...fields };
  const raw = Buffer.from(JSON.stringify(event));
  const t = String(Math.floor(at / 1000));
  const headers = new Headers({ 'x-sepay-timestamp': t,
    'x-sepay-signature': 'sha256=' + createHmac('sha256', env.LIVE_WEBHOOK_DEMO).update(t + '.').update(raw).digest('hex') });
  return receiveLive(connection.id, raw, headers, at);
}
const now = Date.now();
for (const [minutesAgo, amount] of [[90, 50000], [45, 200000], [10, 100000]] as const) {
  const at = now - minutesAgo * 60_000;
  const order = createLiveOrder({ fundId: fund.id, acceptRealMoney: true, lookupToken: randomBytes(32).toString('hex') }, at);
  bankCredit({ transferAmount: amount, content: `UNG HO ${order.transferContent}` }, at + 60_000);
}
// Một khoản đến mà không có mã ủng hộ: website không tự cộng, chủ quỹ phải đối soát.
bankCredit({ transferAmount: 30000, content: 'CHUYEN TIEN UNG HO' }, now - 5 * 60_000);

writeFileSync(`${dir}/demo.env`, Object.entries(env).map(([k, v]) => `${k}=${v}`).join('\n') + '\n', { mode: 0o600 });
console.log(`Đã tạo dữ liệu giả trong apps/web/${dir}.`);
console.log('Chạy website: pnpm --filter @relief/web dev:demo  →  http://localhost:3000');
console.log(`Đăng nhập Quản lý quỹ: ${login.username} / ${login.password}`);
