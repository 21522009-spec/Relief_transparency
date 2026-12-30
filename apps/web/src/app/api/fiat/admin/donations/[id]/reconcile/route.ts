import { reconcileDonation } from '@/lib/fiat-store';
import { fiatResponse, guardLocal, guardAdmin, readBody } from '@/lib/fiat-security';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return fiatResponse(async () => {
    guardLocal(request, true); guardAdmin(request);
    return reconcileDonation((await context.params).id, await readBody(request));
  });
}
