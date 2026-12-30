import { listTestCampaigns } from '@/lib/fiat-store';
import { fiatResponse, guardDonor } from '@/lib/fiat-security';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export function GET(request: Request) {
  return fiatResponse(() => { guardDonor(request); return listTestCampaigns(); });
}
