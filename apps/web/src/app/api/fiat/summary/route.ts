import { fiatSummary } from '@/lib/fiat-store';
import { fiatResponse, guardDonor } from '@/lib/fiat-security';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET(request: Request) {
  return fiatResponse(() => { guardDonor(request); return fiatSummary(new URL(request.url).searchParams.get('campaignId') ?? undefined); });
}
