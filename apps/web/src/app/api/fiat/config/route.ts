import { fiatResponse, guardDonor } from '@/lib/fiat-security';
import { testPayment } from '@/lib/fiat-payment';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET(request: Request) {
  return fiatResponse(() => {
    guardDonor(request);
    // Validate configuration without opening a database or contacting the QR provider.
    const payment = testPayment('DEMO-' + '0'.repeat(24), '1000');
    return { mode: 'test', liveEnabled: false, qrMode: payment.mode,
      minimumVnd: payment.mode === 'vietqr-test' ? 1000 : 1,
      maximumVnd: payment.mode === 'vietqr-test' ? 499000000 : 1000000000 };
  });
}
