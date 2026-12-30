import { FiatError } from './fiat-security';

// Pure URL formatter: no network calls. Rendering this image sends these fields
// to SePay's documented QR service. This release accepts synthetic VA ONLY.
export function testVietQrUrl(va: string, amount: string, code: string) {
  if (!/^SBSEPAY[A-Z0-9]{1,20}$/.test(va)) throw new FiatError(503, 'VietQR test chỉ chấp nhận VA giả lập SBSEPAY.');
  if (!/^[1-9]\d{0,8}$/.test(amount) || BigInt(amount) < 1000n || BigInt(amount) > 499000000n) {
    throw new FiatError(400, 'VietQR test hỗ trợ từ 1.000 đến 499.000.000 VND.');
  }
  if (!/^DEMO-[A-F0-9]{24}$/.test(code)) throw new FiatError(400, 'Mã yêu cầu test không hợp lệ.');
  const url = new URL('https://vietqr.app/img');
  url.search = new URLSearchParams({ acc: va, bank: 'BIDV', amount, des: code, template: 'compact' }).toString();
  return url.toString();
}
