import { lookupDonation } from '@/lib/fiat-store';
import { fiatResponse, guardDonor } from '@/lib/fiat-security';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET(request: Request, context: { params: Promise<{ token: string }> }) {
  return fiatResponse(async () => { guardDonor(request); return lookupDonation((await context.params).token); });
}
