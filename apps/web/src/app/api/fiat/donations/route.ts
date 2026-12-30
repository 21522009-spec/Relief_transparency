import { createDonation } from '@/lib/fiat-store';
import { fiatResponse, guardDonor, readBody } from '@/lib/fiat-security';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function POST(request: Request) {
  return fiatResponse(async () => { guardDonor(request, true); return createDonation(await readBody(request)); });
}
