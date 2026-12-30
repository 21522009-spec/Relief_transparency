import { simulateCampaignTransfer } from '@/lib/fiat-store';
import { fiatResponse, guardLocal, guardAdmin, readBody, FiatError } from '@/lib/fiat-security';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export function POST(request: Request) {
  return fiatResponse(async () => {
    guardLocal(request, true);
    if (request.headers.get('origin') === null) throw new FiatError(403, 'Origin required.');
    guardAdmin(request);
    return simulateCampaignTransfer(await readBody(request));
  });
}
