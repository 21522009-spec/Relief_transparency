import { requireTestMode } from './fiat-config';
import { FiatError } from './fiat-security';
import { testVietQrUrl } from './vietqr';

export function testPayment(code: string, amount: string) {
  requireTestMode();
  const mode = process.env.FIAT_TEST_QR || 'demo';
  if (mode === 'demo') return {
    mode: 'mock' as const, qrPayload: `relief-demo:${code}:${amount}`,
    warning: 'Mô phỏng cục bộ: không chuyển tiền thật. Mã QR này không phải mã thanh toán ngân hàng.',
  };
  if (mode !== 'vietqr' || process.env.SEPAY_MODE !== 'local-test') throw new FiatError(503, 'Chế độ VietQR test chưa được cấu hình.');
  const va = process.env.SEPAY_TEST_VA || '';
  if (va === process.env.SEPAY_LIVE_VA) throw new FiatError(503, 'Không dùng VA Live trong Test mode.');
  return {
    mode: 'vietqr-test' as const, qrUrl: testVietQrUrl(va, amount, code), bank: 'BIDV', va,
    warning: 'VietQR Test mode — chỉ dùng tài khoản giả lập. Không quét để chuyển tiền thật. Mô phỏng trên SePay.',
  };
}
